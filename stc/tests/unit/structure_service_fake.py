"""A fake of the structure service (`apps/structure/INTERFACE.md`, H22) for the client's tests: a small
ThreadingHTTPServer on a free port of 127.0.0.1 with the routes the studio's client uses. Its runs are made by the
stand-in worker (`worker.py --engine standin`, a process of its own, in the run folder, as the real service's worker
writes there), whatever engine the client names, so the answers equal those of the local stand-in path.

Switches: `model` (`ready`, `failed`), `app` (what health names), `hold` (a threading.Event: while it is not set, a
run stays queued), `forget` (every run unknown: the service was restarted), `runs_status` (an error status for
`POST runs`). `calls` lists every (method, path, body) in order.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from stc import structure as S

WORKER = S.package_dir() / "worker.py"
CANCELLED = {"format": "stc-structure-error@1", "error": "the structure run was cancelled", "unit": None}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Run:
    def __init__(self, rid: str, folder: Path, engine: str):
        self.id, self.folder, self.engine = rid, folder, engine
        self.state, self.error, self.proc, self.cancel = "queued", None, None, False


class FakeService:
    def __init__(self):
        self.model, self.app, self.forget, self.runs_status = "ready", "structure", False, None
        self.hold: threading.Event | None = None
        self.calls: list = []
        self.runs: dict = {}
        self._n = 0
        self.port = free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.server = ThreadingHTTPServer(("127.0.0.1", self.port), self._handler())
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        for r in self.runs.values():
            if r.proc is not None and r.proc.poll() is None:
                r.proc.kill()
                r.proc.wait(10)

    # ------------------------------------------------------------------ the runs
    def _start(self, r: Run) -> None:
        if self.hold is not None:
            self.hold.wait(60)
        if r.cancel:
            return
        r.state = "running"
        args = [sys.executable, str(WORKER), "--request", str(r.folder / "request.json"), "--result",
                str(r.folder / "result.json"), "--progress", str(r.folder / "progress.json"), "--engine", "standin"]
        r.proc = subprocess.Popen(args, cwd=str(r.folder), env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"),
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        code = r.proc.wait()
        if r.cancel:
            (r.folder / "result.json").write_text(json.dumps(CANCELLED), encoding="utf-8")
            r.state, r.error = "cancelled", CANCELLED["error"]
            return
        if code == 0:
            r.state = "done"
        else:
            doc = json.loads((r.folder / "result.json").read_text(encoding="utf-8"))
            r.state, r.error = "failed", doc.get("error")

    def _outlines(self, runs: list) -> dict:
        d = Path(__import__("tempfile").mkdtemp(prefix="fake-outlines-"))
        (d / "request.json").write_text(json.dumps({"format": "stc-structure-outlines@1", "runs": runs}), encoding="utf-8")
        subprocess.run([sys.executable, str(WORKER), "--request", str(d / "request.json"), "--result", str(d / "result.json"),
                        "--progress", str(d / "progress.json"), "--engine", "standin", "--outlines"], cwd=str(d),
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        return json.loads((d / "result.json").read_text(encoding="utf-8"))

    def view(self, r: Run) -> dict:
        return {"run": r.id, "kind": "run", "client": "studio", "engine": r.engine, "state": r.state,
                "position": 0 if r.state == "queued" else None, "error": r.error, "folder": str(r.folder)}

    # ------------------------------------------------------------------ HTTP
    def _handler(self):
        fake = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _json(self, status: int, doc) -> None:
                body = json.dumps(doc).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def _err(self, status: int, code: str, message: str, **extra) -> None:
                self._json(status, {"error": {"code": code, "message": message, **extra}})

            def _body(self):
                n = int(self.headers.get("Content-Length") or 0)
                return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

            def do_GET(self):
                path = self.path.split("?")[0]
                fake.calls.append(("GET", path, None))
                if path == "/api/health":
                    return self._json(200, {"ok": fake.model != "failed", "app": fake.app, "model": fake.model,
                                            "error": "weights unreadable" if fake.model == "failed" else None})
                parts = path.strip("/").split("/")
                if parts[:3] == ["api", "structure", "runs"] and len(parts) == 4:
                    r = None if fake.forget else fake.runs.get(parts[3])
                    if r is None:
                        return self._err(404, "unknown_run", f"no run {parts[3]!r}")
                    return self._json(200, fake.view(r))
                return self._err(404, "not_found", "no such route")

            def do_POST(self):
                path = self.path.split("?")[0]
                body = self._body()
                fake.calls.append(("POST", path, body))
                if path == "/api/structure/runs":
                    if fake.runs_status == 503:
                        return self._err(503, "model_failed", "the structure model could not be loaded: weights unreadable")
                    if fake.runs_status is not None:
                        return self._err(fake.runs_status, "internal", "something broke in the service")
                    folder = Path(body["folder"])
                    for name in ("result.json", "result.partial.json", "progress.json", "live.jsonl"):
                        (folder / name).unlink(missing_ok=True)
                    (folder / "request.json").write_text(json.dumps(body["request"]), encoding="utf-8")
                    fake._n += 1
                    r = Run(f"r-{fake._n:05d}-fake", folder, body.get("engine") or "stbridge")
                    fake.runs[r.id] = r
                    threading.Thread(target=fake._start, args=(r,), daemon=True).start()
                    return self._json(202, fake.view(r))
                if path == "/api/structure/outlines":
                    return self._json(200, fake._outlines(body["runs"]))
                parts = path.strip("/").split("/")
                if parts[:3] == ["api", "structure", "runs"] and len(parts) == 5 and parts[4] == "cancel":
                    r = None if fake.forget else fake.runs.get(parts[3])
                    if r is None:
                        return self._err(404, "unknown_run", f"no run {parts[3]!r}")
                    if r.state not in ("queued", "running"):
                        return self._json(200, {"cancelled": False, **fake.view(r)})
                    r.cancel = True
                    if r.state == "queued":
                        (r.folder / "result.json").write_text(json.dumps(CANCELLED), encoding="utf-8")
                        r.state, r.error = "cancelled", CANCELLED["error"]
                        if fake.hold is not None:
                            fake.hold.set()
                    elif r.proc is not None:
                        time.sleep(0.1)          # "at its next step"
                        r.proc.kill()
                    return self._json(200, {"cancelled": True, **fake.view(r)})
                return self._err(404, "not_found", "no such route")

        return H
