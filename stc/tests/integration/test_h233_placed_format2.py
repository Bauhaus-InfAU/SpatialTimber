"""H233: every reader that places an archive drawing gets a format-2 drawing's room lines (`open`) and free-standing
walls (`walls`), mirrored with the grid (`stc.archive.placed`), or refuses it with a clear error; a format-1 drawing is
placed byte for byte as `doors.placed_layout` places it.

Fixtures: H227's (`h227_fixtures/`): the rectangular 3r interior of the refill stage with two free-standing walls added
(a rectangle maps onto itself under id, mx, my, mxy) and the L-shaped 4r interior (its outline only under id), turned
into archive drawing records as H220's import writes them (`refill_import.drawing_record`)."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from stc import plan2 as P2
from stc.archive import doors as D
from stc.archive import placed as PL
from stc.archive import refill as RF
from stc.archive import refill_import as RI
from stc.archive import studio as ST
from stc.designer import runfolder as RUN
from stc.evals.measures import plan2 as M2
from stc.floorplan import similar as SIM

sys.path.insert(0, str(Path(__file__).parent))
from test_h227_place_format2 import _as_set, _fx, _on_the_right_cells, _with_walls  # noqa: E402


def _record(plan: dict, fx: dict) -> tuple[dict, str]:
    return RI.drawing_record(plan, fx["outline_key"], fx["apt_type"])


@pytest.fixture(scope="module")
def rect2():
    fx = _fx("rect_3r")
    plan = _with_walls(fx["plan"])
    rec, s0 = _record(plan, fx)
    assert rec["format"] == 2 and rec["layout"].get("open") and rec["layout"].get("walls")
    assert sorted(rec["symmetries"]) == ["id", "mx", "mxy", "my"]
    return {"plan": plan, "rec": rec, "s0": s0}


@pytest.fixture(scope="module")
def rect1():
    fx = _fx("rect_3r")
    plan = {k: fx["plan"][k] for k in ("legend", "grid", "doors")}
    rec, s0 = _record(plan, fx)
    assert rec["format"] == 1
    return {"plan": plan, "rec": rec, "s0": s0}


def test_placed_plan_keeps_the_lines_under_every_mirror(rect2):
    """Grid, legend and doors as `placed_layout`; the lists equal to the import's own placement (`refill_import.placed`,
    the whole layout by `plan2.mirror`), on the right cells, mirrored back the stored lists; placed by the symmetry the
    record was stored under, the plan as drawn."""
    rec = rec2 = rect2["rec"]
    for s in rec["symmetries"]:
        pl = PL.placed_plan(rec, s)
        assert {k: pl[k] for k in ("grid", "legend", "doors")} == D.placed_layout(rec, s), s
        ri = {k: v for k, v in RI.placed(rec2, s).items() if k not in ("open", "walls") or v}
        assert json.dumps(pl, sort_keys=True) == json.dumps(ri, sort_keys=True), s
        assert len(pl["open"]) == len(rec["layout"]["open"]) and len(pl["walls"]) == len(rec["layout"]["walls"]) == 2, s
        _on_the_right_cells(pl)
        back = P2.mirror(dict(pl, doors=[]), s, rec["W"], rec["H"])
        for k in ("open", "walls"):
            assert _as_set(back[k]) == _as_set(rec["layout"][k]), (s, k)
    assert RI.same_plan(PL.placed_plan(rec, rect2["s0"]), rect2["plan"])


def test_placed_plan_of_format1_is_placed_layout_byte_for_byte(rect1):
    rec = rect1["rec"]
    for s in rec["symmetries"]:
        assert json.dumps(PL.placed_plan(rec, s)) == json.dumps(D.placed_layout(rec, s)), s
    assert PL.lists(rec["layout"], "mx", rec["W"], rec["H"]) == {}


def test_the_designers_reference_interior_and_its_file_keep_the_lines(rect2, rect1):
    for case, keys in ((rect2, ["shape_id", "variant", "concept", "legend", "grid", "doors", "open", "walls"]),
                       (rect1, ["shape_id", "variant", "concept", "legend", "grid", "doors"])):
        rec = case["rec"]
        for s in rec["symmetries"]:
            a = SimpleNamespace(placements={"pl1": {"hash": rec["hash"], "sym": s}}, drawing=lambda h, rec=rec: rec)
            lay, p = RUN.reference_layout(a, "pl1")
            assert lay == PL.placed_plan(rec, s) and p["sym"] == s
            doc = RUN.reference_doc("R1", {"name": "ref1", "label": "a reference"}, lay)
            assert list(doc) == keys, s
            if rec["format"] == 2:
                assert doc["open"] == lay["open"] and doc["walls"] == lay["walls"]


def test_the_archive_studio_look_alike_keeps_the_lines(rect2, rect1):
    for s in rect2["rec"]["symmetries"]:
        got = ST._placed_on_plan(rect2["rec"], s, {})
        assert got == PL.placed_plan(rect2["rec"], s) and got["open"] and got["walls"], s
        assert json.dumps(ST._placed_on_plan(rect1["rec"], s, {})) == json.dumps(D.placed_layout(rect1["rec"], s)), s


def test_the_similar_search_refuses_a_format2_drawing(rect2):
    A = SimpleNamespace(drawing=lambda h: rect2["rec"])
    with pytest.raises(ValueError, match="format 2"):
        SIM.candidate(1, {}, {}, None, {"parts": {}}, None, {"hash": rect2["rec"]["hash"], "sym": "id"}, {}, A, {}, None, False)


def test_the_plan2_measure_reads_the_same_lines(rect2):
    """`evals.measures.plan2.placed_plan` (the measure meant to read format 2, unchanged) places the lists as
    `placed.placed_plan` does (the lift may add lines along an Open kitchen, never removes one)."""
    rec = rect2["rec"]
    for s in rec["symmetries"]:
        mine = PL.placed_plan(rec, s)
        m2 = M2.placed_plan(rec, s)
        assert m2["grid"] == mine["grid"], s
        assert _as_set(mine["open"]) <= _as_set(m2["open"]) and _as_set(mine["walls"]) == _as_set(m2["walls"]), s
        assert len(m2["open"]) > 0


def test_to_key_frame_mirrors_the_lines_with_the_grid():
    """The L-shaped plan (format 2) mirrored out of its key frame comes back with its lines where they were drawn; a
    format-1 plan as before."""
    fx = _fx("l_4r")
    plan = fx["plan"]
    kp, s = RF.to_key_frame(plan, fx["outline_key"])
    assert s == "id" and kp is plan
    H, W = len(plan["grid"]), len(plan["grid"][0])
    for q in ("mx", "my", "mxy"):
        out = P2.mirror(plan, q, W, H)
        assert out["grid"] != plan["grid"], q
        kp, s = RF.to_key_frame(out, fx["outline_key"])
        assert s == q and kp["grid"] == plan["grid"], q
        assert _as_set(kp.get("open")) == _as_set(plan.get("open")) and _as_set(kp.get("walls")) == _as_set(plan.get("walls")), q
        _on_the_right_cells(kp)
        f1 = {k: out[k] for k in ("legend", "grid", "doors")}
        kp1, _ = RF.to_key_frame(f1, fx["outline_key"])
        assert list(kp1) == ["legend", "grid", "doors"] and kp1["grid"] == plan["grid"], q
