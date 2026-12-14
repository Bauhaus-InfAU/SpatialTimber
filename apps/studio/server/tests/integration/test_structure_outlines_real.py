"""The ranking's structure scores in one job (H331) with Patrick Schäferling's real engine: every option of the test
building's subdivision export answers the same `measures.outline` as a run of its own (the path before H331), so the
structure scores, and the order of the ranking, stay the same. Since H22 both go to the structure service
(`http://127.0.0.1:8775`, or `STC_STRUCTURE_SERVICE`), which holds the engine: skipped when it does not answer. A few
seconds on the graphics card.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc_studio import ranking as RK
from stc.structure import client as C

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app_building as AB   # noqa: E402

EXPORT = AB.PROJECT / "subdivisions" / "S1" / "export.json"


@pytest.fixture(autouse=True)
def real(monkeypatch):
    monkeypatch.setenv(C.ENV_ENGINE, "stbridge")
    ok, why = C.available()
    if not ok:
        pytest.skip(f"no structure service: {why}")
    yield
    C.keep_warm(False)


def _runs() -> list:
    """Three bare requests of the test building (the ranking's form): its option and two with one storey dropped."""
    doc = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = doc["options"][0]
    opts = [o, dict(o, floors=o["floors"][:-1]), dict(o, floors=o["floors"][1:])]
    out = []
    for i, opt in enumerate(opts):
        req = RK.structure_request(dict(doc, options=[opt]), opt)
        out.append((f"r{i}", req))
    return out


def _wait(run_dir: Path) -> dict:
    import time
    t = time.time()
    while time.time() - t < 300:
        s = C.state(run_dir)
        if s["state"] in ("done", "failed"):
            return s
        time.sleep(0.05)
    raise AssertionError(f"no end after 300 s: {C.state(run_dir)}")


def test_one_job_answers_as_runs_of_their_own(tmp_path):
    runs = _runs()
    C.keep_warm(True)
    single = {}
    for key, req in runs:
        C.start(req, tmp_path / key)
        assert _wait(tmp_path / key)["state"] == "done"
        single[key] = C.result(tmp_path / key)["measures"]["outline"]
    assert len({json.dumps(v, sort_keys=True) for v in single.values()}) == 3      # three different options
    got = RK.run_outlines(runs, tmp_path / "batch")
    for key, _req in runs:
        assert got[key]["state"] == "done" and got[key]["engine"] == "stbridge", got[key]
        assert got[key]["outline"] == single[key], (key, got[key]["outline"], single[key])
        assert RK.structure_value(got[key]["outline"]) == RK.structure_value(single[key])
