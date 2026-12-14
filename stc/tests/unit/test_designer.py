"""T007 (H016): the plugin files and the parts of `stc.designer` that need no Furnisher and no archive query.

No test here calls Codex: the Codex designer is only asked for its command, and its run is checked to refuse without a go.
"""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import re

import pytest

from stc import cli, config
from stc.designer import board, check as CK, driver as DR, prompts as PR, runfolder as RF

ROOT = config.resolve_home().path
PLUGIN = config.library_root() / "plugin"
SKILLS = ("generate-interiors", "compose-building", "evaluate", "archive")


# ---- plugin layout --------------------------------------------------------------------------------------------------

def test_plugin_manifest_and_marketplace():
    pj = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    mk = json.loads((PLUGIN / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    assert pj["name"] == "spatialtimber-composer"
    assert mk["name"] == "spatialtimber-local"
    assert [p["name"] for p in mk["plugins"]] == [pj["name"]]
    assert mk["plugins"][0]["source"] == "./"
    for f in ("check.py", "rules.md", "archive_query.md", "templates/V1.md", "templates/alternatives.md"):
        assert (PLUGIN / "shared" / f).is_file(), f


@pytest.mark.parametrize("skill", SKILLS)
def test_skill_frontmatter_and_stc_only(skill):
    t = (PLUGIN / "skills" / skill / "SKILL.md").read_text(encoding="utf-8")
    m = re.match(r"^---\nname: ([a-z-]+)\ndescription: (.+?)\n---\n", t, re.S)
    assert m and m.group(1) == skill and len(m.group(2)) > 80
    assert "`stc " in t
    assert "\r" not in t and "—" not in t           # LF only, no em dash
    # never assumes the current folder is the clone: no relative path into the clone's code or archive
    assert not re.search(r"(?<![\w<])(src/stc|sources/caadria|python -m stc)", t)


def test_generate_interiors_skill_states_the_stop():
    t = (PLUGIN / "skills" / "generate-interiors" / "SKILL.md").read_text(encoding="utf-8")
    assert "the user's explicit go" in t and "--go" in t and "dry run" in t.lower()


def test_rules_md_is_generated():
    assert (PLUGIN / "shared" / "rules.md").read_text(encoding="utf-8") == PR.rules_markdown("base-2026-10-13")


def test_shared_check_is_a_shim():
    t = (PLUGIN / "shared" / "check.py").read_text(encoding="utf-8")
    assert "from stc.designer.check import main" in t
    assert len([ln for ln in t.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]) < 30


# ---- prompts --------------------------------------------------------------------------------------------------------

def _run(kind):
    return {"run": "batch_01", "kind": kind, "ruleset": {"id": "base-2026-10-13"}, "gate_score": 90.0, "cap": 5, "check_timeout_s": 30.0,
            "agreement_threshold": 0.85,
            "shapes": {"C071": {"n_apartments": 19, "variants": ["V1"] if kind == "V1" else ["V2", "V3"],
                                "references": [] if kind == "V1" else [{"name": "ref_i0", "score": 100.0}]}}}


SHAPE = {"type": "1r", "cells": [[x, y] for x in range(10) for y in range(10) if not (y < 2 and x > 3)]}


@pytest.mark.parametrize("kind", ["V1", "alternatives"])
def test_prompt_states_every_change(kind):
    t = PR.prompt_text(_run(kind), {"C071": SHAPE})
    assert "{{" not in t
    for phrase in ("exactly 2 consecutive cell sides", "door wall", "(R12)", "DOOR version 2", "(R13)", "gate D1 (a)",
                   "at least 90", "at most 5 checked drawings", "30 seconds", "CHECK LIMIT REACHED", "`python check.py brief <shape>`",
                   "No door is added for you", "rule set `base-2026-10-13`"):
        assert phrase in t, phrase
    assert "- C071: 1r, 6.25 x 6.25 m, 34.375 m2, 19 occurrences" in t
    if kind == "alternatives":
        assert "below 0.85" in t and "**Draw: V2 and V3**" in t and "`ref_i0` (score 100)" in t
    # the old default door rule is gone
    assert "gets one at the middle of its longest shared wall" not in t


@pytest.mark.parametrize("name", ["V1.md", "alternatives.md"])
def test_templates_model_agnostic(name):
    t = (PLUGIN / "shared" / "templates" / name).read_text(encoding="utf-8")
    assert not re.search(r"codex|astra|gpt|claude|fable", t, re.I)
    assert "\r" not in t and "—" not in t


def test_fill_refuses_leftovers():
    with pytest.raises(ValueError, match="placeholders not filled"):
        PR.fill("V1", {"RUN": "x"})


# ---- board -----------------------------------------------------------------------------------------------------------

def test_wall_runs_and_board_door_wall():
    runs = board.wall_runs([(3, 0, "E"), (3, 1, "E"), (4, 2, "S"), (5, 2, "S"), (6, 2, "S")])
    assert [(r["o"], r["line"], r["a"], r["b"]) for r in runs] == [("v", 4, 0, 2), ("h", 2, 4, 7)]
    shape = {"W": 3, "H": 2, "cells": [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]],
             "sides": [{"cell": [i, 0], "side": "S", "flag": "corridor"} for i in range(3)]
                      + [{"cell": [i, 1], "side": "N", "flag": "facade"} for i in range(3)]}
    lines = board.board_lines(shape, {(0, 0, "S"), (1, 0, "S")})
    assert lines[1].strip() == "FFF" and lines[-1].strip() == "ddr"


# ---- budget ----------------------------------------------------------------------------------------------------------

def _entry(variant, k):
    return {"variant": variant, "grid": [str(k)], "legend": {}, "doors": []}


def test_budget_counts_distinct_drawings(tmp_path):
    run = {"shapes": {"C1": {"cap": {"per_variant": 5, "total": 10}, "variants": ["V2", "V3"]}}}
    p = CK.checks_path(tmp_path, "C1")
    p.parent.mkdir(parents=True)
    with open(p, "w", encoding="utf-8") as fh:
        for k in range(5):
            fh.write(json.dumps(_entry("V2", k)) + "\n")
        fh.write(json.dumps(_entry("V2", 0)) + "\n")      # a free re-check
    key = lambda k: CK.drawing_key([str(k)], {}, [])
    s0 = CK.budget_state(run, tmp_path, "C1", "V2", key(0))
    assert (s0["new"], s0["refused"], s0["number"]) == (False, False, 1)
    assert CK.budget_state(run, tmp_path, "C1", "V2", key(9))["refused"] is True
    s = CK.budget_state(run, tmp_path, "C1", "V3", key(9))
    assert s["refused"] is False and s["number"] == 6
    assert [k for k, _ in CK.checked_drawings(tmp_path, "C1", "V2")] == [key(k) for k in range(5)]


def test_gate_score_from_rule_data():
    from stc.evals import rulesets as RS
    assert RF.gate_score(RS.resolve("base-2026-10-13")) == 90.0


# ---- designers -------------------------------------------------------------------------------------------------------

def test_codex_designer_never_runs_without_go(tmp_path):
    (tmp_path / "prompt.md").write_text("x", encoding="utf-8")
    d = DR.CodexDesigner(go=False, dry_run=False)
    assert d.dry_run is True
    r = d.run(tmp_path, 1)
    assert r["dry_run"] is True and r["exit"] is None
    cmd = d.command(tmp_path)
    assert cmd.startswith("codex exec -m gpt-6-astra --approve-for-me --skip-git-repo-check -C ") and cmd.endswith("< /dev/null")
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["designer"]
    assert lock["model"] in cmd and "-o " in cmd and "prompt.md" in cmd


def test_stop_and_tokens_patterns():
    assert DR.STOP_RE.search("ERROR: You exceeded your current quota, please purchase more credits")
    assert not DR.STOP_RE.search("all checks done")
    assert DR.TOKENS_RE.findall("tokens used\n 41,612\n") == ["41,612"]


# ---- CLI -------------------------------------------------------------------------------------------------------------

def test_codex_never_called_by_the_package():
    """No module of stc.designer starts a process named codex except CodexDesigner.run, which needs go=True."""
    import inspect
    src = inspect.getsource(DR)
    assert src.count("subprocess.Popen(") == 1 and "self.dry_run" in src
    hits = [p.name for p in (config.library_root() / "src" / "stc" / "designer").glob("*.py") if re.search(r"[\"']codex[\"']", p.read_text(encoding="utf-8"))]
    assert set(hits) <= {"driver.py", "cli.py"}, hits


def test_validate_layout_refuses_before_checking():
    run = {"shapes": {"C1": {"variants": ["V1"]}}}
    ok = {"shape_id": "C1", "variant": "V1", "grid": ["a"], "legend": {"a": "Studio"},
          "doors": [{"room": "a", "from": "entrance", "at": [0.5, 0]}]}
    assert CK.validate_layout(run, ok) == []
    assert "not a shape of this run" in CK.validate_layout(run, dict(ok, shape_id="C2"))[0]
    assert "not asked" in CK.validate_layout(run, dict(ok, variant="V2"))[0]
    assert "doors[0]" in CK.validate_layout(run, dict(ok, doors=[{"room": "a", "from": "b", "at": ["x", 1]}]))[0]
