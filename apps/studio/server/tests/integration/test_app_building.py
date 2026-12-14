"""The test building fills, places and checks as the stored expectation says (T022, H261).

The architect's test building (`tests/fixtures/test_building/`: 21 apartments on three floors, subdivision S1, the master
criteria files; README there) runs through the fill's own code on a copy, without a server and without the structure
engine (`app_building.py`: the archive of the commit under test, a copy of the store of facts). The expectation
(`expect.json`) is made again by `app_building.py --from <a filled project>` when the archive or the criteria change
on purpose; its diff is the review.

1. `test_collecting`: per apartment the complying candidates and their tier (shape or outline) equal the expectation, as
   sets; a change names the apartment and what it gained or lost.
2. `test_placing`: the chosen interior per apartment taken from the expectation (no engine), `fill.place` gives 21 placed
   designs whose plan (geometry, the interior and symmetry placed) and check outcome equal the expectation.
3. `test_the_buildings_checks`: what the app shows for the placed building (`perf.rows`: the Check row's counts, per
   apartment the verdict and issues, the issues, the coverage, every measures row's status, value and counts) equals it.
4. `test_the_engines_request`: the request the fill hands the engine (`fill.request_of`) equals it byte for byte (its
   sha256 over sorted keys, as T021 compares it); the engine itself is not run.

The stages run once per module (fixtures `collected`, `placed`); the home's `archive/` is checked unchanged.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app_building as AB   # noqa: E402


def _tree(h: Path) -> dict:
    root = h / "archive"
    return {p.relative_to(root).as_posix(): (p.stat().st_size, p.stat().st_mtime_ns) for p in root.rglob("*") if p.is_file()}


@pytest.fixture(scope="module")
def expect() -> dict:
    return json.loads(AB.EXPECT.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    h = AB.home()
    src = AB.facts_source(h)
    if src is None:
        pytest.skip(f"no store of facts for the archive of {h} (archive/facts.sqlite, or {AB.FACTS_ENV}): "
                    "without the archive's own facts the fill measures every interior (minutes)")
    work = tmp_path_factory.mktemp("app_building")
    before = _tree(h)
    store = AB.copy_store(src, work)
    p = AB.copy_project(AB.PROJECT, work / "proj")
    with pytest.MonkeyPatch.context() as mp:
        AB.patch_home(mp, h, store)
        yield {"home": h, "p": p}
    assert _tree(h) == before, f"the stages wrote into the archive of {h}"


@pytest.fixture(scope="module")
def collected(env) -> dict:
    return AB.collect(env["p"])


@pytest.fixture(scope="module")
def placed(env, collected, expect) -> dict:
    chosen = {a: e["chosen"][0] for a, e in expect["apartments"].items() if e.get("chosen")}
    return AB.place(env["p"], collected, chosen)


def test_collecting(collected, expect):
    got = AB.tiers(collected["cands"])
    want = {a: e["complying"] for a, e in expect["apartments"].items()}
    lines = []
    for a in sorted(set(got) | set(want)):
        g, w = {tuple(x) for x in got.get(a, [])}, {tuple(x) for x in want.get(a, [])}
        if w - g:
            lines.append(f"{a} lost {sorted(w - g)}")
        if g - w:
            lines.append(f"{a} gained {sorted(g - w)}")
    assert not lines, ("the complying candidates changed (archive state " + str(expect["made"]["archive_state"]) + " expected; "
                       "make the expectation again if the change is meant):\n" + "\n".join(lines))
    assert len(got) == 21 and all(got.values())


def test_placing(placed, expect, env):
    want = expect["placed"]["designs"]
    assert placed["problems"] == {}, placed["problems"]
    assert sorted(placed["accepted"]) == expect["placed"]["accepted"]
    got = AB.fingerprints(env["p"], placed["job"])
    lines = []
    for a in sorted(set(got) | set(want)):
        g, w = got.get(a), want.get(a)
        if g is None or w is None:
            lines.append(f"{a}: {'not placed' if g is None else 'placed but not expected'}")
            continue
        for part in ("layout", "check"):
            for k in sorted(set(g[part]) | set(w[part])):
                if g[part].get(k) != w[part].get(k):
                    lines.append(f"{a}: {part} {k}: {json.dumps(w[part].get(k))[:200]} -> {json.dumps(g[part].get(k))[:200]}")
    assert not lines, "the placed designs differ from the expectation:\n" + "\n".join(lines)
    assert len(got) == 21


def test_the_buildings_checks(placed, expect, env):
    got = AB.building_checks(env["p"])
    want = expect["checks"]
    lines = []
    for k in sorted(set(got) | set(want)):
        if k == "rows":
            g, w = {r["id"]: r for r in got["rows"]}, {r["id"]: r for r in want["rows"]}
            for rid in sorted(set(g) | set(w)):
                if g.get(rid) != w.get(rid):
                    lines.append(f"row {rid}: {json.dumps(w.get(rid))[:300]} -> {json.dumps(g.get(rid))[:300]}")
        elif got.get(k) != want.get(k):
            lines.append(f"{k}: {json.dumps(want.get(k))[:600]} -> {json.dumps(got.get(k))[:600]}")
    assert not lines, "what the app shows for the placed building changed:\n" + "\n".join(lines)
    assert got["check"]["counts"]["counted"] == 21


def test_the_engines_request(collected, expect, env):
    got = AB.request_parts(AB.request_bytes(env["p"], collected["cands"]))
    want = expect["request"]
    if got["sha256"] != want["sha256"]:
        diff = [a for a in sorted(set(got["units"]) | set(want["units"])) if got["units"].get(a) != want["units"].get(a)]
        what = (["the export"] if got["export"] != want["export"] else []) + (["the stages or options"] if got["rest"] != want["rest"] else [])
        if diff:
            what.append("the units of " + ", ".join(diff))
        pytest.fail(f"the engine's request changed ({want['sha256'][:12]} -> {got['sha256'][:12]}): " + ("; ".join(what) or "the form only"))
