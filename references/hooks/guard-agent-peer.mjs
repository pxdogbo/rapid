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
// (this session AND at least one peer are registered in
// ~/.rapid/collab-panes.json with their panes still alive in tmux), the words
// rider/worker/peer/other-agent in a subagent prompt can only mean a live
// peer, so they block too — with the real peer slugs named in the fix.
// Technical uses (web/service worker, worker thread, peer dependency/review)
// are scrubbed first, and outside a running live collab the role words are
// ignored entirely, so ordinary subagent use never trips it.
//
// NO SUB-AGENTS AT ALL (v1.47.0): in a chat that has a rapid session, every
// Agent/Task/Workflow spawn is blocked unless the user's LATEST message says
// "sub agent" (subagent / sub-agent). The user wants to see and steer every
// agent in a session: big work goes to a rider (a visible tmux pane), the rest
// is done inline. "A rapid chat" = the tool cwd is a session worktree, OR this
// pane is in the collab registry, OR the transcript shows the rapid skill was
// invoked (`/rapid…` slash command or Skill(rapid)) — so driver panes at the
// repo root are covered too.
//
// SAFETY: read-only; fails OPEN on any error. Blocking feeds the reason back to
// the agent (exit 2), which is the point — it converts the mistake into the
// correct collab_send in the same turn.

import { readPayload, toolCwd, sessionForCwd, sessionsDir, rapidHome, expand, block } from './_shared.mjs';
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { mux, myPane } from '../collab-live/mux.mjs';

const SUB_AGENT_WORD = /\bsub[\s-]?agents?\b/i;
const NEGATION = /\b(?:don'?t|doesn'?t|do not|no|never|not|unless|without|instead of|stop|avoid)\b/i;

// The user asked for a sub-agent: some sentence of their latest message says
// "sub agent" without a negation ("don't use sub agents unless I say sub
// agent" grants nothing; "use a sub agent for the research" does).
function asksForSubAgent(text) {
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

// Peer slugs of a LIVE collab this session is in right now: both this session
// and the peer are in the pane registry, and the peer's pane still exists in
// tmux. Empty array = not in a running live collab (role words stay inert).
function liveCollabPeers(ownSlug) {
  try {
    const reg = JSON.parse(readFileSync(join(rapidHome(), 'collab-panes.json'), 'utf8'));
    if (!reg[ownSlug]?.pane) return [];
    const others = Object.entries(reg).filter(([s]) => s !== ownSlug);
    if (!others.length) return [];
    let panes;
    try {
      panes = new Set(
        mux(['list-panes', '-a', '-F', '#{pane_id}']).trim().split('\n')
      );
    } catch {
      return []; // no tmux → nothing live right now
    }
    if (!panes.has(reg[ownSlug].pane)) return [];
    return others.filter(([, i]) => i?.pane && panes.has(i.pane)).map(([s]) => s);
  } catch {
    return [];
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
  const live = slug ? liveCollabPeers(slug) : [];
  block(
    `rapid guard: no sub-agents in a rapid session — the user hasn't said "sub agent".\n` +
    `The user wants to see and steer every agent, so:\n` +
    `  • do it yourself (reads, searches, reviews and fixes included), or\n` +
    (live.length
      ? `  • hand it to a rider: collab_send("${live[0]}", "<the lane>")  (riders: ${live.map((s) => 'rapid/' + s).join(', ')}), or add one with \`rider 1\`.\n`
      : `  • in a live collab (tmux), hand it to a rider or add one with \`rider 1\`.\n`) +
    `Only when the user's message says "sub agent" may you spawn one. See SKILL.md → "No sub-agents".`
  );
}

// Run only as a hook, not when another hook imports the helpers above.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch(() => process.exit(0)); // fail OPEN
}
