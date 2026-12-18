"""Furnishable with the stretched count, as ONE call for every tool that ranks floor-plan options (2026-12-18).

Furnishable asks of every apartment of an option whether it can be given an interior. The archive answers first
(`option_scores.furnishable`: an interior of the apartment's own shape, "yes"; one of its outline and type only,
"maybe"; "none"). The stretched count then asks, for the apartments the archive has nothing for, whether an archive
interior of another size can be stretched onto the apartment (`stretch_match.stretch_matches`, the one shared stretch:
by whole bands, or by whole bands and one step or notch). Such an apartment counts like a "maybe". The Design Studio's
Floor step counted this way since IN116; the Apartment Mix ranked on the archive alone. Since the project lead's
decision of 2026-12-18 both ask this module, so one option has one Furnishable in both tools.

- `furnishable_options(option_briefs, ...)`: THE call. For the options of one export of the Apartment Mix engine
  (`option_scores.option_briefs(doc)`) and the archive at `home`: per option the furnishable answer with the stretched
  count in it (`options`, what `apply_count` gives) and per apartment its verdict (`apartments`, `apartment_rows`).
  `option_scores.scores` (the Apartment Mix's call) and the Design Studio's `ranking.scores` both call it.
- `count_options(option_briefs, src)`: the count alone. Each distinct target (outline, type, side kinds) is asked once
  across all options ("is there any", stop 1) and its verdict is kept in the process (`COUNTS`, `SIGS`, `WHYS`).
- `verdict(rows)`: the count of one target from the rows of the stretch. `count_targets(job)`: the count of several
  targets, in this process or in a pool process.
- `apply_count(furn, apts, got)`: the archive's answer of one option with its count.
- `source(home, files, ...)`: where the count reads from when the caller has nothing of its own: the stretch index
  saved under `<home>/scratch/stretch_index/` (its groups, loaded by key as they are needed), built on a thread when
  it is missing and the caller says so (`build`), and the limits of `files`. The Design Studio gives its own source instead (its kept index, its
  limits under the project's files and checks, its pool of processes): `source=` of `furnishable_options`.
- `limits_of(files, own)`: the criteria step, the numbers the stretch's fast check tests. `index_key(home, files)`:
  the key of the index (archive state, tools stamp, furniture set, zone key).

Without a count (the index is being built, the count did not end within `wait_s`, the count raised) the archive's
answer stands and says so (`stretched` {ready False, why}; `option_scores.why_code` gives the sentence's code).
Nothing pending is ever counted as complying: a stretched apartment counts half, as a "maybe" does.

This module is not one of the three files of the tools stamp, and it reads the stamp only for the index's key.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from pathlib import Path

from . import option_scores as OS
from . import stretch_index as SI
from . import stretch_match as SM

STRETCHED = ("certain", "furniture pending", "pending")      # the count's verdicts with a row
KEPT = 20_000                                                # the brief keys and reasons kept at most
BUILDING = "the stretch index is being built"                # why a source is not ready
NOT_BUILT = "no stretch index of this archive state yet"     # the same, when nothing builds it here
THREAD = "floor stretched count"                             # the name of the count's thread (`wait_s`)

_LOCK = threading.RLock()
COUNTS: dict = {}           # (own key, index key, target sig, type) -> "certain" | "furniture pending" | "pending" | "none"
SIGS: dict = {}             # (own key, index key, option_scores.brief_key) -> the count key above, None: no shape
WHYS: dict = {}             # the count key -> the reasons of the stretch at stop 1 ({reason: count})
_LIM: dict = {}             # own key -> limits
_JUDGE: dict = {}           # the judge of the last files
_BUILD: dict = {}           # index key -> {"thread", "error"}


# ---------------------------------------------------------------------------------------- one target's count --

def verdict(ms) -> str:
    """The count of one target from its rows: "certain" or "furniture pending" when a whole-band row's plan rules are
    known, "pending" when there are only rows with more to find out (a width, a check, or a step or notch row: its
    edited room is always pending), "none" without a row. So an apartment only a step or notch row can fill counts as
    a "maybe", as one with only a pending whole-band row does."""
    whole = [m for m in ms if not m.get("local")]
    if any("width" not in m["pending"] and not any(x.startswith(("check:", "not checked yet:")) for x in m["pending"]) for m in whole):
        return "certain" if any(m["certainty"] == "certain" for m in whole) else "furniture pending"
    return "pending" if ms else "none"


def count_targets(job) -> list:
    """The count of several targets, in this process or in a pool process. job = (the index: its groups folder, or the
    whole index; limits; [(id, type, brief, stop)]), each with stop 1. Returns [(id, the target's sig or None when the
    brief has no shape, verdict, the stretch's reasons)]: the shape is worked out here, not by the caller. The same
    call as a fill's lists (`stretch_matches`); with stop 1 the step and notch part runs only for a target without a
    whole-band row and returns at its first row."""
    gd, lim, items = job
    whole = gd if isinstance(gd, dict) else None
    out = []
    for tid, ty, brief, stop in items:
        tc = SI.target_ctx(brief)
        if tc is None:
            out.append((tid, None, "none", {"unreadable": 1}))
            continue
        ms, why = SM.stretch_matches(whole, lim, brief, ty, lim["pool"], tc=tc, stop=stop, groups=None if whole is not None else gd)
        out.append((tid, tc["sig"], verdict(ms), dict(why)))
    return out


# ------------------------------------------------------------------------------------------------ the criteria --

def _judge(files):
    """The judge of `files` (`compliance.Judge`), kept for the last files and the zone list as it is on disk."""
    from . import compliance as CO
    from . import zones as Z
    zp = Z.master_path()
    try:
        st = zp.stat()
        zs = [str(zp), st.st_size, st.st_mtime_ns]
    except OSError:
        zs = [str(zp), None, None]
    k = hashlib.sha256(json.dumps([files, zs], sort_keys=True, default=str).encode("utf-8")).hexdigest()
    with _LOCK:
        if _JUDGE.get("key") != k:
            _JUDGE.update(key=k, judge=CO.Judge(files))
        return _JUDGE["judge"]


def limits_of(files, own: dict, *, judge=None, judge_of=None) -> dict:
    """The criteria step: {own_key, pool (the interiors that comply on their own shape, `own`: `own_shape.own_shape` of
    `files`), the numbers the fast check tests, unknown_checks, not_checked}; kept per own-shape key. The numbers are
    read from the rule set the judge of `files` compiles (`judge`: that judge when the caller keeps one; `judge_of`: a
    function from the files to it, asked only when the limits are not kept), so a stretched match and an archive
    interior are judged under one rule-set key."""
    from . import designfiles as DF
    from . import linestate as LS
    from . import own_shape as OW
    from . import tools as TL
    key = own.get("key")
    with _LOCK:
        if key and key in _LIM:
            return _LIM[key]
    t0 = time.time()
    J = judge if judge is not None else judge_of(files) if judge_of is not None else _judge(files)
    fset = TL.furniture_set_in_use()
    rs, _ = J.ruleset(TL.RULESET, fset)
    inforce = set(rs.get("valid") or []) | set(rs.get("gate") or [])
    by = {r["rule"]: r for r in rs["rules"]}

    def par(rule):
        r = by.get(rule)
        return None if r is None or rule not in inforce else r.get("param")
    furn = None
    if "D1a" in inforce:
        for leaf in by["D1a"].get("all") or []:
            if leaf.get("measure", "").endswith(".score"):
                furn = leaf.get("param")
    lim = {"own_key": key, "pool": {i for i, o in (own.get("interiors") or {}).items() if o.get("outcome") in OW.OWN_KEEP},
           "ruleset": rs.get("ruleset"), "in_force": sorted(inforce),
           "min_area": (par("R2") or {}).get("by_room_type") if par("R2") else None,
           "min_width": (par("R3") or {}).get("by_room_type") if par("R3") else None,
           "max_corners": par("R4'"), "max_aspect": par("R6"),
           "aspect_types": tuple((by.get("R6") or {}).get("applies_to", {}).get("room_types") or ()),
           "min_facade": par("R7"), "facade_types": tuple((by.get("R7") or {}).get("applies_to", {}).get("room_types") or ()),
           "hall_facade_max": (by.get("HALLF") or {}).get("args", {}).get("max_grids", 0) if "HALLF" in inforce else None,
           "bedl": "BEDL" in inforce, "furniture_min": furn, "f60": "F60" in inforce, "max_areas": None}
    ticked = DF.ticked(files, "criteria")
    if "max-room-area" in {x["id"] for x in ticked}:
        mx = TL.max_areas(files)
        lim["max_areas"] = {t: TL.max_area_of(t, TL.PANEL_M, mx) for t in TL.MAX_AREA}
    lim["unknown_checks"] = sorted({x.get("id") for x, _c, _v in J.pchecks})
    lim["not_checked"] = sorted({x.get("id") for x in ticked if LS.line_state(x)["state"] == "none"})
    lim["seconds"] = round(time.time() - t0, 3)
    with _LOCK:
        if key:
            if len(_LIM) > 16:
                _LIM.clear()
            _LIM[key] = lim
    return lim


def pool_limits(lim: dict) -> dict:
    """The limits as a count job carries them (without the list of the lines in force, which the fast check does not read)."""
    return {k: v for k, v in lim.items() if k not in ("in_force",)}


# --------------------------------------------------------------------------------------------------- the index --

def index_key(home=None, files=None, *, state: str | None = None, judge=None) -> str:
    """The stretch index's key for the archive at `home` and `files` (default the master's): archive state, tools
    stamp, furniture set, the zone key the facts are stored under."""
    from . import own_shape as OW
    from . import tools as TL
    home = Path(home) if home is not None else OW.archive_home()
    fset = TL.furniture_set_in_use()
    stamp = TL.tools_stamp(fset)["id"]
    J = _judge(OS.master_files() if files is None else files) if judge is None else judge
    return SI.index_key(state or OW.archive_state(home), stamp, fset, J.store_zkey)


def _build(home: Path, key: str, zkey: str, state: str, store) -> None:
    """Build the index of `key` into `<home>/scratch/stretch_index/` (or write the groups of one kept without them)."""
    from . import own_shape as OW
    from . import tools as TL
    rec = _BUILD[key]
    try:
        f = SI.index_path(home, key)
        if not f.is_file():
            fset = TL.furniture_set_in_use()
            SI.build_to(str(f), str(home), str(store if store is not None else OW.store_path(home)), TL.tools_stamp(fset)["id"],
                        fset, zkey, state)
        elif not (SI.groups_dir(f) / "groups.pkl").is_file():
            ix = SI.load(f)
            if ix is None:
                raise RuntimeError(f"the stretch index {f.name} cannot be read")
            SI.save(ix, f)
        rec["error"] = None
    except Exception as e:   # noqa: BLE001  (no index: the count stays "not ready", and says why)
        rec["error"] = f"{type(e).__name__}: {e}"[:300]


def source(home=None, files=None, zones=None, *, store=None, own: dict | None = None, state: str | None = None,
           build: bool = False, wait: bool = False) -> dict:
    """Where the count reads from, for a caller without an index of its own: {ready True, lim (`limits_of`), ixkey,
    groups (the groups folder of the saved index)} or {ready False, why, ixkey}. The index is the one saved under
    `<home>/scratch/stretch_index/` for the archive's state, the tools stamp, the furniture set and the zone key of
    `files` (the file the Design Studio writes and reads for the same archive). When it is missing the answer is not
    ready; with `build` it is then built on a thread of this process, once per key (some 20 s for 1,800 interiors;
    `wait`: built before the answer). Without `build` nothing is written. `own`: `own_shape.own_shape` of `files` when
    the caller has it."""
    from . import own_shape as OW
    home = Path(home) if home is not None else OW.archive_home()
    files = OS.master_files() if files is None else files
    J = _judge(files)
    state = state or OW.archive_state(home)
    key = index_key(home, files, state=state, judge=J)
    gd = SI.groups_dir(SI.index_path(home, key))
    if not (gd / "groups.pkl").is_file():
        with _LOCK:
            rec = _BUILD.get(key)
            if build and (rec is None or (not rec["thread"].is_alive() and rec.get("error"))):
                if len(_BUILD) > 8:
                    _BUILD.clear()
                rec = _BUILD[key] = {"error": None}
                rec["thread"] = threading.Thread(target=_build, args=(home, key, J.store_zkey, state, store), daemon=True,
                                                 name="stretch-index")
                rec["thread"].start()
        if rec is not None and wait:
            rec["thread"].join()
        if not (gd / "groups.pkl").is_file():
            why = NOT_BUILT if rec is None else rec.get("error") or BUILDING
            return {"ready": False, "why": why, "ixkey": key}
    if zones is None:
        from . import zones as Z
        zones = Z.load()
    own = OW.own_shape(None, files, zones, home=home, state=state, store=store) if own is None else own
    return {"ready": True, "lim": limits_of(files, own, judge=J), "ixkey": key, "groups": str(gd)}


_source = source            # under another name: `furnishable_options` has a parameter `source`


# --------------------------------------------------------------------------------------------------- the count --

def count_options(option_briefs: dict, src: dict, *, timeout: float | None = None, need: dict | None = None) -> dict:
    """The stretched count of every option (`option_briefs`: `option_scores.option_briefs`). Each distinct target
    (outline, type, side kinds) is checked once across all options ("is there any", stop 1); nothing but the verdicts
    and their reasons is kept. `src`: where it reads from (`source`'s answer, or a caller's own): {ready, lim, ixkey,
    groups (the groups folder of the saved index, or the whole index), submit (optional: a function (items, on_result)
    that spreads `count_targets` over a pool of processes and returns the futures; without it the targets are counted
    here)}; a source that is not ready gives {ready False, why}.

    {ready, per {option index: {per [verdict per apartment], certain, pending, none, not_ready, stretched}}, why
    {option index: [the stretch's reasons per apartment, None where they are not kept]}, distinct, computed, seconds}.
    `timeout` (with `submit`): answer "not ready" for the apartments whose targets are not done by then.
    `need` ({option index: [bool per apartment]}): only these apartments are asked; the others are "not asked" in
    `per` and tallied under `not_asked` (they are in none of certain, pending, none). Without it every apartment is.

    The targets are told apart by the brief's key (`option_scores.brief_key`, given with every option's apartment);
    `count_targets` works out each target's shape and answers its count key, kept per brief key, so the caller's
    process does not read every brief's shape before it can count."""
    t0 = time.time()
    if not src.get("ready"):
        return {"ready": False, "why": src.get("why") or BUILDING, "seconds": round(time.time() - t0, 3)}
    lim, ixkey = src["lim"], src["ixkey"]
    sig_of, items, ids = {}, [], {}
    for i, b in option_briefs.items():
        for n, a in enumerate(b["apartments"]):
            if need is not None and not need[i][n]:
                continue
            br = a["brief"]
            bk = a.get("key")
            if bk is None:              # a brief without its key: its shape read here
                bk = id(br)
                if bk in sig_of:
                    continue
                tc = SI.target_ctx(br)
                sig_of[bk] = None if tc is None else (lim["own_key"], ixkey, tc["sig"], br.get("apartment_type"))
                if sig_of[bk] is None or sig_of[bk] in COUNTS:
                    continue
                key = ("ck", sig_of[bk])
            else:
                if bk in sig_of or ("bk", bk) in ids:
                    continue
                sk = (lim["own_key"], ixkey, bk)
                with _LOCK:
                    known = sk in SIGS
                    ck = SIGS.get(sk)
                if known and (ck is None or ck in COUNTS):
                    sig_of[bk] = ck
                    continue
                key = ("bk", bk)
            if key in ids:
                continue
            ids[key] = len(items)
            items.append((len(items), br.get("apartment_type"), br, 1))
    t1 = time.time()
    rev = {v: k for k, v in ids.items()}

    def got(res):
        with _LOCK:
            for row in res:
                tid, sig, v = row[:3]
                kind, k = rev[tid]
                ty = items[tid][1]
                ck = None if sig is None else (lim["own_key"], ixkey, sig, ty)
                if ck is not None:
                    COUNTS[ck] = v
                    if len(row) > 3 and row[3] is not None:
                        if len(WHYS) > KEPT:
                            WHYS.clear()
                        WHYS[ck] = row[3]
                if kind == "bk":
                    if len(SIGS) > KEPT:
                        SIGS.clear()
                    SIGS[(lim["own_key"], ixkey, k)] = ck
                    sig_of[k] = ck
    gd = src["groups"]
    plim = pool_limits(lim)
    submit = src.get("submit")
    if submit is not None and items:
        futs = submit(items, got)
        from concurrent.futures import wait as _wait
        _wait(futs, timeout=timeout)
    elif items:
        got(count_targets((gd, plim, items)))
    t2 = time.time()
    per, whys = {}, {}
    with _LOCK:
        for i, b in option_briefs.items():
            vs, ws = [], []
            for n, a in enumerate(b["apartments"]):
                if need is not None and not need[i][n]:
                    vs.append("not asked")
                    ws.append(None)
                    continue
                bk = a.get("key") or id(a["brief"])
                if bk not in sig_of:
                    vs.append("not ready")
                    ws.append(None)
                    continue
                ck = sig_of[bk]
                vs.append("none" if ck is None else COUNTS.get(ck, "not ready"))
                ws.append({"unreadable": 1} if ck is None else WHYS.get(ck))
            per[i] = {"per": vs, "certain": vs.count("certain"), "pending": vs.count("furniture pending") + vs.count("pending"),
                      "none": vs.count("none"), "not_ready": vs.count("not ready")}
            per[i]["stretched"] = per[i]["certain"] + per[i]["pending"]
            if need is not None:
                per[i]["not_asked"] = vs.count("not asked")
            whys[i] = ws
        distinct = len({x for x in sig_of.values() if x is not None})
    ready = all(x["not_ready"] == 0 for x in per.values())
    return {"ready": ready, "per": per, "why": whys, "distinct": distinct,
            "computed": len(items), "seconds": {"dedupe": round(t1 - t0, 3), "count": round(t2 - t1, 3), "total": round(time.time() - t0, 3)}}


def forget() -> None:
    """Drop the verdicts kept in this process (tests and measurements)."""
    with _LOCK:
        COUNTS.clear()
        SIGS.clear()
        WHYS.clear()


# ------------------------------------------------------------------------------------- one option's furnishable --

def apply_count(furn: dict, apts: list, got: dict | None, maybe: float = OS.MAYBE) -> dict:
    """One option's `furnishable` (the archive's answer, `option_scores.furnishable`) with its stretched count (`got`:
    `count_options`' `per[index]`, None when not ready). An apartment the archive has nothing for ("none") but a
    stretched match ("certain" or pending) counts like a "maybe" (pending until an interior is judged on it); such an
    apartment is no longer "impossible". Without a count the archive's answer stands, and says so. `stretched`
    {ready, certain, pending, none (the count's verdicts over the apartments of the option), rescued (the apartments
    the archive has nothing for and the stretch has a row for), share_archive}; after a count of the needed apartments
    only (`count_options`' `need`) also `asked`, their number, and certain, pending and none are theirs alone (so
    rescued = certain + pending)."""
    if not furn.get("available"):
        return furn
    if got is None:
        return OS.archive_alone(furn)
    arch = {(x["storey"], x["unit"]): x["verdict"] for x in furn.get("not_yes") or []}
    rescued = []
    for a, sv in zip(apts, got["per"]):
        if arch.get((a["storey"], a["unit"]), "yes") in ("none", "unreadable") and sv in STRETCHED:
            rescued.append((a["storey"], a["unit"]))
    n = furn.get("apartments") or 0
    share = (furn["yes"] + maybe * (furn["maybe"] + len(rescued))) / n if n else 0.0
    out = dict(furn, share=round(share, 4), stretched={"ready": True, "certain": got["certain"], "pending": got["pending"],
                                                      "none": got["none"], "rescued": len(rescued), "share_archive": furn.get("share")})
    if "not_asked" in got:      # a count of the apartments the archive has nothing for only: certain, pending, none are theirs
        out["stretched"]["asked"] = len(got["per"]) - got["not_asked"]
    imp = furn.get("impossible")
    if isinstance(imp, dict) and imp.get("apartments"):
        keep = [x for x in imp["apartments"] if (x.get("storey"), x.get("unit")) not in set(rescued)]
        out["impossible"] = dict(imp, apartments=keep, count=len(keep))
    return out


def apartment_rows(furn: dict, apts: list, got: dict | None, whys: list | None = None, maybe: float = OS.MAYBE) -> list:
    """Per apartment of one option, in the order of `apts`: {storey, unit, type, archive (the archive's verdict: yes,
    maybe, none, unreadable), stretched (the count's: certain, furniture pending, pending, none, not ready, or not
    asked; None without a count), verdict, counts, why}.

    `verdict` is the one word of the two: "archive" (an interior of the apartment's own shape), "maybe" (an archive
    interior of its outline and type only), "stretched" (none in the archive, and a stretched interior whose plan
    rules are known: the count's certain or furniture pending), "pending" (none in the archive, and only stretched
    rows with more to find out: a width, a check, or a step or notch), "none". `counts` is what the apartment adds to
    the option's share (1, `maybe`, or 0). `why`: the stretch's reasons for an apartment the archive has nothing for
    ({reason: count} of `stretch_matches` at stop 1; `why_codes` gives them in two languages), else None.
    [] when the lookup of the archive was not available."""
    if not furn.get("available"):
        return []
    arch = {(x["storey"], x["unit"]): x["verdict"] for x in furn.get("not_yes") or []}
    out = []
    for n, a in enumerate(apts):
        av = arch.get((a["storey"], a["unit"]), "yes")
        sv = got["per"][n] if got is not None else None
        if av == "yes":
            v, c = "archive", 1.0
        elif av == "maybe":
            v, c = "maybe", maybe
        elif sv in ("certain", "furniture pending"):
            v, c = "stretched", maybe
        elif sv == "pending":
            v, c = "pending", maybe
        else:
            v, c = "none", 0.0
        why = whys[n] if whys is not None and av in ("none", "unreadable") else None
        out.append({"storey": a["storey"], "unit": a["unit"], "type": a["type"], "archive": av, "stretched": sv,
                    "verdict": v, "counts": c, "why": why})
    return out


def why_codes(row: dict) -> list:
    """The reasons of one apartment's row (`apartment_rows`) as sentences in two languages
    (`stretch_match.why_codes`: [{text, code, params, n}]); [] without reasons."""
    return SM.why_codes(row.get("why") or {})


def _needed(furn: dict, apts: list) -> list:
    """Per apartment whether the count can change its answer: the archive has nothing for it."""
    arch = {(x["storey"], x["unit"]): x["verdict"] for x in furn.get("not_yes") or []}
    return [arch.get((a["storey"], a["unit"]), "yes") in ("none", "unreadable") for a in apts]


_UNSET = object()


def furnishable_options(option_briefs: dict, *, home=None, files=None, zones=None, store=None, state: str | None = None,
                        lookup=_UNSET, stretched: bool = True, ask: str = "all", source=None, build: bool = False,
                        wait_s: float | None = None, proof=None, progress=None, meanwhile=None) -> dict:
    """THE call: Furnishable of every option of one export, with the stretched count in it.

    `option_briefs`: `option_scores.option_briefs(doc)` of the export of the Apartment Mix engine ({index: {apartments
    [{storey, unit, type, brief, key}]}}). `home`: the archive's home (default STC_HOME). `files`: the brief files
    (default the master's); `zones`, `store`, `state`: as `option_scores.index_of`. `lookup`: the archive lookup
    (`option_scores.Index`, or None for none) when the caller has it.

    `stretched` False: the archive alone, each answer marked as `option_scores.archive_alone` marks it. True: the count
    reads from `source` (a function without arguments that answers what `count_options` takes as `src`; default this
    module's `source` of `home` and `files`, which is not asked when the archive has no lookup; `build`: it may
    build a missing stretch index on a thread, see there).

    `ask`: "all" counts every apartment (as the studio's Floor always has: `stretched`'s certain, pending and none
    are over all of them); "needed" only the apartments the archive has nothing for, the only ones the count can
    change (three to six times fewer targets on the demo projects: the share, `rescued`, `impossible` and every
    apartment's verdict are the same, `stretched`'s certain, pending and none are of the asked apartments, `asked`
    their number).

    `wait_s` None: the count is made here, before the answer. A number: the count starts on a thread (with "all":
    before the archive is asked) and is waited for at most that long from its start; later the archive's answer
    stands, and the count goes on, its verdicts kept for the next call.

    `proof`: `option_scores.impossible`'s. `progress`: called with one dict per event ({stage "furnishable", index,
    done, total, available, apartments, yes, maybe, none, share, impossible} per option on the archive; {stage
    "stretched", waited, wait} before the wait and {stage "stretched done", ready, waited} after); it never changes
    an answer. `meanwhile`: called once, after the archive's answers and before the wait (what the caller scores
    beside the count).

    {options {index: the furnishable answer (`apply_count`: available, apartments, yes, maybe, none, share, not_yes,
    impossible, stretched {ready, certain, pending, none, rescued, share_archive} or {ready False, why})}, apartments
    {index: `apartment_rows`}, stretched {asked (whether a count was asked for), ready, ask, why, distinct, computed,
    seconds, error}, lookup}."""
    files = OS.master_files() if files is None else files
    if lookup is _UNSET:
        lookup = OS.index_of(files, zones, home=home, state=state, store=store)
    if ask not in ("all", "needed"):
        raise ValueError("ask must be all or needed")
    count = stretched and not (source is None and lookup is None)
    box: dict = {}
    th = None
    t0 = time.time()

    def note(ev: dict) -> None:
        if progress is None:
            return
        try:
            progress(ev)
        except Exception:   # noqa: BLE001  (a progress report never changes the scoring)
            pass

    def run():
        try:
            src = source() if source is not None else _source(home, files, zones, store=store, state=state, build=build)
            box["got"] = count_options(option_briefs, src, need=box.get("need"))
        except Exception as e:   # noqa: BLE001  (no count: the archive alone)
            box["error"] = f"{type(e).__name__}: {e}"[:300]
    if count and wait_s is not None and ask == "all":
        th = threading.Thread(target=run, daemon=True, name=THREAD)
        th.start()
    furn = {i: OS.furnishable(b["apartments"], lookup) for i, b in option_briefs.items()}
    for n, (i, b) in enumerate(option_briefs.items()):
        furn[i]["impossible"] = OS.impossible(b["apartments"], lookup, files, proof=proof)
        if progress is not None:
            f = furn[i]
            note({"stage": "furnishable", "index": i, "done": n + 1, "total": len(option_briefs), "available": f.get("available"),
                  "apartments": f.get("apartments"), "yes": f.get("yes"), "maybe": f.get("maybe"), "none": f.get("none"),
                  "share": f.get("share"), "impossible": (f.get("impossible") or {}).get("count")})
    if meanwhile is not None:
        meanwhile()
    got = None
    if count:
        if ask == "needed":
            box["need"] = {i: _needed(f, option_briefs[i]["apartments"]) for i, f in furn.items()}
            if wait_s is not None:
                t0 = time.time()
                th = threading.Thread(target=run, daemon=True, name=THREAD)
                th.start()
        note({"stage": "stretched", "waited": round(time.time() - t0, 2), "wait": wait_s})
        if th is not None:
            th.join(max(0.0, wait_s - (time.time() - t0)))
        else:
            run()
        got = box.get("got")
        if progress is not None:
            note({"stage": "stretched done", "ready": bool((got or {}).get("ready")), "waited": round(time.time() - t0, 2)})
    per = got.get("per") if got and got.get("ready") else None
    whys = (got.get("why") or {}) if per is not None else {}
    out = {i: apply_count(f, option_briefs[i]["apartments"], (per or {}).get(i)) for i, f in furn.items()}
    rows = {i: apartment_rows(f, option_briefs[i]["apartments"], (per or {}).get(i), whys.get(i)) for i, f in furn.items()}
    meta = {"asked": bool(stretched), "ready": per is not None, "ask": ask}
    if stretched and per is None:
        w = (got or {}).get("why")
        meta["why"] = (w if isinstance(w, str) else None) or box.get("error") or \
            ("the archive has no lookup" if not count else "the count did not end in time")
    if got and got.get("ready"):
        meta.update(distinct=got.get("distinct"), computed=got.get("computed"), seconds=got.get("seconds"))
    if "error" in box:
        meta["error"] = box["error"]
    return {"options": out, "apartments": rows, "stretched": meta, "lookup": lookup}
