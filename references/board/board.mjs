#!/usr/bin/env node
// Run from anywhere. No git, multiplexer, agent or page service needed.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
import { currentProject, listenForScope, parseScope } from './scope.mjs';
import { rapidHome, readConfig, sessionsDir } from '../sessions.mjs';
import { sources } from './sources.mjs';
import { states, views } from './model.mjs';
import { createWorkspace } from './workspace.mjs';
import { age, clean, displayStatus, machineStatus } from './format.mjs';

const help = `rapid                         This project in Dash
rapid dash all                Every project
rapid dash PROJECT            That project, from anywhere (rapid dash dice, rapid dash maistro)
rapid dash [all] --open [--rex]
rapid dash [all] [--all | --stopped | --history | --archive] [--local | --host NAME ...] [--once | --json]

  Inside a project, Dash opens on that project (its sessions on every machine,
  and sessions in other projects that work with them). Press g for every
  project (rapid dash all starts there). Press : for actions or ? for keys.
  all           Start with every project (also --global)
  --open        Open beside the chat in Rex, or in a terminal outside Rex
  --rex         Require a Rex split with --open, even if the chat lost its pane ID
  --here        Start with the current Git project (the default inside one)
  --all         Include finished and empty sessions
  --stopped     Show parked, empty or locally stopped queues
  --history     Show finished sessions and archives
  --archive     Show only archived sessions
  --local       Skip SSH
  --host NAME   Use this trusted SSH alias in place of boardHosts (repeatable)
  --once        Print a snapshot (automatic outside a terminal)
  --json        Print the snapshot as JSON

Set "boardHosts": ["laptop", "desktop"] in ~/.rapid/config.json to
include those machines by default. Local sessions are always included.
Interactive Dash uses Node 22+ and installs its locked UI packages on first use.
Snapshots need only Node 18+.`;

function options(args) {
  if (args[0] === '--scope') return parse(args);
  // `rapid dash all` (the word, any case; also global, everywhere) = every project;
  // `rapid dash <project>` = that project's Dash from anywhere.
  args = args.map(a => /^(all|global|everywhere|everything)$/i.test(a) ? '--global' : a);
  const named = args.filter(a => !a.startsWith('-') && args[args.indexOf(a) - 1] !== '--host');
  if (named.length > 1) throw new Error('Name one project: rapid dash <project>');
  let project;
  if (named.length) {
    project = findProject(named[0]);
    args = args.filter(a => a !== named[0]);
  }
  const opts = parse(args);
  if (opts && project) { opts.project = project; delete opts.global; }
  return opts;
}

// A project by the name the user says: case, spaces and dashes don't matter
// ("dice" → DiceAI, "character studio" → character-studio). Exact, then start,
// then anywhere in the name; more than one match lists them.
function findProject(said) {
  const key = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const names = projectNames();
  const want = key(said);
  for (const test of [n => key(n) === want, n => key(n).startsWith(want), n => key(n).includes(want)]) {
    const hits = names.filter(test);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw new Error('"' + said + '" could be ' + hits.join(', ') + '. Say one of those.');
  }
  throw new Error('No project called "' + said + '". Projects: ' + names.join(', '));
}

// Every project rapid knows on this machine: the repos of session documents
// (open and archived) and the personal project rules files.
function projectNames() {
  const names = new Set();
  const dir = sessionsDir();
  for (const d of [dir, join(dir, 'archive')]) {
    let files = [];
    try { files = readdirSync(d).filter(f => f.endsWith('.md')); } catch {}
    for (const f of files) {
      try {
        const repo = readFileSync(join(d, f), 'utf8').match(/^\*\*Repo:\*\*\s*(\/\S+|~\/\S+)/m)?.[1];
        if (repo) names.add(basename(repo.replace(/[),;.]+$/, '').replace(/\/+$/, '')));
      } catch {}
    }
  }
  try { readdirSync(join(rapidHome(), 'projects')).filter(f => f.endsWith('.md')).forEach(f => names.add(f.slice(0, -3))); } catch {}
  return [...names].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

function parse(args) {
  if (args[0] === '--scope' && args.length === 2) return { hosts: [], scope: parseScope(args[1]) };
  if (args.includes('--open')) {
    const global = ['--global','--everywhere','--all-projects'];
    if (args.some(arg => !['--open','--rex','--here',...global].includes(arg))) throw new Error('Use rapid dash [all | <project>] --open [--rex].');
    return { hosts: [], open: true, here: args.includes('--here'), rex: args.includes('--rex'), global: args.some(a => global.includes(a)) };
  }
  const opts = { hosts: [] };
  while (args.length) {
    const arg = args.shift();
    switch (arg) {
      case '--here': opts.here = true; break;
      case '--global': case '--everywhere': case '--all-projects': opts.global = true; break;
      case '--host': opts.hosts.push(args.shift()); break;
      case '--all': case '--stopped': case '--history': case '--archive':
        if (opts.view) throw new Error('Choose a single starting view.');
        opts.view = { '--all': 3, '--stopped': 5, '--history': 6, '--archive': 7 }[arg];
        break;
      case '--local': opts.local = true; break;
      case '--once': opts.once = true; break;
      case '--json': opts.json = true; break;
      case '--help': case '-h': console.log(help); return;
      default: throw new Error('Unknown option. See rapid dash --help');
    }
  }
  if (opts.local && opts.hosts.length) throw new Error('Choose --local or --host.');
  return opts;
}

// Prepare before splitting. A slow first install must never leave the Rex
// launcher waiting on a blank pane. Snapshots and SSH readers skip this path.
function prepareUI() {
  if (Number(process.versions.node.split('.')[0]) < 22) {
    throw new Error('Interactive Dash needs Node 22 or newer');
  }
  const cwd = fileURLToPath(new URL('.', import.meta.url));
  const modules = join(cwd, 'node_modules');
  if (existsSync(modules)) return;
  console.error('Rapid Dash · Setting up Ink…');
  // Stage a clean install in the same directory. Concurrent launches cannot
  // see a partial install, and npm ci never prunes a developer's packages.
  const stage = mkdtempSync(join(cwd, '.ink-install-'));
  try {
    for (const file of ['package.json', 'package-lock.json']) {
      copyFileSync(join(cwd, file), join(stage, file));
    }
    execFileSync('npm', ['ci', '--ignore-scripts', '--no-fund', '--no-audit', '--fetch-retries=1'], {
      cwd: stage, stdio: ['ignore', 'ignore', 'inherit'], timeout: 90000,
    });
    renameSync(join(stage, 'node_modules'), modules);
  } catch {
    if (!existsSync(modules)) throw new Error('Could not install Ink. Run npm ci --ignore-scripts in ' + cwd);
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

async function main() {
  const opts = options(process.argv.slice(2));
  if (!opts) return;
  const interactive = !opts.once && !opts.json && process.stdin.isTTY && process.stdout.isTTY && process.env.TERM !== 'dumb';
  // Inside a project, Dash opens on it; --global (or g in Dash) shows every project.
  // A snapshot (--once, --json) stays global unless --here asks for the project.
  const home = opts.project || (opts.here || opts.open || interactive ? currentProject() : '');
  const scope = opts.scope || { home, focus: !!home && !opts.global };
  const project = scope.focus ? scope.home : '';
  const config = readConfig();
  const machines = sources(config, opts);
  let ui, ready = false;
  if (opts.open || interactive) {
    try {
      prepareUI();
      ready = true;
      // Only the rendering process needs React, Ink and Yoga.
      if (!opts.open) {
        process.env.NODE_ENV ??= 'production';
        ui = await import('./app.mjs');
      }
    } catch (error) {
      console.error('Rapid Dash · ' + clean(error.message.split('\n')[0]) + '. Showing a snapshot.');
    }
  }
  if (opts.open && ready) {
    const { openDash } = await import('./open.mjs');
    const destination = await openDash(opts.rex || config.collabMux === 'rex', scope).catch(error => {
      console.error('Rapid Dash · ' + clean(error.message.split('\n')[0]));
      return null;
    });
    if (destination) {
      console.log('Opened Rapid Dash in ' + destination + ' · ' + (project || 'All projects') + '.');
      return;
    }
    console.error('Could not confirm a visible terminal. Showing a snapshot here.');
  }
  const workspace = createWorkspace(machines, opts.view ?? (project ? 3 : 0), scope);
  if (ui && !opts.open) {
    const stop = listenForScope(workspace);
    try { return await ui.run(workspace); } finally { stop?.(); }
  }

  await workspace.reload();
  const { peers, state, view: { list } } = workspace.snapshot();
  if (opts.json) {
    const status = peers.map(({ name, updated, error, skipped }) => ({ name, updated, error, skipped }));
    console.log(JSON.stringify({ machines: status, sessions: list }, null, 2));
  } else {
    console.log('Rapid Dash  /  ' + (project ? project + '  /  ' : '') + views[state.view] + '  ·  ' + peers.map(machineStatus).join('   '));
    for (const row of list) console.log(clean([
      row.stale ? '!' : '', row.pinned ? '★' : '', row.id, row.project, states[displayStatus(row)][0],
      row.title, age(row.updated),
    ].filter(Boolean).join('  ')));
    if (!list.length) console.log('No sessions in this view.');
  }
  if (peers.some(s => s.error || s.skipped)) process.exitCode = 1;
}

main().catch(error => { console.error('rapid dash: ' + clean(error.message)); process.exitCode = 1; });
