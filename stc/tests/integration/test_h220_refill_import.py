"""H220: `stc archive import-refill` (`stc.archive.refill_import`) on a copy of the archive with a small stage of three
interiors of the refill (tests/fixtures/h220_stage: a designed format-2 interior on a shape new to the archive, placed
under a mirror; a designed format-1 interior on an archive shape; a cured interior). The dry run writes nothing; the
import writes shape, blobs, drawing, occurrence, the cured lineage line and the format-1 placement; a second run writes
nothing; the format-2 drawing keeps its open room lines through the archive and is placed with them; the archive judges
each imported interior as the stage did; the old briefs' libraries offer none of them (AR36); the health check asks for
no placement of a format-2 drawing and `measure_missing` refuses one. Runs the Furnisher (the set in force).

The copy is the archive as it was before the refill import of 2026-11-25 (`BEFORE_IMPORT`, the parent of cf7d103d,
`archive_copy.make_copy_at`): that import brought the stage's three interiors into the real archive, so a copy of the
archive as it is now holds them and calls them `imported before` (H246, the orchestrator's decision of that day). The
module checks first that its copy holds none of the three."""
import json
import shutil
from pathlib import Path

import pytest

from stc import config
from stc.archive import add as ADD
from stc.archive import doors_designed as DD
from stc.archive import refill_import as RI
from stc.archive.store import Store, tree_sha256
from stc.floorplan import compliance as CO

from archive_copy import make_copy_at

CLONE = config.resolve_home().path
FIX = Path(__file__).resolve().parents[1] / "fixtures" / "h220_stage"
F2 = "designed/08140cd8b02aff3b0dc571b0601627fdbd37ae4a494416177d2775d992d5e5ad/3b8de08c3221e32c1fac910c7b891cc5d05e73ffc5ca0b0bb1de49fe914a497f"
F1 = "designed/48457398af30aee230faf16db5b13be50cea7870e04b8487d271dd63047c89b2/155543540a7fed2b73a0cc949a25ec86f97e7c00f33e47a13fec2b3587125f23"
CU = "cured/0a6cdf11ae926d7f2c188a7928dde27c99d09c10ea36eda3034405f1b64a0bcc/236739baf4cd2ac3ebb271baa64abaaab08b0ac25e112698daf8d249326e0003"
FIELDS = ("outcome", "valid", "target", "failed", "rules_failed", "furniture_score", "variant_id")
BEFORE_IMPORT = "6a903fb6"      # the studio's branch before the refill import cf7d103d, which imported the stage's three interiors


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    home = make_copy_at(BEFORE_IMPORT, tmp_path_factory.mktemp("h220") / "home")
    assert not set(RI.imported_refs(ADD.archive_root(home))) & {F2, F1, CU}, "the copy must not hold the stage's interiors yet"
    stage = home / "scratch" / "archive_refill"
    shutil.copytree(FIX, stage)
    cache = home / "facts.sqlite"
    before = tree_sha256(home / "archive")
    old = {f.relative_to(home / "archive").as_posix(): f.read_bytes() for f in (home / "archive").rglob("*.jsonl")}
    plan = RI.make_plan(home, stage, cache=cache, procs=1, build=True)
    dry_after = tree_sha256(home / "archive")
    res = RI.run(home, plan, measure=True)
    after = tree_sha256(home / "archive")
    return {"home": home, "stage": stage, "cache": cache, "plan": plan, "res": res, "before": before, "old": old, "dry_after": dry_after, "after": after,
            "items": {i["ref"]: i for i in plan["items"]}, "runs": {r["ref"]: r for r in res["items"]}}


def _occ(home, ref):
    return RI.imported_refs(ADD.archive_root(home))[ref]


def test_dry_run_writes_nothing_and_lists_three(env):
    assert env["before"] == env["dry_after"]
    assert {r: env["items"][r]["state"] for r in (F2, F1, CU)} == {F2: "import", F1: "import", CU: "import"}
    assert env["items"][F2]["format"] == 2 and env["items"][F2]["shape_state"] == "new"
    assert env["items"][F1]["format"] == 1 and env["items"][CU]["format"] == 1


def test_import_appends_only(env):
    """Nothing removed or rewritten: content-addressed files are new, every table and measure shard keeps its old bytes as
    a prefix (append only), and the cured interior has its lineage line."""
    b, a = env["before"], env["after"]
    assert not [k for k in b if k not in a], "a file was removed"
    changed = [k for k in b if b[k] != a[k]]
    assert all(k.endswith(".jsonl") for k in changed), changed
    for k in changed:
        assert (env["home"] / "archive" / k).read_bytes().startswith(env["old"][k]), k
    assert all(not r["problems"] for r in env["res"]["items"]), env["res"]["items"]
    assert env["res"]["counts"] == {"imported": 3}
    lin = (ADD.archive_root(env["home"]) / "tables" / "lineage.jsonl").read_text(encoding="utf-8").splitlines()
    assert sum(json.loads(x)["relation"] == RI.CURED_FROM for x in lin) == 1


def test_second_run_writes_nothing(env):
    p2 = RI.make_plan(env["home"], env["stage"], cache=env["cache"], procs=1, build=True)
    assert {i["state"] for i in p2["items"]} == {"imported before"}
    r2 = RI.run(env["home"], p2)
    assert r2["counts"] == {}
    assert tree_sha256(env["home"] / "archive") == env["after"]


def test_format2_drawing_keeps_its_lines(env):
    root = ADD.archive_root(env["home"])
    it = env["items"][F2]
    rec = json.loads((root / Store.drawing_rel(it["new_hash"])).read_bytes().decode("utf-8"))
    assert rec["format"] == 2 and rec["hash_version"] == "dz2" and rec["layout"]["open"]
    assert RI.recompute_hash(rec) == rec["hash"]
    plan = json.loads((env["stage"] / F2 / "plan.json").read_text(encoding="utf-8"))["plan"]
    assert RI.same_plan(RI.placed(rec, it["sym"]), plan)
    rows = {r["id"]: r for r in CO.archive_interiors(env["home"], {it["new_hash"]})}
    src = rows[it["new_hash"]]["src"]
    assert len(src.get("open") or []) == len(plan["open"]) and not rows[it["new_hash"]].get("left_out")
    occ = _occ(env["home"], F2)
    assert DD.prompt_version(occ) == DD.REFILL_VERSION and occ["shape_id"] == it["archive_shape_id"] != F2.split("/")[1]
    assert (root / Store.shape_rel(it["archive_shape_id"])).is_file()
    assert env["runs"][F2]["measured"]["new"] is False


def test_format1_placement_measured_and_cured_lineage(env):
    from stc.evals.library import LazyArchive
    a = LazyArchive(env["home"])
    for ref in (F1, CU):
        it = env["items"][ref]
        assert a.pl_of_drawn(it["new_hash"], it["archive_shape_id"], it["sym"]) is not None, ref
    occ = _occ(env["home"], CU)
    src = json.loads((env["stage"] / CU / "provenance.json").read_text(encoding="utf-8"))["source_hash"]
    assert occ["lineage"]["derivation"] == "cured" and occ["lineage"]["parent_hash"] == src
    lines = [l for l in a.lineage if l.get("relation") == RI.CURED_FROM]
    assert [(l["child"]["hash"], l["parent"]["hash"]) for l in lines] == [(env["items"][CU]["new_hash"], src)]


def test_archive_judges_as_the_stage(env):
    """archive_compliance over the copy without stage= equals the stage judgement for every imported interior (the
    shape id aside: a new shape's archive id is the brief's)."""
    hs = {env["items"][r]["new_hash"] for r in (F2, F1, CU)}
    res = CO.archive_compliance(None, home=env["home"], hashes=hs, cache=env["cache"], build=True)
    rows = {r["id"]: r for r in res["interiors"]}
    for ref in (F2, F1, CU):
        it = env["items"][ref]
        r = rows[it["new_hash"]]
        assert {k: r.get(k) for k in FIELDS} == {k: it["judged"].get(k) for k in FIELDS}, ref


def test_old_briefs_never_offer_them(env):
    from stc.evals.library import AR36_BRIEFS, Library
    L = Library(env["home"], disk_cache=False)
    assert AR36_BRIEFS
    for ref in (F2, F1, CU):
        assert env["items"][ref]["new_hash"] in L.studio_only
        for brief in AR36_BRIEFS:                                       # every old brief (AR36), by the library's own list
            assert L.occs_of(env["items"][ref]["new_hash"], brief) == []


def test_health_and_measure_guard(env):
    """The health check names no imported drawing in a finding above `info` (no missing placement for the format-2 one);
    `measure_missing` refuses a format-2 drawing."""
    from stc.archive import health as HE
    from stc.evals.library import Library
    rep = HE.check(env["home"], recheck=False)
    hs = [env["items"][r]["new_hash"] for r in (F2, F1, CU)]
    bad = [f for f in rep["findings"] if f["severity"] != "info" and any(h in json.dumps(f) for h in hs)]
    assert bad == []
    L = Library(env["home"], disk_cache=False)
    it = env["items"][F2]
    with pytest.raises(RuntimeError, match="format 2"):
        L.measure_missing([(it["new_hash"], it["archive_shape_id"], it["sym"])], source={"kind": "occurrence", "occ_id": "x"}, into="archive")


def test_the_library_lists_no_format2_drawing_to_measure(env):
    """H233: the first-query measuring of a brief takes every candidate drawing not yet placed (`Library.candidates`);
    a format-2 drawing among them would stop it (`measure_missing` refuses it), so it is not listed. The format-1
    imported drawing on its archive shape is placed and a candidate."""
    from stc.evals.library import Library
    L = Library(env["home"], disk_cache=False)
    it2, it1 = env["items"][F2], env["items"][F1]
    assert L.drawings_index[it2["new_hash"]]["format"] == 2 and L.drawings_index[it1["new_hash"]]["format"] == 1
    have, missing = L.candidates(it2["archive_shape_id"], None)
    assert not [k for k in missing if k[0] == it2["new_hash"]], missing
    have1, _ = L.candidates(it1["archive_shape_id"], None)
    assert L.a.pl_of_drawn(it1["new_hash"], it1["archive_shape_id"], it1["sym"]) in have1
