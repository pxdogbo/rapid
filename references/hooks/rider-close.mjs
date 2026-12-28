#!/usr/bin/env node
// rapid · rider-close — PreCompact hook. A rider about to be compacted that
// has finished its work closes instead: its pane goes, its worktree is
// cleared (any branch not matched on main is kept) and its doc is archived. A
// rider with work left is compacted as usual.
//
// WHY: a rider gets compacted when its chat fills up or its driver asks, and
// by then it has usually finished. A compacted rider left open is a chat the
// user ends up closing by hand.
//
// WHAT IT DOES: when this chat is a rider (its pane is registered and its doc
// names a driver), it starts `riders.mjs close <slug> --compacting` in the
// background and returns at once, so compaction is never held up. That check
// is the one `rapid close` uses, except that the chat being busy compacting
// doesn't count as work. A finished rider's pane closes, which ends the
// compaction with it. Prints nothing (PreCompact output goes into the
// summary) and always exits 0.

import { readPayload, toolCwd, sessionForCwd, sessionsDir, rapidHome } from './_shared.mjs';
import { myPane } from '../collab-live/mux.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, hostname } from 'node:os';
import { spawn } from 'node:child_process';

const RIDERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'collab-live', 'riders.mjs');
const json = (f) => { try { return JSON.parse(readFileSync(join(rapidHome(), f), 'utf8')); } catch { return {}; } };

async function main() {
  const payload = await readPayload();
  const pane = myPane();
  if (!pane || json('config.json').autoCloseRiders === false) return;
  const panes = json('collab-panes.json');
  const slug = Object.keys(panes).find((s) => panes[s]?.pane === pane && (!panes[s].host || panes[s].host === hostname())) ||
    sessionForCwd(toolCwd(payload))?.slug;
  if (!slug) return;
  let body = '';
  try { body = readFileSync(join(sessionsDir(), `${slug}.md`), 'utf8'); } catch { return; }
  if (!/^\*\*Driver:\*\*\s*rapid\/[\w-]+/m.test(body) && !/driver: rapid\/[\w-]+ \(you are a rider/.test(body)) return; // drivers compact as usual
  spawn(process.execPath, [RIDERS, 'close', slug, '--compacting', '--pane', pane], { detached: true, stdio: 'ignore', cwd: homedir() }).unref();
}

main().catch(() => {}).finally(() => process.exit(0));
