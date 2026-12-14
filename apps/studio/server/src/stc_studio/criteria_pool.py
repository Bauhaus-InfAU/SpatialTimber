"""The pool of criteria the mixers of Step 1 (Floor) and Step 2 (Apartments) choose from (T028, H364;
decision IN132, refining IN105 to IN107 and IN129).

One registry for the page and the server: `criteria_pool.json` beside this module (the page imports the same file,
`apps/studio/web/src/studio/criteria.ts`). Per step an ordered list of criteria, each {id, group, name, line (one line on
what it measures), how (how it is measured), cost, listed}; `cost` is "stored" (read at once from what the studio
keeps), "run" (computed while the step runs, kept once measured) or "build" (not computed for this step yet). A
criterion that is not `listed` is shown in no list and refused in the settings until it is built. Apartments' criteria
also say `kind`: "building" (shafts, stability: measured on the whole layout by the search) or "interior" (a measure of
each interior, `measure` the id of the brief's measures file, averaged over the building's apartments; `floor` the
smallest first value it is scaled by, so a first layout that scores 0 does not make every change count without end).

A mix is an ordered list [{id, share}] of 1 to `max` (5) criteria of one step, whole shares 0 to 100 summing to 100
(`check_mix`). Route `GET criteria_pool` answers the registry.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

from . import project as PJ

PREFIX = PJ.PREFIX
FILE = Path(__file__).with_name("criteria_pool.json")
STEPS = ("floor", "apartments")
_POOL: dict | None = None


class MixError(ValueError):
    pass


def pool() -> dict:
    """The registry (read once per process)."""
    global _POOL
    if _POOL is None:
        _POOL = json.loads(FILE.read_text(encoding="utf-8"))
    return copy.deepcopy(_POOL)


def criteria(step: str, listed_only: bool = True) -> list:
    return [c for c in pool()[step] if c.get("listed") or not listed_only]


def ids(step: str) -> tuple:
    return tuple(c["id"] for c in criteria(step))


def info(step: str, cid: str) -> dict | None:
    return next((c for c in pool()[step] if c["id"] == cid), None)


def max_criteria() -> int:
    return int(pool()["max"])


def _whole(v, what: str) -> int:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or int(v) != v or not 0 <= v <= 100:
        raise MixError(f"{what} must be a whole number from 0 to 100, is {v!r}")
    return int(v)


def check_mix(step: str, mix, where: str | None = None) -> list:
    """`mix` checked: [{id, share}] of 1 to `max` distinct listed criteria of `step`, whole shares summing to 100. A bad
    mix is refused in words."""
    w = where or f"{step}.mix"
    if not isinstance(mix, list) or not mix:
        raise MixError(f"{w} must be a list of 1 to {max_criteria()} criteria [{{id, share}}]")
    if len(mix) > max_criteria():
        raise MixError(f"{w} has {len(mix)} criteria, at most {max_criteria()}")
    known = ids(step)
    out, seen = [], set()
    for k, x in enumerate(mix):
        if not isinstance(x, dict) or set(x) - {"id", "share"}:
            raise MixError(f"{w}[{k}] must be {{id, share}}")
        cid = x.get("id")
        if cid not in known:
            c = info(step, cid) if isinstance(cid, str) else None
            raise MixError(f"{w}[{k}]: {cid!r} is " + ("not built yet" if c else f"no criterion of {step} ({', '.join(known)})"))
        if cid in seen:
            raise MixError(f"{w} names {cid} twice")
        seen.add(cid)
        out.append({"id": cid, "share": _whole(x.get("share"), f"{w}[{k}].share")})
    total = sum(x["share"] for x in out)
    if total != 100:
        raise MixError(f"{w} shares must sum to 100, sum to {total}")
    return out


def shares_of(mix: list) -> dict:
    """{id: share} of a mix (in its order)."""
    return {x["id"]: x["share"] for x in mix}


# ------------------------------------------------------------------------------------------------------ routes --

def _criteria_pool(query, body):
    return 200, pool()


ROUTES = {("GET", PREFIX + "criteria_pool"): _criteria_pool}
