"""Part 1d (H005): the measure families furn (F01, F02) and qual (Q01 to Q07) over the whole import.

- one furn and one qual record per placement, versions recomputing from version.json, every furn and qual path of
  paths.json present;
- the Furnisher ran whenever every room is simple (decision AR7) and only then;
- (test 6, Furnisher part, the request E12 builds against the paper archive's rechecks in `sources/`, went in rebuild
  R5 with the loader of the paper's code: it compared with the paper's own caches);
- Q parity: Q01 to Q07 equal `metrics.compute_metrics` for the same apartment with the stored door tree, on the
  apartments of the 6 fixture buildings and on every slot placement (`_q_parity_worker.py`);
- idempotency: the second import calls the Furnisher 0 times and appends nothing;
- the doors_by_checker fix changes no release status: the release rule sets give the same result on the drawn and on
  the completed drawing of the 6 placements.

The import: the session fixture `runs` of conftest.py, which skips since rebuild R5 (slice 4): the paper import has no
importer since R1 and no paper sources since R5 (the variant importing into STC_FQ_HOME went with it).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import pytest

from stc import config
from stc.archive import doors as D
from stc.archive.store import tree_sha256
from stc.evals.measures import furn as FN
from stc.evals.measures import geom as GM
from stc.evals.measures import qual as QM
from stc.evals.measures import versioning as V

HERE = Path(__file__).resolve().parent


def _jsonl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    return [json.loads(l) for l in p.read_bytes().splitlines() if l.strip()]


@pytest.fixture(scope="module")
def fq_runs(request):
    """The import of conftest's `runs` (rebuild R5, slice 4: it skips, the paper import and its sources are gone; the
    import into STC_FQ_HOME went with them)."""
    return request.getfixturevalue("runs")


@pytest.fixture(scope="module")
def fq(fq_runs):
    root = fq_runs["home"] / "archive"
    fv, qv, gv = FN.version(), QM.version(), GM.version()

    def fam(v):
        d = {}
        for f in sorted((root / "measures" / v).glob("*.jsonl")):
            for r in _jsonl(f):
                d[r["pl_id"]] = r
        return d
    return {"root": root, "runs": fq_runs, "fv": fv, "qv": qv, "gv": gv, "furn": fam(fv), "qual": fam(qv), "geom": fam(gv),
            "placements": _jsonl(root / "tables" / "placements.jsonl")}


def _worker(name: str, fq, *extra) -> dict:
    out = fq["root"].parent.parent / f"{name}.json"
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    p = subprocess.run([sys.executable, "-B", str(HERE / f"{name}.py"), str(fq["root"].parent), str(out), *map(str, extra)],
                       env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=7200)
    assert p.returncode == 0, p.stdout[-3000:] + p.stderr[-3000:]
    return json.loads(out.read_text(encoding="utf-8"))


# ---- records and paths -------------------------------------------------------------------------------------------

@pytest.mark.slow
def test_one_furn_and_one_qual_record_per_placement(fq):
    pls = {p["pl_id"]: p for p in fq["placements"]}
    for fam in ("furn", "qual"):
        assert sorted(fq[fam]) == sorted(pls), fam
        for pl, r in fq[fam].items():
            p = pls[pl]
            assert (r["hash"], r["drawn_hash"], r["shape_id"], r["sym"]) == (p["hash"], p["drawn_hash"], p["shape_id"], p["sym"])
    for v in (fq["fv"], fq["qv"]):
        vj = json.loads((fq["root"] / "measures" / v / "version.json").read_bytes())
        assert vj["version"] == v == V.version_id(vj["pins"])


@pytest.mark.slow
def test_furnisher_whenever_every_room_is_simple(fq):
    bad = []
    for pl, g in fq["geom"].items():
        f = fq["furn"][pl]
        want = bool(g["parse"]["ok"] and g["apartment"]["structure_ok"])
        if f["computable"] != want or (f["apartment"]["furnisher"] is None) == want:
            bad.append(pl)
    assert bad == []
    n_struct = sum(1 for g in fq["geom"].values() if g["parse"]["ok"] and not g["apartment"]["structure_ok"])
    assert sum(1 for f in fq["furn"].values() if not f["computable"]) == 7 + n_struct


@pytest.mark.slow
def test_every_furn_and_qual_path_is_present(fq):
    paths = json.loads((Path(GM.__file__).parent / "paths.json").read_text(encoding="utf-8"))["paths"]
    have = defaultdict(list)
    for pl, g in fq["geom"].items():
        m = QM.attach(FN.attach(json.loads(json.dumps(g)), fq["furn"][pl]), fq["qual"][pl])
        have["room"] += m["rooms"]
        have["apartment"].append(m["apartment"])
        have["placement"].append(m.get("placement") or {})
    missing = []
    for p in paths:
        if p["family"] not in ("furn", "qual") or not p["status"].startswith("provided"):
            continue
        scope, field = p["path"].split(".", 1)
        steps = field.split("[")[0].split(".")

        def resolves(x):
            for s in steps:
                if not isinstance(x, dict) or s not in x:
                    return False
                x = x[s]
            return True
        if not any(resolves(x) for x in have[scope]):
            missing.append(p["path"])
    assert missing == []


# ---- idempotency ---------------------------------------------------------------------------------------------------

@pytest.mark.slow
def test_second_import_calls_the_furnisher_zero_times_and_appends_nothing(fq):
    r1, r2 = fq["runs"]["report1"]["measures"], fq["runs"]["report2"]["measures"]
    assert r2["furn"]["furnisher_calls"] == 0 and r2["furn"]["measured_now"] == 0 and r2["furn"]["added"] == 0
    assert r2["qual"]["measured_now"] == 0 and r2["qual"]["added"] == 0
    assert r1["furn"]["version"] == r2["furn"]["version"] and r1["qual"]["version"] == r2["qual"]["version"]
    t1, t2 = fq["runs"]["tree1"], fq["runs"]["tree2"]
    fam = [k for k in t1 if k.startswith((f"archive/measures/{fq['fv']}", f"archive/measures/{fq['qv']}"))] or \
          [k for k in t1 if f"measures/{fq['fv']}" in k or f"measures/{fq['qv']}" in k]
    assert fam and all(t1[k] == t2.get(k) for k in fam)
    assert sorted(k for k in t2 if f"measures/{fq['fv']}" in k or f"measures/{fq['qv']}" in k) == sorted(fam)


# ---- Q parity --------------------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def q_parity(fq):
    return _worker("_q_parity_worker", fq, fq["root"].parent.parent / "q_parity_tmp")


@pytest.mark.slow
def test_q_parity_on_the_fixture_buildings(q_parity):
    fx = q_parity["fixtures"]
    print(json.dumps({k: v for k, v in fx.items() if k not in ("mismatches", "release_metrics_mismatches")}))
    for m in fx["mismatches"][:20]:
        print("MISMATCH", json.dumps(m)[:600])
    assert fx["buildings"] == 6 and fx["unmatched"] == [] and fx["ambiguous"] == []
    assert fx["compared"] == fx["apartments"] == 96
    assert fx["mismatches"] == []
    # the same apartments against the release's own metrics.json (the release's door tree in the world frame)
    for m in fx["release_metrics_mismatches"][:20]:
        print("RELEASE METRICS MISMATCH", json.dumps(m)[:600])
    assert fx["release_metrics_compared"] == 96 and fx["release_metrics_mismatches"] == []


@pytest.mark.slow
def test_q_parity_on_every_slot_placement(q_parity):
    sl = q_parity["slots"]
    print(json.dumps({k: (v if k != "skipped" else {a: len(b) for a, b in v.items()}) for k, v in sl.items() if k != "mismatches"}))
    for m in sl["mismatches"][:20]:
        print("MISMATCH", json.dumps(m)[:600])
    assert sl["compared"] > 0 and sl["skipped"] == {}
    assert sl["compared"] == sl["slot_placements"] == sl["directions_compared"]
    assert sl["designer_entrance_compared"] == 2                      # the two C071 interiors with their own entrance (R12)
    assert sl["mismatches"] == []


# ---- the doors_by_checker fix and the release status ------------------------------------------------------------------

@pytest.mark.slow
def test_doors_by_checker_fix_changes_no_release_rule_result(fq):
    from stc.evals import rules as RL
    from stc.evals import rulesets as RS
    root = fq["root"]

    def load(kind, key):
        return json.loads((root / kind / key[:2] / f"{key}.json").read_bytes())
    sets = {b: RL.compile_ruleset(RS.resolve(f"release-{b}-v1.0")) for b in ("B30-3S", "A40-3S")}
    pls = [p for p in fq["placements"] if p["door_completion"].get("doors_by_checker")]
    assert len(pls) == 6
    for p in pls:
        sh = load("shapes", p["shape_id"])
        # the drawn doors, all designed; the room the entrance opens into resolved at completion, in the letters as
        # checked (a tied vote is not computable from the drawing alone: H008, decisions AR21 and AR23)
        drawn = load("drawings", p["drawn_hash"])
        c0 = D.complete(drawn, sh, p["drawn_sym"], letters=((p["door_completion"].get("letters") or {}).get("map")),
                        regime=p["door_completion"].get("regime") or "r11")
        before = GM.measure(c0["doc"] if c0["needs_completion"] else drawn, sh, c0["measured_sym"])
        after = json.loads(json.dumps(fq["geom"][p["pl_id"]]))                          # the completion
        f = fq["furn"][p["pl_id"]]
        FN.attach(before, f)
        FN.attach(after, f)
        assert sorted(d["origin"] for d in after["doors"] if d["kind"] == "interior") != sorted(d["origin"] for d in before["doors"] if d["kind"] == "interior")
        for b, cs in sets.items():
            rb, ra = cs.evaluate(before), cs.evaluate(after)
            sb = ({k: v["status"] for k, v in rb["rules"].items()}, rb["valid"], rb["gate"], rb["passed"], rb["failed"])
            sa = ({k: v["status"] for k, v in ra["rules"].items()}, ra["valid"], ra["gate"], ra["passed"], ra["failed"])
            assert sb == sa, (p["pl_id"], b, sb, sa)
