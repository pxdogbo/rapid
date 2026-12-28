#!/usr/bin/env node
// rapid · collab live relay
// ----------------------------------------------------------------------------
// Zero-dependency bridge that turns the file-based `## Collab` chatroom into a
// real-time, push channel between two live agent sessions — WITHOUT any polling
// loop and WITHOUT API billing (the agents stay ordinary interactive `claude`
// sessions on your subscription — or Codex CLI sessions, mixed freely).
//
// It runs in two modes from the same file:
//   • MCP server (default, no args): a stdio MCP server exposing `collab_send`
//     and `collab_register`, registered per-session via `.mcp.json`.
//   • CLI (`send` / `register` / `status`): the same actions for users who'd
//     rather shell out from the Bash tool than wire up MCP.
//
// Delivery = direct inject (live is chat-only, no doc write):
//   1. `tmux send-keys` the MESSAGE ITSELF into the peer's pane — tagged
//      `[collab from rapid/<sender> to rapid/<peer>]` for reply routing — so the peer sees your
//      message land in its chat and answers directly, with no "go read the
//      room" hop. (There is no `claude inject` yet, so tmux is the injector —
//      or Rex, through mux.mjs: live mode needs one of the two. Newlines are flattened to ⏎ for the
//      injected copy since send-keys submits on each newline.)
//   2. A successful live send writes NOTHING to the doc. The signed line is
//      appended to the PEER's `## Collab` ONLY as a fallback — when the peer
//      isn't live, is on another host, or the inject throws — so a message that
//      can't be delivered live isn't lost.
//
// Across machines (Tailscale): every relay also runs a small listener on its
// Tailscale address only (port 47823, config `collabPort`). A send to a slug
// with no session doc on this machine — or written `slug@host` — goes straight
// to the peer's listener over the tailnet, which types it into the peer's pane
// exactly as a local send would. No server in the middle, nothing to sign up
// for; the tailnet is the access control, plus an optional shared secret
// (config `collabToken`, same value on both machines). See README → "Across
// machines".
//
// Nothing here loops or polls. The agents only act when a message lands; the
// relay only runs when an agent sends. A missed live inject (peer not
// reachable) merely DELAYS a message — never loses it — because the fallback
// appends the full line to the room, and the peer reads every unread line on
// its next `collab`.
//
// Identity is derived, never hardcoded: a session's slug comes from matching
// the process cwd against the `**Worktree:**` header in ~/.rapid/sessions/*.md,
// and its tmux pane from $TMUX_PANE (recorded into ~/.rapid/collab-panes.json).
// ----------------------------------------------------------------------------

import { homedir, hostname, networkInterfaces } from 'node:os';
import { join, basename } from 'node:path';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
} from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mux, myPane, myServer, rexBin, namePane, backgroundChat, backgroundSlug, bindBackground, labelledPane } from './mux.mjs';
import { addMail, readMail, markFrom, format as formatMail, isLong, subjectOf } from '../inbox.mjs';

import { pin, inviteLine } from './invite-pane.mjs';

const VERSION = '0.3.0';

// ── Paths (honor config.json path overrides, else ~/.rapid defaults) ────────
function rapidHome() {
  return process.env.RAPID_HOME || join(homedir(), '.rapid');
}
function readConfig() {
  const f = join(rapidHome(), 'config.json');
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}
function sessionsDir() {
  const cfg = readConfig();
  // `sessionsRoot` is the documented config key (references/setup.md).
  const p = cfg?.sessionsRoot;
  return p ? expand(p) : join(rapidHome(), 'sessions');
}
function expand(p) {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p;
}
function panesFile() {
  return join(rapidHome(), 'collab-panes.json');
}

// ── Pane registry ───────────────────────────────────────────────────────────
function readRegistry() {
  const f = panesFile();
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
}
function writeRegistry(reg) {
  mkdirSync(rapidHome(), { recursive: true });
  writeFileSync(panesFile(), JSON.stringify(reg, null, 2) + '\n');
}

// ── Slug resolution: cwd → worktree → slug ──────────────────────────────────
function slugForCwd(cwd) {
  const dir = sessionsDir();
  if (!existsSync(dir)) return null;
  let best = null;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const body = readFileSync(join(dir, file), 'utf8');
    const m = body.match(/^\*\*Worktree:\*\*\s*(.+?)\s*$/m);
    if (!m) continue;
    const wt = expand(m[1].trim());
    if (wt === 'n/a') continue;
    // cwd is inside (or equal to) the worktree → this is our session.
    if (cwd === wt || cwd.startsWith(wt + '/')) {
      if (!best || wt.length > best.wt.length) {
        best = { slug: file.replace(/\.md$/, ''), wt };
      }
    }
  }
  return best ? best.slug : null;
}

// This session's slug. Claude Code starts the relay in the session's worktree,
// but other hosts (Codex CLI) may start MCP servers elsewhere — so if the cwd
// doesn't resolve, fall back to the directory of the tmux pane we were launched
// from, which the collab launcher always opens in the worktree.
// The chat that made this tool call, when it said who it is (`as`). One relay
// process can serve more than one chat: a background host runs several jobs,
// each in a pane it was not started in. So a chat's own word beats every guess
// below (2026-12-28: the Afterglow driver's sends were signed kinetic-shuttle
// and its inbox_read returned kinetic-shuttle's mail).
const callAs = new AsyncLocalStorage();
function mySlug() {
  const as = callAs.getStore();
  if (as) return as;
  return guessedSlug();
}
function guessedSlug() {
  const slug = slugForCwd(process.cwd());
  if (slug) return slug;
  if (backgroundChat()) return backgroundSlug();
  if (!myPane()) return null;
  try {
    const paneDir = mux(['display-message', '-p', '-t', myPane(), '#{pane_current_path}']).trim();
    const fromPane = paneDir ? slugForCwd(paneDir) : null;
    if (fromPane) return fromPane;
  } catch {
    // fall through to the pane binding
  }
  return boundSlug();
}

// A chat started at the repo root (`rapid-collab solo`) never sits in its
// session's worktree, so the directory can't name it. `bind <slug>` records
// "this tmux pane is <slug>" instead. The tmux server pid is stored with it:
// pane ids restart from %0 on a new server, so a binding only counts on the
// server that made it. (Rex pane ids are never reused; their server is `rex`.)
const tmuxServer = myServer;
function boundSlug() {
  const pane = myPane();
  if (!pane) return null;
  const reg = readRegistry();
  for (const [slug, e] of Object.entries(reg)) {
    if (e && e.bound && e.pane === pane && e.tmux === tmuxServer() &&
        (!e.host || e.host === hostname())) return slug;
  }
  return null;
}

function docPathForSlug(slug) {
  const dir = sessionsDir();
  const live = join(dir, `${slug}.md`);
  if (existsSync(live)) return live;
  const archived = join(dir, 'archive', `${slug}.md`);
  if (existsSync(archived)) return archived;
  return null;
}

// ── Append a line into a doc's `## Collab` section ──────────────────────────
function appendCollabLine(slug, line) {
  const path = docPathForSlug(slug);
  if (!path) throw new Error(`no session doc for "${slug}"`);
  let body = readFileSync(path, 'utf8');
  if (!/^## Collab\s*$/m.test(body)) {
    // Older doc with no room yet — create the section at the end.
    body = body.replace(/\s*$/, '\n') + '\n## Collab\n';
  }
  const lines = body.split('\n');
  const start = lines.findIndex((l) => /^## Collab\s*$/.test(l));
  // End of the section = next "## " heading after start, else EOF.
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      end = i;
      break;
    }
  }
  // Insert after the last non-blank line of the section.
  let insertAt = start + 1;
  for (let i = end - 1; i > start; i--) {
    if (lines[i].trim() !== '') {
      insertAt = i + 1;
      break;
    }
  }
  lines.splice(insertAt, 0, line);
  writeFileSync(path, lines.join('\n'));
  return path;
}

// ── tmux poke ────────────────────────────────────────────────────────────────
// Synchronous sleep (the relay is fully sync; no event loop to yield to).
const settle = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// OpenCode draws its chat box as `┃` lines closed by a `╹▀▀▀` rule, with the
// agent and model on the last line. Returns the typed text ('' when empty), or
// null when the screen has no such box (another agent, or a question is open).
function openCodeBox(lines) {
  let end = lines.length - 1;
  while (end >= 0 && !/^\s*╹▀{5,}/.test(lines[end])) end--;
  if (end < 0) return null;
  // On a wide screen OpenCode shows a sidebar beside the box, on the same lines.
  // The rule under the box is as wide as the box: read no further than that.
  const left = lines[end].indexOf('╹');
  const right = left + lines[end].slice(left).match(/^╹▀+/)[0].length;
  const box = [];
  for (let i = end - 1; i >= 0 && /^\s*┃/.test(lines[i]); i--) box.unshift(lines[i].slice(left + 1, right).trim());
  return box.slice(0, -1).join(' ').trim();
}

// Where text can be typed: a tmux pane (`%12`), or a Rex pane (`block:<id>`).
function typist(target) {
  // A full Rex id (`block:<uuid>`) also names its session, so it works from any
  // session; a label or short id only works within the sender's own.
  const full = /^block:[0-9a-f-]{36}$/.test(target);
  const rex = !/^block:/.test(target) ? null : full ? ['-s', target, '-b', target] : ['-b', target.slice(6)];
  const sh = (cmd, args) => execFileSync(cmd, args, { stdio: 'pipe' }).toString();
  return rex
    ? {
        text: (t) => sh(rexBin() || 'rex', ['send', ...rex, '--', t]),
        enter: () => sh(rexBin() || 'rex', ['send-key', ...rex, 'enter']),
        screen: () => sh(rexBin() || 'rex', ['capture', ...rex]).replace(/\s+$/, '').split('\n').slice(-60),
      }
    : {
        // A pane that is scrolled back, or showing tmux's own output, takes keys
        // as commands for that view and drops them. Close the view first.
        text: (t) => {
          if (sh('tmux', ['display-message', '-p', '-t', target, '#{pane_in_mode}']).trim() !== '0') sh('tmux', ['send-keys', '-t', target, '-X', 'cancel']);
          sh('tmux', ['send-keys', '-t', target, '-l', '--', t]);
        },
        enter: () => sh('tmux', ['send-keys', '-t', target, 'Enter']),
        screen: () => sh('tmux', ['capture-pane', '-t', target, '-p']).replace(/\s+$/, '').split('\n'),
      };
}

// Is `text` still sitting in the chat box at the bottom of this screen?
// Compared without spaces, because a narrow pane wraps the text over several
// lines. A long message is folded into "[Pasted text #1 +9 lines]" (Codex:
// "[Pasted Content 1200 chars]", OpenCode: "[Pasted ~9 lines]"), which hides
// the words, so that marker counts as still there too.
function boxHolds(lines, text) {
  const squash = (t) => t.replace(/\s+/g, '');
  let box = openCodeBox(lines);
  if (box === null) {
    let at = lines.length - 1;
    while (at >= 0 && !/^\s*[❯›!]/.test(lines[at])) at--;
    // No prompt on screen: a long text has pushed it off the top.
    const rest = lines.slice(Math.max(at, 0));
    const end = rest.findIndex((l, i) => i > 0 && (/^\s*─{5,}/.test(l) || (/^\s*›/.test(rest[0]) && !l.trim())));
    box = (end === -1 ? rest : rest.slice(0, end)).join(' ');
  }
  return squash(box).includes(squash(text).slice(-24)) || /\[Pasted\s+(text|content|~?\d)/i.test(box);
}

// Type a message into a chat and make sure it was sent. An Enter that arrives
// while the app is still taking in the text is swallowed, and the message then
// sits in the box, which nobody can tell from silence. So: wait, press Enter,
// look at the box, and press again until the text has left it.
function typeInto(target, text) {
  // Claude Code saves /model and /effort as the default for every chat on the
  // Mac. A rider's model goes on its launch line (`rapid add-rider --model`).
  if (/^\s*\/(?:model|effort)\b/i.test(text)) {
    throw new Error("/model and /effort change the user's default for every chat; open the rider with `rapid add-rider --model <m> --effort <e>` instead");
  }
  const t = typist(target);
  if (t.screen().slice(-14).some((l) => /enter to (confirm|select)|enter (confirm|continue)\b|esc to cancel|△\s*(permission|question)/i.test(l))) {
    throw new Error('it is showing a question, and Enter would answer it');
  }
  t.text(text);
  settle(150 + Math.min(text.length, 1500));
  for (let attempt = 1; attempt <= 6; attempt++) {
    t.enter();
    settle(300 * attempt);
    let lines;
    try { lines = t.screen(); } catch { return; } // pane gone: nothing left to check
    if (!boxHolds(lines, text)) return;
  }
  throw new Error('typed it, but Enter never sent it, so it is still sitting in the chat box');
}

// A chat's relay runs for as long as the chat does, so it types through a fresh
// process: a fix to the code above then reaches chats that are already open.
function tmuxPoke(pane, word = 'collab') {
  try {
    execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'type', pane, word], { stdio: 'pipe' });
  } catch (e) {
    throw new Error((e.stderr?.toString() || e.message).trim());
  }
}
// Who is actually in that pane right now? Pane ids are reused: after a tmux
// restart (or a closed pane) "%0" can belong to a chat in a different repo.
// Before typing into a pane, confirm it is still the peer: same tmux server
// that registered it, and its current directory is the peer's worktree (or,
// for a pane bound with `bind`, the peer's repo). Returns null when it checks
// out, else the reason it doesn't.
function docHeader(slug, name) {
  const path = docPathForSlug(slug);
  if (!path) return null;
  const m = readFileSync(path, 'utf8').match(new RegExp(`^\\*\\*${name}:\\*\\*\\s*(.+?)\\s*$`, 'm'));
  return m && m[1].trim() !== 'n/a' ? expand(m[1].trim()) : null;
}
function paneMismatch(to, peer) {
  let out;
  try {
    out = mux(['display-message', '-p', '-t', peer.pane, '#{pid}\t#{pane_current_path}']).trim();
  } catch {
    return `pane ${peer.pane} no longer exists`;
  }
  const [server, dir = ''] = out.split('\t');
  if (peer.tmux && peer.tmux !== server) {
    return `pane ${peer.pane} is from an older tmux server (tmux restarted; the id now belongs to another chat, in ${dir})`;
  }
  if (slugForCwd(dir) === to) return null;
  const repo = docHeader(to, 'Repo');
  if (peer.bound && peer.tmux && repo && (dir === repo || dir.startsWith(repo + '/'))) return null;
  // A chat opened in the folder above its project: its label settles it.
  if (repo && dir && repo.startsWith(dir + '/') && labelledPane(to)?.pane === peer.pane) return null;
  return `pane ${peer.pane} is now a different chat (in ${dir}), not rapid/${to}`;
}

function inTmux() {
  return !!myPane();
}

// ── Pane names: "<project> · <driver|rider|solo> · <slug>" ──────────────────
// One rule for every place a chat can be labelled (a Rex pane, a tmux pane, a
// Claude Code session), so the user can tell the chats apart at a glance.
// The role comes from the roster: a `**Room**` line names the driver, and a
// rider's own doc points at its room. No roster = a chat working by itself.
function roleOf(slug) {
  const me = new RegExp(`rapid/${slug.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`);
  let role = null;
  let files = [];
  try { files = readdirSync(sessionsDir()).filter((f) => f.endsWith('.md')); } catch {}
  for (const file of files) {
    let body;
    try { body = readFileSync(join(sessionsDir(), file), 'utf8'); } catch { continue; }
    for (const line of body.split('\n')) {
      const roster = /^\*\*Room\*\* ·/.test(line) && me.test(line);
      const pointer = file === `${slug}.md` && /collab opened with rapid\//.test(line);
      if (!roster && !pointer) continue;
      const lead = line.match(/(?:driver|lead): rapid\/([\w-]+)/);
      if (lead && lead[1] === slug) return 'driver';
      if (lead || /you are a rider/.test(line)) role = 'rider';
    }
  }
  // A chat started with `rapid start` is a driver before it has any riders.
  return role || (process.env.RAPID_ROLE === 'driver' ? 'driver' : 'solo');
}
function paneName(slug) {
  const repo = docHeader(slug, 'Repo');
  const project = repo ? basename(repo.replace(/\/+$/, '')) : '';
  return [project, roleOf(slug), slug].filter(Boolean).join(' · ');
}
// Make sure something closes this rider when it is done (riders.mjs). The
// launcher starts that watcher too, but it doesn't survive a restart of the Mac.
function watchRider(slug, pane) {
  if (!pane || roleOf(slug) !== 'rider') return;
  try { spawn(process.execPath, [join(fileURLToPath(import.meta.url), '..', 'riders.mjs'), 'ensure', '--pane', pane], { detached: true, stdio: 'ignore' }).unref(); } catch {}
}
// Put the name on a pane. `"paneNames": false` in config.json turns this off.
function labelPane(slug, pane) {
  if (readConfig().paneNames === false || !pane) return;
  try { namePane(pane, paneName(slug)); } catch {}
}

function hhmm(now = currentDate()) {
  return `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
}
// Wrapped so the one unavoidable clock read is easy to find/stub.
function currentDate() {
  return new Date();
}

// ── Actions (shared by CLI + MCP) ───────────────────────────────────────────
function doRegister() {
  const slug = mySlug();
  if (!slug) {
    return {
      ok: false,
      msg: process.env.RAPID_ROLE === 'driver'
        ? 'This is a driver pane: it sits at the repo root, so there is no worktree to register yet — that is expected. Reuse an empty session or create a fresh one (SKILL.md Step 2a/2b), then run `node relay.mjs bind <slug>`.'
        : 'Not inside a rapid worktree — cannot resolve this session slug. Run from the session worktree, or bind this pane to a session with `node relay.mjs bind <slug>`.',
    };
  }
  if (backgroundChat()) return doBind(slug);
  if (!inTmux()) {
    return {
      ok: false,
      slug,
      msg: `Session "${slug}" is not running inside tmux or Rex. Live mode needs one of them; falling back to doc-mode collab.`,
    };
  }
  const reg = readRegistry();
  const prev = reg[slug];
  const keepBound = prev && prev.bound && prev.pane === myPane() &&
    prev.tmux === tmuxServer();
  // Codex and OpenCode run this relay from one background server shared by all
  // their chats, so $TMUX_PANE can be missing or belong to another window. The
  // launcher binds those panes itself; never replace a good entry with a guess.
  if (prev && prev.pane && prev.pane !== myPane() && !paneMismatch(slug, prev) &&
      paneMismatch(slug, { pane: myPane(), tmux: tmuxServer() })) {
    return { ok: true, slug, msg: `"${slug}" is already registered → pane ${prev.pane}.` };
  }
  reg[slug] = {
    pane: myPane(),
    host: hostname(),
    updated: hhmm(),
    tmux: tmuxServer(),
    ...(keepBound ? { bound: true } : {}),
  };
  writeRegistry(reg);
  // Only a pane that is clearly this session's: a shared relay can guess wrong.
  if (!paneMismatch(slug, reg[slug])) labelPane(slug, reg[slug].pane);
  return { ok: true, slug, msg: `Registered "${slug}" → pane ${reg[slug].pane}.` };
}

// Bind this tmux pane to a session by name (see boundSlug above).
function doBind(slug) {
  if (!slug) return { ok: false, msg: 'bind requires a session slug.' };
  if (!docPathForSlug(slug)) return { ok: false, msg: `No session "${slug}" found to bind.` };
  if (backgroundChat()) return bindFromBackground(slug);
  if (!inTmux()) {
    return { ok: false, slug, msg: 'Not inside tmux or Rex — nothing to bind.' };
  }
  const reg = readRegistry();
  const pane = myPane();
  // One slug per pane: drop any older binding of this same pane.
  for (const [k, e] of Object.entries(reg)) {
    if (k !== slug && e && e.bound && e.pane === pane && e.tmux === tmuxServer()) delete reg[k];
  }
  reg[slug] = { pane, host: hostname(), updated: hhmm(), bound: true, tmux: tmuxServer() };
  writeRegistry(reg);
  labelPane(slug, pane);
  return { ok: true, slug, msg: `Bound pane ${pane} → "${slug}".` };
}

// A chat in the background can't see its pane (mux.mjs → myPane), so it says
// which session it is and leaves that session's pane as it was: the pane it was
// in before it went to the background. Never claims the pane it inherited.
function bindFromBackground(slug) {
  bindBackground(slug);
  const reg = readRegistry();
  const old = reg[slug];
  if (old?.pane && !paneMismatch(slug, old)) return { ok: true, slug, msg: `Bound this background chat → "${slug}", in pane ${old.pane}.` };
  const found = labelledPane(slug);
  if (!found) return { ok: true, slug, msg: `Bound this background chat → "${slug}". No pane carries its name, so riders can't open beside it and messages to it wait in its doc.` };
  reg[slug] = { pane: found.pane, host: hostname(), updated: hhmm(), bound: true, tmux: found.server };
  writeRegistry(reg);
  return { ok: true, slug, msg: `Bound this background chat → "${slug}", in pane ${found.pane}.` };
}

// A peer that never registered (or whose registration went stale) is often
// still open in a tmux pane on this machine: a rider in its worktree, or a
// driver chat at the repo root. Find it so the message goes live instead of
// asking the user to relay. Only an unambiguous match counts: the one agent
// pane inside the peer's worktree. The match is then bound to the peer, so
// the next send is direct. (The receiver still checks the message is for it.)
const SHELLS = new Set(['zsh', 'bash', 'fish', 'sh', 'dash', 'tmux', 'login']);
function findPeerPane(to) {
  let out;
  try {
    out = mux(['list-panes', '-a', '-F', '#{pane_id}\t#{pid}\t#{pane_current_command}\t#{pane_current_path}']);
  } catch {
    return null;
  }
  const self = myPane();
  const panes = out.trim().split('\n').filter(Boolean).map((l) => {
    const [pane, server, cmd, dir = ''] = l.split('\t');
    return { pane, server, cmd, dir };
  }).filter((p) => p.pane !== self && !SHELLS.has(p.cmd));
  const inWorktree = panes.filter((p) => slugForCwd(p.dir) === to);
  if (inWorktree.length === 1) return inWorktree[0];
  const named = labelledPane(to);
  const hit = named && panes.find((p) => p.pane === named.pane);
  if (hit) return hit;
  // A driver chat at the repo root can't be told apart from other sessions'
  // chats in the same repo by its directory; it registers itself instead
  // (hooks/register-pane.mjs on its first session-doc write).
  return null;
}

function adoptPeerPane(to, reg) {
  const found = findPeerPane(to);
  if (!found) return null;
  reg[to] = { pane: found.pane, host: hostname(), updated: hhmm(), bound: true, tmux: found.server };
  writeRegistry(reg);
  return reg[to];
}

async function doSend(to, message) {
  if (!to || !message) {
    return { ok: false, msg: 'collab_send requires `to` (peer slug) and `message`.' };
  }
  if (/^invite:[0-9a-f]{8}$/.test(to)) {
    const { rooms, act } = await import('./invite.mjs');
    const key = to.slice(7);
    const room = rooms().find(r => r.key === key);
    if (!room?.session || room.session !== mySlug()) {
      return { ok:false, msg:'Use rapid invite send from the room owner’s session.' };
    }
    return act(key,'send',message).then(() => ({ ok:true, msg:'Sent to Rapid Invite ' + key }));
  }
  const from = mySlug();
  if (!from) {
    return { ok: false, msg: "Cannot resolve sender slug: this pane isn't registered. Run `node ~/.claude/skills/rapid/references/collab-live/relay.mjs bind <your-slug>` (instant, local), then resend." };
  }
  watchRider(from, readRegistry()[from]?.pane);
  // `slug@host` → that machine, over the tailnet. A plain slug that names no
  // session here is looked for on the other machines in the tailnet.
  const at = to.indexOf('@');
  if (at > 0) return sendRemote(from, to.slice(0, at), message, to.slice(at + 1));
  if (!docPathForSlug(to)) return sendRemote(from, to, message, null);
  return deliverLocal(from, to, message);
}

// Deliver to a session that lives on THIS machine. `from` is the sender's slug,
// or `slug@host` for a message that arrived over the tailnet.
// Is `slug` a driver (its doc names itself as the driver, or leads a room)?
function isDriver(slug) {
  try {
    const body = readFileSync(docPathForSlug(slug), 'utf8');
    const own = body.match(/^\*\*Driver:\*\*.*?rapid\/([\w-]+)/m)?.[1];
    const room = body.match(/^\*\*Room\*\*.*?(?:driver|lead): rapid\/([\w-]+)/im)?.[1];
    return own === slug || room === slug;
  } catch { return false; }
}

// Writing to a peer answers what it left in this chat's inbox: mark those read,
// so the inbox (and Rapid Dash) never shows handled messages as new.
function answered(to, res) {
  const me = mySlug();
  if (!me || !to || /^invite:/.test(to)) return res;
  let ids = [];
  try { ids = markFrom(me, to); } catch {}
  return ids.length ? { ...res, msg: `${res.msg} (Inbox: ${ids.join(', ')} from rapid/${String(to).split('@')[0]} marked read.)` } : res;
}

// A long message to a driver is filed in its inbox, and only a one-line ping
// goes into its chat; the driver reads it with inbox_read when it has a moment.
function fileForDriver(from, to, message) {
  if (!isLong(message)) return null;
  let senderDriver = null;
  try { senderDriver = readFileSync(docPathForSlug(from.split('@')[0]), 'utf8').match(/^\*\*Driver:\*\*.*?rapid\/([\w-]+)/m)?.[1]; } catch {}
  if (senderDriver !== to && !isDriver(to)) return null;
  try {
    const id = addMail(to, from, message);
    return { id, ping: `📬 ${id} from rapid/${from}: ${subjectOf(message)} (in your inbox; read it with inbox_read ${id})` };
  } catch { return null; }
}

function deliverLocal(from, to, message) {
  const filed = fileForDriver(from, to, message);
  if (filed) message = filed.ping;
  const note = filed ? ` It was long, so the full text is in rapid/${to}'s inbox as ${filed.id} and its chat got a one-line ping.` : '';
  const res = deliverPing(from, to, message);
  return note && res.ok ? { ...res, msg: res.msg + note } : res;
}

// The project a session works in (its repo folder's name), or null.
function projectOf(slug) {
  try {
    const repo = readFileSync(docPathForSlug(slug), 'utf8').match(/^\*\*Repo:\*\*\s*(\S.*?)\s*$/m)?.[1];
    return repo && /^[~/]/.test(repo) ? basename(expand(repo)) : null;
  } catch { return null; }
}
// A message between two projects is most often sent to the wrong chat: say so
// to both sides. Null when they share a project or one has none.
function crossProject(from, to) {
  const a = projectOf(String(from).split('@')[0]), b = projectOf(to);
  return a && b && a !== b ? { from: a, to: b } : null;
}

function deliverPing(from, to, message) {
  const line = `- [${hhmm()}] rapid/${from} → rapid/${to}: ${message}`;

  // Poke the peer if it's registered live and we can reach its pane.
  const reg = readRegistry();
  let peer = reg[to];
  // Not registered, or registered to a pane that is now someone else: look
  // for the peer's pane before giving up on live delivery.
  if (!peer || !peer.pane || (!(peer.host && peer.host !== hostname()) && paneMismatch(to, peer))) {
    const stale = peer && peer.pane ? paneMismatch(to, peer) : null;
    peer = adoptPeerPane(to, reg) || (stale ? peer : null);
  }
  if (!peer || !peer.pane) {
    const path = docPathForSlug(to);
    if (path && path.includes('/archive/') && /^\*\*Closed:\*\*/m.test(readFileSync(path, 'utf8'))) {
      return { ok: false, msg: `NOT delivered: rapid/${to} finished its work and was closed. Give this to a free rider, or add a new one.` };
    }
    // Doc-mode: the peer isn't live, so its `## Collab` room IS the medium —
    // write the line so it's picked up on the peer's next `collab`.
    appendCollabLine(to, line);
    return {
      ok: true,
      delivered: 'doc-only',
      msg: `Posted to rapid/${to}'s room. It isn't registered and no tmux or Rex pane on this machine is clearly rapid/${to}. Before asking the user anything, look yourself: \`tmux list-panes -a -F '#{pane_id} #{pane_current_path}'\` and \`tmux capture-pane -p -t <pane>\` to spot it; if you find it, add it to ~/.rapid/collab-panes.json as { "pane": "<id>", "bound": true, "tmux": "<server pid>", "host": "<this host>" } and resend. Only if it isn't open in tmux at all, ask the user to say \`collab\` in that chat once.`,
    };
  }
  if (peer.host && peer.host !== hostname()) {
    // Cross-host: can't reach the pane, so fall back to the doc room.
    appendCollabLine(to, line);
    return {
      ok: true,
      delivered: 'doc-only',
      msg: `Posted to rapid/${to}'s room, but its pane is on a different host (${peer.host}); can't poke across machines — ask the user to relay once.`,
    };
  }
  // Live delivery: type the MESSAGE ITSELF into the peer's pane (not the word
  // "collab"), so the two agents converse directly — the peer sees your message
  // land in its chat and answers, with no "go read the room" hop. The minimal
  // `[collab from rapid/<from> to rapid/<to>]` tag is routing only: it tells the
  // receiver who to reply to, and lets it notice a message meant for someone else (via collab_send back to <from>), not an attribution. Newlines
  // are flattened to ⏎ because send-keys submits on each newline.
  //
  // A successful live send writes NOTHING to the doc: live mode is chat-only,
  // and `## Collab` is reserved for doc-mode rooms plus the hand-written roster
  // line. Only if the pane injection fails do we fall back to the doc (below)
  // so the message isn't lost.
  // Never type into a pane that isn't the peer any more (see paneMismatch).
  const wrong = paneMismatch(to, peer);
  if (wrong) {
    delete reg[to];
    writeRegistry(reg);
    appendCollabLine(to, line);
    return {
      ok: true,
      delivered: 'doc-only',
      msg: `NOT delivered live: ${wrong}. Dropped the stale registration and posted to rapid/${to}'s room instead. Don't resend — tell the user rapid/${to} isn't reachable live and ask which chat is ${to} now.`,
    };
  }
  const oneLine = String(message).replace(/\s*\r?\n\s*/g, ' ⏎ ').trim();
  // A rider's chat isn't read by the user, so say where the answer goes. Reaches
  // every agent, also one whose harness can't run the rider-voice hook.
  const where = roleOf(to) === 'rider' ? ` (Answer with collab_send to ${from}, not in this chat.)` : '';
  const cross = crossProject(from, to);
  const other = cross ? ` (Sent from ${cross.from}, another project. Not about your work? Tell rapid/${from} right away with collab_send that it reached the wrong chat.)` : '';
  const payload = `[collab from rapid/${from} to rapid/${to}] ${oneLine}${where}${other}`;
  try {
    tmuxPoke(peer.pane, payload);
    watchRider(to, peer.pane);
  } catch (e) {
    // Injection failed — fall back to the doc room so the message survives.
    appendCollabLine(to, line);
    return {
      ok: true,
      delivered: 'doc-only',
      msg: `Posted to rapid/${to}'s room, but typing into pane ${peer.pane} failed (${e.message}). The peer will see it on its next \`collab\`.`,
    };
  }
  return {
    ok: true,
    delivered: 'live',
    msg: `Delivered live — your message is now in rapid/${to}'s chat (pane ${peer.pane}); it will answer directly.` +
      (cross ? ` Heads-up: rapid/${to} works on ${cross.to}, not ${cross.from}. If you meant another chat, tell rapid/${to} to ignore it and resend to the right one.` : ''),
  };
}

// ── Run a command in a rider's chat (`!` shell mode) ────────────────────────
// Agents get stuck on commands their own tool can't run — a sign-in that opens
// the browser, a command that needs a real terminal — and used to ask the user
// to type `! <command>`. In a live collab the driver types it into a rider's
// chat instead: Claude Code and Codex both run a line that starts with `!` as
// the user's own shell command and print the output in that chat (Claude Code
// then lets the rider answer it; Codex waits, so the relay pokes it). The line
// carries a shell comment saying who ran it and for whom, so the rider and the
// user watching the pane can tell. Local tmux only; never across machines.
//
// This is not a way around a refusal. Commands that are irreversible, need the
// user's password, publish, or would print a secret are refused here and go to
// the user; the skill adds the rest (never re-run what a permission check, a
// hook or the user turned down).
const RUN_REFUSE = [
  [/\bsudo\b/, 'it needs your password (sudo)'],
  [/\brm\s+-[A-Za-z]*[rRf]/, 'it deletes files'],
  [/\bgit\s+push\b[^|;&]*(\s-f\b|\s--force)/, 'it force-pushes'],
  [/\bgit\s+(reset\s+--hard|clean\s+-[A-Za-z]*f|filter-branch|filter-repo)\b/, 'it throws away work or rewrites history'],
  [/\s--prod(uction)?\b|\bnpm\s+publish\b|\beas\s+submit\b|\bdb\s+push\b|\bmigrate\s+deploy\b|\bterraform\s+(apply|destroy)\b/, 'it changes production or publishes'],
  [/\|\s*(ba|z|da)?sh\b/, 'it pipes a download into a shell'],
  [/\bgh\s+auth\s+token\b|\bsecurity\s+find-(generic|internet)-password\b|\bprintenv\b|\bop\s+(read|item\s+get)\b/, 'it would print a secret into the chat'],
  [/\b(shutdown|reboot|halt|mkfs\w*)\b|\bdiskutil\s+(erase|zero)\w*|\bdd\s+if=/, 'it can damage the machine'],
];
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][0-9A-Za-z]/g;
const sleepAsync = (ms) => new Promise((r) => setTimeout(r, ms));

function paneScreen(pane, { history = 0, escapes = false } = {}) {
  const args = ['capture-pane', '-p', '-J', '-t', pane];
  if (history) args.push('-S', `-${history}`);
  if (escapes) args.push('-e');
  return mux(args);
}

// What the chat box at the bottom of an agent pane holds right now.
// busy: the agent is working ("esc to interrupt"; OpenCode: "esc interrupt").
// empty: a prompt (❯ Claude Code, › Codex) with nothing after it but spaces or
//   dimmed placeholder text. typed: anything else — unsent text someone is
//   writing, a half-typed `!`, or a menu. unknown: no chat box on screen.
// A narrow pane cuts the hint short ("esc to inte…"), so the spinner lines count
// too: Claude Code's `✻ Thinking…` (a finished turn reads `✻ Cooked for 1s`),
// Codex's `• Working (12s …`.
const BUSY = /\besc (to )?interrupt\b|\besc( t?o?)?( i\w*)?…|^\s*[✻✳✶✢✽·*] \S+…|^\s*• Working\b/i;
function composerState(pane) {
  const raw = paneScreen(pane, { escapes: true }).replace(/\s+$/, '').split('\n').slice(-20);
  const plain = raw.map((l) => l.replace(ANSI, ''));
  if (plain.some((l) => BUSY.test(l))) return { state: 'busy' };
  if (plain.some((l) => /△\s*(Permission|Question)/i.test(l))) return { state: 'typed', agent: 'opencode' };
  const oc = openCodeBox(plain);
  if (oc !== null) return { state: oc === '' ? 'empty' : 'typed', agent: 'opencode' };
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = plain[i].match(/^\s*([❯›!])/);
    if (!m) continue;
    const agent = m[1] === '›' ? 'codex' : m[1] === '❯' ? 'claude' : null;
    if (m[1] === '!') return { state: 'typed', agent };
    const shown = raw[i]
      .replace(/\x1b\[(?:2|90)m.*?(?:\x1b\[(?:0|22|39)?m|$)/g, '') // dimmed placeholder
      .replace(ANSI, '');
    const rest = shown.slice(shown.indexOf(m[1]) + 1);
    return { state: rest.trim() === '' ? 'empty' : 'typed', agent };
  }
  return { state: 'unknown' };
}

// The peer's pane, checked the same way a live send checks it.
function localPeer(to) {
  const reg = readRegistry();
  let peer = reg[to];
  if (peer && peer.host && peer.host !== hostname()) {
    return { error: `rapid/${to} runs on another machine (${peer.host}); a run only works on this one` };
  }
  if (!peer || !peer.pane || paneMismatch(to, peer)) peer = adoptPeerPane(to, reg);
  if (!peer || !peer.pane) return { error: `rapid/${to} has no open tmux or Rex pane on this machine` };
  const wrong = paneMismatch(to, peer);
  if (wrong) return { error: wrong };
  return { peer };
}

// Where the run stands on screen, found by its tag. Claude Code prints
// `!  <command>`, then `⎿  Running…` or the output so far with a timer, and
// starts the rider's reply (`⏺`, or a spinner line) once it finishes. Codex
// prints `• Running <command>`, which becomes `• You ran <command>`. Both show
// "esc to interrupt" while anything runs. Output = the indented lines under
// the tag, up to the next thing at the left edge (a reply, a separator, the
// chat box); right-aligned notices just above the chat box are dropped.
function runProgress(pane, tag) {
  const lines = paneScreen(pane, { history: 3000 }).split('\n').map((l) => l.replace(/\s+$/, ''));
  const at = lines.findIndex((l) => l.includes(tag));
  if (at === -1) return { found: false };
  const out = [];
  let replied = false;
  for (const l of lines.slice(at + 1)) {
    if (/^(⏺|[✻✳✶✢✽·*] \S)/.test(l)) { replied = true; break; }
    if (/^(• |─{5,}|[❯›]\s)|^\s*Worked for\b/.test(l)) break;
    if (/^\s*\+ Show details$/.test(l)) continue;
    out.push(l);
  }
  while (out.length && (!out[out.length - 1].trim() || /^\s{30,}\S/.test(out[out.length - 1]))) out.pop();
  const bottom = lines.filter((l) => l.trim()).slice(-12);
  const busy = bottom.some((l) => /esc to interrupt/i.test(l));
  const started = /Running…/.test(lines.slice(at + 1, at + 3).join('\n'));
  const done = replied || /^\s*• You ran\b/.test(lines[at]) || (!busy && !started);
  return {
    found: true,
    running: !done,
    out: out.map((l) => l.replace(/^\s*[⎿└]\s*/, '').replace(/^\s{2,5}/, '')),
  };
}

function logRun(entry) {
  try {
    mkdirSync(rapidHome(), { recursive: true });
    const f = join(rapidHome(), 'collab-runs.log');
    const prev = existsSync(f) ? readFileSync(f, 'utf8') : '';
    writeFileSync(f, prev + `${currentDate().toISOString()} ${entry}\n`);
  } catch {
    /* the log is a courtesy; never fail a run over it */
  }
}

async function doRun(to, command, opts = {}) {
  const cmd = String(command || '').trim();
  if (!to || !cmd) return { ok: false, msg: 'collab_run needs `to` (the rider whose chat runs it) and `command`.' };
  if (/[\r\n]/.test(cmd)) return { ok: false, msg: 'One line only: a newline would send the rest as a chat message. Join the steps with && or put them in a script file.' };
  if (cmd.length > 2000) return { ok: false, msg: 'Too long for one chat line (2000 characters max). Put it in a script file and run that.' };
  for (const [re, why] of RUN_REFUSE) {
    if (re.test(cmd)) {
      return { ok: false, msg: `Not running this in a rider's chat: ${why}. This one goes to the user. Ask them in the first line of your reply, with the exact line to paste: \`! ${cmd}\`` };
    }
  }
  const from = mySlug();
  if (!from) return { ok: false, msg: "Can't tell which session you are: bind this pane first (`node ~/.claude/skills/rapid/references/collab-live/relay.mjs bind <your-slug>`), then run again." };
  const forSlug = String(opts.for || from);
  if (to.includes('@')) return { ok: false, msg: 'A run only works on this machine: pick a rider here.' };
  if (to === from) return { ok: false, msg: "You can't run it in your own chat (you'd be typing into yourself mid-turn). Pick a rider." };
  const found = localPeer(to);
  if (found.error) return { ok: false, msg: `Can't run it in rapid/${to}'s chat: ${found.error}. Pick another rider.` };
  const { pane } = found.peer;
  if (pane === myPane()) return { ok: false, msg: 'That pane is your own chat. Pick a rider.' };

  let box;
  try {
    box = composerState(pane);
  } catch (e) {
    return { ok: false, msg: `Couldn't read rapid/${to}'s screen (${e.message}). Pick another rider.` };
  }
  if (box.state === 'busy') return { ok: false, msg: `rapid/${to} is working right now, and a run would land in the middle of its turn. Pick an idle rider, or try again once rapid/${to} has finished.` };
  if (box.state === 'typed') return { ok: false, msg: `rapid/${to}'s chat box isn't empty (someone is typing there, or a menu is open). Not typing over it. Pick another rider.` };
  if (box.agent === 'opencode') return { ok: false, msg: `rapid/${to} runs OpenCode, which can't take a run. Pick a Claude or Codex rider.` };
  if (box.state === 'unknown') return { ok: false, msg: `Can't find a chat box in rapid/${to}'s pane, so it may not be an agent chat. Pick another rider.` };

  const id = Math.random().toString(16).slice(2, 6);
  const tag = `rapid run ${id}`;
  const line = `! ${cmd}  # ${tag} by rapid/${from} for rapid/${forSlug}`;
  try {
    mux(['send-keys', '-t', pane, '-l', line]);
    settle(200);
    let sent = false;
    for (let attempt = 1; attempt <= 4 && !sent; attempt++) {
      mux(['send-keys', '-t', pane, 'Enter']);
      settle(300 * attempt);
      sent = !boxHolds(paneScreen(pane).replace(/\s+$/, '').split('\n'), line);
    }
    if (!sent) throw new Error('typed it, but Enter never submitted');
  } catch (e) {
    logRun(`rapid/${from} -> rapid/${to} (${pane}) for rapid/${forSlug}: ${cmd} => not sent: ${e.message}`);
    return { ok: false, msg: `Couldn't run it in rapid/${to}'s chat (${e.message}). Check that pane before trying again: tmux capture-pane -p -J -t ${pane} | tail -20` };
  }

  const waitS = Math.min(Math.max(Number(opts.wait) || 90, 5), 600);
  const until = Date.now() + waitS * 1000;
  let p = runProgress(pane, tag);
  while ((!p.found || p.running) && Date.now() < until) {
    await sleepAsync(1000);
    p = runProgress(pane, tag);
  }
  const shown = (p.out || []).slice(-80);
  const cut = (p.out || []).length - shown.length;
  const output = shown.length ? `${cut ? `(first ${cut} lines cut)\n` : ''}${shown.join('\n')}` : '(no output)';
  const done = p.found && !p.running;
  logRun(`rapid/${from} -> rapid/${to} (${pane}) for rapid/${forSlug}: ${cmd} => ${done ? 'finished' : 'still running'}`);

  // Codex doesn't start a turn after a `!` command; wake the rider it was for.
  if (done && box.agent === 'codex' && forSlug === to) {
    try {
      deliverLocal(from, to, `I ran \`${cmd}\` in your chat (${tag}); its output is just above. Carry on with what you were blocked on.`);
    } catch {
      /* the run itself worked; the nudge is best effort */
    }
  }
  if (!done) {
    return {
      ok: true,
      state: 'running',
      msg: `Started in rapid/${to}'s chat (pane ${pane}) and still running after ${waitS}s. It may be waiting on a sign-in in the browser. If so, tell the user exactly what to click, in the first line of your reply. Screen so far:\n${output}\nCheck again with: tmux capture-pane -p -J -t ${pane} | tail -40`,
    };
  }
  const who = forSlug === to
    ? `rapid/${to} has the output in its chat${box.agent === 'codex' ? ' and was told to carry on' : ' and will carry on by itself'}.`
    : `It was tagged as yours, so rapid/${to} leaves it alone.`;
  return { ok: true, state: 'finished', msg: `Ran in rapid/${to}'s chat (pane ${pane}), finished. ${who}\nOutput:\n${output}` };
}

// ── Across machines: Tailscale ──────────────────────────────────────────────
// Each relay listens on its Tailscale address ONLY (never 0.0.0.0), so nothing
// outside the tailnet can reach it. A send for a session that isn't on this
// machine asks the other machines' listeners which one has it, then delivers
// there. The receiving listener runs deliverLocal — same pane checks, same
// doc fallback — so a remote message behaves exactly like a local one.
const DEFAULT_PORT = 47823;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const MAX_MESSAGE = 20000;

function remotePort() {
  const p = Number(readConfig().collabPort);
  return Number.isInteger(p) && p > 0 && p < 65536 ? p : DEFAULT_PORT;
}
function remoteEnabled() {
  const cfg = readConfig();
  return !!cfg.collabLive && cfg.collabRemote !== false;
}
function remoteToken() {
  return readConfig().collabToken || '';
}
// Tailscale hands out 100.64.0.0/10 (CGNAT) IPv4 addresses. Reading it off the
// network interface needs no tailscale CLI on PATH.
function isTailnetV4(a) {
  const m = /^100\.(\d+)\./.exec(a || '');
  return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127;
}
function tailnetAddress() {
  for (const list of Object.values(networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && isTailnetV4(i.address)) return i.address;
    }
  }
  return null;
}
function machineName() {
  const st = tailscaleStatus();
  const dns = st?.Self?.DNSName;
  return (dns && dns.split('.')[0]) || hostname().split('.')[0];
}

const TAILSCALE_BINS = [
  'tailscale',
  join(homedir(), '.local/bin/tailscale'),
  '/opt/homebrew/bin/tailscale',
  '/usr/local/bin/tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
];
function tailscaleStatus() {
  for (const bin of TAILSCALE_BINS) {
    try {
      return JSON.parse(execFileSync(bin, ['status', '--json'], { stdio: 'pipe', timeout: 4000 }).toString());
    } catch {
      /* try the next one */
    }
  }
  return null;
}
// The machines to ask. `collabRemotes` in config (names or IPs) wins; else
// every online computer in the tailnet (phones and tablets skipped).
function tailnetPeers() {
  const cfg = readConfig();
  if (Array.isArray(cfg.collabRemotes) && cfg.collabRemotes.length) {
    return cfg.collabRemotes.map((h) => ({ name: isTailnetV4(String(h)) ? String(h) : String(h).split('.')[0], addr: String(h) }));
  }
  const st = tailscaleStatus();
  if (!st) return [];
  return Object.values(st.Peer || {})
    .filter((p) => p.Online && !/^(iOS|android|tvOS)$/i.test(p.OS || ''))
    .map((p) => ({
      name: (p.DNSName || p.HostName || '').split('.')[0],
      addr: (p.TailscaleIPs || []).find(isTailnetV4),
    }))
    .filter((p) => p.addr);
}

async function postJson(addr, path, body, timeoutMs) {
  const res = await fetch(`http://${addr}:${remotePort()}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-rapid-token': remoteToken() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function deliverFresh(body) {
  const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'deliver'], { input: JSON.stringify(body), stdio: 'pipe', timeout: 40000 });
  return JSON.parse(out.toString().trim().split('\n').pop());
}

// A driver and its rider on another Mac (crew.mjs) already reach each other by
// ssh, so their messages go that way. The listener over there may belong to a
// chat opened days ago that still runs old code. Returns null when the two
// aren't such a pair or ssh fails; the listener is tried next.
function sendBySsh(from, to, message) {
  let host;
  try { host = JSON.parse(readFileSync(join(homedir(), '.rapid', 'away-riders.json'), 'utf8'))[to]?.host; } catch { /* no away riders */ }
  if (!host) {
    const d = (docHeader(from, 'Driver') || '').match(/^rapid\/([a-z0-9-]+) via (\S+@[\d.]+)$/);
    if (d && d[1] === to) host = d[2];
  }
  if (!host) return null;
  try {
    const out = execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host,
      "zsh -lc 'node ~/.claude/skills/rapid/references/collab-live/relay.mjs deliver'"],
    { input: JSON.stringify({ from: `${from}@${machineName()}`, to, message }), stdio: 'pipe', timeout: 60000 });
    const res = JSON.parse(out.toString().trim().split('\n').pop());
    return { ...res, msg: `[${host}] ${res.msg}` };
  } catch (e) {
    // Timed out: it may have been typed already, so never send it twice.
    if (e.code === 'ETIMEDOUT') return { ok: false, msg: `No answer from ${host} in time, so the message may or may not have arrived. Look at the rider (crew.mjs peek ${to}) before resending.` };
    return null;
  }
}

async function sendRemote(from, to, message, host) {
  const direct = sendBySsh(from, to, message);
  if (direct) return direct;
  if (!remoteEnabled()) {
    return { ok: false, msg: `No session "${to}" on this machine, and cross-machine collab is off (needs \`collabLive: true\` in ~/.rapid/config.json).` };
  }
  if (!tailnetAddress()) {
    return { ok: false, msg: `No session "${to}" on this machine, and Tailscale isn't connected here, so other machines can't be reached. Turn Tailscale on and resend.` };
  }
  let peers = tailnetPeers();
  if (host) {
    const h = host.toLowerCase();
    peers = peers.filter((p) => p.name.toLowerCase() === h || p.addr === host);
    if (!peers.length) peers = [{ name: host, addr: host }]; // a raw IP or name not in status
  }
  if (!peers.length) {
    return { ok: false, msg: `No session "${to}" on this machine, and no other computer is online in the tailnet.` };
  }
  const sender = `${from}@${machineName()}`;
  // Ask every machine at once whether it has the session; first yes wins.
  const asks = peers.map(async (p) => {
    const r = await postJson(p.addr, '/has', { slug: to }, 2500);
    if (r.status === 200 && r.data.has) return p;
    throw new Error(r.status === 401 ? `${p.name}: token mismatch` : `${p.name}: not there`);
  });
  let target;
  try {
    target = await Promise.any(asks);
  } catch (agg) {
    const reasons = (agg.errors || []).map((e) => e.message).filter((m) => /token/.test(m));
    return {
      ok: false,
      msg: `No session "${to}" here or on any reachable machine (${peers.map((p) => p.name).join(', ')}).` +
        (reasons.length ? ` ${reasons.join('; ')} — set the same \`collabToken\` in ~/.rapid/config.json on both machines.` : '') +
        ' The other machine needs an open Claude with rapid (that starts its listener) and Tailscale on. Check the slug with its owner.',
    };
  }
  try {
    const r = await postJson(target.addr, '/deliver', { from: sender, to, message }, 20000);
    const res = r.data && typeof r.data.msg === 'string' ? r.data : { ok: false, msg: `HTTP ${r.status}` };
    return { ...res, msg: `[${target.name}] ${res.msg} They reply to rapid/${sender}.` };
  } catch (e) {
    return { ok: false, msg: `Found rapid/${to} on ${target.name} but delivery failed (${e.message}). Resend once; if it fails again, tell the user.` };
  }
}

// The listener. Started by every MCP relay process when live mode is on; the
// first one to bind the port serves, the others retry every minute so one
// survives whichever chat closes first.
function handleRemote(req, res) {
  const reply = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  const src = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!isTailnetV4(src)) return reply(403, { ok: false, msg: 'tailnet only' });
  const want = remoteToken();
  if (want && req.headers['x-rapid-token'] !== want) return reply(401, { ok: false, msg: 'bad token' });
  if (req.method !== 'POST') return reply(405, { ok: false, msg: 'POST only' });
  let raw = '';
  req.on('data', (c) => {
    raw += c;
    if (raw.length > MAX_MESSAGE * 2) req.destroy();
  });
  req.on('end', () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(400, { ok: false, msg: 'bad json' });
    }
    const to = String(body.to || body.slug || '');
    if (!NAME_RE.test(to)) return reply(400, { ok: false, msg: 'bad slug' });
    if (req.url === '/has') return reply(200, { ok: true, has: !!docPathForSlug(to) });
    if (req.url !== '/deliver') return reply(404, { ok: false, msg: 'not found' });
    const [fromSlug, fromHost, extra] = String(body.from || '').split('@');
    const message = String(body.message || '');
    if (!NAME_RE.test(fromSlug || '') || !NAME_RE.test(fromHost || '') || extra !== undefined) {
      return reply(400, { ok: false, msg: 'bad sender' });
    }
    if (!message || message.length > MAX_MESSAGE) return reply(400, { ok: false, msg: 'bad message' });
    if (!docPathForSlug(to)) return reply(404, { ok: false, msg: `no session "${to}" on this machine` });
    try {
      // This listener lives as long as the chat that started it, so it hands the
      // message to a fresh process: a fix reaches it without closing that chat.
      reply(200, deliverFresh({ from: `${fromSlug}@${fromHost}`, to, message }));
    } catch (e) {
      reply(500, { ok: false, msg: `delivery failed: ${e.message}` });
    }
  });
}

function startListener({ quiet = true } = {}) {
  let timer = null;
  const tryListen = () => {
    if (!remoteEnabled()) return;
    const addr = tailnetAddress();
    if (!addr) return;
    const server = createServer(handleRemote);
    server.on('error', () => server.close()); // port taken (another chat serves) or address gone
    server.listen(remotePort(), addr, () => {
      if (timer) clearInterval(timer);
      if (!quiet) process.stderr.write(`rapid-collab listening on ${addr}:${remotePort()}\n`);
    });
  };
  timer = setInterval(tryListen, 60000);
  if (quiet) timer.unref();
  tryListen();
}

async function doPeers() {
  const addr = tailnetAddress();
  if (!addr) return { ok: false, msg: 'Tailscale is not connected on this machine.' };
  const peers = tailnetPeers();
  const rows = await Promise.all(peers.map(async (p) => {
    try {
      const r = await postJson(p.addr, '/has', { slug: 'probe' }, 2500);
      return `${p.name} (${p.addr}): ${r.status === 401 ? 'listening, token mismatch' : 'listening'}`;
    } catch {
      return `${p.name} (${p.addr}): no listener`;
    }
  }));
  return { ok: true, msg: [`this machine: ${machineName()} (${addr}:${remotePort()})`, ...rows].join('\n') };
}

function doStatus() {
  const reg = readRegistry();
  const me = mySlug();
  return {
    ok: true,
    me,
    inTmux: inTmux(),
    registered: reg,
    msg: `self=${me || '(unknown)'} tmux=${inTmux()} registered=[${Object.keys(reg).join(', ')}]`,
  };
}

// ── CLI mode ─────────────────────────────────────────────────────────────────
async function runCli(argv) {
  const [cmd, ...rest] = argv;
  let res;
  switch (cmd) {
    case 'invite-target':
    case 'invite-notify': {
      const [slug, key, event] = rest;
      if (slug !== '-' && !NAME_RE.test(slug)) process.exit(1);
      const peer = slug === '-' ? { pane: pin(myPane())?.pane || (backgroundChat() ? '' : process.env.REX_BLOCK) } : readRegistry()[slug];
      if (slug !== '-' && (!peer?.pane || peer.host !== hostname() || !peer.tmux ||
          !existsSync(join(sessionsDir(), slug + '.md')) || paneMismatch(slug,peer))) process.exit(1);
      const live = pin(peer.pane);
      if (!live) process.exit(1);
      if (cmd === 'invite-target') {
        res = { ok:true, msg: JSON.stringify(live) };
        break;
      }
      if (!/^[0-9a-f]{8}$/.test(key) || !['request','connected','message'].includes(event)) process.exit(1);
      const { target, role, body, cursor } = JSON.parse(readFileSync(0,'utf8'));
      const dir = join(rapidHome(),'invites',key);
      const valid = () => live.pane === target.pane && pin(live.pane)?.stamp === target.stamp &&
        existsSync(join(dir,'key')) && !existsSync(join(dir,'leaving')) &&
        Date.now() - Number(readFileSync(join(dir,'bar'),'utf8')) < 6000 &&
        (event !== 'message' || Number(readFileSync(join(dir,'cursor'),'utf8')) === cursor) &&
        mux(['display-message','-p','-t',live.pane,'#{pane_in_mode}']).trim() === '0';
      const t = typist(live.pane);
      const dialog = lines => lines.slice(-14).some(l => /enter to (confirm|select)|enter (confirm|continue)\b|esc to cancel|△\s*(permission|question)/i.test(l));
      if (!valid() || dialog(t.screen()) || composerState(live.pane).state !== 'empty') process.exit(1);
      const line = inviteLine(key,event,role,body);
      // Pipe text as data. Never put the message in a shell or process listing.
      if (live.pane.startsWith('block:')) {
        execFileSync(rexBin(),['send','-s',live.pane,'-b',live.pane],{ input:line });
      } else {
        const buffer = 'rapid-' + process.pid;
        execFileSync('tmux',['load-buffer','-b',buffer,'-'],{ input:line });
        execFileSync('tmux',['paste-buffer','-p','-d','-b',buffer,'-t',live.pane]);
      }
      settle(350 + Math.min(line.length,1000));
      const lines = t.screen();
      if (!valid() || dialog(lines) || !boxHolds(lines,line)) process.exit(1);
      t.enter(); // Never retry Enter against a new prompt.
      res = { ok:true, msg:'Delivered.' };
      break;
    }
    case 'register':
      res = doRegister();
      break;
    case 'send':
      res = await doSend(rest[0], rest.slice(1).join(' '));
      break;
    case 'peers':
      res = await doPeers();
      break;
    case 'serve':
      // Foreground listener (normally every open chat's relay runs one).
      startListener({ quiet: false });
      return;
    case 'status':
      res = doStatus();
      break;
    case 'deliver': {
      // One message from another machine, as JSON on stdin. Prints JSON.
      const b = JSON.parse(readFileSync(0, 'utf8'));
      const [slug, at, extra] = String(b.from || '').split('@');
      const text = String(b.message || '');
      let out;
      if (!NAME_RE.test(slug || '') || !NAME_RE.test(at || '') || extra !== undefined || !NAME_RE.test(String(b.to || '')) || !text || text.length > MAX_MESSAGE) out = { ok: false, msg: 'bad message' };
      else if (!docPathForSlug(b.to)) out = { ok: false, msg: `no session "${b.to}" on that machine` };
      else out = deliverLocal(b.from, b.to, text);
      process.stdout.write(JSON.stringify(out) + '\n');
      return;
    }
    case 'bind':
      res = doBind(rest[0]);
      break;
    case 'name': {
      // name <slug> [pane]: print a session's pane name, and put it on its pane
      // (the one given, else the one it is registered in).
      if (!rest[0] || !docPathForSlug(rest[0])) { res = { ok: false, msg: `No session "${rest[0] || '?'}" found to name.` }; break; }
      labelPane(rest[0], rest[1] || readRegistry()[rest[0]]?.pane);
      res = { ok: true, msg: paneName(rest[0]) };
      break;
    }
    case 'run': {
      // run <peer> [--for <slug>] [--wait <sec>] [--] <command…>
      const opts = {};
      let i = 1;
      for (; i < rest.length; i++) {
        if (rest[i] === '--') { i++; break; }
        if (rest[i] === '--for') opts.for = rest[++i];
        else if (rest[i] === '--wait') opts.wait = rest[++i];
        else break;
      }
      res = await doRun(rest[0], rest.slice(i).join(' '), opts);
      break;
    }
    case 'type':
      // type <pane|block:<rex id>> <text>: type into a chat and check it was sent.
      if (!rest[0] || rest.length < 2) { process.stderr.write('usage: relay.mjs type <tmux pane | block:<rex block>> <text>\n'); process.exit(2); }
      try {
        typeInto(rest[0], rest.slice(1).join(' ').replace(/\s*\r?\n\s*/g, ' ⏎ ').trim());
        res = { ok: true, msg: 'Sent.' };
      } catch (e) {
        process.stderr.write(`NOT sent to ${rest[0]}: ${(e.stderr?.toString() || e.message).trim()}\n`);
        process.exit(1);
      }
      break;
    case 'box':
      // What a pane's chat box holds: busy | empty | typed | unknown.
      try { res = { ok: true, msg: composerState(rest[0]).state }; } catch { res = { ok: false, msg: 'gone' }; }
      break;
    case 'find': {
      const f = rest[0] ? findPeerPane(rest[0]) : null;
      res = f ? { ok: true, msg: `rapid/${rest[0]} looks like pane ${f.pane} (${f.dir})` } : { ok: false, msg: `No tmux pane is clearly rapid/${rest[0] || '?'}.` };
      break;
    }
    default:
      process.stderr.write(
        'usage: relay.mjs <register|bind <slug>|name <slug> [pane]|find <slug>|send <peer[@machine]> <message>|run <rider> [--for <slug>] [--wait <sec>] -- <command>|status|peers|serve>\n' +
          '       (no args → run as an MCP stdio server)\n'
      );
      process.exit(2);
  }
  process.stdout.write((res.msg || JSON.stringify(res)) + '\n');
  process.exit(res.ok ? 0 : 1);
}

// ── MCP stdio server mode ────────────────────────────────────────────────────
const AS_DESC = "Your own session slug, the rapid/<slug> this chat is (e.g. \"kinetic-shuttle\"). Always pass it: one relay can serve more than one chat, and without it the relay guesses from the folder and pane it was started in, which can name another chat.";
// A slug a chat gave as `as`: it must name a session on this machine.
function checkAs(as) {
  if (as === undefined || as === null || as === '') return { ok: true, slug: null };
  const slug = String(as).trim().replace(/^rapid\//, '');
  if (!NAME_RE.test(slug) || !docPathForSlug(slug)) return { ok: false, msg: `\`as\` is "${as}", but no rapid session has that name here. Pass your own session slug (the name in your session doc's title).` };
  return { ok: true, slug };
}
// Said once in a reply: the name it went out under, and why when it's a guess.
function signedNote(as) {
  if (as) {
    const guess = guessedSlug();
    return guess && guess !== as ? ` (Signed as rapid/${as}. This relay was started for rapid/${guess}; your \`as\` won.)` : '';
  }
  const me = guessedSlug();
  return me ? ` (Signed as rapid/${me}, a guess from where this relay was started. Pass \`as\` with your own slug.)` : '';
}
const TOOLS = [
  {
    name: 'collab_send',
    description:
      "Send a message to a peer rapid session in real time: types your message directly into the peer's tmux or Rex pane (tagged `[collab from rapid/<you> to rapid/<peer>]` for reply routing) so it sees and answers immediately — no 'go read the room' step. Works across machines over Tailscale: a peer on another computer (tag reads `rapid/<slug>@<machine>`) is reached by its slug, or `slug@machine` to be explicit — reply to exactly the name in the tag. A successful live send writes NOTHING to the doc — live mode is chat-only — except a long message (over ~280 characters or 3 lines) to a driver: that is filed in the driver's inbox and its chat gets a one-line ping with the subject, so start a long report with a short first line; it becomes the subject. Pass the RAW message only; the relay does the signing/tagging (do NOT prefix it yourself). Falls back to doc-only delivery (writes the signed line to the peer's `## Collab` and asks the user to relay) only if the peer isn't registered for live mode, is on another host, or the pane injection fails.",
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Approved invite:ROOM for this session, peer session slug (e.g. "sonic-jet"), or "slug@machine" for a peer on another computer in the tailnet.' },
        message: { type: 'string', description: 'The raw message text — no `rapid/x → rapid/y:` prefix; the relay adds signing/tagging.' },
        as: { type: 'string', description: AS_DESC },
      },
      required: ['to', 'message'],
    },
  },
  {
    name: 'collab_run',
    description:
      "Run a shell command in a rider's chat, the way the user would by typing `! <command>` there — for a command your own shell tool can't run (a sign-in that opens the browser, something that needs a real terminal). Types the `!` line into the rider's tmux pane, tagged with who ran it and for whom, waits for it to finish and returns the output. Use it instead of asking the user to type `!`. The rider must be idle with an empty chat box (busy or half-typed panes are refused, never typed over). Never the driver's pane, never across machines. Refused here and sent to the user instead: sudo, deleting files, force-push, reset --hard, production deploys or publishing, piping a download into a shell, anything that prints a secret. Never use it to re-run a command that a permission prompt, a safety check, a hook or the user turned down.",
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: "Slug of the rider whose chat runs the command. To unblock a rider, its own slug (the output then lands in its chat and it carries on)." },
        command: { type: 'string', description: 'One shell line, exactly as the user would type it after `!`. Prefer flags that skip questions (e.g. `gh auth login --web --git-protocol https`).' },
        for: { type: 'string', description: 'Slug of the session that needs the result. Defaults to you. When unblocking a rider, set it to that rider.' },
        wait: { type: 'number', description: 'Seconds to wait for it to finish before returning (default 90, max 600). A sign-in that waits on the browser keeps running after this.' },
        as: { type: 'string', description: AS_DESC },
      },
      required: ['to', 'command'],
    },
  },
  {
    name: 'inbox_read',
    description:
      "Read a message another session left in this session's inbox, and mark it read. Long messages to a driver arrive as a one-line ping (`📬 M3 from rapid/<rider>: <subject>`); call this with that id to get the full text. No id: every unread message.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The message id from the ping, e.g. "M3". Leave out for every unread message.' },
        as: { type: 'string', description: AS_DESC },
      },
    },
  },
  {
    name: 'collab_register',
    description:
      "Register this session's tmux or Rex pane so peers can poke it for live collab. Normally automatic on server start; call to re-register if the pane changed.",
    inputSchema: { type: 'object', properties: { as: { type: 'string', description: AS_DESC } } },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function runMcp() {
  // Best-effort auto-register on launch so peers can reach us with no manual step.
  try {
    doRegister();
  } catch {
    /* non-fatal */
  }
  // Listen for peers on other machines (Tailscale only; no-op without it).
  try {
    startListener();
  } catch {
    /* non-fatal */
  }
  const rl = createInterface({ input: process.stdin });
  // The listener keeps the event loop alive; leave when the chat closes us.
  rl.on('close', () => process.exit(0));
  rl.on('line', async (raw) => {
    const text = raw.trim();
    if (!text) return;
    let req;
    try {
      req = JSON.parse(text);
    } catch {
      return; // ignore non-JSON noise
    }
    const { id, method, params } = req;
    const isNotification = id === undefined || id === null;

    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion || '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'rapid-collab', version: VERSION },
        },
      });
      return;
    }
    if (method === 'notifications/initialized' || method === 'initialized') {
      return; // notification, no reply
    }
    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }
    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments || {};
      const as = checkAs(args.as);
      if (!as.ok) {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: as.msg }], isError: true } });
        return;
      }
      const res = await callAs.run(as.slug || undefined, () => callTool(name, args, as.slug));
      if (!res) {
        send({ jsonrpc: '2.0', id, error: { code: -32601, message: `unknown tool: ${name}` } });
        return;
      }
      send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: res.msg || JSON.stringify(res) }],
          isError: !res.ok,
        },
      });
      return;
    }
    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }
    // Unknown method: error for requests, ignore for notifications.
    if (!isNotification) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  });
}

// One tool call. mySlug() inside it is the caller's `as` when given.
async function callTool(name, args, as) {
      let res;
      if (name === 'collab_send') {
        try {
          res = await doSend(args.to, args.message);
          if (res?.ok) res = answered(args.to, res);
          if (res?.ok && res.msg) res = { ...res, msg: res.msg + signedNote(as) };
        } catch (e) {
          res = { ok: false, msg: `collab_send failed: ${e.message}` };
        }
      }
      else if (name === 'collab_run') {
        try {
          res = await doRun(args.to, args.command, { for: args.for, wait: args.wait });
          if (res?.ok) res = answered(args.to, res);
        } catch (e) {
          res = { ok: false, msg: `collab_run failed: ${e.message}` };
        }
      }
      else if (name === 'inbox_read') {
        try {
          const slug = mySlug();
          if (!slug) res = { ok: false, msg: "Can't tell which session this chat is; run `node <skill-dir>/references/inbox.mjs read <your-slug> [id]` instead." };
          else {
            const got = readMail(slug, args.id);
            res = { ok: true, msg: got.length ? got.map(formatMail).join('\n\n') : args.id ? `No message ${args.id} in rapid/${slug}'s inbox.` : 'Inbox clear.' };
            if (!as) res.msg += ` (This is rapid/${slug}'s inbox, a guess from where this relay was started. Pass \`as\` with your own slug if you're another session.)`;
          }
        } catch (e) {
          res = { ok: false, msg: `inbox_read failed: ${e.message}` };
        }
      }
      else if (name === 'collab_register') {
        // Registering ties a pane (or a background job) to a name. A relay
        // started for another chat would tie ITS job to the caller's name.
        const guess = guessedSlug();
        res = as && guess && guess !== as
          ? { ok: true, msg: `This relay was started for rapid/${guess}, so nothing was registered for rapid/${as}. From your own shell run: node <skill-dir>/references/collab-live/relay.mjs bind ${as}` }
          : doRegister();
      }
      else return null;
      return res;
}

// ── Entry ────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
if (args.length > 0) await runCli(args);
else runMcp();
