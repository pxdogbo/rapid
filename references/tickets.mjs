#!/usr/bin/env node
// Rapid tickets: a per-project list of changes for later, kept in
// ~/.rapid/tickets/<project>.md. Every agent, whatever its harness, uses this
// script so the file format never drifts. See references/tickets.md.
//
//   add [--project P] [--priority 1|2|3] [--from SLUG] <text>
//   list [--project P | --all-projects] [--top N] [--closed] [--json]
//   take T3 --slug SLUG       mark in progress in that session; prints the text
//   done T3 [--pr "PR #12 <url>"] | drop T3 | reopen T3
//   priority T3 1 | edit T3 <text>
//   sync [--project P | --all-projects]   close or reopen tickets from session docs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTicket, sessionsDir, ticketsDir } from './sessions.mjs';

const MARK = { open: ' ', working: '~', done: 'x', dropped: '-' };
const today = () => new Date().toLocaleDateString('en-CA');

export function fileFor(project) {
  return join(ticketsDir(), project + '.md');
}

function knownProjects() {
  const names = new Set();
  try { for (const f of readdirSync(ticketsDir())) if (f.endsWith('.md')) names.add(f.slice(0, -3)); } catch {}
  for (const { repo } of sessionDocs()) if (repo) names.add(repo);
  return [...names];
}

// The project is the main repo's folder name, the same name rapid uses for
// worktree folders and ~/.rapid/projects/<name>.md. A worktree resolves to
// the repo it was made from.
export function projectFor(cwd = process.cwd()) {
  try {
    const common = execFileSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return basename(dirname(common));
  } catch { return null; }
}

export function resolveProject(name, cwd) {
  if (!name) return projectFor(cwd);
  const hit = knownProjects().find((p) => p.toLowerCase() === name.toLowerCase());
  return hit || name;
}

function read(project) {
  const file = fileFor(project);
  const body = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const lines = body ? body.split('\n') : [
    `# ${project} — tickets`, '',
    '<!-- Changes to make later. Managed by rapid: say "ticket <what you want>" in any chat in this project. P1 high, P2 normal, P3 low. Closed tickets stay for the record. -->', '',
  ];
  return { file, lines, tickets: lines.map((l, i) => { const t = parseTicket(l); return t && { ...t, line: i }; }).filter(Boolean) };
}

function format(t) {
  const meta = ` _(added ${t.added || today()}${t.from ? ' · ' + t.from : ''})_`;
  return `- [${MARK[t.status]}] ${t.id} P${t.priority} ${t.text}${meta}${t.link ? ' → ' + t.link : ''}`;
}

function write(state) {
  mkdirSync(dirname(state.file), { recursive: true });
  const tmp = state.file + '.tmp-' + process.pid;
  writeFileSync(tmp, state.lines.join('\n').replace(/\n*$/, '\n'));
  renameSync(tmp, state.file);
}

function update(state, t) {
  state.lines[t.line] = format(t);
}

export function addTicket(project, text, { priority = 2, from } = {}) {
  const state = read(project);
  const n = state.tickets.reduce((max, t) => Math.max(max, t.n), 0) + 1;
  const t = { id: 'T' + n, n, status: 'open', priority, text: text.replace(/\s+/g, ' ').trim(), added: today(), from };
  const open = state.lines.map((l, i) => (parseTicket(l) ? i : -1)).filter((i) => i >= 0);
  // New tickets go after the last ticket line, so the list reads oldest first.
  const at = open.length ? open.at(-1) + 1 : state.lines.length;
  state.lines.splice(at, 0, format(t));
  write(state);
  return t;
}

function find(state, id) {
  const want = String(id).toUpperCase().replace(/^#/, '').replace(/^(\d)/, 'T$1');
  const t = state.tickets.find((x) => x.id === want);
  if (!t) throw new Error(`No ticket ${want} in ${basename(state.file, '.md')}.`);
  return t;
}

export function change(project, id, fn) {
  const state = read(project);
  const t = find(state, id);
  fn(t);
  update(state, t);
  write(state);
  return t;
}

// ── Session docs → ticket state ───────────────────────────────────────────
function sessionDocs() {
  const out = [];
  for (const dir of [sessionsDir(), join(sessionsDir(), 'archive')]) {
    let names = [];
    try { names = readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { continue; }
    for (const f of names) {
      try {
        const body = readFileSync(join(dir, f), 'utf8');
        const repo = body.match(/^\*\*Repo:\*\*\s*(\S.*?)\s*$/m)?.[1];
        out.push({ slug: f.slice(0, -3), repo: repo && repo !== 'n/a' ? basename(repo) : null, body });
      } catch {}
    }
  }
  return out;
}

// A note carries "  - ticket: T3" when it came from a ticket. When that note
// ships the ticket closes with the note's PR; dropped puts it back on the list.
export function syncTickets(project) {
  const state = read(project);
  if (!state.tickets.length) return [];
  const seen = new Map();
  for (const doc of sessionDocs()) {
    if (doc.repo !== project) continue;
    const notes = doc.body.split(/^(?=- \[.\])/m).slice(1);
    for (const note of notes) {
      const box = note[3];
      for (const m of note.matchAll(/^\s+- ticket:\s*(T\d+)/gim)) {
        const id = m[1].toUpperCase();
        const pr = note.match(/→ (PR #\d+ https:\/\/\S+)/)?.[1];
        const s = box === 'x' ? { status: 'done', link: pr || `rapid/${doc.slug} (shipped)` } :
          box === '-' ? { status: 'open', slug: doc.slug } : { status: 'working', link: `rapid/${doc.slug}` };
        const prev = seen.get(id);
        const rank = { done: 3, working: 2, open: 1 };
        if (!prev || rank[s.status] > rank[prev.status]) seen.set(id, s);
      }
    }
  }
  const changed = [];
  for (const t of state.tickets) {
    const s = seen.get(t.id);
    if (!s || t.status === 'dropped' || t.status === 'done') continue;
    if (s.status === 'open') {
      if (t.status !== 'working' || !t.link?.includes(`rapid/${s.slug}`)) continue;
      t.status = 'open'; t.link = undefined;
    } else if (t.status === s.status && t.link === s.link) continue;
    else { t.status = s.status; t.link = s.status === 'done' ? `${s.link} (shipped ${today()})` : s.link; }
    update(state, t);
    changed.push(t);
  }
  if (changed.length) write(state);
  return changed;
}

export function listTickets(project) {
  const { tickets } = read(project);
  const byPriority = (a, b) => a.priority - b.priority || a.n - b.n;
  return {
    project,
    open: tickets.filter((t) => t.status === 'open').sort(byPriority),
    working: tickets.filter((t) => t.status === 'working').sort(byPriority),
    closed: tickets.filter((t) => t.status === 'done' || t.status === 'dropped'),
  };
}

// ── CLI ───────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--closed' || a === '--all-projects') opts[a.slice(2)] = true;
    else if (['--project', '--priority', '--from', '--slug', '--pr', '--top', '--cwd'].includes(a)) opts[a.slice(2)] = argv[++i];
    else opts._.push(a);
  }
  return opts;
}

const line = (t) => `  ${t.id.padEnd(4)} P${t.priority}  ${t.text}${t.link ? '  → ' + t.link : ''}`;

function render(l, { top, closed }) {
  const out = [];
  const open = top ? l.open.slice(0, top) : l.open;
  out.push(`${l.project} tickets — ${l.open.length} open${l.working.length ? `, ${l.working.length} in progress` : ''}`);
  if (top && l.open.length) out.push(`Top ${open.length} by priority:`);
  out.push(...open.map(line));
  if (!l.open.length) out.push('  (no open tickets)');
  if (l.working.length && !top) out.push('In progress:', ...l.working.map(line));
  if (closed && l.closed.length) out.push('Closed:', ...l.closed.map(line));
  return out.join('\n');
}

function main() {
  const [cmd = 'list', ...rest] = process.argv.slice(2);
  const o = parseArgs(rest);
  const all = o['all-projects'];
  const project = all ? null : resolveProject(o.project, o.cwd);
  if (!all && !project) throw new Error('Not in a git repo. Name the project with --project <name>.');
  const pri = (v) => {
    const n = Number(String(v).replace(/^p/i, ''));
    if (![1, 2, 3].includes(n)) throw new Error('Priority is 1 (high), 2 (normal) or 3 (low).');
    return n;
  };
  switch (cmd) {
    case 'add': {
      const text = o._.join(' ').trim();
      if (!text) throw new Error('Say what the ticket is: add <text>.');
      const t = addTicket(project, text, { priority: o.priority ? pri(o.priority) : 2, from: o.from && 'rapid/' + o.from.replace(/^rapid\//, '') });
      const count = listTickets(project).open.length;
      console.log(`${t.id} added to ${project} tickets (P${t.priority}, ${count} open): ${t.text}`);
      break;
    }
    case 'list': {
      const projects = all ? knownProjects().sort() : [project];
      const lists = projects.map((p) => { syncTickets(p); return listTickets(p); })
        .filter((l) => !all || l.open.length || l.working.length);
      if (o.json) { console.log(JSON.stringify(all ? lists : lists[0], null, 2)); break; }
      console.log(lists.length ? lists.map((l) => render(l, { top: Number(o.top) || 0, closed: o.closed })).join('\n\n') : 'No open tickets in any project.');
      break;
    }
    case 'take': {
      if (!o.slug) throw new Error('take <T#> --slug <session slug>');
      const slug = 'rapid/' + o.slug.replace(/^rapid\//, '');
      const t = change(project, o._[0], (t) => {
        if (t.status === 'done') throw new Error(`${t.id} is already done (${t.link}). Reopen it first.`);
        t.status = 'working'; t.link = slug;
      });
      console.log(`${t.id} P${t.priority} in progress in ${slug}: ${t.text}\nAdd it as a note with the detail line "  - ticket: ${t.id}" so it closes when the note ships.`);
      break;
    }
    case 'done': case 'drop': case 'reopen': {
      const t = change(project, o._[0], (t) => {
        t.status = { done: 'done', drop: 'dropped', reopen: 'open' }[cmd];
        t.link = cmd === 'done' ? (o.pr ? `${o.pr} (shipped ${today()})` : `closed ${today()}`) :
          cmd === 'drop' ? `dropped ${today()}` : undefined;
      });
      console.log(`${t.id} ${{ done: 'closed', drop: 'dropped', reopen: 'reopened' }[cmd]}: ${t.text}`);
      break;
    }
    case 'priority': {
      const p = pri(o._[1]);
      const t = change(project, o._[0], (t) => { t.priority = p; });
      console.log(`${t.id} is now P${p}: ${t.text}`);
      break;
    }
    case 'edit': {
      const text = o._.slice(1).join(' ').trim();
      if (!text) throw new Error('edit <T#> <new text>');
      const t = change(project, o._[0], (t) => { t.text = text.replace(/\s+/g, ' '); });
      console.log(`${t.id} updated: ${t.text}`);
      break;
    }
    case 'sync': {
      const projects = all ? knownProjects() : [project];
      const changed = projects.flatMap((p) => syncTickets(p).map((t) => `${p} ${t.id} → ${t.status}${t.link ? ' ' + t.link : ''}`));
      console.log(changed.length ? changed.join('\n') : 'Tickets already match the session docs.');
      break;
    }
    default: throw new Error('Commands: add, list, take, done, drop, reopen, priority, edit, sync.');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try { main(); } catch (e) { console.error('rapid tickets: ' + e.message); process.exitCode = 1; }
}
