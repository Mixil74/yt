#!/bin/bash
# Double-click to start yt. First run installs yt-dlp (+ ffmpeg and deno via Homebrew if missing).
cd "$(dirname "$0")"
command -v python3 >/dev/null || { echo "Python 3 is missing: install it from python.org"; read -n1; exit 1; }
python3 -m pip install -q -U --user "yt-dlp[default]" 2>/dev/null || python3 -m pip install -q -U --break-system-packages "yt-dlp[default]"
MISSING=""; for t in ffmpeg deno; do command -v $t >/dev/null || MISSING="$MISSING $t"; done
if [ -n "$MISSING" ]; then
  if command -v brew >/dev/null; then brew install $MISSING; else echo "Please install:$MISSING  (e.g. with Homebrew: brew install$MISSING)"; fi
fi
export PATH="$HOME/Library/Python/$(python3 -c 'import sys;print(f"{sys.version_info[0]}.{sys.version_info[1]}")')/bin:$PATH"
python3 ytseg.py "$@"
