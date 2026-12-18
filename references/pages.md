# Session pages (sesh)

For a keyboard view across machines, run [`rapid dash`](board/README.md)
in a terminal. It works independently of these optional pages.

Every rapid session gets a live web page: what needs you, what's open, what's
done but unshipped, what shipped (with PR links), a progress bar and notes by
hour. A **board** page lists every live session, the ones that need you first.
Both reload every minute. They're the visual side of the queue and a reminder
to come back to work you left.

## How it works

- `references/hooks/session-page.mjs` runs as a hook after file edits and
  shell commands (in Claude Code: `PostToolUse` on `Write|Edit|MultiEdit|Bash`). If any doc in `sessions/` changed since its last
  upload, it starts a detached `--sync` and returns at once, so no tool call
  waits on the network. Collab panes run the same hooks, so tmux and Rex
  sessions are covered too. In a harness without hooks the page updates the
  next time any hooked chat runs.
- It parses each doc (header fields, `## Notes` statuses and sub-bullets, PR
  URLs, `## Pushes`) and sends it to sesh's `rapid-session` template; the
  board goes to `rapid-board`.
- **Links are known up front.** The script picks each page's id itself (20
  random characters; sesh accepts caller-chosen ids), so
  `session-page.mjs --url <slug>` prints the link with no network call. That
  keeps session start instant.
- A doc that leaves `sessions/` (archived by `done`, or deleted) gets one last
  upload marked ended, then drops off the board.
- A failed upload is retried on the next tool call. One sync runs at a time.

## Commands

| Command | Does |
|---|---|
| `session-page.mjs --url <slug>` | Print the session's page link (instant), sync in the background |
| `session-page.mjs --board` | Print the board link (instant), sync in the background |
| `session-page.mjs --sync` | Upload every changed doc now |

The bare words `page` and `board` print these links in chat.

## Setup

Create `~/.rapid/sesh.json` (mode 600):

```json
{ "url": "https://<your sesh host>", "key": "<the personal app key>" }
```

Add the hook (see `setup.md` → Reliability hooks). Without the file every mode
is a silent no-op. State lives in `~/.rapid/pages.json` (slug → page id).
