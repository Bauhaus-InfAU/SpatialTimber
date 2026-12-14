"""Start, state, result and cancel of a structure worker run, with the stand-in engine (plan Task 3)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import psutil
import pytest

from stc.structure import client as C
from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402


@pytest.fixture(autouse=True)
def standin(monkeypatch):
    monkeypatch.setenv(C.ENV_ENGINE, "standin")
    for k in (C.ENV_PYTHON, "STC_STRUCTURE_STANDIN_DELAY", "STC_STRUCTURE_STANDIN_FAIL_AT"):
        monkeypatch.delenv(k, raising=False)


def wait(run_dir, until=("done", "failed"), timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        st = C.state(run_dir)
        if st["state"] in until:
            return st
        time.sleep(0.2)
    raise AssertionError(f"no state {until} after {timeout} s: {C.state(run_dir)}")


def gone(pid: int) -> bool:
    try:
        return psutil.Process(pid).status() == psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return True


def ends(run: dict, timeout: float = 60) -> bool:
    """The worker of `run` (pid and start time of `run.json`) is gone within `timeout` s. H336: a worker that wrote its
    error result is still ending (its interpreter, then the venv's launcher), so the test waits for it instead of looking
    once (C19, on a laptop leaving standby). A pid taken by another process meanwhile counts as gone."""
    t = time.monotonic()
    while time.monotonic() - t < timeout:
        try:
            p = psutil.Process(run["pid"])
            if run.get("create_time") is not None and abs(p.create_time() - run["create_time"]) > 0.01:
                return True
            if p.status() == psutil.STATUS_ZOMBIE:
                return True
        except psutil.NoSuchProcess:
            return True
        time.sleep(0.1)
    return False


def test_start_reaches_done_with_a_valid_result(tmp_path):
    run = C.start(SF.request(["fill", "reloop", "thin"]), tmp_path / "R1")
    assert set(run) >= {"pid", "started_at", "engine", "python"} and run["engine"] == "standin"
    assert json.loads((tmp_path / "R1" / "run.json").read_text(encoding="utf-8"))["pid"] == run["pid"]
    st = wait(tmp_path / "R1")
    assert st["state"] == "done", st
    assert st["stage"] == "thin" and st["done"] == st["total"] and st["error"] is None
    doc = C.result(tmp_path / "R1")
    assert doc is not None and FM.result_problems(doc) == []
    part = C.partial(tmp_path / "R1")
    assert part is not None and part["stages_done"] == ["fill", "reloop"] and FM.result_problems(part) == []
    assert C.cancel(tmp_path / "R1") is False


def test_request_with_a_problem_raises_before_any_process(tmp_path):
    req = SF.request(["fill"])
    req["stages"] = ["thin", "fill"]
    before = {p.pid for p in psutil.Process().children(recursive=True)}
    with pytest.raises(C.StructureError) as e:
        C.start(req, tmp_path / "R1")
    assert e.value.problems and "stages" in str(e.value)
    assert not (tmp_path / "R1" / "run.json").exists()
    assert {p.pid for p in psutil.Process().children(recursive=True)} <= before


def _nothing_listens() -> str:
    import socket

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return f"http://127.0.0.1:{s.getsockname()[1]}"


def test_no_python_with_torch(tmp_path, monkeypatch):
    """H22: the real engine runs in the structure service, so no Python with torch is needed here and none is started;
    without the service the run fails with a sentence naming it (before H22: a StructureError asking for the Python)."""
    monkeypatch.setattr(C, "python", lambda: None)
    url = _nothing_listens()
    monkeypatch.setenv(C.ENV_SERVICE, url)
    before = {p.pid for p in psutil.Process().children(recursive=True)}
    run = C.start(SF.request(["fill"]), tmp_path / "R1", engine="stbridge")
    assert run["engine"] == "stbridge" and run["run"] is None and "pid" not in run
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"] == f"the structure service is not running (nothing answers at {url}): start it from the launcher"
    assert {p.pid for p in psutil.Process().children(recursive=True)} <= before


def test_no_weights(tmp_path, monkeypatch):
    """H22: the weights are the structure service's; a missing local file does not stop a run, a missing service does."""
    monkeypatch.setenv(C.ENV_PYTHON, sys.executable)
    monkeypatch.setenv("STC_SURROGATE_WEIGHTS", str(tmp_path / "missing.pth"))
    monkeypatch.setenv(C.ENV_SERVICE, _nothing_listens())
    C.start(SF.request(["fill"]), tmp_path / "R1", engine="stbridge")
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and st["error"].startswith("the structure service is not running"), st


def test_killed_worker_is_failed_with_a_sentence(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    run = C.start(SF.request(["fill", "thin"]), tmp_path / "R1")
    st = wait(tmp_path / "R1", until=("running",), timeout=60)
    assert st["state"] == "running"
    psutil.Process(run["pid"]).kill()
    st = wait(tmp_path / "R1")
    assert st["state"] == "failed" and "ended without a result" in st["error"], st
    assert C.result(tmp_path / "R1") is None
    assert gone(run["pid"])


def test_crash_keeps_the_finished_stages(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_FAIL_AT", "thin")
    run = C.start(SF.request(["fill", "thin"]), tmp_path / "R1")
    st = wait(tmp_path / "R1")
    assert st["state"] == "failed" and "told to fail at stage thin" in st["error"], st
    assert C.result(tmp_path / "R1") is None
    part = C.partial(tmp_path / "R1")
    assert part is not None and part["stages_done"] == ["fill"]
    assert ends(run)


def test_cancel_ends_only_its_worker(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    run = C.start(SF.request(["fill", "thin"]), tmp_path / "R1")
    wait(tmp_path / "R1", until=("running",), timeout=60)
    time.sleep(0.5)
    kids = [k.pid for k in psutil.Process(run["pid"]).children(recursive=True)]
    assert C.cancel(tmp_path / "R1") is True
    assert gone(run["pid"]) and all(gone(k) for k in kids)
    st = C.state(tmp_path / "R1")
    assert st["state"] == "failed" and "cancelled" in st["error"]
    assert C.cancel(tmp_path / "R1") is False


def test_cancel_refuses_a_foreign_pid(tmp_path):
    (tmp_path / "R1").mkdir()
    me = psutil.Process()
    (tmp_path / "R1" / "run.json").write_text(json.dumps({"pid": me.pid, "started_at": "2026-11-24T10:00:00",
                                                          "engine": "standin", "python": sys.executable,
                                                          "create_time": me.create_time()}), encoding="utf-8")
    assert C.cancel(tmp_path / "R1") is False          # this test process is not a worker
    assert me.is_running()


def test_over_budget_is_stopped(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "2")
    monkeypatch.setattr(C, "GRACE_S", 0)
    req = SF.request(["fill"])
    req["budget_s"] = {"fill": 1}
    run = C.start(req, tmp_path / "R1")
    time.sleep(2.5)
    st = wait(tmp_path / "R1")
    assert st["state"] == "failed" and "time budget" in st["error"], st
    assert gone(run["pid"])


def test_relative_run_folder(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    C.start(SF.request(["fill"]), Path("runs") / "R1")
    assert wait(Path("runs") / "R1")["state"] == "done"
    assert C.result(tmp_path / "runs" / "R1") is not None


def test_state_of_an_empty_folder(tmp_path):
    assert C.state(tmp_path)["state"] == "none"
    assert C.result(tmp_path) is None and C.partial(tmp_path) is None
    assert C.cancel(tmp_path) is False


def test_python_order(tmp_path, monkeypatch):
    monkeypatch.setattr(C, "_library_roots", lambda: [tmp_path])
    monkeypatch.setattr(C.importlib.util, "find_spec", lambda name: None)
    assert C.python() is None                                   # no variable, no folder, no torch here
    exe = tmp_path / ".venv-structure" / "Scripts" / "python.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    assert C.python() == str(exe)
    monkeypatch.setenv(C.ENV_PYTHON, "X:/other/python.exe")
    assert C.python() == "X:/other/python.exe"
    monkeypatch.delenv(C.ENV_PYTHON)
    exe.unlink()
    posix = tmp_path / ".venv-structure" / "bin" / "python"
    posix.parent.mkdir(parents=True)
    posix.write_bytes(b"")
    assert C.python() == str(posix)
    posix.unlink()
    monkeypatch.setattr(C.importlib.util, "find_spec", lambda name: object())
    assert C.python() == sys.executable


def _worktree_copy(tmp_path) -> tuple[Path, Path]:
    """A main checkout and a worktree copy of it, as the studio supervisor makes them (`<home>/live/<tree>`)."""
    main = tmp_path / "main"
    (main / ".git" / "worktrees" / "abc").mkdir(parents=True)
    (main / "pyproject.toml").write_text('[project]\nname = "stc"\n', encoding="utf-8")
    copy = tmp_path / "home" / "live" / "abc"
    copy.mkdir(parents=True)
    (copy / "pyproject.toml").write_text('[project]\nname = "stc"\n', encoding="utf-8")
    (copy / ".git").write_text(f"gitdir: {main / '.git' / 'worktrees' / 'abc'}\n", encoding="utf-8")
    return main, copy


def test_a_worktree_copy_finds_the_engine_in_its_main_checkout(tmp_path, monkeypatch):
    """Finding of 2026-12-10 (the served machine): the served copy holds neither `.venv-structure` nor `models/`; both are
    found in the main checkout, the copy's own folder first, the variables before both."""
    from stc import config
    from stc import structure as S
    main, copy = _worktree_copy(tmp_path)
    monkeypatch.setattr(config, "find_library_root", lambda start=None: copy)
    monkeypatch.delenv(C.ENV_PYTHON, raising=False)
    monkeypatch.delenv(S.ENV_WEIGHTS, raising=False)
    monkeypatch.setattr(C.importlib.util, "find_spec", lambda name: None)
    assert config.library_roots() == [copy, main.resolve()]
    assert C.python() is None and S.weights_path() is None
    exe = main / ".venv-structure" / "Scripts" / "python.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    w = main / S.WEIGHTS_REL
    w.parent.mkdir(parents=True)
    w.write_bytes(b"w")
    assert C.python() == str(main.resolve() / ".venv-structure" / "Scripts" / "python.exe")
    assert S.weights_path() == main.resolve() / S.WEIGHTS_REL
    own = copy / S.WEIGHTS_REL
    own.parent.mkdir(parents=True)
    own.write_bytes(b"o")
    assert S.weights_path() == own                              # the copy's own file first
    monkeypatch.setenv(S.ENV_WEIGHTS, str(tmp_path / "missing.pth"))
    assert S.weights_path() is None                             # a variable naming no file is not passed over


def test_a_plain_clone_has_one_root(tmp_path, monkeypatch):
    from stc import config
    (tmp_path / ".git").mkdir()
    monkeypatch.setattr(config, "find_library_root", lambda start=None: tmp_path)
    assert config.library_roots() == [tmp_path]
