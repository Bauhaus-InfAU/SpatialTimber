"""The in-folder checker of a designer run (`scripts/check.py` of a run folder calls `main`; `stc designer check` too).

Ported from the A40-3S batch checker (`check29.py` = E12 `check.py` + R11 + the door-wall wrapper `doorwall_t04.install` +
the 5-try and time-limit guard `cap5_t04.GUARD`), with one change of engine: the drawing is measured completely in memory
by the archive's own measures (`stc.evals.measures.geom`, the Furnisher through E12's `check.furnish_layout`) and judged by
the run's rule set (default `base-2026-10-13`: R12, DOOR version 2 and R13 included) with the gate D1 (a), exactly as the
archive judges it later (the archive completes such a drawing with its designed doors only, AR28). Nothing is inferred: a
room without a door has no door (R13), an interior door is the 2 entries the designer wrote (DOOR version 2).

One requirement beyond the rule set (`judge`, decision AR30): a drawing without an entrance entry (no door with
`"from": "entrance"`) fails, as an R12 failure item of kind `no_entrance_entry`, so it is neither valid nor accepted. The
rule sets do not change: in the library a drawing without an entrance keeps the building's default door (RD6).

    python check.py brief <shape>
    python check.py check ../designs/<shape>/<variant>.layout.json [--final]

What a check does (parent process):

1. **Budget** (DP4, `cap5_t04`): a drawing is grid + legend + doors; a NEW drawing beyond the budget of the shape
   (`cap.per_variant` per variant, `cap.total` per shape; run.json) is refused with `CHECK LIMIT REACHED`, exit code 3,
   nothing logged (the refusal goes to `cap_refused.jsonl`). Re-checking a drawing already checked is free.
2. **Time limit** (DP8): the check runs in a child process; past `check_timeout_s` (30 s) it is killed and the drawing is
   logged as rejected (stage `timeout`, a pinch point suspected), exit code 4; a child that dies without logging is logged
   as rejected (stage `checker_error`).
3. The child measures and judges the drawing, prints the report (`VALID DESIGN`, the `TARGET` line of gate D1 (a), for
   alternatives the agreement with every reference and the other final variants and `ALTERNATIVE ACCEPTED`), appends one
   line to `designs/<shape>/checks.jsonl` and one to `archive_spool/spool.jsonl` (the driver imports the spool into the
   archive with the provenance event), writes `_preview_<variant>.png`, and with `--final` `<variant>.result.json`.

Writes only inside the run folder (the Codex sandbox writes only inside `-C`); the Furnisher is called without the
shared cache for that reason. Reads the vendored sources and the Furnisher clone (read-only).
"""
from __future__ import annotations

import sys

sys.dont_write_bytecode = True

import copy
import datetime as dt
import json
import os
import subprocess
import time
from pathlib import Path

EXIT_CAP = 3
EXIT_TIMEOUT = 4
CHILD_FLAG = "--child"
# the ranking of the best failed drawing (5-try cap, gate exceptions; decision AR29): v3 plus R13 and DOOR version 2
EXCEPTION_RANKING = "exception-v4"
NO_ENTRANCE_KIND = "no_entrance_entry"
NO_ENTRANCE_MESSAGE = ("R12 the drawing has no entrance entry (no door with \"from\": \"entrance\"): draw the entrance as 2 consecutive "
                       "cell sides on the door wall (d on the board); a drawing without one fails (AR30), even though the check "
                       "would otherwise use the building's default door")


# ------------------------------------------------------------------------------------------------------- run folder ---

def now() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def load_json(p):
    with open(p, encoding="utf-8") as fh:
        return json.load(fh)


def load_run(run_dir) -> dict:
    return load_json(Path(run_dir) / "run.json")


def load_shape(run_dir, rid: str) -> dict:
    return load_json(Path(run_dir) / "shapes" / f"{rid}.shape.json")


def load_shape_block(run_dir, rid: str) -> dict | None:
    p = Path(run_dir) / "shapes" / f"{rid}.shape_measure.json"
    return load_json(p) if p.exists() else None


def drawing_key(grid, legend, doors) -> str:
    return json.dumps([grid, legend, doors or []], sort_keys=True)


def checks_path(run_dir, rid: str) -> Path:
    return Path(run_dir) / "designs" / rid / "checks.jsonl"


def read_checks(run_dir, rid: str) -> list[dict]:
    p = checks_path(run_dir, rid)
    if not p.exists():
        return []
    out = []
    with open(p, encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
    return out


def checked_drawings(run_dir, rid: str, variant: str | None = None, limit: int | None = None) -> list[tuple[str, dict]]:
    """Distinct drawings checked for a shape, in log order: [(key, first log entry)] (cap5_t04.checked_drawings)."""
    out, seen = [], set()
    for e in read_checks(run_dir, rid):
        k = drawing_key(e.get("grid"), e.get("legend"), e.get("doors"))
        if k in seen:
            continue
        seen.add(k)
        if variant is not None and e.get("variant") != variant:
            continue
        out.append((k, e))
        if limit is not None and len(out) >= limit:
            break
    return out


def _append_line(p: Path, obj: dict) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(obj, ensure_ascii=False) + "\n")


# ------------------------------------------------------------------------------------------------------- the budget ---

def budget_state(run: dict, run_dir, rid: str, variant: str, key: str) -> dict:
    cap = run["shapes"][rid]["cap"]
    seen, seen_var = [], []
    for k, e in checked_drawings(run_dir, rid):
        seen.append(k)
        if e.get("variant") == variant:
            seen_var.append(k)
    new = key not in seen
    refused = new and (len(seen) >= cap["total"] or len(seen_var) >= cap["per_variant"])
    return {"new": new, "refused": refused, "used_variant": len(seen_var), "used_shape": len(seen), "cap": cap,
            "number": (len(seen) + 1) if new else seen.index(key) + 1}


# ------------------------------------------------------------------------------------------------------ measuring ---

def validate_layout(run: dict, lay) -> list[str]:
    """Problems that stop a check before it runs (not logged as a drawing)."""
    if not isinstance(lay, dict):
        return ["the layout file is not a JSON object"]
    rid, var = lay.get("shape_id"), lay.get("variant")
    if rid not in run["shapes"]:
        return [f"shape_id {rid!r} is not a shape of this run ({', '.join(run['shapes'])})"]
    if var not in run["shapes"][rid]["variants"]:
        return [f"variant {var!r} is not asked for {rid} in this run (asked: {', '.join(run['shapes'][rid]['variants'])})"]
    if not isinstance(lay.get("grid"), list) or not isinstance(lay.get("legend"), dict):
        return ["the layout needs `grid` (a list of strings) and `legend` (an object)"]
    if not isinstance(lay.get("doors", []), list):
        return ["`doors` must be a list"]
    bad = []
    for k, d in enumerate(lay.get("doors") or []):
        at = d.get("at") if isinstance(d, dict) else None
        if not (isinstance(d, dict) and isinstance(d.get("room"), str) and isinstance(d.get("from"), str)
                and isinstance(at, list) and len(at) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in at)):
            bad.append(f"doors[{k}] must be {{\"room\": <char>, \"from\": <char or \"entrance\">, \"at\": [x, y] (numbers)}}, got {json.dumps(d)[:80]}")
    return bad


def measure(shape: dict, shape_block: dict | None, lay: dict) -> dict:
    """The drawing measured in memory: drawing record (hash, symmetry), geom record, Furnisher report, measure dict.
    Raises on malformed input that E12's parse does not catch."""
    from ..archive import doors as D
    from ..archive.add import drawing_record
    from ..evals.measures import furn as FN
    from ..evals.measures import geom as GM
    T = D.Toolkit.get()
    ctx = D.shape_ctx(shape)
    draw = {"grid": list(lay["grid"]), "legend": dict(lay["legend"]), "doors": [dict(d) for d in (lay.get("doors") or [])]}
    out = {"hash": None, "sym": None, "parse_errors": None, "g": None, "rep": None, "raw": None, "fres": None, "m": None}
    owner, errs = T.C.parse(ctx, draw)
    if not errs:
        bad = [t for t in draw["legend"].values() if t not in T.rules.ROOM_TYPES]
        if bad:
            errs = [f"unknown room type {t}; use {T.rules.ROOM_TYPES}" for t in bad]
    if errs:
        out["parse_errors"] = list(errs)[:20]
        return out
    rec = drawing_record(dict(draw, outline_key=shape["outline_key"], apt_type=shape["type"], doors_known=True), shape["type"])
    sym = T.A.canonical(draw, shape["outline_key"], True)["sym_from_stored"]
    out.update(hash=rec["hash"], layout_hash=rec["layout_hash"], sym=sym, drawing=rec)
    pl = GM.pl_id(rec["hash"], shape["shape_id"], sym)
    g = GM.record(pl, rec["hash"], rec["hash"], shape, sym, rec, GM.version())
    out["g"] = g
    fres, nc = FN.furnisher_input(rec, shape, sym, g)
    rep = raw = req = None
    if fres is not None:
        rep, raw = T.C.furnish_layout(ctx, fres)
        if rep.get("error"):
            rep2, raw2 = T.C.furnish_layout(ctx, fres)
            if not rep2.get("error"):
                rep, raw = rep2, raw2
        rep = json.loads(json.dumps(rep))
        req = FN.request_of(fres, shape["type"])
    out.update(rep=rep, raw=raw, fres=fres)
    frec = FN.record_from_report({"pl_id": pl, "hash": rec["hash"], "drawn_hash": rec["hash"], "shape_id": shape["shape_id"],
                                  "sym": sym, "version": "in-memory"}, g, fres, nc, req, FN.request_sha256(req) if req else None, rep)
    m = {k: copy.deepcopy(g[k]) for k in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if k in g}
    if shape_block is not None:
        m["shape"] = copy.deepcopy(shape_block)
    FN.attach(m, frec)
    m.setdefault("placement", {}).update({"pl_id": pl, "sym": sym, "shape_id": shape["shape_id"], "hash": rec["hash"],
                                          "drawn_hash": rec["hash"], "in_archive": False})
    out["m"] = m
    return out


def evaluate(ruleset_doc: dict, m: dict) -> dict:
    from ..evals import rules as R
    return R.compile_ruleset(ruleset_doc).evaluate(copy.deepcopy(m))


def entrance_required(ruleset_doc: dict, result: dict, m: dict) -> dict:
    """AR30: a drawing without an entrance entry fails the designer's check. Adds an R12 failure item (kind
    `no_entrance_entry`, deficit 1.0, `source` the designer check) to the rule-set result, so the drawing is neither valid
    nor through the gate; the rule set itself is unchanged. A drawing with entrance entries is returned as it is."""
    if ((m.get("apartment") or {}).get("entrance_entries") or 0) > 0:
        return result
    item = {"kind": NO_ENTRANCE_KIND, "deficit": 1.0, "source": "designer check (AR30)", "message": NO_ENTRANCE_MESSAGE}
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


def judge(ruleset_doc: dict, m: dict) -> dict:
    """The designer's verdict on a measured drawing: the rule set's result plus the entrance requirement (AR30)."""
    return entrance_required(ruleset_doc, evaluate(ruleset_doc, m), m)


# --------------------------------------------------------------------------------------------------------- report ---

def _fmt_val(v):
    if isinstance(v, float):
        return f"{v:g}"
    return json.dumps(v) if isinstance(v, (list, dict)) else str(v)


def _leaves(node, out: dict) -> dict:
    if isinstance(node, dict):
        if "measure" in node and "op" in node:
            out.setdefault(node["measure"], (node["op"], node.get("param")))
        for k in ("all", "any"):
            for n in node.get(k) or []:
                _leaves(n, out)
        if "not" in node:
            _leaves(node["not"], out)
    return out


def _value(path: str, it: dict, m: dict, rooms: dict, doors: list):
    scope, _, field = path.partition(".")
    field = field.split("[")[0]
    if scope == "door" and isinstance(it.get("door"), int) and it["door"] < len(doors):
        return doors[it["door"]].get(field)
    if scope == "room" and it.get("room") in rooms:
        return rooms[it["room"]].get(field)
    if scope in ("apartment", "shape", "parse"):
        node = m.get(scope) or {}
        for k in field.split("."):          # H198: a dotted leaf (apartment.furn2.complete) read to its end, not printed as None
            node = node.get(k) if isinstance(node, dict) else None
        return node
    return None


def rule_messages(ruleset_doc: dict, result: dict, m: dict) -> list[str]:
    """One line per failing item: the rule's own message where the evaluator gives one (R8, R13; R12 with the
    door-wall check's messages), else `<rule> v<version> (<title>) <room or door>: <measure> <value> (needs <op>
    <param>)` for every failed condition."""
    rules_by = {(r["rule"], r.get("version")): r for r in ruleset_doc.get("rules", [])}
    rooms = {r["char"]: r for r in m.get("rooms") or []}
    doors = m.get("doors") or []
    out = []
    for rid, x in result["rules"].items():
        if x["status"] != "fail":
            continue
        if rid == "R12":
            fails = (m.get("apartment") or {}).get("entrance_fails") or []
            out += [f"FAIL {f}" for f in fails]
            if fails:
                continue
        for it in (x.get("items") or [{}])[:12]:
            if it.get("message"):
                out.append(f"FAIL {it['message']}")
                continue
            rule = rules_by.get((rid, it.get("version"))) or {}
            leaves = _leaves(rule, {})
            who = ""
            if isinstance(it.get("door"), int):
                d = doors[it["door"]] if it["door"] < len(doors) else {}
                n = d.get("n_entries")
                who = (f" {d.get('kind', '')} door of room '{d.get('room')}' from '{d.get('from')}' ({n} entr{'y' if n == 1 else 'ies'}"
                       f" at {d.get('at')})")
            elif "room" in it:
                who = f" room '{it['room']}' ({(rooms.get(it['room']) or {}).get('type', '?')})"
            elif "pair" in it:
                who = f" rooms {it['pair']}"
            parts = []
            for f in it.get("failed") or []:
                if isinstance(f, str) and f in leaves:
                    op, param = leaves[f]
                    parts.append(f"{f} {_fmt_val(_value(f, it, m, rooms, doors))} (needs {op} {_fmt_val(param)})")
                elif isinstance(f, str) and f.startswith("ruleset:"):
                    parts.append(f"the rule set's {f.split(':', 1)[1]} rules do not all pass")
                else:
                    parts.append(_fmt_val(f))
            if not parts and ("value" in it or "param" in it):
                parts.append(f"value {_fmt_val(it.get('value'))}, needs {_fmt_val(it.get('param'))}")
            ver = f" v{it['version']}" if it.get("version") is not None else ""
            out.append(f"FAIL {rid}{ver} ({rule.get('title', '')}){who}" + (": " + "; ".join(parts) if parts else ""))
    return out


def report_lines(run: dict, rid: str, lay: dict, meas: dict, result: dict | None, alt: dict | None, budget: dict,
                 ruleset_doc: dict, secs: float) -> list[str]:
    var = lay.get("variant")
    L = [f"CHECK {rid} {var}  (drawing {budget['number']} of {budget['cap']['per_variant']} for this variant"
         f"{', re-check, free' if not budget['new'] else ''}; rule set {run['ruleset']['id']})"]
    if meas["parse_errors"]:
        L += [f"FAIL parse: {e}" for e in meas["parse_errors"]]
        L.append("VALID DESIGN: NO")
        return L
    m = meas["m"]
    ap = m.get("apartment") or {}
    L.append(f"rooms: " + ", ".join(f"{r['char']} {r['type']} {r['area_m2']:g} m2" for r in m.get("rooms") or []))
    L.append(f"entrance: {ap.get('entrance_source')} {ap.get('entrance_sides')} into room '{ap.get('entrance_room')}' "
             f"({ap.get('entrance_room_type')})")
    msgs = rule_messages(ruleset_doc, result, m)
    L += msgs
    for rid_nc in result.get("not_computable") or []:
        L.append(f"NOT COMPUTABLE {rid_nc}: {result['rules'][rid_nc].get('not_computable')}")
    fa = ap.get("furnisher")
    if fa:
        L.append(f"Furnisher: apartment score {fa.get('score')}, every room complete: {fa.get('complete')}"
                 + (f", error {fa.get('error')}" if fa.get("error") else ""))
        for r in m.get("rooms") or []:
            f = r.get("furnisher")
            if f:
                miss = f" missing {f['missing_steps']}" if f.get("missing_steps") else ""
                L.append(f"  {r['char']} {r['type']}: score {f.get('score')}, complete {f.get('complete')}{miss}")
    else:
        L.append(f"Furnisher not run: {(m.get('not_computable') or {}).get('apartment.furnisher', 'not computable')}")
    valid = result["valid"] == "pass"
    target = valid and result["gate"] == "pass"
    L.append(f"VALID DESIGN: {'YES' if valid else 'NO'}")
    L.append(f"TARGET (gate D1 (a): every furnished room complete and apartment score >= {run['gate_score']:g}): "
             f"{'PASS' if target else 'FAIL'}" + ("" if target or not valid else " (not accepted, even though VALID DESIGN says YES)"))
    if alt is not None:
        L.append("ALTERNATIVE:")
        for a in alt["agreements"]:
            L.append(f"  agreement with {a['with']}: {a['agreement']:.4f} ({'distinct' if a['distinct'] else 'too similar'}, limit {run['agreement_threshold']:g})")
        if not alt["agreements"]:
            L.append("  no reference to compare with")
        L.append(f"ALTERNATIVE ACCEPTED: {'YES' if alt['accepted'] else 'NO'}")
    L.append(f"(check {secs:.1f} s)")
    return L


# ----------------------------------------------------------------------------------------------------- alternatives ---

def alternative_test(run: dict, run_dir, rid: str, shape: dict, lay: dict, valid_gate: bool) -> dict | None:
    """Agreement with every reference (ref_i*.layout.json) and with the other final variants of the shape that were
    accepted; accepted = valid, gate and every agreement below the threshold (rankings.distinct)."""
    if run["kind"] != "alternatives":
        return None
    from ..evals import rankings as K
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    lab = K.type_labels(lay, W, H)
    syms = K.outline_symmetries(lab, W, H, cells)
    d = Path(run_dir) / "designs" / rid
    others = []
    for ref in run["shapes"][rid].get("references") or []:
        p = d / f"{ref['name']}.layout.json"
        if p.exists():
            others.append((ref["name"], load_json(p)))
    for v in run["shapes"][rid]["variants"]:
        if v == lay.get("variant"):
            continue
        p = d / f"{v}.result.json"
        if p.exists():
            r = load_json(p)
            if r.get("outcome", {}).get("accepted"):
                others.append((f"final {v}", r["layout"]))
    ags = []
    for name, o in others:
        ok, ag = K.distinct(lab, K.type_labels(o, W, H), W, H, threshold=run["agreement_threshold"], syms=syms)
        ags.append({"with": name, "agreement": ag, "distinct": ok})
    return {"agreements": ags, "accepted": bool(valid_gate and all(a["distinct"] for a in ags))}


# --------------------------------------------------------------------------------------------------------- preview ---

def write_preview(shape: dict, meas: dict, path: Path, title: str) -> str | None:
    """PNG of the plan (rooms, doors, windows, furniture where the Furnisher ran) through E10's `render.render_svg`
    and E12's `svg_to_png` (vendored, read-only). A failure never fails the check."""
    try:
        from ..archive import doors as D
        T = D.Toolkit.get()
        g, fres = meas["g"], meas["fres"]
        if g is None or fres is None:
            return None
        lay = D.placed_layout(meas["drawing"], meas["sym"])
        H = shape["H"]
        cells = {}
        for r, row in enumerate(lay["grid"]):
            for x, ch in enumerate(row):
                if ch != "#":
                    cells.setdefault(ch, []).append([x, H - 1 - r])
        by = {r["char"]: r for r in g["rooms"]}
        rooms = [dict(fr, cells=cells.get(ch, []), entered_from=by[ch].get("entered_from"), L=(by[ch].get("corners") or 4) > 4)
                 for ch, fr in fres["rooms"].items()]
        svg = T.C.render.render_svg(D.shape_ctx(shape), {"rooms": rooms}, title,
                                    furn=meas["raw"] if meas.get("raw") and "rooms" in meas["raw"] else None)
        T.C.svg_to_png(svg, str(path))
        return str(path)
    except Exception as e:   # noqa: BLE001
        return f"(preview not written: {e!r})"


# ------------------------------------------------------------------------------------------------------ the child ---

def _outcome(result: dict | None, meas: dict, alt: dict | None, stage: str) -> dict:
    if result is None:
        return {"valid": False, "gate": False, "target": False, "stage": stage, "failed": ["parse"] if stage == "parse" else [],
                "score": None, "complete": None, "accepted": False}
    fa = ((meas["m"] or {}).get("apartment") or {}).get("furnisher") or {}
    valid = result["valid"] == "pass"
    gate = result["gate"] == "pass"
    return {"valid": valid, "gate": gate, "target": valid and gate, "stage": stage, "failed": list(result.get("failed") or []),
            "not_computable": list(result.get("not_computable") or []), "score": fa.get("score"), "complete": fa.get("complete"),
            "accepted": (alt["accepted"] if alt is not None else (valid and gate)),
            "agreements": None if alt is None else [{k: (round(v, 6) if isinstance(v, float) else v) for k, v in a.items()} for a in alt["agreements"]]}


def log_check(run_dir, rid: str, lay: dict, outcome: dict, final: bool, secs: float, number: int, meas: dict | None,
              messages: list[str]) -> dict:
    """One line in checks.jsonl and one in the spool (the same record)."""
    rec = {"time": now(), "shape_id": rid, "variant": lay.get("variant"), "check_number": number, "final": bool(final),
           **{k: outcome.get(k) for k in ("valid", "gate", "target", "accepted", "stage", "score", "complete", "failed")},
           "fails": messages[:40], "check_seconds": round(secs, 2),
           "drawing_hash": (meas or {}).get("hash"), "sym": (meas or {}).get("sym"),
           "grid": lay.get("grid"), "legend": lay.get("legend"), "doors": lay.get("doors") or [], "concept": lay.get("concept"),
           "agreements": outcome.get("agreements")}
    _append_line(checks_path(run_dir, rid), rec)
    _append_line(Path(run_dir) / "archive_spool" / "spool.jsonl", dict(rec, spool_format=1, outcome=outcome))
    return rec


def child_check(run_dir, path: str, final: bool) -> int:
    run = load_run(run_dir)
    lay = load_json(path)
    rid = lay["shape_id"]
    t0 = time.time()
    shape = load_shape(run_dir, rid)
    block = load_shape_block(run_dir, rid)
    ruleset_doc = load_json(Path(run_dir) / "ruleset.json")
    key = drawing_key(lay.get("grid"), lay.get("legend"), lay.get("doors"))
    budget = budget_state(run, run_dir, rid, lay["variant"], key)
    meas = measure(shape, block, lay)
    result = alt = None
    if meas["parse_errors"]:
        stage = "parse"
    else:
        result = judge(ruleset_doc, meas["m"])
        stage = "complete" if (meas["m"]["apartment"] or {}).get("structure_ok") else "structure"
        alt = alternative_test(run, run_dir, rid, shape, lay, result["valid"] == "pass" and result["gate"] == "pass")
    secs = time.time() - t0
    lines = report_lines(run, rid, lay, meas, result, alt, budget, ruleset_doc, secs)
    print("\n".join(lines), flush=True)
    outcome = _outcome(result, meas, alt, stage)
    fails = [x for x in lines if x.startswith("FAIL")]
    d = Path(run_dir) / "designs" / rid
    log_check(run_dir, rid, lay, outcome, final, secs, budget["number"], meas, fails)
    pv = write_preview(shape, meas, d / f"_preview_{lay['variant']}.png",
                       [f"{rid} {lay['variant']} preview", f"score {outcome.get('score')}  valid {outcome['valid']}  target {outcome['target']}"])
    if pv:
        print(f"preview: {pv}")
    if final:
        res = {"shape_id": rid, "variant": lay["variant"], "concept": lay.get("concept"), "time": now(), "drawing_hash": meas.get("hash"),
               "sym": meas.get("sym"), "outcome": outcome, "fails": fails, "layout": {k: lay.get(k) for k in ("shape_id", "variant", "concept", "legend", "grid", "doors")}}
        with open(d / f"{lay['variant']}.result.json", "w", encoding="utf-8", newline="\n") as fh:
            json.dump(res, fh, indent=1, ensure_ascii=False)
        print(f"saved {d / (lay['variant'] + '.result.json')}")
    return 0


# ----------------------------------------------------------------------------------------------------- the parent ---

def log_failure(run_dir, lay: dict, final: bool, stage: str, msg: str, secs: float, number: int) -> None:
    outcome = {"valid": False, "gate": False, "target": False, "accepted": False, "stage": stage, "failed": [stage], "score": None,
               "complete": None}
    log_check(run_dir, lay["shape_id"], lay, outcome, final, secs, number, None, [f"FAIL {msg}"])


def parent_check(run_dir, path: str, final: bool) -> int:
    run = load_run(run_dir)
    try:
        lay = load_json(path)
    except (OSError, json.JSONDecodeError) as e:
        print(f"CHECK NOT RUN: the layout file cannot be read ({e}). Fix the JSON and check again.")
        return 2
    probs = validate_layout(run, lay)
    if probs:
        print("CHECK NOT RUN: " + "; ".join(probs))
        return 2
    rid, var = lay["shape_id"], lay["variant"]
    key = drawing_key(lay.get("grid"), lay.get("legend"), lay.get("doors"))
    b = budget_state(run, run_dir, rid, var, key)
    if b["refused"]:
        print(f"CHECK LIMIT REACHED: {rid} {var} has used its budget of {b['cap']['per_variant']} checked drawings per variant "
              f"({b['used_variant']} used for {var}, {b['used_shape']} of {b['cap']['total']} for the shape). This drawing was NOT "
              "checked, logged or saved. Stop drawing for this variant; save your best checked drawing with --final (allowed, it is "
              "already checked) and write NOTES.md.")
        _append_line(Path(run_dir) / "designs" / rid / "cap_refused.jsonl",
                     {"time": now(), "variant": var, "final": bool(final), "used_variant": b["used_variant"], "used_shape": b["used_shape"],
                      "cap": b["cap"]})
        return EXIT_CAP
    p = checks_path(run_dir, rid)
    before = len(read_checks(run_dir, rid))
    cmd = [run.get("python") or sys.executable, "-m", "stc.designer.check", CHILD_FLAG, "--run", str(run_dir), "check", str(path)]
    if final:
        cmd.append("--final")
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    limit = float(run.get("check_timeout_s") or 30)
    t0 = time.time()
    try:
        r = subprocess.run(cmd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=limit)
    except subprocess.TimeoutExpired:
        secs = time.time() - t0
        msg = f"checker timeout after {secs:.0f} s (limit {limit:g} s), pinch point suspected: a room may touch itself at a corner"
        print(f"CHECK {rid} {var}\nFAIL {msg}\nVALID DESIGN: NO")
        log_failure(run_dir, lay, final, "timeout", msg, secs, b["number"])
        return EXIT_TIMEOUT
    sys.stdout.write(r.stdout)
    if r.stderr.strip():
        sys.stderr.write(r.stderr)
    if r.returncode != 0 and len(read_checks(run_dir, rid)) == before:
        tail = (r.stderr or "").strip().splitlines()[-1:] or ["no message"]
        msg = f"checker error ({tail[0][:200]})"
        print(f"FAIL {msg}\nVALID DESIGN: NO")
        log_failure(run_dir, lay, final, "checker_error", msg, time.time() - t0, b["number"])
        return 1
    return r.returncode


def brief(run_dir, rid: str) -> int:
    from .board import brief_text
    run = load_run(run_dir)
    if rid not in run["shapes"]:
        print(f"shape {rid!r} is not a shape of this run ({', '.join(run['shapes'])})")
        return 2
    s = run["shapes"][rid]
    print(brief_text(load_shape(run_dir, rid), rid, {"brief": run.get("brief"), "n_apartments": s.get("n_apartments")}))
    return 0


def main(argv=None, run_dir=None) -> int:
    import argparse
    argv = list(sys.argv[1:] if argv is None else argv)
    child = CHILD_FLAG in argv
    if child:
        argv.remove(CHILD_FLAG)
    ap = argparse.ArgumentParser(prog="check.py", description="the designer's checker of a run folder")
    ap.add_argument("--run", default=run_dir, help="the run folder (default: the folder above scripts/)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("brief")
    b.add_argument("shape")
    c = sub.add_parser("check")
    c.add_argument("layout")
    c.add_argument("--final", action="store_true")
    a = ap.parse_args(argv)
    rd = Path(a.run or Path(__file__).resolve().parent.parent)
    if a.cmd == "brief":
        return brief(rd, a.shape)
    path = os.path.abspath(a.layout)
    if child:
        return child_check(rd, path, a.final)
    return parent_check(rd, path, a.final)


if __name__ == "__main__":
    sys.exit(main())
