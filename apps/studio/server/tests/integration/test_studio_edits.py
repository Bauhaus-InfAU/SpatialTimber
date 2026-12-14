"""The architect's interior edits in the studio (AP14; STEP2.md section 2, WP3, H064): open an accepted fake design,
a check on the measure worker (inline) gives the check and the numbers, a draft resumes, save makes a job of kind `edit`
with every file of section 2, the designs list shows it on top and fitting, accept works and outdates a comment on the
design it replaced, reuse lists it, the jobs answer has it (the page leaves it out of the jobs panel), its sheet, the
Numbers count a draft, approval works, the archive item names a person, a malformed plan is refused, an apartment
without a design starts as one room, a save the worker has not measured yet ends done on the worker, a design that
no longer fits cannot be edited, and the golden files of the page's tests (`apps/studio/web/tests/fixtures/edit/`, the
server's drawing of three plans that `studio/editDraw.ts` must equal) are current. The plan editor's server part
(EDITOR.md section 5, H072): a saved plan keeps the architect's `furniture` and the designs drawing has their pieces
in their rooms and the program's in the others; a malformed `furniture` is refused; the check, the values and the archive's
drawing hash are the same with and without it; `edit_state` answers the program's furniture of the draft; a draft keeps
`editor` and a draft without it opens. The door's direction (AP30, H080): a door's optional `hinge` and `opens` are
accepted in their two values or absent, any other value refused; a save keeps them and the designs drawing has them;
the check, the values, the door tree and the drawing hash are the same with and without them.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path, to make
the first design; no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read
only) in a temporary folder; every test works on its own copy.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import reuse as RU
from stc_studio import runner as R
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import edit_fixture as EF   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT = "F1-02"                 # 8 x 12 cells, the fake plan: a living room above, a bedroom below
OTHER = "F2-02"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body, status=200):
    st, r = call(path, body)
    assert st == status, r
    return r


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """The project with J1 (a design for F1-02 and F2-02, both accepted), made once."""
    tmp = tmp_path_factory.mktemp("edits")
    release = tmp / "release"
    release.mkdir()
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RELEASE", str(release))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        p = JP.make_project(tmp / "proj", JP.t2core())
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=[APT, OTHER]))
        assert probs == [], probs
        jid = J.add_proposal(p, doc, 1)
        ok("job_confirm", {"folder": str(p), "job": jid})
        st = R.run_job(J.job_dir(p, jid))
        assert st["state"] == "done", st
        ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a}/A" for a in (APT, OTHER)]})
    (release / "all").write_text("go")
    q.close()
    return {"p": p, "j1": jid}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    yield {"p": p, "j1": base["j1"], "src": f"{base['j1']}/{APT}/A"}
    W.wait(timeout=30)
    W.clear()


def edited(plan: dict) -> dict:
    """The fake plan with the living room one row larger (the bedroom's top row painted) and the stranded door replaced
    by a 2-side door one row lower: what the page sends after two steps."""
    grid = list(plan["grid"])
    H = len(grid)
    k = H - 1 - 5                                   # the row y = 5, the bedroom's top row
    assert set(grid[k]) == {"b"} and set(grid[k - 1]) == {"l"}, grid
    grid[k] = "l" * len(grid[k])
    doors = [d for d in plan["doors"] if d["from"] == "entrance"]
    doors += [{"room": "b", "from": "l", "at": [0.5, 5]}, {"room": "b", "from": "l", "at": [1.5, 5]}]
    return dict(plan, grid=grid, doors=doors)


OPS = [{"op": "paint", "room": "l", "cells": [[x, 5] for x in range(8)], "t": "2026-10-19T10:00:00", "words": "living room larger by 8 cells"},
       {"op": "door", "at": [1.0, 5.1], "t": "2026-10-19T10:00:05", "words": "a door between the living room and the bedroom"}]


def body(env, **kw):
    return dict({"folder": str(env["p"]), "subdivision": "S1", "apartment": APT, "from": env["src"]}, **kw)


def designs(p, apt=APT):
    return ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][apt]


def save(env, plan=None, ops=OPS, **kw):
    o = ok("edit_open", body(env))
    plan = plan or edited(o["plan"])
    return ok("edit_save", body(env, plan=plan, ops=ops, **kw))


# ----------------------------------------------------------------------------------------------------- open, check --

def test_open_an_accepted_design_gives_its_plan_the_brief_and_the_types(env):
    o = ok("edit_open", body(env))
    src = json.loads(J.plan_path(env["p"], env["src"]).read_text(encoding="utf-8"))
    assert o["plan"]["grid"] == src["grid"] and o["plan"]["doors"] == src["doors"] and o["draft"] is None
    assert o["from"] == env["src"] and o["source"]["variant"] == f"{env['j1']}-A"
    b = o["brief"]
    assert b["rows"] == JP.t2core()["briefs"][APT]["outline"]["rows"] and b["grid_m"] == 0.625
    # T2-core option 0 (stc/tests/fixtures/T2-core/export.json): F1-02 is unit f0-236, x -8.75 to -5, y -10 to -2.5
    assert b["canonical_frame"] == JP.t2core()["briefs"][APT]["extra"]["canonical_frame"]["value"] == {"sx": 1, "sy": 1, "ox": -8.75, "oy": -10}
    assert b["entrance_wall"][0]["side"] == "N"
    assert o["room_types"] == list(ED.TYPES9)
    assert any(z["title"].lower() == "loggia" for z in o["zones"])


def test_a_check_in_inline_mode_gives_the_check_and_the_numbers(env):
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    r = ok("edit_check", body(env, plan=plan, ops=OPS, seq=7))
    assert r == {"seq": 7, "state": "queued"}
    s = ok("edit_state", body(env))
    assert s["seq"] == 7 and s["state"] == "done" and s["error"] is None and s["plan_problems"] == []
    c = s["check"]
    assert c["valid"] in (True, False) and c["words"] in ("not valid", "valid, target met", "valid, target not met")
    assert all({"id", "title", "why"} <= set(f) for f in c["failed"]) and isinstance(c["judge"], list)
    assert any(f["id"] == "programme-rooms" and f["title"] == "Rooms of the apartment type" for f in c["failed"]), c["failed"]
    # the plan's 96 cells inside the walls (AP49, H127; 37.5 m2 on the centre lines)
    assert s["numbers"]["net-floor-area"] == 25.92
    assert s["bar"]["net_area_m2"] == 25.92 and s["bar"]["type_drawn"] == "2r" and s["bar"]["furniture_score"] is not None
    cached = json.loads((ED.cache_dir(env["p"], "S1", APT) / "check.json").read_text(encoding="utf-8"))
    assert cached["plan_key"] == ED.plan_key(plan) and (ED.cache_dir(env["p"], "S1", APT) / "check.png").is_file()
    # the Numbers count the draft in place of the accepted design, marked draft
    n = ok("performance", {"folder": str(env["p"]), "subdivision": "S1", "scope": {"apartments": [APT]}, "draft": APT})
    assert n["apartments"][0]["draft"] is True and n["apartments"][0]["design"] == "draft"


def test_a_draft_resumes_with_its_steps_and_a_draft_of_another_start_does_not(env):
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    ok("edit_check", body(env, plan=plan, ops=OPS, seq=1, at=1, base=o["plan"]))
    d = json.loads(ED.draft_path(env["p"], "S1", APT).read_text(encoding="utf-8"))
    assert d["from"] == env["src"] and d["plan"] == plan and d["ops"] == OPS and d["at"] == 1 and d["started"] == OPS[0]["t"]
    o2 = ok("edit_open", body(env))
    assert o2["draft"]["plan"] == plan and o2["draft"]["ops"] == OPS and o2["draft"]["at"] == 1 and o2["draft"]["base"] == o["plan"]
    o3 = ok("edit_open", body(env, **{"from": None}))       # started from one room: the draft of J1-A is not resumed
    assert o3["draft"] is None and o3["from"] is None
    assert ok("edit_discard", body(env)) == {"apartment": APT, "discarded": True}
    assert ok("edit_open", body(env))["draft"] is None


# ---------------------------------------------------------------------------------------------------------- save --

def test_save_makes_an_edit_job_with_every_file(env):
    p = env["p"]
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    ok("edit_check", body(env, plan=plan, ops=OPS, seq=2))
    r = ok("edit_save", body(env, plan=plan, ops=OPS, note="Bigger living room."))
    jid = r["job"]
    assert jid == "J2" and r["design"] == f"{jid}/{APT}/A" and r["state"] == "done"
    assert r["summary"] == f"From {env['j1']}-A: living room larger, bedroom smaller, a door moved; 2 steps."
    d = J.job_dir(p, jid)
    job = json.loads((d / "job.json").read_text(encoding="utf-8"))
    assert job["kind"] == "edit" and job["title"] == f"The architect's edit of {APT}" and job["subdivision"] == "S1"
    assert job["apartments"] == [{"id": APT, "start": env["src"], "base": env["src"], "outline_key": DS.current_outline_key(p, "S1", APT)}]
    assert job["agent"] == {"name": "martin", "model": None, "effort": None} and job["review"] is False and job["can_ask"] is False
    assert job["instructions"] == "Bigger living room." and job["comments"] == [] and job["proposed"]["turn"] is None
    st = Q.read_status(d)
    assert st["state"] == "done" and st["started"] == OPS[0]["t"] and st["finished"]
    run = json.loads((d / "run.json").read_text(encoding="utf-8"))
    assert run["steps"] == {} and run["cost_usd"] == 0
    e = json.loads((d / "edits.json").read_text(encoding="utf-8"))
    assert e["from"] == env["src"] and e["steps"] == OPS and e["note"] == "Bigger living room."
    assert json.loads((d / "agent" / "apts" / APT / "brief.json").read_text(encoding="utf-8")) == JP.t2core()["briefs"][APT]
    for f in JP.FILES:
        assert (d / "agent" / "design" / f"{f}.md").read_bytes() == (p / "brief" / f"{f}.md").read_bytes()
    assert (d / "agent" / "zones.md").read_bytes() == (J.job_dir(p, env["j1"]) / "agent" / "zones.md").read_bytes()
    res = d / "result" / "plans" / APT
    lay = json.loads((res / "A.layout.json").read_text(encoding="utf-8"))
    assert lay["variant"] == f"{jid}-A" and lay["adapted_from"] == env["src"] and lay["concept"].endswith("Edited by the architect.")
    assert lay["grid"] == plan["grid"] and lay["doors"] == plan["doors"] and lay["shape_id"] == f"S1-{APT}"
    for k in ("measures", "check", "values", "design"):
        assert (res / f"A.{k}.json").is_file(), k
    assert (res / "A.png").is_file()
    des = json.loads((res / "A.design.json").read_text(encoding="utf-8"))
    assert des["agent"]["kind"] == "human" and des["agent"]["model"] is None and des["outcome"] == "plan"
    assert des["strategy"] == r["summary"] and des["items"] and all(i["how"] in ("tool", "none") for i in des["items"])
    assert des["measures"]["net-floor-area"]["area_m2"] == 25.92          # inside the walls (AP49; 28.125 on the centre lines)
    rep = json.loads((d / "result" / "report.json").read_text(encoding="utf-8"))
    assert rep["summary"] == r["summary"] and rep["done"][0]["plans"] == ["A"]
    assert not ED.draft_path(p, "S1", APT).exists(), "the draft is removed"
    assert not (d / "review.json").exists() and not (res / "A.review.json").exists() and not (res / "A.compare.json").exists()


def test_the_designs_list_shows_it_on_top_fitting_and_accept_outdates_a_comment(env):
    p = env["p"]
    JP.add_comment(p, "C1", "wider bedroom", apt=APT, design=env["src"])
    jid = save(env)["job"]
    d = designs(p)
    top = d["designs"][0]
    assert top["id"] == f"{jid}/{APT}/A" and top["kind"] == "edit" and top["fits"] is True and top["why"] is None
    assert top["edited_from"] == env["src"] and top["accepted"] is False and top["agent"]["name"] == "martin"
    assert top["check"] in ("not valid", "valid, target met", "valid, target not met")
    assert any(x["id"] == top["id"] and x["drawing"]["placed"] for x in d["proposals"]), "drawable for the preview"
    assert d["accepted"]["proposal"] == env["src"], "nothing changes before the architect accepts"
    ok("accept", {"folder": str(p), "proposals": [top["id"]]})
    d = designs(p)
    assert d["accepted"]["proposal"] == top["id"] and d["fits"] is True
    c = next(x for x in json.loads((p / "canvas" / "comments.json").read_text(encoding="utf-8"))["comments"] if x["id"] == "C1")
    assert c["status"] == "outdated", c
    ok("accept", {"folder": str(p), "proposals": [env["src"]]})      # back to the agent's design
    assert designs(p)["accepted"]["proposal"] == env["src"]


def test_reuse_lists_it_the_jobs_answer_has_it_and_approval_works(env):
    p = env["p"]
    jid = save(env)["job"]
    pid = f"{jid}/{APT}/A"
    pd = {x["id"]: x for x in RU.project_designs(p)}
    assert pid in pd and pd[pid]["job"] == jid and pd[pid]["measures"]
    jobs = ok("jobs", {"folder": str(p)})["jobs"]
    row = next(x for x in jobs if x["id"] == jid)
    assert row["kind"] == "edit" and row["state"] == "done" and row["proposals"] == [pid] and row["cost_usd"] is None
    a = ok("design_approve", {"folder": str(p), "design": pid, "approved": True})
    assert a, a
    assert designs(p)["designs"][0]["approved"], "the approval shows on the edit's row"


def test_its_sheet(env):
    p = env["p"]
    jid = save(env, note="Bigger living room.")["job"]
    s = ok("job_sheet", {"folder": str(p), "job": jid})
    h = s["head"]
    assert h["kind"] == "edit" and h["agent_line"] == "By hand" and h["cost_usd"] is None and h["reviewer"] is None
    (pl,) = s["result"]["plans"]
    assert pl["proposal"] == f"{jid}/{APT}/A" and pl["fits"] is True and pl["picture"] and pl["drawing"]["placed"]
    assert s["result"]["review"] is False and "drawn by you" in s["result"]["checked"]
    e = s["inputs"]["edit"]
    assert e["from"] == env["src"] and e["variant"] == f"{env['j1']}-A" and [x["words"] for x in e["steps"]] == [o["words"] for o in OPS]
    assert s["report"]["summary"].startswith(f"From {env['j1']}-A:")
    det = s["details"][pl["proposal"]]
    assert det["review"] is None and det["measures"] and det["check"]["valid"] in (True, False)


def test_the_archive_item_names_a_person_and_the_parent(env):
    from stc.archive import studio as ST
    from stc_studio import archive_add as AA
    p = env["p"]
    jid = save(env)["job"]
    it = AA.item(p, f"{jid}/{APT}/A")
    assert it["who"]["designer_kind"] == "human" and it["who"]["model"] is None and it["who"]["tool"] == "studio-next editor"
    assert it["job"]["kind"] == "edit" and it["edited_from"]["design"] == env["src"]
    src_plan = json.loads(J.plan_path(p, env["src"]).read_text(encoding="utf-8"))
    assert it["edited_from"]["hash"] == ST.drawing_hash(JP.t2core()["briefs"][APT], src_plan)["hash"] and it["edited_from"]["hash"]


def test_the_summary_names_rooms_doors_and_the_entrance_in_words():
    base = {"grid": ["llllll", "bbbbbb"], "legend": {"l": "Living room", "b": "Bedroom"},
            "doors": [{"room": "b", "from": "l", "at": [0.5, 1]}, {"room": "b", "from": "l", "at": [1.5, 1]},
                      {"room": "l", "from": "entrance", "at": [0.5, 2]}, {"room": "l", "from": "entrance", "at": [1.5, 2]}]}
    more = dict(base, doors=base["doors"] + [{"room": "b", "from": "l", "at": [5.5, 1]}, {"room": "b", "from": "l", "at": [4.5, 1]}])
    assert ED.summary_of(base, more, 1, "J7-A") == "From J7-A: a door added; 1 step."
    moved = dict(base, doors=[d for d in base["doors"] if d["from"] == "entrance"] + [{"room": "b", "from": "l", "at": [2.5, 1]},
                                                                                     {"room": "b", "from": "l", "at": [3.5, 1]}])
    assert ED.summary_of(base, moved, 2, "J7-A") == "From J7-A: a door moved; 2 steps."
    ent = dict(base, doors=base["doors"][:2] + [{"room": "l", "from": "entrance", "at": [2.5, 2]}, {"room": "l", "from": "entrance", "at": [3.5, 2]}])
    assert ED.summary_of(base, ent, 1, "J7-A") == "From J7-A: the entrance moved; 1 step."
    k = dict(base, grid=["llllll", "bbbbkk"], legend=dict(base["legend"], k="Kitchen"), doors=base["doors"])
    assert ED.summary_of(base, k, 1, "J7-A") == "From J7-A: bedroom smaller, a new kitchen; 1 step."
    t = dict(base, legend={"l": "Living room", "b": "Children"})
    assert ED.summary_of(base, t, 1, None) == "From one room: bedroom made a children; 1 step."
    assert ED.summary_of(base, base, 0, "J7-A") == "From J7-A: nothing changed; 0 steps."


# ----------------------------------------------------------------------------------------------- refusals, starts --

@pytest.mark.parametrize("change,words", [
    (lambda g: ["#" + g[0][1:]] + g[1:], "changed against the outline"),
    (lambda g: [g[0][:-1] + "z"] + g[1:], "unknown character"),
    (lambda g: g[:-1], "not the outline's size"),
    (lambda g: ["#" * len(r) for r in g], "no room"),
])
def test_a_malformed_plan_is_refused(env, change, words):
    o = ok("edit_open", body(env))
    plan = dict(o["plan"], grid=change(list(o["plan"]["grid"])))
    st, r = call("edit_save", body(env, plan=plan, ops=[]))
    assert st == 400 and words in r["error"], r
    assert J.job_ids(env["p"]) == [env["j1"]], "nothing saved"


def test_an_unknown_room_type_and_a_bad_body_are_refused(env):
    o = ok("edit_open", body(env))
    plan = dict(o["plan"], legend=dict(o["plan"]["legend"], l="Ballroom"))
    st, r = call("edit_save", body(env, plan=plan, ops=[]))
    assert st == 400 and "unknown type 'Ballroom'" in r["error"]
    for b in ({}, {"folder": str(env["p"])}, body(env, plan=None), body(env, plan=o["plan"], ops="x"), body(env, apartment="F9-99")):
        st, r = call("edit_save", b)
        assert st == 400, (b, r)
    assert call("edit_open", {})[0] == 400


def test_an_apartment_without_a_design_starts_as_one_room(env):
    p = env["p"]
    apt = "F1-01"
    assert designs(p, apt)["accepted"] is None
    o = ok("edit_open", {"folder": str(p), "apartment": apt})
    b = JP.t2core()["briefs"][apt]
    assert o["from"] is None and o["source"] is None and o["subdivision"] == "S1"
    plan = o["plan"]
    t = "Studio" if b["apartment_type"] == "1r" else "Living room"
    assert plan["legend"] == {ED.MNEMONIC[t]: t}
    assert {c for r in plan["grid"] for c in r} - {"#"} == {ED.MNEMONIC[t]}
    assert all((gc == "#") == (rc == "#") for g, r in zip(plan["grid"], b["outline"]["rows"]) for gc, rc in zip(g, r))
    ent = [d["at"] for d in plan["doors"] if d["from"] == "entrance"]
    assert ent == [[float(x), float(y)] for x, y in (b.get("default_entrance") or ED.entrance_sides(b))]
    r = ok("edit_save", {"folder": str(p), "apartment": apt, "plan": plan, "ops": []})
    lay = json.loads(J.plan_path(p, r["design"]).read_text(encoding="utf-8"))
    assert "adapted_from" not in lay and r["summary"] == "From one room; 0 steps."
    assert json.loads((J.job_dir(p, r["job"]) / "job.json").read_text(encoding="utf-8"))["apartments"][0]["start"] == "new"
    assert designs(p, apt)["designs"][0]["edited_from"] == "new"


def test_a_save_not_yet_measured_ends_done_on_the_worker(env, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_WORKER")
    W.clear()
    p = env["p"]
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    r = ok("edit_save", body(env, plan=plan, ops=OPS))      # no check before: the worker measures it after the answer
    assert W.wait(timeout=60)
    assert J.job_state(p, r["job"]) == "done"
    res = J.job_dir(p, r["job"]) / "result" / "plans" / APT
    assert all((res / f"A.{k}.json").is_file() for k in ("measures", "check", "values", "design")) and (res / "A.png").is_file()
    st = Q.read_status(J.job_dir(p, r["job"]))
    assert [h["state"] for h in st["history"]] == ["measuring", "done"] and st["runner"] is None


def test_a_design_that_no_longer_fits_cannot_be_edited(env):
    p = env["p"]
    f = p / "subdivisions" / "S1" / "apartments" / APT / "brief.json"
    b = json.loads(f.read_text(encoding="utf-8"))
    b["entrance_wall"] = [dict(b["entrance_wall"][0], to=b["entrance_wall"][0]["to"] - 1)]
    f.write_text(json.dumps(b), encoding="utf-8")
    st, r = call("edit_open", body(env))
    assert st == 400 and "adapt it through a job" in r["error"], r


def test_the_golden_files_of_the_page_are_current():
    """Written when missing (the page's editDraw.test.ts and editor/cells.test.ts read them); else they equal what the server
    makes now, so a change of the server's drawing shows here and the page's port is checked again."""
    want = EF.texts()
    if not all((EF.OUT / n).is_file() for n in want):
        EF.write()
    for name, text in want.items():
        assert (EF.OUT / name).read_bytes().decode("utf-8") == text, f"{name} differs from the server's drawing: write it with edit_fixture.write()"


# ------------------------------------------------------------------------------ the plan editor's server part (H072) --

EDITOR = "stc-plan-editor@1"
AT_ONCE = 1e9   # a furniture budget no computation spends


def bed(plan: dict, ch: str) -> dict:
    """One piece of the architect's furniture, a 0.9 x 1.9 m box around the centre of the cell of room `ch` nearest to the
    room's middle, in the plan's metres."""
    G = 0.625
    cells = ED._cells(plan)[ch]
    mx = sum(x + 0.5 for x, _ in cells) / len(cells)
    my = sum(y + 0.5 for _, y in cells) / len(cells)
    x, y = min(cells, key=lambda c: ((c[0] + 0.5 - mx) ** 2 + (c[1] + 0.5 - my) ** 2, c))
    cx, cy = (x + 0.5) * G, (y + 0.5) * G
    pts = [[cx - 0.45, cy - 0.95], [cx + 0.45, cy - 0.95], [cx + 0.45, cy + 0.95], [cx - 0.45, cy + 0.95]]
    return {"name": "Bed 1", "lines": [{"closed": True, "points": [[round(a, 3), round(b, 3)] for a, b in pts]}]}


def furnished(plan: dict, rooms=("b",)) -> dict:
    """The plan with the architect's own furniture in `rooms` (one bed each)."""
    return dict(plan, furniture={"format": ED.FURNITURE_FORMAT, "rooms": {ch: [bed(plan, ch)] for ch in rooms}})


def test_a_saved_plan_keeps_martins_furniture_and_the_drawing_shows_his_pieces_in_his_rooms(env):
    from stc.floorplan import furniture as FU
    p = env["p"]
    o = ok("edit_open", body(env))
    plan = furnished(edited(o["plan"]))
    r = ok("edit_save", body(env, plan=plan, ops=OPS, editor=EDITOR))
    assert r["state"] == "done", r
    assert r["summary"] == f"From {env['j1']}-A: living room larger, bedroom smaller, a door moved, furniture placed in the bedroom; 2 steps."
    d = J.job_dir(p, r["job"])
    lay = json.loads((d / "result" / "plans" / APT / "A.layout.json").read_text(encoding="utf-8"))
    assert lay["furniture"] == plan["furniture"] and lay["grid"] == plan["grid"]
    assert json.loads((d / "edits.json").read_text(encoding="utf-8"))["editor"] == EDITOR
    # the designs drawing: the architect's pieces in their room, the program's in the others
    brief = JP.t2core()["briefs"][APT]
    with FU.budget(AT_ONCE):
        dr = DS.proposal_drawing(p, r["design"])
        program = FU.for_plan(brief, lay, p / "cache" / "furniture" / "again.json")
    assert program and dr["furniture"]
    mine = [x for x in dr["furniture"] if x.get("by") == "martin"]
    assert [{k: v for k, v in x.items() if k not in ("room", "char", "by")} for x in mine] == FU.to_world(brief, plan["furniture"]["rooms"]["b"])
    assert mine and all(x["char"] == "b" and x["room"] == "Bedroom" for x in mine)
    rooms_of = [FU.room_of(x, lay) for x in FU.to_plan(brief, program)]
    assert "b" in rooms_of and "l" in rooms_of, "the program furnishes both rooms"
    others = [x for x in dr["furniture"] if x.get("by") != "martin"]
    assert others == [x for x, ch in zip(program, rooms_of) if ch != "b"], "the program's pieces of the bedroom give way to the architect's"
    # the rooms and doors of the drawing are those of the plan without furniture
    plain = DS._drawing(brief, {k: v for k, v in lay.items() if k != "furniture"})
    assert {k: v for k, v in dr.items() if k != "furniture"} == plain
    # a design without the architect's furniture draws the program's pieces alone, as before
    with FU.budget(AT_ONCE):
        src = DS.proposal_drawing(p, env["src"])
    assert src["furniture"] and not any(x.get("by") for x in src["furniture"])


@pytest.mark.parametrize("change,words", [
    (lambda fu: dict(fu, format="stc-plan-furniture@9"), "the furniture is not in the form stc-plan-furniture@1"),
    (lambda fu: dict(fu, rooms=[]), "the furniture has no rooms (an object by room character)"),
    (lambda fu: dict(fu, rooms={"z": fu["rooms"]["b"]}), "the furniture names the room 'z', which the legend lacks"),
    (lambda fu: dict(fu, rooms={"b": {"name": "Bed"}}), "the furniture of room 'b' is not a list of pieces"),
    (lambda fu: dict(fu, rooms={"b": [{"name": "Bed", "lines": []}]}), "piece 1 of the furniture of room 'b' has no lines"),
    (lambda fu: dict(fu, rooms={"b": [{"name": "Bed", "lines": [{"closed": True, "points": [[0, 0]]}]}]}),
     "piece 1 of the furniture of room 'b' has a line of fewer than two points"),
    (lambda fu: dict(fu, rooms={"b": fu["rooms"]["b"] + [{"name": "Bed", "lines": [{"closed": False, "points": [[0, 0], [1, "a"]]}]}]}),
     "piece 2 of the furniture of room 'b' has a point that is not two numbers"),
    (lambda fu: dict(fu, rooms={"b": [{"name": "Bed", "lines": [{"closed": False, "points": [[0, 0], [1, True]]}]}]}),
     "piece 1 of the furniture of room 'b' has a point that is not two numbers"),
    (lambda fu: dict(fu, rooms={"b": fu["rooms"]["b"] * 150, "l": fu["rooms"]["b"] * 51}), "the furniture has 201 pieces, more than 200"),
])
def test_malformed_furniture_is_refused(env, change, words):
    o = ok("edit_open", body(env))
    plan = furnished(edited(o["plan"]))
    brief = JP.t2core()["briefs"][APT]
    assert ED.malformed(brief, plan) == [] and ED.malformed(brief, dict(plan, furniture=None)) == []
    full = dict(plan, furniture=dict(plan["furniture"], rooms={"b": plan["furniture"]["rooms"]["b"] * 200}))
    assert ED.malformed(brief, full) == [], "200 pieces are allowed"
    bad = dict(plan, furniture=change(plan["furniture"]))
    assert words in ED.malformed(brief, bad), ED.malformed(brief, bad)
    st, r = call("edit_save", body(env, plan=bad, ops=OPS))
    assert st == 400 and words in r["error"], r
    assert J.job_ids(env["p"]) == [env["j1"]], "nothing saved"


def test_the_check_the_values_and_the_drawing_hash_ignore_the_furniture(env):
    from stc.archive import studio as ST
    from stc.floorplan import designfiles as DF
    from stc.floorplan import zones as Z
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    more = furnished(plan, ("b", "l"))
    brief = JP.t2core()["briefs"][APT]
    files = DF.load(env["p"] / "brief")
    zl = Z.load_for(J.job_dir(env["p"], env["j1"]) / "agent")
    a, b = ED.measure(brief, plan, files, zl, furniture=True), ED.measure(brief, more, files, zl, furniture=True)
    for k in ("values", "measures", "check", "furniture"):
        assert a[k] == b[k], k
    assert ED.plan_key(plan) == ED.plan_key(more)
    ha, hb = ST.drawing_hash(brief, plan), ST.drawing_hash(brief, more)
    assert ha["hash"] and ha == hb
    # through the routes: the same check, numbers, bar and program furniture with and without the architect's furniture
    ok("edit_check", body(env, plan=plan, ops=OPS, seq=1))
    s1 = ok("edit_state", body(env))
    ok("edit_check", body(env, plan=more, ops=OPS, seq=2))
    s2 = ok("edit_state", body(env))
    for k in ("check", "numbers", "bar", "plan_problems", "furniture"):
        assert s1[k] == s2[k], k


def test_edit_state_answers_the_program_furniture_of_the_draft(env):
    from stc.floorplan import furniture as FU
    from stc.floorplan import zones as Z
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    assert ok("edit_state", body(env))["furniture"] is None, "before any check"
    ok("edit_check", body(env, plan=plan, ops=OPS, seq=3, editor=EDITOR))
    s = ok("edit_state", body(env))
    fu = s["furniture"]
    assert s["state"] == "done" and fu["why"] is None and fu["pieces"]
    brief = JP.t2core()["briefs"][APT]
    pcs, why = FU.pieces(brief, plan, Z.load_for(J.job_dir(env["p"], env["j1"]) / "agent"))
    assert why is None and [{k: v for k, v in x.items() if k != "char"} for x in fu["pieces"]] == pcs, "the program's pieces in plan metres"
    assert [x["char"] for x in fu["pieces"]] == [FU.room_of(x, plan) for x in pcs]
    assert {x["char"] for x in fu["pieces"]} <= set(plan["legend"]) and {"l", "b"} <= {x["char"] for x in fu["pieces"]}
    # the furniture of the draft as it is now: the bedroom made a second living room changes the pieces
    other = dict(plan, legend=dict(plan["legend"], b="Living room"), doors=[x for x in plan["doors"] if x["from"] == "entrance"])
    ok("edit_check", body(env, plan=other, ops=OPS, seq=4))
    s = ok("edit_state", body(env))
    assert s["seq"] == 4 and s["furniture"]["pieces"] != fu["pieces"]
    # a malformed draft has no furniture
    ok("edit_check", body(env, plan=dict(plan, grid=plan["grid"][:-1]), ops=OPS, seq=5))
    s = ok("edit_state", body(env))
    assert s["seq"] == 5 and s["plan_problems"] and s["furniture"] is None


def test_a_draft_keeps_the_editor_and_a_draft_without_it_opens(env):
    p = env["p"]
    o = ok("edit_open", body(env))
    plan = furnished(edited(o["plan"]))
    steps = [{"op": "move_wall", "wall": 3, "k": 1, "t": "2026-10-19T10:00:00", "words": "the wall between the living room and the bedroom moved"}]
    ok("edit_check", body(env, plan=plan, ops=steps, seq=1, base=o["plan"], editor=EDITOR))
    f = ED.draft_path(p, "S1", APT)
    d = json.loads(f.read_text(encoding="utf-8"))
    assert d["editor"] == EDITOR and d["plan"] == plan and d["ops"] == steps
    o2 = ok("edit_open", body(env))
    assert o2["draft"]["editor"] == EDITOR and o2["draft"]["plan"]["furniture"] == plan["furniture"]
    # a draft of the old paint editor (no editor) opens as its plan with its steps, editor null
    old = {k: v for k, v in d.items() if k != "editor"}
    f.write_text(json.dumps(old), encoding="utf-8")
    o3 = ok("edit_open", body(env))
    assert o3["draft"]["editor"] is None and o3["draft"]["plan"] == plan and o3["draft"]["ops"] == steps
    # a bad editor is refused; a save without editor takes the draft's
    st, r = call("edit_check", body(env, plan=plan, ops=steps, editor=7))
    assert st == 400 and "editor" in r["error"], r
    ok("edit_check", body(env, plan=plan, ops=steps, seq=2, editor=EDITOR))
    s = ok("edit_save", body(env, plan=plan, ops=steps))
    e = json.loads((J.job_dir(p, s["job"]) / "edits.json").read_text(encoding="utf-8"))
    assert e["editor"] == EDITOR and e["steps"] == steps


# ------------------------------------------------------------------------------- the door's direction (AP30, H080) --

def turned(plan: dict) -> dict:
    """The plan with the door between the living room and the bedroom hinged at its high end and opening into the living
    room (its `from`), and the entrance opening out of the apartment: what the page sends after three door chips."""
    doors = []
    for d in plan["doors"]:
        if d["from"] == "entrance":
            doors.append(dict(d, opens="from"))
        elif d["room"] == "b" and d["from"] == "l":
            doors.append(dict(d, hinge="high", opens="from"))
        else:
            doors.append(dict(d))
    return dict(plan, doors=doors)


def plain(plan: dict) -> dict:
    return dict(plan, doors=[{k: v for k, v in d.items() if k not in ("hinge", "opens")} for d in plan["doors"]])


@pytest.mark.parametrize("hinge,opens", [("low", "room"), ("high", "from"), ("high", None), (None, "from"), (None, None)])
def test_the_door_details_are_accepted_in_their_two_values_or_absent(env, hinge, opens):
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    brief = JP.t2core()["briefs"][APT]
    doors = [dict(d, **({"hinge": hinge} if hinge else {}), **({"opens": opens} if opens else {})) for d in plan["doors"]]
    assert ED.malformed(brief, dict(plan, doors=doors)) == []
    nulls = [dict(d, hinge=None, opens=None) for d in plan["doors"]]
    assert ED.malformed(brief, dict(plan, doors=nulls)) == [], "null is taken as absent"


@pytest.mark.parametrize("change,words", [
    ({"hinge": "left"}, 'door 4 has the hinge \'left\': "low" or "high"'),
    ({"hinge": "HIGH"}, 'door 4 has the hinge \'HIGH\': "low" or "high"'),
    ({"hinge": 1}, 'door 4 has the hinge 1: "low" or "high"'),
    ({"hinge": ["high"]}, 'door 4 has the hinge [\'high\']: "low" or "high"'),
    ({"opens": "out"}, 'door 4 opens to \'out\': "room" or "from"'),
    ({"opens": True}, 'door 4 opens to True: "room" or "from"'),
    ({"opens": {"to": "from"}}, 'door 4 opens to {\'to\': \'from\'}: "room" or "from"'),
])
def test_a_malformed_door_detail_is_refused(env, change, words):
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    brief = JP.t2core()["briefs"][APT]
    k = next(i for i, d in enumerate(plan["doors"]) if d["from"] == "l")
    assert k == 3, plan["doors"]
    bad = dict(plan, doors=[dict(d, **change) if i == k else d for i, d in enumerate(plan["doors"])])
    assert ED.malformed(brief, bad) == [words], ED.malformed(brief, bad)
    st, r = call("edit_save", body(env, plan=bad, ops=OPS))
    assert st == 400 and words in r["error"], r
    assert J.job_ids(env["p"]) == [env["j1"]], "nothing saved"


def test_a_saved_plan_keeps_the_door_details_and_the_designs_drawing_has_them(env):
    from stc.floorplan import drawing as SD
    p = env["p"]
    o = ok("edit_open", body(env))
    plan = turned(edited(o["plan"]))
    r = ok("edit_save", body(env, plan=plan, ops=OPS, editor=EDITOR))
    assert r["state"] == "done", r
    assert r["summary"] == f"From {env['j1']}-A: living room larger, bedroom smaller, a door moved, the swing of the entrance changed; 2 steps."
    lay = json.loads((J.job_dir(p, r["job"]) / "result" / "plans" / APT / "A.layout.json").read_text(encoding="utf-8"))
    assert lay["doors"] == plan["doors"], "kept as sent, on every entry"
    assert all(d["room"] == e["room"] and d["from"] == e["from"] for d, e in zip(lay["doors"], edited(o["plan"])["doors"])), "room and from unchanged"
    brief = JP.t2core()["briefs"][APT]
    dr = DS.proposal_drawing(p, r["design"])
    doors = {(d["room"], d["from"]): d for d in dr["doors"]}
    assert set(doors) == {("l", "entrance"), ("b", "l")}
    assert doors[("l", "entrance")].get("opens") == "from" and "hinge" not in doors[("l", "entrance")]
    assert doors[("b", "l")]["hinge"] == "high" and doors[("b", "l")]["opens"] == "from"
    # without the details: the server's drawing, nothing added but the room areas inside the walls and the panel (AP49)
    base = DS.with_clear_areas(plain(lay), SD.drawing(brief, plain(lay)))
    assert base["panel_m"] == 0.15 and all(r["area_m2"] < r["cells"] * 0.390625 for r in base["rooms"])
    assert [{k: v for k, v in d.items() if k not in ("hinge", "opens")} for d in dr["doors"]] == base["doors"]
    assert {k: v for k, v in dr.items() if k not in ("doors", "furniture")} == {k: v for k, v in base.items() if k != "doors"}
    assert DS.with_door_details(plain(lay), base) == base, "a plan without details draws as before"
    explicit = dict(lay, doors=[dict(d, hinge="low", opens="room") for d in lay["doors"]])
    # "low" and "room" written out are a direction set by hand (AP60): drawn as written, not in the automatic direction
    assert DS.with_door_details(explicit, base) == dict(base, doors=[dict(d, hinge="low", opens="room") for d in base["doors"]])
    # only the details changed: the summary says so
    assert ED.summary_of(plain(plan), plan, 3, "J1-A") == "From J1-A: the swing of a door changed, the swing of the entrance changed; 3 steps."


def test_the_check_the_values_the_door_tree_and_the_drawing_hash_ignore_the_door_details(env):
    from stc.archive import studio as ST
    from stc.floorplan import designfiles as DF
    from stc.floorplan import zones as Z
    o = ok("edit_open", body(env))
    plan = edited(o["plan"])
    more = turned(plan)
    assert more != plan
    brief = JP.t2core()["briefs"][APT]
    files = DF.load(env["p"] / "brief")
    zl = Z.load_for(J.job_dir(env["p"], env["j1"]) / "agent")
    a, b = ED.measure(brief, plan, files, zl, furniture=True), ED.measure(brief, more, files, zl, furniture=True)
    for k in ("values", "measures", "check", "furniture"):
        assert a[k] == b[k], k
    assert ED.plan_key(plan) == ED.plan_key(more)
    assert ST.plain_plan(more) == ST.plain_plan(plan), "the archive's plan leaves them out"
    ha, hb = ST.drawing_hash(brief, plan), ST.drawing_hash(brief, more)
    assert ha["hash"] and ha == hb
    pa, pb = ST._prepare(brief, plan), ST._prepare(brief, more)
    assert pa["record"] == pb["record"] and pa["layout"] == pb["layout"], "the drawing record and its door tree"
    # through the routes: the same check, numbers and bar with and without the details
    ok("edit_check", body(env, plan=plan, ops=OPS, seq=1))
    s1 = ok("edit_state", body(env))
    ok("edit_check", body(env, plan=more, ops=OPS, seq=2))
    s2 = ok("edit_state", body(env))
    for k in ("check", "numbers", "bar", "plan_problems", "furniture"):
        assert s1[k] == s2[k], k
    # a draft keeps them
    d = json.loads(ED.draft_path(env["p"], "S1", APT).read_text(encoding="utf-8"))
    assert d["plan"]["doors"] == more["doors"]
