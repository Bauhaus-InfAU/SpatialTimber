"""Unit tests of the measure families furn (F01, F02: the request built from the measures) and qual (Q01 to Q07,
`placement.type_labels`) on hand-made apartments (part 1d, H005). The E12 checker and metrics.py are own code in
`stc.core` since rebuild R3; the Furnisher itself is called once (skipped when the pinned engine is not available)."""
from __future__ import annotations

import json

import pytest

from stc.archive import doors as D
from stc.evals.measures import furn as F
from stc.evals.measures import geom as GM
from stc.evals.measures import qual as Q

G = 0.625
CELL = G * G
W, H = 12, 8
KEY = "0.0,0.0;7.5,0.0;7.5,5.0;0.0,5.0"

# a 2r apartment, rows top first (y = 7 at the top): living room l (north facade) with an Open kitchen zone k, bedroom b
# (north and south facade), bathroom t (south facade), an L-shaped hall h (south facade at x 4 to 7)
GRID = ["llllllkkbbbb",
        "llllllkkbbbb",
        "llllllkkbbbb",
        "hhhhhhhhbbbb",
        "hhhhhhhhbbbb",
        "tttthhhhbbbb",
        "tttthhhhbbbb",
        "tttthhhhbbbb"]
LEGEND = {"l": "Living room", "k": "Open kitchen", "b": "Bedroom", "t": "Bathroom", "h": "Corridor"}
DOORS = [{"room": "l", "from": "h", "at": [3, 5]}, {"room": "b", "from": "h", "at": [8, 2]}, {"room": "t", "from": "h", "at": [4, 1.5]}]


def shape(flags=None):
    """S and N facade, W corridor (the app door on (0,3) and (0,4) W), E party."""
    flags = flags or {"S": "facade", "N": "facade", "W": "corridor", "E": "party"}
    cells = [(i, j) for i in range(W) for j in range(H)]
    sides = []
    for (i, j) in cells:
        for sd, nb in (("S", (i, j - 1)), ("N", (i, j + 1)), ("W", (i - 1, j)), ("E", (i + 1, j))):
            if 0 <= nb[0] < W and 0 <= nb[1] < H:
                continue
            sides.append({"cell": [i, j], "side": sd, "flag": flags[sd], "door": sd == "W" and j in (3, 4)})
    return {"shape_id": "test-2r", "outline_key": KEY, "type": "2r", "W": W, "H": H, "cells": [list(c) for c in cells],
            "sides": sides, "app_door": {"sides": [[0, 3, "W"], [0, 4, "W"]], "a_m": [0.0, 3 * G], "b_m": [0.0, 5 * G]},
            "door_wall": None}


def doc(doors=DOORS, grid=GRID, legend=LEGEND):
    return {"hash": "test", "W": W, "H": H, "malformed": False, "doors_known": True, "layout_hash": "x", "format": 1,
            "outline_key": KEY, "apt_type": "2r", "room_types": {}, "layout": {"grid": grid, "legend": legend, "doors": doors}}


def g_of(d=None, sh=None):
    return GM.measure(d or doc(), sh or shape(), "id")


def q_of(d=None, sh=None):
    d, sh = d or doc(), sh or shape()
    return Q.measure(d, sh, "id", GM.measure(d, sh, "id"))


# ---- furn: the request -----------------------------------------------------------------------------------------------

def test_request_from_the_measures():
    g = g_of()
    res, nc = F.furnisher_input(doc(), shape(), "id", g)
    assert nc == {} and list(res["rooms"]) == ["b", "h", "k", "l", "t"]          # char order, as check.analyse
    req = F.request_of(res, "2r")
    assert req["aptType"] == 2
    assert [r["name"] for r in req["rooms"]] == ["Bedroom", "Kitchen", "Living room", "Bathroom"]   # no Corridor
    b = req["rooms"][0]
    assert b["polygon"] == [[5.0, 0.0], [7.5, 0.0], [7.5, 5.0], [5.0, 5.0]] and b["area"] == 32 * CELL and b["subtype"] == "Bedroom"
    assert b["windows"] == [[6.25, 0.0], [6.25, 5.0]]                              # wm1: the midpoint of each facade run
    # door points in char order: b, the entrance of h (app door midpoint), the zone k (its run with l), l, t
    assert req["doors"] == [[5.0, 1.25], [0.0, 2.5], [3.75, 4.0625], [1.875, 3.125], [2.5, 0.9375]]


def test_request_equals_what_check_furnish_layout_sends(monkeypatch):
    T = D.Toolkit.get()
    sent = []

    def fake(req):
        sent.append(json.loads(json.dumps(req)))
        return {"rooms": [{"name": r["name"], "score": 80.0, "steps": [{"furnitureName": "x", "optionCount": 1}]} for r in req["rooms"]]}

    monkeypatch.setattr(T.C.furnish, "furnish_one_with_geometry", fake)
    g = g_of()
    res, _ = F.furnisher_input(doc(), shape(), "id", g)
    rep, _raw = T.C.furnish_layout(D.shape_ctx(shape()), res)
    assert sent == [json.loads(json.dumps(F.request_of(res, "2r")))]
    assert rep["score"] == 80.0 and rep["complete"] is True


def test_room_without_door_enters_the_request_without_one():
    d = doc(doors=[x for x in DOORS if x["room"] != "t"])
    g = g_of(d)
    res, _ = F.furnisher_input(d, shape(), "id", g)
    req = F.request_of(res, "2r")
    assert len(req["doors"]) == 4 and [2.5, 0.9375] not in req["doors"]
    rep = {"error": None, "score": 70.0, "complete": False,
           "rooms": [{"char": c, "type": t, "area_m2": 1.0, "score": 70.0, "steps": [["x", 1 if c != "t" else 0]], "ok": c != "t",
                      "error": None, "warnings": []} for c, t in (("b", "Bedroom"), ("k", "Open kitchen"), ("l", "Living room"), ("t", "Bathroom"))]}
    rec = F.record_from_report({"pl_id": "p"}, g, res, {}, req, F.request_sha256(req), rep)
    assert rec["request"]["rooms_without_door"] == ["t"] and rec["request"]["rooms_not_furnished"] == ["h"]
    a = rec["apartment"]["furnisher"]
    assert a == {"score": 70.0, "complete": False, "error": None, "incomplete_rooms": 1, "n_rooms": 4}
    rooms = {r["char"]: r["furnisher"] for r in rec["rooms"]}
    assert rooms["h"] is None                                                       # corridor: null by definition
    assert rooms["t"]["complete"] is False and rooms["t"]["missing_steps"] == ["x"] and rooms["k"]["name"] == "Kitchen"


def test_furnisher_error_and_not_computable():
    g = g_of()
    res, _ = F.furnisher_input(doc(), shape(), "id", g)
    req = F.request_of(res, "2r")
    rec = F.record_from_report({"pl_id": "p"}, g, res, {}, req, "s", {"error": "boom", "rooms": [], "score": 0.0, "complete": False})
    assert rec["apartment"]["furnisher"] == {"score": 0.0, "complete": False, "error": "boom", "incomplete_rooms": None, "n_rooms": 0}
    # a room that is not simple (one hall cell cut off in the living room's corner) gives no Furnisher result
    grid = list(GRID)
    grid[0] = "hlllllkkbbbb"
    d2 = doc(grid=grid)
    g2 = g_of(d2)
    assert not g2["apartment"]["structure_ok"]
    res2, nc2 = F.furnisher_input(d2, shape(), "id", g2)
    assert res2 is None and "not simple" in nc2["apartment.furnisher"]
    rec2 = F.record_from_report({"pl_id": "p"}, g2, None, nc2, None, None, None)
    assert rec2["computable"] is False and rec2["apartment"]["furnisher"] is None and all(r["furnisher"] is None for r in rec2["rooms"])
    # a parse failure
    d3 = doc(grid=["#" + r[1:] for r in GRID])
    g3 = g_of(d3)
    assert F.furnisher_input(d3, shape(), "id", g3) == (None, {"apartment.furnisher": "parse", "room.furnisher": "parse"})


def test_request_sha_is_canonical():
    g = g_of()
    res, _ = F.furnisher_input(doc(), shape(), "id", g)
    req = F.request_of(res, "2r")
    shuffled = json.loads(json.dumps(req, sort_keys=False))
    assert F.request_sha256(req) == F.request_sha256(shuffled) and len(F.request_sha256(req)) == 64


def test_cache_roundtrip(monkeypatch, tmp_path):
    monkeypatch.setattr(F, "cache_dir", lambda: tmp_path)
    monkeypatch.setattr(F, "engine", lambda: {"dist": {}, "node": "v", "engine_id": "e"})
    assert F.cache_get("ab" * 32) is None
    F.cache_put("ab" * 32, {"rooms": []}, {"score": 1.0}, 0.1)
    assert F.cache_get("ab" * 32) == {"score": 1.0}
    (tmp_path / "ab" / f"{'ab' * 32}.json").write_bytes(b"{broken")
    assert F.cache_get("ab" * 32) is None


def test_attach_furn():
    g = g_of()
    res, _ = F.furnisher_input(doc(), shape(), "id", g)
    rep = {"error": None, "score": 95.0, "complete": True,
           "rooms": [{"char": c, "type": t, "area_m2": 1.0, "score": 95.0, "steps": [["x", 2]], "ok": True, "error": None, "warnings": []}
                     for c, t in (("b", "Bedroom"), ("k", "Open kitchen"), ("l", "Living room"), ("t", "Bathroom"))]}
    rec = F.record_from_report({"pl_id": "p"}, g, res, {}, F.request_of(res, "2r"), "s", rep)
    m = F.attach(json.loads(json.dumps(g)), rec)
    assert m["apartment"]["furnisher"]["score"] == 95.0
    assert {r["char"]: (r["furnisher"] or {}).get("score") for r in m["rooms"]} == {"b": 95.0, "h": None, "k": 95.0, "l": 95.0, "t": 95.0}


def test_one_real_furnisher_call():
    try:
        F.engine()
    except F.FurnisherError as e:
        pytest.skip(str(e))
    g = g_of()
    res, _ = F.furnisher_input(doc(), shape(), "id", g)
    rep = F.call(shape(), res)
    assert rep["error"] is None and [r["char"] for r in rep["rooms"]] == ["b", "k", "l", "t"]
    assert 0 <= rep["score"] <= 100 and isinstance(rep["complete"], bool)
    rec = F.record_from_report({"pl_id": "p"}, g, res, {}, F.request_of(res, "2r"), "s", rep)
    assert rec["apartment"]["furnisher"]["n_rooms"] == 4


# ---- qual ------------------------------------------------------------------------------------------------------------

def rooms_of(q):
    return {r["char"]: r for r in q["rooms"]}


def test_q01_hall_share():
    a = q_of()["apartment"]
    assert a["hall_cells"] == 28 and a["hall_area_m2"] == 28 * CELL and a["hall_share"] == 28 / 96


def test_q02_zoning_and_q03_privacy():
    q = q_of()
    a, r = q["apartment"], rooms_of(q)
    assert a["n_sleep_rooms"] == 1 and a["zoning_clean"] is True and a["sleep_paths"] == {"b": "entrance>h>b"}
    assert a["rooms_entered_through_habitable"] == [] and a["open_kitchen_merged_into"] == {"k": "l"}
    assert {c: x["door_depth"] for c, x in r.items()} == {"b": 2, "h": 1, "k": 2, "l": 2, "t": 2}
    p = a["privacy"]
    assert p["entrance_room"] == "h" and p["living_depth"] == 2 and p["bedroom_depths"] == {"b": 2} and p["privacy_gradient"] is False
    # the bedroom entered through the living room (no kitchen zone, the living room spans x 0 to 7): not clean, depth 3
    grid = [row.replace("k", "l") for row in GRID]
    q2 = q_of(doc(doors=[{"room": "l", "from": "h", "at": [3, 5]}, {"room": "b", "from": "l", "at": [8, 6.5]},
                         {"room": "t", "from": "h", "at": [4, 1.5]}], grid=grid,
                  legend={k: v for k, v in LEGEND.items() if k != "k"}))
    a2 = q2["apartment"]
    assert a2["zoning_clean"] is False and a2["sleep_paths"] == {"b": "entrance>h>l>b"}
    assert a2["rooms_entered_through_habitable"] == ["b"] and rooms_of(q2)["b"]["door_depth"] == 3
    assert a2["privacy"]["privacy_gradient"] is True
    # a sleeping room not reached
    q3 = q_of(doc(doors=[x for x in DOORS if x["room"] != "b"]))
    assert q3["apartment"]["zoning_clean"] is False and q3["apartment"]["sleep_paths"]["b"] == "entrance>b (unreachable)"
    assert rooms_of(q3)["b"]["door_depth"] is None and q3["apartment"]["privacy"]["unreachable_rooms"] == ["b"]


def test_q04_cross_ventilation():
    a = q_of()["apartment"]
    assert a["xvent_directions"] == ["S", "N"] and a["xvent_axes"] == ["-y", "+y"] and a["xvent_kind"] == "through"
    a1 = q_of(sh=shape({"S": "facade", "N": "party", "W": "corridor", "E": "party"}))["apartment"]
    assert a1["xvent_directions"] == ["S"] and a1["xvent_kind"] == "single"
    a2 = q_of(sh=shape({"S": "facade", "N": "party", "W": "corridor", "E": "facade"}))["apartment"]
    assert a2["xvent_directions"] == ["S", "E"] and a2["xvent_kind"] == "corner" and a2["xvent_n_directions"] == 2
    a0 = q_of(sh=shape({"S": "party", "N": "party", "W": "corridor", "E": "party"}))["apartment"]
    assert a0["xvent_directions"] == [] and a0["xvent_kind"] == "none"


def test_q05_daylight_distances():
    q = q_of()
    r, a = rooms_of(q), q["apartment"]
    # living room with its Open kitchen zone: windows on the north facade above every cell
    assert r["l"]["daylight_kind"] == "habitable" and r["l"]["daylight_merged"] == ["k"] and r["l"]["daylight_cells"] == 24
    assert r["l"]["daylight_distances_cm"] == [31.25] * 8 + [93.75] * 8 + [156.25] * 8
    assert r["k"]["daylight_kind"] is None and r["k"]["merged_into"] == "l"          # merged: no space of its own
    assert r["t"]["daylight_kind"] is None and r["t"]["dark_cells"] is None          # a wet room: no daylight space
    # bedroom with windows north and south
    assert r["b"]["daylight_distances_cm"] == [31.25] * 8 + [93.75] * 8 + [156.25] * 8 + [218.75] * 8
    assert r["b"]["dark_cells"][:5] == [32, 24, 16, 8, 0] and r["b"]["daylight_max_dist_cm"] == 218.75
    # hall: every facade run is a window (south, x 4 to 8 grids); the 20 cells above it see it straight down. In the arm
    # x 0..3, y 3..4 the bathroom blocks the view: only (3,3), (3,4) and (2,4) see window points past the corner (4,3)
    # (metrics.visible_distance samples each sight line every G/8, so a line that grazes the corner can count as
    # visible: its values are compared with a direct call on the hall's cells and window); the other 5 cells see none
    h = r["h"]
    M = Q.metrics()
    hall_cells = [(i, j) for i in range(8) for j in (3, 4)] + [(i, j) for i in range(4, 8) for j in range(3)]
    direct = M.visible_distance(hall_cells, [((4 * G, 0.0), (8 * G, 0.0))])
    corner = sorted(round(direct[c] * 100, 2) for c in ((3, 3), (3, 4), (2, 4)))
    assert all(direct[c] == float("inf") for c in ((0, 3), (1, 3), (2, 3), (0, 4), (1, 4)))
    # (3,4) exactly sqrt(1.5^2 + 4.5^2) G; the others between the unobstructed nearest point and the exact sight line
    assert corner[0] == 296.46 and all(220 < v <= 397.75 for v in corner)
    assert h["daylight_kind"] == "hall" and h["daylight_no_window_cells"] == 5
    assert h["daylight_distances_cm"] == [31.25] * 4 + [93.75] * 4 + [156.25] * 4 + [218.75] * 4 + [281.25] * 4 + corner + [None] * 5
    assert h["dark_cells"][4] == 12 and h["dark_cells"][6] == 5 + sum(1 for v in corner if v > 375)
    # apartment: habitable spaces l+k (24) and b (32)
    assert a["daylight_habitable_cells"] == 56
    assert a["dark_area_m2"][3] == 8 * CELL and a["rooms_with_dark_area"][3] == 1 and a["rooms_with_dark_area"][2] == 2
    assert a["dark_area_m2"][6] == 0.0 and a["dark_share"][3] == 8 * CELL / (56 * CELL)
    assert len(a["dark_area_m2"]) == len(a["dark_share"]) == len(a["rooms_with_dark_area"]) == Q.K_MAX + 1


def test_q05_dark_cells_from_stored_cm():
    assert Q.dark_cells([31.25, 375.0, 375.01, None]) [:7] == [4, 3, 3, 3, 3, 3, 2]
    assert Q.dark_cells([]) == [0] * (Q.K_MAX + 1)


def test_q06_wet_rooms_and_q07_hall():
    a = q_of()["apartment"]
    assert a["n_wet_rooms"] == 1 and a["wet_rooms_with_facade"] == 1 and a["wet_rooms_all_facade"] is True
    assert a["hall_status"] == "daylit" and a["halls"] == ["h"]
    assert a["hall_area_beyond_m2"][4] == 12 * CELL and a["hall_area_beyond_m2"][6] == rooms_of(q_of())["h"]["dark_cells"][6] * CELL
    a2 = q_of(sh=shape({"S": "party", "N": "facade", "W": "corridor", "E": "party"}))["apartment"]
    assert a2["wet_rooms_with_facade"] == 0 and a2["wet_rooms_all_facade"] is False and a2["hall_status"] == "dark"
    assert a2["hall_area_beyond_m2"][0] == 28 * CELL                                  # a hall without facade: no window
    grid = [row.replace("h", "l") for row in GRID]
    a3 = q_of(doc(doors=[{"room": "b", "from": "l", "at": [8, 2]}, {"room": "t", "from": "l", "at": [4, 1.5]}], grid=grid))["apartment"]
    assert a3["hall_status"] == "none" and a3["hall_cells"] == 0 and a3["hall_area_beyond_m2"] == [0.0] * (Q.K_MAX + 1)


def test_type_labels_equal_check_labels_of():
    q = q_of()
    lab = q["placement"]["type_labels"]
    assert lab == D.Toolkit.get().C.labels_of({"W": W, "H": H}, doc()["layout"])
    assert len(lab) == W * H and lab[0] == "T" and lab[(H - 1) * W] == "L" and lab[W * H - 1] == "B"


def test_parse_failure_is_not_computable():
    d = doc(grid=["#" + r[1:] for r in GRID])
    q = q_of(d)
    assert q["rooms"] == [] and q["apartment"] == {} and q["placement"]["type_labels"] is None
    assert q["not_computable"]["apartment"] == "parse"


def test_attach_qual():
    d, sh = doc(), shape()
    g = GM.measure(d, sh, "id")
    rec = Q.record("p", "h", "h", sh, "id", d, g, "qual@x")
    m = Q.attach(json.loads(json.dumps(g)), rec)
    assert m["apartment"]["hall_status"] == "daylit" and m["apartment"]["area_m2"] == g["apartment"]["area_m2"]
    assert m["placement"]["type_labels"] == rec["placement"]["type_labels"]
    rooms = {r["char"]: r for r in m["rooms"]}
    assert rooms["b"]["dark_cells"][3] == 8 and rooms["h"]["door_depth"] == 1 and rooms["b"]["facade_grids"] == 8


def test_versions_are_stable_and_name_their_family():
    assert Q.version() == Q.version() and Q.version().startswith("qual@")
    p = Q.pins()
    assert p["extra"]["metrics_version"] == "t029-v8-3" and p["extra"]["reads"]["geom"] == GM.version()
    try:
        fp = F.pins()
    except F.FurnisherError as e:
        pytest.skip(str(e))
    assert F.version().startswith("furn@") and fp["extra"]["furnisher"]["dist"][F.CLI_REL] == fp["extra"]["furnisher"]["dist"][F.CLI_REL]
