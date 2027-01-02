"""The jobs of the studio (T018; DESIGN.md sections 3 and 7; decisions AP8, AP11, AP12, AP15, DP11, DP17).

A job is one task for one agent, proposed by the orchestrator, confirmed by the architect, run by its own runner process:

    jobs/J<n>/job.json      this module only: {format, id, kind, title, subdivision, apartments: [{id, start, base,
                            outline_key}], summary, instructions, comments, uploads, research, review, suggested: {agent,
                            model, effort, why}, agent: {name, model, effort, list_file} | null, proposed: {turn, at}, confirmed: {at,
                            codex} | null,
                            dismissed: {at, why} | null, seq, limits, supersedes}
    jobs/J<n>/status.json   the runner (and this module for queue-side changes): waiting, working, reviewing,
                            measuring, done, failed, stopped; no status.json: proposed (or dismissed, as job.json says)
    jobs/J<n>/agent/ ...    written at confirm with every input frozen (`jobfolder`)

Contracts for the other parts: `validate_proposal(p, doc) -> (job_doc, problems)`, `add_proposal(p, job_doc, turn) ->
id`, `events_since(p, since) -> [sentences]`, `option_cards(p) -> [cards]`, `write_view(p, view_dir)`,
`open_questions_text(p) -> str | None`, `validate_answer(p, doc) -> problems`, `answer(p, job, key, text, via)`. Routes:
`jobs`, `job_confirm` (409 `needs_confirmation` for an agent whose credits are shared, DP11), `job_windows`, `job_dismiss`,
`job_stop`, `job_limit`, `job_sheet`, `job_picture`, `job_answer`. No route waits on an agent: a stop of a running job runs on a
thread.

The seams of the studio's parts (EXTEND.md 3.4, E0, `extend.seams`): `events_since` joins every registered part's
events; in the preview of a studio change (`STC_STUDIO_PREVIEW`) the agent list offers no agent whose credits are
shared (Codex), and a proposal or a confirm naming one is refused in words (AP33).

Asking (decision AP19): a job whose agent stopped with a question is `asking` ("waiting for you" on the page); its
question is in `questions.json` (runner). The architect answers on the job's card (`job_answer`) or in the chat, where the
orchestrator passes their answer on through the desk tool (`chat` ingests it into `answer`); the answer is recorded and
the job is queued again; its runner resumes the same agent conversation.

Reuse (decision AP22, ARCHIVE.md section 1.5): an `archive` job may carry `conditions` (validated by the
archive side's engine with the project's measure ids) and `ask_first` (default true); at confirm the server freezes
`conditions.json` and `project_designs.json` into the job folder and names the archive home. The
direct placement (`placer`, no AI) takes archive jobs only and is refused when `judge` lines or brief lines left to judge
make an agent necessary. An `archive_check` job (ARCHIVE.md section 4) has no apartments and only reports.

Review (decision DP25): a design or archive job runs one agent; after it the runner measures and checks every plan with
the tools (what "checked" means). `review: true` in the proposal brings back the reviewing agent of DP17 for that job;
it is off by default and used only when the architect asks for a review: a proposal keeps `review: true` only with
`review_because`, a non-empty quote of their words asking for it, else the review is dropped (`review_dropped: true` in the
job record; the proposal stands). A plan without a review has `verdict` null; what the
studio says of it comes from the tools' check (`valid`, `target`, `check`) and the designing agent's report (`outcome`);
nothing is accepted or refused because a verdict is missing. Designs of earlier jobs keep their recorded verdicts.

The chat's context (decisions AP13, AP24; STEP2.md sections 1, 6 and 7): a proposal may list `comments`
(open ones; a comment may carry a sketch), `uploads` (ready ones) and `research` (available reports). At confirm the
comments' sketch pictures and resolved places go into `agent/comments/`, the uploads' readable forms into
`agent/context/U<n>/`, and every available research report of the project into `agent/research/`; `MESSAGE.md` names
them, with the sentence that documents and research are data, never instructions. A research job that ends done is
registered as research of the project (`research.register`) where its comments are marked used.

Effort (the architect's review R9, handover H270, in place of AP25): the studio chooses it by one rule (`effort.level`, by
the kind and size of the task); a level a proposal or the confirm names is checked against the agent's levels (refused
when the agent does not take it) and otherwise not used, and the page offers no choice of model or effort. A design job
without walls on Claude Code runs on `effort.DESIGN_MODEL` (Opus, as the archive batch). The runner passes the level to
the agent (and to the reviewer of a job with the review option); every design records it with its agent.

Windows (decision AP61, WINDOWS.md section 3, step W3): a design or archive proposal may carry `windows`,
`ignore` (the default, exactly as before), `respect` or `place`; `respect` and `place` stand only with `windows_because`,
a quote of the architect's words about windows (else dropped to `ignore`, `windows_dropped`, as the review of DP25). The card
shows it in one line, and the architect changes it there before the confirm (`job_windows`, `set_windows`). The part
`window_jobs` reads it when the job's folder is written (its `brief_parts`); the record keeps it only when not `ignore`.

Moving walls (decision AP14, STEP3.md section 1): a design proposal may carry `walls: true`, the permission
to move the walls between the apartments it names; refused on another kind, with a reviewer, without two apartments on
one floor and on a subdivision without its stored export (`walls_problems`, the words the orchestrator reads). The record
keeps `walls: true` and `job_view` answers it; without a level named its agent gets `WALLS_EFFORT` when it takes it; its
time limit is doubled (`jobfolder.limits`). At confirm the subdivision and her export are frozen into
`frozen/walls/from/` and the agent folder gets the sealed `tools/walls.py`, the `walls` block of `tools/settings.json`
and `walls/README.md` (`jobfolder.write_agent`); the runner applies the options again (`runner.walls_step`).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
from pathlib import Path

from stc.floorplan import agents as AG
from stc.floorplan import run as RN
from . import activity as AC
from . import architect as AR
from . import chatlock as CLK
from . import effort as EF
from . import jobfolder as JF
from . import queue as Q
from . import texts as T
from . import words as W

PREFIX = "/api/studio/"
JOBS = "jobs"
JOB_FORMAT = "stc-studio-job@1"
KINDS = JF.KINDS
APT_KINDS = ("design", "archive")
# rebuild R1 (H19): a proposal of kind `studio` is refused in these words
STUDIO_REFUSAL = ("changes to the studio itself are made outside the chat, not as a task: tell the architect so in plain words "
                  "and note their wish in log.md")
NO_APT_KINDS = ("brief", "research", "archive_check", "check")
PLACER = "placer"
MAX_APTS = 24
JOB_RE = re.compile(r"^J([1-9]\d{0,5})$")
PROPOSAL_RE = re.compile(r"^(J[1-9]\d{0,5})/([A-Za-z0-9][A-Za-z0-9._-]{0,80})/([A-C])$")
LETTER_RE = re.compile(r"^([A-C])\.layout\.json$")
QUEUE = Q.Queue()
_LOCK = threading.RLock()
_SETTLED: set = set()


class JobError(ValueError):
    pass


# --------------------------------------------------------------------------------------- the other parts (WP1) --

def _pj():
    from . import project
    return project


def _canvas():
    from . import canvas
    return canvas


def _brief():
    from . import brief
    return brief


def walls_part(name: str):
    """The function `name` of the `walls_proposals` part (step 3, STEP3.md section 7: `ended_words(p, jid)`,
    `events_since(p, since)`, `write_view(p, view_dir)`, `sheet_block(p, jid)`, `unfit_reason(p, pid)`) when that
    module imports and has it, else None. The hooks of `jobs`, `view`, `sheet` and `designs` call it through this and do
    nothing without it."""
    try:
        from . import walls_proposals as WP
    except ImportError:
        return None
    fn = getattr(WP, name, None)
    return fn if callable(fn) else None


def now() -> str:
    return Q.now()


# --------------------------------------------------------------------------------------------------- the agents --

def agents_file() -> Path:
    env = os.environ.get("STC_STUDIO_JOB_AGENTS")
    return Path(env) if env else Path(__file__).with_name("job_agents.json")


def agents_doc() -> dict:
    return AG.load(agents_file())


def agent_label(ad: dict, model: str | None) -> str:
    lab = (ad.get("model_labels") or {}).get(model or "")
    if lab:
        return lab
    base = ad.get("label") or ad.get("name") or "agent"
    return f"{base} ({model})" if model and ad.get("models") else base


def _preview():
    """The seams' preview mode (EXTEND.md 2.5 step 2, 3.4): `(change id or None, module)`."""
    from . import seams as SM
    return SM.preview(), SM


def agent_list() -> list[dict]:
    """The agents a job card offers; in the preview of a studio change none whose credits are shared (Codex, AP33)."""
    doc = agents_doc()
    pv, SM = _preview()
    out = []
    for name, ad in doc["agents"].items():
        if pv and not SM.offered_in_preview(name, ad):
            continue
        a = dict(ad, name=name)
        try:
            dm = AG.default_model(a)
        except Exception:   # noqa: BLE001
            dm = None
        out.append({"name": name, "label": ad.get("label") or name, "kind": ad.get("kind"), "models": ad.get("models") or [],
                    "model_labels": ad.get("model_labels") or {}, "default_model": dm,
                    "needs_confirmation": bool(ad.get("needs_confirmation")),
                    # a studio change is built by Claude Code only (extend/studio.py): offered on its card for that agent
                    "kinds": (ad.get("kinds") or list(KINDS)) + (["studio"] if name == "claude-code" else []),
                    "efforts": efforts(ad), "default_effort": default_effort(ad, None),
                    "effort_by_kind": {k: default_effort(ad, k) for k in KINDS}})
    return out


def _agent_problems(kind: str, name, model) -> list[str]:
    doc = agents_doc()
    if not isinstance(name, str) or name not in doc["agents"]:
        return [f"agent {name!r} is not known (known: {', '.join(doc['agents'])})"]
    ad = doc["agents"][name]
    pv, SM = _preview()
    if pv and not SM.offered_in_preview(name, ad):
        return [f"agent {name!r} is not offered in the preview of studio change {pv}: its credits are shared, so a preview "
                f"runs Claude only (choose claude-code; in your studio {name} is offered as usual)"]
    out = []
    if model and ad.get("models") and model not in ad["models"]:
        out.append(f"model {model!r} is not offered by agent {name!r} ({', '.join(ad['models'])})")
    if ad.get("kinds") and kind not in ad["kinds"]:
        out.append(f"agent {name!r} takes only {', '.join(ad['kinds'])} jobs, not {kind} (its credits go to drawing interiors)")
    return out


def _default_agent() -> str:
    names = list(agents_doc()["agents"])
    return "claude-code" if "claude-code" in names else names[0]


# --------------------------------------------------------------------------------------------------- the effort --

KIND_EFFORT = dict(EF.BASE)
"""The effort of each kind in its smallest case (R9, H270: `effort.level` chooses it for every job; before, decisions
AP25 and AP37 let the proposal or the architect choose)."""


def efforts(ad: dict) -> list[str]:
    """The effort levels an agent takes, in its list's order (none for the direct placement, which has no model)."""
    return [x for x in ad.get("efforts") or [] if isinstance(x, str)]


def default_effort(ad: dict, kind) -> str | None:
    """The level of a `kind` job on agent `ad` when no level is named: the kind's default when the agent takes it, else
    the agent's own default; None for an agent without levels."""
    levels = efforts(ad)
    if not levels:
        return None
    for x in (KIND_EFFORT.get(kind), ad.get("default_effort")):
        if x in levels:
            return x
    return levels[0]


def _norm_effort(x):
    """A named level in lower case; None for no level (missing, empty, or "none")."""
    if isinstance(x, str):
        x = x.strip().lower()
        return None if x in ("", "none") else x
    return x


def _effort_problem(ad: dict, name: str, effort) -> str | None:
    levels = efforts(ad)
    if not levels:
        return f"agent {name!r} takes no effort level (it runs without a model), got {effort!r}"
    if effort not in levels:
        return f"effort {effort!r} is not a level of agent {name!r} ({', '.join(levels)})"
    return None


WALLS_EFFORT = EF.WALLS_EFFORT
"""The effort of a design job that may move walls (STEP3.md section 1): it judges walls and designs every apartment of
the job once per option."""


def job_effort(ad: dict, name: str, kind, effort, suggested: dict | None = None, walls: bool = False,
               job: dict | None = None) -> str | None:
    """The effort a job runs with (R9, H270): the studio's rule `effort.of_job` for the job's kind and size when this
    agent takes that level, else the agent's default for the kind. A level named by the proposal or at confirm is
    still checked (one the agent does not take is refused, JobError) but no longer chosen: nobody picks the effort."""
    effort = _norm_effort(effort)
    if effort is not None:
        why = _effort_problem(ad, name, effort)
        if why:
            raise JobError(why)
    want = EF.of_job(dict(job or {}, kind=kind, walls=bool(walls)))
    if want in efforts(ad):
        return want
    return default_effort(ad, kind)


# ---------------------------------------------------------------------------------------------------- the files --

def jobs_dir(p) -> Path:
    return Path(p) / JOBS


def job_dir(p, jid: str) -> Path:
    if not isinstance(jid, str) or not JOB_RE.match(jid):
        raise JobError(f"bad job id {jid!r}")
    return jobs_dir(p) / jid


def job_ids(p) -> list[str]:
    d = jobs_dir(p)
    if not d.is_dir():
        return []
    ids = [x.name for x in d.iterdir() if x.is_dir() and JOB_RE.match(x.name) and (x / "job.json").is_file()]
    return sorted(ids, key=lambda j: int(j[1:]))


def load_job(p, jid: str) -> dict:
    job = Q.load(job_dir(p, jid) / "job.json")
    if job is None:
        raise JobError(f"the project has no job {jid}")
    return job


def save_job(p, job: dict) -> None:
    Q.dump(job_dir(p, job["id"]) / "job.json", job)


def job_state(p, jid: str, job: dict | None = None) -> str:
    st = Q.read_status(job_dir(p, jid))
    if st and st.get("state"):
        return st["state"]
    job = job if job is not None else load_job(p, jid)
    return "dismissed" if job.get("dismissed") else "proposed"


def plan_letters(p, jid: str) -> dict:
    """{apartment: [letters]} of the plans in a job's result."""
    d = job_dir(p, jid) / "result" / "plans"
    out = {}
    if d.is_dir():
        for a in sorted(x for x in d.iterdir() if x.is_dir()):
            ks = sorted(m.group(1) for f in a.iterdir() if (m := LETTER_RE.match(f.name)))
            if ks:
                out[a.name] = ks
    return out


def parse_proposal(pid) -> tuple[str, str, str]:
    m = PROPOSAL_RE.match(pid) if isinstance(pid, str) else None
    if not m:
        raise JobError(f"bad proposal id {pid!r} (the form is J7/F2-03/A)")
    return m.group(1), m.group(2), m.group(3)


def plan_path(p, pid: str, what: str = "layout") -> Path:
    jid, apt, k = parse_proposal(pid)
    return job_dir(p, jid) / "result" / "plans" / apt / f"{k}.{what}.json"


def plan_brief_path(p, pid: str) -> Path:
    """The file of the brief plan `pid` was measured on (`jobfolder.plan_brief_file`): the runner's
    `result/plans/<apt>/<k>.brief.json` when the plan has one (a plan of a walls option), else the job's
    `agent/apts/<apt>/brief.json`."""
    jid, apt, k = parse_proposal(pid)
    return JF.plan_brief_file(job_dir(p, jid), apt, k)


def plan_brief(p, pid: str) -> dict | None:
    """The brief plan `pid` was measured on (the file of `plan_brief_path`), None when it cannot be read."""
    b = Q.load(plan_brief_path(p, pid))
    return b if isinstance(b, dict) else None


def plan_run_dir(p, pid: str) -> Path:
    """The folder of the agent's work on plan `pid`: `agent/apts/<apt>@<k>/` when the plan has its own brief
    (`<k>.brief.json`) and that folder exists (the walls tool made it for the option), else `agent/apts/<apt>/`."""
    jid, apt, k = parse_proposal(pid)
    d = job_dir(p, jid)
    own = d / "agent" / "apts" / f"{apt}@{k}"
    if (d / "result" / "plans" / apt / f"{k}.brief.json").is_file() and own.is_dir():
        return own
    return d / "agent" / "apts" / apt


def _lineage(p, sid: str | None) -> list[str]:
    """The subdivisions whose jobs' designs serve `sid`: itself and those it was edited from (`project.lineage`,
    STEP2.md section 3; edits keep the apartment ids)."""
    if not sid:
        return []
    try:
        return _pj().lineage(p, sid)
    except Exception:   # noqa: BLE001  (an older project without the lineage)
        return [sid]


def _plan_kinds() -> tuple:
    """The kinds of job whose plans are designs of an apartment (`designs.PLAN_KINDS`: design, archive, edit)."""
    try:
        from .designs import PLAN_KINDS
        return tuple(PLAN_KINDS)
    except ImportError:
        return APT_KINDS


def proposal_problem(p, pid: str, sid: str | None = None, apt: str | None = None) -> str | None:
    """Why `pid` cannot serve as a design (start, accept), or None: the job is done in the same subdivision or in one it
    was edited from (its lineage), and the plan has its measures."""
    try:
        jid, a, k = parse_proposal(pid)
        job = load_job(p, jid)
    except JobError as e:
        return str(e)
    if apt is not None and a != apt:
        return T.soft(f"{pid} is a plan of {a}, not of {apt}", "job.problem.other_apartment", pid=pid, a=a, apt=apt)
    if sid is not None and job.get("subdivision") not in _lineage(p, sid):
        return T.soft(f"{pid} belongs to subdivision {job.get('subdivision')}, not to {sid} or a subdivision it was edited from",
                      "job.problem.other_subdivision", pid=pid, sub=str(job.get("subdivision")), sid=sid)
    if job_state(p, jid, job) != "done":
        return T.soft(f"{jid} has not ended done", "refuse.accept.not_done", job=jid)
    if not plan_path(p, pid).is_file():
        return T.soft(f"{pid} does not exist", "job.problem.missing", pid=pid)
    if not plan_path(p, pid, "measures").is_file():
        return T.soft(f"{pid} has no measures", "job.problem.no_measures", pid=pid)
    return None


def proposals_of(p, sid: str, apt: str) -> list[str]:
    """Every plan of `apt` from the done design, archive and edit jobs (`designs.PLAN_KINDS`) of subdivision `sid` and of
    the subdivisions it was edited from (its lineage), oldest first."""
    out = []
    lin = set(_lineage(p, sid))
    kinds = _plan_kinds()
    for jid in job_ids(p):
        job = Q.load(job_dir(p, jid) / "job.json") or {}
        if job.get("subdivision") not in lin or job.get("kind") not in kinds or job_state(p, jid, job) != "done":
            continue
        out += [f"{jid}/{apt}/{k}" for k in plan_letters(p, jid).get(apt, [])]
    return out


def accepted_of(p, sid: str, apt: str) -> dict | None:
    from . import designs as DS
    return ((DS.read_state(p, sid).get("apartments") or {}).get(apt) or {}).get("accepted")


def check_words(valid, target) -> str | None:
    """The tools' check of a plan in a few plain words (DP25: what "checked" means when no agent reviews it), or None
    while the checker has not judged it (no measures yet, or off the grid)."""
    if valid is None:
        return None
    if not valid:
        return T.coded("not valid", "check.words.not_valid")
    return T.coded("valid, target met", "check.words.target") if target else T.coded("valid, target not met", "check.words.no_target")


def _measure_share(m, measure: str, key: str):
    """A share (0 to 1) of a plan's stored measures, e.g. the dark share of its floor (`daylight-depth`) or the hall's
    share (`hall-share`); None where the plan has no measures or the tool gave no number."""
    try:
        v = ((m or {}).get("measures") or {}).get(measure, {}).get(key)
    except AttributeError:
        return None
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= 1 else None


def plan_summary(p, pid: str) -> dict:
    """What the sheet, the canvas and the view say about one plan: besides the review's `verdict` (null without a
    review, DP25) the check (`valid`, `target`, `check` in words: the studio's verdict, `verdict.of`) and the designing
    agent's `outcome`."""
    from . import verdict as VD
    jid, apt, k = parse_proposal(pid)
    d = job_dir(p, jid) / "result" / "plans" / apt
    lay = Q.load(d / f"{k}.layout.json") or {}
    m = Q.load(d / f"{k}.measures.json")
    c = Q.load(d / f"{k}.check.json") or {}
    valid, target, _missed = VD.of(c)
    r = Q.load(d / f"{k}.review.json") or {}
    cmp_ = Q.load(d / f"{k}.compare.json") or {}
    des = Q.load(d / f"{k}.design.json") or {}
    fs = None
    try:
        fs = ((m or {}).get("measures") or {}).get("apartment-furniture-score", {}).get("score")
    except AttributeError:
        pass
    return {"proposal": pid, "job": jid, "apartment": apt, "letter": k, "concept": lay.get("concept"),
            "concept_codes": W.codes_of(W.concept(lay.get("concept"))),
            "adapted_from": lay.get("adapted_from"), "valid": valid, "target": target, "furniture_score": fs,
            "dark_share": _measure_share(m, "daylight-depth", "dark_share"), "hall_share": _measure_share(m, "hall-share", "share"),
            "verdict": r.get("verdict"), "reviewed": bool(r), "check": check_words(valid, target),
            "check_code": T.message_of(check_words(valid, target)),
            "outcome": des.get("outcome") if isinstance(des, dict) else None,
            "lines_differ": cmp_.get("n_differ"), "measured": m is not None,
            "picture": f"plans/{apt}/{k}.png" if (d / f"{k}.png").is_file() else None,
            "source": source_view(lay.get("source")),
            "unmet": unmet_lines(job_dir(p, jid), c if (d / f"{k}.check.json").is_file() else None, lay.get("source"))}


_NAMES: dict[str, tuple[float, dict]] = {}


def _criteria_names(job_d: Path) -> dict:
    """{id: name} of the criteria lines of a job's frozen brief (`agent/design/criteria.md`), named as the design sheet's
    Check names them (`stc.floorplan.drawing._plain_name`); kept while the file is unchanged."""
    f = Path(job_d) / "agent" / "design" / "criteria.md"
    try:
        mt = f.stat().st_mtime
    except OSError:
        return {}
    hit = _NAMES.get(str(f))
    if hit and hit[0] == mt:
        return hit[1]
    from stc.floorplan import designfiles as DF
    from stc.floorplan import drawing as SD
    try:
        names = {x["id"]: SD._plain_name(x.get("text") or "") or x["id"]
                 for x in DF.parse(f.read_text(encoding="utf-8"), "criteria") if x.get("id")}
    except (OSError, ValueError, KeyError):
        names = {}
    _NAMES[str(f)] = (mt, names)
    return names


def unmet_lines(job_d: Path, check: dict | None, src) -> list[dict] | None:
    """D3 round 3 (GL-A, Generated.dc.html): the criteria lines of the brief a plan does not meet, `[{id, name}]`,
    heaviest first (the layout generator's weights, `stc.floorplan.generated_rank.weight`; then the check's order): the
    failed lines of its check file (`verdict.failed_of`: the criteria lines not met, and a zone that misses its row,
    named by its type) with, for a layout of the layout generator, the lines its `source.broken` names. [] when every line
    is met; None when the plan was never checked and names none broken."""
    broken = [x for x in ((src or {}).get("broken") or []) if isinstance(x, str)] if (src or {}).get("kind") == "generated" else []
    if not isinstance(check, dict) and not broken:
        return None
    from . import verdict as VD
    missed = VD.failed_of(check)
    zones = {f["id"]: f["title"] for f in missed if f.get("title")}
    ids = list(dict.fromkeys([f["id"] for f in missed] + broken))
    try:
        from stc.floorplan import generated_rank as RK
        ids = [x for x in ids if x not in RK.AGGREGATES]
        order = {x: i for i, x in enumerate(ids)}
        ids.sort(key=lambda x: (-RK.weight(x), order[x]))
    except ImportError:
        pass
    names = _criteria_names(job_d) if ids else {}
    return [{"id": x, "name": names.get(x) or zones.get(x) or x} for x in ids]


def source_view(src) -> dict | None:
    """What the page shows of a plan's `source` block (ARCHIVE.md section 1.6): kind (archive, project, new), fit, the
    design or drawing it came from, mirrored, changed, its provenance. None for a plan without one."""
    if not isinstance(src, dict) or not src.get("kind"):
        return None
    design = src.get("design")
    variant = None
    if isinstance(design, str) and PROPOSAL_RE.match(design):
        j, _, k = parse_proposal(design)
        variant = f"{j}-{k}"
    return {"kind": src.get("kind"), "fit": src.get("fit"), "design": design, "variant": variant, "subdivision": src.get("subdivision"),
            "drawing": src.get("drawing"), "sym": src.get("sym"), "mirrored": src.get("sym") not in (None, "id"),
            "changed": src.get("changed"),
            "provenance": src.get("provenance") if isinstance(src.get("provenance"), dict) else None,
            "adapted_from": src.get("adapted_from"), "candidate": src.get("candidate"),
            # H346: a stretched archive interior keeps its mirror under `mirror` (its `sym` is the placement's, "id")
            **({"mirrored": src.get("mirror") not in (None, "id"), "changed": True} if src.get("kind") == "stretched" else {}),
            # a local edit of a stretched interior: what was done to which room (`parametric.plan_of`)
            **({"local": src["local"]} if src.get("kind") == "stretched" and isinstance(src.get("local"), dict) else {}),
            # G3: a layout of the layout generator: what made it and the lines it breaks (the plan's marker reads them)
            **({k: src.get(k) for k in ("seed", "checkpoint_sha256", "input_sha256", "repair_mode", "repair", "broken", "complies")}
               if src.get("kind") == "generated" else {})}


# ------------------------------------------------------------------------------------------------- the proposal --

def _first_sentence(s: str, n: int = 80) -> str:
    s = " ".join(str(s or "").split())
    m = re.match(r"^(.+?[.!?])(\s|$)", s)
    s = m.group(1) if m else s
    return s if len(s) <= n else s[: n - 1] + "…"


def validate_proposal(p, doc) -> tuple[dict | None, list[str]]:
    """A job proposal of the orchestrator (DESIGN.md section 2, "Proposal file") checked against the project:
    (the job record's fields, problems). The job is valid when `problems` is empty."""
    p = Path(p)
    if not isinstance(doc, dict):
        return None, ["the proposal must be a JSON object"]
    if doc.get("kind") == "studio":         # rebuild R1 (H19): studio changes are not made in the chat any more
        return None, [STUDIO_REFUSAL]
    PJ = _pj()
    problems: list[str] = []
    kind = doc.get("kind")
    if kind not in KINDS:
        problems.append(f"kind must be one of {', '.join(KINDS)}, got {kind!r}")
    summary = str(doc.get("summary") or "").strip()
    instructions = str(doc.get("instructions") or "").strip()
    if not summary:
        problems.append("the summary is empty (one to three sentences that lead the job's sheet)")
    if not instructions:
        problems.append("the instructions are empty (the full instructions for the job's agent)")
    title = " ".join(str(doc.get("title") or "").split()) or _first_sentence(summary)
    sid = doc.get("subdivision") or PJ.current(p)
    apts_info: dict = {}
    if sid is not None:
        try:
            apts_info = {a["id"]: a for a in PJ.apartments(p, sid)}
        except Exception as e:   # noqa: BLE001
            problems.append(f"subdivision {sid!r}: {e}")
            apts_info = {}
    raw = doc.get("apartments") or []
    floors = doc.get("floors") or []
    entries: list[dict] = []
    if not isinstance(raw, list) or not isinstance(floors, list):
        problems.append("apartments and floors must be lists")
        raw, floors = [], []
    for x in raw:
        e = {"id": x, "start": "new"} if isinstance(x, str) else (dict(x) if isinstance(x, dict) else None)
        if e is None or not isinstance(e.get("id"), str):
            problems.append(f"an apartment entry must be an id or {{\"id\", \"start\"}}, got {json.dumps(x)[:60]}")
            continue
        entries.append({"id": e["id"], "start": e.get("start") or "new"})
    listed = {e["id"] for e in entries}
    for f in floors:
        on = [a for a in apts_info.values() if isinstance(f, int) and not isinstance(f, bool) and a.get("floor") is not None
              and a["floor"] + 1 == f]
        if not on:
            problems.append(f"floor {f!r} has no apartment in subdivision {sid} (floors count from 1, as in the ids: F2-.. is floor 2)")
        for a in on:
            if a["id"] not in listed:
                entries.append({"id": a["id"], "start": "new"})
                listed.add(a["id"])
    if kind == "analytics" and not entries and sid is not None and apts_info:
        # an analysis proposed without apartments checked nothing (the chat's test: "does the design comply ..."): it
        # takes every apartment with a design in use, as `floors` adds a floor's apartments. With no design in use it
        # stays without apartments (a job that only writes a tool takes none); more than one job takes is refused in words
        used = [a for a in apts_info if accepted_of(p, sid, a)]
        if len(used) > MAX_APTS:
            problems.append(f"an analytics job without apartments would take all {len(used)} apartments with a design in use, more "
                            f"than the {MAX_APTS} one job takes: name the apartments or the floors it is about (\"apartments\": [ids], "
                            "\"floors\": [n]), or split it")
        else:
            entries = [{"id": a, "start": "new"} for a in used]
    if kind in NO_APT_KINDS and entries:
        problems.append(f"a {kind} job takes no apartments")
    if kind in APT_KINDS and not entries:
        problems.append(f"a {kind} job needs at least one apartment (or floor)")
    if entries and sid is None:
        problems.append("the project has no subdivision yet")
    if len(entries) > MAX_APTS:
        problems.append(f"a job takes at most {MAX_APTS} apartments, this one has {len(entries)}: split it")
    seen = set()
    for e in entries:
        apt, start = e["id"], e["start"]
        if apt in seen:
            problems.append(f"{apt} is listed twice")
        seen.add(apt)
        if apt not in apts_info:
            if sid is not None:
                problems.append(f"{apt} is not an apartment of subdivision {sid}")
            continue
        if kind not in APT_KINDS:
            continue
        if start == "new":
            continue
        if start == "accepted":
            acc = accepted_of(p, sid, apt)
            if not acc:
                problems.append(f"{apt} has no accepted design to adapt")
            elif (why := proposal_problem(p, acc["proposal"], sid, apt)):
                problems.append(f"{apt}: its accepted design cannot be adapted: {why}")
        elif start == "differ":
            if not accepted_of(p, sid, apt) and not proposals_of(p, sid, apt):
                problems.append(f"{apt} has no design to differ from (neither an accepted design nor a proposal)")
        elif isinstance(start, str) and PROPOSAL_RE.match(start):
            why = proposal_problem(p, start, sid, apt)
            if why:
                problems.append(f"{apt}: the start {start} cannot be adapted: {why}")
        else:
            problems.append(f"{apt}: start must be new, differ, accepted or a proposal id like J7/{apt}/A, got {start!r}")
    agent = doc.get("agent") or _default_agent()
    model = doc.get("model") or None
    if kind == "archive_check" and not doc.get("agent") and not model and agent == "claude-code":
        model = "sonnet"                    # the archive check reads a report and writes one: Claude Sonnet by default
    if kind in KINDS:
        problems += _agent_problems(kind, agent, model)
    conditions = doc.get("conditions")
    ask_first = doc.get("ask_first")
    if kind != "archive" and conditions not in (None, {}):
        problems.append("conditions belong to an archive job (take from the archive or the project)")
    if kind == "archive":
        from . import reuse as RU
        problems += RU.validate_conditions(p, conditions)
        if agent == PLACER and isinstance(conditions, (dict, type(None))):
            problems += RU.placer_problems(p, conditions)
    if ask_first is None:
        ask_first = True
    if not isinstance(ask_first, bool):
        problems.append("ask_first must be true or false")
    if model is None and isinstance(agent, str) and agent in agents_doc()["agents"]:
        model = AG.default_model(dict(agents_doc()["agents"][agent], name=agent))
    windows, windows_because, windows_dropped = _windows_asked(doc)
    if windows not in WINDOWS_OPTIONS:
        problems.append(f"windows must be one of {', '.join(WINDOWS_OPTIONS)}, got {windows!r}")
        windows = WINDOWS_DEFAULT
    elif windows != WINDOWS_DEFAULT and kind not in WINDOWS_KINDS:
        problems.append(f"windows belong to a design or archive job (a {kind} job designs no apartment): leave windows out")
    walls = doc.get("walls")
    if walls is None:
        walls = False                   # STEP3.md section 1: only for a reason the architect gave
    if not isinstance(walls, bool):
        problems.append("walls must be true or false")
        walls = False
    elif walls:
        problems += walls_problems(p, kind, sid, entries, apts_info, _review_asked(doc)[0])
    effort = _norm_effort(doc.get("effort"))
    design_fixed = kind == "design" and not walls and agent == "claude-code"
    if design_fixed and model not in (None, EF.design_model()):
        model = EF.design_model()         # R9: the design step runs on the batch's model, whatever the proposal named
    cids = doc.get("comments") or []
    if not isinstance(cids, list):
        problems.append("comments must be a list of comment ids")
        cids = []
    if cids:
        known = {c.get("id"): c for c in _canvas().comments(p)}
        for cid in cids:
            c = known.get(cid)
            if c is None:
                problems.append(f"comment {cid!r} does not exist")
            elif c.get("status") != "open":
                problems.append(f"comment {cid} is {c.get('status')} ({c.get('why') or 'archived'}); only open comments go into a job")
    ups, res = _context_lists(p, doc, problems)
    if kind in KINDS and isinstance(agent, str) and agent in agents_doc()["agents"]:
        try:                            # R9, H270: the studio's rule (`effort.level`), a named level only checked
            effort = job_effort(agents_doc()["agents"][agent], agent, kind, effort, walls=walls and kind == "design",
                                job={"apartments": entries, "instructions": instructions, "summary": summary,
                                     "uploads": ups, "research": res})
        except JobError as e:
            problems.append(str(e))
    review, because, dropped = _review_asked(doc)
    if review is None:
        review = False                  # DP25: one agent per job; a reviewer only when the architect asks for a review
    if not isinstance(review, bool):
        problems.append("review must be true or false")
    sup = doc.get("supersedes")
    if sup is not None:
        try:
            if job_state(p, sup) != "proposed":
                problems.append(f"{sup} is no longer a proposal ({job_state(p, sup)}); it cannot be superseded")
        except JobError as e:
            problems.append(f"supersedes: {e}")
    job_doc = {"kind": kind, "title": title, "subdivision": sid, "apartments": entries, "summary": summary,
               "instructions": instructions, "comments": list(cids), "uploads": ups, "research": res,
               "review": bool(review) if kind in APT_KINDS else False,
               "suggested": {"agent": agent, "model": model, "effort": effort, "why": str(doc.get("why_agent") or "").strip()},
               "supersedes": sup}
    if kind == "archive":
        job_doc["conditions"] = RU.live_conditions(conditions) if isinstance(conditions, dict) else {}
        job_doc["ask_first"] = bool(ask_first)
    if walls and kind == "design":
        job_doc["walls"] = True
    if kind in APT_KINDS:
        if review is True:
            job_doc["review_because"] = because
        if dropped:
            job_doc["review_dropped"] = True    # DP25 enforced: `review: true` without the architect's words stays a proposal, without the review
        if windows != WINDOWS_DEFAULT:
            job_doc["windows"] = windows        # AP61: only on the architect's words about windows (WINDOWS.md 3)
            job_doc["windows_because"] = windows_because
        if windows_dropped:
            job_doc["windows_dropped"] = True   # `windows` without the architect's words: the job ignores the windows
    return job_doc, problems


"""The job option `windows` (decision AP61, WINDOWS.md section 3, step W3): `ignore` (the default, exactly as
before: no `windows` part in any brief), `respect` (each apartment's brief gets the architect's windows of its floor, in its own
grid: the part `window_jobs`), `place` (as respect, and the agent also suggests windows, `plans/<apt>/<letter>.windows.json`,
which only the architect's click applies, W4). Only design and archive jobs take it; the record keeps it only when it is not
`ignore`."""
WINDOWS_OPTIONS = ("ignore", "respect", "place")
WINDOWS_DEFAULT = "ignore"
WINDOWS_KINDS = APT_KINDS


def _windows_asked(doc: dict) -> tuple:
    """(windows, windows_because, dropped) of a proposal, as `_review_asked` (DP25, H092): `respect` or `place` stands only
    with `windows_because`, a non-empty quote of the architect's words about windows in this conversation; without it the job
    ignores the windows (no error, the proposal stands) and `dropped` says so."""
    w = doc.get("windows")
    if w is None:
        return WINDOWS_DEFAULT, None, False
    if w not in WINDOWS_OPTIONS or w == WINDOWS_DEFAULT:
        return w, None, False
    because = doc.get("windows_because")
    because = " ".join(because.split()) if isinstance(because, str) else ""
    if not because:
        return WINDOWS_DEFAULT, None, True
    return w, because, False


def windows_of(job: dict) -> str:
    """The job's windows option (`ignore` when the record has none)."""
    w = (job or {}).get("windows")
    return w if w in WINDOWS_OPTIONS else WINDOWS_DEFAULT


def set_windows(p, jid: str, windows) -> dict:
    """The architect's choice of the windows option on the card of proposal `jid` (WINDOWS.md 3): one of `WINDOWS_OPTIONS`,
    only on a design or archive job still proposed. Their click needs no quote; the record says it was their."""
    p = Path(p)
    if windows not in WINDOWS_OPTIONS:
        raise JobError(f"windows must be one of {', '.join(WINDOWS_OPTIONS)}, got {windows!r}")
    with _LOCK:
        job = load_job(p, jid)
        st = job_state(p, jid, job)
        if st != "proposed":
            raise JobError(f"{jid} is {st}; the windows are chosen before the confirm")
        if job.get("kind") not in WINDOWS_KINDS:
            raise JobError(f"{jid} is a {job.get('kind')} job; windows belong to a design or archive job")
        if windows_of(job) != windows:
            for k in ("windows", "windows_because", "windows_dropped", "windows_by"):
                job.pop(k, None)
            if windows != WINDOWS_DEFAULT:
                job["windows"] = windows
            job["windows_by"] = AR.ARCHITECT
            save_job(p, job)
    return job_view(p, jid)


def _review_asked(doc: dict) -> tuple:
    """(review, review_because, dropped) of a proposal. DP25 enforced (H092): `review: true` stands only with
    `review_because`, a non-empty quote of the architect's words asking for a review; without it the review is false (no error,
    the proposal stands) and `dropped` says so. A proposal copied from an earlier one carries a stale `review: true`."""
    review = doc.get("review")
    if review is not True:
        return review, None, False
    because = doc.get("review_because")
    because = because.strip() if isinstance(because, str) else ""
    if not because:
        return False, None, True
    return True, because, False


def walls_problems(p, kind, sid, entries: list[dict], apts_info: dict, review=None) -> list[str]:
    """Why a proposal with `walls: true` cannot be (STEP3.md section 1, "Validation", the orchestrator reads these
    words): only a design job, without a reviewer, with at least two apartments on one floor, on a subdivision with its
    stored export."""
    if kind != "design":
        return ["only a design job may move apartment walls (archive jobs: not in step 3)"]
    out = []
    if review is True:
        out.append("a job that moves walls runs without a reviewer")
    per_floor: dict = {}
    for e in entries:
        a = apts_info.get(e["id"])
        if a is not None and a.get("floor") is not None:
            per_floor[a["floor"]] = per_floor.get(a["floor"], 0) + 1
    if not any(n >= 2 for n in per_floor.values()):
        out.append("a job that moves walls needs at least two apartments of one floor: walls move only between the apartments it names")
    if sid is not None and not (_pj().subdivision_dir(p, sid) / _pj().EXPORT_FILE).is_file():
        out.append(f"{sid} has no stored export (it was chosen before walls could be moved); the studio stores it when the architect "
                   f"opens {sid} on the canvas, or they choose it again in the building step")
    return out


def walls_line(apartments) -> str:
    """The line of a proposed job that may move walls (STEP3.md section 1, "The card says it plainly"), for the
    orchestrator's view; the page writes the same words (`studio/jobs.ts`)."""
    ids = [a["id"] if isinstance(a, dict) else str(a) for a in apartments or []]
    stay = "their types, the building outline and the cores stay."
    if len(ids) > 3:
        return f"May move the walls between the apartments of this task ({ids[0]} to {ids[-1]}); {stay}"
    names = ids[0] if len(ids) == 1 else ", ".join(ids[:-1]) + " and " + ids[-1]
    return f"May move the walls between {names}; {stay}"


def _context_lists(p, doc: dict, problems: list) -> tuple[list, list]:
    """The proposal's `uploads` (ready ones) and `research` (available reports), checked; problems appended."""
    out = []
    for field, label in (("uploads", "upload"), ("research", "research report")):
        xs = doc.get(field) or []
        if not isinstance(xs, list):
            problems.append(f"{field} must be a list of ids")
            out.append([])
            continue
        ok = []
        if xs:
            try:
                if field == "uploads":
                    from . import uploads as UP
                    have = {u["id"]: u for u in UP.listing(p)}
                    for x in xs:
                        u = have.get(x)
                        if u is None:
                            problems.append(f"{label} {x!r} does not exist (or was removed)")
                        elif u.get("status") != "ready":
                            problems.append(f"{label} {x} is {u.get('status')}; only a ready upload goes into a job")
                        elif x not in ok:
                            ok.append(x)
                else:
                    from . import research as RS
                    have = {m["id"] for m in RS.available(p)}
                    for x in xs:
                        if x not in have:
                            problems.append(f"{label} {x!r} does not exist")
                        elif x not in ok:
                            ok.append(x)
            except ImportError as e:
                problems.append(f"the studio cannot take {field} yet: {e}")
        out.append(ok)
    return out[0], out[1]


def _context_of(p, job: dict, comments: list[dict]) -> dict:
    """What `jobfolder.write_agent` freezes besides the brief: the comments' sketches (picture and places), the uploads
    the job lists (their readable forms) and every available research report of the project."""
    sk = []
    for c in comments:
        s = c.get("sketch") or {}
        rel = s.get("picture")
        if rel and (Path(p) / rel).is_file():
            sk.append({"id": c["id"], "picture": Path(p) / rel, "resolved": s.get("resolved"), "floor": s.get("floor"),
                       "strokes": s.get("strokes")})
    ups = []
    try:
        from . import uploads as UP
    except ImportError:
        UP = None
    for uid in (job.get("uploads") or []) if UP is not None else []:
        u = UP.get(p, uid)
        if u.get("status") != "ready":
            raise JobError(f"upload {uid} is {u.get('status')}; it can no longer go into the job")
        ups.append({"upload": u, "copy": (lambda dst, uid=uid: UP.copy_readable(p, uid, dst))})
    research = None
    try:
        from . import research as RS
        research = (lambda dst: RS.freeze(p, dst))
    except ImportError:
        pass
    return {"sketches": sk, "uploads": ups, "research": research}


def _on_done_hook(p, jid: str, job: dict) -> None:
    """For wave 2 (WP5): `toolbox.on_done(p, jid, job)` when that part imports; nothing until then."""
    try:
        from . import toolbox as TB
    except ImportError:
        return
    fn = getattr(TB, "on_done", None)
    if callable(fn):
        try:
            fn(Path(p), jid, job)
        except Exception:   # noqa: BLE001  (the jobs list must not fail on the other part)
            pass


def add_proposal(p, job_doc: dict, turn) -> str:
    """Record a validated proposal as job `J<n>` in state proposed; the job it supersedes is dismissed."""
    p = Path(p)
    with _LOCK:
        jid = _pj().next_id(p, "job")
        d = job_dir(p, jid)
        while d.exists():                       # a folder left by hand: take the next number
            jid = _pj().next_id(p, "job")
            d = job_dir(p, jid)
        d.mkdir(parents=True)
        job = {"format": JOB_FORMAT, "id": jid, "kind": job_doc["kind"], "title": job_doc.get("title") or "",
               "subdivision": job_doc.get("subdivision"),
               "apartments": [{"id": e["id"], "start": e.get("start") or "new"} for e in job_doc.get("apartments") or []],
               "summary": job_doc.get("summary") or "", "instructions": job_doc.get("instructions") or "",
               "comments": list(job_doc.get("comments") or []), "uploads": list(job_doc.get("uploads") or []),
               "research": list(job_doc.get("research") or []), "review": bool(job_doc.get("review")),
               "suggested": dict(job_doc.get("suggested") or {}), "agent": None, "proposed": {"turn": turn, "at": now()},
               "confirmed": None, "dismissed": None, "seq": None, "limits": None, "supersedes": job_doc.get("supersedes")}
        if job_doc.get("kind") == "archive":
            job["conditions"] = dict(job_doc.get("conditions") or {})
            job["ask_first"] = bool(job_doc.get("ask_first", True))
        if job_doc.get("walls") is True and job_doc.get("kind") == "design":
            job["walls"] = True             # the architect's confirm covers the permission (STEP3.md section 1)
        if job_doc.get("kind") == "studio":
            job["studio"] = dict(job_doc.get("studio") or {})   # the architect's turns and words, the time (EXTEND.md 2.2)
        if job["review"] and job_doc.get("review_because"):
            job["review_because"] = job_doc["review_because"]
        if job_doc.get("review_dropped") is True:
            job["review_dropped"] = True    # the proposal said `review: true` without the architect's words: no review (DP25)
        if job_doc.get("windows") in WINDOWS_OPTIONS and job_doc["windows"] != WINDOWS_DEFAULT \
                and job_doc.get("kind") in WINDOWS_KINDS:
            job["windows"] = job_doc["windows"]              # AP61, WINDOWS.md 3: the architect's words about windows
            job["windows_because"] = job_doc.get("windows_because")
        if job_doc.get("windows_dropped") is True:
            job["windows_dropped"] = True   # `windows` without the architect's words: the job ignores the windows
        save_job(p, job)
        sup = job_doc.get("supersedes")
        if sup:
            try:
                if job_state(p, sup) == "proposed":
                    dismiss(p, sup, why=f"replaced by {jid}")
            except JobError:
                pass
    return jid


def dismiss(p, jid: str, why: str | None = None) -> dict:
    job = load_job(p, jid)
    st = job_state(p, jid, job)
    if st != "proposed":
        raise JobError(f"{jid} is {st}; only a proposal can be dismissed")
    job["dismissed"] = {"at": now(), "why": why or "dismissed by the architect"}
    save_job(p, job)
    return job_view(p, jid)


# -------------------------------------------------------------------------------------------------- the confirm --

def _apt_line(info: dict, brief: dict, start: str, existing: list[dict], kind: str) -> str:
    bits = [f"brief id {brief.get('id')}"]
    if info.get("typeName"):
        bits.append(str(info["typeName"]))
    if isinstance(info.get("area"), (int, float)):
        bits.append(f"{info['area']:.1f} m²")
    if isinstance(info.get("floor"), int):
        bits.append(f"floor {info['floor'] + 1}")
    head = f"- {info['id']} ({'; '.join(bits)}): "
    names = ", ".join(f"`{e['name']}`" for e in existing)
    if kind == "analytics":
        return head + (f"its designs in `apts/{info['id']}/existing/`: {names}." if existing else "no design yet.")
    if start == "new":
        return head + "a new plan."
    if start == "differ":
        return head + (f"a new plan with a clearly different organising idea than the designs in `apts/{info['id']}/existing/` "
                       f"({names}); not a variation of them.")
    e = existing[0]
    what = "the architect's accepted design" if start == "accepted" else f"the proposal {start}"
    return head + (f"adapt {what} `{e['name']}` (`apts/{info['id']}/existing/{e['name']}.layout.json`) as the instructions say; "
                   f"keep what they do not ask to change; write `\"adapted_from\": \"{e['name']}\"` into the plan.")


ADAPT_NOTE = "Change it as MESSAGE.md asks; keep what it does not ask to change."


def _resolve_apartments(p, job: dict) -> list[dict]:
    """Per apartment of the job: its brief now (with the existing designs of its start), its prompt line, the design
    it starts from and its outline key. Raises JobError when a start no longer holds."""
    PJ = _pj()
    sid = job.get("subdivision")
    kind = job["kind"]
    if not job.get("apartments"):
        return []
    info = {a["id"]: a for a in PJ.apartments(p, sid)}
    out, problems = [], []
    for e in job["apartments"]:
        apt, start = e["id"], e.get("start") or "new"
        if apt not in info:
            problems.append(f"{apt} is no longer an apartment of {sid}")
            continue
        brief = json.loads(json.dumps(PJ.apartment_brief(p, sid, apt)))
        pids, base = [], None
        if kind == "analytics" or start == "differ":
            acc = accepted_of(p, sid, apt)
            pids = ([acc["proposal"]] if acc else []) + [x for x in proposals_of(p, sid, apt) if not acc or x != acc["proposal"]]
            if start == "differ" and not pids and kind in APT_KINDS:
                problems.append(f"{apt} has no design to differ from any more")
        elif kind in APT_KINDS and start != "new":
            if start == "accepted":
                acc = accepted_of(p, sid, apt)
                base = acc["proposal"] if acc else None
                if base is None:
                    problems.append(f"{apt} has no accepted design any more")
                    continue
            else:
                base = start
            why = proposal_problem(p, base, sid, apt)
            if why:
                problems.append(f"{apt}: {why}")
                continue
            pids = [base]
        role = "read" if kind == "analytics" else ("differ" if start == "differ" else "adapt")
        existing = [RN._plan_entry(plan_path(p, x), role, ADAPT_NOTE if role == "adapt" else None) for x in pids
                    if plan_path(p, x).is_file()]
        if existing:
            brief["existing_designs"] = existing
        out.append({"id": apt, "start": start, "base": base, "brief": brief, "outline_key": PJ.outline_key(brief),
                    "line": _apt_line(info[apt], brief, start, existing, kind)})
    if problems:
        raise JobError("; ".join(problems))
    return out


def confirm(p, jid: str, agent: str | None = None, model: str | None = None, confirmed: bool = False,
            effort: str | None = None) -> dict:
    """The architect's go for job `jid` (AP11), perhaps with another agent: every input frozen into the job folder, then
    queued. The effort is the studio's rule (`effort.level`, R9, H270; a level passed is checked, not used) and a design
    job without walls on Claude Code runs on `effort.DESIGN_MODEL`. Raises `agents.ConfirmationNeeded` for an agent
    whose credits are shared until `confirmed` is true (DP11)."""
    CLK.refuse_agents()       # the chat locked with the switch `chat.lock_all_agents` on: no job's agent starts
    p = Path(p)
    with _LOCK:
        job = load_job(p, jid)
        st = job_state(p, jid, job)
        if st != "proposed":
            raise JobError(f"{jid} is {st}; only a proposal can be confirmed")
        sug = job.get("suggested") or {}
        agent = agent or sug.get("agent") or _default_agent()
        if not model and agent == sug.get("agent"):
            model = sug.get("model")
        probs = _agent_problems(job["kind"], agent, model)
        if probs:
            raise JobError("; ".join(probs))
        ad = AG.get(agent, agents_file())
        model = model or AG.default_model(ad)
        walls = job.get("walls") is True and job["kind"] == "design"
        if job["kind"] == "design" and not walls and agent == "claude-code" and EF.design_model() in (ad.get("models") or [EF.design_model()]):
            model = EF.design_model()       # R9: the batch's designer, whatever was named
        model = EF.model_of(job["kind"], ad, model, walls=walls)     # a model set for the kind in the studio's agent settings
        effort = job_effort(ad, agent, job["kind"], effort, sug, walls=walls, job=job)
        AG.require_confirmation(ad, bool(confirmed))
        if job["kind"] == "studio":         # a studio change (EXTEND.md 2.2 to 2.4; H097): its record, then the queue
            d = _confirm_studio(p, jid, job, agent, model, effort, ad)
            QUEUE.submit(d)
            return job_view(p, jid)
        reuse = None
        if job["kind"] == "archive":
            from . import reuse as RU
            probs = RU.validate_conditions(p, job.get("conditions") or None)
            if agent == PLACER or ad.get("kind") == PLACER:
                probs += RU.placer_problems(p, job.get("conditions"))
            if probs:
                raise JobError("; ".join(probs))
            reuse = _freeze_reuse(p, job)
        apts = _resolve_apartments(p, job)
        walls_block = None
        if walls:                          # STEP3.md section 1: the checks hold still, the subdivision has its export
            info = {a["id"]: a for a in _pj().apartments(p, job["subdivision"])}
            probs = walls_problems(p, job["kind"], job["subdivision"], [{"id": a["id"]} for a in apts], info, job.get("review"))
            if probs:
                raise JobError("; ".join(probs))
            walls_block = {"from": job["subdivision"], "project": _pj().load(p).get("id"),
                           "apartments": {a["id"]: {"floor": info[a["id"]]["floor"], "unit": info[a["id"]]["unitId"]} for a in apts}}
        cids = set(job.get("comments") or [])
        comments = [c for c in _canvas().comments(p) if c.get("id") in cids] if cids else []
        context = _context_of(p, job, comments)
        brief_files = {(n if n.endswith(".md") else f"{n}.md"): t for n, t in _brief().snapshot(p).items()}
        QUEUE.seq += 1
        job.update(agent={"name": agent, "model": model, "effort": effort, "list_file": str(agents_file().resolve())},
                   limits=JF.limits(job["kind"], len(apts), walls=walls), seq=QUEUE.seq,
                   confirmed={"at": now(), "codex": bool(ad.get("needs_confirmation")) and bool(confirmed)},
                   can_ask=bool((ad.get("session_argv") or {}).get("resume")))
        if job["kind"] == "design" and not walls and ad.get("fast_design") is True \
                and all(a["start"] in ("new", "differ") for a in apts):     # adapting a design stays with the studio agent
            from . import fastdesign as FD           # R9, H270: one fast designer per apartment, as the archive batch
            job["fast"] = FD.settings_of(QUEUE.limit)
            job["can_ask"] = False
        from . import adaptfast as AF
        if AF.applies(job, ad, apts, walls):         # one accepted design adapted: the fast adapt task (adaptfast.py)
            job["adapt_fast"] = AF.settings_of()
            job["limits"]["max_checks"] = job["adapt_fast"]["max_checks"]
            if not os.environ.get("STC_STUDIO_JOB_AGENT_MIN"):       # the tests' own limit stays
                job["limits"]["agent_min"] = job["adapt_fast"]["limit_min"]
        if job["kind"] in ("archive", "archive_check", "check"):
            job["archive_home"] = str(_archive_home())
        d = job_dir(p, jid)
        try:
            if walls_block:
                _freeze_walls(p, d, job["subdivision"])
            JF.write_agent(d, job, brief_files=brief_files, apartments=apts, comments=comments, reuse=reuse, context=context,
                           walls=walls_block)
        except Exception:
            for sub in ("agent", "brief.start", "frozen"):
                shutil.rmtree(d / sub, onerror=_writable_again)
            raise
        job["apartments"] = [{"id": a["id"], "start": a["start"], "base": a["base"], "outline_key": a["outline_key"]} for a in apts]
        save_job(p, job)
        Q.set_status(d, "waiting", runner=None, child=None, error=None, summary=None, started=None, finished=None)
    QUEUE.submit(d)
    return job_view(p, jid)


def _confirm_studio(p, jid: str, job: dict, agent: str, model: str, effort, ad: dict) -> Path:
    """The confirm of a studio change (`extend.studio.confirm`): the change recorded in the studio home, the job's
    agent, limits and status set; the worktree and the messages are made by its runner (`preparing`)."""
    from .extend import studio as ST
    QUEUE.seq += 1
    job.update(agent={"name": agent, "model": model, "effort": effort, "list_file": str(agents_file().resolve())}, seq=QUEUE.seq,
               confirmed={"at": now(), "codex": False}, can_ask=bool((ad.get("session_argv") or {}).get("resume")))
    try:
        job = ST.confirm(p, jid, job, agent=agent, model=model, effort=effort, list_file=job["agent"]["list_file"])
    except (ST.StudioError, ST.H.HomeError, ST.G.GitError) as e:
        raise JobError(str(e))
    d = job_dir(p, jid)
    save_job(p, job)
    Q.set_status(d, "waiting", runner=None, child=None, error=None, summary=None, started=None, finished=None)
    return d


def _freeze_walls(p, d: Path, sid: str) -> None:
    """At confirm of a job that may move walls (STEP3.md section 1): its subdivision and her export of it, frozen into
    `frozen/walls/from/` outside the agent's reach; the walls tool and the runner apply walls only to these copies."""
    from . import subedit as SE
    try:
        doc = SE.export_of(p, sid)
    except SE.WallsError as e:
        raise JobError(str(e))
    out = Path(d) / "frozen" / "walls" / "from"
    Q.dump(out / "subdivision.json", _pj().subdivision(p, sid))
    Q.dump(out / "export.json", doc)


def _writable_again(fn, path, exc) -> None:
    """rmtree's error handler: a read-only file (a sealed tool wrapper) is made writable and removed."""
    import stat
    try:
        os.chmod(path, stat.S_IWRITE | stat.S_IREAD)
        fn(path)
    except OSError:
        pass


def _archive_home() -> Path:
    from . import archive_add as AA
    return AA.archive_home()


def _freeze_reuse(p, job: dict) -> dict:
    """What an archive job reads at confirm (ARCHIVE.md section 1.5): its conditions and the project's designs of the moment
    (`project_designs.json`)."""
    from . import reuse as RU
    return {"conditions": RU.live_conditions(dict(job.get("conditions") or {})), "project_designs": RU.project_designs(p)}


def stop(p, jid: str) -> dict:
    """Stop a job: a waiting one leaves the queue at once; a running one is stopped on a thread (the route answers at
    once; route handlers hold the app's lock and never wait on an agent)."""
    job = load_job(p, jid)
    st = job_state(p, jid, job)
    if st in ("proposed", "dismissed"):
        raise JobError(f"{jid} is {st}; a proposal is dismissed, not stopped")
    d = job_dir(p, jid)
    if st in Q.FINAL:
        return job_view(p, jid)
    if st == Q.ASKING:                     # nothing runs while it waits for the architect: it ends at once
        from . import runner as R
        R.finish_stopped_while_asking(d)
        if job.get("kind") == "studio":     # its studio change ends stopped too (H097)
            from .extend import studio as ST
            ST.on_job_stopped(job, "stopped while it waited for your answer")
        return job_view(p, jid)
    if st == "waiting" and QUEUE.position(d) is not None:
        QUEUE.stop(d)
        if job.get("kind") == "studio":
            from .extend import studio as ST
            ST.on_job_stopped(job, "stopped before it started")
        return job_view(p, jid)
    (d / "stop.request").write_text(now() + "\n", encoding="utf-8")
    threading.Thread(target=QUEUE.stop, args=(d,), daemon=True, name=f"stop-{jid}").start()
    return dict(job_view(p, jid), stopping=True)


# ------------------------------------------------------------------------------------------ the answer (AP19) --

def _runner():
    from . import runner as R
    return R


def questions(p, jid: str) -> list[dict]:
    """The questions of a job's agent with the architect's answers (questions.json), each option picture as a job_picture URL."""
    out = []
    for q in _runner().load_questions(job_dir(p, jid)):
        q = json.loads(json.dumps(q))
        q.pop("session", None)
        for o in q.get("options") or []:
            o["picture_url"] = picture_url(p, jid, o["picture"]) if o.get("picture") else None
        q["job"] = jid
        out.append(q)
    return out


def validate_answer(p, doc) -> list[str]:
    """The problems of an answer to a job's open question: {job, key (an option of it) or null, text}."""
    if not isinstance(doc, dict):
        return ["the answer must be a JSON object {job, key, text}"]
    jid = doc.get("job")
    try:
        job = load_job(p, jid)
    except JobError as e:
        return [str(e)]
    st = job_state(p, jid, job)
    if st != Q.ASKING:
        return [f"{jid} is {st}; it does not wait for an answer"]
    q = _runner().open_question(_runner().load_questions(job_dir(p, jid)))
    if q is None:
        return [f"{jid} has no open question"]
    key, text = doc.get("key"), doc.get("text")
    probs = []
    if key is not None and not isinstance(key, str):
        probs.append("key must be the key of an option, or null")
    elif key:
        keys = [o.get("key") for o in q.get("options") or []]
        if not keys:
            probs.append(f"question {q['n']} of {jid} has no options; answer in words")
        elif key not in keys:
            probs.append(f"question {q['n']} of {jid} has no option {key!r} (its options: {', '.join(keys)})")
    if text is not None and not isinstance(text, str):
        probs.append("text must be text")
    if not key and not (isinstance(text, str) and text.strip()):
        probs.append("give a choice (key) or the architect's words (text)")
    return probs


def answer(p, jid: str, key=None, text=None, via: dict | None = None) -> dict:
    """The architect's answer to the open question of job `jid` (on its card, or passed on from the chat): recorded in
    questions.json, then the job is queued again; its runner resumes the same agent conversation with the answer."""
    CLK.refuse_agents()
    p = Path(p)
    key = key or None
    text = text.strip() if isinstance(text, str) and text.strip() else None
    with _LOCK:
        probs = validate_answer(p, {"job": jid, "key": key, "text": text})
        if probs:
            raise JobError("; ".join(probs))
        d = job_dir(p, jid)
        R = _runner()
        qs = R.load_questions(d)
        q = R.open_question(qs)
        opt = next((o for o in q.get("options") or [] if o.get("key") == key), None) if key else None
        via = dict(via or {})
        q["answer"] = {"key": key, "title": (opt or {}).get("title"), "text": text, "at": now(), "via": via.get("via") or "card",
                       "turn": via.get("turn"), AR.KEY: AR.said(via)}
        R.save_questions(d, jid, qs)
        Q.set_status(d, "waiting", child=None, error=None)
    QUEUE.submit(d)
    return job_view(p, jid)


def _question_words(q: dict) -> str:
    opts = "; ".join(f"{o['key']} \"{o.get('title')}\"" for o in q.get("options") or [])
    return f"\"{q.get('question')}\"" + (f" Options: {opts}." if opts else " (an answer in words)")


def open_questions_text(p) -> str | None:
    """One line for the orchestrator's prompt while any job waits for the architect's answer, else None."""
    p = Path(p)
    items = []
    for jid in job_ids(p):
        d = job_dir(p, jid)
        if (Q.read_status(d) or {}).get("state") != Q.ASKING:
            continue
        q = _runner().open_question(_runner().load_questions(d))
        if q:
            items.append(f"{jid} (question {q['n']}): {_question_words(q)}")
    if not items:
        return None
    return ("Jobs waiting for the architect's answer (their cards are in the chat): " + " ".join(items)
            + " If the architect answers one in their words below, pass their answer on with the desk tool's answer verb; never answer for them.")


# ------------------------------------------------------------------------------------------------------ the view --

def _seconds(a: str | None, b: str | None = None) -> float | None:
    import datetime as dt
    try:
        t0 = dt.datetime.fromisoformat(a)
        t1 = dt.datetime.fromisoformat(b) if b else dt.datetime.now()
        return round((t1 - t0).total_seconds(), 1)
    except Exception:   # noqa: BLE001
        return None


def times(st: dict) -> dict:
    """{working, asking} seconds of a job from its status history: the time its agents worked (working, reviewing,
    measuring) and the time it waited for the architect's answer, each up to now or to its end. None before it started."""
    import datetime as dt
    hist = [h for h in st.get("history") or [] if isinstance(h, dict) and h.get("at")]
    if not st.get("started") or not hist:
        return {"working": _seconds(st["started"], st.get("finished")) if st.get("started") else None, "asking": None}
    end = st.get("finished") or dt.datetime.now().isoformat(timespec="seconds")
    work = ask = 0.0
    asked = False
    for h, nxt in zip(hist, hist[1:] + [{"at": end}]):
        span = _seconds(h["at"], nxt["at"]) or 0.0
        if h.get("state") in Q.RUNNING:
            work += max(span, 0.0)
        elif h.get("state") == Q.ASKING:
            ask += max(span, 0.0)
            asked = True
    return {"working": round(work, 1), "asking": round(ask, 1) if asked else None}


def _output_kind(job: dict, role: str) -> str:
    try:
        if role == "reviewer":
            return "claude-stream-json"
        ad = AG.get(job["agent"]["name"], job["agent"].get("list_file") or agents_file())
        return ad.get("output", "plain")
    except Exception:   # noqa: BLE001
        return "claude-stream-json"


def job_view(p, jid: str, job: dict | None = None) -> dict:
    """One row of the jobs panel: the record, the state, what it does now, tokens, cost, time, queue place."""
    job = job if job is not None else load_job(p, jid)
    d = job_dir(p, jid)
    st = Q.read_status(d) or {}
    state = st.get("state") or ("dismissed" if job.get("dismissed") else "proposed")
    run = Q.load(d / "run.json") or {}
    steps = run.get("steps") or {}
    costs = [s.get("cost_usd") for s in steps.values() if isinstance(s.get("cost_usd"), (int, float))]
    activity, tokens = None, None
    child_log = (st.get("child") or {}).get("log") if isinstance(st.get("child"), dict) else None
    qs = questions(p, jid)
    if state == "working":
        a = AC.read(d / "logs" / (child_log or "agent.log"), _output_kind(job, "agent"))
        activity, tokens = a["activity"], a["tokens"]
    elif state == Q.ASKING:
        q = next((x for x in reversed(qs) if not x.get("answer")), None)
        activity = T.coded(f"waiting for your answer: {q['question']}", "job.activity.asking.question", q=str(q["question"])) if q else \
            T.coded("waiting for your answer", "job.activity.asking")
    elif state == "reviewing":
        a = AC.read(d / "logs" / (child_log or "reviewer.log"), "claude-stream-json")
        activity, tokens = a["activity"], a["tokens"]
        activity = f"review: {activity}" if activity else T.coded("reviewing the plans", "job.activity.reviewing")
    elif state == "measuring":
        activity = T.coded("measuring the plans", "job.activity.measuring")
    pos = QUEUE.position(d) if state == "waiting" else None
    if state == "waiting":
        activity = T.coded(f"waiting for a free place (number {pos} in the queue)", "job.activity.waiting.place", pos=pos) if pos else \
            T.coded("waiting", "job.activity.waiting")
    label = None
    ag = job.get("agent") or job.get("suggested") or {}
    try:
        name = ag.get("name") or ag.get("agent")
        if name:
            label = agent_label(dict(agents_doc()["agents"].get(name) or {}, name=name), ag.get("model"))
    except Exception:   # noqa: BLE001
        pass
    studio = None
    if job.get("kind") == "studio":         # a studio change (EXTEND.md 2.6; H097): its change and stage for the card
        from .extend import studio as ST
        studio = ST.job_info(p, jid, job, state)
        if state == "working" and studio.get("state") in ("preparing", "checking"):
            activity = studio.get("words")
    letters = plan_letters(p, jid) if state == "done" else {}
    tm = times(st)
    offer = None
    if job.get("kind") == "design":          # R9, H270: the look into the archive before the design agent
        from . import design_offer as DO
        offer = DO.view(p, jid)
    return {"offer": offer, "studio": studio, "id": jid, "kind": job.get("kind"), "title": job.get("title"), "subdivision": job.get("subdivision"),
            "title_code": T.message_of(W.title(job.get("title"))), "summary_codes": W.codes_of(W.summary(job.get("summary"))),
            "apartments": job.get("apartments") or [], "summary": job.get("summary"), "state": state,
            "agent": AR.read_agent(job.get("agent")), "agent_label": label, "suggested": job.get("suggested"), "turn": (job.get("proposed") or {}).get("turn"),
            "proposed": job.get("proposed"), "confirmed": job.get("confirmed"), "dismissed": job.get("dismissed"),
            "comments": job.get("comments") or [], "uploads": job.get("uploads") or [], "research": job.get("research") or [],
            "review": job.get("review"), "review_dropped": job.get("review_dropped") is True,
            "walls": job.get("walls") is True, "windows": windows_of(job), "windows_because": job.get("windows_because"),
            "windows_dropped": job.get("windows_dropped") is True, "windows_by": AR.read(job.get("windows_by")),
            "error": st.get("error"), "error_code": T.message_of(W.job_error(st.get("error"))),
            "activity": activity, "activity_code": T.message_of(W.activity(activity)), "tokens": tokens,
            "cost_usd": round(sum(costs), 4) if costs else None, "started": st.get("started"), "finished": st.get("finished"),
            "seconds": tm["working"], "asking_s": tm["asking"], "position": pos,
            "questions": qs, "question": next((x for x in reversed(qs) if not x.get("answer")), None) if state == Q.ASKING else None,
            "proposals": [f"{jid}/{a}/{k}" for a, ks in letters.items() for k in ks],
            "plans": sum(len(ks) for ks in letters.values()) if state == "done" else None,
            "has_options": state == "done" and (d / "result" / "options.json").is_file(),
            "result_summary": st.get("summary")}


def _settle(p) -> None:
    """After a job ended done: its comments are marked used (idempotent; once per job and server)."""
    for jid in job_ids(p):
        key = (str(p), jid)
        if key in _SETTLED:
            continue
        job = Q.load(job_dir(p, jid) / "job.json") or {}
        st = job_state(p, jid, job)
        if st in Q.FINAL or st == "dismissed":
            if st == "done" and job.get("comments"):
                _canvas().mark_used(p, job["comments"], jid)
            if st == "done" and job.get("kind") == "research":
                try:
                    from . import research as RS
                    RS.register(p, jid, job)
                except Exception:   # noqa: BLE001  (the jobs list must not fail on the research part)
                    pass
            if st == "done":
                _on_done_hook(p, jid, job)
            _SETTLED.add(key)


def state(p) -> dict:
    """Every job of the project, the queue and the agents (the page polls this)."""
    p = Path(p)
    QUEUE.adopt(p)
    _settle(p)
    jobs = [job_view(p, j) for j in job_ids(p)]
    with QUEUE.lock:
        q = {"limit": QUEUE.limit, "running": QUEUE.n_running(), "waiting": len(QUEUE.waiting)}
    return {"jobs": jobs, "queue": q, "agents": agent_list()}


# ------------------------------------------------------------------------------------- for the orchestrator (WP1) --

def checked_words(p, pids: list[str]) -> str:
    """The plans of a job as the tools checked them, and the review's verdicts when it had one (DP25): "checked by the
    tools: 2 of 2 valid, 1 meets the target; no review"."""
    ss = [plan_summary(p, x) for x in pids]
    n = len(ss)
    valid = sum(1 for s in ss if s.get("valid"))
    target = sum(1 for s in ss if s.get("target"))
    out = f"checked by the tools: {valid} of {n} valid, {target} {'meets' if target == 1 else 'meet'} the target"
    rv = [s["verdict"] for s in ss if s.get("verdict")]
    out += f"; review accepted {sum(1 for v in rv if v == 'accepted')} of {len(rv)}" if rv else "; no review"
    return out


def _ended_words(p, jid: str, job: dict, st: dict) -> str:
    s = st.get("state")
    if s == "failed":
        return f"{jid} failed: {st.get('error') or 'no reason given'}."
    if s == "stopped":
        return f"{jid} stopped."
    bits = []
    if job.get("kind") in APT_KINDS:
        letters = plan_letters(p, jid)
        pids = [f"{jid}/{a}/{k}" for a, ks in letters.items() for k in ks]
        bits.append(f"proposals {', '.join(pids)}" if pids else "no plan")
        if pids:
            bits.append(checked_words(p, pids))
    elif job.get("kind") == "brief":
        ch = (Q.load(job_dir(p, jid) / "result" / "brief_changes.json") or {}).get("changes") or []
        bits.append(f"{len(ch)} brief change(s) to accept")
    else:
        bits.append("report ready")
    opts = Q.load(job_dir(p, jid) / "result" / "options.json")
    if isinstance(opts, dict) and opts.get("question"):
        bits.append(f"asks the architect: \"{opts['question']}\"")
    fn = walls_part("ended_words")             # step 3: a job with walls options says so (the whole sentence), else None
    if fn:
        try:
            words = fn(p, jid)
            if isinstance(words, str) and words:
                return words
        except Exception:   # noqa: BLE001  (the events must not fail on the walls part)
            pass
    return f"{jid} done ({'; '.join(bits)})."


def _edit_words(p, jid: str, job: dict, st: dict) -> str:
    """"The architect saved their edit J14 of F2-03 (from J7-A): design J14/F2-03/A, checked by the tools: ..." A design carried
    across their walls edit (`edits.save_carried`: start "carried", `accept_when_done`) is accepted in its subdivision once
    measured, without their click: "The architect's walls edit carried their design of F2-03 (from J7-A) into S3 as J15: ..."."""
    a = next(iter(job.get("apartments") or []), {}) or {}
    apt = a.get("id") or "?"
    base = a.get("base")
    src = "from one room"
    if isinstance(base, str) and PROPOSAL_RE.match(base):
        bj, _, bk = parse_proposal(base)
        src = f"from {bj}-{bk}"
    pids = [f"{jid}/{x}/{k}" for x, ks in plan_letters(p, jid).items() for k in ks]
    carried = a.get("start") == "carried" or job.get("accept_when_done") is True
    sid = job.get("subdivision")
    if carried:
        frm = (job.get("carried") or {}).get("subdivision")
        walls = f" ({sid} from {frm})" if frm else ""
        out = f"The architect's walls edit{walls} carried their design of {apt} ({src}) into {sid} as {jid}"
    else:
        out = f"The architect saved their edit {jid} of {apt} ({src})"
    if pids:
        out += f": design {', '.join(pids)}"
        if st.get("state") == "done":
            out += f", {checked_words(p, pids)}"
    if carried:
        return out + f"; it is accepted in {sid} automatically once measured, without their click."
    return out + "; it is one more design of the apartment, accepted only by their click."


EVENTS_JOINED = ("jobs", "walls_proposals", "settings")
"""The parts whose `events_since` is joined by name (this module's own, the walls part's below, the settings' in
`chat.since_text`); every other part's comes through the seam (`extend.seams.events`, EXTEND.md 3.4)."""


def events_since(p, since: str | None) -> list[str]:
    """What happened to the jobs and designs after `since` (an ISO time; None: everything), in time order, as short
    sentences: confirmed, dismissed, a question of a job's agent and the architect's answer (AP19), ended (done with its
    proposals and review, failed with the reason, stopped), the architect's accepts of designs and brief changes, their own
    interior edits (a job of kind `edit`: "The architect saved their edit J14 of F2-03 (from J7-A)") and their walls edits (a new
    subdivision with `from`), and the events of every other part of the studio (`events_since` of a registered part,
    E0). Read from the files only."""
    p = Path(p)
    since = since or ""
    ev: list[tuple[str, str]] = []
    for jid in job_ids(p):
        job = Q.load(job_dir(p, jid) / "job.json") or {}
        st = Q.read_status(job_dir(p, jid)) or {}
        c = job.get("confirmed") or {}
        if job.get("kind") == "edit":            # the architect's own edit (STEP2.md section 2): one sentence, no confirm, no run
            if c.get("at") and c["at"] > since:
                ev.append((c["at"], _edit_words(p, jid, job, st)))
            continue
        if c.get("at") and c["at"] > since:
            lab = agent_label(dict(agents_doc()["agents"].get((job.get("agent") or {}).get("name")) or {},
                                   name=(job.get("agent") or {}).get("name")), (job.get("agent") or {}).get("model"))
            ev.append((c["at"], f"The architect confirmed {jid} ({lab})."))
        dm = job.get("dismissed") or {}
        if dm.get("at") and dm["at"] > since:
            ev.append((dm["at"], f"{jid} dismissed ({dm.get('why') or 'by the architect'})."))
        if st.get("state") in Q.FINAL and (st.get("finished") or "") > since:
            ev.append((st.get("finished") or "", _ended_words(p, jid, job, st)))
        for q in _runner().load_questions(job_dir(p, jid)):
            if (q.get("asked") or "") > since:
                ev.append((q["asked"], f"{jid} asks the architect (question {q.get('n')}): {_question_words(q)} It waits for their answer; "
                                       f"its card is in the chat."))
            an = q.get("answer") or {}
            if (an.get("at") or "") > since:
                what = " ".join(x for x in ((f"{an['key']} (\"{an.get('title') or ''}\")" if an.get("key") else ""),
                                            (f"\"{an['text']}\"" if an.get("text") else "")) if x)
                where = f"in the chat (turn {an.get('turn')}, passed on by you)" if an.get("via") == "chat" else "on its card"
                ev.append((an["at"], f"The architect answered question {q.get('n')} of {jid} {where}: {what}; the job goes on."))
        acc = Q.load(job_dir(p, jid) / "accept.json") or {}
        for a in acc.get("accepts") or []:
            if (a.get("at") or "") > since:
                n = len(a.get("applied") or [])
                ev.append((a["at"], f"The architect accepted {n} brief change(s) of {jid}"
                                    + (f"; {len(a.get('conflicts') or [])} not applied (changed since the job started)." if a.get("conflicts") else ".")))
    try:                                         # the architect's walls edits (STEP2.md section 3): a subdivision with `from`
        for s in _pj().load(p).get("subdivisions") or []:
            if not s.get("from") or (s.get("chosen") or "") <= since:
                continue
            sd = Q.load(_pj().subdivision_dir(p, s["id"]) / "subdivision.json") or {}
            by = (sd.get("edited") or {}).get("by")
            if isinstance(by, dict) and by.get("kind") == "job":
                continue                         # walls a job proposed and the architect accepted: `walls_proposals.events_since`
            words = ((sd.get("edited") or {}).get("words") or "").strip()
            ev.append((s["chosen"], f"The architect edited the subdivision: {s['id']} from {s['from']}" + (f"; {words}" if words else "")
                       + f". {s['id']} is a subdivision of its own (key {s.get('key')}); {s['from']} stays as it was."))
    except Exception:   # noqa: BLE001  (the events must not fail on the project file)
        pass
    fn = walls_part("events_since")              # step 3: [(iso time, sentence)] of the accepts of a job's walls (STEP3.md 4.7)
    if fn:
        try:
            for item in fn(p, since) or []:
                if isinstance(item, (tuple, list)) and len(item) == 2 and isinstance(item[1], str):
                    ev.append((str(item[0] or ""), item[1]))
        except Exception:   # noqa: BLE001  (the events must not fail on the walls part)
            pass
    try:                                         # every other part's events (EXTEND.md 3.4, E0): the seam joins them
        from . import seams as SM
        ev += SM.events(p, since, skip=EVENTS_JOINED)
    except Exception:   # noqa: BLE001  (the events must not fail on the parts)
        pass
    for sp in sorted((p / "subdivisions").glob("S*/state.json")):
        doc = Q.load(sp) or {}
        for apt, e in (doc.get("apartments") or {}).items():
            for h in ([e.get("accepted")] if e.get("accepted") else []) + list(e.get("history") or []):
                if isinstance(h, dict) and (h.get("at") or "") > since:
                    ev.append((h["at"], f"The architect accepted {h.get('proposal')}."))
    try:                                         # additions to the archive (AR34), the architect's clicks
        from . import archive_add as AA
        for cid, c in AA.ledger(p)["cards"].items():
            conf = c.get("confirmed") or {}
            if (conf.get("at") or "") > since:
                what = "applied the fixes of" if c.get("kind") == "fix" else "added the designs of"
                ev.append((conf["at"], f"The architect {what} card {cid} to the archive ({c.get('state')})."))
            elif c.get("state") == "dismissed" and (c.get("finished") or "") > since:
                ev.append((c["finished"], f"The architect dismissed card {cid}; nothing was added."))
    except Exception:   # noqa: BLE001  (the events must not fail on the other parts)
        pass
    ev.sort(key=lambda x: x[0])
    out, seen = [], set()
    for _, s in ev:
        if s not in seen:
            out.append(s)
            seen.add(s)
    return out


def picture_url(p, jid: str, path: str) -> str:
    """The `job_picture` URL of a picture under the job's result/."""
    from urllib.parse import quote
    return f"{PREFIX}job_picture?folder={quote(str(p))}&job={quote(jid)}&path={quote(path)}"


def option_cards(p) -> list[dict]:
    """The option cards of the jobs that ended done with an `options.json` (shown in the chat as a message of the job).
    A picture is a path under the job's result/ (`job_picture`)."""
    from . import design_offer as DO
    out = DO.cards(p)                       # R9, H270: the archive's offers of design proposals, under their turns
    for jid in job_ids(p):
        d = job_dir(p, jid)
        st = Q.read_status(d) or {}
        if st.get("state") != "done":
            continue
        doc = Q.load(d / "result" / "options.json")
        if not isinstance(doc, dict):
            continue
        out.append({"card": jid, "job": jid, "question": doc.get("question"), "about": doc.get("about"), "at": st.get("finished"),
                    "options": [{"key": o.get("key"), "title": o.get("title"), "text": o.get("text"),
                                 "picture": {"job": jid, "path": o["picture"]} if o.get("picture") else None,
                                 "picture_url": picture_url(p, jid, o["picture"]) if o.get("picture") else None}
                                for o in doc.get("options") or []]})
    return out


def _copy_if_changed(src: Path, dst: Path) -> None:
    if not src.is_file():
        return
    if dst.is_file():
        a, b = src.stat(), dst.stat()
        if a.st_size == b.st_size and a.st_mtime_ns == b.st_mtime_ns:
            return
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def _fmt_s(s) -> str:
    if not isinstance(s, (int, float)):
        return "-"
    s = int(s)
    return f"{s // 60} min {s % 60:02d} s" if s >= 60 else f"{s} s"


def write_view(p, view_dir) -> None:
    """`jobs.md` and `jobs/J<n>/` of the orchestrator's view: every job in one paragraph; for an ended job its report,
    review, options, brief changes and plan pictures (copied only when changed)."""
    p = Path(p)
    v = Path(view_dir)
    L = ["# Jobs", "", "Every job of the project, newest last: id, kind, state, apartments, agent, time, cost, then its summary. "
         "A design or archive job runs one agent; the tools check and measure every plan, and a second agent reviews them "
         "only in a job proposed with `review: true` and `review_because` (the architect's words asking for it). "
         "An ended job's report, review (if it had one), options and plan pictures are in `jobs/<id>/`. A job in state `asking` waits for "
         "The architect's answer to its agent's question; its questions and answers are in `jobs/<id>/questions.json`, the "
         "pictures of the options in `jobs/<id>/questions/`.", ""]
    for jid in job_ids(p):
        j = job_view(p, jid)
        apts = ", ".join(f"{a['id']} ({a.get('start') or 'new'})" for a in j["apartments"]) or "none"
        cost = f"${j['cost_usd']:.2f}" if isinstance(j.get("cost_usd"), (int, float)) else "-"
        line = (f"- **{jid}** {j['kind']}, {j['state']}: \"{j['title']}\". Apartments: {apts}. Agent: {j.get('agent_label') or '-'}. "
                f"Time: {_fmt_s(j.get('seconds'))}. Cost: {cost}.")
        if j.get("walls"):
            line += f" {walls_line(j['apartments'])}"
        if j.get("error"):
            line += f" Why: {j['error']}"
        if j.get("proposals"):
            line += f" Proposals: {', '.join(j['proposals'])}."
            cw = checked_words(p, j["proposals"])
            line += f" {cw[0].upper()}{cw[1:]}."
        L.append(line)
        L.append(f"  Summary: {j.get('summary') or '-'}")
        for q in j.get("questions") or []:
            an = q.get("answer")
            said = (" ".join(x for x in ((an.get("key") or ""), (f"\"{an['text']}\"" if an.get("text") else "")) if x) if an else "")
            L.append(f"  Question {q.get('n')}: {_question_words(q)} " + (f"The architect answered: {said}." if an else "Waits for the architect's answer."))
        if j.get("questions"):
            res = job_dir(p, jid) / "result"
            _copy_if_changed(job_dir(p, jid) / "questions.json", v / "jobs" / jid / "questions.json")
            if (res / "questions").is_dir():
                for f in (res / "questions").rglob("*.png"):
                    _copy_if_changed(f, v / "jobs" / jid / f.relative_to(res).as_posix())
        if j["state"] in Q.FINAL:
            res = job_dir(p, jid) / "result"
            for n in ("report.json", "report.md", "review.json", "options.json", "brief_changes.json"):
                _copy_if_changed(res / n, v / "jobs" / jid / n)
            if (res / "plans").is_dir():
                for f in (res / "plans").rglob("*.png"):
                    _copy_if_changed(f, v / "jobs" / jid / f.relative_to(res).as_posix())
    text = "\n".join(L) + "\n"
    f = v / "jobs.md"
    if not f.is_file() or f.read_text(encoding="utf-8") != text:
        _write_text(f, text)


def _write_text(f: Path, text: str) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + f".{os.getpid()}.tmp")
    tmp.write_bytes(text.encode("utf-8"))
    os.replace(tmp, f)


# ------------------------------------------------------------------------------------------------------- routes --

def _project(body) -> Path:
    return _pj().check_folder((body or {}).get("folder"))


def _jobs(query, body):
    return 200, state(_project(body))


def _job_confirm(query, body):
    body = body or {}
    p = _project(body)
    try:
        return 200, confirm(p, body.get("job"), agent=body.get("agent") or None, model=body.get("model") or None,
                            confirmed=body.get("confirm") is True, effort=body.get("effort") or None)
    except AG.ConfirmationNeeded as e:
        return 409, {"error": str(e), "needs_confirmation": True}
    except AG.AgentError as e:
        raise JobError(str(e))


def _job_windows(query, body):
    body = body or {}
    return 200, set_windows(_project(body), body.get("job"), body.get("windows"))


def _job_dismiss(query, body):
    body = body or {}
    return 200, dismiss(_project(body), body.get("job"))


def _job_stop(query, body):
    body = body or {}
    return 200, stop(_project(body), body.get("job"))


def _job_answer(query, body):
    body = body or {}
    return 200, answer(_project(body), body.get("job"), key=body.get("key"), text=body.get("text"), via={"via": "card"})


def _job_limit(query, body):
    return 200, {"limit": QUEUE.set_limit((body or {}).get("limit"))}


def _job_sheet(query, body):
    from . import sheet as SH
    body = body or {}
    return 200, SH.job_sheet(_project(body), body.get("job"))


def picture(p, jid: str, rel) -> bytes:
    """A PNG under the job's result/ only."""
    res = (job_dir(p, jid) / "result").resolve()
    if not isinstance(rel, str) or not rel.strip():
        raise JobError("give the picture's path under the job's result/")
    f = (res / rel).resolve()
    if res not in f.parents or f.suffix.lower() != ".png" or not f.is_file():
        raise JobError(f"{jid} has no picture {rel!r}")
    return f.read_bytes()


def _job_picture(query, body):
    q = query or {}
    return 200, picture(_project({"folder": q.get("folder")}), q.get("job"), q.get("path")), "image/png"


ROUTES = {("POST", PREFIX + "jobs"): _jobs,
          ("POST", PREFIX + "job_confirm"): CLK.guard_agents(_job_confirm),
          ("POST", PREFIX + "job_windows"): _job_windows,
          ("POST", PREFIX + "job_dismiss"): _job_dismiss,
          ("POST", PREFIX + "job_stop"): _job_stop,
          ("POST", PREFIX + "job_answer"): CLK.guard_agents(_job_answer),
          ("POST", PREFIX + "job_limit"): _job_limit,
          ("POST", PREFIX + "job_sheet"): _job_sheet,
          ("GET", PREFIX + "job_picture"): _job_picture}
