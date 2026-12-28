import { createContext, useContext, createElement as h, memo, useEffect, useRef } from 'react';
import { Box, Text, useAnimation } from 'ink';
import stringWidth from 'string-width';
import wrap from 'wrap-ansi';
import { mailLines, overview, pages, sectionLines } from './session-view.mjs';
import { queue, sorts, states, views } from './model.mjs';
import { age, clean, displayStatus, machineStatus, plain } from './format.mjs';
import { mobileTabs } from './mobile.mjs';
import { Kanban } from './kanban.mjs';
import { Race } from './race.mjs';
import { nextStep } from '../collab-live/invite-pane.mjs';
import { priorities } from './workspace.mjs';

import { backgroundLimit, displayTheme, themes, themeTokens } from './themes.mjs';

// Each tree owns its theme. Context also refreshes memoized session rows.
const styles = new WeakMap();
function styleFor(theme) {
  if (styles.has(theme)) return styles.get(theme);
  const tokens = themeTokens(theme);
  const { c } = tokens;
  const label = (value, color = c.ink, bold = false, extra = {}) =>
    h(Text, { color, bold, wrap: 'truncate-end', ...extra }, clean(value));
  const muted = value => label(value, c.muted);
  const section = (value, key) => {
    const color = {section0:c.aqua, section4:c.coral, section8:c.violet}[key];
    return line({ key, paddingLeft: 2 }, label(value, tokens.colorful ? color : c.muted, true));
  };
  const style = { ...tokens, label, muted, section };
  styles.set(theme, style);
  return style;
}
const Theme = createContext(styleFor(themes[0]));

function fluid(...children) {
  return h(Box, { flexGrow: 1, flexBasis: 0, minWidth: 0, height: 1, overflow: 'hidden' }, ...children);
}
function line(props, ...children) {
  return h(Box, { height: 1, flexShrink: 0, overflow: 'hidden', ...props }, ...children);
}
const block = (props, ...children) => h(Box, { flexDirection: 'column', overflow: 'hidden', ...props }, ...children);
const count = n => String(n).padStart(2);
const digits = n => String(n).padStart(2,'0');
function Meter({ shipped, total, color, size = 7 }) {
  const { c, label, muted } = useContext(Theme);
  if (!total) return null;
  const fill = Math.round(size * shipped / total);
  return line({}, label('━'.repeat(fill), color), label('─'.repeat(size - fill), c.border),
    muted(' ' + shipped + '/' + total));
}

function Status({ status, short = false }) {
  const { c, label, statusColors, badgeColors } = useContext(Theme);
  const [name, icon] = states[status];
  return label(short ? icon : ' ' + name + ' ', statusColors[status], true,
    short ? {} : { backgroundColor: badgeColors[status] || c.band });
}

export function diskSize(kb) {
  if (!Number.isFinite(kb)) return '—';
  if (!kb) return '0 B';
  if (kb < 1024) return kb + ' KB';
  if (kb < 1048576) return Math.round(kb / 1024) + ' MB';
  return (kb / 1048576).toFixed(1) + ' GB';
}

function diskLabel(peer, compact = false) {
  if (!peer.disk) return peer.diskError ? '—' : '…';
  const { kb } = peer.disk;
  const prefix = peer.diskError || peer.error ? '~' : '';
  if (!compact) return prefix + diskSize(kb);
  if (!kb) return prefix + '0B';
  const unit = Math.min(3, Math.floor(Math.log2(kb) / 10));
  return prefix + Math.round(kb / 1024 ** unit) + 'KMGT'[unit];
}

function Machine({ peer }) {
  const { c, label, muted, colorful, storage } = useContext(Theme);
  const { frame } = useAnimation({ isActive: !!peer.busy, interval: 115 });
  const warning = peer.error || peer.skipped;
  const symbol = warning ? '!' : peer.busy ? '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[frame % 10] : peer.updated ? '●' : '○';
  return line({ marginLeft: 1 }, label(symbol + ' ', warning ? c.yellow : peer.updated ? c.green : c.muted),
    label(peer.name, warning ? c.yellow : colorful ? c.aqua : c.ink),
    label(' ' + diskLabel(peer, true), peer.diskError ? c.yellow : storage));
}

function hit(targets,action) {
  if (!targets) return undefined;
  return node => {
    if (node) targets.current.set(action,node);
    else targets.current.delete(action);
  };
}

function TabBar({tabs,width,targets}) {
  const {c,label} = useContext(Theme);
  return h(Box,{height:3,flexShrink:0,backgroundColor:c.rail},
    tabs.map(([key,hint,title,color,selected],i) => {
      const size = Math.floor((i+1)*width/tabs.length)-Math.floor(i*width/tabs.length);
      const ink = c[color];
      return block({key,width:size,height:3,alignItems:'center',ref:hit(targets,{key}),
        backgroundColor:selected ? c.selected : c.rail},
        label(selected ? '━'.repeat(size-2) : '─'.repeat(size),selected ? ink : c.border),
        label(hint,ink,true),
        label(title,selected ? c.white : c.ink,!!selected));
    }));
}

function Masthead({ peers, totals, scope, width, height, targets, paging, message, step }) {
  const { c, label, muted, colorful } = useContext(Theme);
  const machineWidth = peers.reduce((n, s) => n + stringWidth(s.name) + stringWidth(diskLabel(s, true)) + 4, 0);
  const roomy = width >= 100 && height >= 3 && machineWidth <= width - 78;
  const namesFit = machineWidth <= width - 18;
  const online = peers.filter(s => s.updated && !s.error).length;
  const machines = namesFit ? peers.map(peer => h(Machine, { peer, key: peer.name })) :
    label(online + '/' + peers.length + ' online', online === peers.length ? c.green : c.yellow);

  const metric = (n, name, color) => line({}, label(String(n), color, true), label(' ' + name, colorful ? color : c.muted));
  const showProjects = width >= 61 && (!namesFit || machineWidth <= width - 35);
  if (message) return block({height,backgroundColor:c.rail,paddingX:1},
    line({},label(' /rapid dash ',c.page,true,{backgroundColor:c.accent,italic:true})),
    line({},label(message,c.yellow)));
  if (paging) {
    return block({height,backgroundColor:c.rail,paddingX:1},
      line({},label(' /rapid dash ',c.page,true,{backgroundColor:c.accent,italic:true}),
        fluid(),label(online+'/'+peers.length+' online',online === peers.length ? c.green : c.yellow)),
      line({},fluid(label(totals.projects+(totals.projects === 1 ? ' project' : ' projects'),c.muted)),
        line({ref:hit(targets,{delta:-step})},label('  ↑ Prev ',c.aqua,true)),
        line({ref:hit(targets,{delta:step})},label(' Next ↓ ',c.aqua,true))));
  }
  const stats = line({ columnGap: width >= 55 ? 3 : 1 },
    !showProjects && width >= 38 && muted('All ·'),
    metric(totals.open, 'open', colorful ? c.green : c.white),
    metric(totals.working, width < 50 ? 'active' : 'in progress', c.blue),
    metric(totals.attention, totals.attention === 1 ? 'needs you' : 'need you', c.pink));
  const brand = line({}, label(' /rapid dash ', c.page, true, { backgroundColor: c.accent, italic: true }));
  return block({ height, justifyContent: 'center', backgroundColor: c.rail, flexShrink: 0, paddingX: width >= 45 ? 2 : 1 },
    line({}, brand, fluid(showProjects && muted(scope ? '   ' + scope + (totals.projects > 1 ? ' + ' + (totals.projects - 1) + ' linked' : '') : '   All projects · ' + totals.projects)),
      roomy && stats, roomy && label('    '), machines),
    !roomy && height > 1 && stats);
}

export function packageAge(time, view, now = Date.now()) {
  if (!time) return view.pending && !view.stale ? '…' : '–';
  const days = Math.floor((now-time)/86400000);
  const elapsed = days >= 365 ? Math.floor(days/365)+'y' : age(time,now);
  return (view.stale || view.pending ? '~' : '') + elapsed;
}

function Sidebar({ state, view, width, height, targets }) {
  const { c, label, section, projectColor, colorful, nav } = useContext(Theme);
  const items = [];
  let cursor = 0;
  for (const [i, item] of view.nav.entries()) {
    if (i === 0 || i === 4 || i === 8) {
      if (i && height >= view.nav.length + 5) items.push(line({ key: 'gap' + i }));
      if (i && height >= 36) items.push(line({ key: 'space' + i }));
      if (i === 8) {
        items.push(line({key:'section8',paddingLeft:2,paddingRight:1},
          fluid(label('Projects', colorful ? c.violet : c.muted, true)),
          label('Open',c.green,true),label(' Trees',c.aqua,true),label('  Pkgs',c.violet,true)));
      } else {
        const filtered = state.project || state.query || state.host || state.filter;
        items.push(section(i === 4 ? 'Status' : filtered ? 'Filtered sessions' : 'Workspace','section'+i));
      }
      if (height >= 30) items.push(line({ key: 'after' + i }));
    }
    const focus = state.sidebar && state.nav === i;
    const active = i < 8 ? i === state.view : item.project === state.project;
    if (focus || (!state.sidebar && i === state.view)) cursor = items.length;
    const number = !state.historyReady && i === 7 ? '–' :
      String(item.count) + (!state.historyReady && i === 6 ? '+' : '');
    const key = i < 8 ? i + 1 : i === 8 ? '·' : '●';
    const color = i > 8 ? projectColor(item.project) : colorful ? nav[i] : active || focus ? c.accent : c.muted;
    const trees = view.pending ? '–' : (view.stale ? '~' : '') + String(item.trees);
    items.push(line({ key: i, ref:hit(targets,{nav:i}), paddingRight: 1, backgroundColor: focus ? c.selected : active ? c.selected : c.rail },
      i >= 8 && width < 38 ? label(focus ? '› ' : key+' ',color,true) :
        line({},label(focus ? '› ' : '  ', c.accent, true), label(key + ' ', color)),
      fluid(label(item.label, focus ? c.white : active ? (colorful ? color : c.accent) : c.ink, active || focus)),
      i < 8 ? label(count(number), colorful && item.count ? color : active ? c.accent : c.muted) :
        label(number.padStart(4),item.count ? c.green : c.muted,active),
      i >= 8 && label(trees.padStart(6),view.stale ? c.yellow : item.trees ? c.aqua : c.muted,active),
      i >= 8 && label(i === 8 ? '      ' : packageAge(item.packageTime,view).padStart(6),
        item.packageTime ? c.violet : c.muted,active)));
  }
  // The cleanup shortcut stays visible even when the project list scrolls.
  const storage = state.sidebar && state.nav === 'disk';
  const collab = state.sidebar && state.nav === 'collab';
  const rooms = state.rooms || [];
  const attention = rooms.some(r => r.unread || (r.role === 'host' && r.state === 'pending'));
  const updated = state.sidebar && view.nav[state.nav]?.packageTime;
  const stamp = updated && height >= 8 ? new Date(updated) : null;
  const room = height - 2 - Number(!!stamp);
  const start = storage || collab ? Math.max(0, items.length - room) :
    Math.max(0, Math.min(cursor - Math.floor(room / 2), items.length - room));
  return block({ width, height, backgroundColor: c.rail, flexShrink: 0,
    borderStyle: 'single', borderTop: false, borderLeft: false, borderBottom: false, borderRight: true,
    borderColor: c.border },
    block({ height: room }, items.slice(start, start + room)),
    stamp && line({paddingLeft:1,backgroundColor:c.band},
      label('Pkgs ',c.violet,true),
      label(stamp.getFullYear()+'-'+digits(stamp.getMonth()+1)+'-'+digits(stamp.getDate())+' '+
        digits(stamp.getHours())+':'+digits(stamp.getMinutes()),c.ink),
      (view.stale || view.pending) && label(' ~',c.yellow)),
    line({ref:hit(targets,{nav:'collab'}), paddingRight: 1, backgroundColor: collab ? c.selected : c.band },
      label(collab ? '› ' : '  ', c.accent), label('i ', colorful ? c.aqua : c.accent, true),
      fluid(label('Collab', collab ? c.white : c.ink, collab)),
      rooms.length > 0 && label((attention ? '◆ ' : '') + rooms.length, attention ? c.yellow : c.green)),
    line({ref:hit(targets,{nav:'disk'}), backgroundColor: storage ? c.selected : c.band },
      label(storage ? '› ' : '  ', c.accent), label('d ', colorful ? c.coral : c.accent, true),
      label('Storage & cleanup', storage ? c.white : c.ink, storage)));
}

function Folder({ row, focus, width, ageLabel, tickets }) {
  const { c, label, muted, projectColor, colorful } = useContext(Theme);
  const color = projectColor(row.project);
  const total = row.rows.reduce((n, r) => n + r.total, 0);
  const shipped = row.rows.reduce((n, r) => n + r.shipped, 0);
  return line({ backgroundColor: focus ? c.selected : c.band, paddingRight: 1 },
    label(focus ? '›' : ' ', c.accent), label(row.folded ? '▸ ' : '▾ ', c.muted),
    label('● ', color), fluid(label(row.project, colorful ? color : c.white, true)),
    tickets > 0 && width >= 50 && label(tickets + (width >= 70 ? (tickets === 1 ? ' ticket  ' : ' tickets  ') : 't  '), c.yellow),
    label(' pkg '+ageLabel+'  ',c.violet),
    muted(row.rows.length + (width >= 60 ? (row.rows.length === 1 ? ' session' : ' sessions') : '')),
    width >= 46 && total > 0 && label('  '),
    width >= 46 && h(Meter, { total, shipped, color, size: width < 56 ? 4 : 7 }));
}

function SessionRow({ row, focus, width, ageLabel }) {
  const { c, label, muted, priorityColors, colorful } = useContext(Theme);
  const status = displayStatus(row);
  const compact = width < 45;
  const lead = label(focus ? '›' : ' ', c.accent, true);
  const marker = row.pinned ? compact ? '★' : '★  ' : compact ? ' ' : '   ';
  const priority = row.priority ? label(' P' + row.priority, priorityColors[row.priority], true) : null;
  const host = (row.stale ? '!' : '') + row.host;
  return block({ height: 2, flexShrink: 0, backgroundColor: focus ? c.selected : c.page },
    line({ paddingRight: 1 }, lead, label(marker, c.yellow), width < 36 && h(Status, { status, short: true }),
      width < 36 && label(' '), fluid(label(plain(row.title), focus ? c.white : c.ink, focus)), priority),
    line({ paddingRight: 1 }, label(compact ? '  ' : '    '),
      width >= 36 && h(Status, { status }),
      width >= 36 && muted(compact ? ' ' : '  '),
      fluid(label(row.slug, focus ? c.ink : c.muted)),
      label(' ' + host, row.stale ? c.yellow : colorful ? c.aqua : c.muted),
      muted(ageLabel.padStart(compact ? 4 : 6))));
}

const Session = memo(SessionRow);
const ProjectFolder = memo(Folder);

// Limit the number of mounted rows to the viewport, including a sticky
// project heading whenever a long group scrolls past the top.
export function viewport(entries, index, height, previous = 0) {
  let y = 0, first = 0, last = 0, heading;
  const spans = [];
  for (const [i, row] of entries.entries()) {
    const size = row.folder ? 1 : 2;
    if (row.folder && i && height > 12) y++;
    if (!row.folder && height >= 29) y++;
    const span = { row, y, size };
    spans.push(span);
    if (row.folder && i <= index) heading = span;
    if (i === index) { first = y; last = y + size; }
    y += size;
  }
  let top = Math.max(0, Math.min(first, Math.max(previous, last - height), y - height));
  const sticky = heading && top > heading.y && height >= 3;
  if (sticky && top === first) top--;
  const items = spans.filter(s => s.y >= top + (sticky ? 1 : 0) && s.y + s.size <= top + height);
  if (sticky) items.unshift({ ...heading, y: top });
  return { items, top };
}

function Empty({ state, peers, filtered }) {
  const { c, label, muted } = useContext(Theme);
  const [title, hint] = peers.some(s => s.busy && !s.updated) ? ['Reading sessions…', ''] :
    peers.some(s => s.error || s.skipped) ? ['Some sessions are unavailable', 'Press r to retry or ? for connection details.'] :
    state.project && state.view === 3 && !state.query && !state.filter && !state.host ?
      ['No sessions in ' + state.project, 'Type a note in chat to start. Press g for all projects.'] :
    filtered ? ['No matches', 'Press Esc to clear filters.'] : [
      ['No open sessions', 'Press 7 to browse history.'],
      ['All caught up', 'Blockers and unread messages will appear here.'],
      ['No pins yet', 'Press Space on a session to pin it here.'],
      ['No sessions', 'Press 8 to browse archived work.'],
      ['Nothing in progress', 'Sessions with a working note appear here.'],
      ['Nothing stopped', 'Press x on an open session to set it aside here.'],
      ['No history yet', 'Finished and archived sessions appear here.'],
      ['No archived sessions', 'Archived sessions from your machines appear here.'],
    ][state.view];
  return block({ paddingX: 2, paddingTop: 1 }, label(title, c.accent, true), h(Text, { color: c.muted }, hint));
}

function Browser({ data, width, height, filtered, targets }) {
  const { c, label, muted, colorful, nav } = useContext(Theme);
  const { view, entries, state, current, peers } = data;
  const gap = height >= 23 ? 1 : 0;
  const body = height - 1 - gap;
  const position = useRef(0);
  const { items, top } = viewport(entries, state.index, body, position.current);
  useEffect(() => { position.current = top; }, [top]);
  const title = ['Open sessions', 'Needs me', 'Pinned', 'All sessions'][state.view] || views[state.view];
  return block({ width, height },
    line({ paddingX: 2 }, fluid(label(title, colorful ? nav[state.view] : c.white, true), muted('  ' + view.list.length)),
      line({ref:hit(targets,{key:'s'})}, width >= 40 && muted('Sort  '), label(sorts[state.sort], c.ink))),
    gap > 0 && line({}),
    !entries.length && h(Empty, { state, peers, filtered }),
    items.map(({ row, y, size }, i) => {
      const prev = items[i - 1];
      const marginTop = y - (prev ? prev.y + prev.size : top);
      return block({ key: row.id, ref:hit(targets,{entry:row.id}), marginTop, height: size, flexShrink: 0 },
        h(row.folder ? ProjectFolder : Session, { row, width, tickets: row.folder ? data.tickets?.counts.get(row.project) : undefined, ageLabel: row.folder ? packageAge(view.packageTimes?.get(row.project),view) : age(row.updated), focus: !state.sidebar && current?.id === row.id }));
    }));
}

const dateLabel = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value :
    date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
};

// Help and session details share a line-based scrollbar so questions and
// long note titles stay readable in even the narrowest split.
const wrappedPages = new WeakMap();
export function documentLines(data, width, limit = Infinity) {
  const { current: row, state, peers } = data;
  const { c, statusColors, priorityColors } = styleFor(displayTheme(state));
  const lines = [];
  const add = (value, color = c.ink, bold = false, target) => {
    const parts = wrap(clean(value), Math.max(1, width - 4), { hard: true }).split('\n');
    for (const part of parts) lines.push({ value: part, color, bold, target });
  };
  if (state.disk) {
    const { machine, project, result, pending } = state.disk;
    const peer = peers[machine];
    add('Worktrees   /   ' + peer.name + '   /   ' + project, c.white, true);
    if (pending) add('Checking worktrees…', c.muted);
    else if (result?.error) add(result.error, c.yellow);
    else if (result) {
      add((result.apply ? 'Removed ' : 'Eligible ') + result.reaped.length + '   ·   ' +
        diskSize(result.freedKb) + '   ·   Kept ' + result.kept.length, c.green, true);
      if (!result.apply && result.reaped.length) {
        add('Remove listed folders including build outputs. Archive notes and keep branches.', c.yellow);
      }
      for (const item of result.reaped) add('✓ ' + item.name + '   ' + diskSize(item.kb), c.green);
      if (result.kept.length) add('Kept', c.white, true);
      for (const item of result.kept) add(item.name + '   ·   ' + item.why, c.muted);
      if (!result.prStateKnown) add('GitHub PR history unavailable. Some merged work may be kept.', c.yellow);
    }
    return lines;
  }
  if (state.help) {
    add('Machines', c.accent, true);
    for (const s of peers) add(machineStatus(s), s.error || s.skipped ? c.yellow : c.green);
    add('');
    add('Keyboard', c.accent, true);
    for (const [key, description] of [
      ['Phone', 'Tap tabs and sessions where supported. Use the displayed keys anywhere.'],
      ['b', 'Project Kanban / list · ← → column · ↑ ↓ card · 0 menu'],
      ['v', 'Racetrack / list · b pauses motion · Enter opens session'],
      ['t', 'Color themes · ← → background darker or lighter · Enter saves · Esc cancels'],
      [':  Ctrl+K', 'Find an action or jump to a project'],
      ['↑ ↓  j k', 'Move or scroll'],
      ['←  h', 'Browse views and projects'],
      ['→  l  Enter', 'Choose, fold a folder or open the session document'],
      ['In session', '1 Overview · 2 Notes · 3 Inbox · 4 Collab · 5 Pushes · 6 Full doc'],
      ['Home  End', 'Jump to the beginning or end'],
      ['1 2 3 4', 'Open / Needs me / Pinned / All'],
      ['5 6 7 8', 'In progress / Stopped / History / Archived'],
      ['Tab', 'Next view'],
      ['Projects', 'Open sessions and linked worktrees across machines. Filters affect only tabs and the list.'],
      ['Pkgs', 'Age of latest committed package record. Highlight a project to see local date and time.'],
      ['Trees', 'Excludes main checkouts and stale registrations. – unavailable · ~ last known · r refresh'],
      ['g', 'Switch between this project and all projects'],
      ['z', 'Fold or expand all projects'],
      ['/', 'Search notes, projects, machines and PRs'],
      ['p  m  f', 'Focus project / cycle machines / note states'],
      ['s', 'Sort by priority, recent edit or name'],
      ['Space', 'Pin or unpin on this computer'],
      ['u', 'Priority · High → Medium → Low → None'],
      ['a', 'Archive or restore a session on its own machine'],
      ['x', 'Set aside or restore on this computer'],
      ['i', 'Collab · approve an invite or disconnect'],
      ['o', 'Tickets · changes saved for later (add with “ticket …” in a chat)'],
      ['d', 'Storage & cleanup · preview shipped worktrees'],
      ['r', 'Refresh now'],
      ['Esc', 'Go back or clear all filters'],
      ['?  q', 'Keyboard guide / quit'],
    ]) add(key.padEnd(13) + description);
    add('');
    add('Reading Dash', c.accent, true);
    add('Progress counts notes on PRs, excluding dropped notes. Age is the last edit.');
    add('In progress means a note is marked working. Stopped includes parked and empty queues. Local stops leave agents running.');
    add('History includes finished queues and archived sessions. Local archives load in the background. Remote archives load on demand.');
    return lines;
  }
  if (!row || row.folder) return lines;
  if (state.expanded && state.document) {
    const { content, loading, error } = state.document;
    if (!content) {
      add(loading ? 'Reading session…' : 'Cannot read this document. Press r to retry.', c.yellow);
      add('Session preview', c.muted);
    } else {
      const page = state.page || 0;
      const cached = wrappedPages.get(content);
      const mail = JSON.stringify(state.mail || null);
      if (cached?.width === width && cached.page === page && cached.row === row && cached.c === c && cached.mail === mail) return cached.lines;
      if (page === 0) overview(content, row, add, c);
      else if (page === 2) mailLines(content, state.mail, add, c);
      else sectionLines(content, page, add, c);
      wrappedPages.set(content, {width, page, row, lines, c, mail});
      return lines;
    }
  }
  const status = displayStatus(row);
  add((row.pinned ? '★ ' : '') + row.slug, c.white, true);
  add(row.project + '  /  ' + row.host + '  ·  ' + age(row.updated), c.muted);
  add('');
  add(states[status][0] + '    ' + row.progress + ' on PRs', statusColors[status], true);
  if (row.priority) add('P' + row.priority + ' · ' + priorities[row.priority] + ' priority', priorityColors[row.priority]);
  if (row.stale) add('Offline · last known notes', c.yellow);
  if (row.driver) add(row.driver === row.slug ? 'Driver' : 'Rider for ' + row.driver, c.accent);
  if (row.surface) add(row.surface);
  if (row.unread) add(row.unread + ' unread in inbox', c.yellow);
  if (row.handoff) add('Handoff waiting for pickup', c.yellow);
  if (row.started) add('Started  ' + dateLabel(row.started), c.muted);
  if (row.ended) add('Ended    ' + dateLabel(row.ended), c.muted);
  if (row.autoship && !row.archived) add('Autoship ' + row.autoship, c.muted);
  if (!row.archived) add(row.mechanic ? 'Mechanic on · tests every change' : 'Mechanic off · tests when asked', row.mechanic ? c.accent : c.muted);
  if (!row.archived && row.build != null) add(row.build ? 'Build on · every merge goes on your phone' : 'Build off · builds when asked', row.build ? c.accent : c.muted);
  add('');
  add('Notes', c.white, true);
  add('');
  if (!row.notes.length) add('No notes yet', c.muted);
  if (!state.expanded) add('Enter  ·  Session document and inbox', c.accent);
  for (const note of queue(row)) {
    if (lines.length > limit) break;
    const [name] = states[note.status];
    add(name + '   #' + note.n + (note.pr ? '   PR #' + note.pr : ''), statusColors[note.status], true);
    add(note.text, ['shipped', 'dropped'].includes(note.status) ? c.muted : c.ink);
    if (note.reason) add(note.reason, c.yellow);
    add('');
  }
  return lines;
}

function SessionHeader({ data, width }) {
  const { c, label, muted } = useContext(Theme);
  const { current, state } = data;
  const page = state.page || 0;
  const status = state.document.error ? 'Read failed · r retry' : state.document.loading ? 'Loading…' :
    current.archived ? 'Archived' : current.stale ? 'Offline' : current.host;
  return block({height:2, paddingX:1, backgroundColor:c.band},
    line({}, fluid(label('rapid/' + current.slug, c.white, true)), label(status, state.document.error ? c.yellow : c.muted)),
    width >= 62 ? line({columnGap:1}, pages.map((name,i) =>
      line({key:name}, label((i+1) + ' ' + name, page === i ? c.accent : c.muted, page === i)))) :
      line({}, fluid(label((page+1) + '/6  ' + pages[page], c.accent, true)), muted('Tab next')));
}

function Document({ lines, scroll, width, height, targets }) {
  const { c, label } = useContext(Theme);
  const start = Math.min(scroll, Math.max(0, lines.length - height));
  return block({ width, height, flexShrink: 0, backgroundColor: c.rail, paddingX: 2 },
    lines.slice(start, start + height).map(({ value, color, bold, target }, key) =>
      line({ key, ref: target ? hit(targets, target) : undefined }, label(value, color, bold))));
}

function Collab({ data, width, height }) {
  const { c, label, muted } = useContext(Theme);
  const { rooms, collab } = data.state;
  const index = rooms.findIndex(r => r.key === collab.key);
  const count = Math.max(1, Math.floor((height - 2) / 2));
  const top = Math.max(0, index - count + 1);
  return block({ width, height, paddingX: 2, backgroundColor: c.rail },
    line({}, label('Collab', c.accent, true), muted('  /  Rapid Invite')),
    line({}, muted(rooms.length ? nextStep(rooms[index] || rooms[0]) : 'Connect your agent with a friend’s')),
    ...rooms.slice(top, top + count).map(r => {
      const focus = r.key === collab.key;
      const color = r.stale || r.state === 'pending' ? c.yellow : r.state === 'connected' ? c.green : c.muted;
      const minutes = Math.ceil((r.expires * 1000 - Date.now()) / 60000);
      return block({ key: r.key, height: 2, backgroundColor: focus ? c.selected : c.rail },
        line({}, label(focus ? '› ' : '  ', c.accent), fluid(label(r.session || 'Terminal', c.white, focus)),
          label((r.leaving ? 'ending' : r.stale ? 'offline' : r.state) + '  ' + minutes + 'm', color)),
        line({}, muted('  ' + r.key + ' · external ' + (r.role === 'host' ? 'guest' : 'host')),
          r.state === 'pending' ? label('  ' + r.code, c.yellow, true) :
            r.unread > 0 && label('  ' + r.unread + ' new', c.green)));
    }),
    ...(rooms.length ? [] : ['1  Say “Rapid invite” in your agent chat', '2  Send the link to one friend',
      '3  Check the code they read you', '4  Tell your agent what to discuss',
      'End it any time: say “Rapid disconnect”']).slice(0, Math.max(0, height - 2))
      .map((text, key) => line({ key }, label(text, c.ink))));
}

function Tickets({ data, width, height }) {
  const { c, label, muted, projectColor, priorityColors } = useContext(Theme);
  const { list } = data.tickets;
  const { index } = data.state.tickets;
  const selected = list[index];
  const detail = selected ? wrap(clean(selected.text), Math.max(10, width - 6), { hard: true }).split('\n') : [];
  const shown = height >= 12 ? Math.min(detail.length, 4) : 0;
  const count = Math.max(1, height - 2 - Number(height >= 8) - (shown ? shown + 2 : 0));
  const first = Math.max(0, Math.min(index - Math.floor(count / 2), list.length - count));
  const open = list.filter(t => t.status === 'open').length;
  const scope = data.state.project || 'All projects';
  return block({ width, height, paddingX: 2, backgroundColor: c.rail },
    line({}, fluid(label('Tickets  /  ' + scope, c.white, true)),
      width >= 40 && label(open + ' open' + (width >= 60 && list.length > open ? ' · ' + (list.length - open) + ' in progress' : ''), c.accent, true)),
    height >= 8 && line({}, muted('Add one from any chat: “ticket <what you want>”. Ask “top 2 tickets” or “fix T3”.')),
    !list.length && line({ marginTop: 1 }, muted('No open tickets' + (data.state.project ? ' in ' + data.state.project : '') + '.')),
    ...list.slice(first, first + count).map((t, i) => {
      const focus = i + first === index;
      const working = t.status === 'working';
      return line({ key: t.host + t.project + t.id, backgroundColor: focus ? c.selected : c.rail },
        label(focus ? '› ' : '  ', c.accent),
        label('P' + t.priority + ' ', working ? c.muted : priorityColors[t.priority] || c.accent, true),
        label(t.id.padEnd(4) + ' ', c.muted),
        !data.state.project && label(t.project + '  ', projectColor(t.project)),
        fluid(label(t.text, working ? c.muted : focus ? c.white : c.ink, focus)),
        label(working ? '  ◐ ' + (t.link || '').replace(/^rapid\//, '') : '', c.blue),
        data.peers.length > 1 && label('  ' + (t.stale ? '!' : '') + t.host, t.stale ? c.yellow : c.aqua));
    }),
    shown > 0 && line({ marginTop: 1 }, label(selected.id + ' · ' + selected.project + (selected.added ? ' · added ' + selected.added : '') +
      (selected.from ? ' · from ' + selected.from : ''), c.accent)),
    ...detail.slice(0, shown).map((text, i) => line({ key: 'd' + i }, label(text + (i === shown - 1 && detail.length > shown ? '…' : ''), c.ink))));
}

function Storage({ data, width, height }) {
  const { c, label, muted, storage } = useContext(Theme);
  const panel = data.state.disk;
  const peer = data.peers[panel.machine];
  const projects = peer.disk?.projects || [];
  const count = Math.max(1, height - 4);
  const first = Math.max(0, Math.min(panel.index - Math.floor(count / 2), projects.length - count));
  const help = peer.diskError ? 'Scan failed · r to retry' : !peer.local ? 'Open Dash on this Mac to clean up.' :
    'Enter previews shipped work idle for 12h+';
  return block({ width, height, paddingX: 2, backgroundColor: c.rail },
    line({}, fluid(label('Storage  /  ' + peer.name, c.white, true)), label(diskLabel(peer), c.accent, true)),
    line({}, label(help, peer.diskError ? c.yellow : storage)),
    ...projects.slice(first, first + count).map((project, i) => {
      const focus = i + first === panel.index;
      return line({ key: project.name, backgroundColor: focus ? c.selected : c.rail },
        label(focus ? '› ' : '  ', c.accent), fluid(label(project.name, focus ? c.white : c.ink, focus)),
        label(diskSize(project.kb), focus ? c.accent : c.muted));
    }),
    !projects.length && line({}, muted(peer.scanning ? 'Measuring…' : peer.diskError ? 'Unavailable' : 'No projects')),
    height >= 5 && line({ marginTop: 1 }, label('burn in chat resets the project, including unshipped work.', c.yellow)));
}

function Palette({ data, width, height }) {
  const { c, label, muted } = useContext(Theme);
  const { commands, state, current } = data;
  const capacity = Math.max(1, Math.min(10, height - 5));
  const top = Math.max(0, Math.min(state.cursor - Math.floor(capacity / 2), commands.length - capacity));
  const context = current?.folder ? current.project : current?.slug;
  return block({ width, height, alignItems: 'center', justifyContent: 'center' },
    block({ width: Math.min(64, width - 2), borderStyle: 'round', borderColor: c.border, backgroundColor: c.rail },
      line({ paddingX: 1 }, fluid(label('Actions', c.white, true)), muted(context || 'Rapid Dash')),
      line({ paddingX: 1 }, label('› ', c.accent, true),
        fluid(label(state.command + '▏', c.white, false, { wrap: 'truncate-start' }))),
      height > 6 && line({}),
      !commands.length && line({ paddingX: 1 }, muted('No matching actions')),
      commands.slice(top, top + capacity).map((cmd, i) => {
        const focus = top + i === state.cursor;
        return line({ key: cmd.project ? 'project:' + cmd.project : 'key:' + cmd.key, backgroundColor: focus ? c.selected : c.rail, paddingRight: 1 },
          label(focus ? '› ' : '  ', c.accent), fluid(label(cmd.label, focus ? c.white : c.ink, focus)), label(cmd.shortcut, c.accent));
      })));
}

function ThemePicker({ state, width, rows }) {
  const { c, label, muted } = useContext(Theme);
  const index = state.themeIndex;
  const capacity = Math.min(themes.length, Math.max(1, rows - 8));
  const top = Math.min(themes.length - capacity, Math.max(0, index - Math.floor(capacity / 2)));
  const panel = Math.min(37, width - 2);
  const level = state.previewBackground;
  const steps = Array.from({length:backgroundLimit * 2 + 1}, (_, i) => i - backgroundLimit);
  return block({ position:'absolute', right:1, bottom:2, width:panel, height:capacity+5,
    borderStyle:'round', borderColor:c.accent, backgroundColor:c.rail, paddingX:1 },
    line({}, fluid(label('Color theme', c.white, true)), muted((index+1) + ' / ' + themes.length)),
    line({}, muted('─'.repeat(panel-4))),
    themes.slice(top, top+capacity).map(({ id, name, colors }, i) => {
      const focus = top + i === index;
      const swatches = [colors.accent, colors.blue, colors.violet, colors.pink, colors.coral, colors.yellow, colors.green];
      return line({ key:id, backgroundColor:focus ? c.selected : c.rail },
        label(focus ? '› ' : '  ', c.accent, true),
        fluid(label(name, focus ? c.accent : c.ink, focus)),
        label(id === state.theme ? '✓ ' : '  ', c.green),
        ...swatches.map(color => label(panel < 34 ? '█' : '██', color)));
    }),
    line({}, fluid(label('Background', c.ink)),
      label(steps.map(step => step === level ? '●' : step ? '─' : '┼').join(''), c.accent, true),
      label((level > 0 ? '+' + level : String(level)).padStart(3), c.white)));
}

function MovePrompt({ action, width, height }) {
  const { c, label } = useContext(Theme);
  const { row, busy } = action;
  const title = row.archived ? 'Restore session' : 'Archive session';
  const target = [row.host, row.project, row.slug].map(clean).join(' / ');
  return block({width, height, paddingX:2, paddingTop:height >= 9 ? 1 : 0, backgroundColor:c.rail},
    label(title, c.white, true),
    h(Text, {color:c.accent, bold:true, wrap:'wrap'}, target),
    height >= 6 && line({}),
    h(Text,{color:c.ink},row.archived ? 'Move the document back to All sessions.' : 'Move the document to Archived. Restore it with A in view 8.'),
    h(Text,{color:c.yellow}, 'Agents keep running. Files and branches stay in place.'),
    busy && label('Updating…', c.accent));
}

function Footer({ data, width }) {
  const { c, label, colorful } = useContext(Theme);
  const { current, state, peers } = data;
  const error = peers.find(s => s.error || s.skipped);
  const props = { paddingX: 1, backgroundColor: c.band };
  if (state.themeIndex !== undefined) {
    const hint = width < 46 ? '↑↓ theme  ←→ bg  ↵ save  Esc' :
      '↑↓ theme   ←→ background   Enter save   Esc cancel';
    return line(props, label(state.notice || hint, state.notice ? c.yellow : c.accent, true));
  }
  if (state.move) return line(props, label(state.move.busy ? 'Updating session…' : 'y confirm   Esc cancel', c.yellow, true));
  if (state.collab) {
    const { busy, confirm, key } = state.collab;
    const r = state.rooms.find(s => s.key === key);
    const pending = r?.role === 'host' && r.state === 'pending' && !r.stale;
    const hint = busy ? 'Connecting…' : confirm ? (confirm.op === 'approve' ?
      'Code ' + confirm.code + ' matches? y/n' : 'End room ' + key + '? y/n') :
      state.notice || state.confirmation || (pending ? 'a approve  x deny  Esc back' : r ? '↑↓ move  x disconnect  Esc back' : 'Esc back');
    return line(props, label(hint, confirm || state.notice ? c.yellow : c.green, true));
  }
  if (state.tickets) {
    return line(props, label(width < 50 ? '↑↓ move  p project  Esc back' :
      '↑↓ move   p ' + (state.project ? 'all projects' : 'this project only') + '   r refresh   Esc back', c.green, true));
  }
  if (state.disk) {
    const { pending, result, confirm } = state.disk;
    const hint = pending ? 'Checking…' : confirm ? 'Remove ' + result.reaped.length + ' local? y / n' :
      !result ? '↑↓ move  Tab Mac  Esc back' :
      !result.apply && result.reaped?.length ? 'c clean   ↑↓ scroll   Esc back' : 'Esc back   ↑↓ scroll';
    return line(props, label(hint, confirm ? c.yellow : c.green, true));
  }
  if (state.notice) return line(props, label(state.notice, c.yellow));
  if (state.expanded && !state.help) {
    const move = current?.archived ? 'restore' : 'archive';
    const hint = width >= 66 ? 'Tab next  i Inbox  6 Full doc  a ' + move + '  r refresh  Esc back' :
      width >= 42 ? 'Tab next  i Inbox  a ' + move + '  Esc back' : 'i Inbox  6 Doc  Esc back';
    return line(props, label(hint, c.accent));
  }
  if (state.confirmation) return line(props, label(state.confirmation, c.green));
  if (state.kanban && !state.sidebar && !state.palette && !state.searching && !state.help) {
    return line(props,label(width < 62 ? 'b list  ←→  ↑↓  ↵ open' :
      'b list   ←→ column   ↑↓ card   ↵ open   0 menu   / find',c.accent,true),
      error && label('   ! '+error.name,c.yellow));
  }
  if (error && !state.help && !state.palette && !state.searching) {
    return line(props, fluid(label(machineStatus(error), c.yellow)), label(' r retry', c.white));
  }
  const compact = width < 57;
  const keys = state.palette ? [['↑↓', 'move'], ['↵', 'run'], ['Esc', 'cancel']] :
    state.searching ? [['↵', 'apply'], ['Esc', 'back'], ['^U', 'clear']] :
    state.help || state.expanded ? [['↑↓', 'scroll'], ['Esc', 'back'], ['q', 'quit']] :
    state.sidebar ? [['↑↓', 'move'], ['↵', 'choose'], ['Esc', 'back']] :
    state.race ? [['v','list'],['↑↓','car'],['↵','open'],['b',state.paused ? 'resume' : 'pause'],['2','needs me'],['/', 'find'],['t','theme']] :
    [['v','race'], ['←', compact ? 'menu' : 'sidebar'], [':', compact ? 'act' : 'actions'], ['/', 'find'], ['t', 'theme'], ['?', 'keys'], ['q', 'quit']];
  if (!state.race && !compact && !state.searching && !state.palette && !state.sidebar && !state.help && !state.expanded) {
    if (current) keys.splice(1, 0, ['↵', current.folder ? current.folded ? 'expand' : 'fold' : 'session']);
    if (current && !current.folder) keys.splice(2, 0, ['a', current.archived ? 'restore' : 'archive']);
    if (current?.folder) keys.splice(2, 0, ['z', 'fold all']);
    else if (current && !current.archived) keys.splice(4, 0, ['Space', current.pinned ? 'unpin' : 'pin'], ['u', 'priority'],
      ...(current.open || current.marked ? [['x', current.marked ? 'restore' : 'set aside']] : []));
  }
  if (!state.race && !compact && !state.searching && !state.palette && !state.sidebar && !state.help && !state.expanded) keys.splice(-2, 0, ['o', 'tickets'], ['d', 'disk']);
  if (state.home && !state.project && !state.sidebar && !state.palette && !state.help && !state.expanded && !state.searching && width >= 55)
    keys.splice(1, 0, ['g', 'project']);
  const gap = compact ? 1 : width >= 112 ? 3 : 2;
  const length = () => keys.reduce((n, [k, name]) => n + stringWidth(k + ' ' + name) + gap, -gap);
  for (const optional of ['2','x', 'u', 'Space', 'z', 'o', '/', 'd', '↵', 'a', 't']) {
    if (length() <= width - 2) break;
    const i = keys.findIndex(([k]) => k === optional);
    if (i !== -1) keys.splice(i, 1);
  }
  return line({ ...props, columnGap: gap }, keys.map(([key, name]) =>
    line({ key }, label(key, colorful ? ({'↵':c.green, a:c.coral, ':':c.violet, t:c.pink, d:c.yellow, '?':c.aqua, '/':c.blue}[key] || c.accent) : c.accent, true), label(' ' + name, c.ink))));
}

export function layout(data, columns, rows) {
  const width = Math.max(1, columns);
  const { state, current } = data;
  const tabs = width >= 30 && width < 69 && rows >= 14 ? mobileTabs(state,data.view,width) : [];
  const paging = tabs.length > 0 && !state.sidebar && !state.expanded && !state.disk && !state.collab && !state.tickets && !state.help;
  const header = tabs.length ? 2 : rows < 15 ? 1 : rows < 22 || width < 50 ? 2 : width >= 100 ? 3 : 4;
  const filter = [state.project, state.host, states[state.filter]?.[0], state.query && '/' + state.query].filter(Boolean).join('  ·  ');
  const bar = !state.collab && !state.disk && !state.tickets && !state.palette && !state.expanded && !state.help && !!(filter || state.searching);
  const reading = !state.move && state.expanded && state.document && !state.help;
  const gap = rows >= 30 && !tabs.length;
  const height = rows - header - (tabs.length ? 3 : 1) - (reading ? 2 : 0) - Number(bar) - (gap ? 2 : 0);
  const drawer = state.sidebar && (state.kanban || state.race || width < 69 || height < 10);
  const left = drawer ? width : width < 69 ? 0 : width >= 90 ? 38 : width >= 80 ? 36 : 31;
  const right = !state.kanban && !state.race && !drawer && width >= 126 && current && !current.folder ? Math.min(56, Math.floor(width * .32)) : 0;
  const lines = state.disk || state.expanded || state.help ? documentLines(data, width) : right ? documentLines(data, right, height) : [];
  return { width, height, header, filter, bar, drawer, left, right, lines, tabs, gap, paging, maxScroll: Math.max(0, lines.length - height) };
}

export function Dashboard({ data, columns, rows, targets, sizes = layout(data, columns, rows) }) {
  const { width, height, header, filter, bar, drawer, left, right, lines, tabs, gap, paging } = sizes;
  if (!tabs.length) targets = undefined;
  const { view, peers, state } = data;
  const style = styleFor(displayTheme(state));
  const { c, label, muted } = style;
  if (width < 30 || rows < 9) return line({}, label('Rapid Dash · enlarge or q'));
  const body = state.move ? h(MovePrompt, {action:state.move, width, height}) :
    state.collab ? h(Collab, { data, width, height }) :
    state.tickets ? h(Tickets, { data, width, height }) :
    state.disk ? (state.disk.result || state.disk.pending ?
    h(Document, { lines, scroll: state.scroll, width, height }) : h(Storage, { data, width, height })) :
    state.palette ? h(Palette, { data, width, height }) :
    state.help || state.expanded ? h(Document, { lines, scroll: state.scroll, width, height, targets }) :
    state.kanban && !drawer ? h(Kanban, {data,width,height,style,target:id => hit(targets,{entry:id})}) :
    state.race && !drawer ? h(Race, { data, width, height, style, rowTarget:id => hit(targets,{entry:id}) }) :
    h(Box, { width, height, flexShrink: 0 },
      left > 0 && h(Sidebar, { state, view, width: left, height, targets }),
      !drawer && h(Browser, { data, width: width - left - right, height, filtered: bar, targets }),
      right > 0 && h(Document, { lines, scroll: 0, width: right, height }));
  return h(Theme.Provider, {value:style}, block({ width, height: rows, backgroundColor: c.page },
    h(Masthead, { peers, totals: view.totals, scope: view.scope, width, height: header, targets, paging,
      step:Math.max(1,Math.floor((height-2)/(state.race ? 2 : 3))),
      message:tabs.length && (state.notice || state.confirmation) }),
    bar && line({ paddingX: 1, backgroundColor: c.selected },
      fluid(label(state.searching ? '/ ' + state.query + '▏' : filter, c.accent, true,
        { wrap: state.searching ? 'truncate-start' : 'truncate-end' })), !state.searching &&
        state.project && !state.race && line({ref:hit(targets,{key:'b'})},label(state.kanban ? ' b List ' : ' b Kanban ',c.accent,true)),
      !state.searching && line({ref:hit(targets,{key:state.project ? 'g' : 'escape'})},
        muted(state.project ? (width < 50 ? ' g All' : ' g All projects') : ' Esc clear'))),
    gap && line({}),
    !state.move && state.expanded && state.document && !state.help && h(SessionHeader, {data, width}),
    body, gap && line({}), tabs.length ? h(TabBar,{tabs,width,targets}) : h(Footer, { data, width }),
    state.themeIndex !== undefined && h(ThemePicker, {state, width, rows})));
}
