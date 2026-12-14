"""Taken over from the research code: `experiments/E10_interior-generator/scripts/rules.py` (sha256 6d7f89216bc80ce32f878ed7f82f1cefe8e06f8dab2ae6466c6be58e4e9b20a3).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: APT_TYPE, CELL_AREA, CODE, ENTRY_INTO_OPEN_KITCHEN, FACADE_MIN_GRIDS, FURNISHER_NAME, HABITABLE, HUBS, KITCHEN_RULE, MAX_AREA_M2, MAX_ASPECT, MAX_WIDTH_GRIDS, MIN_AREA_M2, MIN_WIDTH_GRIDS, OPEN_KITCHEN_EXTRA_M2, OPEN_KITCHEN_MAX_EXTRA_M2, OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS, PROGRAMME, ROOM_TYPES, RULES_TABLE, SHARED_EDGE_MIN_GRIDS, ZONE, cells_max, cells_min, itertools, math, os, programme_fail, programme_variants, rules_markdown, t, v.
"""
from __future__ import annotations

import itertools

import math

import os

from .room_config import CELL_AREA

# Kitchen rule (Martin, 2026-10-02). "zone" (default): an apartment without a separate kitchen draws its open kitchen as
# a zone of its own ("Open kitchen": no wall, no door, no facade requirement, attached to the living room or studio,
# furnished by the Furnisher as a kitchen). "open": the v1 rule, where the open kitchen was only 6 m2 of extra living
# area and was never furnished or checked (a loophole: 79 to 90 % of the furnishable v1 layouts had no kitchen at all).
KITCHEN_RULE = os.environ.get("E10_KITCHEN_RULE", "zone")

ZONE = KITCHEN_RULE == "zone"

ROOM_TYPES = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Bathroom", "WC", "Corridor"] + (["Open kitchen"] if ZONE else [])

HABITABLE = {"Living room", "Studio", "Bedroom", "Children", "Kitchen"}

HUBS = {"Living room", "Studio", "Corridor"}          # rooms through which other rooms are entered

# Furnisher room names (engine-cli core.ts VALID_ROOM_NAMES); the studio is furnished as a living room, the
# corridor is not furnished.
FURNISHER_NAME = {"Living room": "Living room", "Studio": "Living room", "Bedroom": "Bedroom",
                  "Children": "Children", "Kitchen": "Kitchen", "Bathroom": "Bathroom", "WC": "WC",
                  "Corridor": None, "Open kitchen": "Kitchen"}

APT_TYPE = {"1r": 1, "2r": 2, "3r": 3, "4r": 4, "5r": 4}   # Furnisher aptType 1..4 (README: 4 = 4-bed+)

CODE = {"Living room": "L", "Studio": "S", "Bedroom": "B", "Children": "C", "Kitchen": "K", "Bathroom": "T",
        "WC": "W", "Corridor": "H", "Open kitchen": "O"}

# required rooms, optional rooms; bedrooms = type - 1 with one Bedroom (master) and the rest Children rooms
# (Furnisher benchmark F3: children's rooms work from 8 m2, bedrooms from 12 m2; the ticket sets 10 and 8).
PROGRAMME = {
    "1r": {"required": ["Studio", "Bathroom"], "optional": ["Kitchen", "Corridor"]},
    "2r": {"required": ["Living room", "Bedroom", "Bathroom"], "optional": ["Kitchen", "Corridor"]},
    "3r": {"required": ["Living room", "Bedroom", "Children", "Bathroom"], "optional": ["Kitchen", "Corridor"]},
    "4r": {"required": ["Living room", "Bedroom", "Children", "Children", "Bathroom"],
           "optional": ["Kitchen", "WC", "Corridor"]},
    "5r": {"required": ["Living room", "Bedroom", "Children", "Children", "Children", "Bathroom"],
           "optional": ["Kitchen", "WC", "Corridor"]},
}

# A kitchen that is not a separate room is open: the living room (or studio) then carries the kitchen zone and
# its minimum area grows by the kitchen minimum (16 + 6 m2). The Furnisher cannot evaluate an open kitchen
# (one room type per polygon), so open-kitchen candidates are furnished as a living room only (caveat).
OPEN_KITCHEN_EXTRA_M2 = 0.0 if ZONE else 6.0   # zone rule: the zone carries its own area, the living room keeps 16 m2

OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS = 4       # R10 (zone rule, own choice): the zone shares >= 2.5 m with the living room or studio

# R11 (Martin, 2026-10-07, general rule for all apartments): the apartment entrance never opens into a kitchen, neither a
# separate Kitchen nor an Open kitchen zone. This withdraws rule (a) of 2026-10-02, under which an entrance into an
# attached open-kitchen zone counted as entering the living room. E10_ENTRY_INTO_ZONE=1 reproduces rule (a).
ENTRY_INTO_OPEN_KITCHEN = os.environ.get("E10_ENTRY_INTO_ZONE", "0") == "1"

MIN_AREA_M2 = {   # ticket T024 unless noted
    "Living room": 16.0,   # ticket: living >= 16 m2 for types >= 2
    "Studio": 16.0,        # own choice: the 1r studio takes the living minimum (ticket: "1r as a studio")
    "Bedroom": 10.0,       # ticket
    "Children": 8.0,       # ticket
    "Kitchen": 6.0,        # ticket: kitchen >= 6 m2 if separate
    "Bathroom": 4.0,       # ticket
    "WC": 3.0,             # own choice: Furnisher benchmark F3 (WCs work from about 3 m2)
    "Corridor": 1.0,       # no minimum in the ticket; 1 m2 keeps a degenerate corridor out
    "Open kitchen": 6.0,   # zone rule: the ticket's kitchen minimum
}

MIN_WIDTH_GRIDS = {   # narrower bounding-box dimension; ticket: "any room >= 4 grids wide" (2.5 m)
    "Living room": 4, "Studio": 4, "Bedroom": 4, "Children": 4, "Kitchen": 4,
    "Bathroom": 3,   # own deviation: 4 grids would force bathrooms to 6.25 m2, above the 4 m2 minimum; 1.875 m fits a bathtub
    "WC": 2,         # own deviation: 1.25 m (DIN 18022 WC width 0.8 to 0.9 m plus wall allowance)
    "Corridor": 2,   # own choice: 1.25 m; the subdivision app's corridor is 1.5 m
    "Open kitchen": 3,   # own choice (zone rule): 1.875 m = 0.6 m counter plus 1.2 m working space
}

MAX_ASPECT = {t: 2.5 for t in HABITABLE}   # own choice after MPCG GP-AR (threshold unpublished); bath/WC/corridor unbounded

# Enumeration bounds (not validity rules; own choice): keep rooms inside plausible housing sizes.
MAX_AREA_M2 = {"Living room": 45.0, "Studio": 45.0, "Bedroom": 25.0, "Children": 20.0, "Kitchen": 16.0,
               "Bathroom": 9.0, "WC": 4.0, "Corridor": 12.0, "Open kitchen": 12.0}

OPEN_KITCHEN_MAX_EXTRA_M2 = 0.0 if ZONE else 10.0

MAX_WIDTH_GRIDS = {"Corridor": 3}            # a corridor wider than 1.875 m is a room

FACADE_MIN_GRIDS = 2        # ticket: habitable rooms need a facade edge of at least 2 grids (1.25 m)

SHARED_EDGE_MIN_GRIDS = 2   # ticket: door inferred through a shared edge of at least 2 grids (door 0.9 m)

RULES_TABLE = [
    ("R1", "programme", "Required rooms per type: living (studio for 1r), bedrooms = type - 1 (one Bedroom, the rest Children), at least one bathroom; kitchen separate or open; corridor optional; WC optional for 4r and 5r", "T024; MPCG FC-P; HOWOGE Planungskatalog"),
    ("R2", "room", "Minimum areas: bedroom 10, children 8, living 16 (types >= 2; studio 16), kitchen 6 if separate, bathroom 4, WC 3 m2; open kitchen adds 6 m2 to the living minimum", "T024; WC and studio own choice (Furnisher benchmark F3)"),
    ("R3", "room", "Minimum width (narrower side): habitable rooms 4 grids (2.5 m); bathroom 3, WC 2, corridor 2 grids", "T024 (4 grids); bath/WC/corridor own deviation"),
    ("R4", "room", "Rooms rectangular or L-shaped with 6 corners; at most one L-shaped room per layout, admitted only as the final remainder of the partition", "T024"),
    ("R5", "room", "All walls on the 0.625 m grid", "T024; GRID_STEP of the subdivision app"),
    ("R6", "room", "Habitable rooms: bounding-box aspect ratio <= 2.5", "own choice after MPCG GP-AR"),
    ("R7", "apartment", "Daylight: every habitable room (living, studio, bedroom, children, separate kitchen) has at least 2 grids of facade edge", "T024; daylight filter"),
    ("R8", "apartment", "Accessibility: the entrance opens into a corridor, living room or studio; every other room shares an edge of at least 2 grids with such a hub that is itself reachable from the entrance", "T024; MPCG CA"),
    ("R9", "apartment", "A bathroom or WC is never entered through a bedroom (implied by R8, checked explicitly)", "T024"),
    ("R10", "apartment", "Zone rule only: an apartment without a separate kitchen draws an Open kitchen zone (min 6 m2, min width 3 grids, no wall, no door, no facade requirement) that shares at least 4 grids (2.5 m) with the living room or studio, is entered only from it, and is furnished as a kitchen", "Martin 2026-10-02 (kitchen loophole); width and edge own choice"),
    ("R11", "apartment", "The apartment entrance never opens into a kitchen (separate Kitchen or Open kitchen zone); withdraws rule (a) of 2026-10-02", "Martin 2026-10-07"),
    ("B1", "bound", "Maximum areas (enumeration bound, not a validity rule): living 45 (55 with open kitchen), studio 45, bedroom 25, children 20, kitchen 16, bathroom 9, WC 4, corridor 12 m2; corridor at most 3 grids wide", "own choice"),
]

def cells_min(t: str, open_kitchen: bool) -> int:
    """Minimum cell count of a room of type t."""
    a = MIN_AREA_M2[t] + (OPEN_KITCHEN_EXTRA_M2 if open_kitchen and t in ("Living room", "Studio") else 0.0)
    return int(math.ceil(a / CELL_AREA - 1e-9))

def cells_max(t: str, open_kitchen: bool) -> int:
    a = MAX_AREA_M2[t] + (OPEN_KITCHEN_MAX_EXTRA_M2 if open_kitchen and t in ("Living room", "Studio") else 0.0)
    return int(math.floor(a / CELL_AREA + 1e-9))

def programme_variants(apt_type: str):
    """All (rooms, open_kitchen) combinations for a type: required rooms plus each subset of the optional rooms.
    Zone rule: the kitchen is required, either as a separate Kitchen or as an Open kitchen zone (same variant count)."""
    p = PROGRAMME[apt_type]
    out = []
    if not ZONE:
        opts = p["optional"]
        for k in range(len(opts) + 1):
            for sub in itertools.combinations(opts, k):
                rooms = list(p["required"]) + list(sub)
                out.append({"rooms": rooms, "open_kitchen": "Kitchen" not in rooms,
                            "variant": "+".join(sub) if sub else "base"})
        return out
    opts = [o for o in p["optional"] if o != "Kitchen"]
    for kitchen in ("Kitchen", "Open kitchen"):
        for k in range(len(opts) + 1):
            for sub in itertools.combinations(opts, k):
                rooms = list(p["required"]) + [kitchen] + list(sub)
                out.append({"rooms": rooms, "open_kitchen": kitchen == "Open kitchen",
                            "variant": "+".join((kitchen,) + sub)})
    return out

def programme_fail(have, apt_type: str):
    """R1 on a list of room types; returns a list of failure strings (empty = programme complete)."""
    p = PROGRAMME[apt_type]
    fails = []
    extra = list(have)
    for t in p["required"]:
        if t in extra:
            extra.remove(t)
        else:
            fails.append(f"missing {t}")
    optional = list(p["optional"])
    if ZONE:
        kitchens = [t for t in extra if t in ("Kitchen", "Open kitchen")]
        if len(kitchens) != 1:
            fails.append(f"needs exactly one kitchen (Kitchen or Open kitchen), has {len(kitchens)}")
        for t in kitchens:
            extra.remove(t)
        optional = [o for o in optional if o != "Kitchen"]
    if any(t not in optional for t in extra) or len(extra) != len(set(extra)):
        fails.append("programme")
    return fails

def rules_markdown() -> str:
    lines = ["| id | kind | rule | source |", "|---|---|---|---|"]
    for rid, kind, text, src in RULES_TABLE:
        lines.append(f"| {rid} | {kind} | {text} | {src} |")
    return "\n".join(lines)

if __name__ == "__main__":
    print(rules_markdown())
    for t in PROGRAMME:
        print(t, [v["variant"] for v in programme_variants(t)])
    for t in ROOM_TYPES:
        print(t, "min cells", cells_min(t, False), "max cells", cells_max(t, False))
