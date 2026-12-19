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

import { readFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { hostname } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sessionsDir, rapidHome } from '../sessions.mjs';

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

export function findDriver(cwd = process.cwd()) {
  const root = repoRoot(cwd);
  if (!root) return null;
  let reg = {};
  try { reg = JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8')); } catch {}
  const dir = sessionsDir();
  const found = [];
  let names = [];
  try { names = readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return null; }
  for (const f of names) {
    const slug = f.slice(0, -3);
    let body;
    try { body = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    if (field(body, 'Ended')) continue;
    const repo = field(body, 'Repo')?.replace(/\s+\(.*/, '');
    if (!repo || repo === 'n/a' || real(repo.replace(/^~/, process.env.HOME)) !== root) continue;
    const driver = field(body, 'Driver')?.match(/rapid\/([\w-]+)/)?.[1];
    if (driver && driver !== slug) continue; // a rider
    const e = reg[slug];
    if (!e?.pane || (e.host && e.host !== hostname())) continue;
    const box = spawnSync(process.execPath, [join(HERE, 'relay.mjs'), 'box', e.pane], { encoding: 'utf8', timeout: 8000 }).stdout?.trim();
    if (!box || box === 'unknown' || box === 'gone') continue;
    const leads = new RegExp(`^\\*\\*Room\\*\\*.*(?:driver|lead): rapid/${slug}\\b`, 'mi').test(body);
    found.push({ slug, pane: e.pane, leads, mtime: statSync(join(dir, f)).mtimeMs });
  }
  found.sort((a, b) => (b.leads - a.leads) || (b.mtime - a.mtime));
  return found[0] || null;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const d = findDriver();
  if (!d) process.exit(1);
  console.log(`${d.slug} ${d.pane}`);
}
