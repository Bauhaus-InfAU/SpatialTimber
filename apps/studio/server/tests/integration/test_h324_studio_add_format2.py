"""H324 (decision IN90): the studio's archive addition writes drawing format 2 as the archive import does.

On a copy of the neutral archive slice (`archive_copy.slice_copy`, tests/fixtures/neutral_archive, which a module fixture
checks is unchanged) into which the H220 stage's designed format-2 interior is imported first, as the refill import
wrote the archive's format-2 interiors (`refill_import`, without measuring: a format-2 drawing gets no placement, P5).
Rebuild R5: until then the copy was the old clone's whole `archive/` and `briefs/` (`git ls-files`), whose first
format-2 refill interior with two open pieces of wall on a shape with the mirror mx the test took; the slice holds no
format-2 drawing, so the stage's (2 open pieces of wall, outline with mx) stands in for it.

1. A new plan with open pieces of wall, a second door and a free-standing wall (the dense F1-05 plan of
   `test_studio_open_walls`, on its T2-core brief) is added through `stc.archive.studio`: format 2, hash `dz2` that
   recomputes from the stored layout (`refill_import.recompute_hash`), the stored drawing placed under the occurrence's
   symmetry is the plan (lists mirrored with the grid), the occurrence a studio occurrence, no placement measured (P5)
   but its facts measured and stored by the floorplan tools (`compliance.archive_compliance` with `build`).
2. A format-2 interior of the archive given as the plan, also mirrored, is an exact duplicate: one more occurrence, no
   new drawing, the occurrence's symmetry the mirror.
3. The same interior with one open piece of wall closed is a near duplicate found by the look-alike search (the same
   cells: agreement 1), left out without the tick, added with it and linked.
4. The health check after the addition adds no finding but the uncommitted additions and near-duplicate notes; its
   recheck of the added designs (which places them with their lists) agrees with their logged checks.
5. A second run writes nothing; the copy only grew.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc import plan2 as P2
from stc.archive import add as ADD
from stc.archive import health as HE
from stc.archive import placed as PL
from stc.archive import refill_import as RI
from stc.archive import studio as ST
from stc.archive.store import Store
from stc.floorplan import brief as B
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
from editor_fixture import plan_dense   # noqa: E402

CONFIRMED = "2026-12-04T10:00:00"
STAGE = Path(AC.__file__).resolve().parents[1] / "fixtures" / "h220_stage"
# the stage's designed format-2 interior (two open pieces of wall, shape new to the archive; test_refill_import_small)
F2 = "designed/08140cd8b02aff3b0dc571b0601627fdbd37ae4a494416177d2775d992d5e5ad/3b8de08c3221e32c1fac910c7b891cc5d05e73ffc5ca0b0bb1de49fe914a497f"
APT = "F1-05"
DX = len(JP.t2core()["briefs"][APT]["outline"]["rows"][0]) - 19     # the dense plan's rooms sit DX columns right (as open_walls)
OPEN = [{"rooms": ["h", "l"], "at": [9.5 + DX, 6]}, {"rooms": ["h", "l"], "at": [10.5 + DX, 6]}]
KITCHEN = [{"rooms": ["l", "o"], "at": [4 + DX, y + 0.5]} for y in range(6)]
FREE = [{"room": "l", "at": [8 + DX, 0.5]}, {"room": "l", "at": [8 + DX, 1.5]}]
SECOND = [{"room": "b", "from": "l", "at": [12 + DX, 2.5]}, {"room": "b", "from": "l", "at": [12 + DX, 3.5]}]


def open_plan(b: dict) -> dict:
    d = plan_dense(b)
    legend = {c: ("Kitchen" if t == "Open kitchen" else t) for c, t in d["legend"].items()}
    return dict(d, legend=legend, doors=d["doors"] + SECOND, open=sorted(OPEN + KITCHEN, key=lambda e: e["at"]), walls=FREE)


def format2_design(home, need: str = "mx") -> tuple[dict, dict, dict, str]:
    """(brief of its shape, the interior as a plan on it, the drawing record, the occurrence's symmetry) of the first (by
    hash) format-2 refill interior of the copy with at least two `open` entries, on a shape of the archive whose outline
    has the mirror `need`."""
    from stc.core.drawing_keys import key_symmetries as ks     # archive_lib's, byte copy since rebuild R3
    root = Path(home) / "archive"
    seen = set()
    for f in sorted((root / "tables" / "occurrences").glob("*.jsonl")):
        for ln in f.read_bytes().splitlines():
            if not ln.strip():
                continue
            o = json.loads(ln)
            h, sid = o["hash"], o.get("shape_id")
            if h in seen or not sid or not RI.is_refill_occurrence(o) or not (root / Store.shape_rel(sid)).is_file():
                continue
            seen.add(h)
            d = json.loads((root / Store.drawing_rel(h)).read_bytes().decode("utf-8"))
            if d.get("format") != 2 or len(d["layout"].get("open") or []) < 2 or need not in ks(d["outline_key"]):
                continue
            return B.from_archive(sid, home), _plan_of(d, o["sym"]), d, o["sym"]
    raise LookupError("no format-2 interior on a shape with the mirror " + need)


def _plan_of(d: dict, sym: str) -> dict:
    lay = PL.placed_plan(d, sym)
    return {"legend": lay["legend"], "grid": lay["grid"], "doors": [{"room": x["room"], "from": x["from"], "at": x["at"]} for x in lay["doors"]],
            **{k: lay[k] for k in ("open", "walls") if lay.get(k)}}


def checked(brief: dict, plan: dict) -> dict:
    """The check a job would have logged for the plan (the master files and zones, as the health check rechecks it)."""
    files = AC.master_files()
    return TL.check_plan(brief, plan, ST._design_files(files), zones=Z.parse(files["zones.md"], "zones.md"))


def seeded_slice(dest) -> Path:
    """A copy of the neutral archive slice with the stage's format-2 interior `F2` imported (the stage under the home's
    `scratch/archive_refill/`, where its provenance names its brief), committed into a git repository of its own."""
    import shutil
    home = AC.slice_copy(dest)
    stage = home / "scratch" / "archive_refill"
    shutil.copytree(STAGE / "briefs", stage / "briefs")
    shutil.copytree(STAGE / F2, stage / F2)
    plan = RI.make_plan(home, stage, cache=home / "scratch" / "facts.sqlite", procs=1, build=True)
    assert [(i["ref"], i["state"], i.get("format")) for i in plan["items"]] == [(F2, "import", 2)], plan["items"]
    res = RI.run(home, plan, measure=False)
    assert res["counts"] == {"imported": 1}, res
    assert F2 in RI.imported_refs(ADD.archive_root(home))
    shutil.rmtree(home / "scratch")
    AC.init_git(home)
    return home


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def grown(tmp_path_factory):
    home = seeded_slice(tmp_path_factory.mktemp("h324") / "home")
    proj = tmp_path_factory.mktemp("project") / "Studio H324"
    proj.mkdir()
    out = {"home": home, "project": proj, "tables0": AC.table_files(home), "tree0": AC.tree(home)}
    out["health0"] = HE.check(home)
    b07 = JP.t2core()["briefs"][APT]
    p07 = open_plan(b07)
    bx, px, dx, sx = format2_design(home)
    from stc.floorplan.reuse import compose
    pxm = _plan_of(dx, compose(sx, "mx"))
    assert pxm != px
    pn = dict(px, open=px["open"][1:])          # one open piece of wall closed: the same cells
    items = {
        "new": AC.studio_item("J5/F1-05/A", b07, p07, proj, job="J5", check=checked(b07, p07)),
        "exact": AC.studio_item("J6/X1/A", bx, px, proj, job="J6", check=checked(bx, px)),
        "exact_mirrored": AC.studio_item("J6/X1/B", bx, pxm, proj, job="J6", check=checked(bx, pxm)),
        "near": AC.studio_item("J7/X1/A", bx, pn, proj, job="J7", check=checked(bx, pn)),
    }
    out.update(items=items, plans={"new": p07, "exact": px, "exact_mirrored": pxm, "near": pn}, dx=dx, sx=sx)
    out["hash"] = {k: ST.drawing_hash(it["brief"], it["plan"]) for k, it in items.items()}
    out["pre"] = {k: ST.precheck(home, [it])[0] for k, it in items.items()}
    t = AC.tree(home)
    out["left_out"] = ST.add_designs(home, [items["near"]], [], CONFIRMED)[0]
    out["left_out_unchanged"] = AC.tree(home) == t
    order = ["new", "exact", "exact_mirrored", "near"]
    near_ok = ["J7/X1/A"] + (["J5/F1-05/A"] if out["pre"]["new"]["status"] == "near" else [])
    out["res"] = dict(zip(order, ST.add_designs(home, [items[k] for k in order], near_ok, CONFIRMED)))
    out["tree1"] = AC.tree(home)
    out["again"] = ST.add_designs(home, [items[k] for k in order], near_ok, CONFIRMED)
    out["tree2"] = AC.tree(home)
    out["health1"] = HE.check(home)
    return out


def _occ(home, occ_id):
    for f in sorted((Path(home) / "archive" / "tables" / "occurrences").glob("*.jsonl")):
        for ln in f.read_bytes().splitlines():
            if ln.strip() and json.loads(ln)["occ_id"] == occ_id:
                return json.loads(ln)
    return None


def test_drawing_hash_of_a_format2_plan_is_dz2(grown):
    for k, h in grown["hash"].items():
        assert h["problems"] == [] and h["sym"], (k, h)
        plan = grown["plans"][k]
        key = B.shape_of(grown["items"][k]["brief"])[0]["outline_key"]
        want = P2.hashes(RI._plain(plan), key, True)
        assert want["hash_version"] == "dz2" and h["hash"] == want["hash"], k
    assert grown["hash"]["exact"]["hash"] == grown["hash"]["exact_mirrored"]["hash"] == grown["dx"]["hash"]
    assert grown["hash"]["exact"]["sym"] != grown["hash"]["exact_mirrored"]["sym"]


def test_new_format2_design_written_as_the_import_writes_it(grown):
    home, r, pre = grown["home"], grown["res"]["new"], grown["pre"]["new"]
    assert pre["status"] in ("new", "near"), pre
    assert r["status"] == pre["status"] and not r["problems"], r
    root = home / "archive"
    doc = json.loads((root / Store.drawing_rel(r["hash"])).read_bytes().decode("utf-8"))
    assert doc["format"] == 2 and doc["hash_version"] == "dz2" and doc["layout"].get("open") and doc["layout"].get("walls")
    assert RI.recompute_hash(doc) == doc["hash"] == r["hash"]
    o = _occ(home, r["occ_id"])
    assert o and ST.is_studio_occurrence(o) and o["kind"] == "added" and o["shape_id"] == r["shape_id"]
    assert o["inputs"]["studio"]["design"] == "J5/F1-05/A" and o["inputs"]["sym"] == o["sym"]
    plan = grown["plans"]["new"]
    assert RI.same_plan(RI.placed(doc, o["sym"]), plan) and RI.same_plan(PL.placed_plan(doc, o["sym"]), plan)
    assert (root / Store.shape_rel(r["shape_id"])).is_file()
    assert r["pl_id"] is None and r["measured"]["new"] is False and "format 2" in r["measured"]["why"]
    assert not any(r["hash"] in ln for ln in (root / "tables" / "placements.jsonl").read_text(encoding="utf-8").splitlines())


def test_exact_duplicate_also_mirrored(grown):
    dx = grown["dx"]
    syms = set()
    for k in ("exact", "exact_mirrored"):
        pre, r = grown["pre"][k], grown["res"][k]
        assert pre["status"] == "exact", pre
        assert r["status"] == "exact" and r["hash"] == dx["hash"] and not r["problems"], r
        assert r["written"]["drawing"] is False and r["written"]["occurrence"] is True
        o = _occ(grown["home"], r["occ_id"])
        assert RI.same_plan(PL.placed_plan(dx, o["sym"]), grown["plans"][k]), k
        syms.add(o["sym"])
    assert len(syms) == 2


def test_near_duplicate_found_on_format2_left_out_then_linked(grown):
    pre = grown["pre"]["near"]
    assert pre["status"] == "near" and pre["near"][0]["hash"] == grown["dx"]["hash"] and pre["near"][0]["agreement"] == 1.0, pre
    lay = pre["near"][0]["layout"]
    assert lay.get("open"), "the look-alike is placed with its open pieces of wall"
    assert grown["left_out"]["status"] == "left_out" and grown["left_out_unchanged"]
    r = grown["res"]["near"]
    assert r["status"] == "near" and not r["problems"] and r["lineage"]["parent"] == grown["dx"]["hash"] and r["lineage"]["appended"], r
    doc = json.loads((grown["home"] / "archive" / Store.drawing_rel(r["hash"])).read_bytes().decode("utf-8"))
    assert doc["format"] == 2 and RI.recompute_hash(doc) == r["hash"] != grown["dx"]["hash"]


def test_facts_of_the_added_designs_are_measured_and_stored(grown, tmp_path):
    from stc.floorplan import compliance as CO
    home = grown["home"]
    hs = {grown["res"]["new"]["hash"], grown["res"]["near"]["hash"]}
    cache = tmp_path / "facts.sqlite"
    res = CO.archive_compliance(home=home, hashes=hs, build=True, cache=cache)
    rows = {r["id"]: r for r in res["interiors"]}
    for h in hs:
        assert h in rows and not rows[h].get("left_out"), rows.get(h)
        assert rows[h]["outcome"] in ("complies", "fails"), rows[h]
    again = CO.archive_compliance(home=home, hashes=hs, build=False, cache=cache)
    assert all(r["outcome"] != "not checked" for r in again["interiors"] if r["id"] in hs), again["counts"]


def test_health_clean_after_the_addition(grown):
    before = {f["id"] for f in grown["health0"]["findings"]}
    new = [f for f in grown["health1"]["findings"] if f["id"] not in before]
    allowed = {("working_tree", "fix"), ("near_duplicates", "info"), ("similar_index", "info")}
    assert all((f["check"], f["severity"]) in allowed for f in new), [f for f in new if (f["check"], f["severity"]) not in allowed]
    assert "studio_rechecks" in grown["health1"]["checked"] and grown["health1"]["counts"]["studio_occurrences"] >= 4
    assert not [f for f in grown["health1"]["findings"] if f["check"] == "studio_rechecks"]


def test_second_run_writes_nothing_and_the_copy_only_grew(grown):
    assert grown["tree2"] == grown["tree1"]
    assert [a["occ_id"] for a in grown["again"]] == [grown["res"][k]["occ_id"] for k in grown["res"]]
    assert AC.grown_only(grown["tables0"], grown["tree0"], grown["home"]) == []
