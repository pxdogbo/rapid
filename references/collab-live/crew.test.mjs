// node --test references/collab-live/crew.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CREW = join(dirname(fileURLToPath(import.meta.url)), 'crew.mjs');

// A driver session in a new project folder, on a machine of its own.
function project() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rapid-crew-')));
  const dir = join(home, 'lull'), sessions = join(home, '.rapid', 'sessions');
  mkdirSync(dir); mkdirSync(sessions, { recursive: true });
  writeFileSync(join(sessions, 'nimble-kart.md'), `# rapid/nimble-kart\n\n**Repo:** ${dir}\n**Worktree:** n/a\n\n## Notes\n\n## Collab\n`);
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (...a) => { const r = spawnSync('git', ['-C', dir, ...a], { env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const crew = (...a) => spawnSync(process.execPath, [CREW, ...a], { cwd: dir, env, encoding: 'utf8' });
  const rider = () => readdirSync(sessions).map((f) => f.slice(0, -3)).find((s) => s !== 'nimble-kart');
  return { home, dir, sessions, git, crew, rider };
}

test('a project that only lives on this Mac gets riders, with the unsaved edits', () => {
  const p = project();
  p.git('init', '-q', '-b', 'main');
  writeFileSync(join(p.dir, 'a.txt'), 'one'); p.git('add', 'a.txt'); p.git('commit', '-qm', 'start');
  writeFileSync(join(p.dir, 'b.txt'), 'not committed yet');
  const r = p.crew('add', '--lead', 'nimble-kart', '--no-open');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /no GitHub remote/);
  assert.doesNotMatch(r.stdout, /Couldn't reach GitHub/);
  const wt = join(p.home, 'worktrees', 'lull', p.rider());
  assert.ok(existsSync(join(wt, 'a.txt')) && existsSync(join(wt, 'b.txt')));
  assert.match(readFileSync(join(p.sessions, `${p.rider()}.md`), 'utf8'), /\*\*Autoship:\*\* held/);
  assert.equal(p.crew('base', p.rider()).stdout.trim(), `refs/rapid/base/${p.rider()}`);
});

test('a folder without git, or without a commit, says how to fix it', () => {
  const p = project();
  assert.match(p.crew('add', '--lead', 'nimble-kart', '--no-open').stderr, /git init -b main/);
  p.git('init', '-q', '-b', 'main');
  assert.match(p.crew('add', '--lead', 'nimble-kart', '--no-open').stderr, /Make the first commit/);
});

test('a project on GitHub still starts from its main there', () => {
  const p = project();
  p.git('init', '-q', '-b', 'main');
  writeFileSync(join(p.dir, 'a.txt'), 'one'); p.git('add', 'a.txt'); p.git('commit', '-qm', 'start');
  p.git('init', '-q', '--bare', '-b', 'main', join(p.home, 'o.git'));
  p.git('remote', 'add', 'origin', join(p.home, 'o.git')); p.git('push', '-q', 'origin', 'main');
  const r = p.crew('add', '--lead', 'nimble-kart', '--no-open');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Starts from the latest main \(nothing unshipped/);
  assert.doesNotMatch(r.stdout, /no GitHub remote/);
  assert.match(readFileSync(join(p.sessions, `${p.rider()}.md`), 'utf8'), /\*\*Autoship:\*\* on/);
});

test('reopen: only a rider that still has its folder, and only from its driver’s chat', () => {
  const p = project();
  p.git('init', '-q', '-b', 'main');
  writeFileSync(join(p.dir, 'a.txt'), 'one'); p.git('add', 'a.txt'); p.git('commit', '-qm', 'start');
  assert.equal(p.crew('add', '--lead', 'nimble-kart', '--no-open').status, 0);
  const rider = p.rider();
  assert.match(p.crew('reopen', 'no-such').stderr, /no session called no-such/);
  assert.match(p.crew('reopen', 'nimble-kart').stderr, /is not a rider/);
  // Not in a pane at all, or in a pane that is not the driver's: the rider would open beside the wrong chat.
  assert.match(p.crew('reopen', rider).stderr, /run this from rapid\/nimble-kart's own chat/);
  mkdirSync(join(p.sessions, 'archive'));
  writeFileSync(join(p.sessions, 'archive', 'old-jet.md'), '# rapid/old-jet\n');
  assert.match(p.crew('reopen', 'old-jet').stderr, /finished and was cleared/);
});
