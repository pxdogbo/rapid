// An agent's shell is usually a pipe or a hidden pty. Launch a real window
// and wait for a new dashboard on a terminal before reporting success.
import { execFileSync, spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { openInRex, rexAnchor } from './rex.mjs';

const board = fileURLToPath(new URL('./board.mjs', import.meta.url));
const command = fileURLToPath(new URL('./Rapid Dash.command', import.meta.url));
const run = (bin, args) => execFileSync(bin, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, maxBuffer: 8 * 1024 ** 2,
}).trim();

function dashboards() {
  const processes = run('ps', ['-xww', '-o', 'pid=,tty=,command=']);
  const result = new Set();
  for (const line of processes.split('\n')) {
    if (!line.endsWith(' ' + board)) continue;
    const match = line.match(/^\s*(\d+)\s+([^\s?]+)\s+/);
    if (match) result.add(match[1]);
  }
  return result;
}

function attachedSession() {
  const pane = process.env.TMUX_PANE;
  if (!process.env.TMUX || !/^%\d+$/.test(pane)) return;
  try {
    const target = run('tmux', ['display-message', '-p', '-t', pane, '#{session_id} #{session_attached}']);
    const [session, clients] = target.split(' ');
    if (/^\$\d+$/.test(session) && Number(clients) > 0) return session;
  } catch { /* The chat may have outlived its original pane. */ }
}

export async function openDash(requireRex = false) {
  const session = attachedSession();
  const clients = session && !process.env.REX_BLOCK ?
    run('tmux', ['list-clients', '-t', session, '-F', '#{client_pid}']).split('\n').map(Number) : [];
  const anchor = rexAnchor(clients, requireRex || process.env.RAPID_MUX === 'rex' || !!process.env.REX_BIN_DIR);
  // A failed Rex split must stay in chat. Other launchers are for non-Rex chats only.
  if (anchor) return openInRex(anchor, board);
  const desktop = process.platform === 'linux' && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (!session && process.platform !== 'darwin' && !desktop) return null;
  const before = dashboards();
  let destination;
  if (session) {
    // Each argument travels separately. Never type into the user's current pane.
    run('tmux', ['new-window', '-t', session + ':', '-n', 'Rapid Dash', '-c', homedir(), process.execPath, board]);
    destination = 'tmux';
  } else if (process.platform === 'darwin') {
    run('/usr/bin/open', ['-a', 'Terminal', command]);
    destination = 'Terminal';
  } else {
    const child = spawn('x-terminal-emulator', ['-e', process.execPath, board],
      { cwd: homedir(), detached: true, stdio: 'ignore' });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', resolve);
    });
    child.unref();
    destination = 'a terminal window';
  }
  for (let i = 0; i < 12; i++) {
    await delay(400);
    if ([...dashboards()].some(pid => !before.has(pid))) return destination;
  }
  return null;
}
