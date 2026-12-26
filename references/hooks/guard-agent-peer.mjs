#!/usr/bin/env node
// rapid · guard-agent-peer — PreToolUse(Task) hook. Blocks spawning a subagent
// whose prompt targets another LIVE rapid session (a peer).
//
// WHY: the skill's rule — "peers are NOT subagents." A rapid peer is a live
// agent in another chat (its own session, worktree, usually a cheaper model).
// When the user says "ask quantum-kart for a plan" / "send it to your peer",
// the request must route through collab (`collab_send`) or handoff — but
// "plan"/"task" phrasing pattern-matches the harness's Agent tool, and an agent
// under pressure spawns a background Plan subagent instead (observed live: the
// subagent ran on the lead's expensive model, invisible to the peer, while the
// user waited). This hook makes the routing rule deterministic: an Agent-tool
// prompt that names a live peer's slug or worktree is blocked with the fix.
//
// HOW IT MATCHES: only fires inside a rapid worktree (like every rapid hook).
// It collects the OTHER live sessions' slugs + worktree paths, then checks the
// subagent prompt/description. Branch-name tokens (`rapid/<slug>…`) are
// stripped first so "review branch rapid/hyper-moped-r2" (legit QC of shipped
// work) doesn't false-positive — a bare slug or a worktree path is the signal
// that the SUBAGENT is being pointed at a peer's territory.
//
// GENERIC ROLE WORDS: "delegate this to the rider" names no slug, so the
// slug/worktree match misses it — observed live in fresh collabs (the driver
// spawned a subagent as its "rider"). When a live collab is ACTUALLY running
// (this session AND at least one agent of its own collab are registered in
// ~/.rapid/collab-panes.json with their panes still alive), the words
// rider/worker/peer/other-agent in a subagent prompt can only mean a live
// peer, so they block too — with the real peer slugs named in the fix. Only
// this driver's own crew counts: chats of other projects are in that file too,
// and the guard used to offer them as "riders".
// Technical uses (web/service worker, worker thread, peer dependency/review)
// are scrubbed first, and outside a running live collab the role words are
// ignored entirely, so ordinary subagent use never trips it.
//
// NO SUB-AGENTS AT ALL (v1.47.0): in a chat that has a rapid session, every
// Agent/Task/Workflow spawn is blocked unless the user's LATEST message asks
// for one in any usual words (sub agent, helper agent, background agent, a
// workflow). The user wants to see and steer every agent in a session: big work
// goes to a rider (a visible tmux or Rex pane), the rest is done inline.
//
// THE BLOCK MUST LEAD TO RIDERS (v1.90.0). Observed: a driver told to build an
// app tried a workflow, was blocked, told the user "they need you to say sub
// agent" and did three lanes alone. Riders never need permission, so the
// message leads with the exact command that opens them. "A rapid chat" = the tool cwd is a session worktree, OR this
// pane is in the collab registry, OR the transcript shows the rapid skill was
// invoked (`/rapid…` slash command or Skill(rapid)) — so driver panes at the
// repo root are covered too.
//
// SAFETY: read-only; fails OPEN on any error. Blocking feeds the reason back to
// the agent (exit 2), which is the point — it converts the mistake into the
// correct collab_send in the same turn.

import { readPayload, toolCwd, sessionForCwd, sessionsDir, rapidHome, expand, block } from './_shared.mjs';
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { mux, inMux, myPane } from '../collab-live/mux.mjs';

const RAPID = fileURLToPath(new URL('../collab-live/rapid', import.meta.url));

// The ways the user asks for agents they won't see. "Workflow" alone is an
// everyday word (a GitHub workflow), so it needs "use a workflow" around it.
const SUB_AGENT_WORD = /\b(?:sub|helper|background)[\s-]?agents?\b|\b(?:use|run|start|launch|with) (?:a |the |some )?(?:multi-agent )?workflows?\b|\bultracode\b/i;
const NEGATION = /\b(?:don'?t|doesn'?t|do not|no|never|not|unless|without|instead of|stop|avoid)\b/i;

// The user asked for a sub-agent: some sentence of their latest message names
// one without a negation ("don't use sub agents unless I say sub agent" grants
// nothing; "use riders and helper agents" does).
export function asksForSubAgent(text) {
  return String(text || '')
    .split(/(?<=[.!?\n])\s+/)
    .some((sentence) => SUB_AGENT_WORD.test(sentence) && !NEGATION.test(sentence));
}

// Is this pane registered to a rapid session (live collab driver/rider)?
export function paneSlug() {
  try {
    const pane = myPane();
    if (!pane) return null;
    const reg = JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8'));
    for (const [slug, info] of Object.entries(reg)) if (info?.pane === pane) return slug;
  } catch {}
  return null;
}

// A message the USER typed, from a Claude Code or Codex transcript line; null
// for anything else (tool results, system notices, a peer's collab message).
function promptText(r) {
  let t = null;
  if (r?.type === 'attachment' && r.attachment?.type === 'queued_command') {
    t = r.attachment.prompt || '';                                   // Claude, typed mid-turn
  } else if (r?.type === 'user' && !r.isMeta) {                      // Claude
    const c = r.message?.content;
    if (typeof c === 'string') t = c;
    else if (Array.isArray(c) && c.every((b) => b?.type !== 'tool_result')) {
      t = c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
    }
  } else if (r?.type === 'response_item' && r.payload?.type === 'message' && r.payload.role === 'user') {
    const c = r.payload.content;                                     // Codex
    if (Array.isArray(c)) t = c.filter((b) => b?.type === 'input_text').map((b) => b.text).join('\n');
  }
  if (!t) return null;
  if (/^\s*<(task-notification|system-reminder|local-command|environment_context|user_instructions|turn_aborted)/.test(t)) return null;
  if (/^\s*\[collab from /.test(t)) return null;
  return t;
}

const RAPID_INVOKED = /<command-name>\/rapid(?:[:\s<])|(?:^|\s)\/rapid\b|\bthe rapid skill\b/i;

// Read the transcript once: did this chat invoke rapid, and what did the user
// say last? Unreadable → { rapid: false, last: '' } (permission unconfirmed).
export function readTranscript(path) {
  const out = { rapid: false, last: '' };
  if (!path || !existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const t = promptText(r);
    if (t != null) {
      out.last = t;
      if (RAPID_INVOKED.test(t)) out.rapid = true;
    }
    if (!out.rapid && r?.type === 'assistant' && Array.isArray(r.message?.content)) {
      for (const b of r.message.content) {
        if (b?.type === 'tool_use' && b.name === 'Skill' && /^(?:[\w-]+:)?rapid$/.test(String(b.input?.skill || ''))) out.rapid = true;
      }
    }
  }
  return out;
}

function docBody(slug) {
  for (const p of [join(sessionsDir(), `${slug}.md`), join(sessionsDir(), 'archive', `${slug}.md`)]) {
    try { return readFileSync(p, 'utf8'); } catch {}
  }
  return '';
}
const driverIn = (body) => (body.match(/^\*\*Driver:\*\*\s*rapid\/([a-z0-9-]+)/m) || [])[1] || null;

// Everyone in this session's own collab: its driver, the names on the driver's
// Room line, and every session whose doc names that driver.
function crewOf(ownSlug) {
  const lead = driverIn(docBody(ownSlug)) || ownSlug;
  const room = (docBody(lead).match(/^\*\*Room\*\* ·.*$/m) || [''])[0];
  const crew = new Set([lead, ...[...room.matchAll(/rapid\/([a-z0-9-]+)/g)].map((m) => m[1])]);
  for (const f of readdirSync(sessionsDir())) {
    if (f.endsWith('.md') && driverIn(docBody(f.slice(0, -3))) === lead) crew.add(f.slice(0, -3));
  }
  crew.delete(ownSlug);
  return crew;
}

// The agents of this session's own collab that are open right now: in the pane
// registry, with the pane still alive. Empty = not in a running live collab
// (role words stay inert).
function liveCollabPeers(ownSlug) {
  try {
    const reg = JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8'));
    if (!reg[ownSlug]?.pane) return [];
    const crew = [...crewOf(ownSlug)].filter((s) => reg[s]?.pane);
    if (!crew.length) return [];
    const panes = new Set(mux(['list-panes', '-a', '-F', '#{pane_id}']).trim().split('\n'));
    return panes.has(reg[ownSlug].pane) ? crew.filter((s) => panes.has(reg[s].pane)) : [];
  } catch {
    return []; // no tmux or Rex → nothing live right now
  }
}

function livePeers(ownSlug) {
  const dir = sessionsDir();
  if (!existsSync(dir)) return [];
  const peers = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const slug = file.replace(/\.md$/, '');
    if (slug === ownSlug) continue;
    let body;
    try { body = readFileSync(join(dir, file), 'utf8'); } catch { continue; }
    const m = body.match(/^\*\*Worktree:\*\*\s*(.+?)\s*$/m);
    const raw = m ? m[1].trim() : '';
    peers.push({ slug, wt: raw && raw !== 'n/a' ? expand(raw) : '', wtRaw: raw });
  }
  return peers;
}

async function main() {
  const payload = await readPayload();
  const input = payload?.tool_input || {};
  const text = [input.prompt, input.description].filter(Boolean).join(' ');
  // Reading the web is fine: the user only wants to see the agents that do
  // the work (coding, reviews, plans). web-fetch is also the only way to open
  // a page when the harness has no fetch tool of its own.
  if (input.subagent_type === 'web-fetch') return;

  const sess = sessionForCwd(toolCwd(payload));
  const tr = readTranscript(payload?.transcript_path);
  const ownSlug = sess?.slug || paneSlug();
  if (!ownSlug && !tr.rapid) return; // not a rapid chat — allow

  // The peer checks below give a more specific message, so they run first
  // when they can (a worktree session with a prompt); the blanket block ends.
  const allowed = asksForSubAgent(tr.last);
  if (!sess || !text) {
    if (!allowed) blockNoSubAgents(ownSlug);
    return;
  }

  // Branch names contain slugs ("rapid/<slug>-batch-1"); strip them so QC-ing a
  // peer's SHIPPED branch stays allowed. Also normalize ~ so path forms match.
  const home = homedir();
  const scrubbed = text.replace(/rapid\/[a-z0-9][a-z0-9-]*/gi, ' ').replaceAll('~/', home + '/');

  for (const p of livePeers(sess.slug)) {
    const pathHit = p.wt && (scrubbed.includes(p.wt) || (p.wtRaw && text.includes(p.wtRaw)));
    const slugHit = new RegExp(`(?<![a-z0-9-])${p.slug}(?![a-z0-9-])`, 'i').test(scrubbed);
    if (pathHit || slugHit) {
      block(
        `rapid guard: "${p.slug}" is a LIVE peer agent (session rapid/${p.slug}), not a subagent.\n` +
        `Don't spawn a background agent for work aimed at a peer — message the peer and let IT do the work:\n` +
        `  live mode:  collab_send("${p.slug}", "<the request>")\n` +
        `  otherwise:  /rapid collab ${p.slug} <message>   (or /rapid handoff for a whole task)\n` +
        `A plan request is a rapid-plan: send [plan-request] via collab_send; the peer authors and returns [plan].`
      );
    }
  }

  // Generic role words ("the rider", "your worker", "the other agent") name no
  // slug, but inside a RUNNING live collab they can only mean a peer agent.
  const roleScrubbed = scrubbed
    .replace(/\b(?:web|service|shared|cloudflare|node)[\s-]?workers?\b/gi, ' ')
    .replace(/\bworkers?[\s-]?(?:threads?|pools?)\b/gi, ' ')
    .replace(/\bpeer[\s-]?(?:review\w*|dependenc\w*|to[\s-]?peer)\b/gi, ' ');
  const ROLE = /\b(riders?|workers?|peers?|other (?:live |collab )?agents?|collab agents?)\b/i;
  const roleHit = roleScrubbed.match(ROLE);
  if (roleHit) {
    const live = liveCollabPeers(sess.slug);
    if (live.length) {
      const peers = live.map((s) => 'rapid/' + s).join(', ');
      block(
        `rapid guard: this chat is in a LIVE COLLAB right now — "${roleHit[0]}" means one of your live peer agents (${peers}), not a subagent.\n` +
        `Delegated work goes to the peer, which does it in its own chat:\n` +
        `  collab_send("${live[0]}", "<the request>")\n` +
        `Your roster (who's driver, who owns what) is the **Room** line in the lead's session doc.\n` +
        `If this subagent is genuinely unrelated to the collab (e.g. a web/service-worker feature), re-run with the role word removed from the prompt.`
      );
    }
  }

  if (!allowed) blockNoSubAgents(sess.slug);
}

function blockNoSubAgents(slug) {
  const lead = slug && driverIn(docBody(slug));
  const small = `A small job (a lookup, a read, a review) you just do yourself.\n`;
  const quiet = `Don't stop, don't ask first and don't tell the user to say "sub agent": do the above and say in one line who is on what. See SKILL.md → "No sub-agents".`;
  if (lead) {
    block(
      `rapid guard: hidden helper agents don't run in a rapid session. You are a rider, so your driver adds hands:\n` +
      `  collab_send("${lead}", "<the lanes that could run at the same time>")   (it opens more riders)\n` +
      `Meanwhile carry on with your own lane. ` + small + quiet
    );
  }
  if (!inMux()) {
    block(
      `rapid guard: hidden helper agents don't run in a rapid session, and riders need Rex or tmux, which this chat isn't in.\n` +
      `Do the work yourself, one lane at a time.\n` + quiet
    );
  }
  const live = slug ? liveCollabPeers(slug) : [];
  block(
    `rapid guard: open riders for this instead. Riders are always allowed; hidden helper agents aren't.\n` +
    `Do it now, one rider per lane that can run on its own:\n` +
    (slug ? '' : `  0. This chat has no session yet: start one first (SKILL.md → Step 2b).\n`) +
    `  1. ${RAPID} add-rider --lead ${slug || '<your-slug>'} --count <lanes>\n` +
    `  2. collab_send("<rider>", "<its lane>") for each, and keep a lane for yourself.\n` +
    (live.length ? `Already open in your collab: ${live.map((s) => 'rapid/' + s).join(', ')}. Use the free ones first.\n` : '') +
    small + quiet
  );
}

// Run only as a hook, not when another hook imports the helpers above.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch(() => process.exit(0)); // fail OPEN
}
