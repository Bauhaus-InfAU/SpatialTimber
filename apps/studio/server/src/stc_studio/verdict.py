"""One verdict of a plan: what the tools' check says with what the studio judges beside it.

`tools.check_plan` judges the design rules, the gate (TARGET) and the criteria lines its own table knows. Whether an
interior complies is decided by `stc.floorplan.compliance.Judge` (the compliance table, the candidates of a run, the mark
on the plan), which also fails a plan for a zone that misses its row (a loggia too shallow, a storage room too small),
for a line of `stc.floorplan.extra_checks` (the living area, the largest loggia, a walk-through bedroom, ...) and for an
approved project check. `check` gives the check's document with that verdict in it, from the one measurement the caller
has made already, so an agent's `tools/try.py`, the edit card, a job's check file and the Performance panel never call a
plan "valid, target met" that the studio then marks as not complying:

- `valid`: the design rules, as the judge has them (None: not judged);
- `target`: true only when the judge says the plan complies (the gate met and no line failed);
- `studio`: {outcome, complies, failed, checker}: `failed` the judge's failed lines in its order, each {id, kind (`line`
  a line of the tools' check, `own` one of the studio's own checks, `project` an approved project check, `zone`), why,
  title (a zone's type), room (a zone's letter), no_verdict, parts (the reasons one by one; of a zone only the parts not
  met)}, `checker` the tools' own {valid, target};
- `lines`: a line the studio judges itself carries its verdict (`how` "studio", `by`), so it is no longer left to the
  agent; a line whose words no check reads any more (`linestate.lost`) is left to the agent, never judged on its old words.

`of(check)` reads (valid, target, failed) from a check file; one written before this module has no `studio` part, and its
lines and zones not met are counted the same way.
"""
from __future__ import annotations

NOT_MET = ("not met", "no verdict")         # a check that gives no verdict never counts as met


def in_force(files: dict, zones: dict | None) -> tuple[dict, dict]:
    """(files, zone list) a plan is measured and checked with, as the judge reads them: the lines whose check no longer
    holds add no rule (`linestate.enforced`), and where the zone list is the master's, the project's own table decides
    what a zone must meet (`compliance.zones_in_force`)."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import linestate as LS
    return LS.enforced(files), CO.zones_in_force(files, zones)


def check(brief: dict, plan: dict, files: dict, zones: dict | None, run: dict, comp: dict | None = None) -> dict:
    """`tools.check_plan`'s answer for the measured plan `run` (`tools.run_measure` with the files and the zone list of
    `in_force`) with the studio's verdict (the module's text). Nothing is measured again."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    chk = TL.check_plan(brief, plan, in_force(files, zones)[0], run=run, comp=comp)
    jd = CO.Judge(files, zones)
    facts = CO.facts_of(brief, plan, files, zones, run=run)
    return _with(chk, jd, facts, jd.judge(facts))


def _with(chk: dict, jd, facts: dict, v: dict) -> dict:
    from stc.floorplan import designfiles as DF
    from stc.floorplan import extra_checks as EX
    from stc.floorplan import linestate as LS
    from stc.floorplan import projectchecks as PC
    checker = {"valid": chk.get("valid"), "target": chk.get("target")}
    had = {(x.get("file"), x.get("id")): x for x in chk.get("lines") or []}
    project = {DF.label(x): (c, vals) for x, c, vals in jd.pchecks}
    key = PC.input_key(*PC.check_input(facts)) if project and (facts.get("meas") or {}).get("m") is not None else None
    lines, own = [], {}
    for x, _rd in jd.lines:
        i = DF.label(x)
        ln = had.get(("criteria", i)) or {"file": "criteria", "id": i}
        if i in project:
            c, vals = project[i]
            met, words = PC.verdict(vals.get(key), c.get("output")) if key is not None else (None, "the plan was not measured")
            own[i] = dict(kind="project", met=met, why=(words or ("met" if met else "not met")) + f", by the project check {c.get('tag')}", tool=c.get("tag"))
        elif x.get("id") in jd.lost:
            ln = {"file": "criteria", "id": i, "covered": False, "verdict": None, "how": "judgement", "tool": None,
                  "why": f"{LS.standard_state(x)['why']}; judge it yourself"}
        elif EX.known(x.get("id")):
            xv = EX.judge(x, facts)
            own[i] = dict(kind="own", met=xv.get("met"), why=xv.get("why"), tool=f"extra_checks:{x['id']}")
        if i in own:
            o = own[i]
            ln = {"file": "criteria", "id": i, "covered": o["met"] is not None, "verdict": {True: "met", False: "not met"}.get(o["met"], "no verdict"),
                  "how": "studio", "by": "studio", "why": o["why"], "tool": o["tool"]}
        lines.append(ln)
    zones = [z for z in (chk.get("zones") or {}).get("zones") or [] if z.get("verdict") == "not met"]
    chk.update(lines=lines + [x for x in chk.get("lines") or [] if x.get("file") != "criteria"])
    failed = []
    for f in v.get("failed") or []:
        i = f.get("id")
        z = next((z for z in zones if f.get("why") == f"{z.get('type')} '{z.get('char')}': not met ({z.get('why')})"), None)
        if z is not None:           # the judge words it from the zone's own check
            failed.append(_zone(z))
        elif i in own:
            o = own[i]
            failed.append({"id": i, "kind": o["kind"], "why": o["why"], "no_verdict": o["met"] is None, "parts": [o["why"]]})
        else:
            failed.append({"id": i, "kind": "line", "why": f.get("why")})
    judged = v.get("outcome") != "not_checked"
    valid = v.get("valid") if judged else None
    chk.update(valid=valid, target=None if valid is None else bool(v.get("complies")),
               studio={"outcome": v.get("outcome"), "complies": bool(v.get("complies")), "failed": failed, "checker": checker})
    return chk


def _zone(z: dict) -> dict:
    parts = [str(x.get("why")) for x in (z.get("parts") or {}).values() if x.get("verdict") == "not met"] or [str(z.get("why"))]
    return {"id": str(z.get("line") or z.get("type")), "kind": "zone", "title": z.get("type"), "room": z.get("char"), "why": "; ".join(parts), "parts": parts}


def failed_of(chk: dict | None) -> list[dict]:
    """The failed lines of a check document (the form of `studio.failed`): the judge's, or in a check file of before this
    module the criteria lines and the zones it says are not met."""
    chk = chk if isinstance(chk, dict) else {}
    st = chk.get("studio")
    if isinstance(st, dict) and isinstance(st.get("failed"), list):
        return st["failed"]
    out = [{"id": x["id"], "kind": "own" if x.get("by") == "studio" else "line", "why": x.get("why"),
            **({"no_verdict": x.get("verdict") == "no verdict", "parts": [x.get("why")]} if x.get("by") == "studio" else {})}
           for x in chk.get("lines") or [] if isinstance(x, dict) and x.get("file") == "criteria" and x.get("verdict") in NOT_MET and x.get("id")]
    return out + [_zone(z) for z in (chk.get("zones") or {}).get("zones") or [] if isinstance(z, dict) and z.get("verdict") == "not met"]


def of(chk: dict | None) -> tuple:
    """(valid, target, failed) of a check document: `target` is true only without a failed line."""
    chk = chk if isinstance(chk, dict) else {}
    failed = failed_of(chk)
    return chk.get("valid"), (False if chk.get("target") and failed else chk.get("target")), failed


def for_archive(chk):
    """A check file as the archive records it at an add: `valid` and `target` are the tools' own (the archive's health
    check makes them again with `tools.check_plan` and compares), the studio's verdict stays beside them in `studio`."""
    c = ((chk or {}).get("studio") or {}).get("checker") if isinstance(chk, dict) else None
    return dict(chk, **c) if isinstance(c, dict) else chk


def job_files(agent_dir, files: dict, values_dir=None) -> dict:
    """A job's design files with the approved project checks of its project on their lines (`criteria_checks.annotate`),
    as the studio reads the project's own. `values_dir`: where a check's values are kept instead of the project's
    folder (an agent's tool writes only into its job folder). A folder that is no job's: the files as they are."""
    from pathlib import Path
    job = Path(agent_dir).resolve().parent
    if job.parent.name != "jobs" or not (job.parent.parent / "brief").is_dir():
        return files
    from . import criteria_checks as CC
    out = CC.annotate(job.parent.parent, files)
    if values_dir is not None and out is not files:
        out = dict(out, criteria=[dict(x, check=dict(x["check"], values=str(Path(values_dir) / x["check"]["id"]))) if isinstance(x.get("check"), dict) else x
                                  for x in out["criteria"]])
    return out
