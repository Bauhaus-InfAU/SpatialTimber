"""The warm structure worker (H250): one worker per server process that stays, so the surrogate is read once; its runs
answer byte for byte as a worker of their own does (stand-in engine here; the real engine was compared on the trial
project, scratch/H250)."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import psutil
import pytest

from stc.structure import client as C

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402


@pytest.fixture(autouse=True)
def standin(monkeypatch):
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    for k in (C.ENV_PYTHON, "STC_STRUCTURE_STANDIN_DELAY", "STC_STRUCTURE_STANDIN_FAIL_AT"):
        monkeypatch.delenv(k, raising=False)
    yield
    C.keep_warm(False)
    from stc_studio import candidates as CA
    CA.keep_pool(False)             # `A.warm_up` keeps the fills' pool too: left on, a later fill test measures in processes


def limit_of(run_dir) -> float:
    """How long the client itself lets the run go before it stops it and reports it failed (`client.state`: the run's
    `budget_s` in run.json plus `GRACE_S`, 480 s for these requests), and 10 s for that report; 60 s while run.json is
    missing."""
    run = C._read(Path(run_dir) / "run.json")
    budget = float(run.get("budget_s") or 0) if isinstance(run, dict) else 0.0
    return budget + C.GRACE_S + 10 if budget else 60.0


def wait(run_dir, until=("done", "failed"), timeout=None):
    """The run's state once it is one of `until`; a state that ends the run (done, failed) and is not one of them fails at
    once. H362 (C23): no bound of the test's own: the client's (`limit_of`). These tests check that runs share a worker
    and answer as a cold one, not how fast a loaded machine runs them: the cold run takes 2 to 8 s (40 checks, C1 to C22)
    but took 65 s in C23, its worker stalled for 54 s between the second pass and the thinning (two file writes and a
    sort, milliseconds alone) while the tests of the other lanes ran at their usual speed."""
    t = time.time()
    while True:
        st = C.state(run_dir)
        if st["state"] in until:
            return st
        if st["state"] in ("done", "failed"):
            raise AssertionError(f"the run ended {st['state']}, not {until}: {st}")
        bound = timeout if timeout is not None else limit_of(run_dir)
        if time.time() - t >= bound:
            raise AssertionError(f"no state {until} after {bound:.0f} s: {C.state(run_dir)}")
        time.sleep(0.1)


def test_runs_share_one_worker_and_answer_as_a_cold_one(tmp_path):
    req = SF.request(["fill", "reloop", "thin"])
    cold = C.start(req, tmp_path / "cold")
    assert wait(tmp_path / "cold")["state"] == "done"
    C.keep_warm(True)
    a = C.start(req, tmp_path / "W1")
    assert a.get("warm") is True and a["pid"] != cold["pid"]
    assert wait(tmp_path / "W1")["state"] == "done"
    b = C.start(req, tmp_path / "W2")
    assert b["pid"] == a["pid"]                          # the same worker took the second run
    assert wait(tmp_path / "W2")["state"] == "done"
    want = (tmp_path / "cold" / "result.json").read_bytes()
    assert (tmp_path / "W1" / "result.json").read_bytes() == want
    assert (tmp_path / "W2" / "result.json").read_bytes() == want
    assert (tmp_path / "W2" / "result.partial.json").read_bytes() == (tmp_path / "cold" / "result.partial.json").read_bytes()
    assert (tmp_path / "W2" / "worker.log").is_file()
    assert psutil.Process(a["pid"]).is_running()        # it stays after its runs
    C.keep_warm(False)
    assert not psutil.pid_exists(a["pid"]) or psutil.Process(a["pid"]).status() == psutil.STATUS_ZOMBIE


def test_the_environment_of_each_run_holds_for_that_run_only(tmp_path, monkeypatch):
    C.keep_warm(True)
    a = C.start(SF.request(["fill"]), tmp_path / "W1")
    assert wait(tmp_path / "W1")["state"] == "done"
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_FAIL_AT", "thin")
    b = C.start(SF.request(["fill", "thin"]), tmp_path / "W2")
    st = wait(tmp_path / "W2")
    assert b["pid"] == a["pid"] and st["state"] == "failed" and "told to fail at stage thin" in st["error"], st
    monkeypatch.delenv("STC_STRUCTURE_STANDIN_FAIL_AT")
    c = C.start(SF.request(["fill", "thin"]), tmp_path / "W3")
    assert c["pid"] == a["pid"] and wait(tmp_path / "W3")["state"] == "done"


def test_a_dead_worker_is_replaced_and_a_busy_one_is_not_waited_for(tmp_path, monkeypatch):
    C.keep_warm(True)
    a = C.start(SF.request(["fill"]), tmp_path / "W1")
    assert wait(tmp_path / "W1")["state"] == "done"
    for q in [*psutil.Process(a["pid"]).children(recursive=True), psutil.Process(a["pid"])]:
        q.kill()
    psutil.wait_procs([psutil.Process(a["pid"])] if psutil.pid_exists(a["pid"]) else [], timeout=10)
    b = C.start(SF.request(["fill"]), tmp_path / "W2")
    assert b.get("warm") is True and b["pid"] != a["pid"]
    assert wait(tmp_path / "W2")["state"] == "done"
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "0.05")
    c = C.start(SF.request(["fill"]), tmp_path / "W3")                     # the warm worker works on this one
    d = C.start(SF.request(["fill"]), tmp_path / "W4")                     # so this one gets a worker of its own
    assert c["pid"] == b["pid"] and d["pid"] != b["pid"] and not d.get("warm")
    assert wait(tmp_path / "W3")["state"] == "done" and wait(tmp_path / "W4")["state"] == "done"
    e = C.start(SF.request(["fill"]), tmp_path / "W5")                     # free again
    assert e["pid"] == b["pid"] and wait(tmp_path / "W5")["state"] == "done"


def test_cancel_ends_the_warm_worker_and_the_next_run_starts_one(tmp_path, monkeypatch):
    C.keep_warm(True)
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    a = C.start(SF.request(["fill", "thin"]), tmp_path / "W1")
    wait(tmp_path / "W1", until=("running",))
    assert C.cancel(tmp_path / "W1") is True
    st = C.state(tmp_path / "W1")
    assert st["state"] == "failed" and "cancelled" in st["error"]
    monkeypatch.delenv("STC_STRUCTURE_STANDIN_DELAY")
    b = C.start(SF.request(["fill"]), tmp_path / "W2")
    assert b["pid"] != a["pid"] and wait(tmp_path / "W2")["state"] == "done"


def test_a_serving_studio_keeps_a_worker_warm_and_the_tests_server_does_not(monkeypatch):
    from stc_studio import app as A
    import stc_studio  # noqa: F401  (the app module the start-up passes the warm-up to)
    assert C._WARM["on"] is False                   # `make_server` (the tests) never turns it on
    A.warm_up(None)
    assert C._WARM["on"] is True
    assert C._WARM["proc"] is None                  # the stand-in reads no model: nothing started before the first run
