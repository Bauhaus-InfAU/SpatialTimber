"""The drawing of a plan (rooms as loops in the brief's frame) and the measure rows of a design, taken verbatim from the
old studio's `stc.serve.studio.designs` (rebuild R1; its job queue stayed behind with the old studio)."""
from __future__ import annotations

import json
import re
from collections import defaultdict
from . import designfiles as DF


def _frame(brief: dict):
    fr = ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(fr, dict) or not all(k in fr for k in ("sx", "sy", "ox", "oy")):
        return None
    return fr


def _room_loops(cells: set) -> list[list[tuple[int, int]]]:
    """The boundary loops of a set of grid cells (counter-clockwise outer loops, clockwise holes), corners only."""
    nxt = defaultdict(list)
    for (x, y) in cells:
        if (x, y - 1) not in cells:
            nxt[(x, y)].append((x + 1, y))
        if (x + 1, y) not in cells:
            nxt[(x + 1, y)].append((x + 1, y + 1))
        if (x, y + 1) not in cells:
            nxt[(x + 1, y + 1)].append((x, y + 1))
        if (x - 1, y) not in cells:
            nxt[(x, y + 1)].append((x, y))
    loops = []
    while nxt:
        start = next(iter(nxt))
        loop, cur = [start], start
        while True:
            outs = nxt[cur]
            n = outs.pop()
            if not outs:
                del nxt[cur]
            if n == start:
                break
            loop.append(n)
            cur = n
        simple = []   # drop the points in the middle of a straight run
        for i, p in enumerate(loop):
            a, b = loop[i - 1], loop[(i + 1) % len(loop)]
            if (a[0] == p[0] == b[0]) or (a[1] == p[1] == b[1]):
                continue
            simple.append(p)
        loops.append(simple)
    return loops


def drawing(brief: dict, plan: dict) -> dict:
    """The plan placed on the apartment's outline in the building: rooms (type, name, area, rings), doors and the entrance
    as segments, in the world coordinates of the canvas (the export's metres), through the brief's canonical frame
    (`extra.canonical_frame`: world = (sx * (x * grid_m + ox), sy * (y * grid_m + oy)))."""
    fr = _frame(brief)
    if fr is None:
        return {"placed": False, "why": "the brief does not say where the outline sits in the building (extra.canonical_frame)"}
    G = float(brief.get("grid_m") or 0.625)
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]

    def W(x, y):
        return [round(sx * (x * G + ox), 4), round(sy * (y * G + oy), 4)]

    grid = plan.get("grid") or []
    legend = plan.get("legend") or {}
    H = len(grid)
    cells = defaultdict(set)
    for k, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != "#" and ch != ".":
                cells[ch].add((x, H - 1 - k))
    count = defaultdict(int)
    for ch in cells:
        count[legend.get(ch, "?")] += 1
    seen = defaultdict(int)
    rooms = []
    for ch in sorted(cells, key=lambda c: (list(legend).index(c) if c in legend else 99, c)):
        cs = cells[ch]
        t = legend.get(ch, "?")
        seen[t] += 1
        name = f"{t} {seen[t]}" if count[t] > 1 else t
        cx = sum(x + 0.5 for x, _ in cs) / len(cs)
        cy = sum(y + 0.5 for _, y in cs) / len(cs)
        lx, ly = min(cs, key=lambda c: ((c[0] + 0.5 - cx) ** 2 + (c[1] + 0.5 - cy) ** 2, c))
        rooms.append({"key": ch, "type": t, "name": name, "area_m2": round(len(cs) * G * G, 3), "cells": len(cs),
                      "rings": [[W(x, y) for x, y in loop] for loop in _room_loops(cs)], "label": W(lx + 0.5, ly + 0.5)})
    groups = defaultdict(list)
    for d in plan.get("doors") or []:
        at = d.get("at")
        if not (isinstance(at, (list, tuple)) and len(at) == 2):
            continue
        ax, ay = float(at[0]), float(at[1])
        if ax.is_integer():
            seg = ("v", ax, ay - 0.5, ay + 0.5)
        else:
            seg = ("h", ay, ax - 0.5, ax + 0.5)
        groups[(d.get("room"), d.get("from"), seg[0], seg[1])].append((seg[2], seg[3]))
    doors = []
    for (room, frm, kind, line), spans in groups.items():
        spans.sort()
        merged = [list(spans[0])]
        for a, b in spans[1:]:
            if abs(a - merged[-1][1]) < 1e-9:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        for a, b in merged:
            p, q = ((line, a), (line, b)) if kind == "v" else ((a, line), (b, line))
            doors.append({"room": room, "from": frm, "entrance": frm in ("entrance", "?entrance"), "a": W(*p), "b": W(*q)})
    pos = brief.get("position_in_building") or {}
    return {"placed": True, "storey": pos.get("storey"), "rooms": rooms, "doors": doors, "grid_m": G}


def _plain_name(text: str) -> str:
    title = DF.split_title((text or "").strip())[0]   # a line's own title (DP22) is its name
    if title is not None:
        return title.rstrip(".")[:160]
    t = re.sub(r"\*\*([^*]+)\*\*", r"\1", text or "").strip()
    m = re.match(r"^(.+?[^0-9])\.(\s|$)", t)
    return (m.group(1) if m else t)[:160]


def _r(v, n=2):
    """A number with `n` decimals, or 3 where `n` would round it (0.625 m stays 0.625 m)."""
    if not isinstance(v, (int, float)):
        return str(v)
    if n == 2 and abs(round(v, 2) - v) > 1e-9:
        return f"{v:.3f}"
    return f"{v:.{n}f}"


def _pct(v):
    return f"{v * 100:.0f} %" if isinstance(v, (int, float)) else str(v)


def _fmt(mid: str, v, rn) -> tuple[str, str | None]:
    """A measure's value in plain words with its unit, and a detail line (per room) where there is one."""
    if mid == "apartment-type-drawn":
        s = f"{v['rooms']} rooms ({v['type']})"
        return (s if v.get("same_as_briefed", True) else s + f", briefed {v.get('briefed_type')}"), None
    if mid == "net-floor-area":
        return f"{_r(v['area_m2'])} m²", None
    if mid == "room-area":
        return f"{_r(v['apartment_m2'])} m² in {len(v['rooms'])} rooms", ", ".join(f"{rn(k)} {_r(a)} m²" for k, a in v["rooms"].items())
    if mid == "room-width":
        cw = [x["clear_width_m"] for x in v.values() if isinstance(x, dict) and isinstance(x.get("clear_width_m"), (int, float))]
        det = ", ".join(f"{rn(k)} {_r(x['rectangle_m'][0])} × {_r(x['rectangle_m'][1])} m, clear {_r(x['clear_width_m'])} m"
                        for k, x in v.items() if isinstance(x, dict) and x.get("rectangle_m"))
        return (f"narrowest clear width {_r(min(cw))} m" if cw else "-"), det
    if mid == "room-roles":
        g = v["groups"]
        return (" · ".join(f"{k} {x['n_rooms']}" for k, x in g.items()),
                ", ".join(f"{k}: {x['n_rooms']} rooms, {_r(x['area_m2'])} m² ({_pct(x['share'])})" for k, x in g.items()))
    if mid == "room-count":
        return f"{v['total']} rooms", ", ".join(f"{k} {n}" for k, n in v["by_type"].items() if n)
    if mid == "wet-room-count":
        return f"{v['bathrooms']} bathroom{'s' if v['bathrooms'] != 1 else ''}, {v['wcs']} WC{'s' if v['wcs'] != 1 else ''}", None
    if mid == "kitchen-kind":
        ks = v.get("kitchens") or []
        return ("; ".join(f"{k['kind']}, {_r(k['area_m2'])} m²" + (f", opens onto {rn(k['opens_onto'])}" if k.get("opens_onto") else "")
                          for k in ks) or "no kitchen"), None
    if mid == "sleeping-places":
        return f"{v['places']} places", f"{v.get('bedrooms', 0)} bedrooms, {v.get('childrens_rooms', 0)} children's rooms"
    if mid == "room-outside-wall":
        a = v["apartment"]
        return (f"{_r(a['total_m'])} m", ", ".join(f"{d} {_r(m)} m" for d, m in a["by_direction_m"].items() if m)
                + " · " + ", ".join(f"{rn(k)} {_r(x['total_m'])} m" for k, x in v["rooms"].items()))
    if mid == "door-tree":
        ef = v.get("entered_from") or {}
        return (f"entrance into {rn(v['entrance_room'])}" if v.get("entrance_room") else "no entrance found",
                ", ".join(f"{rn(k)} from {'the entrance' if f == 'entrance' else rn(f) if f else 'nowhere (no door)'}" for k, f in ef.items()))
    if mid == "apartment-furniture-score":
        n = v.get("n_rooms_where_a_piece_fits_nowhere") or 0
        return (f"{_r(v['score'], 1)} of 100" + (f", {n} rooms where a piece fits nowhere" if n else ""),
                ", ".join(f"{rn(k)} {s}" for k, s in (v.get("rooms") or {}).items()))
    if mid == "daylight-depth":
        also = v.get("also_at") or {}
        return (f"{_r(v['dark_area_m2'])} m² ({_pct(v['dark_share'])}) beyond {_r(v['depth_m'])} m, {v['rooms_with_dark_area']} rooms",
                ", ".join(f"beyond {d} m: {_r(x['dark_area_m2'])} m²" for d, x in also.items()))
    if mid == "hall-share":
        return f"{_r(v['share'], 3)} ({_r(v['hall_area_m2'])} m² of hall)", None
    if mid == "zoning-paths":
        return f"{v['count']} sleeping rooms reached through the day zone", ", ".join(rn(k) for k in v.get("rooms") or []) or None
    if mid == "walk-through-rooms":
        return f"{v['count']} rooms", ", ".join(rn(k) for k in v.get("rooms") or []) or None
    if mid == "door-depth":
        s = v.get("shallowest_sleeping_room")
        return ((f"shallowest sleeping room {s} doors deep" if s is not None else "no sleeping room")
                + (", every sleeping room deeper than the living room" if v.get("every_sleeping_room_deeper_than_living") else
                   ", not every sleeping room deeper than the living room" if s is not None else ""),
                ", ".join(f"{rn(k)} {d if d is not None else 'not reached'}" for k, d in (v.get("depth") or {}).items()))
    if mid == "window-directions":
        return f"{v['kind']} ({', '.join(v.get('directions') or []) or 'none'})", None
    if mid == "wet-rooms-outside-wall":
        return f"{v['with_outside_wall']} of {v['n_wet_rooms']} with outside wall", None
    if mid == "hall-daylight":
        return f"{_r(v['hall_area_beyond_m2'])} m² beyond {_r(v['depth_m'])} m; {v['status']}", None
    if mid == "room-elongation":
        return f"largest {_r(v['largest'])}", ", ".join(f"{rn(k)} {_r(x)}" for k, x in (v.get("rooms") or {}).items())
    if mid == "room-corners":
        return (f"{v['rooms_over_4_corners']} rooms with more than 4 corners, largest {v['largest']}",
                ", ".join(f"{rn(k)} {x}" for k, x in (v.get("rooms") or {}).items()))
    if mid == "sleeping-beside-day-zone":
        return f"{v['count']} sleeping rooms", ", ".join(rn(k) for k in (v.get("rooms") or {})) or None
    if mid == "interior-wall-length":
        return f"{_r(v['m_per_m2'], 3)} m per m² ({_r(v['interior_wall_m'])} m of interior wall)", None
    raise KeyError(mid)


def _generic(v) -> str:
    if isinstance(v, (int, float, str, bool)) or v is None:
        return str(v)
    if isinstance(v, dict):
        return ", ".join(f"{k} {_generic(x) if not isinstance(x, (dict, list)) else '…'}" for k, x in list(v.items())[:8])
    return json.dumps(v, ensure_ascii=False)[:200]


def measure_room_names(plan: dict | None, m: dict | None, rooms: list) -> dict:
    """{measure room key: room name}. The measure code names the rooms `a`, `b`, ... in the order they first appear in
    the plan's rows (top row first, left to right), not by the plan's own letters; the order is checked against the
    room types the measures report, and where it does not hold the measures' own keys are named by type."""
    types = (((m or {}).get("measures") or {}).get("room-area") or {}).get("types") or {}
    by_char = {r["key"]: r["name"] for r in rooms}
    legend = (plan or {}).get("legend") or {}
    order = []
    for row in (plan or {}).get("grid") or []:
        for ch in row:
            if ch not in "#." and ch not in order:
                order.append(ch)
    guess = {chr(ord("a") + i): ch for i, ch in enumerate(order)}
    if types and all(guess.get(k) is not None and legend.get(guess[k]) == t for k, t in types.items()):
        return {k: by_char.get(ch, legend.get(ch, ch)) for k, ch in guess.items()}
    return {k: f"{t} ({k})" for k, t in types.items()}


def measure_rows(files: dict, m: dict | None, names: dict) -> list[dict]:
    """The ticked lines of the run's measures file, in file order, each with its plain name and its value."""
    rn = lambda k: names.get(k, k)   # noqa: E731
    out = []
    meas = (m or {}).get("measures") or {}
    na = (m or {}).get("not_applicable") or {}
    nc = (m or {}).get("not_computed") or {}
    jy = (m or {}).get("judge_yourself") or {}
    for x in DF.ticked(files, "measures"):
        row = {"id": x["id"], "name": _plain_name(x["text"]), "section": x.get("section"), "value": None, "detail": None, "state": "computed"}
        k = x["id"]
        if k in meas:
            try:
                row["value"], row["detail"] = _fmt(k, meas[k], rn)
            except Exception:   # noqa: BLE001  (an unknown or changed structure: shown as it is)
                row["value"] = _generic(meas[k])
        elif k in na:
            row["state"], row["value"] = "not applicable", str(na[k])
        elif k in nc:
            row["state"], row["value"] = "not computed", str(nc[k])
        elif k in jy:
            row["state"], row["value"] = "judge yourself", str((jy[k] or {}).get("why") if isinstance(jy[k], dict) else jy[k])
        else:
            row["state"], row["value"] = "not computed", "no value in the measures"
        out.append(row)
    return out
