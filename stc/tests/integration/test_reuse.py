"""`stc floorplan reuse` (T018, H053; decision AP22; ARCHIVE.md sections 1 and 5.4): existing designs placed
on one apartment brief, judged with the floorplan tools, filtered by conditions and ranked. Every test reads a copy of
the neutral archive slice under a temporary folder (`archive_copy.slice_copy`); the slice in the tree is checked
unchanged.

1. A brief made from a shape of the slice (the reuse shape, `archive_copy.reuse_shape`) finds that shape's own interiors
   (`archive_copy.own_interiors`, each as its version with moved doors) with fit `shape`, the first at rank 1 with a valid
   check; the candidate files are written; the time per checked plan is reported.
2. The same brief with a facade stretch turned into a party wall: fit `outline`, and the check reflects the lost windows.
3. `mirror: false` drops the other symmetries (a rectangle with many placed plans, `archive_copy.rectangle_shape`).
4. A stored condition `approved` (older projects) is ignored: the answer is the one without it.
5. A measure threshold acts on the placed value: a design whose stored furniture score passes and whose placed score
   fails is dropped.
6. `judge` lines come back as `judge`, never evaluated.
7. Project designs (plans in the studio brief form) give candidates with source `project`; two near-identical ones give
   one.
8. `limit_eval` holds and `not_evaluated` counts the rest; without it the search checks max(8, 2 n) placed plans, so a
   request for 10 candidates on an outline with 16 placed plans (the rectangle of test 3) checks every one (H056).
9. The placer on a fake job folder writes a plan with its `source` and the report, and no plan with the reason where
   nothing meets the conditions.
10. The command line and the run-folder tool `tools/reuse.py`.

Tests 1, 2 and 9 search over the designs without the refill interiors (`archive_copy.refill_drawings`, left out by the
condition `exclude`) and over all of them, and state the whole slice's order beside it: on the plain brief the same
three own interiors; with the party wall the refill interior 1a632c27 of the other shape of the outline takes the third
place, and no design keeps a window in every habitable room.

Rebuild R4: the brief was a release record of a paper brief (another one for tests 3 and 8) on the archive at BEFORE_REMOVAL;
the expected values below were pinned again from one run of this code on the slice. Not carried over: a candidate of
the record's own interiors that fails a rule (the release interior i0 failed sleeping-rooms-off-the-hall): every own
interior of the reuse shape is valid; the failed lines are still checked on the party-wall variant (test 2).
"""
from __future__ import annotations

import copy
import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc.archive import studio as ST
from stc.floorplan import brief as B
from stc.floorplan import reuse as RU

pytestmark = pytest.mark.timing
FAKES = Path(__file__).with_name("floorplan_fakes")
FUR = "apartment-furniture-score"


def search(*args, **kw):
    """`reuse.search` judged by the tools' rule set (H132: valid plans inside the walls again)."""
    return RU.search(*args, **kw)


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def home(tmp_path_factory):
    # rebuild R4: a copy of the neutral archive slice (module docstring)
    return AC.slice_copy(tmp_path_factory.mktemp("reuse") / "home")


def record(home, sid: str) -> dict:
    """The shape and its own interiors: {original drawing: {it, its moved version}} (in place of a release record's slots)."""
    versions = AC.own_interiors(home, sid)
    return {"shape_id": sid, "slots": {h: h for h in versions}, "versions": versions}


# pinned from one run of this code on the slice (rebuild R4): the reuse shape's outline, its own interior that ranks first
# (as its moved version TOP, furniture 96.77) and the candidates' furniture scores
OUTLINE = "0.0,0.0;3.75,0.0;3.75,6.25;4.375,6.25;4.375,13.75;0.0,13.75"
FIRST = "c49ff6f770bc450f2b141b85216043799e9c2e5b1e8568d09dbe4faaf8cfdb0a"
TOP = "feaad7a2c6d828fca4cbc793201ffb4ab9499553ab71144407c81ba4a36ae7cb"
SCORES = [96.77, 95.64, 94.22]
# with the party wall, the refill interior of the other shape of the outline that takes the third place
REFILL_PARTY = "1a632c27d2266900d779085219e7b033915fec337f17bc9a821fe7d594fec080"
N_REFILL = 18          # the refill drawings of the slice


@pytest.fixture(scope="module")
def rb(home, tmp_path_factory):
    """The reuse shape's brief and the same with a party wall, searched over the designs without the refill interiors
    (`res`, `party`) and over the whole slice (`whole`, `whole_party`)."""
    rec = record(home, AC.reuse_shape(home))
    refill = sorted(AC.refill_drawings(home))
    assert len(refill) == N_REFILL, len(refill)
    old = {"sources": ["archive"], "exclude": refill}
    b = B.from_archive(rec["shape_id"], home)
    out = tmp_path_factory.mktemp("rb")
    r = search(b, home=home, conditions=old, n=12, limit_eval=20, out_dir=out / "plain")
    party = copy.deepcopy(b)
    for e in party["edges"]:
        if e["kind"] == "facade" and (e["side"], e["line"]) == ("S", 0):
            e["kind"] = "party"
    party["extra"]["source"]["value"].pop("shape_id", None)
    rp = search(party, home=home, conditions=old, n=12, limit_eval=20, out_dir=out / "party", pictures=False)
    w = search(b, home=home, conditions={"sources": ["archive"]}, n=12, limit_eval=20, pictures=False)
    wp = search(party, home=home, conditions={"sources": ["archive"]}, n=12, limit_eval=20, pictures=False)
    return {"rec": rec, "brief": b, "res": r, "party": rp, "whole": w, "whole_party": wp, "refill": set(refill), "out": out, "home": home}


# ------------------------------------------------------------------------------------------------------------ 1 ---

def test_own_drawing_at_rank_1_with_fit_shape(rb):
    r, rec = rb["res"], rb["rec"]
    assert r["target"]["outline_key"] == OUTLINE
    top = r["candidates"][0]
    # inside the walls (AP49, AP50) the own interior FIRST ranks first, as its moved version TOP
    assert top["source"]["kind"] == "archive" and top["source"]["drawing"] == TOP and TOP in rec["versions"][FIRST], (top["id"], rec)
    # every candidate is an own interior with fit shape, valid and meeting the target, in the order of its furniture score
    assert [c["measures"][FUR]["score"] for c in r["candidates"]] == SCORES
    for c in r["candidates"]:
        assert c["source"]["fit"] == "shape" and c["check"]["valid"] is True and c["check"]["failed"] == [], c["id"]
        assert c["measures"][FUR]["every_room_complete"] is True
    assert top["source"]["fit"] == "shape" and top["source"]["changed"] is False
    assert top["check"]["valid"] is True and top["check"]["target_met"] is True and top["meets_all"] is True
    got = {c["source"]["drawing"] for c in r["candidates"]}
    assert len(rec["versions"]) == 3 and all(v & got for v in rec["versions"].values()), (got, rec["versions"])      # the three own interiors
    plan = json.loads(Path(top["plan_file"]).read_text(encoding="utf-8"))
    assert plan["source"]["drawing"] == top["source"]["drawing"] and any(d["from"] == "entrance" for d in plan["doors"])
    for k in ("layout.json", "png", "candidate.json"):
        assert (rb["out"] / "plain" / f"1.{k}").is_file(), k
    cand = json.loads((rb["out"] / "plain" / "1.candidate.json").read_text(encoding="utf-8"))
    assert set(cand) >= {"rank", "id", "source", "plan", "picture", "check", "measures", "conditions", "meets_all"}
    assert cand["id"] == f"archive:{top['source']['drawing']}:id"
    assert {c["name"] for c in cand["conditions"]} >= {"same_type", "fit", "mirror", "brief"}
    print(f"time per checked plan (the reuse shape): {r['counts']['seconds_per_evaluated_plan']} s; "
          f"{r['counts']['evaluated']} plans in {r['time_s']['evaluate']} s; total {r['time_s']['total']} s")
    assert r["counts"]["seconds_per_evaluated_plan"] < 10
    # the whole slice (module docstring): more placed plans, and the same candidates in the same order (no refill
    # interior ranks among them on the plain brief)
    w = rb["whole"]["candidates"]
    assert rb["whole"]["counts"]["placed_plans"] > r["counts"]["placed_plans"]
    assert [c["source"]["drawing"] for c in w] == [c["source"]["drawing"] for c in r["candidates"]]
    assert [c["measures"][FUR]["score"] for c in w] == SCORES


def test_party_wall_gives_fit_outline_and_lost_windows(rb):
    plain = {c["source"]["drawing"]: c for c in rb["res"]["candidates"]}
    party = {c["source"]["drawing"]: c for c in rb["party"]["candidates"]}
    assert party and all(c["source"]["fit"] == "outline" for c in party.values())
    both = sorted(set(plain) & set(party))
    assert both
    for h in both:
        a = plain[h]["measures"]["room-outside-wall"]["apartment"]["total_m"]
        b = party[h]["measures"]["room-outside-wall"]["apartment"]["total_m"]
        assert b < a, (h, a, b)
        assert "window-habitable" in party[h]["check"]["failed"] and "window-habitable" not in plain[h]["check"]["failed"]
    # the whole slice: every design loses outside wall to the party wall and then misses a habitable room's window; the
    # refill interior REFILL_PARTY takes the third place (module docstring)
    plain = {c["source"]["drawing"]: c for c in rb["whole"]["candidates"]}
    party = {c["source"]["drawing"]: c for c in rb["whole_party"]["candidates"]}
    assert party and all(c["source"]["fit"] == "outline" for c in party.values())
    both = sorted(set(plain) & set(party))
    assert len(both) == 2 and len(party) == 3 and set(party) - set(plain) == {REFILL_PARTY}      # its place on the plain brief is 4b5946ee's
    for h in both:
        a = plain[h]["measures"]["room-outside-wall"]["apartment"]["total_m"]
        b = party[h]["measures"]["room-outside-wall"]["apartment"]["total_m"]
        assert b < a, (h, a, b)
        assert "window-habitable" not in plain[h]["check"]["failed"]
    assert {h for h in both if "window-habitable" not in party[h]["check"]["failed"]} == set()
    assert [c["source"]["drawing"] for c in rb["whole_party"]["candidates"]][2] == REFILL_PARTY and REFILL_PARTY in rb["refill"]
    assert rb["whole_party"]["candidates"][0]["source"]["drawing"] == TOP and party[TOP]["meets_all"] is True


# ------------------------------------------------------------------------------------------------------------ 3 ---

def test_mirror_false_drops_the_other_symmetries(home):
    b = B.from_archive(AC.rectangle_shape(home), home)
    on = search(b, home=home, conditions={"sources": ["archive"], "brief": "ignore"}, n=12, pictures=False)
    off = search(b, home=home, conditions={"sources": ["archive"], "brief": "ignore", "mirror": False}, n=12, pictures=False)
    n = on["counts"]["after_filters"]
    assert n >= 2 and on["counts"]["placed_plans"] > n
    assert off["counts"]["placed_plans"] == n
    assert all(c["source"]["sym"] == "id" for c in off["candidates"])
    assert any(c["source"]["sym"] != "id" for c in on["candidates"]) or on["counts"]["placed_plans"] > off["counts"]["placed_plans"]


# ------------------------------------------------------------------------------------------------------------ 4 ---

def test_a_stored_condition_that_no_longer_exists_is_ignored(rb):
    """Stored searches of older projects carry the condition `approved` (true or false), and their designs an `approved`
    field: both are ignored when read, never refused, and the answer is the one without them."""
    from stc.floorplan import reuse as RU
    assert RU.validate_conditions({"sources": ["archive"], "approved": True}, []) == []
    assert "approved" not in RU.normalise({"approved": False}) and "approved" not in RU.FIELDS
    assert any("unknown condition" in x for x in RU.validate_conditions({"aproved": True}, []))
    plain = search(rb["brief"], home=rb["home"], conditions={"sources": ["archive"]}, pictures=False)
    for old in (True, False):
        r = search(rb["brief"], home=rb["home"], conditions={"sources": ["archive"], "approved": old}, pictures=False)
        assert [c["id"] for c in r["candidates"]] == [c["id"] for c in plain["candidates"]] and r["candidates"], r["text"]
        assert "approved" not in r["conditions"] and all("approved" not in c["source"] for c in r["candidates"])
        assert all(q["name"] != "approved" for c in r["candidates"] for q in c["conditions"]) and "approved" not in r["text"]


# ------------------------------------------------------------------------------------------------------ 5 to 7 ---

def project_entry(rb, rank: int, design: str, *, score=None, approved=None, plan=None, tmp=None) -> dict:
    """A project design in the form of `project_designs.json`, made from a candidate plan of test 1 (a studio-like plan on
    the reuse shape's brief)."""
    p = rb["out"] / "plain" / f"{rank}.layout.json"
    if plan is not None:
        p = Path(tmp) / f"{design.replace('/', '_')}.layout.json"
        p.write_text(json.dumps(plan), encoding="utf-8")
    bf = Path(tmp or rb["out"]) / "brief.json"
    bf.write_text(json.dumps(rb["brief"]), encoding="utf-8")
    cand = rb["res"]["candidates"][rank - 1]
    return {"id": design, "subdivision": "S1", "building": "B1", "apartment": design.split("/")[1], "job": design.split("/")[0],
            "letter": design.split("/")[2], "brief": str(bf), "plan": str(p), "measures": None, "check": None, "picture": None,
            "outline_key": rb["res"]["target"]["outline_key"], "studio_outline_key": "S1:x", "type": "2r", "accepted": True,
            "approved": approved, "verdict": "accept", "valid": True,
            "furniture_score": score if score is not None else (cand["measures"][FUR] or {}).get("score"),
            "finished": f"2026-10-18T1{rank}:00:00", "source": None}


def test_measure_threshold_on_the_placed_value(rb, tmp_path):
    cands = rb["res"]["candidates"]
    # the threshold splits the candidates as placed: inside the walls (AP49) the first scores 96.77 and the third 94.22
    k = next(i for i, c in enumerate(cands, 1) if (c["measures"][FUR] or {}).get("score") < 95)
    assert (cands[0]["measures"][FUR] or {}).get("score") >= 95
    entries = [project_entry(rb, 1, "J1/F1-01/A", score=100.0, tmp=tmp_path),
               project_entry(rb, k, "J1/F1-02/A", score=100.0, tmp=tmp_path)]      # stored 100 (passes), placed < 95 (fails)
    r = search(rb["brief"], home=rb["home"], project_designs=entries,
                  conditions={"sources": ["project"], "measures": [{"id": FUR, "min": 95}]}, pictures=False)
    ids = [c["source"]["design"] for c in r["candidates"]]
    assert ids == ["J1/F1-01/A"], r["text"]
    assert r["counts"]["left_out"].get("a condition not met as placed") == 1
    m = [q for q in r["candidates"][0]["conditions"] if q["name"] == f"measure {FUR}"][0]
    assert m["state"] == "met" and m["value"] >= 95
    r2 = search(rb["brief"], home=rb["home"], project_designs=entries,
                   conditions={"sources": ["project"], "measures": [{"id": FUR, "min": 90}]}, pictures=False)
    assert sorted(c["source"]["design"] for c in r2["candidates"]) == ["J1/F1-01/A", "J1/F1-02/A"]


def test_judge_lines_are_never_evaluated(rb):
    r = search(rb["brief"], home=rb["home"], conditions={"sources": ["archive"], "judge": ["the kitchen faces the courtyard"], "n": 2},
                  pictures=False, limit_eval=3)
    assert r["candidates"]
    for c in r["candidates"]:
        j = [q for q in c["conditions"] if q["name"] == "judge"]
        assert j == [{"name": "judge", "state": "judge", "value": "the kitchen faces the courtyard",
                      "why": "The architect's words the tools cannot evaluate: the job's agent judges them"}]
        assert c["meets_all"] is False


def test_project_designs_and_near_identical_give_one(rb, tmp_path):
    top = json.loads((rb["out"] / "plain" / "1.layout.json").read_text(encoding="utf-8"))
    leg = dict(top["legend"])
    ch = next(c for c, t in sorted(leg.items()) if t == "Bathroom")
    leg[ch] = "WC"
    twin = dict(top, legend=leg)
    entries = [project_entry(rb, 1, "J1/F1-01/A", tmp=tmp_path, approved={"by": "the architect", "at": "2026-10-18T12:00:00", "via": "button"}),
               project_entry(rb, 1, "J2/F1-01/A", tmp=tmp_path, plan=twin),
               project_entry(rb, 2, "J1/F1-03/A", tmp=tmp_path)]
    r = search(rb["brief"], home=rb["home"], project_designs=entries, conditions={"sources": ["project"]}, pictures=False)
    ids = [c["source"]["design"] for c in r["candidates"]]
    assert all(c["source"]["kind"] == "project" and c["id"].startswith("project:") for c in r["candidates"])
    assert "J1/F1-03/A" in ids and ("J1/F1-01/A" in ids) != ("J2/F1-01/A" in ids), ids
    first = [c for c in r["candidates"] if c["source"]["design"] == "J1/F1-01/A"]
    if first:
        assert "approved" not in first[0]["source"] and first[0]["source"]["subdivision"] == "S1"      # the stored field is ignored
    w, h = len(top["grid"][0]), len(top["grid"])          # the reuse shape's grid (a fixed 16 x 10 before R4)
    assert ST.agreement(ST.type_labels(top, w, h), ST.type_labels(twin, w, h), w, h, ["id"])[0] >= 0.85


# ------------------------------------------------------------------------------------------------------------ 8 ---

def test_limit_eval(rb):
    r = search(rb["brief"], home=rb["home"], conditions={"sources": ["archive"]}, limit_eval=2, pictures=False)
    k = r["counts"]
    assert k["evaluated"] == 2 and r["not_evaluated"] == k["placed_plans"] - 2 and k["placed_plans"] > 2
    assert len(r["candidates"]) <= 2


def test_the_default_limit_follows_n(home):
    """H056: without `limit_eval` the search checks at most max(8, 2 n) placed plans (near copies of a kept candidate are
    skipped), so asking for 10 on a rectangle with 16 placed plans checks them all and every kept candidate is checked
    (the old default of 8 left 4 unchecked and kept one candidate fewer)."""
    assert [RU.default_limit_eval(n) for n in (1, 3, 4, 5, 10, 12)] == [8, 8, 8, 10, 20, 24]
    b = B.from_archive(AC.rectangle_shape(home), home)
    r = search(b, home=home, conditions={"sources": ["archive"]}, n=10, pictures=False)
    k = r["counts"]
    assert k["placed_plans"] > 8 and k["limit_eval"] == 20, k
    assert k["evaluated"] == k["placed_plans"] and r["not_evaluated"] == 0, k
    assert r["candidates"] and all(c["check"] is not None for c in r["candidates"])
    assert not any(x["state"] == "not evaluated" for c in r["candidates"] for x in c["conditions"])
    assert "not (limit_eval 20)" in r["text"]


# ------------------------------------------------------------------------------------------------------------ 9 ---

def test_placer_on_a_fake_job_folder(home, rb, tmp_path):
    job = tmp_path / "J9" / "agent"
    master = AC.MASTER
    odd = copy.deepcopy(rb["brief"])
    rows = list(odd["outline"]["rows"])
    rows[-1] = "#" + rows[-1][1:]                      # one corner cell less: an outline no archive drawing has
    odd["outline"]["rows"] = rows
    odd["id"] = "F1-02"
    odd["extra"]["source"]["value"]["outline_key"] = None
    briefs = {"F1-01": dict(rb["brief"], id="F1-01"), "F1-02": odd}
    for apt, b in briefs.items():
        a = job / "apts" / apt
        (a / "design").mkdir(parents=True)
        (a / "brief.json").write_text(json.dumps(b), encoding="utf-8")
        for f in ("criteria", "goals", "strategies", "measures"):
            (a / "design" / f"{f}.md").write_bytes((master / "design" / f"{f}.md").read_bytes())
    (job / "zones.md").write_bytes((master / "zones.md").read_bytes())
    (job / "tools").mkdir()
    (job / "tools" / "settings.json").write_text(json.dumps({"job": "J9", "kind": "archive", "apartments": ["F1-01", "F1-02"],
                                                             "archive_home": str(home)}), encoding="utf-8")
    (job / "project_designs.json").write_text("[]", encoding="utf-8")

    def place(brief_mode, **more):
        for d in ("plans",):
            if (job / d).exists():
                import shutil
                shutil.rmtree(job / d)
        (job / "conditions.json").write_text(json.dumps(dict({"sources": ["archive", "project"], "brief": brief_mode}, **more)), encoding="utf-8")
        r = subprocess.run([sys.executable, "-m", "stc.floorplan.reuse", "place", str(job)], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=900)
        assert r.returncode == 0, r.stdout[-2000:] + r.stderr[-2000:]
        return r, json.loads((job / "report.json").read_text(encoding="utf-8"))
    # the brief must be met: inside the walls with the minimums less the wall allowance (AP50) the shape's own interiors
    # meet it, so over the designs without the refill interiors the rank-1 candidate of the same search, an own interior,
    # is placed with its source; F1-02 has none
    old = {"exclude": sorted(rb["refill"])}
    r, rep = place("meets", **old)
    plan = json.loads((job / "plans" / "F1-01" / "A.layout.json").read_text(encoding="utf-8"))
    top = RU.search(briefs["F1-01"], home=home, conditions=dict({"sources": ["archive", "project"], "brief": "meets"}, **old), pictures=False)["candidates"][0]
    assert top["meets_all"] and top["check"]["valid"] and top["check"]["target_met"]
    assert plan["variant"] == "A" and plan["source"]["kind"] == "archive" and plan["source"]["changed"] is False
    assert plan["source"]["drawing"] == top["source"]["drawing"]
    assert plan["source"]["drawing"] in set().union(*rb["rec"]["versions"].values())
    assert rep["format"] == "studio-next-job-report@1" and rep["job"] == "J9"
    assert [d["plans"] for d in rep["done"]] == [["A"], []]
    # over the whole slice the rank-1 candidate is the same own interior TOP (module docstring), placed the same way
    r, rep = place("meets")
    plan = json.loads((job / "plans" / "F1-01" / "A.layout.json").read_text(encoding="utf-8"))
    top = RU.search(briefs["F1-01"], home=home, conditions={"sources": ["archive", "project"], "brief": "meets"}, pictures=False)["candidates"][0]
    assert top["meets_all"] and top["check"]["valid"] and top["check"]["target_met"]
    assert plan["variant"] == "A" and plan["source"]["kind"] == "archive" and plan["source"]["changed"] is False
    assert plan["source"]["drawing"] == top["source"]["drawing"] == TOP
    assert rep["format"] == "studio-next-job-report@1" and rep["job"] == "J9"
    assert [d["plans"] for d in rep["done"]] == [["A"], []]
    # the brief only ranks: the rank-1 candidate of the same search is placed with its source; F1-02 still has none
    r, rep = place("rank")
    plan = json.loads((job / "plans" / "F1-01" / "A.layout.json").read_text(encoding="utf-8"))
    top = RU.search(briefs["F1-01"], home=home, conditions={"sources": ["archive", "project"], "brief": "rank"}, pictures=False)["candidates"][0]
    assert plan["variant"] == "A" and plan["source"]["kind"] == "archive" and plan["source"]["changed"] is False
    assert plan["source"]["drawing"] == top["source"]["drawing"]
    assert not (job / "plans" / "F1-02").exists()
    assert [d["plans"] for d in rep["done"]] == [["A"], []]
    assert len(rep["did_not_work"]) == 1 and rep["did_not_work"][0]["what"].startswith("F1-02") and rep["did_not_work"][0]["why"]
    assert "F1-01/A" in rep["designs"] and "placed" in r.stdout


# ----------------------------------------------------------------------------------------------------------- 10 ---

def cli(*args, cwd=None, env=None):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=cwd, env=env, timeout=900)


def test_command_line_and_run_folder_tool(home, rb, tmp_path):
    bf = tmp_path / "b.json"
    bf.write_text(json.dumps(rb["brief"]), encoding="utf-8")
    cf = tmp_path / "c.json"
    cf.write_text(json.dumps({"sources": ["archive"], "n": 1}), encoding="utf-8")
    r = cli("floorplan", "reuse", "--brief", bf, "--conditions", cf, "--archive-home", home, "--out", tmp_path / "out", "--no-pictures",
            "--limit-eval", "3")
    assert r.returncode == 0, r.stderr + r.stdout
    assert "R1 archive:" in r.stdout and (tmp_path / "out" / "1.layout.json").is_file() and (tmp_path / "out" / "reuse.json").is_file()
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"measures": [{"id": "no-such-measure", "min": 1}], "colour": "red"}), encoding="utf-8")
    r = cli("floorplan", "reuse", "--brief", bf, "--conditions", bad, "--archive-home", home)
    assert r.returncode == 2 and "no-such-measure" in r.stderr and "colour" in r.stderr
    ag = {"format": "floorplan-agents@1", "agents": {"ok": {
        "kind": "command", "label": "fake (ok)", "executable": "", "models": [], "default_model": None, "needs_confirmation": False,
        "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", "ok"], "stdin": "closed", "output": "plain"}}}
    af = tmp_path / "agents.json"
    af.write_text(json.dumps(ag), encoding="utf-8")
    out = tmp_path / "run"
    r = cli("floorplan", "design", bf, "--out", out, "--agent", "ok", "--agents", af, "--prepare-only")
    assert r.returncode == 0, r.stderr + r.stdout
    d = out / "designer"
    assert (d / "tools" / "reuse.py").is_file() and "tools/reuse.py" in (d / "tools" / "README.md").read_text(encoding="utf-8")
    st = json.loads((d / "tools" / "settings.json").read_text(encoding="utf-8"))
    st.update(archive_home=str(home), reuse_conditions={"sources": ["archive"], "n": 1})
    os.chmod(d / "tools" / "settings.json", stat.S_IWRITE | stat.S_IREAD)      # a run folder's tools are read-only (`toolseal.lock`)
    (d / "tools" / "settings.json").write_text(json.dumps(st), encoding="utf-8")
    r = subprocess.run([sys.executable, "tools/reuse.py", "--limit-eval", "3", "--no-pictures"], cwd=d, capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=900)
    assert r.returncode == 0, r.stderr + r.stdout
    assert "MEETS EVERY CONDITION" in r.stdout and (d / "work" / "reuse" / "1.layout.json").is_file()
    chk = subprocess.run([sys.executable, "tools/check.py", "work/reuse/1.layout.json"], cwd=d, capture_output=True, text=True,
                         encoding="utf-8", errors="replace")
    # judged by the tools' rule set, inside the walls with the minimums less the wall allowance (AP49, AP50): valid
    assert chk.returncode == 0 and "VALID DESIGN: YES" in chk.stdout, chk.stdout[-2000:]
