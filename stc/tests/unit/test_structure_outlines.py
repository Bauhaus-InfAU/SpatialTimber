"""The outline measures of many requests in one job (H331): `worker.py --outlines` and `client.start_outlines`.

Each request of the batch answers the `measures.outline` a run of its own gives (stand-in engine here; the real engine
in `tests/integration/test_structure_outlines_real.py`), a request with problems fails alone, and the warm worker takes
the batch as a job of kind `outlines`.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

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
    yield
    C.keep_warm(False)


def _requests() -> list:
    """Two requests that differ: with candidates and fixed interiors, and bare (as the ranking sends)."""
    a = SF.request(["thin"])
    b = json.loads(json.dumps(a))
    for u in b["units"]:
        u["fixed"], u["candidates"] = None, []
    return [("a", a), ("b", b)]


def _worker(args: list, cwd: Path) -> int:
    return subprocess.run([sys.executable, str(SF.WORKER), *args, "--engine", "standin"], cwd=str(cwd),
                          capture_output=True, timeout=120).returncode


def test_a_batch_answers_each_request_as_its_own_run(tmp_path):
    reqs = _requests()
    single = {}
    for key, req in reqs:
        d = tmp_path / key
        d.mkdir()
        (d / "request.json").write_text(json.dumps(req), encoding="utf-8")
        assert _worker(["--request", str(d / "request.json"), "--result", str(d / "result.json"), "--progress",
                        str(d / "progress.json")], d) == 0
        single[key] = json.loads((d / "result.json").read_text(encoding="utf-8"))["measures"]["outline"]
    bad = json.loads(json.dumps(reqs[0][1]))
    bad["export"]["options"] = []
    d = tmp_path / "batch"
    d.mkdir()
    (d / "request.json").write_text(json.dumps({"format": FM.OUTLINES, "runs": [{"key": k, "request": r} for k, r in reqs]
                                                + [{"key": "bad", "request": bad}]}), encoding="utf-8")
    assert _worker(["--outlines", "--request", str(d / "request.json"), "--result", str(d / "result.json"),
                    "--progress", str(d / "progress.json")], d) == 0
    got = json.loads((d / "result.json").read_text(encoding="utf-8"))
    assert got["format"] == FM.OUTLINES_RESULT and set(got["runs"]) == {"a", "b", "bad"}
    for key, _req in reqs:
        r = got["runs"][key]
        assert r["state"] == "done" and r["engine"] == "standin" and r["outline"] == single[key], (key, r, single[key])
    assert got["runs"]["bad"]["state"] == "failed" and got["runs"]["bad"]["error"]
    prog = json.loads((d / "progress.json").read_text(encoding="utf-8"))
    assert prog["stage"] == "outlines" and prog["done"] == prog["total"] == 3


def test_a_batch_that_is_not_one_is_refused(tmp_path):
    (tmp_path / "request.json").write_text(json.dumps({"format": FM.REQUEST}), encoding="utf-8")
    assert _worker(["--outlines", "--request", str(tmp_path / "request.json"), "--result", str(tmp_path / "result.json"),
                    "--progress", str(tmp_path / "progress.json")], tmp_path) == 2
    assert json.loads((tmp_path / "result.json").read_text(encoding="utf-8"))["format"] == FM.ERROR


@pytest.mark.parametrize("warm", [False, True])
def test_the_client_runs_a_batch(tmp_path, warm):
    C.keep_warm(warm)
    reqs = _requests()
    run = C.start_outlines(reqs, tmp_path / "run")
    assert bool(run.get("warm")) == warm
    t = time.time()
    while C.state(tmp_path / "run")["state"] not in ("done", "failed") and time.time() - t < 60:
        time.sleep(0.05)
    assert C.state(tmp_path / "run")["state"] == "done"
    got = C.outlines_result(tmp_path / "run")
    assert set(got) == {"a", "b"} and all(a["state"] == "done" for a in got.values())
    assert C.result(tmp_path / "run") is None          # not a run's result
