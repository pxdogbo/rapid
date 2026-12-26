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
  const env = { PATH: process.env.PATH, HOME: p.home, RAPID_REX: rex, REX_BLOCK: 'block:00000000-0000-0000-0000-000000000001', RAPID_RIDER_TICK_SEC: '0.3' };
  return { env, label };
}

test('the first pane is left alone as the driver, unless its driver is on another Mac', () => {
  const list = (via) => {
    const p = project('- [x] one');
    const doc = join(p.sessions, 'jet.md');
    writeFileSync(doc, readFileSync(doc, 'utf8').replace('rapid/kart', `rapid/kart${via}`));
    writeFileSync(join(p.home, '.rapid', 'collab-panes.json'), JSON.stringify({ jet: { pane: 'block:00000000-0000-0000-0000-000000000001', tmux: 'rex' } }));
    return spawnSync(process.execPath, [join(HERE, 'riders.mjs'), 'list', '--session', 'other'], { env: fakeRex(p).env, encoding: 'utf8' }).stdout;
  };
  assert.match(list(''), /No riders open/);
  assert.match(list(' via me@100.1.2.3'), /rapid\/jet: finished/);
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
