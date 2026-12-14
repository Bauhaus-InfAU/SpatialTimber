"""The Shafts line in the studio (H312, R48, IN84): the row the `performance` route adds after the brief's lines and the
answer of `performance_overlay` for the line `shafts`, on the test building (`tests/fixtures/test_building/`, 21
apartments on three floors, no interior placed yet): every apartment is unknown, never zero, and no number is shown.
Then the row's words for a building whose answer is known (two storeys of two apartments, `tests/unit/test_shafts.py`):
the building's shafts as the headline beside the sum of each apartment's own, each apartment's own number in the
expanded row, no threshold and no grading."""
from __future__ import annotations

import shutil
from pathlib import Path

from stc.evals import shafts as SH
from stc_studio import perf as PF
from stc_studio import shafts as SHF

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project"


def _project(tmp_path) -> Path:
    p = tmp_path / "project"
    shutil.copytree(FIXTURE, p)
    return p


def test_the_shafts_row_without_interiors_says_so(tmp_path):
    p = _project(tmp_path)
    ans = PF.rows(p, "S1", {"building": True}, queue=False)
    r = ans["rows"][-1]
    assert r["id"] == "shafts" and r["status"] == "tool"
    assert r["headline"] == "no interior placed yet"
    assert r["value"] is None and r["figures"] == []
    assert r["counts"]["apartments"] == 21 and r["counts"]["without_design"] == 21 and r["counts"]["counted"] == 0
    assert r["units"]["values"] == [] and r["target"] is None and r["detail"] is None


def test_the_shafts_overlay_without_interiors(tmp_path):
    p = _project(tmp_path)
    code, ov = PF._performance_overlay({}, {"folder": str(p), "line": "shafts", "scope": {"floor": 2}})
    assert code == 200 and ov["line"] == "shafts" and ov["overlay"] is True
    assert ov["items"] == [] and ov["legend"] == "Shafts: no interior placed yet"
    assert {a["state"] for a in ov["apartments"]} == {"no design"} and all(a["value"] is None for a in ov["apartments"])


def _rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def _known():
    """Two storeys of two apartments (20 x 10 m, the party wall at x = 10): bathrooms back to back on the party wall,
    A's kitchen 9 m away in its far corner. The building needs 2 shafts; on its own A needs 2 and B 1."""
    def apt(aid, x0, x1, rooms, apps):
        return {"id": aid, "rings": [_rect(x0, 0, x1, 10)], "known": True,
                "rooms": [{"key": k, "type": t, "name": t, "rings": [g]} for k, t, g in rooms],
                "appliances": [{"kind": kd, "room": rm, "room_key": "t" if rm == "Bathroom" else "k", "box": b} for kd, rm, b in apps]}
    sts = []
    for n in (1, 2):
        a = apt(f"F{n}-01", 0, 10, [("t", "Bathroom", _rect(8.125, 0, 10, 2.5)), ("k", "Kitchen", _rect(0, 8.125, 2.5, 10))],
                [("wc", "Bathroom", (9.4, 0.5, 10.0, 0.9)), ("sink", "Kitchen", (0.1, 9.4, 1.9, 9.95))])
        b = apt(f"F{n}-02", 10, 20, [("t", "Bathroom", _rect(10, 0, 11.875, 2.5))], [("wc", "Bathroom", (10.0, 0.5, 10.6, 0.9))])
        sts.append({"apartments": [a, b]})
    res = SH.analyse({"outline": [_rect(0, 0, 20, 10)], "cores": [], "storeys": sts})
    res["info"] = {i: {"state": "ok", "design": f"J1/{i}/A", "why": None, "floor": int(i[1]) - 1, "type": None}
                   for i in ("F1-01", "F1-02", "F2-01", "F2-02")}
    return res


def test_the_shafts_row_describes_the_building_and_each_apartment_on_its_own(monkeypatch):
    res = _known()
    monkeypatch.setattr(SHF, "analysis", lambda p, sid, queue=True: res)
    ids = ["F1-01", "F1-02", "F2-01", "F2-02"]
    r = SHF.row(None, "S1", {"kind": "building", "apartments": ids})
    assert r["headline"] == "2 shafts for 4 apartments · 6 if every apartment had its own · optimal"
    assert r["detail"] == "Each apartment on its own, no sharing: F1-01 2 · F1-02 1 · F2-01 2 · F2-02 1 (together 6)."
    assert r["value"] == 2 and r["target"] is None and r["units"]["target"] is None
    # the units are the wet rooms (IN95, H329): each placed by its worst appliance's run against that appliance's reach
    u = r["units"]
    assert (u["unit"], u["units"], u["axis"], [b["upto"] for b in u["bands"]]) == ("wet room", "wet rooms", [0, 3], [1, 2, None])
    assert [(x["apartment"], x["room"]["key"]) for x in u["values"]] == [("F1-01", "k"), ("F1-01", "t"), ("F1-02", "t"),
                                                                         ("F2-01", "k"), ("F2-01", "t"), ("F2-02", "t")]
    assert [x["value"] for x in u["values"]] == [0.0125, 0.0, 0.0, 0.0125, 0.0, 0.0] and not any(x["miss"] for x in u["values"])
    assert u["values"][0]["words"] == "kitchen 0.05 m to S1" and u["values"][1]["words"] == "WC 0 m to S2"
    assert [e["value"] for e in r["per_apartment"]] == [2, 1, 2, 1]
    # part of the building: the building's shafts these apartments use, and their own sum
    one = SHF.row(None, "S1", {"kind": "apartments", "apartments": ["F1-02"]})
    assert one["headline"] == "1 shaft of the building's 2 for 1 apartment · 1 if each had its own"
    ov = SHF.overlay(None, "S1", {"kind": "building", "apartments": ids})
    assert {a["mark"] for a in ov["apartments"]} == {"none"} and ov["target"] is None
    assert ov["legend"] == "Shafts: 2 shafts, 6 if every apartment had its own"
    assert sum(1 for i in ov["items"] if i["draw"] == "node") == 4      # 2 shafts on 2 floors


def test_a_shaft_touching_the_kitchen_says_so_in_words(monkeypatch):
    # 2026-12-04: a shaft at the kitchen's corner has a run of 0 m, so its line has no length; the plan says it
    res = _known()
    a = next(x for x in res["appliances"] if x["at"] is not None)
    a.update(kind="sink", run=0.0, band="soft", **{"from": list(a["at"])})
    monkeypatch.setattr(SHF, "analysis", lambda p, sid, queue=True: res)
    ov = SHF.overlay(None, "S1", {"kind": "building", "apartments": ["F1-01", "F1-02", "F2-01", "F2-02"]})
    words = [i for i in ov["items"] if i["draw"] == "label" and i["text"] == "kitchen at the shaft"]
    assert len(words) == 1 and words[0]["apartment"] == a["apartment"] and words[0]["kind"] == "note"
    zero = sum(1 for x in res["appliances"] if x["at"] is not None and x["run"] is not None and x["run"] < SHF.ZERO_RUN)
    said = [i for i in ov["items"] if i["draw"] == "label" and i["text"].endswith("at the shaft")]
    assert len(said) == zero, "exactly the runs of no length get the words"


def test_a_wet_room_stands_by_its_worst_appliance_against_that_appliances_reach():
    """0 to 1 within the soft reach, 1 to 2 up to the hard one, 2 to 3 beyond it (3 without a shaft); a room counts its
    worst appliance (IN95, H329)."""
    assert SHF.reach_pos({"kind": "wc", "run": 1.25, "band": "soft"}) == 0.5          # WC soft 2.5 m
    assert SHF.reach_pos({"kind": "wc", "run": 3.25, "band": "hard"}) == 1.5          # WC hard 4 m
    assert SHF.reach_pos({"kind": "shower", "run": 6.0, "band": "beyond"}) == 2.2     # shower hard 5 m
    assert SHF.reach_pos({"kind": "sink", "run": None, "band": "beyond"}) == 3.0
    res = {"appliances": [{"apartment": "A", "kind": "wc", "room_key": "b", "room": "Bathroom", "run": 1.0, "band": "soft", "shaft": "S1"},
                          {"apartment": "A", "kind": "shower", "room_key": "b", "room": "Bathroom", "run": 4.5, "band": "hard", "shaft": "S1"},
                          {"apartment": "A", "kind": "sink", "room_key": "k", "room": "Kitchen", "run": None, "band": "beyond", "shaft": None},
                          {"apartment": "B", "kind": "wc", "room_key": "b", "room": "Bathroom", "run": 1.0, "band": "soft", "shaft": "S1"}]}
    us = SHF.wet_units(res, "A", "J1/A/1")
    assert [(x["room"]["key"], x["value"], x["yes"], x["words"]) for x in us] == [
        ("b", 1.5, True, "shower 4.5 m to S1"), ("k", 3.0, True, "kitchen with no shaft within reach")]
