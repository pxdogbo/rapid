// node --test references/collab-live/opencode.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { choose, match } from './opencode.mjs';

const OC = join(dirname(fileURLToPath(import.meta.url)), 'opencode.mjs');
const models = [
  { id: 'kimi', providerID: 'opencode', variants: [{ id: 'high' }] },
  { id: 'kimi', providerID: 'other', variants: [] },
  { id: 'deep', providerID: 'other', variants: [{ id: 'high' }, { id: 'max' }] },
];
const driver = { id: 'deep', providerID: 'other', variant: 'high' };

test('a rider runs its driver\'s model unless one is named', () => {
  assert.deepEqual(choose('', '', models, driver), driver);
  assert.deepEqual(choose('', 'max', models, driver), { ...driver, variant: 'max' });
  assert.deepEqual(choose('opencode/kimi', '', models, driver), { id: 'kimi', providerID: 'opencode' });
  assert.deepEqual(choose('kimi', '', models, driver), { id: 'kimi', providerID: 'other' });
  assert.equal(choose('', '', models, { id: 'gone', providerID: 'venice' }), null);
  const main = { id: 'kimi', providerID: 'opencode' };
  assert.deepEqual(choose('', '', models, null, main), main);
  assert.deepEqual(choose('', '', models, { id: 'gone', providerID: 'venice' }, main), main);
  assert.deepEqual(choose('', '', models, driver, main), driver);
  assert.equal(choose('', '', models, null, { id: 'gone', providerID: 'venice' }), null);
  assert.throws(() => choose('venice/x', '', models, driver), /no model "venice\/x" that is on/);
  assert.throws(() => choose('deep', 'low', models, driver), /high, max/);
});

test('spoken provider names find the provider', () => {
  const all = [{ id: 'vercel', name: 'Vercel AI Gateway' }, { id: 'venice', name: 'Venice' }, { id: 'kilo', name: 'Kilo Gateway' }, { id: 'neon', name: 'Neon' }];
  for (const w of ['vercel', 'Vercel gateway', 'Vercel AI Gateway']) assert.deepEqual(match(w, all).map((p) => p.id), ['vercel']);
  assert.equal(match('gateway', all).length, 0);
});

// An OpenCode 2 stand-in: no --model in its help, answers the few API calls.
function machine(config, help = '  --session, -s string\n  --prompt, -p string', session = 'ses_d') {
  const home = mkdtempSync(join(tmpdir(), 'rapid-oc-')), bin = join(home, 'opencode'), dir = join(home, '.config', 'opencode');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'opencode.json'), JSON.stringify(config));
  writeFileSync(bin, `#!/usr/bin/env node
const [c, m, p, , d] = process.argv.slice(2);
if (c === '--help') console.log(${JSON.stringify(help)});
else if (c === 'api') {
  const r = { '/api/model': ${JSON.stringify(models)}, '/api/integration': [{ id: 'vercel', name: 'Vercel AI Gateway' }, { id: 'venice', name: 'Venice' }], '/api/provider': [], '/api/session/ses_d': { model: ${JSON.stringify(driver)} } }[p];
  if (m === 'POST') { require('fs').writeFileSync(${JSON.stringify(join(home, 'made'))}, d); console.log('{"data":{"id":"ses_new"}}'); } else console.log(JSON.stringify({ data: r }));
}`);
  chmodSync(bin, 0o755);
  const run = (...a) => spawnSync(process.execPath, [OC, ...a], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, RAPID_OPENCODE: bin, OPENCODE_SESSION_ID: session } });
  return { home, run, config: () => JSON.parse(readFileSync(join(dir, 'opencode.json'), 'utf8')) };
}

test('off and on change only the list of providers that are off', () => {
  const m = machine({ model: 'other/deep', provider: { venice: { options: { apiKey: 'k' } } } });
  assert.equal(m.run('providers', 'off', 'venice', 'Vercel gateway').status, 0);
  assert.deepEqual(m.config().disabled_providers, ['venice', 'vercel']);
  m.run('providers', 'on', 'venice', 'vercel');
  assert.deepEqual(m.config(), { model: 'other/deep', provider: { venice: { options: { apiKey: 'k' } } } });
  const bad = m.run('providers', 'off', 'nope');
  assert.equal(bad.status, 1); assert.match(bad.stderr, /no single provider/);
});

test('a rider on OpenCode 2 opens a session that already has the model', () => {
  const m = machine({});
  assert.equal(m.run('args', m.home).stdout, '--session\nses_new\n');
  assert.deepEqual(JSON.parse(readFileSync(join(m.home, 'made'), 'utf8')).model, driver);
  assert.equal(m.run('args', m.home, '--model', 'nope').status, 1);
});

test('a rider of a driver that is not OpenCode opens on the default model', () => {
  const m = machine({ model: 'opencode/kimi#high' }, undefined, '');
  assert.equal(m.run('args', m.home).stdout, '--session\nses_new\n');
  assert.deepEqual(JSON.parse(readFileSync(join(m.home, 'made'), 'utf8')).model, { id: 'kimi', providerID: 'opencode', variant: 'high' });
});

test('OpenCode 1 still gets --model', () => {
  const m = machine({}, '  -m, --model  model to use');
  assert.equal(m.run('args', m.home, '--model', 'a/b').stdout, '--model\na/b\n');
});
