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

export function visible(rows, state) {
  const terms = state.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const counts = views.map(() => 0);
  // The masthead describes the workspace. Only the sidebar and list
  // follow the current search, machine, project and note filters.
  const totals = { open: 0, working: 0, attention: 0, projects: 0 };
  const allProjects = new Set();
  const projects = new Map();
  const list = [];
  for (const r of rows) {
    if (!r.archived) {
      allProjects.add(r.project);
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
    const scoped = !state.project || state.project === r.project;
    if (scoped) inView.forEach((yes, i) => { if (yes) counts[i]++; });
    if (inView[state.view]) {
      projects.set(r.project, (projects.get(r.project) || 0) + 1);
      if (scoped) list.push(r);
    }
  }
  const recent = (a, b) => b.updated - a.updated || a.id.localeCompare(b.id);
  list.sort((a, b) => {
    if (state.sort === 2) return a.project.localeCompare(b.project) || a.slug.localeCompare(b.slug);
    if (state.sort === 1) return recent(a, b);
    return b.pinned - a.pinned || (a.priority || 4) - (b.priority || 4) ||
      Number(b.status === 'working') - Number(a.status === 'working') ||
      a.rank - b.rank || recent(a, b);
  });
  if (state.project && !projects.has(state.project)) projects.set(state.project, 0);
  const folders = [...projects].sort(([a], [b]) => a.localeCompare(b));
  const nav = [...views.map((label, view) => ({ label, view, count: counts[view] })),
    { label: 'All projects', project: '', count: folders.reduce((n, [, size]) => n + size, 0) },
    ...folders.map(([project, count]) => ({ label: project, project, count }))];
  totals.projects = allProjects.size;
  return { list, counts, totals, folders, nav };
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
