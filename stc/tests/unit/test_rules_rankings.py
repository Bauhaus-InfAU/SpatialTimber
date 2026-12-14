"""Rankings against the old code (H004): the exception rankings t029, v2 and v3, the legacy label map, the interior choice
key and distinctness, each compared with the old research code's answers on the same hand-made inputs.

Gate exceptions: 16 hand-made 2r drawings of one 12 x 10 shape (`_rules_e12.CANDS`) were checked by the vendored E12
checker with the R11 wrapper and evaluated by `v4_best_drawing.evaluate` (the Furnisher replaced by a hand-made
result), then ranked by `v4_best_drawing_t04.key_of` / `eligible`. Since rebuild R5 those answers are recorded in
`tests/fixtures/golden_paper/rankings.json` (`stc/tools/fixtures/record_paper_goldens.py` at commit af53bf8, removed in slice 4, made while the old clone was
there). The same drawings, as measure dicts, are evaluated by the rule sets and ranked by `stc.evals.rankings`. Labels,
counts, deficits, R11 facts, eligibility and the order must be equal.

Dropped in R5: `test_old_code_reports_the_intended_failures` (it checked the old code against the labels its author
expected, old code against itself; the recorder asserts nothing of the kind and the golden holds the old answers) and
`test_ranking_v2_order_equals_old_code` (ranking v2 was never the ranking of an archive rule set; v3 and t029 stay
compared). `test_rankings_differ_where_the_versions_differ` now checks the recorded old orders.
"""
from __future__ import annotations

import copy

import pytest

import _rules_e12 as H
import neutral_rulesets as T
from _rules_e12 import CANDS, LAYOUTS, SHAPE  # noqa: F401  (test_doors_designed and test_rules_speed import them from here)
from _rules_fixtures import apartment_2r, with_apartment
from stc.evals import rankings as K
from stc.evals import rules as R
from stc.evals import rulesets as RS

G = H.golden("rankings")


@pytest.fixture(scope="module")
def evaluated():
    old, new = [], []
    for name, lk, furn, t in CANDS:
        old.append({"name": name, "eval": H.old_eval(name), "time": t})
        new.append({"name": name, "m": H.cand_measures(name)})
    return old, new


def _old_order(version):
    """The old order of `version` (v4_best_drawing_t04.key_of / eligible), as recorded: (eligible, ineligible)."""
    o = G["orders"][version]
    return list(o["eligible"]), list(o["ineligible"])


def test_the_golden_holds_the_inputs_of_this_file():
    assert [(n, lk, furn, t) for n, lk, furn, t in CANDS] == \
           [(n, c["layout"], c["furnisher"], c["time"]) for n, c in G["cands"].items()]


def _new(new, ruleset_id):
    rs = T.resolve(ruleset_id)
    crs = R.compile_ruleset(rs)
    rk = K.compile_ranking(rs["ranking"])
    cands = [{"m": c["m"], "result": crs.evaluate(c["m"])} for c in new]
    return rk, cands


@pytest.mark.parametrize("ruleset_id", [T.PLAIN, T.R12])
def test_label_map_counts_as_the_old_code(evaluated, ruleset_id):
    old, new = evaluated
    rk, cands = _new(new, ruleset_id)
    for o, c in zip(old, cands):
        if "error" in o["eval"]:
            assert c["result"]["rules"]["parse"]["status"] == "fail"
            continue
        f = rk.facts(c["m"], c["result"])
        assert f["rules_failed"] == o["eval"]["rules_failed"], o["name"]
        assert f["n_rules_failed"] == o["eval"]["n_rules_failed"], o["name"]
        assert f["deficit_total"] == o["eval"]["deficit_total"], (o["name"], f["deficit_total"], o["eval"]["deficit_total"])
        r11_new = c["result"]["rules"]["R11"]["status"] == "pass" and not (o["eval"]["stage_reached"] == "structure")
        assert r11_new == bool(o["eval"]["r11_ok"]), o["name"]


@pytest.mark.parametrize("version,ruleset_id", [("t029", T.PLAIN), ("v3", T.R12)])
def test_ranking_order_equals_old_code(evaluated, version, ruleset_id):
    old, new = evaluated
    exp_order, exp_inel = _old_order(version)
    rk, cands = _new(new, ruleset_id)
    res = rk.rank(cands)
    names = [new[i]["name"] for i in res["order"]]
    assert names == exp_order
    assert sorted(new[i]["name"] for i in res["ineligible"]) == sorted(exp_inel + ["parse_error"])


def test_v3_vetoes(evaluated):
    _, new = evaluated
    rk, cands = _new(new, T.R12)
    inel = {new[i]["name"] for i in rk.rank(cands)["ineligible"]}
    assert inel == {"structure", "r7", "parse_error"}          # structure stage, R7, unparsable


def test_rankings_differ_where_the_versions_differ():
    """The inputs separate the versions: t029, v2 and v3 give three different orders (else the comparison is weak)."""
    orders = {v: _old_order(v)[0] for v in ("t029", "v2", "v3")}
    assert orders["t029"] != orders["v2"] != orders["v3"] != orders["t029"]
    assert orders["t029"][:3] == ["valid", "bath_entrance", "r2_later"]


def test_without_early_stop_the_structure_candidate_counts_differently(evaluated):
    """Complete measurement (no early stop) adds the structure-stage drawing's other failures: the reason the frozen
    rankings carry early_stop e12 (finding of H004)."""
    _, new = evaluated
    rs = T.resolve(T.PLAIN)
    crs = R.compile_ruleset(rs)
    rk_doc = copy.deepcopy(rs["ranking"])
    rk_doc.pop("early_stop")
    rk = K.compile_ranking(rk_doc)
    c = next(x for x in new if x["name"] == "structure")
    f = rk.facts(c["m"], crs.evaluate(c["m"]))
    assert f["rules_failed"] == ["R11", "R3", "R4 shape"] and f["deficit_total"] != 2.0


# ------------------------------------------------------------------------------------------------ choice key --------

def test_choice_key_equals_t029build():
    rs = T.resolve(T.R12)
    crs = R.compile_ruleset(rs)
    rk = K.compile_ranking(RS.resolve_ranking("interior-choice-v5"))
    olds, cands = H.choice_candidates(), []
    for c in olds:
        m = with_apartment(apartment_2r(), furnisher={"score": c["score"], "complete": True, "error": None},
                           strict_r4=c["strict_r4"], rooms_over_4_corners=c.get("n_rooms_gt4_corners"))
        m["placement"] = {"context": c["context"], "source": c["source"], "design_label": c["design"], "sym": c["sym"]}
        cands.append({"m": m, "result": crs.evaluate(m)})
    exp = G["choice_key_order"]                              # sorted by t029build.choice_key, recorded
    res = rk.rank(cands)
    assert res["ineligible"] == []
    assert [olds[i] for i in res["order"]] == [olds[i] for i in exp]


def test_choice_key_eligibility_is_gate_d1a():
    rs = T.resolve(T.R12)
    crs = R.compile_ruleset(rs)
    rk = K.compile_ranking(RS.resolve_ranking("interior-choice-v5"))
    ok = apartment_2r()
    low = with_apartment(apartment_2r(), furnisher={"score": 89.99, "complete": True, "error": None})
    res = rk.rank([{"m": low, "result": crs.evaluate(low)}, {"m": ok, "result": crs.evaluate(ok)}])
    assert res["order"] == [1] and res["ineligible"] == [0]


# ------------------------------------------------------------------------------------------------ distinctness ------

def test_agreement_equals_interior_alternatives():
    vs = H.variants()
    g = G["agreement"]
    assert H.variants_sha256(vs) == g["variants_sha256"]
    assert K.outline_symmetries(K.type_labels(vs[0]["layout"], 12, 10), 12, 10) == g["syms"] == ["id", "mx", "my", "mxy"]
    pairs = [(a, b) for a in vs[::3] for b in vs[1::5]]
    assert len(pairs) == len(g["pairs"]) > 100
    for (a, b), (da, sa, db, sb, old) in zip(pairs, g["pairs"]):
        assert (a["design"], a["sym"], b["design"], b["sym"]) == (da, sa, db, sb)
        new = K.agreement(K.type_labels(a["layout"], 12, 10), K.type_labels(b["layout"], 12, 10), 12, 10)
        assert new == old, (a["design"], a["sym"], b["design"], b["sym"])


def test_agreement_on_an_outline_without_symmetry():
    a, b = H.L_OUTLINE_LAYOUTS
    g = G["agreement_l_outline"]
    assert g["syms"] == ["id"] == K.outline_symmetries(K.type_labels(a, 12, 10), 12, 10)
    assert K.agreement(K.type_labels(a, 12, 10), K.type_labels(b, 12, 10), 12, 10) == g["agree"]


def test_select_alternatives_equals_rank_alternatives():
    trials = H.alternative_trials(H.variants())
    assert len(trials) == len(G["select_alternatives"]) == 12
    for trial, (passing, old) in enumerate(zip(trials, G["select_alternatives"])):
        assert [[c["design"], c["sym"]] for c in passing] == old["passing"]
        assert old["problems"] == []
        ranked = [dict(c, labels=K.type_labels(c["layout"], 12, 10)) for c in passing]
        new = K.select_alternatives(ranked, 12, 10)
        assert [[c["design"], c["sym"], c["agreement_with_better"]] for c in new] == old["selected"], trial


def test_distinct_threshold_boundary():
    W, H = 10, 2
    a = "L" * 20
    b = "L" * 17 + "T" * 3                                    # agreement 0.85: not distinct (>= 0.85 - 1e-12)
    c = "L" * 16 + "T" * 4                                    # 0.80: distinct
    assert K.distinct(a, b, W, H, syms=["id"]) == (False, 0.85)
    assert K.distinct(a, c, W, H, syms=["id"]) == (True, 0.8)
    assert K.distinct(a, c, W, H, syms=["id"], same_design=True)[0] is False
