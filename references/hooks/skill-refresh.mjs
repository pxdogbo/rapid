#!/usr/bin/env node
// rapid · hooks/skill-refresh — UserPromptSubmit.
//
// A chat keeps the copy of the rapid skill it loaded. A chat opened two days
// ago goes on following the rules it read then, however many updates have
// landed since. On each user message in a chat that loaded rapid, this hook
// compares when the skill text last entered the chat (the skill load, or a
// full re-read of SKILL.md) with when SKILL.md last changed on disk. If the
// file is newer, it tells the agent to re-read it before handling the message.
// Once the agent re-reads it, the hook goes quiet again.
//
// Reads Claude Code transcripts and Codex rollouts. Silent outside chats that
// loaded rapid; fails open (any error → no output).

import { readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { readPayload } from './_shared.mjs';
import { stale } from './install.mjs';

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILL_MD = join(SKILL_DIR, 'SKILL.md');
const SKILL_LOAD = /Base directory for this skill: \S*\/rapid\s/;
const SKILL_PATH = /\/rapid\/SKILL\.md\b/;

// A shell command that reads most of SKILL.md: cat / nl, or sed -n 'a,bp'
// spanning 400+ lines. A grep for the version line is not a re-read.
function shellRead(cmd) {
  if (!SKILL_PATH.test(cmd)) return false;
  if (/\b(cat|nl)\s+[^|;&]*rapid\/SKILL\.md/.test(cmd)) return true;
  const m = cmd.match(/sed\s+-n\s+['"]?(\d+),(\d+)p/);
  return !!m && Number(m[2]) - Number(m[1]) >= 400;
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('\n');
}

// When the skill text last entered this chat, as epoch ms (0 = never).
function lastSkillLoad(path) {
  let last = 0;
  const raw = readFileSync(path, 'utf8');
  for (const line of raw.split('\n')) {
    if (!line || !(line.includes('rapid') && (line.includes('SKILL.md') || line.includes('Base directory')))) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const at = Date.parse(r.timestamp || '') || 0;
    let hit = false;
    // Claude Code: the skill load, a full Read, or a cat of SKILL.md.
    if (r.type === 'user' && SKILL_LOAD.test(textOf(r.message?.content))) hit = true;
    if (r.type === 'assistant' && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type !== 'tool_use') continue;
        const inp = b.input || {};
        if (b.name === 'Read' && SKILL_PATH.test(inp.file_path || '') &&
            !(Number(inp.offset) > 1) && !(Number(inp.limit) < 1000)) hit = true;
        if (b.name === 'Bash' && shellRead(String(inp.command || ''))) hit = true;
      }
    }
    // Codex: a shell call that reads SKILL.md.
    if (r.type === 'response_item') {
      const p = r.payload || {};
      if (/function_call|custom_tool_call|local_shell_call/.test(p.type || '')) {
        const call = JSON.stringify(p.input ?? p.arguments ?? p.action ?? '');
        if (shellRead(call.replace(/\\"/g, '"'))) hit = true;
      }
    }
    if (hit && at > last) last = at;
  }
  return last;
}

// An update changed the hook list or the refusal judge: refresh the hooks in
// every harness in the background, so the prompt never waits on it.
function refreshHooks() {
  try {
    if (!stale()) return;
    spawn(process.execPath, [join(SKILL_DIR, 'references', 'hooks', 'install.mjs'), '--ensure'], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

async function main() {
  refreshHooks();
  const payload = await readPayload();
  const transcript = payload?.transcript_path;
  if (!transcript) return;
  const loaded = lastSkillLoad(transcript);
  if (!loaded) return; // this chat never loaded rapid
  const changed = statSync(SKILL_MD).mtimeMs;
  if (changed <= loaded + 1000) return;
  const version = (readFileSync(SKILL_MD, 'utf8').match(/^version:\s*(\S+)/m) || [])[1] || 'a newer version';
  const msg =
    `rapid skill updated: SKILL.md (now ${version}) changed on disk after this chat loaded it, ` +
    `so the rules you are following are out of date. Before handling this message, re-read the whole file ` +
    `with the Read tool: ${SKILL_MD} (CHANGELOG.md in the same folder lists what changed). ` +
    `Follow the new version from now on. Your session doc and queue carry over unchanged; ` +
    `don't mention the reload to the user unless they ask.`;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: msg },
  }) + '\n');
}

main().catch(() => {}).finally(() => process.exit(0));
