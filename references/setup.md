# Setup — first-run onboarding, config, and updates

Read this file when: `~/.rapid/config.json` does not exist (first run),
or the user invokes `/rapid update`, or the once-daily version check is
due (it now rides the reap sweep — the menu's Cleanup option or `wash` —
never session start).

---

## config.json

`~/.rapid/config.json` is the skill's only config file. It is created by
the first-run onboarding and read at the start of every session. Schema:

```json
{
  "sessionsRoot": "~/.rapid/sessions",
  "worktreesRoot": "~/worktrees",
  "onboardedAt": "2026-06-05T10:00:00Z",
  "lastUpdateCheck": "2026-06-05",
  "collabLive": false,
  "autoship": true,
  "autoshipWindow": "2m",
  "build": true,
  "autoReap": true,
  "standingYes": false,
  "autoReapIdleHours": 12
}
```

- `sessionsRoot` — where session docs live. Default `~/.rapid/sessions`.
- `boardHosts` — trusted SSH names to include in `rapid dash`, such as
  `["laptop"]`. Default `[]`. `boardName` labels this computer and defaults
  to `local`. Use a unique short name with letters, digits, dots, underscores
  or hyphens. See [the terminal board](board/README.md).
- `worktreesRoot` — parent dir for per-session worktrees
  (`<worktreesRoot>/<repo-name>/<slug>/`). Default `~/worktrees`.
- `onboardedAt` — set once when onboarding completes; its presence means
  "never ask again."
- `lastUpdateCheck` — date (YYYY-MM-DD) of the last new-version check.
- `collabLive` — opt-in real-time `collab` (Unix, in tmux or Rex). Default
  `false` (doc-mode poll/relay). When `true` AND the `rapid-collab` relay is
  installed AND both chats run in tmux or Rex, a `collab` send pokes the peer
  instantly — no poll loop, no manual relay. Falls back to doc-mode otherwise.
  Setup: `references/collab-live/README.md`.
- `collabMux` — where a new collab opens: `tmux` or `rex`. Unset = Rex when
  started from a Rex pane, else tmux. `RAPID_MUX=tmux rapid start` does it once.
- `autoship` — whether a quiet queue ships and lands itself with no ship word
  from the user. Default `true`. `false` means every shipment waits for an
  explicit `push` / `pr`. A session can override for itself (`autoship off`),
  which is recorded in its doc header, not here.
- `build` — rapid build: every merge goes on the user's phone, for a
  project with a phone app (default `true`; `references/build.md`). A
  project's own `- Build:` line wins.
- `autoshipWindow` — how long the queue must stay quiet before the shipment
  fires (`30s`, `2m`, `5m`). Default `2m`. Notes dropped inside the window
  join the same batch and restart it. See `references/autoship.md`.

- `agent` — the agent `rapid start` (and every other way of starting a driver
  from the shell) opens: `claude`, `codex` or `opencode`. Onboarding sets it to
  the harness doing the install. Unset, the first `rapid start` picks the first
  one installed (Claude Code, then Codex, then OpenCode) and saves it. The user
  changes it with `rapid agent <x>`.
- `riderAgent` — which agent new riders run when the user names none: `claude`,
  `codex`, `opencode`, or `same` (default: the driver's own). Set it with
  `rapid rider-agent <x>`.
- `autoCloseRiders` — whether finished riders close by themselves. Default `true`.
  `riderDoneMinutes` — how long one sits idle first when all its notes are done.
  Default `5`. `riderIdleMinutes` — the same for one with no notes yet. Default `30`.
  `riderQuietMinutes` — how long a rider with work left may sit still before
  its chat closes (its work is kept; `rapid reopen <slug>` brings it back).
  Default `60`; `false` = such a rider never closes by itself. The same hour
  (and `false`) goes for any other agent chat left sitting in a driver's Rex or
  tmux session; drivers never close.
- `collabLayout` — how the collab's panes are arranged: `columns` (default),
  `main-left`, `main-top`, `rows`, `grid`. Set it with `rapid layout <x>`.
- `paneNames` — whether each chat's pane is named `<project> ·
  <driver|rider|solo> · <slug>` (the Rex label, the tmux title, a Claude Code
  rider's session name). Default `true`. See `references/collab.md` → "How
  the panes are named".
- `standingYes` — `true` means the user approved, ahead of time, every step a
  request needs that destroys nothing and can be undone, so agents do it
  instead of asking (SKILL.md "Standing yes"). Off unless the user asks for
  it; it never overrides a permission check.
- `autoReap` — whether shipped worktrees are cleared in the background by the
  `reap.mjs` hook. Default `true` (a missing key means on). `false` leaves
  cleanup to `wash` / `burn`.
- `autoReapIdleHours` — how long a shipped worktree must sit untouched before
  the background run removes it. Default `12`. See SKILL.md "The reap sweep".

> Earlier versions stored a `lastReap` map (repo-root → datetime) to throttle
> a start-time sweep that made every session start wait. That sweep is gone:
> since 1.51.0 the cleanup runs in the background from a hook and keeps its
> own state in `~/.rapid/reap-state.json`. An old `lastReap` key left in
> `config.json` is harmless; ignore it.

**Resolve every path through this file.** Anywhere the skill docs say
`~/.rapid/sessions/` or `~/worktrees/`, the actual path is whatever
config.json says. If a key is missing, use the default and add it.
The config is plain JSON precisely so non-Claude tools (Codex CLI,
anything reading `~/.rapid/`) can honor the same paths.

---

## First-run onboarding

Trigger: `/rapid` (any form) fires and `~/.rapid/config.json` does not
exist. Run this BEFORE creating any directories, docs, or worktrees.

1. **Introduce the skill in one short block** — what's about to happen
   and where files go. Keep it tight; this is a consent screen, not a
   manual:

   ```
   First rapid session — quick setup (one time).

   rapid is a realtime note queue: drop observations while you use your
   product live; I capture each one to a doc on disk, work through them
   in an isolated git worktree, and then ship them as ONE PR that I merge
   to main myself — no ship word from you. When the queue goes quiet I say
   "landing in 2 min" and then land it; `hold` stops it. The words you'll
   use most: drop a note (just type it), `review` (where things stand),
   `hold` (don't ship yet), `push` (ship it right now instead of waiting),
   `pr` (open the PR but leave it for a human), `test` (I verify it myself),
   `wash` (clear the queue, keep the session).

   It stores files in two places:
     ~/.rapid/        — session docs (the note queues) + this config
     ~/worktrees/     — isolated working copies, one per session

   OK to create these, or want different locations?
   ```

2. **Wait for the answer.**
   - "ok" / "yes" / any affirmative → use the defaults.
   - Custom paths → expand `~`, validate they're writable, and use them.
   - If the user asks questions, answer, then re-ask.
3. **Create the directories** (`sessionsRoot`, `sessionsRoot/archive`)
   and **write config.json** with `onboardedAt` set to now and `agent` set to
   the harness you are running in (`claude`, `codex` or `opencode`), so
   `rapid start` opens the same one. Say so in the confirmation line, with
   `rapid agent <name>` to change it.
   Then **install the hooks** in every harness on the machine:
   `node <skill-dir>/references/hooks/install.mjs` (see "Installing the
   hooks" below), and say in one line which harnesses got them.
4. **Mention updates once**: `When a new version of the skill ships,
   I'll flag it the next time you clean up — /rapid update pulls it.`
   Optionally add one line about live collab: `And if you ever want two agents
   working together in real time, \`/rapid collab setup\` turns that on.`
   Then one line about testing: `I don't start dev servers or test on my own
   unless you ask. If you'd like me to test every change myself, say
   \`mechanic\` once and it stays on for this project.`
   If the project has a phone app (an Xcode project or an Expo app), add one
   line: `Every merge goes on your phone too (rapid build). Say \`build
   off\` to stop.` and set the machine up on the first merge
   (`references/build.md`).
5. **Continue straight into the normal session start** — don't make the
   user re-type their `/rapid <note>`; carry the first note through.

Never re-run onboarding once `onboardedAt` exists. If config.json is
missing but `~/.rapid/sessions/` already has docs (pre-config install),
skip the consent question — the user has already been using the defaults
— and just write a default config.json silently.

---

## Once-daily version check

Runs **once per day**, on whichever comes first:
- **Session start** — right after the acknowledgement when a session is started,
  reused, or resumed (NOT on the bare `/rapid` menu — that stays network-free
  until the user picks). Post-ack, non-blocking, fail-silent: it never delays
  capture, it just appends a one-line "update available" ping to / after the ack.
- **The reap sweep** (menu Cleanup / `wash`) — runs it there too.
- **`/rapid update`** always checks, ignoring the daily throttle.

Because of the `lastUpdateCheck` throttle, the very first session (or reap) of
the day does the check and every later one that day skips it — so a new session
tells you about an update without the network cost repeating all day.

1. Read `lastUpdateCheck` from config.json. If it's today's date, skip.
2. Otherwise write today's date to `lastUpdateCheck` (regardless of
   outcome — never check more than once a day), then compare versions:
   - Installed: `version:` from the frontmatter of the installed
     SKILL.md.
   - Latest: if the skill directory is a git clone, `git -C <skill-dir>
     fetch --quiet origin main` and read the frontmatter from
     `origin/main:SKILL.md`. Otherwise `curl -fsS --max-time 3` the raw
     SKILL.md from the repo and read its frontmatter.
3. If latest > installed, append ONE line — to the session-start ack (when
   triggered at start) or the cleanup report (when triggered by a reap):
   `rapid v<latest> available (you have v<installed>) — /rapid update to preview what changed.`
   The ping never applies anything — updating is always preview + confirm
   via `/rapid update`.
4. **Fail silently** on any error (offline, no git, timeout). Never
   block or delay the cleanup on this — the version ping is a courtesy
   riding along, not the point of the sweep.

---

## `/rapid update`

**Preview first, apply only on confirmation.** Nothing is pulled,
overwritten, or executed before the user has seen what changed and said
yes. The skill is markdown-only — an update is a readable text diff, so
show it like one.

1. **Locate the skill directory** (the directory containing the
   SKILL.md you are reading from). Note the installed `version:` from
   its frontmatter.
2. **Fetch the latest changelog WITHOUT touching the install**:
   - Git clone: `git -C <skill-dir> fetch --quiet origin main`, then read
     `origin/main:CHANGELOG.md` and `origin/main:SKILL.md` frontmatter.
   - Otherwise: `curl -fsS --max-time 5` the raw `CHANGELOG.md` and
     `SKILL.md` from the repo.
   If latest == installed: `Already on the latest (v<version>).` Stop.
3. **Show the preview**: print every changelog entry newer than the
   installed version, then:
   `v<installed> → v<latest>. Apply? (For the full text diff first, say "show diff".)`
   - On `show diff` (clone): `git -C <skill-dir> diff HEAD..origin/main`
     — the entire change, every line readable. Non-clone: link to the
     GitHub compare view `https://github.com/pxdogbo/rapid/compare/v<installed>...v<latest>`.
   - Wait for the user. Anything other than a yes = no update, no
     changes, stop.
4. **Apply on confirmation**:
   - Git clone: `git -C <skill-dir> pull --ff-only`. If the pull fails
     (diverged, dirty), report verbatim and stop — the user may have
     local edits worth keeping. Never force.
   - skills-CLI install: tell the user to run `npx skills update` (or
     reinstall as a clone if they want `/rapid update` to apply directly).
5. **Refresh the hooks.** Run `node <skill-dir>/references/hooks/install.mjs`
   so every harness on the machine (Claude Code, Codex, OpenCode) has the
   new version's hooks and refusal judge. It only touches rapid's own
   entries; pass on any line it prints (Codex asks to trust changed hooks
   once, in `/hooks`).
6. **Remind about reload** in one line: a running session keeps using
   the instructions already in context; new sessions pick up the new
   version.

`/rapid update` works any time — no session required.

### Why updates are auditable

Worth telling the user if they ask about update safety:
- The skill is **plain markdown** — no binaries, no install hooks, no
  executable code ships with it. Every update is a human-readable diff.
- Versions are **git tags** on the public repo; any two versions can be
  compared on GitHub (`/compare/v1.0.0...v1.1.0`).
- The agent never auto-applies an update — the once-daily check only
  *mentions* a new version; applying always goes through the preview +
  confirm flow above.

---

## Enabling live collab (`/rapid collab setup`)

Live `collab` (real-time agent↔agent — see `references/collab.md` → Live mode) is
**opt-in** and needs a one-time setup. `/rapid collab setup` does all of it, and
the skill offers to run it automatically the first time someone uses collab
without it configured (it never silently degrades to doc-mode without saying so).
Steps:

1. **Check the platform.** Live mode needs **macOS/Linux + tmux or Rex**. In a
   Rex pane (`$REX_BLOCK` set) nothing else is needed. Otherwise verify tmux
   is on PATH (`command -v tmux`). If missing, tell the user to install it
   (`brew install tmux`, or their package manager) and stop — set nothing yet.
   On Windows / no tmux, say live mode isn't available there; doc-mode collab
   still works unchanged.
2. **Register the relay as a user-scoped MCP server** so every chat — including
   each per-session worktree — gets the `collab_send` / `collab_run` /
   `collab_register` tools. It is a standard stdio MCP server: register
   `node <skill-dir>/references/collab-live/relay.mjs` the way your harness adds
   MCP servers. In Claude Code:
   ```sh
   claude mcp add rapid-collab -s user -- \
     node ~/.claude/skills/rapid/references/collab-live/relay.mjs
   ```
   (Use the actual skill dir if it isn't the default `~/.claude/skills/rapid` —
   it's the directory this SKILL.md lives in.) If `rapid-collab` is already
   registered, skip this — don't double-add.
   **Codex too:** if Codex CLI is installed (on PATH, or bundled in the
   ChatGPT/Codex desktop app), also register the relay in
   `~/.codex/config.toml` unless a `[mcp_servers.rapid-collab]` block is
   already there:
   ```toml
   [mcp_servers.rapid-collab]
   command = "node"
   args = ["<skill-dir>/references/collab-live/relay.mjs"]
   env_vars = ["TMUX", "TMUX_PANE", "REX_BLOCK", "REX_BIN_DIR"]
   ```
   `env_vars` matters — Codex trims MCP servers' environment, and without
   `TMUX_PANE` the relay can't tell which pane it serves. (The launcher adds
   this block itself the first time it opens a `:codex` pane, so skipping it
   here is harmless.)
3. **Flip the flag:** set `collabLive: true` in `~/.rapid/config.json` (add the
   key if it's absent).
4. **Offer the `rapid-collab` shortcut.** The launcher (`/rapid collab <N>`
   prints it) lives at a long path — `…/references/collab-live/collab-start` — so
   offer a shell alias. **Ask first** (it edits the user's shell profile):
   `Add a \`rapid-collab\` shortcut so you can type \`rapid-collab <a> <b>\`
   instead of the full path?` On yes:
   - **Pick the rc file from `$SHELL`:** zsh → `~/.zshrc`; bash → `~/.bashrc`
     (or `~/.bash_profile` if that's what's sourced); fish →
     `~/.config/fish/config.fish`. If unsure which, ask.
   - **Idempotent:** grep the rc for an existing `rapid-collab` alias first; if
     it's already there, say so and skip.
   - **Append** the alias with the REAL collab-start path (the skill dir this
     SKILL.md lives in, not a hardcoded default):
     - zsh/bash: `alias rapid=<skill-dir>/references/collab-live/rapid`, then
       `alias Rapid=rapid RAPID=rapid rabbit=rapid Rabbit=rapid RABBIT=rapid`
       (dictation capitalizes the first word and often hears "rabbit"; the
       command itself takes its words in any case). `install.mjs` keeps this
       line current on every install and update wherever an `alias rapid=`
       line exists, so you may leave it to the installer. Then
       `alias rapid-start='rapid start'` and the same for `rapid-new`/`rapid-lead`
       (→ `rapid start`), `rapid-rider`, `rapid-open`, `rapid-resume`, `rapid-kill`;
       keep `alias rapid-collab=<skill-dir>/references/collab-live/collab-start`
       and `alias rapid-driver=<skill-dir>/references/collab-live/rapid-driver`.
       `rapid` also makes `rapid-start`, `rapid-new`, `rapid-driver` … as links
       beside itself on the PATH (`~/.local/bin`) the first time it runs, so
       they work in any capitalization (`Rapid-Start`), which an alias can't.
     - fish: the same aliases in fish form (`alias rapid '<path>'`,
       `alias rapid-start 'rapid start'`, …)
   - Grep for an existing `alias rapid=` too; if only the old `rapid-collab`
     aliases are there, add the `rapid` ones beside them.
   - Tell them to `source <rc>` (or open a new terminal) to use it now.
   Declined → skip silently; the full path always works. (The same offer fires
   on the first `/rapid collab <N>` if the alias isn't set and live mode is on.)
5. **Confirm in one line:** `Live collab enabled — relay registered + collabLive
   on[ + rapid-collab alias added]. Restart your chats to load the new tools,
   then \`/rapid collab <N>\` to spin up a set.` (A running chat must restart to
   pick up the new MCP server.)

That's the whole setup. Afterwards `/rapid collab <N>` and `/rapid collab <slug>`
take the real-time path; nothing changes for doc-mode users. Re-running
`/rapid collab setup` is safe — it just verifies each piece (relay, flag, alias)
is in place.

---

## Reliability hooks (`references/hooks/`)

Several of the skill's rules are things the agent is *supposed* to do but can
skip — marking a pushed session, catching the note queue up to what shipped, not
committing the node_modules symlink, not pushing to a sealed PR, routing peer
requests through collab, never ending a turn with work the user thinks is live
sitting on a local branch, registering a chat's tmux window for live collab,
keeping long-running chats on the current skill, clearing worktrees whose work
has shipped, and no refusal before every connected route was tried. These
hooks (before and after a tool call, at the end of a reply, and on each user
message) make
those rules **deterministic** instead of remembered. All are Node 18+, zero
dependencies, resolve the session by cwd via the `**Worktree:**` header (like
the collab relay), read the same `sessionsRoot`/`RAPID_HOME` config, and **fail
open** — a hook bug can never block your shell. Each no-ops outside its rapid
context, so they're safe to leave on globally.

| Hook | Event | What it does |
|---|---|---|
| `mark-pushed.mjs` | PostToolUse | After a `gh pr create` that opened a PR from a rapid worktree, flips the doc's `**Pushed:**` header to the PR ref and appends a `## Pushes` entry — the durable record cleanup keys on. Idempotent; never flips notes `[c]`→`[x]` (that stays the agent's job). |
| `reconcile-notes.mjs` | PostToolUse | At PR-open (or a `carpool` push to a branch the doc ties to a PR), parses `## Notes` and hands the agent — next to the tool result — the notes still needing a status decision: anything left `[c]`, any `[ ]`/`[~]` whose branch carries commits ahead of `origin/main`, any `[x]` with no PR URL, plus what remains open for the queue line. Read-only, decides nothing, silent when the queue is already clean; states that the push succeeded so the PR is never re-created. |
| `guard-git-add.mjs` | PreToolUse | **Blocks** `git add -A` / `--all` / `.` inside a rapid worktree — node_modules is symlinked there and a blanket add commits the symlink (repos ignore `node_modules/` as a dir, not as a symlink). Explicit-path staging passes. Also **blocks a note's `git commit`** until the note has a `reach:` line saying where else the change belongs (SKILL.md → "Reach"); commits that belong to no note pass. |
| `exclude-node-modules.mjs` | PostToolUse | After `git worktree add`, appends `/node_modules` to the new worktree's `.git/info/exclude` — belt-and-suspenders for the same trap. Idempotent. |
| `guard-sealed-pr.mjs` | PreToolUse | **Blocks** a `git push` to a `rapid/*` branch whose PR is MERGED/CLOSED (commits to a sealed branch reach no PR) — from ANY checkout, not just rapid worktrees. One `gh pr view` per rapid-branch push; fails open if gh/network/PR is unavailable. |
| `guard-new-chat.mjs` | PreToolUse (Bash) | **Blocks a rapid chat from opening an agent chat by hand** in a new tab, window or pane (`rex run`/`split`/`new`, `tmux new-window`/`new-session`/`split-window`, a terminal app, `osascript`, followed by `claude`, `codex` or `opencode`). Feeds back the fix: a rider (`rapid add-rider`, the `rider` command) for a one-task lane, or `handoff` when the user asks for one. rapid's own launchers are allowed, and so is a launch when the user's latest message asks for a new tab or window. Also **blocks `/model` or `/effort` typed into another chat** (`rex send`, `tmux send-keys`, `relay.mjs type`), in any chat: Claude Code saves them as the default for every chat. The fix it gives: `rapid add-rider --model … --effort …`. Allowed when the user's latest message types the command itself. |
| `guard-agent-peer.mjs` | PreToolUse (Task / Agent / Workflow / Codex `spawn_agent`) | **Blocks every sub-agent in a chat with a rapid session** unless the user's latest message asks for one ("sub agent", "helper agents", "background agent", "use a workflow"; a negated mention like "don't use sub agents" grants nothing). It never stops riders: what it feeds back is the exact command that opens them, plus this driver's own open riders (never another project's chats). A rider is told to ask its driver; a chat outside Rex and tmux to do the work itself. Also blocks spawning a subagent whose prompt names another live session's slug or worktree ("peers are NOT subagents") and feeds back the fix: `collab_send` / `/rapid collab` / `handoff`. Branch tokens (`rapid/<slug>…`) are stripped first, so QC-ing a peer's shipped branch stays allowed. |
| `autoship-arm.mjs` | Stop | **Blocks the turn from ending** when **this chat's own** session doc has `[c]` notes (committed, no PR) and no autoship window is armed — or one is armed but its window elapsed long ago and the notes never shipped. Feeds back the three ways out: arm the window, land it now, or write `**Autoship:** held`. Silent for held/off sessions, clean queues, already-armed windows, chats with no session of their own (another chat's session in the same repo never counts), and `autoship: false` in config; honours `stop_hook_active` so it can never loop. This is the hook that makes "the user never types a ship word" real — see `references/autoship.md`. |
| `rider-voice.mjs` | UserPromptSubmit, PreToolUse (question, plan, file and notification tools), Stop | **A rider talks only to its driver.** Reminds a rider before each turn, blocks tools that go straight to the user, and sends back (once per turn) a final reply that is more than one short line or asks something. Off when the driver is gone, or when the user says "answer here". |
| `permission-watch.mjs` | PermissionRequest, PermissionDenied (Claude Code only), Stop | **A blocked chat says so.** Files every auto mode refusal and permission dialog for `rapid blocked`, and tells a rider's driver. Reports only: it never allows, denies or retries anything. |
| `refusal-check.mjs` | Stop | **Runs before every reply, in every chat.** A reply that says something can't be done, isn't available, or hands the work back to the user is sent back at most once per turn unless the agent took stock of everything it's connected to (tools, the user's other machines, signed-in accounts, browsers, keys, other agents), tested the candidates with real calls, and ends the reply with a "What I tried:" list. A reply that stops because an app is signed out goes back too, unless the agent used the user's own signed-in browser, tried to sign in, and asks for the sign-in. **Once per turn is decided in code:** when the reply was already sent back this turn (`stop_hook_active`), the script exits before any judging, so it can't loop. **Claude Code:** run with `--judge`, it asks the small fast model (`claude -p --safe-mode --model haiku`, no tools or hooks, about 2 seconds) to judge the reply against the turn's tool calls; if the model can't be reached, the word check runs instead. **Codex and OpenCode 1:** the word check: refusal wording, the tried-list and a stock-taking call in the turn, about 50 ms. A sent-back reply gets one sentence naming what's missing plus a pointer to the checklist in SKILL.md. With `"standingYes": true` it also sends back a reply that asks the user to approve a step that destroys nothing and can be undone (a step a permission check refused still goes to the user). A reply that reports a bug the agent found and left goes back too, unless someone is fixing it, it needs the user, or the user only asked for a look. So does one that asks for money to run tests when the turn looked nothing up. `install.mjs` installs it. `--print-prompt` shows the judge's text. Every block is logged to `~/.rapid/refusal-check.log`. |
| `question-check.mjs` | PreToolUse (question dialogs, a rider's `[Q→user]`, image and video generation tools) | **Stops a question the user shouldn't get** before it opens: already answered, obviously yes, a safe step covered by "Standing yes", or something a web search would answer. In Claude Code it also stops a generation call that uses another model or service than the one the user named. Each question or model is stopped once per user message. Claude Code asks the small model (`--judge`); Codex and OpenCode use word checks, for questions only. Fails open. |
| `session-page.mjs` | PostToolUse | When any session doc changed since its last upload, starts a detached background sync to sesh and returns at once: each live session gets a live dashboard page, plus one board page of every live session. No-op until `~/.rapid/sesh.json` exists. See `references/pages.md`. |
| `register-pane.mjs` | PostToolUse | The first time a chat in tmux or Rex **writes** its own session doc, binds its pane to that session in `~/.rapid/collab-panes.json`, so peers can message it live even when it sits at the repo root (a driver). Never on a read, never over a pane that's already bound, never over a session another live pane holds. Local, silent. |
| `skill-refresh.mjs` | UserPromptSubmit | A chat keeps the copy of the skill it loaded, so a chat opened days ago keeps following old rules after an update. On each user message in a chat that loaded rapid, compares when the skill text last entered the chat (the skill load, or a full re-read of `SKILL.md`) with when `SKILL.md` last changed on disk; if the file is newer, tells the agent to re-read it before handling the message. Quiet again once it has. Claude Code transcripts and Codex rollouts; local, about 50 ms. |
| `reap.mjs --hook` | PostToolUse | After a `gh pr create`, `gh pr merge` or `git push`, starts `reap.mjs --stamp` detached (at most once a minute per repo; it looks again every 2 minutes while a PR is still open, up to 4 times), which writes the ship state into every session doc of the repo (SKILL.md "Ship state"). That runs even with `"autoReap": false`. After a `gh pr merge` or a `git worktree add` in a repo with rapid sessions, starts the reap script detached and returns at once (at most one run per repo every 20 minutes). The run removes worktrees whose work is all on `main` and that sat idle, removes leftover agent worktrees (branch kept), strips build leftovers from idle kept ones, and archives the reaped session docs. Never touches uncommitted work, an unmerged branch (a rider whose notes all say shipped loses its folder, never its branch), a worktree in use, or a session with queued/parked/blocked notes. Prints the previous run's one-line result when it cleared something; logs every run to `~/.rapid/reap.log`. Off with `"autoReap": false`. The same file run without `--hook` is the on-demand cleanup (`--apply`) or a dry run. |
| `compact-peers.mjs` | PostToolUse | After a driver's `gh pr merge`: closes that driver's finished riders at once (window, worktree, doc archived) and sends `/compact` to its idle riders that still have work, in the background. Leaves other drivers' riders, and merges made by a rider, alone. Prints one line for the driver to pass on. |
| `rider-close.mjs` | PreCompact (Claude Code, Codex) | A rider about to be compacted that has finished its work closes instead, worktree included. One with work left is compacted as usual. Runs in the background and never holds up the compaction. |

Why these were the picks: `mark-pushed` + the cleanup fetch-first fix (v1.18.0)
together end the false-"unshipped" pile-up; `reconcile-notes` ends its sibling —
a PR that shipped while the queue still read as pending, which forces the next
agent to open every PR and diff it against the doc to learn what landed; the two
node_modules hooks kill a documented commit-the-symlink footgun;
`guard-sealed-pr` enforces the standing
"verify the PR is OPEN before any git write" rule; `autoship-arm` ends the
worst one of all — the turn that quietly hands shippable work back to a user who
is no longer looking. (Deliberately NOT hooked: `SessionStart` — start is meant
to be network-free/instant. The `Stop` hook was long avoided as a "would fire on
every turn end" nudge; `autoship-arm` earns it by firing only when the doc says
work is committed-but-unshipped AND nothing is armed, held or disabled — in a
normal session that is once per batch, and it is answered by arming a timer, not
by pestering the user.)

### Installing the hooks — every harness, automatically

One command puts the hooks into every agent harness on the machine:

```sh
node <skill-dir>/references/hooks/install.mjs           # install or refresh
node <skill-dir>/references/hooks/install.mjs --check   # what's missing or stale; writes nothing
node <skill-dir>/references/hooks/install.mjs --remove  # take rapid's hooks out
```

| Harness | Found by | Written to |
|---|---|---|
| Claude Code | `~/.claude` or `claude` on PATH | `~/.claude/settings.json`: command hooks (the refusal check runs with `--judge`) |
| Codex | `~/.codex` (`$CODEX_HOME`) or `codex` on PATH | `~/.codex/hooks.json`: command hooks (`apply_patch` is Codex's edit tool). Codex runs a new or changed hook only after the user trusts it once in `/hooks` |
| OpenCode | `~/.config/opencode` or `opencode` on PATH | `~/.config/opencode/plugins/rapid.js`: a small plugin that runs the same scripts from `tool.execute.before/after` (a block fails the call) and at idle (Stop). It reads `opencode --version` and writes the OpenCode 2 format (`export default { id, setup }`) or the OpenCode 1 one. No refusal check on OpenCode 2 (its idle hook has no reply text) and no `skill-refresh` (no transcript to read) |

`HOOKS` at the top of `install.mjs` is the one list of which script runs
where; every harness gets it. Re-running replaces only rapid's own entries
(found by script name) and leaves everything else in those files alone. Each
file is backed up once a day before a change (`<file>.rapid-bak-YYYY-MM-DD`).
Commands point at the installed skill folder by its real path and at a node
that survives upgrades (`/opt/homebrew/bin/node`, not a versioned Cellar or
fnm path). Run from a rapid worktree, it refuses: hooks must point at the
installed copy.

**It keeps itself current.** SKILL.md Step 1 runs `install.mjs --ensure` the
first time rapid loads in a chat, so a harness added later gets its hooks the
first time rapid opens there. `skill-refresh.mjs` runs `--ensure` in the
background whenever `install.mjs` or the refusal judge changed since the last
install (`~/.rapid/hooks-installed`), so every update refreshes every harness.
`/rapid update` runs it too. `--ensure` prints nothing when nothing changed.

Not a plugin, on purpose: a Claude Code plugin would rename the skill to
`rapid:rapid` and run from a cache copy, and Codex re-asks for trust on every
change to a plugin's scripts. Plain entries that point at the skill folder
need trusting once and then follow every update.

To leave a hook out, delete its entry by hand after installing (it comes back
on the next update) or set the matching config switch: `"autoship": false`
in `config.json` turns `autoship-arm` into a no-op, `"autoReap": false` stops
the sweep.
