#!/bin/zsh
# rapid build · iPhone — puts an iPhone app (Xcode or Expo) on the phone without TestFlight.
# Run it as `rapid build …` (build.sh picks this for an iPhone app). It is also what rapid
# runs after every merge while the build setting is on; see references/build.md.
#
# The phone can be plugged into this Mac, or into another Mac reachable over ssh:
# set that once in ~/.rapid/build.conf as `host=<ssh name>` (or PHONE_HOST=<ssh name>).
# With no host set, this Mac builds and installs.
#
# On the Mac that builds, in the project's folder or any worktree of it:
#   rapid build                 builds the newest code on GitHub's main branch and installs it
#                               (on the other Mac: sends the app there, and it installs it)
#   rapid build --here          builds this folder exactly as it is: work that is not on GitHub yet
#   rapid build --branch NAME   builds that branch
#   more: --debug (the default is Release, the kind of build TestFlight gets),
#         --scheme NAME, --no-install (build and send only)
#   rapid build clean           frees the space the build folders take (often 10 to 20 GB);
#                         the next build starts from nothing, so it takes a few minutes longer
# On the Mac the phone is plugged into:
#   rapid build install         installs the newest build that was sent over
#   rapid build status          is the phone ready, and which builds are here
#   rapid build watch on|off    on: a build installs by itself when it arrives, or when the phone
#                         is plugged in within two hours of it arriving
#
# The build is signed for development, so it only runs on a phone that is registered on
# the Apple developer team, with Developer Mode on. Both Macs need Xcode, without any
# simulator: the building Mac builds with it, the phone's Mac uses its installer (devicectl).
# An Expo app gets its native project made first (expo prebuild) when it has none.

setopt null_glob
zmodload zsh/datetime
HERE=${0:A:h}
BOX=~/Library/Caches/rapid-build                  # builds live here, on both Macs
IN=$BOX/incoming                                   # on the phone's Mac: what was sent
CONF=${RAPID_HOME:-$HOME/.rapid}/build.conf; [[ -r $CONF ]] || CONF=${CONF:h}/phone.conf
HOST=${PHONE_HOST:-$( [[ -r $CONF ]] && sed -n 's/^host=//p' $CONF | tail -1 )}
HOST=${HOST:-local}                                # the Mac the phone is plugged into; "local" = this one
THERE="the Mac the phone is on ($HOST)"
XCODE=/Applications/Xcode.app
LABEL=com.rapid.build                              # the watcher on the phone's Mac
PLIST=~/Library/LaunchAgents/$LABEL.plist
LOG=~/Library/Logs/rapid-build.log
WAIT=7200                                          # seconds a build waits for the phone to be plugged in
say() { print -P "%F{cyan}▸%f ${1//\%/%%}"; }
ok()  { print -P "%F{green}✔%f ${1//\%/%%}"; }
die() { print -P "%F{red}✘%f ${1//\%/%%}" >&2; exit ${2:-1}; }

# ---------------------------------------------------------------- building

# A commit of this folder exactly as it is now, new and uncommitted files included.
# Nothing in the folder changes and no branch moves: git only stores the files.
snapshot() {
  local idx=$(mktemp -u -t build-index) tree
  cp "$(git rev-parse --path-format=absolute --git-path index)" $idx 2>/dev/null
  GIT_INDEX_FILE=$idx git add -A >/dev/null 2>&1
  tree=$(GIT_INDEX_FILE=$idx git write-tree 2>/dev/null); rm -f $idx
  [[ -n $tree ]] || die "Could not read this folder's files."
  if [[ $tree == $(git rev-parse 'HEAD^{tree}') ]]; then git rev-parse HEAD
  else git commit-tree $tree -p HEAD -m "rapid build: this folder as it is" </dev/null; fi
}

# Single files the project keeps out of git (keys, local settings) are needed to build, so
# they are copied into the build copy: from the project's main folder, then from this one
# (this one wins). Whole ignored folders (build output, packages) and anything inside a
# dot-folder (.claude, .vscode) are not copied.
local_files() {
  local top=$1 src=$2 main from f; local -aU got dirs
  main=$(git -C $top worktree list --porcelain | sed -n '1s/^worktree //p')
  dirs=( $main $top )
  for from in $dirs; do
    [[ -d $from ]] || continue
    git -C $from ls-files -o -i --exclude-standard --directory -z 2>/dev/null | while IFS= read -r -d '' f; do
      [[ $f == */ || $f == .*/* || $f == */.*/* || ${f:t} == .DS_Store || $f == *.log || $f == *.log.* ]] && continue   # not folders, tools' dot-folders, logs
      [[ -f $from/$f && ! -L $from/$f ]] || continue
      (( $(stat -f %z $from/$f) <= 1048576 )) || continue
      mkdir -p $src/${f:h} && cp -p $from/$f $src/$f && got+=($f)
    done
  done
  (( $#got )) && say "With this Mac's own files for the project: ${(j:, :)got}"
}

# The folder of the repo the app is in, relative to the top ("" = the top itself): the folder
# this was run from or one above it, else the only app folder one or two levels down.
is_app() { local -a x; x=( $1/*.xcworkspace $1/ios/*.xcworkspace $1/*.xcodeproj $1/ios/*.xcodeproj ); (( $#x )) || (cd $1 && is_expo); }
appdir() {
  local top=$1 rel=${2#/} d; local -a hits
  while :; do
    is_app $top/$rel && { print -r -- $rel; return 0; }
    [[ -z $rel ]] && break
    [[ $rel == */* ]] && rel=${rel:h} || rel=
  done
  for d in $top/*(/) $top/*/*(/); do
    [[ ${d:t} == (node_modules|Pods|build|dist|.*) || $d == */node_modules/* || $d == */ios || $d == */android ]] && continue
    is_app $d && hits+=(${d#$top/})
  done
  (( $#hits == 1 )) && { print -r -- $hits[1]; return 0; }
  return 1
}

# The Apple team to sign with: team= in ~/.rapid/phone.conf, else the app's appleTeamId, else
# the team of this Mac's Apple Development certificate.
team_id() {
  local t
  [[ -r $CONF ]] && t=$(sed -n 's/^team=//p' $CONF | tail -1)
  [[ -z $t && -f app.json ]] && t=$(python3 -c 'import json;print(json.load(open("app.json")).get("expo",{}).get("ios",{}).get("appleTeamId",""))' 2>/dev/null)
  [[ -z $t ]] && t=$(security find-certificate -c "Apple Development" -p 2>/dev/null | openssl x509 -noout -subject 2>/dev/null | sed -n 's/.*OU *= *\([A-Z0-9]*\).*/\1/p')
  [[ -n $t ]] && print -r -- $t
}

# An Expo app: package.json depends on expo.
is_expo() { [[ -f package.json ]] && grep -q '"expo"[[:space:]]*:' package.json; }

# Gets a JavaScript app ready to build in the folder it is built in: its packages, for an Expo
# app with no native project the native project (expo prebuild, which also installs the pods),
# and the pods when they are missing or out of date. A plain Xcode project needs none of this.
prepare() {
  local log=$BOX/$name/prepare.log; : > $log
  if [[ -f package.json ]]; then
    local -a inst
    if   [[ -f bun.lockb || -f bun.lock ]]; then inst=(bun install --frozen-lockfile)
    elif [[ -f pnpm-lock.yaml ]];         then inst=(pnpm install --frozen-lockfile)
    elif [[ -f yarn.lock ]];              then inst=(yarn install --frozen-lockfile)
    elif [[ -f package-lock.json ]];      then inst=(npm ci)
    else                                       inst=(npm install); fi
    local lock; for lock in bun.lockb bun.lock pnpm-lock.yaml yarn.lock package-lock.json package.json; do [[ -f $lock ]] && break; done
    if [[ ! -d node_modules || $lock -nt node_modules/.rapid-build ]]; then
      say "Installing the app's packages (${inst[*]})…"
      CI=1 $inst >> $log 2>&1 || { tail -15 $log; die "Installing the packages failed. Log: $log"; }
      mkdir -p node_modules && : > node_modules/.rapid-build
    fi
  fi
  # An Expo app's iPhone project is made from its config (app.json, package.json): made when
  # missing, and made again when the config changed since it was made, or it builds stale.
  local -a native; native=( ios/*.xcworkspace ios/*.xcodeproj *.xcworkspace *.xcodeproj )
  # A native project kept in git is the app's own code: it is never made again.
  if is_expo && [[ -z $(git ls-files ios 2>/dev/null | head -1) ]] && { (( ! $#native )) || git rev-parse -q --git-dir >/dev/null 2>&1; }; then
    local cfg=$(cat app.json app.config.* package.json 2>/dev/null | shasum | cut -c1-16)
    if (( ! $#native )) || [[ $(cat ios/.rapid-build-config 2>/dev/null) != $cfg ]]; then
      say "Making the iPhone project for this Expo app (expo prebuild)…"
      CI=1 npx --yes expo prebuild --platform ios --no-install >> $log 2>&1 || { tail -15 $log; die "expo prebuild failed. Log: $log"; }
      print -r -- $cfg > ios/.rapid-build-config
      rm -f ios/Pods/Manifest.lock ios/.rapid-build-nodev
    fi
  fi
  # A phone build is the app itself, the kind TestFlight gets, so in the build copy an Expo app
  # leaves out its development client (expo-dev-client): it does nothing in a Release build,
  # and it can need a newer Xcode than the app does. The user's own folder is never changed.
  local nodev=0
  if [[ $PWD == $BOX/* ]] && is_expo && grep -q '"expo-dev-client"' package.json; then
    node -e '
      const fs = require("fs"), p = JSON.parse(fs.readFileSync("package.json", "utf8"));
      const a = ((p.expo ||= {}).autolinking ||= {});
      a.exclude = [...new Set([...(a.exclude || []), "expo-dev-client", "expo-dev-launcher", "expo-dev-menu", "expo-dev-menu-interface"])];
      fs.writeFileSync("package.json", JSON.stringify(p, null, 2) + "\n");' >> $log 2>&1 && nodev=1
  fi
  local d; for d in ios .; do
    [[ -f $d/Podfile ]] || continue
    if (( nodev )) && [[ ! -e $d/.rapid-build-nodev ]]; then rm -f $d/Pods/Manifest.lock; : > $d/.rapid-build-nodev; fi
    if [[ ! -d $d/Pods ]] || ! cmp -s $d/Podfile.lock $d/Pods/Manifest.lock; then
      say "Installing the iPhone pods…"
      (cd $d && pod install) >> $log 2>&1 || { tail -15 $log; die "pod install failed. Log: $log"; }
    fi
  done
  return 0
}

# One build of the newest main at a time per project. A build asked for while one runs (a
# second merge right after the first) makes the running one build the newest main again when
# it is done, instead of building twice side by side.
latest() {
  mkdir -p $BOX
  local common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) lock
  [[ -n $common ]] || { build "$@"; return; }
  lock=$BOX/.lock-$(print -rn -- $common | md5 -q)
  if ! mkdir $lock 2>/dev/null; then
    if kill -0 "$(<$lock/pid)" 2>/dev/null; then
      : > $lock/again
      say "A phone build of this project is running. The newest main goes on the phone right after it."
      return 0
    fi
    rm -rf $lock; mkdir $lock
  fi
  print -r -- $$ > $lock/pid
  local rc
  while :; do
    rm -f $lock/again
    ( build "$@" ); rc=$?
    [[ -e $lock/again ]] || break
    say "More code landed during the build: building the newest main again."
  done
  rm -rf $lock
  return $rc
}

build() {
  local config=Release install=1 scheme= here=0 branch=
  while (( $# )); do
    case $1 in
      --debug) config=Debug ;; --release) config=Release ;; --no-install) install=0 ;;
      --here) here=1 ;;
      --branch) branch=$2; shift ;;
      --scheme) scheme=$2; shift ;;
      -*) die "unknown option $1 (see: rapid build help)" ;;
      *) scheme=$1 ;;
    esac
    shift
  done
  [[ -d $XCODE ]] || die "This Mac has no Xcode, so it cannot build."
  (( here )) && [[ -n $branch ]] && die "--here and --branch cannot go together."
  local top=$(git rev-parse --show-toplevel 2>/dev/null) app=
  if [[ -n $top ]]; then
    # The app may sit in a folder of the repo (app/, mobile/): where this was run, a folder
    # above it, or the one app folder found below the top.
    app=$(appdir $top ${PWD#$top}) || die "No iPhone app here: no Xcode project (or ios/ folder) and no Expo app, in this folder, above it, or in one folder of the repo. Run rapid build inside the app's folder."
    cd $top/$app
  fi
  local -a found schemes
  found=( *.xcworkspace ios/*.xcworkspace *.xcodeproj ios/*.xcodeproj )
  (( $#found )) || is_expo || die "No Xcode project in this folder (or in its ios/ folder), and it is not an Expo app. Run rapid build inside the project."
  local proj=$found[1] name
  # An Expo app may have no native project until it is made, so it is named after its folder.
  if [[ -n $proj ]]; then name=${proj:t:r}
  else name=${${top:-$PWD}:t}; [[ -n $top ]] && name=${$(git rev-parse --path-format=absolute --git-common-dir):h:t}; fi
  local dd=$BOX/$name log=$BOX/$name/build.log what; mkdir -p $dd
  # The Swift packages live in one folder per project that the project's own build scripts use
  # too (verify, string sync and TestFlight builds can share it), so the Mac keeps one copy, not one
  # per build. `rapid build clean` leaves it alone: downloading them again is slow on this Mac.
  local pkgs=~/Library/Caches/swift-packages/$name
  if [[ -d $dd/SourcePackages && ! -e $pkgs ]]; then
    mkdir -p ${pkgs:h} && mv $dd/SourcePackages $pkgs
    # The packages' state file names their folder; point it at the new one so nothing downloads again.
    [[ -f $pkgs/workspace-state.json ]] && sed -i '' "s|$dd/SourcePackages|$pkgs|g" $pkgs/workspace-state.json
  fi
  rm -rf $dd/SourcePackages; mkdir -p $pkgs

  # Which code, and where it is built
  if [[ -z $top ]]; then
    [[ -z $branch ]] || die "--branch needs a git project."
    what="this folder as it is"
  else
    local sha ref n
    if (( here )); then
      sha=$(snapshot) || exit 1
      n=$(git status --porcelain | wc -l | tr -d ' ')
      what="this folder as it is ($(git branch --show-current)@$(git rev-parse --short=8 HEAD)$( (( n )) && print -n " + $n unsaved files"))"
    else
      local fetched=1 ahead
      GIT_TERMINAL_PROMPT=0 git fetch -q origin 2>/dev/null || fetched=0
      if [[ -n $branch ]]; then
        ref=origin/$branch; git rev-parse -q --verify "$ref^{commit}" >/dev/null || ref=$branch
      else
        ref=$(git symbolic-ref -q --short refs/remotes/origin/HEAD) || ref=origin/main
      fi
      sha=$(git rev-parse -q --verify "$ref^{commit}") || die "This project has no ${ref#origin/} branch."
      (( fetched )) || say "GitHub could not be reached, so this is the newest code this Mac already has."
      what="${ref#origin/}@${sha[1,8]} \"$(git log -1 --format=%s $sha | cut -c1-60)\""
      ahead=$(git rev-list --count $sha..HEAD 2>/dev/null); n=$(git status --porcelain | wc -l | tr -d ' ')
      (( ${ahead:-0} + n )) && say "Not in this build: work in this folder that is not on ${ref#origin/} (${ahead:-0} commits, $n unsaved files). To build this folder instead: rapid build --here"
    fi
    # A private copy of the project at that commit. Nobody's folder is touched, and because
    # the copy stays in one place, each build only recompiles what changed.
    local src=$dd/src common=$(git rev-parse --path-format=absolute --git-common-dir)
    [[ -d $src/.git ]] && git -C $src checkout -q -f --detach $sha 2>/dev/null || {
      rm -rf $src
      git clone -q --shared --no-checkout $common $src && git -C $src checkout -q -f --detach $sha \
        || die "Could not make the build copy in $src"
    }
    git -C $src clean -qfd          # ignored folders (packages, a made native project) stay, so the next build is quick
    local_files $top $src
    cd $src/$app
  fi
  prepare || exit 1
  found=( *.xcworkspace ios/*.xcworkspace *.xcodeproj ios/*.xcodeproj )
  (( $#found )) || die "No Xcode project to build after getting the project ready. Log: $BOX/$name/prepare.log"
  proj=$found[1]; local flag=-project; [[ $proj == *.xcworkspace ]] && flag=-workspace

  if [[ -z $scheme ]]; then
    schemes=( ${proj:r}.xcodeproj/xcshareddata/xcschemes/*.xcscheme(:t:r) )
    (( ${schemes[(Ie)$name]} )) && scheme=$name || scheme=${schemes[1]:-$name}
  fi
  say "Building $scheme ($config): $what"
  say "This takes 2 to 6 minutes. Log: ${log/#$HOME/~}"
  local had=0 built=0; [[ -d $dd/Build ]] && had=1
  # A project with no signing team (a freshly made Expo project) gets this Mac's.
  local -a teamflag; local tm
  if ! grep -q 'DEVELOPMENT_TEAM = [A-Z0-9]' ${proj:r}.xcodeproj/project.pbxproj 2>/dev/null && tm=$(team_id); then
    teamflag=(DEVELOPMENT_TEAM=$tm CODE_SIGN_STYLE=Automatic); say "Signing with team $tm"
  fi
  # A phone build is for this phone only: crash-report tools don't upload its symbols
  # (Sentry would stop the build without its sign-in).
  xcb() { SENTRY_DISABLE_AUTO_UPLOAD=true xcodebuild $flag $proj -scheme $scheme -configuration $config -destination 'generic/platform=iOS' \
            -derivedDataPath $dd -clonedSourcePackagesDirPath $pkgs -allowProvisioningUpdates $teamflag ${=PHONE_XCODE_FLAGS} build > $log 2>&1; }
  xcb && built=1
  # Leftovers from building different code (another branch, older packages) can break a
  # build that is fine. Those errors look like this; then it is built once more from clean.
  if (( ! built && had )) && grep -qE "cannot load underlying module|no such module|compiled with (a different|an older|a newer)|is out of date and needs to be rebuilt|has been modified since the (module|precompiled)|malformed or corrupted" $log; then
    say "The build folder had leftovers from different code. Building once more from clean (about 5 minutes)…"
    cp $log $log.first
    rm -rf $dd/Build $dd/ModuleCache.noindex $dd/CompilationCache.noindex $dd/SDKExplicitPrecompiledModules
    xcb && built=1
  fi
  if (( ! built )); then
    # the compiler's errors, and the message of a build script that failed (just above its exit line)
    { grep -E '^[^ |].*: error: |^error: |is not installed' $log
      grep -B8 'Command PhaseScriptExecution failed' $log | grep -E 'Error|error' ; } | sort -u | head -12
    grep -qE 'errSecInternalComponent|User interaction is not allowed' $log \
      && die "Signing needs this Mac's Keychain, which is locked over SSH. Run rapid build from a terminal or an agent chat on the Mac itself."
    die "The build failed. Full log: $log"
  fi
  local -a apps; apps=( $dd/Build/Products/$config-iphoneos/*.app(om) )
  (( $#apps )) || die "The build finished but made no app. Full log: $log"
  local app=$apps[1] slug=${name// /-}
  local ver=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' $app/Info.plist 2>/dev/null)
  local num=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' $app/Info.plist 2>/dev/null)
  local info="${app:t:r} $ver ($num) · $what · ${config:l} build, $(date '+%d %b %H:%M')"
  say "Built: $info"

  # Until the note that names the build is written (last), nothing of it can be installed.
  if [[ $HOST == local ]]; then
    mkdir -p $IN; rm -f $IN/$slug.info
    rsync -a --delete $app/ $IN/$slug.app/
    print -r -- "${app:t}" > $IN/$slug.name; print -r -- "$info" > $IN/$slug.info
    if (( install )); then arrived $slug; fi
    return
  fi
  local R=Library/Caches/rapid-build/incoming
  ssh -o BatchMode=yes -o ConnectTimeout=8 $HOST "mkdir -p $R && rm -f $R/$slug.info" 2>/dev/null \
    || die "$THERE is not reachable (asleep, or off the network?). The app is built: run rapid build again when it is awake."
  say "Sending to $THERE (only what changed since the last build)…"
  rsync -az --delete $app/ $HOST:$R/$slug.app/ || die "Sending failed."
  print -r -- "${app:t}" | ssh -o BatchMode=yes $HOST "cat > $R/$slug.name"
  print -r -- "$info"    | ssh -o BatchMode=yes $HOST "cat > $R/$slug.info"
  # The same script on the other Mac: the same path under its home folder, unless told otherwise.
  local there=${PHONE_REMOTE_SCRIPT:-${HERE/#$HOME/\~}/ios.sh}
  if (( install )); then ssh -o BatchMode=yes $HOST "zsh $there arrived $slug"
  else say "Sent. On $THERE: rapid build install"; fi
}

# Frees the space the build folders take on this Mac. What was sent to the phone's Mac stays.
clean() {
  local d before=$(df -k ~ | awk 'END{print $4}')
  pgrep -f "derivedDataPath $BOX" >/dev/null && die "A phone build is running. Try again when it is done."
  for d in $BOX/*(/); do [[ $d == $IN ]] || rm -rf $d; done
  ok "Freed $(( ($(df -k ~ | awk 'END{print $4}') - before) / 1048576 )) GB. The next phone build of each project starts from nothing, so it takes a few minutes longer."
}

# ---------------------------------------------------------------- installing (the phone's Mac)

# Apple's device tool, from Xcode itself: xcrun alone may look in the Command Line Tools.
DC() { DEVELOPER_DIR=$XCODE/Contents/Developer xcrun devicectl "$@"; }

# Is an iPhone or iPad on a cable right now? Costs nothing, so the watcher asks this often.
on_cable() { ioreg -p IOUSB -w0 2>/dev/null | grep -qE '\+-o (iPhone|iPad)'; }

# The phone as Apple's installer sees it: sets UDID, DEVMODE, PAIRED, VIA and DEVNAME.
# Returns 3 when there is none, 5 when Xcode is not ready on this Mac.
device() {
  [[ -d $XCODE ]] || return 5
  local json=$(mktemp -t build-devices) out row; local -a f
  out=$(DC list devices --json-output $json 2>&1) || {
    rm -f $json
    [[ $out == *icense* ]] && return 5
    DEVELOPER_DIR=$XCODE/Contents/Developer xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1 || return 5
    return 3
  }
  row=$(python3 -c '
import json, sys
best = None
for x in json.load(open(sys.argv[1])).get("result", {}).get("devices", []):
    hw, cp, dp = (x.get(k) or {} for k in ("hardwareProperties", "connectionProperties", "deviceProperties"))
    if hw.get("deviceType") not in ("iPhone", "iPad") or hw.get("reality", "physical") != "physical":
        continue
    via = cp.get("transportType")          # missing for a phone this Mac only remembers
    if not via:
        continue
    row = (0 if via == "wired" else 1, hw.get("udid") or x.get("identifier") or "-",
           dp.get("developerModeStatus") or "-", cp.get("pairingState") or "-",
           "cable" if via == "wired" else "Wi-Fi", dp.get("name") or hw.get("marketingName") or "iPhone")
    if best is None or row < best:
        best = row
if best:
    print("\t".join(best[1:]))' $json 2>/dev/null); rm -f $json
  [[ -n $row ]] || return 3
  f=( "${(@ps:\t:)row}" )
  UDID=$f[1] DEVMODE=$f[2] PAIRED=$f[3] VIA=$f[4] DEVNAME=$f[5]
}

# The phone, or stop and say what to do. Exit codes: 3 no phone, 4 Developer Mode,
# 5 Xcode not ready, 6 the phone does not trust this Mac (and 7, from the install: the
# rapid build is out of space). The watcher keeps waiting on all of these.
need_device() {
  device; case $? in
    0) ;;
    5) [[ -d $XCODE ]] || die "This Mac has no Xcode. Install it from the App Store (no simulator needed) and open it once. Then: rapid build install" 5
       die "Xcode on this Mac is not ready. Open Xcode once, agree to the licence and let it finish installing its parts (skip any simulator). Then: rapid build install" 5 ;;
    *) die "No iPhone found. Plug it into this Mac, unlock it and tap Trust if it asks. Then: rapid build install" 3 ;;
  esac
  if [[ $PAIRED == unpaired ]]; then
    DC manage pair --device $UDID >/dev/null 2>&1
    die "The phone does not trust this Mac yet. Unlock it and tap Trust. Then: rapid build install" 6
  fi
  [[ $DEVMODE == disabled ]] && die "Developer Mode is off on the phone. Settings → Privacy & Security → Developer Mode → on (the phone restarts). Then: rapid build install" 4
  return 0
}

install_app() {
  local slug=$1 real info stage out rc id
  local -a infos; infos=( $IN/*.info(om) )
  [[ -n $slug ]] || { (( $#infos )) || die "No build is here. On the Mac that builds, in the project folder: rapid build"; slug=${infos[1]:t:r}; }
  local app=$IN/$slug.app
  [[ -d $app && -r $IN/$slug.info ]] || die "No finished build called $slug here."
  info=$(<$IN/$slug.info); real=$slug.app; [[ -r $IN/$slug.name ]] && real=$(<$IN/$slug.name)

  need_device

  # a development build only opens on phones its signing profile lists
  if [[ -f $app/embedded.mobileprovision ]]; then
    local prof=$(security cms -D -i $app/embedded.mobileprovision 2>/dev/null)
    if [[ -n $prof && $prof != *ProvisionsAllDevices* && ${(L)prof//-/} != *${(L)UDID//-/}* ]]; then
      die "This phone is not registered for development builds on the Apple developer team, so iOS would refuse the app. Its ID is $UDID: add it at developer.apple.com → Devices, then build again."
    fi
  fi

  # under its real name: the folder was renamed on the way over if the name has spaces
  stage=$(mktemp -d -t build-install); mkdir -p $stage/Payload
  cp -Rc $app $stage/Payload/$real 2>/dev/null || cp -R $app $stage/Payload/$real
  say "Installing on $DEVNAME (over $VIA): $info"
  out=$(DC device install app --device $UDID $stage/Payload/$real 2>&1); rc=$?; rm -rf $stage
  if (( rc )); then
    if [[ $out =~ '([0-9]+) bytes needed, ([0-9]+) bytes available' ]]; then
      die "The phone is out of space: the app needs $(( (match[1] + 1048575) / 1048576 )) MB free and the phone has $(( match[2] / 1048576 )) MB. Free some space on the phone. Then: rapid build install" 7
    fi
    print -r -- "$out" | grep -v '^ *$' | tail -6; die "The install failed. Unlock the phone, then: rapid build install"
  fi
  print -r -- "$info" > $IN/$slug.installed
  # open it, so it is plain which build is on the phone (only works while the phone is unlocked)
  id=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' $app/Info.plist 2>/dev/null)
  [[ -n $id ]] && DC device process launch --device $UDID --terminate-existing $id >/dev/null 2>&1
  ok "On the phone: $info"
}

# Called by the building Mac once a build is completely here. With the watcher on, the
# watcher installs it (it runs in this Mac's desktop session) and this reports what happens.
arrived() {
  local slug=$1 i now=
  [[ -r $IN/$slug.info ]] || die "No finished build called $slug here."
  if ! launchctl print gui/$UID/$LABEL >/dev/null 2>&1; then install_app $slug; return; fi
  rm -f $IN/$slug.state; print -r -- $EPOCHSECONDS > $IN/.arrived        # wakes the watcher
  for (( i = 0; i < 100; i++ )); do
    sleep 2; now=; [[ -r $IN/$slug.state ]] && now=$(<$IN/$slug.state)
    case $now in
      installed*) ok "On the phone: $(<$IN/$slug.info)"; return 0 ;;
      failed*)    die "${now#failed: }" ;;
      waiting*)   break ;;
    esac
  done
  say "On this Mac, not on the phone yet: $(<$IN/$slug.info)"
  say "${${now#waiting: }:-The phone watcher on this Mac has not answered: run rapid build install here}"
  [[ -n $now ]] && say "It installs by itself once that is done, for the next two hours. After that, on this Mac: rapid build install"
  return 0
}

newer()  { [[ ! -e $2 || $1 -nt $2 ]]; }             # zsh's own -nt is false when the second file is missing
# a build that is here and neither installed nor given up on
pending() { newer $IN/$1.info $IN/$1.installed && newer $IN/$1.info $IN/$1.gaveup; }
notify() { osascript -e 'on run a' -e 'display notification (item 1 of a) with title "rapid build"' -e 'end run' -- "$1" >/dev/null 2>&1; }
plain()  { print -r -- "$1" | sed $'s/\e\\[[0-9;]*m//g' | grep -v '^ *$' | tail -1 | sed -E 's/^(✘|▸|✔) //'; }

# Run by the watcher: installs every build that is not on the phone yet, newest first,
# and waits up to two hours for the phone. Then it stops until the next build arrives.
deliver() {
  local slug info out rc key last= told= fails=0 next=0 look=0 try start=$EPOCHSECONDS msg
  while :; do
    slug=; for info in $IN/*.info(om); do
      pending ${info:t:r} && { slug=${info:t:r}; break; }
    done
    [[ -n $slug ]] || return 0
    key="$slug $(stat -f %m $IN/$slug.info)"
    [[ $key == $last ]] || { last=$key next=0 look=0 told= fails=0 start=$EPOCHSECONDS; print "$(date '+%d %b %H:%M:%S') new: $(<$IN/$slug.info)"; }

    # a phone on the cable is tried at once (again every 10 s if it is not ready);
    # without one, a full look every 30 s also finds a phone on Wi-Fi
    try=0
    if on_cable; then (( EPOCHSECONDS >= next )) && try=1
    elif (( EPOCHSECONDS >= look )); then try=1 look=$(( EPOCHSECONDS + 30 )); fi
    if (( try )); then
      on_cable && print -r -- "installing" > $IN/$slug.state
      out=$( install_app $slug 2>&1 ); rc=$?; msg=$(plain "$out"); next=$(( EPOCHSECONDS + 10 ))
      case $rc in
        0) print -r -- "installed" > $IN/$slug.state; print "$(date '+%d %b %H:%M:%S') $msg"; notify "$msg"; continue ;;
        3|4|5|6|7) print -r -- "waiting: $msg" > $IN/$slug.state
           [[ $told == $rc ]] || { told=$rc; print "$(date '+%d %b %H:%M:%S') waiting: $msg"; (( rc == 3 )) || notify "$msg"; } ;;
        *) print "$(date '+%d %b %H:%M:%S') failed ($(( fails + 1 ))): $(print -r -- "$out" | sed $'s/\e\\[[0-9;]*m//g' | tail -7 | tr '\n' ' ')"
           if (( ++fails >= 6 )); then
             print -r -- "failed: $msg" > $IN/$slug.state; notify "$msg"
             : > $IN/$slug.gaveup; return 1                 # stop trying this build; rapid build install still works
           fi
           print -r -- "waiting: $msg (trying again)" > $IN/$slug.state ;;
      esac
    fi
    if (( EPOCHSECONDS - start > WAIT )); then
      print "$(date '+%d %b %H:%M:%S') stopped waiting for the phone: $slug"
      print -r -- "waiting: No phone was plugged in within two hours. On this Mac: rapid build install" > $IN/$slug.state
      : > $IN/$slug.gaveup; continue
    fi
    sleep 3
  done
}

watcher() {
  case $1 in
    on)
      mkdir -p $IN ~/Library/LaunchAgents ~/Library/Logs; : >> $IN/.arrived
      cat > $PLIST <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/zsh</string><string>$HERE/ios.sh</string><string>deliver</string></array>
  <key>WatchPaths</key><array><string>$IN/.arrived</string></array>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
</dict></plist>
EOF
      launchctl bootout gui/$UID/$LABEL 2>/dev/null && sleep 1
      launchctl bootstrap gui/$UID $PLIST || die "Could not switch the watcher on."
      ok "Watching. A build installs by itself when it arrives, or when the phone is plugged in within two hours." ;;
    off)
      launchctl bootout gui/$UID/$LABEL 2>/dev/null; rm -f $PLIST
      ok "Watcher off. Builds wait for: rapid build install" ;;
    *) launchctl print gui/$UID/$LABEL >/dev/null 2>&1 && say "Watcher: on" || say "Watcher: off (rapid build watch on)" ;;
  esac
}

status() {
  local f
  device; case $? in
    0) say "iPhone: $DEVNAME, over $VIA, Developer Mode $DEVMODE" ;;
    5) [[ -d $XCODE ]] && say "Xcode is not ready on this Mac: open it once, agree to the licence and let it install its parts." \
         || say "This Mac has no Xcode." ;;
    *) on_cable && say "An iPhone is on the cable, but Xcode does not see it: unlock it and tap Trust." || say "No iPhone found." ;;
  esac
  watcher
  for f in $IN/*.info(om); do
    newer $f $IN/${f:t:r}.installed && say "Not on the phone yet: $(<$f)" || say "On the phone: $(<$f)"
  done
  [[ -n $f ]] || say "No builds have been sent over."
}

# The last line is read whole before anything runs, so the watcher, which can run for two
# hours, is not thrown off when this file is updated under it.
main() {
  case $1 in
    install) install_app $2 ;;
    status)  status ;;
    watch)   watcher $2 ;;
    arrived) arrived $2 ;;         # used by the building Mac
    deliver) deliver ;;            # used by the watcher
    clean)   clean ;;
    detect)  local top=$(git rev-parse --show-toplevel 2>/dev/null); [[ -n $top ]] || { is_app . && print . ; return; }
             appdir $top ${PWD#$top} ;;   # where the iPhone app is, or exit 1
    -h|--help|help) sed -n '2,/^[^#]/p' $HERE/ios.sh | grep '^#' | sed 's/^# \{0,1\}//' ;;
    *)       if [[ " $* " == *" --here "* || " $* " == *" --branch "* ]]; then build "$@"; else latest "$@"; fi ;;
  esac
}
main "$@"; exit $?
