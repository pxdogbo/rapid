#!/usr/bin/env node
// rapid · guard-git-add — PreToolUse(Bash) hook with two checks inside a rapid
// worktree: it blocks `git add -A` / `git add --all` / `git add .`, and it
// blocks a note's `git commit` until the note has a `reach:` line.
//
// ── git add ──
// WHY: a rapid worktree usually has node_modules SYMLINKED from the main
// checkout. Many repos ignore `node_modules/` with a trailing slash, which
// ignores directories but NOT a symlink of that name — so a blanket
// `git add -A` stages (and then commits) the symlink. The skill's rule is
// "never `git add -A` in such a worktree; stage explicit paths." This makes it
// deterministic instead of a rule the agent has to remember.
//
// ── git commit ──
// WHY: an agent was asked for a setting, found in the docs that seven more
// features accept it, added it to one, and never told the user about the rest (SKILL.md
// → "Reach"). The information was there; nothing made the agent say it. One
// line in the note does, at the last moment it is still cheap to act on. The
// check lives in this file, not a new one, so every install that already runs
// this hook gets it without a settings change.
//
// SCOPE: only blocks the blanket add forms and a commit whose note has no
// `reach:` line, and only when cwd is inside a registered rapid worktree. A
// commit that belongs to no note (a batch branch, no matching branch line)
// passes. Fails OPEN on any error — a guard must never brick the shell.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPayload, toolCommand, toolCwd, resolveCwd, sessionForCwd, sessionsDir, git, block } from './_shared.mjs';

function isBlanketGitAdd(cmd) {
  // Split on shell separators so `foo && git add -A` is caught too.
  for (const seg of cmd.split(/(?:&&|\|\||;|\|)/)) {
    const m = seg.match(/\bgit\s+add\b([^\n]*)/);
    if (!m) continue;
    const args = m[1].trim().split(/\s+/).filter(Boolean);
    for (const a of args) {
      if (a === '-A' || a === '--all' || a === '-a') return true;
      if (a === '.' || a === './') return true;             // `git add .`
      if (/^-[A-Za-z]*A[A-Za-z]*$/.test(a)) return true;     // bundled flags incl. A, e.g. -Av
    }
  }
  return false;
}

// `git commit`, also as `git -C <dir> commit` or `git -c k=v commit`.
const COMMIT = /\bgit\s+(?:-[cC]\s+\S+\s+)*commit(?![\w-])/;

// The note being committed: the unshipped one whose `branch:` line names the
// current branch (or the branch this same command creates). Returns its number
// and text when it has no `reach:` line.
function noteWithoutReach(slug, wt, cmd) {
  const made = cmd.match(/\bgit\s+(?:-C\s+\S+\s+)?(?:checkout\s+(?:-q\s+)?-[bB]|switch\s+(?:-q\s+)?-[cC])\s+(\S+)/);
  const branch = made ? made[1].replace(/["']/g, '') : git(wt, ['symbolic-ref', '--short', 'HEAD']);
  const body = readFileSync(join(sessionsDir(), `${slug}.md`), 'utf8');
  const notes = (body.split(/^## Notes\s*$/m)[1] || '').split(/^## /m)[0].split(/^(?=- \[.\])/m).filter((n) => /^- \[.\]/.test(n));
  const i = notes.findIndex((n) => /^- \[[ ~c!]\]/.test(n) && (n.match(/branch:\s*`?([\w./-]+)/) || [])[1] === branch);
  if (i < 0 || /^\s+(?:[-*]\s+)?\**reach:\**\s*\S/im.test(notes[i])) return null;
  return { num: i + 1, text: notes[i].split('\n')[0].replace(/^- \[.\]\s*(\[[^\]]*\]\s*)?/, '').slice(0, 80) };
}

function checkReach(payload, cmd) {
  if (!COMMIT.test(cmd) || /\breach:/i.test(cmd)) return; // no commit, or this command writes the line
  const dir = (cmd.match(/\bgit\s+-C\s+(\S+)/) || [])[1];
  const sess = sessionForCwd(dir ? dir.replace(/["']/g, '') : resolveCwd(cmd, toolCwd(payload)));
  if (!sess) return;
  const note = noteWithoutReach(sess.slug, sess.wt, cmd);
  if (!note) return;
  block(
    `rapid guard: note ${note.num} (${note.text}) has no reach line yet, so this commit waits.\n` +
    `Where else does the same change exist or belong: in this app, and in the docs of any\n` +
    `service it uses? One or two searches. Clearly the same there: do it now, in this note.\n` +
    `Taste, cost, or a much bigger job: leave it and ask the user, naming the places.\n` +
    `Then add one line under the note in ${join(sessionsDir(), sess.slug + '.md')} and commit again:\n` +
    `  - reach: did <places>; asking about <places>; not <places> (<why>)\n` +
    `  - reach: only here (<what you searched>)\n` +
    `Tell the user about every place you found and didn't do. See SKILL.md, "Reach".`
  );
}

async function main() {
  const payload = await readPayload();
  const cmd = toolCommand(payload);
  try { checkReach(payload, cmd); } catch { /* fail open */ }
  if (!/\bgit\s+add\b/.test(cmd)) return;      // not a git add — allow
  if (!isBlanketGitAdd(cmd)) return;           // explicit paths — allow
  const sess = sessionForCwd(resolveCwd(cmd, toolCwd(payload)));
  if (!sess) return;                            // not a rapid worktree — allow
  block(
    `rapid guard: refusing "git add -A/./--all" inside rapid worktree ${sess.slug}.\n` +
    `node_modules is symlinked here; a blanket add commits the symlink (repos ignore\n` +
    `node_modules/ as a dir, not as a symlink). Stage explicit paths instead, e.g.\n` +
    `  git add <file> <file2>    (or a specific dir like src/).`
  );
}

main().catch(() => process.exit(0)); // fail OPEN: never block on a hook bug
