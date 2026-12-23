"""Filling and adapting the Apartment Archive with design agents, as a run of its own (apps/studio/docs/ARCHIVE_FILL.md).

    python -m stc_studio archive-fill copy   --from <archive home> --to <new folder>
    python -m stc_studio archive-fill fill   --project <folder> [--project ...] --archive-home <copy> --run <folder> [...]
    python -m stc_studio archive-fill adapt  --project <folder> [--project ...] --archive-home <copy> --run <folder> [...]
    python -m stc_studio archive-fill report --run <folder>
    python -m stc_studio archive-fill stop   --run <folder>

The command needs no page and no running studio: it calls the studio's own code in its own process. A design is made
by the studio's job path and nothing else (`jobs.validate_proposal`, `add_proposal`, `confirm`, the job queue, one
runner process per job): a new design by the fast designer (`fastdesign.py`), a changed one by the fast adapt task
(`adaptfast.py`). A result is judged by the studio's own check under the project's criteria as they are now
(`candidates.judge_facts`: valid, on target, every ticked criterion that has a check) and added by the archive side
(`stc.archive.studio.add_designs`, what "Add to archive" calls), then looked up again as the Run looks up interiors
(`candidates.for_apartment`).

- `fill`: the apartments of the projects' floor plans in use that have no complying interior (none in use that
  complies, and no complying one among the archive's, the stretched and the project's own), one per shape (`shape_key`:
  the same outline, sides, entrance and type under the same criteria is designed once, also across projects).
  With `--variants N` (2 to 6) instead: every shape gets N complying interiors in the archive. The missing ones are
  designed one after the other; a later variant is shown the apartment's designs in the project (start `differ`) and
  is added only when the archive does not call it a look-alike of an existing interior (`add_designs` without a tick
  for a near duplicate: `left_out`); a look-alike counts as a failed try.
- `adapt`: the interiors in use that no longer comply with the project's criteria, one per shape and drawing; the task
  starts from the interior in use, with the failing checks as the request. The archive only grows: the changed design
  is a new entry, the one it started from stays as it is.

Bounds: `--agents` (designer processes at once), `--max-attempts` per shape (designer runs in `fill`, tasks in `adapt`),
`--max-usd` and `--max-min` for the whole run over all its starts. The run's folder holds `state.json` (what is done,
running and pending; a second start with the same `--run` goes on), `agent_settings.json` (the limits and efforts of
this run, read by the jobs it starts through `STC_STUDIO_AGENT_SETTINGS`; the studio's own settings are not touched),
`report.json` and `report.txt`.

The archive home: only a folder made by `copy` (it carries `ARCHIVE_FILL_COPY.json`) is written. A home without that
file, and `<repository>/archive` in any case, is refused unless `--write-real-archive` is given.

The studio's side is reached through the class `Studio`; the tests of the run's logic replace it (`Run(folder, studio)`).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

FORMAT = "stc-studio-archive-fill@1"
REPORT_FORMAT = "stc-studio-archive-fill-report@1"
MARKER = "ARCHIVE_FILL_COPY.json"
MARKER_FORMAT = "stc-studio-archive-fill-copy@1"
STATE = "state.json"
SETTINGS = "agent_settings.json"
MODES = ("fill", "adapt")
JOB_FINAL = ("done", "failed", "stopped")
POLL_S = 2.0
MIN_LEFT_MIN = 3.0          # no task is started with less of the run's time left
MEASURE_MIN = 1.5           # what a job needs after its agent (collect, measure, check, picture)
QUOTED = re.compile(r" '[^'\s]'")
DEFAULTS = {"agents": 3, "side_by_side": 1, "max_attempts": 2, "max_usd": 10.0, "max_min": 60.0, "est_usd": 2.0,
            "first_effort": "low", "first_min": 8.0, "retry_effort": "medium", "retry_min": 15.0, "design_checks": 5, "model": None,
            "adapt_effort": "medium", "adapt_min": 8.0, "adapt_repairs": 1, "adapt_checks": 9, "place": False, "limit": None,
            "only": [], "variants": 1}


class FillError(ValueError):
    pass


def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def read_json(f):
    try:
        return json.loads(Path(f).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_json(f, obj) -> None:
    f = Path(f)
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_bytes((json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    os.replace(tmp, f)


# ------------------------------------------------------------------------------------------- the archive home --

def repository_archives() -> list[Path]:
    """`<repository>/archive` of this code's repository and, when the code runs from a git worktree, of the checkout
    the worktree belongs to: the archive a served studio reads."""
    out = []
    here = Path(__file__).resolve()
    for d in here.parents:
        if (d / "setup" / "repos.lock.json").is_file():
            out.append(d / "archive")
            g = d / ".git"
            if g.is_file():             # a worktree: "gitdir: <main>/.git/worktrees/<name>"
                m = re.match(r"gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]", g.read_text(encoding="utf-8", errors="replace").strip())
                if m:
                    out.append(Path(m.group(1)) / "archive")
            break
    return [x.resolve() for x in out]


def check_archive_home(home, write_real: bool = False) -> Path:
    """The archive home to add to, or FillError in words. A home is written only when it is a copy made by `copy` (the
    file `MARKER`) and is not the repository's own archive; `write_real` (the flag `--write-real-archive`) lifts both."""
    if not home:
        raise FillError("give the archive home to add to (--archive-home <a copy made by `archive-fill copy`>)")
    h = Path(home).expanduser().resolve()
    if not (h / "archive").is_dir():
        raise FillError(f"{h} is no archive home (it has no folder archive/)")
    if write_real:
        return h
    if h in repository_archives():
        raise FillError(f"{h} is the real archive. This command writes only into a copy (`archive-fill copy --from {h} --to "
                        "<new folder>`); writing the real archive needs the project lead's decision and the flag "
                        "--write-real-archive")
    if not (h / MARKER).is_file():
        raise FillError(f"{h} does not say it is a copy (no {MARKER}): it may be a real archive and is not written. Make a "
                        "copy with `archive-fill copy --from <home> --to <new folder>`, or give --write-real-archive after "
                        "the project lead's decision")
    return h


def copy_home(src, dst) -> dict:
    """A throwaway copy of an archive home (everything in it, its git folder included, so `git status` in the copy shows
    what a run added), marked as a copy. Refused when the target exists."""
    s, d = Path(src).expanduser().resolve(), Path(dst).expanduser().resolve()
    if not (s / "archive").is_dir():
        raise FillError(f"{s} is no archive home (it has no folder archive/)")
    if d.exists():
        raise FillError(f"{d} exists already; give a folder that does not exist")
    if d in repository_archives() or s == d or s in d.parents:
        raise FillError(f"{d} is no place for a copy")
    t0 = time.time()
    shutil.copytree(s, d)
    size = sum(f.stat().st_size for f in d.rglob("*") if f.is_file())
    doc = {"format": MARKER_FORMAT, "made": now(), "from": s.name, "bytes": size,
           "note": "A throwaway copy of an archive home for archive-fill runs. Never commit or push from it."}
    write_json(d / MARKER, doc)
    return dict(doc, to=str(d), seconds=round(time.time() - t0, 1))


# ------------------------------------------------------------------------------------------------ the worklist --

def shape_key(group: str, criteria: str, drawing: str | None = None) -> str:
    """The key of one piece of work: the apartment's shape (`candidates.group_key`: outline, sides, entrance, type),
    the criteria it is designed for and, in adapt mode, the drawing it starts from."""
    return hashlib.sha256("|".join([group, criteria, drawing or ""]).encode("utf-8")).hexdigest()[:16]


def plain_why(why) -> str:
    """A check's failure without the checker's room letters (the plan the agent reads has its own letters)."""
    return QUOTED.sub("", " ".join(str(why or "").split()))


def wanted(row: dict, only) -> bool:
    """Whether `--only` takes the apartment of a survey row: ids (`F2-03`) or `<project folder name>:<id>`."""
    if not only:
        return True
    return row["apartment"] in only or f"{row['project_name']}:{row['apartment']}" in only


def worklist(mode: str, surveys: list[dict], only=None, limit: int | None = None, variants: int = 1) -> list[dict]:
    """The items of a run from the projects' surveys (`Studio.survey`), one per `shape_key`, in the order of the
    projects and their apartments; the further apartments of a shape are listed under `also`.

    fill: an apartment whose interior in use does not comply (or that has none) and that has no complying candidate.
    fill with `variants` above 1: every shape with fewer than `variants` complying interiors in the archive alone
    (the survey's `in_archive`), one item per missing design; the item of a later variant waits for the one before it
    (`after`), so its designer sees what exists and a look-alike is not taken (`Run.settle`).
    adapt: an apartment whose interior in use does not comply; the item starts from that interior."""
    if mode not in MODES:
        raise FillError(f"the mode must be one of {', '.join(MODES)}")
    items: dict = {}
    many = mode == "fill" and int(variants or 1) > 1
    for s in surveys:
        for r in s["apartments"]:
            if many:
                if not wanted(r, only):
                    continue
                have = int(r.get("in_archive") or 0)
                first = shape_key(r["group"], s["criteria"], f"variant {have + 1}")
                if first in items:
                    for k in range(have + 1, int(variants) + 1):
                        items[shape_key(r["group"], s["criteria"], f"variant {k}")]["also"].append({"project": s["project"], "apartment": r["apartment"]})
                    continue
                before = None
                for k in range(have + 1, int(variants) + 1):
                    key = shape_key(r["group"], s["criteria"], f"variant {k}")
                    why = (f"variant {k} of {variants}: the archive has {have} complying interior{'s' if have != 1 else ''} of this shape"
                           if k == have + 1 else f"variant {k} of {variants}, after variant {k - 1}")
                    items[key] = {"key": key, "project": s["project"], "subdivision": s["subdivision"], "apartment": r["apartment"],
                                  "also": [], "type": r.get("type"), "area": r.get("area"), "why": why, "base": None, "failing": [],
                                  "status": "pending", "tries": [], "verdict": None, "reason": None, "archive": None, "found": None,
                                  "variant": k, "after": before}
                    before = key
                continue
            if not wanted(r, only) or r.get("complies") is True:
                continue
            if mode == "fill":
                if r.get("candidates"):
                    continue
                key = shape_key(r["group"], s["criteria"])
                why = ("the interior in use does not comply and the archive has no complying one" if r.get("design")
                       else "no complying interior of this shape in the archive")
            else:
                if not r.get("design") or r.get("complies") is not False:
                    continue
                key = shape_key(r["group"], s["criteria"], r.get("drawing"))
                why = "the interior in use no longer complies: " + "; ".join(plain_why(f.get("why")) or str(f.get("id")) for f in r.get("failed") or [])
            if key in items:
                items[key]["also"].append({"project": s["project"], "apartment": r["apartment"]})
                continue
            items[key] = {"key": key, "project": s["project"], "subdivision": s["subdivision"], "apartment": r["apartment"],
                          "also": [], "type": r.get("type"), "area": r.get("area"), "why": why, "base": r.get("design") if mode == "adapt" else None,
                          "failing": list(r.get("failed") or []) if mode == "adapt" else [], "status": "pending", "tries": [],
                          "verdict": None, "reason": None, "archive": None, "found": None}
    out = list(items.values())
    return out[:limit] if limit else out


def counts(survey: dict) -> dict:
    """{apartments, complying (an interior in use that complies), found (none in use that complies, but a complying
    candidate a Run would place), open (neither)} of one project's survey."""
    rows = survey["apartments"]
    ok = sum(1 for r in rows if r.get("complies") is True)
    found = sum(1 for r in rows if r.get("complies") is not True and r.get("candidates"))
    return {"apartments": len(rows), "complying": ok, "found": found, "open": len(rows) - ok - found}


# ------------------------------------------------------------------------------------------- the studio's side --

class Studio:
    """The studio's own code as the run uses it. Every method works on one project folder; the archive home is the
    process's `STC_HOME` (set by `use_home` before any other call)."""

    def use_home(self, home: Path, settings: Path) -> None:
        os.environ["STC_HOME"] = str(home)
        os.environ["STC_STUDIO_AGENT_SETTINGS"] = str(settings)
        from . import archive_add as AA
        from . import jobs as J
        got = Path(AA.archive_home()).resolve()
        if got != Path(home).resolve():
            raise FillError(f"the studio's code reads the archive home {got}, not {home}")
        J.QUEUE.limit = 12          # the run counts its own places; a fast designer reads this as its "agents at once"

    # reading
    def criteria_key(self, p) -> str:
        from . import candidates as C
        return hashlib.sha256(json.dumps(C.files_of(p), sort_keys=True, default=str).encode("utf-8")).hexdigest()[:16]

    def verdict(self, p, brief: dict, plan: dict) -> dict:
        """The studio's check of a plan on its brief under the project's criteria now: {valid, target, complies,
        outcome, failed [{id, why}], furniture_score}. Stored facts are read; a plan without them is measured."""
        from stc.floorplan import compliance as CO
        from . import candidates as C
        files, zones = C.files_of(p), C.zones_of()
        ik = C._inputs_key(files, zones)
        facts = C.stored_facts(p, brief, plan, ik)
        if facts is None:
            facts = CO.facts_of(brief, plan, files, zones)
            try:
                C.store_facts(p, brief, plan, ik, facts)
            except Exception:   # noqa: BLE001  (measured again next time)
                pass
        v = C.judge_facts(facts, files)
        return {"valid": v.get("valid"), "target": v.get("target"), "complies": v.get("outcome") == "complies", "outcome": v.get("outcome"),
                "failed": [{"id": f.get("id"), "why": f.get("why")} for f in v.get("failed") or [] if isinstance(f, dict)],
                "furniture_score": (v.get("furniture") or {}).get("score")}

    def limits(self, p, typ) -> dict:
        """The numbers a designer of an apartment of type `typ` ("3r") must hold under the project's criteria now, from
        the ticked lines of `stc.floorplan.extra_checks`: {rooms, area_min, area_max} of the line Apartment living area
        and {loggia_max} of the line Largest loggia; a key is absent where the line is off, not held or not readable."""
        from stc.floorplan import extra_checks as EX
        from . import candidates as C
        m = re.fullmatch(r"([1-9])r", str(typ or ""))
        if not m:
            return {}
        n, out = int(m.group(1)), {}
        lines = {x.get("id"): x for x in C.files_of(p).get("criteria") or [] if isinstance(x, dict) and x.get("ticked")}
        if EX.AREA in lines and n <= 5:
            lim, why = EX._areas(lines[EX.AREA])
            if not why:
                out.update(rooms=n, area_min=lim[0], area_max=lim[n])
        if EX.LOGGIA_MAX in lines:
            lim, why = EX._sizes(lines[EX.LOGGIA_MAX], EX.LOGGIA_MAX)
            if not why:
                out.update(rooms=n, loggia_max=lim[0] if n <= EX.LOGGIA_MAX_SMALL else lim[1])
        return out

    def design(self, p, pid: str) -> tuple[dict | None, dict | None]:
        """(brief, plan) of design `pid` of the project, or (None, None)."""
        from . import jobs as J
        from . import queue as Q
        try:
            jid, apt, k = J.parse_proposal(pid)
            plan = Q.load(J.job_dir(p, jid) / "result" / "plans" / apt / f"{k}.layout.json")
            brief = J.plan_brief(p, pid)
        except Exception:   # noqa: BLE001
            return None, None
        return (brief, plan) if isinstance(brief, dict) and isinstance(plan, dict) else (None, None)

    def judge(self, p, pid: str) -> dict:
        brief, plan = self.design(p, pid)
        if plan is None:
            return {"valid": None, "target": None, "complies": False, "outcome": "unreadable", "failed": [], "furniture_score": None}
        return self.verdict(p, brief, plan)

    def survey(self, p, log=None, variants: int = 1) -> dict:
        """One project's floor plan in use: per apartment its type, area, shape (`group`), the interior in use with the
        check's verdict under the criteria now, and for every apartment without a complying interior in use the number
        of complying candidates the Run's collecting finds (`fill.collect`: the archive, the stretched and the
        project's own, by the project's source setting)."""
        from . import candidates as C
        from . import fill as F
        from . import fill_search as FS
        from . import project as PJ
        p = Path(p)
        sid = PJ.current(p)
        if not sid:
            raise FillError(f"{p.name} has no floor plan in use")
        acc = PJ.accepted_of(p, sid)
        rows = []
        for a in PJ.apartments(p, sid):
            brief = PJ.apartment_brief(p, sid, a["id"])
            row = {"project": str(p), "project_name": p.name, "apartment": a["id"], "type": a.get("typeName"), "area": a.get("area"),
                   "group": C.group_key(brief), "design": acc.get(a["id"]), "drawing": None, "complies": None, "failed": [],
                   "candidates": None, "fitting": None}
            if row["design"]:
                b, plan = self.design(p, row["design"])
                if plan is not None:
                    row["drawing"] = hashlib.sha256(json.dumps(C._plain(plan), sort_keys=True).encode("utf-8")).hexdigest()[:16]
                    v = self.verdict(p, b, plan)
                    row.update(complies=bool(v["complies"]), failed=v["failed"])
                else:
                    row.update(complies=False, failed=[{"id": "unreadable", "why": "the interior in use cannot be read"}])
            rows.append(row)
        need = [r["apartment"] for r in rows if r["complies"] is not True]
        if need:
            sset = FS.settings(p, None)
            with C.fill_pool() as pool:
                cands, _files, _zones, _own = F.collect(p, sid, need, pool, {}, time.time(),
                                                        say=(lambda **kw: log(kw["message"]) if log and kw.get("message") else None),
                                                        source="stretched" if "stretched" in sset["sources"] else "archive")
                FS.keep_sources(cands, sset["sources"])
            for r in rows:
                c = cands.get(r["apartment"])
                if c is not None:
                    r["candidates"] = sum(1 for x in c["complying"] if x.get("complies") is not False)
                    r["fitting"] = c.get("fitting")
        if int(variants or 1) > 1:              # how many complying interiors the archive alone holds per shape
            seen: dict = {}
            with C.fill_pool() as pool:
                for r in rows:
                    if r["group"] not in seen:
                        res = C.for_apartment(p, sid, r["apartment"], project_designs=[], pool=pool, source="archive")
                        seen[r["group"]] = sum(1 for x in res["complying"] if x.get("complies") is not False)
                    r["in_archive"] = seen[r["group"]]
        return {"project": str(p), "name": p.name, "subdivision": sid, "criteria": self.criteria_key(p), "at": now(), "apartments": rows}

    # jobs
    def propose(self, p, item: dict, mode: str, start: str, words: dict) -> str:
        from . import jobs as J
        doc = {"kind": "design", "title": words["title"], "subdivision": item["subdivision"],
               "apartments": [{"id": item["apartment"], "start": start}], "summary": words["summary"],
               "instructions": words["instructions"], "agent": "claude-code", "why_agent": "archive fill run"}
        job_doc, problems = J.validate_proposal(p, doc)
        if problems:
            raise FillError("; ".join(problems))
        return J.add_proposal(p, job_doc, None)

    def confirm(self, p, jid: str) -> None:
        from . import jobs as J
        if J.job_state(p, jid) == "proposed":
            J.confirm(p, jid)

    def adopt(self, p) -> None:
        from . import jobs as J
        J.QUEUE.adopt(Path(p))

    def tick(self) -> None:
        from . import jobs as J
        J.QUEUE.tick()

    def job_state(self, p, jid: str) -> str:
        from . import jobs as J
        try:
            return J.job_state(p, jid)
        except J.JobError:
            return "missing"

    def stop(self, p, jid: str) -> None:
        from . import jobs as J
        try:
            J.stop(p, jid)
        except J.JobError:
            pass

    def result(self, p, jid: str, apt: str) -> dict:
        """What a job that has ended left: {state, error, seconds, runs [{n, effort, seconds, cost_usd, tokens, valid,
        target, note}], cost_usd (recorded), usage_stop, design (its plan A, or None)}."""
        from . import jobs as J
        from . import queue as Q
        d = J.job_dir(p, jid)
        st = Q.read_status(d) or {}
        run = Q.load(d / "run.json") or {}
        runs = []
        fast = ((run.get("fast") or {}).get("apartments") or {}).get(apt)
        if isinstance(fast, dict):
            for t in fast.get("attempts") or []:
                note = ("cancelled" if t.get("cancelled") else "usage stop" if t.get("stop") else "at its time limit" if t.get("timed_out")
                        else t.get("error") or None)
                runs.append({"n": t.get("n"), "effort": t.get("effort"), "seconds": t.get("wall_s"), "cost_usd": t.get("cost_usd"),
                             "tokens": t.get("tokens"), "valid": t.get("valid"), "target": t.get("target"), "note": note,
                             "usage_stop": bool(t.get("stop"))})
        else:
            for k, s in sorted((run.get("steps") or {}).items()):
                if k.split(".")[0] != "agent":
                    continue
                note = "usage stop" if s.get("stop") else "at its time limit" if s.get("timed_out") else s.get("error") or None
                runs.append({"n": len(runs) + 1, "effort": s.get("effort"), "seconds": s.get("wall_s"), "cost_usd": s.get("cost_usd"),
                             "tokens": s.get("tokens"), "valid": None, "target": None, "note": note, "usage_stop": bool(s.get("stop"))})
        costs = [r["cost_usd"] for r in runs if isinstance(r.get("cost_usd"), (int, float))]
        pid = f"{jid}/{apt}/A"
        has = (d / "result" / "plans" / apt / "A.layout.json").is_file() and (d / "result" / "plans" / apt / "A.measures.json").is_file()
        return {"state": st.get("state"), "error": st.get("error"), "seconds": J._seconds(st.get("started"), st.get("finished")),
                "runs": runs, "cost_usd": round(sum(costs), 4) if costs else None, "usage_stop": any(r["usage_stop"] for r in runs),
                "design": pid if st.get("state") == "done" and has else None}

    # the archive
    def add(self, p, pid: str, home: Path, near_ok: bool = True) -> dict:
        """The design appended to the archive home as "Add to archive" appends it (a look-alike is added with its
        lineage line; with `near_ok` False a look-alike is left out: status `left_out`, `near` and `agreement` say of
        what), then the facts of the new interior built so the next look judges it: {status, hash, occ_id, shape_id,
        shape_new, near, agreement, problems, facts}."""
        from . import archive_add as AA
        from . import jobs as J
        it = AA.item(p, pid, current=True)
        res = (AA.studio_api().add_designs(home, [it], [pid] if near_ok else [], J.now()) or [{}])[0]
        out = {k: res.get(k) for k in ("status", "hash", "occ_id", "shape_id", "shape_new", "problems")}
        out["near"] = (res.get("lineage") or {}).get("parent") or (res.get("near") or {}).get("hash")
        out["agreement"] = (res.get("lineage") or {}).get("agreement") or (res.get("near") or {}).get("agreement")
        if out.get("status") in ("new", "near", "exact") and not out.get("problems"):
            out["facts"] = AA.facts_after_add(home)
        return out

    def found(self, p, sid: str, apt: str, drawing: str) -> dict:
        """Whether the Run's look into the archive alone (no design of the project) finds `drawing` as a complying
        interior of apartment `apt`: {found, complying, fitting}."""
        from . import candidates as C
        with C.fill_pool() as pool:
            res = C.for_apartment(p, sid, apt, project_designs=[], pool=pool, source="archive")
        hit = any(str(x.get("id") or "").startswith(drawing) or (x.get("source") or {}).get("drawing") == drawing
                  for x in res["complying"] if x.get("complies") is not False)
        return {"found": hit, "complying": len(res["complying"]), "fitting": res.get("fitting")}

    def place(self, p, sid: str, scope: str, log=None) -> dict:
        """The studio's own fill of the floor plan (`fill.start`), waited for: {run, state, error, filled, empty}."""
        from . import fill as F
        run = F.start(p, sid, scope)["run"]
        last = None
        while True:
            st = F.state(p, sid)
            if log and st.get("message") != last:
                last = st.get("message")
                log(f"  {Path(p).name}: {last}")
            if st.get("state") in ("done", "failed", "none"):
                break
            time.sleep(1.0)
        doc = F.read_json(F.fill_dir(p, sid) / f"{run}.json") or {}
        return {"run": run, "state": st.get("state"), "error": st.get("error"), "scope": scope, "filled": doc.get("filled"), "empty": doc.get("empty")}


# ------------------------------------------------------------------------------------------------------ the run --

def limit_words(limits: dict | None) -> str:
    """The sizes of the project's criteria in numbers, for the designer of one apartment (`Studio.limits`): the rooms
    alone under the maximum of the living area, the loggia up to its largest size. "" without them."""
    lim = limits or {}
    n = lim.get("rooms")
    rooms = f"{n} room{'s' if n != 1 else ''}"
    out = ""
    if isinstance(lim.get("area_max"), (int, float)):
        out += (f" In numbers, for this apartment of {rooms}: the floor inside the walls of all rooms and the storage room together, "
                f"without the loggia, is at most {lim['area_max']:g} m²; the loggia's half never makes room for more. Add these "
                f"areas up from the check's output before you hand in; at {lim['area_max']:g} m² or a little above, give a wall "
                "another square of thickness or move a square from a room to the loggia, as far as the loggia's largest size allows.")
        if isinstance(lim.get("area_min"), (int, float)):
            out += f" With half the loggia the sum is at least {lim['area_min']:g} m²."
    if isinstance(lim.get("loggia_max"), (int, float)):
        cells = int((float(lim["loggia_max"]) + 0.01) / 0.390625)
        out += (f" The loggia of this apartment has at most {lim['loggia_max']:g} m² (the line Largest loggia; {cells} squares of the "
                "0.625 m grid): draw it 3 by 4 squares (4.69 m²)" + (", or 4 by 4 (6.25 m²) where the rooms need that square "
                "to stay under their maximum" if cells >= 16 else "") + ", never larger.")
    return out


def words_for(item: dict, mode: str, last: dict | None, start: str = "new", limits: dict | None = None) -> dict:
    """The task's title, summary and instructions (the designer reads summary and instructions as its message).
    `limits`: the sizes of the project's criteria for this apartment (`Studio.limits`), said in numbers."""
    apt, typ = item["apartment"], item.get("type") or "apartment"
    area = f" of {item['area']:.1f} m²" if isinstance(item.get("area"), (int, float)) else ""
    if mode == "fill":
        summary = (f"Design a new interior for apartment {apt}, a {typ}{area}. The archive has no complying interior of this "
                   "shape; a good design is added to the archive and reused for every apartment of this shape.")
        ins = ("Design the apartment so that the plan is valid, reaches the target and meets every ticked criterion of the "
               "design files. Hand in one plan. Where the criteria hold the line Apartment living area: the loggia counts with "
               "half its area and that half comes on top of the maximum, so only the rooms and the storage room press on the "
               "maximum: with too much living area take floor from the rooms, with too little keep the loggia at its minimum size."
               + limit_words(limits))
        k = int(item.get("variant") or 1)
        if k > 1:
            summary = (f"Design another interior for apartment {apt}, a {typ}{area}: variant {k}. The archive holds {k - 1} complying "
                       f"interior{'s' if k > 2 else ''} of this shape already; the architect wants a clearly different one to choose from.")
            ins += (" It must differ clearly from the interiors of this shape that exist"
                    + (" (your brief lists the existing designs of this apartment)" if start == "differ" else "")
                    + ": another place for the living room and its loggia, another order of the rooms along the facades, another "
                    "hall. A mirrored copy, or the same plan with a wall moved, is not taken: a design that looks like an existing "
                    "one (most of its floor in the same room type) is refused.")
        if last and last.get("failed"):
            ins += " An earlier design of this run failed these checks: " + "; ".join(plain_why(f.get("why")) or str(f.get("id")) for f in last["failed"]) + "."
        return {"title": f"Archive fill: {apt} ({typ})", "summary": summary, "instructions": ins}
    fails = (last.get("failed") if last and last.get("failed") else None) or item.get("failing") or []
    lines = "\n".join(f"- {plain_why(f.get('why')) or f.get('id')} ({f.get('id')})" for f in fails)
    summary = (f"The criteria of the project changed and the interior of apartment {apt}, a {typ}{area}, no longer complies. "
               "Change the plan so that it complies again.")
    ins = ("Change the plan so that it passes these checks (the check below names the rooms):\n" + lines +
           "\nA room that is too small grows at the cost of its neighbours; a missing room type is added as a room of its own, "
           "inside the apartment's outline. Keep the room programme, the entrance and everything these checks do not need changed. "
           "The plan must be valid and reach the target.")
    return {"title": f"Archive adapt: {apt} ({typ})", "summary": summary, "instructions": ins}


class Run:
    """One run in its own folder: the state, the scheduling within the bounds, the judging and the report."""

    def __init__(self, folder, studio=None, log=None, sleep=time.sleep, clock=time.time):
        self.folder = Path(folder)
        self.studio = studio or Studio()
        self.log = log or (lambda s: print(s, flush=True))
        self.sleep, self.clock = sleep, clock
        self.did = 0                    # tasks started or settled by this start
        self.state: dict | None = read_json(self.folder / STATE)
        from . import formats as FM
        if self.state is not None and not FM.same(self.state.get("format"), FORMAT):
            raise FillError(f"{self.folder / STATE} is not a state of this command")

    # the state
    def save(self) -> None:
        write_json(self.folder / STATE, self.state)

    @property
    def opts(self) -> dict:
        return self.state["options"]

    def home(self) -> Path:
        return Path(self.state["archive_home"])

    def prepare(self, mode: str, projects: list, home: Path, options: dict, dry: bool = False) -> list[dict]:
        """A new run's state from the projects' surveys, or the state of an earlier start checked against what was
        asked now. Returns the items. With `dry` nothing is written."""
        projects = [str(Path(p).expanduser().resolve()) for p in projects]
        if self.state is not None:
            st = self.state
            if st["mode"] != mode or st["projects"] != projects or Path(st["archive_home"]) != Path(home):
                raise FillError(f"{self.folder} holds a run of mode {st['mode']} on other projects or another archive home; "
                                "give the same mode, projects and archive home to go on, or another --run folder")
            for k in ("agents", "side_by_side", "max_attempts", "max_usd", "max_min", "place"):
                if options.get(k) is not None:
                    st["options"][k] = options[k]         # the bounds may be changed between starts; the rest stays
            return st["items"]
        opts = dict(DEFAULTS, **{k: v for k, v in options.items() if v is not None})
        self.studio.use_home(home, self.folder / SETTINGS)
        surveys = []
        for p in projects:
            self.log(f"reading {Path(p).name}")
            surveys.append(self.studio.survey(p, None, opts["variants"]) if int(opts["variants"] or 1) > 1 else self.studio.survey(p, None))
        items = worklist(mode, surveys, opts["only"], opts["limit"], opts["variants"])
        self.state = {"format": FORMAT, "mode": mode, "created": now(), "archive_home": str(home), "projects": projects,
                      "options": opts, "starts": [], "elapsed_s": 0.0, "halt": None,
                      "before": {s["project"]: s for s in surveys}, "after": None, "placed": None, "items": items, "finished": None}
        if not dry:
            self.save()
        return items

    # the money and the time
    def spent(self) -> dict:
        """{recorded, assumed, total}: the cost the agents' runs recorded, and for every run without a recorded cost
        (stopped at its limit) the mean of the recorded ones, or the estimate while nothing is recorded."""
        rec, blank = [], 0
        for it in self.state["items"]:
            for t in it["tries"]:
                for r in t.get("runs") or []:
                    if isinstance(r.get("cost_usd"), (int, float)):
                        rec.append(float(r["cost_usd"]))
                    else:
                        blank += 1
        per = (sum(rec) / len(rec)) if rec else float(self.opts["est_usd"])
        return {"recorded": round(sum(rec), 4), "assumed": round(blank * per, 4), "total": round(sum(rec) + blank * per, 4), "per_run": round(per, 4)}

    def runs_used(self, it: dict) -> int:
        if self.state["mode"] == "adapt":
            return len(it["tries"])
        return sum(max(1, len(t.get("runs") or [])) if t.get("finished") else self.opts["side_by_side"] for t in it["tries"])

    def left_min(self) -> float:
        return float(self.opts["max_min"]) - (self.state["elapsed_s"] + (self.clock() - self._t0)) / 60.0

    def can_start(self, it: dict, running: int) -> tuple[bool, str | None]:
        """(start a task for the item now, why not for good). (False, None): not now, perhaps later."""
        o = self.opts
        side = int(o["side_by_side"]) if self.state["mode"] == "fill" else 1
        if self.state.get("halt"):
            return False, self.state["halt"]
        if it.get("after"):                 # a later variant: when the one before it is in the archive
            prev = next((x for x in self.state["items"] if x["key"] == it["after"]), None)
            if prev is not None and prev["status"] != "done":
                return False, None
            if prev is not None and prev.get("verdict") not in ("added", "in the archive already"):
                return False, f"variant {int(it.get('variant') or 2) - 1} of this shape was not made"
        if self.runs_used(it) + side > int(o["max_attempts"]):
            return False, f"tried {self.runs_used(it)} of at most {o['max_attempts']} times"
        if self.left_min() < MIN_LEFT_MIN:
            return False, f"the time ceiling of {o['max_min']:g} minutes"
        sp = self.spent()
        live = sum(side for x in self.state["items"] if x["status"] == "running")
        if sp["total"] + (live + side) * max(sp["per_run"], 0.01) > float(o["max_usd"]):
            if live:
                return False, None      # what runs may cost less than assumed: looked at again when it has ended
            return False, f"the cost ceiling of {o['max_usd']:g} USD ({sp['total']:.2f} USD spent)"
        if (running + 1) * side > max(int(o["agents"]), side):
            return False, None
        return True, None

    def settings_for(self, it: dict) -> dict:
        """The agent settings of the next task (the run's own file): the efforts and limits asked for, the time limits
        cut to the run's time left, a retry only where the attempts and the time allow one."""
        o = self.opts
        left = self.left_min() - MEASURE_MIN
        if self.state["mode"] == "adapt":
            doc = {"adapt.fast": True, "adapt.limit_min": round(max(1.0, min(float(o["adapt_min"]), left)), 2),
                   "adapt.repair_rounds": int(o["adapt_repairs"]), "adapt.max_checks": int(o["adapt_checks"]), "effort.design": o["adapt_effort"]}
        else:
            side = int(o["side_by_side"])
            first = max(1.0, min(float(o["first_min"]), left))
            retry = min(float(o["retry_min"]), left - first - MEASURE_MIN)
            again = self.runs_used(it) + side + 1 <= int(o["max_attempts"]) and retry >= MIN_LEFT_MIN
            doc = {"design.parallel": side, "design.first_min": round(first, 2), "design.retry_min": round(max(1.0, retry), 2),
                   "design.retries": 1 if again else 0, "design.max_checks": int(o.get("design_checks") or DEFAULTS["design_checks"]),
                   "effort.design": o["first_effort"], "effort.design_retry": o["retry_effort"]}
        if o.get("model"):
            doc["model.design"] = o["model"]
        return doc

    # one task
    def start_try(self, it: dict) -> None:
        mode = self.state["mode"]
        self.did += 1
        last = next((t for t in reversed(it["tries"]) if t.get("failed")), None)
        start = "differ" if mode == "fill" and int(it.get("variant") or 1) > 1 else "new"   # a later variant is shown the apartment's designs
        if mode == "adapt":
            good = next((t for t in reversed(it["tries"]) if t.get("design") and t.get("valid")), None)
            start = good["design"] if good else "accepted"       # go on from a valid step of this run, else from the interior in use
        settings = self.settings_for(it)
        limits = None
        if mode == "fill":              # the criteria's sizes in numbers (a studio of the tests may have none)
            try:
                limits = self.studio.limits(it["project"], it.get("type"))
            except Exception:   # noqa: BLE001  (the task is given without the numbers; the criteria file holds them)
                limits = None
        try:
            try:
                jid = self.studio.propose(it["project"], it, mode, start, words_for(it, mode, last, start, limits))
            except Exception:   # noqa: BLE001
                if start != "differ":
                    raise
                start = "new"           # the project holds no design of this apartment to show (the archive's came from elsewhere)
                jid = self.studio.propose(it["project"], it, mode, start, words_for(it, mode, last, start, limits))
        except Exception as e:   # noqa: BLE001  (the studio refused the task: said, not tried again)
            it.update(status="done", verdict="open", reason=f"the task could not be made: {e}")
            self.save()
            return
        t = {"job": jid, "start": start, "started": now(), "settings": settings, "finished": None}
        it["tries"].append(t)
        it["status"] = "proposed"
        self.save()                             # the job's id is on file before it runs: a second start finds it
        write_json(self.folder / SETTINGS, settings)
        try:
            self.studio.confirm(it["project"], jid)
        except Exception as e:   # noqa: BLE001
            t.update(finished=now(), state="failed", error=f"not started: {e}", runs=[])
            it.update(status="done", verdict="open", reason=f"the task could not be started: {e}")
            self.save()
            return
        it["status"] = "running"
        self.save()
        self.log(f"  {Path(it['project']).name} {it['apartment']}: {jid} started ({start})")

    def take(self, it: dict) -> None:
        """A task has ended: what it left is read (its runs, their cost, a usage stop). Quick; `settle` follows."""
        t = it["tries"][-1]
        res = self.studio.result(it["project"], t["job"], it["apartment"])
        t.update(finished=now(), state=res["state"], error=res.get("error"), seconds=res.get("seconds"), runs=res.get("runs") or [],
                 cost_usd=res.get("cost_usd"), design=res.get("design"))
        if res.get("usage_stop"):
            self.state["halt"] = "an agent stopped on a usage or credit limit"
        it["status"] = "ended"
        self.save()

    def settle(self, it: dict) -> None:
        """An ended task's design judged, a complying one added; else the item waits for its next try."""
        t = res = it["tries"][-1]
        self.did += 1
        name = f"{Path(it['project']).name} {it['apartment']}"
        if res.get("design"):
            v = self.studio.judge(it["project"], res["design"])
            t.update(valid=v.get("valid"), target=v.get("target"), complies=bool(v.get("complies")), failed=v.get("failed") or [],
                     furniture_score=v.get("furniture_score"))
            if v.get("complies"):
                try:
                    a = (self.studio.add(it["project"], res["design"], self.home(), near_ok=False) if int(it.get("variant") or 1) > 1
                         else self.studio.add(it["project"], res["design"], self.home()))
                except Exception as e:   # noqa: BLE001
                    a = {"status": "failed", "problems": [f"{type(e).__name__}: {e}"]}
                if a.get("status") == "left_out":           # a later variant that looks like an existing interior: not taken
                    pc = f"{float(a['agreement']) * 100:.0f} % of its floor" if isinstance(a.get("agreement"), (int, float)) else "most of its floor"
                    t["failed"] = [{"id": "variant", "why": f"the design looks like an existing interior of this shape ({pc} has the same "
                                                           "room type); a variant must differ clearly"}]
                    t["why"] = f"complies, but is no new variant: it looks like the archive's {str(a.get('near'))[:12]} ({pc} alike)"
                    it["status"] = "pending"
                    self.log(f"  {name}: {t['job']} {t['why'][:160]}")
                    self.save()
                    return
                it["archive"] = dict(a, design=res["design"])
                if a.get("status") in ("new", "near") and not a.get("problems"):
                    it.update(status="done", verdict="added", reason=None if a["status"] == "new" else f"looks like the archive's {str(a.get('near'))[:12]}, added with that link")
                elif a.get("status") == "exact" and not a.get("problems"):
                    it.update(status="done", verdict="in the archive already", reason="the same drawing is in the archive: recorded as one more use")
                else:
                    it.update(status="done", verdict="open", reason="complies, but the archive did not take it: " + "; ".join(a.get("problems") or [str(a.get("status"))]))
                self.log(f"  {name}: {t['job']} complies, {it['verdict']}" + (f" ({str(a.get('hash'))[:12]})" if a.get("hash") else ""))
                self.save()
                return
            why = "; ".join(plain_why(f.get("why")) or str(f.get("id")) for f in t["failed"]) or str(v.get("outcome"))
            t["why"] = ("valid, but does not comply: " if v.get("valid") else "not valid: ") + why
        else:
            t["why"] = res.get("error") or ("no plan" if res.get("state") == "done" else f"the task ended {res.get('state')}")
        it["status"] = "pending"
        self.log(f"  {name}: {t['job']} {t['why'][:160]}")
        self.save()

    def close_open(self) -> None:
        """Every item that will not be tried again gets its verdict and the reason."""
        for it in self.state["items"]:
            if it["status"] != "pending":
                continue
            ok, why = self.can_start(it, 0)
            if ok or why is None:
                continue
            last = it["tries"][-1] if it["tries"] else None
            it.update(status="done", verdict="open", reason=(f"{last['why']}; " if last and last.get("why") else "not tried: " if not last else "") + why)
        self.save()

    # the loop
    def start_pending(self, running: list) -> None:
        """Tasks for the pending items while places, attempts, money and time allow: a shape not tried yet before a
        second try."""
        for it in sorted(self.state["items"], key=lambda x: len(x["tries"])):
            if it["status"] == "pending":
                ok, _why = self.can_start(it, len(running))
                if ok:
                    self.start_try(it)
                    if it["status"] == "running":
                        running.append(it)

    def work(self) -> None:
        st = self.state
        self._t0 = self.clock()
        start = {"at": now(), "ended": None}
        st["starts"].append(start)
        st["halt"] = None
        self.studio.use_home(self.home(), self.folder / SETTINGS)
        for p in st["projects"]:
            self.studio.adopt(p)
        for it in st["items"]:
            if it["status"] == "ended":             # an earlier start ended between reading a task's result and judging it
                self.settle(it)
            if it["status"] == "proposed":          # an earlier start ended between the proposal and its confirm
                t = it["tries"][-1]
                if self.studio.job_state(it["project"], t["job"]) == "proposed":
                    write_json(self.folder / SETTINGS, t.get("settings") or {})
                    self.studio.confirm(it["project"], t["job"])
                it["status"] = "running"
        self.save()
        try:
            while True:
                self.studio.tick()
                for it in st["items"]:
                    if it["status"] == "running" and self.studio.job_state(it["project"], it["tries"][-1]["job"]) in JOB_FINAL + ("missing",):
                        self.take(it)
                ended = [it for it in st["items"] if it["status"] == "ended"]
                running = [it for it in st["items"] if it["status"] == "running"]
                # the places the ended tasks left are given away before their designs are judged and added: that takes up
                # to a minute per design (pilot A), and no designer should wait for it
                self.start_pending(running)
                for it in ended:
                    self.settle(it)
                if running and self.left_min() <= 0:
                    self.log(f"the time ceiling of {self.opts['max_min']:g} minutes is reached: {len(running)} running tasks are stopped")
                    for it in running:
                        self.studio.stop(it["project"], it["tries"][-1]["job"])
                    for _ in range(60):
                        if all(self.studio.job_state(it["project"], it["tries"][-1]["job"]) in JOB_FINAL + ("missing",) for it in running):
                            break
                        self.sleep(POLL_S)
                    for it in running:
                        self.take(it)
                        self.settle(it)
                    running = []
                self.start_pending(running)
                self.close_open()
                if not running and not any(it["status"] == "pending" for it in st["items"]):
                    break
                self.sleep(POLL_S)
        finally:
            st["elapsed_s"] = round(st["elapsed_s"] + (self.clock() - self._t0), 1)
            start["ended"] = now()
            self._t0 = self.clock()
            self.save()

    def prove(self) -> None:
        """After the tasks: every added design looked up again in the archive alone, the studio's own fill when asked
        for (`--place`), and the projects read again."""
        st = self.state
        for it in st["items"]:
            a = it.get("archive") or {}
            if it.get("verdict") in ("added", "in the archive already") and a.get("hash") and it.get("found") is None:
                try:
                    it["found"] = self.studio.found(it["project"], it["subdivision"], it["apartment"], a["hash"])
                except Exception as e:   # noqa: BLE001
                    it["found"] = {"found": None, "error": f"{type(e).__name__}: {e}"}
                self.log(f"  {Path(it['project']).name} {it['apartment']}: the archive's look " +
                         ("finds it" if it["found"].get("found") else f"does not find it ({it['found'].get('error') or 'not among the complying'})"))
                self.save()
        if self.opts.get("place") and st.get("placed") is None:
            st["placed"] = {}
            scope = "empty" if st["mode"] == "fill" else "unlocked"
            for p in st["projects"]:
                sid = (st["before"].get(p) or {}).get("subdivision")
                try:
                    st["placed"][p] = self.studio.place(p, sid, scope, self.log)
                except Exception as e:   # noqa: BLE001
                    st["placed"][p] = {"state": "failed", "error": f"{type(e).__name__}: {e}", "scope": scope}
                self.save()
        st["after"] = {}
        for p in st["projects"]:
            self.log(f"reading {Path(p).name} again")
            st["after"][p] = self.studio.survey(p, None)
        if self.did or not st.get("finished"):      # a later start that found nothing to do leaves the run's end as it was
            st["finished"] = now()
        self.save()

    # the report
    def report(self) -> dict:
        st = self.state
        rows = []
        for it in st["items"]:
            runs = [r for t in it["tries"] for r in t.get("runs") or []]
            costs = [r["cost_usd"] for r in runs if isinstance(r.get("cost_usd"), (int, float))]
            a = it.get("archive") or {}
            rows.append({"project": Path(it["project"]).name, "apartment": it["apartment"],
                         "also": [f"{Path(x['project']).name} {x['apartment']}" if x["project"] != it["project"] else x["apartment"] for x in it["also"]],
                         "type": it.get("type"), "area": it.get("area"), "why": it.get("why"), "base": it.get("base"),
                         "variant": it.get("variant"), "tasks": [t["job"] for t in it["tries"]], "attempts": len(runs) if st["mode"] == "fill" else len(it["tries"]),
                         "agent_runs": len(runs), "seconds": round(sum(float(t.get("seconds") or 0) for t in it["tries"]), 1),
                         "cost_usd": round(sum(costs), 4) if costs else None, "cost_unrecorded_runs": len(runs) - len(costs),
                         "verdict": it.get("verdict") or it["status"], "reason": it.get("reason"),
                         "archive_id": a.get("hash") if it.get("verdict") in ("added", "in the archive already") else None,
                         "archive_status": a.get("status"), "occurrence": a.get("occ_id"), "design": a.get("design"),
                         "found_again": (it.get("found") or {}).get("found") if it.get("found") else None,
                         "runs": [{k: r.get(k) for k in ("n", "effort", "seconds", "cost_usd", "valid", "target", "note")} for r in runs]})
        sp = self.spent()
        added = [r for r in rows if r["verdict"] == "added"]
        projects = {}
        for p in st["projects"]:
            b, a = st["before"].get(p), (st.get("after") or {}).get(p)
            projects[Path(p).name] = {"before": counts(b) if b else None, "after": counts(a) if a else None,
                                      "placed": (st.get("placed") or {}).get(p)}
        return {"format": REPORT_FORMAT, "mode": st["mode"], "created": st["created"], "finished": st.get("finished"),
                "archive_home": Path(st["archive_home"]).name, "options": st["options"], "starts": st["starts"],
                "totals": {"shapes": len(rows), "apartments": len(rows) + sum(len(r["also"]) for r in rows), "added": len(added),
                           "in_archive_already": sum(1 for r in rows if r["verdict"] == "in the archive already"),
                           "open": sum(1 for r in rows if r["verdict"] == "open"),
                           "not_ended": sum(1 for r in rows if r["verdict"] in ("pending", "proposed", "running", "ended")),
                           "agent_runs": sum(r["agent_runs"] for r in rows), "task_seconds": round(sum(r["seconds"] for r in rows), 1),
                           "wall_minutes": round(st["elapsed_s"] / 60.0, 1), "cost_usd_recorded": sp["recorded"],
                           "cost_usd_assumed_for_unrecorded_runs": sp["assumed"], "found_again": sum(1 for r in rows if r["found_again"] is True)},
                "halt": st.get("halt"), "shapes": rows, "open": [{"project": r["project"], "apartment": r["apartment"], "why": r["reason"]} for r in rows if r["verdict"] == "open"],
                "projects": projects}

    def write_report(self) -> dict:
        rep = self.report()
        write_json(self.folder / "report.json", rep)
        (self.folder / "report.txt").write_bytes(report_text(rep).encode("utf-8"))
        return rep


def _money(v) -> str:
    return "-" if v is None else f"{v:.2f}"


def table(items: list[dict]) -> str:
    """The worklist as text (the dry run's output)."""
    L = [f"{'project':<22} {'apartment':<9} {'type':<5} {'m²':>6}  also for / why"]
    for it in items:
        also = ", ".join(f"{Path(x['project']).name} {x['apartment']}" if x["project"] != it["project"] else x["apartment"] for x in it["also"])
        area = f"{it['area']:.1f}" if isinstance(it.get("area"), (int, float)) else "-"
        L.append(f"{Path(it['project']).name[:22]:<22} {it['apartment']:<9} {str(it.get('type') or '-'):<5} {area:>6}  "
                 + (f"also {also}; " if also else "") + str(it.get("why") or ""))
    return "\n".join(L)


def report_text(rep: dict) -> str:
    t = rep["totals"]
    L = [f"Archive {rep['mode']} run, started {rep['created']}, " + (f"ended {rep['finished']}" if rep.get("finished") else "not ended"),
         f"Archive home: {rep['archive_home']}",
         f"{t['shapes']} shapes ({t['apartments']} apartments): {t['added']} added, {t['in_archive_already']} in the archive already, "
         f"{t['open']} open, {t['not_ended']} not ended",
         f"{t['agent_runs']} agent runs, {t['wall_minutes']} minutes, {t['cost_usd_recorded']:.2f} USD recorded"
         + (f" (plus {t['cost_usd_assumed_for_unrecorded_runs']:.2f} USD assumed for runs without a recorded cost)" if t["cost_usd_assumed_for_unrecorded_runs"] else ""),
         ""]
    if rep.get("halt"):
        L += [f"Stopped early: {rep['halt']}", ""]
    L.append(f"{'project':<18} {'apartment':<9} {'type':<5} {'m²':>6} {'tries':>5} {'s':>6} {'USD':>6}  verdict")
    for r in rep["shapes"]:
        area = f"{r['area']:.1f}" if isinstance(r.get("area"), (int, float)) else "-"
        v = r["verdict"] + (f" as {r['archive_id'][:12]}" if r.get("archive_id") else "") + (", found again" if r.get("found_again") else "")
        if r.get("reason"):
            v += f": {r['reason']}"
        if r.get("variant"):
            v = f"variant {r['variant']}: {v}"
        L.append(f"{r['project'][:18]:<18} {r['apartment']:<9} {str(r.get('type') or '-'):<5} {area:>6} {r['attempts']:>5} {r['seconds']:>6.0f} {_money(r['cost_usd']):>6}  {v}")
        if r["also"]:
            L.append(f"{'':<18} also for {', '.join(r['also'])}")
    L.append("")
    for name, p in rep["projects"].items():
        b, a = p.get("before"), p.get("after")
        line = f"{name}: "
        if b:
            line += f"before {b['complying']} of {b['apartments']} with a complying interior in use, {b['found']} more the archive can serve, {b['open']} open"
        if a:
            line += f"; after {a['complying']} of {a['apartments']} in use, {a['found']} more the archive can serve, {a['open']} open"
        if p.get("placed"):
            pl = p["placed"]
            line += f"; the studio's fill {pl.get('run') or ''} ({pl.get('scope')}): " + (f"{pl.get('filled')} filled, {pl.get('empty')} empty" if pl.get("state") == "done" else f"{pl.get('state')}: {pl.get('error')}")
        L.append(line)
    return "\n".join(L) + "\n"


# ---------------------------------------------------------------------------------------------- the command line --

def add_arguments(sp) -> None:
    sp.add_argument("what", choices=["fill", "adapt", "copy", "report", "stop"],
                    help="fill: design the apartments without a complying interior; adapt: change the interiors in use that no "
                         "longer comply; copy: make a throwaway copy of an archive home; report: write the report of a run again; "
                         "stop: stop the running tasks of a run")
    sp.add_argument("--project", action="append", default=[], help="a project folder with a floor plan in use (several times)")
    sp.add_argument("--archive-home", help="the archive home to add to: a copy made by `archive-fill copy`")
    sp.add_argument("--run", help="the run's own folder (state, report); a second start with the same folder goes on")
    sp.add_argument("--only", action="append", default=[], help="only these apartments: F2-03, or <project folder name>:F2-03 (several times)")
    sp.add_argument("--limit", type=int, help="at most this many shapes")
    sp.add_argument("--variants", type=int, help="fill: this many complying interiors per shape in the archive; the missing ones are designed "
                                                 "one after the other, each clearly different from the ones before (default 1)")
    sp.add_argument("--agents", type=int, help=f"designer processes at once (default {DEFAULTS['agents']})")
    sp.add_argument("--max-attempts", type=int, help="per shape: designer runs (fill) or tasks (adapt) at most "
                                                     f"(default {DEFAULTS['max_attempts']})")
    sp.add_argument("--max-usd", type=float, help=f"the cost ceiling of the whole run (default {DEFAULTS['max_usd']:g})")
    sp.add_argument("--max-min", type=float, help=f"the time ceiling of the whole run in minutes, over all its starts (default {DEFAULTS['max_min']:g})")
    sp.add_argument("--est-usd", type=float, help=f"the cost assumed for one agent run while none is recorded (default {DEFAULTS['est_usd']:g})")
    sp.add_argument("--side-by-side", type=int, help="fill: designers started together for one shape, the first complying plan taken (default 1)")
    sp.add_argument("--first-effort", help=f"fill: the effort of the first attempt (default {DEFAULTS['first_effort']})")
    sp.add_argument("--first-min", type=float, help=f"fill: the time limit of the first attempt in minutes (default {DEFAULTS['first_min']:g})")
    sp.add_argument("--retry-effort", help=f"fill: the effort of the retry (default {DEFAULTS['retry_effort']})")
    sp.add_argument("--retry-min", type=float, help=f"fill: the time limit of the retry in minutes (default {DEFAULTS['retry_min']:g})")
    sp.add_argument("--design-checks", type=int, help="fill: different drawings one designer run may check "
                                                      f"(default {DEFAULTS['design_checks']})")
    sp.add_argument("--adapt-effort", help=f"adapt: the effort of the task (default {DEFAULTS['adapt_effort']})")
    sp.add_argument("--adapt-min", type=float, help=f"adapt: the time limit of one task in minutes (default {DEFAULTS['adapt_min']:g})")
    sp.add_argument("--adapt-repairs", type=int, help=f"adapt: repair rounds within a task (default {DEFAULTS['adapt_repairs']})")
    sp.add_argument("--model", help="the designing model (default: the studio's, Claude Opus)")
    sp.add_argument("--place", action="store_true", default=None, help="after the tasks run the studio's own fill on each project (it needs Structure Check)")
    sp.add_argument("--dry-run", action="store_true", help="only list what would be designed; nothing is started or written")
    sp.add_argument("--write-real-archive", action="store_true",
                    help="write an archive home that is not a marked copy. Only with the project lead's decision.")
    sp.add_argument("--from", dest="src", help="copy: the archive home to copy")
    sp.add_argument("--to", dest="dst", help="copy: the new folder")
    sp.set_defaults(func=main)


def options_of(a) -> dict:
    o = {k: getattr(a, k, None) for k in ("agents", "max_attempts", "max_usd", "max_min", "est_usd", "side_by_side", "first_effort",
                                          "first_min", "retry_effort", "retry_min", "design_checks", "adapt_effort", "adapt_min", "adapt_repairs", "model",
                                          "place", "limit", "variants")}
    o["only"] = list(a.only) or None
    if o["variants"] is not None and not 1 <= o["variants"] <= 6:
        raise FillError("--variants must be between 1 and 6")
    for k in ("agents", "max_attempts", "side_by_side"):
        if o[k] is not None and not 1 <= o[k] <= 12:
            raise FillError(f"--{k.replace('_', '-')} must be between 1 and 12")
    if o["design_checks"] is not None and not 3 <= o["design_checks"] <= 24:
        raise FillError("--design-checks must be between 3 and 24")
    for k in ("first_effort", "retry_effort", "adapt_effort"):
        if o[k] is not None and o[k] not in ("low", "medium", "high", "xhigh", "max"):
            raise FillError(f"--{k.replace('_', '-')} must be one of low, medium, high, xhigh, max")
    return o


def main(a, studio=None, log=None) -> int:
    log = log or (lambda s: print(s, flush=True))
    try:
        if a.what == "copy":
            if not a.src or not a.dst:
                raise FillError("copy needs --from <archive home> and --to <new folder>")
            r = copy_home(a.src, a.dst)
            log(f"copied to {r['to']} ({r['bytes'] / 1e6:.0f} MB, {r['seconds']} s); it is marked as a copy ({MARKER})")
            return 0
        if not a.run:
            raise FillError("give the run's own folder (--run <folder>)")
        if a.what in ("report", "stop"):
            run = Run(a.run, studio, log)
            if run.state is None:
                raise FillError(f"{a.run} holds no run")
            if a.what == "stop":
                run.studio.use_home(run.home(), run.folder / SETTINGS)
                n = 0
                for it in run.state["items"]:
                    if it["status"] == "running":
                        run.studio.stop(it["project"], it["tries"][-1]["job"])
                        n += 1
                log(f"{n} running tasks were told to stop; start the run again to take their results and write the report")
                return 0
            log(report_text(run.write_report()))
            return 0
        if not a.project:
            raise FillError("give at least one project folder (--project <folder>)")
        for p in a.project:
            if not (Path(p) / "project.json").is_file():
                raise FillError(f"{p} holds no studio project")
        home = check_archive_home(a.archive_home, a.write_real_archive)
        run = Run(a.run, studio, log)
        if a.dry_run and run.state is not None:
            raise FillError(f"{a.run} holds a run already; a dry run takes a folder without one")
        items = run.prepare(a.what, a.project, home, options_of(a), dry=a.dry_run)
        if a.dry_run:
            o = run.opts
            log(f"{len(items)} shapes would be {'designed' if a.what == 'fill' else 'adapted'} "
                f"({len(items) + sum(len(x['also']) for x in items)} apartments), at most {o['max_attempts']} attempts each, "
                f"{o['agents']} agents at once, within {o['max_usd']:g} USD and {o['max_min']:g} minutes:")
            log(table(items))
            for p, s in run.state["before"].items():
                c = counts(s)
                log(f"{Path(p).name}: {c['complying']} of {c['apartments']} with a complying interior in use, {c['found']} more the "
                    f"archive can serve, {c['open']} open")
            return 0
        log(f"{a.what}: {len(items)} shapes, {sum(1 for x in items if x['status'] == 'done')} done; state in {run.folder / STATE}")
        try:
            run.work()
        except KeyboardInterrupt:
            log("interrupted: running tasks go on to their own end; start the run again to take their results, or `archive-fill stop`")
            run.write_report()
            return 130
        run.prove()
        log("")
        log(report_text(run.write_report()))
        return 0
    except FillError as e:
        print(f"archive-fill: {e}", file=sys.stderr)
        return 2
