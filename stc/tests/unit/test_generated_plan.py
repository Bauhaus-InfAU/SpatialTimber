"""G1: the layout generator's results turned into studio plans (`stc.floorplan.generated`).

Fixtures: seven recorded results of the layout session's sweep of 2026-12-12 on the test building export and the
engine's masks of two units (`fixtures/generated/sweep1_samples.json`); the briefs of the test building
(`fixtures/test_building`), whose units the sweep was generated for.
"""
from __future__ import annotations

import base64
import copy
import json
from pathlib import Path

import pytest

from stc.floorplan import brief as B
from stc.floorplan import generated as GN
from stc.floorplan import tools as TL

FIX = Path(__file__).resolve().parents[1] / "fixtures"
SAMPLES = json.loads((FIX / "generated" / "sweep1_samples.json").read_text(encoding="utf-8"))
APTS = FIX / "test_building" / "project" / "subdivisions" / "S1" / "apartments"
UNIT_APT = {"f0-161": "F1-01", "f0-163": "F1-03", "f0-164": "F1-04", "f0-165": "F1-05", "f1-189": "F2-01", "f2-311": "F3-04"}


def brief_of(unit: str) -> dict:
    return json.loads((APTS / UNIT_APT[unit] / "brief.json").read_text(encoding="utf-8"))


def sample(name: str) -> tuple[dict, dict]:
    r = SAMPLES["results"][name]
    return brief_of(r["identity"]["unit_id"]), r


def labels(r: dict) -> list[list[int]]:
    return GN.decode_labels(r["labels64"])


def with_labels(r: dict, rows: list[list[int]]) -> dict:
    return dict(r, labels64=base64.b64encode(bytes(v for row in rows for v in row)).decode())


def door_groups(plan: dict) -> dict:
    out = {}
    for d in plan["doors"]:
        out.setdefault((d["room"], d["from"]), []).append(d["at"])
    return out


@pytest.mark.parametrize("unit", ["f0-165", "f0-161"])
def test_frame_maps_the_brief_onto_the_engine_mask(unit):
    """Every cell of the brief lands on one cell of the engine's apartment mask and every mask cell is hit (also for
    F1-01, whose brief is mirrored in the building: sx = -1)."""
    r = next(x for x in SAMPLES["results"].values() if x["identity"]["unit_id"] == unit)
    cm = GN.cell_map(brief_of(unit), r["grid"]["world_to_model"])
    mask = GN.decode_labels(SAMPLES["masks64"][unit])
    want = {(i, j) for i in range(64) for j in range(64) if mask[i][j]}
    assert len(set(cm.values())) == len(cm)
    assert set(cm.values()) == want


def test_one_room_apartment_converts_to_a_readable_plan():
    b, r = sample("ok_1r")
    out = GN.convert(b, r)
    assert out["ok"], out
    plan = out["plan"]
    assert TL.plan_problems(plan) == []
    # living room -> Studio in a 1r; the kitchen shares a straight wall of 2 or more sides with it: an Open kitchen
    assert sorted(plan["legend"].values()) == ["Bathroom", "Corridor", "Open kitchen", "Studio"]
    # the brief's rows with every '.' given a room, '#' where the brief has it
    for row, brow in zip(plan["grid"], b["outline"]["rows"]):
        assert len(row) == len(brow)
        assert all((c == "#") == (bc == "#") for c, bc in zip(row, brow))
    # the entrance: two consecutive sides of the brief's entrance into a hub
    ents = [d for d in plan["doors"] if d["from"] == "entrance"]
    assert len(ents) == 2
    assert plan["legend"][ents[0]["room"]] in GN.HUBS
    _W, _H, cells = B.cells_of(b)
    t_wall = {tuple(B.side_mid(*s)) for s in B.shape_of(b)[0]["door_wall"]["sides"]}
    assert all(tuple(d["at"]) in t_wall for d in ents)
    # every interior door is two side entries (the protocol's 2-cell door)
    groups = door_groups(plan)
    assert all(len(v) == 2 for (rm, fr), v in groups.items() if fr != "entrance")
    assert plan["source"]["kind"] == "generated" and plan["source"]["seed"] == r["seed"]


def test_the_plan_is_read_by_the_studio_checker():
    """The converted plan is measured and judged by the plan rules (not unreadable) under the master files."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import designfiles as DF
    from stc.floorplan import zones as Z
    b, r = sample("ok_1r")
    plan = GN.convert(b, r)["plan"]
    files = DF.load(DF.master_dir())
    facts = TL.facts_of(b, plan, files, Z.load(), furnish=False)
    v = CO.Judge(files).plan_rules(facts)
    assert v is not None and v.get("outcome") != "unreadable", v


def test_storeroom_becomes_the_storage_room_zone_and_bedrooms_split_into_bedroom_and_children():
    b, r = sample("storeroom")
    out = GN.convert(b, r)
    assert out["ok"], out
    leg = out["plan"]["legend"]
    assert list(leg.values()).count(GN.ZONE_STORE) == 1
    assert "Corridor" in leg.values()                  # not merged into the hall
    assert out["rules"]["storeroom_to_zone"] == 1
    # bedrooms: the largest one Bedroom, the others Children
    assert list(leg.values()).count("Bedroom") == 1
    assert out["rules"]["bedroom_to_children"] == list(leg.values()).count("Children") >= 1
    sizes = {ch: sum(row.count(ch) for row in out["plan"]["grid"]) for ch in leg}
    bed = next(ch for ch, t in leg.items() if t == "Bedroom")
    assert all(sizes[bed] >= sizes[ch] for ch, t in leg.items() if t == "Children")
    # the zone has a door
    z = next(ch for ch, t in leg.items() if t == GN.ZONE_STORE)
    assert any(d["room"] == z for d in out["plan"]["doors"])


def test_balcony_inside_the_outline_becomes_a_loggia_with_a_door_from_the_living_room():
    b, r = sample("loggia")
    out = GN.convert(b, r)
    assert out["ok"], out
    leg = out["plan"]["legend"]
    z = next(ch for ch, t in leg.items() if t == GN.ZONE_BALCONY)
    ds = [d for d in out["plan"]["doors"] if d["room"] == z]
    assert len(ds) == 2 and leg[ds[0]["from"]] in GN.ZONE_ENTRY[GN.ZONE_BALCONY]
    assert out["rules"]["balcony_inside_to_loggia"] == 1


def test_balcony_outside_the_outline_is_dropped():
    b, r = sample("ok_1r")
    cm = GN.cell_map(b, r["grid"]["world_to_model"])
    inside = set(cm.values())
    rows = labels(r)
    (r0, c0) = next((i, j) for i in range(64) for j in range(64) if (i, j) not in inside and rows[i][j] == 0)
    rows[r0][c0] = 1
    out = GN.convert(b, with_labels(r, rows))
    assert out["ok"], out
    assert out["rules"]["outside_balcony_cells_dropped"] == 1
    assert out["plan"]["grid"] == GN.convert(b, r)["plan"]["grid"]


def test_specks_go_to_the_room_they_share_most_sides_with():
    b, r = sample("ok_1r")
    base = GN.convert(b, r)["plan"]
    cm = GN.cell_map(b, r["grid"]["world_to_model"])
    rows = labels(r)
    # a cell well inside a room (all four neighbours of its own label) given another label: a 1-cell speck
    for (i, j), (rr, cc) in sorted(cm.items()):
        nb = [cm.get((i + dx, j + dy)) for dx, dy in GN.STEPS]
        if all(n is not None and rows[n[0]][n[1]] == rows[rr][cc] for n in nb) and rows[rr][cc] != 6:
            break
    rows[rr][cc] = 6 if rows[rr][cc] != 6 else 5
    out = GN.convert(b, with_labels(r, rows))
    assert out["ok"], out
    assert out["rules"]["specks"] == r_specks(GN.convert(b, r)) + 1
    assert out["plan"]["grid"] == base["grid"]
    # an unlabelled cell (background inside the outline) the same way
    rows = labels(r)
    rows[rr][cc] = 0
    out = GN.convert(b, with_labels(r, rows))
    assert out["ok"] and out["rules"]["unlabelled_cells"] == 1 and out["plan"]["grid"] == base["grid"]


def r_specks(out: dict) -> int:
    return out["rules"].get("specks", 0)


def test_two_pieces_of_one_label_are_two_rooms():
    """A 9 x 4 block of living room cut by a column of hall: two living rooms (as the engine counts them) and a hall."""
    from collections import Counter
    code_of = {(x, y): (3 if x == 4 else 4) for x in range(9) for y in range(4)}
    n = Counter()
    rooms = GN.rooms_of(code_of, n)
    assert sorted((x["code"], len(x["cells"])) for x in rooms) == [(3, 4), (4, 16), (4, 16)]
    assert n["label_split_into_rooms"] == 1
    # a 3-cell hall column is a speck: it goes to a neighbour, the two living pieces stay two rooms
    code_of = {(x, y): (3 if x == 4 else 4) for x in range(9) for y in range(3)}
    n = Counter()
    rooms = GN.rooms_of(code_of, n)
    assert sorted(len(x["cells"]) for x in rooms) == [12, 15] and n["specks"] == 1 and n["speck_cells"] == 3


def test_an_isolated_speck_is_a_rejection():
    from collections import Counter
    code_of = {(x, 0): 4 for x in range(4)}
    code_of.update({(10, 10): 5})
    with pytest.raises(GN._Reject) as e:
        GN.rooms_of(code_of, Counter())
    assert e.value.code == "speck_isolated"


def test_three_rooms_with_speck():
    b, r = sample("ok_3r_speck")
    out = GN.convert(b, r)
    assert out["ok"], out
    vals = sorted(out["plan"]["legend"].values())
    assert vals.count("Bedroom") == 1 and vals.count("Children") == 1 and "Living room" in vals
    assert out["rules"]["specks"] == 1


def test_no_rooms_is_a_rejection():
    b, r = sample("ok_1r")
    out = GN.convert(b, with_labels(r, [[0] * 64 for _ in range(64)]))
    assert not out["ok"] and out["reason"] == "no_rooms" and out["plan"] is None


def test_unreachable_rooms_are_rejected_with_the_partial_plan():
    b, r = sample("unreachable")
    out = GN.convert(b, r)
    assert not out["ok"] and out["reason"] == "doors_unreachable"
    assert "not reachable" in out["detail"]
    p = out["partial"]
    assert p is not None and any(d["from"] == "entrance" for d in p["doors"])
    assert TL.plan_problems(p) == []


def test_entrance_into_a_kitchen_is_rejected():
    b, r = sample("entrance_not_into_hub")
    out = GN.convert(b, r)
    assert not out["ok"] and out["reason"] == "entrance_not_into_hub" and "Kitchen" in out["detail"]


def test_a_zone_enclosed_by_rooms_is_rejected():
    b, r = sample("zone_enclosed")
    out = GN.convert(b, r)
    assert not out["ok"] and out["reason"] == "zone_enclosed"


def test_bad_inputs():
    b, r = sample("ok_1r")
    assert GN.convert(b, dict(r, labels64="AAAA"))["reason"] == "bad_labels"
    assert GN.convert(b, dict(r, grid={"world_to_model": [[1, 0], [0, 1]]}))["reason"] == "bad_matrix"
    b2 = copy.deepcopy(b)
    b2["extra"].pop("canonical_frame")
    assert GN.convert(b2, r)["reason"] == "no_frame"
    far = copy.deepcopy(r)
    far["grid"]["world_to_model"][0][2] += 100
    assert GN.convert(b, far)["reason"] == "frame_out_of_grid"
    squeezed = copy.deepcopy(r)
    squeezed["grid"]["world_to_model"][0][0] *= 0.5
    squeezed["grid"]["world_to_model"][0][2] *= 0.5
    assert GN.convert(b, squeezed)["reason"] == "frame_not_one_to_one"
    # labels as a nested list work as well as base64
    assert GN.convert(b, dict(r, labels64=labels(r)))["plan"] == GN.convert(b, r)["plan"]


def test_every_reason_code_is_named():
    for code in ("no_frame", "bad_labels", "bad_matrix", "frame_out_of_grid", "frame_not_one_to_one", "speck_isolated", "no_rooms", "no_entrance_wall",
                 "entrance_split", "entrance_not_into_hub", "zone_enclosed", "doors_parse", "doors_unreachable",
                 "door_no_position", "plan_form"):
        assert code in GN.REASONS


# ------------------------------------------------------------------------------------------------ G2: the architect's decisions ---

def test_a_kitchen_on_a_straight_wall_of_two_sides_with_the_living_room_is_an_open_kitchen_without_a_door():
    """2026-12-12: a Kitchen sharing a wall of at least 2 cell sides (1.25 m) with the living room or studio is an
    Open kitchen, which gets no door."""
    from collections import Counter
    legend = {"a": "Living room", "b": "Kitchen"}
    two = ["aaab", "aaab", "aaaa"]                   # b shares 2 straight sides with a (on the line x = 3)
    assert GN.open_kitchens(dict(legend), two) == ["b"]
    lg = dict(legend)
    n = Counter()
    GN.open_kitchens(lg, two, n)
    assert lg["b"] == "Open kitchen" and n["kitchen_to_open"] == 1
    one = ["aaab", "aaaa", "aaaa"]                   # 1 side on x = 3 and 1 on y: no straight 2-side wall
    assert GN.open_kitchens(dict(legend), one) == []
    assert GN.open_kitchens({"a": "Bedroom", "b": "Kitchen"}, two) == []     # only onto a living room or studio
    assert GN.open_kitchens({"a": "Studio", "b": "Kitchen"}, two) == ["b"]
    # in a converted plan: the open kitchen has no door, every other room keeps one
    b, r = sample("ok_1r")
    plan = GN.convert(b, r)["plan"]
    k = next(ch for ch, t in plan["legend"].items() if t == "Open kitchen")
    assert not [d for d in plan["doors"] if d["room"] == k]
    entered = {d["room"] for d in plan["doors"]}
    assert all(ch in entered for ch, t in plan["legend"].items() if t != "Open kitchen")


def test_lenient_doors_make_an_unreachable_layout_a_readable_plan_with_its_broken_access_line():
    """G2: with `lenient_doors`, a room the inference leaves unreached is entered from a reached room that is no hub; the
    plan converts, every room is reached, and the checker names the broken access line instead of a rejection."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import designfiles as DF
    from stc.floorplan import zones as Z
    b, r = sample("unreachable")
    assert GN.convert(b, r)["reason"] == "doors_unreachable"
    out = GN.convert(b, r, lenient_doors=True)
    assert out["ok"], out
    assert out["rules"]["doors_fallback"] >= 1
    plan = out["plan"]
    assert TL.plan_problems(plan) == []
    groups = door_groups(plan)
    hubs = {ch for ch, t in plan["legend"].items() if t in GN.HUBS}
    fallback = [(rm, fr) for (rm, fr) in groups if fr != "entrance" and fr not in hubs]
    assert fallback and all(len(groups[k]) == 2 for k in fallback)
    files = DF.load(DF.master_dir())
    facts = TL.facts_of(b, plan, files, Z.load(), furnish=False)
    v = CO.Judge(files).plan_rules(facts)
    assert v is not None and v.get("outcome") == "rejected"
    assert "reach-through-circulation" in {x.get("id") for x in v.get("failed") or []}


def test_bedroom_names_follow_the_rooms_after_a_repair():
    """The largest bedroom is the Bedroom, the others Children's rooms, counted on the rooms as repaired."""
    for name in ("storeroom", "ok_3r_speck"):
        b, r = sample(name)
        plan = GN.convert(b, r, repair=True, lenient_doors=True)["plan"]
        sizes = {ch: sum(row.count(ch) for row in plan["grid"]) for ch in plan["legend"]}
        beds = [ch for ch, t in plan["legend"].items() if t in ("Bedroom", "Children")]
        bed = [ch for ch in beds if plan["legend"][ch] == "Bedroom"]
        assert len(bed) == 1 and all(sizes[bed[0]] >= sizes[ch] for ch in beds)
