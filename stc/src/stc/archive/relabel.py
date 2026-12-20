"""`stc archive relabel`: give the stored measures of a home the version labels of a relabel map (rebuild R3).

A relabel map (`stc/data/relabel/<id>.json`, format `stc-measure-relabel@1`) names for each measure family the old and
the new version label and the new pin set. It is written once, when code that leaves every value equal gets a new
label (R3: the research code taken over as `stc.core`), and only with the proof that the values are equal
(`local/checks/rebuild/R3`). The step rewrites the labels and nothing else, in the archive (`<home>/archive`) and in the
rebuildable cache (`<home>/cache`) where they hold measures:

- `measures/<old>/` becomes `measures/<new>/`: every line with its `"version":"<old>"` written as `"version":"<new>"`
  (each line must hold the old label exactly once, in that field), `version.json` the new pin set as the code writes it;
  the old folder is removed when the new one is complete;
- `tables/measure_runs.jsonl`: `family_version` of the old label becomes the new one;
- `archive/INDEX.md`: the old labels become the new ones (as `stc archive index --md-only` writes it);
- `releases/*.json` (an archive as it was before the clean-archive removal holds them): the measure versions a release
  reads (`"measures": {family: label}`) become the new labels, so the release still names folders that exist.

With the archive it relabels what the home keeps measured beside it, so nothing is measured again:

- `archive/facts.sqlite` in place: every content and index row of an old tools stamp (the map's `stamps`, per furniture
  set) gets the new stamp and the new labels inside its facts, under the content and index keys the code computes for
  them (`compliance.content_key_of`, `facts_key`); the interior lists (table `lists`, kept per state of the archive's
  tables) are dropped, `stc archive facts build` makes them again and measures nothing;
- `scratch/stretch_index/`: the index of the old state and stamp is renamed to the new ones (its content is read from the
  same facts), its `meta` written with them.

`relabel_scratch` gives the Furnisher's answer cache (`<scratch>/furn_cache/<engine id>/`) the new engine ids (the map's
`engines`: the requests are byte-equal, only the wrapper's sha256 in the id changed): the answers are copied under the
new id, each with its `engine_id` field rewritten. `relabel_project` rewrites the labels and the tools stamp in a
project's kept values (`cache/values/`, `cache/edits/`, `jobs/*/result/plans/`), values proven equal under the new code.

Blobs are content addressed and keep the labels they were written with (a check or a measure report of their time).
Drawings, shapes, placements and every other table are not touched. Run again it changes nothing (idempotent); broken
off half way it finishes. `--check` writes nothing and says what would change (exit 1 when something would).

A change of the furniture set in force is another step, `set_change` (`stc archive relabel --set-change <map>`, a map
of format `stc-set-change@1`): the new set answers some rooms differently, so only the facts whose answer is proven
equal are carried to the new set and stamp, and every other fact of the old set and stamp is dropped from the store,
to be measured again by `stc archive facts build` (the function's docstring names the rule).

It refuses a home inside the studio's real home (a folder named `STC_studio`) or inside the old Building Composer clone
(a folder holding `sources/caadria`): it runs on copies of an archive, and on the archive
repository of the switch-over (R6).
"""
from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

from .. import config
from .store import ArchiveLock, canonical_line, replace_with_retry

FORMAT = "stc-measure-relabel@1"


class RelabelError(RuntimeError):
    pass


def maps_dir() -> Path:
    return Path(__file__).resolve().parent.parent / "data" / "relabel"


def load_map(name: str = "R3") -> dict:
    p = Path(name) if name.endswith(".json") else maps_dir() / f"{name}.json"
    doc = json.loads(p.read_bytes().decode("utf-8"))
    if doc.get("format") != FORMAT:
        raise RelabelError(f"{p}: not a relabel map ({FORMAT})")
    return doc


def refuse(home: Path) -> str | None:
    """Why the step must not run on `home`, or None."""
    h = Path(home).resolve()
    for anc in [h, *h.parents]:
        if anc.name.lower() == "stc_studio":
            return f"{home} lies in the studio's real home ({anc}); the step runs on copies only"
        if (anc / "sources" / "caadria").is_dir():
            return f"{home} lies in the old Building Composer clone ({anc}); the step runs on copies only"
    return None


def _relabel_line(line: bytes, old: str, new: str, where: str) -> bytes:
    o = f'"version":"{old}"'.encode()
    if line.count(o) != 1 or line.count(old.encode()) != 1:
        raise RelabelError(f"{where}: a line does not hold the label {old} exactly once in its version field")
    return line.replace(o, f'"version":"{new}"'.encode())


def _write(p: Path, data: bytes) -> None:
    tmp = p.with_name(f"{p.name}.{os.getpid()}.relabel.tmp")
    tmp.write_bytes(data)
    replace_with_retry(tmp, p)


def _family(root: Path, fam: str, e: dict, write: bool) -> list[str]:
    old, new = e["old"], e["new"]
    od, nd = root / "measures" / old, root / "measures" / new
    if not od.is_dir():
        return []
    vj = canonical_line({"pins": e["new_pins"], "version": new})
    want = {}
    for f in sorted(od.iterdir()):
        if f.name == "version.json":
            continue
        if f.suffix != ".jsonl" or not f.is_file():
            raise RelabelError(f"{f}: an unexpected file in a measure folder")
        lines = f.read_bytes().splitlines(keepends=True)
        want[f.name] = b"".join(_relabel_line(ln, old, new, str(f)) for ln in lines if ln.strip())
    n_lines = sum(d.count(b"\n") for d in want.values())
    acts = [f"{root.name}/measures/{old} -> {new}: {len(want)} files, {n_lines} lines"]
    if not write:
        return acts
    stage = root / "measures" / f".relabel-{new}"
    if nd.is_dir():
        # broken off after the folder was in place: it must be the relabelled old one
        for name, data in want.items():
            if (nd / name).read_bytes() != data:
                raise RelabelError(f"{nd / name} exists and differs from the relabelled {od / name}")
        if (nd / "version.json").read_bytes() != vj:
            raise RelabelError(f"{nd / 'version.json'} exists and differs from the map's pins")
    else:
        if stage.exists():
            shutil.rmtree(stage)
        stage.mkdir(parents=True)
        for name, data in want.items():
            (stage / name).write_bytes(data)
        (stage / "version.json").write_bytes(vj)
        replace_with_retry(stage, nd)
    shutil.rmtree(od)
    return acts


def _table(root: Path, labels: dict, write: bool) -> list[str]:
    p = root / "tables" / "measure_runs.jsonl"
    if not p.is_file():
        return []
    out, n = [], 0
    for ln in p.read_bytes().splitlines(keepends=True):
        if not ln.strip():
            continue
        r = json.loads(ln)
        fv = r.get("family_version")
        if fv in labels:
            r["family_version"] = labels[fv]
            ln2 = canonical_line(r)
            if ln2.replace(labels[fv].encode(), fv.encode()) != ln:
                raise RelabelError(f"{p}: a line is not in canonical form; not rewritten")
            ln, n = ln2, n + 1
        out.append(ln)
    if not n:
        return []
    if write:
        _write(p, b"".join(out))
    return [f"{root.name}/tables/measure_runs.jsonl: {n} lines"]


def _index_md(root: Path, labels: dict, write: bool) -> list[str]:
    p = root / "INDEX.md"
    if not p.is_file():
        return []
    t = p.read_bytes()
    t2 = t
    for old, new in labels.items():
        t2 = t2.replace(old.encode(), new.encode())
    if t2 == t:
        return []
    if write:
        _write(p, t2)
    return [f"{root.name}/INDEX.md"]


def _releases(root: Path, labels: dict, write: bool) -> list[str]:
    d = root / "releases"
    if not d.is_dir():
        return []
    acts = []
    for p in sorted(d.glob("*.json")):
        b = p.read_bytes()
        doc = json.loads(b)
        meas = doc.get("measures") or {}
        olds = [v for v in meas.values() if v in labels]
        if not olds:
            continue
        b2 = b
        for old in olds:
            q = json.dumps(old).encode()
            if b.count(q) != 1:
                raise RelabelError(f"{p}: the label {old} is not there exactly once; not rewritten")
            b2 = b2.replace(q, json.dumps(labels[old]).encode())
        doc2 = json.loads(b2)
        if {k: v for k, v in doc2.items() if k != "measures"} != {k: v for k, v in doc.items() if k != "measures"}:
            raise RelabelError(f"{p}: relabelling would change more than its measures; not rewritten")
        if write:
            _write(p, b2)
        acts.append(f"{root.name}/releases/{p.name}: {len(olds)} labels")
    return acts


def _subs(m: dict) -> dict:
    """{old: new} of every label and every tools stamp of the map (exact string values)."""
    out = {e["old"]: e["new"] for e in m["families"].values()}
    out.update({e["old"]: e["new"] for e in (m.get("furn2") or {}).values()})
    for e in (m.get("stamps") or {}).values():
        out[e["old"]] = e["new"]
        out[e["old"] + "-unfurnished"] = e["new"] + "-unfurnished"
    return out


def _swap(o, subs: dict, n: list):
    """`o` with every string value equal to a key of `subs` replaced (n[0] counts them); keys stay."""
    if isinstance(o, dict):
        return {k: _swap(v, subs, n) for k, v in o.items()}
    if isinstance(o, list):
        return [_swap(v, subs, n) for v in o]
    if isinstance(o, str) and o in subs:
        n[0] += 1
        return subs[o]
    return o


def _record_path(home: Path, m: dict) -> Path:
    return home / "scratch" / f"relabel-{m['id']}.json"


def _facts_store(home: Path, m: dict, write: bool) -> list[str]:
    """The rows of `archive/facts.sqlite` under an old tools stamp, relabelled in place (module docstring)."""
    import sqlite3
    from ..floorplan import compliance as CO
    p = home / "archive" / "facts.sqlite"
    stamps = {(fs, e["old"]): e["new"] for fs, e in (m.get("stamps") or {}).items()}
    if not p.is_file() or not stamps:
        return []
    subs = _subs(m)
    st = CO.FactsStore(p)
    db = st.db
    try:
        crow = [r for r in db.execute("SELECT ckey, stamp, fset, zones, made, data FROM content") if (r[2], r[1]) in stamps]
        frow = [r for r in db.execute("SELECT key, interior, shape, stamp, fset, zones, made, data, ckey, over FROM facts")
                if (r[4], r[3]) in stamps]
        lists = [k for (k,) in db.execute("SELECT key FROM lists")]
        old_lists = [k for k in lists if any(f"|{o}|" in k for (_fs, o) in stamps)] if crow or frow else []
        acts = [f"archive/facts.sqlite: {len(crow)} content rows, {len(frow)} index rows, {len(old_lists)} lists dropped"] if (crow or frow) else []
        if not write or not acts:
            return acts
        ck_new = {}
        for ck, stamp, fs, zk, made, data in crow:
            f = st._unpack(data)
            n = [0]
            f2 = _swap(f, subs, n)
            new = stamps[(fs, stamp)]
            if f2.get("stamp") != new or f2.get("furniture_set") != fs or f2.get("zones_key") != zk:
                raise RelabelError(f"facts.sqlite: content row {ck} does not carry the stamp, set and zones of its columns")
            if CO.content_key_of(f) != ck:
                raise RelabelError(f"facts.sqlite: content row {ck} is not under the key its facts give; not relabelled")
            ck2 = CO.content_key_of(f2)
            ck_new[ck] = ck2
            db.execute("INSERT OR IGNORE INTO content VALUES (?,?,?,?,?,?)", (ck2, new, fs, zk, made, st._pack(f2)))
        for k, interior, shape, stamp, fs, zk, made, data, ck, over in frow:
            new = stamps[(fs, stamp)]
            if k != CO.facts_key(interior, shape, stamp, fs, zk):
                raise RelabelError(f"facts.sqlite: index row {k} is not under its own key; not relabelled")
            k2 = CO.facts_key(interior, shape, new, fs, zk)
            if ck is not None and ck not in ck_new:
                raise RelabelError(f"facts.sqlite: index row {k} points to a content row {ck} of another stamp")
            data2 = st._pack(_swap(st._unpack(data), subs, [0])) if data is not None else None
            over2 = st._pack(_swap(st._unpack(over), subs, [0])) if over is not None else None
            db.execute("INSERT OR REPLACE INTO facts (key, interior, shape, stamp, fset, zones, made, data, ckey, over) VALUES (?,?,?,?,?,?,?,?,?,?)",
                       (k2, interior, shape, new, fs, zk, made, data2, ck_new.get(ck), over2))
        db.executemany("DELETE FROM facts WHERE key=?", [(r[0],) for r in frow])
        db.executemany("DELETE FROM content WHERE ckey=?", [(r[0],) for r in crow if ck_new[r[0]] != r[0]])
        db.executemany("DELETE FROM lists WHERE key=?", [(k,) for k in old_lists])
        db.commit()
        return acts
    finally:
        st.close()


def _stretch_index(home: Path, m: dict, states: dict, write: bool) -> list[str]:
    """`scratch/stretch_index/<state>_<stamp>_<fset>_<zkey>(.pkl)` of the old state and an old stamp renamed to the new ones."""
    import pickle
    d = home / "scratch" / "stretch_index"
    if not d.is_dir() or not states.get("old") or not states.get("new"):
        return []
    acts = []
    for fs, e in sorted((m.get("stamps") or {}).items()):
        for f in sorted(d.glob(f"{states['old']}_{e['old']}_{fs}_*.pkl")):
            zk = f.stem.rsplit("_", 1)[1]
            name = f"{states['new']}_{e['new']}_{fs}_{zk}"
            acts.append(f"scratch/stretch_index/{f.stem} -> {name}")
            if not write:
                continue
            doc = pickle.loads(f.read_bytes())
            meta = doc.get("meta") or {}
            if meta.get("archive_state") != states["old"] or meta.get("stamp") != e["old"]:
                raise RelabelError(f"{f}: its meta names another state or stamp; not renamed")
            doc["meta"] = dict(meta, archive_state=states["new"], stamp=e["new"])
            g_old, g_new = d / f.stem, d / name
            if g_old.is_dir() and not g_new.exists():
                replace_with_retry(g_old, g_new)
            _write(d / f"{name}.pkl", pickle.dumps(doc, protocol=pickle.HIGHEST_PROTOCOL))
            f.unlink()
    return acts


def relabel(home, map_name: str = "R3", write: bool = True) -> dict:
    """Relabel the stored measures of `home` (archive and cache) by the map; `write=False` only lists. Returns
    {"map", "home", "actions", "done"}."""
    home = Path(home)
    why = refuse(home)
    if why:
        raise RelabelError(why)
    m = load_map(map_name)
    labels = {e["old"]: e["new"] for e in m["families"].values()}
    acts = []
    from ..floorplan import compliance as CO
    rec = _record_path(home, m)
    states = json.loads(rec.read_text(encoding="utf-8")) if rec.is_file() else {"old": CO.archive_state(home)}
    for root in (home / "archive", home / "cache"):
        if not root.is_dir():
            continue
        lock = ArchiveLock(root / ".lock") if write else None
        if lock:
            lock.acquire()
        try:
            for fam, e in sorted(m["families"].items()):
                acts += _family(root, fam, e, write)
            acts += _table(root, labels, write)
            acts += _index_md(root, labels, write)
            acts += _releases(root, labels, write)
        finally:
            if lock:
                lock.release()
    if write:
        states["new"] = CO.archive_state(home)
        if states["new"] != states["old"] or rec.is_file():
            rec.parent.mkdir(parents=True, exist_ok=True)
            rec.write_text(json.dumps(states, indent=1), encoding="utf-8")
    acts += _facts_store(home, m, write)
    acts += _stretch_index(home, m, states, write)
    return {"map": m["id"], "home": str(home), "labels": labels, "actions": acts, "written": bool(write and acts)}


def relabel_scratch(scratch, map_name: str = "R3", write: bool = True) -> dict:
    """The Furnisher's answer cache of a scratch folder (`<scratch>/furn_cache/<old engine id>/`) copied under the new
    engine ids of the map, each answer with its `engine_id` written as the new one; the old folder stays (another code
    may still read it). Idempotent: an answer already there is checked equal and left."""
    scratch = Path(scratch)
    why = refuse(scratch)
    if why:
        raise RelabelError(why)
    m = load_map(map_name)
    acts = []
    for fs, e in sorted((m.get("engines") or {}).items()):
        od, nd = scratch / "furn_cache" / e["old"], scratch / "furn_cache" / e["new"]
        if not od.is_dir():
            continue
        n_new = n_had = 0
        for f in sorted(od.rglob("*.json")):
            doc = json.loads(f.read_bytes())
            if (doc.get("engine") or {}).get("engine_id") != e["old"]:
                raise RelabelError(f"{f}: not an answer of engine {e['old']}")
            doc["engine"] = dict(doc["engine"], engine_id=e["new"])
            data = canonical_line(doc)
            t = nd / f.relative_to(od)
            if t.is_file():
                if json.loads(t.read_bytes()).get("report") != doc.get("report"):
                    raise RelabelError(f"{t} exists with another answer than {f}")
                n_had += 1
                continue
            n_new += 1
            if write:
                t.parent.mkdir(parents=True, exist_ok=True)
                _write(t, data)
        if n_new:
            acts.append(f"furn_cache/{e['old']} -> {e['new']} ({fs}): {n_new} answers" + (f", {n_had} there already" if n_had else ""))
    return {"map": m["id"], "scratch": str(scratch), "actions": acts, "written": bool(write and acts)}


PROJECT_PARTS = ("cache/values", "cache/edits", "jobs")


def relabel_project(folder, map_name: str = "R3", write: bool = True, force_real: bool = False) -> dict:
    """The labels and the tools stamps of the map in a project's kept values (`cache/values/*.json`,
    `cache/edits/**/*.json`, `jobs/*/result/plans/*.json`): every string value equal to an old one becomes the new one.
    Refuses the studio's real projects (a folder named `STC_studio_projects` or inside one) unless `force_real` (the
    switch-over, after a backup)."""
    folder = Path(folder)
    for anc in [folder.resolve(), *folder.resolve().parents]:
        if anc.name.lower() == "stc_studio_projects" and not force_real:
            raise RelabelError(f"{folder} is in the studio's real projects ({anc}); give --force-real at the switch-over, after a backup")
    if not (folder / "project.json").is_file():
        raise RelabelError(f"{folder} is not a project folder (no project.json)")
    m = load_map(map_name)
    subs = _subs(m)
    files = []
    for part in PROJECT_PARTS:
        d = folder / part
        if not d.is_dir():
            continue
        for f in sorted(d.rglob("*.json")):
            rel = f.relative_to(folder).as_posix()
            if part == "jobs" and "/result/plans/" not in rel:
                continue
            files.append(f)
    acts = []
    for f in files:
        b = f.read_bytes()
        try:
            doc = json.loads(b)
        except ValueError:
            continue
        n = [0]
        doc2 = _swap(doc, subs, n)
        if not n[0]:
            continue
        acts.append(f"{f.relative_to(folder).as_posix()}: {n[0]} values")
        if write:
            indent = 1 if b.startswith(b"{\n") else None
            _write(f, json.dumps(doc2, ensure_ascii=False, indent=indent).encode("utf-8") + (b"\n" if b.endswith(b"\n") else b""))
    return {"map": m["id"], "project": str(folder), "actions": acts, "written": bool(write and acts)}


SET_CHANGE_FORMAT = "stc-set-change@1"
SET_CHANGE_RULES = ("complete-without-clearance-warning",)
CLEARANCE_WARNING = "interfere with clearance zones"


def load_set_change(name: str) -> dict:
    p = Path(name) if name.endswith(".json") else maps_dir() / f"{name}.json"
    doc = json.loads(p.read_bytes().decode("utf-8"))
    if doc.get("format") != SET_CHANGE_FORMAT:
        raise RelabelError(f"{p}: not a set change map ({SET_CHANGE_FORMAT})")
    if doc.get("rule") not in SET_CHANGE_RULES:
        raise RelabelError(f"{p}: unknown rule {doc.get('rule')!r}; known: {', '.join(SET_CHANGE_RULES)}")
    for side in ("old", "new"):
        if not ((doc.get(side) or {}).get("set") and (doc.get(side) or {}).get("stamp")):
            raise RelabelError(f"{p}: `{side}` must name a furniture set and a tools stamp")
    return doc


def carries(facts: dict | None) -> bool:
    """The rule `complete-without-clearance-warning`: whether the facts of a placed plan are the same under the old and
    the new furniture set of a set change that only adds fallback rules after the existing ones and lets a later rule
    win over one that completes a room with the Furnisher's clearance warning (the living room fallbacks of 8b81e91).

    True when the plan was measured with the furniture program without an error, every furnished room is complete, and
    no room that needed a fallback carries the warning. Then every room got its answer from the regular pieces (the
    first way tried, the same in both sets) or from a way of the old set that the new set tries in the same place and
    takes for the same reason. Everything else is measured again: a plan with a room left incomplete (a new rule may
    complete it), a fallback room with the warning (a later rule may win now), a plan without measures or without a
    furniture answer."""
    if not isinstance(facts, dict) or facts.get("furnished") is False:
        return False
    m = (facts.get("meas") or {}).get("m") if isinstance(facts.get("meas"), dict) else None
    if not isinstance(m, dict):
        return False
    apt = (m.get("apartment") or {}).get("furn2")
    if not isinstance(apt, dict) or apt.get("error") or apt.get("complete") is not True:
        return False
    rooms = m.get("rooms")
    rooms = list(rooms.values()) if isinstance(rooms, dict) else list(rooms or [])
    furnished = [r["furn2"] for r in rooms if isinstance(r, dict) and isinstance(r.get("furn2"), dict)]
    if not furnished:
        return False
    for f in furnished:
        if f.get("complete") is not True or f.get("error"):
            return False
        if f.get("fallback") and any(CLEARANCE_WARNING in str(w) for w in f.get("warnings") or []):
            return False
    return True


def set_change(home, map_name: str, write: bool = True) -> dict:
    """The facts of `home` (`archive/facts.sqlite`) brought from the old furniture set and tools stamp of a set change
    map to the new ones, in place:

    - a content row of the old set and stamp whose facts the map's rule carries (`carries`) is stored again with the new
      set and stamp under the content key the code computes for it, and the index rows onto it (and an older index row
      that holds such facts itself) are written under their new index keys;
    - every other content and index row of the old set and stamp is dropped: its plan is measured again by
      `stc archive facts build` (and by the studio when it places the plan), never read as a result of the new set;
    - the lists kept per old stamp are dropped (made again without measuring).

    The map's new stamp must be the stamp the code in force computes for the new set: the rule is proven for exactly
    that pair of codes. Rows of other sets and stamps are not touched. Run again it changes nothing. Returns
    {"map", "home", "actions", "written", "carried", "dropped"}."""
    import sqlite3   # noqa: F401  (the store's own module; named for the reader)
    from ..floorplan import compliance as CO
    from ..floorplan import tools as T
    home = Path(home)
    why = refuse(home)
    if why:
        raise RelabelError(why)
    m = load_set_change(map_name)
    old_set, old_stamp, new_set, new_stamp = m["old"]["set"], m["old"]["stamp"], m["new"]["set"], m["new"]["stamp"]
    have = T.tools_stamp(new_set)["id"]
    if have != new_stamp:
        raise RelabelError(f"the code in force gives the set {new_set} the tools stamp {have}, the map {m.get('id')} was made for {new_stamp}: "
                           "nothing is carried; measure again (stc archive facts build)")
    p = home / "archive" / "facts.sqlite"
    out = {"map": m.get("id"), "home": str(home), "actions": [], "written": False, "carried": 0, "dropped": 0}
    if not p.is_file():
        return out
    st = CO.FactsStore(p)
    db = st.db
    try:
        crow = list(db.execute("SELECT ckey, zones, made, data FROM content WHERE fset=? AND stamp=?", (old_set, old_stamp)))
        frow = list(db.execute("SELECT key, interior, shape, zones, made, data, ckey, over FROM facts WHERE fset=? AND stamp=?", (old_set, old_stamp)))
        lists = [k for (k,) in db.execute("SELECT key FROM lists") if f"|{old_stamp}|{old_set}|" in k]
        if not (crow or frow or lists):
            return out
        ck_new, c_drop = {}, 0
        for ck, zk, made, data in crow:
            f = st._unpack(data)
            if f.get("stamp") != old_stamp or f.get("furniture_set") != old_set or f.get("zones_key") != zk:
                raise RelabelError(f"facts.sqlite: content row {ck} does not carry the stamp, set and zones of its columns")
            if CO.content_key_of(f) != ck:
                raise RelabelError(f"facts.sqlite: content row {ck} is not under the key its facts give; nothing changed")
            if not carries(f):
                c_drop += 1
                continue
            f2 = dict(f, stamp=new_stamp, furniture_set=new_set)
            ck_new[ck] = (CO.content_key_of(f2), zk, made, f2)
        i_carry, i_drop = [], 0
        for k, interior, shape, zk, made, data, ck, over in frow:
            if k != CO.facts_key(interior, shape, old_stamp, old_set, zk):
                raise RelabelError(f"facts.sqlite: index row {k} is not under its own key; nothing changed")
            k2 = CO.facts_key(interior, shape, new_stamp, new_set, zk)
            if ck is not None:
                if ck in ck_new:
                    i_carry.append((k2, interior, shape, new_stamp, new_set, zk, made, None, ck_new[ck][0], over))
                else:
                    i_drop += 1
            else:
                f = st._unpack(data) if data is not None else None
                if carries(f) and f.get("stamp") == old_stamp and f.get("furniture_set") == old_set:
                    i_carry.append((k2, interior, shape, new_stamp, new_set, zk, made, st._pack(dict(f, stamp=new_stamp, furniture_set=new_set)), None, over))
                else:
                    i_drop += 1
        out["carried"], out["dropped"] = len(ck_new), c_drop
        out["actions"] = [f"archive/facts.sqlite: {old_set} at {old_stamp} -> {new_set} at {new_stamp}: {len(ck_new)} content rows and "
                          f"{len(i_carry)} index rows carried; {c_drop} content rows and {i_drop} index rows dropped, to be measured again; "
                          f"{len(lists)} lists dropped"]
        if not write:
            return out
        for ck, (ck2, zk, made, f2) in ck_new.items():
            db.execute("INSERT OR IGNORE INTO content VALUES (?,?,?,?,?,?)", (ck2, new_stamp, new_set, zk, made, st._pack(f2)))
        db.executemany("INSERT OR REPLACE INTO facts (key, interior, shape, stamp, fset, zones, made, data, ckey, over) VALUES (?,?,?,?,?,?,?,?,?,?)", i_carry)
        db.executemany("DELETE FROM facts WHERE key=?", [(r[0],) for r in frow])
        db.executemany("DELETE FROM content WHERE ckey=?", [(r[0],) for r in crow])
        db.executemany("DELETE FROM lists WHERE key=?", [(k,) for k in lists])
        db.commit()
        out["written"] = True
        return out
    finally:
        st.close()


def run_cli(a) -> int:
    import sys
    try:
        if getattr(a, "set_change", None):
            r = set_change(config.resolve_home(a.home).path, a.set_change, write=not a.check)
        elif getattr(a, "project", None):
            r = relabel_project(a.project, a.map, write=not a.check, force_real=a.force_real)
            r["home"] = r["project"]
        elif getattr(a, "scratch", None):
            r = relabel_scratch(a.scratch, a.map, write=not a.check)
            r["home"] = r["scratch"]
        else:
            r = relabel(config.resolve_home(a.home).path, a.map, write=not a.check)
    except RelabelError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    if a.json:
        print(json.dumps(r, indent=1))
    else:
        verb = "would change" if a.check else "changed"
        none = "nothing to change (no facts of the old set and stamp)" if getattr(a, "set_change", None) else "nothing to change (labels are the map's)"
        print(f"relabel {r['map']} on {r['home']}: " + (f"{verb}:" if r["actions"] else none))
        for x in r["actions"]:
            print(f"  {x}")
    return 1 if (a.check and r["actions"]) else 0
