"""The windows' clash and information flags (T018, H155; step W2 of WINDOWS.md, AP61, AP34):
`stc_studio.window_flags` on the golden file the page checks too (`apps/studio/web/tests/fixtures/windows/flags.json`: the
gable bays of the frame and every rule on hand-made floors and on floor 1 of the test project), and the part `windows`
answering them through the seam `plan_flags` beside the tools' check: in the job sheet, the designs list and the edit
bar, in plain words, red for a clash, grey for information, never changing `valid`, `target` or the check's words; no
windows, no flags.

Projects lie in temporary folders; only fake agents and the archive stand-in are used; the clone's `archive/` is checked
unchanged.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
import stc_studio as SN
from stc_studio import chat as CH
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import window_flags as F
from stc_studio import windows as WN
from stc_studio import worker as W
from stc_studio import seams as SM

FAKES = Path(__file__).with_name("studio_fakes")
sys.path.insert(0, str(FAKES))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402
import windows_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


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


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


# ------------------------------------------------------------------------------------------- the golden file --

def test_the_golden_file_is_current():
    assert WF.FLAGS_OUT.is_file(), f"missing {WF.FLAGS_OUT}: write it with windows_fixture.py"
    fx = json.loads(WF.FLAGS_OUT.read_text(encoding="utf-8"))
    assert json.loads(json.dumps(WF.build_flags())) == fx, "the golden file is not what the server answers: write it again (windows_fixture.py)"
    assert len(fx["cases"]) == 26 and [len(g["bays"]) for g in fx["gables"]] == [2, 3, 0]


def test_every_rule_on_the_golden_floors():
    fx = json.loads(WF.FLAGS_OUT.read_text(encoding="utf-8"))
    by = {c["name"]: [(f["kind"], f["tone"], f["words"]) for f in c["flags"]] for c in fx["cases"]}
    assert ("clash", "bad", "the wall between A1 and A2 ends in W1") in by["a wall between two apartments ends in a window"]
    assert not [f for f in by["a wall between two apartments ends at a window's end"] if f[0] == "clash"]
    assert ("clash", "bad", "the wall between Living room and Bedroom ends in W1") in by["a wall between two rooms ends in a window"]
    assert not [f for f in by["two windows touching at a wall: no clash"] if f[0] == "clash"]
    assert not [f for f in by["an Open kitchen opening onto its room is no wall"] if f[0] == "clash"]
    assert not [f for f in by["a room line is no wall"] if f[0] == "clash"]
    assert ("clash", "bad", "a free-standing wall in Studio ends in W1") in by["a free-standing wall ends in a window"]
    # a window in front of the loggia lights no room (AP62); per wall (AP65) the studio behind it keeps its walls without
    # a window glazed, its wall to the loggia too, so it has light enough
    assert by["in front of the loggia"] == [("loggia", "info", "W1 lies in front of the loggia, which is open: it lights no room")]
    assert by["a bathroom window, nothing else on the apartment's facade"] == []
    assert [f[0] for f in by["behind the gable bracing, and a window on a long side that is not"]] == ["gable"]
    assert ("clash", "bad", "the wall between A1 and the hall ends in W1") in by["a wall to the hall"]
    names = {c["name"]: c["flags"] for c in fx["cases"]}
    assert not any("A1" in f["apartments"] for f in names["an apartment without windows has no flags"]), "A1 has no window: no flag of it"
    # H160: the plan editor's open kitchen (a Kitchen opened by a room line) is one space with its living room; per wall
    # (AP65) every room there has a wall without a window, glazed: no flag, walled or not
    assert by["a kitchen opened by room lines is one space with its living room (H160)"] == []
    assert by["the same kitchen walled is a space of its own (H160)"] == []
    assert by["a studio lit only from its loggia has no window: no automatic glazing (AP62)"] == [
        ("loggia", "info", "W1 lies in front of the loggia, which is open: it lights no room")], "the studio: its wall to the loggia glazed"
    assert by["heights of its own: a French window"] == []
    # a small window on a wall: the room's other walls without one count as glazed (AP65), no flag
    assert not [f for f in by["a wall between two rooms ends in a window"] if f[0] in ("eighth", "no_window")]
    # AP65: a room with no outside wall has no window; a small window on a room's only outside wall gives less than an
    # eighth; outside walls shorter than 1.25 m without a window are not glazed
    assert by["a room with no outside wall has no window (AP65)"] == [("no_window", "info", "Bedroom has no window")]
    assert by["a small window on a room's only outside wall: less than an eighth (AP65)"] == [
        ("eighth", "info", "Bedroom has 0.84 m² of window for 14.06 m² of floor, less than one eighth")]
    assert by["outside walls shorter than 1.25 m without a window are not glazed (AP65)"] == [("no_window", "info", "Bedroom has no window")]
    # floor 1 of the test project, the windows as drawn: F1-04's living room and F1-05's studio, each with one window on
    # its only outside wall, have less than an eighth; F1-07's children's rooms and its living room behind the loggia,
    # their walls without a window glazed, have enough (AP65)
    assert [(k, w) for k, _t, w in by["test project, floor 1: the windows H153 drew"] if k in ("eighth", "no_window")] == [
        ("eighth", "Living room has 3.38 m² of window for 34.38 m² of floor, less than one eighth"),
        ("eighth", "Studio has 1.69 m² of window for 26.37 m² of floor, less than one eighth")]
    # floor 1 of the test project: the windows as drawn, and five more placed on purpose
    t = by["test project, floor 1: and five more placed to clash on purpose"]
    assert [w for k, _t, w in t if k == "clash"] == [
        "the wall between F1-04 and F1-05 ends in W9", "the wall between Bedroom and Children ends in W10",
        "the wall between Children 1 and Children 2 ends in W11", "the wall between Open kitchen and Loggia ends in W13"]
    assert not [f for f in by["test project, floor 1: the windows H153 drew"] if f[0] == "clash"]


def test_square_metres_rounded_half_up_as_the_page_rounds():
    assert [F.m2(v) for v in (3.125, 0.84375, 34.381875, 0, 12.5)] == ["3.13", "0.84", "34.38", "0.00", "12.50"]
    assert F.rnd(-2.5, 0) == -2.0 and F.rnd(0.00005) == 0.0001


def test_the_tone_and_words_rules_hold_on_every_case():
    fx = json.loads(WF.FLAGS_OUT.read_text(encoding="utf-8"))
    for c in fx["cases"]:
        for f in c["flags"]:
            assert f["tone"] == ("bad" if f["kind"] == "clash" else "info"), (c["name"], f)
            assert (f["at"] is not None) == (f["kind"] == "clash"), (c["name"], f)
            assert f["words"] and len(f["words"]) <= SM.MAX_FLAG_CHARS and "—" not in f["words"], (c["name"], f)


# ------------------------------------------------------------------------- the seam: sheet, list, edit bar --

def _boundary_window(p, sid: str) -> tuple[dict, str, str]:
    """A window on floor 1 across the wall between two apartments on the building's long facade at the smallest y: the
    window, the apartment to its left and the one to its right."""
    sub = PJ.subdivision(p, sid)
    ids = {(a["floor"], a["unitId"]): a["id"] for a in sub["apartments"]}
    units = [(ids[(0, u["id"])], [(q["x"], q["y"]) for q in u["rings"][0]]) for u in sub["floors"][0]["units"]]
    y0 = min(y for _a, r in units for _x, y in r)
    spans = []
    for aid, r in units:
        xs = [x for (x, y), (x2, y2) in zip(r, r[1:] + r[:1]) if abs(y - y0) < 1e-6 and abs(y2 - y0) < 1e-6 for x in (x, x2)]
        if xs:
            spans.append((min(xs), max(xs), aid))
    spans.sort()
    for (a0, a1, left), (b0, _b1, right) in zip(spans, spans[1:]):
        if abs(a1 - b0) < 1e-6 and a1 - a0 > 1.3:
            k = round(a1 / F.G)
            return {"id": "W1", "floor": 1, "side": "S", "line": round(y0 / F.G), "from": k - 2, "to": k + 1, "sill_m": None,
                    "head_m": None, "by": "architect", "at": "2026-10-28T10:00:00"}, left, right
    raise AssertionError("no two apartments side by side on the long facade")


def test_the_flags_beside_the_check_in_the_sheet_the_list_and_the_edit_bar(env):
    p = env["p"]
    assert "windows" in [part for part, _fn in SM.hook("plan_flags")] and SN.PARTS.get("windows")
    win, left, right = _boundary_window(p, "S1")
    jid = run(p, apartments=[left])
    pid = f"{jid}/{left}/A"
    base = ok("job_sheet", {"folder": str(p), "job": jid})["result"]["plans"]
    base_rows = ok("designs", {"folder": str(p)})["apartments"][left]["designs"]
    assert all(r["plan_flags"] == [] for r in base + base_rows), "no windows, no flags"

    # the window across the wall between the two apartments (written as the route writes it)
    PJ.write_json(p / "windows" / "B1.json", {"format": WN.FORMAT, "building": "B1", "next": 2, "windows": [win], "history": []})
    said = f"the wall between {left} and {right} ends in W1"
    want = {"part": "windows", "words": said, "tone": "bad",
            "words_code": {"text": said, "code": "flag.wall_between", "params": {"a": left, "b": right, "win": "W1"}}}
    sheet = ok("job_sheet", {"folder": str(p), "job": jid})["result"]["plans"]
    (row,) = [x for x in sheet if x.get("id") == pid] or sheet[:1]
    assert want in row["plan_flags"], row["plan_flags"]
    assert all(f["part"] == "windows" and f["tone"] in ("bad", "info") for f in row["plan_flags"])
    (brow,) = [x for x in base if x.get("id") == row.get("id")]
    for k in ("valid", "target", "check", "outcome", "verdict", "fits", "why", "accepted", "measured", "project_checks"):
        assert row.get(k) == brow.get(k), k
    # the flags are exactly the pure function's on the floor with this plan
    rows = {x["id"]: x for x in ok("designs", {"folder": str(p)})["apartments"][left]["designs"]}
    assert rows[pid]["plan_flags"] == row["plan_flags"]
    (before,) = [x for x in base_rows if x["id"] == pid]
    for k in ("valid", "target", "check", "outcome", "verdict", "fits", "why", "accepted", "measured"):
        assert rows[pid].get(k) == before.get(k), k
    pl = SM.plan_of(p, pid)
    from stc_studio import designs as DS
    d = DS.drawing_m2(pl["brief"], pl["layout"])
    inp = WN.floor_input(p, "S1", 1, {left: {k: d[k] for k in ("rooms", "room_lines", "free_walls") if k in d}})
    assert [{k: f[k] for k in ("part", "words", "tone")} for f in row["plan_flags"]] == \
        [{"part": "windows", "words": f["words"], "tone": f["tone"]} for f in F.flags(inp) if left in f["apartments"]]
    assert all(f["words_code"]["text"] == f["words"] for f in row["plan_flags"]), "each with its code"

    # the edit bar: the draft of the apartment being edited says the same
    body = {"folder": str(p), "subdivision": "S1", "apartment": left}
    o = ok("edit_open", dict(body, **{"from": pid}))
    assert ok("edit_state", body)["plan_flags"] == []                  # no draft yet
    ok("edit_check", dict(body, **{"from": pid, "plan": o["plan"], "ops": [], "seq": 1}))
    W.wait(timeout=60)
    assert want in ok("edit_state", body)["plan_flags"]

    # a window on another floor, or none: nothing
    PJ.write_json(p / "windows" / "B1.json", {"format": WN.FORMAT, "building": "B1", "next": 2, "windows": [dict(win, floor=2)], "history": []})
    assert WN.plan_flags(p, pid) == []
    assert WN.plan_flags(p, "J99/F1-01/A") == [] and WN.plan_flags(p, "nonsense") == []
