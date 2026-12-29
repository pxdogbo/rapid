// node --test references/collab-live/typing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstMessage, readBox, strayAfter } from './typing.mjs';

const E = '\x1b[';
const rule = `${E}38;5;244m${'─'.repeat(40)}`;
const claude = (rows, hint = '') => readBox(['⏺ Done.', `${E}38;5;248m ◐ medium · /effort${hint}`, rule, ...rows, rule, '  ⏵⏵ auto mode on']);
const codex = (rows) => readBox([rule, `${E}1m${E}39m›${E}0m ${rows[0]}`, ...rows.slice(1), rule, '  GPT · ~/w']);
const openCode = (row) => readBox([
  `  ${E}38;2;118;153;254m┃${E}38;2;255;255;255m   `, `  ┃  ${row}   `, '  ┃', '  ┃  Build · Some Model', `  ╹${'▀'.repeat(40)}`, '  ctrl+p commands']);

test('an empty box, a placeholder and a suggested message are not a draft', () => {
  assert.equal(claude([`${E}39m❯ `]).text, '');
  assert.equal(claude([`${E}39m❯ ${E}2mrun the tests${E}0m`]).text, '');
  assert.equal(claude([`❯ ${E}7mr${E}0;2mun the tests${E}0m`]).text, '', 'cursor drawn on its first letter');
  assert.equal(codex([`${E}2mAsk Codex to do anything${E}0m`]).text, '');
  assert.equal(openCode(`${E}38;2;128;128;128mAsk anything…${E}38;2;255;255;255m`).text, '');
});

test('what the user typed is read back exactly', () => {
  assert.deepEqual(claude([`${E}39m❯ first line`, '  second line']), { agent: 'claude', text: 'first line\nsecond line', rows: 2, shell: false, stashed: false });
  assert.equal(claude(['❯ i']).text, 'i');
  assert.equal(claude([`${E}38;2;2;2;2m❯ colored`]).text, 'colored', 'a 2 inside a color is not faint');
  assert.equal(codex(['one line']).agent, 'codex');
  assert.equal(codex(['one line', '  two']).rows, 2);
  assert.deepEqual([openCode('my draft').text, openCode('my draft').rows], ['my draft', 1]);
});

test("shell mode and a draft already set aside are noticed", () => {
  assert.equal(claude(['! ']).shell, true);
  assert.equal(claude(['❯ x'], ' · draft stashed').stashed, true);
  assert.equal(claude(['❯ i stashed it']).stashed, false);
});

test('a screen without a chat box is not mistaken for one', () => {
  assert.equal(readBox(['$ ls', 'a b c', '$ ']), null);
});

test('letters typed behind the message are found, and only those', () => {
  assert.equal(strayAfter('reply with the word (olive). k37', 'reply with the word (olive).'), ' k37');
  assert.equal(strayAfter('reply with the\nword (olive).', 'reply with the word (olive).'), '');
  assert.equal(strayAfter('[Pasted text #1 +9 lines]', 'reply with the word (olive).'), '');
});

test("OpenCode's first message left unsent in the box is noticed", () => {
  const words = 'Use the rapid skill: join this collab (/rapid collab)';
  const screen = (rows, above = []) => [...above, '  ┃', ...rows.map((r) => `  ┃  ${r}   `), '  ┃', '  ┃  Some Model · high', `  ╹${'▀'.repeat(30)}`, '  ~/w'];
  const wrapped = ['Use the rapid skill:', 'join this collab (/', 'rapid collab)'];
  assert.equal(firstMessage(screen(wrapped), words), 'held');
  assert.equal(firstMessage(screen([...wrapped, 'and more']), words), '', 'the user added to it: theirs to send');
  assert.equal(firstMessage(screen(['']), words), '', 'not filled in yet');
  assert.equal(firstMessage(screen([''], [...wrapped.map((r) => `  ┃  ${r}`), '']), words), 'sent');
});
