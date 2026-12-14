"""The shaft analysis (H312, R48, IN84; `stc.evals.shafts`): hand-made buildings whose answer is known, and the speed on
a made-up building of the test building's size (21 apartments on 3 storeys).

The hand-made building: 20 x 10 m, two apartments per storey on two storeys, the party wall at x = 10. Each apartment
has a bathroom against the party wall (its WC beside the wall); apartment A also has a kitchen in its far corner, 9 m
from the bathroom. On the upper storey A's WC stands 1 m further from the wall. Known answer: one shaft on the party wall
for all four bathrooms (the offset WC still within its soft reach of 2.5 m), and one shaft for the two kitchens, which
stand above each other: 2 shafts, every appliance within its soft reach. On its own (no sharing) A needs 2 shafts (its
kitchen is 9 m from its bathroom) and B 1, so 6 for the four apartments against the building's 2.
"""
from __future__ import annotations

import time

import pytest

from stc.evals import shafts as SH


def rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def apt(aid, x0, x1, rooms, appliances, known=True):
    return {"id": aid, "rings": [rect(x0, 0, x1, 10)], "known": known,
            "rooms": [{"key": k, "type": t, "name": t, "rings": [r]} for k, t, r in rooms],
            "appliances": [{"kind": kd, "room": rm, "box": b} for kd, rm, b in appliances]}


def storey(n, wc_a=(9.4, 0.5, 10.0, 0.9), kitchen=True, bedroom_over_kitchen=False):
    rooms_a = [("t", "Bathroom", rect(8.125, 0, 10, 2.5)), ("l", "Living room", rect(0, 2.5, 10, 10))]
    apps_a = [("wc", "Bathroom", wc_a), ("basin", "Bathroom", (9.4, 1.6, 9.95, 2.0))]
    if kitchen:
        rooms_a.append(("k", "Kitchen", rect(0, 8.125, 2.5, 10)))
        apps_a.append(("sink", "Kitchen", (0.1, 9.4, 1.9, 9.95)))
    if bedroom_over_kitchen:
        rooms_a = [("t", "Bathroom", rect(8.125, 0, 10, 2.5)), ("b", "Bedroom", rect(0, 2.5, 10, 10))]
    rooms_b = [("t", "Bathroom", rect(10, 0, 11.875, 2.5)), ("l", "Living room", rect(10, 2.5, 20, 10))]
    apps_b = [("wc", "Bathroom", (10.0, 0.5, 10.6, 0.9)), ("shower", "Bathroom", (10.9, 1.4, 11.8, 2.4))]
    return {"apartments": [apt(f"F{n}-01", 0, 10, rooms_a, apps_a), apt(f"F{n}-02", 10, 20, rooms_b, apps_b)]}


def building(storeys):
    return {"outline": [rect(0, 0, 20, 10)], "cores": [], "storeys": storeys}


def test_back_to_back_bathrooms_share_a_shaft_and_the_far_kitchen_needs_its_own():
    r = SH.analyse(building([storey(1), storey(2, wc_a=(8.4, 0.5, 9.0, 0.9))]))
    assert r["count"] == 2
    assert r["optimal"] is True
    assert r["beyond_hard"] == 0 and r["beyond_soft"] == 0
    by = {a["apartment"] + " " + a["kind"]: a for a in r["appliances"]}
    wc_shaft = by["F1-01 wc"]["shaft"]
    # the four bathrooms (both apartments, both storeys, the offset WC included) drain into one shaft on the party wall
    assert {by[k]["shaft"] for k in ("F1-01 wc", "F1-02 wc", "F2-01 wc", "F2-02 wc", "F1-02 shower", "F2-02 shower")} == {wc_shaft}
    s = next(x for x in r["shafts"] if x["id"] == wc_shaft)
    assert s["x"] == pytest.approx(10.0)
    assert set(s["apartments"]) == {"F1-01", "F1-02", "F2-01", "F2-02"} and s["storeys"] == [0, 1]
    # the offset WC is 1 m further and still within its soft reach
    assert by["F2-01 wc"]["band"] == "soft" and by["F2-01 wc"]["run"] > by["F1-01 wc"]["run"]
    # the kitchens, 9 m from the bathroom, share a second shaft through both storeys
    k = by["F1-01 sink"]["shaft"]
    assert k != wc_shaft and by["F2-01 sink"]["shaft"] == k
    ks = next(x for x in r["shafts"] if x["id"] == k)
    assert ks["x"] < 3 and ks["y"] > 7 and ks["free"] == []
    # each apartment on its own: A its bathroom and its far kitchen (2), B its bathroom (1); no threshold, no shares
    assert {i: o["count"] for i, o in r["own"].items()} == {"F1-01": 2, "F1-02": 1, "F2-01": 2, "F2-02": 1}
    assert r["own_total"] == 6 and r["apartments"]["F1-01"]["own"] == 2
    assert "share" not in r["apartments"]["F1-01"] and "per_apartment" not in r


def test_a_shaft_serves_only_the_apartments_it_touches():
    # B's WC sits 0.4 m from A's bathroom corner, but A's shaft corners inside A (x < 10) do not touch B: the party
    # wall corner (x = 10) touches both, so still one shaft; moving B's WC 3 m into B keeps it within the hard reach of
    # x = 10 only through B, never through a corner of A alone
    st = storey(1, kitchen=False)
    r = SH.analyse(building([st]))
    assert r["count"] == 1
    s = r["shafts"][0]
    assert s["x"] == pytest.approx(10.0)
    assert set(s["apartments"]) == {"F1-01", "F1-02"}


def test_a_stack_offset_beyond_the_hard_reach_needs_a_second_shaft():
    # the upper A's WC 5 m away from the party wall (beyond the WC's hard reach of 4 m): it cannot share the stack
    r = SH.analyse(building([storey(1, kitchen=False), storey(2, wc_a=(4.4, 0.5, 5.0, 0.9), kitchen=False)]))
    assert r["count"] == 2
    assert r["beyond_hard"] == 0


def _island_kitchen(upper_wall=False):
    # the lower A has a small kitchen in the middle of its living room, its sink reaching 1 m (a test reach): the only
    # positions within reach are on the kitchen's walls; on the upper storey there is no wall there (the middle of the
    # living room), unless `upper_wall` gives the upper A a room with the same outline
    lower = storey(1, kitchen=False)
    a = lower["apartments"][0]
    a["rooms"].append({"key": "k", "type": "Kitchen", "name": "Kitchen", "rings": [rect(3.75, 5.0, 6.25, 7.5)]})
    a["appliances"].append({"kind": "sink", "room": "Kitchen", "box": (4.0, 6.8, 6.0, 7.4)})
    upper = storey(2, kitchen=False)
    if upper_wall:
        upper["apartments"][0]["rooms"].append({"key": "s", "type": "Storage", "name": "Storage", "rings": [rect(3.75, 5.0, 6.25, 7.5)]})
    return building([lower, upper]), {"reach": dict(SH.REACH, sink=(0.5, 1.0))}


def test_in135_a_shaft_through_the_middle_of_a_room_on_another_storey_is_forbidden():
    # IN135 (2026-12-09): every shaft stands at a wall on every storey; the sink's only positions stand in the
    # middle of the upper living room, so no shaft serves it (it is reported beyond reach, never a free-standing stack)
    b, params = _island_kitchen()
    r = SH.analyse(b, params)
    by = {x["apartment"] + " " + x["kind"]: x for x in r["appliances"]}
    assert r["free_standing"] == 0 and all(s["free"] == [] for s in r["shafts"])
    assert by["F1-01 sink"]["band"] == "beyond" and by["F1-01 sink"]["shaft"] is None
    assert r["count"] == 1      # the bathrooms' shaft on the party wall


def test_in135_a_wall_on_the_other_storey_at_that_place_allows_the_shaft():
    b, params = _island_kitchen(upper_wall=True)
    r = SH.analyse(b, params)
    by = {x["apartment"] + " " + x["kind"]: x for x in r["appliances"]}
    k = next(x for x in r["shafts"] if x["id"] == by["F1-01 sink"]["shaft"])
    assert k["free"] == [] and r["free_standing"] == 0 and by["F1-01 sink"]["band"] == "soft"


def test_before_in135_a_free_standing_shaft_was_noted_not_forbidden():
    # the earlier rule, kept as params {"free": "allow"}: the shaft stands at the kitchen's wall and free on the upper storey
    b, params = _island_kitchen()
    r = SH.analyse(b, dict(params, free="allow"))
    by = {x["apartment"] + " " + x["kind"]: x for x in r["appliances"]}
    k = next(x for x in r["shafts"] if x["id"] == by["F1-01 sink"]["shaft"])
    assert k["free"] == [1] and r["free_standing"] == 1
    assert by["F1-01 sink"]["band"] == "soft"


IN84 = {"limit": "hard", "kitchen": "area"}   # the rule before IN114, kept as an option


def _far_counter(with_room, params=None):
    st = storey(1, kitchen=False)
    a = st["apartments"][0]
    a["rooms"] = [("t", "Bathroom", rect(8.125, 0, 10, 2.5)), ("k", "Kitchen", rect(0, 0, 8.125, 2.5)),
                  ("l", "Living room", rect(0, 2.5, 10, 10))]
    a["rooms"] = [{"key": k, "type": t, "name": t, "rings": [g]} for k, t, g in a["rooms"]]
    pieces = [{"room": "Kitchen", "name": "Kitchen", "lines": [{"points": [[0.1, 0.1], [1.9, 0.1], [1.9, 0.6], [0.1, 0.6]]}]}]
    a["appliances"] += SH.appliances_of(pieces, a["rooms"] if with_room else None)
    return SH.analyse(building([st]), params)


def test_in114_the_kitchen_is_its_counter_so_a_far_counter_gets_its_own_shaft():
    # IN114 (T025): the kitchen is measured to the counter the furnisher drew, even when its kitchen room reaches the
    # bathroom: the counter stands 8 m from the party wall, so it needs a shaft of its own; every pipe within soft reach
    r = _far_counter(True)
    sink = next(x for x in r["appliances"] if x["kind"] == "sink")
    assert r["count"] == 2 and sink["band"] == "soft" and sink["run"] < 1.0
    assert r["beyond_soft"] == 0 and r["beyond_hard"] == 0


def test_in84_the_kitchen_is_an_area_so_a_far_counter_shares_the_bathrooms_shaft():
    # the rule before IN114 (params IN84). A's kitchen runs from the facade to its bathroom's wall (x = 8.125); its
    # counter stands at the facade, 8 m from the party wall. As an area the kitchen is 1.875 m from the party-wall shaft:
    # one shaft for all; as the counter alone (no kitchen room given) it needs a shaft of its own
    area, counter = _far_counter(True, IN84), _far_counter(False, IN84)
    sink = next(x for x in area["appliances"] if x["kind"] == "sink")
    assert area["count"] == 1 and sink["area_room"] == "k" and sink["run"] == pytest.approx(1.875)
    assert sink["from"] == [pytest.approx(8.125), sink["at"][1]]
    assert counter["count"] == 2


def test_a_wall_off_the_grid_is_a_position_at_its_own_coordinate():
    # the party wall at x = 9.7 (not on the 0.625 m grid): both bathrooms against it share one shaft standing on it
    st = {"apartments": [
        apt("F1-01", 0, 9.7, [("t", "Bathroom", rect(7.5, 0, 9.7, 2.5))], [("wc", "Bathroom", (9.1, 0.5, 9.7, 0.9))]),
        apt("F1-02", 9.7, 20, [("t", "Bathroom", rect(9.7, 0, 11.875, 2.5))], [("wc", "Bathroom", (9.7, 0.5, 10.3, 0.9))])]}
    r = SH.analyse(building([st]))
    assert r["count"] == 1 and r["shafts"][0]["x"] == pytest.approx(9.7)
    assert set(r["shafts"][0]["apartments"]) == {"F1-01", "F1-02"} and r["own_total"] == 2


def test_each_apartment_on_its_own_matches_analyse_apartment():
    b = building([storey(1), storey(2, wc_a=(8.4, 0.5, 9.0, 0.9))])
    r = SH.analyse(b)
    for st in b["storeys"]:
        for a in st["apartments"]:
            one = SH.analyse_apartment(a)
            assert one["count"] == r["own"][a["id"]]["count"] and one["optimal"] is True


def test_an_apartment_without_an_interior_is_unknown_not_zero():
    st = storey(1)
    st["apartments"][1]["known"] = False
    r = SH.analyse(building([st]))
    assert r["apartments"]["F1-02"]["own"] is None and r["apartments"]["F1-02"]["known"] is False
    assert "F1-02" not in r["own"] and r["own"]["F1-01"]["count"] == 2
    assert r["apartments_known"] == 1 and r["apartments_total"] == 2
    assert all(a["apartment"] == "F1-01" for a in r["appliances"])


def test_no_appliances_gives_no_shafts():
    st = storey(1)
    for a in st["apartments"]:
        a["known"] = False
    r = SH.analyse(building([st]))
    assert r["count"] == 0 and r["own_total"] == 0 and r["own"] == {}


def test_appliances_of_reads_the_furnishers_pieces():
    pcs = [{"room": "Bathroom", "name": "Toilet", "lines": [{"closed": True, "points": [[1, 2], [1.6, 2], [1.6, 2.4], [1, 2.4]]}]},
           {"room": "Bedroom", "name": "Bed", "lines": [{"closed": True, "points": [[0, 0], [1, 0], [1, 2], [0, 2]]}]},
           {"room": "Kitchen", "name": "Kitchen", "lines": [{"closed": True, "points": [[3, 3], [5.4, 3], [5.4, 3.6], [3, 3.6]]}]}]
    a = SH.appliances_of(pcs)
    assert [(x["kind"], x["box"]) for x in a] == [("wc", (1.0, 2.0, 1.6, 2.4)), ("sink", (3.0, 3.0, 5.4, 3.6))]
    assert "area" not in a[1]
    # with the rooms the kitchen takes the room that holds the counter (an open kitchen's own polygon)
    rooms = [{"key": "e", "type": "Open kitchen", "name": "Open kitchen", "rings": [rect(2.5, 2.5, 6.25, 4.375)]},
             {"key": "b", "type": "Living room", "name": "Living room", "rings": [rect(2.5, 4.375, 10, 10)]}]
    a = SH.appliances_of(pcs, rooms)
    assert a[1]["area_room"] == "e" and a[1]["area"] == [[list(p) for p in rect(2.5, 2.5, 6.25, 4.375)]]


def _made_up(n_per=7, storeys=3):
    """21 apartments on 3 storeys, 40 x 13.75 m with a corridor; each with a bathroom (WC, basin, bath) and a kitchen,
    the wet rooms shifted from storey to storey as interiors drawn without shafts in mind are."""
    W = 40 / n_per
    sts = []
    for s in range(storeys):
        apts = []
        for k in range(n_per):
            x0 = round(k * W / 0.625) * 0.625
            x1 = round((k + 1) * W / 0.625) * 0.625
            y0, y1 = (0.0, 6.25) if k % 2 == 0 else (7.5, 13.75)
            shift = 0.625 * ((s + k) % 3)
            bx = x0 + 0.3 + shift
            apps = [("wc", "Bathroom", (bx, y0 + 0.2, bx + 0.6, y0 + 0.6)), ("basin", "Bathroom", (bx + 0.9, y0 + 0.2, bx + 1.4, y0 + 0.6)),
                    ("bath", "Bathroom", (bx, y0 + 1.0, bx + 0.75, y0 + 2.7)), ("sink", "Kitchen", (x1 - 2.6 - shift, y1 - 0.7, x1 - 0.2 - shift, y1 - 0.1))]
            rooms = [("t", "Bathroom", rect(x0, y0, x0 + 2.5, y0 + 3.125)), ("k", "Kitchen", rect(x1 - 3.125, y1 - 2.5, x1, y1)),
                     ("l", "Living room", rect(x0 + 2.5, y0, x1, y1 - 2.5))]
            a = apt(f"F{s + 1}-{k + 1:02d}", x0, x1, rooms, apps)
            a["rings"] = [rect(x0, y0, x1, y1)]
            apts.append(a)
        sts.append({"apartments": apts})
    return {"outline": [rect(0, 0, 40, 13.75)], "cores": [rect(18.75, 6.25, 21.25, 7.5)], "storeys": sts}


def test_made_up_building_of_the_test_buildings_size_is_covered():
    r = SH.analyse(_made_up())
    assert r["apartments_known"] == 21 and r["beyond_hard"] == 0
    assert all(a["shaft"] for a in r["appliances"])
    assert r["lower_bound"] <= r["count"] <= r["own_total"]


@pytest.mark.timing
def test_made_up_building_of_the_test_buildings_size_takes_under_50_ms():
    b = _made_up()
    SH.analyse(b)
    times = []
    for _ in range(7):
        t = time.perf_counter()
        SH.analyse(b)
        times.append(time.perf_counter() - t)
    assert sorted(times)[3] < 0.050, times
