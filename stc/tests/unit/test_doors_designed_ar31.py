"""H020 (AR31) without the Furnisher: the library's entrance requirement (`stc.archive.doors_designed.entrance_required`)
against the designer's (`stc.designer.check.entrance_required`) on hand-made rule-set results, the rule sets with and
without R12, and the drawing test `lacks_entrance_entry`."""
from __future__ import annotations

from stc import config  # rebuild R1

import copy

import pytest

from stc.archive import doors_designed as DD
from stc.designer import check as CK
from stc.evals import rulesets as RS
import neutral_rulesets as T

APT0 = {"apartment": {"entrance_entries": 0, "entrance_source": "app"}}
APT2 = {"apartment": {"entrance_entries": 2, "entrance_source": "designed"}}


def passing(rs_doc: dict) -> dict:
    """A passing result of a rule set: every rule passes, R12 not applicable (no entrance entry)."""
    rules = {}
    for r in rs_doc["rules"]:
        rules[r["rule"]] = {"status": "pass"}
    if "R12" in rules:
        rules["R12"] = {"status": "not_applicable"}
    return {"rules": rules, "failed": [], "not_computable": [], "valid": "pass", "gate": "pass", "passed": True}


def failing_r13(rs_doc: dict) -> dict:
    res = passing(rs_doc)
    res["rules"]["R13"] = {"status": "fail", "items": [{"kind": "n_doors", "deficit": 1.0}], "deficit": 1.0}
    res["rules"]["D1a"] = {"status": "fail", "items": [{"failed": ["ruleset:valid"], "deficit": 1.0, "version": 1, "kind": "valid_failed"}], "deficit": 1.0}
    res.update(failed=["R13", "D1a"], valid="fail", gate="fail", passed=False)
    return res


def _strip(res: dict) -> dict:
    """The verdict without the item texts that name the checker or the library."""
    out = copy.deepcopy(res)
    for it in (out["rules"].get("R12") or {}).get("items") or []:
        it.pop("source", None)
        it.pop("message", None)
    return out


@pytest.mark.parametrize("make,failed", [(passing, ["R12", "D1a"]), (failing_r13, ["R12", "R13", "D1a"])])
def test_library_and_designer_fail_r12_alike(make, failed):
    rs = RS.resolve("base-2026-10-13")
    lib = DD.entrance_required(rs, make(rs), APT0)
    des = CK.entrance_required(rs, make(rs), APT0)
    assert _strip(lib) == _strip(des)
    assert lib["failed"] == failed                         # in the rule set's order
    assert (lib["valid"], lib["gate"], lib["passed"]) == ("fail", "fail", False)
    item = lib["rules"]["R12"]["items"][-1]
    assert item["kind"] == DD.NO_ENTRANCE_KIND == CK.NO_ENTRANCE_KIND and item["deficit"] == 1.0
    assert "AR31" in item["source"] and lib["rules"]["R12"]["deficit"] == 1.0


def test_passing_result_fails_with_r12_and_the_gate():
    rs = RS.resolve("base-2026-10-13")
    res = DD.entrance_required(rs, passing(rs), APT0)
    assert res["failed"] == ["R12", "D1a"] and res["rules"]["R12"]["status"] == "fail"


def test_entrance_entries_leave_the_result_as_it_is():
    rs = RS.resolve("base-2026-10-13")
    res = passing(rs)
    assert DD.entrance_required(rs, copy.deepcopy(res), APT2) == res


@pytest.mark.parametrize("rid,has", [("base-2026-10-13", True), (T.R12, True),
                                     ("e12-kitchen-zone+R11+R12", True), (T.PLAIN, False)])
def test_only_rule_sets_with_r12(rid, has):
    rs = T.resolve(rid) if rid in T.IDS else RS.resolve(rid)
    assert DD.has_r12(rs) is has
    res = passing(rs)
    out = DD.entrance_required(rs, copy.deepcopy(res), APT0)
    if has:
        assert not out["passed"] and "R12" in out["failed"]
        assert ("D1a" in out["failed"]) is ("D1a" in res["rules"])
    else:
        assert out == res                                   # a rule set without R12 is not affected (AR31)


@pytest.mark.parametrize("doors,lacks", [
    ([{"room": "b", "from": "a", "at": [4, 6.5]}], True),
    ([{"room": "a", "from": "entrance", "at": [4, 0.5]}, {"room": "a", "from": "entrance", "at": [4, 1.5]}], False),
    ([{"room": "a", "from": "?entrance", "at": [4, 0.5]}], False),                  # the stored form of the entrance
    ([{"room": "a", "from": "?entrance", "at": [4, 0.5], "origin": "app"}], True),   # an app door is no designer entrance
    ([], True),
])
def test_lacks_entrance_entry(doors, lacks):
    assert DD.lacks_entrance_entry({"layout": {"grid": ["aa"], "legend": {"a": "Studio"}, "doors": doors}}) is lacks


def test_plugin_text_names_v4_and_the_entrance():
    import json
    from stc import config
    plug = config.library_root() / "plugin"
    pj = json.loads((plug / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    mk = json.loads((plug / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8"))
    assert pj["version"] == mk["plugins"][0]["version"] and tuple(map(int, pj["version"].split("."))) >= (0, 1, 1)
    t = (plug / "skills" / "generate-interiors" / "SKILL.md").read_text(encoding="utf-8")
    assert "exception-v4" in t and "ranking v3" not in t
    assert "entrance is required" in t.lower() and "AR31" in t and "no_entrance_entry" in t
    # rebuild R5: the check of the old repository's docs/plugin.md is dropped (documentation of the old clone, not part
    # of the hub; the plugin's own text above stays checked)
