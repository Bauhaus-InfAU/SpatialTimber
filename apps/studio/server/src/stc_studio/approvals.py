"""Approval of designs in the studio (decision AR35; ARCHIVE.md section 2).

A design (a plan of a done design or archive job, `J7/F2-03/A`) can carry "approved by a designer". Only the architect sets
it, with a click: the Approve button on a plan of the sheet or on a row of an apartment's designs list, or the Approve
button of an approval card `V<n>` that the orchestrator posts when they say "approve this" in the chat (desk verb
`approve-ask`; the desk verb only posts the card). No agent can set it: no agent can send a POST to the server, the file
lies outside every agent's folder, the desk tool has no verb that writes an approval, and the runner takes a proposal's
`source.approved` from the approvals frozen at confirm, never from an agent's file.

    <project>/approvals.json   this module only, append only:
        {format: stc-studio-approvals@1,
         cards: {V1: {turn, designs, note, state: open | done | dismissed, created, closed}},
         entries: [{design, drawing, approved, by: "the architect", at, via: "button" | "card V<n>", turn, note,
                    context: {outline_key, files_sha256, rule_set}, verdict, archive}]}

The latest entry per design is in force; a withdrawal is an entry with `approved: false` (entries, never overwrites).
Any design with measures can be approved, also one that no longer fits its apartment (the approval is of the design).
When the design's drawing is in the archive (added from this project, or an unchanged archive candidate with the same
drawing hash), the approval reaches the archive at once as a verdict (`stc.archive.studio.approve`, a withdrawal
`withdraw`); else it stays in the project until the design is added (`archive_add`).

Routes: `design_approve {folder, design, approved, note?, card?}` -> `{design, approval}` (400 for an unknown design, a
design without measures, or a card that is not an open approval card naming the design); `approval_dismiss {folder,
card}` (the architect's "Not now" on an approval card). There is no GET route of either name.

Preview mode (EXTEND.md 2.5 step 2 and 3.4, E0): in the preview of a studio change (`STC_STUDIO_PREVIEW`)
`design_approve` is refused in words, so no archive verdict is written there; approval cards are posted as usual.
"""
from __future__ import annotations

import hashlib
import json
import threading
from pathlib import Path

from . import jobs as J
from . import queue as Q

PREFIX = J.PREFIX
FILE = "approvals.json"
FORMAT = "stc-studio-approvals@1"
RULE_SET = "base-2026-10-13"
MAX_CARD = 12
_LOCK = threading.RLock()


class ApprovalError(ValueError):
    pass


# --------------------------------------------------------------------------------------------------- the file --

def path(p) -> Path:
    return Path(p) / FILE


def load(p) -> dict:
    doc = Q.load(path(p))
    if not isinstance(doc, dict):
        doc = {}
    doc.setdefault("format", FORMAT)
    doc["cards"] = doc.get("cards") if isinstance(doc.get("cards"), dict) else {}
    doc["entries"] = doc.get("entries") if isinstance(doc.get("entries"), list) else []
    return doc


def _save(p, doc: dict) -> None:
    Q.dump(path(p), dict(doc, format=FORMAT))


def latest(p, doc: dict | None = None) -> dict:
    """{design: its latest entry} (approved or withdrawn)."""
    doc = doc or load(p)
    out: dict = {}
    for e in doc["entries"]:
        if isinstance(e, dict) and isinstance(e.get("design"), str):
            out[e["design"]] = e
    return out


def in_force(p, doc: dict | None = None) -> dict:
    """{design: entry} of the designs whose latest entry approves them."""
    return {d: e for d, e in latest(p, doc).items() if e.get("approved") is True}


def short(e: dict | None) -> dict | None:
    """What the page, the designs list and project_designs.json show of an approval: {by, at, via} or None."""
    if not isinstance(e, dict) or e.get("approved") is not True:
        return None
    return {"by": e.get("by"), "at": e.get("at"), "via": e.get("via")}


def approval_of(p, design: str, doc: dict | None = None) -> dict | None:
    return short(latest(p, doc).get(design))


# ------------------------------------------------------------------------------------------------- the design --

def project_ref(p) -> dict:
    """The project as the archive records it: {id, name, path, path_sha256} (the path's sha256, not the path itself)."""
    from stc.archive.provenance import path_sha256
    p = Path(p).resolve()
    doc = J._pj().load(p)
    return {"id": doc.get("id"), "name": doc.get("name"), "path": str(p), "path_sha256": path_sha256(p)}


def design_info(p, design) -> dict:
    """The design `J7/F2-03/A` checked: a plan of a design or archive job that ended done, with its measures. Raises
    ApprovalError with the reason. {design, job, apartment, letter, kind, subdivision, brief, plan, dir}."""
    try:
        jid, apt, k = J.parse_proposal(design)
        job = J.load_job(p, jid)
    except J.JobError as e:
        raise ApprovalError(str(e))
    from . import designs as DS
    if job.get("kind") not in DS.PLAN_KINDS:      # the architect's edits are designs too (STEP2.md section 2, WP3)
        raise ApprovalError(f"{jid} is a {job.get('kind')} job; only plans of design, archive and edit jobs are designs")
    if J.job_state(p, jid, job) != "done":
        raise ApprovalError(f"{design}: {jid} has not ended done")
    if not J.plan_path(p, design).is_file():
        raise ApprovalError(f"{design} does not exist")
    if not J.plan_path(p, design, "measures").is_file():
        raise ApprovalError(f"{design} has no measures")
    brief = J.plan_brief(p, design)       # the brief the plan was measured on (a walls option's own, else the job's)
    if not isinstance(brief, dict):
        raise ApprovalError(f"{design}: the brief its job used is missing")
    return {"design": design, "job": jid, "apartment": apt, "letter": k, "kind": job.get("kind"), "subdivision": job.get("subdivision"),
            "brief": brief, "plan": Q.load(J.plan_path(p, design)) or {}, "dir": J.job_dir(p, jid), "record": job}


def files_used(job_dir) -> dict:
    """{name: text} of the four files and the zone list as the job used them (agent/design/*.md, agent/zones.md)."""
    d = Path(job_dir) / "agent"
    out = {}
    for f in sorted((d / "design").glob("*.md")) if (d / "design").is_dir() else []:
        out[f.name] = f.read_bytes().decode("utf-8", errors="replace")
    if (d / "zones.md").is_file():
        out["zones.md"] = (d / "zones.md").read_bytes().decode("utf-8", errors="replace")
    return out


def files_sha256(job_dir) -> str:
    s = json.dumps(files_used(job_dir), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def archive_key(brief: dict) -> str | None:
    from . import reuse as RU
    return RU.archive_key(brief)


def context_of(info: dict) -> dict:
    return {"outline_key": archive_key(info["brief"]), "files_sha256": files_sha256(info["dir"]), "rule_set": RULE_SET}


def drawing_of(info: dict) -> tuple[str | None, list[str]]:
    """(the drawing hash of the design's plan, problems), through the archive side (`studio.drawing_hash`)."""
    from . import archive_add as AA
    try:
        r = AA.studio_api().drawing_hash(info["brief"], info["plan"])
    except Exception as e:   # noqa: BLE001  (the approval stays in the project; the archive is reached later)
        return None, [f"the drawing hash could not be computed: {e}"]
    r = r if isinstance(r, dict) else {}
    return r.get("hash"), list(r.get("problems") or [])


def in_archive(p, info: dict, drawing: str | None) -> dict | None:
    """{hash, occ_id} when the design's drawing is in the archive: added from this project (the ledger), or an unchanged
    archive candidate with the same drawing hash (its source block); else None."""
    from . import archive_add as AA
    if not drawing:
        return None
    for a in reversed(AA.ledger(p)["additions"]):
        if a.get("design") == info["design"] and a.get("hash") and a.get("occ_id") and a.get("status") not in ("left_out", "refused"):
            return {"hash": a["hash"], "occ_id": a.get("occ_id")}
    src = info["plan"].get("source") if isinstance(info["plan"].get("source"), dict) else {}
    if src.get("kind") == "archive" and src.get("changed") is False and src.get("drawing") == drawing:
        return {"hash": drawing, "occ_id": None}
    return None


def verdict_sources(p, design: str, via: str, context: dict) -> list[dict]:
    ref = project_ref(p)
    return [{"root": "studio-next", "project": {"name": ref["name"], "path_sha256": ref["path_sha256"]}, "design": design,
             "via": via, "context": context}]


def verdict_of(p, design: str, doc: dict | None = None) -> str | None:
    """The archive verdict id of the design's approval in force: from its entry, else from the ledger's addition."""
    from . import archive_add as AA
    e = in_force(p, doc).get(design)
    if e is None:
        return None
    if e.get("verdict"):
        return e["verdict"]
    for a in reversed(AA.ledger(p)["additions"]):
        if a.get("design") == design and a.get("verdict_id"):
            return a["verdict_id"]
    return None


# ------------------------------------------------------------------------------------------------ the approval --

def _card_problem(doc: dict, card, design: str) -> str | None:
    c = doc["cards"].get(card) if isinstance(card, str) else None
    if c is None:
        return f"{card!r} is no approval card of this project"
    if c.get("state") != "open":
        return f"{card} is {c.get('state')}, not open"
    if design not in (c.get("designs") or []):
        return f"{card} does not name {design}"
    return None


def set_approval(p, design, approved=True, note=None, card=None, turn=None) -> dict:
    """The architect approves (or withdraws the approval of) design `design`, by a button or on approval card `card`. Appends
    an entry; when the drawing is in the archive, writes the archive verdict (or its withdrawal) at once. Refused in words
    in the preview of a studio change (EXTEND.md 2.5 step 2, 3.4): an approval there would be an archive verdict."""
    p = Path(p)
    from . import seams as SM
    if SM.preview():
        raise ApprovalError(SM.preview_refusal("approving a design (and taking an approval back)"))
    if not isinstance(approved, bool):
        raise ApprovalError("approved must be true or false")
    if note is not None and not isinstance(note, str):
        raise ApprovalError("note must be text")
    info = design_info(p, design)
    with _LOCK:
        doc = load(p)
        if card is not None:
            why = _card_problem(doc, card, design)
            if why:
                raise ApprovalError(why)
            if not approved:
                raise ApprovalError("an approval card only approves; take an approval back with the button")
            turn = doc["cards"][card].get("turn") if turn is None else turn
        prev = latest(p, doc).get(design)
        was = bool(prev and prev.get("approved") is True)
        if approved == was:
            if card is not None:
                _close_card_if_done(p, doc, card)
                _save(p, doc)
            return {"design": design, "approval": short(prev), "entry": prev, "changed": False}
        if not approved and not was:
            raise ApprovalError(f"{design} is not approved")
        at = J.now()
        via = f"card {card}" if card else "button"
        drawing, probs = drawing_of(info)
        ctx = context_of(info)
        entry = {"design": design, "drawing": drawing, "approved": approved, "by": "the architect", "at": at, "via": via,
                 "turn": turn, "note": (note or "").strip() or None, "context": ctx, "verdict": None, "archive": None,
                 "problems": probs}
        where = in_archive(p, info, drawing)
        if where:
            from . import archive_add as AA
            try:
                api, home = AA.studio_api(), AA.archive_home()
                if approved:
                    approval = {"by": "the architect", "at": at, "note": entry["note"], "design": design, "via": via, "occ_id": where.get("occ_id"),
                                "context": ctx}
                    entry["verdict"] = api.approve(home, where["hash"], approval, verdict_sources(p, design, via, ctx))
                else:
                    old = verdict_of(p, design, doc)
                    if old:
                        entry["verdict"] = api.withdraw(home, old, at, "the architect")
                entry["archive"] = where
            except Exception as e:   # noqa: BLE001  (the project's entry stands; the health check offers the verdict)
                entry["problems"].append(f"the archive verdict could not be written: {e}")
        doc["entries"].append(entry)
        if card is not None:
            _close_card_if_done(p, doc, card)
        _save(p, doc)
    return {"design": design, "approval": short(entry), "entry": entry, "changed": True}


def _close_card_if_done(p, doc: dict, card: str) -> None:
    c = doc["cards"].get(card)
    if c and c.get("state") == "open" and all(d in in_force(p, doc) for d in c.get("designs") or []):
        c["state"], c["closed"] = "done", J.now()


# ---------------------------------------------------------------------------------------- approval cards (V<n>) --

def validate_ask(p, doc) -> tuple[list[str], list[str]]:
    """The request of the desk verb `approve-ask`: {designs: [ids], note}. (designs, problems)."""
    if not isinstance(doc, dict):
        return [], ["the request must be a JSON object {designs: [ids], note}"]
    ds = doc.get("designs")
    if not isinstance(ds, list) or not ds:
        return [], ["designs must be a list of design ids such as J7/F2-03/A"]
    out, probs = [], []
    forced = in_force(p)
    for d in ds:
        if d in out:
            continue
        try:
            design_info(p, d)
        except ApprovalError as e:
            probs.append(str(e))
            continue
        if d in forced:
            probs.append(f"{d} is approved already")
            continue
        out.append(d)
    if len(out) > MAX_CARD:
        probs.append(f"one card asks for at most {MAX_CARD} designs, this one for {len(out)}: split it")
    if doc.get("note") is not None and not isinstance(doc.get("note"), str):
        probs.append("note must be text")
    return out, probs


def add_card(p, doc: dict, turn) -> str:
    """An approval card V<n> under turn `turn` (ingested from the orchestrator's outbox): the designs with their pictures,
    Approve per design and Not now. Recorded under `cards` in approvals.json."""
    designs, probs = validate_ask(p, doc)
    if probs:
        raise ApprovalError("; ".join(probs))
    with _LOCK:
        cid = J._pj().next_id(p, "approval_card")
        d = load(p)
        d["cards"][cid] = {"turn": turn, "designs": designs, "note": (doc.get("note") or "").strip() or None, "state": "open",
                           "created": J.now(), "closed": None}
        _save(p, d)
    return cid


def dismiss_card(p, card) -> dict:
    with _LOCK:
        doc = load(p)
        c = doc["cards"].get(card) if isinstance(card, str) else None
        if c is None:
            raise ApprovalError(f"{card!r} is no approval card of this project")
        if c.get("state") != "open":
            raise ApprovalError(f"{card} is {c.get('state')}, not open")
        c["state"], c["closed"] = "dismissed", J.now()
        _save(p, doc)
    return card_view(p, card, c)


def card_view(p, cid: str, c: dict | None = None) -> dict:
    """The card for the chat: per design its picture (a job_picture URL), apartment, job, variant and approval."""
    doc = load(p)
    c = c or doc["cards"].get(cid) or {}
    forced = in_force(p, doc)
    rows = []
    for d in c.get("designs") or []:
        try:
            jid, apt, k = J.parse_proposal(d)
            s = J.plan_summary(p, d)
        except (J.JobError, OSError):
            continue
        rows.append({"design": d, "apartment": apt, "job": jid, "letter": k, "variant": f"{jid}-{k}",
                     "picture_url": J.picture_url(p, jid, s["picture"]) if s.get("picture") else None,
                     "approved": short(forced.get(d))})
    return {"id": cid, "type": "approval", "turn": c.get("turn"), "note": c.get("note"), "state": c.get("state"),
            "created": c.get("created"), "rows": rows}


def cards(p) -> dict:
    return {cid: card_view(p, cid, c) for cid, c in load(p)["cards"].items()}


# ------------------------------------------------------------------------------------------------------- routes --

def _design_approve(query, body):
    body = body or {}
    p = J._project(body)
    r = set_approval(p, body.get("design"), body.get("approved", True), note=body.get("note"), card=body.get("card"))
    return 200, {"design": r["design"], "approval": r["approval"], "changed": r["changed"],
                 "verdict": (r.get("entry") or {}).get("verdict"), "problems": (r.get("entry") or {}).get("problems") or []}


def _approval_dismiss(query, body):
    body = body or {}
    return 200, dismiss_card(J._project(body), body.get("card"))


ROUTES = {("POST", PREFIX + "design_approve"): _design_approve,
          ("POST", PREFIX + "approval_dismiss"): _approval_dismiss}
