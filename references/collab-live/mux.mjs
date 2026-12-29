#!/usr/bin/env node
// rapid · mux — lets a collab run in Rex panes as well as in tmux.
//
// The rest of rapid speaks tmux. This file takes the same arguments and decides
// who answers: a real tmux pane (`%12`) goes to tmux untouched; a Rex pane
// (`block:<uuid>`) or a collab that lives in Rex is answered through the `rex`
// command, for the handful of tmux commands rapid uses.
//
//   mux.mjs <tmux arguments…>     run one, in whichever of the two owns the target
//   mux.mjs which [session]       tmux | rex: where this collab is, or would open
//   mux.mjs show <session>        bring a Rex collab to the front in the Rex app
//   mux.mjs goto <block>          bring one Rex pane to the front
//   mux.mjs home <slug>           print the pane a session's chat is in
//   mux.mjs gather <slug>         put a driver's riders beside the chat, and say where they are
//
// WHERE A NEW COLLAB OPENS: in Rex when started from a Rex pane, else in tmux.
// RAPID_MUX=tmux|rex, or "collabMux" in ~/.rapid/config.json, overrides that.
// A collab that already exists is always found where it is.
//
// A Rex session = a tmux session, a Rex window (tab) = a tmux window, a Rex
// block = a tmux pane. Rex ids are never reused, so every Rex pane reports the
// same server name, `rex`, where tmux panes report their server's pid.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PIPE = { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 128 * 1024 * 1024 };
export const isRexPane = (id) => /^block:[0-9a-f-]{36}$/.test(id || '');

// ── Finding the programs ────────────────────────────────────────────────────
let rexPath;
export function rexBin() {
  if (rexPath !== undefined) return rexPath;
  const tail = 'Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex';
  const onPath = (process.env.PATH || '').split(':').filter(Boolean).map((d) => join(d, 'rex'));
  const all = [process.env.RAPID_REX, process.env.REX_BIN_DIR && join(process.env.REX_BIN_DIR, 'rex'), ...onPath, join(homedir(), tail)];
  rexPath = all.find((p) => p && existsSync(p)) || null;
  return rexPath;
}
export function rex(args) {
  if (!rexBin()) throw new Error('rex is not installed');
  // Never start a Rex server as a side effect of looking for one.
  return execFileSync(rexBin(), ['--autostart=false', '--timeout', '5s', ...args], PIPE).toString();
}
export const rexJson = (args) => JSON.parse(rex([...args, '--json']));
const tmuxInstalled = () => (process.env.PATH || '').split(':').some((d) => d && existsSync(join(d, 'tmux')));

// ── Who am I? ───────────────────────────────────────────────────────────────
// tmux first: a tmux started inside a Rex pane inherits that pane's REX_BLOCK.
//
// A Claude chat sent to the background (/bg) runs under one shared daemon, and
// inherits the pane of whichever chat started that daemon: often another
// project's. So its own pane variables are never believed. `bind` notes which
// session such a chat is, and its pane is the one that session is registered in.
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
const rapidFile = (name) => join(process.env.RAPID_HOME || join(homedir(), '.rapid'), name);
const envPane = () => process.env.TMUX_PANE || (isRexPane(process.env.REX_BLOCK) ? process.env.REX_BLOCK : '');
export const backgroundChat = () => (process.env.CLAUDE_JOB_DIR ? basename(process.env.CLAUDE_JOB_DIR) : '');
export const backgroundSlug = () => (backgroundChat() && readJson(rapidFile('collab-chats.json'))[backgroundChat()]) || null;
export function bindBackground(slug) {
  const all = readJson(rapidFile('collab-chats.json'));
  for (const id of Object.keys(all)) if (!existsSync(join(process.env.CLAUDE_JOB_DIR, '..', id))) delete all[id];
  all[backgroundChat()] = slug;
  writeFileSync(rapidFile('collab-chats.json'), JSON.stringify(all, null, 2) + '\n');
}
const registered = (slug) => {
  const e = slug && readJson(rapidFile('collab-panes.json'))[slug];
  return e?.pane && (!e.host || e.host === hostname()) ? e : null;
};
// In Rex or tmux at all, even when which pane isn't known yet.
export const inMux = () => !!envPane();
export function myPane() {
  if (backgroundChat()) return registered(backgroundSlug())?.pane || '';
  return envPane();
}
export function myServer() {
  if (backgroundChat()) return registered(backgroundSlug())?.tmux || '';
  if (process.env.TMUX_PANE && !isRexPane(process.env.TMUX_PANE)) return (process.env.TMUX || '').split(',')[1] || '';
  return myPane() ? 'rex' : '';
}

// ── Choosing between the two ────────────────────────────────────────────────
function preferred() {
  let want = process.env.RAPID_MUX;
  if (!want) {
    try { want = JSON.parse(readFileSync(join(homedir(), '.rapid', 'config.json'), 'utf8')).collabMux; } catch {}
  }
  if (want === 'tmux') return 'tmux';
  if (!rexBin()) return 'tmux';
  if (want === 'rex' || isRexPane(envPane())) return 'rex';
  return 'tmux';
}
let sessionList;
function rexSessions() {
  if (sessionList) return sessionList;
  try { sessionList = rexJson(['ls']).sessions || []; } catch { sessionList = []; }
  return sessionList;
}
const bare = (t) => String(t || '').replace(/^=/, '').replace(/:$/, '');
const rexSession = (name) => rexSessions().find((s) => s.session_id === name || s.label === name);
function tmuxHas(name) {
  try { execFileSync('tmux', ['has-session', '-t', `=${name}`], PIPE); return true; } catch { return false; }
}
export function which(name) {
  const want = preferred();
  if (!name || !rexBin()) return want;
  const inRex = !!rexSession(name);
  if (want === 'rex') return inRex || !tmuxHas(name) ? 'rex' : 'tmux';
  return inRex && !tmuxHas(name) ? 'rex' : 'tmux';
}

// ── Rex, described the way tmux describes itself ────────────────────────────
function leaves(node, out = []) {
  if (!node) return out;
  if (node.block_id) out.push({ id: node.block_id, rect: node.rect });
  if (node.split) { leaves(node.split.before, out); leaves(node.split.after, out); }
  return out;
}
function panesOf(session) {
  const s = rexJson(['session', 'inspect', session.session_id]);
  const out = [];
  (s.windows || []).forEach((w, wi) => {
    const tiled = (w.layers || []).filter((l) => l.kind === 'tiled').flatMap((l) => leaves(l.layout));
    const rest = (w.layers || []).filter((l) => l.kind !== 'tiled').flatMap((l) => (l.blocks || []).map((b) => ({ id: b.block_id })));
    const terminal = new Set((w.layers || []).flatMap((l) => l.blocks || []).filter((b) => /terminal/.test(b.creator_name || 'terminal')).map((b) => b.block_id));
    const labels = new Map((w.layers || []).flatMap((l) => l.blocks || []).map((b) => [b.block_id, b.label]));
    [...tiled, ...rest].filter((b) => terminal.has(b.id)).forEach((b, pi) => out.push({
      pane: b.id, label: labels.get(b.id), rect: b.rect, win: w.window_id, w: wi, p: pi, session: s.label, sid: session.session_id, focused: w.focused_block_id === b.id, active: w.window_id === s.active_window_id,
    }));
  });
  return out;
}
const call = (pane, method) => JSON.parse(rex(['block', 'call', '-s', pane, '-b', pane, method]));
function processOf(pane) {
  let d; try { d = call(pane, 'process'); } catch { return {}; }
  // Rex starts a shell through `login`; the pane's own process is that shell.
  const chain = [d.foreground, ...(d.ancestors || []), d.child].filter(Boolean);
  const own = chain.filter((x) => x.name !== 'login').pop() || d.child || {};
  return { cmd: d.foreground?.name || own.name || '', dir: d.foreground?.cwd || own.cwd || '', pid: own.pid || '' };
}
function ttyOf(pid) {
  try { const t = execFileSync('ps', ['-o', 'tty=', '-p', String(pid)], PIPE).toString().trim(); return t && t !== '??' ? `/dev/${t}` : ''; } catch { return ''; }
}
// Fill in a tmux format string. Only looks up what the format asks for.
function fill(format, p) {
  format = format.replace(/#S\b/g, '#{session_name}');
  let proc;
  const pr = () => (proc ??= processOf(p.pane));
  return format.replace(/#\{([^}]+)\}/g, (_, k) => {
    switch (k) {
      case 'pane_id': return p.pane;
      case 'window_id': return p.win;
      case 'window_index': return p.w;
      case 'pane_index': return p.p;
      case 'session_name': return p.session;
      case 'session_id': return p.sid || '';
      case '@rapid_name': return p.label || '';
      case 'pid': return 'rex';
      case 'pane_pid': return pr().pid;
      case 'pane_current_command': return pr().cmd;
      case 'pane_current_path': return pr().dir;
      case 'pane_tty': return ttyOf(pr().pid);
      case 'pane_width': return p.rect ? String(Math.round(p.rect[2] * 1000)) : '';
      case 'pane_title': try { return call(p.pane, 'title').title || ''; } catch { return ''; }
      case 'window_active': return p.active ? '1' : '0';
      case 'pane_in_mode': return '0'; // scrolling back in Rex never swallows typing
      default: return '';
    }
  });
}
function find(target) {
  const t = bare(target);
  if (isRexPane(t)) {
    const sid = rexJson(['block', 'inspect', t, '-s', t]).session_id;
    const p = panesOf({ session_id: sid }).find((x) => x.pane === t);
    if (!p) throw new Error(`can't find pane: ${t}`);
    return p;
  }
  if (/^window:/.test(t)) {
    for (const s of rexSessions()) { const p = panesOf(s).filter((x) => x.win === t); if (p.length) return p.find((x) => x.focused) || p[0]; }
    throw new Error(`can't find window: ${t}`);
  }
  const s = rexSession(t);
  if (!s) throw new Error(`can't find session: ${t}`);
  const all = panesOf(s);
  return all.find((x) => x.active && x.focused) || all[0];
}
const siblings = (p) => panesOf({ session_id: p.session && rexSession(p.session)?.session_id || rexJson(['block', 'inspect', p.pane, '-s', p.pane]).session_id }).filter((x) => x.win === p.win);

// ── Layouts. Rex has no "arrange evenly", so panes are moved into place one
// after another, each taking its share of what is left. ──────────────────────
export function layoutMoves(ids, layout) {
  const moves = [];
  const line = (list, dir) => { for (let i = 1; i < list.length; i++) moves.push([list[i], dir, list[i - 1], Math.round((100 * (list.length - i)) / (list.length - i + 1))]); };
  if (ids.length < 2) return moves;
  if (layout === 'even-vertical') line(ids, 'below');
  else if (layout === 'main-vertical' || layout === 'main-horizontal') {
    const side = layout === 'main-vertical';
    moves.push([ids[1], side ? 'right' : 'below', ids[0], 50]);
    line(ids.slice(1), side ? 'below' : 'right');
  } else if (layout === 'tiled') {
    const cols = Math.ceil(Math.sqrt(ids.length));
    const rows = []; for (let i = 0; i < ids.length; i += cols) rows.push(ids.slice(i, i + cols));
    line(rows.map((r) => r[0]), 'below');
    for (const r of rows) line(r, 'right');
  } else line(ids, 'right');
  return moves;
}
// Where those moves put every pane, to tell whether it is arranged already.
export function layoutRects(ids, layout) {
  const at = { [ids[0]]: [0, 0, 1, 1] };
  for (const [id, dir, anchor, pct] of layoutMoves(ids, layout)) {
    const [x, y, w, h] = at[anchor]; const f = pct / 100;
    if (dir === 'right') { at[anchor] = [x, y, w * (1 - f), h]; at[id] = [x + w * (1 - f), y, w * f, h]; }
    else { at[anchor] = [x, y, w, h * (1 - f)]; at[id] = [x, y + h * (1 - f), w, h * f]; }
  }
  return at;
}
const inPlace = (panes, layout) => {
  const want = layoutRects(panes.map((p) => p.pane), layout);
  return panes.every((p) => want[p.pane].every((v, i) => Math.abs(v - p.rect[i]) < 0.03));
};
function arrange(target, layout) {
  const panes = siblings(find(target)).filter((p) => p.rect);
  const ids = panes.map((p) => p.pane);
  if (ids.length < 2) return;
  if (inPlace(panes, layout)) return;
  const front = panes.find((p) => p.focused)?.pane;
  const active = panes.some((p) => p.active);
  for (const [id, dir, anchor, pct] of layoutMoves(ids, layout)) rex(['move', id, dir, anchor, '--ratio', String(pct), '-s', anchor]);
  if (front && active) rex(['focus', front, '-s', front]);
}

// Is the tab with this pane (or window) still laid out the way rapid left it?
// A tab with one pane counts as yes. Rapid re-arranges a tab, when a rider
// comes or goes, only on a yes: panes the user moved stay where they put them.
// tmux can't say this without trying, so the layout is applied and, when that
// changed anything, the user's own is put straight back.
export function arranged(target, layout) {
  try {
    if (rexBin() && owner(['select-layout', '-t', target]) === 'rex') {
      const panes = siblings(find(target)).filter((p) => p.rect);
      return panes.length < 2 || inPlace(panes, layout);
    }
    const t = (...a) => execFileSync('tmux', a, PIPE).toString().trim();
    if (t('list-panes', '-t', target).split('\n').length < 2) return true;
    const before = t('display-message', '-p', '-t', target, '#{window_layout}');
    t('select-layout', '-t', target, layout);
    if (t('display-message', '-p', '-t', target, '#{window_layout}') === before) return true;
    t('select-layout', '-t', target, before);
    return false;
  } catch { return true; }
}

// ── The tmux commands rapid uses, answered by Rex ───────────────────────────
// Splits `-t x -F y word` into { t: 'x', F: 'y', _: ['word'] }.
function parse(args, withValue) {
  const o = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { o._.push(...args.slice(i + 1)); break; }
    if (!o._.length && /^-[A-Za-z]$/.test(a)) o[a[1]] = withValue.includes(a[1]) ? args[++i] : true;
    else if (!o._.length && /^-[A-Za-z]{2,}$/.test(a)) for (const c of a.slice(1)) o[c] = true;
    else o._.push(a);
  }
  return o;
}
const KEYS = { Enter: 'enter', 'C-c': 'ctrl+c', Escape: 'escape' };
function screen(pane, o) {
  const args = ['capture', '-s', pane, '-b', pane];
  if (o.e) args.push('--format=vt');
  if (o.J) args.push('--unwrap');
  let lines = rex(args).replace(/\n$/, '').split('\n');
  // Rex hands over the whole scrollback; tmux only the screen, plus -S lines.
  let rows = 60; try { rows = call(pane, 'size').rows || rows; } catch {}
  lines = lines.slice(-(rows + Math.abs(Number(o.S) || 0)));
  return lines.map((l) => l.replace(/\r$/, '')).join('\n') + '\n';
}
function rexRun(argv) {
  const [cmd, ...rest] = argv;
  const lines = (list, f) => list.map((p) => fill(f, p)).join('\n') + (list.length ? '\n' : '');
  switch (cmd) {
    case 'has-session': find(parse(rest, 't').t); return '';
    case 'list-sessions': return rexSessions().map((s) => fill(parse(rest, 'F').F || '#{session_name}', { session: s.label })).join('\n') + '\n';
    case 'list-panes': {
      const o = parse(rest, 'tF');
      const f = o.F || '#{pane_id}';
      if (o.a) return rexSessions().map((s) => lines(panesOf(s), f)).join('');
      const at = find(o.t);
      return lines(o.s ? panesOf(rexSession(at.session)) : siblings(at), f);
    }
    case 'display-message': { const o = parse(rest, 't'); return fill(o._[0] || '', find(o.t || myPane())) + '\n'; }
    case 'capture-pane': { const o = parse(rest, 'tS'); return screen(isRexPane(o.t) ? o.t : find(o.t).pane, o); }
    case 'send-keys': {
      const o = parse(rest, 't');
      if (o.X) return '';
      const p = isRexPane(o.t) ? o.t : find(o.t).pane;
      for (const k of o._) {
        if (!o.l && KEYS[k]) rex(['send-key', '-s', p, '-b', p, KEYS[k]]);
        else rex(['send', '-s', p, '-b', p, '--', k]);
      }
      return '';
    }
    case 'new-session': {
      const o = parse(rest, 'sc');
      if (rexSession(o.s)) throw new Error(`duplicate session: ${o.s}`);
      rexJson(['new', o.s, ...(o.c ? ['-c', o.c] : [])]);
      sessionList = undefined;
      return '';
    }
    case 'split-window': {
      const o = parse(rest, 'tcF');
      const at = find(o.t).pane;
      const made = rexJson(['split', '-s', at, '-b', at, `--split=${o.h ? 'right' : 'below'}`, '--focus=false', ...(o.c ? ['-c', o.c] : [])]);
      return o.P ? fill(o.F || '#{pane_id}', { pane: made.block_ids[0] }) + '\n' : '';
    }
    case 'new-window': {
      const o = parse(rest, 'tcFn');
      const s = rexSession(bare(o.t)) || rexSession(find(o.t).session);
      const made = rexJson(['window', 'new', ...(o.n ? [o.n] : []), '-s', s.session_id, '--focus=false', ...(o.c ? ['-c', o.c] : [])]);
      return o.P ? fill(o.F || '#{pane_id}', { pane: made.block_ids[0], win: made.window_id }) + '\n' : '';
    }
    case 'select-layout': { const o = parse(rest, 't'); arrange(o.t, o._[0]); return ''; }
    case 'select-window': case 'select-pane': { const p = find(parse(rest, 't').t).pane; rex(['focus', p, '-s', p]); return ''; }
    case 'kill-pane': { const { t } = parse(rest, 't'); rex(['block', 'close', t, '-s', t]); return ''; }
    case 'kill-session': rex(['kill', rexSession(bare(parse(rest, 't').t))?.session_id || find(parse(rest, 't').t).session]); return '';
    case 'run-shell': spawn('/bin/sh', ['-c', parse(rest, 't')._[0]], { detached: true, stdio: 'ignore' }).unref(); return '';
    // The status bar, per-window options and phone tabs are tmux's own; Rex
    // draws its tabs and fits each screen by itself.
    case 'set-option': case 'show-options': case 'set-hook': case 'list-clients': case 'rename-window': return '';
    default: throw new Error(`rapid can't do "tmux ${cmd}" in Rex`);
  }
}

// ── One command in, the right program out ───────────────────────────────────
function owner(argv) {
  if (argv[0] === 'list-sessions' || (argv[0] === 'list-panes' && argv.includes('-a'))) return 'both';
  const at = argv.indexOf('-t');
  if (at === -1) {
    const s = argv.indexOf('-s');
    if (argv[0] === 'new-session' && s !== -1) return which(argv[s + 1]);
    return isRexPane(envPane()) ? 'rex' : 'tmux';
  }
  const t = bare(argv[at + 1]);
  if (/^(block|window):/.test(t)) return 'rex';
  if (/^[%@$]/.test(t)) return 'tmux';
  return which(t);
}
// Returns what the command printed; throws when it fails.
export function mux(argv) {
  sessionList = undefined;
  const who = rexBin() ? owner(argv) : 'tmux';
  const viaTmux = () => execFileSync('tmux', argv, PIPE).toString();
  if (who === 'tmux') return viaTmux();
  if (who === 'rex') return rexRun(argv);
  let out = '', failed = null;
  try { out += viaTmux(); } catch (e) { failed = e; }
  try { const r = rexRun(argv); if (r.trim()) { out += r; failed = null; } } catch {}
  if (failed) throw failed;
  return out;
}

// The pane whose rapid label (project · role · slug) names this session, when
// exactly one does. Returns { pane, server } or null.
export function labelledPane(slug) {
  let out = '';
  try { out = mux(['list-panes', '-a', '-F', '#{pane_id}\t#{pid}\t#{@rapid_name}']); } catch { return null; }
  const hits = out.split('\n').map((l) => l.split('\t')).filter((l) => (l[2] || '').endsWith(` · ${slug}`));
  return hits.length === 1 ? { pane: hits[0][0], server: hits[0][1] } : null;
}
// The pane a session's chat is in: where it is registered, else the one that
// carries its name, else this chat's own.
//
// OpenCode runs every chat's commands in one background server, which keeps the
// pane variables of the window that started it. So an OpenCode chat is found by
// its title, which OpenCode sets on each window showing it. The same chat can be
// open in several windows: then the one in front, else the registered one.
export function openCodePane(slug) {
  const id = process.env.OPENCODE_SESSION_ID;
  if (!id) return null;
  try {
    const r = spawnSync(process.env.RAPID_OPENCODE || 'opencode', ['api', 'GET', `/api/session/${id}`], { encoding: 'utf8', timeout: 5000 });
    const title = JSON.parse(r.stdout).data?.title;
    if (!title) return null;
    const hits = mux(['list-panes', '-a', '-F', '#{pane_id}\t#{pid}\t#{pane_current_command}\t#{window_active}\t#{pane_title}']).split('\n')
      .map((l) => l.split('\t')).filter((l) => /^opencode/.test(l[2] || '') && shows(l.slice(4).join('\t'), title))
      .map(([pane, server, , front]) => ({ pane, server, front: front === '1' }));
    const mine = [registered(slug)?.pane, envPane()];
    return hits.find((h) => h.front) || hits.find((h) => h.pane === mine[0]) || hits.find((h) => h.pane === mine[1]) || hits[0] || null;
  } catch { return null; }
}
// "OC | <title>", cut short with an ellipsis when it is long.
export function shows(windowTitle, title) {
  const m = windowTitle.match(/^OC \| (.+?)(…|\.\.\.)?$/);
  return !!m && (m[1] === title || (!!m[2] && title.startsWith(m[1])));
}
export function homePane(slug) {
  const oc = openCodePane(slug);
  if (oc) return oc.pane;
  const e = registered(slug);
  if (e) {
    try { if (!e.tmux || mux(['display-message', '-p', '-t', e.pane, '#{pid}']).trim() === e.tmux) return e.pane; } catch {}
  }
  return labelledPane(slug)?.pane || (backgroundChat() ? '' : envPane());
}

// Put a driver's riders in the tab its chat is in, and say where each one is.
// Riders already there are left alone.
function gather(slug) {
  const home = homePane(slug);
  if (!home) { console.error(`No open pane found for rapid/${slug}.`); process.exit(1); }
  const at = (p, f) => mux(['display-message', '-p', '-t', p, f]).trim();
  const tab = at(home, '#{window_id}');
  const dir = rapidFile('sessions');
  const riders = readdirSync(dir).filter((f) => f.endsWith('.md') && new RegExp(`^\\*\\*Driver:\\*\\*\\s*rapid/${slug}(?![\\w-])`, 'm').test(readFileSync(join(dir, f), 'utf8'))).map((f) => f.slice(0, -3));
  let beside = home, n = 0;
  for (const r of riders) {
    const pane = registered(r)?.pane;
    let win; try { win = pane && at(pane, '#{window_id}'); } catch {}
    if (!win) continue;
    n++;
    if (win === tab) console.log(`rapid/${r}: already in the same tab as this chat.`);
    else if (isRexPane(pane) !== isRexPane(home)) { console.log(`rapid/${r}: open in ${isRexPane(pane) ? 'Rex' : 'tmux'}, which this chat is not in.`); continue; }
    else {
      try {
        if (isRexPane(pane)) rex(['move', pane, 'right', beside, '--ratio', '50', '-s', beside]);
        else execFileSync('tmux', ['join-pane', '-d', '-h', '-s', pane, '-t', beside], PIPE);
        console.log(`rapid/${r}: moved beside this chat.`);
      } catch (e) { console.log(`rapid/${r}: NOT moved: ${(e.stderr?.toString() || e.message).trim()}`); continue; }
    }
    beside = pane;
  }
  if (!n) console.log(`rapid/${slug} has no open riders.`);
}

// Label a pane, so the user can tell the chats apart. Rex: the block's label.
// tmux: the pane's title, plus @rapid_name, which stays when the agent in the
// pane sets a title of its own; a collab window shows it on each pane's top
// border. Never throws: a label is not worth failing a bind over.
export function namePane(pane, name) {
  if (!pane || !name) return false;
  try {
    if (isRexPane(pane)) { rex(['block', 'rename', pane, name, '-s', pane]); return true; }
    const tmux = (...a) => execFileSync('tmux', a, PIPE).toString().trim();
    tmux('set-option', '-p', '-t', pane, '@rapid_name', name);
    tmux('select-pane', '-t', pane, '-T', name);
    // Only in a collab rapid opened: the look of the user's own tmux is theirs.
    if (/^rapid-collab/.test(tmux('display-message', '-p', '-t', pane, '#{session_name}'))) {
      tmux('set-option', '-w', '-t', pane, 'pane-border-status', 'top');
      tmux('set-option', '-w', '-t', pane, 'pane-border-format', ' #{?@rapid_name,#{@rapid_name},#{pane_title}} ');
    }
    return true;
  } catch { return false; }
}

// Ask every open Rex app (this Mac's, a phone's) to show one tab of a session.
// Each app keeps its own idea of which tab it shows: `rex focus` only moves the
// server's, so the tab has to be named here, even within one session. (Which
// pane has focus inside a tab does follow `rex focus`.) An app only obeys when its Remote Control setting is on, which is off by default and is
// the user's to turn on, never rapid's. Returns 'shown', 'refused' (Remote
// Control is off) or 'closed' (no Rex app open).
function selectTab(sessionId, windowId) {
  let apps = [];
  try { apps = rexJson(['client', 'ls']).clients.filter((c) => c.info?.kind === 'app'); } catch {}
  let out = 'closed';
  for (const c of apps) {
    try { rex(['-C', c.client_id, 'do', 'session.select', `session_id=${sessionId}`, ...(windowId ? [`window_id=${windowId}`] : [])]); out = 'shown'; }
    catch { if (out === 'closed') out = 'refused'; }
  }
  return out;
}

// What to say when the app didn't switch: the one setting that fixes it for
// good first, then where to click this time.
function notShown(result, where) {
  if (result === 'refused') {
    console.log("Rex didn't switch to it. Turn on Remote Control once (Rex → Settings → General) and rapid will take you there by itself.");
    console.log(`For now, pick it in the Rex sidebar: ${where}.`);
  } else console.log(`Open Rex and pick it in the sidebar: ${where}.`);
}

const myTab = () => {
  const here = myPane();
  return isRexPane(here) ? rexJson(['block', 'inspect', here, '-s', here]).block.window_id : null;
};

// Bring a Rex collab to the front, on the tab it was last on, or say where it is.
function show(name) {
  const s = rexSession(name);
  if (!s) { console.error(`No ${name} session in Rex.`); process.exit(1); }
  const tab = rexJson(['session', 'inspect', s.session_id]).active_window_id;
  if (tab && myTab() === tab) return;
  const r = selectTab(s.session_id, tab);
  if (r !== 'shown') notShown(r, `the session "${name}"`);
}

// Bring one Rex pane to the front: focus it, then have the app show its tab.
// Exits 3, saying where it is, when the app didn't switch.
function goto(pane) {
  const b = rexJson(['block', 'inspect', pane, '-s', pane]);
  const tab = b.block.window_id;
  try { rex(['focus', pane, '-s', pane]); } catch {}
  const r = myTab() === tab ? 'shown' : selectTab(b.session_id, tab);
  if (r !== 'shown') {
    const s = rexSessions().find((x) => x.session_id === b.session_id);
    notShown(r, `the session "${s?.label || b.session_id}"${b.block.label ? `, the pane "${b.block.label}"` : ''}`);
    process.exit(3);
  }
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'which') { console.log(which(argv[1])); process.exit(0); }
  if (argv[0] === 'show') { show(argv[1]); process.exit(0); }
  if (argv[0] === 'goto') { goto(argv[1]); process.exit(0); }
  if (argv[0] === 'home') { const p = homePane(argv[1]); if (p) console.log(p); process.exit(p ? 0 : 1); }
  if (argv[0] === 'gather') { gather(argv[1]); process.exit(0); }
  if ((rexBin() ? owner(argv) : 'tmux') === 'tmux') {
    if (!tmuxInstalled()) { console.error('tmux not found (brew install tmux).'); process.exit(127); }
    const r = spawnSync('tmux', argv, { stdio: 'inherit' });
    process.exit(r.status ?? 1);
  }
  try { process.stdout.write(mux(argv)); } catch (e) {
    console.error((e.stderr?.toString() || e.message).trim());
    process.exit(1);
  }
}
