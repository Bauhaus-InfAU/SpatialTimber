"""`stc archive import-refill`: the staged and cured interiors of the archive refill (T021, IN43, IN44, IN54; H220) into
the archive, beside the old ones.

What is imported: every complete stage folder of `<stage>/designed/` and `<stage>/cured/` (`stc.archive.refill`: one
folder per drawing, `<kind>/<shape id>/<hash>/`; a designed folder is complete when it has `judged.json` or the batch's
record in `runs.jsonl` with outcome `staged`) whose interior complies under the design files and the furniture set in
force (`stc.floorplan.compliance.archive_compliance` with `stage=`: the same facts and the same judge the app reads).
A folder that does not comply, or is not complete yet, is listed and left; nothing in the archive is deleted or
overwritten, and `not_complying/` is never read.

Per interior, through `stc.archive.store` under the archive lock, keyed or content-addressed:

1. the shape: the stage folder's shape when the archive holds it; else the shape record of the batch's brief
   (`stc.floorplan.brief.shape_of`, the entrance wall as the brief has it; `origins` name the brief and the H174
   catalogue id of the stage folder, which differs by the app door segment, H209), moved from the cache when it is
   there, with its shape measures;
2. the blobs: the stage's `check.json`, `provenance.json`, `judged.json` (`refill_stage_files`), the brief
   (`refill_brief`), the run's prompt as sent and design files (`prompt_as_sent`, `refill_design_files`) where the run
   folder still holds them, the dependency stamp;
3. the drawing: format 1 (`dz1`, the stage's own `drawing.json`) or, for a plan with open room lines or free-standing
   walls, format 2 (`dz2`, `stc.plan2.hashes`; FORMAT.md "Drawing format 2", written here for the first time:
   `format` 2, `hash_version` `dz2`, `layout` with `open` and `walls`);
4. the occurrence (`archive` `stc_add`, kind `added`, source `stc archive import-refill`) with its provenance event:
   who (agent, model, effort; for a cured one the mechanical cure, no model), `inputs.prompt_template`
   `archive refill <kind> (stc-refill@1)` (a 2-cell door protocol version, `doors_designed.TWO_CELL_PROMPT_VERSIONS`),
   `inputs.refill` (stage reference, pair, run, snapshot commit, design files, the judgement of the import: rule set,
   furniture set, outcome, score), `requirements` the rule set judged by (id and hash) and the furniture set,
   `lineage.derivation` `designed` or `cured` (with the parent drawing);
5. for a cured interior, a drawing-level lineage line `cured_from` (child the new drawing, parent the drawing it was
   cured from, `cures`, `who`);
6. for a format-1 drawing, its occurred placement measured into the archive (`Library.measure_missing`, as a studio
   addition); a format-2 drawing gets none: the archive's measure code reads cells and doors only (format 1) and would
   measure another plan (P5 of docs/open_walls.md); its facts are the floorplan tools' (`archive/facts.sqlite`).

An imported refill occurrence is told apart from an old one and from a studio addition by `inputs.refill`
(`is_refill_occurrence`); the libraries of the old briefs never offer a drawing all of whose occurrences are refill
or studio additions (AR36, `stc.evals.library`), so the releases and their counts do not change.

Idempotent and resumable: an interior whose stage reference has an occurrence already is skipped, drawings and shapes
are content-addressed, tables keyed; a dry run lists what would be written. No clock is read for the archive's content
(times come from the batch records)."""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

from .. import plan2 as P2
from . import add as ADD
from . import provenance as P
from .store import Store, canonical_bytes

from .doors_designed import REFILL_VERSION   # "stc-refill@1"
ROOT = "archive-refill"
SHAPE_ROOT = "archive refill brief"
KINDS = ("designed", "cured")
CURED_FROM = "cured_from"
BLOB_FORMAT = "archive-refill-blob@1"
SOURCE = "stc archive import-refill"


class RefillImportError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------- reading ---

def is_refill_occurrence(o: dict) -> bool:
    """An occurrence written by this import (`stc_add` with `inputs.refill`)."""
    return o.get("archive") == ADD.SOURCE_ARCHIVE and isinstance((o.get("inputs") or {}).get("refill"), dict)


def placed(drawing: dict, sym: str) -> dict:
    """The drawing as placed in a shape under `sym`, drawn form; a format-2 drawing with its `open` and `walls` mirrored
    with the grid (`plan2.mirror`); a format-1 drawing exactly as `doors.placed_layout` gives it."""
    from . import doors as D
    if drawing.get("format") != 2:
        return D.placed_layout(drawing, sym)
    lay = D.drawn_form(drawing["layout"])
    for k in ("open", "walls"):
        lay[k] = [dict(e) for e in drawing["layout"].get(k) or []]
    return lay if sym == "id" else P2.mirror(lay, sym, drawing["W"], drawing["H"])


def _plain(plan: dict) -> dict:
    out = {"grid": list(plan["grid"]), "legend": dict(plan.get("legend") or {}),
           "doors": [{"room": d["room"], "from": d["from"], "at": [d["at"][0], d["at"][1]]} for d in plan.get("doors") or []]}
    for k in ("open", "walls"):
        if plan.get(k):
            out[k] = [dict(e) for e in plan[k]]
    return out


def drawing_record(plan: dict, key: str, apt_type: str | None) -> tuple[dict, str]:
    """(the archive drawing record, sym_from_stored) of a plan in the outline key's frame: format 1 as
    `add.drawing_record` writes it; format 2 (FORMAT.md "Drawing format 2") with `stc.plan2.hashes`."""
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    pl = _plain(plan)
    h = P2.hashes(pl, key, True)
    if h["hash_version"] == "dz1":
        rec = ADD.drawing_record(dict(pl, outline_key=key, apt_type=apt_type))
        if rec["hash"] != h["hash"]:
            raise RefillImportError("the two format-1 hashes disagree")
        return rec, h["sym_from_stored"]
    c1 = A.canonical({"grid": pl["grid"], "legend": pl["legend"], "doors": pl["doors"]}, key, True)
    W, H, _ = A.key_raster(key)
    rec = {"hash": h["hash"], "hash_version": "dz2", "layout_hash": h["layout_hash"], "format": 2, "outline_key": key, "W": W, "H": H,
           "symmetries": c1["syms"], "apt_type": apt_type, "doors_known": True, "malformed": c1["malformed"],
           "malformed_reason": c1["malformed_reason"], "layout": h["layout"],
           "room_types": dict(sorted(Counter(h["layout"]["legend"].values()).items()))}
    return rec, h["sym_from_stored"]


def recompute_hash(rec: dict) -> str:
    """The hash of a stored drawing record recomputed from its layout (format 1: `dz1`; format 2: `dz2`)."""
    lay = placed(rec, "id")
    return P2.hashes(_plain(lay), rec["outline_key"], rec.get("doors_known", True))["hash"]


def _type_grid(plan: dict) -> list[str]:
    lg = plan.get("legend") or {}
    return ["".join("#" if ch == "#" else lg.get(ch, "?")[:3] + "|" for ch in row) for row in plan["grid"]]


def same_plan(a: dict, b: dict) -> bool:
    """The same plan up to room letters: cell types, doors, open lines and free walls (via the archive's relabelling)."""
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    if _type_grid(a) != _type_grid(b):
        return False

    def norm(p):
        pl = _plain(p)
        mp = P2._label_map(pl["grid"], pl["legend"], A.LABEL_CHARS)
        lab = lambda ch: mp.get(ch, "?" + str(ch))   # noqa: E731
        d = sorted((lab(x["room"]), lab(x["from"]) if x["from"] != "entrance" else "entrance", A._num(x["at"][0]), A._num(x["at"][1]))
                   for x in pl["doors"])
        o = sorted((tuple(sorted([lab(e["rooms"][0]), lab(e["rooms"][1])])), A._num(e["at"][0]), A._num(e["at"][1])) for e in pl.get("open") or [])
        w = sorted((lab(e["room"]), A._num(e["at"][0]), A._num(e["at"][1])) for e in pl.get("walls") or [])
        return d, o, w
    return norm(a) == norm(b)


def _json(p: Path):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def _jsonl(p: Path) -> list[dict]:
    if not Path(p).is_file():
        return []
    return [json.loads(ln) for ln in Path(p).read_text(encoding="utf-8").splitlines() if ln.strip()]


def stage_folders(stage: Path) -> list[dict]:
    """Every stage folder of `<stage>/designed/` and `<stage>/cured/`: {kind, shape_id (the folder's), hash, folder,
    ref (`<kind>/<shape id>/<hash>`), complete, why}."""
    from . import refill as RF
    stage = Path(stage)
    staged_runs = {}
    for r in _jsonl(stage / "runs.jsonl"):
        if r.get("outcome") == "staged" and r.get("stage"):
            staged_runs[Path(r["stage"]).as_posix().rstrip("/").split("/")[-1]] = r
    out = []
    for kind in KINDS:
        root = stage / kind
        for sd in sorted(p for p in root.iterdir() if p.is_dir()) if root.is_dir() else []:
            for hd in sorted(p for p in sd.iterdir() if p.is_dir()):
                missing = [f for f in RF.STAGE_FILES if not (hd / f).is_file()]
                why = None
                if missing:
                    why = "not complete: " + ", ".join(missing) + " missing"
                elif kind == "designed" and not (hd / RF.JUDGED_FILE).is_file() and hd.name not in staged_runs:
                    why = "not complete: no judged.json and no staged record in runs.jsonl"
                out.append({"kind": kind, "shape_id": sd.name, "hash": hd.name, "folder": hd.as_posix(), "ref": f"{kind}/{sd.name}/{hd.name}",
                            "complete": why is None, "why": why, "run_record": staged_runs.get(hd.name)})
    return out


def imported_refs(root: Path) -> dict[str, dict]:
    """{stage reference: occurrence} of the refill occurrences the archive holds."""
    out = {}
    d = Path(root) / "tables" / "occurrences"
    for p in sorted(d.glob("*.jsonl")) if d.is_dir() else []:
        for o in _jsonl(p):
            if is_refill_occurrence(o):
                out[o["inputs"]["refill"]["stage_ref"]] = o
    return out


# --------------------------------------------------------------------------------------------------- the plan ---

def make_plan(home, stage, *, files=None, furniture_set: str | None = None, cache=None, procs: int = 1, build: bool = True,
              compliance: dict | None = None, log=None) -> dict:
    """What an import would write (nothing is written): per stage folder its state (`import`, `imported before`,
    `fails`, `not complete`, `not judged`, `refused`) and, for each to import, the drawing record, symmetry, shape (new
    or in the archive) and the judgement. `compliance`: a result of `archive_compliance` over the stage (default: made
    here, measuring missing facts with `procs` processes when `build`)."""
    from ..floorplan import brief as B
    from ..floorplan import compliance as CO
    from ..floorplan import tools as TL
    from ..evals import rulesets as RS
    say = log or (lambda m: None)
    home = Path(home)
    root = ADD.archive_root(home)
    stage = Path(stage)
    folders = stage_folders(stage)
    done = imported_refs(root)
    fset = TL.furniture_set_in_use(furniture_set)
    fl = CO._files(files)
    complete = [f for f in folders if f["complete"]]
    if compliance is None:
        say(f"judging {len(complete)} complete stage folders (facts cache {cache or CO.default_cache(home)})")
        compliance = CO.archive_compliance(fl, home=home, stage=[stage / k for k in KINDS if (stage / k).is_dir()], cache=cache,
                                           furniture_set=fset, build=build, procs=procs, hashes={f["hash"] for f in complete})
    by_folder = {}
    for r in compliance["interiors"]:
        if r.get("folder"):
            by_folder[Path(r["folder"]).resolve().as_posix()] = r
    rs = TL.effective_ruleset(fl, furniture_set=fset)
    ruleset = {"id": rs["ruleset"], "hash": RS.ruleset_hash(rs)}
    if compliance.get("ruleset") and compliance["ruleset"] != ruleset["id"]:
        raise RefillImportError(f"the judgement's rule set {compliance['ruleset']} is not the files' {ruleset['id']}")
    items = []
    shapes_new = {}
    for f in folders:
        it = dict(f)
        items.append(it)
        if not f["complete"]:
            it["state"] = "not complete"
            continue
        if f["ref"] in done:
            it.update(state="imported before", occ_id=done[f["ref"]]["occ_id"], new_hash=done[f["ref"]]["hash"])
            continue
        r = by_folder.get(Path(f["folder"]).resolve().as_posix())
        if r is None:
            it.update(state="not judged", why="the compliance run has no row for this folder")
            continue
        it["judged"] = {k: r.get(k) for k in ("outcome", "verdict", "reason", "valid", "target", "failed", "rules_failed", "furniture_score",
                                              "variant_id", "shape_id", "left_out")}
        if r.get("outcome") != "complies":
            it["state"] = "fails" if r.get("outcome") in ("fails", "unreadable") else (r.get("outcome") or "not judged")
            continue
        d = Path(f["folder"])
        try:
            pj, drec, prov = _json(d / "plan.json"), _json(d / "drawing.json"), _json(d / "provenance.json")
            key, plan = drec["outline_key"], pj["plan"]
            rec, sym = drawing_record(plan, key, drec.get("apt_type"))
            if rec["format"] == 1 and (canonical_bytes(rec) != canonical_bytes({k: drec[k] for k in ADD.DRAWING_FIELDS})):
                raise RefillImportError("the format-1 record differs from the stage's drawing.json")
            if not same_plan(placed(rec, sym), plan):
                raise RefillImportError("the stored drawing placed under its symmetry is not the staged plan")
            if recompute_hash(rec) != rec["hash"]:
                raise RefillImportError("the drawing's hash does not recompute from its layout")
            if (root / Store.shape_rel(f["shape_id"])).is_file():
                sid, shape, shape_state = f["shape_id"], None, "in the archive"
            else:
                bp = prov.get("brief")
                if not bp or not (home / bp).is_file():
                    raise RefillImportError("the shape is not in the archive and the provenance names no brief file")
                brief = B.load(home / bp)
                shape, fit, _n = B.shape_of(brief)
                if fit or shape is None:
                    raise RefillImportError("the brief cannot be read: " + "; ".join(fit))
                if shape["outline_key"] != key:
                    raise RefillImportError("the brief's outline key is not the drawing's")
                if (prov.get("mirror_to_key_frame") or "id") != "id":
                    raise RefillImportError("the brief is not in the outline key's frame (mirror_to_key_frame); not handled")
                sid = shape["shape_id"]
                if (root / Store.shape_rel(sid)).is_file():
                    shape, shape_state = None, "in the archive"
                elif (home / "cache" / Store.shape_rel(sid)).is_file():
                    shape_state = "in the cache"
                else:
                    shape_state = "new"
                if shape is not None:
                    shapes_new.setdefault(sid, []).append(f["ref"])
            it.update(state="import", new_hash=rec["hash"], hash_version=rec.get("hash_version", "dz1"), format=rec["format"], sym=sym,
                      archive_shape_id=sid, shape_state=shape_state, _rec=rec, _shape=shape, _prov=prov,
                      drawing_in_archive=(root / Store.drawing_rel(rec["hash"])).is_file())
        except Exception as e:   # noqa: BLE001
            it.update(state="refused", why=f"{type(e).__name__}: {e}"[:300])
    cnt = Counter(i["state"] for i in items)
    imp = [i for i in items if i["state"] == "import"]
    return {"format": "stc-refill-import-plan@1", "stage": stage.as_posix(), "home": home.as_posix(), "ruleset": ruleset,
            "furniture_set": fset, "counts": dict(sorted(cnt.items())),
            "to_import": {"by_kind": dict(Counter(i["kind"] for i in imp)), "by_type": dict(sorted(Counter(i["_rec"]["apt_type"] for i in imp).items())),
                          "by_format": dict(Counter(i["format"] for i in imp)), "shapes_new": len(shapes_new),
                          "drawings_already_in_archive": sum(1 for i in imp if i["drawing_in_archive"])},
            "items": items, "compliance_counts": compliance.get("counts")}


def public_plan(plan: dict) -> dict:
    """The plan without the records (for JSON output)."""
    return dict(plan, items=[{k: v for k, v in i.items() if not k.startswith("_")} for i in plan["items"]])


# -------------------------------------------------------------------------------------------------- writing ---

def _blob(st: Store, kind: str, content) -> str:
    sha, _ = st.put_blob(canonical_bytes({"format": BLOB_FORMAT, "kind": kind, "content": content}),
                         {"kind": kind, "content_type": "application/json", "format": BLOB_FORMAT})
    return sha


def _texts(folder: Path, names=None) -> dict | None:
    folder = Path(folder)
    if not folder.is_dir():
        return None
    out = {}
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.suffix == ".md" and (names is None or p.name in names):
            out[p.name] = p.read_bytes().decode("utf-8")
    return out or None


def _run_dir(home: Path, prov: dict) -> Path | None:
    r = prov.get("run")
    return (home / r) if r and (home / r).is_dir() else None


def _iso(t: str | None) -> str | None:
    if not t:
        return None
    return t if "T" in t else t + "T00:00:00"


def build_event(it: dict, blobs: dict, stamp: dict, ruleset: dict, fset: str, stage_root: Path, home: Path) -> dict:
    """The provenance event of one imported refill interior (module docstring, step 4)."""
    from .studio import checker_version
    prov, kind = it["_prov"], it["kind"]
    rr = it.get("run_record") or {}
    rdir = _run_dir(home, prov)
    refill_rec = _json(rdir / "refill.json") if rdir is not None and (rdir / "refill.json").is_file() else rr
    judged_file = Path(it["folder"]) / "judged.json"
    staged_judged = _json(judged_file) if judged_file.is_file() else None
    if kind == "designed":
        when = refill_rec.get("at") or _iso(prov.get("date"))
        tq = "recorded" if refill_rec.get("at") else "reconstructed"
        who = {"designer_kind": prov.get("designer") or "agent", "model": prov.get("model"), "model_version": None,
               "tool": prov.get("agent"), "reasoning_effort": prov.get("effort"), "orchestration": prov.get("made_by"), "session_id": None}
        lineage = {"derivation": "designed", "parent_hash": None, "human_edited": False}
        brief_id = f"{ROOT}:{refill_rec.get('slug') or Path(prov.get('brief') or '').name.split('.')[0]}"
        run = {"run_id": f"{ROOT} {prov.get('run')}", "batch": prov.get("made_by"), "attempt": refill_rec.get("a"), "check_number": None,
               "timestamp": when, "wall_min": prov.get("minutes"), "tokens": prov.get("tokens_total"), "stop_reason": None,
               "exit": refill_rec.get("exit"), "cost_usd": prov.get("cost_usd")}
    else:
        when = _iso(prov.get("date"))
        tq = "reconstructed"
        who = {"designer_kind": "script", "model": None, "model_version": None, "tool": prov.get("made_by"), "reasoning_effort": None,
               "orchestration": None, "session_id": None}
        lineage = {"derivation": "cured", "parent_hash": prov.get("source_hash"), "human_edited": False}
        brief_id = f"{ROOT}:cured"
        run = {"run_id": f"{ROOT} cure {prov.get('source_hash')}", "batch": prov.get("made_by"), "attempt": None, "check_number": None,
               "timestamp": when, "wall_min": None, "tokens": None, "stop_reason": None, "exit": None}
    j = it["judged"]
    refill = {"stage_ref": it["ref"], "kind": kind, "stage_shape_id": it["shape_id"], "stage_hash": it["hash"],
              "pair": prov.get("pair"), "pair_rank": prov.get("pair_rank"), "mode": prov.get("mode"), "prompt": prov.get("prompt"),
              "run": prov.get("run"), "snapshot_commit": prov.get("snapshot_commit"), "design_files": prov.get("design_files"),
              "staged_under": {"ruleset": prov.get("ruleset"), "furniture_set": prov.get("furniture_set")},
              "staged_judged": staged_judged, "cures": prov.get("cures"), "source_hash": prov.get("source_hash"),
              "source_shape_id": prov.get("source_shape_id"), "source_sym": prov.get("source_sym"),
              "source_provenance": prov.get("source_provenance"), "differs": prov.get("differs"), "hard_pair": prov.get("hard_pair"),
              "variant": prov.get("variant"),
              "import_judged": {"ruleset": ruleset, "furniture_set": fset, "outcome": j.get("outcome"), "valid": j.get("valid"),
                                "target": j.get("target"), "furniture_score": j.get("furniture_score"), "variant_id": j.get("variant_id")},
              "blobs": blobs, "format": it["format"], "hash_version": it["hash_version"]}
    quality = {"run.timestamp": tq} if when else {}
    return P.event(
        brief_id=brief_id, ruleset=ruleset, project={"name": ROOT, "path_sha256": P.path_sha256(stage_root)}, stamp=stamp, time=when,
        who=who,
        inputs={"shape_id": it["archive_shape_id"], "apt_type": it["_rec"].get("apt_type"), "sym": it["sym"],
                "prompt_template": f"archive refill {kind} ({REFILL_VERSION})", "prompt_sent_blob": blobs.get("prompt_as_sent"),
                "existing_shown": refill_rec.get("existing") if kind == "designed" else None, "refill": refill},
        requirements={"gate": ["D1a"], "checker_version": checker_version(), "furnisher_version": fset, "furniture_set": fset,
                      "stamp_taken": "at import"},
        run=run,
        outcome={"logged": {"valid": j.get("valid"), "target": j.get("target"), "failed": sorted(j.get("rules_failed") or []),
                            "score": j.get("furniture_score"), "complete": None},
                 "recheck": None, "final": True, "accepted": None, "review": None},
        lineage=lineage, quality=quality)


def _ensure_shape(home: Path, root: Path, it: dict) -> str:
    from ..briefs import shapes as SHP
    from ..evals.measures import shape as SM
    from .studio import _take_out_of_cache
    sid = it["archive_shape_id"]
    if (root / Store.shape_rel(sid)).is_file():
        return "in the archive"
    cache_file = home / "cache" / Store.shape_rel(sid)
    if cache_file.is_file():
        SHP.append_shapes(home, [(sid, cache_file.read_bytes())], (), [], archive_root=root)
        _take_out_of_cache(home, sid)
        return "moved from the cache"
    doc = dict(it["_shape"])
    prov = it["_prov"]
    doc["origins"] = [{"root": SHAPE_ROOT, "id": Path(prov.get("brief") or "").name, "path": prov.get("brief"),
                       "catalogue_shape_id": it["shape_id"], "pair": prov.get("pair")}]
    meas = []
    if doc["app_door"]["a_m"] is not None and doc["app_door"]["b_m"] is not None:
        meas.append(SM.record(doc, [], SM.version()))
    SHP.append_shapes(home, [doc], (), meas, archive_root=root)
    return "new"


def _blobs(home: Path, root: Path, it: dict, stamp: dict, files_memo: dict) -> dict:
    st = Store(root)
    d = Path(it["folder"])
    prov = it["_prov"]
    out = {}
    with st.lock:
        stage_files = {n: _json(d / n) for n in ("check.json", "provenance.json", "judged.json") if (d / n).is_file()}
        out["refill_stage_files"] = _blob(st, "refill_stage_files", stage_files)
        if prov.get("brief") and (home / prov["brief"]).is_file():
            out["refill_brief"] = _blob(st, "refill_brief", _json(home / prov["brief"]))
        rdir = _run_dir(home, prov)
        if rdir is not None:
            pr = _texts(rdir / "designer", ("prompt.md", "MESSAGE.md"))
            if pr:
                out["prompt_as_sent"] = _blob(st, "prompt_as_sent", pr)
            df = _texts(rdir / "designer" / "design")
            zp = rdir / "designer" / "zones.md"
            if df is not None:
                if zp.is_file():
                    df["zones.md"] = zp.read_bytes().decode("utf-8")
                key = canonical_bytes(df)
                if key not in files_memo:
                    files_memo[key] = _blob(st, "refill_design_files", df)
                out["refill_design_files"] = files_memo[key]
        sha, _ = st.put_blob(canonical_bytes(stamp), {"kind": "dependency_stamp"})
        out["dependency_stamp"] = sha
    return out


def _add(home: Path, root: Path, rec: dict, ev: dict, sid: str, sym: str) -> dict:
    """`stc archive add` for a format-1 record; the same steps for a format-2 one (whose hash `add` cannot recompute)."""
    if rec["format"] == 1:
        return ADD.add(home, rec, ev, sid, sym)
    P.validate_event(ev)
    if recompute_hash(rec) != rec["hash"]:
        raise RefillImportError("format-2 drawing: the hash does not recompute")
    if not (root / Store.shape_rel(sid)).is_file():
        raise RefillImportError(f"shape {sid} is not in the archive")
    if sym not in rec["symmetries"]:
        raise RefillImportError(f"symmetry {sym!r} is not one of {rec['symmetries']}")
    occ = ADD.occurrence_record(rec, ev, sid, sym)
    st = Store(root)
    res = {"hash": rec["hash"], "occ_id": occ["occ_id"], "drawing_written": False, "occurrence_added": False, "shape_id": sid}
    with st.lock:
        res["drawing_written"] = st.put_drawing(rec)
        n = st.sharded("tables/occurrences", lambda o: o["occ_id"], lambda o: ADD._shard(o.get("time"))).append([occ])
        res["occurrence_added"] = bool(n)
    return res


def _cured_line(it: dict, occ_id: str) -> dict:
    prov = it["_prov"]
    return {"level": "drawing", "child": {"hash": it["new_hash"]}, "parent": {"hash": prov["source_hash"]}, "relation": CURED_FROM,
            "cures": prov.get("cures"), "who": prov.get("made_by"), "when": _iso(prov.get("date")), "claims": [occ_id],
            "source_shape_id": prov.get("source_shape_id"), "source_sym": prov.get("source_sym")}


def run(home, plan: dict, *, measure: bool = True, stamp: dict | None = None, log=None) -> dict:
    """Write what `plan` (`make_plan`) lists as `import`, in order. Returns {counts, items [{ref, state, hash, occ_id,
    shape, measured, problems}]}. A step that fails is named in `problems`; what was written stays (keyed facts)."""
    from ..deps import stamp_cached
    from ..evals.library import Library
    from .keys import lineage_key
    say = log or (lambda m: None)
    home = Path(home)
    root = ADD.archive_root(home)
    stamp = stamp if stamp is not None else stamp_cached()
    stage_root = Path(plan["stage"])
    files_memo = {}
    out = []
    lib = None
    done = imported_refs(root)
    for it in plan["items"]:
        if it["state"] != "import":
            continue
        res = {"ref": it["ref"], "kind": it["kind"], "hash": it["new_hash"], "format": it["format"], "occ_id": None, "shape": None,
               "measured": None, "problems": []}
        out.append(res)
        if it["ref"] in done:
            res["state"] = "imported before"
            continue
        try:
            res["shape"] = _ensure_shape(home, root, it)
            blobs = _blobs(home, root, it, stamp, files_memo)
            ev = build_event(it, blobs, stamp, plan["ruleset"], plan["furniture_set"], stage_root, home)
            got = _add(home, root, it["_rec"], ev, it["archive_shape_id"], it["sym"])
            res.update(occ_id=got["occ_id"], drawing_written=got["drawing_written"], occurrence_added=got["occurrence_added"])
        except Exception as e:   # noqa: BLE001
            res["problems"].append(f"{type(e).__name__}: {e}"[:400])
            res["state"] = "failed"
            continue
        if it["kind"] == "cured" and it["_prov"].get("source_hash"):
            st = Store(root)
            with st.lock:
                res["lineage_appended"] = bool(st.table("tables/lineage.jsonl", lineage_key).append([_cured_line(it, got["occ_id"])]))
        if measure and it["format"] == 1:
            try:
                if lib is None:
                    lib = Library(home, disk_cache=False)
                key = (it["new_hash"], it["archive_shape_id"], it["sym"])
                have = lib.a.pl_of_drawn(*key)
                if have is None:
                    w = lib.measure_missing([key], source={"kind": "occurrence", "occ_id": got["occ_id"], "occ_kind": "added"}, into="archive",
                                            stamp=stamp, run_time=ev["time"])
                    lib = None       # the archive changed: read it again
                    res["measured"] = {"new": True, "written": {k: v for k, v in w.items() if v}}
                else:
                    res["measured"] = {"new": False, "pl_id": have}
            except Exception as e:   # noqa: BLE001
                res["problems"].append(f"measures: {type(e).__name__}: {e}"[:400])
                lib = None
        elif it["format"] == 2:
            res["measured"] = {"new": False, "why": "format 2: the archive's measure code reads format 1 only (P5)"}
        res.setdefault("state", "imported" if not res["problems"] else "imported with problems")
        say(f"{it['ref']}: {res['state']}")
    cnt = Counter(r["state"] for r in out)
    return {"format": "stc-refill-import-run@1", "counts": dict(sorted(cnt.items())), "items": out}
