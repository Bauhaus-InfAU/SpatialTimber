"""The edit card's problem words in Python (H094): `problem_lines` is `problemLines` of
`apps/studio/web/src/studio/editor/check.ts` (H091) line for line, so a design agent's `tools/try.py` names a problem with
the words the architect reads on the edit card: the room as the canvas labels it ("Bedroom 2", "Child", "Hall"), what is
wrong and the numbers, most specific first. Its input is the check in the edit card's form (`edits.check_summary` with
`edits.check_detail`: `failed`, `failures`, `furnisher`, every room by the plan's letter); `room_names` is the canvas's
`roomNames` with `roomShort` (`apps/studio/web/src/studio/editor/cells.ts`, `apps/studio/web/src/design/model.ts`).

Numbers are written as the page writes them: `a1` as JavaScript's `toFixed(1)` (half up on the exact value, an
integer as it is), `mm` as `String(Math.round(v * 100) / 100)`. A change of the card's words is a change of both
files; `tests/unit/test_studio_problem_words.py` holds the card test's expected lines on the same golden file.

The rules of the plan's model M2 (rule sets `base-2026-10-21` and `base-2026-10-22`, docs/open_walls.md section 2, H117,
H127; R2 3, R3 3 and FREE 2 inside the walls take the words of R2, R3 and FREE, their values in m² and grid steps) have
their words here first, each the problem to fix rather than the rule's name: REACH (a room no door or opening leads
to), S1 2 (a room a free-standing wall cuts apart), DOOR 3 (a door that is a point or off the wall two rooms share),
DOORW (a door of the wrong width), OPENW (an opening too narrow to walk through), STUB (a wall piece beside an opening
too short), FREE (too little floor beside a free-standing wall), R13 2 (a second way between two rooms), R8 5 (a room
entered through a room that is not the hall, living room or studio), F60 2 and D1a 2 (the furniture of the furn2 run).
`apps/studio/web/src/studio/editor/check.ts` holds the same words since the studio's package (P3, H120).

A line the studio judges beside the checker's rules (a zone that misses its row, one of the studio's own checks, an
approved project check; `verdict.check`) gives its reasons one by one (`stc.text.reasons.studio_reasons`).
"""
from __future__ import annotations

import math
import re
from decimal import ROUND_HALF_UP, Decimal

from stc.text.reasons import _letter, studio_reasons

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

def problem_lines(check: dict | None, name, G: float = 0.625) -> list[dict]:
    """The problems of a check, most specific first, as `problemLines` gives them: [{text, room, title}], `room` the
    plan's letter (None: the apartment as a whole), `title` the line or rule it fails. `name(ch)`: the room's label,
    None for a letter the plan no longer has; `G` the grid in metres."""
    if not check:
        return []
    failed = check.get("failed") or []
    failures = check.get("failures")
    if failures is None:
        return [{"text": f.get("title"), "room": None, "title": None} for f in failed]

    def line_of(rule, prefer=None):
        if prefer:
            hit = next((f for f in failed if f.get("id") == prefer and rule in (f.get("rules") or [])), None)
            if hit is not None:
                return hit
        return next((f for f in failed if rule in (f.get("rules") or [])), None)

    def title_of(x):
        ln = line_of(x.get("rule"), "entrance-into-hub" if x.get("kind") == "entrance_not_hub" else None)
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

    def add(rank, text, room, title, x):
        if x is not None:
            told.add(id(x))
            rules.add(x.get("rule"))
        if text in seen:
            return
        seen.add(text)
        out.append((rank, len(out), {"text": text, "room": room, "title": title}))

    def length(k):
        return f"{mm(k * G)} m"

    for x in failures:
        n = room_name(x.get("room"), x.get("room_type"))
        v, pr = _num(x.get("value")), _num(x.get("param"))
        t = x.get("text") or ""
        title = title_of(x)
        room = x.get("room")
        rule = x.get("rule")
        if rule == "R2":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} m², at least {a1(pr)} m²", room, title, x)
        elif rule == "MAXAREA":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} m², at most {a1(pr)} m²", room, title, x)
        elif rule == "R3":
            if v is not None and pr is not None:
                add(0, f"{n}: {length(v)} wide, at least {length(pr)}", room, title, x)
        elif rule == "R7":
            if v is not None and pr is not None:
                add(0, f"{n}: no window, it has no facade; at least {length(pr)} of facade" if v == 0
                    else f"{n}: {length(v)} of facade, at least {length(pr)} for a window", room, title, x)
        elif rule == "S1":
            if v is not None:
                cells = re.search(r"\(its cells in (\d+)\)", t)
                if cells and int(cells.group(1)) < v:
                    add(0, f"{n}: a free-standing wall cuts it into {js(v)} parts; make the closed part a room of its own", room, title, x)
                else:
                    add(0, f"{n}: in {js(v)} pieces, it must be one", room, title, x)
        elif rule == "S2":
            holes = re.search(r"room\.holes (\d+)", t)
            pinch = re.search(r"room\.pinch_vertices (\d+)", t)
            bits = [b for b in (plural(int(holes.group(1)), "hole") if holes else "",
                                plural(int(pinch.group(1)), "pinch point") if pinch else "") if b]
            if bits:
                add(0, f"{n}: {and_list(bits)}, none allowed", room, title, x)
        elif rule == "R4'":
            if v is not None and pr is not None:
                add(0, f"{n}: {js(v)} corners, at most {js(pr)}", room, title, x)
        elif rule == "R6":
            if v is not None and pr is not None:
                add(0, f"{n}: {a1(v)} times as long as wide, at most {a1(pr)}", room, title, x)
        elif rule == "R10":
            if v is not None and pr is not None:
                add(0, f"{n}: {length(v)} along the living room, at least {length(pr)}", room, title, x)
        elif rule == "R13":
            k = re.search(r"has (\d+) doors?", t)
            two = _QUOTED2.findall(t)
            if k:
                add(0, f"{n} has no door" if int(k.group(1)) == 0 else f"{n} has {k.group(1)} doors, exactly one allowed", room, title, x)
            elif x.get("kind") == "second_way" and len(two) >= 2:
                by = "an opening" if "(an opening)" in t else "a door"
                add(0, f"{cap(room_name(two[0]))} and {room_name(two[1])}: a second way between them ({by}), one way into every room allowed",
                    room, title, x)
            elif x.get("kind") == "unreached":
                add(0, f"{n}: no way in from the entrance", room, title, x)
            elif x.get("kind") == "not_a_tree":
                add(1, "The doors and openings do not form one way into every room", None, title, x)
        elif rule == "REACH":
            if x.get("kind") == "unreached":
                add(0, f"{n}: cannot be reached from the entrance, no door or opening leads to it", room, title, x)
            elif x.get("kind") == "no_entrance_room":
                add(1, "No room lies behind the entrance", None, title, x)
        elif rule in ("OPENW", "STUB"):
            two = _QUOTED2.findall(t)
            if v is not None and pr is not None and len(two) >= 2:
                where = f"between the {room_name(two[0])} and the {room_name(two[1])}"
                if rule == "OPENW":
                    add(0, f"The opening {where}: {length(v)} wide, at least {length(pr)}", room, title, x)
                else:
                    add(0, f"The wall beside the opening {where}: {length(v)} long, at least {length(pr)}", room, title, x)
        elif rule == "FREE":
            if v is not None and pr is not None:
                add(0, f"{n}: the free-standing wall leaves {length(v)} beside it, at least {length(pr)}", room, title, x)
        elif rule == "DOORW":
            door = f"The door {('from the ' + room_name(x.get('from')) + ' ') if x.get('from') else ''}into the {n}"
            if v is not None and pr is not None:
                add(0, f"{door}: {plural(int(v), 'cell side')} wide ({length(v)}), it must be {js(pr)} ({length(pr)})", room, title, x)
            elif pr is not None:
                add(0, f"{door}: a point, it must be {js(pr)} cell sides ({length(pr)})", room, title, x)
        elif rule == "R8":
            if x.get("kind") == "unreached":
                add(0, f"{n}: not reachable from the entrance", room, title, x)
            elif x.get("kind") == "entered_from_non_hub":
                frm = re.search(r"entered from '([^'\s])'", t)
                via = f" through the {room_name(frm.group(1))}" if frm else ""
                add(0, f"{n} is entered{via}; it must be entered from the hall, living room or studio", room, title, x)
            elif x.get("kind") == "entrance_not_hub":
                allowed = re.search(r"must be one of \[(.*)\]", t)
                into = ""
                if allowed:
                    into = "; it must open into the " + or_list([room_short(re.sub(r"^'|'$", "", s.strip())) for s in allowed.group(1).split(",")])
                add(1, f"The entrance opens into the {n}{into}", room, title, x)
        elif rule == "R11":
            if isinstance(x.get("value"), str):
                add(1, f"The entrance opens into a kitchen (the {room_short(x['value'])}), never allowed", None, title, x)
        elif rule == "R12":
            w = re.search(r"spans (\d+) cell sides; it may take at most (\d+) \(([\d.]+) m", t)
            if w:
                add(1, f"The entrance is {w.group(1)} cell sides wide ({length(int(w.group(1)))}), at most {w.group(2)} ({w.group(3)} m)", None, title, x)
            elif t:
                add(1, "The entrance: " + re.sub(r"^entrance ", "", re.sub(r"^R12 (v\d+ )?", "", t)), None, title, x)
        elif rule == "DOOR":
            door = f"The door {('from the ' + room_name(x.get('from')) + ' ') if x.get('from') else ''}into the {n}"
            sides = re.search(r"\((\d+) entr(?:y|ies) at", t)
            end = re.search(r"door\.end_distance_grids ([\d.]+) \(needs >= ([\d.]+)\)", t)
            kind = x.get("kind")
            if kind == "not_on_a_side":
                add(0, f"{door}: a point, draw it on 2 cell sides ({length(2)}) of the wall the two rooms share", room, title, x)
            elif kind == "not_on_shared_wall":
                add(0, f"{door}: not on the wall the two rooms share", room, title, x)
            elif kind == "unknown_room":
                add(0, f"{door}: it names a room the plan does not have", room, title, x)
            elif kind == "point":
                fl = x.get("failed") or []
                why = ("not on a wall the two rooms share" if "door.on_shared_run" in fl else
                       f"on a wall shorter than {length(2)}" if "door.run_grids" in fl else
                       "too close to the end of the wall" if "door.end_distance_grids" in fl else
                       "it leads into an open kitchen" if "door.target_type" in fl else "it names a room the plan does not have")
                add(0, f"{door}: {why}", room, title, x)
            elif "door.form" in (x.get("failed") or []) and sides:
                add(0, f"{door}: {plural(int(sides.group(1)), 'cell side')}, it must be 2 ({length(2)}) of a wall the two rooms share", room, title, x)
            elif end:
                add(0, f"{door}: {length(float(end.group(1)))} from the end of the wall, at least {length(float(end.group(2)))}", room, title, x)
            else:
                add(0, f"{door}: {re.sub(r'^interior door: ', '', x.get('title') if x.get('title') is not None else 'not a valid door')}", room, title, x)
        elif rule == "R1":
            if x.get("kind") == "missing" and x.get("missing"):
                add(2, f"A {room_short(x['missing'])} is missing for the apartment type", None, title, x)
            elif x.get("kind") == "kitchens" and v is not None:
                add(2, f"Exactly one kitchen (Kitchen or Open kitchen), the plan has {js(v)}", None, title, x)
            elif x.get("extra"):
                k: dict = {}
                for e in x["extra"]:
                    k[room_short(e)] = k.get(room_short(e), 0) + 1
                add(2, "More rooms than the apartment type has: " + and_list([f"{c} {w}" if c > 1 else w for w, c in k.items()]), None, title, x)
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
            add(0, f"{room_name(ch)}: the furniture does not fit{tail}", ch, title_of(incomplete), incomplete)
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
        add(2, text, low[0][0] if low else None, title_of(x), x)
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
            for text, _code, _params in studio_reasons(f, name):
                add(3, text, f.get("room") or _letter(f, name), None, None)
            continue
        if any(r in rules and r not in shared for r in f.get("rules") or []) or f.get("title") in titled:
            continue
        why = f.get("why")
        why = why if why and not re.match(r"^[A-Z][\w']*(, [A-Z][\w']*)*: ", why, re.ASCII) else None
        quoted = re.search(r"'([^'\s])'", why) if why else None
        text = re.sub(r"'([^'\s])'", lambda m: name(m.group(1)) or m.group(1), why) if why else None
        own = f.get("title") if any(r in shared for r in f.get("rules") or []) else None   # the line of a shared rule keeps its title
        add(3, f"{f.get('title')}: {text}" if text else f.get("title"), quoted.group(1) if quoted and name(quoted.group(1)) else None, own, None)
    return [o[2] for o in sorted(out, key=lambda o: (o[0], o[1]))]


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
