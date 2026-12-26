// Two seats, two independent credentials. Only the invite fragment carries
// the message secret. The relay gets a separate, one-use redemption ticket.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { realpathSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { showBar, runBar } from './call-bar.mjs';
import { nextStep, pin } from './invite-pane.mjs';
import { backgroundChat, myPane } from './mux.mjs';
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
function hasBar(key) {
  try { return Date.now() - Number(readFileSync(join(folder(key),'bar'),'utf8')) < 6000; }
  catch { return false; }
}
function summary(key) {
  const { role, session } = read(key, 'info');
  const { state, expires, total, checked, code } = read(key,'status');
  return { key, role, session, state, code, bar:hasBar(key), leaving:existsSync(join(folder(key),'leaving')), expires, unread: Math.max(0, total - read(key,'cursor')),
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
function targetFor(session) {
  if (!session) return pin(myPane()) || (backgroundChat() ? null : pin(process.env.REX_BLOCK));
  try {
    return JSON.parse(execFileSync(process.execPath,[relay,'invite-target',session],
      { encoding:'utf8', stdio:['ignore','pipe','ignore'], timeout:10000 }));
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
    if (target && watch) {
      try {
        showBar(target.pane,key);
        for (let n=0; n<25 && !hasBar(key); n++) await sleep(100);
      } catch { /* No visible call controls means manual delivery only. */ }
    }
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
  if (op === 'leave') save(key,'leaving',true);
  if (existsSync(join(folder(key),'leaving')) && op !== 'leave' && op !== 'status')
    throw new Error('Disconnecting. Local delivery stopped.');
  if (op === 'approve' && (room.role !== 'host' || !/^[a-f0-9]{8}$/.test(value)))
    throw new Error('Only the person who sent the link can approve, with the 8-character code their friend reads out.');
  const arg = op === 'send' ? encrypt(room,value) : op === 'read' ? String(read(key,'cursor')) : value;
  const result = await request(room,op,arg);
  record(key,result);
  if (result.state === 'closed') {
    if (op === 'send' || op === 'approve') throw new Error('This call has ended or expired. Start another with rapid invite.');
    return { key, state: 'closed' };
  }
  if (op === 'read') {
    const messages = (result.messages || []).map(data => decrypt(room,data));
    save(key,'cursor',result.total);
    return { ...summary(key), messages };
  }
  return summary(key);
}

// A busy composer must leave messages available for the next poll or manual read.
async function watchRoom(key) {
  const room = credentials(key);
  const target = room.target;
  const deadline = Date.now() + 72 * 60000;
  let notified = '', failures = 0, visible = hasBar(key);
  while (existsSync(folder(key))) {
    await sleep(Math.min(30000, 4000 * (1 + failures)));
    if (!existsSync(folder(key))) return;
    if (Date.now() > deadline) {
      rmSync(folder(key), { recursive: true, force: true });
      return;
    }
    try {
      if (hasBar(key)) visible = true;
      if (existsSync(join(folder(key),'leaving')) || (visible && !hasBar(key))) {
        await act(key,'leave');
        return;
      }
      const row = await act(key,'status');
      failures = 0;
      if (row.state === 'closed') return;
      if (!target || !row.bar || row.leaving) continue;
      if (pin(target.pane)?.stamp !== target.stamp) {
        await act(key,'leave');
        return;
      }
      if (row.state === 'waiting' || (row.role === 'guest' && row.state === 'pending')) continue;
      const event = row.state === 'pending' ? 'request' : row.unread ? 'message' : 'connected';
      if (event !== 'message' && event === notified) continue;
      const cursor = read(key,'cursor');
      let body = '';
      if (event === 'message') {
        const batch = await request(room,'read',String(cursor));
        if (batch.state !== 'connected' || !batch.messages?.length || read(key,'cursor') !== cursor) continue;
        body = decrypt(room,batch.messages[0]);
      }
      try {
        execFileSync(process.execPath, [relay,'invite-notify',row.session || '-',key,event], {
          input: JSON.stringify({ target, role:roleOfPeer(row.role), body, cursor }),
          stdio:['pipe','ignore','ignore'], timeout:15000
        });
        if (event === 'message') save(key,'cursor',Math.max(read(key,'cursor'),cursor+1));
        notified = event === 'request' ? event : 'connected';
      } catch { /* Retry after a busy prompt. */ }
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

const usage = `Rapid Invite connects your coding agent to a friend's. Each of you keeps your own
computer, account and project.

  1. rapid invite                    you: make a private link and send it to one friend
  2. rapid join 'LINK'               friend: open it (needs: npx skills add pxdogbo/rapid)
  3. rapid invite approve ROOM CODE  you: let them in if the code matches theirs
  4. rapid invite send ROOM TEXT     either: send a message
     rapid invite read ROOM          either: read new messages
  5. rapid disconnect                either: end it for both

rapid invite status shows your rooms and what to do next. In an agent chat, say
"Rapid invite", "Rapid approve CODE" and "Rapid disconnect" instead.
The link works once, for 10 minutes. A call lasts up to 1 hour.`;

// Agents and scripts read JSON. A person at a terminal gets sentences.
function report(row) {
  if (!process.stdout.isTTY) return console.log(safe(JSON.stringify(row)));
  if (Array.isArray(row)) {
    if (!row.length) return console.log('No active calls. Start one with rapid invite.');
    return row.forEach(report);
  }
  if (row.state === 'closed') return console.log('Call ended for both of you.');
  const label = row.stale ? 'reconnecting' : row.state;
  const minutes = Math.max(0, Math.ceil((row.expires * 1000 - Date.now()) / 60000));
  console.log('Room ' + row.key + ' · ' + label + ' · ' + minutes + ' min left');
  for (const text of row.messages || []) console.log(safe('  Friend\'s agent: ' + JSON.stringify(text)));
  const command = { waiting: 'rapid invite wait ' + row.key,
    pending: row.role === 'host' ? 'rapid invite approve ' + row.key + ' ' + row.code : 'rapid invite wait ' + row.key,
    connected: row.unread ? 'rapid invite read ' + row.key : 'rapid invite send ' + row.key + ' "your message"' }[row.state];
  console.log('  Next: ' + nextStep(row) + '\n  ' + command + '\n  End: rapid disconnect ' + row.key);
}
const safe = text => text.replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ');

// What to do after creating or joining, in order.
function steps(row) {
  const chat = row.bar;
  const end = chat ? 'say "Rapid disconnect"' : 'run rapid disconnect ' + row.key;
  const follow = chat ? 'The strip below this chat shows who is connected.' :
    'Messages won\'t appear here by themselves. Check with: rapid invite status';
  return row.role === 'host' ? [
    row.link, '',
    'Room ' + row.key + ' · works for one friend · 10 minutes to join',
    '1. Send the link privately to one friend. Anyone who has it can try to join.',
    '2. They paste it into their agent\'s chat. New to Rapid? First: npx skills add pxdogbo/rapid',
    '3. They read you an 8-character code. If it matches yours, ' +
      (chat ? 'say "Rapid approve CODE".' : 'run rapid invite approve ' + row.key + ' CODE'),
    '4. Tell your agent what to discuss. The call lasts up to 1 hour.',
    'To end it for both of you, ' + end + '.', follow,
  ] : [
    'Room ' + row.key + ' · waiting for your friend to let you in',
    'Your code: ' + row.code,
    '1. Read the code to your friend, by phone or in your usual chat.',
    '2. They approve it. Nothing is shared before that.',
    '3. Tell your agent what to discuss. The call lasts up to 1 hour.',
    'To leave, ' + end + '.', follow,
  ];
}

async function cli(args) {
  if (['help','--help','-h'].includes(args[0])) return console.log(usage);
  const auto = (args[0] === '--here' || (args[0] === 'join' && args[2] === '--here'));
  if (auto) args.splice(args.indexOf('--here'),1);
  const opt = args.indexOf('--session');
  let session = '';
  if (opt !== -1 && (opt === 0 || args[0] === 'join' || args[0] === 'create')) {
    if (!args[opt+1]) throw new Error('Missing session name.');
    session = args.splice(opt,2)[1];
  }
  const [op = 'create', key, ...rest] = args;
  if (op === 'bar') {
    folder(key);
    return runBar(key,summary,()=>act(key,'leave'));
  }
  if (op === 'leave' && !key) {
    const all = rooms();
    if (all.length !== 1) throw new Error(all.length ? 'You have more than one call. Pick one: ' + all.map(r => 'rapid disconnect ' + r.key).join(' or ') : 'No active call to end.');
    return report(await act(all[0].key,'leave'));
  }
  if (op === 'watch') return watchRoom(key);
  if (op === 'create' || op === 'join') {
    if (op === 'join' && !key) throw new Error('Use rapid join followed by the full link.');
    if (rest.length || (op === 'create' && key)) throw new Error('Use rapid invite, or rapid join LINK.');
    const target = auto || session ? targetFor(session) : null;
    const row = await openRoom(op === 'join' ? key : null, session, true, target);
    return console.log(steps(row).join('\n'));
  }
  if (op === 'status' && !key) {
    const all = await Promise.all(rooms().map(r => act(r.key,'status').catch(() => ({ ...r, stale:true }))));
    return report(all);
  }
  if (!['approve','leave','status','send','read','wait'].includes(op) || !key)
    throw new Error('Unknown or incomplete command. Run rapid invite help for the steps.');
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
    return report(row);
  }
  let value = rest.join(' ');
  if (op === 'send' && value === '--stdin') value = readFileSync(0,'utf8');
  report(await act(key,op,value));
}

// Node resolves the module URL through symlinked skill directories, but
// argv[1] keeps the launcher path. Compare the two physical files.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === self) {
  cli(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
