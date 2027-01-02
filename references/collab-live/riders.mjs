#!/usr/bin/env node
// rapid · riders — closes riders that have finished, so they stop piling up.
//
// WHY: a rider is opened for a lane, and nothing ever closed it. Its window
// stays in the collab, its agent keeps running, and the automatic cleanup
// (hooks/reap.mjs) skips its worktree because an open pane counts as "in use".
//
// WHO IS A RIDER: a session whose doc names a driver. Its chats are the panes
// sitting in its worktree: the one rapid opened, and any other agent chat
// started in that folder (a pane split off a rider starts there and takes the
// rider's name). They are found by folder, never by where a pane sits in the
// tab: panes get moved, and the driver is not always the first one.
//
// A RIDER IS FINISHED when all of these hold:
//   · every chat of it is idle: not working, nothing half-typed in its box
//   · it started nothing that is still running (a build, a server, a watcher)
//   · reap.mjs would clear its worktree: no uncommitted work, no
//     queued/parked/blocked note, no unread inbox note, and every commit on
//     main (or every note marked shipped: then its branches are kept, see reap.mjs)
//   · no note of its own is still marked in progress
// A note handed to another session (`- handed to: rapid/<slug>`) counts as done.
//
// WHEN IT CLOSES, whichever comes first:
//   · its driver merges a PR (hooks/close-riders.mjs runs `sweep`): finished
//     riders close at once; the others, if idle, get /compact
//   · it is about to be compacted (hooks/rider-close.mjs runs `close
//     --compacting`): a finished rider closes instead
//   · the watcher: its screen has not changed for 5 minutes when every note is
//     done, or for 30 when it has no notes yet (waiting for a lane)
//   · the watcher, with work left: its screen has not changed for an hour.
//     Only its chat closes. The worktree, branches and doc stay, the doc says
//     so, and `rapid reopen <slug>` brings it back. One that is working, has
//     something typed or asked in its box, or left something running stays.
//
// CLOSING: the pane goes, then reap.mjs clears the worktree, deletes the
// merged local branches and archives the session doc (so it can be reopened).
// A wrong guess can only ever KEEP a rider's work. The driver's pane is never
// touched.
//
// OTHER CHATS: an agent chat in the same Rex or tmux session that is neither a
// rider nor a driver (one the user opened by hand at the project folder, say)
// closes after the same hour of sitting still, under the same safety checks.
// Only the chat goes: no file is touched, and its agent's resume list still has
// the conversation. A chat with a rapid session of its own counts as a driver.
//
//   riders.mjs list   [--session <tmux>]              every rider, and why it stays
//   riders.mjs close  [<slug> …] [--session <tmux>]   close these, or every finished one
//       --anyway    close the pane even if work is left; worktree + branch are kept
//       --dry-run   say what would happen
//       --compacting  (with --pane <id>) the rider is being compacted: its busy
//                     box doesn't count, and nothing is printed
//   riders.mjs sweep  --lead <slug> --session <tmux>  close the lead's finished riders now, compact the rest
//   riders.mjs layout [columns|main-left|main-top|rows|grid] [--session <tmux>]
//                                                     arrange the panes, and keep it that way
//   riders.mjs tile   --session <tmux>                arrange them again (after a pane came or went)
//   riders.mjs tidy   --session <tmux> | --pane <id>  exit 0 if that tab is still in rapid's layout (else the user arranged it)
//   riders.mjs fit    --session <tmux>                one tab per chat on a narrow screen (a phone),
//                                                     side by side again on a wide one
//   riders.mjs ensure --session <tmux> | --pane <id>  start the watcher if it isn't running
//   riders.mjs watch  --session <tmux>                the watcher (ends with the last rider and driver)
//
// Config (~/.rapid/config.json): "autoCloseRiders": false turns the watcher
// off; "riderDoneMinutes": <n> changes the 5, "riderIdleMinutes" the 30,
// "riderQuietMinutes" the hour (false: a rider with work left, or another chat
// opened by hand, never closes by itself); "collabLayout" is set by `layout`. Closures go to ~/.rapid/riders.log.

import { readFileSync, writeFileSync, existsSync, realpathSync, appendFileSync, mkdirSync, rmdirSync, statSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mux, arranged } from './mux.mjs';
import { withoutHanded, allNotesDone } from '../sessions.mjs';
import { DIALOG, add, clear, open, tellDriver } from './blocked.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RELAY = join(HERE, 'relay.mjs');
const REAP = join(HERE, '..', 'hooks', 'reap.mjs');
const HOME = join(homedir(), '.rapid');
const TICK_SEC = Number(process.env.RAPID_RIDER_TICK_SEC) || 60;
const RECHECK_MS = 5 * 60_000; // a finished check asks GitHub, so not every minute

const expand = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const readJson = (f) => { try { return JSON.parse(readFileSync(join(HOME, f), 'utf8')); } catch { return {}; } };
const writeJson = (f, d) => { mkdirSync(HOME, { recursive: true }); writeFileSync(join(HOME, f), JSON.stringify(d, null, 2) + '\n'); };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const hhmm = () => new Date().toTimeString().slice(0, 5);
function run(cmd, args) {
  try {
    return { ok: true, out: execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000, maxBuffer: 64 * 1024 * 1024 }).toString().trim() };
  } catch (e) {
    return { ok: false, out: (e.stdout?.toString() ?? '').trim(), err: (e.stderr?.toString() ?? String(e.message)).trim() };
  }
}
// tmux, or Rex for a collab that lives there (mux.mjs decides).
const tmux = (...a) => {
  try { return { ok: true, out: mux(a).trim() }; } catch (e) { return { ok: false, out: '', err: (e.stderr?.toString() || String(e.message)).trim() }; }
};

const sessionsDir = () => expand(readJson('config.json').sessionsRoot) || join(HOME, 'sessions');
const docPath = (slug) => [join(sessionsDir(), `${slug}.md`), join(sessionsDir(), 'archive', `${slug}.md`)].find(existsSync);
// A header's whole value: a worktree path may hold spaces ("~/worktrees/rare form/jet").
const header = (body, name) => (body.match(new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.+?)[ \\t]*$`, 'm')) || [])[1];

// A Rex session by its fixed id: the agents in it rename it to fit the work,
// and a watcher that knew it by name took that for the session being gone.
function fixed(session) {
  const id = tmux('display-message', '-p', '-t', session, '#{session_id}').out;
  return id.startsWith('session:') ? id : session;
}

// The driver a rider's doc names (its header, or the line it wrote on joining).
const driverOf = (body) => (body.match(/^\*\*Driver:\*\*\s*rapid\/([\w-]+)/m) || body.match(/driver: rapid\/([\w-]+) \(you are a rider/))?.[1];

// Every session that has a worktree on this Mac: live docs, then (only when
// asked) archived ones, for a rider that archived its own doc and stayed open.
function sessionDocs(archived = false) {
  const dir = archived ? join(sessionsDir(), 'archive') : sessionsDir();
  let files = [];
  try { files = readdirSync(dir); } catch {}
  const out = [];
  for (const f of files) {
    if (!f.endsWith('.md')) continue;
    let body;
    try { body = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    const wt = expand(header(body, 'Worktree'));
    if (!wt || wt === 'n/a' || !existsSync(wt)) continue;
    // A session that works in the project's own folder has no folder of its
    // own: every chat of the project sits there, its driver's included.
    const repo = expand((header(body, 'Repo') || '').replace(/\s+\(.*$/, ''));
    if (repo && existsSync(repo) && real(repo) === real(wt)) continue;
    out.push({ slug: f.slice(0, -3), body, wt: real(wt) });
  }
  return out;
}
const inside = (dir, root) => dir === root || dir.startsWith(root + '/');
// A chat: Claude Code's process is named after its version.
const AGENT = /^(?:\d+\.\d+\.\d+\S*|claude|codex[\w.-]*|opencode[\w.-]*)$/;

// The riders of one collab. A rider is a session whose doc names a driver; its
// panes are the ones sitting in its worktree that are a chat of it: the pane
// registered for it, a pane rapid labelled with its name, and any other agent
// chat there. A shell or a dashboard the user opened in that folder is not.
// Position in the tab decides nothing: panes get moved around.
function riders(session) {
  const r = tmux('list-panes', '-s', '-t', session, '-F', '#{window_index}\t#{pane_index}\t#{pane_id}\t#{pid}\t#{pane_pid}\t#{pane_current_command}\t#{pane_current_path}\t#{@rapid_name}');
  if (!r.ok) return null;
  const panes = r.out.split('\n').filter(Boolean).map((l) => {
    const [w, p, pane, server, pid, cmd, dir, label = ''] = l.split('\t');
    return { at: w * 1000 + Number(p), pane, server, pid: Number(pid), cmd, dir: real(dir || ''), label };
  }).sort((a, b) => a.at - b.at);
  const reg = readJson('collab-panes.json');
  const live = sessionDocs();
  let old;
  const docFor = (dir) => {
    const deepest = (docs) => docs.filter((d) => inside(dir, d.wt)).sort((a, b) => b.wt.length - a.wt.length)[0];
    return deepest(live) || deepest(old ??= sessionDocs(true));
  };
  const found = new Map();
  for (const p of panes) {
    if (!p.dir) continue;
    const doc = docFor(p.dir);
    if (!doc) continue;
    const { slug, body, wt } = doc;
    const driver = driverOf(body);
    if (!driver || driver === slug) continue; // not a rider
    if (new RegExp(`^\\*\\*Room\\*\\*.*(?:driver|lead): rapid/${slug}(?![\\w-])`, 'm').test(body)) continue; // leads a room of its own
    const holds = (s) => reg[s]?.pane === p.pane && (!reg[s].tmux || reg[s].tmux === p.server);
    const own = holds(slug);
    // A pane that carries another session's name is that session's chat (a
    // driver who walked into the folder), whatever folder it is in now.
    if (!own && Object.keys(reg).some((s) => s !== slug && reg[s]?.bound && holds(s))) continue;
    if (!own && !p.label.endsWith(` · ${slug}`) && !AGENT.test(p.cmd)) continue;
    if (!found.has(slug)) found.set(slug, { slug, body, wt, driver, panes: [] });
    found.get(slug).panes.push({ ...p, own });
  }
  const list = [...found.values()];
  // The pane messages for it go to first; `pane`, `pid` and `cmd` are that one's.
  for (const x of list) { x.panes.sort((a, b) => b.own - a.own); Object.assign(x, { pane: x.panes[0].pane, pid: x.panes[0].pid, cmd: x.panes[0].cmd }); }
  // Their drivers' panes, when they sit in this session.
  const leads = [...new Set(list.map((x) => reg[x.driver]?.pane).filter((pane) => pane && panes.some((p) => p.pane === pane)))];
  // Every other agent chat, and whether a driver is here to come back to.
  const taken = new Set(list.flatMap((x) => x.panes.map((p) => p.pane)));
  const role = new Map(panes.filter((p) => !taken.has(p.pane)).map((p) => [p.pane, roleIn(p, reg)]));
  const drivers = panes.filter((p) => role.get(p.pane)?.driver);
  const others = !drivers.length ? [] : panes.filter((p) => role.has(p.pane) && !role.get(p.pane).driver && AGENT.test(p.cmd))
    .map((p) => {
      const { slug, body } = role.get(p.pane);
      const near = drivers.find((d) => Math.floor(d.at / 1000) === Math.floor(p.at / 1000)) || drivers[0];
      return { slug, body, pane: p.pane, panes: [p], cmd: p.cmd, dir: p.dir, driver: (slug && driverOf(body)) || role.get(near.pane).slug };
    }).filter((x) => !(x.body && AWAY.test(x.body)));
  return { lead: leads[0] || null, leads, list, reg, others, drivers };
}

// Whose chat a pane is: { driver: true } for a driver or a chat with a rapid
// session of its own, { slug, body } for a rider sitting outside its folder, {}
// for a chat rapid doesn't know. Anything unclear counts as a driver: it stays.
function roleIn(p, reg) {
  for (const s of Object.keys(reg)) {
    if (reg[s]?.pane !== p.pane || (reg[s].tmux && reg[s].tmux !== p.server)) continue;
    let body = '';
    try { body = readFileSync(docPath(s), 'utf8'); } catch {}
    const d = driverOf(body);
    if (!d || d === s || new RegExp(`^\\*\\*Room\\*\\*.*(?:driver|lead): rapid/${s}(?![\\w-])`, 'm').test(body)) return { driver: true, slug: s };
    return { slug: s, body };
  }
  const named = p.label.match(/ · (?:driver|solo) · ([\w-]+)$/);
  return named ? { driver: true, slug: named[1] } : {};
}

// Something the rider started that is still going: a command its agent is
// running (a shell under the agent), or a process it left behind in its
// worktree. The agent itself and its tool servers don't count. A chat sitting
// in its folder from somewhere else (another tab or session) is said too: the
// folder can't go from under it.
const OTHER_CHAT = 'another chat is open in its folder';
const SHELL = /^-?(?:\S*\/)?(?:ba|z|da|fi|k|tc|c)?sh$/;
function stillRunning(r) {
  const procs = new Map();
  for (const l of run('ps', ['-axo', 'pid=,ppid=,args=']).out.split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (m) procs.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), args: m[3] });
  }
  const isShell = (p) => !!p && SHELL.test(p.args.split(/\s/)[0]);
  const isAgent = (p) => !!p && p.args.split(/\s+/).slice(0, 2).some((t) => /(^|\/)(claude|codex[\w-]*|opencode)$|\/claude\/versions\//.test(t));
  const chain = (p) => { const c = []; for (let q = p; q && c.length < 40; q = procs.get(q.ppid)) c.push(q); return c; };
  const here = new Set();
  let pid = 0;
  if (r.wt) for (const l of run('lsof', ['-a', '-d', 'cwd', '-Fpn']).out.split('\n')) {
    if (l[0] === 'p') pid = Number(l.slice(1));
    else if (l[0] === 'n') { const d = l.slice(1); if (d === r.wt || d.startsWith(r.wt + '/')) here.add(pid); }
  }
  const mine = new Set(r.panes.map((x) => x.pid).filter(Boolean));
  let other = false;
  for (const p of procs.values()) {
    const c = chain(p);
    const inPane = c.some((q) => mine.has(q.pid));
    if (!inPane && !here.has(p.pid)) continue;
    if (!inPane && mine.size && isAgent(p)) other = true;
    // A shell whose parent is the agent = a command the agent started.
    // (Claude Code also keeps a git file watcher going under a shell of its own.)
    const tool = c.find((q, i) => isShell(q) && isAgent(c[i + 1]) && !/watcher=\$!/.test(q.args));
    const orphan = !inPane && p.ppid === 1 && !isAgent(p);
    if (tool || orphan) return `still running: ${(orphan ? p : c[0]).args.replace(/\s+/g, ' ').slice(0, 60)}`;
  }
  return other ? OTHER_CHAT : null;
}

// A chat the user opened by hand in the rider's folder (rapid neither opened
// nor named it) is not closed the moment the rider finishes: the user may be
// reading it. It goes with the rider once everything there sat still for
// `riderIdleMinutes`.
const HAND = 'a chat opened by hand is in its folder';
const byHand = (r) => r.panes.some((p) => !p.own && !p.label.endsWith(` · ${r.slug}`) && !SHELL.test(p.cmd));

// What its chats are in the middle of, or null when they all sit at an empty box.
function inUse(r, compacting = '') {
  for (const p of r.panes) {
    if (SHELL.test(p.cmd) || p.pane === compacting) continue; // a shell = its agent already quit
    let box = run(process.execPath, [RELAY, 'box', p.pane]).out;
    for (let i = 0; i < 3 && box === 'unknown'; i++) { sleep(1000); box = run(process.execPath, [RELAY, 'box', p.pane]).out; } // mid-redraw
    if (box === 'busy') return 'working';
    if (box === 'typed') return 'has unsent text or a question in its box';
    if (box !== 'empty') return "can't tell what it is doing";
  }
  return null;
}

// Why this rider stays open, or null when it is finished. A chat of it that is
// being compacted is busy with that, which doesn't count as work.
function holdReason(r, { compacting = '', sat = 0 } = {}) {
  const use = inUse(r, compacting);
  if (use) return use;
  const wait = Number(readJson('config.json').riderIdleMinutes) || 30;
  if (byHand(r) && sat < wait * 60_000) return `${HAND}; it goes with the rider after ${wait} min of sitting still`;
  const notes = (withoutHanded(r.slug, r.body).body.split(/^## Notes\s*$/m)[1] || '').split(/^## /m)[0];
  if (/^- \[~\]/m.test(notes)) return 'has a note in progress';
  const busy = stillRunning(r);
  if (busy) return busy;
  const res = run(process.execPath, [REAP, '--repo', r.wt, '--only', r.wt, '--idle-hours', '0', '--ignore-in-use', '--json']);
  let plan; try { plan = JSON.parse(res.out); } catch { return "couldn't check its work"; }
  if (plan.reaped?.length) return null;
  return plan.kept?.[0]?.why || plan.error || 'its folder is not a worktree rapid can clear';
}
// Reasons that keep a chat open however long it sits: closing it would cut off
// work, or throw away what someone typed or was asked. Every other reason is
// work that is safe on disk, so after an hour only the chat goes.
const mustStay = (why) => /^(working|has unsent|can't tell|still running)/.test(why);
// Minutes a rider with work left may sit before its chat closes (0: never).
function quietMinutes(cfg = readJson('config.json')) {
  if (cfg.riderQuietMinutes === false || cfg.riderQuietMinutes === 0) return 0;
  return Math.max(Number(cfg.riderIdleMinutes) || 30, Number(cfg.riderQuietMinutes) || 60);
}

// How the panes are arranged. Re-applied whenever a rider comes or goes, but
// only to a tab still laid out that way: one the user arranged is left alone.
const LAYOUTS = { columns: 'even-horizontal', rows: 'even-vertical', 'main-left': 'main-vertical', 'main-top': 'main-horizontal', grid: 'tiled' };
const layoutNow = () => LAYOUTS[readJson('config.json').collabLayout] || LAYOUTS.columns;
// The tab to arrange: the pane's own (a driver in an ordinary tab), else the
// collab's first window.
function tabOf(session, pane) {
  if (pane) return pane;
  const first = tmux('list-panes', '-s', '-t', session, '-F', '#{window_index} #{window_id}').out.split('\n')
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))[0]?.split(' ')[1];
  if (first) {
    tmux('set-option', '-w', '-t', first, 'main-pane-width', '50%');
    tmux('set-option', '-w', '-t', first, 'main-pane-height', '50%');
  }
  return first;
}
function tile(session, pane) {
  const tab = tabOf(session, pane);
  if (tab) tmux('select-layout', '-t', tab, layoutNow());
}
// Yes when rapid may re-arrange the tab: it is still in rapid's layout. Ask
// before a pane comes or goes, since after it no tab is.
function tidy(session, pane) {
  const tab = tabOf(session, pane);
  return !tab || arranged(tab, layoutNow());
}

// ── Phones ─────────────────────────────────────────────────────────────────
// Four chats side by side on a phone are nine characters wide each. Below
// NARROW columns every chat moves to its own tmux window, so it gets the whole
// screen and the bottom bar lists them as tabs; on a wide screen they are put
// back side by side. tmux runs this whenever a screen attaches or changes size.
const NARROW = 100;
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// A shell line that runs this script in the background with nothing for tmux
// to report (see `ensure`).
function background(session, args) {
  const server = tmux('display-message', '-p', '-t', session, '#{socket_path},#{pid},0').out;
  return `PATH=${q(process.env.PATH)} HOME=${q(homedir())} ${server.startsWith('/') ? `TMUX=${q(server)} ` : ''}RAPID_RIDER_TICK_SEC=${TICK_SEC} nohup ${q(process.execPath)} ${q(join(HERE, 'riders.mjs'))} ${args} --session ${q(session)} </dev/null >/dev/null 2>&1 &`;
}
function installHooks(session) {
  const line = background(session, 'fit').replace(/[\\"$]/g, '\\$&').replace(/#/g, '##');
  for (const h of ['client-attached', 'client-resized', 'client-session-changed']) tmux('set-hook', '-t', session, `${h}[77]`, `run-shell -b "${line}"`);
}
// Width of the screen in use: the attached one that was active last.
function screenWidth(session) {
  const c = tmux('list-clients', '-t', session, '-F', '#{client_activity} #{client_width}').out.split('\n').filter(Boolean).map((l) => l.split(' ').map(Number));
  return c.sort((a, b) => b[0] - a[0])[0]?.[1] || 0;
}
function arrange(session, narrow) {
  const list = () => tmux('list-panes', '-s', '-t', session, '-F', '#{window_index}\t#{pane_index}\t#{window_id}\t#{pane_id}\t#{@rapid_tab}').out.split('\n').filter(Boolean)
    .map((l) => { const [w, p, win, pane, tab] = l.split('\t'); return { at: w * 1000 + Number(p), win, pane, tab: tab === '1' }; }).sort((a, b) => a.at - b.at);
  let panes = list();
  const lead = panes[0];
  if (!lead) return;
  const current = tmux('display-message', '-p', '-t', session, '#{pane_id}').out;
  if (narrow) {
    for (const p of panes.slice(1)) {
      if (!p.tab && p.win !== lead.win) continue; // a window of the user's own
      if (panes.filter((x) => x.win === p.win).length > 1 && tmux('break-pane', '-d', '-s', p.pane, '-t', `${session}:`).ok) tmux('set-option', '-p', '-t', p.pane, '@rapid_tab', '1');
      panes = list();
    }
    const reg = readJson('collab-panes.json');
    const slugOf = (pane) => Object.keys(reg).find((s) => reg[s]?.pane === pane) || 'chat';
    const short = (s) => s.split('-')[0];
    const tabs = panes.filter((p) => p.tab);
    for (const p of [lead, ...tabs]) {
      const slug = slugOf(p.pane);
      const twin = tabs.some((x) => x.pane !== p.pane && short(slugOf(x.pane)) === short(slug));
      tmux('rename-window', '-t', p.win, p === lead || p.pane === lead.pane ? 'driver' : twin ? slug : short(slug));
    }
    tmux('set-option', '-t', session, 'status-left', '');
    tmux('set-option', '-t', session, 'status-right', '');
    for (const win of new Set(panes.map((p) => p.win))) {
      tmux('set-option', '-w', '-t', win, 'window-status-format', ' #W ');
      tmux('set-option', '-w', '-t', win, 'window-status-current-format', '#[reverse] #W ');
      tmux('set-option', '-w', '-t', win, 'window-status-separator', '');
    }
  } else {
    const tabs = panes.filter((p) => p.tab);
    for (const p of tabs) {
      const last = list().filter((x) => x.win === lead.win).pop();
      if (p.win !== lead.win && !tmux('join-pane', '-d', '-h', '-s', p.pane, '-t', last.pane).ok) continue; // no room: it stays a tab
      tmux('set-option', '-pu', '-t', p.pane, '@rapid_tab');
      tmux('select-layout', '-t', lead.win, 'even-horizontal'); // makes room for the next one
    }
    if (tmux('show-options', '-t', session, 'status-left').out) {
      tmux('set-option', '-u', '-t', session, 'status-left');
      tmux('set-option', '-u', '-t', session, 'status-right');
      tmux('set-option', '-wu', '-t', lead.win, 'automatic-rename');
      for (const win of new Set(list().map((p) => p.win))) for (const o of ['window-status-format', 'window-status-current-format', 'window-status-separator']) tmux('set-option', '-wu', '-t', win, o);
    }
    if (tabs.length) tile(session);
  }
  if (current) { tmux('select-window', '-t', current); tmux('select-pane', '-t', current); }
}
function fit(session) {
  installHooks(session);
  // One at a time: a phone sends a burst of size changes as it opens.
  const lock = join(HOME, `fit-${session}.lock`);
  mkdirSync(HOME, { recursive: true });
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break; } catch {
      let age = 0; try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
      if (age > 20_000) { try { rmdirSync(lock); } catch {} continue; }
      if (i > 100) return;
      sleep(100);
    }
  }
  try {
    for (let i = 0; i < 3; i++) {
      const width = screenWidth(session);
      if (!width) return; // nobody is looking
      arrange(session, width < NARROW);
      if (screenWidth(session) < NARROW === width < NARROW) return;
    }
  } finally { try { rmdirSync(lock); } catch {} }
}

function forget(slug) {
  const reg = readJson('collab-panes.json');
  if (reg[slug]) { delete reg[slug]; writeJson('collab-panes.json', reg); }
  const last = readJson('collab-last.json');
  let changed = false;
  for (const k of Object.keys(last)) {
    const keep = (last[k].slugs || []).filter((t) => t.split(':')[0] !== slug);
    if (keep.length !== (last[k].slugs || []).length) { last[k].slugs = keep; changed = true; }
  }
  if (changed) writeJson('collab-last.json', last);
}

// Take the rider off the driver's roster and leave one line saying why.
function tellLeadDoc({ slug, driver }, what) {
  const doc = driver && docPath(driver);
  if (!doc) return;
  let s = readFileSync(doc, 'utf8');
  s = s.replace(/^\*\*Room\*\* ·.*$/m, (l) => l
    .replace(new RegExp(`, rapid/${slug}(?![\\w-])`, 'g'), '')
    .replace(new RegExp(` ⇄ rapid/${slug}(?![\\w-])`, 'g'), ''));
  if (/^## Collab\s*$/m.test(s)) s = s.replace(/^(## Collab\s*\n(?:\*\*Room\*\* ·.*\n)?)/m, `$1- [${hhmm()}] rapid/${slug} ${what}\n`);
  writeFileSync(doc, s);
}

// One line in a driver's `## Collab`.
function noteLead(driver, line) {
  const doc = driver && docPath(driver);
  if (!doc) return;
  const s = readFileSync(doc, 'utf8');
  if (/^## Collab\s*$/m.test(s)) writeFileSync(doc, s.replace(/^(## Collab\s*\n(?:\*\*Room\*\* ·.*\n)?)/m, (top) => `${top}- [${hhmm()}] ${line}\n`));
}

// A driver on another Mac keeps its own list of riders: take this one off it.
const AWAY = /^\*\*Driver:\*\*\s*rapid\/[\w-]+\s+via\s/m;
function tellOtherMac(r) {
  if (AWAY.test(r.body)) run(process.execPath, [join(HERE, 'crew.mjs'), 'gone', r.slug]);
}

// A rider whose chat closed with work left says so in its own doc, so a
// message for it comes back with what to do instead of waiting unread. The
// line goes when a chat opens in its folder again (relay.mjs, crew.mjs reopen).
function markClosed(slug, text) {
  const doc = join(sessionsDir(), `${slug}.md`);
  let s;
  try { s = readFileSync(doc, 'utf8'); } catch { return; }
  s = s.replace(/^\*\*Closed:\*\*.*\n/m, '');
  const line = `**Closed:** ${new Date().toISOString()} — ${text}`;
  writeFileSync(doc, /^\*\*Worktree:\*\*.*$/m.test(s) ? s.replace(/^(\*\*Worktree:\*\*.*)$/m, `$1\n${line}`) : s.replace(/\n/, `\n\n${line}\n`));
}

// Close one pane, and share its space out again unless the user arranged the tab.
// Returns the error when it couldn't.
function closePane(session, pane) {
  const sibling = tmux('list-panes', '-t', pane, '-F', '#{pane_id}').out.split('\n').find((x) => x && x !== pane);
  const keep = sibling ? !tidy(null, pane) : false;
  const killed = tmux('kill-pane', '-t', pane);
  if (!killed.ok) return killed.err || 'unknown error';
  if (!sibling) tile(session); else if (!keep) tile(null, sibling);
  return null;
}

// Close a chat that is neither a driver nor a rider in its folder, and say in
// the driver's doc how to pick the conversation up again.
const RESUME = (cmd) => (/^codex/.test(cmd) ? 'codex resume' : /^opencode/.test(cmd) ? 'opencode, then /sessions' : 'claude --resume');
function closeOther(session, x, minutes) {
  const name = tmux('display-message', '-p', '-t', session, '#{session_name}').out || session;
  const failed = closePane(session, x.pane);
  const dir = x.dir.replace(homedir(), '~');
  const back = x.slug ? `rapid reopen ${x.slug}` : `${RESUME(x.cmd)} (in ${dir})`;
  const msg = failed ? `chat in ${dir}: couldn't close it (${failed})` : `chat in ${dir}: sat for ${minutes} min, so it closed. Pick it up again with: ${back}`;
  if (!failed) {
    if (x.slug) { forget(x.slug); markClosed(x.slug, `its chat sat for ${minutes} min and was closed; its work and notes are kept. Reopen: ${back}`); }
    noteLead(x.driver, `a chat in ${dir} sat for ${minutes} min and was closed. Pick it up again with \`${back}\``);
  }
  try { appendFileSync(join(HOME, 'riders.log'), `${new Date().toISOString()} ${name} ${msg}\n`); } catch {}
  return !failed;
}

// Close every chat of a rider. keepWork: only the chats go (work is left);
// quiet: that was the watcher, after the rider sat for `quiet` minutes.
function closeRider(session, r, { keepWork, why, quiet }) {
  const name = tmux('display-message', '-p', '-t', session, '#{session_name}').out || session;
  for (const p of r.panes) {
    const failed = closePane(session, p.pane);
    if (failed) return `rapid/${r.slug}: couldn't close its window (${failed})`;
  }
  forget(r.slug);
  tellOtherMac(r);
  let msg;
  if (keepWork) {
    const back = `rapid reopen ${r.slug}`;
    if (quiet) {
      msg = `rapid/${r.slug}: sat for ${quiet} min with work left (${why}), so its chat closed. Its work is kept in ${r.wt}; bring it back with: ${back}`;
      markClosed(r.slug, `its chat sat for ${quiet} min with work left (${why}) and was closed; worktree, branches and notes are kept. Reopen: ${back}`);
      tellLeadDoc(r, `sat for ${quiet} min with work left (${why}), so its chat was closed; its work is kept. Bring it back with \`${back}\`, or take its open notes yourself`);
    } else {
      msg = `rapid/${r.slug}: closed. Its work is kept (${why}) in ${r.wt}`;
      markClosed(r.slug, `its chat was closed with work left (${why}); worktree, branches and notes are kept. Reopen: ${back}`);
      tellLeadDoc(r, `was closed with work left (${why}); worktree kept`);
    }
  } else {
    sleep(1500); // let the agent and its tool servers exit before the folder goes
    const doc = docPath(r.slug);
    if (doc) { // marks the archived doc, so a late message says "closed" instead of waiting
      const s = readFileSync(doc, 'utf8').replace(/^\*\*Closed:\*\*.*\n/m, '');
      writeFileSync(doc, s.replace(/^(\*\*Worktree:\*\*.*)$/m, `$1\n**Closed:** ${new Date().toISOString()} — finished, all work on main or handed over`));
    }
    const res = run(process.execPath, [REAP, '--repo', r.wt, '--only', r.wt, '--idle-hours', '0', '--ignore-in-use', '--apply', '--json']);
    let done; try { done = JSON.parse(res.out); } catch {}
    const cleared = done?.reaped?.length;
    const kept = done?.reaped?.[0]?.keptBranches?.join(', ');
    msg = `rapid/${r.slug}: finished, closed` + (cleared ? ` and cleared (${(done.freedKb / 1048576).toFixed(1)} GB)` : `; its folder stays (${done?.kept?.[0]?.why || 'cleanup failed'})`);
    tellLeadDoc(r, `finished and was closed (${kept ? `branch kept, not on main as it is: ${kept}` : 'all its work is on main'})`);
  }
  try { appendFileSync(join(HOME, 'riders.log'), `${new Date().toISOString()} ${name} ${msg}\n`); } catch {}
  return msg;
}

// A rider sitting on a dialog no hook reported (OpenCode, a sandbox network
// question): tell its driver. Seen by the watcher, so within a minute or two.
function stuckAtDialog(list) {
  for (const r of list) {
    try {
      const at = tmux('capture-pane', '-p', '-J', '-t', r.pane).out.trimEnd().split('\n').slice(-20);
      const known = open().some((b) => b.slug === r.slug && b.kind === 'waiting');
      const box = run(process.execPath, [RELAY, 'box', r.pane]).out;
      if (box === 'busy' || box === 'empty' || !at.some((l) => DIALOG.test(l))) { if (known) clear((b) => b.slug === r.slug && b.kind === 'waiting'); continue; }
      const driver = r.driver;
      if (known || !driver) continue;
      const { item, fresh } = add({ slug: r.slug, driver, project: r.wt.split('/').at(-2), kind: 'waiting', agent: r.cmd, tool: 'dialog on its screen', what: at.map((l) => l.trim()).filter(Boolean).slice(-10).join('\n'), reason: '' });
      if (fresh) tellDriver(item, r.wt);
    } catch {} // one unreadable chat must not stop the pass
  }
}

// One watcher pass. Idle time is measured here: the chat above the box (which
// holds still on an idle agent) has to stay the same for the whole window.
function tick(session) {
  const cfg = readJson('config.json');
  const now = riders(session);
  if (!now) return 0;
  stuckAtDialog(now.list);
  if (cfg.autoCloseRiders === false) return now.list.length;
  const idle = Number(cfg.riderIdleMinutes) || 30;
  const done = Math.min(idle, Number(cfg.riderDoneMinutes) || 5);
  const quiet = quietMinutes(cfg);
  // A chat opened before a typing fix can still leave a message unsent in
  // someone's box. Only text that starts with our own tag is ever sent on.
  for (const pane of [...now.leads, ...now.list.flatMap((r) => r.panes.map((p) => p.pane))]) {
    const lines = tmux('capture-pane', '-p', '-t', pane).out.split('\n');
    const at = lines.findLastIndex((l) => /^\s*[❯›]/.test(l));
    if (at !== -1 && /^\s*[❯›]\s*\[collab from rapid\//.test(lines[at])) tmux('send-keys', '-t', pane, 'Enter');
  }
  const all = readJson('riders-state.json');
  const seen = all[session] || {};
  const next = {};
  for (const r of now.list) {
    next[r.slug] = sighting(r, seen[r.slug]);
    const { since, checked = 0 } = next[r.slug];
    const still = Date.now() - since;
    if (still < (allNotesDone(r.slug, r.body) ? done : idle) * 60_000) continue;
    if (Date.now() - checked < RECHECK_MS) continue;
    const why = holdReason(r, { sat: still });
    if (!why) closeRider(session, r, {});
    // Work left, and nobody came back to it for an hour: only its chat goes.
    // (Not a rider whose driver is on another Mac: that driver can't reopen it from there.)
    else if (quiet && still >= quiet * 60_000 && !mustStay(why) && !AWAY.test(r.body)) closeRider(session, r, { keepWork: true, why, quiet });
    else { next[r.slug] = { ...next[r.slug], checked: Date.now() }; continue; }
    delete next[r.slug];
  }
  for (const x of quiet ? now.others : []) {
    const key = `chat ${x.pane}`;
    next[key] = sighting(x, seen[key]);
    const { since, checked = 0 } = next[key];
    if (Date.now() - since < quiet * 60_000 || Date.now() - checked < RECHECK_MS) continue;
    if (!inUse(x) && !stillRunning(x) && closeOther(session, x, quiet)) delete next[key];
    else next[key].checked = Date.now();
  }
  const latest = readJson('riders-state.json');
  latest[session] = next;
  writeJson('riders-state.json', latest);
  // A driver keeps the watcher going: a chat can be opened beside it any time.
  return Object.keys(next).length + now.drivers.length;
}

// What its chats show above the box, and since when that hasn't changed.
function sighting(r, old) {
  const shown = r.panes.map((p) => {
    const lines = tmux('capture-pane', '-p', '-J', '-t', p.pane).out.split('\n');
    let cut = lines.length;
    for (let i = lines.length - 1; i >= 0; i--) if (/^\s*([❯›]|╹▀{5,})/.test(lines[i])) { cut = i; break; }
    return lines.slice(0, cut).join('\n');
  });
  const hash = createHash('sha1').update(shown.join('\n\f\n')).digest('hex');
  const pane = r.panes.map((p) => p.pane).join(' ');
  return old && old.hash === hash && old.pane === pane ? old : { hash, pane, since: Date.now() };
}

const hasNotes = (body) => /^- \[.\]/m.test((body.split(/^## Notes\s*$/m)[1] || '').split(/^## /m)[0]);

// The driver's PR just merged: its finished riders close now, worktree
// included. One with work left gets /compact if it is idle, since what it
// carries about the lanes that just shipped is no longer needed.
function sweep(session, lead) {
  const out = [];
  for (const r of riders(session)?.list || []) {
    if (r.driver !== lead) continue;
    // No notes at all: it just opened and has no lane yet. `tick` closes it if none comes.
    if (!hasNotes(r.body)) { out.push(`rapid/${r.slug}: stays open (waiting for its first lane)`); continue; }
    const why = holdReason(r);
    if (!why) { out.push(closeRider(session, r, {})); continue; }
    const idle = !['working', 'has unsent', "can't tell"].some((w) => why.startsWith(w));
    const line = idle && run(process.execPath, [RELAY, 'type', r.pane, '/compact']).ok
      ? `rapid/${r.slug}: compacted, stays open (${why})` : `rapid/${r.slug}: stays open (${why})`;
    try { appendFileSync(join(HOME, 'riders.log'), `${new Date().toISOString()} sweep ${line}\n`); } catch {}
    out.push(line);
  }
  return out;
}

// About to be compacted: a finished rider closes instead. Runs in the
// background from the rider's own hook, so it first lets that hook return.
function closeCompacting(pane, slug) {
  sleep(2000);
  const session = fixed(tmux('display-message', '-p', '-t', pane, '#{session_name}').out);
  const r = session && riders(session)?.list.find((x) => x.panes.some((p) => p.pane === pane) && (!slug || x.slug === slug));
  if (r && !holdReason(r, { compacting: pane })) closeRider(session, r, {});
}

function ensure(name) {
  if (!name || readJson('config.json').autoCloseRiders === false) return;
  const session = fixed(name);
  const state = readJson('riders-state.json');
  // A watcher from an older version, started under the name: it stops by itself.
  if (session !== name && state[`pid:${name}`]) { delete state[`pid:${name}`]; delete state[name]; writeJson('riders-state.json', state); }
  const pid = Number(state[`pid:${session}`]);
  if (pid && run('ps', ['-o', 'args=', '-p', String(pid)]).out.includes(`riders.mjs watch --session ${session}`)) return;
  // The tmux server runs it, so it outlives the chat that opened the rider
  // and ends with the tmux server. It must be a background job of a shell that
  // exits at once: when a run-shell command itself is killed or fails, tmux
  // prints "… terminated by signal 15" over whatever chat is open, and that
  // screen swallows everything typed until it is closed.
  tmux('run-shell', '-b', ...(session.startsWith('session:') ? ['-t', session] : []), background(session, 'watch'));
}

function watch(session) {
  const key = `pid:${session}`;
  writeJson('riders-state.json', { ...readJson('riders-state.json'), [key]: process.pid });
  let empty = 0, gone = 0;
  while (empty < 15 && gone < 5) { // no riders and no driver for a while, or the session is really gone
    sleep(TICK_SEC * 1000);
    if (!tmux('has-session', '-t', `=${session}`).ok) { gone++; continue; } // Rex may just be restarting
    gone = 0;
    if (Number(readJson('riders-state.json')[key]) !== process.pid) return; // replaced
    // A child per pass, so an updated script takes effect without a restart.
    const left = run(process.execPath, [join(HERE, 'riders.mjs'), 'tick', '--session', session]).out;
    empty = left === '0' ? empty + 1 : 0;
  }
  const s = readJson('riders-state.json');
  delete s[key]; delete s[session];
  writeJson('riders-state.json', s);
}

function main() {
  const [cmd, ...argv] = process.argv.slice(2);
  const flag = (n) => argv.includes(n);
  const at = argv.indexOf('--session');
  let session = at === -1 ? null : argv[at + 1];
  const valued = new Set(['--session', '--pane', '--lead'].map((f) => argv.indexOf(f) + 1).filter(Boolean));
  const slugs = argv.filter((a, i) => !a.startsWith('--') && !valued.has(i)).map((s) => s.replace(/^rapid\//, ''));
  if (cmd === 'watch') return watch(session);
  if (cmd === 'tick') return console.log(tick(session));
  const pa = argv.indexOf('--pane');
  if (cmd === 'sweep') { for (const l of sweep(fixed(session), argv[argv.indexOf('--lead') + 1])) console.log(l); return; }
  if (cmd === 'close' && flag('--compacting')) return pa === -1 ? undefined : closeCompacting(argv[pa + 1], slugs[0]);
  if (cmd === 'ensure') return ensure(session || (pa === -1 ? '' : tmux('display-message', '-p', '-t', argv[pa + 1], '#{session_name}').out));
  if (cmd === 'tidy') process.exit(tidy(session, pa === -1 ? null : argv[pa + 1]) ? 0 : 1); // exit 0: rapid's layout, may re-arrange
  if (cmd === 'tile' && pa !== -1) return tile(null, argv[pa + 1]); // one tab only; never moves panes between tabs
  if (cmd === 'tile') { tile(session); return fit(session); }
  if (cmd === 'fit') return fit(session);
  if (cmd === 'layout') {
    const cfg = readJson('config.json');
    if (slugs[0]) {
      if (!LAYOUTS[slugs[0]]) { console.error(`Layouts: ${Object.keys(LAYOUTS).join(', ')}.`); process.exit(2); }
      writeJson('config.json', { ...cfg, collabLayout: slugs[0] });
      if (session) { tile(session); fit(session); }
    }
    console.log(`Layout: ${slugs[0] || cfg.collabLayout || 'columns'}. Others: ${Object.keys(LAYOUTS).join(', ')}.`);
    return;
  }
  if (cmd !== 'list' && cmd !== 'close') {
    console.error('usage: riders.mjs <list|close [slug …] [--anyway] [--dry-run]|layout [name]|ensure|watch> [--session <tmux session>]');
    process.exit(2);
  }
  // Riders can sit in any Rex session, whatever it is called: the pane a rider
  // is registered at (or, with no name given, the pane this runs in) says which.
  if (!session || !riders(session)?.list.some((r) => !slugs.length || slugs.includes(r.slug))) {
    const pane = slugs.length ? readJson('collab-panes.json')[slugs[0]]?.pane : process.env.TMUX_PANE || process.env.REX_BLOCK;
    const at = pane && tmux('display-message', '-p', '-t', pane, '#{session_name}').out;
    if (at && riders(fixed(at))?.list.some((r) => !slugs.length || slugs.includes(r.slug))) session = fixed(at);
  }
  if (!session && slugs.length) { // a slug names its collab
    session = tmux('list-sessions', '-F', '#{session_name}').out.split('\n').filter((s) => /^rapid-collab/.test(s))
      .find((s) => riders(s)?.list.some((r) => r.slug === slugs[0]));
    if (!session) { console.error(`No open rider called ${slugs[0]}.`); process.exit(1); }
  }
  if (!session) session = run(join(HERE, 'collab-start'), ['which']).out;
  const now = session && riders(session);
  if (!now) { console.error(`No ${session || 'rapid'} session running.`); process.exit(1); }
  if (cmd === 'list' && quietMinutes()) for (const x of now.others) console.log(`chat in ${x.dir.replace(homedir(), '~')}: no rapid session; closes after ${quietMinutes()} min of sitting still`);
  if (!now.list.length) { console.log(`No riders open in ${session}.`); return; }
  let failed = false;
  for (const s of slugs) if (!now.list.some((r) => r.slug === s)) { console.log(`rapid/${s}: no open rider by that name in ${session}`); failed = true; }
  for (const r of now.list) {
    if (slugs.length && !slugs.includes(r.slug)) continue;
    const why = holdReason(r);
    const keepWork = !!why && flag('--anyway') && slugs.length > 0;
    const later = why && !mustStay(why) && !why.startsWith(HAND) && quietMinutes() && !AWAY.test(r.body) ? `; its chat closes after ${quietMinutes()} min of sitting still, work kept` : '';
    if (cmd === 'list' || flag('--dry-run')) console.log(`rapid/${r.slug}: ${why ? `stays (${why})${later}` : 'finished'}`);
    else if (why && !keepWork) { console.log(`rapid/${r.slug}: left open (${why})`); if (slugs.length) failed = true; }
    else console.log(closeRider(session, r, { keepWork, why }));
  }
  if (failed) process.exitCode = 1;
}
main();
