"""The reasons of a check in two languages: the edit card's problem words with a code and its values beside them.

The checker's own words (the `notes` and `fit` of a target, a line's `why`, the zones' words) are written in
`floorplan/tools.py`, `floorplan/zones.py` and `evals/lightspace.py`, whose bytes stamp every stored fact: they are not
touched for a second language. This module is the wrapper instead. It reads what a failing item already carries
(`rule`, `kind`, `room`, `room_type`, `value`, `param`, `from`, `missing`, `extra`, `failed`, `text`) and gives, per
problem, the English words and beside them `{code, params}` for `stc.text.say`.

`problem_lines(check, name)` is the studio's `stc_studio.problem_words.problem_lines` (and the page's `problemLines`,
`apps/studio/web/src/studio/editor/check.ts`), line for line: this module is the table's home in stc from now on, so
any server can name a problem with the words the architect reads on the edit card. Its input is the check in the edit
card's form (`failed`, `failures`, `furnisher`, every room by the plan's letter). Numbers are written as the page
writes them: `a1` as JavaScript's `toFixed(1)` (half up on the exact value, an integer as it is), `mm` as
`String(Math.round(v * 100) / 100)`.

`problem_codes(check, name)` gives the same lines, each with `code`, `params` and `line` (the id of the criteria line
it fails, for the line's title in the other language). A problem has a code only when `say(code, params, "en")`
gives its English words again (compared with a trailing ".0" of a number left out: `a1` writes 9.0 where the template
writes 9); every other problem comes with `code` None and stays English. Without a code today:

- a sentence that lists rooms has a code since merge 3 (a numbered label takes its base's name and keeps its number,
  also inside `{rooms:list:roomshort}`): the lowest rooms of a furniture score (a code per number of rooms, no code
  when a room also names optional pieces), several single room types too many. Without a code stay: room types too
  many with a count among them ("2 Bedroom and Hall") and the rooms an entrance may open into when they are not hall,
  living room and studio. The pieces the furniture finds no place for are a list of piece names
  (`{pieces:list:piece}`, the name table `piece`, the same as ui's `PIECES`);
- an item the table does not know (the rule's own title and the checker's values) and a line no item explains with
  the checker's `why` after it: the checker's own words;
- the entrance's other faults under R12 and a door's other faults: the checker's own words.
"""
from __future__ import annotations

import math
import re
from decimal import ROUND_HALF_UP, Decimal

from . import message

FURNITURE_RULES = ("F60", "D1a")
_QUOTED2 = re.compile(r"'([^'\s])'")
_FURN_LEAF = ("apartment.furnisher.", "apartment.furn2.")


def room_short(name: str) -> str:
    """The canvas's word for a room type (`design/model.ts` roomShort)."""
    return (str(name).replace("Living room", "Living", 1).replace("Open kitchen", "Kitchen", 1).replace("Bathroom", "Bath", 1)
            .replace("Corridor", "Hall", 1).replace("Children", "Child", 1))


def room_names(plan: dict) -> dict:
    """{char: name} as the drawing names rooms ("Bedroom 2" where a type repeats), in the legend's order (`roomNames`)."""
    legend = (plan or {}).get("legend") or {}
    keys = list(legend)
    chars: list = []
    for row in (plan or {}).get("grid") or []:
        for ch in str(row):
            if ch not in ("#", ".") and ch not in chars:
                chars.append(ch)
    count: dict = {}
    for ch in chars:
        t = legend.get(ch) if isinstance(legend.get(ch), str) else "?"
        count[t] = count.get(t, 0) + 1
    seen: dict = {}
    out = {}
    for ch in sorted(chars, key=lambda c: (keys.index(c) if c in keys else 99, c)):
        t = legend.get(ch) if isinstance(legend.get(ch), str) else "?"
        seen[t] = seen.get(t, 0) + 1
        out[ch] = f"{t} {seen[t]}" if count[t] > 1 else t
    return out


def shown_names(plan: dict):
    """The card's `name`: the room's label on the canvas ("Child 1"), None for a letter the plan does not have."""
    names = room_names(plan)
    return lambda ch: room_short(names[ch]) if ch in names else None


# ------------------------------------------------------------------------------------------------ the numbers --

def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def js(v) -> str:
    """A number as JavaScript's String() writes it (10, 2.5, 1.88)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return str(v)
    if float(v).is_integer():
        return str(int(v))
    return repr(float(v))


def a1(v) -> str:
    """9.375 -> "9.4", 10 -> "10" (`toFixed(1)`: half up on the exact value)."""
    if float(v).is_integer():
        return str(int(v))
    return str(Decimal(float(v)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _round(v) -> int:
    """Math.round."""
    return int(math.floor(float(v) + 0.5))


def mm(v) -> str:
    """Metres: 1.875 -> "1.88", 2.5 -> "2.5"."""
    return js(_round(float(v) * 100) / 100)


def plural(n: int, w: str) -> str:
    return f"{n} {w}{'' if n == 1 else 's'}"


def and_list(xs) -> str:
    xs = list(xs)
    return "".join(xs) if len(xs) < 2 else ", ".join(xs[:-1]) + " and " + xs[-1]


def or_list(xs) -> str:
    xs = list(xs)
    return "".join(xs) if len(xs) < 2 else ", ".join(xs[:-1]) + " or " + xs[-1]


def cap(s: str) -> str:
    return s[0].upper() + s[1:] if s else s


# ----------------------------------------------------------------------------------------------- the problems --

_LABEL = re.compile(r"(.*?)( \d+)?", re.S)
_POINT0 = re.compile(r"(\d)\.0(?!\d)")
_HUBS = "the Hall, Living or Studio"


def _label(n) -> tuple:
    """A room's label as its name and its number: "Bedroom 2" -> ("Bedroom", " 2"), "Hall" -> ("Hall", "")."""
    m = _LABEL.fullmatch(str(n))
    return m.group(1), m.group(2) or ""


def _rp(n, key: str = "room", nr: str = "nr") -> dict:
    b, k = _label(n)
    return {key: b, nr: k}


def _n1(v):
    """The number `a1` writes, as a number (9.375 -> 9.4, 10 -> 10)."""
    s = a1(v)
    return float(s) if "." in s else int(s)


def _nm(v):
    """The number `mm` writes, as a number (1.875 -> 1.88)."""
    x = _round(float(v) * 100) / 100
    return int(x) if float(x).is_integer() else x


def _ns(s: str):
    """A number the checker wrote in its words, as a number when it reads the same again, else as written."""
    try:
        x = int(s) if re.fullmatch(r"-?\d+", s) else float(s)
    except ValueError:
        return s
    return x if js(x) == s else s


def same_words(a: str, b: str) -> bool:
    """Whether two sentences are the same but for a trailing ".0" of a number (`a1`'s 9.0 beside a template's 9)."""
    return a == b or _POINT0.sub(r"\1", a) == _POINT0.sub(r"\1", b)


def _letter(f: dict, name) -> str | None:
    """The first room a failed line's words name that the plan has."""
    m = _QUOTED2.search(str(f.get("why") or ""))
    return m.group(1) if m and name(m.group(1)) else None


def studio_reasons(f: dict, name) -> list[tuple]:
    """[(text, code, params)] of a failed line the studio judges beside the checker's rules (`parts`: its reasons), one
    per reason in the check's own words: a zone that misses its row ("Loggia: depth (clear width) 1.25 m, at least
    1.5 m", only what is not met), a line of the studio's own checks or an approved project check ("Largest loggia:
    Loggia 'z' has 7 m², above 5 m² for 2 rooms"). `code` None where the reason has none."""
    from . import checkwords as CW
    out = []
    zone = f.get("kind") == "zone"
    lead = (name(f.get("room")) if f.get("room") else None) or f.get("title") if zone else f.get("title")
    for part in f["parts"]:
        whole = CW.why_codes(part)
        for m in whole if all(x["code"] for x in whole) else [message(part)]:
            if zone:
                text, code, params = f"{lead}: {m['text']}", "problem.zone", dict(_rp(lead), why=m)
            elif f.get("no_verdict"):
                text, code, params = f"{lead}: no verdict ({m['text']})", "problem.line.no_verdict", {"line": f.get("id"), "why": m}
            else:
                text, code, params = f"{lead}: {m['text']}", "problem.line.why", {"line": f.get("id"), "why": m}
            out.append((text, code if m["code"] else None, params if m["code"] else {}))
    return out


def problem_codes(check: dict | None, name, G: float = 0.625, *, checked: bool = True) -> list[dict]:
    """The problems of a check, most specific first: [{text, room, title, line, code, params}]. `text`, `room` and
    `title` are `problem_lines`'s; `line` is the id of the criteria line the problem fails (None where none is known);
    `code` and `params` are for `stc.text.say`, `code` None where the words have no code (module text). `name(ch)`:
    the room's label, None for a letter the plan no longer has; `G` the grid in metres. `checked` False leaves out the
    comparison of each code's English with the words (for a test of the templates themselves)."""
    from . import say
    if not check:
        return []
    failed = check.get("failed") or []
    failures = check.get("failures")
    if failures is None:
        return [_coded({"text": f.get("title"), "room": None, "title": None, "line": f.get("id"), "code": "problem.line",
                        "params": {"line": f.get("id")}}, say, checked) for f in failed]

    def line_of(rule, prefer=None):
        if prefer:
            hit = next((f for f in failed if f.get("id") == prefer and rule in (f.get("rules") or [])), None)
            if hit is not None:
                return hit
        return next((f for f in failed if rule in (f.get("rules") or [])), None)

    def own_line(x):
        return line_of(x.get("rule"), "entrance-into-hub" if x.get("kind") == "entrance_not_hub" else None)

    def title_of(x):
        ln = own_line(x)
        t = ln.get("title") if ln is not None else None
        return t if t is not None else x.get("title")

    def room_name(ch, typ=None):
        n = name(ch) if ch else None
        if n is not None:
            return n
        return room_short(typ) if typ else "a room"

    out: list = []
    seen: set = set()
    told: set = set()
    rules: set = set()

    def add(rank, text, room, title, x, code=None, params=None, line=None):
        if x is not None:
            told.add(id(x))
            rules.add(x.get("rule"))
            ln = own_line(x)
            line = ln.get("id") if ln is not None else None
        if text in seen:
            return
        seen.add(text)
        out.append((rank, len(out), {"text": text, "room": room, "title": title, "line": line, "code": code, "params": dict(params or {})}))

    def length(k):
        return f"{mm(k * G)} m"

    def lm(k):
        return _nm(k * G)

    for x in failures:
        n = room_name(x.get("room"), x.get("room_type"))
        v, pr = _num(x.get("value")), _num(x.get("param"))
        t = x.get("text") or ""
        title = title_of(x)
        room = x.get("room")
        rule = x.get("rule")
        rp = _rp(n)
        if rule == "R2":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} m², at least {a1(pr)} m²", room, title, x, "problem.R2", dict(rp, v=_n1(v), p=_n1(pr)))
        elif rule == "MAXAREA":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} m², at most {a1(pr)} m²", room, title, x, "problem.MAXAREA", dict(rp, v=_n1(v), p=_n1(pr)))
        elif rule == "R3":
            if v is not None and pr is not None:
                add(0, f"{n}: {length(v)} wide, at least {length(pr)}", room, title, x, "problem.R3", dict(rp, v=lm(v), p=lm(pr)))
        elif rule == "R7":
            if v is not None and pr is not None:
                if v == 0:
                    add(0, f"{n}: no window, it has no facade; at least {length(pr)} of facade", room, title, x, "problem.R7.none", dict(rp, p=lm(pr)))
                else:
                    add(0, f"{n}: {length(v)} of facade, at least {length(pr)} for a window", room, title, x, "problem.R7", dict(rp, v=lm(v), p=lm(pr)))
        elif rule == "S1":
            if v is not None:
                cells = re.search(r"\(its cells in (\d+)\)", t)
                if cells and int(cells.group(1)) < v:
                    add(0, f"{n}: a free-standing wall cuts it into {js(v)} parts; make the closed part a room of its own", room, title, x,
                        "problem.S1.cut", dict(rp, v=v))
                else:
                    add(0, f"{n}: in {js(v)} pieces, it must be one", room, title, x, "problem.S1", dict(rp, v=v))
        elif rule == "S2":
            holes = re.search(r"room\.holes (\d+)", t)
            pinch = re.search(r"room\.pinch_vertices (\d+)", t)
            bits = [b for b in (plural(int(holes.group(1)), "hole") if holes else "",
                                plural(int(pinch.group(1)), "pinch point") if pinch else "") if b]
            if bits:
                p2 = dict(rp, **({"h": int(holes.group(1))} if holes else {}), **({"k": int(pinch.group(1))} if pinch else {}))
                add(0, f"{n}: {and_list(bits)}, none allowed", room, title, x,
                    "problem.S2.both" if holes and pinch else "problem.S2.holes" if holes else "problem.S2.pinch", p2)
        elif rule == "R4'":
            if v is not None and pr is not None:
                add(0, f"{n}: {js(v)} corners, at most {js(pr)}", room, title, x, "problem.R4", dict(rp, v=v, p=pr))
        elif rule == "R6":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} times as long as wide, at most {a1(pr)}", room, title, x, "problem.R6", dict(rp, v=_n1(v), p=_n1(pr)))
        elif rule == "R10":
            if v is not None and pr is not None:
                add(0, f"{n}: {length(v)} along the living room, at least {length(pr)}", room, title, x, "problem.R10", dict(rp, v=lm(v), p=lm(pr)))
        elif rule == "R13":
            k = re.search(r"has (\d+) doors?", t)
            two = _QUOTED2.findall(t)
            if k:
                if int(k.group(1)) == 0:
                    add(0, f"{n} has no door", room, title, x, "problem.R13.no_door", rp)
                else:
                    add(0, f"{n} has {k.group(1)} doors, exactly one allowed", room, title, x, "problem.R13.doors", dict(rp, n=_ns(k.group(1))))
            elif x.get("kind") == "second_way" and len(two) >= 2:
                by = "an opening" if "(an opening)" in t else "a door"
                first, second = cap(room_name(two[0])), room_name(two[1])
                add(0, f"{first} and {second}: a second way between them ({by}), one way into every room allowed",
                    room, title, x, "problem.R13.second_way." + ("opening" if by == "an opening" else "door"),
                    dict(_rp(first, "a", "anr"), **_rp(second, "b", "bnr")))
            elif x.get("kind") == "unreached":
                add(0, f"{n}: no way in from the entrance", room, title, x, "problem.R13.unreached", rp)
            elif x.get("kind") == "not_a_tree":
                add(1, "The doors and openings do not form one way into every room", None, title, x, "problem.R13.not_a_tree")
        elif rule == "REACH":
            if x.get("kind") == "unreached":
                add(0, f"{n}: cannot be reached from the entrance, no door or opening leads to it", room, title, x, "problem.REACH.unreached", rp)
            elif x.get("kind") == "no_entrance_room":
                add(1, "No room lies behind the entrance", None, title, x, "problem.REACH.no_entrance_room")
        elif rule in ("OPENW", "STUB"):
            two = _QUOTED2.findall(t)
            if v is not None and pr is not None and len(two) >= 2:
                where = f"between the {room_name(two[0])} and the {room_name(two[1])}"
                p2 = dict(_rp(room_name(two[0]), "a", "anr"), **_rp(room_name(two[1]), "b", "bnr"), v=lm(v), p=lm(pr))
                if rule == "OPENW":
                    add(0, f"The opening {where}: {length(v)} wide, at least {length(pr)}", room, title, x, "problem.OPENW", p2)
                else:
                    add(0, f"The wall beside the opening {where}: {length(v)} long, at least {length(pr)}", room, title, x, "problem.STUB", p2)
        elif rule == "FREE":
            if v is not None and pr is not None:
                add(0, f"{n}: the free-standing wall leaves {length(v)} beside it, at least {length(pr)}", room, title, x, "problem.FREE",
                    dict(rp, v=lm(v), p=lm(pr)))
        elif rule == "DOORW":
            door = f"The door {('from the ' + room_name(x.get('from')) + ' ') if x.get('from') else ''}into the {n}"
            dp = dict(rp, **(_rp(room_name(x.get("from")), "f", "fnr") if x.get("from") else {}))
            sfx = ".from" if x.get("from") else ""
            if v is not None and pr is not None:
                add(0, f"{door}: {plural(int(v), 'cell side')} wide ({length(v)}), it must be {js(pr)} ({length(pr)})", room, title, x,
                    "problem.DOORW" + sfx, dict(dp, k=int(v), v=lm(v), p=pr, pm=lm(pr)))
            elif pr is not None:
                add(0, f"{door}: a point, it must be {js(pr)} cell sides ({length(pr)})", room, title, x, "problem.DOORW.point" + sfx,
                    dict(dp, p=pr, pm=lm(pr)))
        elif rule == "R8":
            if x.get("kind") == "unreached":
                add(0, f"{n}: not reachable from the entrance", room, title, x, "problem.R8.unreached", rp)
            elif x.get("kind") == "entered_from_non_hub":
                frm = re.search(r"entered from '([^'\s])'", t)
                via = f" through the {room_name(frm.group(1))}" if frm else ""
                add(0, f"{n} is entered{via}; it must be entered from the hall, living room or studio", room, title, x,
                    "problem.R8.entered.via" if frm else "problem.R8.entered",
                    dict(rp, **(_rp(room_name(frm.group(1)), "a", "anr") if frm else {})))
            elif x.get("kind") == "entrance_not_hub":
                allowed = re.search(r"must be one of \[(.*)\]", t)
                into = ""
                if allowed:
                    into = "; it must open into the " + or_list([room_short(re.sub(r"^'|'$", "", s.strip())) for s in allowed.group(1).split(",")])
                code = "problem.R8.entrance" if not into else ("problem.R8.entrance.hubs" if into == "; it must open into " + _HUBS else None)
                add(1, f"The entrance opens into the {n}{into}", room, title, x, code, rp)
        elif rule == "R11":
            if isinstance(x.get("value"), str):
                add(1, f"The entrance opens into a kitchen (the {room_short(x['value'])}), never allowed", None, title, x, "problem.R11",
                    {"k": room_short(x["value"])})
        elif rule == "R12":
            w = re.search(r"spans (\d+) cell sides; it may take at most (\d+) \(([\d.]+) m", t)
            if w:
                add(1, f"The entrance is {w.group(1)} cell sides wide ({length(int(w.group(1)))}), at most {w.group(2)} ({w.group(3)} m)", None, title, x,
                    "problem.R12.width", {"n": _ns(w.group(1)), "v": lm(int(w.group(1))), "max": _ns(w.group(2)), "maxm": _ns(w.group(3))})
            elif t:
                add(1, "The entrance: " + re.sub(r"^entrance ", "", re.sub(r"^R12 (v\d+ )?", "", t)), None, title, x)
        elif rule == "DOOR":
            door = f"The door {('from the ' + room_name(x.get('from')) + ' ') if x.get('from') else ''}into the {n}"
            dp = dict(rp, **(_rp(room_name(x.get("from")), "f", "fnr") if x.get("from") else {}))
            sfx = ".from" if x.get("from") else ""
            sides = re.search(r"\((\d+) entr(?:y|ies) at", t)
            end = re.search(r"door\.end_distance_grids ([\d.]+) \(needs >= ([\d.]+)\)", t)
            kind = x.get("kind")
            if kind == "not_on_a_side":
                add(0, f"{door}: a point, draw it on 2 cell sides ({length(2)}) of the wall the two rooms share", room, title, x,
                    "problem.DOOR.not_on_a_side" + sfx, dict(dp, m=lm(2)))
            elif kind == "not_on_shared_wall":
                add(0, f"{door}: not on the wall the two rooms share", room, title, x, "problem.DOOR.not_on_shared_wall" + sfx, dp)
            elif kind == "unknown_room":
                add(0, f"{door}: it names a room the plan does not have", room, title, x, "problem.DOOR.unknown_room" + sfx, dp)
            elif kind == "point":
                fl = x.get("failed") or []
                why, wc = (("not on a wall the two rooms share", "shared") if "door.on_shared_run" in fl else
                           (f"on a wall shorter than {length(2)}", "short") if "door.run_grids" in fl else
                           ("too close to the end of the wall", "end") if "door.end_distance_grids" in fl else
                           ("it leads into an open kitchen", "open_kitchen") if "door.target_type" in fl else
                           ("it names a room the plan does not have", "unknown_room"))
                add(0, f"{door}: {why}", room, title, x, f"problem.DOOR.point.{wc}{sfx}", dict(dp, **({"m": lm(2)} if wc == "short" else {})))
            elif "door.form" in (x.get("failed") or []) and sides:
                add(0, f"{door}: {plural(int(sides.group(1)), 'cell side')}, it must be 2 ({length(2)}) of a wall the two rooms share", room, title, x,
                    "problem.DOOR.form" + sfx, dict(dp, k=int(sides.group(1)), m=lm(2)))
            elif end:
                add(0, f"{door}: {length(float(end.group(1)))} from the end of the wall, at least {length(float(end.group(2)))}", room, title, x,
                    "problem.DOOR.end" + sfx, dict(dp, v=lm(float(end.group(1))), p=lm(float(end.group(2)))))
            else:
                add(0, f"{door}: {re.sub(r'^interior door: ', '', x.get('title') if x.get('title') is not None else 'not a valid door')}", room, title, x)
        elif rule == "R1":
            if x.get("kind") == "missing" and x.get("missing"):
                add(2, f"A {room_short(x['missing'])} is missing for the apartment type", None, title, x, "problem.R1.missing",
                    {"m": room_short(x["missing"])})
            elif x.get("kind") == "kitchens" and v is not None:
                add(2, f"Exactly one kitchen (Kitchen or Open kitchen), the plan has {js(v)}", None, title, x, "problem.R1.kitchens", {"v": v})
            elif x.get("extra"):
                k: dict = {}
                for e in x["extra"]:
                    k[room_short(e)] = k.get(room_short(e), 0) + 1
                code, p2 = None, {}
                if len(k) > 1 and all(c == 1 for c in k.values()):
                    code, p2 = "problem.R1.extra.list", {"rooms": list(k)}
                if len(k) == 1:
                    (w1, c1), = k.items()
                    code, p2 = ("problem.R1.extra.n", {"n": c1, "room": w1}) if c1 > 1 else ("problem.R1.extra", {"room": w1})
                add(2, "More rooms than the apartment type has: " + and_list([f"{c} {w}" if c > 1 else w for w, c in k.items()]), None, title, x,
                    code, p2)
    # the furniture: the rooms where it finds no place, the score against its threshold
    fu = check.get("furnisher")
    furn = [x for x in failures if x.get("rule") in FURNITURE_RULES]

    def leaf(k):
        return next((x for x in furn if k in (x.get("failed") or [])), None)
    incomplete = leaf("apartment.furnisher.complete") or leaf("apartment.furn2.complete")
    rooms = [(ch, r) for ch, r in ((fu or {}).get("rooms") or {}).items() if isinstance(r, dict) and r.get("complete") is False]
    if incomplete is not None:
        for ch, r in rooms:
            steps = r.get("missing_steps") or []
            s = _num(r.get("score"))
            tail = f": no place for {and_list(steps)}" if steps else (f" (score {a1(s)})" if s is not None else "")
            code = "problem.furniture.room.pieces" if steps else ("problem.furniture.room.score" if s is not None else "problem.furniture.room")
            add(0, f"{room_name(ch)}: the furniture does not fit{tail}", ch, title_of(incomplete), incomplete, code,
                dict(_rp(room_name(ch)), **({"pieces": [str(x) for x in steps]} if steps else {"s": _n1(s)} if s is not None else {})))
    for x in furn:
        fl = x.get("failed") or []
        if fl and all(k == "ruleset:valid" or k in ("apartment.furnisher.score", "apartment.furn2.score")
                      or (k in ("apartment.furnisher.complete", "apartment.furn2.complete") and len(rooms) > 0) for k in fl):
            told.add(id(x))
            rules.add(x.get("rule"))
        if "apartment.furnisher.score" not in fl and "apartment.furn2.score" not in fl:
            continue
        thr = re.search(r"apartment\.(?:furnisher|furn2)\.score \S+ \(needs >= ([\d.]+)\)", x.get("text") or "")
        s = _num((fu or {}).get("score"))
        limit = float(thr.group(1)) if thr else None
        low = []
        if fu and limit is not None:
            low = sorted([(ch, r) for ch, r in (fu.get("rooms") or {}).items() if isinstance(r, dict) and _num(r.get("score")) is not None
                          and r["score"] < limit], key=lambda cr: cr[1]["score"])[:3]
        head = f"Furniture score {a1(s) if s is not None else 'not computed'}" + (f", the threshold is {a1(limit)}" if limit is not None else "")
        text = f"{head}: lowest rooms " + ", ".join(f"{room_name(ch)} {_round(r['score'])}" + (f" ({r['missing_optional_words']})" if r.get("missing_optional_words") else "")
                                                    for ch, r in low) if low else head
        code = ("problem.furniture.score" if s is not None else "problem.furniture.none") + (".limit" if limit is not None else "")
        pp = dict(({"s": _n1(s)} if s is not None else {}), **({"t": _n1(limit)} if limit is not None else {}))
        if low:      # the lowest rooms (at most three), each with its score: a code per number of rooms
            plain = s is not None and not any(r.get("missing_optional_words") for _ch, r in low)
            code = f"problem.furniture.score.lowest.{len(low)}" if plain else None
            for i, (ch, r) in enumerate(low):
                pp.update({f"r{i + 1}": room_name(ch), f"s{i + 1}": int(_round(r["score"]))})
        add(2, text, low[0][0] if low else None, title_of(x), x, code, pp if code else {})
    # a failing item the words above do not know: the rule's own title and the check's values
    for x in failures:
        if id(x) in told:
            continue
        t = x.get("text") or ""
        detail = "): ".join(t.split("): ")[1:]) or t
        lead = f"{room_name(x.get('room'), x.get('room_type'))}: " if x.get("room") else ""
        ln = line_of(x.get("rule"))
        add(3, f"{lead}{cap(x.get('title') if x.get('title') is not None else x.get('rule'))}" + (f" ({detail})" if detail else ""),
            x.get("room"), ln.get("title") if ln is not None else None, x)
    # a line not met that no item explains: its title, with what the check says of it
    titled = {o[2]["title"] for o in out}
    # a rule two failed lines share (two ticked lines that add the same rule): its words carry one line's title, so the
    # other line is named by its own title (H208)
    shared = {r for r in {r for f in failed for r in f.get("rules") or []} if sum(r in (f.get("rules") or []) for f in failed) > 1}
    for f in failed:
        if f.get("parts"):      # judged by the studio beside the checker's rules: its reasons one by one, as they are
            for text, code, params in studio_reasons(f, name):
                add(3, text, f.get("room") or _letter(f, name), None, None, code, params, line=f.get("id"))
            continue
        if any(r in rules and r not in shared for r in f.get("rules") or []) or f.get("title") in titled:
            continue
        why = f.get("why")
        why = why if why and not re.match(r"^[A-Z][\w']*(, [A-Z][\w']*)*: ", why, re.ASCII) else None
        quoted = re.search(r"'([^'\s])'", why) if why else None
        text = re.sub(r"'([^'\s])'", lambda m: name(m.group(1)) or m.group(1), why) if why else None
        own = f.get("title") if any(r in shared for r in f.get("rules") or []) else None   # the line of a shared rule keeps its title
        add(3, f"{f.get('title')}: {text}" if text else f.get("title"), quoted.group(1) if quoted and name(quoted.group(1)) else None, own, None,
            None if text else "problem.line", None if text else {"line": f.get("id")}, line=f.get("id"))
    return [_coded(o[2], say, checked) for o in sorted(out, key=lambda o: (o[0], o[1]))]


def _coded(p: dict, say, checked: bool) -> dict:
    """`p` with its code kept only when the code's English gives the words again (`same_words`)."""
    if p["code"] is not None and checked:
        try:
            ok = isinstance(p["text"], str) and same_words(say(p["code"], p["params"], "en"), p["text"])
        except KeyError:
            ok = False
        if not ok:
            p = dict(p, code=None, params={})
    elif p["code"] is None:
        p = dict(p, params={})
    return p


def problem_lines(check: dict | None, name, G: float = 0.625) -> list[dict]:
    """The problems of a check, most specific first, as the page's `problemLines` gives them: [{text, room, title}],
    `room` the plan's letter (None: the apartment as a whole), `title` the line or rule it fails. `name(ch)`: the room's
    label, None for a letter the plan no longer has; `G` the grid in metres."""
    return [{"text": p["text"], "room": p["room"], "title": p["title"]} for p in problem_codes(check, name, G, checked=False)]


def furniture_notes(check: dict | None, name) -> list[str]:
    """The rooms the Furnisher lets do without a piece, one line each with its points off (`furnitureNotes`; H212, IN49:
    the dining table of a 1-room apartment's living room): "Living room: no dining table, 10 points off the room score".
    Notes, not problems: such a room counts as furnished. `name(ch)`: the room's label, None for a letter the plan no
    longer has (the letter is then shown)."""
    out = []
    for ch, r in (((check or {}).get("furnisher") or {}).get("rooms") or {}).items():
        if isinstance(r, dict) and r.get("missing_optional_words"):
            out.append(f"{name(ch) or ch}: {r['missing_optional_words']}")
    return out


def verdict_words(check: dict | None, problems: list | None = None) -> str:
    """The card's verdict for a check that ended (`verdictWords`): "Valid, target met", "Not valid: 2 lines not met"."""
    if problems:
        return f"Not a plan yet: {problems[0]}"
    if not check or check.get("valid") is None:
        return "Not judged"
    if not check["valid"]:
        k = len(check.get("failed") or [])
        return f"Not valid: {k} line{'' if k == 1 else 's'} not met"
    return "Valid, target met" if check.get("target_met") else "Valid, target not met"


def verdict_code(check: dict | None, problems: list | None = None) -> dict:
    """`verdict_words` with its code: {text, code, params}. The verdict of a drawing that is not a plan yet names the
    plan's own first problem and has no code."""
    text = verdict_words(check, problems)
    if problems:
        return {"text": text, "code": None, "params": {}}
    if not check or check.get("valid") is None:
        return {"text": text, "code": "verdict.not_judged", "params": {}}
    if not check["valid"]:
        return {"text": text, "code": "verdict.not_valid", "params": {"n": len(check.get("failed") or [])}}
    return {"text": text, "code": "verdict.valid.target" if check.get("target_met") else "verdict.valid.no_target", "params": {}}
