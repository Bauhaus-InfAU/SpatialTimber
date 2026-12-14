"""`stc archive query`: placements, drawings or occurrences filtered by measures, rule results, status and provenance.

Filters (all combined with AND; the cheap ones run first and the expensive ones only over the survivors):

- provenance (`prov`): `model`, `prompt` (prompt template), `ruleset` (design-time rule set: id, effective id or hash),
  `derivation`, `project` (name or path hash), `brief`, `designer` (designer kind), `tool`, `archive`, `source`. A
  placement matches when ONE of its occurrences matches every given provenance condition. `=` is equality, `~` is a
  case-insensitive substring.
- measures: `PATH OP VALUE` with a path of `src/stc/evals/measures/paths.json` (`apartment.furnisher.score >= 90`,
  `room.area_m2 < 9`, `door.origin == inferred`). `room.*`, `door.*` and `pair.*` hold when ANY entry satisfies the
  condition (`quant="all"`: every entry). A missing or null value is not computable and never matches (the null rule of
  `stc.evals.rules`).
- rule results: `RULESET[:RULE]=STATE` evaluated with `stc.evals.rules` over the archive's measures. Without a rule,
  STATE is `pass`, `fail` (a rule failed) or `nc` (not passed, no rule failed: something is not computable); with a rule,
  `pass`, `fail`, `nc` or `na` (not applicable).
- status: a label or facet of `stc.evals.status` (`passed`, `rejected`, `false_positive`, `edited`, `excluded_shape`,
  `rejected_at_design_time`, `withdrawn`, `accepted_exception`, `superseded`, `approved`, `not_computable`), `!` in
  front negates; `passed`, `rejected`, `not_computable` and `failed` are judged under `status_ruleset`, which they need
  (there is no default rule set).

The SQLite index (`stc.archive.index`) is used for the occurrence fields it holds (model, prompt template, design-time rule
set, designer kind, tool, archive) and for scalar apartment and room measures, when it exists and is not older than the
tables; every other filter reads the files. The answer is the same either way (tested).
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

from ..evals import rules as R
from ..evals.status import LABELS, Archive, Evaluator, Status
from . import provenance as P

NEEDS_RULESET = ("passed", "rejected", "not_computable", "failed")    # status words judged under a rule set (H267: the others,
                                                                      # approved, false_positive, ..., need none)
PROV_FIELDS = ("model", "prompt", "ruleset", "derivation", "project", "brief", "designer", "tool", "archive", "source")
OPS = (">=", "<=", "==", "!=", ">", "<", " not_in ", " in ")
RULE_STATES = {"pass": "pass", "fail": "fail", "nc": "not_computable", "na": "not_applicable"}
SCOPES = ("room", "door", "pair")
_BLOCK = {"room": "rooms", "door": "doors", "pair": "pairs"}
# prov field -> column of the index table `occurrences`
_INDEX_COLS = {"model": "model", "prompt": "prompt_template", "designer": "designer_kind", "tool": "tool", "archive": "archive"}


class QueryError(ValueError):
    pass


# ---- parsing --------------------------------------------------------------------------------------------------------

def _value(s: str):
    s = s.strip()
    try:
        return json.loads(s)
    except json.JSONDecodeError:
        return s


def parse_measure(expr: str) -> tuple[str, str, object]:
    """`apartment.furnisher.score>=90` -> (path, op, value). `in` and `not_in` take a JSON list."""
    for op in OPS:
        if op in expr:
            path, _, val = expr.partition(op)
            op = op.strip()
            path = path.strip()
            if not re.fullmatch(r"[a-z_]+(\.[A-Za-z0-9_]+|\[[^\]]+\])+", path):
                raise QueryError(f"not a measure path: {path!r} in {expr!r}")
            return path, op, _value(val)
    raise QueryError(f"no operator in {expr!r}; use one of >= <= == != > < in not_in")


def parse_prov(expr: str) -> tuple[str, str, str]:
    m = re.fullmatch(r"([a-z_]+)([=~])(.*)", expr)
    if not m or m.group(1) not in PROV_FIELDS:
        raise QueryError(f"provenance filter {expr!r}: use FIELD=VALUE or FIELD~VALUE with FIELD one of {', '.join(PROV_FIELDS)}")
    return m.group(1), m.group(2), m.group(3)


def parse_rule(expr: str) -> tuple[str, str | None, str]:
    m = re.fullmatch(r"([^:=]+)(?::([^=]+))?=(pass|fail|nc|na)", expr.strip())
    if not m:
        raise QueryError(f"rule filter {expr!r}: use RULESET=pass|fail|nc or RULESET:RULE=pass|fail|nc|na")
    return m.group(1), m.group(2), m.group(3)


# ---- measures -------------------------------------------------------------------------------------------------------

def _walk(obj, rest: str):
    """Follow `a.b[3].c` through dicts and lists; NC when anything is missing or null."""
    for tok in re.findall(r"\.?([A-Za-z0-9_]+)|\[([^\]]+)\]", rest):
        name, idx = tok
        if obj is None or obj is R.NC:
            return R.NC
        if name:
            if isinstance(obj, dict) and name in obj:
                obj = obj[name]
            else:
                return R.NC
        else:
            k = _value(idx)
            if isinstance(obj, (list, tuple)) and isinstance(k, int) and 0 <= k < len(obj):
                obj = obj[k]
            elif isinstance(obj, dict) and str(k) in obj:
                obj = obj[str(k)]
            else:
                return R.NC
    return R.NC if obj is None else obj


def measure_holds(m: dict, path: str, op: str, value, quant: str = "any") -> bool:
    scope, _, rest = path.partition(".")
    nc = m.get("not_computable") or {}
    if scope in SCOPES:
        if _BLOCK[scope] in nc:
            return False
        items = m.get(_BLOCK[scope]) or []
        res = [R.compare(_walk(it, rest), op, value) is True for it in items]
        return (all(res) and bool(res)) if quant == "all" else any(res)
    if scope in nc:
        return False
    return R.compare(_walk(m.get(scope), rest) if rest else m.get(scope), op, value) is True


# ---- the index --------------------------------------------------------------------------------------------------------

def _index_con(a: Archive):
    p = a.root / "index.sqlite"
    if not p.is_file():
        return None
    newest = max([x.stat().st_mtime for x in (a.root / "tables").rglob("*.jsonl")] or [0])
    if p.stat().st_mtime < newest:
        return None
    con = sqlite3.connect(str(p))
    try:
        row = con.execute("SELECT value FROM meta WHERE key = 'measure_versions'").fetchone()
        if row is None or json.loads(row[0]) != a.measure_versions():
            con.close()
            return None
    except sqlite3.Error:
        con.close()
        return None
    return con


def _cols(con, table: str) -> set[str]:
    return {r[1] for r in con.execute(f'PRAGMA table_info("{table}")')}


def _sql_path(path: str) -> tuple[str, str] | None:
    """(table, column) of a scalar apartment or room measure in the index, or None."""
    scope, _, rest = path.partition(".")
    if scope not in ("apartment", "room") or "[" in rest:
        return None
    parts = rest.split(".")
    if parts[0] == "furnisher":
        if len(parts) != 2:
            return None
        col = f"furnisher_{parts[1]}"
    elif len(parts) == 1:
        col = parts[0]
    else:
        return None
    return ("apt_measures" if scope == "apartment" else "room_measures"), col


def _sql_measure(con, path: str, op: str, value, quant: str):
    sp = _sql_path(path)
    if sp is None or op in ("in", "not_in") or isinstance(value, (list, dict)):
        return None
    table, col = sp
    if col not in _cols(con, table):
        return None
    v = int(value) if isinstance(value, bool) else value
    sqlop = {"==": "=", "!=": "<>"}.get(op, op)
    if table == "apt_measures":
        q = f'SELECT pl_id FROM apt_measures WHERE "{col}" {sqlop} ?'
    elif quant == "all":
        q = (f'SELECT pl_id FROM room_measures GROUP BY pl_id HAVING COUNT(*) > 0 AND '
             f'SUM(CASE WHEN "{col}" {sqlop} ? THEN 1 ELSE 0 END) = COUNT(*)')
    else:
        q = f'SELECT DISTINCT pl_id FROM room_measures WHERE "{col}" {sqlop} ?'
    return {r[0] for r in con.execute(q, (v,))}


# ---- provenance ---------------------------------------------------------------------------------------------------------

def _eq(actual, op: str, want: str) -> bool:
    if actual is None:
        return False
    items = actual if isinstance(actual, (list, tuple)) else [actual]
    for it in items:
        s = str(it)
        if (op == "=" and s == want) or (op == "~" and want.lower() in s.lower()):
            return True
    return False


def occ_matches(o: dict, conds: list[tuple[str, str, str]], briefs_of_shape: dict) -> bool:
    for f, op, want in conds:
        dts = o.get("design_time_ruleset") or {}
        eff = dts.get("effective") or {}
        proj = o.get("project") or {}
        if f == "model":
            v = (o.get("who") or {}).get("model")
        elif f == "prompt":
            v = (o.get("inputs") or {}).get("prompt_template")
        elif f == "ruleset":
            v = [dts.get("id"), eff.get("id"), eff.get("hash")]
        elif f == "derivation":
            v = (o.get("lineage") or {}).get("derivation")
        elif f == "project":
            v = [proj.get("name"), proj.get("path_sha256")]
        elif f == "brief":
            v = [(o.get("inputs") or {}).get("brief_id")] + list(briefs_of_shape.get(o.get("shape_id"), []))
        elif f == "designer":
            v = (o.get("who") or {}).get("designer_kind")
        elif f == "tool":
            v = (o.get("who") or {}).get("tool")
        elif f == "archive":
            v = o.get("archive")
        else:
            v = P.source_of(o)
        if not _eq(v, op, want):
            return False
    return True


def _pls_of_occ(a: Archive, o: dict) -> set[str]:
    out = {a.pl_as_checked(o["occ_id"]), a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym"))}
    return out - {None}


# ---- the query ---------------------------------------------------------------------------------------------------------

def query(home, *, level: str = "placements", measures=(), rules=(), status=(), prov=(), status_ruleset=None,
          quant: str = "any", show=(), limit: int | None = None, use_index: bool = True, versions: dict | None = None,
          archive: Archive | None = None) -> list[dict]:
    """Rows of `level` (`placements`, `drawings` or `occurrences`) matching every filter. `measures`, `rules`, `prov` are
    lists of expressions (strings) or parsed tuples; `status` a list of tokens; `show` extra measure paths per row."""
    if level not in ("placements", "drawings", "occurrences"):
        raise QueryError(f"level {level!r}: placements, drawings or occurrences")
    a = archive or Archive(home, versions)
    ms = [parse_measure(x) if isinstance(x, str) else tuple(x) for x in measures]
    rs = [parse_rule(x) if isinstance(x, str) else tuple(x) for x in rules]
    from .remove import ruleset_removed_words
    for rid in [r[0] for r in rs] + ([status_ruleset] if status_ruleset else []):
        gone = ruleset_removed_words(home, rid)
        if gone:                 # H275: a removed rule set is no answer after the removal
            raise QueryError(gone)
    pv = [parse_prov(x) if isinstance(x, str) else tuple(x) for x in prov]
    con = _index_con(a) if use_index else None
    try:
        cand: set[str] | None = None      # None: every placement
        occ_hits: dict[str, list[str]] = {}

        # 1. provenance
        if pv:
            occs = None
            if con is not None and all(f in _INDEX_COLS or f == "ruleset" for f, _, _ in pv):
                where, args = [], []
                for f, op, want in pv:
                    if f == "ruleset":
                        cols = ("design_time_ruleset", "design_time_ruleset_effective", "design_time_ruleset_hash")
                        sub = " OR ".join(f'"{c}" {"=" if op == "=" else "LIKE"} ?' for c in cols)
                        where.append(f"({sub})")
                        args += [want if op == "=" else f"%{want}%"] * 3
                    else:
                        where.append(f'"{_INDEX_COLS[f]}" {"=" if op == "=" else "LIKE"} ?')
                        args.append(want if op == "=" else f"%{want}%")
                ids = [r[0] for r in con.execute("SELECT occ_id FROM occurrences WHERE " + " AND ".join(where), args)]
                occs = [a.occurrences[i] for i in ids]
            if occs is None:
                bos = a.brief_of_shape
                occs = [o for o in a.occurrences.values() if occ_matches(o, pv, bos)]
            if level == "occurrences" and not (ms or rs or status or status_ruleset):
                # provenance only: the occurrences themselves, also those without a placement (a drawing just added)
                return _occ_rows(a, sorted(occs, key=lambda o: (o.get("time") or "", o["occ_id"])), show, limit)
            cand = set()
            for o in occs:
                for pl in _pls_of_occ(a, o):
                    cand.add(pl)
                    occ_hits.setdefault(pl, []).append(o["occ_id"])

        # 2. measures
        for path, op, value in ms:
            hit = _sql_measure(con, path, op, value, quant) if con is not None else None
            if hit is None:
                pool = sorted(cand) if cand is not None else sorted(k for k in a.placements if k in a.measures("geom"))
                hit = {k for k in pool if measure_holds(a.measure_dict(k), path, op, value, quant)}
            cand = hit if cand is None else cand & hit

        pool = sorted(cand) if cand is not None else sorted(k for k in a.placements if k in a.measures("geom"))
        ev = Evaluator(a)

        # 3. rule results
        for rid, rule, state in rs:
            keep = []
            for k in pool:
                res = ev.evaluate(rid, k)
                if rule is None:
                    got = "pass" if res["passed"] else ("fail" if res["failed"] else "nc")
                    ok = got == state
                else:
                    r = res["rules"].get(rule)
                    if r is None:
                        raise QueryError(f"rule set {rid} has no rule {rule}")
                    ok = r["status"] == RULE_STATES[state]
                if ok:
                    keep.append(k)
            pool = keep

        # 4. status
        rows_status: dict[str, dict] = {}
        if status or status_ruleset:
            if status and status_ruleset is None and any(t.lstrip("!") in NEEDS_RULESET for t in status):
                from .remove import no_ruleset_words
                raise QueryError(no_ruleset_words(home, "the status filter", "--status-ruleset"))
            st = Status(a, ev)
            keep = []
            for k in pool:
                f = st.facets(k, status_ruleset)
                rows_status[k] = f
                ok = True
                for tok in status:
                    neg = tok.startswith("!")
                    t = tok.lstrip("!")
                    if t in LABELS:
                        v = f["label"] == t
                    elif t == "rejected":
                        v = f.get("passed") is False
                    elif t == "not_computable":
                        v = bool(f.get("not_computable"))
                    else:
                        if t not in f:
                            raise QueryError(f"status {t!r}: one of {', '.join(LABELS)}, rejected, not_computable, "
                                             "rejected_at_design_time, withdrawn, accepted_exception, superseded")
                        v = bool(f[t])
                    ok = ok and (v != neg)
                if ok:
                    keep.append(k)
            pool = keep

        rows = _rows(a, pool, level, occ_hits, rows_status, show, pv)
    finally:
        if con is not None:
            con.close()
    return rows[:limit] if limit else rows


def _occ_rows(a: Archive, occs: list[dict], show, limit) -> list[dict]:
    rows = []
    for o in occs[:limit] if limit else occs:
        pl = a.pl_as_checked(o["occ_id"]) or a.pl_of_drawn(o["hash"], o.get("shape_id"), o.get("sym"))
        r = {"occ_id": o["occ_id"], "pl_id": pl, "hash": o["hash"], "shape_id": o.get("shape_id"),
             "brief": ",".join(a.brief_of_shape.get(o.get("shape_id"), [])), "archive": o.get("archive"), "time": o.get("time"),
             "model": (o.get("who") or {}).get("model"), "prompt": (o.get("inputs") or {}).get("prompt_template"),
             "project": (o.get("project") or {}).get("name")}
        for path in show:
            m = a.measure_dict(pl) if pl and pl in a.measures("geom") else {}
            scope, _, rest = path.partition(".")
            v = _walk(m.get(scope), rest) if rest else m.get(scope)
            r[path] = None if v is R.NC else v
        rows.append(r)
    return rows


def _rows(a: Archive, pool: list[str], level: str, occ_hits: dict, rows_status: dict, show, pv) -> list[dict]:
    def base(k: str) -> dict:
        p = a.placements[k]
        r = {"pl_id": k, "hash": p["hash"], "drawn_hash": p["drawn_hash"], "shape_id": p["shape_id"],
             "brief": ",".join(a.brief_of_shape.get(p["shape_id"], []))}
        f = rows_status.get(k)
        if f is not None:
            r["label"] = f["label"]
        for path in show:
            m = a.measure_dict(k)
            scope, _, rest = path.partition(".")
            if scope in SCOPES:
                r[path] = [_walk(it, rest) if _walk(it, rest) is not R.NC else None for it in m.get(_BLOCK[scope]) or []]
            else:
                v = _walk(m.get(scope), rest) if rest else m.get(scope)
                r[path] = None if v is R.NC else v
        return r
    if level == "placements":
        return [base(k) for k in pool]
    if level == "drawings":
        by: dict[str, list[str]] = defaultdict(list)
        for k in pool:
            by[a.placements[k]["hash"]].append(k)
        out = []
        for h, pls in sorted(by.items()):
            r = base(pls[0])
            r.pop("pl_id"), r.pop("label", None)
            r.update({"hash": h, "n_placements": len(pls), "pl_ids": pls})
            out.append(r)
        return out
    out = []
    keep = set(pool)
    for k in pool:
        ids = occ_hits.get(k)
        if ids is None:
            ids = [oid for oid, o in a.occurrences.items() if k in _pls_of_occ(a, o)]
        for oid in sorted(set(ids)):
            o = a.occurrences[oid]
            r = base(k)
            r.update({"occ_id": oid, "archive": o.get("archive"), "time": o.get("time"), "model": (o.get("who") or {}).get("model"),
                      "prompt": (o.get("inputs") or {}).get("prompt_template")})
            out.append(r)
    return sorted(out, key=lambda r: (r["pl_id"], r["occ_id"]))


# ---- output ---------------------------------------------------------------------------------------------------------

def format_table(rows: list[dict]) -> str:
    if not rows:
        return "(no rows)"
    cols = [c for c in rows[0] if c not in ("pl_ids",)]
    short = {"pl_id", "hash", "drawn_hash", "shape_id", "occ_id"}

    def cell(c, v):
        if v is None:
            return ""
        if c in short and isinstance(v, str) and len(v) > 12:
            return v[:12]
        return json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else str(v)
    table = [[c for c in cols]] + [[cell(c, r.get(c)) for c in cols] for r in rows]
    w = [max(len(r[i]) for r in table) for i in range(len(cols))]
    return "\n".join("  ".join(v.ljust(w[i]) for i, v in enumerate(r)).rstrip() for r in table)


def format_jsonl(rows: list[dict]) -> str:
    return "\n".join(json.dumps(r, sort_keys=True, ensure_ascii=False) for r in rows)
