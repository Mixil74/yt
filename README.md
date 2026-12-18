# yt

YouTube viewer that plays through youtube-nocookie.com, with in/out points and segment downloads via yt-dlp.

Page: https://mixil74.github.io/yt/  ·  deep link: `https://mixil74.github.io/yt/#VIDEOID`

## Downloading
The page can't download on its own. Either copy the generated yt-dlp command, or run the local helper:

```
pip install -U yt-dlp      # plus ffmpeg on PATH (brew install ffmpeg / winget install ffmpeg)
python ytseg.py            # saves to ~/Downloads/yt; pass a folder to override
```

When the dot turns green, the Download button runs yt-dlp locally. Chrome may ask once whether the page may access devices on your local network; allow it.

Keys: `I` set in, `O` set out, `P` play segment (click outside the video first).
