"""`python -m stc_studio archive-fill` (`stc_studio/archive_fill.py`, apps/studio/docs/ARCHIVE_FILL.md): the run that
fills or adapts the archive with design agents.

The run's logic (one design per shape, several variants per shape one after the other, the bounds, the state a second
start goes on from, the report) is tested with a
scripted stand-in for the studio's side (`FakeStudio`: jobs that end as the script says, an archive that is a dict).
The studio's side itself (`archive_fill.Studio`) is tested once end to end with the repository's fake agents and the
archive stand-in: an adapt run through the studio's own job path, check and archive addition. No real agent is called
and no real archive is written.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pytest

from stc_studio import archive_fill as AF

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))


# ------------------------------------------------------------------------------------------- the scripted studio --

def row(apt, group, design=None, complies=None, candidates=0, failed=None, typ="3r", area=70.0, drawing=None):
    return {"apartment": apt, "type": typ, "area": area, "group": group, "design": design, "drawing": drawing or (design and f"d-{design}"),
            "complies": complies, "failed": failed or [], "candidates": None if complies is True else candidates, "fitting": 0}


def survey(project, rows, criteria="c1"):
    name = Path(project).name
    return {"project": str(project), "name": name, "subdivision": "S1", "criteria": criteria, "at": "t",
            "apartments": [dict(r, project=str(project), project_name=name) for r in rows]}


class FakeStudio:
    """Jobs end after `ticks` looks; `script(apartment, n)` says how the n-th task of an apartment ends: a dict with
    `runs` (costs), `complies`, `valid`, `failed`, `state`. The archive is `self.archive` {hash: entry}."""

    def __init__(self, surveys, script, ticks=1, archive=None):
        self.surveys = {s["project"]: s for s in surveys}
        self.script, self.ticks = script, ticks
        self.jobs: dict = {}            # (project, jid) -> {apt, n, start, words, state, left, settings}
        self.archive = archive if archive is not None else {}
        self.calls: list = []
        self.home = self.settings = None
        self.stopped: list = []

    def use_home(self, home, settings):
        self.home, self.settings = Path(home), Path(settings)

    def survey(self, p, log=None, variants=1):
        s = json.loads(json.dumps(self.surveys[str(p)]))
        for r in s["apartments"]:       # what the archive holds for the shape is found by a later look
            have = sum(1 for e in self.archive.values() if e["group"] == r["group"] and e["criteria"] == s["criteria"])
            if r["complies"] is not True and have:
                r["candidates"] = 1
            if variants > 1:
                r["in_archive"] = have
        return s

    def propose(self, p, item, mode, start, words):
        if start == "differ" and item["apartment"] in getattr(self, "no_designs", ()):
            raise AF.FillError(f"{item['apartment']} has no design to differ from any more")
        n = 1 + sum(1 for (pp, _), j in self.jobs.items() if pp == p and j["apt"] == item["apartment"])
        jid = f"J{len(self.jobs) + 1}"
        self.jobs[(p, jid)] = {"apt": item["apartment"], "n": n, "start": start, "words": words, "state": "proposed", "left": self.ticks,
                               "mode": mode, "item": item["key"]}
        self.calls.append(("propose", Path(p).name, item["apartment"], start))
        return jid

    def confirm(self, p, jid):
        j = self.jobs[(p, jid)]
        j["settings"] = json.loads(self.settings.read_text(encoding="utf-8"))
        j["state"] = "working"
        self.calls.append(("confirm", jid))

    def adopt(self, p):
        self.calls.append(("adopt", Path(p).name))

    def tick(self):
        for j in self.jobs.values():
            if j["state"] == "working":
                j["left"] -= 1
                if j["left"] <= 0:
                    j["state"] = (self.script(j["apt"], j["n"]) or {}).get("state", "done")

    def job_state(self, p, jid):
        return self.jobs[(p, jid)]["state"] if (p, jid) in self.jobs else "missing"

    def stop(self, p, jid):
        self.jobs[(p, jid)]["state"] = "stopped"
        self.stopped.append(jid)

    def result(self, p, jid, apt):
        j = self.jobs[(p, jid)]
        s = self.script(apt, j["n"]) or {}
        runs = [{"n": k + 1, "effort": "low", "seconds": 100.0, "cost_usd": c, "tokens": 1000, "valid": None, "target": None, "note": None,
                 "usage_stop": bool(s.get("usage_stop"))} for k, c in enumerate(s.get("runs", [1.0]))]
        costs = [r["cost_usd"] for r in runs if r["cost_usd"] is not None]
        plan = j["state"] == "done" and s.get("plan", True)
        return {"state": j["state"], "error": s.get("error"), "seconds": 100.0 * len(runs), "runs": runs, "cost_usd": sum(costs) if costs else None,
                "usage_stop": any(r["usage_stop"] for r in runs), "design": f"{jid}/{apt}/A" if plan else None}

    def judge(self, p, pid):
        jid, apt, _k = pid.split("/")
        s = self.script(apt, self.jobs[(p, jid)]["n"]) or {}
        ok = s.get("complies", True)
        return {"valid": s.get("valid", True), "target": ok, "complies": ok, "outcome": "complies" if ok else "fails",
                "failed": s.get("failed", [] if ok else [{"id": "min-room-area", "why": "R2: fail: Bedroom 'b' 12.9 m² is below 14 m²"}]),
                "furniture_score": 90.0}

    def add(self, p, pid, home, near_ok=True):
        jid, apt, _k = pid.split("/")
        j = self.jobs[(p, jid)]
        h = f"hash-{Path(p).name}-{pid}"
        if h in self.archive:
            return {"status": "exact", "hash": h, "occ_id": "o", "problems": []}
        alike = (self.script(apt, j["n"]) or {}).get("alike")
        if alike and not near_ok:       # a look-alike the caller did not tick: left out, as `add_designs` leaves it
            return {"status": "left_out", "hash": h, "occ_id": None, "problems": [], "near": "first-variant-hash", "agreement": alike}
        s = self.surveys[str(p)]
        r = next(x for x in s["apartments"] if x["apartment"] == apt)
        self.archive[h] = {"group": r["group"], "criteria": s["criteria"], "from": j["start"], "design": pid}
        self.calls.append(("add", pid, str(home)))
        return {"status": "near" if j["mode"] == "adapt" else "new", "hash": h, "occ_id": f"occ-{len(self.archive)}", "shape_id": "sh", "shape_new": True,
                "near": "base-hash" if j["mode"] == "adapt" else None, "problems": [], "facts": {"measured": 1}}

    def found(self, p, sid, apt, drawing):
        return {"found": drawing in self.archive, "complying": 1, "fitting": 1}

    def place(self, p, sid, scope, log=None):
        self.calls.append(("place", Path(p).name, scope))
        return {"run": "F2", "state": "done", "error": None, "scope": scope, "filled": 1, "empty": 0}

    def proposals(self):
        return [c for c in self.calls if c[0] == "propose"]


class Clock:
    """Time that only passes when the run sleeps."""

    def __init__(self, step=2.0):
        self.t, self.step, self.sleeps = 1000.0, step, 0

    def now(self):
        return self.t

    def sleep(self, s):
        self.sleeps += 1
        self.t += self.step
        if self.sleeps > 5000:
            raise AssertionError("the run does not end")


def home_of(tmp_path, marked=True) -> Path:
    h = tmp_path / "archive_home"
    (h / "archive").mkdir(parents=True)
    if marked:
        AF.write_json(h / AF.MARKER, {"format": AF.MARKER_FORMAT})
    return h


def start(tmp_path, studio, mode="fill", projects=None, clock=None, folder="run", **options):
    clock = clock or Clock()
    log: list = []
    run = AF.Run(tmp_path / folder, studio, log.append, sleep=clock.sleep, clock=clock.now)
    items = run.prepare(mode, projects or list(studio.surveys), tmp_path / "archive_home", options)
    return run, items, log


P1, P2, P3 = "/x/one", "/x/two", "/x/three"


def paths(tmp_path):
    return [str((tmp_path / n).resolve()) for n in ("one", "two", "three")]


# ------------------------------------------------------------------------------------------------ the worklist --

def test_one_design_per_shape_also_across_projects():
    s1 = survey(P1, [row("F1-01", "g1"), row("F2-01", "g1"),                               # the same shape on two storeys
                     row("F1-02", "g2", design="J1/F1-02/A", complies=False, failed=[{"id": "min-room-area", "why": "R2: fail: Bedroom 'd' 10.7 m² is below 14 m²"}]),
                     row("F1-03", "g3", design="J1/F1-03/A", complies=True),               # complies: nothing to do
                     row("F1-04", "g4", candidates=2),                                     # the archive has one: a Run places it
                     row("F1-05", "g5", design="J1/F1-05/A", complies=False, candidates=3)])
    s2 = survey(P2, [row("F3-02", "g1"), row("F3-03", "g2", design="J1/F3-03/A", complies=False, drawing="d-J1/F1-02/A")])
    s3 = survey(P3, [row("F1-01", "g1")], criteria="c2")                                   # the same shape under other criteria
    fill = AF.worklist("fill", [s1, s2, s3])
    assert [(Path(i["project"]).name, i["apartment"], [x["apartment"] for x in i["also"]]) for i in fill] == [
        ("one", "F1-01", ["F2-01", "F3-02"]), ("one", "F1-02", ["F3-03"]), ("three", "F1-01", [])]
    assert fill[0]["why"] == "no complying interior of this shape in the archive" and fill[0]["base"] is None
    assert fill[1]["why"] == "the interior in use does not comply and the archive has no complying one"
    assert len({i["key"] for i in fill}) == 3 and all(i["status"] == "pending" and i["tries"] == [] for i in fill)
    # adapt: every interior in use that fails, one per shape and drawing, whatever the archive holds
    adapt = AF.worklist("adapt", [s1, s2, s3])
    assert [(i["apartment"], i["base"], [x["apartment"] for x in i["also"]]) for i in adapt] == [
        ("F1-02", "J1/F1-02/A", ["F3-03"]), ("F1-05", "J1/F1-05/A", [])]
    assert adapt[0]["why"] == "the interior in use no longer complies: R2: fail: Bedroom 10.7 m² is below 14 m²"      # no room letter
    assert adapt[0]["failing"] == [{"id": "min-room-area", "why": "R2: fail: Bedroom 'd' 10.7 m² is below 14 m²"}]
    # --only and --limit
    assert [i["apartment"] for i in AF.worklist("fill", [s1, s2, s3], only=["F1-02", "three:F1-01"])] == ["F1-02", "F1-01"]
    assert [i["apartment"] for i in AF.worklist("fill", [s1, s2, s3], only=["two:F3-02"])] == ["F3-02"]
    assert len(AF.worklist("fill", [s1, s2, s3], limit=2)) == 2
    with pytest.raises(AF.FillError):
        AF.worklist("design", [s1])
    assert AF.counts(s1) == {"apartments": 6, "complying": 1, "found": 2, "open": 3}


def test_variants_one_item_per_missing_design_of_a_shape():
    s1 = survey(P1, [dict(row("F1-01", "g1"), in_archive=0), dict(row("F2-01", "g1"), in_archive=0),
                     dict(row("F1-02", "g2", design="J1/F1-02/A", complies=True), in_archive=1),      # complies in use: still one design short
                     dict(row("F1-03", "g3", candidates=2), in_archive=2),                            # the archive has two: nothing to do
                     dict(row("F1-04", "g4", candidates=4), in_archive=4)])
    s2 = survey(P2, [dict(row("F3-01", "g1"), in_archive=0)])
    items = AF.worklist("fill", [s1, s2], variants=2)
    assert [(i["apartment"], i["variant"], [x["apartment"] for x in i["also"]]) for i in items] == [
        ("F1-01", 1, ["F2-01", "F3-01"]), ("F1-01", 2, ["F2-01", "F3-01"]), ("F1-02", 2, [])]
    assert items[0]["after"] is None and items[1]["after"] == items[0]["key"] and items[2]["after"] is None and len({i["key"] for i in items}) == 3
    assert items[0]["why"] == "variant 1 of 2: the archive has 0 complying interiors of this shape"
    assert items[1]["why"] == "variant 2 of 2, after variant 1" and items[2]["why"] == "variant 2 of 2: the archive has 1 complying interior of this shape"
    assert all(i["status"] == "pending" and i["base"] is None and i["failing"] == [] for i in items)
    three = AF.worklist("fill", [s1], variants=3)
    assert [(i["apartment"], i["variant"]) for i in three] == [("F1-01", 1), ("F1-01", 2), ("F1-01", 3), ("F1-02", 2), ("F1-02", 3), ("F1-03", 3)]
    assert three[2]["after"] == three[1]["key"] and three[4]["after"] == three[3]["key"]
    assert [(i["apartment"], i["variant"]) for i in AF.worklist("fill", [s1, s2], only=["F1-02"], variants=2)] == [("F1-02", 2)]
    # without --variants the worklist is as before: what has no complying interior anywhere, one design
    assert [i["apartment"] for i in AF.worklist("fill", [s1, s2])] == ["F1-01"] and "variant" not in AF.worklist("fill", [s1, s2])[0]
    # the words of a later variant ask for another plan; shown the apartment's designs only when the task starts from them
    w = AF.words_for(dict(items[1], type="3r", area=70.0), "fill", None, "differ")
    assert w["summary"].startswith("Design another interior for apartment F1-01, a 3r of 70.0 m²: variant 2. The archive holds 1 complying interior of this shape already")
    assert "It must differ clearly from the interiors of this shape that exist (your brief lists the existing designs of this apartment): another place" in w["instructions"]
    assert "is refused." in w["instructions"] and "your brief lists" not in AF.words_for(items[1], "fill", None, "new")["instructions"]
    assert "differ clearly" not in AF.words_for(items[0], "fill", None)["instructions"]
    # the sizes of the criteria in numbers (2026-12-18): the rooms alone under the maximum, the loggia up to its largest size
    plain = AF.words_for(items[0], "fill", None)["instructions"]
    assert "only the rooms and the storage room press on the maximum" in plain and "make the loggia larger" not in plain
    assert "In numbers" not in plain and AF.limit_words(None) == "" and AF.limit_words({}) == ""
    four = AF.words_for(items[0], "fill", None, "new", {"rooms": 4, "area_min": 35.0, "area_max": 90.0, "loggia_max": 6.25})["instructions"]
    assert "In numbers, for this apartment of 4 rooms: the floor inside the walls of all rooms and the storage room together, without the loggia, is at most 90 m²" in four
    assert "With half the loggia the sum is at least 35 m²." in four
    assert "The loggia of this apartment has at most 6.25 m² (the line Largest loggia; 16 squares of the 0.625 m grid): draw it 3 by 4 squares (4.69 m²), or 4 by 4 (6.25 m²)" in four
    two = AF.limit_words({"rooms": 2, "loggia_max": 5.0})
    assert two == (" The loggia of this apartment has at most 5 m² (the line Largest loggia; 12 squares of the 0.625 m grid): draw it 3 by 4 "
                   "squares (4.69 m²), never larger.")
    assert "at most 40 m²" in AF.limit_words({"rooms": 1, "area_max": 40.0}) and "apartment of 1 room:" in AF.limit_words({"rooms": 1, "area_max": 40.0})


def test_a_later_variant_waits_for_the_one_before_and_a_look_alike_is_not_taken(tmp_path):
    p1, _, _ = paths(tmp_path)
    home_of(tmp_path)

    def script(apt, n):
        if apt == "F1-01":                                  # variant 1 at once; the first try at variant 2 looks like it, the second differs
            return {"runs": [1.0], "alike": 0.91} if n == 2 else {"runs": [1.0]}
        if apt == "F1-02":                                  # variant 1 never complies
            return {"runs": [1.0], "complies": False}
        return {"runs": [1.0]}                              # F1-03: one in the archive already, variant 2 at once

    archive = {"old": {"group": "g3", "criteria": "c1", "from": "new", "design": "J0/F1-03/A"}}
    st = FakeStudio([survey(p1, [row("F1-01", "g1"), row("F1-02", "g2"), row("F1-03", "g3")])], script, archive=archive)
    st.no_designs = ("F1-03",)                              # the archive's interior of g3 came from another project
    run, items, log = start(tmp_path, st, agents=3, max_attempts=3, max_usd=50.0, max_min=120.0, variants=2)
    assert [(i["apartment"], i["variant"]) for i in items] == [("F1-01", 1), ("F1-01", 2), ("F1-02", 1), ("F1-02", 2), ("F1-03", 2)]
    assert run.state["options"]["variants"] == 2
    run.work()
    run.prove()
    rep = run.write_report()
    by = {(r["apartment"], r["variant"]): r for r in rep["shapes"]}
    # the first variants and the lone second one start together; F1-01's second only when its first is in the archive
    assert [(c[2], c[3]) for c in st.proposals()][:3] == [("F1-01", "new"), ("F1-02", "new"), ("F1-03", "new")]
    assert [(c[2], c[3]) for c in st.proposals() if c[2] == "F1-01"] == [("F1-01", "new"), ("F1-01", "differ"), ("F1-01", "differ")]
    assert by[("F1-01", 1)]["verdict"] == "added" and by[("F1-01", 2)]["verdict"] == "added" and by[("F1-01", 2)]["attempts"] == 2
    v2 = next(i for i in run.state["items"] if i["apartment"] == "F1-01" and i["variant"] == 2)
    assert v2["tries"][0]["why"] == "complies, but is no new variant: it looks like the archive's first-varian (91 % of its floor alike)"
    assert v2["tries"][0]["failed"] == [{"id": "variant", "why": "the design looks like an existing interior of this shape (91 % of its floor has the "
                                                                "same room type); a variant must differ clearly"}]
    # its next task is told so, and is shown the apartment's designs again
    again = st.jobs[(p1, v2["tries"][1]["job"])]
    assert again["start"] == "differ" and "An earlier design of this run failed these checks: the design looks like an existing interior" in again["words"]["instructions"]
    # a first variant that was not made: its second is not tried
    assert by[("F1-02", 1)]["verdict"] == "open" and by[("F1-02", 1)]["attempts"] == 3
    assert by[("F1-02", 2)]["verdict"] == "open" and by[("F1-02", 2)]["attempts"] == 0 and by[("F1-02", 2)]["reason"] == "not tried: variant 1 of this shape was not made"
    # a second variant of a shape whose first came from elsewhere: nothing to show, so a new design
    assert by[("F1-03", 2)]["verdict"] == "added" and st.jobs[(p1, by[("F1-03", 2)]["tasks"][0])]["start"] == "new"
    assert len([e for e in st.archive.values() if e["group"] == "g1"]) == 2 and len(st.archive) == 4
    t = rep["totals"]
    assert (t["shapes"], t["added"], t["open"], t["agent_runs"]) == (5, 3, 2, 7)
    text = (tmp_path / "run" / "report.txt").read_text(encoding="utf-8")
    assert "variant 2: added as hash-one-J" in text and "variant 2: open: not tried: variant 1 of this shape was not made" in text


# ---------------------------------------------------------------------------------------------------- one run --

def test_a_run_designs_judges_adds_looks_again_and_reports(tmp_path):
    p1, p2, _ = paths(tmp_path)
    home_of(tmp_path)

    def script(apt, n):
        if apt == "F1-01":
            return {"runs": [1.25]}                                       # complies at once
        if apt == "F1-02":
            return {"runs": [0.5], "complies": False} if n == 1 else {"runs": [0.75]}   # the second task complies
        return {"runs": [None, 2.0], "complies": False}                   # F1-03: two runs in one task, one without a cost

    st = FakeStudio([survey(p1, [row("F1-01", "g1", typ="4r", area=94.2), row("F2-01", "g1"), row("F1-02", "g2"), row("F1-03", "g3"),
                                 row("F1-09", "g9", design="J0/F1-09/A", complies=True)]),
                     survey(p2, [row("F3-01", "g1")])], script)
    run, items, log = start(tmp_path, st, agents=2, max_attempts=2, max_usd=50.0, max_min=60.0, place=True)
    assert [i["apartment"] for i in items] == ["F1-01", "F1-02", "F1-03"] and (tmp_path / "run" / AF.STATE).is_file()
    run.work()
    run.prove()
    rep = run.write_report()
    # one task per shape at a time, never more than the agents allow; F1-02 got its second task, F1-03 no third run
    assert [c[2] for c in st.proposals()] == ["F1-01", "F1-02", "F1-03", "F1-02"]
    by = {r["apartment"]: r for r in rep["shapes"]}
    assert by["F1-01"]["verdict"] == "added" and by["F1-01"]["also"] == ["F2-01", "two F3-01"] and by["F1-01"]["attempts"] == 1
    assert by["F1-01"]["archive_id"] == f"hash-one-J1/F1-01/A" and by["F1-01"]["found_again"] is True and by["F1-01"]["cost_usd"] == 1.25
    assert (by["F1-01"]["type"], by["F1-01"]["area"], by["F1-01"]["seconds"], by["F1-01"]["occurrence"]) == ("4r", 94.2, 100.0, "occ-1")
    assert by["F1-02"]["verdict"] == "added" and by["F1-02"]["attempts"] == 2 and by["F1-02"]["tasks"] == ["J2", "J4"] and by["F1-02"]["cost_usd"] == 1.25
    assert by["F1-03"]["verdict"] == "open" and by["F1-03"]["attempts"] == 2 and by["F1-03"]["cost_unrecorded_runs"] == 1
    assert by["F1-03"]["reason"] == "valid, but does not comply: R2: fail: Bedroom 12.9 m² is below 14 m²; tried 2 of at most 2 times"
    assert rep["open"] == [{"project": "one", "apartment": "F1-03", "why": by["F1-03"]["reason"]}]
    t = rep["totals"]
    assert (t["shapes"], t["apartments"], t["added"], t["open"], t["not_ended"], t["agent_runs"], t["found_again"]) == (3, 5, 2, 1, 0, 5, 2)
    assert t["cost_usd_recorded"] == 4.5 and t["cost_usd_assumed_for_unrecorded_runs"] == 1.125      # the mean of the recorded runs
    # the second task of a shape names what the first one failed; a new design never starts from another
    second = st.jobs[(p1, "J4")]
    assert second["start"] == "new" and "An earlier design of this run failed these checks: R2: fail: Bedroom 12.9 m² is below 14 m²." in second["words"]["instructions"]
    assert "a 4r of 94.2 m²" in st.jobs[(p1, "J1")]["words"]["summary"]
    # the settings of each task are the run's own file: a retry inside the task only while attempts are left
    assert st.jobs[(p1, "J1")]["settings"] == {"design.parallel": 1, "design.first_min": 8.0, "design.retry_min": 15.0, "design.retries": 1,
                                               "design.max_checks": 5,
                                               "effort.design": "low", "effort.design_retry": "medium"}
    assert second["settings"]["design.retries"] == 0 and st.settings == tmp_path / "run" / AF.SETTINGS
    # the check limit of a designer run is the run's option (`--design-checks`); a state of before the option keeps 5
    assert run.opts["design_checks"] == 5
    run.opts["design_checks"] = 15
    assert run.settings_for(run.state["items"][0])["design.max_checks"] == 15
    del run.opts["design_checks"]
    assert run.settings_for(run.state["items"][0])["design.max_checks"] == 5
    run.opts["design_checks"] = 5
    # only the archive home given is written, and the projects were read again after the studio's own fill
    assert {c[2] for c in st.calls if c[0] == "add"} == {str(tmp_path / "archive_home")}
    assert [c for c in st.calls if c[0] == "place"] == [("place", "one", "empty"), ("place", "two", "empty")]
    assert rep["projects"]["one"]["before"] == {"apartments": 5, "complying": 1, "found": 0, "open": 4}
    assert rep["projects"]["one"]["after"] == {"apartments": 5, "complying": 1, "found": 3, "open": 1}
    assert rep["projects"]["two"]["after"]["found"] == 1 and rep["projects"]["one"]["placed"]["filled"] == 1
    # the two files of the report
    assert json.loads((tmp_path / "run" / "report.json").read_text(encoding="utf-8")) == rep and rep["format"] == AF.REPORT_FORMAT
    text = (tmp_path / "run" / "report.txt").read_text(encoding="utf-8")
    assert "3 shapes (5 apartments): 2 added, 0 in the archive already, 1 open, 0 not ended" in text
    assert "added as hash-one-J1/, found again" in text and "also for F2-01, two F3-01" in text and "4.50 USD recorded" in text
    assert "one: before 1 of 5 with a complying interior in use, 0 more the archive can serve, 4 open; after 1 of 5 in use, 3 more" in text
    assert str(tmp_path) not in json.dumps(rep["shapes"]) and rep["archive_home"] == "archive_home"


def test_the_cost_ceiling_starts_nothing_it_cannot_pay(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    st = FakeStudio([survey(p1, [row(f"F1-0{k}", f"g{k}") for k in range(1, 5)])], lambda apt, n: {"runs": [2.5], "complies": False})
    run, items, log = start(tmp_path, st, agents=3, max_attempts=4, max_usd=6.0, est_usd=2.0)
    run.work()
    # 2 USD assumed per run: three would be 6 (allowed), but after the first two ended at 2.5 each a further one would
    # pass the ceiling; nothing is started on the hope that it is cheaper
    assert len(st.proposals()) == 3 and run.spent()["recorded"] == 7.5
    rep = run.report()
    assert [r["verdict"] for r in rep["shapes"]] == ["open"] * 4
    assert rep["shapes"][3]["attempts"] == 0 and rep["shapes"][3]["reason"] == "not tried: the cost ceiling of 6 USD (7.50 USD spent)"
    assert rep["shapes"][0]["reason"].endswith("the cost ceiling of 6 USD (7.50 USD spent)") and rep["totals"]["agent_runs"] == 3


def test_a_shape_is_tried_at_most_n_times_and_never_looped(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    st = FakeStudio([survey(p1, [row("F1-01", "g1"), row("F1-02", "g2")])],
                    lambda apt, n: {"runs": [0.1], "plan": False, "state": "failed", "error": "no designer handed in a plan"})
    run, items, log = start(tmp_path, st, max_attempts=3, max_usd=100.0)
    run.work()
    assert [c[2] for c in st.proposals()].count("F1-01") == 3 and len(st.proposals()) == 6
    r = run.report()["shapes"][0]
    assert r["verdict"] == "open" and r["reason"] == "no designer handed in a plan; tried 3 of at most 3 times" and r["archive_id"] is None
    assert st.archive == {}


def test_the_time_ceiling_stops_what_runs(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    st = FakeStudio([survey(p1, [row("F1-01", "g1"), row("F1-02", "g2"), row("F1-03", "g3")])], lambda apt, n: {"runs": [None]}, ticks=10 ** 9)
    clock = Clock(step=30.0)
    run, items, log = start(tmp_path, st, clock=clock, agents=2, max_min=10.0, max_usd=100.0)
    run.work()
    assert sorted(st.stopped) == ["J1", "J2"] and len(st.proposals()) == 2          # the third was never started
    rep = run.report()
    assert [r["verdict"] for r in rep["shapes"]] == ["open"] * 3
    assert rep["shapes"][0]["reason"] == "the task ended stopped; the time ceiling of 10 minutes"
    assert rep["shapes"][2]["reason"] == "not tried: the time ceiling of 10 minutes"
    assert 10.0 <= rep["totals"]["wall_minutes"] <= 11.5
    # the time is the whole run's: a second start has none left and starts nothing
    run2 = AF.Run(tmp_path / "run", st, log.append, sleep=clock.sleep, clock=clock.now)
    run2.prepare("fill", [p1], tmp_path / "archive_home", {})
    run2.work()
    assert len(st.proposals()) == 2
    # the limits of a task are cut to the time the run has left
    st3 = FakeStudio([survey(p1, [row("F1-01", "g1")])], lambda apt, n: {"runs": [1.0]})
    run3, _, _ = start(tmp_path, st3, folder="run3", max_min=12.0, first_min=8.0, retry_min=15.0)
    run3.work()
    assert st3.jobs[(p1, "J1")]["settings"]["design.first_min"] == 8.0 and st3.jobs[(p1, "J1")]["settings"]["design.retries"] == 0
    st4 = FakeStudio([survey(p1, [row("F1-01", "g1")])], lambda apt, n: {"runs": [1.0]})
    run4, _, _ = start(tmp_path, st4, folder="run4", max_min=20.0, first_min=8.0, retry_min=15.0)
    run4.work()
    assert st4.jobs[(p1, "J1")]["settings"]["design.retry_min"] == 9.0 and st4.jobs[(p1, "J1")]["settings"]["design.retries"] == 1


def test_a_usage_stop_ends_the_run(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    st = FakeStudio([survey(p1, [row("F1-01", "g1"), row("F1-02", "g2")])],
                    lambda apt, n: {"runs": [None], "plan": False, "state": "failed", "usage_stop": True, "error": "usage limit"})
    run, items, log = start(tmp_path, st, agents=1, max_usd=100.0)
    run.work()
    rep = run.report()
    assert len(st.proposals()) == 1 and rep["halt"] == "an agent stopped on a usage or credit limit"
    assert rep["shapes"][1]["reason"] == "not tried: an agent stopped on a usage or credit limit"
    assert "Stopped early: an agent stopped on a usage or credit limit" in AF.report_text(rep)


def test_a_second_start_goes_on(tmp_path):
    (p1, p2, _), _ = paths(tmp_path), home_of(tmp_path)
    surveys = [survey(p1, [row("F1-01", "g1"), row("F1-02", "g2"), row("F1-03", "g3")])]
    st = FakeStudio(surveys, lambda apt, n: {"runs": [1.0]}, ticks=50)
    clock = Clock()

    def sleep(s):
        clock.sleep(s)
        if clock.sleeps == 2:
            st.jobs[(p1, "J1")]["left"] = 0                 # F1-01 ends first
        if clock.sleeps == 4:
            raise KeyboardInterrupt
    log: list = []
    run = AF.Run(tmp_path / "run", st, log.append, sleep=sleep, clock=clock.now)
    run.prepare("fill", [p1], tmp_path / "archive_home", {"agents": 2, "max_usd": 100.0})
    with pytest.raises(KeyboardInterrupt):
        run.work()
    state = json.loads((tmp_path / "run" / AF.STATE).read_text(encoding="utf-8"))
    assert [i["status"] for i in state["items"]] == ["done", "running", "running"] and state["items"][0]["verdict"] == "added"
    assert state["elapsed_s"] > 0 and state["starts"][0]["ended"] and len(st.proposals()) == 3
    for j in st.jobs.values():                              # the runners went on while the command was gone
        j["state"] = "done" if j["state"] == "working" else j["state"]
    # the same folder again: the state is taken up, the running tasks' results are taken, nothing is designed twice
    run2 = AF.Run(tmp_path / "run", st, log.append, sleep=clock.sleep, clock=clock.now)
    items = run2.prepare("fill", [p1], tmp_path / "archive_home", {"max_usd": 90.0})
    assert [i["status"] for i in items] == ["done", "running", "running"] and run2.opts["max_usd"] == 90.0 and run2.opts["agents"] == 2
    run2.work()
    run2.prove()
    assert len(st.proposals()) == 3 and ("adopt", "one") in st.calls
    rep = run2.write_report()
    assert [r["verdict"] for r in rep["shapes"]] == ["added"] * 3 and len(st.archive) == 3 and len(rep["starts"]) == 2
    assert rep["totals"]["wall_minutes"] == round(run2.state["elapsed_s"] / 60.0, 1)
    # a third start has nothing to do; other projects, another mode or another home in the same folder are refused
    ended = run2.state["finished"]
    run2.state["finished"] = "then"
    run2.save()
    run3 = AF.Run(tmp_path / "run", st, log.append, sleep=clock.sleep, clock=clock.now)
    run3.prepare("fill", [p1], tmp_path / "archive_home", {})
    run3.work()
    run3.prove()
    assert len(st.proposals()) == 3 and ended and run3.state["finished"] == "then" and len(st.archive) == 3
    for mode, projects, home in (("adapt", [p1], "archive_home"), ("fill", [p2], "archive_home"), ("fill", [p1], "other_home")):
        with pytest.raises(AF.FillError, match="another --run folder"):
            AF.Run(tmp_path / "run", st, log.append).prepare(mode, projects, tmp_path / home, {})


def test_a_task_proposed_but_not_started_is_started_by_the_next_start(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    st = FakeStudio([survey(p1, [row("F1-01", "g1")])], lambda apt, n: {"runs": [1.0]})
    boom = {"on": True}
    confirm = st.confirm

    def failing(p, jid):
        if boom["on"]:
            raise KeyboardInterrupt
        confirm(p, jid)
    st.confirm = failing
    run, items, log = start(tmp_path, st, max_usd=100.0)
    with pytest.raises(KeyboardInterrupt):
        run.work()
    assert json.loads((tmp_path / "run" / AF.STATE).read_text(encoding="utf-8"))["items"][0]["status"] == "proposed"
    boom["on"] = False
    run2 = AF.Run(tmp_path / "run", st, log.append, sleep=Clock().sleep, clock=Clock().now)
    run2.prepare("fill", [p1], tmp_path / "archive_home", {})
    run2.work()
    assert len(st.proposals()) == 1 and run2.report()["shapes"][0]["verdict"] == "added"


# -------------------------------------------------------------------------------------------------------- adapt --

def test_adapt_starts_from_the_interior_in_use_and_adds_a_new_entry(tmp_path):
    (p1, _, _), _ = paths(tmp_path), home_of(tmp_path)
    fails = [{"id": "programme-rooms", "why": "R1: fail: a WC is missing (the table Room types in a 4-room apartment)"},
             {"id": "min-room-area", "why": "R2: fail: Children's room 'c' 9.93 m² is below 10 m²"}]
    base = {"group": "g1", "criteria": "old", "from": None, "design": "the original"}
    archive = {"base-hash": dict(base)}

    def script(apt, n):
        if apt == "F1-01":
            return {"runs": [0.4]}
        return {"runs": [0.4], "complies": False, "valid": n == 1} if n < 3 else {"runs": [0.4]}

    st = FakeStudio([survey(p1, [row("F1-01", "g1", design="J1/F1-01/A", complies=False, failed=fails, typ="4r", area=96.9),
                                 row("F1-02", "g2", design="J1/F1-02/A", complies=False, failed=fails[1:]),
                                 row("F1-03", "g3"), row("F1-04", "g4", design="J1/F1-04/A", complies=True)])], script, archive=archive)
    run, items, log = start(tmp_path, st, mode="adapt", max_attempts=3, max_usd=100.0, place=True)
    assert [(i["apartment"], i["base"]) for i in items] == [("F1-01", "J1/F1-01/A"), ("F1-02", "J1/F1-02/A")]      # the empty F1-03 is fill's
    run.work()
    run.prove()
    rep = run.write_report()
    j1 = st.jobs[(p1, "J1")]
    assert j1["start"] == "accepted" and j1["mode"] == "adapt" and j1["words"]["title"] == "Archive adapt: F1-01 (4r)"
    assert ("- R1: fail: a WC is missing (the table Room types in a 4-room apartment) (programme-rooms)\n"
            "- R2: fail: Children's room 9.93 m² is below 10 m² (min-room-area)") in j1["words"]["instructions"]
    assert j1["settings"] == {"adapt.fast": True, "adapt.limit_min": 8.0, "adapt.repair_rounds": 1, "adapt.max_checks": 9, "effort.design": "medium"}
    # the archive only grew: the entry the interior came from is as it was, the changed design is a new one linked to it
    assert archive["base-hash"] == base and len(archive) == 3
    by = {r["apartment"]: r for r in rep["shapes"]}
    assert by["F1-01"]["verdict"] == "added" and by["F1-01"]["archive_id"] != "base-hash" and by["F1-01"]["archive_status"] == "near"
    assert by["F1-01"]["reason"] == "looks like the archive's base-hash, added with that link" and by["F1-01"]["base"] == "J1/F1-01/A"
    # F1-02: the second task goes on from the first one's valid plan, and so does the third, because the second one's
    # plan was not valid (the last valid step of the run, never a broken one); in adapt mode an attempt is a task
    assert [st.jobs[(p1, j)]["start"] for j in by["F1-02"]["tasks"]] == ["accepted", "J2/F1-02/A", "J2/F1-02/A"]
    assert by["F1-02"]["attempts"] == 3 and by["F1-02"]["verdict"] == "added"
    assert "Bedroom 12.9 m² is below 14 m²" in st.jobs[(p1, by["F1-02"]["tasks"][1])]["words"]["instructions"]      # the last check's failures
    assert ("place", "one", "unlocked") in st.calls


# ------------------------------------------------------------------------------------------- the archive home --

def test_only_a_marked_copy_is_written(tmp_path, monkeypatch):
    with pytest.raises(AF.FillError, match="give the archive home"):
        AF.check_archive_home(None)
    with pytest.raises(AF.FillError, match="no archive home"):
        AF.check_archive_home(tmp_path)
    plain = tmp_path / "plain"
    (plain / "archive").mkdir(parents=True)
    with pytest.raises(AF.FillError, match="does not say it is a copy"):
        AF.check_archive_home(plain)
    assert AF.check_archive_home(plain, write_real=True) == plain.resolve()
    # the repository's own archive is refused even when somebody marked it
    real = tmp_path / "hub" / "archive"
    (real / "archive").mkdir(parents=True)
    AF.write_json(real / AF.MARKER, {"format": AF.MARKER_FORMAT})
    monkeypatch.setattr(AF, "repository_archives", lambda: [real.resolve()])
    with pytest.raises(AF.FillError, match="is the real archive"):
        AF.check_archive_home(real)
    assert AF.check_archive_home(real, write_real=True) == real.resolve()
    # a copy made by the command is taken
    (plain / "archive" / "tables").mkdir()
    (plain / "archive" / "tables" / "x.jsonl").write_bytes(b"{}\n")
    r = AF.copy_home(plain, tmp_path / "copy")
    doc = json.loads((tmp_path / "copy" / AF.MARKER).read_text(encoding="utf-8"))
    assert doc["format"] == AF.MARKER_FORMAT and doc["from"] == "plain" and r["bytes"] == 3 and str(tmp_path) not in json.dumps(doc)
    assert (tmp_path / "copy" / "archive" / "tables" / "x.jsonl").read_bytes() == b"{}\n"
    assert AF.check_archive_home(tmp_path / "copy") == (tmp_path / "copy").resolve()
    for src, dst in ((plain, tmp_path / "copy"), (tmp_path, tmp_path / "c2"), (plain, real), (plain, plain / "inner")):
        with pytest.raises(AF.FillError):
            AF.copy_home(src, dst)


def test_the_repository_archive_is_known_also_from_a_worktree():
    got = AF.repository_archives()
    assert got and all(p.name == "archive" for p in got)
    assert all((p.parent / "setup" / "repos.lock.json").is_file() or (p.parent / ".git").exists() for p in got)


def args(what, **kw):
    ap = argparse.ArgumentParser()
    AF.add_arguments(ap)
    argv = [what]
    for k, v in kw.items():
        flag = "--" + k.replace("_", "-")
        for x in (v if isinstance(v, list) else [v]):
            argv += [flag] if x is True else [flag, str(x)]
    return ap.parse_args(argv)


def test_the_command_refuses_in_words_and_lists_in_a_dry_run(tmp_path, capsys):
    p1 = tmp_path / "one"
    p1.mkdir()
    (p1 / "project.json").write_text("{}", encoding="utf-8")
    plain = tmp_path / "plain"
    (plain / "archive").mkdir(parents=True)
    st = FakeStudio([survey(str(p1.resolve()), [row("F1-01", "g1", typ="5r", area=106.5), row("F2-01", "g1"), row("F1-02", "g2", design="J1/F1-02/A", complies=True)])],
                    lambda apt, n: {})
    out: list = []
    assert AF.main(args("fill", project=str(p1), archive_home=str(plain), run=str(tmp_path / "r")), st, out.append) == 2
    assert "does not say it is a copy" in capsys.readouterr().err and st.calls == [] and not (tmp_path / "r").exists()
    for bad, word in ((dict(archive_home=str(plain), run=str(tmp_path / "r")), "at least one project"),
                      (dict(project=str(tmp_path / "none"), archive_home=str(plain), run=str(tmp_path / "r")), "holds no studio project"),
                      (dict(project=str(p1), archive_home=str(plain)), "the run's own folder"),
                      (dict(project=str(p1), run=str(tmp_path / "r")), "give the archive home"),
                      (dict(project=str(p1), archive_home=str(plain), run=str(tmp_path / "r"), write_real_archive=True, agents=40), "between 1 and 12"),
                      (dict(project=str(p1), archive_home=str(plain), run=str(tmp_path / "r"), write_real_archive=True, variants=7), "--variants must be between 1 and 6"),
                      (dict(project=str(p1), archive_home=str(plain), run=str(tmp_path / "r"), write_real_archive=True, design_checks=2), "--design-checks must be between 3 and 24"),
                      (dict(project=str(p1), archive_home=str(plain), run=str(tmp_path / "r"), write_real_archive=True, variants=0), "--variants must be between 1 and 6")):
        assert AF.main(args("fill", **bad), st, out.append) == 2
        assert word in capsys.readouterr().err
    assert AF.main(args("copy"), st, out.append) == 2 and AF.main(args("report", run=str(tmp_path / "r")), st, out.append) == 2
    capsys.readouterr()
    # a dry run on a marked copy lists the shapes and writes nothing
    home = home_of(tmp_path)
    assert AF.main(args("fill", project=str(p1), archive_home=str(home), run=str(tmp_path / "r"), dry_run=True, max_usd=25, max_min=90), st, out.append) == 0
    text = "\n".join(out)
    assert "1 shapes would be designed (2 apartments), at most 2 attempts each, 3 agents at once, within 25 USD and 90 minutes:" in text
    assert "F1-01     5r     106.5  also F2-01; no complying interior of this shape in the archive" in text
    assert "one: 1 of 3 with a complying interior in use, 0 more the archive can serve, 2 open" in text
    assert st.proposals() == [] and not (tmp_path / "r").exists()
    # the run itself, then the report again and a stop with nothing running
    st.script = lambda apt, n: {"runs": [1.0]}
    assert AF.main(args("fill", project=str(p1), archive_home=str(home), run=str(tmp_path / "r"), max_usd=25), st, out.append) == 0
    assert (tmp_path / "r" / "report.txt").is_file() and "1 added" in out[-1]
    assert AF.main(args("fill", project=str(p1), archive_home=str(home), run=str(tmp_path / "r"), dry_run=True), st, out.append) == 2
    assert AF.main(args("report", run=str(tmp_path / "r")), st, out.append) == 0 and "1 added" in out[-1]
    assert AF.main(args("stop", run=str(tmp_path / "r")), st, out.append) == 0 and out[-1].startswith("0 running tasks")


# ----------------------------------------------------------------- the studio's side, with the fake agents --

def test_an_adapt_run_through_the_studios_own_job_path(tmp_path, monkeypatch):
    """`archive_fill.Studio` end to end: the project's interior in use (the job tests' two-room plan, which fails the
    check) is found as no longer complying, the fast adapt task runs through `jobs` and the runner with the fake adapt
    agent, its plan is judged by the studio's check, added through the archive side (the stand-in) and the archive's
    entries of before are as they were."""
    import archive_env as AE
    import archive_standin as AS
    import jobs_project as JP
    from stc_studio import archive_add as AA
    from stc_studio import designs as DS
    from stc_studio import jobs as J
    from stc_studio import queue as Q
    from stc_studio import runner as R

    apt = "F2-02"
    fake = Path(__file__).with_name("studio_fakes") / "fake_adapt_agent.py"
    home = tmp_path / "archive_home"
    (home / "archive").mkdir(parents=True)
    AF.write_json(home / AF.MARKER, {"format": AF.MARKER_FORMAT})
    from stc_studio import reuse as RU
    real_engine = RU.engine
    AE.install(monkeypatch, home)
    monkeypatch.setattr(RU, "engine", real_engine)      # the Run's look for interiors is the real one, on an archive with no drawing
    monkeypatch.setenv("STC_HOME", str(home))
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "none.json"))
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", JP.t2core())
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[apt], instructions="Draw it."))
    assert probs == [], probs
    j1 = J.add_proposal(p, d, 1)
    J.confirm(p, j1)
    assert R.run_job(J.job_dir(p, j1))["state"] == "done"
    base = f"{j1}/{apt}/A"
    DS.accept(p, proposals=[base])
    (r0,) = AS.add_designs(home, [AA.item(p, base)], [], "2026-12-17T10:00:00")      # the interior in use is in the archive
    assert r0["status"] == "new", r0
    before = {f.relative_to(home).as_posix(): f.read_bytes() for f in AS.store(home).rglob("*") if f.is_file()}
    # the agent list of the adapt fake, flagged for the fast adapt task
    doc = json.loads((tmp_path / "job_agents.json").read_text(encoding="utf-8"))
    cc = doc["agents"]["claude-code"]
    cc["argv"] = [str(fake) if x == str(JP.FAKE) else x for x in cc["argv"]]
    cc["fast_adapt"] = True
    cc["efforts"] = ["low", "medium", "high"]
    (tmp_path / "adapt_agents.json").write_text(json.dumps(doc), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(tmp_path / "adapt_agents.json"))

    class Inline(AF.Studio):
        """The studio's side as it is; a confirmed job is run here, to its end, instead of by the queue's runner process."""

        def confirm(self, p_, jid):
            super().confirm(p_, jid)
            R.run_job(J.job_dir(p_, jid))

    log: list = []
    run = AF.Run(tmp_path / "run", Inline(), log.append, sleep=lambda s: None)
    items = run.prepare("adapt", [p], AF.check_archive_home(home), {"only": [apt], "max_usd": 5.0, "max_min": 30.0, "adapt_min": 6.0})
    assert [(i["apartment"], i["base"], i["status"]) for i in items] == [(apt, base, "pending")], items
    assert items[0]["failing"] and "no longer complies" in items[0]["why"]
    run.work()
    run.prove()
    rep = run.write_report()
    (r,) = rep["shapes"]
    j2 = r["tasks"][0]
    job = J.load_job(p, j2)
    # the studio's own job, from the interior in use, with the run's limits and the failing checks as the request
    assert job["kind"] == "design" and job["apartments"][0]["start"] == "accepted" and job["apartments"][0]["base"]
    assert job["adapt_fast"]["limit_min"] == 6.0 and job["agent"]["effort"] == "medium" and job["limits"]["agent_min"] == 6.0
    assert "Change the plan so that it passes these checks" in job["instructions"] and items[0]["failing"][0]["id"] in job["instructions"]
    assert J.job_state(p, j2) == "done" and r["attempts"] == 1 and r["agent_runs"] >= 1
    t = run.state["items"][0]["tries"][0]
    assert t["design"] == f"{j2}/{apt}/A" and t["valid"] is True, t
    assert json.loads((tmp_path / "run" / AF.SETTINGS).read_text(encoding="utf-8"))["adapt.limit_min"] == 6.0
    after = {f.relative_to(home).as_posix(): f.read_bytes() for f in AS.store(home).rglob("*") if f.is_file()}
    assert all(after[k].startswith(v) for k, v in before.items()), "an entry of before was changed"
    # the fake's plan complies under the project's criteria: added as a new entry, beside the one it started from
    assert t["complies"] is True and t["failed"] == [], t
    assert r["verdict"] == "added" and r["archive_id"] and r["archive_id"] != r0["hash"], r
    assert r["design"] == f"{j2}/{apt}/A" and after != before
    # the archive side is the stand-in here, which the real look for interiors does not read: `found_again` is false
    # (the pilot run of docs/ARCHIVE_FILL.md shows it true on a real archive); the project's own new design is found
    assert r["found_again"] is False
    assert rep["projects"]["p1"]["before"]["found"] == 0 and rep["projects"]["p1"]["after"]["found"] == 1
    assert rep["projects"]["p1"]["before"]["apartments"] == rep["projects"]["p1"]["after"]["apartments"] > 1
    assert not list((Path(AE.ROOT) / "archive").glob(AF.MARKER))
    q.close()
