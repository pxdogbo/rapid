# rapid — a realtime note queue for AI coding agents

You're using your product live. You spot things — a misaligned button, a dead
link, copy that reads weird. You can't wait for the agent to finish its current
task, and you can't keep opening new chats. `/rapid` turns the agent into a
ticket queue: drop observations as they come, and it captures, prioritizes,
implements, and ships them — one batched PR, opened and **merged for you** —
without ever losing its place and without you typing a ship word.

```
you:    /rapid the avatar in the sidebar feels too small
agent:  Started rapid/turbo-kart at ~/worktrees/Maistro/turbo-kart.
        Picking up note 1: avatar size — looking now.

you:    also the title bar text wraps weird at 1280px
agent:  Noted (queued as note 2). Finishing avatar size first.

you:    review
agent:  rapid/turbo-kart — review
        done, unshipped: #1 avatar sizing
        in progress:     #2 title bar wrap

agent:  Note 2 done — title bar wraps clean at 1280px.
        🚀 notes 1 (avatar size) and 2 (title bar wrap) land in 2 min — say `hold` to stop

        (two minutes later, nothing typed)

agent:  ✅ merged to main — PR #123 https://github.com/you/repo/pull/123
        2 of 2 notes done: 1 (avatar size), 2 (title bar wrap)
        ✅ queue clear — all shipped
```

## Invite a friend’s coding agent

Say **Rapid invite** in chat (or run `rapid invite help` to see the steps) and share the single-use link privately.
Your friend pastes it into their agent with Rapid installed. Compare the code
and approve in chat or press **i** in Dash. Each person keeps their own
terminal. In a verified Rex or tmux chat, a persistent strip shows who is
connected while messages arrive inline. Say **Rapid disconnect** or focus
the strip and press **X**, then **Y**. No Tailscale account needed. [How to pair and disconnect](references/invite.md).

## See every project in your terminal

With the [Rex shortcut](references/board/README.md#rex-shortcut) installed, press **Control + Option + ←** to toggle Dash.

Say **“Rapid dash”** in chat, even before you start a session. In Rex,
the dashboard opens beside your chat in the same tab. Outside Rex it opens
in a terminal window. You can also run **`rapid dash`** from any folder.

Dash switches to a bottom tab bar in phone-sized terminals. Tap a tab or
a session in terminals that forward mouse events, or use the displayed
keys. **← Menu** opens project navigation and the other views.

The Dash sidebar shows **Open** sessions and live linked Git worktrees
(**Trees**) per project across all machines. **Pkgs** shows the age of
the latest committed package record. Highlight a project in the sidebar
for the exact local date and time. These totals stay the same
when you change tabs or filters. Press **r** to refresh.

In a project, press **b** to switch between the list and Kanban. Use
**← →** for columns, **↑ ↓** for cards, **Enter** for the session and
**0** for the menu. Cards follow the session notes automatically.

Press **v** in Dash to switch between the list and the racetrack. Working
sessions with a recorded worktree drive laps. **!** marks a blocker in
the pits and **◆** marks unread mail. Select a car with **↑ ↓**, press
**Enter** to read the session, or **b** to pause motion.

Press **t** to preview ten color themes with **↑ ↓** and a darker or
lighter background with **← →**. **Enter** saves both on this machine.
**Esc** cancels.

Dash groups open sessions from all your machines into project folders.
Press **←** to browse the sidebar, **Enter** to fold a project or read
a session, **/** to search and **Space** to pin. Use **2** for Needs me,
**5** for In progress, **6** for Stopped, **7** for History and **8** for
Archived. The list refreshes as notes change.

Inside a session, press **1** for active work and outcomes, **2** for note
details, **3** for Inbox, **4** for Collab, **5** for Pushes or **6** for
the full Markdown file. Esc returns to the list.

Select a session and press **a** then **y** to archive its document on
the owning machine. Press **8** in the list to find it again, then **a**
and **y** to restore. Agent processes, worktrees and branches stay in place.

The header shows rounded worktree disk usage by machine. Choose
**Storage & cleanup** in the sidebar or press **d** to find
large projects, **Tab** to change machines and **Enter** on a local project
to preview a cleanup. Worktrees are only removed after confirmation.

Use **:** or **Ctrl+K** to find an action or jump to a project. Press **u**
to set a session's local priority. Interactive Dash needs Node 22+ and
installs its Ink packages with npm on first use. Snapshots still use Node 18+.

Use `rapid dash --host laptop` with a trusted SSH alias to add a machine.
[Set up the terminal board](references/board/README.md) to remember your
machines, see keyboard shortcuts or get a snapshot. No web service required.

## What it does

- **Persistent queue.** Every note lands in a session doc on disk
  (`~/.rapid/sessions/<slug>.md`) *before* work starts. Context compaction,
  chat restarts, drive-by interruptions — the doc is the source of truth,
  so nothing is ever dropped.
- **Worktree isolation.** Each session gets its own git worktree under
  `~/worktrees/<repo>/<slug>/` on a fresh branch off `origin/main`. Your main
  checkout stays pristine; concurrent sessions in different chats never
  collide.
- **One branch per note, one PR per push.** Every note is implemented on its
  own branch off `origin/main` (bisectable), but `push` rolls all unshipped
  work into a single combined branch + a single PR. Your PR list doesn't get
  flooded with eight one-line PRs.
- **It ships itself.** You never type a ship word. When the queue goes quiet —
  nothing in progress, nothing left to start — the agent says *landing in 2
  min*, and then it opens the PR, merges it, re-reads GitHub to confirm the
  merge really happened, writes `(merged)` next to each note, and
  fast-forwards your local `main`. Drop another note inside the window and it
  rides along in the same batch. `hold` stops it; `push` skips the wait; `pr`
  opens the PR and deliberately leaves it for a human. It never force-pushes
  and never overrides a protection rule — a failing required check stops it
  loudly (`⚠️ NOT merged`), pending checks turn into auto-merge.
- **Sealed PRs — with one escape hatch.** Once a PR's URL is shared, that PR
  is closed-for-edits; new work accumulates until the next shipment cuts a
  fresh batch. The one exception is you saying `carpool`, which rides the
  latest work onto the most recent still-open PR.
- **Overlap aware.** Before starting a note the agent checks whether its
  files were already changed by an unmerged earlier note — it builds on
  unshipped work instead of contradicting it, and asks (carpool or park?)
  when a file is sitting in an open PR.
- **Smart triage.** A new note is either folded into the current task (spec
  refinement), queued, or pivoted to (when it's blocking you) — and the agent
  says which, in one line.
- **Project startup.** Bare `/rapid` opens this project in Dash. Press **g** to switch
  between it and all projects. Use `/rapid menu` for actions or `/rapid <note>` to start immediately.
- **Tune-up.** `tuneup` (or menu option 6) checks the project's packages for
  security holes, updates and abandoned ones, and what changed in the docs of
  the APIs it uses. Safe updates ship by themselves; big ones are one question.
- **Shipped sessions clear themselves.** After every merge and every new
  session, a background cleanup removes the worktrees whose work is already
  on `main` and that sat untouched for 12 hours, and archives their docs. It
  never removes uncommitted work, an unmerged branch or a worktree in use,
  and it never makes you wait. `wash` does the same right now; `burn` is the
  full wipe.
- **Disk-aware.** Sessions link dependencies instead of installing a copy per
  worktree, keep builds out of temp folders, and warn in one line when the
  disk runs low. `wash` and `burn` delete build leftovers that can be rebuilt
  and report the GB freed.

- **Project rules.** Each repo can keep standing orders that every session
  there follows, with any model: `.rapid/rules.md` in the repo (shared with
  the team) and `~/.rapid/projects/<repo>.md` (just you). Say `rule <text>`
  to add one, `rules` to list them.

## Install

**Every agent at once** via the [skills CLI](https://skills.sh):

```bash
npx skills add pxdogbo/rapid
```

One canonical copy lands in `~/.agents/skills/rapid` — the shared
cross-tool location Cursor and OpenCode read natively — and gets wired
into every other agent the CLI detects (Claude Code, Codex, and ~70
more).

**Or a single tool** with a plain clone:

```bash
# Claude Code
git clone https://github.com/pxdogbo/rapid ~/.claude/skills/rapid

# Codex CLI
git clone https://github.com/pxdogbo/rapid ~/.codex/skills/rapid
```

Session state lives in plain files under `~/.rapid/`, never in
tool-specific storage — every installed agent reads and writes the same
queues. The first `/rapid` walks you through a one-time setup: it explains
where files go and lets you pick different locations (saved to
`~/.rapid/config.json`).

### Updating

The agent checks for a new version at most once a day — riding along
whenever you clean up (the menu's Cleanup option or `wash`), fail-silent —
and mentions it in one line. It never applies anything on its own, and
starting a session never checks (so start stays instant). `/rapid update`
always checks and shows the changelog (and the full diff on request)
**before** asking to apply; clone installs then `git pull`, skills-CLI
installs run `npx skills update`.

### Why you can trust updates

- **Readable source.** The skill includes Markdown instructions, shell
  launchers and Node scripts. The terminal board uses Node built-ins.
- **Preview before apply.** `/rapid update` shows what changed (changelog
  + full diff on request) and waits for your yes. The daily version check
  only *mentions* new versions.
- **Tagged + auditable.** Every release is a git tag on this public repo —
  compare any two versions:
  [`v1.0.0...v1.1.0`](https://github.com/pxdogbo/rapid/compare/v1.0.0...v1.1.0).
- **Read it like code.** Skills run with your agent's permissions, so
  treat them like a dependency: skim the diff before you accept. The
  terminal board and session parser live under `references/`.

## Commands

Start with the slash command, then drive everything with bare words mid-session.

| Command | What it does |
|---|---|
| `/rapid` (bare) | Open project Dash. Use `/rapid menu` for the numbered actions |
| `/rapid <note>` | Skip the menu — capture straight into a new or reused session (fresh doc + worktree on `rapid/<slug>`) and start the note |
| *(any message)* | Drive-by note → appended to the queue before anything else happens |
| “Rapid dash” in chat, `/rapid dash` or `rapid dash` in a terminal | [Browse sessions across projects and machines](references/board/README.md) with search, pins and filters |
| `review` / `recap` | Session recap: shipped (with PR links), done-but-unshipped, in progress, queued, parked, blocked |
| *(nothing)* | **Autoship — the default.** Queue goes quiet → 2-minute window → ONE combined branch + ONE PR, merged to `main`, confirmed with GitHub, `main` fast-forwarded. No word from you |
| `hold` / `wait` | Cancel the pending shipment. Work stays committed locally until you say `push` |
| `push` / `merge` | Ship it **now** instead of waiting out the window — same batch, same merge, same verification |
| `pr` | Open the PR and **leave it open** for a human to merge (code review, a teammate's sign-off, a release you're timing) |
| `autoship off` / `on` / `<window>` | Disable the automatic shipment for this session, re-enable it, or change the window (`autoship 5m`). Defaults live in `~/.rapid/config.json` |
| `carpool` | Ride the latest work along on the most recent still-open PR instead of cutting a new one |
| `test` / `testdrive` | Agent verifies the last shipped note end-to-end itself (browser, simulator, curl) and reports ✅/❌/⚠️ with evidence |
| `park` / `park <N>` | Set a note aside without dropping it |
| `unpark <N>` | Flip a parked note back into the queue |
| `drop <N>` | Mark note N dropped — "never," not "later" (bookkeeping only; `reverse` discards work) |
| `rules` / `rule <text>` | List this repo's project rules, or add one (shared by default; "just for me" keeps it local) |
| `link` / `link <N>` | Print recent PR URLs from this session |
| `reverse <N>` / `undo <N>` | Roll back note N's work — discard, delete branch, or close PR (with confirmation) |
| `wax` | Groom the doc in place — condense finished notes, group related ones, refresh state, strip bloat. Keeps the whole queue (the gentle cousin of `wash`) |
| `wash` / `clean` | The everyday cleanup: empty the queue in place (keeps slug, worktree, and push history for reuse), then reap the repo's finished sessions and delete build leftovers. Reports the GB freed |
| `scrap` | Delete this one session entirely (doc + worktree + branch) |
| `tidy` / `reap` | Old alias for the cleanup half of `wash` (leaves this chat's notes alone) |
| `burn` | Nuke ALL rapid artifacts for the current repo, plus leftover agent worktrees and build leftovers (confirms first, lists what's at risk and the GB it frees) |
| `/rapid done` / `end` / `off` | Archive the session (flags unshipped work first) |
| `/rapid resume <slug>` | Re-activate an archived session in this chat |
| `/rapid update` | Pull the latest skill version and show what changed |
| `/rapid handoff [this session \| note N \| description]` | Seed a standalone session a fresh chat adopts via `/rapid start <slug>` — hand off the whole session, one note, or a described task |
| `/rapid collab <slug> [message]` / `collab` | Open or continue a cross-agent chatroom with another session's agent; bare `collab` checks the room and drives the autonomous poll loop. Optional **live mode** (`collabLive` + tmux) makes it real-time — a send pokes the peer, no poll or relay |
| `/rapid inbox <slug> [message]` / `inbox` | Leave an **async** note in another session's `## Inbox` — no loop, no poke, no relay, no auto-surfacing. A note never triggers the recipient: to assign work or get a reply, that's `collab`/`handoff`, not inbox. You read it by going to that chat and saying `inbox` ("check your inbox") when ready, which reads + marks-read its inbox. The leave-a-note cousin of `collab` |

## The queue

Each note carries a status box in the session doc:

| Box | Meaning |
|---|---|
| `[ ]` | pending |
| `[~]` | in progress |
| `[c]` | committed locally — not yet on a PR |
| `[x]` | shipped — on a PR (URL recorded under the note) |
| `[p]` | parked |
| `[!]` | blocked — needs your input |
| `[-]` | dropped |

The path to done always runs `[~]` → `[c]` → shipment → `[x]`. Nothing is
marked shipped until a PR actually exists, and a `[x]` carries its PR URL plus
`(merged)` once GitHub confirms the merge. A PR left open is either a `pr` you
asked for or a block the agent reports loudly — never a default the chat
quietly waits on.

## Storage layout

```
~/.rapid/
├── config.json             # one-time setup: paths, last update check
├── board-pins.json         # optional local pins by machine and session
├── projects/
│   └── <repo>.md            # your personal project rules (optional)
├── sessions/
│   ├── turbo-kart.md        # live session doc (queue + push history)
│   └── archive/            # ended sessions
~/worktrees/
└── <repo>/
    └── turbo-kart/          # the session's isolated working dir
```

Both roots are configurable in `config.json`. Multiple chats (or machines)
can run concurrent sessions — each chat binds to its own slug.

## Repo layout

```
SKILL.md          # the core loop — what the agent loads on every session
references/       # heavy verbs, read on demand when their trigger fires
├── push.md       #   push, merge, carpool
├── wax.md        #   wax
├── handoff.md    #   handoff
├── collab.md     #   collab (+ Live mode section)
├── board/        #   interactive terminal board and snapshots
├── sessions.mjs  #   shared session reader
├── collab-live/  #   optional real-time relay (MCP server + CLI) + setup
├── inbox.md      #   inbox (async note to another session)
├── cleanup.md    #   wash, scrap, burn, the disk sweep
├── notes.md      #   park, unpark, drop, link
├── reverse.md    #   reverse / undo
├── test.md       #   test / testdrive
└── setup.md      #   onboarding, config.json, /rapid update
CHANGELOG.md
```

## Design notes

- **Append before acting.** The doc must never lag behind the conversation.
- **No vibes-based passes.** `test` either runs the real user-facing flow with
  real tools or reports *inconclusive* — "should work" is not a verdict.
- **Confirmation before destruction.** `wash`, `scrap`, `reverse`, and `burn`
  all inventory what's at risk (parked notes, unpushed commits, open PRs) and
  wait for an explicit `force` before touching anything irreversible.
- **Desktop + mobile by default.** Every UI note is assumed to apply to both
  surfaces unless explicitly scoped — where you *noticed* a bug isn't where it
  should be fixed.

## License

MIT
