"""Q parity worker (part 1d, H005), run in a subprocess by tests/integration/test_measures_fq_import.py.

Compares the stored qual measures (Q01 to Q07) with what the vendored `metrics.compute_metrics` (t029-v8-3) gives for
the same apartment with the stored door tree:

- fixtures: the 6 fixture buildings of tests/fixtures (building.json as built by the release), every apartment given
  to compute_metrics with the layout of its placement in the archive (`checker_results[<storey>/<id>].layout`: the
  measured layout with its stored interior doors, room characters mapped to the building's);
- slots: every slot placement of both releases (a library source `interiors.json` chosen or alternatives,
  `i0_frozen.json`, `gate_exceptions.json` chosen), each in a one-apartment building built from its shape: the shape's
  canonical frame shifted by one cell, neighbour cells marked core, corridor, another unit or outside so that
  compute_metrics' world raster gives back the shape's side flags; the shape's app door as `entrance_m`. The test
  checks that compute_metrics' apartment context equals the shape (cells, flags, door sides) before comparing; a
  designer entrance (R12) enters as `entrance_m` instead of the app door.

compute_metrics runs with run_furnisher=False (no Furnisher, no cache write). Usage:
    python _q_parity_worker.py <home> <out.json> <scratch dir>
"""
from __future__ import annotations

import json
import math
import sys
from collections import defaultdict
from pathlib import Path

sys.dont_write_bytecode = True

from stc.core import doorwall as DW  # noqa: E402  (doorwall_t04's closure, byte copy since rebuild R3; was stc._vendor until R5)
from stc.archive import doors as D  # noqa: E402
from stc.evals.measures import geom as GM  # noqa: E402
from stc.evals.measures import qual as QM  # noqa: E402

G = 0.625
CELL = G * G
DS = (6, 7, 9, 10)
VEC = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}
FIXTURES = ["B30-3S/t02-s000-i0", "B30-3S/t02-s000-i1", "B30-3S/t02-s000-i2",
            "A40-3S/t04-s100-i0", "A40-3S/t04-s100-i1", "A40-3S/t04-s100-i2"]


def r(x, n=4):
    return None if x is None else round(float(x), n)


def jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    return [json.loads(l) for l in p.read_bytes().splitlines() if l.strip()]


def load(home: Path) -> dict:
    root = home / "archive"
    pls = jsonl(root / "tables" / "placements.jsonl")
    links = jsonl(root / "tables" / "shape_links.jsonl")
    qv, gv = QM.version(), GM.version()
    q, g = {}, {}
    for f in (root / "measures" / qv).glob("*.jsonl"):
        for x in jsonl(f):
            q[x["pl_id"]] = x
    for f in (root / "measures" / gv).glob("*.jsonl"):
        for x in jsonl(f):
            g[x["pl_id"]] = x
    return {"root": root, "placements": pls, "links": links, "q": q, "g": g}


def drawing(root: Path, h: str) -> dict:
    return json.loads((root / "drawings" / h[:2] / f"{h}.json").read_bytes())


def shape(root: Path, s: str) -> dict:
    return json.loads((root / "shapes" / s[:2] / f"{s}.json").read_bytes())


# ---- the comparison ----------------------------------------------------------------------------------------------

def compare(qrec: dict, ap: dict, char_map: dict | None = None) -> list:
    """Mismatches between a stored qual record and compute_metrics' apartment block. char_map: archive char ->
    building char (identity when None)."""
    cm = char_map or {}

    def c(x):
        return cm.get(x, x)
    bad = []

    def chk(name, ours, theirs):
        if ours != theirs:
            bad.append([name, ours, theirs])
    qa = qrec["apartment"]
    rooms = {c(x["char"]): x for x in qrec["rooms"]}
    mrooms = {x["char"]: x for x in ap["rooms"]}
    chk("rooms", sorted(rooms), sorted(mrooms))
    # Q01
    ci = ap["circulation_inside"]
    chk("Q01 hall_area_m2", r(qa["hall_area_m2"]), ci["hall_area_m2"])
    chk("Q01 share", r(qa["hall_share"]), ci["share"])
    # Q02
    z = ap["zoning"]
    chk("Q02 n_sleep_rooms", qa["n_sleep_rooms"], z["n_sleep_rooms"])
    chk("Q02 clean", qa["zoning_clean"], z["clean"])
    chk("Q02 sleep_paths", {c(k): ">".join(c(p) if p not in ("entrance",) else p for p in v.split(" ")[0].split(">")) + (" (unreachable)" if v.endswith("(unreachable)") else "")
                            for k, v in qa["sleep_paths"].items()}, z["sleep_paths"])
    chk("Q02 through_habitable", sorted(c(x) for x in qa["rooms_entered_through_habitable"]), z["rooms_entered_through_habitable"])
    chk("Q02 n_through_habitable", qa["n_through_habitable"], z["n_through_habitable"])
    # Q03
    pv, mp = qa["privacy"], ap["privacy"]
    chk("Q03 depth", {c(k): v["door_depth"] for k, v in ((x["char"], x) for x in qrec["rooms"])}, mp["depth"])
    chk("Q03 entrance_room", c(pv["entrance_room"]) if pv["entrance_room"] else None, mp["entrance_room"])
    for k in ("entrance_room_type", "living_depth", "n_bedrooms", "bedroom_depth_min", "bedroom_depth_max", "privacy_gradient"):
        chk(f"Q03 {k}", pv[k], mp[k])
    chk("Q03 bedroom_depth_mean", pv["bedroom_depth_mean"], mp["bedroom_depth_mean"])
    chk("Q03 bedroom_depths", {c(k): v for k, v in pv["bedroom_depths"].items()}, mp["bedroom_depths"])
    chk("Q03 unreachable", sorted(c(x) for x in pv["unreachable_rooms"]), mp["unreachable_rooms"])
    # Q04 (kind and number are frame-free; the directions only in the same frame, checked by the caller)
    xv = ap["cross_ventilation"]
    chk("Q04 n_directions", qa["xvent_n_directions"], xv["n_directions"])
    chk("Q04 kind", qa["xvent_kind"], xv["kind"])
    # Q05 per room and apartment
    for ch, x in rooms.items():
        mr = mrooms.get(ch) or {}
        md = mr.get("daylight")
        if x["daylight_kind"] is None:
            chk(f"Q05 room {ch} daylight", None, md)
            continue
        if md is None:
            chk(f"Q05 room {ch} daylight", x["daylight_kind"], None)
            continue
        ks = [x["dark_cells"][D] for D in DS]
        chk(f"Q05 room {ch} dark_m2", [r(n * CELL, 3) for n in ks], md["dark_m2"])
        mx = x["daylight_max_dist_cm"]
        theirs = md["max_dist_m"]
        ours = None if (mx is None or x["daylight_no_window_cells"]) else r(mx / 100.0, 4)
        if theirs is not None and ours is not None and abs(ours - theirs) <= 0.0001:
            ours = theirs        # the stored cm have 2 decimals: the metre value to 4 decimals can differ by 1e-4
        chk(f"Q05 room {ch} max_dist_m", ours, theirs)
        chk(f"Q05 room {ch} merged", sorted(c(m) for m in x["daylight_merged"]) or None, md.get("merged"))
        if x["daylight_kind"] == "hall":
            chk(f"Q05 room {ch} area_m2", r(x["daylight_area_m2"], 3), md.get("area_m2"))
    dd = ap["daylight_depth"]
    chk("Q05 habitable_area_m2", r(qa["daylight_habitable_area_m2"]), dd["habitable_area_m2"])
    chk("Q05 dark_area_m2", {str(D): r(qa["dark_area_m2"][D]) for D in DS}, dd["dark_area_m2"])
    chk("Q05 dark_share", {str(D): r(qa["dark_share"][D]) for D in DS}, dd["dark_share"])
    chk("Q05 rooms_with_dark_area", {str(D): qa["rooms_with_dark_area"][D] for D in DS}, dd["rooms_with_dark_area"])
    # Q06
    bv = ap["bathroom_ventilation"]
    chk("Q06 n_wet_rooms", qa["n_wet_rooms"], bv["n_wet_rooms"])
    chk("Q06 n_with_facade", qa["wet_rooms_with_facade"], bv["n_with_facade"])
    chk("Q06 all_have_window", qa["wet_rooms_all_facade"], bv["all_have_window"])
    chk("Q06 rooms", {c(k): v for k, v in qa["wet_rooms"].items()}, bv["rooms"])
    # Q07 (metrics sums the hall areas rounded to 3 decimals per hall)
    dc = ap["daylit_circulation"]
    chk("Q07 status", qa["hall_status"], dc["status"])
    halls = [rooms[c(h)] for h in qa["halls"]]
    chk("Q07 hall_area_m2", r(sum(r(h["daylight_area_m2"], 3) for h in halls)), dc["hall_area_m2"])
    chk("Q07 hall_area_beyond_D_m2", r(sum(r(h["dark_cells"][6] * CELL, 3) for h in halls)), dc["hall_area_beyond_D_m2"])
    return bad


# ---- slots: one-apartment buildings ------------------------------------------------------------------------------

def synthetic(sh: dict, lay: dict, entrance_sides: list | None = None) -> tuple[dict | None, str | None]:
    """A building.json holding the placement's apartment as `A` in the shape frame shifted by (1, 1) cells. Neighbour
    cells: outside the footprint contour (facade), a core, a corridor, another unit (party), or inside the contour and
    owned by nobody ('other': the contour is then the bounding rectangle of those cells). The entrance: the shape's app
    door, or the designer's entrance sides (R12) when given."""
    W, H = sh["W"], sh["H"]
    kinds = defaultdict(set)
    for s in sh["sides"]:
        dx, dy = VEC[s["side"]]
        kinds[(s["cell"][0] + dx + 1, s["cell"][1] + dy + 1)].add(s["flag"])
    if any(len(v) > 1 for v in kinds.values()):
        return None, "a neighbour cell borders sides with different flags"
    if any(next(iter(v)) not in ("facade", "core", "corridor", "party", "other") for v in kinds.values()):
        return None, "a side flag compute_metrics cannot produce"
    contour = [[-10.0, -10.0], [-9.0, -10.0], [-9.0, -9.0]]
    other = [k for k, v in kinds.items() if v == {"other"}]
    if other:
        x0, x1 = min(k[0] for k in other), max(k[0] for k in other) + 1
        y0, y1 = min(k[1] for k in other), max(k[1] for k in other) + 1
        if any(v == {"facade"} and x0 <= k[0] < x1 and y0 <= k[1] < y1 for k, v in kinds.items()):
            return None, "the 'other' neighbour cells' rectangle holds a facade neighbour cell"
        contour = [[x0 * G, y0 * G], [x1 * G, y0 * G], [x1 * G, y1 * G], [x0 * G, y1 * G]]
    cells = {}
    for rr, row in enumerate(lay["grid"]):
        y = H - 1 - rr
        for x, ch in enumerate(row):
            if ch != "#":
                cells.setdefault(ch, []).append([x + 1, y + 1])
    a, b = sh["app_door"]["a_m"], sh["app_door"]["b_m"]
    if entrance_sides:
        pts = [q for s in entrance_sides for q in DW.side_seg(*s)]
        a, b = [min(q[0] for q in pts) * G, min(q[1] for q in pts) * G], [max(q[0] for q in pts) * G, max(q[1] for q in pts) * G]
    ap = {"id": "A", "cells": sorted(c for cs in cells.values() for c in cs), "type_export": sh["type"], "type_layout": sh["type"],
          "net_area_m2": 0.0, "outline_m": [], "entrance_m": [[a[0] + G, a[1] + G], [b[0] + G, b[1] + G]],
          "transform": {"canonical": {"sx": 1, "sy": 1, "ox": G, "oy": G}, "symmetry": "id"},
          "rooms": [{"char": ch, "type": lay["legend"][ch], "cells": sorted(cs)} for ch, cs in sorted(cells.items())]}
    party = sorted([list(k) for k, v in kinds.items() if v == {"party"}])
    apts = [ap]
    if party:
        apts.append({"id": "P", "cells": party, "type_export": sh["type"], "type_layout": sh["type"], "net_area_m2": 0.0,
                     "outline_m": [], "entrance_m": None, "transform": {}, "rooms": []})
    b_ = {"id": "synthetic", "source": {}, "supports": [],
          "footprint": {"origin_m": [0.0, 0.0], "W": W + 2, "H": H + 2, "contour_m": contour},
          "cores": [{"id": "core", "cells": sorted([list(k) for k, v in kinds.items() if v == {"core"}])}],
          "storeys": [{"index": 0, "apartments": apts, "walls": [],
                       "corridors": [{"id": "corr", "cells": sorted([list(k) for k, v in kinds.items() if v == {"corridor"}]), "polygon_m": []}]}]}
    return b_, None


def context_equal(M, b: dict, sh: dict, door_sides: list | None = None) -> str | None:
    """compute_metrics' apartment context of `A` equals the shape (cells, side flags, door sides: the app door's, or the
    designer entrance sides when given), else the reason."""
    st = b["storeys"][0]
    ras = M.StoreyRaster(b, st)
    ctx, off, _ = M.apartment_context(b, st, st["apartments"][0], ras)
    if off != (1, 1):
        return f"offset {off}"
    if sorted(map(tuple, ctx["cells"])) != sorted(map(tuple, sh["cells"])):
        return "cells"
    if sorted((s["cell"][0], s["cell"][1], s["side"], s["flag"]) for s in ctx["sides"]) != \
            sorted((s["cell"][0], s["cell"][1], s["side"], s["flag"]) for s in sh["sides"]):
        return "side flags"
    want = sorted(map(tuple, door_sides if door_sides else sh["app_door"]["sides"]))
    if sorted(map(tuple, ctx["door"]["sides"])) != want:
        return f"door sides {sorted(map(tuple, ctx['door']['sides']))} != {want}"
    return None


def interior_doors(lay: dict) -> list:
    return [{"room": d["room"], "from": d["from"], "at": d["at"]} for d in lay["doors"] if not D.is_entrance(d)]


SLOT_FIELDS = ("chosen", "alternatives")


def is_slot(p: dict) -> list:
    out = []
    for s in p["sources"]:
        if s.get("kind") != "library":
            continue
        f = s["file"].rsplit("/", 1)[-1]
        fld = (s.get("field") or "").split("[")[0]
        if (f == "interiors.json" and fld in SLOT_FIELDS) or f == "i0_frozen.json" or (f == "gate_exceptions.json" and fld == "chosen"):
            out.append(f"{s['brief']} {s['record']} {f} {s.get('field')}")
    return out


def run_slots(M, A: dict, tmp: Path) -> dict:
    root = A["root"]
    res = {"compared": 0, "mismatches": [], "skipped": defaultdict(list), "directions_compared": 0, "slot_placements": 0,
           "designer_entrance_compared": 0, "other_flag_compared": 0}
    path = tmp / "synthetic_building.json"
    for p in A["placements"]:
        tags = is_slot(p)
        if not tags:
            continue
        res["slot_placements"] += 1
        qrec, g = A["q"].get(p["pl_id"]), A["g"].get(p["pl_id"])
        if qrec is None:
            res["skipped"]["no qual record"].append(p["pl_id"])
            continue
        if not g["parse"]["ok"]:
            res["skipped"]["parse"].append(p["pl_id"])
            continue
        ent = g["apartment"]["entrance_sides"] if g["apartment"]["entrance_source"] == "designed" else None
        if not g["apartment"]["structure_ok"]:
            res["skipped"]["a room is not simple (compute_metrics does not measure the apartment)"].append(p["pl_id"])
            continue
        sh = shape(root, p["shape_id"])
        lay = D.placed_layout(drawing(root, p["hash"]), p["sym"])
        # compute_metrics breaks an entrance-vote tie by room letter, like E12: give it the letters as checked (H008,
        # decisions AR21 and AR23), mapped from the drawn drawing's canonical letters to the measured drawing's
        mp = ((p["door_completion"].get("letters") or {}).get("map")) or {}
        cmap = None
        if mp:
            ld = D.placed_layout(drawing(root, p["drawn_hash"]), p["drawn_sym"])
            m2d = {}
            for ra, rb in zip(lay["grid"], ld["grid"]):
                for ca, cb in zip(ra, rb):
                    if ca != "#":
                        m2d[ca] = cb
            cmap = {mc: mp.get(dc, dc) for mc, dc in m2d.items()}
            lay = D._relabel(lay, cmap)
        b, why = synthetic(sh, lay, ent)
        if b is None:
            res["skipped"][why].append(p["pl_id"])
            continue
        why = context_equal(M, b, sh, ent)
        if why:
            res["skipped"][f"apartment context differs ({why.split(' ')[0]})"].append([p["pl_id"], why])
            continue
        path.write_text(json.dumps(b), encoding="utf-8")
        m = M.compute_metrics(str(path), checker_results={"A": {"layout": {"grid": lay["grid"], "legend": lay["legend"], "doors": interior_doors(lay)}}},
                              task_json_path=None, run_furnisher=False)
        ap = next(x for x in m["apartments"] if x["id"] == "A")
        if "zoning" not in ap:
            res["skipped"]["compute_metrics did not measure"].append([p["pl_id"], ap.get("check")])
            continue
        if ap["doors_from"] != "design":
            res["skipped"][f"doors_from {ap['doors_from']}"].append(p["pl_id"])
            continue
        bad = compare(qrec, ap, cmap)
        # the same frame (shift only): the directions too
        if qrec["apartment"]["xvent_axes"] != ap["cross_ventilation"]["directions"]:
            bad.append(["Q04 directions", qrec["apartment"]["xvent_axes"], ap["cross_ventilation"]["directions"]])
        res["directions_compared"] += 1
        res["compared"] += 1
        if ent:
            res["designer_entrance_compared"] += 1
        if any(s["flag"] == "other" for s in sh["sides"]):
            res["other_flag_compared"] += 1
        if bad:
            res["mismatches"].append({"pl_id": p["pl_id"], "slots": tags, "diff": bad})
    res["skipped"] = {k: v for k, v in res["skipped"].items()}
    return res


# ---- fixtures ----------------------------------------------------------------------------------------------------

def run_fixtures(M, A: dict) -> dict:
    root = A["root"]

    fx_root = Path(__file__).resolve().parents[1] / "fixtures"
    link = {(l["brief"], l["record"]): l["shape_id"] for l in A["links"] if l.get("version") == "v1.0"}
    by_shape = defaultdict(list)
    for p in A["placements"]:
        by_shape[p["shape_id"]].append(p)
    res = {"buildings": 0, "apartments": 0, "compared": 0, "mismatches": [], "unmatched": [], "ambiguous": [],
           "release_metrics_mismatches": [], "release_metrics_compared": 0}
    for fx in FIXTURES:
        brief = fx.split("/")[0]
        bpath = fx_root / fx / "building.json"
        b = json.loads(bpath.read_text(encoding="utf-8"))
        rel = json.loads((fx_root / fx / "metrics.json").read_text(encoding="utf-8"))["measures"]
        rel_by = {(a["storey"], a["id"]): a for a in rel["apartments"]}
        ranks = json.loads((fx_root / fx / "metrics.json").read_text(encoding="utf-8"))["interiors"]["ranks_by_record"]
        res["buildings"] += 1
        given, chosen = {}, {}
        for st in b["storeys"]:
            for ap in st["apartments"]:
                res["apartments"] += 1
                sid = link[(brief, ap["record"])]
                sh = shape(root, sid)
                W, H = sh["W"], sh["H"]
                tr = ap["transform"]["canonical"]
                # the building's layout L' (after the outline symmetry) in the record frame, the building's room chars
                grid = [["#"] * W for _ in range(H)]
                legend = {}
                for rm in ap["rooms"]:
                    legend[rm["char"]] = rm["type"]
                    for I, J in rm["cells"]:
                        wx = b["footprint"]["origin_m"][0] + (I + 0.5) * G
                        wy = b["footprint"]["origin_m"][1] + (J + 0.5) * G
                        cx, cy = tr["sx"] * wx - tr["ox"], tr["sy"] * wy - tr["oy"]
                        i, j = int(math.floor(cx / G)), int(math.floor(cy / G))
                        grid[H - 1 - j][i] = rm["char"]
                # the building's rooms mapped into the record frame are the layout as placed in the record (the
                # library layout under its symmetry, which is what the placement holds): `transform.symmetry` is
                # already part of it (checked: the 4 fixture apartments with symmetry mx match their placement unmirrored)
                L = {"grid": ["".join(row) for row in grid], "legend": legend, "doors": []}
                lab = D.Toolkit.get().C.labels_of({"W": W, "H": H}, L)
                cands = [p for p in by_shape[sid] if (A["q"].get(p["pl_id"]) or {}).get("placement", {}).get("type_labels") == lab]
                if not cands:
                    res["unmatched"].append([fx, ap["id"], ap["record"]])
                    continue
                rank = ranks.get(ap["record"])
                want = "chosen" if rank == 0 else f"alternatives[{rank - 1}]" if rank else None

                def score(p):
                    fields = [(s["file"].rsplit("/", 1)[-1], s.get("field")) for s in p["sources"] if s.get("kind") == "library" and s.get("record") == ap["record"]]
                    return (("gate_exceptions.json", "chosen") in fields and bool(ap.get("gate_exception")),
                            ("interiors.json", want) in fields, ("i0_frozen.json", None) in fields and rank == 0)
                cands.sort(key=lambda p: score(p), reverse=True)
                if len(cands) > 1 and score(cands[0]) == score(cands[1]):
                    res["ambiguous"].append([fx, ap["id"], ap["record"], [p["pl_id"][:12] for p in cands]])
                p = cands[0]
                lay = D.placed_layout(drawing(root, p["hash"]), p["sym"])
                # archive char -> building char, cell by cell (both in the record frame)
                cmap = {}
                for ra, rb in zip(lay["grid"], L["grid"]):
                    for ca, cb in zip(ra, rb):
                        if ca != "#":
                            cmap[ca] = cb
                doors = [{"room": cmap[d["room"]], "from": cmap[d["from"]], "at": d["at"]} for d in interior_doors(lay)]
                lb = {"grid": L["grid"], "legend": L["legend"], "doors": doors}
                given[f"s{st['index']}/{ap['id']}"] = {"layout": lb}
                chosen[(st["index"], ap["id"])] = (p, cmap)
        m = M.compute_metrics(str(bpath), checker_results=given, task_json_path=None, run_furnisher=False)
        for ap in m["apartments"]:
            k = (ap["storey"], ap["id"])
            if k not in chosen:
                continue
            p, cmap = chosen[k]
            qrec = A["q"][p["pl_id"]]
            if "zoning" not in ap:
                res["mismatches"].append({"fixture": fx, "apartment": ap["id"], "pl_id": p["pl_id"], "diff": [["not measured by compute_metrics", ap.get("check")]]})
                continue
            res["compared"] += 1
            bad = compare(qrec, ap, cmap)
            if ap["doors_from"] != "design":
                bad.append(["doors_from", "design", ap["doors_from"]])
            if bad:
                res["mismatches"].append({"fixture": fx, "apartment": ap["id"], "record": p["pl_id"], "diff": bad})
            # the same apartment in the release's own metrics.json (its door tree: the release's doors in the world frame)
            ra = rel_by.get(k)
            if ra is not None and "zoning" in ra:
                res["release_metrics_compared"] += 1
                bad2 = compare(qrec, ra, cmap)
                if bad2:
                    res["release_metrics_mismatches"].append({"fixture": fx, "apartment": ap["id"], "pl_id": p["pl_id"], "diff": bad2})
    return res


def main():
    home, out, tmp = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    tmp.mkdir(parents=True, exist_ok=True)
    M = QM.metrics()
    A = load(home)
    res = {"qual_version": QM.version(), "fixtures": run_fixtures(M, A), "slots": run_slots(M, A, tmp)}
    out.write_text(json.dumps(res, indent=1, default=str), encoding="utf-8")


if __name__ == "__main__":
    main()
