"""Evals per placement (TASK.md section 4 item 5; ticket T005): everything the archive knows about one interior, read
from the stored measures (no geometry is recomputed) and judged by a rule set.

`evals(pl_id, ruleset_id)` returns:

- `rules`: per rule of the rule set its status (`pass`, `fail`, `not_computable`, `not_applicable`), and for a failure
  the items with their values, parameters and deficits (`stc.evals.rules`); `valid`, `gate`, `passed`;
- `furnisher`: the Furnisher per apartment (F02: score, complete, error, incomplete rooms) and per room (F01: name,
  area, score, complete, missing steps, error), or why it is not computable;
- `measures`, the apartment-level measures that do not depend on the building:
  - `area_fit` (S04: the shape's net area against the brief's target and band, per brief link),
  - `circulation_share` (Q01: corridor cells over apartment cells),
  - `zoning` (Q02), `privacy` (Q03), `cross_ventilation` (Q04: directions in the shape frame of the placement),
  - `daylight_depth` (Q05) at any depth D in metres: the habitable area farther than D from the nearest visible window
    point, its share and the rooms with such area, derived from the stored per-cell distances exactly as the stored
    `dark_cells[k]` are (`stc.evals.measures.qual.dark_cells`: a cell is dark at D when its distance exceeds D or it sees
    no window), so at D = k x 0.625 m it equals the stored `dark_area_m2[k]`,
  - `bathroom_daylight` (Q06: wet rooms with a facade), `hall_daylight` (Q07: hall status, hall area beyond D);
- `placement` facts (hash, drawn hash, shape, symmetry, door completion) and `not_computable` (the measures' reasons).

Without a rule set named, `rules` is left out and `no_ruleset` says why (there is no default rule set).
"""
from __future__ import annotations

import copy

from .. import config
from . import rules as R
from . import rulesets as RS
from .status import Archive

__all__ = ["evals", "daylight_at", "format_text", "DEFAULT_DEPTHS_M"]

G = 0.625
CELL_AREA = G * G
DEFAULT_DEPTHS_M = (2.5, 3.75, 5.0, 6.25, 7.5)   # 3.75 m = 6 grids, the building measure's depth


def _dark(dist_cm: list | None, d_m: float) -> int | None:
    if dist_cm is None:
        return None
    lim = d_m * 100.0
    return sum(1 for v in dist_cm if v is None or v > lim + 1e-6)


def daylight_at(m: dict, d_m: float) -> dict:
    """Daylight depth at D metres from the stored Q05 distances of a measure dict (rooms with `daylight_distances_cm`)."""
    rooms = {}
    hab_cells = 0
    dark = 0
    hall_dark = 0
    n_dark_rooms = 0
    for r in m.get("rooms") or []:
        kind = r.get("daylight_kind")
        if kind is None:
            continue
        n = _dark(r.get("daylight_distances_cm"), d_m)
        rooms[r["char"]] = {"type": r.get("type"), "kind": kind, "cells": r.get("daylight_cells"), "dark_cells": n,
                            "dark_area_m2": None if n is None else round(n * CELL_AREA, 6)}
        if kind == "habitable":
            hab_cells += r.get("daylight_cells") or 0
            dark += n or 0
            n_dark_rooms += bool(n)
        elif kind == "hall":
            hall_dark += n or 0
    return {"depth_m": d_m, "dark_area_m2": round(dark * CELL_AREA, 6),
            "dark_share": (dark / hab_cells) if hab_cells else None, "rooms_with_dark_area": n_dark_rooms,
            "hall_area_beyond_m2": round(hall_dark * CELL_AREA, 6), "rooms": rooms}


def evals(pl_id: str, ruleset_id: str | dict | None = None, *, home=None, archive: Archive | None = None,
          depths_m=DEFAULT_DEPTHS_M) -> dict:
    if archive is None:
        from .library import LazyArchive          # measure families read shard by shard, not whole
        archive = LazyArchive(home if home is not None else config.resolve_home(None).path)
    a = archive
    if pl_id not in a.placements:
        hits = [k for k in a.placements if k.startswith(pl_id)] if len(pl_id) >= 6 else []
        if len(hits) != 1:
            raise KeyError(f"placement {pl_id}: {'not found' if not hits else f'{len(hits)} placements start with it'}")
        pl_id = hits[0]
    p = a.placements[pl_id]
    from ..archive.remove import ruleset_removed_words
    gone = ruleset_removed_words(a.root.parent, ruleset_id)
    if gone:                     # H275
        raise KeyError(gone)
    rs = ruleset_id
    m = a.measure_dict(pl_id)
    out = {"pl_id": pl_id,
           "placement": {k: p.get(k) for k in ("hash", "drawn_hash", "shape_id", "sym", "drawn_sym", "completed")},
           "door_completion": {k: (p.get("door_completion") or {}).get(k) for k in ("category", "subcategory", "inferred_rooms", "engine")},
           "measure_versions": a.measure_versions()}
    out["shape"] = {"type": (m.get("shape") or {}).get("type"),
                    "links": [{"brief": l["brief"], "version": l.get("version"), "record": l["record"]}
                              for l in a.shape_links if l["shape_id"] == p["shape_id"]]}
    # rules
    if rs is None:
        out["ruleset"] = None
        from ..archive.remove import no_ruleset_words
        out["no_ruleset"] = no_ruleset_words(a.root.parent, "this placement")
    else:
        doc = a.ruleset(rs) if isinstance(rs, str) else rs
        res = a.judge(R.compile_ruleset(doc), doc, pl_id, copy.deepcopy(m))     # AR28, AR31: the one judge
        out["ruleset"] = {"id": doc.get("ruleset"), "hash": RS.ruleset_hash(doc)}
        rules = []
        for r in doc.get("rules", []):
            rid = r["rule"]
            if any(x["rule"] == rid for x in rules):
                continue
            x = res["rules"][rid]
            e = {"rule": rid, "version": r.get("version"), "in": "valid" if rid in (doc.get("valid") or []) else ("gate" if rid in (doc.get("gate") or []) else "none"),
                 "status": x["status"]}
            if x["status"] == "fail":
                e["items"] = x.get("items", [])
                e["deficit"] = x.get("deficit")
            if x.get("not_computable"):
                e["not_computable"] = x["not_computable"]
            rules.append(e)
        out.update(rules=rules, valid=res["valid"], gate=res["gate"], passed=res["passed"], failed=res["failed"],
                   not_computable_rules=res["not_computable"])
    # Furnisher
    ap = m.get("apartment") or {}
    fa = ap.get("furnisher")
    nc = m.get("not_computable") or {}
    out["furnisher"] = {
        "apartment": fa,
        "rooms": [{"char": r["char"], "type": r.get("type"), **({k: (r.get("furnisher") or {}).get(k) for k in
                   ("name", "area_m2", "score", "complete", "missing_steps", "error")} if r.get("furnisher") else {"furnisher": None})}
                  for r in m.get("rooms") or []],
        "not_computable": {k: v for k, v in nc.items() if "furnisher" in k} or None,
    }
    # apartment-level measures
    sh = m.get("shape") or {}
    meas = {
        "area_fit": sh.get("area_fit"),
        "apartment_area_m2": ap.get("area_m2"),
        "circulation_share": {k: ap.get(k) for k in ("hall_share", "hall_area_m2", "hall_cells")},
        "zoning": {k: ap.get(k) for k in ("n_sleep_rooms", "zoning_clean", "sleep_paths", "rooms_entered_through_habitable",
                                         "n_through_habitable", "open_kitchen_merged_into")},
        "privacy": ap.get("privacy"),
        "cross_ventilation": {k: ap.get(k) for k in ("xvent_directions", "xvent_axes", "xvent_n_directions", "xvent_kind")},
        "daylight_depth": {
            "habitable_area_m2": ap.get("daylight_habitable_area_m2"),
            "by_grid_k": {"depth_m": [round(k * G, 4) for k in range(len(ap.get("dark_area_m2") or []))],
                          "dark_area_m2": ap.get("dark_area_m2"), "dark_share": ap.get("dark_share"),
                          "rooms_with_dark_area": ap.get("rooms_with_dark_area")},
            "at": [daylight_at(m, float(d)) for d in (depths_m or ())],
        },
        "bathroom_daylight": {k: ap.get(k) for k in ("n_wet_rooms", "wet_rooms_with_facade", "wet_rooms_all_facade", "wet_rooms")},
        "hall_daylight": {"hall_status": ap.get("hall_status"), "halls": ap.get("halls"),
                          "hall_area_beyond_m2_by_grid_k": ap.get("hall_area_beyond_m2")},
        "corners": {k: ap.get(k) for k in ("strict_r4", "rooms_over_4_corners", "rooms_6_corners", "rooms_over_6_corners")},
        "entrance": {k: ap.get(k) for k in ("entrance_room", "entrance_room_type", "entrance_source", "entrance_valid")},
    }
    out["measures"] = meas
    out["not_computable"] = nc
    return out


def format_text(e: dict) -> str:
    """A short plain-text report of `evals` for the command line."""
    L = []
    p = e["placement"]
    links = ", ".join(str(l["brief"]) + " " + str(l["record"]) for l in e["shape"]["links"]) or "-"
    L.append(f"placement {e['pl_id']}  shape {p['shape_id'][:12]}  sym {p['sym']}  links {links}")
    if e.get("no_ruleset"):
        L.append(e["no_ruleset"])
    if e.get("ruleset"):
        L.append(f"rule set {e['ruleset']['id']}: valid {e['valid']}, gate {e['gate']}, passed {e['passed']}")
        for r in e["rules"]:
            s = f"  {r['rule']:<5} {r['status']}"
            if r["status"] == "fail":
                parts = []
                for it in r.get("items", [])[:4]:
                    who = it.get("room") or it.get("door") or ""
                    val = ", ".join(f"{k} {it[k]}" for k in ("value", "param") if k in it)
                    fl = f"failed {it['failed']}" if it.get("failed") else ""
                    parts.append(" ".join(x for x in (str(who), val, fl, f"deficit {it.get('deficit')}") if x))
                s += ": " + "; ".join(parts)
            if r.get("not_computable"):
                s += f" (not computable: {r['not_computable']})"
            L.append(s)
    fa = e["furnisher"]["apartment"]
    if fa:
        L.append(f"Furnisher: score {fa.get('score')}, complete {fa.get('complete')}, incomplete {fa.get('incomplete_rooms')}")
        for r in e["furnisher"]["rooms"]:
            if r.get("score") is not None:
                L.append(f"  {r['char']} {r['type']:<13} score {r['score']} complete {r['complete']}")
    else:
        L.append(f"Furnisher: not computable {e['furnisher']['not_computable']}")
    m = e["measures"]
    af = m["area_fit"] or []
    for f in af:
        L.append(f"area fit {f.get('brief')} {f.get('record')}: net {f.get('net_area_m2')} m2, target {f.get('target_m2')}, band {f.get('band_m2')}, in band {f.get('in_band')}")
    L.append(f"circulation share {m['circulation_share']['hall_share']}")
    L.append(f"zoning clean {m['zoning']['zoning_clean']}; through habitable {m['zoning']['rooms_entered_through_habitable']}")
    pv = m["privacy"] or {}
    L.append(f"privacy: living depth {pv.get('living_depth')}, bedroom depths {pv.get('bedroom_depth_min')} to {pv.get('bedroom_depth_max')}, gradient {pv.get('privacy_gradient')}")
    L.append(f"cross-ventilation {m['cross_ventilation']['xvent_kind']} {m['cross_ventilation']['xvent_directions']}")
    for d in m["daylight_depth"]["at"]:
        L.append(f"daylight D {d['depth_m']} m: dark {d['dark_area_m2']} m2, share {d['dark_share']}, rooms {d['rooms_with_dark_area']}, hall beyond {d['hall_area_beyond_m2']} m2")
    L.append(f"bathroom daylight: {m['bathroom_daylight']['wet_rooms_with_facade']} of {m['bathroom_daylight']['n_wet_rooms']} wet rooms on the facade")
    L.append(f"hall daylight: {m['hall_daylight']['hall_status']}")
    return "\n".join(L)
