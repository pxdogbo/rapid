// Self-contained so SSH can run exactly the same read-only measurement.
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, isAbsolute } from 'node:path';
import { execFileSync } from 'node:child_process';

export function measure() {
  const home = process.env.RAPID_HOME || join(homedir(), '.rapid');
  let root = '~/worktrees';
  try {
    root = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).worktreesRoot || root;
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (root.startsWith('~/')) root = join(homedir(), root.slice(2));
  if (!isAbsolute(root)) throw new Error('Invalid worktree root');
  if (!existsSync(root)) return { kb: 0, projects: [] };
  root = realpathSync(root);
  if (root === '/' || root === homedir()) throw new Error('Invalid worktree root');
  const output = execFileSync('du', ['-k', '-d', '1', root], { encoding: 'utf8', timeout: 90000 });
  const projects = [];
  let kb;
  for (const line of output.trimEnd().split('\n')) {
    const [size, path] = line.split('\t');
    if (!/^\d+$/.test(size) || !path) throw new Error('Invalid disk summary');
    if (path === root) kb = Number(size);
    else if (dirname(path) === root) projects.push({ name: basename(path), kb: Number(size) });
  }
  if (!Number.isSafeInteger(kb)) throw new Error('Missing disk total');
  return { kb, projects: projects.sort((a, b) => b.kb - a.kb) };
}
