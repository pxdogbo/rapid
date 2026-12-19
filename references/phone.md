# Phone builds — every merge goes on the user's phone

Read this when the user says `phone builds` (on/off), `phone` / `phone here`,
when setup finds an iPhone app, or after a merge in a project with phone
builds on.

Rapid lands every batch on `main` right away. For an iPhone app (Xcode or
Expo), phone builds put that `main` on the user's phone right away too, so
they can try the work in their hand minutes after it merged. TestFlight stays
only-when-asked.

| Words | What happens |
|---|---|
| `phone builds` / `phone builds on` | Turn it on for this project: set it up (below) if this machine isn't ready, then write `- Phone builds: on · <command>` under `## Always` in `~/.rapid/projects/<repo-name>.md`. |
| `phone builds off` | Remove that line. One-line reply. |
| `phone` (bare word) | Put the newest `main` on the phone now. |
| `phone here` | Put this worktree on the phone as it is, unshipped work included (`--here`). |

## The command

`- Phone builds: on · <command>` names how this project gets a build onto
the phone. Without a command it is `rapid phone`.

- **`rapid phone`** (rapid's own, `references/phone/phone.sh`) works for any
  Xcode or Expo app on a Mac. It builds the newest `main` in a private copy
  of the repo (nobody's folder changes), Release, signed for development, and
  installs it on the phone with Apple's `devicectl`. An Expo app gets its
  packages installed and, when it has no native project, `expo prebuild`
  first; pods are installed when missing or stale. The app can sit in a
  folder of the repo (`app/`, `mobile/`): it is found from where the command
  runs, or as the one app folder in the repo. A freshly made project with no
  signing team is signed with `team=` from `~/.rapid/phone.conf`, the app's
  `appleTeamId`, or this Mac's Apple Development certificate. The phone can be plugged
  into this Mac or into another Mac reachable by ssh (`host=<ssh name>` in
  `~/.rapid/phone.conf`): the app is sent there and that Mac installs it.
  `rapid phone watch on` on the phone's Mac installs a build when it arrives,
  or when the phone is plugged in within two hours. `rapid phone status`
  says whether the phone is ready; `rapid phone clean` frees the build folder
  (often 10 to 20 GB). `rapid phone help` lists the rest.
- **The project's own command**, when it already has one (a `phone` script,
  a make target): save that instead.
- **Expo without a Mac that can build:** an EAS internal build,
  `npx eas-cli build -p ios --profile preview --non-interactive --no-wait`.
  It needs an Expo account, a `preview` profile with internal distribution,
  and the phone registered once (`npx eas-cli device:create`). The reply
  gives the build's install link instead of "on your phone".

## Setting it up

Offer it once per project, at onboarding or the first bind in a project that
is an iPhone app: an `*.xcodeproj` / `*.xcworkspace` at the top or in `ios/`,
or a `package.json` that depends on `expo`. One line: `This is an iPhone app.
Want every merge on your phone by itself? Say "phone builds".` Write
`- Phone builds: off` after offering, so it is asked only once.

When the user turns it on, get the machine ready yourself and run the first
build; ask only for what needs their hands:

1. **Xcode** on the Mac that builds and on the phone's Mac (no simulator
   needed), opened once with its licence accepted. Check with `rapid phone
   status`.
2. **Which Mac the phone plugs into.** This one → nothing to set. Another Mac
   → its ssh name in `~/.rapid/phone.conf` (`host=<name>`), check `ssh
   <name> true` works without a password, and that the same rapid version is
   installed there (the script runs from the same path).
3. **The phone:** plugged in, unlocked, "Trust" tapped, Developer Mode on
   (Settings → Privacy & Security → Developer Mode), and registered on the
   Apple developer team that signs the app. `rapid phone status` and the
   first install say exactly which of these is missing.
4. **The watcher**, when the phone is on another Mac or not always plugged
   in: `rapid phone watch on` on the phone's Mac.
5. Run `rapid phone` once, show "On the phone: …", then save the setting.

## After every merge

With `- Phone builds: on`, after a batch lands on `main` (`push`, `merge`,
`carpool` or autoship; `references/push.md` step 16), run the command from
the repo, in the background if your harness tells you when a background
command ends, else wait for it (up to 15 minutes). It builds the newest
`main`, so a quick second merge is covered too: `rapid phone` builds once
more after the running build instead of building twice.

- **Reply:** one line under the merge headline. `📱 Building for your phone
  (a few minutes)` while it runs, then `📱 On your phone: <app> <version>
  (<build>) · main@<sha>` when it's installed, or `📱 Built, waiting for the
  phone: <what's missing>` (not plugged in, Developer Mode off, …).
- **A failed build** is a blocker like any other: read the log, fix it, and
  build again. Only a step that needs the user's hands (plugging in, tapping
  Trust, a password) goes to them.
- **In a live collab** the driver runs it after its merges. It is delivery,
  not testing, so the "driver never tests" rule doesn't apply. Riders don't
  run it after their own commits (they don't merge); `phone here` from a
  rider builds its lane when the user asks.
- **Not after every commit:** only merges to `main`. `phone here` is the way
  to see unshipped work.
- **Signing needs the Mac's Keychain**, so run it from a shell on the Mac
  that builds, not over ssh.
- **Disk:** the build folder is reused so each build only recompiles what
  changed. If the disk is tight, `rapid phone clean` after the user has the
  build.
