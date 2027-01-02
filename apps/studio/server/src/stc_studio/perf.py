"""The Numbers of the studio (decision AP16; `STEP2.md` section 4, WP1): the measures of the brief's
`measures.md` for one apartment, several, a floor or the building, aggregated by the rules of `aggregate.json`, from the
stored values of each apartment's design.

Where the numbers come from: per design one values document (`stc.floorplan.tools.measure_values`: every measure the
tools know, whatever the files tick, with the tools' stamp), labelled with the current measures file by
`tools.measure_line` in under a millisecond. The runner stores it as `jobs/J<n>/result/plans/<apt>/<k>.values.json`
(since H062); for a design measured before, or whose values are of an older tool version, the measure worker
(`worker.py`) computes it once into `cache/values/<J>_<apt>_<k>.json`, keyed by the sha256 of the brief, the plan and
the zone list the job used. A route never computes: what is missing is queued and the answer says how many designs are
`computing`; the page asks again.

Plans of the model M2 (docs/open_walls.md, P3, H120): the worker measures a design under its job's design files (the
design rules of their ticked lines, keyed by the job's criteria as well), an older plan read through the lift, and keeps
the check of the same run beside the values (`cached_check`), which the Check row reads (`overlay.design_of`); the
daylight rows note the designs with open pieces of wall or free-standing walls, whose daylight is taken room by room
until package P1b (`MODEL_NOTE`).

- `values_of(p, design) -> dict | None`: the stored values document (possibly of an older tool version while the worker
  computes it again), else None with the computation queued.
- `rows(p, sid, scope, extra=None, preview=None) -> dict`: the answer of the `performance` route. `scope`
  `{apartments: [ids]}`, `{floor: n}` (1 for the floor of the apartments F1-..) or `{building: true}`; `extra`
  `{apartment: values}` (a draft of the architect's interior edit, WP3) counts in place of the apartment's design; `preview`
  `{apartment, design}` the design previewed on the canvas (AP20).
- `write_view(p, view_dir) -> [paths]`: `numbers.md` for the orchestrator, the rows of the building and of each floor
  from stored values, nothing computed (the view's hook, WP2).
- `agent_values(p, sid)`: the values an analytics job returned for lines no tool computes (`report.json` `values`:
  `{"<design id>": {"<line id>": {value, how: "script" | "judgement", script}}}`, the protocol text is WP5's).

Design performance (H102, PERFORMANCE.md 7.1, `overlay.py`): `rows` adds per row its `issues` (worst first,
at most 50), `overlay`, `strip`; per apartment entry its briefed `type`, the `strip` value and its number of issues;
the answer's `check` row (the tools' verdict per design), `outline` (the brief's facts for every apartment of the scope),
`outline_total` and `coverage`. The route `performance_overlay` answers one row's drawing items in world metres and its
issues (S4); `numbers.md` holds the Check row and the issues of the building (S6).

Rules of a row (`aggregate.json`, one entry per measure id of the tools): a line a tool computes is aggregated over the
apartments whose design fits and gives a value; apartments without a design, with a design that does not fit (D4),
where the line does not apply, or not computed are counted apart. A line no tool computes (added in words, an id the
tools do not know) has status `no_tool`, a line whose numbers differ from the tools' own `judge` (the tools' value with
their own numbers given as a help); both offer an analytics job, and show an agent's values, aggregated only when every
apartment of the scope has one. A line a project tool serves (an agent's tool the architect added, `toolbox.py`, DP23) is
taken from that tool: its value per design (`from: "project tool"`, `version` `<name>@<v>`), aggregated by the tool's
own rule (`toolbox.tool_row`); a value of an older version shows marked stale while the new one is computed.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import threading
from pathlib import Path

from stc.floorplan import designfiles as DF
from . import jobs as J
from . import queue as Q
from . import texts as T
from . import worker as W

FORMAT = "stc-studio-performance@1"
CACHE_FORMAT = "stc-studio-values-cache@1"
AGGREGATE = Path(__file__).with_name("aggregate.json")
PREFIX = J.PREFIX
STAMP_KEY = ("perf", "stamp")
RULE_WORDS = {"sum": "sum", "mean": "mean", "mean_by_area": "mean weighted by area", "share": "share of the total",
              "lowest": "worst (lowest)", "highest": "worst (highest)", "count_per": "count per kind", "count_if": "count",
              "sum_per": "sum per kind", "share_per": "share of the total per kind", "count_items_per": "count per kind",
              "sum_per_room_type": "sum per room type", "lowest_per_room_type": "narrowest per room type"}
NUMERIC = ("sum", "mean", "mean_by_area", "share", "lowest", "highest")


class PerfError(ValueError):
    pass


# ------------------------------------------------------------------------------------------------ reading files --

_memo: dict = {}
_memo_lock = threading.Lock()


def _stat(path) -> tuple | None:
    try:
        s = os.stat(path)
    except OSError:
        return None
    return (s.st_mtime_ns, s.st_size)


def _read(path):
    """A JSON file, read once per change (mtime and size); the object is shared, never changed by a caller."""
    st = _stat(path)
    if st is None:
        return None
    k = str(path)
    with _memo_lock:
        m = _memo.get(k)
        if m and m[0] == st:
            return m[1]
    doc = Q.load(Path(path))
    if doc is not None:
        with _memo_lock:
            if len(_memo) > 4000:
                _memo.clear()
            _memo[k] = (st, doc)
    return doc


def rules() -> dict:
    """{measure id: {unit, figures, worst}} of `aggregate.json`."""
    doc = _read(AGGREGATE) or {}
    return doc.get("measures") or {}


_files_memo: dict = {}


def brief_files(p) -> tuple[dict, str]:
    """(the four files of the project's brief parsed, their stamp), parsed once per stamp."""
    from . import brief as BR
    s = BR.stamp(p)
    k = str(Path(p))
    m = _files_memo.get(k)
    if m and m[0] == s:
        return m[1], s
    files = DF.load(BR.brief_dir(p))
    _files_memo[k] = (s, files)
    return files, s


# -------------------------------------------------------------------------------------------- values of a design --

def design_files(p, design: str) -> dict:
    """The files of design `J<n>/<apt>/<k>`: the brief, the plan, the zone list and the criteria its job used (the
    criteria's ticked lines add the design rules the plan is judged by, P2 of docs/open_walls.md), its design files'
    folder and its stored values."""
    from stc.floorplan import zones as Z
    jid, apt, k = J.parse_proposal(design)
    d = J.job_dir(p, jid)
    return {"brief": J.plan_brief_path(p, design), "plan": d / "result" / "plans" / apt / f"{k}.layout.json",
            "zones": Z.find(d / "agent"), "criteria": d / "agent" / "design" / "criteria.md", "design": d / "agent" / "design",
            "stored": d / "result" / "plans" / apt / f"{k}.values.json"}


_key_memo: dict = {}


KEY_FILES = ("brief", "plan", "zones", "criteria")


def inputs_key(f: dict) -> str:
    """sha256 over the bytes of the brief, the plan, the zone list and the criteria of a design (`design_files`)."""
    st = tuple(_stat(f[n]) for n in KEY_FILES)
    k = tuple(str(f[n]) for n in KEY_FILES)
    m = _key_memo.get(k)
    if m and m[0] == st:
        return m[1]
    h = hashlib.sha256()
    for n in KEY_FILES:
        h.update(n.encode() + b"\0")
        try:
            h.update(Path(f[n]).read_bytes())
        except OSError:
            h.update(b"\0missing")
        h.update(b"\0")
    key = h.hexdigest()
    if len(_key_memo) > 4000:
        _key_memo.clear()
    _key_memo[k] = (st, key)
    return key


def cache_path(p, design: str) -> Path:
    J.parse_proposal(design)
    return Path(p) / "cache" / "values" / (design.replace("/", "_") + ".json")


def compute(p, design: str) -> dict:
    """The values document of `design` computed (on the worker) and stored in `cache/values/`, with the check of the same
    run (`check`, `verdict.check`'s answer): the plan judged under its job's design files (the design rules of their
    ticked lines; an older plan read through the lift), so the Check row shows the verdict of the tools in use now
    beside their values (`overlay.design_of`)."""
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    from . import verdict as VD
    f = design_files(p, design)
    brief = json.loads(Path(f["brief"]).read_text(encoding="utf-8"))
    plan = json.loads(Path(f["plan"]).read_text(encoding="utf-8"))
    key = inputs_key(f)
    files = VD.job_files(Path(f["design"]).parent, DF.load(f["design"]))
    zones = Z.load(f["zones"])
    rf, zl = VD.in_force(files, zones)
    r = TL.run_measure(brief, plan, zl, files=rf)
    comp = TL.compute_measures(brief, plan, r)
    vals = TL.measure_values(brief, plan, zl, run=r, comp=comp, files=rf)
    try:
        chk = VD.check(brief, plan, files, zones, r, comp)
    except Exception:   # noqa: BLE001  (the values stand without the check; the Check row reads the job's)
        chk = None
    Q.dump(cache_path(p, design), {"format": CACHE_FORMAT, "design": design, "inputs": key, "values": vals, "check": chk})
    return {"design": design, "stamp": vals["stamp"]["id"]}


def cached_check(p, design: str) -> dict | None:
    """The check kept beside the values of `design` in `cache/values/` (`compute`), or None (no cache, an older one
    without it, or a cache of other inputs)."""
    try:
        f = design_files(p, design)
        c = _read(cache_path(p, design))
    except (J.JobError, OSError, ValueError):
        return None
    if isinstance(c, dict) and c.get("design") == design and c.get("inputs") == inputs_key(f) and isinstance(c.get("check"), dict):
        return c["check"]
    return None


def worker_key(p, design: str) -> tuple:
    return ("values", str(Path(p).resolve()), design)


def tools_stamp_id(queue: bool = True) -> str | None:
    """The id of the tools' stamp in this process, or None while it is not known yet (then computed on the worker)."""
    from stc.floorplan import tools as TL
    s = TL.tools_stamp_ready()
    if s is None and queue and not W.busy(STAMP_KEY):
        W.submit(STAMP_KEY, TL.tools_stamp, W.BACKGROUND)
        s = TL.tools_stamp_ready()
    return s["id"] if s else None


_plan_memo: dict = {}


def _hall(values, plan_file: Path):
    """The values document with a hall read as a hall, also one open to the living room (`hallway.read`)."""
    from stc.floorplan import hallway as HW
    if not isinstance(values, dict):
        return values
    st, k = _stat(plan_file), str(plan_file)
    m = _plan_memo.get(k)
    if not (m and m[0] == st):
        if len(_plan_memo) > 4000:
            _plan_memo.clear()
        m = _plan_memo[k] = (st, _read(plan_file))
    return HW.read(values, m[1])


def lookup(p, design: str, stamp_id: str | None, queue: bool = True) -> dict:
    """`_lookup` with its values read by the hall rule."""
    out = _lookup(p, design, stamp_id, queue)
    return dict(out, values=_hall(out["values"], design_files(p, design)["plan"])) if out["values"] is not None else out


def _lookup(p, design: str, stamp_id: str | None, queue: bool = True) -> dict:
    """{values, where ("result" | "cache" | None), stale, computing, error} of `design`: values of the current tools
    first (the cache, then the job's result), else older ones marked stale and computed again, else queued."""
    f = design_files(p, design)
    cands = []
    c = _read(cache_path(p, design))
    if isinstance(c, dict) and c.get("design") == design and isinstance(c.get("values"), dict) and c.get("inputs") == inputs_key(f):
        cands.append(("cache", c["values"]))
    s = _read(f["stored"])
    if isinstance(s, dict) and isinstance(s.get("values"), dict):
        cands.append(("result", s))
    cur = [x for x in cands if stamp_id is None or (x[1].get("stamp") or {}).get("id") == stamp_id]
    if cur:
        return {"values": cur[0][1], "where": cur[0][0], "stale": False, "computing": False, "error": None}
    wk = worker_key(p, design)
    ws = W.state(wk)
    error = None
    if ws and ws["state"] == W.FAILED:
        error = f"the values could not be computed: {ws['error']}"
    elif not Path(f["plan"]).is_file():
        error = f"{design} has no plan"
    elif queue and not W.busy(wk) and not (ws and ws["state"] == W.DONE):
        W.submit(wk, lambda: compute(p, design), W.BACKGROUND if cands else W.NORMAL)
        if W.inline():
            return _lookup(p, design, stamp_id, queue=False)
        ws = W.state(wk)
    computing = bool(ws) and ws["state"] in (W.QUEUED, W.RUNNING)
    if cands:
        return {"values": cands[0][1], "where": cands[0][0], "stale": stamp_id is not None, "computing": computing, "error": error}
    return {"values": None, "where": None, "stale": False, "computing": computing, "error": error}


def values_of(p, design: str) -> dict | None:
    """The stored values document of `design` (possibly of an older tool version, computed again meanwhile), or None
    with its computation queued on the worker."""
    return lookup(p, design, tools_stamp_id())["values"]


def agent_values(p, sid: str | None = None) -> dict:
    """{design: {line id: {value, how, script, job}}} from the done analytics jobs of subdivision `sid` and of the
    subdivisions it was edited from (its lineage, `project.lineage`: an agent's values go along with a walls edit as the
    accepted designs do), or of none, the newest job last so its values win."""
    out: dict = {}
    lin: set | None = None
    if sid:
        try:
            from . import project as PJ
            lin = set(PJ.lineage(p, sid)) or {sid}
        except Exception:   # noqa: BLE001  (a project without the walls part: the subdivision itself)
            lin = {sid}
    for jid in J.job_ids(p):
        job = _read(J.job_dir(p, jid) / "job.json") or {}
        if job.get("kind") != "analytics" or (lin is not None and job.get("subdivision") is not None and job.get("subdivision") not in lin):
            continue
        st = Q.read_status(J.job_dir(p, jid)) or {}
        if st.get("state") != "done":
            continue
        rep = _read(J.job_dir(p, jid) / "result" / "report.json") or {}
        vals = rep.get("values") if isinstance(rep, dict) else None
        if not isinstance(vals, dict):
            continue
        for design, lines in vals.items():
            if not isinstance(lines, dict):
                continue
            for lid, v in lines.items():
                if isinstance(v, dict) and "value" in v:
                    how = v.get("how") if v.get("how") in ("script", "judgement") else "judgement"
                    out.setdefault(str(design), {})[str(lid)] = {"value": v.get("value"), "how": how,
                                                                 "script": v.get("script") if how == "script" else None, "job": jid}
    return out


# --------------------------------------------------------------------------------------------------- aggregation --

def _get(v, path: str | None):
    cur = v
    for k in (path.split(".") if path else []):
        if not isinstance(cur, dict):
            return None
        cur = cur.get(k)
    return cur


def _num(x) -> float | None:
    if isinstance(x, bool) or x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x) if math.isfinite(x) else None
    if isinstance(x, (list, tuple)):
        return float(len(x))
    return None


def _round(x):
    if isinstance(x, float):
        r = round(x, 4)
        return int(r) if r.is_integer() and abs(r) < 1e15 else r
    if isinstance(x, dict):
        return {k: _round(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_round(v) for v in x]
    return x


def _is(value, target) -> bool:
    if isinstance(target, bool):
        return isinstance(value, bool) and value is target
    return value == target


def _den(fig: dict, v, area):
    d = fig.get("den")
    return area if d == "@area" else _num(_get(v, d))


def figure_of(fig: dict, v, area) -> object:
    """The value of one figure for one apartment (its value `v` of the measure, its net floor area `area`)."""
    r = fig["rule"]
    if r in ("sum", "mean", "mean_by_area", "lowest", "highest"):
        return _num(_get(v, fig.get("of")))
    if r == "share":
        n, d = _num(_get(v, fig.get("num"))), _den(fig, v, area)
        return n / d if n is not None and d else None
    if r in ("count_per", "count_if"):
        return _get(v, fig.get("of"))
    if r in ("sum_per", "share_per"):
        obj = _get(v, fig.get("of"))
        if not isinstance(obj, dict):
            return None
        out = {k: _num(e.get(fig["field"]) if fig.get("field") and isinstance(e, dict) else e) for k, e in obj.items()}
        if r == "share_per":
            d = _den(fig, v, area)
            out = {k: (x / d if x is not None and d else None) for k, x in out.items()}
        return out
    if r == "count_items_per":
        items = _get(v, fig.get("of"))
        return [it.get(fig["field"]) for it in items if isinstance(it, dict)] if isinstance(items, list) else None
    if r == "sum_per_room_type":
        rooms, types = _get(v, fig.get("rooms")), _get(v, fig.get("types"))
        if not isinstance(rooms, dict) or not isinstance(types, dict):
            return None
        out: dict = {}
        for c, a in rooms.items():
            if _num(a) is not None and types.get(c):
                out[types[c]] = out.get(types[c], 0.0) + _num(a)
        return out
    if r == "lowest_per_room_type":
        obj = _get(v, fig.get("of")) if fig.get("of") else v
        if not isinstance(obj, dict):
            return None
        out = {}
        for e in obj.values():
            if isinstance(e, dict) and e.get(fig["type"]) and _num(e.get(fig["field"])) is not None:
                t, x = e[fig["type"]], _num(e.get(fig["field"]))
                out[t] = x if t not in out else min(out[t], x)
        return out
    raise PerfError(f"aggregate.json: unknown rule {r!r}")


def _sum_dicts(ds: list[dict]) -> dict:
    out: dict = {}
    for d in ds:
        for k, x in d.items():
            if x is not None:
                out[k] = out.get(k, 0.0) + x
    return out


def _counts(values, order=None) -> dict:
    out: dict = {}
    for x in values:
        if x is None:
            continue
        k = x if isinstance(x, str) else json.dumps(x)
        out[k] = out.get(k, 0) + 1
    first = [k for k in (order or []) if k in out]
    return {k: out[k] for k in first + sorted(k for k in out if k not in first)}


def combine(fig: dict, items: list[tuple]) -> dict:
    """One figure over the apartments `items` ([(apartment, value, area)]): {label, rule (words), value, unit} and, for
    lowest and highest, the apartment."""
    r = fig["rule"]
    per = [(a, figure_of(fig, v, ar), v, ar) for a, v, ar in items]
    out = {"label": fig.get("label"), "rule": fig.get("words") or RULE_WORDS.get(r, r), "value": None}
    xs = [(a, x) for a, x, _, _ in per if isinstance(x, (int, float)) and not isinstance(x, bool)]
    if r == "sum":
        out["value"] = sum(x for _, x in xs) if xs else None
    elif r == "mean":
        out["value"] = sum(x for _, x in xs) / len(xs) if xs else None
    elif r == "mean_by_area":
        pairs = [(x, ar) for _, x, _, ar in per if isinstance(x, float) and ar]
        tot = sum(ar for _, ar in pairs)
        out["value"] = sum(x * ar for x, ar in pairs) / tot if tot else None
    elif r == "share":
        pairs = [(_num(_get(v, fig.get("num"))), _den(fig, v, ar)) for _, _, v, ar in per]
        pairs = [(n, d) for n, d in pairs if n is not None and d is not None]
        tot = sum(d for _, d in pairs)
        out["value"] = sum(n for n, _ in pairs) / tot if tot else None
    elif r in ("lowest", "highest"):
        if xs:
            a, x = (min if r == "lowest" else max)(xs, key=lambda t: t[1])
            out["value"], out["apartment"] = x, a
    elif r == "count_per":
        out["value"] = _counts([x for _, x, _, _ in per], fig.get("order"))
    elif r == "count_if":
        if "above" in fig:
            out["value"] = sum(1 for _, x, _, _ in per if _num(x) is not None and _num(x) > fig["above"])
        else:
            out["value"] = sum(1 for _, x, _, _ in per if _is(x, fig.get("is")))
    elif r == "sum_per":
        ds = [x for _, x, _, _ in per if isinstance(x, dict)]
        out["value"] = _sum_dicts(ds) if ds else None
    elif r == "share_per":
        sums = _sum_dicts([figure_of(dict(fig, rule="sum_per"), v, ar) or {} for _, _, v, ar in per])
        tot = sum(_den(fig, v, ar) or 0.0 for _, _, v, ar in per)
        out["value"] = {k: x / tot for k, x in sums.items()} if tot else None
    elif r == "count_items_per":
        out["value"] = _counts([k for _, x, _, _ in per if isinstance(x, list) for k in x])
    elif r == "sum_per_room_type":
        out["value"] = _sum_dicts([x for _, x, _, _ in per if isinstance(x, dict)]) or None
    elif r == "lowest_per_room_type":
        low: dict = {}
        for _, x, _, _ in per:
            for t, w in (x or {}).items():
                low[t] = w if t not in low else min(low[t], w)
        out["value"] = low or None
    else:
        raise PerfError(f"aggregate.json: unknown rule {r!r}")
    out["value"] = _round(out["value"])
    if fig.get("unit") is not None:
        out["unit"] = fig["unit"]
    return out


def worst_of(spec: dict | None, items: list[tuple]) -> dict | None:
    """The apartment that does worst by `spec` ({of | num and den | rooms_min, is: lowest | highest}): {apartment, value,
    label}, None without a number."""
    if not spec:
        return None
    xs = []
    for a, v, ar in items:
        if spec.get("rooms_min"):
            ws = [_num(e.get(spec["rooms_min"])) for e in (v or {}).values() if isinstance(e, dict)] if isinstance(v, dict) else []
            ws = [w for w in ws if w is not None]
            x = min(ws) if ws else None
        elif spec.get("num"):
            n, d = _num(_get(v, spec["num"])), _den(spec, v, ar)
            x = n / d if n is not None and d else None
        else:
            x = _num(_get(v, spec.get("of")))
        if x is not None:
            xs.append((a, x))
    if not xs:
        return None
    a, x = (min if spec.get("is") == "lowest" else max)(xs, key=lambda t: t[1])
    return {"apartment": a, "value": _round(x), "label": spec.get("label")}


def aggregate(rule: dict, items: list[tuple]) -> dict:
    """{figures, value (the headline's), rule (its words), unit, worst, range} of one measure over `items`."""
    figs = [combine(f, items) for f in rule.get("figures") or []]
    head = (rule.get("figures") or [{}])[0]
    xs = [x for _, v, ar in items if (x := figure_of(head, v, ar)) is not None and isinstance(x, (int, float)) and not isinstance(x, bool)] \
        if head.get("rule") in NUMERIC else []
    return {"figures": figs, "value": figs[0]["value"] if figs else None, "rule": figs[0]["rule"] if figs else None,
            "unit": head.get("unit", rule.get("unit", "")), "worst": worst_of(rule.get("worst"), items),
            "range": [_round(min(xs)), _round(max(xs))] if xs else None}


def agent_aggregate(values: list) -> dict | None:
    """An agent's numbers for a line no tool computes, over a scope where every apartment has one: mean, sum, range."""
    xs = [_num(x) for x in values]
    if not xs or any(x is None for x in xs):
        return None
    return {"figures": [{"label": "mean", "rule": "mean", "value": _round(sum(xs) / len(xs))},
                        {"label": "sum", "rule": "sum", "value": _round(sum(xs))}],
            "value": _round(sum(xs) / len(xs)), "rule": "mean", "range": [_round(min(xs)), _round(max(xs))], "worst": None}


# --------------------------------------------------------------------------------------------------------- scope --

def floor_label(n: int) -> str:
    return T.coded(f"Floor {n}", "perf.scope.floor", n=n)


def resolve_scope(scope, apts: list[dict]) -> dict:
    """{kind, label, apartments} of a scope: {apartments: [ids]}, {floor: n} (1-based) or {building: true}."""
    ids = [a["id"] for a in apts]
    if not isinstance(scope, dict):
        raise PerfError("give the scope: {apartments: [ids]}, {floor: n} or {building: true}")
    if "apartments" in scope:
        sel = scope["apartments"]
        if not isinstance(sel, list) or not sel or not all(isinstance(x, str) for x in sel):
            raise PerfError("scope.apartments must be a list of apartment ids (at least one)")
        unknown = [x for x in sel if x not in ids]
        if unknown:
            raise PerfError(f"the subdivision has no apartment {', '.join(unknown)}")
        chosen = [x for x in ids if x in set(sel)]
        label = chosen[0] if len(chosen) == 1 else T.coded(f"{len(chosen)} apartments", "perf.scope.apartments", n=len(chosen))
        return T.beside({"kind": "apartments", "label": label, "apartments": chosen}, "label")
    if "floor" in scope:
        n = scope["floor"]
        if isinstance(n, bool) or not isinstance(n, int) or n < 1:
            raise PerfError("scope.floor must be a floor number from 1")
        chosen = [a["id"] for a in apts if a.get("floor") == n - 1]
        if not chosen:
            raise PerfError(f"the subdivision has no apartment on floor {n}")
        return T.beside({"kind": "floor", "floor": n, "label": floor_label(n), "apartments": chosen}, "label")
    if scope.get("building") is True:
        return T.beside({"kind": "building", "label": T.coded("Building", "perf.scope.building"), "apartments": ids}, "label")
    raise PerfError("give the scope: {apartments: [ids]}, {floor: n} or {building: true}")


# ---------------------------------------------------------------------------------------------------------- rows --

def _apartment_state(p, sid: str, a: dict, st_apts: dict, stamp_id, extra: dict, preview: dict | None, queue: bool) -> dict:
    """What counts for one apartment: its design (the preview, the architect's draft, else the accepted one), whether it fits,
    and its values (stored, or queued)."""
    from . import designs as DS
    from . import project as PJ
    apt = a["id"]
    out = {"apartment": apt, "floor": a.get("floor"), "design": None, "state": "no design", "fits": None, "preview": False,
           "draft": False, "stale": False, "values": None, "area": None, "why": None, "where": None}
    if apt in extra and isinstance(extra[apt], dict):
        out.update(design="draft", state="ok", fits=True, draft=True, values=extra[apt], where="draft")
    else:
        brief_now = _read(PJ.apartment_dir(p, sid, apt) / "brief.json")
        key_now = PJ.outline_key(brief_now) if isinstance(brief_now, dict) else None
        if preview and preview.get("apartment") == apt:
            pid = preview["design"]
            jid, _, k = J.parse_proposal(pid)
            key = DS.job_outline_key(p, jid, _read(J.job_dir(p, jid) / "job.json") or {}, apt, k)
            out.update(design=pid, preview=True)
        else:
            acc = (st_apts.get(apt) or {}).get("accepted") if isinstance(st_apts.get(apt), dict) else None
            if not (isinstance(acc, dict) and acc.get("proposal")):
                return out
            pid, key = acc["proposal"], acc.get("outline_key")
            out["design"] = pid
        out["fits"] = None if not key or not key_now else key == key_now
        if out["fits"] is False:
            out.update(state="not fitting", **T.why_of(T.coded(f"the outline of {apt} has changed since {pid.split('/')[0]} drew it",
                                                               "perf.why.outline_changed", apt=apt, job=pid.split("/")[0])))
            return out
        try:
            lk = lookup(p, pid, stamp_id, queue)
        except (J.JobError, OSError, ValueError) as e:
            out.update(state="failed", why=str(e))
            return out
        out.update(values=lk["values"], stale=lk["stale"], where=lk["where"])
        if lk["values"] is None:
            out.update(state="computing" if lk["computing"] else "failed", **T.why_of(lk["error"] or (T.coded("computing", "perf.why.computing") if lk["computing"] else T.coded("no values yet", "perf.why.no_values"))))
            return out
        out["state"] = "ok"
        out["computing"] = lk["computing"]
    nfa = _get((out["values"] or {}).get("values"), "net-floor-area.area_m2")
    out["area"] = _num(nfa)
    return out


def headline_of(rule: dict | None, v, area) -> object:
    figs = (rule or {}).get("figures") or []
    return _round(figure_of(figs[0], v, area)) if figs else None


def _note_parts(c: dict) -> list:
    """The parts of a row's note, each with its code."""
    parts = [T.coded(f"{c['counted']} of {c['apartments']} apartment{'s' if c['apartments'] != 1 else ''} counted", "perf.note.counted",
                     k=c["counted"], n=c["apartments"])]
    if c["without_design"]:
        parts.append(T.coded(f"{c['without_design']} without a design", "perf.note.without_design", n=c["without_design"]))
    if c["not_fitting"]:
        parts.append(T.coded(f"{c['not_fitting']} design{'s' if c['not_fitting'] != 1 else ''} do{'es' if c['not_fitting'] == 1 else ''} not fit",
                             "perf.note.not_fitting", n=c["not_fitting"]))
    if c["not_applicable"]:
        parts.append(T.coded(f"{c['not_applicable']} where the line does not apply", "perf.note.not_applicable", n=c["not_applicable"]))
    if c["not_computed"]:
        parts.append(T.coded(f"{c['not_computed']} not computed", "perf.note.not_computed", n=c["not_computed"]))
    if c["judge"]:
        parts.append(T.coded(f"{c['judge']} to judge", "perf.note.judge", n=c["judge"]))
    if c["computing"]:
        parts.append(T.coded(f"{c['computing']} computing", "perf.note.computing", n=c["computing"]))
    if c["failed"]:
        parts.append(T.coded(f"{c['failed']} failed", "perf.note.failed", n=c["failed"]))
    return parts


def _note(c: dict, more=()) -> str:
    """A row's note: its parts joined with "; " (a sentence that keeps each part's code: `note_codes`)."""
    return T.joined("; ", _note_parts(c) + list(more))


def text_codes(ans: dict) -> dict:
    """The answer of `performance` with the codes of its rows' own words beside them (the German version, merge 4): a
    figure's `label_code` and `rule_code`, the label of `worst`, `strip` and `help`, the row's `rule_code`, its
    `note_codes` (the note's parts, joined with "; ") and its target's `why_code`; per apartment of a row the
    `why_code` of its `why` (why the line has no value there: this module's own sentence, or the checker's, named by
    its pattern, `stc.text.checkwords`: "the brief lacks orientation"; there `why` names the parts as a page shows them,
    "apartment type" for the checker's apartment_type; and why a design rule does not apply stands without the words
    "not applicable", which the panel says itself, `checkwords.na_short`). The labels and the rules' words are
    aggregate.json's and this module's: each is named by its whole words (`words.exact`). In place."""
    from stc.text import checkwords as CW
    from . import words as WD
    lab = lambda d: d.update(label_code=T.message_of(WD.exact(d.get("label"), "perf.label.")))   # noqa: E731
    for r in ans.get("rows") or []:
        if not isinstance(r, dict):
            continue
        for f in list(r.get("figures") or []) + list((r.get("help") or {}).get("figures") or []):
            if isinstance(f, dict):
                lab(f)
                f["rule_code"] = T.message_of(WD.exact(f.get("rule"), "perf.rule."))
        for k in ("worst", "strip", "help"):
            if isinstance(r.get(k), dict) and r[k].get("label") is not None:
                lab(r[k])
        r["rule_code"] = T.message_of(WD.exact(r.get("rule"), "perf.rule."))
        r["note_codes"] = T.messages_of(r.get("note"))
        if isinstance(r.get("target"), dict):
            r["target"]["why_code"] = T.message_of(r["target"].get("why"))
        for e in r.get("per_apartment") or []:
            if isinstance(e, dict):
                short = CW.na_short(e.get("why")) if e.get("state") == "not applicable" else e.get("why")
                if short is not e.get("why"):      # the panel says "does not apply" itself: the reason once, without "not applicable"
                    e["why"], e["why_code"] = str(short), T.message_of(short)
                    continue
                e["why_code"] = CW.line_why_code(e.get("why"))
                e["why"] = CW.shown(e.get("why"))          # what a brief lacks: its parts by their English names
    return ans


_PHYSICAL = {"m", "m2", "m/m2", "%", "°"}
# the lines whose values for a plan with open pieces of wall or free-standing walls are taken room by room until package
# P1b of docs/open_walls.md (the values document's `model_note`): the row's note says how many designs that holds for
MODEL_NOTE_LINES = ("daylight-depth", "hall-daylight")
MODEL_NOTE = "open pieces of wall or free-standing walls: daylight taken room by room (free-standing walls cast no shadow yet)"


def _unit_key(u: str | None) -> str:
    return " ".join((u or "").split()).replace("²", "2").replace("m^2", "m2").replace(" ", "").lower()


def row_target(x: dict, unit: str | None) -> dict | None:
    """The target of a row (H093): the one the measures line `x` states now (`designfiles.target_of`), as {better,
    value, range, unit, words, text, factor, why}; `factor` turns the target into the units of the row's values (0.01
    for a target in % of a value that is a share), None with `why` when the units do not match (then it marks nothing);
    None when the line states no target."""
    t = DF.target_of(x) if x.get("file", "measures") == "measures" else None
    if not t:
        return None
    out = {k: t[k] for k in ("better", "value", "range", "unit", "words", "text")}
    tu, ru = _unit_key(t["unit"]), _unit_key(unit)
    out["factor"], out["why"] = 1, None
    if tu == "%" and ru != "%":
        if ru:
            out["factor"], out["why"] = None, T.soft(f"the target is in % but the line's value is in {unit}", "perf.target.percent", unit=unit)
        else:
            out["factor"] = 0.01
    elif tu in _PHYSICAL and ru in _PHYSICAL and tu != ru:
        out["factor"], out["why"] = None, T.soft(f"the target is in {t['unit']} but the line's value is in {unit}", "perf.target.unit",
                                                 target=t["unit"], unit=unit)
    return out


def line_row(x: dict, aps: list[dict], rule_doc: dict, agents: dict, stamp_id) -> dict:
    """One row: the ticked line `x` over the apartments `aps` (`_apartment_state`)."""
    from stc.floorplan import tools as TL
    lid = DF.label(x)
    st, why = DF.line_status(x)
    known = bool(x.get("id")) and ("measures", x["id"]) in DF.TOOL_NUMBERS
    status = "tool" if st == "tool" else ("judge" if known else "no_tool")
    rule = rule_doc.get(x["id"]) if x.get("id") else None
    counted, helps, agent_vals, per = [], [], [], []
    c = {"apartments": len(aps), "with_design": 0, "without_design": 0, "not_fitting": 0, "counted": 0, "not_applicable": 0,
         "not_computed": 0, "judge": 0, "computing": 0, "failed": 0, "stale": 0, "preview": 0, "draft": 0, "agent": 0}
    for ap in aps:
        e = {"apartment": ap["apartment"], "design": ap["design"], "state": ap["state"], "value": None, "from": None,
             "version": None, "why": ap["why"], "preview": ap["preview"], "draft": ap["draft"], "stale": ap["stale"]}
        c["with_design"] += ap["design"] is not None
        c["preview"] += ap["preview"]
        c["draft"] += ap["draft"]
        if ap["state"] == "no design":
            c["without_design"] += 1
        elif ap["state"] == "not fitting":
            c["not_fitting"] += 1
        elif ap["state"] == "computing":
            c["computing"] += 1
        elif ap["state"] == "failed":
            c["failed"] += 1
        else:
            vals = ap["values"]
            where, v = TL.measure_line(vals, x)
            item = (ap["apartment"], v, ap["area"])
            if where == "measures":
                e.update(state="ok", value=headline_of(rule, v, ap["area"]), **{"from": "tool"},
                         version=(vals.get("stamp") or {}).get("id"))
                counted.append(item)
                c["counted"] += 1
                c["stale"] += ap["stale"]
            elif where == "not_applicable":
                e.update(state="not applicable", why=v)
                c["not_applicable"] += 1
            elif where == "not_computed":
                e.update(state="not computed", why=v)
                c["not_computed"] += 1
            else:
                e.update(state="judge", why=v.get("why"))
                c["judge"] += 1
                if v.get("tool_value") is not None:
                    helps.append((ap["apartment"], v["tool_value"], ap["area"]))
                    e["tool_value"] = headline_of(rule, v["tool_value"], ap["area"])
            if where != "measures":
                av = (agents.get(ap["design"]) or {}).get(lid) if ap["design"] else None
                if av is not None:
                    e.update(value=_round(av["value"]), **{"from": "agent"}, version=av["job"], how=av["how"], job=av["job"])
                    if av.get("script"):
                        e["script"] = av["script"]
                    agent_vals.append(av["value"])
                    c["agent"] += 1
        per.append(e)
    from . import perfunits as PU
    row = {"id": lid, "title": PU.shown_title(lid, x.get("title")), "text": PU.shown_text(lid, x.get("sentence") or x.get("text")), "section": x.get("section"), "status": status, "why": why,
           "unit": (rule or {}).get("unit", ""), "rule": None, "value": None, "figures": [], "worst": None, "range": None,
           "from": None, "per_apartment": per, "counts": c, "note": _note(c)}
    if status == "tool" and rule and counted:
        row.update(aggregate(rule, counted), **{"from": "tool"})
    elif status == "tool" and rule:
        f0 = (rule.get("figures") or [{}])[0]
        row.update(rule=f0.get("words") or RULE_WORDS.get(f0.get("rule"), f0.get("rule")), unit=f0.get("unit", rule.get("unit", "")))
    elif status == "tool" and not rule:
        row.update(status="no_tool", why="aggregate.json has no rule for this line")
    if status != "tool":
        row["no_tool"] = "No tool computes this line"
        row["no_tool_code"] = T.message_of(T.coded(row["no_tool"], "perf.no_tool"))
        if rule and helps:
            row["help"] = dict(aggregate(rule, helps), label="the tools' value with their own numbers")
        if c["agent"] and c["agent"] == c["apartments"]:     # every apartment of the scope has an agent's number
            agg = agent_aggregate(agent_vals)
            if agg:
                row.update(agg, **{"from": "agent"})
    if lid in MODEL_NOTE_LINES:
        n = sum(1 for ap in aps if ap["state"] == "ok" and isinstance(ap.get("values"), dict) and ap["values"].get("model_note"))
        if n:
            row["note"] = _note(c, [T.coded(f"{n} design{'' if n == 1 else 's'} with {MODEL_NOTE}", "perf.note.model", n=n)])
    row["target"] = row_target(x, row.get("unit"))
    return row


def rows(p, sid: str, scope, extra: dict | None = None, preview: dict | None = None, queue: bool = True) -> dict:
    """The answer of the `performance` route for subdivision `sid` (see the module's docstring)."""
    from . import designs as DS
    from . import project as PJ
    p = Path(p)
    apts = PJ.apartments(p, sid)
    sc = resolve_scope(scope, apts)
    if preview is not None:
        if not (isinstance(preview, dict) and isinstance(preview.get("apartment"), str) and isinstance(preview.get("design"), str)):
            raise PerfError("preview must be {apartment, design}")
        jid, apt, _ = J.parse_proposal(preview["design"])
        if apt != preview["apartment"]:
            raise PerfError(f"{preview['design']} is a design of {apt}, not of {preview['apartment']}")
    extra = dict(extra or {})
    files, bstamp = brief_files(p)
    stamp_id = tools_stamp_id(queue)
    st_apts = DS.read_state(p, sid).get("apartments") or {}
    by_id = {a["id"]: a for a in apts}
    aps = [_apartment_state(p, sid, by_id[a], st_apts, stamp_id, extra, preview, queue) for a in sc["apartments"]]
    rd = rules()
    agents = agent_values(p, sid)
    served = served_lines(p)
    out_rows = []
    for x in DF.ticked(files, "measures"):
        r = _tool_row(p, x, aps, served[DF.label(x)], queue) if DF.label(x) in served else line_row(x, aps, rd, agents, stamp_id)
        if "target" not in r:
            r["target"] = row_target(x, r.get("unit"))
        out_rows.append(r)
    floors: dict = {}
    for a in apts:
        floors[a.get("floor", 0)] = floors.get(a.get("floor", 0), 0) + 1
    ans = {"format": FORMAT, "subdivision": sid, "scope": sc, "rows": out_rows,
           "computing": sum(1 for ap in aps if ap["state"] == "computing" or ap.get("computing")) + (stamp_id is None and queue),
           "stale": sum(1 for ap in aps if ap["stale"]), "stamp": bstamp, "tools": stamp_id,
           "floors": [T.beside({"floor": f + 1, "label": floor_label(f + 1), "apartments": n}, "label") for f, n in sorted(floors.items())],
           "apartments": [{k: ap[k] for k in ("apartment", "floor", "design", "state", "fits", "preview", "draft", "stale", "why", "area")}
                          for ap in aps],
           "missing_measures": "measures.md" in (files.get("missing") or [])}
    from . import overlay as OV
    out = text_codes(OV.decorate(p, sid, ans, aps, files))
    out["rows"].append(_shafts_row(p, sid, sc, queue))
    return out


def _shafts_row(p, sid: str, sc: dict, queue: bool = True) -> dict:
    """The Shafts line (H312, R48): a building measure of its own (`shafts.row`), after the brief's lines; when the
    analysis fails, the row says so with the reason (never a number)."""
    from . import shafts as SHF
    try:
        return SHF.row(p, sid, sc, queue)
    except Exception as e:   # noqa: BLE001
        return SHF.failed_row(sc, f"{type(e).__name__}: {e}")


def served_lines(p) -> dict:
    """{line id: the project tool serving it} (WP5's toolbox part; {} without it)."""
    try:
        from . import toolbox as TB
    except ImportError:
        return {}
    try:
        return TB.served_lines(p)
    except Exception:   # noqa: BLE001  (the Numbers must not fail on the toolbox part)
        return {}


def _tool_row(p, x: dict, aps: list[dict], tool: dict, queue: bool) -> dict:
    from . import toolbox as TB
    return TB.tool_row(p, x, aps, tool, queue)


# ---------------------------------------------------------------------------------------------- orchestrator view --

def fmt(v, unit: str = "") -> str:
    """A figure's value in a few words (numbers.md)."""
    u = f" {unit}" if unit else ""
    if v is None:
        return "no value"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (int, float)):
        return f"{v:g}{u}"
    if isinstance(v, dict):
        return ", ".join(f"{k} {fmt(x)}" for k, x in v.items()) + (u if v else "") if v else "none"
    if isinstance(v, list):
        return ", ".join(fmt(x) for x in v)
    return str(v)


def _row_line(r: dict) -> str:
    if r["status"] != "tool" and r.get("from") != "agent":
        val = f"no tool computes this line ({r['why'] or 'judge it yourself'})"
    else:
        figs = r.get("figures") or []
        val = "; ".join(f"{f.get('label') or f.get('rule')} {fmt(f.get('value'), f.get('unit', r.get('unit', '')))}" for f in figs) or "no value"
        if r.get("from") == "agent":
            val += " (computed by an agent)"
        elif r.get("from") == "project tool":
            val += f" (the project's tool {r.get('tool')})"
    worst = r.get("worst")
    w = f"{worst['apartment']} ({fmt(worst['value'])})" if worst else ""
    return f"| {r['title']} | {val} | {r.get('rule') or ''} | {w} | {r['note']} |"


def view_text(p) -> str:
    """`numbers.md`: the rows of the building and of each floor of the current subdivision, from stored values only."""
    from . import project as PJ
    p = Path(p)
    sid = PJ.current(p)
    head = ("# Numbers\n\nWritten by the studio before every turn from the stored values of the accepted designs (AP16); "
            "nothing is computed for it, so a design measured before the Numbers existed may be missing until the architect opens the "
            "Numbers panel. One row per ticked line of `brief/measures.md`; the rule says how the apartments are summed up.\n")
    if not sid:
        return head + "\nNo subdivision is chosen yet.\n"
    try:
        apts = PJ.apartments(p, sid)
    except Exception as e:   # noqa: BLE001
        return head + f"\n(the apartments of {sid} could not be read: {e})\n"
    scopes = [{"building": True}] + [{"floor": f + 1} for f in sorted({a.get("floor", 0) for a in apts})]
    out = [head, f"Subdivision {sid}.\n"]
    for sc in scopes:
        try:
            ans = rows(p, sid, sc, queue=False)
        except Exception as e:   # noqa: BLE001
            out.append(f"\n## {sc}\n\n(could not be computed: {e})\n")
            continue
        s = ans["scope"]
        out.append(f"\n## {s['label']} ({len(s['apartments'])} apartments)\n")
        out.append("| Line | Value | Rule | Worst | Counted |\n|---|---|---|---|---|")
        if ans.get("check"):
            out.append(_check_line(ans["check"]))
        out += [_row_line(r) for r in ans["rows"]]
        if s["kind"] == "building":
            from . import overlay as OV
            iss = OV.issue_lines(ans)
            if iss:
                out.append("\n### Issues\n\nPer line the issues of the counted designs, worst first, each room as the canvas names it "
                           "(the architect may select them on the canvas and write \"fix these\").\n")
                out += iss
    return "\n".join(out) + "\n"


def _check_line(c: dict) -> str:
    """The Check row of `numbers.md`: the tools' verdict per design (PERFORMANCE.md 1.2)."""
    n = c["counts"]
    bad = [e["apartment"] for e in c["per_apartment"] if e.get("valid") is False]
    val = f"{n['valid']} of {n['counted']} valid" + (f"; not valid: {', '.join(bad)}" if bad else "")
    parts = [f"{n['counted']} of {n['apartments']} apartments judged"]
    if n["without_design"]:
        parts.append(f"{n['without_design']} without a design")
    for k, w in (("not_fitting", "do not fit"), ("computing", "computing"), ("failed", "failed"), ("not_judged", "not judged")):
        if n[k]:
            parts.append(f"{n[k]} {w}")
    return f"| {c['title']} | {val} | the tools' check per design | {', '.join(bad)} | {'; '.join(parts)} |"


def write_view(p, view_dir) -> list[str]:
    """Write `numbers.md` into the orchestrator's view folder; returns the paths written (relative to it)."""
    f = Path(view_dir) / "numbers.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    data = view_text(p).encode("utf-8")
    if not (f.is_file() and f.read_bytes() == data):
        tmp = f.with_name(f.name + f".{os.getpid()}.tmp")
        tmp.write_bytes(data)
        os.replace(tmp, f)
    return ["numbers.md"]


# -------------------------------------------------------------------------------------------------------- routes --

def _draft_values(p, sid: str, apt) -> dict | None:
    """The architect's draft of an interior edit of `apt` (WP3's `edits.draft_values`), when that part is in."""
    try:
        from . import edits as ED
    except ImportError:
        return None
    fn = getattr(ED, "draft_values", None)
    return fn(p, sid, apt) if callable(fn) else None


def _performance(query, body):
    from . import project as PJ
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or PJ.current(p)
    if not sid:
        raise PerfError("the project has no subdivision yet")
    extra = {}
    if body.get("draft"):
        if not isinstance(body["draft"], str):
            raise PerfError("draft must be an apartment id")
        dv = _draft_values(p, sid, body["draft"])
        if isinstance(dv, dict):
            extra[body["draft"]] = dv
    return 200, rows(p, sid, body.get("scope"), extra=extra, preview=body.get("preview"))


# ------------------------------------------------------------------- the criteria met by the interiors in use --

CRITERIA_MET_FORMAT = "stc-criteria-met@1"
JUDGED = ("met", "not met")


def criteria_counts(checks: list) -> dict:
    """{id: {met, of}} of the criteria lines over the checks given (one per interior in use; None for an interior
    without a check): `of` the interiors whose check judged the line (met or not met), `met` those it met. A line the
    check found not applicable, or could not judge, counts in neither."""
    out: dict = {}
    for c in checks:
        if not isinstance(c, dict):
            continue
        for ln in c.get("lines") or []:
            if not isinstance(ln, dict) or ln.get("file") != "criteria" or not isinstance(ln.get("id"), str):
                continue
            e = out.setdefault(ln["id"], {"met": 0, "of": 0})
            if ln.get("covered") and ln.get("verdict") in JUDGED:
                e["of"] += 1
                e["met"] += ln["verdict"] == "met"
    return out


def criteria_met(p, sid: str) -> dict:
    """The answer of `criteria_met` (H294; the brief's criteria rows say "n of m interiors meet it"): over the
    interiors in use in subdivision `sid` (an apartment's accepted design that still fits its outline), each one's
    check (the one kept beside values measured again by the tools in use now, `cached_check`, else its job's), counted
    per criteria line. `in_use` the interiors in use, `counted` those with a check."""
    from . import designs as DS
    from . import project as PJ
    p = Path(p)
    apts = PJ.apartments(p, sid)
    st_apts = DS.read_state(p, sid).get("apartments") or {}
    checks, used = [], 0
    for a in apts:
        acc = (st_apts.get(a["id"]) or {}).get("accepted") if isinstance(st_apts.get(a["id"]), dict) else None
        if not (isinstance(acc, dict) and acc.get("proposal")):
            continue
        brief_now = _read(PJ.apartment_dir(p, sid, a["id"]) / "brief.json")
        key_now = PJ.outline_key(brief_now) if isinstance(brief_now, dict) else None
        if acc.get("outline_key") and key_now and acc["outline_key"] != key_now:
            continue   # the outline changed since: the interior is no longer in use
        used += 1
        pid = acc["proposal"]
        chk = cached_check(p, pid)
        if chk is None:
            try:
                chk = _read(J.plan_path(p, pid, "check"))
            except (J.JobError, OSError, ValueError):
                chk = None
        checks.append(chk if isinstance(chk, dict) else None)
    return {"format": CRITERIA_MET_FORMAT, "subdivision": sid, "in_use": used, "counted": sum(1 for c in checks if c),
            "lines": criteria_counts(checks)}


def _criteria_met(query, body):
    """POST criteria_met {folder, subdivision?}: per criteria line how many interiors in use meet it."""
    from . import project as PJ
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or PJ.current(p)
    if not sid:
        raise PerfError("the project has no subdivision yet")
    return 200, criteria_met(p, sid)


def init(home) -> None:
    """At the server's start: the tools' stamp computed on the worker, so the first answer can tell older values."""
    try:
        from stc.floorplan import tools as TL
        if TL.tools_stamp_ready() is None and not W.busy(STAMP_KEY) and not W.inline():
            W.submit(STAMP_KEY, TL.tools_stamp, W.BACKGROUND)
    except Exception:   # noqa: BLE001  (the Numbers then compute the stamp on their first request)
        pass


def _performance_overlay(query, body):
    """POST performance_overlay {folder, subdivision?, line, scope, preview?, draft?} (PERFORMANCE.md 7.1 S4)."""
    from . import overlay as OV
    from . import project as PJ
    body = body or {}
    p = J._project(body)
    sid = body.get("subdivision") or PJ.current(p)
    if not sid:
        raise PerfError("the project has no subdivision yet")
    if body.get("line") == "shafts":
        from . import shafts as SHF
        return 200, SHF.overlay(p, sid, resolve_scope(body.get("scope"), PJ.apartments(p, sid)))
    try:
        return 200, OV.overlay(p, sid, body.get("line"), body.get("scope"), preview=body.get("preview"), draft=body.get("draft"))
    except OV.OverlayError as e:
        raise PerfError(str(e)) from None


ROUTES = {("POST", PREFIX + "performance"): _performance,
          ("POST", PREFIX + "performance_overlay"): _performance_overlay,
          ("POST", PREFIX + "criteria_met"): _criteria_met}
