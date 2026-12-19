#!/bin/zsh
# rapid build — puts the project's app where the user tries it, right after it merges.
# Each platform has its own process; this picks it from what the repo holds.
#
#   rapid build [--here|--branch NAME|status|install|watch on|off|clean|help]
#                         the app's own process (iPhone: ios.sh; `rapid build help` for its options)
#   rapid build on|off    the default for every project (~/.rapid/config.json "build");
#                         one project's own setting is the `- Build:` line in its rules
#   rapid build setting   is it on here, and where that comes from
#
# Platforms: iPhone apps (Xcode, Expo) → ios.sh. Android and web have no process yet: a web
# app deploys itself from main, and a repo that holds a web app and a phone app builds the
# phone app.

setopt null_glob extendedglob
HERE=${0:A:h}
RH=${RAPID_HOME:-$HOME/.rapid}

setting() {   # on|off for this folder's project, then where it came from
  node --input-type=module -e '
    const { buildSetting } = await import(process.argv[1]);
    const s = buildSetting(process.argv[2]);
    console.log(`${s.on ? "on" : "off"} (${s.from})`);' "$HERE/../sessions.mjs" "${$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null):h:t}"
}

case ${1:l} in
  on|off)
    mkdir -p $RH
    node -e '
      const fs = require("fs"), f = process.argv[1];
      let c = {}; try { c = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
      c.build = process.argv[2] === "on";
      fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");' $RH/config.json ${1:l}
    print "rapid build is ${1:l} by default for every project. A project's own \`- Build:\` line still wins."
    exit 0 ;;
  setting) setting; exit 0 ;;
esac

# Which platform: the iPhone process when it finds an iPhone app (here, above, or the one app
# folder in the repo), else say what there is.
if [[ ${1:l} == (help|-h|--help|arrived|deliver|install|watch|status|clean) ]] || zsh $HERE/ios.sh detect >/dev/null 2>&1; then
  exec zsh $HERE/ios.sh "$@"
fi
top=$(git rev-parse --show-toplevel 2>/dev/null); top=${top:-$PWD}
if [[ -n $(print -l $top/{.,*}/android/build.gradle(|.kts)(N) $top/android/app/build.gradle(|.kts)(N) | head -1) ]]; then
  print "This is an Android app. rapid build has no Android process yet."; exit 2
fi
print "No phone app here to build. A web app deploys itself from main, so there is nothing to build."; exit 2
