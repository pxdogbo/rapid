# Project rules — standing orders per repo

Some projects need the agent to work a certain way every session, whatever
model is driving: "in Character Studio, show me QA images on a web page, not
as file paths". Project rules hold those orders so the user never has to
repeat them. They load every time a session binds to the repo, in Claude
Code, Codex or any other tool that reads this skill.

## Where rules live

Two files, both optional, both plain markdown. Read both; when they disagree,
the personal file wins.

| File | Who it's for | Shipped? |
|---|---|---|
| `<repo>/.rapid/rules.md` | Everyone who runs rapid in this repo, any model | Yes: committed like any other change |
| `~/.rapid/projects/<repo-name>.md` | Only this user, on this machine | No: local only |

`<repo-name>` is the last part of the repo root path (the same name the
worktree folder uses). Read the repo file from the session's worktree (it is
on the latest `main`); fall back to the repo root when there is no worktree
yet.

A doc-only session (not in a git repo) has no project rules.

## File format

Plain bullets, grouped under up to three headings. Keep each rule to one
line a non-developer can read; link to a skill or doc for the details instead
of copying them in.

```markdown
# Rapid rules — Character Studio

## On start
- Before the first note, open (or reuse) the session's image page: ...

## Always
- Show images on a web page, never as file paths: Claude uses an Artifact
  (the `character-studio:pick-sheet` skill), Codex uses a ChatGPT Site.

## Before shipping
- Run `npm run lint` and fix what it finds.
```

- **On start** — steps to run once, right after the session's
  acknowledgement line (new, reused, resumed, adopted hand-off, driver or
  rider pane). They never delay the acknowledgement or the first note's
  capture.
- **Always** — how to work for the whole session. Applies to every note.
- **Before shipping** — checks to run before a shipment opens its PR
  (autoship or `push`). A failing check is fixed like any other blocker.

Headings are optional; a flat list of bullets means **Always**.

**Settings saved as rules.** `- Mechanic: on` under **Always** in the
personal file turns on testing every change yourself for that project (see
"Mechanic" in SKILL.md). The words `mechanic` / `dev mode` / `test mode`
add it, and `mechanic off` removes it.
`- Build: on` / `- Build: off` (optionally `· <command>`) is this project's
rapid build setting, which puts every merge on the user's phone (see
`references/build.md`); `build on` / `build off` write it. With no line, the
default in `~/.rapid/config.json` applies (on).

## Loading them

On every bind (Step 2a/2b, `/rapid resume`/`start`, an adopted hand-off,
`/rapid driver`, a collab pane binding through `/rapid collab`):

1. Look for both files. Neither exists → nothing to load, say nothing.
2. Read them and follow them for the rest of the session.
3. Write `**Rules:** <path>, <path>` into the doc header (the files found).
   After a context compaction, re-read the files listed there: the header is
   how a resumed chat knows rules exist.
4. Add one line to the acknowledgement: `📏 project rules: <count> loaded`.
   Then run the **On start** steps.

Riders in a live collab bind their own session, so they load the same rules
themselves. The lead doesn't need to forward them.

### Which model

Rules are written for any model. A rule that names tools from one product
should say what each model uses ("Claude: an Artifact; Codex: a ChatGPT
Site"). When a rule names only another product's tool, use the closest one
you have and say so in one line the first time.

### What rules can't change

Project rules shape how work is done in this repo. They never override the
skill's safety rules: confirming before something irreversible, never
force-pushing a shared branch, never deleting a worktree someone is in, and
the user's own words in this chat (`hold`, "don't merge this"). If a rule
asks for one of those, skip that rule and say why in one line.

## Adding, changing and listing rules

- **`rules`** (bare word, mid-session) → list the loaded rules, grouped by
  file, one line each. None → `No project rules for <repo>. Say "rule <text>"
  to add one.`
- **`rule <text>`** (or "from now on in this project…", "every session here
  should…", "always do X in <project>") → add it.
  - Default target: the repo file, `<repo>/.rapid/rules.md`. Add it as a
    note in this session's queue (`Project rule: <text>`), edit the file on
    the note's branch, and ship it like any other note. It applies to this
    session at once; other sessions get it once it lands on `main`.
  - "Just for me", "only on my machine", or a rule that holds something
    private (a personal account, a local path) → the personal file
    `~/.rapid/projects/<repo-name>.md`. No note, no branch: write it,
    and say so in one line.
  - Put it under the right heading (On start / Always / Before shipping).
    Rewrite the user's words into one clear line, the same way note labels
    are written.
- **Changing or removing a rule** works the same way: edit the file the
  rule lives in (repo file → through a note; personal file → directly).

A request that only matters for this session ("for now, skip the tests") is
not a rule. Follow it for this session and don't write it down.

### Rule vs project skill vs project docs

When a rule needs more than a line or two of how-to, put the how-to where it
belongs and keep the rule as a one-line pointer to it:

- The project has its own skill or plugin (Character Studio has
  `character-studio:*`) → the how-to goes in that skill; the rule says when
  to use it.
- The project's `AGENTS.md` / `CLAUDE.md` already says it for every agent,
  rapid or not → no rule needed.
- It's only about how rapid sessions run in this repo → it's a rule.
