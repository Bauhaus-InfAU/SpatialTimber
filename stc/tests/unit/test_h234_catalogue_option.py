from stc import config  # rebuild R1
"""H234: the batch reads another catalogue of arrangements (`--shapes`, a study's output) and another briefs folder
(`--briefs`); without them it behaves as before (the shape study H174, `<stage>/briefs`)."""
import argparse
import json
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))

import batch as BT  # noqa: E402
from stc.archive import refill as RF  # noqa: E402

SET = "furnisher-8b81e91"  # 2026-12-20: the set in force is furnisher-8b81e91 (the living room fallbacks); before: furnisher-8130eaf
KEY = "0.0,0.0;7.5,0.0;7.5,3.75;0.0,3.75"
A, B, X = "a" * 64, "b" * 64, "c" * 64          # A only in H174, B only in the new catalogue, X staged elsewhere


def _shape(sid, n):
    return {"shape_id": sid, "variant_id": sid, "outline_key": KEY, "type": "1r", "n_apartments": n, "depths": [10]}


def _record(sid):
    """A derived record of the 7.5 x 3.75 m outline (12 x 6 squares): facade south, core north (the door wall), party east and west."""
    W, H = 12, 6
    sides = []
    for i in range(W):
        sides.append({"cell": [i, 0], "side": "S", "flag": "facade", "door": False})
        sides.append({"cell": [i, H - 1], "side": "N", "flag": "core", "door": False})
    for j in range(H):
        sides.append({"cell": [0, j], "side": "W", "flag": "party", "door": False})
        sides.append({"cell": [W - 1, j], "side": "E", "flag": "party", "door": False})
    return {"format": 1, "shape_id": sid, "outline_key": KEY, "type": "1r", "W": W, "H": H,
            "cells": [[i, j] for i in range(W) for j in range(H)], "sides": sides,
            "door_wall": {"sides": [[i, H - 1, "N"] for i in range(W)]}, "app_door": {"sides": [[5, H - 1, "N"], [6, H - 1, "N"]]}}


def _stage_interior(st, sid, h, pair):
    d = st / "designed" / sid / h
    d.mkdir(parents=True)
    for f in RF.STAGE_FILES:
        (d / f).write_text("{}", encoding="utf-8")
    (d / "provenance.json").write_text(json.dumps({"pair": pair}), encoding="utf-8")


def _home(tmp_path):
    h = tmp_path / "home"
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": [_shape(A, 30)]}), encoding="utf-8")
    st = h / "scratch" / "archive_refill"
    (st / "briefs").mkdir(parents=True)
    pairs = [{"pair": f"{KEY}|1r", "rank": 1, "outline_key": KEY, "type": "1r", "occurrences": 40, "complying_now": 0, "complying_ids": [], "in_80": True}]
    (st / f"to_design.{SET}.json").write_text(json.dumps({"furniture_set": SET, "pairs": pairs}), encoding="utf-8")
    _stage_interior(st, A, "1" * 64, f"{KEY}|1r")
    _stage_interior(st, X, "2" * 64, f"{KEY}|1r")             # an arrangement neither catalogue holds
    new = h / "scratch" / "study"
    (new / "setups").mkdir(parents=True)
    (new / "shapes.json").write_text(json.dumps({"shapes": [_shape(B, 40), _shape(A, 5)]}), encoding="utf-8")
    (new / "setups" / "S1.json").write_text(json.dumps({"shapes": [_record(B), _record(A)]}), encoding="utf-8")
    return h


def _args(**kw):
    a = dict(furniture_set=None, to_design=None, unfit=None, kept_floors=None, effort="low", effort_retry="medium", effort_hard="medium", model="opus",
             prompt="fast", target=3, retries=1, types=None, pairs=None, only=None, runs=None, workers=2, dry_run=True, skip_impossible=False)
    a.update(kw)
    return argparse.Namespace(**a)


def test_without_the_options_the_batch_reads_H174_and_the_stage_briefs(tmp_path):
    h = _home(tmp_path)
    b = BT.Batch(h, _args())
    assert b.shapes_file == h / "scratch" / "H174" / "shapes.json" and not b.catalogue_given
    assert b.briefs_dir == h / "scratch" / "archive_refill" / "briefs"
    assert b.design_variant(b.pairs[0])["shape_id"] == A
    assert b.designed() == {f"{KEY}|1r": ["1" * 64]}            # as before: X is in no catalogue and is not counted
    assert b.records() == {}


def test_with_a_catalogue_the_batch_designs_on_it_counts_every_staged_interior_and_writes_the_brief_of_the_record(tmp_path):
    h = _home(tmp_path)
    v2 = h / "scratch" / "archive_refill_v2" / "briefs"
    b = BT.Batch(h, _args(shapes=str(h / "scratch/study/shapes.json"), briefs=str(v2)))
    p = b.pairs[0]
    dv = b.design_variant(p)
    assert dv["shape_id"] == B and dv["brief"] == v2 / "r0001-1r.brief.json"
    assert sorted(b.designed()[f"{KEY}|1r"]) == ["1" * 64, "2" * 64]     # X counts through its provenance
    before = sorted(str(x) for x in (h / "scratch" / "archive_refill").rglob("*"))
    bp, meta = b.brief(p)
    assert bp == v2 / "r0001-1r.brief.json" and meta["shape_id"] == B and meta["route"].startswith("derived record of study")
    br = json.loads(bp.read_text(encoding="utf-8"))
    assert br["apartment_type"] == "1r" and br["id"] == "r0001-1r" and len(br["outline"]["rows"]) == 6
    assert {e["kind"] for e in br["edges"]} == {"facade", "core", "party"} and br["entrance_wall"]
    assert sorted(str(x) for x in (h / "scratch" / "archive_refill").rglob("*")) == before   # nothing written into the stage


def test_a_staged_arrangement_outside_the_catalogue_without_a_pair_is_refused(tmp_path):
    h = _home(tmp_path)
    (h / "scratch/archive_refill/designed" / X / ("2" * 64) / "provenance.json").write_text("{}", encoding="utf-8")
    b = BT.Batch(h, _args(shapes=str(h / "scratch/study/shapes.json")))
    with pytest.raises(ValueError, match="name no single pair"):
        b.designed()
