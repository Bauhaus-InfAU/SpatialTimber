"""Criteria lines and what enforces them (H343; decisions IN108 to IN112).

1. Each criteria line knows what enforces it: the standard's check, an approved project check, or nothing ("not checked
   yet"); a reworded line loses its old check (`linestate`).
2. A new or reworded line starts a check job; the fake agent writes the check, the automatic checks run, the check is
   tried on every archive interior with stored facts and the summary says how many comply, with three that fail.
3. An approved check counts in the judge of stored facts (the archive check, `own_shape`'s key and count); a line "not
   checked yet" is listed in `unchecked_lines` and never counted as met.
4. A criteria change stamps the brief and re-runs the archive check at once.
5. The zone rows of the brief's room types table are read; a changed loggia size fails a loggia it no longer fits.
6. A Floor option with an apartment no interior can satisfy ranks last, with the count (IN111).
7. Criteria stay editable while jobs run (IN112): an edit only stamps the brief.

The tests use a copy of the store of facts of the archive (`archive/facts.sqlite` of the archive's home or of the main
checkout); without one they are skipped with the reason.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import linestate as LS
from stc.floorplan import projectchecks as PC
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import criteria_checks as CC
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import ranking as RK
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
HERE = Path(__file__).resolve().parent
ZFX = HERE / "zones_fixtures"


def master_text() -> str:
    return (DF.master_dir() / "criteria.md").read_bytes().decode("utf-8")


def files_of(text: str) -> dict:
    f = DF.load(DF.master_dir())
    f["criteria"] = DF.parse(text, "criteria")
    return f


def line(files: dict, lid: str) -> dict:
    return next(x for x in files["criteria"] if x.get("id") == lid)


def _store_source() -> Path | None:
    cands = [CO.default_cache(ROOT)]       # rebuild R5, slice 4: the old clone's store is no fallback any more
    for c in cands:
        if Path(c).is_file() and Path(c).stat().st_size > 1_000_000:
            return Path(c)
    return None


@pytest.fixture(scope="module")
def store(tmp_path_factory):
    src = _store_source()
    if src is None:
        pytest.skip("no store of facts of the archive (archive/facts.sqlite) in the home")
    dst = tmp_path_factory.mktemp("facts") / "facts.sqlite"
    shutil.copyfile(src, dst)
    return dst


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


# ------------------------------------------------------------------------------------ 1. the state of each line --

def test_the_standard_lines_keep_their_check_and_the_list_of_texts_is_up_to_date():
    r = subprocess.run([sys.executable, str(config.library_root() / "tools" / "design_standard_lines.py"), "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    files = DF.load(DF.master_dir())
    assert LS.lost_ids(files) == set()
    states = {x["id"]: LS.line_state(x) for x in files["criteria"] if x.get("id")}
    from stc.floorplan import tools as T
    for lid in T.CRITERIA_RULES:
        if lid in states:
            assert states[lid]["state"] == "standard", (lid, states[lid])
    assert states["max-hall-width"]["kind"] == "no tool" and states["max-hall-width"]["state"] == "none"


def test_a_reworded_line_and_an_unread_number_are_not_checked_yet_a_read_number_stays_standard():
    t = master_text()
    f = files_of(t.replace("No hall has an outside wall.", "No bathroom has an outside wall.")
                 .replace("opening of exactly **1.25 m** on the entrance wall", "opening of exactly **1.5 m** on the entrance wall")
                 .replace("at most **8** corners", "at most **6** corners"))
    s = LS.line_state(line(f, "no-hall-on-facade"))
    assert (s["state"], s["kind"]) == ("none", "reworded") and "no longer holds" in s["why"]
    s = LS.line_state(line(f, "entrance-on-door-wall"))
    assert (s["state"], s["kind"]) == ("none", "unread") and "no longer checked at the old number" in s["why"]
    assert LS.line_state(line(f, "max-corners"))["state"] == "standard"
    assert LS.lost_ids(f) == {"no-hall-on-facade", "entrance-on-door-wall"}
    enf = LS.enforced(f)
    assert line(enf, "no-hall-on-facade")["ticked"] is False and line(enf, "no-hall-on-facade")["lost"] is True
    # a line the project added has no check of the tools
    add = DF.parse(t.rstrip("\n") + "\n- [x] **Kitchen at least 8 m2.** Every kitchen has at least **8 m2**. <!-- id: kitchen-8 -->\n", "criteria")
    s = LS.line_state(next(x for x in add if x["id"] == "kitchen-8"))
    assert (s["state"], s["kind"]) == ("none", "added")


# ----------------------------------------------------------------- 3, 5. the judge of stored facts and the zones --

def test_a_lost_line_is_left_out_of_the_judge_a_changed_number_it_reads_counts(store):
    t = master_text()
    base = CO.archive_compliance(files_of(t), home=ROOT, cache=store)["counts"]
    assert base["complies"] == base["interiors"] > 1000 and base["not_checked"] == 0
    f95 = t.replace("is at least **90**", "is at least **95**")
    c95 = CO.archive_compliance(files_of(f95), home=ROOT, cache=store)["counts"]
    assert c95["complies"] < base["interiors"] and c95["not_checked"] == 0
    # the same line reworded (its number kept): its old check no longer holds, the line is not judged, neither met nor failed
    fr = f95.replace("can be placed in every room except the hall", "can be placed in every room")
    J = CO.Judge(files_of(fr))
    assert "furniture-quality-threshold" in J.lost
    cr = CO.archive_compliance(files_of(fr), home=ROOT, cache=store)["counts"]
    assert cr["complies"] == base["interiors"], (c95, cr)
    # a smaller corner count the tools read: enforced at the new number
    c6 = CO.archive_compliance(files_of(t.replace("at most **8** corners", "at most **6** corners")), home=ROOT, cache=store)["counts"]
    assert c6["complies"] < base["complies"]


def test_the_zone_rows_of_the_table_are_read_and_a_loggia_too_small_for_the_new_row_fails():
    b = json.loads((ZFX / "J1_F1-07.brief.json").read_text(encoding="utf-8"))
    p = json.loads((ZFX / "J1_F1-07.layout.json").read_text(encoding="utf-8"))
    t = master_text()
    files = files_of(t)
    from stc.floorplan import zones as Z
    assert CO.project_zones(files) == Z.load()                                       # the standard's table gives zones.md
    big_rows = CO.project_zones(files_of(t.replace("| any | 6 | 1.5 |", "| any | 30 | 1.5 |")))
    assert [x["min_area_m2"] for x in big_rows["types"] if x["id"] == "loggia"] == [30.0]
    facts = CO.facts_of(b, p, files)
    assert CO.Judge(files).judge(facts)["outcome"] == "complies"
    big = files_of(t.replace("| any | 6 | 1.5 |", "| any | 30 | 1.5 |"))
    J = CO.Judge(big)
    assert J.zkey != CO.Judge(files).zkey and J.store_zkey == facts["zones_key"]   # the stored facts are reused, the zones judged again
    v = J.judge(facts)
    assert v["outcome"] != "complies" and "loggia" in [x.get("id") for x in v["failed"]], v


# ------------------------------------------------------------------- 2, 3, 4, 7. the check job, end to end --

@pytest.fixture
def env(tmp_path, monkeypatch, store):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv(CC.AUTO_ENV, "1")
    monkeypatch.setenv(CC.RECHECK_ENV, "1")
    monkeypatch.setenv(CC.CACHE_ENV, str(store))
    monkeypatch.setattr(C, "store_path", lambda home=None: store)
    monkeypatch.setattr(C, "own_dir", lambda home=None: tmp_path / "own_shape")
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)          # the test runs the jobs itself (runner.run_job)
    p = JP.make_project(tmp_path / "p1", JP.t2core())
    yield p
    q.close()


KITCHEN = "Every kitchen and open kitchen zone has at least **8 m2** of floor inside the walls."


def _expected_kitchen(store) -> tuple[int, int]:
    rows = CC.archive_facts(ROOT, cache=store)
    meet = 0
    for _r, f in rows:
        rooms = [r for r in PC.measured_of(f)["rooms"] if r["type"] in ("Kitchen", "Open kitchen")]
        meet += (not rooms) or min(r["area_m2"] for r in rooms) >= 8 - 1e-9
    return meet, len(rows)


def test_a_new_line_gets_a_check_tried_on_the_archive_and_once_approved_it_counts(env, store):
    p = env
    ok("brief_read", {"folder": str(p)})                      # the first read records the criteria
    own0 = C.own_shape(p, C.files_of(p), C.zones_of())
    assert own0["counts"]["complies"] == own0["counts"]["interiors"]
    r = ok("brief_edit", {"folder": str(p), "op": "add", "file": "criteria", "title": "Kitchen at least 8 m2", "text": KITCHEN})
    lid = r["done"]["id"]
    st = r["criteria_state"]
    assert st["stamp"] and lid in [c["id"] for c in st["changed"]]                       # 4: stamped at once
    CC.wait_recheck(p)
    assert CC.read_state(p)["archive"]["state"] == "done"
    # 1, 3: the new line is "not checked yet", listed for the step bar, and its job was started (2)
    un = CC.unchecked_lines(p)
    assert [x["id"] for x in un] == [lid] and un[0]["kind"] == "added" and un[0]["pending"]["state"] == "writing"
    view = ok("criteria_checks", {"folder": str(p)})
    assert view["lines"][lid]["state"] == "none"
    jid = un[0]["pending"]["job"]
    assert J.load_job(p, jid)["kind"] == "check"
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    s = CC.summary_of(p, CC.load(p)["checks"][un[0]["pending"]["id"]])
    assert s["ok"] is True, s
    meet, n = _expected_kitchen(store)
    assert (s["meet"], s["interiors"], s["fail"], s["no_verdict"]) == (meet, n, n - meet, 0)
    assert s["words"] == f"Kitchen at least 8 m2: {meet:,} of {n:,} archive interiors comply"
    assert len(s["fails"]) == 3 and all(f["value"].startswith("kitchen_m2 ") for f in s["fails"])
    assert s["brief"] == {"before": n, "after": meet, "interiors": n}
    assert all(c["ok"] for c in s["checks"]) and {c["id"] for c in s["checks"]} >= {"fields", "line", "static", "measure", "tests", "samples", "repeat"}
    cid = un[0]["pending"]["id"]
    assert ok("criteria_checks", {"folder": str(p)})["lines"][lid]["pending"]["state"] == "ready"
    # approve: the line is enforced by the project check; own_shape's key changes and counts it
    ok("criteria_check_decide", {"folder": str(p), "check": cid, "decision": "approve"})
    CC.wait_recheck(p)
    a = CC.read_state(p)["archive"]
    assert (a["state"], a["complies"], a["interiors"]) == ("done", meet, n)
    assert CC.criteria_state(p)["words"] == f"Criteria changed: {meet:,} of {n:,} archive interiors comply"
    own1 = C.own_shape(p, C.files_of(p), C.zones_of())
    assert own1["key"] != own0["key"] and own1["counts"]["complies"] == meet
    assert line(C.files_of(p), lid)["check"]["tag"] == f"{cid}:kitchen_min"
    assert CC.unchecked_lines(p) == [] and ok("criteria_checks", {"folder": str(p)})["lines"][lid]["state"] == "project"
    # a new number keeps the check (it reads the line's number); a reworded line loses it and is not counted as met
    ok("brief_edit", {"folder": str(p), "op": "bold", "file": "criteria", "id": lid, "index": 0, "value": "6 m2"})
    CC.wait_recheck(p)
    assert ok("criteria_checks", {"folder": str(p)})["lines"][lid]["state"] == "project"
    c6 = CC.read_state(p)["archive"]["complies"]
    assert meet < c6 <= n
    ok("brief_edit", {"folder": str(p), "op": "text", "file": "criteria", "id": lid, "text": "Every kitchen has a window."})
    CC.wait_recheck(p)
    v = ok("criteria_checks", {"folder": str(p)})["lines"][lid]
    assert v["state"] == "none" and v["check"] is None and v["pending"]["state"] == "writing"   # a new job for the new words
    assert CC.read_state(p)["archive"]["complies"] == n
    with pytest.raises(CC.CheckError):
        CC.decide(p, v["pending"]["id"], "approve")                                         # not ready


def test_a_check_that_fails_its_own_tests_cannot_be_approved_and_the_line_stays_not_checked(env):
    p = env
    ok("brief_read", {"folder": str(p)})
    r = ok("brief_edit", {"folder": str(p), "op": "add", "file": "criteria", "title": "Kitchen at least 8 m2",
                          "text": KITCHEN + " FAKE:check-bad"})
    lid = r["done"]["id"]
    CC.wait_recheck(p)
    pend = CC.unchecked_lines(p)[0]["pending"]
    R.run_job(J.job_dir(p, pend["job"]))
    v = ok("criteria_checks", {"folder": str(p)})["lines"][lid]
    assert v["state"] == "none" and v["pending"]["state"] == "failed"
    assert "worked samples" in v["pending"]["summary"]["words"], v
    st, r = call("criteria_check_decide", {"folder": str(p), "check": pend["id"], "decision": "approve"})
    assert st == 400 and "only a ready check" in json.dumps(r)
    assert [x["id"] for x in CC.unchecked_lines(p)] == [lid]


def test_criteria_stay_editable_while_a_job_runs_and_an_edit_only_stamps(env, monkeypatch):
    p = env
    monkeypatch.setenv(CC.AUTO_ENV, "0")
    ok("brief_read", {"folder": str(p)})
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[next(iter(JP.t2core()["briefs"]))]))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    J.confirm(p, jid)
    assert J.job_state(p, jid) in ("waiting",) + Q.RUNNING
    r = ok("brief_edit", {"folder": str(p), "op": "bold", "file": "criteria", "id": "max-corners", "index": 0, "value": "6"})
    assert r["criteria_state"]["changed"] == [{"id": "max-corners", "change": "number"}]
    CC.wait_recheck(p)
    a = CC.read_state(p)["archive"]
    assert a["state"] == "done" and a["complies"] < a["interiors"]
    assert J.job_state(p, jid) in ("waiting",) + Q.RUNNING                     # the job is not touched
    assert CC.unchecked_lines(p) == []


# --------------------------------------------------------------------------------------- 6. impossible shapes --

class _Ix:
    key = "k"

    def __init__(self, verdicts):
        self.v = verdicts

    def answer(self, brief, key):
        return {"verdict": self.v[brief["n"]]}


def test_an_option_with_an_impossible_apartment_ranks_last_with_its_count(monkeypatch):
    monkeypatch.setattr(CC, "_proof", lambda brief, files, key: {"proof": "screen, argument A", "reason": "too narrow"} if brief["n"] == 1 else None)
    apts = [{"brief": {"n": 0}, "storey": 0, "unit": "a", "type": "2r"}, {"brief": {"n": 1}, "storey": 1, "unit": "b", "type": "3r"},
            {"brief": {"n": 2}, "storey": 1, "unit": "c", "type": "3r"}]
    got = CC.impossible(apts, _Ix({0: "some", 1: "none", 2: "none"}), {})
    assert got["count"] == 1 and got["apartments"][0]["unit"] == "b" and got["apartments"][0]["reason"] == "too narrow"
    assert CC.impossible(apts, None, {})["available"] is False
    opts = [{"index": 0, "total": 0.9, "furnishable": {"impossible": {"count": 1}}},
            {"index": 1, "total": 0.2, "furnishable": {"impossible": {"count": 0}}},
            {"index": 2, "total": None},
            {"index": 3, "total": 0.5}]
    assert RK.rank(opts) == [3, 1, 2, 0]
