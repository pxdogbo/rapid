// Rapid's session format, shared by hooks, pages and the terminal board.
// Keep this reader self-contained and read-only. The board also streams it
// over SSH to read summaries on machines with older versions of Rapid.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function rapidHome() {
  return process.env.RAPID_HOME || join(homedir(), '.rapid');
}
export function expand(p) {
  if (!p) return p;
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p;
}
export function readConfig() {
  try {
    return JSON.parse(readFileSync(join(rapidHome(), 'config.json'), 'utf8'));
  } catch {
    return {};
  }
}
export function sessionsDir() {
  const p = readConfig()?.sessionsRoot;
  return p ? expand(p) : join(rapidHome(), 'sessions');
}

// Settings saved in the personal project rules (~/.rapid/projects/<repo-name>.md)
// as `- <Name>: on` lines: Mechanic (test every change) and Build (every merge
// goes on the phone). Read once per file change.
const rulesSeen = new Map();
function projectRules(project) {
  if (!project || project === 'No project') return '';
  const file = join(rapidHome(), 'projects', project + '.md');
  let mtime = 0;
  try { mtime = statSync(file).mtimeMs; } catch { return ''; }
  const hit = rulesSeen.get(file);
  if (hit && hit.mtime === mtime) return hit.text;
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch {}
  rulesSeen.set(file, { mtime, text });
  return text;
}
export function mechanicOn(project) {
  return /^\s*[-*]\s*Mechanic:\s*on\b/im.test(projectRules(project));
}
// Other sessions this one works with: named in its Driver or Handoff header,
// its Collab room, or its Inbox (`rapid/<slug>`, or a branch `rapid/<slug>-…`,
// which Dash matches by prefix).
function links(self, body) {
  const text = [field(body, 'Driver'), field(body, 'Handoff'), section(body, 'Collab'), section(body, 'Inbox')].join('\n');
  const out = new Set();
  for (const m of text.matchAll(/rapid\/([a-z0-9]+(?:-[a-z0-9]+)+)/g)) {
    if (m[1] !== self && !m[1].startsWith(self + '-')) out.add(m[1]);
  }
  return out.size ? [...out].slice(0, 20) : undefined;
}

// rapid build: the project's `- Build: on|off [· command]` line (older docs say
// `- Phone builds:`), else the default for every project, `"build"` in
// config.json, which is on unless set off. It only does anything for a project
// with a phone app (see hasPhoneApp).
export function buildSetting(project) {
  const m = projectRules(project).match(/^\s*[-*]\s*(?:Build|Phone builds):\s*(on|off)\b(?:\s*·\s*(.+?))?\s*$/im);
  if (m) return { on: m[1].toLowerCase() === 'on', from: 'project', command: m[2] || undefined };
  return { on: readConfig()?.build !== false, from: 'default' };
}

// Does the repo hold an iPhone app (an Xcode project at the top, in ios/, or one
// folder down, or an Expo app)? Cached per repo path for this process.
const appSeen = new Map();
export function hasPhoneApp(repo) {
  if (!repo || repo === 'n/a') return false;
  if (appSeen.has(repo)) return appSeen.get(repo);
  let found = false;
  try {
    const dirs = ['', ...readdirSync(repo, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => d.name)];
    for (const d of dirs) {
      const base = join(repo, d);
      for (const sub of ['', 'ios']) {
        try {
          if (readdirSync(join(base, sub)).some((f) => /\.(xcodeproj|xcworkspace)$/.test(f))) found = true;
        } catch {}
      }
      try {
        if (existsSync(join(base, 'package.json')) &&
            /"expo"\s*:/.test(readFileSync(join(base, 'package.json'), 'utf8'))) found = true;
      } catch {}
      if (found) break;
    }
  } catch {}
  appSeen.set(repo, found);
  return found;
}

// ── Parse a session doc into the rapid-session template's data ─────────────
const STATUS = { ' ': 'queued', '~': 'working', c: 'done', x: 'shipped', '!': 'needs-you', p: 'parked', '-': 'dropped' };
const cap = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const PR = /https:\/\/github\.com\/[^\s)]+\/pull\/(\d+)/g;

function field(body, name) {
  const m = body.match(new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.+?)[ \\t]*$`, 'm'));
  const value = m?.[1].trim();
  return value && value !== 'n/a' ? value : undefined;
}
function section(body, name) {
  const m = body.match(new RegExp(`^## ${name}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return m ? m[1] : '';
}

// Notes this session handed to another one: a detail line `- handed to: rapid/<slug>`
// under the note, when that session exists. They are the other session's to
// finish. Returns the doc without them, and the branches they name (their
// commits may not be on main yet, so those branches must be kept).
export function withoutHanded(slug, body) {
  const lines = body.split('\n');
  const start = lines.findIndex((l) => l.trim() === '## Notes');
  const kept = lines.slice(0, start + 1);
  const branches = new Set();
  let i = start + 1;
  while (start !== -1 && i < lines.length && !lines[i].startsWith('## ')) {
    let end = i + 1;
    if (/^- \[.\]/.test(lines[i])) while (end < lines.length && !/^(- \[.\]|## )/.test(lines[end])) end++;
    const note = lines.slice(i, end);
    const to = note.join('\n').match(/^\s+- handed to:\s*`?rapid\/([\w-]+)/m)?.[1];
    const taken = to && to !== slug && [join(sessionsDir(), `${to}.md`), join(sessionsDir(), 'archive', `${to}.md`)].some(existsSync);
    if (taken) for (const m of note.join('\n').matchAll(/\bbranch:\s*`?(rapid\/[\w./-]+)/g)) branches.add(m[1]);
    else kept.push(...note);
    i = end;
  }
  return { body: start === -1 ? body : [...kept, ...lines.slice(i)].join('\n'), branches };
}
// Has this session had work, and is every note of it finished or handed over?
export function allNotesDone(slug, body) {
  const boxes = [...section(body, 'Notes').matchAll(/^- \[(.)\]/gm)];
  const left = [...section(withoutHanded(slug, body).body, 'Notes').matchAll(/^- \[(.)\]/gm)];
  return boxes.length > 0 && left.every((m) => 'xc-'.includes(m[1]));
}
// Is every note it kept shipped or dropped (none only committed, none handed off)?
export function allNotesShipped(slug, body) {
  const left = [...section(withoutHanded(slug, body).body, 'Notes').matchAll(/^- \[(.)\]/gm)];
  return left.length > 0 && left.every((m) => 'x-'.includes(m[1]));
}

export function parseDoc(slug, body, limit = 500) {
  const notes = [];
  for (const line of section(body, 'Notes').split('\n')) {
    const top = line.match(/^- \[(.)\]\s*(?:\[([^\]]*)\]\s*)?(.*)$/);
    if (top && STATUS[top[1]]) {
      notes.push({ n: notes.length + 1, status: STATUS[top[1]], time: top[2] ? cap(top[2], 40) : undefined, text: cap(top[3].trim() || '(untitled)', 2000), details: [], raw: line });
      continue;
    }
    const sub = line.match(/^\s+- (.*)$/);
    if (sub && notes.length) {
      const n = notes[notes.length - 1];
      n.raw += '\n' + line;
      if (n.details.length < 30) n.details.push(cap(sub[1].trim(), 2000));
    }
  }
  for (const n of notes) {
    const prs = [...new Map([...n.raw.matchAll(PR)].map((m) => [Number(m[1]), m[0]])).entries()].slice(0, 10);
    if (prs.length) n.prs = prs.map(([number, url]) => ({ number, url }));
    if (!n.details.length) delete n.details;
    delete n.raw;
  }
  const pushes = section(body, 'Pushes')
    .split('\n')
    .filter((l) => /^- /.test(l))
    .map((l) => {
      const url = l.match(/https:\/\/github\.com\/[^\s)]+/);
      return { text: cap(l.slice(2).trim(), 500), url: url ? url[0] : undefined };
    })
    .slice(-200);
  const repo = field(body, 'Repo');
  return {
    slug: cap(slug, 80),
    repo: repo ? cap((repo.split('/').filter(Boolean).pop() || repo).replace(/\s*\(.*$/, ''), 200) : undefined,
    branch: field(body, 'Branch') ? cap(field(body, 'Branch'), 200) : undefined,
    surface: field(body, 'Surface') ? cap(field(body, 'Surface'), 300) : undefined,
    started: field(body, 'Started') ? cap(field(body, 'Started'), 40) : undefined,
    autoship: field(body, 'Autoship') ? cap(field(body, 'Autoship'), 120) : undefined,
    ended: /^\*\*Ended:\*\*/m.test(body) || undefined,
    notes: notes.slice(0, limit),
    pushes: pushes.length ? pushes : undefined,
    syncedAt: new Date().toISOString(),
  };
}

// Do not return full docs, inbox messages, arbitrary details, or local paths.
// The page limit does not apply here. A new blocker after note 500 still counts.
export function summary(slug, body, updated, archived = false) {
  body = body.replace(/<!--[\s\S]*?-->/g, '');
  if (!/^## Notes[ \t]*$/m.test(body) ||
      !/^(?:# rapid\/|\*\*Repo:\*\*|\*\*Handoff:\*\*)/m.test(body)) return null;
  const doc = parseDoc(slug, body, Infinity);
  if (doc.ended && !archived) return null;
  const repo = field(body, 'Repo')?.replace(/\s+\(.*/, '');
  const project = repo?.split('/').filter(Boolean).at(-1);
  // A worktree recorded as the repo would otherwise create a project per slug.
  const name = project === slug && repo.includes('/worktrees/') ? repo.split('/').at(-2) : project;
  // Only expose the last component of a recorded checkout, never its path.
  const checkout = field(body, 'Worktree')?.replace(/\s+\(.*/, '').replace(/\/+$/, '');
  const worktree = checkout && /^~?\//.test(checkout) ? cap(checkout.split('/').at(-1), 120) : undefined;
  const room = section(body, 'Collab').match(/^\*\*Room\*\*.*$/m)?.[0];
  const driver = field(body, 'Driver')?.match(/rapid\/([\w-]+)/)?.[1] ||
    room?.match(/(?:driver|lead): rapid\/([\w-]+)/i)?.[1];
  const notes = doc.notes.map(({ n, status, text, details, prs }) => ({
    n, status, text,
    reason: details?.find(line => /^(?:waiting on|parked):/i.test(line)),
    pr: prs?.at(-1)?.number,
  }));
  return {
    slug, updated, archived, worktree, project: name && repo !== 'n/a' ? cap(name, 200) : 'No project',
    surface: doc.surface, started: doc.started, ended: field(body, 'Ended') && cap(field(body, 'Ended'), 64),
    autoship: doc.autoship, driver,
    links: links(slug, body),
    mechanic: name && repo !== 'n/a' ? mechanicOn(name) || undefined : undefined,
    build: name && repo !== 'n/a' && hasPhoneApp(repo.replace(/^~(?=\/)/, homedir())) ? buildSetting(name).on : undefined,
    // `yes` / `no` / `unknown`: the ship-state pass (hooks/reap.mjs --stamp)
    // writes it after every PR, so Dash never has to ask GitHub.
    onMain: field(body, 'Shipped')?.match(/^(yes|no|unknown)\b/)?.[1],
    handoff: /^pending\b/i.test(field(body, 'Handoff') || ''),
    unread: section(body, 'Inbox').match(/^- \[ \]/gm)?.length || 0,
    notes,
  };
}

// SSH and one-shot readers consume the same iterator without yielding.
// Interactive scans can give the terminal time between files.
function* scan(dir, archive, previous, next) {
  if (archive) dir = join(dir, 'archive');
  const rows = [];
  let skipped = 0;
  let files;
  try {
    files = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { rows, skipped, missing: !archive };
    throw error;
  }
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.md')) continue;
    if (next) yield;
    const path = join(dir, file.name);
    try {
      const stat = statSync(path);
      const old = previous?.get(path);
      const same = old && old.ino === stat.ino && old.size === stat.size &&
        old.mtimeMs === stat.mtimeMs && old.ctimeMs === stat.ctimeMs;
      const row = same ? old.row : summary(file.name.slice(0, -3), readFileSync(path, 'utf8'), stat.mtimeMs, archive);
      if (next) next.set(path, same ? old : {
        ino:stat.ino, size:stat.size, mtimeMs:stat.mtimeMs, ctimeMs:stat.ctimeMs, row,
      });
      if (row) rows.push(row);
    } catch (error) {
      // A file can move into the archive during a refresh.
      if (error.code !== 'ENOENT') skipped++;
    }
  }
  return { rows, skipped };
}

export function snapshot(dir = sessionsDir(), archive = false) {
  return scan(dir, archive).next().value;
}

// One cache per local source. Swap only after a complete scan, dropping
// removed files and keeping the previous good result during a refresh.
export function localReader(archive = false) {
  let previous, rows;
  return async (signal, dir = sessionsDir()) => {
    const next = new Map();
    const files = scan(dir, archive, previous, next);
    let slice = performance.now();
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = files.next();
      if (done) {
        previous = next;
        if (rows?.length === value.rows.length && rows.every((r,i) => r === value.rows[i])) value.rows = rows;
        rows = value.rows;
        return value;
      }
      if (performance.now() - slice >= 3) {
        await new Promise(resolve => setImmediate(resolve));
        slice = performance.now();
      }
    }
  };
}

// Used only on explicit document open. Never follow a session symlink,
// read a device or accept a path in place of a single session name.
export async function readSessionDocument(slug, archive = false, dir = sessionsDir()) {
  if (typeof slug !== 'string' || !slug || /[\\/\p{Cc}]/u.test(slug)) throw new Error('Invalid session');
  const { open, lstat } = await import('node:fs/promises');
  const { constants } = await import('node:fs');
  if (archive) {
    dir = join(dir, 'archive');
    if (!(await lstat(dir)).isDirectory()) throw new Error('Invalid archive');
  }
  const file = await open(join(dir, slug + '.md'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 2 * 1024 ** 2) throw new Error('Unsupported document');
    const body = await file.readFile('utf8');
    if (!/^## Notes[ \t]*\r?$/m.test(body)) throw new Error('Missing notes');
    return body;
  } finally { await file.close(); }
}

// ── Tickets: per-project "later" lists in ~/.rapid/tickets/<project>.md ─────
// Read-only here (the board streams this file over SSH); tickets.mjs writes.
// - [ ] T3 P1 Text _(added 2026-12-18 · rapid/slug)_ → rapid/other (working)
const TICKET_STATUS = { ' ': 'open', '~': 'working', x: 'done', '-': 'dropped' };
export function ticketsDir() {
  return join(rapidHome(), 'tickets');
}
export function parseTicket(line) {
  const m = line.match(/^- \[([ ~x-])\] T(\d+)(?: P([123]))?\s+(.*)$/);
  if (!m) return null;
  let rest = m[4];
  let link;
  const arrow = rest.indexOf(' → ');
  if (arrow >= 0) { link = rest.slice(arrow + 3).trim(); rest = rest.slice(0, arrow); }
  const meta = rest.match(/\s*_\(added ([^)·]+?)(?: · ([^)]+))?\)_\s*$/);
  if (meta) rest = rest.slice(0, meta.index);
  return {
    id: 'T' + m[2], n: Number(m[2]), status: TICKET_STATUS[m[1]], priority: Number(m[3] || 2),
    text: cap(rest.trim() || '(untitled)', 2000), added: meta?.[1].trim(), from: meta?.[2]?.trim(), link,
  };
}
export function ticketSnapshot(dir = ticketsDir()) {
  const projects = [];
  let names = [];
  try { names = readdirSync(dir).filter((f) => f.endsWith('.md')).sort(); } catch { return { projects }; }
  for (const name of names) {
    try {
      const body = readFileSync(join(dir, name), 'utf8');
      const tickets = body.split('\n').map(parseTicket).filter(Boolean);
      projects.push({ project: name.slice(0, -3), tickets });
    } catch {}
  }
  return { projects };
}
