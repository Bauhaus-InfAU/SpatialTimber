"""H207: the refill batch under the furniture set in force: the work list of the set is read (else H200's), a list of
another set is refused, the attempts are counted per set (new set, new attempts), the hard pairs of the set's unfit list
start at `--effort-hard`, a pair proven unfit is left out only on the variant the proof holds for, and the dry run writes
nothing. Synthetic data, no model call."""
from __future__ import annotations

from stc import config  # rebuild R1

import argparse
import json
import sys
from pathlib import Path

import pytest

from stc.archive import refill as RF

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
import batch as BT  # noqa: E402

SET = "furnisher-8b81e91"  # 2026-12-20: the set in force is furnisher-8b81e91 (the living room fallbacks); before: furnisher-8130eaf
KEY = "0.0,0.0;5.0,0.0;5.0,6.25;0.0,6.25"


def _attempt(pd, name, outcome, fset=None):
    d = pd / name
    d.mkdir(parents=True)
    rec = {"outcome": outcome, "variant": "V1"}
    if fset:
        rec["furniture_set"] = fset
    (d / "refill.json").write_text(json.dumps(rec), encoding="utf-8")


def test_the_misses_count_per_set_so_a_new_set_gets_new_attempts(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "not_complying")                 # batch 1: no field, counted under pinned
    _attempt(pd, "i1a2", "not_distinct")
    assert RF.set_of({}) == "pinned" and RF.LEGACY_SET == "pinned"
    assert RF.next_run(pd, 2)["do"] == "open"             # without a set: every attempt counts, as before
    assert RF.next_run(pd, 2, furniture_set="pinned")["do"] == "open"
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 1, "a": 3, "n": 1, "run": "i1a3"}
    _attempt(pd, "i1a3", "not_complying", SET)
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 1, "a": 4, "n": 2, "run": "i1a4"}
    _attempt(pd, "i1a4", "not_complying", SET)
    nx = RF.next_run(pd, 2, furniture_set=SET)
    assert nx["do"] == "open" and "i1a3" in nx["why"] and "i1a1" not in nx["why"] and SET in nx["why"]
    assert RF.next_run(pd, 2, retries=2, furniture_set=SET)["n"] == 3


def test_a_staged_interior_counts_under_every_set(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "staged")                         # staged under pinned
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 2, "a": 1, "n": 1, "run": "i2a1"}
    assert RF.next_run(pd, 1, furniture_set=SET) == {"do": "covered"}


def test_a_miss_staged_later_counts_as_staged_and_keeps_its_record(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "not_complying")
    _attempt(pd, "i1a2", "not_complying")
    (pd / "i1a2" / RF.LATER_FILE).write_text(json.dumps({"hash": "h", "furniture_set": SET}), encoding="utf-8")
    att = RF.attempts_of(pd)[1]
    assert [(r["run"], r["outcome"], r.get("outcome_at_run")) for r in att] == [("i1a1", "not_complying", None), ("i1a2", "staged", "not_complying")]
    assert json.loads((pd / "i1a2" / "refill.json").read_text(encoding="utf-8"))["outcome"] == "not_complying"
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 2, "a": 1, "n": 1, "run": "i2a1"}


def test_a_staged_interior_withdrawn_later_is_a_miss_under_the_withdrawing_set(tmp_path):
    """H211: an interior staged later (H207) or by the batch itself that a later rule set no longer accepts carries
    `withdrawn` in its staged_later.json: the run is a miss under that furniture set, its refill.json unchanged."""
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "staged")                                 # the batch staged it under pinned
    _attempt(pd, "i2a1", "not_complying")
    _attempt(pd, "i2a2", "not_complying")
    wd = {"furniture_set": SET, "ruleset": "base+e6e9b922@" + SET, "why": "the dining table fits nowhere in the living room (IN49)"}
    (pd / "i2a2" / RF.LATER_FILE).write_text(json.dumps({"hash": "h", "furniture_set": SET, "withdrawn": wd}), encoding="utf-8")
    att = RF.attempts_of(pd)
    assert [(r["run"], r["outcome"], RF.set_of(r)) for r in att[2]] == [("i2a1", "not_complying", "pinned"), ("i2a2", "not_complying", SET)]
    assert att[2][1]["outcome_at_run"] == "not_complying" and att[2][1]["staged_later"]["withdrawn"] == wd
    # one miss under the set: interior 2 gets its second attempt under it (n 2: the retry effort)
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 2, "a": 3, "n": 2, "run": "i2a3"}
    # a run the batch staged itself, withdrawn: interior 1 is open again under the set
    (pd / "i1a1" / RF.LATER_FILE).write_text(json.dumps({"hash": None, "withdrawn": wd}), encoding="utf-8")
    assert RF.next_run(pd, 2, furniture_set=SET) == {"do": "run", "k": 1, "a": 2, "n": 2, "run": "i1a2"}
    assert json.loads((pd / "i1a1" / "refill.json").read_text(encoding="utf-8"))["outcome"] == "staged"


def test_the_list_of_the_set_is_read_else_h200s(tmp_path):
    (tmp_path / "scratch" / "H200").mkdir(parents=True)
    h200 = tmp_path / "scratch" / "H200" / "to_design.json"
    h200.write_text(json.dumps({"pairs": []}), encoding="utf-8")
    assert RF.to_design_of(tmp_path, SET) == h200
    assert RF.list_set(h200) == "pinned"
    own = tmp_path / "scratch" / "archive_refill" / f"to_design.{SET}.json"
    own.parent.mkdir(parents=True)
    own.write_text(json.dumps({"furniture_set": SET, "pairs": []}), encoding="utf-8")
    assert RF.to_design_of(tmp_path, SET) == own and RF.list_set(own) == SET
    assert RF.to_design_of(tmp_path, "pinned") == h200


def test_the_unfit_list_is_used_only_under_its_set():
    u = {"furniture_set": SET, "impossible": [{"pair": "a|1r", "shape_ids": ["s1"]}], "hard": [{"pair": "b|2r", "shape_ids": ["s2"]}]}
    got = RF.unfit_of(u, SET)
    assert set(got["impossible"]) == {"a|1r"} and set(got["hard"]) == {"b|2r"}
    assert RF.unfit_of(u, "pinned") == {"impossible": {}, "hard": {}}
    assert RF.unfit_of(dict(u, furniture_set=None), "pinned")["hard"]          # a list without the field is pinned's
    assert RF.unfit_of(None, SET) == {"impossible": {}, "hard": {}}


def test_a_hard_pair_starts_at_the_higher_effort():
    b = BT.Batch.__new__(BT.Batch)
    b.a = argparse.Namespace(effort="low", effort_retry="medium", effort_hard="medium", model="opus", prompt="fast")
    assert [b.effort_of(1), b.effort_of(2)] == ["low", "medium"]
    assert [b.effort_of(1, hard=True), b.effort_of(2, hard=True)] == ["medium", "medium"]
    b.a.effort_hard = "high"
    assert [b.effort_of(1, hard=True), b.effort_of(2, hard=True)] == ["high", "high"]    # the retry never lowers it
    b.a.effort_hard = None
    assert b.effort_of(1, hard=True) == "low"
    b.a = argparse.Namespace(effort="medium", effort_retry=None, effort_hard=None, model="opus", prompt="fast")
    assert [b.effort_of(1), b.effort_of(2), b.effort_of(1, hard=True)] == ["medium"] * 3   # normal thinking throughout


def _home(tmp_path, list_set=SET, with_own=True):
    h = tmp_path / "home"
    shapes = [{"shape_id": "a" * 64, "outline_key": KEY, "type": "1r", "n_apartments": 30},
              {"shape_id": "b" * 64, "outline_key": KEY, "type": "1r", "n_apartments": 10},
              {"shape_id": "c" * 64, "outline_key": KEY, "type": "2r", "n_apartments": 20}]
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": shapes}), encoding="utf-8")
    pairs = [{"pair": f"{KEY}|1r", "rank": 1, "outline_key": KEY, "type": "1r", "occurrences": 40, "complying_now": 0, "complying_ids": [], "in_80": True},
             {"pair": f"{KEY}|2r", "rank": 2, "outline_key": KEY, "type": "2r", "occurrences": 20, "complying_now": 1, "complying_ids": [], "in_80": True}]
    (h / "scratch" / "H200").mkdir(parents=True)
    (h / "scratch" / "H200" / "to_design.json").write_text(json.dumps({"pairs": [dict(p, complying_now=0) for p in pairs]}), encoding="utf-8")
    st = h / "scratch" / "archive_refill"
    st.mkdir(parents=True)
    if with_own:
        (st / f"to_design.{list_set}.json").write_text(json.dumps({"furniture_set": list_set, "pairs": pairs}), encoding="utf-8")
    (st / "unfit_shapes.json").write_text(json.dumps({"furniture_set": SET, "impossible": [{"pair": f"{KEY}|1r", "shape_ids": ["b" * 64]}],
                                                      "hard": [{"pair": f"{KEY}|2r", "shape_ids": ["c" * 64]}]}), encoding="utf-8")
    return h


def _args(**kw):
    a = dict(furniture_set=None, to_design=None, unfit=None, effort="low", effort_retry="medium", effort_hard="medium", model="opus",
             prompt="fast", target=2, retries=1, types=None, pairs=None, only=None, runs=None, workers=2, dry_run=True, skip_impossible=True)
    a.update(kw)
    return argparse.Namespace(**a)


def test_the_batch_takes_the_list_of_the_set_in_force_and_its_hard_pairs(tmp_path, capsys):
    h = _home(tmp_path)
    b = BT.Batch(h, _args())
    assert b.fset == SET and b.to_design.name == f"to_design.{SET}.json"
    assert [p["complying_now"] for p in b.pairs] == [0, 1]                    # the set's list, not H200's zeros
    assert b.is_hard(b.pairs[1]) and not b.is_hard(b.pairs[0])
    assert b.proven_unfit(b.pairs[0]) is None                                 # proven on variant b only; the batch designs on a
    before = sorted(str(p) for p in h.rglob("*"))
    assert b.run() == 0
    out = capsys.readouterr().out
    assert sorted(str(p) for p in h.rglob("*")) == before                     # the dry run writes nothing
    assert "r0002-2r 20 apartments, have 1, need 1" in out and "HARD" in out and "effort medium" in out
    summ = json.loads(out.split("# summary ", 1)[1].splitlines()[0])
    assert summ == {"pairs": 2, "interiors_needed": 3, "on_hard_pairs": {"pairs": 1, "interiors": 1}, "next_run": 2,
                    "left_open_under_this_set": 0, "retry_next": 0}
    cmd = b.command(Path("brief.json"), Path("out"), [], "low")
    assert cmd[cmd.index("--furniture-set") + 1] == SET


def test_a_pair_proven_on_its_designed_variant_is_left_out(tmp_path, capsys):
    h = _home(tmp_path)
    u = json.loads((h / "scratch/archive_refill/unfit_shapes.json").read_text(encoding="utf-8"))
    u["impossible"][0]["shape_ids"] = ["a" * 64]
    (h / "scratch/archive_refill/unfit_shapes.json").write_text(json.dumps(u), encoding="utf-8")
    b = BT.Batch(h, _args())
    assert b.run() == 0
    out = capsys.readouterr().out
    assert "r0001-1r: skipped, proven impossible under furnisher-8b81e91" in out
    assert json.loads(out.split("# summary ", 1)[1].splitlines()[0])["pairs"] == 1


def test_a_list_of_another_set_is_refused_and_h200s_is_taken_with_a_note(tmp_path):
    h = _home(tmp_path, list_set="pinned")
    with pytest.raises(SystemExit, match="counted under the furniture set 'pinned'"):
        BT.Batch(h, _args(to_design=str(h / "scratch/archive_refill/to_design.pinned.json")))
    h2 = _home(tmp_path / "x", with_own=False)
    b = BT.Batch(h2, _args())
    assert b.to_design.parent.name == "H200" and "names no furniture set" in b.list_note
    b = BT.Batch(h, _args(furniture_set="pinned"))
    assert b.to_design.name == "to_design.pinned.json" and b.unfit == {"impossible": {}, "hard": {}}


def test_the_record_beside_a_staged_drawing(tmp_path):
    p = RF.write_judged(tmp_path, SET, "rs@" + SET, "complies", 97.5, by="test", at="2026-11-24T06:00:00")
    assert p.name == RF.JUDGED_FILE and RF.JUDGED_FILE not in RF.STAGE_FILES
    assert json.loads(p.read_text(encoding="utf-8")) == {"furniture_set": SET, "ruleset": "rs@" + SET, "outcome": "complies",
                                                         "furniture_score": 97.5, "by": "test", "at": "2026-11-24T06:00:00"}
