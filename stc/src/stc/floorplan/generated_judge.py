"""One layout of the layout generator judged as the studio's Apartments step judges it (G2's "best"), for every app.

Moved from `stc_studio.generator` (2026-12-13, the orchestrator's task: no app imports another app's code; the layout
app's worker judged its samples with `stc_studio.generator.judge_try`). Behaviour unchanged; the studio imports it from
here and keeps running it in its own process under the fill's furniture set and judge cache (`judge_try`'s `judge_of`).

- `ways(brief, result, lim)`: every conversion of one sample, the ways of `BEST_OF` (no repair, repair strict, repair
  bold; each tidied to the programme first, G5), each followed by its separate-kitchen naming where the open naming made
  an Open kitchen (way name + `SEPARATE`).
- `judge_try(brief, result, files, zones, lim)`: the best of the ways by `generated_rank.rank_key` among the plans of the
  right room count, judged by the plan rules, then with furniture when they pass: {seed, ok, why, complies, plan_rules
  (passed | rejected), failing, broken, score, rank, repair_mode, plan, seconds {convert, repair, judge, furnisher}}.
- `failing_keys(verdict)`: the reasons a judged plan does not comply, each once.

The switches of the review tool (apps/studio/tools/gen/review/judge.py) change `ALL_OPS` and `TIDY_OPS` in place and
`KITCHENS` here.
"""
from __future__ import annotations

import hashlib
import json
import time

ALL_OPS = ["spurs", "walls", "access", "wc", "grow", "extend", "swap", "livswap", "trim"]   # G6: extend the hall, swap types; G7: living swap, hall trim
TIDY_OPS = ["strips", "merge", "carve"]      # G5: before the repair, every way (`generated_repair.tidy`)
KITCHENS = "both"                            # G5: an open kitchen judged also as a separate kitchen with a door
# G2's "best": per try the best of these three conversions (name, lenient doors, repair operations, repair mode)
BEST_OF = (("none", True, None, "strict"), ("strict", True, ALL_OPS, "strict"), ("bold", True, ALL_OPS, "bold"))
SEPARATE = "+kitchen"                        # the suffix of a way's name for its separate-kitchen naming

_CACHE: dict = {}


def ways(brief: dict, result: dict, lim: dict) -> list[tuple[str, dict]]:
    """Every conversion of one sample the judge reads: [(way, `generated.convert`'s answer)] (module text)."""
    from . import generated as GN
    out = []
    for name, lenient, ops, rmode in BEST_OF:
        try:
            c = GN.convert(brief, result, repair=ops, lenient_doors=lenient, limits=lim, mode=rmode, tidy=TIDY_OPS or None,
                           kitchens=KITCHENS)
        except Exception as e:   # noqa: BLE001  (a layout the converter cannot read is a rejected try)
            c = {"ok": False, "reason": f"{type(e).__name__}: {e}"[:200]}
        out.append((name, c))
        if c.get("alt") is not None:
            out.append((name + SEPARATE, dict(c["alt"], repair=None)))
    return out


def judge_of(files):
    """The judge of `files` (`compliance.Judge`), kept for the last files seen and the master zone list as it is on disk
    (its path, size and time). The same files object as on the last call is not hashed again."""
    from . import compliance as CO
    from . import zones as Z
    zp = Z.master_path()
    try:
        st = zp.stat()
        zs = [str(zp), st.st_size, st.st_mtime_ns]
    except OSError:
        zs = [str(zp), None, None]
    if _CACHE.get("files") is files and _CACHE.get("zones") == zs:
        return _CACHE["judge"]
    k = hashlib.sha256(json.dumps([files, zs], sort_keys=True, default=str).encode("utf-8")).hexdigest()
    if _CACHE.get("key") != k:
        _CACHE.update(key=k, judge=CO.Judge(files))
    _CACHE.update(files=files, zones=zs)
    return _CACHE["judge"]


def failing_keys(v: dict) -> list[str]:
    """The reasons a judged plan does not comply, each once: each criteria line not met (its id), else "not valid" or
    "target not met", "unreadable" for a plan the checker could not read."""
    if v.get("outcome") == "unreadable":
        return ["unreadable"]
    out = []
    for x in v.get("failed") or []:
        i = str(x.get("id"))
        if i not in out:
            out.append(i)
    if v.get("valid") is False:
        out.append("not valid")
    elif v.get("target") is False:
        out.append("target not met")
    return out or ["does not comply"]


def _round(out: dict) -> dict:
    out["seconds"] = {k: round(v, 4) for k, v in out["seconds"].items()}
    return out


def judge_try(brief: dict, result: dict, files, zones, lim: dict, *, judge_of=judge_of, fset: str | None = None,
              failing=failing_keys) -> dict:
    """One sample of the service on `brief`, judged as G2's "best" (module text). `judge_of(files)` gives the
    `compliance.Judge` (default: kept here per files); `fset` the furniture set measured with (default: the one in use);
    `failing` the reasons of a verdict (the studio passes its own, the same rule)."""
    from . import generated_rank as RK
    from . import tools as TL
    fset = fset or TL.furniture_set_in_use()
    secs = {"convert": 0.0, "repair": 0.0, "judge": 0.0, "furnisher": 0.0}
    out = {"seed": str(result.get("seed")), "ok": False, "why": None, "complies": False, "plan_rules": None, "failing": [],
           "broken": [], "score": None, "rank": None, "repair_mode": None, "plan": None, "seconds": secs}
    seen, picks, whys = set(), [], []
    t = time.perf_counter()
    conv = ways(brief, result, lim)
    dt = time.perf_counter() - t
    rs = sum(((c.get("repair") or {}).get("s", 0.0) or 0.0) for _m, c in conv)
    secs["repair"] += rs
    secs["convert"] += dt - rs
    for mode, c in conv:
        if not c.get("ok"):
            whys.append(str(c.get("reason")))
            continue
        okc, why = RK.room_count(c["plan"], brief.get("apartment_type"), lim)
        if not okc:
            whys.append(why)
            continue
        key = json.dumps([c["plan"]["grid"], c["plan"]["legend"]])
        if key in seen:
            continue
        seen.add(key)
        t = time.perf_counter()
        try:
            f = TL.facts_of(brief, c["plan"], files, zones, furniture_set=fset, furnish=False)
            vv = judge_of(files).plan_rules(f) or {"outcome": "unreadable"}
        except Exception as e:   # noqa: BLE001
            vv = {"outcome": "unreadable", "error": f"{type(e).__name__}: {e}"[:200]}
        secs["judge"] += time.perf_counter() - t
        if vv.get("outcome") == "unreadable":
            whys.append("unreadable")
            continue
        fk = failing(vv) if vv.get("outcome") == "rejected" else []
        why_ = {str(x.get("id")): x.get("why") for x in vv.get("failed") or []}
        picks.append((RK.rank_key(False, fk, why_, len(picks), plan=c["plan"]), mode, c["plan"], vv.get("outcome") != "rejected", fk, why_))
    if not picks:
        out["why"] = "; ".join(dict.fromkeys(w for w in whys if w)) or "no plan"
        return _round(out)
    _k, mode, plan, passed, fk, why_ = min(picks, key=lambda x: x[0])
    complies = False
    if passed:
        t = time.perf_counter()
        try:
            ff = TL.facts_of(brief, plan, files, zones, furniture_set=fset)
            vf = judge_of(files).judge(ff)
        except Exception as e:   # noqa: BLE001  (not measured with furniture: judged by the plan rules alone)
            vf = {"outcome": "not_checked", "failed": [{"id": "unreadable", "why": f"{type(e).__name__}: {e}"[:200]}]}
        secs["furnisher"] += time.perf_counter() - t
        complies = vf.get("outcome") == "complies"
        fk = [] if complies else (failing(vf) or ["does not comply"])
        why_ = {str(x.get("id")): x.get("why") for x in vf.get("failed") or []}
    out.update(ok=True, complies=complies, plan_rules="passed" if passed else "rejected", failing=fk, broken=RK.broken(fk),
               score=RK.score(fk, why_)[0], rank=list(RK.rank_key(complies, fk, why_, 0, plan=plan)[:3]), repair_mode=mode.replace(SEPARATE, ""), plan=plan)
    return _round(out)


def why_codes(why) -> list:
    """The `why` of a try that gave no plan (`judge_try`) as sentences in two languages, [{text, code, params}]:
    `generated_rank.why_codes`. `judge_try`'s own answer is unchanged."""
    from . import generated_rank as RK
    return RK.why_codes(why)
