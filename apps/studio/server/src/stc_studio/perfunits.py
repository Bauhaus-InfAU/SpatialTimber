"""Design performance, second round (PERFORMANCE.md section 8.1, decision AP46; H123): the unit each line
counts and the units of one design.

Each line counts its smallest unit (a room, a sleeping room, a bathroom or WC, a hall; the apartment only for the
Circulation share, the Interior wall length, the Check and a line this module does not know), read from the design's
stored values document (`overlay.Design`), every room named by the plan's letter. The page bins the units into the
line's 10 bars (`apps/studio/web/src/studio/perfHist.ts`) and lights them up on the canvas.

- `SPEC`: per line id the unit's words, its kind (`number` or `yesno`), where a number line's range starts, whether its
  values are whole numbers or a share, the unit of its values, its worse end, its finding (which values are one, for
  the headline), the words of a yes/no line's two answers, and `compare`: how one unit is read against the row's
  target (the default of AP46: the same number per unit), `value` (the unit's value), `count` (1 for a unit with the
  finding, 0 without: a target on a count of such units) or `share` (100 % for a unit without the finding: a target on
  a share of units); the Check compares its verdict.
- `spec_of(line, unit)`: the spec of a line (the apartment's own number for a line not in `SPEC`).
- `units_of(line, d)`: [(plan letter or None for the apartment, value, yes)] of one design.
- `row_units(line, designs, target, unit)`: the `units` field of a row of `performance` over its counted designs.
- `SHOWN_TITLES`, `shown_title(line, title)`, `shown_text(line, text)`: the name a line is shown by where it differs
  from its title in the brief's measures file (AP62: the measure `daylight-depth`, "Dark area" in the briefs, is shown as
  "Daylight"; its id, its values and the briefs stay as they are).
"""
from __future__ import annotations

import math

G = 0.625
SLEEP = ("Bedroom", "Children")
CHECK = "check"
JOGS = "wall-jogs"

# the names the studio shows a line by where they differ from the brief's title (AP62; the page's studio/perfView.ts
# SHOWN_TITLES): the panel's row, the canvas's legend chip, the design sheet's measures; the id and the values unchanged
SHOWN_TITLES = {"daylight-depth": "Daylight"}


def shown_title(line: str | None, title: str | None) -> str | None:
    """The title a line is shown by: its `SHOWN_TITLES` name (with the brief's full stop kept: "Daylight." for "Dark
    area."), else its own."""
    name = SHOWN_TITLES.get(line or "")
    if name is None or title is None:
        return title
    return name + "." if title.rstrip().endswith(".") else name


def shown_text(line: str | None, text: str | None) -> str | None:
    """A line's sentence with its leading title in its shown name ("Dark area. Where ..." -> "Daylight. Where ...")."""
    name = SHOWN_TITLES.get(line or "")
    if name is None or not text:
        return text
    head, dot, rest = text.partition(". ")
    return f"{name}{dot}{rest}" if dot and len(head) <= 40 else text


SPEC: dict = {
    CHECK: {"unit": "apartment", "units": "apartments", "kind": "yesno", "yes": "not valid", "no": "valid", "compare": "check"},
    "apartment-furniture-score": {"unit": "room", "units": "rooms", "kind": "number", "from": 0, "value_unit": "", "worse": "lower",
                                  "finding": {"below": 100, "words": "below 100"}, "compare": "value"},
    "daylight-depth": {"unit": "room", "units": "rooms", "kind": "number", "from": 0, "value_unit": "m²", "worse": "higher",
                       "finding": {"above": 0, "words": "with dark floor"}, "compare": "value"},
    "hall-share": {"unit": "apartment", "units": "apartments", "kind": "number", "from": 0, "percent": True, "value_unit": "",
                   "worse": "higher", "compare": "value"},
    "zoning-paths": {"unit": "sleeping room", "units": "sleeping rooms", "kind": "yesno", "yes": "through the day zone",
                     "no": "not through the day zone", "compare": "count"},
    "walk-through-rooms": {"unit": "room", "units": "rooms", "kind": "yesno", "yes": "only through another room", "no": "reached directly",
                           "compare": "count"},
    "wet-rooms-outside-wall": {"unit": "bathroom or WC", "units": "bathrooms and WCs", "kind": "yesno", "yes": "without an outside wall",
                               "no": "with an outside wall", "compare": "share"},
    "room-elongation": {"unit": "room", "units": "rooms", "kind": "number", "from": 1, "value_unit": "", "worse": "higher", "compare": "value"},
    "sleeping-beside-day-zone": {"unit": "sleeping room", "units": "sleeping rooms", "kind": "yesno", "yes": "beside a day room",
                                 "no": "not beside a day room", "compare": "count"},
    "door-depth": {"unit": "sleeping room", "units": "sleeping rooms", "kind": "number", "from": 0, "whole": True, "value_unit": "doors",
                   "worse": "lower", "compare": "value"},
    "hall-daylight": {"unit": "hall", "units": "halls", "kind": "number", "from": 0, "value_unit": "m²", "worse": "higher",
                      "finding": {"above": 0, "words": "with floor beyond 3.75 m"}, "compare": "value"},
    "room-corners": {"unit": "room", "units": "rooms", "kind": "number", "from": 4, "whole": True, "value_unit": "corners", "worse": "higher",
                     "finding": {"above": 4, "words": "with more than 4 corners"}, "compare": "count"},
    "interior-wall-length": {"unit": "apartment", "units": "apartments", "kind": "number", "from": 0, "value_unit": "m/m²", "worse": "higher",
                             "compare": "value"},
    "north-only-rooms": {"unit": "room", "units": "rooms", "kind": "yesno", "yes": "facing only north", "no": "facing other ways too",
                         "compare": "count"},
}
FIELDS = ("unit", "units", "kind", "from", "whole", "percent", "value_unit", "worse", "finding", "yes", "no", "compare")


def _num(x):
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) else None


def spec_of(line: str, unit: str | None = None) -> dict:
    """The unit spec of a line with every field: `SPEC`'s, else the apartment's own number in the row's `unit`."""
    s = SPEC.get(line) or {"unit": "apartment", "units": "apartments", "kind": "number", "from": 0, "value_unit": unit or "",
                           "worse": None, "compare": "value"}
    out = {k: s.get(k) for k in FIELDS}
    out["from"] = s.get("from", 0) if s["kind"] == "number" else None
    out["whole"] = bool(s.get("whole"))
    out["percent"] = bool(s.get("percent"))
    out["value_unit"] = s.get("value_unit", "")
    out["codes"] = _codes(out)
    if line == JOGS and out["value_unit"] == "places":      # the places of this line are jogs, not places to sleep
        out["codes"]["value_unit"]["code"] = "perf.jogs.unit"
    return out


_BY_WORDS: dict = {}


def _codes(spec: dict) -> dict:
    """The spec's words by their codes (the German version, merge 3): {field: {text, code, params}} for `unit`, `units`,
    `yes`, `no`, `value_unit` and the finding's `words`, beside the words themselves. The codes are `perf.spec.*` of
    `stc.text`, found by their English; words without a code (m², an own unit of a line) keep `code` None."""
    import stc.text as TX
    if not _BY_WORDS:
        _BY_WORDS.update({t: c for c, t in TX.own("en").items() if c.startswith("perf.spec.")})
    words = {k: spec.get(k) for k in ("unit", "units", "yes", "no", "value_unit")}
    words["finding"] = (spec.get("finding") or {}).get("words")
    return {k: {"text": w, "code": _BY_WORDS.get(w), "params": {}} for k, w in words.items() if w}


def _types(d) -> dict:
    """{plan letter: type} of the rooms the values measured (`room-area.types`, by the checker's letters)."""
    t = (d.V.get("room-area") or {}).get("types") or {}
    return {d.L(c): ty for c, ty in t.items() if isinstance(ty, str)}


def _cells_m2(d, part: str, pl: str) -> float:
    """The dark floor of a space (or a hall's floor beyond its depth): the places' own `m2` (inside the walls, AP49) where
    the values give it, else its grid squares."""
    pp = (d.doc.get("places") or {}).get(part) or {}
    m2 = (pp.get("m2") or {}).get(pl)
    if isinstance(m2, (int, float)) and not isinstance(m2, bool):
        return round(float(m2), 4)
    cs = pp.get("cells") or {}
    g = float(d.brief.get("grid_m") or G)
    return round(len(cs.get(pl) or []) * g * g, 4)


def units_of(line: str, d) -> list[tuple]:
    """[(plan letter or None, value, yes)] of the design `d` (`overlay.Design`) for the line: its units in the plan's letter
    order (the apartment for an apartment's line), `yes` True for a unit with the finding of a yes/no line (else
    False; None for a number line); [] where the line has no value for the design."""
    from . import overlay as OV
    if line == CHECK:
        valid, _ = OV.check_verdict(d)
        return [] if valid is None else [(None, 1.0 if valid else 0.0, not valid)]
    v = d.V.get(line)
    if not isinstance(v, dict):
        return []
    L = d.L
    out: list[tuple] = []
    if line == "apartment-furniture-score":
        out = [(L(c), x, None) for c, x in (v.get("rooms") or {}).items() if _num(x) is not None]
    elif line == "daylight-depth":
        out = [(L(c), _cells_m2(d, "dark", L(c)), None) for c in (v.get("max_distance_m") or {})]
    elif line == "zoning-paths":
        bad = {L(c) for c in v.get("rooms") or []}
        out = [(L(c), 1 if L(c) in bad else 0, L(c) in bad) for c in (v.get("paths") or {})]
    elif line == "walk-through-rooms":
        bad = {L(c) for c in v.get("rooms") or []}
        out = [(pl, 1 if pl in bad else 0, pl in bad) for pl in _types(d)]
    elif line == "wet-rooms-outside-wall":
        out = [(L(c), 1.0 if ok else 0.0, not ok) for c, ok in (v.get("rooms") or {}).items() if isinstance(ok, bool)]
    elif line == "room-elongation":
        out = [(L(c), x, None) for c, x in (v.get("rooms") or {}).items() if _num(x) is not None]
    elif line == "sleeping-beside-day-zone":
        bad = {L(c) for c in (v.get("rooms") or {})}
        out = [(pl, 1 if pl in bad else 0, pl in bad) for pl, t in _types(d).items() if t in SLEEP]
    elif line == "door-depth":
        out = [(L(c), x, None) for c, x in (v.get("sleeping_room_depths") or {}).items() if _num(x) is not None]
    elif line == "hall-daylight":
        out = [(L(c), _cells_m2(d, "hall", L(c)), None) for c in v.get("halls") or []]
    elif line == "room-corners":
        out = [(L(c), x, None) for c, x in (v.get("rooms") or {}).items() if _num(x) is not None]
    elif line == "north-only-rooms":
        hab = [L(c) for c in ((d.V.get("room-roles") or {}).get("habitable") or [])]
        without = {L(c) for c in v.get("rooms_without_window") or []}
        bad = {L(c) for c in v.get("rooms") or []}
        out = [(pl, 1 if pl in bad else 0, pl in bad) for pl in hab if pl not in without]
    else:
        _head, sv = OV.apartment_value(line, d)
        x = _num(sv)
        out = [(None, x, None)] if x is not None else []
    return sorted(out, key=lambda u: (u[0] is None, u[0] or ""))


def finding_of(spec: dict, value, yes) -> bool:
    """Whether a unit has the line's finding: the yes of a yes/no line, a number beyond the spec's finding."""
    if spec["kind"] == "yesno":
        return bool(yes)
    f = spec.get("finding") or {}
    x = _num(value)
    if x is None:
        return False
    if "above" in f:
        return x > f["above"] + 1e-9
    if "below" in f:
        return x < f["below"] - 1e-9
    return False


def unit_target(spec: dict, target: dict | None) -> dict | None:
    """The per-unit target on the axis of the unit's values (AP46: the same number per unit): {better, value, range} for
    a number line read by its value, the finding's edge for a count of units with the finding when one such unit misses,
    None for a yes/no line, without a target or when its units do not match (`factor` None)."""
    from . import overlay as OV
    if not target or target.get("factor") is None or spec["kind"] != "number":
        return None
    f = target["factor"]
    if spec["compare"] == "value":
        if target.get("better") == "range" and isinstance(target.get("range"), (list, tuple)) and len(target["range"]) == 2:
            lo, hi = sorted(target["range"])
            return {"better": "range", "value": None, "range": [lo * f, hi * f]}
        if target.get("better") in ("lower", "higher") and _num(target.get("value")) is not None:
            return {"better": target["better"], "value": target["value"] * f, "range": None}
        return None
    if spec["compare"] == "count" and OV.mark_of(1, target) != "good":
        fd = spec.get("finding") or {}
        if "above" in fd:
            return {"better": "lower", "value": fd["above"], "range": None}
        if "below" in fd:
            return {"better": "higher", "value": fd["below"], "range": None}
    return None


def miss_of(spec: dict, target: dict | None, value, yes) -> bool | None:
    """Whether one unit misses the row's target (`overlay.mark_of`: good only when it meets it), read as `compare`
    says; None without a target or when the units do not match."""
    from . import overlay as OV
    if spec["compare"] == "check":
        return bool(yes)
    if not target or target.get("factor") is None:
        return None
    c = spec["compare"]
    if c == "count":
        x = 1 if finding_of(spec, value, yes) else 0
    elif c == "share":
        x = 0.0 if yes else 1.0
    else:
        x = value
    m = OV.mark_of(x, target)
    return None if m == "none" else m != "good"


def row_units(line: str, designs: list, target: dict | None, unit: str | None = None) -> dict:
    """The `units` field of a row (PERFORMANCE.md 8.5): the spec, the per-unit target on the axis (`target`) and per unit
    of the designs `designs` ([`overlay.Design`]) {apartment, design, room {key, name} or None, value, yes, miss}."""
    spec = spec_of(line, unit)
    vals = []
    for d in designs:
        for pl, x, yes in units_of(line, d):
            vals.append({"apartment": d.apartment, "design": d.design, "room": d.ref(pl) if pl is not None else None,
                         "value": x, "yes": finding_of(spec, x, yes), "miss": miss_of(spec, target, x, yes)})
    return dict(spec, target=unit_target(spec, target), values=vals)
