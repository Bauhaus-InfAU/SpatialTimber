"""`stc brief shapes`: a brief's shapes, door walls and shape links, derived from its subdivisions (T015).

The import (`stc archive import`) gives B30-3S and A40-3S their shapes from the T029 records of the frozen sources
(`records.json`, made by T029 V1 and V2). A new brief has only its `subdivisions.json` (the app export of `stc brief new
--app`); this module derives the same things from it, through the import's own code, so that imported and new briefs
cannot drift apart:

1. the distinct subdivisions in T029 order (V1, `v1_subdivisions.py`: app options sorted by rank, score, index; a
   geometric duplicate, `t029common.option_sig`, is left out) and those with unassigned slab area (V2b,
   `v2b_raster_check.py`: a storey raster cell owned by nothing, or by two polygons; decision DR10, not built);
2. the shape records (V2, `v2_contexts.py`: the E13 context of every apartment of every distinct subdivision, its side
   flags from the world raster, `raster_flags`, grouped by `occupancy.context_signature` into records `C001`, ... in
   order of first appearance) with every apartment's record and canonical transform;
3. the door walls (`stc.archive.importer.doorwall.compute_records`, the A40-3S method, decision AR11);
4. the shapes (`stc.archive.importer.shapes.brief_shape`, `door_wall_block`, `shape_doc`: canonical frame, symmetry,
   `sh1` id) and the shape links (`shapes.brief_link`).

Steps 1 and 2 are ports of the loops of the vendored V1, V2b and V2 `main` functions (which write into their task
folder), calling the vendored helpers; steps 3 and 4 are the import's functions themselves. `derive` writes nothing;
for B30-3S, A40-3S and the parked D32-3S it reproduces `kept_order`, `raster_check.json`, `records.json` and the 493
imported shape links (tests/integration/test_brief_shapes.py).

Where the result lives (decisions AR12, AR25, DR3, DR12): never in the committed archive for a brief that is not in it.
`store` writes it into the rebuildable cache `<STC_HOME>/cache/` (outside git): new shape records under `shapes/`, the
links in `tables/shape_links.jsonl`, the shape measures S01 to S04 of new shapes under `measures/shape@<version>/`, all
in the archive's layout, so every reader that merges archive and cache (`stc.evals.status.Archive`) sees them; and the
brief itself under `briefs/<id>@<version>/` (byte copies of `brief.json` and `subdivisions.json`, and `derived.json`
with the records, apartments and door walls), so the composer finds an unregistered brief by its id. A shape already
in the archive is used as it is. Deleting the cache loses nothing: `ensure` derives again from the brief (a registered
brief in `<STC_HOME>/briefs/`, or the project folder named again). A registered brief's records are added to the
committed archive only by `to_archive` (append-only, through `stc.archive.store`; dry run by default), run by the
orchestrator, never by a query.
"""
from __future__ import annotations

import hashlib
import json
import os
from collections import Counter
from pathlib import Path

from .. import config
from ..core import contexts as _contexts
from ..core import doorwall as _doorwall
from ..archive.keys import link_key
from ..archive.store import ArchiveLock, Store, canonical_bytes, canonical_line, replace_with_retry, sha256_bytes

FORMAT = 1
DERIVE_VERSION = 1
# the research code the derivation runs, own code since rebuild R3 (before: v2_contexts.py with t029common and E13
# occupancy, doorwall_t04.py; the loops of v1_subdivisions.py and v2b_raster_check.py are ported below)
CORE = ("contexts", "context_common", "occupancy", "grid_common", "outlines", "outline_shapes", "doorwall")
CACHE_BRIEFS = "briefs"
FROZEN = ("B30-3S", "A40-3S")
LINKS = "tables/shape_links.jsonl"


class ShapesError(ValueError):
    pass


# ---- the vendored code -----------------------------------------------------------------------------------------------

def _v2():
    """V2's contexts (`stc.core.contexts`: its `raster_flags`; `stc.core.context_common` as `T`, `stc.core.occupancy`
    as `O`, the one module the archive's code uses)."""
    return _contexts


def code_pins() -> dict:
    """sha256 of every file the derivation runs (this module, the import's shape and door-wall code and the modules of
    `stc.core` it reads, `CORE`); stored with the result, so a change of code is a new derivation."""
    here = Path(__file__).resolve()
    imp = here.parent.parent / "archive" / "importer"
    core = here.parent.parent / "core"
    files = {"stc/briefs/shapes.py": here, "stc/archive/importer/shapes.py": imp / "shapes.py",
             "stc/archive/importer/doorwall.py": imp / "doorwall.py"}
    for n in CORE:
        files[f"stc/core/{n}.py"] = core / f"{n}.py"
    return {k: hashlib.sha256(Path(p).read_bytes()).hexdigest() for k, p in sorted(files.items())}


# ---- 1 and 2: subdivisions and records (ports of the V1, V2b and V2 loops) -------------------------------------------

def kept_order(doc: dict) -> tuple[list, dict]:
    """(distinct option indices in T029 order, {duplicate index: the kept index it equals}) (V1)."""
    T = _v2().T
    by_sig, kept, dups = {}, [], {}
    for o in sorted(doc["options"], key=lambda o: (o["rank"], o["score"], o["index"])):
        sig = T.option_sig(o)
        if sig in by_sig:
            dups[o["index"]] = by_sig[sig]
        else:
            by_sig[sig] = o["index"]
            kept.append(o["index"])
    return kept, dups


def derive_records(doc: dict, kept: list) -> dict:
    """{"records": [...] (records.json form), "apartments": [...] (apartments.csv rows), "unassigned": {index: [notes]}
    (V2b), "counts"} of the subdivisions `kept` in that order (V2; the storey raster is computed once per distinct storey
    plan, as V2 does, and also read for the V2b check)."""
    V = _v2()
    O, T = V.O, V.T
    opts = {o["index"]: o for o in doc["options"]}
    recs, order, rows = {}, [], []
    other_flags = no_door = changed_units = changed_sides = self_sides = 0
    changed_by_kind = Counter()
    x0, y0, _, _ = O.grid_frame(doc)
    raster_cache = {}
    unassigned = {}
    for idx in kept:
        o = opts[idx]
        for fl in sorted(o["floors"], key=lambda f: f["floor"]):
            pk = (tuple(sorted(T.placed_sig(x) + "#" + x["id"] for x in fl["units"])), json.dumps(fl["corridors"]))
            if pk not in raster_cache:
                raster_cache[pk] = O.floor_raster(doc, fl)
            own, conf = raster_cache[pk]
            void = sum(1 for v in own.values() if v[0] == "void")
            if void or conf:
                plan = o["plans"][fl["floor"]] if fl["floor"] < len(o["plans"]) else ""
                unassigned.setdefault(idx, []).append(f"storey {fl['floor']} plan {plan}: {void} unassigned cells, {len(conf)} conflicts")
            for ui, u in enumerate(fl["units"]):
                rec = O.occurrence(doc, fl, ui, u)
                rflags, bad = V.raster_flags(rec, u, own, x0, y0)
                self_sides += bad
                diff = [(sd["flag"], f) for sd, f in zip(rec["sides"], rflags) if sd["flag"] != f]
                if diff:
                    changed_units += 1
                    changed_sides += len(diff)
                    changed_by_kind.update(f"{a}->{b}" for a, b in diff)
                    rec = dict(rec)
                    rec["sides_e13_polygon_test"] = [dict(sd) for sd in rec["sides"]]
                    rec["sides"] = [dict(sd, flag=f) for sd, f in zip(rec["sides"], rflags)]
                    rec["edge_summary"] = dict(Counter(rflags))
                    rec["door"] = dict(rec["door"], flags=dict(Counter(sd["flag"] for sd in rec["sides"] if sd["door"])))
                    rec["flags_from"] = "world raster (differs from the E13 polygon test)"
                sig = json.dumps(O.context_signature(rec))
                other_flags += rec["edge_summary"].get("other", 0)
                if not rec["door"]["sides"]:
                    no_door += 1
                if sig not in recs:
                    cid = f"C{len(recs) + 1:03d}"
                    r = dict(rec)
                    r.update({"shape_id": cid, "signature": sig, "rank": None,
                              "representative": {"subdivision": idx, "storey": fl["floor"], "unit_id": u["id"]},
                              "subdivisions": [], "units": []})
                    recs[sig] = r
                    order.append(sig)
                r = recs[sig]
                if idx not in r["subdivisions"]:
                    r["subdivisions"].append(idx)
                r["units"].append(f"s{idx:03d}/f{fl['floor']}/{u['id']}")
                rows.append({"subdivision": idx, "storey": fl["floor"], "unit_id": u["id"], "type": u["typeName"],
                             "planned_as": u.get("plannedAs") or None, "net_area_m2": u["area"], "key": rec["key"],
                             "record": r["shape_id"], "sx": rec["canon"]["sx"], "sy": rec["canon"]["sy"],
                             "ox": rec["canon"]["ox"], "oy": rec["canon"]["oy"]})
    shapes = []
    for sig in order:
        r = recs[sig]
        r["n_apartments"] = len(r["units"])
        r["occurrences"] = r["n_apartments"]
        r["n_subdivisions"] = len(r["subdivisions"])
        shapes.append(r)
    counts = {"subdivisions": len(kept), "apartments": len(rows), "distinct_outlines": len({r["key"] for r in shapes}),
              "distinct_outline_type": len({(r["key"], r["type"]) for r in shapes}), "records": len(shapes),
              "sides_flag_other": other_flags, "apartments_without_door_side": no_door,
              "flag_correction": {"apartments_changed": changed_units, "sides_changed": changed_sides,
                                  "by_kind": dict(changed_by_kind), "sides_self_after_correction": self_sides},
              "records_by_type": dict(sorted(Counter(r["type"] for r in shapes).items())),
              "apartments_by_type": dict(sorted(Counter(x["type"] for x in rows).items())),
              "records_single_apartment": sum(1 for r in shapes if r["n_apartments"] == 1),
              "records_single_subdivision": sum(1 for r in shapes if r["n_subdivisions"] == 1)}
    return {"records": shapes, "apartments": rows, "unassigned": unassigned, "counts": counts}


# ---- 3 and 4: door walls, shapes, links (the import's functions) -----------------------------------------------------

def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def derive(brief: dict, subdivisions: dict, *, refs: dict | None = None, origin_path: str | None = None) -> dict:
    """Everything the module docstring lists for a brief (`brief.json` and `subdivisions.json` as dicts); writes nothing.
    `refs` (the `brief_refs` of the links) and `origin_path` (the shapes' origin) default to the brief's id and version."""
    from ..archive.importer import doorwall as DW
    from ..archive.importer import shapes as SH
    exp = subdivisions.get("app_export")
    if not isinstance(exp, dict) or exp.get("format") != "apartment-mix-layouts" or not exp.get("options"):
        raise ShapesError(f"{brief.get('id')}: subdivisions.json has no app export with options (run `stc brief new --app`)")
    bid, ver = brief["id"], brief.get("version")
    kept, dups = kept_order(exp)
    rr = derive_records(exp, kept)
    dw = DW.compute_records(exp, rr["records"])
    method = DW.method()
    D = _doorwall
    origin_path = origin_path or f"{bid}@{ver}/subdivisions.json"
    docs, record_shape, problems = {}, {}, []
    for r in rr["records"]:
        rid = r["shape_id"]
        c, alias, err = SH.brief_shape(r)
        if err:
            problems.append(f"{rid}: {err}")
        e = dw["records"][rid]
        if e["signature"] != D.geometry_signature(r):
            problems.append(f"{rid}: door wall signature differs from the record")
        doc = SH.shape_doc(c, SH.door_wall_block(e, method), None)
        sid = doc["shape_id"]
        doc = docs.setdefault(sid, doc)
        if alias not in doc["aliases"]["ctx_hash"]:
            doc["aliases"]["ctx_hash"] = sorted(doc["aliases"]["ctx_hash"] + [alias])
        o = {"root": "brief", "path": origin_path, "id": rid}
        if o not in doc["origins"]:
            doc["origins"] = sorted(doc["origins"] + [o], key=lambda x: (x.get("path", ""), x.get("id", "")))
        record_shape[rid] = sid
    if problems:
        raise ShapesError(f"{bid}: {len(problems)} shape problems: " + "; ".join(problems[:20]))
    types = {t["name"]: t for t in brief["mix"]["types"]}
    refs = refs or {"brief": f"{bid} {ver}", "subdivisions": origin_path}
    lrefs = {"task": None, "brief_status": "frozen release" if brief.get("frozen") else "derived by stc brief shapes",
             "area_target_source": "brief.json mix.types", "brief_refs": refs,
             "door_wall_source": "computed by stc.briefs.shapes: stc.archive.importer.doorwall.compute_records (rule full) "
                                 "from the app export of subdivisions.json"}
    links = [SH.brief_link(r, record_shape[r["shape_id"]], dw["records"][r["shape_id"]], bid, ver, types, lrefs)
             for r in rr["records"]]
    built = [i for i in kept if i not in rr["unassigned"]]
    return {"format": FORMAT, "derive_version": DERIVE_VERSION, "brief": bid, "version": ver,
            "kept_order": kept, "duplicates": {str(k): v for k, v in sorted(dups.items())},
            "unassigned_area": {str(k): v for k, v in sorted(rr["unassigned"].items())}, "built": built,
            "records": rr["records"], "apartments": rr["apartments"], "door_walls": dw["records"],
            "door_wall_stats": dw["stats"], "record_shape": record_shape, "shapes": [docs[k] for k in sorted(docs)],
            "links": links, "counts": dict(rr["counts"], options=len(exp["options"]), duplicates=len(dups),
                                           unassigned_area=len(rr["unassigned"]), built=len(built), shapes=len(docs),
                                           links=len(links))}


# ---- locating a brief --------------------------------------------------------------------------------------------------

def cache_root(home=None) -> Path:
    """`<STC_HOME>/cache/` (the rebuildable cache, decision AR25)."""
    return config.resolve_home(home).path / "cache"


def brief_cache_dir(bid: str, version: str, home=None) -> Path:
    return cache_root(home) / CACHE_BRIEFS / f"{bid}@{version}"


def find(ref: str, version: str | None = None, home=None) -> dict:
    """{"folder", "registered", "cached", "brief_bytes", "sub_bytes"} of a brief named by a folder (or its brief.json),
    a registered id (`<STC_HOME>/briefs/<id>/`) or the id of a brief derived before (`<STC_HOME>/cache/briefs/<id>@<v>/`)."""
    from . import store as BST
    p = Path(ref)
    if p.exists():
        folder, registered = BST.locate(ref, home)
        cached = False
    else:
        folder = None
        try:
            folder, registered = BST.locate(ref, home)
            cached = False
        except BST.BriefError:
            root = cache_root(home) / CACHE_BRIEFS
            hits = sorted(d for d in root.glob(f"{ref}@*") if (d / "brief.json").is_file()) if root.is_dir() else []
            if version:
                hits = [d for d in hits if d.name == f"{ref}@{version}"]
            if len(hits) != 1:
                raise ShapesError(f"no brief {ref!r}: not a folder, not registered in {BST.briefs_dir(home)}, and "
                                  + (f"{len(hits)} derived versions in the cache ({', '.join(d.name for d in hits)}): name --version"
                                     if hits else "not derived before (run `stc brief shapes <brief folder>`)")) from None
            folder, registered, cached = hits[0], False, True
    bb = (folder / "brief.json").read_bytes()
    sp = folder / "subdivisions.json"
    if not sp.is_file():
        raise ShapesError(f"{folder} has no subdivisions.json (run `stc brief new --app`, or put the app export's scaffold there)")
    return {"folder": folder, "registered": registered, "cached": cached, "brief_bytes": bb, "sub_bytes": sp.read_bytes()}


def _inputs(loc: dict) -> dict:
    return {"brief_sha256": _sha(loc["brief_bytes"]), "subdivisions_sha256": _sha(loc["sub_bytes"])}


# ---- storing into the rebuildable cache ------------------------------------------------------------------------------

def _archive_view(home):
    from ..evals.status import Archive
    return Archive(config.resolve_home(home).path)


def _archive_root(home) -> Path:
    return config.resolve_home(home).path / "archive"


def in_archive(bid: str, version: str, home=None) -> list[dict]:
    """The committed archive's links of a brief version (never the cache's)."""
    p = _archive_root(home) / LINKS
    out = []
    if p.exists():
        with open(p, "rb") as fh:
            for ln in fh:
                if ln.strip():
                    l = json.loads(ln)
                    if l.get("brief") == bid and l.get("version") == version:
                        out.append(l)
    return out


def comparable_link(l: dict) -> dict:
    """A link without the fields that say where it came from (task, brief status, references, door-wall source, the
    area target's source): what two derivations of the same brief must agree in."""
    out = {k: v for k, v in l.items() if k not in ("task", "brief_status", "brief_refs", "door_wall_source")}
    if out.get("area_target"):
        out["area_target"] = {k: v for k, v in out["area_target"].items() if k != "source"}
    return out


def comparable_shape(d: dict) -> dict:
    """A shape record without aliases and origins (which list every source that named it), and without its door wall
    method's `decision` label (provenance words: the publication pass of 2026-12-14 took a person's name out of the
    code's label, the archive's records keep the old words; the rule, the source and the result are still compared)."""
    out = {k: v for k, v in d.items() if k not in ("aliases", "origins")}
    dw = out.get("door_wall")
    if isinstance(dw, dict) and isinstance(dw.get("method"), dict) and "decision" in dw["method"]:
        out["door_wall"] = {**dw, "method": {k: v for k, v in dw["method"].items() if k != "decision"}}
    return out


def store(derived: dict, loc: dict, home=None, dry: bool = False) -> dict:
    """Write a derivation into the rebuildable cache (module docstring). Refuses a brief whose links the committed
    archive holds (B30-3S, A40-3S, and a registered brief after `to_archive`) and a second derivation of one brief version
    from other subdivisions (decision DR3: a change of a brief's data is a new version). Returns what was written."""
    from ..evals.measures import runs as RUNS
    from ..evals.measures import shape as SM
    bid, ver = derived["brief"], derived["version"]
    if in_archive(bid, ver, home):
        raise ShapesError(f"{bid} {ver}: the committed archive holds its shape links; nothing goes into the cache")
    croot = cache_root(home)
    bdir = brief_cache_dir(bid, ver, home)
    inputs = _inputs(loc)
    rec = {"format": FORMAT, "brief": bid, "version": ver, "inputs": inputs, "code": code_pins(),
           "registered": bool(loc["registered"]), "source_folder": str(loc["folder"]),
           **{k: derived[k] for k in ("derive_version", "kept_order", "duplicates", "unassigned_area", "built", "records",
                                       "apartments", "door_walls", "record_shape", "counts")}}
    old = None
    if (bdir / "derived.json").is_file():
        old = json.loads((bdir / "derived.json").read_bytes().decode("utf-8"))
        if old.get("inputs", {}).get("subdivisions_sha256") != inputs["subdivisions_sha256"] or \
                old.get("inputs", {}).get("brief_sha256") != inputs["brief_sha256"]:
            raise ShapesError(f"{bid} {ver}: derived before from other inputs ({bdir}); a change of a brief's data is a new "
                              "version (decision DR3): give the brief a newer version, or delete that folder of the cache")
    # the brief's project: the one that first derived it (STC_PROJECT, else the folder holding the brief folder), kept
    # from then on, so a building's provenance does not depend on the folder a later call runs in (export = retrieve)
    if old and old.get("project"):
        rec["project"], rec["source_folder"] = old["project"], old.get("source_folder", rec["source_folder"])
    else:
        from ..archive.provenance import project_info
        first = Path(old["source_folder"]) if old and old.get("source_folder") else Path(loc["folder"])
        rec["project"] = project_info(os.environ.get("STC_PROJECT") or first.parent)
    A = _archive_view(home)
    arch_root = _archive_root(home)
    w = Counter()
    new_shapes = []
    for d in derived["shapes"]:
        rel = Store.shape_rel(d["shape_id"])
        if (arch_root / rel).exists():
            w["shapes_in_archive"] += 1
            continue
        cp = croot / rel
        if cp.exists():
            have = json.loads(cp.read_bytes().decode("utf-8"))
            if comparable_shape(have) != comparable_shape(d):
                raise ShapesError(f"shape {d['shape_id']}: the cache holds another record under this id")
            w["shapes_in_cache"] += 1
            continue
        new_shapes.append(d)
    w["shapes_new"] = len(new_shapes)
    links_have = {link_key(l): l for l in A.shape_links}
    new_links = []
    for l in derived["links"]:
        h = links_have.get(link_key(l))
        if h is None:
            new_links.append(l)
        elif comparable_link(h) != comparable_link(l):
            raise ShapesError(f"link {link_key(l)}: the cache holds another link under this key")
    w["links_new"] = len(new_links)
    w["links_present"] = len(derived["links"]) - len(new_links)
    sver = A.version("shape")
    smeas = []
    if sver == SM.version():
        have_m = A.measures("shape")
        by_sid = {}
        for l in derived["links"]:
            by_sid.setdefault(l["shape_id"], []).append(l)
        for d in new_shapes:
            if d["shape_id"] in have_m:
                continue
            if d["app_door"]["a_m"] is None or d["app_door"]["b_m"] is None:
                # an apartment the app gave no door side (no core or corridor contact): the shape measures (S03 app door
                # length) are not computable; the shape and its link are kept, the shape has no measure line
                w["shape_measures_no_app_door"] += 1
                continue
            smeas.append(SM.record(d, by_sid.get(d["shape_id"], []), sver))
    else:
        w["shape_measures_skipped_version"] = 1
    w["shape_measures_new"] = len(smeas)
    if dry:
        return dict(w, dry=True, cache=str(croot))
    st = Store(croot)
    croot.mkdir(parents=True, exist_ok=True)
    with st.lock:
        for d in new_shapes:
            st.put_shape(d)
        st.table(LINKS, link_key).append(new_links)
        if smeas:
            st.put_json(f"measures/{sver}/version.json", {"version": sver, "pins": SM.pins()})
            stab = st.sharded(f"measures/{sver}", lambda r: r["shape_id"], lambda r: r["shape_id"][:2])
            keys = RUNS.new_keys(stab, smeas, lambda r: r["shape_id"])
            stab.append(smeas)
            from ..deps import stamp_cached
            RUNS.record(st, stamp_cached(), {sver: keys}, kind="brief_shapes")
        bdir.mkdir(parents=True, exist_ok=True)
        for name, data in (("brief.json", loc["brief_bytes"]), ("subdivisions.json", loc["sub_bytes"]),
                           ("derived.json", canonical_line(rec))):
            p = bdir / name
            if not p.exists() or p.read_bytes() != data:
                tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
                tmp.write_bytes(data)
                replace_with_retry(tmp, p)
                w["brief_files_written"] += 1
    return dict(w, dry=False, cache=str(croot), brief_dir=str(bdir))


# ---- the command and its helpers -------------------------------------------------------------------------------------

def _load_pair(loc: dict) -> tuple[dict, dict]:
    from . import store as BST
    b = json.loads(loc["brief_bytes"].decode("utf-8"))
    BST.validate(b, str(loc["folder"] / "brief.json"))
    s = json.loads(loc["sub_bytes"].decode("utf-8"))
    if s.get("brief") not in (None, b["id"], BST.content_id(b)):        # a registered brief keeps its scaffold's content id
        raise ShapesError(f"{loc['folder']}: subdivisions.json is of brief {s.get('brief')}, brief.json is {b['id']}")
    return b, s


def fitting_drawings(shapes: list[dict], home=None) -> dict:
    """{shape_id: number of archive drawings (archive and cache) with the shape's outline key and apartment type}: the
    candidates of its library (`stc.evals.library.Library.candidates`); 0 means no drawing fits the shape."""
    from ..evals.library import Library
    L = Library(home=config.resolve_home(home).path)
    by = Counter((d["outline_key"], d["apt_type"]) for d in L.drawings_index.values()
                 if not d["completed"] and not d["malformed"])
    return {d["shape_id"]: by.get((d["outline_key"], d["type"]), 0) for d in shapes}


def run(ref: str, version: str | None = None, home=None, dry: bool = False) -> dict:
    """`stc brief shapes`: derive a brief's shapes and links and keep them in the rebuildable cache, or, for a brief whose
    links the archive holds (B30-3S, A40-3S), derive them and compare with the archive (nothing written). The report
    names every shape no drawing of the archive fits (`no_fitting_drawing`)."""
    loc = find(ref, version, home)
    b, s = _load_pair(loc)
    if version and b.get("version") != version:
        raise ShapesError(f"{loc['folder']} is {b['id']} {b.get('version')}, not version {version}")
    d = derive(b, s, refs={"brief": f"{b['id']} {b.get('version')}", "registered": bool(loc["registered"]),
                           "brief_sha256": _sha(loc["brief_bytes"]), "subdivisions_sha256": _sha(loc["sub_bytes"])})
    arch = in_archive(b["id"], b.get("version"), home)
    out = {"brief": b["id"], "version": b.get("version"), "folder": str(loc["folder"]), "registered": bool(loc["registered"]),
           "counts": d["counts"], "built": d["built"], "unassigned_area": d["unassigned_area"]}
    if arch:
        out["archive"] = compare_with_archive(d, home)
        out["where"] = "committed archive (compared, nothing written)"
    else:
        out["written"] = store(d, loc, home, dry=dry)
        out["where"] = "rebuildable cache" + (" (dry run, nothing written)" if dry else "")
    fit = fitting_drawings(d["shapes"], home)
    used = {l["shape_id"] for l in d["links"] if set(l["subdivisions"] or []) & set(d["built"])}
    out["no_fitting_drawing"] = [{"record": l["record"], "shape_id": l["shape_id"], "type": l["type"],
                                  "n_apartments": l["n_apartments"], "in_built_subdivisions": l["shape_id"] in used}
                                 for l in d["links"] if fit[l["shape_id"]] == 0]
    out["drawings_per_shape"] = {l["record"]: fit[l["shape_id"]] for l in d["links"]}
    return out


def compare_with_archive(d: dict, home=None) -> dict:
    """A derivation against the committed archive: links (key and every field but the provenance ones, `comparable_link`)
    and shape records (`comparable_shape`)."""
    arch = {link_key(l): l for l in in_archive(d["brief"], d["version"], home)}
    mine = {link_key(l): l for l in d["links"]}
    same = sum(1 for k in mine if k in arch and comparable_link(arch[k]) == comparable_link(mine[k]))
    root = _archive_root(home)
    shapes_same = 0
    for s in d["shapes"]:
        p = root / Store.shape_rel(s["shape_id"])
        if p.exists() and comparable_shape(json.loads(p.read_bytes().decode("utf-8"))) == comparable_shape(s):
            shapes_same += 1
    return {"links_archive": len(arch), "links_derived": len(mine), "links_equal": same,
            "links_only_in_archive": sorted(map(list, set(arch) - set(mine)))[:10],
            "links_only_derived": sorted(map(list, set(mine) - set(arch)))[:10],
            "shapes_derived": len(d["shapes"]), "shapes_equal_in_archive": shapes_same}


def ensure(ref: str, version: str | None = None, home=None) -> dict:
    """The stored derivation (`derived.json` of the cache) of a brief, derived and stored first when it is missing or was
    made from other inputs or code (the cache is rebuildable, AR25). Returns {"derived": the record, "brief": brief.json,
    "subdivisions": subdivisions.json, "folder": the cache folder of the brief}."""
    loc = find(ref, version, home)
    b, s = _load_pair(loc)
    bdir = brief_cache_dir(b["id"], b.get("version"), home)
    p = bdir / "derived.json"
    rec = json.loads(p.read_bytes().decode("utf-8")) if p.is_file() else None
    fresh = (rec is not None and rec.get("inputs") == _inputs(loc) and rec.get("code") == code_pins()
             and rec.get("derive_version") == DERIVE_VERSION)
    if not fresh:
        # same inputs and other code: derived again; the links and shapes must be the ones stored (`store` checks), the
        # brief's project is kept
        run(ref, version, home)
        rec = json.loads(p.read_bytes().decode("utf-8"))
    return {"derived": rec, "brief": json.loads((bdir / "brief.json").read_bytes().decode("utf-8")),
            "subdivisions": json.loads((bdir / "subdivisions.json").read_bytes().decode("utf-8")), "folder": bdir}


# ---- the archive step for a registered brief (orchestrator only) -----------------------------------------------------

def to_archive(bid: str, version: str, home=None, write: bool = False) -> dict:
    """Move a registered brief's derived shapes, links and shape measures from the rebuildable cache into the committed
    archive (append-only, through `stc.archive.store` under the archive lock), then take them out of the cache, so each
    key lives in exactly one place. Dry run unless `write`. Refuses an unregistered brief (content id) and a brief whose
    cached derivation does not match its registered folder."""
    from . import store as BST
    if BST.CONTENT_ID.match(bid):
        raise ShapesError(f"{bid} is a content id: only a registered brief goes into the committed archive")
    reg = BST.briefs_dir(home) / bid
    if not (reg / "brief.json").is_file():
        raise ShapesError(f"{bid} is not registered in {BST.briefs_dir(home)}")
    loc = find(str(reg), None, home)
    b, _s = _load_pair(loc)
    if b.get("version") != version:
        raise ShapesError(f"{bid}: registered version is {b.get('version')}, not {version}")
    got = ensure(str(reg), version, home)
    der = got["derived"]
    if der["inputs"] != _inputs(loc):
        raise ShapesError(f"{bid} {version}: the cached derivation is not of the registered files")
    croot = cache_root(home)
    aroot = _archive_root(home)
    sids = sorted(set(der["record_shape"].values()))
    shapes_move = [s for s in sids if (croot / Store.shape_rel(s)).exists() and not (aroot / Store.shape_rel(s)).exists()]
    links = [l for l in _jsonl(croot / LINKS) if l.get("brief") == bid and l.get("version") == version]
    from ..evals.measures import shape as SM
    sver = SM.version()
    mdir = croot / "measures" / sver
    meas = [r for f in sorted(mdir.glob("*.jsonl")) if mdir.is_dir() for r in _jsonl(f) if r["shape_id"] in set(shapes_move)]
    plan = {"brief": bid, "version": version, "shapes": len(shapes_move), "links": len(links), "shape_measures": len(meas),
            "write": write, "archive": str(aroot)}
    if not write:
        return plan
    append_shapes(home, [(s, (croot / Store.shape_rel(s)).read_bytes()) for s in shapes_move], links, meas)
    # out of the cache (it is rebuildable; the archive now holds these keys)
    with ArchiveLock(croot / ".lock"):
        keys = {link_key(l) for l in links}
        _rewrite(croot / LINKS, lambda r: link_key(r) not in keys)
        moved = set(shapes_move)
        for f in sorted(mdir.glob("*.jsonl")) if mdir.is_dir() else []:
            _rewrite(f, lambda r: r.get("shape_id") not in moved)
        for s in shapes_move:
            os.remove(croot / Store.shape_rel(s))
    return dict(plan, written=True)


def append_shapes(home, shapes, links=(), measures=(), *, archive_root: Path | None = None) -> dict:
    """Append shape records, shape links and shape measure lines to the committed archive (append only, through
    `stc.archive.store` under the archive lock): the writer of `to_archive` (T015), also used by `stc.archive.studio` for
    the shapes of designs added from studio projects (studio-next/ARCHIVE.md section 3.2, step 1). `shapes`: shape records
    (dicts, written as canonical JSON) or `(shape_id, bytes)` pairs (a record's file copied byte for byte); a shape file
    is written once (the same bytes again is a no-op, other bytes an error). `links`: shape link lines (key
    `stc.archive.keys.link_key`), appended only for new keys. `measures`: shape measure lines of the code's version
    (`measures/shape@<version>/`, key `shape_id`), appended only for new keys. `archive_root` (default
    `<STC_HOME>/archive`). Returns `{shapes_written, links_appended, measures_appended}`."""
    from ..evals.measures import shape as SM
    aroot = Path(archive_root) if archive_root is not None else _archive_root(home)
    out = {"shapes_written": 0, "links_appended": 0, "measures_appended": 0}
    st = Store(aroot)
    with st.lock:
        for x in shapes:
            if isinstance(x, dict):
                out["shapes_written"] += bool(st.put_shape(x))
            else:
                sid, data = x
                out["shapes_written"] += bool(st.put_bytes(Store.shape_rel(sid), data))
        links = list(links)
        if links:
            out["links_appended"] = st.table(LINKS, link_key).append(links)
        measures = list(measures)
        if measures:
            sver = SM.version()
            st.put_json(f"measures/{sver}/version.json", {"version": sver, "pins": SM.pins()})
            out["measures_appended"] = st.sharded(f"measures/{sver}", lambda r: r["shape_id"], lambda r: r["shape_id"][:2]).append(measures)
    return out


def _jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    with open(p, "rb") as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


def _rewrite(p: Path, keep) -> None:
    rows = _jsonl(p)
    kept = [r for r in rows if keep(r)]
    if len(kept) == len(rows):
        return
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    tmp.write_bytes(b"".join(canonical_line(r) for r in kept))
    replace_with_retry(tmp, p)


def format_report(r: dict) -> str:
    c = r["counts"]
    lines = [f"{r['brief']} {r['version']} ({'registered' if r['registered'] else 'not registered'}): {r['folder']}",
             f"  subdivisions: {c['options']} app options, {c['duplicates']} duplicates, {c['subdivisions']} distinct, "
             f"{c['unassigned_area']} with unassigned area (not built, DR10), {c['built']} built",
             f"  apartments {c['apartments']}, records {c['records']}, shapes {c['shapes']}, links {c['links']}",
             f"  where: {r['where']}"]
    if r.get("archive"):
        a = r["archive"]
        lines.append(f"  archive: {a['links_equal']} of {a['links_archive']} links equal (derived {a['links_derived']}), "
                     f"{a['shapes_equal_in_archive']} of {a['shapes_derived']} shapes equal")
    if r.get("written"):
        lines.append("  cache: " + ", ".join(f"{k} {v}" for k, v in r["written"].items() if k not in ("cache", "brief_dir")))
    nf = r["no_fitting_drawing"]
    lines.append(f"  shapes no archive drawing fits: {len(nf)}" + (": " + ", ".join(
        f"{x['record']} {x['type']} ({x['n_apartments']} apartments{'' if x['in_built_subdivisions'] else ', no built subdivision'})"
        for x in nf) if nf else ""))
    return "\n".join(lines)


def built_subdivisions(home, brief: str, version: str | None) -> set | None:
    """The built subdivisions (distinct, no unassigned area) of a brief derived by `stc brief shapes`, from its cache
    folder (`derived.json`); None for a brief that was not derived (the frozen briefs: their release names them)."""
    root = Path(home) / "cache" / CACHE_BRIEFS
    if not root.is_dir():
        return None
    hits = [root / f"{brief}@{version}"] if version else sorted(root.glob(f"{brief}@*"))
    hits = [h for h in hits if (h / "derived.json").is_file()]
    if len(hits) != 1:
        return None
    rec = json.loads((hits[0] / "derived.json").read_bytes().decode("utf-8"))
    return set(rec.get("built") or [])
