"""Evaluation speed (H004): a rule set compiled once over 3500 measure dicts. archive_design.md section 3 targets about
0.2 s for 3500 placements (Furnisher excluded). The measured time is printed (`-s`) and reported; the assertion is a
guard against a gross regression (it does not certify the target, which depends on the machine and its load)."""
from __future__ import annotations

import copy
import time

import _rules_e12 as H
import neutral_rulesets as T
from _rules_fixtures import apartment_2r
from stc.evals import rules as R
from stc.evals import rulesets as RS
from _rules_e12 import CANDS
pytestmark = __import__("pytest").mark.timing


def _placements(n: int) -> list[dict]:
    base = [H.cand_measures(name) for name, _, _, _ in CANDS] + [apartment_2r()]      # E12's measures, recorded (R5)
    return [copy.deepcopy(base[k % len(base)]) for k in range(n)]


def test_3500_placements():
    ms = _placements(3500)
    c = R.compile_ruleset(T.resolve(T.R12))
    best = 1e9
    for _ in range(3):
        t = time.perf_counter()
        res = c.evaluate_many(ms)
        best = min(best, time.perf_counter() - t)
    assert len(res) == 3500
    print(f"\n{T.R12} over 3500 placements: {best:.3f} s (target about 0.2 s)")
    assert best < 2.0
