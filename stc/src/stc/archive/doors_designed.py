"""Door completion of drawings made under the 2-cell door protocol (decision AR28; H019).

`stc.archive.doors.complete` infers a door for every room E12 enters without a valid designed door (AR20). That is how
the imported drawings, made before the 2-cell door protocol, are completed. A drawing made by `generate-interiors`
(DP10: every interior door drawn in the 2-cell form, R13 and DOOR version 2 checked at design time) is completed with its
designed doors only: no inferred door, no hub choice; the entrance as drawn, else the app door (RD6). A room without a
door stays without one, so it fails R13 in the library exactly as it failed in the designer's checker.

**Which drawings (the protocol test).** A drawing is a 2-cell protocol drawing when

1. at least one of its occurrences is a protocol occurrence: `provenance_schema` 1, `archive` `stc_add` (written by
   `stc archive add`, which the designer's spool import calls), and `inputs.prompt_template` ending in the tag
   `(<prompt version>)` of a prompt version listed in `TWO_CELL_PROMPT_VERSIONS` (the designer prompts that ask for
   every interior door in the 2-cell form; `stc.designer.prompts.TEMPLATE_VERSION`, a test keeps the two in step), and
2. none of its occurrences is imported (an `archive` other than `stc_add`): a drawing the import holds was made before
   the protocol and keeps its inferred completion (AR20), so no existing placement changes.

A drawing without occurrences (a completed drawing, a moved version of AR24, a derived drawing) is not a protocol
drawing.

**The completion.** None is needed: the placement is measured on its drawn hash, as the designer's checker measures it
(`stc.designer.check.measure`: the drawn record, `geom` on the stored doors). `geom` takes the designer's entrance when it
is valid (R12) and otherwise the shape's app door sides with the entrance vote (G14; a tied vote leaves the entrance room
not computable, as in the checker); it walks the door tree over the stored doors only (D01) and counts the doors of each
room as stored (R13). So the library judges a protocol drawing on exactly the measures the checker judged it on.

**No entrance entry, no app door (decision AR31, amends AR30; H020).** A protocol drawing without an entrance entry (no
door with `"from": "entrance"`) gets no app door in the library either: the designer's checker fails it on R12 (AR30,
`stc.designer.check.entrance_required`), and the library judges it the same way (`entrance_required`): under every rule
set that has R12, R12 fails with one item of kind `no_entrance_entry` (deficit 1.0), so the drawing is neither valid nor
through the gate D1 (a) and is no library member under `base-2026-10-13`. The measures are not changed: `geom` still
walks the door tree from the app door (G14), exactly as the checker measured the drawing, and its version stays; the
requirement is part of the verdict, as in the checker. A rule set without R12 (`release-B30-3S-v1.0`) is not affected.
The drawing is still archived (AR1). The composer refused to build such a drawing when a recipe named it (its frozen
brief adapter went in rebuild R5).

**No door snapping (AR31).** The door snapping of AR24 (`stc.archive.snap.build`) moves the point doors of imported
drawings only; a protocol drawing is skipped (its 1-cell door fails DOOR version 2 as drawn, as in the checker).

`stc.archive.doors` is not changed: the measure versions pin its sha256 (`geom`, `furn`, `qual`), so the archive's
measure lines keep their versions. Nothing here writes.
"""
from __future__ import annotations

import re

SOURCE_ARCHIVE = "stc_add"          # stc.archive.add.SOURCE_ARCHIVE (not imported here: add.py loads the vendored code)
# the designer prompt versions that ask for every interior door in the 2-cell form (DP10); a new prompt version is added
# here only when it keeps the protocol (test: tests/unit/test_doors_designed.py). `studio-next-job@1`: the design and
# archive jobs of the studio (ARCHIVE.md section 3.4; the stamp keeps the studio's name before rebuild R7), whose protocol asks for 2-cell doors and whose checker
# requires the entrance (AR30); a design added from a studio project is measured with its designed doors only (AR28) and
# never snapped (AR31). A drawing with imported occurrences keeps its completion (the protocol test), so adding a studio
# occurrence to it changes no existing placement.
STUDIO_NEXT_JOB_VERSION = "studio-next-job@1"
# `stc-refill@1` (H220): the interiors of the archive refill (T021, IN44) imported by `stc archive import-refill`: designed
# by `stc floorplan design` under the floorplan-designer protocol (2-cell doors, the entrance required) or cured by H200's
# mechanical door-form cure into the 2-cell form; judged with their designed doors only.
REFILL_VERSION = "stc-refill@1"
TWO_CELL_PROMPT_VERSIONS = ("stc-designer-prompt@1", "stc-designer-prompt@2", STUDIO_NEXT_JOB_VERSION, REFILL_VERSION)
COMPLETION_PATH = "designed-only@1"
CATEGORY = "designed_only"
_TAG = re.compile(r"\(([^()]+)\)\s*$")


def prompt_version(occ: dict) -> str | None:
    """The prompt version tag of an occurrence's `inputs.prompt_template` (`... (<version>)`), or None."""
    t = (occ.get("inputs") or {}).get("prompt_template")
    if not isinstance(t, str):
        return None
    m = _TAG.search(t)
    return m.group(1).strip() if m else None


def is_protocol_occurrence(occ: dict) -> bool:
    """An occurrence written by `stc archive add` with a provenance event whose prompt asked for 2-cell doors."""
    return (occ.get("provenance_schema") == 1 and occ.get("archive") == SOURCE_ARCHIVE
            and prompt_version(occ) in TWO_CELL_PROMPT_VERSIONS)


def is_imported_occurrence(occ: dict) -> bool:
    return occ.get("archive") != SOURCE_ARCHIVE


def is_protocol_drawing(occurrences: list[dict] | None) -> bool:
    """The protocol test of the module docstring over the occurrences of one drawn drawing."""
    occs = list(occurrences or [])
    return any(is_protocol_occurrence(o) for o in occs) and not any(is_imported_occurrence(o) for o in occs)


def protocol_drawings(occurrences) -> set[str]:
    """{drawn hash} of every protocol drawing among `occurrences` (an iterable of occurrence lines)."""
    by: dict[str, list[dict]] = {}
    for o in occurrences:
        by.setdefault(o["hash"], []).append(o)
    return {h for h, occs in by.items() if is_protocol_drawing(occs)}


def complete(drawing: dict, shape: dict, sym: str) -> dict:
    """The completion of one placement of a protocol drawing: none (measured on the drawn hash, the stored doors as
    drawn). Same keys as `stc.archive.doors.complete`; `category` `designed_only` (or `malformed`), `path`
    `COMPLETION_PATH`; the door tree is `geom`'s (D01), so no tree is computed here."""
    out = {"category": "malformed" if drawing["malformed"] else CATEGORY, "subcategory": None, "needs_completion": False,
           "engine": None, "measured_hash": drawing["hash"], "measured_sym": sym, "doc": None, "n_interior_rooms": None,
           "inferred_rooms": [], "replaced_rooms": [], "designed_rooms_used": None, "unreached_rooms": None, "entry": None,
           "entry_entered": None, "tree": None, "doors_by_checker": None, "regime": None, "entrance_tie": None,
           "letters": None, "path": COMPLETION_PATH, "shape_id": shape["shape_id"]}
    return out


# ---- AR31: the entrance requirement in the library ----------------------------------------------------------------------

ENTRANCE_REQUIREMENT = "entrance-required@1"     # the library's verdict path of AR31 (part of its evaluation cache key)
NO_ENTRANCE_KIND = "no_entrance_entry"            # as stc.designer.check.NO_ENTRANCE_KIND
NO_ENTRANCE_MESSAGE = ("R12 the drawing has no entrance entry (no door with \"from\": \"entrance\"): a drawing made by "
                       "generate-interiors gets no app door (decision AR31), so it fails R12")


def lacks_entrance_entry(drawing: dict) -> bool:
    """True when a drawing's stored doors hold no designer entrance entry (`"from": "entrance"`, origin designed)."""
    from . import doors as D
    return not any(D.is_entrance(e) and e.get("origin", "designed") == "designed"
                   for e in ((drawing.get("layout") or {}).get("doors") or []))


def has_r12(ruleset_doc: dict) -> bool:
    return any(r.get("rule") == "R12" for r in ruleset_doc.get("rules") or [])


def entrance_required(ruleset_doc: dict, result: dict, m: dict) -> dict:
    """AR31: the verdict of a rule set on a placement of a protocol drawing, with the entrance requirement. Under a rule
    set with R12, a drawing without an entrance entry (`apartment.entrance_entries` 0, as the designer's checker reads it)
    fails R12 with one item `no_entrance_entry` (deficit 1.0); a gate D1 (a) of the rule set fails with it (`valid`
    failed); `valid`, `gate` and `passed` fail. The same change as `stc.designer.check.entrance_required` (a test keeps the
    two in step), except that a rule set without R12 is left as it is. `result` is changed in place and returned."""
    if not has_r12(ruleset_doc) or ((m.get("apartment") or {}).get("entrance_entries") or 0) > 0:
        return result
    item = {"kind": NO_ENTRANCE_KIND, "deficit": 1.0, "source": "library (AR31)", "message": NO_ENTRANCE_MESSAGE}
    r12 = result["rules"].get("R12")
    if r12 is None:
        result["rules"]["R12"] = {"status": "fail", "items": [item], "deficit": 1.0}
    else:
        if r12.get("status") != "fail":
            r12.pop("items", None)
            r12.pop("deficit", None)
            r12.pop("not_computable", None)
        r12["status"] = "fail"
        r12.setdefault("items", []).append(item)
        ds = [it.get("deficit") for it in r12["items"]]
        r12["deficit"] = None if None in ds else sum(ds)
    order = []
    for r in ruleset_doc.get("rules") or []:
        if r.get("rule") not in order:
            order.append(r.get("rule"))
    pos = {rid: k for k, rid in enumerate(order)}
    failed = [x for x in result.get("failed") or [] if x != "R12"] + ["R12"]
    result["not_computable"] = [x for x in result.get("not_computable") or [] if x != "R12"]
    d1a = result["rules"].get("D1a")
    if d1a is not None and d1a.get("status") != "fail":
        result["rules"]["D1a"] = {"status": "fail", "items": [{"failed": ["ruleset:valid"], "deficit": 1.0, "version": 1, "kind": "valid_failed"}],
                                  "deficit": 1.0}
        failed.append("D1a")
        result["not_computable"] = [x for x in result["not_computable"] if x != "D1a"]
    result["failed"] = sorted(set(failed), key=lambda x: (pos.get(x, len(pos)), x))
    result["valid"] = "fail"
    result["gate"] = "fail"
    result["passed"] = False
    return result


def judge(crs, ruleset_doc: dict, m: dict, protocol: bool) -> dict:
    """The one judge of a placement (decisions AR28, AR31): `crs.evaluate(m)` (a compiled rule set on the measure dict) and,
    for a placement of a protocol drawing (`protocol_drawings`), the entrance requirement (`entrance_required`). The library
    (`stc.evals.library.Library.evaluate`), the status and facets (`stc.evals.status.Evaluator`), `stc eval run`
    (`stc.evals.evals`) and `stc archive query` all judge through `stc.evals.status.Archive.judge`, which
    calls this, so they cannot disagree. AR28 itself (measured as drawn, no inferred door) is in the stored measures of a
    protocol drawing's placement (`complete`); the requirement of AR31 is the only part applied at judging time."""
    res = crs.evaluate(m)
    return entrance_required(ruleset_doc, res, m) if protocol else res
