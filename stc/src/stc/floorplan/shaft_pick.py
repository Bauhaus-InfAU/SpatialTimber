"""The shaft pick (T026, H349): among the placements the Furnisher already finds equally good, take the one whose kitchen
counter and wet fixtures need the fewest shafts (shaft rule IN114, `stc.evals.shafts`). Off by default (`enabled`).

Why here and not in the Furnisher: the Furnisher furnishes room by room and never sees the other rooms, while the shaft
count is a matter of the whole apartment (the kitchen counter and the bathroom share a shaft or not). The Furnisher
already offers the choice: its request takes `selections` (per room, per step the rank of the placement, 0 the best),
the way its own app lets a person scroll through the layouts. This module only chooses ranks; every piece, score and
verdict still comes from the Furnisher's own answer.

    pick(req, raw, own_of, furnish) -> (raw, note)

- `req`, `raw`: the Furnisher request and its answer as the Composer sent and got it (`tools.measure_model`);
- `own_of(raw)` -> (shafts the apartment needs on its own, total pipe length, longest kitchen pipe or None) for an
  answer, or None;
- `furnish(request)` -> answer (the set's CLI; `furnsets.furnish_one`).

The rule, in order:
1. the answer as it is needs at most one shaft, or `own_of` cannot tell: nothing changes (no further call);
2. for each room that holds a drained piece (Kitchen, Bathroom, WC) the other placements are listed: the room alone is
   furnished again with the ranks of its steps changed one step at a time (the later steps then take their best); a
   placement counts only when the room's answer is as good as the one it replaces: the same pieces, the same score,
   the same fallback, every step placed, the same warnings and no two pieces overlapping (`tools.furniture_overlaps`),
   so the furniture verdict (D1a) cannot change;
3. every such placement of one room, and of two rooms together, is scored with the apartment's other rooms as they are;
   the best is the one with the fewest shafts, then the shortest total pipe (so the wet room wall that backs onto the
   kitchen wins over a pipe across the hall); it is taken only when it needs fewer shafts than the answer as it is;
4. the whole request is sent once more with the chosen ranks; the answer is used only when every room is the same as
   the room answers the choice was made on (else the answer as it was, with the reason in the note).
"""
from __future__ import annotations

import json
import os

ENV = "STC_SHAFT_PICK"
ENABLED = True            # the switch in force (2026-12-09: on, IN136); `STC_SHAFT_PICK=0` turns it off for a process
VERSION = "shaft-pick@1"
ROOMS = ("Kitchen", "Bathroom", "WC")   # the Furnisher's rooms that hold drained pieces
MAX_CALLS_ROOM = 40       # Furnisher calls per room at most (the ranks of a step beyond are not tried)
MAX_PAIRS = 600           # placements of two rooms scored together at most per pair of rooms
# the longest kitchen pipe a changed placement may give (metres), None: the shaft rule's soft reach alone (IN114, 4 m).
# H349 measured that most placements that save a shaft run the kitchen pipe 3.5 to 4 m to the bathroom's shaft; a cap
# (for example 2.5 m: kitchen and bathroom back to back) keeps only the ones where the wet rooms are close. The architect chose
# 3 m (2026-12-09, IN136): no kitchen piped across the hall to the bathroom's shaft.
MAX_KITCHEN_RUN = 3.0


def enabled() -> bool:
    v = os.environ.get(ENV)
    if v is not None:
        return v.strip() not in ("", "0", "false", "no")
    return ENABLED


def _same_room(a: dict, b: dict) -> bool:
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def _complete(rm: dict) -> bool:
    st = rm.get("steps") or []
    return "error" not in rm and bool(st) and all((s.get("optionCount") or 0) >= 1 for s in st)


def as_good(alt: dict, base: dict) -> bool:
    """True when the room answer `alt` is as good as `base` for every verdict the Composer reads: the same pieces, the
    same score, the same fallback, every step placed, the same warnings, no overlapping pieces."""
    from .tools import furniture_overlaps
    if "error" in alt or not _complete(alt):
        return False
    if [s.get("furnitureName") for s in alt.get("steps") or []] != [s.get("furnitureName") for s in base.get("steps") or []]:
        return False
    if alt.get("score") != base.get("score"):
        return False
    if ((alt.get("fallback") or {}).get("id")) != ((base.get("fallback") or {}).get("id")):
        return False
    if sorted(map(str, alt.get("warnings") or [])) != sorted(map(str, base.get("warnings") or [])):
        return False
    if furniture_overlaps(alt):
        return False
    return True


def room_options(req: dict, ri: int, base: dict, furnish, max_calls: int = MAX_CALLS_ROOM) -> tuple[list, int, str | None]:
    """([(selection, room answer)] the other placements of room `ri` as good as `base`, calls made, why none). The room
    is furnished alone (the Furnisher furnishes each room on its own: its doors are the request's doors near it); its
    answer with no selection must be `base`, else the room is left as it is."""
    one = {"rooms": [req["rooms"][ri]], "doors": req.get("doors") or [], "aptType": req.get("aptType")}
    a0 = (furnish(one).get("rooms") or [None])[0]
    calls = 1
    if not isinstance(a0, dict) or not _same_room(a0, base):
        return [], calls, "the room furnished alone differs from the apartment's answer"
    n = len(base.get("steps") or [])
    out, seen = [], set()
    frontier = [([0] * n, a0)]
    for i in range(n):
        nxt = []
        for sel, ans in frontier:
            nxt.append((sel, ans))
            cnt = ((ans.get("steps") or [{}] * n)[i] or {}).get("optionCount") or 0
            for k in range(1, cnt):
                if calls >= max_calls:
                    break
                s2 = sel[:i] + [k] + [0] * (n - i - 1)
                a = (furnish(dict(one, selections=[s2], selectionMode="flat")).get("rooms") or [None])[0]
                calls += 1
                if isinstance(a, dict) and "error" not in a:
                    nxt.append((s2, a))
                    key = json.dumps([s.get("geometry") for s in a.get("steps") or []])
                    if key not in seen and as_good(a, base):
                        seen.add(key)
                        out.append((s2, a))
        frontier = nxt
    base_key = json.dumps([s.get("geometry") for s in base.get("steps") or []])
    out = [(s, a) for s, a in out if json.dumps([x.get("geometry") for x in a.get("steps") or []]) != base_key]
    return out, calls, None


def pick(req: dict, raw: dict, own_of, furnish) -> tuple[dict, dict]:
    """(the answer to use, a note {version, own_before, own_after, run_before, run_after, changed: [room names],
    selections, calls, why}). See the module's doc for the rule."""
    note = {"version": VERSION, "own_before": None, "own_after": None, "run_before": None, "run_after": None,
            "changed": [], "selections": None, "calls": 0, "why": None}
    if not isinstance(raw, dict) or not isinstance(raw.get("rooms"), list) or len(raw["rooms"]) != len(req.get("rooms") or []):
        note["why"] = "no answer to choose from"
        return raw, note
    s0 = own_of(raw)
    if s0 is None:
        note["why"] = "the shafts cannot be counted"
        return raw, note
    note.update(own_before=s0[0], run_before=s0[1], own_after=s0[0], run_after=s0[1])
    if s0[0] <= 1:
        note["why"] = "one shaft or none already"
        return raw, note
    rooms = [i for i, rm in enumerate(raw["rooms"]) if rm.get("name") in ROOMS and _complete(rm)]
    opts = {}
    for i in rooms:
        o, c, why = room_options(req, i, raw["rooms"][i], furnish)
        note["calls"] += c
        if o:
            opts[i] = o
    if not opts:
        note["why"] = "no other placement as good"
        return raw, note

    def with_rooms(ch: dict) -> dict:
        return dict(raw, rooms=[ch[i][1] if i in ch else rm for i, rm in enumerate(raw["rooms"])])
    best, best_s = None, (s0[0], s0[1])
    tries = [{i: o} for i in opts for o in opts[i]]
    ks = sorted(opts)
    for a in range(len(ks)):
        for b in range(a + 1, len(ks)):
            if len(opts[ks[a]]) * len(opts[ks[b]]) <= MAX_PAIRS:
                tries += [{ks[a]: x, ks[b]: y} for x in opts[ks[a]] for y in opts[ks[b]]]
    cap = MAX_KITCHEN_RUN
    for ch in tries:
        s = own_of(with_rooms(ch))
        if s is not None and cap is not None and len(s) > 2 and s[2] is not None and s[2] > max(cap, (s0[2] if len(s0) > 2 and s0[2] is not None else 0.0) + 1e-6):
            continue
        if s is not None and (s[0], s[1]) < best_s:
            best, best_s = ch, (s[0], s[1])
    if best is None or best_s[0] >= s0[0]:
        note["why"] = "no placement as good needs fewer shafts"
        return raw, note
    sel = [best[i][0] if i in best else [] for i in range(len(raw["rooms"]))]
    full = furnish(dict(req, selections=sel, selectionMode="flat"))
    note["calls"] += 1
    want = with_rooms(best)
    if not isinstance(full, dict) or not isinstance(full.get("rooms"), list) or len(full["rooms"]) != len(want["rooms"]) \
            or not all(_same_room(x, y) for x, y in zip(full["rooms"], want["rooms"])):
        note["why"] = "the apartment furnished with the chosen ranks differs from the rooms chosen; kept as it was"
        return raw, note
    note.update(own_after=best_s[0], run_after=best_s[1], changed=[raw["rooms"][i]["name"] for i in sorted(best)],
                selections=sel, why="fewer shafts")
    return full, note


# ---- the apartment's shafts as the studio counts them -------------------------------------------------------------------

def pieces_of(raw: dict) -> list:
    """The pieces of a Furnisher answer in plan metres, as `furniture.of_run` reads them."""
    from . import furniture as FU
    out = []
    for rm in raw.get("rooms") or []:
        for st in rm.get("steps") or []:
            lines = [x for x in (FU._line(g) for g in st.get("geometry") or [] if isinstance(g, dict)) if x]
            if lines:
                out.append({"room": rm.get("name"), "name": st.get("furnitureName"), "lines": lines})
    return out


def counter(brief: dict, plan: dict):
    """`own_of(raw)` -> (shafts the apartment needs on its own, total pipe length in metres) under the shaft rule in force
    (`stc.evals.shafts` defaults, IN114), the apartment built as the studio builds it (`stc_studio/shafts.py`: the rooms
    of the plan's drawing, the appliances of the furniture), in the plan's own metres (rooms and furniture alike), the
    apartment's outline its cells. None when the plan cannot be drawn."""
    import copy
    from ..evals import shafts as SH
    from . import drawing as SD
    from stc_studio import designs as DS
    b = copy.deepcopy(brief)
    b.setdefault("extra", {})["canonical_frame"] = {"value": {"sx": 1, "sy": 1, "ox": 0, "oy": 0}}
    try:
        d = DS.drawing_m2(b, plan)
    except Exception:   # noqa: BLE001  (no drawing: the pick says it cannot count)
        d = {}
    if not d.get("placed"):
        return lambda raw: None
    rooms = [{"key": r.get("key"), "type": r.get("type"), "name": r.get("name"), "rings": r.get("rings") or []}
             for r in d.get("rooms") or []]
    names = {r.get("name"): r.get("key") for r in d.get("rooms") or []}
    G = float(b.get("grid_m") or 0.625)
    grid = plan["grid"]
    H = len(grid)
    cells = {(x, H - 1 - k) for k, row in enumerate(grid) for x, ch in enumerate(row) if ch not in "#."}
    rings = [[[x * G, y * G] for x, y in loop] for loop in SD._room_loops(cells)]

    def own_of(raw):
        apps = SH.appliances_of(pieces_of(raw), rooms)
        for x in apps:
            x["room_key"] = x.get("area_room") or names.get(x.get("room"))
        apt = {"id": "a", "rings": rings, "known": True, "rooms": rooms, "appliances": apps}
        res = SH.analyse({"outline": [], "cores": [], "storeys": [{"apartments": [apt]}]})
        own = (res.get("own") or {}).get("a") or {}
        if own.get("count") is None:
            return None
        kr = [float(a.get("run") or 0.0) for a in res.get("appliances") or [] if a.get("kind") == "sink"]
        return own["count"], round(float(res.get("run_total") or 0.0), 3), (round(max(kr), 3) if kr else None)
    return own_of


def picker(brief: dict, plan: dict):
    """The pick for `tools.measure_model`: `pick(req, raw, furnish)` with the apartment's shafts counted on `plan`."""
    own_of = counter(brief, plan)

    def go(req, raw, furnish):
        return pick(req, raw, own_of, furnish)
    return go
