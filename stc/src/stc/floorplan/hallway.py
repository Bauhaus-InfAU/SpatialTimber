"""A hall stays a hall (the project lead, 2027-01-02): the two counts of the ways through an apartment read with every hall
as circulation, also one that is open to the living room.

The measures `walk-through-rooms` and `zoning-paths` of `tools.measure_values` judge on spaces (rooms joined by
openings), so a hall open to the living room counts there as a part of it, and every room behind that hall as reached
through the living room. The architect reads the plan otherwise: who walks through the hall walks through no room. The
same values hold the counts the other way (`open-hall`, `if_the_hall_stays_circulation`; `tools.design_facts`), but not
the rooms. `read` gives both measures by that rule, with the rooms, from the stored values document and the plan; nothing
is measured again and the tools (and their stamp) stay as they are.

The rule is `design_facts`' own: a room counts when every way from the entrance to it passes a room of another space
that is habitable or joined to a habitable one, a hall excepted; a sleeping room is apart when a way leads to it without
a day room and without another sleeping room, a hall again only itself.
"""
from __future__ import annotations

HALL = "Corridor"
DAY = ("Living room", "Studio", "Kitchen", "Open kitchen")
SLEEP = ("Bedroom", "Children")
HABITABLE = frozenset(("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen"))
ROOMS = HABITABLE | {"Bathroom", "WC", HALL}        # a loggia or a storage room is a zone, not a room the measures count
RULE = "rooms; a hall open to a living room stays a hall"


def _cells(plan: dict) -> dict:
    grid = plan.get("grid") or []
    return {(x, len(grid) - 1 - k): ch for k, row in enumerate(grid) for x, ch in enumerate(str(row)) if ch not in "#."}


def _pair(cells: dict, at) -> frozenset | None:
    """The two rooms at a cell side given by its midpoint (one coordinate whole)."""
    x, y = float(at[0]), float(at[1])
    a, b = ((int(x) - 1, int(y)), (int(x), int(y))) if x.is_integer() else ((int(x), int(y) - 1), (int(x), int(y)))
    p = cells.get(a), cells.get(b)
    return frozenset(p) if None not in p and p[0] != p[1] else None


def graph(plan: dict) -> tuple[dict, list]:
    """({room or "entrance": the rooms a door or an opening leads to}, [the pairs joined by an opening]) by the plan's
    letters. A plan without drawn openings (the older form): an open kitchen zone is open to every living room or studio
    it touches."""
    cells, legend = _cells(plan), plan.get("legend") or {}
    adj: dict = {c: set() for c in set(cells.values())}
    adj["entrance"] = set()
    for d in plan.get("doors") or []:
        a, b = d.get("room"), d.get("from")
        a, b = (("entrance" if x in ("entrance", "?entrance") else x) for x in (a, b))
        if a in adj and b in adj:
            adj[a].add(b)
            adj[b].add(a)
    pairs = {_pair(cells, o["at"]) for o in plan.get("open") or [] if isinstance(o, dict) and len(o.get("at") or []) == 2}
    if "open" not in plan:
        for (x, y), c in cells.items():
            for o in (cells.get((x + 1, y)), cells.get((x, y + 1))):
                if o is not None and o != c and {legend.get(c), legend.get(o)} in ({"Open kitchen", "Living room"}, {"Open kitchen", "Studio"}):
                    pairs.add(frozenset((c, o)))
    pairs.discard(None)
    for p in pairs:
        a, b = sorted(p)
        adj[a].add(b)
        adj[b].add(a)
    return adj, sorted(tuple(sorted(p)) for p in pairs)


def spaces(rooms, pairs) -> dict:
    """{room: the rooms of its space}: rooms joined by openings."""
    of = {c: {c} for c in rooms}
    for a, b in pairs:
        if of[a] is not of[b]:
            of[a] |= of[b]
            for c in of[b]:
                of[c] = of[a]
    return of


def ways(plan: dict) -> dict:
    """{"walk": [the rooms reached only through another room], "through_day": [the sleeping rooms not apart]}, by the
    plan's letters."""
    legend = plan.get("legend") or {}
    adj, pairs = graph(plan)
    rooms = [c for c in adj if legend.get(c) in ROOMS]
    sp = spaces([c for c in adj if c != "entrance"], pairs)

    def reach(target, ok) -> bool:
        seen, todo = {"entrance"}, ["entrance"]
        while todo:
            for v in adj[todo.pop()]:
                if v == target:
                    return True
                if v not in seen and v != "entrance" and ok(v):
                    seen.add(v)
                    todo.append(v)
        return False

    def holds(c, types) -> bool:
        return legend.get(c) != HALL and any(legend.get(o) in types for o in sp[c])

    walk = [c for c in rooms if reach(c, lambda r: True) and not reach(c, lambda r, c=c: r in sp[c] or not holds(r, HABITABLE))]

    def apart(s) -> bool:
        return not holds(s, DAY) and reach(s, lambda r: not holds(r, DAY) and not any(
            legend.get(o) in SLEEP and o != s for o in ([r] if legend.get(r) == HALL else sp[r])))
    return {"walk": sorted(walk), "through_day": sorted(c for c in rooms if legend[c] in SLEEP and not apart(c))}


def read(doc, plan):
    """The values document `doc` of `plan` with `walk-through-rooms` and `zoning-paths` by this rule; `doc` itself where it
    holds neither, has no open hall, or the plan cannot be read. A new document: the stored one is never changed."""
    V = doc.get("values") if isinstance(doc, dict) else None
    if not isinstance(V, dict) or not isinstance(plan, dict) or not (V.get("open-hall") or {}).get("halls_open_to_day_rooms"):
        return doc
    try:
        w = ways(plan)
    except (KeyError, TypeError, ValueError, IndexError, AttributeError):
        return doc
    back = {p: c for c, p in (doc.get("letters") or {}).items()}
    out = dict(V)
    for line, key in (("walk-through-rooms", "walk"), ("zoning-paths", "through_day")):
        v = V.get(line)
        if isinstance(v, dict) and "count" in v:
            rooms = sorted(back.get(c, c) for c in w[key])
            # a room no longer counted was counted for its hall only; none is added by this reading
            rooms = [c for c in rooms if c in (v.get("rooms") or [])]
            out[line] = dict(v, count=len(rooms), rooms=rooms, judged_on=RULE)
    return dict(doc, values=out)
