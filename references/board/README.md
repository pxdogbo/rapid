# Rapid Dash

Dash opens on the project you're in: say **Rapid** or **Rapid dash** in a
chat, or run **`rapid`** / **`rapid dash`** in a terminal, and it shows that
Git project's sessions on every machine, its worktrees included. Sessions in
other projects that work with it (a collab room, a driver, an inbox message
or a hand-off that names one of its sessions) show too, under their own
project. **g** switches to every project and back. **“Rapid dash all”** in a
chat or **`rapid dash all`** in a terminal starts with every project, and
**`rapid dash <project>`** (“Rapid dash maistro” in a chat) opens that
project's Dash from anywhere; case, spaces and dashes in the name don't matter. Outside Git the
default is every project.

Say **“Rapid dash”** in chat or type **`/rapid dash`**. Rapid opens a
terminal dashboard on the machine running the chat. Capitalization and a
trailing period are fine. You can do this with no active session.

From a shell, **`rapid dash`** runs in that terminal. Use **2** to catch up on decisions,
**Space** to pin a session and **Enter** to open the session document. **?** shows
the shortcuts and the connection status of each machine.

If you haven't set up the `rapid` shortcut, run the launcher from your
Rapid installation, for example `~/.codex/skills/rapid/references/collab-live/rapid dash`.
Interactive Dash runs on Node 22 or newer. The first launch installs
the locked Ink and React dependencies with npm in the dashboard directory.
It skips package scripts. After setup the interface works offline. If the
install is unavailable, Dash prints a snapshot. Snapshots and remote reads
still work with Node 18+ and do not load Ink.

Press **:** or **Ctrl+K** to find actions. Type part of a view, project or
action name and press **Enter**. The options reflect the current selection.
Press **Esc** to close the palette. **/** searches the session contents.
When the terminal is wide enough, a panel previews the selected queue.
Press **Enter** on any session for a full-width, scrollable version.

## Phone layout

At 30–68 columns and at least 14 rows, Dash moves navigation to the bottom.
**1 Open**, **2 For me**, **5 Active**, **v Race** and **← Menu** keep their
keyboard shortcuts. The number after the dot is the session count. Below 40
columns, **Me** and **Work** stand for **For me** and **Active**.

Tap a session or car to read it, tap a folder to fold it, or use **Prev**
and **Next** to move through a long list. In a session, the bar switches to
**Back**, **Up**, **Down**, **Inbox** and **Next**. Menu includes projects,
history, archived sessions, storage and collaboration. Confirmation prompts
still require the keyboard.

Taps require a terminal that sends SGR mouse events. Keys work in every
terminal. Set `RAPID_NO_MOUSE=1` to keep native terminal selection instead.
Widening the pane brings back the desktop layout without losing your place.

## Project Kanban

Select a project in the sidebar or press **p** on a session. Press **b**
or choose **Kanban** in Actions. The board keeps your current tab, sort,
machine and search. **4** shows all current sessions. History and Archived
remain available with **7** and **8**.

Each card represents one session. Columns group queued work, active work,
requests for attention, work ready to ship, finished sessions and stopped
sessions. A blocker, unread message or handoff takes precedence over active
work. Cards move automatically as sessions change. Navigating the board
leaves the underlying notes alone.

Use **← →** to cycle through populated columns and **↑ ↓** to select a
card. **Enter** opens the session. **Esc** returns to the board, then to
the list. **0** opens the sidebar. On a phone, tap **Kanban** beside the
project name, use the bottom arrows for columns and tap a card to read it.
**v** switches to the racetrack, where **b** pauses motion.

## Racetrack

Press **v** in Dash to switch between the list and the racetrack. Working
sessions with a recorded worktree drive laps. **!** marks a blocker in
the pits and **◆** marks unread mail. Select a car with **↑ ↓**, press
**Enter** to read the session, or **b** to pause motion.

Each number links a car to a session on the visible page. Cars follow
session notes and the existing dashboard refresh. Speed and position are
illustrative. No extra Git or SSH checks run during animation. Offline
machines and sessions without a recorded checkout stay stationary.
Press **2** for sessions needing attention or **1** for all open sessions.
Filters and themes still work. Small panes show the roster alone.

## Color themes

Press **t** or choose **Theme** from the action palette. Use **↑ ↓**
to preview a palette on the current screen. The check marks the saved theme.
Press **Enter** to save or **Esc** to return to the saved colors. Search and
command entry accept the letter t as text. Finish any confirmation first.

Use **← →** to make the background darker or lighter, four steps each way,
in any theme. Press **0** for its original background. The other colors stay
the same, except where a step needs a slightly stronger text color to stay
readable. The background is saved together with the theme.

Choose Rapid (default), Midnight, Lavender, Ember, Matcha, Tokyo Night,
Prism, Paper (light), Bubblegum or Ocean. Status labels stay readable
alongside the color cues. Colors look best in a true-color terminal.

Each computer remembers its own selection in `~/.rapid/board-theme.json`.
Missing or unknown preferences fall back to Rapid. The theme applies to the
Dash interface, including its session reader, without changing your terminal
profile or other apps.

## Collab

Say **Rapid invite** in your agent chat. Press **i** in Dash to see this
machine’s rooms and unread counts. Choose a room, press **a** and compare
the code with your friend before pressing **y**. Press **x** then **y** to
deny or end the room. Esc cancels. [Invite guide](../invite.md).

## Tickets

Press **o** for the tickets panel: changes saved for later with `ticket …` in
any chat, from every machine, highest priority first, in-progress ones last.
**p** switches between this project and all projects. Project rows in the list
show how many tickets are open. Dash only shows tickets; change them from a
chat. [Tickets guide](../tickets.md).

## Worktree disk usage

Choose **Storage & cleanup** at the bottom of the sidebar or press **d**.
Use **←**, **End**, then **Enter** to jump there from the session list.
The header rounds totals to short labels like **12G**. Open Storage for
the detailed reading, such as **11.7 GB**. Dash measures the configured
worktrees folder (normally `~/worktrees`) on each machine every five minutes.
Press **r** to refresh. A tilde marks an older reading and a dash means
the size is unavailable. Numbers reflect allocated blocks, including build
folders. Shared files and filesystem snapshots can affect space recovered.

Use **Tab** to switch machines and **↑ ↓** to pick a project. On this Mac,
press **Enter** to preview eligible worktrees and reasons for keeping others.
Press **c** then **y** to confirm. **Esc** backs out. Dash checks again
before removing the listed shipped folders, including ignored build output.
It keeps local branches, archives session notes and skips work in use, with
pending edits or touched in the past 12 hours. Remote totals are read-only.
Run Dash on the other machine to clean up there.

For a full project reset, ask for **burn** in that project’s Rapid chat.
That separate operation can remove unshipped work, branches and session docs.
Review its own confirmation first.

## Rex shortcut

Press **Control + Option + ←** to open Dash on the right in the current
Rex tab. Press it again from the chat or Dash to close that dashboard.
You can also choose **Toggle Rapid Dash** in the Rex command palette.
Plain ← keeps its usual behavior. Closing Dash ends the viewer and its
refresh loop. The agents, notes, pins and priorities stay in place.

The optional Mac binding is in [rapid_dash.lua](rapid_dash.lua). To install
it on another Rex host, adjust the Node and Rapid paths at the top, copy it
to the Rex config directory, and add `require("rapid_dash")` to `init.lua`.
Run `rex config check` and `rex config reload` on that host. The shortcut
checks the executable and script before closing a named pane.

Dash uses green for active controls, online machines and confirmations.
Yellow highlights pins, paused work and warnings on the charcoal background. It leaves the terminal's font and other panes alone.

## Launching from chat

**In Rex**, the skill runs `rapid dash --open --rex` from the chat's
original directory. Dash opens on the right, with focus left in the chat.
Ask again to reuse the pane in the same tab. Click the pane and press
**q** to close it. The launcher checks the dashboard header before saying
it's open.

Rapid uses `REX_BLOCK` first. Some chat servers drop that value. Rapid
can also match a single Rex chat by working directory and foreground
program, or match the outer Rex pane of an attached tmux client.
`--rex` keeps the request in Rex even when the chat is hard to locate.
A failed Rex launch returns a snapshot in chat.

**Outside Rex**, `rapid dash --open` uses an attached tmux session,
Terminal on macOS or `x-terminal-emulator` on a Linux desktop. If Rapid
can't confirm a dashboard process on a terminal, it returns a snapshot.
The launcher never types into an existing chat or terminal.

## Views

In one project, the header and the Projects list show only that project (and
projects whose sessions work with it); **All projects** stays at the top of the
list with its own count. In the all-projects view the header counts every
project on every configured machine.
Selecting a project, searching or filtering changes the tab counts and
session list. Press **g** from a project to see all open sessions.

The **Projects** columns stay the same on every tab. **Open** counts open
sessions. **Trees** counts live linked Git worktrees on all configured
machines. The main checkout, missing directories and registrations pointing
at other checkouts are excluded. Projects with only archived documents and
no worktrees remain accessible through History and Archived.

**Pkgs** shows how long ago a tracked package record changed. Highlight
a project in the sidebar for the date and time in your local time zone.
Dash takes the most recent commit time across each machine’s primary
checkout. It checks nested lockfiles, including npm and Swift, and falls
back to manifests for ecosystems without a lockfile. A manifest edit
can include metadata changes. Installs and uncommitted changes do not
count. This is a history indicator, not a check for available upgrades.

Dates refresh on startup, every five minutes and with **r**. An ellipsis
means loading, a dash means no date was found and a tilde marks a partial
or cached result. Git history stays on the owning machine.

Dash checks repositories recorded in session headers, the configured
worktree root and direct checkouts under `~/Developer`. This read-only
inventory runs in the background every 30 seconds or when you press **r**.
A dash means the inventory is incomplete. A tilde marks a cached count.

Press
**←** to focus it, move with **↑ ↓**, then press **Enter** to choose.
On a narrow screen **←** opens a full-width menu. Press **Esc** to return.
The selected project carries across views. **p** toggles project focus.

In the list, press **Enter** on a project to fold or expand it. The bar
counts notes on PRs across the visible sessions in that folder. Dropped
notes are excluded. Folders organize the view without moving any files.
Press **Enter** on a session to open its document. **1** shows current work,
blockers and recent outcomes. **2** shows every note with its recorded details.
**3** or **i** opens Inbox, **4** Collab, **5** Pushes and **6** the full
Markdown file. Tab cycles sections. Scroll with ↑ ↓ or Page Up and Page Down.
Press **r** to refresh and Esc to return. Reading leaves unread messages intact.
Dash shows what Rapid recorded in the document, including archived sessions.
It does not load the coding agent’s private transcript.

| Key | What you see |
| --- | --- |
| 1 Open | Working, queued, blocked or committed notes, pending handoffs and unread inbox items, excluding local stops |
| 2 Needs me | Blockers and unread messages, with the recorded question in the session details |
| 3 Pinned | Your saved sessions on this computer, including those that just finished |
| 4 All | Every session still in the sessions folder, including finished and empty queues |
| 5 In progress | Open sessions with at least one working note |
| 6 Stopped | Empty queues, queues with only parked work left and sessions you set aside here |
| 7 History | Finished queues and archived sessions, most recent first |
| 8 Archived | Sessions in the archive folder on each machine |

Status comes from notes. A working note can outlive an agent process.
Age shows the last edit. Dash reads the recorded PR numbers locally.

**Archive and restore.** Select a session in the list or open its document.
Press **a**, check the machine, project and session, then press **y**.
Esc cancels. Archive moves the document into the owning machine’s archive
folder. It disappears from active lists on connected computers at their next
refresh. Press **8** in the list and use **a** then **y** to restore it.
Restore preserves a previous end timestamp as “Previously ended”. Press **4**
for All sessions to find restored work with no open notes. This does not start
or stop an agent, recreate a worktree, push code or delete a branch.
Hold an armed autoship first. Existing destination files are never overwritten.

The **x** key sets an open session aside on this computer. Use it again
in Stopped to clear that mark. It never stops an agent, edits its notes or
archives a queue. When the work finishes it appears in History.

Local archives load in the background. Remote archives load on the first visit
to History or Archived. Both refresh once a minute
while either view is open. Until the first read, **+** means history only
counts finished queues so far and **–** means the archive count is unknown.

| Key | Action |
| --- | --- |
| ↑ ↓ or j k | Move between sessions or scroll through notes |
| ← / → | Open the sidebar or choose a view or project |
| Enter | Fold a folder, read a session or return to the list |
| : or Ctrl+K | Find a command, switch views or jump to a project |
| u | Cycle local priority through P1 High, P2 Medium, P3 Low and none |
| z | Fold or expand all projects in the current view |
| Home / End | Jump to the first or last item |
| Tab | Next view |
| t | Color themes: ↑ ↓ theme, ← → background darker or lighter, 0 original background, Enter to save, Esc to cancel |
| a | Archive or restore the selected session on its own machine after confirmation |
| x | Set aside an open session locally or clear that mark |
| / | Search project, machine, session, note titles, questions and PR numbers |
| m / p / f | Cycle machines, focus the selected project, or cycle note states |
| s | Sort by priority, most recent edit or project |
| Space | Pin or unpin locally. Priority sort puts pins first, then assigned priorities, current work and blockers |
| d | Worktree storage and cleanup preview |
| r | Refresh now |
| Esc | Back out of search or details, or clear filters |
| q | Quit |

## Connect another machine

Use an SSH name you already trust and can reach without a prompt. Try
`rapid dash --host laptop` for one run. Repeat `--host` for more computers.
To include them every time, add these fields to this computer's Rapid
settings in `~/.rapid/config.json`, keeping its other settings.

```json
{
  "boardName": "desktop",
  "boardHosts": ["laptop"]
}
```

Set the reverse names there to see both from either side. Use one alias per
computer. Each reads its own `sessionsRoot` or the default sessions folder
under `RAPID_HOME` (normally `~/.rapid`). SSH must be able to run Node on
each host. The board looks on PATH and in the usual Homebrew and user bins.

- Local notes refresh every 3 seconds. SSH refreshes every 15 seconds.
- Only explicit hosts are contacted. SSH verifies known host keys and
  runs the read-only session parser, worktree inventory, package history lookup and disk measurement from standard input. No remote
  installation or listening service is needed.
- The response includes project and session names, note titles, statuses,
  recorded questions and parking reasons, PR numbers, driver, progress
  metadata, package timestamps and unread counts. Enter reads only the selected session document
  (up to 2 MiB) including its inbox over the same SSH connection method.
  The viewer keeps the document in memory and drops it on close. Snapshots
  and list refreshes never include inbox bodies.
- When a machine drops offline, its last successful results stay in memory
  marked stale until it reconnects or you quit. Pins, priorities and local
  stops are saved in `board-pins.json`, `board-priorities.json` and
  `board-stopped.json` under Rapid's home, keyed by machine and session.
  Archive and restore are the only remote file changes. They use SSH and a
  confirmed session name and revision. If a connection drops during a move,
  check All and Archived before retrying.

## Snapshots

`rapid dash --once` prints a list, also the default when piped.
`--json` returns the sessions and machine status. A partial read exits
with status 1 and includes the machines that answered. Use `--local` for
a local view and `--all` to include empty and finished queues. Choose
`--stopped`, `--history` or `--archive` to start in one of those views.

`rapid board` and `rapid tui` remain aliases for `rapid dash`.
The chat word `board` still gives the web link when pages are enabled.
`rapid list` still shows the current project's riders.

## Developing the interface

Run `npm ci --ignore-scripts` in `references/board`, then `npm test`
for the model, keyboard and Ink rendering cases. The app runs directly in
Node. There is no separate build step or web server.
