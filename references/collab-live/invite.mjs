// Two seats, two independent credentials. Only the invite fragment carries
// the message secret. The relay gets a separate, one-use redemption ticket.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { realpathSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { myPane, mux } from './mux.mjs';
import { rapidHome } from '../sessions.mjs';

const origin = 'https://rapid-skill.vercel.app';
const self = fileURLToPath(import.meta.url);
const relay = fileURLToPath(new URL('./relay.mjs', import.meta.url));
const root = () => join(rapidHome(), 'invites');
const random = () => randomBytes(32).toString('base64url');
const roleOfPeer = role => role === 'host' ? 'guest' : 'host';
const derive = (r, use) => createHmac('sha256', Buffer.from(r.secret, 'base64url'))
  .update('rapid-invite-v1/' + r.id + '/' + use).digest();

export function parseLink(link) {
  const match = /^https:\/\/rapid-skill\.vercel\.app\/join\/#([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(link);
  if (!match) throw new Error('Use the complete Rapid invite link, including the part after #.');
  return { id: match[1], secret: match[2] };
}
function encrypt(room, text) {
  if (!text.trim() || Buffer.byteLength(text) > 4000) throw new Error('Use 1–4000 bytes per message.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(room, room.role), iv);
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
function decrypt(room, data) {
  const bytes = Buffer.from(data, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', derive(room, roleOfPeer(room.role)), bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
async function request(room, op, arg = '') {
  let res;
  try {
    res = await fetch(origin + '/api/invite', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: room.id, token: room.token, op, arg }),
    });
  } catch { throw new Error('Relay unreachable. Check your connection.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 410 && op !== 'join') return { state: 'closed' };
  if (!res.ok || !data.state) throw new Error(data.error || 'Relay unavailable.');
  return data;
}

function folder(key) {
  if (!/^[a-f0-9]{8}$/.test(key)) throw new Error('Expected the eight-character room ID.');
  return join(root(), key);
}
const read = (key, name) => JSON.parse(readFileSync(join(folder(key), name), 'utf8'));
function save(key, name, data) {
  const tmp = join(folder(key), name + '.' + randomBytes(6).toString('hex'));
  writeFileSync(tmp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, join(folder(key), name));
}
function credentials(key) {
  try { return read(key,'key'); } catch { throw new Error('Room not found. Run rapid invite status.'); }
}
function record(key, result) {
  if (result.state === 'closed') {
    rmSync(folder(key), { recursive: true, force: true });
    return;
  }
  const { state, code, expires, total } = result;
  save(key, 'status', { state, code, expires, total, checked: Date.now() });
}
function summary(key) {
  const { role, session } = read(key, 'info');
  const { state, expires, total, checked, code } = read(key,'status');
  return { key, role, session, state, code, expires, unread: Math.max(0, total - read(key,'cursor')),
    stale: Date.now() - checked > 30000 };
}
// Dash reads only metadata. Never include a credential, link or message body in snapshots.
export function rooms() {
  let keys;
  try { keys = readdirSync(root()); } catch { return []; }
  return keys.flatMap(key => {
    try {
      const row = summary(key);
      return row.expires * 1000 > Date.now() ? [row] : [];
    } catch { return []; }
  });
}
// Chat without a Rapid worktree: pin the current agent pane, never infer a
// target from a different project's registry or from a remote message.
function here() {
  const pane = myPane();
  if (!/^(?:%[0-9]+|block:[0-9a-f-]{36})$/.test(pane)) return null;
  try {
    const stamp = mux(['display-message','-p','-t',pane,
      '#{pid}\t#{pane_pid}\t#{pane_current_command}\t#{pane_current_path}']).trim();
    const [server, pid, cmd, path] = stamp.split('\t');
    if (!server || !pid || !path || !/^(?:codex|opencode|claude|node|bun|claude-code)(?:[-_].*)?$/i.test(cmd)) return null;
    return { pane, stamp };
  } catch { return null; }
}

export async function openRoom(link, session = '', watch = true, target = null) {
  if (session && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(session)) throw new Error('Invalid session name.');
  const role = link == null ? 'host' : 'guest';
  const base = role === 'host' ? { id: randomBytes(16).toString('hex'), secret: random() } : parseLink(link);
  const room = { ...base, role, session, target, token: random() };
  const key = room.id.slice(0,8);
  mkdirSync(root(), { recursive: true, mode: 0o700 });
  if (existsSync(folder(key))) throw new Error('Room already on this device. Run rapid invite status.');
  mkdirSync(folder(key), { mode: 0o700 });
  try {
    save(key,'key',room);
    save(key,'info',{ role, session });
    save(key,'cursor',0);
    const result = await request(room, role === 'host' ? 'create' : 'join', derive(room,'ticket').toString('base64url'));
    record(key,result);
    if (watch) {
      const child = spawn(process.execPath,[self,'watch',key], { detached: true, stdio: 'ignore', cwd: rapidHome() });
      child.unref();
    }
    return { ...summary(key), ...(role === 'host' ? { link: origin + '/join/#' + room.id + '.' + room.secret } : {}) };
  } catch (e) {
    rmSync(folder(key), { recursive: true, force: true });
    throw e;
  }
}

export async function act(key, op, value = '') {
  const room = credentials(key);
  if (op === 'approve' && (room.role !== 'host' || !/^[a-f0-9]{8}$/.test(value)))
    throw new Error('The host must approve the matching eight-character code.');
  const arg = op === 'send' ? encrypt(room,value) : op === 'read' ? String(read(key,'cursor')) : value;
  const result = await request(room,op,arg);
  record(key,result);
  if (result.state === 'closed') {
    if (op === 'send' || op === 'approve') throw new Error('Room closed or expired.');
    return { key, state: 'closed' };
  }
  if (op === 'read') {
    const messages = (result.messages || []).map(data => decrypt(room,data));
    save(key,'cursor',result.total);
    return { ...summary(key), messages };
  }
  return summary(key);
}

// Notify only with a fixed local signal. Peer text is read as data through the
// CLI and is never typed into a shell, a composer, or a permission dialog.
async function watchRoom(key) {
  const target = credentials(key).target;
  const deadline = Date.now() + 72 * 60000;
  let notified = '', failures = 0;
  while (existsSync(folder(key))) {
    await sleep(Math.min(30000, 4000 * (1 + failures)));
    if (!existsSync(folder(key))) return;
    if (Date.now() > deadline) {
      rmSync(folder(key), { recursive: true, force: true });
      return;
    }
    try {
      const row = await act(key,'status');
      failures = 0;
      if (row.state === 'closed') return;
      if ((!row.session && !target) || row.state === 'waiting' || (row.role === 'guest' && row.state === 'pending')) continue;
      const event = row.state === 'pending' ? 'request' : row.unread ? 'message' : 'connected';
      const identity = event === 'message' ? 'message-' + read(key,'status').total : event;
      if (identity === notified || (event === 'connected' && notified.startsWith('message-'))) continue;
      try {
        if (target && here()?.stamp !== target.stamp) continue;
        execFileSync(process.execPath, [relay,'invite-notify',row.session || '-',key,event,target?.pane || ''], { stdio:'ignore',timeout:12000 });
        notified = identity;
      } catch { /* Retry only when the registered agent has an empty prompt. */ }
    } catch {
      failures++;
      if (!existsSync(folder(key))) return;
      // Do not retain local keys indefinitely if the service goes offline.
      if (Date.now() > (read(key,'status').expires + 60) * 1000) {
        rmSync(folder(key), { recursive:true, force:true });
        return;
      }
    }
  }
}

async function cli(args) {
  const auto = (args[0] === '--here' || (args[0] === 'join' && args[2] === '--here'));
  if (auto) args.splice(args.indexOf('--here'),1);
  const opt = args.indexOf('--session');
  let session = '';
  if (opt !== -1 && (opt === 0 || args[0] === 'join' || args[0] === 'create')) {
    if (!args[opt+1]) throw new Error('Missing session name.');
    session = args.splice(opt,2)[1];
  }
  const [op = 'create', key, ...rest] = args;
  if (op === 'watch') return watchRoom(key);
  if (op === 'create' || op === 'join') {
    if (op === 'join' && !key) throw new Error('Use rapid join followed by the full link.');
    if (rest.length || (op === 'create' && key)) throw new Error('Use rapid invite, or rapid join LINK.');
    const target = auto ? here() : null;
    const row = await openRoom(op === 'join' ? key : null, session, true, target);
    console.log(row.link ? row.link + '\nRoom ' + row.key + ' · one guest · expires in 10 minutes' :
      'Room ' + row.key + ' · awaiting host approval · compare code ' + row.code);
    if (!session && !target) console.log('Use rapid invite status or rapid invite wait ' + row.key + ' for updates.');
    return;
  }
  if (op === 'status' && !key) {
    const all = await Promise.all(rooms().map(r => act(r.key,'status').catch(() => ({ ...r, stale:true }))));
    return console.log(JSON.stringify(all));
  }
  if (!['approve','leave','status','send','read','wait'].includes(op) || !key)
    throw new Error('Use rapid invite [status | approve ROOM CODE | send ROOM TEXT | read ROOM | wait ROOM | leave ROOM].');
  if (op === 'wait') {
    const until = Date.now()+55000;
    const initial = read(key,'status').state;
    let row;
    do {
      row = await act(key,'status');
      if (row.state === 'closed' || row.unread || row.state === 'pending' && row.role === 'host' ||
          row.state !== initial) break;
      await sleep(4000);
    } while (Date.now() < until);
    return console.log(JSON.stringify(row));
  }
  let value = rest.join(' ');
  if (op === 'send' && value === '--stdin') value = readFileSync(0,'utf8');
  console.log(JSON.stringify(await act(key,op,value)).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' '));
}

// Node resolves the module URL through symlinked skill directories, but
// argv[1] keeps the launcher path. Compare the two physical files.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === self) {
  cli(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
