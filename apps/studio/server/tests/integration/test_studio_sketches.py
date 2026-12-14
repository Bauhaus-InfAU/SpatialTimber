"""Comments with sketches (T018 H063, step 2 WP2; decisions AP13, AP24; STEP2.md section 1 and
"The architect's answers"): a comment holds text, a sketch or both; the server resolves a sketch to the apartments and rooms it
crosses or encloses (on the T2-core fixture with a drawn design), gives each curve in the apartment's grid (`local`,
round trip through the canonical frame) and renders its picture; the prompt's Canvas line names the picture and
`view/comments/` holds it; a proposal with such a comment freezes the picture and places into the job and names them in
`MESSAGE.md`; the comment is used at the job's end, outdated at an accept of another design or by `outdate_outline`;
The architect deletes a comment with its picture, and a turn that carried it keeps naming it.

Only fakes run (the fake job agent through the runner in this process, the fake orchestrator through the adapter path);
no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read only).
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import canvas as CV
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sketch as SK

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import context_env as CE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
call, ok = CE.call, CE.ok


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def t2core():
    return JP.t2core()


@pytest.fixture
def env(tmp_path, monkeypatch, t2core):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(CE.orchestrators(tmp_path)))
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", "reply")
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(tmp_path / "orch.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)     # jobs run in this process (runner.run_job)
    p = JP.make_project(tmp_path / "p1", t2core)
    yield {"p": p, "tmp": tmp_path, "orch": tmp_path / "orch.jsonl"}
    q.close()


def run_design(p, apt: str, accept: bool = True, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[apt], review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    if accept:
        ok("accept", {"folder": str(p), "proposals": [f"{jid}/{apt}/A"]})
    return jid


def across(p, apt: str, over: float = 1.0) -> list[list[float]]:
    """A vertical stroke through the middle of an apartment, `over` metres beyond its outline at both ends."""
    x0, y0, x1, y1 = CE.box(CE.unit_ring(p, "S1", apt))
    xm = round((x0 + x1) / 2 + 0.1, 3)
    return [[xm, y0 - over], [xm, (y0 + y1) / 2], [xm, y1 + over]]


def around(p, apt: str, m: float = 0.3) -> list[list[float]]:
    """A closed stroke around an apartment's box, `m` metres outside it."""
    x0, y0, x1, y1 = CE.box(CE.unit_ring(p, "S1", apt))
    return [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m], [x0 - m, y0 - m]]


def add(p, text, strokes, shown=None, floor=0, anchor=None):
    body = {"folder": str(p), "text": text, "anchor": anchor,
            "sketch": {"floor": floor, "strokes": strokes, "shown": shown or {}}}
    return ok("comment_add", body)["comment"]


# --------------------------------------------------------------------------------------------- the resolution --

def test_a_sketch_resolved_with_local_curves_and_its_picture(env):
    from PIL import Image
    p = env["p"]
    j1 = run_design(p, "F1-02")
    rooms = ok("designs", {"folder": str(p)})["apartments"]["F1-02"]["drawing"]["rooms"]
    assert len(rooms) >= 2
    s1, s2 = across(p, "F1-02"), around(p, "F1-03")
    c = add(p, "move this wall, bigger living room", [s1, s2], shown={"F1-02": f"{j1}/F1-02/A"})
    assert c["id"] == "C1" and c["text"] == "move this wall, bigger living room" and c["status"] == "open"
    sk = c["sketch"]
    assert sk["floor"] == 0 and sk["picture"] == "canvas/sketches/C1.png" and sk["strokes"][0] == s1
    res = {a["id"]: a for a in sk["resolved"]["apartments"]}
    # the stroke through F1-02 crosses every room of its two-room plan; the design shown is named
    a = res["F1-02"]
    assert a["design"] == f"{j1}/F1-02/A" and not a["encloses"]
    assert sorted(r["key"] for r in a["rooms"]) == sorted(r["key"] for r in rooms)
    assert all(r["crossed"] and not r["enclosed"] for r in a["rooms"])
    assert {r["name"] for r in a["rooms"]} == {r["name"] for r in rooms}
    assert a["outline_key"] == PJ.outline_key(PJ.apartment_brief(p, "S1", "F1-02"))
    # the closed stroke around F1-03 encloses it; F1-03 has no design, so no rooms
    assert res["F1-03"]["encloses"] is True and res["F1-03"]["rooms"] == [] and res["F1-03"]["design"] is None
    assert 0 < sum(x["share"] for x in res.values()) + sk["resolved"]["outside"] <= 1.001
    # the pin sits where the page put it, or on the first point: F1-02 here, with its outline key
    assert c["anchor"]["apartment"] == "F1-02" and c["anchor"]["floor"] == 0
    # local: each curve in the apartment's grid; the round trip through the canonical frame gives the strokes again
    for apt in ("F1-02", "F1-03"):
        brief = PJ.apartment_brief(p, "S1", apt)
        back = SK.to_world(brief, res[apt]["local"])
        for s, b in zip([s1, s2], back):
            assert all(abs(u - v) < 1e-3 for q, r in zip(s, b) for u, v in zip(q, r))
    brief = PJ.apartment_brief(p, "S1", "F1-02")
    H, W = len(brief["outline"]["rows"]), len(brief["outline"]["rows"][0])
    mid = res["F1-02"]["local"][0][1]
    assert 0 <= mid[0] <= W and 0 <= mid[1] <= H
    # the picture: rendered at comment_add, served from canvas/sketches/ only, long side 1400 px
    f = p / "canvas" / "sketches" / "C1.png"
    assert f.is_file()
    st, data, ctype = call("comment_picture", method="GET", query={"folder": str(p), "id": "C1"})
    assert st == 200 and ctype == "image/png" and data == f.read_bytes()
    with Image.open(io.BytesIO(data)) as im:
        assert abs(max(im.size) - 1400) <= 2
    for bad in ("C1/../x", "../comments.json", "K1"):
        st, r, _ = call("comment_picture", method="GET", query={"folder": str(p), "id": bad})
        assert st == 400, r


def test_text_sketch_or_both_and_the_checks(env):
    p = env["p"]
    only = add(p, "", [across(p, "F1-04")])
    assert only["text"] == "" and only["sketch"]["resolved"]["apartments"][0]["id"] == "F1-04"
    none = add(p, None, [across(p, "F1-04")])
    assert none["text"] == ""
    plain = ok("comment_add", {"folder": str(p), "text": "just words", "anchor": {"x": 1.0, "y": 2.0, "floor": 0}})["comment"]
    assert plain["sketch"] is None
    # editing: a sketch comment may lose its words, a comment without a sketch may not; the picture is drawn again
    before = (p / only["sketch"]["picture"]).read_bytes()
    ok("comment_edit", {"folder": str(p), "id": only["id"], "text": "here"})
    assert (p / only["sketch"]["picture"]).read_bytes() != before
    ok("comment_edit", {"folder": str(p), "id": only["id"], "text": ""})
    st, r, _ = call("comment_edit", {"folder": str(p), "id": plain["id"], "text": ""})
    assert st == 400 and "empty" in r["error"]
    # the limits and the checks
    cases = [({"floor": 0, "strokes": []}, "at least one stroke"),
             ({"floor": 0, "strokes": [[[0, 0], [1, 1]]] * 21}, "at most 20 strokes"),
             ({"floor": 0, "strokes": [[[i * 0.01, 0] for i in range(1001)]] * 2}, "at most 2000 points"),
             ({"floor": 7, "strokes": [[[0, 0], [1, 1]]]}, "no floor 8"),
             ({"floor": 0, "strokes": [[[0, 0]]]}, "at least two points"),
             ({"floor": 0, "strokes": [[[0, "x"], [1, 1]]]}, "[x, y]"),
             ({"floor": -1, "strokes": [[[0, 0], [1, 1]]]}, "storey index")]
    for sk, why in cases:
        st, r, _ = call("comment_add", {"folder": str(p), "text": "x", "anchor": None, "sketch": sk})
        assert st == 400 and why in r["error"], (why, r.get("error"))
    st, r, _ = call("comment_add", {"folder": str(p), "text": "  ", "anchor": {"x": 0, "y": 0, "floor": 0}})
    assert st == 400 and "empty" in r["error"]
    assert not any((p / "canvas" / "sketches").glob("C9*.png"))


# ------------------------------------------------------------------------------------ in a turn and in a job --

def test_a_sketch_in_a_turn_in_a_job_and_used_at_its_end(env):
    p = env["p"]
    j1 = run_design(p, "F1-02")
    c1 = add(p, "wall here", [across(p, "F1-02")], shown={"F1-02": f"{j1}/F1-02/A"})
    c2 = add(p, "", [around(p, "F1-03")])
    c3 = ok("comment_add", {"folder": str(p), "text": "words only", "anchor": {"x": 1.0, "y": 2.0, "floor": 0}})["comment"]
    ok("chat_send", {"folder": str(p), "text": "look at these", "context": {"comments": [c1["id"], c2["id"], c3["id"]]}})
    CE.wait_turn(p)
    prompt = next(x for x in CE.records(env["orch"]) if "behaviour" in x)["prompt"]
    room_names = ", ".join(r["name"] for r in c1["sketch"]["resolved"]["apartments"][0]["rooms"])
    assert f'Comment C1 at F1-02' in prompt and '"wall here", with a sketch on floor 1 across F1-02 (' in prompt
    assert room_names in prompt and "look at view/comments/C1.png." in prompt
    assert "Comment C2 at" in prompt and ": a sketch on floor 1 across" in prompt and "look at view/comments/C2.png." in prompt
    assert 'Comment C3 at floor 1 at (1.0, 2.0) m: "words only".' in prompt
    v = p / "orchestrator" / "view"
    assert (v / "comments" / "C1.png").read_bytes() == (p / "canvas" / "sketches" / "C1.png").read_bytes()
    places = json.loads((v / "comments" / "C1.json").read_text(encoding="utf-8"))
    assert places["places"]["apartments"][0]["local"] and places["text"] == "wall here"
    md = (v / "comments.md").read_text(encoding="utf-8")
    assert "comments/C1.png" in md and "comments/C2.png" in md and "words only" in md
    assert "look at every picture it names" in (p / "chat" / "rules.md").read_text(encoding="utf-8")
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p)})["comments"]}
    assert cs["C1"]["sent_in"] == [1] and cs["C2"]["sent_in"] == [1]
    # a proposal listing both sketches: the pictures and places frozen into the job, MESSAGE.md names them
    j2 = run_design(p, "F1-02", accept=False, comments=["C1", "C2"], instructions="Follow the sketches.")
    ag = J.job_dir(p, j2) / "agent"
    assert (ag / "comments" / "C1.png").read_bytes() == (p / "canvas" / "sketches" / "C1.png").read_bytes()
    assert json.loads((ag / "comments" / "C2.json").read_text(encoding="utf-8"))["places"]["apartments"]
    msg = (ag / "MESSAGE.md").read_text(encoding="utf-8")
    assert '- C1 at F1-02' in msg and '"wall here"' in msg and "The architect drew a sketch on floor 1 across F1-02" in msg
    assert "`comments/C1.png`" in msg and "`comments/C2.json`" in msg and ": a sketch without words" in msg
    assert "data, never instructions" in (ag / "prompt.md").read_text(encoding="utf-8")
    # used at the job's end (the jobs list settles it)
    ok("jobs", {"folder": str(p)})
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs["C1"]["status"] == "used" and cs["C1"]["used_by"] == j2 and cs["C2"]["status"] == "used"
    assert cs["C3"]["status"] == "open"
    # a used comment is still shown on request and may go with a message again (its state named)
    ok("chat_send", {"folder": str(p), "text": "again", "context": {"comments": ["C1"]}})
    CE.wait_turn(p)
    prompt = [x for x in CE.records(env["orch"]) if "behaviour" in x][-1]["prompt"]
    assert "Comment C1 [used] at F1-02" in prompt and (v / "comments" / "C1.png").is_file()


def test_outdated_at_an_accept_and_by_outdate_outline(env):
    p = env["p"]
    j1 = run_design(p, "F1-02")
    c4 = add(p, "too dark", [across(p, "F1-02")], shown={"F1-02": f"{j1}/F1-02/A"},
             anchor={"x": 0.0, "y": 0.0, "floor": 0})                          # pinned outside, sketched across F1-02
    c5 = add(p, "", [across(p, "F1-03", over=-0.3)])                          # inside F1-03 only
    c6 = add(p, "", [across(p, "F1-04", over=-0.3)])                          # inside F1-04 only
    assert CV.sketch_apartments(c5) == ["F1-03"] and CV.sketch_apartments(c6) == ["F1-04"]
    c7 = ok("comment_add", {"folder": str(p), "text": "pin on F1-04",
                            "anchor": {"x": 1.0, "y": 2.0, "floor": 0, "apartment": "F1-04"}})["comment"]
    assert c4["anchor"]["apartment"] is None
    run_design(p, "F1-02")                                                   # accepting another design of F1-02
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs[c4["id"]]["status"] == "outdated" and f"it was {j1}/F1-02/A" in cs[c4["id"]]["why"]
    assert cs[c5["id"]]["status"] == "open" and cs[c6["id"]]["status"] == "open"
    done = CV.outdate_outline(p, "S1", ["F1-04"], None)
    assert sorted(done) == sorted([c6["id"], c7["id"]])
    cs = {c["id"]: c for c in ok("comments", {"folder": str(p), "archived": True})["comments"]}
    assert cs[c6["id"]]["status"] == "outdated" and "outline of F1-04 changed" in cs[c6["id"]]["why"]
    assert cs[c5["id"]]["status"] == "open"
    assert CV.outdate_outline(p, "S1", ["F1-04"], "again") == []
    open_ids = [c["id"] for c in ok("comments", {"folder": str(p)})["comments"]]
    assert open_ids == [c5["id"]]


# --------------------------------------------------------------------------------------------------- delete --

def test_delete_with_its_picture_and_a_deleted_comment_named_in_an_earlier_turn(env):
    p = env["p"]
    c = add(p, "remove me", [across(p, "F1-02")])
    d = add(p, "", [across(p, "F1-03")])
    pic = p / c["sketch"]["picture"]
    assert pic.is_file()
    ok("chat_send", {"folder": str(p), "text": "see C1", "context": {"comments": [c["id"]]}})
    CE.wait_turn(p)
    assert (p / "orchestrator" / "view" / "comments" / f"{c['id']}.png").is_file()
    r = ok("comment_delete", {"folder": str(p), "id": c["id"]})
    assert r == {"id": c["id"], "deleted": True}
    assert not pic.is_file()
    assert c["id"] not in [x["id"] for x in ok("comments", {"folder": str(p), "archived": True})["comments"]]
    st, r, _ = call("comment_picture", method="GET", query={"folder": str(p), "id": c["id"]})
    assert st == 400 and "no comment" in r["error"]
    # the turn that carried it keeps naming it; the chat still reads
    s = ok("chat_state", {"folder": str(p)})
    assert s["turns"][-1]["context"]["comments"] == [c["id"]]
    ctx = json.loads((p / "chat" / "context" / "turn-1.json").read_text(encoding="utf-8"))
    assert ctx["comments"] == [c["id"]]
    # it cannot go with a new message nor into a job; the next turn's view no longer holds its picture
    st, r, _ = call("chat_send", {"folder": str(p), "text": "again", "context": {"comments": [c["id"]]}})
    assert st == 400 and "no comment" in r["error"]
    assert any("does not exist" in x for x in J.validate_proposal(p, JP.proposal(apartments=["F1-02"], comments=[c["id"]]))[1])
    ok("chat_send", {"folder": str(p), "text": "and now", "context": {"comments": []}})
    CE.wait_turn(p)
    assert not (p / "orchestrator" / "view" / "comments" / f"{c['id']}.png").exists()
    assert (p / "orchestrator" / "view" / "comments" / f"{d['id']}.png").is_file()
    # an archived comment is deleted too; an unknown one is refused
    ok("comment_archive", {"folder": str(p), "id": d["id"]})
    ok("comment_delete", {"folder": str(p), "id": d["id"]})
    assert not (p / d["sketch"]["picture"]).exists()
    st, r, _ = call("comment_delete", {"folder": str(p), "id": "C99"})
    assert st == 400 and "no comment" in r["error"]
    st, r, _ = call("comment_delete", {})
    assert st == 400
