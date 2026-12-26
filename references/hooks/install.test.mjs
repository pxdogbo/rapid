// node --test references/hooks/install.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const INSTALL = join(dirname(fileURLToPath(import.meta.url)), 'install.mjs');
const run = (home, ...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [INSTALL, ...args, '--force'], { env: { ...process.env, HOME: home, RAPID_HOME: join(home, '.rapid'), XDG_CONFIG_HOME: join(home, '.config'), CODEX_HOME: '' }, encoding: 'utf8' }) };
  } catch (e) { return { code: e.status, out: String(e.stdout) }; }
};

test('installs into every harness, keeps foreign hooks, is idempotent, and removes cleanly', () => {
  const home = mkdtempSync(join(tmpdir(), 'rapid-install-'));
  mkdirSync(join(home, '.claude'));
  mkdirSync(join(home, '.codex'));
  mkdirSync(join(home, '.config', 'opencode'), { recursive: true });
  const foreign = { type: 'command', command: '/bin/echo mine' };
  const old = { type: 'command', command: 'node ~/.claude/skills/rapid/references/hooks/mark-pushed.mjs' };
  writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ theme: 'dark', hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [foreign] }], PostToolUse: [{ matcher: 'Bash', hooks: [old] }], Stop: [{ hooks: [{ type: 'prompt', prompt: "You are rapid's refusal check. old" }] }] } }));

  writeFileSync(join(home, '.zshrc'), 'export A=1\nalias rapid=/x/rapid\nalias Rapid=rapid RAPID=rapid\nalias rapid-kill=\'rapid kill\'\n');
  writeFileSync(join(home, '.bashrc'), 'export B=1\n');
  assert.equal(run(home, '--check').code, 1);
  run(home);
  const zsh = readFileSync(join(home, '.zshrc'), 'utf8');
  assert.equal((zsh.match(/Rabbit=rapid/g) || []).length, 1, 'spoken spellings added once');
  assert.match(zsh, /alias rapid=\/x\/rapid\nalias Rapid=rapid RAPID=rapid rabbit=rapid Rabbit=rapid RABBIT=rapid/);
  assert.equal(readFileSync(join(home, '.bashrc'), 'utf8'), 'export B=1\n', 'no alias added where rapid has none');
  const claude = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
  assert.equal(claude.theme, 'dark');
  const cmds = JSON.stringify(claude.hooks);
  assert.ok(cmds.includes('/bin/echo mine'), 'foreign hook kept');
  assert.ok(!cmds.includes('.claude/skills/rapid'), 'old rapid entry replaced');
  assert.equal((cmds.match(/mark-pushed\.mjs/g) || []).length, 1, 'no duplicate');
  assert.ok(!cmds.includes('"type":"prompt"'), 'old prompt judge replaced');
  assert.ok(cmds.includes('refusal-check.mjs --judge'), 'refusal judge as a command hook');
  const codex = JSON.parse(readFileSync(join(home, '.codex', 'hooks.json'), 'utf8'));
  assert.ok(JSON.stringify(codex).includes('refusal-check.mjs'));
  assert.ok(existsSync(join(home, '.config', 'opencode', 'plugins', 'rapid.js')));

  assert.equal(run(home, '--check').code, 0, 'up to date after install');
  assert.equal(run(home, '--ensure').out.trim(), '', 'ensure is silent when current');

  run(home, '--remove');
  const after = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
  assert.deepEqual(after.hooks, { PreToolUse: [{ matcher: 'Bash', hooks: [foreign] }] });
  assert.ok(!existsSync(join(home, '.config', 'opencode', 'plugins', 'rapid.js')));
});
