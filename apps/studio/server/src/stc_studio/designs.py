"""Proposals and accept in the studio (DESIGN.md section 4; decisions AP12, AP13, AP14).

A proposal is one plan of a job that ended done: id `<job>/<apt>/<k>` (`J7/F2-03/A`), files
`jobs/J7/result/plans/F2-03/A.*`. Nothing replaces anything until the architect accepts it (AP12):

    subdivisions/S<n>/state.json   this module (the accept routes); a walls save writes the new subdivision's first
                                   one, a copy of the state of the subdivision it was edited from (`project.save_edited`):
        {format: stc-studio-state@1, apartments: {<apt>: {accepted: {proposal, at, outline_key} | null,
                                                               history: [{proposal, at, until, outline_key}], edits: []}}}
    jobs/J<n>/accept.json          this module only: the brief changes of a brief job the architect accepted, with the time

Accepting moves the accepted entry to the history and outdates the comments pinned on the old design
(`canvas.outdate`); going back is accepting again. A brief job's changes are applied line by line by id onto the current
brief (`brief.apply_changes`; a line changed since the job started is a conflict and is not applied).

A subdivision the architect edited from another (Walls tool, STEP2.md section 3) shows the designs of every job of its lineage
(`project.lineage`; the edits keep the apartment ids), each with `fits` against its own briefs: the designs of the
apartments they did not change fit, those of the changed ones do not (shown faded, adaptable through a job). An accept
goes into the subdivision the architect works on (`target_subdivision`).

Contract: `apartment_states(p, sid)` (the answer of the `designs` route, used by the orchestrator's view as well).
Routes: `designs`, `accept`, `accept_brief`.
"""
from __future__ import annotations

import contextlib
import hashlib
import pickle
import threading
from collections import OrderedDict
from pathlib import Path

from . import architect as AR
from . import jobs as J
from . import queue as Q
from . import texts as T
from . import words as W

PREFIX = J.PREFIX
# the kinds of job whose plans are designs of an apartment: an agent's design and archive jobs, and the architect's own interior
# edits (STEP2.md section 2, WP3); read by the designs list, accept, the sheet and reuse. The kinds the
# orchestrator may propose stay `jobs.APT_KINDS` (it cannot propose an edit).
PLAN_KINDS = ("design", "archive", "edit")
STATE_FORMAT = "stc-studio-state@1"
ACCEPT_FORMAT = "stc-studio-brief-accept@1"
_LOCK = threading.RLock()
DRAWING_KEY = "drawing_m2@1"     # part of the key of a kept drawing (H374): change it when `drawing_m2` draws differently


class AcceptError(ValueError):
    pass


def with_clear_areas(plan: dict, drawing: dict) -> dict:
    """A placed drawing of `plan` with the room inside the walls (decision AP49, H127): every room's `area_m2` is its
    floor inside the walls (`stc.plan2.clear_room` on the plan read in the model M2, an older plan through the lift; 6
    decimals, as the page's `studio/editDraw.ts` computes it), and `panel_m` the panel the walls are drawn with (the tools'
    `stc.plan2.PANEL_M`; the page reads it, H128). A plan the model cannot read keeps the areas of its cells."""
    from stc import plan2 as P
    if not drawing.get("placed"):
        return drawing
    out = dict(drawing, panel_m=P.PANEL_M)
    try:
        by = {r["room"]: r["area_m2"] for r in P.clear_rooms(P.read(P.lift(plan)), P.PANEL_M)}
    except (ValueError, KeyError, TypeError, AttributeError, IndexError):
        return out
    out["rooms"] = [dict(r, area_m2=by[r["key"]]) if r.get("key") in by else r for r in drawing.get("rooms") or []]
    return out


def drawing_m2(brief: dict, plan: dict) -> dict:
    """The plan placed in the building as `studio.designs.drawing` places it (its rooms, names, types and doors as
    stored), with its walls read in the plan's model M2 (docs/open_walls.md 1.4 and 3.3; P3, H120): for a plan with room
    lines or free-standing walls, and for an older plan read through the lift (`stc.plan2.lift`: an Open kitchen's sides
    to its living room or studio are room lines, along the whole shared boundary; the plan's file is unchanged), the
    drawing's `room_lines` (each opening, a straight run of room-line sides between two rooms) and `free_walls` (each
    straight run of a free-standing wall), [a, b] in world metres: the contract of the editor's drawing
    (`studio/editDraw.ts`), which `studio/canvasDraw.ts` `planWalls` draws dashed and as walls. The rooms keep their stored
    types (an Open kitchen keeps its name and colour; its label is "Kitchen" either way). A room may have several doors:
    each is drawn where it lies. Every room's area is its floor inside the walls, and the drawing carries the panel
    (`with_clear_areas`, AP49)."""
    from stc import plan2 as P
    from stc.floorplan import drawing as SD
    d = SD.drawing(brief, plan)
    if not d.get("placed"):
        return d
    d = with_clear_areas(plan, d)
    try:
        seen = P.lift(plan)
    except (ValueError, KeyError, TypeError, AttributeError):
        return d
    if not P.is_format2(seen):
        return d
    fr = SD._frame(brief)
    G = float(brief.get("grid_m") or 0.625)

    def W(x, y):
        return [round(fr["sx"] * (x * G + fr["ox"]), 4), round(fr["sy"] * (y * G + fr["oy"]), 4)]
    m = P.read(seen)
    lines = [[W(*o["a"]), W(*o["b"])] for o in P.openings(m)]
    free = [[W(*f["a"]), W(*f["b"])] for f in P.free_walls(m)]
    if lines:
        d["room_lines"] = lines
    if free:
        d["free_walls"] = free
    return d


def _drawing(brief: dict, plan: dict) -> dict:
    try:
        return drawing_m2(brief, plan)
    except Exception as e:   # noqa: BLE001
        return {"placed": False, "why": f"the plan could not be drawn: {e}"}


_DRAWING = _drawing


# H374: `drawing_m2` is a pure function of (brief, plan) and the slowest part of the designs read (every design is
# drawn for its row, once more for the windows' flags, the accepted one twice). The drawings of the designs read are
# kept in memory, keyed by the exact content of the brief and the plan (`repr`: the order of a dict and the type of
# every value count, so a changed file, an edit or a new job's plan is a new key and is drawn afresh; nothing to
# invalidate). Bounded, the oldest used first out; a copy is handed out (kept pickled), so a caller may change what it gets.
_KEPT: "OrderedDict[bytes, bytes | BaseException]" = OrderedDict()   # key -> the pickled drawing, or the error
_KEPT_MAX = 4096
_KEPT_LOCK = threading.Lock()
_KEPT_STATS = {"hits": 0, "misses": 0}


def _content_key(brief, plan) -> bytes | None:
    try:
        return hashlib.blake2b(repr((DRAWING_KEY, brief, plan)).encode("utf-8", "surrogatepass"), digest_size=20).digest()
    except Exception:   # noqa: BLE001  (an input repr cannot read: drawn every time)
        return None


def drawing_m2_kept(brief: dict, plan: dict) -> dict:
    """`drawing_m2(brief, plan)`, kept in memory by the content of the two (H374); a plan that cannot be drawn raises
    as `drawing_m2` does, every time."""
    key = _content_key(brief, plan)
    if key is not None:
        with _KEPT_LOCK:
            d = _KEPT.get(key)
            if d is not None:
                _KEPT.move_to_end(key)
                _KEPT_STATS["hits"] += 1
        if isinstance(d, BaseException):
            raise d.with_traceback(None)
        if d is not None:
            return pickle.loads(d)
    try:
        d = drawing_m2(brief, plan)
        kept = pickle.dumps(d, protocol=pickle.HIGHEST_PROTOCOL)
    except Exception as e:   # noqa: BLE001  (kept as the error, raised again on the next read)
        d, kept = e, e
    if key is not None:
        with _KEPT_LOCK:
            _KEPT_STATS["misses"] += 1
            _KEPT[key] = kept
            while len(_KEPT) > _KEPT_MAX:
                _KEPT.popitem(last=False)
    if isinstance(d, BaseException):
        raise d
    return d


def drawing_kept(brief: dict, plan: dict) -> dict:
    """`_drawing(brief, plan)` (a plan that cannot be drawn says why), kept in memory (`drawing_m2_kept`). A `_drawing`
    replaced by a test is called as it is (nothing kept), so the test sees what it is drawn through."""
    if _drawing is not _DRAWING:
        return _drawing(brief, plan)
    try:
        return drawing_m2_kept(brief, plan)
    except Exception as e:   # noqa: BLE001
        return {"placed": False, "why": f"the plan could not be drawn: {e}"}


def forget_kept() -> None:
    """Empty the kept drawings (tests; a process that wants the drawings made afresh)."""
    with _KEPT_LOCK:
        _KEPT.clear()
        _KEPT_STATS.update(hits=0, misses=0)


def target_subdivision(p, job_sid: str | None, sid: str | None = None) -> str | None:
    """The subdivision a design of a job on `job_sid` is accepted into and judged against: `sid` when given (`fit_of`
    refuses a design whose job lies outside its lineage), else the current subdivision when `job_sid` lies in its
    lineage (the architect works on a subdivision edited from the job's), else `job_sid` itself."""
    if sid or not job_sid:
        return sid or job_sid
    PJ = J._pj()
    try:
        cur = PJ.current(p)
        return cur if cur and job_sid in PJ.lineage(p, cur) else job_sid
    except Exception:   # noqa: BLE001  (an unreadable project file: the job's own subdivision)
        return job_sid


def state_path(p, sid: str) -> Path:
    return J._pj().subdivision_dir(p, sid) / "state.json"


def read_state(p, sid: str) -> dict:
    doc = Q.load(state_path(p, sid)) if sid else None
    if not isinstance(doc, dict):
        doc = {"format": STATE_FORMAT, "apartments": {}}
    doc.setdefault("apartments", {})
    return doc


def _job_brief(p, jid: str, apt: str) -> dict | None:
    """The brief the job's agent worked on for `apt` (not a plan's own: see `jobs.plan_brief`)."""
    return Q.load(J.job_dir(p, jid) / "agent" / "apts" / apt / "brief.json")


def with_architects_furniture(brief: dict, plan: dict, drawing: dict, program: list | None) -> list | None:
    """The furniture of a plan that holds the architect's own placement (its `furniture` part, EDITOR.md 1.4): their
    pieces in the rooms they placed, taken from the plan's metres into the world through the brief's frame, each with
    `room` (the room's name as the drawing names it), `char` and `by: "architect"`; and the program's pieces (`program`,
    world metres, None while they are made in the background) in the other rooms, a piece's room being the cell under
    the centre of its box (`furniture.room_of`). A malformed part (`edits.furniture_problems`) is left out: the
    program's pieces alone."""
    from stc.floorplan import furniture as FU
    from . import edits as ED
    legend = plan.get("legend") or {}
    fu = plan.get("furniture")
    if fu is None or ED.furniture_problems(fu, legend):
        return program
    G = float(brief.get("grid_m") or 0.625)
    rooms = fu["rooms"]
    names = {r.get("key"): r.get("name") for r in drawing.get("rooms") or []}
    out = []
    if program is not None:
        for pc, local in zip(program, FU.to_plan(brief, program) or []):
            if FU.room_of(local, plan, G) not in rooms:
                out.append(pc)
    mine = [dict(pc, room=names.get(ch) or legend.get(ch), char=ch, by=AR.ARCHITECT) for ch, pcs in rooms.items() for pc in pcs]
    return out + (FU.to_world(brief, mine) or [])


def with_door_details(plan: dict, drawing: dict) -> dict:
    """The drawing with the direction of its doors set by hand (AP30, AP60, protocol 4): `hinge` ("high": the leaf
    turns on the door's end `b`, the higher coordinate along its grid line in the plan; "low": on `a`) and `opens`
    ("from": the leaf swings into `from`, the entrance out of the apartment; "room": into its room), as the plan entry at
    the door's low end holds them (either detail makes the direction one set by hand); a door without them is drawn in
    its automatic direction by the page (`canvasDraw.planDoors`, AP60). The doors are grouped and merged as
    `studio.designs.drawing` does (the same order); a drawing whose doors do not match is returned unchanged."""
    doors = drawing.get("doors") if drawing.get("placed") else None
    if not doors:
        return drawing
    groups: dict = {}
    for d in plan.get("doors") or []:
        at = d.get("at") if isinstance(d, dict) else None
        if not (isinstance(at, (list, tuple)) and len(at) == 2):
            continue
        ax, ay = float(at[0]), float(at[1])
        seg = ("v", ax, ay - 0.5, ay + 0.5) if ax.is_integer() else ("h", ay, ax - 0.5, ax + 0.5)
        groups.setdefault((d.get("room"), d.get("from"), seg[0], seg[1]), []).append((seg[2], seg[3], d))
    found = []
    for (room, frm, _kind, _line), spans in groups.items():
        spans.sort(key=lambda s: (s[0], s[1]))
        merged = [list(spans[0])]
        for a, b, d in spans[1:]:
            if abs(a - merged[-1][1]) < 1e-9:
                merged[-1][1] = b
            else:
                merged.append([a, b, d])
        found += [(room, frm, m[2]) for m in merged]
    if len(found) != len(doors) or any(f[0] != x.get("room") or f[1] != x.get("from") for f, x in zip(found, doors)):
        return drawing
    out = []
    for (_r, _f, d), x in zip(found, doors):
        x = dict(x)
        if d.get("hinge") in ("low", "high"):
            x["hinge"] = d["hinge"]
        if d.get("opens") in ("room", "from"):
            x["opens"] = d["opens"]
        out.append(x)
    return dict(drawing, doors=out)


def proposal_drawing(p, pid: str) -> dict:
    """The plan placed on its apartment's outline in the building, through the brief the job used; with `furniture`,
    the furniture program's pieces placed the same way (H059, `stc.floorplan.furniture`, with the job's zone list),
    computed once, lazily, and kept in the project's rebuildable cache `cache/furniture/<job>/<apt>/<k>.json` (never in
    `jobs/`: a job's folder is its record); None for a plan without measures, or while it is furnished in the
    background. A plan with the architect's own placement (its `furniture` part) has their pieces in their rooms and the
    program's in the others (`with_architects_furniture`; their alone while the program's are made in the background). A
    door's optional details (AP30) are on its door of the drawing (`with_door_details`)."""
    jid, apt, k = J.parse_proposal(pid)
    brief = J.plan_brief(p, pid) or {}          # the brief the plan was measured on (a walls option's own, else the job's)
    plan = Q.load(J.plan_path(p, pid)) or {}
    d = drawing_kept(brief, plan)                # kept in memory by the content of the two (H374)
    try:
        d = with_door_details(plan, d)
    except Exception:   # noqa: BLE001  (drawn with the default swing)
        pass
    if d.get("placed"):
        d["furniture"] = None
        if J.plan_path(p, pid, "measures").is_file():
            try:
                from stc.floorplan import furniture as FU
                from stc.floorplan import zones as Z
                d["furniture"] = FU.for_plan(brief, plan, Path(p) / "cache" / "furniture" / jid / apt / f"{k}.json",
                                             Z.load_for(J.job_dir(p, jid) / "agent"))
            except Exception:   # noqa: BLE001  (the plan is drawn without furniture)
                d["furniture"] = None
            if plan.get("furniture") is not None:
                try:
                    d["furniture"] = with_architects_furniture(brief, plan, d, d["furniture"])
                except Exception:   # noqa: BLE001  (drawn with the program's furniture alone)
                    pass
    return d


def job_outline_key(p, jid: str, job: dict | None, apt: str, k: str | None = None) -> str | None:
    """The outline key the plans of `apt` in job `jid` were made for: stored in the job record at confirm, else taken
    from the brief the job used. With the letter `k` of one plan, the key of that plan's brief (`jobs.plan_brief`) when
    the plan has a brief of its own (a plan of a walls option, STEP3.md section 3), else the above."""
    if k:
        pid = f"{jid}/{apt}/{k}"
        if (J.job_dir(p, jid) / "result" / "plans" / apt / f"{k}.brief.json").is_file():
            own = J.plan_brief(p, pid)
            if isinstance(own, dict) and own:
                return J._pj().outline_key(own)
    key = next((a.get("outline_key") for a in (job or {}).get("apartments") or []
                if isinstance(a, dict) and a.get("id") == apt), None)
    if not key:
        b = _job_brief(p, jid, apt)
        key = J._pj().outline_key(b) if isinstance(b, dict) and b else None
    return key


def current_outline_key(p, sid: str, apt: str) -> str | None:
    try:
        return J._pj().outline_key(J._pj().apartment_brief(p, sid, apt))
    except Exception:   # noqa: BLE001
        return None


def fit_of(p, pid: str, sid: str, apt: str, key_now: str | None = None, job: dict | None = None) -> dict:
    """Whether design `pid` can be applied to apartment `apt` of subdivision `sid` now (decision AP20): `fits` (its
    outline key equals the one of the apartment's current brief; None when one of the two is unknown) and `why` (the
    reason it cannot be applied, or None)."""
    parts = pid.split("/")
    jid, k = parts[0], (parts[2] if len(parts) == 3 else None)
    why = J.proposal_problem(p, pid, sid, apt)
    if job is None:
        try:
            job = J.load_job(p, jid)
        except J.JobError:
            job = {}
    key = job_outline_key(p, jid, job, apt, k)
    key_now = key_now if key_now is not None else current_outline_key(p, sid, apt)
    fits = None if not key or not key_now else key == key_now
    if fits is False and not why:
        unfit = J.walls_part("unfit_reason")      # step 3: a plan drawn for the walls of an option says which (STEP3.md 4.5)
        try:
            why = (unfit(p, pid) if unfit else None) or None
        except Exception:   # noqa: BLE001  (the list must not fail on the walls part)
            why = None
        why = why or T.soft(f"the outline of {apt} has changed since {jid} drew it", "perf.why.outline_changed", apt=apt, job=jid)
    return {"fits": fits, "why": why, "outline_key": key}


def _entry(p, pid: str, sid: str, apt: str, key_now, jobs: dict, acc: dict | None, hist: list) -> dict:
    """One row of an apartment's design list (AP20)."""
    jid, _, k = J.parse_proposal(pid)
    job = jobs.get(jid)
    if job is None:
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        jobs[jid] = job
    try:
        s = J.plan_summary(p, pid)
    except (J.JobError, OSError):
        s = {}
    st = Q.read_status(J.job_dir(p, jid)) or {}
    ag = job.get("agent") or {}
    f = fit_of(p, pid, sid, apt, key_now, job)
    return {"id": pid, "job": jid, "letter": k, "variant": f"{jid}-{k}", "title": job.get("title"), "kind": job.get("kind"),
            "agent": {"name": AR.read(ag.get("name")), "model": ag.get("model"), "effort": ag.get("effort")} if ag.get("name") else None,
            "finished": st.get("finished"), "concept": s.get("concept"), "adapted_from": s.get("adapted_from"),
            "title_code": W.TX.message_of(W.title(job.get("title"))), "concept_codes": W.codes_of(W.concept(s.get("concept"))),
            "verdict": s.get("verdict"), "reviewed": bool(s.get("reviewed")), "valid": s.get("valid"), "target": s.get("target"),
            "check": s.get("check"), "outcome": s.get("outcome"), "furniture_score": s.get("furniture_score"),
            "dark_share": s.get("dark_share"), "hall_share": s.get("hall_share"),
            "picture": {"job": jid, "path": s["picture"]} if s.get("picture") else None,
            "accepted": isinstance(acc, dict) and acc.get("proposal") == pid,
            "accepted_before": [{"at": h.get("at"), "until": h.get("until")} for h in hist if h.get("proposal") == pid],
            "fits": f["fits"], "why": f["why"], "why_code": T.message_of(f["why"]), "source": s.get("source"), "unmet": s.get("unmet"), "measured": s.get("measured"),
            "edited_from": (s.get("adapted_from") or "new") if job.get("kind") == "edit" else None,
            "plan_flags": flags_of(p, pid)}


def flags_of(p, pid: str) -> list[dict]:
    """The lines of the studio's parts about a design (EXTEND.md 3.4, E0: `plan_flags` of every registered part, through
    `extend.seams`), `[{part, words, tone}]`, shown beside the tools' check of its row; `valid` and `check` stay the
    tools'."""
    try:
        from . import seams as SM
        return SM.plan_flags(p, pid)
    except Exception:   # noqa: BLE001  (the designs list must not fail on the parts)
        return []


def design_list(p, sid: str, apt: str, proposals: list[str], st_apt: dict, key_now, jobs: dict | None = None) -> list[dict]:
    """Every design of apartment `apt` (AP20): every plan of its done design, archive and edit jobs (`PLAN_KINDS`; an
    edit's row names the design it started from in `edited_from`, "new" when it started from one room) and every design accepted
    before (and the accepted one), newest job first and a job's plans in letter order, each with its job's title, the
    variant, the agent, the tools' check (`valid`, `target`, `check` in words) and the designing agent's `outcome`, the
    review's verdict where the job had a review (null without one, DP25), accepted (now, before), whether it fits
    the current outline (with the reason when it cannot be applied) and the lines of the studio's parts about it
    (`plan_flags`, E0)."""
    jobs = {} if jobs is None else jobs
    acc = st_apt.get("accepted")
    hist = [h for h in st_apt.get("history") or [] if isinstance(h, dict) and h.get("proposal")]
    ids = list(proposals)
    for x in [h["proposal"] for h in hist] + ([acc["proposal"]] if isinstance(acc, dict) and acc.get("proposal") else []):
        if x not in ids:
            ids.append(x)
    rows = []
    for pid in ids:
        try:
            rows.append(_entry(p, pid, sid, apt, key_now, jobs, acc, hist))
        except J.JobError:
            continue
    rows.sort(key=lambda r: r["letter"])
    rows.sort(key=lambda r: int(r["job"][1:]), reverse=True)
    return rows


def apartment_states(p, sid: str) -> dict:
    """Per apartment of subdivision `sid`: see `_apartment_states`. Each file is read once (`queue.reading_once`) and
    the windows' flags of its designs read each floor's input once (`windows.flags_batch`, H374)."""
    try:
        from . import windows as WN
        batch = WN.flags_batch()
    except ImportError:
        batch = contextlib.nullcontext()
    with batch, Q.reading_once():
        return _apartment_states(p, sid)


def _apartment_states(p, sid: str) -> dict:
    """Per apartment of subdivision `sid`: the accepted design (with its drawing and its summary), `fails` (2026-12-20:
    null, or {design, reasons} when the interior in use does not comply with the criteria now, `comply.failing_in_use`), `fits` (the outline
    key of the accepted design equals the one of the apartment's current brief; step 2 draws a design that no longer
    fits faded), the history, the proposals of the done jobs (with their drawings), the jobs working on it, and
    `designs`, the list of all its designs newest first (`design_list`, AP20). The jobs are those of `sid` and of the
    subdivisions it was edited from (its lineage, STEP2.md section 3)."""
    from . import locks as LK
    p = Path(p)
    PJ = J._pj()
    st = read_state(p, sid)
    working: dict = {}
    proposals: dict = {}
    jobs: dict = {}
    lin = set(J._lineage(p, sid))
    for jid in J.job_ids(p):
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        if job.get("subdivision") not in lin:
            continue
        jobs[jid] = job
        s = J.job_state(p, jid, job)
        if s in ("waiting",) + Q.RUNNING:
            for a in job.get("apartments") or []:
                working.setdefault(a["id"], []).append(jid)
        elif s == "done" and job.get("kind") in PLAN_KINDS:
            for apt, ks in J.plan_letters(p, jid).items():
                proposals.setdefault(apt, []).extend(f"{jid}/{apt}/{k}" for k in ks)
    out = {}
    try:        # 2026-12-20: the interiors in use that do not comply, for the plan's always-on mark (stored facts only)
        from . import comply as CP
        fails = CP.failing_in_use(p, sid)
    except Exception:   # noqa: BLE001  (the designs are read all the same; the mark then says nothing)
        fails = {}
    for a in PJ.apartments(p, sid):
        apt = a["id"]
        e = (st["apartments"].get(apt) or {}) if isinstance(st["apartments"].get(apt), dict) else {}
        acc = e.get("accepted")
        acc_view, drawing, fits = None, None, None
        try:
            key_now = PJ.outline_key(PJ.apartment_brief(p, sid, apt))
        except Exception:   # noqa: BLE001
            key_now = None
        if isinstance(acc, dict) and acc.get("proposal"):
            try:
                acc_view = dict(acc, **{k: v for k, v in J.plan_summary(p, acc["proposal"]).items()
                                        if k in ("concept", "furniture_score", "verdict", "reviewed", "valid", "target", "check", "outcome",
                                                 "adapted_from", "picture", "job", "source")})
                drawing = proposal_drawing(p, acc["proposal"])
            except (J.JobError, OSError) as ex:
                acc_view = dict(acc, missing=str(ex))
            fits = None if key_now is None else acc.get("outline_key") == key_now
        props = [{"id": x, "job": x.split("/")[0], "drawing": proposal_drawing(p, x),
                  "accepted": bool(acc_view) and x == acc.get("proposal")} for x in proposals.get(apt, [])]
        # H342: the lock (IN20's automatic one or the architect's by hand) and whether the interior was taken out
        lock = LK.lock_of(p, sid, apt, e, fits=fits)
        out[apt] = {"accepted": acc_view, "drawing": drawing, "fits": fits, "outline_key": key_now, "history": list(e.get("history") or []),
                    "fails": fails.get(apt) if isinstance(acc, dict) and (fails.get(apt) or {}).get("design") == acc.get("proposal") else None,
                    "lock": lock, "taken_out": LK.taken_out_of(e), "room_locks": LK.room_locks_of(e),
                    "proposals": props, "working": working.get(apt, []),
                    "designs": design_list(p, sid, apt, proposals.get(apt, []), e, key_now, jobs)}
    return {"subdivision": sid, "lineage": J._lineage(p, sid), "apartments": out}


def accept(p, proposals=None, job: str | None = None, all_: bool = False, subdivision: str | None = None,
           record: bool = True, by_hand: bool = False) -> dict:
    """The architect accepts plans: `proposals` (ids), or every apartment's single plan of `job` (`all_`; not for a set of
    candidates). Per apartment the accepted entry moves to the history and the comments on the old design are
    outdated. Any earlier design can be accepted again. Refused while the job is not done, a plan has no measures, or
    the apartment's outline has changed since the plan was drawn (AP20: it stays listed and viewable). The accept goes
    into `subdivision`, else the subdivision the architect works on when the job's lies in its lineage (`target_subdivision`).
    Each subdivision whose designs in use changed gets a variant of its own (`variants.record`, H278), unless `record`
    is False (a fill records its whole run as one variant at its end).
    `by_hand` (the page's accept): a design a run offered or placed and the architect picks is locked by hand with it, so the
    next run keeps what they picked; any other design they pick is locked by itself (IN20, `locks.lock_of`)."""
    p = Path(p)
    if all_:
        if not job:
            raise AcceptError("accept all needs the job")
        jobd = J.load_job(p, job)
        if J.job_state(p, job, jobd) != "done":
            raise AcceptError(f"{job} has not ended done")
        letters = J.plan_letters(p, job)
        many = [a for a, ks in letters.items() if len(ks) > 1]
        if many:
            raise AcceptError(f"{job} offers candidates for {', '.join(many)}: accept one plan of each")
        if not letters:
            raise AcceptError(f"{job} has no plan to accept")
        proposals = [f"{job}/{a}/{ks[0]}" for a, ks in letters.items()]
    if not isinstance(proposals, list) or not proposals:
        raise AcceptError("give the proposals to accept, or the job with all")
    parsed, seen = [], set()
    for pid in proposals:
        jid, apt, k = J.parse_proposal(pid)
        jobd = J.load_job(p, jid)
        sid = target_subdivision(p, jobd.get("subdivision"), subdivision)
        if (sid, apt) in seen:
            raise AcceptError(f"two plans of {apt} in one accept: choose one")
        seen.add((sid, apt))
        f = fit_of(p, pid, sid, apt, job=jobd)   # done, measured, and drawn for the apartment's current outline (AP20)
        if f["why"]:
            raise AcceptError(f"{pid} cannot be accepted: {f['why']}")
        parsed.append((pid, sid, apt, f["outline_key"]))
    from . import locks as LK
    from . import variants as VA
    if record:
        for sid in dict.fromkeys(x[1] for x in parsed):
            VA.ensure_safe(p, sid)
    out: dict = {}
    # H352: the designs of one call go in use together, one write of each subdivision's state, so no reader sees some
    # of them in use and others not (a fill puts its whole run in use with one call; `variant_record` compared the
    # designs the page read mid-way with the run's node and refused them)
    states: dict = {}
    changed: set = set()
    outdated: list = []
    with _LOCK:
        for pid, sid, apt, key in parsed:
            st = states.get(sid) or states.setdefault(sid, read_state(p, sid))
            e = st["apartments"].setdefault(apt, {"accepted": None, "history": [], "edits": []})
            old = e.get("accepted")
            t = J.now()
            if not (isinstance(old, dict) and old.get("proposal") == pid):
                if isinstance(old, dict) and old.get("proposal"):
                    e.setdefault("history", []).append(dict(old, until=t))
                e["accepted"] = {"proposal": pid, "at": t, "outline_key": key}
                LK.after_accept(e)      # H342: a new design in use: the automatic lock speaks again, no longer taken out
                if by_hand and LK.needs_hand_lock(p, pid):
                    e["lock"] = True
                changed.add(sid)
                if isinstance(old, dict) and old.get("proposal"):
                    outdated.append((sid, apt, old["proposal"]))
            out.setdefault(sid, {})[apt] = e
        for sid in changed:
            Q.dump(state_path(p, sid), dict(states[sid], format=STATE_FORMAT))
    for sid, apt, old_pid in outdated:
        J._canvas().outdate(p, sid, apt, old_pid)
    if record:
        for sid in out:
            mine = [x for x in parsed if x[1] == sid]
            jobs = list(dict.fromkeys(J.parse_proposal(x[0])[0] for x in mine))
            try:
                jd = J.load_job(p, jobs[0]) if len(jobs) == 1 else {}
            except J.JobError:
                jd = {}
            by = {"kind": "accept", "jobs": jobs, "apartments": [x[2] for x in mine],
                  "proposals": [x[0] for x in mine], "title": jd.get("title"), "job_kind": jd.get("kind")}
            if isinstance(jd.get("fill"), dict) and jd["fill"].get("run"):
                by["fill"] = jd["fill"]["run"]      # an interior a fill placed or offered, put in use by hand
            VA.record_safe(p, sid, by)
    return {"subdivisions": out, "apartments": {apt: e for d in out.values() for apt, e in d.items()}}


def accept_brief(p, jid: str, lines) -> dict:
    """The architect accepts the changes of brief job `jid`: `lines` ("all", or ids `<file>:<id>` or `<id>`) applied onto the
    current brief (`brief.apply_changes`: refused while an orchestrator turn runs; replaced files kept in
    brief/.history/). Returns {applied, conflicts}."""
    p = Path(p)
    job = J.load_job(p, jid)
    if job.get("kind") != "brief":
        raise AcceptError(f"{jid} is a {job.get('kind')} job, not a brief job")
    if J.job_state(p, jid, job) != "done":
        raise AcceptError(f"{jid} has not ended done")
    doc = Q.load(J.job_dir(p, jid) / "result" / "brief_changes.json") or {}
    changes = doc.get("changes") or []
    if lines == "all":
        sel = list(changes)
    elif isinstance(lines, list) and lines:
        want = set(map(str, lines))
        sel = [c for c in changes if f"{c.get('file')}:{c.get('id')}" in want or str(c.get("id")) in want]
        found = {f"{c.get('file')}:{c.get('id')}" for c in sel} | {str(c.get("id")) for c in sel}
        missing = sorted(want - found)
        if missing:
            raise AcceptError(f"{jid} changed no line {', '.join(missing)}")
    else:
        raise AcceptError('give the lines to accept (their ids) or "all"')
    if not sel:
        return {"applied": [], "conflicts": []}
    r = J._brief().apply_changes(p, sel)
    with _LOCK:
        f = J.job_dir(p, jid) / "accept.json"
        acc = Q.load(f) or {"format": ACCEPT_FORMAT, "job": jid, "accepts": []}
        acc["accepts"].append({"at": J.now(), "applied": [f"{c['file']}:{c['id']}" for c in r.get("applied") or []],
                               "conflicts": [{"line": f"{c['file']}:{c['id']}", "why": c.get("why")} for c in r.get("conflicts") or []]})
        Q.dump(f, acc)
    return r


def accepted_lines(p, jid: str) -> set:
    acc = Q.load(J.job_dir(p, jid) / "accept.json") or {}
    return {x for a in acc.get("accepts") or [] for x in a.get("applied") or []}


# ------------------------------------------------------------------------------------------------------- routes --

def _designs(query, body):
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or J._pj().current(p)
    if not sid:
        raise AcceptError("the project has no subdivision yet")
    from stc.floorplan import furniture as FU
    with FU.budget():   # H059: furniture not kept yet is computed at once for a moment, the rest in the background
        return 200, apartment_states(p, sid)


# H374: the designs read runs outside the app's lock (`app.call_route`, H370), so the run's polls do not wait behind it
# nor it behind them. It is read-only: it writes nothing in the project but the furniture of a plan not furnished yet
# into the rebuildable `cache/furniture/` (`furniture.for_plan`, under that module's own lock, as its background worker
# does outside any route), each file atomically (`queue.dump`, `project.write_json`, which retry while a reader holds
# the file). Its shared state is locked or per thread: the kept drawings and flags (`_KEPT_LOCK`, `windows._FLAGS_LOCK`),
# the per-read memos (context variables), the furniture's budget (a context variable), the windows file (`windows.LOCK`).
_designs.unlocked = True   # type: ignore[attr-defined]


def _accept(query, body):
    body = body or {}
    p = J._project(body)
    return 200, accept(p, body.get("proposals"), job=body.get("job"), all_=body.get("all") is True,
                       subdivision=body.get("subdivision") or None, by_hand=True)


def _accept_brief(query, body):
    body = body or {}
    return 200, accept_brief(J._project(body), body.get("job"), body.get("lines"))


ROUTES = {("POST", PREFIX + "designs"): _designs,
          ("POST", PREFIX + "accept"): _accept,
          ("POST", PREFIX + "accept_brief"): _accept_brief}
