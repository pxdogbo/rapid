#!/usr/bin/env node
// rapid · session-page — keeps a live sesh page for every rapid session,
// plus one "board" page listing all live sessions. The page is the session's
// dashboard (what needs you, what's open, what shipped, a progress bar, notes by
// hour) and doubles as a reminder to come back to the work.
//
// THREE WAYS IN
//   PostToolUse hook (no args): after any tool call, if a session doc changed
//     since its last upload, spawn a detached `--sync` and exit at once. The
//     tool call never waits on the network.
//   --url <slug>: print the session's page link INSTANTLY (no network) and
//     start a background sync. The link is known up front because this script
//     picks each page's id itself (sesh accepts caller-chosen ids that are
//     long and random), which keeps session start network-free.
//   --board: print the board link the same way.
//   --sync: upload every changed doc now (what the background child runs).
//
// CONFIG: ~/.rapid/sesh.json → { "url": "https://…", "key": "<personal app key>" }.
// Missing or unreadable → every mode is a silent no-op (prints nothing).
// STATE: ~/.rapid/pages.json → { sessions: { <slug>: { id, mtime } }, board: { id, hash } }.
//
// SAFETY: never blocks, never throws, always exits 0. A failed upload leaves
// the doc's mtime unrecorded, so the next tool call retries it. One sync at a
// time (lock file, stale after 60 s). Writes nothing to session docs.

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, openSync, closeSync, unlinkSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rapidHome, sessionsDir, parseDoc } from '../sessions.mjs';
export { parseDoc };

// sesh.json; sheets.json is the name from before the rename to sesh, still read.
const CONFIGS = ['sesh.json', 'sheets.json'].map((f) => join(rapidHome(), f));
const STATE = join(rapidHome(), 'pages.json');
const LOCK = join(rapidHome(), 'pages.lock');

function config() {
  try {
    const file = CONFIGS.find((f) => existsSync(f));
    if (!file) return null;
    const c = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof c.url === 'string' && typeof c.key === 'string' && c.url && c.key) return { url: c.url.replace(/\/$/, ''), key: c.key.trim() };
  } catch {}
  return null;
}

function loadState() {
  try {
    const s = JSON.parse(readFileSync(STATE, 'utf8'));
    return { sessions: s.sessions || {}, board: s.board || null };
  } catch {
    return { sessions: {}, board: null };
  }
}
function saveState(s) {
  const tmp = STATE + '.tmp';
  writeFileSync(tmp, JSON.stringify(s, null, 2));
  renameSync(tmp, STATE);
}

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => Array.from(randomBytes(20), (b) => ALPHABET[b % ALPHABET.length]).join('');

function liveDocs() {
  const dir = sessionsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const path = join(dir, f);
      try { return { slug: f.slice(0, -3), path, mtime: statSync(path).mtimeMs }; } catch { return null; }
    })
    .filter(Boolean);
}

// ── Upload ─────────────────────────────────────────────────────────────────
async function put(cfg, id, template, data) {
  const res = await fetch(`${cfg.url}/api/pages/${id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ template, data }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`sesh ${res.status}`);
}

const pageUrl = (cfg, id) => `${cfg.url}/p/${id}`;

function ensureIds(state, slugs) {
  let changed = false;
  for (const slug of slugs) {
    if (!state.sessions[slug]) { state.sessions[slug] = { id: newId(), mtime: 0 }; changed = true; }
  }
  if (!state.board) { state.board = { id: newId(), hash: '' }; changed = true; }
  return changed;
}

function lock() {
  try {
    if (existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs > 60000) unlinkSync(LOCK);
    closeSync(openSync(LOCK, 'wx'));
    return true;
  } catch {
    return false;
  }
}

async function sync(cfg) {
  if (!lock()) return;
  try {
    const state = loadState();
    const docs = liveDocs();
    ensureIds(state, docs.map((d) => d.slug));
    const summaries = [];
    for (const d of docs) {
      let body;
      try { body = readFileSync(d.path, 'utf8'); } catch { continue; }
      const data = parseDoc(d.slug, body);
      const entry = state.sessions[d.slug];
      if (entry.mtime !== d.mtime) {
        try {
          await put(cfg, entry.id, 'rapid-session', data);
          entry.mtime = d.mtime;
        } catch {}
      }
      const counts = { 'needs-you': 0, working: 0, queued: 0, done: 0, shipped: 0, parked: 0, dropped: 0 };
      for (const n of data.notes) counts[n.status]++;
      const next = data.notes.find((n) => n.status === 'needs-you') || data.notes.find((n) => n.status === 'working') || data.notes.find((n) => n.status === 'queued');
      summaries.push({ slug: data.slug, repo: data.repo, url: pageUrl(cfg, entry.id), counts, next: next ? cap(next.text, 300) : undefined, updatedAt: new Date(d.mtime).toISOString() });
    }
    // Sessions whose doc left the live folder (archived or deleted): mark their page ended once, then forget them.
    const live = new Set(docs.map((d) => d.slug));
    for (const [slug, entry] of Object.entries(state.sessions)) {
      if (live.has(slug)) continue;
      const archived = join(sessionsDir(), 'archive', `${slug}.md`);
      try {
        if (existsSync(archived)) await put(cfg, entry.id, 'rapid-session', { ...parseDoc(slug, readFileSync(archived, 'utf8')), ended: true });
        delete state.sessions[slug];
      } catch {}
    }
    const hash = createHash('sha256').update(JSON.stringify(summaries)).digest('hex');
    if (hash !== state.board.hash) {
      try {
        await put(cfg, state.board.id, 'rapid-board', { sessions: summaries.slice(0, 200), syncedAt: new Date().toISOString() });
        state.board.hash = hash;
      } catch {}
    }
    saveState(state);
  } finally {
    try { unlinkSync(LOCK); } catch {}
  }
}

function syncInBackground() {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--sync'], { detached: true, stdio: 'ignore' });
  child.unref();
}

function anyChanged() {
  const state = loadState();
  return liveDocs().some((d) => state.sessions[d.slug]?.mtime !== d.mtime) || Object.keys(state.sessions).some((s) => !existsSync(join(sessionsDir(), `${s}.md`)));
}

async function main() {
  const cfg = config();
  if (!cfg) return;
  const [mode, arg] = process.argv.slice(2);
  if (mode === '--sync') return sync(cfg);
  if (mode === '--url' || mode === '--board') {
    const state = loadState();
    const slugs = mode === '--url' && arg ? [arg] : [];
    if (ensureIds(state, slugs)) saveState(state);
    const id = mode === '--url' ? state.sessions[arg]?.id : state.board.id;
    if (id) console.log(pageUrl(cfg, id));
    syncInBackground();
    return;
  }
  // Hook mode: drain the payload (unused), then sync in the background only if a doc changed.
  for await (const _ of process.stdin) { /* drain */ }
  if (anyChanged()) syncInBackground();
}

main().catch(() => {}).finally(() => process.exit(0));
