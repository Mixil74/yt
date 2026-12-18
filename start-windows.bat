@echo off
rem Double-click to start yt. First run installs yt-dlp, ffmpeg and deno.
cd /d "%~dp0"
where python >nul 2>nul || (echo Python 3 is missing: install it from python.org ^(tick "Add to PATH"^) & pause & exit /b)
python -m pip install -q -U "yt-dlp[default]"
set FRESH=
where ffmpeg >nul 2>nul || (winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements & set FRESH=1)
where deno >nul 2>nul || (winget install -e --id DenoLand.Deno --accept-source-agreements --accept-package-agreements & set FRESH=1)
if defined FRESH (echo. & echo Installed new tools - close this window and double-click start-windows.bat again. & pause & exit /b)
python ytseg.py %*
pause
