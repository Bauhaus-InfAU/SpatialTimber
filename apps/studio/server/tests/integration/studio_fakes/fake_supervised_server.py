"""A stand-in for the studio server, for the supervisor's tests (T018 E2; EXTEND.md 2.9). Never the real `stc serve`.

Started by the supervisor in a copy (cwd = the copy) with `STC_STUDIO_HOME` and `STC_STUDIO_VERSION` in its environment. It
answers `GET /api/routes`, `GET studio_busy`, `POST studio_hold` and `POST chat_send` (409 while held) on 127.0.0.1:`--port`.

What the test controls, by files:
- `<copy>/fail_start` (its text is printed to stderr and the server exits 3), `<copy>/hang` (never listens), `<copy>/no_busy_route`
  (studio_busy and studio_hold answer 404), `<copy>/slow_busy` (its text is a number of seconds: the first studio_busy
  answer comes only after that long, as a new copy's first request did on 2026-10-29), `<copy>/wrong_version` (reports version 999), `<copy>/skip_part` (a part is skipped).
- `<home>/spawn_job.json` `{name, stop_file, done_file}`: at start the server spawns a job process (a child of its own tree, as a
  runner is) that waits until `stop_file` exists, then writes `finished` into `done_file` and exits; the server reports it as a
  running task while it lives; the job's pid goes to `<home>/job_pid.txt`.
- `<home>/fake_turn.json` present: the server reports one running chat turn.
- `<home>/fake_hold.log` gets a line for every change of the hold (`hold` or `release`).
"""
import argparse
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

JOB = r'''
import sys, time
from pathlib import Path
stop, done = Path(sys.argv[1]), Path(sys.argv[2])
while not stop.exists():
    time.sleep(0.1)
done.write_text("finished")
'''

COPY = Path.cwd()
HOME = Path(os.environ["STC_STUDIO_HOME"])
VERSION = int(os.environ.get("STC_STUDIO_VERSION", "0"))
HOLD_TTL = 90.0
STATE = {"hold": None, "job": None, "slow_done": False}
LOCK = threading.Lock()


def held() -> bool:
    with LOCK:
        h = STATE["hold"]
        if h is not None and time.monotonic() - h > HOLD_TTL:
            STATE["hold"] = None
        return STATE["hold"] is not None


def log_hold(what: str) -> None:
    with open(HOME / "fake_hold.log", "a", encoding="utf-8") as fh:
        fh.write(f"{what} v{VERSION}\n")


def busy_view() -> dict:
    tasks = []
    job = STATE["job"]
    if job is not None and job["proc"].poll() is None:
        tasks.append({"job": job["name"], "state": "running"})
    turns = [{"project": "P", "n": 1}] if (HOME / "fake_turn.json").exists() else []
    return {"idle": not tasks and not turns, "turns": turns, "tasks": tasks, "update": None,
            "hold": {"since": "now", "why": "test"} if held() else None,
            "version": 999 if (COPY / "wrong_version").exists() else VERSION, "pid": os.getpid()}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_json(self, status: int, payload) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

    def do_GET(self):
        if self.path == "/api/routes":
            parts = {"project": "4 routes", "jobs": "2 routes"}
            if (COPY / "skip_part").exists():
                parts["windows"] = "skipped: ImportError: no module windows"
            return self.send_json(200, {"routes": ["GET /api/studio/studio_busy", "POST /api/studio/studio_hold"],
                                        "apps": {"studio": {"parts": parts}}, "home": str(HOME)})
        if self.path == "/api/studio/studio_busy" and not (COPY / "no_busy_route").exists():
            slow = COPY / "slow_busy"
            if slow.exists() and not STATE["slow_done"]:
                STATE["slow_done"] = True
                time.sleep(float(slow.read_text(encoding="utf-8").strip() or "5"))
            return self.send_json(200, busy_view())
        self.send_json(404, {"error": "no route"})

    def do_POST(self):
        b = self.body()
        if self.path == "/api/studio/studio_hold" and not (COPY / "no_busy_route").exists():
            with LOCK:
                was = STATE["hold"] is not None
                STATE["hold"] = time.monotonic() if b.get("hold") else None
            if bool(b.get("hold")) != was:
                log_hold("hold" if b.get("hold") else "release")
            return self.send_json(200, busy_view())
        if self.path == "/api/studio/chat_send":
            return self.send_json(409 if held() else 200, {"ok": not held()})
        self.send_json(404, {"error": "no route"})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, required=True)
    a = ap.parse_args()
    if (COPY / "fail_start").exists():
        sys.stderr.write((COPY / "fail_start").read_text(encoding="utf-8") + "\n")
        return 3
    if (COPY / "hang").exists():
        time.sleep(600)
        return 0
    spawn = HOME / "spawn_job.json"
    if spawn.exists():
        cfg = json.loads(spawn.read_text(encoding="utf-8"))
        spawn.unlink()                      # only the first server starts the job
        proc = subprocess.Popen([sys.executable, "-c", JOB, cfg["stop_file"], cfg["done_file"]], stdin=subprocess.DEVNULL)
        STATE["job"] = {"name": cfg.get("name", "J1"), "proc": proc}
        (HOME / "job_pid.txt").write_text(str(proc.pid))
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    print(f"fake studio server version {VERSION} from {COPY} on {a.port} (pid {os.getpid()})", flush=True)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
