// node --test references/hooks/rider-voice.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sentText, hasTriedList } from './refusal-check.mjs';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'rider-voice.mjs');
const JOINED = '## Collab\n- [10:00] collab opened with rapid/nimble-kart — room: rapid/nimble-kart · driver: rapid/nimble-kart (you are a rider)\n';
const LONG = 'The page is built.\n\n- **Header:** one row\n- **Footer:** gone';

function run(event, { reply, ask = '[collab from rapid/nimble-kart to rapid/quick-yacht] do it', rider = JOINED, driverDoc = true, pane = true, cwd = 'quick-yacht', ...extra } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'rapid-voice-'));
  const rapid = join(home, '.rapid');
  mkdirSync(join(rapid, 'sessions'), { recursive: true });
  const doc = (slug, rest) => writeFileSync(join(rapid, 'sessions', `${slug}.md`), `# rapid/${slug}\n**Worktree:** ${join(home, slug)}\n${rest}`);
  doc('quick-yacht', rider);
  if (driverDoc) doc('nimble-kart', '## Collab\n**Room** · rapid/nimble-kart ⇄ rapid/quick-yacht · driver: rapid/nimble-kart\n');
  writeFileSync(join(rapid, 'collab-panes.json'), JSON.stringify(pane ? { 'nimble-kart': { pane: '%1' } } : {}));
  const transcript = join(home, 't.jsonl');
  writeFileSync(transcript, JSON.stringify({ type: 'user', message: { content: ask } }) + '\n');
  const payload = { hook_event_name: event, cwd: join(home, cwd), transcript_path: transcript, prompt: ask, last_assistant_message: reply, ...extra };
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), env: { ...process.env, HOME: home, RAPID_HOME: rapid }, encoding: 'utf8' });
  assert.equal(r.stderr.includes('Error'), false, r.stderr);
  return { code: r.status, err: r.stderr, out: r.stdout ? JSON.parse(r.stdout) : null };
}

test('a rider\'s report or question is sent back to go to the driver', () => {
  assert.match(run('Stop', { reply: LONG }).out.reason, /collab_send to nimble-kart/);
  assert.equal(run('Stop', { reply: 'Can the new tables go live?' }).out.decision, 'block');
  assert.equal(run('Stop', { reply: LONG, ask: 'why are there 170 icons?' }).out.decision, 'block', 'also when the user typed there');
  assert.equal(run('Stop', { reply: LONG, rider: '**Driver:** rapid/nimble-kart via macbook\n', driverDoc: false, pane: false }).out.decision, 'block', 'driver on another Mac');
});

test('one short line passes, a second try passes, and "answer here" passes', () => {
  assert.equal(run('Stop', { reply: 'Sent to nimble-kart.' }).out, null);
  assert.equal(run('Stop', { reply: LONG, stop_hook_active: true }).out, null);
  assert.equal(run('Stop', { reply: LONG, ask: 'just answer me here' }).out, null);
});

test('drivers, solo chats and riders whose driver is gone talk to the user', () => {
  assert.equal(run('Stop', { reply: LONG, cwd: 'nimble-kart' }).out, null);
  assert.equal(run('Stop', { reply: LONG, cwd: 'elsewhere' }).out, null);
  assert.equal(run('Stop', { reply: LONG, rider: '' }).out, null);
  assert.equal(run('Stop', { reply: LONG, driverDoc: false }).out, null);
  assert.equal(run('Stop', { reply: LONG, pane: false }).out, null);
  assert.equal(run('UserPromptSubmit', { cwd: 'nimble-kart' }).out, null);
  assert.equal(run('PreToolUse', { tool_name: 'AskUserQuestion', cwd: 'nimble-kart' }).code, 0);
});

test('a rider is reminded before each turn and can\'t open a question dialog', () => {
  assert.match(run('UserPromptSubmit').out.hookSpecificOutput.additionalContext, /your driver is rapid\/nimble-kart/);
  const q = run('PreToolUse', { tool_name: 'AskUserQuestion' });
  assert.equal(q.code, 2);
  assert.match(q.err, /\[Q→user\]/);
});

test('the refusal check reads what the rider sent its driver', () => {
  const calls = ['Bash ls', 'mcp__rapid-collab__collab_send {"to":"nimble-kart","message":"Couldn\'t get it.\\nWhat I tried:\\n- ssh: no answer"}'];
  assert.ok(hasTriedList(sentText(calls)));
});
