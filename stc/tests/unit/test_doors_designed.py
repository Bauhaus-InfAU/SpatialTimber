"""H019 (AR28, AR29, AR30) without the Furnisher: the protocol test of `stc.archive.doors_designed`, the ranking
`exception-v4` as data and against v3 on the 16 hand-made drawings of `test_rules_rankings`, and the designer's
entrance requirement on a hand-made result."""
from __future__ import annotations

import copy
import hashlib

import pytest

import _rules_e12 as H
import neutral_rulesets as T
from stc.archive import doors_designed as DD
from stc.designer import check as CK
from stc.designer import prompts as PR
from stc.evals import rankings as K
from stc.evals import rules as R
from stc.evals import rulesets as RS
from _rules_e12 import CANDS

TAG = f"plugin/shared/templates/V1.md@0123456789ab ({PR.TEMPLATE_VERSION})"


def occ(archive="stc_add", schema=1, template=TAG, h="h1"):
    return {"hash": h, "archive": archive, "provenance_schema": schema, "inputs": {"prompt_template": template}}


# ---- AR28: which drawings are made under the 2-cell door protocol ----------------------------------------------------

def test_prompt_version_tag_is_a_protocol_version():
    assert PR.TEMPLATE_VERSION in DD.TWO_CELL_PROMPT_VERSIONS
    for kind in ("V1", "alternatives"):
        tid = PR.template_id(kind)
        assert DD.prompt_version({"inputs": {"prompt_template": tid}}) == PR.TEMPLATE_VERSION, tid


@pytest.mark.parametrize("occs,expected", [
    ([occ()], True),
    ([occ(template=TAG.replace(PR.TEMPLATE_VERSION, "stc-designer-prompt@1"))], True),
    ([occ(), occ(archive="stc_add", template=None)], True),                    # another stc add without the tag
    ([occ(template=TAG.replace(PR.TEMPLATE_VERSION, "stc-designer-prompt@99"))], False),   # unknown prompt version
    ([occ(template="optimizer_tasks_work/designs/task_04/batch_58/prompt.md")], False),
    ([occ(template=None)], False),
    ([occ(schema=None)], False),
    ([occ(archive="A40-3S")], False),                                         # an imported occurrence with the tag text
    ([occ(), occ(archive="A40-3S", template=None)], False),                   # the import holds the drawing: AR20
    ([], False),
])
def test_protocol_drawing(occs, expected):
    assert DD.is_protocol_drawing(occs) is expected


def test_protocol_drawings_groups_by_hash():
    lines = [occ(h="a"), occ(h="b"), occ(h="b", archive="B30-3S", template=None), occ(h="c", template=None)]
    assert DD.protocol_drawings(lines) == {"a"}


def test_designed_only_completion_infers_nothing():
    d = {"hash": "f" * 64, "malformed": False}
    c = DD.complete(d, {"shape_id": "e" * 64}, "mx")
    assert c["needs_completion"] is False and c["doc"] is None and c["inferred_rooms"] == []
    assert c["measured_hash"] == d["hash"] and c["measured_sym"] == "mx" and c["category"] == DD.CATEGORY
    assert c["path"] == DD.COMPLETION_PATH


def test_measure_versions_do_not_pin_the_new_module():
    """The measure versions pin stc.archive.doors (and geom, furn, qual, topology), not the AR28 selection."""
    from stc.evals.measures import furn as FN, geom as GM, qual as QM
    for M in (GM, FN, QM):
        assert "doors_designed.py" not in M.pins()["code"]
        assert "doors.py" in M.pins()["code"]


# ---- AR29: ranking exception-v4 --------------------------------------------------------------------------------------

def test_v4_is_v3_plus_r13_and_door_version_2():
    v3, v4 = RS.raw_ranking("exception-v3"), RS.raw_ranking("exception-v4")
    same = {k for k in v3 if k not in ("ranking", "version", "title", "candidates", "origin", "label_map", "order")}
    assert {k: v4[k] for k in same} == {k: v3[k] for k in same}
    assert v4["ranking"] == "exception-v4" and v4["version"] == 4 and v4["label_map"] == "legacy-2026-10+door2"
    assert v4["order"][1:] == v3["order"][1:]
    assert v4["order"][0][0] == v3["order"][0][0] == "count_failed_rules"
    assert v4["order"][0][1] == v3["order"][0][1] + ["R13"] and v4["order"][0][2:] == v3["order"][0][2:]
    assert v4["origin"][:len(v3["origin"])] == v3["origin"] and "AR29" in v4["origin"][-1]["decision"]
    lm, lm2 = RS.raw_label_map("legacy-2026-10"), RS.raw_label_map("legacy-2026-10+door2")
    k = next(i for i, e in enumerate(lm["labels"]) if e["rule"] == "DOOR")
    assert lm2["labels"] == lm["labels"][:k] + [{"label": "DOOR v2", "rule": "DOOR", "version": 2}] + lm["labels"][k:]


def test_v3_data_is_unchanged():
    """The frozen v3 and its label map are byte for byte the committed H004 data (AR19)."""
    d = RS.data_dir()
    assert hashlib.sha256((d / "ranking_exception-v3.json").read_bytes()).hexdigest() == V3_SHA256
    assert hashlib.sha256((d / "label_map_legacy-2026-10.json").read_bytes()).hexdigest() == LM_SHA256


# sha256 of the files as committed in 2afc27be (T002 part 1c, H004)
V3_SHA256 = "b77731372d8cf30923dfcf82ac96e2dac3c47d0b49f5fe27e0cddd917753a209"
LM_SHA256 = "9da414487ac8cfdbd45a9a554db337543eab3a5348c6ae816ca88aab9c72a31a"


@pytest.fixture(scope="module")
def evaluated_r12():
    """The 16 hand-made drawings under the test rule set T-gate-r12 (the A40-3S release rules: no R13, no DOOR version 2)."""
    rs = T.resolve(T.R12)
    crs = R.compile_ruleset(rs)
    out = []
    for name, lk, furn, t in CANDS:
        m = H.cand_measures(name)                          # E12's measures, recorded (rebuild R5)
        out.append({"name": name, "m": m, "result": crs.evaluate(m)})
    return out


def test_v4_equals_v3_without_r13_and_door_version_2(evaluated_r12):
    v3 = K.compile_ranking(RS.resolve_ranking("exception-v3"))
    v4 = K.compile_ranking(RS.resolve_ranking("exception-v4"))
    for c in evaluated_r12:
        assert v4.eligible(c["result"]) == v3.eligible(c["result"]), c["name"]
        assert v4.key(c["m"], c["result"]) == v3.key(c["m"], c["result"]), c["name"]
    cands = [{"m": c["m"], "result": c["result"]} for c in evaluated_r12]
    assert v4.rank(cands)["order"] == v3.rank(cands)["order"]


def _result(failed: dict) -> dict:
    """A rule-set result with the given failure items {rule: [items]} (every other rule passes)."""
    rules = {rid: {"status": "pass"} for rid in ("parse", "S1", "S2", "R1", "R2", "R3", "R4'", "R6", "DOOR", "R7", "R8", "R10",
                                                  "R11", "R12", "R13", "F60", "D1a")}
    for rid, items in failed.items():
        rules[rid] = {"status": "fail", "items": items, "deficit": sum(i.get("deficit", 1.0) for i in items)}
    return {"rules": rules, "failed": sorted(failed), "valid": "fail", "gate": "fail", "passed": False, "not_computable": []}


def test_v4_counts_r13_and_door_version_2_on_their_own():
    v3 = K.compile_ranking(RS.resolve_ranking("exception-v3"))
    v4 = K.compile_ranking(RS.resolve_ranking("exception-v4"))
    door_both = _result({"DOOR": [{"version": 1, "deficit": 1.0}, {"version": 2, "deficit": 1.0}]})
    r13 = _result({"R13": [{"version": 1, "deficit": 1.0, "room": "c"}]})
    assert v3.facts({}, door_both)["rules_failed"] == ["door"] and v4.facts({}, door_both)["rules_failed"] == ["DOOR v2", "door"]
    assert v3.facts({}, r13)["n_rules_failed"] == 0 and v4.facts({}, r13)["rules_failed"] == ["R13"]


# ---- AR30: the designer's check requires an entrance entry ----------------------------------------------------------

def test_entrance_required_adds_an_r12_failure():
    rs = RS.resolve("base-2026-10-13")
    passed = _result({})
    passed.update(failed=[], valid="pass", gate="pass", passed=True)
    passed["rules"]["R12"] = {"status": "not_applicable"}
    out = CK.entrance_required(rs, copy.deepcopy(passed), {"apartment": {"entrance_entries": 0}})
    assert out["valid"] == "fail" and out["gate"] == "fail" and out["passed"] is False
    assert out["failed"] == ["R12", "D1a"]
    assert out["rules"]["R12"]["items"][0]["kind"] == CK.NO_ENTRANCE_KIND and "no entrance entry" in out["rules"]["R12"]["items"][0]["message"]
    assert out["rules"]["D1a"]["items"][0]["kind"] == "valid_failed"
    # with entrance entries nothing changes
    same = CK.entrance_required(rs, copy.deepcopy(passed), {"apartment": {"entrance_entries": 2}})
    assert same == passed
    # the label maps count it as R12 (v3 and v4)
    for rk in ("exception-v3", "exception-v4"):
        assert K.compile_ranking(RS.resolve_ranking(rk)).facts({}, out)["rules_failed"] == ["R12"]
