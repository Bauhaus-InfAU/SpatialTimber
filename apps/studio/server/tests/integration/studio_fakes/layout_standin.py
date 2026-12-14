"""A stand-in of the layout model service (apps/layout/INTERFACE.md) for the tests of the generator source (G3).

It answers the routes the studio calls (health, prepare, jobs, a job's results, stop) on 127.0.0.1 with a port of its
own, from recorded results (`tests/fixtures/generated/sweep1_three.json`: the layout session's sweep on the test
building). Deterministic: a sample is made only when the client reads the job (one per read, the apartments in turn,
as the service interleaves them), so a stop sent after a read always comes before the next sample. A sample is the
unit's next recorded result with the seed the client asked for (the recorded seed when it asked for none).

    with Standin(results) as s:            # s.url for STC_LAYOUT_URL; s.submits, s.stops, s.prepares: what was asked
        ...

`model` "ready" | "loading" | "failed" (health), `fail_job` (the job fails at its first read), `hang` (a job gives no
sample), `known` (the units prepare calls READY; others BLOCKED).
"""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

FIXTURE = Path(__file__).resolve().parents[2] / "fixtures" / "generated" / "sweep1_three.json"
CHECKPOINT = "db070344ef4ecfec2306541542da30e837f68cdc0a91e2f5c17bf39fed7b39f3"


def recorded() -> list[dict]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["results"]


class Standin:
    def __init__(self, results: list[dict] | None = None, model: str = "ready", fail_job: bool = False, hang: bool = False):
        self.results = results if results is not None else recorded()
        self.by_key: dict = {}
        for r in self.results:
            self.by_key.setdefault(r["key"], []).append(r)
        self.model, self.fail_job, self.hang = model, fail_job, hang
        self.submits: list = []
        self.stops: list = []
        self.prepares: list = []
        self.reads = 0
        self.jobs: dict = {}
        self.lock = threading.Lock()
        self.server = None

    # ------------------------------------------------------------------ the routes' work
    def health(self) -> dict:
        return {"ok": self.model != "failed", "app": "layout", "gpu": True, "model": self.model,
                "error": "test: no model" if self.model == "failed" else None,
                "engine": {"name": "Apartment_Generators", "version": "0.5.0", "checkpoint_sha256": CHECKPOINT},
                "queue": {"jobs": len(self.jobs), "samples": 0}}

    def prepare(self, body: dict) -> dict:
        self.prepares.append(body)
        out = []
        for k in body.get("units") or []:
            rs = self.by_key.get(k)
            if rs:
                out.append({"key": k, "status": "READY", "type": rs[0].get("type"), "blockers": [],
                            "input_sha256": rs[0]["identity"]["input_sha256"]})
            else:
                out.append({"key": k, "status": "BLOCKED", "blockers": ["test: no recorded results for this unit"]})
        return {"apartments": out}

    def submit(self, body: dict) -> dict:
        self.submits.append(body)
        jid = f"j-{len(self.submits)}"
        plan = []
        for a in body.get("apartments") or []:
            if a["key"] not in self.by_key:
                continue
            seeds = list(a.get("seeds") or [])
            n = a.get("samples", 8)
            plan.append({"key": a["key"], "seeds": seeds[:n] + [None] * (n - len(seeds[:n])), "done": 0, "stopped": False})
        self.jobs[jid] = {"plan": plan, "results": [], "state": "queued", "cursor": 0, "error": None}
        return {"job": jid, "state": "queued", "position": 0, "total": sum(len(p["seeds"]) for p in plan),
                "seeds": {p["key"]: [str(s) for s in p["seeds"] if s is not None] for p in plan}, "blocked": []}

    def _live(self, job):
        return [p for p in job["plan"] if not p["stopped"] and p["done"] < len(p["seeds"])]

    def read(self, jid: str, after: int) -> dict:
        job = self.jobs[jid]
        self.reads += 1
        if job["state"] in ("queued", "running"):
            if self.fail_job:
                job["state"], job["error"] = "failed", "test: the job failed"
            elif not self.hang:
                live = self._live(job)
                if live:
                    p = live[job["cursor"] % len(live)]
                    job["cursor"] += 1
                    rec = self.by_key[p["key"]][p["done"] % len(self.by_key[p["key"]])]
                    seed = p["seeds"][p["done"]]
                    r = dict(rec, seed=str(seed if seed is not None else rec["seed"]), index=len(job["results"]), **{"try": p["done"] + 1})
                    p["done"] += 1
                    job["results"].append(r)
                    job["state"] = "running"
                if not self._live(job):
                    job["state"] = "stopped" if any(p["stopped"] for p in job["plan"]) else "done"
        return {"job": jid, "state": job["state"], "position": 0, "done": len(job["results"]),
                "total": sum(len(p["seeds"]) for p in job["plan"]), "error": job["error"], "results": job["results"][after:]}

    def stop(self, jid: str, key) -> dict:
        self.stops.append((jid, key))
        job = self.jobs[jid]
        for p in job["plan"]:
            if key is None or p["key"] == key:
                p["stopped"] = True
        if not self._live(job) and job["state"] in ("queued", "running"):
            job["state"] = "stopped"
        return {"job": jid, "state": job["state"], "results": []}

    # ------------------------------------------------------------------ the server
    def __enter__(self):
        st = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def send(self, code, obj):
                data = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def body(self):
                n = int(self.headers.get("Content-Length") or 0)
                return json.loads(self.rfile.read(n)) if n else {}

            def do_GET(self):
                u = urlparse(self.path)
                parts = u.path.strip("/").split("/")
                with st.lock:
                    if u.path == "/api/health":
                        return self.send(200, st.health())
                    if parts[:3] == ["api", "model", "jobs"] and len(parts) == 4 and parts[3] in st.jobs:
                        after = int((parse_qs(u.query).get("after") or ["0"])[0])
                        return self.send(200, st.read(parts[3], after))
                return self.send(404, {"error": {"code": "unknown_job", "message": "no such job"}})

            def do_POST(self):
                u = urlparse(self.path)
                parts = u.path.strip("/").split("/")
                b = self.body()
                with st.lock:
                    if u.path == "/api/model/prepare":
                        return self.send(200, st.prepare(b))
                    if u.path == "/api/model/jobs":
                        return self.send(202, st.submit(b))
                    if parts[:3] == ["api", "model", "jobs"] and len(parts) == 5 and parts[4] == "stop" and parts[3] in st.jobs:
                        return self.send(200, st.stop(parts[3], b.get("key")))
                return self.send(404, {"error": {"code": "not_found", "message": "no route"}})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.server.daemon_threads = True
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        return self

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server.server_address[1]}"

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


def dead_url() -> str:
    """A URL where nothing answers (a port opened and closed again)."""
    import socket
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return f"http://127.0.0.1:{port}"
