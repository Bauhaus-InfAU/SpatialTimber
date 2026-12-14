"""H223: the shape study as one tool (tools/study/): the setup names, the two forms of an exports folder, the explicit
reading of an export (anything unexpected stops it), the discarded divisions, the cut and the cells check of the fit
test. The derivation itself is H174's (`stc.briefs.shapes.derive`); `test_one_setup_equals_h174` compares one setup with
H174's result where the study's runs are present."""
from __future__ import annotations

from stc import config  # rebuild R1

import copy
import json
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "study"))
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
import catalogue as C  # noqa: E402
import fit as F  # noqa: E402
import kept_floors as KF  # noqa: E402
import steps as S  # noqa: E402

UNIT = {"id": "f0-1", "typeId": "t1", "typeName": "1r", "area": 33.0, "geometricArea": 35.0,
        "rings": [[{"x": 0, "y": 0}, {"x": 5, "y": 0}, {"x": 5, "y": 7}, {"x": 0, "y": 7}, {"x": 0, "y": 0}]],
        "entrance": {"a": {"x": 1, "y": 7}, "b": {"x": 2, "y": 7}, "inward": {"x": 0, "y": -1}}, "violations": [], "plannedAs": None}
EXPORT = {"format": "apartment-mix-layouts", "version": 1, "exportedAt": "x", "units": "m", "gridStep": 0.625,
          "building": {"contours": [{"points": []}], "cores": [], "floors": 3},
          "types": [{"name": t} for t in C.TYPES], "plans": [], "current": 0,
          "options": [{"index": 0, "combo": 0, "rank": 0, "plans": [], "score": 1, "supports": [],
                       "floors": [{"floor": 0, "units": [UNIT], "corridors": []}]}]}


def test_setup_names():
    s = C.parse_setup("L40-c4.375_D13.75_m30-30-10-20-10")
    assert (s["building"], s["depth"], s["mix"]) == ("L40-c4.375", 13.75, "m30-30-10-20-10")
    assert s["shares"] == {"1r": 30.0, "2r": 30.0, "3r": 10.0, "4r": 20.0, "5r": 10.0}
    assert C.parse_setup("L30-c5_D10_m20-20-20-20-20")["depth"] == 10
    for bad in ("L40-c5_D10", "L40-c5_D10_m30-30-10-20", "L40-c5_D10_m30-30-10-20-20", "x_D10_m20-20-20-20-20"):
        with pytest.raises(C.StudyError):
            C.parse_setup(bad)


def test_both_forms_of_the_exports_folder(tmp_path):
    (tmp_path / "L40-c5_D10_m20-20-20-20-20.json").write_text("{}")
    (tmp_path / "L40-c5_D10_m20-20-20-20-20.meta.json").write_text("{}")
    (tmp_path / "measure.json").write_text("{}")
    d = tmp_path / "L30-c5_D15_m10-20-30-30-10"
    d.mkdir()
    (d / "export.json").write_text("{}")
    got = C.find_exports(tmp_path)
    assert sorted(got) == ["L30-c5_D15_m10-20-30-30-10", "L40-c5_D10_m20-20-20-20-20"]
    assert got["L30-c5_D15_m10-20-30-30-10"].name == "export.json"
    d2 = tmp_path / "L40-c5_D10_m20-20-20-20-20"
    d2.mkdir()
    (d2 / "export.json").write_text("{}")
    with pytest.raises(C.StudyError, match="two exports"):
        C.find_exports(tmp_path)
    (tmp_path / "notes.json").write_text("{}")
    with pytest.raises(C.StudyError):
        C.find_exports(tmp_path)


def test_the_export_is_read_explicitly():
    assert C.check_export(copy.deepcopy(EXPORT), "s") == []
    e = copy.deepcopy(EXPORT)
    e["options"][0]["floors"][0]["units"][0]["corridorSides"] = []          # a field the study has not seen: stop
    with pytest.raises(C.StudyError, match="corridorSides"):
        C.check_export(e, "s")
    assert C.check_export(e, "s", accept_fields=["corridorSides"]) == []    # a human accepted it
    e = copy.deepcopy(EXPORT)
    e["options"][0]["floors"][0]["units"][0]["entrance"]["wall"] = "back"
    with pytest.raises(C.StudyError, match="wall"):
        C.check_export(e, "s")
    e = copy.deepcopy(EXPORT)
    e["options"][0]["floors"][0]["units"][0]["typeName"] = "6r"
    with pytest.raises(C.StudyError, match="6r"):
        C.check_export(e, "s")
    e = copy.deepcopy(EXPORT)
    e["options"][0]["floors"][0]["units"][0]["rings"].append([])
    with pytest.raises(C.StudyError, match="rings"):
        C.check_export(e, "s")
    e = copy.deepcopy(EXPORT)
    e["options"] = []
    with pytest.raises(C.StudyError, match="no subdivision option"):
        C.check_export(e, "s")


def test_derived_sides_must_have_a_known_meaning():
    der = {"counts": {"sides_flag_other": 2, "apartments_without_door_side": 0}, "shapes": []}
    with pytest.raises(C.StudyError, match="other"):
        C.check_derived(der, "s")
    der = {"counts": {"sides_flag_other": 0, "apartments_without_door_side": 0},
           "shapes": [{"shape_id": "a" * 64, "sides": [{"flag": "gallery"}], "door_wall": {}}]}
    with pytest.raises(C.StudyError, match="gallery"):
        C.check_derived(der, "s")


def _run(setup, depth, apts):
    """a per-setup result with apartments [(subdivision, shape id)]"""
    recs = {}
    for _k, sid in apts:
        recs.setdefault(sid, f"C{len(recs) + 1:03d}")
    return {"setup": setup, "depth": depth, "links": [{"record": r, "shape_id": s} for s, r in recs.items()],
            "apartments": [{"subdivision": k, "record": recs[s]} for k, s in apts]}


def test_discard_counts_divisions_per_depth_and_setup():
    runs = [_run("A_D10_m", 10, [(0, "a"), (0, "b"), (1, "a"), (1, "a")]),
            _run("B_D16.25_m", 16.25, [(0, "x"), (0, "a"), (3, "b")])]
    d = S.discard(runs, {"x"})
    assert (d["divisions"], d["discarded"], d["apartments"], d["apartments_remaining"]) == (4, 1, 7, 5)
    assert d["per_depth"]["16.25"] == {"divisions": 2, "discarded": 1, "apartments": 3, "apartments_remaining": 1}
    assert d["per_depth"]["10"]["discarded"] == 0
    assert d["shapes"]["a"] == [4, 3] and d["shapes"]["x"] == [1, 0]


def test_cut_equals_the_refill_tools_cut():
    pc = {"p|1r": [10, 8], "q|2r": [9, 8], "r|1r": [5, 3], "s|3r": [4, 1], "t|4r": [2, 0]}
    rank = {"q|2r": 1, "p|1r": 2}
    for share in (0.5, 0.8, 0.95, 1.0):
        assert S.cut80(pc, rank, share) == KF.cut80(pc, rank, share)
    assert S.cut80(pc, rank, 0.5) == ["q|2r", "p|1r"]          # a tie goes to the pair of the list given first
    assert S.cut80(pc, {}, 0.5) == ["p|1r", "q|2r"]            # without a list, by the pair key


def test_grid_cells_of_a_placed_plan():
    assert F.grid_cells(["#.", ".."], 2) == {(1, 1), (0, 0), (1, 0)}


H174 = Path(os.environ.get("STC_H174_RUNS", "(set STC_H174_RUNS)"))


@pytest.mark.skipif(not (H174 / "L30-c5_D10_m20-20-20-20-20" / "result.json").is_file(), reason="the shape study H174's runs are not here")
def test_one_setup_equals_h174():
    name = "L30-c5_D10_m20-20-20-20-20"
    r = C.derive_setup(name, H174 / name / "export.json")
    o = json.loads((H174 / name / "result.json").read_text(encoding="utf-8"))
    assert r["counts"] == o["counts"] and r["kept"] == o["kept"] and r["built"] == o["built"]
    assert r["links"] == o["links"] and r["apartments"] == o["apartments"]
    assert [s["shape_id"] for s in r["shapes"]] == [s["shape_id"] for s in o["shapes"]]
    assert all(len(v) == 64 for v in r["variant_ids"].values())


def _folder(p, shapes, per_bd, lst=None):
    p.mkdir()
    (p / "shapes.json").write_text(json.dumps({"shapes": shapes}))
    (p / "summary.json").write_text(json.dumps({"totals": {"shapes": len(shapes)}, "per_building_depth": per_bd}))
    if lst is not None:
        (p / "to_design.json").write_text(json.dumps({"pairs": lst}))
    return p


def test_compare_with_an_earlier_version(tmp_path):
    sh = lambda sid, k, t, n, d: {"shape_id": sid, "variant_id": "v" + sid, "outline_key": k, "type": t, "n_apartments": n, "depths": [d]}
    old = _folder(tmp_path / "old", [sh("a", "K1", "1r", 10, 10), sh("b", "K2", "2r", 5, 16.25)],
                  [{"depth": 10, "subdivisions": 3, "apartments": 10}, {"depth": 16.25, "subdivisions": 2, "apartments": 5}])
    new = _folder(tmp_path / "new", [sh("a", "K1", "1r", 12, 10), sh("c", "K3", "3r", 7, 16.25)],
                  [{"depth": 10, "subdivisions": 3, "apartments": 12}, {"depth": 16.25, "subdivisions": 4, "apartments": 7}],
                  lst=[{"pair": "K1|1r", "accepted_on_variant": 2, "accepted_on_pair": 2, "missing_for_2": 0},
                       {"pair": "K3|3r", "accepted_on_variant": 0, "accepted_on_pair": 0, "missing_for_2": 2}])

    class A:
        earlier = str(old)
    logs = []
    S.step_compare(A, new, lambda out, m: logs.append(m))
    d = json.loads((new / "compare.json").read_text())
    assert d["pairs"]["disappear"] == {"n": 1, "apartments_before": 5}
    assert d["pairs"]["stay"] == {"n": 1, "apartments_before": 10, "apartments_now": 12}
    assert d["pairs"]["new"]["n"] == 1 and d["pairs"]["new"]["apartments_now"] == 7
    assert d["per_depth"]["now"]["16.25"]["divisions"] == 4 and d["per_depth"]["earlier"]["16.25"]["arrangements"] == 1
    assert d["list"]["interiors_missing_for_2"] == 2 and d["list"]["pairs_new_to_the_earlier_catalogue"] == 1
    assert d["variants"]["new"]["n"] == 1


def test_a_format2_plan_keeps_its_open_lines_when_placed():
    from stc import plan2 as P
    src = {"grid": ["ab", "ab"], "legend": {"a": "Living room", "b": "Corridor"}, "doors": [], "open": [{"rooms": ["a", "b"], "at": [1, 0.5]}]}
    m = P.mirror(dict(src, doors=[]), "mx", 2, 2)
    assert m["grid"] == ["ba", "ba"] and m["open"][0]["at"] == [1, 0.5]
    assert F.src_of({"plan": src})["open"] == src["open"]
