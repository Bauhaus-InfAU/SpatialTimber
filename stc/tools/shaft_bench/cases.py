"""The test set of the shaft bench (T025): hand-made apartments whose right answer can be argued on the plan, a
3-storey building composed of them, and the real buildings exported from the studio (`tests/fixtures/shaft_bench/`).

Every case is the input of `stc.evals.shafts.analyse` ({outline, cores, storeys}) plus a title and a note saying what
it tests. World metres, x right, y up. The appliances come from furniture pieces through `appliances_of`, as in the
studio, so the kitchen gets its kitchen room as `area` and the rules decide whether that area counts.
"""
from __future__ import annotations

import json
from pathlib import Path

from stc.evals import shafts as SH

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests" / "fixtures" / "shaft_bench"
# the apartments a real building is looked at for (the studio building that holds the architect's screenshot)
FOCUS = {"building_test_26-12-04_S8": ["F1-01"]}


def rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def _shift_ring(r, dx, dy):
    return [[round(p[0] + dx, 4), round(p[1] + dy, 4)] for p in r]


def apartment(aid, outline, rooms, pieces, dx=0.0, dy=0.0):
    """An apartment from its outline ring, rooms [(key, type, name, ring)] and pieces [(furniture name, room name,
    box)], moved by (dx, dy)."""
    rms = [{"key": k, "type": t, "name": n, "rings": [_shift_ring(g, dx, dy)]} for k, t, n, g in rooms]
    pcs = [{"name": nm, "room": rm, "box": (b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy)} for nm, rm, b in pieces]
    return {"id": aid, "rings": [_shift_ring(outline, dx, dy)], "known": True, "rooms": rms,
            "appliances": SH.appliances_of(pcs, rms)}


def outline_of(apts):
    xs = [p[0] for a in apts for r in a["rings"] for p in r]
    ys = [p[1] for a in apts for r in a["rings"] for p in r]
    return [rect(min(xs), min(ys), max(xs), max(ys))]


# ------------------------------------------------------------------------------------------- the apartments --

def f1_01(aid="F1-01", dx=0.0, dy=0.0):
    """The architect's screenshot of 2026-12-04, rebuilt at about 131 px per metre: a 1-room flat, 6.25 x 5 m, bathroom in the
    top right corner, open kitchen with its counter along the bottom facade."""
    rooms = [("b", "Bathroom", "Bath", rect(3.75, 3.125, 6.25, 5.0)),
             ("s", "Living room", "Studio", [[0, 0], [6.25, 0], [6.25, 3.125], [3.75, 3.125], [3.75, 5], [0, 5]]),
             ("k", "Open kitchen", "Kitchen", rect(0, 0, 2.5, 2.5))]
    pieces = [("Bathtube", "Bath", (4.4, 4.15, 6.1, 4.9)), ("Toilet", "Bath", (5.55, 3.45, 6.1, 3.9)),
              ("Sinc", "Bath", (3.8, 3.4, 4.25, 3.9)), ("Kitchen", "Kitchen", (0.1, 0.1, 2.45, 0.65))]
    return apartment(aid, rect(0, 0, 6.25, 5), rooms, pieces, dx, dy)


def f1_03(aid="F1-03", dx=0.0, dy=0.0):
    """The neighbour below F1-01 whose bathroom sits at the shared corner (what pulls S1 into the corner)."""
    rooms = [("b", "Bathroom", "Bath", rect(6.25, -2.5, 8.75, 0)), ("l", "Living room", "Living", rect(6.25, -5, 12.5, -2.5))]
    pieces = [("Toilet", "Bath", (6.35, -0.6, 6.85, -0.1)), ("Sinc", "Bath", (7.5, -0.5, 8.0, -0.1)),
              ("Shower", "Bath", (6.3, -2.4, 7.2, -1.5))]
    return apartment(aid, rect(6.25, -5, 12.5, 0), rooms, pieces, dx, dy)


def back_to_back(aid="A2", dx=0.0, dy=0.0):
    """A compact 2-room flat whose bathroom and kitchen share a wall: one shaft at that wall serves everything."""
    rooms = [("b", "Bathroom", "Bath", rect(0, 5, 2.5, 7.5)), ("k", "Kitchen", "Kitchen", rect(2.5, 5, 5, 7.5)),
             ("l", "Living room", "Living", rect(0, 0, 5, 5)), ("r", "Bedroom", "Bedroom", rect(5, 0, 8, 7.5))]
    pieces = [("Toilet", "Bath", (1.95, 5.6, 2.45, 6.1)), ("Sinc", "Bath", (1.0, 6.95, 1.6, 7.45)),
              ("Shower", "Bath", (0.05, 6.5, 0.95, 7.45)), ("Kitchen", "Kitchen", (2.55, 6.85, 4.95, 7.45))]
    return apartment(aid, rect(0, 0, 8, 7.5), rooms, pieces, dx, dy)


def family(aid="A3", dx=0.0, dy=0.0):
    """A 3-room family flat: bathroom in one corner, a separate guest WC and the kitchen side by side at the other end:
    two groups, so two shafts under any rule (a control case)."""
    rooms = [("b", "Bathroom", "Bath", rect(0, 0, 2.5, 3.125)), ("w", "WC", "WC", rect(5, 5.625, 6.25, 8)),
             ("k", "Kitchen", "Kitchen", rect(6.25, 4.375, 9.375, 8)), ("l", "Living room", "Living", rect(0, 3.125, 5, 8)),
             ("r1", "Bedroom", "Bedroom 1", rect(2.5, 0, 6.25, 3.125)), ("r2", "Bedroom", "Bedroom 2", rect(9.375, 0, 12, 8))]
    pieces = [("Bathtube", "Bath", (0.05, 0.05, 1.75, 0.8)), ("Toilet", "Bath", (1.95, 1.5, 2.45, 2.0)),
              ("Sinc", "Bath", (0.6, 2.6, 1.2, 3.05)), ("Toilet", "WC", (5.1, 7.4, 5.6, 7.95)),
              ("Sinc112", "WC", (5.7, 6.0, 6.2, 6.4)), ("Kitchen", "Kitchen", (6.3, 7.35, 9.3, 7.95))]
    return apartment(aid, rect(0, 0, 12, 8), rooms, pieces, dx, dy)


def far_counter(aid="A4", dx=0.0, dy=0.0):
    """A 2-room flat whose open kitchen reaches toward the bathroom but whose counter stands at the far wall: the kitchen
    area is 2.5 m from the bathroom, the counter 5.6 m."""
    rooms = [("b", "Bathroom", "Bath", rect(6.25, 3.75, 9, 6.25)), ("r", "Bedroom", "Bedroom", rect(6.25, 0, 9, 3.75)),
             ("k", "Open kitchen", "Kitchen", rect(0, 3.125, 3.75, 6.25)),
             ("l", "Living room", "Living", [[0, 0], [6.25, 0], [6.25, 6.25], [3.75, 6.25], [3.75, 3.125], [0, 3.125]])]
    pieces = [("Toilet", "Bath", (8.4, 5.0, 8.95, 5.5)), ("Shower", "Bath", (6.3, 5.3, 7.2, 6.2)),
              ("Sinc", "Bath", (7.4, 5.75, 8.0, 6.2)), ("Kitchen", "Kitchen", (0.05, 3.2, 0.65, 6.2))]
    return apartment(aid, rect(0, 0, 9, 6.25), rooms, pieces, dx, dy)


def mirrored_pair(dx=0.0, dy=0.0, ids=("A5", "B5")):
    """Two flats mirrored about their party wall (x = 6.25), bathrooms and kitchens back to back: one shared shaft
    serves both (what sharing is for)."""
    def one(aid, m):
        X = (lambda x: x) if m == 0 else (lambda x: 12.5 - x)

        def R(x0, y0, x1, y1):
            a, b = sorted((X(x0), X(x1)))
            return rect(a, y0, b, y1)

        def B(x0, y0, x1, y1):
            a, b = sorted((X(x0), X(x1)))
            return (a, y0, b, y1)
        rooms = [("b", "Bathroom", "Bath", R(3.75, 5, 6.25, 7.5)), ("k", "Kitchen", "Kitchen", R(3.75, 2.5, 6.25, 5)),
                 ("l", "Living room", "Living", R(0, 0, 3.75, 7.5)), ("h", "Hallway", "Hall", R(3.75, 0, 6.25, 2.5))]
        pieces = [("Toilet", "Bath", B(5.7, 5.6, 6.2, 6.1)), ("Shower", "Bath", B(3.8, 6.5, 4.7, 7.45)),
                  ("Sinc", "Bath", B(4.9, 6.95, 5.5, 7.45)), ("Kitchen", "Kitchen", B(5.65, 2.55, 6.2, 4.95))]
        return apartment(aid, R(0, 0, 6.25, 7.5), rooms, pieces, dx, dy)
    return [one(ids[0], 0), one(ids[1], 1)]


# ------------------------------------------------------------------------------------------------ the cases --

def _single(apts):
    return {"outline": outline_of(apts), "cores": [], "storeys": [{"apartments": apts}]}


def composed():
    """3 storeys, 4 apartments each: the mirrored pair and the far-counter flat beside it on every storey, the stacks
    aligned; on the top storey the far-counter flat is replaced by the back-to-back flat (its wet rooms elsewhere)."""
    sts = []
    for s in range(3):
        apts = mirrored_pair(0, 0, (f"F{s + 1}-01", f"F{s + 1}-02"))
        if s < 2:
            apts.append(far_counter(f"F{s + 1}-03", 12.5, 0))
        else:
            apts.append(back_to_back(f"F{s + 1}-03", 12.5, 0))
        sts.append({"apartments": apts})
    return {"outline": outline_of([a for st in sts for a in st["apartments"]]), "cores": [], "storeys": sts}


# ----------------------------------------------------------------- generated buildings, a different floor each --

WIDTHS = (5.0, 6.25, 7.5, 8.75, 10.0)        # apartment widths along the row, on the 1.25 m grid
LENGTH, DEPTH, CORR = 30.0, 5.5, 1.0         # building length, row depth, corridor between the two rows


def _split(rng, total=LENGTH):
    """Random widths from WIDTHS summing to `total` (the floor's mix)."""
    while True:
        ws, left = [], total
        while left > 1e-9:
            ok = [w for w in WIDTHS if w <= left + 1e-9 and (abs(left - w) < 1e-9 or left - w >= min(WIDTHS) - 1e-9)]
            if not ok:
                break
            w = rng.choice(ok)
            ws.append(w)
            left -= w
        if abs(left) < 1e-9:
            return ws


def _gen_apartment(rng, aid, x0, w, south):
    """An apartment x0..x0+w in the south (y 0..DEPTH) or north row (y DEPTH+CORR..), its entrance side at the corridor.
    Bathroom 2.5 x 2.5 at the corridor, at the left or right end; kitchen one of: back to back with the bathroom, at the
    corridor at the other end, or along the facade at the other end (the far case)."""
    y0, y1 = (0.0, DEPTH) if south else (DEPTH + CORR, 2 * DEPTH + CORR)
    cy0, cy1 = (y1 - 2.5, y1) if south else (y0, y0 + 2.5)          # the corridor band of the row
    fy0, fy1 = (y0, y0 + 2.5) if south else (y1 - 2.5, y1)          # the facade band
    left = rng.random() < 0.5
    bx0 = x0 if left else x0 + w - 2.5
    bath = rect(bx0, cy0, bx0 + 2.5, cy1)
    kind = rng.choice(["back", "corridor", "facade"])
    if kind == "back":
        kx0 = bx0 + 2.5 if left else bx0 - 2.5
        kit = rect(kx0, cy0, kx0 + 2.5, cy1)
        cnt = (kx0 + 0.05, cy0 + 0.05, kx0 + 0.65, cy1 - 0.05) if left else (kx0 + 1.85, cy0 + 0.05, kx0 + 2.45, cy1 - 0.05)
    elif kind == "corridor":
        kx0 = x0 + w - 2.5 if left else x0
        kit = rect(kx0, cy0, kx0 + 2.5, cy1)
        cy = (cy1 - 0.65, cy1 - 0.05) if south else (cy0 + 0.05, cy0 + 0.65)
        cnt = (kx0 + 0.05, cy[0], kx0 + 2.45, cy[1])
    else:
        kx0 = x0 + w - 2.5 if left else x0
        kit = rect(kx0, fy0, kx0 + 2.5, fy1)
        fy = (fy0 + 0.05, fy0 + 0.65) if south else (fy1 - 0.65, fy1 - 0.05)
        cnt = (kx0 + 0.05, fy[0], kx0 + 2.45, fy[1])
    # fixtures inside the bathroom: WC at the corridor-side corner away from the kitchen, basin beside it, bath or shower
    wx = bx0 + 0.05 if left else bx0 + 1.95
    wy = (cy1 - 0.6, cy1 - 0.05) if south else (cy0 + 0.05, cy0 + 0.6)
    by = (cy0 + 0.05, cy0 + 0.8) if south else (cy1 - 0.8, cy1 - 0.05)
    pieces = [("Toilet", "Bath", (wx, wy[0], wx + 0.5, wy[1])),
              ("Sinc", "Bath", (bx0 + 1.0, wy[0] + 0.1, bx0 + 1.5, wy[1])),
              (("Bathtube", "Bath", (bx0 + 0.05, by[0], bx0 + 1.75, by[1])) if rng.random() < 0.5 else
               ("Shower", "Bath", (bx0 + (0.05 if left else 1.55), by[0], bx0 + (0.95 if left else 2.45), by[1] + 0.15 if south else by[1]))),
              ("Kitchen", "Kitchen", cnt)]
    outline = rect(x0, y0, x0 + w, y1)
    rest = rect(x0, y0, x0 + w, y1)       # the living space: the whole apartment (the bath and kitchen drawn on top)
    rooms = [("b", "Bathroom", "Bath", bath), ("k", "Kitchen", "Kitchen", kit), ("l", "Living room", "Living", rest)]
    return apartment(aid, outline, rooms, pieces)


def generated(seed: int, storeys: int = 3) -> dict:
    """A building whose every storey has its own mix (apartment widths) and layouts (bathroom side, kitchen place)."""
    import random
    rng = random.Random(seed)
    sts = []
    for s in range(storeys):
        apts, n = [], 0
        for south in (True, False):
            x = 0.0
            for w in _split(rng):
                n += 1
                apts.append(_gen_apartment(rng, f"F{s + 1}-{n:02d}", x, w, south))
                x += w
        sts.append({"apartments": apts})
    return {"outline": [rect(0, 0, LENGTH, 2 * DEPTH + CORR)], "cores": [], "storeys": sts}


def cases() -> list[dict]:
    out = [
        {"id": "screenshot", "kind": "apartment", "title": "F1-01, the architect's screenshot",
         "note": "1-room flat, 31 m². Bathroom top right, kitchen counter along the bottom facade; the neighbour below has its bathroom at the shared corner. The architect: needs 2 shafts.",
         "focus": ["F1-01"], "building": _single([f1_01(), f1_03()])},
        {"id": "back-to-back", "kind": "apartment", "title": "Bath and kitchen back to back",
         "note": "Compact 2-room flat whose bathroom and kitchen share a wall. One shaft at that wall should serve all; a rule that asks for 2 here is too strict.",
         "focus": ["A2"], "building": _single([back_to_back()])},
        {"id": "family", "kind": "apartment", "title": "Family flat, two wet groups",
         "note": "3-room flat: bathroom in one corner, guest WC and kitchen side by side at the other end. Two shafts under any sensible rule (control).",
         "focus": ["A3"], "building": _single([family()])},
        {"id": "far-counter", "kind": "apartment", "title": "Open kitchen, counter at the far wall",
         "note": "The kitchen zone reaches to 2.5 m from the bathroom, the counter stands 5.6 m away at the far wall. Tests where the kitchen is measured from.",
         "focus": ["A4"], "building": _single([far_counter()])},
        {"id": "mirrored", "kind": "apartment", "title": "Mirrored pair, shared shaft",
         "note": "Two flats mirrored about their party wall, bathrooms and kitchens back to back: one shared shaft, every run short. Tests that sharing still works.",
         "focus": ["A5", "B5"], "building": _single(mirrored_pair())},
        {"id": "composed", "kind": "building", "title": "3 storeys, composed",
         "note": "12 apartments on 3 storeys built from the cases above, stacks aligned; the top storey swaps one flat for another layout. Tests stacking and speed.",
         "focus": [], "building": composed()},
    ]
    for seed in (1, 2, 3):
        b = generated(seed)
        mix = " / ".join(str(len(st["apartments"])) for st in b["storeys"])
        out.append({"id": f"varied-{seed}", "kind": "building", "title": f"3 storeys, every floor different ({seed})",
                    "note": f"Generated (seed {seed}): 30 x 12 m, two rows of apartments along a corridor. Every storey has its own mix ({mix} apartments) and every apartment its own layout: bathroom at the left or right end, kitchen back to back with it, at the corridor or at the far facade. Tests whether shafts line up through the storeys when the floors do not.",
                    "focus": [], "building": b})
    for f in sorted(FIXTURES.glob("building_*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        src = d.get("source") or {}
        b = d["building"]
        n = sum(1 for st in b["storeys"] for a in st["apartments"] if a.get("known"))
        tot = sum(len(st["apartments"]) for st in b["storeys"])
        out.append({"id": f.stem.replace("building_", "real-"), "kind": "building",
                    "title": f"Studio {src.get('project', '')} {src.get('sid', f.stem)}".strip(),
                    "note": f"The real building from the studio ({len(b['storeys'])} storeys, {tot} apartments, {n} with an interior placed). Apartments without an interior are unknown and drawn empty.",
                    "focus": FOCUS.get(f.stem, []), "building": b})
    return out
