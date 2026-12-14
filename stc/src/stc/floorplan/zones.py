"""Extra zone types of a plan (decision DP24): `floorplan-designer/zones.md`, read by the check and the measures.

A zone is a part of the apartment's floor that is none of the nine room types, a loggia first. `zones.md` is a checklist
in the form of the design files (DP16, DP22): `- [x] **Loggia.** <sentence with numbers in bold> <!-- id: loggia -->`.
The title without its full stop is the zone type's name; a plan names it in its legend (`"g": "Loggia"`). The tools read
each ticked line in a general form, so an agent adds a zone type by adding a line, without a change to the code:

- `outdoor` or `indoor` (the wall between a room and an outdoor zone is facade, to an indoor zone an inside wall);
- `counts toward the living area` or `does not count toward the living area`;
- `lies on a facade` or `needs no facade`;
- `entered from <rooms>` (room words joined by commas and `or`, or `any room`);
- `at least **X m** deep` (the zone's clear width) and `at least **Y m²** in area`.

A part the line does not say in these words, and a number in bold the tools do not read, goes back to the agent as
"judge yourself", as other lines do.

The defined treatment for the vendored checker (`prepare`): the zone cells are taken out of the apartment the checker
sees, like cells outside the outline: the brief's rows and the plan's grid get `#` there, the plan's legend loses the
zone and the doors into or out of it, and a drawing of format 2 (docs/open_walls.md 1.3) its room lines (`open`) with a zone
on a side and its free-standing walls (`walls`) inside a zone; the outline sides between a remaining cell and a zone cell
get the kind `facade`
for an outdoor zone and `party` (an inside wall without windows) for an indoor one; empty rows at the top and empty
columns at the right are cut off (no coordinate changes). So the standard parts of the plan are judged as a plan whose
outline ends at the zone, and every living-area measure is taken without the zones. Each zone is then judged against
its line by this module's own code (`judge`), on the plan as drawn. Nothing here writes into the archive or `sources/`.
"""
from __future__ import annotations

import copy
import re
from pathlib import Path

from . import brief as B
from . import designfiles as DF

FILE = "zones.md"
TYPES9 = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor")
# the room words a line may use after "entered from", and the room types they mean
ROOM_WORDS = {
    "living room": "Living room", "living rooms": "Living room", "studio": "Studio", "bedroom": "Bedroom", "bedrooms": "Bedroom",
    "children's room": "Children", "children's rooms": "Children", "childrens room": "Children", "child's room": "Children",
    "kitchen": "Kitchen", "separate kitchen": "Kitchen", "open kitchen zone": "Open kitchen", "open kitchen": "Open kitchen",
    "bathroom": "Bathroom", "wc": "WC", "hall": "Corridor", "corridor": "Corridor", "any room": "*",
}
WALL_KIND = {True: "facade", False: "party"}
DEPTH_RE = re.compile(r"at least \*\*\s*(\d+(?:[.,]\d+)?)\s*m\s*\*\*\s*deep", re.I)
AREA_RE = re.compile(r"at least \*\*\s*(\d+(?:[.,]\d+)?)\s*m(?:²|2|\^2)\s*\*\*\s*in area", re.I)
ENTRY_RE = re.compile(r"\bentered from (.+?)(?=, and |,\s*and\b| and is | and lies |\.|;|$)", re.I)
TOL = 1e-9
SIDE_STEP = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
READS = ("whether it is outdoor or indoor, whether it counts toward the living area, whether it lies on a facade, the rooms "
         "it is entered from, its minimum depth and its minimum area")


# ------------------------------------------------------------------------------------------------ the zone list ---

def master_path() -> Path:
    from .. import config
    return config.clone_root() / "floorplan-designer" / FILE


def find(run=None, explicit=None) -> Path:
    """The zone list in force: `explicit`; else `<run>/zones.md`; else, for an apartment folder of a studio job
    (`<job>/agent/apts/<apartment>`), the job's `zones.md`; else the master copy."""
    if explicit:
        return Path(explicit)
    if run is not None:
        run = Path(run)
        if (run / FILE).is_file():
            return run / FILE
        if run.parent.name == "apts" and (run.parent.parent / FILE).is_file():
            return run.parent.parent / FILE
    return master_path()


def _num(s: str) -> float:
    return float(s.replace(",", "."))


def _norm_name(s: str) -> str:
    return " ".join((s or "").split()).casefold()


def read_line(x: dict) -> dict:
    """One line of `zones.md` as the tools read it (see the module text); `unread` names every part they could not read."""
    name = re.sub(r"[.?!]+$", "", x["title"]).strip() if x.get("titled") else None
    raw = x.get("sentence") or ""
    plain = " ".join(DF.BOLD_RE.sub(lambda m: m.group(1), raw).split())
    low = plain.casefold()
    unread = []
    out_w, in_w = bool(re.search(r"\boutdoors?\b", low)), bool(re.search(r"\bindoors?\b", low))
    outdoor = True if out_w and not in_w else False if in_w and not out_w else None
    if outdoor is None:
        unread.append("whether the zone is outdoor or indoor (the line says neither or both; the checker then takes the wall to "
                      "it as an inside wall without windows)")
    neg = "does not count toward the living area" in low
    pos = bool(re.search(r"(?<!not )\bcounts toward the living area", low))
    counts = False if neg and not pos else True if pos and not neg else None
    if counts is None:
        unread.append("whether the zone counts toward the living area (the line says neither or both)")
    on_f, no_f = "lies on a facade" in low, "needs no facade" in low
    facade = True if on_f and not no_f else False if no_f and not on_f else None
    if facade is None:
        unread.append("whether the zone lies on a facade (the line says neither 'lies on a facade' nor 'needs no facade', or both)")
    entry, entry_words = None, None
    m = ENTRY_RE.search(plain)
    if m:
        entry_words = m.group(1).strip()
        types, bad = [], []
        for w in re.split(r",\s*|\s+or\s+", entry_words):
            w = re.sub(r"^(?:the|a|an)\s+", "", w.strip(), flags=re.I).strip().casefold()
            if not w:
                continue
            t = ROOM_WORDS.get(w)
            (types.append(t) if t else bad.append(w))
        if bad or not types:
            unread.append(f"the rooms it is entered from ('{entry_words}': {', '.join(bad) or 'no room'} is no room word the tools know)")
        else:
            entry = sorted(set(types))
    else:
        unread.append("the rooms it is entered from (the line has no 'entered from ...')")
    used = []
    md = DEPTH_RE.search(raw)
    ma = AREA_RE.search(raw)
    depth = _num(md.group(1)) if md else None
    area = _num(ma.group(1)) if ma else None
    for mm in (md, ma):
        if mm:
            used.append(mm.group(1))
    nums = DF.numbers(x)
    left = list(nums)
    for u in used:
        for k, n in enumerate(left):
            if re.match(rf"^{re.escape(u)}\s*m", n.strip()):
                del left[k]
                break
    if left:
        unread.append(f"the numbers in bold {', '.join(left)} (the tools read only 'at least **X m** deep' and 'at least **Y m²** in area')")
    return {"id": DF.label(x), "name": name, "ticked": x["ticked"], "line": x["line"], "outdoor": outdoor, "counts": counts,
            "facade": facade, "entry": entry, "entry_words": entry_words, "min_depth_m": depth, "min_area_m2": area,
            "unread": unread, "text": x["text"]}


def parse(text: str, source: str | None = None) -> dict:
    """{source, types: [read_line ...] (ticked and unticked, with a name), notes} of the text of a `zones.md`."""
    out = {"source": source, "types": [], "notes": [], "missing": False}
    seen = set()
    for x in DF.parse(text, "zones"):
        t = read_line(x)
        if not t["name"]:
            out["notes"].append(f"line {x['line']} of {FILE} has no title in bold, so it names no zone type (ignored)")
            continue
        k = _norm_name(t["name"])
        if k in {_norm_name(r) for r in TYPES9}:
            out["notes"].append(f"line {x['line']} of {FILE} is named after the room type {t['name']!r}; a zone type needs its own name (ignored)")
            continue
        if k in seen:
            out["notes"].append(f"line {x['line']} of {FILE} repeats the zone type {t['name']!r} (ignored; the first line counts)")
            continue
        seen.add(k)
        out["types"].append(t)
    return out


def label(p) -> str:
    """How a zone list is named in the tools' output: the master copy by its place in the repo, else the path."""
    p = Path(p)
    try:
        if p.resolve() == master_path().resolve():
            return f"floorplan-designer/{FILE} (the master copy)"
    except OSError:
        pass
    return str(p)


def load(path=None) -> dict:
    p = Path(path) if path is not None else master_path()
    if not p.is_file():
        return {"source": label(p), "types": [], "notes": [f"there is no {FILE} at {p}: no zone type is known"], "missing": True}
    return parse(p.read_text(encoding="utf-8"), label(p))


def load_for(run=None, explicit=None) -> dict:
    return load(find(run, explicit))


def in_force(zt: dict) -> list[dict]:
    return [t for t in (zt or {}).get("types") or [] if t["ticked"]]


def type_named(zt: dict, name: str) -> dict | None:
    k = _norm_name(name)
    return next((t for t in (zt or {}).get("types") or [] if _norm_name(t["name"]) == k), None)


def summary(t: dict) -> str:
    """The line in short words, for the board and the check."""
    parts = [{True: "outdoor", False: "indoor", None: "outdoor or indoor not read"}[t["outdoor"]],
             {True: "counts toward the living area", False: "does not count toward the living area", None: "area count not read"}[t["counts"]],
             {True: "on a facade", False: "needs no facade", None: "facade not read"}[t["facade"]],
             ("entered from " + " or ".join("any room" if e == "*" else e for e in t["entry"])) if t["entry"] else "entry not read",
             f"at least {t['min_depth_m']:g} m deep" if t["min_depth_m"] is not None else "no minimum depth read",
             f"at least {t['min_area_m2']:g} m2" if t["min_area_m2"] is not None else "no minimum area read"]
    return ", ".join(parts)


def board_lines(zt: dict) -> list[str]:
    ts = in_force(zt)
    src = (zt or {}).get("source") or FILE
    if not ts:
        return [f"Extra zone types ({src}): none in force; a plan may hold only the nine room types."]
    L = [f"Extra zone types a plan may hold besides its rooms ({src}; name the type in the legend, protocol section 4.2):"]
    L += [f"  - {t['name']} (line {t['id']}): {summary(t)}" for t in ts]
    return L


# ---------------------------------------------------------------------------------------------------- the plan ---

def split_legend(plan: dict, zt: dict) -> tuple[dict, dict, dict]:
    """({char: room type}, {char: zone type line}, {char: reason}) of the plan's legend: the nine room types, the zone
    types in force, and every other name (unknown, or a zone type whose line is not ticked)."""
    rooms, zones, unknown = {}, {}, {}
    for ch, t in (plan.get("legend") or {}).items():
        if t in TYPES9:
            rooms[ch] = t
            continue
        z = type_named(zt, t) if isinstance(t, str) else None
        if z is not None and z["ticked"]:
            zones[ch] = z
        elif z is not None:
            unknown[ch] = f"the zone type {t!r} is not ticked in {FILE}, so it is not in force"
        else:
            known = ", ".join(x["name"] for x in in_force(zt)) or "none"
            unknown[ch] = (f"unknown room or zone type {t!r} (legend '{ch}'): it is not one of the nine room types and not a zone type of "
                           f"{FILE} (in force: {known}); draw it as one of these, or add a line for it to {FILE} when the brief asks for it")
    return rooms, zones, unknown


def _cell_chars(plan: dict) -> dict:
    grid = plan.get("grid") or []
    H = len(grid)
    return {(x, H - 1 - r): ch for r, row in enumerate(grid) for x, ch in enumerate(row) if ch != "#"}


def _merge_runs(kinds: dict) -> list[dict]:
    """Edge stretches {kind, side, line, from, to} from {(i, j, side): kind}, neighbouring sides of one kind merged."""
    groups = {}
    for (i, j, s), k in kinds.items():
        line = {"N": j + 1, "S": j, "E": i + 1, "W": i}[s]
        pos = i if s in ("N", "S") else j
        groups.setdefault((s, line, k), []).append(pos)
    out = []
    for (s, line, k), ps in sorted(groups.items()):
        ps.sort()
        a = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is not None and p == prev + 1:
                prev = p
                continue
            out.append({"kind": k, "side": s, "line": line, "from": a, "to": prev + 1})
            if p is not None:
                a = prev = p
    return out


def prepare(brief: dict, plan: dict, zt: dict) -> dict:
    """The zones of a plan in the cell form and the brief and plan the checker sees (module text): {zones: {char: line},
    unknown: {char: reason}, brief, plan (both None when the plan has no zone), masked (the plan with every zone cell
    `#`, same size, for the agreement with other plans), wall_kinds, cropped, notes, judged: [judge ...], source}."""
    rooms, zones, unknown = split_legend(plan, zt)
    out = {"zones": zones, "unknown": unknown, "brief": None, "plan": None, "masked": None, "cropped": None, "notes": [],
           "judged": [], "source": (zt or {}).get("source"), "list_notes": list((zt or {}).get("notes") or []), "list": zt}
    if not zones:
        return out
    W, H, cells = B.cells_of(brief)
    chars = _cell_chars(plan)
    zcells = {ch: {c for c, x in chars.items() if x == ch and c in cells} for ch in zones}
    for ch in zones:
        off = sum(1 for c, x in chars.items() if x == ch and c not in cells)
        if off:
            out["notes"].append(f"zone '{ch}' has {off} cells outside the outline; they stay in the plan, so the checker reports them")
    Z = set().union(*zcells.values()) if zcells else set()
    owner = {c: ch for ch, cs in zcells.items() for c in cs}
    rest = cells - Z
    flag = {}
    for e in brief.get("edges") or []:
        if e.get("kind") not in B.KINDS:
            continue
        try:
            for sd in B.stretch_sides(e):
                flag[sd] = e["kind"]
        except B.BriefError:
            continue
    kinds, wall = {}, {}
    for (i, j, s) in B.boundary_sides(rest):
        di, dj = SIDE_STEP[s]
        n = (i + di, j + dj)
        if n in owner:
            k = WALL_KIND[zones[owner[n]]["outdoor"] is True]
            kinds[(i, j, s)] = k
            wall[owner[n]] = k
        elif (i, j, s) in flag:
            kinds[(i, j, s)] = flag[(i, j, s)]
    rows = [list(r) for r in brief["outline"]["rows"]]
    grid = [list(r) for r in plan["grid"]]
    for (x, y) in Z:
        rows[H - 1 - y][x] = "#"
        if 0 <= H - 1 - y < len(grid) and 0 <= x < len(grid[H - 1 - y]):
            grid[H - 1 - y][x] = "#"
    masked = copy.deepcopy(plan)
    masked["grid"] = ["".join(r) for r in grid]
    masked["legend"] = {c: t for c, t in (plan.get("legend") or {}).items() if c not in zones}
    masked["doors"] = [d for d in plan.get("doors") or [] if d.get("room") not in zones and d.get("from") not in zones]
    for k, keep in (("open", lambda e: not set(e.get("rooms") or []) & set(zones)), ("walls", lambda e: e.get("room") not in zones)):
        if k in masked:
            kept = [e for e in masked[k] or [] if isinstance(e, dict) and keep(e)]
            if kept:
                masked[k] = kept
            else:
                masked.pop(k)
    top = 0
    while top < len(rows) - 1 and all(ch == "#" for ch in rows[top]) and (top >= len(grid) or all(ch == "#" for ch in grid[top])):
        top += 1
    right = 0
    while right < W - 1 and all(r[W - 1 - right] == "#" for r in rows) and all(len(g) < W - right or g[W - 1 - right] == "#" for g in grid):
        right += 1
    rows2 = ["".join(r[:W - right]) for r in rows[top:]]
    grid2 = ["".join(g[:W - right]) for g in grid[top:]]
    b2 = copy.deepcopy(brief)
    b2["outline"] = dict(b2.get("outline") or {}, rows=rows2)
    # without edge kinds in the brief no wall is known, the zone's neither (no window from a zone alone)
    b2["edges"] = _merge_runs(kinds) if brief.get("edges") else copy.deepcopy(brief.get("edges"))
    p2 = copy.deepcopy(masked)
    p2["grid"] = grid2
    out.update(brief=b2, plan=p2, masked=masked, wall_kinds=wall, cropped={"top_rows": top, "right_columns": right})
    out["judged"] = [judge(brief, plan, ch, zones[ch], zcells[ch], rooms) for ch in sorted(zones)]
    return out


# ------------------------------------------------------------------------------------------------- one zone ------

def clear_width(cs: set) -> int:
    """The largest k such that every cell lies in a k x k square inside `cs` (the room-width measure's definition)."""
    if not cs:
        return 0
    k = 0
    while True:
        n = k + 1
        cover = set()
        for (x, y) in cs:
            if all((x + a, y + b) in cs for a in range(n) for b in range(n)):
                cover |= {(x + a, y + b) for a in range(n) for b in range(n)}
        if cover != cs:
            return k
        k = n


def _sides_cells(at) -> tuple | None:
    """The two cells on either side of a cell side written by its midpoint (protocol 3.1)."""
    try:
        x, y = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError):
        return None
    if x != int(x) and y == int(y):
        i = int(x - 0.5)
        return (i, int(y) - 1), (i, int(y))
    if y != int(y) and x == int(x):
        j = int(y - 0.5)
        return (int(x) - 1, j), (int(x), j)
    return None


def _part(verdict, why):
    return {"verdict": verdict, "why": why}


def judge(brief: dict, plan: dict, ch: str, t: dict, cs: set, rooms: dict) -> dict:
    """One zone against its line: {char, type, line, area_m2, cells, pieces, depth_m, facade_m, compass, doors,
    outdoor, counts_toward_living_area, parts: {kind, facade, entry, depth, area}, verdict (met, not met or None for
    judge yourself), why, unread}."""
    G = float(brief.get("grid_m") or B.G)
    chars = _cell_chars(plan)
    area = len(cs) * G * G
    depth = clear_width(cs) * G
    pieces = B.components(cs) if cs else 0
    flag = {}
    for e in brief.get("edges") or []:
        try:
            for sd in B.stretch_sides(e):
                flag[sd] = e.get("kind")
        except B.BriefError:
            continue
    fac = {"N": 0, "E": 0, "S": 0, "W": 0}
    for (i, j, s) in B.boundary_sides(cs):
        di, dj = SIDE_STEP[s]
        if (i + di, j + dj) in chars:
            continue
        if flag.get((i, j, s)) == "facade":
            fac[s] += 1
    facade_m = {d: round(n * G, 4) for d, n in fac.items()}
    north = (brief.get("orientation") or {}).get("north_deg") if isinstance(brief.get("orientation"), dict) else None
    compass = None
    if north is not None:
        from .tools import _compass
        compass = {d: _compass(north, d) for d in fac if fac[d]}
    doors, bad_doors = {}, []
    for d in plan.get("doors") or []:
        if not isinstance(d, dict) or d.get("room") != ch:
            continue
        fr = d.get("from")
        pair = _sides_cells(d.get("at"))
        ok = bool(pair) and {chars.get(pair[0]), chars.get(pair[1])} == {ch, fr}
        if not ok:
            bad_doors.append(f"the door entry at {d.get('at')} from '{fr}' is not on a wall between '{ch}' and '{fr}'")
        doors.setdefault(fr, []).append(d.get("at"))
    door_list = [{"from": fr, "from_type": "entrance" if fr == "entrance" else rooms.get(fr), "at": ats, "width_m": round(len(ats) * G, 4)}
                 for fr, ats in doors.items()]
    # a room line between the zone and a room (format 2) enters the zone like a door, as wide as its sides
    opens = {}
    for e in plan.get("open") or []:
        rs = e.get("rooms") if isinstance(e, dict) else None
        if not isinstance(rs, list) or len(rs) != 2 or ch not in rs or rs[0] == rs[1]:
            continue
        fr = rs[1] if rs[0] == ch else rs[0]
        pair = _sides_cells(e.get("at"))
        if not pair or {chars.get(pair[0]), chars.get(pair[1])} != {ch, fr}:
            bad_doors.append(f"the room line at {e.get('at')} with '{fr}' is not on a side between '{ch}' and '{fr}'")
        opens.setdefault(fr, []).append(e.get("at"))
    door_list += [{"from": fr, "from_type": rooms.get(fr), "at": ats, "width_m": round(len(ats) * G, 4), "open": True}
                  for fr, ats in opens.items()]
    parts = {}
    if t["facade"] is None:
        parts["facade"] = _part(None, "the line does not say whether the zone lies on a facade; judge yourself")
    elif t["facade"] is False:
        parts["facade"] = _part("met", "the line needs no facade")
    elif not brief.get("edges"):
        parts["facade"] = _part("not applicable", "the brief gives no edge kinds, so no facade is known")
    else:
        tot = sum(fac.values()) * G
        parts["facade"] = _part("met" if tot > TOL else "not met",
                                (f"{tot:g} m of facade (" + ", ".join(f"{d} {v:g} m" for d, v in facade_m.items() if v) + ")") if tot > TOL
                                else "no piece of the zone's outline is facade")
    if t["entry"] is None:
        parts["entry"] = _part(None, "the line names no room the tools know for its entry; judge yourself")
    else:
        want = t["entry"]
        froms = [x for x in door_list]
        wrong = [f"'{x['from']}' ({x['from_type'] or 'not a room'})" for x in froms
                 if not ("*" in want and x["from_type"] in TYPES9) and x["from_type"] not in want]
        names = " or ".join("any room" if e == "*" else e for e in want)
        if not froms:
            parts["entry"] = _part("not met", f"no door of the plan leads into '{ch}'" + (" (nor an opening)" if plan.get("open") else "")
                                   + f"; the line asks for an entry from the {names}")
        elif wrong or bad_doors:
            parts["entry"] = _part("not met", "; ".join(([f"entered from {', '.join(wrong)}, the line asks for the {names}"] if wrong else []) + bad_doors))
        else:
            parts["entry"] = _part("met", "entered from " + ", ".join(f"'{x['from']}' ({x['from_type']}, {x['width_m']:g} m{' open' if x.get('open') else ''})"
                                                                     for x in froms))
    if t["min_depth_m"] is None:
        parts["depth"] = _part(None, "the line gives no minimum depth the tools read; judge yourself")
    else:
        parts["depth"] = _part("met" if depth + TOL >= t["min_depth_m"] else "not met",
                               f"depth (clear width) {depth:g} m, at least {t['min_depth_m']:g} m")
    if t["min_area_m2"] is None:
        parts["area"] = _part(None, "the line gives no minimum area the tools read; judge yourself")
    else:
        parts["area"] = _part("met" if area + TOL >= t["min_area_m2"] else "not met", f"area {area:g} m2, at least {t['min_area_m2']:g} m2")
    vs = [p["verdict"] for p in parts.values()]
    if "not met" in vs:
        verdict = "not met"
    elif None in vs or t["unread"]:
        verdict = None
    else:
        verdict = "met"
    why = "; ".join(f"{k}: {p['verdict'] or 'judge yourself'} ({p['why']})" for k, p in parts.items())
    if t["unread"]:
        why += "; not read by the tools, judge yourself: " + "; ".join(t["unread"])
    if pieces > 1:
        why += f"; the zone is drawn in {pieces} pieces"
    return {"char": ch, "type": t["name"], "line": t["id"], "area_m2": round(area, 6), "cells": len(cs), "pieces": pieces,
            "depth_m": round(depth, 4), "facade_m": facade_m, "compass": compass, "doors": door_list, "outdoor": t["outdoor"],
            "counts_toward_living_area": t["counts"], "parts": parts, "verdict": verdict, "why": why, "unread": list(t["unread"]),
            "rest_of_line": "the tools read only " + READS + "; any other wish of the line, judge yourself"}


# ---------------------------------------------------------------------------------------------- output blocks ---

def check_block(z: dict | None) -> dict | None:
    """The zones part of the check's output, or None when the plan names no zone and no unknown type."""
    if not z or (not z["zones"] and not z["unknown"]):
        return None
    return {"source": z["source"], "zones": z["judged"], "unknown": z["unknown"], "notes": z["notes"] + z["list_notes"],
            "treatment": ("for the checker the zone cells are taken out of the apartment like cells outside the outline: the wall "
                          "between a room and an outdoor zone counts as facade (a window may lie there), the wall to an indoor zone "
                          "as an inside wall without windows; the doors into a zone are left out. So the rooms are judged without the "
                          "zones, and each zone is judged against its line of " + FILE + " here")}


def measure_block(z: dict | None, net_m2: float | None) -> dict | None:
    """The zones reported apart in the measures (area, depth, facade by side and compass, entry), with the apartment's
    totals: the net floor area without the zones (as every living-area measure) and with the zones that count."""
    if not z or not z["zones"]:
        return None
    zs = {x["char"]: {k: x[k] for k in ("type", "line", "area_m2", "cells", "depth_m", "facade_m", "compass", "doors", "outdoor",
                                        "counts_toward_living_area", "pieces")} for x in z["judged"]}
    tot = sum(x["area_m2"] for x in z["judged"])
    cnt = sum(x["area_m2"] for x in z["judged"] if x["counts_toward_living_area"] is True)
    unk = [x["char"] for x in z["judged"] if x["counts_toward_living_area"] is None]
    out = {"source": z["source"], "zones": zs, "area_m2": round(tot, 6), "counted_area_m2": round(cnt, 6),
           "net_floor_area_m2": None if net_m2 is None else round(net_m2, 6),
           "net_floor_area_with_counted_zones_m2": None if net_m2 is None else round(net_m2 + cnt, 6),
           "note": ("every measure of the apartment (net floor area, room areas, shares, daylight, furniture, walls) is taken "
                    "without the zones; a zone's area is reported here apart, and added to the second total only when its line "
                    "says it counts toward the living area; orientation as sides of the drawing (N = up), with compass names "
                    "where the brief gives north")}
    if unk:
        out["not_counted_unread"] = unk
    return out


def check_lines(block: dict | None) -> list[str]:
    if not block:
        return []
    L = []
    if block["zones"]:
        L.append(f"ZONES ({block['source'] or FILE}; {block['treatment']}):")
        for x in block["zones"]:
            v = {"met": "MET", "not met": "NOT MET", None: "JUDGE YOURSELF"}[x["verdict"]]
            L.append(f"  {x['char']} {x['type']} (line {x['line']}): {v}; area {x['area_m2']:g} m2, depth {x['depth_m']:g} m; {x['why']}")
    for ch, why in (block.get("unknown") or {}).items():
        L.append(f"UNKNOWN TYPE: {why}")
    L += [f"  note: {n}" for n in block.get("notes") or []]
    return L


# ------------------------------------------------------------------------------ the table Room types (H192) ------
# WP-B of scratch/H185/numbers_from_text_design.md: the zone rows of the table "Room types" of criteria.md and the
# zone requirement lines ("Every loggia lies on a facade.", "Every loggia is entered from the living room."). The zone
# list of `zones.md` stays the source where it exists (its removal is a later step); the table's zone rows are the zone
# list only where no `zones.md` exists, and a size of the table that differs from `zones.md` is named in the notes.

def requirement(sentence: str, part: str) -> tuple[object, str | None]:
    """What a zone requirement line asks, read from its sentence: part "facade": (True, None) for "lies on a facade";
    part "entry": (sorted room types, None) for "entered from <rooms>"; (None, why) when the sentence does not say it in
    these words."""
    plain = " ".join(DF.BOLD_RE.sub(lambda m: m.group(1), sentence or "").split())
    if part == "facade":
        if "lies on a facade" in plain.casefold():
            return True, None
        return None, "the line does not say 'lies on a facade' in these words, so no tool reads it; judge it yourself"
    m = ENTRY_RE.search(plain)
    if not m:
        return None, "the line has no 'entered from ...', so no tool reads it; judge it yourself"
    types, bad = [], []
    for w in re.split(r",\s*|\s+or\s+", m.group(1).strip()):
        w = re.sub(r"^(?:the|a|an)\s+", "", w.strip(), flags=re.I).strip().casefold()
        if w:
            t = ROOM_WORDS.get(w)
            (types.append(t) if t else bad.append(w))
    if bad or not types:
        return None, (f"the rooms it is entered from ('{m.group(1).strip()}': {', '.join(bad) or 'no room'} is no room word the tools "
                      "know); judge it yourself")
    return sorted(set(types)), None


def judge_part(brief: dict, plan: dict, zt: dict, name: str, part: str, want) -> list[dict]:
    """[{char, verdict, why}] of every zone of the type `name` of the plan as drawn against one requirement (part
    "facade" or "entry", `want` from `requirement`), by `judge` with the line's own requirement in place of the zone
    list's; [] when the plan has no such zone (or the zone type is not in force)."""
    rooms, zones, _unknown = split_legend(plan, zt)
    mine = {ch: t for ch, t in zones.items() if _norm_name(t["name"]) == _norm_name(name)}
    if not mine:
        return []
    _W, _H, cells = B.cells_of(brief)
    chars = _cell_chars(plan)
    out = []
    for ch in sorted(mine):
        t = dict(mine[ch], **({"facade": want} if part == "facade" else {"entry": want}))
        cs = {c for c, x in chars.items() if x == ch and c in cells}
        j = judge(brief, plan, ch, t, cs, rooms)
        out.append({"char": ch, "verdict": j["parts"][part]["verdict"], "why": j["parts"][part]["why"]})
    return out


def from_table(tbl: dict, criteria: list[dict] | None = None, source: str = "criteria.md (the table Room types)") -> dict:
    """A zone list in the form of `parse` from the zone rows of the table "Room types" (`roomtypes.parse`): Outdoor and
    Living area from their columns, the minimum depth and area from Min. width and Min. area, the facade and the entry
    from the ticked requirement lines of `criteria` whose sentence names the zone ("Every loggia lies on a facade.");
    a part no line or cell gives is unread, as in `read_line`."""
    out = {"source": source, "types": [], "notes": [], "missing": False}
    for r in tbl.get("rows") or []:
        if r["type"] is not None:
            continue
        name = r["name"]
        low = _norm_name(name)
        facade, entry, unread = None, None, []
        for x in criteria or []:
            if not x.get("ticked"):
                continue
            s = _norm_name(DF.BOLD_RE.sub(lambda m: m.group(1), x.get("sentence") or ""))
            if not re.search(rf"\bevery {re.escape(low)}\b", s):
                continue
            f, _ = requirement(x.get("sentence") or "", "facade")
            e, _ = requirement(x.get("sentence") or "", "entry")
            facade = True if f else facade
            entry = e if e else entry
        sz = {k: r["sizes"][k].get("*") for k in ("min_area", "min_width")}
        if r["outdoor"] is None:
            unread.append("whether the zone is outdoor or indoor (the table's cell Outdoor is empty)")
        if r["living_area"] is None:
            unread.append("whether the zone counts toward the living area (the table's cell Living area is empty)")
        if facade is None:
            facade = False          # no requirement line: the zone needs no facade
        if entry is None:
            entry = ["*"]           # no requirement line: entered from any room
        for k, why in (("min_width", "minimum depth"), ("min_area", "minimum area")):
            if sz[k] == "unread":
                unread.append(f"its {why} (the table cell cannot be read)")
                sz[k] = None
        out["types"].append({"id": r["id"] or low.replace(" ", "-"), "name": name, "ticked": bool(r["allowed"]), "line": r["line"],
                             "outdoor": r["outdoor"], "counts": r["living_area"], "facade": facade, "entry": entry,
                             "entry_words": None, "min_depth_m": sz["min_width"], "min_area_m2": sz["min_area"], "unread": unread,
                             "text": name})
    return out


def table_notes(zt: dict, tbl: dict | None) -> list[str]:
    """Where the table's zone rows differ from the zone list read (`zones.md`): one note each; the zone list is read."""
    out = []
    for r in (tbl or {}).get("rows") or []:
        if r["type"] is not None:
            continue
        t = type_named(zt, r["name"])
        if t is None:
            if r["allowed"]:
                out.append(f"the table Room types has the zone type {r['name']!r}, the zone list {zt.get('source') or FILE} has not; "
                           "the zone list is read")
            continue
        for k, key, w in (("min_area", "min_area_m2", "Min. area"), ("min_width", "min_depth_m", "Min. width")):
            v = r["sizes"][k].get("*")
            if isinstance(v, float) and (t.get(key) is None or abs(v - t[key]) > 1e-9):
                out.append(f"the table's {w} of {r['name']} ({v:g}) differs from the zone list's ({t.get(key)}); the zone check reads "
                           f"the zone list {zt.get('source') or FILE} until the zone rows are read (WP-C)")
    return out
