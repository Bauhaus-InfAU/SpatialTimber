"""Status: computed, never stored (archive_design.md section 4; decisions AR4, AR14).

A status is a function of the rule set named (none by default: without one a placement has no rule result), the
measures, the verdicts, the picks and the lineage. Nothing here writes to the archive; results may be cached in the optional SQLite index (`stc.archive.index`, table `status_cache`,
keyed by the rule-set hash and the measure versions).

Facets of one placement (`facets`). Verdicts name a placement (`level` `placement`), a shape (`excluded_shape`) or, for
an approval of a design added from a studio project (ARCHIVE.md section 2), a drawing (`level` `drawing`):

| facet | computed as |
|---|---|
| `passed` / `rejected` under rule set X | every rule in X's `valid` and `gate` holds / the failed rules with values and deficits; `not computable` listed apart |
| `rejected_at_design_time` | an occurrence of the placement whose transcript says invalid or below the gate under its design-time rule set (a log fact) |
| `false_positive` | the latest effective verdict on the placement is `false_positive` (one not withdrawn) |
| `withdrawn` | a `withdraws` verdict refers to the placement's false-positive verdict |
| `superseded` | a later pick of the same record replaced the placement's pick, with no false-positive verdict |
| `edited` | the placement (or its drawing) is the parent of a lineage line `edited_from` |
| `excluded_shape` | an `excluded_shape` verdict on its shape |
| `approved` | an effective approval (a verdict `approved` at the level `drawing`, not withdrawn; decision AR35) on its drawn drawing or, for a moved version (AR24), on its original: the verdict ids |

One label (`label`), by precedence: excluded shape, false positive, edited, passed, rejected (under the rule set); "rejected at design time" and "withdrawn" are badges.

A placement's measure dict (`Archive.measure_dict`) is its `geom` record with the `shape` measures under `shape`, the
`furn` and `qual` records merged by their families' `attach`, and the facts `placement.*` (and `occurrence.time` where a
ranking needs it). Verdicts, occurrences and picks name the drawn placement (drawn hash, shape_id, symmetry); it maps to
its `pl_id` through `tables/placements.jsonl` (`drawn_hash`, `shape_id`, `drawn_sym`).
"""
from __future__ import annotations

import copy
import json
from collections import defaultdict
from functools import cached_property
from pathlib import Path

from . import rules as R
from . import rulesets as RS

FAMILIES = ("geom", "shape", "furn", "qual")
LABELS = ("excluded_shape", "false_positive", "edited", "passed", "rejected")


def _jsonl(path: Path) -> list[dict]:
    out = []
    if path.exists():
        with open(path, "rb") as fh:
            for ln in fh:
                ln = ln.strip()
                if ln:
                    out.append(json.loads(ln))
    return out


CACHE_DIR = "cache"


class Archive:
    """Read-only view of an archive folder (`<STC_HOME>/archive`). A measure family's version is the one named in
    `versions`, else its only version folder (a family with several must be named).

    The rebuildable cache (decision AR25): `<STC_HOME>/cache/` holds, in the archive's own layout (`drawings/`,
    `tables/placements.jsonl`, `tables/lineage.jsonl`, `measures/<family>@<version>/`), the placements a library query
    measured that the committed archive does not keep, with their completions, lineage and measures. It is outside
    git and may be deleted: the next library query measures them again. With `cache=True` (the default) every reader
    here merges archive and cache (a key lives in exactly one of the two); `cache=False` reads the committed archive
    alone (`archive/INDEX.md`)."""

    def __init__(self, root, versions: dict | None = None, cache: bool = True):
        root = Path(root)
        self.root = root / "archive" if (root / "archive" / "FORMAT.md").exists() or (root / "archive" / "tables").exists() else root
        self._versions = dict(versions or {})
        self._measure_cache: dict[tuple, dict] = {}
        self.use_cache = bool(cache)
        self.cache_root = self.root.parent / CACHE_DIR if cache else None

    def _roots(self) -> list[Path]:
        """The archive folder, then the cache folder when it is read and exists."""
        return [self.root] + ([self.cache_root] if self.cache_root is not None and self.cache_root.exists() else [])

    # ---- tables --------------------------------------------------------------------------------------------------
    def table(self, rel: str) -> list[dict]:
        out = []
        for r in self._roots():
            out += _jsonl(r / rel)
        return out

    @cached_property
    def placements(self) -> dict[str, dict]:
        return {p["pl_id"]: p for p in self.table("tables/placements.jsonl")}

    @cached_property
    def placement_of_drawn(self) -> dict[tuple, str]:
        return {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]): k for k, p in self.placements.items()}

    def pl_of_drawn(self, h: str, shape_id: str, sym: str) -> str | None:
        return self.placement_of_drawn.get((h, shape_id, sym))

    @cached_property
    def pl_of_source(self) -> dict[tuple, str]:
        """{("occurrence", occ_id) | ("reconstruction", occ_id): pl_id} from the placements' sources."""
        out = {}
        for k, p in self.placements.items():
            for s in p.get("sources") or []:
                if s.get("kind") in ("occurrence", "reconstruction"):
                    out[(s["kind"], s.get("occ_id"))] = k
        return out

    def pl_as_checked(self, occ_id: str) -> str | None:
        """The placement an occurrence was checked as: with the designer doors reconstructed from the transcript where the
        log recorded none (lineage `doors_reconstructed`, H008), else the occurrence's own placement."""
        o = self.occurrences[occ_id]
        return (self.pl_of_source.get(("reconstruction", occ_id)) or self.pl_of_source.get(("occurrence", occ_id))
                or self.pl_of_drawn(o["hash"], o["shape_id"], o["sym"]))

    @cached_property
    def protocol_drawings(self) -> set[str]:
        """{drawn hash} of the drawings made under the 2-cell door protocol (AR28, `stc.archive.doors_designed`)."""
        from ..archive import doors_designed as DD
        return DD.protocol_drawings(self.occurrences.values())

    def judge(self, crs, ruleset_doc: dict, pl_id: str, m: dict | None = None) -> dict:
        """The one verdict of a compiled rule set on a placement (AR28, AR31; `stc.archive.doors_designed.judge`): the rules
        on the measure dict `m` (default: `measure_dict(pl_id)`) and, for a placement of a drawing made by
        `generate-interiors`, the entrance requirement. Every judge in the code (library, status, evals, query, composer)
        goes through here."""
        from ..archive import doors_designed as DD
        return DD.judge(crs, ruleset_doc, self.measure_dict(pl_id) if m is None else m,
                        self.placements[pl_id]["drawn_hash"] in self.protocol_drawings)

    @cached_property
    def occurrences(self) -> dict[str, dict]:
        out = {}
        d = self.root / "tables" / "occurrences"
        for p in sorted(d.glob("*.jsonl")) if d.exists() else []:
            for o in _jsonl(p):
                out[o["occ_id"]] = o
        return out

    @cached_property
    def verdicts(self) -> list[dict]:
        return self.table("tables/verdicts.jsonl")

    @cached_property
    def picks(self) -> list[dict]:
        return self.table("tables/picks.jsonl")

    @cached_property
    def lineage(self) -> list[dict]:
        return self.table("tables/lineage.jsonl")

    @cached_property
    def shape_links(self) -> list[dict]:
        return self.table("tables/shape_links.jsonl")

    @cached_property
    def brief_of_shape(self) -> dict[str, list[str]]:
        out = defaultdict(set)
        for l in self.shape_links:
            if l.get("version"):
                out[l["shape_id"]].add(l["brief"])
        return {k: sorted(v) for k, v in out.items()}

    def shape(self, shape_id: str) -> dict:
        """A shape record: in the archive, else in the cache (a new brief's shapes, `stc brief shapes`, T015)."""
        rel = Path("shapes") / shape_id[:2] / f"{shape_id}.json"
        for r in self._roots():
            p = r / rel
            if p.exists():
                return json.loads(p.read_bytes().decode("utf-8"))
        raise FileNotFoundError(f"shape {shape_id}: not in the archive{' nor in the cache' if self.cache_root is not None else ''}")

    def drawing_path(self, h: str) -> Path | None:
        """The file of a drawing: in the archive, else in the cache; None when neither holds it."""
        for r in self._roots():
            p = r / "drawings" / h[:2] / f"{h}.json"
            if p.exists():
                return p
        return None

    def has_drawing(self, h: str) -> bool:
        return self.drawing_path(h) is not None

    def drawing(self, h: str) -> dict:
        p = self.drawing_path(h)
        if p is None:
            raise FileNotFoundError(f"drawing {h}: not in the archive{' nor in the cache' if self.cache_root is not None else ''}")
        return json.loads(p.read_bytes().decode("utf-8"))

    def drawing_files(self) -> list[Path]:
        """Every drawing file, archive first; a hash the archive holds is not read again from the cache."""
        out, seen = [], set()
        for r in self._roots():
            d = r / "drawings"
            for p in sorted(d.glob("*/*.json")) if d.exists() else []:
                if p.name not in seen:
                    seen.add(p.name)
                    out.append(p)
        return out

    # ---- rule sets -----------------------------------------------------------------------------------------------
    def ruleset_bytes(self, rid: str) -> bytes:
        return (self.root / "rulesets" / f"{rid}.json").read_bytes()

    def ruleset(self, rid: str) -> dict:
        """A rule set as the archive stores it (resolved); then one a project's overlay made (T015: kept in the cache,
        `stc.briefs.source.with_overlay`, or for this process); falls back to the authored data for an id not written."""
        for r in self._roots():
            p = r / "rulesets" / f"{rid}.json"
            if p.exists():
                return json.loads(p.read_bytes().decode("utf-8"))
        reg = RS.registered(rid)
        return reg if reg is not None else RS.resolve(rid)

    # ---- measures ------------------------------------------------------------------------------------------------
    def versions_present(self, family: str) -> list[str]:
        out = set()
        for r in self._roots():
            d = r / "measures"
            out |= {p.name for p in d.glob(f"{family}@*") if p.is_dir()} if d.exists() else set()
        return sorted(out)

    def measure_folders(self, version: str) -> list[Path]:
        """The folders of one measure version: the archive's, then the cache's."""
        return [r / "measures" / version for r in self._roots()]

    def version(self, family: str) -> str | None:
        if family in self._versions:
            return self._versions[family]
        have = self.versions_present(family)
        if len(have) == 1:
            return have[0]
        if not have:
            return None
        raise ValueError(f"measure family {family}: {len(have)} versions {have}; name one in `versions`")

    def measure_versions(self) -> dict[str, str]:
        return {f: v for f in FAMILIES if (v := self.version(f))}

    def measures(self, family: str) -> dict[str, dict]:
        """{key: record} of one family at its version (key pl_id, shape_id for `shape`)."""
        v = self.version(family)
        if v is None:
            return {}
        ck = (family, v)
        if ck not in self._measure_cache:
            key = "shape_id" if family == "shape" else "pl_id"
            out = {}
            for folder in self.measure_folders(v):
                for p in sorted(folder.glob("*.jsonl")) if folder.exists() else []:
                    for r in _jsonl(p):
                        out[r[key]] = r
            self._measure_cache[ck] = out
        return self._measure_cache[ck]

    def measure_dict(self, pl_id: str) -> dict:
        """The measure dict of one placement for the rule evaluator (a fresh copy)."""
        g = self.measures("geom").get(pl_id)
        if g is None:
            raise KeyError(f"no geom measures for {pl_id}")
        p = self.placements[pl_id]
        m = {k: copy.deepcopy(g[k]) for k in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if k in g}
        s = self.measures("shape").get(p["shape_id"])
        if s is not None:
            m["shape"] = copy.deepcopy(s["shape"])
        if "furn" in (fams := self.measure_versions()):
            from .measures import furn as F
            F.attach(m, self.measures("furn").get(pl_id))
        if "qual" in fams:
            from .measures import qual as Q
            Q.attach(m, self.measures("qual").get(pl_id))
        m.setdefault("placement", {}).update({"pl_id": pl_id, "sym": p["sym"], "shape_id": p["shape_id"], "hash": p["hash"],
                                              "drawn_hash": p["drawn_hash"]})
        return m


class Evaluator:
    """Rule sets compiled once and results kept per (rule-set hash, measure versions, pl_id) in memory."""

    def __init__(self, archive: Archive):
        self.a = archive
        self._compiled: dict[str, R.CompiledRuleSet] = {}
        self._docs: dict[str, dict] = {}
        self._results: dict[tuple, dict] = {}
        self._mdicts: dict[str, dict] = {}

    def compiled(self, rs: str | dict) -> tuple[str, R.CompiledRuleSet]:
        doc = self.a.ruleset(rs) if isinstance(rs, str) else rs
        h = RS.ruleset_hash(doc)
        if h not in self._compiled:
            self._compiled[h] = R.compile_ruleset(doc)
            self._docs[h] = doc
        return h, self._compiled[h]

    def mdict(self, pl_id: str) -> dict:
        if pl_id not in self._mdicts:
            self._mdicts[pl_id] = self.a.measure_dict(pl_id)
        return self._mdicts[pl_id]

    def evaluate(self, rs: str | dict, pl_id: str) -> dict:
        h, c = self.compiled(rs)
        k = (h, pl_id)
        if k not in self._results:
            self._results[k] = self.a.judge(c, self._docs[h], pl_id, self.mdict(pl_id))   # AR28, AR31: one judge
        return self._results[k]

    def evaluate_many(self, rs, pl_ids) -> dict[str, dict]:
        return {p: self.evaluate(rs, p) for p in pl_ids}


# ---------------------------------------------------------------------------------------------------- facets --------

def _target_pl(a: Archive, t: dict) -> str | None:
    if t.get("level") != "placement":
        return None
    return a.pl_of_drawn(t.get("hash"), t.get("shape_id"), t.get("sym"))


class Status:
    """Facets and the one label of placements, from an archive."""

    def __init__(self, archive: Archive, evaluator: Evaluator | None = None):
        self.a = archive
        self.ev = evaluator or Evaluator(archive)

    @cached_property
    def _verdicts_by_pl(self) -> dict[str, list[dict]]:
        out = defaultdict(list)
        for v in self.a.verdicts:
            pl = _target_pl(self.a, v["target"])
            if pl:
                out[pl].append(v)
        # a placement that is the library layout of a logged placement (the six A40-3S exceptions whose library copy has
        # no doors; lineage `library_layout_without_doors`) carries the verdicts on the logged placement: the architect
        # judged that drawing as the exception (e.g. AX-A40-3S-C214, C132)
        for l in self.a.lineage:
            if l.get("relation") != "library_layout_without_doors" or l.get("level") != "placement":
                continue
            c, p = l.get("child") or {}, l.get("parent") or {}
            cpl = self.a.pl_of_drawn(c.get("hash"), c.get("shape_id"), c.get("sym"))
            ppl = self.a.pl_of_drawn(p.get("hash"), p.get("shape_id"), p.get("sym"))
            if cpl and ppl and cpl != ppl:
                for v in out.get(ppl, []):
                    if v not in out[cpl]:
                        out[cpl].append(v)
        return out

    @cached_property
    def _withdrawn(self) -> set[str]:
        return {v["refers_to"] for v in self.a.verdicts if v["kind"] == "withdraws" and v.get("refers_to")}

    @cached_property
    def _approved_by_drawing(self) -> dict[str, list[str]]:
        """drawn hash -> the ids of the effective approvals of the drawing (kind `approved`, level `drawing`, not withdrawn)."""
        out = defaultdict(list)
        for v in self.a.verdicts:
            t = v.get("target") or {}
            if v["kind"] == "approved" and t.get("level") == "drawing" and v["verdict_id"] not in self._withdrawn:
                out[t.get("hash")].append(v["verdict_id"])
        return out

    @cached_property
    def _original_of(self) -> dict[str, str]:
        """moved version (AR24) -> its original drawn hash (lineage `doors_snapped`)."""
        return {(l.get("child") or {}).get("hash"): (l.get("parent") or {}).get("hash") for l in self.a.lineage
                if l.get("relation") == "doors_snapped"}

    def approved(self, drawn_hash: str) -> list[str]:
        """The effective approvals of a drawn drawing, or of the original of a moved version (AR35)."""
        ids = set(self._approved_by_drawing.get(drawn_hash, []))
        orig = self._original_of.get(drawn_hash)
        if orig:
            ids |= set(self._approved_by_drawing.get(orig, []))
        return sorted(ids)

    @cached_property
    def _excluded_shapes(self) -> dict[str, list[str]]:
        out = defaultdict(list)
        for v in self.a.verdicts:
            if v["kind"] == "excluded_shape" and v["target"].get("shape_id"):
                out[v["target"]["shape_id"]].append(v["verdict_id"])
        return out

    @cached_property
    def _edited_parents(self) -> dict[str, list[dict]]:
        """pl_id -> lineage lines edited_from whose parent is the placement (or its drawn drawing)."""
        out = defaultdict(list)
        by_drawn = defaultdict(list)
        for k, p in self.a.placements.items():
            by_drawn[p["drawn_hash"]].append(k)
        for l in self.a.lineage:
            if l.get("relation") != "edited_from":
                continue
            par = l.get("parent") or {}
            if l.get("level") == "placement":
                pl = self.a.pl_of_drawn(par.get("hash"), par.get("shape_id"), par.get("sym"))
                if pl:
                    out[pl].append(l)
            else:
                for pl in by_drawn.get(par.get("hash"), []):
                    out[pl].append(l)
        return out

    @cached_property
    def _design_time_rejections(self) -> dict[str, list[str]]:
        out = defaultdict(list)
        for o in self.a.occurrences.values():
            d = o.get("design_time_check")
            if d and d.get("status") == "rejected":
                for pl in {self.a.pl_as_checked(o["occ_id"]), self.a.pl_of_drawn(o["hash"], o["shape_id"], o["sym"])} - {None}:
                    out[pl].append(o["occ_id"])
        return out

    @cached_property
    def _picks_by_pl(self) -> dict[str, list[dict]]:
        out = defaultdict(list)
        for p in self.a.picks:
            if p.get("pl_id"):
                out[p["pl_id"]].append(p)
        return out

    def facets(self, pl_id: str, ruleset: str | dict | None = None) -> dict:
        """The facets and the label of a placement; the rule result (`passed`, `failed`, `not_computable`) only under a
        rule set named (`ruleset` None: `"ruleset": None` and no rule result)."""
        p = self.a.placements[pl_id]
        rs = ruleset
        out: dict = {"pl_id": pl_id, "ruleset": None}
        if rs is not None:
            res = self.ev.evaluate(rs, pl_id)
            h, _ = self.ev.compiled(rs)
            out["ruleset"] = {"id": rs if isinstance(rs, str) else rs.get("ruleset"), "hash": h}
            out["passed"] = res["passed"]
            out["failed"] = list(res["failed"])
            out["not_computable"] = list(res["not_computable"])
        vs = self._verdicts_by_pl.get(pl_id, [])
        fps = [v for v in vs if v["kind"] == "false_positive"]
        eff = [v for v in fps if v["verdict_id"] not in self._withdrawn]
        out["false_positive"] = sorted(v["verdict_id"] for v in eff)
        out["withdrawn"] = sorted(v["verdict_id"] for v in fps if v["verdict_id"] in self._withdrawn)
        out["accepted_exception"] = sorted(v["verdict_id"] for v in vs if v["kind"] == "accepted_exception")
        out["excluded_shape"] = sorted(self._excluded_shapes.get(p["shape_id"], []))
        out["edited"] = [{"child": l["child"], "relation": l["relation"]} for l in self._edited_parents.get(pl_id, [])]
        out["rejected_at_design_time"] = sorted(self._design_time_rejections.get(pl_id, []))
        out["approved"] = self.approved(p["drawn_hash"])
        picks = self._picks_by_pl.get(pl_id, [])
        sup = []
        for pk in picks:
            # a pick the source marks as not current, replaced by a current pick of the same record on another placement
            cur = [q for q in self.a.picks if q["brief"] == pk["brief"] and q["record"] == pk["record"] and q["pick_id"] != pk["pick_id"]
                   and q["pick"].get("current") and q.get("pl_id") != pl_id]
            if cur and not eff and not pk["pick"].get("current"):
                sup.append({"pick_id": pk["pick_id"], "replaced_by": sorted(q["pick_id"] for q in cur)})
        out["superseded"] = sup
        out["label"] = label(out)
        out["badges"] = [b for b, on in (("rejected at design time", bool(out["rejected_at_design_time"])),
                                          ("withdrawn", bool(out["withdrawn"]))) if on]
        return out


def label(f: dict) -> str | None:
    """The one label of a placement's facets, by the precedence of archive_design.md section 4."""
    if f.get("excluded_shape"):
        return "excluded_shape"
    if f.get("false_positive"):
        return "false_positive"
    if f.get("edited"):
        return "edited"
    if f.get("passed") is True:
        return "passed"
    if f.get("passed") is False:
        return "rejected"
    return None
