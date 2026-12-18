"""The outline against the structure model's frame (2026-12-15, the board "The outline's size check in 2D").

One table of cases (`web/tests/fixtures/outline_cases.json`) serves the page's rule (`web/src/building/outlineCheck.ts`,
`tests/outlineCheck.test.ts`) and the server's (`precheck.raster_refusal`). Here every case is given to the structure
code itself (`stc/structure/vendor/stbridge/encode.py` `make_frame`): it refuses exactly the cases the table marks too
large, and the server's pre-check says so for exactly those.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc_studio import precheck as PC

HERE = Path(__file__).resolve()
CASES = HERE.parents[3] / "web" / "tests" / "fixtures" / "outline_cases.json"


def _vendor() -> Path:
    for up in HERE.parents:
        v = up / "stc" / "src" / "stc" / "structure" / "vendor"
        if (v / "stbridge" / "encode.py").is_file():
            return v
    raise AssertionError("the structure code (stc/src/stc/structure/vendor/stbridge) is not above this test")


def _encode():
    pytest.importorskip("numpy")
    v = str(_vendor())
    if v not in sys.path:
        sys.path.insert(0, v)
    from stbridge import encode as E
    return E


def _cases() -> list:
    return json.loads(CASES.read_text(encoding="utf-8"))["cases"]


def test_the_table_has_cases_both_ways():
    cs = _cases()
    assert len(cs) >= 15 and any(c["fits"] for c in cs) and any(not c["fits"] for c in cs)
    assert any(c["longOver"] for c in cs) and any(c["shortOver"] for c in cs)


@pytest.mark.parametrize("case", _cases(), ids=lambda c: c["name"])
def test_make_frame_refuses_exactly_the_cases_too_large(case):
    E = _encode()
    building = {"contours": case["contours"]}
    try:
        f = E.make_frame(building)
        refused = False
    except ValueError as e:
        assert "the surrogate raster is 32 x 96" in str(e)
        refused = True
    assert refused == (not case["fits"]), case["name"]
    if not refused:
        assert f.nx + 1 <= E.W and f.ny + 1 <= E.H
    # the server's pre-check agrees
    assert (PC.raster_refusal(building) is None) == case["fits"], case["name"]


def test_the_limits_are_the_structure_codes():
    E = _encode()
    assert (E.H, E.W, E.GRID, E.MAX_FLOORS) == (PC.ROWS, PC.COLS, PC.GRID, 5)
    assert PC.MAX_LENGTH == 59.375 and PC.MAX_WIDTH == 19.375
    assert PC.SKIPPED == "outline too large"


def test_the_floor_ranking_asks_no_structure_value_of_a_building_too_large(monkeypatch):
    from stc_studio import ranking as R
    monkeypatch.setattr(R, "engine_available", lambda: (True, "standin"))
    monkeypatch.delenv("STC_STUDIO_PRECHECK", raising=False)
    big = {"building": {"contours": [{"points": [{"x": 0, "y": 0}, {"x": 64.375, "y": 0}, {"x": 64.375, "y": 12.5}, {"x": 0, "y": 12.5}]}]},
           "options": [{"index": 0, "floors": [{}]}, {"index": 1, "floors": [{}]}]}
    got = R.structure_scores(big, [0, 1])
    assert got == {i: {"state": "not available", "why": "outline too large", "value": None,
                       "why_code": {"text": "outline too large", "code": "structure.skipped", "params": {}}} for i in (0, 1)}
