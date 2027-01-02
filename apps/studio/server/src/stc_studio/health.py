"""What the studio is doing now, for `GET /api/health` (the hub's contract, docs/APP_CONTRACT.md).

- `activity()`: the work of this process now, `{busy, text, text_de, progress, queue, since}`, or None when idle. Text in
  public English, `text_de` the same in German (the home page shows the one of its language). A fill is reported first ("Filling 24 apartments", its progress), else a structure run ("Checking the
  structure"); `queue` counts the other runs of either kind.
- `workers()`: the background processes the server started: the warm structure worker while it exists.

Both read the run registries of `fill` and `structure` without their locks (a copy of each dict), so health answers at
once, also while a run holds those locks.
"""
from __future__ import annotations


def _fills() -> list[dict]:
    from . import fill as F
    out = []
    for _k, r in list(F._RUNS.items()):
        t = r.get("thread")
        if t is not None and t.is_alive():
            out.append(r)
    return out


def _structure_runs() -> int:
    from . import structure as ST
    return sum(1 for t in list(ST._WATCH.values()) if t is not None and t.is_alive())


def activity() -> dict | None:
    fills, checks = _fills(), _structure_runs()
    if fills:
        r = fills[0]
        total, done = int(r.get("total") or 0), int(r.get("done") or 0)
        one = total == 1
        out = {"busy": True, "text": f"Filling {total} apartment{'' if one else 's'}" if total else "Filling apartments",
               "text_de": f"{total} {'Wohnung wird' if one else 'Wohnungen werden'} gefüllt" if total else "Wohnungen werden gefüllt",
               "queue": len(fills) - 1 + checks}
        if total:
            out["progress"] = round(min(1.0, done / total), 3)
        if r.get("since"):
            out["since"] = r["since"]
        return out
    if checks:
        return {"busy": True, "text": "Checking the structure", "text_de": "Das Tragwerk wird geprüft", "queue": checks - 1}
    return None


def workers() -> list[dict]:
    from stc.structure import client as SC
    w = SC.warm_worker()
    return [] if w is None else [{"name": "structure worker", **w}]
