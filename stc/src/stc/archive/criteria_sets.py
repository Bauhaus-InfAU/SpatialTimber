"""The criteria sets an interior of the archive is judged under, and which of them it meets (2026-12-20).

A criteria set is a full set of design files: the standard (the master files, `floorplan-designer/design/`) and one per
regulation set the Design Studio holds (its `regulations.json`), each the standard with that regulation's criteria
changes applied. A page filters the archive on the sets an interior MEETS, judged here, never on what it was designed
for.

The table is `data/criteria_sets/sets.json`: per set its id and where its criteria come from. The standard's files are
the master files as they are. A regulation set's `criteria.md` lies beside the table; it is exactly what the studio's
own change of that regulation makes of the standard's criteria (`stc_studio.regulations.set_criteria_text`), and a test
of the studio holds the two equal (`apps/studio/server/tests/unit/test_criteria_set_files.py`), since stc cannot
import the studio. Its goals, strategies and measures are the standard's.

Per set:

- the facts of every interior under the set's zone list (`compliance.build_facts`). Where the set's list is the
  standard's, or differs from it only in what a zone must meet (`compliance.zone_twin`), the standard's facts serve and
  nothing is measured; a set with other zone types (a storage room) is measured under its own list and stored under
  that list's key, beside the standard's rows, which stay as they are;
- the judgement of every interior under the set's files (`compliance.archive_compliance`), kept in the facts store
  (table `lists`) under `judged_key`: the set's id, its files' rule set id and digest, the tools' stamp, the furniture
  set, the zone list's key and the state of the archive's tables. Another value of any of them is another key, so a
  kept judgement is never read for other files, tools or interiors; the older judgement of the set is deleted when a
  new one is written. It also names the facts it read (how many, and a hash of their content keys): `build` judges
  again when the store holds others, and writes nothing when there is nothing to do.

`build` does both for every set (`stc archive facts build`, and the studio after an add), `status` counts what is
stored (`stc archive facts status`), `for_rows` is the one read for a page's rows (`stc.archive.interiors` calls it):
it reads the store and measures nothing.
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

FORMAT = "stc-criteria-sets@1"
JUDGED_FORMAT = "stc-criteria-set-judged@1"
JUDGED_VERSION = 1
STANDARD = "standard"
NAME_KIND = "criteriaset"         # the sets' names: stc.text.names(lang)["criteriaset"][<set id>]
JUDGED = ("complies", "fails", "unreadable")     # the outcomes that are an answer; not_checked and left_out are none
READS = ("complies", "fails")                    # the outcomes of a plan the set's zone list reads
_TABLE: dict = {}


class CriteriaSetError(ValueError):
    pass


def data_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "data" / "criteria_sets"


def _doc() -> dict:
    p = data_dir() / "sets.json"
    st = p.stat()
    k = (st.st_size, st.st_mtime_ns)
    if _TABLE.get("key") != k:
        doc = json.loads(p.read_text(encoding="utf-8"))
        if doc.get("format") != FORMAT:
            raise CriteriaSetError(f"{p} is not {FORMAT}")
        if not doc["sets"] or doc["sets"][0]["id"] != STANDARD:
            raise CriteriaSetError(f"{p}: the first set must be {STANDARD!r}")
        _TABLE.clear()
        _TABLE.update(key=k, doc=doc, files={})
    return _TABLE["doc"]


def ids() -> list[str]:
    """The sets' ids in table order; the standard is the first."""
    return [s["id"] for s in _doc()["sets"]]


def criteria_path(set_id: str) -> Path:
    """The `criteria.md` of set `set_id`: the master's for the standard, the kept file of a regulation set."""
    from ..floorplan import designfiles as DF
    s = next((x for x in _doc()["sets"] if x["id"] == set_id), None)
    if s is None:
        raise CriteriaSetError(f"no criteria set {set_id!r}; held: {', '.join(ids())}")
    return DF.master_dir() / "criteria.md" if s.get("criteria") is None else data_dir() / s["criteria"]


def files_of(set_id: str) -> dict:
    """The design files of set `set_id` as the checks read them (`designfiles.load`): the master files, the criteria
    read from the set's own `criteria.md` for a regulation set. Kept per process while the files are unchanged."""
    from ..floorplan import designfiles as DF
    _doc()
    cp = criteria_path(set_id)
    marks = []
    for p in [DF.master_dir() / f"{f}.md" for f in DF.FILES] + [cp]:
        st = p.stat()
        marks.append((str(p), st.st_size, st.st_mtime_ns))
    got = _TABLE["files"].get(set_id)
    if got is None or got[0] != marks:
        files = dict(DF.load(DF.master_dir()))
        if set_id != STANDARD:
            files["criteria"] = DF.parse(cp.read_bytes().decode("utf-8").replace("\r\n", "\n"), "criteria")
        got = _TABLE["files"][set_id] = (marks, files)
    return got[1]


def files_digest(files: dict) -> str:
    """sha256 (16 hex digits) of the design files as read: a part of `judged_key`."""
    return hashlib.sha256(json.dumps(files, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")).hexdigest()[:16]


def measure_args(set_id: str) -> tuple[dict, dict]:
    """(zone list, files) to measure a plan as set `set_id` reads it: `tools.run_measure(brief, plan, zone list,
    files=files)`. Without them `run_measure` measures under the standard's list, which calls a plan with a zone type
    of another set unreadable."""
    from ..floorplan import compliance as CO
    files = files_of(set_id)
    return CO.zones_in_force(files), files


def _inputs(set_id: str, furniture_set: str | None = None) -> dict:
    from ..floorplan import compliance as CO
    from ..floorplan import designfiles as DF
    from ..floorplan import tools as T
    files = files_of(set_id)
    fset = T.furniture_set_in_use(furniture_set)
    zl = CO.zones_in_force(files)
    std = CO.zones_in_force(files_of(STANDARD))
    return {"id": set_id, "files": files, "fset": fset, "stamp": T.tools_stamp(fset)["id"], "zones_key": CO.zones_key(zl),
            "store_zones_key": CO.store_zones_key(files),
            # the standard's facts serve: the same list, or one measured alike (`compliance.zone_twin`)
            "own_facts": CO.store_zones_key(files) != CO.zones_key(std),
            "ruleset": T.effective_ruleset(files, furniture_set=fset)["ruleset"], "digest": files_digest(files),
            "criteria": len(DF.ticked(files, "criteria"))}


def table(furniture_set: str | None = None) -> list[dict]:
    """The sets in table order: {id, name_kind, name_id (its name is `stc.text.names(lang)[name_kind][name_id]`),
    criteria (the number of criteria lines in force), rule_set_id, zones_key (the zone list it is measured with),
    own_facts (False: the standard's facts serve)}."""
    out = []
    for sid in ids():
        i = _inputs(sid, furniture_set)
        out.append({"id": sid, "name_kind": NAME_KIND, "name_id": sid, "criteria": i["criteria"], "rule_set_id": i["ruleset"],
                    "zones_key": i["zones_key"], "own_facts": i["own_facts"]})
    return out


def judged_prefix(set_id: str) -> str:
    return f"{NAME_KIND}|{JUDGED_VERSION}|{set_id}|"


def judged_key(i: dict, archive_state: str) -> str:
    """The key a set's judgement is kept under in the facts store's `lists` (module docstring)."""
    return judged_prefix(i["id"]) + "|".join((i["ruleset"], i["digest"], i["stamp"], i["fset"], i["zones_key"], archive_state))


def _judge(i: dict, home, cache) -> dict:
    """The judgement of every interior under set `i` from the stored facts, as it is kept."""
    from ..floorplan import compliance as CO
    r = CO.archive_compliance(i["files"], None, home, cache=cache, furniture_set=i["fset"])
    rows = {}
    for x in r["interiors"]:
        rows[x["id"]] = {"s": x.get("shape_id"), "o": x["outcome"], "f": [f["id"] for f in x.get("failed") or []]}
    c = r["counts"]
    return {"format": JUDGED_FORMAT, "set": i["id"], "ruleset": i["ruleset"], "stamp": i["stamp"], "furniture_set": i["fset"],
            "zones_key": i["zones_key"], "archive_state": r["archive_state"], "made": CO._now(),
            "counts": {k: c[k] for k in ("interiors", "complies", "fails", "unreadable", "not_checked", "left_out")},
            "lines": {k: v["fails"] for k, v in r["lines"].items() if v["fails"]}, "interiors": rows}


def _facts_counts(store, rows: list[dict], i: dict) -> tuple[int, int]:
    from ..floorplan import compliance as CO
    have = store.keys(i["stamp"], i["fset"], i["store_zones_key"])
    want = [r for r in rows if not r.get("left_out")]
    return sum(1 for r in want if CO.facts_key(r["id"], r["shape_id"], i["stamp"], i["fset"], i["store_zones_key"]) in have), len(want)


def build(home=None, *, cache=None, procs: int = 1, limit: int | None = None, stop_file=None, progress=print,
          furniture_set: str | None = None, most: int | None = None, hashes=None) -> dict:
    """Facts and judgement of every set, what is missing only (module docstring). The standard comes first and is built
    exactly as before (`compliance.build_facts` under the master files: its rows and keys do not change). `most`: a
    further set with more than this many interiors to measure is not measured now (the studio after an add: one new
    interior is measured at once, a set never measured waits for `stc archive facts build`); it is judged from what is
    stored. `hashes`: only these interiors are measured (the judgement still covers every interior: one without facts
    is not checked). Returns {sets: {id: {facts: the build's result | None (the standard's serve) | {waits: n}, judged:
    {counts, lines, seconds} | None (kept), ...}}, measured, failed, seconds}; `measured` and `failed` over all sets."""
    from ..floorplan import compliance as CO
    from ..floorplan import own_shape as OW
    home = CO._home(home)
    cpath = Path(cache) if cache else CO.default_cache(home)
    say = progress or (lambda s: None)
    t0 = time.time()
    out, measured, failed = {}, 0, []
    stop = Path(stop_file) if stop_file else None
    for sid in ids():
        i = _inputs(sid, furniture_set)
        res = {"zones_key": i["zones_key"], "rule_set_id": i["ruleset"], "facts": None, "judged": None}
        out[sid] = res
        if sid == STANDARD or i["own_facts"]:
            waits = None
            if sid != STANDARD and most is not None:
                st = CO.FactsStore(cpath)
                try:
                    rows, _info = CO.interiors(home, None, st)
                    n, want = _facts_counts(st, rows, i)
                finally:
                    st.close()
                waits = want - n if hashes is None and want - n > most else None
            if waits is not None:
                res["facts"] = {"waits": waits}
                say(f"criteria set {sid}: {waits} interiors to measure, more than {most}: left for stc archive facts build")
            else:
                say(f"criteria set {sid}: facts under the zone list {i['zones_key']}")
                b = CO.build_facts(None if sid == STANDARD else i["files"], None, home, cache=cpath, furniture_set=i["fset"], procs=procs,
                                   limit=limit, progress=say, stop_file=stop, hashes=hashes)
                res["facts"] = b
                measured += b["measured"]
                failed += [dict(f, set=sid) for f in b["failed"]]
        else:
            say(f"criteria set {sid}: the standard's facts serve (the same zone types, measured alike)")
        if stop is not None and stop.exists():
            break
        st = CO.FactsStore(cpath)
        try:
            key = judged_key(i, CO.archive_state(home))
            kept = st.get_list(key)
            # judged anew only when the facts it reads are others than the kept judgement read (how many, and which
            # content each interior's row names: `own_shape._own_rows`), so a build with nothing to do writes nothing
            seen = list(OW._own_rows(cpath, i["stamp"], i["fset"], i["store_zones_key"]))
            if kept is None or kept.get("facts") != seen:
                t1 = time.time()
                doc = dict(_judge(i, home, cpath), facts=seen)
                pre = judged_prefix(sid)
                st.db.execute("DELETE FROM lists WHERE substr(key, 1, ?) = ? AND key != ?", (len(pre), pre, key))
                st.put_list(key, doc)
                res["judged"] = {"counts": doc["counts"], "lines": doc["lines"], "seconds": round(time.time() - t1, 1)}
                c = doc["counts"]
                say(f"criteria set {sid}: judged {c['complies'] + c['fails'] + c['unreadable']} of {c['interiors'] - c['left_out']} "
                    f"({c['complies']} meet it, {c['fails']} do not, {c['unreadable']} unreadable under its zone list, {c['not_checked']} not checked)")
            else:
                res["kept"] = kept["counts"]
        finally:
            st.close()
    return {"sets": out, "measured": measured, "failed": failed, "seconds": round(time.time() - t0, 1)}


def status(home=None, *, cache=None, furniture_set: str | None = None) -> dict:
    """Per set what the store holds now: {id: {facts_stored, judged, wanted (the interiors `reuse` takes), meets,
    zones_key, rule_set_id, own_facts, judgement: "kept" | "missing (stc archive facts build)"}}. Reads only; the
    interior list is the store's kept one (made and kept when missing, as `stc archive facts status` always did)."""
    from ..floorplan import compliance as CO
    home = CO._home(home)
    st = CO.FactsStore(Path(cache) if cache else CO.default_cache(home))
    out = {}
    try:
        rows, info = CO.interiors(home, None, st)
        for sid in ids():
            i = _inputs(sid, furniture_set)
            n, want = _facts_counts(st, rows, i)
            kept = st.get_list(judged_key(i, info["archive_state"]))
            c = (kept or {}).get("counts") or {}
            out[sid] = {"facts_stored": n, "judged": sum(c.get(k, 0) for k in JUDGED), "wanted": want, "meets": c.get("complies"),
                        "zones_key": i["zones_key"], "rule_set_id": i["ruleset"], "own_facts": i["own_facts"],
                        "judgement": "kept" if kept is not None else "missing (stc archive facts build)"}
    finally:
        st.close()
    return out


def for_rows(home=None, *, cache=None, facts: str = "other", furniture_set: str | None = None) -> dict:
    """What a page's rows need of the criteria sets, for every interior of the archive home `home` at once.

        for_rows(home=None, *, cache=None, facts="other", furniture_set=None) -> {
            "sets": [{id, name_kind, name_id, criteria, rule_set_id, zones_key, own_facts, judged: bool}],   # table order
            "archive_state": str,
            "interiors": {<interior id>: {
                "meets": [set ids it complies with],
                "judged": [set ids it has an answer for (complies, fails or unreadable); a set that is not listed
                           here was NOT JUDGED (no facts yet, or no kept judgement): never read that as "not met"],
                "failed": {set id: [the criteria lines not met]}      # only sets judged and not met
                "measured_under": set id | None,   # the set whose facts show its measures: the standard where the
                                                   # standard's zone list reads the plan, else the first set in table
                                                   # order whose list reads it; None when none does (or none is judged)
                "shape_id": str, "facts_key": str | None, "ckey": str | None,   # of the facts of `measured_under`
                "facts": dict | absent}}}

    `facts`: "other" (default) gives the stored facts (`compliance.facts_of`: brief, plan, meas, zones, ...) only for
    the interiors whose `measured_under` is not the standard (few: the caller reads the standard's rows itself, by
    the zone key `sets[0].zones_key`); "all" for every interior; "none" for no facts.

    Reads only: the kept judgements (`build` made them) and the facts index, some 0.2 s for 1,800 interiors without
    facts ("all": about 2 s, the store's rows unpacked). Nothing is measured or judged here, no provenance is opened.
    A set whose judgement is not kept for the archive as it is now (`sets[].judged` False) is in no interior's
    `judged`: run `stc archive facts build`.

    To measure a plan as its set reads it (the Furnisher's pieces, the daylight): `zl, files = measure_args(
    measured_under)`, then `tools.run_measure(brief, plan, zl, files=files)`."""
    from ..floorplan import compliance as CO
    if facts not in ("other", "all", "none"):
        raise CriteriaSetError("facts must be other, all or none")
    home = CO._home(home)
    cpath = Path(cache) if cache else CO.default_cache(home)
    state = CO.archive_state(home)
    sets, kept, ins = [], {}, {}
    if not cpath.is_file():
        return {"sets": [dict(s, judged=False) for s in table(furniture_set)], "archive_state": state, "interiors": {}}
    st = CO.FactsStore(cpath)
    try:
        for s in table(furniture_set):
            i = ins[s["id"]] = _inputs(s["id"], furniture_set)
            doc = st.get_list(judged_key(i, state))
            if doc is not None:
                kept[s["id"]] = doc["interiors"]
            sets.append(dict(s, judged=doc is not None))
        out = {}
        for sid in ids():
            for iid, x in (kept.get(sid) or {}).items():
                row = out.setdefault(iid, {"meets": [], "judged": [], "failed": {}, "measured_under": None, "shape_id": x["s"],
                                           "facts_key": None, "ckey": None})
                if x["o"] not in JUDGED:
                    continue
                row["judged"].append(sid)
                if x["o"] == "complies":
                    row["meets"].append(sid)
                else:
                    row["failed"][sid] = list(x["f"])
                if row["measured_under"] is None and x["o"] in READS:
                    row["measured_under"] = sid
                    row["facts_key"] = CO.facts_key(iid, x["s"], ins[sid]["stamp"], ins[sid]["fset"], ins[sid]["store_zones_key"])
        cks = {}
        for sid in {r["measured_under"] for r in out.values()} - {None}:
            q = "SELECT key, ckey FROM facts WHERE stamp=? AND fset=? AND zones=?"
            cks.update(st.db.execute(q, (ins[sid]["stamp"], ins[sid]["fset"], ins[sid]["store_zones_key"])).fetchall())
        for row in out.values():
            row["ckey"] = cks.get(row["facts_key"])
        if facts != "none":
            want = [r["facts_key"] for r in out.values() if r["facts_key"] and (facts == "all" or r["measured_under"] != STANDARD)]
            got = st.get_many(want)
            for row in out.values():
                if row["facts_key"] in got:
                    row["facts"] = got[row["facts_key"]]
    finally:
        st.close()
    return {"sets": sets, "archive_state": state, "interiors": out}
