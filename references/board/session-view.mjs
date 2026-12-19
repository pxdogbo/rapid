// The complete file stays available alongside the task-oriented sections.
// Never interpret Markdown links, shell snippets or inbox messages as actions.
import { parseInbox } from '../inbox.mjs';
export const pages = ['Overview', 'Notes', 'Inbox', 'Collab', 'Pushes', 'Full doc'];

// Inbox messages, newest first, from a parsed document.
export function inboxEntries(doc) {
  return doc?.raw ? parseInbox(doc.raw.join('\n')).reverse() : [];
}

// The Inbox page: a list (who, subject, time) or one opened message.
export function mailLines(doc, mail, add, c) {
  const list = inboxEntries(doc);
  if (!list.length) return add('Inbox empty. Messages other agents leave for this session show up here.', c.muted);
  const index = Math.min(mail?.index || 0, list.length - 1);
  if (mail?.open) {
    const e = list[index];
    add('From ' + e.from + '   ·   ' + e.time + (e.id ? '   ·   ' + e.id : '') + (e.unread ? '   ·   unread' : '   ·   read'), c.muted);
    add('');
    // A body that starts with the subject shows it once, as the heading.
    const body = e.body[0]?.startsWith(e.subject) ? e.body : [e.subject, ...(e.body.length ? [''] : []), ...e.body];
    add(body[0], c.white, true);
    for (const l of body.slice(1)) add(l || ' ');
    if (!e.body.length) { add(''); add('That line is the whole message.', c.muted); }
    add('');
    add('Esc  back to the inbox', c.accent);
    return;
  }
  const unread = list.filter(e => e.unread).length;
  add('Inbox   ·   ' + (unread ? unread + ' unread' : 'all read') + '   ·   ' + list.length + ' message' + (list.length === 1 ? '' : 's'), c.muted);
  add('');
  list.forEach((e, i) => {
    const focus = i === index;
    const who = e.from.split('@')[0];
    add((focus ? '▸ ' : '') + (e.unread ? '● ' : '○ ') + who + '  ·  ' + e.subject + (e.time ? '   ' + e.time : ''),
      focus ? c.accent : e.unread ? c.white : c.muted, focus || e.unread, { mail: i });
  });
  add('');
  add('↑↓ choose   Enter open   (reading here doesn’t mark it read)', c.muted);
}

export function sessionPages(body) {
  const raw = body.replace(/\r\n?/g, '\n').split('\n');
  const sections = new Map();
  let section = [];
  for (const line of body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      section = [];
      sections.set(heading[1].toLowerCase(), section);
    } else section.push(line);
  }
  const notes = [];
  for (const line of sections.get('notes') || []) {
    const match = line.match(/^- \[([ ~cx!p-])\]\s*(.*)$/);
    if (match) notes.push({ n:notes.length + 1, mark:match[1], title:match[2], details:[] });
    else if (line.trim() && notes.length) notes.at(-1).details.push(line);
  }
  return { raw, sections, notes };
}

const labels = { '~':'Working', '!':'Needs you', ' ':'Queued', c:'To ship', x:'Shipped', p:'Parked', '-':'Dropped' };
export function overview(doc, row, add, c) {
  const onMain = { yes: 'all work on main', no: 'work not on main yet', unknown: 'ship state unknown' }[row.onMain];
  add(row.project + '  /  ' + row.host + '  ·  ' + row.progress + ' shipped  ·  ' + row.unread + ' unread' + (onMain ? '  ·  ' + onMain : ''), c.muted);
  const shippedLine = (doc.raw || []).map(l => l.match(/^\*\*Shipped:\*\*\s*(?:no|unknown) — (.*?)(?:\s*\(checked [^)]*\))?$/)).find(Boolean);
  if (shippedLine) add(shippedLine[1], c.yellow);
  if (row.surface) add(row.surface);
  const recent = doc.notes.filter(n => n.mark === 'x').reverse();
  for (const [heading, items, color] of [
    ['In progress', doc.notes.filter(n => n.mark === '~'), c.blue],
    ['Needs you', doc.notes.filter(n => n.mark === '!'), c.pink],
    ['Ready to ship', doc.notes.filter(n => n.mark === 'c'), c.yellow],
    ['Recently shipped', recent.slice(0, 5), c.green],
    ['Up next', doc.notes.filter(n => n.mark === ' ').slice(0, 5), c.white],
    ['Parked', doc.notes.filter(n => n.mark === 'p').slice(0, 3), c.muted],
  ]) {
    if (!items.length) continue;
    add('');
    add(heading, color, true);
    for (const item of items) {
      add('#' + item.n + '  ' + item.title, c.white, true);
      const details = item.details.filter(l => !/^\s*- (?:branch:|reach:|→ PR )/i.test(l));
      const outcome = details.filter(l => /^\s*- (?:outcome|waiting on|parked|result|progress):/i.test(l));
      for (const line of (outcome.length ? outcome : details.slice(0, 2))) add(line, c.ink);
    }
  }
  if (!doc.notes.length) add('No notes yet.', c.muted);
  add('');
  add('All recorded details are in Notes and Full doc.', c.muted);
}

export function sectionLines(doc, page, add, c) {
  const lines = page === 5 ? doc.raw : doc.sections.get(pages[page].toLowerCase()) || [];
  if (!lines.some(line => line.trim())) return add('No entries yet.', c.muted);
  let number = 0;
  for (const line of lines) {
    const task = line.match(/^- \[(.)\]\s*(.*)$/);
    if (page === 1 && task && Object.hasOwn(labels,task[1])) {
      add('#' + (++number) + '  ·  ' + labels[task[1]] + '   ' + task[2], c.white, true);
    } else if (page === 2 && task) {
      add((task[1] === ' ' ? '● Unread   ' : '✓ Read   ') + task[2], task[1] === ' ' ? c.green : c.ink, true);
    } else if (/^#{1,3} /.test(line)) add(line, c.green, true);
    else if (/^\s*- (outcome|waiting on|result):/i.test(line)) add(line, c.white, true);
    else add(line);
  }
}
