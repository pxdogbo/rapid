#!/usr/bin/env node
// rapid · inbox — messages other sessions leave in a session doc's `## Inbox`.
//
// A long message to a driver doesn't get pasted into its chat: the relay
// (collab-live/relay.mjs) files it here as a numbered message with a subject,
// and types one line into the driver's chat: "📬 M3 from rapid/<rider>: <subject>".
// The driver reads it straight from here when it has a moment:
//
//   node <skill-dir>/references/inbox.mjs list <slug>        unread messages
//   node <skill-dir>/references/inbox.mjs read <slug> [M3]   print it (all unread
//                                                            without an id), mark read
//   node <skill-dir>/references/inbox.mjs send <to> <from> [subject] < body
//   node <skill-dir>/references/inbox.mjs done <slug> <peer>   mark everything from <peer> read
//
// Doc format (append-only; [ ] unread, [x] read):
//   - [ ] [14:32] M3 rapid/sonic-jet → rapid/warp-shuttle: Lane 2 done, PR #41
//     > the full message, one "  > " line per line
// Older one-line notes (no M id, no body) still parse: their text is the subject.

import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionsDir } from './sessions.mjs';

const ENTRY = /^- \[( |x)\] \[([^\]]*)\]\s+(?:(M\d+)\s+)?rapid\/(\S+)\s+→\s+rapid\/(\S+?):\s?(.*)$/;
const LOOSE = /^- \[( |x)\]\s*(?:\[([^\]]*)\]\s*)?(.*)$/;

export function docPath(slug) {
  const dir = sessionsDir();
  for (const p of [join(dir, `${slug}.md`), join(dir, 'archive', `${slug}.md`)]) if (existsSync(p)) return p;
  return null;
}

// Every entry of an `## Inbox` section, oldest first.
export function parseInbox(body) {
  const out = [];
  let inSection = false;
  for (const line of String(body).replace(/\r\n?/g, '\n').split('\n')) {
    if (/^## /.test(line)) { inSection = /^## Inbox\s*$/.test(line); continue; }
    if (!inSection) continue;
    const m = line.match(ENTRY);
    if (m) {
      out.push({ unread: m[1] === ' ', time: m[2], id: m[3] || null, from: m[4], to: m[5], subject: m[6].trim(), body: [] });
      continue;
    }
    // A hand-written note that doesn't follow the format still counts.
    const loose = line.match(LOOSE);
    if (loose) {
      out.push({ unread: loose[1] === ' ', time: loose[2] || '', id: null, from: '—', to: '', subject: loose[3].trim(), body: [] });
      continue;
    }
    const quoted = line.match(/^\s{2,}> ?(.*)$/);
    if (quoted && out.length) out.at(-1).body.push(quoted[1]);
  }
  out.forEach((e, i) => { e.n = i + 1; });
  return out;
}

// A short subject from a message: an explicit "Subject:" first line, else the
// first line, cut at a sentence end or 80 characters.
export function subjectOf(message) {
  const first = String(message).trim().split('\n')[0].replace(/^subject:\s*/i, '').replace(/^[#>\s]+/, '').replace(/[*_`]/g, '').trim();
  const sentence = first.match(/^(.{12,80}?[.!?])(\s|$)/)?.[1] || first;
  return sentence.length > 80 ? sentence.slice(0, 79).trimEnd() + '…' : sentence;
}

// Long enough to file in the inbox instead of typing into a chat.
export function isLong(message) {
  const t = String(message).trim();
  return t.length > 280 || t.split('\n').filter((l) => l.trim()).length > 3;
}

function hhmm(d = new Date()) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function write(path, text) {
  const tmp = path + '.inbox-tmp';
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

// File a message; returns its id (M<n>).
export function addMail(to, from, message, subject = subjectOf(message)) {
  const path = docPath(to);
  if (!path) throw new Error(`no session doc for "${to}"`);
  let body = readFileSync(path, 'utf8');
  if (!/^## Inbox\s*$/m.test(body)) body = body.replace(/\s*$/, '\n') + '\n## Inbox\n';
  const ids = parseInbox(body).map((e) => Number(e.id?.slice(1) || 0));
  const id = 'M' + (Math.max(0, ...ids) + 1);
  let text = String(message).trim();
  if (/^subject:/i.test(text)) text = text.split('\n').slice(1).join('\n').trim() || text;
  const entry = [`- [ ] [${hhmm()}] ${id} rapid/${from} → rapid/${to}: ${subject.replace(/\n/g, ' ')}`,
    ...text.split('\n').map((l) => '  > ' + l)];
  const lines = body.split('\n');
  const start = lines.findIndex((l) => /^## Inbox\s*$/.test(l));
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^## /.test(lines[i])) { end = i; break; }
  let at = start + 1;
  for (let i = end - 1; i > start; i--) {
    if (lines[i].trim() !== '') { at = i + 1; break; }
  }
  lines.splice(at, 0, ...entry);
  write(path, lines.join('\n'));
  return id;
}

// Read messages (by id, or every unread one) and mark them read.
export function readMail(slug, id) {
  return markRead(slug, (entries) => id ? entries.filter((e) => e.id === id.toUpperCase() || String(e.n) === String(id)) : entries.filter((e) => e.unread));
}

// Answering a peer counts as reading what it left: mark every unread message
// from that peer read (the relay calls this after a collab_send or collab_run
// to it). Returns the ids marked.
export function markFrom(slug, peer) {
  const base = String(peer).split('@')[0];
  if (!docPath(slug)) return [];
  return markRead(slug, (entries) => entries.filter((e) => e.unread && e.from.split('@')[0] === base)).map((e) => e.id || '#' + e.n);
}

function markRead(slug, pick) {
  const path = docPath(slug);
  if (!path) throw new Error(`no session doc for "${slug}"`);
  const body = readFileSync(path, 'utf8');
  const entries = parseInbox(body);
  const want = pick(entries);
  if (want.length) {
    const marks = new Set(want.filter((e) => e.unread).map((e) => e.n));
    let n = 0;
    let inSection = false;
    const out = body.split('\n').map((line) => {
      if (/^## /.test(line)) { inSection = /^## Inbox\s*$/.test(line); return line; }
      // Count every entry parseInbox counts, hand-written ones too, or the numbers drift.
      if (inSection && LOOSE.test(line) && marks.has(++n)) return line.replace(/^- \[ \]/, '- [x]');
      return line;
    });
    if (marks.size) write(path, out.join('\n'));
  }
  return want;
}

export function format(e) {
  const head = `${e.id || '#' + e.n} · ${e.time} · from rapid/${e.from}: ${e.subject}`;
  return e.body.length ? head + '\n' + e.body.join('\n') : head;
}

async function stdin() {
  let s = '';
  for await (const c of process.stdin) s += c;
  return s;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, a, b, c] = process.argv.slice(2);
  try {
    if (cmd === 'list' && a) {
      const unread = parseInbox(readFileSync(docPath(a) || '', 'utf8')).filter((e) => e.unread);
      console.log(unread.length ? unread.map((e) => `${e.id || '#' + e.n} · ${e.time} · rapid/${e.from}: ${e.subject}`).join('\n') : 'Inbox clear.');
    } else if (cmd === 'read' && a) {
      const got = readMail(a, b);
      console.log(got.length ? got.map(format).join('\n\n') : b ? `No message ${b}.` : 'Inbox clear.');
    } else if (cmd === 'done' && a && b) {
      const ids = markFrom(a, b);
      console.log(ids.length ? `Marked read: ${ids.join(', ')}` : 'Nothing unread from ' + b + '.');
    } else if (cmd === 'send' && a && b) {
      const text = await stdin();
      console.log(addMail(a, b, text, c || undefined));
    } else {
      console.error('usage: inbox.mjs list <slug> | read <slug> [M3] | done <slug> <peer> | send <to> <from> [subject] < body');
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
