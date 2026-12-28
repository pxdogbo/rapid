#!/usr/bin/env node
// rapid · compact-peers — PostToolUse(Bash) hook. After a driver merges a PR
// (`gh pr merge`), its finished riders close at once, worktree included, and
// the riders that still have work get `/compact`. (The name is from when it
// only compacted; running chats call it by this path, so it stays.)
//
// WHY: a merge is the natural end of a collab round. A rider whose lanes just
// landed is done: compacting it kept a chat open that the user then had to
// close by hand. Closing it right away is what the user wants; a rider that
// still has a note open or is waiting on an answer keeps going, compacted,
// since what it carried about the lanes that shipped is no longer needed.
//
// WHAT IT DOES: when the chat that merged is a driver (its doc names no
// driver of its own) with riders open, it starts `riders.mjs sweep` in the
// background and prints one line for the driver to pass on. The sweep checks
// each of that driver's riders the way `rapid close` does: finished → closed
// (pane, worktree, merged branches; doc archived, noted in the driver's
// Collab section); work left and idle → /compact; busy → left alone.
//
// SAFETY: only this driver's own riders, on this machine; never the driver's
// own chat; never a rider's merge (a rider merging its own PR doesn't touch
// anyone). Wrapped so it can never throw or slow the merge. Always exits 0.

import { readPayload, toolCommand, toolCwd, resolveCwd, sessionForCwd, sessionsDir, rapidHome } from './_shared.mjs';
import { mux, myPane } from '../collab-live/mux.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, hostname } from 'node:os';
import { spawn } from 'node:child_process';

const RIDERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'collab-live', 'riders.mjs');
const read = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
const docOf = (slug) => read(join(sessionsDir(), `${slug}.md`));
const driverOf = (body) => (body.match(/^\*\*Driver:\*\*\s*rapid\/([\w-]+)/m) || body.match(/driver: rapid\/([\w-]+) \(you are a rider/))?.[1];

async function main() {
  const payload = await readPayload();
  const cmd = toolCommand(payload);
  if (!/\bgh\s+pr\s+merge\b/.test(cmd)) return;
  const out = typeof payload.tool_response === 'string' ? payload.tool_response : JSON.stringify(payload.tool_response || '');
  if (!/\bmerged\b/i.test(out)) return; // the merge failed

  let panes = {};
  try { panes = JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8')); } catch { return; }
  const here = (s) => panes[s]?.pane && (!panes[s].host || panes[s].host === hostname());
  // Who merged: the session this chat's pane is bound to, else the one the command ran in.
  const pane = myPane();
  const lead = (pane && Object.keys(panes).find((s) => here(s) && panes[s].pane === pane)) ||
    sessionForCwd(resolveCwd(cmd, toolCwd(payload)))?.slug;
  if (!lead || !existsSync(join(sessionsDir(), `${lead}.md`)) || driverOf(docOf(lead))) return; // not a driver
  const riders = Object.keys(panes).filter((s) => s !== lead && here(s) && driverOf(docOf(s)) === lead);
  if (!riders.length || !here(lead)) return;

  const session = mux(['display-message', '-p', '-t', panes[lead].pane, '#{session_name}']).trim();
  if (!session) return;
  spawn(process.execPath, [RIDERS, 'sweep', '--lead', lead, '--session', session], { detached: true, stdio: 'ignore', cwd: homedir() }).unref();
  process.stdout.write(`rapid: merged — your finished riders close now, worktree included; riders with work left get /compact (checking ${riders.map((s) => `rapid/${s}`).join(', ')}). Each one that closes is noted in your doc's Collab section.\n`);
}

main().catch(() => {}).finally(() => process.exit(0));
