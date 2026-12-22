# Inbox — messages left in a session's doc

Read this when a driver's chat gets a `📬 M<n>` ping, when the user invokes
`/rapid inbox <slug>` or the bare word `inbox`.

There are two kinds of inbox message:

| Kind | How it gets there | Does it reach the agent? |
|---|---|---|
| **A long message to a driver** | A rider (or any peer) sends a long message with `collab_send`; the relay files it automatically | **Yes:** the driver's chat gets one line, `📬 M3 from rapid/<rider>: <subject> (in your inbox; read it with inbox_read M3)` |
| **A quiet note** | `/rapid inbox <slug> [message]` | No: it waits until the user tells that chat to check |

| Invocation | What it does |
|---|---|
| `inbox_read [M3]` (relay tool) · `node <skill-dir>/references/inbox.mjs read <slug> [M3]` | Print the message (every unread one without an id) and mark it read. |
| `node <skill-dir>/references/inbox.mjs list <slug>` | List unread messages: id, time, who, subject. |
| `/rapid inbox <slug> [message]` | Leave a quiet note in session `<slug>`'s `## Inbox`. No poke, no relay. |
| `inbox` (bare word, mid-session) | Read **your own** session's `## Inbox`: show unread messages, mark them read, queue actionable ones. |

## Long messages to a driver: filed, then pinged

Long rider reports used to be pasted into the driver's chat, which filled it
with walls of text the user had to scroll past. Now:

1. **The relay decides, not the sender.** A `collab_send` message to a driver
   that is over ~280 characters or 3 lines is written to the driver's
   `## Inbox` as `M<n>`, with a subject taken from its first line (or a
   `Subject:` first line). The driver's chat gets only the one-line ping.
   Short messages still go straight into the chat.
2. **Senders: lead with a short first line** that says the result ("Lane 2
   done, PR #41", "Blocked: no Stripe test key"). It becomes the subject, so
   the driver and the user can tell what it is without opening it.
3. **The driver reads it itself, at its next free moment** (between notes,
   never in the middle of an edit): `inbox_read M3`, or the `inbox.mjs read`
   line in a harness without the relay tools. That marks it read. Then act
   on it (review the PR, assign the next lane) and tell the user what
   matters in a line or two. Never ask the user to open the inbox for you.
   **Keep the inbox true: nothing you have read or handled stays unread.**
   Read every ping with `inbox_read`, even when you already know the result
   from git or the rider's branch. Answering the rider (`collab_send` or
   `collab_run` to it) marks all of its unread messages read by itself. One you
   handled without either: `node <skill-dir>/references/inbox.mjs done <your-slug> <rider>`.
4. **The user sees the trail in Rapid Dash:** open the session, press 3
   (Inbox): who left what and the subject, newest first; Enter opens a
   message. Reading in Dash doesn't mark it read; only the driver does.
5. **Unread messages hold the session open:** the cleanup won't reap a
   session with unread inbox messages, so a report can't get lost.

## Quiet notes (`/rapid inbox`)

`inbox` notes are the **async** cousin of `collab`. A quiet note just
**drops a note** into another session's doc for it to find whenever it next
looks. The user reaches for it explicitly ("leave a note in warp-shuttle's
inbox: I merged the shared theme") when a passive heads-up is enough and
nothing should start moving.

What a quiet note deliberately is **not**:
- **No autonomous loop.** Leaving or reading a note never arms
  `ScheduleWakeup` / `/loop`. (That's `collab`.)
- **No poke, even in live mode.** A quiet note never types into the
  recipient's pane. Need real-time delivery and a reply? That's `collab`.
- **No auto-surfacing, no relay-to-start.** The note sits in the recipient's
  `## Inbox` until **the user goes to that chat and tells it to check**.

---

## 🔴 A quiet note never triggers the recipient — don't use it to start work

Leaving a quiet note does NOT make the other agent do anything. Nothing fires,
nothing wakes, nobody reads it until the user manually goes to that chat and
says `inbox`. So when YOU are choosing the channel — the user said "tell
rapid/<slug> to…", "hand this to your peer", "assign this to <slug>" — and the
message assigns work, asks a question, or expects any action or reply, that is
**`collab`** (message the agent directly — live mode types it straight into
its chat) or **`handoff`** (a whole scoped task), **never inbox**. Reach for
inbox only when the message is a passive FYI that can sit unread indefinitely,
or the user explicitly said "inbox" / "leave a note".

Pick the right tool: `inbox` to leave a quick async note, `collab` to have a
live conversation, `handoff` to hand a whole scoped task to a fresh chat.

---

## The `## Inbox` section

Every session doc carries an `## Inbox` section (blank until a message
arrives). Append-only; `[ ]` = unread, `[x]` = read:

```markdown
## Inbox
- [ ] [14:32] M2 rapid/sonic-jet → rapid/warp-shuttle: Lane 2 done, PR #41
  > Lane 2 done, PR #41.
  > Changed the tax rounding in three places; tests added.
- [x] [09:10] rapid/nitro-coupe → rapid/warp-shuttle: heads up — I merged the shared theme in PR #57. → queued as note 4
```

Each entry: `- [<state>] [HH:MM] M<n> rapid/<from> → rapid/<to>: <subject>`,
then the full text as `  > ` lines. A quiet one-line note may leave out the
id and the body: `- [ ] [HH:MM] rapid/<from> → rapid/<to>: <message>`. Sign
with your slug, timestamp it, address it. If the sending chat has no session
of its own, sign `rapid/—`. `inbox.mjs send <to> <from> [subject] < body`
writes a full entry with the next id.

---

## `/rapid inbox <slug> [message]`

1. Read `~/.rapid/sessions/<slug>.md`. Missing → reply `No session <slug>
   found.` (Check `archive/` too; if it's archived, say so and offer
   `/rapid resume <slug>` instead of dropping a note into an archived doc.)
2. Append the note to that doc's `## Inbox`, signed + addressed, as
   `- [ ] [HH:MM] rapid/<you> → rapid/<slug>: <message>`. Add the `## Inbox`
   section if an older doc lacks one, and if the section is missing the
   standard template reminder comment (SKILL.md doc template), add it under
   the heading while you're there — it warns the next sender in place.
3. **That's the whole action — do NOT** arm a loop, poke the peer, or tell the
   user to relay. Leaving the note is all that happens.
4. Confirm in one line: `Left a note in rapid/<slug>'s inbox. Go to that chat
   and tell it to check (\`inbox\`) whenever you're ready.` If the note is
   actionable (assigns work / expects a reply), append the reminder: `Note:
   this won't start them working — for that, \`/rapid collab <slug>\`.`
5. No message given → ask what the note should say; don't post an empty note.

The recipient's `## Inbox` (like its `## Collab`) is a **sanctioned cross-doc
write** — one of the few places you may write in another chat's doc. Never
touch its `## Notes` or anything else.

---

## `inbox` — read your inbox (on the user's cue)

The user reads an inbox by **going to the recipient chat and telling it to
check** — `inbox`, or natural phrasings like "check your inbox" / "check inbox"
/ "read your inbox". Treat any of those as this trigger. Acts only if **this
chat owns a session** (like every bare word). No session → treat as a normal
message; never queue it as a note.

1. Read your session's unread messages: `inbox_read` (relay tool) or
   `node <skill-dir>/references/inbox.mjs read <slug>`, which also marks them read.
2. Show every **unread** (`[ ]`) note, newest last, in plain language (who left
   it + the message).
3. **Mark each shown note read** — flip `[ ]` → `[x]` (`inbox_read` already did).
4. **Offer to queue the actionable ones.** If a note describes work to do, offer
   to add it to `## Notes` as a real note (or just add it and say so, per the
   user's call). When you queue one, append ` → queued as note N` to its inbox
   line so the trail is clear.
5. Nothing unread → reply `Inbox clear.` and stop.

---

## How a quiet note gets read (manual — you're the trigger)

For a quiet note there is **no automatic surfacing** — no menu marker, no resume flag, no poke,
no poll. A note simply waits in the recipient's durable `## Inbox` until **you
go to that chat and tell it to check**. That is the whole point of the feature:
you decide when each agent reads what was left for it.

So the flow is just two steps, on your cue each time:
1. In one chat: `/rapid inbox <slug> <message>` → the note lands in `<slug>`'s
   `## Inbox`.
2. When you're ready, switch to that chat and say `inbox` (or "check your
   inbox") → it reads, marks read, and offers to queue anything actionable.

Nothing happens in between. The note can sit unread indefinitely; the only
thing that reads it is you asking the recipient to.

---

## Interaction with the reap / wash / wax

- **Unread inbox notes are at-risk for the reap.** The reap sweep skips a
  session that holds any unread (`[ ]`) `## Inbox` note — silently reaping a note
  someone left before it was read would lose it. Reading them (→ `[x]`) clears
  the block, so the session reaps normally afterward.
- `wash` keeps the `## Inbox` section (like `## Collab` / `## Pushes` history).
- `wax` leaves `## Inbox` untouched (append-only).

---

## Etiquette

- Append-only; sign + timestamp + address every line.
- Keep it to a note — a heads-up, a reminder, a small ask. For a conversation
  use `collab`; for a whole task use `handoff`.
- The recipient's `## Inbox` is the only thing you write in their doc. Never
  their `## Notes`.
