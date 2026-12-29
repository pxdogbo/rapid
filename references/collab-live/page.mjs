#!/usr/bin/env node
// Show the user a web page on the computer they are sitting at.
//
//   rapid page <url>                 open it as a pane in that computer's Rex
//   rapid page --in dia <url>        open it in the app named there (dia, chrome, safari, …)
//   rapid page do <command…>         use the page in that pane: snapshot, click @e3, fill @e3 "hi", open <url>, screenshot
//   rapid page close                 close that pane
//
// Agents often run on another Mac than the one the user looks at (a Mac mini,
// watched from a MacBook). A browser pane opened beside the chat is then drawn
// on the mini and sent over as pictures: slow, however fast the page is. So the
// page has to run where the user is. Rex knows which computer that is.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { myPane, isRexPane, rexBin } from './mux.mjs';

const STATE = join(process.env.RAPID_HOME || join(homedir(), '.rapid'), 'page.json');
const SESSION = 'rapid-browser';
const die = (m) => { console.error(`rapid page: ${m}`); process.exit(1); };
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const run = (cmd, args, timeout = 30_000) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 64e6 });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || r.error?.message || '').trim() };
};
const must = (r, what) => { if (!r.ok) die(`${what}: ${r.err || r.out || 'no answer'}`); return r.out; };
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };

// "3000", "localhost:3000" and "example.com" the way a browser reads them.
export function address(s) {
  if (/^\d+$/.test(s)) return `http://localhost:${s}`;
  if (/^(localhost|127\.0\.0\.1)(:|\/|$)/.test(s)) return `http://${s}`;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
}
export const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:|\/|$)/i.test(url);

// The Rex app showing a chat: the one that owns its pane, else the only one.
export function viewer(clients, owner) {
  const apps = clients.filter((c) => c.info?.kind === 'app' && c.connection_state !== 'lost');
  return apps.find((c) => c.client_id === owner) || (apps.length === 1 ? apps[0] : null);
}
export const isAway = (c) => c?.principal?.transport === 'tailscale' || c?.principal?.kind === 'tailscale';

function whereIsUser() {
  if (!rexBin()) return null;
  const pane = myPane();
  const owner = isRexPane(pane) ? json(run(rexBin(), ['block', 'inspect', pane, '-s', pane, '--json']).out)?.block?.owner : '';
  return viewer(json(run(rexBin(), ['--autostart=false', 'client', 'ls', '--json']).out)?.clients || [], owner);
}
// The ssh name of the computer an app runs on, by its address.
function sshName(app) {
  const ip = (app.principal.remote_addr || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  const cfg = join(homedir(), '.ssh', 'config');
  const names = existsSync(cfg) ? [...readFileSync(cfg, 'utf8').matchAll(/^\s*host\s+(.+)$/gim)].flatMap((m) => m[1].split(/\s+/)).filter((n) => !/[*?!]/.test(n)) : [];
  for (const n of names) {
    const host = run('ssh', ['-G', n]).out.match(/^hostname (.+)$/m)?.[1];
    if (host && (host === ip || host.split('.')[0] === app.principal.node)) return n;
  }
  return null;
}
// One connection is kept open for a while, so each command doesn't wait for a new one.
const ssh = (host, cmd, timeout) => run('ssh', ['-o', 'ControlMaster=auto', '-o', `ControlPath=${join(homedir(), '.ssh', 'rapid-%C')}`, '-o', 'ControlPersist=10m', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host, cmd], timeout);
const TB = '~/.local/bin/terminal-browser';
const running = (host) => ssh(host, `${TB} ls --all`).out.match(/^\d+-\d+/gm) || [];

// The app the user named, as macOS knows it: "chrome" is Google Chrome.
const APPS = { chrome: 'Google Chrome', edge: 'Microsoft Edge', brave: 'Brave Browser' };
export const appName = (said) => APPS[said.toLowerCase()] || said[0].toUpperCase() + said.slice(1);

function external(said, url) {
  const app = whereIsUser(), name = appName(said);
  if (!isAway(app)) { must(run('open', ['-a', name, url]), `couldn't open ${name}`); return console.log(`Opened ${url} in ${name}.`); }
  const host = sshName(app);
  if (!host) die(`${app.info.label} has no entry in ~/.ssh/config here, so ${name} can't be opened on it.`);
  if (isLocal(url)) {
    // The site runs on this machine: lend its port to the other one for 4 hours.
    const port = new URL(url).port || (url.startsWith('https') ? 443 : 80);
    if (!ssh(host, `curl -s -o /dev/null -m 3 http://localhost:${port}`).ok) {
      const r = spawnSync('ssh', ['-f', '-o', 'BatchMode=yes', '-o', 'ControlPath=none', '-o', 'ExitOnForwardFailure=yes', '-R', `${port}:localhost:${port}`, host, 'sleep 14400'], { stdio: 'ignore', timeout: 15_000 });
      if (r.status !== 0) die(`couldn't make port ${port} reachable on ${app.info.label}.`);
    }
  }
  must(ssh(host, `open -a ${q(name)} ${q(url)}`), `couldn't open ${name} on ${app.info.label}`);
  console.log(`Opened ${url} in ${name} on ${app.info.label}.`);
}

function pane(url) {
  const app = whereIsUser();
  if (!isAway(app)) {
    const r = run('terminal-browser', ['open', url, '--split', 'right'], 40_000);
    if (!r.ok) die(`couldn't open a browser pane: ${r.err || r.out}`);
    const key = r.out.match(/\d+-\d+/)?.[0];
    writeFileSync(STATE, JSON.stringify({ key }));
    console.log(`Opened ${url} in a pane beside this chat. To use the page: rapid page do snapshot`);
    return;
  }
  const label = app.info.label, host = sshName(app);
  if (!host) die(`${label} has no entry in ~/.ssh/config here, so a pane can't be opened there. Name an app instead: rapid page --in <app> ${url}`);
  if (!ssh(host, `test -x ${TB}`).ok) die(`terminal-browser isn't installed on ${label} (or it doesn't answer over ssh). Name an app instead: rapid page --in <app> ${url}`);
  const rex = (...a) => run(rexBin(), ['-S', host, '--timeout', '10s', ...a]);
  const old = json(readState())?.key;
  if (old && running(host).includes(old)) {
    must(ssh(host, `${TB} action --browser ${old} -- open ${q(url)}`, 40_000), "the page didn't load");
  } else {
    // Its Rex must be listed here (rex hosts) under the same name as in ssh.
    if (!rex('ls').ok) die(`can't reach the Rex on ${label}. Add it once: rex hosts add ${host} <address>`);
    const before = running(host);
    const left = json(readState())?.session;
    if (left) rex('kill', left); // ours, with no browser in it any more
    const made = json(must(rex('new', SESSION, '--json'), `couldn't open a pane on ${label}`));
    const block = made.initial_windows[0].block_ids[0];
    // A localhost page lives on this machine: have the browser fetch through it.
    const via = isLocal(url) ? ` --ssh ${userInfo().username}@${must(run('tailscale', ['ip', '-4']), 'no Tailscale address').split('\n')[0]}` : '';
    rex('send', '-s', block, '-b', block, '--', `${TB} open${via} ${q(url)}`);
    rex('send-key', '-s', block, '-b', block, 'enter');
    let key;
    for (let i = 0; i < 12 && !key; i++) { spawnSync('sleep', ['1']); key = running(host).find((k) => !before.includes(k)); }
    if (!key) die(`the browser didn't start on ${label}. Look in its Rex session "${SESSION}".`);
    writeFileSync(STATE, JSON.stringify({ host, key, session: made.session_id }));
  }
  const { session } = json(readState());
  const theirs = viewer(json(rex('client', 'ls', '--json').out)?.clients || [], '');
  const front = theirs && rex('-C', theirs.client_id, 'do', 'session.select', `session_id=${session}`).ok;
  console.log(`Opened ${url} in ${label}'s own Rex, session "${SESSION}"${front ? ', and brought it to the front' : ': pick it in the Rex sidebar'}. To use the page: rapid page do snapshot`);
}
const readState = () => { try { return readFileSync(STATE, 'utf8'); } catch { return ''; } };

function drive(words) {
  const s = json(readState());
  if (!s?.key) die('no pane open. First: rapid page <url>');
  const r = s.host
    ? ssh(s.host, `${TB} action --browser ${s.key} -- ${words.map(q).join(' ')}`, 60_000)
    : run('terminal-browser', ['action', '--browser', s.key, '--', ...words], 60_000);
  if (r.out) console.log(r.out);
  if (!r.ok) die(r.err || 'that command failed');
}
function close() {
  const s = json(readState());
  if (!s?.key) return console.log('No pane open.');
  if (s.session) must(run(rexBin(), ['-S', s.host, '--timeout', '10s', 'kill', s.session]), "couldn't close it");
  else run('terminal-browser', ['action', '--browser', s.key, '--', 'close']);
  rmSync(STATE, { force: true });
  console.log('Closed.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [a, ...rest] = process.argv.slice(2);
  if (a === 'do' && rest.length) drive(rest);
  else if (a === 'close') close();
  else if (a === '--in' && rest[1]) external(rest[0], address(rest[1]));
  else if (a && !a.startsWith('-')) pane(address(a));
  else die('use: rapid page <url> | --in <app> <url> | do <command> | close');
}
