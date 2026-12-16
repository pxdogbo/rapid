#!/usr/bin/env node
// rapid · register-pane — a chat in a tmux or Rex pane registers itself for live
// collab the first time it writes its own session doc, so peers can message it
// directly and nobody has to say `collab` in it first.
//
// Why: the relay names a chat by its directory (the session's worktree). A
// chat that sits at the repo root (a `rapid-driver` chat, any chat that ran
// `/rapid` in the main checkout) has no such directory, so until it ran
// `relay.mjs bind <slug>` it was invisible: messages to it fell back to its
// doc and the user had to relay. This hook does the bind.
//
// PostToolUse (Write|Edit|MultiEdit|Bash). Binds $TMUX_PANE → <slug> when:
//   - this process is in tmux and the tool WROTE ~/.rapid/sessions/<slug>.md
//     (not archive/): a Write/Edit to it, or a writing Bash command naming it
//     (redirect, tee, sed -i, python/node, mv, cp) — never a plain read;
//   - the pane's directory isn't already some session's worktree (the relay
//     resolves those by itself);
//   - the pane isn't bound to any session yet, and <slug> isn't bound to
//     another pane that still exists (so a lead writing a peer's doc never
//     steals the peer's registration).
// Local only, fail-quiet, always exits 0, prints nothing.

import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { hostname } from 'node:os';
import { readPayload, rapidHome, sessionsDir, sessionForCwd, toolCwd } from './_shared.mjs';
import { mux, myPane, myServer } from '../collab-live/mux.mjs';

function touchedSlug(payload) {
  const dir = sessionsDir().replace(/\/+$/, '');
  const input = payload?.tool_input || {};
  // Only a write names this chat's own session; reading another session's
  // doc (a resume scan, a peer's queue) must not bind.
  const writes = typeof input.command === 'string' && /(^|[^<2&])>|\btee\b|\bsed\s+-i|\bperl\s+-[a-z]*i|\bpython3?\b|\bnode\b|\bmv\b|\bcp\b/.test(input.command);
  const texts = [input.file_path, writes ? input.command : null].filter((t) => typeof t === 'string');
  const home = process.env.HOME || '';
  for (const t of texts) {
    // Absolute, ~-relative, or $HOME-relative spellings of the sessions dir.
    const spellings = [dir, home && dir.startsWith(home) ? '~' + dir.slice(home.length) : null, home && dir.startsWith(home) ? '$HOME' + dir.slice(home.length) : null].filter(Boolean);
    for (const base of spellings) {
      const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = t.match(new RegExp(`${esc}/([a-z0-9][a-z0-9-]*)\\.md`));
      if (m) return m[1];
    }
    // `cd ~/.rapid/sessions && … <slug>.md`
    if (/\.rapid\/sessions\b/.test(t) && !/archive\//.test(t)) {
      const m = t.match(/(?:^|[\s'"=])([a-z0-9][a-z0-9-]*)\.md\b/);
      if (m) return m[1];
    }
  }
  return null;
}

function paneExists(pane) {
  try { mux(['display-message', '-p', '-t', pane, '#{pane_id}']); return true; } catch { return false; }
}

async function main() {
  const pane = myPane();
  if (!pane) return;
  const payload = await readPayload();
  const slug = touchedSlug(payload);
  if (!slug) return;
  try { readFileSync(join(sessionsDir(), `${slug}.md`)); } catch { return; }
  if (sessionForCwd(toolCwd(payload))) return;

  const file = join(rapidHome(), 'collab-panes.json');
  let reg = {};
  try { reg = JSON.parse(readFileSync(file, 'utf8')) || {}; } catch {}
  const server = myServer();
  const mine = Object.entries(reg).find(([, e]) => e && e.bound && e.pane === pane && (!e.tmux || e.tmux === server));
  if (mine) return; // this pane already has a session
  const theirs = reg[slug];
  // Pane ids are only reused across tmux servers, so a same-server entry whose
  // pane still exists is a live registration.
  if (theirs && theirs.pane && theirs.pane !== pane && (!theirs.host || theirs.host === hostname()) && theirs.tmux === server && paneExists(theirs.pane)) return;

  reg[slug] = { pane, host: hostname(), updated: new Date().toTimeString().slice(0, 5), bound: true, tmux: server };
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(reg, null, 2) + '\n');
  renameSync(tmp, file);
  // Like `relay.mjs bind`, this also names the pane (project · role · slug).
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL('../collab-live/relay.mjs', import.meta.url)), 'name', slug, pane], { stdio: 'ignore', timeout: 5000 });
  } catch {}
}

main().catch(() => {}).finally(() => process.exit(0));
