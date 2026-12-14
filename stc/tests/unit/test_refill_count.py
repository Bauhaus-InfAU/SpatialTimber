"""H242: the count of a pair is the largest set of its accepted interiors that differ from each other
(`stc.archive.refill.count_distinct`), and the batch compares a new interior with every accepted interior of the pair, the
archive's included (`differs_key`, `tools/refill/batch.py`). The plans are interiors of the list v2 (archive, cured,
designed; `h242_pair_interiors.json`, written by scratch/H242/fixture.py from scratch/H241/interiors.json), so the test
needs nothing outside the repo. No judging, no furniture program."""
from __future__ import annotations

from stc import config  # rebuild R1

import argparse
import itertools
import json
import sys
from pathlib import Path

from stc.archive import refill as RF

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(config.library_root() / "tools" / "refill"))
sys.path.insert(0, str(config.library_root() / "tools" / "rounds"))
import batch as BT  # noqa: E402

DATA = json.loads((Path(__file__).with_name("h242_pair_interiors.json")).read_text(encoding="utf-8"))["pairs"]


def members(slug):
    return [(m["id"], m["plan"]) for m in DATA[slug]["members"]]


def test_the_four_designed_repeats_of_h241_count_once_and_the_archive_interior_is_kept():
    for s in ("r0183-2r", "r0147-2r", "r0391-2r", "r0300-1r"):
        d = DATA[s]
        c = RF.count_distinct(d["outline_key"], members(s))
        arch = [m["id"] for m in d["members"] if m["source"].startswith("archive")]
        des = [m["id"] for m in d["members"] if m["source"] == "designed"]
        assert d["by_drawing"] == 2 and c["count"] == 1 == d["h241_count"], s
        assert c["kept"] == arch and list(c["repeats"]) == des and c["repeats"][des[0]]["of"] == arch[0], s
        assert c["repeats"][des[0]]["agreement"] >= RF.DISTINCT_BELOW


def test_archive_drawings_that_differ_only_by_doors_or_a_few_squares_count_once():
    for s, d in DATA.items():
        if d["group"] != "doors":
            continue
        c = RF.count_distinct(d["outline_key"], members(s))
        assert c["count"] == 1 == d["h241_count"] < d["by_drawing"], s
        assert c["kept"] == [d["members"][0]["id"]], s          # the first in the order of preference (archive before cured)


def test_pairs_whose_interiors_truly_differ_count_as_before():
    n = 0
    for s, d in DATA.items():
        if d["group"] != "different":
            continue
        c = RF.count_distinct(d["outline_key"], members(s))
        assert c["count"] == d["by_drawing"] == d["h241_count"] == len(d["members"]) and not c["repeats"], s
        n += 1
    assert n == 5


def test_the_count_is_the_largest_set_not_the_greedy_one():
    # r0046-4r: H241 kept 7 walking in order; the largest set of mutually different interiors has 8 (checked by brute force)
    s = "r0046-4r"
    d = DATA[s]
    ms = members(s)
    c = RF.count_distinct(d["outline_key"], ms)
    assert d["h241_count"] == 7 and c["count"] == 8 and c["kept"] == d["expected_kept"]
    ag = {(a, b): x for a, b, x in c["agreements"]}
    ag.update({(b, a): x for (a, b), x in list(ag.items())})
    ok = lambda S: all(ag[(a, b)] < RF.DISTINCT_BELOW - 1e-12 for a, b in itertools.combinations(S, 2))   # noqa: E731
    assert ok(c["kept"])
    ids = [h for h, _p in ms]
    best = max(len(S) for r in range(len(ids) + 1) for S in itertools.combinations(ids, r) if ok(S))
    assert best == 8
    first = next(S for S in itertools.combinations(ids, 8) if ok(S))       # combinations come in the order that prefers earlier ones
    assert list(first) == c["kept"]


def test_the_choice_is_deterministic_and_prefers_the_earlier_member():
    d = DATA["r0300-1r"]
    ms = members("r0300-1r")
    c = RF.count_distinct(d["outline_key"], list(reversed(ms)))
    assert c["kept"] == [ms[1][0]] and c["repeats"][ms[0][0]]["of"] == ms[1][0]
    assert RF.count_distinct(d["outline_key"], ms) == RF.count_distinct(d["outline_key"], ms)


def test_the_same_drawing_twice_counts_once_and_one_without_a_plan_counts_as_different():
    d = DATA["r0002-2r"]
    ms = members("r0002-2r")
    assert RF.count_distinct(d["outline_key"], ms + [ms[0]])["count"] == 2
    c = RF.count_distinct(d["outline_key"], ms + [("no-plan", None)])
    assert c["count"] == 3 and c["not_comparable"] == ["no-plan"]


def test_a_new_interior_is_compared_with_the_archive_interior_by_its_plan():
    d = DATA["r0300-1r"]
    (ha, pa), (hd, pd) = members("r0300-1r")
    r = RF.differs_key(d["outline_key"], pd, hd, [(ha, pa)])
    assert r["distinct"] is False and r["max_agreement"] >= RF.DISTINCT_BELOW and r["not_comparable"] == []
    r0 = RF.differs_key(d["outline_key"], pd, hd, [(ha, None)])      # the fault of H241: without the plan, a hash only
    assert r0["distinct"] is True and r0["not_comparable"] == [ha]
    assert RF.differs_key(d["outline_key"], pd, hd, [(hd, None)])["distinct"] is False      # the same drawing, plan or not
    # the key frame gives the agreement of the brief's frame (H241's measure) for plans in one frame
    W, H, cells = RF.key_frame(d["outline_key"])
    assert r["max_agreement"] == round(RF.agreement_in(W, H, cells, pd, pa), 6)


def _attempt(pd, name, outcome, h=None):
    x = pd / name
    x.mkdir(parents=True)
    (x / "refill.json").write_text(json.dumps({"outcome": outcome, "variant": "V1", "hash": h}), encoding="utf-8")


def test_a_staged_repeat_is_a_not_distinct_attempt_for_the_resume(tmp_path):
    pd = tmp_path / "p"
    _attempt(pd, "i1a1", "staged", "rep")
    assert RF.next_run(pd, 1) == {"do": "covered"}                                         # before H242
    assert RF.next_run(pd, 1, uncounted={"rep"}) == {"do": "run", "k": 1, "a": 2, "run": "i1a2"}
    assert RF.next_run(pd, 1, retries=0, uncounted={"rep"})["do"] == "open"
    _attempt(pd, "i1a2", "staged", "new")
    assert RF.next_run(pd, 1, uncounted={"rep"}) == {"do": "covered"}


def test_the_work_list_takes_the_count_it_is_given():
    p = {"pair": "k|1r", "rank": 1, "type": "1r", "occurrences": 9, "complying_now": 2, "complying_ids": ["a", "b"], "in_80": True}
    assert RF.work_list([p], {}, 2) == []
    assert [(w["have"], w["need"]) for w in RF.work_list([p], {}, 2, count=lambda r: 1)] == [(1, 1)]
    assert RF.count_by_drawing(dict(p, complying_now=1, complying_now_by_drawing=2), {"k|1r": ["c"]}) == 3


# ---- the batch reads the archive's plans and counts the pair (a home of its own, dry run)

def _home(tmp_path):
    d =DATA["r0300-1r"]
    (ha, pa), (hd, pd) = members("r0300-1r")
    key = d["outline_key"]
    h = tmp_path / "home"
    (h / "scratch" / "H174").mkdir(parents=True)
    (h / "scratch" / "H174" / "shapes.json").write_text(json.dumps({"shapes": [{"shape_id": "a" * 64, "outline_key": key, "type": "1r", "n_apartments": 30}]}),
                                                        encoding="utf-8")
    st = h / "scratch" / "archive_refill"
    sd = st / "designed" / ("a" * 64) / hd
    sd.mkdir(parents=True)
    for f in RF.STAGE_FILES:
        (sd / f).write_text("{}", encoding="utf-8")
    (sd / "plan.json").write_text(json.dumps({"plan": pd}), encoding="utf-8")
    (sd / "provenance.json").write_text(json.dumps({"pair": f"{key}|1r", "run": "scratch/archive_refill/runs/r0001-1r/i1a1"}), encoding="utf-8")
    _attempt(st / "runs" / "r0001-1r", "i1a1", "staged", hd)
    (st / "interiors.json").write_text(json.dumps({"interiors": {ha: {"plan": pa, "cured": False}}}), encoding="utf-8")
    row = {"pair": f"{key}|1r", "rank": 1, "outline_key": key, "type": "1r", "occurrences": 40, "complying_now": 1, "complying_ids": [ha], "in_80": True}
    from stc.floorplan import tools as T
    fs = T.furniture_set_in_use(None)
    for name, head in (("with.json", {"interior_plans": "scratch/archive_refill/interiors.json"}), ("without.json", {})):
        (st / name).write_text(json.dumps(dict(head, furniture_set=fs, pairs=[row])), encoding="utf-8")
    return h, ha, hd


def _args(lst):
    return argparse.Namespace(furniture_set=None, to_design=str(lst), unfit=None, effort="low", effort_retry="medium", effort_hard=None, model="opus",
                              prompt="fast", target=2, retries=2, types=None, pairs=None, only=None, runs=None, workers=2, dry_run=True, skip_impossible=False)


def test_the_batch_counts_the_designed_repeat_once_and_runs_the_interior_again(tmp_path, capsys):
    h, ha, hd = _home(tmp_path)
    b = BT.Batch(h, _args(h / "scratch/archive_refill/with.json"))
    p = b.pairs[0]
    c = b.count(p)
    assert c["count"] == 1 and c["kept"] == [ha] and list(c["repeats"]) == [hd]
    assert [m["source"] for m in c["members"]] == ["archive", "designed"]
    nt, un = b.slots(p, c, b.stage / "runs" / "r0001-1r")
    assert (nt, un) == (1, {hd})
    assert b.existing_of(b.stage / "runs" / "r0001-1r", before=2, uncounted=un) == []
    before = sorted(str(x) for x in h.rglob("*"))
    assert b.run() == 0
    out = capsys.readouterr().out
    assert sorted(str(x) for x in h.rglob("*")) == before
    assert "r0001-1r 40 apartments, have 1, need 1" in out and "'run': 'i1a2'" in out
    st = b.status()
    assert st["pairs_covered"] == 0 and st["interiors_still_needed"] == 1 and st["by_drawing"]["pairs_covered"] == 1 and st["repeats_not_counted"] == 1
    # without the plans (a list of before H242) the archive interior cannot be compared: it counts as different
    b0 = BT.Batch(h, _args(h / "scratch/archive_refill/without.json"))
    c0 = b0.count(b0.pairs[0])
    assert c0["count"] == 2 and c0["not_comparable"] == [ha]
