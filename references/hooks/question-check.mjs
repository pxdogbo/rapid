#!/usr/bin/env node
// rapid · hooks/question-check — PreToolUse. Runs before a question reaches the
// user, and before a paid image or video call.
//
// A question dialog, or a rider's [Q→user] to its driver: did the user already
// say so? Is the answer obviously yes (fix the bug, make it faster)? Would the
// maker's guide or a web search answer it? Then it doesn't open, and the agent
// is told to act or look it up. The Stop hook (refusal-check.mjs) asks the same
// about a question written in a reply.
//
// A generation call: does it use another AI model or service than the one the
// user named? Then it doesn't run.
//
// Each question or model is stopped once per user message, so a wrong call here
// costs one retry. Claude Code runs it with --judge (the small model); the
// others use the word checks, and no model check before a generation.
// Fails open: any error lets the call through.

import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPayload, rapidHome, riderOf } from './_shared.mjs';
import { readTurn, judgeQuestion, wordsQuestion, judgeSwap, NO_SWAP } from './refusal-check.mjs';

const DIALOG = /^(?:AskUserQuestion|request_user_input|question)$/;
const SEND = /collab_send$/;
const MAKES = /^mcp__(?!.*(?:figma|diagram)).*(?:generate|imagine|animate|create_video|edit_video|run_model|run_batch|swap|inpaint)/i;

// The questions in a dialog, with their choices, as plain text.
export function dialogText(input) {
  const qs = Array.isArray(input?.questions) ? input.questions : [input || {}];
  return qs.map((q) => [q.question || q.prompt || q.text || q.header, ...(q.options || []).map((o) => `- ${o.label || o}${o.description ? `: ${o.description}` : ''}`)].filter(Boolean).join('\n')).join('\n\n');
}

// Which model or service a generation call is for.
export function target(name, input) {
  const found = [];
  const walk = (o) => { for (const [k, v] of Object.entries(o || {})) { if (v && typeof v === 'object') walk(v); else if (/model|provider|engine/i.test(k) && typeof v === 'string') found.push(v); } };
  walk(input);
  return [name.split('__')[1], ...new Set(found)].join(' ');
}

// True the first time this key comes up for this user message.
function first(session, ask, key) {
  const file = join(rapidHome(), 'question-check.json');
  const id = createHash('sha1').update([session, ask, key].join('\0')).digest('hex').slice(0, 16);
  let seen = [];
  try { seen = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  if (seen.includes(id)) return false;
  mkdirSync(rapidHome(), { recursive: true });
  writeFileSync(file, JSON.stringify([...seen, id].slice(-300)));
  return true;
}

async function main() {
  if (process.env.RAPID_REFUSAL_JUDGE) return;
  const p = await readPayload();
  const name = String(p.tool_name || '');
  const input = p.tool_input || {};
  const withModel = process.argv.includes('--judge');
  const stop = (reason) => {
    try { appendFileSync(join(rapidHome(), 'refusal-check.log'), JSON.stringify({ at: new Date().toISOString(), cwd: p.cwd, by: 'before-call', missing: reason.slice(0, 200) }) + '\n'); } catch {}
    process.stderr.write(reason + '\n');
    process.exitCode = 2;
  };

  if (DIALOG.test(name) || SEND.test(name)) {
    const text = DIALOG.test(name) ? dialogText(input) : String(input.message || '');
    if (!text || (SEND.test(name) && !/\[Q\s*(?:→|->)\s*user\]/i.test(text))) return;
    // A rider's dialog is already sent to its driver by rider-voice.mjs.
    if (DIALOG.test(name) && riderOf(p.cwd)) return;
    const turn = readTurn(p.transcript_path);
    const why = (withModel ? await judgeQuestion({ ...turn, text }) : null) ?? wordsQuestion({ calls: turn.calls, text });
    if (why && first(p.session_id, turn.ask, 'question')) stop(`Question check: don't ask the user this. ${why}`);
    return;
  }

  if (withModel && MAKES.test(name)) {
    const turn = readTurn(p.transcript_path);
    const uses = target(name, input);
    if (!turn.said.length || !first(p.session_id, turn.ask, uses)) return;
    const swap = await judgeSwap({ ...turn, text: `THE CALL ABOUT TO RUN:\n${name} ${JSON.stringify(input).slice(0, 1500)}` });
    if (swap) stop(`Model check: the user asked for ${swap.named}, and this call uses ${swap.used}. ${NO_SWAP}`);
  }
}

if (/question-check\.mjs$/.test(process.argv[1] || '')) main().catch(() => {});
