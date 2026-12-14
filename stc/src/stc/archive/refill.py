"""Refilling the archive (T021, decision IN44): the mechanical cures of H200 and the stage of new interiors.

Nothing here writes into `archive/`: a cured or newly designed interior that complies is written to a stage folder
(`scratch/archive_refill/`), one folder per drawing, `<stage>/<shape id>/<dz1 hash>/` with

- `drawing.json`: the format-1 drawing record (`stc.archive.add.drawing_record`; its hash is the dz1 hash, checked
  against `stc.archive.doors.canonical_ext`),
- `plan.json`: the shape id, the symmetry from the stored frame to the plan's frame, the plan as checked and its frame,
- `check.json`: the outcome and the tools' check (valid, target, rules, lines, failures, furniture, rooms, rule set),
- `picture.png`: the plan with its furniture (`stc.floorplan.tools.picture`),
- `provenance.json`: where the drawing comes from (the caller's fields) plus `new_hash` and `sym_from_stored`.

The JSON files are written sorted and compact, UTF-8, with a final newline, so the same input gives the same bytes.

The two mechanical cures (H200): `stc.archive.snap.convert_old_doors` (the old door form) and `swap_labels` here (BEDL
fails: the largest children's room named by the failure and the bedroom it names swap their types)."""
from __future__ import annotations

import json
import re
from pathlib import Path

STAGE_FILES = ("drawing.json", "plan.json", "check.json", "picture.png", "provenance.json")
CHECK_FIELDS = ("valid", "target", "rules", "lines", "failures", "furniture", "rooms", "ruleset")


def dump_bytes(obj) -> bytes:
    return (json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")


# ------------------------------------------------------------------------------------------------------- judge ---

def judge(brief: dict, plan: dict, files: dict, furniture_set: str | None = None) -> tuple[dict, dict, dict]:
    """The plan judged by the tools against the design files `files` (`stc.floorplan.designfiles.load`): (res, run,
    check). `res`: outcome (`complies`: valid, at the target and no covered criterion line not met; `fails`;
    `unreadable`: no verdict, the brief does not fit, the plan is malformed or does not parse, with `reason`), valid,
    target, failed (the covered criterion lines not met, {id, why}), rules_failed, failures, furniture, rooms, ruleset.
    `furniture_set` (H204): the Furnisher's library, default the set in use (`tools.furniture_set_in_use`); the rule set
    of `res` names a set other than `pinned`."""
    from stc.floorplan import tools as T
    run = T.run_measure(brief, plan, files=files, furniture_set=furniture_set)
    c = T.check_plan(brief, plan, files, run=run)
    crit = [x for x in c["lines"] if x["file"] == "criteria"]
    failed = [{"id": x["id"], "why": x["why"]} for x in crit if x["covered"] and x["verdict"] == "not met"]
    meas = run.get("meas") or {}
    res = {"valid": c["valid"], "target": c["target"], "failed": failed,
           "rules_failed": sorted(k for k, v in (c.get("rules") or {}).items() if v == "fail"),
           "failures": c.get("failures"), "furniture": c.get("furniture"), "rooms": c.get("rooms"), "ruleset": c.get("ruleset")}
    if c["valid"] is None or c.get("brief_fit") or c.get("plan_problems") or meas.get("parse_errors"):
        why = c.get("brief_fit") or c.get("plan_problems") or meas.get("parse_errors") or ["the checker gave no verdict"]
        res.update(outcome="unreadable", reason="; ".join(map(str, why))[:400])
    elif c["valid"] and c["target"] and not failed:
        res["outcome"] = "complies"
    else:
        res["outcome"] = "fails"
    return res, run, c


# -------------------------------------------------------------------------------------------------- label swap ---

BEDL_RE = re.compile(r"FAIL BEDL .*?'([^']+)' \(([\d.]+) m²\) is larger than the .*?'([^']+)' \(([\d.]+) m²\)")


def swap_labels(plan: dict, res: dict) -> tuple[dict | None, dict | str]:
    """The label swap (H200): from the BEDL failure lines of `res` (`judge`), the children's room with the largest area
    and the bedroom its line names swap their types. Returns (the new plan, {children_to_bedroom, bedroom_to_children,
    areas_m2}) or (None, why not)."""
    hits = [BEDL_RE.search(x) for x in res.get("failures") or [] if x.startswith("FAIL BEDL")]
    hits = [h for h in hits if h]
    if not hits:
        return None, "no BEDL failure line to read the rooms from"
    k = max(hits, key=lambda h: (float(h.group(2)), h.group(1)))
    kid, bed = k.group(1), k.group(3)
    lg = dict(plan["legend"])
    if lg.get(kid) != "Children" or lg.get(bed) != "Bedroom":
        return None, f"the rooms named ({kid}: {lg.get(kid)}, {bed}: {lg.get(bed)}) are not a children's room and a bedroom"
    lg[kid], lg[bed] = "Bedroom", "Children"
    return dict(plan, legend=lg), {"children_to_bedroom": kid, "bedroom_to_children": bed, "areas_m2": [float(k.group(2)), float(k.group(4))]}


# -------------------------------------------------------------------------------------------------- key frame ---

def to_key_frame(plan: dict, outline_key: str) -> tuple[dict, str]:
    """The plan mirrored into the frame of its outline key (the frame the drawing record stores), and the mirror used
    (`id`, `mx`, `my`, `mxy`; the first that makes the grid's cells the key's raster). Raises ValueError when none does
    (the plan does not draw this outline, or it is rotated against the key). A plan of format 2 keeps its room lines and
    free walls, mirrored with the grid (`stc.archive.placed.mirrored`, H233)."""
    from stc.archive import placed as PL
    from stc.archive.doors import Toolkit
    T = Toolkit.get()
    W, H, cells = T.A.key_raster(outline_key)
    grid = plan.get("grid") or []
    if len(grid) == H and all(len(r) == W for r in grid):
        for s in ("id", "mx", "my", "mxy"):
            L = plan if s == "id" else T.O.transform_layout(dict(plan, doors=plan.get("doors") or []), s, W, H)
            if T.A.grid_mask(L["grid"]) == cells:
                return PL.mirrored(plan, s, W, H), s
    raise ValueError(f"the plan's grid ({len(grid)} rows) is not the raster of the outline key {outline_key} under a mirror")


# ------------------------------------------------------------------------------------------------------- stage ---

def _doors(plan: dict) -> list[dict]:
    return [{"room": d["room"], "from": d["from"], "at": d["at"]} for d in plan.get("doors") or []]


def staged_record(plan: dict, outline_key: str, apt_type: str) -> tuple[dict, dict]:
    """(the drawing record, `canonical_ext`) of a plan in the outline key's frame; raises when the two dz1 hashes differ."""
    from stc.archive import add as ADD
    from stc.archive import doors as D
    rec = ADD.drawing_record({"outline_key": outline_key, "grid": plan["grid"], "legend": plan["legend"], "doors": _doors(plan),
                              "apt_type": apt_type})
    ce = D.canonical_ext({"grid": plan["grid"], "legend": plan["legend"], "doors": _doors(plan)}, outline_key, True)
    if ce["hash_dz1"] != rec["hash"]:
        raise RuntimeError("stage: the two canonical forms disagree")
    return rec, ce


def write_stage(stage: Path, shape_id: str, brief: dict, plan: dict, outline_key: str, apt_type: str, res: dict, run: dict,
                c: dict, provenance: dict, title: str, frame: str = "the outline key's frame as placed on the shape (as checked)") -> tuple[Path, str]:
    """Write one staged drawing (module docstring) and return (its folder, its hash). `plan` is in the outline key's
    frame (`to_key_frame`), `res`, `run`, `c` its `judge`; `provenance` the caller's fields."""
    from stc.floorplan import tools as T
    rec, ce = staged_record(plan, outline_key, apt_type)
    d = Path(stage) / shape_id / rec["hash"]
    d.mkdir(parents=True, exist_ok=True)
    (d / "drawing.json").write_bytes(dump_bytes(rec))
    (d / "plan.json").write_bytes(dump_bytes({"shape_id": shape_id, "sym": ce["sym_from_stored"], "plan": plan, "frame": frame}))
    (d / "check.json").write_bytes(dump_bytes(dict({"outcome": res["outcome"]}, **{k: c.get(k) for k in CHECK_FIELDS})))
    T.picture(brief, plan, d / "picture.png", run=run, title=title)
    (d / "provenance.json").write_bytes(dump_bytes(dict(provenance, new_hash=rec["hash"], sym_from_stored=ce["sym_from_stored"])))
    return d, rec["hash"]


JUDGED_FILE = "judged.json"


def write_judged(folder: Path, furniture_set: str, ruleset: str | None, outcome: str, score=None, by: str = "", at: str | None = None) -> Path:
    """The record beside a staged drawing that says under which furniture set and rule set it was judged last (H207):
    `<folder>/judged.json` {furniture_set, ruleset, outcome, furniture_score, by, at}, rewritten at every judgement. Not one
    of `STAGE_FILES`: a stage folder without it was judged when it was staged (`provenance.json` names the rule set)."""
    import datetime
    p = Path(folder) / JUDGED_FILE
    p.write_bytes(dump_bytes({"furniture_set": furniture_set, "ruleset": ruleset, "outcome": outcome, "furniture_score": score, "by": by,
                              "at": at or datetime.datetime.now().isoformat(timespec="seconds")}))
    return p


def staged(stage: Path) -> dict[str, list[str]]:
    """{shape id: [hash, ...]} of the complete stage folders under `stage` (every file of `STAGE_FILES` present)."""
    out = {}
    stage = Path(stage)
    if not stage.is_dir():
        return out
    for sd in sorted(p for p in stage.iterdir() if p.is_dir()):
        hs = [h.name for h in sorted(sd.iterdir()) if h.is_dir() and all((h / f).is_file() for f in STAGE_FILES)]
        if hs:
            out[sd.name] = hs
    return out


# -------------------------------------------------------------------------------------------- the work list (H201) ---
# The batch of new designs (tools/refill/batch.py) works on the pairs of outline and apartment type of H200's
# `to_design.json` (H174's pairs within the 80 % cut, most frequent first). A pair occurs with several facade and entrance
# variants (H174 shapes); a pair is designed on its most frequent variant (most apartments, then the smallest shape id).

def pair_slug(p: dict) -> str:
    return f"r{int(p['rank']):04d}-{p['type']}"


def load_pairs(to_design: Path) -> list[dict]:
    """The pairs of `to_design.json`, most frequent first (occurrences, then rank). A list made on the remaining floors
    (H214, IN55: rows with `occurrences_kept`) is ordered by the apartments there."""
    d = json.loads(Path(to_design).read_text(encoding="utf-8"))
    occ = lambda p: int(p["occurrences_kept"]) if p.get("occurrences_kept") is not None else int(p["occurrences"])
    return sorted(d["pairs"], key=lambda p: (-occ(p), int(p["rank"])))


def list_set(to_design: Path) -> str:
    """The furniture set a work list was counted under: its head's `furniture_set`; H200's list (no such field) was
    counted under `pinned`."""
    return json.loads(Path(to_design).read_text(encoding="utf-8")).get("furniture_set") or LEGACY_SET


def to_design_of(home: Path, furniture_set: str) -> Path:
    """The work list of a furniture set (H207): `<home>/scratch/archive_refill/to_design.<set>.json` when it exists, else
    H200's `<home>/scratch/H200/to_design.json` (counted under `pinned`)."""
    p = Path(home) / "scratch" / "archive_refill" / f"to_design.{furniture_set}.json"
    return p if p.is_file() else Path(home) / "scratch" / "H200" / "to_design.json"


def unfit_of(unfit: dict | None, furniture_set: str) -> dict:
    """{"impossible": {pair: row}, "hard": {pair: row}} of an unfit list (`unfit_shapes.json`, H206) made under
    `furniture_set`; empty when the list is absent or made under another set (its `furniture_set`, `pinned` when absent)."""
    out = {"impossible": {}, "hard": {}}
    if not unfit or (unfit.get("furniture_set") or LEGACY_SET) != furniture_set:
        return out
    for k in out:
        for r in unfit.get(k) or []:
            prev = out[k].get(r["pair"])
            if prev is None:
                out[k][r["pair"]] = r
            else:       # H216: several rows of one pair (rows added for further arrangements): one row, the shape ids of all
                ids = list(prev.get("shape_ids") or []) + [s for s in r.get("shape_ids") or [] if s not in (prev.get("shape_ids") or [])]
                out[k][r["pair"]] = dict(prev, shape_ids=ids, merged_rows=int(prev.get("merged_rows", 1)) + 1)
    return out


def variants_by_pair(shapes: list[dict]) -> dict[tuple, list[dict]]:
    """{(outline key, type): H174 shapes of that pair, most frequent first}."""
    out = {}
    for s in shapes:
        out.setdefault((s["outline_key"], s["type"]), []).append(s)
    for v in out.values():
        v.sort(key=lambda s: (-int(s["n_apartments"]), s["shape_id"]))
    return out


def chosen_variant(p: dict, by_pair: dict, kept: dict | None = None, impossible=()) -> dict:
    """The variant a pair is designed on: {shape_id, n_apartments, share (of the pair's apartments), n_variants, depths,
    edge_summary, basis}.

    Without `kept`: the most frequent variant over all floors (`basis` "all floors", the rule of H201). With `kept`
    (H214, IN53, IN55: {shape id: [apartments on all floors, on the remaining floors]}, the `shapes` of
    `tools/refill/kept_floors.py`): the variant with the most apartments on the floors that remain when the divisions with
    a proven-impossible arrangement are discarded, never one of `impossible` (shape ids); ties by the apartments on all
    floors, then the smallest shape id; `share` and `n_apartments_kept` count on the remaining floors (`basis` "remaining
    floors"). When every variant of the pair is in `impossible`, the rule without `kept` (the pair is proven unfit)."""
    vs = by_pair.get((p["outline_key"], p["type"])) or []
    if not vs:
        raise KeyError(f"no H174 shape for the pair {p['pair']}")
    imp = set(impossible or ())
    cand = [x for x in vs if x["shape_id"] not in imp] if kept is not None else []
    if cand:
        kn = lambda x: int((kept.get(x["shape_id"]) or [0, 0])[1])
        s = sorted(cand, key=lambda x: (-kn(x), -int(x["n_apartments"]), x["shape_id"]))[0]
        tot = sum(kn(x) for x in vs)
        return {"shape_id": s["shape_id"], "n_apartments": s["n_apartments"], "n_apartments_kept": kn(s),
                "share": round(kn(s) / tot, 4) if tot else None, "n_variants": len(vs), "depths": s.get("depths"),
                "edge_summary": s.get("edge_summary"), "basis": "remaining floors"}
    s = vs[0]
    tot = sum(int(x["n_apartments"]) for x in vs)
    return {"shape_id": s["shape_id"], "n_apartments": s["n_apartments"], "share": round(s["n_apartments"] / tot, 4) if tot else None,
            "n_variants": len(vs), "depths": s.get("depths"), "edge_summary": s.get("edge_summary"), "basis": "all floors"}


def designed_folders_by_pair(stage_designed: Path, shape_pair: dict[str, str], provenance: bool = False) -> dict[str, list[Path]]:
    """{pair: [staged folders]} of the designed stage (`<stage>/designed/<shape id>/<hash>/`), by `shape_pair`
    ({shape id: pair}). With `provenance` (H234: a catalogue other than the one the stage was designed from), a shape id
    that `shape_pair` does not hold counts for the pair its staged interiors' `provenance.json` names; else it is left out."""
    out = {}
    for sid, hs in staged(stage_designed).items():
        pr = shape_pair.get(sid)
        if pr is None and provenance:
            prs = {json.loads((Path(stage_designed) / sid / h / "provenance.json").read_text(encoding="utf-8")).get("pair") for h in hs}
            if len(prs) != 1 or None in prs:
                raise ValueError(f"the staged interiors of {sid[:12]} name no single pair in their provenance: {sorted(map(str, prs))}")
            pr = prs.pop()
        if pr is not None:
            out.setdefault(pr, []).extend(Path(stage_designed) / sid / h for h in hs)
    return out


def designed_by_pair(stage_designed: Path, shape_pair: dict[str, str], provenance: bool = False) -> dict[str, list[str]]:
    """{pair: [staged hashes]} of the designed stage (`designed_folders_by_pair`, the folder names)."""
    return {pr: [d.name for d in ds] for pr, ds in designed_folders_by_pair(stage_designed, shape_pair, provenance).items()}


def count_by_drawing(p: dict, designed: dict[str, list[str]]) -> int:
    """The count of a pair before H242, kept for comparison: its complying archive interiors counted once per drawing
    (H211; a list of H242 keeps that number as `complying_now_by_drawing`) plus its staged designed interiors."""
    now = p["complying_now_by_drawing"] if p.get("complying_now_by_drawing") is not None else p["complying_now"]
    return int(now) + len(designed.get(p["pair"], []))


def work_list(pairs: list[dict], designed: dict[str, list[str]], target: int = 2, types=None, limit: int | None = None,
              in_80_only: bool = True, count=None) -> list[dict]:
    """The pairs still short of `target` complying interiors, most frequent first: [{pair (the to_design row), have,
    need (new interiors still to make)}]. `have` is `count(row)` (H242: the batch gives the number of mutually different
    accepted interiors, `count_distinct`); without `count`, the count before H242 (`count_by_drawing`).
    A row with `in_80` false (with `in_80_only`) or with `left_out` (H214: kept in the list, left out with its reason) is
    never on it.
    `types` filters by apartment type, `limit` takes the first N."""
    out = []
    for p in pairs:
        if in_80_only and not p.get("in_80", True):
            continue
        if p.get("left_out"):        # H214: a row the list keeps but leaves out (IN55), with its reason
            continue
        if types and p["type"] not in types:
            continue
        have = int(count(p)) if count is not None else count_by_drawing(p, designed)
        if have >= target:
            continue
        out.append({"pair": p, "have": have, "need": target - have})
        if limit is not None and len(out) >= limit:
            break
    return out


# ------------------------------------------------------------------------------------------ different designs ---
# "Different" is the measure the designer's alternative mode prints and the archive's alternatives use
# (`stc.evals.rankings.distinct`, interior_alternatives): the share of cells with the same room type, under the
# outline's symmetries, below 0.85; the same drawing (equal dz1 hash) is never different. Since H241 the room types are
# read as the check reads them (`judged_labels`); `rankings.type_labels` (the archive's alternatives) is unchanged.

DISTINCT_BELOW = 0.85
# H241: the labels compared are the room types as the check reads them, not as the plan writes them. H240 found that an
# open kitchen written `Kitchen` with its shared sides drawn as room lines (the same plan after `stc.plan2.lift`) counted
# as a different second interior (r0003-1r 0.8095, r0041-1r 0.7857). The share of cells and the threshold are unchanged.
AGREEMENT_READS = "judged types (H241): lifted, a Kitchen open or closed by the check's open kitchen kind"


def judged_labels(plan: dict, W: int, H: int) -> str:
    """The room-type label of every cell (`stc.evals.rankings.CODE`, index y * W + x, '.' outside) as the check reads
    the plan (H241): the plan lifted (`stc.plan2.lift`: an `Open kitchen` is a `Kitchen` with room lines toward its Living
    room or Studio), then every Kitchen read as the check reads it (`stc.evals.measures.plan2.measure`, `kitchen_kind`):
    open (label O) when its longest straight room line toward a Living room or Studio is at least the open kitchen's
    number (`rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS`), else closed (label K); every other room by its type. So the
    room letters, format 1 against format 2 and free-standing walls do not enter, and `Open kitchen` and a Kitchen with
    room lines read alike."""
    from stc import plan2 as P
    from stc.archive.doors import Toolkit
    from stc.evals import rankings as K
    from stc.evals.measures import plan2 as M2
    T = Toolkit.get()
    lp = P.lift({k: v for k, v in plan.items() if k in ("grid", "legend", "doors", "open", "walls")})
    m = P.read(lp)
    present = {ch for row in m.grid for ch in row if ch != P.OUT}
    typ = {c: t for c, t in m.legend.items() if c in present}
    runs = M2._pair_runs(m, T, lambda s: s in m.open)
    code = {c: K.CODE[t] for c, t in typ.items()}
    for c, t in typ.items():
        if t != "Kitchen":
            continue
        longest = 0
        for (a, b), rs in runs.items():
            if c in (a, b):
                o = b if a == c else a
                if typ.get(o) in M2.LIVING:
                    longest = max(longest, M2._run_len(M2._longest(rs)))
        code[c] = K.CODE["Open kitchen"] if longest >= T.rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS else K.CODE["Kitchen"]
    out = ["."] * (W * H)
    for r, row in enumerate(m.grid):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != P.OUT:
                out[y * W + x] = code[ch]
    return "".join(out)


def agreement_in(W: int, H: int, cells: set, a: dict, b: dict) -> float:
    """`agreement` on a frame given by its size and cells (the outline key's raster, for plans in the key frame)."""
    from stc.evals import rankings as K
    la = judged_labels(a, W, H)
    syms = K.outline_symmetries(la, W, H, cells)
    return K.distinct(la, judged_labels(b, W, H), W, H, threshold=DISTINCT_BELOW, syms=syms)[1]


def agreement(brief: dict, a: dict, b: dict) -> float:
    """The cell agreement of two plans of one brief (same frame), the maximum over the outline's symmetries: the share
    of the apartment's cells with the same room type as the check reads it (`judged_labels`, H241)."""
    from stc.floorplan import brief as BR
    W, H, cells = BR.cells_of(brief)
    return agreement_in(W, H, cells, a, b)


def differs(brief: dict, plan: dict, plan_hash: str, others: list[tuple[str, dict]]) -> dict:
    """Whether `plan` differs from every one of `others` ([(hash, plan in the same frame)]): {distinct, agreements
    [{with, agreement, same_drawing}], max_agreement}."""
    ags = []
    for h, o in others:
        same = h == plan_hash
        ags.append({"with": h, "agreement": 1.0 if same else round(agreement(brief, plan, o), 6), "same_drawing": same})
    mx = max((a["agreement"] for a in ags), default=None)
    return {"distinct": all(not a["same_drawing"] and a["agreement"] < DISTINCT_BELOW - 1e-12 for a in ags), "agreements": ags,
            "max_agreement": mx, "threshold": DISTINCT_BELOW}


# ------------------------------------------------------------------------------------- the count of a pair (H242) ---
# H241 found two faults: the batch compared a new interior with the pair's archive interiors by hash only (they carried no
# plan), and the list counted the archive's interiors once per drawing, so two drawings that differ only by their doors
# counted as two interiors. Since H242 the target "two accepted interiors per pair" means two that differ by the batch's
# rule (`DISTINCT_BELOW` on `judged_labels`): a pair's count is the largest set of its accepted interiors (archive, cured,
# designed) that differ from each other, and a new interior is compared with every accepted interior of the pair.
# Every plan is compared in the outline key's frame (the frame the stage and the archive store). The reuse search places an
# archive interior on another arrangement of the same outline by `reuse.place_on` under `id`, which keeps its grid, legend
# and room lines and sets only its entrance doors; the labels compared do not read doors, so the placed interior compares
# exactly as the stored one (`scratch/H242` checks this on every archive interior of the list). An accepted interior
# without a plan (a list without `interior_plans`) cannot be compared: it counts as different from every other and is
# named in `not_comparable`.

COUNT_RULE = ("H242: the largest set of the pair's accepted interiors (archive, cured, designed) that differ from each other "
              f"(cell agreement of the judged room types below {DISTINCT_BELOW}, not the same drawing); ties: archive first, then cured, "
              "then designed, each in its order (the list's order, then the run order)")


def key_frame(outline_key: str) -> tuple[int, int, set]:
    """(W, H, cells) of the outline key's raster (the frame of the stage's and the archive's plans)."""
    from stc.archive.doors import Toolkit
    W, H, cells = Toolkit.get().A.key_raster(outline_key)
    return W, H, set(map(tuple, cells))


def agreement_key(outline_key: str, a: dict, b: dict) -> float:
    """`agreement` of two plans in the outline key's frame."""
    W, H, cells = key_frame(outline_key)
    return agreement_in(W, H, cells, a, b)


def differs_key(outline_key: str, plan: dict, plan_hash: str, others: list[tuple[str, dict | None]]) -> dict:
    """`differs` in the outline key's frame against every accepted interior of the pair (H242): `others` [(hash, plan in
    the key frame or None)]; one without a plan is compared by its hash only (the same drawing is never different) and is
    named in `not_comparable`."""
    from stc.evals import rankings as K
    W, H, cells = key_frame(outline_key)
    la = judged_labels(plan, W, H)
    syms = K.outline_symmetries(la, W, H, cells)
    ags, nc = [], []
    for h, o in others:
        same = h == plan_hash
        if o is None and not same:
            nc.append(h)
            continue
        ags.append({"with": h, "agreement": 1.0 if same else round(K.agreement(la, judged_labels(o, W, H), W, H, syms), 6), "same_drawing": same})
    mx = max((a["agreement"] for a in ags), default=None)
    return {"distinct": all(not a["same_drawing"] and a["agreement"] < DISTINCT_BELOW - 1e-12 for a in ags), "agreements": ags,
            "max_agreement": mx, "threshold": DISTINCT_BELOW, "not_comparable": nc, "frame": "outline key", "compared_with": "every accepted interior of the pair (H242)"}


def _largest_independent(n: int, conflict: list[set]) -> list[int]:
    """The largest set of indices 0..n-1 with no two in conflict; of several, the first in the order that prefers the lower
    index (include before exclude, a larger set replaces only a strictly smaller one)."""
    best: list[int] = []

    def go(i: int, cur: list[int], banned: set) -> None:
        nonlocal best
        free = sum(1 for j in range(i, n) if j not in banned)
        if len(cur) + free <= len(best):
            return
        if i == n:
            best = list(cur)
            return
        if i not in banned:
            cur.append(i)
            go(i + 1, cur, banned | conflict[i])
            cur.pop()
        go(i + 1, cur, banned)
    go(0, [], set())
    return best


def count_distinct(outline_key: str, members: list[tuple[str, dict | None]], labels: dict | None = None) -> dict:
    """The count of a pair (H242, `COUNT_RULE`): `members` [(id, plan in the outline key's frame or None)] in the order of
    preference (archive, cured, designed; each in its order). Returns {count, kept [ids], repeats {id: {of, agreement}}
    (an interior left out and the kept one it repeats most), not_comparable [ids without a plan], agreements [[a, b, x]]}.
    The same id twice counts once. `labels` caches the judged labels per id."""
    from stc.evals import rankings as K
    seen, ms = set(), []
    for h, pl in members:
        if h not in seen:
            seen.add(h)
            ms.append((h, pl))
    W, H, cells = key_frame(outline_key)
    lab = labels if labels is not None else {}
    for h, pl in ms:
        if pl is not None and h not in lab:
            lab[h] = judged_labels(pl, W, H)
    syms = K.outline_symmetries("." * (W * H), W, H, cells)
    n = len(ms)
    conflict = [set() for _ in range(n)]
    ags = {}
    for i in range(n):
        for j in range(i + 1, n):
            if ms[i][1] is None or ms[j][1] is None:
                continue
            x = round(K.agreement(lab[ms[i][0]], lab[ms[j][0]], W, H, syms), 6)
            ags[(i, j)] = ags[(j, i)] = x
            if x >= DISTINCT_BELOW - 1e-12:
                conflict[i].add(j)
                conflict[j].add(i)
    kept = _largest_independent(n, conflict)
    ks = set(kept)
    rep = {}
    for i in range(n):
        if i in ks:
            continue
        j = max((k for k in kept if k in conflict[i]), key=lambda k: (ags[(i, k)], -k))
        rep[ms[i][0]] = {"of": ms[j][0], "agreement": ags[(i, j)]}
    return {"count": len(kept), "kept": [ms[i][0] for i in kept], "repeats": rep,
            "not_comparable": [h for h, pl in ms if pl is None], "rule": COUNT_RULE,
            "agreements": [[ms[i][0], ms[j][0], ags[(i, j)]] for i in range(n) for j in range(i + 1, n) if (i, j) in ags]}


# ------------------------------------------------------------------------------------------------- resume ---
# A pair's runs live in `<stage>/runs/<pair slug>/i<k>a<a>/` (interior k of the pair's need, attempt a). The batch writes
# `refill.json` into a run folder when it has judged the run: outcome `staged` (target reached, different, staged),
# `not_complying` (no plan, or the plan misses the target; kept under `<stage>/not_complying/`), `not_distinct` (complies
# but repeats a design of the pair), or `usage_stop` (a rate or usage limit; not an attempt, run again on relaunch).

ATTEMPT_OUTCOMES = ("staged", "not_complying", "not_distinct")
# The furniture set of a run record without the field: batch 1 (H201, code 9f03564d) knew only the pinned Furnisher.
LEGACY_SET = "pinned"
# A run that missed under one furniture set and was staged later under another (H207: the kept misses judged again):
# `<run>/staged_later.json` {hash, stage, furniture_set, ruleset, by, at} beside the run's own refill.json, which stays as
# the batch wrote it; `attempts_of` then reads the run as staged (`outcome_at_run` keeps the miss).
# H211: a staged interior that a later rule set no longer accepts (its stage folder moved to `<stage>/not_complying/`)
# gets `withdrawn` {furniture_set, ruleset, why, moved_to, by, at} in that file (written for a run the batch staged
# itself too); `attempts_of` then reads the run as a miss (`not_complying`) under the withdrawing furniture set.
LATER_FILE = "staged_later.json"


def run_name(k: int, a: int) -> str:
    return f"i{k}a{a}"


def set_of(rec: dict) -> str:
    """The furniture set a run was designed and judged under (`furniture_set` of its record, `LEGACY_SET` without it)."""
    return rec.get("furniture_set") or LEGACY_SET


def attempts_of(pair_dir: Path) -> dict[int, list[dict]]:
    """{interior k: [refill.json of each judged attempt, in order]} of a pair folder (usage stops left out), every
    furniture set's attempts (`set_of` tells them apart)."""
    out = {}
    pair_dir = Path(pair_dir)
    if not pair_dir.is_dir():
        return out
    for d in sorted(pair_dir.iterdir()):
        m = re.fullmatch(r"i(\d+)a(\d+)", d.name)
        if not m or not (d / "refill.json").is_file():
            continue
        r = json.loads((d / "refill.json").read_text(encoding="utf-8"))
        if r.get("outcome") in ATTEMPT_OUTCOMES and (d / LATER_FILE).is_file():
            later = json.loads((d / LATER_FILE).read_text(encoding="utf-8"))
            wd = later.get("withdrawn")
            if wd:      # H211: staged, then withdrawn under a later rule set: a miss under the set that withdrew it
                r = dict(r, outcome="not_complying", outcome_at_run=r["outcome"], furniture_set=wd.get("furniture_set") or set_of(r),
                         ruleset=wd.get("ruleset", r.get("ruleset")), staged_later=later)
            else:
                r = dict(r, outcome="staged", outcome_at_run=r["outcome"], staged_later=later)
        if r.get("outcome") in ATTEMPT_OUTCOMES:
            out.setdefault(int(m.group(1)), []).append(dict(r, run=d.name, k=int(m.group(1)), a=int(m.group(2))))
    for v in out.values():
        v.sort(key=lambda r: r["a"])
    return out


def staged_hash(r: dict) -> str | None:
    """The hash of the interior an attempt staged (`attempts_of`'s record: its own, or the later staging's)."""
    return (r.get("staged_later") or {}).get("hash") or r.get("hash")


def counted_attempts(att: dict[int, list[dict]], uncounted=()) -> dict[int, list[dict]]:
    """`attempts_of` with every staged attempt whose interior does not count for the pair (H242: `uncounted`, the hashes
    `count_distinct` leaves out as repeats) read as `not_distinct` (`outcome_at_run` keeps `staged`)."""
    un = set(uncounted or ())
    if not un:
        return att
    return {k: [dict(r, outcome="not_distinct", outcome_at_run=r.get("outcome_at_run", r["outcome"]),
                     why="staged, but repeats an accepted interior of the pair (H242 count)")
                if r["outcome"] == "staged" and staged_hash(r) in un else r for r in rs] for k, rs in att.items()}


def next_run(pair_dir: Path, need_total: int, retries: int = 1, furniture_set: str | None = None, uncounted=()) -> dict:
    """What the pair needs next: {do: "run", k, a, run} (the next attempt; with `furniture_set` also `n`, its number under
    that set, 1 = the first attempt), {do: "covered"} (every interior staged) or {do: "open", k, why} (interior k missed the target in
    1 + `retries` attempts: the pair is left open and listed). `need_total`: the new interiors the pair needs in all (staged
    ones included). The folder's attempt number `a` skips every folder name already taken (an aborted or usage-stopped run
    keeps its folder).

    New set, new attempts (H207): with `furniture_set`, only the misses under that set count against the 1 + `retries`
    attempts (a run's set: `set_of`, batch 1's records are `pinned`), so a pair left open under one set gets new runs under
    the next; a staged interior counts under every set (the stage is judged again under the set in force, `judged.json`).
    Without `furniture_set` every attempt counts (the behaviour of before).

    H242: `uncounted` (hashes): a staged attempt whose interior repeats an accepted one of the pair is a `not_distinct`
    attempt (`counted_attempts`)."""
    att = counted_attempts(attempts_of(pair_dir), uncounted)
    for k in range(1, need_total + 1):
        rs = att.get(k, [])
        if any(r["outcome"] == "staged" for r in rs):
            continue
        mine = rs if furniture_set is None else [r for r in rs if set_of(r) == furniture_set]
        if len(mine) >= 1 + retries:
            return {"do": "open", "k": k, "why": "; ".join(f"{r['run']}: {r['outcome']}" for r in mine)
                    + (f" (under {furniture_set})" if furniture_set else "")}
        a = 1
        while (Path(pair_dir) / run_name(k, a)).exists() and (Path(pair_dir) / run_name(k, a) / "refill.json").is_file():
            a += 1
        if furniture_set is None:
            return {"do": "run", "k": k, "a": a, "run": run_name(k, a)}
        return {"do": "run", "k": k, "a": a, "n": len(mine) + 1, "run": run_name(k, a)}
    return {"do": "covered"}
