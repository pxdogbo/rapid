import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dialogText, target } from './question-check.mjs';

const SCRIPT = fileURLToPath(new URL('./question-check.mjs', import.meta.url));
function chat(said) {
  const home = mkdtempSync(join(tmpdir(), 'rapid-q-'));
  const transcript_path = join(home, 't.jsonl');
  writeFileSync(transcript_path, said.map((content) => JSON.stringify({ type: 'user', message: { content } })).join('\n') + '\n');
  return (tool_name, tool_input, ...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', transcript_path, cwd: home, tool_name, tool_input }), encoding: 'utf8', env: { ...process.env, RAPID_HOME: home } });
    return { code: r.status, why: r.stderr };
  };
}
const dialog = (question) => ({ questions: [{ question, options: [{ label: 'Yes' }, { label: 'No' }] }] });

test('a dialog with an obvious yes is stopped once, then let through', () => {
  const run = chat(['tag the products']);
  const q = dialog('Do you want Find products made faster and more accurate?');
  assert.equal(run('AskUserQuestion', q).code, 2);
  assert.equal(run('AskUserQuestion', q).code, 0);
});

test('real questions, and messages that are no question for the user, open', () => {
  const run = chat(['tag the products']);
  assert.equal(run('AskUserQuestion', dialog('Side panel or pop-up?')).code, 0);
  assert.equal(run('mcp__rapid-collab__collab_send', { message: 'Want me to fix the search too?' }).code, 0);
  assert.equal(run('mcp__rapid-collab__collab_send', { message: '[Q→user] Should I fix the search too?' }).code, 2);
  assert.equal(run('mcp__x__generate_video', { model: 'kling' }).code, 0, 'no model check without --judge');
});

test('dialog text and the model of a call', () => {
  assert.equal(dialogText({ questions: [{ question: 'Which?', options: [{ label: 'A', description: 'first' }] }] }), 'Which?\n- A: first');
  assert.equal(target('mcp__higgsfield__generate_video', { params: { model: 'kling-3' } }), 'higgsfield kling-3');
});

test('a call with another model than the one named is stopped', { skip: !process.env.RAPID_TEST_JUDGE }, () => {
  const run = chat(['generate this image as a video with muse video']);
  assert.equal(run('mcp__higgsfield__generate_video', { model: 'kling-3', prompt: 'slow pan' }, '--judge').code, 2);
  assert.equal(run('mcp__higgsfield__generate_video', { model: 'muse-video', prompt: 'slow pan' }, '--judge').code, 0);
});
