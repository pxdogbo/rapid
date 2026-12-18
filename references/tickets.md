# Tickets: changes saved for later

A ticket is something the user wants changed in a project, but not now. It
waits on the project's list until someone picks it up, and closes itself when
the work ships. Tickets outlive sessions: cleanup never touches them.

The list for each project is `~/.rapid/tickets/<project>.md`, where
`<project>` is the main repo's folder name, as in `~/.rapid/projects/`. A
worktree counts as its repo. Never edit the file by hand. Always use the
script, so every agent, in any harness, keeps the same format:

```
node <skill-dir>/references/tickets.mjs <command> …
```

Run it from the project's folder or a worktree of it, or pass `--project
<name>`.

## What the user says → what you do

| User says | Run | Then |
|---|---|---|
| `ticket <what they want>`, "add a ticket…", "save this for later…", "put … on the list" | `add [--priority 1\|3] [--from <this session's slug>] <text>` | Reply with the one line the script prints. **Don't start the work, and don't add a note to the session.** Carry on with what you were doing. |
| "tickets", "review the tickets", "what's on the list" | `list` | Show the list, highest priority first. Add a short recommendation, such as which one to do next and why, or which ones look stale or already done. |
| "top 2 tickets", "the most important ticket" | `list --top 2` | Show those tickets. Offer to start them. |
| "fix T3", "do ticket 3", "start the haptics ticket" | `take T3 --slug <slug>` | Work it as a note (below). |
| "T3 is high priority", "bump T3" | `priority T3 1` | One line. |
| "T3 is done" / "never mind T3" | `done T3` / `drop T3` | One line. |
| "T3 should say …" | `edit T3 <text>` | One line. |
| "tickets everywhere", "all my tickets" | `list --all-projects` | |

Writing the ticket:
- Use the user's words, tidied into one plain sentence that will still make
  sense in a month. Add a detail you already know, such as which screen it is
  on. Don't add a plan.
- Priority is P2 unless the user says otherwise. "Urgent", "important",
  "high priority" or "soon" → `--priority 1`. "Someday", "low priority",
  "nice to have" or "eventually" → `--priority 3`.
- Several things in one message → one `add` each.
- Pass `--from <slug>` when the chat has a session, so the ticket remembers
  where it came from.
- A `ticket …` message is never a session note, even mid-session. It also
  doesn't count as activity for autoship.

## Working a ticket

1. `take T3 --slug <slug>` marks the ticket in progress in this session.
   With no session in this chat, start one first, the same way `/rapid
   <note>` does, with the ticket text as the first note.
2. Add the ticket as a note in the session doc, worded like any note, with
   this detail line under it:
   ```
     - ticket: T3
   ```
3. Work and ship it like any other note.

When the note ships, rapid closes the ticket with the PR link. The ship-state
stamp (`reap.mjs --stamp`) runs `sync` after each merge. If the note is
dropped (`[-]`), the ticket goes back on the list. `list` syncs first, so it
is always current.

## When a session's queue clears

When a push leaves the queue clear (every note shipped or dropped, the
`✅ queue clear` verdict), run `list --top 3` for the project. If there are
open tickets, add one short block after the verdict:

```
📋 Next from tickets (5 open): T4 P1 haptics feel weak on roll · T2 P2 settings remember the last dice set · T7 P2 darker theme
Say "fix T4" to start one.
```

Recommend one if it is clearly first: a P1, or a ticket that touches what
just shipped. Don't start any ticket without the user asking. Nothing to
show when there are no open tickets.

## Dash

Press `o` in Dash for the tickets panel: open tickets from every machine,
highest priority first, with in-progress ones last. `p` switches between this
project and all projects. Each project's row in the list also shows how many
tickets are open. Dash only shows tickets; change them from a chat.

Each machine keeps its own list. Dash shows both machines' tickets, labeled by
machine. An agent works the list on its own machine.
