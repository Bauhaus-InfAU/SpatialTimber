"""The optional SQLite index (archive_design.md section 1, "Optional SQLite index"): `archive/index.sqlite`, gitignored,
rebuilt from the files in seconds, never authoritative.

Tables: `drawings`, `shapes`, `shape_links`, `placements`, `occurrences` (flattened: who, model, prompt template, the
design-time rule set and gate, time, the logged outcome and the design-time check), `room_measures` (pl_id, room char,
type and every scalar room measure of the measure versions indexed), `apt_measures` (pl_id and every scalar apartment
measure), `verdicts`, `picks`, `meta` (what was indexed: measure versions, counts) and `status_cache` (rule-set hash, measure versions, pl_id, passes, failed rule ids, not computable rule
ids). Lists and facets for the viewer come from here; rules themselves are evaluated by the one Python evaluator
(`stc.evals.rules`) and their results cached here by (rule-set hash, measure versions).

`build(home)` rebuilds every table except `status_cache` from the files (the cache is kept unless `keep_cache=False`;
its rows are keyed by the measure versions, so a cache from other measures is never read). `cache_status(home,
ruleset)` evaluates a rule set over every placement (or the ones given) and writes its rows; `cached_status` reads them.
"""
from __future__ import annotations

import json
import sqlite3
import time
from pathlib import Path

from ..evals import rulesets as RS
from ..evals.status import Archive, Evaluator, Status

INDEX_NAME = "index.sqlite"
SCALAR = (str, int, float, bool, type(None))


def index_path(home) -> Path:
    a = Archive(home)
    return a.root / INDEX_NAME


def _scalars(d: dict, skip=()) -> dict:
    return {k: v for k, v in d.items() if isinstance(v, SCALAR) and k not in skip}


def _create(con: sqlite3.Connection, name: str, cols: list[str], pk: list[str] | None = None) -> None:
    q = ", ".join(f'"{c}"' for c in cols)
    if pk:
        q += ", PRIMARY KEY (" + ", ".join(f'"{c}"' for c in pk) + ")"
    con.execute(f'CREATE TABLE "{name}" ({q})')


def _insert(con, name: str, cols: list[str], rows: list[tuple]) -> None:
    con.executemany(f'INSERT INTO "{name}" VALUES ({", ".join("?" for _ in cols)})', rows)


def _val(v):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, SCALAR):
        return v
    return json.dumps(v, sort_keys=True, ensure_ascii=False)


def _dynamic(con, name: str, fixed: list[str], rows: list[dict], pk: list[str]) -> int:
    cols = list(fixed)
    seen = set(cols)
    for r in rows:
        for k in r:
            if k not in seen:
                seen.add(k)
                cols.append(k)
    _create(con, name, cols, pk)
    _insert(con, name, cols, [tuple(_val(r.get(c)) for c in cols) for r in rows])
    return len(rows)


STATUS_COLS = ["ruleset_hash", "measure_versions", "pl_id", "ruleset_id", "passes", "failed", "not_computable", "valid", "gate"]


def _ensure_cache(con) -> None:
    con.execute('CREATE TABLE IF NOT EXISTS "status_cache" (' + ", ".join(f'"{c}"' for c in STATUS_COLS)
                + ', PRIMARY KEY ("ruleset_hash", "measure_versions", "pl_id"))')


def build(home, keep_cache: bool = True, versions: dict | None = None) -> dict:
    """Rebuild the index from the archive files. Returns counts and the seconds taken."""
    t0 = time.time()
    a = Archive(home, versions)
    path = a.root / INDEX_NAME
    con = sqlite3.connect(str(path))
    try:
        names = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
        for n in names:
            if n == "status_cache" and keep_cache:
                continue
            con.execute(f'DROP TABLE "{n}"')
        counts = {}
        # drawings and shapes (scalar fields of the files)
        drows = []
        for p in a.drawing_files():           # archive and the rebuildable cache (AR25)
            d = json.loads(p.read_bytes().decode("utf-8"))
            r = _scalars(d)
            r["completed_from"] = d.get("completed_from")
            r["derived"] = bool(d.get("derived"))
            drows.append(r)
        counts["drawings"] = _dynamic(con, "drawings", ["hash"], drows, ["hash"])
        srows = [dict(_scalars(json.loads(p.read_bytes().decode("utf-8"))), has_door_wall=json.loads(p.read_bytes().decode("utf-8")).get("door_wall") is not None)
                 for p in sorted((a.root / "shapes").rglob("*.json"))]
        counts["shapes"] = _dynamic(con, "shapes", ["shape_id"], srows, ["shape_id"])
        counts["shape_links"] = _dynamic(con, "shape_links", ["shape_id", "brief", "version", "record"],
                                         [_scalars(l) for l in a.shape_links], [])
        prow = []
        for k, p in sorted(a.placements.items()):
            dc = p.get("door_completion") or {}
            prow.append({"pl_id": k, "hash": p["hash"], "drawn_hash": p["drawn_hash"], "shape_id": p["shape_id"], "sym": p["sym"],
                         "drawn_sym": p.get("drawn_sym"), "completed": p.get("completed"), "door_category": dc.get("category"),
                         "door_subcategory": dc.get("subcategory"), "n_sources": len(p.get("sources") or [])})
        counts["placements"] = _dynamic(con, "placements", ["pl_id"], prow, ["pl_id"])
        orow = []
        for oid, o in sorted(a.occurrences.items()):
            who, dts, proto = o.get("who") or {}, o.get("design_time_ruleset") or {}, o.get("protocol") or {}
            lg = ((o.get("outcome") or {}).get("logged") or {})
            dtc = o.get("design_time_check") or {}
            eff = dts.get("effective") or {}
            orow.append({"occ_id": oid, "archive": o.get("archive"), "time": o.get("time"), "kind": o.get("kind"), "source": o.get("source"),
                         "hash": o["hash"], "shape_id": o.get("shape_id"), "sym": o.get("sym"), "record": (o.get("record") or {}).get("id"),
                         "pl_id": a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym")),
                         "designer_kind": who.get("designer_kind"), "agent": who.get("agent"), "model": who.get("model"),
                         "tool": who.get("tool"), "effort": who.get("reasoning_effort") or who.get("effort"),
                         "prompt_template": (o.get("inputs") or {}).get("prompt_template"),
                         "design_time_ruleset": dts.get("id"), "design_time_ruleset_effective": eff.get("id"),
                         "design_time_ruleset_hash": eff.get("hash"), "gate": ",".join((proto.get("gate") or {}).get("rules") or []),
                         "try_cap": proto.get("try_cap"), "check_timeout_s": proto.get("check_timeout_s"),
                         "logged_valid": lg.get("valid"), "logged_score": lg.get("score"), "logged_stage": lg.get("stage"),
                         "design_time_status": dtc.get("status"), "rejected_because": dtc.get("rejected_because")})
        counts["occurrences"] = _dynamic(con, "occurrences", ["occ_id"], orow, ["occ_id"])
        # measures
        mv = a.measure_versions()
        room_rows, apt_rows = [], []
        g = a.measures("geom")
        for k in sorted(a.placements):
            if k not in g:
                continue
            m = a.measure_dict(k)
            for r in m.get("rooms") or []:
                rr = {"pl_id": k, **_scalars(r)}
                f = r.get("furnisher")
                if isinstance(f, dict):
                    rr.update({f"furnisher_{x}": f.get(x) for x in ("score", "complete", "error")})
                room_rows.append(rr)
            ap = {"pl_id": k, "parse_ok": (m.get("parse") or {}).get("ok"), **_scalars(m.get("apartment") or {})}
            f = (m.get("apartment") or {}).get("furnisher")
            if isinstance(f, dict):
                ap.update({f"furnisher_{x}": f.get(x) for x in ("score", "complete", "error", "incomplete_rooms")})
            apt_rows.append(ap)
        counts["room_measures"] = _dynamic(con, "room_measures", ["pl_id", "char"], room_rows, ["pl_id", "char"])
        counts["apt_measures"] = _dynamic(con, "apt_measures", ["pl_id"], apt_rows, ["pl_id"])
        vrows = []
        for v in a.verdicts:
            t = v.get("target") or {}
            vrows.append({"verdict_id": v["verdict_id"], "kind": v["kind"], "level": t.get("level"), "hash": t.get("hash"),
                          "shape_id": t.get("shape_id"), "sym": t.get("sym"),
                          "pl_id": a.pl_of_drawn(t.get("hash"), t.get("shape_id"), t.get("sym")) if t.get("level") == "placement" else None,
                          "refers_to": v.get("refers_to"), "who": v.get("who"), "when": v.get("when"), "rule": v.get("rule"), "text": v.get("text")})
        counts["verdicts"] = _dynamic(con, "verdicts", ["verdict_id"], vrows, ["verdict_id"])
        krows = [{"pick_id": p["pick_id"], "brief": p["brief"], "record": p["record"], "slot": p.get("slot"), "pl_id": p.get("pl_id"),
                  "ranking_version": p.get("ranking_version"), "current": p.get("current"), "pick": p["pick"].get("pick"),
                  "applied": p["pick"].get("applied")} for p in a.picks]
        counts["picks"] = _dynamic(con, "picks", ["pick_id"], krows, ["pick_id"])
        _create(con, "meta", ["key", "value"], ["key"])
        _insert(con, "meta", ["key", "value"], [("measure_versions", json.dumps(mv, sort_keys=True)), ("counts", json.dumps(counts, sort_keys=True))])
        _ensure_cache(con)
        con.commit()
    finally:
        con.close()
    return {"path": str(path), "counts": counts, "measure_versions": mv, "seconds": round(time.time() - t0, 2)}


def _mv_key(mv: dict) -> str:
    return json.dumps(mv, sort_keys=True, separators=(",", ":"))


def cache_status(home, ruleset: str | dict, overlays: list[dict] | tuple = (), pl_ids=None, versions: dict | None = None,
                 evaluator: Evaluator | None = None) -> dict:
    """Evaluate a rule set (an id in the archive or a resolved dict; overlays applied) over placements and write the
    results into `status_cache`. Returns the rule-set id and hash, the counts and the seconds taken."""
    t0 = time.time()
    a = Archive(home, versions)
    ev = evaluator or Evaluator(a)
    doc = a.ruleset(ruleset) if isinstance(ruleset, str) else ruleset
    for ov in overlays:
        doc = RS.apply_overlay(doc, ov)
    h, _ = ev.compiled(doc)
    mv = _mv_key(a.measure_versions())
    ids = sorted(pl_ids) if pl_ids is not None else sorted(k for k in a.placements if k in a.measures("geom"))
    rows = []
    n_pass = 0
    for k in ids:
        r = ev.evaluate(doc, k)
        n_pass += bool(r["passed"])
        rows.append((h, mv, k, doc["ruleset"], int(bool(r["passed"])), json.dumps(r["failed"]), json.dumps(r["not_computable"]),
                     r["valid"], r["gate"]))
    con = sqlite3.connect(str(a.root / INDEX_NAME))
    try:
        _ensure_cache(con)
        con.executemany(f'INSERT OR REPLACE INTO "status_cache" VALUES ({", ".join("?" for _ in STATUS_COLS)})', rows)
        con.commit()
    finally:
        con.close()
    return {"ruleset": doc["ruleset"], "hash": h, "placements": len(ids), "passed": n_pass, "seconds": round(time.time() - t0, 2)}


def cached_status(home, ruleset_hash: str, versions: dict | None = None) -> dict[str, dict]:
    """{pl_id: {passes, failed, not_computable}} of a rule-set hash at the archive's measure versions."""
    a = Archive(home, versions)
    mv = _mv_key(a.measure_versions())
    con = sqlite3.connect(str(a.root / INDEX_NAME))
    try:
        _ensure_cache(con)
        cur = con.execute('SELECT pl_id, passes, failed, not_computable FROM status_cache WHERE ruleset_hash = ? AND measure_versions = ?',
                          (ruleset_hash, mv))
        return {r[0]: {"passes": bool(r[1]), "failed": json.loads(r[2]), "not_computable": json.loads(r[3])} for r in cur}
    finally:
        con.close()


def table_digest(home, exclude=("status_cache",)) -> dict[str, str]:
    """sha256 of every index table's rows (sorted), for tests that check what a step changed."""
    import hashlib
    a = Archive(home)
    con = sqlite3.connect(str(a.root / INDEX_NAME))
    try:
        out = {}
        for (n,) in con.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"):
            if n in exclude:
                continue
            rows = sorted(json.dumps(list(r), default=str) for r in con.execute(f'SELECT * FROM "{n}"'))
            out[n] = hashlib.sha256("\n".join(rows).encode("utf-8")).hexdigest()
        return out
    finally:
        con.close()


# ---- archive/INDEX.md (T006) ---------------------------------------------------------------------------------------------

BASE_RULESET = "base-2026-10-13"
# The section "Interiors per shape, per brief" counted each frozen brief's library under its release rule set; the
# releases were removed (IN71), so the section names where a brief's library is computed now.
INTERIORS_SECTION = ("No brief's library is counted here: a library is computed under a rule set the caller names "
                     "(`stc library show <brief> --ruleset <id>`, `stc.evals.library`), never stored.")
SCORE_BINS = ((0, 60, "< 60"), (60, 70, "60 to 69.99"), (70, 80, "70 to 79.99"), (80, 90, "80 to 89.99"), (90, 100, "90 to 99.99"),
              (100, 1e9, "100 or more"))


def _md_table(head: list[str], rows: list[list]) -> list[str]:
    out = ["| " + " | ".join(head) + " |", "|" + "|".join("---" if i == 0 else "---:" for i in range(len(head))) + "|"]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return out


def index_md(home, versions: dict | None = None) -> tuple[str, dict]:
    """The text of `archive/INDEX.md` and the numbers behind it. Deterministic: no clock time is written."""
    from collections import Counter, defaultdict
    from . import provenance as P
    a = Archive(home, versions, cache=False)          # the committed archive only (the cache is local, AR25)
    ev = Evaluator(a)
    st = Status(a, ev)
    mv = a.measure_versions()
    occs = list(a.occurrences.values())
    pl_of = {o["occ_id"]: (a.pl_as_checked(o["occ_id"]) or a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym"))) for o in occs}
    shapes = {}
    for p in sorted((a.root / "shapes").rglob("*.json")):
        d = json.loads(p.read_bytes().decode("utf-8"))
        shapes[d["shape_id"]] = d

    def tab(groups: dict, head: str) -> list[str]:
        return _md_table([head, "occurrences", "drawings", "placements"],
                         [[k, v["occ"], len(v["h"]), len(v["pl"])] for k, v in sorted(groups.items(), key=lambda kv: (-kv[1]["occ"], str(kv[0])))])

    def group(keyf):
        g = defaultdict(lambda: {"occ": 0, "h": set(), "pl": set()})
        for o in occs:
            k = keyf(o)
            g[k]["occ"] += 1
            g[k]["h"].add(o["hash"])
            if pl_of[o["occ_id"]]:
                g[k]["pl"].add(pl_of[o["occ_id"]])
        return g

    by_source = group(P.source_of)
    by_archive = group(lambda o: o.get("archive"))
    by_designer = group(lambda o: f"{(o.get('who') or {}).get('designer_kind')}: {(o.get('who') or {}).get('model')}")
    by_tool = group(lambda o: (o.get("who") or {}).get("tool"))
    pl_types = Counter(shapes[p["shape_id"]]["type"] for p in a.placements.values() if p["shape_id"] in shapes)
    shape_types = Counter(s["type"] for s in shapes.values())
    pl_per_shape = Counter(p["shape_id"] for p in a.placements.values())
    dist = Counter()
    for sid in shapes:
        n = pl_per_shape.get(sid, 0)
        dist["0" if n == 0 else "1" if n == 1 else "2 to 5" if n <= 5 else "6 to 20" if n <= 20 else "more than 20"] += 1
    briefs = Counter()
    for sid in shapes:
        bs = a.brief_of_shape.get(sid)
        briefs["+".join(bs) if bs else "(no brief)"] += 1
    from .cache import query_made
    n_query = sum(1 for p in a.placements.values() if query_made(p))
    n_occurred = len(a.placements) - n_query
    n_snapped = sum(1 for l in a.lineage if l.get("relation") == "doors_snapped")
    labels, passed, scores = Counter(), Counter(), Counter()
    n_pl = 0
    geom, furn = a.measures("geom"), a.measures("furn")
    for k in sorted(a.placements):
        if k not in geom:
            continue
        n_pl += 1
        f = st.facets(k, BASE_RULESET)
        grp = f"under {BASE_RULESET}"
        labels[(grp, f["label"] or "no label")] += 1
        passed[(grp, "passed" if f["passed"] else "failed" if f["failed"] else "not computable")] += 1
        sc = (((furn.get(k) or {}).get("apartment") or {}).get("furnisher") or {}).get("score")
        if sc is None:
            scores["no Furnisher score"] += 1
        else:
            scores[next(label for lo, hi, label in SCORE_BINS if lo <= sc < hi)] += 1
    lines = ["# archive/INDEX.md", "",
             "Generated by `stc archive index` from the archive files; do not edit. Counts only, no clock time, so a rebuild of an unchanged archive gives the same file. The files are authoritative (`FORMAT.md`).", "",
             "Measure versions: " + ", ".join(f"`{v}`" for v in mv.values()) + ".", "",
             f"Totals: {len(a.occurrences)} occurrences, {len(set(o['hash'] for o in occs))} distinct drawn drawings, {len(a.placements)} placements, {len(shapes)} shapes, {len(a.verdicts)} verdicts, {len(a.picks)} picks.", "",
             f"Placements by origin: {n_occurred} occurred or imported; {n_query} measured by a library query and kept in the archive (decisions AR5, AR25); the other query-measured placements are in the rebuildable cache (`STC_HOME/cache/`), not counted here. Moved door versions (AR24, lineage `doors_snapped`): {n_snapped} drawings.", "",
             "## Per source archive", ""] + tab(by_archive, "archive") + ["",
             "## Per source (folder of the log)", ""] + tab(by_source, "source") + ["",
             "## Per designer", ""] + tab(by_designer, "designer: model") + ["",
             "## Per tool", ""] + tab(by_tool, "tool") + ["",
             "Occurrences are the lines of the design log (a drawing drawn again is a new occurrence); drawings and placements count the distinct ones within the row, so rows do not add up to the totals.", "",
             "## Per apartment type", ""] + _md_table(["type", "shapes", "placements"], [[t, shape_types.get(t, 0), pl_types.get(t, 0)] for t in sorted(set(shape_types) | set(pl_types))]) + ["",
             "## Per shape", "", "Shapes by brief:", ""] + _md_table(["brief", "shapes"], sorted([[k, v] for k, v in briefs.items()], key=lambda r: r[0])) + ["",
             "Shapes by number of placements:", ""] + _md_table(["placements per shape", "shapes"], [[k, dist.get(k, 0)] for k in ("0", "1", "2 to 5", "6 to 20", "more than 20")]) + ["",
             "## Per status", "",
             f"Computed, never stored (`stc.evals.status`): the label and the rule result of each of the {n_pl} measured placements under `{BASE_RULESET}`.", ""]
    for grp in sorted({g for g, _ in labels}):
        lines += [f"Placements {grp}:", ""] + _md_table(["label", "placements"], [[l, n] for (g, l), n in sorted(labels.items(), key=lambda kv: (-kv[1], kv[0][1])) if g == grp]) + [""]
        lines += _md_table(["rule result", "placements"], [[l, n] for (g, l), n in sorted(passed.items(), key=lambda kv: (-kv[1], kv[0][1])) if g == grp]) + [""]
    lines += ["## Furnisher score distribution", "",
              "`apartment.furnisher.score` of the measured placements (the Furnisher runs whenever every room is simple, decision AR7).", ""]
    lines += _md_table(["score", "placements"], [[label, scores.get(label, 0)] for _, _, label in SCORE_BINS] + [["no Furnisher score", scores.get("no Furnisher score", 0)]]) + [""]
    lines += ["## Interiors per shape, per brief", "", INTERIORS_SECTION, ""]
    info = {"occurrences": len(a.occurrences), "placements": len(a.placements), "shapes": len(shapes), "measured": n_pl,
            "labels": {f"{g}: {l}": n for (g, l), n in labels.items()}, "scores": dict(scores)}
    return "\n".join(lines).rstrip("\n") + "\n", info


def write_index_md(home, versions: dict | None = None) -> dict:
    """Write `archive/INDEX.md` (the one generated file at the top of the archive; LF only). Returns the numbers."""
    text, info = index_md(home, versions)
    path = Archive(home, versions).root / "INDEX.md"
    path.write_bytes(text.encode("utf-8"))
    return {"path": str(path), **info}


def rebuild(home, keep_cache: bool = True, versions: dict | None = None) -> dict:
    """`stc archive index`: rebuild `index.sqlite` and write `archive/INDEX.md`."""
    b = build(home, keep_cache=keep_cache, versions=versions)
    m = write_index_md(home, versions)
    return {"index": b, "index_md": m}
