"""Two edits of a criteria.md as text: one cell of the table "Room types", and a check's line added (2026-12-18, the
regulation flow).

Both work on the text alone, so the same code writes the project's file (`brief.set_cell`, `brief.add_check`: the
brief's routes) and edits a copy in memory to count what a change would mean (`comply.edited`).

A cell is named as a card names it (`changecmd._room_type`):

    row        the row's id (`type-bedroom`) or its name ("Bedroom", "Children's room", "WC")
    column     "count" (how many of the type an apartment has), "min_area", "min_width", "max_area", or "allowed"
               (the type's tick: whether a plan may draw it)
    apartment  "1r" to "5r", or "all": a count with one size is its column ("4 rooms"), with "all" the five count
               cells of the row at once (a loggia for every apartment); a size with "all" is the plain column
               ("Min. area (m²)"), with one size the column of that size ("Min. area, 4 rooms (m²)"), which is added
               to the table, empty in every other row, when the table has none yet; "allowed" takes "all" only
    value      a count as the table writes it (a number, 0-1, 1+, any, -), a size as a number (14, 2.35), or for
               "allowed" true or false

Only the named cells change; every other byte of the file stays. A value the table's reader cannot read is refused with
the reader's own words (`stc.floorplan.roomtypes`).
"""
from __future__ import annotations

import re

from stc.floorplan import extra_checks as EX
from stc.floorplan import roomtypes as RT

COLUMNS = ("count", "min_area", "min_width", "max_area", "allowed")
TICKS = {True: "[x]", False: "[ ]"}
APTS = RT.APTS
COLUMN_WORDS = {"count": "number", "min_area": "minimum area", "min_width": "minimum width", "max_area": "maximum area",
                "allowed": "may be drawn"}
APT_WORDS = {"1r": "1 room", "2r": "2 rooms", "3r": "3 rooms", "4r": "4 rooms", "5r": "5 rooms"}


class CellError(ValueError):
    pass


def _n(v: float) -> str:
    return f"{v:g}"


def _split(raw: str) -> tuple[list[str], str]:
    """(the pieces of a table row between its pipes, the line's end): piece 0 stands before the first pipe, the cell
    `k` of `roomtypes._cells` is piece `k + 1`."""
    body = raw.rstrip("\r\n")
    return body.split("|"), raw[len(body):]


def _rows(text: str):
    """(lines with their ends, [(index into lines, the heading or row text)] of the table Room types)."""
    lines = text.splitlines(keepends=True)
    found = RT.table_lines(text)
    if found is None:
        raise CellError("criteria.md has no table Room types")
    return lines, [(n - 1, raw) for n, raw in found[1]]


def _row_of(tbl: dict, row) -> dict:
    name = " ".join(str(row or "").split())
    if not name:
        raise CellError("row: give the room type, its id (type-bedroom) or its name (Bedroom)")
    hit = next((r for r in tbl["rows"] if r.get("id") == name), None)
    if hit is None:
        t9 = RT.type_of(name)
        hit = next((r for r in tbl["rows"] if (t9 and r["type"] == t9) or RT._fold(r["name"]) == RT._fold(name)), None)
    if hit is None:
        have = ", ".join(r["id"] or r["name"] for r in tbl["rows"])
        raise CellError(f"the table Room types has no row {name!r} (its rows: {have})")
    return hit


def value_text(column: str, value) -> str:
    """The cell's new text, checked by the table's own reader; refused in its words."""
    if column not in COLUMNS:
        raise CellError(f"column must be one of {', '.join(COLUMNS)}, got {column!r}")
    if column == "allowed":
        v = value if isinstance(value, bool) else {"[x]": True, "[ ]": False, "yes": True, "no": False}.get(
            " ".join(value.split()).casefold() if isinstance(value, str) else None)
        if v is None:
            raise CellError("value: allowed takes true or false")
        return TICKS[v]
    ok = isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")
    s = _n(float(value)) if ok else " ".join(value.split()) if isinstance(value, str) else ""
    if not s or len(s) > 12 or "|" in s or "<" in s:
        raise CellError("value must be the cell's new text: a count (1, 0-1, 1+, any, -) or a size as a number (14, 2.35)")
    if column == "count":
        got, why = RT.parse_count(s)
        if why:
            raise CellError(f"value: {why}")
        return "-" if got == (0, 0) and s in ("", "0", "none") else s
    v, why = RT.parse_size(s, column)
    if why:
        raise CellError(f"value: {why}")
    if v is None:
        raise CellError("value: a size needs a number (an empty cell is not offered as a change)")
    return _n(v)


def locate(text: str, row, column, apartment) -> dict:
    """Where the cell stands now: {row (the table's record), heading (the column's heading, as written or as it would be
    added), index (the cell's place in the row, None when the column would be added), old (the cell's text; for a column not
    there yet the size every apartment has now), unit}. Refused in words."""
    if column not in COLUMNS:
        raise CellError(f"column must be one of {', '.join(COLUMNS)}, got {column!r}")
    if apartment != "all" and apartment not in APTS:
        raise CellError(f"apartment must be one of {', '.join(APTS)} or \"all\", got {apartment!r}")
    if column == "allowed" and apartment != "all":
        raise CellError("allowed is the type's tick for every apartment size (apartment: \"all\")")
    tbl = RT.parse(text)
    if tbl is None:
        raise CellError("criteria.md has no table Room types")
    r = _row_of(tbl, row)
    lines, rows = _rows(text)
    heads = [RT._heading(h) for h in RT._cells(rows[0][1])]
    if column == "count" and apartment == "all":     # the five count cells of the row: `index` their places
        raw = next(raw for i, raw in rows if i == r["line"] - 1)
        cells = RT._cells(raw)
        idx = [next((k for k, h in enumerate(heads) if h["kind"] == "count" and h["apts"] == [a]), None) for a in APTS]
        if any(k is None or k >= len(cells) for k in idx):
            raise CellError("the table Room types has no count column for every apartment size (1 room to 5 rooms)")
        olds = list(dict.fromkeys(" ".join(cells[k].split()) for k in idx))
        return {"row": r, "heading": "1 room to 5 rooms", "index": idx, "old": olds[0] if len(olds) == 1 else ", ".join(olds), "unit": ""}
    if column == "allowed":
        raw = next(raw for i, raw in rows if i == r["line"] - 1)
        cells = RT._cells(raw)
        k = next((k for k, h in enumerate(heads) if h["kind"] == "allowed"), None)
        if k is None or k >= len(cells):
            raise CellError("the table Room types has no column Allowed")
        return {"row": r, "heading": heads[k]["text"], "index": k, "old": TICKS[bool(r["allowed"])], "unit": ""}
    unit = "" if column == "count" else RT.SIZE_UNIT[column]
    want = [apartment] if apartment != "all" else None
    idx = None
    for k, h in enumerate(heads):
        if column == "count" and h["kind"] == "count" and h["apts"] == want:
            idx = k
        elif column != "count" and h["kind"] == column and (h["apts"] or None) == want:
            idx = k
    raw = next(raw for i, raw in rows if i == r["line"] - 1)
    cells = RT._cells(raw)
    if idx is None:
        shared = next((h["text"] for h in heads if column != "count" and h["kind"] == column and apartment in (h["apts"] or [])), None)
        if shared:
            raise CellError(f"the size of {APT_WORDS[apartment]} stands in the column {shared}, which it shares with other sizes: "
                            "that column is changed by hand in the Design Brief")
        if column == "count":
            raise CellError(f"the table Room types has no column {APT_WORDS[apartment]}")
        heading = f"{RT.SIZE_WORDS[column]}, {APT_WORDS[apartment]} ({unit})"
        every = next((k for k, h in enumerate(heads) if h["kind"] == column and not h["apts"]), None)    # the size of every apartment
        return {"row": r, "heading": heading, "index": None, "old": cells[every] if every is not None and every < len(cells) else "",
                "unit": unit}
    return {"row": r, "heading": heads[idx]["text"], "index": idx, "old": cells[idx] if idx < len(cells) else "", "unit": unit}


def cell_edited(text: str, row, column, apartment, value) -> tuple[str, dict]:
    """`text` with the one cell set: (the new text, {row (its id or name), name (the row's name), heading, old, new,
    unit, added (a column was added)}). Refused in words (`CellError`) when the cell cannot be named, the value cannot
    be read, the cell holds the value already, or the table cannot be read afterwards."""
    new = value_text(column, value)
    at = locate(text, row, column, apartment)
    r = at["row"]
    if RT._fold(at["old"]) == RT._fold(new):
        raise CellError(f"the cell {at['heading']} of {r['name']} holds {new} already" if at["index"] is not None else
                        f"{r['name']} has {new} for every apartment size already")
    lines, rows = _rows(text)
    if at["index"] is None:                      # a column for this apartment size: added to every row, filled in one
        for k, (i, raw) in enumerate(rows):
            parts, eol = _split(lines[i])
            closed = raw.rstrip("\r\n").rstrip().endswith("|")
            cell = f" {at['heading']} " if k == 0 else "---" if RT.SEP_RE.match(raw.strip()) else f" {new} " if i == r["line"] - 1 else " "
            if closed:
                parts.insert(len(parts) - 1, cell)
            else:
                parts.append(cell)
            lines[i] = "|".join(parts) + eol
    else:
        i = r["line"] - 1
        parts, eol = _split(lines[i])
        for k in at["index"] if isinstance(at["index"], list) else [at["index"]]:
            if k + 1 >= len(parts):
                raise CellError(f"the table row {r['name']} is shorter than its heading")
            parts[k + 1] = f" {new} "
        lines[i] = "|".join(parts) + eol
    out = "".join(lines)
    before, after = RT.parse(text), RT.parse(out)
    fresh = [p["text"] for p in (after or {}).get("problems") or [] if p["text"] not in [q["text"] for q in before["problems"]]]
    if after is None or fresh:
        raise CellError("the table could not be read with this value: " + ("; ".join(fresh) or "no table"))
    return out, {"row": r.get("id") or r["name"], "name": r["name"], "heading": at["heading"], "old": at["old"], "new": new,
                 "unit": at["unit"], "added": at["index"] is None}


def cell_words(row_name: str, column: str, apartment: str) -> str:
    """"Bedroom, minimum area", "WC, number in 4 room apartments", "Loggia, number in every apartment", "Storage room,
    may be drawn": the cell's name on a card."""
    apt = "" if apartment == "all" else f" in {APT_WORDS[apartment].replace(' rooms', ' room')} apartments"
    if column == "count" and apartment == "all":
        apt = " in every apartment"
    return f"{row_name}, {COLUMN_WORDS[column]}{apt}"


def shown(value: str, unit: str) -> str:
    """A cell's text as a card shows it: with its unit, "none" for an empty count."""
    v = " ".join(str(value or "").split())
    if v in TICKS.values():
        return "yes" if v == TICKS[True] else "no"
    if not v:
        return "not set"
    if not unit:
        return "none" if v in ("-", "0") else v
    return f"{v} {unit}"


# ------------------------------------------------------------------------------------------- a check's line added --

def has_line(text: str, lid: str) -> bool:
    return re.search(r"<!--\s*id:\s*" + re.escape(lid) + r"\s*-->", text) is not None


def check_added(text: str, lid: str, ticked: bool = True) -> str:
    """`text` with the line of the check `lid` (`stc.floorplan.extra_checks`) added at the end of its section, or at the
    end of the file when the file has no such heading. Refused when it is no such check or the file holds the line."""
    if not EX.known(lid):
        raise CellError(f"{lid!r} is no check a project can add (they are: {', '.join(EX.ids())})")
    if has_line(text, lid):
        raise CellError(f"criteria.md holds the line {lid!r} already")
    eol = "\r\n" if "\r\n" in text else "\n"
    lines = text.splitlines(keepends=True)
    at, start = len(lines), None
    for i, raw in enumerate(lines):
        m = re.match(r"^(#{2,6})\s+(.*)$", raw.rstrip())
        if m and start is None and m.group(2).strip() == EX.section_of(lid):
            start = i
        elif m and start is not None:
            at = i
            break
    j = at
    while j > 0 and not lines[j - 1].strip():
        j -= 1
    if j > 0 and not lines[j - 1].endswith(("\n", "\r")):
        lines[j - 1] += eol
    lines.insert(j, EX.file_line(lid, ticked, eol))
    return "".join(lines)
