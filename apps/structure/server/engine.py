"""The structure model, loaded once, and the queue of jobs that use it: one model on the GPU, shared by every client.

The model is the FEM_Surrogate engine as the studio runs it: the studio's structure worker
(`stc/src/stc/structure/worker.py`, its `vendor/` copy of the engine's `surrogate` package byte for byte and of the
bridge `stbridge`) is loaded here by its file path, unchanged, and called in this process. So a run made here gives the
same numbers and the same files as the studio's own worker (checked on the studio's stored runs, see `test_service.py`).

One thread runs the jobs one after the other; nothing else touches the model. On the GPU a full run takes well under a
second and an outline measure about 10 ms, so one lane is enough.
"""
from __future__ import annotations

import hashlib
import importlib.util
import itertools
import json
import os
import secrets
import shutil
import sys
import threading
import time
import traceback
from collections import OrderedDict
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
HUB = APP.parents[1]
STC_STRUCTURE = HUB / "stc" / "src" / "stc" / "structure"
WORKER_PY = STC_STRUCTURE / "worker.py"
DEFAULT_WEIGHTS = HUB / "local" / "models" / "fem_surrogate" / "best_model.pth"
STATE = APP / ".state"
ENGINE_PIN = "62cafcadafbaa3d82b74bfb32e4269c2d5f6d3a0"
KEEP_S = 30 * 60          # finished jobs are kept in memory this long
CACHE_MAX = 4096          # outline answers kept by request sha


def load_worker():
    """The studio's worker module, loaded by file path (it imports nothing from `stc`)."""
    name = "stc_structure_worker"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, WORKER_PY)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def load_options():
    """`stc/structure/options.py` (the option's bare request and its structure score, moved from the studio's ranking),
    loaded by file path; None while it does not exist."""
    p = STC_STRUCTURE / "options.py"
    if not p.is_file():
        return None
    name = "stc_structure_options"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, p)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


class Cancelled(BaseException):
    """Raised from the progress of a run that was cancelled (the worker calls progress on every step)."""


def request_sha(req: dict, engine: str) -> str:
    """The key of an outline answer: the engine's name and the request without the export's time stamp (as the studio's
    ranking keys its runs)."""
    body = dict(req, engine_name=engine)
    if isinstance(req.get("export"), dict):
        body["export"] = {k: v for k, v in req["export"].items() if k != "exportedAt"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


class Job:
    _ids = itertools.count(1)

    def __init__(self, kind: str, client: str, engine: str, payload, folder: Path | None):
        self.id = f"{kind[0]}-{next(Job._ids):05d}-{secrets.token_hex(3)}"
        self.kind, self.client, self.engine, self.payload = kind, client, engine, payload
        self.folder = folder
        self.state = "queued"          # queued, running, done, failed, cancelled
        self.error = None
        self.answer = None             # outlines and predict: the answer in memory
        self.created = time.time()
        self.started = self.ended = None
        self.cancel = False
        self.progress = None           # the live Progress object while it runs

    def view(self, position: int | None) -> dict:
        out = {"run": self.id, "kind": self.kind, "client": self.client, "engine": self.engine, "state": self.state,
               "position": position, "error": self.error,
               "seconds": round((self.ended or time.time()) - (self.started or time.time()), 3) if self.started else 0.0,
               "folder": str(self.folder) if self.folder else None}
        p = self.progress
        if p is not None:
            out.update(stage=p.stage, done=p.done, total=p.total, message=p.message)
        elif self.folder is not None:
            pr = _read(self.folder / "progress.json")
            if isinstance(pr, dict):
                out.update({k: pr.get(k) for k in ("stage", "done", "total", "message")})
        return out


def _read(p: Path):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


class StructureEngine:
    def __init__(self, device: str = "auto", weights: Path | None = None, preload: bool = True):
        self.wk = load_worker()
        self.FM = self.wk.FM
        self.device_setting = device
        self.weights = Path(weights or os.environ.get("STC_SURROGATE_WEIGHTS") or DEFAULT_WEIGHTS)
        self.model = "loading" if preload else "idle"
        self.model_error = None
        self._check = None
        self.device = None
        self.torch = None
        self.gpu_name = None
        self.load_s = None
        self.jobs: dict[str, Job] = {}
        self.queue: list[Job] = []
        self.cache: OrderedDict = OrderedDict()
        self.counts = {"runs": 0, "outlines": 0, "predictions": 0, "checks": 0, "cache_hits": 0}
        self.cond = threading.Condition()
        self.current: Job | None = None
        self.stopping = False
        self._patch_worker()
        self.thread = threading.Thread(target=self._loop, name="structure model", daemon=True)
        self.thread.start()
        if preload:
            self.submit_internal("load")

    # ------------------------------------------------------------------ the worker, unchanged, made to serve
    def _patch_worker(self) -> None:
        """Two things the service decides for every run, set on the loaded module, not in its file: the device (one
        model on one device, whatever device a request names) and a progress that stops a cancelled run."""
        wk, eng = self.wk, self
        orig_device_of = wk.device_of

        def device_of(torch, dev):
            return orig_device_of(torch, eng.device_setting)

        wk.device_of = device_of
        Base = wk.Progress

        class ServiceProgress(Base):
            def set(self, *a, **kw):
                job = eng.current
                if job is not None and job.cancel:
                    raise Cancelled("the structure run was cancelled")
                if job is not None and job.progress is None:
                    job.progress = self          # the launcher's activity and the run's view read it
                return super().set(*a, **kw)

        self.Progress = ServiceProgress
        wk.Progress = ServiceProgress      # `one` builds its progress from the module's name

    # ------------------------------------------------------------------ the loop
    def submit_internal(self, kind: str) -> None:
        with self.cond:
            j = Job(kind, "service", "stbridge", None, None)
            self.queue.insert(0, j)
            self.cond.notify_all()

    def submit(self, kind: str, client: str, engine: str, payload, folder: Path | None = None) -> Job:
        if engine not in ("stbridge", "standin"):
            raise ValueError(f"unknown structure engine {engine!r}: use stbridge or standin")
        j = Job(kind, client, engine, payload, folder)
        if kind == "run" and j.folder is None:
            j.folder = STATE / "runs" / j.id
        with self.cond:
            self._sweep()
            self.jobs[j.id] = j
            self.queue.append(j)
            self.cond.notify_all()
        return j

    def position(self, j: Job) -> int | None:
        if j.state != "queued":
            return None
        return sum(1 for q in self.queue if q is not j and q.created <= j.created and q.kind != "load") + (
            1 if self.current is not None else 0)

    def get(self, run: str) -> Job | None:
        return self.jobs.get(run)

    def wait(self, j: Job, seconds: float, seen: tuple) -> None:
        end = time.time() + max(0.0, min(30.0, seconds))
        with self.cond:
            while time.time() < end and (j.state, self._done_of(j)) == seen and j.state in ("queued", "running"):
                self.cond.wait(timeout=min(0.25, end - time.time()))

    def _done_of(self, j: Job):
        return j.progress.done if j.progress is not None else None

    def snapshot(self, j: Job) -> tuple:
        return (j.state, self._done_of(j))

    def cancel(self, j: Job) -> bool:
        with self.cond:
            if j.state == "queued":
                self.queue.remove(j)
                self._finish(j, "cancelled", "the structure run was cancelled")
                if j.kind == "run" and j.folder is not None:
                    j.folder.mkdir(parents=True, exist_ok=True)
                    self.wk.write_json(j.folder / "result.json",
                                       {"format": self.FM.ERROR, "error": "the structure run was cancelled", "unit": None})
                return True
            if j.state == "running":
                j.cancel = True
                return True
        return False

    def _finish(self, j: Job, state: str, error: str | None = None) -> None:
        j.state, j.error, j.ended = state, error, time.time()
        j.progress = None
        self.cond.notify_all()

    def _sweep(self) -> None:
        now = time.time()
        for k in [k for k, j in self.jobs.items() if j.ended and now - j.ended > KEEP_S]:
            j = self.jobs.pop(k)
            if j.folder is not None and j.folder.is_relative_to(STATE / "runs"):
                shutil.rmtree(j.folder, ignore_errors=True)

    def _loop(self) -> None:
        while True:
            with self.cond:
                while not self.queue and not self.stopping:
                    self.cond.wait(timeout=1.0)
                if self.stopping:
                    return
                j = self.queue.pop(0)
                self.current = j
                j.state, j.started = "running", time.time()
                self.cond.notify_all()
            try:
                if j.kind == "load":
                    self._load()
                    with self.cond:
                        self.current = None
                    continue
                if j.engine == "stbridge" and self.model != "ready":
                    self._load()
                    if self.model != "ready":
                        raise RuntimeError(f"the structure model is not available: {self.model_error}")
                getattr(self, "_do_" + j.kind)(j)
                with self.cond:
                    self.current = None
                    self._finish(j, "cancelled" if j.cancel else ("failed" if j.error else "done"), j.error)
            except Cancelled:
                with self.cond:
                    self.current = None
                    self._finish(j, "cancelled", "the structure run was cancelled")
            except BaseException as e:  # noqa: BLE001 - a job that fails leaves the service running
                traceback.print_exc()
                with self.cond:
                    self.current = None
                    self._finish(j, "failed", f"{type(e).__name__}: {e}"[:400])

    # ------------------------------------------------------------------ the model
    def _load(self) -> None:
        if self.model == "ready":
            return
        self.model, t = "loading", time.perf_counter()
        try:
            import torch

            torch.set_num_threads(4)
            wk = self.wk
            wk.check_weights(self.weights)
            dev = wk.device_of(torch, "auto")
            wk.surrogate(self.weights, dev)
            wk._modules()
            from stbridge import furnish, reloop, thin  # noqa: F401  (imported once, as a run imports them)
            self.device, self.torch = dev, torch.__version__
            self.gpu_name = torch.cuda.get_device_name(0) if dev == "cuda" else None
            self.load_s = round(time.perf_counter() - t, 2)
            self.model, self.model_error = "ready", None
        except BaseException as e:  # noqa: BLE001
            traceback.print_exc()
            self.model, self.model_error = "failed", f"{type(e).__name__}: {e}"[:400]

    def info(self) -> dict:
        man = _read(STC_STRUCTURE / "vendor" / "MANIFEST.json") or {}
        return {"name": "FEM_Surrogate", "pin": ENGINE_PIN[:7], "bridge": "stbridge (stc vendor copy)",
                "manifest_sha256": self.wk.manifest_sha(), "weights_sha256": (man.get("weights") or {}).get("sha256"),
                "device": self.device, "device_setting": self.device_setting, "gpu_name": self.gpu_name,
                "torch": self.torch, "load_s": self.load_s}

    def queue_view(self) -> dict:
        with self.cond:
            return {"jobs": len([q for q in self.queue if q.kind != "load"]),
                    "running": self.current.id if self.current is not None and self.current.kind != "load" else None,
                    **self.counts}

    WORDS = {"load": "Loading the structure model", "run": "Checking the walls of a building",
             "outlines": "Estimating the structure of {n} options", "predict": "Estimating the load of a building",
             "check": "Checking the walls drawn"}
    WORDS_DE = {"load": "Das Tragwerksmodell wird geladen", "run": "Die Wände eines Gebäudes werden geprüft",
                "outlines": "Das Tragwerk von {n} Varianten wird abgeschätzt", "predict": "Die Ausnutzung eines Gebäudes wird abgeschätzt",
                "check": "Die gezeichneten Wände werden geprüft"}

    def activity(self) -> dict | None:
        """For the launcher: what the model is doing, in public English (text) and German (text_de); None when idle."""
        with self.cond:
            j = self.current
            waiting = len([q for q in self.queue if q.kind != "load"])
            if j is None and not waiting:
                return None
            out = {"busy": True, "queue": waiting}
            if j is not None:
                n = len(j.payload) if j.kind == "outlines" and isinstance(j.payload, list) else 0
                out["text"] = self.WORDS.get(j.kind, "Working").format(n=n)
                out["text_de"] = self.WORDS_DE.get(j.kind, "In Arbeit").format(n=n)
                p = j.progress
                if p is not None and p.total:
                    out["progress"] = round(min(1.0, p.done / p.total), 3)
                out["since"] = time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(j.started or time.time()))
            else:
                out["text"] = f"{waiting} {'job' if waiting == 1 else 'jobs'} waiting"
                out["text_de"] = f"{waiting} {'Auftrag wartet' if waiting == 1 else 'Aufträge warten'}"
            return out

    # ------------------------------------------------------------------ the three kinds of job
    def _do_run(self, j: Job) -> None:
        """One full structure run, as the studio's worker makes it: the files `request.json`, `progress.json`,
        `live.jsonl`, `result.partial.json`, `result.json` in the job's folder."""
        wk, d = self.wk, j.folder
        d.mkdir(parents=True, exist_ok=True)
        if not (d / "request.json").is_file() or j.payload is not None:
            wk.write_json(d / "request.json", j.payload)
        weights = str(self.weights) if j.engine == "stbridge" else None
        # absolute paths, no chdir: the working folder is the process's, shared with the HTTP threads (studio, 12-13)
        code = wk.one(d.resolve() / "request.json", d.resolve() / "result.json", d.resolve() / "progress.json", j.engine, weights)
        self.counts["runs"] += 1
        if j.cancel:
            wk.write_json(d / "result.json", {"format": self.FM.ERROR, "error": "the structure run was cancelled", "unit": None})
            return
        if code != 0:
            res = _read(d / "result.json") or {}
            j.error = str(res.get("error") or f"the run ended with code {code}")

    def _do_outlines(self, j: Job) -> None:
        """The outline measures of many requests, each predicted alone as the studio's `outlines` does; answers kept
        by request sha."""
        wk, runs = self.wk, j.payload
        weights = self.weights if j.engine == "stbridge" else None
        prog = self.Progress(None)
        j.progress = prog
        prog.set("outlines", 0, len(runs))
        out = {}
        for i, r in enumerate(runs):
            req = r.get("request")
            sha = request_sha(req, j.engine) if isinstance(req, dict) else None
            got = self.cache.get(sha) if sha else None
            if got is not None:
                self.cache.move_to_end(sha)
                self.counts["cache_hits"] += 1
            else:
                got = wk.outline_of(req, j.engine, weights, self.Progress(None))
                self.counts["outlines"] += 1
                if sha and got.get("state") == "done":
                    self.cache[sha] = got
                    while len(self.cache) > CACHE_MAX:
                        self.cache.popitem(last=False)
            out[r["key"]] = dict(got)
            prog.set(done=i + 1)
        j.answer = {"format": self.FM.OUTLINES_RESULT, "runs": out}

    def _do_check(self, j: Job) -> None:
        """Structure Check's own question (server/check.py, format structure-check@1): the building as drawn, its
        loads and deflection, and the gradient's suggestions when asked. Always the surrogate (no stand-in)."""
        if self._check is None:
            here = str(Path(__file__).resolve().parent)
            if here not in sys.path:
                sys.path.insert(0, here)
            from check import Check
            self._check = Check(self.wk, self.wk.surrogate(self.weights, self.device))
        j.answer = self._check.run(j.payload)
        self.counts["checks"] += 1

    def _do_predict(self, j: Job) -> None:
        """One prediction of the walls as placed: every unit with `fixed` gets that candidate's walls, no stage runs.
        The answer: the measures of the outlines alone and of the walls placed, per storey every side with its
        utilisation and every slab cell with its utilisation and displacement (mm)."""
        wk, req = self.wk, j.payload
        probs = self.FM.request_problems(req)
        if probs:
            raise ValueError(" ".join(probs[:4]))
        t0 = time.perf_counter()
        bld = wk.Building(req)
        prog = self.Progress(None)
        if j.engine == "standin":
            eng = wk.StandIn(req, bld, prog)
        else:
            eng = wk.Stbridge(req, bld, prog, self.weights)
        run = bld.run()
        np = bld.np
        base_real = eng.predict(bld.base.astype(np.float32))
        real = eng.predict(run["x"])
        drawing = wk._drawing(bld, run, real)
        E, V, frame = bld.E, bld.V, bld.frame
        for k, st in enumerate(drawing["storeys"] + [drawing["roof"]]):
            ch = E.slab_ch(k)
            disp = real[16 + k] if real.shape[0] > 16 + k else None      # displacement channel of slab level k (mm)
            if disp is not None:
                cells = np.argwhere(run["x"][ch] > 0)
                pos = {}
                for r, cc in cells:
                    cx, cy = V._cell(frame, int(r), int(cc))
                    pos[(round(float(cx), 3), round(float(cy), 3))] = float(disp[r, cc])
                for c in st["slab"]:
                    c["disp"] = round(pos.get((c["x"], c["y"]), 0.0), 5)
        self.counts["predictions"] += 1
        j.answer = {"format": "structure-prediction@1",
                    "engine": {"name": eng.name, "device": getattr(eng, "device", "cpu"), "torch": getattr(eng, "torch", "")},
                    "measures": {"outline": wk.measure(bld.EV, base_real, bld.base), "placed": wk.measure(bld.EV, real, run["x"])},
                    "units": wk._units(bld, run), **drawing, "warnings": list(bld.enc.warnings) + list(bld.notes),
                    "frame": {"swap": bool(getattr(frame, "swap", False))},
                    "seconds": round(time.perf_counter() - t0, 4)}

    def stop(self) -> None:
        with self.cond:
            self.stopping = True
            if self.current is not None:
                self.current.cancel = True
            self.cond.notify_all()
        self.thread.join(timeout=10)
