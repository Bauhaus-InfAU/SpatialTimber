"""The light spaces of an interior: the daylight spaces with every open kitchen joined to the room it opens onto.

One implementation for every tool that works out daylight on a measured plan (the Design Studio's measure
`daylight-depth` and its places, `stc.floorplan.tools`; the Apartment Archive's daylight, `stc.archive.interiors`), so
the same interior has the same dark floor in each of them.

- `kitchen_hosts(rooms, open_to)`: {open kitchen: the living room or studio it opens onto}, by the checker's openings.
- `light_spaces(r)`: the engine's daylight spaces (`stc.floorplan.tools.daylight_spaces`, the archive's `qual` family)
  with each such kitchen's cells joined to its host's. Every space that holds an open kitchen, joined here or merged
  by the engine itself, has its windows taken again on its whole floor (a facade run that goes on across the
  kitchen's line is one window) and the distances taken again over it.
- `counted(space, types, rooms)`: whether a space's dark floor counts for a tool's set of rooms (`DESIGN_ROOMS`,
  `ARCHIVE_ROOMS`).
- `dark_cells(space, depth_m)`: the cells of a space farther than a depth from every window they see.

Why the join: the engine merges an open kitchen only through `entered_from`. Where the living room is itself open to
the hall neither room has one, the kitchen stays a space of its own and the living room's light stops at the kitchen's
line. The opening the checker found (the `open_to` of the plan2 family's rooms) decides instead.

Why the windows are taken again also where the engine merged the kitchen: the engine adds each room's own facade runs
of at least 1.25 m, so a run of 0.625 m on either side of the kitchen's line is no window at all and a longer one ends
at the line. One floor has one rule: the facade runs of the whole floor.

This file is part of the tools' stamp (`stc.floorplan.tools.tools_stamp`, `lightspace_sha256`): a change here measures
the stored plans again.
"""
from __future__ import annotations

HOSTS = ("Living room", "Studio")
# the rooms whose dark floor a tool counts: the design rules count a separate kitchen as a habitable room (the measure
# daylight-depth, "Little dark area"; an Open kitchen that opens onto no room stays a space of its own there); the
# archive's daylight counts the living and sleeping rooms only
ARCHIVE_ROOMS = ("Living room", "Studio", "Bedroom", "Children")
DESIGN_ROOMS = ARCHIVE_ROOMS + ("Kitchen", "Open kitchen")


def kitchen_hosts(rooms: dict, open_to: dict) -> dict:
    """{open kitchen: the living room or studio it opens onto} by the checker's openings. `rooms`: {letter: a dict with
    the room's `type`}; `open_to`: {letter: the letters it is open to}. Of several the first in the list's order."""
    out = {}
    for c, k in rooms.items():
        if k.get("type") != "Open kitchen":
            continue
        host = next((o for o in open_to.get(c, []) if rooms.get(o, {}).get("type") in HOSTS), None)
        if host is not None:
            out[c] = host
    return out


def light_spaces(r: dict, spaces: list | None = None) -> list:
    """The daylight spaces of a measured plan (`run_measure`'s result `r`) with every open kitchen that opens onto a
    living room or studio counted as part of it: the form of `tools.daylight_spaces` ([{room, part, cells, windows,
    dist, merged}], which `spaces` may hand in; its dicts are changed in place), the kitchen's space gone, its host's
    with the joined cells. Every dark space that holds an open kitchen, by the join made here or by the engine's own
    merge, takes its windows from the facade runs of its whole floor (at least `FACADE_MIN_GRIDS` long) and its
    distances over that floor. `merged` ({kitchen: host}, the same dict on every space) holds the engine's merges and
    the ones made here. A plan with no such space keeps the engine's spaces as they are; a plan without the plan2
    family's rooms (no `open_to`) has the engine's merges only."""
    from ..archive import doors as D
    from ..evals.measures import qual as QM
    if spaces is None:
        from ..floorplan import tools as T
        spaces = T.daylight_spaces(r)
    S = spaces
    if not S:
        return S
    rooms = {x["char"]: x for x in r["meas"]["g"]["rooms"]}
    open_to = {x.get("char"): x.get("open_to") or [] for x in ((r["meas"].get("p2") or {}).get("rooms") or [])}
    own = {s["room"]: s for s in S if s["part"] == "dark"}
    hosts = {c: h for c, h in kitchen_hosts(rooms, open_to).items() if c in own and h in own}
    merged = {**(S[0].get("merged") or {}), **hosts}
    if not merged:
        return S
    for c, host in hosts.items():
        h, s = own[host], own.pop(c)
        h["cells"] = list(h["cells"]) + list(s["cells"])
        S.remove(s)
    M, K = QM.metrics(), D.Toolkit.get()
    flags, _ = K.C.side_maps(D.shape_ctx(r["shape"]))
    for host in sorted(set(merged.values())):
        h = own.get(host)
        if h is None:
            continue
        # the windows of the whole floor: a facade run that goes on across the kitchen line is one window
        fac = M.facade_segments(h["cells"], lambda i, j, side: flags.get((i, j, side)), 1)
        h["windows"] = [f["seg"] for f in fac if f["grids"] >= K.rules.FACADE_MIN_GRIDS]
        h["dist"] = M.visible_distance(h["cells"], h["windows"])
    for x in S:
        x["merged"] = merged
    return S


def counted(space: dict, types: dict, rooms: tuple = DESIGN_ROOMS) -> bool:
    """Whether a light space's dark floor counts: a "dark" space whose room (`types`: {letter: type}) is one of `rooms`."""
    return space["part"] == "dark" and types.get(space["room"]) in rooms


def dark_cells(space: dict, depth_m: float) -> list:
    """The cells of a space farther than `depth_m` from the nearest window point they see (a cell that sees none is
    one), by the stored centimetre test of the archive's `qual` family (a distance rounded to 0.01 cm against the
    depth). The plain comparison `distance > depth_m` gives the same cells unless a distance lies within 0.005 cm of
    the depth."""
    from ..evals.measures import qual as QM
    lim = depth_m * 100.0
    return [c for c, v in space["dist"].items() if (cm := QM._cm(v)) is None or cm > lim + 1e-6]
