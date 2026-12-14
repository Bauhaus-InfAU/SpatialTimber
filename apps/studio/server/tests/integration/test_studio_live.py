"""The run shown while it runs on the server (H280; `fill.live`, `structure.live`, routes `fill_live` and
`structure_live`), set up as `test_studio_structure.py` (a fill with the stand-in engine puts designs in use):

1. `fill_live` gives the engine's lines of the newest fill: the grid first, the start, then one `place` per interior the
   engine chose, each with the drawing of the plan the fill then put in use (as the designs route draws it); `since`
   reads only the newer lines.
2. `structure_live` gives the lines of the newest structure run: grid, start, then the walls taken out batch by batch,
   which together are the result's walls that do not carry.
3. Without a run both answer with no events.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import fill as F

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import ok, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


def test_nothing_yet(env):
    p = env["p"]
    assert ok("fill_live", {"folder": str(p), "subdivision": "S1"}) == {"run": None, "state": "none", "events": []}
    assert ok("structure_live", {"folder": str(p), "subdivision": "S1"}) == {"run": None, "state": "none", "events": []}


def test_the_lines_of_a_fill_and_its_structure_run(env):
    p = env["p"]
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    # step 4 starts its structure run (no run follows a fill by itself: review R21, H284)
    assert ok("structure_state", {"folder": str(p), "subdivision": "S1"})["state"] == "none"
    ok("structure_run", {"folder": str(p), "subdivision": "S1"})
    assert wait_structure(p)["state"] == "done"
    use = F.designs_in_use(p, "S1")
    lv = ok("fill_live", {"folder": str(p), "subdivision": "S1"})
    assert lv["run"] == "F1" and lv["state"] == "done"
    ev = lv["events"]
    assert [e["kind"] for e in ev[:2]] == ["grid", "start"]
    places = [e for e in ev if e["kind"] == "place"]
    assert places, ev
    log = F.read(p, "S1")
    chosen = {a["apartment"]: a["chosen"] for a in log["apartments"] if a["chosen"]}
    assert {e["apartment"] for e in places} >= set(chosen)
    for e in places:
        d = e.get("drawing")
        assert isinstance(d, dict) and d.get("placed") is True, e
        assert d["rooms"], "the interior's rooms to draw in its apartment"
    later = ok("fill_live", {"folder": str(p), "subdivision": "S1", "since": ev[1]["seq"]})["events"]
    assert [e["seq"] for e in later] == [e["seq"] for e in ev[2:]]
    assert set(use) >= set(chosen)

    sl = ok("structure_live", {"folder": str(p), "subdivision": "S1"})
    assert sl["run"] and sl["state"] == "done"
    kinds = [e["kind"] for e in sl["events"]]
    assert kinds[:2] == ["grid", "start"] and "thin" in kinds
    res = ok("structure_read", {"folder": str(p), "subdivision": "S1"})["result"]
    light = sorted((s["storey"], *w["a"], *w["b"]) for s in res["storeys"] for w in s["walls"] if not w["load_bearing"])
    removed = sorted(tuple(r) for e in sl["events"] if e["kind"] == "thin" for r in e["removed"])
    assert removed == light
