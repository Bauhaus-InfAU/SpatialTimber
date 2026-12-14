"""Designs of studio projects added to the archive, and approvals (ARCHIVE.md sections 2 and 3; decisions AR34,
AR35, AR36).

- `drawing_hash(brief, plan)`: the archive identity of a plan (`dz1` hash in the canonical frame of the apartment's
  outline key, the symmetry `sym` that maps the stored drawing onto the plan as drawn, the `sh1` shape id of the brief
  the plan was checked on) and the problems that keep it out of the archive.
- `precheck(home, items)`: read only; per design `new`, `exact` (the drawing is in the archive: only an occurrence is
  written), `near` (85 % or more of its cells have the type of an existing drawn original with the same outline, or of
  an earlier new design of the same card) or `refused`, with the look-alikes.
- `add_designs(home, items, near_ok, confirmed_at)`: the append of section 3.2, design by design: the shape (step 1), the
  blobs (2), the drawing and its occurrence through `stc.archive.add` (3), the `near_duplicate_of` lineage line when
  The architect ticked it (4), the approval verdict when the design's project approval is in force (5), the occurred placement
  measured into the committed archive (6). Every write is keyed or content-addressed, so a second run with the same
  inputs writes nothing; no clock is read (the times come from the items and `confirmed_at`).
- Plans with open pieces of wall or free-standing walls (drawing format 2, docs/open_walls.md) are added as the archive
  import writes them (decision IN90, H324; `refill_import.drawing_record`, `placed`, `recompute_hash`, `_add`): format 2,
  hash `dz2`, `layout` with `open` and `walls`, the symmetry checked by placing the stored drawing with the lists mirrored;
  no placement is measured for them (the archive's measure code reads format 1 only, P5), their facts are the floorplan
  tools'. The look-alike search compares room types cell by cell, so it reads both formats. A format-1 plan is written
  byte for byte as before. The occurrence records the effective rule set the design's check was judged by
  (`design_ruleset`: the model's rule set with the ticks of the job's criteria, or the older set an older check names).
- `approve`, `withdraw`, `approvals`: the archive's approval verdicts (`kind` `approved`, `level` `drawing`; a withdrawal
  is a `withdraws` line), written only by the server on the architect's click (AR35).

Every write goes through `stc.archive.store` under the archive lock: files are written once, table lines are appended
only for new keys; nothing in the archive is changed or removed. AR36: the libraries of B30-3S and A40-3S never offer a
drawing all of whose occurrences come from studio projects (`is_studio_occurrence`, read by `stc.evals.library`).
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from .. import plan2 as P2
from . import add as ADD
from . import provenance as P
from .store import Store, canonical_bytes, sha256_bytes

THRESHOLD = 0.85                 # near duplicate: cell agreement at least this (rankings.distinct, the library's)
TOL = 1e-12
ROOT = "studio-next"             # the `root` of verdict sources and the brief id prefix (archive data: the studio's
                                 # name before rebuild R7, kept)
SHAPE_ROOT = "studio-next project"
APPROVED = "approved"
WITHDRAWS = "withdraws"
NEAR = "near_duplicate_of"
VERDICTS = "tables/verdicts.jsonl"
LINEAGE = "tables/lineage.jsonl"
MEASURE_RUN_KIND = "studio_add"
BLOB_FORMAT = "studio-next-blob@1"
STATUSES = ("new", "exact", "near", "refused")
CODE = {"Living room": "L", "Studio": "S", "Bedroom": "B", "Children": "C", "Kitchen": "K", "Bathroom": "T", "WC": "W",
        "Corridor": "H", "Open kitchen": "O"}          # rankings.CODE; other types (zones) keep their names


class StudioError(ValueError):
    pass


# ---------------------------------------------------------------------------------------------------- helpers ---

def _home(home) -> Path:
    from .. import config
    return Path(home) if home is not None else config.resolve_home(None).path


def _root(home) -> Path:
    return ADD.archive_root(_home(home))


def _load(x):
    if x is None:
        return None
    if isinstance(x, (str, Path)):
        return json.loads(Path(x).read_text(encoding="utf-8"))
    return x


def _jsonl(p: Path) -> list[dict]:
    if not p.is_file():
        return []
    with open(p, "rb") as fh:
        return [json.loads(ln) for ln in fh if ln.strip()]


def is_studio_occurrence(o: dict) -> bool:
    """An occurrence written by `add_designs` (a design added from a studio project): `stc archive add` with a brief id
    `studio-next:<project id>` or the `inputs.studio` block."""
    if o.get("archive") != ADD.SOURCE_ARCHIVE:
        return False
    bid = (o.get("inputs") or {}).get("brief_id") or o.get("brief_id")
    return (isinstance(bid, str) and bid.startswith(ROOT + ":")) or isinstance((o.get("inputs") or {}).get("studio"), dict)


def studio_only(occurrences) -> set[str]:
    """{drawn hash} of the drawings every occurrence of which is a studio occurrence (AR36: no option of the old briefs)."""
    by: dict[str, list[bool]] = {}
    for o in occurrences:
        by.setdefault(o["hash"], []).append(is_studio_occurrence(o))
    return {h for h, flags in by.items() if all(flags)}


def plain_plan(plan: dict) -> dict:
    """The plan as a layout: grid, legend, doors as {room, from, at} (extra door fields left out)."""
    return {"grid": list(plan["grid"]), "legend": dict(plan.get("legend") or {}),
            "doors": [{"room": d["room"], "from": d["from"], "at": [d["at"][0], d["at"][1]]} for d in (plan.get("doors") or [])]}


def same_drawing(a: dict, b: dict) -> bool:
    """Cell for cell, type for type and door for door the same drawing (room letters may differ)."""
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    na = A.ser(A.relabel(plain_plan(a), True))
    nb = A.ser(A.relabel(plain_plan(b), True))
    return na == nb


def type_labels(layout: dict, W: int, H: int) -> list[str]:
    """Room type of every cell (index y * W + x, y = 0 the bottom row), '.' outside; a zone cell keeps its zone type's
    name (ARCHIVE.md section 3.4: zone cells labelled with their zone type), so it agrees only with the same zone."""
    out = ["."] * (W * H)
    leg = layout.get("legend") or {}
    for r, row in enumerate(layout["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != "#":
                t = leg.get(ch, "?")
                out[y * W + x] = CODE.get(t, "zone:" + str(t))
    return out


def _mirror(lab: list[str], sym: str, W: int, H: int) -> list[str]:
    fx, fy = sym in ("mx", "mxy"), sym in ("my", "mxy")
    out = []
    for y in range(H):
        sy = H - 1 - y if fy else y
        for x in range(W):
            out.append(lab[sy * W + (W - 1 - x if fx else x)])
    return out


def agreement(a: list[str], b: list[str], W: int, H: int, syms: list[str]) -> tuple[float, str]:
    """(share of the apartment's cells with the same type, the symmetry of b that gives it): `rankings.agreement`, the
    maximum over the outline's mirror symmetries applied to b."""
    inside = [k for k in range(W * H) if a[k] != "."]
    if not inside:
        return 0.0, "id"
    best, bs = -1.0, "id"
    for s in syms:
        m = _mirror(b, s, W, H)
        v = sum(a[k] == m[k] for k in inside) / len(inside)
        if v > best + 1e-15:
            best, bs = v, s
    return best, bs


def outline_syms(key: str) -> tuple[int, int, set, list[str]]:
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    W, H, cells = A.key_raster(key)
    return W, H, set(cells), list(A.key_symmetries(key))


def drawings_with_key(root, key: str, memo: dict | None = None) -> set[str]:
    """{drawn hash} of the archive drawings with this outline key: the drawings the occurrences and the placements
    (`drawn_hash`) of the archive name, by the outline key of the shape they name. Reads two tables and the shape files,
    never every drawing file (a drawing file is read only when its key is asked for). `memo` keeps what was read."""
    root = Path(root)
    memo = memo if memo is not None else {}
    if "pairs" not in memo:
        pairs = set()
        d = root / "tables" / "occurrences"
        for f in sorted(d.glob("*.jsonl")) if d.is_dir() else []:
            pairs |= {(o["hash"], o.get("shape_id")) for o in _jsonl(f) if o.get("shape_id")}
        pairs |= {(p_["drawn_hash"], p_["shape_id"]) for p_ in _jsonl(root / "tables" / "placements.jsonl")}
        memo["pairs"] = pairs
    keys = memo.setdefault("shape_keys", {})
    out = set()
    for h, sid in memo["pairs"]:
        if sid not in keys:
            f = root / Store.shape_rel(sid)
            keys[sid] = json.loads(f.read_bytes().decode("utf-8"))["outline_key"] if f.is_file() else None
        if keys[sid] == key:
            out.add(h)
    return out


# ------------------------------------------------------------------------------------------------- drawing hash ---

def _prepare(brief: dict, plan: dict) -> dict:
    """Everything `drawing_hash` gives, plus the shape record, the drawing record and the plan as a layout."""
    from ..floorplan import brief as B
    from ..floorplan import tools as TL
    from . import doors as D
    out = {"hash": None, "sym": None, "shape_id": None, "problems": [], "shape": None, "record": None, "layout": None}
    if not isinstance(plan, dict):
        out["problems"].append("the plan is not a JSON object")
        return out
    if TL.polygon_form(plan):
        out["problems"].append("the plan is in the polygon form (room polygons in metres, no cells); the archive keeps plans in the cell form only")
        return out
    out["problems"] += TL.plan_problems(plan)
    bp = B.problems(brief) if isinstance(brief, dict) else ["the brief is not a JSON object"]
    if bp:
        out["problems"].append("the brief is not valid: " + "; ".join(bp))
    if out["problems"]:
        return out
    shape, fit, _notes = B.shape_of(brief)
    if fit or shape is None:
        out["problems"].append("the archive's tools cannot read the brief: " + "; ".join(fit))
        return out
    out["shape"], out["shape_id"] = shape, shape["shape_id"]
    if P2.is_format2(plan):
        return _prepare_format2(out, brief, plan)
    lay = dict(plain_plan(plan), outline_key=shape["outline_key"], apt_type=brief.get("apartment_type"))
    try:
        rec = ADD.drawing_record(lay)
    except Exception as e:   # noqa: BLE001
        out["problems"].append(f"the plan cannot be read as an archive drawing: {e}")
        return out
    out["record"], out["hash"], out["layout"] = rec, rec["hash"], lay
    if rec["malformed"]:
        out["problems"].append(f"the drawing is malformed: {rec['malformed_reason']}")
        return out
    for s in rec["symmetries"]:
        if same_drawing(D.placed_layout(rec, s), lay):
            out["sym"] = s
            break
    if out["sym"] is None:
        out["problems"].append("no symmetry of the outline maps the stored drawing onto the plan (internal error)")
    return out


def _prepare_format2(out: dict, brief: dict, plan: dict) -> dict:
    """`_prepare` for a plan with open pieces of wall or free-standing walls (drawing format 2, IN90): the record, hash
    `dz2` and symmetry exactly as the archive import writes them (`refill_import.drawing_record`, `placed`, `same_plan`,
    `recompute_hash`; FORMAT.md "Drawing format 2"); the layout keeps `open` and `walls`."""
    from . import refill_import as RI
    key = out["shape"]["outline_key"]
    lay = dict(RI._plain(plan), outline_key=key, apt_type=brief.get("apartment_type"))
    try:
        rec, sym0 = RI.drawing_record(plan, key, brief.get("apartment_type"))
    except Exception as e:   # noqa: BLE001
        out["problems"].append(f"the plan cannot be read as an archive drawing: {e}")
        return out
    out["record"], out["hash"], out["layout"] = rec, rec["hash"], lay
    if rec["malformed"]:
        out["problems"].append(f"the drawing is malformed: {rec['malformed_reason']}")
        return out
    if RI.recompute_hash(rec) != rec["hash"]:
        out["problems"].append("the drawing's hash does not recompute from its layout (internal error)")
        return out
    for s in [sym0] + [s for s in rec["symmetries"] if s != sym0]:
        if s in rec["symmetries"] and RI.same_plan(RI.placed(rec, s), lay):
            out["sym"] = s
            break
    if out["sym"] is None:
        out["problems"].append("no symmetry of the outline maps the stored drawing onto the plan (internal error)")
    return out


def drawing_hash(brief, plan) -> dict:
    """`{hash, sym, shape_id, problems}` of a plan on the brief it was checked on (`brief` and `plan` as dicts or paths)."""
    r = _prepare(_load(brief), _load(plan))
    return {k: r[k] for k in ("hash", "sym", "shape_id", "problems")}


# ------------------------------------------------------------------------------------------------- the archive ---

class _View:
    """What precheck and add need from the archive, read once (drawn originals by outline key, occurrences, approvals);
    `note_new` keeps the designs added in this call."""

    def __init__(self, home):
        self.home = _home(home)
        self.root = ADD.archive_root(self.home)
        self._by_key: dict[str, list[dict]] | None = None
        self._occ: dict[str, list[dict]] | None = None
        self._appr: dict | None = None
        self._added: dict[str, dict] = {}
        self._index: dict = {}

    def drawing(self, h: str) -> dict | None:
        p = self.root / Store.drawing_rel(h)
        if p.is_file():
            return json.loads(p.read_bytes().decode("utf-8"))
        return self._added.get(h)

    def by_key(self, key: str) -> list[dict]:
        """The drawn originals with this outline key (not completed, not a moved version, not malformed). Found through the
        shapes their occurrences and placements name (`drawings_with_key`), so only the drawings of this key are read."""
        if self._by_key is None:
            self._by_key = {}
        if key not in self._by_key:
            out = []
            for h in sorted(drawings_with_key(self.root, key, self._index)):
                doc = self.drawing(h)
                if doc is None or doc.get("completed_from") or doc.get("doors_snapped_from") or doc.get("malformed"):
                    continue
                out.append(doc)
            self._by_key[key] = out
        return self._by_key[key] + [x for x in self._added.values() if x["outline_key"] == key and x["hash"] not in
                                    {d["hash"] for d in self._by_key[key]}]

    @property
    def occurrences(self) -> dict[str, list[dict]]:
        if self._occ is None:
            out: dict[str, list[dict]] = {}
            d = self.root / "tables" / "occurrences"
            for p in sorted(d.glob("*.jsonl")) if d.is_dir() else []:
                for o in _jsonl(p):
                    out.setdefault(o["hash"], []).append(o)
            for v in out.values():
                v.sort(key=lambda o: (o.get("time") or "~", o["occ_id"]))
            self._occ = out
        return self._occ

    def approvals(self) -> dict:
        if self._appr is None:
            self._appr = approvals(self.home)
        return self._appr

    def provenance(self, h: str) -> dict | None:
        occs = self.occurrences.get(h) or []
        if not occs:
            return None
        o = occs[0]
        who, inp = o.get("who") or {}, o.get("inputs") or {}
        st = inp.get("studio") if isinstance(inp.get("studio"), dict) else {}
        return {"model": who.get("model"), "designer": who.get("designer_kind"), "tool": who.get("tool"),
                "project": (o.get("project") or {}).get("name"), "brief": inp.get("brief_id"), "record": o.get("record"),
                "design": st.get("design"), "time": o.get("time"), "archive": o.get("archive"), "occurrences": len(occs)}

    def note_new(self, rec: dict) -> None:
        self._added[rec["hash"]] = rec
        if self._by_key is not None:
            pass       # by_key() appends the added ones

    def forget_tables(self) -> None:
        self._occ = None
        self._appr = None
        self._index.pop("pairs", None)


def _item_refusal(it: dict) -> str | None:
    job = it.get("job") or {}
    if job.get("state") not in (None, "done"):
        return f"the job {job.get('id')} is not done ({job.get('state')})"
    if "reports" in it and not (it.get("reports") or {}).get("measures"):
        return "the plan has no measures (its job did not finish the review and measuring)"
    return None


def _check_one(v: _View, it: dict, card: list[dict]) -> dict:
    """The pre-check of one design against the archive and the earlier new designs of the card."""
    design = it.get("design")
    res = {"design": design, "status": "refused", "hash": None, "sym": None, "shape_id": None, "shape_new": None, "near": [],
           "why": None}
    why = _item_refusal(it)
    if why:
        res["why"] = why
        return res
    try:
        brief, plan = _load(it.get("brief")), _load(it.get("plan"))
    except (OSError, ValueError) as e:
        res["why"] = f"the brief or the plan cannot be read: {e}"
        return res
    prep = _prepare(brief, plan)
    res.update(hash=prep["hash"], sym=prep["sym"], shape_id=prep["shape_id"])
    res["_prep"] = prep
    if prep["problems"]:
        res["why"] = "; ".join(prep["problems"])
        return res
    sid = prep["shape_id"]
    res["shape_new"] = not (v.root / Store.shape_rel(sid)).is_file() and not any(c["shape_id"] == sid for c in card)
    h = prep["hash"]
    same_card = next((c for c in card if c["hash"] == h), None)
    have = v.drawing(h) if same_card is None else None
    if have is not None and not v.occurrences.get(h) and h not in v._added:
        res["why"] = ("the same drawing as an archive drawing that has no occurrence of its own (a derived drawing); adding an "
                      "occurrence to it would change how the archive judges it, so it is not added")
        return res
    if same_card is not None or have is not None:
        res["status"] = "exact"
        res["why"] = (f"the same drawing as {same_card['design']} of this card: recorded as one more use" if same_card is not None
                      else "already in the archive: recorded as one more use")
        return res
    rec = prep["record"]
    key = rec["outline_key"]
    W, H, _cells, syms = outline_syms(key)
    mine = type_labels(prep["layout"], W, H)
    appr = v.approvals()
    near = []
    for doc in v.by_key(key):
        if doc["hash"] == h:
            continue
        from . import doors as D
        their = type_labels(D.drawn_form(doc["layout"]), W, H)
        ag, s = agreement(mine, their, W, H, syms)
        if ag >= THRESHOLD - TOL:
            occs = v.occurrences.get(doc["hash"]) or []
            near.append({"hash": doc["hash"], "agreement": round(ag, 6), "apt_type": doc.get("apt_type"),
                         "approved": _verdict_summary(appr.get(doc["hash"])), "provenance": v.provenance(doc["hash"]),
                         "layout": _placed_on_plan(doc, s, prep), "design": None,
                         "_oldest": (occs[0].get("time") or "~") if occs else "~"})
    for c in card:
        if c["outline_key"] != key or c["hash"] == h:
            continue
        ag, s = agreement(mine, c["labels"], W, H, syms)
        if ag >= THRESHOLD - TOL:
            near.append({"hash": c["hash"], "agreement": round(ag, 6), "apt_type": c["apt_type"], "approved": None,
                         "provenance": {"design": c["design"], "card": True}, "layout": _placed_on_plan(c["record"], s, prep),
                         "design": c["design"], "_oldest": "~~"})
    near.sort(key=lambda x: (-x["agreement"], x["approved"] is None, x["_oldest"], x["hash"]))
    for x in near:
        x.pop("_oldest", None)
    if near:
        res["status"] = "near"
        res["near"] = near[:3]
        res["why"] = f"looks like an existing design ({near[0]['agreement'] * 100:.0f} % of the cells have the same room type)"
    else:
        res["status"] = "new"
        res["why"] = "new design"
    res["_labels"] = mine
    return res


def _placed_on_plan(doc: dict, s: str, prep: dict) -> dict:
    """The look-alike in the plan's frame: its stored layout under the symmetry that gave the agreement (drawn form); a
    look-alike of format 2 with its room lines and free walls mirrored with the grid (H233)."""
    from . import placed as PL
    return PL.placed_plan(doc, s)


def _public(r: dict) -> dict:
    return {k: v for k, v in r.items() if not k.startswith("_")}


def precheck(home, items) -> list[dict]:
    """Read only. Per design (in order) `{design, status: new | exact | near | refused, hash, sym, shape_id, shape_new,
    near: [{hash, agreement, apt_type, approved, provenance, layout, design}], why}`. `near` holds up to three look-alikes,
    best first (highest agreement; ties: approved first, then the oldest occurrence); an earlier new or near design of the
    same card counts like an archive drawing (its `design` named). Items: ARCHIVE.md section 5.3 (`design`, `brief`,
    `plan` as dicts or paths, ...)."""
    v = _View(home)
    out, card = [], []
    for it in items:
        r = _check_one(v, it, card)
        if r["status"] in ("new", "near"):
            card.append(_card_entry(it, r))
        out.append(_public(r))
    return out


def _card_entry(it: dict, r: dict) -> dict:
    prep = r["_prep"]
    return {"design": it.get("design"), "hash": r["hash"], "outline_key": prep["record"]["outline_key"], "shape_id": r["shape_id"],
            "labels": r.get("_labels"), "apt_type": prep["record"].get("apt_type"), "record": prep["record"]}


# --------------------------------------------------------------------------------------------------- approvals ---

def _verdict_summary(v: dict | None) -> dict | None:
    if not v:
        return None
    src = (v.get("sources") or [{}])[0]
    return {"verdict_id": v["verdict_id"], "by": v.get("who"), "at": v.get("when"), "where": "archive",
            "project": (src.get("project") or {}).get("name"), "design": src.get("design")}


def approvals(home) -> dict:
    """{drawn hash: the effective approval verdict}: the latest `approved` verdict on the drawing (by `when`, then id) that
    no `withdraws` line refers to. Moved versions (AR24) are not mapped here; readers map a moved version to its
    original (`stc.evals.status`)."""
    vs = _jsonl(_root(home) / VERDICTS)
    withdrawn = {v.get("refers_to") for v in vs if v.get("kind") == WITHDRAWS and v.get("refers_to")}
    out: dict[str, dict] = {}
    for v in vs:
        t = v.get("target") or {}
        if v.get("kind") != APPROVED or t.get("level") != "drawing" or v["verdict_id"] in withdrawn:
            continue
        cur = out.get(t.get("hash"))
        if cur is None or (v.get("when") or "", v["verdict_id"]) > (cur.get("when") or "", cur["verdict_id"]):
            out[t["hash"]] = v
    return out


def verdict_id(drawing: str, project_sha: str, design: str, at: str) -> str:
    return "AV-" + hashlib.sha256(f"{drawing}|{project_sha}|{design}|{at}".encode("utf-8")).hexdigest()[:16]


def approve(home, drawing_hash: str, approval: dict, sources: list[dict]) -> str:
    """Append the approval verdict of ARCHIVE.md section 2 for a drawn drawing of the archive and return its id (the same
    id again writes nothing). `approval`: `{by, at, note?, occ_id?}` (`by` and `at` required); `sources`: `[{root:
    "studio-next", project: {name, path_sha256}, design, via, context}]`. Written only by the server on the architect's click
    (AR35)."""
    root = _root(home)
    if not (approval or {}).get("by") or not (approval or {}).get("at"):
        raise StudioError("an approval needs `by` and `at`")
    if approval.get("approved") is False:
        raise StudioError("an approval with approved false is a withdrawal: use withdraw()")
    if not (root / Store.drawing_rel(drawing_hash)).is_file():
        raise StudioError(f"drawing {drawing_hash} is not in the archive")
    src = list(sources or [])
    if not src or not (src[0].get("project") or {}).get("path_sha256") or not src[0].get("design"):
        raise StudioError("the approval's sources need the project (name, path_sha256) and the design")
    s0 = src[0]
    vid = verdict_id(drawing_hash, s0["project"]["path_sha256"], s0["design"], approval["at"])
    occ = approval.get("occ_id")
    if occ is None:
        for o in _occurrences_of(root, drawing_hash):
            st = (o.get("inputs") or {}).get("studio") or {}
            if (o.get("project") or {}).get("path_sha256") == s0["project"]["path_sha256"] and st.get("design") == s0["design"]:
                occ = o["occ_id"]
                break
    line = {"verdict_id": vid, "kind": APPROVED, "target": {"level": "drawing", "hash": drawing_hash, "occ_id": occ},
            "refers_to": None, "who": approval["by"], "when": approval["at"], "rule": None, "text": approval.get("note"),
            "sources": [dict(x, root=x.get("root") or ROOT) for x in src]}
    st = Store(root)
    with st.lock:
        st.table(VERDICTS, lambda x: x["verdict_id"]).append([line])
    return vid


def withdraw(home, verdict_id: str, at: str, who: str) -> str:
    """Append the withdrawal (`withdraws`, id `<verdict id>.W1`) of an approval verdict and return its id; a verdict
    withdrawn already returns the existing withdrawal and writes nothing."""
    root = _root(home)
    vs = _jsonl(root / VERDICTS)
    target = next((v for v in vs if v["verdict_id"] == verdict_id), None)
    if target is None or target.get("kind") != APPROVED:
        raise StudioError(f"{verdict_id} is no approval verdict of the archive")
    have = next((v for v in vs if v.get("kind") == WITHDRAWS and v.get("refers_to") == verdict_id), None)
    if have is not None:
        return have["verdict_id"]
    wid = f"{verdict_id}.W1"
    line = {"verdict_id": wid, "kind": WITHDRAWS, "target": dict(target["target"]), "refers_to": verdict_id, "who": who,
            "when": at, "rule": None, "text": None, "sources": [dict(s) for s in target.get("sources") or []]}
    st = Store(root)
    with st.lock:
        st.table(VERDICTS, lambda x: x["verdict_id"]).append([line])
    return wid


def _occurrences_of(root: Path, h: str) -> list[dict]:
    out = []
    d = root / "tables" / "occurrences"
    for p in sorted(d.glob("*.jsonl")) if d.is_dir() else []:
        out += [o for o in _jsonl(p) if o.get("hash") == h]
    return sorted(out, key=lambda o: (o.get("time") or "~", o["occ_id"]))


# -------------------------------------------------------------------------------------------------------- add ---

def _blob(st: Store, kind: str, content) -> str:
    data = canonical_bytes({"format": BLOB_FORMAT, "kind": kind, "content": content})
    sha, _ = st.put_blob(data, {"kind": kind, "content_type": "application/json", "format": BLOB_FORMAT})
    return sha


def _text_files(x) -> dict | None:
    if x is None:
        return None
    if isinstance(x, str):
        return {"text": x}
    return {str(k): v for k, v in sorted(dict(x).items())}


def checker_version() -> str:
    from ..designer import check as CK
    from ..floorplan import tools as TL
    from .store import sha256_file
    return (f"stc floorplan check (floorplan/tools.py@{sha256_file(TL.__file__)[:12]}, "
            f"designer/check.py@{sha256_file(CK.__file__)[:12]})")


def _gate(files: dict | None) -> list[str]:
    from ..floorplan import designfiles as DF
    text = (files or {}).get("criteria.md")
    if not isinstance(text, str):
        return []
    return ["D1a"] if any(x["ticked"] and x["id"] == "furniture-quality-threshold" for x in DF.parse(text, "criteria")) else []


def _logged(check: dict | None) -> dict | None:
    if not isinstance(check, dict):
        return None
    fur = check.get("furniture") or {}
    return {"valid": check.get("valid"), "target": check.get("target"),
            "failed": sorted(k for k, s in (check.get("rules") or {}).items() if s == "fail"),
            "score": fur.get("score"), "complete": fur.get("every_room_complete")}


def _design_files(texts: dict) -> dict:
    """The job's design files from their texts (`files` of an item: {name: text}), as `designfiles.load` gives them."""
    from ..floorplan import designfiles as DF
    out = {"missing": []}
    for f in DF.FILES:
        t = texts.get(f"{f}.md") if isinstance(texts, dict) else None
        if isinstance(t, str):
            out[f] = DF.parse(t, f)
        else:
            out[f] = []
            out["missing"].append(f"{f}.md")
    return out


def design_ruleset(it: dict):
    """The effective rule set the design's check was judged by (docs/open_walls.md 2.3; P2, P3), for the occurrence's
    `requirements.rule_set_id` and `rule_set_hash`: for a check of a rule set that reads the plan's model (`ruleset_base`
    in the check) that base with the overlay `ticks` of the job's criteria (`tools.effective_ruleset`), as {id, hash}; for
    a check of an older rule set (`base-2026-10-13`) its id; the tools' rule set for an item without a check."""
    from ..evals import rulesets as RS
    from ..floorplan import tools as TL
    chk = (it.get("reports") or {}).get("check")
    chk = chk if isinstance(chk, dict) else {}
    base = chk.get("ruleset_base")
    if isinstance(base, str) and base:
        rs = TL.effective_ruleset(_design_files(it.get("files") or {}), base)
        return {"id": rs["ruleset"], "hash": RS.ruleset_hash(rs)}
    name = chk.get("ruleset")
    return name if isinstance(name, str) and name else TL.RULESET


def build_event(it: dict, prep: dict, blobs: dict, stamp: dict) -> dict:
    """The provenance event of one added design (ARCHIVE.md section 3.4). A design of a job of kind `edit` (the architect's own
    interior edit, STEP2.md section 2) is recorded as drawn by a person: `who.designer_kind` human, no model,
    `who.tool` the studio-next editor, `lineage.derivation` edited, `lineage.parent_hash` the drawing hash of the design
    it started from (`edited_from.hash`; None when it started from one room) and `lineage.human_edited` true."""
    from ..designer.driver import furnisher_version
    from . import doors_designed as DD
    who_in = dict(it.get("who") or {})
    job = dict(it.get("job") or {})
    proj = dict(it.get("project") or {})
    if not proj.get("id") or not (proj.get("path") or proj.get("path_sha256")):
        raise StudioError("the item needs project.id and project.path")
    project = {"name": proj.get("name") or proj["id"], "path_sha256": proj.get("path_sha256") or P.path_sha256(proj["path"])}
    run_in = dict(it.get("run") or {})
    reports = dict(it.get("reports") or {})
    src = it.get("source") or None
    changed = (src or {}).get("changed")
    derivation = "designed" if not src or src.get("kind") in (None, "new") else ("adapted" if changed else "reused")
    parent = None
    if src and src.get("kind") == "archive":
        parent = src.get("drawing")
    elif src and src.get("kind") == "project":
        parent = src.get("drawing")
    # The architect's own edit in the studio (STEP2.md section 2, AR34): drawn by a person from the design it started from
    edited = job.get("kind") == "edit"
    if edited:
        derivation, parent = "edited", (it.get("edited_from") or {}).get("hash")
    quality = {}
    if who_in.get("model_from") in ("alias", "confirmed", "reconstructed"):
        quality["who.model"] = "reconstructed"
    review = reports.get("review")
    files = it.get("files") or {}
    zones = files.get("zones.md")
    return P.event(
        brief_id=f"{ROOT}:{proj['id']}", ruleset=design_ruleset(it), project=project, stamp=stamp, time=it.get("time"),
        who={"designer_kind": "human" if edited else "agent", "model": None if edited else who_in.get("model"), "model_version": None,
             "tool": "studio-next editor" if edited and not who_in.get("tool") else who_in.get("tool"),
             "reasoning_effort": who_in.get("reasoning_effort"), "orchestration": who_in.get("orchestration"),
             "session_id": who_in.get("session_id")},
        inputs={"shape_id": prep["shape_id"], "apt_type": prep["record"].get("apt_type"), "sym": prep["sym"],
                "prompt_template": f"studio-next {job.get('kind') or 'design'} job ({DD.STUDIO_NEXT_JOB_VERSION})",
                "prompt_sent_blob": blobs.get("prompt_as_sent"), "existing_shown": it.get("existing_shown"),
                "studio": {"project_id": proj["id"], "building": it.get("building"), "subdivision": it.get("subdivision"),
                           "apartment": it.get("apartment"), "design": it.get("design"),
                           "job": {k: job.get(k) for k in ("id", "kind", "title", "summary")},
                           "brief_blob": blobs.get("studio_brief"), "design_files_blob": blobs.get("studio_design_files"),
                           "zones": sorted({t for t in (prep["layout"]["legend"] or {}).values() if t not in CODE}) or None,
                           "zones_file": zones is not None, "source": src,
                           **({"edited_from": (it.get("edited_from") or {}).get("design")} if edited else {}),
                           **({"walls": dict(it["walls"])} if isinstance(it.get("walls"), dict) else {})}},   # step 3 (W2)
        requirements={"gate": _gate(files), "checker_version": checker_version(), "furnisher_version": furnisher_version(),
                      "stamp_taken": it.get("stamp_taken") or ("job start" if it.get("stamp") else "at archive add")},
        run={"run_id": f"{ROOT} {proj['id']} {job.get('id')}", "batch": job.get("id"), "attempt": run_in.get("attempt"),
             "check_number": run_in.get("check_number"), "timestamp": it.get("time"), "wall_min": run_in.get("wall_min"),
             "tokens": run_in.get("tokens"), "stop_reason": run_in.get("stop_reason"), "exit": run_in.get("exit"),
             "cost_usd": run_in.get("cost_usd")},
        outcome={"logged": _logged(reports.get("check")), "recheck": None, "final": True, "accepted": it.get("accepted"),
                 "review": (review or {}).get("verdict") if isinstance(review, dict) else review},
        lineage={"derivation": derivation, "parent_hash": parent, "human_edited": edited},
        quality=quality)


def _ensure_shape(v: _View, it: dict, prep: dict) -> tuple[bool, str]:
    """Step 1: the shape the plan was checked on, in the archive. Returns (new in the archive, how)."""
    from ..briefs import shapes as SHP
    from ..evals.measures import shape as SM
    sid = prep["shape_id"]
    if (v.root / Store.shape_rel(sid)).is_file():
        return False, "in the archive"
    cache_file = v.home / "cache" / Store.shape_rel(sid)
    if cache_file.is_file():
        data = cache_file.read_bytes()
        SHP.append_shapes(v.home, [(sid, data)], (), [], archive_root=v.root)
        _take_out_of_cache(v.home, sid)
        return True, "moved from the cache"
    proj = dict(it.get("project") or {})
    doc = dict(prep["shape"])
    doc["origins"] = [{"root": SHAPE_ROOT, "id": f"{it.get('subdivision')}-{it.get('apartment')}",
                       "project": {"name": proj.get("name") or proj.get("id"),
                                   "path_sha256": proj.get("path_sha256") or P.path_sha256(proj["path"])}}]
    meas = []
    if doc["app_door"]["a_m"] is not None and doc["app_door"]["b_m"] is not None:
        meas.append(SM.record(doc, [], SM.version()))
    SHP.append_shapes(v.home, [doc], (), meas, archive_root=v.root)
    return True, "new"


def _take_out_of_cache(home: Path, sid: str) -> None:
    """A shape moved into the archive leaves the cache (each key lives in one place, as `to_archive` does)."""
    import os
    from ..briefs import shapes as SHP
    from .store import ArchiveLock
    croot = home / "cache"
    with ArchiveLock(croot / ".lock"):
        for d in sorted((croot / "measures").glob("shape@*")) if (croot / "measures").is_dir() else []:
            for f in sorted(d.glob("*.jsonl")):
                SHP._rewrite(f, lambda r: r.get("shape_id") != sid)
        p = croot / Store.shape_rel(sid)
        if p.is_file():
            os.remove(p)


def _blobs(v: _View, it: dict, stamp: dict) -> dict:
    """Step 2: the blobs of one design. Returns {kind: sha256}."""
    st = Store(v.root)
    out = {}
    reports = dict(it.get("reports") or {})
    with st.lock:
        prompt = _text_files(it.get("prompt"))
        if prompt is not None:
            out["prompt_as_sent"] = _blob(st, "prompt_as_sent", prompt)
        files = _text_files(it.get("files"))
        if files is not None:
            out["studio_design_files"] = _blob(st, "studio_design_files", files)
        out["studio_brief"] = _blob(st, "studio_brief", _load(it.get("brief")))
        for name, kind in (("design", "studio_design_report"), ("review", "studio_review"), ("check", "studio_check"),
                           ("measures", "studio_measures")):
            x = _load(reports.get(name)) if isinstance(reports.get(name), (str, Path)) and Path(str(reports.get(name))).suffix == ".json" else reports.get(name)
            if x is not None:
                out[kind] = _blob(st, kind, x)
        sha, _ = st.put_blob(canonical_bytes(stamp), {"kind": "dependency_stamp"})
        out["dependency_stamp"] = sha
    return out


def _near_line(child: str, near: dict, it: dict, confirmed_at: str, occ_id: str) -> dict:
    return {"level": "drawing", "child": {"hash": child}, "parent": {"hash": near["hash"]}, "relation": NEAR,
            "agreement": near["agreement"], "threshold": THRESHOLD, "who": "the architect", "when": confirmed_at, "claims": [occ_id],
            "design": it.get("design")}


def link_near(home, child: str, parent: str, confirmed_at: str, who: str = "the architect") -> dict:
    """A `near_duplicate_of` line linking two drawings of the archive afterwards (the health check's `link_near`, the architect's
    click on its card). Both drawings must be in the archive with the same outline key, and their agreement is computed
    again here (the same cells, or at least THRESHOLD); the claims are the child's occurrences. A pair already linked
    either way appends nothing. Returns {"appended", "agreement", "same_cells", "line"}."""
    from . import doors as D
    from .keys import lineage_key
    if not confirmed_at:
        raise StudioError("the time of the architect's click is needed")
    v = _View(home)
    a, b = v.drawing(child), v.drawing(parent)
    for h, doc in ((child, a), (parent, b)):
        if doc is None or doc.get("malformed"):
            raise StudioError(f"the drawing {h[:12]} is not in the archive")
    if child == parent or a["outline_key"] != b["outline_key"]:
        raise StudioError("the two drawings are not on the same outline")
    W, H, _cells, syms = outline_syms(a["outline_key"])
    ag, _ = agreement(type_labels(D.drawn_form(a["layout"]), W, H), type_labels(D.drawn_form(b["layout"]), W, H), W, H, syms)
    same = a.get("layout_hash") is not None and a.get("layout_hash") == b.get("layout_hash")
    if not same and ag < THRESHOLD - TOL:
        raise StudioError(f"the two drawings agree on {ag * 100:.0f} % of their cells, less than {THRESHOLD * 100:.0f} %")
    occs = _occurrences_of(v.root, child)
    st_ = next(((o.get("inputs") or {}).get("studio") for o in occs if isinstance((o.get("inputs") or {}).get("studio"), dict)), {})
    line = {"level": "drawing", "child": {"hash": child}, "parent": {"hash": parent}, "relation": NEAR, "agreement": round(ag, 6),
            "threshold": THRESHOLD, "who": who, "when": confirmed_at, "claims": [o["occ_id"] for o in occs],
            "design": st_.get("design")}
    pair = frozenset((child, parent))
    if any(l.get("relation") == NEAR and frozenset(((l.get("child") or {}).get("hash"), (l.get("parent") or {}).get("hash"))) == pair
           for l in _jsonl(v.root / LINEAGE)):
        return {"appended": False, "agreement": round(ag, 6), "same_cells": same, "line": None}
    st = Store(v.root)
    with st.lock:
        n = st.table(LINEAGE, lineage_key).append([line])
    return {"appended": bool(n), "agreement": round(ag, 6), "same_cells": same, "line": line}


def add_designs(home, items, near_ok, confirmed_at: str, *, stamp: dict | None = None, measure: bool = True, log=None) -> list[dict]:
    """The append of ARCHIVE.md section 3.2 for the designs of one confirmed card, in order. `near_ok`: the design ids of
    near duplicates the architect ticked (the others are left out: status `left_out`). `confirmed_at`: the time of their click
    (the lineage line's `when`). `stamp`: the dependency stamp of the measuring (default `stc.deps.stamp_cached()`); an
    item's own `stamp` (the job's) goes into its event. Returns per design `{design, status, hash, occ_id, shape_id,
    shape_new, pl_id, verdict_id, lineage, measured, problems, written}` (`status`: `new`, `exact`, `near`, `left_out` or
    `refused`). A step that fails is named in `problems`; what was written stays (valid facts; the health check offers
    the missing step)."""
    from ..deps import stamp_cached
    say = log or (lambda m: None)
    v = _View(home)
    ok_near = set(near_ok or [])
    mstamp = stamp if stamp is not None else stamp_cached()
    out, card = [], []
    for it in items:
        r = _check_one(v, it, card)
        res = {"design": it.get("design"), "status": r["status"], "hash": r["hash"], "occ_id": None, "shape_id": r["shape_id"],
               "shape_new": None, "pl_id": None, "verdict_id": None, "lineage": None, "measured": None, "problems": [], "written": {}}
        out.append(res)
        if r["status"] == "refused":
            res["problems"].append(r["why"])
            continue
        if r["status"] == "near" and it.get("design") not in ok_near:
            res["status"] = "left_out"
            res["near"] = {k: r["near"][0].get(k) for k in ("hash", "agreement", "design")}
            continue
        prep = r["_prep"]
        say(f"{it.get('design')}: {r['status']}")
        try:                                                                     # 1. the shape
            res["shape_new"], res["written"]["shape"] = _ensure_shape(v, it, prep)
        except Exception as e:   # noqa: BLE001
            res["problems"].append(f"step 1 (shape): {e}")
            continue
        own_stamp = it.get("stamp") or mstamp
        try:                                                                     # 2. the blobs
            blobs = _blobs(v, it, own_stamp)
            res["written"]["blobs"] = blobs
        except Exception as e:   # noqa: BLE001
            res["problems"].append(f"step 2 (blobs): {e}")
            continue
        try:                                                                     # 3. drawing and occurrence
            ev = build_event(it, prep, blobs, own_stamp)
            have = v.drawing(prep["hash"]) if r["status"] == "exact" else None
            if prep["record"].get("format") == 2:     # IN90: written as the archive import writes format 2
                from . import refill_import as RI
                got = RI._add(v.home, v.root, have if have is not None else prep["record"], ev, prep["shape_id"], prep["sym"])
            else:
                got = ADD.add(v.home, have if have is not None else prep["layout"], ev, prep["shape_id"], prep["sym"])
        except Exception as e:   # noqa: BLE001
            res["problems"].append(f"step 3 (drawing and occurrence): {e}")
            continue
        res["occ_id"] = got["occ_id"]
        res["written"].update(drawing=got["drawing_written"], occurrence=got["occurrence_added"])
        if r["status"] != "exact":
            v.note_new(prep["record"])
        v.forget_tables()
        if r["status"] == "near":                                                # 4. near duplicate, ticked
            try:
                from .keys import lineage_key
                line = _near_line(prep["hash"], r["near"][0], it, confirmed_at, got["occ_id"])
                st = Store(v.root)
                with st.lock:
                    n = st.table(LINEAGE, lineage_key).append([line])
                res["lineage"] = {"relation": NEAR, "parent": r["near"][0]["hash"], "agreement": r["near"][0]["agreement"],
                                  "appended": bool(n)}
            except Exception as e:   # noqa: BLE001
                res["problems"].append(f"step 4 (near-duplicate link): {e}")
        ap = it.get("approval")
        if isinstance(ap, dict) and ap.get("approved", True) is not False and ap.get("at"):     # 5. approval
            try:
                proj = dict(it.get("project") or {})
                src = [{"root": ROOT, "project": {"name": proj.get("name") or proj.get("id"),
                                                  "path_sha256": proj.get("path_sha256") or P.path_sha256(proj["path"])},
                        "design": it.get("design"), "via": ap.get("via"), "context": ap.get("context")}]
                res["verdict_id"] = approve(v.home, prep["hash"], {"by": ap.get("by") or "the architect", "at": ap["at"],
                                                                     "note": ap.get("note"), "occ_id": got["occ_id"]}, src)
                v.forget_tables()
            except Exception as e:   # noqa: BLE001
                res["problems"].append(f"step 5 (approval): {e}")
        if measure and prep["record"].get("format") == 2:                       # 6. as the archive import: no placement
            res["measured"] = {"new": False, "why": "format 2: the archive's measure code reads format 1 only (P5); its facts are "
                               "the floorplan tools' (archive/facts.sqlite)"}
        elif measure:                                                            # 6. the occurred placement, measured
            try:
                res["pl_id"], res["measured"] = _measure(v, prep, got["occ_id"], mstamp, confirmed_at)
            except Exception as e:   # noqa: BLE001
                res["problems"].append(f"step 6 (measures): {e}")
        if r["status"] in ("new", "near"):
            card.append(_card_entry(it, r))
    return out


def _measure(v: _View, prep: dict, occ_id: str, stamp: dict, when: str) -> tuple[str | None, dict]:
    """Step 6: the occurred placement (drawn hash, shape, symmetry) measured with the import's code into the committed
    archive (AR25: occurred placements belong to it). A placement measured before is not measured again."""
    from ..evals.library import Library
    L = Library(v.home, disk_cache=False)
    key = (prep["hash"], prep["shape_id"], prep["sym"])
    have = L.a.pl_of_drawn(*key)
    if have is not None:
        where = "archive" if _in_archive_placements(v.root, have) else "cache"
        return have, {"new": False, "where": where}
    w = L.measure_missing([key], source={"kind": "occurrence", "occ_id": occ_id, "occ_kind": "added"}, into="archive",
                          stamp=stamp, run_time=when)
    pl = L.a.pl_of_drawn(*key)
    return pl, {"new": True, "where": "archive", "written": {k: v_ for k, v_ in w.items() if v_}}


def _in_archive_placements(root: Path, pl: str) -> bool:
    p = root / "tables" / "placements.jsonl"
    if not p.is_file():
        return False
    needle = f'"pl_id":"{pl}"'.encode()
    with open(p, "rb") as fh:
        return any(needle in ln for ln in fh)
