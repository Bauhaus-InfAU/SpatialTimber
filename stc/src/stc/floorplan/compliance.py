"""The archive against a project's design files, fast (H209; decision IN42, item 12 of docs/design-skill/for-the-app.md).

Three parts, each also reached through `stc.floorplan.tools` (the app's only way into the checks):

1. The shape variant's id (`variant_id`, `ids_of`). The archive's shape id (`sh1`, `stc.archive.importer.shapes.sh1`) and
   the catalogue id of the unfit list (H174's `shapes.json`, the same `sh1`) hash the app door's segment in metres too: the
   subdivision app's door, 1 m wide and anywhere along two cell sides. A brief keeps only the two sides (`default_entrance`),
   so `brief.shape_of` rebuilds the segment over the whole two sides and its `sh1` never equals the catalogue's (H209:
   0 of 297 refill briefs; every other fact equal in 299 of 299). `variant_id` (`sv1`) hashes what both have, in a frame
   that every mirror of the outline (and the half turn) maps to the same bytes: the apartment type, the cells, every outline side
   with its kind (facade, core, corridor, party, other) and the entrance wall's sides. Two variants that differ only by
   where the app's 1 m door lies on its two sides get one `sv1`. `outline_id` (`so1`) is the same without the side kinds
   and the entrance wall (the outline and the type).
2. The facts and the judge. `facts_of(brief, plan, files)` measures a placed plan once (`tools.run_measure`) and keeps what
   the rules and the criteria lines read: the measure dict, the kitchens' openings, the zones, the brief, the plan, the
   room letters, the furniture result as the check gives it; keyed by the interior, the shape it is placed on, the tools'
   version (`tools.tools_stamp`), the furniture set and the zone list in force. `judge(facts, files)` gives the check's
   verdict under any criteria files without measuring again: the rule set of the files (`tools.effective_ruleset`,
   cached per overlay) judges the stored measure dict (`designer.check.judge`, as `tools.rejudge`) and every ticked
   criteria line is read by the check's own function (`tools._criterion_line`); it never calls `check_plan` (no goals,
   no agreements). `archive_compliance(files)` does this for every interior of the archive (as `reuse` takes them: drawn,
   not malformed, no false positive, the moved version where there is one, on the shape where it was drawn) and of staged
   folders, from a rebuildable cache (`FactsStore`, SQLite, default `<home>/archive/facts.sqlite` beside `index.sqlite`,
   not in git). `build_facts` fills it (`stc archive facts build`).
3. The one answer per apartment shape (`shape_answer`): `has` (complying interiors on this variant under the project's
   files, with the count), `none_yet`, `none_yet_hard`, `cannot` (a proof: the screen's argument, live on this variant
   under the project's files, or a proof by hand of the unfit list that applies). See `shape_answer`.
"""
from __future__ import annotations

import contextlib
import copy
import hashlib
import json
import os
import sqlite3
import sys
import threading
import time
import zlib
from collections import Counter, defaultdict
from pathlib import Path

FACTS_FORMAT = "stc-plan-facts@1"
RESULT_FORMAT = "stc-archive-compliance@1"
ANSWER_FORMAT = "stc-shape-answer@1"
VARIANT_VERSION = "sv1"
OUTLINE_VERSION = "so1"
FACTS_FILE = "facts.sqlite"
# the version of the kept interior lists (their fields and ids); a kept list of another version is made again
LIST_VERSION = 4        # 3 (H235): archive rows carry src_sym and owns (the shape tier of reuse); 4 (H246): owns and
                        # the rest from the committed archive alone (a list kept under 3 may hold the cache's placements)
UNFIT_FORMATS = ("stc-unfit-shapes@3", "stc-unfit-shapes@4")

# --------------------------------------------------------------------------------------------- 1. the variant id ---

# the symmetries of the grid as matrices (a, b, c, d): x' = a x + b y, y' = c x + d y. The id is taken over the four
# mirrors (`MIRRORS`: id, mx, my, mxy = the half turn), the symmetries under which the archive places a drawing on an
# outline (`occupancy.SYM`, `reuse.SYM_ORDER`) and under which its outline keys are canonical (`shapelib.canonical_mirrored`):
# a quarter turn gives another outline key in the archive and so another variant.
D4 = ((1, 0, 0, 1), (-1, 0, 0, 1), (1, 0, 0, -1), (-1, 0, 0, -1), (0, 1, 1, 0), (0, -1, 1, 0), (0, 1, -1, 0), (0, -1, -1, 0))
MIRRORS = D4[:4]
_DIR = {"N": (0, 1), "S": (0, -1), "E": (1, 0), "W": (-1, 0)}
_SIDE = {v: k for k, v in _DIR.items()}


def _canon_bytes(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def record_of(x: dict) -> dict | None:
    """The shape record of a brief (`brief.shape_of`; None when the tools cannot read it) or `x` itself when it is a shape
    record already (it has `cells` and `sides`)."""
    from . import brief as B
    if isinstance(x, dict) and x.get("format") == B.FORMAT:
        rec, fit, _notes = B.shape_of(x)
        return None if fit else rec
    if isinstance(x, dict) and "cells" in x and "sides" in x:
        return x
    return None


def _signatures(rec: dict) -> tuple[bytes, bytes]:
    """(variant signature, outline signature) of a shape record: the smallest canonical bytes over the four mirrors
    (cells and sides moved to the origin)."""
    typ = rec.get("type")
    cells = [tuple(c) for c in rec["cells"]]
    sides = [(s["cell"][0], s["cell"][1], s["side"], s.get("flag") or "other") for s in rec["sides"]]
    # the entrance wall: the record's door wall; a record without one (an older shape, `door_wall_null_reason`) has its
    # app door as the entrance to draw, which is what `brief.shape_of` makes of the brief written from it
    # (`default_entrance` without `entrance_wall`), so both routes give one id
    dw = (rec.get("door_wall") or {}).get("sides")
    if dw is None:
        dw = (rec.get("app_door") or {}).get("sides") or None
    dw = None if dw is None else [tuple(s) for s in dw]
    best_v = best_o = None
    for a, b, c, d in MIRRORS:
        tc = [(a * (2 * i + 1) + b * (2 * j + 1), c * (2 * i + 1) + d * (2 * j + 1)) for i, j in cells]
        mx, my = min(p[0] for p in tc), min(p[1] for p in tc)

        def cell(i, j):
            x, y = a * (2 * i + 1) + b * (2 * j + 1), c * (2 * i + 1) + d * (2 * j + 1)
            return ((x - mx) // 2, (y - my) // 2)

        def side(s):
            dx, dy = _DIR[s]
            return _SIDE[(a * dx + b * dy, c * dx + d * dy)]
        W2 = (max(p[0] for p in tc) - mx) // 2 + 1
        H2 = (max(p[1] for p in tc) - my) // 2 + 1
        cs = sorted([list(cell(i, j)) for i, j in cells])
        ss = sorted([[*cell(i, j), side(s), f] for i, j, s, f in sides])
        ds = None if dw is None else sorted([[*cell(i, j), side(s)] for i, j, s in dw])
        bo = _canon_bytes([OUTLINE_VERSION, typ, W2, H2, cs])
        bv = _canon_bytes([VARIANT_VERSION, typ, W2, H2, cs, ss, ds])
        best_v = bv if best_v is None or bv < best_v else best_v
        best_o = bo if best_o is None or bo < best_o else best_o
    return best_v, best_o


def ids_of(x: dict) -> dict:
    """{variant_id, outline_id} of a brief or a shape record (None for both when the tools cannot read the brief)."""
    rec = record_of(x)
    if rec is None:
        return {"variant_id": None, "outline_id": None}
    v, o = _signatures(rec)
    return {"variant_id": hashlib.sha256(VARIANT_VERSION.encode() + b"|" + v).hexdigest(),
            "outline_id": hashlib.sha256(OUTLINE_VERSION.encode() + b"|" + o).hexdigest()}


def variant_id(x: dict) -> str | None:
    """The shape variant's id `sv1` of a brief or a shape record (module docstring, part 1)."""
    return ids_of(x)["variant_id"]


def brief_of_record(rec: dict, brief_id: str | None = None) -> dict:
    """A brief (`floorplan-designer-brief@1`) of a shape record, in the record's frame, as `brief.from_archive` writes it:
    the edges from the sides' kinds, the entrance wall from the door wall, the default entrance from the app door's
    sides."""
    from ..designer.board import wall_runs
    from . import brief as B
    W, H = rec["W"], rec["H"]
    cells = {tuple(c) for c in rec["cells"]}
    rows = ["".join("." if (i, j) in cells else "#" for i in range(W)) for j in range(H - 1, -1, -1)]
    by_kind = defaultdict(list)
    for sd in rec["sides"]:
        by_kind[sd.get("flag") or "other"].append((sd["cell"][0], sd["cell"][1], sd["side"]))

    def st(sides):
        return [{"side": r["side"], "line": r["line"], "from": r["a"], "to": r["b"]} for r in wall_runs(sides)] if sides else []
    edges = []
    for k in B.KINDS:
        edges += [dict(kind=k, **x) for x in st(by_kind.get(k, []))]
    dw = [tuple(s) for s in ((rec.get("door_wall") or {}).get("sides") or [])]
    app = (rec.get("app_door") or {}).get("sides") or []
    return {"format": B.FORMAT, "id": brief_id or str(rec.get("shape_id") or "shape")[:12], "project": "shape record", "message": "",
            "grid_m": B.G, "outline": {"rows": rows}, "edges": edges, "entrance_wall": st(dw),
            "default_entrance": [B.side_mid(*d) for d in app], "apartment_type": rec.get("type"),
            "extra": {"source": {"meaning": "the shape record this brief was written from, in that record's frame",
                                 "value": {"shape_id": rec.get("shape_id"), "outline_key": rec.get("outline_key")}}}}


# ---------------------------------------------------------------------------------------------- 2. the facts ---

def _files(files):
    from . import designfiles as DF
    return files if files is not None else DF.load(DF.master_dir())


def _zone_sig(zt: dict, full: bool) -> list:
    from . import zones as Z
    out = []
    for t in (zt or {}).get("types") or []:
        if not t.get("ticked"):
            continue
        row = [Z._norm_name(t.get("name") or ""), t.get("outdoor"), t.get("counts")]
        if full:
            row += [bool(t.get("facade")), sorted(t.get("entry") or []), t.get("min_depth_m"), t.get("min_area_m2")]
        out.append(row)
    return sorted(out, key=lambda r: json.dumps(r, default=str))


def same_zone_measure(a: dict, b: dict) -> bool:
    """Two zone lists measure a plan alike: the same zone types in force, each outdoor or indoor and counting toward the
    living area alike (`zones.prepare` takes the same cells out); what a zone must meet may differ."""
    return _zone_sig(a, False) == _zone_sig(b, False)


def same_zone_list(a: dict, b: dict) -> bool:
    """Two zone lists say the same for every zone type in force: measured alike and asking the same facade, entry,
    minimum depth and minimum area."""
    return _zone_sig(a, True) == _zone_sig(b, True)


def _is_master_zones(zl: dict | None) -> bool:
    from . import zones as Z
    if zl is None:
        return True
    try:
        return zones_key(zl) == zones_key(Z.load())
    except Exception:   # noqa: BLE001
        return False


def project_zones(files: dict | None) -> dict:
    """The zone list of `files` (IN110, H343): the zone rows of the criteria's table "Room types" with its requirement
    lines (`zones.from_table`), not the repo's `zones.md`; where the table says what zones.md says for every zone in
    force (`same_zone_list`), zones.md's list itself, so its key and every fact stored under it stay; without zone rows
    in the table, zones.md's list as before (H192)."""
    from . import roomtypes as RT
    from . import tools as T
    from . import zones as Z
    f = _files(files)
    zl = Z.load()
    tbl = T.table_of(f)
    if tbl is None or not RT.zone_rows(tbl):
        return zl
    ft = Z.from_table(tbl, f.get("criteria") or [])
    if not zl.get("missing") and same_zone_list(zl, ft):
        return zl
    return ft


def zones_in_force(files: dict | None, zones: dict | None = None) -> dict:
    """The zone list a plan is measured with under `files` (`tools.zone_list` of `zones`): the project's own
    (`project_zones`, the rows of its table) where `zones` is not given or is the repo's zones.md list (IN110, H343)."""
    from . import tools as T
    return T.zone_list(project_zones(files) if _is_master_zones(zones) else zones, files)


def zone_twin(files: dict | None, zones: dict | None = None) -> dict | None:
    """The zone list whose stored facts serve the list in force (`zones_in_force`) when the two differ only in what a
    zone must meet, not in which zones a plan has and how they are measured: zones.md's list (`same_zone_measure`); the
    judge then judges the zones again under the list in force (`Judge._rezone`). None when they are the same list or are
    measured otherwise."""
    from . import zones as Z
    zl = Z.load() if _is_master_zones(zones) else zones
    zf = zones_in_force(files, zones)
    if zl.get("missing") or zones_key(zf) == zones_key(zl) or not same_zone_measure(zl, zf):
        return None
    return zl


def zones_key(zl: dict) -> str:
    """The zone list's key: sha256 (16 hex digits) of its zone types and whether it is missing (not its source path)."""
    return hashlib.sha256(_canon_bytes({"types": zl.get("types") or [], "missing": bool(zl.get("missing"))})).hexdigest()[:16]


def store_zones_key(files: dict | None, zones: dict | None = None) -> str:
    """The key of the zone list whose stored facts serve `files` (IN110, H343): the twin list (`tools.zone_twin`, the
    zones.md list when the brief's table differs from it only in what a zone must meet), else the list in force. The
    judge (`Judge`) judges such facts' zones again under the list in force."""
    twin = zone_twin(files, zones)
    return zones_key(twin) if twin is not None else zones_key(zones_in_force(files, zones))


def facts_key(interior: str, shape: str, stamp: str, fset: str, zkey: str) -> str:
    return f"{interior}|{shape}|{stamp}|{fset}|{zkey}"


def facts_of(brief: dict, plan: dict, files: dict | None = None, zones: dict | None = None, *, furniture_set: str | None = None,
             run: dict | None = None, furnish: bool = True) -> dict:
    """The facts of one placed plan (module docstring, part 2): measured once by `tools.run_measure` (or taken from `run`,
    a `run_measure` result of the same brief, plan and zone list) and kept as JSON. `files` decide only the zone list
    (`zones_in_force`); the verdict under any files is `judge(facts, files)`.

    `furnish=False`, or a `run` that says `furnished: False` (H230): measured without the furniture program
    (`tools.run_measure(furnish=False)`). Such facts say `furnished: False` (a key full facts never have) and carry the
    stamp `<stamp>` + `UNFURNISHED_STAMP`, never the full stamp; `FactsStore.put` refuses them, `judge` never gives them a
    verdict (`not_checked`); only `Judge.plan_rules` reads them."""
    from . import tools as T
    files = _files(files)
    fset = T.furniture_set_in_use(furniture_set)
    zl = zones_in_force(files, zones)
    r = run if run is not None else T.run_measure(brief, plan, zl, files=files, furniture_set=fset, furnish=furnish)   # IN110: the list in force
    meas = r.get("meas")
    slim = None
    if meas is not None:
        p2a = ((meas.get("p2") or {}).get("apartment") or {})
        slim = {"m": meas.get("m"), "panel_m": meas.get("panel_m"), "parse_errors": meas.get("parse_errors"),
                "p2": {"apartment": {"kitchens": p2a.get("kitchens")}}}
    zi = r.get("zones")
    zslim = None if zi is None else {k: zi.get(k) for k in ("zones", "unknown", "judged", "source", "notes", "list_notes", "list")}
    rs = r.get("ruleset") or {}
    f = {"format": FACTS_FORMAT, "stamp": T.tools_stamp(fset)["id"], "furniture_set": fset, "zones_key": zones_key(zl),
         "shape_id": (r.get("shape") or {}).get("shape_id"), "brief": brief, "plan": plan, "model": bool(r.get("model")),
         "fit": list(r.get("fit") or []), "notes": list(r.get("notes") or []), "plan_problems": list(r.get("plan_problems") or []),
         "ruleset_root": rs.get("root") or (rs.get("ruleset") if isinstance(rs.get("ruleset"), str) else None),
         "door_wall_mode": ((((r.get("shape") or {}).get("door_wall") or {}).get("method") or {}).get("mode")),
         "zones": zslim, "meas": slim, "letters": T.run_letters(r) if meas is not None else {}}
    if not furnish or r.get("furnished") is False:
        f["furnished"] = False
        f["stamp"] += UNFURNISHED_STAMP
    # JSON as stored: the judge reads exactly what a cached copy holds
    return json.loads(json.dumps(f, ensure_ascii=False, default=_json_default))


# H230: the split of the plan rules from the furniture, as a list. What the Furnisher's answer decides in a verdict:
# the rules that read furn2 (D1a: the gate, valid and every furnished room complete and the score at the threshold of
# `furniture-quality-threshold`; F60: `furniture-min-score`), the criteria lines judged by them, and the verdict's
# fields read from the answer (the furniture block, the gate failing for the furniture itself, the fallback notes, the
# dining table). `Judge.plan_rules` leaves exactly these out, and checks the list against the rule set in force: a
# rule that reads furn2 but is not listed, or a listed one in the rule set's `valid` list, sends the plan to the full
# check. A furniture set whose answer carries its own verdict (`"answer": "apartment"`) is never split.
FURNITURE_RULES = ("D1a", "F60")
FURNITURE_LINES = ("furniture-quality-threshold", "furniture-min-score")
FURNITURE_FIELDS = ("furniture", "furniture_fails", "fallbacks", "dining_table_missing")
UNFURNISHED_STAMP = "-unfurnished"


def is_unfurnished(facts: dict | None) -> bool:
    """Facts measured without the furniture program (`facts_of(furnish=False)`)."""
    return isinstance(facts, dict) and facts.get("furnished") is False


def _reads_furn(node) -> bool:
    if isinstance(node, dict):
        if isinstance(node.get("measure"), str) and "furn" in node["measure"]:
            return True
        return any(_reads_furn(v) for v in node.values())
    if isinstance(node, list):
        return any(_reads_furn(v) for v in node)
    return False


def answer_is_verdict(fset: str | None) -> bool:
    """Whether the furniture set's answer carries its own verdict (`"answer": "apartment"` in its set file)."""
    from ..evals.measures import furnsets as FS
    if not fset or fset == FS.PINNED:
        return False
    try:
        return FS.load(fset).get("answer") == "apartment"
    except Exception:   # noqa: BLE001  (a set that cannot be read is not split)
        return True


def _json_default(o):
    if isinstance(o, (set, frozenset)):
        return sorted(o)
    if isinstance(o, tuple):
        return list(o)
    raise TypeError(f"not JSON: {type(o).__name__}")


def run_of(facts: dict) -> dict:
    """The `run_measure` result the check's functions read, rebuilt from facts (the measure dict is shared, not copied)."""
    meas = facts.get("meas")
    r = {"model": facts.get("model"), "fit": facts.get("fit") or [], "notes": facts.get("notes") or [],
         "plan_problems": facts.get("plan_problems") or [], "zones": facts.get("zones"), "brief_used": facts.get("brief"),
         "plan_used": facts.get("plan"), "meas": None if meas is None else dict(meas), "result": None,
         "ruleset": {"root": facts.get("ruleset_root"), "ruleset": None} if facts.get("ruleset_root") else None,
         "shape": {"shape_id": facts.get("shape_id"), "door_wall": {"method": {"mode": facts.get("door_wall_mode")}}},
         "letters": facts.get("letters") or {}, "furniture_set": facts.get("furniture_set")}
    return r


def judge(facts: dict | None, files: dict | None = None) -> dict:
    """The check's verdict of stored facts under the project's `files` (default the master's), without measuring:
    {outcome (`complies`: valid, at the target and no ticked criteria line the tools cover not met; `fails`; `unreadable`:
    no verdict, `reason`; `not_checked`: no facts or facts of another zone list, `reason`), verdict (`valid`, `not valid`,
    `not checked`), valid, target, complies, failed [{id, why}] (the covered criteria lines not met, the check's words),
    rules_failed, failures (the FAIL lines), furniture (the check's block: score, every_room_complete, rooms by the
    checker's letters with missing steps and fallback), furniture_fails (the gate D1a fails for the furniture itself, not
    only because the plan is not valid), fallbacks [{room, label, penalty, words}; `optional` true for a room the
    Furnisher lets do without a piece, H212] and dining_table_missing [rooms] (a living room whose dining table the
    furniture program placed nowhere, or that does without it by the Furnisher's rule) by the plan's
    letters, ruleset}. Equal to `refill.judge` (a fresh `run_measure` and `check_plan`) on the same plan: H209. For many
    facts under one set of files, `Judge(files)` reads the files once."""
    return Judge(files).judge(facts)


class Judge:
    """The judge of stored facts under one project's files: the files' rule set (compiled once per rule set root and
    furniture set), the zone list's key, the grid line and every ticked criteria line read once (`designfiles.read_line`);
    then per facts what `tools.rejudge` and `tools.check_plan` do for the criteria lines, by the same functions."""

    def __init__(self, files: dict | None = None, zones: dict | None = None):
        from . import designfiles as DF
        from . import linestate as LS
        from . import projectchecks as PC
        from . import tools as T
        from . import zones as Z
        self.files = _files(files)
        self.zl = zones_in_force(self.files, zones)
        self.zkey = zones_key(self.zl)
        # IN110 (H343): the zone rows of the brief's table are the zone list; where they differ from zones.md only in what
        # a zone must meet, the facts stored under zones.md's key serve, and the zones are judged again (`_rezone`)
        twin = zone_twin(self.files, zones)
        self.store_zkey = zones_key(twin) if twin is not None else self.zkey
        self.on_grid = T.grid_in_force(self.files)
        # IN108, IN110 (H343): a line whose standard check no longer holds (reworded, or a changed number the checks cannot
        # read) adds no rule and is never judged on the old reading (`linestate.lost`); it is "not checked yet"
        self.rs_files = LS.enforced(self.files)
        self.lost = LS.lost_ids(self.files)
        self.lines = [(x, DF.read_line(x)) for x in DF.ticked(self.files, "criteria")]
        # IN108 (H343): the approved project checks of the ticked lines, each with its kept values
        self.pchecks = []
        for x, _rd in self.lines:
            c = LS.project_check_of(x)
            if c is not None:
                self.pchecks.append((x, c, PC.Values(c, PC.line_arg(x, c.get("params") or []))))
        self._rs = {}

    def _rezone(self, facts: dict) -> dict:
        """Facts stored under the twin zone list (`store_zkey`) with their zones judged under the list in force."""
        from . import zones as Z
        zi = facts.get("zones")
        if not zi or (not zi.get("zones") and not zi.get("unknown")):
            return dict(facts, zones_key=self.zkey)
        z = Z.prepare(facts["brief"], facts["plan"], self.zl)
        zslim = {k: z.get(k) for k in ("zones", "unknown", "judged", "source", "notes", "list_notes", "list")}
        return dict(facts, zones=json.loads(json.dumps(zslim, ensure_ascii=False, default=_json_default)), zones_key=self.zkey)

    def prefetch(self, facts_list) -> int:
        """Compute in one guarded batch per project check the values the judge will ask for and are not kept yet."""
        from . import projectchecks as PC
        if not self.pchecks:
            return 0
        items = []
        for f in facts_list:
            if f and f.get("meas"):
                b, pl = PC.check_input(f)
                items.append({"key": PC.input_key(b, pl), "brief": b, "plan": pl})
        return sum(v.compute(items) for _x, _c, v in self.pchecks)

    def ruleset(self, root: str, fset: str):
        from ..evals import rules as R
        from . import tools as T
        k = (root, fset)
        if k not in self._rs:
            rs = T.effective_ruleset(self.rs_files, root, fset)
            self._rs[k] = (rs, R.compile_ruleset(rs))
        return self._rs[k]

    def judge(self, facts: dict | None) -> dict:
        from ..designer import check as CK
        from . import designfiles as DF_
        from . import extra_checks as EX
        from . import linestate as LS
        from . import tools as T
        from . import zones as Z
        if not facts:
            return _not_checked("no facts are stored for this interior under the tools, the furniture set and the zone list in force (stc archive facts build)")
        if is_unfurnished(facts):
            return _not_checked("the facts were measured without the furniture program; only the plan rules read them (Judge.plan_rules)")
        if facts.get("zones_key") != self.zkey:
            if facts.get("zones_key") != self.store_zkey:
                return _not_checked("the facts were measured under another zone list than the project's files give; measure the plan again")
            facts = self._rezone(facts)
        if not facts.get("model"):
            return _not_checked("the facts were measured under a rule set that does not read the plan's model")
        r = run_of(facts)
        brief, plan = facts["brief"], facts["plan"]
        meas = r["meas"]
        # tools.rejudge: the rule set of the files judges the measure dict (designer.check.judge, compiled once here).
        # check.evaluate hands the rules a deep copy; the rules never write into the dict (H209: checked on all 2416
        # interiors of the archive and the stage, and the equality with a fresh check covers it), so the facts' own dict
        # is read, which halves the judge's time
        if meas is not None and meas.get("m") is not None:
            rs, comp = self.ruleset(facts.get("ruleset_root") or T.RULESET, facts.get("furniture_set") or "pinned")
            r["ruleset"] = rs
            r["result"] = CK.entrance_required(rs, comp.evaluate(meas["m"]), meas["m"])
        on_grid = self.on_grid
        res = r["result"] if on_grid else None
        out = {"valid": None, "target": None, "rules_failed": [], "failures": [], "furniture": None, "furniture_fails": None, "fallbacks": [],
               "dining_table_missing": [], "ruleset": ((r.get("ruleset") or {}).get("ruleset")), "furniture_set": facts.get("furniture_set")}
        letters = r["letters"]
        if res is not None:
            m = meas["m"]
            rules = {k: v.get("status") for k, v in res["rules"].items()}
            out["rules_failed"] = sorted(k for k, v in rules.items() if v == "fail")
            out["failures"] = list(T.plan_failures(r["ruleset"], res, m, letters))
            out["valid"] = res["valid"] == "pass"
            out["target"] = out["valid"] and res["gate"] == "pass"
            d1a = res["rules"].get("D1a") or {}
            # the gate D1a fails for the furniture itself (a leaf other than "the plan is valid"): it fails too whenever
            # the plan is not valid, and then its line is not met only through the other lines
            out["furniture_fails"] = d1a.get("status") == "fail" and any(
                lf != "ruleset:valid" for it in d1a.get("items") or [] for lf in (it.get("failed") or []))
            fa, fr = T.furniture_of(m)
            if fa:
                out["furniture"] = T.furniture_facts(fa, fr)
                types = {x["char"]: x.get("type") for x in m.get("rooms") or []}
                for c, f in sorted(fr.items()):
                    if not f:
                        continue
                    nm = letters.get(c, c)
                    if f.get("fallback"):
                        fb = f["fallback"]
                        out["fallbacks"].append({"room": nm, "label": fb.get("label"), "penalty": fb.get("penalty"), "words": T.fallback_words(f)})
                    mo = f.get("missing_optional")
                    if mo:                  # H212: a room the Furnisher lets do without a piece (IN49), as a fallback row
                        out["fallbacks"].append({"room": nm, "label": mo.get("label"), "penalty": mo.get("penalty"), "words": T.optional_words(f),
                                                 "optional": True})
                    if (types.get(c) == "Living room" and "Dining" in (f.get("missing_steps") or [])) or \
                            "Dining" in [p[0] for p in (mo or {}).get("pieces") or []]:
                        out["dining_table_missing"].append(nm)
        elif on_grid and meas is not None and meas.get("parse_errors"):
            out["failures"] = [f"FAIL parse: {e}" for e in meas["parse_errors"]]
            out["rules_failed"] = ["parse"]
            out["valid"] = out["target"] = False
        zb = Z.check_block(r.get("zones"))
        failed = []
        for x, rd in self.lines:
            if x.get("id") in self.lost and LS.project_check_of(x) is None:
                continue                    # not checked yet (IN108, IN110)
            if LS.project_check_of(x) is not None:
                continue                    # judged by its approved project check below
            if EX.known(x.get("id")):       # a check beside the tools' own, on the same facts; no verdict is never met
                xv = EX.judge(x, facts)
                if xv.get("met") is not True:
                    failed.append({"id": DF_.label(x), "why": f"{str(x.get('title') or x.get('id')).rstrip('.')}: " + ("not met" if xv.get("met") is False else "no verdict")
                                   + f" ({xv.get('why')})"})
                continue
            ln = T._criterion_line(x, brief, r, res, on_grid, zb, plan, rd)
            if ln["covered"] and ln["verdict"] == "not met":
                failed.append({"id": ln["id"], "why": ln["why"]})
        # IN110 (H343): a zone (a loggia) that does not meet its row of the brief's table (its size, facade and entry as the
        # zone list in force asks) fails the plan, under its row's id; the zone check judged it (`zones.judge`)
        for z in (zb or {}).get("zones") or []:
            if z.get("verdict") == "not met":
                failed.append({"id": str(z.get("line") or z.get("type")), "why": f"{z.get('type')} '{z.get('char')}': not met ({z.get('why')})"})
        if self.pchecks and meas is not None and meas.get("m") is not None:
            from . import designfiles as DF
            from . import projectchecks as PC
            b_, p_ = PC.check_input(facts)
            k_ = PC.input_key(b_, p_)
            for x, c, vals in self.pchecks:    # IN108: an approved project check; no verdict never counts as met
                if vals.get(k_) is None:
                    vals.compute([{"key": k_, "brief": b_, "plan": p_}])
                met, words = PC.verdict(vals.get(k_), c.get("output"))
                if met is not True:
                    failed.append({"id": DF.label(x), "check": c.get("tag"),
                                   "why": f"{x.get('title')}: {'not met' if met is False else 'no verdict'}"
                                          + (f" ({words})" if words else "") + f", by the project check {c.get('tag')}"})
        out["failed"] = failed
        if out["valid"] is None or r["fit"] or r["plan_problems"] or (meas or {}).get("parse_errors"):
            why = r["fit"] or r["plan_problems"] or (meas or {}).get("parse_errors") or ["the checker gave no verdict"]
            out.update(outcome="unreadable", verdict="not checked", complies=False, reason="; ".join(map(str, why))[:400])
        elif out["valid"] and out["target"] and not failed:
            out.update(outcome="complies", verdict="valid", complies=True, reason=None)
        else:
            out.update(outcome="fails", verdict="valid" if out["valid"] else "not valid", complies=False, reason=None)
        return out


    def split(self, root: str, fset: str) -> tuple[set, set] | None:
        """(the rules, the criteria line ids) that read the Furnisher's answer under the rule set of `root` and `fset`
        (`FURNITURE_RULES`, `FURNITURE_LINES`), or None when the plan rules cannot be told apart from the furniture: a
        rule reads furn2 that is not listed, a listed one is in the rule set's `valid` list, or the set's answer is its
        verdict."""
        from . import tools as T
        k = ("split", root, fset)
        if k not in self._rs:
            rs, _comp = self.ruleset(root, fset)
            reads = {r.get("rule") for r in rs.get("rules") or [] if _reads_furn(r)}
            ok = (not answer_is_verdict(fset) and reads <= set(FURNITURE_RULES)
                  and not (set(FURNITURE_RULES) & set(rs.get("valid") or [])))
            lines = set(FURNITURE_LINES) | {lid for lid, v in T.CRITERIA_RULES.items() if set(v[0]) & set(FURNITURE_RULES)}
            self._rs[k] = (set(FURNITURE_RULES), lines) if ok else None
        return self._rs[k]

    def plan_rules(self, facts: dict | None) -> dict | None:
        """The verdict of the plan rules alone (H230), for facts with or without the furniture: {valid (the rule set's
        `valid`, which reads no furniture), rules_failed and failed [{id, why}] without the rules and lines that read the
        Furnisher's answer (`split`), outcome: `rejected` (valid False), `accepted` (valid True: only the full check
        decides compliance), `unreadable` (no verdict), reason}. None when it cannot be told: no facts, facts of another
        zone list or not of the model, or no split; then only the full measure and `judge` decide. Never a compliance
        verdict."""
        if not facts or facts.get("zones_key") not in (self.zkey, self.store_zkey) or not facts.get("model"):
            return None
        from . import tools as T
        sp = self.split(facts.get("ruleset_root") or T.RULESET, facts.get("furniture_set") or "pinned")
        if sp is None:
            return None
        rules, lines = sp
        v = self.judge(dict(facts, furnished=True) if is_unfurnished(facts) else facts)
        if v.get("outcome") == "not_checked":
            return None
        out = {"valid": v.get("valid"), "rules_failed": [r for r in v.get("rules_failed") or [] if r not in rules],
               "failed": [x for x in v.get("failed") or [] if x.get("id") not in lines], "reason": v.get("reason")}
        out["outcome"] = "unreadable" if v.get("outcome") == "unreadable" else "rejected" if out["valid"] is False else "accepted"
        return out


def _not_checked(reason: str) -> dict:
    return {"outcome": "not_checked", "verdict": "not checked", "reason": reason, "valid": None, "target": None, "complies": False,
            "failed": [], "rules_failed": [], "failures": [], "furniture": None, "furniture_fails": None, "fallbacks": [], "dining_table_missing": [],
            "ruleset": None}


# ------------------------------------------------------------------------------------------------- the store ---

class FactsStore:
    """The rebuildable cache of facts (SQLite, one file, not in git). Deleting the file loses nothing but time.

    - table `content` (H235): the facts of one placed plan as measured, keyed by its content (`content_key`: the plan and
      the brief as far as the measurement reads them, the tools' stamp, the furniture set, the zone list's key); each
      fact is stored here once, whoever placed the plan;
    - table `facts`: the index by (interior, shape) (`facts_key`; interior, shape, stamp, furniture set, zones key) onto
      `content` (`ckey`), with the interior's own brief and plan (`over`, zlib JSON) where they differ from the content
      row's in fields the measurement does not read (its id, its source); rows written before H235 hold the facts in `data`
      and no `ckey` (`migrate` turns them into index rows); both kinds are read by `get_many`;
    - table `lists`: the archive's interior list per state of its tables.

    Several processes read and write the file at once (H22: the studio, the archive app, the layout and mix workers).
    That is safe: SQLite's rollback journal (the file's mode, `delete`) locks the file for each write, every connection
    waits up to 60 s for a lock (`timeout`), writes are `INSERT OR IGNORE` or `OR REPLACE` of rows that are byte-equal
    for one key (H238), and every writer commits right after its row, so no lock is held across a measurement."""

    def __init__(self, path, *, shared: bool = False):
        """`shared`: the connection may be used from several threads (`check_same_thread=False`); the caller serialises
        every use (the kept reader of `lookup_facts` and `store_facts` does it under its lock, H238)."""
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(str(self.path), timeout=60, check_same_thread=not shared)
        self.db.execute("CREATE TABLE IF NOT EXISTS facts (key TEXT PRIMARY KEY, interior TEXT, shape TEXT, stamp TEXT, fset TEXT, "
                        "zones TEXT, made TEXT, data BLOB)")
        self.db.execute("CREATE TABLE IF NOT EXISTS lists (key TEXT PRIMARY KEY, made TEXT, data BLOB)")
        self.db.execute("CREATE TABLE IF NOT EXISTS content (ckey TEXT PRIMARY KEY, stamp TEXT, fset TEXT, zones TEXT, made TEXT, data BLOB)")
        cols = {r[1] for r in self.db.execute("PRAGMA table_info(facts)")}
        for c, typ in (("ckey", "TEXT"), ("over", "BLOB")):
            if c not in cols:
                self.db.execute(f"ALTER TABLE facts ADD COLUMN {c} {typ}")
        self.db.commit()

    @staticmethod
    def _pack(obj) -> bytes:
        return zlib.compress(json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), 6)

    @staticmethod
    def _unpack(b: bytes):
        return json.loads(zlib.decompress(b).decode("utf-8"))

    def keys(self, stamp: str, fset: str, zkey: str) -> set:
        return {k for (k,) in self.db.execute("SELECT key FROM facts WHERE stamp=? AND fset=? AND zones=?", (stamp, fset, zkey))}

    def get_many(self, keys) -> dict:
        """{index key: facts} of the index keys stored (`facts_key`): an index row's content facts with its own brief and
        plan (`over`) where it has them, or the facts an older row holds itself."""
        out = {}
        keys = list(keys)
        content = {}
        for i in range(0, len(keys), 500):
            part = keys[i:i + 500]
            q = "SELECT key, data, ckey, over FROM facts WHERE key IN (%s)" % ",".join("?" * len(part))
            for k, d, ck, ov in self.db.execute(q, part):
                if ck is None:
                    out[k] = self._unpack(d)
                else:
                    content[k] = (ck, ov)
        cks = sorted({ck for ck, _ov in content.values()})
        got = {}
        for i in range(0, len(cks), 500):
            part = cks[i:i + 500]
            for ck, d in self.db.execute("SELECT ckey, data FROM content WHERE ckey IN (%s)" % ",".join("?" * len(part)), part):
                got[ck] = d
        for k, (ck, ov) in content.items():
            if ck in got:
                f = self._unpack(got[ck])
                if ov is not None:
                    f.update(self._unpack(ov))
                out[k] = f
        return out

    def put(self, interior: str, shape: str, facts: dict) -> str:
        if is_unfurnished(facts):
            raise ValueError("facts measured without the furniture program are never stored (compliance.facts_of furnish=False, H230)")
        k = facts_key(interior, shape, facts["stamp"], facts["furniture_set"], facts["zones_key"])
        ck, _new = self.put_content(facts)
        self._index(k, interior, shape, facts, ck)
        return k

    # -- the content rows (H235) --

    def _index(self, k: str, interior: str, shape: str, facts: dict, ck: str) -> None:
        """The index row `k` onto content row `ck`, with the interior's own brief and plan where they differ from the
        content row's."""
        row = self.db.execute("SELECT data FROM content WHERE ckey=?", (ck,)).fetchone()
        base = self._unpack(row[0])
        own = {x: facts[x] for x in ("brief", "plan") if _canon_bytes(facts.get(x)) != _canon_bytes(base.get(x))}
        self.db.execute("INSERT OR REPLACE INTO facts (key, interior, shape, stamp, fset, zones, made, data, ckey, over) VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (k, interior, shape, facts["stamp"], facts["furniture_set"], facts["zones_key"], _now(), None, ck,
                         self._pack(own) if own else None))

    def put_content(self, facts: dict) -> tuple[str, bool]:
        """Store `facts` under their content key (`content_key_of`) unless a row is there already; (content key, whether
        it was new). Refuses facts measured without the furniture program (`facts.furnished` False, H230)."""
        _refuse_unfurnished(facts)
        ck = content_key_of(facts)
        if self.db.execute("SELECT 1 FROM content WHERE ckey=?", (ck,)).fetchone() is not None:
            return ck, False
        # OR IGNORE (H238): another process may have stored the same key between the look and the write; its row is
        # byte-equal facts (one key, one content), so the first one stays
        cur = self.db.execute("INSERT OR IGNORE INTO content VALUES (?,?,?,?,?,?)", (ck, facts["stamp"], facts["furniture_set"],
                                                                                   facts["zones_key"], _now(), self._pack(facts)))
        return ck, cur.rowcount == 1

    def get_content(self, ck: str):
        """The facts stored under content key `ck` as measured (their own brief and plan), or None."""
        row = self.db.execute("SELECT data FROM content WHERE ckey=?", (ck,)).fetchone()
        return None if row is None else self._unpack(row[0])

    def has_content(self, ck: str) -> bool:
        return self.db.execute("SELECT 1 FROM content WHERE ckey=?", (ck,)).fetchone() is not None

    def content_keys(self, stamp: str | None = None, fset: str | None = None, zkey: str | None = None) -> set:
        q, args = "SELECT ckey FROM content", []
        conds = [(c, v) for c, v in (("stamp", stamp), ("fset", fset), ("zones", zkey)) if v is not None]
        if conds:
            q += " WHERE " + " AND ".join(f"{c}=?" for c, _v in conds)
            args = [v for _c, v in conds]
        return {k for (k,) in self.db.execute(q, args)}

    def migrate(self, progress=None) -> dict:
        """Turn every older row of `facts` (the facts in `data`, no `ckey`) into an index row onto a content row (the
        facts stored once under their content key). Facts that cannot be keyed (no brief or plan) stay as they are.
        Returns {rows, moved, content_new, kept}."""
        say = progress or (lambda s: None)
        old = [k for (k,) in self.db.execute("SELECT key FROM facts WHERE ckey IS NULL AND data IS NOT NULL")]
        moved = new = kept = 0
        for i, k in enumerate(old):
            row = self.db.execute("SELECT interior, shape, data FROM facts WHERE key=?", (k,)).fetchone()
            f = self._unpack(row[2])
            if not isinstance(f.get("brief"), dict) or not isinstance(f.get("plan"), dict) or f.get("furnished") is False:
                kept += 1
                continue
            ck, is_new = self.put_content(f)
            new += is_new
            self._index(k, row[0], row[1], f, ck)
            moved += 1
            if (i + 1) % 500 == 0:
                self.db.commit()
                say(f"migrate: {i + 1} of {len(old)}")
        self.db.commit()
        return {"rows": len(old), "moved": moved, "content_new": new, "kept": kept}

    def commit(self):
        self.db.commit()

    def get_list(self, key: str):
        row = self.db.execute("SELECT data FROM lists WHERE key=?", (key,)).fetchone()
        return None if row is None else self._unpack(row[0])

    def put_list(self, key: str, obj) -> None:
        self.db.execute("INSERT OR REPLACE INTO lists VALUES (?,?,?)", (key, _now(), self._pack(obj)))
        self.db.commit()

    def close(self):
        self.db.close()


# ------------------------------------------------------------------------------ the content key and the fill (H235) ---

CONTENT_VERSION = "fc1"
# What `tools.run_measure` reads of a brief (H235, read from the code): `zones.prepare` (outline rows, edges, grid_m,
# orientation through the zone judgement), `brief.shape_of` (grid_m, outline rows, apartment_type, entrance,
# default_entrance, entrance_wall, edges, and extra.source.value.outline_key when it is a string: the outline key it
# tries first), `tools.list_problems` (outline rows). `shape_of` also copies `id` into the shape record's `origins`, which
# no measure reads (the 50-placement proof of H235). Everything else (id, project, message, occurrences,
# position_in_building, the rest of extra, programme and the other parts the agent reads) never reaches the measurement;
# the judge reads the brief from the facts, and `lookup_facts` hands it the caller's.
BRIEF_MEASURED = ("grid_m", "apartment_type", "entrance", "default_entrance", "entrance_wall", "edges", "orientation")
# What `run_measure` reads of a plan: `plan_problems` (grid, legend, doors, open, walls; `form` and `rooms` for the
# polygon form), `zones.prepare` and the layout it measures (grid, legend, doors, open, walls). An empty `open` or
# `walls` reads as a missing one everywhere (`plan2.is_format2`, the layout, `zones.prepare`, `form_problems`).
PLAN_MEASURED = ("grid", "legend", "doors", "open", "walls", "form", "rooms")


def measured_brief(brief: dict) -> dict:
    """The part of a brief the measurement reads (`BRIEF_MEASURED`, the outline's rows, the outline key of
    extra.source.value as `shape_of` takes it)."""
    out = {k: brief[k] for k in BRIEF_MEASURED if k in brief}
    ol = brief.get("outline")
    out["outline_rows"] = ol.get("rows") if isinstance(ol, dict) else ol
    ex = brief.get("extra")
    src = ((ex or {}).get("source") or {}).get("value") if isinstance(ex, dict) and isinstance(ex.get("source"), dict) else None
    if isinstance(src, dict) and isinstance(src.get("outline_key"), str):
        out["source_outline_key"] = src["outline_key"]
    return out


def measured_plan(plan: dict) -> dict:
    """The part of a placed plan the measurement reads (`PLAN_MEASURED`; an empty `open` or `walls` left out)."""
    return {k: plan[k] for k in PLAN_MEASURED if k in plan and not (k in ("open", "walls") and plan[k] == [])}


def content_key(brief: dict, plan: dict, stamp: str, fset: str, zkey: str) -> str:
    """The content key of a placed plan's facts (H235): sha256 over the plan and the brief as far as the measurement
    reads them (`measured_plan`, `measured_brief`), the tools' stamp, the furniture set and the zone list's key. Two
    placements with one key have byte-equal facts but for the brief and the plan they carry; facts measured under a
    mirror or with another entrance are other plans, so other keys."""
    obj = [CONTENT_VERSION, measured_plan(plan), measured_brief(brief), stamp, fset, zkey]
    return hashlib.sha256(_canon_bytes(obj)).hexdigest()


def content_key_of(facts: dict) -> str:
    return content_key(facts["brief"], facts["plan"], facts["stamp"], facts["furniture_set"], facts["zones_key"])


def _refuse_unfurnished(facts: dict) -> None:
    if isinstance(facts, dict) and facts.get("furnished") is False:
        raise ValueError("facts measured without the furniture program are never stored (compliance.facts_of furnish=False, H230)")


_READ = {}
_READ_LOCK = threading.RLock()


def _file_id(p: Path):
    try:
        st = p.stat()
    except OSError:
        return None
    return (st.st_dev, st.st_ino)


@contextlib.contextmanager
def _reader(cache=None):
    """The kept store of a file in this process, used under the process's lock (H238): one connection per file, opened
    `shared` (any thread of the process may use it: the studio's server runs every fill in a thread of its own), every
    use serialised by `_READ_LOCK`, so `lookup_facts` and `store_facts` are safe from several threads without the caller
    doing anything. The connection is opened again when the file is no longer the one it opened (deleted, or replaced by
    another file at the path). A store changed in place by another connection (`FactsStore.migrate`, a build, another
    process) needs nothing: the kept connection holds no transaction between calls, so each read sees the file's
    committed state; content rows are only ever added, one key one content."""
    p = Path(cache) if cache is not None else default_cache()
    k = str(p.resolve())
    with _READ_LOCK:
        fid = _file_id(p)
        got = _READ.get(k)
        if got is not None and (fid is None or got[1] != fid):
            try:
                got[0].close()
            except Exception:   # noqa: BLE001
                pass
            got = None
        if got is None:
            st = FactsStore(p, shared=True)
            got = _READ[k] = (st, _file_id(p))
        yield got[0]


def close_readers() -> None:
    """Close every kept store of this process (`lookup_facts`, `store_facts`); the next call opens it again."""
    with _READ_LOCK:
        for k in [k for k in _READ if k != "_inputs"]:
            try:
                _READ.pop(k)[0].close()
            except Exception:   # noqa: BLE001
                pass


def _inputs(files, zones, furniture_set) -> tuple[str, str, str]:
    """(stamp, furniture set, zone list key) in force, the zone key kept while `files` and `zones` are the same objects and
    the master zone file is unchanged (one fill: one set of files)."""
    from . import tools as T
    from . import zones as Z
    fset = T.furniture_set_in_use(furniture_set)
    try:
        st = Z.master_path().stat()
        zs = (st.st_size, st.st_mtime_ns)
    except OSError:
        zs = None
    m = _READ.get("_inputs")
    if m is None or m[0] is not files or m[1] is not zones or m[2] != zs or m[3] != fset:
        zk = store_zones_key(files, zones)      # IN110: the facts of the twin zone list serve (`Judge._rezone`)
        m = _READ["_inputs"] = (files, zones, zs, fset, T.tools_stamp(fset)["id"], zk)
    return m[4], fset, m[5]


def lookup_facts(brief: dict, plan: dict, files: dict | None = None, zones: dict | None = None, *, furniture_set: str | None = None,
                 cache=None) -> dict | None:
    """The stored facts of this placed plan under this brief (H235; the fill's one reading function), or None: looked up
    by `content_key` under the tools' stamp, the furniture set (default the set in use) and the zone list of `files` and
    `zones` (as `facts_of` measures it) in the store `cache` (default `<home>/archive/facts.sqlite`). The facts returned
    carry the caller's `brief` and `plan` (equal to the measured ones in every field the measurement reads), so `judge`
    reads them as if measured now. Never facts measured without the furniture program."""
    stamp, fset, zk = _inputs(files, zones, furniture_set)
    with _reader(cache) as st:
        f = st.get_content(content_key(brief, plan, stamp, fset, zk))
    if f is None or f.get("furnished") is False:
        return None
    f["brief"], f["plan"] = json.loads(json.dumps(brief, ensure_ascii=False, default=_json_default)), \
        json.loads(json.dumps(plan, ensure_ascii=False, default=_json_default))
    return f


def store_facts(brief: dict, plan: dict, facts: dict, *, cache=None) -> str:
    """Store the facts of a plan measured on a miss (`facts_of(brief, plan, files, zones)`), so the store fills itself;
    returns the content key. Raises ValueError for facts measured without the furniture program or of another brief or
    plan than given (in a field the measurement reads)."""
    _refuse_unfurnished(facts)
    ck = content_key(brief, plan, facts["stamp"], facts["furniture_set"], facts["zones_key"])
    if ck != content_key_of(facts):
        raise ValueError("the facts were measured on another plan or brief than given")
    with _reader(cache) as st:
        try:
            st.put_content(facts)
            st.commit()
        except BaseException:
            st.db.rollback()
            raise
    return ck


def _now() -> str:
    import datetime
    return datetime.datetime.now().isoformat(timespec="seconds")


def _home(home) -> Path:
    from .. import config
    return Path(home if home is not None else config.resolve_home(None).path)


def default_cache(home=None) -> Path:
    """Beside the archive's `index.sqlite`: `<home>/archive/facts.sqlite`."""
    return _home(home) / "archive" / FACTS_FILE


# ------------------------------------------------------------------------------------------- the interiors ---

def archive_state(home) -> str:
    """sha256 (16 hex digits) of the archive's tables (`archive/tables/**`): the interior list is kept per state. It does
    not cover `<home>/cache/` and need not (H246): the interior list and `reuse`'s designs take the drawings, moved
    versions, placements and occurrences of the committed archive alone, so a library query that measures into the cache
    changes neither. Every other file of the archive (drawings, shapes, measures) is written only with a table line."""
    h = hashlib.sha256()
    root = _home(home) / "archive" / "tables"
    for p in sorted(root.rglob("*")) if root.is_dir() else []:
        if p.is_file():
            h.update(p.relative_to(root).as_posix().encode() + b"\0")
            h.update(hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()[:16]


def archive_interiors(home=None, hashes=None) -> list[dict]:
    """The archive's interiors as `reuse._archive_designs` takes them for every outline key at once (module docstring,
    part 2): per drawn drawing that is not a derived version, not malformed and has no effective false-positive verdict,
    the moved version where there is one, its source layout as placed on its own shape (`own_shape`), the room its
    entrance opened into; with the variant and outline ids of that shape. Drawings `reuse` leaves out are listed with
    `left_out` (why), so every drawing is accounted for. Slow (reads the archive); `archive_compliance` keeps the list per
    state of the tables. `hashes`: only these drawings (a drawing's own hash or its moved version's). The drawings, moved
    versions and placements are those of the committed archive alone (`reuse.committed`, H246), never the cache's."""
    from ..archive import doors as D
    from ..archive import doors_designed as DD
    from ..archive import placed as PL
    from ..archive import snap as SN
    from ..evals.library import LazyArchive
    from ..evals.status import Status
    from . import reuse as RU
    home = _home(home)
    a = LazyArchive(home)
    ca = RU.committed(a)        # H246: the drawings, moved versions and placements of the committed archive alone, never the cache
    pairs = set()
    td = a.root / "tables" / "occurrences"
    for f in sorted(td.glob("*.jsonl")) if td.is_dir() else []:
        for ln in f.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                o = json.loads(ln)
                if o.get("shape_id"):
                    pairs.add(o["hash"])
    pairs |= {p["drawn_hash"] for p in ca.placements.values()}
    moved = {}
    for l in ca.lineage:
        if l.get("relation") == "doors_snapped":
            moved[(l.get("parent") or {}).get("hash")] = (l.get("child") or {}).get("hash")
    st = Status(a)
    fps = {k for k, vs in st._verdicts_by_pl.items() if any(v["kind"] == "false_positive" and v["verdict_id"] not in st._withdrawn for v in vs)}
    by_drawn = defaultdict(list)
    for k, p in ca.placements.items():
        by_drawn[p["drawn_hash"]].append(p)
    occ_by = defaultdict(list)
    for o in a.occurrences.values():
        occ_by[o["hash"]].append(o)
    for v in occ_by.values():
        v.sort(key=lambda o: (o.get("time") or "~", o["occ_id"]))
    protocol = a.protocol_drawings
    shape_ids = {}
    out = []
    want = None if hashes is None else set(hashes)
    for h in sorted(pairs):
        if want is not None and h not in want and moved.get(h) not in want:
            continue
        doc = a.drawing(h) if a.has_drawing(h) else None
        if doc is None or doc.get("completed_from") or doc.get("doors_snapped_from"):
            continue
        row = {"id": h, "original": h, "apt_type": doc.get("apt_type"), "outline_key": doc.get("outline_key"), "source": "archive"}
        if doc.get("malformed"):
            out.append(dict(row, left_out="malformed"))
            continue
        version = moved.get(h) if moved.get(h) and a.has_drawing(moved[h]) else h
        row["id"] = version
        pls = by_drawn.get(h, []) + (by_drawn.get(version, []) if version != h else [])
        if any(p["pl_id"] in fps for p in pls):
            out.append(dict(row, left_out="false positive"))
            continue
        occs = occ_by.get(h, [])
        vdoc = a.drawing(version) if version != h else doc
        own = RU._own_placement(a, version, h, occs, by_drawn)
        if own is None:
            out.append(dict(row, left_out="no placement to take its doors from"))
            continue
        p, how = own
        try:
            if p is not None:
                mdoc = a.drawing(p["hash"])
                src = PL.placed_plan(mdoc, p["sym"])
                own_shape, src_sym = p["shape_id"], p["drawn_sym"]
                g = a.measures("geom").get(p["pl_id"]) or {}
                ent_room = (g.get("apartment") or {}).get("entrance_room")
            else:
                o = occs[0]
                shape = a.shape(o["shape_id"])
                if version in protocol or h in protocol:
                    c = DD.complete(vdoc, shape, o["sym"])
                else:
                    c = SN.complete_snapped(vdoc, shape, o["sym"]) if SN.is_snapped(vdoc) else D.complete(vdoc, shape, o["sym"])
                mdoc = c["doc"] if c["needs_completion"] else vdoc
                src = PL.placed_plan(mdoc, c["measured_sym"])
                own_shape, ent_room, src_sym = o["shape_id"], None, o["sym"]
        except Exception as e:   # noqa: BLE001
            out.append(dict(row, left_out=f"cannot be placed ({type(e).__name__})"))
            continue
        if own_shape not in shape_ids:
            shape_ids[own_shape] = ids_of(a.shape(own_shape))
        prov = RU._arch_prov(occs, defaultdict(list))
        # what `reuse._fit_of` reads for the shape tier (H235): the symmetry of the source layout and every (shape, symmetry)
        # the drawing is placed or occurred on, as `reuse._archive_designs` gives them
        owns = sorted({(q["shape_id"], q["drawn_sym"]) for q in pls} | {(o["shape_id"], o["sym"]) for o in occs if o.get("shape_id")})
        out.append(dict(row, shape_id=own_shape, how=how, src=src, entrance_room=ent_room, src_sym=src_sym, owns=[list(x) for x in owns],
                        **shape_ids[own_shape],
                        provenance={k: prov.get(k) for k in ("model", "project", "brief", "time", "designer")}))
    return out


def staged_interiors(folder, home=None) -> list[dict]:
    """The interiors of a stage folder (`stc.archive.refill`: `<folder>/<shape id>/<hash>/` with every file of
    `STAGE_FILES`), each with its brief and its plan in one frame: the archive's shape record when the archive holds the
    shape (`brief.from_archive`, the key's frame), else the brief its provenance names (relative to `home`; the plan
    mirrored back by `mirror_to_key_frame`). `judged` is the stage's own last judgement (`judged.json`), for information."""
    from ..archive import refill as RF
    from . import brief as B
    home = _home(home)
    folder = Path(folder)
    out = []
    for sid, hs in RF.staged(folder).items():
        for h in hs:
            d = folder / sid / h
            pj = json.loads((d / "plan.json").read_text(encoding="utf-8"))
            prov = json.loads((d / "provenance.json").read_text(encoding="utf-8"))
            judged = json.loads((d / RF.JUDGED_FILE).read_text(encoding="utf-8")) if (d / RF.JUDGED_FILE).is_file() else None
            row = {"id": h, "original": h, "source": f"stage:{folder.as_posix()}", "folder": d.as_posix(), "shape_id": sid,
                   "staged_judged": judged, "provenance": {k: prov.get(k) for k in ("model", "made_by", "date", "run", "pair", "cures")}}
            plan = pj["plan"]
            brief = None
            try:
                if (home / "archive" / "shapes" / sid[:2] / f"{sid}.json").is_file():
                    brief = B.from_archive(sid, home)
                elif prov.get("brief") and (home / prov["brief"]).is_file():
                    brief = B.load(home / prov["brief"])
                    sym = prov.get("mirror_to_key_frame") or "id"
                    if sym != "id":
                        from ..archive import placed as PL
                        W, H, _c = B.cells_of(brief)
                        plan = PL.mirrored(plan, sym, W, H)      # room lines and free walls with the grid (H233)
            except Exception as e:   # noqa: BLE001
                row["left_out"] = f"its brief cannot be read ({type(e).__name__}: {e})"[:200]
            if brief is None and "left_out" not in row:
                row["left_out"] = "no brief: the shape is not in the archive and the provenance names no brief file"
            if brief is not None:
                drec = json.loads((d / "drawing.json").read_text(encoding="utf-8"))
                row.update(apt_type=brief.get("apartment_type") or drec.get("apt_type"), outline_key=drec.get("outline_key"),
                           brief=brief, plan=plan, **ids_of(brief))
            out.append(row)
    return out


STALE_REASON = ("the stored facts are of another plan than the interior as it is placed on its own shape now (H246: its "
                "placement was taken from the cache before); stc archive facts build measures it again")


def _own_code() -> str:
    """sha256 (16 hex digits) of the code that places an interior on its own shape (`plan_on_own_shape`: this module,
    `reuse.py`, `brief.py`): a part of the key under which the own plans' content keys are kept."""
    h = hashlib.sha256()
    for m in ("compliance.py", "reuse.py", "brief.py"):
        h.update((Path(__file__).with_name(m)).read_bytes())
    return h.hexdigest()[:16]


def plan_signature(brief: dict, plan: dict) -> str:
    """sha256 (16 hex digits) of a placed plan and its brief as far as the measurement reads them (`measured_plan`,
    `measured_brief`), the doors in a canonical order (H246: an imported interior's facts were measured on the staged
    plan, whose doors are the archive's in another order; measured again, their facts are byte-equal but for the plan)."""
    mp = measured_plan(plan)
    if isinstance(mp.get("doors"), list):
        mp = dict(mp, doors=sorted(mp["doors"], key=_canon_bytes))
    return hashlib.sha256(_canon_bytes([mp, measured_brief(brief)])).hexdigest()[:16]


def own_signatures(store: "FactsStore", rows: list[dict], home, stamp: str, fset: str, zkey: str) -> dict:
    """{facts_key: `plan_signature` of the row's own plan (`plan_on_own_shape`)} of the rows not left out (H246); a row
    that cannot be placed is left out. The archive rows' signatures are kept in `store` (table `lists`) per state of the
    archive's tables, the tools, the furniture set, the zone list and the placing code (`_own_code`), since placing every
    archive interior takes some 40 s; a staged row carries its brief and plan and is signed at once."""
    home = _home(home)
    lk = f"ownsigs|{LIST_VERSION}|{archive_state(home)}|{stamp}|{fset}|{zkey}|{_own_code()}"
    kept = store.get_list(lk) or {}
    out, new, briefs = {}, False, {}
    for r in rows:
        if r.get("left_out"):
            continue
        k = facts_key(r["id"], r["shape_id"], stamp, fset, zkey)
        arch = "brief" not in r
        if arch and k in kept:
            out[k] = kept[k]
            continue
        try:
            b, plan = plan_on_own_shape(r, home, briefs)
        except Exception:   # noqa: BLE001  (not placeable: left out)
            continue
        out[k] = plan_signature(b, plan)
        if arch:
            kept[k] = out[k]
            new = True
    if new:
        store.put_list(lk, kept)
    return out


def stale_own_facts(store: "FactsStore", rows: list[dict], home, stamp: str, fset: str, zkey: str, got: dict | None = None) -> set:
    """{facts_key} of the rows (not left out) whose stored facts in `store` are of another plan than the row's own plan
    (`plan_on_own_shape`; compared by `plan_signature`, H246). The index is keyed by (interior, shape) only, so an
    interior whose source layout changed since its facts were stored (before H246 a placement could be taken from the
    cache) would be judged on facts of another plan. `got`: the facts of those keys when the caller has read them
    (`get_many`). A row that cannot be placed, and facts without a plan, are not counted."""
    rows = [r for r in rows if not r.get("left_out")]
    keys = [facts_key(r["id"], r["shape_id"], stamp, fset, zkey) for r in rows]
    got = store.get_many(keys) if got is None else got
    rows = [r for r, k in zip(rows, keys) if k in got]
    if not rows:
        return set()
    own = own_signatures(store, rows, home, stamp, fset, zkey)
    out = set()
    for k, sig in own.items():
        f = got.get(k)
        if isinstance(f, dict) and isinstance(f.get("plan"), dict) and isinstance(f.get("brief"), dict) and plan_signature(f["brief"], f["plan"]) != sig:
            out.add(k)
    return out


def plan_on_own_shape(row: dict, home, briefs: dict) -> tuple[dict, dict]:
    """(brief, plan) of an interior row: a staged one carries both; an archive one is placed on its own shape as `reuse`
    places it (`place_on` under `id`, its entrance room as the hint)."""
    if "brief" in row:
        return row["brief"], row["plan"]
    from . import brief as B
    from . import reuse as RU
    sid = row["shape_id"]
    if sid not in briefs:
        briefs[sid] = B.from_archive(sid, home)
    brief = briefs[sid]
    plan = RU.place_on(RU.target_of(brief), row["src"], "id", row.get("entrance_room"))["plan"]
    return brief, plan


# ------------------------------------------------------------------------------------------------- building ---

_W = {}


def _winit(fset, home, sys_path):
    """A pool worker's initializer: the worker is a process of its own, so it switches its process to `fset`. Never call
    it in a caller's process; the inline path uses `_inline` (H238)."""
    for p in reversed(sys_path):
        if p not in sys.path:
            sys.path.insert(0, p)
    from ..evals.measures import furnsets as FS
    FS.set_process(fset)
    _W.update(fset=fset, home=home, briefs={})


@contextlib.contextmanager
def _inline(fset, home):
    """The worker's state in the caller's own process for the duration of a block (`procs <= 1`; H238): the furniture set
    `fset` through `FS.use` (a context, taken back when the block ends, also when a measurement raises) and `_W`
    restored afterwards, so a facts build inside a server or a test process leaves its furniture set as it was."""
    from ..evals.measures import furnsets as FS
    saved = dict(_W)
    _W.clear()
    _W.update(fset=fset, home=home, briefs={})
    try:
        with FS.use(fset):
            yield
    finally:
        _W.clear()
        _W.update(saved)


def _wwork(job):
    row, files, zones = job
    t0 = time.time()
    try:
        brief, plan = plan_on_own_shape(row, _W["home"], _W["briefs"])
        f = facts_of(brief, plan, files, zones, furniture_set=_W["fset"])
        return row["id"], row["shape_id"], f, None, round(time.time() - t0, 3)
    except Exception as e:   # noqa: BLE001
        import traceback
        return row["id"], row.get("shape_id"), None, f"{type(e).__name__}: {e}"[:300] + " | " + traceback.format_exc()[-400:], round(time.time() - t0, 3)


def interiors(home=None, stage=None, store: FactsStore | None = None, refresh_list: bool = False, hashes=None) -> tuple[list[dict], dict]:
    """(rows, info): the archive's interiors (the list kept in `store` per `archive_state`, made when missing) and the
    staged ones of `stage` (a folder or a list of folders). With `hashes` and no kept list, only those drawings are read
    (and the partial list is not kept)."""
    home = _home(home)
    info = {"archive_state": archive_state(home), "list": "kept"}
    rows = None
    lk = f"archive|{LIST_VERSION}|{info['archive_state']}"
    if store is not None and not refresh_list:
        rows = store.get_list(lk)
    if rows is None and hashes is not None:
        t0 = time.time()
        rows = archive_interiors(home, hashes)
        info.update(list="read for the hashes given", list_s=round(time.time() - t0, 1))
    if rows is None:
        t0 = time.time()
        rows = archive_interiors(home)
        info.update(list="made", list_s=round(time.time() - t0, 1))
        if store is not None:
            store.put_list(lk, rows)
    rows = list(rows)
    for sf in ([stage] if isinstance(stage, (str, Path)) else list(stage or [])):
        sk = f"stage|{LIST_VERSION}|{Path(sf).resolve().as_posix()}|{stage_state(sf)}"
        got = store.get_list(sk) if store is not None and not refresh_list else None
        if got is None:
            got = staged_interiors(sf, home)
            if store is not None:
                store.put_list(sk, got)
        rows += got
    return rows, info


def stage_state(folder) -> str:
    """sha256 (16 hex digits) of a stage folder's files (relative path, size, modification time): its interior list is
    kept per state, so an interior staged, moved or judged again since is read anew."""
    h = hashlib.sha256()
    folder = Path(folder)
    for p in sorted(folder.rglob("*")) if folder.is_dir() else []:
        if p.is_file():
            st = p.stat()
            h.update(f"{p.relative_to(folder).as_posix()}|{st.st_size}|{st.st_mtime_ns};".encode())
    return h.hexdigest()[:16]


def build_facts(files: dict | None = None, zones: dict | None = None, home=None, *, stage=None, cache=None, furniture_set: str | None = None,
                procs: int = 1, hashes=None, limit: int | None = None, progress=print, stop_file=None) -> dict:
    """Measure every interior whose facts are missing under the tools, the furniture set and the zone list in force and
    store them (resumable: what is stored is skipped; stoppable: Ctrl-C or the file `stop_file` ends it after the plans
    in work, everything measured so far stays). Returns {measured, failed [{id, error}], skipped, seconds}."""
    from . import tools as T
    home = _home(home)
    files = _files(files)
    fset = T.furniture_set_in_use(furniture_set)
    store = FactsStore(cache or default_cache(home))
    rows, info = interiors(home, stage, store, hashes=hashes)
    stamp, zkey = T.tools_stamp(fset)["id"], zones_key(zones_in_force(files, zones))
    have = store.keys(stamp, fset, zkey)
    want = [r for r in rows if not r.get("left_out") and (hashes is None or r["id"] in hashes)]
    stale = stale_own_facts(store, want, home, stamp, fset, zkey)       # H246: measured again, the index row replaced
    have = have - stale
    todo = [r for r in want if facts_key(r["id"], r["shape_id"], stamp, fset, zkey) not in have][:limit]
    progress(f"facts: {len(want)} interiors, {len(want) - len(todo)} stored, {len(todo)} to measure ({len(stale)} of them stored "
             f"for another plan; {procs} processes; furniture set {fset}, tools {stamp}, zones {zkey}; cache {store.path})")
    t0 = time.time()
    done, failed = 0, []
    stop = Path(stop_file) if stop_file else None

    def take(res):
        nonlocal done
        iid, sid, f, err, _t = res
        if err:
            failed.append({"id": iid, "shape_id": sid, "error": err})
        else:
            store.put(iid, sid, f)
            store.commit()      # at once: the write lock is never held across a measurement (H22: the studio, the archive,
                                # the layout and mix workers write the same file; their writes wait at most `timeout`)
        done += 1
        if done % 100 == 0 or done == len(todo):
            el = time.time() - t0
            progress(f"facts: {done} of {len(todo)} in {el:.0f} s (about {el / done * (len(todo) - done):.0f} s left)")
    try:
        if procs <= 1:
            with _inline(fset, home):
                for r in todo:
                    if stop is not None and stop.exists():
                        progress("facts: stopped by the stop file")
                        break
                    take(_wwork((r, files, zones)))
        else:
            import multiprocessing as mp
            with mp.get_context("spawn").Pool(procs, initializer=_winit, initargs=(fset, home, list(sys.path))) as pool:
                for res in pool.imap_unordered(_wwork, [(r, files, zones) for r in todo], chunksize=2):
                    take(res)
                    if stop is not None and stop.exists():
                        progress("facts: stopped by the stop file")
                        pool.terminate()
                        break
    except KeyboardInterrupt:
        progress("facts: interrupted; what was measured is stored")
    finally:
        store.commit()
        store.close()
    return {"measured": done - len(failed), "failed": failed, "skipped": len(want) - len(todo), "stale": len(stale),
            "left_out": sum(1 for r in rows if r.get("left_out")),
            "seconds": round(time.time() - t0, 1), "furniture_set": fset, "stamp": stamp, "zones_key": zkey, "cache": str(Path(cache or default_cache(home))),
            **info}


# ---------------------------------------------------------------------------------- the archive against files ---

def _line_rules(files: dict) -> dict:
    """{line id: [rules]} of the ticked criteria lines the check maps to rules (`tools.CRITERIA_RULES`)."""
    from . import designfiles as DF
    from . import tools as T
    from . import linestate as LS
    out = {}
    for x in DF.ticked(files, "criteria"):
        if LS.project_check_of(x) is not None:
            out[DF.label(x)] = []           # IN108: judged by an approved project check
        elif x.get("id") in T.CRITERIA_RULES and not LS.lost(x):
            out[DF.label(x)] = list(T.CRITERIA_RULES[x["id"]][0])
    return out


def archive_compliance(files: dict | None = None, zones: dict | None = None, home=None, hashes=None, *, stage=None, cache=None,
                       furniture_set: str | None = None, build: bool = False, procs: int = 1, rows: list | None = None) -> dict:
    """Every interior of the archive and of the staged folders `stage` judged under the project's `files` (default the
    master's) from the stored facts (`judge`); `hashes` restricts to those interior ids. An interior without facts under
    the tools, the furniture set and the zone list in force is `not checked` with the reason, unless `build` measures it
    now (`build_facts`, `procs` processes). Returns

    - `interiors`: per interior {id (the drawing's hash; the moved version where there is one), original, source
      (`archive` or `stage:<folder>`), folder (staged), shape_id (the shape it is judged on), variant_id, outline_id,
      outline_key, apt_type, provenance, outcome, verdict, reason, valid, target, complies, failed [{id, why}],
      rules_failed, fallbacks, dining_table_missing, furniture_score, left_out (why `reuse` does not take it: not judged)};
    - `counts`: interiors, complies, fails, unreadable, not_checked, left_out, by source and by apartment type;
    - `lines`: per ticked criteria line the tools map to rules {fails (interiors where it is not met; the furniture
      threshold's gate D1a fails whenever the plan is not valid, so that line is not met wherever another fails), alone
      (interiors that comply when this line alone is unticked: judged again under those files, for every interior with
      one line not met of its own)};
    - ruleset, furniture_set, stamp, zones_key, archive_state, seconds;
    - `stale_own_facts` (H246): interiors whose stored facts are of another plan than the one they are placed as on their
      own shape now (`stale_own_facts`); they are `not checked` with `STALE_REASON`, never judged on those facts."""
    from . import tools as T
    t0 = time.time()
    home = _home(home)
    files = _files(files)
    fset = T.furniture_set_in_use(furniture_set)
    stamp, zkey = T.tools_stamp(fset)["id"], zones_key(zones_in_force(files, zones))
    J = Judge(files, zones)
    skey = J.store_zkey         # the zone list the facts are stored under (`Judge.store_zkey`, IN110)
    cpath = Path(cache) if cache else default_cache(home)
    built = None
    if build:
        built = build_facts(files, zones, home, stage=stage, cache=cpath, furniture_set=fset, procs=procs, hashes=hashes, progress=lambda s: None)
    store = FactsStore(cpath)
    try:
        if rows is None:
            rows, info = interiors(home, stage, store, hashes=hashes)
        else:
            info = {"archive_state": None, "list": "given"}
        hs = set(hashes) if hashes is not None else None
        rows = [r for r in rows if hs is None or r["id"] in hs]
        keys = {facts_key(r["id"], r["shape_id"], stamp, fset, skey): r for r in rows if not r.get("left_out")}
        t1 = time.time()
        got = store.get_many(keys)
        stale = stale_own_facts(store, list(keys.values()), home, stamp, fset, skey, got)    # H246: never judged on another plan's facts
        t_load = time.time() - t1
    finally:
        store.close()
    t2 = time.time()
    out_rows = []
    cnt = Counter()
    by_src, by_type = defaultdict(Counter), defaultdict(Counter)
    lr = _line_rules(files)
    lines = {k: {"fails": 0, "alone": 0} for k in lr}
    unticked = {}
    from . import designfiles as DF
    rs_id = None
    J.prefetch(got.values())        # IN108: the approved project checks' values, in one guarded batch each
    for r in rows:
        base = {k: r.get(k) for k in ("id", "original", "source", "folder", "shape_id", "variant_id", "outline_id", "outline_key", "apt_type", "provenance")
                if k in r}
        if r.get("left_out"):
            out_rows.append(dict(base, outcome="left_out", verdict="not checked", reason=r["left_out"], left_out=r["left_out"], complies=False))
            cnt["left_out"] += 1
            by_src[r["source"]]["left_out"] += 1
            continue
        k = facts_key(r["id"], r["shape_id"], stamp, fset, skey)
        v = _not_checked(STALE_REASON) if k in stale else J.judge(got.get(k))
        rs_id = rs_id or v.get("ruleset")
        fu = v.get("furniture") or {}
        row = dict(base, **{x: v.get(x) for x in ("outcome", "verdict", "reason", "valid", "target", "complies", "failed", "rules_failed",
                                                   "furniture_fails", "fallbacks", "dining_table_missing")}, furniture_score=fu.get("score"))
        out_rows.append(row)
        cnt[v["outcome"]] += 1
        by_src[r["source"]][v["outcome"]] += 1
        by_type[r.get("apt_type")][v["outcome"]] += 1
        fl = [x["id"] for x in v["failed"]]
        for lid in fl:
            if lid in lines:
                lines[lid]["fails"] += 1
        # alone: unticking the line makes the interior comply. Candidates: one line not met of its own (the gate D1a
        # fails whenever the plan is not valid; where it fails only for that, its line, the furniture threshold, is not
        # met through the others and is left out); each candidate is judged again under the files with that line unticked
        own = fl
        if v["outcome"] == "fails" and "D1a" in v["rules_failed"] and not v.get("furniture_fails"):
            own = [x for x in fl if "D1a" not in lr.get(x, [])]
        if v["outcome"] == "fails" and len(own) == 1 and own[0] in lines:
            if own[0] not in unticked:
                fu_ = copy.deepcopy(files)
                for x in fu_.get("criteria") or []:
                    if x["ticked"] and DF.label(x) == own[0]:
                        x["ticked"] = False
                unticked[own[0]] = Judge(fu_, zones)
            if unticked[own[0]].judge(got.get(k))["outcome"] == "complies":
                lines[own[0]]["alone"] += 1
    if rs_id is None:
        rs_id = T.effective_ruleset(files, furniture_set=fset)["ruleset"]
    return {"format": RESULT_FORMAT, "ruleset": rs_id, "furniture_set": fset, "stamp": stamp, "zones_key": zkey, "cache": str(cpath),
            "archive_state": info.get("archive_state"), "list": info.get("list"), "built": built, "stale_own_facts": len(stale),
            "counts": {"interiors": len(rows), "complies": cnt["complies"], "fails": cnt["fails"], "unreadable": cnt["unreadable"],
                       "not_checked": cnt["not_checked"], "left_out": cnt["left_out"],
                       "by_source": {k: dict(v) for k, v in sorted(by_src.items())},
                       "by_type": {str(k): dict(v) for k, v in sorted(by_type.items(), key=lambda kv: str(kv[0]))}},
            "lines": lines, "interiors": out_rows,
            "seconds": round(time.time() - t0, 3), "seconds_load": round(t_load, 3), "seconds_judge": round(time.time() - t2, 3)}


# ---------------------------------------------------------------------------------------- 3. the one answer ---

def unfit_path(furniture_set: str | None = None) -> Path:
    """The unfit list of a furniture set kept in the repo: `src/stc/data/unfit_shapes/<set>.json`."""
    from . import tools as T
    return Path(__file__).resolve().parents[1] / "data" / "unfit_shapes" / f"{T.furniture_set_in_use(furniture_set)}.json"


def load_unfit(unfit=None, furniture_set: str | None = None) -> dict | None:
    """The unfit list (a dict, a path, or the repo's list of the set); None when there is none."""
    if isinstance(unfit, dict):
        return unfit
    p = Path(unfit) if unfit is not None else unfit_path(furniture_set)
    if not p.is_file():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def unfit_rows(doc: dict | None, vid: str) -> list[tuple[str, dict]]:
    """[(kind `impossible` or `hard`, row)] of the list's rows whose `variant_ids` hold `vid` (a row of format @3, without
    `variant_ids`, is never matched: its ids are the catalogue's `sh1`, which a brief cannot give)."""
    out = []
    for kind in ("impossible", "hard"):
        for r in (doc or {}).get(kind) or []:
            if vid in (r.get("variant_ids") or []):
                out.append((kind, r))
    return out


def hard_of(slack: dict) -> str | None:
    """The list's rule for a hard shape (H202): no facade square spare, or the floor area spare below 0; the reason or
    None."""
    fs, ar = (slack or {}).get("facade_spare_squares"), (slack or {}).get("area_spare_m2")
    if fs is not None and fs <= 0:
        return f"no facade square to spare (facade spare squares {fs}, area spare {ar} m²)"
    if ar is not None and ar < 0:
        return f"the floor area spare is below 0 ({ar} m²; facade spare squares {fs})"
    return None


def shape_answer(brief_or_record: dict, files: dict | None = None, home=None, *, compliance: dict | None = None, stage=None,
                 cache=None, unfit=None, furniture_set: str | None = None, screen: bool = True) -> dict:
    """The one answer for an apartment shape (a brief, or the shape record `brief.shape_of` returns) under the project's
    `files` (default the master's). Looked up by the shape variant (`variant_id`), never by the outline alone.

    - `has`: `count` interiors of the archive and of `stage` comply on this variant (`archive_compliance`, or the result
      given as `compliance`, judged under the same files);
    - `cannot`: proven that no interior can comply, with `reason` (one plain sentence) and `proof_kind`: `screen` (the
      screen, `stc.archive.screen`, run now on this variant under the project's files and furniture set, proves it: its
      argument A, B or C) or `hand` (a row of the unfit list proven by hand whose rule set is the project's: the list's
      `ruleset` equals the effective rule set id of `files`, and the list's furniture set is the one in use; any other
      files cannot be decided, so the answer is not `cannot`);
    - `none_yet_hard`: no complying interior yet and the shape is hard under the project's files (the list's rule: no
      facade square spare, or the floor area spare below 0, from the screen's slack run now);
    - `none_yet`: no complying interior yet.

    A row of the unfit list applies only while the project's files ask at least what the row's rule set asks: for a
    screen proof that is decided exactly by running the screen again under the project's files (its premises are the
    window rule, the size rules, the programme and the furniture table it reads); `shape_ids_not_covered` are never
    `cannot` through the list (only through a proof made on that variant now). Fields: answer, count, count_by_source,
    elsewhere (interiors complying on another variant of the same outline and type, `outline_id`: candidates to place
    and check), variant_id, outline_id, reason, proof_kind, proof, record (the list's row: slug, pair, kind, proof, applies
    and why), screen (verdict, argument, slack, seconds), ruleset, furniture_set, notes."""
    from . import tools as T
    from ..archive import screen as S
    files = _files(files)
    fset = T.furniture_set_in_use(furniture_set)
    ids = ids_of(brief_or_record)
    rec = record_of(brief_or_record)
    out = {"format": ANSWER_FORMAT, "answer": None, "count": 0, "count_by_source": {}, "elsewhere": 0, **ids, "reason": None,
           "proof_kind": None, "proof": None, "record": None, "screen": None, "furniture_set": fset,
           "ruleset": T.effective_ruleset(files, furniture_set=fset)["ruleset"], "notes": []}
    if rec is None:
        out.update(answer="none_yet", reason="the tools cannot read this brief, so no shape variant and no count can be given")
        return out
    if compliance is None:
        compliance = archive_compliance(files, home=home, stage=stage, cache=cache, furniture_set=fset)
    elif compliance.get("ruleset") and compliance["ruleset"] != out["ruleset"]:
        out["notes"].append(f"the compliance result given was judged under {compliance['ruleset']}, not under the project's files ({out['ruleset']})")
    src = Counter()
    for r in compliance.get("interiors") or []:
        if r.get("complies") and r.get("variant_id") == ids["variant_id"]:
            src[r["source"]] += 1
        elif r.get("complies") and r.get("outline_id") == ids["outline_id"]:
            out["elsewhere"] += 1
    out["count"], out["count_by_source"] = sum(src.values()), dict(src)
    brief = brief_or_record if brief_or_record.get("format") == "floorplan-designer-brief@1" else brief_of_record(rec)
    sc = None
    if screen:
        t0 = time.time()
        sc = S.screen(brief, files, furniture_set=fset)
        out["screen"] = {"verdict": sc["verdict"], "argument": sc.get("argument"), "proof": sc.get("proof"), "slack": sc.get("slack"),
                         "seconds": round(time.time() - t0, 4)}
    doc = load_unfit(unfit, fset)
    rows = unfit_rows(doc, ids["variant_id"]) if doc else []
    hand = None
    for kind, row in rows:
        info = {"slug": row.get("slug"), "pair": row.get("pair"), "kind": kind, "proof": row.get("proof"), "applies": False, "why": None}
        if kind == "impossible" and str(row.get("proof") or "").startswith("screen"):
            if sc is None:
                info["why"] = "the screen was not run, so whether the proof holds under the project's files is not decided"
            elif sc["verdict"] == "impossible":
                info.update(applies=True, why="the screen proves it again under the project's files")
            else:
                info["why"] = "the screen does not prove it under the project's files (a premise of the proof was loosened)"
        elif kind == "impossible":
            same = (doc.get("ruleset") == out["ruleset"]) and ((doc.get("furniture_set") or "pinned") == fset)
            info.update(applies=same, why=("the project's rule set is the list's" if same else
                                           f"a proof by hand holds under the list's rule set {doc.get('ruleset')}; the project's is "
                                           f"{out['ruleset']}, which cannot be compared, so it is not applied"))
            if same:
                hand = row
        else:
            h = hard_of((sc or {}).get("slack")) if sc else None
            info.update(applies=h is not None, why=(f"hard under the project's files: {h}" if h else
                                                     "not hard under the project's files" if sc else "the screen was not run"))
        out["record"] = info if out["record"] is None or info["applies"] else out["record"]
    if out["count"] > 0:
        out["answer"] = "has"
        out["reason"] = f"{out['count']} interior(s) comply on this shape variant under the project's files"
        if sc is not None and sc["verdict"] == "impossible":
            out["notes"].append("conflict: the screen proves this variant impossible, yet interiors comply on it; the proof is wrong or the facts are stale")
        return out
    if sc is not None and sc["verdict"] == "impossible":
        out.update(answer="cannot", proof_kind="screen", proof=f"screen, argument {sc['argument']}", reason=sc["proof"])
        return out
    if hand is not None:
        out.update(answer="cannot", proof_kind="hand", proof=hand.get("proof"), reason=hand.get("reason"))
        return out
    h = hard_of(sc["slack"]) if sc is not None else None
    if h:
        out.update(answer="none_yet_hard", reason=f"no complying interior yet, and the shape is hard: {h}")
        return out
    out.update(answer="none_yet", reason="no complying interior yet" + ("" if not out["elsewhere"] else
               f"; {out['elsewhere']} interior(s) comply on other variants of this outline and type (place and check them)"))
    return out
