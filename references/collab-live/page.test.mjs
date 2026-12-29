// node --test references/collab-live/page.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { address, appName, isAway, isLocal, viewer } from './page.mjs';

test('addresses are read the way a browser reads them', () => {
  assert.equal(address('3000'), 'http://localhost:3000');
  assert.equal(address('localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(address('example.com'), 'https://example.com');
  assert.equal(address('http://x.dev'), 'http://x.dev');
  assert.equal(isLocal('http://localhost:3000'), true);
  assert.equal(isLocal('https://localhost.example.com'), false);
});
test('the page opens on the computer showing the chat', () => {
  const app = (client_id, kind) => ({ client_id, info: { kind: 'app' }, principal: { kind }, connection_state: 'connected' });
  const mini = app('a', 'peer'), book = app('b', 'tailscale');
  assert.equal(viewer([mini, book], 'b'), book);
  assert.equal(viewer([mini, book], ''), null, 'two apps and no owner: not guessed');
  assert.equal(viewer([{ ...mini, connection_state: 'lost' }, book], ''), book);
  assert.deepEqual([isAway(mini), isAway(book), isAway(null)], [false, true, false]);
});
test('a browser is named the way people say it', () => {
  assert.deepEqual(['dia', 'Chrome', 'safari'].map(appName), ['Dia', 'Google Chrome', 'Safari']);
});
