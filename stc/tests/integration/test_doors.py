"""Tests 6 (geometric part), 7 and 8 of archive_design.md section 5 over the import of part 1b (fixture `runs`).

- Test 7 doors: every completed drawing keeps its designed doors unchanged and adds only doors marked inferred (and the
  app entrance); completing again gives the same hash; the door split per placement equals the probe of section 5 under
  the probe's key (in test_import.py, through run.EXPECTED) and, under shape_id, differs from it by exactly the 5
  AR18 placements; the 6 A40-3S gate exceptions point to the release's doorless placement; C183's edit is completed.
- Test 6 parity, geometric part: `check.analyse` (E12, vendored) runs in a subprocess with a 30 s limit per placement
  on the drawn drawing as placed; on every placement where it runs fully, area, corners and facade grids per room, the
  entrance room, `entered_from` and the door point per room read from the measured (completed) drawing equal E12's.
- Test 8 no hang: the hole and pinch-point schematics of the paper's `rule_figures.py` (f_hole; their rows are copied
  here, `ROWS_A`, `ROWS_B`), in all four orientations, are measured and completed within the time limit.
- The measures: one geom record per placement, one shape record per shape, every path paths.json marks provided is
  present, the version ids recompute from version.json.
"""
from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import threading
import time
from collections import Counter, defaultdict
from pathlib import Path

import pytest

from stc import config
from stc.archive import doors as D
from stc.archive.importer.drawings import drawn_form
from stc.evals.measures import geom as GM
from stc.evals.measures import shape as SM
from stc.evals.measures import versioning as V

WORK = config.scratch_dir() / "test_import"
TIME_LIMIT_S = 30


# ---- loading the imported archive ----------------------------------------------------------------------------------

def _jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    return [json.loads(l) for l in p.read_bytes().splitlines() if l.strip()]


@pytest.fixture(scope="module")
def arch(runs):
    root = runs["home"] / "archive"
    drawings = {}
    for f in (root / "drawings").glob("*/*.json"):
        d = json.loads(f.read_bytes())
        drawings[d["hash"]] = d
    shapes = {}
    for f in (root / "shapes").glob("*/*.json"):
        d = json.loads(f.read_bytes())
        shapes[d["shape_id"]] = d
    occs = []
    for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")):
        occs += _jsonl(f)
    gv, sv = GM.version(), SM.version()
    geom = {}
    for f in sorted((root / "measures" / gv).glob("*.jsonl")):
        for r in _jsonl(f):
            geom[r["pl_id"]] = r
    shape_m = {}
    for f in sorted((root / "measures" / sv).glob("*.jsonl")):
        for r in _jsonl(f):
            shape_m[r["shape_id"]] = r
    return {"root": root, "drawings": drawings, "shapes": shapes, "occs": occs,
            "placements": _jsonl(root / "tables" / "placements.jsonl"), "picks": _jsonl(root / "tables" / "picks.jsonl"),
            "lineage": _jsonl(root / "tables" / "lineage.jsonl"), "events": _jsonl(root / "tables" / "event_placements.jsonl"),
            "geom": geom, "shape_m": shape_m, "gv": gv, "sv": sv, "report": runs["report1"]}


def _char_map(a: dict, b: dict) -> dict:
    """Room char of layout a -> room char of layout b, by cell (both in the same frame, same cell map)."""
    m = {}
    for ra, rb in zip(a["grid"], b["grid"]):
        for ca, cb in zip(ra, rb):
            if ca != "#":
                if m.setdefault(ca, cb) != cb:
                    raise AssertionError("cell maps differ")
    return m


# ---- test 7 ------------------------------------------------------------------------------------------------------

@pytest.mark.slow
def test_7_designed_doors_kept_only_inferred_added(arch):
    dr = arch["drawings"]
    n = 0
    bad = []
    for p in arch["placements"]:
        if not p["completed"]:
            assert p["hash"] == p["drawn_hash"]
            continue
        n += 1
        c, d = dr[p["hash"]], dr[p["drawn_hash"]]
        assert c["completed_from"] == d["hash"] and c["layout_hash"] == d["layout_hash"]
        lc = D.placed_layout(c, p["sym"])
        ld = D.placed_layout(d, p["drawn_sym"])
        cm = _char_map(ld, lc)
        if lc["grid"] != ["".join(cm.get(ch, ch) for ch in row) for row in ld["grid"]]:
            bad.append((p["pl_id"], "grid differs"))
            continue

        def norm(e):
            return (cm.get(e["room"], e["room"]), cm.get(e["from"], e["from"]), tuple(float(x) for x in e["at"]))
        # doors_by_checker (part 1d): the drawn doors the lineage parent does not hold are the checker's; they keep
        # their position and are inferred with version e12-default-doors; every other drawn door stays designed
        dbc = p["door_completion"].get("doors_by_checker")
        checker_idx = set()
        if dbc:
            checker_idx = set(D.checker_door_indices(d, dr[dbc["parent"]]))
            if dbc["inference"] != D.CHECKER_DOORS_VERSION or dbc["quality"] != "reconstructed" or len(checker_idx) != dbc["checker_doors"]:
                bad.append((p["pl_id"], "doors_by_checker block", dbc))
        drawn_doors = Counter(norm(e) for k, e in enumerate(ld["doors"]) if k not in checker_idx)
        checker_doors = Counter(norm(e) for k, e in enumerate(ld["doors"]) if k in checker_idx)
        designed = Counter((e["room"], e["from"], tuple(float(x) for x in e["at"])) for e in lc["doors"] if e.get("origin") == "designed")
        if drawn_doors != designed:
            bad.append((p["pl_id"], "designed doors changed", drawn_doors, designed))
        by_checker = Counter((e["room"], e["from"], tuple(float(x) for x in e["at"])) for e in lc["doors"]
                             if e.get("origin") == "inferred" and e.get("inference") == D.CHECKER_DOORS_VERSION)
        if by_checker != checker_doors:
            bad.append((p["pl_id"], "checker doors not exactly the drawn doors the parent lacks", checker_doors, by_checker))
        others = [e for e in lc["doors"] if e.get("origin") != "designed"]
        for e in others:
            if e.get("origin") == "inferred":
                if e.get("inference") == D.CHECKER_DOORS_VERSION:
                    continue
                if not str(e.get("inference", "")).startswith(("e12-infer@", "e12-infer-cells@", "e12-infer+entry-a@", "e12-infer-cells+entry-a@")):
                    bad.append((p["pl_id"], "inferred door without inference version", e))
            elif e.get("origin") == "app":
                if not D.is_entrance(e):
                    bad.append((p["pl_id"], "app door that is not an entrance entry", e))
            else:
                bad.append((p["pl_id"], "door of unknown origin", e))
        if c["completion"]["inference"] != p["door_completion"]["inference"]:
            bad.append((p["pl_id"], "inference version differs between drawing and placement"))
    assert n == arch["report"]["doors"]["placements_completed"]
    assert bad == [], bad[:5]


@pytest.mark.slow
def test_7_completing_twice_gives_the_same_hash(arch):
    dr, sh = arch["drawings"], arch["shapes"]
    bad = []
    for p in arch["placements"]:
        dbc = p["door_completion"].get("doors_by_checker")
        # in the letters as checked and the regime of the placement's completion (H008, decisions AR21 and AR23)
        mp = (p["door_completion"].get("letters") or {}).get("map")
        c = D.complete(dr[p["drawn_hash"]], sh[p["shape_id"]], p["drawn_sym"], checker_parent=dr[dbc["parent"]] if dbc else None,
                       letters=mp, regime=p["door_completion"].get("regime") or "r11")
        if (c["measured_hash"], c["measured_sym"]) != (p["hash"], p["sym"]):
            bad.append((p["pl_id"], "complete() again", c["measured_hash"], p["hash"]))
        if c["needs_completion"]:
            stored = dr[p["hash"]]
            if {k: v for k, v in c["doc"].items()} != {k: v for k, v in stored.items() if k != "completed_for"}:
                bad.append((p["pl_id"], "completed record differs"))
    completed = [d for d in dr.values() if d.get("hash_version") == D.HASH_VERSION]
    for d in completed:
        if D.recompute_completed_hash(d) != d["hash"]:
            bad.append((d["hash"], "dz1c does not recompute from the stored record"))
    assert len(completed) == arch["report"]["doors"]["completed_drawings"]
    assert bad == [], bad[:5]


@pytest.mark.slow
def test_7_drawn_hashes_recompute_with_the_extended_canonical_form(arch):
    """relabel_ext / canonical_ext equal archive_lib's on every drawing without door origins (the drawn hash is kept)."""
    bad = []
    for h, d in arch["drawings"].items():
        if d.get("hash_version") == D.HASH_VERSION or d["malformed"]:
            continue
        c = D.canonical_ext(drawn_form(d["layout"]), d["outline_key"], bool(d["doors_known"]))
        if c["hash_dz1"] != h or c["layout"] != d["layout"]:
            bad.append(h)
    assert bad == []


@pytest.mark.slow
def test_7_lineage_doors_completed(arch):
    comp = {d["hash"]: d for d in arch["drawings"].values() if d.get("hash_version") == D.HASH_VERSION}
    lines = [l for l in arch["lineage"] if l["relation"] == "doors_completed" and l["child"]["hash"] in comp]
    assert len(lines) == len(comp)
    assert all(l["level"] == "drawing" and l["parent"]["hash"] == comp[l["child"]["hash"]]["completed_from"] for l in lines)
    # drawings whose doors are all designed need no completion: no placement of theirs is completed, except the
    # placements of the doors_by_checker drawings (part 1d), whose checker doors are marked inferred, and (H008,
    # decisions AR21 and AR23) a placement whose entrance vote ties or whose entrance rule (a) redirects the entrance:
    # the room the entrance opens into is resolved at completion, in the letters as checked, and stored
    assert all(not p["completed"] for p in arch["placements"]
               if p["door_completion"]["category"] in ("all_designed", "designed_unreachable") and not p["door_completion"].get("doors_by_checker")
               and not p["door_completion"].get("entrance_tie") and p["door_completion"].get("regime") != "entry-a")


# the four older drawn drawings that hold the doors E12's checker placed (legacy doors_by_checker; part 1a lineage):
# drawn hash -> (doors the checker placed, doors the designer drew), from their lineage parents
DOORS_BY_CHECKER = {
    "20a2aecc5ea828ba0eecbe5077cbb2a23bd01ed3ce34c85f096bd30e8bb6bc47": (4, 0),
    "40d2c1d9eb4c6abaeeaab20df1a6491f7165d1fd85c41cba361a4a3f52e77396": (2, 0),
    "6d58008695f7a8987221cc0781d99853c8b3d3ccf7329911baff5fa932e2cdf2": (2, 1),
    "873b3bb982f43c333cf79b3da20614546b41e729826fb69671a104d64658ad63": (1, 2),
}


@pytest.mark.slow
def test_7_doors_by_checker_completed_with_reconstructed_origins(arch):
    """Part 1d (H005): every placement of the 4 doors_by_checker drawings points to a completion whose doors held by
    the lineage parent stay designed and whose checker doors are inferred (e12-default-doors, quality reconstructed),
    with completed_from, a doors_completed lineage line, and the part 1a lineage line kept."""
    legacy = {l["child"]["hash"]: l["parent"]["hash"] for l in arch["lineage"] if l.get("legacy_relation") == "doors_by_checker"}
    assert sorted(legacy) == sorted(DOORS_BY_CHECKER)
    pls = [p for p in arch["placements"] if p["drawn_hash"] in DOORS_BY_CHECKER]
    assert len(pls) == 6 and all(p["completed"] and p["door_completion"].get("doors_by_checker") for p in pls)
    assert not [p for p in arch["placements"] if p["door_completion"].get("doors_by_checker") and p["drawn_hash"] not in DOORS_BY_CHECKER]
    comp_lines = {l["child"]["hash"]: l for l in arch["lineage"] if l["relation"] == "doors_completed" and "legacy_relation" not in l}
    for p in pls:
        dbc = p["door_completion"]["doors_by_checker"]
        assert dbc["parent"] == legacy[p["drawn_hash"]]
        assert (dbc["checker_doors"], dbc["designed_doors"]) == DOORS_BY_CHECKER[p["drawn_hash"]]
        c = arch["drawings"][p["hash"]]
        assert c["completed_from"] == p["drawn_hash"] and c["completion"]["quality"] == {"door_origins": "reconstructed"}
        assert c["completion"]["doors_by_checker"] == dbc
        n_checker, n_designed = DOORS_BY_CHECKER[p["drawn_hash"]]
        origins = Counter((e.get("origin"), e.get("inference")) for e in c["layout"]["doors"])
        assert origins[("inferred", D.CHECKER_DOORS_VERSION)] == n_checker and origins[("designed", None)] == n_designed
        line = comp_lines[p["hash"]]
        assert line["parent"]["hash"] == p["drawn_hash"] and line["quality"] == {"door_origins": "reconstructed"}


@pytest.mark.slow
def test_7_split_under_shape_id_differs_by_the_ar18_placements(arch):
    rep = arch["report"]["doors"]
    a, b = rep["door_split_probe_key"], rep["door_split_shape_key"]
    extra = arch["report"]["occurred_placements"]["ar18"]["extra_placement_keys"]
    assert b["placements"] - a["placements"] == len(extra) == 5
    # the extra placements: each AR18 dual context's drawn placement in its second shape; their categories make the difference
    occs = [o for o in arch["occs"] if o["kind"] != "human_edit"]
    first_shape = {}
    for o in occs:
        first_shape.setdefault((o["hash"], o["ctx_hash"], o["sym"]), o["shape_id"])
    by_drawn = {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]): p for p in arch["placements"]}
    diff = Counter()
    sub = Counter()
    n_int = n_inf = 0
    for k in extra:
        shapes_of = sorted({o["shape_id"] for o in occs if (o["hash"], o["ctx_hash"], o["sym"]) == (k["hash"], k["ctx_hash"], k["sym"])})
        assert len(shapes_of) == 2
        second = [s for s in shapes_of if s != first_shape[(k["hash"], k["ctx_hash"], k["sym"])]][0]
        p = by_drawn[(k["hash"], second, k["sym"])]
        # the door split is the probe's classification: E12 on the stored drawing, canonical letters, R11 era (the
        # placements' own completions run in the letters as checked and the source's regime, H008)
        dr, sh = arch["drawings"], arch["shapes"]
        dc = D.complete(dr[p["drawn_hash"]], sh[p["shape_id"]], p["drawn_sym"])
        diff[dc["category"]] += 1
        if dc["subcategory"]:
            sub[dc["subcategory"]] += 1
        if dc["category"] in ("all_designed", "needs_inferred", "designed_unreachable"):
            n_int += dc["n_interior_rooms"]
            n_inf += len(dc["inferred_rooms"])
        # the two shapes of a dual context give the same door classification
        p1 = by_drawn[(k["hash"], first_shape[(k["hash"], k["ctx_hash"], k["sym"])], k["sym"])]
        dc1 = D.complete(dr[p1["drawn_hash"]], sh[p1["shape_id"]], p1["drawn_sym"])
        keys = ("category", "subcategory", "n_interior_rooms", "inferred_rooms", "replaced_rooms", "designed_rooms_used", "unreached_rooms", "entry")
        assert {x: dc1[x] for x in keys} == {x: dc[x] for x in keys}
    cats = set(a["categories"]) | set(b["categories"])
    assert {c: b["categories"].get(c, 0) - a["categories"].get(c, 0) for c in cats} == {c: diff.get(c, 0) for c in cats}
    subs = set(a["needs_inferred_split"]) | set(b["needs_inferred_split"])
    assert {c: b["needs_inferred_split"].get(c, 0) - a["needs_inferred_split"].get(c, 0) for c in subs} == {c: sub.get(c, 0) for c in subs}
    assert b["interior_doors_sound"] - a["interior_doors_sound"] == n_int
    assert b["inferred_doors_sound"] - a["inferred_doors_sound"] == n_inf


GX6 = ("C099", "C130", "C132", "C156", "C184", "C214")


@pytest.mark.slow
def test_7_gate_exceptions_point_to_the_release_doorless_layout(arch):
    dr = arch["drawings"]
    rep = arch["report"]["doors"]
    assert rep["release_layouts_without_doors_records"] == list(GX6)
    by_pl = {p["pl_id"]: p for p in arch["placements"]}
    picks = {p["record"]: p for p in arch["picks"] if p["brief"] == "A40-3S" and p["record"] in GX6 and p["pick"].get("current")}
    assert sorted(picks) == list(GX6)
    lin = [l for l in arch["lineage"] if l["relation"] == "library_layout_without_doors"]
    assert len(lin) == 6
    for rid, pk in picks.items():
        p = by_pl[pk["pl_id"]]
        drawn = dr[p["drawn_hash"]]
        assert drawn["doors_known"] is False and p["completed"] is True, rid
        logged = dr[pk["placement_logged"]["drawn"]["hash"]]
        assert logged["layout_hash"] == drawn["layout_hash"] and logged["doors_known"] and logged["layout"]["doors"], rid
        assert any(l["child"] == pk["placement_drawn"] and l["parent"] == pk["placement_logged"]["drawn"] for l in lin), rid
        # the release library entries name the doorless placement
        assert any(s.get("kind") == "library" and s.get("record") == rid and s.get("logged_placement") for s in p["sources"]), rid
    derived = [d for d in dr.values() if d.get("derived")]
    assert sorted(h for h in rep["derived_drawings"]) == sorted(d["hash"] for d in derived)
    assert len(derived) == 2


@pytest.mark.slow
def test_7_c183_edit_is_completed_and_keeps_its_lineage(arch):
    edits = [o for o in arch["occs"] if o["kind"] == "human_edit" and o["record"]["id"] == "C183"]
    assert len(edits) == 1
    o = edits[0]
    assert o["hash"].startswith("ca2568476925") and arch["drawings"][o["hash"]]["doors_known"] is False
    p = [p for p in arch["placements"] if (p["drawn_hash"], p["shape_id"], p["drawn_sym"]) == (o["hash"], o["shape_id"], o["sym"])]
    assert len(p) == 1 and p[0]["completed"]
    assert any(l["relation"] == "edited_from" and l["level"] == "placement" and l["child"]["hash"] == o["hash"] for l in arch["lineage"])


@pytest.mark.slow
def test_picks_and_event_links_point_to_placements(arch):
    pls = {p["pl_id"] for p in arch["placements"]}
    assert len(arch["picks"]) == 30 and all(p["pl_id"] in pls for p in arch["picks"])
    ev = arch["events"]
    assert len(ev) == 229
    unresolved = [(e["event_type"], e["record"], e["hash"][:12]) for e in ev if not e["resolved"]]
    assert unresolved == [("acceptance", "C065", "7b61bcfcf647")], unresolved
    assert all(e["pl_id"] in pls for e in ev if e["resolved"])


# ---- measures ----------------------------------------------------------------------------------------------------

@pytest.mark.slow
def test_measures_one_record_per_placement_and_shape(arch):
    assert sorted(arch["geom"]) == sorted(p["pl_id"] for p in arch["placements"])
    for p in arch["placements"]:
        g = arch["geom"][p["pl_id"]]
        assert (g["hash"], g["drawn_hash"], g["shape_id"], g["sym"]) == (p["hash"], p["drawn_hash"], p["shape_id"], p["sym"])
        assert g["pl_id"] == GM.pl_id(p["hash"], p["shape_id"], p["sym"])
    assert sorted(arch["shape_m"]) == sorted(arch["shapes"])
    for fam, ver in (("geom", arch["gv"]), ("shape", arch["sv"])):
        vj = json.loads((arch["root"] / "measures" / ver / "version.json").read_bytes())
        assert vj["version"] == ver == V.version_id(vj["pins"])


@pytest.mark.slow
def test_measures_cover_every_provided_path(arch):
    paths = json.loads((Path(GM.__file__).parent / "paths.json").read_text(encoding="utf-8"))["paths"]
    have = defaultdict(set)
    for g in arch["geom"].values():
        have["parse"] |= set(g["parse"])
        for r in g["rooms"]:
            have["room"] |= set(r)
        for d in g["doors"]:
            have["door"] |= set(d)
        for x in g["pairs"]:
            have["pair"] |= set(x)
        have["apartment"] |= set(g["apartment"])
    for s in arch["shape_m"].values():
        have["shape"] |= set(s["shape"])
    missing = []
    for p in paths:
        if not p["status"].startswith("provided") or p.get("args"):
            continue
        if p["family"] not in ("geom", "shape"):
            continue        # furn and qual (part 1d): tests/integration/test_measures_fq_import.py
        scope, field = p["path"].split(".", 1)
        field = field.split("[")[0]
        if field not in have[scope]:
            missing.append(p["path"])
    assert missing == []


@pytest.mark.slow
def test_measures_counts(arch):
    g = list(arch["geom"].values())
    assert sum(1 for r in g if not r["parse"]["ok"]) == 7
    assert sum(1 for r in g if r["parse"]["ok"] and not r["apartment"]["structure_ok"]) == 22


# ---- test 6 ------------------------------------------------------------------------------------------------------

WORKER = r'''
import json, sys
sys.dont_write_bytecode = True
from stc.archive import doors as D
T = D.Toolkit.get()

def trace_closes(cells, limit=100000):
    # optimizer_tasks_work/docs/scripts/rule_figures.py trace_closes: E10 filters.outline_of_cells with a step limit
    cset = set(map(tuple, cells))
    nxt = {}
    for (i, j) in sorted(cset):
        if (i, j - 1) not in cset:
            nxt[(i, j)] = (i + 1, j)
        if (i + 1, j) not in cset:
            nxt[(i + 1, j)] = (i + 1, j + 1)
        if (i, j + 1) not in cset:
            nxt[(i + 1, j + 1)] = (i, j + 1)
        if (i - 1, j) not in cset:
            nxt[(i, j + 1)] = (i, j)
    start = min(nxt)
    cur, n = nxt[start], 0
    while cur != start:
        cur, n = nxt[cur], n + 1
        if n > limit:
            return False
    return True

print(json.dumps({"ready": True}), flush=True)
for line in sys.stdin:
    job = json.loads(line)
    try:
        T.rules.ENTRY_INTO_OPEN_KITCHEN = job.get("regime") == "entry-a"     # the regime of the completion (H008)
        sh, lay2, ent = T.DW.apply(job["ctx"], job["lay"])
        owner, errs = T.C.parse(sh, lay2)
        loops = []
        if not errs:
            by = {}
            for c, o in owner.items():
                by.setdefault(o, []).append(c)
            loops = sorted(ch for ch, cells in by.items() if T.C._connected(cells) and not trace_closes(cells))
        if loops:
            out = {"id": job["id"], "stage": "trace_loops", "rooms": loops}
        else:
            res = T.C.analyse(sh, lay2)
            if isinstance(res.get("rooms"), dict):
                out = {"id": job["id"], "stage": "full", "entry": res["entry"],
                       "rooms": {c: {"area_m2": r["area_m2"], "corners": r["corners"], "facade_grids": r["facade_grids"],
                                     "entered_from": r["entered_from"], "door": r["door"]} for c, r in res["rooms"].items()}}
            elif res.get("parse_errors"):
                out = {"id": job["id"], "stage": "parse"}
            else:
                out = {"id": job["id"], "stage": "structure",
                       "rooms": {r["char"]: {"area_m2": r["area_m2"], "corners": r.get("corners")} for r in res["rooms"]}}
    except Exception as e:
        out = {"id": job["id"], "stage": "error", "error": repr(e)[:300]}
    print(json.dumps(out), flush=True)
'''


class Worker:
    def __init__(self):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
        self.p = subprocess.Popen([sys.executable, "-B", "-c", WORKER], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True, encoding="utf-8", cwd=str(WORK), env=env)
        self.q: queue.Queue = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()
        first = self.q.get(timeout=120)
        assert json.loads(first).get("ready")

    def _read(self):
        for line in self.p.stdout:
            self.q.put(line)

    def ask(self, job: dict, timeout: float):
        self.p.stdin.write(json.dumps(job) + "\n")
        self.p.stdin.flush()
        return json.loads(self.q.get(timeout=timeout))

    def kill(self):
        try:
            self.p.kill()
        except OSError:
            pass


@pytest.fixture(scope="module")
def parity(arch):
    dr, sh = arch["drawings"], arch["shapes"]
    out = {}
    w = Worker()
    try:
        for p in arch["placements"]:
            d = dr[p["drawn_hash"]]
            # E12 runs as the completion did (H008, decisions AR21 and AR23): in the letters as checked and the regime
            mp = ((p["door_completion"].get("letters") or {}).get("map")) or {}
            lay = D.placed_layout(d, p["drawn_sym"])
            job = {"id": p["pl_id"], "ctx": D.shape_ctx(sh[p["shape_id"]]), "lay": D._relabel(lay, mp) if mp else lay,
                   "regime": p["door_completion"].get("regime") or "r11"}
            t0 = time.time()
            try:
                r = w.ask(job, TIME_LIMIT_S)
            except queue.Empty:
                w.kill()
                r = {"id": p["pl_id"], "stage": "timeout"}
                w = Worker()
            r["seconds"] = round(time.time() - t0, 3)
            out[p["pl_id"]] = r
    finally:
        w.kill()
    return out


@pytest.mark.slow
def test_6_parity_geometry_with_check_analyse(arch, parity):
    dr, sh = arch["drawings"], arch["shapes"]
    stages = Counter(r["stage"] for r in parity.values())
    compared = 0
    mism = []
    for p in arch["placements"]:
        r = parity[p["pl_id"]]
        if r["stage"] != "full":
            continue
        compared += 1
        g = arch["geom"][p["pl_id"]]
        ld = D.placed_layout(dr[p["drawn_hash"]], p["drawn_sym"])
        lm = D.placed_layout(dr[p["hash"]], p["sym"])
        cm0 = _char_map(ld, lm)
        inv = {v: k for k, v in (((p["door_completion"].get("letters") or {}).get("map")) or {}).items()}
        cm = {c: cm0.get(inv.get(c, c), inv.get(c, c)) for c in set(inv) | set(cm0)}
        rooms = {x["char"]: x for x in g["rooms"]}
        # E12's entry is the room the entrance counts as entering (under entrance rule (a), the room behind the zone)
        g_entry = g["apartment"].get("entrance_via") or g["apartment"].get("entrance_room")
        if cm.get(r["entry"], r["entry"]) != g_entry:
            mism.append((p["pl_id"], "entrance room", r["entry"], g_entry))
        for c, e in r["rooms"].items():
            m = rooms[cm[c]]
            for k_e, k_m in (("area_m2", "area_m2"), ("corners", "corners"), ("facade_grids", "facade_grids")):
                if e[k_e] != m[k_m]:
                    mism.append((p["pl_id"], c, k_e, e[k_e], m[k_m]))
            ef = e["entered_from"]
            if (cm.get(ef, ef) if ef else ef) != m["entered_from"]:
                mism.append((p["pl_id"], c, "entered_from", ef, m["entered_from"]))
            pe, pm = e["door"], m["door_point_m"]
            if (pe is None) != (pm is None) or (pe is not None and max(abs(pe[0] - pm[0]), abs(pe[1] - pm[1])) > 1e-9):
                mism.append((p["pl_id"], c, "door point", pe, pm))
    print(f"\nTEST 6 parity: {compared} placements compared; E12 stages {dict(stages)}; mismatches {len(mism)}")
    for x in mism[:20]:
        print("  MISMATCH", x)
    (WORK / "test6_parity.json").write_text(json.dumps({"compared": compared, "stages": stages, "mismatches": mism,
                                                        "slowest": sorted(((r["seconds"], k) for k, r in parity.items()), reverse=True)[:10]},
                                                       default=str, indent=1), encoding="utf-8")
    assert stages.get("error", 0) == 0, [r for r in parity.values() if r["stage"] == "error"][:3]
    assert mism == []
    # E12 runs fully exactly where every room is simple (structure ok); it never runs fully on a placement the measures
    # call broken, and it stops (or would loop) on every broken one
    for p in arch["placements"]:
        g = arch["geom"][p["pl_id"]]
        if not g["parse"]["ok"]:
            assert parity[p["pl_id"]]["stage"] == "parse"
        elif g["apartment"]["structure_ok"]:
            assert parity[p["pl_id"]]["stage"] == "full", p["pl_id"]
        else:
            assert parity[p["pl_id"]]["stage"] in ("structure", "trace_loops", "timeout"), p["pl_id"]


# ---- test 8 ------------------------------------------------------------------------------------------------------

ROWS_A = ["ssssssssss", "ssssstttss", "ssssstttss", "ssssstttss", "kkkkstttss", "kkkkssssss", "kkkkssssss", "kkkkssssss"]
ROWS_B = ["sssssssssss"] + ["ssstttsssss"] * 4 + ["sssssskkkks"] * 4


def _make_shape(rows, facade, door_cells, apt_type, sid):
    """Port of rule_figures.make_shape, as an archive shape record (canonical frame = the drawn frame here)."""
    G = 0.625
    H, W = len(rows), len(rows[0])
    cells = {(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch != "#"}
    sides = []
    for (i, j) in sorted(cells):
        for sd, nb in (("S", (i, j - 1)), ("N", (i, j + 1)), ("W", (i - 1, j)), ("E", (i + 1, j))):
            if nb in cells:
                continue
            on_box = (sd == "S" and j == 0) or (sd == "N" and j == H - 1) or (sd == "W" and i == 0) or (sd == "E" and i == W - 1)
            door = sd == "W" and (i, j) in door_cells
            sides.append({"cell": [i, j], "side": sd, "flag": "facade" if (on_box and sd in facade and not door) else "party", "door": door})
    dc = sorted(door_cells)
    return {"shape_id": sid, "type": apt_type, "W": W, "H": H, "cells": [list(c) for c in sorted(cells)], "sides": sides,
            "app_door": {"sides": [[i, j, "W"] for i, j in dc], "a_m": [0.0, dc[0][1] * G], "b_m": [0.0, (dc[-1][1] + 1) * G]},
            "door_wall": None}


TEST8 = r'''
import json, sys, time
sys.dont_write_bytecode = True
from stc.archive import doors as D
from stc.evals.measures import geom as GM
cases = json.loads(sys.stdin.read())
out = []
for c in cases:
    t0 = time.time()
    shape, rows = c["shape"], c["rows"]
    doc = {"hash": "schematic", "W": shape["W"], "H": shape["H"], "malformed": False, "doors_known": True, "layout_hash": "x",
           "layout": {"grid": rows, "legend": {"s": "Studio", "t": "Bathroom", "k": "Open kitchen"}, "doors": []}}
    m = GM.measure(doc, shape, "id")
    s = [r for r in m["rooms"] if r["char"] == "s"][0]
    lay = D.placed_layout(doc, "id")
    tr = D.port_tree(D.shape_ctx(shape), lay)["tree"]
    out.append({"name": c["name"], "seconds": round(time.time() - t0, 3), "structure_ok": m["apartment"]["structure_ok"],
                "studio": {k: s[k] for k in ("components", "holes", "pinch_vertices", "simple", "corners")},
                "tree_stage": tr["stage"], "entry": tr["entry"]})
print(json.dumps(out))
'''


@pytest.mark.slow
def test_8_no_hang_on_the_pinch_point_schematics():
    # rebuild R5, slice 4: ROWS_A and ROWS_B are the schematics' rows; the check that the paper's rule_figures.py holds the
    # same rows went with the paper's sources
    cases = []
    for name, rows in (("a", ROWS_A), ("b", ROWS_B)):
        for orient, rr in (("id", rows), ("my", rows[::-1]), ("mx", [r[::-1] for r in rows]), ("mxy", [r[::-1] for r in rows[::-1]])):
            cases.append({"name": f"{name}-{orient}", "rows": rr, "shape": _make_shape(rr, {"S", "N"}, {(0, 5), (0, 6)}, "1r", f"schematic_{name}_{orient}")})
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    p = subprocess.run([sys.executable, "-B", "-c", TEST8], input=json.dumps(cases), capture_output=True, text=True, encoding="utf-8",
                       timeout=TIME_LIMIT_S, env=env, cwd=str(WORK if WORK.exists() else config.scratch_dir()))
    assert p.returncode == 0, p.stderr[-2000:]
    res = {r["name"]: r for r in json.loads(p.stdout)}
    print("\nTEST 8:", json.dumps(res))
    assert len(res) == 8
    for name, r in res.items():
        assert r["seconds"] < TIME_LIMIT_S and r["structure_ok"] is False and r["tree_stage"] == "tree", name
        if name.startswith("a"):
            assert r["studio"]["holes"] == 1 and r["studio"]["components"] == 1, name
        else:
            assert r["studio"]["pinch_vertices"] >= 1 and r["studio"]["holes"] == 0 and r["studio"]["components"] == 1, name
