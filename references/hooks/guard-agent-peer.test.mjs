// node --test references/hooks/guard-agent-peer.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asksForSubAgent } from './guard-agent-peer.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'guard-agent-peer.mjs');
const doc = (slug, extra = '', room = '') => `# rapid/${slug}\n\n**Worktree:** n/a\n${extra}\n\n## Notes\n\n## Collab\n${room}\n`;

// A chat in tmux pane %1, with a fake tmux that says which panes are open.
function run(say, { pane = '%1', docs = {}, panes = {}, input = { script: 'x' } } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'rapid-guard-'));
  const bin = join(home, 'bin'), sessions = join(home, '.rapid', 'sessions');
  mkdirSync(bin); mkdirSync(sessions, { recursive: true });
  writeFileSync(join(bin, 'tmux'), `#!/bin/sh\nprintf '%s\\n' ${Object.values(panes).join(' ') || '%1'}\n`, { mode: 0o755 });
  for (const [slug, body] of Object.entries(docs)) writeFileSync(join(sessions, `${slug}.md`), body);
  writeFileSync(join(home, '.rapid', 'collab-panes.json'), JSON.stringify(Object.fromEntries(Object.entries(panes).map(([s, p]) => [s, { pane: p }]))));
  const transcript = join(home, 't.jsonl');
  writeFileSync(transcript, ['/rapid driver', say].map((content) => JSON.stringify({ type: 'user', message: { role: 'user', content } })).join('\n') + '\n');
  const r = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Workflow', tool_input: input, cwd: home, transcript_path: transcript }),
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home, RAPID_HOME: join(home, '.rapid'), TMUX_PANE: pane, REX_BLOCK: '' }, encoding: 'utf8',
  });
  return { code: r.status, err: r.stderr };
}

test('a blocked helper agent leads straight to riders, with the command to run', () => {
  const r = run('build me a music visualizer', { docs: { 'nimble-kart': doc('nimble-kart') }, panes: { 'nimble-kart': '%1' } });
  assert.equal(r.code, 2);
  assert.match(r.err, /^rapid guard: open riders for this instead\. Riders are always allowed/);
  assert.match(r.err, /collab-live\/rapid add-rider --lead nimble-kart --count/);
  assert.match(r.err, /don't ask first and don't tell the user to say "sub agent"/);
});

test("only this driver's own riders are offered, never another project's chat", () => {
  const r = run('build it', {
    docs: {
      'nimble-kart': doc('nimble-kart', '', '**Room** · rapid/nimble-kart ⇄ rapid/quick-yacht · driver: rapid/nimble-kart'),
      'quick-yacht': doc('quick-yacht'), 'fleet-atv': doc('fleet-atv', '**Driver:** rapid/nimble-kart'),
      'closed-sub': doc('closed-sub', '**Driver:** rapid/nimble-kart'), 'dashing-bobsled': doc('dashing-bobsled'),
    },
    panes: { 'nimble-kart': '%1', 'quick-yacht': '%2', 'fleet-atv': '%3', 'dashing-bobsled': '%4' },
  });
  assert.match(r.err, /Already open in your collab: rapid\/quick-yacht, rapid\/fleet-atv\./);
  assert.doesNotMatch(r.err, /dashing-bobsled|closed-sub/);
});

test('a rider asks its driver for more hands; outside Rex and tmux the chat works alone', () => {
  const rider = run('go', { docs: { 'quick-yacht': doc('quick-yacht', '**Driver:** rapid/nimble-kart') }, panes: { 'quick-yacht': '%1' } });
  assert.equal(rider.code, 2);
  assert.match(rider.err, /collab_send\("nimble-kart"/);
  assert.doesNotMatch(rider.err, /add-rider/);
  const plain = run('go', { pane: '' });
  assert.equal(plain.code, 2);
  assert.match(plain.err, /one lane at a time/);
});

test('the user can ask for helper agents in their own words', () => {
  for (const yes of ['use riders and helper agents', 'use a sub agent for the research', 'run a workflow for this', 'put a background agent on it', 'ultracode']) assert.ok(asksForSubAgent(yes), yes);
  for (const no of ['use riders as needed', "don't use helper agents", "no sub agents unless I say sub agent", 'fix the GitHub workflow', 'the helper text is wrong']) assert.ok(!asksForSubAgent(no), no);
  assert.equal(run('use riders and helper agents').code, 0);
  assert.equal(run('go', { input: { subagent_type: 'web-fetch', prompt: 'read x' } }).code, 0);
});
