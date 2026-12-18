# `wash`, `scrap`, `burn` — cleaning up

Read this file when the user texts one of the bare words `wash` /
`clean`, `scrap`, or `burn` (or the old `tidy`/`reap`). The cleanup ladder:

| Verb | Scope | What survives |
|---|---|---|
| `wash` | this session's notes, **plus** the repo's finished sessions and build leftovers | this session's slug, doc, worktree, branch and push history; every live, unshipped, parked or blocked session |
| `scrap` | this whole session | pushed PRs + remote branches |
| `burn` | every rapid artifact in the repo, **plus** every build leftover and leftover agent worktree | merged work on GitHub |

**Shipped sessions also clear themselves.** A hook runs the reap script in
the background after every merge and every new worktree (SKILL.md "The reap
sweep"), so most of this happens with no command at all. The verbs below
are for cleaning up right now.

**Read `**Shipped:**` first; don't ask GitHub.** Every session doc carries
a `**Shipped:**` header that a script keeps current after every PR, merge,
push and background sweep (`node <skill-dir>/references/hooks/reap.mjs
--stamp`, SKILL.md "Ship state"). `yes` means everything committed is on
`main`; `no — …` names exactly what isn't (uncommitted files, a branch, a
note's commit); `unknown — …` says why it couldn't tell. To answer "did this
session ship?" read that line. If it's missing or older than the last thing
that happened in the session, run `reap.mjs --stamp` for the repo and read it
again; open PRs one by one only when the line says `unknown`. The removal
rules below still decide what gets deleted: the header tells you, the script
still checks.

**The user cleans up with `wash` and `burn`. They do not use `tidy`.** So
those two verbs carry all the cleanup: `wash` is the everyday one (safe, no
prompt unless something is at risk) and `burn` is the full reset. `tidy` /
`reap` still work as an alias for the cleanup half of `wash`, but never
suggest them in a reply, a menu or a hint: say `wash`.

---

## The disk sweep (runs inside `wash` and `burn`)

Rapid sessions fill a disk fast, and nothing clears it unless a cleanup
verb does. Measured on the owner's Mac in December 2026: free space went
from about 60 GB to 7 GB in two weeks, with no single large file to blame.

| What piled up | Size | Why nothing cleared it |
|---|---|---|
| A full dependency install in each worktree | 1 to 3 GB each, about 20 GB in all | Sessions installed dependencies instead of linking the main checkout's |
| An iOS simulator build written to a temp folder | 11 GB | It sat outside every repo, so no cleanup looked there |
| 36 leftover agent worktrees inside the main checkout, plus 3 under `~/.codex/worktrees/` | 3 GB each place | No session doc points at them, so the reap never saw them |
| Web build output (`.next`) left in finished worktrees | up to 1 GB each | The worktree stayed, so its build output stayed |

The sweep removes only what can be rebuilt. **Steps 2, 3, 4 and 6 are done
by the reap script** (`node ~/.claude/skills/rapid/references/hooks/reap.mjs
--apply --idle-hours 1`, which also reports the GB it freed), so run the
script and then do step 5 by hand. The steps are listed in full so you know
what it did, for the current repo only:

1. **Measure first.** `df -k "$HOME" | tail -1 | awk '{print $4}'` (free KB).
   Keep the number for the report.
2. **Find the worktrees in use.** One `lsof` call, as in SKILL.md "Never
   delete a worktree someone is in". For this sweep, this chat's own
   worktree counts as in use only when some *other* process sits in it (a
   dev server, another pane).
3. **Strip build leftovers from every worktree of this repo that is not in
   use**: worktrees under `~/worktrees/<repo-name>/`, `<repo>/.claude/worktrees/`
   and `~/.codex/worktrees/*/<repo-name>`. In each, delete these folders
   when they exist: `node_modules` (a real folder; leave a symlink alone),
   `.next`, `.turbo`, `.expo`, `Pods`, `DerivedData`, and `dist` / `build` /
   `target` / `.venv`. **Delete a folder only when git ignores it**
   (`git -C <worktree> check-ignore -q <folder>` succeeds). A tracked or
   untracked-but-not-ignored folder is the user's work: leave it.
   Never do this in the main checkout: its `node_modules` is the one every
   worktree links to.
4. **Remove leftover agent worktrees**: `<repo>/.claude/worktrees/agent-*`
   and this repo's worktrees under `~/.codex/worktrees/`. For each one that
   is clean (`git status --porcelain` empty) and not in use, run `git
   worktree remove <path>` with **no `--force`**. Its branch stays, so no
   commit is lost. Dirty or in use → keep it and list it in the report.
5. **Delete build folders a session wrote outside the repo.** Every
   `build dir:` line recorded in this repo's session docs (SKILL.md "Keep
   the disk light") names one. Delete it when no build is running
   (`pgrep -f "xcodebuild|swift-build|gradle"` prints nothing), then remove
   the line.
6. **`git worktree prune`**, then measure again and report the difference
   in whole GB.

The sweep never touches: a worktree in use, a file git tracks, uncommitted
work, the main checkout, another repo's worktrees, or the machine's shared
package caches. If free space is still under 20 GB afterwards, add one line
naming the largest thing left (`du -xsh` on the repo's worktree folders),
so the user knows what a `burn` would add.

---

## Bare `wash` / `clean`

The two words are aliases for the same action. When the user texts just
one of them (no slash, no other content), they want two things:

1. **This session's queue emptied in place**, so the slug, worktree, branch
   and `## Pushes` history all survive for reuse on the next batch of
   notes. The normal flow is "we shipped + merged the last PR, now drop the
   notes queue so we can keep going on the same session."
2. **The repo cleaned up behind it**: finished sessions reaped and build
   leftovers deleted, so disk space comes back without a second command.

**No session in this chat** → skip part 1 and run part 2 alone (steps 5 to 7
below), as long as the cwd is in a git repo. Outside a repo, with no
session, the word is a normal message. Never start a session for a `wash`.

> ⚠️ **This session is emptied in place, not deleted.** `wash` does NOT
> remove this chat's session doc, worktree or branch. It clears the
> `## Notes` block and leaves the rest intact. What it deletes elsewhere is
> only finished, shipped sessions and folders that can be rebuilt. Use
> `burn` to remove everything.

Behavior:

1. **Read this chat's session doc one last time** so you have its slug,
   worktree path, and `## Notes` contents.
2. **Confirmation pass — look for anything risky before emptying:**
   - **Uncommitted changes** in the worktree (`git -C <worktree>
     status --porcelain` returns output).
   - **In-progress `[~]` notes** — work mid-flight.
   - **Committed-unshipped `[c]` notes** — local commits not yet pushed.
   - **Parked `[p]` notes** — explicitly set aside by the user.
   - **Blocked `[!]` notes** — waiting on something.

   If ANY of these exist, **stop and confirm** in one short message
   listing what's at risk. Example:

   ```
   Before I wash rapid/<slug>:
     - 2 parked notes (#3 logo padding, #7 confirm-modal copy)
     - 1 committed-unshipped (note #5 — local commit on fix/login-glow)
     - uncommitted: src/components/Sidebar.tsx
   Confirm "wash force" to clear anyway, or tell me what to keep.
   ```

   Wait for the user's response. Do NOT proceed silently.

   - If the user replies `wash force` (or `clean force` / a clear "yes
     wipe it" variant): proceed to step 3.
   - If the user replies anything else (e.g. "push first" or "keep the
     parked ones"): handle that request first and re-prompt before
     emptying.

   If none of those conditions trigger (all notes are `[x]` shipped or
   `[-]` dropped, working tree clean), skip straight to step 3 — the
   user picked the verb and there's nothing at risk.
3. **Empty the `## Notes` block** in the session doc. Replace every line
   between `## Notes` and the next heading (or EOF) with a single empty
   line, so the structure looks like:

   ```
   ## Notes

   ## Pushes
   - batch 1 — …
   ```

   Preserve every other section verbatim — the metadata header
   (`**Started:**`, `**Surface:**`, `**Repo:**`, `**Worktree:**`,
   `**Branch:**`) and the entire `## Pushes` history block stay
   untouched. `link` should still resolve past PRs after a wash.
4. **Leave this session's slug, worktree and branch alone.** The same
   worktree is ready for the next note.
5. **Reap the repo's finished sessions and build leftovers.** Run the reap
   script (SKILL.md "The reap sweep") from inside the repo:
   `node ~/.claude/skills/rapid/references/hooks/reap.mjs --apply --idle-hours 1`.
   It removes every worktree whose work is all on `main`, archives its doc,
   strips build leftovers from idle worktrees it keeps, and skips anything
   uncommitted, unshipped, parked, blocked, in use or used in the last hour.
   No prompt: it removes only shipped work.
6. **Finish the disk sweep** (above): step 5 there, the recorded
   `build dir:` folders. Then freshen local `main` and run the version
   check, as "The reap sweep" says.
7. **Reply in one or two lines**, with the space freed:
   `Washed rapid/<slug> — notes cleared, worktree still at <path>. Cleared 3
   finished sessions (sonic-jet, nimble-sub, brisk-tram) and build
   leftovers: 14 GB freed, 46 GB free. Drop new notes anytime.`
   Nothing to clear → `…notes cleared. Nothing else to clean.` Anything kept
   because it was in use or had uncommitted work gets one line naming it.
   Then stop: no recap, no work.
8. **Do nothing else.** Do not start a new session, do not push, do not
   pre-empt the next note. The user will drive.

What happens next:

- **Next message is a drive-by note**: this chat still has the same
  session bound, so append it as note 1 of the new batch and proceed
  normally. The doc is empty but the slug is still ours.
- **Next message is `/rapid <text>`**: the start flow fires. Since
  `sessions/` now contains an empty doc (this chat's just-washed one),
  the empty-session reuse scan will see it as reusable and rebind it.
  Net effect: same session, new first note. Do not create another doc.
- **No follow-up arrives**: the washed doc sits in `sessions/` as a
  reusable shell. Future `/rapid` invocations (this chat or another)
  may adopt it via empty-session reuse.

Edge cases:
- **No session in this chat when the word arrives**: in a git repo, run
  steps 5 to 7 only and reply `Washed <repo>: …` with what was cleared.
  Outside a repo, it is a normal message.
- **The risk check in step 2 stops the wash**: steps 5 and 6 still run.
  They never touch this session, so there is nothing to confirm for them.
  Say what was cleared in the same message that asks for the confirmation.
- **Worktree path no longer exists** (user deleted it manually): empty
  the notes block anyway and update `**Worktree:**` to `n/a` so the
  doc reflects reality. Mention it in the reply.
- **`## Notes` heading missing entirely** (malformed doc): re-emit the
  template skeleton (notes + pushes blocks) and proceed.
- **Confirmation refused**: do nothing destructive. The session
  continues unchanged.

---

## Bare `scrap`

When the user texts just the word `scrap` (no slash, no other content)
while **this chat has a session**, they want this **one session**
deleted — doc, worktree, and local branch — gone. Unlike `wash` (which
empties in place to keep the slug usable) and unlike `burn` (which nukes
every rapid session in the repo), `scrap` is a single-session delete.
The normal flow is "this whole session was a wash, throw it out and
I'll start fresh from `/rapid` next time." If this chat has no session,
treat as a normal message.

> ⚠️ **Destructive for local-only work.** Worktree + local branch
> deletion happens via `-D` / `--force` — anything not pushed is gone.
> Pushed PRs and remote branches are left alone (use `burn` if you
> want those gone too).

Behavior:

1. **Read this chat's session doc** to capture its slug, worktree
   path, and the branches it tracks (the session branch
   `rapid/<slug>` plus every `branch: <name>` recorded under notes).
2. **Risk pass — same checks as `wash`, plus the worktree** (first
   `git -C <worktree> fetch --prune origin main` so `origin/main` is current):
   - **Uncommitted changes** in the worktree (`git -C <worktree>
     status --porcelain`).
   - **Unshipped commits** on session-owned branches, judged against the fresh
     `origin/main`. A branch is **shipped** if ANY of: (1) its tip is an
     ancestor of `origin/main` (`git merge-base --is-ancestor <branch>
     origin/main`); (2) `gh pr list --head <branch> --state all` shows
     MERGED/CLOSED (covers squash/rebase merges, which read as *ahead* of main);
     (3) `git cherry origin/main <branch>` shows no `+` commits. It is
     **unshipped** only if none hold AND it has commits beyond fresh
     `origin/main` (or no remote ref at all). Ahead-of-main alone is not
     unshipped; ancestry only ever *clears* a branch, never condemns it.
   - **In-progress `[~]`, committed-unshipped `[c]`, parked `[p]`,
     blocked `[!]`** notes.

   If anything is at risk, **stop and confirm**:

   ```
   Before I scrap rapid/<slug>:
     - 1 parked note (#3 logo padding)
     - 2 committed-unshipped (fix/login-glow, feat/avatar-size — local only)
     - uncommitted: src/Sidebar.tsx
   Confirm "scrap force" to delete anyway, or push first.
   ```

   Wait. Proceed only on `scrap force` / clear "yes wipe it." Otherwise
   treat as cancelled.

   If nothing is at risk (everything pushed, no in-flight work), skip
   confirmation — the user picked the verb.
3. **Remove the worktree** (skip if doc-only): `git -C <repo-root>
   worktree remove <worktree-path>` — add `--force` if confirmation
   was needed for a dirty tree. If the chat's cwd is the worktree,
   `cd <repo-root>` first. If any OTHER process still sits in it (the
   `lsof` check in SKILL.md "Never delete a worktree someone is in"),
   keep the worktree and say `kept worktree — open in another terminal`.
4. **Delete the session branch and any note branches** that have no
   remote ref (or whose PRs are merged/closed) with `git -C
   <repo-root> branch -D <branch>`. **Leave branches whose PRs are
   open** alone — `scrap` does not touch remote state. List those in
   the reply so the user knows they're still around.
5. **Delete the doc**: `rm "~/.rapid/sessions/<slug>.md"`.
   Do NOT move to archive — scrap is delete, not done.
6. **Clear this chat's slug binding** in conversation context.
7. **Reply in one line**, mentioning anything left behind:
   - Clean case: `Scrapped rapid/<slug> (worktree + branch + doc). Standing by.`
   - With surviving open-PR branches: `Scrapped rapid/<slug> (worktree + doc deleted). Left these branches with open PRs alone: <list>. Standing by.`
8. **Stop.** No new session, no recap, no work. The user explicitly
   chose `scrap`.

What happens next:

- **Next message is `/rapid <text>`**: the start flow fires — the
  empty-session scan won't find the scrapped doc (it's gone), so a
  fresh session is created.
- **Next message is a drive-by note**: this chat has no session
  anymore — do NOT silently start one. Treat the message as a
  normal request.

Edge cases:
- **No session in this chat when `scrap` arrives**: treat as a
  normal message — do nothing.
- **Worktree already deleted manually**: skip step 3.
- **Branch deletion fails** (currently checked out in main checkout):
  `cd <repo-root>`, `git checkout main`, retry. Don't guess further.

---

## Bare `tidy` / `reap`

**An old alias. The user does not use it; never suggest it.** It is the
cleanup half of `wash` (steps 5 to 7 there) with this chat's notes left
alone, and the same thing the menu's **Cleanup** option runs.

When the user texts just `tidy` (or `reap`) — no slash, no other content —
**run the reap sweep on demand, right now, for the CURRENT repo**, then the
disk sweep (above), and report what both did. The reap is the safe
garbage-collection defined in SKILL.md (**The reap sweep**): the same script
that also runs by itself in the background after merges. It needs no session in
this chat.

It removes ONLY sessions that are **finished** (shipped/safe by PR state)
and never touches live, unshipped, parked, blocked, or `**Handoff:**
pending` sessions, the main checkout, other repos, or `config.json`. To wipe
*everything* for the repo regardless of state, that's `burn`.

Behavior:

1. **Resolve the current repo** (`git rev-parse --show-toplevel`). Not in a
   repo → reply `tidy needs a git repo — cd into one first.` and stop.
2. **Run the reap script** (SKILL.md "The reap sweep"):
   `node ~/.claude/skills/rapid/references/hooks/reap.mjs --apply --idle-hours 1`.
   It fetches first, decides what has shipped, and removes only that. Then
   finish the disk sweep (the recorded `build dir:` folders), fast-forward a
   clean local `main`, and let the once-daily version check ride along
   (see `references/setup.md`).
3. **Reply with a one-line summary**:
   - Cleared something: `Cleaned <repo>: cleared 3 finished sessions
     (sonic-jet, nimble-sub, brisk-tram) and build leftovers: 14 GB freed,
     46 GB free; fast-forwarded main.`
   - Nothing to do: `Nothing to clean — every session for <repo> is live or
     unshipped.`
4. **No confirmation, no force.** Unlike `burn`, `tidy` removes only finished,
   shipped work, so it runs without a prompt. The at-risk skip rules keep
   anything borderline; nothing live, parked, or unshipped is ever touched.

---

## Bare `burn`

When the user texts just the word `burn` (no slash, no other content),
**nuke every rapid artifact tied to the CURRENT repo** — session docs
(active + archived), worktrees, local `rapid/*` branches, and any
pushed remote branches whose PRs are merged or closed — **and everything
the disk sweep covers**: leftover agent worktrees, build leftovers in any
worktree that survives, and build folders sessions wrote outside the repo.
This is a cross-session reset **of the current project only**. It does NOT
require an active session in this chat.

> 🛑 **`burn` is STRICTLY scoped to the current repo — never other
> projects.** Resolve the repo root from cwd first, then touch ONLY
> artifacts that belong to it: session docs whose `**Repo:**` header
> equals that root, worktrees under `~/worktrees/<this-repo-name>/`, and
> `rapid/*` branches in this repo's clone. Sessions for other repos
> (different `**Repo:**` header) and their worktrees/branches are
> off-limits — even though they live in the same `~/.rapid/`
> and `~/worktrees/` trees. When in doubt, exclude.

> ⚠️ **Destructive and irreversible for local-only work.** Pushed +
> merged work is safe on GitHub. Pushed-but-open PRs prompt for
> confirmation. Local-only branches and uncommitted work are gone.

Behavior:

1. **Resolve the current repo** from cwd (`git rev-parse --show-toplevel`).
   If cwd is not in a git repo, reply `burn requires a git repo — cd
   into one first.` and stop. Then **`git -C <repo-root> fetch --prune origin
   main` FIRST** — every shipped/ahead/remote-ref test below is judged against
   `origin/main`, and a stale local copy makes already-merged, live worktrees
   look unshipped (the #1 false-flag). Always fetch + `--prune` before
   inventorying.
2. **Inventory everything that would be deleted**, scoped to this repo:
   - **Session docs** in `~/.rapid/sessions/` and
     `~/.rapid/sessions/archive/` whose `**Repo:**` header
     matches the resolved repo root.
   - **Worktrees** under `~/worktrees/<repo-name>/` — but ONLY those
     checked out to a `rapid/*` branch or recorded as a session worktree
     in an in-scope doc. **Do NOT remove worktrees parked there on a
     non-rapid branch** (e.g. a `feat/*` / `fix/*` feature branch someone
     is using); leave those and their branches alone. **Orphaned rapid
     worktrees** (a `rapid/*` worktree with no session doc — its doc was
     already reaped) are in scope: apply the same shipped test below, and if
     it's shipped, reap it too.
   - **Local branches** matching `rapid/*` plus every `branch: <name>`
     recorded under `## Notes` in the in-scope session docs.
   - **Remote branches** matching the same set that have an upstream.
   - **Disk-sweep targets** (see "The disk sweep" above): leftover agent
     worktrees in `<repo>/.claude/worktrees/` and under
     `~/.codex/worktrees/`, build leftovers in any worktree that will
     survive the burn, and recorded `build dir:` folders. Measure each
     group with `du -xsk` so the confirm message can show its size.
3. **Risk pass — collect anything at risk before deleting**, judged against the
   FRESH `origin/main` from step 1:
   - **Uncommitted changes** in any in-scope worktree.
   - **Unshipped commits** on in-scope branches. A branch is **shipped** (safe)
     if ANY of: (1) its tip is an ancestor of `origin/main`
     (`git merge-base --is-ancestor <branch> origin/main`); (2) a recorded
     branch is MERGED/CLOSED in the batched `gh pr list --state all` map
     (covers squash/rebase merges, which read as *ahead* of main); (3)
     `git cherry origin/main <branch>` shows no `+` commits (all present by
     patch-id). Flag a branch as unshipped ONLY if none hold AND it still has
     commits beyond fresh `origin/main`. **Being ahead of `origin/main` is not
     itself unshipped** (squash merges look ahead); ancestry only ever *clears*
     a branch, never condemns it (a squash merge isn't an ancestor yet is
     shipped). When deleting remote branches, exclude any keep-list by EXACT
     fully-qualified ref name, never a bare suffix.
   - **Parked notes** (`[p]`) in any active or archived in-scope doc.
   - **Open PRs** on in-scope remote branches (via `gh pr list --head
     <branch> --state open --json number,title,url`).
   - **In-use worktrees — never deleted, not even on `burn force`.** The
     worktree this chat's cwd is in, and any worktree a running process sits
     in (`lsof -a -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | sort -u`; in use
     if a path equals it or starts with `<path>/`). Drop each from the delete
     list along with its branch and session doc, and show it under
     `Keeping (in use):` in the confirm message. See SKILL.md "Never delete a
     worktree someone is in".
   - **Orphaned worktree that no signal can clear** — a `rapid/*` worktree with
     no doc, no merged/closed PR, not an ancestor of fresh main, and commits not
     in main by patch-id: its work may have merged under a reworked / renamed
     branch that nothing can trace. **Keep it and flag it** — never auto-delete
     on a guess; let the user confirm.
4. **Confirm before doing anything destructive.** Reply with the
   inventory + risk summary:

   ```
   burn — <repo>

   Would delete:
     - <N> session docs (<M> active, <K> archived)
     - <N> worktrees under ~/worktrees/<repo>/
     - <N> local branches (rapid/<slug>, fix/foo, …)
     - <N> remote branches with merged/closed PRs
     - <N> leftover agent worktrees (<size>; their branches stay)
     - build leftovers in <N> kept worktrees (<size>)
     - about <N> GB freed in all

   Keeping (in use — never deleted):
     - <slug> (your current worktree / open in another terminal)

   ⚠️ At risk:
     - <N> parked notes across <M> docs
     - <N> uncommitted file(s) in worktree <slug>
     - <N> open PRs (would be closed when their branch is deleted):
       - <branch> → PR #N "<title>"

   Confirm "burn force" to proceed, or tell me what to keep.
   ```

   Wait for the user. Do NOT proceed silently. If nothing is at risk
   (no parked, no uncommitted, no unpushed, no open PRs), still summarize
   what would be deleted and require a `burn confirm` / `burn force`
   / clear "yes" — `burn` is too big to run silently.
5. **On confirmation, delete in this order:**
   a. **Remote branches** with merged/closed PRs: `git push origin
      --delete <branch>` one at a time.
   b. **Remote branches** with open PRs (only if user opted in):
      `git push origin --delete <branch>` — closes the PR.
   c. **Worktrees**: re-run the in-use check right before deleting (a pane
      may have opened since the inventory), then `git worktree remove
      --force <path>` for each in-scope worktree that is NOT in use. Never
      `rm -rf ~/worktrees/<repo>/` — only `rmdir` it if it is now empty.
   d. **Local branches**: `git branch -D <branch>` for each in scope.
      If the current HEAD of the main checkout is on one of them,
      `git checkout main` first.
   e. **Session docs**: `rm` each in-scope `.md` in `sessions/` and
      `sessions/archive/`.
   f. **The disk sweep** (above), all six steps. It runs last so it also
      strips the worktrees the burn had to keep.
6. **Reply with a compact post-mortem**:

   ```
   burn — <repo> done

   Deleted: <N> docs, <N> worktrees, <N> local branches, <N> remote branches,
            <N> leftover agent worktrees
   Freed:   <N> GB (<N> GB free now)
   Skipped: <list, if user opted out of any group>
   ```

7. **Do not touch**:
   - `origin/main` or the repo's default branch
   - Session docs from **other repos** (filter by `**Repo:**` header)
   - Branches not traceable to a rapid session
   - The user's main checkout — `burn` never operates on the primary
     working tree
   - Any in-use worktree — the one this chat is in, or one any open
     terminal / pane / process is in
   - `~/.rapid/config.json` — setup survives a burn

Rules:
- **Confirmation is mandatory.** Never auto-burn, even on an empty repo.
  The word is too final.
- **Merged PRs are safe to lose.** GitHub keeps the PR record.
- **Open PRs need explicit opt-in.** Deleting their branch closes them,
  which is irreversible from the skill's side.
- **`burn` does not push.** If the user wants in-flight work shipped
  first, they should `push` before burning.
