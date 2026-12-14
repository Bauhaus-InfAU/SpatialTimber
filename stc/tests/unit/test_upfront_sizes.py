"""The sizes table and the facade sum of the fast task (H202): generated from the rule set in force and the furniture
table, never typed by hand."""
import copy

import pytest

from stc.floorplan import cells as CE
from stc.floorplan import designfiles as DF
from stc.floorplan import runfolder as RF


def brief(apt: str, facade: int, width: int = 9, depth: int = 16) -> dict:
    return {"id": "t-brief", "apartment_type": apt, "grid_m": 0.625, "outline": {"rows": ["." * width] * depth},
            "edges": [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": facade},
                      {"kind": "party", "side": "S", "line": 0, "from": facade, "to": width},
                      {"kind": "core", "side": "N", "line": depth, "from": 0, "to": width}]}


@pytest.fixture(scope="module")
def files():
    return DF.load(DF.master_dir())


def test_furniture_columns_are_the_table_rows(files):
    u = CE.upfront(files, brief("2r", 9))
    doc = CE.furniture_sizes()
    for r in u["rows"]:
        row = doc["sizes"]["2r"].get(r["type"])
        if row is None:
            assert r["corner"] is None and r["middle"] is None
        else:
            assert r["corner"] == row["corner"]["smallest"]
            assert r["middle"] == row["middle"]["smallest"]


def test_minimum_column_uses_the_size_rules(files):
    u = CE.upfront(files, brief("1r", 6, 6, 14))
    sz = CE.Sizes(__import__("stc.floorplan.tools", fromlist=["x"]).effective_ruleset(files))
    sz.apt = "1r"
    studio = next(r for r in u["rows"] if r["type"] == "Studio")
    assert studio["minimum"] == [list(x) for x in CE.smallest(lambda a, b: sz.meets("Studio", a, b))]
    assert [r["type"] for r in u["rows"]] == sz.types_of(1)


def test_facade_sum_counts_the_window_rooms(files):
    assert CE.upfront(files, brief("2r", 8, 8))["spare_squares"] == 0         # r0009-2r: living room 4 + bedroom 4
    assert CE.upfront(files, brief("2r", 9))["spare_squares"] == 1            # r0011-2r
    u = CE.upfront(files, brief("3r", 12, 12))
    assert u["need_squares"] == 12 and {w["type"] for w in u["window_rooms"]} == {"Living room", "Bedroom", "Children"}
    assert "12 facade squares (S 12)" in u["arithmetic"]


def test_a_changed_furniture_table_changes_the_text(files, monkeypatch):
    doc = copy.deepcopy(CE.furniture_sizes())
    doc["sizes"]["2r"]["Bathroom"]["middle"]["smallest"] = [[3, 3]]
    from stc.floorplan import tools as TL      # H206: the table cached for the set in force (before: "doc", pinned's)
    monkeypatch.setitem(CE._FURNITURE, "doc" if TL.furniture_set_in_use() == "pinned" else f"doc:{TL.furniture_set_in_use()}", doc)
    t = CE.upfront_text(files, brief("2r", 9))
    # H206: the set in force fits the 2-room bathroom of 3 x 4 with the door at the corner (pinned: "3 x 5 or 5 x 3 or 4 x 4")
    assert "| Bathroom | 1 | 3 x 4 | 3 x 4 or 5 x 3 | 3 x 3 |" in t


def test_the_fast_task_carries_the_table_and_the_standard_task_does_not(files):
    b = brief("2r", 9)
    fast = RF.designer_prompt("V1", "new", files, b, 5, prompt="fast")
    assert "## Room sizes the tools accept" in fast and "Do this sum first" in fast
    std = RF.designer_prompt("V1", "new", files, b, 5)
    assert "## Room sizes the tools accept" not in std
