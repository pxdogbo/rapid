#!/usr/bin/env node
// rapid · blocked — what permission checks stopped, in every rapid chat.
//
// A rider that auto mode refuses, or that sits on a permission dialog, used to
// be silent: the driver didn't know and the user found it hours later. The
// permission-watch hook files each block here and tells the rider's driver.
//
//   blocked.mjs [list]        every open block, all projects
//   blocked.mjs <B3>          one block in full: the exact action and the reason
//   blocked.mjs open <B3>     bring that chat to the front and say what the user presses there
//   blocked.mjs clear <B3>…   dealt with, or not needed
//
// This reports. It never approves: nothing here presses a key in a dialog,
// adds a permission rule or lets an action through. Only the user does that.
//
// Kept in ~/.rapid/blocked.json (readable by this user only: it holds commands).

import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmdirSync, statSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rapidHome, sessionsDir } from '../sessions.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RELAY = join(HERE, 'relay.mjs');
const MUX = join(HERE, 'mux.mjs');
const DAY = 86_400_000;
const file = () => join(rapidHome(), 'blocked.json');
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Lines a permission dialog shows at the bottom of a chat.
export const DIALOG = /do you want to (proceed|make this edit|create|allow)|would you like to run|enter to (confirm|select)|esc to cancel|△\s*(permission|question)/i;

function load() {
  try { const d = JSON.parse(readFileSync(file(), 'utf8')); return { next: d.next || 1, items: d.items || [] }; } catch { return { next: 1, items: [] }; }
}

// Several chats can be blocked in the same second, so one writer at a time.
function change(fn) {
  mkdirSync(rapidHome(), { recursive: true });
  const lock = file() + '.lock';
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 5000) { rmdirSync(lock); continue; } } catch {}
      if (i > 60) throw new Error('blocked.json is busy');
      nap(50);
    }
  }
  try {
    const d = load();
    // A block is over once its session is closed, or after three days.
    d.items = d.items.filter((b) => Date.now() - Date.parse(b.at) < 3 * DAY && existsSync(join(sessionsDir(), `${b.slug}.md`)));
    const out = fn(d);
    const tmp = `${file()}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(d, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, file());
    return out;
  } finally { try { rmdirSync(lock); } catch {} }
}

export const open = () => load().items;

// File a block. Returns { item, fresh }: fresh is false for the same action
// refused again within 15 minutes, so a retry doesn't tell the driver twice.
export function add(block) {
  return change((d) => {
    const same = d.items.find((b) => b.slug === block.slug && b.kind === block.kind && b.what === block.what && Date.now() - Date.parse(b.at) < 900_000);
    if (same) { same.times = (same.times || 1) + 1; return { item: same, fresh: false }; }
    const item = { id: `B${d.next++}`, at: new Date().toISOString(), ...block };
    d.items.push(item);
    return { item, fresh: true };
  });
}

export function clear(test) {
  if (!load().items.some(test)) return 0;
  return change((d) => { const n = d.items.length; d.items = d.items.filter((b) => !test(b)); return n - d.items.length; });
}

function paneOf(slug) {
  try { return JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8'))[slug]?.pane || null; } catch { return null; }
}
const sh = (args) => { try { return execFileSync(process.execPath, args, { encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch { return null; } };

// Is a dialog open in this chat right now? null when its screen can't be read.
export async function dialogOpen(slug) {
  const pane = paneOf(slug);
  if (!pane) return null;
  try {
    // A chat that is working or has an empty box shows no dialog, whatever its text says.
    const box = sh([RELAY, 'box', pane]);
    if (box === 'busy' || box === 'empty') return false;
    if (!box || box === 'gone') return null;
    const { mux } = await import('./mux.mjs');
    return String(mux(['capture-pane', '-p', '-J', '-t', pane])).trimEnd().split('\n').slice(-20).some((l) => DIALOG.test(l));
  } catch { return null; }
}

const one = (t, n) => { const s = String(t).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// What the driver reads. Short enough to land in its chat, not its inbox.
export function driverLine(b) {
  return b.kind === 'waiting'
    ? `[blocked ${b.id}] I'm stopped at a permission dialog until the user answers it: ${one(b.what, 110)}. Full: rapid blocked ${b.id}`
    : `[blocked ${b.id}] Auto mode refused this ${one(b.reason || '', 45)}: ${one(b.what, 110)}. Full: rapid blocked ${b.id}. I carry on with the rest.`;
}

// Report one block from a rider's chat to its driver.
export function tellDriver(b, cwd) {
  execFileSync(process.execPath, [RELAY, 'send', b.driver, driverLine(b)], { cwd, stdio: 'ignore', timeout: 60_000 });
}

const state = (b) => (b.kind === 'waiting' ? 'waiting for an answer in its chat' : 'refused by auto mode');
const ago = (at) => { const m = Math.round((Date.now() - Date.parse(at)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

async function main() {
  const [verb = 'list', ...rest] = process.argv.slice(2);
  const ids = [verb, ...rest].filter((a) => /^b\d+$/i.test(a)).map((a) => a.toUpperCase());
  // A dialog that was answered isn't a block any more.
  for (const b of open().filter((x) => x.kind === 'waiting')) if ((await dialogOpen(b.slug)) === false) clear((x) => x.id === b.id);

  if (verb === 'clear') {
    if (!ids.length) { console.error('usage: rapid blocked clear B3'); process.exit(2); }
    console.log(`Cleared ${clear((b) => ids.includes(b.id))}.`);
    return;
  }
  if (verb === 'list') {
    const items = open();
    if (!items.length) { console.log('Nothing is blocked.'); return; }
    for (const b of items) console.log(`${b.id}  ${b.project} · rapid/${b.slug}${b.driver ? ` (driver rapid/${b.driver})` : ''} · ${state(b)}, ${ago(b.at)}\n    ${one(b.what, 160)}`);
    return;
  }
  const b = open().find((x) => x.id === ids[0]);
  if (!b) { console.error(ids[0] ? `${ids[0]} isn't open any more.` : 'usage: rapid blocked [B3 | open B3 | clear B3]'); process.exit(ids[0] ? 1 : 2); }
  if (verb !== 'open') {
    console.log(`${b.id} · ${b.project} · rapid/${b.slug} · ${state(b)}, ${ago(b.at)}${b.times > 1 ? ` · ${b.times} times` : ''}\nTool: ${b.tool}\nReason: ${b.reason || 'needs permission'}\nExact action:\n${b.what}`);
    return;
  }
  const pane = paneOf(b.slug);
  if (!pane) { console.error(`rapid/${b.slug}'s chat isn't open.`); process.exit(1); }
  if (pane.startsWith('block:')) sh([MUX, 'goto', pane]);
  else { try { execFileSync('tmux', ['select-window', '-t', pane]); execFileSync('tmux', ['select-pane', '-t', pane]); } catch {} }
  if (b.kind === 'waiting') { console.log(`rapid/${b.slug} is in front, with its question on screen. The user answers it there.`); return; }
  // Not typed for them: an extra Enter landing in that list could approve a row.
  console.log(`rapid/${b.slug} is in front. The user types /permissions there, picks "Recently blocked", presses r on the action, then Esc.`);
}

function isMain() { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } }
if (isMain()) main().catch((e) => { console.error(`rapid blocked: ${e.message}`); process.exit(1); });
