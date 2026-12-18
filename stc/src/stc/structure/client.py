"""Start, watch, read and stop a structure run (plan `docs/integration/PLAN_steps-3-4.md`, Task 3). No torch.

Since decision H22 (2026-12-13) the real engine (`stbridge`) runs in the resident structure service (Structure Check's
server, `http://127.0.0.1:8775`, contract `apps/structure/INTERFACE.md`), which loads the model once on the graphics
card for every caller (H12). This module never starts a model process of its own for it: `start` posts the run to the
service with the run folder, and the service writes the run's files there as the worker did. The stand-in engine
(`standin`, the tests) still runs here, in a worker process of its own (`worker.py`). There is no fallback from the
service to a local worker: when the service does not answer, the run fails with a sentence that says so.

A run lives in one folder: `request.json` (written here), `run.json` (written here: `started_at`, `engine`,
`budget_s`; for a service run `service` and `run`, the service's id of it, null for a batch of outline measures or a
run the service did not take; for a local stand-in run `pid`, `python`, `create_time` and `worker` for the identity
check of `cancel`), `progress.json`, `live.jsonl` and `result.json` (written by the worker, in the service or here),
`result.partial.json` (the stages finished so far, after every stage but the last), `worker.log` (a local worker's own
output). This module never waits for a run, so a route can answer at once and poll `state`.

Environment: `STC_STRUCTURE_ENGINE` (`stbridge` by default, `standin` for tests), `STC_STRUCTURE_SERVICE` (the
service's address, `http://127.0.0.1:8775` by default; the tests point it at a fake), `STC_STRUCTURE_PYTHON` (the Python
that runs a local stand-in worker, this one by default; a path ending in `.py` is run as a script with the current
Python, for tests). `python` and `weights_path` still name the places `stc.config` resolves (`structure_python`,
`surrogate_weights`); the client itself no longer needs them.

The one interface (rebuild R2, decision H12): every call of the studio to the structural model goes through the functions
of this module (`python`, `weights_path`, `available`, `start`, `start_outlines`, `state`, `result`, `outlines_result`,
`live`, `partial`, `cancel`, `keep_warm`, `warm_up`, `stop_warm`), never to `worker.py` or `stc.structure` directly
(`tests/unit/test_structure_one_interface.py`).
"""
from __future__ import annotations

import atexit
import http.client
import importlib.util
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from stc import structure as S
from stc import text as T
from stc.structure import formats as FM

ENV_PYTHON = "STC_STRUCTURE_PYTHON"
ENV_ENGINE = "STC_STRUCTURE_ENGINE"
ENV_SERVICE = "STC_STRUCTURE_SERVICE"
SERVICE_URL = "http://127.0.0.1:8775"     # the structure service (apps/structure/INTERFACE.md), started by the launcher
ENGINES = ("stbridge", "standin")          # part of the request sha of kept results (`stc.structure.options`): never renamed
LOCAL_ENGINES = ("standin",)               # run here in a worker of their own; every other engine runs in the service
VENV_STRUCTURE = ".venv-structure"   # the second Python with torch (decided by 2026-11-24)
GRACE_S = 300          # beyond the sum of the stage budgets: loading, the measures between stages, a slow disk
WORKER = S.package_dir() / "worker.py"
CANCELLED = "the structure run was cancelled"

_PROCS: dict[int, subprocess.Popen] = {}     # the workers this process started (reaped by `state`)


class StructureError(Exception):
    """A run cannot start; `problems` lists the request's problems when that is the reason."""

    def __init__(self, message: str, problems: list[str] | None = None):
        super().__init__(message)
        self.problems = problems or []


def _library_root() -> Path | None:
    from stc import config

    return config.find_library_root()


def _library_roots() -> list[Path]:
    from stc import config

    return config.library_roots()


def structure_venv_python(root: Path | None) -> Path | None:
    """`<library root>/.venv-structure/Scripts/python.exe` (Windows) or `.../bin/python` when that file exists."""
    if root is None:
        return None
    for rel in (("Scripts", "python.exe"), ("bin", "python")):
        p = Path(root) / VENV_STRUCTURE / Path(*rel)
        if p.is_file():
            return p
    return None


def python() -> str | None:
    """`STC_STRUCTURE_PYTHON`; else the `.venv-structure` Python of the library root or of its main checkout (torch, for the graphics card) when it exists;
    else this Python when torch can be imported here; else None."""
    from stc import config

    found = config.structure_python(_library_roots())    # the variable, then the library root, then the main checkout of a worktree copy
    if found:
        return found
    return sys.executable if importlib.util.find_spec("torch") is not None else None


def weights_path() -> Path | None:
    """The surrogate's weights (`stc.structure.weights_path`, resolved in `stc.config`), or None."""
    return S.weights_path()


def available() -> tuple[bool, str]:
    """(available, the engine's name or why not): `stbridge` needs the structure service answering with its model not
    failed (`GET /api/health`; a model still loading counts, its jobs wait for it); the stand-in
    (`STC_STRUCTURE_ENGINE=standin`, the tests) is available and named, so its numbers are never taken for the engine's."""
    engine = os.environ.get(ENV_ENGINE) or "stbridge"
    if engine in LOCAL_ENGINES:
        return True, engine
    try:
        code, doc = _call("GET", "/api/health", timeout=HEALTH_TIMEOUT_S)
    except ServiceDown as e:
        return False, (e.args[0] if e.args and isinstance(e.args[0], str) else str(e))      # the words with their code (stc.text)
    if code != 200 or not isinstance(doc, dict) or doc.get("app") != "structure":
        return False, T.coded(f"something else answers at {service_url()}, not the structure service", "structure.service.other", url=service_url())
    if doc.get("model") == "failed":
        if doc.get("error"):
            return False, T.coded(f"the structure model could not be loaded: {doc['error']}", "structure.service.model_failed.why", why=str(doc["error"]))
        return False, T.coded("the structure model could not be loaded", "structure.service.model_failed")
    return True, engine


def _read(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write(p: Path, doc: dict) -> None:
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, p)


def _iso(t: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(t))


# ------------------------------------------------------------------------------------- the structure service (H22) --

HEALTH_TIMEOUT_S = 3.0     # health answers within about 0.1 s, also while a job runs
CALL_TIMEOUT_S = 15.0      # the other routes answer at once (the outlines wait for their answer: a timeout of their own)
VIEW_FRESH_S = 0.5         # `state` asks the service about a run at most this often (the ranking polls every 0.05 s)
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))     # never through a proxy: the service is local
_VIEWS: dict = {}          # service run id -> (time asked, (status, view)) of the last `GET runs/{run}`
_OUTLINES: dict = {}       # run folder -> the thread of this process waiting for the service's outline answer
_OLOCK = threading.Lock()  # one writer of an outlines run's result.json (its thread or `cancel`)


class ServiceDown(Exception):
    """The structure service did not answer; the message says so in words."""


def service_url() -> str:
    """The structure service's address: `STC_STRUCTURE_SERVICE`, else `http://127.0.0.1:8775`."""
    return (os.environ.get(ENV_SERVICE) or SERVICE_URL).rstrip("/")


def not_running() -> str:
    return T.coded(f"the structure service is not running (nothing answers at {service_url()}): start it from the launcher",
                   "structure.service.not_running", url=service_url())


def _call(method: str, path: str, body: dict | None = None, timeout: float = CALL_TIMEOUT_S) -> tuple[int, dict | None]:
    """(HTTP status, JSON answer or None) of one call to the service; raises `ServiceDown` when it does not answer."""
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(service_url() + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data is not None else {})
    late = T.coded(f"the structure service at {service_url()} did not answer within {timeout:.0f} s", "structure.service.late",
                   url=service_url(), s=int(f"{timeout:.0f}"))
    try:
        with _OPENER.open(req, timeout=timeout) as r:
            return r.status, _loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            return e.code, _loads(e.read())
        finally:
            e.close()
    except TimeoutError:
        raise ServiceDown(late) from None
    except urllib.error.URLError as e:
        raise ServiceDown(late if isinstance(e.reason, TimeoutError) else not_running()) from None
    except (OSError, http.client.HTTPException):
        raise ServiceDown(not_running()) from None


def _loads(raw: bytes):
    try:
        return json.loads(raw.decode("utf-8"))
    except ValueError:
        return None


def _says(doc, code: int) -> str:
    """The service's own sentence of an error answer, else its status."""
    err = doc.get("error") if isinstance(doc, dict) else None
    if isinstance(err, dict) and err.get("message"):
        return str(err["message"])
    return f"it answered with status {code}"


def _is_service_run(run) -> bool:
    return isinstance(run, dict) and "service" in run


def _engine(engine: str | None) -> str:
    engine = engine or os.environ.get(ENV_ENGINE) or "stbridge"
    if engine not in ENGINES:
        raise StructureError(f"unknown structure engine {engine!r}: use one of {', '.join(ENGINES)}")
    return engine


def _fresh_folder(run_dir: Path) -> Path:
    """The run folder, absolute and made, with the files of an earlier run removed. Raises `StructureError` while a run
    still runs there."""
    run_dir = Path(run_dir).resolve()
    run_dir.mkdir(parents=True, exist_ok=True)
    if state(run_dir)["state"] == "running":
        raise StructureError(f"a structure run is still running in {run_dir.name}")
    for name in ("result.json", "result.partial.json", "progress.json", "run.json", LIVE, "worker.log"):
        (run_dir / name).unlink(missing_ok=True)
    _OUTLINES.pop(str(run_dir), None)
    return run_dir


def _failed_run(run_dir: Path, run: dict, error: str) -> dict:
    """A run that could not start: `run.json` and an error result with `error`, so `state` says `failed` and why."""
    _write(run_dir / "run.json", run)
    _write(run_dir / "result.json", {"format": FM.ERROR, "error": error, "unit": None})
    return run


def _post_run(request: dict, run_dir: Path, engine: str, budget: float) -> dict:
    """`POST /api/structure/runs` with the run folder: the service writes the run's files there."""
    run_dir = _fresh_folder(run_dir)
    _write(run_dir / "request.json", request)
    run = {"service": service_url(), "run": None, "engine": engine, "started_at": _iso(time.time()), "budget_s": budget}
    try:
        code, doc = _call("POST", "/api/structure/runs",
                          {"request": request, "client": "studio", "engine": engine, "folder": str(run_dir)})
    except ServiceDown as e:
        return _failed_run(run_dir, run, str(e))
    err = doc.get("error") if isinstance(doc, dict) else None
    if code == 400 and isinstance(err, dict) and err.get("problems"):
        probs = [str(x) for x in err["problems"]]
        raise StructureError("the request has problems: " + " ".join(probs), probs)
    if code not in (200, 202) or not isinstance(doc, dict) or not isinstance(doc.get("run"), str):
        if code == 503:          # model_failed: the service's own sentence says the model could not be loaded
            return _failed_run(run_dir, run, _says(doc, code))
        return _failed_run(run_dir, run, f"the structure service refused the run: {_says(doc, code)}")
    run["run"] = doc["run"]
    _write(run_dir / "run.json", run)
    return run


def _post_outlines(doc: dict, run_dir: Path, engine: str, budget: float) -> dict:
    """`POST /api/structure/outlines` answers when every measure is made, so a thread of this process waits for it and
    writes the answer (or an error document) as the run's `result.json`; `run.json` names no service run (`run` null,
    `kind` outlines)."""
    run_dir = _fresh_folder(run_dir)
    _write(run_dir / "request.json", doc)
    run = {"service": service_url(), "run": None, "kind": "outlines", "engine": engine, "started_at": _iso(time.time()),
           "budget_s": budget}
    _write(run_dir / "run.json", run)
    body = {"runs": doc["runs"], "client": "studio", "engine": engine}
    t = threading.Thread(target=_wait_outlines, args=(body, run_dir, budget + GRACE_S),
                         name=f"structure outlines {run_dir.name}", daemon=True)
    _OUTLINES[str(run_dir)] = t
    t.start()
    return run


def _wait_outlines(body: dict, run_dir: Path, timeout: float) -> None:
    try:
        code, doc = _call("POST", "/api/structure/outlines", body, timeout=timeout)
        if code == 200 and isinstance(doc, dict) and doc.get("format") == FM.OUTLINES_RESULT:
            out = doc
        elif code == 503 and isinstance(doc, dict) and (doc.get("error") or {}).get("code") == "model_failed":
            out = {"format": FM.ERROR, "error": _says(doc, code), "unit": None}
        else:
            out = {"format": FM.ERROR, "error": f"the structure service gave no outline measures: {_says(doc, code)}",
                   "unit": None}
    except ServiceDown as e:
        out = {"format": FM.ERROR, "error": str(e), "unit": None}
    except Exception as e:  # noqa: BLE001 - the run must end with a result either way
        out = {"format": FM.ERROR, "error": f"the outline measures failed: {type(e).__name__}: {e}"[:300], "unit": None}
    with _OLOCK:
        if _read(run_dir / "result.json") is None:          # not cancelled meanwhile
            try:
                _write(run_dir / "result.json", out)
            except OSError:
                pass


def _service_alive(run_dir: Path, run: dict) -> tuple[bool, str]:
    """(the service run still queued or running, why not when it is not) for a run without a result in its folder."""
    rid = run.get("run")
    if rid is None:              # a batch of outline measures: the thread of this process waits for the answer
        t = _OUTLINES.get(str(Path(run_dir).resolve()))
        if t is not None and t.is_alive():
            return True, ""
        return False, ("the structure service gave no answer for the outline measures"
                       + ("" if t is not None else " (the studio was restarted while it waited)"))
    seen = _VIEWS.get(rid)
    if seen is not None and time.time() - seen[0] < VIEW_FRESH_S:
        code, doc = seen[1]
    else:
        try:
            code, doc = _call("GET", f"/api/structure/runs/{rid}", timeout=HEALTH_TIMEOUT_S)
        except ServiceDown as e:
            _VIEWS.pop(rid, None)
            return False, str(e)
        _VIEWS[rid] = (time.time(), (code, doc))
    if code == 404:
        return False, "the structure service no longer knows this run (it was restarted while the run was on it)"
    if code != 200 or not isinstance(doc, dict):
        return False, f"the structure service could not say how the run is: {_says(doc, code)}"
    st = doc.get("state")
    if st in ("queued", "running"):
        return True, ""
    _VIEWS.pop(rid, None)
    return False, str(doc.get("error") or f"the structure service ended the run ({st}) without a result")


def _cancel_service(run_dir: Path, run: dict, reason: str) -> bool:
    rid = run.get("run")
    res_p = run_dir / "result.json"
    if rid is None:
        t = _OUTLINES.get(str(run_dir.resolve()))
        if t is None or not t.is_alive():
            return False
        with _OLOCK:
            if _read(res_p) is None:
                _write(res_p, {"format": FM.ERROR, "error": reason, "unit": None})
        return True
    try:
        code, doc = _call("POST", f"/api/structure/runs/{rid}/cancel", {})
    except ServiceDown:
        return False
    _VIEWS.pop(rid, None)
    if code != 200 or not isinstance(doc, dict) or not doc.get("cancelled"):
        return False
    end = time.time() + 10          # a queued run gets its error result at once, a running one at its next step
    while _read(res_p) is None and time.time() < end:
        time.sleep(0.05)
    res = _read(res_p)
    if res is None or (reason != CANCELLED and isinstance(res, dict) and res.get("format") == FM.ERROR):
        _write(res_p, {"format": FM.ERROR, "error": reason, "unit": None})
    return True


# ------------------------------------------------------------------------------------------------- the runs --

def start(request: dict, run_dir: Path, *, engine: str | None = None) -> dict:
    """Check the request, write it, hand it to the structure service (or start the local stand-in worker), write and
    return `run.json`. Raises `StructureError` for a request with problems, an unknown engine or a run still running in
    the folder. A service that does not answer or refuses the run gives a run that has failed with a sentence saying so
    (`state`), not an exception: no local worker takes over."""
    probs = FM.request_problems(request)
    if probs:
        raise StructureError("the request has problems: " + " ".join(probs), probs)
    engine = _engine(engine)
    if engine in LOCAL_ENGINES:
        return _launch(request, run_dir, engine, _budget(request), None)
    return _post_run(request, run_dir, engine, _budget(request))


OUTLINE_BUDGET_S = (60.0, 5.0)     # a batch of outline measures: 60 s plus 5 s a request (about 0.01 s each on the card)


def start_outlines(runs: list, run_dir: Path, *, engine: str | None = None) -> dict:
    """H331: one run for the outline measures of many requests (`runs` [(key, request)]): the batch written as the run's
    `request.json` (`FM.OUTLINES`) and posted to the structure service's `outlines` (or, for the stand-in, a job of kind
    `outlines` for a local worker); the result `FM.OUTLINES_RESULT` names per key its answer (`outlines_result`). Each
    request is checked by the worker, so one bad request fails alone. Raises `StructureError` when the run cannot start."""
    doc = {"format": FM.OUTLINES, "runs": [{"key": k, "request": r} for k, r in runs]}
    budget = OUTLINE_BUDGET_S[0] + OUTLINE_BUDGET_S[1] * len(runs)
    engine = _engine(engine)
    if engine in LOCAL_ENGINES:
        return _launch(doc, run_dir, engine, budget, "outlines")
    return _post_outlines(doc, run_dir, engine, budget)


def outlines_result(run_dir: Path) -> dict | None:
    """{key: answer} of a finished `start_outlines` run; None while it runs, after a failure, or when there is none."""
    doc = _read(Path(run_dir) / "result.json")
    return doc["runs"] if isinstance(doc, dict) and doc.get("format") == FM.OUTLINES_RESULT and isinstance(doc.get("runs"), dict) else None


def _proc(run: dict):
    """The worker's psutil process when it still runs and is the one `run.json` names; else None."""
    import psutil

    try:
        p = psutil.Process(int(run["pid"]))
        if run.get("create_time") is not None and abs(p.create_time() - float(run["create_time"])) > 1.0:
            return None
        if p.status() == psutil.STATUS_ZOMBIE:
            return None
        return p
    except (psutil.Error, KeyError, TypeError, ValueError):
        return None


def _is_worker(p) -> bool:
    try:
        return any(Path(a).name == "worker.py" for a in p.cmdline())
    except Exception:  # noqa: BLE001
        return False


def _command(py: str, run_dir: Path, engine: str, weights: Path | None, kind: str | None = None) -> list[str]:
    args = [str(WORKER), "--request", str(run_dir / "request.json"), "--result", str(run_dir / "result.json"),
            "--progress", str(run_dir / "progress.json"), "--engine", engine] + (["--outlines"] if kind == "outlines" else [])
    if weights is not None:
        args += ["--weights", str(weights)]
    return ([sys.executable, py] if py.lower().endswith(".py") else [py]) + args


def _launch(request: dict, run_dir: Path, engine: str, budget: float, kind: str | None) -> dict:
    """A local worker of the stand-in engine (or the warm one, `keep_warm`): it reads no model, so it needs no service."""
    weights = None
    py = os.environ.get(ENV_PYTHON) or sys.executable
    run_dir = Path(run_dir).resolve()           # the worker runs with the run folder as its working folder
    run_dir.mkdir(parents=True, exist_ok=True)
    if state(run_dir)["state"] == "running":
        raise StructureError(f"a structure run is still running in {run_dir.name}")
    for name in ("result.json", "result.partial.json", "progress.json", "run.json", LIVE) + (("worker.log",) if _WARM["on"] else ()):
        (run_dir / name).unlink(missing_ok=True)
    _OUTLINES.pop(str(run_dir), None)
    _write(run_dir / "request.json", request)
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    kw = {}
    if os.name == "nt":
        kw["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    t = time.time()
    proc = _send_warm(py, engine, weights, run_dir, kind) if _WARM["on"] else None
    warm = proc is not None
    if proc is None:
        with open(run_dir / "worker.log", "wb") as log:
            try:
                proc = subprocess.Popen(_command(py, run_dir, engine, weights, kind), cwd=str(run_dir), env=env,
                                        stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, **kw)
            except OSError as e:
                raise StructureError(f"the structure worker could not be started with {py}: {e}") from None
        _PROCS[proc.pid] = proc
    try:
        import psutil

        ct = psutil.Process(proc.pid).create_time()
    except Exception:  # noqa: BLE001 - it may already have ended
        ct = None
    run = {"pid": proc.pid, "started_at": _iso(t), "engine": engine, "python": py, "create_time": ct,
           "worker": str(WORKER), "budget_s": budget}
    if warm:
        run["warm"] = True
    _write(run_dir / "run.json", run)
    return run


# ------------------------------------------------------------------------------------------ the warm worker (H250) --
# Since H22 the model is the structure service's, loaded once there: for `stbridge` nothing is kept warm here, `warm_up`
# does nothing and `warm_worker` stays None (the studio's health lists no worker). What is left serves the local
# stand-in only (the tests): a worker that stays (`worker.py --serve`), turned on by `keep_warm(True)`; `start` then
# hands each stand-in run to it as a job line (the run folder, the request, result and progress files as for a worker of
# its own, the `STC_STRUCTURE_*` names of the environment at that moment), and the run's `run.json` names the warm
# worker's pid, so `state` and `cancel` work as before (a cancel ends the warm worker; the next run starts a new one).
# One run at a time: while the warm worker runs a job, another run gets a worker of its own. A warm worker that died, or
# that was started for another Python or engine, is replaced. It ends with the server: its standard input closes.

_WARM: dict = {"on": False, "proc": None, "key": None, "run_dir": None, "log": None, "finished": None}
_WLOCK = threading.Lock()


def keep_warm(on: bool = True) -> None:
    """Turn the warm worker of the local stand-in on (or off, which ends it) for this process; no effect on `stbridge`
    runs, which the structure service makes."""
    _WARM["on"] = bool(on)
    if not on:
        stop_warm()


def _warm_alive() -> bool:
    proc = _WARM["proc"]
    return proc is not None and proc.poll() is None


def warm_worker() -> dict | None:
    """The warm worker of this process for a health answer, or None when none was started (always with `stbridge`,
    whose model is the service's): {pid, state} with state `ready` (running) or `ended`. Reads without the lock, so it
    answers at once."""
    proc = _WARM["proc"]
    if proc is None:
        return None
    return {"pid": proc.pid, "state": "ready" if proc.poll() is None else "ended"}


def _warm_key(py: str, engine: str, weights) -> tuple:
    return (py, engine, str(weights) if weights is not None else None, str(WORKER))


def _start_warm(py: str, engine: str, weights, preload: bool) -> subprocess.Popen:
    """A new warm worker (the lock is held by the caller); its own output goes to a file in the temp folder."""
    import tempfile

    stop_warm(locked=True)
    d = Path(tempfile.gettempdir()) / "stc-structure"
    d.mkdir(parents=True, exist_ok=True)
    log = open(d / f"warm-{os.getpid()}.log", "ab")
    args = [str(WORKER), "--serve", "--engine", engine] + (["--weights", str(weights)] if weights is not None else [])
    if preload:
        args.append("--preload")
    cmd = ([sys.executable, py] if py.lower().endswith(".py") else [py]) + args
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    kw = {}
    if os.name == "nt":
        kw["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    try:
        proc = subprocess.Popen(cmd, cwd=str(d), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, **kw)
    except OSError:
        log.close()
        raise
    _WARM.update(proc=proc, key=_warm_key(py, engine, weights), run_dir=None, log=log, finished=None)
    _PROCS[proc.pid] = proc
    threading.Thread(target=_read_warm, args=(proc, log), name="structure warm worker", daemon=True).start()
    return proc


def _read_warm(proc: subprocess.Popen, log) -> None:
    """The warm worker's own output into its log file; a finished job's line marks the worker free again."""
    try:
        for raw in proc.stdout:
            try:
                log.write(raw)
                log.flush()
            except (OSError, ValueError):
                pass
            try:
                doc = json.loads(raw.decode("utf-8", "replace"))
            except ValueError:
                continue
            if isinstance(doc, dict) and isinstance(doc.get("result"), str) and _WARM["proc"] is proc:
                _WARM["finished"] = doc["result"]
    except (OSError, ValueError):
        pass


def _send_warm(py: str, engine: str, weights, run_dir: Path, kind: str | None = None):
    """Hand the run in `run_dir` (its request written) to the warm worker: the worker's Popen, or None when the warm
    worker is busy with another run or cannot take it (the caller then starts a worker of its own)."""
    with _WLOCK:
        key = _warm_key(py, engine, weights)
        busy = _WARM["run_dir"]
        if (_warm_alive() and _WARM["key"] == key and busy is not None and _WARM.get("finished") != str(Path(busy) / "result.json")
                and not (Path(busy) / "result.json").is_file()):
            return None
        env = {k: v for k, v in os.environ.items() if k.startswith("STC_STRUCTURE_")}
        job = {"request": str(run_dir / "request.json"), "result": str(run_dir / "result.json"),
               "progress": str(run_dir / "progress.json"), "cwd": str(run_dir), "env": env}
        if kind:
            job["kind"] = kind
        line = (json.dumps(job, ensure_ascii=False) + "\n").encode("utf-8")
        for _attempt in range(2):
            try:
                if not _warm_alive() or _WARM["key"] != key:
                    _start_warm(py, engine, weights, preload=False)
                proc = _WARM["proc"]
                proc.stdin.write(line)
                proc.stdin.flush()
                _WARM["run_dir"] = str(run_dir)
                return proc
            except (OSError, ValueError):
                stop_warm(locked=True)
        return None


def warm_up() -> bool:
    """Nothing since H22: the structure service loads the model at its own start and keeps it (the studio's start still
    calls this). Always False: no worker was started."""
    return False


def stop_warm(locked: bool = False) -> None:
    """End the warm worker (its standard input closed, then ended if it does not leave)."""
    if not locked:
        with _WLOCK:
            return stop_warm(locked=True)
    proc, log = _WARM["proc"], _WARM["log"]
    _WARM.update(proc=None, key=None, run_dir=None, log=None, finished=None)
    if proc is not None:
        try:
            proc.stdin.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            _kill_tree(proc.pid)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        _PROCS.pop(proc.pid, None)
    if log is not None:
        try:
            log.close()
        except Exception:  # noqa: BLE001
            pass


def _kill_tree(pid: int) -> None:
    try:
        import psutil

        p = psutil.Process(pid)
        for q in [*p.children(recursive=True), p]:
            try:
                q.kill()
            except psutil.Error:
                pass
    except Exception:  # noqa: BLE001
        pass


atexit.register(stop_warm)


def _budget(request: dict) -> float:
    b = {"fill": 600, "reloop": 300, "thin": 600, **(request.get("budget_s") or {})}
    return float(sum(b[s] for s in request["stages"]))


def _seconds(run: dict, end: float | None = None) -> float:
    try:
        t0 = time.mktime(time.strptime(run["started_at"][:19], "%Y-%m-%dT%H:%M:%S"))
    except (KeyError, ValueError, TypeError):
        return 0.0
    return round(max(0.0, (end or time.time()) - t0), 1)


def _log_tail(run_dir: Path) -> str:
    try:
        lines = [x.strip() for x in (run_dir / "worker.log").read_text(encoding="utf-8", errors="replace").splitlines()]
    except OSError:
        return ""
    lines = [x for x in lines if x]
    return lines[-1][:300] if lines else ""


def _ended(run_dir: Path, run: dict, res: dict, out: dict) -> dict:
    """`out` for a run with its `result.json`: done, or failed with the error document's sentence."""
    try:
        end = (run_dir / "result.json").stat().st_mtime
    except OSError:
        end = None
    out["seconds"] = _seconds(run, end)
    if res.get("format") in (FM.RESULT, FM.OUTLINES_RESULT):
        out["state"] = "done"
    else:
        out["state"] = "failed"
        out["error"] = (res.get("error") if res.get("format") == FM.ERROR else None) or "the result is unreadable"
    return out


def state(run_dir: Path) -> dict:
    """{"state": "none" | "running" | "done" | "failed", "stage", "done", "total", "message", "seconds", "error"}.

    `failed` when the result is an error document, or the run is gone without a result (a local worker ended, the
    structure service not running or no longer knowing the run). A run that takes longer than its stages' budgets plus
    `GRACE_S` is stopped here and reported as failed (its finished stages stay in `result.partial.json`). A run waiting
    in the service's queue is `running`, as a worker starting up was."""
    run_dir = Path(run_dir)
    out = {"state": "none", "stage": None, "done": 0, "total": 0, "message": "", "seconds": 0.0, "error": None}
    run = _read(run_dir / "run.json")
    if not isinstance(run, dict):
        return out
    pr = _read(run_dir / "progress.json")
    if isinstance(pr, dict):
        out.update({k: pr.get(k, out[k]) for k in ("stage", "done", "total", "message")})
    if _is_service_run(run):
        return _service_state(run_dir, run, out)
    pid = run.get("pid")
    code = None
    if pid in _PROCS:
        code = _PROCS[pid].poll()
        if code is not None:
            _PROCS.pop(pid, None)
    res = _read(run_dir / "result.json")
    alive = False if res is not None else (code is None and _proc(run) is not None)
    if res is None and not alive:
        res = _read(run_dir / "result.json")          # it may have written the result just before it ended
    if isinstance(res, dict):
        return _ended(run_dir, run, res, out)
    out["seconds"] = _seconds(run)
    if alive:
        limit = float(run.get("budget_s") or 0) + GRACE_S
        if run.get("budget_s") and out["seconds"] > limit:
            cancel(run_dir, reason=f"the worker ran over its time budget of {limit:.0f} s and was stopped")
            return state(run_dir)
        out["state"] = "running"
        return out
    out["state"] = "failed"
    tail = _log_tail(run_dir)
    out["error"] = ("the structure worker ended without a result"
                    + (f" (exit code {code})" if code is not None else "") + (f": {tail}" if tail else ""))
    return out


def _service_state(run_dir: Path, run: dict, out: dict) -> dict:
    res = _read(run_dir / "result.json")
    alive, why = (False, "") if res is not None else _service_alive(run_dir, run)
    if res is None and not alive:
        res = _read(run_dir / "result.json")          # it may have been written just before the run ended
    if isinstance(res, dict):
        return _ended(run_dir, run, res, out)
    out["seconds"] = _seconds(run)
    if alive:
        limit = float(run.get("budget_s") or 0) + GRACE_S
        if run.get("budget_s") and out["seconds"] > limit:
            reason = f"the structure run ran over its time budget of {limit:.0f} s and was stopped"
            cancel(run_dir, reason=reason)
            res = _read(run_dir / "result.json")
            if isinstance(res, dict):
                return _ended(run_dir, run, res, out)
            out.update(state="failed", error=reason)
            return out
        out["state"] = "running"
        return out
    out.update(state="failed", error=why)
    return out


def result(run_dir: Path) -> dict | None:
    """The finished run's `stc-structure-result@1`; None while it runs, after a failure, or when there is none."""
    doc = _read(Path(run_dir) / "result.json")
    return doc if isinstance(doc, dict) and doc.get("format") == FM.RESULT else None


LIVE = "live.jsonl"      # the worker's lines of the run shown while it runs (worker.py, H280)


def live(run_dir: Path, since: int = -1) -> list[dict]:
    """The worker's live lines (`live.jsonl`, H280) whose `seq` is above `since`, in order; a line still being written
    (no line end yet) or unreadable is left for the next read. The structure service's worker writes them into the run
    folder as a local one does."""
    try:
        raw = (Path(run_dir) / LIVE).read_bytes()
    except OSError:
        return []
    out = []
    for line in raw.split(b"\n")[:-1]:          # the part after the last line end may be half written
        try:
            doc = json.loads(line.decode("utf-8"))
        except ValueError:
            continue
        if isinstance(doc, dict) and isinstance(doc.get("seq"), int) and doc["seq"] > since:
            out.append(doc)
    return out


def partial(run_dir: Path) -> dict | None:
    """The result of the stages finished so far (after every stage but the last); None when there is none."""
    doc = _read(Path(run_dir) / "result.partial.json")
    return doc if isinstance(doc, dict) and doc.get("format") == FM.RESULT else None


def cancel(run_dir: Path, *, reason: str = CANCELLED) -> bool:
    """Stop the run of `run.json` when it still runs and write an error result with `reason`. A service run: the
    service's `cancel` (a queued run leaves the queue, a running one stops at its next step), waited for up to 10 s. A
    local worker: ended when it still runs and is that worker (same pid, start time, `worker.py` in its command line).
    False, and nothing stopped, when there is no such run."""
    run_dir = Path(run_dir)
    run = _read(run_dir / "run.json")
    if not isinstance(run, dict) or _read(run_dir / "result.json") is not None:
        return False
    if _is_service_run(run):
        return _cancel_service(run_dir, run, reason)
    p = _proc(run)
    if p is None or not _is_worker(p):
        return False
    import psutil

    try:
        kids = p.children(recursive=True)     # a venv's python.exe is a launcher with the real Python as its child
    except psutil.Error:
        kids = []
    for q in [*kids, p]:
        try:
            q.kill()
        except psutil.NoSuchProcess:
            pass
        except psutil.Error:
            return False
    psutil.wait_procs([*kids, p], timeout=10)
    proc = _PROCS.pop(int(run["pid"]), None)
    if proc is not None:
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
    if _read(run_dir / "result.json") is None:
        _write(run_dir / "result.json", {"format": FM.ERROR, "error": reason, "unit": None})
    return True
