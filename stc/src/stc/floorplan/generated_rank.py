"""Ranking of generated layouts (G2): which of the first N tries to show for an apartment.

2026-12-12: "for the sake of presenting some layout be fine with anything that at least has the right number of
rooms", and "fine with taking the best of the first N attempts"; an imperfect layout is shown with a clear marker of the
lines it breaks. So:

1. A hard filter (`room_count`): the plan is readable (converted, and the checker did not call it unreadable) and has
   the rooms of the brief's type: exactly 1 living room (a studio in a 1-room apartment), exactly N - 1 bedrooms and
   children's rooms together in an N-room apartment, at least one kitchen (separate or open) and at least one bathroom.
   G5 (G4 bug 2): where the project's programme-rooms is ticked, the filter is that line's programme instead
   (`programme_ok`: the table's counts per apartment type, the line's number of kitchens), so a plan with two kitchens
   or a bathroom too many is not shown as of the right programme while the checker says it breaks the line.
2. A score (`score`): the sum of the weights of the lines the studio's judge says it breaks (`LINE_WEIGHTS`; access and
   programme heavy, sizes and light medium, shape light), lower is better; then the number of single failures the
   checker names in those lines (each room it lists), then the order the tries came in. A line that fails by exactly
   the rules another broken line fails by is counted once (G5, G4 bug 3, `counted`).
3. A plan that complies comes before every other (`rank_key`).
4. G7 (review round 3): a plan whose living room is smaller than its largest bedroom or children's room weighs
   `LIVING_WEIGHT` more in the score of `rank_key` (a term of the ranking only, not a line of the studio's criteria;
   about the weight of bedroom-largest), so of two plans otherwise alike the one with the larger living room is shown.

The weights are a proposal for the architect; an unknown line weighs `DEFAULT_WEIGHT`; the aggregates of the judge ("not
valid", "target not met", "does not comply") weigh nothing, they only repeat the lines.
"""
from __future__ import annotations

import re
from collections import Counter

LINE_WEIGHTS = {
    # access, programme and a plan the tools read: heavy
    "unreadable": 100.0, "programme-rooms": 10.0, "reach-through-circulation": 10.0, "entrance-into-hub": 10.0,
    "entrance-into-hall": 10.0, "entrance-on-door-wall": 10.0, "interior-door-form": 10.0, "room-one-piece": 10.0,
    "no-hole-or-pinch": 10.0, "sleeping-rooms-off-the-hall": 6.0, "kitchen-off-living-open": 6.0,
    "private-rooms-enclosed": 6.0, "opening-width": 6.0, "open-kitchen-contact": 6.0,
    # sizes, light, furniture, zones: medium
    "min-room-area": 4.0, "min-room-width": 4.0, "window-habitable": 4.0, "free-wall-passage": 4.0, "bedroom-largest": 3.0,
    "furniture-quality-threshold": 3.0, "loggia": 2.0, "loggia-on-facade": 2.0, "loggia-entry": 2.0,
    "storage-room-entry": 2.0,
    # shape: light
    "max-elongation": 1.0, "max-corners": 1.0, "no-hall-on-facade": 1.0, "max-room-area": 1.0, "max-hall-width": 1.0,
    "short-hall": 1.0, "no-wall-jog": 1.0, "one-door-per-room": 1.0, "wall-beside-opening": 1.0,
}
AGGREGATES = ("not valid", "target not met", "does not comply")
DEFAULT_WEIGHT = 3.0
PROGRAMME_FILTER = True     # G5: the hard filter is the programme of programme-rooms (when ticked)
DEDUPE = True               # G5: a line failing only by rules another broken line fails by counts once
LIVING_RANK = True          # G7: a living room smaller than the largest bedroom weighs LIVING_WEIGHT in the ranking
LIVING_WEIGHT = 3.0
LIVING = ("Living room", "Studio")
BEDS = ("Bedroom", "Children")
KITCHENS = ("Kitchen", "Open kitchen")


def room_count(plan: dict | None, apt_type: str | None, limits: dict | None = None) -> tuple[bool, str]:
    """(ok, why not) of the hard filter (module text, 1). G5 (G4 bug 2): with `limits` (`generated_repair.limits_of`)
    whose programme-rooms is ticked, the plan's rooms must be the programme that line asks for (`programme_ok`), so the
    filter and the line agree; else the room count of G2."""
    prog = (limits or {}).get("programme") if PROGRAMME_FILTER else None
    if plan and prog and prog.get("ticked") and (prog.get("counts") or {}).get(apt_type):
        return programme_ok(plan, apt_type, prog)
    if not plan:
        return False, "no plan"
    t = Counter((plan.get("legend") or {}).values())
    try:
        n = int(str(apt_type)[0])
    except (TypeError, ValueError):
        return False, f"apartment type {apt_type!r}"
    why = []
    liv = sum(t[x] for x in LIVING)
    beds = sum(t[x] for x in BEDS)
    if liv != 1:
        why.append(f"{liv} living rooms")
    if beds != n - 1:
        why.append(f"{beds} bedrooms where {n - 1}")
    if not sum(t[x] for x in KITCHENS):
        why.append("no kitchen")
    if not t["Bathroom"]:
        why.append("no bathroom")
    return not why, "; ".join(why)


def programme_ok(plan: dict, apt_type: str | None, prog: dict) -> tuple[bool, str]:
    """(ok, why not) of a plan's rooms against the programme of programme-rooms (the table's counts per apartment type,
    `roomtypes.programme`, and the line's number of kitchens, separate and open together); zones are not counted."""
    t = Counter((plan.get("legend") or {}).values())
    counts = (prog.get("counts") or {}).get(apt_type) or {}
    kit = prog.get("kitchens")
    why = []
    for ty, (lo, hi) in counts.items():
        if ty is None:
            continue
        n = t[ty]
        if ty in KITCHENS and kit is not None:
            if hi == 0 and n:
                why.append(f"{n} {ty} where none")
            continue
        if n < lo or (hi is not None and n > hi):
            want = f"{lo}" if hi == lo else (f"{lo} or more" if hi is None else f"{lo} to {hi}")
            why.append(f"{n} {ty} where {want}")
    if kit is not None and sum(t[x] for x in KITCHENS) != kit:
        why.append(f"{sum(t[x] for x in KITCHENS)} kitchens where {kit}")
    known = set(counts) | {"Loggia", "Storage room"}
    for ty, n in t.items():
        if ty not in known:
            why.append(f"{n} {ty} the programme does not know")
    return not why, "; ".join(why)


def weight(line: str) -> float:
    if line in AGGREGATES:
        return 0.0
    return LINE_WEIGHTS.get(line, DEFAULT_WEIGHT)


def items_of(why) -> int:
    """How many single failures the checker names in one line's words ("R3: fail: Bedroom 'a' ...; Hall 'c' ...": 2)."""
    w = str(why or "")
    if "fail:" not in w:
        return 1
    return max(1, w.split("fail:", 1)[1].count(";") + 1)


def rules_failing(why) -> set | None:
    """The rules a line's words say fail ("R8, R11: fail, pass": {"R8"}; "R8: fail: ...": {"R8"}), None when the
    words do not have that form."""
    w = str(why or "")
    if ":" not in w:
        return None
    head, rest = w.split(":", 1)
    rules = [x.strip() for x in head.split(",")]
    verdicts = [x.strip() for x in rest.split(":", 1)[0].split(",")]
    if not rules or not all(rules) or len(verdicts) != len(rules):
        return None
    return {r for r, v in zip(rules, verdicts) if v == "fail"}


def counted(failing: list[str], why: dict | None = None) -> list[str]:
    """The broken lines the score counts: the aggregates left out, and (G5, G4 bug 3) a line that fails by exactly the
    rules a line before it already fails by (entrance-into-hub "R8, R11: fail, pass" beside reach-through-circulation
    "R8: fail") counted once; where it fails by a rule more ("R8, R11: fail, fail") both count."""
    why = why or {}
    lines = [x for x in dict.fromkeys(failing) if x not in AGGREGATES]
    if not DEDUPE:
        return lines
    rs = {x: rules_failing(why.get(x)) for x in lines}
    out = []
    for x in lines:
        r = rs[x]
        if r and any(rs[y] == r for y in out):
            continue
        out.append(x)
    return out


def score(failing: list[str], why: dict | None = None) -> tuple[float, int]:
    """(weight sum, single failures) of the broken lines `failing` (ids, as `stc_studio.candidates._failing_keys`
    gives them; `counted`); `why`: {line id: the checker's words} for the count of single failures and of rules."""
    why = why or {}
    lines = counted(failing, why)
    return round(sum(weight(x) for x in lines), 3), sum(items_of(why.get(x)) for x in lines)


def broken(failing: list[str]) -> list[str]:
    """The broken lines to mark on a shown plan (the aggregates left out), heaviest first."""
    lines = [x for x in dict.fromkeys(failing) if x not in AGGREGATES]
    return sorted(lines, key=lambda x: (-weight(x), x))


def living_smaller(plan: dict | None) -> bool:
    """G7: whether the plan's living room (clear area of its cells, as `generated_repair.clear_area`) is smaller than its
    largest bedroom or children's room; False without either. An Open kitchen is one space with the living room, so its
    area counts with it (P3-F3-01: living 15.2 m2 plus open kitchen 6.2 m2 is not smaller than a 17.1 m2 bedroom)."""
    from .generated_repair import clear_area
    if not plan or not plan.get("grid"):
        return False
    legend = plan.get("legend") or {}
    cells: dict = {}
    for y, row in enumerate(plan["grid"]):
        for x, c in enumerate(row):
            if legend.get(c) in ("Living room", "Open kitchen", "Bedroom", "Children"):
                cells.setdefault(c, set()).add((x, y))
    liv = [clear_area(cs) for c, cs in cells.items() if legend[c] == "Living room"]
    if liv:
        liv = [max(liv) + sum(clear_area(cs) for c, cs in cells.items() if legend[c] == "Open kitchen")]
    beds = [clear_area(cs) for c, cs in cells.items() if legend[c] in BEDS]
    return bool(liv and beds and max(liv) < max(beds) - 1e-6)


def rank_key(complies: bool, failing: list[str], why: dict | None = None, order: int = 0, plan: dict | None = None) -> tuple:
    """Sort key of a candidate that passed the hard filter: complying first, then the score (G7: with `plan`, plus
    `LIVING_WEIGHT` where its living room is smaller than its largest bedroom, `living_smaller`), the single failures,
    the order of the tries."""
    s, n = score(failing, why)
    if LIVING_RANK and plan is not None and living_smaller(plan):
        s = round(s + LIVING_WEIGHT, 3)
    return (0 if complies else 1, s, n, order)


# ------------------------------------------------------------------------- the reasons in two languages (text) --

# the converter's rejections (`generated.convert`'s `reason`, a word of its own already): the code is that word
CONVERT_REASONS = ("no_frame", "bad_matrix", "frame_out_of_grid", "frame_not_one_to_one", "no_rooms", "speck_isolated", "bad_labels",
                   "zone_enclosed", "doors_parse", "door_no_position", "doors_unreachable", "no_entrance_wall", "entrance_split",
                   "entrance_not_into_hub", "too_many_rooms", "plan_form")
_WHY_FIXED = {"no plan": "generated.no_plan", "unreadable": "generated.unreadable", "no kitchen": "generated.rooms.no_kitchen",
              "no bathroom": "generated.rooms.no_bathroom"}
# the words of `room_count` and `programme_ok`, most specific first
_WHY_FORMS = (
    (re.compile(r"(?P<n>\d+) living rooms"), "generated.rooms.living", ("n",)),
    (re.compile(r"(?P<n>\d+) bedrooms where (?P<want>-?\d+)"), "generated.rooms.bedrooms", ("n", "want")),
    (re.compile(r"(?P<n>\d+) kitchens where (?P<want>\d+)"), "generated.programme.kitchens", ("n", "want")),
    (re.compile(r"apartment type (?P<type>.+)"), "generated.apt_type", ()),
    (re.compile(r"(?P<n>\d+) (?P<room>.+) where none"), "generated.programme.none", ("n",)),
    (re.compile(r"(?P<n>\d+) (?P<room>.+) where (?P<lo>\d+) or more"), "generated.programme.min", ("n", "lo")),
    (re.compile(r"(?P<n>\d+) (?P<room>.+) where (?P<lo>\d+) to (?P<hi>\d+)"), "generated.programme.range", ("n", "lo", "hi")),
    (re.compile(r"(?P<n>\d+) (?P<room>.+) where (?P<want>\d+)"), "generated.programme.count", ("n", "want")),
    (re.compile(r"(?P<n>\d+) (?P<room>.+) the programme does not know"), "generated.programme.unknown", ("n",)),
)


def why_codes(why) -> list:
    """The words of a try that gave no plan (`generated_judge.judge_try`'s `why`, `room_count`'s and `programme_ok`'s
    why not) as sentences in two languages: [{text, code, params}], one per part of `why` (its parts are joined with
    "; "), `text` the part's own English words, `code` and `params` for `stc.text.say`. A part whose words have no code
    (an error's own words) comes with `code` None and stays English. `why` itself is read, never changed: `"; ".join`
    of the texts is `why` again. [] for None or ""."""
    out = []
    for part in str(why).split("; ") if why else []:
        code, params = _WHY_FIXED.get(part), {}
        if code is None and part in CONVERT_REASONS:
            code = "generated.convert." + part
        if code is None:
            for form, c, ints in _WHY_FORMS:
                m = form.fullmatch(part)
                if m:
                    code, params = c, {k: (int(v) if k in ints else v) for k, v in m.groupdict().items()}
                    break
        out.append({"text": part, "code": code, "params": params})
    return out
