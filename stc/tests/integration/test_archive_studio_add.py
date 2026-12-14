"""Designs of studio projects added to the archive (T018, H053; ARCHIVE.md sections 2, 3 and 5.4; decisions
AR34, AR35, AR36). Every test works on a copy of the archive under a temporary folder (`archive_copy`), never on the
clone's `archive/`, which a module fixture checks is unchanged before and after.

1. A design on a shape the copy lacks (a studio brief of J1): the shape with its measures, the blobs, the drawing, the
   occurrence and the measured placement land in the archive (not the cache); a second run writes nothing. The measure
   runs of its own addition (the lines appended to `tables/measure_runs.jsonl` after those the committed copy holds)
   carry the confirmed time. Since the refill import of 2026-11-25 (cf7d103d) the committed archive holds 384 runs of
   kind `studio_add` itself (the import measures format-1 interiors as an addition); each names, through its keys blob,
   only placements of refill occurrences (`refill_import.is_refill_occurrence`), which is what ties it to the import
   (H246, the orchestrator's decision of 2026-11-25, after H245).
2. An archive drawing given as the plan, also mirrored, is an exact duplicate: no new drawn drawing, an occurrence.
3. An archive drawing with one room's type changed (at least 0.85 of the cells agree) is `near`: left out without the
   tick, added with it and linked by a `near_duplicate_of` line.
4. An approval travels with the design (verdict at add), `approve` and `withdraw`, with `stc archive query --status
   approved` before and after.
5. A plan with a loggia: its placement is stored `not_computable`, and `reuse` finds it with fit `shape`.
6. A plan in the polygon form is refused and writes nothing.
6b. The architect's own edit (the studio's WP3) is added as drawn by a person (`designer_kind` human, `derivation` edited,
    `human_edited` true, its parent the drawing hash of the design it started from), on its own copy.
7. The copy only grew: every old table file is a byte prefix of the new one, no other file changed.
8. `stc archive commit` in the copy commits only `archive/`, its message lists the additions.
9. (slow) `stc archive import --check-only` is ok on the grown copy and would write nothing; a real import then adds
   nothing (the tree is byte-equal).
10. (removed in H267) AR36 for the two frozen briefs: see the note at the end of the file.

H267: the known examples of tests 2 to 4 were two release interiors of a frozen brief (the exact duplicate, also
mirrored, and the near duplicate's look-alike), which went with the frozen releases on 2026-11-26 (2bfacf0f, IN71). They
are now archive interiors chosen by a stable rule (`archive_copy.archive_design`: the first format-1 refill interior of
type 2r with a living room, a bedroom and a bathroom on an outline with the mirror `mx`, and the next one of that rule):
the properties hold for every drawing of the archive.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import pytest

import archive_copy as AC
from stc.archive import studio as ST
from stc.archive.store import Store

PY = sys.executable
CONFIRMED = "2026-10-18T13:00:00"


def stc(home, *args, timeout=1800):
    r = subprocess.run([PY, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", env=AC.env_for(home), timeout=timeout)
    return r


@pytest.fixture(scope="module", autouse=True)
def clone_untouched():
    before = AC.clone_state()
    yield
    AC.assert_clone_unchanged(before)


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """The module's copy of the archive (and briefs), its own git repository; never written."""
    return AC.make_copy(tmp_path_factory.mktemp("studio_add") / "home", git=True)


def near_plan(plan: dict, frm: str = "Bathroom", to: str = "WC") -> dict:
    """The plan with the type of its (first) room of type `frm` changed to `to`."""
    leg = dict(plan["legend"])
    ch = next(c for c, t in sorted(leg.items()) if t == frm)
    leg[ch] = to
    return dict(plan, legend=leg)


def swap_types(plan: dict, t1: str, t2: str) -> dict:
    """The plan with the types of its first rooms of types t1 and t2 swapped."""
    leg = dict(plan["legend"])
    a = next(c for c, t in sorted(leg.items()) if t == t1)
    b = next(c for c, t in sorted(leg.items()) if t == t2)
    leg[a], leg[b] = t2, t1
    return dict(plan, legend=leg)


@pytest.fixture(scope="module")
def grown(base, tmp_path_factory):
    """A copy grown by the additions of tests 1 to 6, with the states before and after and the results."""
    home = AC.clone_copy(base, tmp_path_factory.mktemp("grown") / "home")
    proj = tmp_path_factory.mktemp("project") / "Studio test"
    proj.mkdir()
    out = {"home": home, "base": base, "project": proj, "tables0": AC.table_files(home), "tree0": AC.tree(home)}
    b04, p04 = AC.zones_fixture("J1_F1-04")
    b07, p07 = AC.zones_fixture("J1_F1-07")
    # H267: archive interiors chosen by a stable rule (module docstring); they were two release slots of a frozen brief
    b158, p158, d158 = AC.archive_design(home, "2r", need="mx")
    _, p158m, d158m = AC.archive_design(home, "2r", need="mx", sym="mx")
    assert d158m["hash"] == d158["hash"] and p158m != p158          # the same drawing, mirrored
    b082, p082, d082 = AC.archive_design(home, "2r", skip={d158["hash"]})
    appr = {"approved": True, "by": "the architect", "at": "2026-10-18T12:40:00", "via": "button", "note": "good plan",
            "context": {"outline_key": None, "files_sha256": "x", "rule_set": "base-2026-10-13"}}
    items = {
        "new": AC.studio_item("J1/F1-04/A", b04, p04, proj, approval=appr),
        "exact": AC.studio_item("J2/C158/A", b158, p158, proj, job="J2"),
        "exact_mirrored": AC.studio_item("J2/C158/B", b158, p158m, proj, job="J2"),
        "near": AC.studio_item("J3/C082/A", b082, near_plan(p082), proj, job="J3"),
        "loggia": AC.studio_item("J1/F1-07/A", b07, p07, proj),
        "polygon": AC.studio_item("J4/F1-04/A", b04, {"form": "polygons_m", "rooms": [{"type": "Studio", "polygon": [[0, 0], [5, 0], [5, 5]]}]}, proj, job="J4"),
    }
    out.update(items=items, d158=d158, d082=d082)
    t0 = time.time()
    out["pre"] = {k: ST.precheck(home, [it])[0] for k, it in items.items()}
    out["pre_s"] = time.time() - t0
    # the near duplicate first without the tick: left out, nothing written for it
    t_before_left = AC.tree(home)
    out["left_out"] = ST.add_designs(home, [items["near"]], [], CONFIRMED)[0]
    out["left_out_unchanged"] = AC.tree(home) == t_before_left
    t0 = time.time()
    order = ["new", "exact", "exact_mirrored", "near", "loggia", "polygon"]
    res = ST.add_designs(home, [items[k] for k in order], ["J3/C082/A"], CONFIRMED)
    out["add_s"] = time.time() - t0
    out["res"] = dict(zip(order, res))
    out["tree1"] = AC.tree(home)
    out["again"] = ST.add_designs(home, [items[k] for k in order], ["J3/C082/A"], CONFIRMED)
    out["tree2"] = AC.tree(home)
    return out


def _lines(home, rel):
    return [json.loads(x) for x in (Path(home) / "archive" / rel).read_bytes().splitlines() if x.strip()]


def _occ(home, occ_id):
    for f in sorted((Path(home) / "archive" / "tables" / "occurrences").glob("*.jsonl")):
        for o in _lines(home, f"tables/occurrences/{f.name}"):
            if o["occ_id"] == occ_id:
                return o
    return None


# ----------------------------------------------------------------------------------------------------- 1 and 2 ---

def test_new_design_on_a_new_shape(grown):
    home, r = grown["home"], grown["res"]["new"]
    pre = grown["pre"]["new"]
    assert pre["status"] == "new" and pre["shape_new"] is True and not pre["near"], pre
    assert r["status"] == "new" and not r["problems"], r
    root = home / "archive"
    sid = r["shape_id"]
    assert (root / Store.shape_rel(sid)).is_file()
    shape = json.loads((root / Store.shape_rel(sid)).read_bytes())
    assert shape["origins"][0]["root"] == ST.SHAPE_ROOT and shape["origins"][0]["id"] == "S1-F1-04"
    assert any(sid in (p.read_text(encoding="utf-8")) for p in (root / "measures").glob("shape@*/*.jsonl")), "no shape measures"
    assert (root / Store.drawing_rel(r["hash"])).is_file()
    o = _occ(home, r["occ_id"])
    assert o and o["archive"] == "stc_add" and o["kind"] == "added" and ST.is_studio_occurrence(o)
    assert o["inputs"]["studio"]["design"] == "J1/F1-04/A" and o["inputs"]["prompt_template"].endswith("(studio-next-job@1)")
    assert o["inputs"]["brief_id"] == f"studio-next:p-{grown['project'].name}"
    for kind in ("prompt_as_sent", "studio_design_files", "studio_brief", "studio_design_report", "studio_review", "studio_check",
                 "studio_measures", "dependency_stamp"):
        assert (root / Store.blob_rel(r["written"]["blobs"][kind])).is_file(), kind
    pl = [p for p in _lines(home, "tables/placements.jsonl") if p["pl_id"] == r["pl_id"]]
    assert pl and pl[0]["sources"] == [{"kind": "occurrence", "occ_id": r["occ_id"], "occ_kind": "added"}]
    assert pl[0]["door_completion"]["category"] == "designed_only"
    for fam in ("geom", "furn", "qual"):
        assert any(r["pl_id"] in p.read_text(encoding="utf-8") for p in (root / "measures").glob(f"{fam}@*/*.jsonl")), fam
    allruns = _lines(home, "tables/measure_runs.jsonl")
    before = grown["tables0"].get("tables/measure_runs.jsonl", b"")
    assert (root / "tables" / "measure_runs.jsonl").read_bytes().startswith(before)
    n0 = len([x for x in before.splitlines() if x.strip()])
    runs = [x for x in allruns[n0:] if x["kind"] == "studio_add"]
    assert runs and all(x["time"] == CONFIRMED for x in runs)
    # the committed archive's own runs (507 at e1a7b0de: 384 of cf7d103d, + 123 of 2026-11-26, 3 per format-1 drawing of round B and of H256's cures), every one of the refill import (its keys name placements of refill
    # occurrences); the archive's sizes: archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    from stc.archive.refill_import import is_refill_occurrence
    from stc.evals.status import Archive
    committed = allruns[:n0]
    assert n0 == AC.ARCHIVE_SIZES["studio_add runs"] and all(x["kind"] == "studio_add" for x in committed)
    a = Archive(grown["base"], cache=False)
    refill_pl = {k[:16] for k, p_ in a.placements.items()
                 if any(s_.get("kind") == "occurrence" and is_refill_occurrence(a.occurrences.get(s_.get("occ_id")) or {}) for s_ in p_.get("sources") or [])}
    for x in committed:
        keys = json.loads((grown["base"] / "archive" / Store.blob_rel(x["keys_blob"])).read_bytes().decode("utf-8"))
        assert keys and set(keys) <= refill_pl, x
    cache = home / "cache"
    assert not (cache / Store.shape_rel(sid)).exists() and not (cache / "tables" / "placements.jsonl").exists()


def test_second_run_writes_nothing(grown):
    assert grown["tree2"] == grown["tree1"], "the second add_designs changed the archive"
    assert [a["occ_id"] for a in grown["again"]] == [grown["res"][k]["occ_id"] for k in grown["res"]]


def test_archive_drawing_is_an_exact_duplicate_also_mirrored(grown):
    for k in ("exact", "exact_mirrored"):
        pre, r = grown["pre"][k], grown["res"][k]
        assert pre["status"] == "exact", pre
        assert r["status"] == "exact" and r["hash"] == grown["d158"]["hash"] and not r["problems"], r
        assert r["written"]["drawing"] is False and r["written"]["occurrence"] is True
    assert grown["pre"]["exact"]["sym"] != grown["pre"]["exact_mirrored"]["sym"]
    # no new drawn drawing: every new drawing file of the copy is one added design or a completion
    new = {k for k in grown["tree1"] if k.startswith("drawings/")} - {k for k in grown["tree0"] if k.startswith("drawings/")}
    added = {Store.drawing_rel(grown["res"][k]["hash"]) for k in ("new", "near", "loggia")}
    for rel in new - added:
        doc = json.loads((grown["home"] / "archive" / rel).read_bytes())
        assert doc.get("completed_from"), f"a new drawn drawing {rel} for an exact duplicate"


# ------------------------------------------------------------------------------------------------------------ 3 ---

def test_near_duplicate_left_out_unticked_and_linked_when_ticked(grown):
    pre = grown["pre"]["near"]
    assert pre["status"] == "near", pre
    best = pre["near"][0]
    assert 0.85 <= best["agreement"] < 1.0 and all(n["agreement"] <= best["agreement"] for n in pre["near"])
    # the archive drawing the plan was made from is a look-alike with the best agreement (H267: it was the release drawing
    # C082 i0, whose twin logged without doors was shown first by the tie rule)
    assert any(n["hash"] == grown["d082"]["hash"] and n["agreement"] == best["agreement"] for n in pre["near"]), pre["near"]
    lo = grown["left_out"]
    assert lo["status"] == "left_out" and lo["near"]["hash"] == best["hash"] and grown["left_out_unchanged"]
    r = grown["res"]["near"]
    assert r["status"] == "near" and r["lineage"]["parent"] == best["hash"], r
    ln = [l for l in _lines(grown["home"], "tables/lineage.jsonl") if l.get("relation") == "near_duplicate_of"]
    assert len(ln) == 1 and ln[0]["child"] == {"hash": r["hash"]} and ln[0]["parent"] == {"hash": best["hash"]}
    assert ln[0]["threshold"] == 0.85 and ln[0]["who"] == "the architect" and ln[0]["when"] == CONFIRMED and ln[0]["claims"] == [r["occ_id"]]


# ------------------------------------------------------------------------------------------------------------ 4 ---

def test_approval_travels_then_withdraw_and_approve(grown):
    home, r = grown["home"], grown["res"]["new"]
    assert r["verdict_id"] and r["verdict_id"].startswith("AV-")
    v = [x for x in _lines(home, "tables/verdicts.jsonl") if x["verdict_id"] == r["verdict_id"]][0]
    assert v["kind"] == "approved" and v["target"] == {"level": "drawing", "hash": r["hash"], "occ_id": r["occ_id"]}
    assert v["who"] == "the architect" and v["sources"][0]["root"] == "studio-next" and v["sources"][0]["design"] == "J1/F1-04/A"
    name = grown["project"].name
    q = lambda: stc(home, "archive", "query", "--prov", f"project={name}", "--status", "approved", "--count", "--no-index")
    got = q()
    assert got.returncode == 0, got.stderr
    assert int(got.stdout.strip()) == 1, got.stdout          # the new design's placement
    w = ST.withdraw(home, r["verdict_id"], "2026-10-18T14:00:00", "the architect")
    assert w == r["verdict_id"] + ".W1" and ST.withdraw(home, r["verdict_id"], "2026-10-18T14:00:00", "the architect") == w
    assert int(q().stdout.strip()) == 0
    assert r["hash"] not in ST.approvals(home)
    # approving the exact duplicate's drawing (an archive drawing; H267: it was a release drawing of a frozen brief) at once: its
    # placements are approved
    proj = {"name": name, "path_sha256": ST.P.path_sha256(grown["project"])}
    vid = ST.approve(home, grown["d158"]["hash"], {"by": "the architect", "at": "2026-10-18T14:05:00", "note": None},
                     [{"root": "studio-next", "project": proj, "design": "J2/C158/A", "via": "button", "context": {}}])
    assert ST.approvals(home)[grown["d158"]["hash"]]["verdict_id"] == vid
    assert vid == ST.approve(home, grown["d158"]["hash"], {"by": "the architect", "at": "2026-10-18T14:05:00"},
                             [{"root": "studio-next", "project": proj, "design": "J2/C158/A", "via": "button", "context": {}}])
    got = stc(home, "archive", "query", "--prov", f"project={name}", "--status", "approved", "--count", "--no-index")
    assert int(got.stdout.strip()) >= 1, got.stdout + got.stderr
    with pytest.raises(ST.StudioError):
        ST.approve(home, "0" * 64, {"by": "the architect", "at": "2026-10-18T14:06:00"}, [{"project": proj, "design": "x"}])


# ------------------------------------------------------------------------------------------------------- 5 and 6 ---

def test_loggia_plan_not_computable_and_found_by_reuse(grown):
    from stc.evals.status import Archive
    from stc.floorplan import reuse as RU
    home, r = grown["home"], grown["res"]["loggia"]
    assert r["status"] == "new" and r["pl_id"] and not r["problems"], r
    a = Archive(home, cache=False)
    g = a.measures("geom")[r["pl_id"]]
    assert g["parse"]["ok"] is False and any("Loggia" in e for e in g["parse"]["errors"])
    assert "apartment" in (g.get("not_computable") or {})
    o = _occ(home, r["occ_id"])
    assert o["inputs"]["studio"]["zones"] == ["Loggia"]
    b07, _ = AC.zones_fixture("J1_F1-07")
    # H292: the search is asked for this drawing alone (the filter by design of H246). The open search keeps the best 3
    # of the designs on the outline, and this plan (not computable, no stored furniture score) ranks behind every scored
    # one: it was among the 3 while the archive held 2 other designs on the F1-07 outline, and fell out when the import
    # faf1d725 added two more (7b520d2b, e432df9e; C46). What the test proves, that reuse places it with fit shape, holds
    # whatever else the archive holds.
    res = RU.search(b07, home=home, conditions={"sources": ["archive"]}, pictures=False, only=[r["hash"]])
    hit = [c for c in res["candidates"] if c["source"]["drawing"] == r["hash"]]
    assert hit and hit[0]["source"]["fit"] == "shape", res["text"]


def test_polygon_plan_refused(grown):
    assert grown["pre"]["polygon"]["status"] == "refused" and "polygon" in grown["pre"]["polygon"]["why"]
    r = grown["res"]["polygon"]
    assert r["status"] == "refused" and r["occ_id"] is None and r["problems"]


def test_an_edit_by_martin_is_added_as_drawn_by_a_person(base, tmp_path):
    """The architect's own interior edit (STEP2.md section 2, WP3, H064), added on its own copy: `who` a person
    (`designer_kind` human, no model, the studio-next editor), `lineage.derivation` edited, `parent_hash` the drawing
    hash of the design it started from, `human_edited` true."""
    home = AC.clone_copy(base, tmp_path / "home")
    proj = tmp_path / "Studio test"
    proj.mkdir()
    b04, p04 = AC.zones_fixture("J1_F1-04")
    parent = ST.drawing_hash(b04, p04)["hash"]
    it = AC.studio_item("J5/F1-04/A", b04, swap_types(p04, "Bedroom", "Children"), proj, job="J5")
    it["job"]["kind"] = "edit"
    it["who"] = {"designer_kind": "human", "agent": "martin", "model": None, "model_from": None, "tool": "studio-next editor",
                 "reasoning_effort": None, "orchestration": "studio-next edit J5 by the architect, no agent", "session_id": None}
    it["edited_from"] = {"design": "J1/F1-04/A", "hash": parent}
    assert parent and ST.precheck(home, [it])[0]["status"] == "new"
    (r,) = ST.add_designs(home, [it], [], CONFIRMED)
    assert r["status"] == "new" and r["occ_id"] and not r["problems"], r
    o = _occ(home, r["occ_id"])
    assert o["who"]["designer_kind"] == "human" and o["who"]["model"] is None and o["who"]["tool"] == "studio-next editor"
    assert o["lineage"] == {"derivation": "edited", "parent_hash": parent, "human_edited": True}
    assert o["inputs"]["studio"]["edited_from"] == "J1/F1-04/A" and o["inputs"]["studio"]["job"]["kind"] == "edit"
    assert o["inputs"]["prompt_template"].startswith("studio-next edit job")


# ------------------------------------------------------------------------------------------------------- 7 and 8 ---

def test_copy_only_grew(grown):
    bad = AC.grown_only(grown["tables0"], grown["tree0"], grown["home"])
    assert not bad, bad[:10]


def test_commit_in_the_copy(grown):
    from stc.archive import commit as C
    home = grown["home"]
    (home / "notes.txt").write_text("not archive data\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(home), "add", "notes.txt"], check=True, capture_output=True)
    dry = C.commit(home, dry_run=True)
    assert dry["committed"] is False
    # the dry run lists only added files and appended table lines (a modified path is an append-only table or measure file)
    assert all(m.split(" ", 1)[1].startswith(("archive/tables/", "archive/measures/")) and m.endswith(".jsonl") for m in dry["modified"]), dry["modified"]
    res = C.commit(home)
    assert res["committed"], res
    names = subprocess.run(["git", "-C", str(home), "show", "--name-only", "--format=", "HEAD"], capture_output=True, text=True).stdout.split()
    assert names and all(n.startswith("archive/") for n in names), names
    assert "notes.txt" not in names
    msg = res["message"]
    assert "lines to occurrences/" in msg and "drawings" in msg and "shapes" in msg and "blobs" in msg
    assert "lineage.jsonl" in msg and "verdicts.jsonl" in msg and "placements.jsonl" in msg
    st = subprocess.run(["git", "-C", str(home), "status", "--porcelain", "--", "archive"], capture_output=True, text=True).stdout
    assert st == "", st


# ------------------------------------------------------------------------------------------------------------ 9 ---

@pytest.mark.slow
def test_import_check_only_ok_on_the_grown_copy(grown, tmp_path):
    home = grown["home"]
    r = stc(home, "archive", "import", "--check-only", "--quiet", "--home", home, "--state-dir", tmp_path / "state")
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-3000:]
    s = json.loads(r.stdout)
    assert s["ok"] is True and s["store"]["files_written"] == 0 and s["store"]["lines_appended"] == 0, s["store"]
    before = AC.tree(home)
    r2 = stc(home, "archive", "import", "--quiet", "--home", home, "--state-dir", tmp_path / "state2")
    assert r2.returncode == 0, r2.stdout[-3000:] + r2.stderr[-3000:]
    assert AC.tree(home) == before, "a second import changed the grown archive"


# ----------------------------------------------------------------------------------------------------------- 10 ---

# H267: test_ar36_old_briefs_keep_their_libraries (with its helper `_counts`) is removed. It proved decision AR36 for
# the two frozen briefs: one studio addition of each kind (an exact duplicate, a near duplicate ticked, a new drawing on
# a frozen-brief outline, an approval) left `stc count` of both unchanged under their release rule sets and
# base-2026-10-13, the old briefs' libraries never offered the new drawing, and their regression fast loop passed on the
# copy. The frozen releases went on 2026-11-26 (2bfacf0f, IN71), and AR36 concerns only them: the library of every other
# brief takes the studio's additions by design (`Library.studio_only` applies only to `AR36_BRIEFS`). The import check
# on a grown copy and a second import that adds nothing stay in test 9.
