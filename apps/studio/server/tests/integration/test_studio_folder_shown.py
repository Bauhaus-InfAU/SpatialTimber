"""A project's folder never reaches the page as the machine's full path (which carries a user name): the refusals of
the project routes name it from the projects folder on, or by its last name when it lies elsewhere; the route the
project dialog reads still hands the projects folder itself, and a folder typed as a name lies under it.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import folders as F

ROOT = config.resolve_home().path


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def test_shown_folder(tmp_path, monkeypatch):
    root = tmp_path / "home of someone" / "projects"
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(root))
    assert F.shown_folder(root / "my project") == str(Path("projects") / "my project")
    assert F.shown_folder(str(root / "a" / "subdivisions" / "S2")) == str(Path("projects") / "a" / "subdivisions" / "S2")
    assert F.shown_folder(root) == "projects"
    assert F.shown_folder(tmp_path / "elsewhere" / "house") == "house"       # outside the projects folder: the last name only
    for p in (root / "my project", root, tmp_path / "elsewhere" / "house"):
        assert str(tmp_path) not in F.shown_folder(p)


def test_a_typed_name_lies_under_the_projects_folder_and_the_routes_hand_the_root(tmp_path, monkeypatch):
    root = tmp_path / "projects"
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(root))
    st, r = call("project_new", {"name": "One", "folder": "typed name"})
    assert st == 200 and Path(r["folder"]) == (root / "typed name").resolve()      # the page still gets the real path
    st, r = call("project_new", {"name": "Two", "folder": str(Path("deep") / "two")})
    assert st == 200 and Path(r["folder"]) == (root / "deep" / "two").resolve()
    st, r = call("project_open", {"folder": "typed name"})
    assert st == 200 and r["project"]["name"] == "One"
    st, lst = call("projects", method="GET")
    assert st == 200 and Path(lst["root"]) == root and [x["name"] for x in lst["projects"]] == ["One"]
    st, inf = call("info", method="GET")
    assert st == 200 and Path(inf["projects_root"]) == root


def test_the_refusals_name_no_full_path(tmp_path, monkeypatch):
    root = tmp_path / "projects"
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(root))
    here = str(tmp_path)
    shown = str(Path("projects") / "mine")
    assert call("project_new", {"name": "Mine", "folder": "mine"})[0] == 200
    st, r = call("project_new", {"name": "Again", "folder": "mine"})
    assert st == 400 and r["error"].startswith(f"{shown} already holds a project ('Mine')") and here not in r["error"]
    assert r["error_code"]["code"] == "refuse.project.folder_has" and r["error_code"]["params"]["dir"] == shown
    (root / "full").mkdir()
    (root / "full" / "x.txt").write_text("x")
    st, r = call("project_new", {"name": "Full", "folder": str(root / "full")})
    assert st == 400 and r["error"].startswith(str(Path("projects") / "full") + " is not empty") and here not in r["error"]
    st, r = call("project_open", {"folder": str(root / "full")})
    assert st == 400 and r["error"] == str(Path("projects") / "full") + " holds no studio project" and here not in json.dumps(r["error_code"])
    away = tmp_path / "away" / "house"       # a full path the user typed, outside the projects folder
    away.mkdir(parents=True)
    (away / "x.txt").write_text("x")
    st, r = call("project_new", {"name": "Away", "folder": str(away)})
    assert st == 400 and r["error"].startswith("house is not empty") and here not in r["error"]
    st, r = call("project_open", {"folder": str(away)})
    assert st == 400 and r["error"] == "house holds no studio project"
    st, r = call("project_new", {"name": "Old", "folder": "fresh", "from_studio": str(away)})
    assert st == 400 and r["error"] == "house holds no project of the current studio"
    inside = config.library_root() / "scratch" / "studio_proj"
    st, r = call("project_new", {"name": "In the repo", "folder": str(inside)})
    assert st == 400 and "inside the repository" in r["error"] and str(config.library_root()) not in r["error"]
    assert r["error"].startswith("studio_proj lies inside the repository ")


def test_a_link_with_the_folder_from_the_projects_folder_on_opens_the_upload(tmp_path, monkeypatch):
    """The page's Open link of an upload names the project from the projects folder on (web/src/studio/folderShown.ts
    `linkFolder`), so the machine's path is not in the address bar: the route reads it under the projects folder."""
    import base64
    import time
    root = tmp_path / "home of someone" / "projects"
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(root))
    name = str(Path("deep") / "two")
    st, r = call("project_new", {"name": "Two", "folder": name})
    assert st == 200
    st, r = call("upload_add", {"folder": r["folder"], "name": "note.md", "data": base64.b64encode(b"# A note\n\nwords\n").decode()})
    assert st == 200, r
    uid = r["upload"]["id"]
    for _ in range(100):
        st, lst = call("uploads", {"folder": name})
        u = next(x for x in lst["uploads"] if x["id"] == uid)
        if u["status"] != "reading":
            break
        time.sleep(0.1)
    assert u["status"] == "ready" and "text.md" in u["files"], u
    st, ctype, data = A.call_route("GET", "/api/studio/upload_file", {"folder": name, "id": uid, "path": "text.md"}, None)
    assert st == 200 and b"A note" in data
    full = A.call_route("GET", "/api/studio/upload_file", {"folder": str(root / "deep" / "two"), "id": uid, "path": "text.md"}, None)
    assert full[0] == 200 and full[2] == data                      # the full path still opens it (a project elsewhere)
