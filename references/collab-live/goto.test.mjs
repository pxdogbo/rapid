// Going to an open driver: the Rex app must be told which tab to show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MUX = join(dirname(fileURLToPath(import.meta.url)), 'mux.mjs');
const id = (n) => `block:00000000-0000-0000-0000-00000000000${n}`;
const [ME, SAME_TAB, OTHER_TAB, OTHER_SESSION] = [1, 2, 3, 4].map(id);

// A stand-in `rex` that knows four panes and writes down what it was asked.
function go(target, { remoteControl = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rapid-goto-'));
  const log = join(dir, 'log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'rex'), `#!${process.execPath}
const a = process.argv.slice(2).filter((x) => x !== '--autostart=false');
a.splice(a.indexOf('--timeout'), 2);
require('fs').appendFileSync(${JSON.stringify(log)}, a.join(' ') + '\\n');
const at = { '${ME}': ['s1', 'w1'], '${SAME_TAB}': ['s1', 'w1'], '${OTHER_TAB}': ['s1', 'w2'], '${OTHER_SESSION}': ['s2', 'w3'] };
if (a[0] === 'block') console.log(JSON.stringify({ session_id: at[a[2]][0], block: { window_id: at[a[2]][1], label: 'app · driver · x' } }));
else if (a[0] === 'client') console.log(JSON.stringify({ clients: [{ client_id: 'mac', info: { kind: 'app' } }, { client_id: 'cli', info: { kind: 'cli' } }] }));
else if (a[0] === 'ls') console.log(JSON.stringify({ sessions: [{ session_id: 's1', label: 'one' }, { session_id: 's2', label: 'two' }] }));
else if (a[0] === '-C' && ${!remoteControl}) process.exit(1);
`);
  chmodSync(join(dir, 'rex'), 0o755);
  const env = { ...process.env, RAPID_REX: join(dir, 'rex'), REX_BLOCK: ME };
  delete env.TMUX_PANE; delete env.TMUX;
  const r = spawnSync(process.execPath, [MUX, 'goto', target], { env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, asked: readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('-C') || l.startsWith('focus')) };
}

test('a driver in another tab of this session: the app is told to show that tab', () => {
  const r = go(OTHER_TAB);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.asked, [`focus ${OTHER_TAB} -s ${OTHER_TAB}`, '-C mac do session.select session_id=s1 window_id=w2']);
});
test('a driver in another session: the app shows its session and tab', () => {
  const r = go(OTHER_SESSION);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.asked.at(-1), '-C mac do session.select session_id=s2 window_id=w3');
});
test('a driver beside this pane: only the focus moves', () => {
  assert.deepEqual(go(SAME_TAB).asked, [`focus ${SAME_TAB} -s ${SAME_TAB}`]);
});
test("the app refuses: it doesn't claim to have switched, and says where to click", () => {
  const r = go(OTHER_TAB, { remoteControl: false });
  assert.equal(r.code, 3);
  assert.match(r.out, /didn't switch/);
  assert.match(r.out, /session "one", the pane "app · driver · x"/);
});
