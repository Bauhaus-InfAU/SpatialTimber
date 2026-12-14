"""T015: a new brief gets its shapes, door walls and shape links from its subdivisions (`stc brief shapes`,
`stc.briefs.shapes`), through the import's own shape code, and a library from the central archive.

1. `stc brief shapes B30-3S` compares the stored frozen brief's derivation with the committed archive (its 81 links and
   shapes) and writes nothing.
2. A small brief made with `stc brief new --app` (fixture `data/t015_brief/`, one storey of a 15 m bar with one core)
   gets its shapes into the rebuildable cache and a library under `base-2026-10-13` with a project overlay; shapes no
   drawing fits are reported.

Rebuild R5: the derivation of B30-3S, A40-3S and the parked D32-3S compared with the paper's T029 files (records.json,
subdivisions.json, raster_check.json, the export of task_03, read through the paper importer's `sources`) went with that
reader; the count and the composed building of the new brief went with the composer (rebuild R1, its last adapter R5).
The counts of B30-3S and A40-3S through the derived links left with the frozen releases (IN71, H262).

Rebuild R6: part 2 works on a home of its own (a copy of the home's `archive/` and `briefs/` under pytest's tmp folder,
as `test_brief_cli.py` did before it went with the composer's commands), so the derivation goes into that copy's cache
and never into the shared home's (a derivation of the changed subdivisions left there by an earlier run made the first
test refuse the fixture's own subdivisions and the second test find nothing to refuse). Part 1 reads the shared home and
writes nothing.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from stc import config
from stc.archive.store import tree_sha256

ROOT = config.resolve_home().path
DATA = Path(__file__).resolve().parent / "data" / "t015_brief"


@pytest.fixture(scope="module")
def archive_before():
    return tree_sha256(config.resolve_home().path / "archive")


def test_cli_compares_a_frozen_brief_and_writes_nothing(archive_before, capsys):
    from stc import cli
    assert cli.main(["brief", "shapes", "B30-3S", "--json"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["archive"]["links_equal"] == out["archive"]["links_archive"] == 81
    assert out["archive"]["shapes_equal_in_archive"] == 81 and "written" not in out
    assert not (config.resolve_home().path / "cache" / "briefs" / "B30-3S@v1.0").exists()
    assert tree_sha256(config.resolve_home().path / "archive") == archive_before


# ---- a new brief, end to end ------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def own_home(tmp_path_factory):
    """A home of the module's own: a copy of the shared home's archive and briefs, with an empty cache (rebuild R6)."""
    src = config.resolve_home().path
    home = tmp_path_factory.mktemp("t015_home") / "home"     # not named `archive` (the R6 dry run's archive_root finding)
    shutil.copytree(src / "archive", home / "archive", ignore=shutil.ignore_patterns("index.sqlite", ".lock"))
    shutil.copytree(src / "briefs", home / "briefs")
    return home


@pytest.fixture
def in_own_home(own_home, monkeypatch):
    """STC_HOME is the module's own home for the test, and the shared home's archive is unchanged after it."""
    shared = config.resolve_home().path
    before = tree_sha256(shared / "archive")
    monkeypatch.setenv(config.ENV_HOME, str(own_home))
    assert config.resolve_home().path == own_home.resolve()
    yield own_home
    monkeypatch.undo()
    assert tree_sha256(shared / "archive") == before


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    p = tmp_path_factory.mktemp("t015_project")
    (p / "brief").mkdir()
    for f in ("brief.json", "subdivisions.json"):
        shutil.copyfile(DATA / f, p / "brief" / f)
    shutil.copyfile(DATA / "overlay.json", p / "overlay.json")
    return p


def test_new_brief_shapes_and_library(project, in_own_home, monkeypatch):
    from stc.briefs import shapes as SHP
    from stc.briefs import source as SRC
    from stc.briefs import store as BST
    from stc.evals import library as LIB
    monkeypatch.chdir(project)
    archive_before = tree_sha256(config.resolve_home().path / "archive")
    b = json.loads((project / "brief" / "brief.json").read_text(encoding="utf-8"))
    bid, ver = b["id"], b["version"]
    assert BST.CONTENT_ID.match(bid)
    r = SHP.run(str(project / "brief"), None, None)
    assert r["registered"] is False and "archive" not in r
    assert r["counts"]["links"] == r["counts"]["records"] > 0
    assert r["built"] and not set(r["built"]) & {int(k) for k in r["unassigned_area"]}
    assert len(r["built"]) == r["counts"]["subdivisions"] - r["counts"]["unassigned_area"]
    assert SHP.find(bid)["cached"] is True              # the composer finds the unregistered brief by its id
    # every shape is listed with its number of fitting archive drawings; the ones no drawing fits are reported
    assert set(r["drawings_per_shape"]) == {f"C{k:03d}" for k in range(1, r["counts"]["records"] + 1)}
    assert [x["record"] for x in r["no_fitting_drawing"]] == [k for k, n in r["drawings_per_shape"].items() if n == 0]
    # the derivation lives in the rebuildable cache, never in the archive
    bdir = config.resolve_home().path / "cache" / "briefs" / f"{bid}@{ver}"
    assert (bdir / "derived.json").is_file() and (bdir / "brief.json").read_bytes() == (project / "brief" / "brief.json").read_bytes()
    assert tree_sha256(config.resolve_home().path / "archive") == archive_before
    assert not SHP.in_archive(bid, ver)
    # a second run finds everything present
    r2 = SHP.run(str(project / "brief"), None, None)
    assert r2["written"]["links_new"] == 0 and r2["written"]["shapes_new"] == 0
    # library under base-2026-10-13 with the project's overlay
    rs = SRC.with_overlay("base-2026-10-13", project / "overlay.json")
    assert rs.startswith("base-2026-10-13+")
    lib = LIB.library(bid, ver, rs, measure=True)
    assert lib["ruleset"]["id"] == rs and lib["counts"]["interiors"] > 0
    assert tree_sha256(config.resolve_home().path / "archive") == archive_before


def test_new_brief_refuses_a_second_derivation_from_other_subdivisions(project, in_own_home):
    """DR3: a brief version derived once is not derived again from other subdivisions (a change is a new version)."""
    from stc.briefs import shapes as SHP
    other = project / "changed"
    other.mkdir(exist_ok=True)
    shutil.copyfile(project / "brief" / "brief.json", other / "brief.json")
    s = json.loads((project / "brief" / "subdivisions.json").read_text(encoding="utf-8"))
    s["what"] = s.get("what", "") + " (changed)"
    (other / "subdivisions.json").write_text(json.dumps(s), encoding="utf-8")
    with pytest.raises(SHP.ShapesError, match="DR3"):
        SHP.run(str(other), None, None)


def test_to_archive_refuses_an_unregistered_brief(project, in_own_home):
    from stc.briefs import shapes as SHP
    bid = json.loads((project / "brief" / "brief.json").read_text(encoding="utf-8"))["id"]
    with pytest.raises(SHP.ShapesError, match="content id"):
        SHP.to_archive(bid, "v1.0", None, write=False)
