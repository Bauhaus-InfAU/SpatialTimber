"""The chat with the orchestrator (T018, H043; `DESIGN.md` sections 2 and 7): the prompt's three
blocks, the reply, the brief changes listed, the undo of everything outside the allowed paths, the resumed conversation,
the desk tool (proposals, option cards, the archive search), option cards and the automatic turn of a choice, stop, the
time limit, the refusals while a turn runs, and the shipped adapter.

Only a fake orchestrator (`studio_fakes/fake_orchestrator.py`) is started, through the adapter path of Claude Code
(an agent list named by `STC_STUDIO_ORCHESTRATOR_AGENTS`); it prints Claude's stream-json events, so the parsing
under test is the real one. No real agent is called. The jobs part (WP2) is used when it imports; otherwise a small
stand-in module takes its place (validation, proposals as jobs in state proposed, events) and the fake writes its
proposals into the outbox by hand, since a stand-in cannot reach the desk tool's own process.
"""
from __future__ import annotations

import importlib
import json
import os
import shutil
import sys
import time
import types
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import brief as BR
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import project as PJ

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
MASTER = config.library_root() / "floorplan-designer" / "design"
EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"   # neutral test building (R4)
N0 = sum(len(fl["units"]) for fl in json.loads(EXPORT.read_text(encoding="utf-8"))["options"][0]["floors"])   # apartments of option 0 (19)
FAKE = Path(__file__).with_name("studio_fakes") / "fake_orchestrator.py"
JOBS = "stc_studio.jobs"
NEEDED = ("validate_proposal", "add_proposal", "events_since", "option_cards", "write_view")


def _real_jobs() -> bool:
    try:
        m = importlib.import_module(JOBS)
    except Exception:   # noqa: BLE001
        return False
    return all(callable(getattr(m, n, None)) for n in NEEDED)


REAL_JOBS = _real_jobs() and not os.environ.get("STUDIO_TEST_STAND_IN")   # set it to test with the stand-in


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None, **kw):
    st, r = call(path, body, **kw)
    assert st == 200, r
    return r


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def template(tmp_path_factory):
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    sub = {"key": "G1-1", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"), "selection": {"combo": 0, "floors": []},
           "floors": o["floors"], "supports": o.get("supports"), "generator": {"commit": None}, "chosenAt": "2026-10-18T10:00:00Z"}
    folder = tmp_path_factory.mktemp("tpl") / "proj"
    ok("project_new", {"name": "Chat test", "folder": str(folder)})
    ok("subdivision_choose", {"folder": str(folder), "subdivision": sub, "doc": dict(d, options=[o], plans=[], current=None)})
    return folder


@pytest.fixture
def proj(template, tmp_path):
    p = tmp_path / "proj"
    shutil.copytree(template, p)
    return p.resolve()


def _stand_in() -> types.ModuleType:
    """The jobs part's five functions of the contract, as small as the chat tests need them."""
    m = types.ModuleType(JOBS)

    def validate_proposal(p, doc):
        probs = []
        if doc.get("kind") not in ("design", "archive", "brief", "analytics", "research"):
            probs.append(f"unknown kind {doc.get('kind')!r}")
        sid = PJ.current(p)
        known = {a["id"] for a in PJ.apartments(p, sid)}
        probs += [f"no apartment {a.get('id')} in {sid}" for a in doc.get("apartments") or [] if a.get("id") not in known]
        probs += [f"{k} is empty" for k in ("title", "summary", "instructions") if not doc.get(k)]
        return (None if probs else dict(doc, subdivision=sid)), probs

    def add_proposal(p, job, turn):
        jid = PJ.next_id(p, "job")
        PJ.write_json(Path(p) / "jobs" / jid / "job.json", dict(job, format="stc-studio-job@1", id=jid,
                                                                  proposed={"turn": turn, "at": PJ.now()}, dismissed=None))
        return jid

    m.validate_proposal = validate_proposal
    m.add_proposal = add_proposal
    m.events_since = lambda p, since: []
    m.option_cards = lambda p: []
    m.write_view = lambda p, v: (Path(v) / "jobs.md").write_text("# Jobs\n\n(stand-in)\n", encoding="utf-8")
    return m


@pytest.fixture
def jobs_mod(monkeypatch):
    if REAL_JOBS:
        return importlib.import_module(JOBS)
    m = _stand_in()
    import stc_studio as pkg
    monkeypatch.setitem(sys.modules, JOBS, m)
    monkeypatch.setattr(pkg, "jobs", m, raising=False)
    return m


@pytest.fixture
def orch(tmp_path, monkeypatch, jobs_mod):
    rec = tmp_path / "calls.jsonl"
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in ("reply", "edit", "propose", "sleep", "fail"):
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"],
                            "default_model": "opus", "needs_confirmation": False,
                            "argv": ["{python}", str(FAKE), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(rec))
    if not REAL_JOBS:
        monkeypatch.setenv("FAKE_ORCH_BY_HAND", "1")

    def use(name):
        monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name)
    use.records = lambda: [json.loads(x) for x in rec.read_text(encoding="utf-8").splitlines()] if rec.is_file() else []
    use.calls = lambda: [x for x in use.records() if "behaviour" in x]
    return use


def wait_done(p, limit=60):
    t0 = time.time()
    while time.time() - t0 < limit:
        s = ok("chat_state", {"folder": str(p)})
        if not s["running"]:
            return s
        time.sleep(0.2)
    raise AssertionError("the turn did not finish")


def wait_for(pred, limit=30):
    t0 = time.time()
    while time.time() - t0 < limit:
        v = pred()
        if v:
            return v
        time.sleep(0.2)
    raise AssertionError("condition not met")


def gone(pid) -> bool:
    import psutil
    try:
        return psutil.Process(pid).status() == psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return True


# ---------------------------------------------------------------------------------------------------- the turns --

def test_turns_prompt_reply_undo_and_resume(proj, orch, jobs_mod, monkeypatch):
    o = proj / "orchestrator"
    apts = {a["id"]: a for a in PJ.apartments(proj, "S1")}
    c1 = ok("comment_add", {"folder": str(proj), "text": "too narrow at the entrance",
                            "anchor": {"x": 3.0, "y": 4.0, "floor": 0, "apartment": "F1-01", "room": {"key": "r2", "name": "living room"},
                                       "design": "J7/F1-01/A"}})["comment"]
    # turn 1: a new conversation, nothing selected
    orch("reply")
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["n"] == 1 and r["turn"]["state"] == "running" and r["turn"]["resumed"] is False
    s = wait_done(proj)
    t1 = s["turns"][-1]
    assert t1["state"] == "done" and t1["reply"] == "Understood: The architect writes: Hello." and t1["cost_usd"] == 0.0421, t1
    assert t1["restored"] == [] and t1["changes"] == [] and t1["duration_s"] == 2.5
    call1 = orch.calls()[-1]
    assert Path(call1["cwd"]).resolve() == o.resolve() and call1["model"] == "opus"
    assert call1["rest"][:2] == ["--add-dir", str((proj / "brief").resolve())] and call1["rest"][2] == "--session-id"
    lines = call1["prompt"].splitlines()
    assert lines[0] == f"[studio] turn 1 (a new conversation: read log.md first); subdivision S1 (G1-1), {N0} apartments."
    assert lines[1].startswith("Since your last turn: this is the first turn")
    assert lines[2] == "Canvas: nothing selected." and lines[3] == CH.brief_line(proj) and lines[3].startswith("Design Brief, lines on as its panel counts them: criteria ")
    assert lines[4] == "The architect writes: Hello." and len(lines) == 5
    assert (proj / "chat" / "logs" / "turn-1.prompt.md").read_text(encoding="utf-8").strip() == call1["prompt"]

    # between the turns: a hand edit of the brief, two job events, an accepted design
    ok("brief_edit", {"folder": str(proj), "op": "tick", "file": "criteria", "id": "max-room-area", "ticked": True})
    monkeypatch.setattr(jobs_mod, "events_since", lambda p, since: ["J7 done (proposals J7/F1-01/A; review accepted 1 of 1)",
                                                                    "The architect accepted J7/F1-01/A."])
    PJ.write_json(proj / "subdivisions" / "S1" / "state.json", {"format": "stc-studio-state@1", "apartments": {
        "F1-01": {"accepted": {"proposal": "J7/F1-01/A", "at": PJ.now(), "outline_key": "x"}, "history": [], "edits": []}}})
    # turn 2: the orchestrator edits the brief and tries what it must not
    orch("edit")
    ctx = {"subdivision": "S1", "selection": [{"apartment": "F1-01"},
                                              {"apartment": "F1-02", "room": {"key": "r3", "name": "bedroom 2"}, "design": "J7/F1-02/A"}],
           "comments": [c1["id"]], "sheet": "J7"}
    r = ok("chat_send", {"folder": str(proj), "text": "Bigger rooms, please.", "context": ctx})
    assert r["turn"]["resumed"] is True
    s = wait_done(proj)
    t2 = s["turns"][-1]
    assert t2["state"] == "done" and "ticked the maximum room areas" in t2["reply"], t2
    call2 = orch.calls()[-1]
    assert call2["rest"][2:] == ["--resume", call1["rest"][3]], "turn 2 resumes the session of turn 1"
    a = apts["F1-01"]
    lines = call2["prompt"].splitlines()
    assert lines[0] == f"[studio] turn 2; subdivision S1 (G1-1), {N0} apartments."
    assert lines[1] == ("Since your last turn: J7 done (proposals J7/F1-01/A; review accepted 1 of 1). The architect accepted J7/F1-01/A. "
                        "Brief changed outside the chat: criteria max-room-area ticked.")
    type_word = {"1r": "1-room", "2r": "2-room", "3r": "3-room", "4r": "4-room", "5r": "5-room"}[a["typeName"]]
    assert lines[2] == (f"Canvas: selected F1-01 ({type_word}, {a['area']:.1f} m², accepted J7/F1-01/A); F1-02 room \"bedroom 2\" "
                        f"(design J7/F1-02/A). Comment {c1['id']} at F1-01 living room (design J7/F1-01/A): "
                        "\"too narrow at the entrance\". Open sheet: J7.")
    assert lines[3].startswith("Design Brief, lines on") and lines[4] == "The architect writes: Bigger rooms, please." and len(lines) == 5
    # the brief changes listed from the files, the id given, the undo
    got = {(c["file"], c["id"], c["change"]) for c in t2["changes"]}
    added = next(c for c in t2["changes"] if c["change"] == "added")
    # the number changed is the maximum hall width's since IN27 (the sizes in the table; before: min-room-area, 14.68 m² to 18 m²)
    assert got == {("criteria", "max-hall-width", "number"), ("criteria", added["id"], "added")}, t2["changes"]
    assert added["section"] == "Light" and t2["ids_given"] == [f"criteria:{added['id']}"]
    num = next(c for c in t2["changes"] if c["change"] == "number")
    # the master's hall width inside the walls (AP50: 1.875 m between the wall centre lines less the wall allowance)
    assert "**1.725 m**" in num["before"] and "**2 m**" in num["after"]
    undone = {x["path"]: x["what"] for x in t2["restored"]}
    assert undone == {"orchestrator/CLAUDE.md": "changed back", "brief/extra.md": "removed (new file)",
                      "orchestrator/scratch.txt": "removed (new file)", "orchestrator/tmpdir/x.txt": "removed (new file)",
                      "orchestrator/tmpdir/": "removed (new folder)", "brief/goals.md": "put back"}, t2["restored"]
    assert (o / "CLAUDE.md").read_text(encoding="utf-8") == CH.ORCH_README
    assert (proj / "brief" / "goals.md").read_bytes() == (MASTER / "goals.md").read_bytes()
    assert not (proj / "brief" / "extra.md").exists() and not (o / "scratch.txt").exists() and not (o / "tmpdir").exists()
    assert "I edited the brief" in (o / "log.md").read_text(encoding="utf-8") and (o / "notes" / "research.md").is_file()
    v = ok("brief_read", {"folder": str(proj)})
    assert next(b for b in v["files"]["criteria"]["blocks"] if b.get("id") == added["id"])["origin"] == "own"
    assert json.loads((proj / "chat" / "turn-2.after.json").read_text(encoding="utf-8")) == BR.snapshot(proj)
    # the comment went with turn 2; the context is stored; the view was written before the turn
    assert PJ.read_json(proj / "canvas" / "comments.json")["comments"][0]["sent_in"] == [2]
    stored = json.loads((proj / "chat" / "context" / "turn-2.json").read_text(encoding="utf-8"))
    assert stored["comments"] == [c1["id"]] and stored["sheet"] == "J7" and stored["selection"][0] == {"apartment": "F1-01", "room": None, "design": None}
    vw = o / "view"
    assert (vw / "context.md").read_text(encoding="utf-8").strip() == lines[2]
    assert "S1 (current)" in (vw / "project.md").read_text(encoding="utf-8")
    am = (vw / "apartments.md").read_text(encoding="utf-8")
    assert sum(1 for x in am.splitlines() if x.startswith("| F")) == N0 and "J7/F1-01/A" in am
    assert (vw / "apartments" / "F1-01" / "board.txt").read_text(encoding="utf-8").startswith("BRIEF S1-F1-01")
    assert json.loads((vw / "apartments" / "F1-01" / "brief.json").read_text(encoding="utf-8"))["id"] == "S1-F1-01"
    assert (vw / "master" / "criteria.md").read_bytes() == (MASTER / "criteria.md").read_bytes()
    assert f"{c1['id']} at F1-01 living room" in (vw / "comments.md").read_text(encoding="utf-8")
    assert (vw / "README.md").is_file() and (vw / "jobs.md").is_file()
    # turn 3: nothing new since turn 2
    monkeypatch.setattr(jobs_mod, "events_since", lambda p, since: [])
    orch("reply")
    ok("chat_send", {"folder": str(proj), "text": "Thanks."})
    assert wait_done(proj)["turns"][-1]["state"] == "done"
    assert orch.calls()[-1]["prompt"].splitlines()[1] == "Since your last turn: nothing new."
    # a new conversation starts a new session
    ok("chat_new", {"folder": str(proj)})
    ok("chat_send", {"folder": str(proj), "text": "Hello again."})
    wait_done(proj)
    last = orch.calls()[-1]
    assert last["rest"][2] == "--session-id" and last["rest"][3] != call1["rest"][3]
    assert last["prompt"].startswith("[studio] turn 5 (a new conversation: read log.md first)")


def test_changed_rules_start_a_new_conversation(proj, orch, monkeypatch, tmp_path):
    """A resumed conversation answers by the rules it began with (seen live, 2026-12-18), so the conversation keeps the
    key of its rules and a turn under other rules starts a new one; one begun before the key was kept counts as other
    rules."""
    orch("reply")
    ok("chat_send", {"folder": str(proj), "text": "Hello."})
    wait_done(proj)
    first = orch.calls()[-1]["rest"]
    st = CH.load_state(proj)
    assert first[2] == "--session-id" and st["rules"] == CH.rules_key() and not CH.rules_stale(st)
    ok("chat_send", {"folder": str(proj), "text": "Again."})
    wait_done(proj)
    assert orch.calls()[-1]["rest"][2:] == ["--resume", first[3]]
    # the rules' text changes: the next turn is a new conversation under the new text
    rules = tmp_path / "rules.md"
    rules.write_text(CH.RULES.read_text(encoding="utf-8") + "\nOne more rule.\n", encoding="utf-8")
    monkeypatch.setattr(CH, "RULES", rules)
    assert CH.rules_stale(CH.load_state(proj))
    r = ok("chat_send", {"folder": str(proj), "text": "And now?"})
    assert r["turn"]["resumed"] is False
    wait_done(proj)
    call = orch.calls()[-1]
    assert call["rest"][2] == "--session-id" and call["rest"][3] != first[3]
    assert call["prompt"].startswith("[studio] turn 3 (a new conversation: read log.md first)")
    assert "One more rule." in (proj / "chat" / "rules.md").read_text(encoding="utf-8")
    st = CH.load_state(proj)
    assert st["rules"] == CH.rules_key() and not CH.rules_stale(st)
    ok("chat_send", {"folder": str(proj), "text": "Thanks."})
    wait_done(proj)
    assert orch.calls()[-1]["rest"][2:] == ["--resume", call["rest"][3]]
    # a conversation of before the key was kept
    st = CH.load_state(proj)
    st.pop("rules")
    CH._save_state(proj, st)
    assert CH.rules_stale(CH.load_state(proj))
    ok("chat_send", {"folder": str(proj), "text": "Still there?"})
    wait_done(proj)
    assert orch.calls()[-1]["rest"][2] == "--session-id"


def _panel_counts(proj) -> dict:
    """What the Design Brief panel shows, worked out as the page does from the answer of `brief`: a file's
    `counts.ticked` of `counts.total` (web BriefPanel `fileSummary`), a group's ticked lines of its lines (the lines
    under one heading: web brief/model `sections`, BriefPanel's `onOfShort`)."""
    out = {}
    for f, d in ok("brief_read", {"folder": str(proj)})["files"].items():
        groups, cur = [], None
        for b in d["blocks"]:
            if b["kind"] == "heading":
                cur = [b["text"], 0, 0]
                groups.append(cur)
            elif b["kind"] == "item" and cur is not None:
                cur[1] += 1 if b["ticked"] else 0
                cur[2] += 1
        out[f] = {"ticked": d["counts"]["ticked"], "total": d["counts"]["total"], "groups": [tuple(g) for g in groups if g[2]]}
    return out


def _line_counts(line: str) -> dict:
    """The numbers the prompt's line gives the agent: {file: (on, total)} and the criteria's groups."""
    import re
    files = {f: (int(a), int(b)) for f, a, b in re.findall(r"(criteria|goals|strategies|measures) (\d+) of (\d+)", line)}
    inner = re.search(r"criteria \d+ of \d+ \((.*?)\), goals", line)
    groups = [(h, int(a), int(b)) for h, a, b in re.findall(r"(?:^|, )([^,]+?) (\d+)/(\d+)", inner.group(1))] if inner else []
    return {"files": files, "groups": groups}


def test_the_agent_is_given_the_counts_the_design_brief_panel_shows(proj, orch):
    """The agent once said 23 criteria are on where the panel says 24: it read `criteria.md` and counted the ticked
    lines itself. The prompt now carries the panel's own counts (a file's lines on, the criteria's groups), in either
    language: the same numbers on the standard, and after one line is switched off and one is added."""
    def agree(why):
        page = _panel_counts(proj)
        line = CH.brief_line(proj)
        got = _line_counts(line)
        assert got["files"] == {f: (v["ticked"], v["total"]) for f, v in page.items()}, (why, line, page)
        assert got["groups"] == page["criteria"]["groups"], (why, line, page["criteria"]["groups"])
        raw = (proj / "brief" / "criteria.md").read_text(encoding="utf-8").splitlines()
        assert got["files"]["criteria"] == (sum(x.startswith(("- [x]", "- [X]")) for x in raw), sum(x.startswith("- [") for x in raw)), why
        return page, line

    page0, line0 = agree("the standard")
    master = MASTER.joinpath("criteria.md").read_text(encoding="utf-8").splitlines()
    on0, all0 = sum(x.startswith("- [x]") for x in master), sum(x.startswith("- [") for x in master)
    assert (page0["criteria"]["ticked"], page0["criteria"]["total"]) == (on0, all0) and on0 < all0
    assert f"criteria {on0} of {all0} (" in line0 and line0.endswith("Say these counts, never your own.")
    assert sum(g[1] for g in page0["criteria"]["groups"]) == on0 and "Room types" not in line0, "the table of room types has no lines"
    # the line stands in the prompt, after the canvas, in English and in German
    for body in ({}, {"lang": "de"}):
        orch("reply")
        ok("chat_send", {"folder": str(proj), "text": "Which criteria are on?", **body})
        assert wait_done(proj)["turns"][-1]["state"] == "done"
        lines = orch.calls()[-1]["prompt"].splitlines()
        assert lines[3] == line0 and lines[2].startswith("Canvas: "), lines
    # one line switched off, one added (on): both sides count the same again, one line more, as many on
    ok("brief_edit", {"folder": str(proj), "op": "tick", "file": "criteria", "id": "loggia-entry", "ticked": False})
    page1, line1 = agree("one line switched off")
    assert page1["criteria"]["ticked"] == on0 - 1 and page1["criteria"]["total"] == all0
    ok("brief_edit", {"folder": str(proj), "op": "add", "file": "criteria", "section": "Light", "text": "**Two windows in the living room.** Every living room has two windows."})
    page2, line2 = agree("and one line added")
    assert (page2["criteria"]["ticked"], page2["criteria"]["total"]) == (on0, all0 + 1) and f"criteria {on0} of {all0 + 1} (" in line2
    light = next(g for g in page2["criteria"]["groups"] if g[0] == "Light")
    assert ("Light", 1, 1) in page0["criteria"]["groups"] and light == ("Light", 2, 2) and "Light 2/2" in line2
    orch("reply")
    ok("chat_send", {"folder": str(proj), "text": "And now?"})
    assert wait_done(proj)["turns"][-1]["state"] == "done"
    assert line2 in orch.calls()[-1]["prompt"].splitlines()


def test_a_german_page_adds_one_line_to_the_prompt(proj, orch):
    """The page sends the language it is shown in (`lang`): German adds one line before the architect's words, English and a
    body without it add none, so the English prompt reads as it always did. The German line also points to the page's
    German names (`chatnames`), a file of the agent's working folder: the table itself is in no prompt."""
    from stc_studio import chatnames as CN
    line = CH.LANG_DE
    assert line.startswith("The page is shown in German: answer in German.") and "view/names_de.md" in line
    counts = CH.brief_line(proj)
    orch("reply")
    ok("chat_send", {"folder": str(proj), "text": "Hallo.", "lang": "de"})
    assert wait_done(proj)["turns"][-1]["state"] == "done"
    prompt = orch.calls()[-1]["prompt"]
    lines = prompt.splitlines()
    assert lines[2:] == ["Canvas: nothing selected.", counts, line, "The architect writes: Hallo."], lines
    names = proj / "orchestrator" / "view" / CN.VIEW_FILE
    assert names.read_text(encoding="utf-8") == CN.text() and "Access and doors = Zugang und Türen" in CN.text()
    assert "Zugang und Türen" not in prompt and len(prompt.encode("utf-8")) < 1500, "the table is read from the file, never sent with a turn"
    for body in ({"lang": "en"}, {}, {"lang": "fr"}):
        orch("reply")
        ok("chat_send", {"folder": str(proj), "text": "Hello.", **body})
        assert wait_done(proj)["turns"][-1]["state"] == "done"
        lines = orch.calls()[-1]["prompt"].splitlines()
        assert line not in lines and lines[-3:] == ["Canvas: nothing selected.", counts, "The architect writes: Hello."], lines
        assert "names_de" not in orch.calls()[-1]["prompt"] and "German" not in orch.calls()[-1]["prompt"], "an English turn carries nothing of it"
    rules = CH.rules_text()
    assert "Answer in the language the page is shown in" in rules and "cards you propose follow the same language" in rules


def test_proposals_option_cards_and_the_automatic_turn(proj, orch):
    o = proj / "orchestrator"
    os.environ["FAKE_ORCH_APT"] = "F1-02"
    try:
        orch("propose")
        ok("chat_send", {"folder": str(proj), "text": "Bedrooms of F1-02 to the courtyard; and which entrance?"})
        s = wait_done(proj)
    finally:
        os.environ.pop("FAKE_ORCH_APT", None)
    t = s["turns"][-1]
    assert t["state"] == "done", t
    kinds = [(c["type"], c["id"]) for c in t["cards"]]
    assert kinds == [("job", "J1"), ("options", "O1")], t["cards"]
    job = t["cards"][0]["job"]
    assert job["state"] == "proposed" and job["kind"] == "design" and job["title"] == "Bedrooms to the courtyard in F1-02"
    assert (proj / "jobs" / "J1" / "job.json").is_file() and not (proj / "jobs" / "J1" / "status.json").exists()
    assert not (proj / "jobs" / "J2").exists()
    desk = [x for x in orch.records() if "desk" in x]
    if REAL_JOBS:   # through the desk tool, in its own process
        good, bad, card = desk
        assert good["rc"] == 0 and good["out"].startswith("RECORDED: Bedrooms to the courtyard in F1-02"), good
        assert bad["rc"] == 2 and bad["out"].startswith("REFUSED:") and "RECORDED" not in bad["out"], bad
        assert t["refused"] == []
    else:            # by hand into the outbox: the server's own validation refuses the bad one
        (card,) = desk
        assert [x["file"] for x in t["refused"]] == ["job-2.json"] and "F9-99" in " ".join(t["refused"][0]["problems"])
    assert card["rc"] == 0 and card["out"].startswith("RECORDED: the options on"), card
    assert [f.name for f in (o / "outbox").iterdir() if f.is_file()] == [] and len(list((o / "outbox" / "done").iterdir())) >= 2
    oc = t["cards"][1]["card"]
    assert oc["question"] == "Which entrance for F1-02?" and [x["key"] for x in oc["options"]] == ["A", "B"]
    assert oc["options"][0]["picture_url"].startswith("/api/studio/card_picture?") and oc["options"][1]["picture_url"] is None
    assert (proj / "chat" / "cards" / "O1" / "A.png").read_bytes() == (o / "notes" / "cand.png").read_bytes()
    st, png = call("card_picture", method="GET", query={"folder": str(proj), "card": "O1", "key": "A"})
    assert st == 200 and png == (o / "notes" / "cand.png").read_bytes()
    for q in ({"card": "O1", "key": "B"}, {"card": "O9", "key": "A"}, {"card": "../x", "key": "A"}):
        st, r = call("card_picture", method="GET", query=dict(q, folder=str(proj)))
        assert st == 400, q
    # The architect chooses B: recorded, and an automatic turn tells the orchestrator
    orch("reply")
    r = ok("option_choose", {"folder": str(proj), "card": "O1", "key": "B"})
    assert r["turn"]["n"] == 2 and r["turn"]["auto"] == {"card": "O1", "key": "B"} and r["choice"]["key"] == "B"
    s = wait_done(proj)
    lines = orch.calls()[-1]["prompt"].splitlines()
    assert lines[-1] == 'The architect chose B ("Open entrance") on "Which entrance for F1-02?".'
    assert lines[2].startswith("Canvas: selected F1-02 (")
    assert s["turns"][-1]["auto"] == {"card": "O1", "key": "B"} and s["turns"][-1]["user"] == lines[-1]
    o1 = next(c for c in s["options"] if c["id"] == "O1")
    assert o1["chosen"]["key"] == "B" and o1["chosen"]["turn"] == 2
    for body in ({"card": "O1", "key": "A"}, {"card": "O9", "key": "A"}):
        st, r = call("option_choose", dict(body, folder=str(proj)))
        assert st == 400, body


def test_desk_tool_in_process(proj, jobs_mod, monkeypatch, capsys, tmp_path):
    o = proj / "orchestrator"
    monkeypatch.chdir(o)
    good = {"kind": "design", "title": "A new layout for F1-03", "apartments": [{"id": "F1-03", "start": "new"}], "floors": [],
            "summary": "The architect wants a new layout.", "instructions": "Draw a new layout.", "comments": [],
            "agent": "claude-code", "model": "opus", "why_agent": "a simple outline", "review": True, "supersedes": None}
    (o / "notes" / "good.json").write_text(json.dumps(good), encoding="utf-8")
    (o / "notes" / "bad.json").write_text(json.dumps(dict(good, apartments=[{"id": "F9-99", "start": "new"}], summary="")), encoding="utf-8")
    run = (lambda *a: (DK.main(["--project", str(proj), *a]), capsys.readouterr().out))
    rc, out = run("propose", "notes/good.json")
    assert rc == 0 and out.strip() == "RECORDED: A new layout for F1-03 (waits for the architect's confirmation)"
    (f,) = [x for x in (o / "outbox").iterdir() if x.is_file()]
    assert f.name.startswith("job-") and json.loads(f.read_text(encoding="utf-8")) == good
    rc, out = run("propose", "notes/bad.json")
    assert rc == 2 and out.splitlines() and all(x.startswith("REFUSED: ") for x in out.splitlines()) and "F9-99" in out
    outside = tmp_path / "outside.json"
    outside.write_text(json.dumps(good), encoding="utf-8")
    rc, out = run("propose", str(outside))
    assert rc == 2 and "outside the orchestrator's folder" in out
    rc, out = run("propose", "notes/missing.json")
    assert rc == 2 and "does not exist" in out
    # option cards
    (o / "notes" / "one.json").write_text(json.dumps({"question": "?", "options": [{"key": "A", "title": "a"}]}), encoding="utf-8")
    rc, out = run("options", "notes/one.json")
    assert rc == 2 and "2 to 6 options" in out
    (o / "notes" / "dup.json").write_text(json.dumps({"question": "?", "options": [
        {"key": "A", "title": "a", "picture": "../brief/criteria.md"}, {"key": "A", "title": ""}]}), encoding="utf-8")
    rc, out = run("options", "notes/dup.json")
    assert rc == 2 and "lies outside" in out and "used twice" in out and "title is empty" in out
    (o / "notes" / "two.json").write_text(json.dumps({"question": "Which?", "options": [{"key": "A", "title": "a"}, {"key": "B", "title": "b"}],
                                                      "about": {"apartments": ["F1-01"]}}), encoding="utf-8")
    rc, out = run("options", "notes/two.json")
    assert rc == 0 and out.startswith("RECORDED: the options on \"Which?\"")
    # the archive search: written to view/similar/<apt>-<k>/, kept across searches
    from stc.floorplan import similar as SM
    seen = []

    def search(brief, home=None, *, n=5, out_dir=None, **kw):
        seen.append((brief["id"], n))
        Path(out_dir).mkdir(parents=True, exist_ok=True)
        (Path(out_dir) / "similar.json").write_text("{}", encoding="utf-8")
        return {"n": n}
    monkeypatch.setattr(SM, "search", search)
    monkeypatch.setattr(SM, "text", lambda res: f"{res['n']} candidates (stand-in)")
    rc, out = run("similar", "F1-01", "--n", "3")
    assert rc == 0 and "view/similar/F1-01-1/" in out and "3 candidates (stand-in)" in out and seen == [("S1-F1-01", 3)]
    rc, out = run("similar", "F1-01")
    assert rc == 0 and (o / "view" / "similar" / "F1-01-1" / "similar.json").is_file() and (o / "view" / "similar" / "F1-01-2").is_dir()
    rc, out = run("similar", "F9-99")
    assert rc == 2 and "has no apartment 'F9-99'" in out and "F1-01" in out
    # the view writer keeps the searches
    from stc_studio import view as VW
    VW.write(proj, "Canvas: nothing selected.")
    assert (o / "view" / "similar" / "F1-01-1" / "similar.json").is_file()


def test_desk_propose_without_the_jobs_part(proj, monkeypatch, capsys):
    import stc_studio as pkg
    monkeypatch.setitem(sys.modules, JOBS, None)
    monkeypatch.delattr(pkg, "jobs", raising=False)
    o = proj / "orchestrator"
    monkeypatch.chdir(o)
    (o / "notes" / "j.json").write_text(json.dumps({"kind": "design"}), encoding="utf-8")
    rc = DK.main(["--project", str(proj), "propose", "notes/j.json"])
    out = capsys.readouterr().out
    assert rc == 2 and out.startswith("REFUSED: the studio cannot take job proposals yet")


def test_stop_time_limit_failure_and_refusals(proj, orch, monkeypatch):
    import psutil
    orch("sleep")
    ok("chat_send", {"folder": str(proj), "text": "Take your time."})
    rec = wait_for(lambda: next((x for x in orch.records() if "child" in x), None))
    pid, child = rec["pid"], rec["child"]
    assert psutil.pid_exists(pid) and psutil.pid_exists(child)
    s = ok("chat_state", {"folder": str(proj)})
    assert s["running"] and s["live"]["n"] == 1 and s["live"]["texts"] == ["Starting."] and s["live"]["changes"] == []
    # while it runs: no panel edits, no reset, no building, no brief changes accepted, no second message, no new conversation
    for path, body, words in (("brief_edit", {"op": "tick", "file": "criteria", "id": "max-room-area", "ticked": True}, "answering"),
                              ("brief_reset", {}, "answering"), ("project_building", {"building": {}}, "answering"),
                              ("chat_send", {"text": "again"}, "still answering"), ("chat_new", {}, "still answering")):
        st, r = call(path, dict(body, folder=str(proj)))
        assert st == 400 and words in r["error"], (path, r)
    with pytest.raises(ValueError):
        BR.apply_changes(proj, [])
    # allowed: reading the brief, commenting
    assert ok("brief_read", {"folder": str(proj)})["chat_running"] is True
    ok("comment_add", {"folder": str(proj), "text": "while it works", "anchor": {"x": 1.0, "y": 1.0, "floor": 0}})
    # a card the agent writes into the outbox by hand is taken while the turn runs
    PJ.write_json(proj / "orchestrator" / "outbox" / "options-hand.json",
                  {"question": "Now?", "options": [{"key": "A", "title": "yes"}, {"key": "B", "title": "no"}]})
    time.sleep(CH.FRESH_S + 0.2)
    s = ok("chat_state", {"folder": str(proj)})
    assert [(c["type"], c["id"]) for c in s["turns"][-1]["cards"]] == [("options", "O1")]
    # stop ends only that process tree
    r = ok("chat_stop", {"folder": str(proj)})
    assert r == {"stopping": True, "n": 1}
    wait_for(lambda: gone(pid) and gone(child), 20)
    assert psutil.pid_exists(os.getpid())
    s = wait_done(proj)
    assert s["turns"][-1]["state"] == "stopped" and s["turns"][-1]["error"] == "stopped by the architect"
    ok("brief_edit", {"folder": str(proj), "op": "tick", "file": "criteria", "id": "max-room-area", "ticked": True})
    assert ok("chat_stop", {"folder": str(proj)})["stopping"] is False
    # the time limit
    monkeypatch.setenv("STC_STUDIO_TURN_TIMEOUT_S", "2")
    ok("chat_send", {"folder": str(proj), "text": "Again, slowly."})
    rec = wait_for(lambda: [x for x in orch.records() if "child" in x][1:])[0]
    s = wait_done(proj, 60)
    t = s["turns"][-1]
    assert t["state"] == "failed" and t["error"].startswith("no answer after 2 s"), t
    wait_for(lambda: gone(rec["pid"]) and gone(rec["child"]), 20)
    monkeypatch.delenv("STC_STUDIO_TURN_TIMEOUT_S")
    # a failing agent
    orch("fail")
    ok("chat_send", {"folder": str(proj), "text": "Go."})
    t = wait_done(proj)["turns"][-1]
    assert t["state"] == "failed" and "exit code 3" in t["error"] and "something went wrong" in t["error"]
    st, r = call("chat_send", {"folder": str(proj), "text": "  "})
    assert st == 400
    st, r = call("chat_send", {"folder": str(proj), "text": "x", "context": {"selection": [{"apartment": "F9-99"}]}})
    assert st == 400 and "F9-99" in r["error"]


# --------------------------------------------------------------------------------------------- the adapter --

def test_shipped_adapter_and_rules():
    """The shipped orchestrator: Claude Code headless with opus, confined (--restricted), no bypass, Bash only through
    the desk tool's rule, the web tools named, the brief folder added, resumable."""
    from stc.floorplan import agents as AG
    doc = json.loads((Path(__import__("stc_studio").__file__).resolve().parent / "orchestrator_agents.json").read_text(encoding="utf-8"))
    ad = doc["agents"]["claude-code"]
    argv = ad["argv"]
    assert "--restricted" in argv and "--strict-mcp-config" in argv and "-p" in argv and "--no-session-persistence" not in argv
    assert not any("dangerously" in a or "bypass" in a.lower() for a in argv)
    assert argv[argv.index("--tools") + 1].split(",") == ["Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch"]
    assert argv[argv.index("--permission-mode") + 1] == "acceptEdits" and argv[argv.index("--permission-prompts") + 1] == "none"
    assert argv[argv.index("--disallowedTools") + 1] == "PowerShell"
    assert argv[argv.index("--add-dir") + 1] == "{brief_dir}" and argv[argv.index("--append-system-prompt-file") + 1] == "{prompt_file}"
    allowed = ad["allowed_tools"]
    assert [x for x in allowed if x.startswith("Bash")] == ["Bash(python ../desk-tools/studio.py:*)"]
    assert {"WebSearch", "WebFetch", "Read", "Write", "Edit", "Glob", "Grep"} <= set(allowed)
    assert ad["models"] == ["opus"] and ad["default_model"] == "opus" and ad["needs_confirmation"] is False
    assert ad["session_argv"] == {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]}
    cmd = AG.argv(dict(ad, name="claude-code", executable=""), model="opus", prompt="hi", prompt_file="r.md", run_dir=".",
                  last_message="l.md", role="orchestrator")
    assert "{brief_dir}" in cmd and "r.md" in cmd and "{rules}" not in cmd and "Bash(python ../desk-tools/studio.py:*)" in cmd
    # the rules go as a file, never as an argument: with the turn's prompt they are longer than a Windows command line
    assert "--append-system-prompt" not in argv
    rules = (Path(__import__("stc_studio").__file__).resolve().parent / "orchestrator_rules.md").read_text(encoding="utf-8")
    for words in ("python ../desk-tools/studio.py propose", "python ../desk-tools/studio.py options",
                  "python ../desk-tools/studio.py similar", "log.md", "never say a job runs", "Codex Astra only for drawing",
                  "credits are limited and shared", "no engineering jargon",
                  # the names the architect reads (H084): a job is a task, the brief the Design Knowledge
                  'say "task" for a job', '"Design Knowledge" for the brief', "\"design sheet\" for a job's sheet"):
        assert words in rules, words
    assert chr(0x2014) not in rules, "no em dashes"


def test_context_step_and_subdivision_left_out(proj):
    """The chat and task bar (IN82 part 5, H310): the step shown goes with the message as its name; with the
    subdivision's chip removed the turn names no subdivision rather than the current one; anything else is refused."""
    sid = PJ.current(proj)
    assert sid
    apt = PJ.apartments(proj, sid)[0]["id"]
    plain = CH._context(proj, {"subdivision": sid, "selection": [], "comments": [], "sheet": None})
    assert plain["subdivision"] == sid and "step" not in plain and "left_out" not in plain
    # no subdivision given at all: the current one, as before
    assert CH._context(proj, {"selection": []})["subdivision"] == sid
    with_step = CH._context(proj, {"subdivision": sid, "selection": [{"apartment": apt}], "comments": [], "sheet": None, "step": "Apartments"})
    assert with_step["step"] == "Apartments"
    assert CH.canvas_text(proj, with_step).startswith("Canvas: Step shown: Apartments. selected " + apt)
    assert "subdivision " + sid in CH.studio_line(proj, 3, with_step["subdivision"], True)
    left = CH._context(proj, {"subdivision": None, "selection": [{"apartment": apt}], "comments": [], "sheet": None, "left_out": ["subdivision"]})
    assert left["subdivision"] is None and left["left_out"] == ["subdivision"]
    assert left["selection"][0]["apartment"] == apt, "the selection is still checked against the current subdivision"
    line = CH.studio_line(proj, 3, left["subdivision"], True, True)
    assert line == "[studio] turn 3; the architect left the subdivision out of this message." and sid not in line
    for bad in ({"step": "Refine"}, {"left_out": ["selection"]}, {"left_out": "subdivision"}):
        with pytest.raises(CH.ChatError):
            CH._context(proj, dict({"selection": []}, **bad))
