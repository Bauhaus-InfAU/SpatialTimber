"""The interior library of a brief, computed from the archive under a rule set (decisions CV1, CV7, CV14, RD2, DR4, DR12).

A library is not stored: it is a function of the archive (shape links, placements, measures, verdicts), the rule set,
the interior choice key `interior-choice-v5` and its distinctness (cell agreement below 0.85, maximum over the
outline's mirror symmetries). `library(brief, version, ruleset_id)` returns, for every shape in use by the brief:

- **candidates**: every placement of a drawing with the shape's outline key and apartment type in that shape, under every
  mirror symmetry of the outline (the V5 candidate set of `ranking_interior-choice-v5.json`, over the whole archive). A
  candidate that is not yet a placement of the archive is measured on this first query with the import's own code
  (door completion `stc.archive.doors.complete`, through `stc.archive.snap.complete_snapped` for a moved version; none
  for a drawing made under the 2-cell door protocol, `stc.archive.doors_designed` (AR28); the families `geom`, `furn`,
  `qual`) and kept as a fact (AR5): the completed drawing, its `doors_completed` lineage line,
  the placement and its measure lines are written through `stc.archive.store` into the rebuildable cache
  `<STC_HOME>/cache/` under its lock (AR25; never into the committed archive; `stc.archive.cache.split` moves the
  library members under the presets into the archive) (`measure=True`, the default). Malformed drawings get no new
  placement: their parse fails in every shape (their occurred placements are candidates as they are);
- **eligible**: the rule set's `valid` and `gate` hold (`stc.evals.rules`), and no effective false-positive verdict is on
  the placement (status facet `false_positive`, archive_design.md section 4; such placements are counted, not offered);
- **order**: the choice key (`interior-choice-v5`: Furnisher score, context exact before rechecked, strict R4, rooms with
  more than 4 corners, source, design label, symmetry), then `pl_id` for a total order;
- **distinct**: walking the order, a candidate is an interior when it is not the same design as, and agrees in fewer than
  0.85 of the apartment's cells (room-type labels `placement.type_labels`, maximum over the outline symmetries) with,
  every interior taken before it (`interior_alternatives.rank_alternatives` without a prescribed list).

The choice key's facts (`placement.context`, `placement.source`, `placement.design_label` and the symmetry it reads) are
derived from the archive: source `ARCH`, label `ARCH <drawn hash>` and the symmetry applied to the stored drawing (V3's
own convention for archive drawings, `v3_match.load_archive_sources`), and context `exact` when an occurrence of the
drawing was drawn in a shape with this shape's context (side flags and app door) under the placement's symmetry, else
`rechecked` (V3 marked every archive drawing `rechecked`; the archive knows where a drawing was drawn).

Moved door versions (AR24, `stc.archive.snap`): a drawing whose designed point doors were moved to 2-cell positions and
its moved version are one design. Under a rule set that judges designed doors by DOOR version 2 (`base-2026-10-13`) the
moved version stands in for the original (the original is no candidate, the choice-key facts are the original
placement's); under any other rule set the moved version is no candidate (`Library.snap_policy`; `snaps=` forces one).

Drawings made under the 2-cell door protocol (decision AR28, `stc.archive.doors_designed`: a `generate-interiors`
drawing, recognised from its occurrences' provenance) are completed with their designed doors only: no door is inferred,
the placement is measured on its drawn hash as the designer's checker measured it, so a room without a door fails R13
here as it failed there. A placement of such a drawing completed by the inference (measured before AR28) is no candidate
and the drawing counts as not placed under that symmetry, so it is measured again on its drawn hash. Such a drawing
without an entrance entry gets no app door (AR31, `stc.archive.doors_designed.entrance_required`): under every rule set
with R12 it fails R12 (and the gate), as in the designer's checker, so it is no library member under `base-2026-10-13`.

Candidates are drawings, not design names: a drawing without doors whose cell map also exists as a drawing with doors
(a check logged before the archive hook logged doors, or one whose doors were reconstructed from the transcript) is the
same design and is left out (`Library.twin_with_doors`; V3 kept one drawing per cell map, doors known first). Without
this rule the E12-completed doors of such a log line win over the designer's doors (B30-3S C015, C016, C018, C029, C035).

Slots (DR4): `i0` to `i2` are the first three interiors, a missing one falling back to the better-ranked one
(`interior_fallback`). A shape with no interior is infeasible.

The paths of the frozen releases (their slots, their own interiors taken first, their gate-exception picks, CV14) went
with the releases (IN71); rebuild R5 took their code out. The result keeps the fields they filled, with the values every
library has had since (`release` None, `exceptions` and `anchor` "release", `release_slots` and `exception` None, no
exception or dropped shape), so a library computed before and after is the same document.
"""
from __future__ import annotations

import copy
import json
import time
from collections import Counter, defaultdict
from functools import cached_property
from pathlib import Path


from .. import config
from ..archive.store import canonical_bytes, sha256_bytes
from . import rankings as K
from . import rules as R
from . import rulesets as RS
from .status import Archive, Status

__all__ = ["library", "Library", "LIBRARY_FORMAT", "RANKING_ID", "SLOTS", "export", "check_export_folder"]

# Decision AR36: the old briefs keep the interiors the archive holds as of 2026-10-18. A drawing every occurrence of which
# is a design added from a studio project (`stc.archive.studio.is_studio_occurrence`) is never a candidate of their
# libraries, and such occurrences never change the choice-key facts or the twins of their candidates, so their libraries
# and counts stay exactly reproducible under every rule set however the archive grows.
AR36_BRIEFS = ("B30-3S", "A40-3S")

LIBRARY_FORMAT = 1
RANKING_ID = "interior-choice-v5"
SLOTS = ("i0", "i1", "i2")
SYMS = ("id", "mx", "my", "mxy")
FLIP = {"id": (0, 0), "mx": (1, 0), "my": (0, 1), "mxy": (1, 1)}
SYM_OF_FLIP = {v: k for k, v in FLIP.items()}
FIRST_QUERY_SOURCE = {"kind": "first_query", "tool": "stc.evals.library",
                      "what": "candidate of the interior library (every placement of a same-key, same-type drawing in the shape, under every outline symmetry), measured when first queried (decision AR5)"}


def compose_sym(*syms: str) -> str:
    """The composition of mirror symmetries (they commute and are involutions: flips add modulo 2)."""
    fx = fy = 0
    for s in syms:
        a, b = FLIP[s]
        fx ^= a
        fy ^= b
    return SYM_OF_FLIP[(fx, fy)]


def _mirror_side(cell, side: str, sym: str, W: int, H: int):
    fx, fy = FLIP[sym]
    i, j = cell
    if fx:
        i = W - 1 - i
        side = {"E": "W", "W": "E"}.get(side, side)
    if fy:
        j = H - 1 - j
        side = {"N": "S", "S": "N"}.get(side, side)
    return (i, j), side


def context_signature(shape: dict, sym: str = "id") -> tuple:
    """The V3 context of a shape (`occupancy.context_of`: the side flags and the app door sides) after a mirror symmetry,
    in the canonical frame of the outline key."""
    W, H = shape["W"], shape["H"]
    sides = []
    for s in shape["sides"]:
        c, sd = _mirror_side(tuple(s["cell"]), s["side"], sym, W, H)
        sides.append((c[0], c[1], sd, s["flag"]))
    door = []
    for d in (shape.get("app_door") or {}).get("sides") or []:
        c, sd = _mirror_side((d[0], d[1]), d[2], sym, W, H)
        door.append((c[0], c[1], sd))
    return (tuple(sorted(sides)), tuple(sorted(door)))


# ------------------------------------------------------------------------------------------- lazy measure reading -----

class _ShardDict:
    """{key: record} of one measure family, read one shard file (`<h2>.jsonl`) at a time and kept for the last few shards,
    so a pass over many placements in key order holds about one shard in memory."""

    def __init__(self, folders, key: str, keep: int = 2):
        self.folders = [Path(f) for f in (folders if isinstance(folders, (list, tuple)) else [folders])]
        self.key, self.keep = key, keep
        self._shards: dict[str, dict] = {}
        self._order: list[str] = []

    def _shard(self, h2: str) -> dict:
        if h2 in self._shards:
            return self._shards[h2]
        out = {}
        for folder in self.folders:          # the archive's shard, then the cache's (AR25)
            p = folder / f"{h2}.jsonl"
            if not p.exists():
                continue
            with open(p, "rb") as fh:
                for ln in fh:
                    ln = ln.strip()
                    if ln:
                        r = json.loads(ln)
                        out[r[self.key]] = r
        self._shards[h2] = out
        self._order.append(h2)
        while len(self._order) > self.keep:
            self._shards.pop(self._order.pop(0), None)
        return out

    def get(self, k: str, default=None):
        return self._shard(k[:2]).get(k, default)

    def __contains__(self, k: str) -> bool:
        return k in self._shard(k[:2])

    def keys_of_shard(self, h2: str) -> set:
        return set(self._shard(h2))

    def forget(self):
        self._shards.clear()
        self._order.clear()


class LazyArchive(Archive):
    """An `Archive` whose measure families are read shard by shard (`_ShardDict`) instead of whole; `measure_dict` is
    the parent's, unchanged."""

    def measures(self, family: str):
        v = self.version(family)
        if v is None:
            return {}
        ck = (family, v)
        if ck not in self._measure_cache:
            self._measure_cache[ck] = _ShardDict(self.measure_folders(v), "shape_id" if family == "shape" else "pl_id",
                                                 keep=64 if family == "shape" else 2)
        return self._measure_cache[ck]


# --------------------------------------------------------------------------------------------- the library itself -----

class Library:
    """The library computation over one archive (read-only, apart from the first-query measuring of `measure_missing`).
    Cached per instance: drawings index, facts, evaluations per rule-set hash."""

    def __init__(self, home=None, archive: Archive | None = None, disk_cache: bool = True):
        if archive is None:
            home = home if home is not None else config.resolve_home(None).path
            archive = LazyArchive(home)
        self.a = archive
        self.disk_cache = disk_cache
        self.status = Status(self.a)
        self._eval_cache: dict[tuple, dict] = {}
        self.measured_on_query: list[dict] = []
        self.written: Counter = Counter()

    def reload(self):
        """A fresh archive view after first-query writes (tables and measures are re-read)."""
        self.a = type(self.a)(self.a.root, self.a._versions, cache=self.a.use_cache)
        self.status = Status(self.a)
        self.__dict__.pop("_disk", None)
        for k in ("drawings_index", "placements_by_shape", "occ_by_hash", "cell_maps_with_doors",
                  "snapped_children", "original_of", "protocol_drawings", "placed_drawn", "studio_only",
                  "cell_maps_with_doors_old"):
            self.__dict__.pop(k, None)

    # ---- indexes ---------------------------------------------------------------------------------------------------
    @cached_property
    def drawings_index(self) -> dict[str, dict]:
        """{hash: {outline_key, apt_type, malformed, symmetries, layout_hash, doors_known, completed, snapped_from, format}} of
        every drawing file (archive and cache)."""
        out = {}
        for p in self.a.drawing_files():
            doc = json.loads(p.read_bytes().decode("utf-8"))
            out[doc["hash"]] = {"outline_key": doc["outline_key"], "apt_type": doc["apt_type"], "malformed": doc["malformed"],
                                "symmetries": doc["symmetries"], "layout_hash": doc["layout_hash"],
                                "doors_known": doc["doors_known"], "completed": bool(doc.get("completed_from")),
                                "snapped_from": doc.get("doors_snapped_from"), "format": doc.get("format", 1)}
        return out

    @cached_property
    def snapped_children(self) -> dict[str, str]:
        """{original drawn hash: its moved version (AR24, `stc.archive.snap`)}."""
        return {d["snapped_from"]: h for h, d in self.drawings_index.items() if d.get("snapped_from")}

    @cached_property
    def original_of(self) -> dict[str, str]:
        """{moved version: its original drawn hash}."""
        return {h: d["snapped_from"] for h, d in self.drawings_index.items() if d.get("snapped_from")}

    def snap_policy(self, rs_doc: dict) -> str:
        """Which of a drawing and its moved version (AR24) is the candidate under a rule set: `moved` when the rule set
        judges designed doors by DOOR version 2 (the original's point doors cannot pass it; the moved version stands in
        for the original), else `original` (the rule set judges the doors as drawn, by DOOR version 1; the moved version
        is not a candidate, so the library under such a rule set does not change)."""
        judged = set(rs_doc.get("valid") or []) | set(rs_doc.get("gate") or [])
        v2 = any(r.get("rule") == "DOOR" and int(r.get("version") or 0) >= 2 for r in rs_doc.get("rules") or [])
        return "moved" if ("DOOR" in judged and v2) else "original"

    def stand_in(self, pl: str) -> str | None:
        """The moved version's placement standing in for an original placement (same shape, same drawn symmetry), or
        None when the drawing has no moved version or that placement is not measured yet."""
        p = self.a.placements.get(pl)
        if p is None:
            return None
        child = self.snapped_children.get(p["drawn_hash"])
        return self.a.pl_of_drawn(child, p["shape_id"], p["drawn_sym"]) if child else None

    @cached_property
    def placements_by_shape(self) -> dict[str, list[str]]:
        out = defaultdict(list)
        for k, p in self.a.placements.items():
            out[p["shape_id"]].append(k)
        return out

    @cached_property
    def occ_by_hash(self) -> dict[str, list[dict]]:
        out = defaultdict(list)
        for o in self.a.occurrences.values():
            out[o["hash"]].append(o)
        for v in out.values():
            v.sort(key=lambda o: (o.get("time") or "", o["occ_id"]))
        return out

    @cached_property
    def protocol_drawings(self) -> set[str]:
        """{drawn hash} of the drawings made under the 2-cell door protocol (AR28, `stc.archive.doors_designed`)."""
        return self.a.protocol_drawings

    @cached_property
    def studio_only(self) -> set[str]:
        """{drawn hash} of the drawings every occurrence of which is a design added from a studio project or an imported
        refill interior (AR36; H220)."""
        from ..archive.studio import is_studio_occurrence
        from ..archive.refill_import import is_refill_occurrence
        by: dict[str, list[bool]] = {}
        for o in self.a.occurrences.values():      # H220: the imported refill interiors count as additions too (AR36)
            by.setdefault(o["hash"], []).append(is_studio_occurrence(o) or is_refill_occurrence(o))
        return {h for h, flags in by.items() if all(flags)}

    @staticmethod
    def frozen(brief: str | None) -> bool:
        """True for the old briefs whose libraries keep the archive's interiors of 2026-10-18 (AR36)."""
        return brief in AR36_BRIEFS

    def occs_of(self, h: str, brief: str | None = None) -> list[dict]:
        """The occurrences of a drawn drawing (time order); for an old brief (AR36) without the studio additions."""
        occs = self.occ_by_hash.get(h, [])
        if self.frozen(brief):
            from ..archive.studio import is_studio_occurrence
            from ..archive.refill_import import is_refill_occurrence
            occs = [o for o in occs if not is_studio_occurrence(o) and not is_refill_occurrence(o)]
        return occs

    def stale_completion(self, pl: str) -> bool:
        """A placement of a protocol drawing completed by the inference (measured before AR28): no candidate."""
        p = self.a.placements[pl]
        return bool(p.get("completed")) and p["drawn_hash"] in self.protocol_drawings

    @cached_property
    def placed_drawn(self) -> set[tuple]:
        """{(drawn hash, shape_id, drawn sym)} of the placements that are candidates (`stale_completion` left out)."""
        return {(p["drawn_hash"], p["shape_id"], p["drawn_sym"]) for k, p in self.a.placements.items() if not self.stale_completion(k)}

    def shape(self, sid: str) -> dict:
        if not hasattr(self, "_shape_docs"):
            self._shape_docs = {}
        if sid not in self._shape_docs:
            self._shape_docs[sid] = self.a.shape(sid)
        return self._shape_docs[sid]

    # ---- brief, shapes in use ----------------------------------------------------------------------------------------
    def shapes_in_use(self, brief: str, version: str | None) -> tuple[dict[str, dict], str]:
        """{shape_id: {records, type, subdivisions}} of the shapes the brief's built subdivisions use (every shape link of the
        brief version with a subdivision; of a derived brief, with a built one), and where that came from."""
        links = [l for l in self.a.shape_links if l.get("brief") == brief and (version is None or l.get("version") == version)]
        if version is None:
            vs = sorted({l.get("version") for l in links if l.get("version")})
            if len(vs) > 1:
                raise ValueError(f"{brief}: several versions {vs}; name one")
        out: dict[str, dict] = {}
        # a brief derived by `stc brief shapes` (T015) names its built subdivisions (no unassigned area, DR10)
        from ..briefs.shapes import built_subdivisions
        built = built_subdivisions(self.a.root.parent, brief, version)
        for l in sorted(links, key=lambda x: x["record"]):
            if not l.get("n_subdivisions"):
                continue
            subs = set(l.get("subdivisions") or [])
            if built is not None:
                subs &= built
                if not subs:
                    continue
            s = out.setdefault(l["shape_id"], {"records": [], "type": l["type"], "subdivisions": set()})
            s["records"].append(l["record"])
            s["subdivisions"] |= subs
        # the words are part of the result (`shapes_from`): kept as they were when a release was the other source
        how = ("shape links of the built subdivisions (stc brief shapes; no release)" if built is not None
               else "shape links with subdivisions (no release)")
        for s in out.values():
            s["subdivisions"] = sorted(s["subdivisions"])
        return out, how

    # ---- candidates -------------------------------------------------------------------------------------------------
    @cached_property
    def cell_maps_with_doors(self) -> set:
        """Cell maps (`layout_hash`) of which a drawing with doors exists (designed, or reconstructed from a transcript)."""
        return {d["layout_hash"] for d in self.drawings_index.values() if d["doors_known"] and not d["completed"] and not d["malformed"]}

    @cached_property
    def cell_maps_with_doors_old(self) -> set:
        """`cell_maps_with_doors` without the drawings added from studio projects (AR36: the twins under the old briefs)."""
        so = self.studio_only
        return {d["layout_hash"] for h, d in self.drawings_index.items()
                if d["doors_known"] and not d["completed"] and not d["malformed"] and h not in so}

    def twin_with_doors(self, h: str, brief: str | None = None) -> bool:
        """A drawing without doors whose cell map also exists as a drawing with doors: the same design, logged without
        its doors (a check line before the archive hook logged doors). It is not a candidate of its own; its twin with
        the designer's doors is (V3 `load_archive_sources`: one drawing per cell map, doors known first). Under an old
        brief (AR36) a drawing added from a studio project makes no twin."""
        d = self.drawings_index.get(h)
        maps = self.cell_maps_with_doors_old if self.frozen(brief) else self.cell_maps_with_doors
        return bool(d) and not d["doors_known"] and d["layout_hash"] in maps

    def candidates(self, sid: str, brief: str | None = None) -> tuple[list[str], list[tuple]]:
        """(placements of the archive that are candidates of the shape, drawn keys (hash, shape_id, sym) not yet placed).
        A drawing without doors whose cell map has a drawing with doors is left out (`twin_with_doors`). Under an old
        brief (`brief` B30-3S or A40-3S, AR36) a drawing added from a studio project is no candidate. A drawing of format 2
        (room lines, free walls; H220's import) is never listed as missing: the measure code reads format 1 and
        `measure_missing` refuses it, so listing it would stop the whole first-query measuring of a brief (H233)."""
        sh = self.shape(sid)
        key, typ = sh["outline_key"], sh["type"]
        di = self.drawings_index
        so = self.studio_only if self.frozen(brief) else set()
        have = []
        for pl in self.placements_by_shape.get(sid, []):
            h = self.a.placements[pl]["drawn_hash"]
            d = di.get(h)
            if (d and d["outline_key"] == key and d["apt_type"] == typ and h not in so and not self.twin_with_doors(h, brief)
                    and not self.stale_completion(pl)):
                have.append(pl)
        missing = []
        syms = K.outline_symmetries("", sh["W"], sh["H"], {tuple(c) for c in sh["cells"]})
        for h, d in sorted(di.items()):
            if (d["completed"] or d["malformed"] or d["outline_key"] != key or d["apt_type"] != typ or h in so
                    or d["format"] == 2 or self.twin_with_doors(h, brief)):
                continue
            placed = [s for s in syms if (h, sid, s) in self.placed_drawn]
            for s in syms:
                if s in placed:
                    continue
                if placed and self._same_placement(h, s, placed):
                    continue                  # a drawing symmetric under s and a placed symmetry: the same placement
                missing.append((h, sid, s))
        return sorted(have), missing

    def _same_placement(self, h: str, s: str, placed: list[str]) -> bool:
        """True when the drawing placed under `s` is cell for cell, letter for letter and door for door the drawing placed
        under one of `placed` (a drawing with a mirror symmetry of its own: both give one measured placement)."""
        from ..archive import doors as D
        doc = self.a.drawing(h)
        mine = canonical_bytes(D.placed_layout(doc, s))
        return any(canonical_bytes(D.placed_layout(doc, q)) == mine for q in placed)

    # ---- first-query measuring (AR5) ------------------------------------------------------------------------------
    def measure_missing(self, keys: list[tuple], procs: int | None = None, chunk: int = 500, log=None,
                        staging: Path | None = None, source: dict | None = None, into: str = "cache",
                        stamp: dict | None = None, run_time: str | None = None) -> dict:
        """Measure drawn placements that are not in the archive yet (door completion, geom, furn, qual: the import's
        code) and keep them as facts (AR5). Chunks are computed first and staged under `staging` (default
        `<scratch>/library_first_query/`, gitignored; a relaunch reuses staged chunks); then everything is written in one
        pass through the store under the cache lock (AR25: `<STC_HOME>/cache/`, never the committed archive): completed
        drawings, `doors_completed` lineage lines, placements (source `first_query`, or `source`), and the measure lines.
        Returns the counts written.

        `into="archive"` (ARCHIVE.md section 3.2, step 6): the placements are occurred placements (a design
        added from a studio project), which belong to the committed archive (AR25); they are written there under the
        archive lock, with their completed drawings and lineage lines where the archive lacks them, and the measuring run
        is recorded with kind `studio_add` (`stamp`, default `stc.deps.stamp_cached()`, and `run_time`, so a replay
        writes the same bytes). Refused unless `source` is an occurrence (`{"kind": "occurrence", "occ_id", ...}`): a
        query never writes the committed archive."""
        if into not in ("cache", "archive"):
            raise ValueError("into must be 'cache' or 'archive'")
        if into == "archive" and not (isinstance(source, dict) and source.get("kind") == "occurrence" and source.get("occ_id")):
            raise RuntimeError("measuring into the committed archive is refused unless every key's source is an occurrence "
                               "(AR25: only occurred placements belong to the committed archive)")
        from ..archive.keys import lineage_key
        from ..archive.store import Store
        from .measures import runs as RUNS
        from .measures import furn as FN
        from .measures import geom as GM
        from .measures import qual as QM
        vers = {"geom": GM.version(), "furn": FN.version(), "qual": QM.version()}
        for fam, v in vers.items():
            if self.a.version(fam) != v:
                raise RuntimeError(f"first-query measuring refused: the archive reads {fam} {self.a.version(fam)}, the code is {v}")
        f2 = [k[0] for k in keys if self.a.has_drawing(k[0]) and (self.a.drawing(k[0]) or {}).get("format") == 2]
        if f2:      # H220: the measure code reads cells and doors (format 1); a format-2 drawing would be measured as another plan
            raise RuntimeError(f"measuring refused: {len(f2)} drawing(s) of format 2 (open room lines, free walls), which the archive's "
                               f"measure code cannot read yet (docs/open_walls.md P5), e.g. {f2[0]}")
        procs = procs or 6
        staging = Path(staging) if staging else config.scratch_dir() / "library_first_query"
        staging.mkdir(parents=True, exist_ok=True)
        keys = sorted(set(keys))
        files = []
        calls = hits = 0
        for k0 in range(0, len(keys), chunk):
            part = keys[k0:k0 + chunk]
            # AR28: a chunk holding a protocol drawing is staged under a name of its own, so a chunk staged before AR28
            # (inferred doors) is never reused for it; other chunks keep their names
            proto = sorted(k[0] for k in part if k[0] in self.protocol_drawings)
            name = sha256_bytes(canonical_bytes([list(k) for k in part]) + canonical_bytes(vers)
                                + (canonical_bytes(source) if source else b"")
                                + (canonical_bytes({"designed_only": proto, "path": _designed_only_path()}) if proto else b""))[:24]
            f = staging / f"{name}.json"
            files.append(f)
            if f.exists():
                continue
            rec, st = self._measure_chunk(part, vers, procs, log, source=source)
            calls += st["furnisher_calls"]
            hits += st["cache_hits"]
            tmp = f.with_suffix(".tmp")
            tmp.write_bytes(canonical_bytes(rec))
            tmp.replace(f)
            if log:
                log(f"first-query measuring: {min(k0 + chunk, len(keys))} of {len(keys)} drawn placements computed "
                    f"({st['furnisher_calls']} Furnisher calls, {st['cache_hits']} cache hits)")
        # AR25: a query measures into the rebuildable cache (`<STC_HOME>/cache/`), never into the committed archive; the
        # split (`stc.archive.cache.split`) moves library members under the presets into the archive. An occurred
        # placement of a design added from a studio project goes into the archive (`into="archive"`, checked above).
        if into == "archive":
            store = Store(self.a.root)
            in_target = lambda rel: (self.a.root / rel).exists()       # noqa: E731
            lineage_have = {lineage_key(l) for l in _table_rows(self.a.root / "tables/lineage.jsonl")}
        else:
            if self.a.cache_root is None:
                raise RuntimeError("first-query measuring needs the cache (Archive(cache=True)): it never writes into the committed archive")
            store = Store(self.a.cache_root)
            in_target = None
            lineage_have = None
        w = Counter()
        sh = lambda r: r["pl_id"][:2]
        with store.lock:
            ptab = store.table("tables/placements.jsonl", lambda p: p["pl_id"])
            ltab = store.table("tables/lineage.jsonl", lineage_key)
            tabs = {fam: store.sharded(f"measures/{vers[fam]}", lambda r: r["pl_id"], sh) for fam in ("geom", "furn", "qual")}
            appended = {v: [] for v in vers.values()}
            for f in files:
                rec = json.loads(f.read_bytes().decode("utf-8"))
                for d in rec["completed"]:
                    if (not in_target(store.drawing_rel(d["hash"]))) if in_target else not self.a.has_drawing(d["hash"]):
                        w["drawings"] += store.put_drawing(d)
                have_l = lineage_have if lineage_have is not None else {lineage_key(l) for l in self.a.lineage}
                w["lineage"] += ltab.append([l for l in rec["lineage"] if lineage_key(l) not in have_l])
                n = ptab.append(rec["placements"])
                w["placements"] += n
                for fam in ("geom", "furn", "qual"):
                    appended[vers[fam]] += RUNS.new_keys(tabs[fam], rec[fam], lambda r: r["pl_id"])     # T011
                    w[fam] += tabs[fam].append(rec[fam])
                self.measured_on_query += [{"pl_id": p["pl_id"], "drawn_hash": p["drawn_hash"], "shape_id": p["shape_id"],
                                            "drawn_sym": p["drawn_sym"]} for p in rec["placements"]]
            # T011: the dependency stamp under which these lines were measured (a record per family version)
            from ..deps import stamp_cached
            RUNS.record(store, stamp if stamp is not None else stamp_cached(), appended,
                        kind="studio_add" if into == "archive" else "first_query", time=run_time)
        w["furnisher_calls"] = calls
        w["furnisher_cache_hits"] = hits
        self.written.update(w)
        if log:
            log(f"first-query measuring: written {dict(w)}")
        self.reload()
        return dict(w)

    def _measure_chunk(self, part: list[tuple], vers: dict, procs: int, log=None, source: dict | None = None) -> tuple[dict, dict]:
        from ..archive import doors as D
        from .measures import furn as FN
        from .measures import geom as GM
        from .measures import qual as QM
        items, placements, completed, lineage = [], [], {}, []
        from ..archive import doors_designed as DD
        from ..archive import snap as SN
        for h, sid, sym in part:
            drawing = self.a.drawing(h)
            shape = self.shape(sid)
            letters = None
            protocol = h in self.protocol_drawings
            if protocol:
                # a drawing made under the 2-cell door protocol (AR28): its designed doors only, nothing inferred
                c = DD.complete(drawing, shape, sym)
            else:
                if SN.is_snapped(drawing):
                    # a moved version (AR24) is completed in the letters its original's placement was checked in, if any
                    op = self.a.pl_of_drawn(drawing["doors_snapped_from"], sid, sym)
                    letters = (((self.a.placements[op].get("door_completion") or {}).get("letters") or {}).get("map")) if op else None
                c = SN.complete_snapped(drawing, shape, sym, letters=letters)
            doc = c["doc"] if c["needs_completion"] else drawing
            mh, msym = c["measured_hash"], c["measured_sym"]
            pl = GM.pl_id(mh, sid, msym)
            if pl in self.a.placements or any(p["pl_id"] == pl for p in placements):
                continue
            dc = {kk: c.get(kk) for kk in ("category", "subcategory", "engine", "n_interior_rooms", "inferred_rooms", "replaced_rooms",
                                           "designed_rooms_used", "unreached_rooms", "entry", "entry_entered")}
            dc["inference"] = c["doc"]["completion"]["inference"] if c["needs_completion"] else None
            dc.update(regime=c.get("regime"), entrance_tie=c.get("entrance_tie"),
                      letters={"letters": ["canonical (first query: no source with the letters as checked)"], "regime": c.get("regime"), "map": None}
                      if not letters else {"letters": ["as its original's placement (AR24)"], "regime": c.get("regime"), "map": dict(sorted(letters.items()))})
            if protocol:
                dc.update(path=c["path"], letters=None)
            placements.append({"pl_id": pl, "hash": mh, "drawn_hash": h, "shape_id": sid, "sym": msym, "drawn_sym": sym,
                               "completed": c["needs_completion"], "door_completion": dc, "sources": [dict(source or FIRST_QUERY_SOURCE)]})
            if c["needs_completion"] and mh not in completed and not self.a.has_drawing(mh):
                completed[mh] = dict(c["doc"], completed_for={"shape_id": sid, "sym": msym,
                                                              "note": "the shape of the first query that completed it (stc.evals.library, decision AR5); every shape with the same outline and app door sides gives the same completion (tables/placements.jsonl lists every placement)"})
                lineage.append({"level": "drawing", "relation": "doors_completed", "child": {"hash": mh}, "parent": {"hash": h},
                                "inference": c["doc"]["completion"]["inference"], "engine": c["doc"]["completion"]["engine"],
                                "who": {"kind": (source or FIRST_QUERY_SOURCE)["kind"], "tool": "stc.evals.library (first-query measuring, door completion)"},
                                "reason": "drawing completed when first queried: missing doors inferred, the entrance stored as the app door (archive_design.md section 1, decisions AR5, AR6)"})
            items.append({"pl_id": pl, "hash": mh, "drawn_hash": h, "doc": doc, "shape": shape, "sym": msym})
        if not items:
            return {"placements": [], "completed": [], "lineage": [], "geom": [], "furn": [], "qual": []}, {"furnisher_calls": 0, "cache_hits": 0}
        for it in items:
            it["g"] = GM.record(it["pl_id"], it["hash"], it["drawn_hash"], it["shape"], it["sym"], it["doc"], vers["geom"])
        frecs, fst = FN.run_many(items, procs=procs, ver=vers["furn"])
        qrecs = QM.run_many(items, procs=procs, ver=vers["qual"])
        return ({"placements": placements, "completed": [completed[k] for k in sorted(completed)], "lineage": lineage,
                 "geom": [it["g"] for it in items], "furn": frecs, "qual": qrecs}, fst)

    # ---- choice-key facts -------------------------------------------------------------------------------------------
    def facts(self, pl: str, brief: str | None) -> dict:
        """{context, source, design_label, sym, origin} of the choice key for one placement. A moved version (AR24) has
        the facts of its original's placement (same shape, same drawn symmetry): the same design, drawn in the same
        context; only its measures are its own."""
        p = self.a.placements[pl]
        orig = self.original_of.get(p["drawn_hash"])
        if orig is not None:
            op = self.a.pl_of_drawn(orig, p["shape_id"], p["drawn_sym"])
            if op is not None:
                f = dict(self.facts(op, brief))
                f["origin"] = f["origin"] + "; of the original placement (moved doors, AR24)"
                return f
            p = dict(p, drawn_hash=orig)
        sh = self.shape(p["shape_id"])
        mine = context_signature(sh)
        occs = self.occs_of(p["drawn_hash"], brief)
        ctx = "rechecked"
        for o in occs:
            if not o.get("shape_id"):
                continue
            try:
                so = self.shape(o["shape_id"])
            except FileNotFoundError:
                continue
            if so["outline_key"] != sh["outline_key"]:
                continue
            if context_signature(so, compose_sym(p["drawn_sym"], o["sym"])) == mine:
                ctx = "exact"
                break
        # V3 applied an archive drawing's symmetry to its stored (canonical) layout: the drawn symmetry
        return {"context": ctx, "source": "ARCH", "design_label": f"ARCH {p['drawn_hash']}", "sym": p["drawn_sym"], "origin": "archive"}

    # ---- evaluation -------------------------------------------------------------------------------------------------
    def _cache_file(self, h: str, brief: str | None) -> Path | None:
        """The evaluation cache of a rule set and brief (`<scratch>/library_cache/`, gitignored, never authoritative): keyed
        by the rule-set hash, the measure versions, the ranking, the brief, and the size and time of the tables the facts
        and candidates come from, so any change of the archive's tables gives a new file."""
        if not self.disk_cache:
            return None
        fp = []
        for rel in ["tables/placements.jsonl", "tables/lineage.jsonl"] + sorted(
                f"tables/occurrences/{q.name}" for q in (self.a.root / "tables" / "occurrences").glob("*.jsonl")):
            q = self.a.root / rel
            st = q.stat() if q.exists() else None
            fp.append([rel, st.st_size if st else None, st.st_mtime_ns if st else None])
        if self.a.cache_root is not None:
            for rel in ["tables/placements.jsonl", "tables/lineage.jsonl"]:
                q = self.a.cache_root / rel
                st = q.stat() if q.exists() else None
                fp.append(["cache/" + rel, st.st_size if st else None, st.st_mtime_ns if st else None])
        # "release_facts" stays in the key (always True, the value of every file written before R5), so those files stay found
        key = canonical_bytes({"ruleset": h, "measures": self.a.measure_versions(), "ranking": RANKING_ID, "brief": brief,
                               "release_facts": True, "tables": fp, "format": LIBRARY_FORMAT,
                               "archive": str(self.a.root.resolve()), "entrance_requirement": _entrance_requirement()})
        return config.scratch_dir() / "library_cache" / f"{sha256_bytes(key)[:32]}.json"

    def evaluate(self, ruleset: str | dict, pls: list[str], brief: str | None) -> dict[str, dict]:
        """{pl_id: {passed, failed, not_computable, key, labels, score, facts}} under a rule set (cached per instance and
        on disk, `_cache_file`). Placements are read in pl_id order, so each measure shard is read once."""
        from ..archive import doors_designed as DD
        doc = self.a.ruleset(ruleset) if isinstance(ruleset, str) else ruleset
        h = RS.ruleset_hash(doc)
        if not hasattr(self, "_compiled"):
            self._compiled = {}
        if h not in self._compiled:
            self._compiled[h] = R.compile_ruleset(doc)
        crs = self._compiled[h]
        rk = self.ranking()
        if not hasattr(self, "_disk"):
            self._disk = {}
        dk = (h, brief)
        if dk not in self._disk:
            f = self._cache_file(h, brief)
            got = {}
            if f is not None and f.exists():
                try:
                    got = json.loads(f.read_bytes().decode("utf-8"))
                except ValueError:
                    got = {}
            self._disk[dk] = {"file": f, "rows": got, "dirty": False}
        disk = self._disk[dk]
        out = {}
        for pl in sorted(pls):
            ck = (h, brief, pl)
            if ck not in self._eval_cache and pl in disk["rows"]:
                row = disk["rows"][pl]
                row["key"] = _tuplify(row["key"])
                self._eval_cache[ck] = row
            if ck not in self._eval_cache:
                m = self.a.measure_dict(pl)
                res = self.a.judge(crs, doc, pl, m)               # AR28, AR31: the one judge of every reader
                f = self.facts(pl, brief)
                m["placement"].update(context=f["context"], source=f["source"], design_label=f["design_label"])
                m["placement"]["sym"] = f["sym"]          # the choice key's symmetry: from the design's own frame (V5)
                key = rk.key(m, res)
                fur = (m.get("apartment") or {}).get("furnisher") or {}
                self._eval_cache[ck] = {"passed": res["passed"], "valid": res["valid"], "gate": res["gate"], "failed": res["failed"],
                                        "not_computable": res["not_computable"], "key": key,
                                        "labels": (m.get("placement") or {}).get("type_labels"), "score": fur.get("score"),
                                        "complete": fur.get("complete"), "facts": f}
                disk["rows"][pl] = self._eval_cache[ck]
                disk["dirty"] = True
            out[pl] = self._eval_cache[ck]
        if disk["dirty"] and disk["file"] is not None:
            disk["file"].parent.mkdir(parents=True, exist_ok=True)
            tmp = disk["file"].with_suffix(".tmp")
            tmp.write_bytes(json.dumps(disk["rows"], sort_keys=True, ensure_ascii=False).encode("utf-8"))
            tmp.replace(disk["file"])
            disk["dirty"] = False
        return out

    def ranking(self) -> K.CompiledRanking:
        if not hasattr(self, "_rank"):
            self._rank_doc = RS.resolve_ranking(RANKING_ID)
            self._rank = K.compile_ranking(self._rank_doc)
        return self._rank

    def false_positive(self, pl: str) -> list[str]:
        vs = self.status._verdicts_by_pl.get(pl, [])
        return sorted(v["verdict_id"] for v in vs if v["kind"] == "false_positive" and v["verdict_id"] not in self.status._withdrawn)

    # ---- one shape ----------------------------------------------------------------------------------------------------
    def snap_filter(self, have: list[str], policy: str) -> tuple[list[str], int]:
        """The candidates under a snap policy (`snap_policy`): `original` leaves out the moved versions, `moved` the
        originals that have a moved version (AR24). Returns (kept, number left out)."""
        P = self.a.placements
        if policy == "original":
            kept = [pl for pl in have if P[pl]["drawn_hash"] not in self.original_of]
        elif policy == "moved":
            kept = [pl for pl in have if P[pl]["drawn_hash"] not in self.snapped_children]
        else:
            raise ValueError(f"unknown snap policy {policy!r}")
        return kept, len(have) - len(kept)

    def rank_shape(self, sid: str, ruleset, brief: str | None, threshold: float = 0.85, tolerance: float = 1e-12,
                   snaps: str = "auto") -> dict:
        """The interiors of one shape: every eligible candidate in choice-key order, distinct from all interiors taken
        before it. `snaps`: `auto` (the rule set's `snap_policy`), `original` or `moved` (AR24)."""
        import numpy as np
        sh = self.shape(sid)
        W, H = sh["W"], sh["H"]
        cells = {tuple(c) for c in sh["cells"]}
        syms = K.outline_symmetries("", W, H, cells)
        rs_doc = self.a.ruleset(ruleset) if isinstance(ruleset, str) else ruleset
        policy = self.snap_policy(rs_doc) if snaps == "auto" else snaps
        have, missing = self.candidates(sid, brief)
        have, n_snap_out = self.snap_filter(have, policy)
        ev = self.evaluate(ruleset, have, brief)
        elig, fp_excl, nolab = [], [], []
        for pl in have:
            e = ev[pl]
            if not e["passed"]:
                continue
            fp = self.false_positive(pl)
            if fp:
                fp_excl.append({"pl_id": pl, "verdicts": fp})
                continue
            if e["labels"] is None:
                nolab.append(pl)
                continue
            elig.append(pl)
        elig.sort(key=lambda pl: (ev[pl]["key"], pl))
        inside = np.array([k for k in range(W * H) if (k % W, k // W) in cells], dtype=np.int64)
        perms = {s: np.array([_mirror_index(k, s, W, H) for k in range(W * H)], dtype=np.int64) for s in syms}

        def arr(lab):
            return np.frombuffer(lab.encode("ascii"), dtype=np.uint8)
        taken, entries = [], []
        for pl in elig:
            e = ev[pl]
            b = arr(e["labels"])
            bims = [b[perms[s]][inside] for s in syms]
            worst, ok = 0.0, True
            for t in taken:
                if t["design"] == e["facts"]["design_label"]:
                    ok, worst = False, 1.0
                    break
                ag = max(float(np.count_nonzero(t["a"] == bi)) / len(inside) for bi in bims)
                worst = max(worst, ag)
                if ag >= threshold - tolerance:
                    ok = False
                    break
            if not ok:
                continue
            taken.append({"pl": pl, "design": e["facts"]["design_label"], "a": b[inside]})
            entries.append({"pl_id": pl, "rank": len(entries), "score": e["score"], "agreement_with_better": round(worst, 4) if len(taken) > 1 else None,
                            "design_label": e["facts"]["design_label"], "source": e["facts"]["source"], "context": e["facts"]["context"],
                            "sym": e["facts"]["sym"], "facts_from": e["facts"]["origin"], "flags": []})
        return {"shape_id": sid, "type": sh["type"], "n_candidates": len(have) + len(missing), "n_placements": len(have),
                "n_unmeasured": len(missing), "n_passed": sum(1 for pl in have if ev[pl]["passed"]), "n_eligible": len(elig),
                "false_positive_excluded": fp_excl, "passed_without_labels": nolab, "entries": entries,
                "interiors": [x["pl_id"] for x in entries], "outline_symmetries": syms, "snaps": policy, "n_snap_left_out": n_snap_out,
                "anchor": None}       # no anchor since the releases went (R5); the field stays in the result


def _table_rows(p: Path) -> list[dict]:
    if not p.is_file():
        return []
    with open(p, "rb") as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


def _designed_only_path() -> str:
    from ..archive import doors_designed as DD
    return DD.COMPLETION_PATH


def _entrance_requirement() -> str:
    from ..archive import doors_designed as DD
    return DD.ENTRANCE_REQUIREMENT


def _snap_version() -> str:
    from ..archive import snap as SN
    return SN.SNAP_VERSION


def _tuplify(x):
    """A ranking key read back from JSON (lists) as the tuples `CompiledRanking.key` returns."""
    return tuple(_tuplify(v) for v in x) if isinstance(x, list) else x


def _mirror_index(k: int, sym: str, W: int, H: int) -> int:
    """Index into the labels of b of cell k after the mirror (as `rankings.mirror_labels`)."""
    x, y = k % W, k // W
    fx, fy = FLIP[sym]
    sx = W - 1 - x if fx else x
    sy = H - 1 - y if fy else y
    return sy * W + sx


# ------------------------------------------------------------------------------------------------ public function -----

def library(brief: str, version: str | None = None, ruleset_id: str | dict | None = None, *, home=None, measure: bool = True,
            procs: int | None = None, log=None, lib: Library | None = None, snaps: str = "auto") -> dict:
    """The interior library of a brief under a rule set (module docstring). `version` defaults to the brief's only
    version; `ruleset_id` must be named (there is no default rule set). `measure`: measure and keep the candidates the
    archive has not measured yet (AR5); with False they are only counted (`unmeasured`), and the library is computed from
    the measured ones. `snaps` (AR24, `Library.snap_policy`): `auto` takes the moved versions of old designed point doors
    in place of their originals under a rule set with DOOR version 2 and leaves them out otherwise; `original` or `moved`
    forces one (`original` under `base-2026-10-13` is the library before AR24)."""
    if snaps not in ("auto", "original", "moved"):
        raise ValueError("snaps must be 'auto', 'original' or 'moved'")
    t0 = time.time()
    L = lib or Library(home=home)
    from ..archive.remove import release_removed_words, ruleset_removed_words
    gone = release_removed_words(L.a.root.parent, brief, version) or ruleset_removed_words(L.a.root.parent, ruleset_id)
    if gone:                     # H275: also with a rule set named, and whatever the home's cache still holds
        raise ValueError(gone)
    if ruleset_id is None:
        raise ValueError(f"{brief} {version}: name a rule set (there is no default rule set)")
    rs_doc = L.a.ruleset(ruleset_id) if isinstance(ruleset_id, str) else ruleset_id
    rs_hash = RS.ruleset_hash(rs_doc)
    rs_id = rs_doc.get("ruleset") if isinstance(rs_doc, dict) else ruleset_id
    shapes, how = L.shapes_in_use(brief, version)
    if not shapes:
        raise ValueError(f"{brief} {version}: no shape in use")
    # first-query measuring
    missing = []
    no_app_door = []
    for sid in sorted(shapes):
        if L.shape(sid)["app_door"]["a_m"] is None:
            # an apartment the app gave no door side (a new brief, T015): its placements cannot be measured (the app
            # door is part of every placement's measures), so the shape gets no interior and is reported
            no_app_door.append(sid)
            continue
        missing += L.candidates(sid, brief)[1]
    written = {}
    n_missing = len(missing)
    n_before = len(L.measured_on_query)
    if missing and measure:
        if log:
            log(f"{brief}: {len(missing)} candidate placements not measured yet; measuring them (AR5)")
        written = L.measure_missing(missing, procs=procs, log=log)
    # one pass over every candidate in pl_id order (each measure shard read once), then per shape from the cache
    every = []
    for sid in sorted(shapes):
        every += L.candidates(sid, brief)[0]
    L.evaluate(rs_doc, every, brief)
    out_shapes = {}
    infeasible = []
    for sid, info in sorted(shapes.items()):
        recs = info["records"]
        r = L.rank_shape(sid, rs_doc, brief, snaps=snaps)
        entries = [dict(x, flags=list(x["flags"])) for x in r["entries"]]
        status = "interiors"
        if not entries:
            status = "infeasible"
            infeasible.append(sid)
        lib_ids = [x["pl_id"] for x in entries]
        # slots: the first three interiors, a missing one falling back to the better-ranked one
        if lib_ids:
            slots = {k: {"pl_id": lib_ids[min(i, len(lib_ids) - 1)], "interior_fallback": i >= len(lib_ids), "source": "library",
                         "library_rank": min(i, len(lib_ids) - 1)} for i, k in enumerate(SLOTS)}
        else:
            slots = {}
        # "release_slots" and "exception" stay in the result, None as for every brief since the releases went (R5)
        out_shapes[sid] = {"records": recs, "type": info["type"], "status": status, "interiors": lib_ids, "entries": entries,
                           "slots": slots, "release_slots": None, "exception": None, "subdivisions": info["subdivisions"],
                           **{k: r[k] for k in ("n_candidates", "n_placements", "n_unmeasured", "n_passed", "n_eligible",
                                                "false_positive_excluded", "passed_without_labels", "outline_symmetries", "anchor",
                                                "snaps", "n_snap_left_out")}}
    built = sorted({s for v in shapes.values() for s in v["subdivisions"]})
    sizes = Counter(len(v["interiors"]) for v in out_shapes.values() if v["status"] == "interiors")
    by_size = {"1": sizes.get(1, 0), "2": sizes.get(2, 0), "3": sizes.get(3, 0), "more": sum(n for k, n in sizes.items() if k > 3)}
    # the fields of the removed release paths stay with the values every library has had since the releases went (R5):
    # "release" None, "is_release_ruleset" False, "exceptions" and "anchor" "release", no exception or dropped shape
    res = {
        "format": LIBRARY_FORMAT, "brief": brief, "version": version, "release": None,
        "ruleset": {"id": rs_id, "hash": rs_hash, "is_release_ruleset": False},
        "ranking": {"id": RANKING_ID, "hash": RS.ruleset_hash(L._rank_doc) if hasattr(L, "_rank_doc") else None,
                    "distinct": {"threshold": 0.85, "tolerance": 1e-12, "over": "outline mirror symmetries", "input": "placement.type_labels"}},
        "measure_versions": L.a.measure_versions(), "shapes_from": how, "exceptions": "release", "anchor": "release",
        "snaps": {"asked": snaps, "policy": L.snap_policy(rs_doc) if snaps == "auto" else snaps, "version": _snap_version()},
        "shapes": out_shapes,
        "exception_shapes": [], "dropped_shapes": [], "infeasible_shapes": infeasible,
        "shapes_without_app_door": no_app_door,
        "subdivisions": {"built": len(built), "dropped": [], "remaining": len(built)},
        "first_query": {"candidates_unmeasured": n_missing, "measured": len(L.measured_on_query) - n_before,
                        "written": written, "measure": measure},
        "counts": {"shapes": len(out_shapes), "shapes_with_interiors": sum(1 for v in out_shapes.values() if v["status"] == "interiors"),
                   "interiors": sum(len(v["interiors"]) for v in out_shapes.values() if v["status"] == "interiors"),
                   "shapes_by_interiors": by_size, "exception_shapes": 0, "dropped_shapes": 0,
                   "infeasible_shapes": len(infeasible),
                   "candidates": sum(v["n_candidates"] for v in out_shapes.values()),
                   "unmeasured_now": sum(v["n_unmeasured"] for v in out_shapes.values())},
        "seconds": round(time.time() - t0, 1),
    }
    return res


# ------------------------------------------------------------------------------------------------------- export -----

def check_export_folder(out_dir) -> Path:
    """The export folder, resolved; a folder inside the clone is refused (DR12)."""
    out = Path(out_dir).resolve()
    root = config.repository_root_of(out)
    if root is not None:
        raise ValueError(f"{out}: inside the repo; a library is written to a folder outside it (DR12)")
    return out


def export(lib_result: dict, out_dir, home=None, lib: Library | None = None) -> dict:
    """Write a computed library to a folder the user names (DR12; never into the repo): `library.json` (the result),
    `interiors.csv` (one row per shape and interior) and per interior its drawing as placed in the shape
    (`layouts/<shape_id>/<rank>_<pl_id>.json`). Refuses a folder inside the clone."""
    out = check_export_folder(out_dir)
    L = lib or Library(home=home)
    out.mkdir(parents=True, exist_ok=True)
    from ..archive import doors as D
    n = 0
    rows = ["shape_id,records,type,status,rank,pl_id,score,agreement_with_better,design_label,source,context,flags"]
    for sid, s in lib_result["shapes"].items():
        for e in s["entries"]:
            p = L.a.placements[e["pl_id"]]
            doc = L.a.drawing(p["hash"])
            lay = D.placed_layout(doc, p["sym"])
            d = out / "layouts" / sid
            d.mkdir(parents=True, exist_ok=True)
            (d / f"{e['rank']:02d}_{e['pl_id']}.json").write_bytes(canonical_bytes(
                {"pl_id": e["pl_id"], "shape_id": sid, "records": s["records"], "type": s["type"], "rank": e["rank"],
                 "hash": p["hash"], "drawn_hash": p["drawn_hash"], "sym": p["sym"], "layout": lay}) + b"\n")
            n += 1
            rows.append(",".join(str(x) for x in (sid, "|".join(s["records"]), s["type"], s["status"], e["rank"], e["pl_id"],
                                                   "" if e["score"] is None else e["score"],
                                                   "" if e["agreement_with_better"] is None else e["agreement_with_better"],
                                                   '"' + e["design_label"].replace('"', "'") + '"', e["source"], e["context"],
                                                   "|".join(e.get("flags") or []))))
    (out / "library.json").write_bytes(canonical_bytes(lib_result) + b"\n")
    (out / "interiors.csv").write_bytes(("\n".join(rows) + "\n").encode("utf-8"))
    return {"folder": str(out), "layouts": n, "shapes": len(lib_result["shapes"])}
