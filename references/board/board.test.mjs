import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc, summary } from '../sessions.mjs';
import { sources } from './sources.mjs';
import { sessions, tree, visible } from './model.mjs';
import { createElement } from 'react';
import { renderToString } from 'ink';
import stringWidth from 'string-width';
import { stripVTControlCharacters } from 'node:util';
import { Dashboard, viewport } from './view.mjs';
import { createWorkspace } from './workspace.mjs';

function screen(state, peers, view, columns, rows) {
  const entries = view.entries || view.list;
  const data = { state, peers, view, entries, current: entries[state.index] };
  return renderToString(createElement(Dashboard, { data, columns, rows }), { columns }).split('\n');
}

const doc = `# rapid/tram
**Surface:**
**Repo:** /home/example/work/shop
**Autoship:** held
## Notes

- [x] [11:01] Add cart
  - → PR #42 https://github.com/example/shop/pull/42
- [!] [11:03] Tax display
  - waiting on: Include delivery?
  - internal: private
- [~] Make invoice
- [-] Remove footer

## Inbox

- [ ] private message
`;
const row = summary('tram', doc, 1000);
const state = { view: 0, index: 0, sort: 0, query: '', scroll: 0 };
const machines = [{ name: 'desk', rows: [row] }, { name: 'laptop', rows: [row], error: 'Offline' }];
const rows = sessions(machines, new Set(['laptop/tram']));

test('session summary shares page statuses but excludes private details and inbox bodies', () => {
  assert.equal(row.project, 'shop');
  assert.equal(row.surface, undefined);
  assert.equal(row.unread, 1);
  assert.equal(row.notes[0].pr, 42);
  assert.equal(row.notes[1].reason, 'waiting on: Include delivery?');
  assert.doesNotMatch(JSON.stringify(row), /private|\/home/);
  assert.equal(summary('scratch', '## Notes\n- [ ] task', 0), null);
  assert.equal(summary('ended', doc + '\n**Ended:** today', 0), null);
});

test('a late blocker remains visible beyond the page cap', () => {
  const text = '# rapid/jet\n## Notes\n' + '- [x] Done\n'.repeat(500) + '- [!] Decision';
  assert.equal(parseDoc('jet', text).notes.length, 500);
  assert.equal(summary('jet', text, 0).notes.at(-1).status, 'needs-you');
});

test('the same slug on two machines can be pinned and searched separately', () => {
  const { list, counts } = visible(rows, state);
  assert.deepEqual(counts, [2, 2, 1, 2, 2, 0, 0, 0]);
  assert.equal(list[0].id, 'laptop/tram');
  assert.equal(list[0].progress, '1/3');
  assert.equal(list[0].stale, true);
  assert.equal(list[1].status, 'needs-you');
  assert.equal(visible(rows, { ...state, query: 'DESK #42 delivery', filter: 'working' }).list.length, 1);
  assert.equal(visible(rows, { ...state, host: 'desk', view: 2 }).list.length, 0);
});

test('handoffs and inbox items stay open. Parked and empty queues are stopped', () => {
  const tasks = ['', '- [x] Sent', '- [p] Later', '- [c] Ready', '- [ ] Next', '## Inbox\n- [ ] Read me'];
  const data = tasks.map((body, i) => summary('s' + i, '# rapid/example\n## Notes\n' + body, i));
  data.push(summary('seed', '**Handoff:** pending\n## Notes\nA plan', 10));
  const result = visible(sessions([{ name: 'local', rows: data }], new Set()), state);
  assert.deepEqual(result.counts, [4, 1, 0, 7, 0, 2, 1, 0]);
});

test('SSH destinations are explicit and cannot be options', () => {
  assert.throws(() => sources({}, { hosts: ['-x'] }));
  assert.throws(() => sources({}, { hosts: ['two words'] }));
  assert.equal(sources({ boardHosts: ['desk'] }, { local: true }).length, 1);
  assert.equal(sources({}, { hosts: ['desk', 'desk'] }).length, 2);
});

test('wide and phone-size screens contain notes and control characters', () => {
  const view = visible(rows, state);
  view.list[0] = { ...view.list[0], title: '🛒 \x1b[2J' };
  for (const columns of [36, 55, 80, 110, 150]) {
    const lines = screen(state, machines, view, columns, 16);
    assert.equal(lines.length, 16);
    assert.doesNotMatch(lines.join(''), /\x1b\[2J/);
    assert.ok(lines.every(line => stringWidth(line) <= columns));
    assert.match(lines.join(''), /laptop/);
  }
  assert.match(screen({ ...state, expanded: true }, machines, view, 80, 24).join(''), /Include delivery/);
});

test('identify a Rex chat with no inherited pane ID without guessing among peers', async () => {
  const { matchChat } = await import('./rex.mjs');
  const agent = { block: 'chat', foreground: { name: 'codex', cwd: '/project' } };
  const shell = { block: 'shell', foreground: { name: 'zsh', cwd: '/project' } };
  const nested = { block: 'outer', foreground: { name: 'tmux', pid: 123 } };
  assert.equal(matchChat([shell, agent, nested], '/project', []), 'chat');
  assert.equal(matchChat([shell, agent, nested], '/project', [123]), 'outer');
  assert.equal(matchChat([shell, agent], '/elsewhere', []), undefined);
  assert.throws(() => matchChat([agent, { ...agent, block: 'peer' }], '/project', []), /More than one/);
});

test('folders group machines, fold independently and keep the flat list intact', () => {
  const view = visible(rows, state);
  assert.deepEqual(view.folders, [['shop', 2]]);
  assert.equal(view.nav.at(-1).project, 'shop');
  const collapsed = tree(view.list, new Set(['shop']));
  assert.deepEqual(collapsed.map(r => r.id), ['folder:shop']);
  assert.deepEqual(tree(view.list, new Set()).map(r => r.id), ['folder:shop', 'laptop/tram', 'desk/tram']);
  assert.equal(view.list.length, 2);
  assert.equal(summary('tram', doc.replace('/home/example/work/shop', '/home/worktrees/shop/tram'), 1).project, 'shop');
  assert.equal(summary('tram', doc.replace('/home/example/work/shop', 'n/a (see /other/shop)'), 1).project, 'No project');
});

test('local stops do not alter notes or apply to archives and finished sessions', () => {
  const archived = summary('tram', doc + '\n**Ended:** today', 20, true);
  const shipped = summary('old', '# rapid/old\n## Notes\n- [x] Sent', 10);
  const data = sessions([{ name: 'desk', rows: [row, archived, shipped] }], new Set(['desk/tram']),
    new Set(['desk/tram', 'desk/old']));
  const ids = view => visible(data, { ...state, view }).list.map(r => r.id);
  assert.deepEqual(ids(0), []);
  assert.deepEqual(ids(4), []);
  assert.deepEqual(ids(5), ['desk/tram']);
  assert.deepEqual(ids(6).sort(), ['desk/archive/tram', 'desk/old']);
  assert.deepEqual(ids(7), ['desk/archive/tram']);
  assert.equal(data[1].pinned, false);
  assert.equal(data[1].ended, 'today');
  assert.equal(row.notes[2].status, 'working');
  assert.equal(sessions(machines, new Set())[0].working, true);
});

test('Rex split shows project navigation, a folder, a task title and one footer', () => {
  const view = visible(rows, state);
  view.entries = tree(view.list, new Set());
  const lines = screen({ ...state, index: 1 }, machines, view, 80, 46).map(stripVTControlCharacters);
  assert.equal(lines.length, 46);
  assert.ok(lines.every(line => stringWidth(line) <= 80));
  const text = lines.join('\n');
  for (const word of ['/rapid dash', 'In progress', 'Stopped', 'History', 'Archived', 'Projects', 'shop', 'Tax display']) {
    assert.ok(text.includes(word), word);
  }
  assert.equal(lines.filter(l => l.includes('retry')).length, 1);
  const drawer = screen({ ...state, sidebar: true, nav: 7 }, machines, view, 45, 16).map(stripVTControlCharacters);
  assert.match(drawer.join('\n'), /› 8 Archived/);
});

test('the palette narrows actions, opens the selected view and respects search focus', () => {
  const app = createWorkspace(machines);
  app.press('ctrl+k');
  app.press('paste', 'Needs me');
  const data = app.snapshot();
  assert.equal(data.commands.length, 1);
  const output = renderToString(createElement(Dashboard, { data, columns: 39, rows: 24 }), { columns: 39 });
  assert.match(output, /Actions/);
  assert.match(output, /Needs me/);
  app.press('return');
  assert.equal(app.snapshot().state.view, 1);
  app.press('/');
  app.press('q', 'q');
  assert.equal(app.snapshot().state.query, 'q');
  app.press('escape');
  assert.equal(app.snapshot().state.query, '');
  assert.equal(app.press('q'), 'quit');
});

test('manual priorities rank below pins and do not cross machines or archives', () => {
  const priorities = new Map([['laptop/tram', 1], ['desk/tram', 2]]);
  const list = sessions(machines, new Set(), new Set(), priorities);
  assert.equal(visible(list, state).list[0].id, 'laptop/tram');
  const pinned = sessions(machines, new Set(['desk/tram']), new Set(), priorities);
  assert.equal(visible(pinned, state).list[0].id, 'desk/tram');
  const history = sessions([{ name: 'laptop', rows: [{ ...row, archived: true }] }], new Set(), new Set(), priorities);
  assert.equal(history[0].priority, 0);
});

test('a scrolled viewport keeps the selected two-line session and its folder visible', () => {
  const entries = tree(Array.from({ length: 60 }, (_, i) => ({ ...rows[0], id: String(i) })), new Set());
  let offset = 0;
  for (const index of [1, 2, 10, 59, 60, 30, 2, 0]) {
    const { items, top } = viewport(entries, index, 9, offset);
    assert.ok(items[0].row.folder);
    assert.ok(items.some(item => item.row.id === entries[index].id));
    assert.ok(items.every(item => item.y >= top && item.y + item.size <= top + 9));
    offset = top;
  }
});

test('disk view lists machine totals and never starts cleanup from a remote selection', () => {
  const local = { ...machines[0], local: true, disk: { kb: 12582912, projects: [{ name: 'shop', kb: 12582912 }] } };
  const remote = { name: 'laptop', rows: [], disk: { kb: 0, projects: [{ name: 'shop', kb: 0 }] } };
  const app = createWorkspace([local, remote]);
  app.press('d');
  const output = renderToString(createElement(Dashboard, { data: app.snapshot(), columns: 80, rows: 24 }), { columns: 80 });
  assert.match(output, /12.0 GB/);
  assert.match(output, /shop/);
  app.press('tab');
  app.press('return');
  assert.equal(app.snapshot().state.disk.machine, 1);
  assert.equal(app.snapshot().state.disk.pending, undefined);
  app.press('escape');
  assert.equal(app.snapshot().state.disk, null);
  app.stop();
});

test('compact header and fixed Storage shortcut keep the detailed local total available', () => {
  const local = { ...machines[0], local: true, disk: { kb: 12281964, projects: [] } };
  const app = createWorkspace([local]);
  const draw = columns => stripVTControlCharacters(renderToString(createElement(Dashboard,
    { data: app.snapshot(), columns, rows: 16 }), { columns }));
  assert.match(draw(80), /desk 12G/);
  assert.match(draw(80), /d Storage & cleanup/);
  app.press('leftArrow');
  app.press('end');
  assert.match(draw(45), /› d Storage & cleanup/);
  app.press('return');
  assert.match(draw(45), /11.7 GB/);
  app.press('escape');
  app.press('upArrow');
  assert.equal(app.snapshot().state.nav, 'collab');
  app.press('return');
  assert.match(draw(45), /Collab/);
  assert.match(draw(45), /2  Send the link to one friend/);
  assert.match(draw(45), /say “Rapid disconnect”/);
  app.press('escape');
  app.press('upArrow');
  assert.equal(app.snapshot().state.nav, app.snapshot().view.nav.length - 1);
  app.stop();
});

test('project startup works before the first session and respects edits', () => {
  const ui = createWorkspace([], 3, { home: 'studio', focus: true });
  assert.equal(ui.snapshot().state.project, 'studio');
  ui.press('g');
  assert.equal(ui.snapshot().state.view, 0);
  ui.press('g');
  assert.equal(ui.snapshot().state.project, 'studio');
  ui.press('/');
  assert.equal(ui.navigate({home:'other', focus:true}), false);
  assert.equal(ui.snapshot().state.project, 'studio');
});

test('in one project the header counts that project, whatever the search or filter', () => {
  const other = { ...row, project: 'finished', slug: 'old', notes: [{status:'shipped', text:'Closed'}], unread:0 };
  const work = sessions([...machines, { name:'mini', rows:[other, { ...row, project:'past', archived:true }] }], new Set());
  const scoped = { ...state, project:'finished', view:3 };
  for (const filters of [{}, {query:'nothing here'}, {host:'mini'}, {filter:'working'}]) {
    const selection = { ...scoped, ...filters };
    const view = visible(work, selection);
    assert.deepEqual(view.totals, {open:0, working:0, attention:0, projects:1});
    assert.equal(view.counts[0], 0);
    assert.ok(view.list.every(item => item.project === 'finished'));
    const output = screen(selection, machines, view, 80, 36).map(stripVTControlCharacters).join('\n');
    assert.match(output, /0 open\s+0 in progress\s+0 need you/);
    assert.match(output, /Filtered sessions/);
  }
});

test('tabs reuse unchanged rows and refresh when their source changes', () => {
  const local = {name:'desk', rows:[row]};
  const ui = createWorkspace([local]);
  const first = ui.snapshot();
  ui.press('2');
  ui.press('1');
  assert.equal(ui.snapshot().entries, first.entries);
  ui.press('downArrow');
  assert.equal(ui.snapshot().view, first.view);
  local.rows = [];
  ui.press('1');
  assert.equal(ui.snapshot().entries.length, 0);
});

test('incremental reader notices edits, additions, replacements and removals', async t => {
  const { localReader, snapshot } = await import('../sessions.mjs');
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'dash-reader-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const read = localReader();
  const file = join(dir,'tram.md');
  fs.writeFileSync(file, doc);
  const first = await read(undefined,dir);
  assert.equal((await read(undefined,dir)).rows, first.rows);
  fs.appendFileSync(file, '\nMore\n');
  assert.notEqual((await read(undefined,dir)).rows, first.rows);
  const replacement = join(dir,'other.md');
  fs.writeFileSync(replacement, doc.replace('Make invoice','Send invoice'));
  assert.deepEqual(await read(undefined,dir), snapshot(dir));
  fs.renameSync(replacement,file);
  assert.deepEqual(await read(undefined,dir), snapshot(dir));
  fs.unlinkSync(file);
  assert.deepEqual((await read(undefined,dir)).rows, []);
});

test('only the document reader displays details and inbox text', async () => {
  const { sessionPages } = await import('./session-view.mjs');
  const view = visible(rows, state);
  const expanded = { ...state, expanded:true, document:{content:sessionPages(doc)} };
  const page = n => screen({...expanded, page:n}, machines, view, 80, 36).map(stripVTControlCharacters).join('\n');
  assert.match(page(1), /internal: private/);
  assert.match(page(2), /1 unread/);
  assert.match(page(2), /private message/);
  const opened = screen({...expanded, page:2, mail:{index:0, open:true}}, machines, view, 80, 36).map(stripVTControlCharacters).join('\n');
  assert.match(opened, /Esc {2}back to the inbox/);
  assert.match(page(5), /## Inbox/);
  assert.doesNotMatch(JSON.stringify(rows), /private message/);
});

test('document reader cannot follow paths or symlinks', async t => {
  const { readSessionDocument } = await import('../sessions.mjs');
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'dash-doc-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  fs.writeFileSync(join(dir,'tram.md'),doc);
  fs.symlinkSync('tram.md',join(dir,'link.md'));
  assert.equal(await readSessionDocument('tram',false,dir),doc);
  for (const slug of ['../tram','link']) await assert.rejects(readSessionDocument(slug,false,dir));
});

test('archive requires confirmation and cancels without changing the selection', () => {
  const ui = createWorkspace([{name:'desk',local:true,rows:[row]}]);
  ui.press('a');
  assert.equal(ui.snapshot().state.move.row.id, 'desk/tram');
  assert.equal(ui.navigate({home:'other',focus:true}),false);
  ui.press('escape');
  assert.equal(ui.snapshot().state.move, null);
  assert.equal(ui.snapshot().current.slug, 'tram');
  ui.stop();
});

test('archive and restore preserve notes, reject stale revisions and refuse collisions', async t => {
  const { moveDocument } = await import('./manage.mjs');
  const { snapshot } = await import('../sessions.mjs');
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'dash-move-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const path = join(dir,'tram.md');
  fs.writeFileSync(path,doc);
  const target = snapshot(dir).rows[0];
  assert.throws(() => moveDocument(dir,{...target, updated:0}));
  assert.throws(() => moveDocument(dir,{...target, slug:'../tram'}));
  moveDocument(dir,target);
  const archived = snapshot(dir,true).rows[0];
  fs.writeFileSync(path,'preserve me');
  assert.throws(() => moveDocument(dir,archived));
  assert.equal(fs.readFileSync(path,'utf8'),'preserve me');
  fs.unlinkSync(path);
  moveDocument(dir,archived);
  assert.equal(fs.readFileSync(path,'utf8'),doc);
});

test('theme preview is reversible, scoped to the viewer and persisted only on Enter', async t => {
  const { activeTheme, themes } = await import('./themes.mjs');
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'dash-themes-'));
  const previous = process.env.RAPID_HOME;
  process.env.RAPID_HOME = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.RAPID_HOME;
    else process.env.RAPID_HOME = previous;
    fs.rmSync(dir, {recursive:true, force:true});
  });
  const app = createWorkspace(machines);
  const selected = app.snapshot().current.id;
  const theme = () => activeTheme(app.snapshot().state).id;
  assert.equal(theme(), 'rapid');
  app.press('t');
  app.press('upArrow');
  assert.equal(theme(), 'ocean');
  assert.equal(app.navigate({home:'other',focus:true}),false);
  app.press('escape');
  assert.equal(theme(), 'rapid');
  assert.equal(fs.existsSync(join(dir,'board-theme.json')),false);
  app.press('T');
  for (const palette of themes) {
    assert.equal(theme(), palette.id);
    for (const [columns,rows] of [[35,12],[80,40]]) {
      const text = stripVTControlCharacters(renderToString(createElement(Dashboard,
        {data:app.snapshot(), columns, rows}), {columns}));
      assert.ok(text.includes('Color theme'));
      assert.ok(text.includes(palette.name));
      assert.equal(text.split('\n').length, rows);
    }
    app.press('downArrow');
  }
  app.press('downArrow');
  app.press('return');
  assert.equal(app.snapshot().current.id, selected);
  assert.equal(createWorkspace([]).snapshot().state.theme,'midnight');
  app.press('/');
  app.press('t','t');
  assert.equal(app.snapshot().state.query,'t');
  assert.equal(app.snapshot().state.themeIndex,undefined);
  fs.writeFileSync(join(dir,'board-theme.json'),'["unknown"]');
  assert.equal(createWorkspace([]).snapshot().state.theme,'rapid');
  app.stop();
});

test('background slider previews live, cancels cleanly and saves with the theme', async t => {
  const { displayTheme } = await import('./themes.mjs');
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = fs.mkdtempSync(join(tmpdir(), 'dash-background-'));
  const previous = process.env.RAPID_HOME;
  process.env.RAPID_HOME = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.RAPID_HOME;
    else process.env.RAPID_HOME = previous;
    fs.rmSync(dir, {recursive:true, force:true});
  });
  const file = join(dir,'board-theme.json');
  const stored = () => JSON.parse(fs.readFileSync(file,'utf8'));
  // Preferences saved before the slider existed keep the original colors.
  fs.writeFileSync(file,'["tokyo-night"]');
  const app = createWorkspace(machines);
  const page = () => displayTheme(app.snapshot().state).colors.page;
  assert.equal(page(),'#191a2b');
  app.press('t');
  app.press('rightArrow');
  assert.notEqual(page(),'#191a2b');
  app.press('escape');
  assert.equal(page(),'#191a2b');
  assert.deepEqual(stored(),['tokyo-night']);
  app.press('t');
  for (let i = 0; i < 9; i++) app.press('leftArrow');
  assert.equal(app.snapshot().state.previewBackground,-4);
  for (const [columns,rows] of [[30,9],[35,12],[45,20],[80,40]]) {
    const text = stripVTControlCharacters(renderToString(createElement(Dashboard,
      {data:app.snapshot(), columns, rows}), {columns}));
    assert.match(text,/Background\s+●───┼──── -4/);
    assert.ok(text.includes('Tokyo Night'));
    assert.equal(text.split('\n').length, rows);
  }
  app.press('return');
  assert.deepEqual(stored(),['tokyo-night',-4]);
  assert.equal(displayTheme(createWorkspace([]).snapshot().state).colors.page,page());
  app.press('t');
  app.press('0');
  app.press('return');
  assert.deepEqual(stored(),['tokyo-night']);
  for (const bad of ['["tokyo-night",99]','["tokyo-night","2"]','{}']) {
    fs.writeFileSync(file,bad);
    assert.equal(createWorkspace([]).snapshot().state.background,0);
  }
  app.stop();
});

test('every theme stays readable and distinct at every background step', async () => {
  const { contrast, themes, themeTokens, withBackground } = await import('./themes.mjs');
  const surfaces = ['page','rail','band','selected'];
  for (const theme of themes) {
    assert.equal(withBackground(theme,0),theme);
    let last = 0;
    for (let level = -4; level <= 4; level++) {
      const shown = withBackground(theme,level);
      const { c, statusColors, badgeColors, storage } = themeTokens(shown);
      const at = theme.id + ' ' + level;
      const brightness = contrast(c.page,'#000000');
      assert.ok(brightness > last, at + ' gets lighter');
      last = brightness;
      for (const [name,color] of [...Object.entries(c),...(level ? [['storage',storage]] : [])]) {
        if (surfaces.includes(name) || name === 'border') continue;
        for (const surface of surfaces) assert.ok(contrast(color,c[surface]) >= 4.5, [at,name,surface].join(' '));
      }
      for (const [status,color] of Object.entries(statusColors)) {
        assert.ok(contrast(color,badgeColors[status]) >= 4.5, [at,status,'badge'].join(' '));
      }
      assert.ok(contrast(c.selected,c.rail) >= 1.08, at + ' selection ' + contrast(c.selected,c.rail));
      if (level < 0 !== (theme.id === 'paper') && level) assert.equal(c.accent,theme.colors.accent);
    }
  }
});

test('racetrack uses note signals, keeps selection, and never sends checkout paths', async () => {
  const { condition, circuit } = await import('./race.mjs');
  const car = summary('run', '# rapid/run\n**Worktree:** /private/example/run\n## Notes\n- [~] Active', 1);
  assert.equal(car.worktree,'run');
  assert.ok(!JSON.stringify(car).includes('/private/'));
  const help = summary('pit', '# rapid/pit\n**Worktree:** ~/worktrees/repo/pit\n## Notes\n- [!] Decision\n- [~] Active', 2);
  const app = createWorkspace([{name:'garage',local:true,rows:[car,help]}]);
  const id = app.snapshot().current.id;
  app.press('v');
  const data = app.snapshot();
  assert.equal(data.current.id,id);
  assert.deepEqual(data.entries.map(row => condition(row)[0]),['▶','!']);
  assert.equal(condition({...data.current,stale:true})[0],'?');
  assert.equal(condition({...data.current,worktree:undefined})[1],'No tree');
  for (const [columns,rows] of [[30,9],[45,22],[118,46]]) {
    const text = stripVTControlCharacters(renderToString(createElement(Dashboard,
      {data,columns,rows}),{columns}));
    assert.equal(text.split('\n').length,rows);
    assert.ok(text.includes('! Help'));
    if (rows > 10) assert.ok(text.includes('PIT LANE'));
  }
  app.press('b');
  assert.ok(app.snapshot().state.paused);
  app.press('downArrow');
  app.press('escape');
  assert.equal(app.snapshot().current.slug,'pit');
  assert.equal(app.snapshot().state.race,false);
  app.stop();
  const path = circuit(40,12);
  assert.equal(new Set(path.map(([x,y]) => x+','+y)).size,path.length);
  assert.ok(path.every(([x,y]) => x >= 0 && x+4 <= 40 && y >= 0 && y < 12));
});

test('project totals are independent of session tabs, history and filters', () => {
  const hosts = [3, 1].map(n => ({inventory:{projects:['shop'],counts:new Map([['shop',n]])}}));
  const work = [...rows, {...rows[0], project:'other', open:false, completed:true},
    {...rows[0], archived:true, open:false}];
  for (let view = 0; view < 8; view++) {
    const data = visible(work,{...state,view,query:'no match',host:'desk',project:'other'},hosts);
    assert.deepEqual(data.list,[]);
    // In one project the list holds All projects (global counts) and that project only.
    assert.deepEqual(data.nav.slice(8).map(p => [p.project,p.count,p.trees]),
      [['',2,4],['other',0,0]]);
    assert.deepEqual(visible(work,{...state,view,query:'no match',host:'desk'},hosts).nav.slice(8).map(p => [p.project,p.count,p.trees]),
      [['',2,4],['other',0,0],['shop',2,4]]);
  }
  assert.equal(visible(work,state,[{}]).pending,true);
  hosts[0].inventoryError = true;
  assert.equal(visible(work,state,hosts).stale,true);
});

test('inventory counts only linked checkouts with a matching Git registration', async t => {
  const { inventory } = await import('./worktrees.mjs');
  const fs = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = fs.mkdtempSync(join(tmpdir(),'rapid-inventory-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const root = join(dir,'trees');
  const developer = join(dir,'Developer');
  const git = join(developer,'shop','.git');
  const sessions = join(dir,'sessions');
  fs.mkdirSync(sessions);
  fs.writeFileSync(join(sessions,'shop.md'),'**Repo:** '+join(developer,'shop'));
  for (const id of ['live','missing','reused']) {
    const registration = join(git,'worktrees',id);
    const tree = join(root,'shop',id);
    fs.mkdirSync(registration,{recursive:true});
    fs.writeFileSync(join(registration,'gitdir'),join(tree,'.git'));
    fs.writeFileSync(join(registration,'commondir'),'../..');
    if (id === 'missing') continue;
    fs.mkdirSync(tree,{recursive:true});
    fs.writeFileSync(join(tree,'.git'),'gitdir: '+(id === 'live' ? registration : join(dir,'other')));
  }
  assert.deepEqual(inventory(sessions,root,developer).counts,[['shop',1]]);
});

test('phone tabs switch views, preserve project scope and leave prompts alone', async () => {
  const { layout } = await import('./view.mjs');
  const app = createWorkspace(machines,3,{home:'shop',focus:true});
  const tabs = (width=39) => layout(app.snapshot(),width,24).tabs;
  assert.deepEqual(tabs().map(([key]) => key),['1','2','5','v','leftArrow']);
  assert.equal(tabs(69).length,0);
  for (const columns of [30,39,45,68]) {
    const lines = stripVTControlCharacters(renderToString(createElement(Dashboard,
      {data:app.snapshot(),columns,rows:24}),{columns})).split('\n');
    assert.equal(lines.length,24);
    assert.match(lines.at(-1),/Open.*Race.*Menu/);
    assert.ok(lines.every(line => stringWidth(line) <= columns));
  }
  app.tap({key:'v'});
  assert.equal(app.snapshot().state.race,true);
  app.tap({key:'5'});
  assert.equal(app.snapshot().state.race,false);
  assert.equal(app.snapshot().state.view,4);
  assert.equal(app.snapshot().state.project,'shop');
  app.tap({key:'leftArrow'});
  app.tap({nav:1});
  assert.equal(app.snapshot().state.view,1);
  app.press('/');
  assert.equal(tabs().length,0);
  app.tap({key:'5'});
  assert.equal(app.snapshot().state.view,1);
  app.press('escape');
  app.press('t');
  assert.equal(tabs().length,0);
  app.stop();
});

test('phone pointer reader handles split reports and ignores releases and pasted clicks', async () => {
  const { pointerReader } = await import('./mobile.mjs');
  const hits = [];
  const read = pointerReader((...event) => hits.push(event));
  read('\x1b[<0;');
  read('5;24M\x1b[<0;5;24m');
  read('\x1b[200~\x1b[<0;7;2M');
  read('\x1b[201~\x1b[<65;9;3M');
  assert.deepEqual(hits,[[0,4,23],[65,8,2]]);
});

test('package dates prefer lockfiles, support nested apps and ignore vendored records', async () => {
  const { packagePaths } = await import('./packages.mjs');
  const swift = 'App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved';
  const paths = ['package.json','app/package.json','pnpm-lock.yaml','node_modules/demo/package-lock.json',
    swift,'Vendor/demo/Package.swift','server/requirements.txt','lib/Cargo.toml','README.md'];
  assert.deepEqual(packagePaths(paths).sort(),[swift,'pnpm-lock.yaml','server/requirements.txt','lib/Cargo.toml'].sort());
  assert.deepEqual(packagePaths(['web/package.json']),['web/package.json']);
  assert.deepEqual(packagePaths(['README.md']),[]);
});

test('project package age uses the newest known machine and keeps unknown dates distinct', async () => {
  const { packageAge } = await import('./view.mjs');
  const now = Date.UTC(2026,11,17);
  const day = 86400000;
  const hosts = [12,3].map(n => ({inventory:{projects:['shop'],counts:new Map(),
    packages:new Map([['shop',now-n*day]])}}));
  const view = visible(rows,{...state,query:'nothing here'},hosts);
  const project = view.nav.find(item => item.project === 'shop');
  assert.equal(packageAge(project.packageTime,view,now),'3d');
  assert.equal(packageAge(project.packageTime,{stale:true},now),'~3d');
  assert.equal(packageAge(undefined,{pending:true}),'…');
  assert.equal(packageAge(undefined,{pending:true,stale:true}),'–');
  const output = screen({...state,sidebar:true,nav:9},machines,view,39,24).map(stripVTControlCharacters).join('\n');
  assert.match(output,/Pkgs 2026-12-\d\d \d\d:\d\d/);
});

test('project Kanban keeps the same session through layout and status changes', () => {
  const make = (slug,status,project='shop') => ({...row,slug,project,unread:0,
    notes:[{status,text:'Update checkout',reason:status === 'needs-you' ? 'waiting on: Pick a date' : undefined}]});
  const host = {name:'desk',local:true,rows:[make('wait','queued'),make('run','working'),
    make('help','needs-you'),make('ready','done'),make('sent','shipped'),make('other','working','elsewhere')]};
  const app = createWorkspace([host],3,{home:'shop',focus:true});
  const selected = app.snapshot().current.id;
  app.press('b');
  assert.equal(app.snapshot().current.id,selected);
  assert.deepEqual(app.snapshot().lanes.map(l => l.title),['Queued','Working','Needs me','To ship','Finished']);
  app.press('rightArrow');
  assert.equal(app.snapshot().current.slug,'help');
  for (const [columns,rows] of [[30,9],[39,24],[80,25],[144,40]]) {
    const text = stripVTControlCharacters(renderToString(createElement(Dashboard,
      {data:app.snapshot(),columns,rows}),{columns}));
    assert.match(text,/Kanban/);
    assert.match(text,/Pick a date/);
    assert.equal(text.split('\n').length,rows);
    assert.ok(text.split('\n').every(line => stringWidth(line)<=columns));
  }
  host.rows = host.rows.map(r => r.slug === 'help' ? make('help','working') : r);
  app.press('s');
  assert.equal(app.snapshot().current.slug,'help');
  assert.equal(app.snapshot().current.status,'working');
  app.press('b');
  assert.equal(app.snapshot().current.slug,'help');
  app.press('b');
  app.press('0');
  assert.equal(app.snapshot().state.sidebar,true);
  app.press('escape');
  app.press('g');
  assert.equal(app.snapshot().state.kanban,false);
  app.stop();
});

test('Kanban respects search text, empty views, race mode and session shortcuts', () => {
  const app = createWorkspace([{...machines[0],local:true}],3,{home:'shop',focus:true});
  app.tap({key:'b'});
  app.press('/');
  app.press('b','b');
  assert.equal(app.snapshot().state.kanban,true);
  app.press('escape');
  app.press('3');
  app.press('rightArrow');
  app.press('4');
  app.tap({entry:app.snapshot().current.id});
  assert.equal(app.snapshot().state.expanded,true);
  app.press('escape');
  assert.equal(app.snapshot().state.kanban,true);
  app.press('v');
  app.press('b');
  assert.equal(app.snapshot().state.kanban,false);
  assert.equal(app.snapshot().state.paused,true);
  app.stop();
});

test('tickets panel lists open tickets by priority and stays within the screen', async () => {
  const { parseTicket } = await import('../sessions.mjs');
  const lines = ['- [ ] T1 P2 Remember the last dice set _(added 2026-12-18 · rapid/kayak)_',
    '- [ ] T2 P1 Haptics feel weak on roll _(added 2026-12-18)_',
    '- [~] T3 P1 Darker theme _(added 2026-12-18)_ → rapid/tram',
    '- [x] T4 P1 Done already _(added 2026-12-18)_ → PR #9 https://github.com/x/y/pull/9'];
  const tickets = { projects: [{ project: 'shop', tickets: lines.map(parseTicket) },
    { project: 'other', tickets: [parseTicket('- [ ] T1 P3 Elsewhere')] }] };
  const host = { name: 'desk', local: true, rows: [{ ...row, project: 'shop' }], tickets };
  const app = createWorkspace([host], 3, { home: 'shop', focus: true });
  assert.equal(app.snapshot().tickets.counts.get('shop'), 2);
  app.press('o');
  const { list } = app.snapshot().tickets;
  assert.deepEqual(list.map(t => t.id), ['T2', 'T1', 'T3']);
  for (const [columns, rows] of [[30, 9], [44, 20], [100, 30]]) {
    const text = stripVTControlCharacters(renderToString(createElement(Dashboard,
      { data: app.snapshot(), columns, rows }), { columns }));
    assert.match(text, /Tickets/);
    assert.equal(text.split('\n').length, rows);
    assert.ok(text.split('\n').every(line => stringWidth(line) <= columns));
  }
  app.press('downArrow');
  assert.equal(app.snapshot().state.tickets.index, 1);
  app.press('p');
  assert.deepEqual(app.snapshot().tickets.list.map(t => t.project).sort(), ['other', 'shop', 'shop', 'shop']);
  app.press('escape');
  assert.equal(app.snapshot().state.tickets, null);
  app.stop();
});

test('session summary carries the project mechanic setting', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const home = mkdtempSync(join(tmpdir(), 'rapid-mech-'));
  const before = process.env.RAPID_HOME;
  process.env.RAPID_HOME = home;
  try {
    assert.equal(summary('tram', doc, 1000).mechanic, undefined);
    mkdirSync(join(home, 'projects'));
    writeFileSync(join(home, 'projects', 'shop.md'), '## Always\n- Mechanic: on\n');
    const on = summary('tram', doc, 1000);
    assert.equal(on.mechanic, true);
    const view = visible(sessions([{ name: 'desk', rows: [on] }], new Set()), state);
    assert.match(stripVTControlCharacters(screen(state, [], view, 150, 40).join('\n')), /Mechanic on/);
    // rapid build: shown only for a repo with a phone app; on by default, a project line wins
    assert.equal(summary('tram', doc, 1000).build, undefined);
    const { buildSetting, hasPhoneApp } = await import('../sessions.mjs');
    assert.deepEqual(buildSetting('shop'), { on: true, from: 'default' });
    writeFileSync(join(home, 'config.json'), '{"build": false}');
    assert.equal(buildSetting('shop').on, false);
    writeFileSync(join(home, 'projects', 'shop.md'), '## Always\n- Mechanic: on\n- Build: on · rapid build\n');
    assert.deepEqual(buildSetting('shop'), { on: true, from: 'project', command: 'rapid build' });
    const repo = join(home, 'shop-repo');
    mkdirSync(join(repo, 'app'), { recursive: true });
    assert.equal(hasPhoneApp(repo), false);
    const repo2 = join(home, 'shop-repo2');
    mkdirSync(join(repo2, 'app'), { recursive: true });
    writeFileSync(join(repo2, 'app', 'package.json'), '{"dependencies":{"expo":"~58"}}');
    assert.equal(hasPhoneApp(repo2), true);
    const view2 = visible(sessions([{ name: 'desk', rows: [{ ...on, build: true }] }], new Set()), state);
    assert.match(stripVTControlCharacters(screen(state, [], view2, 150, 40).join('\n')), /Build on · every merge goes on your phone/);
  } finally {
    if (before === undefined) delete process.env.RAPID_HOME; else process.env.RAPID_HOME = before;
  }
});

test('a project view also shows sessions of other projects that work with it', () => {
  const base = summary('tram', doc, 1000);
  const row = (slug, project, links) => ({ ...base, slug, project, links, archived: false });
  const rows = sessions([{ name: 'desk', rows: [
    row('quick-tram', 'shop', ['blue-kite-batch-2']),   // names a maistro session by its branch
    row('blue-kite', 'maistro'),
    row('red-yak', 'scout', ['quick-tram']),            // names a shop session
    row('lone-fox', 'scout'),                           // unrelated
  ] }], new Set());
  const shown = visible(rows, { ...state, project: 'shop', view: 0 }).list.map(r => r.slug).sort();
  assert.deepEqual(shown, ['blue-kite', 'quick-tram', 'red-yak']);
  assert.equal(visible(rows, { ...state, project: '', view: 0 }).list.length, 4);
});
