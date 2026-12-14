"""The wall allowance (decision AP50, WALLS_FURNITURE.md 4.2.1, handover H132): the minimums and maximums the
rules wrote for the wall centre lines, lowered once for the rooms measured inside the walls (AP49), as one function of the
panel `t` (`stc.plan2.PANEL_M`, 0.15 m; every wall a panel of `t` centred on its grid line, so each walled side of a room
takes `t / 2` of its floor and an open side, a room line, nothing). A panel of 0 gives the centre-line numbers exactly.

- A width (a room's minimum width, the passage beside a free-standing wall, a hall's maximum width): less one panel, half
  at each face: 2.5 m becomes 2.35 m; in grid steps of 0.625 m, 4 becomes 3.76 (`width_m`, `width_grids`).
- A minimum area `A` of a room type whose minimum width is `W`: the floor inside the walls of the narrowest room that met
  both on the wall centre lines with every side walled, a strip `W` wide and `A / W` long: `(W - t) (A / W - t)`, rounded
  down to 0.01 m² (`min_area_m2`; 16 m² at 2.5 m becomes 14.68 m²). The walls take `t / 2` times the walled outline of a
  room less `t²` (its corners and joints), so of the rooms that met both minimums on the centre lines with every side
  walled the narrowest strip loses the most; every rectangle meeting both still passes, and an L or a T of arms `W` wide
  has the outline of the straight strip of its floor. A room with an open side loses less, one with a free-standing
  wall more.
- A maximum area `A`: the floor inside the walls of the most compact room of that floor with every side walled, a square:
  `(sqrt(A) - t)²`, rounded up to 0.01 m² (`max_area_m2`; 45 m² becomes 43.02 m²); every walled room that met the
  maximum on the centre lines still meets it.
- A ratio or a count does not change (the proportion of a room, the number of corners, the furniture score).

A rule of the library says which of its numbers convert in its field `allowance`: `{"of": "width"}` (its parameter is a
width, in its `unit`: "grids" or "m") or `{"of": "area", "width": {"rule": id, "version": n}}` (its parameter
`by_room_type` holds minimum areas; `W` of each room type is the centre-line parameter of the width rule named). The
library keeps the centre-line numbers; `convert(rule, panel_m, lookup)` gives the rule with its numbers converted and
records `allowance.panel_m` and `allowance.centre_lines`. `stc.evals.rulesets` resolves a rule reference
`{"rule", "version", "panel_m"}` with it, and the tools add the ticked rules of a rule set measured inside the walls so
(`stc.floorplan.tools.ticks_overlay`), so the rule set a verdict records holds the real numbers.
"""
from __future__ import annotations

import copy
import math
from typing import Callable

from .. import plan2 as P

G = P.G


def _panel(panel_m) -> float:
    t = float(panel_m)
    P.half_grids(t)              # a panel thinner than the grid, never negative
    return t


def _floor2(x: float) -> float:
    """Down to 0.01 (a float error of the product does not lose a hundredth: 16.000000000000004 and 15.999999999999998
    are both 16)."""
    return math.floor(x * 100 + 1e-6) / 100


def _ceil2(x: float) -> float:
    return math.ceil(x * 100 - 1e-6) / 100


def width_m(w: float, panel_m) -> float:
    """A width in metres less one panel (2.5 m: 2.35 m)."""
    return round(float(w) - _panel(panel_m), 6)


def width_grids(k: float, panel_m) -> float:
    """A width in grid steps less one panel (4: 3.76), to 6 decimals as the measures (`clear_width_grids`)."""
    return round(float(k) - _panel(panel_m) / G, 6)


def min_area_m2(a: float, w: float, panel_m) -> float:
    """A minimum area `a` (m²) of a room type of minimum width `w` (m): `(w - t)(a / w - t)` down to 0.01 m²."""
    t = _panel(panel_m)
    return _floor2((float(w) - t) * (float(a) / float(w) - t))


def max_area_m2(a: float, panel_m) -> float:
    """A maximum area `a` (m²): `(sqrt(a) - t)²` up to 0.01 m²."""
    t = _panel(panel_m)
    return _ceil2((math.sqrt(float(a)) - t) ** 2)


def _map(param, f: Callable):
    if isinstance(param, dict) and set(param) == {"by_room_type"}:
        return {"by_room_type": {k: f(v, k) for k, v in param["by_room_type"].items()}}
    if isinstance(param, (int, float)) and not isinstance(param, bool):
        return f(param, None)
    raise ValueError(f"the allowance converts a number or {{'by_room_type': ...}}, not {param!r}")


def convert(rule: dict, panel_m, lookup: Callable[[str, int], dict]) -> dict:
    """`rule` (a library rule) with the numbers its `allowance` names converted for the panel `panel_m`; `lookup(id,
    version)` gives a library rule (the width rule of an area). A rule without `allowance` is returned unchanged. A panel
    of 0 keeps the parameter as written (the centre-line numbers, byte for byte)."""
    spec = rule.get("allowance")
    out = copy.deepcopy(rule)
    if not spec:
        return out
    if "panel_m" in spec:
        raise ValueError(f"rule {rule.get('rule')} {rule.get('version')}: its allowance is converted already")
    t = _panel(panel_m)
    old = rule["param"]
    if spec.get("of") == "width":
        unit = rule.get("unit")
        if unit == "grids":
            new = _map(old, lambda v, _k: width_grids(v, t))
        elif unit == "m":
            new = _map(old, lambda v, _k: width_m(v, t))
        else:
            raise ValueError(f"rule {rule.get('rule')}: a width in grids or m, not {unit!r}")
    elif spec.get("of") == "area":
        ref = spec.get("width") or {}
        wr = lookup(ref["rule"], ref["version"])
        wp = wr["param"]["by_room_type"] if isinstance(wr["param"], dict) else None
        if wp is None or wr.get("unit") != "grids":
            raise ValueError(f"rule {rule.get('rule')}: the width rule {ref} gives no width per room type in grids")
        new = _map(old, lambda v, k: min_area_m2(v, wp[k] * G, t))
    else:
        raise ValueError(f"rule {rule.get('rule')}: unknown allowance {spec!r}")
    out["param"] = copy.deepcopy(old) if t == 0 else new
    out["allowance"] = dict(copy.deepcopy(spec), panel_m=t, centre_lines=copy.deepcopy(old))
    return out
