"""HUSS shared leaderboard backend.

Scores are appended to a plain text file (one tab-separated line per score):

    2026-12-03T11:42:07Z<TAB>Sandro<TAB>2.35<TAB>47<TAB>20<TAB>3

columns: date (UTC), name, score (HUSS/s), huss, duration (s), dabs.

Endpoints
    GET  /api/scores?limit=10   -> {"scores": [...], "total": N}
    POST /api/scores            -> {"rank": r, "entry": {...}, "scores": [...]}
         body: {"name": str, "huss": int, "duration": 10|20|30, "dabs": int}
    GET  /api/health

The score is recomputed on the server (huss / duration); the client's value is
ignored. Optional: serves the static site from ../web when present, so one
host can run everything.

Env vars
    HUSS_LEADERBOARD   path of the text file (default: server/leaderboard.txt)
    HUSS_ORIGINS       comma-separated CORS origins
                       (default: https://plsandro.github.io + localhost)
"""

from __future__ import annotations

import fcntl
import os
import re
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

HERE = Path(__file__).resolve().parent
WEB_DIR = HERE.parent / "web"
DEFAULT_ORIGINS = (
    "https://plsandro.github.io,"
    "http://localhost:8000,http://localhost:8765,http://127.0.0.1:8000,http://127.0.0.1:8765"
)

DURATIONS = {10, 20, 30}
MAX_HUSS_PER_SECOND = 12   # ~ physical limit: 2 hands x 0.35 s cooldown + dabs
MAX_NAME = 16
POST_INTERVAL = 5.0        # seconds between two posts from the same IP
MAX_LIMIT = 100

_CTRL = re.compile(r"[\x00-\x1f\x7f]")


def clean_name(raw) -> str:
    name = _CTRL.sub(" ", str(raw or ""))
    name = re.sub(r"\s+", " ", name).strip()[:MAX_NAME]
    return name or "Anonyme"


def parse_line(line: str) -> dict | None:
    parts = line.rstrip("\n").split("\t")
    if len(parts) != 6:
        return None
    try:
        date, name, score, huss, duration, dabs = parts
        return {"date": date, "name": name, "score": float(score), "huss": int(huss),
                "duration": int(duration), "dabs": int(dabs)}
    except ValueError:
        return None


def format_line(e: dict) -> str:
    return f"{e['date']}\t{e['name']}\t{e['score']:.2f}\t{e['huss']}\t{e['duration']}\t{e['dabs']}\n"


def sort_key(e: dict):
    return (-e["score"], -e["huss"], e["date"])


class ScoreFile:
    """Append-only text file, guarded by a thread lock and an flock (multi-process safe)."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.touch(exist_ok=True)
        self._lock = threading.Lock()

    def read_all(self) -> list[dict]:
        with self._lock, open(self.path, encoding="utf-8") as f:
            fcntl.flock(f, fcntl.LOCK_SH)
            try:
                entries = [e for e in map(parse_line, f) if e]
            finally:
                fcntl.flock(f, fcntl.LOCK_UN)
        return sorted(entries, key=sort_key)

    def append(self, entry: dict) -> None:
        with self._lock, open(self.path, "a", encoding="utf-8") as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            try:
                f.write(format_line(entry))
                f.flush()
                os.fsync(f.fileno())
            finally:
                fcntl.flock(f, fcntl.LOCK_UN)


def validate(payload) -> tuple[dict | None, str | None]:
    if not isinstance(payload, dict):
        return None, "JSON object expected"
    try:
        duration = int(payload.get("duration"))
        huss = int(payload.get("huss"))
        dabs = int(payload.get("dabs", 0))
    except (TypeError, ValueError):
        return None, "duration, huss and dabs must be integers"
    if duration not in DURATIONS:
        return None, f"duration must be one of {sorted(DURATIONS)}"
    if not 0 < huss <= duration * MAX_HUSS_PER_SECOND:
        return None, "huss out of range"
    if not 0 <= dabs * 3 <= huss:
        return None, "dabs out of range"
    return {
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "name": clean_name(payload.get("name")),
        "score": round(huss / duration, 2),
        "huss": huss,
        "duration": duration,
        "dabs": dabs,
    }, None


def create_app(path: Path | None = None, origins: str | None = None,
               post_interval: float = POST_INTERVAL) -> Flask:
    app = Flask(__name__, static_folder=None)
    store = ScoreFile(path or Path(os.environ.get("HUSS_LEADERBOARD", HERE / "leaderboard.txt")))
    allowed = {o.strip() for o in (origins or os.environ.get("HUSS_ORIGINS", DEFAULT_ORIGINS)).split(",") if o.strip()}
    last_post: dict[str, float] = {}
    app.config["store"] = store

    @app.after_request
    def cors(resp):
        origin = request.headers.get("Origin")
        if origin and (origin in allowed or "*" in allowed):
            resp.headers["Access-Control-Allow-Origin"] = origin
            resp.headers["Vary"] = "Origin"
            resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
            resp.headers["Access-Control-Max-Age"] = "600"
        return resp

    @app.get("/api/health")
    def health():
        return jsonify(ok=True)

    @app.get("/api/scores")
    def list_scores():
        try:
            limit = max(1, min(MAX_LIMIT, int(request.args.get("limit", 10))))
        except ValueError:
            limit = 10
        entries = store.read_all()
        return jsonify(scores=entries[:limit], total=len(entries))

    @app.route("/api/scores", methods=["OPTIONS"])
    def preflight():
        return ("", 204)

    @app.post("/api/scores")
    def add_score():
        ip = request.headers.get("X-Forwarded-For", request.remote_addr or "?").split(",")[0].strip()
        now = time.monotonic()
        if now - last_post.get(ip, -1e9) < post_interval:
            return jsonify(error="Trop rapide. Réessaie dans quelques secondes."), 429
        entry, err = validate(request.get_json(silent=True))
        if err:
            return jsonify(error=err), 400
        last_post[ip] = now
        store.append(entry)
        entries = store.read_all()
        rank = next(i for i, e in enumerate(entries, 1) if e == entry)
        return jsonify(rank=rank, entry=entry, scores=entries[:10], total=len(entries)), 201

    # Optional: serve the static site too (same origin -> no CORS needed).
    if WEB_DIR.is_dir():
        @app.get("/")
        def index():
            return send_from_directory(WEB_DIR, "index.html")

        @app.get("/<path:p>")
        def static_files(p):
            return send_from_directory(WEB_DIR, p)

    return app


app = create_app()  # WSGI entry point (gunicorn server.app:app, PythonAnywhere, ...)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
