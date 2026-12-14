"""`stc archive health` (T018, H053; decision AR34; ARCHIVE.md sections 4 and 5.4): read only, on copies of
the archive changed on purpose (never the clone's `archive/`, which a module fixture checks is unchanged).

1. The committed archive (a copy) has no finding of severity `fix` or `stop`.
2. On a copy grown on purpose: an added occurrence without its placement (fix by the server), a design added twice
   (info), a near-duplicate pair without a link (info), a ledger addition missing from the archive (replay, by the
   server), a project approval without its archive verdict (by the server), an approval whose context changed while the
   design now fails a ticked criterion (info); the health check writes nothing (the copy is byte-equal).
3. A committed line changed (stop) and lines appended but not committed (fix by the orchestrator: commit).
4. The command line: `stc archive health --json`, exit 1 with a stop finding.

H267: the known example was a release interior of a frozen brief, which went with the frozen releases (2bfacf0f, IN71);
it is now an archive interior chosen by a stable rule (`archive_copy.archive_design`: the first format-1 refill
interior of type 2r with a living room, a bedroom and a bathroom). The design approved in the project that now fails a
ticked criterion was that release interior as it was (it failed sleeping-rooms-off-the-hall); every interior of the
archive complies since the removal, so it is now the chosen interior with its bedroom and bathroom swapped.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc.archive import add as ADD
from stc.archive import health as HL
from stc.archive import provenance as P
from stc.archive import studio as ST


@pytest.fixture(scope="module", autouse=True)
def clone_untouched():
    before = AC.clone_state()
    yield
    AC.assert_clone_unchanged(before)


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    return AC.make_copy(tmp_path_factory.mktemp("health") / "home", git=True)


def swap_types(plan: dict, t1: str, t2: str) -> dict:
    leg = dict(plan["legend"])
    a = next(c for c, t in sorted(leg.items()) if t == t1)
    b = next(c for c, t in sorted(leg.items()) if t == t2)
    leg[a], leg[b] = t2, t1
    return dict(plan, legend=leg)


def by(res, check):
    return [f for f in res["findings"] if f["check"] == check]


def test_committed_archive_is_healthy(base):
    res = HL.check(base, recheck=False)
    bad = [f for f in res["findings"] if f["severity"] in ("fix", "stop")]
    assert not bad, json.dumps(bad[:5], indent=1)
    assert {"table_keys", "measure_versions", "occurrence_records", "placements", "dangling", "working_tree"} <= set(res["checked"])


def test_the_copy_stays_a_repository_without_its_empty_folders(base, tmp_path):
    """H292 (C46): empty folders under the temporary folder were seen to vanish while the module ran; the copy's git
    folder must not need one (its branch a file in `.git/refs/heads`, `archive_copy.init_git`), else the health check
    finds no repository and reports no stop for a changed committed line."""
    import os
    home = AC.clone_copy(base, tmp_path / "home")
    for dp, dns, fns in sorted(os.walk(home), key=lambda x: -len(Path(x[0]).parts)):
        if not os.listdir(dp):
            os.rmdir(dp)
    top = subprocess.run(["git", "-C", str(home), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    assert top.returncode == 0 and Path(top.stdout.strip()).resolve() == home.resolve(), top.stderr
    assert (home / ".git" / "refs" / "heads").is_dir()


@pytest.fixture(scope="module")
def grown(base, tmp_path_factory):
    home = AC.clone_copy(base, tmp_path_factory.mktemp("grown") / "home")
    proj = tmp_path_factory.mktemp("proj") / "Health project"
    proj.mkdir()
    b04, p04 = AC.zones_fixture("J1_F1-04")
    b05, p05 = AC.zones_fixture("J1_F1-05")
    b082, p082, d082 = AC.archive_design(home, "2r")         # H267: was a release slot of a frozen brief
    out = {"home": home, "project": proj}
    # an added occurrence without its placement (step 6 not run)
    out["unmeasured"] = ST.add_designs(home, [AC.studio_item("J1/F1-04/A", b04, p04, proj)], [], "2026-10-18T13:00:00", measure=False)[0]
    # one design added twice (two cards, two times; it looks like an older 1r design: the architect ticks it the first time)
    out["twice"] = [ST.add_designs(home, [AC.studio_item("J1/F1-05/A", b05, p05, proj, time=t)], ["J1/F1-05/A"], c)[0]
                    for t, c in (("2026-10-18T12:00:00", "2026-10-18T13:00:00"), ("2026-10-18T12:30:00", "2026-10-18T13:30:00"))]
    # a studio design and, afterwards, a designer drawing 0.85 or more the same, not linked
    x = swap_types(p082, "Living room", "Bedroom")
    out["x"] = ST.add_designs(home, [AC.studio_item("J2/C082/A", b082, x, proj, job="J2")], [], "2026-10-18T13:00:00")[0]
    y = dict(x, legend={k: ("WC" if v == "Bathroom" else v) for k, v in x["legend"].items()})
    hy = ST.drawing_hash(b082, y)
    ev = P.event(brief_id="H267-test", ruleset="base-2026-10-13", who={"designer_kind": "agent", "model": "test-model"},
                 inputs={"apt_type": d082["apt_type"], "prompt_template": "test (stc-designer-prompt@2)"}, project={"name": "other", "path_sha256": "b" * 64},
                 stamp={"test": 1}, time="2026-10-18T14:00:00")
    out["y"] = ADD.add(home, dict(y, outline_key=b082["extra"]["source"]["value"]["outline_key"], apt_type=d082["apt_type"]), ev,
                       shape_id=out["x"]["shape_id"], sym=hy["sym"])
    # a design that fails a ticked criterion (H267: the chosen interior with its bedroom and bathroom swapped; it was the
    # release drawing, which failed one) as a project design without approval at add, approved in the project afterwards
    fails = swap_types(p082, "Bedroom", "Bathroom")
    out["e"] = ST.add_designs(home, [AC.studio_item("J5/C082/A", b082, fails, proj, job="J5",
                                                    check={"valid": True, "target": True, "rules": {}})], [], "2026-10-18T13:00:00")[0]
    # the project: its brief, the apartment's brief, the ledger and the approvals
    for f in ("criteria", "goals", "strategies", "measures"):
        # H292 (C46, L1): the project folder stays empty for the minutes the additions above take, and an empty folder
        # under the temporary folder was seen to vanish meanwhile (FileNotFoundError here); `parents` makes it again
        (proj / "brief").mkdir(parents=True, exist_ok=True)
        (proj / "brief" / f"{f}.md").write_bytes((AC.MASTER / "design" / f"{f}.md").read_bytes())
    for apt, b in (("C082", b082), ("F1-04", b04), ("F1-05", b05)):
        d = proj / "subdivisions" / "S1" / "apartments" / apt
        d.mkdir(parents=True)
        (d / "brief.json").write_text(json.dumps(b), encoding="utf-8")
    ledger = {"format": "stc-studio-archive@1", "cards": {},
              "additions": [dict(out["x"], card="R1", at="2026-10-18T13:00:00"),
                            {"design": "J9/F1-09/A", "card": "R2", "at": "2026-10-18T13:00:00", "hash": out["x"]["hash"],
                             "occ_id": "0" * 20, "status": "new", "verdict_id": None, "lineage": None}]}
    (proj / "archive.json").write_text(json.dumps(ledger), encoding="utf-8")
    appr = {"format": "stc-studio-approvals@1", "cards": {},
            "entries": [{"design": "J5/C082/A", "drawing": out["e"]["hash"], "approved": True, "by": "the architect", "at": "2026-10-18T14:00:00",
                         "via": "button", "turn": None, "note": None,
                         "context": {"outline_key": None, "files_sha256": "files of another day", "rule_set": "base-2026-10-13"}}]}
    (proj / "approvals.json").write_text(json.dumps(appr), encoding="utf-8")
    out["tree0"] = AC.tree(home)
    out["git0"] = subprocess.run(["git", "-C", str(home), "status", "--porcelain"], capture_output=True, text=True).stdout
    out["res"] = HL.check(home, project=proj)
    out["tree1"] = AC.tree(home)
    out["git1"] = subprocess.run(["git", "-C", str(home), "status", "--porcelain"], capture_output=True, text=True).stdout
    return out


def test_health_writes_nothing(grown):
    assert grown["tree1"] == grown["tree0"] and grown["git1"] == grown["git0"]


def test_added_occurrence_without_placement(grown):
    f = [x for x in by(grown["res"], "placements") if x["where"].get("occ_id") == grown["unmeasured"]["occ_id"]]
    assert f and f[0]["severity"] == "fix" and f[0]["fix"]["by"] == "server" and f[0]["fix"]["kind"] == "measure_placement", grown["res"]["findings"]


def test_design_added_twice(grown):
    assert [x["status"] for x in grown["twice"]] in (["new", "exact"], ["near", "exact"]), grown["twice"]
    f = by(grown["res"], "added_twice")
    assert len(f) == 1 and f[0]["where"]["design"] == "J1/F1-05/A" and len(f[0]["where"]["occurrences"]) == 2
    assert f[0]["severity"] == "info"


def test_near_duplicate_without_link(grown):
    f = [x for x in by(grown["res"], "near_duplicates") if x["where"]["hash"] == grown["x"]["hash"] and x["where"]["other"] == grown["y"]["hash"]]
    assert f and f[0]["severity"] == "info" and f[0]["fix"]["kind"] == "link_near" and f[0]["where"]["agreement"] >= 0.85


def test_link_near_afterwards(grown, tmp_path):
    # The architect's click on the health check's card: on a copy of the grown copy, one appended line, the finding gone, a second
    # click appends nothing, a pair on two outlines or below 85 % is refused
    home = AC.clone_copy(grown["home"], tmp_path / "home")
    x, y = grown["x"]["hash"], grown["y"]["hash"]
    before = AC.table_files(home)
    got = ST.link_near(home, x, y, "2026-10-18T15:00:00")
    assert got["appended"] and got["agreement"] >= 0.85 and got["line"]["claims"] == [grown["x"]["occ_id"]]
    assert got["line"]["design"] == "J2/C082/A" and got["line"]["who"] == "the architect"
    after = AC.table_files(home)
    assert set(after) == set(before)
    changed = [k for k in after if after[k] != before[k]]
    assert changed == ["tables/lineage.jsonl"] and after[changed[0]].startswith(before[changed[0]])
    assert len(after[changed[0]].splitlines()) == len(before[changed[0]].splitlines()) + 1
    assert not ST.link_near(home, y, x, "2026-10-18T15:05:00")["appended"]
    assert AC.table_files(home) == after
    res = HL.check(home, project=grown["project"])
    assert not [f for f in by(res, "near_duplicates") if {f["where"]["hash"], f["where"]["other"]} == {x, y}]
    with pytest.raises(ST.StudioError):
        ST.link_near(home, x, grown["e"]["hash"], "2026-10-18T15:10:00")
    with pytest.raises(ST.StudioError):
        ST.link_near(home, x, "0" * 64, "2026-10-18T15:10:00")


def test_ledger_addition_missing_is_a_replay(grown):
    f = by(grown["res"], "ledger")
    assert [x["where"]["design"] for x in f] == ["J9/F1-09/A"], f
    assert f[0]["fix"] == {"what": "write the addition again from the ledger (the same bytes)", "by": "server", "kind": "replay_addition",
                           "design": "J9/F1-09/A", "card": "R2"}


def test_project_approval_without_verdict_and_changed_context(grown):
    f = by(grown["res"], "approvals")
    assert [x["fix"]["kind"] for x in f] == ["approval_verdict"] and f[0]["where"]["design"] == "J5/C082/A"
    c = by(grown["res"], "approval_context")
    assert c and c[0]["where"]["design"] == "J5/C082/A" and c[0]["where"]["failed"], grown["res"]["findings"]
    r = by(grown["res"], "project_rechecks")
    assert any(x["where"]["design"] == "J5/C082/A" for x in r)


def test_changed_committed_line_is_stop_and_appended_lines_need_a_commit(base, tmp_path):
    home = AC.clone_copy(base, tmp_path / "home")
    v = home / "archive" / "tables" / "verdicts.jsonl"
    data = v.read_bytes()
    v.write_bytes(data.replace(b'"who":"the architect"', b'"who":"martin"', 1))
    pl = home / "archive" / "tables" / "shape_links.jsonl"     # H267: was picks.jsonl, which the removal emptied
    lines = pl.read_bytes().splitlines(keepends=True)
    pl.write_bytes(b"".join(lines) + lines[0])               # a key twice
    res = HL.check(home, recheck=False)
    st = [f for f in res["findings"] if f["severity"] == "stop"]
    assert any(f["check"] == "working_tree" and any("verdicts.jsonl" in c for c in f["where"]["changed"]) for f in st), st
    fx = [f for f in res["findings"] if f["check"] == "working_tree" and f["severity"] == "fix"]
    assert fx and fx[0]["fix"]["kind"] == "commit" and "archive/tables/shape_links.jsonl" in fx[0]["where"]["tables"]
    r = subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))",
                        "archive", "health", "--home", str(home), "--json", "--no-recheck"], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=900)
    assert r.returncode == 1, r.stderr
    doc = json.loads(r.stdout)
    assert doc["counts"]["findings"]["stop"] >= 1
