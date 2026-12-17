"""The stretch of archive interiors onto an apartment's outline, as ONE call (`stretch_matches`).

The stretch has two parts that answer one question, which archive interiors can be adapted to this outline:

- by whole bands (`stretch_index.match`): the interiors of the target's own reduced outline pattern;
- by whole bands and one step or notch (`stretch_local.second_pass`): the interiors of a pattern that is simpler by
  one rectangular block of cells, the block then added to or cut from one room.

Every caller that asks the question (a tool's list of interiors, a fill's list, a count of "is there any") calls
`stretch_matches` and so gets the same answer for the same apartment: the whole-band rows, then the step and notch
rows, and the reasons of both. `match`, `second_pass`, `local_check` and `local_plan` stay as they are; this module is
built on them and changes none of their results.

The module stands beside `stretch_index` and `stretch_local` because `stretch_local` imports `stretch_index`: the one
call needs both, and neither of them should import the other way round.

Two ways to give the index:

- the whole index (`ix`), as a server's process holds it;
- its groups, loaded by key as they are needed (`groups`: the groups folder of a saved index, `stretch_index.
  groups_dir`, or a function from a list of group keys to a partial index). A pool process works this way. Which
  groups a target reads is known here (`group_keys`, `simpler_keys`): its own pattern's for the whole bands, and one
  per simpler outline for the steps and notches. The second are loaded only when that part runs.

There is no switch: every caller gets the whole answer. The whole-band part alone, for a comparison, is
`stretch_index.match`.

`stop`: for the question "are there n". The whole-band part returns as soon as n rows whose plan rules are certain or
pending only on furniture are found (`match`'s own `stop`). A step or notch row never counts towards n (it is always
pending on the edited room), so with a `stop` that part can only say that there is a row at all: it runs only when the
whole-band part found no row, and returns at its first row.
"""
from __future__ import annotations

import collections

import numpy as np

from . import stretch as S
from . import stretch_index as SI
from . import stretch_local as SL

STEP = "local: "                                 # before a reason of the step and notch part
SIMPLER = "local: simpler: "                     # before a reason of the whole-band match on a simpler outline
FAILED = "local: the second pass failed"         # the reason when the step and notch part raised (its words, not a count)


# ------------------------------------------------------------------------------------------ the index groups --

def own_key(tc: dict, apt_type):
    """The index group of the target's own pattern (what the whole-band part reads)."""
    return (apt_type, tc["red"][0])


def simpler_keys(tc: dict, apt_type) -> list:
    """The index groups the step and notch part of target `tc` reads: one per simpler outline's pattern
    (`stretch_local.simplifications`), in their order, each once. [] for a rectangle."""
    out = []
    for simp in SL.simplifications(tc["occ"]):
        gk = (apt_type, S.reduced_of(simp["occ"].astype(np.int16))[0])
        if gk not in out:
            out.append(gk)
    return out


def group_keys(tc: dict, apt_type) -> list:
    """Every index group `stretch_matches` may read for target `tc`: its own pattern's first, then those of the
    simpler outlines."""
    own = own_key(tc, apt_type)
    return [own] + [gk for gk in simpler_keys(tc, apt_type) if gk != own]


def index_of_groups(gd, gks) -> dict:
    """A partial index of several groups of a saved index (`stretch_index.load_group`, kept in the process). A pattern
    without an interior has no group; a group file that cannot be read raises."""
    by, vs = {}, {}
    for gk in gks:
        g = SI.load_group(gd, gk)
        if g:
            by[gk] = g["list"]
            vs.update(g["vars"])
    return {"by_key": by, "vars": vs}


def _loader(groups):
    return groups if callable(groups) else (lambda gks: index_of_groups(groups, gks))


# ------------------------------------------------------------------------------------------------ the one call --

def stretch_matches(ix: dict | None, lim: dict, brief: dict, apt_type: str | None = None, pool: set | None = None, *,
                    tc: dict | None = None, stop: int | None = None, memo: SI.Memo | None = None, groups=None) -> tuple:
    """([row], {reason: count}) for the target of `brief`: the rows of `stretch_index.match` (whole bands), then the
    rows of `stretch_local.second_pass` (whole bands and one step or notch; each with `local`, always "pending"), in
    the order the two give them.

    `ix`: the whole index, or None with `groups` (the groups folder of a saved index, or a function from group keys to
    a partial index). `apt_type`, `pool`, `tc`: by default the brief's type, `lim["pool"]` and `stretch_index.
    target_ctx(brief)`. `memo`: shared by both parts (the process's own when None). `stop`: module docstring.

    Reasons: the whole-band part's as `match` gives them; the step and notch part's with "local: " before them; the
    reasons of the whole-band match on each simpler outline (why an interior of a simpler pattern did not reach it)
    with "local: simpler: ". When the step and notch part raises, the whole-band rows stand and the reasons say so
    under `FAILED` (the error's words): never an empty answer without a word. A brief without a shape gives
    ([], {"unreadable": 1}); a rectangle has no simpler outline, and nothing more is read for it."""
    if ix is None and groups is None:
        raise ValueError("stretch_matches: the index or its groups")
    tc = SI.target_ctx(brief) if tc is None else tc
    if tc is None:
        return [], {"unreadable": 1}
    apt_type = brief.get("apartment_type") if apt_type is None else apt_type
    pool = lim["pool"] if pool is None else pool
    load = None if ix is not None else _loader(groups)
    ms, w = SI.match(ix if ix is not None else load([own_key(tc, apt_type)]), lim, tc, apt_type, pool, stop=stop, memo=memo)
    why = dict(w)
    if stop and ms:
        return ms, why
    try:
        gks = simpler_keys(tc, apt_type)
        if not gks:
            return ms, why
        inner: collections.Counter = collections.Counter()
        rows, w2 = SL.run_pass(ix if ix is not None else load(gks), lim, brief, apt_type, pool, tc=tc, memo=memo,
                               stop=1 if stop else None, inner=inner)
    except Exception as e:   # noqa: BLE001  (the whole-band rows stand; the reason names the failure)
        return ms, dict(why, **{FAILED: f"{type(e).__name__}: {e}"[:300]})
    why.update({STEP + k: n for k, n in w2.items()})
    why.update({SIMPLER + k: n for k, n in inner.items()})
    return ms + rows, why
