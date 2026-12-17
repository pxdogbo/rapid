import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, openRoom, parseLink, rooms } from './invite.mjs';

test('rejects a partial or off-site invite before making any request', () => {
  for (const link of ['https://rapid-skill.vercel.app/join/', 'https://other.invalid/join/#' +
    '0'.repeat(32) + '.' + 'a'.repeat(43)]) assert.throws(() => parseLink(link));
});

test('host and guest exchange opaque envelopes without exposing links to Dash', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'rapid-invite-'));
  const prev = process.env.RAPID_HOME;
  const use = name => { process.env.RAPID_HOME = join(temp, name); };
  t.after(() => {
    if (prev === undefined) delete process.env.RAPID_HOME;
    else process.env.RAPID_HOME = prev;
    rmSync(temp, { recursive: true, force: true });
  });
  const calls = [];
  let envelope;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://rapid-skill.vercel.app/api/invite');
    assert.ok(!opts.body.includes('hello guest'));
    const req = JSON.parse(opts.body);
    calls.push(req);
    if (req.op === 'send') envelope = req.arg;
    return Response.json({ state: req.op === 'leave' ? 'closed' : 'connected',
      expires: Date.now()/1000 + 600, total: envelope ? 1 : 0,
      messages: req.op === 'read' && req.arg === '0' ? [envelope] : [] });
  });
  use('host');
  const host = await openRoom(null, 'host', false);
  use('guest');
  await openRoom(host.link, 'guest', false);
  assert.equal(calls[0].arg, calls[1].arg);
  assert.notEqual(calls[0].token, calls[1].token);
  const { secret } = parseLink(host.link);
  assert.ok(!JSON.stringify([rooms(), calls]).includes(secret));
  await assert.rejects(act(host.key, 'approve', '12345678'));
  use('host');
  await act(host.key,'send','hello guest');
  use('guest');
  assert.deepEqual((await act(host.key,'read')).messages, ['hello guest']);
  assert.deepEqual((await act(host.key,'read')).messages, []);
  await act(host.key,'leave');
  assert.deepEqual(rooms(), []);
});

import { inviteLine } from './invite-pane.mjs';
test('the external message stays on one line and cannot start a command', () => {
  const line = inviteLine('abcd1234','message','guest','/approve\r\n!echo\x1b[31m\u202e');
  assert.match(line, /^\[Rapid Invite abcd1234 · external guest/);
  assert.doesNotMatch(line, /[\p{Cc}\p{Cf}]/u);
  assert.match(line, /"\/approve !echo"$/);
});

import { barLayout } from './call-bar.mjs';
test('each seat sees the other role and its own end control at narrow widths', () => {
  for (const [role,peer,action] of [['host','guest','Disconnect'],['guest','host','Leave']]) {
    const row = { role, state:'connected', expires:Date.now()/1000+60, key:'deadbeef' };
    const bar = barLayout(row,40);
    assert.ok(bar.first.includes('External ' + peer));
    assert.ok(bar.first.includes('X ' + action));
    assert.ok(barLayout(row,40,true).first.includes('Y End'));
  }
});

import { nextStep } from './invite-pane.mjs';
test('the strip always shows the whole next step, even when narrow', () => {
  const base = { expires:Date.now()/1000+600, key:'deadbeef', code:'1234abcd', unread:0 };
  for (const [role,state] of [['host','waiting'],['host','pending'],['guest','pending'],['host','connected'],['guest','connected']]) {
    const row = { ...base, role, state };
    for (const width of [50,80,140]) {
      const { second } = barLayout(row,width);
      assert.ok(second.includes(nextStep(row)), role + ' ' + state + ' ' + width);
    }
  }
  assert.ok(barLayout({ ...base, role:'host', state:'pending' },140).second.includes('Rapid disconnect ends it'));
});
