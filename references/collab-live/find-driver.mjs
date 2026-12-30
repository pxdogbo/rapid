#!/usr/bin/env node
// find-driver — the open driver chat for the repo in the current folder.
//
// `rapid rider` asks a driver for riders. A driver started with `rapid start`
// lives in its own tmux session, but most drivers are ordinary chats (a Rex
// tab, a tmux pane) that ran /rapid. This finds those: active session docs for
// this repo that aren't riders, whose chat pane is registered and still has an
// agent in it. A driver that already leads riders wins, then the most
// recently updated session.
//
// Prints "<slug> <pane>" for the best one, or nothing (exit 1).
//
//   find-driver.mjs --closed
//
// The other half: a new driver asks which session it should pick up. That is
// this repo's most recent driver session with unfinished notes whose chat has
// closed. Prints "<slug> <number of unfinished notes>", or nothing (exit 1).
// Two chats writing one session doc lose each other's notes, so only a chat
// known to be closed counts: when in doubt, nothing.

import { existsSync, readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { hostname } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sessionsDir, rapidHome } from '../sessions.mjs';
import { mux, myPane } from './mux.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

// The main checkout of the repo the current folder belongs to (a worktree
// counts as its repo).
function repoRoot(cwd) {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return real(common.endsWith('/.git') ? dirname(common) : common);
  } catch { return null; }
}

const field = (body, name) => body.match(new RegExp(`^\\*\\*${name}:\\*\\*\\s*(.*)$`, 'm'))?.[1]?.trim();

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };

// This repo's session docs that aren't riders and haven't ended.
function driverSessions(cwd) {
  const root = repoRoot(cwd);
  if (!root) return [];
  const dir = sessionsDir();
  let names = [];
  try { names = readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return []; }
  const found = [];
  for (const f of names) {
    const slug = f.slice(0, -3);
    let body, mtime;
    try { body = readFileSync(join(dir, f), 'utf8'); mtime = statSync(join(dir, f)).mtimeMs; } catch { continue; }
    if (field(body, 'Ended')) continue;
    const repo = field(body, 'Repo')?.replace(/\s+\(.*/, '');
    if (!repo || repo === 'n/a' || real(repo.replace(/^~/, process.env.HOME)) !== root) continue;
    const driver = field(body, 'Driver')?.match(/rapid\/([\w-]+)/)?.[1];
    if (driver && driver !== slug) continue; // a rider
    const leads = new RegExp(`^\\*\\*Room\\*\\*.*(?:driver|lead): rapid/${slug}\\b`, 'mi').test(body);
    found.push({ slug, body, leads, mtime });
  }
  return found.sort((a, b) => (b.leads - a.leads) || (b.mtime - a.mtime));
}

export function findDriver(cwd = process.cwd(), { not = '' } = {}) {
  const reg = readJson(join(rapidHome(), 'collab-panes.json'));
  for (const { slug, leads, mtime } of driverSessions(cwd)) {
    const e = reg[slug];
    if (!e?.pane || e.pane === not || (e.host && e.host !== hostname())) continue;
    const box = spawnSync(process.execPath, [join(HERE, 'relay.mjs'), 'box', e.pane], { encoding: 'utf8', timeout: 8000 }).stdout?.trim();
    if (!box || box === 'unknown' || box === 'gone') continue;
    return { slug, pane: e.pane, leads, mtime };
  }
  return null;
}

// ── A session whose chat has closed ─────────────────────────────────────────
const RECENT = 7 * 24 * 3600_000; // older ones wait in the menu's Resume line
const SHELLS = /^-?(zsh|bash|fish|sh|dash|login)$/;

// Queued, in progress, not shipped yet, or waiting on an answer. Parked notes
// were set aside on purpose, and handed-over ones are someone else's.
function unfinished(body) {
  const notes = (body.split(/^## Notes[ \t]*$/m)[1] || '').split(/^## /m)[0];
  return notes.split(/^(?=- \[)/m).filter((n) => /^- \[[ ~c!]\]/.test(n) && !/^\s+- handed to: rapid\//m.test(n)).length;
}

function paneClosed(e, mine) {
  if (e.pane === mine) return true; // this new chat opened where the old one was
  let out;
  try { out = mux(['display-message', '-p', '-t', e.pane, '#{pid}\t#{pane_current_command}']).trim(); }
  catch {
    // No such pane, as long as the terminal itself answers.
    try { mux(['list-panes', '-a', '-F', '#{pane_id}']); return true; } catch { return false; }
  }
  const [server, cmd = ''] = out.split('\t');
  return Boolean(e.tmux && server && e.tmux !== server) || SHELLS.test(cmd);
}

// A Claude Code chat in the background lives on without its pane.
function inBackground(slug) {
  const jobs = process.env.CLAUDE_JOB_DIR ? dirname(process.env.CLAUDE_JOB_DIR) : join(process.env.CLAUDE_CONFIG_DIR || join(process.env.HOME, '.claude'), 'jobs');
  return Object.entries(readJson(join(rapidHome(), 'collab-chats.json')))
    .some(([id, s]) => s === slug && existsSync(join(jobs, id)) && readJson(join(jobs, id, 'state.json')).state !== 'stopped');
}

export function findClosed(cwd = process.cwd()) {
  const mine = myPane();
  if (findDriver(cwd, { not: mine })) return null; // one is open: this is a second chat on purpose
  const reg = readJson(join(rapidHome(), 'collab-panes.json'));
  for (const { slug, body, mtime } of driverSessions(cwd)) {
    const notes = unfinished(body), e = reg[slug];
    if (!notes || Date.now() - mtime > RECENT || /^pending/.test(field(body, 'Handoff') || '')) continue;
    // Never seen in a pane here: it may be open somewhere rapid can't look.
    if (!e?.pane || (e.host && e.host !== hostname())) continue;
    if (!paneClosed(e, mine) || inBackground(slug)) continue;
    return { slug, notes };
  }
  return null;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const closed = process.argv.includes('--closed');
  const d = closed ? findClosed() : findDriver();
  if (!d) process.exit(1);
  console.log(`${d.slug} ${closed ? d.notes : d.pane}`);
}
