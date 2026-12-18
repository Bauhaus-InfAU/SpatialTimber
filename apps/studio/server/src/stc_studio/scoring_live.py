"""Floor's scoring shown while it runs (T022, T028, H371; the architect's pick C, 2026-12-09).

`subdivision_scores` (`ranking.scores`) is one call: the briefs of every option, the furnishable counts on the archive,
the shape, the wait for the stretched count, then the structure runs queued. Until it answers (25 to 30 s and more for
125 options) the page had nothing to show, and since the server serialises every call into the studio (`stc.serve.app`,
one lock per app) a progress read would wait for it as well. Here the same scoring runs on a thread of its own with
ranking's `progress` seam: every event (the briefs of an option made, an option's furnishable counts on the archive, its
shape, the stretched wait before and after) is kept under a ticket the page chose, and the page reads them while it
waits, so the canvas flips through the options as they are scored, each with its own numbers. One scoring at a time
(`_ONE`): a newer one waits for the one before it, as the calls did under the app's lock.

Routes:
- `subdivision_scores_live {folder, doc, ticket, structure?}`: starts the scoring and answers at once {ticket, started}.
- `subdivision_scores_progress {ticket, since?}`: {ticket, known, done, error, total, counts {briefs, furnishable,
  shape}, stretched (null, "waiting", "ready" or "not ready"), events [from `since` on], next (pass it as `since`),
  seconds}. `known` false for a ticket this server has not seen (or no longer keeps).
- `subdivision_scores_result {ticket}`: the answer of `subdivision_scores` for the same body once done (nothing about
  the scoring differs); 409 {pending} while it runs; 400 with the error when it failed or the ticket is unknown.

The events and the answer live in the process only; the last `KEEP` tickets are kept. A ticket's events are what
ranking reported, no more: options whose scores came from the kept Generate (a second ask of the same options) give one
"kept" event.
"""
from __future__ import annotations

import threading
import time

from . import jobs as J
from . import ranking as R
from . import texts as T

PREFIX = J.PREFIX
KEEP = 4                    # tickets kept in the process, newest last (each with its answer)
MAX_EVENTS = 4000           # per ticket (125 options give about 380)
_LOCK = threading.Lock()
_RUNS: dict = {}
_ONE = threading.Lock()     # one scoring at a time


class LiveError(ValueError):
    pass


def _ticket(t) -> str:
    if not isinstance(t, str) or not t or len(t) > 80 or not all(c.isalnum() or c in "-_." for c in t):
        raise LiveError("ticket must be a short id the page chose (letters, digits, - _ .)")
    return t


def start(ticket: str) -> dict:
    """A new record for `ticket` (an old one of the same name is replaced)."""
    rec = {"t0": time.time(), "events": [], "done": False, "error": None, "total": None, "answer": None,
           "counts": {"briefs": 0, "furnishable": 0, "shape": 0}, "stretched": None}
    with _LOCK:
        _RUNS.pop(ticket, None)
        _RUNS[ticket] = rec
        while len(_RUNS) > KEEP:
            _RUNS.pop(next(iter(_RUNS)))
    return rec


def recorder(ticket: str):
    """The `progress` callback of `ranking.scores` for `ticket`: each event kept with its time from the start (`t`)."""
    rec = start(ticket)

    def note(ev: dict) -> None:
        if not isinstance(ev, dict):
            return
        e = dict(ev, t=round(time.time() - rec["t0"], 3))
        st = e.get("stage")
        with _LOCK:
            if isinstance(e.get("total"), int):
                rec["total"] = e["total"]
            if st in rec["counts"]:
                rec["counts"][st] = max(rec["counts"][st], int(e.get("done") or 0))
            if st == "stretched":
                rec["stretched"] = "waiting"
            elif st == "stretched done":
                rec["stretched"] = "ready" if e.get("ready") else "not ready"
            elif st == "kept":
                rec["counts"] = {k: rec["total"] or 0 for k in rec["counts"]}
            if len(rec["events"]) < MAX_EVENTS:
                rec["events"].append(e)
    note.record = rec   # type: ignore[attr-defined]
    return note


def finish(ticket: str, error: str | None = None, answer: dict | None = None) -> None:
    with _LOCK:
        rec = _RUNS.get(ticket)
        if rec is not None:
            rec["done"] = True
            rec["error"] = error
            rec["answer"] = answer


def run(ticket: str, p, doc: dict, structure: bool = True) -> threading.Thread:
    """The scoring of `doc` on a thread of its own, its events and answer kept under `ticket`."""
    note = recorder(ticket)

    def go():
        try:
            with _ONE:
                out = R.scores(p, doc, structure=structure, progress=note)
        except Exception as e:   # noqa: BLE001  (the page reads the failure from the progress)
            finish(ticket, f"{type(e).__name__}: {e}"[:300])
            return
        finish(ticket, answer=out)
    t = threading.Thread(target=go, name=f"floor scoring {ticket}", daemon=True)
    t.start()
    return t


def result(ticket) -> tuple[int, dict]:
    t = _ticket(ticket)
    with _LOCK:
        rec = _RUNS.get(t)
        if rec is None:
            return 400, T.error(T.coded(f"no scoring {t!r} on this server (it may have restarted): send the options again",
                                        "floor.error.no_scoring", t=repr(t)))
        if not rec["done"]:
            return 409, T.error(T.coded("the scoring still runs", "floor.error.scoring_runs"), pending=True)
        if rec["error"]:
            return 400, {"error": rec["error"]}
        return 200, rec["answer"]


def read(ticket, since=0) -> dict:
    t = _ticket(ticket)
    try:
        since = max(0, int(since or 0))
    except (TypeError, ValueError):
        since = 0
    with _LOCK:
        rec = _RUNS.get(t)
        if rec is None:
            return {"ticket": t, "known": False, "done": False, "events": [], "next": since}
        ev = rec["events"][since:]
        return {"ticket": t, "known": True, "done": rec["done"], "error": rec["error"], "total": rec["total"],
                "counts": dict(rec["counts"]), "stretched": rec["stretched"], "events": [dict(e) for e in ev],
                "next": since + len(ev), "seconds": round(time.time() - rec["t0"], 2)}


# ------------------------------------------------------------------------------------------------ routes --

def _scores_live(query, body):
    body = body or {}
    try:
        t = _ticket(body.get("ticket"))
        p = J._project(body)
        doc = body.get("doc")
        if not isinstance(doc, dict) or not isinstance(doc.get("options"), list):
            raise R.RankingError("doc must be the options of a Generate as one export of her app (optionsDocOf)")
    except ValueError as e:
        return 400, T.error(e)
    run(t, p, doc, structure=body.get("structure", True) is not False)
    return 200, {"ticket": t, "started": True}


def _progress(query, body):
    body = body or {}
    try:
        return 200, read(body.get("ticket"), body.get("since", 0))
    except ValueError as e:
        return 400, T.error(e)


def _result(query, body):
    body = body or {}
    try:
        return result(body.get("ticket"))
    except ValueError as e:
        return 400, T.error(e)


ROUTES = {("POST", PREFIX + "subdivision_scores_live"): _scores_live,
          ("POST", PREFIX + "subdivision_scores_progress"): _progress,
          ("POST", PREFIX + "subdivision_scores_result"): _result}
