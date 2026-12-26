// node --test references/hooks/permission-watch.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { driverLine, DIALOG } from '../collab-live/blocked.mjs';
import { isLong } from '../inbox.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK = join(HERE, 'permission-watch.mjs');
const CLI = join(HERE, '..', 'collab-live', 'blocked.mjs');

// Two sessions: a rider and its driver. The driver's pane doesn't exist, so a
// report lands in the driver's doc instead of a real chat.
function world() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rapid-blocked-')));
  const rapid = join(home, '.rapid');
  mkdirSync(join(rapid, 'sessions'), { recursive: true });
  const doc = (slug, rest) => { mkdirSync(join(home, 'shop', slug), { recursive: true }); writeFileSync(join(rapid, 'sessions', `${slug}.md`), `# rapid/${slug}\n**Worktree:** ${join(home, 'shop', slug)}\n**Repo:** ${home}\n${rest}`); };
  doc('quick-yacht', '**Driver:** rapid/nimble-kart\n\n## Collab\n');
  doc('nimble-kart', '\n## Collab\n**Room** · rapid/nimble-kart ⇄ rapid/quick-yacht · driver: rapid/nimble-kart\n');
  writeFileSync(join(rapid, 'collab-panes.json'), JSON.stringify({ 'nimble-kart': { pane: '%99999', tmux: '1' } }));
  const env = { ...process.env, HOME: home, RAPID_HOME: rapid, TMUX: '', TMUX_PANE: '', REX_BLOCK: '', REX_SERVER: '', CLAUDE_JOB_DIR: '', RAPID_BLOCKED_WAIT_MS: '0' };
  const payload = (event, slug, extra) => JSON.stringify({ hook_event_name: event, cwd: join(home, 'shop', slug), tool_name: 'Bash', tool_input: { command: 'supabase db push --yes' }, ...extra });
  return {
    home,
    hook: (event, slug = 'quick-yacht', extra = {}) => spawnSync(process.execPath, [HOOK], { input: payload(event, slug, extra), env, encoding: 'utf8' }),
    many: (n) => Promise.all(Array.from({ length: n }, (_, i) => new Promise((done) => {
      const c = spawn(process.execPath, [HOOK], { env, stdio: ['pipe', 'ignore', 'ignore'] });
      c.on('exit', done); c.stdin.end(payload('PermissionDenied', 'nimble-kart', { tool_input: { command: `cmd ${i}` } }));
    }))),
    cli: (...a) => spawnSync(process.execPath, [CLI, ...a], { env, encoding: 'utf8' }),
    items: () => { try { return JSON.parse(readFileSync(join(rapid, 'blocked.json'), 'utf8')).items; } catch { return []; } },
    file: join(rapid, 'blocked.json'),
    driverDoc: () => readFileSync(join(rapid, 'sessions', 'nimble-kart.md'), 'utf8'),
    rapid,
  };
}
async function until(fn) { for (let i = 0; i < 100; i++) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; }

test('a refused action is filed and the driver is told, once', async () => {
  const w = world();
  const r = w.hook('PermissionDenied', 'quick-yacht', { reason: '[Destructive or Unwanted Actions]' });
  assert.equal(r.stdout, '', 'reports only: no decision, no retry');
  assert.equal(r.status, 0);
  assert.ok(await until(() => /\[blocked B1\] Auto mode refused this .*supabase db push/.test(w.driverDoc())), w.driverDoc());
  w.hook('PermissionDenied');
  await new Promise((r2) => setTimeout(r2, 700));
  assert.equal(w.items().length, 1);
  assert.equal(w.items()[0].times, 2);
  assert.equal((w.driverDoc().match(/\[blocked/g) || []).length, 1);
  assert.equal(statSync(w.file).mode & 0o077, 0, 'readable by the user only');
});

test('rapid blocked lists, shows and clears', () => {
  const w = world();
  assert.match(w.cli().stdout, /Nothing is blocked/);
  w.hook('PermissionDenied', 'nimble-kart');
  assert.match(w.cli().stdout, /B1 +shop · rapid\/nimble-kart · refused by auto mode/);
  assert.match(w.cli('b1').stdout, /Exact action:\nsupabase db push --yes/);
  assert.match(w.cli('clear', 'B1').stdout, /Cleared 1/);
  assert.equal(w.cli('B1').status, 1);
});

test('a waiting dialog is over when the turn ends; a refusal stays', () => {
  const w = world();
  w.hook('PermissionRequest', 'nimble-kart');
  w.hook('PermissionDenied', 'nimble-kart');
  assert.equal(w.items().length, 2);
  w.hook('Stop', 'nimble-kart');
  assert.deepEqual(w.items().map((b) => b.kind), ['denied']);
});

test('ignored: chats without rapid, question dialogs, closed sessions', () => {
  const w = world();
  w.hook('PermissionDenied', 'elsewhere');
  w.hook('PermissionRequest', 'quick-yacht', { tool_name: 'AskUserQuestion' });
  assert.equal(existsSync(w.file), false);
  w.hook('PermissionDenied', 'nimble-kart');
  rmSync(join(w.rapid, 'sessions', 'nimble-kart.md'));
  w.hook('PermissionDenied', 'quick-yacht', { tool_input: { command: 'other' } });
  assert.deepEqual(w.items().map((b) => b.slug), ['quick-yacht']);
});

test('blocks at the same moment are all kept', async () => {
  const w = world();
  await w.many(8);
  assert.equal(new Set(w.items().map((b) => b.id)).size, 8);
});

test('the driver\'s message lands in its chat, not its inbox', () => {
  const what = 'x'.repeat(4000);
  for (const kind of ['denied', 'waiting']) assert.equal(isLong(driverLine({ id: 'B1234', kind, what, reason: 'y'.repeat(300) })), false);
  for (const l of ['Do you want to proceed?', 'Esc to cancel · Tab to amend', '△ Permission required', 'Would you like to run the following command?']) assert.ok(DIALOG.test(l), l);
});
