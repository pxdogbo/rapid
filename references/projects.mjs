// The projects rapid knows on this machine, by the name a person says.
//   node projects.mjs find <name>   print the project's repo folder, or why not
//   node projects.mjs list          every project and its folder
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expand, rapidHome, sessionsDir } from './sessions.mjs';

// name → repo folder, from session documents (open and archived) and the
// personal project rules files. The newest document that names a folder wins.
export function projectRepos() {
  const repos = new Map();
  const dir = sessionsDir();
  for (const d of [join(dir, 'archive'), dir]) {
    let files = [];
    try { files = readdirSync(d).filter(f => f.endsWith('.md')); } catch {}
    for (const f of files) {
      try {
        const raw = readFileSync(join(d, f), 'utf8').match(/^\*\*Repo:\*\*\s*(\/\S+|~\/\S+)/m)?.[1];
        if (!raw) continue;
        const repo = expand(raw.replace(/[),;.]+$/, '').replace(/\/+$/, ''));
        if (existsSync(repo)) repos.set(basename(repo), repo);
        else if (!repos.has(basename(repo))) repos.set(basename(repo), '');
      } catch {}
    }
  }
  try {
    for (const f of readdirSync(join(rapidHome(), 'projects'))) {
      if (f.endsWith('.md') && !repos.has(f.slice(0, -3))) repos.set(f.slice(0, -3), '');
    }
  } catch {}
  repos.delete('');
  return repos;
}

// Case, spaces and dashes don't matter ("dice" → DiceAI, "character studio" →
// character-studio). Exact, then the start of a name, then anywhere in it.
export function findProject(said, names = [...projectRepos().keys()]) {
  const key = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = key(said);
  names = [...names].sort((a, b) => a.localeCompare(b));
  if (!want) throw new Error('Name a project. Projects: ' + names.join(', '));
  for (const test of [n => key(n) === want, n => key(n).startsWith(want), n => key(n).includes(want)]) {
    const hits = names.filter(test);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw new Error('"' + said + '" could be ' + hits.join(', ') + '. Say one of those.');
  }
  throw new Error('No project called "' + said + '". Projects: ' + names.join(', '));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    const repos = projectRepos();
    if (cmd === 'list') for (const [n, r] of [...repos].sort()) console.log(n + '\t' + (r || '(folder unknown)'));
    else if (cmd === 'find') {
      const name = findProject(rest.join(' '), repos.keys());
      if (!repos.get(name)) throw new Error('Rapid knows ' + name + ' but not its folder on this Mac. Run rapid start inside it once.');
      console.log(repos.get(name));
    } else throw new Error('Use: projects.mjs find <name> | list');
  } catch (e) { console.error(e.message); process.exit(1); }
}
