# rapid build — every merge goes on the user's phone

Read this when the user says `build` / `build here` / `build on` / `build off`
(or `rapid build …`), when a project with a phone app is bound for the first
time, or after a merge.

Rapid lands every batch on `main` right away. `rapid build` puts that `main`
where the user tries it right away too: for a phone app, on their phone,
minutes after it merged. TestFlight stays only-when-asked.

## The setting: on by default

`rapid build` is a rapid setting like autoship, not a one-off:

- **The default for every project** is `"build"` in `~/.rapid/config.json`.
  It is **on** unless set off. `build on everywhere` / `build off everywhere`
  in a chat, or `rapid build on` / `rapid build off` in a terminal, change it.
- **One project's own setting** wins over the default: `- Build: on` or
  `- Build: off` under `## Always` in `~/.rapid/projects/<repo-name>.md`.
  `build on` / `build off` in a chat write it. A project that builds in its
  own way adds its command: `- Build: on · <command>` (no command =
  `rapid build`). Older docs say `- Phone builds:`, which means the same.
- **It only does something for a project that has a phone app.** For a web
  app, `main` already deploys itself, so there is nothing to build. A repo
  that holds both, a web app and a phone app (`app/`, `mobile/`), builds the
  phone app.
- Dash shows it on each session of a project with a phone app ("Build on" /
  "Build off"). `rapid build setting` says which it is and where that comes
  from.

| Words (in a chat) | What happens |
|---|---|
| `build` (bare word) | Put the newest `main` on the phone now. |
| `build here` | Put this worktree on the phone as it is, unshipped work included. |
| `build on` / `build off` | This project, saved in its rules. One-line reply. |
| `build on everywhere` / `build off everywhere` | The default for every project (`config.json`). |

## Each platform has its own process

`rapid build` (`references/build/build.sh`) looks at what the repo holds and
runs that platform's process. Add a platform as its own script beside the
others.

- **iPhone, Xcode or Expo** (`references/build/ios.sh`). Builds the newest
  `main` in a private copy of the repo (nobody's folder changes), Release,
  signed for development, and installs it on the phone with Apple's
  `devicectl`.
  - The app can sit in a folder of the repo (`app/`, `mobile/`): it is found
    from where the command runs, or as the one app folder in the repo.
  - An Expo app gets its packages installed, its iPhone project made with
    `expo prebuild` (made again when `app.json` or `package.json` changed;
    never when the native project is kept in git), and its pods. The Expo
    development client is left out of the build copy: it does nothing in a
    Release build.
  - A project with no signing team is signed with `team=` from
    `~/.rapid/build.conf`, the app's `appleTeamId`, or this Mac's Apple
    Development certificate. Crash-report tools don't upload symbols from a
    phone build (Sentry would stop the build without its sign-in).
  - The phone can be plugged into this Mac or into another Mac reachable by
    ssh (`host=<ssh name>` in `~/.rapid/build.conf`): the app is sent there
    and that Mac installs it. `rapid build watch on` on the phone's Mac
    installs a build when it arrives, or when the phone is plugged in within
    two hours.
  - `rapid build status` says whether the phone is ready, `rapid build clean`
    frees the build folder (often 10 to 20 GB), `rapid build help` lists the
    rest.
- **Expo without a Mac that can build:** an EAS internal build, saved as the
  project's command: `- Build: on · npx eas-cli build -p ios --profile
  preview --non-interactive --no-wait`. It needs an Expo account, a `preview`
  profile with internal distribution, and the phone registered once (`npx
  eas-cli device:create`). The reply gives the install link instead of "on
  your phone".
- **Android:** no process yet. `rapid build` says so.
- **Web:** nothing to build; `main` deploys itself.

## The first time in a project with a phone app

With build on (the default) and a phone app in the repo, get the machine
ready yourself on the first merge and do the first build; ask only for what
needs the user's hands. Say once, in one line, what is happening: `Every
merge goes on your phone (rapid build). Say "build off" to stop.`

1. **Xcode** on the Mac that builds and on the phone's Mac (no simulator
   needed), opened once with its licence accepted. `rapid build status`
   checks.
2. **Which Mac the phone plugs into.** This one: nothing to set. Another Mac:
   its ssh name in `~/.rapid/build.conf` (`host=<name>`); check `ssh <name>
   true` works without a password and that the same rapid version is
   installed there (the script runs from the same path).
3. **The phone:** plugged in, unlocked, "Trust" tapped, Developer Mode on
   (Settings → Privacy & Security → Developer Mode), and registered on the
   Apple developer team that signs the app. `rapid build status` and the
   first install say exactly which of these is missing.
4. **The watcher**, when the phone is on another Mac or not always plugged
   in: `rapid build watch on` on the phone's Mac.

If something only the user can do is missing (no iPhone, no Apple developer
account), say what it is once per session, not after every merge.

## After every merge

With build on, after a batch lands on `main` (`push`, `merge`, `carpool` or
autoship; `references/push.md` step 16), run the project's command (no
command = `rapid build`) from the repo. Run it in the background if your
harness tells you when a background command ends, else wait for it (up to 15
minutes). It builds the newest `main`, so a quick second merge is covered
too: a build asked for during a build makes the running one build the newest
`main` again, instead of two builds side by side.

- **Reply:** one line under the merge headline. `📱 Building for your phone
  (a few minutes)` while it runs, then `📱 On your phone: <app> <version>
  (<build>) · main@<sha>` once installed, or `📱 Built, waiting for the
  phone: <what's missing>`.
- **A failed build** is a blocker like any other: read the cause it prints,
  fix it, and build again. Only a step that needs the user's hands goes to
  them.
- **In a live collab** the driver runs it after its merges. It is delivery,
  not testing, so the "driver never tests" rule doesn't apply. Riders don't
  run it after their own commits (they don't merge); `build here` from a
  rider puts its lane on the phone when the user asks.
- **Only merges to `main`**, not every commit. `build here` is the way to see
  unshipped work.
- **Signing needs the Mac's Keychain**, so run it from a shell on the Mac
  that builds, not over ssh.
- **Disk:** the build folder is reused so each build only recompiles what
  changed. If the disk is tight, `rapid build clean` after the user has the
  build.
