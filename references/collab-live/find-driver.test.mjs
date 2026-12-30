// node --test references/collab-live/find-driver.test.mjs
// Which session a new driver picks up: the project's unfinished one whose chat
// has closed, never one that may still be open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const id = (n) => `block:00000000-0000-0000-0000-00000000000${n}`;
const [MINE, OPEN, SHELL, GONE] = [1, 2, 3, 4].map(id);

// sessions: { slug: { notes, pane, head, days, host } }
function ask(sessions, { chats = {}, jobs = {}, rexDown = false } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'rapid-closed-')));
  const rapid = join(home, '.rapid'), app = join(home, 'app');
  mkdirSync(join(rapid, 'sessions'), { recursive: true }); mkdirSync(app);
  spawnSync('git', ['init', '-q', app]);
  const reg = {};
  for (const [slug, s] of Object.entries(sessions)) {
    const f = join(rapid, 'sessions', `${slug}.md`);
    writeFileSync(f, `# rapid/${slug}\n\n**Repo:** ${app}\n${s.head || ''}\n\n## Notes\n\n${s.notes}\n\n## Inbox\n`);
    const at = Date.now() / 1000 - (s.days || 0) * 86400; utimesSync(f, at, at);
    if (s.pane) reg[slug] = { pane: s.pane, host: s.host || hostname(), bound: true, tmux: 'rex' };
  }
  writeFileSync(join(rapid, 'collab-panes.json'), JSON.stringify(reg));
  writeFileSync(join(rapid, 'collab-chats.json'), JSON.stringify(chats));
  for (const [j, state] of Object.entries(jobs)) { mkdirSync(join(home, '.claude', 'jobs', j), { recursive: true }); writeFileSync(join(home, '.claude', 'jobs', j, 'state.json'), JSON.stringify({ state })); }
  const bin = join(home, 'rex');
  writeFileSync(bin, `#!${process.execPath}
if (${rexDown}) process.exit(1);
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false'); if (a.includes('--timeout')) a.splice(a.indexOf('--timeout'), 2);
const runs = { '${MINE}': 'claude', '${OPEN}': 'claude', '${SHELL}': 'zsh' };
const say = (x) => console.log(JSON.stringify(x));
if (a[0] === 'ls') say({ sessions: [{ session_id: 's1', label: 'one' }] });
else if (a[0] === 'session') say({ label: 'one', windows: Object.keys(runs).map((k) => ({ window_id: 'window:' + k, focused_block_id: k, layers: [{ kind: 'tiled', layout: { block_id: k, rect: [0, 0, 1, 1] }, blocks: [{ block_id: k, label: '', creator_name: 'terminal' }] }] })) });
else if (a[0] === 'block' && a[1] === 'inspect') { if (!runs[a[2]]) process.exit(1); say({ session_id: 's1', block: { window_id: 'window:' + a[2] } }); }
else if (a[0] === 'block' && a[1] === 'call') { if (!runs[a[3]]) process.exit(1); say({ foreground: { name: runs[a[3]], cwd: ${JSON.stringify(app)}, pid: 1 } }); }
`);
  chmodSync(bin, 0o755);
  const env = { PATH: process.env.PATH, HOME: home, RAPID_HOME: rapid, RAPID_REX: bin, REX_BLOCK: MINE };
  const r = spawnSync(process.execPath, [join(HERE, 'find-driver.mjs'), '--closed'], { env, cwd: app, encoding: 'utf8' });
  assert.equal(r.stderr, '');
  return r.stdout.trim();
}
const LEFT = '- [x] one\n- [ ] two\n- [!] three';

test('a closed chat with notes left is picked up, with how many', () => {
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE } }), 'kart 2');
});
test('its old pane is this new chat, or back at a shell prompt: closed too', () => {
  assert.equal(ask({ kart: { notes: LEFT, pane: MINE } }), 'kart 2');
  assert.equal(ask({ kart: { notes: LEFT, pane: SHELL } }), 'kart 2');
});
test('the most recent one wins', () => {
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE, days: 2 }, sled: { notes: '- [~] a', pane: GONE, days: 1 } }), 'sled 1');
});
test('a chat that is open, or may be, is left alone', () => {
  assert.equal(ask({ kart: { notes: LEFT, pane: OPEN } }), '');
  assert.equal(ask({ kart: { notes: LEFT } }), '');
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE, host: 'another-mac' } }), '');
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE } }, { rexDown: true }), '');
});
test('a chat living on in the background is open; one that was stopped or removed is not', () => {
  const s = { kart: { notes: LEFT, pane: GONE } }, chats = { aaaa1111: 'kart' };
  assert.equal(ask(s, { chats, jobs: { aaaa1111: 'done' } }), '');
  assert.equal(ask(s, { chats, jobs: { aaaa1111: 'stopped' } }), 'kart 2');
  assert.equal(ask(s, { chats }), 'kart 2');
});
test('nothing left to do, set aside, handed over, a rider, a hand-off or too old: not picked up', () => {
  assert.equal(ask({ kart: { notes: '- [x] one\n- [p] two\n- [-] three', pane: GONE } }), '');
  assert.equal(ask({ kart: { notes: '- [~] one\n  - handed to: rapid/sled', pane: GONE } }), '');
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE, head: '**Driver:** rapid/sled' } }), '');
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE, head: '**Handoff:** pending' } }), '');
  assert.equal(ask({ kart: { notes: LEFT, pane: GONE, days: 8 } }), '');
});
