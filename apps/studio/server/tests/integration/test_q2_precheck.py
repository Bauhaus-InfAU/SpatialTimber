"""Q2 (ticket T032, IN146): a building larger than the structure model's raster is refused before anything runs on it.

1. `raster_refusal` counts as the structure code does (nodes = cells + 1, the long side along the 96 columns): 19.375 x
   59.375 m fits either way round, one cell more on either side does not; the words name the limit.
2. `fill_start` and `structure_run` on a subdivision whose export's building is too large are refused in words naming the
   limit, before any run folder is made; with the switch off (`STC_STUDIO_PRECHECK=0`) the pre-check refuses nothing.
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
    assert w and "60.00 x 19.38 m" in w and "at most 19.375 x 59.375 m" in w and "nothing runs on it" in w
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


def test_fill_and_structure_runs_are_refused_on_a_building_too_large(tmp_path, monkeypatch):
    env = FX.setup(tmp_path, monkeypatch)
    p = env["p"]
    sub = p / "subdivisions" / "S1"
    assert PC.refusal_of(sub) is None, "the test building fits"
    _too_large(p)
    st, r = call("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert st == 400 and "larger than the structure model takes (at most 19.375 x 59.375 m)" in r["error"], r
    st, r = call("structure_run", {"folder": str(p), "subdivision": "S1"})
    assert st == 400 and "larger than the structure model takes (at most 19.375 x 59.375 m)" in r["error"], r
    assert not (sub / "fill").exists() and not (sub / "structure").exists(), "nothing ran"
    # the switch off: the pre-check refuses nothing (version 53's behaviour)
    monkeypatch.setenv("STC_STUDIO_PRECHECK", "0")
    assert not PC.on() and PC.refusal_of(sub) is None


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
