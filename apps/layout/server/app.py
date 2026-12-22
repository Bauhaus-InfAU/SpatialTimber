"""The page's side of the server: one session in memory (the outline, its runs, their designs), nothing saved.

A run takes the drawn outline, the number of rooms, the designs to draw and the stop rule. The worker (worker.py, a
child process in local/envs/stc) turns the outline into the engine's export and the studio's brief; the run is one
job on the service's own queue (so the studio's jobs take turns with it); every sample goes to the worker for its raw
and processed versions while the card draws the next. Designs of all runs on one outline stay together; another
outline, or Start over, clears them.

State for the page (`view`): {v, outline, runs, designs, drawing, error}. Every change raises `v`; each design and run
carries the `v` of its last change, so the page asks only for what changed (`view(after)`), and waits for a change with
a long poll.
"""
from __future__ import annotations

import itertools
import json
import os
import pathlib
import subprocess
import sys
import threading
import time
import traceback

from say import TABLES, msg

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parent
HUB = APP.parent.parent
STC_PY = HUB / "local" / "envs" / "stc" / "Scripts" / "python.exe"
DESIGNS = (1, 50)


class AppError(ValueError):
    """A request the app cannot take; the message is shown on the page. Made from a code of say.py's tables (`of`) or
    with the worker's sentence (`say`), so the page says it in German from the code."""

    def __init__(self, text: str, say: dict | None = None):
        super().__init__(text)
        self.say = say or {"text": text}

    @classmethod
    def of(cls, code: str, **params) -> "AppError":
        m = msg(code, **params)
        return cls(m["text"], m)


def model_error(state: str) -> AppError:
    """The model is not ready: a sentence by its state (loading, failed, stopped, off), else its words as before."""
    return AppError.of(f"app.model_{state}") if f"app.model_{state}" in TABLES["en"] else AppError(f"the model is {state}")


class Worker:
    """worker.py as a resident child process: one request at a time, answers by id."""

    def __init__(self, log: pathlib.Path):
        self.log = log
        self.proc = None
        self.state = "starting"
        self.error = None
        self.lock = threading.Lock()
        self.ids = itertools.count(1)
        threading.Thread(target=self.start, name="worker-start", daemon=True).start()

    def start(self):
        try:
            self.log.parent.mkdir(parents=True, exist_ok=True)
            err = open(self.log, "a", encoding="utf-8")
            self.proc = subprocess.Popen([str(STC_PY), "-u", str(HERE / "worker.py")], cwd=str(APP), stdin=subprocess.PIPE,
                                         stdout=subprocess.PIPE, stderr=err, text=True, encoding="utf-8", bufsize=1,
                                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            first = json.loads(self.proc.stdout.readline() or "{}")
            self.state = "ready" if first.get("ok") else "failed"
            if self.state == "failed":
                self.error = "the worker did not start (see .state/worker.log)"
        except Exception as e:  # noqa: BLE001
            self.state, self.error = "failed", f"{type(e).__name__}: {e}"

    def call(self, op: str, **req):
        t = time.time()
        while self.state == "starting" and time.time() - t < 120:
            time.sleep(0.2)
        if self.state != "ready":
            raise RuntimeError(f"the worker is {self.state}: {self.error}")
        with self.lock:
            rid = next(self.ids)
            self.proc.stdin.write(json.dumps({"id": rid, "op": op, **req}) + "\n")
            self.proc.stdin.flush()
            line = self.proc.stdout.readline()
            if not line:
                self.state, self.error = "failed", "the worker ended (see .state/worker.log)"
                raise RuntimeError(self.error)
            ans = json.loads(line)
        if not ans.get("ok"):
            if ans.get("user"):
                raise AppError(ans["error"], ans.get("say"))
            raise RuntimeError(ans.get("error"))
        return ans["result"]

    def stop(self):
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.stdin.close()
                self.proc.wait(10)
            except Exception:  # noqa: BLE001
                self.proc.kill()


class Pool:
    """Several workers side by side (a slow Furnisher run on one design does not hold up the next): a call goes to
    a free one, else waits for one."""

    def __init__(self, n: int, log: pathlib.Path):
        self.workers = [Worker(log.with_name(f"{log.stem}{i + 1}{log.suffix}")) for i in range(n)]
        self.free = threading.Condition()

    @property
    def state(self) -> str:
        st = {w.state for w in self.workers}
        return "ready" if "ready" in st else "starting" if "starting" in st else "failed"

    @property
    def error(self):
        return next((w.error for w in self.workers if w.error), None)

    def call(self, op: str, **req):
        with self.free:
            while True:
                w = next((w for w in self.workers if w.state == "ready" and not w.lock.locked()), None)
                if w is None and self.state == "starting":
                    w = next((w for w in self.workers if w.state == "starting"), None)
                if w is None and self.state == "failed":
                    raise RuntimeError(f"the workers failed: {self.error}")
                if w is not None and w.lock.acquire(blocking=False):
                    w.lock.release()
                    break
                self.free.wait(0.2)
        try:
            return w.call(op, **req)
        finally:
            with self.free:
                self.free.notify_all()

    def stop(self):
        for w in self.workers:
            w.stop()


def outline_key(o: dict) -> str:
    return json.dumps({"points": o.get("points"), "kinds": o.get("kinds"), "entrance": o.get("entrance"),
                       "supports": o.get("supports") or []}, sort_keys=True)


class Session:
    def __init__(self, svc, worker: Worker):
        self.svc, self.worker = svc, worker
        self.cond = threading.Condition()
        self.v = 0
        self.archive: dict[str, dict] = {}
        self._clear(None)

    # ---- state
    def _clear(self, outline):
        self.outline = outline
        self.key = outline_key(outline) if outline else None
        self.briefs: dict[str, dict] = {}       # type -> the worker's outline answer
        self.runs: list[dict] = []
        self.designs: list[dict] = []
        self.drawing = None                     # {n, run, since} while a sample is on the card
        self.error = None
        self.gen = getattr(self, "gen", 0) + 1  # runs of an older generation stop writing

    def _bump(self, *objs):
        self.v += 1
        for o in objs:
            if o is not None:
                o["v"] = self.v
        self.cond.notify_all()

    def view(self, after: int = 0) -> dict:
        with self.cond:
            return {"v": self.v, "gen": self.gen, "outline": self.outline,
                    "frames": {t: {"w": b["w"], "h": b["h"], "walls": b["walls"], "entrance_wall": b["entrance_wall"]} for t, b in self.briefs.items()},
                    "runs": [r for r in self.runs if r["v"] > after] if after else self.runs,
                    "designs": [d for d in self.designs if d["v"] > after] if after else self.designs,
                    "drawing": self.drawing, "error": self.error,
                    "worker": self.worker.state, "model": self.svc.engine.model}

    def wait(self, after: int, gen: int, secs: float) -> dict:
        end = time.time() + secs
        with self.cond:
            while self.v <= after and self.gen == gen and time.time() < end:
                self.cond.wait(min(0.5, end - time.time()))
        return self.view(after if self.gen == gen else 0)

    # ---- commands
    def reset(self, outline=None):
        with self.cond:
            self._stop_runs()
            self._clear(outline)
            self._bump()
        return self.view()

    def set_outline(self, outline):
        """A changed outline clears the designs (a new outline starts from scratch)."""
        with self.cond:
            if outline and outline_key(outline) == self.key:
                return self.view()
        return self.reset(outline)

    def _stop_runs(self):
        for r in self.runs:
            if r["state"] in ("starting", "running"):
                r["stop"] = True
                job = self.svc.jobs.get(r.get("job"))
                if job:
                    self.svc.stop(job)

    def stop(self):
        with self.cond:
            self._stop_runs()
            self._bump(*[r for r in self.runs if r.get("stop")])
        return self.view()

    def run(self, body: dict) -> dict:
        outline = body.get("outline")
        if not isinstance(outline, dict):
            raise AppError.of("app.outline_needed")
        rooms = body.get("rooms")
        if rooms not in (1, 2, 3, 4, 5):
            raise AppError.of("app.rooms")
        n = body.get("designs")
        if type(n) is not int or not DESIGNS[0] <= n <= DESIGNS[1]:
            raise AppError.of("app.designs", lo=DESIGNS[0], hi=DESIGNS[1])
        stop = body.get("stop_after_valid")
        if stop is not None and (type(stop) is not int or stop < 1):
            raise AppError.of("app.stop_after")
        if self.svc.engine.model not in ("ready", "loading"):
            raise model_error(self.svc.engine.model)
        with self.cond:
            if outline_key(outline) != self.key:
                self._stop_runs()
                self._clear(outline)
            if any(r["state"] in ("starting", "running") for r in self.runs):
                raise AppError.of("app.running")
            run = {"id": len(self.runs) + 1, "rooms": rooms, "type": f"{rooms}r", "designs": n, "stop_after_valid": stop,
                   "state": "starting", "drawn": 0, "valid": 0, "valid_raw": 0, "started": time.time(), "ended": None,
                   "seconds": 0.0, "job": None, "error": None}
            self.runs.append(run)
            self._bump(run)
            gen = self.gen
        threading.Thread(target=self._run, args=(run, gen), name=f"run-{run['id']}", daemon=True).start()
        return self.view()

    def _live(self, gen):
        return self.gen == gen

    def _run(self, run: dict, gen: int):
        try:
            ty = run["type"]
            b = self.briefs.get(ty)
            if b is None:
                b = self.worker.call("outline", outline=self.outline, type=ty)
                with self.cond:
                    if not self._live(gen):
                        return
                    self.briefs[ty] = b
            if ty not in self.archive or self.archive[ty].get("state") != "ready":
                try:
                    self.archive[ty] = self.worker.call("archive", type=ty)
                except Exception:  # noqa: BLE001  (no comparison then)
                    traceback.print_exc()
            job = self.svc.submit({"client": "layout page", "input": {"export": b["export"]},
                                   "apartments": [{"key": "a1", "samples": run["designs"]}]})
            with self.cond:
                if not self._live(gen):
                    self.svc.stop(job)
                    return
                run.update(job=job.id, state="running")
                if run.get("stop"):
                    self.svc.stop(job)
                self.drawing = {"n": len(self.designs) + 1, "run": run["id"], "since": time.time()}
                self._bump(run)
            seen = 0
            pending: list[threading.Thread] = []
            while True:
                with job.cond:
                    while len(job.results) <= seen and job.state not in ("done", "stopped", "failed"):
                        job.cond.wait(0.5)
                    new = job.results[seen:]
                    seen += len(new)
                    st = job.state
                for r in new:
                    with self.cond:
                        if not self._live(gen):
                            return
                        d = {"n": len(self.designs) + 1, "run": run["id"], "type": ty, "seed": str(r["seed"]),
                             "stage": "processing", "sample_s": r["timing"]["sample_s"], "raw": None, "processed": None,
                             "t": time.time()}
                        self.designs.append(d)
                        run["drawn"] += 1
                        more = st not in ("done", "stopped", "failed") and not run.get("stop") and run["drawn"] < run["designs"]
                        self.drawing = {"n": d["n"] + 1, "run": run["id"], "since": time.time()} if more else None
                        self._bump(d, run)
                    th = threading.Thread(target=self._process, args=(run, d, r, b, gen, job), daemon=True)
                    th.start()
                    pending.append(th)
                if st in ("done", "stopped", "failed"):
                    break
            for th in pending:
                th.join()
            with self.cond:
                if not self._live(gen):
                    return
                self.drawing = None
                run["state"] = "failed" if st == "failed" else ("stopped" if run.get("stop") or st == "stopped" else "done")
                run["error"] = job.error
                run["ended"] = time.time()
                self._bump(run)
        except AppError as e:
            with self.cond:
                run.update(state="failed", error=str(e), error_say=e.say, ended=time.time())
                self.drawing = None
                self._bump(run)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            with self.cond:
                run.update(state="failed", error=f"{type(e).__name__}: {e}", ended=time.time())
                self.drawing = None
                self._bump(run)

    def _process(self, run, d, r, b, gen, job):
        """The raw version first (the canvas settles into it), then the processed one."""
        out = {"raw": None, "processed": None}
        try:
            out["raw"] = self.worker.call("raw", brief=b["brief"], result=r)
            with self.cond:
                if not self._live(gen):
                    return
                d["raw"] = out["raw"]
                self._bump(d)
            out["processed"] = self.worker.call("processed", brief=b["brief"], n=d["n"], result=r)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            m = msg("processed.failed", error=str(e))
            out["processed"] = {"valid": False, "why": m["text"][:200], "why_say": m, "plan": None, "row": None, "rank": None}
        with self.cond:
            if not self._live(gen):
                return
            d.update(stage="done", raw=out["raw"], processed=out["processed"])
            if out["processed"].get("valid"):
                run["valid"] += 1
            if (out["raw"] or {}).get("valid"):
                run["valid_raw"] += 1
            run["seconds"] = round(time.time() - run["started"], 1)
            k = run["stop_after_valid"]
            if k and run["valid"] >= k and not run.get("stop"):
                run["stop"] = True
                self.svc.stop(job)
            self._bump(d, run)

    def texts(self) -> dict:
        """The page's German: this server's sentences (server/text/de.json) and stc's (stc.text, through the worker,
        asked once), with stc's names in both languages. Without the worker, this server's own alone."""
        if getattr(self, "_stc_texts", None) is None:
            try:
                self._stc_texts = self.worker.call("texts")
            except Exception:  # noqa: BLE001
                return {"de": TABLES["de"], "names": None}
        st = self._stc_texts
        return {"de": {**st["de"], **TABLES["de"]}, "names": st["names"]}

    def archive_rows(self, ty: str) -> dict:
        if ty not in self.archive or self.archive[ty].get("state") != "ready":
            got = self.worker.call("archive", type=ty)
            if not got.get("from") or got.get("state") == "stale":     # no rows file yet, or an old one: ask again next time
                return got
            self.archive[ty] = got
        return self.archive[ty]
