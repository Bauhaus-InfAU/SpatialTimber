"""The fill's weighted search (T028; H351 built it, H363 changed its structural goal; IN107, IN129): the score, the
request's `search`, and the two stages in the structure worker with its stand-in engine (no torch).

1. Structural stability: the peak and the 99th percentile of the utilisation on the loaded pixels, the same two numbers
   as `evaluate.metrics` (Floor's structure score); each divided by the first complete layout's, averaged (1 is the first
   layout). The weighted total divides the shafts by the first layout's, weighs both by the slider's share and adds; the
   lowest total wins, and the slider decides between a layout with fewer shafts and a more stable one.
2. `formats.search_problems` refuses what the worker cannot use; a search has the stages fill and reloop only (the check
   through the Walls rule of H351 went with IN129).
3. The stages on a real export (T2-core, option 0) with made-up candidates: one candidate per apartment has a WC (it needs
   a shaft), the other none. At shafts 100 the search ends with no shaft; at shafts 0 the shafts are not weighed; a
   fixed apartment (out of scope or locked) keeps its interior in every stage; no wall is taken out (no thinning), and
   `search.json` says the stage, round and counts for the canvas.
4. With a made-up load that makes the WC-free candidates heavier, the slider does what it says: stability 100 keeps the
   lower load, shafts 100 the fewer shafts. The search tries more starts (the other tie rule, the slider's two ends) and
   keeps the lowest total; `starts: false` keeps only the first.

Removed with H363 (the check stage is gone): H351's demo of five layouts by metres of load-bearing wall, the checked
layouts and the kept thinning in `test_shafts_100_ends_with_no_shaft_and_shafts_0_does_not_weigh_them`, and the check's
"never worse than the first layout" in `test_the_middle_weighs_both_and_is_deterministic`.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

from stc import structure as S
from stc.structure import formats as FM

sys.path.insert(0, str(Path(__file__).parent))
import structure_fixture as SF  # noqa: E402

spec = importlib.util.spec_from_file_location("stc_structure_search_t", S.package_dir() / "search.py")
SR = importlib.util.module_from_spec(spec)
spec.loader.exec_module(SR)

# five complete layouts of one floor plan: (name, shafts, peak, p99), the first is the run's first complete layout
DEMO = [("Layout 1 (first)", 11, 3.00, 0.90), ("Layout 2", 9, 3.20, 0.95), ("Layout 3", 12, 2.70, 0.80),
        ("Layout 4", 10, 2.85, 0.86), ("Layout 5", 8, 3.50, 1.05)]


def best_of(share: int) -> str:
    ws, wst = SR.weights_of(share)
    s0, p0, q0 = DEMO[0][1], DEMO[0][2], DEMO[0][3]
    return min(DEMO, key=lambda d: SR.total_of(ws, wst, d[1], SR.stability_of(d[2], d[3], p0, q0), s0))[0]


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_stability_is_the_mean_of_peak_and_p99_each_scaled_by_the_first_layout():
    assert SR.stability_of(3.0, 0.9, 3.0, 0.9) == pytest.approx(1.0)               # the first layout scores 1
    assert SR.stability_of(2.7, 0.9, 3.0, 0.9) == pytest.approx(0.5 * (0.9 + 1.0))   # 10 % less peak: 5 % more stable
    assert SR.stability_of(3.0, 0.81, 3.0, 0.9) == pytest.approx(0.5 * (1.0 + 0.9))
    assert SR.stability_of(2.0, 0.5, 0.0, 0.0) == pytest.approx(1.25)               # a first value of 0 is taken as 1
    # the two numbers are exactly `evaluate.metrics`' max_util and p99_util (Floor's structure score reads those)
    SF._vendor()
    from stbridge import evaluate as EV
    rng = np.random.default_rng(7)
    x = np.zeros((17, 24, 24), np.uint8)
    x[:16][rng.random((16, 24, 24)) < 0.4] = 1
    real = np.zeros((22, 24, 24), np.float32)
    real[:16] = rng.random((16, 24, 24)).astype(np.float32) * 3
    m = EV.metrics(real, x)
    raw = SR.raw_of(np, real, EV.loaded(x))
    assert raw[0] == pytest.approx(m.max_util) and raw[1] == pytest.approx(m.p99_util)


def test_the_total_weighs_shafts_against_stability_and_the_slider_decides():
    assert SR.weights_of(50) == (0.5, 0.5) and SR.weights_of(100) == (1.0, 0.0) and SR.weights_of(0) == (0.0, 1.0)
    assert SR.total_of(0.5, 0.5, 11, 1.0, 11) == pytest.approx(1.0)        # the first layout scores 1
    assert SR.total_of(0.3, 0.7, 10, 0.95, 11) == pytest.approx(0.3 * 10 / 11 + 0.7 * 0.95)
    assert SR.total_of(1.0, 0.0, 3, 9.9, 0) == pytest.approx(3.0)          # a first count of 0 is taken as 1
    assert best_of(0) == "Layout 3"          # stability 100: the lowest load
    assert best_of(50) == "Layout 4"         # 50 / 50
    assert best_of(100) == "Layout 5"        # shafts 100: the fewest shafts


# ------------------------------------------------------------------------------------------------------- 2 ---

def _search_req(share=50, fixed_wc=None):
    req = SF.request(["fill", "reloop"], empty_every=5)
    ex = req["export"]
    cells = SF.unit_cells(ex)
    storeys: dict = {}
    interiors = {}
    G = FM.GRID
    for u in req["units"]:
        cs = cells[(u["storey"], u["unit"])]
        x0, y0 = min(c[0] for c in cs), min(c[1] for c in cs)
        x1, y1 = max(c[0] for c in cs) + G, max(c[1] for c in cs) + G
        ring = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
        storeys.setdefault(u["storey"], []).append({"apartment": u["apartment"], "rings": [ring]})
        room = {"key": "A", "type": "Bathroom", "name": "Bathroom", "rings": [ring]}
        wc = {"kind": "wc", "name": "Toilet", "room": "Bathroom", "box": (x0 + 0.05, y0 + 0.05, x0 + 0.6, y0 + 0.6)}
        for c in u["candidates"]:
            # "split:x" (the stand-in's first choice) has a WC, "split:y" none
            interiors[f"{u['apartment']}|{c['id']}"] = {"rooms": [room], "appliances": [wc] if c["id"] == "split:x" else []}
        if fixed_wc and u["apartment"] in fixed_wc and u["candidates"]:
            u["fixed"] = "split:x" if any(c["id"] == "split:x" for c in u["candidates"]) else u["candidates"][0]["id"]
    n = max(storeys) + 1
    req["search"] = {"shafts": share, "building": {"outline": [], "cores": [], "storeys": [storeys.get(k, []) for k in range(n)]},
                     "interiors": interiors}
    return req


def test_search_problems():
    req = _search_req()
    assert FM.request_problems(req) == []
    bad = copy.deepcopy(req)
    bad["search"]["shafts"] = 120
    assert any("search.shafts" in p for p in FM.request_problems(bad))
    bad = copy.deepcopy(req)
    bad["stages"] = ["fill", "reloop", "thin"]          # IN129: no wall comes out in Apartments
    assert any("search: needs the stages ['fill', 'reloop']" in p for p in FM.request_problems(bad))
    bad = copy.deepcopy(req)
    bad["stages"] = ["fill"]
    assert any("search: needs the stages" in p for p in FM.request_problems(bad))
    bad = copy.deepcopy(req)
    bad["search"]["interiors"] = {"no bar": {}}
    assert any("search.interiors" in p for p in FM.request_problems(bad))
    bad = copy.deepcopy(req)
    bad["search"]["rounds"] = 11
    assert any("search.rounds" in p for p in FM.request_problems(bad))


# ------------------------------------------------------------------------------------------------------- 3 ---

def run_worker(tmp: Path, req: dict, name: str) -> tuple[dict, Path]:
    d = tmp / name
    d.mkdir()
    (d / "request.json").write_text(json.dumps(req), encoding="utf-8")
    p = subprocess.run([sys.executable, str(SF.WORKER), "--request", str(d / "request.json"), "--result",
                        str(d / "result.json"), "--progress", str(d / "progress.json"), "--engine", "standin"],
                       capture_output=True, text=True, timeout=600)
    doc = json.loads((d / "result.json").read_text(encoding="utf-8")) if (d / "result.json").is_file() else None
    assert doc is not None and p.returncode == 0, (p.returncode, p.stderr[-2000:], doc)
    return doc, d


def chosen(doc) -> dict:
    return {u["apartment"]: u["chosen"] for u in doc["units"]}


def needs_a_shaft(req: dict, apt: str) -> bool:
    """Whether `apt`'s WC candidate ("split:x") needs a shaft when every other apartment has its WC-free one, counted by
    `stc.evals.shafts` as the search counts it. A WC no shaft can serve is "beyond" and costs no shaft (R4: on T2-core
    the WC of unit f2-45, the fixture's F3-16, in the corner x -0.625, y -2.5, where a shaft would stand free in the
    apartments below)."""
    s = req["search"]
    lay = {u["apartment"]: ("split:x" if u["apartment"] == apt else "split:y") for u in req["units"] if u["candidates"]}
    storeys = []
    for row in s["building"]["storeys"]:
        apts = []
        for a in row:
            it = s["interiors"].get(f"{a['apartment']}|{lay.get(a['apartment'])}")
            apts.append({"id": a["apartment"], "rings": a["rings"], "known": it is not None,
                         "rooms": (it or {}).get("rooms") or [], "appliances": (it or {}).get("appliances") or []})
        storeys.append({"apartments": apts})
    building = {"outline": s["building"]["outline"], "cores": s["building"]["cores"], "storeys": storeys}
    return SR.load_shafts().analyse(building)["count"] > 0


def test_shafts_100_ends_with_no_shaft_and_shafts_0_does_not_weigh_them(tmp_path):
    req = _search_req(100)
    doc, d = run_worker(tmp_path, req, "s100")
    assert FM.result_problems(doc) == [] and doc["stages_done"] == ["fill", "reloop"]
    assert doc["thinning"] is None and doc["measures"]["thinned"] is None       # Step 2 takes no wall out (IN129)
    s = doc["search"]
    assert s["weights"] == {"shafts": 100, "stability": 0}
    assert s["final"]["shafts"] == 0, s
    assert "checked" not in s and "check" not in s["seconds"]
    with_cands = [u["apartment"] for u in req["units"] if any(c["id"] == "split:y" for c in u["candidates"])]
    need = [a for a in with_cands if needs_a_shaft(req, a)]     # every WC that would need a shaft is left out
    assert need and all(chosen(doc)[a] == "split:y" for a in need)
    st = json.loads((d / "search.json").read_text(encoding="utf-8"))
    assert st["stage"] == "done" and st["shafts"] == 0 and st["weights"] == {"shafts": 100, "stability": 0}
    for k in ("round", "rounds", "visit", "visits", "shafts_first", "stability", "peak", "p99", "peak_first", "p99_first",
              "total", "gain", "swaps"):
        assert k in st, k
    assert not {"checked", "check_of", "bearing_m", "walls", "walls_first"} & set(st)
    # the final numbers are the result's own measures with every wall standing
    rl = doc["measures"]["relooped"]
    assert s["final"]["peak"] == pytest.approx(rl["max_util"], abs=1e-4) and s["final"]["p99"] == pytest.approx(rl["p99_util"], abs=1e-4)

    doc0, _d0 = run_worker(tmp_path, _search_req(0), "s0")
    s0 = doc0["search"]
    assert s0["weights"] == {"shafts": 0, "stability": 100}
    assert s0["first"]["shafts"] > 0 and s0["final"]["shafts"] > 0       # counted for the report, never weighed
    # the stand-in's loads are all equal: no swap pays off
    assert s0["swaps"] == 0 and s0["final"]["stability"] == pytest.approx(1.0)
    assert doc0["thinning"] is None


def test_the_middle_weighs_both_and_is_deterministic(tmp_path):
    a, _ = run_worker(tmp_path, _search_req(50), "a")
    b, _ = run_worker(tmp_path, _search_req(50), "b")
    assert chosen(a) == chosen(b) and a["search"]["final"] == b["search"]["final"]
    f, fin = a["search"]["first"], a["search"]["final"]
    assert fin["shafts"] <= f["shafts"] and fin["total"] <= f["total"]
    assert f["stability"] == pytest.approx(1.0)
    # more starts (H363): the main build, the other tie rule and the slider's ends; one is kept, the lowest total
    st = a["search"]["starts"]
    assert 2 <= len(st) <= 4 and sum(1 for x in st if x["kept"]) == 1 and st[0]["start"] == "the build with the slider's rule"
    assert next(x for x in st if x["kept"])["total"] == min(x["total"] for x in st) == fin["total"]
    one = _search_req(50)
    one["search"]["starts"] = False
    c, _ = run_worker(tmp_path, one, "c")
    assert len(c["search"]["starts"]) == 1 and c["search"]["starts"][0]["kept"]
    bad = _search_req(50)
    bad["search"]["starts"] = "yes"
    assert any("search.starts" in x for x in FM.request_problems(bad))


def test_fixed_apartments_keep_their_interior_in_every_stage(tmp_path):
    req = _search_req(100)
    fx = [u["apartment"] for u in req["units"] if len(u["candidates"]) > 1][:3]
    req = _search_req(100, fixed_wc=set(fx))
    doc, d = run_worker(tmp_path, req, "fixed")
    ch = chosen(doc)
    assert all(ch[a] == "split:x" for a in fx)
    assert doc["search"]["final"]["shafts"] >= 1            # the fixed WCs still need shafts; they count for the building
    lines = [json.loads(x) for x in (d / "live.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()] \
        if (d / "live.jsonl").is_file() else []
    assert not any(e.get("kind") == "swap" and e.get("apartment") in fx for e in lines)


# ------------------------------------------------------------------------------------------------------- 4 ---

def _worker_module():
    spec = importlib.util.spec_from_file_location("stc_structure_worker_t", SF.WORKER)
    W = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(W)
    return W


def test_the_slider_does_what_it_says(tmp_path, monkeypatch):
    """A made-up load: 0.5 on every wall and slab pixel, plus 0.01 for each placed "split:y" interior's wall pixel on the
    storey (its walls make the storey heavier). "split:x" has the WC. Stability 100 keeps the lighter split:x, shafts 100
    the WC-free split:y; each ends with the lowest value of its own goal of the three. The stability score is scaled by
    each run's own first layout, so across the runs the loads themselves (peak, p99) are compared."""
    W = _worker_module()

    def predict(self, x):
        np_ = self.b.np
        real = np_.zeros((22, *x.shape[1:]), dtype=np_.float32)
        real[:16][x[:16] > 0] = 0.5
        for k in range(self.b.n):
            chs = [self.b.E.xwall_ch(k), self.b.E.ywall_ch(k)]
            heavy = 0
            for p in self._placed_y.get(k, []):
                heavy += int(sum(x[self.b.E.xwall_ch(k) if s[0] == "x" else self.b.E.ywall_ch(k), s[1], s[2]] > 0 for s in p))
            for ch in chs + [self.b.E.slab_ch(k)] if hasattr(self.b.E, "slab_ch") else chs:
                real[ch][x[ch] > 0] += 0.01 * heavy
        return real

    out = {}
    for share in (100, 50, 0):
        req = _search_req(share)
        orig_init = W.StandIn.__init__

        def init(self, rq, bld, prog, _orig=orig_init):
            _orig(self, rq, bld, prog)
            # the wall steps of every unit's split:y candidate, per storey (used by the made-up load above)
            self._placed_y = {}
            for u in bld.units:
                for cid, steps in u["cands"]:
                    if cid == "split:y":
                        self._placed_y.setdefault(u["storey"], []).append(list(steps))
        monkeypatch.setattr(W.StandIn, "__init__", init)
        monkeypatch.setattr(W.StandIn, "predict", predict)
        doc = W.run_request(req, "standin", None, W.Progress(None))
        monkeypatch.setattr(W.StandIn, "__init__", orig_init)
        out[share] = doc["search"]["final"]
        assert doc["thinning"] is None
    load = {k: (v["peak"], v["p99"]) for k, v in out.items()}
    assert out[100]["shafts"] == min(v["shafts"] for v in out.values()), out
    assert load[0] == min(load.values()), out
    assert out[100]["shafts"] < out[0]["shafts"] and load[0] < load[100], out
