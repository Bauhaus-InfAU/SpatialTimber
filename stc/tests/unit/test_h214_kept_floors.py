"""H214 (IN53, IN55): the refill list on the floors that remain when every floor division holding a proven-impossible
arrangement is discarded. The counts (tools/refill/kept_floors.py), the arrangement a pair is designed on
(stc.archive.refill.chosen_variant with the counts, tools/refill/batch.py Batch.design_variant), the order and the rows the
batch leaves out (load_pairs, work_list, `left_out`), and the list's rows (kept_floors.relist). No model call."""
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
import kept_floors as KF  # noqa: E402

SET = "furnisher-8b81e91"  # 2026-12-20: the set in force is furnisher-8b81e91 (the living room fallbacks); before: furnisher-8130eaf
KEY = "0.0,0.0;1.0,0.0;1.0,1.0;0.0,1.0"
A, Bs, C, D = "a" * 64, "b" * 64, "c" * 64, "d" * 64


def _shapes():
    return [{"shape_id": A, "outline_key": KEY, "type": "1r", "n_apartments": 30},
            {"shape_id": Bs, "outline_key": KEY, "type": "1r", "n_apartments": 10},
            {"shape_id": C, "outline_key": KEY, "type": "1r", "n_apartments": 10},
            {"shape_id": D, "outline_key": KEY, "type": "2r", "n_apartments": 20}]


P1 = {"pair": f"{KEY}|1r", "outline_key": KEY, "type": "1r"}


def test_the_arrangement_is_the_most_frequent_on_the_remaining_floors_never_an_impossible_one():
    by = RF.variants_by_pair(_shapes())
    assert RF.chosen_variant(P1, by)["shape_id"] == A and RF.chosen_variant(P1, by)["basis"] == "all floors"      # the rule of before
    kept = {A: [30, 2], Bs: [10, 9], C: [10, 9]}
    v = RF.chosen_variant(P1, by, kept)
    assert v["shape_id"] == Bs and v["n_apartments_kept"] == 9 and v["share"] == 0.45 and v["basis"] == "remaining floors"  # tie: smallest id
    assert RF.chosen_variant(P1, by, kept, impossible={Bs})["shape_id"] == C
    assert RF.chosen_variant(P1, by, {A: [30, 0], Bs: [10, 0], C: [10, 0]}, impossible={Bs})["shape_id"] == A   # none kept: all floors, not impossible
    assert RF.chosen_variant(P1, by, kept, impossible={A, Bs, C})["basis"] == "all floors"                       # every variant impossible


def test_the_order_and_the_rows_left_out(tmp_path):
    ps = [{"pair": "x|1r", "rank": 1, "type": "1r", "occurrences": 900, "occurrences_kept": 10, "complying_now": 0, "in_80": True},
          {"pair": "y|1r", "rank": 2, "type": "1r", "occurrences": 500, "occurrences_kept": 400, "complying_now": 0, "in_80": True},
          {"pair": "z|2r", "rank": 3, "type": "2r", "occurrences": 800, "occurrences_kept": 0, "complying_now": 0, "in_80": False,
           "left_out": "IN55: ..."},
          {"pair": "w|2r", "rank": 324, "type": "2r", "occurrences": 60, "occurrences_kept": 60, "complying_now": 0, "in_80": True,
           "left_out": "by hand"}]
    f = tmp_path / "list.json"
    f.write_text(json.dumps({"pairs": ps}), encoding="utf-8")
    loaded = RF.load_pairs(f)
    assert [p["rank"] for p in loaded] == [2, 324, 1, 3]                     # by the apartments on the remaining floors
    assert [w["pair"]["rank"] for w in RF.work_list(loaded, {}, target=2)] == [2, 1]   # left_out is read even with in_80 true
    assert [w["pair"]["rank"] for w in RF.work_list(loaded, {}, target=2, in_80_only=False)] == [2, 1]


def _study(home: Path):
    """Two building setups; divisions by `subdivision`; shape B is impossible."""
    runs = home / "scratch" / "H174" / "runs" / "vendored"
    floors = {"s1": [[A, D], [Bs, D], [C]], "s2": [[A], [A, Bs]]}
    for name, divs in floors.items():
        rd = runs / name
        rd.mkdir(parents=True)
        links, apts, n = [], [], 0
        for i, div in enumerate(divs):
            for sid in div:
                n += 1
                links.append({"record": f"C{n:03d}", "shape_id": sid})
                apts.append({"subdivision": i, "storey": 0, "unit_id": f"u{n}", "record": f"C{n:03d}"})
        (rd / "result.json").write_text(json.dumps({"building": name, "depth": 10, "mix": "m", "links": links, "apartments": apts}), encoding="utf-8")
    (home / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": _shapes()}), encoding="utf-8")


def test_the_counts_on_the_remaining_floors(tmp_path):
    _study(tmp_path)
    c = KF.count(tmp_path, {Bs})
    assert (c["divisions"], c["discarded"], c["apartments"], c["apartments_remaining"]) == (5, 2, 8, 4)
    assert c["shapes"] == {A: [3, 2], Bs: [2, 0], C: [1, 1], D: [2, 1]}
    out = tmp_path / "k.json"
    u = tmp_path / "u.json"
    u.write_text(json.dumps({"impossible": [{"pair": f"{KEY}|1r", "shape_ids": [Bs]}]}), encoding="utf-8")
    assert KF.main(["counts", "--unfit", str(u), "--out", str(out), "--home", str(tmp_path)]) == 0
    k = json.loads(out.read_text(encoding="utf-8"))
    assert k["format"] == KF.FORMAT and k["impossible_shape_ids"] == [Bs] and k["shapes"] == c["shapes"]
    pc = KF.pair_counts(_shapes(), k)
    assert pc == {f"{KEY}|1r": [6, 3], f"{KEY}|2r": [2, 1]}


def test_the_list_keeps_ranks_adds_new_pairs_and_says_why_a_row_is_left_out():
    pc = {"p|1r": [100, 90], "q|2r": [80, 5], "r|3r": [50, 0], "n|4r": [30, 30], "m|5r": [20, 20]}
    present = {"pairs": [{"pair": "p|1r", "rank": 1, "outline_key": "p", "type": "1r", "occurrences": 100, "in_80": True},
                         {"pair": "q|2r", "rank": 2, "outline_key": "q", "type": "2r", "occurrences": 80, "in_80": True},
                         {"pair": "r|3r", "rank": 3, "outline_key": "r", "type": "3r", "occurrences": 50, "in_80": True}]}
    top = KF.cut80(pc, {"p|1r": 1, "q|2r": 2, "r|3r": 3}, share=0.8)
    assert top == ["p|1r", "n|4r"]                                          # 90 + 30 = 120 of 145, at least 116
    assert KF.cut80(pc, {}, share=0.9) == ["p|1r", "n|4r", "m|5r"]
    new_rows = {"n|4r": {"complying_now": 1, "complying_ids": ["h"]}}
    rows = KF.relist(present, pc, top, new_rows, unfit_pairs={"r|3r"})
    by = {r["pair"]: r for r in rows}
    assert [(r["pair"], r["rank"]) for r in rows] == [("p|1r", 1), ("q|2r", 2), ("r|3r", 3), ("n|4r", 4)]
    assert by["p|1r"]["in_80"] and not by["p|1r"].get("left_out") and by["p|1r"]["occurrences_kept"] == 90
    assert not by["q|2r"]["in_80"] and by["q|2r"]["in_80_all_floors"] and "5 of its 80 apartments" in by["q|2r"]["left_out"]
    assert "proven impossible; none of its apartments" in by["r|3r"]["left_out"]
    assert by["n|4r"]["new_in"] and by["n|4r"]["occurrences"] == 30 and by["n|4r"]["complying_ids"] == ["h"]
    assert by["n|4r"]["share_cum_kept"] == round(120 / 145, 4) and by["q|2r"]["share_cum_kept"] is None
    with pytest.raises(SystemExit, match="the study counts 99"):
        KF.relist(present, dict(pc, **{"p|1r": [99, 90]}), top, new_rows, set())


def _home(tmp_path, kept=True):
    h = tmp_path / "home"
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": _shapes()}), encoding="utf-8")
    st = h / "scratch" / "archive_refill"
    (st / "briefs").mkdir(parents=True)
    pairs = [dict(P1, rank=1, occurrences=50, occurrences_kept=20, complying_now=0, complying_ids=[], in_80=True),
             {"pair": f"{KEY}|2r", "rank": 2, "outline_key": KEY, "type": "2r", "occurrences": 20, "occurrences_kept": 0, "complying_now": 0,
              "complying_ids": [], "in_80": False, "left_out": "IN55: 0 of its 20 apartments are on the remaining floors"}]
    head = {"furniture_set": SET, "pairs": pairs}
    if kept:
        head["kept_floors"] = "scratch/archive_refill/kept_floors.json"
        (st / "kept_floors.json").write_text(json.dumps({"format": KF.FORMAT, "impossible_shape_ids": [C],
                                                         "shapes": {A: [30, 2], Bs: [10, 9], C: [10, 9], D: [20, 0]}}), encoding="utf-8")
    (st / f"to_design.{SET}.json").write_text(json.dumps(head), encoding="utf-8")
    (st / "unfit_shapes.json").write_text(json.dumps({"furniture_set": SET, "impossible": [{"pair": f"{KEY}|1r", "shape_ids": [C]}], "hard": []}),
                                          encoding="utf-8")
    return h


def _args(**kw):
    a = dict(furniture_set=None, to_design=None, unfit=None, kept_floors=None, effort="low", effort_retry="medium", effort_hard="medium", model="opus",
             prompt="fast", target=2, retries=1, types=None, pairs=None, only=None, runs=None, workers=2, dry_run=True, skip_impossible=True)
    a.update(kw)
    return argparse.Namespace(**a)


def _variant_file(h, sid):
    (h / "scratch/archive_refill/briefs/r0001-1r.variant.json").write_text(json.dumps({"shape_id": sid}), encoding="utf-8")
    (h / "scratch/archive_refill/briefs/r0001-1r.brief.json").write_text("{}", encoding="utf-8")


def test_the_batch_designs_on_the_arrangement_of_the_remaining_floors(tmp_path, capsys):
    h = _home(tmp_path)
    b = BT.Batch(h, _args())
    assert b.kept_file.name == "kept_floors.json" and b.impossible_ids == {C}
    p = b.pairs[0]
    dv = b.design_variant(p)
    assert dv["shape_id"] == Bs and dv["brief"].name == "r0001-1r.brief.json"            # no brief yet: the usual name
    assert b.proven_unfit(p) is None
    _variant_file(h, Bs)
    assert b.design_variant(p)["why"] == "the pair's brief is on this arrangement"
    _variant_file(h, A)                                                                  # an earlier brief on the all-floors arrangement
    dv = b.design_variant(p)
    assert dv["shape_id"] == Bs and dv["brief"].name == f"r0001-1r.{Bs[:12]}.brief.json" and "a new arrangement" in dv["why"]
    sd = h / "scratch/archive_refill/designed" / A / ("e" * 64)                          # a staged interior on the earlier arrangement
    sd.mkdir(parents=True)
    for f in RF.STAGE_FILES:
        (sd / f).write_text("{}", encoding="utf-8")
    dv = b.design_variant(p)
    assert dv["shape_id"] == A and dv["brief"].name == "r0001-1r.brief.json" and "keeps the arrangement of its staged interiors" in dv["why"]
    before = sorted(str(x) for x in h.rglob("*"))
    assert b.run() == 0
    out = capsys.readouterr().out
    assert sorted(str(x) for x in h.rglob("*")) == before                               # the dry run writes nothing
    assert "r0001-1r 50 apartments (20 on the remaining floors), have 1, need 1" in out and "r0002-2r" not in out
    assert "arrangements on the remaining floors of" in out
    s = b.status()
    assert s["pairs_in_cut"] == 1


def test_a_list_naming_missing_counts_is_refused_and_without_counts_the_rule_of_before_holds(tmp_path):
    h = _home(tmp_path)
    (h / "scratch/archive_refill/kept_floors.json").unlink()
    with pytest.raises(SystemExit, match="names the counts on the remaining floors"):
        BT.Batch(h, _args())
    h2 = _home(tmp_path / "x", kept=False)
    b = BT.Batch(h2, _args())
    assert b.kept is None and b.design_variant(b.pairs[0])["shape_id"] == A
