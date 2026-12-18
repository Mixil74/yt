#!/usr/bin/env python3
"""Local download helper for the yt nocookie viewer.

Run:  python ytseg.py            (saves to ~/Downloads/yt)
      python ytseg.py D:\\clips   (saves elsewhere)

Needs yt-dlp and ffmpeg:  pip install -U yt-dlp   +  ffmpeg on PATH
Listens on 127.0.0.1:8765 only, accepts requests only from the viewer page,
and only ever downloads a bare 11-character YouTube video ID.
"""
import json, os, re, shutil, subprocess, sys, threading, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

PORT = 8765
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Downloads" / "yt"
ALLOWED_ORIGINS = {"https://mixil74.github.io", "http://localhost:8000", "http://127.0.0.1:8000", "null"}
FORMATS = {
    "best":  ["-f", "bv*+ba/b", "--merge-output-format", "mp4"],  # true max: 4K/8K, VP9/AV1
    "1080":  ["-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b", "--merge-output-format", "mp4"],
    "720":   ["-f", "bv*[height<=720][ext=mp4]+ba[ext=m4a]/bv*[height<=720]+ba/b", "--merge-output-format", "mp4"],
    "audio": ["-x", "--audio-format", "mp3"],
}
JOBS = {}


def ytdlp():
    exe = shutil.which("yt-dlp")
    return [exe] if exe else [sys.executable, "-m", "yt_dlp"]


def num(v):
    if v is None:
        return None
    v = float(v)
    if v < 0 or v > 86400:
        raise ValueError("time out of range")
    return round(v, 3)


def run(jid, args):
    job = JOBS[jid]
    try:
        p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             encoding="utf-8", errors="replace", cwd=OUT)
        for line in p.stdout:
            line = line.rstrip()
            m = re.search(r"\[download\]\s+([\d.]+)%", line)
            if m:
                job["percent"] = float(m.group(1))
            job["log"].append(line)
            del job["log"][:-50]
        job["ok"] = p.wait() == 0
    except Exception as e:
        job["log"].append(str(e))
        job["ok"] = False
    job["done"] = True


class H(BaseHTTPRequestHandler):
    def cors(self):
        origin = self.headers.get("Origin")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        o = self.headers.get("Origin")
        return o is None or o in ALLOWED_ORIGINS

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {"error": "origin not allowed"})
        u = urlparse(self.path)
        if u.path == "/ping":
            return self.reply(200, {"ok": True, "dir": str(OUT)})
        if u.path == "/status":
            job = JOBS.get(parse_qs(u.query).get("job", [""])[0])
            return self.reply(200, job) if job else self.reply(404, {"error": "no such job"})
        if u.path == "/open":
            if sys.platform == "win32":
                os.startfile(OUT)
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(OUT)])
            return self.reply(200, {"ok": True})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if not self.allowed():
            return self.reply(403, {"error": "origin not allowed"})
        if urlparse(self.path).path != "/download":
            return self.reply(404, {"error": "not found"})
        try:
            n = min(int(self.headers.get("Content-Length", 0)), 4096)
            j = json.loads(self.rfile.read(n))
            vid = str(j.get("id", ""))
            if not re.fullmatch(r"[\w-]{11}", vid):
                raise ValueError("bad video id")
            fmt = FORMATS[str(j.get("fmt", "best"))]
            start, end = num(j.get("start")), num(j.get("end"))
        except Exception as e:
            return self.reply(400, {"error": f"bad request: {e}"})

        args = ytdlp() + fmt + ["--newline", "--no-playlist"]
        if start is not None or end is not None:
            rng = f"{start or 0:g}-{'inf' if end is None else f'{end:g}'}"
            args += ["--download-sections", f"*{rng}"]
            if j.get("exact"):
                args += ["--force-keyframes-at-cuts"]
            args += ["-o", f"%(title)s [%(id)s] {rng.replace('inf', 'end')}.%(ext)s"]
        else:
            args += ["-o", "%(title)s [%(id)s].%(ext)s"]
        args.append(f"https://www.youtube.com/watch?v={vid}")

        jid = uuid.uuid4().hex[:8]
        JOBS[jid] = {"done": False, "ok": None, "percent": 0, "log": [" ".join(args[len(ytdlp()):])], "dir": str(OUT)}
        threading.Thread(target=run, args=(jid, args), daemon=True).start()
        self.reply(200, {"job": jid})

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    if not shutil.which("ffmpeg"):
        print("warning: ffmpeg not found on PATH – segments and merging need it")
    print(f"yt helper on http://127.0.0.1:{PORT}  →  saving to {OUT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
