"""A plan's measures at the current tools (T018 H106, after H105's measures fix).

A job keeps `result/plans/<apt>/<k>.measures.json` as the record of its run: the values of the tools that measured the
plan then (`<k>.values.json` carries their stamp). When the tools change (H105 corrected `sleeping-beside-day-zone` and
`interior-wall-length`), that record is right about the run and wrong about the plan today. Where a plan's measures are
read to be shown or archived, `measures_now` gives the values of the current tools instead: the values the measure
worker keeps in `cache/values/` (`perf.lookup`, computed again in the background as for the Numbers), labelled with the
job's own measures file (`tools.measure_lines`), so the lines are the ones the job ticked. The job's own files stay as
they are.

- the job's values carry the current tools' stamp, or the tools' stamp is not known yet: the job's measures, no note;
- the worker has the plan's values of the current tools: those, with the note `again` ("measured again with the current
  tools");
- not yet: the job's measures, with the note `computing` while the worker is on it (the sheet asks again later). The
  archive add (`wait=True`, on its own thread) computes them there and then: what enters the archive is never older.
"""
from __future__ import annotations

from pathlib import Path

from . import texts as T

AGAIN = "Measured again with the current tools."
COMPUTING = "Measured by the tools of the run; being measured again with the current tools."


def _job_stamp(f: dict) -> str | None:
    from . import perf as PF
    v = PF._read(f["stored"])
    s = (v.get("stamp") or {}) if isinstance(v, dict) else {}
    return s.get("id") if isinstance(s, dict) else None


def measures_now(p, design: str, files: dict, stored: dict | None, wait: bool = False) -> tuple[dict | None, dict | None]:
    """(the measures document to use for `design`, the note about it): `stored` is the job's `<k>.measures.json`, `files`
    the job's measures file as parsed (`designfiles.load` of its `agent/design`). The note is None, or `{"state":
    "again" | "computing", "words": ..., "words_code": their code}`. `wait`: compute what is missing here instead of queueing it on the worker
    (a caller that has a thread of its own); a route never waits."""
    if not isinstance(stored, dict):
        return stored, None
    try:
        from stc.floorplan import tools as TL
        from . import perf as PF
        stamp_id = TL.tools_stamp()["id"] if wait else PF.tools_stamp_id()
        if stamp_id is None:
            return stored, None
        f = PF.design_files(p, design)
        if _job_stamp(f) == stamp_id:
            return stored, None
        lk = PF.lookup(p, design, stamp_id, queue=not wait)
        if wait and not (lk["where"] == "cache" and not lk["stale"]):
            if not Path(f["plan"]).is_file():
                return stored, None
            PF.compute(p, design)
            lk = PF.lookup(p, design, stamp_id, queue=False)
        if lk["where"] == "cache" and not lk["stale"] and isinstance(lk["values"], dict):
            return TL.measure_lines(lk["values"], files), T.beside({"state": "again", "words": T.coded(AGAIN, "measure.again")}, "words")
        if lk["computing"]:
            return stored, T.beside({"state": "computing", "words": T.coded(COMPUTING, "measure.computing")}, "words")
    except Exception:   # noqa: BLE001  (the record of the run stands when it cannot be measured again)
        pass
    return stored, None
