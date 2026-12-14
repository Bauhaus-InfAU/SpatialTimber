"""The fills' measuring pool (H250 follow-up): a job runs under the furniture set the fill has, never one a process kept
from an earlier job; the server keeps one pool for its fills (collecting and placing), started and warmed at its start,
a dead process replaced, ended with the server; tests start none."""
from __future__ import annotations

from stc import config  # rebuild R1

import sys
from pathlib import Path

import psutil
import pytest

from stc.evals.measures import furnsets as FS
from stc_studio import candidates as C

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import pool_probe as PP   # noqa: E402

A_SET, B_SET = FS.PINNED, "furnisher-8130eaf"


def gone(pid: int) -> bool:
    try:
        return psutil.Process(pid).status() == psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return True


@pytest.fixture(autouse=True)
def no_kept_pool():
    yield
    C.keep_pool(False)


def test_a_reused_pool_runs_each_job_under_the_fills_furniture_set():
    with C.Pool(2) as pool:
        with FS.use(A_SET):
            first = list(pool.imap(PP.state, [None] * 4))
        with FS.use(B_SET):
            second = list(pool.imap(PP.state, [None] * 4))
    assert {(s, w) for _p, s, w in first} == {(A_SET, A_SET)}
    assert {(s, w) for _p, s, w in second} == {(B_SET, B_SET)}           # the processes started under A_SET
    assert {p for p, _s, _w in first} & {p for p, _s, _w in second}       # and they are the same processes


def test_inline_jobs_follow_the_set_too():
    with FS.use(A_SET):
        assert [w for _p, _s, w in C.Pool(1).imap(PP.state, [None])] == [A_SET]
    with FS.use(B_SET):
        assert [w for _p, _s, w in C.Pool(1).imap(PP.state, [None])] == [B_SET]


def test_the_kept_pool_serves_every_fill_and_replaces_a_dead_process(monkeypatch):
    assert C.fill_pool().__class__ is C.Pool                             # off (a test, `make_server`): a pool per fill
    C.keep_pool(True, procs=2)
    with C.fill_pool() as pool:
        got = list(pool.imap(PP.pid, list(range(6))))
    kept = set(C._KEPT["executor"]._processes)                           # the kept pool's own processes (at most 2)
    with C.fill_pool() as pool:                                          # a second fill: the same processes
        again = list(pool.imap(PP.pid, list(range(6))))
    # the same pool, no process added or replaced between the fills. Which of its processes answer a fill is the
    # scheduler's choice (C33: under load one process took all six jobs of the first fill and both took the second),
    # so the fills' answers are compared with the pool's processes, not with each other.
    assert set(C._KEPT["executor"]._processes) == kept and len(kept) <= 2
    assert set(got) <= kept and set(again) <= kept
    victim = psutil.Process(got[0])
    victim.kill()
    victim.wait(10)
    with C.fill_pool() as pool:
        after = list(pool.imap(PP.pid, list(range(6))))
    assert len(after) == 6 and got[0] not in after
    kids = set(after)
    C.keep_pool(False)                                                   # the server's end
    assert all(gone(p) for p in kids)


def test_ending_the_pool_returns_only_when_its_processes_are_gone():
    """H336 (C20): on Windows a pool process's `kill()` sets its exit code at once and a `join` after it does not wait,
    while the process ends only later; under load it still ran when `keep_pool(False)` had returned. Here a process
    that ends by itself after 2 s stands in for one whose ending takes long: `kill()` does nothing and `join()` returns
    at once, as on Windows; the end of the pool waits for the process itself."""
    import multiprocessing as mp
    import time
    real = mp.get_context("spawn").Process(target=time.sleep, args=(2.0,))
    real.start()

    class AsOnWindows:
        sentinel = real.sentinel

        def kill(self):
            pass

        def join(self, timeout=None):
            pass

    class Executor:
        _processes = {real.pid: AsOnWindows()}

        def shutdown(self, wait=True, cancel_futures=False):
            pass

    try:
        C._end_executor(Executor())
        assert not real.is_alive() and gone(real.pid)
    finally:
        real.kill()
        real.join(10)


def test_loading_the_routes_starts_no_pool():
    from stc import config
    from stc_studio import app as A
    A.load_routes(config.resolve_home().path)
    assert C._KEPT["on"] is False and C._KEPT["executor"] is None


def test_jobs_of_a_process_that_died_while_measuring_are_sent_again():
    C.keep_pool(True, procs=2)
    with C.fill_pool() as pool:
        it = pool.imap(PP.slow, list(range(8)))
        first = next(it)
        killed = None
        for q in psutil.Process().children(recursive=True):      # a pool process dies while jobs are in work
            if q.pid != first and "python" in q.name().lower() and q.pid in {p.pid for p in C._KEPT["executor"]._processes.values()}:
                q.kill()
                killed = q.pid
                break
        rest = list(it)
    assert killed is not None and len(rest) == 7 and set(rest) - {first, killed}     # new processes took the rest


def test_the_pool_ends_when_its_server_is_killed(tmp_path):
    import os
    import subprocess
    import time
    env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(Path(C.__file__).parents[3]), os.environ.get("PYTHONPATH", "")]))
    with open(tmp_path / "out.txt", "w") as out:                       # a file, not a pipe the pool would hold open
        subprocess.run([sys.executable, str(Path(PP.__file__))], stdout=out, stderr=subprocess.STDOUT, timeout=240, env=env)
    text = (tmp_path / "out.txt").read_text()
    pids = [int(x) for x in text.split()[:2] if x.isdigit()]
    assert len(pids) == 2, text[-800:]
    t = time.time()
    while time.time() - t < 15 and not all(gone(p) for p in pids):
        time.sleep(0.2)
    left = [p for p in pids if not gone(p)]
    for p in left:
        psutil.Process(p).kill()                                       # the test cleans up what it started
    assert left == []
