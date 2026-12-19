"""The design agents take the architect's windows only when they ask (T018, H157; step W3 of WINDOWS.md,
decision AP61 amending AP32; EXTEND.md 3.4 and 4.1): the job option `windows` (`ignore` by default, `respect`, `place`)
validated with the architect's words, kept by the job record, answered on the card and changed there by the architect (`job_windows`);
the default changes nothing (the job's briefs and MESSAGE.md byte for byte as without the part); `respect` writes the
brief part `windows` in each apartment's own grid (mirrored frames included, checked against the building on every floor
of the test project); `place` adds the section of MESSAGE.md and the agent's suggestion file is read as W1's steps, each
checked, nothing written; the words for the agents and the orchestrator.

Projects lie in temporary folders; the T2-core export (the test project's building) is read only. No agent is started:
the queue takes nothing, the job folders are written by the confirm and read here.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import tools as TL
from stc_studio import app as A
import stc_studio as SN
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import window_jobs as WJ
from stc_studio import windows as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
import windows_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
NEXT = Path(__import__("stc_studio").__file__).resolve().parent
G = 0.625
SAID = "respect my windows on floor 1"
# floor 1: one window on the mirrored F1-03 (sx -1), one across the wall between F1-04 and F1-05; floor 2: one on F2-04
# (sy -1). The building's grid (windows.py): F1-03's facade is N 6 from -9 to -2, F1-04 and F1-05 share S -16 at x = 7,
# F2-04's facade is N 6 from 1 to 7 (T2-core, R4).
OPS = [{"op": "add", "floor": 1, "side": "N", "line": 6, "from": -4, "to": -2},
       {"op": "add", "floor": 1, "side": "S", "line": -16, "from": 5, "to": 9, "sill_m": 0.0, "head_m": 2.4},
       {"op": "add", "floor": 2, "side": "N", "line": 6, "from": 2, "to": 5}]


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, json.loads(data)


@pytest.fixture()
def proj(tmp_path, monkeypatch):
    """Option 0 of the T2-core export as S1 on building B1 (fixed), the fake agents, a queue that starts nothing."""
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc.pop("building", None)
    doc.pop("building_locked", None)
    doc["buildings"] = [{"id": "B1", "created": "2026-10-18T10:00:00", "from": None, "building": WF.buildings()[0]["building"]}]
    doc["subdivisions"][0]["building"] = "B1"
    (p / "project.json").write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    yield p
    q.close()


def with_windows(p):
    W.edit(p, "B1", OPS)
    return p


def propose(p, apartments, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=apartments, **kw))
    assert probs == [], probs
    return J.add_proposal(p, doc, 1)


def confirmed(p, apartments, **kw) -> Path:
    jid = propose(p, apartments, **kw)
    J.confirm(p, jid)
    return J.job_dir(p, jid)


def brief_of(d: Path, apt: str) -> dict:
    return json.loads((d / "agent" / "apts" / apt / "brief.json").read_text(encoding="utf-8"))


# ------------------------------------------------------------------------------------------------ the frame --

def test_every_facade_side_of_every_floor_lands_on_its_apartments_facade_mirrored_frames_too():
    """A window on every facade stretch of the building, on each of the three floors: each apartment's brief gets exactly
    its facade (the brief's edges of kind facade), the 144 sides of each floor are shared out without a gap, every side
    lies where the frame puts it in world metres (X = sx (x G + ox), Y = sy (y G + oy)), and back to the building's grid
    each is the window it came from. The mirrored apartments F1-03, F2-01, F2-07, F3-06 (sx -1) and F1-01, F2-04 (sy -1) included."""
    data = JP.t2core()
    b = WF.buildings()[0]["building"]
    st = W.stretches(b)
    floor_of = {a["id"]: a["floor"] for a in data["apartments"]}
    mirrored = set()
    mid = {"S": lambda line, k: ((k + 0.5) * G, line * G), "N": lambda line, k: ((k + 0.5) * G, line * G),
           "W": lambda line, k: (line * G, (k + 0.5) * G), "E": lambda line, k: (line * G, (k + 0.5) * G)}
    for fl in (1, 2, 3):
        wins = [dict(s, id=f"W{n}", floor=fl, sill_m=None, head_m=None) for n, s in enumerate(st, 1)]
        world = {}
        for w in wins:
            for k in range(w["from"], w["to"]):
                world[(round(mid[w["side"]](w["line"], k)[0], 4), round(mid[w["side"]](w["line"], k)[1], 4))] = (w["id"], w["side"])
        seen = 0
        for aid, br in sorted(data["briefs"].items()):
            if floor_of[aid] != fl - 1:
                continue
            fr = br["extra"]["canonical_frame"]["value"]
            if fr["sx"] == -1 or fr["sy"] == -1:
                mirrored.add(aid)
            got = WJ.to_brief(wins, br, 0.9, 2.25)
            sides = [(w["id"], w["side"], w["line"], x) for w in got for x in range(w["from"], w["to"])]
            assert {s[1:] for s in sides} == WJ.facade_sides_of(br), aid
            assert all((w["sill_m"], w["head_m"]) == (0.9, 2.25) for w in got)
            seen += len(sides)
            flip = {"sx": {"E": "W", "W": "E"}, "sy": {"N": "S", "S": "N"}}
            for wid, side, line, k in sides:
                x, y = mid[side](line, k)
                X, Y = round(fr["sx"] * (x + fr["ox"]), 4), round(fr["sy"] * (y + fr["oy"]), 4)
                bside = side
                if fr["sx"] == -1:
                    bside = flip["sx"].get(bside, bside)
                if fr["sy"] == -1:
                    bside = flip["sy"].get(bside, bside)
                assert world.get((X, Y)) == (wid, bside), (aid, side, line, k, X, Y)
            for w in got:
                back = WJ.to_building(w, br)
                src = next(s for s in wins if s["id"] == w["id"])
                assert back["side"] == src["side"] and back["line"] == src["line"]
                assert src["from"] <= back["from"] < back["to"] <= src["to"]
        assert seen == len(W.facade_sides(b)) == 144, fl   # 2 x 58 + 2 x 22 sides less 2 x 8 on the cores
    assert mirrored == {"F1-03", "F2-01", "F2-07", "F3-06", "F1-01", "F2-04"}


# ---------------------------------------------------------------------------------------------- the option --

def test_the_option_is_validated_with_the_architects_words(proj):
    p = proj
    ok = lambda **kw: J.validate_proposal(p, JP.proposal(apartments=["F1-02"], **kw))   # noqa: E731
    doc, probs = ok()
    assert probs == [] and "windows" not in doc and "windows_dropped" not in doc, "the default: nothing in the record"
    doc, probs = ok(windows="ignore")
    assert probs == [] and "windows" not in doc
    doc, probs = ok(windows="respect", windows_because=f"  {SAID} ")
    assert probs == [] and (doc["windows"], doc["windows_because"]) == ("respect", SAID)
    doc, probs = ok(windows="place", windows_because="place windows too")
    assert probs == [] and doc["windows"] == "place"
    # without the architect's words: dropped to ignore, the proposal stands (as the review of DP25)
    doc, probs = ok(windows="place")
    assert probs == [] and "windows" not in doc and doc["windows_dropped"] is True
    doc, probs = ok(windows="respect", windows_because="   ")
    assert probs == [] and "windows" not in doc and doc["windows_dropped"] is True
    _, probs = ok(windows="yes", windows_because=SAID)
    assert probs == ["windows must be one of ignore, respect, place, got 'yes'"]
    _, probs = ok(windows=True, windows_because=SAID)
    assert probs == ["windows must be one of ignore, respect, place, got True"]
    _, probs = J.validate_proposal(p, JP.proposal(kind="research", windows="respect", windows_because=SAID))
    assert probs == ["windows belong to a design or archive job (a research job designs no apartment): leave windows out"]
    _, probs = J.validate_proposal(p, JP.proposal(kind="analytics", apartments=["F1-02"], windows="respect", windows_because=SAID))
    assert "windows belong to a design or archive job (a analytics job designs no apartment): leave windows out" in probs


def test_the_record_the_card_and_the_architects_change(proj):
    p = proj
    j1 = propose(p, ["F1-02"])
    rec = J.load_job(p, j1)
    assert not any(k.startswith("windows") for k in rec), "ignore: the record is as before"
    v = J.job_view(p, j1)
    assert (v["windows"], v["windows_because"], v["windows_dropped"], v["windows_by"]) == ("ignore", None, False, None)
    j2 = propose(p, ["F1-04"], windows="respect", windows_because=SAID)
    rec = J.load_job(p, j2)
    assert (rec["windows"], rec["windows_because"]) == ("respect", SAID)
    j3 = propose(p, ["F1-03"], windows="place")
    v = J.job_view(p, j3)
    assert (v["windows"], v["windows_dropped"]) == ("ignore", True)
    # the jobs list answers it for the card
    st, r = call("jobs", {"folder": str(p)})
    assert st == 200 and {x["id"]: x["windows"] for x in r["jobs"]} == {j1: "ignore", j2: "respect", j3: "ignore"}
    # The architect's change on the card, before the confirm
    st, r = call("job_windows", {"folder": str(p), "job": j1, "windows": "place"})
    assert st == 200 and (r["windows"], r["windows_by"], r["windows_because"]) == ("place", "architect", None)
    st, r = call("job_windows", {"folder": str(p), "job": j2, "windows": "ignore"})
    assert st == 200 and (r["windows"], r["windows_by"], r["windows_because"]) == ("ignore", "architect", None)
    assert "windows" not in J.load_job(p, j2) and J.load_job(p, j2)["windows_by"] == "architect"
    st, r = call("job_windows", {"folder": str(p), "job": j1, "windows": "all"})
    assert st == 400 and r["error"] == "windows must be one of ignore, respect, place, got 'all'"
    jr = J.add_proposal(p, J.validate_proposal(p, JP.proposal(kind="research"))[0], 1)
    st, r = call("job_windows", {"folder": str(p), "job": jr, "windows": "respect"})
    assert st == 400 and r["error"] == f"{jr} is a research job; windows belong to a design or archive job"
    J.confirm(p, j1)
    st, r = call("job_windows", {"folder": str(p), "job": j1, "windows": "ignore"})
    assert st == 400 and r["error"] == f"{j1} is waiting; the windows are chosen before the confirm"
    assert J.load_job(p, j1)["windows"] == "place"


# ---------------------------------------------------------------------------------------------- the default --

def test_ignore_changes_nothing_in_the_job_folder(proj, monkeypatch):
    """With windows on the facade and the default option, the job's briefs, MESSAGE.md and the record of the brief parts
    are byte for byte those of a studio without the part `window_jobs` (as before W3)."""
    p = with_windows(proj)
    apts = ["F1-02", "F1-03", "F1-04"]
    now = confirmed(p, apts)
    nowx = confirmed(p, apts, windows="ignore")
    monkeypatch.delitem(SN._modules, "window_jobs")
    before = confirmed(p, apts)
    for apt in apts:
        f = ("agent", "apts", apt, "brief.json")
        assert now.joinpath(*f).read_bytes() == before.joinpath(*f).read_bytes() == nowx.joinpath(*f).read_bytes(), apt
        assert "windows" not in brief_of(now, apt)
    for d in (now, nowx, before):
        assert not (d / "frozen" / JF.BRIEF_PARTS).exists()
    msg = {d: (d / "agent" / "MESSAGE.md").read_text(encoding="utf-8").replace(d.name, "J?") for d in (now, nowx, before)}
    assert msg[now] == msg[before] == msg[nowx] and "## Windows" not in msg[now]
    assert (now / "agent" / "prompt.md").read_text(encoding="utf-8").replace(now.name, "J?") == \
        (before / "agent" / "prompt.md").read_text(encoding="utf-8").replace(before.name, "J?")


# ---------------------------------------------------------------------------------------------- respect --

def test_respect_gives_each_brief_its_windows_in_its_own_grid(proj):
    p = with_windows(proj)
    d = confirmed(p, ["F1-02", "F1-03", "F1-04", "F1-05", "F2-04"], windows="respect", windows_because=SAID)
    # F1-03 is mirrored (sx -1, its x 0 at the building's x -1.25 m): building cells i -4..-3 are its cells x 1..0; its
    # facade N 22 of the brief
    assert brief_of(d, "F1-03")["windows"] == [{"id": "W1", "side": "N", "line": 22, "from": 0, "to": 2, "sill_m": 0.9, "head_m": 2.25}]
    # the window across the wall between F1-04 and F1-05 (building i = 7) gives each its part, with its own heights
    assert brief_of(d, "F1-04")["windows"] == [{"id": "W2", "side": "S", "line": 0, "from": 7, "to": 9, "sill_m": 0.0, "head_m": 2.4}]
    assert brief_of(d, "F1-05")["windows"] == [{"id": "W2", "side": "S", "line": 0, "from": 0, "to": 2, "sill_m": 0.0, "head_m": 2.4}]
    # F2-04 is mirrored the other way (sy -1): the building's north facade is the south side of its brief
    assert brief_of(d, "F2-04")["windows"] == [{"id": "W3", "side": "S", "line": 0, "from": 1, "to": 4, "sill_m": 0.9, "head_m": 2.25}]
    assert "windows" not in brief_of(d, "F1-02"), "no window of the architect's on its facade: no part"
    rec = json.loads((d / "frozen" / JF.BRIEF_PARTS).read_text(encoding="utf-8"))
    assert rec["apartments"] == {a: {"windows": "window_jobs"} for a in ("F1-03", "F1-04", "F1-05", "F2-04")} and rec["refused"] == []
    # the apartment's own brief and the outline keys stay as they were
    own = json.loads((p / "subdivisions" / "S1" / "apartments" / "F1-03" / "brief.json").read_text(encoding="utf-8"))
    assert "windows" not in own
    # the tools print the given window and draw it; the window measures come back to judge
    assert "Given window: side N line 22 from 0 to 2, sill_m 0.9, head_m 2.25" in TL.board_text(brief_of(d, "F1-03"))
    msg = (d / "agent" / "MESSAGE.md").read_text(encoding="utf-8")
    assert "## Windows\n\n" + JF.WINDOWS_WORDS["respect"] + f" The architect's words: \"{SAID}\"." in msg
    assert "plans/<apartment>/<letter>.windows.json" not in msg


def test_a_brief_frozen_at_confirm_does_not_take_later_windows(proj):
    p = with_windows(proj)
    d = confirmed(p, ["F1-02"], windows="respect", windows_because=SAID)
    W.edit(p, "B1", [{"op": "add", "floor": 1, "side": "S", "line": -16, "from": -13, "to": -11}])
    assert "windows" not in brief_of(d, "F1-02")
    d2 = confirmed(p, ["F1-02"], windows="respect", windows_because=SAID)
    assert brief_of(d2, "F1-02")["windows"] == [{"id": "W4", "side": "S", "line": 0, "from": 1, "to": 3, "sill_m": 0.9, "head_m": 2.25}]


# ---------------------------------------------------------------------------------------------- place --

def test_place_reads_the_agents_suggestion_as_steps_of_w1_and_writes_nothing(proj):
    p = with_windows(proj)
    d = confirmed(p, ["F1-03", "F1-05"], windows="place", windows_because="place windows too")
    msg = (d / "agent" / "MESSAGE.md").read_text(encoding="utf-8")
    assert "## Windows\n\n" + JF.WINDOWS_WORDS["place"] + " The architect's words: \"place windows too\"." in msg
    assert brief_of(d, "F1-03")["windows"][0]["id"] == "W1", "place respects the given windows too"
    jid = d.name
    assert WJ.suggestions(p, jid) == {"job": jid, "windows": [], "why": {}, "problems": []}, "no file: nothing"
    store = p / "windows" / "B1.json"
    before = store.read_bytes()
    sug = {"format": WJ.SUGGESTION_FORMAT, "why": "A window for the bedroom and one for the children.",
           "windows": [{"side": "N", "line": 22, "from": 3, "to": 5, "room": "Bedroom", "why": "light for the bed"},
                       {"side": "N", "line": 22, "from": 5, "to": 7, "sill_m": 0.5, "head_m": 2.25},
                       {"side": "W", "line": 0, "from": 0, "to": 2},                       # the brief's W side is the wall to F1-04
                       {"side": "N", "line": 22, "from": 0, "to": 2},                      # over the architect's W1
                       {"side": "N", "line": 22, "from": 4, "to": 6},                      # over the first suggestion
                       {"side": "N", "line": 22, "from": 2.5, "to": 3}]}
    f = d / "agent" / "plans" / "F1-03" / "A.windows.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(sug), encoding="utf-8")
    (d / "agent" / "plans" / "F1-05").mkdir(parents=True, exist_ok=True)
    (d / "agent" / "plans" / "F1-05" / "B.windows.json").write_text("{not json", encoding="utf-8")
    (d / "agent" / "plans" / "F1-02").mkdir(parents=True, exist_ok=True)
    (d / "agent" / "plans" / "F1-02" / "A.windows.json").write_text(json.dumps(sug), encoding="utf-8")
    r = WJ.suggestions(p, jid)
    # F1-03 mirrored (sx -1): its x 3..4 are the building's i -6..-7, x 5..6 are -8..-9
    assert [x["op"] for x in r["windows"]] == [
        {"op": "add", "floor": 1, "side": "N", "line": 6, "from": -7, "to": -5, "sill_m": None, "head_m": None},
        {"op": "add", "floor": 1, "side": "N", "line": 6, "from": -9, "to": -7, "sill_m": 0.5, "head_m": 2.25}]
    assert [(x["apartment"], x["letter"], x["room"], x["why"]) for x in r["windows"]] == [
        ("F1-03", "A", "Bedroom", "light for the bed"), ("F1-03", "A", None, None)]
    assert r["why"] == {"F1-03/A": "A window for the bedroom and one for the children."}
    w = "plans/F1-03/A.windows.json, window"
    assert r["problems"][0] == "plans/F1-02/A.windows.json: F1-02 is not an apartment of " + jid
    assert r["problems"][1:5] == [
        f"{w} 3: it is not all on the apartment's facade (the brief's edges of kind facade)",
        f"{w} 4: it lies over a window the architect drew (a given window stays as it is)",
        f"{w} 5: it overlaps window 1 of this file",
        f"{w} 6: from must be a whole number of grid steps"]
    assert r["problems"][5].startswith("plans/F1-05/B.windows.json: not readable JSON")
    assert len(r["problems"]) == 6
    # each step is one W1 takes as it is (W4 applies it on the architect's click), and nothing was written
    assert store.read_bytes() == before
    W.edit(p, "B1", [x["op"] for x in r["windows"]])
    assert sorted(w["id"] for w in W.load(p, "B1")["windows"]) == ["W1", "W2", "W3", "W4", "W5"]
    # a job with respect has no suggestions, whatever its folder holds
    d2 = confirmed(p, ["F1-03"], windows="respect", windows_because=SAID)
    f2 = d2 / "agent" / "plans" / "F1-03" / "A.windows.json"
    f2.parent.mkdir(parents=True, exist_ok=True)
    f2.write_text(json.dumps(sug), encoding="utf-8")
    assert WJ.suggestions(p, d2.name) == {"job": d2.name, "windows": [], "why": {}, "problems": []}


# ---------------------------------------------------------------------------------------------- the words --

def test_the_words_for_the_agents_and_the_orchestrator():
    proto = (NEXT / "job_protocol.md").read_text(encoding="utf-8")
    assert "## 12. Windows (only when the architect asked for them)" in proto
    sec = proto.split("## 12. Windows", 1)[1]
    for words in ("Keep every wall out of them", "`plans/<apartment>/<letter>.windows.json`", WJ.SUGGESTION_FORMAT,
                  "The studio applies none of them"):
        assert words in sec, words
    for kind in ("design", "archive"):
        prompt = (NEXT / "prompts" / f"{kind}.md").read_text(encoding="utf-8")
        assert "Windows: without a `windows` part in a brief and without a section \"Windows\" in MESSAGE.md" in prompt, kind
    rules = (NEXT / "orchestrator_rules.md").read_text(encoding="utf-8")
    line = next(x for x in rules.splitlines() if x.startswith("- `windows` (design and archive)"))
    for words in ("`ignore`", "`respect`", "`place`", "`windows_because`", "never on your own judgement",
                  "respect the windows", "design around my windows", "place windows too"):
        assert words in line, words
