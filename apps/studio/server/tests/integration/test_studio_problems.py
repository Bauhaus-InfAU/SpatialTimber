"""The edit card names the problem to fix (H091, T018): `edit_state` passes the check's own details through to the page,
every room by the plan's letter, never the checker's canonical one: `check.failures` (one per failing item of a checker
rule, with its values and the check's line), `check.furnisher` (the Furnisher's score and per room its score, whether it
is complete and the steps it found no place for) and `rules` on each line not met. Plans of the editor's fixtures
(`editor_fixture.plan_dense` on F1-05, `edit_fixture.plan_holes` on F1-06, `canvas_fixture.plan_rich` on F2-01, mirrored sx -1) and
variants of the dense plan made to fail in one more way each: a bedroom too narrow, the WC without a door, the entrance
into a WC, the living room too small for its furniture.

The plans are judged by the tools' rule set of the plan's model (`base-2026-10-22`, docs/open_walls.md section 2, the
room inside the walls of AP49: areas, widths and the furniture of the clear room, H127; the minimums less the wall
allowance of AP50, H132: 9.04 m2 for a bedroom's 10, 3.76 grid steps for 4) under
the project's ticked lines: one door per room (R13) is a design rule unticked by default since decision AP41, so a room
with two doors or none is no failure of its own; a room no door or opening leads to fails the app check REACH (and the
design rule R8); a door of one cell side fails DOORW (DOOR 3 judges its form, any width); an older plan's Open kitchen is
read through the lift (its side to the living room an opening, judged by OPENW; R10 is the open kitchen's definition,
no rule); the furniture is the run of the plan's model (`apartment.furn2.*`).

The answers are the golden file `apps/studio/web/tests/fixtures/edit/problems.json`, which the page's test
(`apps/studio/web/tests/editor/card.test.ts`) words: written when it is missing, otherwise checked to equal what the server
answers now. The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder; no
agent is started.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import edits as ED
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
from canvas_fixture import plan_rich   # noqa: E402
from edit_fixture import plan_holes   # noqa: E402
from editor_fixture import plan_dense   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "edit" / "problems.json"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def ok(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == 200, r
    return r


def _paint(plan: dict, cells, ch: str) -> dict:
    g = [list(r) for r in plan["grid"]]
    H = len(g)
    for x, y in cells:
        assert g[H - 1 - y][x] != "#", (x, y)
        g[H - 1 - y][x] = ch
    return dict(plan, grid=["".join(r) for r in g])


def variants(b: dict) -> list:
    """(case, plan) on F1-05: the dense plan and four variants of it, each failing in one more way."""
    d = plan_dense(b)
    dx = len(d["grid"][0]) - 19                                              # the dense plan's rooms sit dx columns right
    ents = [x for x in d["doors"] if x["from"] == "entrance"]
    if len(ents) < 3:   # the entrance over 3 cell sides (R12 fails), as on the old building: widened along the corridor's top row
        right = max(x["at"][0] for x in ents)
        d = dict(d, doors=d["doors"] + [{"room": "h", "from": "entrance", "at": [right + k, ents[0]["at"][1]]} for k in range(1, 4 - len(ents))])
    narrow = _paint(d, [(x + dx, y) for x in (15, 16) for y in range(6, 12)], "h")   # the bedroom d two columns narrower
    narrow = dict(narrow, doors=[x for x in d["doors"] if x["room"] != "d"] + [{"room": "d", "from": "h", "at": [17 + dx, 6.5]}, {"room": "d", "from": "h", "at": [17 + dx, 7.5]}])
    nodoor = dict(d, doors=[x for x in d["doors"] if x["room"] != "w"])
    wc = _paint(d, [(x, y) for x in range(4 + dx) for y in (10, 11)], "x")   # a WC where the entrance comes in
    wc = dict(wc, legend=dict(d["legend"], x="WC"), doors=d["doors"] + [{"room": "x", "from": "h", "at": [1.5, 10]}, {"room": "x", "from": "h", "at": [2.5, 10]}])
    small = _paint(d, [(x + dx, y) for x in range(4, 9) for y in range(6)], "o")   # the open kitchen takes most of the living room
    small = dict(small, doors=[x for x in d["doors"] if x["room"] != "l"] + [{"room": "l", "from": "h", "at": [9.5 + dx, 6]}, {"room": "l", "from": "h", "at": [10.5 + dx, 6]}])
    return [("F1-05 dense", d), ("F1-05 bedroom narrow", narrow), ("F1-05 WC without door", nodoor), ("F1-05 entrance into a WC", wc),
            ("F1-05 living room small", small)]


def build(p: Path) -> dict:
    """{case: {apartment, plan, check}}: the check of `edit_state` for each plan, checked through the routes."""
    briefs = JP.t2core()["briefs"]
    cases = [(c, "F1-05", pl) for c, pl in variants(briefs["F1-05"])]
    cases += [("F1-06 holes", "F1-06", plan_holes(briefs["F1-06"])), ("F2-01 rich", "F2-01", plan_rich(briefs["F2-01"]))]
    out = {}
    for k, (case, apt, plan) in enumerate(cases):
        body = {"folder": str(p), "subdivision": "S1", "apartment": apt}
        ok("edit_check", dict(body, plan=plan, ops=[], seq=k + 1))
        s = ok("edit_state", body)
        assert s["seq"] == k + 1 and s["state"] == "done" and s["plan_problems"] == [], (case, s)
        out[case] = {"apartment": apt, "plan": plan, "check": s["check"]}
    return out


@pytest.fixture(scope="module")
def answers(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("problems")
    p = JP.make_project(tmp / "proj", JP.t2core())
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_WORKER", "inline")
        W.clear()
        try:
            yield build(p)
        finally:
            W.wait(timeout=30)
            W.clear()


def _text(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, indent=1) + "\n"


def by(check: dict, rule: str) -> list:
    return [x for x in check["failures"] if x["rule"] == rule]


def test_the_failures_name_the_plans_rooms_with_the_checks_values(answers):
    c = answers["F1-05 dense"]["check"]
    plan = answers["F1-05 dense"]["plan"]
    assert c["valid"] is False and all({"rule", "title", "room", "value", "param", "failed", "text"} <= set(x) for x in c["failures"])
    # the checker calls the bedroom 'd' and the children's room 'f'; the plan calls them 'd' and 'c'; their floor inside the
    # walls (AP49: 9.375 and 7.812 m2 on the centre lines) against the minimums less the wall allowance (AP50: 9.04 and
    # 7.16 m2 for 10 and 8); the WC's 2.585 m2 meets its 2.47 m2, as its 3.125 m2 met 3 on the centre lines
    r2 = {x["room"]: (x["room_type"], x["value"], x["param"]) for x in by(c, "R2")}
    assert r2 == {"d": ("Bedroom", 8.46, 9.04), "c": ("Children", 6.99125, 7.16)}, r2
    # the widths inside the walls: rooms 4 and 2 grids wide are 3.76 and 1.76 grid steps between their walls, which meets
    # the minimums less the wall allowance (AP50), as on the centre lines
    assert by(c, "R3") == []
    assert {x["room"] for x in c["failures"] if x["room"]} <= set(plan["legend"])
    assert [x["room"] for x in by(c, "R7")] == ["c"] and by(c, "R7")[0]["value"] == 0
    assert by(c, "R13") == [], "one door per room is unticked (AP41): the hall's second door is no failure"
    assert by(c, "R12")[0]["text"].startswith("R12 entrance spans 3 cell sides; it may take at most 2 (1.25 m")
    # the furniture per room by the plan's letters: the living room and the small bedroom find no place for one step, and
    # inside the walls (AP49) the children's room for its bed and the WC for its washbasin
    fu = c["furnisher"]
    assert set(fu["rooms"]) == set(plan["legend"]) - {"h"} and fu["complete"] is False
    # H206: under the set in force the small bedroom takes the double bed of 1.60 m (fallback double-bed-160, 2 points off);
    # under pinned its Bed found no place too ({"d": ["Bed"]} beside the three below)
    # 2026-12-20: under furnisher-8b81e91 the living room, whose Sofa found no place under furnisher-8130eaf, takes a
    # fallback of its own
    assert {ch: x["missing_steps"] for ch, x in fu["rooms"].items() if x["complete"] is False} == {"c": ["Bed"], "w": ["Sinc"]}
    assert fu["rooms"]["d"]["fallback"]["id"] == "double-bed-160"
    assert (fu["rooms"]["l"]["fallback"]["id"], fu["rooms"]["l"]["fallback"]["penalty"]) == ("living-smallest", 15)
    # D1a 2 reads the score (H206 to H208, D1a 3: "apartment.furn2.gate_score"; H211 took it out again)
    assert fu["score"] < 90 and "apartment.furn2.score" in by(c, "D1a")[0]["failed"]
    assert "gate_score" not in fu and "dining_table_missing" not in fu
    assert "(needs >= 90)" in by(c, "D1a")[0]["text"]
    # each line not met names the rules it reads
    assert {f["id"]: f["rules"] for f in c["failed"]}["furniture-quality-threshold"] == ["D1a"]
    assert {f["id"]: f["rules"] for f in c["failed"]}["min-room-area"] == ["R2"]


def test_each_variant_fails_in_its_own_way(answers):
    narrow = answers["F1-05 bedroom narrow"]["check"]
    # the bedroom 2 grids wide: 1.76 between its walls (AP49) against 3.76 (AP50)
    assert [(x["room"], x["value"], x["param"]) for x in by(narrow, "R3")] == [("d", 1.76, 3.76)]
    nodoor = answers["F1-05 WC without door"]["check"]
    # the WC no door leads to: the app check REACH and the design rule R8; R13 (unticked, AP41) says nothing
    assert [(x["room"], x["kind"], x["text"]) for x in by(nodoor, "REACH")] == \
        [("w", "unreached", "REACH room 'w' (WC) cannot be reached from the entrance: no door or opening leads to it")]
    assert by(nodoor, "R13") == []
    assert [(x["room"], x["kind"]) for x in by(nodoor, "R8")] == [("w", "unreached")]
    wc = answers["F1-05 entrance into a WC"]["check"]
    assert [(x["room"], x["kind"]) for x in by(wc, "R8")] == [("x", "entrance_not_hub")]
    assert "must be one of ['Corridor', 'Living room', 'Studio']" in by(wc, "R8")[0]["text"]
    small = answers["F1-05 living room small"]["check"]
    assert small["furnisher"]["rooms"]["l"]["missing_steps"] == ["Sofa", "Dining"]
    # the living room 3 grids wide, open to the kitchen on one side: 2.88 (AP49) against 3.76 (AP50)
    assert [(x["room"], x["value"], x["param"]) for x in by(small, "R3")] == [("l", 2.88, 3.76)]
    holes = answers["F1-06 holes"]["check"]
    assert {x["room"]: x["failed"] for x in by(holes, "S2")} == {"l": ["room.holes", "room.pinch_vertices"], "w": ["room.pinch_vertices"]}
    assert [(x["room"], x["value"]) for x in by(holes, "S1")] == [("w", 2)]
    assert {(x["kind"], x["missing"]) for x in by(holes, "R1")} >= {("missing", "Bedroom"), ("kitchens", None)}
    rich = answers["F2-01 rich"]["check"]
    # doors of one cell side: the design rule DOORW (exactly 2 sides); DOOR 3 judges only their form
    assert by(rich, "DOOR") == []
    assert [(x["room"], x["from"], x["value"], x["param"]) for x in by(rich, "DOORW")] == [("t", "b", 1, 2), ("b", "l", 1, 2)]
    # the Open kitchen touching the living room over one cell side, lifted: an opening too narrow (OPENW), a closed kitchen
    # (R10 is the open kitchen's definition, no rule); the bedroom and the bath behind a door too close to its wall's end
    assert [(x["room"], x["kind"], x["value"], x["param"]) for x in by(rich, "OPENW")] == [("l", "narrow_opening", 1, 2)]
    assert by(rich, "R10") == []
    assert [(x["room"], x["kind"]) for x in by(rich, "REACH")] == [("t", "unreached"), ("b", "unreached")]


def test_a_plan_whose_letters_cannot_be_matched_keeps_the_checkers():
    """Without a match (no measured drawing) the letters stay as the check gave them, and nothing breaks."""
    assert ED._letters({"meas": None}) == {}
    assert ED.check_detail({"meas": None, "result": None}, {"lines": [], "furniture": None}) == {"failures": [], "furnisher": None}


def without_codes(x):
    """An answer without the codes of its sentences (the German version, merge 2: `X_code`, `X_codes`, and the check's
    coded `problems`): the page's golden file holds the answers as the page reads them today, the English fields alone."""
    if isinstance(x, dict):
        return {k: without_codes(v) for k, v in x.items() if not k.endswith(("_code", "_codes")) and k != "problems"}
    return [without_codes(v) for v in x] if isinstance(x, list) else x


def test_the_golden_file_of_the_page_is_current(answers):
    assert all("problems" in a["check"] and "verdict_code" in a["check"] for a in answers.values())
    text = _text(without_codes(answers))
    if not OUT.is_file():
        OUT.write_bytes(text.encode("utf-8"))
        pytest.skip(f"wrote {OUT.name}; run again to compare")
    assert OUT.read_bytes().decode("utf-8") == text, f"{OUT.name} differs from the server's answers: delete it and run this test to write it"
