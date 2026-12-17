"""The job queue of the studio (DESIGN.md section 3, "Queue"): a copy of `stc.serve.studio.designs.Queue`
with the runner command and the states of a job.

One queue per server for every studio project: waiting jobs in confirm order, at most `limit` running (default 3,
1 to 12, kept until the server restarts). Each runner is its own process (`python -m stc_studio.runner
<job folder>`), stdin closed, output to `logs/runner.log`, in its own process group without a window, so a stop ends
only that job's processes. After a server restart (`adopt`), the waiting jobs of an opened project rejoin in their
order, running jobs whose runner lives keep their slot, the others are marked failed; a job that waits for the architect's
answer (`asking`) stays as it is. The current studio keeps its own queue.

Job states (`status.json`): waiting, working, reviewing, measuring, asking, done, failed, stopped; a job without
`status.json` is a proposal. `asking` (decision AP19): the job's agent stopped with a question for the architect; no process
runs and the job holds no place in the queue; their answer puts it back into the queue (`waiting`), and its runner then
resumes the same agent conversation.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

from . import idle as IDLE

STATES =("waiting", "working", "reviewing", "measuring", "asking", "done", "failed", "stopped")
RUNNING = ("working", "reviewing", "measuring")
ASKING = "asking"
FINAL = ("done", "failed", "stopped")
RESTING = FINAL + (ASKING,)          # a runner may end in these states
DEFAULT_LIMIT = 3
STATUS_FORMAT = "stc-studio-job-status@1"


class QueueError(ValueError):
    pass


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


# H374: inside `reading_once` (one designs read) a file read by `load` or `project.read_json` is read from the disk once
# and its text kept for the rest of the block (every reader parses it afresh, so nobody shares a changed object); the
# block sees each file as at its first read. Outside the block nothing is kept.
_ONCE: ContextVar = ContextVar("studio_read_once", default=None)
_MISSING = object()


@contextmanager
def reading_once():
    tok = _ONCE.set({})
    try:
        yield
    finally:
        _ONCE.reset(tok)


def once_get(p):
    """The text kept for `p` in this block: a str, `_MISSING` (the file was not there), or None (not read yet / no block)."""
    memo = _ONCE.get()
    return None if memo is None else memo.get(str(p))


def once_put(p, text) -> None:
    memo = _ONCE.get()
    if memo is not None:
        memo[str(p)] = text


def load(p: Path):
    kept = once_get(p)
    if kept is _MISSING:
        return None
    if kept is not None:
        return json.loads(kept)
    for k in range(10):
        try:
            text = Path(p).read_text(encoding="utf-8")
            out = json.loads(text)
            once_put(p, text)
            return out
        except (PermissionError, json.JSONDecodeError):
            time.sleep(0.03 * (k + 1))
        except FileNotFoundError:
            once_put(p, _MISSING)
            return None
    return None


def dump(p: Path, obj) -> None:
    """Write JSON atomically (temporary file, then os.replace)."""
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + f".{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes((json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    for k in range(40):
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.05 * (k + 1))
    os.replace(tmp, p)


def read_status(job_dir) -> dict | None:
    return load(Path(job_dir) / "status.json")


def set_status(job_dir, state: str, **kw) -> dict:
    assert state in STATES, state
    p = Path(job_dir) / "status.json"
    st = load(p) if p.is_file() else None
    st = st or {"format": STATUS_FORMAT, "history": []}
    st.update(kw)
    st["state"] = state
    st["updated"] = now()
    if not st["history"] or st["history"][-1]["state"] != state:
        st["history"].append({"state": state, "at": st["updated"]})
    if state in FINAL and not st.get("finished"):
        st["finished"] = st["updated"]
    dump(p, st)
    return st


def proc_alive(pid, create_time) -> bool:
    if not pid:
        return False
    try:
        import psutil
        p = psutil.Process(pid)
        if p.status() == psutil.STATUS_ZOMBIE:
            return False
        return create_time is None or abs(p.create_time() - create_time) <= 0.01
    except Exception:   # noqa: BLE001
        return False


def _kill_own(proc: subprocess.Popen) -> None:
    """End a runner process this server started (and its children)."""
    if proc.poll() is not None:
        return
    try:
        import psutil
        p = psutil.Process(proc.pid)
        procs = p.children(recursive=True) + [p]
        for q in procs:
            try:
                q.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(procs, timeout=10)
    except Exception:   # noqa: BLE001
        proc.kill()


def runner_command(job_dir: Path) -> list[str]:
    """`python -m stc_studio.runner <job folder>` of the server's own code, first on `sys.path` (H110), not
    what the environment's `PYTHONPATH` or the venv's editable install would name."""
    from . import owncode as OC
    return OC.command(sys.executable, "stc_studio.runner", [job_dir], flags=())


class Queue:
    """Waiting jobs in confirm order, at most `limit` running (every project together)."""

    def __init__(self, limit: int = DEFAULT_LIMIT):
        self.lock = threading.RLock()
        self.limit = limit
        self.waiting: list[str] = []                 # job folders, in order
        self.running: dict[str, dict] = {}           # job folder -> {"proc", "fh", "started"}
        self.adopted: dict[str, dict] = {}           # job folder -> {"pid", "create_time"} (started by an earlier server)
        self.seq = 0
        self._thread = None
        self._closed = False

    # the scheduler
    def _ensure_thread(self) -> None:
        with self.lock:
            if self._closed:
                return
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._loop, daemon=True, name="studio-job-queue")
                self._thread.start()

    def _loop(self) -> None:
        while not self._closed:
            try:
                self.tick()
            except Exception:   # noqa: BLE001  (a broken job folder must not stop the queue)
                pass
            time.sleep(0.4)

    def close(self) -> None:
        """Stop the scheduler thread (the tests' simulated server end); the runners go on."""
        self._closed = True

    def n_running(self) -> int:
        return len(self.running) + len(self.adopted)

    def tick(self) -> None:
        with self.lock:
            if self._closed:
                return
            for key, r in list(self.running.items()):
                if r["proc"].poll() is None:
                    continue
                try:
                    r["fh"].close()
                except Exception:   # noqa: BLE001
                    pass
                self.running.pop(key, None)
                st = read_status(key) or {}
                if st.get("state") == "waiting":       # answered while its runner was ending: back into the queue
                    if key not in self.waiting:
                        self.waiting.append(key)
                elif st.get("state") not in RESTING:
                    set_status(key, "failed", child=None, error=f"the runner ended (exit {r['proc'].returncode}) without a final state; "
                                                                 f"see logs/runner.log")
            for key, a in list(self.adopted.items()):
                st = read_status(key) or {}
                if st.get("state") in RESTING + ("waiting",) or not proc_alive(a["pid"], a.get("create_time")):
                    self.adopted.pop(key, None)
                    if st.get("state") == "waiting":
                        if key not in self.waiting:
                            self.waiting.append(key)
                    elif st.get("state") not in RESTING:
                        set_status(key, "failed", child=None, error="the runner ended while the studio was not watching it")
            while self.waiting and self.n_running() < self.limit and not IDLE.held():    # a hold: the supervisor restarts the studio
                key = self.waiting.pop(0)
                st = read_status(key) or {}
                if st.get("state") != "waiting":
                    continue
                self._start(key)

    def _start(self, key: str) -> None:
        out = Path(key)
        (out / "logs").mkdir(parents=True, exist_ok=True)
        fh = open(out / "logs" / "runner.log", "a", encoding="utf-8", errors="replace")
        flags, kw = 0, {}
        if os.name == "nt":
            flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
        else:
            kw["start_new_session"] = True
        from . import owncode as OC
        env = OC.python_first(OC.first_on_path(dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")))   # H110; `python` of the job's agent is the server's
        proc = subprocess.Popen(runner_command(out), cwd=str(out), stdin=subprocess.DEVNULL, stdout=fh, stderr=subprocess.STDOUT,
                                creationflags=flags, env=env, **kw)
        self.running[key] = {"proc": proc, "fh": fh, "started": now()}

    # the routes' side
    def submit(self, out: Path) -> None:
        with self.lock:
            key = str(Path(out))
            if key not in self.waiting and key not in self.running and key not in self.adopted:
                self.waiting.append(key)
        self._ensure_thread()
        self.tick()

    def set_limit(self, n) -> int:
        if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= 12:
            raise QueueError("the number of agents at once must be a whole number between 1 and 12")
        with self.lock:
            self.limit = n
        self._ensure_thread()
        self.tick()
        return self.limit

    def position(self, out: Path) -> int | None:
        with self.lock:
            key = str(Path(out))
            return self.waiting.index(key) + 1 if key in self.waiting else None

    def is_known(self, out: Path) -> bool:
        key = str(Path(out))
        with self.lock:
            return key in self.waiting or key in self.running or key in self.adopted

    def adopt(self, project: Path) -> None:
        """Jobs of `project` this server does not know yet (after a restart): waiting jobs join the queue in their
        confirm order; running jobs whose runner is alive hold a slot until they end; others are marked failed; a job
        waiting for the architect's answer (`asking`) stays as it is."""
        d = Path(project) / "jobs"
        if not d.is_dir():
            return
        found = []
        with self.lock:
            known = set(self.waiting) | set(self.running) | set(self.adopted)
            for jd in d.iterdir():
                key = str(jd)
                if key in known or not jd.is_dir() or not (jd / "status.json").is_file():
                    continue
                st = read_status(jd) or {}
                if st.get("state") == "waiting":
                    job = load(jd / "job.json") or {}
                    found.append((((job.get("confirmed") or {}).get("at") or ""), int(job.get("seq") or 0), key))
                elif st.get("state") in RUNNING:
                    rn = st.get("runner") or {}
                    if proc_alive(rn.get("pid"), rn.get("create_time")):
                        self.adopted[key] = {"pid": rn["pid"], "create_time": rn.get("create_time")}
                    else:
                        set_status(jd, "failed", child=None, error="the runner ended while the studio was not watching it")
            for _, _, key in sorted(found):
                self.waiting.append(key)
        if found:
            self._ensure_thread()
            self.tick()

    def stop(self, out: Path) -> dict:
        """Stop one job: a waiting one leaves the queue; a running one gets the runner's stop (`run.stop`: stop.request,
        then the recorded agent tree, then the runner, each only when pid and start time match)."""
        from stc.floorplan import run as RN
        key = str(Path(out))
        with self.lock:
            was_waiting = key in self.waiting
            if was_waiting:
                self.waiting.remove(key)
            own = self.running.get(key)
        st = read_status(out) or {}
        if st.get("state") in FINAL:
            return {"state": st["state"], "killed": []}
        if st.get("state") == ASKING and own is None:
            st = set_status(out, "stopped", child=None, error="stopped while it waited for your answer")
            return {"state": st["state"], "killed": []}
        if was_waiting or st.get("state") == "waiting":
            why = "stopped while it waited to go on after your answer" if st.get("started") else "stopped before it started"
            st = set_status(out, "stopped", child=None, error=why)
            return {"state": st["state"], "killed": []}
        st = RN.stop(out)
        if own is not None:
            try:
                own["proc"].wait(timeout=8)
            except subprocess.TimeoutExpired:
                _kill_own(own["proc"])
        self.tick()
        return {"state": (read_status(out) or {}).get("state"), "killed": st.get("killed") or []}
