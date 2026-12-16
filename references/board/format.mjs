// Note titles and remote output are data. Never replay terminal controls.
export const clean = text => String(text ?? '').replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu, ' ');

export function age(when, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - when) / 60000));
  if (!min) return 'now';
  if (min < 60) return min + 'm';
  if (min < 1440) return Math.floor(min / 60) + 'h';
  return Math.floor(min / 1440) + 'd';
}

export function machineStatus(s) {
  if (s.error) return '! ' + s.name + ' · ' + s.error + (s.updated ? ' · stale ' + age(s.updated) : '');
  if (!s.updated) return '○ ' + s.name + ' · connecting';
  return '● ' + s.name + (s.skipped ? ' · ' + s.skipped + ' unreadable' : '');
}
export const displayStatus = row => row.archived ? 'archived' : row.marked ? 'stopped' : row.status;
export const plain = text => text.replace(/(\*\*|`)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/^(?:waiting on|lane from rapid\/[\w-]+):\s*/i, '')
  .replace(/^\(deadline:[^)]*\)\s+(?=\S)/i, '').trim();
