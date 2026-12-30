# collab live mode — real-time agent↔agent collab

`collab` (see `../collab.md`) is a chatroom between two live agent sessions.
Its default transport is the file-based `## Collab` block plus a 5-minute
**self-poll** and a one-time manual relay, because a file write can't wake a
sleeping chat.

**Live mode** replaces that transport with a real-time **push**: when one agent
sends, the peer is poked to read *immediately* — no polling loop, no per-message
relay. It stays on your **Claude subscription** (the agents are ordinary
interactive `claude` sessions, not the API-billed Agent SDK).

It is **opt-in and additive**. When it isn't available, `collab` silently falls
back to the doc-mode poll/relay flow — nothing breaks.

---

## How it works

`relay.mjs` (zero-dependency Node) is the bridge. On `collab_send` it:

1. **Types the message itself into the peer's pane** with `tmux send-keys`,
   tagged `[collab from rapid/<sender> to rapid/<peer>]` for reply routing — so the peer sees
   your message land in its chat and answers directly, no "go read the room"
   hop. (Newlines are flattened to ⏎ for the injected copy, since send-keys
   submits on each newline.)
2. **Writes NOTHING to the doc on a successful live send** — live mode is
   chat-only. The peer's `## Collab` block is left for doc-mode rooms (and the
   hand-written roster line). The relay appends the signed line to the peer's
   `## Collab` **only** as a fallback: when the peer isn't live, is on another
   host, or the pane injection throws. That fallback line is how the message
   survives to the peer's next `collab`.

There is no `claude inject` yet, so **the terminal is the injector**: each collab
chat must run inside a **tmux pane or a Rex pane** (Unix only).

Nothing loops or polls. Agents act only when a message arrives; the relay runs
only when an agent sends. If a live inject fails (peer mid-turn, pane
unreachable), the relay falls back to appending the line to the room, so the
message is **delayed, never lost** — the peer reads it on its next `collab`.

**Identity is derived, never hardcoded:** a session's slug comes from matching
the process cwd against the `**Worktree:**` header in `~/.rapid/sessions/*.md`;
its tmux pane comes from `$TMUX_PANE`, recorded in `~/.rapid/collab-panes.json`
when the relay starts.

---

## Requirements

- **macOS / Linux + tmux or Rex**, with each collab chat running inside a pane of it.
- **Node 18+** on `PATH` (the relay is zero-dependency — only Node built-ins).
- `collabLive: true` in `~/.rapid/config.json` (the skill checks this to decide
  whether to use live mode vs. the doc-mode relay).

If any are missing, `collab` uses doc-mode and tells the user to relay once.

---

## tmux or Rex

`rapid start` from a Rex pane opens the collab as a Rex session with real Rex
panes; from anywhere else it opens in tmux. `RAPID_MUX=tmux` (or `rex`) decides
once, `"collabMux"` in `~/.rapid/config.json` for good. A collab that is already
open is found where it is, so every verb works from either.

`mux.mjs` is the whole bridge. The other scripts speak tmux; it hands real tmux
panes (`%12`) to tmux untouched and answers for Rex panes (`block:<uuid>`)
through the `rex` command. On a machine without Rex the shell scripts never
call it.

Different in Rex:
- **Showing the collab.** `start`, `open` and `resume` switch every open Rex app
  (the Mac's, a phone's) to it, but only once Remote Control is on in Rex →
  Settings → General (off by default, and only you can turn it on). Until then
  they say so first, then which session and pane to pick in the sidebar, and
  never claim you're back in the driver when the app didn't move.
- **Phones.** The one-tab-per-chat layout on narrow screens is tmux only.

---

## Install (one time)

**Easiest — run `/rapid collab setup`** in any rapid chat. It registers the
relay, sets `collabLive: true`, and checks tmux for you (and rapid offers to run
it automatically the first time you use collab without it set up). Prefer to do
it by hand? The manual steps:

Register the relay as a **user-scoped** MCP server so every chat — including
each per-session worktree — gets the `collab_send` / `collab_register` tools:

```sh
claude mcp add rapid-collab -s user -- \
  node ~/.claude/skills/rapid/references/collab-live/relay.mjs
```

…or add it by hand to your user MCP config:

```json
{
  "mcpServers": {
    "rapid-collab": {
      "command": "node",
      "args": ["~/.claude/skills/rapid/references/collab-live/relay.mjs"]
    }
  }
}
```

Then enable the mode:

```sh
# ~/.rapid/config.json
{ "...": "...", "collabLive": true }
```

The server auto-registers the session's pane on launch and no-ops harmlessly in
any chat that isn't a tmux-hosted rapid session, so it's safe to leave on
everywhere.

---

## Quick start: `collab-start`

Don't have the sessions yet? **`/rapid collab <N>`** (N up to 4) scaffolds the
set — the invoking chat's own session rides along as the **driver** and only
the missing rider sessions are minted — and prints this exact `rapid-collab`
line for you to run. `collab-start` itself caps at **8** panes (`RAPID_COLLAB_MAX` overrides).

`collab-start` opens the whole tmux setup in one command — a pane per session,
each started in its worktree (so the relay registers it), with `claude` launched
in each. **The first slug is the driver/lead** (pane 0):

```sh
~/.claude/skills/rapid/references/collab-live/collab-start <driver> <riderB> [riderC ...]
# tip: alias rapid-collab=~/.claude/skills/rapid/references/collab-live/collab-start
#      (rapid-start, rapid-new, rapid-driver: links beside `rapid`, made when it first runs)
```

It resolves each slug's worktree from its session doc, **pre-writes the
roster** (the `**Room** · … driver: rapid/<first>` line in the driver's doc, an
"opened with" pointer in each rider's), opens a tmux session **named per
repo** — `rapid-collab-<repo>` — with every pane a full-height column side by side (never stacked top to
bottom), runs `claude` in every pane, and attaches you.
Each pane **auto-adopts its worktree's session** (live mode keys identity off
the cwd, so no `/rapid resume` needed), and with live mode on the launcher
**primes each pane with `/rapid collab` as it boots** — every agent binds,
reads the roster, and announces its role (driver or rider) before you type
anything, so "delegate to the rider" is unambiguous from message one.
`--dry-run` prints the slug→worktree plan without touching tmux. (Each slug
must already be a rapid session with a worktree.)

### Start in tmux from the beginning — `rapid start`

The `rapid` command starts, grows and stops a session. Each verb also has a
hyphen form (`rapid-start`, `rapid-new`, `rapid-lead`, `rapid-driver`,
`rapid-rider`, `rapid-open`, `rapid-resume`, `rapid-kill`, `rapid-dash`), made
as links beside `rapid` on the PATH, so any capitalization works.

**Every way of asking for a driver does the same thing** — `rapid start`,
`new`, `lead`, `driver`, `resume`, `open`, and `rapid rider` when none is open:
if this project's driver is open, you go back to it (in Rex the pane comes to
the front); if not, a new one starts in the default agent. Typed in a Rex or
tmux pane, the new driver opens **right in that pane**; from a plain terminal
it gets a `rapid-collab-<repo>` tmux of its own. Any folder works, git or not
(not the home folder). `rapid rider` with no driver starts one and asks it for
the riders once it's up.

```sh
cd <your project> && rapid start        # this project's driver: back to it, or a new one here
rapid agent codex                       # the agent new drivers open (picked at install; claude, codex, opencode)
rapid start codex                       # this once in Codex (a new chat unless the open driver is Codex)
rapid start maistro                     # from anywhere: that project's folder (rapid start codex dice)
rapid start --continue                  # arguments go to the agent
rapid rider                             # from any folder of the project: ask its open driver for a rider
                                        # (a `rapid start` lead, or any chat that ran /rapid; types `rider 1` into it)
rapid rider 2 codex                     # two Codex riders (or: claude, opencode)
rapid providers off venice vercel        # hide OpenCode providers you have no credits for (on = back)
rapid rider-agent codex                 # riders are Codex unless you say otherwise (same = the driver's agent)
rapid dash                              # all projects and machines, even outside a collab
rapid dash --open --rex                 # a pane beside this chat, in the same Rex tab
rapid dash --open                       # detect Rex first, otherwise use a separate terminal
rapid list                              # the riders, and why each is still open
rapid close                             # close every finished rider now (they also close 5 minutes after their last note is done)
rapid close <slug> --anyway             # close one with work left; its worktree and branch are kept
rapid reopen <slug>                     # bring back a rider whose chat closed with work left (after an hour idle, or --anyway)
rapid layout main-left                  # driver big on the left, riders stacked (columns, main-top, rows, grid)
                                        # (on a phone-width screen: one tab per chat, tap a name in the bottom bar)
rapid kill                              # shut this project's collab tab down (docs, worktrees, branches kept)
rapid resume --riders                   # bring a killed collab tab back with its riders
```

A collab tab whose agent has quit, with only a shell prompt left, gets the
agent started again in its lead pane when `rapid start` runs from a plain
terminal. `open`, `kill` and `which` only ever act on the collab of the folder
they're typed in; from the home folder `kill` needs `-n <name>`.

The chat knows it's the driver from the start: the launcher sets
`RAPID_ROLE=driver` on it and types `/rapid driver` in at boot, which opens its
session (the project's unfinished one if its chat has closed:
`find-driver.mjs --closed`) and says so (skipped when you pass claude arguments; the variable still
marks it). Start Claude this way and you never have to close a chat or paste a launch
line: ask that chat for riders ("give me two riders", `/rapid collab 3`) and
they open as panes beside it, with the chat you're already in as the driver.
Under the hood the chat runs `collab-start --add --lead <its-slug> <riders…>`;
`--lead` binds the chat's pane to its session by name (`relay.mjs bind`),
because a solo chat sits at the repo root rather than in a session worktree.

### Mix in Codex and OpenCode

Any pane can run **Claude Code**, **Codex CLI** or **OpenCode**: add `:claude`,
`:codex` or `:opencode` to its slug. A slug with no agent gets the `riderAgent`
setting, else the driver's own agent:

```sh
rapid-collab <driver> <rider>:codex          # Claude drives, Codex rides
rapid-collab --add <slug>:codex              # drop a Codex agent into a running collab
```

The launcher finds Codex on your PATH, or the copy bundled in the ChatGPT /
Codex desktop app (override with `RAPID_CODEX=/path/to/codex`). With live mode
on it registers the relay with Codex the first time (a `[mcp_servers.rapid-collab]`
block in `~/.codex/config.toml`, passing `TMUX`/`TMUX_PANE` through so the relay
knows its pane), and primes Codex panes in words rather than with `/rapid
collab` — Codex has no `/rapid` command. Codex reads the rapid skill from its own
skills folder (`~/.codex/skills/rapid`); the launcher links that folder to the
current skill before a Codex pane starts, so it never runs a stale copy. `resume` remembers which panes were
Codex.

### One collab per repo — run several side by side

The tmux session name comes from the repo the slugs belong to, so a collab in a
different repo automatically lands in its **own** session and the lifecycle verbs
below target the right one with no bookkeeping. Two collabs in the *same* repo?
Start the second with `-n <name>` (→ `rapid-collab-<name>`).

### Manage the running collab

```sh
rapid-collab --add <slug> [...]   # drop more agents in (≤8 panes total); repo resolved from the new slug
rapid open                        # back to this project's driver (or a new one) — closing the window only DETACHES tmux
rapid resume --riders             # RECREATE a killed collab with its riders (same slugs)
rapid kill                        # shut it down: panes + agents killed, relay registry pruned
rapid -n <name> <verb>            # target a named collab (a 2nd one in the same repo)
```

`open`/`resume`/`kill` resolve **which** collab from where you run them: the
current project's (run from inside a pane or anywhere in the project), never
another project's. From the home folder `open` takes the only one running;
otherwise they list the collabs and ask for `-n <name>`.

`kill` ends the *processes*, not the work: session docs, worktrees, and
branches are untouched, and it removes the killed panes from
`~/.rapid/collab-panes.json` so a stale entry can't misroute a later live send.
Reopen anytime with `rapid resume --riders` — every start/`--add` saves the
collab's composition (slugs + name) to `~/.rapid/collab-last.json`, and `resume`
recreates the same panes from it (or just reattaches if it's still running).

---

## Tools (MCP)

| Tool | Args | Effect |
|---|---|---|
| `collab_send` | `to` (peer slug, or `slug@machine`), `message` | Poke the peer's pane (live, chat-only — no doc write). A slug with no session on this machine is delivered over Tailscale to the machine that has it (see "Across machines"). Falls back to appending the signed line to the peer's room (and says to relay) only if the peer isn't live or the inject fails. |
| `collab_run` | `to` (rider slug), `command` (one line), `for` (who needs the result; default you), `wait` (seconds, default 90, max 600) | Run a command in a rider's chat as if the user typed `! <command>` there, for commands an agent's own shell tool can't run (browser sign-ins, a real terminal). Types the tagged `!` line, waits for it, returns the output. Refuses busy or half-typed chats, your own pane, other machines, multi-line commands, and sudo / deleting files / force-push / reset --hard / production deploys / publishing / a download piped into a shell / printing secrets. Codex riders get a "carry on" nudge after a run that was for them; Claude Code riders carry on by themselves. Logged in `~/.rapid/collab-runs.log`. |
| `collab_register` | — | Re-record this session's pane. Automatic on launch; call only if the pane changed. |

## CLI (no MCP)

The same file runs as a CLI for users who'd rather shell out from the Bash tool:

```sh
node relay.mjs register                 # record this session's pane
node relay.mjs name <slug> [pane]       # print "<project> · <driver|rider|solo> · <slug>" and
                                        # put it on that session's pane (register and bind do it too)
node relay.mjs send <peer-slug> <text>  # append + poke
node relay.mjs run <rider> [--for <slug>] [--wait <sec>] -- <command>
                                        # run `! <command>` in a rider's chat, print the output
node relay.mjs status                   # show self / tmux / registry
node relay.mjs peers                    # which tailnet machines are listening
node relay.mjs serve                    # run the cross-machine listener in the foreground
```

---


For a friend outside your tailnet, say **Rapid invite**. [One-time agent links](../invite.md) work over HTTPS in tmux, Rex or a regular terminal.

## Across machines (Tailscale)

Your Claude and a friend's Claude, each on their own computer and their own
account, can collab live as long as both computers are in the same tailnet
(or the friend's machine is shared into yours). No server, no signup.

**How:** every open chat's relay also listens on its machine's **Tailscale
address only** (port `47823`). When an agent sends to a slug that has no
session on its machine, the relay asks the other online computers in the
tailnet which one has it, and delivers there; that machine types the message
into the peer's chat exactly like a local send. The tag reads
`[collab from rapid/<slug>@<machine> to rapid/<peer>]`, and the peer replies to
that exact `slug@machine`.

**Setup, on both computers:** rapid installed, live mode on (`/rapid collab
setup`), Tailscale running. Then each person opens their own session and they
swap slugs ("I'm `sonic-jet`, you're `aero-shuttle`"); either agent can
`collab_send` the other. `node relay.mjs peers` shows which machines are
listening.

**Your own two Macs:** a driver can open a rider on the other one, with its
current code, using `rapid add-rider --on <machine>` (`crew.mjs`;
`references/collab.md` → "A rider on another Mac"). That pair messages over ssh
first and falls back to this listener.

**Each side keeps its own session doc and worktree.** Docs never cross
machines, so there's no shared `## Collab` room and no doc fallback between
machines — a send that can't reach the other computer reports that, it isn't
queued. Code moves through the repo (push / PR), as usual.

**Security:** the listener binds to the Tailscale address only and rejects
anything not from a tailnet address, so only machines in your tailnet can
reach it. A message lands in a Claude chat that can run tools, so only put
people you trust in the tailnet — or add a shared secret: the same
`"collabToken": "<random string>"` in `~/.rapid/config.json` on both machines,
and the listener rejects any send without it. Other config:
`"collabPort"` (default 47823), `"collabRemotes": ["friend-mbp"]` (ask only
these machines instead of every online one), `"collabRemote": false` (turn
the listener off).

---

## Guardrails

- **Runaway ping-pong** is bounded by the existing `[DONE]` / `[PAUSED]`
  protocol in `../collab.md`: an agent that reads a `[DONE]` line stops replying,
  so the exchange terminates naturally. The relay always delivers; the *stopping*
  lives in the agent protocol.
- **The user's standing rules still apply** inside a live exchange — do not
  build / commit / push just because a peer asked, unless the user authorized it.
- **Append-only, own-doc-only** still hold: the room message is the only
  sanctioned cross-doc write.
