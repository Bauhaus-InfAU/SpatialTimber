"""The words the page may send, from the server's own lists, as one file the page's tests read:
`apps/studio/web/tests/fixtures/accepted_words.json`, read by `apps/studio/web/tests/sentWords.test.ts`.

Since the language switch the page shows every word in English or German, and a word the server checks against a
closed list must reach it as the server knows it, whatever the page shows (found 2026-12-18: a German page sent the
chat's step as "Wände" and every message was refused). The page's test builds its request bodies with German shown
and checks every word in them against this file. This test keeps the file current: it fails when a list here changed
and the file did not. Write it again with `STC_WRITE_FIXTURES=1` set, then run the page's tests.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

from stc_studio import changecmd as CC
from stc_studio import chat as CH
from stc_studio import fill as FL
from stc_studio import jobs as J
from stc_studio import pipeline as PL
from stc_studio import variants as VA
from stc_studio import window_auto as WA
from stc_studio import windows as WI

OUT = Path(__file__).resolve().parents[2].parent / "web" / "tests" / "fixtures" / "accepted_words.json"


def accepted() -> dict:
    """Per route, per field of its body, the values the server takes (its own constants, nothing copied by hand)."""
    return {
        "chat_send": {"context.step": list(CH.STEP_NAMES), "lang": ["en", "de"]},
        "change_card": {"act": list(CC.ACTS)},
        "pipeline_write": {
            "settings.floor.mix.id": [m["id"] for m in PL.DEFAULTS["floor"]["mix"]],
            "settings.apartments.mix.id": [m["id"] for m in PL.DEFAULTS["apartments"]["mix"]],
            "settings.apartments.place": list(PL.PLACES),
            "settings.apartments.sources": list(PL.SOURCES),
            "made": list(PL.STEPS),
        },
        "fill_start": {"scope": list(FL.SCOPES), "scope_of_place": dict(PL.SCOPE_OF_PLACE)},
        "job_windows": {"windows": list(J.WINDOWS_OPTIONS)},
        "windows_auto": {"action": list(WA.ACTIONS)},
        "windows_edit": {"ops.op": list(WI.OPS), "ops.side": list(WI.SIDES)},
        "variant_record": {"numbers": list(VA.NUMBER_KEYS), "scores": list(VA.SCORE_KEYS)},
        "criteria_check_decide": {"decision": ["approve", "reject"]},
    }


def test_the_decisions_of_a_criteria_check_are_the_two_named_here(tmp_path):
    """`criteria_checks.decide` holds its two words inline: any other is refused before the project is read."""
    import pytest
    from stc_studio import criteria_checks as KC
    with pytest.raises(KC.CheckError, match="decision must be approve or reject"):
        KC.decide(tmp_path, "L1", "genehmigen")


def test_the_file_of_accepted_words_is_current():
    text = json.dumps(accepted(), indent=2, ensure_ascii=False) + "\n"
    if os.environ.get("STC_WRITE_FIXTURES") == "1":
        OUT.write_text(text, encoding="utf-8", newline="\n")
    assert OUT.is_file(), f"{OUT} is missing: run this test once with STC_WRITE_FIXTURES=1"
    assert json.loads(OUT.read_text(encoding="utf-8")) == accepted(), (
        f"{OUT.name} is not current: a list of the server changed. Run this test once with STC_WRITE_FIXTURES=1 and then "
        "the page's tests (apps/studio/web, npm test)")
