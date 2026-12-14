"""H216: the unfit list covers every arrangement of the study, so one pair can have several impossible rows (the row of
before and the arrangements added later); the list is redone on a list that relist made before (H214's)."""
from __future__ import annotations

from stc import config  # rebuild R1

import sys
from pathlib import Path

from stc.archive import refill as RF

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
import kept_floors as KF  # noqa: E402

SET = "furnisher-8130eaf"


def test_rows_of_one_pair_are_read_as_one_with_every_shape_id():
    u = {"furniture_set": SET, "impossible": [{"pair": "k|2r", "shape_ids": ["a", "b"], "proof": "screen, argument A"},
                                              {"pair": "k|2r", "shape_ids": ["b", "c"], "added_by": "H216"},
                                              {"pair": "j|1r", "shape_ids": ["d"]}], "hard": []}
    out = RF.unfit_of(u, SET)
    assert out["impossible"]["k|2r"]["shape_ids"] == ["a", "b", "c"] and out["impossible"]["k|2r"]["merged_rows"] == 2
    assert out["impossible"]["k|2r"]["proof"] == "screen, argument A" and out["impossible"]["j|1r"]["shape_ids"] == ["d"]
    assert u["impossible"][0]["shape_ids"] == ["a", "b"]                                   # the list itself is not changed
    assert KF.impossible_ids([u]) == {"a", "b", "c", "d"}


def test_relist_on_a_relisted_list_keeps_the_all_floors_flag_and_renews_left_out():
    present = {"pairs": [
        {"pair": "p|1r", "rank": 1, "outline_key": "p", "type": "1r", "occurrences": 100, "in_80": False, "in_80_all_floors": True,
         "left_out": "IN55: old reason"},
        {"pair": "q|2r", "rank": 2, "outline_key": "q", "type": "2r", "occurrences": 80, "in_80": True, "in_80_all_floors": True},
        {"pair": "n|3r", "rank": 3, "outline_key": "n", "type": "3r", "occurrences": 60, "in_80": True, "in_80_all_floors": False, "new_in": "IN55"}]}
    pc = {"p|1r": [100, 90], "q|2r": [80, 2], "n|3r": [60, 1]}
    top = KF.cut80(pc, {"p|1r": 1, "q|2r": 2, "n|3r": 3})
    assert top == ["p|1r"]
    rows = {r["pair"]: r for r in KF.relist(present, pc, top, {}, set())}
    assert rows["p|1r"]["in_80"] and "left_out" not in rows["p|1r"] and rows["p|1r"]["in_80_all_floors"] is True      # back in
    assert not rows["q|2r"]["in_80"] and rows["q|2r"]["in_80_all_floors"] is True and "2 of its 80" in rows["q|2r"]["left_out"]
    assert rows["n|3r"]["in_80_all_floors"] is False and rows["n|3r"]["new_in"] == "IN55" and "1 of its 60" in rows["n|3r"]["left_out"]
