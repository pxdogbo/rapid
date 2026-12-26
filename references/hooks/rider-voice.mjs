#!/usr/bin/env node
// rapid · hooks/rider-voice — a rider's reports, answers and questions go to
// its driver, never into its own chat.
//
// The user reads one chat per project: the driver. A rider that ends its turn
// with a report or "I need your OK on two things" leaves it in a pane nobody
// reads, and the user finds the question hours later. Harnesses tell every
// agent to write its result as the final reply, so a rule alone loses.
//
//   UserPromptSubmit  reminds the rider before it starts, so the long reply is
//                     never written in the first place
//   PreToolUse        refuses the tools that go straight to the user (question
//                     dialogs, plan approval, files and phone notifications)
//   Stop              sends back a reply that is more than one short line or
//                     asks something, once per turn
//
// Only for a rider with a driver to talk to (riderOf in _shared.mjs): once the
// driver is gone, the chat speaks for itself again. The user can always say
// "answer here". Fails open: any error lets everything through.

import { readPayload, riderOf } from './_shared.mjs';
import { readTurn } from './refusal-check.mjs';

export const MAX_LINE = 200;

// The user, in the rider's own chat, asking for the answer there.
const HERE = /\b(answer|reply|respond|tell me|show me|explain|write|say)\b[^.?!\n]{0,40}\b(here|in this (chat|pane|tab))\b/i;
export const wantsHere = (ask) => !/\[collab from rapid\//.test(ask || '') && HERE.test(ask || '');

// One short line that asks nothing: the only thing a rider leaves in its chat.
export function isShort(reply) {
  const t = String(reply || '').trim();
  return t.length <= MAX_LINE && !t.includes('\n') && !/\?(\s|$|["')*])/.test(t);
}

const how = (driver) => `collab_send to ${driver} (no such tool: node <skill-dir>/references/collab-live/relay.mjs send ${driver} "<message>")`;

async function main() {
  const p = await readPayload();
  const rider = riderOf(p?.cwd);
  if (!rider) return;
  const { driver } = rider;

  if (p.hook_event_name === 'UserPromptSubmit') {
    if (wantsHere(p.prompt)) return;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext:
      `You are a rider; your driver is rapid/${driver}. The user reads only the driver's chat. Send every report, answer and question ` +
      `with ${how(driver)}, also when the user typed this message here themselves. Something only the user can decide starts with [Q→user]. ` +
      `End your turn with one short line, such as "Sent to ${driver}.", with no report, summary or question in it.` } }) + '\n');
    return;
  }

  if (p.hook_event_name === 'PreToolUse') {
    if (wantsHere(readTurn(p.transcript_path).ask)) return;
    process.stderr.write(`You are a rider, so nothing goes straight to the user. Send it to your driver instead: ${how(driver)}. ` +
      `A question for the user starts with [Q→user]; a plan with [plan]; for a file, send its full path. Then keep working on what doesn't depend on the answer.\n`);
    process.exitCode = 2;
    return;
  }

  if (p.hook_event_name === 'Stop') {
    if (p.stop_hook_active) return;
    const turn = readTurn(p.transcript_path);
    const reply = typeof p.last_assistant_message === 'string' ? p.last_assistant_message : turn.reply;
    if (isShort(reply) || wantsHere(turn.ask)) return;
    process.stdout.write(JSON.stringify({ decision: 'block', reason:
      `You are a rider and the user doesn't read this chat. Whatever is in that reply and hasn't reached your driver yet, questions first, ` +
      `goes to it now with ${how(driver)}. Don't send anything twice. Then end with one short line, such as "Sent to ${driver}."` }) + '\n');
  }
}

if (/rider-voice\.mjs$/.test(process.argv[1] || '')) main().catch(() => {});
