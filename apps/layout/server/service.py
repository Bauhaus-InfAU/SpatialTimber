"""Layout Generator server: the page, and the resident layout model service (INTERFACE.md).

Run with local\\envs\\ag050\\python.exe server\\service.py [--port 8773] [--no-model]
Binds 127.0.0.1 only. Loads the model once in the background at start, keeps it on the card, serves every client
through one queue (one sample on the card at a time, round robin by job), frees the card when it stops.
"""
from __future__ import annotations

import argparse, datetime, json, mimetypes, os, pathlib, random, secrets, signal, sys, threading, time, traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent
HUB = APP.parent.parent
sys.path.insert(0, str(HERE))
from engine import Engine, InputError  # noqa: E402
from app import AppError, Pool, Session  # noqa: E402
from say import TABLES, say  # noqa: E402

KEEP_S = 30 * 60
MAX_SAMPLES = 50


class Job:
    def __init__(self, jid, client, cat, plan, interleave):
        self.id, self.client, self.cat, self.interleave = jid, client, cat, interleave
        self.plan = plan            # list of dicts: apt, seeds, bedrooms, points, until, done, stopped
        self.results: list[dict] = []
        self.state = "queued"
        self.error = None
        self.created = time.time(); self.ended = None
        self.started = None
        self.cursor = 0
        self.cond = threading.Condition()

    @property
    def total(self): return sum(len(p["seeds"]) for p in self.plan)

    def live(self):
        return [p for p in self.plan if not p["stopped"] and p["done"] < len(p["seeds"])]

    def next_task(self):
        live = self.live()
        if not live: return None
        if self.interleave:
            p = live[self.cursor % len(live)]; self.cursor += 1
        else:
            p = live[0]
        return p

    def view(self, after=0, position=0):
        return {"job": self.id, "client": self.client, "state": self.state, "position": position,
                "done": len(self.results), "total": self.total, "error": self.error,
                "apartments": [{"key": p["apt"]["apartment_id"], "done": p["done"], "samples": len(p["seeds"]),
                                "stopped": p["stopped"], "until": p["until"]} for p in self.plan],
                "results": self.results[after:]}


class Service:
    def __init__(self, engine: Engine, load_model=True):
        self.engine = engine
        self.jobs: dict[str, Job] = {}
        self.order: list[str] = []          # active jobs, oldest first
        self.lock = threading.Condition()
        self.rr = 0
        self.stopping = False
        self.gpu = threading.Lock()          # held while a sample is on the card
        if load_model: threading.Thread(target=self.engine.load, name="load", daemon=True).start()
        else: self.engine.model = "off"
        threading.Thread(target=self.worker, name="gpu", daemon=True).start()

    # ---- queue
    def submit(self, body: dict) -> Job:
        cat, _ = self.engine.catalog(body.get("input") or {})
        specs = body.get("apartments")
        if not isinstance(specs, list) or not specs: raise InputError("apartments: a list with at least one apartment")
        plan, blocked = [], []
        for s in specs:
            if not isinstance(s, dict) or "key" not in s: raise InputError("apartments: each needs a key (the unit id)")
            a = self.engine.apartments(cat, [s["key"]])[0]
            if a["status"] != "READY": blocked.append({"key": a["apartment_id"], "blockers": a.get("blockers")}); continue
            n = s.get("samples", 8)
            if type(n) is not int or not 1 <= n <= MAX_SAMPLES: raise InputError(f"samples must be 1 to {MAX_SAMPLES}")
            seeds = list(s.get("seeds") or [])
            for x in seeds:
                if type(x) is not int or not 0 <= x < 2 ** 63: raise InputError("seeds: integers in [0, 2^63)")
            seeds = seeds[:n] + [random.SystemRandom().randrange(2 ** 63) for _ in range(n - len(seeds[:n]))]
            until = s.get("until", "all")
            if until not in ("all", "first_valid", "first_valid_or_fallback"): raise InputError("until: all, first_valid or first_valid_or_fallback")
            bedrooms = s.get("bedrooms"); points = s.get("partition_points", "all")
            self.engine.condition(cat, a, bedrooms, points)       # checks the input now, not on the card
            plan.append({"apt": a, "seeds": seeds, "bedrooms": bedrooms, "points": points, "until": until, "done": 0, "stopped": False})
        if not plan:
            e = InputError("every apartment asked for is BLOCKED"); e.code = "blocked"; e.detail = blocked; raise e
        job = Job("j-" + secrets.token_hex(4), str(body.get("client") or "unknown"), cat, plan, body.get("interleave", True) is not False)
        job.blocked = blocked
        with self.lock:
            self.jobs[job.id] = job; self.order.append(job.id); self.lock.notify_all()
        return job

    def position(self, job: Job) -> int:
        with self.lock:
            if job.state != "queued": return 0
            return sum(1 for j in self.order if j != job.id and self.jobs[j].created < job.created)

    def stop(self, job: Job, key=None):
        with self.lock:
            for p in job.plan:
                if key is None or p["apt"]["apartment_id"] == key: p["stopped"] = True
            if all(p["stopped"] or p["done"] >= len(p["seeds"]) for p in job.plan) and job.state in ("queued", "running", "waiting_for_model"):
                self._end(job, "stopped")

    def _end(self, job, state):
        job.state = state; job.ended = time.time()
        if job.id in self.order: self.order.remove(job.id)
        with job.cond: job.cond.notify_all()

    def pick(self):
        """The next (job, plan entry): round robin over active jobs."""
        with self.lock:
            for _ in range(len(self.order)):
                jid = self.order[self.rr % len(self.order)]; self.rr += 1
                job = self.jobs[jid]
                p = job.next_task()
                if p is None: self._end(job, "stopped" if any(q["stopped"] for q in job.plan) else "done"); return self.pick()
                return job, p
            return None

    def worker(self):
        while not self.stopping:
            with self.lock:
                for jid in list(self.order):
                    j = self.jobs[jid]
                    if j.state == "queued" and self.engine.model == "loading": j.state = "waiting_for_model"
                if self.engine.model in ("failed", "off"):
                    for jid in list(self.order):
                        j = self.jobs[jid]; j.error = f"the model is {self.engine.model}: {self.engine.error or 'not loaded'}"; self._end(j, "failed")
            if self.engine.model != "ready":
                time.sleep(0.2); continue
            nxt = self.pick()
            if nxt is None:
                with self.lock: self.lock.wait(0.5)
                self.gc(); continue
            job, p = nxt
            self.gpu.acquire()
            if self.stopping: self.gpu.release(); break
            job.state = "running"; job.started = job.started or time.time()
            i = p["done"]; seed = p["seeds"][i]
            try:
                r = self.engine.sample(job.cat, p["apt"], seed, p["bedrooms"], p["points"])
                r["index"] = len(job.results); r["try"] = i + 1
                p["done"] += 1
                c = r["verdict"]["classification"]
                if (p["until"] == "first_valid" and c == "EXACT_VALID") or (p["until"] == "first_valid_or_fallback" and c in ("EXACT_VALID", "COUNT_FALLBACK")):
                    p["stopped"] = True; r["ends_apartment"] = True
                with job.cond:
                    job.results.append(r); job.cond.notify_all()
            except Exception as e:
                job.error = f"{type(e).__name__}: {e}"; traceback.print_exc()
                with self.lock: self._end(job, "failed")
            finally:
                self.gpu.release()
            with self.lock:
                if not job.live() and job.state == "running":
                    self._end(job, "stopped" if any(q["stopped"] and q["done"] < len(q["seeds"]) for q in job.plan) else "done")

    def gc(self):
        now = time.time()
        with self.lock:
            for jid in [j for j, x in self.jobs.items() if x.ended and now - x.ended > KEEP_S]: del self.jobs[jid]

    def health(self):
        with self.lock:
            active = [self.jobs[j] for j in self.order]
            samples = sum(sum(len(p["seeds"]) - p["done"] for p in j.plan if not p["stopped"]) for j in active)
        e = self.engine
        w = getattr(self, "session", None)
        out = {"ok": e.model != "failed", "app": "layout", "gpu": True, "engine": e.identity, "model": e.model,
               "error": e.error, "load_s": e.load_s, "queue": {"jobs": len(active), "samples": samples},
               "worker": w.worker.state if w else None}
        act = self.activity(active, w)
        if act: out["activity"] = act
        if w: out["workers"] = [{"name": f"worker {i + 1}", "pid": x.proc.pid if x.proc else None,
                                 "state": "busy" if x.state == "ready" and x.lock.locked() else x.state}
                                for i, x in enumerate(w.worker.workers)]
        return out

    def activity(self, active, session):
        """What the service is doing now, for the launcher's control panel (contract point 3), or None when idle:
        the model's job first (the oldest active one), then the page's designs still being processed."""
        iso = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat(timespec="seconds")
        if active:
            j = active[0]
            done = sum(p["done"] for p in j.plan)
            c = (j.client or "").lower()   # client names are internal: only known ones are named in public text
            code = ("activity.waiting" if j.state == "waiting_for_model" else "activity.generating_layout" if c == "layout page"
                    else "activity.generating_studio" if "studio" in c else "activity.generating")
            a = {"busy": True, "text": say(code, {"n": j.total}), "text_de": say(code, {"n": j.total}, "de"),
                 "queue": len(active) - 1, "since": iso(j.started or j.created)}
            if j.total and j.state != "waiting_for_model": a["progress"] = round(done / j.total, 2)
            return a
        prep = [r for r in (session.runs if session else []) if r.get("state") == "starting"]
        if prep:
            return {"busy": True, "text": say("activity.preparing"), "text_de": say("activity.preparing", lang="de"), "queue": 0, "since": iso(prep[0].get("started") or time.time())}
        waiting = [d for d in (session.designs if session else []) if d.get("stage") == "processing"]
        if waiting:
            n = len(waiting)
            return {"busy": True, "text": say("activity.processing", {"n": n}), "text_de": say("activity.processing", {"n": n}, "de"),
                    "queue": 0, "since": iso(min(d.get("t", time.time()) for d in waiting))}
        return None


def make_handler(svc: Service, dist: pathlib.Path, stop_server):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args): pass

        def send(self, code, obj=None, body=None, ctype="application/json"):
            data = body if body is not None else json.dumps(obj).encode()
            self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(data)

        def fail(self, code, kind, msg, **extra):
            self.send(code, {"error": {"code": kind, "message": msg, **extra}})

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            if not n: return {}
            try: return json.loads(self.rfile.read(n))
            except json.JSONDecodeError as e: raise InputError(f"the body is not JSON: {e}")

        def do_GET(self):
            u = urlparse(self.path); q = parse_qs(u.query); parts = u.path.strip("/").split("/")
            if u.path == "/api/health": return self.send(200, svc.health())
            if u.path == "/api/app/state":
                after = int((q.get("after") or ["0"])[0]); gen = int((q.get("gen") or ["0"])[0])
                wait = min(30.0, float((q.get("wait") or ["0"])[0]))
                ses = svc.session
                return self.send(200, ses.wait(after, gen, wait) if wait > 0 and gen == ses.gen else ses.view(after if gen == ses.gen else 0))
            if u.path == "/api/app/texts": return self.send(200, svc.session.texts())
            if u.path == "/api/app/archive":
                try: return self.send(200, svc.session.archive_rows((q.get("type") or ["4r"])[0]))
                except Exception as e: return self.fail(503, "archive", f"{type(e).__name__}: {e}")
            if parts[:3] == ["api", "model", "jobs"] and len(parts) == 4:
                job = svc.jobs.get(parts[3])
                if not job: return self.fail(404, "unknown_job", f"no job {parts[3]} (jobs are kept 30 minutes after they end)")
                after = int((q.get("after") or ["0"])[0]); wait = min(30.0, float((q.get("wait") or ["0"])[0]))
                if wait > 0:
                    end = time.time() + wait; st = job.state
                    with job.cond:
                        while len(job.results) <= after and job.state == st and time.time() < end and job.state not in ("done", "stopped", "failed"):
                            job.cond.wait(min(0.5, end - time.time()))
                return self.send(200, job.view(after, svc.position(job)))
            if u.path.startswith("/api/"): return self.fail(404, "not_found", f"no route {u.path}")
            return self.static(u.path)

        def do_POST(self):
            u = urlparse(self.path); parts = u.path.strip("/").split("/")
            try:
                if u.path == "/api/shutdown":
                    if self.client_address[0] != "127.0.0.1": return self.fail(403, "forbidden", "only from this machine")
                    self.send(200, {"ok": True, "stopping": True}); threading.Thread(target=stop_server, daemon=True).start(); return
                if u.path == "/api/model/prepare":
                    b = self.body(); cat, _ = svc.engine.catalog(b)
                    return self.send(200, {"apartments": [svc.engine.describe(a) for a in svc.engine.apartments(cat, b.get("units"))]})
                if u.path == "/api/model/jobs":
                    job = svc.submit(self.body())
                    return self.send(202, {"job": job.id, "state": job.state, "position": svc.position(job), "total": job.total,
                                           "blocked": job.blocked, "seeds": {p["apt"]["apartment_id"]: [str(s) for s in p["seeds"]] for p in job.plan}})
                if u.path == "/api/app/run": return self.send(200, svc.session.run(self.body()))
                if u.path == "/api/app/stop": return self.send(200, svc.session.stop())
                if u.path == "/api/app/reset": return self.send(200, svc.session.reset(self.body().get("outline")))
                if u.path == "/api/app/outline": return self.send(200, svc.session.set_outline(self.body().get("outline")))
                if parts[:3] == ["api", "model", "jobs"] and len(parts) == 5 and parts[4] == "stop":
                    job = svc.jobs.get(parts[3])
                    if not job: return self.fail(404, "unknown_job", f"no job {parts[3]}")
                    svc.stop(job, self.body().get("key")); return self.send(200, job.view(len(job.results), 0))
                return self.fail(404, "not_found", f"no route {u.path}")
            except AppError as e:
                return self.fail(400, "bad_request", str(e), say=e.say)
            except InputError as e:
                code = getattr(e, "code", "bad_request")
                return self.fail(409 if code == "blocked" else 400, code, str(e), **({"blocked": e.detail} if hasattr(e, "detail") else {}))
            except Exception as e:
                traceback.print_exc(); return self.fail(500, "server_error", f"{type(e).__name__}: {e}")

        def static(self, path):
            if not dist.is_dir(): return self.send(503, body=b"The page is not built: npm run build --workspace @spatialtimber/app-layout", ctype="text/plain")
            p = (dist / path.lstrip("/")).resolve()
            if not str(p).startswith(str(dist)) or not p.is_file(): p = dist / "index.html"
            ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
            return self.send(200, body=p.read_bytes(), ctype=ctype)
    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8773)
    ap.add_argument("--resources", default=str(HUB / "local" / "models" / "ag" / "resources.json"))
    ap.add_argument("--state", default=str(APP / ".state" / "service"))
    ap.add_argument("--no-model", action="store_true", help="do not load the model (CPU checks only)")
    a = ap.parse_args()

    class OneServer(ThreadingHTTPServer):
        # On Windows the default (address reuse) lets a second service bind the same port and load the model again.
        allow_reuse_address = False

    # Bind first: a second start ends here, before the model is loaded and the workers are started.
    try: server = OneServer(("127.0.0.1", a.port), None)
    except OSError as e:
        print(f"layout service not started: 127.0.0.1:{a.port} is already in use ({e})", file=sys.stderr, flush=True)
        sys.exit(1)
    server.daemon_threads = True
    engine = Engine(a.resources, pathlib.Path(a.state))
    svc = Service(engine, load_model=not a.no_model)
    worker = Pool(3, APP / ".state" / "worker.log")
    svc.session = Session(svc, worker)

    def stop_server():
        svc.stopping = True
        with svc.lock:
            for jid in list(svc.order): svc._end(svc.jobs[jid], "stopped")
        with svc.gpu: engine.release()   # waits for the sample on the card
        worker.stop()
        server.shutdown()

    server.RequestHandlerClass = make_handler(svc, (APP / "web" / "dist").resolve(), stop_server)
    signal.signal(signal.SIGINT, lambda *_: threading.Thread(target=stop_server, daemon=True).start())
    print(f"layout service on http://127.0.0.1:{a.port}/ (model {'loading' if not a.no_model else 'off'})", flush=True)
    try: server.serve_forever(poll_interval=0.3)
    finally:
        engine.release(); worker.stop(); print("layout service stopped, card released", flush=True)


if __name__ == "__main__":
    main()
