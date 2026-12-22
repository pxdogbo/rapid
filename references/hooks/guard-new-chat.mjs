#!/usr/bin/env node
// rapid · guard-new-chat — PreToolUse(Bash) hook. Blocks a rapid chat from
// opening another agent chat by hand in a new tab, window or pane.
//
// WHY: the user talks to ONE driver per project. Every other agent works under
// it as a rider (a pane beside the driver, in its own tab) and reports to it.
// Observed live: asked for "a new driver just for that bug", a driver typed
// `rex run … claude "/rapid start <slug>"` itself, which opened a new tab,
// then told the user "talk to it directly; it reports to you, not to me".
// Riders come from `rapid add-rider` (the `rider` command); a separate chat
// comes from `handoff`, which the user opens with its `/rapid start` line.
//
// MATCH: in a rapid chat only (session worktree, registered pane, or the
// transcript shows /rapid), a shell command that both opens a tab, window,
// session or pane (rex run/tab/split/window/session, tmux new-window/
// new-session/split-window, open -a <terminal>, osascript) and starts an agent
// CLI (claude, codex, opencode). rapid's own launchers (collab-live scripts,
// `rapid add-rider`) are allowed. So is a launch when the user's latest message
// asks for a new tab or window in their own words.
//
// ── /model and /effort typed into another chat ──
// WHY: Claude Code saves /model and /effort as the user's default for EVERY
// chat on the Mac, not just the one it is typed in. Observed: a driver typed
// `/model claude-opus-5-5` and `/effort xhigh` into its riders with `rex send`,
// which pinned every chat to that one version, so the next Opus never showed
// up. A rider's model goes on its launch line instead: `rapid add-rider
// --model opus --effort xhigh`. Blocked in any chat (the harm is the same
// everywhere) unless the user's latest message types the command itself.
// The check lives in this file, so installs that run this hook get it with no
// settings change.
//
// SAFETY: read-only; fails OPEN on any error.

import { readPayload, toolCommand, toolCwd, sessionForCwd, block } from './_shared.mjs';
import { paneSlug, readTranscript } from './guard-agent-peer.mjs';

// Openers: a verb that makes a new tab, window, session or pane. Flags may sit
// between the tool and the verb (`rex -s X run …`, `tmux -L y new-window …`).
const FLAGS = String.raw`(?:\s+-{1,2}[\w-]+(?:[=\s]+(?!-)[^\s-][^\s]*)?)*`;
const OPENS = [
  new RegExp(String.raw`\brex${FLAGS}\s+(?:new|run|split|(?:window|session|block)s?\s+(?:new|create|add|split|open))\b`, 'i'),
  new RegExp(String.raw`\btmux${FLAGS}\s+(?:new-window|neww|new-session|new|split-window|splitw)\b`, 'i'),
  /\bopen\s+(?:-\S+\s+)*-a\s+["']?(?:Terminal|iTerm2?|Ghostty|Warp|WezTerm|kitty|Alacritty)\b/i,
  /\bosascript\b/i,
];
const AGENT = /(?<![\w./-])(?:claude|codex|opencode)(?![\w./-])/i;
const OURS = /collab-live\/|(?<![\/\w-])rapid(?:-driver)?\s+(?:add-rider|rider|riders|writer|writers|start|collab)\b/i;
const USER_ASKED = /\bnew\s+(?:tab|window)\b|\bseparate\s+(?:tab|window)\b|\bits\s+own\s+(?:tab|window)\b/i;

// Typing into another pane: rex send/type, tmux send-keys, the relay's `type`.
const TYPES = /\brex\b[^|;&\n]*\s(?:send|type|paste|input)\b|\btmux\b[^|;&\n]*\ssend(?:-keys)?\b|relay\.mjs['"]?\s+type\b/i;
const SETS_DEFAULT = /(?:^|["'\s])\/(?:model|effort)\b/i;
export function typesModelSwitch(cmd) {
  const c = String(cmd || '');
  return c.split(/\|\||&&|[;\n]/).some((seg) => TYPES.test(seg) && SETS_DEFAULT.test(seg.replace(TYPES, ' ')));
}

// True when one segment of the command opens something and then starts an
// agent CLI in it (the agent word comes after the opener).
export function opensAgentChat(cmd) {
  const c = String(cmd || '');
  if (OURS.test(c)) return false;
  for (const seg of c.split(/\|\||&&|[|;\n]/)) {
    for (const re of OPENS) {
      const m = seg.match(re);
      if (m && AGENT.test(seg.slice(m.index + m[0].length))) return true;
    }
  }
  return false;
}

async function main() {
  const payload = await readPayload();
  const cmd = toolCommand(payload);
  if (typesModelSwitch(cmd)) {
    const last = readTranscript(payload?.transcript_path).last || '';
    if (/(?:^|\s)\/(?:model|effort)\b/i.test(last)) return; // the user typed the command themselves
    block(
      `rapid guard: don't type /model or /effort into another chat.\n` +
      `Claude Code saves them as the user's default for EVERY chat on this Mac, not just that one.\n` +
      `  • Pick a rider's model when you open it, for that chat only:\n` +
      `      <skill-dir>/references/collab-live/rapid add-rider --lead <your-slug> --model opus --effort xhigh\n` +
      `    Use the family name (opus, sonnet) so it keeps up with new versions, unless the user named a version.\n` +
      `  • A rider already running on the wrong model: close it (\`rapid close <slug>\`) and open a new one with --model.\n` +
      `See SKILL.md → "A rider's model".`
    );
    return;
  }
  if (!opensAgentChat(cmd)) return;

  const sess = sessionForCwd(toolCwd(payload));
  const tr = readTranscript(payload?.transcript_path);
  const slug = sess?.slug || paneSlug();
  if (!slug && !tr.rapid) return; // not a rapid chat
  if (USER_ASKED.test(tr.last)) return;

  const lead = slug || '<your-slug>';
  block(
    `rapid guard: don't open an agent chat yourself in a new tab, window or pane.\n` +
    `The user talks to one driver per project; other agents work under it and report to it.\n` +
    `  • A lane for one task ("a new driver/agent/chat just for X" included) is a rider:\n` +
    `      <skill-dir>/references/collab-live/rapid add-rider --lead ${lead}   (the \`rider 1\` command)\n` +
    `    It opens beside you in this tab; send it X once it joins, and pass its results on yourself.\n` +
    `  • A separate chat is \`handoff\`, only when the user asks for it; the user opens it with the /rapid start line.\n` +
    `Never tell the user to go talk to another chat. See SKILL.md → "One driver per project".`
  );
}

if (process.argv[1] && /guard-new-chat\.mjs$/.test(process.argv[1])) {
  main().catch(() => process.exit(0)); // fail OPEN
}
