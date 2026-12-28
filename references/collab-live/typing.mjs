// rapid · typing — puts a message into another chat's box without stepping on
// what the user is writing there. Used by relay.mjs (`type`).
//
// A chat has one box, shared by the user and every agent that messages it. Text
// typed into a box that already holds a draft joins that draft, and Enter then
// sends both. So before typing, look at the box:
//   · empty → type and send;
//   · a draft, and the user has stopped for a moment → take the draft out, send
//     the message, put the draft back. Claude Code does this itself (ctrl+s
//     stashes the draft and brings it back after the next message). Codex and
//     OpenCode can't, so a one-line draft is read off the screen, cleared and
//     typed back;
//   · still typing, or a draft that can't be put back exactly → wait, in the
//     background, until it can go in.
// Greyed-out text (a placeholder, a suggested next message) is not a draft.
// Messages for one chat go in one at a time, oldest first (~/.rapid/typing).

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rapidHome } from '../sessions.mjs';
import { rexBin } from './mux.mjs';

// Synchronous sleep (the relay is fully sync; no event loop to yield to).
export const settle = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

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
export function typist(target) {
  // A full Rex id (`block:<uuid>`) also names its session, so it works from any
  // session; a label or short id only works within the sender's own.
  const full = /^block:[0-9a-f-]{36}$/.test(target);
  const rex = !/^block:/.test(target) ? null : full ? ['-s', target, '-b', target] : ['-b', target.slice(6)];
  const sh = (cmd, args) => execFileSync(cmd, args, { stdio: 'pipe' }).toString();
  return rex
    ? {
        text: (t) => sh(rexBin() || 'rex', ['send', ...rex, '--', t]),
        enter: () => sh(rexBin() || 'rex', ['send-key', ...rex, 'enter']),
        ctrl: (k) => sh(rexBin() || 'rex', ['send-key', ...rex, `ctrl+${k}`]),
        styled: () => sh(rexBin() || 'rex', ['capture', ...rex, '--format=vt']).trimEnd().split('\n').slice(-60),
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
        ctrl: (k) => sh('tmux', ['send-keys', '-t', target, `C-${k}`]),
        styled: () => sh('tmux', ['capture-pane', '-e', '-t', target, '-p']).trimEnd().split('\n'),
        screen: () => sh('tmux', ['capture-pane', '-t', target, '-p']).replace(/\s+$/, '').split('\n'),
      };
}

// Is `text` still sitting in the chat box at the bottom of this screen?
// Compared without spaces, because a narrow pane wraps the text over several
// lines. A long message is folded into "[Pasted text #1 +9 lines]" (Codex:
// "[Pasted Content 1200 chars]", OpenCode: "[Pasted ~9 lines]"), which hides
// the words, so that marker counts as still there too.
export function boxHolds(lines, text) {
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

// ── What is in the box ──────────────────────────────────────────────────────
// One styled screen line as cells: { ch, dim, inv }. dim: faint, or the greys
// used for text that isn't the user's.
function cells(line, at) {
  const out = [];
  const re = /\x1b\[([0-9;:]*)([ -/]*[@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][0-9A-Za-z]|\x1b.|([\s\S])/gu;
  for (const m of line.matchAll(re)) {
    if (m[3] !== undefined) { if (m[3] !== '\r') out.push({ ch: m[3], dim: at.faint || at.grey, inv: at.inv }); continue; }
    if (m[2] === 'C') for (let n = Number(m[1]) || 1; n; n--) out.push({ ch: ' ', dim: false, inv: false }); // Rex skips over gaps
    if (m[2] !== 'm') continue;
    const p = (m[1] || '0').split(/[;:]/).map(Number);
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === 38 || c === 48) {
        const rgb = p[i + 1] === 2 ? p.slice(i + 2, i + 5) : null;
        if (c === 38) at.grey = !!rgb && rgb[0] === 128 && rgb[1] === 128 && rgb[2] === 128;
        i += rgb ? 4 : 2;
      } else if (c === 0) Object.assign(at, { faint: false, grey: false, inv: false });
      else if (c === 2) at.faint = true;
      else if (c === 22) at.faint = false;
      else if (c === 7) at.inv = true;
      else if (c === 27) at.inv = false;
      else if (c === 90) at.grey = true;
      else if (c === 39 || (c >= 30 && c <= 37) || (c >= 91 && c <= 97)) at.grey = false;
    }
  }
  return out;
}
const str = (cs) => cs.map((c) => c.ch).join('');
// What the user typed in these cells. A placeholder's first letter can sit
// under the cursor, drawn inverted instead of dim.
function typed(cs) {
  const own = cs.filter((c) => !c.dim);
  const shown = own.filter((c) => c.ch.trim());
  if (shown.length === 1 && shown[0].inv && cs[cs.indexOf(shown[0]) + 1]?.dim && cs[cs.indexOf(shown[0]) + 1].ch.trim()) return '';
  return str(own).trimEnd();
}

// The chat box at the bottom of a styled screen: { agent, text, rows, shell,
// stashed }, or null when there is none (a menu, a question, not an agent).
// text is '' when the user has nothing typed. shell: Claude Code's `!` mode.
export function readBox(styled) {
  const at = { faint: false, grey: false, inv: false };
  const lines = styled.map((l) => cells(l, at));
  while (lines.length && !str(lines[lines.length - 1]).trim()) lines.pop();
  const plain = lines.map(str);
  const stashed = plain.slice(-16).some((l) => /\bstashed\b/i.test(l) && !/^\s*[❯›]/.test(l));
  if (openCodeBox(plain) !== null) {
    let end = lines.length - 1;
    while (!/^\s*╹▀{5,}/.test(plain[end])) end--;
    const left = plain[end].indexOf('╹');
    const right = left + plain[end].slice(left).match(/^╹▀+/)[0].length;
    const rows = [];
    for (let i = end - 1; i >= 0 && /^\s*┃/.test(plain[i]); i--) rows.unshift(typed(lines[i].slice(left + 1, right)).trim());
    rows.pop(); // the agent and model line
    while (rows.length && !rows[0]) rows.shift();
    while (rows.length && !rows[rows.length - 1]) rows.pop();
    return { agent: 'opencode', text: rows.join('\n'), rows: rows.length, shell: false, stashed: false };
  }
  // Between the last two rules, when there are two; else from the last prompt.
  const rule = (l) => /^\s*─{5,}/.test(l || '');
  let end = plain.length - 1;
  while (end >= 0 && !rule(plain[end])) end--;
  let top = end - 1;
  while (top >= 0 && !rule(plain[top])) top--;
  let from = top + 1, to = end;
  if (top < 0 || end - top < 2 || !/^\s*[❯›!]/.test(plain[from])) {
    from = plain.length - 1;
    while (from >= 0 && !/^\s*[❯›!]/.test(plain[from])) from--;
    if (from < 0) return null;
    to = from + 1;
    while (to < plain.length && !rule(plain[to]) && plain[to].trim()) to++;
  }
  const mark = plain[from].match(/^\s*([❯›!])/);
  const body = lines.slice(from, to);
  const skip = [...mark[0]].length;
  const rows = body.map((l, i) => typed(i ? l : l.slice(skip)).replace(i ? /^ {1,2}/ : /^[ \u00a0]/, ''));
  while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
  const text = rows.join('\n');
  return { agent: mark[1] === '›' ? 'codex' : 'claude', text: text.trim() ? text : '', rows: rows.length, shell: mark[1] === '!', stashed };
}
const blank = (box) => !box || (box.text === '' && !box.shell);

const DIALOG = /enter to (confirm|select)|enter (confirm|continue)\b|esc to cancel|△\s*(permission|question)/i;
const asking = (t) => t.screen().slice(-14).some((l) => DIALOG.test(l));

// ── Typing ──────────────────────────────────────────────────────────────────
// Type a message into an empty box and make sure it was sent. An Enter that
// arrives while the app is still taking in the text is swallowed, and the
// message then sits in the box, which nobody can tell from silence. So: wait,
// press Enter, look at the box, and press again until the text has left it.
function typeInto(t, text) {
  if (asking(t)) throw new Error('it is showing a question, and Enter would answer it');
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

const until = (ok, ms) => {
  for (const end = Date.now() + ms; ; settle(80)) { if (ok()) return true; if (Date.now() > end) return false; }
};
// Can this draft be taken out and put back exactly as it was?
const canLift = (box) => (box.agent === 'claude' ? !box.stashed
  : box.rows === 1 && !/\[(Pasted|Image)\b/i.test(box.text));

// Take the draft out, send the message, put the draft back. False: the draft
// wouldn't leave the box, and nothing was sent.
function sendAroundDraft(t, text, draft) {
  const box = () => readBox(t.styled());
  const claude = draft.agent === 'claude';
  if (asking(t)) return false;
  if (claude) t.ctrl('s');
  else { t.ctrl('e'); t.ctrl('u'); }
  if (!until(() => blank(box()), 1500)) return false;
  const putBack = () => {
    // Claude Code brings it back by itself; if it didn't, ctrl+s on an empty box does.
    if (until(() => !blank(box()), claude ? 1500 : 0)) return;
    if (!claude) t.text(draft.text);
    else if (box()?.stashed) t.ctrl('s');
  };
  t.text(text);
  settle(150 + Math.min(text.length, 1500));
  // The next thing in this box is the user's draft, and an Enter too many would
  // send it. So press again only when the box plainly hasn't changed for a while.
  const held = box()?.text;
  for (let attempt = 1; attempt <= 2; attempt++) {
    t.enter();
    if (until(() => box()?.text !== held, 4000)) { putBack(); return true; }
  }
  throw new Error('typed it, but Enter never sent it, so it is still sitting in the chat box');
}

// ── One at a time, oldest first ─────────────────────────────────────────────
const dir = () => join(rapidHome(), 'typing');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const readTicket = (name) => { try { return JSON.parse(readFileSync(join(dir(), name), 'utf8')); } catch { return null; } };
function writeTicket(name, ticket) {
  mkdirSync(dir(), { recursive: true });
  const tmp = join(dir(), `.${name}.${process.pid}`);
  writeFileSync(tmp, JSON.stringify(ticket), { mode: 0o600 });
  renameSync(tmp, join(dir(), name));
}
function myTurn(name, pane) {
  for (const other of readdirSync(dir()).filter((f) => f.endsWith('.json')).sort()) {
    if (other >= name) return true;
    const o = readTicket(other);
    if (!o || o.pane !== pane) continue;
    if (alive(o.pid)) return false;
    rmSync(join(dir(), other), { force: true });
  }
  return true;
}

const LULL = Number(process.env.RAPID_TYPING_LULL_MS) || 2000; // no change for this long = paused
// Returns a function that tries once: true = sent, false = not yet.
function attempt(name, pane, text) {
  const t = typist(pane);
  let last = null, since = 0, stuck = null;
  return () => {
    if (!myTurn(name, pane)) return false;
    const box = readBox(t.styled());
    if (blank(box)) { typeInto(t, text); return true; }
    const now = `${box.shell}${box.text}`;
    if (now !== last) { last = now; since = Date.now(); return false; }
    if (Date.now() - since < LULL || now === stuck || !canLift(box)) return false;
    if (sendAroundDraft(t, text, box)) return true;
    stuck = now; // it wouldn't come out: leave this draft alone
    return false;
  };
}

// Send now if the box is free or the user pauses within a few seconds (true);
// otherwise leave it to a background process that keeps trying (false).
export function sendOrWait(pane, text, relay) {
  // Claude Code saves /model and /effort as the default for every chat on the
  // Mac. A rider's model goes on its launch line (`rapid add-rider --model`).
  if (/^\s*\/(?:model|effort)\b/i.test(text)) {
    throw new Error("/model and /effort change the user's default for every chat; open the rider with `rapid add-rider --model <m> --effort <e>` instead");
  }
  const name = `${Date.now()}-${String(process.pid).padStart(7, '0')}.json`;
  writeTicket(name, { pane, text, pid: process.pid });
  let handedOver = false;
  try {
    const go = attempt(name, pane, text);
    if (until(go, LULL * 2.5)) return true;
    const child = spawn(process.execPath, [relay, 'type-wait', name], { detached: true, stdio: 'ignore' });
    writeTicket(name, { pane, text, pid: child.pid });
    child.unref();
    handedOver = true;
    return false;
  } finally { if (!handedOver) rmSync(join(dir(), name), { force: true }); }
}

// The background half. `still(pane, text)` says whether the pane is still the
// chat the message was meant for. Returns null once sent, else the text.
export function waitAndSend(name, still) {
  settle(200); // let the parent put this process's id on the ticket
  const ticket = readTicket(name);
  if (!ticket) return null;
  const { pane, text } = ticket;
  const go = attempt(name, pane, text);
  const t = typist(pane);
  try {
    for (const start = Date.now(); Date.now() - start < 2 * 3600_000; settle(Date.now() - start < 120_000 ? 700 : 3000)) {
      if (asking(t)) continue; // a question is open: the user answers it first
      if (!still(pane, text)) return text;
      if (go()) return null;
    }
    return text;
  } catch { return text; } finally { rmSync(join(dir(), name), { force: true }); }
}
