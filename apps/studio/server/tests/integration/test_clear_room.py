"""The room inside the walls (decision AP49; WALLS_FURNITURE.md 4.2; handover H127) through the tools.

The architect's three designs of their project "Test design studio" that H126 measured, F1-04 (J26-A), F1-05 (J22-A) and F1-06
(J23-A) (copies of the plans: `clear_room_fixtures/`, J22-A in `tests/unit/plan2_fixture.py`; the briefs of J1 in
`zones_fixtures/`, the same outlines), measured and judged by the tools' rule set `base-2026-10-22` with the master
copy's ticks: the furniture of every room as WALLS_FURNITURE.md 3.1 gives it (H126, the same request), the apartment's
score averaged by the rooms' clear floor; the clear areas and widths of 3.5 (`scratch/H126/clear_numbers.py`); the
verdicts this gives. Judged by `base-2026-10-21` (H117, a panel of 0) the same plans give today's furniture. The values
document and the studio's drawing carry the clear floor and the panel; the tools' stamp holds the panel and furn2's
version, so stored values of other tools are measured again; kept furniture of format 1 is not read. One Furnisher run
per plan and rule set (no cache written)."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc import plan2 as P
from stc.evals.measures import furnsets as FS
from stc.floorplan import designfiles as DF
from stc.floorplan import furniture as FU
from stc.floorplan import tools as TL
from stc_studio import designs as DS

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "unit"))
import plan2_fixture as FX  # noqa: E402

HERE = Path(__file__).parent
ZFX = HERE / "zones_fixtures"
CFX = HERE / "clear_room_fixtures"
H117 = "base-2026-10-21"
IN_FORCE = "furnisher-8130eaf"        # the furniture set in force when these numbers were measured (IN47; until 2026-12-20)


def _json(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def _cases() -> dict:
    return {"F1-04": (_json(ZFX / "J1_F1-04.brief.json"), _json(CFX / "F1-04_J26-A.layout.json")),
            "F1-05": (_json(ZFX / "J1_F1-05.brief.json"), FX.J22),
            "F1-06": (_json(ZFX / "J1_F1-06.brief.json"), _json(CFX / "F1-06_J23-A.layout.json"))}


@pytest.fixture(scope="module")
def master():
    return DF.load(DF.master_dir())


@pytest.fixture(scope="module")
def runs(master):
    out = {}
    for apt, (b, p) in _cases().items():
        # H126 measured WALLS_FURNITURE.md 3.1 with the pinned Furnisher: the runs name it (the set in force since IN47,
        # furnisher-8130eaf, furnishes more of these rooms: `runs_in_force` and the test beside)
        out[apt] = {"now": TL.run_measure(b, p, files=master, furniture_set="pinned"),
                    "h117": TL.run_measure(b, p, files=master, ruleset=H117, furniture_set="pinned")}
    return out


@pytest.fixture(scope="module")
def runs_in_force(master):
    return {apt: TL.run_measure(b, p, files=master, furniture_set=IN_FORCE) for apt, (b, p) in _cases().items()}


def _furniture(r: dict) -> tuple:
    m = r["meas"]["m"]
    fa = m["apartment"]["furn2"]
    rooms = {x["type"]: (x["furn2"]["score"], x["furn2"]["missing_steps"]) for x in m["rooms"] if x.get("furn2")}
    return fa["score"], fa["complete"], rooms


def test_the_furniture_of_f1_04_to_f1_06_as_walls_furniture_3_1(runs):
    """WALLS_FURNITURE.md 3.1: F1-04 keeps its living room without a place for the sofa; F1-05 loses the kitchen counter
    (the kitchen 2.35 m inside), F1-06 the washbasin (the bathroom 1.725 m inside); every other room complete. The
    apartment's score is averaged by the rooms' floor inside the walls (84.48, 83.85, 96.14; by the centre-line floor
    of 3.1 84.71, 83.33, 95.84)."""
    got = {apt: _furniture(x["now"]) for apt, x in runs.items()}
    assert got["F1-04"] == (84.48, False, {"Bedroom": (100, []), "Children": (100, []), "Bathroom": (100, []), "Open kitchen": (100, []),
                                           "Living room": (50, ["Sofa"])})
    assert got["F1-05"] == (83.85, False, {"Studio": (100, []), "Bathroom": (100, []), "Kitchen": (0.0, ["Kitchen"])})
    assert got["F1-06"] == (96.14, False, {"Studio": (100, []), "Bathroom": (66.7, ["Sinc"]), "Open kitchen": (100, [])})
    for apt, x in runs.items():
        assert x["now"]["meas"]["panel_m"] == 0.15 and x["now"]["meas"]["frec"]["request"]["panel_m"] == 0.15, apt


def test_the_same_plans_under_the_furniture_set_in_force(master, runs_in_force):
    """The three plans under the set in force, furnisher-8130eaf (IN47; measured 2026-11-24, H212), beside H126's pinned
    numbers above: F1-05's kitchen takes the 2.20 m counter (fallback kitchen-220, 98) and F1-06's bathroom the bathtub
    1.60 m (fallback bathtub-160, 98), so both are furnished (99.68, 99.77); F1-04's living room still has no place for
    the sofa. Verdicts with the master's files of today: F1-04 valid, not at the target (D1a); F1-05 not valid (KOPEN,
    and D1a with it); F1-06 valid and at the target."""
    got = {apt: _furniture(x) for apt, x in runs_in_force.items()}
    assert got["F1-04"] == (84.48, False, {"Bedroom": (100, []), "Children": (100, []), "Bathroom": (100, []), "Open kitchen": (100, []),
                                           "Living room": (50, ["Sofa"])})
    assert got["F1-05"] == (99.68, True, {"Studio": (100, []), "Bathroom": (100, []), "Kitchen": (98, [])})
    assert got["F1-06"] == (99.77, True, {"Studio": (100, []), "Bathroom": (98, []), "Open kitchen": (100, [])})
    fb = {apt: {x["type"]: (x["furn2"].get("fallback") or {}).get("id") for x in r["meas"]["m"]["rooms"] if x.get("furn2") and x["furn2"].get("fallback")}
          for apt, r in runs_in_force.items()}
    assert fb == {"F1-04": {}, "F1-05": {"Kitchen": "kitchen-220"}, "F1-06": {"Bathroom": "bathtub-160"}}
    want = {"F1-04": (True, False, ["D1a"]), "F1-05": (False, False, ["D1a", "KOPEN"]), "F1-06": (True, True, [])}
    for apt, (b, p) in _cases().items():
        with FS.use(IN_FORCE):
            c = TL.check_plan(b, p, master, run=runs_in_force[apt])
        assert c["ruleset"].endswith(f"@{IN_FORCE}"), apt
        assert (c["valid"], c["target"], sorted(k for k, v in c["rules"].items() if v == "fail")) == want[apt], apt


def test_judged_by_the_rule_set_of_h117_the_same_plans_are_furnished_as_today(runs):
    got = {apt: _furniture(x["h117"])[:2] for apt, x in runs.items()}
    assert got == {"F1-04": (84.71, False), "F1-05": (100.0, True), "F1-06": (100.0, True)}
    for apt, x in runs.items():
        assert x["h117"]["meas"]["panel_m"] == 0 and x["h117"]["ruleset"]["ruleset"].startswith(H117 + "+"), apt


def test_the_clear_areas_and_widths_of_walls_furniture_3_5(runs):
    """`scratch/H126/clear_numbers.py` (areas to 2 decimals, widths by H126's own method): the same; F1-04 71.1 m2 of
    rooms on the centre lines (with the hall), 65.58 inside the walls."""
    def rooms(apt):
        return {x["type"]: (round(x["clear_area_m2"], 2), x["clear_width_m"]) for x in runs[apt]["now"]["meas"]["p2"]["rooms"]}
    assert rooms("F1-04") == {"Bedroom": (15.21, 3.6), "Children": (12.57, 2.975), "Bathroom": (5.52, 2.35), "Corridor": (8.76, 1.725),
                              "Kitchen": (5.88, 2.425), "Living room": (17.64, 2.425)}
    assert rooms("F1-05") == {"Studio": (23.15, 2.35), "Bathroom": (5.52, 2.35), "Kitchen": (5.52, 2.35)}
    assert rooms("F1-06") == {"Studio": (25.08, 2.35), "Bathroom": (4.05, 1.725), "Kitchen": (5.88, 2.425)}
    assert runs["F1-04"]["now"]["meas"]["p2"]["apartment"]["clear_area_m2"] == 65.58125


def test_the_verdicts_inside_the_walls(master, runs):
    """AP49: lower scores accepted; AP50: the minimums less the wall allowance. The areas (the kitchens of 5.52 and 5.88 m2
    against 5.28 and 5.26) and the widths (rooms 4 grids wide, 2.35 or 2.425 m inside, against 2.35) pass again, as on the
    centre lines; every one of the three fails the furniture (D1a, the target gate), which the allowance does not change
    (the sofa, the kitchen counter, the washbasin); under H117's rule set F1-05 and F1-06 are valid and meet the target,
    F1-04 fails the furniture only.

    The verdicts are judged with today's master files (orchestrator's decision in H227), so they follow today's rules.
    Until H187 (2026-11-22) all three were (False, False, [D1a, F60]) and F1-04 under H117's rule set (False, False):
    - F60 (`furniture-min-score`, every room complete and a score of at least 60, a rule of the valid set) left the
      master by IN29; the furniture is judged by D1a (`furniture-quality-threshold`, at least 90) alone, and D1a is the
      target gate. So F1-04 (84.48, the sofa) and F1-06 (96.14, the washbasin) are valid and miss the target, and F1-04
      under H117's rule set (84.71) is valid too. IN29's own text says a plan between 60 and 90 is "no longer valid";
      the checker makes it not accepted (target False) but valid True: reported in H227, not decided here.
    - KOPEN (`kitchen-off-living-open`, IN38, built in H196): F1-05's kitchen is reached only from the studio and has
      only a door to it, so F1-05 is not valid; it is not in H117's rule set, so its H117 column stays (True, True)."""
    want = {"F1-04": (True, False, ["D1a"]), "F1-05": (False, False, ["D1a", "KOPEN"]), "F1-06": (True, False, ["D1a"])}
    for apt, (b, p) in _cases().items():
        with FS.use("pinned"):          # check_plan takes the set from the switch (it has no furniture_set argument)
            now = TL.check_plan(b, p, master, run=runs[apt]["now"])
            old = TL.check_plan(b, p, master, run=runs[apt]["h117"])
        assert now["ruleset"].startswith(TL.RULESET + "+") and TL.RULESET == "base-2026-10-22", apt
        fails = sorted(k for k, v in now["rules"].items() if v == "fail")
        assert "D1a" in fails and now["target"] is False, apt        # the document's point: the furniture fails in all three
        assert (now["valid"], now["target"], fails) == want[apt], apt
        assert (old["valid"], old["target"]) == ((True, False) if apt == "F1-04" else (True, True)), apt


def test_the_values_carry_the_clear_floor_and_the_stamp_the_panel(master, runs):
    b, p = _cases()["F1-05"]
    v = TL.measure_values(b, p, run=runs["F1-05"]["now"], files=master)
    V = v["values"]
    assert V["net-floor-area"] == {"area_m2": 34.1925, "cells": 96, "panel_m": 0.15}
    assert sorted(V["room-area"]["rooms"].values()) == [5.522, 5.522, 23.148] and V["room-area"]["apartment_m2"] == round(34.1925, 3)
    assert all(x["clear_width_m"] == 2.35 for x in V["room-width"].values())
    assert v["computed_with"]["panel_m"] == 0.15 and v["computed_with"]["ruleset"] == "base-2026-10-22"
    s = v["stamp"]
    assert s["panel_m"] == P.PANEL_M and (s["furn2"].startswith("furn2@") or s["furn2"].startswith("unavailable"))
    body = {k: x for k, x in s.items() if k != "id"}
    assert s["id"] == hashlib.sha256(json.dumps(body, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    for k, other in (("panel_m", 0.0), ("furn2", "furn2@older")):           # another panel or furn2: another stamp, measured again
        assert hashlib.sha256(json.dumps(dict(body, **{k: other}), sort_keys=True).encode("utf-8")).hexdigest()[:16] != s["id"]
    # judged by H117's rule set: the cells' floor, as before
    v0 = TL.measure_values(b, p, run=runs["F1-05"]["h117"], files=master)
    assert v0["values"]["net-floor-area"] == {"area_m2": 37.5, "cells": 96} and v0["values"]["room-area"]["apartment_m2"] == 37.5


def test_the_studios_drawing_and_kept_furniture(tmp_path):
    b, p = _cases()["F1-05"]
    d = DS.drawing_m2(b, p)
    assert d["placed"] and d["panel_m"] == 0.15
    assert [(r["key"], r["area_m2"], r["cells"]) for r in d["rooms"]] == [("a", 23.1475, 64), ("b", 5.5225, 16), ("c", 5.5225, 16)]
    # a kept file of format 1 (furniture on the centre lines) is not read; the fingerprint holds the panel and the lists
    fp = FU.fingerprint(b, p)
    f = tmp_path / "A.json"
    f.write_text(json.dumps({"format": "stc-floorplan-furniture@1", "fingerprint": fp, "pieces": []}), encoding="utf-8")
    assert FU.FORMAT == "stc-floorplan-furniture@2" and FU._kept(f, fp) is None
    f.write_text(json.dumps({"format": FU.FORMAT, "fingerprint": fp, "pieces": []}), encoding="utf-8")
    assert FU._kept(f, fp) is not None
    assert FU.fingerprint(b, dict(p, open=[{"rooms": ["a", "c"], "at": [4, 1.5]}])) != fp


def test_the_dark_floor_is_qual_s_squares_counted_inside_the_walls(master, runs):
    """`tools.clear_daylight` with every square at its full 0.390625 m2 gives `qual`'s lists exactly; inside the walls the
    same squares weigh less (F1-04: 9.315 m2 beyond 3.75 m instead of 10.55, of 51.30 m2 of habitable floor)."""
    from stc.evals.measures import qual as QM
    r = runs["F1-04"]["now"]
    meas = r["meas"]
    q = QM.measure(meas["drawing"], r["shape"], meas["sym"], meas["g"])["apartment"]
    cm = TL.clear_cell_m2(r)
    whole = TL.clear_daylight(r, {c: 0.390625 for c in cm})
    for k in ("dark_area_m2", "rooms_with_dark_area", "daylight_habitable_area_m2", "hall_area_beyond_m2", "dark_share"):
        assert whole[k] == q[k], k
    c = TL.clear_daylight(r, cm)
    assert c["rooms_with_dark_area"] == q["rooms_with_dark_area"]
    assert all(a <= b for a, b in zip(c["dark_area_m2"], q["dark_area_m2"]))
    assert (c["dark_area_m2"][6], c["daylight_habitable_area_m2"], c["hall_area_beyond_m2"][6]) == (9.315, 51.301875, 8.756875)
    v = TL.measure_values(*_cases()["F1-04"], run=r, files=master)
    assert v["values"]["daylight-depth"]["dark_area_m2"] == 9.315 and v["values"]["hall-share"] == {"hall_area_m2": 8.756875, "share": 0.1335}
    assert v["places"]["dark"]["m2"] == {"a": 1.98, "b": 1.63625, "f": 5.69875} and v["places"]["hall"]["m2"] == {"d": 8.756875}
