"""A project made empty again from its kept start (`start_state`; 2026-12-23).

1. `test_start_over`: a project with a building, its criteria and settings is kept as a start; after a floor plan, a changed
   building, changed criteria and settings and a used chat, starting over gives a new folder beside it with the kept building,
   criteria and settings, no floor plan, an empty chat and a new id; the old folder keeps its design and leaves the list;
   the new one can be started over again; asked again for the old one, the project that follows it is named.
2. `test_what_can_be_kept`: not a project a floor plan was chosen in, not one without a building; a project without a kept
   start is refused, in German by its code.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import project as PJ
from stc_studio import start_state as SS

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import call, ok   # noqa: E402

ROOT = config.resolve_home().path


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def root(tmp_path, monkeypatch):
    r = tmp_path / "projects"
    r.mkdir()
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(r))
    return r


BUILDING = {"shapes": [], "supportPoints": [], "program": {"floors": 3}}


def _start(name="fair 1 start"):
    p = Path(ok("project_new", {"name": "1 House · Start", "folder": name})["folder"])
    PJ.set_building(p, BUILDING)
    return p


def _files(p: Path) -> dict:
    return {str(f.relative_to(p)): f.read_bytes() for f in p.rglob("*") if f.is_file()}


def _use(p: Path):
    """What a visitor leaves behind: another building, criteria, settings and a chat, and a floor plan in the list."""
    PJ.set_building(p, dict(BUILDING, program={"floors": 5}))
    (p / "brief" / "criteria.md").write_text("changed\n", encoding="utf-8")
    PJ.write_json(p / "pipeline.json", {"changed": True})
    PJ.write_json(p / "chat" / "chat.json", {"format": "x", "turns": [{"n": 1, "state": "done"}]})
    doc = PJ.load(p)
    PJ.write_json(p / "project.json", dict(doc, subdivisions=[{"id": "S1", "key": "G1", "building": "B1"}], next={"job": 7}))


def test_start_over(root):
    p = _start()
    assert ok("project_open", {"folder": str(p)})["can_start_over"] is False
    SS.keep(p)
    opened = ok("project_open", {"folder": str(p)})
    assert opened["can_start_over"] is True
    criteria = (p / "brief" / "criteria.md").read_bytes()
    _use(p)
    before = _files(p)
    r = ok("project_start_over", {"folder": str(p)})
    new = Path(r["folder"])
    assert new == root / "fair 1 start 2" and r["from"] == str(p)
    doc = PJ.load(new)
    assert doc["name"] == "1 House · Start" and doc["id"] != opened["project"]["id"]
    assert doc["buildings"][0]["building"] == BUILDING and doc["subdivisions"] == [] and doc["next"]["job"] == 1
    assert (new / "brief" / "criteria.md").read_bytes() == criteria and not (new / "pipeline.json").exists()
    assert json.loads((new / "chat" / "chat.json").read_text(encoding="utf-8"))["turns"] == []
    # the one it came from: every file as it was but the mark in project.json, and off the list
    after = _files(p)
    assert {k for k in after if after[k] != before.get(k)} == {"project.json"} and set(after) == set(before)
    assert PJ.load(p)["started_over"]["into"] == new.name
    assert [x["folder"] for x in PJ.list_projects()["projects"]] == [str(new)]
    assert PJ.list_projects()["projects"][0]["start"] is True      # the start window lists it first
    # again, and again for the first one: never two empty projects of one start in the list
    third = Path(ok("project_start_over", {"folder": str(new)})["folder"])
    assert third.name == "fair 1 start 3" and SS.has(third)
    assert ok("project_start_over", {"folder": str(p)})["folder"] == str(third)
    assert [x["folder"] for x in PJ.list_projects()["projects"]] == [str(third)]
    assert not list(root.glob("*.new"))


def test_what_can_be_kept(root):
    p = _start("used")
    _use(p)
    with pytest.raises(PJ.ProjectError, match="was run already"):
        SS.keep(p)
    bare = Path(ok("project_new", {"name": "Bare"})["folder"])
    with pytest.raises(PJ.ProjectError, match="no building yet"):
        SS.keep(bare)
    st, err = call("project_start_over", {"folder": str(bare)})
    assert st == 400 and err["error"] == "this project has no start to go back to"
    assert not [d for d in root.iterdir() if d.name not in ("used", "Bare")]
