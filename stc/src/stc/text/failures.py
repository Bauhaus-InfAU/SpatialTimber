"""The FAIL lines of a check in plain sentences, for a page that lists them (the Check tab above its table).

A check keeps its failures as the checker prints them (`floorplan/tools.py plan_failures`, `designer/check.py
rule_messages`), and the designing agent reads them so: the rule's id, version and title, then either a sentence
("FAIL SLEEPH Bedroom 'a' is reached only through the living room 'e'") or the names of the measures that missed
("FAIL D1a v2 (quality gate D1 (a) ...): apartment.furn2.complete False (needs == True); apartment.furn2.score 83.82
(needs >= 90)"). A visitor reads neither rule ids nor variables, so this module says each line anew, in both languages:

    failure_codes(lines) -> [[{text, code, params}, ...], ...]

one list per failure, its parts to be joined with "; ". `text` is the plain English sentence (the code's own template,
filled), not the checker's line: the English page shows it too. The stored line is never changed. The words after a
rule's title that the checker words well already are read by `checkwords` (a room under its minimum, the furniture that
finds no place, the design rules' sentences); a sentence that does not name a room of its own gets the rule's name
before it (the name table `rule`: "Entrance into a hall: the entrance opens into ..."). A line of a known rule in a form
no row reads says the rule's name and "not met"; a line of no known rule stays as it is, without "FAIL" and without a
code. A sentence that several lines would give (a plan of which many cells lie outside the outline) stands once.

`tests/unit/test_text_failures.py` makes the lines of every rule with the checker itself and holds each against its row.
"""
from __future__ import annotations

import re

from . import message, names, say
from .checkwords import _N, _parts_coded

G = 0.625           # metres of a grid step (`stc.plan2.G`): what the rules count in cell sides, the page says in metres
_RULE = re.compile(r"FAIL (?P<rule>[A-Za-z][\w']*)(?:/R9)?(?P<ver> v\d+(?= \())?:? ?")
_WHO = r"room '(?P<c>[^'\s])' \((?P<room>[^()]+)\)"
_VALUE = rf": value (?P<v>{_N}), needs (?P<p>{_N})"
_LEAF = re.compile(r"(?P<leaf>[a-z]+(?:\.\w+)+) (?P<value>.*?) \(needs (?P<op>\S+) (?P<param>[^()]*)\)")
_DOOR = r"door of room '(?P<c>[^'\s])' from '(?P<d>[^'\s])'"
_HUBS = r"\['Corridor', 'Living room', 'Studio'\]"


def _m(steps) -> float:
    """Grid steps in metres, to the millimetre (one step is 0.625 m)."""
    return _tidy(round(float(steps) * G + 1e-9, 3))


def _tidy(v):
    v = float(v)
    return int(v) if v.is_integer() else v


# (the rules a row serves, the pattern of what stands after the rule's title, its code, how a group is said): a group
# is a number or words as written unless it is named here: "type" a room type by the checker's id, "m" grid steps in
# metres, "2" a number to two digits
ROWS = [
    (("S1",), rf"{_WHO} is in (?P<v>\d+) pieces \(its cells in .*\)", "check.failure.pieces", {}),
    (("S1",), rf"{_WHO}: value (?P<v>\d+), needs 1", "check.failure.pieces", {}),
    (("S2",), rf"{_WHO}: room\.holes (?P<h>\d+) \(needs == 0\); room\.pinch_vertices (?P<k>\d+) \(needs == 0\)", "check.failure.holes_pinch", {}),
    (("S2",), rf"{_WHO}: room\.holes (?P<h>\d+) \(needs == 0\)", "check.failure.holes", {}),
    (("S2",), rf"{_WHO}: room\.pinch_vertices (?P<k>\d+) \(needs == 0\)", "check.failure.pinch", {}),
    (("R4'",), _WHO + _VALUE, "check.failure.corners", {}),
    (("R6",), _WHO + _VALUE, "check.failure.elongated", {"v": "2"}),
    (("R7",), rf"{_WHO}: value 0, needs (?P<p>{_N})", "check.failure.window.none", {"p": "m"}),
    (("R7",), _WHO + _VALUE, "check.failure.window", {"v": "m", "p": "m"}),
    (("R10",), _WHO + _VALUE, "check.failure.kitchen_contact", {"v": "m", "p": "m"}),
    (("R1",), r"missing (?P<room>.+)", "check.failure.room_missing", {}),
    (("R1",), r"needs exactly one kitchen \(Kitchen or Open kitchen\), has 0", "check.failure.kitchens.none", {}),
    (("R1",), r"needs exactly one kitchen \(Kitchen or Open kitchen\), has (?P<v>\d+)", "check.failure.kitchens", {}),
    (("R1",), r"programme", "check.failure.programme", {}),
    (("R8", "REACH"), r"no room owns the entrance door cells", "check.failure.entrance_no_room", {}),
    (("R8",), rf"entrance opens into '(?P<c>[^'\s])' \((?P<room>[^()]+)\); must be one of {_HUBS}", "check.failure.entrance_room", {}),
    (("R8",), rf"{_WHO} entered from '(?P<d>[^'\s])' \((?P<a>[^()]+)\), which is not a hub", "check.failure.entered", {"a": "type"}),
    (("R8",), rf"{_WHO} not reachable", "check.failure.unreached", {}),
    (("REACH",), rf"{_WHO} cannot be reached from the entrance: no door or opening leads to it", "check.failure.unreached.no_door", {}),
    (("R11",), r":? ?(?:apartment\.entrance_room_type|value) .*", "check.failure.entrance_kitchen", {}),
    (("R12",), r"the drawing has no entrance entry .*", "check.failure.entrance_missing", {}),
    (("R12",), r"entrance (?:spans|has) (?P<v>\d+) cell sides?; it (?:may take at most|needs exactly) (?P<p>\d+) .*", "check.failure.entrance_width", {"v": "m", "p": "m"}),
    (("R12",), r"entrance: no door wall is known for this outline.*", "check.failure.entrance_no_wall", {}),
    (("R12",), r"entrance side at \[.*\] is not on the apartment outline", "check.failure.entrance_outline", {}),
    (("R12",), r"entrance side at \[.*\] is not on the door wall .*", "check.failure.entrance_wall", {}),
    (("R12",), r"entrance side at \[.*\] is off the grid: .*|entrance side .*: 'at' must be \[x, y\] in grid units", "check.failure.entrance_grid", {}),
    (("R12",), r"entrance: the two sides .* are not consecutive on one straight stretch of the door wall", "check.failure.entrance_straight", {}),
    (("R12",), r"entrance: both sides must name the same room .*|entrance: the cells behind the opening belong to .*", "check.failure.entrance_two_rooms", {}),
    (("R13",), rf"{_WHO} has 0 doors; every room .*", "check.failure.no_door", {}),
    (("R13",), rf"{_WHO} has (?P<n>\d+) doors; every room .*", "check.failure.doors", {}),
    (("R13",), rf"{_WHO} has no way in from the entrance", "check.failure.unreached", {}),
    (("R13",), r"rooms '(?P<c>[^'\s])' \((?P<room>[^()]+)\) and '(?P<d>[^'\s])' \((?P<a>[^()]+)\) are joined by a second way \(a door\): .*",
     "check.failure.second_way.door", {"a": "type"}),
    (("R13",), r"rooms '(?P<c>[^'\s])' \((?P<room>[^()]+)\) and '(?P<d>[^'\s])' \((?P<a>[^()]+)\) are joined by a second way \(an opening\): .*",
     "check.failure.second_way.opening", {"a": "type"}),
    (("R13",), r"the doors and openings do not form a tree from the entrance", "check.failure.not_a_tree", {}),
    (("DOOR",), rf"{_DOOR} names a room the plan does not have", "check.failure.door_unknown_room", {}),
    (("DOOR",), rf"{_DOOR} is a point, not on cell sides", "check.failure.door_point", {}),
    (("DOOR",), rf"{_DOOR} does not lie on the wall the two rooms share", "check.failure.door_wall", {}),
    (("DOOR",), rf"\w+ door(?: point)? of room '(?P<c>[^'\s])' from '(?P<d>[^'\s])' .*", "check.failure.door_place", {}),
    (("DOORW",), rf"{_DOOR} is a point, not \d+ cell sides", "check.failure.door_point", {}),
    (("DOORW",), rf"{_DOOR} is (?P<v>\d+) cell sides? wide; exactly (?P<p>\d+)", "check.failure.door_width", {"v": "m", "p": "m"}),
    (("OPENW",), r"the opening between '(?P<c>[^'\s])' and '(?P<d>[^'\s])' is (?P<v>\d+) cell side\(s\) wide; at least (?P<p>\d+)",
     "check.failure.opening_width", {"v": "m", "p": "m"}),
    (("STUB",), r"the wall left beside the opening between '(?P<c>[^'\s])' and '(?P<d>[^'\s])' at .* is (?P<v>\d+) cell side\(s\); at least (?P<p>\d+)",
     "check.failure.wall_beside", {"v": "m", "p": "m"}),
    (("FREE",), rf"the free-standing wall in {_WHO} leaves (?P<v>{_N}) grid\(s\)(?: of floor between the wall faces)? beside it; at least (?P<p>{_N})",
     "check.failure.free_wall", {"v": "m", "p": "m"}),
    (("parse",), r"unknown room or zone type '(?P<t>[^']+)' .*|the zone type '(?P<t2>[^']+)' is not ticked in .*", "check.failure.unreadable.type", {}),
    (("parse",), r"cell \(\d+,\d+\) is (?:inside|outside) the apartment but marked .*|\d+ apartment cells unassigned"
                 r"|grid has \d+ rows, shape needs .*|row \d+ .* has \d+ chars, needs .*", "check.failure.unreadable.outline", {}),
    (("parse",), r".*", "check.failure.unreadable", {}),
]
_ROWS = [(rules, re.compile(rx, re.S), code, kinds) for rules, rx, code, kinds in ROWS]
FURNITURE = ("D1a", "F60")
SOLID = "the rule set's valid rules do not all pass"


def _names() -> dict:
    """The English names of a plain sentence: a furniture piece by its name, not the furniture program's id ("Dining
    table" for Dining, "Washbasin" for Sinc)."""
    n = names("en")
    return dict(n, piece=n["piecename"])


def _msg(code: str, params: dict | None = None) -> dict:
    return message(say(code, params or {}, "en", _names()), code, params)


def _title_end(line: str, at: int) -> int:
    """Where the title in brackets that starts at `at` ends (it may hold brackets itself); `at` when there is none."""
    if line[at:at + 1] != "(":
        return at
    depth = 0
    for i in range(at, len(line)):
        depth += {"(": 1, ")": -1}.get(line[i], 0)
        if depth == 0:
            return i + 1
    return at


def _furniture(words: str) -> list | None:
    """What the furniture line says by its measures: the score against its threshold first, then whether every room is
    furnished; None for other words (a room's own, which `checkwords` reads)."""
    leaves = {m.group("leaf").rsplit(".", 1)[-1]: (m.group("value"), m.group("param")) for m in _LEAF.finditer(words)}
    parts = []
    if "score" in leaves:
        v, p = leaves["score"]
        num = re.fullmatch(_N, v)
        parts.append(_msg("check.failure.score", {"v": _tidy(v), "p": _tidy(p)}) if num and re.fullmatch(_N, p)
                     else _msg("check.failure.score.none", {"p": _tidy(p) if re.fullmatch(_N, p) else p}))
    if "error" in leaves:
        parts.append(_msg("check.failure.furniture_error"))
    if "complete" in leaves:
        parts.append(_msg("check.failure.incomplete"))
    if not parts and SOLID in words:
        parts.append(_msg("check.failure.other_rule"))
    return parts or None


def _headed(rule: str, parts: list) -> list:
    """`parts` with the rule's name before the first when that one starts in small letters: a sentence that names no
    room and no subject of its own."""
    first = parts[0]
    if first["text"][:1].islower():
        parts = [_msg("check.failure.head", {"rule": rule, "words": first}), *parts[1:]]
    return parts


def failure(line: str) -> list:
    """The parts of one FAIL line as messages (module text)."""
    m = _RULE.match(line) if isinstance(line, str) else None
    rule = m.group("rule") if m else None
    if m is None or rule not in names("en")["rule"]:
        text = str(line)
        return [message(text[5:] if text.startswith("FAIL ") else text)]
    at = _title_end(line, m.end()) if m.group("ver") else m.end()
    words = line[at:].strip()
    if rule in FURNITURE:
        parts = _furniture(words)
        if parts:
            return _headed(rule, parts)
    said = _parts_coded(words) if words else None
    if said:
        return _headed(rule, [_msg(x.code, dict(x.params)) for x in said])
    for rules, rx, code, kinds in _ROWS:
        hit = rx.fullmatch(words) if rule in rules else None
        if hit is None:
            continue
        params = {}
        for k, v in hit.groupdict().items():
            if v is None:
                continue
            kind = kinds.get(k) or ("type" if k == "room" else None)
            if kind == "type":
                if v not in names("en")["roomtype"]:
                    break
                params[k] = v
            elif kind == "m":
                params[k] = _m(v)
            elif kind == "2":
                params[k] = _tidy(round(float(v) + 1e-9, 2))
            else:
                params[k.rstrip("2")] = _tidy(v) if re.fullmatch(_N, v) else v
        else:
            return _headed(rule, [_msg(code, params)])
    return [_msg("check.failure.other", {"rule": rule})]


def failure_codes(lines) -> list:
    """[[{text, code, params}, ...], ...] of a check's `failures`: each failure's parts, to be joined with "; "; the
    same sentence once. [] for no failures."""
    out, seen = [], set()
    for line in lines or []:
        parts = failure(line)
        key = "; ".join(p["text"] for p in parts)
        if key not in seen:
            seen.add(key)
            out.append(parts)
    return out
