"""The walls a job proposes and the architect's choice (T018; decisions AP14, AP27 points 1 to 5, AR35;
`STEP3.md` sections 4 and 5, package W2).

A design job with `walls` (STEP3.md section 1) whose agent wrote walls files leaves, after its runner (section 3), up to
three options in `result/walls/<letter>/`: `walls.json` (the steps in `subedit`'s form, `walls_doc(from, ops)`, with the
agent's `why` and per-apartment `apartments` reasons), `proposal.json` (format `stc-studio-walls-proposal@1`: the
rows of the apartments before and after, the outline keys of the derived briefs, the changed floors, the hashes of the
tools), `briefs/<apt>.json` and `floor<n>.png`; and one plan per apartment of the job and option,
`result/plans/<apt>/<letter>.layout.json` with `<letter>.brief.json` (the option's brief, derived by the runner). A
letter whose plans have no option folder keeps today's walls (its plans are ordinary plans of the job's subdivision).
A job with `walls` but no kept option is an ordinary design job: no walls card.

Nothing changes before the architect chooses (AP12, AR35):

    jobs/J<n>/walls_choice.json   this module only (`walls_accept`, `walls_dismiss`):
        {format: stc-studio-walls-choice@1, job,
         choices: [{option, action: "accepted" | "set_aside", at, subdivision, from, designs, skipped, again, today,
                    outline_changed}]}

Routes (part `walls_proposals`):
- `walls_proposal {folder, job}`: the options as the walls card, the proposal view on the canvas and the sheet show them
  (`proposal`); nothing is written;
- `walls_accept {folder, job, option}` (`accept`, section 4.4): an option with walls is applied again with
  `subedit.apply` to the job's subdivision and its `export.json`; the derived outline keys must equal the option's
  `proposal.json` keys (else refused: the tools changed); then `project.save_edited(..., by={kind: "job", job, option,
  agent})` makes the new subdivision from the job's (the same path as the architect's walls save; the same floors as an existing
  subdivision make that one current, `again`), and the option's plans are accepted into it (`designs.accept`). An option
  that keeps today's walls only accepts its plans. Always from the job's subdivision, never replayed onto another one
  (AP27 point 4);
- `walls_dismiss {folder, job}` ("Not now", section 4.5): one `set_aside` entry; nothing else is written.

Hooks the other parts call (W0, through `jobs.walls_part`): `ended_words(p, jid)` (the whole sentence of a job with walls
options, else None), `events_since(p, since)` (the architect's choices, `(iso time, sentence)`), `write_view(p, view_dir)`
(`jobs/<id>/walls/<letter>.json` and its pictures), `sheet_block(p, jid)` (the options block of the job's sheet, else
None), `unfit_reason(p, pid)` (why a plan drawn for an option's walls does not fit, else None). Also for `sheet` and
`archive_add`: `permission_line(job)`, `plan_option(p, pid)`, `sheet_fit(p, pid, fit)`, `plan_walls(p, pid)`.
"""
from __future__ import annotations

import hashlib
import json
import threading
from pathlib import Path

from . import jobs as J
from . import queue as Q
from . import texts as T

PREFIX = J.PREFIX
CHOICE_FILE = "walls_choice.json"
CHOICE_FORMAT = "stc-studio-walls-choice@1"
PROPOSAL_FORMAT = "stc-studio-walls-proposal@1"
LETTERS = ("A", "B", "C")
TOOLS_WORDS = "the studio's tools changed since {job} drew option {option} (the outlines would differ); ask for the job again"
MINUS = "−"
_LOCK = threading.RLock()


class WallsChoiceError(ValueError):
    pass


def _pj():
    from . import project
    return project


def _se():
    from . import subedit
    return subedit


def _ds():
    from . import designs
    return designs


# ------------------------------------------------------------------------------------------------ the options --

def is_walls_job(job: dict | None) -> bool:
    """A design job the architect allowed to move walls (`walls: true` in its record, STEP3.md section 1)."""
    return isinstance(job, dict) and job.get("walls") is True and job.get("kind") == "design"


def walls_dir(p, jid: str) -> Path:
    return J.job_dir(p, jid) / "result" / "walls"


def option_dir(p, jid: str, k: str) -> Path:
    return walls_dir(p, jid) / k


def kept_options(p, jid: str) -> list[str]:
    """The letters of the walls options the runner kept: `result/walls/<letter>/` with its `walls.json` and
    `proposal.json`."""
    return [k for k in LETTERS if (option_dir(p, jid, k) / "walls.json").is_file() and (option_dir(p, jid, k) / "proposal.json").is_file()]


def today_options(p, jid: str, kept: list[str] | None = None) -> list[str]:
    """The letters of the options that keep today's walls: letters of the job's plans without an option folder and
    without a brief of their own. Only a job with a kept walls option has such options (else it is an ordinary design
    job and its letters are candidates)."""
    kept = kept_options(p, jid) if kept is None else kept
    if not kept:
        return []
    letters = J.plan_letters(p, jid)
    res = J.job_dir(p, jid) / "result" / "plans"
    out = set()
    for apt, ks in letters.items():
        for k in ks:
            if k not in kept and not (res / apt / f"{k}.brief.json").is_file():
                out.add(k)
    return sorted(out)


def _option_files(p, jid: str, k: str) -> tuple[dict, dict]:
    """(walls.json, proposal.json) of a kept option; WallsChoiceError when they cannot be read."""
    w = Q.load(option_dir(p, jid, k) / "walls.json")
    pr = Q.load(option_dir(p, jid, k) / "proposal.json")
    if not isinstance(w, dict) or not isinstance(pr, dict):
        raise WallsChoiceError(f"option {k} of {jid} cannot be read (result/walls/{k}/walls.json and proposal.json)")
    return w, pr


def plans_of(p, jid: str, k: str) -> list[str]:
    """The ids of the plans of letter `k` of a job, in apartment order."""
    return [f"{jid}/{a}/{k}" for a, ks in J.plan_letters(p, jid).items() if k in ks]


def plan_option(p, pid: str) -> str | None:
    """The letter of the kept walls option plan `pid` was drawn for (it has its own `<letter>.brief.json` and the job's
    `result/walls/<letter>/` exists), else None."""
    try:
        jid, apt, k = J.parse_proposal(pid)
        d = J.job_dir(p, jid)
    except J.JobError:
        return None
    if not (d / "result" / "plans" / apt / f"{k}.brief.json").is_file():
        return None
    return k if (d / "result" / "walls" / k / "proposal.json").is_file() else None


# ------------------------------------------------------------------------------------------------- the choice --

def choice_path(p, jid: str) -> Path:
    return J.job_dir(p, jid) / CHOICE_FILE


def choice_doc(p, jid: str) -> dict:
    doc = Q.load(choice_path(p, jid))
    if not isinstance(doc, dict) or not isinstance(doc.get("choices"), list):
        doc = {"format": CHOICE_FORMAT, "job": jid, "choices": []}
    return doc


def _record(p, jid: str, entry: dict) -> None:
    with _LOCK:
        doc = choice_doc(p, jid)
        doc["choices"].append(entry)
        Q.dump(choice_path(p, jid), dict(doc, format=CHOICE_FORMAT, job=jid))


def choice_state(doc: dict) -> dict:
    """The architect's choice on the card: `open` (none yet), `accepted` (the option and the subdivision of the latest accept)
    or `set_aside` (the latest entry); with the time."""
    cs = [c for c in doc.get("choices") or [] if isinstance(c, dict)]
    if not cs:
        return {"state": "open", "option": None, "subdivision": None, "at": None}
    c = cs[-1]
    if c.get("action") == "accepted":
        return {"state": "accepted", "option": c.get("option"), "subdivision": c.get("subdivision"), "at": c.get("at")}
    return {"state": "set_aside", "option": None, "subdivision": None, "at": c.get("at")}


def accepted_as(p, jid: str, k: str) -> str | None:
    """The subdivision the walls of option `k` were last accepted into (None: not accepted)."""
    for c in reversed(choice_doc(p, jid)["choices"]):
        if isinstance(c, dict) and c.get("action") == "accepted" and c.get("option") == k and not c.get("today"):
            return c.get("subdivision")
    return None


# ------------------------------------------------------------------------------------------------ the answer --

def _values(p, pid: str) -> dict:
    v = Q.load(J.plan_path(p, pid, "values"))
    return (v or {}).get("values") or {} if isinstance(v, dict) else {}


def design_view(p, pid: str | None) -> dict | None:
    """A design as the card and the proposal view say it: `{proposal, check, furniture_score, net_area_m2}`."""
    if not pid:
        return None
    try:
        s = J.plan_summary(p, pid)
    except (J.JobError, OSError):
        return {"proposal": pid, "check": None, "furniture_score": None, "net_area_m2": None}
    area = (_values(p, pid).get("net-floor-area") or {})
    return {"proposal": pid, "check": s.get("check"), "furniture_score": s.get("furniture_score"),
            "net_area_m2": area.get("area_m2") if isinstance(area, dict) else None}


def _accepted(p, sid: str | None, apt: str) -> str | None:
    if not sid:
        return None
    try:
        acc = ((_ds().read_state(p, sid).get("apartments") or {}).get(apt) or {}).get("accepted")
    except Exception:   # noqa: BLE001
        return None
    return acc.get("proposal") if isinstance(acc, dict) and acc.get("proposal") else None


def _drawing(p, pid: str) -> dict | None:
    try:
        return _ds().proposal_drawing(p, pid)
    except Exception:   # noqa: BLE001  (the view shows the option without this drawing)
        return None


def _apt_rows_today(p, job: dict, frm: str, ranges: dict) -> list[dict]:
    """The rows of an option that keeps today's walls: every apartment of the job as it is in the job's subdivision."""
    try:
        apts = {a["id"]: a for a in _pj().apartments(p, frm)}
    except Exception:   # noqa: BLE001
        apts = {}
    rows = []
    for a in job.get("apartments") or []:
        aid = a.get("id") if isinstance(a, dict) else None
        if not aid:
            continue
        x = apts.get(aid) or {}
        area = x.get("area")
        lo, hi = (ranges.get(aid) or {}).get("min"), (ranges.get(aid) or {}).get("max")
        inside = None if lo is None or hi is None or not isinstance(area, (int, float)) else lo <= area <= hi
        rows.append({"id": aid, "floor": x.get("floor"), "type": x.get("typeName"), "area_before": area, "area_after": area,
                     "range": {"min": lo, "max": hi, "inside": inside}, "outline": False, "entrance_moved": False})
    return rows


def option_view(p, jid: str, job: dict, k: str, kept: bool, ranges: dict | None = None, drawings: bool = True) -> dict:
    """One option as the route answers it (`WallsOptionView` of the page's contract): its steps (empty: today's walls),
    the agent's reasons, a row per apartment of the job (area before and after, the mix range, outline and entrance
    changed, the agent's reason, the design accepted today in the job's subdivision and the option's own), the changed
    floors with her units, the pictures, the option's plans with their drawings on the new outlines, and the designs
    accepted today in the apartments the option changes but does not redesign (drawn faded)."""
    frm = job.get("subdivision")
    pids = plans_of(p, jid, k)
    by_apt = {J.parse_proposal(x)[1]: x for x in pids}
    if kept:
        w, pr = _option_files(p, jid, k)
        moves = list(w.get("ops") or [])
        why = w.get("why") if isinstance(w.get("why"), str) else None
        reasons = {a: s for a, s in (w.get("apartments") or {}).items() if isinstance(a, str) and isinstance(s, str)} \
            if isinstance(w.get("apartments"), dict) else {}
        rows = [{x: r.get(x) for x in ("id", "floor", "type", "area_before", "area_after", "range", "outline", "entrance_moved")}
                for r in pr.get("apartments") or [] if isinstance(r, dict) and r.get("id")]
        floors = list(pr.get("floors") or [])
        pics = [J.picture_url(p, jid, f"walls/{k}/{f.name}") for f in sorted(option_dir(p, jid, k).glob("floor*.png"))]
    else:
        moves, why, reasons, floors, pics = [], None, {}, [], []
        rows = _apt_rows_today(p, job, frm, ranges or {})
    for r in rows:
        r["why"] = reasons.get(r["id"])
        r["design_before"] = design_view(p, _accepted(p, frm, r["id"]))
        r["design_after"] = design_view(p, by_apt.get(r["id"]))
    plans = []
    for pid in pids:
        dv = design_view(p, pid) or {}
        plans.append({"proposal": pid, "apartment": J.parse_proposal(pid)[1], "drawing": _drawing(p, pid) if drawings else None,
                      "check": dv.get("check"), "furniture_score": dv.get("furniture_score")})
    faded = []
    for r in rows:
        if r.get("outline") and r["id"] not in by_apt:
            acc = _accepted(p, frm, r["id"])
            if acc:
                faded.append({"apartment": r["id"], "design": acc, "drawing": _drawing(p, acc) if drawings else None})
    return {"option": k, "moves": moves, "why": why, "reasons": reasons, "apartments": rows, "floors": floors,
            "pictures": pics, "plans": plans, "faded": faded}


def _ranges(p, jid: str, kept: list[str]) -> dict:
    """{apartment: {min, max}} of the mix's range of each apartment's type, from the rows of the kept options (an agent
    keeps the types, so every option gives the same)."""
    out: dict = {}
    for k in kept:
        try:
            _, pr = _option_files(p, jid, k)
        except WallsChoiceError:
            continue
        for r in pr.get("apartments") or []:
            if isinstance(r, dict) and r.get("id") and isinstance(r.get("range"), dict) and r["id"] not in out:
                out[r["id"]] = {"min": r["range"].get("min"), "max": r["range"].get("max")}
    return out


def changed_apartments(p, jid: str, kept: list[str]) -> list[str]:
    """The apartments whose outline some kept option changes, in the order of the rows."""
    out: list[str] = []
    for k in kept:
        try:
            _, pr = _option_files(p, jid, k)
        except WallsChoiceError:
            continue
        for r in pr.get("apartments") or []:
            if isinstance(r, dict) and r.get("outline") and r.get("id") not in out:
                out.append(r["id"])
    return out


def _checked(p, jid: str, job: dict | None = None) -> tuple[dict, str]:
    job = job if job is not None else J.load_job(p, jid)
    if not is_walls_job(job):
        raise WallsChoiceError(f"{jid} is no job that may move walls")
    st = J.job_state(p, jid, job)
    if st != "done":
        raise WallsChoiceError(f"{jid} has not ended done (it is {st})")
    return job, st


def proposal(p, jid: str, drawings: bool = True) -> dict:
    """What `walls_proposal` answers (`WallsProposalAnswer`): the job, the subdivision it worked on, the card's title,
    every option (the kept walls options and those keeping today's walls, in letter order; none for a job with walls
    whose agent kept no walls option: no card), and the architect's choice. Nothing is written."""
    p = Path(p)
    job, _ = _checked(p, jid)
    kept = kept_options(p, jid)
    today = today_options(p, jid, kept)
    ranges = _ranges(p, jid, kept)
    letters = sorted(kept + today)
    options = [option_view(p, jid, job, k, k in kept, ranges, drawings) for k in letters]
    changed = changed_apartments(p, jid, kept) or [a["id"] for a in job.get("apartments") or [] if isinstance(a, dict)]
    n = len(options)
    title = T.soft(f"{jid} proposes new walls · {', '.join(changed)} · {n} option{'s' if n != 1 else ''}", "walls.proposal.title",
                   jid=jid, apts=", ".join(changed), n=n)
    return {"job": jid, "from": job.get("subdivision"), "title": title, "title_code": T.message_of(title), "options": options,
            "choice": choice_state(choice_doc(p, jid))}


# ------------------------------------------------------------------------------------------------ the accept --

def _hash(f: Path) -> str | None:
    try:
        return hashlib.sha256(Path(f).read_bytes()).hexdigest()
    except OSError:
        return None


def tool_hashes() -> dict:
    """The sha256 of the files the walls and the briefs are made with (`proposal.json` `tools`): `subedit.py` and
    `stc/serve/studio/briefs.py`."""
    here = Path(__file__).resolve().parent
    return {"subedit": _hash(here / "subedit.py"), "briefs": _hash(Path(__import__("stc.floorplan.apartment_briefs", fromlist=["apartment_briefs"]).__file__))}


def _words_list(xs: list[str]) -> str:
    xs = list(xs)
    if len(xs) <= 1:
        return "".join(xs)
    return ", ".join(xs[:-1]) + " and " + xs[-1]


def _take(p, pids: list[str], sid: str) -> tuple[list[str], list[dict]]:
    """The plans `pids` accepted into subdivision `sid` (`designs.accept`, at once); a plan that cannot be accepted there
    (no measures, not fitting its outline) is skipped with the reason."""
    DS = _ds()
    ok, skipped = [], []
    for pid in pids:
        apt = J.parse_proposal(pid)[1]
        try:
            f = DS.fit_of(p, pid, sid, apt)
        except (J.JobError, OSError) as e:
            skipped.append({"proposal": pid, "why": str(e)})
            continue
        if f["why"] or f["fits"] is False:
            skipped.append({"proposal": pid, "why": f["why"] or f"it does not fit {apt} in {sid}"})
        else:
            ok.append(pid)
    if ok:
        DS.accept(p, ok, subdivision=sid)
    return ok, skipped


def _accept_walls(p, jid: str, job: dict, k: str) -> dict:
    PJ, SE = _pj(), _se()
    frm = job.get("subdivision")
    w, pr = _option_files(p, jid, k)
    try:
        wfrom, ops = SE.read_walls(w)
    except SE.WallsError as e:
        raise WallsChoiceError(f"option {k} of {jid} cannot be read: {e}")
    if wfrom != frm or (pr.get("from") is not None and pr.get("from") != frm):
        raise WallsChoiceError(f"option {k} of {jid} names {wfrom}; {jid} worked on {frm}")
    sub = PJ.subdivision(p, frm)
    try:
        doc = SE.export_of(p, frm)
    except SE.WallsError as e:
        raise WallsChoiceError(str(e))
    r = SE.apply(sub, doc, ops)
    if r["problems"]:
        raise WallsChoiceError(f"the walls of option {k} no longer apply to {frm}: "
                               + "; ".join(f"step {x['op'] + 1}: {x['why']}" for x in r["problems"]))
    if not r["changed"]:
        raise WallsChoiceError(f"option {k} of {jid} moves nothing")
    apts_from = PJ.apartments(p, frm)
    had = [a["id"] for a in apts_from if (PJ.apartment_dir(p, frm, a["id"]) / "brief.json").is_file()]
    d = SE.derive_briefs(r["doc"], apts_from, PJ.load(p)["id"], had=had, changed=r["changed"])
    if d["problems"]:
        raise WallsChoiceError(d["problems"][0])
    want = pr.get("keys") if isinstance(pr.get("keys"), dict) else {}
    if not want or any(d["keys"].get(a) != key for a, key in want.items()):
        words = TOOLS_WORDS.format(job=jid, option=k)
        then = pr.get("tools") if isinstance(pr.get("tools"), dict) else {}
        now = tool_hashes()
        which = [f"{n}.py" for n in ("subedit", "briefs") if then.get(n) and now.get(n) and then[n] != now[n]]
        raise WallsChoiceError(words + (f" (changed since: {', '.join(which)})" if which else ""))
    by = {"kind": "job", "job": jid, "option": k, "agent": job.get("agent")}
    res = PJ.save_edited(p, frm, r, list(ops), by=by)
    sid = res["id"]
    pids = plans_of(p, jid, k)
    before = any(isinstance(c, dict) and c.get("action") == "accepted" and c.get("option") == k and c.get("subdivision") == sid
                 for c in choice_doc(p, jid)["choices"])
    if res.get("again") and before:
        ok, skipped = [], []           # the subdivision this option made: opened again, its designs as the architect left them
    else:
        ok, skipped = _take(p, pids, sid)
    changed = list(res.get("outline_changed") or []) if not res.get("again") else \
        [x["id"] for x in pr.get("apartments") or [] if isinstance(x, dict) and x.get("outline")]
    _record(p, jid, {"option": k, "action": "accepted", "at": J.now(), "subdivision": sid, "from": frm, "designs": ok,
                     "skipped": skipped, "again": bool(res.get("again")), "today": False, "outline_changed": changed})
    if res.get("again"):
        words = f"Option {k} of {jid}: {sid} has these walls already; it is current again"
        words += f"; designs {_words_list(ok)} accepted." if ok else "."
        words = T.soft(words, "walls.accept.again.designs" if ok else "walls.accept.again", k=k, jid=jid, sid=sid, **({"designs": list(ok)} if ok else {}))
    else:
        words = (f"Accepted option {k} of {jid}: {sid} from {frm}; {_words_list(changed)} changed "
                 f"{'its outline' if len(changed) == 1 else 'their outlines'}")
        words += f"; designs {_words_list(ok)} accepted." if ok else "; no design accepted."
        words = T.soft(words, "walls.accept.designs" if ok else "walls.accept.no_design", k=k, jid=jid, sid=sid, frm=frm, changed=list(changed),
                       n=len(changed), **({"designs": list(ok)} if ok else {}))
    words = _with_skipped(words, skipped)
    return T.beside_list({"subdivision": sid, "from": frm, "again": bool(res.get("again")), "accepted": ok, "skipped": skipped,
                          "outdated": res.get("outdated") or {"comments": [], "sketches": []}, "words": words}, "words")


def _with_skipped(words: str, skipped: list) -> str:
    """The accept's sentence with "Not accepted: ..." after it for the designs left out (two sentences, each with its
    code; the reasons in the second are passed on as they are)."""
    if not skipped:
        return words
    what = "; ".join(f"{s['proposal']} ({s['why']})" for s in skipped)
    return T.joined(" ", [words, T.soft(f"Not accepted: {what}.", "walls.accept.skipped", what=what)])


def _accept_today(p, jid: str, job: dict, k: str) -> dict:
    frm = job.get("subdivision")
    sid = _ds().target_subdivision(p, frm)
    pids = plans_of(p, jid, k)
    ok, skipped = _take(p, pids, sid)
    if not ok:
        raise WallsChoiceError(f"no design of option {k} of {jid} can be accepted in {sid}: "
                               + "; ".join(f"{s['proposal']}: {s['why']}" for s in skipped))
    _record(p, jid, {"option": k, "action": "accepted", "at": J.now(), "subdivision": sid, "from": frm, "designs": ok,
                     "skipped": skipped, "again": False, "today": True, "outline_changed": []})
    words = T.soft(f"Accepted option {k} of {jid} (today's walls): designs {_words_list(ok)} accepted in {sid}; no subdivision changed.",
                   "walls.accept.today", k=k, jid=jid, designs=list(ok), sid=sid)
    words = _with_skipped(words, skipped)
    return T.beside_list({"subdivision": sid, "from": frm, "again": False, "accepted": ok, "skipped": skipped,
                          "outdated": {"comments": [], "sketches": []}, "words": words}, "words")


def accept(p, jid: str, option) -> dict:
    """The architect accepts option `option` of job `jid` (STEP3.md section 4.4; only their click calls it, AR35). Refused (400,
    nothing written) unless the job is done, may move walls and has that option. Returns `{subdivision, from, again,
    accepted, skipped, outdated: {comments, sketches}, words}`."""
    p = Path(p)
    if option not in LETTERS:
        raise WallsChoiceError(f"option must be one of {', '.join(LETTERS)}, got {option!r}")
    with _LOCK:
        job, _ = _checked(p, jid)
        kept = kept_options(p, jid)
        if option in kept:
            return _accept_walls(p, jid, job, option)
        today = today_options(p, jid, kept)
        if option in today:
            return _accept_today(p, jid, job, option)
        have = sorted(kept + today)
        raise WallsChoiceError(f"{jid} has no option {option}" + (f" (it offers {', '.join(have)})" if have else " (it proposes no walls)"))


def dismiss(p, jid: str) -> dict:
    """"Not now" (section 4.5): one `set_aside` entry in `walls_choice.json`; nothing else is written. Returns the choice."""
    p = Path(p)
    with _LOCK:
        _checked(p, jid)
        if not kept_options(p, jid):
            raise WallsChoiceError(f"{jid} proposes no walls")
        _record(p, jid, {"action": "set_aside", "at": J.now()})
        return choice_state(choice_doc(p, jid))


# ------------------------------------------------------------------------------------------------------ hooks --

def _num(v) -> str:
    return f"{float(v):.1f}"


def _delta(r: dict) -> str | None:
    a, b = r.get("area_before"), r.get("area_after")
    if not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        return None
    d = round(float(b) - float(a), 1)
    return f"{r.get('id')} {'+' if d >= 0 else MINUS}{abs(d):.1f} m²"


def ended_words(p, jid: str) -> str | None:
    """The orchestrator's sentence at the end of a job with kept walls options (STEP3.md section 4.7); None for any other
    job (its usual sentence stays)."""
    p = Path(p)
    job = Q.load(J.job_dir(p, jid) / "job.json")
    if not is_walls_job(job) or (Q.read_status(J.job_dir(p, jid)) or {}).get("state") != "done":
        return None
    kept = kept_options(p, jid)
    if not kept:
        return None
    today = today_options(p, jid, kept)
    letters = sorted(kept + today)
    parts, outside = [], {}
    for k in letters:
        if k in today:
            parts.append(f"{k}: today's walls")
            continue
        _, pr = _option_files(p, jid, k)
        rows = [r for r in pr.get("apartments") or [] if isinstance(r, dict)]
        ds = [x for x in (_delta(r) for r in rows if r.get("outline")) if x]
        parts.append(f"{k}: " + (", ".join(ds) if ds else "no outline changed"))
        for r in rows:
            if (r.get("range") or {}).get("inside") is False:
                outside.setdefault(r["id"], []).append(k)
    bits = []
    for a, ks in outside.items():
        if len(kept) > 1 and ks == kept:
            bits.append(f"{a} outside its mix range in {'both' if len(kept) == 2 else 'all ' + str(len(kept))}")
        elif len(kept) == 1:
            bits.append(f"{a} outside its mix range")
        else:
            bits.append(f"{a} outside its mix range in {_words_list(ks)}")
    changed = changed_apartments(p, jid, kept)
    n = len(letters)
    pids = [x for k in letters for x in plans_of(p, jid, k)]
    s = f"{jid} done: new walls for {_words_list(changed) or 'its apartments'} in {n} option{'s' if n != 1 else ''} ("
    s += "; ".join(parts + bits) + ")"
    s += f", each with its designs ({J.checked_words(p, pids)})" if pids else ", without designs"
    return s + "; waiting for the architect's choice on its walls card."


def events_since(p, since: str | None) -> list[tuple[str, str]]:
    """The architect's choices on the walls cards after `since`, as `(iso time, sentence)` (STEP3.md section 4.7)."""
    p = Path(p)
    since = since or ""
    out = []
    for jid in J.job_ids(p):
        f = choice_path(p, jid)
        if not f.is_file():
            continue
        for c in choice_doc(p, jid)["choices"]:
            if not isinstance(c, dict) or (c.get("at") or "") <= since:
                continue
            k, sid, frm = c.get("option"), c.get("subdivision"), c.get("from")
            ds = list(c.get("designs") or [])
            if c.get("action") == "set_aside":
                s = f"The architect set {jid}'s walls proposal aside; nothing changed."
            elif c.get("today"):
                s = f"The architect accepted option {k} of {jid} (today's walls): designs {_words_list(ds)} accepted in {sid}; no subdivision changed."
            elif c.get("again"):
                s = f"The architect accepted option {k} of {jid}'s walls again: {sid} (from {frm}) has these walls already and is current again"
                s += f"; designs {_words_list(ds)} accepted." if ds else "; nothing new was saved."
            else:
                ch = list(c.get("outline_changed") or [])
                s = f"The architect accepted option {k} of {jid}'s walls: {sid} from {frm}"
                if ch:
                    s += f"; {_words_list(ch)} changed {'its outline' if len(ch) == 1 else 'their outlines'}"
                s += f"; designs {_words_list(ds)} accepted." if ds else "; no design accepted."
                s += f" {sid} is a subdivision of its own; {frm} stays as it was."
            sk = [x for x in c.get("skipped") or [] if isinstance(x, dict)]
            if sk and c.get("action") == "accepted":
                s += " Not accepted: " + "; ".join(f"{x.get('proposal')} ({x.get('why')})" for x in sk) + "."
            out.append((c.get("at") or "", s))
    return out


def _write_if_changed(f: Path, text: str) -> None:
    if f.is_file() and f.read_bytes().decode("utf-8", errors="replace") == text:
        return
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_bytes(text.encode("utf-8"))
    tmp.replace(f)


def write_view(p, view_dir) -> list[str]:
    """`jobs/<id>/walls/<letter>.json` (the option without drawings and floors: rows, reasons, plans with their check,
    The architect's choice) and its pictures (`<letter>.png`, or `<letter>-floor<n>.png` for several changed floors) in the
    orchestrator's view, for every done job with kept walls options. Returns the paths written (relative to the view)."""
    import shutil
    p, v = Path(p), Path(view_dir)
    rels: list[str] = []
    for jid in J.job_ids(p):
        job = Q.load(J.job_dir(p, jid) / "job.json")
        if not is_walls_job(job) or (Q.read_status(J.job_dir(p, jid)) or {}).get("state") != "done" or not kept_options(p, jid):
            continue
        ans = proposal(p, jid, drawings=False)
        for o in ans["options"]:
            k = o["option"]
            pics = sorted(option_dir(p, jid, k).glob("floor*.png")) if o["moves"] else []
            names = [f"{k}.png"] if len(pics) == 1 else [f"{k}-{f.name}" for f in pics]
            doc = {"job": jid, "from": ans["from"], "option": k, "today": not o["moves"], "steps": len(o["moves"]), "why": o["why"],
                   "reasons": o["reasons"], "apartments": o["apartments"],
                   "plans": [{x: pl[x] for x in ("proposal", "apartment", "check", "furniture_score")} for pl in o["plans"]],
                   "faded": [{"apartment": x["apartment"], "design": x["design"]} for x in o["faded"]],
                   "pictures": names, "choice": ans["choice"]}
            rel = f"jobs/{jid}/walls/{k}.json"
            _write_if_changed(v / rel, json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
            rels.append(rel)
            for f, n in zip(pics, names):
                dst = v / "jobs" / jid / "walls" / n
                if not dst.is_file() or dst.stat().st_size != f.stat().st_size or dst.read_bytes() != f.read_bytes():
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(f, dst)
                rels.append(f"jobs/{jid}/walls/{n}")
    return rels


def sheet_block(p, jid: str) -> dict | None:
    """The `walls` block of the job's sheet (STEP3.md section 4.3): the answer of `walls_proposal` without drawings (the
    sheet's own plan rows carry them); None for a job without kept walls options."""
    p = Path(p)
    job = Q.load(J.job_dir(p, jid) / "job.json")
    if not is_walls_job(job) or (Q.read_status(J.job_dir(p, jid)) or {}).get("state") != "done" or not kept_options(p, jid):
        return None
    return proposal(p, jid, drawings=False)


def unfit_reason(p, pid: str) -> str | None:
    """Why a plan drawn for the walls of an option does not fit where it is listed (STEP3.md section 4.5); None for any
    other plan (the usual words stay)."""
    k = plan_option(p, pid)
    if not k:
        return None
    jid = J.parse_proposal(pid)[0]
    sid = accepted_as(p, jid, k)
    if sid:
        return T.soft(f"drawn for the walls of option {k} of {jid}, accepted as {sid}: open {sid} to use it", "walls.unfit.accepted", k=k, jid=jid, sid=sid)
    return T.soft(f"drawn for the new walls {jid} proposes (option {k}): accept that option to use them", "walls.unfit.proposed", jid=jid, k=k)


# ---------------------------------------------------------------------------------- for the sheet and archive --

def permission_line(job: dict | None) -> str | None:
    """The line under a job allowed to move walls (STEP3.md section 1): "May move the walls between F2-03 and F2-04;
    their types, the building outline and the cores stay." (more than three apartments: "between the apartments of this
    task (F2-01 to F2-06)", a job being a task to the architect, H084); None for any other job."""
    if not is_walls_job(job):
        return None
    apts = sorted(a["id"] for a in job.get("apartments") or [] if isinstance(a, dict) and a.get("id"))
    who = f"between the apartments of this task ({apts[0]} to {apts[-1]})" if len(apts) > 3 else f"between {_words_list(apts)}"
    words = f"May move the walls {who}; their types, the building outline and the cores stay."
    if len(apts) > 3:
        return T.soft(words, "walls.permission.task", a=apts[0], b=apts[-1])
    return T.soft(words, "walls.permission", apts=list(apts))


def sheet_fit(p, pid: str, fit: dict) -> dict:
    """A plan row of the sheet judged against its option (STEP3.md section 4.3): for a plan of a walls option that does
    not fit the subdivision the architect works on, `fits` is whether it fits its option's outline and `why` "accept option B
    first" until that option is accepted (afterwards the reason of `unfit_reason`); `walls_option` names the option.
    Any other plan: `fit` as it is, `walls_option` None."""
    k = plan_option(p, pid)
    if not k:
        return dict(fit, walls_option=None)
    if fit.get("fits") is True:
        return dict(fit, walls_option=k)
    jid, apt, _ = J.parse_proposal(pid)
    try:
        _, pr = _option_files(p, jid, k)
        want = (pr.get("keys") or {}).get(apt)
    except WallsChoiceError:
        want = None
    key = fit.get("outline_key")
    fits = None if not want or not key else key == want
    why = unfit_reason(p, pid) if accepted_as(p, jid, k) else T.soft(f"accept option {k} first", "walls.unfit.first", k=k)
    return dict(fit, fits=fits, why=why, walls_option=k)


def plan_walls(p, pid: str) -> dict | None:
    """For the archive (AR34, STEP3.md section 4.7): a plan of a walls option has its outline from walls an agent
    proposed: `{job, option, from, subdivision}` (`subdivision` the one the architect accepted the option into, None while not
    accepted); None for any other plan."""
    k = plan_option(p, pid)
    if not k:
        return None
    jid = J.parse_proposal(pid)[0]
    job = Q.load(J.job_dir(p, jid) / "job.json") or {}
    return {"job": jid, "option": k, "from": job.get("subdivision"), "subdivision": accepted_as(p, jid, k)}


# ------------------------------------------------------------------------------------------------------- routes --

def _walls_proposal(query, body):
    body = body or {}
    p = J._project(body)
    from stc.floorplan import furniture as FU
    with FU.budget():   # furniture not kept yet is computed at once for a moment, the rest in the background (H059)
        return 200, proposal(p, body.get("job"))


def _walls_accept(query, body):
    body = body or {}
    return 200, accept(J._project(body), body.get("job"), body.get("option"))


def _walls_dismiss(query, body):
    body = body or {}
    return 200, dismiss(J._project(body), body.get("job"))


ROUTES = {("POST", PREFIX + "walls_proposal"): _walls_proposal,
          ("POST", PREFIX + "walls_accept"): _walls_accept,
          ("POST", PREFIX + "walls_dismiss"): _walls_dismiss}
