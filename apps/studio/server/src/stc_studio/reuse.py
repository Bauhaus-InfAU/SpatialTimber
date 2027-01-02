"""Reusing designs in the studio (decision AP22; ARCHIVE.md section 1): the studio side of the reuse search.

Nothing is placed or carried over by default. On the architect's request the orchestrator takes a quick look (desk verb
`reuse`, results in `view/reuse/<apt>-<k>/`) or proposes an `archive` job with `conditions`; either way the archive
side's engine (`stc.floorplan.reuse.search`, WP-A) searches the archive and the designs of this project, places each
candidate on the apartment's outline and judges it with the floorplan tools under the project's files.

This module gives the engine the project's designs (`project_designs`, the form of ARCHIVE.md section 5.3, written as
`project_designs.json` into an archive job's folder at confirm), the measure ids of the project's `measures.md` for the
validation of conditions, and the body of the desk verb `reuse`.

`engine()` is the archive side's module; the tests replace it with a stand-in until (and besides) the real one.
"""
from __future__ import annotations

import json
from pathlib import Path

from . import jobs as J
from . import queue as Q

MAX_QUICK = 4                    # apartments per quick look ("more: use a job")
CONDITION_FIELDS = ("sources", "fit", "same_type", "mirror", "brief", "measures", "rank_by", "provenance", "exclude",
                    "judge", "n")
RETIRED_CONDITIONS = ("approved",)   # in the stored conditions and source blocks of older jobs: dropped when read, never refused


class ReuseError(ValueError):
    pass


def engine():
    """The reuse engine of the archive side (`stc.floorplan.reuse`)."""
    try:
        from stc.floorplan import reuse as RU
    except ImportError as e:
        raise ReuseError(f"the reuse search is not installed yet (stc.floorplan.reuse: {e})")
    return RU


def live_conditions(conditions):
    """The conditions without the fields that no longer exist (`RETIRED_CONDITIONS`); anything but an object as given."""
    if not isinstance(conditions, dict):
        return conditions
    return {k: v for k, v in conditions.items() if k not in RETIRED_CONDITIONS}


def live_source(src) -> dict | None:
    """A plan's `source` block as it is read now: without the field older plans carry in it (`RETIRED_CONDITIONS`);
    None for anything but an object."""
    if not isinstance(src, dict):
        return None
    return {k: v for k, v in src.items() if k not in RETIRED_CONDITIONS}


def archive_key(brief: dict) -> str | None:
    """The archive outline key of an apartment brief (never the studio's own `outline_key`, which includes the position
    in the building): `extra.source.value.outline_key`, else the key of `stc.floorplan.brief.shape_of`."""
    if not isinstance(brief, dict):
        return None
    src = ((brief.get("extra") or {}).get("source") or {})
    v = src.get("value") if isinstance(src, dict) else None
    if isinstance(v, dict) and isinstance(v.get("outline_key"), str) and v["outline_key"]:
        return v["outline_key"]
    try:
        from stc.floorplan import brief as FB
        sh, fit, _ = FB.shape_of(brief)
        return (sh or {}).get("outline_key") if sh else None
    except Exception:   # noqa: BLE001
        return None


# ---------------------------------------------------------------------------------------- the project's designs --

def _sub_building(p) -> dict:
    PJ = J._pj()
    try:
        return {s["id"]: PJ.version_of(s) for s in PJ.load(p).get("subdivisions") or []}
    except Exception:   # noqa: BLE001
        return {}


def project_designs(p) -> list[dict]:
    """Every plan with measures of every done design, archive and edit job (`designs.PLAN_KINDS`), in every subdivision and building version of the
    project (ARCHIVE.md section 1.1), in the form of section 5.3: {id, subdivision, building, apartment, job, letter,
    brief, plan, measures, check, picture, outline_key (the archive's), studio_outline_key, type, accepted,
    verdict, valid, furniture_score, finished, source}. Paths are absolute; the engine only reads them."""
    from . import designs as DS
    p = Path(p).resolve()
    PJ = J._pj()
    blds = _sub_building(p)
    accepted: dict = {}
    out = []
    for jid in J.job_ids(p):
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        if job.get("kind") not in DS.PLAN_KINDS or J.job_state(p, jid, job) != "done":   # the architect's edits too (WP3)
            continue
        sid = job.get("subdivision")
        if sid not in accepted:
            accepted[sid] = {a: (e or {}).get("accepted") for a, e in (DS.read_state(p, sid).get("apartments") or {}).items()} if sid else {}
        st = Q.read_status(J.job_dir(p, jid)) or {}
        for apt, ks in J.plan_letters(p, jid).items():
            for k in ks:
                pid = f"{jid}/{apt}/{k}"
                brief_f = J.plan_brief_path(p, pid)      # the brief the plan was measured on (a walls option's own, else the job's)
                brief = Q.load(brief_f)
                if not isinstance(brief, dict):
                    continue
                base = J.job_dir(p, jid) / "result" / "plans" / apt
                if not (base / f"{k}.measures.json").is_file():
                    continue
                s = J.plan_summary(p, pid)
                lay = Q.load(base / f"{k}.layout.json") or {}
                acc = accepted[sid].get(apt) if sid else None
                out.append({"id": pid, "subdivision": sid, "building": blds.get(sid), "apartment": apt, "job": jid, "letter": k,
                            "brief": str(brief_f), "plan": str(base / f"{k}.layout.json"), "measures": str(base / f"{k}.measures.json"),
                            "check": str(base / f"{k}.check.json") if (base / f"{k}.check.json").is_file() else None,
                            "picture": str(base / f"{k}.png") if (base / f"{k}.png").is_file() else None,
                            "outline_key": archive_key(brief), "studio_outline_key": PJ.outline_key(brief),
                            "type": brief.get("apartment_type"),
                            "accepted": isinstance(acc, dict) and acc.get("proposal") == pid,
                            "verdict": s.get("verdict"), "valid": s.get("valid"),
                            "furniture_score": s.get("furniture_score"), "finished": st.get("finished"),
                            "source": live_source(lay.get("source"))})
    return out


def measure_ids(p) -> list[str]:
    """The ids of every line of the project's `measures.md` (ticked or not): the measures a condition may name."""
    from stc.floorplan import designfiles as DF
    try:
        files = DF.load(J._brief().brief_dir(p))
    except Exception:   # noqa: BLE001
        return []
    return [x["id"] for x in files.get("measures") or [] if x.get("id")]


def files_now(p) -> dict:
    """The project's four brief files as they are now: {"criteria.md": text, ...}."""
    return {(n if n.endswith(".md") else f"{n}.md"): t for n, t in J._brief().snapshot(p).items()}


def zones_now() -> dict:
    """The zone list in force for the project (the master's; a job keeps its own copy)."""
    from stc.floorplan import zones as Z
    return Z.load()


def validate_conditions(p, conditions) -> list[str]:
    """The problems of a request's conditions (the engine's validation with the project's measure ids)."""
    if conditions is None:
        return []
    if not isinstance(conditions, dict):
        return ["conditions must be a JSON object (ARCHIVE.md section 1.2)"]
    try:
        fn = engine().validate_conditions
    except ReuseError as e:
        return [str(e)]
    return list(fn(live_conditions(conditions), measure_ids(p)) or [])


def placer_problems(p, conditions: dict | None) -> list[str]:
    """Why a job with these conditions needs an agent rather than the direct placement (which cannot judge): `judge`
    lines, or `brief: meets` while ticked lines of the brief are left to judge."""
    from stc.floorplan import designfiles as DF
    c = conditions or {}
    out = []
    if c.get("judge"):
        out.append("the conditions have lines only an agent can judge (judge); the direct placement cannot judge them: choose an agent")
    if c.get("brief") == "meets":
        try:
            files = DF.load(J._brief().brief_dir(p))
            left = DF.to_judge(files)
            no_id = any(x.get("id") is None for f in DF.FILES for x in DF.ticked(files, f))
        except Exception:   # noqa: BLE001
            left, no_id = [], False
        if left or no_id:
            n = len(left) + (1 if no_id and not left else 0)
            out.append(f"brief: meets leaves {n} ticked line(s) of the brief to judge, which the direct placement cannot: choose an agent")
    return out


# --------------------------------------------------------------------------------------- the quick look (desk) --

def _cand_line(c: dict) -> str:
    src = c.get("source") or {}
    if src.get("kind") == "project":
        where = f"from this project: {src.get('design')}"
    else:
        pv = src.get("provenance") or {}
        bits = [x for x in (pv.get("model"), pv.get("brief"), pv.get("record")) if x]
        where = "from the archive" + (f" ({', '.join(bits)})" if bits else "")
    if src.get("sym") not in (None, "id"):
        where += ", mirrored"
    ch = c.get("check") or {}
    check = ("valid" if ch.get("valid") else "not valid") + (", meets the target line" if ch.get("target_met") else "")
    if ch.get("valid") and ch.get("failed"):
        check += f", lines not met: {', '.join(map(str, ch['failed']))}"
    fs = (c.get("measures") or {}).get("apartment-furniture-score")
    if isinstance(fs, dict):                       # the measure's own form: {score, every_room_complete, ...}
        fs = fs.get("score")
    if isinstance(fs, float):
        fs = round(fs, 1)
    conds = c.get("conditions") or []
    met = sum(1 for x in conds if x.get("state") == "met")
    judge = [x.get("name") for x in conds if x.get("state") == "judge"]
    notmet = [x.get("name") for x in conds if x.get("state") == "not met"]
    s = f"  {c.get('rank')}. {where}; fit {src.get('fit')}; {check}"
    if fs is not None:
        s += f"; furniture score {fs}"
    s += f"; conditions met {met} of {len(conds)}"
    if notmet:
        s += f", not met: {', '.join(map(str, notmet))}"
    if judge:
        s += f", left to judge: {', '.join(map(str, judge))}"
    return s


def studio_verdict(brief: dict, files, cands: list[dict]) -> None:
    """The candidates the search calls valid and on target under the studio's own verdict (`verdict.check`: a zone that
    misses its row, a line of the studio's own checks): one that fails it is not said to meet the target. Measured once
    more here, and only for those candidates (the quick look shows at most a few)."""
    from stc.floorplan import tools as TL
    from . import verdict as VD
    zones = zones_now()
    rf, zl = VD.in_force(files, zones)
    for c in cands:
        ch = c.get("check")
        if not isinstance(ch, dict) or not ch.get("valid") or not ch.get("target_met") or not isinstance(c.get("plan"), dict):
            continue
        try:
            chk = VD.check(brief, c["plan"], files, zones, TL.run_measure(brief, c["plan"], zl, files=rf))
        except Exception:   # noqa: BLE001  (the search's own words then stand)
            continue
        _valid, target, missed = VD.of(chk)
        c["check"] = dict(ch, target_met=target, failed=list(dict.fromkeys(list(ch.get("failed") or []) + [f["id"] for f in missed])))


def summary_text(apt: str, res: dict, rel: str) -> str:
    cands = res.get("candidates") or []
    exact = [c for c in cands if (c.get("source") or {}).get("fit") in ("shape", "outline")]
    L = [f"{apt}: {len(exact)} candidate(s) on the same outline, {sum(1 for c in cands if c.get('meets_all'))} meet every condition"
         f" (written to {rel}/)"]
    L += [_cand_line(c) for c in cands]
    if res.get("not_evaluated"):
        L.append(f"  {res['not_evaluated']} more placed plan(s) were not evaluated (the search checks at most a few per apartment)")
    if not cands:
        L.append("  nothing found" + (f": {res.get('text')}" if res.get("text") else ""))
    return "\n".join(L)


def quick_look(p, apts: list[str] | None = None, floor: int | None = None, conditions: dict | None = None, n: int = 3) -> tuple[int, str]:
    """The desk verb `reuse`: the engine on at most 4 apartments of the current subdivision with the project's designs of
    the moment and its current files; results with pictures in `view/reuse/<apt>-<k>/`. Places and proposes nothing.
    Returns (exit code, text)."""
    p = Path(p)
    PJ = J._pj()
    sid = PJ.current(p)
    if not sid:
        return 2, "REFUSED: no subdivision is chosen yet"
    known = {a["id"]: a for a in PJ.apartments(p, sid)}
    names = list(apts or [])
    if floor is not None:
        on = [a["id"] for a in known.values() if a.get("floor") is not None and a["floor"] + 1 == floor]
        if not on:
            return 2, f"REFUSED: floor {floor} has no apartment in subdivision {sid} (floors count from 1)"
        names += [x for x in on if x not in names]
    if not names:
        return 2, "REFUSED: name the apartments (or --floor <n>)"
    bad = [a for a in names if a not in known]
    if bad:
        return 2, f"REFUSED: subdivision {sid} has no apartment {', '.join(bad)} (its apartments: {', '.join(known)})"
    if len(names) > MAX_QUICK:
        return 2, (f"REFUSED: the quick look takes at most {MAX_QUICK} apartments, these are {len(names)} ({', '.join(names)}); "
                   "use a job: propose an archive job with these conditions")
    probs = validate_conditions(p, conditions)
    if probs:
        return 2, "\n".join(f"REFUSED: {x}" for x in probs)
    try:
        RU = engine()
    except ReuseError as e:
        return 2, f"REFUSED: {e}"
    from . import archive_add as AA
    from . import candidates as C
    designs = project_designs(p)
    files = files_now(p)
    zl = zones_now()
    home = AA.archive_home()
    root = p / "orchestrator" / "view" / "reuse"
    out = [f"Reuse search in subdivision {sid} (the archive and {len(designs)} design(s) of this project):"]
    for apt in names:
        k = 1
        while (root / f"{apt}-{k}").exists():
            k += 1
        dst = root / f"{apt}-{k}"
        try:
            res = RU.search(PJ.apartment_brief(p, sid, apt), conditions=conditions, project_designs=designs, files=files, zones=zl,
                            home=home, n=max(1, min(int(n), 6)), out_dir=dst)
        except Exception as e:   # noqa: BLE001
            out.append(f"{apt}: the search failed: {e}")
            continue
        studio_verdict(PJ.apartment_brief(p, sid, apt), C.files_of(p), (res or {}).get("candidates") or [])
        dst.mkdir(parents=True, exist_ok=True)
        Q.dump(dst / "search.json", {k2: v for k2, v in (res or {}).items() if k2 != "text"})
        out.append(summary_text(apt, res or {}, f"view/reuse/{apt}-{k}"))
    return 0, "\n".join(out)


def load_conditions(name) -> dict | None:
    if name is None:
        return None
    f = Path(name)
    try:
        return json.loads(f.read_bytes().decode("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ReuseError(f"{name} is not a readable JSON file: {e}")
