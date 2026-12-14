"""Door completion (migration step 6 of archive_design.md section 5; section 1, "Doors are part of the drawing").

A placement (drawing x shape x symmetry) whose drawing lacks a valid designed door for some room is completed once:

- every door the designer drew is kept as drawn, with `origin: designed` (an invalid one too: it fails DOOR);
- every room E12 enters through an inferred door gets that door, `origin: inferred` with the inference version
  (`e12-infer@<sha256 of check.py>`; for the placements E12 stops on at its structure stage, the cell-based port of
  `door_inference.py`, `e12-infer-cells@<sha256 of door_inference.py>`, tested equal to E12 wherever E12 runs); a room
  whose designed door failed the door checks gets the inferred door too, marked `replaces_invalid_designed: true`;
- the entrance, unless the designer placed a valid one (R12), is the shape's app door, stored as one entrance entry per
  app door side (`from: "entrance"`, `at` the side midpoint, `origin: app`);
- an Open kitchen zone gets no door (R10): it is reached through its shared run with the living room or studio.

So the completed door tree is exactly E12's and today's results are reproduced. A placement is completed when some room
gets an inferred door, or when its drawing's doors were never logged (doors unknown: every door is to be inferred, also
when no inference reaches a room; the completion then records the app entrance alone). A placement whose rooms are all
entered through valid designed doors, or whose logged doors leave rooms no inference reaches, needs no completion: it is
measured on its drawn hash. This reproduces the door split of archive_design.md section 5 exactly (929, 969 (596, 216,
157), 133, 22, 7, 2; 2737 of 7550 interior doors inferred), where an interior room is any room except an Open kitchen
zone and the room the entrance enters (when it enters one).

Content addressing. The completed drawing is a drawing record in the drawing format, canonicalised like a drawn drawing
(archive_lib.canonical: canonical frame of the outline key, every outline symmetry, rooms relabelled, smallest cell
serialisation, doors break ties), except that each door keeps its origin fields. Its hash `dz1c` =
sha256("dz1c|" + outline key + "|" + drawn hash + "|" + serialisation incl. doors and their origins): a pure function
of the drawn drawing and the completion, so completing twice gives the same hash, and two drawn drawings never share a
completed record (a doors-unknown drawing and its doors-known-empty twin complete to the same doors). One completion per
distinct entrance context: two shapes with the same outline and app door sides give the same completed drawing.
`completed_for` names the first such shape of the import (by shape_id); `tables/placements.jsonl` lists every placement.

Nothing here writes; `stc.archive.importer.doors_step` writes the records under the archive lock.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from ..core import doorwall as _doorwall
from ..core import drawing_keys as _drawing_keys
from ..core import occupancy as _occupancy
from ..core import roomcheck as _roomcheck
from . import door_inference as DI

G = 0.625
# The inference version of E12's checker: `e12-infer@<sha256 of the research code's check.py>`. Stored in the doors of
# every completed drawing (its `dz1c` hash reads it) and in the geom lines. Since rebuild R3 the checker is own code
# (`stc.core.roomcheck`, the closure of that check.py, every statement verbatim); the label names the inference it runs
# and stays as it was, so no completed drawing changes its hash.
E12_INFER = "e12-infer@0dceb0a86d52d9223974445b3160bd98fe3c6367479df029c34c1d02faf6ec79"
ENTRANCE_RE = re.compile(r"^\?*entrance$")
HASH_VERSION = "dz1c"
COMPLETION_FORMAT = 1
# the doors E12's checker placed when it rechecked a drawing in another context and the drawing passed only with them
# (decision AR2, legacy derivation `doors_by_checker`): stored in four older drawn drawings as if drawn; their completion
# marks them inferred with this version and the quality flag `reconstructed` (part 1d, H005)
CHECKER_DOORS_VERSION = "e12-default-doors"


def _sha_file(p) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


# The regimes the completion runs in (H008, decision AR23): `r11` (E12 as the releases ran it, R11 era: an entrance
# into an Open kitchen zone is an entrance into a kitchen) and `entry-a` (entrance rule (a) of 2026-10-02 to 07: an
# entrance into an Open kitchen zone counts as entering the living room or studio it opens onto; E10 rules.py line 70,
# the documented switch `E10_ENTRY_INTO_ZONE`, applied in memory for the duration of one completion).
REGIMES = ("r11", "entry-a")


@contextlib.contextmanager
def regime_of(regime: str):
    if regime not in REGIMES:
        raise ValueError(f"unknown completion regime {regime!r}")
    T = Toolkit.get()
    old = T.rules.ENTRY_INTO_OPEN_KITCHEN
    T.rules.ENTRY_INTO_OPEN_KITCHEN = regime == "entry-a"
    try:
        yield
    finally:
        T.rules.ENTRY_INTO_OPEN_KITCHEN = old


def regime_version(version: str, regime: str) -> str:
    """The inference version of a regime: `e12-infer@<sha>` (r11) or `e12-infer+entry-a@<sha>`."""
    return version if regime == "r11" else version.replace("@", f"+{regime}@", 1)


def versions() -> dict:
    return {"e12": E12_INFER,
            "cells": f"e12-infer-cells@{_sha_file(Path(DI.__file__))}"}


def _num(v):
    v = float(v)
    return int(v) if v == int(v) else round(v, 4)


def is_entrance(d: dict) -> bool:
    return isinstance(d, dict) and isinstance(d.get("from"), str) and bool(ENTRANCE_RE.match(d["from"]))


class Toolkit:
    """The modules of the research code the completion and the measures read: own code since rebuild R3 (`stc.core`;
    the names of the fields stay: A the drawing keys, O occupancy, C the room check with its rules and filters, DW the
    door wall)."""

    _inst = None

    def __init__(self):
        self.A = _drawing_keys
        self.O = _occupancy
        self.C = _roomcheck
        self.rules = self.C.rules
        self.runs = self.C.runs
        self.run_mid_m = self.C.run_mid_m
        self.outline_of_cells = self.C.outline_of_cells
        self.DW = _doorwall
        self.versions = versions()

    @classmethod
    def get(cls) -> "Toolkit":
        if cls._inst is None:
            cls._inst = cls()
        return cls._inst


# ---- frames ------------------------------------------------------------------------------------------------------

def shape_ctx(shape: dict) -> dict:
    """The E12 shape context of an archive shape (canonical frame of its outline key = the frame of every placement)."""
    ctx = {"shape_id": shape["shape_id"], "type": shape["type"], "W": shape["W"], "H": shape["H"],
           "cells": [list(c) for c in shape["cells"]],
           "sides": [{"cell": list(s["cell"]), "side": s["side"], "flag": s["flag"], "door": bool(s["door"])} for s in shape["sides"]],
           "door": {"sides": [list(s) for s in shape["app_door"]["sides"]], "a_m": shape["app_door"]["a_m"], "b_m": shape["app_door"]["b_m"]}}
    if shape.get("door_wall"):
        ctx["door_wall"] = {"sides": [list(s) for s in shape["door_wall"]["sides"]]}
    return ctx


def unprefix(v, legend: dict):
    if isinstance(v, str) and v.startswith("?") and v not in legend:
        return v[1:]
    return v


def drawn_form(lay: dict) -> dict:
    """Stored layout -> drawn form (archive_lib.relabel writes a non-room endpoint as '?' + value; undo one '?')."""
    legend = lay.get("legend") or {}
    doors = [dict(d, room=unprefix(d.get("room"), legend), **{"from": unprefix(d.get("from"), legend)}) for d in (lay.get("doors") or [])]
    return {"grid": list(lay["grid"]), "legend": dict(legend), "doors": doors}


def transform(lay: dict, sym: str, W: int, H: int) -> dict:
    """occupancy.transform_layout (keeps every extra door field)."""
    if sym == "id":
        return {"grid": list(lay["grid"]), "legend": dict(lay.get("legend") or {}), "doors": [dict(d) for d in (lay.get("doors") or [])]}
    return Toolkit.get().O.transform_layout(dict(lay, doors=lay.get("doors") or []), sym, W, H)


def placed_layout(drawing: dict, sym: str) -> dict:
    """The drawing as placed in a shape under `sym` (the canonical frame of the outline key), drawn form."""
    return transform(drawn_form(drawing["layout"]), sym, drawing["W"], drawing["H"])


# ---- canonical form with door origins --------------------------------------------------------------------------------

def relabel_ext(lay: dict, with_doors: bool) -> dict:
    """archive_lib.relabel, except that each door keeps its extra fields (origin, inference, replaces_invalid_designed).
    For doors without extra fields the result equals archive_lib.relabel (tested over every drawing)."""
    LABEL = "abcdefghijklmnopqrstuvwxyz"
    grid = lay["grid"]
    legend = lay.get("legend", {}) or {}
    order = []
    for row in grid:
        for ch in row:
            if ch != "#" and ch not in order:
                order.append(ch)
    for ch in sorted(legend, key=lambda c: (legend[c], c)):
        if ch not in order:
            order.append(ch)
    mp = {ch: (LABEL[k] if k < len(LABEL) else f"?{k}") for k, ch in enumerate(order)}
    out = {"grid": ["".join(ch if ch == "#" else mp[ch] for ch in row) for row in grid],
           "legend": dict(sorted({mp[ch]: legend.get(ch, "?") for ch in order}.items()))}
    if with_doors:
        doors = []
        for d in lay.get("doors") or []:
            at = d.get("at") or [None, None]
            e = {k: v for k, v in d.items() if k not in ("room", "from", "at")}
            if "via" in d:          # entrance rule (a): the room the entrance counts as entering (a room letter)
                e["via"] = mp.get(d["via"], "?" + str(d["via"]))
            e.update({"room": mp.get(d.get("room"), "?" + str(d.get("room"))), "from": mp.get(d.get("from"), "?" + str(d.get("from"))),
                      "at": [_num(at[0]) if at[0] is not None else None, _num(at[1]) if at[1] is not None else None]})
            doors.append(e)
        doors.sort(key=lambda d: (d["room"], d["from"], str(d["at"]),
                                  json.dumps({k: v for k, v in d.items() if k not in ("room", "from", "at")}, sort_keys=True)))
        out["doors"] = doors
    else:
        out["doors"] = None
    return out


def _ser(norm) -> str:
    return json.dumps(norm, sort_keys=True, separators=(",", ":"))


def canonical_ext(lay: dict, key: str, doors_known: bool) -> dict:
    """archive_lib.canonical with relabel_ext. Returns the stored layout, the symmetry from stored to `lay`'s frame, the
    serialisations and the dz1 hashes (equal to archive_lib's when no door has extra fields)."""
    T = Toolkit.get()
    A = T.A
    W, H, cells = A.key_raster(key)
    grid = lay.get("grid") or []
    if len(grid) != H or any(len(r) != W for r in grid) or A.grid_mask(grid) != cells:
        raise ValueError("canonical_ext: malformed layout")
    best = None
    for s in A.key_symmetries(key):
        L = lay if s == "id" else T.O.transform_layout(dict(lay, doors=lay.get("doors") or []), s, W, H)
        L = dict(L, doors=L.get("doors") or [])
        norm = relabel_ext(L, doors_known)
        cand = (_ser(relabel_ext(L, False)), _ser(norm), s, norm)
        if best is None or cand[:2] < best[:2]:
            best = cand
    return {"cells_ser": best[0], "ser": best[1], "sym_from_stored": best[2], "layout": best[3], "syms": A.key_symmetries(key),
            "hash_dz1": A.sha256_text(f"dz1|{key}|{best[1]}"), "layout_hash": A.sha256_text(f"dz1-cells|{key}|{best[0]}")}


def completed_hash(key: str, drawn_hash: str, ser: str) -> str:
    return hashlib.sha256(f"{HASH_VERSION}|{key}|{drawn_hash}|{ser}".encode("utf-8")).hexdigest()


# ---- the tree, by E12 (vendored) or by the cell-based port -------------------------------------------------------

def _apply_entrance(ctx: dict, lay: dict):
    """doorwall_t04.apply: designer entrance entries (R12) replace the app door when valid; they never reach E12."""
    return Toolkit.get().DW.apply(ctx, lay)


def e12_tree(ctx: dict, lay: dict) -> dict:
    """E12's own check.analyse (vendored, in process) after doorwall_t04.apply. Call only when every room is simple
    (the outline trace can loop at a pinch point). Returns E12's result with the entrance info."""
    T = Toolkit.get()
    sh, lay2, ent = _apply_entrance(ctx, lay)
    res = T.C.analyse(sh, lay2)
    return {"res": res, "entrance": ent, "shape_used": sh, "layout_used": lay2}


def port_tree(ctx: dict, lay: dict) -> dict:
    T = Toolkit.get()
    sh, lay2, ent = _apply_entrance(ctx, lay)
    tr = DI.analyse_tree(T.C, T.rules, T.runs, T.run_mid_m, sh, lay2)
    return {"tree": tr, "entrance": ent, "shape_used": sh, "layout_used": lay2}


def tree_of_e12(res: dict) -> dict | None:
    """{char: (entered_from, door point m)} of a full E12 result, or None when E12 stopped early."""
    rooms = res.get("rooms")
    if not isinstance(rooms, dict):
        return None
    return {c: (r.get("entered_from"), None if r.get("door") is None else [float(r["door"][0]), float(r["door"][1])])
            for c, r in rooms.items()}


def tree_of_port(tr: dict) -> dict | None:
    if tr.get("stage") != "tree":
        return None
    return {c: (r.get("entered_from"), None if r.get("door") is None else [float(r["door"][0]), float(r["door"][1])])
            for c, r in tr["rooms"].items()}


# ---- structure (bit quads, no trace) -----------------------------------------------------------------------------

def structure_ok(lay: dict, W: int, H: int) -> bool:
    from ..evals.measures.topology import room_topology
    by = {}
    grid = lay["grid"]
    for r, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != "#":
                by.setdefault(ch, set()).add((x, H - 1 - r))
    return all(room_topology(cells)["simple"] for cells in by.values())


# ---- doors placed by the checker (legacy doors_by_checker) ---------------------------------------------------------

def _door_key(d: dict) -> tuple:
    at = d.get("at") or [None, None]
    return (d.get("room"), d.get("from"), tuple(None if v is None else float(v) for v in at))


def checker_door_indices(child: dict, parent: dict) -> list[int]:
    """Indices, in stored order, of the doors of `child` (a drawn drawing holding the checker's doors, legacy
    derivation `doors_by_checker`) that its lineage parent (the designer's drawing, same cell map) does not hold: the
    doors the checker placed. The parent's layout is brought into the child's stored frame by the outline symmetry
    that maps its grid and legend onto the child's (the one keeping most doors when several do)."""
    if child["layout_hash"] != parent["layout_hash"]:
        raise ValueError(f"doors_by_checker: {child['hash']} and its parent {parent['hash']} have different cell maps")
    T = Toolkit.get()
    lc = drawn_form(child["layout"])
    lp = drawn_form(parent["layout"])
    best = None
    for t in T.A.key_symmetries(child["outline_key"]):
        L = transform(lp, t, child["W"], child["H"])
        if L["grid"] != lc["grid"] or L["legend"] != lc["legend"]:
            continue
        keys = {_door_key(d) for d in L["doors"]}
        kept = sum(1 for d in lc["doors"] if _door_key(d) in keys)
        if best is None or kept > best[0]:
            best = (kept, keys)
    if best is None:
        raise ValueError(f"doors_by_checker: no outline symmetry maps {parent['hash']} onto {child['hash']}")
    return [k for k, d in enumerate(lc["doors"]) if _door_key(d) not in best[1]]


# ---- classification and completion -------------------------------------------------------------------------------

def _relabel(lay: dict, mp: dict) -> dict:
    def m(v):
        return mp.get(v, v) if isinstance(v, str) and not ENTRANCE_RE.match(v) else v
    return {"grid": ["".join(mp.get(ch, ch) for ch in row) for row in lay["grid"]],
            "legend": {mp.get(k, k): v for k, v in lay["legend"].items()},
            "doors": [dict(d, room=m(d.get("room")), **{"from": m(d.get("from"))}) for d in (lay.get("doors") or [])]}


def entrance_votes(ctx: dict, lay: dict, H: int) -> dict:
    """{room: votes} of E12's entrance vote (check.analyse lines 349 to 354) on a layout in the shape frame."""
    owner = {}
    for r, row in enumerate(lay["grid"]):
        for x, ch in enumerate(row):
            if ch != "#":
                owner[(x, H - 1 - r)] = ch
    v = Counter()
    for (i, j, _sd) in Toolkit.get().C.side_maps(ctx)[1]:
        if (i, j) in owner:
            v[owner[(i, j)]] += 1
    return dict(sorted(v.items()))


def complete(drawing: dict, shape: dict, sym: str, checker_parent: dict | None = None, letters: dict | None = None,
             regime: str = "r11") -> dict:
    """Classify one placement (drawn hash, shape, sym) and build its completed drawing if it needs one.

    `letters` (H008, decisions AR21 and AR23): {canonical letter: letter as checked} of the placement's source (its
    logged layout or release library entry, `stc.archive.letters`). E12 runs on the drawing with these letters, so its
    tie-breaks by letter (the entrance room on a tied vote, the hub an inferred door comes from) are the ones of the
    check; the result is mapped back to the canonical letters. `regime`: `r11` or `entry-a` (`REGIMES`). The entrance
    room is stored in the app entrance entries (`room`); a placement whose entrance vote ties is completed for that
    alone, so no measure breaks a tie.

    `checker_parent`: for a drawn drawing whose stored doors include doors E12's checker placed (legacy derivation
    `doors_by_checker`), the lineage parent (the designer's drawing). The placement is then completed whatever its
    category: the doors the parent holds keep `origin: designed`, the others become `origin: inferred` with version
    `e12-default-doors` (quality `reconstructed`); the category stays the one of the logged doors (the probe's).

    Returns {"category", "subcategory", "needs_completion", "engine", "measured_hash", "measured_sym", "doc" (the
    completed drawing record or None), "n_interior_rooms", "inferred_rooms", "replaced_rooms", "unreached_rooms",
    "entry", "tree" ({char: (entered_from, point_m)} in the shape frame, the inference's own tree), "doors_by_checker"}."""
    T = Toolkit.get()
    out = {"category": None, "subcategory": None, "needs_completion": False, "engine": None, "measured_hash": drawing["hash"],
           "measured_sym": sym, "doc": None, "n_interior_rooms": 0, "inferred_rooms": [], "replaced_rooms": [],
           "designed_rooms_used": [], "unreached_rooms": [], "entry": None, "entry_entered": False, "tree": None,
           "doors_by_checker": None}
    if drawing["malformed"]:
        out["category"] = "malformed"
        return out
    ctx = shape_ctx(shape)
    lay = placed_layout(drawing, sym)
    designed = lay["doors"]
    has_entrance_entries = any(is_entrance(d) for d in designed)
    sound = structure_ok(lay, drawing["W"], drawing["H"])
    # the drawing in the letters as checked (identity when the source letters are the canonical ones)
    mp = {k: v for k, v in (letters or {}).items()}
    if mp and all(k == v for k, v in mp.items()):
        mp = {}
    lay_run = _relabel(lay, mp) if mp else lay
    inv = {v: k for k, v in mp.items()}

    def cf(ch):
        return inv.get(ch, ch) if isinstance(ch, str) else ch
    out.update(letters=dict(sorted(mp.items())) if mp else None, regime=regime)
    with regime_of(regime):
        if sound:
            r = e12_tree(ctx, lay_run)
            res = r["res"]
            if res.get("parse_errors"):
                out["category"] = "parse_error"
                out["parse_errors"] = res["parse_errors"]
                return out
            if not isinstance(res.get("rooms"), dict):
                raise RuntimeError(f"E12 stopped on a placement whose rooms are all simple: {drawing['hash']} {shape['shape_id']} {sym}")
            # E12 does not return which rooms it entered through an explicit door; the port's explicit set is the same code
            p = port_tree(ctx, lay_run)
            if tree_of_port(p["tree"]) != tree_of_e12(res):
                raise RuntimeError(f"port and E12 trees differ: {drawing['hash']} {shape['shape_id']} {sym}")
            tr = p["tree"]
            engine, version = "e12", T.versions["e12"]
            ent = r["entrance"]
        else:
            p = port_tree(ctx, lay_run)
            tr = p["tree"]
            if tr["stage"] != "tree":
                out["category"] = "parse_error"
                out["parse_errors"] = tr.get("errors")
                return out
            engine, version = "cells", T.versions["cells"]
            ent = p["entrance"]
    # back to the canonical letters
    rooms = {cf(c): dict(rr, char=cf(c), entered_from=cf(rr["entered_from"])) for c, rr in tr["rooms"].items()}
    entry, entry_via = cf(tr["entry"]), cf(tr["entry_via"])
    # the regime names the inference only where it acted: entrance rule (a) redirected the entrance (else E12 ran exactly
    # as in the R11 era, and the completion is the r11 one)
    eff = regime if (regime == "entry-a" and entry_via is not None) else "r11"
    version = regime_version(version, eff)
    out["regime"] = eff
    first = entry if entry_via is None else entry_via
    explicit = {cf(c): (cf(v[0]), v[1]) for c, v in tr["explicit"].items()}
    reached = {c for c, rr in rooms.items() if rr["entered_from"] is not None}
    entered = first is not None and rooms[first]["entered_from"] == "entrance"
    votes = entrance_votes(ctx, lay, drawing["H"])
    top = max(votes.values()) if votes else 0
    tie = sum(1 for v in votes.values() if v == top) > 1
    out.update(entrance_votes=votes, entrance_tie=tie)
    # interior rooms: every room except Open kitchen zones and the room the entrance enters (when it enters one: an
    # entrance into a room that is not a hub enters nothing, E12 fails R8 and reaches no room); under entrance rule (a)
    # the living room or studio the zone opens onto is entered through the zone, without a door
    interior = [c for c, rr in rooms.items() if rr["type"] != "Open kitchen" and not (entered and c == first)
                and not (entry_via is not None and c == entry)]
    inferred = sorted(c for c in interior if c in reached and c not in explicit)
    designed_used = sorted(c for c in interior if c in reached and c in explicit)
    designed_rooms = {d.get("room") for d in designed if not is_entrance(d)}
    replaced = sorted(c for c in inferred if c in designed_rooms)
    unreached = sorted(c for c in rooms if c not in reached)
    # completion: some room gets an inferred door, or the drawing's doors were never logged (doors unknown: every door
    # is to be inferred, also when no inference reaches a room; the completion then records the app entrance alone)
    needs_logged = bool(inferred) or not drawing["doors_known"]
    checker_idx = set(checker_door_indices(drawing, checker_parent)) if checker_parent is not None else set()
    designer_entrance_valid = bool(ent and ent.get("valid"))
    # a tied entrance vote is resolved here, in the letters as checked, and stored (AR21): completed for that alone; so
    # is the redirect of entrance rule (a) (the entrance entries name the zone and the room it counts as entering)
    needs = (needs_logged or bool(checker_idx) or (tie and not designer_entrance_valid)
             or (entry_via is not None and not designer_entrance_valid))
    out.update(engine=engine, n_interior_rooms=len(interior), inferred_rooms=inferred, replaced_rooms=replaced,
               designed_rooms_used=designed_used, unreached_rooms=unreached, entry=first, entry_entered=entered,
               tree={c: (rr.get("entered_from"), None if rr.get("door") is None else [float(rr["door"][0]), float(rr["door"][1])])
                     for c, rr in rooms.items()})
    if checker_parent is not None:
        out["doors_by_checker"] = {"parent": checker_parent["hash"], "inference": CHECKER_DOORS_VERSION,
                                   "checker_doors": len(checker_idx), "designed_doors": len(designed) - len(checker_idx),
                                   "quality": "reconstructed"}
    # the category describes the logged doors (the probe of archive_design.md section 5), also for doors_by_checker
    if has_entrance_entries:
        out["category"] = "designer_entrance"
    elif not sound:
        out["category"] = "structure_stage"
    elif needs_logged:
        out["category"] = "needs_inferred"
        if not drawing["doors_known"]:
            out["subcategory"] = "no_logged_doors"
        elif not designed_used:
            out["subcategory"] = "logged_none_designed"
        else:
            out["subcategory"] = "partly_designed"
    elif unreached:
        out["category"] = "designed_unreachable"
    else:
        out["category"] = "all_designed"
    if not needs:
        return out
    # the completed layout (shape frame): designed doors as drawn, inferred doors, the app entrance; the doors the
    # checker placed (doors_by_checker) keep their position and become inferred (stored order = placed order)
    doors = [dict(d, origin="inferred", inference=CHECKER_DOORS_VERSION) if k in checker_idx else dict(d, origin="designed")
             for k, d in enumerate(designed)]
    for c in inferred:
        fr = rooms[c]["entered_from"]
        x, y = rooms[c]["door"]
        e = {"room": c, "from": fr, "at": [_num(x / G), _num(y / G)], "origin": "inferred", "inference": version}
        if c in replaced:
            e["replaces_invalid_designed"] = True
        doors.append(e)
    if not designer_entrance_valid and first is not None:
        DWm = T.DW
        # the sides E12 votes over: the outline sides flagged door (check.side_maps)
        for (i, j, s) in sorted(T.C.side_maps(ctx)[1]):
            mx, my = DWm.side_mid(i, j, s)
            e = {"room": first, "from": "entrance", "at": [_num(mx), _num(my)], "origin": "app"}
            if entry_via is not None:
                e["via"] = entry       # entrance rule (a): the entrance enters the zone and counts as entering this room
                e["inference"] = version
            doors.append(e)
    lay_c = {"grid": lay["grid"], "legend": lay["legend"], "doors": doors}
    can = canonical_ext(lay_c, drawing["outline_key"], True)
    if can["layout_hash"] != drawing["layout_hash"]:
        raise RuntimeError(f"completed layout_hash differs from the drawn one: {drawing['hash']}")
    h = completed_hash(drawing["outline_key"], drawing["hash"], can["ser"])
    origins = Counter(d["origin"] for d in doors)
    completion = {"format": COMPLETION_FORMAT, "inference": version if (inferred or not checker_idx) else CHECKER_DOORS_VERSION,
                  "engine": engine, "door_origins": dict(sorted(origins.items())), "entrance": "designed" if designer_entrance_valid else "app"}
    if checker_parent is not None:
        completion["doors_by_checker"] = dict(out["doors_by_checker"])
        completion["quality"] = {"door_origins": "reconstructed"}
    doc = {"hash": h, "hash_version": HASH_VERSION, "layout_hash": drawing["layout_hash"], "format": drawing["format"],
           "outline_key": drawing["outline_key"], "W": drawing["W"], "H": drawing["H"], "symmetries": can["syms"],
           "apt_type": drawing["apt_type"], "doors_known": True, "malformed": False, "malformed_reason": None,
           "layout": can["layout"], "room_types": drawing["room_types"],
           "completed_from": drawing["hash"], "completion": completion}
    out.update(needs_completion=True, measured_hash=h, measured_sym=can["sym_from_stored"], doc=doc)
    return out


def recompute_completed_hash(doc: dict) -> str:
    """The dz1c hash of a stored completed drawing, from its own fields."""
    lay = drawn_form(doc["layout"])
    can = canonical_ext(lay, doc["outline_key"], True)
    return completed_hash(doc["outline_key"], doc["completed_from"], can["ser"])
