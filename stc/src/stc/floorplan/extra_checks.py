"""Checks of criteria lines beside the tools' own: the lines a project can add (2026-12-18, the regulation flow).

The tools' checks live in `tools.py` (`CRITERIA_RULES`), whose bytes are part of the tools' stamp, the key of every
stored fact: a check added there would make every stored fact stale. A check that only reads what the facts already
hold needs no new measurement, so it lives here, outside the stamped files, and is asked by the judge of stored facts
(`compliance.Judge`) for every interior; `linestate.standard_state` counts its line as checked.

Each check: an id, the heading of criteria.md it stands under, the line's sentence (`TEXT`, numbers in bold, which a
project may change) and a function of the stored facts. The lines are not in the standard's criteria.md: a project
holds one only once it was added (the studio's criterion card adds it, `stc_studio.brief.add_check`), so each is off
until then, and off again when unticked.

- `apartment-living-area` (A): the apartment's living area lies between the line's minimum and the maximum the line
  gives for its number of rooms. The living area is the floor inside the walls of every room (`plan2.clear_area_m2`,
  what the size rules read) plus every zone that counts toward the living area (a storage room; a loggia does not).
  The line's own numbers are read, not the apartment mix: the mix's areas are outline areas on the wall centre lines
  and a preference of the Apartment Mix engine, the line's are living areas and a limit.
- `no-walk-through-bedroom` (D): no room is reached only through a bedroom or children's room. Read from the access
  graph of the measured plan (`plan2`: the doors, the openings, the room behind the entrance): a bedroom or children's
  room fails when leaving it out cuts another room off from the entrance.
- `sanitary-rooms-off-the-hall` (E, the full regulation set): in an apartment of the line's number of rooms or more,
  every bathroom and WC has a door from the hall and no door or opening from any other room. Read from the same
  access graph. The standard line `sleeping-rooms-off-the-hall` asks this of bedrooms only, so a plan whose only
  bathroom opens off the living room passes it.

A verdict is `{met: True | False | None, why}`; None (the facts lack what the check reads) never counts as met.
"""
from __future__ import annotations

import re

M2 = "m²"
AREA = "apartment-living-area"
WALK = "no-walk-through-bedroom"
SANI = "sanitary-rooms-off-the-hall"
SANITARY = ("Bathroom", "WC")
INDIVIDUAL = ("Bedroom", "Children")
SHOWN = {"Children": "Children's room", "Corridor": "Hall", "Kitchen": "Separate kitchen", "Open kitchen": "Open kitchen zone"}

CHECKS: dict[str, dict] = {
    AREA: {
        "section": "Programme and sizes",
        "title": "Apartment living area",
        "text": ("**Apartment living area.** The living area of an apartment, the floor inside the walls of its rooms, is at least "
                 f"**35 {M2}** and at most **40 {M2}** with 1 room, **55 {M2}** with 2 rooms, **75 {M2}** with 3 rooms, "
                 f"**90 {M2}** with 4 rooms and **105 {M2}** with 5 rooms."),
        "numbers": 6,
    },
    WALK: {
        "section": "Access and doors",
        "title": "No walk-through bedrooms",
        "text": "**No walk-through bedrooms.** No room is reached only through a bedroom or children's room.",
        "numbers": 0,
    },
    SANI: {
        "section": "Access and doors",
        "title": "Bathrooms off the hall",
        "text": ("**Bathrooms off the hall.** In an apartment of **2** or more rooms every bathroom and WC is entered from the "
                 "hall and from no other room."),
        "numbers": 1,
    },
}
_NUM = re.compile(r"^\s*(?P<n>\d+(?:[.,]\d+)?)\s*(?P<u>.*?)\s*$")
_UNITS = ("", "m²", "m2", "m^2", "qm", "sqm")


def known(lid) -> bool:
    return isinstance(lid, str) and lid in CHECKS


def ids() -> tuple:
    return tuple(CHECKS)


def text_of(lid: str) -> str:
    """The line's sentence as a project gets it (between the tick box and the id)."""
    return CHECKS[lid]["text"]


def section_of(lid: str) -> str:
    return CHECKS[lid]["section"]


def title_of(lid: str) -> str:
    return CHECKS[lid]["title"]


def file_line(lid: str, ticked: bool = True, eol: str = "\n") -> str:
    """The whole line of criteria.md."""
    return f"- [{'x' if ticked else ' '}] {text_of(lid)} <!-- id: {lid} -->{eol}"


def _areas(x: dict) -> tuple[list[float] | None, str | None]:
    """([minimum, maximum with 1 room, ..., with 5 rooms], None) of the area line `x`, or (None, why)."""
    bold = [b for b in (x.get("bold") or []) if any(ch.isdigit() for ch in b)]
    if len(bold) != CHECKS[AREA]["numbers"]:
        return None, f"the line has {len(bold)} numbers in bold where the check reads {CHECKS[AREA]['numbers']}"
    out = []
    for b in bold:
        m = _NUM.match(b)
        if not m or m.group("u").replace(" ", "").casefold() not in _UNITS:
            return None, f"'{b}' is not an area in {M2}"
        v = float(m.group("n").replace(",", "."))
        if not 0 < v <= 1000:
            return None, f"'{b}' is not an area between 0 and 1000 {M2}"
        out.append(v)
    if any(mx < out[0] for mx in out[1:]):
        return None, f"a maximum lies below the minimum of {out[0]:g} {M2}"
    return out, None


def state(x: dict) -> dict:
    """{state: "standard" | "none", kind, why} of a line with one of the ids above, in the words of
    `linestate.standard_state`: checked while the line says what `TEXT` says, with numbers the check can read."""
    from . import linestate as LS
    lid = x.get("id")
    text = x.get("text") or ""
    if text != text_of(lid) and not LS.numbers_only(text_of(lid), text):
        return {"state": "none", "kind": "reworded",
                "why": "the line's words differ from the check's line, so the check for it no longer holds"}
    if lid == AREA:
        _v, why = _areas(x)
        if why:
            return {"state": "none", "kind": "unread",
                    "why": f"the check cannot read the changed number ({why}); it is no longer checked at the old number"}
    if lid == SANI:
        _v, why = _from_rooms(x)
        if why:
            return {"state": "none", "kind": "unread",
                    "why": f"the check cannot read the changed number ({why}); it is no longer checked at the old number"}
    return {"state": "standard", "kind": "standard", "why": None}


def _m(facts: dict) -> dict | None:
    m = ((facts or {}).get("meas") or {}).get("m")
    return m if isinstance(m, dict) else None


def living_area(facts: dict) -> tuple[float | None, str | None]:
    """(the apartment's living area in m², None) from stored facts, or (None, why it cannot be told)."""
    m = _m(facts)
    rooms = (m or {}).get("rooms") or []
    if not rooms:
        return None, "the plan's rooms were not measured"
    total = 0.0
    for r in rooms:
        a = (r.get("plan2") or {}).get("clear_area_m2")
        if not isinstance(a, (int, float)):
            return None, f"the floor inside the walls of room '{r.get('char')}' was not measured"
        total += float(a)
    zi = facts.get("zones") or {}
    counts = {t.get("name"): bool(t.get("counts")) for t in ((zi.get("list") or {}).get("types") or []) if isinstance(t, dict)}
    for z in zi.get("judged") or []:
        if counts.get(z.get("type")) and isinstance(z.get("area_m2"), (int, float)):
            total += float(z["area_m2"])
    return round(total, 2), None


def rooms_of(facts: dict) -> int | None:
    """The apartment's number of rooms (its type "3r": 3)."""
    m = _m(facts) or {}
    t = (m.get("apartment") or {}).get("type") or (facts.get("brief") or {}).get("apartment_type")
    mm = re.fullmatch(r"([1-9])r", str(t or ""))
    return int(mm.group(1)) if mm else None


def judge_area(x: dict, facts: dict) -> dict:
    lim, why = _areas(x)
    if why:
        return {"met": None, "why": why}
    area, why = living_area(facts)
    if why:
        return {"met": None, "why": why}
    n = rooms_of(facts)
    if n is None:
        return {"met": None, "why": "the apartment's number of rooms is not known"}
    if area < lim[0] - 1e-9:
        return {"met": False, "why": f"living area {area:g} {M2} is below {lim[0]:g} {M2}", "measured": area, "limit": lim[0]}
    if n > 5:
        return {"met": None, "why": f"the line gives no maximum for an apartment of {n} rooms"}
    if area > lim[n] + 1e-9:
        return {"met": False, "why": f"living area {area:g} {M2} is above {lim[n]:g} {M2} for {n} room{'s' if n > 1 else ''}",
                "measured": area, "limit": lim[n]}
    return {"met": True, "why": f"living area {area:g} {M2} within {lim[0]:g} to {lim[n]:g} {M2}", "measured": area}


def _graph(facts: dict) -> tuple[dict | None, str | None]:
    """({rooms {letter: type}, edges {letter: set}, entrance}, None) of the measured plan, or (None, why)."""
    m = _m(facts)
    ap = ((m or {}).get("apartment") or {}).get("plan2")
    rooms = {r.get("char"): r.get("type") for r in (m or {}).get("rooms") or [] if r.get("char")}
    if not isinstance(ap, dict) or not rooms:
        return None, "the doors and openings of the plan were not measured"
    ent = ap.get("entrance_room")
    if ent not in rooms:
        return None, "the room behind the entrance is not known"
    edges: dict = {c: set() for c in rooms}
    for d in list(ap.get("doors") or []) + list(ap.get("openings") or []):
        pair = d.get("rooms") if isinstance(d, dict) else None
        if d.get("joins") is False or not isinstance(pair, (list, tuple)) or len(pair) != 2:
            continue
        a, b = pair
        if a in edges and b in edges and a != b:
            edges[a].add(b)
            edges[b].add(a)
    return {"rooms": rooms, "edges": edges, "entrance": ent}, None


def _reach(g: dict, without=None) -> set:
    if g["entrance"] == without:
        return set()
    seen, todo = {g["entrance"]}, [g["entrance"]]
    while todo:
        for n in g["edges"][todo.pop()]:
            if n != without and n not in seen:
                seen.add(n)
                todo.append(n)
    return seen


def through(facts: dict) -> tuple[list[dict] | None, str | None]:
    """([{room, type, cuts: [rooms reached only through it]}] for the bedrooms and children's rooms that are a way
    through, None), by the checker's letters; or (None, why it cannot be told)."""
    g, why = _graph(facts)
    if why:
        return None, why
    full = _reach(g)
    out = []
    for c, t in sorted(g["rooms"].items()):
        if t not in INDIVIDUAL or c not in full:
            continue
        cut = sorted(full - _reach(g, without=c) - {c})
        if cut:
            out.append({"room": c, "type": t, "cuts": cut})
    return out, None


def judge_walk(x: dict, facts: dict) -> dict:
    hits, why = through(facts)
    if why:
        return {"met": None, "why": why}
    if not hits:
        return {"met": True, "why": "no room is reached only through a bedroom or children's room"}
    m = _m(facts) or {}
    types = {r.get("char"): r.get("type") for r in m.get("rooms") or []}
    letters = facts.get("letters") or {}
    name = lambda c: f"{SHOWN.get(types.get(c), types.get(c) or 'room')} '{letters.get(c, c)}'"   # noqa: E731
    bits = [f"{', '.join(name(c) for c in h['cuts'])} reached only through {name(h['room'])}" for h in hits]
    return {"met": False, "why": "; ".join(bits)}


def _from_rooms(x: dict) -> tuple[int | None, str | None]:
    """(the number of rooms from which the line holds, None), or (None, why)."""
    bold = [b for b in (x.get("bold") or []) if any(ch.isdigit() for ch in b)]
    if len(bold) != 1 or not re.fullmatch(r"\s*[1-9]\s*", bold[0]):
        return None, "the line needs one whole number of rooms from 1 to 9 in bold"
    return int(bold[0]), None


def judge_sanitary(x: dict, facts: dict) -> dict:
    n0, why = _from_rooms(x)
    if why:
        return {"met": None, "why": why}
    n = rooms_of(facts)
    if n is None:
        return {"met": None, "why": "the apartment's number of rooms is not known"}
    if n < n0:
        return {"met": True, "why": f"an apartment of {n} room{'s' if n > 1 else ''}: the line holds from {n0} rooms on"}
    g, why = _graph(facts)
    if why:
        return {"met": None, "why": why}
    letters = facts.get("letters") or {}
    name = lambda c: f"{SHOWN.get(g['rooms'].get(c), g['rooms'].get(c) or 'room')} '{letters.get(c, c)}'"   # noqa: E731
    bits = []
    for c, t in sorted(g["rooms"].items()):
        if t not in SANITARY:
            continue
        others = sorted(o for o in g["edges"][c] if g["rooms"].get(o) != "Corridor")
        if others:
            bits.append(f"{name(c)} is entered from {', '.join(name(o) for o in others)}")
        elif not g["edges"][c] and g["entrance"] != c:
            bits.append(f"{name(c)} has no door")
    if bits:
        return {"met": False, "why": "; ".join(bits)}
    return {"met": True, "why": "every bathroom and WC is entered from the hall only"}


_JUDGES = {AREA: judge_area, WALK: judge_walk, SANI: judge_sanitary}


def judge(x: dict, facts: dict) -> dict:
    """The verdict of line `x` (one of the ids above) for stored facts: {met, why}."""
    try:
        return _JUDGES[x["id"]](x, facts)
    except Exception as e:   # noqa: BLE001  (a check that cannot run gives no verdict, never a pass)
        return {"met": None, "why": f"the check could not run ({type(e).__name__}: {e})"[:200]}
