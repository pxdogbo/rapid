// The same data and filters drive snapshots and the Ink application. Only
// the interactive app subscribes to changes or starts a refresh timer.
import { rooms, act } from '../collab-live/invite.mjs';
import { inboxEntries, pages, sessionPages } from './session-view.mjs';
import { themes, activeTheme, backgroundLimit } from './themes.mjs';
import { readTheme, saveTheme, moveSession, openDocument, cleanup, scanDisk, scanWorktrees, cyclePriority, readMarks, readPriorities, refresh, toggleMark } from './sources.mjs';
import { groupCards, moveCard, filters, historyView, sessions, sorts, tree, views, visible } from './model.mjs';
import { clean } from './format.mjs';

const cycle = (values, value) => values[(values.indexOf(value) + 1) % values.length];
const clamp = (n, length) => Math.min(length - 1, Math.max(0, n));
export const priorities = ['None', 'High', 'Medium', 'Low'];

function actions(state, view, row) {
  const commands = [];
  const add = (key, label, shortcut = key) => commands.push({ key, label, shortcut });
  if (row) {
    add('return', row.folder ? (row.folded ? 'Expand project' : 'Collapse project') : 'Open session document', 'Enter');
    if (!row.folder && !row.archived) {
      add(' ', row.pinned ? 'Unpin session' : 'Pin session', 'Space');
      add('u', 'Change priority · ' + priorities[(row.priority + 1) % 4]);
      if (row.open || row.marked) add('x', row.marked ? 'Restore session' : 'Move to Stopped locally');
    }
    if (!row.folder) add('a', (row.archived ? 'Restore' : 'Archive') + ' session on ' + row.host);
    add('p', state.project ? 'Show all projects' : 'Focus ' + row.project);
  }
  if (state.home || state.project || row) add('g', state.project ? 'All projects · open sessions' : 'Project overview · ' + (state.home || row.project));
  if (state.project && !state.race) add('b', state.kanban ? 'List view' : 'Kanban · group sessions by status');
  add('v', state.race ? 'List view' : 'Racetrack · worktrees');
  add('t', 'Theme · colors and background');
  add('/', 'Search sessions');
  add('s', 'Sort by ' + cycle(sorts, sorts[state.sort]));
  add('m', 'Cycle machines');
  add('f', 'Cycle note states');
  if (!state.race && !state.kanban) add('z', 'Collapse or expand all projects');
  add('escape', state.kanban || state.race ? 'Return to list' : 'Clear filters', 'Esc');
  add('o', 'Tickets · changes saved for later');
  add('i', 'Collab · invites and connected agents');
  add('d', 'Storage & cleanup · worktree disk usage / burn guide');
  add('r', 'Refresh machines');
  add('?', 'Keyboard shortcuts');
  views.forEach((name, i) => add(String(i + 1), 'View · ' + name));
  for (const [project] of view.folders) commands.push({ project, label: 'Project · ' + project, shortcut: '→' });
  const terms = state.command.toLowerCase().trim().split(/\s+/);
  return commands.filter(c => terms.every(t => c.label.toLowerCase().includes(t)));
}

// Open and in-progress tickets from every machine, highest priority first.
// Tickets change only from a chat ("ticket …"); the board just shows them.
export function ticketView(machines, project = '') {
  const list = [];
  const counts = new Map();
  for (const m of machines) {
    for (const p of m.tickets?.projects || []) {
      for (const t of p.tickets) {
        if (t.status !== 'open' && t.status !== 'working') continue;
        if (t.status === 'open') counts.set(p.project, (counts.get(p.project) || 0) + 1);
        if (!project || p.project === project) list.push({ ...t, project: p.project, host: m.name, stale: !!m.error });
      }
    }
  }
  list.sort((a, b) => (a.status === 'working') - (b.status === 'working') || a.priority - b.priority ||
    a.project.localeCompare(b.project) || a.n - b.n);
  return { list, counts };
}

export function createWorkspace(machines, initialView = 0, scope = {}) {
  const saved = readTheme();
  const state = {
    theme: themes.find(t => t.id === saved.id)?.id ?? themes[0].id, background: saved.background,
    kanban:false, race: false, paused: false, view: initialView, index: -1, sort: historyView(initialView) ? 1 : 0, scroll: 0,
    filter: '', query: '', home: scope.home || '', project: scope.focus ? scope.home : '', host: '', nav: 0, sidebar: false, notice: '', confirmation: '',
    command: '', cursor: 0, palette: false, expanded: false, searching: false, help: false,
  };
  const collapsed = new Set();
  const archives = machines.map(s => ({ name: s.name, local: s.local, archive: true, rows: [] }));
  const marks = {};
  for (const name of ['pins', 'stopped', 'priorities']) {
    try { marks[name] = name === 'priorities' ? readPriorities() : readMarks(name); }
    catch {
      marks[name] = name === 'priorities' ? new Map() : new Set();
      state.notice = 'Could not read local ' + name;
    }
  }

  function connections() {
    return machines.map((s, i) => {
      const a = archives[i];
      if (!historyView(state.view)) return { ...s };
      return { ...s, busy: s.busy || a.busy, updated: Math.min(s.updated || 0, a.updated || 0),
        error: s.error || (a.error && 'Archive · ' + a.error), skipped: (s.skipped || 0) + (a.skipped || 0) };
    });
  }

  let current, frame, timer, warmup, ticketMemo;
  const allSources = [...machines, ...archives];
  // Hold at most one set of eight tabs. Changing the filters or source
  // rows invalidates it. Cursor movement never reprocesses note text.
  const tabs = new Map();
  const derived = new WeakMap();
  let inputs = [], rows, filtersKey;
  function activeTab() {
    const next = [marks.pins, marks.stopped, marks.priorities,
      ...allSources.flatMap(s => [s.rows, s.error, s.inventory, s.inventoryError])];
    if (next.some((value, i) => value !== inputs[i])) {
      rows = allSources.flatMap(source => {
        const cached = derived.get(source);
        if (cached?.input === source.rows && cached.error === source.error &&
            (source.archive || (inputs[0] === marks.pins && inputs[1] === marks.stopped && inputs[2] === marks.priorities))) {
          return cached.rows;
        }
        const data = sessions([source], marks.pins, marks.stopped, marks.priorities);
        derived.set(source, { input: source.rows, error: source.error, rows: data });
        return data;
      });
      inputs = next;
      tabs.clear();
    }
    const key = JSON.stringify([state.kanban, state.race, state.query, state.project, state.host, state.filter, ...collapsed]);
    if (key !== filtersKey) {
      filtersKey = key;
      tabs.clear();
    }
    if (tabs.get(state.view)?.sort !== state.sort) {
      const view = visible(rows, state, machines);
      const lanes = state.kanban ? groupCards(view.list) : null;
      const entries = lanes ? lanes.flatMap(lane => lane.rows) : state.race ? view.list : tree(view.list, state.query.trim() ? new Set() : collapsed);
      tabs.set(state.view, { view, entries, lanes, sort: state.sort });
    }
    return tabs.get(state.view);
  }
  const listeners = new Set();
  const controller = new AbortController();
  let request;
  function closeDocument() {
    request?.abort();
    request = undefined;
    state.expanded = false;
    state.document = null;
    state.mail = null;
  }

  async function fetchDocument(row) {
    request?.abort();
    const pending = request = new AbortController();
    const last = state.document;
    state.document = { ...last, updated:row.updated, loading:true, error:false };
    try {
      const body = await openDocument(machines.find(m => m.name === row.host), row, pending.signal);
      if (request !== pending) return;
      state.document = { updated:row.updated, content:sessionPages(body) };
    } catch {
      if (request !== pending) return;
      state.document = { ...last, updated:row.updated, loading:false, error:true };
    }
    request = undefined;
    publish();
  }

  async function confirmMove(action) {
    const { row } = action;
    const source = machines.find(s => s.name === row.host);
    const archive = archives.find(s => s.name === row.host);
    const origin = row.archived ? archive : source;
    if (!origin || origin.error || current?.id !== row.id || current.updated !== row.updated) {
      state.move = null;
      state.notice = 'Session changed. Select it again.';
      return publish();
    }
    state.move = { ...action, busy:true };
    publish();
    try {
      await moveSession(source,row);
      closeDocument();
      state.scroll = 0;
      state.confirmation = (row.archived ? 'Restored · ' : 'Archived · ') + row.slug + ' on ' + row.host;
    } catch (error) {
      state.notice = error.code === 'EEXIST' ? 'Destination exists. Nothing overwritten.' :
        error.code ? 'Could not move the session. Refresh and check both views.' : error.message;
    } finally {
      // Finish any older reads before reconciling both folders. A cached
      // reply must not bring the just-archived row back into the list.
      await Promise.all([source,archive].map(s => scans.get(s)));
      if (!controller.signal.aborted) await load([source,archive]);
      state.move = null;
      publish();
    }
  }

  function publish(keep = true) {
    if (controller.signal.aborted) return;
    const { view, entries, lanes } = activeTab();
    const found = keep && current ? entries.findIndex(item => item.id === current.id) : -1;
    const first = state.index === -1 ? entries.findIndex(r => !r.folder) : state.index;
    state.index = clamp(found < 0 ? first : found, entries.length);
    // A background refresh must not retarget a pending action to another chat.
    if (state.palette && keep && current && found < 0) {
      state.palette = false;
      state.notice = 'Selection changed · open actions again';
    }
    if (typeof state.nav === 'number') {
      // A late inventory can insert project names above the highlighted row.
      const project = state.sidebar && state.nav >= 8 && frame?.view !== view ?
        frame?.view.nav[state.nav]?.project : undefined;
      const moved = project === undefined ? -1 : view.nav.findIndex(item => item.project === project);
      state.nav = moved < 0 ? clamp(state.nav, view.nav.length) : moved;
    }
    state.historyReady = archives.every(s => s.updated);
    const selected = entries[state.index];
    if (state.expanded && current?.id !== selected?.id) {
      closeDocument();
      state.notice = 'Session left this view';
    }
    current = selected;
    if (state.expanded && current && current.updated !== state.document?.updated) void fetchDocument(current);
    const commands = state.palette ? actions(state, view, current) : [];
    state.cursor = Math.max(0, clamp(state.cursor, commands.length));
    state.rooms ??= rooms();
    const ticketInputs = [state.project, ...machines.map(m => m.tickets)];
    if (!ticketMemo || ticketInputs.some((v, i) => v !== ticketMemo.inputs[i])) {
      ticketMemo = { inputs: ticketInputs, value: ticketView(machines, state.project) };
    }
    if (state.tickets) state.tickets.index = Math.max(0, clamp(state.tickets.index, ticketMemo.value.list.length));
    if (state.collab && !state.rooms.some(r => r.key === state.collab.key)) {
      state.collab = { key: state.rooms[0]?.key };
    }
    frame = { state: { ...state }, peers: connections(), view, entries, lanes, current, commands, tickets: ticketMemo.value };
    for (const notify of listeners) notify();
  }

  const scans = new WeakMap();
  function load(targets) {
    return Promise.all(targets.filter(s => !s.busy).map(async s => {
      const pending = refresh(s, controller.signal);
      scans.set(s,pending);
      await pending;
      publish();
    }));
  }
  async function reload(remote = true, history = true) {
    state.rooms = rooms();
    const targets = history && historyView(state.view) ? allSources : machines;
    const pending = load(targets.filter(s => s.local || remote));
    if (targets.some(s => s.busy && !s.updated)) publish();
    await pending;
  }
  function countWorktrees(includePackages = true) {
    for (const machine of machines) {
      if (machine.counting) continue;
      machine.counting = true;
      void scanWorktrees(machine, controller.signal, includePackages || !machine.inventory?.packages).finally(() => {
        machine.counting = false;
        publish();
      });
    }
  }

  function measureDisk() {
    for (const machine of machines) {
      if (machine.scanning) continue;
      machine.scanning = true;
      void scanDisk(machine, controller.signal).finally(() => {
        machine.scanning = false;
        publish();
      });
    }
  }

  async function reviewDisk(panel, project, plan) {
    panel.pending = true;
    panel.project = project;
    panel.result = null;
    panel.confirm = false;
    state.scroll = 0;
    publish();
    try {
      panel.result = await cleanup(project, plan, controller.signal);
    } catch {
      panel.result = { error: plan ? 'Cleanup interrupted. Refresh to check disk usage.' : 'Could not preview this project.' };
    } finally {
      panel.pending = false;
      if (plan && !controller.signal.aborted) { measureDisk(); void reload(); }
      publish();
    }
  }

  // The pending confirmation names a specific room, never a list index.
  // A refresh cannot retarget an approval to a different guest.
  function collabKey(key, step) {
    const panel = state.collab;
    if (panel.busy) return;
    const index = state.rooms.findIndex(r => r.key === panel.key);
    const row = state.rooms[index];
    if (key === 'escape' || key === 'leftArrow' || key === 'n') {
      if (panel.confirm) panel.confirm = null;
      else state.collab = null;
    } else if (row && panel.confirm && key === 'y') {
      const { op, code } = panel.confirm;
      panel.confirm = null;
      panel.busy = true;
      act(row.key, op, code).then(result => {
        state.confirmation = result.state === 'closed' ? 'Room closed' : 'Guest approved';
      }).catch(e => { state.notice = e.message; }).finally(() => { panel.busy = false; state.rooms = rooms(); publish(); });
    } else if (row && !panel.confirm) {
      if (step) panel.key = state.rooms[clamp(index + step, state.rooms.length)].key;
      if (key === 'a' && row.state === 'pending' && row.role === 'host' && !row.stale) {
        panel.confirm = { op: 'approve', code: row.code };
      }
      if (key === 'x') panel.confirm = { op: 'leave', code: '' };
    }
    publish();
  }

  function diskKey(key, step, maxScroll) {
    const panel = state.disk;
    const machine = machines[panel.machine];
    const projects = machine.disk?.projects || [];
    if (panel.pending) return;
    if (key === 'escape' || key === 'leftArrow') {
      if (panel.confirm) panel.confirm = false;
      else if (panel.result) panel.result = null;
      else state.disk = null;
      state.scroll = 0;
    } else if (panel.result) {
      const result = panel.result;
      if (panel.confirm && key === 'y') return void reviewDisk(panel, panel.project, result.reaped);
      if (key === 'n') panel.confirm = false;
      if (key === 'c' && !result.apply && result.reaped?.length) panel.confirm = true;
      state.scroll = Math.min(maxScroll, Math.max(0, state.scroll + step));
    } else if (key === 'tab' || key === 'm') {
      panel.machine = (panel.machine + 1) % machines.length;
      panel.index = 0;
    } else if (key === 'r') measureDisk();
    else if (key === 'return' && machine.local && !machine.diskError && projects[panel.index]) {
      return void reviewDisk(panel, projects[panel.index].name);
    } else if (step) panel.index = Math.max(0, clamp(panel.index + step, projects.length));
    publish();
  }

  function start() {
    let tick = 0;
    reload();
    countWorktrees();
    measureDisk();
    // Warm local history after the initial render. Remote archives stay
    // on demand, and switching tabs never starts a duplicate SSH scan.
    if (!historyView(state.view)) warmup = setTimeout(() => {
      void load(archives.filter(a => a.local && !a.updated));
    }, 350);
    timer = setInterval(() => {
      reload(++tick % 5 === 0, tick % 20 === 0);
      if (tick % 10 === 0) countWorktrees(tick % 100 === 0);
      if (tick % 100 === 0) measureDisk();
    }, 3000);
  }
  function stop() {
    clearInterval(timer);
    clearTimeout(warmup);
    closeDocument();
    controller.abort();
  }
  function choose(view, project = state.project) {
    if (historyView(view) !== historyView(state.view)) state.sort = historyView(view) ? 1 : 0;
    state.view = view;
    state.index = -1;
    state.project = project;
    if (!project) state.kanban = false;
    collapsed.delete(project);
    state.sidebar = false;
    current = undefined;
    if (historyView(view)) {
      void load(archives.filter(a => !a.updated || Date.now() - a.updated > 60000));
    }
    publish(false);
  }

  function navigate({ home, focus }) {
    if (state.move || state.disk?.pending || state.disk?.confirm || state.collab?.busy || state.collab?.confirm ||
        state.searching || state.palette || state.themeIndex !== undefined) return false;
    closeDocument();
    const project = focus ? home : '';
    Object.assign(state, { home, help: false, expanded: false, disk: null, collab: null, tickets: null,
      host: '', query: '', filter: '', notice: '', confirmation: '', sort: 0 });
    collapsed.clear();
    choose(project ? 3 : 0, project);
    return true;
  }

  function mark(key) {
    if (!current || current.folder || current.archived) return;
    if (key === 'x' && !current.open && !current.marked) {
      state.notice = 'Only open sessions can be marked stopped';
      return;
    }
    try {
      if (key === 'u') {
        marks.priorities = cyclePriority(current.id);
        state.confirmation = 'Priority · ' + priorities[marks.priorities.get(current.id) || 0];
      } else {
        const name = key === 'x' ? 'stopped' : 'pins';
        marks[name] = toggleMark(name, current.id);
        if (key === 'x') state.confirmation = current.marked ? 'Cleared local stop' : 'Moved to Stopped here · agent unchanged';
        else state.confirmation = marks.pins.has(current.id) ? 'Pinned' : 'Unpinned';
      }
    } catch { state.notice = 'Could not save this preference'; }
  }

  function edit(field, key, text) {
    if (key === 'backspace' || key === 'delete') state[field] = [...state[field]].slice(0, -1).join('');
    else if (key === 'ctrl+u') state[field] = '';
    else if (text) state[field] += clean(text);
  }

  function closeThemes() {
    delete state.themeIndex;
    delete state.previewBackground;
  }

  function press(key, text = '', maxScroll = 0) {
    state.notice = '';
    state.confirmation = '';
    if (state.move) {
      if (state.move.busy) return;
      if (key === 'y') return void confirmMove(state.move);
      state.move = null;
      return publish();
    }
    if (state.palette) {
      if (key === 'escape' || key === 'ctrl+k') state.palette = false;
      else if (key === 'return') {
        const action = frame.commands[state.cursor];
        if (!action) return;
        state.palette = false;
        state.sidebar = false;
        if (action.project) return choose(state.view, action.project);
        return press(action.key);
      } else if (key === 'upArrow' || key === 'downArrow') {
        state.cursor += key === 'downArrow' ? 1 : -1;
      } else {
        edit('command', key, text);
        state.cursor = 0;
      }
      return publish();
    }
    if (state.searching) {
      if (key === 'escape' || key === 'return') {
        if (key === 'escape') state.query = state.previous;
        state.searching = false;
      } else edit('query', key, text);
      state.index = -1;
      return publish(false);
    }
    if (state.themeIndex !== undefined) {
      if (key === 'escape' || key === 'q' || key === 't' || key === 'T') {
        closeThemes();
      } else if (key === 'return') {
        const theme = activeTheme(state);
        try {
          const background = state.previewBackground;
          saveTheme(theme.id, background);
          Object.assign(state, { theme:theme.id, background });
          closeThemes();
          state.confirmation = 'Theme saved · ' + theme.name +
            (background ? ' · background ' + (background > 0 ? '+' : '') + background : '');
        } catch { state.notice = 'Save failed · Enter retry · Esc cancel'; }
      } else if (key === 'home') state.themeIndex = 0;
      else if (key === 'end') state.themeIndex = themes.length - 1;
      else if (key === '0') state.previewBackground = 0;
      else if (['leftArrow','rightArrow','h','l'].includes(key)) {
        const step = key === 'rightArrow' || key === 'l' ? 1 : -1;
        state.previewBackground = Math.max(-backgroundLimit, Math.min(backgroundLimit, state.previewBackground + step));
      } else {
        const next = ['downArrow','j','tab'].includes(key);
        if (!next && !['upArrow','k'].includes(key)) return;
        state.themeIndex = (state.themeIndex + (next ? 1 : -1) + themes.length) % themes.length;
      }
      return publish();
    }
    if ((key === 't' || key === 'T') && !state.disk?.confirm && !state.collab?.confirm &&
        !state.disk?.pending && !state.collab?.busy) {
      state.themeIndex = themes.indexOf(activeTheme(state));
      state.previewBackground = state.background;
      return publish();
    }
    if (key === 'q') return 'quit';
    if (key === 'a' && !state.help && !state.disk && !state.collab && !state.tickets && !state.sidebar) {
      if (!current || current.folder) state.notice = 'Select a session first.';
      else if (current.stale) state.notice = 'Machine offline. Refresh first.';
      else if (/^armed\b/.test(current.autoship || '')) state.notice = 'Hold autoship first.';
      else state.move = { row:current };
      return publish();
    }
    if (state.expanded && !state.help) {
      if (key === 'r') { void fetchDocument(current); return publish(); }
      // The Inbox page is a list: ↑↓ choose a message, Enter opens it, Esc goes back.
      if (state.page === 2 && state.document?.content) {
        const count = inboxEntries(state.document.content).length;
        const mail = state.mail ||= { index: 0, open: false };
        if (mail.open && ['escape', 'leftArrow', 'h', 'return'].includes(key)) {
          state.mail = { ...mail, open: false };
          state.scroll = Math.max(0, mail.index * 2 - 6);
          return publish();
        }
        const move = key === 'downArrow' || key === 'j' ? 1 : key === 'upArrow' || key === 'k' ? -1 : 0;
        if (!mail.open && count && move) {
          state.mail = { index: Math.min(count - 1, Math.max(0, mail.index + move)), open: false };
          state.scroll = Math.max(0, state.mail.index * 2 - 6);
          return publish();
        }
        if (!mail.open && count && (key === 'return' || key === 'l')) {
          state.mail = { ...mail, open: true };
          state.scroll = 0;
          return publish();
        }
      }
      if (key === 'tab' || key === 'rightArrow' || /^[1-6]$/.test(key) || key === 'i') {
        state.page = key === 'i' ? 2 : /^[1-6]$/.test(key) ? Number(key) - 1 : (state.page + 1) % pages.length;
        state.scroll = 0;
        state.mail = null;
        return publish();
      }
    }
    if (!state.disk && !state.collab && key === 'r') { countWorktrees(); measureDisk(); void reload(); return; }
    if (!state.disk && !state.collab && !state.tickets && key === '?') { state.help = !state.help; state.scroll = 0; return publish(); }
    const step = key === 'downArrow' || key === 'j' ? 1 : key === 'upArrow' || key === 'k' ? -1 :
      key === 'pageDown' ? 10 : key === 'pageUp' ? -10 : 0;
    if (state.collab) return collabKey(key, step);
    if (state.tickets) {
      if (key === 'escape' || key === 'leftArrow' || key === 'h' || key === 'o') state.tickets = null;
      else if (key === 'home' || key === 'end') state.tickets.index = key === 'home' ? 0 : frame.tickets.list.length - 1;
      else if (step) state.tickets.index = Math.max(0, state.tickets.index + step);
      else if (key === 'p') {
        const project = state.project ? '' : frame.tickets.list[state.tickets.index]?.project || '';
        state.tickets.index = 0;
        return choose(state.view, project);
      }
      return publish();
    }
    if (key === 'o' && !state.disk && !state.help && !state.expanded) {
      state.tickets = { index: 0 };
      state.sidebar = false;
      return publish();
    }
    if (key === 'i' && !state.disk && !state.help && !state.expanded) {
      state.rooms = rooms();
      state.collab = { key: state.rooms[0]?.key };
      return publish();
    }
    if (state.disk) return diskKey(key, step, maxScroll);
    if (key === 'd' && !state.help && !state.expanded) {
      state.disk = { machine: 0, index: 0 };
      state.scroll = 0;
      return publish();
    }
    const left = key === 'leftArrow' || key === 'h';
    const enter = key === 'return' || key === 'rightArrow' || key === 'l';
    if (state.expanded || state.help) {
      if (key === 'escape' || key === 'return' || left) {
        if (state.help) state.help = false;
        else closeDocument();
        state.scroll = 0;
      } else if (key === 'home') state.scroll = 0;
      else if (key === 'end') state.scroll = maxScroll;
      else state.scroll = Math.min(maxScroll, Math.max(0, state.scroll + step));
      return publish();
    }
    if ((key === 'b' && state.project && !state.race) ||
        (state.kanban && !state.sidebar && key === 'escape')) {
      state.sidebar = false;
      state.kanban = !state.kanban;
      if (current?.folder) current = current.rows[0];
      if (!state.kanban && current) collapsed.delete(current.project);
      return publish();
    }
    if (key === 'v' || (state.race && !state.sidebar && key === 'escape')) {
      state.sidebar = false;
      state.kanban = false;
      state.race = !state.race;
      if (current?.folder) current = current.rows[0];
      if (!state.race && current) collapsed.delete(current.project);
      return publish();
    }
    if (state.race && key === 'b') {
      state.paused = !state.paused;
      return publish();
    }
    if ((state.race || state.kanban) && key === 'z') return;
    if (key === 'g') {
      const home = state.home || state.project || current?.project || '';
      if (home) navigate({ home, focus: !state.project });
      return;
    }
    if (key === 'ctrl+k' || key === ':') {
      state.palette = true;
      state.command = '';
      state.cursor = 0;
      return publish();
    }
    if (state.sidebar) {
      if (key === 'end' || key === 'home') {
        state.nav = key === 'end' ? 'disk' : 0;
        return publish();
      }
      if (step) {
        const last = frame.view.nav.length;
        const position = state.nav === 'disk' ? last + 1 : state.nav === 'collab' ? last : state.nav;
        const next = position + step;
        state.nav = next > last ? 'disk' : next === last ? 'collab' : Math.max(0, next);
        return publish();
      }
      if (key === 'escape' || left) { state.sidebar = false; return publish(); }
      if (enter) {
        if (state.nav === 'collab') return press('i');
        if (state.nav === 'disk') return press('d');
        const item = frame.view.nav[state.nav];
        return choose(item.view ?? state.view, item.project ?? state.project);
      }
      if ([' ', 'x', 'u', 'z', 'p'].includes(key)) return;
    }
    if (state.kanban && (left || step || key === 'rightArrow' || key === 'l')) {
      const row = moveCard(frame.lanes,current,step ? 0 : left ? -1 : 1,step);
      state.index = frame.entries.indexOf(row);
      return publish(false);
    }
    if (left || (state.kanban && key === '0')) {
      state.sidebar = true;
      state.nav = state.view;
      return publish();
    }
    if (step) { state.index = Math.max(0, state.index + step); return publish(false); }
    if (key === 'home' || key === 'end') {
      state.index = key === 'home' ? 0 : frame.entries.length - 1;
      return publish(false);
    }
    if (enter) {
      if (current?.folder) {
        if (state.query.trim()) state.notice = 'Clear search to fold projects';
        else if (!collapsed.delete(current.project)) collapsed.add(current.project);
      } else {
        state.expanded = !!current;
        state.page = 0;
        if (current) void fetchDocument(current);
        state.scroll = 0;
      }
      return publish();
    }
    if (key === 'z') {
      if (state.query.trim()) { state.notice = 'Clear search to fold projects'; return publish(); }
      const projects = new Set(frame.view.list.map(r => r.project));
      const fold = [...projects].some(name => !collapsed.has(name));
      for (const name of projects) {
        if (fold) collapsed.add(name);
        else collapsed.delete(name);
      }
      state.index = 0;
      return publish(false);
    }
    if ([' ', 'x', 'u'].includes(key)) { mark(key); return publish(); }
    if (key === 's') { state.sort = (state.sort + 1) % sorts.length; return publish(); }
    if (key === 'tab') return choose((state.view + 1) % views.length);
    if (/^[1-8]$/.test(key)) return choose(Number(key) - 1);
    if (key === '/') { state.searching = true; state.previous = state.query; }
    else if (key === 'f') state.filter = cycle(filters, state.filter);
    else if (key === 'm') state.host = cycle(['', ...machines.map(s => s.name)], state.host);
    else if (key === 'p') return choose(state.view, state.project ? '' : current?.project || '');
    else if (key === 'escape') state.query = state.host = state.project = state.filter = '';
    else return;
    state.sidebar = false;
    state.index = -1;
    publish(false);
  }

  // The pointer can navigate and read. Never forward a tap into a prompt.
  function tap(action, maxScroll) {
    if (state.move || state.themeIndex !== undefined || state.palette || state.searching ||
        state.disk?.pending || state.disk?.confirm || state.collab?.busy || state.collab?.confirm) return;
    if (state.disk || state.collab || state.tickets || state.help) {
      if (['escape','upArrow','downArrow','tab'].includes(action.key)) press(action.key,'',maxScroll);
      return;
    }
    if (action.delta && !state.sidebar && !state.expanded) {
      if (state.kanban) return press(action.delta < 0 ? 'upArrow' : 'downArrow');
      state.index = Math.max(0,state.index + action.delta);
      return publish(false);
    }
    if (action.mail !== undefined) {
      if (!state.expanded || state.page !== 2) return;
      state.mail = { index: action.mail, open: true };
      state.scroll = 0;
      return publish();
    }
    if (action.entry !== undefined) {
      if (state.sidebar || state.expanded) return;
      const i = frame.entries.findIndex(item => item.id === action.entry);
      if (i < 0) return;
      state.index = i;
      publish(false);
      return press('return');
    }
    if (action.nav !== undefined) {
      if (!state.sidebar || state.expanded) return;
      state.nav = action.nav;
      return press('return');
    }
    if (state.race && !state.expanded && !state.sidebar && ['1','2','5'].includes(action.key)) state.race = false;
    return press(action.key,'',maxScroll);
  }

  publish();
  return {
    start, stop, reload, press, tap, navigate,
    snapshot: () => frame,
    subscribe(notify) { listeners.add(notify); return () => listeners.delete(notify); },
  };
}
