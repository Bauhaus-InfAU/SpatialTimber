"""Test helper (H004): hand-made measure dicts in the record layout of `src/stc/evals/measures/paths.json`.

`apartment_2r()` is the 2r apartment of `_rules_e12.py` layout "valid" (12 x 10 grids): living room l (42 cells), open
kitchen zone k (20), corridor h (12, entered from the entrance), bathroom t (18), bedroom b (28); every rule of the
release rule sets passes on it. Tests change one value and check the rule that reads it.
"""
from __future__ import annotations

import copy

CELL = 0.390625


def room(char, typ, cells, **kw):
    r = {"char": char, "type": typ, "cells": cells, "area_m2": round(cells * CELL, 3), "components": 1, "euler": 1,
         "holes": 0, "pinch_vertices": 0, "simple": True, "corners": 4, "aspect": 1.0, "min_width_grids": 4,
         "narrow_cells": [0] * 9, "facade_grids": 4, "neighbours": {}, "max_shared_run_by_type": {}, "n_doors": 1}
    r.update(kw)
    return r


def door(room_, from_, origin="inferred", kind="interior", form="point", **kw):
    d = {"kind": kind, "origin": origin, "form": form, "room": room_, "from": from_, "known": True,
         "target_type": None, "from_type": None, "n_entries": 1, "n_sides": None, "on_shared_run": True, "run_grids": 4,
         "end_distance_grids": 2.0, "sides_on_grid": None, "sides_consecutive_collinear": None, "sides_on_shared_wall": None,
         "replaces_invalid_designed": False}
    d.update(kw)
    return d


def _types(rooms):
    return {r["char"]: r["type"] for r in rooms}


def finish(m):
    """Fill derived fields (types of doors, max_shared_run_by_type, room_types) from the rooms."""
    rooms = m["rooms"]
    typ = _types(rooms)
    for r in rooms:
        by = {}
        for o, run in r["neighbours"].items():
            if o in typ:
                by[typ[o]] = max(by.get(typ[o], 0), run)
        r["max_shared_run_by_type"] = by
    for k, d in enumerate(m["doors"]):
        d["index"] = k
        if d["kind"] == "interior":
            d["target_type"] = typ.get(d["room"]) if d.get("known", True) else None
            d["from_type"] = typ.get(d["from"]) if d.get("known", True) else None
    apt = m["apartment"]
    apt["room_types"] = [r["type"] for r in sorted(rooms, key=lambda r: r["char"])]
    apt["open_kitchen"] = "Kitchen" not in apt["room_types"]
    e = apt.get("entrance_room")
    apt["entrance_room_type"] = typ.get(e) if e is not None else None
    return m


def apartment_2r() -> dict:
    rooms = [
        room("b", "Bedroom", 28, aspect=7 / 4, facade_grids=4, neighbours={"h": 4}),
        room("h", "Corridor", 12, aspect=3.0, min_width_grids=2, narrow_cells=[0, 0, 0, 12, 12, 12, 12, 12, 12], facade_grids=0,
             neighbours={"b": 4, "l": 2, "k": 2, "t": 6}),
        room("k", "Open kitchen", 20, aspect=5 / 4, facade_grids=5, neighbours={"l": 4, "h": 2, "t": 3}, n_doors=0),
        room("l", "Living room", 42, aspect=7 / 6, facade_grids=13, neighbours={"h": 2, "k": 4}),
        room("t", "Bathroom", 18, aspect=2.0, min_width_grids=3, narrow_cells=[0, 0, 0, 0, 18, 18, 18, 18, 18], facade_grids=0,
             neighbours={"h": 6, "k": 3}),
    ]
    doors = [door("h", "entrance", origin="app", kind="entrance", form="sides", n_entries=2, n_sides=2),
             door("b", "h"), door("l", "h", run_grids=2, end_distance_grids=1.0), door("t", "h", run_grids=6, end_distance_grids=3.0)]
    apt = {"type": "2r", "entrance_room": "h", "entrance_source": "app", "entrance_entries": 0,
           "entrance_on_grid": None, "entrance_on_outline": None, "entrance_on_door_wall": None, "entrance_consecutive": None,
           "entrance_same_room": None, "entrance_one_room_owns_cells": None,
           "rooms_6_corners": 0, "rooms_over_6_corners": 0, "rooms_over_4_corners": 0, "strict_r4": True, "structure_ok": True,
           "furnisher": {"score": 95.0, "complete": True, "error": None, "incomplete_rooms": 0}}
    m = {"parse": {"ok": True, "errors": []}, "rooms": rooms, "doors": doors, "pairs": [], "apartment": apt,
         "occurrence": {"time": "2026-10-10T10:00:00"}, "placement": {"sym": "id", "context": "exact", "source": "T029",
                                                                      "design_label": "T029 test V1"}}
    return finish(m)


def get_room(m, char):
    return next(r for r in m["rooms"] if r["char"] == char)


def with_room(m, char, **kw):
    m = copy.deepcopy(m)
    get_room(m, char).update(kw)
    return finish(m)


def with_apartment(m, **kw):
    m = copy.deepcopy(m)
    m["apartment"].update(kw)
    return finish(m)
