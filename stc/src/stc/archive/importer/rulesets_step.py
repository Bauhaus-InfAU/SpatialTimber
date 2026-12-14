"""Migration step 7: the rule data of `src/stc/data/rulesets/` into `archive/rulesets/` (archive_design.md section 1,
"File layout"; section 3, "Rule format").

What is written (every file canonical JSON plus LF, written once; the sha256 of a file is the resolved hash):

- `rulesets/<id>.json`: every authored rule set resolved (rules, ranking and label map inlined; `stc.evals.rulesets.resolve`),
  and every effective design-time rule set an occurrence records (a design-time set plus the overlay `gate-D1a` for the
  occurrences whose provenance event records the D1 (a) gate; id `<set id>+<overlay sha256>`);
- `rulesets/ranking/<id>.json`: every ranking resolved (label map inlined), the three gate-exception rankings and the
  interior choice key;
- `rulesets/label_map/<id>.json`, `rulesets/overlay/<id>.json`: the label maps and the authored overlays as authored;
- `tables/rulesets.jsonl`: one line per file, key (`kind`, `id`, `sha256`): `file`, `title`, and for an effective rule set
  its `base` and `overlays`.

The gate in force at design time (H006, item 6): a design-time rule set holds the validity rules; the gate is part of the
occurrence's protocol (`protocol.gate`), read from the event's `requirements.gate.furnisher` (`gate_of_requirements`).
"""
from __future__ import annotations

from functools import lru_cache

from ...evals import rulesets as RS
from ..store import Store, canonical_line, sha256_bytes

GATE_OVERLAY = "gate-D1a"
# requirements.gate.furnisher as the provenance events record it -> the gate rules in force at design time
GATE_TEXTS = {
    "D1 (a): score >= 90, every furnished room complete": ["D1a"],
    "furnishable@60": [],
    "furnishable@60 (every room complete, score >= 60)": [],
}


class GateUnknown(RuntimeError):
    pass


def gate_of_requirements(req: dict | None) -> dict | None:
    """The gate in force at design time from a provenance event's `requirements` (None when the event has none, e.g. a
    human edit). Raises on a gate text that is not known, so a new driver cannot slip in unnoticed."""
    g = (req or {}).get("gate")
    if not g:
        return None
    text = g.get("furnisher")
    if text not in GATE_TEXTS:
        raise GateUnknown(f"requirements.gate.furnisher {text!r} is not a known gate text")
    return {"rules": list(GATE_TEXTS[text]), "logged": text, "basis": "the provenance event's requirements.gate.furnisher"}


@lru_cache(maxsize=None)
def _effective(base_id: str, gate: tuple) -> tuple[str, str, bytes]:
    if gate == ():
        res = RS.resolve(base_id)
    elif gate == ("D1a",):
        res = RS.resolve(base_id, [RS.raw_overlay(GATE_OVERLAY)])
    else:
        raise GateUnknown(f"no overlay for the gate {gate}")
    b = RS.ruleset_bytes(res)
    return res["ruleset"], sha256_bytes(b), b


def effective_design_time(base_id: str | None, gate_rules: list | None) -> dict | None:
    """{id, hash, file, base, gate} of the rule set an occurrence was judged by at design time."""
    if not base_id:
        return None
    rid, h, _ = _effective(base_id, tuple(gate_rules or ()))
    return {"id": rid, "hash": h, "file": f"rulesets/{rid}.json", "base": base_id, "gate": list(gate_rules or [])}


def effective_resolved(rid: str) -> dict:
    """The resolved rule set of an id written by this step (authored, or design-time plus the gate overlay)."""
    if rid in RS.ruleset_ids():
        return RS.resolve(rid)
    sha = RS.overlay_sha256(RS.raw_overlay(GATE_OVERLAY))
    base = rid[: -len(sha) - 1] if rid.endswith("+" + sha) else None
    if base in RS.ruleset_ids():
        return RS.resolve(base, [RS.raw_overlay(GATE_OVERLAY)])
    raise KeyError(rid)


def run(store: Store, state: dict) -> dict:
    rows = []
    written = 0
    for rid in RS.ruleset_ids():
        res = RS.resolve(rid)
        b = RS.ruleset_bytes(res)
        written += store.put_bytes(f"rulesets/{rid}.json", b)
        rows.append({"kind": "ruleset", "id": rid, "sha256": sha256_bytes(b), "file": f"rulesets/{rid}.json",
                     "title": res.get("title"), "ruleset_kind": res.get("kind")})
    # effective design-time rule sets the occurrences record (step 4 names them)
    used = sorted({(o["design_time_ruleset"]["effective"]["base"], tuple(o["design_time_ruleset"]["effective"]["gate"]))
                   for o in state.get("occurrences", {}).values()
                   if (o.get("design_time_ruleset") or {}).get("effective")})
    n_eff = 0
    for base, gate in used:
        if gate == ():
            continue                                        # the authored set itself, written above
        rid, h, b = _effective(base, gate)
        written += store.put_bytes(f"rulesets/{rid}.json", b)
        res = RS.resolve(base, [RS.raw_overlay(GATE_OVERLAY)])
        rows.append({"kind": "ruleset", "id": rid, "sha256": h, "file": f"rulesets/{rid}.json", "title": res.get("title"),
                     "ruleset_kind": "design_time_effective", "base": res["base"],
                     "overlays": [{"id": GATE_OVERLAY, "sha256": o["sha256"]} for o in res["overlays"]]})
        n_eff += 1
    for kid in RS.ranking_ids():
        b = canonical_line(RS.resolve_ranking(kid))
        written += store.put_bytes(f"rulesets/ranking/{kid}.json", b)
        rows.append({"kind": "ranking", "id": kid, "sha256": sha256_bytes(b), "file": f"rulesets/ranking/{kid}.json",
                     "title": RS.raw_ranking(kid).get("title")})
    for lid in RS.label_map_ids():
        b = canonical_line(RS.raw_label_map(lid))
        written += store.put_bytes(f"rulesets/label_map/{lid}.json", b)
        rows.append({"kind": "label_map", "id": lid, "sha256": sha256_bytes(b), "file": f"rulesets/label_map/{lid}.json",
                     "title": RS.raw_label_map(lid).get("title")})
    for oid in RS.overlay_ids():
        b = canonical_line(RS.raw_overlay(oid))
        written += store.put_bytes(f"rulesets/overlay/{oid}.json", b)
        rows.append({"kind": "overlay", "id": oid, "sha256": sha256_bytes(b), "file": f"rulesets/overlay/{oid}.json",
                     "title": RS.raw_overlay(oid).get("title")})
    added = store.table("tables/rulesets.jsonl", lambda r: (r["kind"], r["id"], r["sha256"])).append(rows)
    state["rulesets"] = {r["id"]: r for r in rows if r["kind"] == "ruleset"}
    return {"files": len(rows), "files_written": written, "lines_added": added,
            "rulesets": sum(1 for r in rows if r["kind"] == "ruleset"), "effective_design_time": n_eff,
            "rankings": sum(1 for r in rows if r["kind"] == "ranking"), "label_maps": sum(1 for r in rows if r["kind"] == "label_map"),
            "overlays": sum(1 for r in rows if r["kind"] == "overlay"),
            "hashes": {r["file"]: r["sha256"] for r in rows}}
