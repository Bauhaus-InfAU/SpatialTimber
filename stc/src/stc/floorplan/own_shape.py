"""Way (a) of the fill (H239): which archive interiors comply on their own shape under a set of brief files, judged from
the one store of facts (nothing measured), for every app.

Moved from `stc_studio.candidates` (2026-12-13, the orchestrator's task: the Mix app scores floor-plan options without
the studio, `stc.floorplan.option_scores`). Behaviour unchanged: the result's key (`OWN_FORMAT` and everything else it
hashes) and its kept file `<home>/scratch/own_shape/<key>.json` are the same, so the studio and every other caller read
one kept result. The studio imports these names from here and passes its own `candidates` module as `hooks`, so its
store of facts, its home and the tests' patches of its names are the ones used.

- `own_shape(p=None, files=None, zones=None, *, home=None, log=None, state=None, store=None, hooks=None)`: the judgement
  (its docstring); `files` default the master brief files, `zones` the zone list in force.
- `store_path(home=None)`: the one store of facts, `<home>/archive/facts.sqlite`; `own_dir(home=None, store=None)`: where
  the judgement is kept, `<home>/scratch/own_shape/`; `archive_home()`: STC_HOME through `stc.config`;
  `archive_state(home)`: the state of the archive's tables.
- `FIT`: the reuse tier the fill searches (the shape tier); `OWN_KEEP`: the outcomes with which an interior is searched.
"""
from __future__ import annotations

import hashlib
import json
import os
import threading
import time
from pathlib import Path
from types import SimpleNamespace

FIT = "shape"               # the reuse tier the fill searches (H231): the stored interiors of the same shape only
OWN_DIR = ("scratch", "own_shape")
OWN_FORMAT = "stc-studio-next-fill-own-shape@3"     # @3 (H239): a failing interior with what the shape tier reads (src_sym, owns)
OWN_KEEP = ("complies",)        # the outcomes on its own shape with which an archive interior is searched
OWN_NO_STORE = "no store"           # the ways the fill went (`own_shape`)
OWN_NO_FACTS = "store without facts of the archive"
OWN_JUDGED = "judged on their own shape"
OWN_ERROR = "the store could not be read"


def _tl():
    from . import tools as TL
    return TL


def archive_home() -> Path:
    """STC_HOME (the folder holding archive/) as `stc.config` resolves it: the studio's `archive_add.archive_home`
    without a server's home."""
    from stc import config
    return Path(config.resolve_home(None).path)


def archive_state(home) -> str:
    """The state of the archive's tables (`compliance.archive_state`): a placement list is kept per state."""
    from . import compliance as CO
    return CO.archive_state(home)


def store_path(home=None) -> Path:
    """The one store of facts (H235, H239): `compliance.default_cache` of the archive's home (`<home>/archive/facts.sqlite`;
    `archive_home()` when `home` is not given)."""
    from . import compliance as CO
    return CO.default_cache(archive_home() if home is None else home)


def own_dir(home=None, store=None) -> Path:
    """Where the own-shape judgement is kept for every project of a home (H239 follow-up): `<home>/scratch/own_shape/`,
    the home being the one of the store of facts (`store` when given, else `store_path(home)`, is
    `<home>/archive/facts.sqlite`)."""
    return Path(store if store is not None else store_path(home)).parents[1].joinpath(*OWN_DIR)


def _inputs_key(files, zones, home=None, store=None) -> dict:
    """{stamp, fset, zkey}: the tools' stamp id, the furniture set in use and the key of the zone list in force; besides
    them the files and the zone list themselves and the one store of facts `cache` (`store`, else `store_path(home)`)."""
    from . import compliance as CO
    TL = _tl()
    fset = TL.furniture_set_in_use()
    return {"stamp": TL.tools_stamp(fset)["id"], "fset": fset, "zkey": CO.store_zones_key(files, zones),   # IN110: the twin's
            "files": files, "zones": zones, "cache": Path(store) if store is not None else store_path(home)}


def _own_rows(cache: Path, stamp: str, fset: str, zkey: str) -> tuple[int, str | None]:
    """(how many, a sha256 over their sorted (key, content key) pairs) of the interiors' own facts in the store under
    the stamp, the furniture set and the zone key (index rows of `compliance.FactsStore`; a fact measured again replaces
    its row under a new content key and keeps the count, H246; the T021 session's proposal), read without writing; (0,
    None) when the store cannot be read. A row of before H235 (facts in `data`, no content key) counts by its key."""
    import sqlite3
    try:
        db = sqlite3.connect(f"file:{Path(cache).as_posix()}?mode=ro", uri=True, timeout=60)
        try:
            h, n = hashlib.sha256(), 0
            for k, ck in db.execute("SELECT key, ckey FROM facts WHERE stamp=? AND fset=? AND zones=? ORDER BY key", (stamp, fset, zkey)):
                h.update(json.dumps([k, ck]).encode("utf-8"))
                n += 1
            return n, h.hexdigest() if n else None
        finally:
            db.close()
    except sqlite3.Error:
        return 0, None


def _here(store=None):
    """The helpers `own_shape` calls when no `hooks` are given: this module's own, with the store `store` when given."""
    sp = (lambda home=None: Path(store)) if store is not None else store_path
    return SimpleNamespace(store_path=sp, own_dir=lambda home=None: own_dir(home, sp(home)),
                           _inputs_key=lambda files, zones, home=None: _inputs_key(files, zones, home, store=sp(home)),
                           _own_rows=_own_rows, _own_judge=_own_judge, archive_state=archive_state)


def own_shape(p=None, files=None, zones=None, *, home=None, log=None, state: str | None = None, store=None,
              hooks=None) -> dict:
    """Way (a) (H239, decided with the T021 session): which archive interiors comply on their own shape under the
    brief `files` (default: the master's), from the one store of facts (`tools.archive_compliance`, judged from the
    interiors' stored own facts, nothing measured). Returns {way, store, rows (own facts in the store), key, kept_in,
    computed, seconds, counts {interiors, complies, fails, unreadable, not_checked, left_out}, interiors {id: {outcome,
    shape_id, outline_key, apt_type, valid, target, failed [ids], reason}}}.

    - `way` `no store`: the store's file does not exist (a fresh home); `store without facts of the archive`: it holds no
      own facts under the tools' stamp, the furniture set and the zone list in force. Either way `interiors` is empty and
      every archive interior of the shape is searched and measured as before H239.
    - `way` `judged on their own shape`: kept per home in `own_dir(home)/<key>.json` (`<home>/scratch/own_shape/`), the
      key the sha256 over the files' content, the stamp, the furniture set, the zone key, the archive's state (its tables;
      `state` when the caller has it), the number of own facts in the store, the code of `compliance.py` and `OWN_KEEP`,
      nothing of the project: every project with the same files (a new project copies the master's) reads one result
      (`computed` False), a project with edited files gets its own. `p` (optional; None: not read): a project folder,
      whose `scratch/own_shape/` a result kept by H239's first version is still read from. A store that gained own facts
      (a fill-ahead since) gives another key.
    - `store`: the store of facts (default `store_path(home)`); `hooks`: an object whose `store_path`, `own_dir`,
      `_inputs_key`, `_own_rows`, `_own_judge` and `archive_state` are used instead of this module's (the studio passes
      its `candidates` module)."""
    from . import compliance as CO
    H = hooks if hooks is not None else _here(store)
    if files is None:
        from . import designfiles as DF
        files = DF.load(DF.master_dir())
    if zones is None:
        from . import zones as Z
        zones = Z.load()
    say = log or (lambda s: None)
    t0 = time.time()
    home = Path(home) if home is not None else None
    cache = H.store_path(home)
    ik = H._inputs_key(files, zones, home)
    out = {"way": None, "store": str(cache), "rows": 0, "key": None, "kept_in": None, "computed": False, "seconds": None,
           "counts": None, "interiors": {}}
    if not cache.is_file():
        out.update(way=OWN_NO_STORE, seconds=round(time.time() - t0, 2))
        say(f"own shape: no store of facts at {cache}; every archive interior of a shape is searched and measured as before")
        return out
    rows, facts_sha = H._own_rows(cache, ik["stamp"], ik["fset"], ik["zkey"])
    out["rows"], out["facts_sha"] = rows, facts_sha
    if rows == 0:
        out.update(way=OWN_NO_FACTS, seconds=round(time.time() - t0, 2))
        say(f"own shape: the store {cache} holds no facts of the archive's interiors on their own shape under these tools; "
            "every archive interior of a shape is searched and measured as before")
        return out
    ahome = home if home is not None else archive_home()
    code = hashlib.sha256(Path(CO.__file__).read_bytes()).hexdigest()
    obj = {"files": files, "stamp": ik["stamp"], "fset": ik["fset"], "zkey": ik["zkey"], "archive": state or H.archive_state(ahome),
           "rows": rows, "facts": facts_sha, "code": code, "keep": list(OWN_KEEP), "format": OWN_FORMAT}
    key = hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str).encode("utf-8")).hexdigest()
    d = H.own_dir(home)
    f = d / f"{key}.json"
    out.update(way=OWN_JUDGED, key=key, kept_in=str(f))

    def kept() -> bool:
        for g in (f,) + ((Path(p).joinpath(*OWN_DIR) / f"{key}.json",) if p is not None else ()):    # p None: no project (Q9)
            try:
                doc = json.loads(g.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(doc, dict) and doc.get("format") == OWN_FORMAT and isinstance(doc.get("interiors"), dict):
                out.update(counts=doc["counts"], interiors=doc["interiors"], kept_in=str(g), seconds=round(time.time() - t0, 2))
                return True
        return False
    if kept():
        return out
    with _OWN_LOCK:         # H250: a fill and the start's warm-up judging the same files: one judges, the other reads it
        if kept():
            return out
        return H._own_judge(out, files, zones, ahome, cache, ik, rows, d, f, key, t0, say)


_OWN_LOCK = threading.Lock()


def _own_judge(out, files, zones, ahome, cache, ik, rows, d, f, key, t0, say) -> dict:
    """The judging part of `own_shape` (unchanged, moved here to run under `_OWN_LOCK`)."""
    from . import compliance as CO
    try:
        comp = _tl().archive_compliance(files, zones, ahome, cache=cache, furniture_set=ik["fset"])
    except Exception as e:   # noqa: BLE001  (the fill goes on as before H239; the log says why)
        out.update(way=OWN_ERROR, error=f"{type(e).__name__}: {e}"[:300], seconds=round(time.time() - t0, 2))
        say(f"own shape: the archive could not be judged on its own shapes ({out['error']}); searched and measured as before")
        return out
    ints = {}
    for r in comp["interiors"]:
        ints[r["id"]] = {"outcome": r.get("outcome"), "shape_id": r.get("shape_id"), "variant_id": r.get("variant_id"), "outline_key": r.get("outline_key"),
                         "apt_type": r.get("apt_type"), "valid": r.get("valid"), "target": r.get("target"),
                         "failed": [x.get("id") for x in r.get("failed") or []], "reason": r.get("reason")}
    st = CO.FactsStore(cache)                   # what reuse's shape tier reads of a failing interior (its kept list, no archive read)
    try:
        rows_, _info = CO.interiors(ahome, None, st)
    finally:
        st.close()
    for r in rows_:
        o = ints.get(r.get("id"))
        if o is not None and _own_fail(o) and "src_sym" in r:
            o.update(src_sym=r["src_sym"], owns=[list(x) for x in r.get("owns") or []])
    counts = {k: comp["counts"].get(k) for k in ("interiors", "complies", "fails", "unreadable", "not_checked", "left_out")}
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / f"{key}.json.{os.getpid()}.tmp"
    tmp.write_text(json.dumps({"format": OWN_FORMAT, "key": key, "store": str(cache), "rows": rows, "stamp": ik["stamp"],
                               "furniture_set": ik["fset"], "zones_key": ik["zkey"], "archive_state": comp.get("archive_state"),
                               "list": comp.get("list"), "counts": counts, "interiors": ints}, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, f)
    out.update(computed=True, counts=counts, interiors=ints, seconds=round(time.time() - t0, 2))
    say(f"own shape: {counts['complies']} of {counts['interiors']} archive interiors comply on their own shape under the "
        f"project's files ({counts['not_checked']} without own facts, searched as before); {out['seconds']} s")
    return out


def _own_fail(o: dict | None) -> bool:
    """Whether an interior's outcome on its own shape leaves it out (`own_filter`): any but `OWN_KEEP` and not checked."""
    oc = (o or {}).get("outcome")
    return oc is not None and oc not in OWN_KEEP and oc != "not_checked"
