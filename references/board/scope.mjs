// A worktree's folder is the session slug. The common Git directory points
// back to the project that owns it, including from nested directories.
import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { rapidHome } from '../sessions.mjs';
import { clean } from './format.mjs';

export function currentProject(cwd = process.cwd()) {
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd, encoding: 'utf8', stdio: ['ignore','pipe','ignore'], timeout: 1500 }).trim();
    return basename(common) === '.git' ? clean(basename(dirname(common))).slice(0,200) : '';
  } catch { return ''; }
}

// Only permit project navigation. No terminal input, filenames or commands
// can be submitted to a running viewer through this local socket.
const directory = () => join(rapidHome(), 'dash-control');
const address = pid => join(directory(), String(pid) + '.sock');
const valid = s => typeof s?.home === 'string' && s.home.length <= 200 &&
  s.home === clean(s.home) && typeof s.focus === 'boolean';

export function launchArgs(scope) {
  return ['--scope', Buffer.from(JSON.stringify(scope)).toString('base64url')];
}
export function parseScope(encoded) {
  const scope = JSON.parse(Buffer.from(encoded, 'base64url').toString());
  if (!valid(scope)) throw new Error('Invalid project scope');
  return scope;
}

export function listenForScope(workspace) {
  if (process.platform === 'win32') return;
  try {
    mkdirSync(directory(), { recursive:true, mode:0o700 });
    const dir = lstatSync(directory());
    if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o077)) return;
  } catch { return; }
  const server = createServer({ allowHalfOpen:true }, socket => {
    let line = '';
    socket.setTimeout(1500, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('data', data => {
      line += data.toString('ascii');
      if (line.length > 4096) socket.destroy();
    });
    socket.on('end', () => {
      try { socket.end(workspace.navigate(parseScope(line)) ? 'ok' : 'busy'); }
      catch { socket.end('invalid'); }
    });
  });
  server.on('error', () => {}); // Controls are optional on unsupported filesystems.
  server.listen(address(process.pid), () => {
    try { chmodSync(address(process.pid), 0o600); } catch { server.close(); }
  });
  server.unref();
  return () => server.close();
}

export function switchScope(pid, scope) {
  return new Promise(resolve => {
    if (!Number.isSafeInteger(pid) || pid <= 0) return resolve('missing');
    const socket = createConnection(address(pid));
    socket.setTimeout(1200, () => socket.destroy());
    socket.on('connect', () => socket.end(launchArgs(scope)[1]));
    socket.on('data', chunk => resolve(chunk.toString()));
    socket.on('error', () => resolve('missing'));
    socket.on('close', () => resolve('missing'));
  });
}
