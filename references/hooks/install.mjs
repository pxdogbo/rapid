#!/usr/bin/env node
// rapid · hooks/install — put rapid's hooks into every agent harness on this
// machine, and keep them current.
//
//   node <skill-dir>/references/hooks/install.mjs           install or refresh, every harness found
//   node <skill-dir>/references/hooks/install.mjs --ensure  the same, silent when nothing changed
//   node <skill-dir>/references/hooks/install.mjs --check   say what is missing or stale; writes nothing
//   node <skill-dir>/references/hooks/install.mjs --remove  take rapid's hooks out again
//   … --only claude,codex,opencode   limit to some harnesses
//
// Harnesses (found by their config folder or their command on PATH):
//   Claude Code  ~/.claude/settings.json      command hooks (the refusal check with --judge)
//   Codex        ~/.codex/hooks.json          command hooks (Codex asks you to trust new ones once, in /hooks)
//   OpenCode     ~/.config/opencode/plugins/rapid.js   a small plugin that calls the same scripts
//
// One list (HOOKS below) says which script runs at which point; every harness
// gets it. Re-running replaces rapid's own entries and leaves everything else
// in those files alone. A file is backed up once a day before it is changed
// (<file>.rapid-bak-YYYY-MM-DD). The skill-refresh hook runs `--ensure` after
// each rapid update, and the skill runs it the first time it opens in a
// harness, so a new harness gets its hooks without anyone asking.

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync, realpathSync, unlinkSync, renameSync } from 'node:fs';
import { join, dirname, delimiter } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOME = homedir();
const HOOKS_DIR = realpathSync(dirname(fileURLToPath(import.meta.url)));
const SKILL_DIR = dirname(dirname(HOOKS_DIR));
const JUDGE_MARK = `You are rapid's refusal check.`;

// Which scripts run where. Matchers use Claude Code tool names; Codex names its
// shell tool Bash and its file edits apply_patch, so both are listed.
export const HOOKS = [
  { event: 'PreToolUse', matcher: 'Bash', scripts: ['guard-git-add.mjs', 'guard-sealed-pr.mjs', 'guard-new-chat.mjs'] },
  { event: 'PreToolUse', matcher: 'Task|Agent|Workflow|spawn_agent', scripts: ['guard-agent-peer.mjs'] },
  { event: 'PreToolUse', matcher: 'AskUserQuestion|EnterPlanMode|ExitPlanMode|SendUserFile|PushNotification|request_user_input|question', scripts: ['rider-voice.mjs'] },
  { event: 'PreToolUse', matcher: 'AskUserQuestion|request_user_input|question|mcp__rapid-collab__collab_send|mcp__.*(generate|imagine|animate|create_video|edit_video|run_model|run_batch|swap|inpaint).*', scripts: ['question-check.mjs'], judge: true },
  { event: 'PostToolUse', matcher: 'Bash', scripts: ['mark-pushed.mjs', 'reconcile-notes.mjs', 'exclude-node-modules.mjs', 'compact-peers.mjs', 'reap.mjs --hook'] },
  { event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|Bash|apply_patch', scripts: ['session-page.mjs', 'register-pane.mjs'] },
  { event: 'PermissionRequest', scripts: ['permission-watch.mjs'], only: ['Claude Code', 'Codex'] },
  { event: 'PermissionDenied', scripts: ['permission-watch.mjs'], only: ['Claude Code'] },
  { event: 'PreCompact', scripts: ['rider-close.mjs'], only: ['Claude Code', 'Codex'] },
  { event: 'Stop', scripts: ['autoship-arm.mjs', 'rider-voice.mjs', 'permission-watch.mjs'] },
  { event: 'Stop', refusal: true },
  { event: 'UserPromptSubmit', scripts: ['skill-refresh.mjs', 'rider-voice.mjs'] },
];

const OURS = /references\/hooks\/(guard-git-add|guard-sealed-pr|guard-agent-peer|guard-new-chat|mark-pushed|reconcile-notes|exclude-node-modules|compact-peers|reap|session-page|register-pane|autoship-arm|rider-voice|rider-close|permission-watch|question-check|refusal-check|skill-refresh)\.mjs\b/;
const isOurs = (h) => OURS.test(String(h?.command || '')) || String(h?.prompt || '').startsWith(JUDGE_MARK);

// ── Paths ────────────────────────────────────────────────────────────────

const PATH_DIRS = [...(process.env.PATH || '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin', join(HOME, '.local/bin'), join(HOME, '.bun/bin')];
const onPath = (cmd) => PATH_DIRS.some((d) => d && existsSync(join(d, cmd)));

// A node that survives upgrades: Homebrew's versioned Cellar path and version
// managers' per-version folders (fnm, nvm, volta) break on the next upgrade;
// the system-wide bin links do not.
function nodeBin() {
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node']) if (existsSync(p)) return p;
  return process.execPath;
}
const tilde = (p) => (p.startsWith(HOME + '/') ? '~' + p.slice(HOME.length) : p);
const q = (p) => (/\s/.test(p) ? `"${p.replace(/^~\//, '$HOME/')}"` : p);
const commandFor = (script) => {
  const [file, ...args] = script.split(' ');
  return [q(nodeBin()), q(tilde(join(HOOKS_DIR, file))), ...args].join(' ');
};

const xdg = process.env.XDG_CONFIG_HOME || join(HOME, '.config');

export const HARNESSES = {
  claude: {
    name: 'Claude Code',
    found: () => existsSync(join(HOME, '.claude')) || onPath('claude'),
    file: join(HOME, '.claude', 'settings.json'),
    kind: 'json',
    entry: (h) => (h.refusal ? { type: 'command', command: commandFor('refusal-check.mjs --judge'), timeout: 60 } : null),
  },
  codex: {
    name: 'Codex',
    found: () => existsSync(join(process.env.CODEX_HOME || join(HOME, '.codex'))) || onPath('codex'),
    file: join(process.env.CODEX_HOME || join(HOME, '.codex'), 'hooks.json'),
    kind: 'json',
    entry: (h) => (h.refusal ? { type: 'command', command: commandFor('refusal-check.mjs') } : null),
  },
  opencode: {
    name: 'OpenCode',
    found: () => existsSync(join(xdg, 'opencode')) || onPath('opencode'),
    file: join(xdg, 'opencode', 'plugins', 'rapid.js'),
    kind: 'plugin',
  },
};

// ── JSON hook files (Claude Code, Codex) ─────────────────────────────────

function withoutOurs(cfg) {
  const out = { ...cfg, hooks: {} };
  for (const [event, groups] of Object.entries(cfg.hooks || {})) {
    const kept = (Array.isArray(groups) ? groups : [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) }))
      .filter((g) => g.hooks.length);
    if (kept.length) out.hooks[event] = kept;
  }
  if (!Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

function withOurs(cfg, harness) {
  const out = withoutOurs(cfg);
  out.hooks ??= {};
  for (const h of HOOKS) {
    if (h.only && !h.only.includes(harness.name)) continue;
    const hooks = h.refusal ? [harness.entry(h)] : h.scripts.map((s) => (h.judge && harness.name === 'Claude Code'
      ? { type: 'command', command: commandFor(`${s} --judge`), timeout: 60 }
      : { type: 'command', command: commandFor(s) }));
    const group = h.matcher ? { matcher: h.matcher, hooks } : { hooks };
    (out.hooks[h.event] ??= []).push(group);
  }
  return out;
}

// ── OpenCode plugin ──────────────────────────────────────────────────────
//
// OpenCode 2 loads `export default { id, setup }` and gives setup a context
// with ctx.tool.hook / ctx.session.hook. OpenCode 1 calls every exported
// function with { client, directory } and reads a hooks object back. The two
// formats can't share a file, so the installer asks `opencode --version` and
// writes the one this machine runs (re-checked on every --ensure).

function opencodeMajor() {
  for (const bin of ['opencode', ...PATH_DIRS.map((d) => join(d, 'opencode'))]) {
    try {
      const out = execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
      const m = out.match(/(\d+)\.\d+\.\d+/);
      if (m) return Number(m[1]);
    } catch {}
  }
  return 2;
}

// Shared by both formats: run a script with a Claude-shaped payload, keep a
// tiny transcript (OpenCode has no file the scripts can read).
const OC_COMMON = (spec) => `import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const NODE = ${JSON.stringify(nodeBin())};
const HOOKS_DIR = ${JSON.stringify(HOOKS_DIR)};
const SPEC = ${JSON.stringify(spec)};
const NAMES = { bash: 'Bash', shell: 'Bash', edit: 'Edit', write: 'Write', multiedit: 'MultiEdit', patch: 'apply_patch', apply_patch: 'apply_patch', task: 'Task', subagent: 'Task' };
const TR_DIR = join(tmpdir(), 'rapid-opencode');

function transcript(sessionID, entry) {
  const path = join(TR_DIR, String(sessionID || 'none').replace(/[^\\w-]/g, '_') + '.jsonl');
  if (entry) {
    try { mkdirSync(TR_DIR, { recursive: true }); appendFileSync(path, JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + '\\n'); } catch {}
  }
  return path;
}

function run(script, payload) {
  const [file, ...args] = script.split(' ');
  const r = spawnSync(NODE, [join(HOOKS_DIR, file), ...args], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 30000 });
  let json = null;
  try { json = JSON.parse((r.stdout || '').trim().split('\\n').pop()); } catch {}
  const deny = json?.hookSpecificOutput?.permissionDecision === 'deny' ? json.hookSpecificOutput.permissionDecisionReason : null;
  const block = r.status === 2 ? (r.stderr || '').trim() || 'Blocked by rapid.' : (json?.decision === 'block' ? json.reason : deny);
  const context = json?.hookSpecificOutput?.additionalContext || json?.systemMessage || (!json && (r.stdout || '').trim()) || '';
  return { block, context };
}

const toolName = (tool) => NAMES[String(tool).toLowerCase()] || tool;
function toolInput(args) {
  const a = args && typeof args === 'object' ? args : {};
  return { ...a, file_path: a.filePath ?? a.file_path ?? a.path, cwd: a.workdir ?? a.cwd };
}
const matches = (h, name) => !h.matcher || new RegExp('^(?:' + h.matcher + ')$').test(name);
const scripts = (event, name) => SPEC.filter((h) => h.event === event && matches(h, name)).flatMap((h) => h.scripts);

function before(sessionID, tool, args, cwd) {
  const name = toolName(tool);
  const tool_input = toolInput(args);
  const payload = { hook_event_name: 'PreToolUse', session_id: sessionID, tool_name: name, tool_input, cwd: tool_input.cwd || cwd, transcript_path: transcript(sessionID) };
  for (const s of scripts('PreToolUse', name)) {
    const r = run(s, payload);
    if (r.block) return r.block;
  }
  return null;
}

function after(sessionID, tool, args, output, cwd) {
  const name = toolName(tool);
  const tool_input = toolInput(args);
  transcript(sessionID, { type: 'assistant', message: { content: [{ type: 'tool_use', name, input: tool_input }] } });
  const payload = { hook_event_name: 'PostToolUse', session_id: sessionID, tool_name: name, tool_input, tool_response: { output }, cwd: tool_input.cwd || cwd, transcript_path: transcript(sessionID) };
  const notes = [];
  for (const s of scripts('PostToolUse', name)) {
    const r = run(s, payload);
    if (r.block || r.context) notes.push(r.block || r.context);
  }
  return notes.join('\\n');
}

// Stop: the first script that sends the turn back wins. A session sent back
// once is let through next time (stop_hook_active), so this can't loop.
const nudged = new Set();
function stop(sessionID, cwd, last) {
  if (nudged.has(sessionID)) { nudged.delete(sessionID); return null; }
  const payload = { hook_event_name: 'Stop', session_id: sessionID, cwd, transcript_path: transcript(sessionID), stop_hook_active: false, last_assistant_message: last || '' };
  for (const s of scripts('Stop', '')) {
    const r = run(s, payload);
    if (r.block) { nudged.add(sessionID); return r.block; }
  }
  return null;
}
`;

const OC_V2 = `
export default {
  id: 'rapid',
  setup: async (ctx) => {
    const cwd = ctx.location?.directory || process.cwd();
    await ctx.session.hook('prompt', (e) => {
      const text = e?.prompt?.text;
      if (text) transcript(e.sessionID, { type: 'user', message: { content: text } });
    });
    await ctx.tool.hook('execute.before', (e) => {
      const reason = before(e.sessionID, e.tool, e.input, cwd);
      if (reason) throw new Error(reason);
    });
    await ctx.tool.hook('execute.after', (e) => {
      const output = e.status === 'completed' ? (typeof e.result?.output === 'string' ? e.result.output : JSON.stringify(e.result?.output ?? '')) : String(e.error?.message || '');
      const note = after(e.sessionID, e.tool, e.input, output, cwd);
      if (note && e.status === 'completed' && e.result) {
        const content = Array.isArray(e.result.content) ? e.result.content : (e.result.content ? [{ type: 'text', text: String(e.result.content) }] : []);
        e.result = { ...e.result, content: [...content, { type: 'text', text: note }] };
      }
    });
    await ctx.session.hook('experimental.idle', async (e) => {
      if (e.background?.some((w) => w.sessionID === e.sessionID)) return;
      const reason = stop(e.sessionID, cwd, '');
      if (reason) { try { await ctx.session.synthetic({ sessionID: e.sessionID, text: reason }); } catch {} }
    });
  },
};
`;

const OC_V1 = `
export const RapidHooks = async ({ client, directory }) => ({
  'chat.message': async (input, output) => {
    const text = (output?.parts || []).filter((p) => p?.type === 'text' && !p.synthetic).map((p) => p.text).join('\\n');
    if (text) transcript(input.sessionID, { type: 'user', message: { content: text } });
  },
  'tool.execute.before': async (input, output) => {
    const reason = before(input.sessionID, input.tool, output?.args, directory);
    if (reason) throw new Error(reason);
  },
  'tool.execute.after': async (input, output) => {
    const note = after(input.sessionID, input.tool, input.args, output?.output, directory);
    if (note && output) output.output = (output.output || '') + '\\n\\n' + note;
  },
  event: async ({ event }) => {
    if (event?.type !== 'session.idle') return;
    const id = event.properties?.sessionID;
    if (!id) return;
    let last = '';
    try {
      const res = await client.session.messages({ path: { id } });
      const msgs = (res?.data || []).filter((m) => m?.info?.role === 'assistant');
      last = (msgs.at(-1)?.parts || []).filter((p) => p?.type === 'text').map((p) => p.text).join('\\n');
    } catch {}
    const reason = stop(id, directory, last);
    if (reason) { try { await client.session.prompt({ path: { id }, body: { parts: [{ type: 'text', text: reason }] } }); } catch {} }
  },
});
`;

export function opencodePlugin(major = opencodeMajor()) {
  // The refusal check needs the reply text; OpenCode 2's idle hook doesn't
  // carry it, so there only autoship runs at the end of a turn.
  const spec = HOOKS.filter((h) => h.event !== 'UserPromptSubmit' && !h.only && !(h.refusal && major >= 2))
    .map((h) => ({ event: h.event, matcher: h.matcher, scripts: h.refusal ? ['refusal-check.mjs'] : h.scripts }));
  return `// rapid hooks for OpenCode ${major}. Written by rapid's hooks/install.mjs: re-run
// that instead of editing this file. It calls the same scripts the other
// harnesses run, with the same payload (tool_name, tool_input, cwd, transcript_path).
${OC_COMMON(spec)}${major >= 2 ? OC_V2 : OC_V1}`;
}

// ── Install ──────────────────────────────────────────────────────────────

function readJson(path) {
  if (!existsSync(path)) return {};
  const raw = readFileSync(path, 'utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

function backup(path) {
  if (!existsSync(path)) return;
  const bak = `${path}.rapid-bak-${new Date().toISOString().slice(0, 10)}`;
  if (!existsSync(bak)) copyFileSync(path, bak);
}

function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.rapid-tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

// What the file should hold, or null for "remove it" (OpenCode on --remove).
function desired(key, remove) {
  const h = HARNESSES[key];
  if (h.kind === 'plugin') return remove ? null : opencodePlugin();
  const cfg = readJson(h.file);
  return JSON.stringify(remove ? withoutOurs(cfg) : withOurs(cfg, h), null, 2) + '\n';
}

function current(key) {
  const f = HARNESSES[key].file;
  if (!existsSync(f)) return null;
  const raw = readFileSync(f, 'utf8');
  if (HARNESSES[key].kind === 'plugin') return raw;
  return JSON.stringify(readJson(f), null, 2) + '\n';
}

const STAMP = () => join(process.env.RAPID_HOME || join(HOME, '.rapid'), 'hooks-installed');

// Is the install older than the scripts that define it? Cheap: two stats.
export function stale() {
  try {
    const at = statSync(STAMP()).mtimeMs;
    return [fileURLToPath(import.meta.url), join(HOOKS_DIR, 'refusal-check.mjs')].some((f) => statSync(f).mtimeMs > at);
  } catch { return true; }
}

// ── Spoken spellings of the `rapid` shell command ─────────────────────────
// Dictation writes "Rapid" or "Rabbit". Where the user already said yes to the
// `rapid` shell alias (setup asks first), keep one line of extra names right
// after it, so every install and update gets them. Never adds the first alias.
const SPOKEN = ['Rapid', 'RAPID', 'rabbit', 'Rabbit', 'RABBIT'];
export const SPOKEN_LINE = `alias ${SPOKEN.map((n) => `${n}=rapid`).join(' ')}  # rapid: how dictation spells it`;
const SPOKEN_OLD = new RegExp(`^alias (?:${SPOKEN.join('|')})=rapid\\b.*$`);

function syncSpoken(mode, lines) {
  for (const name of ['.zshrc', '.bashrc', '.bash_profile']) {
    let rc = join(HOME, name);
    if (!existsSync(rc)) continue;
    try { rc = realpathSync(rc); } catch {}
    const text = readFileSync(rc, 'utf8');
    const anchor = text.match(/^alias rapid=.*$/m)?.[0];
    if (!anchor) continue;
    const kept = text.split('\n').filter((l) => !SPOKEN_OLD.test(l));
    kept.splice(kept.indexOf(anchor) + 1, 0, SPOKEN_LINE);
    const next = kept.join('\n');
    if (next === text || mode === 'remove') continue;
    if (mode === 'check') { lines.push(`Shell: spoken spellings of rapid missing (${tilde(join(HOME, name))})`); continue; }
    backup(rc);
    writeAtomic(rc, next);
    lines.push(`Shell: ${SPOKEN.join(', ')} now also run rapid (${tilde(join(HOME, name))}; open a new terminal to use them)`);
  }
}

export function run({ mode = 'install', only = null } = {}) {
  const keys = Object.keys(HARNESSES).filter((k) => (!only || only.includes(k)) && HARNESSES[k].found());
  const lines = [];
  for (const key of keys) {
    const h = HARNESSES[key];
    let want, have;
    try { want = desired(key, mode === 'remove'); have = current(key); } catch (e) {
      lines.push(`${h.name}: skipped, ${h.file} could not be read (${e.message})`);
      continue;
    }
    if (want === have || (want === null && have === null)) {
      if (mode !== 'ensure') lines.push(`${h.name}: up to date (${tilde(h.file)})`);
      continue;
    }
    if (mode === 'check') { lines.push(`${h.name}: ${have === null ? 'missing' : 'out of date'} (${tilde(h.file)})`); continue; }
    if (h.kind !== 'plugin') backup(h.file);
    if (want === null) unlinkSync(h.file); else writeAtomic(h.file, want);
    const verb = mode === 'remove' ? 'removed from' : have === null ? 'installed in' : 'updated in';
    const trust = key === 'codex' && mode !== 'remove' ? ' (Codex asks you to trust changed hooks once: /hooks)' : '';
    lines.push(`${h.name}: rapid hooks ${verb} ${tilde(h.file)}${trust}`);
  }
  if (!only) { try { syncSpoken(mode, lines); } catch {} }
  if (mode !== 'check') { try { mkdirSync(dirname(STAMP()), { recursive: true }); writeFileSync(STAMP(), JSON.stringify({ at: new Date().toISOString(), skill: SKILL_DIR, harnesses: keys }) + '\n'); } catch {} }
  if (!keys.length && mode !== 'ensure') lines.push('No agent harness found (looked for Claude Code, Codex and OpenCode).');
  return lines;
}

function isMain() {
  try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
}

if (isMain()) {
  const argv = process.argv.slice(2);
  const mode = argv.includes('--check') ? 'check' : argv.includes('--remove') ? 'remove' : argv.includes('--ensure') ? 'ensure' : 'install';
  const i = argv.indexOf('--only');
  const only = i >= 0 ? String(argv[i + 1] || '').split(',').filter(Boolean) : null;
  // A rapid worktree is a copy of the skill: hooks must point at the installed one.
  if (mode !== 'check' && existsSync(join(SKILL_DIR, '.git')) && statSync(join(SKILL_DIR, '.git')).isFile() && !argv.includes('--force')) {
    console.error(`${SKILL_DIR} is a git worktree, not the installed skill. Run the install.mjs inside the installed skill folder (or pass --force).`);
    process.exit(1);
  }
  try {
    const lines = run({ mode, only });
    if (lines.length) console.log(lines.join('\n'));
    if (mode === 'check' && lines.some((l) => /missing|out of date/.test(l))) process.exit(1);
  } catch (e) {
    console.error(`rapid hooks install failed: ${e.message}`);
    process.exit(1);
  }
}
