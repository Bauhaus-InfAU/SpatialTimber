"""An archive drawing as placed under a symmetry, with the whole plan as drawn (H233).

`doors.placed_layout(drawing, sym)` gives the grid, legend and doors of a drawing placed in its shape: `drawn_form` keeps
only these three, and the vendored `transform_layout` passes any other list through unchanged. A drawing of format 2
(`stc.plan2`: room lines `open`, free-standing walls `walls`) therefore lost its lists there, so a reader would show or
measure another plan than the one drawn. `placed_plan` adds them back, mirrored with the grid by `plan2.mirror` (as
H227's `reuse.placed_lists` did, which now calls `lists` here); a format-1 drawing gives exactly `placed_layout`'s dict,
byte for byte (proof: scratch/H233).

Why here and not in `doors.py`: the sha256 of `doors.py` is pinned in every archive measure version (geom, qual, furn,
furn2, plan2: `evals/measures/versioning.pin_set`) and so in the floor plan tools' stamp (`floorplan.tools.tools_stamp`);
one changed byte there would make every stored measure and every cached fact stale. The measures that read format 2
mirror the lists themselves (`evals.measures.plan2.placed_plan`); geom, qual and furn read format 1 only and are never
run on a format-2 drawing (`Library.measure_missing` refuses one)."""
from __future__ import annotations

from .. import plan2 as P2
from . import doors as D


def lists(layout: dict, sym: str, W: int, H: int) -> dict:
    """The room lines `open` and free-standing walls `walls` of a layout of format 2, mirrored by `sym` inside the W x H
    frame as its grid and doors are (`plan2.mirror`), each list only when it is not empty. A format-1 layout gives {}, so
    what it is added to stays byte for byte as before."""
    if not P2.is_format2(layout):
        return {}
    m = P2.mirror({"grid": list(layout["grid"]), "legend": {}, "doors": [], "open": list(layout.get("open") or []),
                   "walls": list(layout.get("walls") or [])}, sym, W, H)
    return {k: [dict(e) for e in m[k]] for k in ("open", "walls") if m[k]}


def placed_plan(drawing: dict, sym: str) -> dict:
    """The drawing as placed in a shape under `sym` (the canonical frame of the outline key), drawn form, with its `open`
    and `walls` when it has them: `doors.placed_layout` plus `lists`."""
    return dict(D.placed_layout(drawing, sym), **lists(drawing["layout"], sym, drawing["W"], drawing["H"]))


def mirrored(plan: dict, sym: str, W: int, H: int) -> dict:
    """A plan (drawn form, any extra keys kept) mirrored by `sym` inside the W x H frame: grid and doors by the vendored
    `transform_layout` (as before), `open` and `walls` with them (`lists`); `plan` itself under `id`."""
    if sym == "id":
        return plan
    L = D.Toolkit.get().O.transform_layout(dict(plan, doors=plan.get("doors") or []), sym, W, H)
    return dict(plan, grid=L["grid"], doors=L.get("doors") or [], **lists(plan, sym, W, H))
