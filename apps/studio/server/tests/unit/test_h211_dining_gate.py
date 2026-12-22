"""H206 (decisions IN46, IN47): the furniture set of the Furnisher at 8130eaf (in force until 2026-12-20, when furnisher-8b81e91
added the living room fallbacks to it); its fallback note is read and shown.
H211 (IN48, IN49): the gate's exception for a living room without its dining table (H206's criteria line
furniture-dining-table-exception, rule D1a 3, the facts score_without_dining, complete_but_dining, gate_complete,
gate_score, dining_table_missing) is taken out again: the gate is D1a 2 (every furnished room complete, score at least
90), an apartment whose living room lacks only its dining table fails it plainly, and a fact or cached report that still
carries the removed fields is read without them. (File was test_h206_dining_gate.py.)"""
from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path

import pytest

from stc import config
from stc.designer import check as CK
from stc.evals import rulesets as RS
from stc.evals.measures import furn as FN
from stc.evals.measures import furn2 as F2
from stc.evals.measures import furnsets as FS
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

SET = "furnisher-8130eaf"
COMMIT = "8130eaf0f9c18831df6d4dfab9348dc6e5b5ba9c"
CLI_SHA = "67ddb1e8b7b59d072576a06b0c5095eea2dea7df51e0f9df3b24d7a5b8019097"
# the rule set id of the master design files: the one of before H206 again (H211); with the line furniture-dining-table-
# exception (H206 to H208) it was WITH_LINE_ID
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"
WITH_LINE_ID = "base-2026-10-22+fcccf5a26df2bc1231ff328291e282a9b0e3fad022b7075fbf473f11e0e24152"
LINE = "furniture-dining-table-exception"


# ---- the set and the set in force ---------------------------------------------------------------------------------

IN_FORCE = "furnisher-8b81e91"      # 2026-12-20: 8130eaf with fallbacks for the living room
IN_FORCE_COMMIT = "8b81e91ccf675feb96aac00cf536dc12e805b4ea"


def test_the_set_in_force_and_its_pins():
    assert TL.FURNITURE_SET == IN_FORCE and {SET, IN_FORCE} <= set(FS.names())
    for name, commit in ((IN_FORCE, IN_FORCE_COMMIT), (SET, COMMIT)):     # the set in force, and the one before it, still readable
        d = FS.load(name)
        assert d["kind"] == "checkout" and d["edits"] == [] and d["source"]["commit"] == commit
        pin = FS.lock_pins(name)
        assert pin["dist"][FN.CLI_REL] == d["cli_sha256"] and pin["library_sha256"] == d["library_sha256"]
        raw = gzip.decompress((FS.data_dir() / f"{name}.furnisher-cli.cjs.gz").read_bytes())
        assert hashlib.sha256(raw).hexdigest() == d["cli_sha256"]
    cli = config.engine_furnisher_cli(IN_FORCE)                          # the hub's engine copy is the set in force
    if cli is not None:
        assert hashlib.sha256(cli.read_bytes()).hexdigest() == FS.load(IN_FORCE)["cli_sha256"]
    d = FS.load(SET)
    assert d["kind"] == "checkout" and d["edits"] == [] and d["source"]["commit"] == COMMIT and d["cli_sha256"] == CLI_SHA
    pin = FS.lock_pins(SET)
    assert pin["dist"][FN.CLI_REL] == CLI_SHA and pin["library_sha256"] == d["library_sha256"]
    raw = gzip.decompress((FS.data_dir() / f"{SET}.furnisher-cli.cjs.gz").read_bytes())
    assert hashlib.sha256(raw).hexdigest() == CLI_SHA
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["external"]["furnisher"]
    assert "sets" not in lock and lock["commit"] != COMMIT          # deps.lock.json (the frozen briefs' record) untouched


def test_a_checkout_set_without_its_checkout_runs_from_the_gzip_copy(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path)
    monkeypatch.setattr(config, "engine_furnisher_cli", lambda name: None)     # no hub engine copy (rebuild R3)
    monkeypatch.delenv(FS.checkout_env(SET), raising=False)
    doc = FS.load(SET)
    doc["checkout"] = str(tmp_path / "no-such-folder")
    monkeypatch.setattr(FS, "_DOCS", {SET: doc})
    p, sha = FS.cli_path(SET, FN.CLI_REL)
    assert sha == CLI_SHA and hashlib.sha256(p.read_bytes()).hexdigest() == CLI_SHA and str(tmp_path) in str(p)
    # a checkout named but holding another CLI is an error, never the gzip copy
    bad = tmp_path / "bad" / FN.CLI_REL
    bad.parent.mkdir(parents=True)
    bad.write_bytes(b"other")
    monkeypatch.setenv(FS.checkout_env(SET), str(tmp_path / "bad"))
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path(SET, FN.CLI_REL)


def test_the_rule_set_ids_of_the_set_in_force_and_of_pinned():
    files = DF.load(DF.master_dir())
    assert TL.effective_ruleset(files)["ruleset"] == f"{MASTER_ID}@{IN_FORCE}"
    assert TL.effective_ruleset(files, furniture_set=SET)["ruleset"] == f"{MASTER_ID}@{SET}"
    assert TL.effective_ruleset(files, furniture_set="pinned")["ruleset"] == MASTER_ID
    rs = TL.effective_ruleset(files)
    assert rs["furniture_set"]["name"] == IN_FORCE and rs["furniture_set"]["commit"] == IN_FORCE_COMMIT
    rs = TL.effective_ruleset(files, furniture_set=SET)
    assert rs["furniture_set"]["name"] == SET and rs["furniture_set"]["commit"] == COMMIT
    assert MASTER_ID != WITH_LINE_ID


def test_a_rule_set_of_furn_measures_with_pinned_when_nobody_switched():
    from stc.floorplan import brief as B
    fx = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "H204"
    b = B.load(fx / "r0003-1r.brief.json")
    lay = json.loads((fx / "r0003_q1.layout.json").read_text(encoding="utf-8"))
    try:
        FN.engine()
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no pinned Furnisher on this machine: {e}")
    r = TL.run_measure(b, {k: lay[k] for k in ("grid", "legend", "doors")}, ruleset=TL.RULESET_BEFORE)
    assert "furniture_set" not in r
    with pytest.raises(FS.FurnitureSetError):
        TL.run_measure(b, {k: lay[k] for k in ("grid", "legend", "doors")}, ruleset=TL.RULESET_BEFORE, furniture_set=SET)


# ---- the fallback note -------------------------------------------------------------------------------------------

def _inp(rooms):
    return {"rooms": {c: {"char": c, "type": t, "lifted_type": t, "area_m2": a, "furnisher_name": t} for c, t, a in rooms},
            "doors": [], "panel_m": 0.15}


def _room(score, steps, fallback=None, step_scores=None):
    rm = {"score": score, "steps": [{"furnitureName": n, "optionCount": k} for n, k in steps], "warnings": []}
    if fallback:
        rm["fallback"] = fallback
    if step_scores is not None:
        rm["stepScores"] = step_scores
    return rm


def _p(chars):
    return {"rooms": [{"char": c, "entered_from": "x"} for c in chars], "apartment": {"furnisher_doors_m": []}}


def test_the_fallback_note_is_read_and_shown():
    inp = _inp([("a", "Bathroom", 4.0), ("b", "Bedroom", 12.0)])
    fb = {"id": "bathtub-160", "label": "bathtub 1.60 m and washbasin free area 1.12 m deep (instead of 1.70 m and 1.15 m)",
          "penaltyPoints": 2, "scoreBeforePenalty": 100, "pieces": [{"furnitureName": "Bathtube160", "replaces": "Bathtube"},
                                                                       {"furnitureName": "Sinc112", "replaces": "Sinc"}]}
    out = {"rooms": [_room(98, [("Bathtube160", 2), ("Toilet", 3), ("Sinc112", 2)], fb), _room(100, [("Bed", 2), ("Wardrobe", 3)])]}
    rep = F2.report_of(inp, out)
    assert rep["rooms"][0]["fallback"] == {"id": "bathtub-160", "label": fb["label"], "penalty": 2, "score_before": 100,
                                           "pieces": [["Bathtube160", "Bathtube"], ["Sinc112", "Sinc"]]}
    assert "fallback" not in rep["rooms"][1]
    rec = F2.record_from_report({}, _p("ab"), inp, {}, {"rooms": [1, 2], "doors": [], "aptType": 3}, "s", rep)
    f2 = {r["char"]: r["furn2"] for r in rec["rooms"]}
    assert f2["a"]["fallback"]["penalty"] == 2 and "fallback" not in f2["b"]
    assert TL.fallback_words(f2["a"]) == fb["label"] + ", 2 points off the room score"
    ff = TL.furniture_facts(rec["apartment"]["furn2"], f2)
    assert ff["rooms"]["a"]["fallback_words"].startswith("bathtub 1.60 m") and "fallback" not in ff["rooms"]["b"]
    # the next alternative costs nothing
    assert TL.fallback_words({"fallback": {"label": "Bathtube instead of Shower", "penalty": 0}}) == "Bathtube instead of Shower, no points off"


# ---- H211: the exception taken out again --------------------------------------------------------------------------

def _gate(v, f2):
    rs = RS.resolve({"ruleset": f"t{v}", "rules": [{"rule": "D1a", "version": v}], "valid": [], "gate": ["D1a"], "reads": ["furn2"]})
    return CK.evaluate(rs, {"apartment": {"furn2": f2}, "rooms": []})["gate"]


SOFA_DINING = [{"furnitureName": "Sofa", "nodeScore": 1.0, "levelWeight": 0.5}, {"furnitureName": "Dining", "nodeScore": 0.0, "levelWeight": 0.5}]
REMOVED_APT = ("complete_but_dining", "gate_complete", "gate_score", "dining_table_missing")


def _apartment(living, other=100):
    """A 3-room-like apartment: living room 20 m2, bedroom 12 m2, bathroom 5 m2."""
    rooms = [("l", "Living room", 20.0), ("b", "Bedroom", 12.0), ("w", "Bathroom", 5.0)]
    out = {"rooms": [living, _room(other, [("Bed", 2), ("Wardrobe", 2)]), _room(100, [("Bathtube", 2), ("Toilet", 2), ("Sinc", 2)])]}
    inp = _inp(rooms)
    rep = F2.report_of(inp, out)
    return rep, F2.record_from_report({}, _p([c for c, _t, _a in rooms]), inp, {}, {"rooms": rooms, "doors": [], "aptType": 3}, "s", rep)


def test_the_rule_library_and_the_base_have_no_d1a_3_and_the_gate_is_d1a_2():
    with pytest.raises(Exception):
        RS.library_rule("D1a", 3)
    assert RS.library_rule("D1a", 2)["rule"] == "D1a"
    base = TL.model_ruleset(TL.RULESET)
    assert LINE not in base["ticks"]["criteria"] and {"rule": "D1a", "version": 2} in base["rules"] and base["gate"] == ["D1a"]
    files = DF.load(DF.master_dir())
    assert not any(x.get("id") == LINE for x in files["criteria"])
    assert ("criteria", LINE) not in DF.TOOL_NUMBERS and LINE not in TL.CRITERIA_RULES
    rs = TL.effective_ruleset(files, furniture_set="pinned")
    assert rs["ruleset"] == MASTER_ID and rs["gate"] == ["D1a"]
    assert [r["version"] for r in rs["rules"] if r["rule"] == "D1a"] == [2]
    ov = TL.ticks_overlay(files)
    assert "drop" not in ov and all(a["in"] == "valid" for a in ov["add"])
    for name in ("GATE_LEAVES", "DINING_LINE", "gate_version", "gate_threshold"):
        assert not hasattr(TL, name), name
    for name in ("gate_facts", "_without_dining", "_SOFA_ONLY"):
        assert not hasattr(F2, name), name


def test_a_living_room_without_only_its_dining_table_fails_the_gate():
    rep, rec = _apartment(_room(50, [("Sofa", 3), ("Dining", 0)], step_scores=SOFA_DINING))
    a = rec["apartment"]["furn2"]
    assert a["complete"] is False and a["incomplete_rooms"] == 1
    assert a["score"] == round((50 * 20 + 100 * 12 + 100 * 5) / 37, 2) == 72.97
    assert not set(REMOVED_APT) & set(a)
    liv = {r["char"]: r["furn2"] for r in rec["rooms"]}["l"]
    assert liv["missing_steps"] == ["Dining"] and liv["complete"] is False and "score_without_dining" not in liv
    assert "score_without_dining" not in rep["rooms"][0]
    assert _gate(2, a) == "fail"
    # the same apartment with the dining table placed passes
    _rep, rec = _apartment(_room(100, [("Sofa", 3), ("Dining", 2)]))
    assert _gate(2, rec["apartment"]["furn2"]) == "pass"


def test_the_check_names_the_missing_dining_table_as_a_plain_failure():
    base = {"brief_id": "b", "variant": "v", "tool": "t", "ruleset": MASTER_ID, "brief_fit": [], "plan_problems": [], "rooms": [], "lines": [], "brief_notes": [],
            "failures": ["FAIL D1a Living room 'l': the Dining fits nowhere"], "valid": True, "target": False}
    c = dict(base, furniture=TL.furniture_facts({"score": 72.97, "complete": False},
                                                {"l": {"score": 50, "complete": False, "missing_steps": ["Dining"], "score_without_dining": 100.0}}))
    assert c["furniture"] == {"score": 72.97, "every_room_complete": False,
                              "rooms": {"l": {"score": 50, "complete": False, "missing_steps": ["Dining"]}}}
    lines = TL.check_text(c).splitlines()
    assert "  l: score 50, complete False, missing ['Dining']" in lines
    assert "TARGET (valid, every furnished room complete, apartment score >= 90): FAIL" in lines
    assert not any("no dining table" in x or "gate's score" in x or "except a living room" in x for x in lines)
    # a check cached between H206 and H211 (its furniture block with gate, gate_score, dining_table_missing) reads the same
    old = dict(base, furniture=dict(c["furniture"], gate_score=100.0, dining_table_missing=["l"],
                                    gate={"rule": "D1a", "version": 3, "score_min": 90, "dining_table_exception": True}))
    old["furniture"]["rooms"] = {"l": dict(c["furniture"]["rooms"]["l"], score_without_dining=100.0)}
    assert TL.check_text(old) == TL.check_text(c)


def test_an_old_fact_or_cached_report_with_the_removed_fields_is_read():
    """A record or a furniture cache entry written between H206 and H211 carries score_without_dining and the four
    apartment fields: the readers take what they know and the gate D1a 2 judges it on complete and score."""
    rep, _rec = _apartment(_room(50, [("Sofa", 3), ("Dining", 0)], step_scores=SOFA_DINING))
    old_rep = json.loads(json.dumps(rep))
    old_rep["rooms"][0]["score_without_dining"] = 100.0                  # as H206's report_of wrote it into the cache
    inp = _inp([("l", "Living room", 20.0), ("b", "Bedroom", 12.0), ("w", "Bathroom", 5.0)])
    rec = F2.record_from_report({}, _p("lbw"), inp, {}, {"rooms": [1, 2, 3], "doors": [], "aptType": 3}, "s", old_rep)
    assert not set(REMOVED_APT) & set(rec["apartment"]["furn2"])
    assert "score_without_dining" not in {r["char"]: r["furn2"] for r in rec["rooms"]}["l"]
    # a stored fact of H206 (apartment.furn2 with the gate fields, the living room with score_without_dining)
    old_fact = dict(rec["apartment"]["furn2"], complete_but_dining=True, gate_complete=True, gate_score=100.0, dining_table_missing=["l"])
    assert _gate(2, old_fact) == "fail"
    fr = {"l": dict({r["char"]: r["furn2"] for r in rec["rooms"]}["l"], score_without_dining=100.0)}
    ff = TL.furniture_facts(old_fact, fr)
    assert ff == {"score": old_fact["score"], "every_room_complete": False,
                  "rooms": {"l": {"score": 50, "complete": False, "missing_steps": ["Dining"]}}}
    # the studio's check detail of an old check (H206's furniture block with gate and dining_table_missing)
    from stc_studio import edits as ED
    chk = {"failures": [], "furniture": dict(ff, gate={"rule": "D1a", "version": 3, "score_min": 90, "dining_table_exception": True},
                                             gate_score=100.0, dining_table_missing=["l"])}
    fu = ED.check_detail({}, chk)["furnisher"]
    assert fu == {"score": old_fact["score"], "complete": False, "rooms": {"l": {"score": 50, "complete": False, "missing_steps": ["Dining"]}}}


def test_an_old_project_copy_with_the_line_ticked_keeps_the_gate_d1a_2():
    """A project's design files copied while the line was in the master (H206 to H208) still hold it ticked: no tool
    knows the id now, so it is a line to judge by hand and the rule set is the master's."""
    files = DF.load(DF.master_dir())
    old = json.loads(json.dumps(files))
    thr = next(x for x in old["criteria"] if x.get("id") == "furniture-quality-threshold")
    line = dict(thr, id=LINE, title="Living room without a dining table", bold=[],
                text="**Living room without a dining table.** A living room where only the dining table cannot be placed does not fail the furniture score.",
                sentence="A living room where only the dining table cannot be placed does not fail the furniture score.")
    old["criteria"].append(line)
    assert DF.read_line(line)["status"] == "judge"
    rs = TL.effective_ruleset(old, furniture_set="pinned")
    assert rs["ruleset"] == MASTER_ID and [r["version"] for r in rs["rules"] if r["rule"] == "D1a"] == [2]
