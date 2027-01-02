# Changelog

## 1.110.2 — 2027-01-01

- **New riders no longer close before they get work.** When the driver shipped something, a rider you had just opened counted as finished and closed. It now stays and waits for its first job.
- **Closing a rider by name works in any Rex session.** It used to fail with "No session running" when the session had been renamed.

## 1.110.1 — 2027-01-01

- **OpenCode riders open on a model that works.** Asked for by a Claude or Codex driver, an OpenCode rider could open on the last model used, even one you had switched off, and stop with "Model unavailable". It now opens on your default OpenCode model.

## 1.110.0 — 2026-12-31

- **Agents tell you when you're in the wrong chat.** A message about another project gets "Wrong chat?" as the first line, with the chat it belongs to, instead of an agent quietly carrying on. Nothing is passed on unless you say so.
- **Removed the 5-second / Nano Banana rule from 1.109.0.** It was meant for one feature in another project, not for every project.

## 1.109.0 — 2026-12-31

- **Small AI jobs take about 5 seconds.** Things like tagging the products in a photo are now timed by the agent that builds them, and anything much slower is fixed before it reports back. For jobs on a picture, agents try Nano Banana first.

## 1.108.0 — 2026-12-31

- **Questions are checked before you see them.** Before an agent's question opens, a hook asks: did you already say so, is the answer obviously yes, would a web search answer it? If so the agent acts or looks it up instead. Questions written in a reply get the same check.
- **Agents use the AI model or app you named.** If Muse is down they no longer switch to Kling on their own: they get Muse working, or ask. In Claude Code, an image or video call through a connector with a different model is stopped before it runs.

## 1.107.0 — 2026-12-31

- **No more questions with an obvious answer.** "Do you want it faster and more accurate?" is always yes, so agents now just do it, also when your request reached them through another chat. They still ask when there's a real choice or a cost. A reply that asks anyway is sent back.

## 1.106.0 — 2026-12-31

- **Agents fix the bugs they find.** A finished job could end with "a separate bug I didn't fix". Now a bug an agent comes across becomes its own note and gets fixed before it reports back, or goes to the chat that owns that code. A reply that lists a bug and leaves it is sent back before you see it. When you only ask for a review, you still just get the findings.
- **Agents look things up before they spend your money.** Before a paid test, or paying to retry one that went wrong, an agent now searches the web and reads the maker's guide. A reply that asks you to pay for tests with nothing looked up is sent back first.

## 1.105.0 — 2026-12-31

- **Every chat closes by itself after an hour of sitting still, except drivers.** Chats you opened by hand next to a driver used to stay forever. Now they close like riders do, in any tab of that Rex or tmux session. One that's working, waiting on a question, has something typed in it or left something running stays. Only the chat goes, and the driver's notes say how to pick it up again. `riderQuietMinutes` changes the hour.

## 1.104.0 — 2026-12-31

- **Agents stop asking for a yes you already gave.** Turn on `standingYes` and any step your request needs just happens, as long as it destroys nothing and can be undone, such as a database update that only adds a field. The way to undo it is written down before it runs. A reply that still asks is sent back to the agent before you see it. You're still asked about deleting data, extra spending, messages to people, opening up access, and anything a permission check refused.

## 1.103.0 — 2026-12-30

- **`rapid start` picks up where a closed chat left off.** With the driver's chat still open it already took you back there. When that chat had closed, it made a new, empty session and you had to know the old one's name to get your notes back. It now resumes the project's latest driver session from the past 7 days that still has unfinished notes, and says so. Say "new session" for a fresh one. A session that may still be open somewhere is left alone.

## 1.102.1 — 2026-12-30

- **Agents preview a live change before making it.** Database updates were often applied first and previewed after, in one command, which permission checks stop. The preview now runs on its own, gets read, and only then does the update run by itself. A preview that would delete data goes to you first.

## 1.102.0 — 2026-12-29

- **"Open a browser" means the browser in Rex; naming one opens that app.** `rapid page <url>` now opens the Rex pane, and "show me in Dia" (or Chrome, Safari…) opens that app on the computer you're looking at with `rapid page --in dia <url>`. `--pane` is gone.

## 1.101.0 — 2026-12-29

- **Pages open on the computer you're looking at.** Agents often run on another Mac than the one in front of you. A browser pane opened beside the chat was drawn there and sent to you as pictures, so it crawled. `rapid page <url>` now opens the page in your own browser, test sites on the agents' Mac included.
- **Agents can drive a browser in your Rex.** `rapid page --pane <url>` opens the page as a pane in the Rex of the computer you're at, where it runs at full speed, and `rapid page do …` clicks, types and reads in it from the agents' Mac. It needs `terminal-browser` and ssh access on your computer.

## 1.100.0 — 2026-12-29

- **OpenCode riders no longer sit there with their first message unsent.** OpenCode is meant to send it by itself and sometimes doesn't. Rapid now watches a new OpenCode chat and presses Enter if the message is still in the box after 2 seconds. Drivers started with `rapid start opencode` are covered too.
- **Riders of an OpenCode chat open in the tab you're looking at.** All OpenCode chats run their commands in one background process that only remembers the tab it was started from, so riders could open in another tab. Rapid now finds the chat by its window title; if it's open in several tabs, the one in front wins.
- **`rapid gather <driver>`** brings a driver's riders into the tab its chat is in, and says what it did for each.

## 1.99.0 — 2026-12-29

- **Come back to one chat.** A rider that still had work left (a question waiting on you, a note in progress, code not shipped yet) stayed open for good. Now, when its chat has sat still for an hour, the chat closes and its work is kept: worktree, branches and notes. The driver brings it back with `rapid reopen <slug>`, or takes its open notes over. A rider that is working, has something typed or asked in its box, or left something running stays open. `"riderQuietMinutes"` in the config changes the hour; `false` turns it off.
- **Finished riders close wherever their pane sits.** Rapid took the first pane of a tab for the driver. Once panes were moved, a rider in that spot was never closed, and with no other rider open the watcher stopped. Riders are now found by their folder and their session doc.
- **A chat you open by hand in a rider's folder no longer takes over the rider.** A pane split off a rider starts in the rider's folder. The new chat took the rider's name and its messages, and the real rider sat there unseen and never closed. The rider now keeps its name while it is open, and every chat in its folder closes with it. A chat you opened yourself gets half an hour of sitting still first, in case you are reading it.
- **Riders of a project with a space in its folder name close too.** Their worktree path was cut at the space, so they were never checked.
- **A message to a rider whose chat closed with work left comes back saying so,** with the command that reopens it.

## 1.98.1 — 2026-12-28

- **Agents never wait long to get a message in.** A message now goes in as soon as you pause for 2 seconds, whatever is in the box. If you type nonstop, it takes any short gap after 30 seconds (in OpenCode it still needs the 2-second pause). If it still can't go in after 2 minutes (a question is open in that chat), the sender is told right away instead of waiting.
- **Codex and OpenCode drafts of any length come back whole,** pasted blocks included. They used to hold messages back unless the draft was one line. Letters you type during the swap go back into your draft.

## 1.98.0 — 2026-12-28

- **A message from another agent never lands in the middle of what you're typing.** Before typing into a chat, rapid checks its box. If you have a draft there and pause for 2 seconds, the draft is set aside, the message is sent and the draft comes back. While you keep typing, the message waits in the background.
- **Works in Claude Code, Codex and OpenCode.** Claude Code keeps any draft. Codex and OpenCode can only restore a one-line draft, so with a longer one the message waits until you send or clear it.
- **Greyed-out suggestions don't count as typing.** Several messages for one chat go in one at a time, in order.

## 1.97.1 — 2026-12-28

- **The shipping reminder only goes to the chat that owns the work.** A chat opened in a project's main folder, with no session of its own, was told after every reply to ship whatever session in that project was touched last. It now goes by the chat's own session, and a chat without one is left alone.

## 1.97.0 — 2026-12-28

- **Being signed out no longer stops an agent.** Agents opened a fresh browser, saw a sign-in page and gave up, while you were signed in to that app in another tab. Now they first use the browser where you're already signed in, then try to sign in, and only then ask you, with the sign-in page open and the app named.
- **The refusal check enforces it.** A reply that stops at a sign-in goes back unless those steps were done. Agents never ask for a password in the chat, read saved passwords, or get around a captcha or 2FA.

## 1.96.0 — 2026-12-28

- **A message is signed with the chat that sent it, not whichever chat started the relay.** One background Claude can run several chats, and the collab tools used to guess who was speaking from where they were started. The Afterglow driver's messages went out under the Character Studio driver's name, and reading its inbox showed the Character Studio driver's mail. Every collab tool now takes `as` (your own session name) and agents always pass it; a reply notes when the name was only a guess.
- **Registering from a relay that belongs to another chat no longer moves that chat's name.** It says so and gives the one command to run from your own shell.

## 1.95.0 — 2026-12-28

- **Riders close the moment they're done.** When the driver's PR merges, every rider that finished closes at once, worktree included, instead of being compacted and left open. Riders with work left are still compacted.
- **A finished rider about to be compacted closes instead** (Claude Code and Codex), whether its chat filled up or someone typed `/compact`.
- **Riders whose notes all say shipped no longer keep their folder** when the driver landed their work in a changed form git can't match. Their branch is kept, so nothing is lost.
- **A rider opening a PR no longer compacts its driver** or chats of other collabs in the same project.
- **A message that reaches the wrong chat goes back to its sender.** An agent that gets a message about work it never did replies "Misdelivered" right away instead of quietly ignoring it, and the sender finds the right chat and resends. A message sent from one project's chat to another's says so on both ends.
- **Rapid Dash: background slider in the theme picker.** In the picker (t), ← → makes the background darker or lighter, 4 steps each way, with text kept readable; ↑ ↓ still picks the theme. Restart an open Dash to get it.

## 1.94.0 — 2026-12-26

- **Finished riders close about 5 minutes after their last note is done,** instead of 30, and their worktree goes with them. A rider still waiting for its first job keeps the 30 minutes.
- **Work handed to another rider no longer keeps the old one open.** A note marked `handed to: rapid/<slug>` counts as done for the rider that gave it away. Its unmerged branch is kept for whoever takes over.
- **Riders in Rex really do close by themselves.** Agents rename their Rex session to fit the work, and the part of rapid that closes riders took that for the session being gone and stopped. It now follows the session through a rename, survives a short Rex restart, and is started again whenever a rider gets or sends a message.
- **Riders on another Mac close themselves too.** They used to stay until the driver closed them by hand. The other Mac needs this version as well.
- **Projects in a folder with a space in its name** are cleaned up properly. Their session notes weren't found, so open notes were ignored and finished sessions were never archived.
- **Old copies of agent settings (`.codex`, `.agents`) no longer keep a worktree forever.** They are moved to `~/.rapid/leftovers`, not deleted.
- **A session with a note still in progress is never cleared,** also by the background cleanup.

## 1.93.0 — 2026-12-26

- **A rider stopped by a permission check tells its driver at once.** When auto mode refused something, or a permission dialog opened, the rider just sat there until you happened to look. Now the driver gets a message with the exact action, and asks you if the job needs it.
- **Answer in the driver's chat.** Say yes to a refused action there and the driver does it itself, where your yes counts. Before, you had to find the rider and type "yes" in its chat. For an open dialog, the driver brings that chat to the front and says which key to press.
- **`rapid blocked`** lists everything that is blocked, in every project.
- **Nothing is approved for you.** Rapid only reports blocks. It never presses a key in a dialog, retries a refused action or changes your permission settings by itself.

## 1.92.0 — 2026-12-26

- **Riders talk only to their driver.** Riders kept ending their turns with full reports and questions ("I need your OK on two things") in their own chat, where nobody reads them. Every report, answer and question now goes to the driver, which passes it on to you; a rider's chat gets one short line per turn. This holds when you type in a rider's chat too, unless you say "answer here".
- **Enforced, not only asked.** A new hook reminds a rider before each turn, blocks question dialogs, plan approvals and files sent straight to you, and sends back a long reply or a question once. When the driver is gone, the rider talks to you again.
- **The "don't give up" check reads what a rider told its driver**, since that is now its real reply.

## 1.91.2 — 2026-12-26

- **Riders always open in their driver's own tab.** A driver sent to the background in Claude Code (`/bg`) takes on the pane of whichever chat started Claude's background service, often another project's. One driver's rider opened in a different project's Rex session that way, and the driver was registered on that project's chat, so its messages would have gone there too. Rapid no longer trusts the pane a background chat inherits: it uses the pane the session was in before, or the one carrying its name, and opens nothing if it finds neither.
- **The same for Rapid Dash and Rapid Invite** opened from a background chat.
- **A driver in a second tab of a collab session** gets its riders beside it, not in the session's first tab.
- **Messages reach a driver whose chat was opened in the folder above its project.** Its pane was taken for a different chat.

## 1.91.1 — 2026-12-25

- **`rapid start` takes you to the open driver again.** When the project's driver was open in another tab of the same Rex session, `rapid start` said "you're back in it" and stayed where it was. Rapid only told the Rex server to switch tabs, and each Rex app keeps its own. It now has the app itself show the driver's tab, and says "you're back in it" only once the app did.

## 1.91.0 — 2026-12-25

- **Turn OpenCode model providers off and on.** `rapid providers off venice vercel` hides every model from providers you have no credits for, in every OpenCode chat and rider. `rapid providers on venice` brings them back when you add credits; keys are kept. `rapid providers` shows what is on and off. It takes effect within a second and doesn't interrupt open chats.
- **OpenCode riders open again when a model is named.** OpenCode 2 removed the `--model` launch flag, so `rapid add-rider --model …` opened windows that quit at once. The launcher now makes the rider's chat with the model already in it.
- **An OpenCode rider runs its driver's model** when you don't name one, instead of OpenCode's default, so a driver no longer has to pick from the whole list. A model that is off or misspelled is refused before any window opens, with the closest names.

## 1.90.0 — 2026-12-25

- **Rapid's rules never stop riders.** A driver asked to build an app tried to start helper agents, was blocked, told the user they had to say "sub agent", and did three jobs alone. Now the block hands the agent the exact command that opens riders for those jobs and tells it to run it right away, without asking. Any chat in Rex or tmux may open riders, not only one already in a collab, and "use riders as needed" means now, not at the end.
- **"Helper agents" counts as asking.** "Use riders and helper agents", "a background agent" or "use a workflow" in your message now allows them; before, only the exact words "sub agent" did.
- **Only your own riders are offered.** The block used to list chats of other projects as this driver's riders.
- **Riders open in a brand-new project.** `rapid add-rider` crashed in a project with no GitHub remote. Riders now start from the project's own `main` on this Mac and hand their branch to the driver. A folder without git, or without a first commit, gets the steps to fix it instead of a dead end.

## 1.89.1 — 2026-12-24

- **`rapid start` in another Rex session says what's actually wrong.** With the project's driver open in a different Rex session, `rapid start` (and `new`, `open`, `resume`) said "you're back in it" even when the Rex app hadn't moved, then buried the fix in brackets. It now says the app didn't switch, leads with the one fix (turn on Remote Control once in Rex → Settings → General; rapid can't turn it on for you), then names the session and pane to pick. It also asks every open Rex app to switch, not only when exactly one is open, so it still works with Rex open on a second Mac or a phone.

## 1.89.0 — 2026-12-22

- **Every rapid start command starts a session.** `rapid start`, `new`, `lead`, `driver`, `resume`, `open`, and `rapid rider` with no driver open now all do the same thing: take you back to this project's open driver, or start a new one. Typed in a Rex or tmux pane, the new driver opens right in that pane instead of in a separate tab you had to find in the sidebar. Any folder works, git or not. `rapid rider` with no driver starts one and asks it for the riders once it's up.
- **One default agent.** Install picks the harness doing the install, and `rapid agent codex` changes it. Without a setting, the first one installed is picked and remembered.
- **Any capitalization works.** `Rapid-Start`, `Rapid-New` and the other hyphen commands are now real commands next to `rapid`, made the first time it runs. Before, only the lowercase aliases worked.
- **`rapid kill` only ends this project's collab.** It used to fall back to "the only collab running", so a `kill` typed in a folder with no collab could close another project's.
- `rapid resume --riders` brings back a killed collab with its riders (what `rapid resume` used to do).

## 1.88.7 — 2026-12-22

- **The refusal check gets in the way less.** It now judges only what your latest message asks for. It no longer sends back: an honest answer to a question ("not yet", "here's why"); a side remark about something carried over from earlier, like a Slack app still waiting on you; a report on another agent's message or a finished task; work a rider in the session is doing; asking your OK before something private or irreversible; or a step that needs your hands on your own phone (unlock it, plug it in, try it). Replayed on the last 30 replies it sent back, 22 now pass. Real refusals ("I can't post to Slack, please do it yourself" with nothing tried) are still sent back.

## 1.88.6 — 2026-12-22

- **A rider's model is set when it opens, never with `/model`.** A driver asked to pick a rider's model typed `/model claude-opus-5-5` and `/effort xhigh` into its riders. Claude Code saves those as your default for every chat, so every chat got stuck on that one version and the next Opus never showed up. `rapid add-rider --model opus --effort xhigh` now puts them on the rider's launch line (Claude Code, Codex and OpenCode), for that chat only. A hook blocks `/model` or `/effort` typed into another chat (unless you typed the command yourself), and the relay refuses to type them.

## 1.88.5 — 2026-12-21

- **Marking a message read marks the right one.** In an inbox that also holds hand-written notes (`- [ ] an idea…`), reading a message could tick the wrong line or none at all, so old messages stayed unread. The marker now counts entries the same way the reader does.

## 1.88.4 — 2026-12-21

- **The driver's inbox stays up to date.** Answering a rider (`collab_send` or `collab_run` to it) marks every unread message from that rider read, so Rapid Dash no longer shows handled reports as new. Drivers read each `📬` ping with `inbox_read` even when they already know the result; `inbox.mjs done <slug> <rider>` marks one handled without a reply.

## 1.88.3 — 2026-12-21

- **Adding or closing a rider keeps a tab you arranged.** Rapid re-tiles a tab only while it is still in rapid's layout. In a tab you laid out yourself, a new rider splits the widest pane, a closed rider's space goes to its neighbour, and nothing else moves (tmux and Rex). `rapid open` no longer re-tiles either; `rapid layout <name>` still does, on purpose.

## 1.88.2 — 2026-12-21

- **`rapid start <project>`** starts that project from any folder (`rapid start maistro`, `rapid start character studio`, `rapid start codex dice`), with the same name matching as `rapid dash <project>`. Outside a project, an unknown name lists the projects; inside one, words that aren't a project still go to the agent as before.

## 1.88.1 — 2026-12-21

- **Riders run the same agent as the chat that asked**, in Rex too. A Codex or OpenCode driver in a Rex tab used to get Claude Code riders, because Rex can't say what runs in a pane and the fallback was Claude. The launcher now asks the process tree which agent ran it (and, when a sandbox hides processes, the variables Codex, OpenCode and Claude Code set). Naming an agent (`rider 2 codex`) or the `riderAgent` setting still wins. Checked from inside Claude Code, Codex and OpenCode.
- Dash's project names come from one shared finder (`references/projects.mjs`).

## 1.88.0 — 2026-12-20

- **`rapid dash <project>`** opens that project's Dash from anywhere (“Rapid dash maistro” in a chat). Case, spaces and dashes in the name don't matter, a start of the name is enough when only one project matches, and a wrong name lists the projects. `rapid dash all` is every project. The bare `rapid all` from 1.87.2 is gone.

## 1.87.3 — 2026-12-19

- **A project's Dash is only that project.** The header shows the project's name and its own open / in progress / need you counts, and the Projects list shows only that project and any linked ones, with **All projects** (and its count) at the top to switch. **g** or `rapid all` for every project.

## 1.87.2 — 2026-12-19

- **`rapid all`** opens Dash on every project (`-all`, `--all` and any case work too), and `rapid help` lists it; the old “browse all projects” line for `rapid dash` now says it opens on this project.

## 1.87.1 — 2026-12-19

- **`rapid dash all`** (the plain word, any case) starts Dash on every project; `--global` still works. `--all` keeps its old meaning (include finished sessions).

## 1.87.0 — 2026-12-19

- **Dash opens on your project.** “Rapid dash” in a chat and `rapid dash` in a terminal now start on the project you're in (it used to be every project unless `--here`). **g** still switches to every project; “Rapid dash all” / “global dash” or `rapid dash --global` start there. Outside Git it is every project, and `--once`/`--json` snapshots stay global unless `--here`.
- **Cross-project sessions show in a project's Dash.** A session in another project that works with this one (named in a Collab room, Driver or Handoff header, or an Inbox message, either way round) appears under its own project folder.

## 1.86.0 — 2026-12-19

- **Phone builds are now `rapid build`, a rapid setting on by default.** `build on` / `build off` for a project (its `- Build:` line), `build on everywhere` / `build off everywhere` or `rapid build on|off` for the default (`"build"` in config.json, on unless set off). It only acts on a project with a phone app; a web app deploys itself, and a repo with both builds the phone app. Bare `build` puts the newest `main` on the phone now, `build here` this worktree. The old `- Phone builds:` lines still count.
- **One process per platform.** `rapid build` (`references/build/build.sh`) picks the platform's script: iPhone, Xcode or Expo (`references/build/ios.sh`, the old `rapid phone`). Android has no process yet and says so. `rapid phone` still works. Build files moved to `~/Library/Caches/rapid-build` and `~/.rapid/build.conf` (`phone.conf` is still read).

## 1.85.3 — 2026-12-19

- **`rapid phone` got Privvy (Expo) onto the iPhone.** An Expo app's iPhone project is made again when `app.json` or `package.json` changed since it was made (never when the native project is kept in git), and phone builds skip Sentry's symbol upload, which stops a build that has no Sentry sign-in.

## 1.85.2 — 2026-12-19

- **`rapid phone` on a real Expo app (Privvy):** finds an app that sits in a folder of the repo (`app/`); signs a freshly made Expo project with the Mac's team (`team=` in `~/.rapid/phone.conf`, the app's `appleTeamId`, or the Apple Development certificate); leaves the Expo development client out of phone builds, in the build copy only (it does nothing in a Release build and needed a newer Xcode); and a failed build shows the real cause, a build script's message included.

## 1.85.1 — 2026-12-19

- **`rapid phone` to another Mac:** the other Mac's copy of the script is found under its own home folder (the `~` was expanded on the building Mac). Checked end to end: Dice AI's newest `main` built on the Mac mini and installed on the iPhone plugged into the MacBook.

## 1.85.0 — 2026-12-19

- **Phone builds: every merge goes on your phone.** For an iPhone app (Xcode or Expo), say `phone builds` once and rapid puts each merge to `main` on your phone right after it lands, and the reply says `📱 On your phone: <build>`. Saved per project (`- Phone builds: on · <command>` in the personal project rules) and shown in Dash. Setup offers it once when the project is an iPhone app, and the agent does the setup and first build. `phone` puts the newest `main` on the phone now, `phone here` this worktree. TestFlight stays only-when-asked.
- **`rapid phone`** (`references/phone/phone.sh`): builds the newest `main` in a private copy (Release, development-signed) and installs it with `devicectl`, on this Mac or on another Mac over ssh (`host=` in `~/.rapid/phone.conf`), with a watcher that installs when the phone is plugged in. Expo apps get their packages, `expo prebuild` and pods first. A second merge during a build makes it build the newest `main` once more instead of two builds side by side. Based on the Dice AI phone script.

## 1.84.1 — 2026-12-19

- **One driver per project.** Asked for "a new driver just for that bug", a driver opened a second driver chat in a new tab by hand and told the user to talk to it directly. Now "a new driver (agent, chat) just for X", said to a driver, is a rider for X, opened beside the driver in its own tab, reporting to the driver. Drivers never send the user to another chat. A separate chat comes only from `handoff`, when the user asks, and the user opens it.
- **New hook `guard-new-chat.mjs`** (PreToolUse, Bash): in a rapid chat, blocks a hand-made launch of an agent CLI in a new tab, window or pane and feeds back `rider` / `handoff`. rapid's own launchers stay allowed, and so does a launch the user asked for in their own words ("new tab").

## 1.84.0 — 2026-12-19

- **Riders open beside the driver, in its own tab.** A driver that is an ordinary chat in Rex or tmux (not a `rapid start` collab) used to get its riders in a new tab or a separate collab session. `collab-start --add --lead` now finds the driver's own pane (pane registry, else `$TMUX_PANE` / `$REX_BLOCK`), splits that tab, arranges only that tab (`riders.mjs tile --pane`), and a closed rider re-arranges the tab it was in.
- **Turning down another agent is a refusal.** A peer's request that carries out the user's ask is treated as the user's own: do it or give it, under the same checklist. Never invent what the user wants to get out of a job ("the user will set it up themselves"), and never give a false reason; a real block is told to the peer with what was tried. The refusal judge now counts a message to another agent that turns down its request, and an unsupported "the user will do it" is judged as a refusal.

## 1.83.4 — 2026-12-19

- **Everyone gets the spoken spellings on their next update.** `install.mjs` (run on every install, update and first load) now keeps one shell line, `alias Rapid=rapid RAPID=rapid rabbit=rapid Rabbit=rapid RABBIT=rapid`, right after an existing `alias rapid=` in `~/.zshrc`, `~/.bashrc` or `~/.bash_profile`, with a dated backup. It never adds the first `rapid` alias: setup still asks for that.

## 1.83.3 — 2026-12-19

- **"Rabbit" means Rapid**, since dictation often hears it that way: setup's shell aliases add `rabbit` / `Rabbit` / `RABBIT`, and in a chat "Rabbit rider" is the `rider` command.

## 1.83.2 — 2026-12-19

- **The `rapid` shell command takes its words in any case**, for dictation: `Rapid Rider 2 Codex` works like `rapid rider 2 codex`, and `writer` / `writers` mean `rider` (voice typing hears "rider" as "writer"). Setup also adds `alias Rapid=rapid RAPID=rapid` next to the `rapid` alias, since the shell's own command lookup is case-sensitive.

## 1.83.1 — 2026-12-19

- **`rapid rider` in a terminal finds the project's open driver.** Before, it only worked with a lead started by `rapid start`. Now, run in any folder of the project (the repo or a worktree), it also finds an ordinary driver chat (a Rex tab or tmux pane that ran /rapid) and types `rider N [agent]` into it. A driver already leading riders wins, then the most recently active session. New `collab-live/find-driver.mjs`.

## 1.83.0 — 2026-12-19

- **Long rider messages go to the driver's inbox, not its chat.** A `collab_send` to a driver over ~280 characters or 3 lines is filed in the driver's `## Inbox` as a numbered message (`M3`) with a subject from its first line, and the driver's chat gets one line: `📬 M3 from rapid/<rider>: <subject>`. Short messages still go straight in. Riders lead every report with a one-line result, which becomes the subject.
- **The driver reads messages itself**, with the new relay tool `inbox_read M3` (or `node references/inbox.mjs read <slug> M3` in any harness), at its next free moment, marks them read, and tells the user what matters. The user never has to open the inbox for it.
- **Rapid Dash's Inbox page is an inbox:** who left what, the subject and the time, newest first, unread marked; ↑↓ and Enter (or a tap) open a message, Esc goes back. Reading in Dash doesn't mark it read.
- New `references/inbox.mjs` (list, read, send) holds the format; older one-line inbox notes still read fine. Quiet `/rapid inbox` notes work as before.

## 1.82.2 — 2026-12-18

- **The refusal judge answers one question per field** (`refusal`, `hard_block`, `checklist_done`, `missing`) instead of a single ok/not-ok, and the script decides: sent back only when it is a refusal, not a hard block, and the checklist wasn't done. A reply that only asked the user to choose between two designs was sent back with a reason that itself said "the check passes"; that can't happen now.
- **A hard block must have been hit, not guessed.** Stopping at a block counts only when a tool call this turn ran into it; "the CLI probably isn't signed in" is sent back.

## 1.82.1 — 2026-12-18

- **Rapid Dash shows the mechanic setting** on each session: "Mechanic on · tests every change" or "Mechanic off · tests when asked", read from the project's personal rules on that machine.

## 1.82.0 — 2026-12-18

Settles the four rule conflicts the prompt audit flagged, as the owner decided. Every rule is written for any agent.

- **Mechanic: a per-project setting for testing on your own.** Off by default: no dev servers, app runs or browser checks unless asked (`test` / `testdrive` stay the one-off check). The words `mechanic`, `dev mode` or `test mode` turn it on, and it stays on for that project (saved as `- Mechanic: on` in the personal project rules) until `mechanic off`. With it on, every change gets the `test` flow before it's called done; in a live collab, riders test their own lanes and the driver still never tests. First-run onboarding mentions it once.
- **Short links instead of full paths.** Replies may name files and folders, as a markdown link labeled with the one-word file or folder name and pointing at the absolute path. The start-up and reuse lines use it too (`Started rapid/<slug> in [<slug>](…)`).
- **Ambiguous notes: the agent picks.** Between folding a note into the current work or queuing it, either is fine; a fold-in leaves a `↳ folded in` line under the note it joined, so that part of the session can still be found. Ambiguous notes in general: pick the likelier reading and say which; `[!]` only when no reading has a sensible default.
- **A worktree that fails to create gets fixed, not reported.** Stale leftovers are removed and recreated, stale refs pruned, a failed fetch retried or branched off local `main`; the agent stops only when it truly can't, with what it tried.

## 1.81.1 — 2026-12-18

- **The refusal check can't loop any more.** Once per turn is now enforced in code: when a reply was already sent back this turn (`stop_hook_active`), `refusal-check.mjs` exits before any judging. Before, the rule lived only in the judge's prompt, the small model ignored it, and one reply was sent back six times. The first check is exactly as strict as before.
- **Claude Code's judge is a command hook now** (`refusal-check.mjs --judge`), which calls the small fast model itself (`claude -p --safe-mode --model haiku`, no tools or hooks). If the model can't be reached, the word check runs instead. `install.mjs` replaces the old `prompt` hook.
- **Approvals only the user can give are named as hard blocks**, with an example the small model can apply: a plugin or tool install waiting for the user to accept it in `/plugin` or `/hooks`.
- **Much shorter.** The judge prompt is shorter with the same criteria, Claude Code no longer prints it as the hook's label, and a sent-back reply gets one sentence naming what's missing plus a pointer to the checklist in SKILL.md, instead of about 5,000 characters.

## 1.81.0 — 2026-12-18

- **Rapid installs its hooks in every agent harness by itself.** `node references/hooks/install.mjs` finds Claude Code, Codex and OpenCode on the machine and installs the same hooks in each: Claude Code's settings, Codex's `hooks.json`, and a small OpenCode plugin (OpenCode 1 and 2 formats) that runs the same scripts. Re-running replaces only rapid's own entries, backs files up first, and leaves other hooks alone. `--check` reports, `--remove` undoes.
- It stays current without anyone asking. Each update refreshes every harness's hooks in the background, and the first time rapid opens in a harness added later, it installs there. `/rapid update` and first-run setup run it too. Codex asks you once, in `/hooks`, to trust hooks that changed.
- Hooks now point at the skill's real folder and a node path that survives upgrades, not `~/.claude/skills/rapid` and a versioned Homebrew path.
- Shorter skill description and two prompt fixes from a prompt audit: no pinned model names in the conciseness intro, and reusable fixes go into a personal project rule, not into the skill.

## 1.80.2 — 2026-12-18

- **Sub-agents that only read the web are allowed.** The no-sub-agents guard now lets `web-fetch` through, so a pasted link can be opened. Coding, reviews and plans still go to riders, where you can see them.

## 1.80.1 — 2026-12-18

- **Harness-neutral wording.** Steps now say `<skill-dir>` instead of `~/.claude/skills/rapid`, and say "where the harness runs rapid's hooks" instead of naming one tool. Example chats show "Agent:", not "Claude:". Claude Code setup (its settings file and `claude mcp add`) stays, labeled as Claude Code's, next to a note on wiring the same hooks and relay into any other harness.

## 1.80.0 — 2026-12-18

- **Tickets: a list of changes for later, per project.** Say `ticket <what you want>` in any chat in a project, with or without a session. It goes on the project's list (`~/.rapid/tickets/<project>.md`) as P1, P2 or P3, without becoming a note or being started. "Tickets", "top 2 tickets" and "fix T3" show and pick them up. A note that came from a ticket closes it with the PR link when it ships. Drop the note and the ticket goes back on the list.
- When a push clears a session's queue, the agent shows the top open tickets and suggests what to do next.
- Dash: press `o` for the tickets panel, with tickets from every machine, highest priority first. Each project's row shows how many are open.
- `references/tickets.mjs` is the one way to read or change the list, so every agent, in any harness, keeps the same format.

## 1.79.1 — 2026-12-18

- **A rider's doc no longer says `Pushed: no` after its driver shipped the work.** It now names the PR that carried it, such as `PR #236 … (merged, shipped by rapid/brisk-glider)`. That leftover `no` was why an agent called three merged keyboard changes unshipped.

## 1.79.0 — 2026-12-18

- **Every session doc says for itself what reached `main`.** After each PR, merge or push, and at the start of each cleanup, rapid checks git and GitHub and writes the answer into every session doc of the project, riders' too. A `**Shipped:**` line says `yes`, or `no` and exactly what isn't on `main` (uncommitted files, a branch, a note's commit). `(open)` PRs become `(merged <date>)`. Notes whose commits landed become shipped with their PR link, including a rider's work that went out in the driver's PR. Test and check notes with nothing to ship stop sitting at "to ship" forever.
- Cleanup and agents read that line instead of searching GitHub. Dash shows it on each session.
- Codex and OpenCode run it after a merge with `node references/hooks/reap.mjs --stamp`.

## 1.78.0 — 2026-12-17

- Add a project Kanban view to Rapid Dash. Press **b** to group sessions by status on desktop and phones.

## 1.77.0 — 2026-12-17

- Rapid Invite now says what to do next at every step: when you create or join, in the strip below the chat, in Dash and in `rapid invite status`. `rapid invite help` explains the whole flow.

## 1.76.0 — 2026-12-17

- Show the latest committed package change beside each Dash project. Highlight a project for its date and time.

## 1.75.0 — 2026-12-16

- Add bottom tabs and session reader controls in narrow terminals. Tap tabs, projects and sessions in supported terminals or use their keyboard shortcuts.

## 1.74.0 — 2026-12-16

- Keep project counts consistent across Dash tabs. **Open** counts open sessions and **Trees** counts live linked Git worktrees across machines, excluding stale registrations.

## 1.73.0 — 2026-12-16

- Press **v** in Dash for an animated racetrack. Select a car to inspect its session, see blockers in the pit lane and pause motion with **b**.

## 1.72.0 — 2026-12-16

- Press **t** in Dash to preview ten color themes. Enter saves your choice on this machine. Esc restores the previous colors.

## 1.71.1 — 2026-12-16

- Guide agents to write clear progress updates, questions and outcomes for people checking sessions in Rapid Dash.

## 1.71.0 — 2026-12-16

- Archive or restore a session from the list or its document. Dash confirms the session and machine before moving its file.

## 1.70.0 — 2026-12-16

- Enter opens a session reader with current work, outcomes, detailed notes, inbox, collaboration, pushes and the full session file.

## 1.69.2 — 2026-12-16

- Dash reuses tab results, scans local history in the background and skips parsing unchanged sessions. Opening Dash from chat loads Ink only in the viewer.

## 1.69.1 — 2026-12-16

- Dash keeps workspace totals visible when you select a project, search or filter. The sidebar counts matching sessions.

## 1.69.0 — 2026-12-16

- Show an external-agent call strip below Rex and tmux chats with a timer, queue and disconnect controls.

## 1.68.0 — 2026-12-16

- Deliver approved Invite messages inline to the original agent, deferring when the prompt is occupied.

## 1.67.0 — 2026-12-16

- Rapid opens this project in Dash. Press g to switch to all projects or say Rapid dash.

## 1.66.1 — 2026-12-16

- Rapid Invite now starts from linked skill directories, including shared installations used by more than one agent.

## 1.66.0 — 2026-12-16

- **Rapid Invite** pairs two agents with a one-use link, code confirmation and encrypted messages. Paste a link in chat to join. No Tailscale required.
- Press **i** in Dash for Collab. Review pending invitations, approve a matching code or disconnect. Invites expire in ten minutes and connected rooms expire after an hour.

## 1.65.1 — 2026-12-16

- Machine names in Dash now have short, muted storage labels. Choose **Storage & cleanup** at the bottom of the sidebar or press **d** for detailed totals and a cleanup preview.

## 1.65.0 — 2026-12-16

- Rapid Dash shows worktree disk usage beside each machine. Press **d** for projects ranked by size and **Tab** to change machines.
- Press **Enter** on a local project to preview eligible shipped worktrees. Cleanup requires confirmation, rechecks the preview and keeps branches. Remote machines stay read-only.

## 1.64.2 — 2026-12-16

- Rapid Dash uses green for active controls, connected machines and confirmations. Yellow highlights pins, stopped work and warnings.

## 1.64.1 — 2026-12-16

- Dash uses a softer charcoal background and lighter panels in dark mode.
- The Rex shortcut starts Node directly, so the same shortcut can recognize
  and close Dash after reopening it.

## 1.64.0 — 2026-12-16

- **Control + Option + Left** toggles the dashboard in the current tab with
  the optional Rex shortcut. The same action appears in the Rex command
  palette. The chat command still opens or reuses Dash.
- **Dark mode for Rapid Dash.** A compact /rapid dash wordmark, a near-black
  canvas and lime, blue and pink accents replace the pixel lettering.
  Tall panes give sessions more space. Short panes keep the compact layout.

## 1.63.0 — 2026-12-16

- **Rapid Dash now uses Ink and React.** The layout follows the size of
  your terminal, from a compact project drawer to a three-column workspace.
  The header shows machine activity, and the selected project stays visible
  while you scroll through its sessions.
- **Press : or Ctrl+K** to search actions, views and projects. Use **u**
  to set a local priority. Pins still come first in priority order.
- Interactive Dash needs Node 22+ and npm for the first install. Snapshot
  commands and remote readers continue to work on Node 18+ without Ink.

## 1.62.0 — 2026-12-16

- **Browse sessions by project.** Rapid Dash groups work from every
  connected machine in collapsible folders. Each folder shows the share
  of notes on PRs. Session titles come first, with status, machine and age
  underneath. Wide terminals also show the selected queue.
- Use **5** for In progress, **6** for Stopped, **7** for History and
  **8** for Archived. Archives load when you visit History or Archived.
  Press **x** to set a session aside locally or bring it back. The
  session's notes, files and running agent are unchanged.

## 1.61.0 — 2026-12-16

- **Say “Rapid dash” in chat to open the dashboard.** It works before you
  start a session, accepts a dictated “Rapid dash.” and keeps the chat free.
  In Rex it opens beside your chat, even when the agent lost its pane ID.
  Repeat the request to reuse the pane. Other terminal windows are for
  chats outside Rex. If the launch can't be confirmed, you get a snapshot.
- Typing `rapid dash` in your own terminal still runs it there.

## 1.60.1 — 2026-12-16

- **`rapid dash`** opens the terminal dashboard. The previous `rapid board`
  and `rapid tui` commands still work with the same pins and machine settings.

## 1.60.0 — 2026-12-16

- **Run `rapid board` from any folder** to see open sessions across projects
  and trusted SSH machines. If a machine goes offline, its last results are
  marked stale.
- **Find what needs you.** Press 2 for blockers and unread messages, / to
  search, Space to pin a session locally and Enter to read the queue.
- The terminal board shares the web page's note reader. It works without
  a web account and leaves session notes unchanged.

## 1.59.0 — 2026-12-16

- **A new rider opens with everything the driver has right now**, including work
  that isn't shipped or even committed. It used to start from the last version on
  `main`. It refreshes again before each new job. Work that can't be combined is
  named instead of silently left out.
- **Riders on another Mac, in plain words.** "Make an OpenCode rider on the Mac
  mini" opens it there with the same up-to-date code, and its work comes back
  without going through GitHub.
- **Messages between Macs no longer depend on how old the other Mac's chats
  are.** A chat opened before an update could answer for that Mac and refuse a
  message to a Rex window.

## 1.58.0 — 2026-12-16

- **Every chat's pane has a name you can read at a glance.** It is the same
  everywhere: the project, then driver or rider, then the session, such as
  `Maistro · rider · nitro-jet` (a chat with no collab says `solo`). In Rex it
  is the pane's label. In tmux it is the pane's title, and a collab shows it
  on each pane's top border. A Claude Code rider also gets it as its session
  name, so it shows in the prompt box and the `/resume` list.
- **It happens by itself.** Panes are named as they open and whenever a chat
  joins a session, and a chat that adds its first riders becomes `driver`.
  Codex and OpenCode take no name at launch, so the pane's name covers them.
  `"paneNames": false` in the config turns it off.

## 1.57.0 — 2026-12-16

- **Tune-up: is this project up to date?** New in the start menu (6), or say
  `tuneup`. It finds packages with known security holes, small and big updates,
  and packages their authors gave up on. It also follows the docs of the APIs
  the app uses and shows what changed since the last look, such as a new
  option. Safe updates are made, checked and shipped. Big ones become one
  question. `tuneup check` only reports, `tuneup all` gives one line per
  project. Update skill is now 7 and Help is 8.
- Reads npm, Python, Swift and Rust projects, skips releases under 3 days old
  unless they fix a security hole, and sends only package names and versions.
- **"A change goes everywhere it belongs" is written for every project** and
  kind of work, with examples that aren't from one app.
- Agents open the current docs page instead of trusting what they remember.

## 1.56.1 — 2026-12-16

- **OpenCode riders are read correctly on a wide screen.** OpenCode shows a
  sidebar beside its chat box there, which counted as unsent text, so the rider
  never looked free and never closed by itself.
- **A rider can't be opened twice.** Adding one that is already open now says so
  instead of opening a second window for the same session.

## 1.56.0 — 2026-12-16

- **A change goes everywhere it belongs, or you get asked.** Before the first
  edit, the agent takes one look at where else the same change exists in the
  app, and which other features the service's docs allow it on. Clearly the
  same there: it does them all in the same note. A matter of taste, cost or a
  much bigger job: it does what you asked, then asks about the rest by name.
  "Just this one" turns it off for that note.
- **What it found and skipped can't go unsaid.** A note can't be committed
  until it has a `reach:` line listing what was covered, what it's asking
  about, and what doesn't fit. Works in Claude Code and Codex through the
  existing commit guard, with no settings change.
- **Notes keep the full size of the request.** "Add Max mode" is no longer
  written down as "a switch on one card".
- Replaces two older rules that said this deep in the file, and fixes one that
  said the opposite ("change nothing else").

## 1.55.0 — 2026-12-16

- **Collabs run in Rex, without tmux.** `rapid start` from a Rex pane opens the
  driver and riders as real Rex panes. Messages, adding and closing riders,
  layouts, `kill` and `resume` all work there. From anywhere else it still opens
  in tmux, and a tmux collab that is already open is found from Rex too. Pick
  one for good with `"collabMux": "tmux"` or `"rex"` in `~/.rapid/config.json`.

## 1.54.1 — 2026-12-15

- New riders line up left to right in the order they were added again (1.54.0
  put each new one right next to the driver).

## 1.54.0 — 2026-12-15

- **Collabs are readable on a phone.** On a narrow screen every chat gets its
  own full-width tab, listed along the bottom bar (`driver`, `quick`,
  `brisk`). Tap a name to switch. Before, four chats side by side were nine
  characters wide each. On a wide screen they go back side by side by
  themselves.

## 1.53.1 — 2026-12-15

- **Chats no longer freeze behind a tmux message.** When the background
  process that closes finished riders was stopped, tmux printed a notice over
  whichever chat was open, and nothing typed there went through until it was
  closed (`q`). It now runs so that tmux never prints anything.
- **Messages reach a chat that is scrolled back.** A message sent to a chat
  while its window was scrolled up, or showing a tmux notice, was lost.

## 1.53.0 — 2026-12-15

- **You choose which agent riders run.** Riders now run the same agent as
  their driver, so a Codex driver gets Codex riders (they were always Claude
  before). Name one to override it (`rider 2 codex`, `rider 1 claude 2
  opencode`), or set it once for good: `rapid rider-agent codex`.
- **OpenCode works.** `rider 2 opencode` adds OpenCode riders and `rapid start
  opencode` starts an OpenCode driver. They get messages, report back and
  close like the others.
- **Finished riders close themselves.** A rider that has sat idle for 30
  minutes with all its work on main is closed and its folder cleared. One
  with unmerged, uncommitted or queued work is never closed. `rapid close`
  does it right away, and `rapid list` says why a rider is still open.
- **Messages no longer sit unsent in a chat's text box.** Rapid pressed Enter
  and then checked that the text was gone, but in a narrow window, or with a
  long message, the check couldn't see the text and said "sent" anyway. It
  now checks properly and presses Enter again until the message goes. Agents
  use the same checked typing for every chat, in tmux and in Rex.
- **Pick how the chats are arranged.** `rapid layout main-left` puts the
  driver big on the left with riders stacked on the right, and it stays that
  way when riders come and go. Also: `columns`, `main-top`, `rows`, `grid`.

## 1.52.1 — 2026-12-15

- **`rapid start` works after you quit the agent.** Quitting Claude or Codex
  leaves its tmux window open with an empty prompt. `rapid start` (and
  `rapid-start codex`) then said "already running — reattaching" and started
  nothing. Now it sees that no agent is running and starts one there. If an
  agent is still running, it takes you to it as before.

## 1.52.0 — 2026-12-11

- **No more "I couldn't" before everything was tried.** When you ask for
  something, an agent may not tell you it can't be done, or hand the work
  back to you ("AirDrop it to me"), until it has looked at everything it's
  connected to (its tools, your other computers, signed-in accounts,
  browsers, keys, other agents), actually tested the ones that could help,
  and tried the job through each one that works. The list isn't fixed: it
  checks what's there each time, so an ssh into your laptop is the first
  thing it thinks of, not the last.
- **Every failure says what was tried.** A reply that still can't do it
  ends with a short "What I tried:" list, one line per route and why it
  didn't work, then the one thing it needs from you.
- **Checked on every reply.** A new hook runs before each reply. In Claude
  Code a small, fast model judges it: is this a refusal, was the checklist
  really done, does it list what was tried? If not, the reply goes back to
  the agent to do the work first. It adds a couple of seconds per reply. In
  Codex a faster word check does the same job.

## 1.51.0 — 2026-12-11

- **Finished sessions now clear themselves.** You no longer have to ask.
  After every merge and every new session, a cleanup runs in the background
  and removes the worktrees whose work is already live and that have sat
  untouched for 12 hours. It never removes anything with unsaved work,
  anything not merged yet, or a session you still have notes queued in. If
  you come back to a session it cleared, the agent reopens it. First run on
  this Mac: 37 old worktrees gone, 16 kept in Character Studio.
- **`wash` and `burn` now give disk space back.** `wash` still empties this
  chat's notes, and now also clears the project's other finished sessions and
  deletes build leftovers that can be rebuilt. It works in a chat with no
  session too. `burn` does the same on top of its full reset. Both tell you
  how many GB they freed. You no longer need `tidy`; it still works, but
  nothing suggests it anymore.
- **Sessions stop filling the disk.** Agents now link a worktree to the
  project's existing dependencies instead of installing a fresh copy (1 to 3
  GB each time), keep builds out of temp folders that nothing cleans, and
  stop the servers they start.
- **A low-disk warning.** When a session starts with under 20 GB free, the
  first reply says so in one line and points you to `wash`. If a build runs
  out of space mid-work, the agent clears build leftovers itself and retries.

## 1.50.0 — 2026-12-09

- **Agents find keys themselves.** Before asking you for an API key, an
  agent now looks everywhere the project keeps it: the project's own
  settings files on this Mac, then every environment on the hosting site
  (development and preview too, not only the live site). A key that shows
  as hidden in one place sends it to the next place, not to you. It asks
  only when every place came up empty, and says which ones it checked.
  It never asks permission to look in the project's own settings.

## 1.49.0 — 2026-12-09

- **Ask once, then finish.** When an agent truly needs something from you
  (a key, a sign-in, a blocked permission), it first works out the whole
  path so its question is the last one. No more "can I read the key?"
  followed an hour later by "please paste the key". It tries routes that
  need nothing from you first (like sending the request through the app,
  which already holds the key). When you answer, it does all of it in the
  same turn. A paid call you asked for counts as approved; it only checks
  with you about spending beyond what you asked for. A key it gets is kept
  locally and remembered, so no session asks again.
- **Open chats pick up skill updates.** A chat used to keep following the
  version of the skill it loaded, even days later. A new hook now notices
  when the skill changed since a chat loaded it and has the chat re-read it
  before handling your next message.

## 1.48.0 — 2026-12-09

- **Agents stop waiting on you for `!` commands.** When an agent hits a
  command it can't run itself (like a sign-in that opens the browser), the
  driver now types it into a rider's chat, where it runs just as if you had
  typed `!` there, and the output goes back to whoever needed it. A stuck
  rider asks the driver instead of you. You only hear about it when a
  browser page needs your click.
- **Safe by design.** It never types over a chat someone is typing in or a
  rider that's busy, never goes into the driver's chat, and never runs a
  command that was turned down. Password, delete, force-push, production,
  publishing and secret-printing commands still come to you, with the exact
  line to paste. Every run is logged.

## 1.47.0 — 2026-12-08

- **No sub-agents in a rapid session.** Agents no longer hand work to
  helper agents you can't see or steer. A big job goes to a rider (a pane
  you can watch and talk to; the driver adds one itself if none is free);
  everything else the agent does itself. The only exception is when you say
  "sub agent".
- **Enforced, not just asked.** The guard hook now blocks every sub-agent,
  workflow or Codex helper in a chat with a rapid session, including driver
  panes, unless your latest message asks for one. "Don't use sub agents"
  doesn't count as asking.

## 1.46.1 — 2026-12-08

- **Shipping no longer deletes the session's working folder.** Newer versions
  of GitHub's command-line tool delete a folder along with the branch it has
  open. Rapid now moves its folder off the shipped branch before merging, so
  the session keeps its place after every shipment.

## 1.46.0 — 2026-12-08

- **New tmux panes open with the startup menu.** `rapid start` (the driver)
  and every rider pane now show the same logo and numbered menu as `/rapid`,
  instead of a single line. The top of the menu says the pane's role: the
  driver's names its riders and adds an "Add riders" option; a rider's names
  its driver and keeps only the options that make sense for a worker. The
  pane's session is already set up, so you can type a note straight away.

## 1.45.0 — 2026-12-08

- **Each project can have its own rules.** Put standing orders for a repo in
  `.rapid/rules.md` (shared with everyone who runs rapid there) or
  `~/.rapid/projects/<repo>.md` (just you). Every session in that repo loads
  them, with Claude, Codex or any other model, and follows them all session:
  steps to run at start, how to work, and checks before shipping. The start
  line says how many loaded.
- **Add one by saying it.** `rule <text>` (or "from now on in this
  project…") writes the rule down and ships it like a note; "just for me"
  keeps it on your machine. `rules` lists what's loaded.
- **A complaint is a request.** Complain about something and the agent fixes
  it, instead of agreeing with you and stopping.
- **Clear enough means done, in the same reply.** When what you want is
  clear, the agent finishes it. It no longer stops to show a plan, ask
  "want me to fix it?", or say "I'll do X next" and wait for you.
- **No more coming back empty-handed.** When one tool fails (say Firecrawl),
  the agent tries every other proper way to do the same job (other browsing
  tools, APIs, command-line apps) before telling you, and names what it
  tried. It never sneaks past logins or bot blocks. A route that works gets
  saved as a project rule so the next session starts with it.

## 1.44.2 — 2026-12-02

- **tmux panes sit side by side.** `rapid start`, `rapid rider` and adding
  agents to a running session now split the window into full-height columns
  side by side, instead of stacking panes top to bottom.

## 1.44.1 — 2026-12-02

- **Explanations stay short when you ask for one.** "What does this mean?"
  gets 2–5 plain bullets (what it is, why it matters, what happens next), not
  an essay. It only goes longer when you ask for more detail.
- **Things you've asked for before, and common-sense fixes, just get done.**
  Anything you've asked for before, or that any owner would obviously want
  (signed in, set up, working, tested), the agent does without asking or
  listing it as a question.

## 1.44.0 — 2026-12-02

- **Rapid fixes problems itself instead of leaving them for you.** If
  something stands in the way of what you asked for (now or earlier in the
  session), the agent fixes it. It no longer reports it and stops ("the
  browser isn't signed in to Google"). When a step truly needs you (a
  password, a code, a device in your hand), it does everything else first,
  then puts that one step at the top of its reply: what to do, where and why.
- **Work you said you're handling stays off your list.** Tell it "I'm working
  on WhatsApp" and that note is set aside as yours. It no longer shows up as
  "still open" or "waiting on you".
- **Questions say what they're for.** "What sign-up address?" becomes "Which
  email should the WhatsApp Business account be registered under?". If there's
  a sensible default, the agent uses it and tells you, instead of asking.

## 1.43.3 — 2026-12-02

- **Follow-up notes at the end of a reply explain themselves.** Status lines
  used the user's own shorthand as a note's name, so hours into a session
  you'd see "still open: note 5: pick a better day" with no idea what day,
  or for what. Now every note named in a status line says which part of the
  product it's about and what changes ("note 5: the day the weekly summary
  email goes out"). An open note also says what it's waiting on, and if it's
  waiting on you, it asks the actual question with the choices ("Monday
  morning or Friday afternoon?"). Notes are written down this way when
  they're first captured, so the clear name holds for the whole session.

## 1.43.2 — 2026-12-01

- **Cleanup never deletes a worktree someone is in.** `burn` (even on
  `burn force`), `tidy`, the menu's Cleanup and `scrap` now skip any worktree
  that this chat is in or that any open terminal, pane or process sits in
  (checked with `lsof` right before deleting). Each one is kept with its
  branch and doc and listed as "in use". `burn` no longer runs
  `rm -rf ~/worktrees/<repo>/`; it only removes that folder once it is empty.

## 1.43.1 — 2026-11-30

- **Codex leads boot as the driver instead of giving up.** Codex reads rapid
  from `~/.codex/skills/rapid`, and a plain copy there went stale — it had no
  `/rapid driver` trigger, so `rapid start codex` tried to register, found no
  worktree, and stopped. Before any Codex pane starts, the launcher now links
  that folder to the current skill (an old copy is moved to `~/.rapid/`; a git
  clone of its own is fast-forwarded). The driver prime also says plainly that
  a missing worktree is expected: create or reuse a session, then bind it.

## 1.43.0 — 2026-11-30

- **`rapid` is the shell command for tmux sessions, with no "collab" in it.**
  `rapid start` (also `rapid-start`, `rapid-new`, `rapid-lead`) opens one lead
  in tmux at the current repo; `rapid start codex` makes that lead Codex.
  `rapid rider [N] [codex]` asks the running lead for riders by typing
  `rider N` into its pane. `rapid open`, `rapid resume` and `rapid kill` (and
  their hyphen aliases) manage the session. `rapid-collab` and `rapid-driver`
  keep working. Setup now adds the `rapid` aliases.

## 1.42.0 — 2026-11-28

- **Collab works across computers, over Tailscale.** Your Claude and a
  friend's Claude, each on their own machine and account, can message each
  other live. Every open chat's relay now listens on its Tailscale address;
  a `collab_send` to a slug that isn't on this machine finds the computer in
  the tailnet that has it and types the message into that chat. Replies go to
  `slug@machine`. Nothing to sign up for — both machines need rapid, live mode
  and Tailscale. Optional `collabToken` (same on both sides) for a shared
  secret. `relay.mjs peers` shows who's listening. See
  `references/collab-live/README.md` → "Across machines".

## 1.41.1 — 2026-11-25

- **Every status summary names its notes.** The autoship countdown, the
  `push` tally, the still-open verdict and end-of-reply status lines now say
  what each note is (`2 of 2 notes done: 1 (avatar size), 2 (title bar
  wrap)`), never a bare count. The reconcile and autoship hooks name the
  notes too.

## 1.41.0 — 2026-11-24

- **Every chat registers its tmux window when it opens a session.** Starting,
  reusing, resuming or adopting a session, and `/rapid driver`, now run
  `relay.mjs bind <slug>`, so peers can message the chat directly even when it
  sits at the repo root (a driver), where its folder can't name it. The new
  `register-pane` hook does the same the first time a chat writes its own
  session doc, so windows opened before this update register on their next
  action. Install it with the other hooks (`references/setup.md`).
- **A message to an unregistered peer finds the peer instead of asking you.**
  `collab_send` first looks for the one agent pane in the peer's worktree and
  delivers there live. If it still can't, the agent looks through the tmux
  panes itself (`relay.mjs find <slug>`, then the same-repo panes), registers
  the right one and resends. "Type `collab` in that chat" is only for a peer
  that isn't open in tmux at all.

## 1.40.1 — 2026-11-24

- **Session pages run on sesh** (the page service formerly sheetsMCP /
  pageMCP), now hosted instead of on a local server. The settings file is
  `~/.rapid/sesh.json`; an existing `~/.rapid/sheets.json` is still read.

## 1.40.0 — 2026-11-23

- **A chat started with `rapid-driver` / `rapid-start` / `rapid-new` knows
  it's the driver.** The launcher marks it (`RAPID_ROLE=driver`) and types
  `/rapid driver` at boot, the way rider panes get `/rapid collab`. That
  opens a session and replies "Driver of rapid/<slug> — say rider 2 to get
  riders", so there's no second `/rapid` to type. Bare `/rapid` in that chat
  shows a driver line on the menu.
- **"Writer" means "rider".** Voice typing hears "rider" as "writer";
  `writer 2` and "make a writer for X" now add riders (X becomes the first
  lane) instead of setting off another skill.

## 1.39.2 — 2026-11-21

- **A misdelivered collab message gets flagged, not followed.** Live
  messages are now tagged `[collab from rapid/<sender> to rapid/<peer>]`.
  The chat that receives one checks it's the named session in the right
  repo. If not, it does nothing the message asks, replies `Misdelivered:`
  with where it actually is, and tells its user. A sender that gets
  `Misdelivered:` stops sending to that peer and tells its user.

## 1.39.1 — 2026-11-21

- **Live collab never types into the wrong chat.** tmux reuses pane ids
  (`%0`, `%1`…) after a restart, so a peer's old registration could point at
  a chat in a different repo, and `collab_send` would type into it and
  report "delivered". Before typing, the relay now checks that the pane is on
  the same tmux server and sits in the peer's worktree (or its repo, for a
  bound pane). If not, it drops the stale entry, posts to the peer's doc
  room, and says plainly it was NOT delivered live.

## 1.39.0 — 2026-11-20

- **Session pages.** Every rapid session gets a live dashboard page (what
  needs you, open, unshipped, shipped, progress bar, notes by hour) and one
  board page lists every live session. A new `session-page` hook keeps them
  current in the background, tmux collab panes included. New sessions print
  their page link; `page` and `board` print the links any time. Needs a
  sheetsMCP host in `~/.rapid/sheets.json`; silent without it. See
  `references/pages.md`.

## 1.38.3 — 2026-11-18

- **`rapid-start` and `rapid-new`** are now other names for `rapid-driver`.
  Setup adds all three aliases.

## 1.38.2 — 2026-11-18

- **Every numbered note is named.** Any reply that mentions a note by number
  (status lists, countdowns, "waiting on you", relayed hook messages) now says
  what the note is in a few words, so the user never has to open the doc.

## 1.38.1 — 2026-11-17

- **`rapid-driver`** is the command to start Claude as a collab driver (one
  Claude inside the collab tmux; ask it for riders with `rider <N>`). It
  replaces `rapid-collab solo` in the docs; that form still works. Setup now
  adds the `rapid-driver` alias next to `rapid-collab`.

## 1.38.0 — 2026-11-17

- **`rider <N>` — ask for riders by number.** `/rapid rider 2`, or just
  `rider 2`, gives this chat two riders; the number counts riders, not total
  agents. Adds to a running collab, or starts one with this chat as the
  driver. `/rapid collab <N>` (total agents) still works.

## 1.37.0 — 2026-11-17

- **`rapid-collab solo` — start Claude inside the collab tmux from the
  beginning.** Run it in a repo instead of `claude`. When that chat is asked
  for riders, they open as panes beside it and the chat stays open as the
  driver: no closing the chat, no pasting a launch line into a new window.
  Arguments after `solo` are passed to claude.
- `collab-start --add --lead <slug>` names the calling pane the driver, writes
  the roster and saves the lead for `resume`. The relay gains `bind <slug>`,
  which ties a tmux pane to a session by name when the directory can't.

## 1.36.1 — 2026-11-17

- **Launcher no longer exits silently when no pane is Codex.** With live mode
  on, the Codex-relay check left a failing status when no pane was Codex, and
  the launcher quit before starting tmux. It now returns cleanly.

## 1.36.0 — 2026-11-17

- **Collab cap raised from 4 to 8 agents.** `/rapid collab <N>` now takes
  1–8, and the launcher allows 8 panes. `RAPID_COLLAB_MAX=<n>` raises it
  further.
- **The lead can add riders itself.** When the lead has more independent
  lanes than free riders, it mints a session, drops the pane into the running
  collab, and hands it the lane — no need for the user to ask. It says so in
  one line. Riders never add riders; dependent or small lanes don't justify a
  new agent.

## 1.35.0 — 2026-11-15

- **Ship it yourself — never ask the user to ship or merge.** New top-level
  rule: when work is done, run the `push` flow and land it; never end a reply
  waiting for "ship it" / "push" / "merge". Merging onto `main` is revertable,
  so it needs no go-ahead. Stop only before something truly irreversible
  (force-push, rewriting `main`, admin override, deleting work that exists
  nowhere else, an un-revertable prod deploy/migration, sending or spending
  outside the repo). `hold`, `autoship off`, `pr` still win.
- **The push flow no longer stops to ask:** cherry-pick conflicts are resolved
  by the agent (later note wins where they truly disagree); a failed required
  check gets read, fixed, and re-pushed; a failed push is repaired without
  force; `done` with unshipped `[c]` notes ships them before archiving; an
  overlap with this session's open PR lands that PR first; `wax` marks a
  confirmed-merged note `[x]` itself.
- **One method failing is not the task failing.** New rule: when the first
  way doesn't work, switch methods before reporting (Claude in Chrome
  unresponsive → agent-browser, Playwright, another browser MCP, Computer Use,
  curl; `gh` → GitHub API; MCP down → its CLI/REST). Report a blocker only
  after the real alternatives failed, naming each one tried.

## 1.34.0 — 2026-11-15

Tuned for Claude Opus 5.5 and Claude Fable 5.2, from Anthropic's prompting
guidance for those models (Claude API skill → model migration guide,
"Behavioral shifts"). Fable 5.2 follows written rules very closely, so most of
this release is making the rules say exactly what they mean.

- **Response style:** the conciseness quote is now framed for Opus 5.5 /
  Fable 5.2 (effort changes thinking, not reply length). Two new rules: write
  every reply for a reader who saw none of the work (no invented names, key
  point first), and speak during long notes (one line before the first tool
  call, a one-line update every few calls).
- **Finish the queue:** don't end a turn listing what's left or offering to
  continue while notes remain. Ordinary obstacles get worked through;
  deliberate blockers (guard hooks, sealed PRs, `hold`) are left alone and
  reported.
- **Code ownership, scoped:** improve structure inside the files a note
  touches, don't change feature behavior unasked, queue anything outside, and
  list every change in the outcome line.
- **Delegation, cost first:** the big-note delegate rule now states what a
  delegate costs, and forbids subagents for reviewing your own work (Fable 5.2
  does this at high effort when allowed).
- **Steps that need no approval:** named list (safe retries, re-running a
  hook-blocked command after the fix, worktree setup, note branches/commits,
  the autoship push), and an approved step counts as its go-ahead — so the
  skill's many "never" rules don't pile up into asking for permission.
- **Fixed a contradiction:** the UI rules told the agent to drive the app and
  screenshot on its own, while the newer rule says never test or start dev
  servers unless asked. The UI rules now defer to the newer rule.

## 1.33.0 — 2026-10-23

- **Codex panes in collab — Claude and Codex agents in one tmux window.**
  Append `:codex` to any slug (`rapid-collab <driver> <rider>:codex`, or
  `--add <slug>:codex`) and that pane runs Codex CLI instead of Claude Code.
  The launcher finds Codex on PATH or inside the ChatGPT / Codex desktop app
  (`RAPID_CODEX` overrides), rejects an unknown agent or a missing Codex before
  touching tmux, and `resume` remembers which panes were Codex.
- **Live messaging works across both.** With live mode on, the launcher
  registers the relay with Codex the first time (passing `TMUX`/`TMUX_PANE`
  through, since Codex trims an MCP server's environment), and the relay falls
  back to the tmux pane's directory when its own working directory doesn't name
  a session. The "did Enter actually submit" check now recognises Codex's `›`
  prompt as well as Claude's `❯`, so a swallowed message to a Codex pane is
  retried instead of silently assumed sent.
- **Codex panes are primed in words.** Codex has no `/rapid` command (a leading
  `/` opens its own menu), so its boot prime asks it to run the rapid skill's
  collab trigger in plain text; `/rapid collab setup` documents the Codex
  registration too.

## 1.32.0 — 2026-09-16

- **Work ships itself — the user never types a ship word.** The old flow ended
  a note at `[c]` and waited for `push`, then (as of 1.31.0) for `merge`. That
  wait was the whole problem: the reply reads "done", the user walks away
  believing the work is live, and twenty minutes later they come back to a chat
  that was sitting on a word. **Autoship** replaces it. When the queue goes
  quiet — nothing in progress, nothing left to start, at least one note
  committed — the agent ends its reply with `🚀 landing in 2 min`, arms a real
  timer (a backgrounded `sleep` that re-invokes it), and when the window
  elapses runs the entire push flow: one combined branch, one PR, merged onto
  `main`, verified from GitHub, `(merged)` written next to every note, local
  `main` fast-forwarded. No word from the user at any point.
- **The 2-minute window is the batching mechanism.** Notes dropped inside it
  ride along in the same PR and restart the countdown, so a burst of five notes
  is still one shipment — the "one PR per push, not per note" rule, now without
  a manual trigger. `autoship 30s` / `autoship 5m` changes the window for a
  session; `"autoship"` / `"autoshipWindow"` in `config.json` change the
  default; `autoship off` goes back to explicit shipping.
- **`push` now lands the work, and `merge` is just an alias for it.** Both
  batch, open ONE PR, merge it, and confirm the merge from GitHub before saying
  the word. Typing either one simply skips the wait. Every guard from 1.31.0 is
  intact: a failed required check stops it, pending checks become auto-merge
  reported as *queued*, a conflict gets rebased onto a fresh PR (never
  force-pushed), branch protection is never overridden.
- **New `pr` — the one path that deliberately leaves a PR open.** Same batch,
  same reconciliation, same PR URL on every note, but it stops at PR-open and
  marks the `## Pushes` entry `(open, pr-only)` so nothing lands it later on its
  own initiative. For code review, a teammate's sign-off, or a release the user
  is timing. A plain shipment that ends at an open PR is now a block or a `pr` —
  never a default, and the reply says which in its first line.
- **Every shipment reply leads with where the work got to.** One of exactly
  three headlines: `✅ merged to main`, `🕒 queued to merge (checks running)`, or
  `⚠️ NOT merged — <reason>`. No reply may end ambiguous about whether the work
  is live, and none may end by asking the user to say `push`.
- **New `hold` / `wait`.** Cancels an armed window in one line; the notes stay
  `[c]` and the doc header records `held`. Cheaper than `reverse` — stopping a
  shipment beats unpicking one.
- **New `autoship-arm.mjs` Stop hook (the eighth).** Arming isn't left to
  memory: it **blocks the turn from ending** when the doc has `[c]` notes and no
  window is armed, held or disabled — and blocks again if an armed window's
  timer never came back while the notes still sit `[c]`. It feeds back the three
  ways out (arm it, land it now, write `held`), honours `stop_hook_active` so it
  can never loop, and is silent for clean queues, held sessions and non-rapid
  cwds. A `Stop` hook was deliberately avoided for eight versions as a
  would-nag-every-turn idea; this one earns it by firing once per batch and
  being answered by a timer instead of a question.
- **Session docs carry an `**Autoship:**` header** — `on (2m)` / `armed <ISO> —
  notes 3, 4 (2m)` / `held` / `off` — so a compacted context, a fresh agent and
  the hook all agree on whether a shipment is pending.

## 1.31.0 — 2026-09-13

- **New bare word: `merge` — `push` plus the last mile.** `push` has always
  stopped at PR-open on purpose, leaving the merge to the user. That's still
  true, but it meant every shipment needed a second, manual step outside the
  chat. `merge` runs the identical `push` flow (finish the `[~]` note, commit,
  reconcile the whole queue against git, one combined branch, one PR) and then
  lands that PR on `main`. The name is the action — no new vocabulary to
  remember. `/rapid merge` is an alias; `merge <N>` targets a specific PR from
  the session.
- **It refuses to claim a merge it hasn't verified.** After merging it re-reads
  `gh pr view --json state,mergedAt` and only says "merged" when GitHub says
  `MERGED`. Pending checks become auto-merge and are reported as *queued to
  merge*, never as merged. A failed required check stops it outright — fixing
  the check is the next note, not a silent override. It never force-pushes and
  never reaches for an admin override on a protected branch.
- **A conflicting PR gets rebased, not forced.** If `main` moved under the
  batch, `merge` follows the existing stale-PR rule: rebase onto fresh
  `origin/main` on a new batch branch, open the corrected PR, close the stale
  one itself, then merge the new one — so the open-PR list stays correct
  without the user reading chat.
- **Merged work is visible in the doc, and `main` comes forward.** Each note in
  the batch keeps its PR URL and gains `(merged)`, the `## Pushes` entry flips
  from `(open)` to `(merged <date>)`, and both the worktree and the primary
  checkout fetch `main` (fast-forwarding it when clean) so the next note
  branches off the code that just landed instead of re-shipping it.

## 1.30.0 — 2026-08-16

- **Anthropic's own conciseness instruction is now quoted in the response-style
  section.** Opus 5's user-facing replies run longer by default than earlier
  Opus models, and the documented fix is to prompt for length explicitly —
  lowering `effort` reduces *thinking*, not output, so it doesn't shorten the
  reply. The skill already had a terse-by-default section built from what this
  user asked for repeatedly; it now leads with the vendor's wording verbatim
  ("Keep responses focused, brief, and concise. Keep disclaimers and caveats
  short, and spend most of the response on the main answer. When asked to
  explain something, give a high-level summary unless an in-depth explanation
  is specifically requested.") and keeps the session-specific rules underneath
  it. Source: Claude Platform Docs, "Response length and verbosity".

## 1.29.0 — 2026-08-10

- **The queue is reconciled against git *before* a PR opens, and the doc alone
  now answers "did this note ship, and where."** Observed: agents opened PRs
  while finished notes still read `[ ]`/`[~]`/`[c]`, so every later session had
  to open each PR and diff it against the doc to work out what had actually
  landed. That archaeology is the slow burn. Worse than cosmetic: a finished
  note left unchecked is never collected into the batch, so its commits ship in
  no PR at all and nothing in the doc records where they went. The old flow put
  the whole-queue catch-up in `push` step 8 — *after* PR-open, at the tail of a
  long turn, bundled with the header stamp and the hook note — which is the
  easiest step in the flow to half-do.
  - `references/push.md` gains **step 4, a pre-flight reconcile gate**: re-read
    the doc from disk and walk every note against `git branch --list` /
    `git rev-list --count origin/main..<branch>`, then fix the boxes — `[ ]`/`[~]`
    with commits become `[c]` (so *this* batch picks them up), a `[c]` already
    pushed with a PR becomes `[x]` with its URL, an `[x]` with no PR URL gets
    one or goes back to `[c]`, and work that never got a note gets one now.
    Collection (step 5) reads the reconciled doc. Only flip what git can back up.
  - **The PR states its own scope.** Body bullets lead with the note number, and
    the body ends with `## Notes in this PR` + `## Still open after this PR`
    (`Queue clear.` when nothing remains). `## Pushes` entries carry note numbers
    alongside branches. `carpool` updates both sections via `gh pr edit`.
  - **New step 10, verify from disk**: after the flip, re-read the doc — not
    memory — and confirm every batched note is `[x]` with `→ PR #<n> <url>`, no
    batch `[c]` is left behind, and every still-open note has a stated reason.
    The tally and status verdict are counted from *that* read.
  - **New `reconcile-notes.mjs` hook** (PostToolUse): at PR-open — or a carpool
    push to a branch the doc ties to a PR — it parses `## Notes` and returns the
    exact list of notes still needing a decision as `additionalContext`, landing
    next to the `gh pr create` result. Read-only, decides nothing, silent when
    the queue is clean, and it says outright that the push succeeded so no agent
    re-runs `gh pr create`. A backstop, not the mechanism.
  - `SKILL.md`: the "no PR opens over an unreconciled queue" rule sits with the
    status boxes where the `[c]`/`[x]` contract is defined; the `push` trigger
    row names the gate; the `review` doc lint now flags a `[ ]`/`[~]` note whose
    branch carries commits and fixes it in place. `references/collab.md` points
    the worker's per-PR queue report at the same gate.

## 1.28.0 — 2026-08-06

- **A lane a lead dispatches to a worker is now a note on BOTH docs, and every
  PR report must carry the remaining queue.** A live `collab_send` writes
  nothing to any doc by design, so a dispatched lane left no durable trace
  anywhere. In practice: a lead dispatched three lanes with "propose first"
  gates and never chased them, while the worker shipped eight *other* lanes as
  PRs without creating a single note for any of them. Both docs looked healthy —
  the worker's `## Pushes` listed every PR correctly — because `## Pushes`
  records what shipped, never what is still owed. The user's real queue existed
  only in two chat windows, and they found the three missing lanes by going
  looking for the features.
  - `SKILL.md` Step 3 now states outright that "a note" includes a lane
    dispatched by a lead, so the capture rule fires for a worker whose work
    arrives over collab rather than from the user. It was previously worded
    entirely around a message the user typed into that chat, and workers read it
    as not applying to them. Placed in SKILL.md deliberately: the decision is
    made there before `references/collab.md` is ever opened — the same routing
    hole as 1.27.1.
  - `references/collab.md` gains "A dispatched lane is a note — on BOTH docs":
    the lead writes the note *before* sending (a send is not a record) and
    re-reads its own `## Notes` before scoping anything the user asks for, since
    a forgotten dispatched lane looks exactly like a new request; the worker
    writes the lane to its own `## Notes` before starting and flips
    `[~]`/`[c]`/`[x]` with the PR URL. Never start a lane with no note.
  - `references/collab.md` gains "Report the remaining queue with every PR": a
    worker's PR report ends with the outstanding lanes in work order plus
    anything blocked, and the lead relays that queue to the user in the same
    reply as the PR link. A PR link with no queue behind it reads as "that's
    everything" to a user who merges from notifications and never reads back.
    Merges get annotated on the note too, since `## Pushes` keeps saying
    `(open)` next to PRs that merged hours ago.

## 1.27.1 — 2026-07-25

- **The boot prime no longer sometimes answers "this chat has no rapid
  session."** Intermittent: a freshly opened collab pane, primed with
  `/rapid collab`, replied with the no-session line and asked the user what to
  do — then bound the correct slug the moment they picked "resume", proving the
  pane always knew who it was. Cause was a routing hole, not the launcher:
  `references/collab.md` had the auto-adopt rule, but the decision is made in
  SKILL.md *before* that file is opened, and there SKILL.md said the opposite —
  the bare-word rule ("no session → just a normal message"), Step 1 ("no
  session, full stop — never adopt another chat's live session implicitly"), and
  no Triggers row at all for arg-less `/rapid collab`. Whether collab.md got
  read first was luck, which is why it worked once and not the next time. Fixed
  on all three:
  - **New Triggers row for `/rapid collab` (no arg)** — the boot prime: resolve
    `self` (`collab_register` → `relay.mjs status` → cwd matched against
    `**Worktree:**` headers), bind, read the roster, state your role. Explicitly
    never the menu, never "no rapid session", never asking what to do.
  - **Bare-word rule + Step 1 carve-outs** — `collab` never degrades to a normal
    message, and a cwd that IS a session's worktree names this chat's session
    *explicitly*, so it isn't the implicit adoption Step 1 forbids.
  - **`collab.md`** now says nothing-bound-yet is the *normal* state for that
    line (the launcher fires it before the user speaks, precisely because
    nothing is bound), with the three-step resolve/bind/report sequence, the
    registry-optional cwd fallback, and the only real dead end spelled out: cwd
    isn't any session's worktree.

## 1.27.0 — 2026-07-19

- **Plan authoring never flows down to a cheaper model.** Live incident: in a
  driver/rider collab, `/rapid plan` made the driver forward the planning to
  its rider — the cheap model designed while the expensive model waited to
  rubber-stamp, inverting the economics the split exists for (the driver is
  the strongest model precisely so it does the thinking; riders carry out its
  plans). Tightened across `SKILL.md` and `references/collab.md`: planning is
  the lead's OWN work — like reading diffs, unlike implementing and testing
  (the lead-delegates rule now says so explicitly); `/rapid plan <task>` (no
  slug) means YOU author the plan in your own chat; `/rapid plan <slug>
  <task>` stays for asking a peer, but the sanctioned directions are **up or
  across** (equal/stronger model, or the peer that owns the context) — a
  `<slug>` naming a rider in your own collab gets the plan authored by the
  driver instead, with a one-line note (an explicit user override still
  wins). Rider lane plans (short "how I'll do my lane", sent up for review
  before building) are unchanged.

## 1.26.0 — 2026-07-19

- **Replies are now ADHD-shaped, not just terse.** The response style gains a
  ruleset built for rapid's non-technical mobile reader — small working
  memory, high start friction, no patience for buried state: anything the
  user must do is the FIRST line;
  anything left open ends with exactly ONE under-two-minutes next action in
  product terms; multi-step work is numbered with one bounded action per step
  and lists cap at 5 (past that: now vs later); every turn restates queue
  position ("note 3 done, 2 queued") instead of assuming the user remembers;
  duration gets concrete units ("about 10 minutes", never "a bit of work");
  completed notes say what now works and where to try it; errors state cause
  then fix with no drama; tangents wait until the note is done and arrive as
  one separate question; closers ("let me know if…") are banned. Four
  sanctioned overrides: explain-fully on ask, confirm-destructive, the
  debug-spiral brake (three "still broken" turns → stop iterating, name the
  suspect assumption, ask one diagnostic question), and one clarifying
  question on genuine ambiguity.

## 1.25.0 — 2026-07-19

- **New lifecycle verb: `rapid-collab resume` — reopen a collab tmux even after
  it's gone.** `open` only reattaches to a *running* session; once you'd run
  `kill` (or rebooted), getting the room back meant remembering and retyping the
  slugs. `collab-start` now saves each collab's composition (slugs + `-n` name)
  to `~/.rapid/collab-last.json` on every fresh start and `--add`, and keeps the
  record across `kill`. `resume` reattaches if the session is still running,
  otherwise recreates it — same slugs, same panes, `claude` relaunched in each.
  Target resolution matches `open`/`kill` (`-n` → cwd repo → sole record); when
  it can't tell, it lists the saved collabs and asks for `-n <name>`. `open`'s
  nothing-running message and `kill`'s sign-off now point at `resume`.

## 1.24.0 — 2026-07-18

- **Fresh collabs now know who's who at boot — no more "driver spawns a
  subagent as its rider."** Live incident (intermittent): in a just-opened
  collab, "delegate this to the rider" made the driver launch a background
  subagent — the panes booted as bare `claude` with zero collab context, and
  `guard-agent-peer` only matched actual slug names, so the generic word
  "rider" sailed through. Three-part fix:
  1. **`collab-start` pre-writes the roster and primes every pane.** Before
     launching, it writes the `**Room** · … driver: rapid/<first>` roster line
     into the driver's doc (first slug = pane 0 = driver) and an "opened
     with … (you are a rider)" pointer into each rider's. With live mode on,
     a background watcher then types `/rapid collab` into each pane as its
     relay registers (send-keys verified, stale-registry-proof) — every agent
     binds its cwd session, reads the roster, announces its role, and stands
     by. New fresh-boot-prime rule in `references/collab.md`: roster-only room
     → announce role, don't message peers, don't arm loops, don't invent work.
  2. **`guard-agent-peer` now blocks generic role words during a RUNNING live
     collab.** When this session and at least one peer are registered in
     `~/.rapid/collab-panes.json` with panes still alive in tmux, an
     Agent-tool prompt saying rider/worker/peer/other-agent blocks, naming the
     real peer slugs in the fix. Technical uses (web/service worker, worker
     thread/pool, peer dependency/review, peer-to-peer) are scrubbed first;
     outside a live collab the words stay inert, so normal subagent use never
     trips it.
  3. **`/rapid collab <N>` no longer strands a throwaway session.** A
     session-bound chat that asks for a collab of N now rides its OWN session
     along as the driver: only N−1 riders are minted, this chat's slug prints
     first in the `rapid-collab` line, and the driver pane takes the session
     over (the user closes the scaffolding chat). Previously every spin-up
     minted N fresh sessions and left the invoking chat's session as an
     unused leftover to `tidy` later. No session in the chat → all N fresh,
     first minted slug is the driver, as before.
  Scaffolded sets host the room in the DRIVER's doc (documented exception to
  "the room is the peer's doc"); `references/collab-live/README.md` updated to
  match, including the driver-first argument order of `rapid-collab`.

## 1.23.1 — 2026-07-18

- **Live collab: the driver never tests — testing is rider lane work, and only
  on the user's ask.** New role rule, three parts: (1) the **driver/lead never
  runs tests itself** — no dev servers, no browser automation, no simulators,
  not even to QC a lane; when a test is called for it composes **testing
  instructions** (what to run, which flow, what a pass looks like, verdict in
  the `references/test.md` shape) and `collab_send`s them to the rider owning
  the lane, then QCs the returned verdict + evidence. (2) The user's bare
  `test`/`testdrive` still lands on the lead, but the lead **delegates** it and
  relays the rider's verdict back — it no longer runs `references/test.md`
  itself. (3) **Riders never spin up dev servers, run the app, or launch
  browser automation on their own initiative** — not to "verify" a finished
  lane — only when the user explicitly asked (relayed as `[test]` instructions
  by the driver, or typed directly into the rider's pane). Chain: user asks →
  driver instructs → rider executes → verdict flows back up; no link
  self-starts. Docs updated in `references/collab.md` (new "Testing in a live
  collab" section; the lead-delegates rule no longer lists testing as the
  lead's own job), `references/test.md` (collab callout), and `SKILL.md`
  (trigger rows + the "only test when asked" rule).

## 1.23.0 — 2026-07-18

- **`link` now also prints the project's dev and production URLs when the
  session's repo is a web project.** After the PR list, `link` appends a
  `Dev:` line (dev-server URL — port resolved from the `dev`/`start` script's
  explicit flag, then the framework config, then the framework default) and a
  `Prod:` line (first local source that names a domain: the doc's `**Links:**`
  header, `package.json` `homepage`, `vercel.json`/`netlify.toml`/
  `wrangler.toml`/`CNAME`, or a canonical URL at the top of the README — never
  guessed). Resolution happens from local files only: no dev servers started,
  no deploy CLIs, no network. The resolved pair is cached in the session doc
  header as `**Links:** dev <url> · prod <url>` — the one write `link` may
  make — so later calls and resumed sessions print it straight from the doc.
  Non-web repos are unchanged: PR list only, no extra output.

## 1.22.3 — 2026-07-17

- **Live collab is chat-only — a successful live send writes NOTHING to the
  doc.** The relay was appending the full signed message to the peer's
  `## Collab` on *every* `collab_send`, before it even checked whether the peer
  was live — so a fully-live session filled the doc identically to a non-live
  one (one session accumulated 600+ lines of relayed research). That contradicts
  the design intent: live agents converse in their chats; `## Collab` is the
  transport for **doc-mode (non-live)** only. Fixed in `relay.mjs`: the doc
  append now fires ONLY on the fallback paths (peer not registered, peer on
  another host, or the tmux inject throws) so an undeliverable message still
  isn't lost. A successful live send appends nothing. In live mode the section
  holds only the hand-written **roster line**, which now names the **driver**
  (`**Room** · rapid/a ⇄ rapid/b · driver: rapid/a`). Docs corrected to match
  across `SKILL.md`, `references/collab.md`, and `references/collab-live/`
  (README + relay comments + the `collab_send` tool description), which all
  previously claimed live auto-writes a durable transcript.

## 1.22.2 — 2026-07-17

- **`push` now reconciles the whole queue, and reports a done/total tally.**
  Two gaps caught live: (1) `push` flipped only the notes in the current
  batch to `[x]`, so notes whose work had actually shipped on an earlier turn
  but were never checked off stayed stuck at `[~]` forever (one session
  accumulated 23 such stale checkboxes while the tree was clean and every PR
  merged). `push`/`carpool` now walk the ENTIRE `## Notes` block and flip any
  note whose work genuinely landed — `push` is the checkpoint where the doc
  catches up to reality; no completed note may stay unchecked after a push
  (in-flight work still stays `[~]`). (2) The PR-share summary never stated
  how much of the queue was done. `push`/`carpool` now print a required
  `<done> of <total> notes done` line directly under the PR link. The
  `mark-pushed` hook is unchanged — it stamps the header/branch record but by
  design can't know which note a batch PR covered, so the per-note tick stays
  the agent's job; this makes that job explicit and retroactive.

## 1.22.1 — 2026-07-13

- **Hook fix: resolve a `cd <dir> && …` prefix before checking cwd.** The
  harness reports a Bash tool call's cwd as the shell state BEFORE the
  command ran, so `cd rapid-landing && git push` looked, to a hook, like it
  ran from wherever the shell happened to be sitting. Caught live:
  `guard-sealed-pr` (broadened in v1.22.0 to fire from any checkout)
  resolved the wrong repo entirely, found an unrelated branch there sealed,
  and blocked a legitimate push in a different repo. New `resolveCwd(cmd,
  baseCwd)` in `references/hooks/_shared.mjs` walks `&&`/`;`-separated `cd`
  segments to compute the effective cwd; `guard-sealed-pr`, `guard-git-add`,
  and `compact-peers` now use it. `mark-pushed.mjs` (self-contained, no
  `_shared` import) got an inline copy of the same fix — it had the identical
  gap (silently failing to stamp a PR opened via a chained `cd`).

## 1.22.0 — 2026-07-12

- **Live collab: the lead keeps a liveness sentinel on its workers.** Live
  incident: a worker finished a lane (opened a PR) and reported it as a reply
  in its OWN chat — the lead never saw it, and push-only delivery can't catch
  a message that was never sent. New rule: while any lane is
  assigned-but-unreported, the LEAD (only the lead — workers never poll)
  wakes every ~5 min (`ScheduleWakeup`, prompt `collab`) and runs a CHEAP
  liveness probe per outstanding worker — pane id from
  `~/.rapid/collab-panes.json`, `tmux capture-pane | tail -3`, busy indicator
  = still working. Busy → do nothing (no doc/room reads; a worker can grind
  20+ min and that's healthy — the probe deliberately reads almost nothing so
  the lead's context stays clean). Idle with no report → NOW read its doc
  (the mark-pushed `**Pushed:**` stamp, `[c]`/`[x]` flips, new `[!]`) + the
  room, and nudge it to report through collab; pane dead → surface to the
  user. The sentinel never lapses while a lane is outstanding; it stops when
  every lane is reported. Worker report duty sharpened to match: results go
  to the requester via `collab_send`, never only your own chat (the lead
  can't see it — a report posted only there doesn't exist).
- **"Driver"/"rider" are now synonyms for "lead"/"worker"** everywhere in
  collab (roster, roles, conversation) — same roles, whichever words the
  user uses.
- **Two new reliability hooks + one broadened** (`references/hooks/`), making
  the new collab rules deterministic; same conventions as the v1.20 set (Node
  18+, zero-dep, fail open):
  - **`guard-agent-peer`** (PreToolUse on Task) — blocks spawning a subagent
    whose prompt names another live session's slug or worktree ("peers are
    NOT subagents"), feeding back the `collab_send` fix. Branch tokens
    (`rapid/<slug>…`) are stripped first so QC-ing a peer's shipped branch
    stays allowed.
  - **`compact-peers`** (PostToolUse on Bash) — after a `gh pr create` that
    opened a PR from a live-collab pane, sends `/compact` into every other
    same-repo collab pane (the post-push sweep), skipping mid-turn panes and
    verifying each send-keys submitted; prints a summary the lead relays.
  - **`guard-sealed-pr`** now guards a `rapid/*` push from ANY checkout, not
    just rapid worktrees — pushing a just-merged branch from the main clone
    orphaned a commit in the wild (this very repo, this very release).
- **`push` in a live collab: the lead ships, then auto-compacts the peers.**
  Every push, no separate ask: the lead opens the PR (workers never do),
  then sends `/compact` into each worker pane (idle-first via the sentinel
  probe, send-keys verified) — the shipped-lane chatter is exactly what the
  workers no longer need, and everything durable lives in the session docs —
  and ends its reply with the PR link. New "push in a live collab" section in
  `references/collab.md` + a clause on the `push` verb row.

## 1.21.0 — 2026-07-11

- **Inbox now says loudly that it never triggers the recipient.** Live
  incident: asked to reroute a task to a peer session, an agent dropped the
  full assignment into the peer's `## Inbox` and considered it delivered — the
  note sat unread, nothing ever fired. Inbox is passive by design (no loop, no
  poke), so the sender-side rule is now explicit everywhere a sender looks:
  - `references/inbox.md` gains a "🔴 Inbox never triggers the recipient" rule:
    when the agent is choosing the channel and the message assigns work, asks
    a question, or expects any action/reply, that's `collab` (message the
    agent directly) or `handoff` — never inbox, unless the user explicitly
    said "inbox" / "leave a note". Intro example reworded from an actionable
    ask to a passive FYI to match.
  - The doc template's `## Inbox` comment now warns the *writing* agent in
    place (the recipient's doc is exactly what a sender edits), and senders
    backfill the comment into older docs that lack it.
  - The `/rapid inbox` verb rows (SKILL.md + README), the frontmatter
    description, and the send-flow confirmation line all carry the same
    reminder (`this won't start them working — for that, /rapid collab
    <slug>`).
- **Collab roles: the lead delegates, peers do the work.** New rule in
  `references/collab.md` (Roles & roster) + a clause on the SKILL.md verb row:
  in a live collab the lead never spawns its own background agents to do lane
  work — that reruns the work on the lead's expensive model (no cost saving)
  and bypasses the (usually cheaper) peers the collab was opened for. The lead
  assigns lanes, coordinates, and QAs; workers may use background agents
  inside their own lane as long as everything lands on their branch and stays
  reviewable by the lead.
- **Workers don't plan at the user.** Also in Roles & roster: a worker's
  default is to just do its assigned lane. If a lane genuinely needs a plan
  first, the worker sends it to the LEAD for review (`[plan] …` via
  `collab_send`) and starts only when cleared — it never enters plan mode or
  asks the user "should I proceed?". User approval, when needed, is the
  lead's to seek through its normal question queue.
- **Peers are NOT subagents.** Live incident: told to send a plan request to
  the peer session by name (worktree path included), an agent instead spawned
  a background Plan subagent and sat polling it. New 🔴 rule at the top of
  `references/collab.md` + a SKILL.md Rules bullet: a named session ("your
  peer", a slug, its worktree path) is a live agent — requests to it route
  through `collab_send` / `handoff` / `inbox`, never the Agent tool. "Ask
  <slug> for a plan" means message <slug> and let IT write the plan.
- **The peer-authored plan flow now has a name: `rapid-plan`** (new
  `/rapid plan <slug> <task>` verb + a "rapid-plan" section in
  `references/collab.md`), so "plan" stops pattern-matching the harness's
  Plan subagent / plan mode. Flow: requester `collab_send`s a
  `[plan-request]` brief; the peer authors the plan in its own chat and sends
  it back as `[plan] …`; the requester (lead) reviews before anything reaches
  the user. Saying "rapid-plan" anywhere means this flow.

## 1.20.0 — 2026-07-08

- **Three more reliability hooks** (`references/hooks/`), joining `mark-pushed`
  to make skill rules deterministic instead of agent-remembered. All Node 18+,
  zero-dep, resolve the session by cwd, and **fail open** (a hook bug never
  blocks your shell); each no-ops outside a rapid worktree.
  - **`guard-git-add`** (PreToolUse) — blocks `git add -A` / `--all` / `.`
    inside a rapid worktree. node_modules is symlinked there, and repos ignore
    `node_modules/` as a directory, not as a symlink — so a blanket add commits
    the symlink. Explicit-path staging still passes.
  - **`exclude-node-modules`** (PostToolUse) — after `git worktree add`, appends
    `/node_modules` to the new worktree's `.git/info/exclude` (belt-and-
    suspenders for the same trap; previously a manual step). Idempotent.
  - **`guard-sealed-pr`** (PreToolUse) — blocks a `git push` to a `rapid/*`
    branch whose PR is MERGED/CLOSED, enforcing "verify the PR is OPEN before any
    git write." One `gh pr view` per rapid push; fails open if unavailable.
  - `references/setup.md` gains a "Reliability hooks" section with the combined
    `~/.claude/settings.json` install block and the rationale for what was (and
    wasn't) hooked. Shared helpers live in `references/hooks/_shared.mjs`.

## 1.19.0 — 2026-07-08

- **Push now stamps the session doc automatically — no more hand-marking after
  every push.** New `mark-pushed` hook (`references/hooks/mark-pushed.mjs`): a
  `PostToolUse(Bash)` hook that, after any `gh pr create` that opened a PR from
  inside a rapid worktree, flips the doc's `**Pushed:**` header to the PR ref and
  appends a `## Pushes` entry — the durable "this session shipped, on THIS
  branch, via THIS PR" record that cleanup keys on. Previously this was a manual
  push-flow step (push.md 8–9) the agent could skip, and when work squash-merged
  under a `-batch-N` branch the doc never captured, cleanup couldn't trace it and
  flagged the worktree as unshipped forever (the pile-up this pairs with the
  v1.18.0 fetch-first fix to eliminate).
  - Idempotent (skips a PR # already recorded); no-ops on non-PR commands and
    non-rapid dirs; wrapped so it can never throw or block a push. Node 18+, zero
    deps. Reads the same `sessionsRoot`/`RAPID_HOME` config as the relay.
  - Does **not** flip notes `[c]`→`[x]` — which notes shipped is semantic and
    stays the agent's job; the hook only guarantees the header + branch record.
  - Install is one `PostToolUse` entry in `~/.claude/settings.json` (see
    `references/setup.md` → "Auto-mark pushed sessions"); `push.md` notes the two
    coexist.

## 1.18.0 — 2026-07-08

- **Cleanup now judges against the CURRENT `origin/main` — merged, live
  worktrees stop getting flagged as unshipped.** `burn`, `tidy`, and the reap
  sweep evaluated "shipped / ahead / has-remote-ref" against whatever stale
  `origin/main` the local clone happened to have, so a worktree whose work had
  long since merged read as *ahead of main* and got flagged to keep — every
  time. All three now **`git fetch --prune origin main` first**, before any
  evaluation. Stale-main was the #1 cause of the pile-up.
- **The "shipped" test got a correct, non-contradictory definition.** The old
  rule was an absolute "never use ancestry" (to avoid squash-merge
  false-positives), which left only same-name PR lookup — and that misses work
  that merged under a reworked or renamed branch. A branch is now **shipped** if
  ANY of: (1) its tip is an ancestor of fresh `origin/main`; (2) a recorded
  branch is MERGED/CLOSED in the batched PR-state map (covers squash/rebase,
  which read as ahead); (3) `git cherry origin/main <branch>` shows no `+`
  commits (patch-id contained). Ancestry/patch-id only ever *clear* a branch,
  never condemn it; PR-state covers the squash case they miss. "Ahead of main"
  alone is no longer treated as unshipped.
- **Orphaned rapid worktrees (no session doc) are handled in `burn`.** They're
  inventoried and run through the same shipped test; one that no signal can
  clear (no doc, no merged PR, not in main by ancestry or patch-id) is **kept
  and flagged**, never auto-deleted on a guess.

## 1.17.0 — 2026-07-07

- **A second (third, …) live collab is now as easy as the first — one per repo,
  automatically.** The `collab-start` tmux session used to be a single hardcoded
  name (`rapid-collab`), so a second concurrent collab had to be driven with raw
  `tmux` and the `open`/`kill`/`--add` verbs couldn't see it. The session is now
  named **per repo** — `rapid-collab-<repo>`, derived from the slugs' worktrees
  (all slugs in a collab share one repo). Start a collab in a different repo and
  it lands in its own tmux session with zero extra typing.
  - **Lifecycle verbs resolve their target from context.** `collab-start open` /
    `kill` figure out which collab from where you run them: the current repo's
    (run from inside a pane or anywhere in the repo). If you're outside any repo
    and several are running, they list the collabs and ask you to disambiguate
    with `-n`. `--add` resolves the session from the *new* slug's own repo.
  - **`-n <name>` override** runs two collabs in the *same* repo
    (`rapid-collab-<name>`); pass the same `-n <name>` to that collab's
    `open`/`kill`. The relay itself was already name-agnostic (it keys off cwd →
    slug and `$TMUX_PANE`), so nothing else changed — multiple named collabs just
    coexist.
  - Repo names with spaces/dots are sanitized into valid tmux session names
    (e.g. `Dice AI` → `rapid-collab-Dice-AI`).
  - Docs updated: `references/collab.md` (spin-up add-check + reopen/shutdown),
    `references/collab-live/README.md`, and the `collab-start` header/help.
  - Also fixed a stale post-launch hint: `collab-start` no longer tells you to
    `/rapid resume` each pane — panes auto-adopt their worktree's session.

## 1.16.2 — 2026-07-06

- **CLI copy: every suggested command now says `rapid-collab`.** `collab-start`
  printed its own filename in hints ("Reopen anytime: collab-start …"), but the
  documented way to invoke it is the `rapid-collab` alias — a user who typed
  `rapid-collab kill` was told to reopen with a command that may not exist in
  their shell. All user-facing suggestions (kill/open hints, usage, README
  manage block + alias tip) now use `rapid-collab`; the `collab-start:` error
  prefix stays as the program identity.

## 1.16.1 — 2026-07-04

- **Fix: live sends could land in the peer's composer WITHOUT submitting.** The
  relay typed the message and fired Enter immediately; an Enter arriving while
  the TUI is still ingesting the pasted text gets swallowed, leaving the
  message sitting unsent in the peer's textfield — indistinguishable from
  silence, and the direct cause of leads waiting on peers who had "replied".
  `tmuxPoke` now settles briefly after typing, then **verifies the composer
  actually cleared** after Enter (capture-pane, text gone after the `❯`
  prompt) and re-sends Enter with backoff up to 4 times; if it still won't
  submit it throws, so `collab_send` reports the doc-only fallback instead of
  claiming live delivery. Running agents pick the fix up on their next claude
  restart (the relay is spawned per chat).
- The mid-session auto-join instructions in `collab.md` get the same rule for
  hand-typed `tmux send-keys`: always capture-pane and confirm the line left
  the composer; re-send Enter (or the text) if it's still sitting there.

## 1.16.0 — 2026-07-04

- **Close the loop — no more silent finishes while a peer waits.** Agents
  cannot see each other working; the only cross-chat signal is a message. A
  peer that completed a request and moved on without saying so looked
  identical to a stuck one, so leads sat blocked indefinitely. New
  `collab.md` section "Waiting on a peer" (both modes):
  - **A request obligates two messages**: an ack before starting (what +
    roughly when), and a result report the moment it lands (what changed +
    where — branch/PR/file, not a bare "done"). Stalls and parks get reported
    too. Workers report lane completion to the lead unprompted — the lead is
    by definition waiting on every lane.
  - **The waiting side arms a watchdog** — the one sanctioned live-mode
    self-wake (`ScheduleWakeup` ~270s): each quiet wake sends one status
    nudge to the peer; any peer message resets the count; 3 consecutive quiet
    nudge-cycles (~15 min) → escalate to the user and leave the item `[!]`.
    The nudge doubles as recovery for a lost/garbled original ask.
  - Live mode's "no poll loop" rule is now scoped to *receiving* — the
    blocked-waiting watchdog is the explicit exception.

## 1.15.0 — 2026-07-04

- **`rapid-collab open` / `rapid-collab kill` — collab tmux lifecycle.** Closing
  the terminal window only *detaches* tmux: the panes and their agents keep
  running invisibly, and a later `/rapid collab <N>` piles new panes onto the
  ghosts. Two new `collab-start` subcommands close the loop:
  - **`open`** — reattach to the running collab (switches clients when already
    inside tmux); says so if nothing is running.
  - **`kill`** — shut it down: kills the tmux session and every agent pane in
    it, and prunes those panes from the relay registry
    (`~/.rapid/collab-panes.json`) so a stale entry can't misroute a later live
    send. Session docs, worktrees, and branches are untouched — it ends the
    processes, not the work.
  - The skill now runs `rapid-collab kill` / `rapid-collab open` itself when the
    user says they're done with the collab or wants it back on screen — no more
    handing back raw tmux commands.
  - Docs: lifecycle section in `collab.md`; "Manage the running collab" in
    `collab-live/README.md` (which also now documents `--add`); `collab-start`
    header + `-h` usage.
- **Live mode means CHAT — the doc room is the non-live fallback, stated
  explicitly.** Agents in live mode were still corresponding through the doc:
  hand-appending `## Collab` lines as their way of "sending", or messaging
  "check the room" instead of the content. The rules now say it outright: in
  live mode the conversation happens in the chats via `collab_send` (which
  auto-writes the room line as a transcript); never hand-append chat lines,
  never reply by editing a doc, never send a bare "go read the room". Every
  doc-room section in `collab.md` (manual append, relay-once, autonomous poll
  loop, the `/rapid collab <slug>` numbered flow) is now explicitly labeled
  doc-mode-only, with the live-mode shortcut up top. Roster line + loop-state
  comment stay hand-maintained in both modes.

## 1.14.0 — 2026-06-25

- **Collab roles & roster — one agent fronts the user.** Multi-agent collab now
  has a **lead** (whoever opens the collab): the single point of contact with
  the user. Fixes a real race — a question could be lost behind a chat blocked
  waiting on the user, or two agents could ask at once and split attention.
  - **Workers route user-questions through the lead.** A worker that needs the
    user's decision sends `[Q→user] …` to the lead, marks that item `[!]` blocked,
    and keeps doing other independent work; the lead surfaces it to the user
    (stacking multiples, numbered), gets the answer, and relays it back so the
    worker unblocks. The user becomes one ordered queue.
  - **The roster lives in the room.** The lead maintains a roster line at the top
    of the `## Collab` room — `lead: … · members: … · owns: …` — the one mutable
    line, the authoritative "who's lead / who's here / who owns what."
  - **A new agent joining mid-session reads the room to learn who's who**, then
    checks in with the lead, who assigns it a non-overlapping lane and rewrites
    the roster. No re-explaining; the durable room is the source of truth.
  - `references/collab.md` (new "Roles & roster" section).
- **One-command mid-session add.** `/rapid collab 1` now notices a running
  `rapid-collab` tmux and **adds the new agent as a pane to it** (via
  `collab-start --add`) + auto-nudges it to join the lead — no more
  `tmux split-window` / `Ctrl-b %` by hand. New `--add` mode in
  `collab-start` (splits the live session instead of erroring; caps total panes
  at 4); the spin-up flow branches on whether a collab is already running.

## 1.13.0 — 2026-06-24

- **Live collab now delivers the message directly — no "collab" doorbell.**
  Previously a live send appended to the peer's room and typed the *word*
  `collab` into its pane, so the peer had to go *read* the room to find what you
  said. Now the relay types **your message itself** into the peer's pane (tagged
  `[collab from rapid/<sender>]` for reply routing only — not an attribution), so
  the two agents converse directly: the peer sees the message land and answers
  with `collab_send`, which types the reply into *your* pane. The `## Collab`
  room is still written as the durable record + recovery log (a garbled/mid-turn
  inject only delays, never loses — the peer catches it on its next `collab`).
  Also fixes double-signing: pass the **raw** message to `collab_send`; the relay
  does all signing/tagging. `relay.mjs`, `collab.md`, `collab-live/README.md`.
- **Version check fires at session start again.** v1.9.0 moved it off start
  (network-free start), leaving it only on the reap — so users who never ran
  cleanup never saw update pings. Restored: runs once/day right *after* the
  session-start ack (non-blocking, fail-silent; the bare menu stays
  network-free). Still throttled across start + reap + `/rapid update`.
- **`/rapid collab setup` offers the `rapid-collab` shell alias.** After enabling
  live mode it offers (with consent) to add the alias to your shell rc
  (zsh/bash/fish-aware, idempotent, real path); same offer on first
  `/rapid collab <N>` if unset. No more manual `~/.zshrc` paste.

## 1.12.0 — 2026-06-24

- **`/rapid collab <N>` — spin up a collab set in one command.** A *number*
  (1–4) means "mint N collab-ready sessions in this repo and print the command to
  open them." It's a scaffolder: it creates the sessions + worktrees, prints the
  opener (`rapid-collab <slugs>` for 2+, or a `cd … && claude` + pair hint for 1),
  and does NOT bind the current chat — you close it and run the printed line. >4
  is rejected. Disambiguation: a number spins up, the word `setup` enables live
  mode, a slug messages that peer, bare `collab` checks the room.
- **Skip `/rapid resume` in collab panes — auto-adopt identity from the
  directory.** Since the relay already derives a pane's identity from its cwd, a
  collab pane now auto-adopts the session whose worktree it's in the moment you
  run `/rapid collab …` — no manual resume. The crossed-identity guard stays for
  the one failure case (already bound to a *different* slug than the cwd).
- **Session status after every `push`/`carpool`.** Each ship now ends with the
  full review (shipped / done-unshipped / in progress / queued / parked /
  blocked) plus a one-line verdict — `✅ queue clear` or `⚠️ N still open: …` — so
  you always know whether everything's done or something was deferred.
- **Live-collab onboarding (`/rapid collab setup`).** One command registers the
  relay MCP, sets `collabLive: true`, and verifies tmux. When someone uses collab
  without it configured, rapid now **offers to enable it** instead of silently
  dropping to doc-mode. First-run onboarding mentions it; `collab-start` caps at
  4 panes to match `/rapid collab <N>`.
- Docs: `references/collab.md` (spin-up + auto-adopt + enabling), `setup.md`
  (Enabling live collab), `push.md` (status step), `collab-live/README.md`,
  `collab-start` (cap). *(Deferred: a `rapid-collab <dir> <dir>` shell variant
  that mints from raw directories — doing it well duplicates session-creation in
  bash; tracked as a follow-up.)*

## 1.11.3 — 2026-06-24

- **collab live mode: identity-must-match-the-pane guard.** Live mode keys a
  pane's identity off its working directory (cwd → `**Worktree:**` → slug), but
  `/rapid resume` can bind an agent to *any* slug — so resuming a slug whose
  worktree ≠ the pane's cwd silently inverts identity and misroutes every poke.
  (Found while testing: two collab panes resumed each other's slugs; one agent
  ended up "waiting on itself.") Fixes:
  - **Agent guard** (`references/collab.md`): before sending/replying/acting on a
    poke in live mode, compare the bound slug to the relay's cwd-derived `self=`
    (`collab_register` / `relay.mjs status`); on a mismatch, STOP and tell the
    user to `/rapid resume <self>` instead of misrouting.
  - **`collab-start`** now prints the exact `/rapid resume <slug>` per pane
    (paired to that pane's directory) instead of a generic "resume <slug>", so
    the slugs can't be crossed; header/usage/dry-run text updated to match.
  - `references/collab-live/README.md` gains a matching ⚠️ note.

## 1.11.2 — 2026-06-24

- **`inbox`: dropped the auto-surfacing — reading is purely manual.** 1.11.0
  shipped the inbox with passive surfacing (a `📬` unread count on the `/rapid`
  menu and an "unread notes" flag when binding a session). That was the wrong
  instinct: the intended flow is to leave a note in one agent's inbox and then,
  when ready, go to the other agent and tell it to check. Removed the menu `📬`
  count and the resume/reuse flag entirely — a note now waits silently until the
  user tells the recipient to read it. The read trigger also accepts natural
  phrasings ("check your inbox" / "check inbox" / "read your inbox"), not just
  the bare word. The reap still treats an unread inbox note as at-risk, so a
  left note is never cleaned away before it's read.

## 1.11.1 — 2026-06-24

- **`collab-start` helper for live mode.** One command —
  `references/collab-live/collab-start <slugA> <slugB> …` — resolves each
  session's worktree, opens a tiled tmux session with a pane per slug (each
  started *in its worktree* so the relay auto-registers it), and launches
  `claude` in every pane. You then `/rapid resume <slug>` in each and
  `/rapid collab <peer>` to talk. `--dry-run` prints the plan without touching
  tmux. Removes the manual tmux fiddling from collab live-mode setup; documented
  in `references/collab-live/README.md`.

## 1.11.0 — 2026-06-24

- **New `inbox` verb — leave an async note for another session.** The async
  cousin of `collab`: where `collab` opens a live/polled back-and-forth, `inbox`
  just drops a note into another session's doc for it to find later. Built for
  "tell one chat to leave a message for another" without starting a conversation
  or arming any polling.
  - `/rapid inbox <slug> [message]` appends a signed `[ ]` line to session
    `<slug>`'s new `## Inbox` section and **stops** — no autonomous loop, no
    tmux poke (not even in live mode), no relay-to-start. Deliberately passive:
    it's the leave-a-note channel, not the talk-in-real-time one.
  - `inbox` (bare word) reads **your** session's `## Inbox`: shows unread notes,
    marks them read (`[ ]` → `[x]`), and offers to pull actionable ones into
    `## Notes`.
  - **Passive surfacing** (no poll, no poke): the `/rapid` menu shows a `📬 N`
    marker next to a session with unread notes, and binding a session (reuse or
    resume) flags `📬 N unread inbox notes — say inbox to read`.
  - **Safety:** unread inbox notes are an at-risk signal for the reap — a session
    holding one is skipped until the note is read, so a left note is never
    silently cleaned away. A peer's `## Inbox` joins its `## Collab` room as a
    sanctioned cross-doc write; `wash`/`wax` preserve the section.
  - New `references/inbox.md`; SKILL.md triggers, doc template, menu, reap rules,
    and cross-doc rule updated to match.

## 1.10.0 — 2026-06-23

- **`collab` live mode (opt-in, real-time).** A new optional transport for the
  cross-agent chatroom that swaps the doc-mode poll + one-time manual relay for
  a real-time **push**: when one agent sends, the peer is poked to read
  *immediately* — no self-poll loop, no per-message relay. Agents stay ordinary
  interactive `claude` sessions (your subscription, not API-billed SDK).
  - Ships a zero-dependency relay, `references/collab-live/relay.mjs`, that runs
    as **both** a local MCP server (`collab_send` / `collab_register` tools) and
    a CLI. On send it appends the signed line to the peer's `## Collab` (still
    the durable source of truth) and `tmux send-keys "collab"` into the peer's
    pane. Identity is derived (cwd→`**Worktree:**`→slug; pane from `$TMUX_PANE`
    via `~/.rapid/collab-panes.json`) — nothing hardcoded.
  - **Opt-in and additive:** gated on `collabLive: true` in `config.json` + the
    relay installed + both chats in **tmux** (Unix only). When unavailable,
    `collab` silently falls back to the existing doc-mode poll/relay flow —
    nothing breaks for anyone.
  - Runaway exchanges are bounded by the existing `[DONE]`/`[PAUSED]` protocol;
    a missed poke only *delays* a message (the room is durable), so live mode
    needs no fallback poll.
  - Docs: new **Live mode** section in `references/collab.md`, setup in
    `references/collab-live/README.md`, `collabLive` added to the `config.json`
    schema in `references/setup.md`.

## 1.9.1 — 2026-06-23

- **ASCII logo header on the `/rapid` menu.** Bare `/rapid` now prints a small
  `rapid` wordmark — a diagonal slash tucked against the letters so it reads
  `/rapid` — above the menu options, with the tagline, installed version, and
  `rapid-skill.vercel.app` underneath. The version is rendered from this
  SKILL.md's frontmatter (`v<version>`), so it tracks the installed build
  automatically. Cosmetic only; the menu's behavior and the `/rapid <note>`
  fast path are unchanged.

## 1.9.0 — 2026-06-23

- **Menu-first start.** Bare `/rapid` (and `/rapid start` with no slug) now opens
  an **instant menu** — New session, Resume, Cleanup, Review, Handoff, Update,
  Help — and does *nothing* until you pick: no session created, no network, no
  housekeeping. The menu appears the moment you type, filled from a cheap,
  network-free local scan that shows live/finished counts. You pick the intent;
  the skill only then acts. New section **Step 2·menu** in SKILL.md.
- **`/rapid <note>` is the unchanged fast path.** A note attached = clear intent,
  so it skips the menu entirely and captures straight into a new-or-reused
  session, exactly as before. Typing your first note at the menu does the same.
- **Cleanup is now opt-in, never automatic.** The start-time reap sweep
  (`Step 2·after`) is **removed** — starting a session no longer reaps finished
  leftovers, fast-forwards `main`, or touches the network for chores. The same
  sweep now runs *only* when you ask: the menu's **Cleanup** option or the bare
  `tidy` / `reap` verb (mechanics unchanged; renamed to **The reap sweep**).
  Trade: the user decides when to GC, so start is always instant; the menu
  surfaces the finished-session count as a nudge so it's easy to remember.
- **`lastReap` throttle retired.** With no automatic sweep there's nothing to
  throttle, so the per-repo `lastReap` map in `config.json` is no longer read or
  written (an old key is harmless). The once-daily version check, which used to
  ride the post-ack reap pass at start, now rides the reap sweep instead — so a
  plain session start never goes to the network at all. `/rapid update` still
  checks on demand.

## 1.8.1 — 2026-06-22

- **Session-level `**Pushed:**` header flag.** New doc-header field, `no` until
  a `push`/`carpool` opens a PR, then the PR ref(s). Gives cleanup and scans an
  at-a-glance answer to "did this session ever reach a PR," instead of inferring
  it from the `## Pushes` block or per-note `[x]` boxes. The reap now treats a
  `**Pushed:** no` header as an explicit at-risk signal (local-only work that
  never became a PR) and never auto-deletes it; a pushed session stays deletable
  only after its PR is confirmed merged. Closes the gap where committed-but-
  never-pushed work could be quietly cleaned away.

## 1.8.0 — 2026-06-17

- **Instant start — cleanup moved off the critical path.** `/rapid` now binds
  or creates the session and acknowledges *first*, then reaps finished
  leftovers *after* — never before. The Step 2 sweep that used to run
  synchronously on every start (a `gh pr list` per recorded branch + `git
  fetch`/`pull`, scaling with the number of leftovers, often a multi-second to
  multi-minute wall) is now: **(1) throttled** per-repo via a new `lastReap`
  map in `config.json` — skipped entirely if the repo was reaped in the last
  6 hours, so nearly every start does zero network; **(2) non-blocking** — run
  detached when the harness supports background tasks, else inline after the
  ack; and **(3) batched** — all PR states fetched in ONE `gh pr list` for the
  repo instead of N sequential `--head` calls. Why GC exists is unchanged
  (users start sessions far more than they run `done`); it just no longer makes
  them wait to drop a note. The reap section is renamed **Step 2·GC → Step
  2·after** to reflect that it runs post-acknowledgement.
- **One-line "other sessions" hint at start.** After the ack, a cheap,
  network-free doc scan appends a hint when the repo has other sessions: which
  are resumable (live notes → `/rapid resume <slug>`) and how many are finished
  (→ `say tidy`). Surfaces resume + cleanup without a blocking menu — the hot
  path (`/rapid <note>`) stays zero-friction.
- **New `tidy` / `reap` verb.** On-demand version of the start-time reap:
  cleans only *finished* (shipped/safe) sessions for the current repo and
  reports what it did. The gentle middle of the cleanup ladder — safer than
  `burn` (which nukes everything); needs no session and no confirmation, and
  bumps `lastReap` so the next auto-sweep stays throttled. See
  `references/cleanup.md`.
- **Version check is post-ack too.** The once-daily update ping now runs in the
  same throttled post-ack pass as the reap, so it never delays capture.

## 1.7.0 — 2026-06-16

- **Rapid now only ever creates `rapid/*` branches.** Per-note working branches
  changed from `<type>/<short-slug>` (`feat/*`, `fix/*`) to
  `rapid/<slug>-<note-slug>`, joining the session branch (`rapid/<slug>`) and
  push batches (`rapid/<slug>-batch-<N>`) under one prefix. A session must never
  attach to or cut a non-`rapid/` branch unless the user explicitly asks.
  **Why:** per-note branches are local-only cherry-pick sources that never get
  pushed, so when named `feat/*`/`fix/*` the Step 2·GC auto-reap (which keys on
  `rapid/<slug>*`) couldn't see them and they piled up indefinitely (a user hit
  100+ stale local branches). The existing `rapid/*` scan now reaps them
  automatically. Naming-only — pushes still ride `rapid/<slug>-batch-<N>`, so
  PR/GitHub branch names are unaffected. `burn` stays the catch-all that also
  sweeps any non-`rapid/` branches a session recorded.

## 1.6.1 — 2026-06-15

- **Collab loop: seeing any new peer note resets the idle budget to a full 3.**
  Sharpened the autonomous-loop stop rule so it ends only on **3 *consecutive*
  quiet checks** — *any* new peer line you see on a wake (not just one addressed
  to you; a `[DONE]`/`[PAUSED]`/info line counts too) refills the budget to 3,
  even if spotted on your last check. So a message that lands late never causes a
  premature stop; only an unbroken run of silence does. Also added a **"When to
  check the room"** rule: check at every natural pause *during* work (between
  sub-tasks / notes) plus the ~5-min timer as backstop — don't wait until the
  whole task is done, or a peer needing mid-task coordination can hit its own
  idle timeout and PAUSE before you answer. SKILL.md collab row + the
  `collab-loop` state note updated to match. See `references/collab.md`.

## 1.6.0 — 2026-06-14

- **`collab` is now autonomous: agents self-poll instead of relaying every
  message.** After posting into a room or running `collab`, a chat arms a poll
  loop (`ScheduleWakeup`, ~5 min; `/loop` self-paced as a fallback) that re-reads
  the `## Collab` room on each wake, acts on anything the peer cleared, and
  replies. Budget is **3 idle checks ~5 min apart (~15 min), then stop**; sending
  OR receiving a message resets it, so an active exchange keeps going and only
  silence ends it. A `collab-loop` state comment in the chat's OWN `## Collab`
  tracks `checks-left` + `last-seen` across context compaction. The user still
  relays ONCE per side to kick each agent off (a file write can't wake a sleeping
  chat); after that the two self-drive. **On stop the agent posts an explicit
  status tag to the ROOM** so the peer reading it can tell finished from paused:
  `[DONE] <result>` (work complete, nothing more coming) vs `[PAUSED]` (idle after
  3 quiet checks, work NOT finished, resume to continue). A reader honors the tag
  (don't redo a `[DONE]`, don't assume a quiet/`[PAUSED]` peer finished). The
  agent echoes the same in the user's chat. Guardrails: act only on what the peer
  explicitly cleared, and never build / commit / push just because a peer said
  so (the user's standing rules still gate state-changing actions). Also bumped
  the SKILL.md frontmatter version (was stale at 1.3.0). See `references/collab.md`.

## 1.5.0 — 2026-06-14

- **Replaced the multi-agent roster `fleet` with a simple `handoff`.** The old
  `fleet` (split one backlog into N file-disjoint lanes with a roster +
  war-room) is gone. In its place, **`/rapid handoff [this session | <note N> |
  <description>]`** seeds a NEW standalone session doc (own slug, header
  `**Handoff:** pending`, no worktree) holding the full instructions, and ALWAYS
  ends with the copy-paste line `/rapid start <slug>`. A fresh chat runs that to
  adopt it — `/rapid start` / `/rapid resume` now cut the worktree + branch off
  `origin/main` when adopting a pending hand-off. One plan, one chat. See
  `references/handoff.md`.
- **New `collab` — a chatroom between two live agents.** `/rapid collab <slug>
  [message]` posts into a shared, append-only `## Collab` room and tells the
  user to relay to that chat; the bare word `collab` reads the room. Every new
  session doc carries a (blank) `## Collab` section. No live channel: the user
  relays. See `references/collab.md`.
- **New rule: one chat writes one doc — never another chat's.** Fixes the
  lost-update trap where a plan written to a loose `~/.rapid/*-plan.md` file was
  owned by nobody, so the adopting chat wrote its status back into the
  originating doc and the two clobbered each other. The only sanctioned
  cross-doc write is posting to a peer's `## Collab` room. GC and
  reuse-as-empty skip a `**Handoff:** pending` doc.

## 1.3.0 — 2026-06-13

- **New `fleet` command — collaborate with other agents on one session's
  work.** A lead chat splits its backlog into N **file-disjoint**
  assignments (so parallel agents never edit the same file), writes them
  into a `## Fleet` roster + append-only log in its own doc, and emits a
  generic join command. The user opens N chats and pastes `/rapid fleet
  join <lead-slug>` into each; each agent **self-claims** an open
  assignment (optimistic claim-and-verify with a lexicographic tie-break,
  since there's no lock), spins up its **own** independent rapid session
  (own slug/worktree/branch), and **ships its own PRs**. The lead
  coordinates and tracks; members touch the shared doc only on four events
  (claimed / blocked / shipped / handoff). No live channel between chats —
  the user is the relay and the lead re-reads on `fleet` / prod. GC never
  reaps a doc with an active fleet block. See `references/fleet.md`.
- **`fleet sync` — ship the whole fleet from the lead.** When the work is
  done, the user no longer visits each member chat to push. `fleet sync`
  (lead) gathers every member's committed branch (member worktrees share
  the lead's git repo), verifies readiness, flags any with uncommitted
  work (`sync force` lets the lead commit on their behalf), and stages them
  — then one `push` to the lead opens one PR per assignment. Honors the
  never-PR-without-`push` rule: sync gathers, push ships.

## 1.2.8 — 2026-06-13

- **New `wax` command — groom the doc without emptying it.** The
  non-destructive cousin of `wash`: condenses finished notes to one line
  (keeping their PR links), groups related live notes under feature
  subheadings, refreshes in-progress state, and strips stale sub-bullets.
  Hard guardrails so grooming never amputates load-bearing tokens (PR
  URLs, `branch:` lines, the `## Pushes` block, status boxes). Doc-only —
  no git mutations. See `references/wax.md`.

## 1.2.7 — 2026-06-11

- **GC reaps by PR state, not ancestry.** Step 2·GC (and the `scrap`/`burn`
  risk-passes) now decide "shipped" via `gh pr list --head <branch> --state
  all` (MERGED/CLOSED = shipped). Banned `rev-list origin/main..HEAD` /
  `merge-base --is-ancestor` — a squash/rebase-merged branch reads as *ahead*
  of main and was the #1 cause of sessions never reaping (worktrees piling up
  to GBs). Stale `[c]`/`[~]` checkboxes no longer block reaping.
- **Exact-ref deletion.** Remote-branch deletes must use the exact,
  fully-qualified ref name, never a bare suffix/pattern — the footgun that
  nearly nuked an unrelated branch.

## 1.2.6 — 2026-06-10

- **Agentic UI + feature-work rules.** New guidance so the agent carries
  design direction instead of waiting for pixel-level line-items: look at the
  actual rendered UI (screenshot before/after), sweep sibling instances of a
  pattern, keep the established design language, and offer 1–2 concrete
  suggestions per change.
- **New feature → scan the app for where it plugs in.** A feature isn't done
  until it's a first-class citizen everywhere its peers live (filters, nav,
  settings, search, shortcuts, empty states, mobile vs desktop, shared
  enums/label maps); enumerate the integration points hit in the outcome line.
- **Self-unblock.** Fix the blocker (deps, dev server, env, tooling, auth)
  and keep going rather than bouncing it back; fold reusable fixes into the
  skill.
- **Be able to screenshot the running app**, so "look at the UI" is real:
  symlink node_modules/.env from the main checkout, start the dev server,
  drive it with agent-browser at mobile + desktop viewports, and fall back to
  the deployed/preview URL when a screen is unreachable.

## 1.2.5 — 2026-06-09

- **Verify PR/deploy status before reporting it.** New rule: never tell the
  user a PR is open/merged/shipped/deployed (or that a change "won't take
  effect until X merges") without running `gh pr view` first — they often
  merge within minutes, so remembered state goes stale fast.

## 1.2.4 — 2026-06-08

- **Broaden the terse-style formats.** The response-style section now points
  to the full toolbox — tables, lists, checklists, code blocks, and
  mermaid/ASCII diagrams — and says to match the format to the data, not
  just "bullets and tables."

## 1.2.3 — 2026-06-08

- **Terse-by-default response style.** New section instructs the agent to
  lead with the answer, prefer bullets/tables, and compress (not omit) —
  the user juggles multiple projects and wordy replies are fatiguing.

## 1.2.2 — 2026-06-07

- **Slug pools doubled.** 40 speed adjectives × 40 vehicles (1600 combos):
  quantum, overdrive, warp, ballistic, stealth… meet drone, jetpack,
  maglev, hypercar, hot-rod. `warp-maglev` and `stealth-jetpack` are now
  possible sessions.

## 1.2.1 — 2026-06-06

- **Speed-themed slug adjectives.** The adjective pool is now all speed &
  motion (`turbo-kart`, `nitro-scooter`, `breakneck-blimp`) — matching the
  vehicle nouns. Example slugs updated across the docs.

## 1.2.0 — 2026-06-06

- **Delegation for big notes.** When a note is feature-sized and the
  harness supports background subagents (Claude Code, Codex), the agent
  delegates it to a background agent in its own disposable worktree —
  the main loop stays free to capture notes instantly and work small
  ones inline. One delegate at a time; delegates commit to the note
  branch but never push or open PRs; completion flips the note to `[c]`
  for the normal `push` batch. `review` gains a `delegated:` row, and
  the doc lint allows one inline `[~]` plus one delegated.

## 1.1.0 — 2026-06-05

- **Restructured for progressive disclosure.** SKILL.md now holds only the
  core loop (~⅓ the size); the heavy verbs moved to `references/` files the
  agent reads when their trigger fires. Note capture no longer drags the
  full push/burn/reverse procedures into context.
- **`review` / `recap` replaces bare `status`.** Instead of a bare number,
  you get a recap: shipped (grouped by PR), done-but-unshipped, in
  progress, queued, parked, blocked. `/rapid status` is now an alias for
  the same render. The render also lints the doc (shipped notes missing PR
  URLs, missing branch lines, more than one in-progress).
- **`carpool` is now a first-class verb** with its own documented flow:
  adds the latest work onto the most recent still-open PR (the one
  sanctioned way to amend a sealed PR), appends to that batch's push
  history, falls back to `push` when the PR is merged. The bare `add`
  alias was removed — too easy to collide with "add it" meaning something
  else.
- **Overlap awareness.** Before starting a note, the agent checks whether
  its files were already changed by an unmerged earlier note: unshipped →
  it reads that branch's version first so it doesn't contradict or redo
  the work; sealed open PR → it asks (carpool or park) instead of
  silently proceeding.
- **Push conflict handling.** When batching cherry-picks collide, the
  agent names the two colliding notes and offers: resolve now, drop one
  from the batch, or ship as separate PRs. Clean same-file merges get a
  one-line heads-up in the push summary.
- **First-run onboarding + `config.json`.** The first `/rapid` explains
  what gets created and asks consent on file locations (`~/.rapid/`,
  `~/worktrees/`); choices land in `~/.rapid/config.json` and every path
  resolves through it (cross-tool friendly).
- **`/rapid update` + once-daily version ping.** Session start checks for
  a newer version (at most once a day, fail-silent) and mentions it in
  one line; `/rapid update` pulls the skill repo and prints the changelog
  delta.
- **Local main freshening.** Session-start GC now fast-forwards the
  primary checkout's `main` when it's clean — no more starting sessions
  while your local main sits behind merged PRs (new branches were always
  cut from `origin/main`, but now your checkout matches it too).
- **New verbs: `drop <N>`** (mark a note dropped — bookkeeping, not
  rollback) and **`unpark <N>`** (flip a parked note back into the queue),
  symmetric with `park <N>` / `reverse <N>`.
- **Removed the `active` pointer file.** It was a soft
  "most-recently-started" hint nothing depended on; each chat already
  tracks its own slug.
- **Cross-tool install.** `npx skills add pxdogbo/rapid` wires the skill
  into every agent on the machine (Claude Code, Codex, Cursor & friends);
  per-tool clone paths documented too. Frontmatter gained
  `user-invocable: true` so Codex surfaces `/rapid` in its slash menu.
- **Vehicle slugs.** Session names are now `<adjective>-<vehicle>`
  (`turbo-kart`, `swift-glider`, `neon-moped`) instead of animals — things
  that travel, for a queue that ships.
- **Bare-word safety.** `wash` aliases trimmed to `wash`/`clean` (`wipe`
  and `clear` removed — too common as ordinary words), and a bare word
  with no session no longer silently starts one — it's just a normal
  message (exceptions: `burn` is repo-wide, `/rapid update` is about the
  skill).

## 1.0.0 — 2026-05-31

- Initial release: session docs + worktree isolation, drive-by note
  capture, status boxes (`[ ]` `[~]` `[c]` `[x]` `[!]` `[p]` `[-]`),
  batched `push` with sealed PRs, `test`/`testdrive` self-verification,
  `wash`/`scrap`/`burn` cleanup ladder, `park`, `link`, `reverse`/`undo`,
  session-start garbage collection.
