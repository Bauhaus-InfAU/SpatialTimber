"""Door wall of a brief's shape records, the A40-3S method (decision AR11), ported from
`optimizer_tasks_work/scripts_task04/doorwall_t04.py` `compute_records(write=False, rule="full")`.

The vendored function is hard-wired to task_04 (its export, its records, its output file) and writes when asked to; the
loop is ported here with the brief as a parameter and nothing written. Helpers are own code since rebuild R3
(`stc.core.doorwall`: `_lobbies`, `wall_runs`, `geometry_signature`, `SIDE_D`; `stc.core.occupancy`: `canon_of`,
`grid_frame`, `world_cell_of_canonical`). One change that does not alter results: the circulation polygon of a storey is
buffered once per storey instead of once per tested side (the same shapely call on the same geometry).

Parity: the port reproduces `task_04/door_wall_records.json` record by record; since rebuild R5 the test compares with
goldens recorded from the paper's files (tests/integration/test_doorwall_parity.py, tests/fixtures/golden_paper/doorwall).

A side of the canonical raster is door wall when the world cell across it lies fully inside public circulation (a
corridor strip of the storey plan, or the lobby of a stair core: the core strip between its entry edge and the exported
lobby line) for EVERY unit (apartment) of the record.
"""
from __future__ import annotations

from collections import Counter

from ...core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
from ..store import sha256_bytes

G = 0.625
SOURCE = "optimizer_tasks_work/scripts_task04/doorwall_t04.py"
# sha256 of SOURCE as the method was ported from it; stored in every shape record with a door wall (`method`). Since
# rebuild R3 the helpers are own code (`stc.core.doorwall`, the closure of that file, every statement verbatim) and the
# file is no longer read: the label stays as it was, so no shape record changes.
SOURCE_SHA256 = "6553e6a603107c4612b8acb347adc402354c0b6857a8a7734e00390697b0aa5b"
PORT_VERSION = 1


def method() -> dict:
    """The door-wall method and its version, stored in every shape record that has a door wall."""
    return {"id": f"door-wall-full@{PORT_VERSION}",
            "rule": "full: a side is door wall when the world cell across it lies fully inside public circulation (corridor "
                    "strip or stair-core lobby) for every unit of the record",
            "source": SOURCE, "source_function": "compute_records(rule='full')",
            "source_sha256": SOURCE_SHA256,
            "port": "stc.archive.importer.doorwall", "port_version": PORT_VERSION,
            "decision": "AR11 (2026-10-13): door walls of B30-3S shapes computed at import with the A40-3S method"}


def compute_records(doc: dict, recs, rule: str = "full") -> dict:
    """The door walls of the shape records `recs` (records.json form: `sides`, `units`, `door`) of a brief whose subdivision
    app export is `doc`; the one implementation for the import (`compute`) and for a new brief (`stc.briefs.shapes`)."""
    from shapely.geometry import Point, Polygon, box
    from shapely.ops import unary_union

    O = occupancy
    D = doorwall
    opts = {o["index"]: o for o in doc["options"]}
    lob = D._lobbies(doc["building"]["cores"])
    x0, y0, _, _ = O.grid_frame(doc)
    circ_cache = {}
    out = {}
    n_dis = 0
    dis_list, app_off = [], []
    flag_bad = 0
    lens = []
    for r in recs:
        side_keys = [(sd["cell"][0], sd["cell"][1], sd["side"]) for sd in r["sides"]]
        flags = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in r["sides"]}
        sets = []
        for us in r["units"]:
            sname, fname, uid = us.split("/")
            idx, fl_no = int(sname[1:]), int(fname[1:])
            o = opts[idx]
            fl = next(f for f in o["floors"] if f["floor"] == fl_no)
            u = next(x for x in fl["units"] if x["id"] == uid)
            ck = (idx, fl_no)
            if ck not in circ_cache:
                circ = unary_union(lob + [Polygon([(p["x"], p["y"]) for p in c]) for c in fl.get("corridors") or []])
                circ_cache[ck] = (circ, circ.buffer(1e-6))
            circ, circ_b = circ_cache[ck]
            can = O.canon_of(u)
            canon = {"sx": can.sx, "sy": can.sy, "ox": can.ox, "oy": can.oy}
            dw = set()
            for (i, j, s) in side_keys:
                dx, dy = D.SIDE_D[s]
                I, J = O.world_cell_of_canonical(canon, i + dx, j + dy, x0, y0)
                cx0, cy0 = x0 + I * G, y0 + J * G
                if rule == "full":
                    hit = circ_b.contains(box(cx0, cy0, cx0 + G, cy0 + G))
                else:
                    hit = circ.contains(Point(cx0 + G / 2, cy0 + G / 2))
                if hit:
                    dw.add((i, j, s))
            sets.append(dw)
        inter = set.intersection(*sets)
        union = set.union(*sets)
        disagree = inter != union
        if disagree:
            n_dis += 1
            dis_list.append({"record": r["shape_id"], "n_units": len(sets), "sides_all_units": len(inter), "sides_some_units": len(union),
                             "sides_not_in_all": sorted(map(list, union - inter))})
        door = {tuple(d) for d in r["door"]["sides"]}
        if not door <= inter:
            app_off.append({"record": r["shape_id"], "app_door_sides": sorted(map(list, door)), "off": sorted(map(list, door - inter))})
        flag_bad += sum(1 for k in inter if flags[k] not in ("core", "corridor"))
        runs = D.wall_runs(sorted(inter))
        L = len(inter) * G
        lens.append(L)
        out[r["shape_id"]] = {
            "sides": sorted([list(k) for k in inter]), "length_m": round(L, 3), "n_sides": len(inter),
            "runs": [{k: v for k, v in x.items() if k != "sides"} for x in runs],
            "max_run_grids": max((x["b"] - x["a"] for x in runs), default=0),
            "flags": dict(sorted(Counter(flags[k] for k in inter).items())),
            "n_units": len(sets), "units_disagree": disagree,
            "app_door_sides": sorted(map(list, door)), "app_door_on_door_wall": door <= inter,
            "signature": D.geometry_signature(r)}
    lens.sort()
    stats = {"records": len(recs), "records_units_disagree": n_dis, "records_app_door_off_door_wall": len(app_off),
             "door_wall_sides_flag_not_core_or_corridor": flag_bad,
             "records_without_2grid_run": sum(1 for v in out.values() if v["max_run_grids"] < 2),
             "length_m_min_median_max": [lens[0], lens[len(lens) // 2], lens[-1]] if lens else None}
    return {"rule": rule, "grid_m": G, "records": out, "stats": stats, "disagreements": dis_list, "app_door_off_door_wall": app_off}

