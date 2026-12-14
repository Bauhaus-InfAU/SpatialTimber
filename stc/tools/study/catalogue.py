"""The shape study's catalogue from a folder of subdivision app exports (H223; the H174 study as one tool).

A setup is named `<building>_D<depth>_<mix>` (e.g. `L40-c5_D13.75_m30-30-10-20-10`); its export is `<folder>/<setup>.json`
(the report's runner, `rerun/out/`) or `<folder>/<setup>/export.json` (H174's runs). Per setup the export is read the way
H174's `run_app.py` read it (`stc.briefs.new.from_export` with the mix of the setup's name, `stc.briefs.shapes.derive`), after
explicit checks of its form (`check_export`): anything unexpected stops the study with the reason instead of a guess.
`aggregate` then writes `shapes.json` and `summary.json` in H174's form (`scratch/H174/aggregate.py`, ported unchanged in its
counting), with the mirror-independent `variant_id` (`sv1`, H209) beside the older `shape_id` (`sh1`)."""
from __future__ import annotations

import hashlib
import json
import re
import time
from collections import Counter, defaultdict
from pathlib import Path

M = 0.625
SETUP_RE = re.compile(r"^(?P<building>L\d+(?:\.\d+)?-c\d+(?:\.\d+)?)_D(?P<depth>\d+(?:\.\d+)?)_(?P<mix>m\d+(?:-\d+){4})$")
TYPES = ("1r", "2r", "3r", "4r", "5r")
# the side kinds a derived shape may carry (stc.archive.importer: facade, core, corridor, party, other); `other` is
# counted by the derivation and must be 0 (H174: 0 on every setup), see check_derived
SIDE_KINDS = {"facade", "core", "corridor", "party", "other"}
# the fields of the export that the reading uses or has seen (the present program, H174 and the report's runner); a new
# field stops the study (`--accept-fields` lets a human accept it after reading what it means)
KNOWN = {
    "export": {"format", "version", "exportedAt", "units", "gridStep", "building", "types", "plans", "options", "current"},
    "option": {"index", "combo", "rank", "plans", "score", "floors", "supports"},
    "floor": {"floor", "units", "corridors"},
    "unit": {"id", "typeId", "typeName", "area", "geometricArea", "rings", "entrance", "violations", "plannedAs"},
    "entrance": {"a", "b", "inward"},
}


class StudyError(RuntimeError):
    pass


def jf(p):
    return json.loads(Path(p).read_text(encoding="utf-8-sig"))


def parse_setup(name: str) -> dict:
    m = SETUP_RE.match(name)
    if not m:
        raise StudyError(f"cannot read the setup name {name!r} (expected <building>_D<depth>_<mix>, e.g. L40-c5_D13.75_m30-30-10-20-10)")
    shares = [float(x) for x in m["mix"][1:].split("-")]
    if abs(sum(shares) - 100) > 1e-6:
        raise StudyError(f"{name}: the mix in the name sums to {sum(shares):g}, not 100")
    return {"setup": name, "building": m["building"], "depth": float(m["depth"]) if "." in m["depth"] else int(m["depth"]),
            "mix": m["mix"], "shares": dict(zip(TYPES, shares))}


def find_exports(folder) -> dict[str, Path]:
    """{setup: export path} of a folder in either form; both forms for one setup, or a file that is not a setup, stop."""
    folder = Path(folder)
    if not folder.is_dir():
        raise StudyError(f"no folder {folder}")
    out = {}
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.suffix == ".json" and not p.name.endswith(".meta.json") and p.name != "measure.json":
            name = p.stem
        elif p.is_dir() and (p / "export.json").is_file():
            name, p = p.name, p / "export.json"
        else:
            continue
        if not SETUP_RE.match(name):
            raise StudyError(f"{p}: not a setup name (expected <building>_D<depth>_<mix>); move it out of the exports folder")
        if name in out:
            raise StudyError(f"two exports for {name}: {out[name]} and {p}")
        out[name] = p
    if not out:
        raise StudyError(f"no export in {folder} (<setup>.json or <setup>/export.json)")
    return out


def meta_of(p: Path) -> Path | None:
    for q in (p.with_name(p.stem + ".meta.json"),):
        if q.is_file():
            return q
    return None


def check_export(exp: dict, name: str, accept_fields=()) -> list[str]:
    """The explicit reading of an export's form; raises on anything the study cannot read, returns notes."""
    notes = []
    acc = set(accept_fields or ())

    def new_fields(kind, keys):
        extra = set(keys) - KNOWN[kind] - acc
        if extra:
            raise StudyError(f"{name}: the export's {kind} has fields the study has not seen: {sorted(extra)}. Read what they mean "
                             "(a corridor along a whole side, an entrance that is a whole wall?) and give --accept-fields if they do not "
                             "change what an apartment's outline, type and sides are")
    if exp.get("format") != "apartment-mix-layouts":
        raise StudyError(f"{name}: not a subdivision app export (format {exp.get('format')!r})")
    new_fields("export", exp)
    tn = [t.get("name") for t in exp.get("types") or []]
    if tuple(tn) != TYPES:
        raise StudyError(f"{name}: apartment types {tn}, the study reads {list(TYPES)}")
    if not exp.get("options"):
        raise StudyError(f"{name}: the app made no subdivision option")
    b = exp.get("building") or {}
    if len(b.get("contours") or []) != 1:
        raise StudyError(f"{name}: {len(b.get('contours') or [])} building contours; the study reads one")
    for o in exp["options"]:
        new_fields("option", o)
        for fl in o["floors"]:
            new_fields("floor", fl)
            if fl.get("corridors"):
                notes.append(f"option {o['index']} floor {fl['floor']}: {len(fl['corridors'])} corridor polygons")
            for u in fl["units"]:
                new_fields("unit", u)
                if u.get("typeName") not in TYPES:
                    raise StudyError(f"{name}: option {o['index']} unit {u.get('id')} has type {u.get('typeName')!r}")
                if len(u.get("rings") or []) != 1:
                    raise StudyError(f"{name}: option {o['index']} unit {u['id']} has {len(u.get('rings') or [])} rings (holes or parts); "
                                     "the study reads one ring per apartment")
                e = u.get("entrance")
                if not isinstance(e, dict):
                    raise StudyError(f"{name}: option {o['index']} unit {u['id']} has no entrance")
                new_fields("entrance", e)
    return sorted(set(notes))[:20]


def check_derived(der: dict, name: str) -> None:
    """What the derivation must give for the study to count it (the meaning of the sides)."""
    c = der["counts"]
    if c.get("sides_flag_other"):
        raise StudyError(f"{name}: {c['sides_flag_other']} apartment sides are neither facade, core, corridor nor party (kind `other`); "
                         "the study does not guess what they are")
    if c.get("apartments_without_door_side"):
        raise StudyError(f"{name}: {c['apartments_without_door_side']} apartments have no side where the app put the entrance")
    for s in der["shapes"]:
        sides = s["sides"] if isinstance(s["sides"], list) else []
        kinds = {sd.get("flag") for sd in sides}
        if kinds - SIDE_KINDS:
            raise StudyError(f"{name}: shape {s['shape_id'][:12]} has side kinds {sorted(kinds - SIDE_KINDS)}")
        if s.get("door_wall") is None and s.get("door_wall_null_reason"):
            raise StudyError(f"{name}: shape {s['shape_id'][:12]} has no entrance wall ({s['door_wall_null_reason']})")


def derive_setup(name: str, export: Path, accept_fields=()) -> dict:
    """One setup as H174's run_app.py derived it (result.json form), with the export's sha256 and the checks."""
    from stc.briefs import new as N
    from stc.briefs import shapes as SHP
    from stc.floorplan import compliance as CO
    st = parse_setup(name)
    raw = Path(export).read_bytes()
    exp = json.loads(raw.decode("utf-8-sig"))
    t0 = time.time()
    notes = check_export(exp, name, accept_fields)
    mp = meta_of(Path(export))
    meta_shares = None
    if mp is not None:
        sh = ((jf(mp).get("params") or {}).get("shares"))
        if sh is not None:
            meta_shares = [float(x) for x in sh]
            if [round(x, 6) for x in meta_shares] != [round(st["shares"][t], 6) for t in TYPES]:
                raise StudyError(f"{name}: the runner's shares {meta_shares} differ from the setup name's mix {st['mix']}")
    b = exp["building"]
    xs = [q["x"] for q in b["contours"][0]["points"]]
    ys = [q["y"] for q in b["contours"][0]["points"]]
    length, depth = max(xs) - min(xs), max(ys) - min(ys)
    if abs(depth - float(st["depth"])) > 1e-6:
        raise StudyError(f"{name}: the building in the export is {depth:g} m deep, the name says {st['depth']}")
    doc, sub = N.from_export(export, shares=st["shares"], brief_id=f"study-{name}", meta_path=mp or Path(export).with_name("none.meta.json"))
    der = SHP.derive(doc, sub)
    check_derived(der, name)
    out = {"setup": name, "building": st["building"], "depth": st["depth"], "length": length if length != int(length) else int(length),
           "mix": st["mix"], "export": str(Path(export)), "export_sha256": hashlib.sha256(raw).hexdigest(),
           "meta": str(mp) if mp else None, "meta_shares": meta_shares, "notes": notes, "ok": True,
           "options": len(exp["options"]), "counts": der["counts"], "built": der["built"], "kept": der["kept_order"],
           "links": [{k: l.get(k) for k in ("record", "shape_id", "type", "n_apartments", "subdivisions", "net_area_m2", "outline_key")}
                     for l in der["links"]],
           "shapes": der["shapes"],
           "variant_ids": {s["shape_id"]: CO.variant_id(s) for s in der["shapes"]},
           "apartments": [{k: x[k] for k in ("subdivision", "storey", "unit_id", "type", "net_area_m2", "record")} for x in der["apartments"]],
           "seconds": round(time.time() - t0, 1)}
    if any(v is None for v in out["variant_ids"].values()):
        raise StudyError(f"{name}: a shape without a variant id")
    return out


# ------------------------------------------------------------------------------------------------ aggregate (H174) ---

def poly_area(key):
    pts = [tuple(map(float, p.split(","))) for p in key.split(";")]
    a = 0.0
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        a += x0 * y1 - x1 * y0
    return abs(a) / 2


def cover(counts, fracs=(0.5, 0.8, 0.9, 0.95, 1.0)):
    v = sorted(counts, reverse=True)
    tot = sum(v)
    out, acc, i = {}, 0, 0
    for f in fracs:
        while acc < f * tot - 1e-9:
            acc += v[i]
            i += 1
        out[f"{int(f * 100)}%"] = i
    return out


def need(pair_list, target):
    return sum(max(0, target - p["passing_base"]) for p in pair_list)


def frequent(pl, frac=0.8):
    pl = sorted(pl, key=lambda p: -p["_n"])
    tot = sum(p["_n"] for p in pl)
    out, acc = [], 0
    for p in pl:
        if acc >= frac * tot - 1e-9:
            break
        out.append(p)
        acc += p["_n"]
    return out


def aggregate(runs: list[dict], archive_index: dict, what: str = "") -> tuple[dict, dict, dict]:
    """(shapes doc, summary, draw) in H174's form from the per-setup results (`derive_setup`), in setup order of H174
    (sorted by setup name). `archive_index`: H174's `archive_index.json` form ({outline_keys_known, by_key_type})."""
    known = set(archive_index["outline_keys_known"])
    bkt = archive_index["by_key_type"]

    def arch(key, typ):
        v = bkt.get(f"{key}|{typ}", {})
        n, p = v.get("drawings", 0), v.get("passed", 0)
        if key not in known:
            state = "unknown outline"
        elif n == 0:
            state = "outline known, no interior of this type"
        else:
            state = "has interiors of this type"
        return {"state": state, "drawings": n, "drawn_layouts": v.get("layouts", 0), "passing_base": p,
                "passing_layouts": v.get("passed_layouts", 0)}

    runs = sorted(runs, key=lambda r: r["setup"])
    shapes = {}
    seq = []
    per_bd = defaultdict(lambda: {"runs": 0, "options": 0, "subdivisions": 0, "built": 0, "apartments": 0, "shapes": Counter()})
    for r in runs:
        rec2sid = {l["record"]: l["shape_id"] for l in r["links"]}
        sdoc = {s["shape_id"]: s for s in r["shapes"]}
        area = {l["shape_id"]: l["net_area_m2"] for l in r["links"]}
        bd = (r["building"], r["depth"])
        g = per_bd[bd]
        g["runs"] += 1
        g["options"] += r["options"]
        g["subdivisions"] += len(r["kept"])
        g["built"] += len(r["built"])
        g["apartments"] += len(r["apartments"])
        by_sub = defaultdict(list)
        for a in r["apartments"]:
            sid = rec2sid[a["record"]]
            by_sub[a["subdivision"]].append(sid)
            g["shapes"][sid] += 1
            s = shapes.get(sid)
            if s is None:
                d = sdoc[sid]
                s = shapes[sid] = {"shape_id": sid, "variant_id": r["variant_ids"][sid], "outline_key": d["outline_key"], "type": d["type"],
                                   "net_area_m2": area[sid], "outline_area_m2": round(poly_area(d["outline_key"]), 3),
                                   "bbox_m": [d["W"] * M, d["H"] * M], "edge_summary": d["edge_summary"],
                                   "depths": set(), "lengths": set(), "buildings": set(), "mixes": set(),
                                   "n_subdivisions": 0, "n_apartments": 0, "_subs": set(),
                                   "_draw": {"W": d["W"], "H": d["H"], "cells": d["cells"], "sides": d["sides"]}}
            s["depths"].add(r["depth"]); s["lengths"].add(r["length"]); s["buildings"].add(r["building"]); s["mixes"].add(r["mix"])
            s["n_apartments"] += 1
            s["_subs"].add((r["building"], r["depth"], r["mix"], a["subdivision"]))
        for idx in r["kept"]:
            seq.append((r["building"], r["depth"], r["mix"], idx, by_sub[idx]))
    for s in shapes.values():
        s["n_subdivisions"] = len(s.pop("_subs"))
        s["archive"] = arch(s["outline_key"], s["type"])
        for k in ("depths", "lengths", "buildings", "mixes"):
            s[k] = sorted(s[k])
    rows = sorted(shapes.values(), key=lambda s: (-s["n_apartments"], s["type"], s["shape_id"]))
    draw = {s["shape_id"]: s.pop("_draw") for s in rows}
    by_outline = {}
    for s in rows:
        o = by_outline.setdefault(s["outline_key"], {"outline_key": s["outline_key"], "outline_area_m2": s["outline_area_m2"],
                                                     "bbox_m": s["bbox_m"], "known": s["outline_key"] in known, "types": {},
                                                     "n_shapes": 0, "n_apartments": 0, "depths": set()})
        o["n_shapes"] += 1
        o["n_apartments"] += s["n_apartments"]
        o["depths"].update(s["depths"])
        t = o["types"].setdefault(s["type"], {"n_shapes": 0, "n_apartments": 0, **{k: s["archive"][k] for k in ("state", "drawings", "passing_base")}})
        t["n_shapes"] += 1
        t["n_apartments"] += s["n_apartments"]
    outl = sorted(by_outline.values(), key=lambda o: -o["n_apartments"])
    for o in outl:
        o["depths"] = sorted(o["depths"])
    pairs = {}
    for s in rows:
        k = (s["outline_key"], s["type"])
        p = pairs.setdefault(k, {"outline_key": k[0], "type": k[1], "n_shapes": 0, "n_apartments": 0, "depths": set(),
                                 "per_depth_apartments": Counter(), **s["archive"]})
        p["n_shapes"] += 1
        p["n_apartments"] += s["n_apartments"]
        p["depths"].update(s["depths"])
    for (b, dep), g in per_bd.items():
        for sid, n in g["shapes"].items():
            s = shapes[sid]
            pairs[(s["outline_key"], s["type"])]["per_depth_apartments"][dep] += n
    summary = {"app": what, "runs_ok": len(runs), "runs_failed": [],
               "totals": {"subdivisions": len(seq), "apartments": sum(s["n_apartments"] for s in rows), "shapes": len(rows),
                          "outlines": len(outl), "outline_type_pairs": len(pairs)}}
    summary["totals"]["variants"] = len({s["variant_id"] for s in rows})
    summary["totals"]["shape_states"] = dict(Counter(s["archive"]["state"] for s in rows))
    summary["totals"]["pair_states"] = dict(Counter(p["state"] for p in pairs.values()))
    summary["totals"]["pairs_under3_passing"] = sum(1 for p in pairs.values() if p["passing_base"] < 3)
    summary["coverage_shapes"] = cover([s["n_apartments"] for s in rows])
    summary["coverage_pairs"] = cover([p["n_apartments"] for p in pairs.values()])
    summary["coverage_outlines"] = cover([o["n_apartments"] for o in outl])
    summary["single_apartment_shapes"] = sum(1 for s in rows if s["n_apartments"] == 1)
    summary["single_subdivision_shapes"] = sum(1 for s in rows if s["n_subdivisions"] == 1)
    seen, seenp, curve = set(), set(), []
    for i, (_b, _d, _m, _idx, sids) in enumerate(seq, 1):
        seen.update(sids)
        seenp.update((shapes[x]["outline_key"], shapes[x]["type"]) for x in sids)
        if i in (1, 10, 25, 50, 100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7000, 8000) or i == len(seq):
            curve.append({"subdivisions": i, "shapes": len(seen), "pairs": len(seenp)})
    summary["growth_all"] = curve
    per = []
    for (b, dep), g in sorted(per_bd.items(), key=lambda kv: (kv[0][0], kv[0][1])):
        sids = list(g["shapes"])
        pl = {}
        for sid, n in g["shapes"].items():
            s = shapes[sid]
            k = (s["outline_key"], s["type"])
            q = pl.setdefault(k, dict(pairs[k], _n=0))
            q["_n"] += n
        sseq = [x for x in seq if x[0] == b and x[1] == dep]
        seen, gc = set(), []
        half = len(sseq) // 2
        for i, x in enumerate(sseq, 1):
            seen.update(x[4])
            if i == half:
                gc.append(len(seen))
        gc.append(len(seen))
        fr = frequent(list(pl.values()))
        per.append({"building": b, "depth": dep, "runs": g["runs"], "options": g["options"], "subdivisions": g["subdivisions"],
                    "built": g["built"], "apartments": g["apartments"], "shapes": len(sids),
                    "shapes_by_type": dict(sorted(Counter(shapes[x]["type"] for x in sids).items())),
                    "shapes_new_type": sum(1 for x in sids if shapes[x]["archive"]["drawings"] == 0),
                    "shapes_unknown_outline": sum(1 for x in sids if shapes[x]["archive"]["state"] == "unknown outline"),
                    "shapes_under3_passing": sum(1 for x in sids if shapes[x]["archive"]["passing_base"] < 3),
                    "pairs": len(pl), "pairs_by_type": dict(sorted(Counter(k[1] for k in pl).items())),
                    "pairs_new": sum(1 for p in pl.values() if p["drawings"] == 0),
                    "pairs_under3_passing": sum(1 for p in pl.values() if p["passing_base"] < 3),
                    "apartments_in_new_pairs": sum(p["_n"] for p in pl.values() if p["drawings"] == 0),
                    "coverage_shapes": cover(list(g["shapes"].values())),
                    "coverage_pairs": cover([p["_n"] for p in pl.values()]),
                    "shapes_after_half_and_all_subdivisions": gc,
                    "frequent80": {"pairs": len(fr), "new": sum(1 for p in fr if p["drawings"] == 0),
                                   "under3": sum(1 for p in fr if p["passing_base"] < 3),
                                   "need_to_2": need(fr, 2), "need_to_3": need(fr, 3)}})
    summary["per_building_depth"] = per
    allp = [dict(p, _n=p["n_apartments"]) for p in pairs.values()]
    fr = frequent(allp)
    summary["frequent80_all"] = {"pairs": len(fr), "new": sum(1 for p in fr if p["drawings"] == 0),
                                 "under3": sum(1 for p in fr if p["passing_base"] < 3), "need_to_2": need(fr, 2), "need_to_3": need(fr, 3)}
    fr9 = frequent(allp, 0.9)
    summary["frequent90_all"] = {"pairs": len(fr9), "new": sum(1 for p in fr9 if p["drawings"] == 0),
                                 "under3": sum(1 for p in fr9 if p["passing_base"] < 3), "need_to_2": need(fr9, 2), "need_to_3": need(fr9, 3)}
    summary["need_all_pairs"] = {"need_to_2": need(list(pairs.values()), 2), "need_to_3": need(list(pairs.values()), 3)}
    perdep = []
    for dep in sorted({r["depth"] for r in runs}):
        pl = [dict(p, _n=p["per_depth_apartments"][dep]) for p in pairs.values() if p["per_depth_apartments"][dep]]
        f = frequent(pl)
        perdep.append({"depth": dep, "pairs": len(pl), "apartments": sum(p["_n"] for p in pl),
                       "pairs_new": sum(1 for p in pl if p["drawings"] == 0),
                       "pairs_under3": sum(1 for p in pl if p["passing_base"] < 3),
                       "frequent80": {"pairs": len(f), "new": sum(1 for p in f if p["drawings"] == 0),
                                      "under3": sum(1 for p in f if p["passing_base"] < 3),
                                      "need_to_2": need(f, 2), "need_to_3": need(f, 3)},
                       "need_all_to_3": need(pl, 3)})
    summary["per_depth"] = perdep
    summary["pairs_in_how_many_depths"] = dict(sorted(Counter(len(p["depths"]) for p in pairs.values()).items()))
    pairs_out = []
    for p in sorted(pairs.values(), key=lambda p: -p["n_apartments"]):
        q = dict(p)
        q["depths"] = sorted(q["depths"])
        q["per_depth_apartments"] = {str(k): v for k, v in sorted(q["per_depth_apartments"].items())}
        pairs_out.append(q)
    doc = {"what": "every distinct apartment arrangement (shape_id sh1; variant_id sv1, the same under the 4 mirrors) the subdivision app made "
                   "over the setups, with frequency and archive coverage (drawings: archive, not completed, not malformed; passing_base: "
                   "as the archive index given says)", "app": what, "shapes": rows, "by_outline": outl, "by_outline_type": pairs_out}
    return doc, summary, draw


def divisions(runs: list[dict]):
    """Yield (setup, depth, subdivision index, [shape id of each apartment]) for every division, in setup order."""
    for r in sorted(runs, key=lambda r: r["setup"]):
        rec = {ln["record"]: ln["shape_id"] for ln in r["links"]}
        by = defaultdict(list)
        for a in r["apartments"]:
            by[a["subdivision"]].append(rec[a["record"]])
        for k in sorted(by):
            yield r["setup"], r["depth"], k, by[k]


def archive_index_fresh(home, passing: dict | None = None) -> dict:
    """H174's archive_index.json form from the archive now (`archive_index.py`): outline keys known (archive shapes and
    drawings), per key and type the drawings (not completed, not malformed) and layouts; `passing`, if given, is
    {(key, type): number of complying interiors} (the compliance under the files in force replaces H174's base list)."""
    from stc.evals.library import Library
    home = Path(home)
    L = Library(home=home)
    di = L.drawings_index
    keys = set()
    for p in sorted((home / "archive" / "shapes").glob("*/*.json")):
        keys.add(json.loads(p.read_bytes().decode("utf-8"))["outline_key"])
    drawings, layouts = defaultdict(set), defaultdict(set)
    for h, d in di.items():
        if d["completed"] or d["malformed"]:
            continue
        drawings[(d["outline_key"], d["apt_type"])].add(h)
        layouts[(d["outline_key"], d["apt_type"])].add(d["layout_hash"])
    keys |= {k for k, _ in drawings}
    passing = passing or {}
    return {"outline_keys_known": sorted(keys),
            "by_key_type": {f"{k}|{t}": {"drawings": len(drawings.get((k, t), ())), "layouts": len(layouts.get((k, t), ())),
                                         "passed": int(passing.get((k, t), 0)), "passed_layouts": int(passing.get((k, t), 0))}
                            for (k, t) in set(drawings) | set(passing)},
            "stats": {"drawings_index": len(di), "passing_from": "the compliance under the files in force" if passing else None}}
