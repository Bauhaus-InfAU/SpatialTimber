"""T015: where a new brief's shapes and links live, in a home of its own (tmp): the rebuildable cache for a brief the
archive does not hold, the archive only through `to_archive` for a registered brief (dry run first), and each key in
exactly one place afterwards. Uses the small brief of tests/integration/data/t015_brief/ (an empty archive: no drawing
fits any shape, which the report lists)."""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parent.parent / "integration" / "data" / "t015_brief"


@pytest.fixture()
def home(tmp_path):
    (tmp_path / "home" / "archive" / "tables").mkdir(parents=True)
    (tmp_path / "home" / "briefs").mkdir()
    proj = tmp_path / "project" / "brief"
    proj.mkdir(parents=True)
    for f in ("brief.json", "subdivisions.json"):
        shutil.copyfile(DATA / f, proj / f)
    return tmp_path / "home", proj


def _lines(p: Path) -> list:
    return [json.loads(x) for x in p.read_bytes().splitlines() if x.strip()] if p.exists() else []


def test_unregistered_brief_goes_to_the_cache_only(home):
    from stc.briefs import shapes as SHP
    h, proj = home
    r = SHP.run(str(proj), None, h)
    bid = r["brief"]
    assert r["registered"] is False and r["where"] == "rebuildable cache"
    assert r["written"]["links_new"] == r["counts"]["links"] == 6
    assert r["written"]["shapes_new"] == r["counts"]["shapes"]
    assert [x["record"] for x in r["no_fitting_drawing"]] == [f"C{k:03d}" for k in range(1, 7)]   # an empty archive
    assert not list((h / "archive").rglob("*.json*"))                                            # nothing in the archive
    assert len([l for l in _lines(h / "cache" / SHP.LINKS) if l["brief"] == bid]) == 6
    assert (h / "cache" / "briefs" / f"{bid}@v1.0" / "derived.json").is_file()
    assert SHP.built_subdivisions(h, bid, "v1.0") == set(r["built"])
    rec = json.loads((h / "cache" / "briefs" / f"{bid}@v1.0" / "derived.json").read_bytes())
    assert rec["project"]["name"] == "project"                 # the folder holding the brief folder (the first derivation)
    # the cache is rebuildable: ensure derives again after the brief's cache folder is deleted
    shutil.rmtree(h / "cache" / "briefs")
    with pytest.raises(SHP.ShapesError):
        SHP.ensure(bid, None, h)                      # an unregistered brief is found by its id only while cached
    got = SHP.ensure(str(proj), None, h)
    assert got["derived"]["brief"] == bid
    with pytest.raises(SHP.ShapesError, match="content id"):
        SHP.to_archive(bid, "v1.0", h)


def test_registered_brief_to_archive_dry_run_then_write(home):
    from stc.briefs import shapes as SHP
    from stc.briefs import store as BST
    h, proj = home
    BST.register(proj, brief_id="T015-TEST", home=h)
    r = SHP.run("T015-TEST", None, h)
    assert r["registered"] is True and r["written"]["links_new"] == 6
    arch_links = h / "archive" / SHP.LINKS
    dry = SHP.to_archive("T015-TEST", "v1.0", h)
    assert dry["write"] is False and dry["links"] == 6 and dry["shapes"] == r["counts"]["shapes"]
    assert not arch_links.exists()                                                     # a dry run writes nothing
    done = SHP.to_archive("T015-TEST", "v1.0", h, write=True)
    assert done["written"] is True
    assert len(_lines(arch_links)) == 6
    assert [l for l in _lines(h / "cache" / SHP.LINKS) if l["brief"] == "T015-TEST"] == []     # each key in one place
    assert not list((h / "cache" / "shapes").rglob("*.json"))
    assert len(list((h / "archive" / "shapes").rglob("*.json"))) == r["counts"]["shapes"]
    # now the archive holds the brief: the command compares and writes nothing; the cache refuses it
    again = SHP.run("T015-TEST", None, h)
    assert again["archive"]["links_equal"] == again["archive"]["links_archive"] == 6 and "written" not in again
    d = SHP.derive(*SHP._load_pair(SHP.find("T015-TEST", None, h)))
    with pytest.raises(SHP.ShapesError, match="committed archive holds"):
        SHP.store(d, SHP.find("T015-TEST", None, h), h)
