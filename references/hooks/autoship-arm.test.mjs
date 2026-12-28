// node --test references/hooks/autoship-arm.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'autoship-arm.mjs');
const MINE = 'block:00000000-0000-0000-0000-000000000001';
const OTHER = 'block:00000000-0000-0000-0000-000000000002';

// One repo, one session (quick-yacht) with committed, unshipped work.
function world(autoship = 'on (2m)') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rapid-autoship-')));
  const rapid = join(home, '.rapid');
  const repo = join(home, 'shop');
  const wt = join(home, 'worktrees', 'quick-yacht');
  for (const d of [join(rapid, 'sessions'), repo, wt]) mkdirSync(d, { recursive: true });
  spawnSync('git', ['init', '-q', repo]);
  writeFileSync(join(rapid, 'sessions', 'quick-yacht.md'),
    `# rapid/quick-yacht\n**Repo:** ${repo}\n**Worktree:** ${wt}\n**Autoship:** ${autoship}\n\n## Notes\n\n- [c] [10:00] Wrap the title bar\n`);
  writeFileSync(join(rapid, 'collab-panes.json'), JSON.stringify({ 'quick-yacht': { pane: MINE, tmux: 'rex', bound: true } }));
  return (cwd, pane, said, extra = {}) => {
    const transcript = join(home, 'chat.jsonl');
    if (said !== undefined) writeFileSync(transcript, said);
    const env = { ...process.env, HOME: home, RAPID_HOME: rapid, TMUX: '', TMUX_PANE: '', REX_BLOCK: pane, CLAUDE_JOB_DIR: '' };
    const input = JSON.stringify({ cwd: cwd === 'wt' ? wt : repo, transcript_path: said === undefined ? undefined : transcript, ...extra });
    return spawnSync(process.execPath, [HOOK], { input, env, encoding: 'utf8' }).status;
  };
}
const says = (role, text) => JSON.stringify({ type: role, message: { role, content: [{ type: 'text', text }] } });

test("another chat in the same repo is never told to ship someone else's session", () => {
  const run = world();
  assert.equal(run('repo', OTHER, says('user', 'quick-yacht.md is listed here')), 0);
  assert.equal(run('repo', OTHER), 0);
  assert.equal(run('repo', '', says('user', 'Started rapid/quick-yacht')), 0);
});

test('the chat that owns the session is still stopped', () => {
  const run = world();
  assert.equal(run('wt', ''), 2, 'by its worktree');
  assert.equal(run('repo', MINE), 2, 'by its pane');
  assert.equal(run('repo', MINE, says('assistant', 'Started rapid/quick-yacht in …')), 2, 'by its pane, checked');
  assert.equal(run('repo', '', says('assistant', 'Started rapid/quick-yacht in …')), 2, 'outside tmux and Rex, by its start-up line');
});

test('a new chat in a pane an old session was bound to is left alone', () => {
  assert.equal(world()('repo', MINE, says('user', 'hello')), 0);
});

test('held sessions and a second stop pass', () => {
  assert.equal(world('held')('wt', ''), 0);
  assert.equal(world()('wt', '', undefined, { stop_hook_active: true }), 0);
});
