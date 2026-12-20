// The state of a session in the project browser is separate from individual
// note statuses. Moving a row never changes the work of the owning chat.
export const states = {
  'needs-you': ['Blocked',   '!'],
  inbox:       ['Unread',    '◆'],
  handoff:     ['Handoff',   '↗'],
  working:     ['Working',   '◐'],
  queued:      ['Queued',    '○'],
  done:        ['To ship',   '◒'],
  parked:      ['Parked',    'Ⅱ'],
  shipped:     ['On PR',     '✓'],
  dropped:     ['Dropped',   '×'],
  empty:       ['Empty',     '·'],
  stopped:     ['Stopped',   'Ⅱ'],
  archived:    ['Archived',  '▤'],
};
const order = Object.keys(states);
export const views = ['Open', 'Needs me', 'Pinned', 'All', 'In progress', 'Stopped', 'History', 'Archived'];
export const sorts = ['Priority', 'Recent', 'A–Z'];
export const filters = ['', 'working', 'queued', 'done', 'parked', 'inbox', 'handoff'];
export const historyView = view => view === 6 || view === 7;

export function sessions(sources, pins, stops = new Set(), priorities = new Map()) {
  return sources.flatMap(source => source.rows.map(row => {
    const id = source.name + (row.archived ? '/archive/' : '/') + row.slug;
    const tags = new Set(row.notes.map(n => n.status));
    if (row.unread) tags.add('inbox');
    if (row.handoff) tags.add('handoff');
    const status = order.find(k => tags.has(k)) || 'empty';
    const rank = order.indexOf(status);
    const marked = !row.archived && !['shipped', 'dropped'].includes(status) && stops.has(id);
    const stopped = !row.archived && (marked || status === 'parked' || status === 'empty');
    const completed = !row.archived && ['shipped', 'dropped'].includes(status);
    const open = !row.archived && !completed && !stopped;
    const focus = row.archived ? row.notes.at(-1) : status === 'shipped' ? row.notes.findLast(n => n.status === status) :
      row.notes.find(n => n.status === status) || row.notes.find(n => n.status === 'working') || row.notes.at(-1);
    const title = !row.archived && status === 'inbox' ? `${row.unread} unread in inbox` :
      focus?.text || row.surface || (row.handoff ? 'Ready for handoff' : 'No notes yet');
    const total = row.notes.filter(n => n.status !== 'dropped').length;
    const shipped = row.notes.filter(n => n.status === 'shipped').length;
    return {
      ...row, id, host: source.name, stale: !!source.error, pinned: pins.has(id),
      status, rank, title, priority: row.archived ? 0 : priorities.get(id) || 0, tags: [...tags], marked, stopped, completed, open,
      attention: open && (!!row.unread || tags.has('needs-you')),
      working: open && tags.has('working'), total, shipped, progress: shipped + '/' + total,
    };
  }));
}

function memberships(r) {
  return [r.open, r.attention, r.pinned && !r.archived, !r.archived,
    r.working, r.stopped, r.archived || r.completed, r.archived];
}

export function visible(rows, state, machines = []) {
  const terms = state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const counts = views.map(() => 0);
  // The masthead describes the workspace: every project, or in one project
  // that project and the projects working with it. Only the tab counts and
  // list follow the current search, machine and note filters.
  const totals = { open: 0, working: 0, attention: 0, projects: 0 };
  // The project columns are workspace-wide, even when the session list
  // is showing one machine, a search, or an archive-only tab.
  const projects = new Map();
  const pending = machines.some(host => !host.inventory);
  const stale = machines.some(host => host.inventoryError || host.error);
  const trees = name => machines.reduce((n,host) => n + (host.inventory?.counts.get(name) || 0),0);
  // Keep archived-only projects out of navigation once their last checkout
  // is gone. Their documents remain available through History and Archived.
  for (const host of machines) {
    for (const name of host.inventory?.projects || []) {
      if (trees(name) && !state.project) projects.set(name,0);
    }
  }
  // In one project, sessions of other projects that work with it show too: a
  // session that names one of this project's sessions (collab room, driver,
  // inbox, hand-off), or that one of them names.
  const linked = new Set();
  if (state.project) {
    const names = (r, link) => link === r.slug || link.startsWith(r.slug + '-');
    const mine = rows.filter(r => r.project === state.project);
    for (const r of rows) {
      if (r.project === state.project) continue;
      if (mine.some(m => (m.links || []).some(l => names(r, l)) || (r.links || []).some(l => names(m, l)))) linked.add(r.slug);
    }
  }
  const inScope = r => !state.project || r.project === state.project || linked.has(r.slug);
  const list = [];
  let allOpen = 0;
  for (const r of rows) {
    if (!r.archived && r.open) allOpen++;
    if (!r.archived && inScope(r)) {
      projects.set(r.project, (projects.get(r.project) || 0) + Number(r.open));
      if (r.open) totals.open++;
      if (r.working) totals.working++;
      if (r.attention) totals.attention++;
    }
    if (state.host && r.host !== state.host) continue;
    if (state.filter && !r.tags.includes(state.filter)) continue;
    if (terms.length) {
      const text = [r.host, r.slug, r.project, r.surface, r.driver, ...r.tags.map(k => states[k][0]),
        ...r.notes.flatMap(n => [n.text, n.reason, n.pr && '#' + n.pr])].join(' ').toLowerCase();
      if (!terms.every(term => text.includes(term))) continue;
    }
    const inView = memberships(r);
    const scoped = inScope(r);
    if (scoped) inView.forEach((yes, i) => { if (yes) counts[i]++; });
    if (inView[state.view] && scoped) list.push(r);
  }
  const recent = (a, b) => b.updated - a.updated || a.id.localeCompare(b.id);
  list.sort((a, b) => {
    if (state.sort === 2) return a.project.localeCompare(b.project) || a.slug.localeCompare(b.slug);
    if (state.sort === 1) return recent(a, b);
    return b.pinned - a.pinned || (a.priority || 4) - (b.priority || 4) ||
      Number(b.status === 'working') - Number(a.status === 'working') ||
      a.rank - b.rank || recent(a, b);
  });
  totals.projects = projects.size;
  if (state.project && !projects.has(state.project)) projects.set(state.project, 0);
  const folders = [...projects].sort(([a], [b]) => a.localeCompare(b));
  const packageTimes = new Map();
  for (const host of machines) {
    for (const [name,time] of host.inventory?.packages || []) {
      if (time > (packageTimes.get(name) || 0)) packageTimes.set(name,time);
    }
  }
  const projectRows = folders.map(([project,count]) => ({label:project, project, count, trees:trees(project), packageTime:packageTimes.get(project)}));
  const nav = [...views.map((label, view) => ({ label, view, count: counts[view] })),
    { label: 'All projects', project: '', count: allOpen,
      trees: machines.reduce((n,host) => n + [...(host.inventory?.counts?.values?.() || [])].reduce((a,b) => a + b, 0), 0) },
    ...projectRows];
  return { list, counts, totals, folders, nav, pending, stale, packageTimes, scope: state.project || '' };
}

// Keep the flat list intact for CLI consumers. Only the interactive view
// interleaves focusable project folders with their children.
export function tree(list, collapsed) {
  const groups = new Map();
  for (const row of list) {
    if (!groups.has(row.project)) groups.set(row.project, []);
    groups.get(row.project).push(row);
  }
  return [...groups].flatMap(([project, rows]) => {
    const folded = collapsed.has(project);
    const folder = { id: 'folder:' + project, folder: true, project, rows, folded };
    return folded ? [folder] : [folder, ...rows];
  });
}

export function queue(row) {
  return [...row.notes].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) ||
    (a.status === 'shipped' ? b.n - a.n : a.n - b.n));
}

export const boardColumns = [
  ['Queued','violet','○'], ['Working','blue','◐'], ['Needs me','pink','!'],
  ['To ship','yellow','◒'], ['Finished','green','✓'], ['Stopped','muted','Ⅱ'],
];

function stage(row) {
  if (row.archived || row.completed) return 4;
  if (row.stopped) return 5;
  if (row.attention || row.handoff) return 2;
  if (row.working) return 1;
  return row.status === 'done' ? 3 : 0;
}

// Keep the existing sort within each column. The selection still uses the
// workspace's stable machine/session ID, even when a refresh moves a card.
export function groupCards(list) {
  const lanes = boardColumns.map(([title,tone,icon]) => ({title,tone,icon,rows:[]}));
  for (const row of list) lanes[stage(row)].rows.push(row);
  return lanes.filter(lane => lane.rows.length);
}

export function moveCard(lanes, current, horizontal, vertical) {
  const column = lanes.findIndex(lane => lane.rows.includes(current));
  if (column < 0) return current;
  const next = lanes[(column+horizontal+lanes.length)%lanes.length];
  const index = lanes[column].rows.indexOf(current) + vertical;
  return next.rows[Math.max(0,Math.min(index,next.rows.length-1))];
}
