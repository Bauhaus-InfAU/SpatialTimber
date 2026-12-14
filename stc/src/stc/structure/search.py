"""Apartments' search for the layout with the best weighted score: few shafts and structural stability (T028; H351 built
it, H363 changed its structural goal; decisions IN107, IN114, IN129; the approved proposal H337 v3, section 04).

IN129 (2026-12-09): Step 2 takes no wall out. Its structural goal is structural stability, the load on the
structure with every wall standing; which walls need not carry is step Walls' (structural efficiency), which runs on its
own after Apartments. The check stage through the Walls rule that H351 built is gone.

Loaded by `worker.py` by its file path (like `formats.py`): it imports nothing from `stc`, only numpy, torch through the
engine, Patrick's `stbridge` (on the worker's path, their files unchanged) and `stc/evals/shafts.py` (numpy only, also by
its file path). It runs when the request has `search` (`formats.search_problems`); its two stages keep the request's stage
names, so the result has the same form as before:

1. build (stage `fill`): our copy of their greedy loop (`Stbridge.fill`, itself a copy of `furnish.furnish` lines 166 to
   205): one interior at a time, the one whose placement raises the stability score least by the surrogate's gradient
   (their loop uses the peak alone; the score's two numbers are scaled by the layout before the first placement, the only
   one known then); among the placements whose estimate lies within `tie` (2 %) of the best, the one after which the
   building needs the fewest shafts (at most `TIE_MAX` of them counted, those with the lowest estimate first; ties by the
   estimate). With the shafts' share at 0 no shaft is counted.
2. improve (stage `reloop`): our copy of their swap pass (`reloop.reloop_option`, order "greedy"): every apartment that has
   more than one candidate is visited once per round; every other candidate is tried with the rest fixed and predicted
   exactly in one batch; the candidate with the lowest weighted total is kept when the total falls; up to `rounds` (3)
   rounds, until a round changes nothing. The total only falls along one path.
   More starts (H363, measured on S2 of test 26-12-04: one swap at a time gets stuck, and at stability 100 the search
   ended with a higher load than at shafts 100): besides the build with the slider's rule, the build with the other
   tie rule (with or without the shafts' tie-break), and the two ends of the slider (that build improved for shafts
   only, the plain build improved for stability only); each start is improved with the slider's weights and the one
   with the lowest total is kept (put on the plan at the end). Only the first path is shown live; the others run
   quietly. `starts: false` in the request turns them off.

Structural stability of a complete layout (lower is better): with every wall standing, the surrogate's utilisation on
every loaded spot (each slab cell and wall pixel that counts, `evaluate.loaded`, as in `evaluate.metrics`); its highest
value (peak) and its 99th percentile (p99), the same two numbers as Floor's structure score (`ranking.structure_value`).
Each is divided by the same number of the run's first complete layout and the two are averaged: 1 is as stable as the
first layout, 0.95 carries 5 % less. Floor caps each part at the capacity (a utilisation up to 1 counts as 1); here no
cap: with every wall standing the p99 is often below 1 (0.5 to 1.1 measured) and a cap would hide every difference.
Ties by (peak, p99, the mean of the top 0.5 %, overloaded pixels).

The weighted total of a complete layout (IN107): shafts / shafts of the first complete layout times the shafts' share,
plus stability times the stability's share (shares in hundredths, summing to 1); the lowest total wins; the first layout
scores 1. H364 (IN132): the mixer may choose further criteria measured on each interior (`weights` names every chosen
criterion's share; `measures` gives each candidate's cost per criterion, lower is better): a layout's value of such a
criterion is the mean of its apartments' costs (those known), divided by the first complete layout's value (at least the
criterion's `floors` value, so a first layout at 0 does not make every change count without end) times its share. They
weigh in the improve stage (each swap is judged on the whole total); the build stays the stability's greedy loop with
the shafts' tie-break. The other starts' ends (shafts only, stability only) weigh no interior criterion. The shaft count is `stc.evals.shafts.analyse` of the whole building (IN114, `shafts@3`) with every candidate's
rooms and appliances as the request gives them; an apartment without a chosen interior is unknown to it.

Request `search`:
    {shafts: 0..100 (the shafts' share; the stability's share is 100 minus it), rounds?: 3, tie?: 0.02, starts?: true,
     weights?: {shafts, stability, <criterion>: 0..100} (H364: every share, summing to 100; overrides `shafts`),
     measures?: {"<apartment>|<candidate id>": {<criterion>: cost}}, floors?: {<criterion>: smallest first value},
     building: {outline: [rings], cores: [rings], storeys: [[{apartment, rings}]]} (request storey order),
     interiors: {"<apartment>|<candidate id>": {rooms: [{key, type, name, rings}], appliances: [...]}},
     params?: {...} (`stc.evals.shafts` parameters, default its DEFAULTS)}

Progress for the canvas (H352): `search.json` beside the progress file, rewritten as the search goes (`Search.tell`):
    {stage: build | improve | done, start, starts (the start in work, 1 is the one shown), round, rounds, visit, visits, shafts, shafts_first, stability (1 is the first
     layout), peak, p99, peak_first, p99_first, total, gain {shafts, stability, total} (the last kept swap, negative is
     better), swaps, weights {shafts, stability}, at}
"""
from __future__ import annotations

import importlib.util
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROUNDS = 3
TIE = 0.02
TIE_MAX = 12            # placements within the tie whose shaft count is computed in one step of the build
TOP_SHARE = 0.005       # the tie-break's top share, as their `reloop.TOP_SHARE`
P = 99                  # the percentile of the stability score, as `evaluate.metrics`' p99_util
EPS = 1e-6              # totals closer than this count as equal (then the stability tuple decides)
EVERY = 0.2             # search.json at most every 0.2 s, always on a new stage or a kept swap


def load_shafts():
    """`stc/evals/shafts.py` by its file path (numpy only), once per process."""
    mod = sys.modules.get("stc_evals_shafts")
    if mod is None:
        spec = importlib.util.spec_from_file_location("stc_evals_shafts", HERE.parent / "evals" / "shafts.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        sys.modules["stc_evals_shafts"] = mod
    return mod


def weights_of(share) -> tuple[float, float]:
    """(shafts weight, stability weight) of the shafts' share 0..100."""
    ws = max(0.0, min(100.0, float(share))) / 100.0
    return ws, 1.0 - ws


def stability_of(peak: float, p99: float, peak0: float, p990: float) -> float:
    """The stability score (module docstring): the mean of peak / first peak and p99 / first p99. A first value of 0 is
    taken as 1, so nothing is divided by 0."""
    a = peak0 if peak0 > 0 else 1.0
    b = p990 if p990 > 0 else 1.0
    return 0.5 * (peak / a + p99 / b)


def total_of(ws: float, wst: float, shafts: float, stability: float, shafts0: float) -> float:
    """The weighted total (IN107): shafts divided by the first complete layout's times its weight, plus the stability
    score (already 1 at the first layout) times its weight. A first count of 0 is taken as 1."""
    s0 = shafts0 if shafts0 > 0 else 1.0
    return ws * shafts / s0 + wst * stability


def raw_of(np, u, pres) -> tuple:
    """(peak, p99, top 0.5 % mean, overloaded pixels) of utilisation `u` (16+, H, W) on the loaded pixels `pres`."""
    vals = u[:16][pres]
    if not vals.size:
        return (0.0, 0.0, 0.0, 0.0)
    k = max(1, int(TOP_SHARE * vals.size))
    return (float(vals.max()), float(np.percentile(vals, P)), float(np.partition(vals, -k)[-k:].mean()),
            float((vals > 1.0).sum()))


class Search:
    """One search over the request's units (`worker.Building`) with one engine (`worker.Stbridge` or `StandIn`)."""

    def __init__(self, req: dict, bld, eng, prog, live, write_json):
        s = req["search"]
        self.req, self.b, self.eng, self.prog, self.live, self.write_json = req, bld, eng, prog, live, write_json
        self.np = bld.np
        self.SH = load_shafts()
        from stbridge import reloop as R
        from stbridge.evaluate import loaded
        self.R, self.loaded = R, loaded
        self.ws, self.wst = weights_of(s.get("shafts", 50))
        self.wm: dict = {}          # H364: the interior criteria's weights (hundredths)
        wts = s.get("weights")
        if isinstance(wts, dict) and wts:
            self.ws = max(0.0, float(wts.get("shafts", 0))) / 100.0
            self.wst = max(0.0, float(wts.get("stability", 0))) / 100.0
            self.wm = {k: float(v) / 100.0 for k, v in wts.items() if k not in ("shafts", "stability") and float(v) > 0}
        self.mvals = s.get("measures") or {}
        self.mfloor = {k: float(v) for k, v in (s.get("floors") or {}).items()}
        self.rounds = int(s.get("rounds", ROUNDS))
        self.multi = s.get("starts", True) is not False
        self.tie_on = None          # None: the shafts' tie-break when shafts are weighed; True / False for another start
        self.silent = False         # a quiet start: no search.json, no progress, no live lines
        self.tie = float(s.get("tie", TIE))
        self.params = s.get("params") or None
        geo = s.get("building") or {}
        self.outline, self.cores = geo.get("outline") or [], geo.get("cores") or []
        self.storeys = geo.get("storeys") or []
        self.interiors = s.get("interiors") or {}
        self.apt_of = {(u["storey"], u["unit"]): u["apartment"] for u in bld.units}
        self.memo: dict = {}
        self.shaft_ms: list = []
        self.first = None           # {layout, shafts, raw (peak, p99, top, over)}
        self.path = None if prog.path is None else Path(prog.path).with_name("search.json")
        self.state = {"stage": None, "start": 1, "starts": 1, "round": 0, "rounds": self.rounds, "visit": 0, "visits": 0, "shafts": None,
                      "shafts_first": None, "stability": None, "peak": None, "p99": None, "peak_first": None,
                      "p99_first": None, "total": None, "gain": None, "swaps": 0,
                      "weights": {"shafts": round(self.ws * 100), "stability": round(self.wst * 100),
                                  **{k: round(v * 100) for k, v in self.wm.items()}}}
        self.last_write = 0.0
        self.summary = {"weights": dict(self.state["weights"]), "rounds": 0, "swaps": 0, "tie_breaks": 0,
                        "seconds": {}, "shaft_counts": 0, "shaft_ms": 0.0}

    # ------------------------------------------------------------------------------------------- reporting --

    def tell(self, force: bool = False, **kw) -> None:
        if self.silent:
            return
        self.state.update(kw)
        now = time.monotonic()
        if self.path is None or not (force or now - self.last_write >= EVERY):
            return
        self.last_write = now
        self.write_json(self.path, dict(self.state, at=time.strftime("%Y-%m-%dT%H:%M:%S%z")))

    # ------------------------------------------------------------------------------------------------ values --

    def layout(self, run) -> dict:
        """{apartment: interior} of the run's placed interiors (fixed ones included)."""
        return {self.apt_of.get((p["storey"], p["unit"])): p["interior"] for p in run["placed"]
                if self.apt_of.get((p["storey"], p["unit"]))}

    @staticmethod
    def key(layout: dict) -> tuple:
        return tuple(sorted(layout.items()))

    def shafts(self, layout: dict) -> int:
        """The fewest shafts the whole building needs with the interiors of `layout` (apartments not in it unknown)."""
        k = self.key(layout)
        hit = self.memo.get(k)
        if hit is not None:
            return hit
        st = []
        for row in self.storeys:
            apts = []
            for a in row:
                cid = layout.get(a["apartment"])
                it = self.interiors.get(f"{a['apartment']}|{cid}") if cid is not None else None
                apts.append({"id": a["apartment"], "rings": a.get("rings") or [], "known": it is not None,
                             "rooms": (it or {}).get("rooms") or [], "appliances": (it or {}).get("appliances") or []})
            st.append({"apartments": apts})
        t = time.perf_counter()
        n = int(self.SH.analyse({"outline": self.outline, "cores": self.cores, "storeys": st}, self.params)["count"])
        self.shaft_ms.append((time.perf_counter() - t) * 1000)
        self.memo[k] = n
        return n

    def predict_many(self, xs):
        """The engine's prediction of a stack of wall maps."""
        np = self.np
        if hasattr(self.eng, "ev"):
            return self.eng.ev.predict(xs.astype(np.uint8))
        return np.stack([self.eng.predict(x) for x in xs])

    def raw(self, u, x) -> tuple:
        """(peak, p99, top, overloaded) of a layout with every wall standing (`raw_of` on `evaluate.loaded`)."""
        return raw_of(self.np, u, self.loaded(x))

    def stability(self, raw: tuple) -> float:
        f = self.first["raw"]
        return stability_of(raw[0], raw[1], f[0], f[1])

    def mvalue(self, layout: dict | None, cid: str) -> float | None:
        """A layout's value of interior criterion `cid`: the mean of its apartments' known costs (H364)."""
        got = [((self.mvals.get(f"{a}|{c}") or {}).get(cid)) for a, c in (layout or {}).items()]
        got = [g for g in got if isinstance(g, (int, float))]
        return sum(got) / len(got) if got else None

    def mterm(self, layout: dict | None, wm: dict) -> float:
        """The interior criteria's part of the total: each value over the first layout's (at least its floor) times
        its weight; an unknown value counts as the first layout's."""
        if not wm:
            return 0.0
        f = self.first.get("meas") or {}
        out = 0.0
        for cid, w in wm.items():
            v = self.mvalue(layout, cid)
            v0 = max(f.get(cid) or 0.0, self.mfloor.get(cid, 1.0), 1e-9)
            out += w * (v if v is not None else (f.get(cid) or 0.0)) / v0
        return out

    def total(self, shafts, raw: tuple, w: tuple | None = None, layout: dict | None = None) -> float:
        ws, wst = w if w is not None else (self.ws, self.wst)
        base = total_of(ws, wst, shafts if shafts is not None else 0, self.stability(raw), self.first["shafts"] or 0)
        return base + self.mterm(layout, self.wm if w is None else {})

    def set_first(self, layout: dict, shafts, raw: tuple) -> None:
        self.first = {"layout": dict(layout), "shafts": shafts, "raw": raw,
                      "meas": {cid: self.mvalue(layout, cid) for cid in self.wm}}

    def better(self, a: tuple, b: tuple) -> bool:
        """(total, raw) a clearly better than b: a lower total, or an equal total and the stability tuple better."""
        if a[0] < b[0] - EPS:
            return True
        if a[0] > b[0] + EPS:
            return False
        return self.R._better((self.stability(a[1]),) + tuple(a[1]), (self.stability(b[1]),) + tuple(b[1]))

    def values(self, shafts, raw: tuple, layout: dict | None = None) -> dict:
        """The numbers of a layout for `search.json` and the summary (H364: the interior criteria's values too)."""
        out = {"shafts": shafts, "stability": round(self.stability(raw), 4), "peak": round(raw[0], 4),
               "p99": round(raw[1], 4), "total": round(self.total(shafts, raw, layout=layout), 4)}
        if self.wm:
            out["measures"] = {cid: (None if (v := self.mvalue(layout, cid)) is None else round(v, 4)) for cid in self.wm}
        return out

    # ------------------------------------------------------------------------------------------- 1 · build --

    def build(self, run, budget) -> bool:
        """Stage 1 (module docstring); True when the budget ran out (as `Stbridge.fill`)."""
        t0 = time.perf_counter()
        self.tell(True, stage="build", visit=0, visits=len(self.b.free(run)))
        timed_out = self._build_into(run, budget)
        x = run["x"]
        u = self.predict_many(x[None])[0]
        lay = self.layout(run)
        sh = self.shafts(lay)
        raw = self.raw(u, x)
        self.set_first(lay, sh, raw)
        v = self.values(sh, raw, lay)
        self.summary["first"] = v
        self.summary["final"] = v
        self.summary["seconds"]["build"] = round(time.perf_counter() - t0, 2)
        self._counts()
        self.tell(True, shafts=sh, shafts_first=sh, stability=v["stability"], peak=v["peak"], p99=v["p99"],
                  peak_first=v["peak"], p99_first=v["p99"], total=v["total"])
        return timed_out

    def _build_into(self, run, budget) -> bool:
        if hasattr(self.eng, "ev"):
            return self._build_greedy(run, budget)
        return self._build_plain(run)

    def _tie(self) -> bool:
        return self.ws > 0 if self.tie_on is None else bool(self.tie_on)

    def _pick(self, run, ests: list, obj: float):
        """The placement to make: the lowest estimate, or with shafts weighed, among those within the tie the one
        needing the fewest shafts. `ests`: [(estimate, a, nm, ...)]; `obj` the objective's value now."""
        best = min(ests, key=lambda e: e[0])
        if not self._tie() or len(ests) < 2:
            return best
        lim = best[0] + self.tie * abs(obj + best[0])
        tied = sorted((e for e in ests if e[0] <= lim), key=lambda e: e[0])[:TIE_MAX]
        if len(tied) < 2:
            return best
        lay = self.layout(run)
        free = self._free
        scored = []
        for e in tied:
            k, uid = free[e[1]][0], free[e[1]][1]
            scored.append((self.shafts(dict(lay, **{self.apt_of[(k, uid)]: e[2]})), e[0], e))
        pick = min(scored, key=lambda s: (s[0], s[1]))[2]
        if pick is not best:
            self.summary["tie_breaks"] += 1
        return pick

    def _build_greedy(self, run, budget) -> bool:
        """`Stbridge.fill` with the stability score as its objective and `_pick` in place of the lowest estimate."""
        eng = self.eng
        np, torch, F, EV = eng.np, eng.torch_mod, eng.F, eng.EV
        x = run["x"]
        free = [(k, uid, [(nm, *F._pixels(st, k)) for nm, st in cs]) for k, uid, cs in self.b.free(run)]
        self._free = free
        total = len(free)
        self.prog.set("fill", 0, total)
        model, net, dev = eng.ev.model, eng.ev.model.model, eng.ev.model.device
        prox = F._proximity(x, model).to(dev)
        excl = torch.from_numpy(EV.excluded_cells(x)).to(dev)
        t0 = time.perf_counter()
        timed_out = False
        lv, pending, started = self.live, None, False
        scale = None                # (peak, p99) of the layout before the first placement
        while True:
            X = torch.from_numpy(x[None]).to(dev).requires_grad_(True)
            util = net(F._model_input(X, prox))[:, :16] * 85.0
            present = (X[:, :16].detach() > 0) & ~excl
            vals = util[present]
            if vals.numel():
                peak = vals.max()
                q = torch.quantile(vals, P / 100.0)
            else:
                peak = q = util.sum() * 0.0
            if scale is None:
                scale = (max(float(peak.detach()), 1e-6), max(float(q.detach()), 1e-6))
            obj = 0.5 * (peak / scale[0] + q / scale[1])
            run["trace"].append(float(peak.detach()))
            if lv.on:
                load = lv.load(util)
                if not started:
                    lv.emit("start", stage="fill", load=load)
                    started = True
                elif pending is not None:
                    lv.emit("place", **pending, load=load)
            pending = None
            if not free:
                break
            if time.perf_counter() - t0 > budget:
                timed_out = True
                break
            obj.backward()
            g = X.grad[0].cpu().numpy()
            ests = []
            for a, (k, uid, cs) in enumerate(free):
                for nm, ch, rr, cc in cs:
                    new = x[ch, rr, cc] == 0
                    ests.append((float(g[ch[new], rr[new], cc[new]].sum()), a, nm, ch, rr, cc))
            self._free = free
            s, a, nm, ch, rr, cc = self._pick(run, ests, float(obj.detach()))
            k, uid, _ = free.pop(a)
            x[ch, rr, cc] = 1
            run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": s})
            self.prog.set(done=total - len(free))
            sh = self.shafts(self.layout(run)) if self._tie() and not self.silent else None
            self.tell(visit=total - len(free), shafts=sh)
            if lv.on:
                pending = {"stage": "fill", "storey": k, "unit": uid, "apartment": self.apt_of.get((k, uid)),
                           "interior": nm, "moved": (self._moves(k, uid, nm)), "n": total - len(free), "of": total,
                           "shafts": sh}
        if timed_out:
            run["late"] = []
            for k, uid, cs in free:
                nm, ch, rr, cc = cs[0]
                x[ch, rr, cc] = 1
                run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": None})
                run["late"].append(uid)
                lv.emit("place", stage="fill", storey=k, unit=uid, apartment=self.apt_of.get((k, uid)), interior=nm,
                        moved=self._moves(k, uid, nm), n=len(run["placed"]), of=total, load=None)
            self.prog.set(done=total)
        return timed_out

    def _moves(self, k, uid, cid):
        u = next((u for u in self.b.units if u["storey"] == k and u["unit"] == uid), None)
        return (u or {}).get("moves", {}).get(cid)

    def _build_plain(self, run) -> bool:
        """Without a gradient (the stand-in engine): every placement estimated equal, so with shafts weighed the one
        needing the fewest shafts, else the candidate whose id sorts first (as `StandIn.fill`)."""
        free = [(k, uid, sorted(cs, key=lambda c: c[0])) for k, uid, cs in self.b.free(run)]
        total = len(free)
        self.prog.set("fill", 0, total)
        lv = self.live
        lv.emit("start", stage="fill", load=lv.made_up(0.25))
        n = 0
        while free:
            ests = [(0.0, a, cs[j][0], j) for a, (_k, _u, cs) in enumerate(free) for j in range(len(cs))]
            self._free = free
            if self._tie():
                e = self._pick(run, ests, 1.0)
            else:
                e = ests[0]
            k, uid, cs = free.pop(e[1])
            nm, steps = cs[e[3]]
            self.b.put(run["x"], k, steps)
            run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": None})
            n += 1
            self.prog.set(done=n)
            sh = self.shafts(self.layout(run)) if self._tie() and not self.silent else None
            self.tell(visit=n, shafts=sh)
            if lv.on:
                lv.emit("place", stage="fill", storey=k, unit=uid, apartment=self.apt_of.get((k, uid)), interior=nm,
                        moved=self._moves(k, uid, nm), n=n, of=total, load=lv.made_up(0.25 + 0.5 * n / max(1, total)),
                        shafts=sh)
        return False

    # ----------------------------------------------------------------------------------------- 2 · improve --

    def improve(self, run, budget) -> tuple[dict, bool]:
        """Stage 2 (module docstring): (summary in the form of `Stbridge.reloop`, timed out). The first path runs on
        `run` and is shown; the other starts run quietly on copies, and the best layout is put in `run` at the end."""
        t0 = time.perf_counter()
        n_starts = 4 if self.multi and self.first is not None else 1
        self.tell(True, start=1, starts=n_starts)
        built = self._copy(run) if n_starts > 1 else None
        out, timed_out, cur, cur_s = self._improve(run, budget)
        lay = self.layout(run)
        self.summary["rounds"] = out["passes"]
        if self.ws <= 0:            # not weighed while swapping: counted once for the report
            cur_s = self.shafts(lay)
        main = {"name": "the build with the slider's rule", "layout": lay, "shafts": cur_s, "raw": cur[1],
                "total": self.total(cur_s, cur[1], layout=lay)}
        tried = [main]
        if n_starts > 1 and not timed_out:
            tried += self._other_starts(built, budget - (time.perf_counter() - t0))
        best = min(tried, key=lambda d: (round(d["total"], 9), self.stability(d["raw"]), d["raw"]))
        if best is not main:
            self._adopt(run, best)
            out["changed"] = out.get("changed", 0) + sum(1 for a, c in best["layout"].items() if lay.get(a) != c)
            out["score_after"] = [round(best["total"], 4)] + [round(v, 4) for v in best["raw"]]
        self.summary["starts"] = [{"start": d["name"], **self.values(d["shafts"], d["raw"], d["layout"]), "kept": d is best} for d in tried]
        self.summary["seconds"]["improve"] = round(time.perf_counter() - t0, 2)
        self.summary["final"] = self.values(best["shafts"], best["raw"], best["layout"])
        self._counts()
        fin = self.summary["final"]
        self.tell(True, stage="done", start=n_starts, shafts=fin["shafts"], stability=fin["stability"], peak=fin["peak"],
                  p99=fin["p99"], total=fin["total"])
        out["seconds"] = round(time.perf_counter() - t0, 1)
        return out, timed_out

    def _copy(self, run) -> dict:
        return dict(run, x=run["x"].copy(), placed=[dict(p) for p in run["placed"]], trace=[])

    def _other_starts(self, built, budget) -> list:
        """The other starts (module docstring, stage 2), quietly, from `built` (a copy of the main build before it was
        improved): [{name, layout, shafts, raw, total, run}]. A start the main path already is, is left out."""
        t0 = time.perf_counter()
        keep = (self.ws, self.wst, self.tie_on, self.prog, self.live, self.silent, self.summary["swaps"], self.wm)
        main_tie = self._tie()
        self.prog, self.live, self.silent = _QuietProg(), _Quiet(), True
        out = []
        try:
            other = self.b.run()
            self.tie_on = not main_tie
            self._build_into(other, max(1.0, budget))
            tie_run, plain_run = (built, other) if main_tie else (other, built)
            w = (self.ws, self.wst)
            plans = [("the build " + ("without" if main_tie else "with") + " the shafts' tie-break", other, None)]
            for name, base, end in (("shafts only, then the slider's weights", tie_run, (1.0, 0.0)),
                                    ("stability only, then the slider's weights", plain_run, (0.0, 1.0))):
                if base is built and end == w:
                    continue            # that is the main path itself
                plans.append((name, base, None if end == w else end))
            self.state.update(starts=1 + len(plans))
            seen = {self.key(self.layout(built))}
            for i, (name, base, end) in enumerate(plans):
                left = budget - (time.perf_counter() - t0)
                if left <= 0:
                    break
                self.silent = False
                self.tell(True, start=i + 2)
                self.silent = True
                r = self._copy(base)
                if end is not None:
                    self.ws, self.wst, self.wm = end[0], end[1], {}
                    self._improve(r, left)
                    self.ws, self.wst, self.wm = keep[0], keep[1], keep[7]
                to = self._improve(r, max(1.0, budget - (time.perf_counter() - t0)))[1]
                lay = self.layout(r)
                k = self.key(lay)
                u = self.predict_many(r["x"][None])[0]
                raw = self.raw(u, r["x"])
                sh = self.shafts(lay)
                out.append({"name": name, "layout": lay, "shafts": sh, "raw": raw, "total": self.total(sh, raw, layout=lay),
                            "run": r, "same": k in seen})
                seen.add(k)
                if to:
                    break
        finally:
            self.ws, self.wst, self.tie_on, self.prog, self.live, self.silent, swaps, self.wm = keep
            self.summary["swaps"] = swaps
        return out

    def _adopt(self, run, best: dict) -> None:
        """The kept start's layout becomes `run`; the live lines show the swaps that put it on the plan."""
        lv = self.live
        src = {(p["storey"], p["unit"]): p for p in best["run"]["placed"]}
        for p in run["placed"]:
            q = src.get((p["storey"], p["unit"]))
            if q is None or q["interior"] == p["interior"]:
                continue
            if lv.on:
                lv.emit("swap", stage="reloop", storey=p["storey"], unit=p["unit"], apartment=self.apt_of.get((p["storey"], p["unit"])),
                        to=q["interior"], moved=self._moves(p["storey"], p["unit"], q["interior"]), load=None,
                        words=f"the best start: {best['name']}", **{"from": p["interior"]})
            p.update(interior=q["interior"], score=None, relooped=True)
        run["x"][...] = best["run"]["x"]

    def _improve(self, run, budget) -> tuple:
        """One path of stage 2 on `run` with the weights in force: (summary in the form of `Stbridge.reloop`, timed out,
        (total, raw) at the end, shafts at the end (the first layout's count when shafts are not weighed))."""
        np = self.np
        t0 = time.perf_counter()
        x = run["x"]

        def cands_of(p):
            return run["cand"][run["order"][p["storey"]]].get(p["unit"], [])

        items = [p for p in run["placed"] if not p.get("swapped") and len(cands_of(p)) > 1]
        u = self.predict_many(x[None])[0]
        lay = self.layout(run)
        cur_r = self.raw(u, x)
        if self.first is None:      # a request without the build stage: the layout as it stands is the first
            self.set_first(lay, self.shafts(lay), cur_r)
            self.summary["first"] = self.values(self.first["shafts"], cur_r, lay)
        cur_s = self.shafts(lay) if self.ws > 0 else self.first["shafts"]
        cur = (self.total(cur_s, cur_r, layout=lay), cur_r)
        start = cur
        total_visits = max(1, len(items) * self.rounds)
        self.prog.set("reloop", 0, total_visits, f"improving: apartment 1 of {len(items)}, round 1 of {self.rounds}")
        v = self.values(cur_s, cur_r, lay)
        self.tell(True, stage="improve", round=1, visit=0, visits=len(items), shafts=cur_s, stability=v["stability"],
                  peak=v["peak"], p99=v["p99"], total=v["total"])
        evals, passes, changed, timed_out = 1, 0, set(), False
        lv = self.live
        while passes < self.rounds and not timed_out:
            passes += 1
            moved = 0
            for i, p in enumerate(items):
                if time.perf_counter() - t0 > budget:
                    timed_out = True
                    break
                self.prog.set(done=(passes - 1) * len(items) + i,
                              message=f"improving: apartment {i + 1} of {len(items)}, round {passes} of {self.rounds}")
                self.tell(round=passes, visit=i + 1)
                k = p["storey"]
                cands = cands_of(p)
                now = dict(cands).get(p["interior"])
                if now is None:
                    continue
                apt = self.apt_of.get((k, p["unit"]))
                alts = [j for j, c in enumerate(cands) if c[0] != p["interior"]]
                xs = np.repeat(x[None], len(alts), axis=0)
                for n, j in enumerate(alts):
                    self.R._put(xs[n], k, now, 0)
                    self.R._put(xs[n], k, cands[j][1], 1)
                us = self.predict_many(xs)
                evals += len(alts)
                best = None
                for n, j in enumerate(alts):
                    r = self.raw(us[n], xs[n])
                    s = self.shafts(dict(lay, **{apt: cands[j][0]})) if self.ws > 0 else cur_s
                    sc = (self.total(s, r, layout=dict(lay, **{apt: cands[j][0]})), r, s, n, j)
                    if best is None or self.better(sc[:2], best[:2]):
                        best = sc
                if best is not None and self.better(best[:2], cur):
                    tot, r, s, n, j = best
                    self.R._put(x, k, now, 0)
                    self.R._put(x, k, cands[j][1], 1)
                    old = p["interior"]
                    p.update(interior=cands[j][0], score=None, relooped=True)
                    lay = dict(lay, **{apt: cands[j][0]})
                    gain = {"shafts": (s - cur_s) if s is not None and cur_s is not None else None,
                            "stability": round(self.stability(r) - self.stability(cur[1]), 4),
                            "total": round(tot - cur[0], 4)}
                    cur, cur_s = (tot, r), s
                    changed.add((k, p["unit"]))
                    moved += 1
                    self.summary["swaps"] += 1
                    run["trace"].append(r[0])
                    v = self.values(cur_s, r, lay)
                    self.tell(True, shafts=cur_s, stability=v["stability"], peak=v["peak"], p99=v["p99"],
                              total=v["total"], gain=gain, swaps=self.summary["swaps"])
                    if lv.on:
                        lv.emit("swap", stage="reloop", storey=k, unit=p["unit"], apartment=apt, to=cands[j][0],
                                moved=self._moves(k, p["unit"], cands[j][0]), load=lv.load(us[n]),
                                words=self.prog.message, shafts=cur_s, gain=gain, round=passes, **{"from": old})
            if not moved:
                break
        self.prog.set(done=total_visits)
        out = {"order": "weighted", "changed": len(changed), "visited": len(items), "passes": passes, "evaluations": evals,
               "seconds": round(time.perf_counter() - t0, 1), "timed_out": timed_out,
               "score_before": [round(start[0], 4)] + [round(v, 4) for v in start[1]],
               "score_after": [round(cur[0], 4)] + [round(v, 4) for v in cur[1]]}
        return out, timed_out, cur, cur_s

    def _counts(self) -> None:
        self.summary["shaft_counts"] = len(self.shaft_ms)
        self.summary["shaft_ms"] = round(sum(self.shaft_ms), 1)

    def result(self) -> dict:
        return dict(self.summary)


class _QuietProg:
    """A progress writer that writes nothing (the quiet starts are not the run shown)."""
    message = ""
    path = None

    def set(self, *a, **k):
        pass


class _Quiet:
    """A live writer that writes nothing (the quiet starts are not the run shown)."""
    on = False
    spent = 0.0

    def emit(self, *a, **k):
        pass

    def load(self, *a, **k):
        return None

    def made_up(self, *a, **k):
        return None

    def close(self):
        pass
