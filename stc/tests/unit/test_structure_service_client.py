"""The client and the structure service (H22, `apps/structure/INTERFACE.md`): with the engine `stbridge` the client posts
every run to the service, never starts a worker of its own, and reads the run folder the service writes; the stand-in
stays local. Against a fake service (`structure_service_fake.py`) whose runs the stand-in worker makes, so a run through
the service answers byte for byte as the local stand-in path."""
from __future__ import annotations

import json
import sys
import threading
import time
from pathlib import Path

import pytest

from stc.structure import client as C
from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402
import structure_service_fake as FS  # noqa: E402


@pytest.fixture
def svc(monkeypatch):
    for k in (C.ENV_PYTHON, "STC_STRUCTURE_STANDIN_DELAY", "STC_STRUCTURE_STANDIN_FAIL_AT"):
        monkeypatch.delenv(k, raising=False)
    fake = FS.FakeService()
    monkeypatch.setenv(C.ENV_SERVICE, fake.url)
    monkeypatch.setenv(C.ENV_ENGINE, "stbridge")
    monkeypatch.setattr(C, "_VIEWS", {})
    yield fake
    fake.close()
    C.keep_warm(False)


@pytest.fixture
def nobody(monkeypatch):
    """No service at all: the address of a free port nothing listens on."""
    url = f"http://127.0.0.1:{FS.free_port()}"
    monkeypatch.setenv(C.ENV_SERVICE, url)
    monkeypatch.setenv(C.ENV_ENGINE, "stbridge")
    return url


def wait(run_dir, until=("done", "failed"), timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        st = C.state(run_dir)
        if st["state"] in until:
            return st
        time.sleep(0.05)
    raise AssertionError(f"no state {until} after {timeout} s: {C.state(run_dir)}")


def posts(fake, path):
    return [c for c in fake.calls if c[0] == "POST" and c[1] == path]


def own_workers(fake=None) -> set:
    """The worker processes the client started (every one goes into `_PROCS`, the warm one too); the fake service's
    stand-in workers are children of this test process as well, so the process list cannot tell."""
    return set(C._PROCS) | ({C._WARM["proc"].pid} if C._WARM["proc"] is not None else set())


def test_available_asks_the_service(svc, monkeypatch):
    assert C.available() == (True, "stbridge")
    assert ("GET", "/api/health", None) in svc.calls
    svc.model = "loading"
    assert C.available() == (True, "stbridge")                   # its jobs wait for the model
    svc.model = "failed"
    ok, why = C.available()
    assert not ok and why == "the structure model could not be loaded: weights unreadable"
    svc.model, svc.app = "ready", "layout"
    ok, why = C.available()
    assert not ok and "not the structure service" in why
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    assert C.available() == (True, "standin")


def test_available_without_the_service(nobody):
    ok, why = C.available()
    assert not ok and why == f"the structure service is not running (nothing answers at {nobody}): start it from the launcher"


def test_a_run_through_the_service_answers_as_the_local_stand_in(svc, tmp_path, monkeypatch):
    req = SF.request(["fill", "reloop", "thin"])
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    local = C.start(req, tmp_path / "local")
    assert "pid" in local and wait(tmp_path / "local")["state"] == "done"
    assert posts(svc, "/api/structure/runs") == []                 # the stand-in stays local
    monkeypatch.setenv(C.ENV_ENGINE, "stbridge")
    before = own_workers(svc)
    run = C.start(req, tmp_path / "svc")
    assert own_workers(svc) <= before                               # no worker of the client's own
    assert set(run) == {"service", "run", "engine", "started_at", "budget_s"}, run
    assert run["service"] == svc.url and run["run"].startswith("r-") and run["engine"] == "stbridge"
    assert run["budget_s"] == local["budget_s"] == C._budget(req)
    assert json.loads((tmp_path / "svc" / "run.json").read_text(encoding="utf-8")) == run
    (_m, _p, body), = posts(svc, "/api/structure/runs")
    assert body["folder"] == str((tmp_path / "svc").resolve()) and body["engine"] == "stbridge"
    assert body["client"] == "studio" and body["request"] == req
    st = wait(tmp_path / "svc")
    assert st["state"] == "done" and st["error"] is None and st["stage"] == "thin" and st["done"] == st["total"], st
    for name in ("result.json", "result.partial.json"):
        assert (tmp_path / "svc" / name).read_bytes() == (tmp_path / "local" / name).read_bytes(), name
    assert C._read(tmp_path / "svc" / "request.json") == C._read(tmp_path / "local" / "request.json") == req
    doc = C.result(tmp_path / "svc")
    assert doc is not None and FM.result_problems(doc) == []
    assert C.partial(tmp_path / "svc")["stages_done"] == ["fill", "reloop"]
    untimed = lambda lines: [{k: v for k, v in x.items() if k != "spent_s"} for x in lines]   # noqa: E731
    assert untimed(C.live(tmp_path / "svc")) == untimed(C.live(tmp_path / "local")) and C.live(tmp_path / "svc")
    assert C.cancel(tmp_path / "svc") is False                     # ended: nothing to stop


def test_a_queued_run_is_running_and_asks_the_service_seldom(svc, tmp_path):
    svc.hold = threading.Event()
    C.start(SF.request(["fill"]), tmp_path / "R1")
    for _ in range(20):
        st = C.state(tmp_path / "R1")
        assert st["state"] == "running" and st["error"] is None, st
        time.sleep(0.01)
    asked = [c for c in svc.calls if c[0] == "GET" and c[1].startswith("/api/structure/runs/")]
    assert 1 <= len(asked) <= 2, asked                              # at most every VIEW_FRESH_S
    with pytest.raises(C.StructureError, match="still running"):
        C.start(SF.request(["fill"]), tmp_path / "R1")
    svc.hold.set()
    assert wait(tmp_path / "R1")["state"] == "done"


def test_a_failed_run_says_why(svc, tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_FAIL_AT", "thin")
    C.start(SF.request(["fill", "thin"]), tmp_path / "R1")
    st = wait(tmp_path / "R1")
    assert st["state"] == "failed" and "told to fail at stage thin" in st["error"], st
    assert C.result(tmp_path / "R1") is None and C.partial(tmp_path / "R1")["stages_done"] == ["fill"]


def test_cancel_goes_to_the_service(svc, tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    run = C.start(SF.request(["fill", "thin"]), tmp_path / "R1")
    wait(tmp_path / "R1", until=("running",))
    while svc.runs[run["run"]].proc is None:
        time.sleep(0.02)
    assert C.cancel(tmp_path / "R1") is True
    assert posts(svc, f"/api/structure/runs/{run['run']}/cancel")
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"] == "the structure run was cancelled", st
    assert C.cancel(tmp_path / "R1") is False


def test_cancel_of_a_queued_run(svc, tmp_path):
    svc.hold = threading.Event()
    C.start(SF.request(["fill"]), tmp_path / "R1")
    assert C.cancel(tmp_path / "R1", reason="stopped by the test") is True
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"] == "stopped by the test", st


def test_over_budget_is_stopped_through_the_service(svc, tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    monkeypatch.setattr(C, "GRACE_S", 0)
    req = SF.request(["fill"])
    req["budget_s"] = {"fill": 1}
    run = C.start(req, tmp_path / "R1")
    time.sleep(2.2)
    st = wait(tmp_path / "R1")
    assert st["state"] == "failed" and "time budget of 1 s" in st["error"], st
    assert posts(svc, f"/api/structure/runs/{run['run']}/cancel")


def test_outlines_through_the_service(svc, tmp_path, monkeypatch):
    a = SF.request(["thin"])
    b = json.loads(json.dumps(a))
    for u in b["units"]:
        u["fixed"], u["candidates"] = None, []
    runs = [("a", a), ("b", b)]
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    C.start_outlines(runs, tmp_path / "local")
    assert wait(tmp_path / "local")["state"] == "done"
    want = C.outlines_result(tmp_path / "local")
    monkeypatch.setenv(C.ENV_ENGINE, "stbridge")
    run = C.start_outlines(runs, tmp_path / "svc")
    assert run["run"] is None and run["kind"] == "outlines" and run["budget_s"] == 70.0
    assert wait(tmp_path / "svc")["state"] == "done"
    got = C.outlines_result(tmp_path / "svc")
    (_m, _p, body), = posts(svc, "/api/structure/outlines")
    assert body["engine"] == "stbridge" and body["client"] == "studio"
    assert body["runs"] == [{"key": "a", "request": a}, {"key": "b", "request": b}]
    assert set(got) == {"a", "b"}
    for k in got:
        assert got[k]["state"] == "done" and got[k]["outline"] == want[k]["outline"], (k, got[k], want[k])


def test_nothing_answers(nobody, tmp_path):
    want = f"the structure service is not running (nothing answers at {nobody}): start it from the launcher"
    run = C.start(SF.request(["fill"]), tmp_path / "R1")
    assert run["run"] is None
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"] == want, st
    assert C.result(tmp_path / "R1") is None and C.cancel(tmp_path / "R1") is False
    C.start_outlines([("a", SF.request(["thin"]))], tmp_path / "O1")
    st = wait(tmp_path / "O1")
    assert st["state"] == "failed" and st["error"] == want, st
    assert C.outlines_result(tmp_path / "O1") is None


def test_the_service_goes_away_during_a_run(svc, tmp_path):
    svc.hold = threading.Event()
    C.start(SF.request(["fill"]), tmp_path / "R1")
    assert C.state(tmp_path / "R1")["state"] == "running"
    svc.close()
    C._VIEWS.clear()
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"].startswith("the structure service is not running"), st
    svc.hold.set()


def test_a_restarted_service_no_longer_knows_the_run(svc, tmp_path):
    svc.hold = threading.Event()
    C.start(SF.request(["fill"]), tmp_path / "R1")
    svc.forget = True
    C._VIEWS.clear()
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and "no longer knows this run" in st["error"], st
    svc.hold.set()


def test_a_failed_model_or_a_refusal_fails_the_run_in_words(svc, tmp_path):
    svc.runs_status = 503
    C.start(SF.request(["fill"]), tmp_path / "R1")
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"] == "the structure model could not be loaded: weights unreadable", st
    svc.runs_status = 500
    C.start(SF.request(["fill"]), tmp_path / "R2")
    st = C.state(tmp_path / "R2")
    assert st["state"] == "failed" and st["error"] == "the structure service refused the run: something broke in the service"


def test_a_request_with_problems_is_never_posted(svc, tmp_path):
    req = SF.request(["fill"])
    req["stages"] = ["thin", "fill"]
    with pytest.raises(C.StructureError) as e:
        C.start(req, tmp_path / "R1")
    assert e.value.problems and posts(svc, "/api/structure/runs") == []
    with pytest.raises(C.StructureError, match="unknown structure engine"):
        C.start(SF.request(["fill"]), tmp_path / "R1", engine="torch")


def test_nothing_is_kept_warm_for_the_engine(svc):
    before = own_workers(svc)
    C.keep_warm(True)
    assert C.warm_up() is False and C.warm_worker() is None
    assert own_workers(svc) <= before
