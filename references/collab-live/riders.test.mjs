// node --test references/collab-live/riders.test.mjs
// Finished riders close and their worktree goes; nothing unfinished is lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REAP = join(HERE, '..', 'hooks', 'reap.mjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A project in a folder with a space in its name, one rider, and its driver.
function project(notes, { settings } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rapid-riders-')));
  const dir = join(home, 'my apps'), sessions = join(home, '.rapid', 'sessions'), wt = join(home, 'worktrees', 'jet');
  mkdirSync(dir); mkdirSync(sessions, { recursive: true });
  const env = { PATH: process.env.PATH, HOME: home, RAPID_HOME: join(home, '.rapid'), GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (at, ...a) => { const r = spawnSync('git', ['-C', at, ...a], { env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'one'); git(dir, 'add', 'a.txt'); git(dir, 'commit', '-qm', 'start');
  git(dir, 'worktree', 'add', '-q', wt, '-b', 'rapid/jet');
  if (settings) {
    mkdirSync(join(dir, '.codex')); writeFileSync(join(dir, '.codex', 'config.toml'), 'new');
    mkdirSync(join(wt, '.codex')); writeFileSync(join(wt, '.codex', settings), 'old');
  }
  writeFileSync(join(sessions, 'kart.md'), '# rapid/kart\n\n## Notes\n');
  writeFileSync(join(sessions, 'jet.md'), `# rapid/jet\n\n**Repo:** ${dir}\n**Worktree:** ${wt}\n**Driver:** rapid/kart\n\n## Notes\n\n${notes}\n\n## Inbox\n`);
  const reap = () => JSON.parse(spawnSync(process.execPath, [REAP, '--repo', wt, '--only', wt, '--idle-hours', '0', '--ignore-in-use', '--apply', '--json'], { env, encoding: 'utf8' }).stdout);
  return { home, dir, sessions, wt, git, reap };
}

test('every note done: the worktree goes and the doc is archived, also with a space in the path', () => {
  const p = project('- [x] one\n- [-] two');
  assert.equal(p.reap().reaped.length, 1);
  assert.ok(!existsSync(p.wt) && existsSync(join(p.sessions, 'archive', 'jet.md')));
});

for (const [box, why] of [[' ', /queued/], ['~', /in progress/], ['!', /blocked/], ['p', /parked/]]) {
  test(`a note that is still open [${box}] keeps the rider; handed to a real session it doesn't`, () => {
    const stays = project(`- [x] one\n- [${box}] two\n  - handed to: rapid/nobody`);
    assert.match(stays.reap().kept[0].why, why);
    assert.ok(existsSync(stays.wt));
    const goes = project(`- [x] one\n- [${box}] two\n  - handed to: rapid/kart`);
    assert.equal(goes.reap().reaped.length, 1);
  });
}

test('unmerged work of a handed-over note keeps its branch; other unmerged work keeps the rider', () => {
  const run = (line) => {
    const p = project(`- [~] two\n  - branch: rapid/jet-two (off origin/main)\n  - handed to: rapid/kart`);
    p.git(p.wt, 'checkout', '-qb', line);
    writeFileSync(join(p.wt, 'b.txt'), 'half'); p.git(p.wt, 'add', 'b.txt'); p.git(p.wt, 'commit', '-qm', 'half');
    return { p, r: p.reap() };
  };
  const { p, r } = run('rapid/jet-two');
  assert.deepEqual(r.reaped[0].keptBranches, ['rapid/jet-two']);
  assert.ok(!existsSync(p.wt));
  assert.equal(p.git(p.dir, 'show', 'rapid/jet-two:b.txt'), 'half');
  assert.match(run('rapid/jet-three').r.kept[0].why, /not merged yet/);
});

test('uncommitted work always keeps the rider, handed over or not', () => {
  const p = project('- [~] two\n  - handed to: rapid/kart');
  writeFileSync(join(p.wt, 'b.txt'), 'half');
  assert.match(p.reap().kept[0].why, /1 uncommitted/);
});

test('old agent settings are set aside, not lost; a file main never had counts as work', () => {
  const p = project('- [x] one', { settings: 'config.toml' });
  assert.equal(p.reap().reaped.length, 1);
  const kept = join(p.home, '.rapid', 'leftovers');
  assert.equal(readFileSync(join(kept, readdirSync(kept)[0], '.codex', 'config.toml'), 'utf8'), 'old');
  assert.match(project('- [x] one', { settings: 'mine.toml' }).reap().kept[0].why, /uncommitted/);
});

// A stand-in Rex: one session with one pane, in the rider's worktree.
function fakeRex(p) {
  const label = join(p.home, 'label'), rex = join(p.home, 'rex');
  writeFileSync(label, 'other');
  writeFileSync(rex, `#!${process.execPath}
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false'); a.splice(a.indexOf('--timeout'), 2);
const label = require('fs').readFileSync(${JSON.stringify(label)}, 'utf8');
const block = (n) => ({ block_id: 'block:00000000-0000-0000-0000-00000000000' + n, creator_name: 'terminal' });
if (a[0] === 'ls') console.log(JSON.stringify({ sessions: [{ session_id: 'session:1', label }] }));
else if (a[0] === 'session') console.log(JSON.stringify({ session_id: 'session:1', label, active_window_id: 'window:1', windows: [{ window_id: 'window:1', focused_block_id: block(1).block_id, layers: [{ kind: 'float', blocks: [block(1)] }] }] }));
else if (a[0] === 'block' && a[1] === 'call') console.log(JSON.stringify({ foreground: { name: 'zsh', cwd: ${JSON.stringify(p.wt)}, pid: 999999 } }));
else console.log('{}');
`);
  chmodSync(rex, 0o755);
  const env = { PATH: process.env.PATH, HOME: p.home, RAPID_NO_WATCH: '1', RAPID_REX: rex, REX_BLOCK: 'block:00000000-0000-0000-0000-000000000001', RAPID_RIDER_TICK_SEC: '0.3' };
  return { env, label };
}

// A stand-in Rex with any panes: { n, dir, cmd, label, screen }. A pane runs
// Claude Code (named after its version) with an empty chat box unless told otherwise.
const IDLE = '⏺ Done.\n──────────────────────\n❯ \n──────────────────────\n  ⏵⏵ auto mode on';
const BUSY = '✻ Thinking… (esc to interrupt)\n──────────────────────\n❯ \n──────────────────────';
const block = (n) => 'block:00000000-0000-0000-0000-00000000000' + n;
function rexWith(p, panes, registered = {}) {
  const rex = join(p.home, 'rex'), gone = join(p.home, 'closed'), spec = join(p.home, 'panes.json');
  writeFileSync(spec, JSON.stringify(panes.map((x) => ({ cmd: '2.1.358', screen: IDLE, ...x, id: block(x.n) }))));
  writeFileSync(rex, `#!${process.execPath}
const fs = require('fs');
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false'); if (a.includes('--timeout')) a.splice(a.indexOf('--timeout'), 2);
const closed = fs.existsSync(${JSON.stringify(gone)}) ? fs.readFileSync(${JSON.stringify(gone)}, 'utf8') : '';
const panes = JSON.parse(fs.readFileSync(${JSON.stringify(spec)}, 'utf8')).filter((x) => !closed.includes(x.id));
const of = () => panes.find((x) => a.includes(x.id)) || process.exit(1);
if (a[0] === 'ls') console.log(JSON.stringify({ sessions: [{ session_id: 'session:1', label: 'crew' }] }));
else if (a[0] === 'session') console.log(JSON.stringify({ session_id: 'session:1', label: 'crew', active_window_id: 'window:1', windows: [{ window_id: 'window:1', focused_block_id: panes[0] && panes[0].id, layers: [{ kind: 'float', blocks: panes.map((x) => ({ block_id: x.id, creator_name: 'terminal', label: x.label })) }] }] }));
else if (a[0] === 'block' && a[1] === 'call' && a.includes('size')) console.log(JSON.stringify({ rows: 40 }));
else if (a[0] === 'block' && a[1] === 'call') console.log(JSON.stringify({ foreground: { name: of().cmd, cwd: of().dir, pid: 999990 + of().n } }));
else if (a[0] === 'block' && a[1] === 'inspect') { of(); console.log(JSON.stringify({ session_id: 'session:1', block: { window_id: 'window:1' } })); }
else if (a[0] === 'block' && a[1] === 'close') fs.appendFileSync(${JSON.stringify(gone)}, a[2] + '\\n');
else if (a[0] === 'capture') process.stdout.write(of().screen + '\\n');
else console.log('{}');
`);
  chmodSync(rex, 0o755);
  const reg = {};
  for (const [slug, n] of Object.entries(registered)) reg[slug] = { pane: block(n), tmux: 'rex', bound: true };
  writeFileSync(join(p.home, '.rapid', 'collab-panes.json'), JSON.stringify(reg));
  const env = { PATH: process.env.PATH, HOME: p.home, RAPID_HOME: join(p.home, '.rapid'), RAPID_NO_WATCH: '1', RAPID_REX: rex, REX_BLOCK: block(1) };
  return {
    env,
    closed: () => (existsSync(gone) ? readFileSync(gone, 'utf8').trim().split('\n').filter(Boolean).sort() : []),
    riders: (...a) => spawnSync(process.execPath, [join(HERE, 'riders.mjs'), ...a, '--session', 'crew'], { env, encoding: 'utf8' }).stdout,
    screen: (n, text) => writeFileSync(spec, JSON.stringify(JSON.parse(readFileSync(spec, 'utf8')).map((x) => (x.n === n ? { ...x, screen: text } : x)))),
  };
}

test('a rider is found by its folder wherever its pane sits; a chat that is no rider is left alone', () => {
  const first = project('- [x] one'); // the rider's pane comes before its driver's (panes get moved)
  assert.match(rexWith(first, [{ n: 2, dir: first.wt }, { n: 1, dir: first.dir }], { kart: 1, jet: 2 }).riders('list'), /^rapid\/jet: finished\n$/);
  const unseen = project('- [x] one'); // its name went to another pane, and it has the tab to itself
  assert.match(rexWith(unseen, [{ n: 2, dir: unseen.wt, label: 'lull · rider · jet' }]).riders('list'), /^rapid\/jet: finished\n$/);
  const away = project('- [x] one');
  writeFileSync(join(away.sessions, 'jet.md'), readFileSync(join(away.sessions, 'jet.md'), 'utf8').replace('rapid/kart', 'rapid/kart via me@100.1.2.3'));
  assert.match(rexWith(away, [{ n: 1, dir: away.wt }], { jet: 1 }).riders('list'), /rapid\/jet: finished/);
  const solo = project('- [x] one'); // a session with no driver is nobody's rider, in any pane
  writeFileSync(join(solo.sessions, 'jet.md'), readFileSync(join(solo.sessions, 'jet.md'), 'utf8').replace('**Driver:** rapid/kart\n', ''));
  assert.match(rexWith(solo, [{ n: 1, dir: solo.dir }, { n: 2, dir: solo.wt }], { jet: 2 }).riders('list'), /No riders open/);
  const home = project('- [x] one'); // a rider's doc that names the project's own folder: the driver sits there too
  writeFileSync(join(home.sessions, 'jet.md'), readFileSync(join(home.sessions, 'jet.md'), 'utf8').replace(`**Worktree:** ${home.wt}`, `**Worktree:** ${home.dir}`));
  assert.match(rexWith(home, [{ n: 1, dir: home.dir }, { n: 2, dir: home.dir }], { kart: 1 }).riders('list'), /No riders open/);
  const visit = project('- [x] one'); // the driver's own chat, started inside the rider's folder, is still the driver's
  assert.match(rexWith(visit, [{ n: 1, dir: visit.wt }], { kart: 1 }).riders('list'), /No riders open/);
});

test('a worktree path with a space in it still names its rider', () => {
  const p = project('- [x] one');
  const wt = join(p.home, 'worktrees', 'my apps', 'jet');
  mkdirSync(dirname(wt), { recursive: true });
  p.git(p.dir, 'worktree', 'move', p.wt, wt);
  writeFileSync(join(p.sessions, 'jet.md'), readFileSync(join(p.sessions, 'jet.md'), 'utf8').replace(`**Worktree:** ${p.wt}`, `**Worktree:** ${wt}`));
  assert.match(rexWith(p, [{ n: 1, dir: p.dir }, { n: 2, dir: wt }], { kart: 1, jet: 2 }).riders('list'), /rapid\/jet: finished/);
});

test('every chat in a rider’s folder closes with it; a shell or a dashboard opened there does not', () => {
  const panes = (p, label = 'lull · rider · jet') => [{ n: 1, dir: p.dir }, { n: 2, dir: p.wt, label }, { n: 3, dir: p.wt }, { n: 4, dir: p.wt, cmd: 'zsh' }, { n: 5, dir: p.wt, cmd: 'node' }];
  const p = project('- [x] one');
  // The name moved to the second chat (it was opened by hand in the rider's folder): both are still the rider.
  const rex = rexWith(p, panes(p), { kart: 1, jet: 3 });
  assert.match(rex.riders('close', 'jet'), /rapid\/jet: finished, closed and cleared/);
  assert.deepEqual(rex.closed(), [block(2), block(3)]);
  assert.ok(!existsSync(p.wt));
  const busy = project('- [x] one');
  const still = rexWith(busy, panes(busy), { kart: 1, jet: 3 });
  still.screen(2, BUSY);
  assert.match(still.riders('close', 'jet'), /rapid\/jet: left open \(working\)/);
  assert.deepEqual(still.closed(), []);
  // A chat rapid neither opened nor named: the user may be reading it, so it is not closed on the spot.
  const hand = project('- [x] one');
  const mine = rexWith(hand, panes(hand, ''), { kart: 1, jet: 3 });
  assert.match(mine.riders('close', 'jet'), /rapid\/jet: left open \(a chat opened by hand is in its folder; it goes with the rider after 30 min/);
  assert.deepEqual(mine.closed(), []);
  assert.match(mine.riders('close', 'jet', '--anyway'), /rapid\/jet: closed/);
  assert.deepEqual(mine.closed(), [block(2), block(3)]);
});

test('a rider with work left closes after an hour of sitting still: only its chat goes', () => {
  const set = (notes, config, more = []) => {
    const p = project(notes);
    writeFileSync(join(p.sessions, 'kart.md'), '# rapid/kart\n\n## Notes\n\n## Collab\n**Room** · rapid/kart ⇄ rapid/jet · driver: rapid/kart\n');
    if (config) writeFileSync(join(p.home, '.rapid', 'config.json'), JSON.stringify(config));
    const rex = rexWith(p, [{ n: 1, dir: p.dir }, { n: 2, dir: p.wt }, ...more.map((n) => ({ n, dir: p.wt }))], { kart: 1, jet: 2 });
    const state = join(p.home, '.rapid', 'riders-state.json');
    // Seen once, then that sighting is moved back in time.
    const sat = (minutes) => {
      rex.riders('tick');
      const s = JSON.parse(readFileSync(state, 'utf8'));
      if (s.crew?.jet) { s.crew.jet.since = Date.now() - minutes * 60_000; delete s.crew.jet.checked; writeFileSync(state, JSON.stringify(s)); }
      rex.riders('tick');
    };
    return { p, rex, sat };
  };
  const { p, rex, sat } = set('- [x] one\n- [!] two\n  - waiting on: blue or green?');
  sat(40);
  assert.deepEqual(rex.closed(), [], 'not yet: 40 minutes');
  assert.match(rex.riders('list'), /stays \(has a blocked note\); its chat closes after 60 min/);
  sat(61);
  assert.deepEqual(rex.closed(), [block(2)]);
  assert.ok(existsSync(p.wt), 'its worktree stays');
  const doc = readFileSync(join(p.sessions, 'jet.md'), 'utf8');
  assert.match(doc, /^\*\*Closed:\*\* .*has a blocked note.*rapid reopen jet$/m);
  assert.match(doc, /- \[!\] two/, 'its notes stay');
  const lead = readFileSync(join(p.sessions, 'kart.md'), 'utf8');
  assert.match(lead, /rapid\/jet sat for 60 min with work left \(has a blocked note\)/);
  assert.match(lead, /^\*\*Room\*\* · rapid\/kart · driver: rapid\/kart$/m, 'off the roster');
  assert.ok(!JSON.parse(readFileSync(join(p.home, '.rapid', 'collab-panes.json'), 'utf8')).jet);
  // A message for it comes back with what to do, instead of waiting unread.
  const sent = spawnSync(process.execPath, [join(HERE, 'relay.mjs'), 'deliver'], { env: rex.env, encoding: 'utf8', input: JSON.stringify({ from: 'kart@mini', to: 'jet', message: 'green' }) });
  assert.match(JSON.parse(sent.stdout).msg, /NOT delivered: rapid\/jet's chat is closed.*rapid reopen jet/, sent.stderr);

  const working = set('- [~] one');
  working.rex.screen(2, BUSY);
  working.sat(600);
  assert.deepEqual(working.rex.closed(), [], 'a rider that is working never closes');
  const typed = set('- [!] one');
  typed.rex.screen(2, IDLE.replace('❯ ', '❯ half a sentence'));
  typed.sat(600);
  assert.deepEqual(typed.rex.closed(), [], 'nor one with something typed in its box');
  const off = set('- [!] one', { riderQuietMinutes: false });
  off.sat(600);
  assert.deepEqual(off.rex.closed(), [], 'turned off in the config');
  const done = set('- [x] one');
  done.sat(6);
  assert.deepEqual(done.rex.closed(), [block(2)]);
  assert.ok(!existsSync(done.p.wt), 'a finished one still goes whole, after 5 minutes');
  const hand = set('- [x] one', null, [3]); // a chat the user opened in its folder
  hand.sat(6);
  assert.deepEqual(hand.rex.closed(), [], 'with a chat opened by hand in its folder, not after 5 minutes');
  hand.sat(31);
  assert.deepEqual(hand.rex.closed(), [block(2), block(3)], 'but after 30, both');
});

test('a chat that is neither rider nor driver closes after an hour too; drivers never do', () => {
  const at = (panes, registered, { config, minutes = 61 } = {}) => {
    const p = project('- [~] one');
    writeFileSync(join(p.sessions, 'kart.md'), '# rapid/kart\n\n## Notes\n\n## Collab\n');
    if (config) writeFileSync(join(p.home, '.rapid', 'config.json'), JSON.stringify(config));
    const rex = rexWith(p, panes.map((x) => ({ dir: p.dir, ...x })), registered);
    const state = join(p.home, '.rapid', 'riders-state.json');
    const left = rex.riders('tick').trim();
    const s = JSON.parse(readFileSync(state, 'utf8'));
    for (const x of Object.values(s.crew || {})) x.since = Date.now() - minutes * 60_000;
    writeFileSync(state, JSON.stringify(s));
    rex.riders('tick');
    return { p, rex, left, closed: rex.closed() };
  };
  const hand = at([{ n: 1 }, { n: 2, label: 'shell' }, { n: 3, cmd: 'opencode' }, { n: 4, cmd: 'zsh' }, { n: 5, cmd: 'node' }], { kart: 1 });
  assert.deepEqual(hand.closed, [block(2), block(3)], 'both chats, not the driver, the shell or the dashboard');
  const doc = readFileSync(join(hand.p.sessions, 'kart.md'), 'utf8');
  assert.match(doc, /a chat in \S.* sat for 60 min and was closed. Pick it up again with `claude --resume/);
  assert.match(doc, /`opencode, then \/sessions/);
  assert.ok(existsSync(hand.p.wt) && existsSync(join(hand.p.dir, 'a.txt')), 'no file is touched');

  assert.deepEqual(at([{ n: 1 }, { n: 2 }], { kart: 1 }, { minutes: 59 }).closed, [], 'not before the hour');
  assert.deepEqual(at([{ n: 1 }, { n: 2, screen: BUSY }], { kart: 1 }).closed, [], 'not while it works');
  assert.deepEqual(at([{ n: 1 }, { n: 2, screen: IDLE.replace('❯ ', '❯ half a sentence') }], { kart: 1 }).closed, [], 'nor with something typed');
  assert.deepEqual(at([{ n: 1 }, { n: 2 }], { kart: 1 }, { config: { riderQuietMinutes: false } }).closed, [], 'nor when turned off');
  assert.deepEqual(at([{ n: 1 }, { n: 2 }], {}).closed, [], 'nor where no driver is open');
  const two = at([{ n: 1 }, { n: 2, label: 'lull · driver · sled' }, { n: 3, label: 'lull · solo · luge' }], { kart: 1 });
  assert.deepEqual(two.closed, [], 'another driver stays, also when only its label says so');
  assert.equal(two.left, '3', 'a driver keeps the watcher going');
});

test('a chat started in a rider’s folder does not take the rider’s name while the rider is open', () => {
  const register = (riderCmd) => {
    const p = project('- [~] one');
    const rex = rexWith(p, [{ n: 1, dir: p.dir }, { n: 2, dir: p.wt, cmd: riderCmd }, { n: 3, dir: p.wt }], { kart: 1, jet: 2 });
    const r = spawnSync(process.execPath, [join(HERE, 'relay.mjs'), 'register'], { env: { ...rex.env, REX_BLOCK: block(3) }, cwd: p.wt, encoding: 'utf8' });
    return { out: r.stdout + r.stderr, pane: JSON.parse(readFileSync(join(p.home, '.rapid', 'collab-panes.json'), 'utf8')).jet.pane };
  };
  const taken = register('2.1.358');
  assert.match(taken.out, /already open in pane/);
  assert.equal(taken.pane, block(2));
  assert.equal(register('zsh').pane, block(3), 'the rider’s agent quit: the new chat is the rider now');
});

test('a rider the other Mac closed leaves the driver’s list', () => {
  const p = project('- [x] one');
  writeFileSync(join(p.sessions, 'kart.md'), '# rapid/kart\n\n## Notes\n\n## Collab\n');
  const file = join(p.home, '.rapid', 'away-riders.json');
  writeFileSync(file, JSON.stringify({ far: { host: 'macbook', root: p.dir, lead: 'kart' }, other: { host: 'macbook' } }));
  const arg = Buffer.from(JSON.stringify({ slug: 'far' })).toString('base64');
  const r = spawnSync(process.execPath, [join(HERE, 'crew.mjs'), 'away-gone', arg], { env: { PATH: process.env.PATH, HOME: p.home }, encoding: 'utf8' });
  assert.equal(JSON.parse(r.stdout).msg, 'removed', r.stderr);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))), ['other']);
  assert.match(readFileSync(join(p.sessions, 'kart.md'), 'utf8'), /rapid\/far on macbook finished/);
});

test('the watcher outlives a rename of its Rex session', async () => {
  const p = project('- [x] one');
  const { env, label } = fakeRex(p);
  const state = () => { try { return JSON.parse(readFileSync(join(p.home, '.rapid', 'riders-state.json'), 'utf8')); } catch { return {}; } };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  spawn(process.execPath, [join(HERE, 'riders.mjs'), 'ensure', '--session', 'other'], { env, stdio: 'ignore' });
  let pid; for (let i = 0; i < 50 && !(pid = state()['pid:session:1']); i++) await wait(100);
  assert.ok(pid, 'the watcher started under the fixed id');
  try {
    writeFileSync(label, 'renamed-by-an-agent');
    await wait(1500);
    assert.ok(alive(pid));
  } finally { try { process.kill(pid); } catch {} }
});

test('every note shipped: work the driver landed in another form keeps its branch, not the worktree', () => {
  const run = (notes) => {
    const p = project(notes);
    p.git(p.wt, 'checkout', '-qb', 'rapid/jet-two');
    writeFileSync(join(p.wt, 'b.txt'), 'mine'); p.git(p.wt, 'add', 'b.txt'); p.git(p.wt, 'commit', '-qm', 'two');
    return { p, r: p.reap() };
  };
  const { p, r } = run('- [x] two\n  - branch: rapid/jet-two\n  → PR #9 (merged)');
  assert.deepEqual(r.reaped[0].keptBranches, ['rapid/jet-two']);
  assert.ok(!existsSync(p.wt));
  assert.equal(p.git(p.dir, 'show', 'rapid/jet-two:b.txt'), 'mine');
  assert.match(run('- [c] two\n  - branch: rapid/jet-two').r.kept[0].why, /not merged yet/, 'committed but not shipped keeps the rider');
});

test('a detached commit no branch holds keeps even a finished rider', () => {
  const p = project('- [x] two');
  writeFileSync(join(p.wt, 'b.txt'), 'loose'); p.git(p.wt, 'add', 'b.txt'); p.git(p.wt, 'commit', '-qm', 'loose');
  p.git(p.wt, 'checkout', '-q', '--detach'); p.git(p.wt, 'branch', '-qD', 'rapid/jet');
  assert.match(p.reap().kept[0].why, /not merged yet: its current commit/);
});

// A stand-in Rex with a driver pane at the repo and the rider's pane in its worktree.
function twoPaneRex(p) {
  const rex = join(p.home, 'rex'), gone = join(p.home, 'closed');
  const b = (n) => 'block:00000000-0000-0000-0000-00000000000' + n;
  writeFileSync(rex, `#!${process.execPath}
const fs = require('fs');
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false'); if (a.includes('--timeout')) a.splice(a.indexOf('--timeout'), 2);
const open = [${JSON.stringify(b(1))}, ${JSON.stringify(b(2))}].filter((x) => !(fs.existsSync(${JSON.stringify(gone)}) && fs.readFileSync(${JSON.stringify(gone)}, 'utf8').includes(x)));
if (a[0] === 'ls') console.log(JSON.stringify({ sessions: [{ session_id: 'session:1', label: 'crew' }] }));
else if (a[0] === 'session') console.log(JSON.stringify({ session_id: 'session:1', label: 'crew', active_window_id: 'window:1', windows: [{ window_id: 'window:1', focused_block_id: open[0], layers: [{ kind: 'float', blocks: open.map((id) => ({ block_id: id, creator_name: 'terminal' })) }] }] }));
else if (a[0] === 'block' && a[1] === 'call') console.log(JSON.stringify({ foreground: { name: 'zsh', cwd: a.includes(${JSON.stringify(b(2))}) ? ${JSON.stringify(p.wt)} : ${JSON.stringify(p.dir)}, pid: 999999 } }));
else if (a[0] === 'block' && a[1] === 'inspect') console.log(JSON.stringify({ session_id: 'session:1', block: { window_id: 'window:1' } }));
else if (a[0] === 'block' && a[1] === 'close') fs.appendFileSync(${JSON.stringify(gone)}, a[2] + '\\n');
else console.log('{}');
`);
  chmodSync(rex, 0o755);
  writeFileSync(join(p.home, '.rapid', 'collab-panes.json'), JSON.stringify({ kart: { pane: b(1), tmux: 'rex', bound: true }, jet: { pane: b(2), tmux: 'rex' } }));
  return { env: { PATH: process.env.PATH, HOME: p.home, RAPID_NO_WATCH: '1', RAPID_REX: rex, REX_BLOCK: b(1) }, closed: () => (existsSync(gone) ? readFileSync(gone, 'utf8') : ''), rider: b(2) };
}

test('the sweep after a merge closes only this driver’s finished riders', () => {
  const p = project('- [x] one');
  const rex = twoPaneRex(p);
  const riders = (...a) => spawnSync(process.execPath, [join(HERE, 'riders.mjs'), ...a], { env: rex.env, encoding: 'utf8' });
  assert.equal(riders('sweep', '--lead', 'other-driver', '--session', 'crew').stdout, '', 'another driver’s rider is left alone');
  assert.ok(existsSync(p.wt));
  assert.match(riders('sweep', '--lead', 'kart', '--session', 'crew').stdout, /rapid\/jet: finished, closed and cleared/);
  assert.ok(!existsSync(p.wt) && rex.closed().includes(rex.rider));
  assert.match(readFileSync(join(p.sessions, 'archive', 'jet.md'), 'utf8'), /\*\*Closed:\*\*/);
});

test('the sweep after a merge leaves a rider that has no lane yet', () => {
  const p = project('');
  const rex = twoPaneRex(p);
  const r = spawnSync(process.execPath, [join(HERE, 'riders.mjs'), 'sweep', '--lead', 'kart', '--session', 'crew'], { env: rex.env, encoding: 'utf8' });
  assert.match(r.stdout, /rapid\/jet: stays open \(waiting for its first lane\)/);
  assert.ok(existsSync(p.wt) && !rex.closed());
});

test('close finds a rider by name when the collab session is called something else', () => {
  const p = project('- [x] one');
  const rex = twoPaneRex(p);
  const r = spawnSync(process.execPath, [join(HERE, 'riders.mjs'), 'close', 'jet', '--session', 'rapid-collab-app'], { env: rex.env, encoding: 'utf8' });
  assert.match(r.stdout, /rapid\/jet: finished, closed and cleared/, r.stderr);
  assert.ok(rex.closed().includes(rex.rider));
});

test('about to be compacted: a finished rider closes, one with work left stays', () => {
  for (const [notes, closes] of [['- [x] one', true], ['- [~] one', false]]) {
    const p = project(notes);
    const rex = twoPaneRex(p);
    spawnSync(process.execPath, [join(HERE, 'riders.mjs'), 'close', 'jet', '--compacting', '--pane', rex.rider], { env: rex.env, encoding: 'utf8' });
    assert.equal(rex.closed().includes(rex.rider), closes, notes);
    assert.equal(existsSync(p.wt), !closes, notes);
  }
});
