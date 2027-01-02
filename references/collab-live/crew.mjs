#!/usr/bin/env node
// rapid · crew — opens riders that start from the driver's CURRENT code, on this
// Mac or another one.
//
//   crew.mjs add --lead <slug> [--count N] [--agent claude|codex|opencode] [--on <machine>] [--no-open]
//   crew.mjs base <rider>        the ref a rider cuts its next branch from, rebuilt now
//   crew.mjs sync <rider>        rebuild it and send it (the driver's side of the same thing)
//   crew.mjs fetch <rider>       bring an away rider's branches into this repo
//   crew.mjs peek <rider>        the last lines of an away rider's chat
//   crew.mjs close <rider> [--anyway]   close an away rider
//   crew.mjs reopen <rider>      a new chat for a rider whose chat closed with work left (run by its driver)
//   crew.mjs list                away riders
//
// THE BASE. A rider used to start from origin/main, so it missed everything the
// driver had not shipped yet. Its base is now origin/main plus the unshipped
// work of the driver and of the riders on its roster, uncommitted edits
// included, squashed into ONE commit titled "rapid base: …" at
// refs/rapid/base/<rider>. Nobody's branch, index or files are touched to build
// it. That commit is a copy of work its owner still holds: whoever ships skips
// it, and cleanup ignores it.
//
// AWAY RIDERS run on another Mac, reached by ssh. The base goes there by git
// over ssh, so nothing has to be pushed to GitHub. The chat opens in that Mac's
// Rex, where its logins work (they are locked in a plain ssh session), and the
// relay carries messages both ways over Tailscale.

import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname, networkInterfaces, tmpdir, userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mux, myPane, rexBin, arranged } from './mux.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RELAY = join(HERE, 'relay.mjs');
const REAP = join(HERE, '..', 'hooks', 'reap.mjs');
const HOME = join(homedir(), '.rapid');
const AWAY = join(HOME, 'away-riders.json');
const TITLE = 'rapid base: ';
const AGENTS = ['claude', 'codex', 'opencode'];
const SLUG = /^[a-z0-9][a-z0-9-]{0,60}$/;

const expand = (p) => (p && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return {}; } };
const writeJson = (f, d) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(d, null, 2) + '\n'); };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const config = () => readJson(join(HOME, 'config.json'));
const sessionsDir = () => expand(config().sessionsRoot) || join(HOME, 'sessions');
const docPath = (s) => [join(sessionsDir(), `${s}.md`), join(sessionsDir(), 'archive', `${s}.md`)].find(existsSync);
const header = (body, name) => { const m = body.match(new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.+?)[ \\t]*$`, 'm')); return m && m[1] !== 'n/a' ? m[1] : null; };
function die(msg) { console.error(`crew: ${msg}`); process.exit(1); }
function git(dir, args, env) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
function must(dir, args, env) {
  const r = git(dir, args, env);
  if (!r.ok) throw new Error(`git ${args[0]}: ${r.err || r.out}`);
  return r.out;
}

// ── The base ────────────────────────────────────────────────────────────────
// Who is on the driver's roster (its `**Room**` line), the driver first.
function roster(lead) {
  const path = docPath(lead);
  if (!path) return [lead];
  const room = (readFileSync(path, 'utf8').match(/^\*\*Room\*\* ·.*$/m) || [''])[0];
  return [...new Set([lead, ...[...room.matchAll(/rapid\/([a-z0-9-]+)/g)].map((m) => m[1])])];
}
// Branches of notes that are finished or in progress but not shipped.
function unshippedBranches(body) {
  const notes = (body.split(/^## Notes[ \t]*$/m)[1] || '').split(/^## /m)[0];
  return notes.split(/^(?=- \[)/m).filter((n) => /^- \[[c~]\]/.test(n))
    .flatMap((n) => [...n.matchAll(/^\s+- branch:\s*`?([^\s`(]+)/gm)].map((m) => m[1]));
}
// Everything uncommitted in a worktree as a commit on top of its HEAD, built in
// a throwaway index. node_modules links and .env files are left out.
function uncommitted(wt) {
  if (!git(wt, ['status', '--porcelain']).out) return null;
  const tmp = mkdtempSync(join(tmpdir(), 'rapid-base-'));
  const env = { GIT_INDEX_FILE: join(tmp, 'index') };
  try {
    must(wt, ['read-tree', 'HEAD'], env);
    must(wt, ['add', '-A', '--', '.', ':(exclude,glob)**/node_modules', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.*'], env);
    const tree = must(wt, ['write-tree'], env);
    if (tree === must(wt, ['rev-parse', 'HEAD^{tree}'])) return null;
    return must(wt, ['commit-tree', tree, '-p', 'HEAD', '-m', 'uncommitted']);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
// Apply one commit's change to a tree. Null = it doesn't fit.
function pick(root, tree, commit) {
  const parent = must(root, ['rev-parse', `${commit}^`]);
  const onto = must(root, ['commit-tree', tree, '-p', parent, '-m', 'onto']);
  const r = git(root, ['merge-tree', '--write-tree', onto, commit]);
  return r.ok ? r.out.split('\n')[0] : null;
}
const hasRemote = (root) => git(root, ['remote', 'get-url', 'origin']).ok;
// What riders start from: main on GitHub, or the project's own main when it has
// no remote (a new project that only lives on this Mac).
function trunk(root) {
  const b = ['origin/main', 'origin/master', 'main', 'master', 'HEAD'].find((x) => git(root, ['rev-parse', '-q', '--verify', `${x}^{commit}`]).ok);
  if (!b) throw new Error(`${root} has no commit yet, and riders each start from a copy of the last one. Make the first commit there, then run this again.`);
  return b;
}
function buildBase(root, lead, rider) {
  const remote = hasRemote(root);
  const fetched = !remote || git(root, ['fetch', '-q', 'origin', 'main']).ok || git(root, ['fetch', '-q', 'origin']).ok;
  const main = must(root, ['rev-parse', trunk(root)]);
  let tree = must(root, ['rev-parse', `${main}^{tree}`]);
  const took = [], left = [];
  for (const who of roster(lead)) {
    const path = docPath(who);
    if (!path) continue; // an away rider: its work arrives with `fetch`
    const body = readFileSync(path, 'utf8');
    const wt = expand(header(body, 'Worktree')) || expand(header(body, 'Repo'));
    const branches = unshippedBranches(body);
    const here = wt && existsSync(wt) ? wt : null;
    const on = here && git(here, ['symbolic-ref', '-q', '--short', 'HEAD']).out;
    // The branch checked out right now counts even if the doc lags behind.
    if (on && on.startsWith(`rapid/${who}`) && !/-batch-\d+$/.test(on) && git(here, ['status', '--porcelain']).out) branches.push(on);
    const work = [];
    for (const b of new Set(branches)) {
      const list = git(root, ['log', '--reverse', '--no-merges', '--format=%H %s', `${main}..${b}`]);
      if (list.ok) work.push([b, list.out.split('\n').filter(Boolean).filter((l) => !l.slice(41).startsWith(TITLE)).map((l) => l.slice(0, 40))]);
    }
    const loose = here && uncommitted(here);
    if (loose) work.push([`rapid/${who}'s uncommitted edits`, [loose]]);
    for (const [name, commits] of work) {
      let t = tree;
      for (const c of commits) { t = pick(root, t, c); if (!t) break; }
      if (!t) left.push(name);
      else if (t !== tree) { tree = t; took.push(name); }
    }
  }
  const sha = took.length ? must(root, ['commit-tree', tree, '-p', main, '-m', `${TITLE}unshipped work of rapid/${lead}\n\n${took.join('\n')}`]) : main;
  const ref = `refs/rapid/base/${rider}`;
  // Same content on the same main → keep the old commit, so nothing looks new.
  const old = git(root, ['rev-parse', '-q', '--verify', ref]).out;
  const same = old && git(root, ['rev-parse', `${old}^{tree}`]).out === tree && git(root, ['merge-base', '--is-ancestor', main, old]).ok;
  if (!same) must(root, ['update-ref', ref, sha]);
  return { ref, sha: same ? old : sha, took, left, fetched, remote };
}
function sayBase(b) {
  const out = [b.took.length ? `Starts from the latest main plus ${b.took.length} unshipped change(s): ${b.took.join(', ')}.` : 'Starts from the latest main (nothing unshipped to add).'];
  if (b.left.length) out.push(`⚠️ NOT included, because it conflicts with newer work: ${b.left.join(', ')}. Say so if the job needs it.`);
  if (!b.fetched) out.push("⚠️ Couldn't reach GitHub, so main may be a little old.");
  if (!b.remote) out.push('This project has no GitHub remote, so nobody opens a PR: a rider commits and sends you its branch, and you merge it into main here.');
  return out.join('\n');
}

// ── Making a session ────────────────────────────────────────────────────────
const ADJ = 'swift brisk turbo nitro zippy speedy drifting blazing sonic hyper nimble fleet dashing racing darting flying soaring express lightning quick agile snappy zooming quantum warp kinetic stealth peppy aero'.split(' ');
const VEH = 'kart sled jet buggy scooter glider rocket drone kayak yacht tram moped luge rover trike atv blimp coupe chopper cruiser shuttle capsule sub jetpack bobsled quad mech rig cab segway raft maglev'.split(' ');
function freshSlug(root, taken = []) {
  for (let i = 0; i < 500; i++) {
    const s = `${ADJ[Math.floor(Math.random() * ADJ.length)]}-${VEH[Math.floor(Math.random() * VEH.length)]}`;
    if (!taken.includes(s) && !docPath(s) && !readJson(AWAY)[s] && !git(root, ['rev-parse', '-q', '--verify', `refs/heads/rapid/${s}`]).ok) return s;
  }
  throw new Error('no free session name');
}
function makeSession(root, slug, base, driver, driverHost) {
  const wt = join(expand(config().worktreesRoot) || join(homedir(), 'worktrees'), basename(root), slug);
  mkdirSync(dirname(wt), { recursive: true });
  must(root, ['worktree', 'add', '-q', wt, '-b', `rapid/${slug}`, base.ref]);
  const deps = join(root, 'node_modules');
  if (existsSync(deps) && !existsSync(join(wt, 'node_modules'))) {
    symlinkSync(deps, join(wt, 'node_modules'));
    const ex = must(wt, ['rev-parse', '--path-format=absolute', '--git-path', 'info/exclude']);
    let cur = ''; try { cur = readFileSync(ex, 'utf8'); } catch {}
    if (!/^\/node_modules$/m.test(cur)) { mkdirSync(dirname(ex), { recursive: true }); appendFileSync(ex, `${cur && !cur.endsWith('\n') ? '\n' : ''}/node_modules\n`); }
  }
  const held = base.took.length > 0 || !base.remote;
  mkdirSync(sessionsDir(), { recursive: true });
  writeFileSync(join(sessionsDir(), `${slug}.md`), `# rapid/${slug}

**Started:** ${new Date().toISOString()}
**Surface:**
**Repo:** ${root}
**Worktree:** ${wt}
**Branch:** rapid/${slug}
**Pushed:** no
**Autoship:** ${held ? 'held' : 'on (2m)'}
**Driver:** rapid/${driver}${driverHost ? ` via ${driverHost}` : ''}

## Notes

## Collab
- [${new Date().toTimeString().slice(0, 5)}] collab opened with rapid/${driver} — driver: rapid/${driver} (you are a rider${driverHost ? ', on another Mac' : ''})

## Inbox
`);
  return wt;
}

// ── Other Macs ──────────────────────────────────────────────────────────────
const tailnetIp = () => Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(i.address))?.address || null;
const NAMES = { mini: ['mini', 'mac-mini'], 'mac-mini': ['mini', 'mac-mini'], macmini: ['mini', 'mac-mini'], macbook: ['macbook', 'laptop'], 'macbook-pro': ['macbook', 'laptop'], laptop: ['macbook', 'laptop'] };
// A machine as the user says it → its ssh host, or null when it is this one.
function resolveHost(said) {
  const key = said.toLowerCase().trim().replace(/^(the|my)\s+/, '').replace(/\s+/g, '-');
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(key)) die(`"${said}" doesn't look like a machine name.`);
  if (['here', 'this', 'this-mac', 'local'].includes(key)) return null;
  const known = (existsSync(join(homedir(), '.ssh/config')) ? readFileSync(join(homedir(), '.ssh/config'), 'utf8') : '')
    .split('\n').filter((l) => /^\s*host\s/i.test(l)).flatMap((l) => l.trim().split(/\s+/).slice(1)).filter((h) => !/[*?!]/.test(h));
  const tries = NAMES[key] || [key];
  const host = tries.find((t) => known.includes(t));
  const me = [hostname(), run('scutil', ['--get', 'ComputerName'])].join(' ').toLowerCase().replace(/\s+/g, '-');
  if (!host) {
    const isMini = /mini/.test(me), isBook = /macbook/.test(me);
    if ((tries.includes('mini') && isMini) || (tries.includes('macbook') && isBook)) return null;
    die(`no ssh host for "${said}" in ~/.ssh/config. Known: ${known.join(', ') || 'none'}.`);
  }
  const addr = (run('ssh', ['-G', host]).match(/^hostname (.+)$/m) || [])[1];
  return addr && addr === tailnetIp() ? null : host;
}
function run(cmd, args) { try { return execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } }
const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8'];
// Run one crew command on another Mac. Arguments travel as base64 JSON, so no
// name or path is ever read by a shell there.
function there(host, cmd, data, timeout = 120_000) {
  const b64 = Buffer.from(JSON.stringify(data)).toString('base64');
  const r = spawnSync('ssh', [...SSH, host, `zsh -lc 'node ~/.claude/skills/rapid/references/collab-live/crew.mjs ${cmd} ${b64}'`], { encoding: 'utf8', timeout });
  const line = (r.stdout || '').trim().split('\n').pop() || '';
  let d; try { d = JSON.parse(line); } catch { throw new Error(`${host}: ${(r.stderr || r.stdout || r.error?.message || 'no answer').trim().split('\n').slice(-3).join(' ')}`); }
  if (d.error) throw new Error(`${host}: ${d.error}`);
  return d;
}
const gitTo = (root, host, path, ...args) => must(root, [args[0], '-q', ...args.slice(1, -1), `${host}:${path}`, args.at(-1)], { GIT_SSH_COMMAND: `ssh ${SSH.join(' ')}` });
const repoId = (url) => (url.match(/[:/]([^/:]+\/[^/]+?)(?:\.git)?\/?$/) || [])[1]?.toLowerCase() || null;

// Their side: where is this project here? Clones it when it isn't.
function prep({ origin }) {
  const id = repoId(origin);
  if (!id || !/^[\w.-]+\/[\w.-]+$/.test(id)) throw new Error(`can't tell which project ${origin} is`);
  const dev = join(homedir(), 'Developer');
  const dirs = existsSync(dev) ? readdirSync(dev).map((d) => join(dev, d)) : [];
  const found = dirs.find((d) => existsSync(join(d, '.git')) && repoId(git(d, ['remote', 'get-url', 'origin']).out) === id);
  if (found) return { path: found };
  if (!rexBin()) throw new Error(`${id} isn't on this Mac, and Rex isn't installed to download it`);
  const name = origin.match(/([^/:]+?)(?:\.git)?\/?$/)[1];
  const path = join(dev, name);
  if (existsSync(path)) throw new Error(`~/Developer/${name} exists but is a different project`);
  const tmp = mkdtempSync(join(tmpdir(), 'rapid-clone-'));
  execFileSync(rexBin(), ['new', `rapid-clone-${name}`, '--', '/bin/zsh', '-lc', 'git clone -q "$1" "$2" 2> "$3/log"; echo $? > "$3/code"', 'clone', `https://github.com/${id}.git`, path, tmp], { stdio: 'pipe' });
  for (let i = 0; i < 280 && !existsSync(join(tmp, 'code')); i++) sleep(1000);
  const code = existsSync(join(tmp, 'code')) ? readFileSync(join(tmp, 'code'), 'utf8').trim() : 'timeout';
  const log = existsSync(join(tmp, 'log')) ? readFileSync(join(tmp, 'log'), 'utf8').trim() : '';
  rmSync(tmp, { recursive: true, force: true });
  try { mux(['kill-session', '-t', `rapid-clone-${name}`]); } catch {}
  if (code !== '0') throw new Error(`downloading ${id} failed (${code}) ${log.split('\n').pop()}`);
  return { path, cloned: true };
}
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// Their side: make the session from the base that was just sent, open its chat.
// A rider's model and effort go on its launch line, for that chat only.
// Never type /model or /effort into a chat: Claude Code saves those as the
// user's default for every chat on the Mac (observed: a driver pinned every
// chat to one Opus version, so the next one never showed up).
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
function checkModel(model, effort) {
  if (model && !/^[\w.:\/\[\]#-]{1,120}$/.test(model)) throw new Error('--model is a model name such as opus, sonnet or gpt-5.5.');
  if (effort && !EFFORTS.includes(effort)) throw new Error(`--effort is one of ${EFFORTS.join(', ')}.`);
}
// OpenCode 2 has no --model flag: opencode.mjs puts the model in the chat itself.
function opencode(cmd, dir, model, effort) {
  const r = spawnSync(process.execPath, [join(HERE, 'opencode.mjs'), cmd, ...(dir ? [dir] : []), ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || '').trim().replace(/^rapid: /, '') || 'OpenCode did not answer');
  return r.stdout.trim();
}
function modelArgs(agent, model, effort, dir) {
  const a = [];
  if (agent === 'codex') { if (model) a.push('-m', model); if (effort) a.push('-c', `model_reasoning_effort="${effort === 'max' ? 'xhigh' : effort}"`); }
  else if (agent === 'opencode') {
    // No model named: still ask, so the chat doesn't open on one that is off.
    try { a.push(...opencode('args', dir, model, effort).split('\n').filter(Boolean)); } catch (e) { if (model) throw e; }
  }
  else { if (model) a.push('--model', model); if (effort) a.push('--effort', effort); }
  return a;
}
function open({ slug, lead, driverHost, path, agent, took, model, effort }) {
  if (!SLUG.test(slug) || !SLUG.test(lead) || !AGENTS.includes(agent)) throw new Error('bad request');
  checkModel(model, effort);
  if (docPath(slug)) throw new Error(`rapid/${slug} already exists here`);
  if (!rexBin()) throw new Error('Rex is not installed here');
  process.env.RAPID_MUX = 'rex';
  const wt = makeSession(path, slug, { ref: `refs/rapid/base/${slug}`, took }, lead, driverHost);
  const sess = `rapid-riders-${basename(path).replace(/[^A-Za-z0-9_-]+/g, '-')}`;
  let pane;
  try {
    mux(['has-session', '-t', sess]);
    const last = mux(['list-panes', '-t', sess, '-F', '#{pane_id}']).trim().split('\n').pop();
    const keep = !arranged(last, 'even-horizontal'); // the user arranged this tab: leave it
    pane = mux(['split-window', '-h', '-t', last, '-c', wt, '-P', '-F', '#{pane_id}']).trim();
    if (!keep) mux(['select-layout', '-t', pane, 'even-horizontal']);
  } catch {
    mux(['new-session', '-d', '-s', sess, '-c', wt]);
    pane = mux(['list-panes', '-t', sess, '-F', '#{pane_id}']).trim().split('\n')[0];
  }
  const say = `Use the rapid skill: you are a rider, session rapid/${slug}, already bound to this folder. Your driver is rapid/${lead} on another Mac. Join: collab_send "joined, ready" to ${lead}, then wait for the job.`;
  const flags = modelArgs(agent, model, effort, wt).map(shq).join(' ');
  mux(['send-keys', '-t', pane, `${agent}${flags ? ` ${flags}` : ''} ${agent === 'opencode' ? '--prompt ' : ''}${shq(say)}`, 'Enter']);
  let state = '';
  for (let i = 0; i < 60; i++) {
    sleep(1000);
    state = run(process.execPath, [RELAY, 'box', pane]);
    if (state !== 'busy' && state !== 'empty') continue;
    const r = spawnSync(process.execPath, [RELAY, 'bind', slug], { env: { ...process.env, TMUX: '', TMUX_PANE: pane, CLAUDE_JOB_DIR: '' }, encoding: 'utf8' });
    if (r.status === 0) return { wt, pane, sess, ready: true };
  }
  return { wt, pane, sess, ready: false, screen: tail(pane) };
}
const tail = (pane, n = 14) => mux(['capture-pane', '-p', '-t', pane]).split('\n').filter((l) => l.trim()).slice(-n).join('\n');
const paneOf = (slug) => readJson(join(HOME, 'collab-panes.json'))[slug]?.pane;
function shut({ slug, anyway }) {
  if (!SLUG.test(slug)) throw new Error('bad request');
  const doc = join(sessionsDir(), `${slug}.md`);
  if (!existsSync(doc)) return { msg: 'was already cleared' };
  const wt = expand(header(readFileSync(doc, 'utf8'), 'Worktree'));
  const reap = (...more) => { try { return JSON.parse(run(process.execPath, [REAP, '--repo', wt, '--only', wt, '--idle-hours', '0', '--ignore-in-use', '--json', ...more])); } catch { return {}; } };
  const why = reap().reaped?.length ? null : reap().kept?.[0]?.why || "couldn't check its work";
  if (why && !anyway) return { kept: true, msg: `left open (${why})` };
  const pane = paneOf(slug);
  if (pane) { try { mux(['kill-pane', '-t', pane]); } catch {} }
  const reg = readJson(join(HOME, 'collab-panes.json')); delete reg[slug]; writeJson(join(HOME, 'collab-panes.json'), reg);
  if (why) return { msg: `closed; its work is kept (${why}) in ${wt}` };
  sleep(1500);
  return { msg: reap('--apply').reaped?.length ? 'finished, closed and cleared' : 'closed; its folder stays' };
}

// ── Commands ────────────────────────────────────────────────────────────────
function rootOf(slug) {
  const path = docPath(slug);
  const repo = path && expand(header(readFileSync(path, 'utf8'), 'Repo'));
  const dir = repo && existsSync(repo) ? repo : process.cwd();
  const common = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!common.ok) {
    die(`${dir} isn't a git project, and riders each need their own copy of one. Fix it yourself, no need to ask:
  1. In the folder of the thing being built (not a parent that holds several projects): git init -b main, add a .gitignore, commit. It stays on this Mac.
  2. Put that folder in the **Repo:** line of rapid/${slug}'s session doc.
  3. Run this again.`);
  }
  return dirname(common.out);
}
function away(slug) { return readJson(AWAY)[slug] || die(`no away rider called ${slug}.`); }
const sendBase = (root, a, slug) => gitTo(root, a.host, a.path, 'push', '-f', `refs/rapid/base/${slug}:refs/rapid/base/${slug}`);

function add(o) {
  if (!o.lead || !docPath(o.lead)) die('--lead needs the driver\'s session name.');
  if (o.agent && !AGENTS.includes(o.agent)) die('--agent is claude, codex or opencode.');
  const n = Number(o.count || 1);
  if (!(n >= 1 && n <= 7)) die('--count is 1 to 7.');
  try { checkModel(o.model, o.effort); } catch (e) { die(e.message); }
  const root = rootOf(o.lead);
  const host = o.on ? resolveHost(o.on) : null;
  // A model that is off or misspelled is caught here, before any window opens.
  const runs = o.agent || (AGENTS.includes(config().riderAgent) ? config().riderAgent : process.env.OPENCODE_SESSION_ID ? 'opencode' : '');
  if (!host && runs === 'opencode' && (o.model || o.effort)) { try { opencode('pick', null, o.model, o.effort); } catch (e) { die(e.message); } }
  const slugs = []; for (let i = 0; i < n; i++) slugs.push(freshSlug(root, slugs));
  if (!host) {
    for (const s of slugs) { const b = buildBase(root, o.lead, s); makeSession(root, s, b, o.lead); if (s === slugs[0]) console.log(sayBase(b)); }
    if (o.closed) return console.log(`Made ${slugs.map((s) => `rapid/${s}`).join(', ')}. Open with: rapid-collab ${o.lead} ${slugs.map((s) => (o.agent ? `${s}:${o.agent}` : s)).join(' ')}`);
    const env = { ...process.env, RAPID_RIDER_MODEL: o.model || '', RAPID_RIDER_EFFORT: o.effort || '' };
    const r = spawnSync(join(HERE, 'collab-start'), ['--add', '--lead', o.lead, ...slugs.map((s) => (o.agent ? `${s}:${o.agent}` : s))], { stdio: 'inherit', env });
    if (r.status !== 0) { console.log(`Made ${slugs.map((s) => `rapid/${s}`).join(', ')}, but no window opened (see above). Open them with: rapid-collab ${o.lead} ${slugs.join(' ')}`); process.exit(1); }
    joinWhenUp(o.lead, slugs);
    return;
  }
  const origin = git(root, ['remote', 'get-url', 'origin']).out;
  if (!origin) die('this project has no GitHub address, so the other Mac can\'t match it.');
  const p = there(host, 'away-prep', { origin }, 300_000);
  if (p.cloned) console.log(`Downloaded the project on ${host} first (${p.path}).`);
  const ip = tailnetIp();
  const agent = o.agent || (AGENTS.includes(config().riderAgent) ? config().riderAgent : 'claude');
  for (const slug of slugs) {
    const b = buildBase(root, o.lead, slug);
    const a = { host, path: p.path, root, lead: o.lead, agent };
    sendBase(root, a, slug);
    if (slug === slugs[0]) console.log(sayBase(b));
    const r = there(host, 'away-open', { slug, lead: o.lead, driverHost: ip ? `${userInfo().username}@${ip}` : '', path: p.path, agent, took: b.took, model: o.model, effort: o.effort }, 120_000);
    writeJson(AWAY, { ...readJson(AWAY), [slug]: a });
    noteRoster(o.lead, slug, host);
    console.log(r.ready
      ? `rapid/${slug} (${agent}) is open on ${host}, in the Rex session "${r.sess}". It messages you when it has joined; send its job with collab_send to ${slug}.`
      : `rapid/${slug} (${agent}) opened on ${host} (Rex session "${r.sess}") but isn't ready. Its screen:\n${r.screen}`);
  }
}
// Codex and OpenCode join by themselves; a Claude chat is told to.
function joinWhenUp(lead, slugs, words = 'joining — what should I take?', said = 'is joining. Send it its job with collab_send.') {
  for (const s of slugs) {
    const reg = () => readJson(join(HOME, 'collab-panes.json'))[s];
    for (let i = 0; i < 45 && !reg(); i++) sleep(1000);
    if (!reg()) { console.log(`rapid/${s} hasn't started yet. It may be asking something: look at its window.`); continue; }
    if (reg().bound) continue;
    const t = spawnSync(process.execPath, [RELAY, 'type', reg().pane, `/rapid collab ${lead} ${words}`], { encoding: 'utf8' });
    console.log(t.status === 0 ? `rapid/${s} ${said}` : `rapid/${s}: ${(t.stderr || t.stdout).trim()}`);
  }
}
// A rider whose chat closed with work left (it sat for an hour, or `close
// --anyway`): a new chat in its worktree, beside its driver. Its session doc
// holds its notes, so the new chat carries on where the old one stopped.
function reopen(slug) {
  const path = join(sessionsDir(), `${slug}.md`);
  if (!existsSync(path)) die(existsSync(join(sessionsDir(), 'archive', `${slug}.md`)) ? `rapid/${slug} finished and was cleared, so there is nothing to reopen. Add a new rider instead.` : `no session called ${slug}.`);
  const body = readFileSync(path, 'utf8');
  const lead = body.match(/^\*\*Driver:\*\*\s*rapid\/([\w-]+)(\s+via\s)?/m) || body.match(/driver: rapid\/([\w-]+) \(you are a rider/);
  if (!lead) die(`rapid/${slug} is not a rider (its doc names no driver).`);
  if (lead[2]) die(`rapid/${slug} runs on another Mac; reopen it there.`);
  const wt = expand(header(body, 'Worktree'));
  if (!wt || !existsSync(wt)) die(`rapid/${slug}'s worktree is gone (${wt}), so there is nothing to reopen.`);
  const here = myPane();
  if (!here || (paneOf(lead[1]) && paneOf(lead[1]) !== here)) die(`run this from rapid/${lead[1]}'s own chat (its driver): the rider opens beside it.`);
  const env = { ...process.env, RAPID_RIDER_MODEL: o.model || '', RAPID_RIDER_EFFORT: o.effort || '' };
  const r = spawnSync(join(HERE, 'collab-start'), ['--add', '--lead', lead[1], o.agent ? `${slug}:${o.agent}` : slug], { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(1);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^\*\*Closed:\*\*.*\n/m, ''));
  joinWhenUp(lead[1], [slug], 'back: reopened, reading my notes', 'is back and reading its notes. Send it what it was waiting for with collab_send.');
}
function noteRoster(lead, slug, host) {
  const path = docPath(lead);
  let s = readFileSync(path, 'utf8');
  if (!/^## Collab[ \t]*$/m.test(s)) s = s.replace(/\s*$/, '\n\n## Collab\n');
  writeFileSync(path, s.replace(/^(## Collab[ \t]*\n(?:\*\*Room\*\* ·.*\n)?)/m, `$1- [${new Date().toTimeString().slice(0, 5)}] rapid/${slug} rides along on ${host}\n`));
}
function base(slug) {
  const path = docPath(slug) || die(`no session ${slug} here.`);
  const body = readFileSync(path, 'utf8');
  const root = rootOf(slug);
  const d = (header(body, 'Driver') || '').match(/^rapid\/([a-z0-9-]+)(?: via (\S+@[\d.]+))?$/);
  const ref = `refs/rapid/base/${slug}`;
  let note;
  if (!d) { git(root, ['fetch', '-q', 'origin', 'main']); return console.log(trunk(root)); }
  if (!d[2]) note = sayBase(buildBase(root, d[1], slug));
  else {
    try { note = there(d[2], 'away-sync', { slug }).msg; } catch (e) { note = `⚠️ Couldn't reach the driver's Mac, so this is the code from last time. (${e.message})`; }
  }
  console.error(note);
  console.log(git(root, ['rev-parse', '-q', '--verify', ref]).ok ? ref : trunk(root));
}
function sync(slug) {
  const a = readJson(AWAY)[slug];
  if (!a) {
    const path = docPath(slug) || die(`no rider called ${slug}.`);
    const lead = (header(readFileSync(path, 'utf8'), 'Driver') || '').match(/^rapid\/([a-z0-9-]+)/)?.[1] || die(`rapid/${slug} has no driver on record.`);
    return sayBase(buildBase(rootOf(slug), lead, slug));
  }
  const b = buildBase(a.root, a.lead, slug);
  sendBase(a.root, a, slug);
  return sayBase(b);
}
function fetchRider(slug) {
  const a = away(slug);
  gitTo(a.root, a.host, a.path, 'fetch', `+refs/heads/rapid/${slug}*:refs/heads/rapid/${slug}*`);
  const own = git(a.root, ['for-each-ref', '--format=%(refname:short)', `refs/heads/rapid/${slug}*`]).out.split('\n').filter(Boolean)
    .map((b) => [b, git(a.root, ['log', '--format=%h %s', `origin/main..${b}`]).out.split('\n').filter((l) => l && !l.replace(/^\S+ /, '').startsWith(TITLE))]).filter(([, c]) => c.length);
  console.log(own.length ? `rapid/${slug}'s work is here now:\n${own.map(([b, c]) => `  ${b}\n${c.map((x) => `    ${x}`).join('\n')}`).join('\n')}` : `rapid/${slug} has committed nothing yet.`);
}

const [cmd, ...argv] = process.argv.slice(2);
const o = { _: [] };
for (let i = 0; i < argv.length; i++) { if (argv[i] === '--anyway') o.anyway = true; else if (argv[i] === '--no-open') o.closed = true; else if (/^--(lead|on|agent|count|model|effort)$/.test(argv[i])) o[argv[i].slice(2)] = argv[++i]; else o._.push(argv[i].replace(/^rapid\//, '')); }
// The rider's Mac closed it by itself (riders.mjs): off the driver's list here.
function dropAway({ slug }) {
  const all = readJson(AWAY);
  if (!SLUG.test(slug) || !all[slug]) return { msg: 'not on the list' };
  const { root, lead, host } = all[slug];
  git(root, ['update-ref', '-d', `refs/rapid/base/${slug}`]);
  delete all[slug]; writeJson(AWAY, all);
  const doc = join(sessionsDir(), `${lead}.md`);
  if (existsSync(doc)) writeFileSync(doc, readFileSync(doc, 'utf8').replace(/^(## Collab[ \t]*\n(?:\*\*Room\*\* ·.*\n)?)/m, `$1- [${new Date().toTimeString().slice(0, 5)}] rapid/${slug} on ${host} finished and was closed\n`));
  return { msg: 'removed' };
}
function gone(slug) {
  const path = docPath(slug) || die(`no session ${slug} here.`);
  const via = readFileSync(path, 'utf8').match(/^\*\*Driver:\*\*\s*rapid\/[\w-]+\s+via\s+(\S+@[\d.]+)/m)?.[1];
  if (via) console.log(there(via, 'away-gone', { slug }).msg);
}
const remote = { 'away-gone': dropAway, 'away-prep': prep, 'away-open': open, 'away-shut': shut, 'away-peek': ({ slug }) => ({ screen: paneOf(slug) ? tail(paneOf(slug), 30) : 'its window is closed' }), 'away-sync': ({ slug }) => ({ msg: SLUG.test(slug) && readJson(AWAY)[slug] ? sync(slug) : (() => { throw new Error(`no away rider ${slug}`); })() }) };
if (remote[cmd]) {
  let out; try { out = remote[cmd](JSON.parse(Buffer.from(argv[0] || '', 'base64').toString())); } catch (e) { out = { error: e.message }; }
  console.log(JSON.stringify(out));
} else {
  const one = o._[0];
  try {
    if (cmd === 'add') add(o);
    else if (cmd === 'list') { const all = Object.entries(readJson(AWAY)); console.log(all.map(([s, a]) => `rapid/${s}: ${a.agent} on ${a.host} (driver rapid/${a.lead})`).join('\n') || 'No riders on other Macs.'); }
    else if (!one || !SLUG.test(one)) { console.error('usage: crew.mjs add --lead <slug> [--count N] [--agent <a>] [--model <m>] [--effort <e>] [--on <machine>] | base|sync|fetch|peek|close|reopen <rider> | list'); process.exit(2); }
    else if (cmd === 'base') base(one);
    else if (cmd === 'gone') gone(one);
    else if (cmd === 'reopen') reopen(one);
    else if (cmd === 'sync') console.log(sync(one));
    else if (cmd === 'fetch') fetchRider(one);
    else if (cmd === 'peek') console.log(there(away(one).host, 'away-peek', { slug: one }).screen);
    else if (cmd === 'close') {
      const a = away(one);
      // That Mac can't reach GitHub over ssh: hand it our view of main, so it
      // can tell what has shipped.
      git(a.root, ['fetch', '-q', 'origin', 'main']);
      gitTo(a.root, a.host, a.path, 'push', '-f', 'refs/remotes/origin/main:refs/remotes/origin/main');
      const r = there(a.host, 'away-shut', { slug: one, anyway: !!o.anyway });
      if (!r.kept) { const all = readJson(AWAY); git(all[one].root, ['update-ref', '-d', `refs/rapid/base/${one}`]); delete all[one]; writeJson(AWAY, all); }
      console.log(`rapid/${one}: ${r.msg}`); if (r.kept) process.exitCode = 1;
    } else die(`unknown command ${cmd}`);
  } catch (e) { die(e.message); }
}
