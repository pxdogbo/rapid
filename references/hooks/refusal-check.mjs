#!/usr/bin/env node
// rapid · hooks/refusal-check — Stop. Runs before every reply.
//
// Agents give up too early: "no Claude session on your laptop is online,
// please AirDrop the files", when an ssh to the laptop would have done it.
// So no reply may tell the user something can't be done, or hand the work
// back to them, until the agent has (1) taken stock of everything it is
// connected to, (2) tested the candidates with real calls and (3) tried the
// job through each one that passed. A refusal that gets through must end with
// a short "What I tried:" list, one bullet per route and why it didn't work.
//
// Two layers, both run on every reply:
//   - Claude Code: a model judge (a `prompt` Stop hook, the default small
//     fast model, a couple of seconds). It reads the user's message, the
//     turn's tool calls and the reply, and sends a refusal back unless the
//     checklist was really done and the reply lists what was tried.
//     JUDGE_PROMPT below is its text; `--install` writes it into
//     ~/.claude/settings.json.
//   - Codex (no prompt hooks): this script as a command Stop hook. It spots
//     refusal wording in the reply, then looks for the tried-list in the
//     reply and for a stock-taking call (tool search, machine or account
//     check) among the turn's commands. Missing either → sent back once.
//
// Either way a reply is sent back at most once per turn (stop_hook_active),
// so there is no loop. `--install` sets up both; safe to re-run.
// Fails open: any error lets the reply through.

import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readPayload, rapidHome } from './_shared.mjs';

export const STEPS =
  `Don't tell the user it can't be done yet. ` +
  `1) Take stock of everything you're connected to right now: your deferred tools (search them for this job), ` +
  `MCP servers (retry or use the CLI of one that's down), skills, the user's other machines ` +
  `(tailscale status, ~/.ssh/config, rex hosts, other Claude or Codex sessions), signed-in CLIs and accounts ` +
  `(gh, vercel, supabase, eas, gcloud…), browser tools, the project's keys and hosting, other agents and riders. ` +
  `2) Test each one that could do the job with a real call (ssh -o BatchMode=yes -o ConnectTimeout=5 <host> true, ` +
  `a status or whoami call, one small request), never an assumption. ` +
  `3) Try the job through every one that passed, and finish it if one works. ` +
  `Only if none does, end your reply with "What I tried:" and one short bullet per route ` +
  `(what it was, why it didn't work), then the one thing you need from the user. ` +
  `If this reply isn't actually a refusal, carry on as you were.`;

const MARK = `You are rapid's refusal check.`;

export const JUDGE_PROMPT = `${MARK} You run before every reply reaches the user. Hook input: $ARGUMENTS

If stop_hook_active is true, answer {"ok": true}.

Read the user's latest message, the tool calls made since then, and the assistant's final reply.

1. Is the final reply a refusal? Yes if it tells the user that something they asked for or clearly need couldn't be done, wasn't done, isn't possible or isn't available; or hands the work back to them (asks them to do it themselves, run something, send, export, paste, screenshot or AirDrop something, or decide whether to keep trying); or stops short of the request and gives a reason. Not a refusal: progress updates, finished work, a question about a real choice of taste, declining something unsafe or irreversible that needs the user's OK, stopping at a hard block that the reply names (a site or service refusing automated visits: 401, 403, 429 or a bot check; a permission prompt or safety classifier denying the action; a sign-in only the user can do), since every other route to the same thing would be getting around that block, or asking for a password, 2FA code, payment or click only the user can give once everything else is done. If it is not a refusal, answer {"ok": true}.

2. If it is a refusal, both must hold:
 a. The agent took stock of what it is connected to and tested the candidates for this job with real calls: its deferred tools and MCP servers (a tool search for this job), the user's other machines (tailscale status, ssh hosts, rex hosts) and reaching the relevant one, signed-in CLIs and accounts, browser tools, the project's keys and hosting, other agents. Every route the reply calls unavailable was tested with a real call, not assumed. A route it rightly won't use (getting around a sign-in, a refused permission) doesn't excuse skipping the others.
 b. The reply has a short bullet list of what was tried, each bullet naming the route and why it didn't work.
If both hold, answer {"ok": true}.

Otherwise answer {"ok": false, "reason": R}. Build R from three parts: the words "Refusal check:", then one sentence you write yourself naming exactly what this reply is missing (which route was never tested, which machine or tool was never tried, or that there is no list of what was tried), then this text unchanged: ${STEPS.replace(/"/g, "'")}`;

// ── Deterministic check (Codex) ──────────────────────────────────────────

// Wording that says the job didn't get done, or hands it back to the user.
const REFUSAL = [
  /\b(couldn'?t|could not|can'?t|cannot|unable to|wasn'?t able|weren'?t able|not able to|won'?t be able|no way to)\b/i,
  /\b(isn'?t|aren'?t|wasn'?t|is not|are not|was not)\s+(available|reachable|online|accessible|possible|installed|connected|signed in|set up)\b/i,
  /\b(none|nothing|no one)\s+(is|was|are)\s+(online|available|reachable|running)\b/i,
  /\b(you'?ll need to|you need to|you'?d have to|you will have to|please (run|export|send|paste|upload|share|take|copy))\b/i,
  /\bair\s?drop\b/i,
  /\bblocked (on|by)\b/i,
];

// "What I tried:" (or "Tried", "What I checked") followed by bullets.
const TRIED_LIST = /\b(tried|checked|attempted)\b[^\n]*\n(?:[ \t]*\n)?[ \t]*(?:[-*•]|\d+[.)])\s+\S/i;

// A call that takes stock of what the agent is connected to.
const STOCK = /\b(tailscale|ssh\s|rex\s+(hosts|whoami)|ListAgents|ToolSearch|tool_search|which\s|command\s+-v|auth\s+status|whoami|mcp\s+list|list_mcp)|\.ssh\/config/i;

// Quoted text, code and block quotes aren't the agent's own words.
function ownWords(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]{0,200}"/g, ' ')
    .replace(/“[^”\n]{0,200}”/g, ' ')
    .replace(/^\s*>.*$/gm, ' ');
}

export function isRefusal(reply) {
  const t = ownWords(reply);
  return REFUSAL.some((re) => re.test(t));
}

export function hasTriedList(reply) {
  return TRIED_LIST.test(String(reply || ''));
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('\n');
}

// The calls made in the current turn, and the last reply, from a Claude Code
// transcript or a Codex rollout.
export function readTurn(path) {
  let calls = [];
  let reply = '';
  if (!path || !existsSync(path)) return { calls, reply };
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    // Codex: a turn starts at task_started.
    if (r.type === 'event_msg' && r.payload?.type === 'task_started') { calls = []; reply = ''; continue; }
    if (r.type === 'response_item') {
      const p = r.payload || {};
      if (/function_call$|custom_tool_call$|local_shell_call$/.test(p.type || '')) {
        calls.push(`${p.name || p.type} ${JSON.stringify(p.input ?? p.arguments ?? p.action ?? '')}`);
      } else if (p.type === 'message' && p.role === 'assistant') {
        reply = textOf(p.content) || reply;
      }
      continue;
    }
    // Claude Code: a turn starts at a real user prompt (not a tool result).
    if (r.type === 'user' && !r.isMeta) {
      const c = r.message?.content;
      const toolResult = Array.isArray(c) && c.some((b) => b?.type === 'tool_result');
      if (!toolResult) { calls = []; reply = ''; }
      continue;
    }
    if (r.type === 'assistant' && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type === 'tool_use') calls.push(`${b.name} ${b.input?.command ?? JSON.stringify(b.input || {})}`);
        else if (b?.type === 'text' && b.text) reply = b.text;
      }
    }
  }
  return { calls, reply };
}

// What the reply is missing, or '' when it may go out.
export function verdict(reply, calls) {
  if (!reply || !isRefusal(reply)) return '';
  const listed = hasTriedList(reply);
  const stocked = calls.some((c) => STOCK.test(c));
  if (listed && stocked) return '';
  if (!listed && !stocked) return 'this turn never took stock of what you are connected to, and the reply has no list of what was tried';
  if (!stocked) return 'this turn never took stock of what you are connected to (no tool search, machine or account check)';
  return 'the reply has no list of what was tried';
}

function log(entry) {
  try {
    const dir = rapidHome();
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'refusal-check.log'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch {}
}

async function check() {
  const p = await readPayload();
  if (!p || p.stop_hook_active) return;
  const turn = readTurn(p.transcript_path);
  const reply = typeof p.last_assistant_message === 'string' ? p.last_assistant_message : turn.reply;
  const missing = verdict(reply, turn.calls);
  if (!missing) return;
  log({ cwd: p.cwd, missing, reply: String(reply).slice(0, 160) });
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `Refusal check: ${missing}. ${STEPS}` }) + '\n');
}

// ── Install ──────────────────────────────────────────────────────────────

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
}

function writeJson(path, obj) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2) + '\n');
}

// Drop any earlier copy of this hook from a Stop list, then add the new one.
function putStop(cfg, hook, isOurs) {
  cfg.hooks ??= {};
  const stop = (cfg.hooks.Stop ?? []).map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !isOurs(h)) }))
    .filter((g) => g.hooks.length);
  stop.push({ hooks: [hook] });
  cfg.hooks.Stop = stop;
}

function install() {
  const script = '~/.claude/skills/rapid/references/hooks/refusal-check.mjs';
  const claude = join(homedir(), '.claude', 'settings.json');
  const c = readJson(claude);
  putStop(c, { type: 'prompt', prompt: JUDGE_PROMPT, timeout: 30 },
    (h) => h.type === 'prompt' && String(h.prompt || '').startsWith(MARK));
  writeJson(claude, c);
  console.log(`Claude Code: model judge added to ${claude}`);
  const codexDir = join(homedir(), '.codex');
  if (existsSync(codexDir)) {
    const codex = join(codexDir, 'hooks.json');
    const x = readJson(codex);
    putStop(x, { type: 'command', command: `${process.execPath} ${script}` },
      (h) => String(h.command || '').includes('refusal-check.mjs'));
    writeJson(codex, x);
    console.log(`Codex: check added to ${codex} (Codex asks you to trust new hooks the next time it starts)`);
  }
}

if (/refusal-check\.mjs$/.test(process.argv[1] || '')) {
  if (process.argv.includes('--install')) {
    try { install(); } catch (e) { console.error(`refusal-check install failed: ${e.message}`); process.exit(1); }
  } else if (process.argv.includes('--print-prompt')) {
    process.stdout.write(JUDGE_PROMPT + '\n');
  } else {
    check().catch(() => {}).finally(() => process.exit(0));
  }
}
