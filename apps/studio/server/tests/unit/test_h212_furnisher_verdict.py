"""H212 (IN50): the furniture set furnisher-8a08d0f (the Furnisher's main at 8a08d0f, its CLI built at 0fc94c7 with
identical sources) and the switch: under a set whose answers carry the apartment block the Composer reads the
apartment's score, "every room furnished" and each room's `furnished` from the answer (`furn2.furnisher_report`,
`verdict` "furnisher"); every other answer is judged by the Composer as before (`furn2.own_report`, no `verdict`). The
room that does without its dining table (IN49) says so with its 10 points, in the form of the fallback note."""
from __future__ import annotations

import gzip
import hashlib
import json
import shutil

import pytest

from stc import config
from stc.evals.measures import furn as FN
from stc.evals.measures import furn2 as F2
from stc.evals.measures import furnsets as FS
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL
from stc_studio import problem_words as PW

SET = "furnisher-8a08d0f"
CLI_SHA = "570f8fe3d345371836a90a655e5e503d482b0c3ae0ebf0ac1d910d2241e83d39"
LIB_SHA = "98b924a06b63f12572e02c55cfd126a6b9250b2f0a8617290d1adab2bfa7fd0d"
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"

# the Furnisher's own example (its docs/2026-11-24-update.md): a 1-room apartment whose living room has no place for
# the dining table
REQ = {"rooms": [{"name": "Living room", "polygon": [[0.0, 5.625], [3.75, 5.625], [3.75, 7.5], [0.0, 7.5]], "windows": [], "area": 7.031},
                 {"name": "Kitchen", "polygon": [[0.0, 3.125], [2.5, 3.125], [2.5, 5.625], [0.0, 5.625]], "windows": [], "area": 6.25},
                 {"name": "Bathroom", "polygon": [[0.0, 1.25], [2.5, 1.25], [2.5, 3.125], [0.0, 3.125]], "windows": [], "area": 4.688}],
       "doors": [[2.813, 7.5], [1.25, 5.625], [3.125, 5.625], [1.25, 1.25]], "aptType": 1}
INP = {"rooms": {"s": {"char": "s", "type": "Studio", "lifted_type": "Studio", "area_m2": 7.031, "furnisher_name": "Living room"},
                 "k": {"char": "k", "type": "Kitchen", "lifted_type": "Kitchen", "area_m2": 6.25, "furnisher_name": "Kitchen"},
                 "b": {"char": "b", "type": "Bathroom", "lifted_type": "Bathroom", "area_m2": 4.688, "furnisher_name": "Bathroom"}}}


def _answer(**over):
    """A shortened answer of the new build (the docs' example)."""
    a = {"aptType": 1, "rooms": [
        {"name": "Living room", "score": 90, "furnished": True,
         "steps": [{"furnitureName": "Sofa", "optionCount": 2}, {"furnitureName": "Dining", "optionCount": 0}],
         "missingOptional": {"pieces": [{"furnitureName": "Dining", "id": "no-dining-table", "label": "no dining table"}],
                             "penaltyPoints": 10, "scoreBeforePenalty": 100}},
        {"name": "Kitchen", "score": 100, "furnished": True, "steps": [{"furnitureName": "Kitchen", "optionCount": 6}]},
        {"name": "Bathroom", "score": 100, "furnished": True,
         "steps": [{"furnitureName": "Shower", "optionCount": 7}, {"furnitureName": "Toilet", "optionCount": 7}, {"furnitureName": "Sinc", "optionCount": 2}]}],
        "apartment": {"score": 96.09, "furnished": True}}
    a.update(over)
    return a


def _old(a):
    """The same answer as a build without the block gives it (no apartment, no furnished, no missingOptional)."""
    a = json.loads(json.dumps(a))
    a.pop("apartment")
    for r in a["rooms"]:
        r.pop("furnished", None)
        r.pop("missingOptional", None)
    return a


# ---- task 1: the set ---------------------------------------------------------------------------------------------------

def test_the_set_its_pins_and_gzip_copy():
    d = FS.load(SET)
    assert d["kind"] == "checkout" and d["edits"] == [] and d["answer"] == "apartment"
    assert d["source"]["commit"].startswith("8a08d0f") and d["built_with"]["furnisher_commit"].startswith("0fc94c7")
    assert d["cli_sha256"] == CLI_SHA and d["library_sha256"] == LIB_SHA        # the library of 8130eaf, unchanged
    assert d["fallbacks_sha256"] != FS.load("furnisher-8130eaf")["fallbacks_sha256"]   # IN49's optional step
    pin = FS.lock_pins(SET)
    assert pin == {"library_sha256": LIB_SHA, "dist": {FN.CLI_REL: CLI_SHA}}
    raw = gzip.decompress((FS.data_dir() / f"{SET}.furnisher-cli.cjs.gz").read_bytes())
    assert hashlib.sha256(raw).hexdigest() == CLI_SHA
    assert "checkout" not in d and FS.checkout_env(SET) == "STC_FURNISHER_FURNISHER_8A08D0F"


def test_not_in_force_and_its_own_ids():
    assert TL.FURNITURE_SET != SET        # never put in force (since 2026-12-20 the set in force is furnisher-8b81e91, before it furnisher-8130eaf)
    files = DF.load(DF.master_dir())
    assert TL.effective_ruleset(files, furniture_set=SET)["ruleset"] == f"{MASTER_ID}@{SET}"
    assert TL.tools_stamp(SET)["id"] != TL.tools_stamp("furnisher-8130eaf")["id"]
    assert TL.tools_stamp(SET)["furniture_set"] == SET


def test_which_sets_read_the_verdict():
    assert FS.reads_verdict(SET)
    for n in ("pinned", "furnisher-8130eaf", "furnisher-8b81e91", "loose-a", "loose-b", "loose-c", None):
        assert not FS.reads_verdict(n)


def test_the_cli_from_the_variable_or_the_gzip_copy(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path / "scratch")
    monkeypatch.delenv(FS.checkout_env(SET), raising=False)
    p, sha = FS.cli_path(SET, FN.CLI_REL)
    assert sha == CLI_SHA and str(tmp_path / "scratch") in str(p)
    good = tmp_path / "good"
    (good / FN.CLI_REL).parent.mkdir(parents=True)
    shutil.copyfile(p, good / FN.CLI_REL)
    monkeypatch.setenv(FS.checkout_env(SET), str(good))
    assert FS.cli_path(SET, FN.CLI_REL) == (good / FN.CLI_REL, CLI_SHA)
    (good / FN.CLI_REL).write_bytes(b"another")
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path(SET, FN.CLI_REL)


def test_the_sizes_table_of_the_set():
    from stc.floorplan import cells as CE
    p = CE.furniture_sizes_file(SET)
    assert p.name == f"furniture_sizes.{SET}.json" and p.is_file()
    doc = CE.furniture_sizes(SET)
    assert doc["furniture_set"] == SET and doc["made_by"] == "tools/furniture_sizes.py"


# ---- task 2: the switch ------------------------------------------------------------------------------------------------

def test_an_answer_with_the_block_is_read_not_computed():
    a = _answer()
    a["apartment"] = {"score": 12.34, "furnished": False}       # not what the rooms give: the report must take it as it is
    rep = F2.report_of(INP, a)
    assert rep["verdict"] == "furnisher" and rep["score"] == 12.34 and rep["complete"] is False
    assert [r["ok"] for r in rep["rooms"]] == [True, True, True]
    a["rooms"][2]["furnished"] = False
    assert [r["ok"] for r in F2.report_of(INP, a)["rooms"]] == [True, True, False]


def test_an_answer_without_the_block_is_judged_by_the_composer_as_before():
    old = _old(_answer())
    rep = F2.report_of(INP, old)
    assert "verdict" not in rep and rep == F2.own_report(INP, old)
    # E12's rule: the living room without its table is not complete, score 50 x area weighted as before
    assert rep["complete"] is False and [r["ok"] for r in rep["rooms"]] == [False, True, True]
    assert rep["score"] == round((90 * 7.031 + 100 * 6.25 + 100 * 4.688) / (7.031 + 6.25 + 4.688), 2)


def test_the_missing_table_in_the_record_the_facts_and_the_words():
    rep = F2.report_of(INP, _answer())
    s = rep["rooms"][0]
    assert s["missing_optional"] == {"id": "no-dining-table", "label": "no dining table", "penalty": 10, "score_before": 100,
                                     "pieces": [["Dining", None]]}
    p = {"rooms": [{"char": c, "type": r["type"], "entered_from": None} for c, r in INP["rooms"].items()],
         "apartment": {"furnisher_doors_m": []}}
    rec = F2.record_from_report({"pl_id": "x", "hash": "h", "drawn_hash": "h", "shape_id": "s", "sym": "id", "version": "v"}, p, INP, {},
                                {"rooms": REQ["rooms"], "doors": [], "aptType": 1}, "sha", rep)
    f2 = {r["char"]: r["furn2"] for r in rec["rooms"]}
    assert f2["s"]["complete"] is True and f2["s"]["missing_steps"] == []        # the optional piece is not a missing step
    assert f2["s"]["missing_optional"]["penalty"] == 10 and rec["apartment"]["furn2"]["verdict"] == "furnisher"
    assert TL.optional_words(f2["s"]) == "no dining table, 10 points off the room score"
    ff = TL.furniture_facts(rec["apartment"]["furn2"], f2)
    assert ff["verdict"] == "furnisher" and ff["rooms"]["s"]["missing_optional_words"] == "no dining table, 10 points off the room score"
    assert "missing_optional" not in ff["rooms"]["k"]
    # the Composer's side carries no verdict field
    rec_old = F2.record_from_report({"pl_id": "x", "hash": "h", "drawn_hash": "h", "shape_id": "s", "sym": "id", "version": "v"}, p, INP, {},
                                    {"rooms": REQ["rooms"], "doors": [], "aptType": 1}, "sha", F2.report_of(INP, _old(_answer())))
    assert "verdict" not in rec_old["apartment"]["furn2"] and "verdict" not in TL.furniture_facts(rec_old["apartment"]["furn2"], {})
    f2o = {r["char"]: r["furn2"] for r in rec_old["rooms"]}
    assert f2o["s"]["missing_steps"] == ["Dining"] and "missing_optional" not in f2o["s"]


def test_the_overlap_amendment_runs_only_for_the_composer():
    sq = lambda x0, y0: {"closed": True, "points": [[x0, y0], [x0 + 1, y0], [x0 + 1, y0 + 1], [x0, y0 + 1]]}  # noqa: E731
    raw_room = {"steps": [{"furnitureName": "Sofa", "optionCount": 2, "geometry": [sq(0, 0)]},
                          {"furnitureName": "Dining", "optionCount": 1, "geometry": [sq(0.5, 0)]}]}
    old = _old(_answer())
    old["rooms"][0].update(json.loads(json.dumps(raw_room)))
    rep = TL.amend_furniture(F2.report_of(INP, old), old)
    assert rep["rooms"][0]["ok"] is False and rep["rooms"][0]["overlaps"] == [{"a": "Sofa", "b": "Dining", "m2": 0.5}]
    new = _answer()
    new["rooms"][0].update(json.loads(json.dumps(raw_room)))                  # the Furnisher says furnished: the Composer does not overrule it
    rep = TL.amend_furniture(F2.report_of(INP, new), new)
    assert rep["rooms"][0]["ok"] is True and "overlaps" not in rep["rooms"][0] and rep["complete"] is True
    new["rooms"][0]["furnished"] = False
    new["rooms"][0]["overlaps"] = [{"a": "Sofa", "b": "Dining", "m2": 0.5}]
    rep = F2.report_of(INP, new)
    assert rep["rooms"][0]["ok"] is False and rep["rooms"][0]["overlaps"] == [{"a": "Sofa", "b": "Dining", "m2": 0.5}]


def test_a_set_that_reads_the_verdict_refuses_an_answer_without_it(monkeypatch):
    monkeypatch.setattr(FS, "furnish_one", lambda req, name=None: _old(_answer()))
    with pytest.raises(FS.FurnitureSetError):
        F2.call(INP, REQ, SET)
    assert "verdict" not in F2.call(INP, REQ, "furnisher-8130eaf")


def test_the_words_of_the_room_without_its_table():
    f = {"score": 90, "complete": True, "missing_steps": [], "missing_optional": {"id": "no-dining-table", "label": "no dining table",
                                                                                "penalty": 10, "score_before": 100, "pieces": [["Dining", None]]}}
    assert TL.optional_words(f) == "no dining table, 10 points off the room score"
    assert TL.optional_words({"missing_optional": dict(f["missing_optional"], penalty=1)}) == "no dining table, 1 point off the room score"
    assert TL.optional_words({"score": 100}) is None and TL.fallback_words({"score": 100}) is None


def test_the_page_words_in_python():
    rooms = {"s": {"score": 90, "complete": True, "missing_steps": [], "missing_optional_words": "no dining table, 10 points off the room score"},
             "b": {"score": 70, "complete": True, "missing_steps": []}}
    check = {"failed": [], "failures": [], "furnisher": {"score": 85.2, "complete": True, "rooms": rooms}}
    names = {"s": "Living", "b": "Bath"}
    assert PW.furniture_notes(check, names.get) == ["Living: no dining table, 10 points off the room score"]
    assert PW.furniture_notes(check, lambda c: None) == ["s: no dining table, 10 points off the room score"]
    assert PW.furniture_notes(None, names.get) == [] and PW.furniture_notes({"furnisher": None}, names.get) == []
    fail = {"rule": "D1a", "failed": ["apartment.furn2.score"], "text": "D1a: apartment.furn2.score 85.2 (needs >= 95)"}
    check = dict(check, failures=[fail], failed=[{"id": "furniture-quality-threshold", "title": "Furniture score", "why": None, "rules": ["D1a"]}])
    texts = [p["text"] for p in PW.problem_lines(check, names.get)]
    assert "Furniture score 85.2, the threshold is 95: lowest rooms Bath 70, Living 90 (no dining table, 10 points off the room score)" in texts


def test_the_furnisher_answers_the_docs_example():
    """The real CLI of the set (the variable's folder or the gzip copy): the docs' example, read and computed."""
    try:
        out = FS.furnish_one(REQ, SET)
    except FS.FurnitureSetError as e:
        pytest.skip(f"no CLI of the set: {e}")
    if "rooms" not in out:
        pytest.skip(f"the CLI did not run: {out}")
    rep = F2.report_of(INP, out)
    assert rep["verdict"] == "furnisher" and rep["score"] == 96.09 and rep["complete"] is True
    assert rep["rooms"][0]["missing_optional"]["penalty"] == 10 and rep["rooms"][0]["score"] == 90
    own = F2.own_report(INP, out)
    assert own["score"] == 96.09 and own["complete"] is False      # the only difference: IN49's table rule
    assert [r["ok"] for r in own["rooms"]] == [False, True, True]


def test_the_unfit_list_of_the_set_is_that_of_the_set_in_force():
    """H212 task 3: the screen under furnisher-8a08d0f gives every arrangement of the shape study (5,224) the verdict,
    argument, hardness and slack it has under furnisher-8130eaf (scratch/H212/screen_compare.json), so the list carries
    over under the set's name, rows unchanged."""
    a, b = CO_load("furnisher-8130eaf"), CO_load(SET)
    assert a["impossible"] == b["impossible"] and a["hard"] == b["hard"]
    assert b["furniture_set"] == SET and b["ruleset"].endswith(f"@{SET}") and a["ruleset"].rsplit("@", 1)[0] == b["ruleset"].rsplit("@", 1)[0]
    assert len(b["impossible"]) == 69 and len(b["hard"]) == 13


def CO_load(name):
    from stc.floorplan import compliance as CO
    return CO.load_unfit(furniture_set=name)
