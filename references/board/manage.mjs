// Also streamed after sessions.mjs for an explicitly confirmed SSH action.
// The destination is derived on the owning machine. Never accept a path.
import {
  closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync,
  readFileSync as readText, constants as flags, unlinkSync, writeFileSync,
} from 'node:fs';
import { join as childPath } from 'node:path';

export function moveDocument(root, { slug, archived, updated }) {
  if (typeof slug !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(slug) || typeof archived !== 'boolean' || !Number.isFinite(updated))
    throw new Error('Invalid session identity');
  const archive = childPath(root, 'archive');
  if (!archived && !existsSync(archive)) mkdirSync(archive, {mode:0o700});
  if (!lstatSync(archive).isDirectory()) throw new Error('Invalid archive directory');
  const filename = slug + '.md';
  const src = childPath(archived ? archive : root, filename);
  const dst = childPath(archived ? root : archive, filename);
  const before = lstatSync(src);
  if (!before.isFile() || before.mtimeMs !== updated || before.size > 2 * 1024 ** 2)
    throw new Error('Session changed. Refresh first.');
  const input = readOriginal(src);
  if (!/^## Notes[ \t]*\r?$/m.test(input)) throw new Error('Invalid session document');
  if (/^\*\*Autoship:\*\*\s*armed\b/m.test(input)) throw new Error('Hold autoship first.');
  const output = archived ? input.replace(/^\*\*Ended:\*\*/gm, '**Previously ended:**') : input;
  // Exclusive creation protects an existing session with the same slug.
  // For a plain move both names refer to the same file until unlink.
  if (input === output) linkSync(src,dst);
  else {
    const fd = openSync(dst, 'wx', 0o600);
    try { writeFileSync(fd, output); fsyncSync(fd); }
    finally { closeSync(fd); }
  }
  const after = lstatSync(src);
  if (!after.isFile() || after.ino !== before.ino || after.mtimeMs !== updated ||
      after.size !== before.size || readOriginal(dst) !== output)
    throw new Error('Session changed. Both copies kept.');
  unlinkSync(src);
}

function readOriginal(path) {
  const fd = openSync(path, flags.O_RDONLY | flags.O_NOFOLLOW | flags.O_NONBLOCK);
  try { return readText(fd,'utf8'); }
  finally { closeSync(fd); }
}
