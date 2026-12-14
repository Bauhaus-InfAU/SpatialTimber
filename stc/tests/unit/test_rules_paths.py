"""Every measure path a rule set reads is a binding name of `src/stc/evals/measures/paths.json` (H003), and every path the
rankings read is listed there too (`placement.type_labels`, the input of the choice key's distinctness, since part 1d,
H005: stored with the qual family)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.evals import rulesets as RS

PATHS = Path(RS.__file__).resolve().parent / "measures" / "paths.json"
# the open point of the H004 report (placement.type_labels) is closed by part 1d (H005): no ranking path is missing
RANKING_PATHS_OPEN: set = set()


@pytest.fixture(scope="module")
def known():
    if not PATHS.is_file():
        pytest.skip("src/stc/evals/measures/paths.json does not exist (H003)")
    return {p["path"] for p in json.loads(PATHS.read_text(encoding="utf-8"))["paths"]}


@pytest.mark.parametrize("ruleset_id", RS.ruleset_ids())
def test_every_rule_path_is_in_paths_json(known, ruleset_id):
    rs = RS.resolve(ruleset_id)
    used = {}
    for r in rs["rules"]:
        from stc.evals.rules import rule_paths
        for p in rule_paths(r):
            used.setdefault(p, set()).add(f"{r['rule']}@{r['version']}")
    missing = {p: sorted(w) for p, w in used.items() if p not in known}
    assert missing == {}


@pytest.mark.parametrize("ranking_id", RS.ranking_ids())
def test_ranking_paths_are_in_paths_json(known, ranking_id):
    used = RS.ranking_paths(RS.resolve_ranking(ranking_id))
    assert used - known == RANKING_PATHS_OPEN
