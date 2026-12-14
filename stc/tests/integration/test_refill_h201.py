"""H201: the label swap judged by the tools on two archive interiors of H200 (a swap that cures, a swap after which the
bed no longer fits in the new bedroom), and the stage writer (record, files, bytes stable). No model call."""
from __future__ import annotations

import hashlib

import pytest

from stc.archive import refill as RF
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF

CURES = {"shape_id": "35828ca61a8d08f6b14d49aceaa27e87d598b6d35a033554e92403e4bc90c446",
         "plan": {"grid": ["aaaaaabbbbbb"] * 6 + ["ccccddbbbbbb"] * 2 + ["ccccdddddddd"] * 2 + ["eeeeffff####"] * 4 + ["ffffffff####"] * 6,
                  "legend": {"a": "Bedroom", "b": "Children", "c": "Bathroom", "d": "Corridor", "e": "Open kitchen", "f": "Living room"},
                  "doors": [{"room": "a", "from": "d", "at": [4.5, 14]}, {"room": "a", "from": "d", "at": [5.5, 14]},
                            {"room": "b", "from": "d", "at": [6.5, 12]}, {"room": "b", "from": "d", "at": [7.5, 12]},
                            {"room": "c", "from": "d", "at": [4, 10.5]}, {"room": "c", "from": "d", "at": [4, 11.5]},
                            {"room": "f", "from": "d", "at": [6.5, 10]}, {"room": "f", "from": "d", "at": [7.5, 10]},
                            {"room": "d", "from": "entrance", "at": [12, 10.5]}, {"room": "d", "from": "entrance", "at": [12, 11.5]}]}}
BED = {"shape_id": "1fb2263be762265fffa074a9257722cb45b659ffca8a81b5f404750af4f6d735",
       "plan": {"grid": ["aaaaaaaabbbbcccc"] * 3 + ["bbbbbbbbbbbbcccc"] + ["bbbbbbbbbbbbdddd"] * 3 + ["eeeeeebbbbbbdddd"] * 5,
                "legend": {"a": "Open kitchen", "b": "Living room", "c": "Bathroom", "d": "Children", "e": "Bedroom"},
                "doors": [{"room": "c", "from": "b", "at": [12, 10.5]}, {"room": "c", "from": "b", "at": [12, 11.5]},
                          {"room": "d", "from": "b", "at": [12, 0.5]}, {"room": "d", "from": "b", "at": [12, 1.5]},
                          {"room": "e", "from": "b", "at": [2.5, 5]}, {"room": "e", "from": "b", "at": [3.5, 5]},
                          {"room": "a", "from": "entrance", "at": [0.5, 12]}, {"room": "a", "from": "entrance", "at": [1.5, 12]}]}}


@pytest.fixture(scope="module")
def files():
    return DF.load(DF.master_dir())


def test_a_swap_that_cures(files):
    brief = B.from_archive(CURES["shape_id"])
    res, _, _ = RF.judge(brief, CURES["plan"], files)
    assert res["outcome"] == "fails" and "BEDL" in res["rules_failed"]
    q, info = RF.swap_labels(CURES["plan"], res)
    assert info["children_to_bedroom"] == "b" and info["bedroom_to_children"] == "a"
    res2, _, _ = RF.judge(brief, q, files)
    assert res2["outcome"] == "complies", res2["failures"]


def test_a_swap_after_which_the_bed_no_longer_fits(files):
    brief = B.from_archive(BED["shape_id"])
    res, _, _ = RF.judge(brief, BED["plan"], files)
    assert "BEDL" in res["rules_failed"] and res["furniture"]["rooms"]["d"]["complete"] is True
    q, info = RF.swap_labels(BED["plan"], res)
    assert info["children_to_bedroom"] == "d"
    res2, _, _ = RF.judge(brief, q, files)
    assert "BEDL" not in res2["rules_failed"] and res2["outcome"] == "fails"
    d = res2["furniture"]["rooms"]["d"]
    assert d["complete"] is False and "Bed" in (d.get("missing_steps") or [])


def test_the_stage_writer_writes_the_five_files_the_same_bytes_twice(files, tmp_path):
    brief = B.from_archive(CURES["shape_id"])
    res, _, _ = RF.judge(brief, CURES["plan"], files)
    q, _ = RF.swap_labels(CURES["plan"], res)
    res2, run, c = RF.judge(brief, q, files)
    kplan, mirror = RF.to_key_frame(q, brief_key(brief))
    assert mirror == "id"
    sums = []
    for k in range(2):
        d, h = RF.write_stage(tmp_path / f"s{k}", CURES["shape_id"], brief, kplan, brief_key(brief), "3r", res2, run, c,
                              {"made_by": "test"}, title="t")
        assert d.name == h and d.parent.name == CURES["shape_id"]
        sums.append({f: hashlib.sha256((d / f).read_bytes()).hexdigest() for f in RF.STAGE_FILES})
        assert RF.staged(tmp_path / f"s{k}") == {CURES["shape_id"]: [h]}
    assert sums[0] == sums[1]



def brief_key(brief: dict) -> str:
    return "0.0,0.0;5.0,0.0;5.0,6.25;7.5,6.25;7.5,12.5;0.0,12.5"     # the outline key of the shape record of CURES
