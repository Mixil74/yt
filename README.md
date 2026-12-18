# yt

Ad-free YouTube viewer with a scrubbable timeline, in/out points and segment downloads.

- **Online:** https://mixil74.github.io/yt/ (playback via yout-ube frame, limited controls, no downloads)
- **Local (full):** run the helper; it serves the same page at http://127.0.0.1:8765 with native ad-free playback, frame stepping and **Download segment**.

## Local start
- **Mac:** double-click `start-mac.command` (first time: right-click → Open). Installs yt-dlp, plus ffmpeg + deno via Homebrew.
- **Windows:** double-click `start-windows.bat`. Installs yt-dlp, ffmpeg and deno via winget.
- **Manual:** `pip install -U "yt-dlp[default]"`, have `ffmpeg` and `deno` on PATH, then `python ytseg.py [download-folder]`.

Downloads go to `~/Downloads/yt`. Segments are fetched with `yt-dlp --download-sections`, which only pulls the part you selected (not the whole video) and re-encodes at the cut points so the clip starts exactly on your in-point.

Keys: Space/K play · J/L ∓1 s · ←/→ frame (Shift: 1 s) · I/O set in/out · Shift+I/O go to · X clear · R loop · M mute · F fullscreen · Z zoom to range · C copy link
