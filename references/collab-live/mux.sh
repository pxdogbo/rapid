# Sourced by collab-start and rapid (needs $MUX). Without Rex on this machine
# nothing changes: `tmux` stays the real tmux and no extra process runs.
_rex_here() {
  [ "${RAPID_MUX:-}" != tmux ] || return 1
  [ -n "${REX_BIN_DIR:-}" ] || command -v rex >/dev/null 2>&1 ||
    [ -x "$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex" ]
}
if _rex_here; then
  tmux() { node "$MUX" "$@"; }
  in_mux() { node "$MUX" which "$1"; }
else
  in_mux() { echo tmux; }
fi
