"""The two neutral test rule sets of `fixtures/rulesets/` (rebuild R5): the rules, gate D1a and ranking of the two removed
release rule sets under neutral ids, for the tests of the evaluator, the rankings, the door checks and the archive tools.

- `T-gate-r12` (`R12`): parse, S1, S2, R1 to R11, R12, F60, gate D1a; ranking `exception-v3`.
- `T-gate-plain` (`PLAIN`): the same without R12; ranking `exception-t029`.

They are no package data, so `stc.evals.rulesets.resolve(<id>)` does not know them: `resolve(<id>)` here resolves the file,
and `register()` (called by `tests/conftest.py`) keeps both for the test process (`stc.evals.rulesets.register`), so every
reader that names a rule set by id through the archive (`Archive.ruleset`: status, query, export, evals) finds them.
"""
from __future__ import annotations

import json
from pathlib import Path

from stc.evals import rulesets as RS

DIR = Path(__file__).resolve().parent / "fixtures" / "rulesets"
R12 = "T-gate-r12"
PLAIN = "T-gate-plain"
IDS = (R12, PLAIN)


def raw(rid: str) -> dict:
    """The authored file of a test rule set."""
    return json.loads((DIR / f"ruleset_{rid}.json").read_bytes().decode("utf-8"))


def resolve(rid: str, overlays: list[dict] | tuple = ()) -> dict:
    """The resolved test rule set (as `stc.evals.rulesets.resolve` resolves an authored id)."""
    return RS.resolve(raw(rid), overlays)


def register() -> None:
    """Keep both test rule sets for this process, so they resolve by id through `Archive.ruleset`."""
    for rid in IDS:
        RS.register(resolve(rid))
