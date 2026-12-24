"""The layout generator as the fourth source of the Apartments step (G3; plan apps/studio/PLAN_GENERATOR.md with
The architect's answers of 2026-12-12; G1 converter `stc.floorplan.generated`, G2 repair and ranking `generated_repair`,
`generated_rank`; the service apps/layout/INTERFACE.md, called through `layout_client`).

When it runs. With "generated" among the run's sources (step 2's "Layout generator"; off by default) for the apartments
of the run that have no candidate after the archive (shape and outline tiers), the stretched step, the sources filter
and the room locks, before the fallback. Without it only as the last resort (`last_resort`, 2026-12-24, the project
lead: every apartment gets at least one layout, also one that does not comply): for the apartments that are still
without a candidate after the fallback, because no interior of their shape was there to judge. Apartments of one group
(`candidates.group_key`: the same brief in the archive's frame) are asked for once, by their first apartment, and share
what it gets, as they share the archive's judging.

How (`step`):

1. The service's health. Not answering, or its model failed: the run says so in its words and goes on without it (every
   missing apartment keeps its reason, with the generator's); nothing fails.
2. `prepare` on the subdivision's export (input form (a): the export as the studio wrote it, every floor; form (b)
   holds one floor) gives each apartment's input_sha256; a BLOCKED apartment keeps the engine's reason.
3. Kept layouts first: every layout generated before for the same input (`kept_path`: `<project>/generated/`, keyed
   by input_sha256) is judged again under the project's criteria now, without the GPU. Only an apartment that still
   needs more is asked for new layouts, with new seeds (never a seed kept for that input), "Most tries per apartment"
   (`generator.tries`) of them. The export goes out with a fixed time of export (`input_of`), so the same apartment of
   the same floor plan has the same input_sha256 in every project and every run.
4. One job for every such apartment, interleaved by the service (one sample of each in turn). Each sample is kept the
   moment it arrives and judged (`judge_try`, G2's "best": the layout converted three ways, no repair, repair strict,
   repair bold; the hard filter on the room count; each distinct plan measured without furniture and judged by the
   plan rules; the best of the three by that verdict measured with the Furnisher and judged in full only when the plan
   rules pass it, as `candidates._wfacts` does). An apartment stops (`stop` of its key) at "Layouts to collect"
   (`generator.collect`) complying layouts or at its tries.
   G5 (review round 1, `ways`): every way first tidies the rooms to the programme (`TIDY_OPS`: balcony strips given to
   the rooms behind them, rooms beyond programme-rooms merged, a missing bathroom or kitchen carved), the repair also
   moves walls by up to 4 cells and grows a room to its minimum (`grow`), and a way that made an Open kitchen is also
   judged with that kitchen separate, with a door (`KITCHENS` "both"); the hard filter is programme-rooms' programme.
   G6 (review round 2): tidy also carves a missing bedroom and merges a surplus bedroom or living piece into a
   habitable neighbour first; the repair never leaves a new part one cell wide, shrinks a room above its table maximum,
   extends the hall to a room reached only through another room (`extend`) and swaps the types of two rooms (`swap`).
5. Per apartment the complying layouts (at most `collect`, best ranked first) become its candidates; with none, the best
   ranked layout of the right room count (`generated_rank.rank_key`: fewest and lightest broken lines), complying or
   not (2026-12-12: "the best of the first N tries is taken"); with nothing of the right room count the
   apartment stays empty, with the reason.

What a candidate carries: `fit` "generated", `complies`, `broken` (the lines it breaks, heaviest first) and its plan's
`source` {kind "generated", seed, checkpoint_sha256, input_sha256, repair_mode (none, strict, bold), repair (the
operations that moved cells), broken, complies, ...}: a placed generated layout keeps it in the project like a
stretched interior (the fill's job), so the plan can later say where it came from and what it breaks. A generated
layout never enters the archive by itself (only the architect's "add to archive").

The answer of `step` (also kept per apartment in the fill's log as `generated`): {ran, why | (tries, kept, asked,
received, right_count, complying, chosen [{seed, complies, broken, repair_mode}], seconds)}, and for the run
{ran, why, apartments, asked, received, seconds {gpu, cpu, wall, wait}, warnings}.
"""
from __future__ import annotations

import json
import secrets
import time
from pathlib import Path

from . import candidates as C
from . import texts as T
from . import formats as FM
from . import layout_client as LC

SOURCE = "generated"
FIT = "generated"
FORMAT = "stc-studio-generated-layouts@1"
KEPT_DIR = "generated"
TRIES_DEFAULT = 5            # G2: 5 tries give 7 of 20 complying and 19 of 20 with the right room count, about 17 s of GPU
COLLECT_DEFAULT = 1
TRIES_MAX = 50               # the service's most samples per apartment
COLLECT_MAX = 10
# G2's "best" (the conversions, the repair and tidy operations, the judge of one try) lives in stc since 2026-12-13
# (`stc.floorplan.generated_judge`, the layout app judges with it too); the names stay here for the studio's code.
from stc.floorplan.generated_judge import ALL_OPS, BEST_OF, KITCHENS, SEPARATE, TIDY_OPS, ways  # noqa: E402,F401
POLL_WAIT_S = 10             # one long poll
IDLE_S = 120.0               # no new sample for this long while the job runs: the generator is given up for this run
LOAD_WAIT_S = 240.0          # a job waiting for the model (it loads in about 52 s) or behind others: this long at most
POLL_ERRORS = 3              # this many failed reads in a row: the job is given up (reading is never piled up)
KEPT_FIELDS = ("key", "seed", "verdict", "labels64", "grid", "identity", "timing")


def _pj():
    return C._pj()


# ------------------------------------------------------------------------------------------------ settings --

def settings_of(sset: dict | None) -> dict:
    """{on, tries, collect} of the run's settings (`fill_search.settings`: sources and generator)."""
    s = sset or {}
    g = s.get("generator") or {}
    return {"on": SOURCE in (s.get("sources") or ()), "tries": int(g.get("tries") or TRIES_DEFAULT),
            "collect": int(g.get("collect") or COLLECT_DEFAULT)}


# ------------------------------------------------------------------------------------------- kept layouts --

def kept_path(p, input_sha: str) -> Path:
    return Path(p) / KEPT_DIR / input_sha[:2] / f"{input_sha}.json"


def read_kept(p, input_sha: str) -> list[dict]:
    """The layouts generated before for this input (oldest first), [] when none."""
    try:
        doc = json.loads(kept_path(p, input_sha).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT) or doc.get("input_sha256") != input_sha:
        return []
    return [r for r in doc.get("results") or [] if isinstance(r, dict) and r.get("labels64")]


def keep(p, input_sha: str, result: dict, unit: str | None = None) -> None:
    """Add one result to the layouts kept for its input (the rooms' polygons left out: the labels hold them)."""
    from . import queue as Q
    have = read_kept(p, input_sha)
    if any(str(r.get("seed")) == str(result.get("seed")) and (r.get("identity") or {}).get("checkpoint_sha256") ==
           (result.get("identity") or {}).get("checkpoint_sha256") for r in have):
        return
    have.append({k: result.get(k) for k in KEPT_FIELDS if k in result})
    Q.dump(kept_path(p, input_sha), {"format": FORMAT, "input_sha256": input_sha, "unit_id": unit, "results": have})


def input_of(export: dict, briefs: dict | None = None) -> dict:
    """The service's input (form a) of a subdivision's export. The time of the export is the one thing in it that says
    nothing about the building, and the input's SHA-256 covers it: with a fixed one a layout kept for an apartment is
    found again when the same floor plan is made anew (a project started over, a copy).

    `briefs` {unit id: the apartment's brief}: an outline with a corner beside the 0.625 m grid (a wall along a core,
    4.75 m instead of 5 m) is given as the studio itself draws it for the archive and for every designer: the cells of
    its brief (`on_grid`). The service refuses such an outline and rounds nothing by itself."""
    doc = dict(export, exportedAt="2026-01-01T00:00:00.000Z")
    if briefs:
        doc["options"] = [dict(o, floors=[dict(f, units=[on_grid(u, briefs.get(u.get("id"))) for u in f.get("units") or []])
                                          for f in o.get("floors") or []]) for o in doc.get("options") or []]
    return {"export": doc}


def on_grid(unit: dict, brief: dict | None) -> dict:
    """The unit `unit` of an export with its outline on the cells of `brief`, its entrance on the moved wall; the unit
    itself when every corner is on the grid already or when the rounded outline is not the brief's."""
    G = 0.625
    cf = ((((brief or {}).get("extra") or {}).get("canonical_frame") or {}).get("value")) or {}
    rings = unit.get("rings") or []
    if not cf or len(rings) != 1:
        return unit
    sx, sy, ox, oy = (float(cf[k]) for k in ("sx", "sy", "ox", "oy"))
    at = [((sx * q["x"] - ox) / G, (sy * q["y"] - oy) / G) for q in rings[0]]       # corners in cells of the brief
    if all(abs(v - round(v)) < 1e-6 for q in at for v in q):
        return unit
    to = [(round(x), round(y)) for x, y in at]
    if _cells_in(to) != _cells_of(brief):
        return unit
    world = [{"x": round(sx * (x * G + ox), 6), "y": round(sy * (y * G + oy), 6)} for x, y in to]
    out = dict(unit, rings=[world])
    ent = unit.get("entrance")
    if isinstance(ent, dict) and ent.get("a") and ent.get("b"):
        for k in range(len(at)):        # the wall the entrance lies on moved: the entrance moves with it
            (p, q), (p2, _q2) = (rings[0][k - 1], rings[0][k]), (world[k - 1], world[k])
            for ax, al in (("x", "y"), ("y", "x")):
                lo, hi = sorted((p[al], q[al]))
                if abs(p[ax] - q[ax]) < 1e-6 and all(abs(ent[e][ax] - p[ax]) < 1e-3 and lo - 1e-3 <= ent[e][al] <= hi + 1e-3 for e in ("a", "b")):
                    out["entrance"] = dict(ent, a=dict(ent["a"], **{ax: p2[ax]}), b=dict(ent["b"], **{ax: p2[ax]}))
    return out


def briefs_by_unit(p, sid: str) -> dict:
    """{unit id: brief} of every apartment of the subdivision (all of them, so the input does not hang on which are asked)."""
    out = {}
    for a, u in C.units_of(p, sid).items():
        try:
            out[u.get("unit")] = _pj().apartment_brief(p, sid, a)
        except Exception:   # noqa: BLE001  (an apartment without a brief is given as the export has it)
            continue
    return out


def measured(p, sid: str, ins: list, cands: dict, files, zones, pool) -> None:
    """The full facts of every generated layout that is a candidate, as for the fallback's plans: with them one that does
    not comply is marked and says what it fails once it is in use, and one that complies is counted among the measured
    interiors (`candidates.near_measured`)."""
    for apt in ins:
        for x in (cands.get(apt) or {}).get("complying") or []:
            if x.get("fit") == FIT:
                try:
                    C.near_measured(p, _pj().apartment_brief(p, sid, apt), {"placement": {"plan": x["plan"]}}, files, zones, pool)
                except Exception:   # noqa: BLE001  (the layout is placed all the same)
                    continue


def _cells_of(brief: dict) -> set:
    rows = (brief.get("outline") or {}).get("rows") or []
    return {(i, len(rows) - 1 - r) for r, row in enumerate(rows) for i, ch in enumerate(row) if ch == "."}


def _cells_in(ring: list) -> set:
    """The cells inside a rectilinear ring of whole grid points."""
    xs, ys = [x for x, _ in ring], [y for _, y in ring]
    out = set()
    for j in range(min(ys), max(ys)):
        cuts = sorted(ring[k][0] for k in range(len(ring)) if ring[k - 1][0] == ring[k][0]
                      and min(ring[k - 1][1], ring[k][1]) <= j < max(ring[k - 1][1], ring[k][1]))
        for a, b in zip(cuts[::2], cuts[1::2]):
            out |= {(i, j) for i in range(a, b)}
    return out if xs else set()


def fresh_seeds(n: int, avoid) -> list[int]:
    """`n` new seeds in [0, 2^63), none of `avoid` (the seeds kept for the input)."""
    used = {str(x) for x in avoid}
    out: list[int] = []
    while len(out) < n:
        s = secrets.randbelow(2 ** 63)
        if str(s) not in used:
            used.add(str(s))
            out.append(s)
    return out


# ------------------------------------------------------------------------------------------ one try judged --

def _wjudge(job):
    """In this process under the fill's furniture set (`candidates._wcall`): one generated layout judged (`judge_try`)."""
    brief, result, files, zones, lim = job
    return _judge(brief, result, files, zones, lim)


def judge_try(brief: dict, result: dict, files, zones, lim: dict) -> dict:
    """One sample of the service on `brief`, judged as G2's "best" (module text, 4): {seed, ok (a plan of the right
    room count the tools read), why (when not), complies, plan_rules (passed | rejected), failing, broken, score,
    rank (`generated_rank.rank_key` without the order), repair_mode, plan, seconds {convert, repair, judge, furnisher}}."""
    from stc.floorplan import tools as TL
    return C._wcall((TL.furniture_set_in_use(), _wjudge, (brief, result, files, zones, lim)))


def _judge(brief: dict, result: dict, files, zones, lim: dict) -> dict:
    """`stc.floorplan.generated_judge.judge_try` with the fill's judge cache, furniture set and failing rule."""
    from stc.floorplan import generated_judge as GJ
    return GJ.judge_try(brief, result, files, zones, lim, judge_of=C._judge_of, fset=C._W.get("fset") or None,
                        failing=C._failing_keys)


# ------------------------------------------------------------------------------------------- an apartment --

class _Apt:
    """The state of one asked apartment (the first of its group) during the step."""

    def __init__(self, rep: str, members: list, brief: dict, unit: str | None, tries: int, collect: int):
        self.rep, self.members, self.brief, self.unit = rep, members, brief, unit
        self.tries, self.collect = tries, collect
        self.input_sha = None
        self.kept: list[dict] = []          # judged tries from the kept layouts
        self.new: list[dict] = []           # judged tries from this run's samples
        self.asked = 0
        self.why = None
        self.done = False
        self.gpu_s = 0.0
        self.cpu_s = 0.0

    def all(self) -> list[dict]:
        return self.kept + self.new

    def complying(self) -> int:
        return sum(1 for t in self.all() if t["complies"])

    def enough(self) -> bool:
        return self.complying() >= self.collect


def _add(a: _Apt, res: dict, judge, files, zones, lim, kept: bool) -> dict:
    t = time.perf_counter()
    try:
        tr = judge(a.brief, res, files, zones, lim)
    except Exception as e:   # noqa: BLE001  (one layout that cannot be judged is a rejected try; the others go on)
        tr = {"seed": str(res.get("seed")), "ok": False, "why": f"not judged: {type(e).__name__}: {e}"[:200], "complies": False,
              "plan_rules": None, "failing": [], "broken": [], "score": None, "rank": None, "repair_mode": None, "plan": None,
              "seconds": {}}
    a.cpu_s += time.perf_counter() - t
    tr["try"] = len(a.all()) + 1
    tr["kept"] = kept
    tr["result"] = res
    (a.kept if kept else a.new).append(tr)
    a.gpu_s += 0.0 if kept else float(((res.get("timing") or {}).get("sample_s")) or 0.0)
    return tr


def choose(a: _Apt) -> list[dict]:
    """The tries that become candidates: the complying ones (at most `collect`, best ranked first), else the best ranked
    of the right room count, else none."""
    ok = [t for t in a.all() if t["ok"]]
    order = sorted(ok, key=lambda t: (tuple(t["rank"]), t["try"]))
    comp = [t for t in order if t["complies"]]
    if comp:
        return comp[:a.collect]
    return order[:1]


def candidate_of(p, sid: str, apt: str, a: _Apt, t: dict, brief: dict | None = None) -> dict:
    """The candidate of try `t` on apartment `apt` (the group's first or another of the group, on its own brief)."""
    brief = brief or a.brief
    res = t["result"]
    idt = res.get("identity") or {}
    src = dict(t["plan"].get("source") or {}, fit=FIT, input_sha256=idt.get("input_sha256") or a.input_sha,
               checkpoint_sha256=idt.get("checkpoint_sha256"), repair_mode=t["repair_mode"], broken=list(t["broken"]),
               complies=bool(t["complies"]), score=t["score"], verdict=(res.get("verdict") or {}).get("classification"),
               design=f"generated, seed {t['seed']}")
    plan = dict(t["plan"], shape_id=brief.get("id"), source=src,
                adapted_from=f"generated:{src.get('input_sha256')}:{t['seed']}:{t['repair_mode']}")
    cells, types = C.world_cells(brief, plan)
    return {"id": f"gen:{str(src.get('input_sha256'))[:12]}:{t['seed']}:{t['repair_mode']}", "plan": plan, "source": src,
            "fit": FIT, "cells": cells, "types": types, "walls": C.world_walls(brief, plan),
            "complies": bool(t["complies"]), "broken": list(t["broken"])}


def block_of(a: _Apt, chosen: list[dict]) -> dict:
    """What the step did for one apartment (the fill's log, `generated`)."""
    ok = [t for t in a.all() if t["ok"]]
    out = {"ran": True, "input_sha256": a.input_sha, "tries": a.tries, "collect": a.collect, "kept": len(a.kept),
           "asked": a.asked, "received": len(a.new), "right_count": len(ok),
           "complying": sum(1 for t in a.all() if t["complies"]),
           "chosen": [{"seed": t["seed"], "complies": t["complies"], "broken": t["broken"], "repair_mode": t["repair_mode"],
                       "try": t["try"], "kept": t["kept"]} for t in chosen],
           "seconds": {"gpu": round(a.gpu_s, 1), "cpu": round(a.cpu_s, 2)},
           "rejected": _counts([t["why"] for t in a.all() if not t["ok"]])}
    if a.why:
        out["why"] = a.why
    if not chosen:
        n = len(a.all())
        out["why"] = a.why or T.coded(f"the layout generator gave no layout with the right rooms in {n} tr{'y' if n == 1 else 'ies'}",
                                      "generator.why.no_layout", n=n)
    if out.get("why") is not None:
        T.beside(out, "why")
    return out


def _counts(xs) -> dict:
    out: dict = {}
    for x in xs:
        out[str(x)] = out.get(str(x), 0) + 1
    return out


# ---------------------------------------------------------------------------------------------- the step --

def missing(ins: list, cands: dict) -> list:
    """The apartments of the run in scope with no candidate."""
    return [a for a in ins if a in cands and not (cands[a].get("complying") or [])]


def step(p, sid: str, ins: list, cands: dict, files, zones, sset: dict | None, *, say=None, should_stop=None,
         judge=judge_try, share: int | None = None, kept_only: bool = False) -> dict:
    """The generator's step of a fill run on `cands` (changed in place; module text). `say(**state)` gets the progress
    (`fill._set`'s keywords); `should_stop()` True stops the job and keeps what came; `judge` the judging of one try
    (the tests' stand-in); `share`: about this many layouts asked for in all, so the more apartments the service can take,
    the fewer tries each gets (two at least, never more than the run's tries); `kept_only`: only the layouts kept
    from before are looked at, and only one that complies is taken (`from_kept`). Never raises for the service: what fails is said in words in the answer."""
    say = say or (lambda **kw: None)
    stop_ = should_stop or (lambda: False)
    cfg = settings_of(sset)
    t0 = time.time()
    run = {"ran": False, "apartments": 0, "asked": 0, "received": 0, "warnings": [], "tries": cfg["tries"], "collect": cfg["collect"]}
    if not cfg["on"]:
        return T.beside(dict(run, why=T.coded("the layout generator is not among the sources", "generator.why.not_a_source")), "why")
    miss = missing(ins, cands)
    if not miss:
        return T.beside(dict(run, why=T.coded("every apartment has a candidate", "generator.why.not_needed")), "why")
    groups = C.groups_of(p, sid, miss)
    apts: dict[str, _Apt] = {}
    for g in groups.values():
        rep = g[0]
        apts[rep] = _Apt(rep, list(g), _pj().apartment_brief(p, sid, rep), cands[rep].get("unit"), cfg["tries"], cfg["collect"])
    run["apartments"] = len(miss)
    n = len(miss)

    def out_all(why: str) -> dict:
        for a in apts.values():
            a.why = a.why or why
            _apply(p, sid, cands, a, [])
        run["warnings"].append(T.coded(f"{why}; {n} apartment{'s' if n != 1 else ''} without an interior stay empty",
                                       (T.message_of(why)["code"] or "generator.why.other") + ".empty", dict(T.message_of(why)["params"], why=str(why), n=n)))
        run["seconds"] = {"wall": round(time.time() - t0, 1)}
        return T.beside(dict(run, ran=False, why=why), "why")

    say(message=T.coded(f"Layout generator: asking for layouts for {n} apartment{'s' if n != 1 else ''}", "generator.msg.asking", n=n))
    h = LC.health()
    if kept_only and (h is None or h.get("ok") is False):
        return run
    if h is None:
        return out_all(T.coded(f"the layout generator does not answer at {LC.base_url()}; the run went on without it",
                               "generator.why.no_answer", url=LC.base_url()))
    if h.get("model") in ("failed", "stopping", "stopped") or h.get("ok") is False:
        return out_all(T.coded(f"the layout generator cannot generate now (model {h.get('model')}"
                               f"{': ' + str(h.get('error')) if h.get('error') else ''}); the run went on without it",
                               "generator.why.model", state=str(h.get("model")) + (": " + str(h.get("error")) if h.get("error") else "")))
    run["ran"] = True
    run["checkpoint_sha256"] = (h.get("engine") or {}).get("checkpoint_sha256")
    try:
        export = json.loads((_pj().subdivision_dir(p, sid) / "export.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return out_all(T.coded(f"the export of {sid} cannot be read for the layout generator", "generator.why.no_export", sid=sid))
    inp = input_of(export, briefs_by_unit(p, sid))
    units = [a.unit for a in apts.values() if a.unit]
    try:
        prep = {x.get("key"): x for x in LC.prepare(inp, units)}
    except LC.LayoutError as e:
        return out_all(f"{e}; the run went on without it")
    lim = _limits(files)
    by_unit = {}
    for a in apts.values():
        x = prep.get(a.unit) or {}
        if not a.unit or x.get("status") != "READY":
            a.why = ("the layout generator cannot take this outline: " + "; ".join(x.get("blockers") or [])) if x else \
                f"the layout generator does not know the unit {a.unit}"
            a.done = True
            continue
        a.input_sha = x.get("input_sha256")
        by_unit[a.unit] = a
        kept = read_kept(p, a.input_sha) if a.input_sha else []
        if kept:
            say(message=T.coded(f"Layout generator: judging {len(kept)} layouts kept for {a.rep}", "generator.msg.judging_kept", n=len(kept), apt=a.rep))
        for res in kept:
            _add(a, res, judge, files, zones, lim, kept=True)
            if a.enough():
                break
        if a.enough():
            a.done = True
    ask = [] if kept_only else [a for a in by_unit.values() if not a.done]
    job = None
    wait_s = 0.0
    if ask and not stop_():
        if share:
            for a in ask:
                a.tries = max(2, min(a.tries, share // len(ask)))
        specs = []
        for a in ask:
            seeds = fresh_seeds(a.tries, [r.get("seed") for r in read_kept(p, a.input_sha)])
            a.asked = len(seeds)
            specs.append({"key": a.unit, "samples": len(seeds), "seeds": seeds, "until": "all"})
        try:
            sub = LC.submit(inp, specs, interleave=True)
            job = sub.get("job")
            run["job"] = job
            run["asked"] = sum(a.asked for a in ask)
            say(message=progress_words(ask))
        except LC.LayoutError as e:
            for a in ask:
                a.why = f"{e}"
            run["warnings"].append(f"{e}; the run went on without it")
            ask = []
        if job:
            t_w = time.time()
            _poll(p, job, ask, by_unit, judge, files, zones, lim, say, stop_, run, cfg)
            wait_s = time.time() - t_w
    for a in apts.values():
        if a.complying() or not kept_only:
            _apply(p, sid, cands, a, choose(a))
    gpu = sum(a.gpu_s for a in apts.values())
    cpu = sum(a.cpu_s for a in apts.values())
    run["received"] = sum(len(a.new) for a in apts.values())
    run["seconds"] = {"gpu": round(gpu, 1), "cpu": round(cpu, 1), "wait": round(wait_s, 1), "wall": round(time.time() - t0, 1)}
    return run


def from_kept(p, sid: str, ins: list, cands: dict, files, zones) -> dict:
    """Before the fallback: a layout kept from an earlier run (or with a project's start) that complies now is better than
    the nearest archive plan that does not. Nothing is generated; without kept layouts the service is not asked at all."""
    if not (Path(p) / KEPT_DIR).is_dir() or not missing(ins, cands):
        return {"ran": False}
    return step(p, sid, ins, cands, files, zones, {"sources": [SOURCE], "generator": {"tries": TRIES_DEFAULT, "collect": 1}}, kept_only=True)


LAST_ROUNDS = 3              # the last resort asks again for an apartment that got no layout with the right rooms
LAST_SAMPLES = 20            # and asks for about this many layouts per round over all its shapes (3.3 s of GPU each)


def last_resort(p, sid: str, ins: list, cands: dict, files, zones, sset: dict | None, **kw) -> dict:
    """The generator for the apartments nothing else fills, whatever the run's sources (module text): `step` with the
    layout generator on, the first complying layout ends an apartment, else its best one is taken. Up to `LAST_ROUNDS`
    rounds; many shapes share `LAST_SAMPLES`, at least two each. The answer is `step`'s, summed over the rounds."""
    gen = {"tries": settings_of(sset)["tries"], "collect": 1}
    total = None
    for _ in range(LAST_ROUNDS):
        out = step(p, sid, ins, cands, files, zones, {"sources": [SOURCE], "generator": gen}, share=LAST_SAMPLES, **kw)
        if total is None:
            total = out
        elif out.get("ran"):
            for k in ("asked", "received"):
                total[k] = (total.get(k) or 0) + (out.get(k) or 0)
            total["seconds"] = {k: round((total.get("seconds") or {}).get(k, 0) + v, 1) for k, v in (out.get("seconds") or {}).items()}
            total["warnings"] = list(total.get("warnings") or []) + [w for w in out.get("warnings") or [] if w not in (total.get("warnings") or [])]
        # nothing was asked for: every apartment has one now, the service cannot take the rest, or it is not there
        if not out.get("ran") or not out.get("received") or not missing(ins, cands) or (kw.get("should_stop") or (lambda: False))():
            break
    return dict(total, last_resort=True)


def _limits(files) -> dict:
    from stc.floorplan import generated_repair as GR
    try:
        return GR.limits_of(files)
    except Exception:   # noqa: BLE001  (the master files' numbers)
        return GR.limits_of(None)


def _poll(p, job, ask, by_unit, judge, files, zones, lim, say, stop_, run, cfg) -> None:
    """Read the job's samples as they come, judge each at once, stop an apartment when it has enough; give up on a
    service that stops answering (`IDLE_S`, `LOAD_WAIT_S`, `POLL_ERRORS`). The job is stopped when this ends early."""
    after, errors = 0, 0
    last = time.time()
    started = False
    ended = False
    try:
        while True:
            if stop_():
                run["warnings"].append(T.coded("the layout generator was stopped; the layouts that came are used", "generator.warn.stopped"))
                break
            live = [a for a in ask if not a.done]
            if not live:
                break
            try:
                v = LC.read(job, after=after, wait=POLL_WAIT_S)
                errors = 0
            except LC.LayoutError as e:
                errors += 1
                if errors >= POLL_ERRORS:
                    run["warnings"].append(f"{e}; the layouts that came are used")
                    for a in live:
                        a.why = a.why or str(e)
                    break
                continue
            res = v.get("results") or []
            st = v.get("state")
            if st == "running" or res:
                started = True
            for r in res:
                after = max(after, int(r.get("index", after)) + 1)
                last = time.time()
                a = by_unit.get(r.get("key"))
                if a is None:
                    continue
                keep(p, a.input_sha, r, a.unit)         # every sample is kept, also one that came after its stop
                if a.done:
                    continue
                _add(a, r, judge, files, zones, lim, kept=False)
                if a.enough() or len(a.new) >= a.asked:
                    a.done = True
                    if len(a.new) < a.asked:
                        _stop_quiet(job, a.unit)
                say(message=progress_words(ask))
            if st in ("done", "stopped", "failed") and not res:
                ended = True
                if st == "failed":
                    msg = T.coded(f"the layout generator failed: {v.get('error') or 'no reason given'}", "generator.why.failed",
                                  why=str(v.get("error") or "no reason given"))
                    run["warnings"].append(T.coded(f"{msg}; the layouts that came are used", "generator.why.failed.used", why=str(v.get("error") or "no reason given")))
                    for a in ask:
                        if not a.done:
                            a.why = a.why or msg
                for a in ask:
                    a.done = True
                break
            limit = IDLE_S if started else LOAD_WAIT_S
            if time.time() - last > limit:
                msg = T.coded(f"the layout generator gave no layout for {round(limit)} s", "generator.why.idle", s=round(limit))
                run["warnings"].append(T.coded(f"{msg}; the layouts that came are used", "generator.why.idle.used", s=round(limit)))
                for a in ask:
                    if not a.done:
                        a.why = a.why or msg
                break
    finally:
        if not ended and any(not a.done for a in ask):
            _stop_quiet(job, None)


def progress_words(ask: list) -> str:
    """"Layout generator: 3 apartments, try 2 of 5": the apartments still sampling and the try the slowest of them is
    at (the service takes one sample of each in turn)."""
    live = [a for a in ask if not a.done] or list(ask)
    k = min(len(a.new) for a in live)
    tries = max(a.tries for a in live)
    n = len(live)
    return T.coded(f"Layout generator: {n} apartment{'s' if n != 1 else ''}, try {min(k + 1, tries)} of {tries}", "generator.msg.try",
                   n=n, k=min(k + 1, tries), tries=tries)


def _stop_quiet(job, key) -> None:
    try:
        LC.stop(job, key)
    except LC.LayoutError:
        pass


def _apply(p, sid: str, cands: dict, a: _Apt, chosen: list[dict]) -> None:
    """The chosen tries as the candidates of the group's apartments, and the `generated` block of each."""
    blk = block_of(a, chosen)
    for k, m in enumerate(a.members):
        brief = a.brief if k == 0 else _pj().apartment_brief(p, sid, m)
        cs = [candidate_of(p, sid, m, a, t, brief) for t in chosen]
        cands[m]["complying"] = cs
        cands[m]["generated"] = blk if k == 0 else dict(blk, shared_with=a.rep)
