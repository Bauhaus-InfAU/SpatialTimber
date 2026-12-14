"""The archive import in the standard set (IN64 stand-in, H248): `stc.archive.refill_import` imports the three interiors
of the H220 stage (tests/fixtures/h220_stage: a designed format-2 interior on a shape new to the archive, a designed
format-1 interior on an archive shape, a cured interior) into a small home instead of a copy of the whole archive.

The small home (rebuild R5, slice 4): a copy of the neutral archive slice (`tests/fixtures/neutral_archive`, an STC_HOME
with every table, rule set and measure the import reads, and the archive shape of the cured interior) plus the archive
shape of the designed format-1 interior (`tests/fixtures/refill_small`, the file as the old clone held it at 6a903fb6, the
parent of the refill import cf7d103d). Until R5 the small home was cut from the old clone's history at 6a903fb6 (`git
archive`); the fresh clone of the hub has no such history. `test_h220_refill_import.py` (deep) runs the same import on the
whole archive as before cf7d103d; this test asserts the same three things of its first tests: the plan writes nothing and
lists three to import, the import appends only (nothing removed or rewritten, every changed file a table or shard whose
old bytes are its prefix, the cured lineage line), and a second run finds them imported before and writes nothing."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from stc.archive import add as ADD
from stc.archive import refill_import as RI
from stc.archive.store import tree_sha256

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "h220_stage"
SLICE = Path(__file__).resolve().parents[1] / "fixtures" / "neutral_archive"
EXTRA = Path(__file__).resolve().parents[1] / "fixtures" / "refill_small"
F2 = "designed/08140cd8b02aff3b0dc571b0601627fdbd37ae4a494416177d2775d992d5e5ad/3b8de08c3221e32c1fac910c7b891cc5d05e73ffc5ca0b0bb1de49fe914a497f"
F1 = "designed/48457398af30aee230faf16db5b13be50cea7870e04b8487d271dd63047c89b2/155543540a7fed2b73a0cc949a25ec86f97e7c00f33e47a13fec2b3587125f23"
CU = "cured/0a6cdf11ae926d7f2c188a7928dde27c99d09c10ea36eda3034405f1b64a0bcc/236739baf4cd2ac3ebb271baa64abaaab08b0ac25e112698daf8d249326e0003"
FILES = {"archive/shapes/0a/0a6cdf11ae926d7f2c188a7928dde27c99d09c10ea36eda3034405f1b64a0bcc.json",
         "archive/shapes/48/48457398af30aee230faf16db5b13be50cea7870e04b8487d271dd63047c89b2.json"}


def small_home(dest: Path) -> Path:
    """The neutral archive slice and the one archive shape it lacks for these three, copied into `dest` (a new folder)."""
    shutil.copytree(SLICE, dest)
    shutil.copytree(EXTRA, dest, dirs_exist_ok=True)
    missing = [f for f in FILES if not (dest / f).is_file()]
    assert not missing, missing
    return dest


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    home = small_home(tmp_path_factory.mktemp("refill_small") / "home")
    assert not set(RI.imported_refs(ADD.archive_root(home))) & {F2, F1, CU}, "the home must not hold the stage's interiors yet"
    stage = home / "scratch" / "archive_refill"
    shutil.copytree(FIX, stage)
    cache = home / "facts.sqlite"
    before = tree_sha256(home / "archive")
    old = {f.relative_to(home / "archive").as_posix(): f.read_bytes() for f in (home / "archive").rglob("*.jsonl")}
    plan = RI.make_plan(home, stage, cache=cache, procs=1, build=True)
    dry_after = tree_sha256(home / "archive")
    res = RI.run(home, plan, measure=True)
    after = tree_sha256(home / "archive")
    return {"home": home, "stage": stage, "cache": cache, "plan": plan, "res": res, "before": before, "old": old,
            "dry_after": dry_after, "after": after, "items": {i["ref"]: i for i in plan["items"]}}


def test_the_plan_writes_nothing_and_lists_three(env):
    assert env["before"] == env["dry_after"]
    assert {r: env["items"][r]["state"] for r in (F2, F1, CU)} == {F2: "import", F1: "import", CU: "import"}
    assert env["items"][F2]["format"] == 2 and env["items"][F2]["shape_state"] == "new"
    assert env["items"][F1]["format"] == 1 and env["items"][CU]["format"] == 1


def test_the_import_appends_only(env):
    b, a = env["before"], env["after"]
    assert not [k for k in b if k not in a], "a file was removed"
    changed = [k for k in b if b[k] != a[k]]
    assert changed, "the import changed no table"
    assert all(k.endswith(".jsonl") for k in changed), changed
    for k in changed:
        assert (env["home"] / "archive" / k).read_bytes().startswith(env["old"][k]), k
    assert all(not r["problems"] for r in env["res"]["items"]), env["res"]["items"]
    assert env["res"]["counts"] == {"imported": 3}
    lin = (ADD.archive_root(env["home"]) / "tables" / "lineage.jsonl").read_text(encoding="utf-8").splitlines()
    old = [x for x in env["old"].get("tables/lineage.jsonl", b"").decode("utf-8").splitlines() if x.strip()]
    cured = lambda xs: sum(json.loads(x)["relation"] == RI.CURED_FROM for x in xs)     # noqa: E731
    assert cured(lin) == cured(old) + 1        # R5: the slice holds cured lines of its own; the import adds one


def test_a_second_run_writes_nothing(env):
    p2 = RI.make_plan(env["home"], env["stage"], cache=env["cache"], procs=1, build=True)
    assert {i["state"] for i in p2["items"]} == {"imported before"}
    r2 = RI.run(env["home"], p2)
    assert r2["counts"] == {}
    assert tree_sha256(env["home"] / "archive") == env["after"]
