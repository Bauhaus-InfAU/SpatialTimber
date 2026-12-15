"""Q2 (ticket T032, IN146), since 2026-12-15 (the board "The outline's size check in 2D"): a building larger than the
structure model's raster is a warning, never a block; only the structure is skipped.

1. `raster_refusal` counts as the structure code does (nodes = cells + 1, the long side along the 96 columns): 19.375 x
   59.375 m fits either way round, one cell more on either side does not; the words name the limit (the full table of
   cases against `make_frame` is tests/unit/test_outline_check.py).
2. On a subdivision whose export's building is too large `fill_start` runs and ends done without the structure engine
   (each apartment the first of its complying interiors, the log's `structure_skipped`, the warning, the job's summary);
   `structure_run` starts no run and answers {run: null, skipped: "outline too large", why}; `structure_state` says
   `skipped`; with the switch off (`STC_STUDIO_PRECHECK=0`) nothing is skipped.
3. `info` answers the switch as `precheck`.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import precheck as PC

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import call   # noqa: E402

ROOT = config.resolve_home().path


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


def _rect(w: float, h: float) -> dict:
    return {"contours": [{"points": [{"x": 0, "y": 0}, {"x": w, "y": 0}, {"x": w, "y": h}, {"x": 0, "y": h}]}]}


def test_the_raster_limit_is_counted_as_the_structure_code_counts_it():
    assert PC.MAX_WIDTH == 19.375 and PC.MAX_LENGTH == 59.375
    assert PC.raster_refusal(_rect(59.375, 19.375)) is None
    assert PC.raster_refusal(_rect(19.375, 59.375)) is None, "either way round: the long side goes along the columns"
    assert PC.raster_refusal(_rect(40.0, 13.75)) is None
    assert PC.raster_refusal({"contours": []}) is None and PC.raster_refusal(None) is None
    w = PC.raster_refusal(_rect(60.0, 19.375))
    assert w and "60.00 x 19.38 m" in w and "at most 19.375 x 59.375 m" in w and "the structure is not checked" in w
    assert PC.raster_refusal(_rect(59.375, 20.0))
    # Karl-Marx-Allee 90 (v51): 81.25 x 51.88 m
    assert PC.raster_refusal(_rect(81.25, 51.875))


def _too_large(p: Path) -> None:
    f = p / "subdivisions" / "S1" / "export.json"
    doc = json.loads(f.read_text(encoding="utf-8"))
    for c in doc["building"]["contours"]:
        for q in c["points"]:
            q["x"] = q["x"] * 4
    f.write_text(json.dumps(doc), encoding="utf-8")


def test_on_a_building_too_large_the_fill_runs_and_the_structure_is_skipped(tmp_path, monkeypatch):
    from stc_studio import fill as F
    from stc_studio import jobs as J
    env = FX.setup(tmp_path, monkeypatch)
    p = env["p"]
    sub = p / "subdivisions" / "S1"
    assert PC.refusal_of(sub) is None and PC.skip_of(sub) is None, "the test building fits"
    _too_large(p)
    assert PC.skip_of(sub)["skipped"] == PC.SKIPPED == "outline too large"
    body = {"folder": str(p), "subdivision": "S1"}
    # Walls: no run, skipped with its reason (not refused)
    st, r = call("structure_run", body)
    assert st == 200 and r["run"] is None and r["skipped"] == "outline too large", r
    assert "larger than the structure model takes (at most 19.375 x 59.375 m)" in r["why"]
    s = call("structure_state", body)[1]
    assert s["state"] == "skipped" and s["skipped"] == "outline too large" and s["message"] == "outline too large" and s["run"] is None, s
    # Apartments: the fill runs to its end without the structure engine
    st, r = call("fill_start", dict(body, scope="empty"))
    assert st == 200 and r == {"run": "F1"}, r
    s = FX.wait_fill(p)
    assert s["state"] == "done", s
    log = call("fill_read", body)[1]
    assert log["structure_skipped"] == "outline too large" and log["engine"] is None
    assert log["warnings"][0] == F.SKIP_WORDS and "outline too large" in s["message"]
    by = {a["apartment"]: a for a in log["apartments"]}
    for apt in FX.COMPLY:
        assert by[apt]["chosen"] and by[apt]["reason"] is None, by[apt]
    assert by["F1-01"]["chosen"] == "dF1-011:id", "the first (here the only) complying interior"
    assert by[FX.FAILS]["chosen"] is None
    assert not (F.fill_dir(p, "S1") / "F1" / "engine").exists(), "no request went to the structure engine"
    assert F.designs_in_use(p, "S1") == {apt: f"J1/{apt}/A" for apt in FX.COMPLY}
    job = J.load_job(p, "J1")
    assert "the structure was skipped: outline too large" in job["summary"], job.get("summary")
    assert not (sub / "structure").exists(), "no structure run"
    # the switch off: nothing is skipped (version 53's behaviour: the engine is asked)
    monkeypatch.setenv("STC_STUDIO_PRECHECK", "0")
    assert not PC.on() and PC.refusal_of(sub) is None and PC.skip_of(sub) is None


def _info() -> dict:
    st, ctype, data = A.call_route("GET", "/api/studio/info", {}, None)
    assert st == 200, data
    return json.loads(data)


def test_info_answers_the_switch(monkeypatch):
    monkeypatch.delenv("STC_STUDIO_PRECHECK", raising=False)
    assert _info()["precheck"] is True
    for v in ("0", "off", "false", "no"):
        monkeypatch.setenv("STC_STUDIO_PRECHECK", v)
        assert _info()["precheck"] is False
    monkeypatch.setenv("STC_STUDIO_PRECHECK", "1")
    assert _info()["precheck"] is True
