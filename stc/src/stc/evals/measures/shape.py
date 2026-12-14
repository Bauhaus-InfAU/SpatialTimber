"""Family `shape`: the shape measures S01 to S04 (archive_design.md section 2), one record per shape.

- S01 outline: cells, area, W x H, the width profile of the outline (`outline_narrow_cells[3]`: outline cells outside
  every 3 x 3 square of the outline, the C185 test of decision RD11);
- S02 side flags: boundary sides per flag (facade, core, corridor, party), in grids;
- S03 door wall: sides, runs, total length, app door sides (null with the reason where the shape has no circulation
  geometry);
- S04 area fit, per brief link (`tables/shape_links.jsonl`): the app's net area against the type's target and band, as
  `metrics.compute_metrics` (lines 670 to 675) computes it per apartment; empty (not computable) without a brief link.
"""
from __future__ import annotations

from collections import Counter

from . import geom as GM
from . import versioning as V

FAMILY = "shape"
G = 0.625
CELL_AREA = G * G
# own code since rebuild R3 (before: metrics.py, doorwall_t04.py)
CORE = ("layout_metrics", "doorwall")


def pins() -> dict:
    return V.pin_set(FAMILY, {"shape.py": __file__, "geom.py": GM.__file__, **V.core_files(*CORE)})


def version() -> str:
    return V.version_id(pins())


def _r(x, n=4):
    return None if x is None else round(float(x), n)


def area_fit(link: dict) -> dict | None:
    at = link.get("area_target")
    net = link.get("net_area_m2")
    if not at or net is None:
        return None
    lo, hi = at["band_m2"]
    dev = net - at["target_m2"]
    return {"brief": link["brief"], "version": link["version"], "record": link["record"], "net_area_m2": net,
            "target_m2": at["target_m2"], "band_m2": [lo, hi], "deviation_m2": _r(dev, 3),
            "deviation_pct": _r(100 * dev / at["target_m2"], 2), "in_band": lo - 1e-9 <= net <= hi + 1e-9}


def measure(shape: dict, links: list[dict]) -> dict:
    cells = [tuple(c) for c in shape["cells"]]
    flags = Counter(s["flag"] for s in shape["sides"])
    edge = {k: flags.get(k, 0) for k in ("facade", "core", "corridor", "party")}
    dw = shape.get("door_wall")
    ad = shape["app_door"]
    a, b = ad["a_m"], ad["b_m"]
    fits = [f for f in (area_fit(l) for l in sorted(links, key=lambda l: (l["brief"], str(l["version"]), l["record"]))) if f]
    return {
        "type": shape["type"], "W": shape["W"], "H": shape["H"], "cells": len(cells), "area_m2": round(len(cells) * CELL_AREA, 3),
        "outline_narrow_cells": GM.width_profile(cells),
        "edge_grids": edge, "facade_grids": edge["facade"], "core_grids": edge["core"], "corridor_grids": edge["corridor"],
        "party_grids": edge["party"], "other_flags": {k: v for k, v in sorted(flags.items()) if k not in edge},
        "has_door_wall": bool(dw), "door_wall_null_reason": shape.get("door_wall_null_reason"),
        "door_wall_sides": dw["sides"] if dw else None, "door_wall_runs": dw["runs"] if dw else None,
        "door_wall_n_sides": dw["n_sides"] if dw else None, "door_wall_length_m": dw["length_m"] if dw else None,
        "door_wall_max_run_grids": dw["max_run_grids"] if dw else None,
        "app_door_sides": ad["sides"], "app_door_length_m": round(((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5, 4),
        "app_door_on_door_wall": dw["app_door_on_door_wall"] if dw else None,
        "area_fit": fits,
    }


def record(shape: dict, links: list[dict], ver: str) -> dict:
    return {"shape_id": shape["shape_id"], "family": FAMILY, "version": ver, "shape": measure(shape, links),
            "not_computable": ({} if shape.get("door_wall") else {"shape.door_wall_*": shape.get("door_wall_null_reason")})
            | ({} if links else {"shape.area_fit": "the shape has no brief link (no app net area)"})}
