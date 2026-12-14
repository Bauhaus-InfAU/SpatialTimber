"""Rankings over evaluated placements: the gate-exception rankings (t029, v2, v3), the interior choice key, and the
pairwise built-in `distinct` (cell agreement below 0.85, maximum over the outline's mirror symmetries).

A ranking (`archive_design.md` section 3) has `candidates` (which placements the status layer feeds in; text), `eligible`
(`none_failed` / `all_pass`: rule ids), and `order`, a list of criteria applied in turn (Python's sort is stable, so
candidates equal on every criterion keep their input order, as in the old code):

- `["rule_passes", <rule id>, "desc"]`: candidates whose rule passes first (t029, v2: R11 satisfied first);
- `["count_failed_rules", [rule ids], "asc", {"plus_unless": [leaves], "missing_if": path}?]`: the number of distinct
  failure labels among the failure items of those rules, plus one for each `plus_unless` leaf that does not hold (v2:
  Furnisher complete; a value counts as missing when `missing_if` is set, e.g. a Furnisher error);
- `["sum_deficit", "asc"]`: the sum of the item deficits of the same rules (an item without a deficit counts 1.0, as
  `v4_best_drawing.deficit` did for a failure it could not quantify);
- `[<measure path>, "asc"|"desc", {"missing": v, "missing_if": path, "order": [values]}?]`: the value; `missing`
  replaces a not computable value (else it sorts last); `order` ranks by position in the list (others after it); a
  string sorts descending by its negated code points, exactly as the old `_latest` key.

Counting the frozen way (`label_map`, `early_stop`, `deficit_round`; decision AR8: only inside the three frozen
rankings): failure items are labelled by the label map (`legacy-2026-10`: R4' as R4, S1 and S2 as "R4 shape", DOOR as
"door", the R8 entrance item of version 3 as R11 with no deficit, R8/R9, F60 as "Furnisher", D1a as "gate" unless it
fails only through `valid`); with `early_stop: "e12"` a placement with a disconnected, holed or pinched room counts only
what the checker reported before it stopped (check.py lines 296 to 337: R1, the broken room's S1 or S2, R4', R2, R3, R6
of the other rooms; everything after, R7 to R12, the Furnisher and the gate, is not evaluated); at that stage an R3 failure counts deficit 1.0,
because the old deficit recounted narrow cells from a room dict the structure-stage result does not have
(`v4_best_drawing.deficit` lines 57 and 63 to 67); with `deficit_round: 4` every item deficit and the total are rounded
to 4 decimals (`v4_best_drawing.evaluate` lines 99 and 115).
"""
from __future__ import annotations

from typing import Any

from .rules import NC, Ctx, RuleError, _Leaf, _make_getter, _Expr, compare

__all__ = ["CompiledRanking", "compile_ranking", "counted_failures", "type_labels", "outline_symmetries", "agreement",
           "distinct", "select_alternatives", "CODE"]

# rules that the E12 checker evaluates before its structure stop (check.py lines 288 to 335)
STRUCTURE_STAGE = {"parse", "R1", "S1", "S2", "R2", "R3", "R4'", "R6", "R4"}
ROOM_RULES_BEFORE_STOP = {"R2", "R3", "R4'", "R6"}
# the old deficit of R3 recounts the narrow cells from the checker's room dict, which a structure-stage result does not
# have (its rooms are a summary list), so an R3 failure there counted 1.0, "not quantifiable"
R3_UNQUANTIFIED_AT_STOP = {"R3"}


def _structure_broken(result: dict) -> tuple[bool, set, set]:
    rules = result["rules"]
    s1 = {it.get("room") for it in rules.get("S1", {}).get("items", [])} if rules.get("S1", {}).get("status") == "fail" else set()
    s2 = {it.get("room") for it in rules.get("S2", {}).get("items", [])} if rules.get("S2", {}).get("status") == "fail" else set()
    return bool(s1 or s2), s1, s2


def _evaluated(rid: str, early_stop: str | None, broken: bool) -> bool:
    return not (early_stop == "e12" and broken and rid not in STRUCTURE_STAGE)


def _label_of(rid: str, item: dict, label_map: dict | None):
    """(label or None to drop, deficit override or None)"""
    if not label_map:
        return rid, None
    for e in label_map.get("labels", []):
        if e["rule"] != rid:
            continue
        if "version" in e and e["version"] != item.get("version"):
            continue
        if "kind" in e and e["kind"] != item.get("kind"):
            continue
        return e["label"], e.get("deficit")
    return rid, None


def counted_failures(result: dict, rule_ids: list[str] | None = None, label_map: dict | None = None,
                     early_stop: str | None = None, deficit_round: int | None = None) -> list[tuple[str, float, str, dict]]:
    """[(label, deficit, rule id, item)] of the failure items of `rule_ids` (all rules when None), counted as the
    ranking counts them."""
    if early_stop not in (None, "e12"):
        raise RuleError(f"early_stop {early_stop!r}: only 'e12' is defined")
    broken, s1, s2 = _structure_broken(result) if early_stop else (False, set(), set())
    out = []
    ids = rule_ids if rule_ids is not None else list(result["rules"])
    for rid in ids:
        r = result["rules"].get(rid)
        if r is None or r["status"] != "fail" or not _evaluated(rid, early_stop, broken):
            continue
        for it in r.get("items", []):
            if early_stop and broken:
                room = it.get("room")
                if rid == "S2" and room in s1:
                    continue                                  # the checker stopped at the connectivity of that room
                if rid in ROOM_RULES_BEFORE_STOP and (room in s1 or room in s2):
                    continue                                  # a broken room's own R2, R3, R4', R6 are skipped
            label, d_over = _label_of(rid, it, label_map)
            if label is None:
                continue
            d = d_over if d_over is not None else it.get("deficit")
            if d is None:
                d = 1.0
            if early_stop and broken and rid in R3_UNQUANTIFIED_AT_STOP:
                d = 1.0           # v4_best_drawing.deficit lines 57 and 63 to 67: no room dict at the structure stage
            if deficit_round is not None:
                d = round(d, deficit_round)
            out.append((label, d, rid, it))
    return out


class _Getter:
    def __init__(self, path: str):
        e = _Expr(path, None)
        if e.getter is None:
            raise RuleError(f"ranking: {path!r} is not a measure path")
        self.get = e.getter

    def __call__(self, ctx):
        return self.get(ctx, None, None)


def _set(v) -> bool:
    return v is not NC and v is not None


class CompiledRanking:
    """A ranking compiled once. rank(candidates) with candidates = [{"m": measure dict, "result": evaluation}, ...]."""

    def __init__(self, ranking: dict):
        self.ranking = ranking
        self.id = ranking.get("ranking")
        lm = ranking.get("label_map")
        if isinstance(lm, str):
            raise RuleError(f"ranking {self.id}: resolve the label map first (stc.evals.rulesets.resolve_ranking)")
        self.label_map = lm
        self.early_stop = ranking.get("early_stop")
        self.deficit_round = ranking.get("deficit_round")
        el = ranking.get("eligible") or {}
        if set(el) - {"none_failed", "all_pass"}:
            raise RuleError(f"ranking {self.id}: eligible must use none_failed / all_pass")
        self.none_failed = list(el.get("none_failed") or [])
        self.all_pass = list(el.get("all_pass") or [])
        self.counted = None
        self.crit = []
        for item in ranking.get("order", []):
            head = item[0]
            if head == "rule_passes":
                rid, dirn = item[1], item[2]
                self.crit.append(("rule_passes", rid, dirn))
            elif head == "count_failed_rules":
                rids, dirn = list(item[1]), item[2]
                opts = item[3] if len(item) > 3 else {}
                if self.counted is None:
                    self.counted = rids
                plus = [_Leaf(l, None, {}) for l in opts.get("plus_unless", [])]
                mi = _Getter(opts["missing_if"]) if opts.get("missing_if") else None
                self.crit.append(("count", rids, dirn, plus, mi))
            elif head == "sum_deficit":
                dirn = item[1]
                opts = item[2] if len(item) > 2 else {}
                self.crit.append(("sum", opts.get("rules"), dirn))
            else:
                dirn = item[1]
                opts = item[2] if len(item) > 2 else {}
                self.crit.append(("path", _Getter(head), dirn, opts, _Getter(opts["missing_if"]) if opts.get("missing_if") else None, head))
            if dirn not in ("asc", "desc"):
                raise RuleError(f"ranking {self.id}: direction {dirn!r}")

    # -- per candidate --
    def failures(self, result: dict, rule_ids=None):
        return counted_failures(result, rule_ids if rule_ids is not None else self.counted, self.label_map,
                                self.early_stop, self.deficit_round)

    def eligible(self, result: dict) -> bool:
        rules = result["rules"]
        # with early_stop "e12", a rule the checker did not reach before its structure stop was not failed for the old
        # code (v4_best_drawing_t04.eligible read the early-stopped `rules_failed`; H006): it cannot veto. For the
        # frozen rankings this changes no outcome (t029 and v2 veto only parse; v3 vetoes S1 and S2, which are reached).
        broken = _structure_broken(result)[0] if self.early_stop else False
        for rid in self.none_failed:
            if rid in rules and rules[rid]["status"] == "fail" and _evaluated(rid, self.early_stop, broken):
                return False
        for rid in self.all_pass:
            if rid not in rules or rules[rid]["status"] not in ("pass", "not_applicable"):
                return False
        return True

    def facts(self, m: dict, result: dict) -> dict:
        """The legacy-style facts of one candidate (labels, count, deficit total), for reports and tests."""
        f = self.failures(result)
        tot = sum(d for _, d, _, _ in f)
        if self.deficit_round is not None:
            tot = round(tot, self.deficit_round)
        return {"rules_failed": sorted({l for l, _, _, _ in f}), "n_rules_failed": len({l for l, _, _, _ in f}),
                "deficit_total": tot}

    def key(self, m: dict, result: dict) -> tuple:
        ctx = Ctx(m)
        broken = _structure_broken(result)[0] if self.early_stop else False
        out = []
        for c in self.crit:
            kind = c[0]
            if kind == "rule_passes":
                r = result["rules"].get(c[1])
                ok = bool(r) and r["status"] in ("pass", "not_applicable") and _evaluated(c[1], self.early_stop, broken)
                v = 1 if ok else 0
                out.append(-v if c[2] == "desc" else v)
            elif kind == "count":
                f = self.failures(result, c[1])
                n = len({l for l, _, _, _ in f})
                for leaf in c[3]:
                    missing = c[4] is not None and _set(c[4](ctx))
                    t = NC if missing else leaf(ctx, None)[0]
                    if t is not True:
                        n += 1
                out.append(-n if c[2] == "desc" else n)
            elif kind == "sum":
                f = self.failures(result, c[1])
                s = sum(d for _, d, _, _ in f)
                if self.deficit_round is not None:
                    s = round(s, self.deficit_round)
                out.append(-s if c[2] == "desc" else s)
            else:
                _, get, dirn, opts, miss_if, _path = c
                v = get(ctx)
                if miss_if is not None and _set(miss_if(ctx)):
                    v = NC
                if v is NC or v is None:
                    if "missing" in opts:
                        v = opts["missing"]
                    else:
                        out.append((1, 0))
                        continue
                if "order" in opts:
                    lst = opts["order"]
                    v = lst.index(v) if v in lst else len(lst)
                if dirn == "desc":
                    if isinstance(v, str):
                        v = tuple(-ord(ch) for ch in v)
                    elif isinstance(v, bool):
                        v = -int(v)
                    else:
                        v = -v
                elif isinstance(v, bool):
                    v = int(v)
                out.append((0, v))
        return tuple(out)

    def rank(self, candidates: list[dict]) -> dict:
        """{"order": [indices of eligible candidates, best first], "ineligible": [indices], "pick": index or None,
        "keys": {index: key}}."""
        elig, inel, keys = [], [], {}
        for i, c in enumerate(candidates):
            if self.eligible(c["result"]):
                keys[i] = self.key(c["m"], c["result"])
                elig.append(i)
            else:
                inel.append(i)
        order = sorted(elig, key=lambda i: keys[i])
        return {"order": order, "ineligible": inel, "pick": order[0] if order else None, "keys": keys}


def compile_ranking(ranking: dict) -> CompiledRanking:
    return CompiledRanking(ranking)


# ------------------------------------------------------------------------------------------------ distinctness ---------

# room type -> one-letter code (E10 rules.py lines 46 to 47), the label map of check.labels_of (check.py lines 622 to 630)
CODE = {"Living room": "L", "Studio": "S", "Bedroom": "B", "Children": "C", "Kitchen": "K", "Bathroom": "T",
        "WC": "W", "Corridor": "H", "Open kitchen": "O"}
SYMS = ("id", "mx", "my", "mxy")                       # E13 occupancy.SYM order


def type_labels(layout: dict, W: int, H: int) -> str:
    """Room-type label of every cell, index y * W + x (y = 0 the bottom row), '.' outside: check.labels_of."""
    out = ["."] * (W * H)
    for r, row in enumerate(layout["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != "#":
                out[y * W + x] = CODE[layout["legend"][ch]]
    return "".join(out)


def mirror_labels(lab: str, sym: str, W: int, H: int) -> str:
    """The labels of a layout after a mirror symmetry of the W x H frame (occupancy.transform_layout then labels_of)."""
    fx = sym in ("mx", "mxy")
    fy = sym in ("my", "mxy")
    out = []
    for y in range(H):
        sy = H - 1 - y if fy else y
        for x in range(W):
            sx = W - 1 - x if fx else x
            out.append(lab[sy * W + sx])
    return "".join(out)


def outline_symmetries(lab: str, W: int, H: int, cells: set | None = None) -> list[str]:
    """The mirror symmetries that keep the outline (occupancy.symmetries, in the order id, mx, my, mxy)."""
    if cells is None:
        mask = "".join("." if ch == "." else "x" for ch in lab)
    else:
        mask = "".join("x" if (k % W, k // W) in cells else "." for k in range(W * H))
    return [s for s in SYMS if mirror_labels(mask, s, W, H) == mask]


def agreement(a: str, b: str, W: int, H: int, syms: list[str] | None = None, cells: set | None = None) -> float:
    """Room-type cell agreement of two placements of one shape: the share of the apartment's cells with the same type,
    maximum over the outline's mirror symmetries applied to b (interior_alternatives.Agreement.agree)."""
    if syms is None:
        syms = outline_symmetries(a, W, H, cells)
    inside = [k for k in range(W * H) if (a[k] != "." if cells is None else (k % W, k // W) in cells)]
    if not inside:
        raise ValueError("no apartment cells")
    best = 0.0
    for s in syms:
        bs = mirror_labels(b, s, W, H)
        v = sum(a[k] == bs[k] for k in inside) / len(inside)
        if v > best:
            best = v
    return best


def distinct(a: str, b: str, W: int, H: int, threshold: float = 0.85, tolerance: float = 1e-12,
             same_design: bool = False, syms: list[str] | None = None) -> tuple[bool, float]:
    """(distinct, agreement): not the same design, and agreement below threshold (interior_alternatives lines 92 to 103:
    agreement >= THRESHOLD - 1e-12 is the same interior)."""
    if same_design:
        return False, 1.0
    ag = agreement(a, b, W, H, syms)
    return ag < threshold - tolerance, ag


def select_alternatives(ranked: list[dict], W: int, H: int, i0: dict | None = None, max_alt: int = 2,
                        threshold: float = 0.85, tolerance: float = 1e-12) -> list[dict]:
    """Slots i1, i2: walking the candidates in choice order, take the next one that is distinct from i0 and from every
    alternative taken (interior_alternatives.rank_alternatives without a prescribed list). Candidates are dicts with
    `labels`, `design` (the same design under any symmetry is not distinct) and `sym`; i0 defaults to ranked[0].
    Returns the chosen candidates, each with `agreement_with_better` (rounded to 4 decimals, as the old code)."""
    if not ranked:
        return []
    i0 = ranked[0] if i0 is None else i0
    key = lambda c: (c["design"], c["sym"])
    sel = [i0]
    out = []
    syms = outline_symmetries(i0["labels"], W, H)
    for c in ranked:
        if len(out) >= max_alt:
            break
        if key(c) == key(i0):
            continue
        worst, ok = 0.0, True
        for s in sel:
            if s["design"] == c["design"]:
                ok = False
                break
            d, ag = distinct(s["labels"], c["labels"], W, H, threshold, tolerance, syms=syms)
            worst = max(worst, ag)
            if not d:
                ok = False
                break
        if ok:
            out.append(dict(c, agreement_with_better=round(worst, 4)))
            sel.append(c)
    return out
