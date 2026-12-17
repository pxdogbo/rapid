// Run in a separate process on the owning machine. Only project names, counts and package timestamps
// cross SSH. Never run hooks, prune metadata or switch branches.
import { closeSync, lstatSync, openSync, readSync, readdirSync as directoryEntries, realpathSync } from 'node:fs';
import { homedir as userHome } from 'node:os';
import { basename, dirname, join as pathJoin, resolve, isAbsolute } from 'node:path';

function optional(fn, fallback) {
  try { return fn(); }
  catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return fallback;
    throw e;
  }
}
function entries(path) {
  return optional(() => directoryEntries(path, {withFileTypes:true}), []);
}
function header(path) {
  return optional(() => {
    if (!lstatSync(path).isFile()) return '';
    const fd = openSync(path, 'r');
    try {
      const buf = Buffer.alloc(8192);
      return buf.toString('utf8', 0, readSync(fd,buf,0,buf.length,0));
    } finally { closeSync(fd); }
  }, '');
}

export function inventory(sessions, root, developer = pathJoin(userHome(),'Developer'), readPackages) {
  if (!isAbsolute(root) || resolve(root) === '/' || resolve(root) === userHome()) throw new Error('Invalid worktree root');
  root = resolve(root);
  const projects = new Set();
  const repos = new Map();
  const checkouts = new Map();
  function add(repo, name) {
    const git = pathJoin(repo,'.git');
    const link = header(git).match(/^gitdir: (.+)$/m);
    const dir = link ? resolve(repo,link[1]) : git;
    const common = header(pathJoin(dir,'commondir')).trim();
    const canonical = optional(() => realpathSync(common ? resolve(dir,common) : dir));
    if (canonical && !repos.has(canonical)) repos.set(canonical,name);
  }
  for (const dir of [sessions, pathJoin(sessions,'archive')]) {
    for (const file of entries(dir)) {
      if (!file.isFile() || !file.name.endsWith('.md')) continue;
      const body = header(pathJoin(dir,file.name));
      const repo = body.match(/^\*\*Repo:\*\*[ \t]*(.+)$/m)?.[1].trim().replace(/\s+\(.*/, '');
      if (!repo || !isAbsolute(repo)) continue;
      const name = basename(repo) === file.name.slice(0,-3) && repo.includes('/worktrees/') ?
        basename(dirname(repo)) : basename(repo);
      projects.add(name);
      add(repo,name);
    }
  }
  // Include trees left behind after their session documents were removed.
  for (const project of entries(root)) {
    if (!project.isDirectory()) continue;
    const path = pathJoin(root,project.name);
    for (const tree of entries(path)) {
      if (tree.isDirectory()) add(pathJoin(path,tree.name),project.name);
    }
  }
  // A machine can have a checkout for a project whose notes live on a peer.
  for (const repo of entries(developer)) {
    if (repo.isDirectory() && entries(pathJoin(developer,repo.name,'.git','worktrees')).length)
      add(pathJoin(developer,repo.name),repo.name);
  }
  for (const [git,name] of repos) {
    const directory = pathJoin(git,'worktrees');
    for (const entry of entries(directory)) {
      if (!entry.isDirectory()) continue;
      const registration = pathJoin(directory,entry.name);
      const pointer = header(pathJoin(registration,'gitdir')).trim();
      if (!pointer) continue;
      const target = resolve(registration,pointer);
      if (basename(target) !== '.git') continue;
      // Require a live .git file that points back to this registration.
      // Missing paths and paths reused by a different checkout count as zero.
      const back = header(target).match(/^gitdir: (.+)$/m);
      if (!back || optional(() => realpathSync(resolve(dirname(target),back[1]))) !== registration) continue;
      checkouts.set(name,(checkouts.get(name) || 0)+1);
      if (target.startsWith(root+'/')) projects.add(name);
    }
  }
  const result = {projects:[...projects], counts:[...checkouts]};
  if (readPackages) {
    const deadline = Date.now() + 4500;
    const times = new Map();
    for (const [git,name] of repos) {
      if (!projects.has(name) || basename(git) !== '.git') continue;
      const updated = readPackages(git,deadline);
      if (updated > (times.get(name) || 0)) times.set(name,updated);
    }
    result.packages = [...times];
  }
  return result;
}
