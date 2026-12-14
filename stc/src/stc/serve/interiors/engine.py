"""The interior explorer's engine (ticket T008): the archive's placements in memory, judged by the rule set set in the
viewer (DECISIONS AR14, AP2).

Scope. The rows are the placements of the committed archive (`archive/tables/placements.jsonl`: every drawing as drawn,
the imported placements, the library members and the moved versions of AR24), 6,939 at the time of writing. Scope `all`
adds the placements of the rebuildable cache (the library's first-query candidates, AR25) of the brief asked for, loaded
on request (about 28,000 for A40-3S, about 1 GB more memory).

Judging. Every verdict goes through `Archive.judge` (the one judge of AR28 and AR31) with a compiled rule set whose rules
keep their per-placement results: a rule's result depends only on the rule (its JSON without the overlay mark) and the
placement's measures, so a slider change re-runs only the rule it changes, and a preset seen before is combined from
stored rule results. The combination itself (valid, gate, the second phase of rules reading the valid list, the
entrance requirement of AR31) is the library's own code, unchanged; `tests/unit/test_serve_interiors.py` checks the
result against a fresh `Archive.judge` for every placement of both briefs under every preset.

Status. The facets that do not depend on the active rule set (false positive, withdrawn, edited, gate exception, excluded
shape, rejected at design time, in library, superseded, accepted exception) are taken once per placement from
`stc.evals.status.Status.facets`; the label under the active rule set is `stc.evals.status.label` of those facets with
the active verdict.

Filters are rules (AP2): the Furnisher score range, door origin and every custom measure condition are rule entries
compiled by `stc.evals.rules` and evaluated like any rule (a not computable result does not pass a filter); provenance
filters (designer, model, prompt template, design-time rule set, archive, source, context) and status filters are
categorical over the stored facts.

Nothing here writes to the archive or the cache. `library_shape` and `library_brief` call `stc.evals.library` with
`measure=False`, so no first-query measuring is triggered; the library's own evaluation cache goes to
`scratch/library_cache/` (gitignored).
"""
from __future__ import annotations

import copy
import hashlib
import json
import re
import threading
import time
from collections import Counter, OrderedDict, defaultdict
from pathlib import Path

from ...archive import doors as D
from ...archive import provenance as P
from ...evals import rules as R
from ...evals import rulesets as RS
from ...evals.library import LazyArchive, Library
from ...evals.status import Archive, Evaluator, Status, _jsonl
from ...evals.status import label as status_label

PRESET_IDS = ("base-2026-10-13",)       # R5: the release rule sets went with the releases (IN71)
NO_BRIEF = "(none)"
STATIC_FACETS = ("false_positive", "withdrawn", "accepted_exception", "excluded_shape", "edited", "rejected_at_design_time",
                 "superseded")
DOOR_ORIGINS = ("designed", "inferred", "app")
PROV_KEYS = ("designer", "model", "prompt", "dt_ruleset", "archive", "source", "context", "tool")
RULE_FIELDS_IGNORED = ("overlay",)     # marks of the overlay chain; they do not change what a rule computes
FILTER_OPS = (">=", "<=", "==", "!=", ">", "<", "in", "not_in")
SNAPSHOT_FORMAT = "explorer-snapshot-1"
_RECORD_RE = re.compile(r"[a-z]\d{2,4}")
_CTX_RE = re.compile(r"(E1\d|task_0\d)")


def _sha(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()


def rule_key(rule: dict) -> str:
    """What a rule computes, as a key: its JSON without the overlay mark."""
    return _sha({k: v for k, v in rule.items() if k not in RULE_FIELDS_IGNORED})


class MemArchive(LazyArchive):
    """A `LazyArchive` (measure families read shard by shard) that keeps the measure dicts of the loaded placements in
    memory; `measure_dict` returns a fresh copy as the parent does."""

    def __init__(self, root, versions=None, cache=True):
        super().__init__(root, versions, cache)
        self.mem: dict[str, dict] = {}

    def measure_dict(self, pl_id: str) -> dict:
        m = self.mem.get(pl_id)
        if m is None:
            return super().measure_dict(pl_id)
        return copy.deepcopy(m)

    def load(self, pl_ids, committed: bool = False) -> int:
        """Load the measure dicts of `pl_ids`; returns how many were new. With `committed`, the families are read from the
        committed archive alone (`Archive(cache=False)`, a few seconds for the whole archive) for every placement whose
        geom, furn and qual records are all there; any other placement is read shard by shard through archive and cache
        (the parent's `measure_dict`, in pl_id order so each shard is read once)."""
        todo = sorted(set(pl_ids) - set(self.mem))
        rest = todo
        if committed and todo:
            ca = Archive(self.root, self._versions, cache=False)
            fams = {f: ca.measures(f) for f in ("geom", "furn", "qual") if ca.version(f)}
            rest = []
            for pl in todo:
                if pl in ca.placements and all(pl in fm for fm in fams.values()):
                    self.mem[pl] = ca.measure_dict(pl)
                else:
                    rest.append(pl)
            del ca, fams
        for pl in rest:
            self.mem[pl] = super().measure_dict(pl)
        for fam in ("geom", "furn", "qual"):
            ms = self.measures(fam)
            if hasattr(ms, "forget"):
                ms.forget()
        return len(todo)


class _EngineEvaluator(Evaluator):
    """`stc.evals.status.Evaluator` answered from the engine (the same judge, rule results kept), so `Status.facets` over
    thousands of placements does not reread and rehash the rule set for each one."""

    def __init__(self, eng: "Engine"):
        super().__init__(eng.a)
        self.eng = eng
        self._by_id: dict[str, tuple[str, dict]] = {}

    def _doc(self, rs) -> tuple[str, dict]:
        if isinstance(rs, str):
            if rs not in self._by_id:
                doc = self.a.ruleset(rs)
                self._by_id[rs] = (RS.ruleset_hash(doc), doc)
            return self._by_id[rs]
        return RS.ruleset_hash(rs), rs

    def compiled(self, rs):
        h, doc = self._doc(rs)
        return h, None

    def evaluate(self, rs, pl_id):
        h, doc = self._doc(rs)
        return self.eng.judge_many(doc, [pl_id])[pl_id]


class _CachedRule:
    """A compiled rule whose per-placement results are kept in `store` (rules reading the valid list are never kept:
    their result depends on the rule set)."""

    __slots__ = ("c", "rid", "uses_valid", "store")

    def __init__(self, c, store: dict):
        self.c, self.rid, self.uses_valid, self.store = c, c.rid, c.uses_valid, store

    def run(self, ctx):
        if self.uses_valid:
            return self.c.run(ctx)
        pl = ctx.m["placement"]["pl_id"]
        r = self.store.get(pl)
        if r is None:
            r = self.c.run(ctx)
            self.store[pl] = r
        st, items, nc = r
        # the rule-set combination extends the items of a rule id given in two versions (DOOR 1 and 2): hand out copies
        return st, (list(items) if items else items), (list(nc) if nc else nc)


class Engine:
    """The explorer's state over one STC_HOME. Thread use: the server serialises calls into this module."""

    def __init__(self, home: Path, *, preload: bool = True):
        self.home = Path(home)
        self.a = MemArchive(self.home)
        self.ready = threading.Event()
        self.error: str | None = None
        self.load_seconds: float | None = None
        self._rule_store: OrderedDict[str, dict] = OrderedDict()   # rule key -> {pl: (status, items, nc)}
        self._results: OrderedDict[str, dict] = OrderedDict()      # rule-set hash -> {pl: judge result}
        self._docs: dict[str, dict] = {}
        self._crs: dict[str, R.CompiledRuleSet] = {}
        self._lib: Library | None = None
        self._lock = threading.RLock()
        self.rows: dict[str, dict] = {}
        self.static: dict[str, dict] = {}
        self.scopes: dict[str, set] = {"archive": set()}
        if preload:
            threading.Thread(target=self._load, name="stc-interiors-load", daemon=True).start()

    # ------------------------------------------------------------------------------------------------ loading ------
    def _load(self):
        try:
            self.load()
        except Exception as e:     # reported by every call (`wait`)
            import traceback
            self.error = f"{e!r}\n{traceback.format_exc()}"
            self.ready.set()

    def wait(self, timeout: float | None = 600):
        if not self.ready.is_set():
            if not self.ready.wait(timeout):
                raise TimeoutError("the explorer is still loading the archive")
        if self.error:
            raise RuntimeError(f"loading the archive failed: {self.error}")

    def load(self):
        t0 = time.time()
        with self._lock:
            a = self.a
            committed = [r["pl_id"] for r in _jsonl(a.root / "tables" / "placements.jsonl")]
            snap = self._read_snapshot()
            if snap is not None:
                a.mem.update(snap["mem"])
            a.load(committed, committed=True)
            self.scopes["archive"] = set(committed)
            self._index_static()
            for rid in PRESET_IDS:                     # every preset judged once: a preset change is then a lookup
                self.judge_many(self.a.ruleset(rid), sorted(committed))
            if snap is not None:
                self.rows.update(snap["rows"])
                self.static.update(snap["static"])
            self._add_rows(committed)
            if snap is None:
                self._write_snapshot(committed)
        self.load_seconds = round(time.time() - t0, 2)
        self.ready.set()

    # ---- start-up snapshot (scratch/explorer_cache/, gitignored; never authoritative) -------------------------------
    def _fingerprint(self) -> str:
        """Size and time of every table, measure, release and rule-set file of the archive and the cache, the authored
        rule data and the code that builds measure dicts, rows and facets: any change gives a new snapshot."""
        fp = [SNAPSHOT_FORMAT, str(self.a.root.resolve())]
        roots = [self.a.root] + ([self.a.cache_root] if self.a.cache_root is not None and self.a.cache_root.exists() else [])
        for r in roots:
            for sub in ("tables", "measures", "releases", "rulesets"):
                d = r / sub
                if d.exists():
                    for q in sorted(d.rglob("*")):
                        if q.is_file():
                            st = q.stat()
                            fp.append([str(q.relative_to(r.parent)), st.st_size, st.st_mtime_ns])
        pkg = Path(__file__).resolve().parents[2]
        for q in sorted(list((pkg / "evals").rglob("*.py")) + list((pkg / "archive").rglob("*.py")) + list((pkg / "data").rglob("*.json"))
                        + [Path(__file__)]):
            st = q.stat()
            fp.append([q.name, st.st_size, st.st_mtime_ns])
        return _sha(fp)[:32]

    def _snapshot_path(self) -> Path:
        from ... import config
        return config.scratch_dir() / "explorer_cache" / f"{self._fingerprint()}.pickle"

    def _read_snapshot(self) -> dict | None:
        import pickle
        try:
            p = self._snapshot_path()
            if not p.is_file():
                return None
            with open(p, "rb") as fh:
                snap = pickle.load(fh)
            return snap if snap.get("format") == SNAPSHOT_FORMAT else None
        except Exception:
            return None

    def _write_snapshot(self, committed) -> None:
        import pickle
        try:
            p = self._snapshot_path()
            p.parent.mkdir(parents=True, exist_ok=True)
            for old in p.parent.glob("*.pickle"):
                old.unlink()
            keep = set(committed)
            snap = {"format": SNAPSHOT_FORMAT, "mem": {k: v for k, v in self.a.mem.items() if k in keep},
                    "rows": {k: v for k, v in self.rows.items() if k in keep}, "static": {k: v for k, v in self.static.items() if k in keep}}
            tmp = p.with_suffix(".tmp")
            with open(tmp, "wb") as fh:
                pickle.dump(snap, fh, protocol=pickle.HIGHEST_PROTOCOL)
            tmp.replace(p)
        except Exception:
            pass

    def _index_static(self):
        a = self.a
        self.bos = a.brief_of_shape
        self.links_of_shape: dict[str, list[dict]] = defaultdict(list)
        for l in a.shape_links:
            if l.get("version"):
                self.links_of_shape[l["shape_id"]].append({"brief": l["brief"], "version": l.get("version"), "record": l["record"]})
        self.occ_by_hash: dict[str, list[str]] = defaultdict(list)
        for oid, o in a.occurrences.items():
            self.occ_by_hash[o["hash"]].append(oid)
        self.occ_of_pl: dict[str, set] = defaultdict(set)
        for oid, o in a.occurrences.items():
            for pl in {a.pl_as_checked(oid), a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym"))} - {None}:
                self.occ_of_pl[pl].add(oid)
        self.snapped_from: dict[str, str] = {}     # moved version (AR24) -> original drawn hash
        for l in a.lineage:
            if l.get("relation") == "doors_snapped":
                c, p = (l.get("child") or {}).get("hash"), (l.get("parent") or {}).get("hash")
                if c and p:
                    self.snapped_from[c] = p
        self._shape_cache: dict[str, dict] = {}
        self.status = Status(a, _EngineEvaluator(self))

    def shape(self, sid: str) -> dict:
        if sid not in self._shape_cache:
            self._shape_cache[sid] = self.a.shape(sid)
        return self._shape_cache[sid]

    def context_of_shape(self, sid: str) -> str:
        try:
            s = self.shape(sid)
        except FileNotFoundError:
            return "?"
        found = sorted({m.group(1) for o in s.get("origins") or [] if (m := _CTX_RE.search(str(o.get("path", ""))))})
        return "+".join(found) if found else "?"

    def _occurrences_of(self, pl: str, p: dict) -> list[str]:
        """The occurrences of a placement: those checked as it (as `stc archive query` maps them) and every occurrence of
        its drawing (the drawn hash; for a moved version of AR24, its original's), so a release placement in another shape
        and a moved version show who drew the design."""
        ids = set(self.occ_of_pl.get(pl, ()))
        h = p["drawn_hash"]
        ids |= set(self.occ_by_hash.get(h, ()))
        orig = self.snapped_from.get(h) or self.snapped_from.get(p["hash"])
        if orig:
            ids |= set(self.occ_by_hash.get(orig, ()))
        return sorted(ids)

    def _add_rows(self, pls):
        a = self.a
        for pl in pls:
            if pl in self.rows:
                continue
            p = a.placements[pl]
            m = a.mem[pl]
            sid = p["shape_id"]
            sh = m.get("shape") or {}
            ap = m.get("apartment") or {}
            fur = ap.get("furnisher") or {}
            occs = self._occurrences_of(pl, p)
            prov: dict[str, set] = {k: set() for k in PROV_KEYS}
            times, dtc = [], set()
            for oid in occs:
                o = a.occurrences[oid]
                w = o.get("who") or {}
                prov["designer"].add(w.get("designer_kind"))
                prov["model"].add(w.get("model"))
                prov["tool"].add(w.get("tool"))
                prov["prompt"].add((o.get("inputs") or {}).get("prompt_template"))
                prov["dt_ruleset"].add((o.get("design_time_ruleset") or {}).get("id"))
                prov["archive"].add(o.get("archive"))
                prov["source"].add(P.source_of(o))
                if o.get("time"):
                    times.append(o["time"])
                if (o.get("design_time_check") or {}).get("status"):
                    dtc.add(o["design_time_check"]["status"])
            prov["context"] = {self.context_of_shape(sid)}
            briefs = self.bos.get(sid, [])
            moved = p["drawn_hash"] in self.snapped_from or p["hash"] in self.snapped_from
            self.rows[pl] = {
                "pl_id": pl, "hash": p["hash"], "drawn_hash": p["drawn_hash"], "shape_id": sid, "sym": p["sym"],
                "drawn_sym": p.get("drawn_sym"), "type": (sh.get("type") or ap.get("type")),
                "briefs": briefs or [NO_BRIEF], "records": sorted({f"{l['brief']} {l['record']}" for l in self.links_of_shape.get(sid, [])}),
                "record_ids": sorted({l["record"] for l in self.links_of_shape.get(sid, [])}),
                "score": fur.get("score"), "complete": fur.get("complete"), "area_m2": ap.get("area_m2"),
                "n_rooms": ap.get("n_rooms"), "door_origins": dict(ap.get("door_origins") or {}),
                "doors_moved": moved, "completed": bool(p.get("completed")),
                "W": (self.shape(sid) or {}).get("W"), "H": (self.shape(sid) or {}).get("H"),
                "labels": (m.get("placement") or {}).get("type_labels"),
                "prov": {k: sorted(x for x in v if x) for k, v in prov.items()},
                "occurrences": occs, "first_time": min(times) if times else None,
                "design_time_check": sorted(dtc),
                "protocol": p["drawn_hash"] in a.protocol_drawings,
            }
            f = self.status.facets(pl, None)
            self.static[pl] = {k: f.get(k) for k in STATIC_FACETS}

    def ensure_scope(self, scope: str, brief: str | None) -> set:
        """The placements of a scope: `archive` (committed), or `all` (committed plus the cache placements of `brief`)."""
        if scope == "archive":
            return self.scopes["archive"]
        if scope != "all":
            raise ValueError(f"scope {scope!r}: archive or all")
        key = f"all:{brief or '*'}"
        if key not in self.scopes:
            with self._lock:
                want = [k for k, p in self.a.placements.items()
                        if brief in (None, "", "*") or brief in (self.bos.get(p["shape_id"]) or [NO_BRIEF])]
                geom = self.a.measures("geom")
                want = [k for k in want if k in self.a.mem or k in geom]
                self.a.load(want)
                self._add_rows(want)
                self.scopes[key] = set(want) | self.scopes["archive"]
        return self.scopes[key]

    # ------------------------------------------------------------------------------------------------ rule sets ------
    def presets(self) -> list[dict]:
        out = []
        for rid in PRESET_IDS:
            doc = self.a.ruleset(rid)
            out.append({"id": rid, "title": doc.get("title"), "release_of": None, "hash": RS.ruleset_hash(doc)})
        return out

    def resolve(self, spec: dict | None) -> dict:
        """The active rule set: `{"preset": id, "set": [...], "drop": [...], "add": [...]}` (the overlay format of
        `stc.evals.rulesets`; an empty overlay is the preset itself)."""
        spec = spec or {}
        preset = spec.get("preset") or "base-2026-10-13"
        if preset not in RS.ruleset_ids():
            raise ValueError(f"unknown rule set {preset!r}; presets: {', '.join(PRESET_IDS)}")
        ov = {k: spec[k] for k in ("set", "drop", "add") if spec.get(k)}
        base = self.a.ruleset(preset)
        if not ov:
            return base
        ov = {"overlay": "viewer", "base": preset, **ov}
        return RS.apply_overlay(base, ov)

    def _compiled(self, doc: dict) -> R.CompiledRuleSet:
        crs = R.compile_ruleset(doc)
        wrap = {}
        for c in crs.compiled:
            k = rule_key(c.rule)
            st = self._rule_store.get(k)
            if st is None:
                st = self._rule_store[k] = {}
            self._rule_store.move_to_end(k)
            wrap[id(c)] = _CachedRule(c, st)
        while len(self._rule_store) > 150:
            self._rule_store.popitem(last=False)
        crs._first = [wrap[id(c)] for c in crs._first]
        crs._second = [wrap[id(c)] for c in crs._second]
        return crs

    def judge_many(self, doc: dict, pls) -> dict[str, dict]:
        """{pl: result of `Archive.judge`} under a resolved rule set, from the rule store where it can."""
        h = RS.ruleset_hash(doc)
        got = self._results.get(h)
        if got is None:
            got = self._results[h] = {}
            self._docs[h] = doc
        self._results.move_to_end(h)
        while len(self._results) > 6:
            old, _ = self._results.popitem(last=False)
            self._docs.pop(old, None)
            self._crs.pop(old, None)
        todo = [pl for pl in pls if pl not in got]
        if todo:
            crs = self._crs.get(h)
            if crs is None:
                crs = self._crs[h] = self._compiled(doc)
            judge, mem = self.a.judge, self.a.mem
            for pl in todo:
                got[pl] = judge(crs, doc, pl, mem[pl])
        return {pl: got[pl] for pl in pls}

    # ------------------------------------------------------------------------------------------------ filters --------
    def filter_rules(self, flt: dict) -> list[dict]:
        """The measure filters as rule entries (AP2): Furnisher score range, door origin, custom conditions."""
        out = []
        if flt.get("score_min") not in (None, ""):
            out.append({"rule": "filter:score_min", "level": "apartment", "measure": "apartment.furnisher.score", "op": ">=",
                        "param": float(flt["score_min"]), "title": "Furnisher score at least"})
        if flt.get("score_max") not in (None, ""):
            out.append({"rule": "filter:score_max", "level": "apartment", "measure": "apartment.furnisher.score", "op": "<=",
                        "param": float(flt["score_max"]), "title": "Furnisher score at most"})
        for o in flt.get("door_origin") or []:
            if o not in DOOR_ORIGINS:
                raise ValueError(f"door origin {o!r}: one of {', '.join(DOOR_ORIGINS)}")
            out.append({"rule": f"filter:door_origin:{o}", "level": "apartment", "measure": f"apartment.door_origins.{o}", "op": ">=",
                        "param": 1, "title": f"has a door of origin {o}"})
        for o in flt.get("door_origin_not") or []:
            if o not in DOOR_ORIGINS:
                raise ValueError(f"door origin {o!r}: one of {', '.join(DOOR_ORIGINS)}")
            # a missing count is no door of that origin: `not (count >= 1)` would be not computable, so test the doors
            out.append({"rule": f"filter:no_door_origin:{o}", "level": "door", "measure": "door.origin", "op": "!=",
                        "param": o, "title": f"no door of origin {o}"})
        if flt.get("furnisher_complete") in (True, "true", "yes"):
            out.append({"rule": "filter:furnisher_complete", "level": "apartment", "measure": "apartment.furnisher.complete",
                        "op": "==", "param": True, "title": "every room furnished"})
        for i, c in enumerate(flt.get("rules") or []):
            path, op, val = c.get("path", "").strip(), c.get("op", "").strip(), c.get("value")
            if op not in FILTER_OPS:
                raise ValueError(f"filter {path}: operator {op!r}, use one of {' '.join(FILTER_OPS)}")
            scope = path.split(".", 1)[0]
            level = {"room": "room", "door": "door", "pair": "room_pair"}.get(scope, "apartment")
            if isinstance(val, str):
                try:
                    val = json.loads(val)
                except json.JSONDecodeError:
                    pass
            r = {"rule": f"filter:{i}", "level": level, "measure": path, "op": op, "param": val, "title": f"{path} {op} {val}"}
            R.compile_rule(r)      # raises a RuleError (a ValueError) on a bad path
            out.append(r)
        return out

    def _filter_pass(self, rules: list[dict], pls) -> set:
        """Placements every filter rule passes (fail, not computable and not applicable do not pass)."""
        keep = set(pls)
        for r in rules:
            c = R.compile_rule(r)
            k = rule_key(r)
            st = self._rule_store.setdefault(k, {})
            cr = _CachedRule(c, st)
            mem = self.a.mem
            nxt = set()
            for pl in keep:
                s, _, _ = cr.run(R.Ctx(mem[pl]))
                if s == "pass":
                    nxt.add(pl)
            keep = nxt
        return keep

    @staticmethod
    def _any(vals, want) -> bool:
        return bool(set(vals) & set(want))

    def rows_in(self, scope: str, brief: str | None) -> list[str]:
        pls = self.ensure_scope(scope, brief if scope == "all" else None)
        if brief in (None, "", "*"):
            return sorted(pls)
        return sorted(pl for pl in pls if brief in self.rows[pl]["briefs"])

    def label_of(self, pl: str, res: dict) -> str | None:
        return status_label({**self.static[pl], "passed": res["passed"]})

    def evaluate(self, req: dict) -> dict:
        """The list view: counts, facets and a page of rows under the active rule set and filters."""
        self.wait()
        t0 = time.perf_counter()
        brief = req.get("brief") or None
        scope = req.get("scope") or "archive"
        flt = req.get("filters") or {}
        doc = self.resolve(req.get("ruleset"))
        t_res = time.perf_counter()
        with self._lock:
            pool = self.rows_in(scope, brief)
            t_scope = time.perf_counter()
            res = self.judge_many(doc, pool)
            t_judge = time.perf_counter()
            labels = {pl: self.label_of(pl, res[pl]) for pl in pool}
            # categorical filters
            keep = []
            text = (flt.get("text") or "").strip().lower()
            for pl in pool:
                r = self.rows[pl]
                if flt.get("type") and r["type"] not in flt["type"]:
                    continue
                if flt.get("shape") and not any(r["shape_id"].startswith(s) or s in r["record_ids"] for s in _list(flt["shape"])):
                    continue
                if any(flt.get(k) and not self._any(r["prov"][k], _list(flt[k])) for k in PROV_KEYS):
                    continue
                if flt.get("doors_moved") in ("yes", "no") and r["doors_moved"] != (flt["doors_moved"] == "yes"):
                    continue
                if flt.get("status"):
                    st = labels[pl] or "none"
                    if st not in flt["status"]:
                        continue
                if flt.get("badge"):
                    bad = False
                    for b in _list(flt["badge"]):
                        neg = b.startswith("!")
                        v = bool(self.static[pl].get(b.lstrip("!")))
                        if v == neg:
                            bad = True
                    if bad:
                        continue
                if flt.get("failed_rule"):
                    if not set(_list(flt["failed_rule"])) & set(res[pl]["failed"]):
                        continue
                if text:
                    if _RECORD_RE.fullmatch(text):          # a record id (C231, S002): the record only, not a hex prefix
                        if not any(text == x.lower() for x in r["record_ids"]):
                            continue
                    elif not (pl.startswith(text) or r["hash"].startswith(text) or r["drawn_hash"].startswith(text)
                              or r["shape_id"].startswith(text)):
                        continue
                keep.append(pl)
            frules = self.filter_rules(flt)
            if frules:
                ok = self._filter_pass(frules, keep)
                keep = [pl for pl in keep if pl in ok]
            t_filter = time.perf_counter()
            counts = Counter(labels[pl] or "none" for pl in keep)
            passed = sum(1 for pl in keep if res[pl]["passed"])
            failed_by_rule = Counter(rid for pl in keep for rid in res[pl]["failed"])
            facets = self._facets(pool)
            # sort and page
            sort = req.get("sort") or "status"
            keep = self._sort(keep, sort, res, labels)
            off, lim = int(req.get("offset") or 0), int(req.get("limit") or 60)
            page = [self._row_out(pl, res[pl], labels[pl]) for pl in keep[off:off + lim]]
        t1 = time.perf_counter()
        return {
            "ruleset": self.ruleset_summary(doc, self.a.ruleset((req.get("ruleset") or {}).get("preset") or "base-2026-10-13")),
            "scope": {"scope": scope, "brief": brief, "n": len(pool)},
            "counts": {"scope": len(pool), "filtered": len(keep), "passed": passed, "not_passed": len(keep) - passed,
                       "by_label": dict(counts), "failed_by_rule": dict(failed_by_rule.most_common()),
                       "passed_in_scope": sum(1 for pl in pool if res[pl]["passed"])},
            "filter_rules": frules,
            "facets": facets,
            "rows": page, "offset": off, "limit": lim, "sort": sort,
            "timing_ms": {"resolve": round((t_res - t0) * 1000, 1), "scope": round((t_scope - t_res) * 1000, 1),
                          "judge": round((t_judge - t_scope) * 1000, 1), "filter": round((t_filter - t_judge) * 1000, 1),
                          "total": round((t1 - t0) * 1000, 1)},
        }

    def _sort(self, pls, sort, res, labels):
        order = {"passed": 0, "edited": 2, "false_positive": 3, "rejected": 4, "excluded_shape": 5}
        rows = self.rows

        def score(pl):
            s = rows[pl]["score"]
            return -(s if isinstance(s, (int, float)) else -1)
        if sort == "score":
            return sorted(pls, key=lambda pl: (score(pl), pl))
        if sort == "time":
            return sorted(pls, key=lambda pl: (rows[pl]["first_time"] or "~", pl))
        if sort == "shape":
            return sorted(pls, key=lambda pl: (rows[pl]["record_ids"][:1] or ["~"], rows[pl]["shape_id"], score(pl), pl))
        if sort == "failed":
            return sorted(pls, key=lambda pl: (len(res[pl]["failed"]), score(pl), pl))
        return sorted(pls, key=lambda pl: (order.get(labels[pl] or "", 9), score(pl), pl))

    def _facets(self, pool) -> dict:
        out = {k: Counter() for k in PROV_KEYS}
        out["type"] = Counter()
        out["door_origin"] = Counter()
        out["doors_moved"] = Counter()
        out["badge"] = Counter()
        for pl in pool:
            r = self.rows[pl]
            for k in PROV_KEYS:
                for v in r["prov"][k] or ["(unknown)"]:
                    out[k][v] += 1
            out["type"][r["type"]] += 1
            for o, n in r["door_origins"].items():
                if n:
                    out["door_origin"][o] += 1
            out["doors_moved"]["yes" if r["doors_moved"] else "no"] += 1
            for b in STATIC_FACETS:
                if self.static[pl].get(b):
                    out["badge"][b] += 1
        return {k: dict(v.most_common()) for k, v in out.items()}

    def _row_out(self, pl, res, lab) -> dict:
        r = self.rows[pl]
        st = self.static[pl]
        badges = []
        if st.get("rejected_at_design_time"):
            badges.append("rejected at design time")
        if st.get("withdrawn"):
            badges.append("withdrawn")
        if r["doors_moved"]:
            badges.append("moved doors")
        return {k: r[k] for k in ("pl_id", "hash", "drawn_hash", "shape_id", "sym", "type", "briefs", "records", "score", "complete",
                                  "area_m2", "n_rooms", "door_origins", "doors_moved", "W", "H", "labels", "first_time", "protocol")} | {
            "designer": r["prov"]["designer"], "model": r["prov"]["model"], "context": r["prov"]["context"],
            "dt_ruleset": r["prov"]["dt_ruleset"], "label": lab, "passed": res["passed"], "failed": res["failed"],
            "not_computable": res["not_computable"], "badges": badges, "false_positive": st.get("false_positive") or [],
            "gate_exception": False}      # R5: no gate exception without a release; the field stays for the page

    # ------------------------------------------------------------------------------------------------ rule set view --
    def ruleset_summary(self, doc: dict, base: dict | None = None) -> dict:
        """The rule set for the editor: each rule with where it counts, its parameters (numbers as sliders, lists and
        by-room-type maps as their entries) and the leaves of a boolean rule with a numeric parameter."""
        rules = []
        valid, gate = set(doc.get("valid") or []), set(doc.get("gate") or [])
        for r in doc.get("rules") or []:
            rid = r["rule"]
            e = {"rule": rid, "version": r.get("version"), "title": r.get("title"), "level": r.get("level", "apartment"),
                 "in": "valid" if rid in valid else ("gate" if rid in gate else "none"), "measure": r.get("measure"),
                 "op": r.get("op"), "unit": r.get("unit"), "range": r.get("range"), "builtin": r.get("builtin"),
                 "applies_to": r.get("applies_to"), "overlaid": bool(r.get("overlay")), "params": []}
            if "param" in r:
                e["params"] += _param_entries(r["param"], r.get("range"), None, r.get("measure"))
            for lf in _leaves(r):
                if isinstance(lf.get("param"), (int, float)) and not isinstance(lf.get("param"), bool):
                    e["params"] += _param_entries(lf["param"], None, lf["measure"], lf["measure"], op=lf.get("op"))
            if base is not None:
                b = next((x for x in base.get("rules") or [] if x["rule"] == rid and x.get("version") == r.get("version")), None)
                bp = []
                if b is not None:
                    if "param" in b:
                        bp += _param_entries(b["param"], b.get("range"), None, b.get("measure"))
                    for lf in _leaves(b):
                        if isinstance(lf.get("param"), (int, float)) and not isinstance(lf.get("param"), bool):
                            bp += _param_entries(lf["param"], None, lf["measure"], lf["measure"], op=lf.get("op"))
                bv = {(x["leaf"], x["key"]): x["value"] for x in bp}
                for x in e["params"]:
                    x["base"] = bv.get((x["leaf"], x["key"]))
            rules.append(e)
        if base is not None:
            have = {r["rule"] for r in rules}
            for b in base.get("rules") or []:
                if b["rule"] not in have:
                    rules.append({"rule": b["rule"], "version": b.get("version"), "title": b.get("title"), "level": b.get("level", "apartment"),
                                  "in": "dropped", "params": [], "dropped": True})
                    have.add(b["rule"])
        return {"id": doc.get("ruleset"), "hash": RS.ruleset_hash(doc), "title": doc.get("title"),
                "base": (doc.get("base") or {}).get("ruleset"), "root": doc.get("root", doc.get("ruleset")),
                "overlays": [o.get("overlay") for o in doc.get("overlays") or []],
                "valid": doc.get("valid"), "gate": doc.get("gate"), "rules": rules}

    # ------------------------------------------------------------------------------------------------ one placement --
    def placement(self, req: dict) -> dict:
        """Everything about one placement under the active rule set: plan, rule results per room with values, Furnisher,
        apartment measures, provenance, status, and the other placements of its shape."""
        from ...evals.evals import evals
        self.wait()
        pl = _full_pl(self, req.get("pl_id") or "")
        doc = self.resolve(req.get("ruleset"))
        with self._lock:
            if pl not in self.rows:
                self.a.load([pl])
                self._add_rows([pl])
            ev = evals(pl, doc, archive=self.a)
            res = self.judge_many(doc, [pl])[pl]
            if res["passed"] != ev["passed"] or res["failed"] != ev["failed"]:
                raise RuntimeError(f"{pl}: the explorer's verdict differs from stc.evals.evals ({res['failed']} vs {ev['failed']})")
            m = self.a.mem[pl]
            r = self.rows[pl]
            plan = self.plan(pl)
            out = {
                "pl_id": pl, "row": self._row_out(pl, res, self.label_of(pl, res)), "plan": plan,
                "evals": ev, "room_rules": self.room_rule_matrix(doc, res, m),
                "facets": self.status.facets(pl, doc), "provenance": self.provenance(pl),
                "shape": self.shape_info(r["shape_id"]), "alternatives": self.alternatives(pl, doc, req.get("brief")),
                "ruleset": {"id": doc.get("ruleset"), "hash": RS.ruleset_hash(doc)},
            }
        return out

    def plan(self, pl: str) -> dict:
        """The plan in the shape frame (y up, grid units of 0.625 m): rooms (cells, type, area), doors (origin, form,
        points or sides), windows, the shape's sides (facade, party, core), its door wall and app door."""
        a = self.a
        p = a.placements[pl]
        m = a.mem[pl]
        sh = self.shape(p["shape_id"])
        W, H = sh["W"], sh["H"]
        rooms = []
        try:
            lay = D.placed_layout(a.drawing(p["hash"]), p["sym"])
        except Exception:
            lay = None
        cells_by_char = defaultdict(list)
        legend = {}
        if lay is not None:
            legend = lay.get("legend") or {}
            for r_i, row in enumerate(lay["grid"]):
                y = H - 1 - r_i
                for x, ch in enumerate(row):
                    if ch != "#":
                        cells_by_char[ch].append([x, y])
        meas = {r["char"]: r for r in m.get("rooms") or []}
        for ch in sorted(cells_by_char):
            mr = meas.get(ch, {})
            fu = mr.get("furnisher") or {}
            rooms.append({"char": ch, "type": legend.get(ch, mr.get("type")), "cells": cells_by_char[ch], "area_m2": mr.get("area_m2"),
                          "windows_m": mr.get("windows_m"), "furnisher_score": fu.get("score"), "furnisher_complete": fu.get("complete")})
        doors = []
        for d in m.get("doors") or []:
            doors.append({k: d.get(k) for k in ("index", "kind", "origin", "form", "at", "point_m", "room", "from", "target_type",
                                                 "from_type", "n_sides", "inference")})
        return {"W": W, "H": H, "grid_m": 0.625, "cells": sh["cells"], "sides": sh.get("sides"),
                "door_wall": (sh.get("door_wall") or {}).get("sides"), "app_door": (sh.get("app_door") or {}).get("sides"),
                "rooms": rooms, "doors": doors, "labels": (m.get("placement") or {}).get("type_labels"),
                "drawing_frame": {"sym": p["sym"], "drawn_sym": p.get("drawn_sym")}}

    def room_rule_matrix(self, doc: dict, res: dict, m: dict) -> dict:
        """Rules per room with values: for each room-level rule, each room's measured value, the parameter for its type and
        its status (fail when an item of the rule names the room, not applicable when the rule's room types exclude it)."""
        rooms = m.get("rooms") or []
        out = []
        seen = set()
        for r in doc.get("rules") or []:
            if r.get("level", "apartment") != "room" or r["rule"] in seen:
                continue
            seen.add(r["rule"])
            x = res["rules"].get(r["rule"]) or {}
            fails = {it.get("room"): it for it in x.get("items") or [] if it.get("room")}
            types = set((r.get("applies_to") or {}).get("room_types") or [])
            cells = []
            for rm in rooms:
                ch, typ = rm["char"], rm.get("type")
                if types and typ not in types:
                    cells.append({"room": ch, "status": "not_applicable"})
                    continue
                val, par = None, None
                if r.get("measure", "").startswith("room."):
                    val = _walk(rm, r["measure"][5:])
                    par = r.get("param")
                    if isinstance(par, dict) and "by_room_type" in par:
                        par = par["by_room_type"].get(typ)
                it = fails.get(ch)
                if it is not None:
                    val = it.get("value", val)
                    par = it.get("param", par)
                status = "fail" if it is not None else ("not_computable" if x.get("status") == "not_computable" else "pass")
                cells.append({"room": ch, "status": status, "value": val, "param": par, "deficit": (it or {}).get("deficit")})
            out.append({"rule": r["rule"], "title": r.get("title"), "measure": r.get("measure"), "op": r.get("op"),
                        "status": x.get("status"), "rooms": cells})
        return {"rooms": [{"char": rm["char"], "type": rm.get("type"), "area_m2": rm.get("area_m2")} for rm in rooms], "rules": out}

    def provenance(self, pl: str) -> dict:
        a = self.a
        r = self.rows[pl]
        occs = []
        for oid in r["occurrences"]:
            o = a.occurrences[oid]
            occs.append({"occ_id": oid, "hash": o["hash"], "kind": o.get("kind"), "time": o.get("time"), "archive": o.get("archive"),
                         "who": o.get("who"), "inputs": {k: (o.get("inputs") or {}).get(k) for k in ("brief_id", "prompt_template", "shape_id", "apt_type")},
                         "design_time_ruleset": (o.get("design_time_ruleset") or {}).get("id"),
                         "design_time_check": o.get("design_time_check"), "run": o.get("run"), "outcome": o.get("outcome"),
                         "lineage": o.get("lineage"), "quality": o.get("quality"), "record": o.get("record"),
                         "checked_as_this_placement": oid in self.occ_of_pl.get(pl, ()),
                         "source": (o.get("source_ref") or {}).get("path")})
        occs.sort(key=lambda o: (o["time"] or "", o["occ_id"]))
        lin = [l for l in a.lineage if (l.get("child") or {}).get("hash") in (r["hash"], r["drawn_hash"])
               or (l.get("parent") or {}).get("hash") in (r["hash"], r["drawn_hash"])]
        pl_doc = a.placements[pl]
        return {"occurrences": occs, "lineage": lin[:40], "n_lineage": len(lin), "door_completion": pl_doc.get("door_completion"),
                "sources": pl_doc.get("sources"), "moved_from": self.snapped_from.get(r["drawn_hash"]) or self.snapped_from.get(r["hash"]),
                "in_committed_archive": pl in self.scopes["archive"]}

    def shape_info(self, sid: str) -> dict:
        sh = self.shape(sid)
        return {"shape_id": sid, "type": sh.get("type"), "W": sh.get("W"), "H": sh.get("H"), "links": self.links_of_shape.get(sid, []),
                "context": self.context_of_shape(sid), "edge_summary": sh.get("edge_summary"),
                "briefs": self.bos.get(sid, [])}

    def alternatives(self, pl: str, doc: dict, brief: str | None) -> list[dict]:
        """The other loaded placements of the same shape, passing first, then by Furnisher score."""
        sid = self.rows[pl]["shape_id"]
        same = [k for k, r in self.rows.items() if r["shape_id"] == sid]
        res = self.judge_many(doc, same)
        same.sort(key=lambda k: (k != pl, not res[k]["passed"], -(self.rows[k]["score"] or -1), k))
        return [self._row_out(k, res[k], self.label_of(k, res[k])) for k in same[:24]]

    # ------------------------------------------------------------------------------------------------ libraries ------
    def library_obj(self) -> Library:
        if self._lib is None:
            self._lib = Library(home=self.home, archive=self.a)
        return self._lib

    def library_shape(self, req: dict) -> dict:
        """The library of one shape under the active rule set (the distinct passing interiors in choice-key order;
        `stc.evals.library.Library.rank_shape`)."""
        self.wait()
        sid = req.get("shape_id") or self.rows[_full_pl(self, req.get("pl_id") or "")]["shape_id"]
        doc = self.resolve(req.get("ruleset"))
        briefs = self.bos.get(sid) or []
        brief = req.get("brief") if req.get("brief") in briefs else (briefs[0] if briefs else None)
        t0 = time.perf_counter()
        with self._lock:
            L = self.library_obj()
            r = L.rank_shape(sid, doc, brief)
            entries = r["entries"]
            for e in entries:
                k = e["pl_id"]
                if k not in self.rows:
                    self.a.load([k])
                    self._add_rows([k])
            res = self.judge_many(doc, [e["pl_id"] for e in entries])
            rows = [dict(e, row=self._row_out(e["pl_id"], res[e["pl_id"]], self.label_of(e["pl_id"], res[e["pl_id"]]))) for e in entries]
        return {"shape_id": sid, "brief": brief, "n_candidates": r["n_candidates"], "n_placements": r["n_placements"],
                "n_unmeasured": r["n_unmeasured"], "n_passed": r["n_passed"], "n_eligible": r["n_eligible"],
                "false_positive_excluded": r["false_positive_excluded"], "snaps": r["snaps"], "anchor": r["anchor"],
                "entries": rows, "seconds": round(time.perf_counter() - t0, 2)}

    def library_brief(self, req: dict) -> dict:
        """The library of a brief under the active rule set (`stc.evals.library.library`, no first-query measuring)."""
        from ...evals.library import library
        self.wait()
        brief = req.get("brief")
        if brief not in {l["brief"] for ls in self.links_of_shape.values() for l in ls}:
            raise ValueError(f"brief {brief!r}: no such brief")
        doc = self.resolve(req.get("ruleset"))
        with self._lock:
            L = self.library_obj()
            lib = library(brief, ruleset_id=doc, lib=L, measure=False)
            every = sorted({pl for s in lib["shapes"].values() for pl in s["interiors"]})
            info = L.evaluate(doc, every, brief)          # the library's own evaluation, cached by the call above
        shapes = []
        for sid, s in lib["shapes"].items():
            sh = self.shape(sid)
            items = [{"pl_id": pl, "labels": info[pl]["labels"], "score": info[pl]["score"], "passed": info[pl]["passed"]}
                     for pl in s["interiors"]]
            shapes.append({"shape_id": sid, "records": s["records"], "type": s["type"], "status": s["status"], "W": sh["W"], "H": sh["H"],
                           "interiors": s["interiors"], "items": items, "n_candidates": s["n_candidates"], "n_passed": s["n_passed"],
                           "slots": {k: v["pl_id"] for k, v in (s.get("slots") or {}).items()}})
        shapes.sort(key=lambda s: (s["records"][:1], s["shape_id"]))
        return {"brief": brief, "ruleset": lib["ruleset"], "counts": lib["counts"], "seconds": lib["seconds"],
                "exception_shapes": lib["exception_shapes"], "infeasible_shapes": lib["infeasible_shapes"], "shapes": shapes,
                "first_query": lib["first_query"]}

    # ------------------------------------------------------------------------------------------------ meta -----------
    def meta(self) -> dict:
        self.wait()
        briefs = Counter()
        for pl in self.scopes["archive"]:
            for b in self.rows[pl]["briefs"]:
                briefs[b] += 1
        paths = json.loads((Path(__file__).resolve().parents[2] / "evals" / "measures" / "paths.json").read_bytes().decode("utf-8"))
        return {"briefs": [{"id": b, "n": n, "release": None} for b, n in sorted(briefs.items(), key=lambda x: (x[0] == NO_BRIEF, x[0]))],
                "presets": self.presets(), "default_preset": {},
                "n_archive": len(self.scopes["archive"]), "load_seconds": self.load_seconds,
                "measure_versions": self.a.measure_versions(), "home": str(self.home),
                "measure_paths": sorted(p["path"] for p in paths.get("paths", [])), "door_origins": list(DOOR_ORIGINS),
                "labels": ["passed", "rejected", "false_positive", "edited", "excluded_shape", "none"],
                "badges": list(STATIC_FACETS), "filter_ops": list(FILTER_OPS)}


# ------------------------------------------------------------------------------------------------ helpers -----------

def _list(v) -> list:
    if v is None:
        return []
    return v if isinstance(v, list) else [v]


def _leaves(rule: dict) -> list[dict]:
    """The measure leaves of a boolean rule (`all`, `any`, `not`); none for a rule that is itself one leaf."""
    if not any(k in rule for k in ("all", "any", "not")):
        return []
    return list(RS._leaves(rule))


def _param_entries(param, rng, leaf, measure, op=None) -> list[dict]:
    """Editable parameters: a number (slider), a by-room-type map (one slider per type); lists are shown, not edited."""
    def nrange(v):
        if rng and len(rng) == 3:
            return list(rng)
        if isinstance(v, bool):
            return None
        if isinstance(v, int):
            return [0, max(2 * v, 10), 1]
        hi = max(2 * v, 1.0)
        return [0, round(hi, 3), 0.05 if hi <= 2 else 0.5]
    out = []
    if isinstance(param, bool) or param is None:
        return out
    if isinstance(param, (int, float)):
        out.append({"key": None, "leaf": leaf, "label": leaf or measure or "value", "value": param, "range": nrange(param), "op": op})
    elif isinstance(param, dict) and isinstance(param.get("by_room_type"), dict):
        for t, v in sorted(param["by_room_type"].items()):
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                out.append({"key": t, "leaf": leaf, "label": t, "value": v, "range": nrange(v), "op": op})
    elif isinstance(param, list):
        out.append({"key": None, "leaf": leaf, "label": leaf or measure or "value", "value": param, "range": None, "readonly": True, "op": op})
    return out


def _walk(obj, path: str):
    for part in path.split("."):
        if isinstance(obj, dict) and part in obj:
            obj = obj[part]
        else:
            return None
    return obj


def _full_pl(eng: Engine, pl: str) -> str:
    pl = (pl or "").strip()
    if pl in eng.a.placements:
        return pl
    if len(pl) >= 6:
        hits = [k for k in eng.a.placements if k.startswith(pl)]
        if len(hits) == 1:
            return hits[0]
        if len(hits) > 1:
            raise ValueError(f"placement {pl}: {len(hits)} placements start with it")
    raise KeyError(f"placement {pl!r}: not found")
