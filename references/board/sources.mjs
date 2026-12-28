// One local reader and only the SSH aliases the owner picked. No discovery,
// listening socket, page upload, or cross-session writes.
import { backgroundLimit } from './themes.mjs';
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { rapidHome, sessionsDir, localReader, readSessionDocument, ticketSnapshot } from '../sessions.mjs';

export function sources(config, { local, hosts }) {
  const name = config.boardName || 'local';
  const aliases = local ? [] : hosts.length ? hosts : config.boardHosts ?? [];
  if (!Array.isArray(aliases) || [name, ...aliases].some(s =>
    typeof s !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(s))) {
    throw new Error('Use a short boardName and a boardHosts array of SSH names.');
  }
  if (aliases.includes(name)) throw new Error('Give this machine a different boardName from its SSH peers.');
  return [name, ...new Set(aliases)].map((name, i) => ({ name, local: !i, rows: [] }));
}

// Send a fixed program on stdin. The remote shell sees no interpolated paths,
// search terms or session text. Homebrew is often missing from SSH's PATH.
const reader = readFileSync(new URL('../sessions.mjs', import.meta.url), 'utf8');
function sshArgs(host) {
  return ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no',
    '-o', 'ClearAllForwardings=yes', host,
    'export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"; exec node --input-type=module -'];
}
// SSH receives a fixed reader with a JSON string literal, never a shell argument.
export function openDocument(machine, row, signal) {
  if (!machine || machine.name !== row.host) throw new Error('Unknown machine');
  if (machine.local) return readSessionDocument(row.slug, row.archived);
  return remote(machine.name, signal, row.archived, row.slug);
}

function remote(host, signal, archive, slug) {
  const args = sshArgs(host);
  return new Promise((resolve, reject) => {
    const child = execFile('ssh', args, { timeout: 10000, maxBuffer: 16 * 1024 ** 2, signal },
      (error, stdout, stderr) => {
        if (error) {
          const reason = error.killed ? 'Timed out' :
            /permission denied/i.test(stderr) ? 'Access denied' :
            /host key/i.test(stderr) ? 'Check SSH host key' :
            error.code === 127 ? 'Node missing' :
            error.code === 255 ? 'Unreachable' : 'Read failed';
          return reject(new Error(reason));
        }
        try {
          const data = JSON.parse(stdout.trim().split('\n').at(-1));
          if (slug !== undefined) {
            if (typeof data !== 'string' || data.length > 2 * 1024 ** 2) throw new Error('Invalid document');
            return resolve(data);
          }
          if (!Array.isArray(data.rows) || data.rows.some(row =>
            typeof row.slug !== 'string' || typeof row.project !== 'string' ||
            !Array.isArray(row.notes) || row.notes.some(note => typeof note.status !== 'string'))) {
            throw new Error('Bad summary');
          }
          if (data.tickets !== undefined && (!Array.isArray(data.tickets.projects) || data.tickets.projects.some(p =>
            typeof p.project !== 'string' || !Array.isArray(p.tickets) ||
            p.tickets.some(t => typeof t.id !== 'string' || typeof t.text !== 'string' || typeof t.status !== 'string')))) {
            throw new Error('Bad tickets');
          }
          resolve(data);
        } catch { reject(new Error('Invalid response')); }
      });
    // SSH can close before accepting stdin. The callback reports the cause.
    child.stdin.on('error', () => {});
    // Older machines read with this same streamed file, so tickets need no install there.
    const expression = slug === undefined ? (archive ? 'snapshot(undefined, true)' :
      'Object.assign(snapshot(undefined, false), { tickets: ticketSnapshot() })') :
      'await readSessionDocument(' + JSON.stringify(slug) + ', ' + Boolean(archive) + ')';
    child.stdin.end(reader + '\nprocess.stdout.write(JSON.stringify(' + expression + '));\n');
  });
}

// Keep the last good rows in memory when a laptop goes to sleep. Report
// freshness separately, so a failed scan never looks like a clear queue.
const readers = new WeakMap();
export async function refresh(source, signal) {
  if (source.busy) return;
  source.busy = true;
  try {
    if (source.local && !readers.has(source)) readers.set(source, localReader(source.archive));
    const data = source.local ? await readers.get(source)(signal) : await remote(source.name, signal, source.archive);
    if (data.missing) throw new Error('No sessions folder');
    source.rows = data.rows;
    source.skipped = data.skipped;
    if (!source.archive) {
      const tickets = source.local ? ticketSnapshot() : data.tickets;
      // Keep the same object when nothing changed, so the board skips a re-render.
      if (JSON.stringify(tickets) !== JSON.stringify(source.tickets)) source.tickets = tickets;
    }
    source.updated = Date.now();
    source.error = null;
  } catch (error) {
    source.error = source.local && error.code ? 'Read failed' : error.message;
  } finally { source.busy = false; }
}

// These are display preferences on the viewing computer only.
const preferenceFile = name => join(rapidHome(), 'board-' + name + '.json');
function readPreference(name) {
  try {
    const marks = JSON.parse(readFileSync(preferenceFile(name), 'utf8'));
    if (!Array.isArray(marks)) throw new Error('Invalid preferences');
    return marks;
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
export function readMarks(name) {
  return new Set(readPreference(name));
}

export function toggleMark(name, id) {
  const marks = readMarks(name);
  if (!marks.delete(id)) marks.add(id);
  writePreference(name, [...marks]);
  return marks;
}

export function readPriorities() {
  const values = readPreference('priorities');
  return new Map(values.filter(pair => Array.isArray(pair) && typeof pair[0] === 'string' &&
    [1, 2, 3].includes(pair[1])));
}

export function cyclePriority(id) {
  const priorities = readPriorities();
  const next = ((priorities.get(id) || 0) + 1) % 4;
  if (next) priorities.set(id, next);
  else priorities.delete(id);
  writePreference('priorities', [...priorities]);
  return priorities;
}

function writePreference(name, values) {
  const file = preferenceFile(name);
  mkdirSync(rapidHome(), { recursive: true });
  const tmp = file + '.' + process.pid;
  writeFileSync(tmp, JSON.stringify(values) + '\n', { mode: 0o600 });
  renameSync(tmp, file);
}

// Keep inventory independent of slow disk usage scans and tab navigation.
const inventoryReader = readFileSync(new URL('./worktrees.mjs', import.meta.url), 'utf8') +
  '\n' + reader + '\n' +
  readFileSync(new URL('./packages.mjs', import.meta.url), 'utf8');
export function scanWorktrees(source, signal, includePackages = true) {
  return new Promise(resolve => {
    const child = execFile(source.local ? process.execPath : 'ssh',
      source.local ? ['--input-type=module','-'] : sshArgs(source.name),
      {timeout:15000, signal}, (error,stdout) => {
        try {
          if (error) throw error;
          const {projects,counts,packages} = JSON.parse(stdout.trim().split('\n').at(-1));
          if (!Array.isArray(projects) || !projects.every(name => typeof name === 'string') ||
              !Array.isArray(counts) || !counts.every(pair => Array.isArray(pair) &&
                typeof pair[0] === 'string' && Number.isSafeInteger(pair[1]) && pair[1] >= 0)) throw new Error();
          if (includePackages && (!Array.isArray(packages) || !packages.every(pair => Array.isArray(pair) &&
              typeof pair[0] === 'string' && Number.isSafeInteger(pair[1]) && pair[1] > 0 && pair[1] <= 8640000000000000))) throw new Error();
          // Retain the tab cache when a periodic scan finds no changes.
          const previous = source.inventory;
          const changed = includePackages && (!previous?.packages || previous.packages.size !== packages.length ||
            packages.some(([name,time]) => previous.packages.get(name) !== time));
          if (changed || !previous || previous.projects.length !== projects.length ||
              projects.some((name,i) => previous.projects[i] !== name) ||
              previous.counts.size !== counts.length ||
              counts.some(([name,n]) => previous.counts.get(name) !== n)) {
            source.inventory = {projects, counts:new Map(counts),
              packages:includePackages ? new Map(packages) : previous?.packages};
          }
          source.inventoryError = false;
        } catch { source.inventoryError = true; }
        resolve();
      });
    child.stdin.on('error', () => {});
    const lookup = includePackages ? 'packageTime' : 'undefined';
    child.stdin.end(inventoryReader +
      "\nconsole.log(JSON.stringify(inventory(sessionsDir(), expand(readConfig().worktreesRoot || '~/worktrees'), undefined, " + lookup + ")));");
  });
}

// Disk scans are slower than note reads. Give them a separate process and
// cadence so a large node_modules never stalls a frame or SSH snapshot.
const diskReader = readFileSync(new URL('./disk.mjs', import.meta.url), 'utf8');
export function scanDisk(source, signal) {
  return new Promise(resolve => {
    const child = execFile(source.local ? process.execPath : 'ssh',
      source.local ? ['--input-type=module', '-'] : sshArgs(source.name),
      { timeout: 100000, signal }, (error, stdout) => {
        try {
          if (error) throw error;
          const data = JSON.parse(stdout.trim().split('\n').at(-1));
          const size = n => Number.isSafeInteger(n) && n >= 0;
          if (!size(data.kb) || !Array.isArray(data.projects) ||
              data.projects.some(p => typeof p.name !== 'string' || !size(p.kb))) throw new Error();
          source.disk = data;
          source.diskError = false;
        } catch { source.diskError = true; }
        resolve();
      });
    child.stdin.on('error', () => {});
    child.stdin.end(diskReader + '\nconsole.log(JSON.stringify(measure()));\n');
  });
}

// Never use a peer-supplied path for a local cleanup. The sweeper resolves
// the configured root itself and validates the preview again before removal.
export function cleanup(project, plan, signal) {
  return new Promise((resolve, reject) => {
    const args = [fileURLToPath(new URL('../hooks/reap.mjs', import.meta.url)), '--dash-project', project];
    if (plan) args.push('--apply');
    const child = execFile(process.execPath, args, { timeout: 240000, signal,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } },
    (error, stdout) => {
      if (error) return reject(error);
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(plan || []));
  });
}

// No automatic writes or retries. The remote action is sent only after
// confirmation of the exact host, slug, source folder and revision.
export async function moveSession(machine, row) {
  if (!machine || machine.name !== row.host || row.stale) throw new Error('Refresh the machine first.');
  const target = { slug:row.slug, archived:!!row.archived, updated:row.updated };
  const path = new URL('./manage.mjs', import.meta.url);
  if (machine.local) {
    const { moveDocument } = await import(path);
    moveDocument(sessionsDir(),target);
    return;
  }
  const program = reader + '\n' + readFileSync(path,'utf8') +
    '\ntry { moveDocument(sessionsDir(), ' + JSON.stringify(target) +
    '); console.log("moved"); } catch (e) { console.log(e.code === "EEXIST" ? "exists" : "changed"); }\n';
  await new Promise((resolve,reject) => {
    const child = execFile('ssh', sshArgs(machine.name), {timeout:10000}, (error,stdout) => {
      const result = stdout.trim().split('\n').at(-1);
      if (error || result !== 'moved') return reject(new Error(result === 'exists' ?
        'Destination exists. Nothing overwritten.' : 'Move unconfirmed. Refresh and check both views.'));
      resolve();
    });
    child.stdin.on('error', () => {});
    child.stdin.end(program);
  });
}

// A stable ID survives palette reordering. Like pins, this is local to the viewer.
export function readTheme() {
  let id, level;
  try { [id, level] = readPreference('theme'); } catch { /* use the defaults */ }
  return { id, background: Number.isInteger(level) && Math.abs(level) <= backgroundLimit ? level : 0 };
}
export function saveTheme(id, background = 0) {
  writePreference('theme', background ? [id, background] : [id]);
}
