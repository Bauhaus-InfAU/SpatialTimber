"""The server core (T018, H043; `DESIGN.md` sections 1, 6, 7): the project folder, the
subdivisions chosen from the T2-core test building's export (read only) and switched, the apartment briefs and their outline keys,
a new project from a project of the current studio, the one brief (every panel edit, hand edits, ids, reset, changes as
lines and their application with a conflict), the comments, and the routes through `stc.serve.app`.

No agent is started here (the chat is `test_studio_chat.py`). Projects are made in temporary folders.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

import stc
from stc import config
from stc_studio import app as A
from stc_studio import brief as BR
from stc_studio import canvas as CV
from stc_studio import project as PJ

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
MASTER = config.library_root() / "floorplan-designer" / "design"
EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"   # neutral test building (R4)
WP1_ROUTES = ("GET info", "GET projects", "POST project_new", "POST project_open", "POST project_building", "POST building_new",
              "POST subdivision_choose", "POST subdivision_open", "POST brief_read", "POST brief_edit", "POST brief_reset",
              "POST chat_state", "POST chat_send", "POST chat_stop", "POST chat_new", "POST option_choose",
              "GET card_picture", "POST comments", "POST comment_add", "POST comment_edit", "POST comment_archive")
BUILDING = {"shapes": [{"id": "c1", "kind": "contour", "name": "Contour 1",
                        "points": [{"x": 0, "y": 0}, {"x": 40, "y": 0}, {"x": 40, "y": 13.75}, {"x": 0, "y": 13.75}]}],
            "supportPoints": [], "types": [{"id": "t3", "name": "3r", "share": 40, "targetArea": 75}],
            "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5}, "diversifyFloors": False}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None, **kw):
    st, r = call(path, body, **kw)
    assert st == 200, r
    return r


def chosen(d: dict, i: int) -> tuple[dict, dict]:
    """Option i of the export as the page's chosen subdivision and its app export (one option)."""
    o = d["options"][i]
    sub = {"key": f"G{o['combo'] + 1}-{o['rank'] + 1}", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"),
           "selection": {"combo": o["combo"], "floors": []}, "floors": o["floors"], "supports": o.get("supports"),
           "generator": {"commit": None}, "chosenAt": "2026-10-18T10:00:00.000Z"}
    return sub, dict(d, options=[o], plans=[], current=None)


@pytest.fixture(scope="module")
def t2core():
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    s0, d0 = chosen(d, 0)
    s1, d1 = chosen(d, 1)
    assert s0["key"] != s1["key"]
    return {"s0": s0, "d0": d0, "s1": s1, "d1": d1}


def tree_hashes(folder: Path) -> dict:
    return {f.relative_to(folder).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted(folder.rglob("*")) if f.is_file()}


def new_project(tmp_path, name="Test") -> Path:
    r = ok("project_new", {"name": name, "folder": str(tmp_path / "proj")})
    return Path(r["folder"])


# ------------------------------------------------------------------------------------------------- the project --

def test_new_project_layout_and_list(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(tmp_path / "root"))
    r = ok("project_new", {"name": "Courtyard house: test"})
    p = Path(r["folder"])
    assert r["subdivision"] is None and ok("project_open", {"folder": str(p)})["subdivision"] is None
    assert p.parent == (tmp_path / "root").resolve() and p.name == "Courtyard house_ test"
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    assert doc["format"] == "stc-studio-project@2" and doc["version"] == 1 and doc["id"].startswith("p-")
    assert doc["subdivisions"] == [] and doc["current"] is None
    # one version of the building, B1, not fixed (AP18); the fields of one building are gone
    assert [(v["id"], v["from"], v["building"]) for v in doc["buildings"]] == [("B1", None, None)]
    assert "building" not in doc and "building_locked" not in doc and PJ.fixed(doc, "B1") is False
    assert PJ.draft(doc)["id"] == "B1" and r["buildings"] == [dict(doc["buildings"][0], fixed=False, subdivisions=[])]
    assert doc["next"] == {"job": 1, "comment": 1, "card": 1} and set(doc["generator"]) == {"repo", "commit"}
    for f in ("criteria", "goals", "strategies", "measures"):
        assert (p / "brief" / f"{f}.md").read_bytes() == (MASTER / f"{f}.md").read_bytes()
    o = p / "orchestrator"
    assert "log.md" in (o / "CLAUDE.md").read_text(encoding="utf-8") and (o / "log.md").is_file()
    for d in ("notes", "outbox/done", "view"):
        assert (o / d).is_dir()
    settings = json.loads((p / "desk-tools" / "settings.json").read_text(encoding="utf-8"))
    assert Path(settings["python"]) == Path(sys.executable) and settings["timeout_s"] > 0
    # isolated, and the server's own code first on sys.path (H110: `-I -m` found the main checkout's code)
    assert settings["src"].split(__import__("os").pathsep) == list(dict.fromkeys([str(Path(__import__("stc_studio").__file__).resolve().parents[1]), str(Path(stc.__file__).resolve().parents[1])]))
    wrapper = (p / "desk-tools" / "studio.py").read_text(encoding="utf-8")
    assert '"-I", "-c", BOOT, S["src"], "stc_studio.desk"' in wrapper
    assert json.loads((p / "canvas" / "comments.json").read_text(encoding="utf-8"))["comments"] == []
    assert json.loads((p / "chat" / "chat.json").read_text(encoding="utf-8"))["turns"] == []
    lst = ok("projects", method="GET")
    assert [Path(x["folder"]).resolve() for x in lst["projects"]] == [p] and lst["projects"][0]["name"] == "Courtyard house: test"
    # the counters
    assert PJ.next_id(p, "comment") == "C1" and PJ.next_id(p, "comment") == "C2" and PJ.next_id(p, "job") == "J1"


def test_refusals(tmp_path):
    p = new_project(tmp_path)
    st, r = call("project_new", {"name": "Again", "folder": str(p)})
    assert st == 400 and "already holds a project" in r["error"]
    st, r = call("project_new", {"name": "In the repo", "folder": str(config.library_root() / "scratch" / "studio_proj")})
    assert st == 400 and "inside the repository" in r["error"]
    other = tmp_path / "other"
    other.mkdir()
    (other / "x.txt").write_text("x")
    st, r = call("project_new", {"name": "Foreign", "folder": str(other)})
    assert st == 400 and "not empty" in r["error"]
    st, r = call("project_new", {"name": "  ", "folder": str(tmp_path / "n")})
    assert st == 400 and "name" in r["error"]
    st, r = call("project_open", {"folder": str(other)})
    assert st == 400 and "no studio project" in r["error"]
    old = tmp_path / "old"
    old.mkdir()
    (old / "project.json").write_text(json.dumps({"format": "stc-studio-project", "id": "p-old"}), encoding="utf-8")
    st, r = call("project_open", {"folder": str(old)})
    assert st == 400 and "current studio" in r["error"]
    st, r = call("brief_read", {"folder": str(old)})
    assert st == 400


def test_building_subdivisions_and_briefs(tmp_path, t2core):
    from stc.floorplan.apartment_briefs import apartment_briefs
    p = new_project(tmp_path)
    assert ok("project_building", {"folder": str(p), "building": BUILDING})["version"] == "B1"
    assert PJ.versions(PJ.load(p))[0]["building"] == BUILDING
    st, r = call("project_building", {"folder": str(p), "building": "no"})
    assert st == 400
    ids = {f"{fl['floor']}/{u['id']}": f"F{fl['floor'] + 1}-{i + 1:02d}"
           for fl in t2core["s0"]["floors"] for i, u in enumerate(fl["units"])}   # the page's idMap
    r = ok("subdivision_choose", {"folder": str(p), "subdivision": t2core["s0"], "doc": t2core["d0"], "ids": ids})
    n0 = sum(len(f["units"]) for f in t2core["s0"]["floors"])
    assert r["id"] == "S1" and r["current"] == "S1" and len(r["apartments"]) == n0 == 19   # T2-core option 0 (stc/tests/fixtures/T2-core/export.json)
    assert r["apartments"][0] == {"id": "F1-01", "floor": 0, "unitId": t2core["s0"]["floors"][0]["units"][0]["id"],
                                  "typeName": t2core["s0"]["floors"][0]["units"][0]["typeName"],
                                  "area": t2core["s0"]["floors"][0]["units"][0]["area"], "plannedAs": None}
    assert PJ.current(p) == "S1" and [a["id"] for a in PJ.apartments(p, "S1")] == [a["id"] for a in r["apartments"]]
    # the briefs: today's derivation, id S1-<apt>, no message
    ref = apartment_briefs(t2core["d0"], ids, PJ.load(p)["id"])["briefs"]
    keys, parts = set(), set()
    for a in r["apartments"]:
        b = PJ.apartment_brief(p, "S1", a["id"])
        assert b["id"] == f"S1-{a['id']}" and "message" not in b
        assert {k: v for k, v in b.items() if k != "id"} == {k: v for k, v in ref[a["id"]].items() if k not in ("id", "message")}
        k = PJ.outline_key(b)
        assert re.fullmatch(r"[0-9a-f]{16}", k)
        keys.add(k)
        parts.add(json.dumps([b["outline"]["rows"], b["edges"], b["entrance_wall"], b["extra"]["canonical_frame"]["value"]], sort_keys=True))
    assert len(keys) == len(parts) > 1, "one outline key per distinct outline (rows, edges, entrance wall, frame)"
    b = PJ.apartment_brief(p, "S1", "F1-01")
    changed = json.loads(json.dumps(b))
    changed["outline"]["rows"][0] = "#" * len(changed["outline"]["rows"][0])
    assert PJ.outline_key(changed) != PJ.outline_key(b) and PJ.outline_key(dict(b, message="x")) == PJ.outline_key(b)
    sub = json.loads((p / "subdivisions" / "S1" / "subdivision.json").read_text(encoding="utf-8"))
    assert sub["key"] == t2core["s0"]["key"] and sub["from"] is None and sub["floors"] == t2core["s0"]["floors"]
    # the building is locked now
    st, r2 = call("project_building", {"folder": str(p), "building": BUILDING})
    assert st == 400 and "fixed" in r2["error"]
    # a second subdivision, then back to the first (chosen again: the same S1), then open S2
    r = ok("subdivision_choose", {"folder": str(p), "subdivision": t2core["s1"], "doc": t2core["d1"]})
    assert r["id"] == "S2" and PJ.current(p) == "S2" and PJ.apartment_brief(p, "S2", "F1-01")["id"] == "S2-F1-01"
    r = ok("subdivision_choose", {"folder": str(p), "subdivision": t2core["s0"], "doc": t2core["d0"], "ids": ids})
    assert r["id"] == "S1" and r["again"] is True and PJ.current(p) == "S1"
    # opening a subdivision or the project sends the current subdivision's drawing (subdivision.json)
    so = ok("subdivision_open", {"folder": str(p), "id": "S2"})
    assert so["current"] == "S2" and so["subdivision"] == PJ.subdivision(p, "S2")
    assert so["subdivision"]["id"] == "S2" and so["subdivision"]["key"] == t2core["s1"]["key"] and so["subdivision"]["floors"] == t2core["s1"]["floors"]
    assert len(so["subdivision"]["apartments"]) == sum(len(f["units"]) for f in t2core["s1"]["floors"])
    st, r = call("subdivision_open", {"folder": str(p), "id": "S9"})
    assert st == 400
    op = ok("project_open", {"folder": str(p)})
    assert op["current"] == "S2" and [s["id"] for s in op["subdivisions"]] == ["S1", "S2"]
    assert op["subdivision"] == PJ.subdivision(p, "S2")
    ok("subdivision_open", {"folder": str(p), "id": "S1"})
    assert ok("project_open", {"folder": str(p)})["subdivision"]["key"] == t2core["s0"]["key"]
    ok("subdivision_open", {"folder": str(p), "id": "S2"})
    assert [s["apartments"] for s in op["subdivisions"]] == [n0, sum(len(f["units"]) for f in t2core["s1"]["floors"])] and [s["accepted"] for s in op["subdivisions"]] == [0, 0]
    # an accepted design (state.json, written by the accept routes) is counted
    PJ.write_json(p / "subdivisions" / "S1" / "state.json", {"format": "stc-studio-state@1", "apartments": {
        "F1-01": {"accepted": {"proposal": "J7/F1-01/A", "at": "x", "outline_key": PJ.outline_key(b)}, "history": [], "edits": []}}})
    assert ok("project_open", {"folder": str(p)})["subdivisions"][0]["accepted"] == 1
    assert PJ.accepted_of(p, "S1") == {"F1-01": "J7/F1-01/A"}


# --------------------------------------------------------------------------------------------------- the brief --

def item(view, file, iid):
    return next(b for b in view["files"][file]["blocks"] if b["kind"] == "item" and b["id"] == iid)


def master_first(file):
    return BR.BF.items(BR.BF.parse_file((MASTER / f"{file}.md").read_text(encoding="utf-8"), file))[0]["id"]


def test_brief_panel_hand_edits_and_reset(tmp_path):
    p = new_project(tmp_path)
    d = p / "brief"
    v = ok("brief_read", {"folder": str(p)})
    assert v["exists"] and v["ids_given"] == [] and v["chat_running"] is False and v["missing"] == []
    # the master's minimums inside the walls (AP50: the centre-line numbers less the wall allowance, 14.68 m2 for 16); since
    # IN27 they stand in the table Room types (a paragraph of the panel), no longer in bold in the line min-room-area
    assert item(v, "criteria", "min-room-area")["origin"] == "master" and not any("b" in s for s in item(v, "criteria", "min-room-area")["segments"])
    table = next(b["text"] for b in v["files"]["criteria"]["blocks"] if b["kind"] == "para" and "<!-- id: type-living-room -->" in b["text"])
    assert "| Living room <!-- id: type-living-room --> | [x] | - | 1 | 1 | 1 | 1 | 14.68 | 2.35 |" in table
    assert ok("brief_read", {"folder": str(p), "stamp": v["stamp"]}) == {"same": True, "stamp": v["stamp"]}
    # a hand edit: a line typed without an id, a sentence changed; it is seen and gets an id
    crit = (d / "criteria.md").read_text(encoding="utf-8")
    crit = crit.replace("## Light\n\n", "## Light\n\n- [x] Every bedroom gets morning sun, at least **2 h** a day.\n", 1)
    # the sentence since T021's shortening (2026-11-22); before: "Every room is one piece."
    crit2 = crit.replace("The floor of every room is one connected area;", "The floor of every room is one single connected area;", 1)
    assert crit2 != crit
    crit = crit2
    (d / "criteria.md").write_bytes(crit.encode("utf-8"))
    v2 = ok("brief_read", {"folder": str(p), "stamp": v["stamp"]})
    assert v2.get("same") is None and v2["stamp"] != v["stamp"]
    assert v2["ids_given"] == ["criteria:bedroom-gets-morning"]
    assert item(v2, "criteria", "bedroom-gets-morning")["origin"] == "own" and item(v2, "criteria", "room-one-piece")["origin"] == "changed"
    assert (d / "criteria.md").read_text(encoding="utf-8").replace(" <!-- id: bedroom-gets-morning -->", "") == crit
    # every op
    r = ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": "max-room-area", "ticked": True})
    assert item(r["brief"], "criteria", "max-room-area")["ticked"] is True
    # a number in bold: the maximum hall width's since IN27 (before: min-room-width, 2.35 m to 2.75 m, now in the table)
    r = ok("brief_edit", {"folder": str(p), "op": "bold", "file": "criteria", "id": "max-hall-width", "index": 0, "value": "2 m"})
    assert r["done"]["old"] == "1.725 m"
    r = ok("brief_edit", {"folder": str(p), "op": "text", "file": "criteria", "id": "room-one-piece", "text": "Every room is one piece of at least 4 m2."})
    assert item(r["brief"], "criteria", "room-one-piece")["text"] == "Every room is one piece of at least **4 m2**."
    r = ok("brief_edit", {"folder": str(p), "op": "add", "file": "goals", "text": "The 3-room apartments of floor 2 face the courtyard."})
    nid = r["done"]["id"]
    assert item(r["brief"], "goals", nid)["origin"] == "own" and {"b": "3"} in item(r["brief"], "goals", nid)["segments"]
    sid = master_first("strategies")
    r = ok("brief_edit", {"folder": str(p), "op": "remove", "file": "strategies", "id": sid})
    assert all(b.get("id") != sid for b in r["brief"]["files"]["strategies"]["blocks"])
    for body in ({"op": "tick", "file": "criteria", "id": "nope", "ticked": True},
                 {"op": "bold", "file": "criteria", "id": "max-hall-width", "index": 0, "value": "**1**"},
                 {"op": "bold", "file": "criteria", "id": "max-hall-width", "index": 9, "value": "1"},
                 {"op": "bold", "file": "criteria", "id": "min-room-area", "index": 0, "value": "1"},   # no number since IN27
                 {"op": "tick", "file": "other", "id": "x", "ticked": True},
                 {"op": "add", "file": "criteria", "text": "two\nlines"},
                 {"op": "message", "text": "no message any more"}):
        st, r = call("brief_edit", dict(body, folder=str(p)))
        assert st == 400, (body, r)
    # reset of one file, then of all: from the master, the old files kept in .history/
    r = ok("brief_reset", {"folder": str(p), "files": ["goals"]})
    kept = Path(r["done"]["kept"])
    assert kept.parent == d / ".history" and nid in (kept / "goals.md").read_text(encoding="utf-8")
    assert (d / "goals.md").read_bytes() == (MASTER / "goals.md").read_bytes()
    assert (d / "criteria.md").read_bytes() != (MASTER / "criteria.md").read_bytes()
    r = ok("brief_reset", {"folder": str(p)})
    for f in ("criteria", "goals", "strategies", "measures"):
        assert (d / f"{f}.md").read_bytes() == (MASTER / f"{f}.md").read_bytes()
    assert len(list((d / ".history").iterdir())) == 2
    st, r = call("brief_reset", {"folder": str(p), "files": ["nope"]})
    assert st == 400


def test_changed_lines_and_their_application_with_a_conflict(tmp_path):
    p = new_project(tmp_path)
    start = BR.snapshot(p)
    assert sorted(start) == ["criteria.md", "goals.md", "measures.md", "strategies.md"]
    # a brief job's folder: its own copy of the four files, changed
    job = tmp_path / "job_brief"
    job.mkdir()
    for n, t in start.items():
        (job / n).write_bytes(t.encode("utf-8"))
    g0 = master_first("goals")
    crit = start["criteria.md"].replace("- [ ] **Maximum room areas.** No room is larger", "- [x] **Maximum room areas.** No room is larger", 1)
    assert crit != start["criteria.md"]
    # a number of a line: the maximum hall width's since IN27 (before: min-room-width's square of 2.35 m by 2.35 m to 2.75 m,
    # now in the table)
    crit2 = crit.replace("A hall is at most **1.725 m** wide.", "A hall is at most **2 m** wide.", 1)
    assert crit2 != crit
    crit = crit2
    crit = crit.replace("## Light\n\n", "## Light\n\n- [x] Every bedroom gets morning sun for at least **2 h**. <!-- id: morning-sun-bedroom -->\n", 1)
    (job / "criteria.md").write_bytes(crit.encode("utf-8"))
    goals = "".join(ln for ln in start["goals.md"].splitlines(keepends=True) if f"<!-- id: {g0} -->" not in ln)
    (job / "goals.md").write_bytes(goals.encode("utf-8"))
    changes = BR.diff_lines(start, BR.snapshot_dir(job))
    kinds = {(c["file"], c["id"], c["change"]) for c in changes}
    assert ("criteria", "max-room-area", "ticked") in kinds and ("criteria", "max-hall-width", "number") in kinds
    assert ("criteria", "morning-sun-bedroom", "added") in kinds and ("goals", g0, "removed") in kinds
    added = next(c for c in changes if c["change"] == "added")
    assert added["section"] == "Light" and added["before"] is None and added["after"].startswith("Every bedroom gets morning sun")
    num = next(c for c in changes if c["change"] == "number")
    assert "**1.725 m**" in num["before"] and "**2 m**" in num["after"]
    assert "max-hall-width 1.725 m" in BR.describe(changes) and "-> 2 m" in BR.describe(changes)
    # meanwhile the architect changed the hall width themselves: that line is a conflict, the others apply
    ok("brief_edit", {"folder": str(p), "op": "bold", "file": "criteria", "id": "max-hall-width", "index": 0, "value": "3 m"})
    r = BR.apply_changes(p, changes)
    assert [(c["id"], c["change"]) for c in r["conflicts"]] == [("max-hall-width", "number")]
    assert r["conflicts"][0]["why"] == "the line was changed since the job started"
    assert {(c["id"], c["change"]) for c in r["applied"]} == {("max-room-area", "ticked"), ("morning-sun-bedroom", "added"),
                                                               (g0, "removed")}
    v = ok("brief_read", {"folder": str(p)})
    assert item(v, "criteria", "max-room-area")["ticked"] and item(v, "criteria", "morning-sun-bedroom")["ticked"]
    assert "**3 m**" in item(v, "criteria", "max-hall-width")["text"] and all(b.get("id") != g0 for b in v["files"]["goals"]["blocks"])
    kept = Path(r["kept"])
    assert kept.parent == p / "brief" / ".history" and sorted(x.name for x in kept.iterdir()) == ["criteria.md", "goals.md"]
    # applied again: the tick holds already (the line's text is still the starting text), every other line is a
    # conflict now, and nothing changes on disk (no history either)
    before = BR.snapshot(p)
    r = BR.apply_changes(p, changes)
    assert [(c["id"], c["change"]) for c in r["applied"]] == [("max-room-area", "ticked")]
    assert len(r["conflicts"]) == len(changes) - 1 and BR.snapshot(p) == before and r["kept"] is None
    with pytest.raises(ValueError):
        BR.apply_changes(p, [{"file": "criteria", "id": "x", "change": "exploded"}])


# ------------------------------------------------------------------------------------------------- the comments --

def test_comments(tmp_path, t2core):
    p = new_project(tmp_path)
    st, r = call("comment_add", {"folder": str(p), "text": "Before any subdivision", "anchor": {"x": 1.0, "y": 2.0, "floor": 0}})
    assert st == 200 and r["comment"]["subdivision"] is None
    ok("subdivision_choose", {"folder": str(p), "subdivision": t2core["s0"], "doc": t2core["d0"]})
    c = ok("comment_add", {"folder": str(p), "text": "too narrow at the entrance",
                           "anchor": {"x": 3.1, "y": 4.2, "floor": 0, "apartment": "F1-01", "room": {"key": "r2", "name": "living room"},
                                      "design": "J7/F1-01/A"}})["comment"]
    assert c["id"] == "C2" and c["status"] == "open" and c["subdivision"] == "S1" and c["sent_in"] == []
    assert c["anchor"]["outline_key"] == PJ.outline_key(PJ.apartment_brief(p, "S1", "F1-01"))
    c3 = ok("comment_add", {"folder": str(p), "text": "keep this wall", "anchor": {"x": 9.0, "y": 1.0, "floor": 1, "apartment": "F2-01",
                                                                                 "room": None, "design": "J5/F2-01/A"}})["comment"]
    c4 = ok("comment_add", {"folder": str(p), "text": "a loggia here", "anchor": {"x": 3.0, "y": 4.0, "floor": 0, "apartment": "F1-01",
                                                                                "room": None, "design": "J8/F1-01/B"}})["comment"]
    for body in ({"text": "  ", "anchor": {"x": 1, "y": 1}}, {"text": "x", "anchor": {"apartment": "F9-99"}},
                 {"text": "x", "anchor": "here"}, {"text": "x", "anchor": {"x": "a"}}):
        st, r = call("comment_add", dict(body, folder=str(p)))
        assert st == 400, body
    assert ok("comment_edit", {"folder": str(p), "id": "C2", "text": "too narrow at the door"})["comment"]["text"] == "too narrow at the door"
    assert ok("comment_archive", {"folder": str(p), "id": c3["id"]})["comment"]["status"] == "archived"
    assert [x["id"] for x in ok("comments", {"folder": str(p)})["comments"]] == ["C2", "C4"]
    assert [x["id"] for x in ok("comments", {"folder": str(p), "archived": True})["comments"]] == ["C2", "C3", "C4"]
    st, r = call("comment_edit", {"folder": str(p), "id": "C99", "text": "x"})
    assert st == 400
    # used by a job (idempotent), outdated when the accepted design of its apartment changes
    assert CV.mark_used(p, ["C2"], "J9") == ["C2"] and CV.mark_used(p, ["C2"], "J9") == []
    used = CV.get(p, "C2")
    assert used["status"] == "used" and used["used_by"] == "J9" and used["archived"] and used["why"] == "used by J9"
    assert CV.outdate(p, "S1", "F1-01", "J8/F1-01/B") == ["C4"]
    assert CV.get(p, "C4")["status"] == "outdated" and "J8/F1-01/B" in CV.get(p, "C4")["why"]
    assert CV.outdate(p, "S1", "F1-01", "J8/F1-01/B") == [] and CV.outdate(p, "S1", "F1-01", None) == []
    assert [c["id"] for c in CV.comments(p, "S1")] == ["C2", "C3", "C4"] and len(CV.comments(p)) == 4


# ----------------------------------------------------------------------------------------------------- the app --

def test_routes_listed_and_every_route_answers_an_empty_call():
    st, ctype, data = A.call_route("GET", "/api/routes", {}, None)
    info = json.loads(data)
    routes = info["routes"]
    for r in WP1_ROUTES:
        m, name = r.split()
        assert f"{m} /api/studio/{name}" in routes, r
    parts = info["apps"]["studio"]["parts"]
    assert all(parts[x].endswith("routes") for x in ("project", "brief", "canvas", "chat")), parts
    for r in sorted(x for x in routes if x.split()[1].startswith("/api/studio/")):
        m, path = r.split()
        for body in ((None,) if m == "GET" else (None, {})):
            st, ctype, data = A.call_route(m, path, {}, body)
            assert st < 500, (r, body, data[:400])
            assert "application/json" in ctype and isinstance(json.loads(data), dict), r
    st, inf = call("info", method="GET")
    assert st == 200 and set(inf) >= {"vendor", "projects_root", "built", "parts"}


@pytest.fixture(scope="module")
def server():
    srv = A.make_server(0, ROOT, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def test_page_or_build_hint_through_http(server):
    try:
        with urllib.request.urlopen(server + "/", timeout=30) as r:
            st, body = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        st, body = e.code, e.read().decode()
    if (config.library_root() / ".." / "apps" / "studio" / "web" / "dist" / "index.html").is_file():
        assert st == 200 and "<html" in body.lower()
    else:
        assert st == 404 and "python -m stc_studio build" in body
    req = urllib.request.Request(server + "/api/studio/chat_state", data=b"", method="POST")
    try:
        urllib.request.urlopen(req, timeout=30)
        raise AssertionError("an empty POST must not answer 200")
    except urllib.error.HTTPError as e:
        assert e.code == 400 and "error" in json.loads(e.read())
