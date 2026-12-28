#!/usr/bin/env node
// rapid · reap — clears worktrees whose work has already shipped, so finished
// sessions stop filling the disk. Runs by itself (as a hook) and on demand.
//
// WHY: sessions are started far more often than they are ended. Each one
// leaves a worktree behind, and a worktree with its own dependency install is
// 1–3 GB. Measured Dec 2026: one repo had 33 worktrees with at most 4 in real
// use, and the disk went from 60 GB free to 7 GB in two weeks. A cleanup the
// user has to remember to ask for does not get run, so this one runs itself.
//
// WHAT IT DOES, per repo, for every linked worktree (not only ones that still
// have a session doc — orphans were the pile nobody could see):
//   reap    shipped + clean + idle  → `git worktree remove` (never --force),
//           delete the session's local branches that are already in main,
//           move the session doc to sessions/archive/ (so it can be resumed)
//   detach  leftover agent worktree (<repo>/.claude/worktrees/agent-*,
//           ~/.codex/worktrees/…) that is clean + idle → remove the worktree,
//           KEEP its branch, so no commit is lost
//   strip   kept worktree that is idle → delete git-ignored build leftovers
//           (a real node_modules, .next, Pods, …); a symlink is left alone
//   keep    everything else, with the reason
//
// WHAT CAN NEVER BE LOST: a worktree with uncommitted or untracked work is
// kept; a branch is deleted only when every change on it is already in
// origin/main; a worktree a process is sitting in is kept; a session with
// queued, unfinished, parked or blocked notes, an unread inbox note or a pending hand-off
// is kept; anything touched in the last few hours is kept. Remote branches and
// open PRs are never touched. A wrong guess here can only ever KEEP too much.
//
// "Shipped" = any one of: the commit is an ancestor of origin/main · merging
// it into origin/main changes nothing (catches squash merges) · `git cherry`
// finds no commit missing from main · its branch has a MERGED PR on GitHub ·
// every commit on it is also in one of the session's merged batch PRs (a note
// branch never has a PR of its own: `push` cherry-picks it onto
// rapid/<slug>-batch-<N>, and that is what gets squash-merged).
//
// An untracked file that is a byte-identical copy of the same path in the main
// checkout (a tool's config folder, an env file) is not the user's work and
// does not count as uncommitted. An older copy of the main checkout's agent
// settings (.codex, .agents, …) doesn't either: it is moved to
// ~/.rapid/leftovers/<slug>/ before the worktree goes, so nothing is lost.
//
// A note handed to another session (`- handed to: rapid/<slug>`) doesn't hold
// a worktree. A branch it names stays, even when it is not on main.
//
// A rider (its doc names a **Driver:**) whose notes all say shipped or dropped
// doesn't need its work matched on main: its driver often lands it in a
// changed form git can't recognise. Its worktree goes, its branches stay.
//
// USAGE
//   node reap.mjs                      dry run for the repo in cwd: prints the plan
//   node reap.mjs --apply              do it
//   node reap.mjs --apply --idle-hours 1    what `wash` runs (default: 12)
//   node reap.mjs --repo <path> …      another repo
//   node reap.mjs --json               machine-readable result
//   node reap.mjs --only <worktree> [--ignore-in-use] …   just this worktree
//       (collab-live/riders.mjs asks this before it closes a finished rider)
//   node reap.mjs --hook               PostToolUse(Bash) mode: after a PR merge
//       or a new worktree, start `--apply` in the background and return at once
//
// Config (~/.rapid/config.json): "autoReap": false turns the hook off,
// "autoReapIdleHours": <n> changes the idle window. Every run appends one line
// to ~/.rapid/reap.log. Node built-ins only; the hook mode always exits 0.

import {
  readFileSync, writeFileSync, existsSync, readdirSync, statSync, lstatSync,
  mkdirSync, renameSync, rmSync, cpSync, appendFileSync, realpathSync, utimesSync,
} from 'node:fs';
import { join, basename, dirname, resolve } from 'node:path';
import { syncTickets } from '../tickets.mjs';
import { withoutHanded, allNotesShipped } from '../sessions.mjs';
import { homedir } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HEAVY = ['node_modules', '.next', '.turbo', '.expo', 'Pods', 'DerivedData', 'dist', 'build', 'target', '.venv'];
const THROTTLE_MIN = 20; // hook mode: at most one background run per repo per 20 min

const rapidHome = () => process.env.RAPID_HOME || join(homedir(), '.rapid');
const expand = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
function config() {
  try { return JSON.parse(readFileSync(join(rapidHome(), 'config.json'), 'utf8')); } catch { return {}; }
}
const sessionsDir = () => expand(config().sessionsRoot) || join(rapidHome(), 'sessions');

function run(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, {
      stdio: ['ignore', 'pipe', 'pipe'], timeout: opts.timeout ?? 60_000,
      cwd: opts.cwd, env: opts.env ?? process.env, maxBuffer: 64 * 1024 * 1024,
    }).toString();
    return { ok: true, out: out.trim() };
  } catch (e) {
    return { ok: false, out: (e.stdout?.toString() ?? '').trim(), err: (e.stderr?.toString() ?? String(e.message)).trim(), code: e.status };
  }
}
const git = (cwd, args, opts) => run('git', ['-C', cwd, ...args], opts);
const kb = (p) => { const r = run('du', ['-sk', p], { timeout: 120_000 }); return parseInt((r.out || '0').split(/\s/)[0], 10) || 0; };
const gb = (k) => (k / 1048576).toFixed(1);

// The main checkout of whatever repo `cwd` is in (a worktree resolves to its parent repo).
function mainRoot(cwd) {
  const r = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!r.ok || !r.out) return null;
  return r.out.endsWith('/.git') ? dirname(r.out) : null;
}

function linkedWorktrees(root) {
  const r = git(root, ['worktree', 'list', '--porcelain']);
  if (!r.ok) return [];
  const list = [];
  for (const block of r.out.split(/\n\n+/)) {
    const wt = {};
    for (const line of block.split('\n')) {
      const [k, ...rest] = line.split(' ');
      const v = rest.join(' ');
      if (k === 'worktree') wt.path = v;
      else if (k === 'HEAD') wt.head = v;
      else if (k === 'branch') wt.branch = v.replace(/^refs\/heads\//, '');
      else if (k === 'locked') wt.locked = true;
      else if (k === 'prunable') wt.prunable = true;
      else if (k === 'bare') wt.bare = true;
    }
    if (wt.path) list.push(wt);
  }
  return list.slice(1).filter((w) => !w.bare); // first entry is the main checkout
}

// Every directory some running process has as its cwd.
function busyDirs() {
  const r = run('lsof', ['-a', '-d', 'cwd', '-Fn'], { timeout: 30_000 });
  return new Set((r.out || '').split('\n').filter((l) => l.startsWith('n/')).map((l) => l.slice(1)));
}
const inUse = (path, busy) => { for (const d of busy) if (d === path || d.startsWith(path + '/')) return true; return false; };

function sessionDocs(root) {
  const dir = sessionsDir();
  const docs = [];
  if (!existsSync(dir)) return docs;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const path = join(dir, file);
    let body; try { body = readFileSync(path, 'utf8'); } catch { continue; }
    // A folder name can hold a space; some docs have a remark after the path.
    const paths = (name) => { const v = (body.match(new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.+?)[ \\t]*$`, 'm')) || [])[1]; return v ? [expand(v), expand(v.split(/\s/)[0])] : []; };
    if (!paths('Repo').includes(root)) continue;
    const [full, first] = paths('Worktree');
    const wt = full && existsSync(full) ? full : first;
    docs.push({ slug: file.replace(/\.md$/, ''), path, body, wt: wt && wt !== 'n/a' ? wt : null });
  }
  return docs;
}

// Why a session doc says "leave me alone", or null.
function docHold(body) {
  if (/^\*\*Handoff:\*\*\s*pending/m.test(body)) return 'a hand-off is waiting to be picked up';
  const section = (name) => { // text between `## <name>` and the next `## ` heading
    const lines = body.split('\n');
    const start = lines.findIndex((l) => l.trim() === `## ${name}`);
    if (start === -1) return '';
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l.startsWith('## '));
    return (end === -1 ? rest : rest.slice(0, end)).join('\n');
  };
  const notes = section('Notes');
  if (/^\s*- \[p\]/m.test(notes)) return 'has a parked note';
  if (/^\s*- \[!\]/m.test(notes)) return 'has a blocked note';
  if (/^- \[ \]/m.test(notes)) return 'has queued notes';
  if (/^- \[~\]/m.test(notes)) return 'has a note in progress';
  if (/^\s*- \[ \]/m.test(section('Inbox'))) return 'has an unread inbox note';
  return null;
}

function mergedBranches(root) {
  const args = ['pr', 'list', '--state', 'merged', '--limit', '1000', '--json', 'number,headRefName,headRefOid,mergedAt,url',
    '-q', '.[] | "\\(.number) \\(.headRefOid) \\(.mergedAt) \\(.url) \\(.headRefName)"'];
  let r = run('gh', args, { cwd: root, timeout: 30_000 });
  if (!r.ok) { // several signed-in accounts: try each one's token
    const who = run('gh', ['auth', 'status'], { timeout: 10_000 });
    const users = [...((who.out || '') + (who.err || '')).matchAll(/account (\S+)/g)].map((m) => m[1]);
    for (const u of new Set(users)) {
      const t = run('gh', ['auth', 'token', '--user', u], { timeout: 10_000 });
      if (!t.ok || !t.out) continue;
      r = run('gh', args, { cwd: root, timeout: 30_000, env: { ...process.env, GH_TOKEN: t.out } });
      if (r.ok) break;
    }
  }
  const prs = (r.ok ? r.out.split('\n').filter(Boolean) : []).map((l) => {
    const [number, oid, mergedAt, url, ...name] = l.split(' ');
    return { number, oid, mergedAt, url, branch: name.join(' ') };
  });
  return { known: r.ok, prs, set: new Set(prs.map((p) => p.branch)) };
}

// Does `git cherry` find a commit on `ref` that `up` lacks? A rider's starting
// point ("rapid base: …", collab-live/crew.mjs) is a copy of work its driver
// still holds, so it never counts as the rider's own.
function nothingMissing(root, up, ref) {
  const ch = git(root, ['cherry', '-v', up, ref]);
  return ch.ok && !ch.out.split('\n').some((l) => /^\+ /.test(l) && !/^\+ \S+ rapid base: /.test(l));
}

function makeShipped(root, base, merged) {
  const baseTree = git(root, ['rev-parse', `${base}^{tree}`]).out;
  const cache = new Map();
  return (ref) => {
    if (cache.has(ref)) return cache.get(ref);
    let yes = false;
    if (merged.set.has(ref)) yes = true;
    else if (git(root, ['merge-base', '--is-ancestor', ref, base]).ok) yes = true;
    else {
      const mt = git(root, ['merge-tree', '--write-tree', base, ref]);
      if (mt.ok && baseTree && mt.out.split('\n')[0] === baseTree) yes = true;
      else {
        if (nothingMissing(root, base, ref)) yes = true;
      }
    }
    cache.set(ref, yes);
    return yes;
  };
}

// Hours since anything last happened in this worktree or its session doc.
function idleHours(wt, docPath) {
  const times = [];
  const add = (p) => { try { times.push(statSync(p).mtimeMs); } catch {} };
  const gd = git(wt, ['rev-parse', '--absolute-git-dir']).out;
  if (gd) { add(join(gd, 'logs', 'HEAD')); add(join(gd, 'index')); add(join(gd, 'HEAD')); }
  if (docPath) add(docPath);
  add(wt);
  return times.length ? (Date.now() - Math.max(...times)) / 3_600_000 : Infinity;
}

// Git-ignored build folders inside a worktree (real folders only, never a symlink).
function heavyDirs(wt) {
  const found = [];
  const walk = (dir, depth) => {
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === '.git') continue;
      const p = join(dir, e.name);
      if (!e.isDirectory() || e.isSymbolicLink()) continue;
      if (HEAVY.includes(e.name)) {
        if (git(wt, ['check-ignore', '-q', p]).ok) found.push(p);
        continue; // never descend into one
      }
      if (depth < 3) walk(p, depth + 1);
    }
  };
  walk(wt, 0);
  return found;
}

// Agent settings copied in from the main checkout, which has since moved on.
// A file main doesn't have (a new skill, say) is the user's work.
const SETTINGS = /^\.(codex|agents|claude|cursor|opencode)(\/|$)/;
function oldSettings(root, wt, path) {
  if (!SETTINGS.test(path)) return false;
  const files = git(wt, ['ls-files', '-z', '--others', '--exclude-standard', '--', path]);
  const list = files.out.split('\0').filter(Boolean);
  return files.ok && list.length > 0 && list.every((f) => existsSync(join(root, f)));
}

// Split `git status --porcelain` into real work and copies of main-checkout files.
function workState(root, wt) {
  const st = git(wt, ['status', '--porcelain']);
  if (!st.ok) return null;
  const real = []; const copies = []; const settings = [];
  for (const line of st.out.split('\n').filter(Boolean)) {
    const path = line.slice(3).replace(/^"|"$/g, '');
    const same = line.startsWith('??') && existsSync(join(root, path))
      && run('diff', ['-rq', join(wt, path), join(root, path)], { timeout: 20_000 }).ok;
    (same ? copies : line.startsWith('??') && oldSettings(root, wt, path) ? settings : real).push(path);
  }
  return { real, copies, settings };
}

// Is every commit on `ref` also in one of this session's merged batch PRs?
function inMergedBatch(root, ref, batches) {
  for (const pr of batches) {
    if (!git(root, ['cat-file', '-e', `${pr.oid}^{commit}`]).ok) {
      git(root, ['fetch', '--quiet', 'origin', `pull/${pr.number}/head`], { timeout: 30_000 });
      if (!git(root, ['cat-file', '-e', `${pr.oid}^{commit}`]).ok) continue;
    }
    if (nothingMissing(root, pr.oid, ref)) return true;
  }
  return false;
}

// A branch rapid/<x> belongs to the LONGEST known slug it starts with, so
// session `brisk-moped` never claims the branches of `brisk-moped-n94`.
function makeOwner(slugs) {
  return (branch) => {
    const x = branch.replace(/^rapid\//, '');
    let best = null;
    for (const s of slugs) if ((x === s || x.startsWith(s + '-')) && (!best || s.length > best.length)) best = s;
    return best;
  };
}

// ── Ship state: every session doc says for itself what reached main ─────────
// WHY: cleanup, Dash and the next agent kept asking GitHub whether a session's
// work had shipped, because docs went stale: a rider's notes stayed `[c]` after
// its driver's PR landed, `## Pushes` said `(open)` long after the merge, and
// report-only notes (tests, checks) sat at `[c]` forever. This pass writes the
// answer into the doc, from git and GitHub, after every PR and every sweep:
//   · `(open)` → `(merged <date>)` in `## Pushes` and the `**Pushed:**` header
//   · a `[c]` note whose commits are on main → `[x]` + `→ PR #n <url> (merged)`
//   · a `[c]` note with no commit of its own, in a session with nothing left
//     to ship → `[x]` + `→ nothing left to ship`
//   · the `**Shipped:**` header: `yes`, `no — <what is not on main>` or
//     `unknown — <why>`, with the time it was checked.
// It never flips a note it can't prove, never touches `[ ]`/`[~]`/`[!]`/`[p]`,
// and writes only when something changed.
const SHA = /\bcommits?:?\s*`?([0-9a-f]{7,40})\b/g;
const NOTE_BRANCH = /\bbranch:\s*`?(rapid\/[\w./-]+)/;
const day = (iso) => (iso || '').slice(0, 10);
function nowStamp() {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// A rider's driver ships the rider's commits in its own batch PRs.
const driverOf = (body) => body?.match(/^\*\*Driver:\*\*\s*rapid\/([\w-]+)/m)?.[1] ||
  body?.match(/(?:driver|lead): rapid\/([\w-]+)/i)?.[1];

// The merged PR (of `batches`) that carries every change on `ref`, or null.
function batchFor(root, ref, batches) {
  for (const pr of batches) if (inMergedBatch(root, ref, [pr])) return pr;
  return null;
}

function shipState(root, doc, ctx) {
  const { shipped, merged, wts, localBranches, ownerOf } = ctx;
  const driver = driverOf(doc.body);
  const owners = new Set([doc.slug, driver].filter(Boolean));
  const batches = merged.prs.filter((pr) => owners.has(ownerOf(pr.branch)) || pr.branch === `rapid/${doc.slug}`);
  const onMain = (ref) => shipped(ref) || inMergedBatch(root, ref, batches);
  const reasons = []; // uncommitted files, then `branch …`, then `note …` — grouped when written
  const wt = doc.wt && wts.find((w) => w.path === doc.wt || real(w.path) === real(doc.wt));
  const wtGone = !doc.wt || !wt || !existsSync(wt.path);
  if (!wtGone) {
    const work = workState(root, wt.path);
    if (!work) return { verdict: 'unknown — could not read its worktree' };
    if (work.real.length) reasons.push(`${work.real.length} uncommitted file${work.real.length > 1 ? 's' : ''}`);
  }
  const mine = localBranches.filter((b) => ownerOf(b) === doc.slug);
  const refs = [...new Set([!wtGone && (wt.branch || wt.head), ...mine].filter(Boolean))];
  for (const ref of refs) if (!onMain(ref)) reasons.push(`branch ${ref === wt?.head ? ref.slice(0, 7) : ref}`);

  // Notes, in doc order, numbered like `push` and `review` number them.
  const lines = doc.body.split('\n');
  const start = lines.findIndex((l) => l.trim() === '## Notes');
  const notes = [];
  if (start !== -1) {
    for (let i = start + 1; i < lines.length && !lines[i].startsWith('## '); i++) {
      if (/^- \[.\]/.test(lines[i])) notes.push({ at: i, end: i, box: lines[i][3], n: notes.length + 1 });
      else if (notes.length && /^\s+\S/.test(lines[i])) notes[notes.length - 1].end = i;
    }
  }
  const flips = [];
  const loose = [];
  for (const note of notes) {
    if (note.box !== 'c') continue;
    const text = lines.slice(note.at, note.end + 1).join('\n');
    const shas = [...new Set([...text.matchAll(SHA)].map((m) => m[1]))];
    const branch = text.match(NOTE_BRANCH)?.[1];
    const known = shas.filter((s) => git(root, ['cat-file', '-e', `${s}^{commit}`]).ok);
    if (shas.length && known.length < shas.length) { reasons.push(`note ${note.n} (commit ${shas.find((s) => !known.includes(s)).slice(0, 7)} is not on this Mac)`); continue; }
    if (shas.length) {
      const missing = shas.find((s) => !onMain(s));
      if (missing) { reasons.push(`note ${note.n} (commit ${missing.slice(0, 7)})`); continue; }
      flips.push({ note, pr: batchFor(root, shas[shas.length - 1], batches) });
    } else if (branch && git(root, ['rev-parse', '--verify', '--quiet', branch]).ok) {
      if (!onMain(branch)) { reasons.push(`note ${note.n} (branch ${branch})`); continue; }
      flips.push({ note, pr: merged.prs.find((p) => p.branch === branch) || batchFor(root, branch, batches) });
    } else loose.push(note);
  }
  const anyPr = /\bPR #\d+/.test(doc.body);
  if (wtGone && !refs.length && !anyPr && (loose.length || !notes.some((n) => n.box === 'x'))) {
    return { verdict: 'unknown — its worktree and branches are gone and no PR is recorded', flips, batches };
  }
  if (!reasons.length) for (const note of loose) flips.push({ note, pr: null, nothing: true });
  const handedOver = (n) => { const text = lines.slice(n.at, n.end + 1).join('\n'); return !withoutHanded(doc.slug, `## Notes\n${text}`).body.includes('- ['); };
  const open = notes.filter((n) => [' ', '~', '!', 'p'].includes(n.box) && !handedOver(n)).map((n) => n.n);
  const tail = open.length ? ` · still open: note${open.length > 1 ? 's' : ''} ${open.join(', ')}` : '';
  const verdict = reasons.length ? `no — not on main: ${describe(reasons)}${tail}` : `yes — all committed work is on main${tail}`;
  return { verdict, flips, batches, slug: doc.slug, ownerOf };
}

// ["2 uncommitted files", "branch a", "branch b", "note 6 (commit x)"] →
// "2 uncommitted files; branches a, b; note 6 (commit x)"
function describe(reasons) {
  const uniq = [...new Set(reasons)];
  const branches = uniq.filter((r) => r.startsWith('branch ')).map((r) => r.slice(7));
  const notes = uniq.filter((r) => r.startsWith('note '));
  const rest = uniq.filter((r) => !r.startsWith('branch ') && !r.startsWith('note '));
  const parts = [...rest];
  if (branches.length) parts.push(`branch${branches.length > 1 ? 'es' : ''} ${branches.join(', ')}`);
  if (notes.length) parts.push(notes.length > 3 ? `notes ${notes.map((n) => n.match(/^note (\d+)/)[1]).join(', ')}` : notes.join(', '));
  return parts.join('; ');
}

function applyShipState(body, state, merged) {
  let lines = body.split('\n');
  for (const { note, pr, nothing } of state.flips || []) {
    lines[note.at] = lines[note.at].replace(/^- \[c\]/, '- [x]');
    const where = pr ? `→ PR #${pr.number} ${pr.url} (merged)` : nothing ? '→ nothing left to ship' : '→ on main (merged)';
    const has = pr && lines.slice(note.at, note.end + 1).some((l) => l.includes(`PR #${pr.number}`));
    if (has) { // already names the PR: just mark it merged
      for (let i = note.at; i <= note.end; i++) if (lines[i].includes(`PR #${pr.number}`) && !/\(merged/.test(lines[i])) lines[i] += ' (merged)';
    } else lines[note.end] += `\n  ${where}`;
  }
  body = lines.join('\n');
  // `**Pushed:** no` beside notes that shipped is what made agents call a
  // rider's merged work unshipped: name the merged PRs its notes point to.
  if (merged.known && /^\*\*Pushed:\*\*\s*no\s*$/m.test(body)) {
    const byNum = new Map(merged.prs.map((p) => [p.number, p]));
    const notes = (body.match(/^## Notes\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m) || [])[1] || '';
    const carried = [...new Set([...notes.matchAll(/→ PR #(\d+)\s+(https:\/\/\S+\/pull\/\d+)/g)]
      .filter((m) => byNum.get(m[1])?.url === m[2]).map((m) => m[1]))].map((n) => byNum.get(n));
    if (carried.length) {
      const refs = carried.map((pr) => {
        const owner = state.ownerOf?.(pr.branch);
        return `PR #${pr.number} ${pr.url} (merged${owner && owner !== state.slug ? `, shipped by rapid/${owner}` : ''})`;
      });
      body = body.replace(/^\*\*Pushed:\*\*\s*no\s*$/m, `**Pushed:** ${refs.join(', ')}`);
    }
  }
  if (merged.known) {
    const byNum = new Map(merged.prs.map((p) => [p.number, p]));
    // ## Pushes: `PR #N (open)` → `PR #N (merged 2026-12-18)`
    body = body.replace(/PR #(\d+)([^\n]*?)\(open(?:, pr-only)?\)/g, (all, n, mid) =>
      byNum.has(n) && (!/https?:\/\//.test(mid) || mid.includes(byNum.get(n).url)) ? `PR #${n}${mid}(merged ${day(byNum.get(n).mergedAt)})` : all);
    // **Pushed:** header: mark each merged ref
    body = body.replace(/^\*\*Pushed:\*\*.*$/m, (line) => line.replace(/PR #(\d+)\b(\]?\(?\s*(https?:\/\/[^\s),]+)\)?)?/g, (all, n, _u, url, off) =>
      byNum.has(n) && (!url || url === byNum.get(n).url) && !/^\s*\(merged/.test(line.slice(off + all.length)) ? `${all} (merged)` : all));
  }
  const cur = body.match(/^\*\*Shipped:\*\*\s*(.*?)(?:\s*\(checked [^)]*\))?\s*$/m);
  if (cur && cur[1] === state.verdict) return body;
  const line = `**Shipped:** ${state.verdict} (checked ${nowStamp()})`;
  if (cur) return body.replace(/^\*\*Shipped:\*\*.*$/m, line);
  const anchor = body.match(/^\*\*Pushed:\*\*.*$/m) || body.match(/^\*\*Branch:\*\*.*$/m);
  if (!anchor) return body;
  let at = body.indexOf(anchor[0]) + anchor[0].length;
  const comment = body.slice(at).match(/^\n<!--[\s\S]*?-->/); // keep the Pushed explainer attached to it
  if (comment) at += comment[0].length;
  return body.slice(0, at) + '\n' + line + body.slice(at);
}

// Write the ship state into every live session doc of `root`. Returns the
// slugs whose doc changed, with their verdicts.
function stampDocs(root, ctx) {
  const changed = [];
  for (const doc of sessionDocs(root)) {
    if (!/^\*\*(Pushed|Branch|Worktree):\*\*/m.test(doc.body) || /^\*\*Ended:\*\*/m.test(doc.body)) continue;
    let state;
    try { state = shipState(root, doc, ctx); } catch { continue; }
    let fresh; try { fresh = readFileSync(doc.path, 'utf8'); } catch { continue; }
    if (fresh !== doc.body) continue; // the chat is writing it right now; next pass gets it
    const next = applyShipState(fresh, state, ctx.merged);
    if (next === fresh) continue;
    // Keep the doc's time: a stamp isn't activity, and the idle clock that
    // decides when a finished session is cleared must not restart.
    try { const t = statSync(doc.path); writeFileSync(doc.path, next); utimesSync(doc.path, t.atime, t.mtime); } catch { continue; }
    doc.body = next;
    changed.push({ slug: doc.slug, verdict: state.verdict, flipped: state.flips?.length || 0 });
  }
  // A note that came from a ticket closes that ticket when it ships.
  try { syncTickets(basename(root)); } catch {}
  return changed;
}

// Everything shipState needs, for one repo. null when origin can't be read.
function shipContext(root, { prune = true } = {}) {
  if (!git(root, ['fetch', ...(prune ? ['--prune'] : []), '--quiet', 'origin'], { timeout: 90_000 }).ok) return null;
  const base = ['origin/main', 'origin/master'].find((b) => git(root, ['rev-parse', '--verify', '--quiet', b]).ok);
  if (!base) return null;
  const merged = mergedBranches(root);
  const wts = linkedWorktrees(root);
  const docs = sessionDocs(root);
  const slugs = new Set([...docs.map((d) => d.slug), ...wts.map((w) => basename(w.path))]);
  const localBranches = (git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/rapid/']).out || '').split('\n').filter(Boolean);
  return { base, merged, shipped: makeShipped(root, base, merged), wts, localBranches, ownerOf: makeOwner(slugs) };
}

const isAgentWorktree = (p) => /\/\.claude\/worktrees\/agent-[^/]+$/.test(p) || p.startsWith(join(homedir(), '.codex', 'worktrees') + '/');

const real = (p) => { try { return realpathSync(p); } catch { return p; } };

function sweep(root, { apply, idle, only, ignoreInUse, dash }) {
  const res = { repo: basename(root), root, reaped: [], detached: [], stripped: [], kept: [], freedKb: 0, apply };
  const fetched = git(root, ['fetch', ...(dash ? [] : ['--prune']), '--quiet', 'origin'], { timeout: 90_000 });
  res.fetched = fetched.ok;
  if (dash && !fetched.ok) return { ...res, error: 'Could not refresh origin. No changes made.' };
  const base = ['origin/main', 'origin/master', 'main', 'master'].find((b) => git(root, ['rev-parse', '--verify', '--quiet', b]).ok);
  if (!base || (dash && !base.startsWith('origin/'))) { res.error = 'no main branch found'; return res; }
  const merged = mergedBranches(root);
  res.prStateKnown = merged.known;
  const shipped = makeShipped(root, base, merged);
  const busy = busyDirs();
  if (dash && !busy.size) return { ...res, error: 'Could not check running processes.' };
  const docs = sessionDocs(root);
  const wts = linkedWorktrees(root);
  if (dash && !wts.some(w => dirname(w.path) === dash.folder)) return { ...res, error: 'No linked worktrees in this folder.' };
  const slugs = new Set([...docs.map((d) => d.slug), ...wts.map((w) => basename(w.path))]);
  const checkedOut = new Set(wts.map((w) => w.branch).filter(Boolean));
  const localBranches = (git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/rapid/']).out || '').split('\n').filter(Boolean);
  const ownerOf = makeOwner(slugs);
  // Before anything is archived, every doc records what reached main.
  if (apply && !dash && !only && fetched.ok && base.startsWith('origin/')) {
    res.stamped = stampDocs(root, { base, merged, shipped, wts, localBranches, ownerOf });
    for (const d of docs) { try { d.body = readFileSync(d.path, 'utf8'); } catch {} }
  }

  for (const wt of wts) {
    if (dash && (dirname(wt.path) !== dash.folder || real(wt.path) !== wt.path)) continue;
    if (only && real(wt.path) !== real(only)) continue;
    const slug = basename(wt.path);
    // Codex names the folder after the repo; its parent folder is the useful name
    const codex = wt.path.startsWith(join(homedir(), '.codex', 'worktrees') + '/');
    const name = codex ? `${basename(dirname(wt.path))} (codex)` : isAgentWorktree(wt.path) ? `${slug} (agent)` : slug;
    const keep = (why) => res.kept.push({ name, path: wt.path, why });
    if (wt.prunable || !existsSync(wt.path)) continue; // `git worktree prune` handles it
    if (!ignoreInUse && inUse(wt.path, busy)) { keep('in use'); continue; }
    if (wt.locked) { keep('locked'); continue; }
    if (dash && (!wt.branch?.startsWith('rapid/') || isAgentWorktree(wt.path))) {
      keep('outside Rapid'); continue;
    }
    const work = workState(root, wt.path);
    if (!work) { keep('could not read its state'); continue; }
    if (dash) {
      // Ignore only known build output. In particular keep ignored .env files,
      // private settings, and any untracked files even if copied from main.
      const extra = git(wt.path, ['status', '--porcelain', '--ignored', '--untracked-files=normal']);
      if (!extra.ok || work.copies.length || work.settings.length || extra.out.split('\n').some(line => line &&
          (!line.startsWith('!! ') || !line.endsWith('/') || !HEAVY.includes(basename(line.slice(3)))))) {
        keep('local changes or private files'); continue;
      }
    }
    const dirty = work.real.length;
    const removeWorktree = () => { // copies of main-checkout files would make git refuse
      for (const c of work.copies) rmSync(join(wt.path, c), { recursive: true, force: true });
      for (const s of work.settings) {
        const to = join(rapidHome(), 'leftovers', `${slug}-${Date.now()}`, s);
        cpSync(join(wt.path, s), to, { recursive: true });
        rmSync(join(wt.path, s), { recursive: true, force: true });
      }
      return git(root, ['worktree', 'remove', wt.path]);
    };
    const doc = docs.find((d) => d.wt === wt.path) || docs.find((d) => d.slug === slug && !d.wt);
    if (dash && !doc && existsSync(join(sessionsDir(), slug + '.md'))) { keep('session identity unclear'); continue; }
    if (dash && doc && /^\s*- \[[~c]\]/m.test(doc.body)) { keep('unfinished notes'); continue; }
    const hours = idleHours(wt.path, doc?.path);
    const stripIfIdle = () => {
      if (dash || hours < idle) return;
      const dirs = heavyDirs(wt.path);
      if (!dirs.length) return;
      const size = dirs.reduce((t, d) => t + kb(d), 0);
      if (apply) for (const d of dirs) rmSync(d, { recursive: true, force: true });
      res.stripped.push({ name, folders: dirs.length, kb: size });
      res.freedKb += size;
    };
    if (dirty) { keep(`${dirty} uncommitted file${dirty > 1 ? 's' : ''}`); stripIfIdle(); continue; }

    const agent = isAgentWorktree(wt.path);
    if (agent) { // clean: the branch keeps every commit, so the folder can go
      if (hours < idle) { keep(`used ${Math.round(hours)}h ago`); continue; }
      const size = kb(wt.path);
      if (apply) {
        const rm = removeWorktree();
        if (!rm.ok) { keep(`git would not remove it: ${rm.err.split('\n')[0]}`); continue; }
      }
      res.detached.push({ name, branch: wt.branch || '(detached)', kb: size });
      res.freedKb += size;
      continue;
    }

    const own = doc ? withoutHanded(doc.slug, doc.body) : { branches: new Set() };
    const hold = doc && docHold(own.body);
    if (hold) { keep(hold); stripIfIdle(); continue; }
    const mine = localBranches.filter((b) => ownerOf(b) === slug);
    const driver = driverOf(doc?.body); // a rider's work ships in its driver's batch PRs
    const batches = merged.prs.filter((pr) => ownerOf(pr.branch) === slug || (driver && ownerOf(pr.branch) === driver));
    const open = (ref) => ref && !shipped(ref) && !inMergedBatch(root, ref, batches);
    const handed = mine.filter((b) => own.branches.has(b) && open(b)); // another session finishes these
    const unshipped = [handed.includes(wt.branch) ? null : wt.head, ...mine.filter((b) => !handed.includes(b))].filter(open);
    // A rider whose notes all say shipped (or dropped) is done, even when its
    // driver landed the work in a form git can't match (conflicts resolved in
    // a batch, a changed copy). Its branches are kept, so nothing is lost; only
    // the folder goes. A commit no branch holds (a detached head) still keeps it.
    const riderDone = !!(driver && allNotesShipped(doc.slug, doc.body)) && (!unshipped.includes(wt.head) || !!wt.branch);
    const kept = riderDone ? [...new Set([...handed, ...unshipped.filter((b) => mine.includes(b))])] : handed;
    if (unshipped.length && !riderDone) {
      const which = unshipped[0] === wt.head ? (wt.branch || 'its current commit') : unshipped[0];
      keep(`not merged yet: ${which}${unshipped.length > 1 ? ` (+${unshipped.length - 1} more)` : ''}`);
      stripIfIdle();
      continue;
    }
    if (hours < idle) { keep(`shipped, but used ${Math.round(hours)}h ago`); continue; }

    if (dash && apply && !dash.plan.some(p => p.path === wt.path && p.head === wt.head &&
        p.branch === wt.branch && p.doc === Boolean(doc))) { keep('preview changed'); continue; }
    const size = kb(wt.path);
    if (dash && apply) {
      const current = git(wt.path, ['rev-parse', 'HEAD']);
      const branch = git(wt.path, ['branch', '--show-current']);
      const nowBusy = busyDirs();
      if (!branch.ok || branch.out !== wt.branch || !current.ok || current.out !== wt.head || !nowBusy.size || inUse(wt.path, nowBusy) ||
          idleHours(wt.path, doc?.path) < idle) { keep('state changed'); continue; }
    }
    if (apply) {
      const rm = removeWorktree();
      if (!rm.ok) { keep(`git would not remove it: ${rm.err.split('\n')[0]}`); continue; }
      if (!dash) for (const b of mine) if (!kept.includes(b) && (!checkedOut.has(b) || b === wt.branch)) git(root, ['branch', '-D', b]);
      if (doc) {
        const arch = join(sessionsDir(), 'archive');
        mkdirSync(arch, { recursive: true });
        let dest = join(arch, basename(doc.path));
        if (existsSync(dest)) dest = join(arch, `${doc.slug}-${Date.now()}.md`);
        try { renameSync(doc.path, dest); } catch {}
      }
    }
    res.reaped.push({ name, ...(dash ? { path: wt.path, head: wt.head, branch: wt.branch } : {}), branches: dash ? 0 : mine.length - kept.length, ...(kept.length ? { keptBranches: kept } : {}), kb: size, doc: !!doc });
    res.freedKb += size;
  }
  if (apply && !dash) git(root, ['worktree', 'prune']);
  return res;
}

function summary(res) {
  if (res.error) return `rapid cleanup — ${res.repo}: skipped (${res.error})`;
  const parts = [];
  const names = (a) => a.slice(0, 6).map((x) => x.name).join(', ') + (a.length > 6 ? `, +${a.length - 6} more` : '');
  if (res.reaped.length) parts.push(`${res.reaped.length} shipped worktree${res.reaped.length > 1 ? 's' : ''} (${names(res.reaped)})`);
  if (res.detached.length) parts.push(`${res.detached.length} leftover agent worktree${res.detached.length > 1 ? 's' : ''}`);
  if (res.stripped.length) parts.push(`build leftovers in ${res.stripped.length}`);
  const verb = res.apply ? 'cleared' : 'would clear';
  if (!parts.length) return `rapid cleanup — ${res.repo}: nothing to clear (${res.kept.length} worktrees kept)`;
  return `rapid cleanup — ${res.repo}: ${verb} ${parts.join(' + ')}, ${gb(res.freedKb)} GB · kept ${res.kept.length}`;
}

const stateFile = () => join(rapidHome(), 'reap-state.json');
const readState = () => { try { return JSON.parse(readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
const writeState = (s) => { try { mkdirSync(rapidHome(), { recursive: true }); writeFileSync(stateFile(), JSON.stringify(s, null, 2)); } catch {} };

async function hook() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let payload; try { payload = JSON.parse(raw); } catch { return; }
  const cmd = payload.tool_input?.command || '';
  const shipping = /\bgh\s+pr\s+(create|merge)\b/.test(cmd) || /\bgit\b[^|;&]*\bpush\b/.test(cmd);
  if (!shipping && !/\bgit\b[^|;&]*\bworktree\s+add\b/.test(cmd)) return;
  let cwd = payload.cwd || process.cwd();
  for (const seg of cmd.split(/&&|;/)) { // honour a leading `cd <dir> &&`
    const m = seg.trim().match(/^cd\s+(.+)$/);
    if (m) { const t = expand(m[1].trim().replace(/^["']|["']$/g, '')); cwd = t.startsWith('/') ? t : join(cwd, t); }
  }
  const gitC = cmd.match(/\bgit\s+-C\s+("([^"]+)"|'([^']+)'|(\S+))/);
  if (gitC) { const t = expand(gitC[2] || gitC[3] || gitC[4]); if (t.startsWith('/') && existsSync(t)) cwd = t; }
  const root = mainRoot(cwd);
  if (!root) return;
  const wtRoot = expand(config().worktreesRoot) || join(homedir(), 'worktrees');
  if (!existsSync(join(wtRoot, basename(root))) && !sessionDocs(root).length) return; // not a rapid repo
  const state = readState();
  const mine = state[root] || {};
  // Ship state is cheap and must never wait 20 minutes: after any PR or push,
  // record it at once (at most once a minute), and keep looking while a PR
  // is still open.
  if (shipping && Date.now() - (Date.parse(mine.stampedAt || 0) || 0) >= 60_000) {
    mine.stampedAt = new Date().toISOString();
    spawn(process.execPath, [fileURLToPath(import.meta.url), '--stamp', '--repo', root, '--background', '--rounds', '4'], {
      detached: true, stdio: 'ignore', cwd: root,
    }).unref();
  }
  if (config().autoReap === false || (!/\bgh\s+pr\s+merge\b/.test(cmd) && !/\bworktree\s+add\b/.test(cmd))) { state[root] = mine; writeState(state); return; }
  if (mine.summary && !mine.reported) { // tell the agent what the last background run did
    process.stdout.write(mine.summary + '\n');
    mine.reported = true;
  }
  const last = mine.startedAt ? Date.parse(mine.startedAt) : 0;
  if (Date.now() - last >= THROTTLE_MIN * 60_000) {
    mine.startedAt = new Date().toISOString();
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--apply', '--repo', root, '--background'], {
      detached: true, stdio: 'ignore', cwd: root,
    });
    child.unref();
  }
  state[root] = mine;
  writeState(state);
}

// Dashboard cleanup never strips kept folders, detaches agents or deletes
// branches. Each apply is limited to the exact worktrees shown in its preview.
function dashboard(project, apply) {
  if (!project || project.startsWith('-') || project === '.' || project === '..' ||
      basename(project) !== project || /[\x00-\x1f]/.test(project)) throw new Error('Invalid project');
  const parent = realpathSync(expand(config().worktreesRoot) || join(homedir(), 'worktrees'));
  const folder = join(parent, project);
  if (realpathSync(folder) !== folder || parent === '/' || parent === homedir()) throw new Error('Invalid folder');
  const roots = new Set();
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (!entry.isDirectory() || !existsSync(join(path, '.git'))) continue;
    const root = mainRoot(path);
    if (root && basename(root) === project) roots.add(root);
  }
  if (roots.size !== 1) return { error: 'No unique linked repository found.' };
  const plan = apply ? JSON.parse(readFileSync(0, 'utf8')) : [];
  if (apply && (!Array.isArray(plan) || !plan.length)) throw new Error('Preview required');
  return sweep([...roots][0], { apply, idle: 12, dash: { folder, plan } });
}

// `--stamp`: write the ship state into this repo's docs and nothing else. The
// hook starts it after a PR opens or merges or a branch is pushed. `--rounds N`
// looks again every 2 minutes while some doc still has a PR marked `(open)`,
// so a PR set to merge itself is recorded once it lands.
async function stampMode(root, { background, json, rounds }) {
  const all = [];
  for (let round = 1; round <= Math.max(1, Math.min(rounds, 10)); round++) {
    const ctx = shipContext(root);
    if (!ctx) { if (!background) console.error('rapid ship state: could not refresh origin; nothing written'); break; }
    all.push(...stampDocs(root, ctx));
    const waiting = sessionDocs(root).some((d) => /PR #\d+[^\n]*\(open\)/.test(d.body));
    if (!waiting || round >= rounds) break;
    await new Promise((r) => setTimeout(r, 120_000));
  }
  if (all.length) try { appendFileSync(join(rapidHome(), 'reap.log'), `${new Date().toISOString()} ship state — ${basename(root)}: ${all.map((c) => `${c.slug} ${c.verdict.split(' — ')[0]}`).join(', ')}\n`); } catch {}
  if (background) return;
  if (json) return console.log(JSON.stringify(all, null, 2));
  if (!all.length) return console.log(`rapid ship state — ${basename(root)}: every doc is already up to date`);
  for (const c of all) console.log(`${c.slug}: ${c.verdict}${c.flipped ? ` (${c.flipped} note${c.flipped > 1 ? 's' : ''} marked shipped)` : ''}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (n) => argv.includes(n);
  const value = (n) => { const i = argv.indexOf(n); return i === -1 ? undefined : argv[i + 1]; };
  if (argv[0] === '--dash-project') {
    console.log(JSON.stringify(dashboard(argv[1], argv[2] === '--apply')));
    return;
  }
  if (flag('--hook')) { try { await hook(); } catch {} process.exit(0); }

  const root = mainRoot(resolve(expand(value('--repo') || process.cwd())));
  if (!root) { console.error('rapid cleanup: not inside a git repo'); process.exit(flag('--background') ? 0 : 1); }
  if (flag('--stamp')) return stampMode(root, { background: flag('--background'), json: flag('--json'), rounds: Number(value('--rounds') || 1) });
  const idle = Number(value('--idle-hours') ?? config().autoReapIdleHours ?? 12);
  const only = value('--only') && resolve(expand(value('--only')));
  const res = sweep(root, { apply: flag('--apply'), idle, only, ignoreInUse: flag('--ignore-in-use') });
  const line = summary(res);
  if (flag('--apply')) {
    try { appendFileSync(join(rapidHome(), 'reap.log'), `${new Date().toISOString()} ${line}\n`); } catch {}
    const state = readState();
    const changed = res.reaped.length + res.detached.length + res.stripped.length > 0;
    state[root] = { ...(state[root] || {}), finishedAt: new Date().toISOString(), ...(changed ? { summary: line, reported: !flag('--background') } : {}) };
    writeState(state);
  }
  if (flag('--background')) return;
  if (flag('--json')) { console.log(JSON.stringify(res, null, 2)); return; }
  console.log(line);
  const show = (title, rows, fmt) => { if (rows.length) { console.log(`\n${title}`); for (const r of rows) console.log('  ' + fmt(r)); } };
  show(res.apply ? 'Removed (shipped):' : 'Would remove (shipped):', res.reaped, (r) => `${r.name}  ${gb(r.kb)} GB`);
  show(res.apply ? 'Removed, branch kept:' : 'Would remove, branch kept:', res.detached, (r) => `${r.name}  ${gb(r.kb)} GB  → ${r.branch}`);
  show(res.apply ? 'Build leftovers deleted in:' : 'Would delete build leftovers in:', res.stripped, (r) => `${r.name}  ${gb(r.kb)} GB`);
  show('Kept:', res.kept, (r) => `${r.name} — ${r.why}`);
  if (!res.prStateKnown) console.log('\n(GitHub was not reachable, so merged PRs could not be checked; more was kept than needed.)');
}

main().catch((e) => { if (!process.argv.includes('--hook') && !process.argv.includes('--background')) { console.error(String(e?.stack || e)); process.exit(1); } process.exit(0); });
