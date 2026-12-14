"""The seams that let a feature of the studio avoid the sealed files (T018 E0, H107; EXTEND.md 3.4 and
section 7): `extend/seams.py` (brief_parts, write_view, events_since, plan_flags, the card hooks, preview mode),
`extend/cards.py` (the cards of the parts, `card_act`), the desk verb `card`, the chips of the parts in the chat's
context.

The example part (`studio_fakes/example_part.py`, marks the architect pins on an apartment) uses every seam and is
registered as `load_parts` and the server would register it; the tests prove that it reaches the job folder, the
orchestrator's view, the events, the sheet, the designs list, the edit bar and a card with the architect's click, that a
failing part takes nothing else down, and that a part in a package of its own loads with its route.

Rebuild R2 (hub port of the R1-dropped file): the tests of the preview mode and of the studio-change scope (sealed files)
left with layer 2 (H19); they are listed in `local/rebuild/R2/move_map.md`.

Only fake agents and the archive stand-in are used, in temporary folders; the clone's `archive/` is checked unchanged.
"""
from __future__ import annotations

import json
import shutil
import sys
import types
from pathlib import Path

import pytest

from stc import config
import stc_studio as SN
from stc_studio import app as A
from stc_studio import approvals as AP
from stc_studio import archive_add as AA
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import view as VW
from stc_studio import worker as W
from stc_studio import cards as PC
from stc_studio import seams as SM

FAKES = Path(__file__).with_name("studio_fakes")
sys.path.insert(0, str(FAKES))
import archive_env as AE   # noqa: E402
import example_part as EX   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
NEXT = Path(SN.__file__).resolve().parent


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


def register(monkeypatch, name: str, mod) -> None:
    """A part registered as `load_parts` and the server register one named in `PART_NAMES`: its module among the parts,
    its state, its routes served."""
    monkeypatch.setitem(SN._modules, name, mod)
    monkeypatch.setitem(SN.PARTS, name, f"{len(getattr(mod, 'ROUTES', {}))} routes")
    for (method, path), fn in getattr(mod, "ROUTES", {}).items():
        monkeypatch.setitem(A._state["routes"], (method, path), ("studio", fn))


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    monkeypatch.delenv(SM.PREVIEW_ENV, raising=False)
    monkeypatch.delenv(SM.PREVIEW_OF_ENV, raising=False)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    home = tmp_path / "home"
    AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home, "tmp": tmp_path, "mp": monkeypatch}
    W.wait(timeout=30)
    W.clear()
    q.close()


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def ingest(p, n=1, user="The architect's words"):
    st = CH.load_state(p)
    if not any(t["n"] == n for t in st["turns"]):
        st["turns"].append({"n": n, "at": "2026-10-21T10:00:00", "user": user, "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    return next(t for t in st["turns"] if t["n"] == n)


# ------------------------------------------------------------------------------------- the example part --

def test_the_example_part_reaches_every_seam(env, capsys):
    p, mp = env["p"], env["mp"]
    j0 = run(p, apartments=["F1-02"])                       # a design before the part is in: the baseline
    base_sheet = ok("job_sheet", {"folder": str(p), "job": j0})["result"]["plans"]
    base_designs = ok("designs", {"folder": str(p)})["apartments"]["F1-02"]["designs"]
    assert all(r["plan_flags"] == [] for r in base_sheet + base_designs), "no part, no flags"

    register(mp, "example_part", EX)
    # its own data, through its own route (the architect's click on the page)
    r = ok("example_mark", {"folder": str(p), "apartment": "F1-02", "words": "quiet side"})
    assert r["mark"]["id"] == "M1" and json.loads((p / "example_part" / "marks.json").read_text())["marks"][0]["words"] == "quiet side"
    st, r = call("example_mark", {"folder": str(p), "apartment": "F9-99", "words": "x"})
    assert st == 400 and "F9-99" in r["error"]

    # brief_parts: the job's folder carries the optional part; the record names what was added
    j1 = run(p, apartments=["F1-02", "F1-03"])
    d = J.job_dir(p, j1)
    b2 = json.loads((d / "agent" / "apts" / "F1-02" / "brief.json").read_text(encoding="utf-8"))
    b3 = json.loads((d / "agent" / "apts" / "F1-03" / "brief.json").read_text(encoding="utf-8"))
    assert b2["neighbours"] == [{"room": "quiet side", "apartment": "F1-02", "wall": "the example's mark"}]
    assert "neighbours" not in b3
    rec = json.loads((d / "frozen" / "brief_parts.json").read_text(encoding="utf-8"))
    assert rec["apartments"] == {"F1-02": {"neighbours": "example_part"}} and rec["refused"] == []
    # the brief everything else reads is unchanged (outline key, the apartment's own brief.json)
    own = json.loads((p / "subdivisions" / "S1" / "apartments" / "F1-02" / "brief.json").read_text(encoding="utf-8"))
    assert "neighbours" not in own
    assert J.load_job(p, j1)["apartments"][0]["outline_key"] == J.load_job(p, j0)["apartments"][0]["outline_key"]
    from stc.floorplan import tools as TL
    assert "Neighbour: quiet side of F1-02 behind the example's mark" in TL.board_text(b2)

    # write_view: its file in the orchestrator's view, the other parts' files kept
    VW.write(p)
    v = p / "orchestrator" / "view"
    assert (v / "example_part.md").read_text(encoding="utf-8").splitlines()[2] == "- M1 on F1-02: quiet side"
    assert (v / "settings.md").is_file() and (v / "jobs.md").is_file() and not list(v.glob("*-error.md"))

    # events_since: joined with the jobs' events (sorted by their times); none after a later `since`
    ev = J.events_since(p, None)
    assert "The architect marked F1-02: quiet side." in ev and f"The architect confirmed {j1} (Claude Opus)." in ev
    assert "The architect marked F1-02: quiet side." not in J.events_since(p, "2999-01-01T00:00:00")

    # plan_flags: beside the check in the sheet and the designs list; valid, target and check unchanged
    sheet = ok("job_sheet", {"folder": str(p), "job": j0})["result"]["plans"]
    # (the drawing's furniture may arrive from the measure worker between the two reads: not the part's doing)
    diff = {k for k in set(sheet[0]) | set(base_sheet[0]) if sheet[0].get(k) != base_sheet[0].get(k)}
    assert diff <= {"plan_flags", "drawing"} and "plan_flags" in diff, diff
    for k in ("valid", "target", "check", "outcome", "verdict", "fits", "why", "accepted", "measured", "project_checks"):
        assert sheet[0].get(k) == base_sheet[0].get(k), k
    flags = sheet[0]["plan_flags"]
    assert flags == [{"part": "example_part", "words": "example: F1-02 is marked \"quiet side\"", "tone": "bad"},
                     {"part": "example_part", "words": "example: only 2 rooms", "tone": "info"}]
    rows = {x["id"]: x for x in ok("designs", {"folder": str(p)})["apartments"]["F1-02"]["designs"]}
    assert rows[f"{j0}/F1-02/A"]["plan_flags"] == flags
    (before,) = [x for x in base_designs if x["id"] == f"{j0}/F1-02/A"]
    for k in ("valid", "target", "check", "outcome", "verdict", "fits", "why", "accepted", "measured"):
        assert rows[f"{j0}/F1-02/A"].get(k) == before.get(k), k
    other = {x["id"]: x for x in ok("designs", {"folder": str(p)})["apartments"]["F1-03"]["designs"]}
    assert other[f"{j1}/F1-03/A"]["plan_flags"] == [{"part": "example_part", "words": "example: only 2 rooms", "tone": "info"}]

    # the edit bar: the draft of an apartment being edited
    body = {"folder": str(p), "subdivision": "S1", "apartment": "F1-02"}
    o = ok("edit_open", dict(body, **{"from": f"{j0}/F1-02/A"}))
    assert ok("edit_state", body)["plan_flags"] == []                  # no draft yet
    ok("edit_check", dict(body, **{"from": f"{j0}/F1-02/A", "plan": o["plan"], "ops": [], "seq": 1}))
    W.wait(timeout=60)
    es = ok("edit_state", body)
    assert es["plan_flags"][0] == {"part": "example_part", "words": "example: F1-02 is marked \"quiet side\"", "tone": "bad"}
    assert SM.plan_of(p, "S1/F1-02/draft")["kind"] == "draft"

    # a card: the desk verb posts it, the chat shows it, only the architect's click acts
    (p / "orchestrator" / "notes" / "card.json").write_text(json.dumps({"apartment": "F1-04", "words": "south light"}), encoding="utf-8")
    rc = DK.main(["--project", str(p), "card", "example_part", "notes/card.json"])
    out = capsys.readouterr().out
    assert rc == 0 and out.startswith('RECORDED: card "Mark F1-04" of the part example_part (waits for the architect\'s click: Mark it, or Not now')
    assert not EX.marks_of(p, "F1-04"), "the desk verb applies nothing"
    t = ingest(p)
    assert t["cards"] == [{"type": "part", "id": "O1", "part": "example_part"}] and not t.get("refused")
    cs = CH.state(p)
    (c,) = [c for tt in cs["turns"] for c in tt["cards"] if c["type"] == "part"]
    pc = c["part_card"]
    assert pc["state"] == "open" and pc["title"] == "Mark F1-04" and pc["actions"] == [{"key": "apply", "label": "Mark it"}]
    assert pc["picture_url"].endswith("card=O1&key=picture")
    st, ctype, data = A.call_route("GET", "/api/studio/card_picture", {"folder": str(p), "card": "O1", "key": "picture"}, None)
    assert st == 200 and ctype == "image/png" and data == EX._png()
    assert not EX.marks_of(p, "F1-04")
    r = ok("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert r["card"]["state"] == "done" and r["card"]["acted"]["words"] == "M2 on F1-04"
    (m,) = EX.marks_of(p, "F1-04")
    assert m["by"] == {"card": "O1"}
    ev = J.events_since(p, None)
    assert "The architect clicked Mark it on card O1 (example_part): M2 on F1-04." in ev and "The architect marked F1-04 (from card O1): south light." in ev
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert st == 400 and "O1 is done, not open" in r["error"]
    assert len(EX.marks_of(p, "F1-04")) == 1


def test_a_card_acts_only_on_martins_click_and_says_why_not(env, capsys):
    p, mp = env["p"], env["mp"]
    register(mp, "example_part", EX)
    notes = p / "orchestrator" / "notes"

    def desk(*args):
        rc = DK.main(["--project", str(p), "card", *args])
        return rc, capsys.readouterr().out

    (notes / "bad.json").write_text(json.dumps({"apartment": "F9-99", "words": ""}), encoding="utf-8")
    rc, out = desk("example_part", "notes/bad.json")
    assert rc == 2 and "REFUSED: no apartment 'F9-99'" in out and "REFUSED: the words of a mark" in out
    rc, out = desk("no_such_part", "notes/bad.json")
    assert rc == 2 and "the studio has no part 'no_such_part'" in out and "example_part" in out
    rc, out = desk("jobs", "notes/bad.json")
    assert rc == 2 and "the part jobs takes no cards" in out
    rc, out = desk("Bad Name!", "notes/bad.json")
    assert rc == 2 and "name a part of the studio" in out
    assert not list((p / "orchestrator" / "outbox").glob("card-*.json"))

    for n, apt in ((1, "F1-02"), (2, "F1-03"), (3, "F1-04")):
        (notes / f"c{n}.json").write_text(json.dumps({"apartment": apt, "words": f"mark {n}"}), encoding="utf-8")
        assert desk("example_part", f"notes/c{n}.json")[0] == 0
    # a card file the part refuses at the ingest (the project changed between the verb and the ingest)
    EX.add(p, "F1-03", "by hand", "martin")
    t = ingest(p)
    assert [c["id"] for c in t["cards"]] == ["O1", "O2"]
    assert [x["problems"] for x in t["refused"]] == [["F1-03 is marked already"]]
    # the click: an action the card does not offer, an unknown card, no GET route
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "delete"})
    assert st == 400 and "offers apply, not_now" in r["error"]
    st, r = call("card_act", {"folder": str(p), "card": "O9", "action": "apply"})
    assert st == 400 and "O9 is no card" in r["error"]
    st, r = call("card_act", {"folder": str(p)})
    assert st == 400
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "apply"}, method="GET")
    assert st in (404, 405) and all(not (m == "GET" and "card_act" in path) for m, path in A._state["routes"])
    # a card the part refuses now (marked by hand since it was posted): refused in words, the card stays open
    EX.add(p, "F1-02", "by hand too", "martin")
    st, r = call("card_act", {"folder": str(p), "card": "O1", "action": "apply"})
    assert st == 400 and "O1 cannot be applied now: F1-02 is marked already" in r["error"]
    assert PC.load(p)["cards"]["O1"]["state"] == "open" and "marked already" in PC.load(p)["cards"]["O1"]["problem"]
    # Not now closes it without the part
    r = ok("card_act", {"folder": str(p), "card": "O1", "action": "not_now"})
    assert r["card"]["state"] == "dismissed"
    assert "The architect dismissed card O1 (example_part); nothing was applied." in J.events_since(p, None)
    # a part whose action fails: the card stays open with the words
    mp.setattr(EX, "card_action", lambda *a: 1 / 0)
    st, r = call("card_act", {"folder": str(p), "card": "O2", "action": "apply"})
    assert st == 400 and "ZeroDivisionError" in r["error"] and PC.load(p)["cards"]["O2"]["state"] == "open"
    # nothing in the desk tool runs a part's action; the verb only writes to the outbox
    src = (NEXT / "desk.py").read_text(encoding="utf-8")
    assert "card_action" not in src and "cards as PC" not in src and "PC.act" not in src and "SM.card_part" not in src


def test_brief_parts_add_only_missing_optional_parts(env):
    p, mp = env["p"], env["mp"]
    greedy = types.ModuleType("greedy_part")
    greedy.ROUTES = {}
    greedy.brief_parts = lambda p_, job, apt: {"windows": [{"side": "S", "line": 0, "from": 1, "to": 3}], "outline": {"rows": []},
                                               "extra": {"x": 1}, "entrance_wall": [], "supports": "x" * (SM.MAX_PART_BYTES + 10),
                                               "shafts": {1, 2}}
    second = types.ModuleType("second_part")
    second.ROUTES = {}
    second.brief_parts = lambda p_, job, apt: {"windows": [], "orientation": {"north_deg": 10}}
    broken = types.ModuleType("broken_part")
    broken.ROUTES = {}
    broken.brief_parts = lambda p_, job, apt: 1 / 0
    wrong = types.ModuleType("wrong_part")
    wrong.ROUTES = {}
    wrong.brief_parts = lambda p_, job, apt: ["windows"]
    for n, m in (("greedy_part", greedy), ("second_part", second), ("broken_part", broken), ("wrong_part", wrong)):
        register(mp, n, m)
    j = run(p, apartments=["F1-02"])
    d = J.job_dir(p, j)
    b = json.loads((d / "agent" / "apts" / "F1-02" / "brief.json").read_text(encoding="utf-8"))
    own = json.loads((p / "subdivisions" / "S1" / "apartments" / "F1-02" / "brief.json").read_text(encoding="utf-8"))
    assert b["windows"] == [{"side": "S", "line": 0, "from": 1, "to": 3}] and b["orientation"] == {"north_deg": 10}
    assert b["outline"] == own["outline"] and b["entrance_wall"] == own["entrance_wall"] and b.get("extra") == own.get("extra")
    assert "supports" not in b or b["supports"] == own.get("supports")
    rec = json.loads((d / "frozen" / "brief_parts.json").read_text(encoding="utf-8"))
    assert rec["apartments"] == {"F1-02": {"windows": "greedy_part", "orientation": "second_part"}}
    words = {(x["part"], x["key"]): x["words"] for x in rec["refused"]}
    assert "no optional part" in words[("greedy_part", "outline")] and "no optional part" in words[("greedy_part", "extra")]
    assert "larger than" in words[("greedy_part", "supports")] and "not JSON" in words[("greedy_part", "shafts")]
    assert "has 'windows' already" in words[("second_part", "windows")]
    assert "ZeroDivisionError" in words[("broken_part", None)] and "must answer {key: value}" in words[("wrong_part", None)]
    assert "frozen" not in [x.name for x in (d / "agent").iterdir()], "the record lies outside the agent's folder"
    # the given apartments are not changed (new dicts)
    apts = [{"id": "F1-02", "brief": {"id": "x"}}]
    out, _ = SM.brief_parts(p, {"id": "J9", "kind": "design"}, apts)
    assert apts == [{"id": "F1-02", "brief": {"id": "x"}}] and out[0]["brief"]["windows"]


def test_a_failing_part_takes_nothing_down(env):
    p, mp = env["p"], env["mp"]
    j = run(p, apartments=["F1-02"])
    bad = types.ModuleType("bad_part")
    bad.ROUTES = {}
    for name in ("brief_parts", "write_view", "events_since", "plan_flags"):
        setattr(bad, name, lambda *a, _n=name: (_ for _ in ()).throw(RuntimeError(f"{_n} is broken")))
    register(mp, "bad_part", bad)
    VW.write(p)
    v = p / "orchestrator" / "view"
    assert "write_view is broken" in (v / "bad_part-error.md").read_text(encoding="utf-8") and (v / "settings.md").is_file()
    ev = J.events_since(p, None)
    assert any("the events of the part bad_part could not be read: RuntimeError: events_since is broken" in e for e in ev)
    assert f"The architect confirmed {j} (Claude Opus)." in ev
    plans = ok("job_sheet", {"folder": str(p), "job": j})["result"]["plans"]
    assert plans[0]["valid"] is not None and plans[0]["plan_flags"][0]["tone"] == "info" and "bad_part: could not be read" in plans[0]["plan_flags"][0]["words"]
    j2 = run(p, apartments=["F1-03"])                      # a job is still written, the failure recorded
    rec = json.loads((J.job_dir(p, j2) / "frozen" / "brief_parts.json").read_text(encoding="utf-8"))
    assert rec["apartments"] == {} and "brief_parts is broken" in rec["refused"][0]["words"]
    # a part's flags are cut and cleaned: at most MAX_FLAGS, words without new lines, unknown tones read bad
    many = types.ModuleType("many_part")
    many.ROUTES = {}
    many.plan_flags = lambda p_, pid: [{"words": f"line\n {i}", "tone": "loud"} for i in range(30)] + [7, {"no": "words"}, ""]
    mp.delitem(SN._modules, "bad_part")
    register(mp, "many_part", many)
    fl = SM.plan_flags(p, f"{j}/F1-02/A")
    assert len(fl) == SM.MAX_FLAGS and fl[0] == {"part": "many_part", "words": "line 0", "tone": "bad"}


def test_chips_of_the_parts_go_with_the_message(env):
    p, mp = env["p"], env["mp"]
    register(mp, "example_part", EX)
    ctx = CH._context(p, {"subdivision": "S1", "selection": [], "comments": [], "sheet": None,
                          "parts": [{"part": "example_part", "key": "M1", "words": "the mark M1 on F1-02,\n quiet side"}]})
    assert ctx["parts"] == [{"part": "example_part", "key": "M1", "words": "the mark M1 on F1-02, quiet side"}]
    assert CH.canvas_text(p, ctx) == "Canvas: Example_part: the mark M1 on F1-02, quiet side."
    for bad, words in (({"part": "no_part", "key": "k", "words": "w"}, "no part 'no_part'"), ({"part": "example_part", "key": "k"}, "{part, key, words}")):
        with pytest.raises(CH.ChatError, match=words.replace("{", r"\{").replace("}", r"\}")):
            CH._context(p, {"parts": [bad]})
    with pytest.raises(CH.ChatError, match="list"):
        CH._context(p, {"parts": "x"})
    assert "parts" not in CH._context(p, {"subdivision": "S1"})


# ------------------------------------------------------------------------- a part in a package of its own --

def test_a_part_in_a_package_of_its_own_loads_with_its_route(tmp_path):
    # copied into a package of its own, load_parts loads it as any part, with its route
    pkg = tmp_path / "h107_parts"
    pkg.mkdir()
    (pkg / "__init__.py").write_text("", encoding="utf-8")
    shutil.copyfile(FAKES / "example_part.py", pkg / "example_part.py")
    sys.path.insert(0, str(tmp_path))
    try:
        parts, routes, modules = SN.load_parts(("example_part",), package="h107_parts")
    finally:
        sys.path.remove(str(tmp_path))
    assert parts == {"example_part": "1 routes"} and ("POST", "/api/studio/example_mark") in routes
    for hook in ("brief_parts", "write_view", "events_since", "plan_flags", "validate_card", "card_action", "card_content", "card_picture"):
        assert callable(getattr(modules["example_part"], hook)), hook


def test_the_cards_part_is_served():
    assert SN.PARTS["cards"] == "1 routes" and ("POST", "/api/studio/card_act") in A._state["routes"]
