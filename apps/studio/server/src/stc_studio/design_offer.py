"""The archive first (the architect's review R9, handover H270): before a design agent starts, the studio asks the archive.

When the studio agent proposes a design job (`chat._ingest`), `start` looks for each apartment of it, as the fill does
and without a model (`fill.collect`: the stored interiors of the archive and of the project placed on the apartment and
judged under the project's files; the shape tier, the outline tier when fewer than three comply), and puts the answer
under the proposal in the chat as an option card (`cards`, id `<job>-offer`) with two answers:

- `use` ("Use these"): the first complying interior of each apartment that has one (the search's order, as the fill
  lists them) is placed and put in use as the fill places (`fill.place`, one `archive` job of the placer, no agent);
  the apartments without one stay in the design job, which is then confirmed for them (the design agent starts);
- `design` ("Design new ones"): the job is confirmed for all its apartments; an apartment with stored interiors gets
  the ones shown as designs to differ from (`differ_from` in the job record; the fast design step passes them on as
  existing designs, DESIGNER_SETUP section 7 point 6).

Nothing is designed before the architect answered, except: no apartment has a fitting interior (the card is not shown; the job
card says so and its Confirm starts the design), or their message already asked for a new design in words (`SKIP_RE`:
"design a new one", "do not use the archive", ...): the look is skipped and the job card says why.

The five-hour usage meter (`usage`): the newest Claude Code stream of this project (the studio agent's turns, the
jobs' agents) read as the archive batch reads it (`recording.claude_meters`); above `WARN_PCT` the offer says
"the shared usage is at N %".

    jobs/J<n>/offer.json             this module: {format, job, state (asking, offered, none, skipped, answered,
                                     failed), at, words, seconds, usage {pct, at, log} | null, apartments [{apartment,
                                     fitting, complying, shown [{id, fit, source, layout, picture}]}], picture,
                                     answer {key, at, placed_job, placed, designed} | null, error}
    jobs/J<n>/result/offer/<apt>/<k>.layout.json   the interiors shown, placed on the apartment (k = 1, 2, 3)
    jobs/J<n>/result/offer/offer.png               the first interior of each apartment side by side (the card's picture)
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from pathlib import Path

from . import jobs as J
from . import queue as Q

FORMAT = "stc-studio-design-offer@1"
OFFER = "offer.json"
SHOW = 3                    # interiors shown per apartment (and given as designs to differ from)
PICTURES = 4                # apartments drawn on the card's picture at most
WARN_PCT = 60.0             # the usage meter is named in the offer above this
WINDOW_S = 5 * 3600         # a reading older than the five-hour window says nothing
SWITCH = "STC_STUDIO_ARCHIVE_FIRST"    # "0": no look (the tests of the chat, which use fake projects); default on
SKIP_RE = re.compile(r"\b(design(ed)?\s+(a\s+|some\s+|two\s+|three\s+)?(brand\s+)?new(\s+ones?|\s+designs?|\s+interiors?|\s+plans?|\s+layouts?)?"
                     r"|new\s+(designs?|interiors?|layouts?|plans?)\s+(only|please)"
                     r"|(do\s*not|don'?t|never|no\s+need\s+to)\s+(use|take|look\s+(in|at|into))\s+the\s+archive"
                     r"|without\s+the\s+archive|not\s+from\s+the\s+archive|skip\s+the\s+archive|no\s+archive)\b", re.I)
_LOCK = threading.RLock()
_THREADS: dict = {}


def card_id(jid: str) -> str:
    return f"{jid}-offer"


def path(p, jid: str) -> Path:
    return J.job_dir(p, jid) / OFFER


def load(p, jid: str) -> dict | None:
    doc = Q.load(path(p, jid))
    return doc if isinstance(doc, dict) else None


def _save(p, jid: str, doc: dict) -> dict:
    with _LOCK:
        Q.dump(path(p, jid), dict(doc, format=FORMAT, job=jid))
    return doc


def wanted(job: dict) -> bool:
    """A design proposal the archive can answer: kind design, apartments, no moving of walls (a walls job designs the
    apartments of new walls, which no stored interior was drawn for), and at least one apartment that is designed anew
    (`start` new or differ). A job that only adapts designs (`start` accepted, or a proposal's id: "add a loggia",
    "align this wall") keeps what stands, so a stored interior is no answer to it: no offer."""
    apts = job.get("apartments") or []
    if job.get("kind") != "design" or not apts or job.get("walls") is True:
        return False
    return any((a.get("start") or "new") in ("new", "differ") for a in apts if isinstance(a, dict))


def skip_words(text) -> str | None:
    """The words of the architect's message that ask for a new design (`SKIP_RE`), or None."""
    m = SKIP_RE.search(text or "") if isinstance(text, str) else None
    return m.group(0).strip() if m else None


# ------------------------------------------------------------------------------------------------- the meter --

def usage(p, now: float | None = None) -> dict | None:
    """The account's five-hour usage as the newest Claude Code stream of this project reports it (the studio agent's
    turns, the jobs' agents and fast design runs): {pct, at, log}, or None when no stream of the last five hours has a
    reading. The meter belongs to the account: every session on it draws from the same budget."""
    from stc.floorplan import recording as RC
    p = Path(p)
    now = time.time() if now is None else now
    logs = list((p / "chat" / "logs").glob("turn-*.log"))
    jd = p / J.JOBS
    if jd.is_dir():
        logs += list(jd.glob("J*/logs/agent*.log")) + list(jd.glob("J*/fast/*/*/logs/designer.log"))
    logs = sorted((f for f in logs if f.is_file()), key=lambda f: f.stat().st_mtime, reverse=True)
    for f in logs[:12]:
        mt = f.stat().st_mtime
        if now - mt > WINDOW_S:
            break
        try:
            m = RC.claude_meters(f)
        except Exception:   # noqa: BLE001  (an unreadable log says nothing)
            continue
        if m.get("five_hour_last_pct") is not None:
            return {"pct": m["five_hour_last_pct"], "at": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(mt)),
                    "log": str(f.relative_to(p)).replace("\\", "/"), "rejected": bool(m.get("rejected"))}
    return None


def usage_words(u: dict | None) -> str | None:
    if not u or u.get("pct") is None or float(u["pct"]) <= WARN_PCT:
        return None
    return f"The shared usage is at {float(u['pct']):g} % of its five-hour limit."


# ------------------------------------------------------------------------------------------------ the look --

def start(p, jid: str, words=None, *, wait: bool = False) -> dict | None:
    """The look into the archive for design proposal `jid` (the module's docstring); `words`: the architect's message of the
    turn that proposed it (None for an automatic turn). Answers at once (`asking`); the look runs on a thread (`wait`:
    in this call, for the tests). None when the job is no design proposal the archive can answer."""
    p = Path(p)
    if os.environ.get(SWITCH, "1").strip() == "0":
        return None
    job = J.load_job(p, jid)
    if not wanted(job) or J.job_state(p, jid, job) != "proposed":
        return None
    said = skip_words(words)
    if said:
        return _save(p, jid, {"state": "skipped", "at": Q.now(), "said": said, "apartments": [], "answer": None,
                              "words": f"Your words ask for a new design (\"{said}\"), so the archive was not asked first.",
                              "usage": usage(p)})
    doc = _save(p, jid, {"state": "asking", "at": Q.now(), "words": "Looking in the archive first.", "apartments": [],
                         "answer": None})
    if wait:
        look(p, jid)
        return load(p, jid)
    th = threading.Thread(target=look, args=(p, jid), daemon=True, name=f"studio-offer-{jid}")
    _THREADS[(str(p), jid)] = th
    th.start()
    return doc


def collect(p, sid: str, apts: list) -> dict:
    """{apartment: the fill's answer} for the apartments `apts` (`fill.collect` on the fill's pool): the seam the
    tests replace."""
    from . import candidates as C
    from . import fill as FL
    with C.fill_pool() as pool:
        cands, _files, _zones, _own = FL.collect(Path(p), sid, list(apts), pool, {}, time.time())
    return cands


def look(p, jid: str) -> dict:
    """Ask the archive for every apartment of `jid` and write the offer (state offered, or none when nothing fits)."""
    p = Path(p)
    t0 = time.time()
    try:
        job = J.load_job(p, jid)
        sid = job["subdivision"]
        # only the apartments designed anew: one whose design is adapted keeps it (no stored interior answers that)
        apts = [a["id"] for a in job.get("apartments") or [] if (a.get("start") or "new") in ("new", "differ")]
        cands = collect(p, sid, apts)
        base = J.job_dir(p, jid) / "result" / "offer"
        rows = []
        for apt in apts:
            c = cands.get(apt) or {}
            comp = c.get("complying") or []
            shown = []
            for k, x in enumerate(comp[:SHOW], 1):
                rel = f"offer/{apt}/{k}.layout.json"
                Q.dump(base / apt / f"{k}.layout.json", dict(x["plan"]))
                shown.append({"id": x.get("id"), "fit": x.get("fit"), "source": x.get("source"), "layout": rel})
            rows.append({"apartment": apt, "fitting": c.get("fitting"), "complying": len(comp), "shown": shown})
        u = usage(p)
        have = [r for r in rows if r["complying"]]
        pic = _picture(p, sid, base, have) if have else None
        doc = {"state": "offered" if have else "none", "at": Q.now(), "seconds": round(time.time() - t0, 1), "usage": u,
               "apartments": rows, "picture": pic, "answer": None}
        doc["words"] = offer_words(doc)
        if J.job_state(p, jid) != "proposed":           # dismissed or superseded meanwhile: kept, not offered
            doc["state"] = "answered" if have else "none"
        return _save(p, jid, doc)
    except Exception as e:   # noqa: BLE001  (the design job stands: its Confirm starts the design agent)
        return _save(p, jid, {"state": "failed", "at": Q.now(), "seconds": round(time.time() - t0, 1), "apartments": [],
                              "answer": None, "error": f"{type(e).__name__}: {e}"[:400],
                              "words": f"The archive could not be asked ({type(e).__name__}); Confirm starts the design agent."})


def _picture(p, sid: str, base: Path, rows: list) -> str | None:
    """The first interior shown of each apartment (at most `PICTURES`) side by side as `offer/offer.png`."""
    try:
        from stc.floorplan import tools as TL
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.image as mpimg
        import matplotlib.pyplot as plt
        pngs = []
        for r in rows[:PICTURES]:
            brief = J._pj().apartment_brief(p, sid, r["apartment"])
            plan = json.loads((base.parent / r["shown"][0]["layout"]).read_text(encoding="utf-8"))
            f = base / r["apartment"] / "1.png"
            TL.picture(brief, plan, f, title=f"{r['apartment']}: {r['complying']} stored")
            pngs.append(f)
        fig, axes = plt.subplots(1, len(pngs), figsize=(3.2 * len(pngs), 3.4), squeeze=False)
        for ax, f in zip(axes[0], pngs):
            ax.imshow(mpimg.imread(str(f)))
            ax.axis("off")
        fig.tight_layout()
        fig.savefig(base / "offer.png", dpi=90)
        plt.close(fig)
        return "offer/offer.png"
    except Exception:   # noqa: BLE001  (the card goes without a picture)
        return None


def offer_words(doc: dict) -> str:
    rows = doc.get("apartments") or []
    have = [r for r in rows if r["complying"]]
    none = [r["apartment"] for r in rows if not r["complying"]]
    parts = []
    if have:
        parts.append(f"The archive has interiors that fit and comply for {len(have)} of {len(rows)} apartments.")
    if none:
        parts.append(f"Nothing stored fits {', '.join(none)}: " + ("the design agent designs it." if len(none) == 1 else "the design agent designs them."))
    w = usage_words(doc.get("usage"))
    if w:
        parts.append(w)
    return " ".join(parts)


# ------------------------------------------------------------------------------------------------ the card --

def cards(p) -> list[dict]:
    """The option card of every design proposal whose offer is ready (state offered or answered with stored interiors),
    as `chat.option_cards` lists a job's card: shown under the turn that proposed the job (`turn`)."""
    out = []
    jd = Path(p) / J.JOBS
    if not jd.is_dir():
        return out
    for f in sorted(jd.glob(f"J*/{OFFER}")):
        jid = f.parent.name
        doc = load(p, jid)
        if not doc or doc.get("state") not in ("offered", "answered") or not any(r.get("complying") for r in doc.get("apartments") or []):
            continue
        job = Q.load(f.parent / "job.json") or {}
        out.append(card(p, jid, job, doc))
    return out


def card(p, jid: str, job: dict, doc: dict) -> dict:
    rows = doc.get("apartments") or []
    lines = []
    for r in rows:
        if r["complying"]:
            ids = ", ".join(str(x.get("id"))[:10] for x in r["shown"])
            lines.append(f"{r['apartment']}: {r['complying']} stored interior{'s' if r['complying'] != 1 else ''} fit and comply"
                         f" (shown: {ids})")
        else:
            lines.append(f"{r['apartment']}: none fits, the design agent designs it")
    n_new = sum(1 for r in rows if not r["complying"])
    use_text = "; ".join(lines) + ". Places the first of each as the fill does, no agent" + (
        f"; the {n_new} without one go{'es' if n_new == 1 else ''} to the design agent." if n_new else ".")
    design_text = ("One design agent per apartment, side by side (Claude Opus at low effort, as the archive batch: about "
                   "2 minutes each); the new designs differ from the stored ones shown.")
    w = usage_words(doc.get("usage"))
    q = f"Stored interiors fit before anything is designed ({jid}): use them, or design new ones?" + (f" {w}" if w else "")
    pic = doc.get("picture")
    return {"id": card_id(jid), "card": card_id(jid), "job": jid, "turn": (job.get("proposed") or {}).get("turn"),
            "at": doc.get("at"), "question": q, "offer": True, "about": {"apartments": [r["apartment"] for r in rows]},
            "options": [{"key": "use", "title": "Use these", "text": use_text,
                         "picture": {"job": jid, "path": pic} if pic else None,
                         "picture_url": J.picture_url(p, jid, pic) if pic else None},
                        {"key": "design", "title": "Design new ones", "text": design_text, "picture": None, "picture_url": None}]}


def view(p, jid: str) -> dict | None:
    """What the job card shows of the offer: {state, words}, or None without one."""
    doc = load(p, jid)
    if not doc:
        return None
    return {"state": doc.get("state"), "words": doc.get("words")}


# ---------------------------------------------------------------------------------------------- the answer --

def choose(p, jid: str, key: str) -> dict:
    """The architect's answer on the offer of `jid` (the module's docstring). Returns the answer as recorded. Raises
    `jobs.JobError` when the offer is not open."""
    p = Path(p)
    with _LOCK:
        doc = load(p, jid)
        if not doc or doc.get("state") != "offered":
            raise J.JobError(f"{jid} has no open offer of stored interiors")
        if key not in ("use", "design"):
            raise J.JobError(f"the offer of {jid} has no answer {key!r} (use or design)")
        job = J.load_job(p, jid)
        if J.job_state(p, jid, job) != "proposed":
            raise J.JobError(f"{jid} is {J.job_state(p, jid, job)}; the offer is closed")
        rows = doc.get("apartments") or []
        ans = {"key": key, "at": Q.now(), "placed_job": None, "placed": [], "designed": [], "problems": {}}
        if key == "use":
            have = [r for r in rows if r["complying"]]
            pj, placed, problems = place(p, jid, job, have)
            ans.update(placed_job=pj, placed=placed, problems=problems)
            rest = [a for a in job["apartments"] if a["id"] not in placed]
        else:
            rest = list(job["apartments"])
            job["differ_from"] = {r["apartment"]: [x["layout"] for x in r["shown"]] for r in rows if r["shown"]}
        doc.update(state="answered", answer=ans)
        _save(p, jid, doc)
        if rest:
            job["apartments"] = rest
            J.save_job(p, job)
            J.confirm(p, jid)
            ans["designed"] = [a["id"] for a in rest]
        else:
            J.dismiss(p, jid, why=f"the stored interiors were placed ({ans['placed_job']})")
        doc["answer"] = ans
        _save(p, jid, doc)
        return ans


def place(p, jid: str, job: dict, rows: list) -> tuple[str | None, list, dict]:
    """The first shown interior of each apartment of `rows` placed and put in use as the fill places them (`fill.place`:
    one `archive` job of the placer, measured, accepted). The placing job's record names the offer (`offer`) and not a
    fill run, so the designs are locked as any design the architect chose (IN20). Returns (job id, apartments placed,
    {apartment: why not})."""
    from . import candidates as C
    from . import fill as FL
    sid = job["subdivision"]
    base = J.job_dir(p, jid) / "result"
    cands, chosen = {}, {}
    for r in rows:
        x = r["shown"][0]
        plan = json.loads((base / x["layout"]).read_text(encoding="utf-8"))
        cands[r["apartment"]] = {"complying": [{"id": x["id"], "plan": plan, "source": x.get("source") or {}}]}
        chosen[r["apartment"]] = x["id"]
    with C.fill_pool() as pool:
        pj, accepted, problems = FL.place(Path(p), sid, f"{jid} offer", cands, chosen, C.files_of(p), C.zones_of(), pool)
    rec = J.load_job(p, pj)
    rec.pop("fill", None)
    rec.update(title=f"Stored interiors for {jid}", offer={"job": jid})
    rec["summary"] = f"Placed unchanged from the archive on the architect's answer to the offer of {jid}."
    J.save_job(p, rec)
    return pj, accepted, problems
