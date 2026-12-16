#!/bin/sh
# A double-clickable entry point for macOS Terminal, independent of shell aliases.
set -eu
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
cd "$HOME"
exec node "$here/board.mjs"
