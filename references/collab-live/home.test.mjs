// Which pane a driver is in, above all for a chat in the background: Claude's
// daemon hands every such chat the pane variables of whoever started it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const id = (n) => `block:00000000-0000-0000-0000-00000000000${n}`;
const [OTHERS, MINE, SECOND] = [1, 2, 3].map(id);

// Rex with another project's chat (OTHERS) and this driver's (MINE), which sits
// in the folder above its project.
function setup({ labels = {}, registry = {}, background = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'rapid-home-'));
  const rapid = join(home, '.rapid'), job = join(home, 'jobs', 'aaaa1111');
  mkdirSync(join(rapid, 'sessions'), { recursive: true }); mkdirSync(job, { recursive: true });
  const top = join(home, 'work'); mkdirSync(join(top, 'app'), { recursive: true });
  for (const s of ['my-kart', 'my-rider']) writeFileSync(join(rapid, 'sessions', `${s}.md`), `# rapid/${s}\n\n**Repo:** ${join(top, 'app')}\n**Worktree:** n/a\n\n## Notes\n`);
  const reg = Object.fromEntries(Object.entries(registry).map(([k, pane]) => [k, { pane, host: hostname(), bound: true, tmux: 'rex' }]));
  writeFileSync(join(rapid, 'collab-panes.json'), JSON.stringify(reg));
  const name = { [OTHERS]: 'other · driver · their-jet', [MINE]: 'app · driver · my-kart', [SECOND]: 'shell', ...labels };
  const bin = join(home, 'rex');
  writeFileSync(bin, `#!${process.execPath}
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false'); a.splice(a.indexOf('--timeout'), 2);
const name = ${JSON.stringify(name)}, at = { '${OTHERS}': 's1', '${MINE}': 's2', '${SECOND}': 's2' };
const say = (x) => console.log(JSON.stringify(x));
if (a[0] === 'ls') say({ sessions: [{ session_id: 's1', label: 'one' }, { session_id: 's2', label: 'two' }] });
else if (a[0] === 'session') { const b = Object.keys(at).filter((k) => at[k] === a[2]); say({ label: a[2] === 's1' ? 'one' : 'two', active_window_id: 'w', windows: b.map((k) => ({ window_id: 'window:' + k, focused_block_id: k, layers: [{ kind: 'tiled', layout: { block_id: k, rect: [0, 0, 1, 1] }, blocks: [{ block_id: k, label: name[k], creator_name: 'terminal' }] }] })) }); }
else if (a[0] === 'block' && a[1] === 'inspect') { if (!at[a[2]]) process.exit(1); say({ session_id: at[a[2]], block: { window_id: 'window:' + a[2] } }); }
else if (a[0] === 'block' && a[1] === 'call') say({ foreground: { name: 'claude', cwd: a[3] === '${OTHERS}' ? '/elsewhere' : ${JSON.stringify(top)}, pid: 1 } });
`);
  chmodSync(bin, 0o755);
  const env = { PATH: '/usr/bin:/bin', HOME: home, RAPID_HOME: rapid, RAPID_REX: bin, REX_BLOCK: OTHERS, ...(background ? { CLAUDE_JOB_DIR: job } : {}) };
  const run = (file, ...args) => { const r = spawnSync(process.execPath, [join(HERE, file), ...args], { env, encoding: 'utf8', cwd: home }); return { code: r.status, out: r.stdout.trim(), err: r.stderr }; };
  return { run, reg: () => JSON.parse(readFileSync(join(rapid, 'collab-panes.json'), 'utf8')), chats: () => { const f = join(rapid, 'collab-chats.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; } };
}

test('a background driver: riders go to its registered pane, not the inherited one', () => {
  assert.equal(setup({ registry: { 'my-kart': MINE } }).run('mux.mjs', 'home', 'my-kart').out, MINE);
});
test('a background driver that is not registered is found by the name on its pane', () => {
  assert.equal(setup().run('mux.mjs', 'home', 'my-kart').out, MINE);
});
test('a background driver with no pane of its own gets none', () => {
  const r = setup({ labels: { [MINE]: 'shell' } }).run('mux.mjs', 'home', 'my-kart');
  assert.deepEqual([r.code, r.out], [1, '']);
});
test('a chat in an ordinary pane uses that pane', () => {
  assert.equal(setup({ background: false, labels: { [MINE]: 'shell' } }).run('mux.mjs', 'home', 'my-kart').out, OTHERS);
});
test("binding a background chat keeps the other chat's registration and knows who it is", () => {
  const s = setup({ registry: { 'their-jet': OTHERS, 'my-kart': MINE } });
  const r = s.run('relay.mjs', 'bind', 'my-kart');
  assert.equal(r.code, 0, r.err);
  assert.equal(s.reg()['their-jet'].pane, OTHERS);
  assert.equal(s.reg()['my-kart'].pane, MINE);
  assert.deepEqual(s.chats(), { aaaa1111: 'my-kart' });
  assert.match(s.run('relay.mjs', 'status').out, /self=my-kart/);
});
test('an unregistered background chat is registered in the pane carrying its name', () => {
  const s = setup({ registry: { 'their-jet': OTHERS } });
  s.run('relay.mjs', 'bind', 'my-kart');
  assert.equal(s.reg()['my-kart'].pane, MINE);
  assert.equal(s.reg()['their-jet'].pane, OTHERS);
});
