// node --test references/hooks/guard-new-chat.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'guard-new-chat.mjs');
const LAUNCH = 'cd ~/Developer/DiceAI && rex run -s e5183a --focus=false --interactive -- env RAPID_ROLE=driver claude --model opus "/rapid start swift-gondola"';

function run(command, lastUserMessage, rapid = true) {
  const home = mkdtempSync(join(tmpdir(), 'rapid-guard-'));
  const transcript = join(home, 't.jsonl');
  const lines = [];
  if (rapid) lines.push({ type: 'user', message: { role: 'user', content: '/rapid' } });
  lines.push({ type: 'user', message: { role: 'user', content: lastUserMessage } });
  writeFileSync(transcript, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: home, transcript_path: transcript };
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(payload), env: { ...process.env, HOME: home, RAPID_HOME: join(home, '.rapid'), TMUX_PANE: '', REX_BLOCK: '' }, encoding: 'utf8' });
  return { code: r.status, err: r.stderr };
}

test('a rapid chat opening an agent in a new tab is sent to rider instead', () => {
  const r = run(LAUNCH, "Let's have a new driver just for that");
  assert.equal(r.code, 2);
  assert.match(r.err, /add-rider/);
  assert.match(r.err, /Never tell the user to go talk to another chat/);
});

test('allowed: the user asked for a new tab, a chat without rapid, rapid launchers, reads', () => {
  assert.equal(run(LAUNCH, 'open it in a new tab please').code, 0);
  assert.equal(run(LAUNCH, 'new driver for that', false).code, 0);
  assert.equal(run('~/.claude/skills/rapid/references/collab-live/rapid add-rider --lead x --agent claude', 'rider 1').code, 0);
  assert.equal(run('rex tabs list | grep claude', 'what is open?').code, 0);
});

test('typing /model or /effort into another chat is blocked: it changes the default for every chat', () => {
  const sent = 'sleep 25; rex send -b block:01a2995b "/model claude-opus-5-5" 2>&1|tail -1; rex send -b block:01a2995b --enter';
  const r = run(sent, 'use the best model for it');
  assert.equal(r.code, 2);
  assert.match(r.err, /--model opus --effort xhigh/);
  assert.equal(run('rex send -b block:x "/effort xhigh"', 'go', false).code, 2);
  assert.equal(run("tmux send-keys -t %3 '/model opus' Enter", 'go').code, 2);
  assert.equal(run('node relay.mjs type %3 /model sonnet', 'go').code, 2);
});

test('allowed: the user typed /model themselves, text that only mentions it, launch flags', () => {
  assert.equal(run('rex send -b block:x "/model opus"', 'send /model opus to that pane').code, 0);
  assert.equal(run('rex send -b block:x "check src/model/index.ts"', 'go').code, 0);
  assert.equal(run('grep -rn "/model" docs', 'go').code, 0);
  assert.equal(run('~/.claude/skills/rapid/references/collab-live/rapid add-rider --lead x --model opus --effort xhigh', 'rider 1 on opus').code, 0);
});
