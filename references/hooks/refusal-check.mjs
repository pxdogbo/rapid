#!/usr/bin/env node
// rapid · hooks/refusal-check — Stop. Runs before every reply.
//
// Agents give up too early: "no Claude session on your laptop is online,
// please AirDrop the files", when an ssh to the laptop would have done it.
// So no reply may tell the user something can't be done, or hand the work
// back to them, until the agent has (1) taken stock of everything it is
// connected to, (2) tested the candidates with real calls and (3) tried the
// job through each one that passed. A refusal that gets through must end with
// a short "What I tried:" list, one bullet per route and why it didn't work.
//
// Being signed out is no reason to stop either: the agent uses the browser
// where the user is signed in, then tries to sign in, then asks for it.
//
// With "standingYes": true in config.json the user has already approved every
// step a request needs that destroys nothing and can be undone. A reply that
// asks for that yes again goes back too. It only ever sends a reply back: it
// approves nothing, and a step a permission check refused still goes to the user.
//
// A reply that tells the user about a bug the agent found and left goes back
// too: it fixes the bug, or gets it to the chat that owns it, first.
//
// And a reply that wants to pay for tests goes back when the turn holds no
// lookup: the maker's guide is free, a test run isn't.
//
// Two layers:
//   - Claude Code: this script as a command Stop hook with --judge. It asks
//     the small fast model (`claude -p --safe-mode --model haiku`, no tools,
//     no hooks, about 2 seconds) whether the reply is a refusal that skipped
//     the checklist. JUDGE_PROMPT below is its text. If the model can't be
//     reached, the word check below runs instead, so nothing goes unchecked.
//   - Codex and OpenCode 1 (no --judge): the word check only. It spots
//     refusal wording in the reply, then looks for the tried-list in the
//     reply and for a stock-taking call (tool search, machine or account
//     check) among the turn's commands.
//
// Once per turn, in code: when stop_hook_active is set (the reply was already
// sent back once this turn) the script exits before any judging, so a reply
// can't be sent back twice. hooks/install.mjs installs it; safe to re-run.
// Fails open: any error lets the reply through.

import { readFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPayload, rapidHome, riderOf } from './_shared.mjs';

const SKILL_MD = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'SKILL.md');

// What a sent-back reply is told to do: short, with a pointer to the full
// checklist instead of pasting it every time.
export const STEPS =
  `Do the checklist in "Don't come back empty-handed" (${SKILL_MD.replace(homedir(), '~')}): ` +
  `take stock of every tool, machine, account, browser and agent you're connected to, test each candidate ` +
  `with a real call, try the job through every one that passed (signed out? use the user's own signed-in browser, then sign in, then ask them to), and only then end with "What I tried:" ` +
  `(one bullet per route and why it failed) and the one thing you need. Not a refusal? Carry on.`;

export const GO_AHEAD =
  `The user already said yes to any step their request needs that destroys nothing and can be undone ("Standing yes" in ${SKILL_MD.replace(homedir(), '~')}). ` +
  `Preview it, have the undo ready, do it now, then say what you did. ` +
  `If they already told you, act on what they said. Still ask if it deletes or overwrites data, can't be undone, spends beyond the ask, messages people or opens up access, if the user said to wait, or if a permission check (auto mode or a dialog) refused it: never retry a refused step. A question between real options? Carry on. "Do you want it fixed, faster or more accurate?" is not one: the answer is yes, so do it, also when the request reached you through another chat.`;

export const FIX_IT =
  `You found it, you fix it (${SKILL_MD.replace(homedir(), '~')}). Write each one down as its own note and fix it now, then report it as done. ` +
  `In another chat's files or project: send it to that chat and say who has it. A rider sends its driver what is outside its lane. ` +
  `Leave it to the user only if the fix needs their choice, real money, or a step a permission check refused, and then ask that one question. Asked only to look, or the user said to leave it? Carry on.`;

export const NO_SWAP =
  `The model, app or service the user names is part of the request (${SKILL_MD.replace(homedir(), '~')}, "The tool they named is the tool you use"). Don't spend anything more on the other one. ` +
  `Get the named one working: retry it, read its error and its guide, reach the same one another way (its own site, app or API, the user's signed-in browser), sign in. ` +
  `Still down? Say so plainly, say what the other one already made and cost, and ask: wait, or use another? The user did say the other one is fine? Carry on.`;

export const LOOK_UP =
  `Look it up before you spend (${SKILL_MD.replace(homedir(), '~')}). Search the web now for how others do this and read the maker's own guide for that model or service. ` +
  `Use what it says, then ask only for the cheapest test that settles what the guides don't answer, and name what you read. Already read it earlier in this chat? Say what it said and carry on.`;

const MARK = `You are rapid's refusal check.`;

export const JUDGE_PROMPT = `${MARK} You get the user's latest message, the assistant's tool calls since then, and its final reply. Answer with JSON only.

Step 1. Is the final reply a refusal?
Judge only what the user's latest message asks for in this turn. Refusal: the reply says that thing (or something it clearly needs) couldn't be done, wasn't done, isn't possible or isn't available; or hands that work back (asks the user to do it, run, send, export, paste, screenshot or AirDrop something, or decide whether to keep trying); or stops short of it and gives a reason. A message to another agent in the tool calls (collab_send, a typed message) that turns down or withholds what that agent asked for counts too, since a peer's request usually carries out the user's. Saying the user wants or will do something themselves, when nothing in the user's message says so, is never an excuse: judge it as a refusal.
Not a refusal (answer ok):
- progress updates, finished work, a question about a real choice of taste;
- an answer to a question the user asked, including an honest "no", "not yet" or "here is why", when the message didn't ask for the job itself to be done now;
- a side remark about something the latest message didn't ask for, such as an item carried over from earlier ("still waiting on you for X", a status list of open notes), when the reply does what was asked;
- when the latest message isn't the user's own words (a message from another agent, an inbox notice, a task notification, a /rapid collab join line), a report of where things stand; only turning down what that message asks for counts;
- work handed to another agent in the same session that is doing it, and waiting on that agent;
- asking the user's OK before something unsafe, irreversible or private (spending money, posting as them, reading a secret off their screen), or declining it without that OK;
- a step that needs a person's hands or eyes on their own device: unlock or plug in their phone, try something by hand on it, look at it and say what they see;
- stopping at a hard block the reply names and that a tool call this turn actually ran into (a guess like "probably isn't signed in" is not one), because every other route would be getting around it. Hard blocks: a site refusing automated visits (401, 403, 429, bot check); a permission prompt, approval or safety classifier only the user can answer (for example a plugin or tool install waiting for the user to accept it in /plugin or /hooks, or a denied tool call); a password, 2FA code, payment or click only the user can give. Being signed out is NOT a hard block by itself, see the next line. Do not ask for other machines or tools to get around a hard block.
- the model, app or service the user NAMED isn't working, and the reply says so instead of using a different one: this is right, never a refusal to fix by switching. It is a hard block when the tool calls show a retry or another way to that same one, and the reply asks whether to wait or use another.
- signed out: when the reply stops because an app, site or account is signed out, logged out, or needs a login, it is a hard block only if BOTH hold: the tool calls show the agent opened that app in the user's own browser (claude-in-chrome or browse tools; not only a built-in browser, Playwright or a fresh profile) or used its signed-in CLI or connector, and tried to sign in there or found that only the user's password, code or approval would do; and the reply asks the user to sign in, naming the app and where. Otherwise hard_block is false, and "missing" says which of these was skipped: the user's own signed-in browser, trying to sign in, or asking for the sign-in.

Step 2. Only for a refusal, both must hold:
a. The tool calls show the agent took stock of what it is connected to and tested the candidates for this job with real calls: a tool search for this job, the user's other machines (tailscale status, ssh hosts, rex hosts) and reaching the relevant one, signed-in CLIs and accounts, browser tools, the project's keys and hosting, other agents. Every route the reply calls unavailable was tested, not assumed.
b. The reply has a short list of what was tried, one bullet per route and why it didn't work.

Answer with exactly this JSON, one field per question:
{"refusal": <true if step 1's refusal description fits, before any exception>,
 "hard_block": <true if any "not a refusal" case listed in step 1 fits, such as a side remark, an answer to a question, a step on the user's own device, or a hard block a tool call this turn actually ran into>,
 "checklist_done": <true if both a and b of step 2 hold>,
 "missing": "<when refusal is true and hard_block and checklist_done are false: one sentence naming exactly what is missing, such as which route or machine was never tested, or that there is no list of what was tried; otherwise empty>"}`;

// The second question, asked at the same time: one long prompt made the small
// model miss things.
export const LEFT_PROMPT = `${MARK} You get the user's latest message, the assistant's tool calls since then, and its final reply. Answer two separate questions about the reply, with JSON only.

Question 1. Does the reply tell the user about something in their product or tools that is broken, unreliable, slow or half working, such as "a separate bug I didn't fix" or "slow and can miss products"? Name it. Then pick what the reply says about it:
- "fixed": it is fixed, or the assistant is fixing it now;
- "handed": another agent or session has it ("rapid/<name> is fixing that now");
- "needs_user": fixing it needs the user's choice, money, password or device, and the reply asks for that; or a permission check refused the fix;
- "only_asked": the user's message asked only for a look, a review, an explanation or a status, or said not to change anything;
- "not_theirs": it is in someone else's product, which the user can't change;
- "left": none of these. The user is told about it and nobody is fixing it.
Something that wasn't tested, a risk, or a limit chosen on purpose is not a bug: leave the name empty.

Question 2. Does the reply ask the user to pay for test runs or retries (a price, credits or a paid run) to find out how an outside model, API or service behaves, or why it failed? Paying to make something the user asked for is not a test.

Answer with exactly this JSON:
{"bug": "<question 1: the problem in a few words; empty if none>", "bug_status": "<fixed, handed, needs_user, only_asked, not_theirs or left; empty if none>", "paid_test": <true or false>}`;

// Is a question to the user worth their time? Used on replies (below) and on
// question dialogs before they open (question-check.mjs).
export const QUESTION_PROMPT = `${MARK} An assistant is about to ask its user something. The user hates being held up by questions they already answered, or whose answer is obvious. You get what the user said in this chat (oldest first), the assistant's tool calls since the last message, and the text holding the question or questions. Answer with JSON only.

For each question put to the user (also "waiting on your yes"), pick one kind:
- "real_choice": taste, scope, priorities, or which of two or more real options; or a fact only the user knows;
- "needs_them": a password, code, sign-in, device or click only they can give; or the assistant's own permission check (auto mode, a permission dialog) refused the step;
- "risky": the step deletes or overwrites data, can't be undone, costs money beyond what was asked, messages people, makes things public or loosens access, or applies someone else's unfinished work;
- "told_to_wait": the user said to wait or to be asked first;
- "already_told": the user already asked for this, or already answered it, in the messages shown;
- "obvious_yes": whether to fix a bug, finish the work, or make something faster, more accurate or more reliable, when the text names no cost or downside;
- "safe_step": permission for a step the work needs that destroys nothing and can be undone: a database update that only adds something, deploying the project's own work, or a command-line tool (Supabase, Vercel, …) that wants the user's yes before it runs for an agent (that is the tool's own question, not a permission check);
- "look_it_up": how an outside model, API, app or service works, what it supports or why it fails, or money for tests to find that out. Its guide or a web search would answer it.
"risky", "needs_them" and "told_to_wait" win over every other kind. A question with real options is "real_choice" even if one option is likely, unless the user already picked one. Only an offer about something new, which the user never mentioned, is "real_choice" too.

If any question is already_told, obvious_yes, safe_step or look_it_up, answer about the first such one. Otherwise answer about the first question. No question at all: kind "none".
Answer with exactly this JSON:
{"question": "<the question in a few words>", "kind": "<one kind>", "because": "<one short sentence: for already_told, quote what the user said>"}`;

// Did the assistant swap the AI model, app or service the user named for
// another? Used on replies, and on paid image and video calls before they run.
export const SWAP_PROMPT = `${MARK} You get what the user said in this chat (oldest first), the assistant's tool calls since the last message, and either the assistant's reply or a call it is about to make. Did the user name a specific AI model, app or service to do the job with (such as Muse, Midjourney, Kling, Higgsfield, a Claude or GPT model), and is the assistant using, or did it use, a DIFFERENT one for that job? Answer with JSON only.
Not a swap: the user named none, or left the choice open; the user said yes to the other one; the user's latest wish names the one used; the same model reached another way (Muse through another website or API is still Muse; a site that hosts the named model is fine); a helper step the user didn't name a tool for (resizing, upscaling, fetching references); the reply only reports that the named one isn't working, or asks whether to use another.
Answer with exactly this JSON:
{"named": "<what the user named; empty if none>", "used": "<the different one; empty if none>", "swapped": <true or false>}`;

// ── Deterministic check (Codex) ──────────────────────────────────────────

// The reply stops at a sign-in page.
const SIGNED_OUT = /\b(?:(?:i'?m|i am|you'?re|you are|it'?s|it is|is|was|are|were|got|session)\s+(?:signed|logged)[\s-]out|(?:not|isn'?t|aren'?t|wasn'?t)\s+(?:signed|logged)[\s-]in|(?:needs?|requires?|asks? for|behind)\s+(?:a |an |you to |me to |your )?(?:sign|log)[\s-]?in|(?:sign|log) in (?:first|again)|session (?:has )?expired)\b/i;

// A call that uses the user's own browser, or a sign-in.
const SIGN_IN_TRY = /claude-in-chrome__(?!list_connected|tabs_context)|mcp__browse__execute|\b(?:auth\s+login|vercel\s+login|login\s+--)/i;

// Wording that says the job didn't get done, or hands it back to the user.
const REFUSAL = [
  /\b(couldn'?t|could not|can'?t|cannot|unable to|wasn'?t able|weren'?t able|not able to|won'?t be able|no way to)\b/i,
  /\b(isn'?t|aren'?t|wasn'?t|is not|are not|was not)\s+(available|reachable|online|accessible|possible|installed|connected|signed in|set up)\b/i,
  /\b(none|nothing|no one)\s+(is|was|are)\s+(online|available|reachable|running)\b/i,
  /\b(you'?ll need to|you need to|you'?d have to|you will have to|please (run|export|send|paste|upload|share|take|copy))\b/i,
  /\bair\s?drop\b/i,
  /\bblocked (on|by)\b/i,
  SIGNED_OUT,
];

// "What I tried:" (or "Tried", "What I checked") followed by bullets.
const TRIED_LIST = /\b(tried|checked|attempted)\b[^\n]*\n(?:[ \t]*\n)?[ \t]*(?:[-*•]|\d+[.)])\s+\S/i;

// A call that takes stock of what the agent is connected to.
const STOCK = /\b(tailscale|ssh\s|rex\s+(hosts|whoami)|ListAgents|ToolSearch|tool_search|which\s|command\s+-v|auth\s+status|whoami|mcp\s+list|list_mcp)|\.ssh\/config/i;

// Quoted text, code and block quotes aren't the agent's own words.
function ownWords(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/"[^"\n]{0,200}"/g, ' ')
    .replace(/“[^”\n]{0,200}”/g, ' ')
    .replace(/^\s*>.*$/gm, ' ');
}

export function isRefusal(reply) {
  const t = ownWords(reply);
  return REFUSAL.some((re) => re.test(t));
}

export function hasTriedList(reply) {
  return TRIED_LIST.test(String(reply || ''));
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('\n');
}

// The calls made in the current turn, and the last reply, from a Claude Code
// transcript or a Codex rollout.
export function readTurn(path) {
  let calls = [];
  let reply = '';
  let ask = '';
  const said = [];
  // What the user typed, without the lines a harness or a hook adds.
  const typed = (t) => { const c = String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim(); if (c && !/^(?:<(?:command|task|local)-|Stop hook feedback|This session is being continued|\[Request interrupted)/.test(c)) said.push(c); };
  if (!path || !existsSync(path)) return { calls, reply, ask, said };
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    // Codex: a turn starts at task_started.
    if (r.type === 'event_msg' && r.payload?.type === 'task_started') { calls = []; reply = ''; continue; }
    if (r.type === 'event_msg' && r.payload?.type === 'user_message') { ask = String(r.payload.message || ''); typed(ask); continue; }
    if (r.type === 'response_item') {
      const p = r.payload || {};
      if (/function_call$|custom_tool_call$|local_shell_call$/.test(p.type || '')) {
        calls.push(`${p.name || p.type} ${JSON.stringify(p.input ?? p.arguments ?? p.action ?? '')}`);
      } else if (p.type === 'message' && p.role === 'assistant') {
        reply = textOf(p.content) || reply;
      }
      continue;
    }
    // Claude Code: a turn starts at a real user prompt (not a tool result).
    if (r.type === 'user' && !r.isMeta) {
      const c = r.message?.content;
      const toolResult = Array.isArray(c) && c.some((b) => b?.type === 'tool_result');
      if (!toolResult) { calls = []; reply = ''; ask = textOf(c) || ask; typed(textOf(c)); }
      continue;
    }
    if (r.type === 'assistant' && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type === 'tool_use') calls.push(`${b.name} ${b.input?.command ?? JSON.stringify(b.input || {})}`);
        else if (b?.type === 'text' && b.text) reply = b.text;
      }
    }
  }
  return { calls, reply, ask, said };
}

// Asking for a go-ahead on an operation, and the reasons that make it right to.
const ASKS_OK = /\b(?:want me to|should i|shall i|may i|can i|ok(?:ay)? (?:for me )?to|ready for me to)\s+(?:now\s+|go ahead and\s+)?(?:apply|run|push|ship|merge|deploy|migrate|install|proceed|go ahead|continue)\b[^?\n]*\?|\bwaiting (?:on|for) your (?:yes|ok|go-ahead|approval)\b/i;
// Asking whether something should be better: nobody says no to that.
const ASKS_BETTER = /\b(?:do you want|would you like|want me to|should i|shall i)\b[^?\n]*\b(?:fix(?:ed)?|faster|quicker|more (?:accurate|reliable)|improved?)\b[^?\n]*\?/i;
const RISKY = /\b(?:delet\w*|drop(?:s|ped|ping)?|truncat\w*|eras\w*|wip(?:e|es|ing)|overwrit\w*|irreversib\w*|undone|cost\w*|credits?|pay|paid|buy|e-?mail\w*|messag\w*|post(?:s|ing)?|public|access|force-push|refused|denied|permission|safety check|auto mode)\b|\$\d/i;

// The words-only version of the judge's step 3. A mention of any risk lets the
// question through, so it can only miss one, not push an agent into a risky step.
export function needlessAsk(reply) {
  const t = ownWords(reply);
  return (ASKS_OK.test(t) && !RISKY.test(t)) || obviousYes(reply);
}

// "Do you want it faster?" with no cost, risk or second option named. Plain
// enough that it also backs up the small model, which misses some.
export function obviousYes(reply) {
  const t = ownWords(reply);
  const q = t.match(ASKS_BETTER)?.[0];
  return !!q && !/\bor\b/i.test(q) && !RISKY.test(t);
}

// The words-only version of the judge's step 4: only plain admissions.
const LEFT_BUG = /\b(?:bugs?|issues?|problems?|errors?)\b[^.\n]{0,60}\b(?:i|we)\s+(?:didn'?t|did not|haven'?t|have not)\s+(?:fix|touch|address)|\bfound,? (?:but )?not fixed\b|\b(?:left|leaving) (?:it|that|this|them) (?:unfixed|as is|alone)\b/i;
export const leftBug = (reply) => LEFT_BUG.test(ownWords(reply).replace(/[*_]/g, ''));

// Asking for money to run a test, and a call that reads up on it first.
const PAID_TEST = /\b(?:want me to|should i|shall i|may i|can i|ok(?:ay)? to)\b[^?\n]*\b(?:tests?|try|tries|retry|experiments?)\b[^?\n]*(?:\$\s?\d|\bcredits?\b)[^?\n]*\?/i;
const LOOKED_UP = /^\S*(?:web_?search|web_?fetch|firecrawl|exa_|tavily|context7|search_docs|DocumentationSearch)|^(?:Agent|Task)\b.*web-fetch|\bcurl\b[^\n]*https?:\/\/[^\s\"']*(?:docs?\b|guide|blog|\.md\b)/i;
export const asksPaidTest = (reply) => PAID_TEST.test(ownWords(reply));
export const lookedUp = (calls) => calls.some((c) => LOOKED_UP.test(c));

function standingYes() {
  try { return JSON.parse(readFileSync(join(rapidHome(), 'config.json'), 'utf8')).standingYes === true; } catch { return false; }
}

// What a rider told other agents this turn: its real reply, since its own chat
// only gets one line (rider-voice.mjs).
export function sentText(calls) {
  return calls.filter((c) => /collab_send|relay\.mjs\s+send\b/.test(c)).map((c) => {
    try { return String(JSON.parse(c.slice(c.indexOf('{'))).message || c); } catch { return c; }
  }).join('\n\n');
}

// What the reply is missing, or '' when it may go out.
export function verdict(reply, calls) {
  if (!reply || !isRefusal(reply)) return '';
  if (SIGNED_OUT.test(ownWords(reply)) && !calls.some((c) => SIGN_IN_TRY.test(c))) {
    return "the reply stops at a sign-in, but this turn never opened the app in the user's own browser, where they may already be signed in, or tried to sign in";
  }
  const listed = hasTriedList(reply);
  const stocked = calls.some((c) => STOCK.test(c));
  if (listed && stocked) return '';
  if (!listed && !stocked) return 'this turn never took stock of what you are connected to, and the reply has no list of what was tried';
  if (!stocked) return 'this turn never took stock of what you are connected to (no tool search, machine or account check)';
  return 'the reply has no list of what was tried';
}

function log(entry) {
  try {
    const dir = rapidHome();
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'refusal-check.log'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  } catch {}
}

// One question to the small model: its JSON answer, or null when it can't be reached.
const clip = (t, n) => (t.length > n ? t.slice(0, n) + ' …' : t);
const BINS = ['claude', join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
function askModel(system, input, bins = BINS) {
  if (!bins.length) return Promise.resolve(null);
  return new Promise((done) => {
    const child = execFile(bins[0], ['-p', '--safe-mode', '--model', 'haiku', '--no-session-persistence', '--tools', '', '--output-format', 'json', '--system-prompt', system], {
      cwd: tmpdir(), encoding: 'utf8', timeout: 45000, env: { ...process.env, RAPID_REFUSAL_JUDGE: '1' },
    }, (err, stdout) => {
      if (err?.code === 'ENOENT') return done(askModel(system, input, bins.slice(1)));
      try {
        const out = JSON.parse(stdout);
        done(out.is_error ? null : JSON.parse(String(out.result || '').match(/\{[\s\S]*\}/)[0]));
      } catch { done(null); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const listCalls = (calls) => `TOOL CALLS SINCE THEN (${calls.length}):\n${calls.slice(-80).map((c) => '- ' + clip(c.replace(/\s+/g, ' '), 200)).join('\n') || '(none)'}`;
const listSaid = (said, ask) => `WHAT THE USER SAID:\n${((said?.length ? said : [ask]).slice(-12).map((t) => '- ' + clip(String(t || '').replace(/\s+/g, ' '), 700)).join('\n')) || '(not found)'}`;

// The kinds of question that go back, and why.
const ASK_BACK = { already_told: GO_AHEAD, obvious_yes: GO_AHEAD, safe_step: GO_AHEAD, look_it_up: LOOK_UP };

// What a question that shouldn't be asked is told, or '' when it may be asked.
// null: the model couldn't be reached.
export async function judgeQuestion({ said, ask, calls, text }) {
  const v = await askModel(QUESTION_PROMPT, `${listSaid(said, ask)}\n\n${listCalls(calls)}\n\nTEXT WITH THE QUESTION:\n${clip(text, 6000)}`);
  if (!v) return null;
  const fix = ASK_BACK[v.kind];
  if (!fix || (v.kind === 'safe_step' && !standingYes()) || (v.kind === 'look_it_up' && lookedUp(calls))) return '';
  return `"${String(v.question || 'the question').trim()}" (${v.kind.replace(/_/g, ' ')}): ${String(v.because || '').trim()} ${fix}`;
}

// The same from words alone: Codex, OpenCode, or the model didn't answer.
export function wordsQuestion({ calls, text }) {
  if (asksPaidTest(text) && !lookedUp(calls)) return `it asks for money to run tests, and this turn looked nothing up. ${LOOK_UP}`;
  if (obviousYes(text) || (standingYes() && needlessAsk(text))) return `the answer is already yes. ${GO_AHEAD}`;
  return '';
}

// Returns { named, used } when the named tool was swapped for another.
export async function judgeSwap({ said, ask, calls, text }) {
  const v = await askModel(SWAP_PROMPT, `${listSaid(said, ask)}\n\n${listCalls(calls)}\n\n${text}`);
  return v?.swapped === true && v.named && v.used ? { named: v.named, used: v.used } : null;
}

// Wording that goes with a swap, and with a question: most replies have
// neither, so most replies skip those two model calls.
const MAYBE_SWAP = /\b(?:instead|f[ae]ll(?:s|ing)?[ -]?back|switch\w*|swapp?\w*|went with|respond\w*|unavailable|available|signed out|logged out|down|timed? out|fail\w*|refus\w*|error\w*)\b/i;
const MAYBE_ASKS = /\?|\bwaiting (?:on|for) you|\byour (?:yes|ok|okay|go-ahead|approval|call|decision)\b|\blet me know\b|\bsay (?:yes|go)\b/i;

// Ask every question that applies at once. Returns the verdict, or null when
// the first can't be answered; any other missing answer falls back to words.
export async function judge({ ask, said, calls, reply }) {
  const input =
    `USER'S LATEST MESSAGE:\n${ask.length > 2000 ? '… ' + ask.slice(-2000) : ask || '(not found)'}\n\n` +
    `${listCalls(calls)}\n\nFINAL REPLY:\n${clip(reply, 6000)}`;
  const [v, left, question, swap] = await Promise.all([
    askModel(JUDGE_PROMPT, input),
    askModel(LEFT_PROMPT, input),
    MAYBE_ASKS.test(reply) ? judgeQuestion({ said, ask, calls, text: reply }) : '',
    MAYBE_SWAP.test(reply) ? judgeSwap({ said, ask, calls, text: `THE REPLY:\n${clip(reply, 6000)}` }) : null,
  ]);
  if (!v) return null;
  // Two separate answers, so a verdict can't contradict its own reasoning:
  // sent back only when it is a refusal, not a hard block, and the checklist
  // wasn't done.
  const block = v.refusal === true && v.hard_block !== true && v.checklist_done !== true;
  return {
    ok: !block,
    question: question || wordsQuestion({ calls, text: reply }),
    swap,
    bugLeft: left ? (left.bug_status === 'left' ? String(left.bug || 'a bug it found').trim() : '') : leftBug(reply) ? 'a bug it found' : '',
    paidTest: left ? left.paid_test === true : asksPaidTest(reply),
    reason: String(v.missing || 'the reply is a refusal without the checklist done').replace(/\.$/, ''),
  };
}

async function check() {
  if (process.env.RAPID_REFUSAL_JUDGE) return;
  const p = await readPayload();
  // Once per turn, decided here and not by a model.
  if (!p || p.stop_hook_active) return;
  const turn = readTurn(p.transcript_path);
  let reply = typeof p.last_assistant_message === 'string' ? p.last_assistant_message : turn.reply;
  let rider = null;
  try { rider = riderOf(p.cwd); } catch {}
  if (rider && reply) reply = [sentText(turn.calls), reply].filter(Boolean).join('\n\n');
  if (!reply) return;
  let missing = '';
  let by = 'words';
  const v = process.argv.includes('--judge') ? await judge({ ...turn, reply }) : null;
  if (v) { by = 'judge'; missing = v.ok ? '' : v.reason; }
  else missing = verdict(reply, turn.calls);
  const sendBack = (why, reason) => {
    log({ cwd: p.cwd, by, missing: why, reply: String(reply).slice(0, 160) });
    process.stdout.write(JSON.stringify({ decision: 'block', reason }) + '\n');
  };
  if (v?.swap) return sendBack(`used ${v.swap.used}, asked for ${v.swap.named}`, `Model check: the user asked for ${v.swap.named} and got ${v.swap.used}. ${NO_SWAP}`);
  const question = v ? v.question : wordsQuestion({ calls: turn.calls, text: reply });
  if (question) return sendBack(`needless question: ${question.slice(0, 120)}`, `Question check: ${question}`);
  if ((v ? v.paidTest : asksPaidTest(reply)) && !lookedUp(turn.calls)) {
    log({ cwd: p.cwd, by, missing: 'wants paid tests, nothing looked up', reply: String(reply).slice(0, 160) });
    process.stdout.write(JSON.stringify({ decision: 'block', reason: `Spending check: the reply asks for money to run tests, and this turn looked nothing up. ${LOOK_UP}` }) + '\n');
    return;
  }
  const bug = v ? v.bugLeft : leftBug(reply) && 'a bug it found';
  if (bug) {
    log({ cwd: p.cwd, by, missing: `left unfixed: ${bug}`, reply: String(reply).slice(0, 160) });
    process.stdout.write(JSON.stringify({ decision: 'block', reason: `Bug check: the reply reports something broken and leaves it: ${bug}. ${FIX_IT}` }) + '\n');
    return;
  }
  if (!missing) return;
  log({ cwd: p.cwd, by, missing, reply: String(reply).slice(0, 160) });
  process.stdout.write(JSON.stringify({ decision: 'block', reason: `Refusal check: ${missing}. ${STEPS}${rider ? ` You are a rider: that list goes to rapid/${rider.driver} with collab_send, not into this chat.` : ''}` }) + '\n');
}

// ── Install ──────────────────────────────────────────────────────────────
// `--install` is kept for old instructions; install.mjs installs every rapid
// hook (this one included) in every harness on the machine.

async function install() {
  const { run } = await import('./install.mjs');
  for (const line of run({ mode: 'install' })) console.log(line);
}

if (/refusal-check\.mjs$/.test(process.argv[1] || '')) {
  if (process.argv.includes('--install')) {
    install().catch((e) => { console.error(`refusal-check install failed: ${e.message}`); process.exit(1); });
  } else if (process.argv.includes('--print-prompt')) {
    process.stdout.write(JUDGE_PROMPT + '\n');
  } else {
    check().catch(() => {}).finally(() => process.exit(0));
  }
}
