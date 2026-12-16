"""Adding designs of a studio project to the archive (decision AR34; ARCHIVE.md sections 3 and 4).

Nothing enters the archive before the architect confirms. The orchestrator answers "add the current designs of floor 1 to the
archive" with the desk verb `archive-add <file.json>` (`{designs: "accepted" | [ids], apartments, floors, subdivision?,
note}`); the desk tool runs the pre-check (read only) and writes `outbox/archive-<time>.json`; the server ingests it as
card `R<n>` (the pre-check runs again), one row per design: new, already in the archive (one more use), looks like an
existing design (with the look-alike's picture and a tick, unticked by default: "ask me each time"), or cannot be added.
The architect ticks the near duplicates they want and clicks Add (`archive_confirm`); the server appends to `<STC_HOME>/archive/`
on a thread (`stc.archive.studio.add_designs`, the archive side) and records the result in the project's ledger. The
repository's orchestrator commits `archive/` (`stc archive commit`); the server never runs git.

The page asks without the chat too (the Options panel and the design sheet): `archive_ask {folder, designs: [ids]}` makes
the same card with no turn (`turn` None: the chat lists a card under the turn that posted it, so this one shows only where
it was asked) and answers it; `archive_card {folder, card}` reads one card while it is `adding`; `archive_status {folder,
designs: [ids]}` says per design what the pre-check says and whether it is in the archive (read only, nothing written).

    <project>/archive.json   this module only: {format: stc-studio-archive@1,
        cards: {R1: {turn, kind: "add" | "fix", rows, state: open | adding | done | failed | dismissed,
                     confirmed: {at, near} | null, created, finished, request, results, problems, job}},
        additions: [{design, card, at, hash, occ_id, shape_id, shape_new, pl_id, status, verdict_id, lineage, measured,
                     problems} | {design, card, at, status: "left_out", near: {hash, agreement}}]}
    <project>/chat/cards/R<n>/<job>-<apt>-<k>.png and .near.png   the pictures of a card's rows

The archive check (section 4) is a job of kind `archive_check` that only reports; the architect chooses fixes on its option card,
the orchestrator posts a fix card (`archive-fix <job> <fix ids>`, only fixes the server can apply, all append only), and
their Add applies them through the same confirm. A card left `adding` by a server restart is run again when the project
is next opened (`resume`, from the chat's state; every step of the archive side is keyed, so nothing is doubled).

The archive side is reached only through `studio_api()` and `health_api()`; the tests replace them with a stand-in.

Preview mode (EXTEND.md 2.5 step 2 and 3.4, E0): in the preview of a studio change (`STC_STUDIO_PREVIEW`) Add is
refused in words and no card left `adding` is taken up again; the cards are posted and shown as usual.

A plan with open pieces of wall or free-standing walls (drawing format 2, docs/open_walls.md) is a row like any other
(decision IN90, H324): the archive side writes it as the archive import writes format 2 (hash `dz2`, the lists kept).

A design of a walls option (step 3, STEP3.md section 4.7) is added like any design; its item carries `walls: {job,
option, from, subdivision}` (its outline came from walls an agent proposed and the architect accepted), which the archive side
keeps in the provenance's `inputs.studio`, and `accepted` is read in the subdivision the architect accepted the option into.
"""
from __future__ import annotations

import json
import re
import shutil
import threading
from pathlib import Path

from . import jobs as J
from . import queue as Q

PREFIX = J.PREFIX
FILE = "archive.json"
FORMAT = "stc-studio-archive@1"
MAX_DESIGNS = 48
CARD_RE = re.compile(r"^R[1-9][0-9]{0,6}$")
ROW_KINDS = ("new", "exact", "near", "refused")
_LOCK = threading.RLock()
_RUNNING: dict = {}          # (project, card) -> thread
_RESUMED: set = set()        # projects whose cards left `adding` were taken up again in this server


class ArchiveAddError(ValueError):
    pass


# ---------------------------------------------------------------------------------------------- the archive side --

def studio_api():
    """`stc.archive.studio` (WP-A): precheck, add_designs, approve, withdraw, approvals, drawing_hash."""
    try:
        from stc.archive import studio as ST
    except ImportError as e:
        raise ArchiveAddError(f"adding to the archive is not installed yet (stc.archive.studio: {e})")
    return ST


def health_api():
    """`stc.archive.health` (WP-A): check(home, project=None)."""
    try:
        from stc.archive import health as HE
    except ImportError as e:
        raise ArchiveAddError(f"the archive check is not installed yet (stc.archive.health: {e})")
    return HE


def _preview() -> str | None:
    """The studio change this server previews (`extend.seams.preview`, EXTEND.md 3.4), or None."""
    from . import seams as SM
    return SM.preview()


def _refuse_in_preview(what: str) -> None:
    """In the preview of a studio change an archive write is refused in words (AP33; EXTEND.md 2.5 step 2)."""
    from . import seams as SM
    if SM.preview():
        raise ArchiveAddError(SM.preview_refusal(what))


def archive_home() -> Path:
    """The server's STC_HOME (the folder holding archive/), else the resolved home."""
    try:
        from . import app
        h = app.home()
        if h is not None:
            return Path(h)
    except Exception:   # noqa: BLE001
        pass
    from stc import config
    return Path(config.resolve_home(None).path)


def after_add(home) -> None:
    """After an addition: the similarity index is built in the background, so the next search does not wait."""
    def build():
        try:
            from stc.floorplan import similar as SM
            SM.load_index(home)
        except Exception:   # noqa: BLE001  (a stale index is rebuilt on the next search)
            pass
    threading.Thread(target=build, daemon=True, name="studio-similar-index").start()


def facts_after_add(home) -> dict:
    """After an addition (H332): the facts of every interior that has none are built, before the card is answered, so the
    added interiors are judged at once (not `not_checked`) and the ranking and the fill count them. The same build as
    `stc archive facts build` (`compliance.build_facts`, resumable: only what is missing is measured). Never raises:
    {measured, failed, seconds} or {error}."""
    try:
        from stc.floorplan import compliance as CO
        r = CO.build_facts(None, None, home, progress=lambda s: None)
        try:            # H346: the stretch index of the new archive state, built in the background (never waited for)
            from . import parametric as PM
            PM.ensure_index(home)
        except Exception:   # noqa: BLE001  (stretched stays "not ready" until the next read starts it)
            pass
        return {"measured": r.get("measured"), "failed": len(r.get("failed") or []), "seconds": r.get("seconds")}
    except Exception as e:   # noqa: BLE001  (the facts are built by the next `stc archive facts build`)
        return {"error": repr(e)}


# ------------------------------------------------------------------------------------------------- the ledger --

def path(p) -> Path:
    return Path(p) / FILE


def ledger(p) -> dict:
    doc = Q.load(path(p))
    if not isinstance(doc, dict):
        doc = {}
    doc.setdefault("format", FORMAT)
    doc["cards"] = doc.get("cards") if isinstance(doc.get("cards"), dict) else {}
    doc["additions"] = doc.get("additions") if isinstance(doc.get("additions"), list) else []
    return doc


def _save(p, doc: dict) -> None:
    Q.dump(path(p), dict(doc, format=FORMAT))


def cards_dir(p, cid: str) -> Path:
    return Path(p) / "chat" / "cards" / cid


# ----------------------------------------------------------------------------------------------- the designs --

def _accepted_designs(p, sid: str, apts: list[str]) -> tuple[list[str], list[str]]:
    from . import designs as DS
    st = DS.read_state(p, sid).get("apartments") or {}
    out, probs = [], []
    for a in apts:
        acc = (st.get(a) or {}).get("accepted") if isinstance(st.get(a), dict) else None
        if isinstance(acc, dict) and acc.get("proposal"):
            out.append(acc["proposal"])
        else:
            probs.append(f"{a} has no accepted design in {sid}")
    return out, probs


def resolve_request(p, doc) -> tuple[list[str], list[str]]:
    """The designs a request names (ARCHIVE.md section 3.1): `designs: "accepted"` takes the accepted design of each
    named apartment, or of every apartment of the named floors, in the subdivision (default the current one); a list of
    ids takes those (a named apartment without an accepted design is refused; of a floor, the apartments that have one).
    Each must exist with measures; a design named twice counts once; at most 48. (designs, problems)."""
    from . import approvals as AP
    if not isinstance(doc, dict):
        return [], ["the request must be a JSON object {designs, apartments, floors, subdivision, note}"]
    PJ = J._pj()
    ds = doc.get("designs")
    probs: list[str] = []
    names: list[str] = []
    if ds == "accepted":
        sid = doc.get("subdivision") or PJ.current(p)
        if not sid:
            return [], ["the project has no subdivision yet"]
        try:
            known = {a["id"]: a for a in PJ.apartments(p, sid)}
        except Exception as e:   # noqa: BLE001
            return [], [f"subdivision {sid!r}: {e}"]
        apts = doc.get("apartments") or []
        floors = doc.get("floors") or []
        if not isinstance(apts, list) or not isinstance(floors, list):
            return [], ["apartments and floors must be lists"]
        if not apts and not floors:
            probs.append('"accepted" needs the apartments or floors whose accepted designs are meant')
        bad = [a for a in apts if a not in known]
        if bad:
            probs.append(f"subdivision {sid} has no apartment {', '.join(map(str, bad))}")
        got, pr = _accepted_designs(p, sid, [a for a in apts if a in known])       # a named apartment must have one
        names, probs = got, probs + pr
        for f in floors:                                                          # a floor: the apartments that have one
            on = [a for a, x in known.items() if isinstance(f, int) and x.get("floor") is not None and x["floor"] + 1 == f]
            if not on:
                probs.append(f"floor {f!r} has no apartment in subdivision {sid}")
                continue
            got, _ = _accepted_designs(p, sid, [a for a in on if a not in apts])
            if not got:
                probs.append(f"no apartment of floor {f} has an accepted design in {sid}")
            names += [x for x in got if x not in names]
    elif isinstance(ds, list) and ds:
        names = [d for d in ds]
    else:
        return [], ['designs must be "accepted" (with apartments or floors) or a list of design ids such as J7/F2-03/A']
    out = []
    for d in names:
        if d in out:
            continue
        try:
            AP.design_info(p, d)
        except AP.ApprovalError as e:
            probs.append(str(e))
            continue
        out.append(d)
    if len(out) > MAX_DESIGNS:
        probs.append(f"one card adds at most {MAX_DESIGNS} designs, this one {len(out)}: split it")
    if doc.get("note") is not None and not isinstance(doc.get("note"), str):
        probs.append("note must be text")
    return out, probs


def _stream_init(log: Path) -> dict:
    if log.is_file():
        for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line.startswith("{"):
                try:
                    ev = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if isinstance(ev, dict) and ev.get("type") == "system":
                    return ev
    return {}


def _who(d: Path, job: dict, run: dict) -> dict:
    if job.get("kind") == "edit":       # the architect drew it themselves (STEP2.md section 2, AR34): a person, no model
        return {"designer_kind": "human", "agent": "martin", "model": None, "model_alias": None, "model_from": None,
                "tool": "studio-next editor", "reasoning_effort": None,
                "orchestration": f"studio-next edit {job['id']} by the architect, no agent", "session_id": None}
    ag = job.get("agent") or {}
    step = (run.get("steps") or {}).get("agent") or {}
    init = _stream_init(d / "logs" / (step.get("log") or "agent.log"))
    out = step.get("output") or ""
    tool = {"claude-stream-json": "Claude Code", "codex-text": "Codex CLI"}.get(out, "")
    if ag.get("name") == "placer" or (job.get("agent") or {}).get("kind") == "placer":
        tool = "stc floorplan reuse placer"
    ver = init.get("claude_code_version") or init.get("version")
    rv = (run.get("steps") or {}).get("reviewer") or {}
    orch = f"studio-next job {job['id']} ({job.get('kind')})" + (f", reviewed by Claude {rv.get('model')}" if rv else ", no review")   # DP25
    return {"designer_kind": "agent", "agent": ag.get("name"), "model": init.get("model") or ag.get("model"),
            "model_alias": ag.get("model"), "model_from": "stream" if init.get("model") else "alias",
            "tool": f"{tool} {ver}".strip() if tool else (ag.get("name") or None),
            "reasoning_effort": step["effort"] if "effort" in step else ag.get("effort"),   # AP25: the level passed to the agent
            "orchestration": orch, "session_id": step.get("session") or init.get("session_id")}


def _run_facts(p, d: Path, job: dict, run: dict, st: dict, apt: str, run_dir: Path | None = None) -> dict:
    steps = run.get("steps") or {}
    agent_steps = [s for k, s in steps.items() if k.split(".")[0] == "agent"]
    costs = [s.get("cost_usd") for s in steps.values() if isinstance(s.get("cost_usd"), (int, float))]
    toks = [s.get("tokens") for s in steps.values() if isinstance(s.get("tokens"), int)]
    checks = (run_dir or d / "agent" / "apts" / apt) / "work" / "checks.jsonl"
    n_checks = sum(1 for ln in checks.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()) if checks.is_file() else 0
    last = agent_steps[-1] if agent_steps else {}
    pid = J._pj().load(p).get("id")
    return {"run_id": f"studio-next {pid} {job['id']}", "batch": job["id"], "attempt": len(agent_steps), "check_number": n_checks,
            "timestamp": st.get("finished"), "wall_min": round(sum(float(s.get("wall_s") or 0) for s in agent_steps) / 60, 2),
            "tokens": sum(toks) if toks else None, "stop_reason": "stop" if last.get("stop") else ("time limit" if last.get("timed_out") else None),
            "exit": last.get("exit"), "cost_usd": round(sum(costs), 4) if costs else None}


def _shown(d: Path, apt: str, run_dir: Path | None = None) -> list:
    """The archive placements and candidates the job's reuse and similar runs showed for `apt` (in `run_dir`, the agent's
    folder of the plan: `jobs.plan_run_dir`)."""
    out = []
    work = (run_dir or d / "agent" / "apts" / apt) / "work"
    for f in sorted(work.rglob("*.candidate.json")) if work.is_dir() else []:
        c = Q.load(f) or {}
        if c.get("id") and c["id"] not in out:
            out.append(c["id"])
    for f in sorted((work / "similar").rglob("*.json")) if (work / "similar").is_dir() else []:
        c = Q.load(f)
        for key in ("pl_id", "placement"):
            v = c.get(key) if isinstance(c, dict) else None
            if isinstance(v, str) and v not in out:
                out.append(v)
    return out


def edited_from(p, d: Path, job: dict) -> dict | None:
    """For the architect's edit: the design it started from and that plan's archive drawing hash (`lineage.parent_hash`; None
    when the edit started from one room or the source cannot be hashed)."""
    if job.get("kind") != "edit":
        return None
    e = Q.load(d / "edits.json") or {}
    src = e.get("from")
    out = {"design": src, "hash": None}
    if not src:
        return out
    try:
        jid, apt, _k = J.parse_proposal(src)
        brief = J.plan_brief(p, src)
        plan = Q.load(J.plan_path(p, src))
        if isinstance(brief, dict) and isinstance(plan, dict):
            out["hash"] = studio_api().drawing_hash(brief, plan).get("hash")
    except Exception:   # noqa: BLE001  (the edit is added without its parent's hash)
        pass
    return out


def item(p, design: str, current: bool = False) -> dict:
    """One design to add, in the form of ARCHIVE.md section 5.3 (read from the project; the archive side only reads it).
    `reports.measures` is the job's own record; with `current` (the add itself, on its thread) it holds the values of
    the tools in use now when the job's tools differ (`measures_now`, T018 H106; computed here when the worker has not
    yet), so the archive never takes values the tools have since corrected."""
    from . import approvals as AP
    from . import designs as DS
    from . import measures_now as MN
    p = Path(p).resolve()
    info = AP.design_info(p, design)
    d, apt, k, jid = info["dir"], info["apartment"], info["letter"], info["job"]
    run_dir = J.plan_run_dir(p, design)         # the agent's folder of this plan (apts/<apt>@<k>/ for a walls option)
    job = info["record"]
    run = Q.load(d / "run.json") or {}
    st = Q.read_status(d) or {}
    base = d / "result" / "plans" / apt
    sid = job.get("subdivision")
    acc = ((DS.read_state(p, sid).get("apartments") or {}).get(apt) or {}).get("accepted") if sid else None
    walls = _walls_of(p, design)        # step 3: its outline came from walls an agent proposed (STEP3.md section 4.7)
    if walls and walls.get("subdivision") and not (isinstance(acc, dict) and acc.get("proposal") == design):
        acc = ((DS.read_state(p, walls["subdivision"]).get("apartments") or {}).get(apt) or {}).get("accepted")
    ref = AP.project_ref(p)
    blds = {s["id"]: J._pj().version_of(s) for s in J._pj().load(p).get("subdivisions") or []}
    prompt = {n: (d / "agent" / n).read_bytes().decode("utf-8", errors="replace") for n in ("prompt.md", "MESSAGE.md")
              if (d / "agent" / n).is_file()}
    measures = Q.load(base / f"{k}.measures.json")
    if current:
        from stc.floorplan import designfiles as DF
        measures, _note = MN.measures_now(p, design, DF.load(d / "agent" / "design"), measures, wait=True)
    return {"design": design, "brief": info["brief"], "plan": info["plan"], "files": AP.files_used(d),
            "reports": {"design": Q.load(base / f"{k}.design.json"), "review": Q.load(base / f"{k}.review.json"),
                        "check": Q.load(base / f"{k}.check.json"), "measures": measures},
            "prompt": prompt, "who": _who(d, job, run), "run": _run_facts(p, d, job, run, st, apt, run_dir),
            "job": {"id": jid, "kind": job.get("kind"), "title": job.get("title"), "summary": job.get("summary"), "state": "done"},
            "project": {"id": ref["id"], "name": ref["name"], "path": ref["path"], "path_sha256": ref["path_sha256"]},
            "building": blds.get(sid), "subdivision": sid,
            "apartment": apt, "accepted": isinstance(acc, dict) and acc.get("proposal") == design,
            "approval": AP.in_force(p).get(design),
            "source": info["plan"].get("source") if isinstance(info["plan"].get("source"), dict) else None,
            "existing_shown": _shown(d, apt, run_dir), "stamp": run.get("stamp"), "time": st.get("finished"),
            **({"edited_from": edited_from(p, d, job)} if job.get("kind") == "edit" else {}),
            **({"walls": walls} if walls else {})}


def _walls_of(p, design: str) -> dict | None:
    """A design of a walls option (step 3): `{job, option, from, subdivision}` (`walls_proposals.plan_walls`; the
    subdivision the architect accepted the option into, None while not accepted); None for any other design."""
    fn = J.walls_part("plan_walls")
    try:
        return fn(p, design) if fn else None
    except Exception:   # noqa: BLE001  (added without the walls record)
        return None


def precheck(p, designs: list[str]) -> list[dict]:
    """The archive side's pre-check (read only) of the designs, as rows for a card: {design, apartment, job, letter,
    variant, subdivision, status, why, hash, sym, shape_id, shape_new, near (the best look-alike), approved, source (the
    plan's source as the page shows it, `jobs.source_view`), made ({kind: the job's kind, by: human | agent, agent})}."""
    from . import approvals as AP
    items = [item(p, d) for d in designs]
    res = studio_api().precheck(archive_home(), items) if items else []
    by = {r.get("design"): r for r in res or [] if isinstance(r, dict)}
    forced = AP.in_force(p)
    rows = []
    for it in items:
        r = by.get(it["design"]) or {"status": "refused", "why": "the archive's pre-check gave no answer for this design"}
        status = r.get("status") if r.get("status") in ROW_KINDS else "refused"
        near = None
        if status == "near":
            ns = sorted((x for x in r.get("near") or [] if isinstance(x, dict)), key=lambda x: (-(x.get("agreement") or 0), not x.get("approved")))
            if ns:
                near = {k2: ns[0].get(k2) for k2 in ("hash", "agreement", "apt_type", "approved", "provenance", "layout")}
            else:
                status = "new"
        jid, apt, k = J.parse_proposal(it["design"])
        rows.append({"design": it["design"], "apartment": apt, "job": jid, "letter": k, "variant": f"{jid}-{k}",
                     "subdivision": it["subdivision"], "status": status, "why": r.get("why"), "hash": r.get("hash"), "sym": r.get("sym"),
                     "shape_id": r.get("shape_id"), "shape_new": r.get("shape_new"), "near": near,
                     "approved": AP.short(forced.get(it["design"])), "source": J.source_view(it.get("source")),
                     "made": {"kind": (it.get("job") or {}).get("kind"), "by": (it.get("who") or {}).get("designer_kind"),
                              "agent": (it.get("who") or {}).get("agent") if (it.get("who") or {}).get("designer_kind") == "agent" else None}})
    return rows


def describe(rows: list[dict]) -> str:
    n = {k: sum(1 for r in rows if r["status"] == k) for k in ROW_KINDS}
    return (f"{n['new']} new, {n['exact']} already in the archive (one more use), {n['near']} looking like an existing design, "
            f"{n['refused']} that cannot be added")


# ------------------------------------------------------------------------------------------------- the cards --

def request(p, doc) -> tuple[dict | None, list[str]]:
    """The desk verb `archive-add`: (the card's content: designs and pre-check rows, problems)."""
    designs, probs = resolve_request(p, doc)
    if probs:
        return None, probs
    try:
        rows = precheck(p, designs)
    except Exception as e:   # noqa: BLE001
        return None, [f"the archive's pre-check failed: {e}"]
    return {"designs": designs, "rows": rows, "note": (doc.get("note") or "").strip() or None}, []


def _picture(p, cid: str, row: dict, brief: dict | None) -> None:
    d = cards_dir(p, cid)
    d.mkdir(parents=True, exist_ok=True)
    name = f"{row['job']}-{row['apartment']}-{row['letter']}"
    src = J.job_dir(p, row["job"]) / "result" / "plans" / row["apartment"] / f"{row['letter']}.png"
    row["picture"] = None
    if src.is_file():
        shutil.copyfile(src, d / f"{name}.png")
        row["picture"] = name
    near = row.get("near")
    if near:
        near["picture"] = None
        lay = near.pop("layout", None)
        if isinstance(lay, dict) and isinstance(brief, dict):
            try:
                from stc.floorplan import tools as TL
                TL.picture(brief, lay, d / f"{name}.near.png", title="look-alike in the archive")
                near["picture"] = f"{name}.near"
            except Exception:   # noqa: BLE001  (the card shows the agreement without the picture)
                pass


def add_card(p, doc: dict, turn) -> str:
    """Card R<n> of kind add under turn `turn`, from an `archive-*.json` of the outbox (the pre-check runs again); `turn`
    None for a card the page asked for itself (`ask`)."""
    card, probs = request(p, doc)
    if probs:
        raise ArchiveAddError("; ".join(probs))
    with _LOCK:
        cid = J._pj().next_id(p, "archive_card")
        for r in card["rows"]:
            brief = J.plan_brief(p, r["design"])
            _picture(p, cid, r, brief)
        led = ledger(p)
        led["cards"][cid] = {"turn": turn, "kind": "add", "rows": card["rows"], "state": "open", "confirmed": None, "created": J.now(),
                             "finished": None, "note": card["note"], "request": {k: doc.get(k) for k in ("designs", "apartments", "floors", "subdivision")},
                             "results": [], "problems": []}
        _save(p, led)
    return cid


def ask(p, designs) -> dict:
    """The page's own question (the Options panel, the design sheet): an add card for the named designs with no chat
    turn. Answers the card as the page shows it; nothing reaches the archive before `confirm`. The page shows one
    check at a time, so an earlier question of the page that was neither added nor answered Not now (the page was
    closed on it) is dismissed by the new one; the chat's cards are never touched."""
    if not isinstance(designs, list) or not designs or any(not isinstance(d, str) for d in designs):
        raise ArchiveAddError("designs must be a list of design ids such as J7/F2-03/A")
    with _LOCK:
        cid = add_card(Path(p), {"designs": list(designs)}, None)
        led = ledger(p)
        left = [c for k, c in led["cards"].items() if k != cid and c.get("turn") is None and c.get("kind") == "add" and c.get("state") == "open"]
        for c in left:
            c["state"], c["finished"] = "dismissed", J.now()
        if left:
            _save(p, led)
    return card_view(p, cid, led["cards"][cid])


def added(p) -> dict:
    """The designs this project's ledger records as added to the archive: {design: the latest such addition}."""
    out = {}
    for a in ledger(p)["additions"]:
        if a.get("design") and a.get("status") in ("new", "exact", "near") and not a.get("problems"):
            out[a["design"]] = a
    return out


def status(p, designs) -> list[dict]:
    """Per design what the pre-check says now and whether it is in the archive (read only: no card, no picture, nothing
    written): {design, status: new | exact | near | refused, why, in_archive, added_at, card}. `in_archive` is true for
    an exact row and for a design the project's ledger records as added (`added_at` and `card` then name that
    addition). A design that cannot be read is a refused row with the reason.

    Each design is judged on its own, against the archive alone: the pre-check of several designs at once also compares
    them with each other (the second of two equal drawings is "exact, the same drawing as the first of this card"),
    which would call an interior stored that is not. So the designs are pre-checked together once (fast), a design
    with the drawing of an earlier one takes that one's answer, and a look-alike is asked again alone."""
    from . import approvals as AP
    if not isinstance(designs, list) or any(not isinstance(d, str) for d in designs):
        raise ArchiveAddError("designs must be a list of design ids such as J7/F2-03/A")
    names, bad = [], {}
    for d in designs:
        if d in names or d in bad:
            continue
        try:
            AP.design_info(p, d)
            names.append(d)
        except AP.ApprovalError as e:
            bad[d] = str(e)
    rows = {}
    for i in range(0, len(names), MAX_DESIGNS):
        first: dict = {}                      # drawing hash -> the first design of this batch with it
        for r in precheck(p, names[i:i + MAX_DESIGNS]):
            h = r.get("hash")
            if h and h in first:              # the drawing of an earlier design: that one's answer about the archive
                e = rows[first[h]]
                r = dict(r, status=e["status"], why=e.get("why"))
            elif r["status"] == "near":       # perhaps the look-alike of an earlier design of the batch: asked alone
                r = (precheck(p, [r["design"]]) or [r])[0]
            if h:
                first.setdefault(h, r["design"])
            rows[r["design"]] = r
    led = added(p)
    out = []
    for d in dict.fromkeys(designs):
        if d in bad:
            out.append({"design": d, "status": "refused", "why": bad[d], "in_archive": False, "added_at": None, "card": None})
            continue
        r, a = rows[d], led.get(d)
        out.append({"design": d, "status": r["status"], "why": r.get("why"), "in_archive": r["status"] == "exact" or a is not None,
                    "added_at": a.get("at") if a else None, "card": a.get("card") if a else None})
    return out


def _key(p) -> str:
    return str(Path(p).resolve())


def _running(p) -> bool:
    return any(k[0] == _key(p) and t.is_alive() for k, t in list(_RUNNING.items()))


def confirm(p, card, near=None) -> dict:
    """The architect's Add on card `card`: the near duplicates they ticked (`near`, design ids) are added linked as near
    duplicates, the others left out. Answers at once with state adding; the work runs on a thread. Refused in words in the
    preview of a studio change (EXTEND.md 2.5 step 2, 3.4): nothing there reaches the archive."""
    p = Path(p)
    _refuse_in_preview("Add on an archive card")
    near = list(near or [])
    if not isinstance(card, str) or not CARD_RE.match(card):
        raise ArchiveAddError(f"bad card id {card!r}")
    with _LOCK:
        led = ledger(p)
        c = led["cards"].get(card)
        if c is None:
            raise ArchiveAddError(f"the project has no archive card {card}")
        if c.get("state") != "open":
            raise ArchiveAddError(f"{card} is {c.get('state')}, not open")
        if any(not isinstance(x, str) for x in near):
            raise ArchiveAddError("near must be a list of design ids")
        near_rows = {r["design"] for r in c.get("rows") or [] if r.get("status") == "near"} if c.get("kind") == "add" else set()
        bad = [x for x in near if x not in near_rows]
        if bad:
            raise ArchiveAddError(f"{', '.join(bad)} {'is' if len(bad) == 1 else 'are'} no near duplicate of {card}")
        if _running(p) or any(x.get("state") == "adding" for k, x in led["cards"].items() if k != card):
            raise ArchiveAddError("another addition of this project is running; wait until it has finished")
        c["state"] = "adding"
        c["confirmed"] = {"at": J.now(), "near": sorted(set(near))}
        _save(p, led)
        _start(p, card)
    return {"card": card, "state": "adding"}


def dismiss(p, card) -> dict:
    with _LOCK:
        led = ledger(p)
        c = led["cards"].get(card) if isinstance(card, str) else None
        if c is None:
            raise ArchiveAddError(f"the project has no archive card {card!r}")
        if c.get("state") != "open":
            raise ArchiveAddError(f"{card} is {c.get('state')}, not open")
        c["state"], c["finished"] = "dismissed", J.now()
        _save(p, led)
    return {"card": card, "state": "dismissed"}


def _start(p, card: str) -> None:
    key = (_key(p), card)
    t = threading.Thread(target=_work, args=(Path(p), card), daemon=True, name=f"studio-archive-{card}")
    _RUNNING[key] = t
    t.start()


def wait(p, card: str, timeout: float = 120) -> None:
    """Wait for the thread of card `card` (tests)."""
    t = _RUNNING.get((_key(p), card))
    if t is not None:
        t.join(timeout)


def _work(p: Path, card: str) -> None:
    try:
        c = ledger(p)["cards"][card]
        if c.get("kind") == "fix":
            results, problems = _apply_fixes(p, c)
            additions = []
        else:
            results, additions, problems = _add(p, card, c)
        failed = bool(problems) or any(r.get("status") == "failed" or (r.get("problems") and r.get("status") not in ("refused", "left_out"))
                                       for r in results)
        state = "failed" if failed else "done"
    except Exception as e:   # noqa: BLE001
        results, additions, problems, state = [], [], [f"the addition failed: {e!r}"], "failed"
    facts = facts_after_add(archive_home()) if additions else None
    with _LOCK:
        led = ledger(p)
        c = led["cards"][card]
        if facts is not None:
            c["facts"] = facts
        led["additions"] = [a for a in led["additions"] if a.get("card") != card] + additions
        c.update(state=state, results=results, problems=problems, finished=J.now())
        _save(p, led)
    if additions:
        try:
            after_add(archive_home())
        except Exception:   # noqa: BLE001
            pass


def _add(p: Path, card: str, c: dict) -> tuple[list, list, list]:
    """The append of an add card: the pre-check again (the archive may have grown), then `add_designs` for the new and
    exact rows and the ticked near duplicates; a near duplicate left out is recorded as left_out."""
    at = c["confirmed"]["at"]
    near_ok = set(c["confirmed"].get("near") or [])
    designs = [r["design"] for r in c.get("rows") or [] if r.get("status") in ("new", "exact", "near")]
    now_rows = {r["design"]: r for r in precheck(p, designs)} if designs else {}
    send, results, additions = [], [], []
    for d in designs:
        r = now_rows.get(d) or {}
        st = r.get("status")
        if st == "refused":
            results.append({"design": d, "status": "refused", "problems": [r.get("why") or "refused by the archive's pre-check"]})
        elif st == "near" and d not in near_ok:
            nr = r.get("near") or {}
            results.append({"design": d, "status": "left_out", "near": {"hash": nr.get("hash"), "agreement": nr.get("agreement")}})
            additions.append({"design": d, "card": card, "at": at, "status": "left_out",
                              "near": {"hash": nr.get("hash"), "agreement": nr.get("agreement")}})
        else:
            send.append(item(p, d, current=True))
    if send:
        out = studio_api().add_designs(archive_home(), send, sorted(near_ok & {it["design"] for it in send}), at) or []
        for r in out:
            r = dict(r) if isinstance(r, dict) else {"status": "failed", "problems": [f"unexpected answer {r!r}"]}
            results.append(r)
            additions.append({"design": r.get("design"), "card": card, "at": at,
                              **{k: r.get(k) for k in ("hash", "occ_id", "shape_id", "shape_new", "pl_id", "status", "verdict_id",
                                                       "lineage", "measured", "problems")}})
    return results, additions, []


def resume(p) -> list[str]:
    """Cards left `adding` (a server restart) run again, once per project and server; nothing is doubled. Not in the
    preview of a studio change: a card left `adding` in the architect's project stays so in the preview's copy."""
    p = Path(p)
    key = _key(p)
    if key in _RESUMED or _preview():
        return []
    _RESUMED.add(key)
    started = []
    with _LOCK:
        for cid, c in ledger(p)["cards"].items():
            if c.get("state") == "adding" and not (_RUNNING.get((key, cid)) and _RUNNING[(key, cid)].is_alive()):
                _start(p, cid)
                started.append(cid)
    return started


# ------------------------------------------------------------------------------------------- fixes (section 4) --

def health_findings(p, jid: str) -> tuple[list[dict], dict]:
    job = J.load_job(p, jid)
    if job.get("kind") != "archive_check":
        raise ArchiveAddError(f"{jid} is a {job.get('kind')} job, not an archive check")
    if J.job_state(p, jid, job) != "done":
        raise ArchiveAddError(f"{jid} has not ended done")
    doc = Q.load(J.job_dir(p, jid) / "result" / "health.json")
    if not isinstance(doc, dict):
        raise ArchiveAddError(f"{jid} has no health report")
    return [f for f in doc.get("findings") or [] if isinstance(f, dict)], doc


def fix_request(p, doc) -> tuple[dict | None, list[str]]:
    """The desk verb `archive-fix <job> <fix ids>`: only fixes the server can apply (`fix.by: server`, all append only)."""
    if not isinstance(doc, dict):
        return None, ["the request must be {job, fixes: [ids]}"]
    jid, ids = doc.get("job"), doc.get("fixes")
    if not isinstance(ids, list) or not ids:
        return None, ["name the fixes by their ids"]
    try:
        findings, _ = health_findings(p, jid)
    except (ArchiveAddError, J.JobError) as e:
        return None, [str(e)]
    by = {f.get("id"): f for f in findings}
    rows, probs = [], []
    for i in ids:
        f = by.get(i)
        if f is None:
            probs.append(f"{jid} reported no finding {i!r}")
        elif not isinstance(f.get("fix"), dict):
            probs.append(f"{i}: the check offers no fix for it")
        elif f["fix"].get("by") != "server":
            probs.append(f"{i}: this fix is the development agent's ({f['fix'].get('by')}), not the studio's; it is listed in view/archive.md")
        elif f.get("severity") == "stop":
            probs.append(f"{i}: a stop goes to the architect and the development agent, the studio does not fix it")
        elif i not in [r["id"] for r in rows]:
            rows.append({"id": i, "check": f.get("check"), "what": f.get("what"), "where": f.get("where"), "fix": f.get("fix"),
                         "status": "fix"})
    return ({"job": jid, "rows": rows} if not probs else None), probs


def add_fix_card(p, doc: dict, turn) -> str:
    card, probs = fix_request(p, doc)
    if probs:
        raise ArchiveAddError("; ".join(probs))
    with _LOCK:
        cid = J._pj().next_id(p, "archive_card")
        led = ledger(p)
        led["cards"][cid] = {"turn": turn, "kind": "fix", "job": card["job"], "rows": card["rows"], "state": "open", "confirmed": None,
                             "created": J.now(), "finished": None, "request": doc, "results": [], "problems": []}
        _save(p, led)
    return cid


def _designs_of(where) -> list[str]:
    if isinstance(where, dict):
        ds = where.get("designs") if isinstance(where.get("designs"), list) else ([where["design"]] if where.get("design") else [])
        return [d for d in ds if isinstance(d, str)]
    return []


def _replay(p: Path, api, home, led: dict, adds: list[dict]) -> list:
    """Additions of the ledger written again (`add_designs` with the ledger's times; every step is keyed, so only what is
    missing is written: the occurrence, the measured placement, the shape measures, a link the architect ticked)."""
    done = []
    for a in adds:
        near_ok = [a["design"]] if a.get("lineage") else []
        done += api.add_designs(home, [item(p, a["design"], current=True)], near_ok, a["at"]) or []
    return [{"design": x.get("design"), "status": x.get("status"), "problems": x.get("problems")} for x in done if isinstance(x, dict)]


def _apply_one(p: Path, api, home, led: dict, r: dict) -> dict:
    from . import approvals as AP
    fix = r.get("fix") or {}
    kind = fix.get("kind")
    where = r.get("where") if isinstance(r.get("where"), dict) else {}
    adds = [a for a in led["additions"] if a.get("occ_id") and a.get("status") not in ("left_out", "refused")]
    if kind == "similar_index":
        after_add(home)
        return {"id": r["id"], "status": "done", "what": ["the similarity index is being built"]}
    if kind == "withdraw_verdict":
        at = J.now()
        vids = [api.withdraw(home, v, at, "the architect") for v in fix.get("verdicts") or where.get("verdicts") or []]
        return {"id": r["id"], "status": "done", "what": vids}
    if kind == "approval_verdict" or (kind is None and "approv" in f"{r.get('check')} {fix.get('what')}".lower()):
        out = []
        for d in _designs_of(where) or ([fix["design"]] if fix.get("design") else []):
            e = AP.in_force(p).get(d)
            if not e:
                out.append(f"{d} is not approved in the project")
                continue
            h = fix.get("hash") or where.get("hash") or AP.drawing_of(AP.design_info(p, d))[0]
            out.append(api.approve(home, h, {"by": e.get("by") or "the architect", "at": e.get("at"), "note": e.get("note"), "occ_id": None},
                                   AP.verdict_sources(p, d, e.get("via") or "button", e.get("context") or {})))
        return {"id": r["id"], "status": "done", "what": out}
    if kind == "link_near":
        child, parent = fix.get("child") or where.get("hash"), fix.get("parent") or where.get("other")
        got = api.link_near(home, child, parent, J.now(), "the architect")
        return {"id": r["id"], "status": "done", "what": [f"{child[:12]} linked as a near duplicate of {parent[:12]}"
                                                          if got.get("appended") else "the pair was linked already"]}
    if kind == "measure_placement":
        mine = [a for a in adds if a.get("occ_id") == (fix.get("occ_id") or where.get("occ_id"))]
    elif kind == "shape_measures":
        mine = [a for a in adds if a.get("shape_id") and a.get("shape_id") == (fix.get("shape_id") or where.get("shape_id"))]
    else:                                     # replay_addition, or a finding that names designs of this project
        ds = set(_designs_of(where)) | ({fix["design"]} if fix.get("design") else set())
        mine = [a for a in led["additions"] if a.get("design") in ds and a.get("status") not in ("left_out", "refused")]
    if not mine:
        return {"id": r["id"], "status": "failed", "problems": ["the finding concerns no addition of this project's ledger"]}
    return {"id": r["id"], "status": "done", "what": _replay(p, api, home, led, mine)}


def _apply_fixes(p: Path, c: dict) -> tuple[list, list]:
    """Apply the server's fixes of a fix card (ARCHIVE.md section 4; all append only), by the fix's `kind`: an addition
    written again from the ledger (`replay_addition`, `measure_placement`, `shape_measures`: the archive side writes
    only the missing step), an approval verdict (`approval_verdict`) or its withdrawal (`withdraw_verdict`), two
    drawings linked as near duplicates (`link_near`), the similarity index built (`similar_index`)."""
    results = []
    api, home = studio_api(), archive_home()
    led = ledger(p)
    for r in c.get("rows") or []:
        try:
            results.append(_apply_one(p, api, home, led, r))
        except Exception as e:   # noqa: BLE001
            results.append({"id": r["id"], "status": "failed", "problems": [repr(e)]})
    return results, []


# ----------------------------------------------------------------------------------------- the page and the view --

def _url(p, cid: str, key: str) -> str:
    from urllib.parse import quote
    return f"{PREFIX}card_picture?folder={quote(str(p))}&card={quote(cid)}&key={quote(key)}"


def card_view(p, cid: str, c: dict) -> dict:
    rows = []
    for r in c.get("rows") or []:
        r = json.loads(json.dumps(r))
        if r.get("picture"):
            r["picture_url"] = _url(p, cid, r["picture"])
        if isinstance(r.get("near"), dict) and r["near"].get("picture"):
            r["near"]["picture_url"] = _url(p, cid, r["near"]["picture"])
        rows.append(r)
    return {"id": cid, "type": "archive", "kind": c.get("kind"), "turn": c.get("turn"), "state": c.get("state"), "note": c.get("note"),
            "job": c.get("job"), "rows": rows, "confirmed": c.get("confirmed"), "results": c.get("results") or [],
            "problems": c.get("problems") or [], "created": c.get("created"), "finished": c.get("finished")}


def cards(p) -> dict:
    return {cid: card_view(p, cid, c) for cid, c in ledger(p)["cards"].items()}


def picture(p, cid: str, key: str) -> bytes:
    if not isinstance(cid, str) or not CARD_RE.match(cid):
        raise ArchiveAddError(f"bad card id {cid!r}")
    c = ledger(p)["cards"].get(cid)
    names = set()
    for r in (c or {}).get("rows") or []:
        names.add(r.get("picture"))
        names.add((r.get("near") or {}).get("picture"))
    if not isinstance(key, str) or key not in names - {None}:
        raise ArchiveAddError(f"{cid} has no picture {key!r}")
    f = cards_dir(p, cid) / f"{key}.png"
    if not f.is_file():
        raise ArchiveAddError(f"the picture {key} of {cid} is missing")
    return f.read_bytes()


def view_text(p) -> str:
    """`view/archive.md` for the orchestrator: the project's additions to the archive, the open cards, and what the
    archive checks left to the repository's orchestrator (fixes by orchestrator, stops)."""
    led = ledger(p)
    L = ["# The archive and this project", "",
         "Additions of this project's designs to the archive (each confirmed by the architect on a card), the cards, and what the "
         "archive checks found that the studio does not fix. Committing `archive/` is the development agent's step "
         "(`stc archive commit`), never yours.", ""]
    L.append("## Cards")
    L.append("")
    for cid, c in led["cards"].items():
        n = len(c.get("rows") or [])
        where = f"turn {c.get('turn')}" if c.get("turn") is not None else "asked on the page, no turn"
        L.append(f"- {cid} ({c.get('kind')}, {c.get('state')}, {where}): {n} row(s)"
                 + (f"; " + describe(c["rows"]) if c.get("kind") == "add" and c.get("rows") else ""))
    if not led["cards"]:
        L.append("None yet.")
    L += ["", "## Additions", ""]
    for a in led["additions"]:
        if a.get("status") == "left_out":
            L.append(f"- {a.get('design')} left out (looks {round(100 * float((a.get('near') or {}).get('agreement') or 0))} % like {(a.get('near') or {}).get('hash')}), card {a.get('card')}")
        else:
            L.append(f"- {a.get('design')}: {a.get('status')}, drawing {a.get('hash')}, occurrence {a.get('occ_id')}, card {a.get('card')}, {a.get('at')}"
                     + (f"; problems: {'; '.join(map(str, a['problems']))}" if a.get("problems") else ""))
    if not led["additions"]:
        L.append("None yet.")
    L += ["", "## Left to the development agent", ""]
    left = 0
    for jid in J.job_ids(p):
        job = Q.load(J.job_dir(p, jid) / "job.json") or {}
        if job.get("kind") != "archive_check" or J.job_state(p, jid, job) != "done":
            continue
        doc = Q.load(J.job_dir(p, jid) / "result" / "health.json") or {}
        for f in doc.get("findings") or []:
            if isinstance(f, dict) and (f.get("severity") == "stop" or (f.get("fix") or {}).get("by") == "orchestrator"):
                L.append(f"- {jid} {f.get('id')} ({f.get('severity')}, {f.get('check')}): {f.get('what')}"
                         + (f"; fix: {(f.get('fix') or {}).get('what')}" if f.get("fix") else ""))
                left += 1
    if not left:
        L.append("Nothing.")
    return "\n".join(L) + "\n"


# ------------------------------------------------------------------------------------------------------ routes --

def _archive_confirm(query, body):
    body = body or {}
    return 200, confirm(J._project(body), body.get("card"), body.get("near"))


def _archive_dismiss(query, body):
    body = body or {}
    return 200, dismiss(J._project(body), body.get("card"))


def _archive_ask(query, body):
    body = body or {}
    return 200, {"card": ask(J._project(body), body.get("designs"))}


def _archive_status(query, body):
    body = body or {}
    return 200, {"designs": status(J._project(body), body.get("designs"))}


def _archive_card(query, body):
    p = J._project(query)
    cid = query.get("card")
    c = ledger(p)["cards"].get(cid) if isinstance(cid, str) and CARD_RE.match(cid) else None
    if c is None:
        raise ArchiveAddError(f"the project has no archive card {cid!r}")
    return 200, {"card": card_view(p, cid, c)}


ROUTES = {("POST", PREFIX + "archive_confirm"): _archive_confirm,
          ("POST", PREFIX + "archive_dismiss"): _archive_dismiss,
          ("POST", PREFIX + "archive_ask"): _archive_ask,
          ("POST", PREFIX + "archive_status"): _archive_status,
          ("GET", PREFIX + "archive_card"): _archive_card}
