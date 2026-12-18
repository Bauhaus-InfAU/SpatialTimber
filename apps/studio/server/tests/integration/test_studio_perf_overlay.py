"""Design performance P1 (H102; PERFORMANCE.md 7.1 S1 to S6, decision AP40) on the fakes' project: the
values document of every plan keeps the plan's letters, the dark cells and the checker's failures by the plan's letter
(the dark cells per space equal the archive's `qual` count, also on the fixture plans, with a loggia zone and with
letters that differ from the checker's); the `performance` answer's issues, strips, Check row, outline facts and
coverage; the route `performance_overlay` for every overlay row (every item's points on the drawing of its apartment,
the focus naming its rooms, a preview, a draft, refusals); `edit_state.overlay` after a step of the architect's edit;
`numbers.md` with the Check row. Since the second round (PERFORMANCE.md 8, AP46; H123) the items are areas, lines,
nodes, the entrance, dots and labels with a focus apart (no room outlined, tinted or hatched any more: the test of the
room items' rings became the test of the focus), and every row has the units it counts.

Only the fake job agent is started (as `test_studio_perf.py`); the project is laid out from option 0 of the T2-core test
building's export (read only) in a temporary folder; every test works on its own copy.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import jobs as J
from stc_studio import overlay as OV
from stc_studio import perf as PF
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APTS = ("F1-02", "F2-02")
FAKES = Path(__file__).with_name("floorplan_fakes")
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"
WORLD_KEYS = {"draw", "apartment", "room", "kind", "issue"}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def ok(path, body, status=200):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == status, r
    return r


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(**kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """The project with J1 (a design for F1-02 and F2-02, both accepted) and J2 (candidates A to C for F1-02), made once."""
    tmp = tmp_path_factory.mktemp("perfov")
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
        j1 = run(p, apartments=list(APTS))
        j2 = run(p, apartments=["F1-02"], instructions="Three candidates. FAKE:candidates")
        ok("accept", {"folder": str(p), "proposals": [f"{j1}/{a}/A" for a in APTS]})
    (release / "all").write_text("go")
    q.close()
    return {"p": p, "jobs": (j1, j2)}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    yield {"p": p, "jobs": base["jobs"]}
    W.wait(timeout=30)
    W.clear()


def qual_counts(r: dict) -> dict:
    """{(part, plan letter): the archive's qual count of cells beyond the depth} of a measured plan."""
    from stc.evals.measures import qual as QM
    q = QM.measure(r["meas"]["drawing"], r["shape"], r["meas"]["sym"], r["meas"]["g"])
    lt = TL.run_letters(r)
    k = TL._k(3.75)
    return {("hall" if x["daylight_kind"] == "hall" else "dark", lt.get(x["char"], x["char"])): x["dark_cells"][k]
            for x in q["rooms"] if x.get("dark_cells") is not None}


def assert_places_equal_qual(brief, plan, zones=None):
    r = TL.run_measure(brief, plan, zones)
    v = TL.measure_values(brief, plan, zones, run=r)
    want = qual_counts(r)
    got = {(part, pl): len(cs) for part in ("dark", "hall") for pl, cs in v["places"][part]["cells"].items()}
    assert got == want, (got, want)
    assert set(pl for _, pl in got) <= set(plan["legend"]), "every space is named by a letter of the plan"
    assert v["places"]["dark"]["depth_m"] == 3.75 and v["places"]["hall"]["depth_m"] == 3.75
    return v, r


# ------------------------------------------------------------------------------------------- S1, S3: values --

def relabelled(plan: dict) -> dict:
    """The plan with its letters renamed, so they differ from the checker's canonical letters."""
    ren = {ch: n for ch, n in zip(sorted(plan["legend"]), "pqrstuvwxy")}
    return {"shape_id": plan.get("shape_id"), "variant": "R", "grid": ["".join(ren.get(c, c) for c in r) for r in plan["grid"]],
            "legend": {ren[k]: v for k, v in plan["legend"].items()},
            "doors": [dict(d, room=ren.get(d["room"], d["room"]), **{"from": ren.get(d["from"], d["from"])}) for d in plan["doors"]]}


def test_dark_cells_per_space_equal_quals_count_on_the_fixture_plans():
    brief = B.from_archive(C243[:12])
    valid = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    narrow = json.loads((FAKES / "two_room_narrow.layout.json").read_text(encoding="utf-8"))
    loggia = json.loads(json.dumps(valid))
    rows = [list(r) for r in loggia["grid"]]
    rows[-1][0] = "z"
    loggia["grid"] = ["".join(r) for r in rows]
    loggia["legend"]["z"] = "Loggia"
    loggia["doors"].append({"room": "z", "from": "d", "at": [1, 0.5]})
    for plan, zones in ((valid, None), (narrow, None), (loggia, Z.load())):
        assert_places_equal_qual(brief, plan, zones)
    re_ = relabelled(valid)
    v, r = assert_places_equal_qual(brief, re_)
    assert v["letters"] == ED._letters(r) and set(v["letters"].values()) == set(re_["legend"]) and any(a != b for a, b in v["letters"].items())
    v0 = TL.measure_values(brief, valid)
    ren = {ch: n for ch, n in zip(sorted(valid["legend"]), "pqrstuvwxy")}
    assert {ren[k]: x for k, x in v0["places"]["dark"]["cells"].items()} == v["places"]["dark"]["cells"], "the same cells under the new letters"
    # the check's failures by the plan's letter, as the edit card's check_detail names them
    for plan in (narrow, relabelled(narrow)):
        r = TL.run_measure(brief, plan)
        fs = DF.load(FAKES / "design")
        vals = TL.measure_values(brief, plan, run=r, files=fs)
        chk = TL.check_plan(brief, plan, fs, run=r)
        det = ED.check_detail(r, chk)
        over = any(ln.get("id") == "max-room-area" and ln.get("verdict") == "not met" for ln in chk["lines"])
        assert vals["check"]["valid"] == chk["valid"] is False
        assert {"failures": vals["check"]["failures"] + (vals["check"]["over_max_area"] if over else []), "furnisher": vals["check"]["furnisher"]} == det


def test_values_documents_of_the_jobs_keep_letters_places_and_the_check(env):
    p, (j1, j2) = env["p"], env["jobs"]
    for d in [f"{j1}/{a}/A" for a in APTS] + [f"{j2}/F1-02/{k}" for k in "ABC"]:
        v = json.loads(J.plan_path(p, d, "values").read_text(encoding="utf-8"))
        assert {"letters", "places", "check"} <= set(v), d
        chk = json.loads(J.plan_path(p, d, "check").read_text(encoding="utf-8"))
        assert v["check"]["valid"] == chk["valid"], d
        brief, plan = J.plan_brief(p, d), json.loads(J.plan_path(p, d).read_text(encoding="utf-8"))
        assert_places_equal_qual(brief, plan, Z.load_for(J.job_dir(p, d.split("/")[0]) / "agent"))


# ------------------------------------------------------------------------------------- S2: the performance answer --

def test_the_performance_answer_has_issues_strips_the_check_row_the_outline_and_coverage(env):
    p, (j1, _) = env["p"], env["jobs"]
    n = len(JP.t2core()["apartments"])
    b = ok("performance", {"folder": str(p), "scope": {"building": True}})
    for r in b["rows"]:
        assert {"issues", "issues_total", "overlay", "strip"} <= set(r), r["id"]
        assert r["overlay"] == (r["id"] in OV.OVERLAY) and len(r["issues"]) <= 50 and r["issues_total"] >= len(r["issues"])
        assert all({"type", "strip", "issues"} <= set(e) for e in r["per_apartment"])
        for i in r["issues"]:
            assert set(i) >= {"line", "apartment", "design", "room", "words", "value", "kind"} and i["line"] == r["id"] and i["apartment"] in APTS
            assert i["kind"] in ("bad", "warn", "note") and i["words"]
            assert i["room"] is None or set(i["room"]) == {"key", "name"}
        counted = [e for e in r["per_apartment"] if e["state"] == "ok" and e["from"] == "tool"]
        assert sum(e["issues"] for e in counted) == r["issues_total"], r["id"]
    dd = next(r for r in b["rows"] if r["id"] == "daylight-depth")
    assert dd["strip"] == {"label": "dark share", "unit": "",
                           "label_code": {"text": "dark share", "code": "perf.label.dark_share", "params": {}}}      # (the German version, merge 4)
    # AP62 (H160): the line is shown as Daylight; its id, values and the brief's title ("Dark area") unchanged
    assert dd["title"] == "Daylight." and dd["text"] and "Dark area" not in dd["text"], (dd["title"], dd["text"][:60])
    assert any(x.get("title", "").startswith("Dark area") for x in DF.ticked(DF.load(p / "brief"), "measures") if x.get("id") == "daylight-depth")
    for e in dd["per_apartment"]:
        if e["state"] == "ok":
            vals = PF.lookup(p, e["design"], PF.tools_stamp_id())["values"]["values"]["daylight-depth"]
            assert e["strip"] == PF._round(vals["dark_share"]) and e["value"] == PF._round(vals["dark_area_m2"])
    nfa = next(r for r in b["rows"] if r["id"] == "net-floor-area")
    assert nfa["overlay"] is False and nfa["strip"] is None and nfa["issues"] == []
    c = b["check"]
    assert c["id"] == "check" and c["counts"]["apartments"] == n and c["counts"]["counted"] == 2 and c["counts"]["without_design"] == n - 2
    for e in c["per_apartment"]:
        if e["design"]:
            assert e["valid"] == json.loads(J.plan_path(p, e["design"], "check").read_text(encoding="utf-8"))["valid"]
    assert set(b["outline"]) == set(b["scope"]["apartments"]) and len(b["outline"]) == n
    for apt, f in b["outline"].items():
        brief = json.loads((p / "subdivisions" / "S1" / "apartments" / apt / "brief.json").read_text(encoding="utf-8"))
        assert f["area_m2"] == round(len(B.cells_of(brief)[2]) * 0.625 ** 2, 4) and f["type"] == brief["apartment_type"]
        assert f["kind"] in ("through", "corner", "single", "none") and set(f["directions"]) <= {"N", "E", "S", "W"}
    for a in APTS:                       # the outline's facade equals the designs' measured outside wall (9 of 9 in the architect's project)
        e = next(e for e in nfa["per_apartment"] if e["apartment"] == a)
        vals = PF.lookup(p, e["design"], PF.tools_stamp_id())["values"]["values"]
        assert b["outline"][a]["facade_m"] == vals["room-outside-wall"]["apartment"]["total_m"]
    assert b["outline_total"]["apartments"] == n and sum(b["outline_total"]["kinds"].values()) == n
    # AP46: every row counts its units, over the designs it counts (the Check: one per judged design)
    for r in b["rows"]:
        u = r["units"]
        assert u is not None and u["kind"] in ("number", "yesno") and {"unit", "units", "from", "compare", "values", "target"} <= set(u), r["id"]
        counted = {e["apartment"] for e in r["per_apartment"] if e["state"] == "ok" and e["from"] == "tool"}
        assert {v["apartment"] for v in u["values"]} <= counted, r["id"]
        assert all(v["miss"] is None for v in u["values"]) or r["target"] is not None
    rooms = {a: len(PF.lookup(p, f"{j1}/{a}/A", PF.tools_stamp_id())["values"]["values"]["room-area"]["types"]) for a in APTS}
    walk = next(r for r in b["rows"] if r["id"] == "walk-through-rooms")["units"]
    assert walk["unit"] == "room" and len(walk["values"]) == sum(rooms.values())
    assert sum(1 for v in walk["values"] if v["yes"]) == sum(e["value"] for e in next(r for r in b["rows"] if r["id"] == "walk-through-rooms")["per_apartment"]
                                                           if e["state"] == "ok")
    assert [v["apartment"] for v in c["units"]["values"]] == [e["apartment"] for e in c["per_apartment"] if e["valid"] is not None]
    cov = b["coverage"]
    assert cov["apartments"] == n and cov["designed"] == 2 and cov["states"]["ok"] == 2 and cov["states"]["no design"] == n - 2
    assert sorted(cov["without_design"]) == sorted(set(b["scope"]["apartments"]) - set(APTS))
    assert sum(t["apartments"] for t in cov["by_type"].values()) == n and sum(t["designed"] for t in cov["by_type"].values()) == 2


def test_numbers_md_has_the_check_row_and_the_issues(env):
    p = env["p"]
    text = PF.view_text(p)
    assert "| Check | 2 of 2 valid" in text or "| Check | 1 of 2 valid" in text or "| Check | 0 of 2 valid" in text
    b = PF.rows(p, "S1", {"building": True}, queue=False)
    if any(r["issues"] for r in b["rows"]) or b["check"]["issues"]:
        assert "### Issues" in text
        first = next(r for r in [b["check"]] + b["rows"] if r["issues"])
        assert f"{first['issues'][0]['apartment']} {first['issues'][0]['words']}" in text


# --------------------------------------------------------------------------------- S4: the overlay route --

def _access_in_the_rooms(o, drawings):
    """The `access` of an answer: per counted apartment the ways from its entrance, every point inside the apartment's
    drawing, a way to every room the door tree enters, the walk-through rooms among them."""
    for apt, acc in o["access"].items():
        rooms = {x["key"] for x in drawings[apt]["rooms"]}
        xs = [x for r in drawings[apt]["rooms"] for lp in r["rings"] for x, _ in lp]
        ys = [y for r in drawings[apt]["rooms"] for lp in r["rings"] for _, y in lp]
        assert set(acc) == {"entrance", "routes", "points", "entered_from", "walk"}
        assert acc["routes"] and set(acc["routes"]) <= set(acc["entered_from"]) <= rooms and set(acc["walk"]) <= set(acc["entered_from"])
        assert "entrance" in acc["entered_from"].values() and acc["entrance"] is not None
        for pts in list(acc["routes"].values()) + [[q] for q in acc["points"].values()] + [[acc["entrance"]]]:
            for x, y in pts:
                assert min(xs) - 1e-6 <= x <= max(xs) + 1e-6 and min(ys) - 1e-6 <= y <= max(ys) + 1e-6, (apt, x, y)


def test_the_overlay_of_every_row_in_world_metres(env):
    p, (j1, _) = env["p"], env["jobs"]
    n = len(JP.t2core()["apartments"])
    drawings = {a: DS.proposal_drawing(p, f"{j1}/{a}/A") for a in APTS}
    ticked = [DF.label(x) for x in DF.ticked(DF.load(p / "brief"), "measures")]
    lines = ["check"] + [x for x in OV.OVERLAY if x != "check" and x in ticked]
    assert len(lines) >= 10
    for line in lines:
        o = ok("performance_overlay", {"folder": str(p), "line": line, "scope": {"building": True}})
        assert o["format"] == OV.FORMAT and o["line"] == line and o["overlay"] is True and len(o["apartments"]) == n and o["computing"] == 0
        if line == "daylight-depth":   # AP62 (H160): the legend chip says Daylight
            assert o["title"] == "Daylight" and o["legend"].startswith("Daylight:"), o["legend"]
        assert {a["apartment"] for a in o["apartments"] if a["state"] == "no design"} == set(o["scope"]["apartments"]) - set(APTS)
        assert all(a["mark"] in ("good", "ok", "bad", "none") for a in o["apartments"])
        assert o["legend"].startswith(o["title"] + ":")
        for it in o["items"]:
            assert WORLD_KEYS <= set(it) and it["apartment"] in APTS, it
            assert it["issue"] is None or 0 <= it["issue"] < len(o["issues"])
            if it["issue"] is not None:
                assert o["issues"][it["issue"]]["apartment"] == it["apartment"]
            assert it["draw"] in ("area", "line", "node", "entrance", "dots", "label", "apartment"), it["draw"]
            rooms = {x["key"]: x for x in drawings[it["apartment"]]["rooms"]}
            if it["room"] is not None:
                assert it["room"]["name"] == rooms[it["room"]["key"]]["name"]
            if it["draw"] in ("label", "node"):
                assert it["at"] == rooms[it["room"]["key"]]["label"]          # a room's text and node at its label point
            xs = [x for rg in (r["rings"] for r in drawings[it["apartment"]]["rooms"]) for lp in rg for x, _ in lp]
            ys = [y for rg in (r["rings"] for r in drawings[it["apartment"]]["rooms"]) for lp in rg for _, y in lp]
            pts = (it.get("points") or []) + [q for rg in it.get("rings") or [] for q in rg] + ([it["at"]] if it.get("at") else [])
            for x, y in pts:
                assert min(xs) - 1e-6 <= x <= max(xs) + 1e-6 and min(ys) - 1e-6 <= y <= max(ys) + 1e-6, (line, it["draw"], x, y)
        for f in o["focus"]:
            assert f["apartment"] in APTS and (f["room"] is None or f["room"]["key"] in {x["key"] for x in drawings[f["apartment"]]["rooms"]})
        assert len({(f["apartment"], (f["room"] or {}).get("key")) for f in o["focus"]}) == len(o["focus"])
        chk = next(a for a in o["apartments"] if a["apartment"] == "F1-02")
        assert chk["design"] == f"{j1}/F1-02/A" and chk["state"] in (("ok",) if line == "check" else ("ok", "not applicable")), (line, chk)
        if chk["state"] == "not applicable":       # a line whose brief part is missing (no north) or with no room it judges
            assert chk["why"] and chk["mark"] == "none" and not [it for it in o["items"] if it["apartment"] == "F1-02"]
        # 2026-12-15: the ways from the entrance, as the Archive draws them, only with the two rows that show them
        assert ("access" in o) == (line in OV.ACCESS), line
        if line in OV.ACCESS:
            _access_in_the_rooms(o, drawings)
    hs = ok("performance_overlay", {"folder": str(p), "line": "hall-share", "scope": {"floor": 1}})
    assert hs["overlay"] is False and hs["items"] == [] and hs["focus"] == [] and all(a["apartment"].startswith("F1-") for a in hs["apartments"])
    # the circulation share has no items, but its plan shows the ways from the entrance (ui's EfficiencyUnder)
    assert set(hs["access"]) == {a["apartment"] for a in hs["apartments"] if a["state"] == "ok"} and hs["access"]
    _access_in_the_rooms(hs, drawings)
    one = ok("performance_overlay", {"folder": str(p), "line": "check", "scope": {"apartments": ["F2-02"]}})
    assert [a["apartment"] for a in one["apartments"]] == ["F2-02"] and all(it["apartment"] == "F2-02" for it in one["items"])


def test_the_overlay_follows_a_preview(env):
    p, (j1, j2) = env["p"], env["jobs"]
    o = ok("performance_overlay", {"folder": str(p), "line": "check", "scope": {"apartments": ["F1-02"]},
                                   "preview": {"apartment": "F1-02", "design": f"{j2}/F1-02/B"}})
    (a,) = o["apartments"]
    assert a["preview"] is True and a["design"] == f"{j2}/F1-02/B"
    assert a["value"] == json.loads(J.plan_path(p, f"{j2}/F1-02/B", "check").read_text(encoding="utf-8"))["valid"]


def test_the_route_refuses_bad_input(env):
    p, (j1, _) = env["p"], env["jobs"]
    for body, words in (({"scope": {"building": True}}, "give the line"), ({"line": "storage-area", "scope": {"building": True}}, "no ticked line"),
                        ({"line": "check", "scope": {"floor": 9}}, "floor 9"),
                        ({"line": "check", "scope": {"building": True}, "preview": {"apartment": "F2-02", "design": f"{j1}/F1-02/A"}}, "not of F2-02")):
        r = ok("performance_overlay", dict(body, folder=str(p)), status=400)
        assert words in json.dumps(r), r


# ------------------------------------------------------------------------------------- S5: the editor's draft --

def test_edit_state_answers_the_drafts_overlay_and_the_route_counts_the_draft(env):
    p, (j1, _) = env["p"], env["jobs"]
    apt, src = "F1-02", f"{j1}/F1-02/A"
    body = {"folder": str(p), "subdivision": "S1", "apartment": apt, "from": src}
    o = ok("edit_open", body)
    plan = o["plan"]
    r = ok("edit_check", dict(body, plan=plan, ops=[], seq=4))
    assert r["seq"] == 4
    s = ok("edit_state", body)
    assert s["state"] == "done" and s["overlay"] is not None
    ov = s["overlay"]
    assert ov["seq"] == 4 and ov["apartment"] == apt and "check" in ov["lines"]
    ticked = {DF.label(x) for x in DF.ticked(DF.load(p / "brief"), "measures")}
    assert set(ov["lines"]) == {"check"} | (ticked & set(OV.OVERLAY))
    route = ok("performance_overlay", {"folder": str(p), "line": "check", "scope": {"apartments": [apt]}})
    for lid in ("check", "walk-through-rooms", "daylight-depth"):
        if lid not in ov["lines"]:
            continue
        d = ok("performance_overlay", {"folder": str(p), "line": lid, "scope": {"apartments": [apt]}, "draft": apt})
        (a,) = d["apartments"]
        assert a["draft"] is True and a["design"] == "draft"
        # the draft equals the design: its overlay equals the design's, but for the design id
        strip = lambda xs: json.loads(json.dumps(xs).replace(f'"{src}"', '"draft"'))   # noqa: E731
        assert ov["lines"][lid]["items"] == strip(d["items"]) and ov["lines"][lid]["issues"] == strip(d["issues"])
        assert ov["lines"][lid]["focus"] == d["focus"]
        assert lid != "daylight-depth" or ov["lines"][lid]["title"] == d["title"] == "Daylight"
        assert ov["lines"][lid]["mark"] == a["mark"] and ov["lines"][lid]["value"] == a["value"]
    assert route["apartments"][0]["draft"] is False
    # a malformed step: no overlay, the check says why
    bad = dict(plan, grid=plan["grid"][:-1])
    ok("edit_check", dict(body, plan=bad, ops=[], seq=5))
    s = ok("edit_state", body)
    assert s["seq"] == 5 and s["plan_problems"] and s["overlay"] is None
