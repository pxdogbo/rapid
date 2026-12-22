import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('inbox: file a long message, list it, read it once, keep old notes', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rapid-inbox-'));
  mkdirSync(join(home, 'sessions'));
  process.env.RAPID_HOME = home;
  const doc = join(home, 'sessions', 'drv.md');
  writeFileSync(doc, '# rapid/drv\n## Notes\n\n## Inbox\n<!-- c -->\n- [ ] [09:00] rapid/old → rapid/drv: hello\n\n## Collab\n');
  const { addMail, readMail, parseInbox, isLong, subjectOf } = await import('./inbox.mjs');
  const text = 'Lane 2 done, PR #41. More detail follows here.\nline two\nline three\nline four';
  assert.ok(isLong(text));
  assert.ok(!isLong('ack, on it'));
  assert.equal(subjectOf(text), 'Lane 2 done, PR #41.');
  assert.equal(addMail('drv', 'rid', text), 'M1');
  assert.equal(addMail('drv', 'rid', 'Subject: Blocked\nno key'), 'M2');
  const all = parseInbox(readFileSync(doc, 'utf8'));
  assert.deepEqual(all.map((e) => [e.id, e.from, e.subject, e.unread]),
    [[null, 'old', 'hello', true], ['M1', 'rid', 'Lane 2 done, PR #41.', true], ['M2', 'rid', 'Blocked', true]]);
  assert.deepEqual(all[2].body, ['no key']);
  assert.equal(readMail('drv', 'M1')[0].body.length, 4);
  assert.deepEqual(parseInbox(readFileSync(doc, 'utf8')).map((e) => e.unread), [true, false, true]);
  assert.equal(readMail('drv').length, 2);
  assert.equal(readMail('drv').length, 0);
  assert.match(readFileSync(doc, 'utf8'), /## Collab\n$/);
});

test('inbox: answering a peer marks only its unread messages read', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rapid-inbox-'));
  mkdirSync(join(home, 'sessions'));
  process.env.RAPID_HOME = home;
  const doc = join(home, 'sessions', 'drv2.md');
  writeFileSync(doc, '# rapid/drv2\n## Inbox\n- [ ] [09:00] rapid/other → rapid/drv2: hi\n\n## Collab\n');
  const { addMail, markFrom, parseInbox } = await import('./inbox.mjs');
  addMail('drv2', 'rid', 'Subject: One\nbody');
  addMail('drv2', 'rid@macbook', 'Subject: Two\nbody');
  assert.deepEqual(markFrom('drv2', 'rid'), ['M1', 'M2']);
  assert.deepEqual(parseInbox(readFileSync(doc, 'utf8')).map((e) => e.unread), [true, false, false]);
  assert.deepEqual(markFrom('drv2', 'rid'), []);
  assert.deepEqual(markFrom('nobody', 'rid'), []);
});

test('inbox: a hand-written note above a message does not shift which line gets marked', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rapid-inbox-'));
  mkdirSync(join(home, 'sessions'));
  process.env.RAPID_HOME = home;
  const doc = join(home, 'sessions', 'drv3.md');
  writeFileSync(doc, '# rapid/drv3\n## Inbox\n- [ ] an idea, waiting on owner\n- [ ] [09:00] M1 rapid/rid → rapid/drv3: one\n- [ ] [09:01] M2 rapid/rid → rapid/drv3: two\n');
  const { readMail, parseInbox } = await import('./inbox.mjs');
  readMail('drv3', 'M2');
  assert.deepEqual(parseInbox(readFileSync(doc, 'utf8')).map((e) => e.unread), [true, true, false]);
  readMail('drv3');
  assert.deepEqual(parseInbox(readFileSync(doc, 'utf8')).map((e) => e.unread), [false, false, false]);
});
