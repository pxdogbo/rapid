#!/usr/bin/env node
// rapid · hooks/permission-watch — a chat stopped by a permission check says so.
//
//   PermissionDenied   (Claude Code) auto mode refused an action
//   PermissionRequest  (Claude Code, Codex) a permission dialog is about to open
//   Stop               the turn ended, so no dialog is open in this chat
//
// Files the block for `rapid blocked` and, for a rider, tells its driver, who
// asks the user. It reports only: it prints no decision, so it can never allow,
// deny or retry anything. Telling the driver means typing into its chat, which
// takes seconds, so a detached copy of this script does that and the agent
// doesn't wait. A dialog gets 8 seconds first: the user may be right there.

import { basename, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPayload, sessionForCwd, riderOf } from './_shared.mjs';
import { add, clear, dialogOpen, open, tellDriver } from '../collab-live/blocked.mjs';

const ME = fileURLToPath(import.meta.url);
// Questions, not permissions (rider-voice.mjs handles those).
const NOT_THESE = /^(AskUserQuestion|EnterPlanMode|ExitPlanMode|request_user_input)$/;

async function report(id, cwd) {
  const b = open().find((x) => x.id === id);
  if (!b) return;
  if (b.kind === 'waiting') {
    await new Promise((r) => setTimeout(r, Number(process.env.RAPID_BLOCKED_WAIT_MS ?? 8000)));
    if ((await dialogOpen(b.slug)) === false) return void clear((x) => x.id === id);
  }
  tellDriver(b, cwd);
}

async function main() {
  if (process.argv[2] === '--report') return report(process.argv[3], process.argv[4]);
  const p = await readPayload();
  const sess = sessionForCwd(p?.cwd);
  if (!sess) return;
  if (p.hook_event_name === 'Stop') return void clear((b) => b.slug === sess.slug && b.kind === 'waiting');
  const kind = { PermissionDenied: 'denied', PermissionRequest: 'waiting' }[p.hook_event_name];
  if (!kind || NOT_THESE.test(p.tool_name || '')) return;
  const input = p.tool_input || {};
  const { item, fresh } = add({
    slug: sess.slug, driver: riderOf(p.cwd)?.driver || null, project: basename(dirname(sess.wt)), kind,
    agent: /\/\.codex\//.test(p.transcript_path || '') ? 'codex' : 'claude',
    tool: p.tool_name, what: String(input.command || input.file_path || JSON.stringify(input)).slice(0, 4000),
    reason: String(p.reason || '').slice(0, 300),
  });
  if (fresh && item.driver) spawn(process.execPath, [ME, '--report', item.id, sess.wt], { detached: true, stdio: 'ignore' }).unref();
}

if (/permission-watch\.mjs$/.test(process.argv[1] || '')) main().catch(() => {});
