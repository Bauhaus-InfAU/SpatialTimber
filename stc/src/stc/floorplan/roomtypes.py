"""The table "Room types" of `criteria.md` (H192, T021, WP-B of scratch/H185/numbers_from_text_design.md, sections 3, 4.1,
4.2 and 4.5; decisions IN27 to IN29).

The section `## Room types` of a criteria file holds one Markdown table, one row per room or zone type. The tools read it
by its headings, never by position, so columns may be reordered and rows added:

- `Type`: the type's name, with the row's id in an HTML comment (`Living room <!-- id: type-living-room -->`). The nine
  rows whose id (or name) is one of the nine room types are the rooms; every other row is a zone (a loggia).
- `Allowed`: `[x]` or `[ ]` (`yes`, `no` read too). An unticked room type counts as `-` in every count column.
- `1 room` to `5 rooms`: how many of the type an apartment of that type has: a whole number, `0-1` (at most one), `a-b`
  with b = a + 1, `1+` (at least one, `N+` alike), `any`, or `-` (none); an empty cell is `-`.
- `Min. area (m²)`, `Min. width (m)`, `Max. area (m²)`: the sizes inside the walls, as typed (no allowance). A column whose
  heading names apartment types (`Min. area, 4-5 rooms (m²)`, `Max. area, 1 room`, `Min. width, 2, 3 rooms`) holds the
  sizes that differ for those types; an empty cell there means the plain column.
- `Outdoor`, `Living area`: `yes` or `no`, for the zones.

A cell the reader cannot read is a named problem ("the table cell Min. width of Bathroom cannot be read: ..."), never a
silent default; the line it feeds is then "judge yourself" with that reason. `stc.floorplan.designfiles.parse` hands the
read table to the lines it feeds (`TABLE_LINES`, key `room_types` of the line), and `stc.floorplan.tools` puts the numbers
into the rule set where they differ from the reference, so the master's table gives today's rule set id.

A wish of the brief (`programme.kitchen`, `programme.rooms`, `programme.optional`) changes the run's programme the same
way a changed table would (`apply_wish`), so the same reader and the same check cover it.
"""
from __future__ import annotations

import copy
import re

from .. import plan2 as _P2

G = _P2.G
APTS = ("1r", "2r", "3r", "4r", "5r")
TYPES9 = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor")
KITCHENS = ("Kitchen", "Open kitchen")
TYPE_IDS = {"type-living-room": "Living room", "type-studio": "Studio", "type-bedroom": "Bedroom", "type-childrens-room": "Children",
            "type-separate-kitchen": "Kitchen", "type-open-kitchen": "Open kitchen", "type-bathroom": "Bathroom", "type-wc": "WC",
            "type-hall": "Corridor"}
SHOWN = {"Living room": "Living room", "Studio": "Studio", "Bedroom": "Bedroom", "Children": "Children's room", "Kitchen": "Separate kitchen",
         "Open kitchen": "Open kitchen zone", "Bathroom": "Bathroom", "WC": "WC", "Corridor": "Hall"}
# the names a Type cell (or a brief's programme) may use for the nine room types
NAMES = {
    "living room": "Living room", "studio": "Studio", "bedroom": "Bedroom", "children's room": "Children", "childrens room": "Children",
    "children": "Children", "child's room": "Children", "separate kitchen": "Kitchen", "kitchen": "Kitchen", "closed kitchen": "Kitchen",
    "open kitchen zone": "Open kitchen", "open kitchen": "Open kitchen", "bathroom": "Bathroom", "wc": "WC", "hall": "Corridor",
    "corridor": "Corridor",
}
# the lines the table feeds, and the column each reads
TABLE_LINES = {"programme-rooms": "counts", "min-room-area": "min_area", "min-room-width": "min_width", "max-room-area": "max_area"}
SIZES = ("min_area", "min_width", "max_area")
SIZE_WORDS = {"min_area": "Min. area", "min_width": "Min. width", "max_area": "Max. area"}
SIZE_UNIT = {"min_area": "m²", "min_width": "m", "max_area": "m²"}
_UNITS = {"m²": {"m²": 1.0, "m2": 1.0, "m^2": 1.0, "qm": 1.0, "sqm": 1.0}, "m": {"m": 1.0, "cm": 0.01}}
_MAX_WIDTH_M = 5.0        # the measures tell a width up to 8 grid steps (geom.MAX_K), as designfiles
ID_RE = re.compile(r"<!--\s*id:\s*(?P<id>[A-Za-z0-9_.:-]+)\s*-->")
SEP_RE = re.compile(r"^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$")
SECTION = "room types"


def _fold(s: str) -> str:
    return " ".join(str(s or "").replace("’", "'").split()).casefold()


def type_of(name: str) -> str | None:
    """One of the nine room types for a name ("Hall", "Children's room", "Corridor"), else None."""
    s = _fold(name)
    if s in NAMES:
        return NAMES[s]
    return next((t for t in TYPES9 if t.casefold() == s), None)


def _cells(line: str) -> list[str]:
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|"):
        s = s[:-1]
    return [c.strip() for c in s.split("|")]


def table_lines(text: str) -> tuple[int, list[tuple[int, str]]] | None:
    """(line number of the heading row, [(line number, text)] of the table's rows) of the table of the section "Room types"
    (the first table after `## Room types`), else of the first table whose first heading is "Type"; None without one."""
    lines = text.splitlines()
    blocks, cur, section = [], None, None
    for n, raw in enumerate(lines, 1):
        if raw.startswith("## "):
            section = _fold(raw[3:])
        if raw.strip().startswith("|"):
            if cur is None:
                cur = {"section": section, "rows": []}
                blocks.append(cur)
            cur["rows"].append((n, raw))
        else:
            cur = None
    pick = next((b for b in blocks if b["section"] == SECTION), None)
    if pick is None:
        pick = next((b for b in blocks if _cells(b["rows"][0][1]) and _fold(_cells(b["rows"][0][1])[0]) == "type"), None)
    if pick is None or len(pick["rows"]) < 2:
        return None
    return pick["rows"][0][0], pick["rows"]


def parse_apts(s: str) -> list[str] | None:
    """["4r", "5r"] of "4-5 rooms", "1 room", "2, 3 rooms", "2 and 3 rooms"; None when it cannot be read."""
    s = re.sub(r"\brooms?\b", "", _fold(s)).strip()
    if not s:
        return None
    out = []
    for part in re.split(r"\s*,\s*|\s+and\s+|\s+or\s+", s):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"([1-5])\s*(?:-|–|to)\s*([1-5])", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            if a > b:
                return None
            out += [f"{k}r" for k in range(a, b + 1)]
            continue
        m = re.fullmatch(r"([1-5])r?", part)
        if not m:
            return None
        out.append(f"{m.group(1)}r")
    return out if out and len(out) == len(set(out)) else None


def _heading(h: str) -> dict:
    """{kind, apts, unit, text} of one heading cell; kind None for a column the tools do not read."""
    text = h.strip()
    m = re.match(r"^(?P<base>.*?)\s*\((?P<unit>[^)]*)\)\s*$", text)
    base, unit = (m.group("base"), m.group("unit").strip()) if m else (text, None)
    b = _fold(base)
    out = {"kind": None, "apts": None, "unit": unit, "text": text, "why": None}
    if b == "type":
        out["kind"] = "type"
    elif b == "allowed":
        out["kind"] = "allowed"
    elif b == "outdoor":
        out["kind"] = "outdoor"
    elif b in ("living area", "counts toward the living area"):
        out["kind"] = "living_area"
    elif re.fullmatch(r"[1-5]\s*rooms?", b):
        out["kind"], out["apts"] = "count", [f"{b[0]}r"]
    else:
        sm = re.fullmatch(r"(?P<mm>min\.?|minimum|max\.?|maximum)\s+(?P<what>area|width)\s*(?:,\s*(?P<apts>.+))?", b)
        if sm:
            kind = ("min_" if sm.group("mm").startswith("min") else "max_") + sm.group("what")
            if kind == "max_width":
                out["why"] = "a maximum width per type is not read by the tools (the line max-hall-width has no tool)"
                return out
            out["kind"] = kind
            if sm.group("apts"):
                aps = parse_apts(sm.group("apts"))
                if aps is None:
                    out["why"] = f"the apartment types '{sm.group('apts')}' cannot be read (write e.g. '4-5 rooms', '1 room', '2, 3 rooms')"
                out["apts"] = aps
            if unit is not None and unit.replace(" ", "").casefold() not in _UNITS[SIZE_UNIT[kind]]:
                out["why"] = f"the unit ({unit}) is not {SIZE_UNIT[kind]}"
    return out


def parse_count(cell: str) -> tuple[tuple[int, int | None] | None, str | None]:
    """((at least, at most or None for no limit), None) or (None, why) of a count cell."""
    s = _fold(cell).replace("–", "-").replace("—", "-")
    if s in ("", "-", "0", "none"):
        return (0, 0), None
    if s == "any":
        return (0, None), None
    m = re.fullmatch(r"(\d+)\s*\+", s)
    if m:
        return (int(m.group(1)), None), None
    m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", s)
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        if b < a:
            return None, f"'{cell}' counts down"
        return (a, b), None
    m = re.fullmatch(r"\d+", s)
    if m:
        return (int(s), int(s)), None
    return None, f"'{cell}' is no count (write a number, 0-1, 1+, any or -)"


def parse_size(cell: str, kind: str) -> tuple[float | None, str | None]:
    """(value in the column's unit or None for an empty cell, None) or (None, why)."""
    s = (cell or "").strip()
    if not s or s in ("-", "–"):
        return None, None
    m = re.fullmatch(r"(?P<n>[-+−]?\d+(?:[.,]\d+)?)\s*(?P<u>.*?)\s*", s)
    if not m:
        return None, f"'{cell}' is not a number"
    u = m.group("u").replace(" ", "").casefold()
    conv = _UNITS[SIZE_UNIT[kind]]
    if u and u not in conv:
        return None, f"'{cell}' is not in {SIZE_UNIT[kind]}"
    v = float(m.group("n").replace(",", ".").replace("−", "-")) * (conv[u] if u else 1.0)
    if not v > 0:
        return None, f"'{cell}' is not above 0"
    if kind == "min_width" and v > _MAX_WIDTH_M + 1e-9:
        return None, f"'{cell}': the tools measure a width up to {_MAX_WIDTH_M:g} m"
    return v, None


def parse_flag(cell: str) -> tuple[bool | None, str | None]:
    s = _fold(cell)
    if s in ("[x]", "x", "yes", "y", "true", "1"):
        return True, None
    if s in ("[ ]", "[]", "no", "n", "false", "0", "-"):
        return False, None
    return None, f"'{cell}' is neither ticked nor unticked (write [x] or [ ], yes or no)"


def _cell_problem(row: str, heading: str, why: str, column: str, room: bool) -> dict:
    return {"row": row, "column": heading, "kind": column, "room": room,
            "text": f"the table cell {heading} of {row} cannot be read: {why}"}


def parse(text: str) -> dict | None:
    """The table "Room types" of a criteria file's text, None without one: {line, columns: [heading], rows: [{id, name,
    type (one of the nine or None for a zone), allowed, counts {apt: (lo, hi)}, sizes {kind: {"*" or apt: value}},
    outdoor, living_area, line}], problems: [{row, column, kind, room, text}], notes: [str]}."""
    found = table_lines(text)
    if found is None:
        return None
    head_n, rows = found
    heads = [_heading(h) for h in _cells(rows[0][1])]
    out = {"line": head_n, "columns": [h["text"] for h in heads], "rows": [], "problems": [], "notes": []}
    seen = {}
    for h in heads:
        if h["kind"] is None:
            out["notes"].append(f"the table's column {h['text']} is not read by the tools" + (f" ({h['why']})" if h["why"] else ""))
            continue
        if h["why"]:
            out["problems"].append({"row": None, "column": h["text"], "kind": h["kind"], "room": True,
                                    "text": f"the table's column {h['text']} cannot be read: {h['why']}"})
            h["kind"] = "bad:" + h["kind"]
            continue
        key = (h["kind"], tuple(h["apts"] or ()) if h["kind"] in SIZES else tuple(h["apts"] or ()))
        if key in seen:
            out["problems"].append({"row": None, "column": h["text"], "kind": h["kind"], "room": True,
                                    "text": f"the table has the column {h['text']} twice"})
            h["kind"] = "bad:" + h["kind"]
            continue
        seen[key] = True
    if not any(h["kind"] == "type" for h in heads):
        out["problems"].append({"row": None, "column": "Type", "kind": "type", "room": True, "text": "the table has no column Type"})
        return out
    for n, raw in rows[1:]:
        if SEP_RE.match(raw.strip()):
            continue
        cells = _cells(raw)
        tcell = cells[[h["kind"] for h in heads].index("type")] if len(cells) > [h["kind"] for h in heads].index("type") else ""
        mid = ID_RE.search(tcell)
        rid = mid.group("id") if mid else None
        name = " ".join(ID_RE.sub("", tcell).split())
        t9 = TYPE_IDS.get(rid) if rid else None
        if t9 is None:
            t9 = type_of(name)
        label = SHOWN[t9] if t9 and not name else (name or rid or f"line {n}")
        row = {"id": rid, "name": name or label, "type": t9, "allowed": True, "counts": {}, "sizes": {k: {} for k in SIZES},
               "outdoor": None, "living_area": None, "line": n}
        if len(cells) != len(heads):
            out["problems"].append({"row": label, "column": None, "kind": "row", "room": t9 is not None,
                                    "text": f"the table row {label} has {len(cells)} cells where the heading has {len(heads)}"})
        for h, c in zip(heads, cells):
            k = h["kind"]
            if k in (None, "type") or (k or "").startswith("bad:"):
                continue
            if k == "allowed":
                v, why = parse_flag(c)
                if why:
                    out["problems"].append(_cell_problem(label, h["text"], why, "counts", t9 is not None))
                else:
                    row["allowed"] = v
            elif k in ("outdoor", "living_area"):
                if not c.strip():
                    continue
                v, why = parse_flag(c)
                if why:
                    out["problems"].append(_cell_problem(label, h["text"], why, k, False))
                else:
                    row[k] = v
            elif k == "count":
                v, why = parse_count(c)
                if why:
                    out["problems"].append(_cell_problem(label, h["text"], why, "counts", t9 is not None))
                    row["counts"][h["apts"][0]] = None
                else:
                    row["counts"][h["apts"][0]] = v
            elif k in SIZES:
                v, why = parse_size(c, k)
                if why:
                    out["problems"].append(_cell_problem(label, h["text"], why, k, t9 is not None))
                    for a in (h["apts"] or ["*"]):
                        row["sizes"][k][a] = "unread"
                elif v is not None:
                    for a in (h["apts"] or ["*"]):
                        row["sizes"][k][a] = v
        out["rows"].append(row)
    names = {}
    for r in out["rows"]:
        k = r["type"] or _fold(r["name"])
        if k in names:
            out["problems"].append({"row": r["name"], "column": "Type", "kind": "type", "room": r["type"] is not None,
                                    "text": f"the table has a row for {r['name']} twice (the first counts)"})
        else:
            names[k] = r
    out["rows"] = [r for r in out["rows"] if names.get(r["type"] or _fold(r["name"])) is r]
    return out


# --------------------------------------------------------------------------------------------- reading the rows ---

def room_row(tbl: dict, t: str) -> dict | None:
    return next((r for r in (tbl or {}).get("rows") or [] if r["type"] == t), None)


def zone_rows(tbl: dict) -> list[dict]:
    return [r for r in (tbl or {}).get("rows") or [] if r["type"] is None]


def has_column(tbl: dict, kind: str) -> bool:
    heads = [_heading(h) for h in (tbl or {}).get("columns") or []]
    if kind == "counts":
        return any(h["kind"] == "count" for h in heads)
    return any(h["kind"] == kind and not h["apts"] for h in heads)


def size_of(row: dict, kind: str, apt: str):
    """The size of a row for one apartment type: its override column's cell, else the plain column's; None when neither
    holds a number, "unread" when the cell that holds it cannot be read."""
    s = row["sizes"][kind]
    return s[apt] if apt in s else s.get("*")


def line_problems(tbl: dict, lid: str) -> list[str]:
    """Why the numbers the table gives line `lid` cannot be used (the nine room types' cells of its column, the column
    itself, a missing row): [] when they can."""
    col = TABLE_LINES.get(lid)
    if col is None or tbl is None:
        return []
    out = [p["text"] for p in tbl["problems"] if p["room"] and (p["kind"] in (col, "type", "row") or (col == "counts" and p["kind"] == "count"))]
    if col == "counts":
        out += [p["text"] for p in tbl["problems"] if not p["room"] and p["kind"] == "counts"]
        if not has_column(tbl, "counts"):
            out.append("the table has no columns 1 room to 5 rooms")
        else:
            heads = {h["apts"][0] for h in (_heading(x) for x in tbl["columns"]) if h["kind"] == "count"}
            miss = [a for a in APTS if a not in heads]
            if miss:
                out.append("the table has no column " + ", ".join(f"{a[0]} room{'s' if a != '1r' else ''}" for a in miss))
    elif not has_column(tbl, col):
        out.append(f"the table has no column {SIZE_WORDS[col]}")
    for t in TYPES9:
        r = room_row(tbl, t)
        if r is None:
            out.append(f"the table has no row for {SHOWN[t]}")
            continue
        if col in SIZES and r["allowed"] and has_column(tbl, col):
            for a in APTS:
                if size_of(r, col, a) is None:
                    out.append(f"the table cell {SIZE_WORDS[col]} of {r['name']} is empty" + ("" if not any(x != "*" for x in r["sizes"][col]) else f" for {a[0]} rooms"))
                    break
    return list(dict.fromkeys(out))


def sizes(tbl: dict, kind: str, fallback: dict | None = None) -> dict:
    """{room type: value or {"by_apt_type": {apt: value}}} of the nine room types in the column `kind` (in its unit):
    the plain number when every apartment type has the same, the five when they differ. A type whose row holds no number
    (an unticked type with an empty cell) takes `fallback[type]`."""
    out = {}
    for t in TYPES9:
        r = room_row(tbl, t)
        vals = {a: (size_of(r, kind, a) if r is not None else None) for a in APTS}
        vals = {a: (fallback or {}).get(t) if (v is None or v == "unread") else v for a, v in vals.items()}
        if any(v is None for v in vals.values()):
            out[t] = None
            continue
        first = vals["1r"]
        out[t] = first if all(abs(v - first) < 1e-9 for v in vals.values()) else {"by_apt_type": vals}
    return out


def zone_counts(tbl: dict) -> dict:
    """{zone name: {apt: (lo, hi)}} of the ticked zone rows whose counts ask for something (not `any` everywhere)."""
    out = {}
    for r in zone_rows(tbl):
        if not r["allowed"]:
            continue            # a zone type not in force: a plan that draws it names an unknown type (zones.split_legend)
        cs = {a: r["counts"].get(a, (0, None)) for a in APTS}
        if any(v is None for v in cs.values()):
            continue
        if all(v == (0, None) for v in cs.values()):
            continue
        out[r["name"]] = cs
    return out


# ------------------------------------------------------------------------------------- the programme (R1) ---------

def programme(tbl: dict) -> dict:
    """{counts: {apt: {room type: (lo, hi)}}, allowed: {room type: bool}} of the nine room types (an unticked type
    counts as `-`; a row without a count cell counts as `-`)."""
    counts, allowed = {a: {} for a in APTS}, {}
    for t in TYPES9:
        r = room_row(tbl, t)
        allowed[t] = bool(r and r["allowed"])
        for a in APTS:
            v = (r["counts"].get(a) if r else None) or (0, 0)
            counts[a][t] = v if allowed[t] else (0, 0)
    return {"counts": counts, "allowed": allowed}


def programme_from_args(args: dict) -> dict:
    """The programme an R1 `args` stands for (the inverse of `r1_args`), for a file without the table."""
    counts, allowed = {a: {} for a in APTS}, {t: True for t in TYPES9}
    kt = args.get("kitchen_types") or list(KITCHENS)
    for a in APTS:
        req = list((args.get("required") or {}).get(a) or [])
        opt = list((args.get("optional_at_most_once") or {}).get(a) or [])
        anyk = list((args.get("optional_any") or {}).get(a) or [])
        for t in TYPES9:
            if t in KITCHENS and args.get("kitchens_exactly") is not None:
                counts[a][t] = (0, 1) if t in kt else (0, 0)
                continue
            lo = req.count(t)
            counts[a][t] = (lo, None) if t in anyk else ((lo, lo + 1) if t in opt else (lo, lo))
    for t in KITCHENS:
        if args.get("kitchens_exactly") is not None and t not in kt:
            allowed[t] = False
    return {"counts": counts, "allowed": allowed}


def r1_args(prog: dict, kitchens: int | None) -> tuple[dict, list[str]]:
    """(R1's `args`, problems) of a programme: `required` with repeats, `optional_at_most_once`, `kitchens_exactly`,
    `kitchen_types` (the kitchen rows allowed and counted somewhere) and, only where a type may appear any number of
    times, `optional_any`. With `kitchens` None the kitchens count like any other type."""
    req, opt, anyk, probs = {}, {}, {}, []
    kt = [t for t in KITCHENS if prog["allowed"][t] and any(prog["counts"][a][t] != (0, 0) for a in APTS)]
    for a in APTS:
        req[a], opt[a], anyk[a] = [], [], []
        for t in TYPES9:
            lo, hi = prog["counts"][a][t]
            if kitchens is not None and t in KITCHENS:
                if (lo, hi) not in ((0, 0), (0, 1)):
                    probs.append(f"the count of {SHOWN[t]} for {a[0]} rooms ({lo}{'+' if hi is None else '-' + str(hi) if hi != lo else ''}) "
                                 f"cannot be told by the check next to 'exactly {kitchens} kitchen': write 0-1 or - in the kitchen rows")
                continue
            req[a] += [t] * lo
            if hi is None:
                anyk[a].append(t)
            elif hi == lo + 1:
                opt[a].append(t)
            elif hi > lo + 1:
                probs.append(f"the count {lo}-{hi} of {SHOWN[t]} for {a[0]} rooms cannot be checked (the check counts a range of one: 0-1, 1-2)")
    args = {"required": req, "optional_at_most_once": opt, "kitchens_exactly": kitchens, "kitchen_types": kt}
    if any(anyk.values()):
        args["optional_any"] = anyk
    return args, probs


# ------------------------------------------------------------------------------------- the brief's wish -----------

WISH_READ = ("programme.kitchen (open, separate, either)", "programme.rooms ([{type, count}] for the brief's apartment type)",
             "programme.optional (room types the apartment may have once more)")
WISH_LEFT = ("programme.furniture_class", "any other part of programme")


def apply_wish(prog: dict, brief: dict | None, zones: dict | None = None) -> tuple[dict, list[str], list[str]]:
    """(the programme with the brief's wish applied, what was read, what is left to the agent's judgement). The forms
    read: `programme.kitchen` "open" (the open kitchen zone allowed and counted, the separate kitchen not), "separate"
    (the reverse), "either" (as the table); `programme.rooms` [{type, count}] (that count of the type for the brief's
    apartment type; a zone type of the table too, `zones` {name: {apt: (lo, hi)}}); `programme.optional` [types] (the
    type allowed once more than the table's least). Everything else is left: `furniture_class`, a kitchen in `rooms`, a
    name no row has, a part without the brief's apartment type."""
    wish = (brief or {}).get("programme")
    if not isinstance(wish, dict) or not wish:
        return prog, [], []
    p = copy.deepcopy(prog)
    read, left = [], []
    apt = str((brief or {}).get("apartment_type") or "")
    apt = apt if apt in APTS else None
    k = wish.get("kitchen")
    if k is not None:
        kk = _fold(k)
        if kk in ("open", "open kitchen", "open kitchen zone"):
            on, off = "Open kitchen", "Kitchen"
        elif kk in ("separate", "closed", "separate kitchen"):
            on, off = "Kitchen", "Open kitchen"
        elif kk in ("either", "any", "both"):
            on = off = None
            read.append("kitchen: either (as the table)")
        else:
            on = off = None
            left.append(f"kitchen: {k!r} (the tools read open, separate or either)")
        if on:
            p["allowed"][off] = False
            p["allowed"][on] = True
            for a in APTS:
                p["counts"][a][off] = (0, 0)
                if p["counts"][a][on] == (0, 0):
                    p["counts"][a][on] = (0, 1)
            read.append(f"kitchen: {k} (the {SHOWN[on].lower()} allowed and counted, the {SHOWN[off].lower()} not)")
    for e in wish.get("rooms") or []:
        if not isinstance(e, dict):
            left.append(f"rooms: {e!r}")
            continue
        name, cnt = e.get("type"), e.get("count")
        t = type_of(name) if isinstance(name, str) else None
        zname = next((z for z in (zones or {}) if _fold(z) == _fold(name)), None) if isinstance(name, str) else None
        if not isinstance(cnt, int) or isinstance(cnt, bool) or cnt < 0 or apt is None:
            left.append(f"rooms: {name} {cnt!r}" + ("" if apt else " (the brief gives no apartment type)"))
            continue
        if t in KITCHENS:
            left.append(f"rooms: {name} {cnt} (a kitchen is the part kitchen; judge it yourself)")
            continue
        if t is not None:
            p["counts"][apt][t] = (cnt, cnt)
            if cnt:
                p["allowed"][t] = True
            read.append(f"rooms: {cnt} x {SHOWN[t]} in a {apt[0]}-room apartment")
        elif zname is not None:
            p.setdefault("zones", {}).setdefault(zname, dict(zones[zname]))[apt] = (cnt, cnt)
            read.append(f"rooms: {cnt} x {zname} in a {apt[0]}-room apartment")
        else:
            left.append(f"rooms: {name} {cnt} (no row of the table Room types has this name)")
    for name in wish.get("optional") or []:
        t = type_of(name) if isinstance(name, str) else None
        if t is None or t in KITCHENS or apt is None:
            left.append(f"optional: {name!r}" + ("" if apt else " (the brief gives no apartment type)"))
            continue
        lo, hi = p["counts"][apt][t]
        if hi is not None and hi < lo + 1:
            p["counts"][apt][t] = (lo, lo + 1)
        p["allowed"][t] = True
        read.append(f"optional: {SHOWN[t]} once more in a {apt[0]}-room apartment")
    for key in wish:
        if key not in ("kitchen", "rooms", "optional"):
            left.append(f"{key}: {json_short(wish[key])}")
    return p, read, left


def json_short(v) -> str:
    import json
    s = json.dumps(v, ensure_ascii=False)
    return s if len(s) <= 80 else s[:77] + "..."


def _count_text(v: tuple[int, int | None]) -> str:
    lo, hi = v
    if hi is None:
        return "any" if lo == 0 else f"{lo}+"
    if (lo, hi) == (0, 0):
        return "-"
    return str(lo) if lo == hi else f"{lo}-{hi}"


def wish_text(text: str, brief: dict | None) -> tuple[str, list[str], list[str]]:
    """(the criteria text with the brief's wish written into its table "Room types", what was read, what is left to the
    agent's judgement): the run's table changed as `apply_wish` changes the programme (a kitchen row's Allowed cell and
    its count cells, a count cell of the brief's apartment type), every other byte as it was; the text unchanged when it
    has no table or the brief no wish. Applying it twice gives the same text."""
    tbl = parse(text)
    wish = (brief or {}).get("programme")
    if not isinstance(wish, dict) or not wish:
        return text, [], []
    if tbl is None:
        return text, [], [f"{k}: {json_short(v)} (the criteria have no table Room types)" for k, v in wish.items()]
    prog = programme(tbl)
    zc = {r["name"]: {a: r["counts"].get(a, (0, None)) for a in APTS} for r in zone_rows(tbl)}
    new, read, left = apply_wish(prog, brief, zc)
    found = table_lines(text)
    heads = [_heading(h) for h in _cells(found[1][0][1])]
    lines = text.split("\n")
    by_line = {r["line"]: r for r in tbl["rows"]}
    for n, raw in found[1][1:]:
        r = by_line.get(n)
        if r is None:
            continue
        cells = _cells(raw)
        if len(cells) != len(heads):
            continue
        old = list(cells)
        if r["type"] is not None:
            t = r["type"]
            for i, h in enumerate(heads):
                if h["kind"] == "allowed" and new["allowed"][t] != prog["allowed"][t]:
                    cells[i] = "[x]" if new["allowed"][t] else "[ ]"
                elif h["kind"] == "count":
                    a = h["apts"][0]
                    if new["counts"][a][t] != prog["counts"][a][t]:
                        cells[i] = _count_text(new["counts"][a][t])
        elif r["name"] in (new.get("zones") or {}):
            for i, h in enumerate(heads):
                if h["kind"] == "count":
                    a = h["apts"][0]
                    v = new["zones"][r["name"]].get(a)
                    if v is not None and v != zc[r["name"]].get(a):
                        cells[i] = _count_text(v)
        if cells != old:
            end = "\r" if lines[n - 1].endswith("\r") else ""
            lines[n - 1] = "|" + "|".join(f" {c} " if c else " " for c in cells) + "|" + end
    return "\n".join(lines), read, left
