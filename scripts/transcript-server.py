#!/usr/bin/env python3
"""
Optional local yt-dlp transcript & chapter helper server for StudyTube Web.

Usage:
    pip install -U yt-dlp
    python3 scripts/transcript-server.py

Then open StudyTube -> Settings -> Local yt-dlp Helper URL and set:
    http://127.0.0.1:8765

Only binds to 127.0.0.1 (localhost) and validates YouTube video IDs strictly.
"""

from __future__ import annotations

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("STUDYTUBE_HELPER_PORT", "8765"))
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def find_yt_dlp_cmd() -> list[str] | None:
    if shutil.which("yt-dlp"):
        return ["yt-dlp"]
    try:
        subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--version"],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return [sys.executable, "-m", "yt_dlp"]
    except Exception:
        return None


def extract_video_id(params: dict[str, list[str]]) -> str | None:
    vid = (params.get("id") or [""])[0].strip()
    if VIDEO_ID_RE.match(vid):
        return vid
    raw_url = (params.get("url") or [""])[0].strip()
    if raw_url:
        m = re.search(r"(?:v=|youtu\.be/|/shorts/|/embed/|/live/)([A-Za-z0-9_-]{11})", raw_url)
        if m and VIDEO_ID_RE.match(m.group(1)):
            return m.group(1)
    return None


def fetch_with_yt_dlp(video_id: str) -> dict:
    base_cmd = find_yt_dlp_cmd()
    if not base_cmd:
        raise RuntimeError("yt-dlp is not installed. Run: pip install -U yt-dlp")

    url = f"https://www.youtube.com/watch?v={video_id}"
    with tempfile.TemporaryDirectory(prefix="studytube_") as tmpdir:
        out_tmpl = os.path.join(tmpdir, "sub")
        cmd = [
            *base_cmd,
            "--no-warnings",
            "--skip-download",
            "--no-playlist",
            "--print-json",
            "--write-sub",
            "--write-auto-sub",
            "--sub-langs",
            "en.*,en",
            "--sub-format",
            "vtt",
            "-o",
            out_tmpl,
            url,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        if proc.returncode != 0 or not proc.stdout.strip():
            raise RuntimeError((proc.stderr or "yt-dlp failed to fetch video metadata").strip()[:400])

        meta = json.loads(proc.stdout.strip().splitlines()[-1])

        vtt_files = sorted(glob.glob(os.path.join(tmpdir, "*.vtt")))
        # Prefer manual English subtitle over auto-generated when both exist
        transcript = ""
        transcript_lang = None
        if vtt_files:
            chosen = vtt_files[0]
            with open(chosen, "r", encoding="utf-8", errors="replace") as f:
                transcript = f.read()
            m_lang = re.search(r"\.([a-zA-Z0-9-]+)\.vtt$", os.path.basename(chosen))
            if m_lang:
                transcript_lang = m_lang.group(1)

        raw_chapters = meta.get("chapters") or []
        chapters = [
            {
                "title": str(c.get("title") or "").strip(),
                "startSec": int(c.get("start_time") or 0),
                "endSec": int(c.get("end_time") or 0),
            }
            for c in raw_chapters
            if c.get("title")
        ]

        return {
            "youtubeId": video_id,
            "title": meta.get("title"),
            "channelTitle": meta.get("uploader") or meta.get("channel"),
            "durationSec": int(meta.get("duration") or 0) or None,
            "description": meta.get("description") or "",
            "chapters": chapters,
            "transcript": transcript or None,
            "transcriptLang": transcript_lang,
            "source": "yt-dlp",
            "warning": None if transcript else "No English captions/subtitles found via yt-dlp.",
        }


class Handler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send_json(204, {})

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            ok = find_yt_dlp_cmd() is not None
            self._send_json(200, {"ok": True, "ytDlpAvailable": ok})
            return

        if parsed.path in ("/video", "/transcript"):
            vid = extract_video_id(parse_qs(parsed.query))
            if not vid:
                self._send_json(400, {"error": "Provide a valid 11-char YouTube video id or url."})
                return
            try:
                self._send_json(200, fetch_with_yt_dlp(vid))
            except Exception as exc:
                self._send_json(502, {"error": str(exc)})
            return

        self._send_json(404, {"error": "Not found. Use /health or /video?id=<VIDEO_ID>"})

    def log_message(self, fmt: str, *args) -> None:
        print(f"[studytube-helper] {fmt % args}", flush=True)


def main() -> None:
    if not find_yt_dlp_cmd():
        print("WARNING: yt-dlp not found. Install it with: pip install -U yt-dlp", flush=True)
    server = HTTPServer(("127.0.0.1", PORT), Handler)
    print(f"StudyTube yt-dlp helper listening on http://127.0.0.1:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
