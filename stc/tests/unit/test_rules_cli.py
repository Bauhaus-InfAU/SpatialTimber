"""`stc rules show` and `stc rules diff` (T003 item 2, H018): the resolved rule set and the difference of two."""
from __future__ import annotations

import json

import pytest

from stc import cli
from stc.evals import rules_cli as RC
from stc.evals import rulesets as RS

import neutral_rulesets as T


def test_show_prints_id_hash_overlays_and_each_rule_with_version_and_parameters(capsys):
    assert cli.main(["rules", "show", "base-2026-10-13"]) == 0
    out = capsys.readouterr().out
    rs = RS.resolve("base-2026-10-13")
    assert out.splitlines()[0] == "rule set base-2026-10-13"
    assert f"hash {RS.ruleset_hash(rs)}" in out
    assert "overlays none" in out
    for r in rs["rules"]:
        assert f"  {r['rule']} v{r['version']} [" in out
    assert "      param: 2.5" in out                      # R6, a parameter
    assert "gate: D1a" in out


def test_show_names_a_unique_prefix_and_refuses_an_ambiguous_one(capsys):
    assert cli.main(["rules", "show", "e12-round1"]) == 0
    assert capsys.readouterr().out.startswith("rule set e12-round1-no-kitchen-zone")
    assert cli.main(["rules", "show", "e12-kitchen-zone+entry"]) == 0
    assert capsys.readouterr().out.startswith("rule set e12-kitchen-zone+entry-a")
    assert cli.main(["rules", "show", "e12-"]) == 1
    assert "ambiguous" in capsys.readouterr().err
    assert cli.main(["rules", "show", "no-such-rule-set"]) == 1
    assert "no rule set" in capsys.readouterr().err
    assert cli.main(["rules", "show", "release-B30-3S-v1.0"]) == 1     # R5: the release rule sets are no package data
    assert "no rule set" in capsys.readouterr().err


def test_show_resolves_overlays(capsys):
    assert cli.main(["rules", "show", "e12-kitchen-zone+R11", "--overlay", "gate-D1a"]) == 0
    out = capsys.readouterr().out
    ov = RS.raw_overlay("gate-D1a")
    assert f"overlay gate-D1a (sha256 {RS.overlay_sha256(ov)})" in out
    assert "rule set e12-kitchen-zone+R11+" + RS.overlay_sha256(ov) in out
    assert "gate: D1a" in out


def test_show_json_is_the_resolved_document(capsys):
    assert cli.main(["rules", "show", "base-2026-10-13", "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == RS.resolve("base-2026-10-13")


def test_diff_design_time_against_base(capsys):
    assert cli.main(["rules", "diff", "e12-kitchen-zone+R11", "base-2026-10-13"]) == 0
    out = capsys.readouterr().out
    a, b = RS.resolve("e12-kitchen-zone+R11"), RS.resolve("base-2026-10-13")
    ids_a, ids_b = {r["rule"] for r in a["rules"]}, {r["rule"] for r in b["rules"]}
    for rid in ids_b - ids_a:
        assert any(l.startswith(f"+ {rid} v") for l in out.splitlines()), rid
    for rid in ids_a - ids_b:
        assert any(l.startswith(f"- {rid} v") for l in out.splitlines()), rid
    va = {r["rule"]: r["version"] for r in a["rules"]}
    vb = {r["rule"]: r["version"] for r in b["rules"]}
    for rid in ids_a & ids_b:
        if va[rid] != vb[rid]:
            assert f"~ {rid} v{va[rid]} -> v{vb[rid]}" in out
    assert "~ DOOR v1 -> v2" in out and "+ R12 v1" in out and "+ R13 v1" in out and "+ D1a v1" in out


def test_diff_reports_a_changed_parameter_and_nothing_for_equal_sets(capsys):
    a = T.resolve(T.PLAIN)
    b = T.resolve(T.PLAIN)
    assert RC.diff(a, b)["changed"] == [] and "no differences" in RC.diff_text(a, b)
    for r in b["rules"]:
        if r["rule"] == "R6":
            r["param"] = 3.0
    d = RC.diff(a, b)
    assert d["added"] == d["removed"] == [] and len(d["changed"]) == 1
    ch = d["changed"][0]
    assert ch["rule"] == "R6" and ch["version"] == (1, 1) and ch["parameters"] == [("param", 2.5, 3.0, "changed")]
    assert "      param: 2.5 -> 3.0" in RC.diff_text(a, b)


def test_diff_with_an_overlay_shows_the_changed_leaf(capsys):
    assert cli.main(["rules", "diff", "e12-kitchen-zone+R11", "e12-kitchen-zone+R11", "--overlay-b", "gate-D1a"]) == 0
    out = capsys.readouterr().out
    assert "gate: added D1a" in out and "+ D1a v1" in out


@pytest.mark.parametrize("argv", [["rules", "show"], ["rules", "diff", "base-2026-10-13"]])
def test_missing_arguments_exit_2(argv):
    with pytest.raises(SystemExit) as e:
        cli.main(argv)
    assert e.value.code == 2
