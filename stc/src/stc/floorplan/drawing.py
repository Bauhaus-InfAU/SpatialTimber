"""The drawing of a plan (rooms as loops in the brief's frame) and the measure rows of a design, taken from the old
studio's `stc.serve.studio.designs` (rebuild R1; its job queue stayed behind with the old studio). The rows' words carry
their codes (`measure_rows`), so the job sheet says them in English and German."""
from __future__ import annotations

import json
import re
from collections import defaultdict
from .. import text as TX
from ..text import checkwords as CW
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


# ---- the words of a measure's value, each with its code ----------------------------------------------------------
# The rows are read by the job sheet alone (`stc_studio.sheet`), never by an agent and never stored: a sentence is worded
# here and wrapped at once (`stc.text.coded`, the codes `measure.*`), a value inside it by its own code, so the page says
# it in the language shown. A number keeps the digits it is written with ("1.10" is 1,10 in German: `measure.n2`).

_WRITTEN = re.compile(r"-?\d+(?:\.(\d{1,4}))?")
_KEYED = re.compile(r"(?P<room>.+) \((?P<key>.)\)")
_SEP = {"measure.join": ", ", "measure.join.items": ", ", "measure.join.semi": "; ", "measure.join.dot": " · "}


def _c(text: str, code: str, **params) -> str:
    """`text` with its code (`stc.text.coded`); a value that is a coded sentence itself goes as its message."""
    return TX.coded(text, code, {k: TX.message_of(v) if isinstance(v, TX.Coded) else v for k, v in params.items()})


def _w(written: str) -> str:
    """A number as it is written, with the code of its digits after the point; other words as they are."""
    m = _WRITTEN.fullmatch(written)
    if m is None:
        return written
    n = len(m.group(1) or "")
    return _c(written, f"measure.n{n}", v=float(written) if n else int(written))


def _join(parts, code: str = "measure.join") -> str:
    """Coded parts joined into one coded sentence; plain words when a part has no code."""
    parts = list(parts)
    if not all(isinstance(x, TX.Coded) for x in parts):
        return _SEP[code].join(parts)
    if len(parts) < 2:
        return parts[0] if parts else ""
    h = len(parts) // 2
    a, b = _join(parts[:h], code), _join(parts[h:], code)
    return _c(f"{a}{_SEP[code]}{b}", code, first=a, rest=b)


def _room(name: str) -> str:
    """A room's name as a sentence of its own ("Bedroom 2"; "Bedroom (b)" where only the measures' key tells it apart)."""
    m = _KEYED.fullmatch(name)
    return _c(name, "measure.room.key", room=m.group("room"), key=m.group("key")) if m else _c(name, "measure.room", room=name)


def _items(d: dict, R, value) -> str:
    """"Bedroom 2 12.5 m², ...": every room with its value (`value(x)`: the words after the name and their code)."""
    out = []
    for k, x in d.items():
        words, code, params = value(x)
        out.append(_c(f"{R(k)} {words}", code, room=R(k), **params))
    return _join(out, "measure.join.items")


def _fmt(mid: str, v, rn, main: str = "living") -> tuple[str, str | None]:
    """A measure's value in plain words with its unit, and a detail line (per room) where there is one, each with its
    code. `main`: the day room the sizes are compared with, "living" or "studio"."""
    R = lambda k: _room(rn(k))   # noqa: E731
    n2 = lambda x, n=2: _w(_r(x, n))   # noqa: E731
    p0 = lambda x: _w(f"{x * 100:.0f}")   # noqa: E731
    rooms = lambda ks: _join([R(k) for k in ks]) or None   # noqa: E731
    if mid == "apartment-type-drawn":
        s = f"{v['rooms']} rooms ({v['type']})"
        if v.get("same_as_briefed", True):
            return _c(s, "measure.type", n=v["rooms"], type=v["type"]), None
        return _c(s + f", briefed {v.get('briefed_type')}", "measure.type.briefed", n=v["rooms"], type=v["type"], briefed=str(v.get("briefed_type"))), None
    if mid == "net-floor-area":
        a = n2(v["area_m2"])
        return _c(f"{a} m²", "measure.m2", a=a), None
    if mid == "room-area":
        a, n = n2(v["apartment_m2"]), len(v["rooms"])
        return (_c(f"{a} m² in {n} rooms", "measure.area.rooms", a=a, n=n),
                _items(v["rooms"], R, lambda x: (f"{n2(x)} m²", "measure.item.m2", {"a": n2(x)})))
    if mid == "room-width":
        cw = [x["clear_width_m"] for x in v.values() if isinstance(x, dict) and isinstance(x.get("clear_width_m"), (int, float))]
        det = _items({k: x for k, x in v.items() if isinstance(x, dict) and x.get("rectangle_m")}, R,
                     lambda x: (f"{n2(x['rectangle_m'][0])} × {n2(x['rectangle_m'][1])} m, clear {n2(x['clear_width_m'])} m", "measure.item.width",
                                {"a": n2(x["rectangle_m"][0]), "b": n2(x["rectangle_m"][1]), "w": n2(x["clear_width_m"])}))
        return (_c(f"narrowest clear width {n2(min(cw))} m", "measure.width", w=n2(min(cw))) if cw else "-"), det
    if mid == "room-roles":
        g = {(k, _c(k, f"measure.group.{k}")): x for k, x in v["groups"].items()}
        return (_join([_c(f"{k} {x['n_rooms']}", "measure.role", group=c, n=x["n_rooms"]) for (k, c), x in g.items()], "measure.join.dot"),
                _join([_c(f"{k}: {x['n_rooms']} rooms, {n2(x['area_m2'])} m² ({p0(x['share'])} %)", "measure.role.area", group=c, n=x["n_rooms"],
                          a=n2(x["area_m2"]), p=p0(x["share"])) for (k, c), x in g.items()], "measure.join.items"))
    if mid == "room-count":
        return (_c(f"{v['total']} rooms", "measure.rooms", n=v["total"]),
                _items({k: n for k, n in v["by_type"].items() if n}, _room, lambda n: (f"{n}", "measure.item.count", {"n": n})))
    if mid == "wet-room-count":
        b, w = v["bathrooms"], v["wcs"]
        return _c(f"{b} bathroom{'s' if b != 1 else ''}, {w} WC{'s' if w != 1 else ''}", "measure.wet", b=b, w=w), None
    if mid == "kitchen-kind":
        out = []
        for k in v.get("kitchens") or []:
            a, kind = n2(k["area_m2"]), "open" if k["kind"] == "open kitchen zone" else "separate"
            if k.get("opens_onto"):
                out.append(_c(f"{k['kind']}, {a} m², opens onto {R(k['opens_onto'])}", f"measure.kitchen.{kind}.onto", a=a, room=R(k["opens_onto"])))
            else:
                out.append(_c(f"{k['kind']}, {a} m²", f"measure.kitchen.{kind}", a=a))
        return _join(out, "measure.join.semi") or _c("no kitchen", "measure.kitchen.none"), None
    if mid == "sleeping-places":
        b, c = v.get("bedrooms", 0), v.get("childrens_rooms", 0)
        return _c(f"{v['places']} places", "measure.places", n=v["places"]), _c(f"{b} bedrooms, {c} children's rooms", "measure.places.rooms", b=b, c=c)
    if mid == "room-outside-wall":
        a = n2(v["apartment"]["total_m"])
        dirs = _join([_c(f"{d} {n2(m)} m", "measure.item.side", side=d, a=n2(m)) for d, m in v["apartment"]["by_direction_m"].items() if m])
        per = _items(v["rooms"], R, lambda x: (f"{n2(x['total_m'])} m", "measure.item.m", {"a": n2(x["total_m"])}))
        return _c(f"{a} m", "measure.m", a=a), _c(f"{dirs} · {per}", "measure.join.dot", first=dirs, rest=per)
    if mid == "door-tree":
        det = []
        for k, f in (v.get("entered_from") or {}).items():
            if f == "entrance":
                det.append(_c(f"{R(k)} from the entrance", "measure.item.entrance", room=R(k)))
            elif f:
                det.append(_c(f"{R(k)} from {R(f)}", "measure.item.from", room=R(k), via=R(f)))
            else:
                det.append(_c(f"{R(k)} from nowhere (no door)", "measure.item.nowhere", room=R(k)))
        e = v.get("entrance_room")
        return (_c(f"entrance into {R(e)}", "measure.entrance", room=R(e)) if e else _c("no entrance found", "measure.entrance.none"),
                _join(det, "measure.join.items"))
    if mid == "apartment-furniture-score":
        n, s = v.get("n_rooms_where_a_piece_fits_nowhere") or 0, n2(v["score"], 1)
        return (_c(f"{s} of 100, {n} rooms where a piece fits nowhere", "measure.furniture.nowhere", s=s, n=n) if n else _c(f"{s} of 100", "measure.furniture", s=s),
                _items(v.get("rooms") or {}, R, lambda x: (f"{x}", "measure.item.value", {"v": _w(str(x))})))
    if mid == "daylight-depth":
        a, p, d, n = n2(v["dark_area_m2"]), p0(v["dark_share"]), n2(v["depth_m"]), v["rooms_with_dark_area"]
        return (_c(f"{a} m² ({p} %) beyond {d} m, {n} rooms", "measure.dark", a=a, p=p, d=d, n=n),
                _join([_c(f"beyond {k} m: {n2(x['dark_area_m2'])} m²", "measure.item.dark", d=_w(str(k)), a=n2(x["dark_area_m2"]))
                       for k, x in (v.get("also_at") or {}).items()], "measure.join.items"))
    if mid == "hall-share":
        s, a = n2(v["share"], 3), n2(v["hall_area_m2"])
        return _c(f"{s} ({a} m² of hall)", "measure.hall_share", s=float(s), a=a), None
    if mid == "zoning-paths":
        return _c(f"{v['count']} sleeping rooms reached through the day zone", "measure.zoning", n=v["count"]), rooms(v.get("rooms") or [])
    if mid == "walk-through-rooms":
        return _c(f"{v['count']} rooms", "measure.rooms", n=v["count"]), rooms(v.get("rooms") or [])
    if mid == "door-depth":
        s = v.get("shallowest_sleeping_room")
        if s is None:
            head = _c("no sleeping room", "measure.depth.none")
        elif v.get("every_sleeping_room_deeper_than_living"):
            head = _c(f"shallowest sleeping room {s} doors deep, every sleeping room deeper than the living room", "measure.depth.every", n=s)
        else:
            head = _c(f"shallowest sleeping room {s} doors deep, not every sleeping room deeper than the living room", "measure.depth.not_every", n=s)
        return head, _join([_c(f"{R(k)} {d}", "measure.item.count", room=R(k), n=d) if d is not None else _c(f"{R(k)} not reached", "measure.item.not_reached", room=R(k))
                            for k, d in (v.get("depth") or {}).items()], "measure.join.items")
    if mid == "window-directions":
        kind, dirs = v["kind"], v.get("directions") or []
        if not dirs:
            return _c(f"{kind} (none)", f"measure.windows.{kind}.none"), None
        return _c(f"{kind} ({', '.join(dirs)})", f"measure.windows.{kind}", dirs=list(dirs)), None
    if mid == "wet-rooms-outside-wall":
        return _c(f"{v['with_outside_wall']} of {v['n_wet_rooms']} with outside wall", "measure.wet_outside", k=v["with_outside_wall"], n=v["n_wet_rooms"]), None
    if mid == "hall-daylight":
        a, d = n2(v["hall_area_beyond_m2"]), n2(v["depth_m"])
        code = {"no hall": "none", "every hall owns outside wall": "every", "not every hall owns outside wall": "not_every"}.get(v["status"])
        s = f"{a} m² beyond {d} m; {v['status']}"
        return _c(s, f"measure.hall_light.{code}", a=a, d=d) if code else s, None
    if mid == "room-elongation":
        a = n2(v["largest"])
        return _c(f"largest {a}", "measure.largest", v=a), _items(v.get("rooms") or {}, R, lambda x: (f"{n2(x)}", "measure.item.value", {"v": n2(x)}))
    if mid == "room-corners":
        n, m = v["rooms_over_4_corners"], v["largest"]
        return (_c(f"{n} rooms with more than 4 corners, largest {m}", "measure.corners", n=n, m=m),
                _items(v.get("rooms") or {}, R, lambda x: (f"{x}", "measure.item.count", {"n": x})))
    if mid == "sleeping-beside-day-zone":
        return _c(f"{v['count']} sleeping rooms", "measure.sleeping", n=v["count"]), rooms(v.get("rooms") or {})
    if mid == "interior-wall-length":
        a, b = n2(v["m_per_m2"], 3), n2(v["interior_wall_m"])
        return _c(f"{a} m per m² ({b} m of interior wall)", "measure.interior_wall", a=a, b=b), None
    # the lines that were shown by their field names until 2026-12-22, in plain words
    if mid == "north-only-rooms":
        n, ks = v["count"], v.get("rooms") or []
        s = f"{n} room{'s' if n != 1 else ''} facing only north"
        if v.get("living_room_among_them"):
            return _c(f"{s}, the {'studio' if main == 'studio' else 'living room'} among them", f"measure.north.{main}", n=n), rooms(ks)
        return _c(s, "measure.north", n=n), rooms(ks)
    if mid == "open-hall":
        n, k, a = len(v["halls"]), v["count"], n2(v["open_m"])
        if not n:
            return _c("no hall", "measure.hall.none"), None
        s = f"{k} of {n} hall{'s' if n != 1 else ''} open to the day zone"
        return (_c(f"{s}, openings of {a} m in total", "measure.open_hall.length", k=k, n=n, a=a) if v["open_m"] else _c(s, "measure.open_hall", k=k, n=n),
                _join([_c(f"{R(h)} to {R(o)}: {n2(m)} m", "measure.item.open", room=R(h), to=R(o), a=n2(m))
                       for h, x in v["halls"].items() for o, m in x["open_to"].items()], "measure.join.items") or None)
    if mid == "day-space-shape":
        c, s, e = v["corners"], v["short_steps"], v.get("shortest_edge_m")
        head = f"{c} corners, {s} step{'s' if s != 1 else ''} of at most 0.625 m"
        return (_c(head, "measure.day_shape", c=c, s=s) if e is None else
                _c(f"{head}, shortest edge {n2(e)} m", "measure.day_shape.edge", c=c, s=s, e=n2(e))), rooms(v["rooms"])
    if mid == "wall-jogs":
        n, by = v["count"], v["by_offset_m"]
        return (_c(f"{n} wall jog{'s' if n != 1 else ''} of 0.625 m", "measure.jogs", n=n),
                _join([_c(f"{x} of {k} m", "measure.item.jogs", n=x, d=_w(k)) for k, x in by.items() if k != "0.625"]) or None)
    if mid == "hall-area-per-door":
        if not v["halls"]:
            return _c("no hall", "measure.hall.none"), None
        det = []
        for h, x in v["halls"].items():
            n, a, q = x["doors_and_openings"], n2(x["area_m2"]), x["m2_per_door"]
            if q is None:
                det.append(_c(f"{R(h)}: {a} m², no door or opening", "measure.item.hall.no_door", room=R(h), a=a))
            else:
                det.append(_c(f"{R(h)}: {a} m², {n} {'doors and openings' if n != 1 else 'door or opening'}, {n2(q)} m² each", "measure.item.hall",
                              room=R(h), a=a, n=n, q=n2(q)))
        a = v["largest"]
        return _c(f"largest {n2(a)} m² per door", "measure.per_door", a=n2(a)) if a is not None else "-", _join(det, "measure.join.semi")
    if mid == "size-relations":
        s, k, own = v["largest_sleeping_room_to_living"], v["kitchen_to_living"], _c("studio" if main == "studio" else "living room", f"measure.main.{main}")
        if s is not None and k is not None:
            head = _c(f"largest sleeping room {p0(s)} % of the area of the {own}, kitchen {p0(k)} %", "measure.sizes", s=p0(s), k=p0(k), main=own)
        elif s is not None:
            head = _c(f"largest sleeping room {p0(s)} % of the area of the {own}", "measure.sizes.sleeping", s=p0(s), main=own)
        elif k is not None:
            head = _c(f"kitchen {p0(k)} % of the area of the {own}", "measure.sizes.kitchen", k=p0(k), main=own)
        else:
            head = _c("no sleeping room and no kitchen to compare", "measure.sizes.none")
        parts = [_c(f"{w} {p0(v[f])} %", f"measure.share.{c}", p=p0(v[f])) for f, c, w in
                 (("living_share", main, str(own)), ("kitchen_share", "kitchen", "kitchen"), ("wet_share", "wet", "bathrooms and WCs")) if v.get(f) is not None]
        det = _join(parts)
        return head, _c(f"of the net floor area: {det}", "measure.shares", parts=det) if parts else None
    raise KeyError(mid)


def _generic(v) -> str:
    if isinstance(v, (int, float, str, bool)) or v is None:
        return str(v)
    if isinstance(v, dict):
        return ", ".join(f"{k} {_generic(x) if not isinstance(x, (dict, list)) else '…'}" for k, x in list(v.items())[:8])
    return json.dumps(v, ensure_ascii=False)[:200]


def measure_room_names(plan: dict | None, m: dict | None, rooms: list, letters: dict | None = None) -> dict:
    """{measure room key: room name}. The measure code names the rooms `a`, `b`, ... in the order they first appear in
    the plan's rows (top row first, left to right), not by the plan's own letters; the order is checked against the
    room types the measures report, and where it does not hold the measures' own keys are named by type.
    `letters`: {measure room key: plan's letter} as recorded with the plan's values (`tools.run_letters`); it goes first
    where its room types hold, so a plan with a loggia or a storage room (letters the measures do not count) is named too."""
    types = (((m or {}).get("measures") or {}).get("room-area") or {}).get("types") or {}
    by_char = {r["key"]: r["name"] for r in rooms}
    legend = (plan or {}).get("legend") or {}
    if types and letters and all(k in letters and legend.get(letters[k]) == t for k, t in types.items()):
        return {k: by_char.get(letters[k], t) for k, t in types.items()}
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
    """The ticked lines of the run's measures file, in file order, each with its plain name and its value. `value_code`
    and `detail_code` ({text, code, params}, None for no words) beside the English say the same in the language a page
    shows; a reason (not applicable, not computed, to judge) carries the checker's codes (`checkwords.line_why_code`) and
    stands as a page shows it."""
    rn = lambda k: names.get(k, k)   # noqa: E731
    said = [str(x) for x in names.values()]
    main = "studio" if any(x.startswith("Studio") for x in said) and not any(x.startswith("Living room") for x in said) else "living"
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
                row["value"], row["detail"] = _fmt(k, meas[k], rn, main)
            except AssertionError:   # (the tests: a template that does not give its sentence)
                raise
            except Exception:   # noqa: BLE001  (an unknown or changed structure: shown as it is)
                row["value"] = _generic(meas[k])
        elif k in na:
            row["state"], row["value"] = "not applicable", str(na[k])
        elif k in nc:
            row["state"], row["value"] = "not computed", str(nc[k])
        elif k in jy:
            row["state"], row["value"] = "judge yourself", str((jy[k] or {}).get("why") if isinstance(jy[k], dict) else jy[k])
        else:
            row["state"], row["value"] = "not computed", _c("no value in the measures", "measure.no_value")
        coded = row["state"] == "computed" or isinstance(row["value"], TX.Coded)
        row["value_code"] = TX.message_of(row["value"]) if coded else CW.line_why_code(row["value"])
        row["value"], row["detail_code"] = row["value_code"]["text"] if row["value_code"] else None, TX.message_of(row["detail"])
        out.append(row)
    return out
