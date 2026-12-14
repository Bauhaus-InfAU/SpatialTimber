"""A done job that may move walls, for the tests of the architect's choice (T018, H077; STEP3.md sections 3, 6 and 7,
package W2). The job's result is written here as the runner's walls step writes it (the result contract of STEP3.md
section 3), so the tests of the proposal, the accept and "Not now" run before the walls job itself (W1) is in:

    result/walls/<letter>/walls.json      `subedit.walls_doc(from, ops)` with the agent's `why` and `apartments`
    result/walls/<letter>/proposal.json   format stc-studio-walls-proposal@1: job, option, from, changed,
                                          outline_changed, entrances_moved, apartments (rows), keys, floors, tools
    result/walls/<letter>/briefs/<apt>.json   the option's briefs (id `J2-B-F1-03`), `subedit.derive_briefs`
    result/walls/<letter>/floor<n>.png    a picture per changed floor (here a 1 x 1 pixel)
    result/plans/<apt>/<letter>.layout.json and .brief.json   a plan per apartment and option, drawn on the option's
                                          brief (`jobs_project.plan_of`), measured by the runner's own `measure`
    run.json summary.walls                {<letter>: {changed}}

The project is option 0 of the T2-core test building's export (read only) as S1 with its `export.json`; J1 is an ordinary design
job of F1-03 and F1-04 whose plans are accepted in S1; J2 is the walls job: the fake job agent's design job of F1-03
and F1-04 (started through the runner's adapter path; no real agent), its record given `walls: true` and its result
rewritten as above. Option A: F1-03 takes F1-04's west column (22 cells); option B: two columns. An option given as
None keeps today's walls (the fake's plans A stay as they are).
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import shutil
import struct
import zlib
from pathlib import Path

import pytest

from stc import config
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import subedit as SE

import jobs_project as JP

WALLS_APTS = ("F1-03", "F1-04")
TAKER = "f0-237"                  # the unit of F1-03 on floor index 0
ONE = [{"op": "take", "floor": 0, "unit": TAKER, "cells": [[-2, j] for j in range(-16, 6)]}]
TWO = [{"op": "take", "floor": 0, "unit": TAKER, "cells": [[i, j] for i in (-2, -1) for j in range(-16, 6)]}]
WHY = {"A": "F1-03 takes one column of F1-04. Its living room grows by a strip along the shared wall.",
       "B": "F1-03 takes two columns of F1-04. Its living room gets the size the architect asked for."}
REASONS = {"A": {"F1-03": "A wider living room.", "F1-04": "Gives up a strip of its bedroom, still inside its range."},
           "B": {"F1-03": "The living room the architect asked for.", "F1-04": "A smaller two-room apartment, inside its range."}}
PROPOSAL_FORMAT = "stc-studio-walls-proposal@1"


def png() -> bytes:
    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xffffffff)
    head = bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10])
    return (head + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(5))) + chunk(b"IEND", b""))


def export_doc() -> dict:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


def tool_hashes() -> dict:
    import stc_studio.subedit as _se
    import stc.floorplan.apartment_briefs as _ab
    return {"subedit": hashlib.sha256(Path(_se.__file__).read_bytes()).hexdigest(),
            "briefs": hashlib.sha256(Path(_ab.__file__).read_bytes()).hexdigest()}


@contextlib.contextmanager
def fake_env(tmp: Path):
    """The fake job agents as the agent list, a queue that runs nothing by itself (the tests call the runner)."""
    release = tmp / "release"
    release.mkdir(exist_ok=True)
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RELEASE", str(release))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        try:
            yield
        finally:
            (release / "all").write_text("go")
            q.close()


def design_job(p: Path, apts=WALLS_APTS, title: str = "A design job") -> str:
    """A done design job of the fake agent (plan A per apartment), confirmed and run here."""
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=list(apts), title=title))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    J.confirm(p, jid)
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return jid


def write_option(p: Path, jid: str, k: str, ops: list) -> dict:
    """Option `k` of walls job `jid` as the runner writes it (STEP3.md section 3): the steps applied again to the job's
    subdivision and its export, the briefs derived, `result/walls/<k>/` and the option's plans; returns proposal.json."""
    d = J.job_dir(p, jid)
    job = J.load_job(p, jid)
    frm = job["subdivision"]
    r = SE.apply(PJ.subdivision(p, frm), SE.export_of(p, frm), ops)
    assert r["problems"] == [] and r["changed"], r["problems"]
    apts_from = PJ.apartments(p, frm)
    dd = SE.derive_briefs(r["doc"], apts_from, PJ.load(p)["id"], changed=r["changed"])
    assert dd["problems"] == [], dd["problems"]
    names = [a["id"] for a in job["apartments"]]
    before = {a["id"]: a for a in apts_from}
    old = {a: PJ.outline_key(PJ.apartment_brief(p, frm, a)) for a in names}
    rows = []
    for a in names:
        x = next(y for y in r["apartments"] if y["id"] == a)
        rows.append({"id": a, "floor": x["floor"], "type": x["type"], "area_before": before[a]["area"], "area_after": x["area"],
                     "range": x["range"], "outline": dd["keys"][a] != old[a], "entrance_moved": x["entrance_moved"]})
    out = d / "result" / "walls" / k
    pr = {"format": PROPOSAL_FORMAT, "job": jid, "option": k, "from": frm, "changed": list(r["changed"]),
          "outline_changed": [x["id"] for x in rows if x["outline"]], "entrances_moved": [x["id"] for x in rows if x["entrance_moved"]],
          "apartments": rows, "keys": {a: dd["keys"][a] for a in names}, "floors": r["floors"], "tools": tool_hashes()}
    Q.dump(out / "walls.json", dict(SE.walls_doc(frm, ops), why=WHY.get(k, "The walls of this option."), apartments=REASONS.get(k, {})))
    Q.dump(out / "proposal.json", pr)
    for fl in r["floors"]:
        (out / f"floor{fl['floor'] + 1}.png").write_bytes(png())
    plans = {}
    for a in names:
        b = dict(dd["briefs"][a], id=f"{jid}-{k}-{a}")
        b.pop("message", None)
        Q.dump(out / "briefs" / f"{a}.json", b)
        Q.dump(d / "agent" / "apts" / f"{a}@{k}" / "brief.json", b)
        plan = dict(JP.plan_of(b, k), variant=f"{jid}-{k}")
        Q.dump(d / "result" / "plans" / a / f"{k}.layout.json", plan)
        Q.dump(d / "result" / "plans" / a / f"{k}.brief.json", b)
        plans[a] = [k]
    measure(d, job, plans)
    return pr


def measure(d: Path, job: dict, plans: dict) -> None:
    """The runner's own measure of the plans (`runner.measure`); the job's status stays as it was (done)."""
    st = json.loads((d / "status.json").read_bytes().decode("utf-8"))
    run = Q.load(d / "run.json") or {}
    work = {"problems": [], "steps": {}}
    Q.set_status(d, "working")                  # the runner at work again on this job (it measures only then)
    try:
        R.measure(d, job, work, plans)
    finally:
        Q.dump(d / "status.json", st)
    assert not [x for x in work["problems"] if "measures of" in x], work["problems"]
    Q.dump(d / "run.json", dict(run, problems=list(run.get("problems") or []) + work["problems"]))


def make_walls_job(p: Path, options: dict, apts=WALLS_APTS) -> str:
    """A done walls job of `apts` with `options` ({letter: steps, or None for an option keeping today's walls: only A,
    the fake's plans A}). Returns its id."""
    jid = design_job(p, apts, title="Move the wall between F1-03 and F1-04")
    d = J.job_dir(p, jid)
    job = dict(J.load_job(p, jid), walls=True)
    J.save_job(p, job)
    if options.get("A", "") is not None:                 # A moves walls: the fake's plans A on today's walls go
        for a in apts:
            for f in (d / "result" / "plans" / a).glob("A.*"):
                f.unlink()
    summary = {}
    for k, ops in sorted(options.items()):
        if ops is None:
            assert k == "A", "only option A can keep today's walls here (the fake's plans A)"
            continue
        pr = write_option(p, jid, k, ops)
        summary[k] = {"changed": pr["changed"]}
    run = Q.load(d / "run.json") or {}
    Q.dump(d / "run.json", dict(run, summary=dict(run.get("summary") or {}, walls=summary)))
    return jid


def build(folder: Path) -> dict:
    """The project of the choice tests: S1 with its export; J1 (plans of F1-03 and F1-04, both accepted in S1); comments
    on F1-03 and F1-05; J2 the walls job with option A (one column) and B (two columns). Returns {p, j1, j2}."""
    folder = Path(folder)
    p = JP.make_project(folder / "proj", JP.t2core())
    PJ.write_json(p / "subdivisions" / "S1" / "export.json", export_doc())
    with fake_env(folder):
        j1 = design_job(p, WALLS_APTS, title="First designs")
        from stc_studio import designs as DS
        DS.accept(p, [f"{j1}/{a}/A" for a in WALLS_APTS])
        j2 = make_walls_job(p, {"A": ONE, "B": TWO})
    JP.add_comment(p, "C1", "the living room is too small", apt="F1-03", design=f"{j1}/F1-03/A")
    JP.add_comment(p, "C2", "keep this one", apt="F1-05")
    return {"p": p, "j1": j1, "j2": j2}


def copy(src: Path, dst: Path) -> Path:
    shutil.copytree(src, dst)
    return dst
