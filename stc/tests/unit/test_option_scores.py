"""The quick scores of floor-plan options in the library (`stc.floorplan.option_scores`, moved from the studio's
`ranking` on 2026-12-13 for the Mix): the shape score's parts on hand-made outlines, `total_of` and `rank`, the briefs of
the test building's option, and the lookup without a store of facts (None: furnishable not available, the total from
the shape alone). The studio's test `test_option_scores_equal_the_studios` holds `scores` equal to its route."""
from __future__ import annotations

import json
from pathlib import Path

from stc.floorplan import option_scores as OS
from stc.floorplan import own_shape as OW

EXPORT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project" / "subdivisions" / "S1" / "export.json"


def _brief(rows: list, edges: list, kind: str = "2r") -> dict:
    return {"outline": {"rows": rows}, "edges": edges, "apartment_type": kind, "entrance_wall": [], "default_entrance": []}


def _two_options() -> dict:
    exp = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = exp["options"][0]
    return dict(exp, options=[dict(o, index=0, combo=0, rank=0), dict(o, index=1, combo=1, rank=0, score=o["score"] + 1)])


def test_shape_parts_rectangle_and_l():
    rows = ["." * 8] * 16                          # 5 m wide, 10 m deep, facade on the south side only
    edges = [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 8},
             {"kind": "corridor", "side": "N", "line": 16, "from": 0, "to": 8},
             {"kind": "party", "side": "W", "line": 0, "from": 0, "to": 16},
             {"kind": "party", "side": "E", "line": 8, "from": 0, "to": 16}]
    assert OS.shape_parts(_brief(rows, edges, "2r")) == {"compact": 1.0, "corners": 1.0, "facade": 1.0, "depth": 0.875,
                                                         "value": 0.9688}
    assert OS.shape_parts(_brief(rows, edges, "3r"))["facade"] == 0.6667          # 8 squares hold 2 rooms, the type needs 3
    l_rows = ["....####"] * 4 + ["........"] * 4  # an L: 48 of the 64 cells of its rectangle, 6 corners
    l_edges = [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 6},
               {"kind": "core", "side": "S", "line": 0, "from": 6, "to": 8}]
    p = OS.shape_parts(_brief(l_rows, l_edges, "2r"))
    assert p["compact"] == 0.75 and p["corners"] == 0.6667 and p["facade"] == 1.0
    assert OS.run_capacity(6, 0) == 1 and OS.run_capacity(6, 1) == 2 and OS.corners_of({(0, 0), (1, 1)}) == 8
    assert OS.rooms_of("3r") == 3 and OS.rooms_of("studio") is None


def test_shape_score_weakest_and_by_unit():
    rect = _brief(["." * 8] * 16, [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 8}], "2r")
    ell = _brief(["....####"] * 4 + ["........"] * 4, [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 6}], "2r")
    apts = [{"storey": 0, "unit": "u1", "type": "2r", "brief": rect}, {"storey": 1, "unit": "u2", "type": "2r", "brief": ell}]
    s = OS.shape_score(apts)
    a, b = OS.shape_parts(rect)["value"], OS.shape_parts(ell)["value"]
    assert s["value"] == round((a + b) / 2, 4)
    assert s["weakest"]["unit"] == ("u1" if a < b else "u2")
    assert s["by_unit"] == [{"storey": 0, "unit": "u1", "type": "2r", "value": a}, {"storey": 1, "unit": "u2", "type": "2r", "value": b}]
    assert OS.shape_score([]) == {"value": None, "parts": None, "weakest": None, "by_unit": []}


def test_total_and_rank():
    assert OS.total_of({"furnishable": 1.0, "shape": 0.5, "structure": None}) == round((0.6 + 0.125) / 0.85, 4)
    assert OS.total_of({"furnishable": None, "shape": None}) is None
    assert OS.total_of({"shape": 0.8}) == 0.8
    opts = [{"index": 0, "her": {"combo": 0, "rank": 0, "score": 12.0}, "total": 0.9},
            {"index": 1, "her": {"combo": 0, "rank": 1, "score": 10.0}, "total": 0.9},
            {"index": 2, "her": {"combo": 1, "rank": 0, "score": 30.0}, "total": 0.95},
            {"index": 3, "her": {"combo": 1, "rank": 1, "score": 1.0}, "total": None},
            {"index": 4, "her": {"score": 0.0}, "total": 1.0, "furnishable": {"impossible": {"count": 1}}}]
    assert OS.rank(opts) == [2, 1, 0, 3, 4]       # an option with an impossible apartment last
    assert set(OS.WEIGHTS) == {"furnishable", "shape", "structure"}


def test_briefs_of_the_test_building():
    doc = _two_options()
    got = OS.option_briefs(doc)
    assert sorted(got) == [0, 1]
    for i in (0, 1):
        apts = got[i]["apartments"]
        assert len(apts) == 21 and got[i]["unassigned"] == []
        assert all(a["key"] == OS.brief_key(a["brief"]) for a in apts)


def test_without_a_store_of_facts_the_lookup_is_none(tmp_path):
    home = tmp_path / "home"
    (home / "archive").mkdir(parents=True)
    assert not OW.store_path(home).exists()
    assert OS.archive_lookup(home=home) is None
    o = OW.own_shape(home=home)
    assert o["way"] == OW.OWN_NO_STORE and o["interiors"] == {}
    r = OS.scores(_two_options(), home=home)
    assert r["format"] == OS.FORMAT and r["files"] == "master" and r["archive"]["lookup"] is None
    assert sorted(r["order"]) == [0, 1] and r["order"][0] == 0           # equal scores: her score breaks the tie
    for o in r["options"]:
        assert o["furnishable"]["available"] is False and o["apartments"] == 21
        assert o["total"] == o["shape"]["value"] and 0 < o["total"] <= 1 # the shape alone
        assert len(o["shape"]["by_unit"]) == 21 and set(o["more"]) == {"facade", "two_sided", "circulation"}
    assert [o["index"] for o in sorted(r["options"], key=lambda o: o["rank"])] == r["order"]
    assert OS.mix_scores(_two_options(), home=home)["options"] == r["options"]
    assert not (home / "scratch").exists()                               # nothing written without a store
