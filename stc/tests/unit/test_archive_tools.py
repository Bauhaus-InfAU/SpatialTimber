"""Unit tests of the T006 archive tools: provenance events, `add` (reject, idempotent), `commit` (on a temporary git
repository, never this repo), the query parsers and measure filters, the quality-flag helpers, the export guards."""
from __future__ import annotations

import copy
import json
import subprocess

import pytest

from stc import config
from stc.archive import add as A
from stc.archive import commit as C
from stc.archive import export as X
from stc.archive import provenance as P
from stc.archive import query as Q
from stc.archive.store import Store, tree_sha256
from stc.evals import rules as R

import neutral_rulesets as T

CLONE_ARCHIVE = config.resolve_home().path / "archive"
STAMP = {"lock_sha256": "a" * 64, "external": {}, "python": "3.12.0", "packages": {"stc": "0.1.0"}, "node": "v22.0.0"}


def _event(**kw):
    args = dict(brief_id="B30-3S", ruleset=T.resolve(T.PLAIN), who={"designer_kind": "agent", "model": "gpt-6-astra", "tool": "Codex CLI 0.160.0"},
                inputs={"shape_id": None, "apt_type": "2r", "prompt_template": "round2"}, run={"run_id": "R1", "attempt": 1, "timestamp": "2026-10-14T12:00:00"},
                project="C:/some/project", stamp=STAMP)
    args.update(kw)
    return P.event(**args)


# ---- provenance ---------------------------------------------------------------------------------------------------------

def test_event_has_schema_project_ruleset_stamp_and_a_flag_per_field():
    ev = _event()
    assert ev["provenance_schema"] == 1 and ev["event_type"] == "occurrence"
    assert ev["project"]["name"] == "project" and len(ev["project"]["path_sha256"]) == 64
    assert ev["brief_id"] == "B30-3S" and ev["inputs"]["brief_id"] == "B30-3S"
    req = ev["requirements"]
    assert req["rule_set_id"] == T.PLAIN and len(req["rule_set_hash"]) == 64
    assert req["dependency_stamp"] == STAMP
    for f in P.FIELDS + P.NEW_FIELDS:
        assert ev["quality"][f] in P.FLAGS, f
    assert ev["quality"]["who.model"] == "recorded"
    assert ev["quality"]["who.model_version"] == "unknown"        # not given
    assert ev["quality"]["requirements.rule_set_hash"] == "recorded"
    assert ev["quality"]["requirements.dependency_versions"] == "recorded"
    P.validate_event(ev)


def test_event_rule_set_hash_is_the_hash_of_the_resolved_set():
    from stc.evals import rulesets as RS
    ev = _event()
    assert ev["requirements"]["rule_set_hash"] == RS.ruleset_hash(T.resolve(T.PLAIN))
    ev2 = _event(ruleset="base-2026-10-13")
    assert ev2["requirements"]["rule_set_hash"] != ev["requirements"]["rule_set_hash"]


def test_event_is_deterministic_and_project_hash_follows_the_path():
    assert _event() == _event()
    assert _event(project="C:/other/place")["project"]["path_sha256"] != _event()["project"]["path_sha256"]
    assert _event()["event_id"] != _event(brief_id="A40-3S")["event_id"]


def test_event_flag_overrides_and_their_limits():
    ev = _event(quality={"who.model": "reconstructed"})
    assert ev["quality"]["who.model"] == "reconstructed"
    with pytest.raises(P.ProvenanceError):
        _event(quality={"who.model": "certain"})
    with pytest.raises(P.ProvenanceError):
        _event(quality={"who.model_version": "recorded"})         # no value, cannot be recorded


def test_validate_event_names_every_problem():
    ev = _event()
    bad = copy.deepcopy(ev)
    del bad["quality"]["who.model"]
    bad["provenance_schema"] = 2
    bad["project"] = {"name": "x"}
    bad["requirements"]["dependency_stamp"] = {}
    with pytest.raises(P.ProvenanceError) as e:
        P.validate_event(bad)
    msg = str(e.value)
    for part in ("provenance_schema", "no quality flag for who.model", "project needs", "dependency_stamp"):
        assert part in msg
    with pytest.raises(P.ProvenanceError):
        P.validate_event({})
    with pytest.raises(P.ProvenanceError):
        P.validate_event(None)


def test_path_sha256_is_stable_and_normalised(tmp_path):
    assert P.path_sha256(tmp_path) == P.path_sha256(str(tmp_path) + "/.")
    assert P.path_sha256(tmp_path) != P.path_sha256(tmp_path / "x")


def test_missing_flags_uses_aliases_and_human_edit_fields():
    occ = {"kind": "log", "quality": {f: "unknown" for f in P.FIELDS}}
    assert P.missing_flags(occ) == []
    # A40-3S wrote checker_version and dependency_versions_blob under other keys
    a40 = {"kind": "log", "quality": {f: "recorded" for f in P.FIELDS if f not in ("requirements.checker_version", "requirements.furnisher_version",
                                                                                     "requirements.dependency_versions")}}
    assert set(P.missing_flags(a40)) == {"requirements.checker_version", "requirements.furnisher_version", "requirements.dependency_versions"}
    a40["quality"].update({"requirements.checker_logged": "reconstructed", "requirements.dependency_versions_blob": "unknown"})
    assert P.missing_flags(a40) == ["requirements.furnisher_version"]
    a40["quality"]["requirements.checker_version"] = "recorded"
    assert P.missing_flags(a40) == []
    they = {"kind": "human_edit", "quality": {"who.who": "recorded", "inputs.instruction": "recorded", "run.timestamp": "recorded", "doors": "recorded"}}
    assert P.missing_flags(they) == []
    assert P.invalid_flags({"quality": {"x": "maybe", "y": "unknown"}}) == ["x"]


def test_quality_counts_per_group_and_unflagged():
    o1 = {"occ_id": "1", "kind": "log", "archive": "design_archive", "source_ref": {"path": "experiments/E12/results/x/checks.jsonl"},
          "quality": {f: "recorded" for f in P.FIELDS}}
    o2 = {"occ_id": "2", "kind": "log", "archive": "design_archive", "source_ref": {"path": "experiments/E12/results/y/checks.jsonl"},
          "quality": {f: "unknown" for f in P.FIELDS[:-1]}}
    c = P.quality_counts([o1, o2], "source")
    assert list(c) == ["experiments/E12/results"]
    g = c["experiments/E12/results"]
    n = len(P.FIELDS)
    assert g["occurrences"] == 2 and g["total"] == {"recorded": n, "reconstructed": 0, "unknown": n - 1, "unflagged": 1}
    assert g["fields"][P.FIELDS[0]] == {"recorded": 1, "reconstructed": 0, "unknown": 1, "unflagged": 0}
    assert "recorded" in P.format_counts(c)


# ---- add ------------------------------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def sample():
    """A drawing record and its shape from the clone's archive (read-only), plus an event for it."""
    tab = CLONE_ARCHIVE / "tables" / "occurrences" / "2026-10.jsonl"
    with open(tab, "rb") as fh:
        for ln in fh:
            o = json.loads(ln)
            if o["kind"] == "log" and not o["malformed"] and o["archive"] == "design_archive_A40" and o["sym"] == "id":
                break
    d = json.loads((CLONE_ARCHIVE / Store.drawing_rel(o["hash"])).read_bytes())
    shape_rel = Store.shape_rel(o["shape_id"])
    return {"drawing": d, "shape_rel": shape_rel, "shape_bytes": (CLONE_ARCHIVE / shape_rel).read_bytes(), "shape_id": o["shape_id"]}


@pytest.fixture
def home(tmp_path, sample):
    h = tmp_path / "home"
    p = h / "archive" / sample["shape_rel"]
    p.parent.mkdir(parents=True)
    p.write_bytes(sample["shape_bytes"])
    return h


def test_add_rejects_a_drawing_without_an_event(home, sample):
    before = tree_sha256(home)
    for ev in (None, {}, {"provenance_schema": 1}):
        with pytest.raises(A.AddError):
            A.add(home, sample["drawing"], ev, shape_id=sample["shape_id"])
    assert tree_sha256(home) == before


def test_add_rejects_an_incomplete_event_and_other_errors(home, sample):
    ev = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "2r"})
    bad = copy.deepcopy(ev)
    del bad["quality"]["run.run_id"]
    before = tree_sha256(home)
    with pytest.raises(A.AddError, match="run.run_id"):
        A.add(home, sample["drawing"], bad)
    with pytest.raises(A.AddError, match="shape"):
        A.add(home, sample["drawing"], ev, shape_id="0" * 64)
    with pytest.raises(A.AddError, match="symmetr"):
        A.add(home, sample["drawing"], ev, sym="r90")
    forged = dict(sample["drawing"], hash="f" * 64)
    with pytest.raises(A.AddError, match="do not match"):
        A.add(home, forged, ev)
    assert tree_sha256(home) == before


def test_add_writes_drawing_and_occurrence_and_is_idempotent(home, sample):
    ev = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "4r"})
    r1 = A.add(home, sample["drawing"], ev)
    assert r1["drawing_written"] and r1["occurrence_added"] and r1["hash"] == sample["drawing"]["hash"]
    arch = home / "archive"
    assert (arch / Store.drawing_rel(r1["hash"])).read_bytes() == (CLONE_ARCHIVE / Store.drawing_rel(r1["hash"])).read_bytes()
    lines = (arch / "tables" / "occurrences" / "2026-10.jsonl").read_bytes().splitlines()
    assert len(lines) == 1
    occ = json.loads(lines[0])
    assert occ["occ_id"] == r1["occ_id"] and occ["hash"] == r1["hash"] and occ["kind"] == "added" and occ["provenance_schema"] == 1
    assert occ["project"] == ev["project"] and occ["requirements"]["rule_set_hash"] == ev["requirements"]["rule_set_hash"]
    assert P.missing_flags(occ) == [] and P.invalid_flags(occ) == []
    before = tree_sha256(home)
    r2 = A.add(home, sample["drawing"], ev)
    assert not r2["drawing_written"] and not r2["occurrence_added"] and r2["occ_id"] == r1["occ_id"]
    assert tree_sha256(home) == before                     # the second add changed no byte
    ev2 = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "4r"}, run={"run_id": "R2", "attempt": 2, "timestamp": "2026-10-14T13:00:00"})
    r3 = A.add(home, sample["drawing"], ev2)               # same drawing, another event: a new occurrence only
    assert not r3["drawing_written"] and r3["occurrence_added"] and r3["occ_id"] != r1["occ_id"]
    assert len((arch / "tables" / "occurrences" / "2026-10.jsonl").read_bytes().splitlines()) == 2


def test_an_added_occurrence_is_found_by_provenance_before_it_has_a_placement(home, sample):
    ev = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "4r"})
    r = A.add(home, sample["drawing"], ev)
    rows = Q.query(home, level="occurrences", prov=["project=project", "brief=B30-3S", "model=gpt-6-astra"])
    assert [x["occ_id"] for x in rows] == [r["occ_id"]] and rows[0]["pl_id"] is None and rows[0]["project"] == "project"
    assert Q.query(home, level="occurrences", prov=["project=other"]) == []
    assert Q.query(home, level="placements", prov=["project=project"]) == []          # no placement until the measures run
    assert len(Q.query(home, level="occurrences", prov=[f"ruleset={T.PLAIN}"])) == 1
    assert len(Q.query(home, level="occurrences", prov=["project=" + ev["project"]["path_sha256"]])) == 1


def test_add_check_writes_nothing_and_a_layout_is_canonicalised(home, sample):
    ev = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "4r"})
    before = tree_sha256(home)
    layout = {"outline_key": sample["drawing"]["outline_key"], "grid": sample["drawing"]["layout"]["grid"],
              "legend": sample["drawing"]["layout"]["legend"], "doors": sample["drawing"]["layout"]["doors"], "doors_known": sample["drawing"]["doors_known"]}
    res = A.add(home, layout, ev, check=True)
    assert tree_sha256(home) == before
    assert res["hash"] == sample["drawing"]["hash"]        # the same drawing from its layout
    r = A.add(home, layout, ev)
    assert r["drawing_written"] and r["occurrence_added"]


def test_add_with_unreadable_event_file(home, sample, tmp_path):
    p = tmp_path / "ev.json"
    p.write_text("{}", encoding="utf-8")
    with pytest.raises(A.AddError):
        A.add(home, sample["drawing"], str(p), shape_id=sample["shape_id"])


# ---- commit (a temporary git repository) ------------------------------------------------------------------------------------

def _git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, encoding="utf-8", check=True).stdout.strip()


@pytest.fixture
def repo(tmp_path, home):
    _git(home, "init", "-q")
    _git(home, "config", "user.name", "Test")
    _git(home, "config", "user.email", "test@example.invalid")
    _git(home, "config", "commit.gpgsign", "false")
    (home / ".gitignore").write_text(".lock\nindex.sqlite\n", encoding="utf-8")
    _git(home, "add", ".")
    _git(home, "commit", "-q", "-m", "start")
    return home


def test_commit_commits_new_archive_data_and_lists_it(repo, sample):
    ev = _event(inputs={"shape_id": sample["shape_id"], "apt_type": "4r"})
    A.add(repo, sample["drawing"], ev)
    (repo / "other.txt").write_text("not archive data", encoding="utf-8")
    _git(repo, "add", "other.txt")                          # staged elsewhere: must not be swept into the commit
    res = C.commit(repo)
    assert res["committed"] and res["commit"] == _git(repo, "rev-parse", "HEAD")
    assert res["files"] == {"drawings": 1} and res["lines"] == {"occurrences/2026-10.jsonl": 1}
    msg = _git(repo, "log", "-1", "--format=%B")
    assert msg.startswith("archive: add 1 drawings, 1 lines to occurrences/2026-10.jsonl")
    assert "never pushed" in msg and "Table lines appended" in msg
    changed = _git(repo, "show", "--name-only", "--format=", "HEAD").splitlines()
    assert "other.txt" not in changed and any(p.startswith("archive/drawings/") for p in changed)
    assert not any(p.endswith(".lock") for p in changed)
    assert _git(repo, "remote") == ""                       # no remote was added, nothing could have been pushed
    assert _git(repo, "rev-list", "--count", "HEAD") == "2"
    assert not (repo / "archive" / ".lock").exists()
    again = C.commit(repo)
    assert not again["committed"] and _git(repo, "rev-list", "--count", "HEAD") == "2"


def test_commit_dry_run_and_lock_file_never_committed(repo, sample):
    A.add(repo, sample["drawing"], _event(inputs={"shape_id": sample["shape_id"]}))
    (repo / "archive" / ".lock").write_text("stale", encoding="utf-8")
    import os
    os.utime(repo / "archive" / ".lock", (1, 1))          # stale lock: broken by the commit's own lock
    res = C.commit(repo, dry_run=True)
    assert not res["committed"] and "archive: add" in res["message"]
    assert _git(repo, "rev-list", "--count", "HEAD") == "1"
    assert _git(repo, "diff", "--cached", "--name-only") == ""      # the dry run unstaged again
    r = C.commit(repo)
    assert r["committed"]
    assert not any(p.endswith(".lock") for p in _git(repo, "show", "--name-only", "--format=", "HEAD").splitlines())


def test_commit_refuses_a_folder_that_is_not_a_repo_top(tmp_path, home):
    with pytest.raises(C.CommitError):
        C.commit(home)                                       # not a git repo at all
    sub = home / "inner"
    sub.mkdir()
    (sub / "archive").mkdir()
    _git(home, "init", "-q")
    with pytest.raises(C.CommitError):
        C.commit(sub)                                        # inside a repo but not its top folder


def test_commit_code_has_no_push():
    src = (config.package_dir() / "archive" / "commit.py").read_text(encoding="utf-8")
    code = [l for l in src.splitlines() if not l.lstrip().startswith(('"""', "#"))]
    assert not any('"push"' in l or "'push'" in l or "git push" in l for l in code)


# ---- query parsers and filters ----------------------------------------------------------------------------------------------

def test_parse_measure_prov_rule():
    assert Q.parse_measure("apartment.furnisher.score>=90") == ("apartment.furnisher.score", ">=", 90)
    assert Q.parse_measure("room.area_m2 < 9.5") == ("room.area_m2", "<", 9.5)
    assert Q.parse_measure("door.origin==inferred") == ("door.origin", "==", "inferred")
    assert Q.parse_measure('room.type in ["Bathroom","WC"]') == ("room.type", "in", ["Bathroom", "WC"])
    assert Q.parse_measure("room.narrow_cells[4]>0") == ("room.narrow_cells[4]", ">", 0)
    assert Q.parse_measure("parse.ok==true") == ("parse.ok", "==", True)
    with pytest.raises(Q.QueryError):
        Q.parse_measure("apartment.type")
    with pytest.raises(Q.QueryError):
        Q.parse_measure("9bad>=1")
    assert Q.parse_prov("model=gpt-6-astra") == ("model", "=", "gpt-6-astra")
    assert Q.parse_prov("prompt~round2") == ("prompt", "~", "round2")
    with pytest.raises(Q.QueryError):
        Q.parse_prov("colour=red")
    assert Q.parse_rule("T-gate-plain=fail") == ("T-gate-plain", None, "fail")
    assert Q.parse_rule("base-2026-10-13:R3=nc") == ("base-2026-10-13", "R3", "nc")
    with pytest.raises(Q.QueryError):
        Q.parse_rule("base=maybe")


M = {"parse": {"ok": True}, "rooms": [{"char": "a", "type": "Bathroom", "area_m2": 3.0, "narrow_cells": [0, 2, 5]},
                                      {"char": "b", "type": "Living room", "area_m2": 20.5, "narrow_cells": [0, 0, 0]},
                                      {"char": "c", "type": "Bedroom", "area_m2": None}],
     "doors": [{"origin": "designed"}, {"origin": "inferred"}], "pairs": [],
     "apartment": {"type": "2r", "furnisher": {"score": 96.5, "complete": True}, "hall_share": None}, "not_computable": {"shape": ["x"]}}


@pytest.mark.parametrize("path,op,val,quant,want", [
    ("apartment.furnisher.score", ">=", 90, "any", True),
    ("apartment.furnisher.score", ">", 97, "any", False),
    ("apartment.furnisher.complete", "==", True, "any", True),
    ("apartment.hall_share", ">=", 0, "any", False),               # null: not computable, never matches
    ("apartment.missing", "==", 1, "any", False),
    ("room.area_m2", "<", 4, "any", True),
    ("room.area_m2", "<", 4, "all", False),
    ("room.area_m2", ">", 0, "all", False),                        # room c is null: not computable, so not all
    ("room.type", "in", ["Bathroom", "WC"], "any", True),
    ("room.narrow_cells[2]", ">=", 5, "any", True),
    ("room.narrow_cells[7]", ">=", 5, "any", False),
    ("door.origin", "==", "inferred", "any", True),
    ("door.origin", "==", "app", "any", False),
    ("pair.max_run_grids", ">", 0, "any", False),
    ("parse.ok", "==", True, "any", True),
    ("shape.type", "==", "x", "any", False),                       # the whole block is listed not computable
])
def test_measure_holds(path, op, val, quant, want):
    assert Q.measure_holds(M, path, op, val, quant) is want


def test_occ_matches_provenance_conditions():
    o = {"who": {"model": "gpt-6-astra", "designer_kind": "agent", "tool": "Codex CLI 0.160.0"}, "inputs": {"prompt_template": "E12 round2.md", "brief_id": None},
         "design_time_ruleset": {"id": "e12-kitchen-zone+R11", "effective": {"id": "e12-kitchen-zone+R11+x", "hash": "abc"}},
         "lineage": {"derivation": ["drawn", "sibling_recheck"]}, "project": {"name": "demo", "path_sha256": "p" * 64}, "shape_id": "s1",
         "archive": "design_archive", "source_ref": {"path": "optimizer_tasks_work/designs/task_02/x"}}
    bos = {"s1": ["B30-3S"]}
    ok = lambda *c: Q.occ_matches(o, [Q.parse_prov(x) for x in c], bos)
    assert ok("model=gpt-6-astra", "prompt~round2", "ruleset=abc", "derivation=sibling_recheck", "project=demo", "brief=B30-3S", "designer=agent")
    assert ok("tool~codex", "archive=design_archive", "source~task_02")
    assert not ok("model=gpt-6-astra", "project=other")
    assert not ok("derivation=edited_from")
    assert not ok("brief=A40-3S")
    assert ok("project=" + "p" * 64)


def test_format_table_and_jsonl():
    rows = [{"pl_id": "a" * 64, "brief": "B30-3S", "x": None, "l": [1, 2]}, {"pl_id": "b" * 64, "brief": "", "x": 1.5, "l": []}]
    t = Q.format_table(rows).splitlines()
    assert t[0].split() == ["pl_id", "brief", "x", "l"] and t[1].startswith("a" * 12 + " ")
    j = Q.format_jsonl(rows).splitlines()
    assert len(j) == 2 and json.loads(j[0])["pl_id"] == "a" * 64
    assert Q.format_table([]) == "(no rows)"


def test_unknown_level_and_unknown_status_are_errors():
    with pytest.raises(Q.QueryError):
        Q.query(CLONE_ARCHIVE.parent, level="rooms")


# ---- export guards --------------------------------------------------------------------------------------------------------

def test_export_columns_are_unique_and_cover_every_field():
    cols = X.columns()
    assert len(cols) == len(set(cols))
    for f in P.FIELDS:
        assert f"quality.{f}" in cols
    assert cols[0] == "occ_id" and "measured.label" in cols


def test_export_refuses_the_archive(tmp_path):
    with pytest.raises(X.ExportError):
        X.export_csv(CLONE_ARCHIVE.parent, CLONE_ARCHIVE / "events.csv", with_status=False)
