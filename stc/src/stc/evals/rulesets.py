"""Rule sets as data: the rule library, rule sets, rankings, the legacy label map, overlays, resolved ids and hashes.

Authored data (canonical JSON, `src/stc/data/rulesets/`; sources of every value in `SOURCES.md` there):

- `rules.json`: the rule library, every version of every rule (`rule`, `version`, the predicate, `origin`, `source`);
- `ruleset_<id>.json`: a rule set, listing its rules by id and version (or inline), `valid`, `gate`, `ranking`,
  `label_map`, `reads` (measure families);
- `ranking_<id>.json`: the exception rankings `exception-t029`, `exception-v2`, `exception-v3` and the interior choice
  key `interior-choice-v5` (with the pairwise built-in `distinct`);
- `label_map_<id>.json`: `legacy-2026-10`, how the frozen rankings counted (decision AR8).

Resolution (`resolve`): rules referenced by id and version are inlined from the library, the ranking and the label map
are inlined, overlays are applied in order. The resolved rule set is what an occurrence or a status records: its id
(`<base id>+<overlay sha256>` for an overlay) and its hash, the sha256 of its canonical JSON line (`store.canonical_line`,
so it equals the sha256 of the file `archive/rulesets/<id>.json` the import writes in part 1d).

Overlay (`archive_design.md` section 3): `{"overlay": <name>, "base": <rule set id>, "set": [...], "add": [...], "drop":
[...]}`. Overlays stack: an overlay applies to the rule set it names or to any rule set derived from it by overlays
(`root` records the authored rule set of the chain, `base` the immediate base with its hash). `set` entries `{"rule": id, "version"?: n, "param"?: value, "args"?: {...}, "leaf"?: measure path}` merge the
new value into the rule's parameter (dicts merge key by key, so `{"by_room_type": {"Bedroom": 12}}` changes one type);
with `leaf`, the parameter of that leaf of a boolean rule. `add` entries are rules (inline, or `{"rule", "version"}` from
the library, `{"rule", "version", "panel_m"}` for a library rule whose numbers the wall allowance converts for that
panel, `stc.evals.allowance`) with an optional `"in": "valid" | "gate" | "none"` (default `valid`). `drop` lists rule
ids removed from the rules, `valid` and `gate`.
"""
from __future__ import annotations

import copy
import json
from functools import lru_cache
from pathlib import Path

from ..archive.store import canonical_line, sha256_bytes
from .rules import RuleError, rule_paths

DATA = Path(__file__).resolve().parents[1] / "data" / "rulesets"
RESOLVED_FORMAT = 1


def data_dir() -> Path:
    return DATA


def _read(name: str) -> dict:
    p = DATA / name
    if not p.is_file():
        raise RuleError(f"no rule data file {name} in {DATA}")
    with open(p, "rb") as fh:
        return json.loads(fh.read().decode("utf-8"))


@lru_cache(maxsize=1)
def _library() -> dict:
    doc = _read("rules.json")
    lib = {}
    for r in doc["rules"]:
        k = (r["rule"], r["version"])
        if k in lib:
            raise RuleError(f"rule library: {k} twice")
        lib[k] = r
    return lib


def library() -> dict:
    """{(rule id, version): rule definition} (deep copies)."""
    return copy.deepcopy(_library())


def library_rule(rule_id: str, version: int) -> dict:
    lib = _library()
    if (rule_id, version) not in lib:
        raise RuleError(f"rule {rule_id} version {version} is not in the library")
    return copy.deepcopy(lib[(rule_id, version)])


def ruleset_ids() -> list[str]:
    return sorted(p.name[len("ruleset_"):-len(".json")] for p in DATA.glob("ruleset_*.json"))


def ranking_ids() -> list[str]:
    return sorted(p.name[len("ranking_"):-len(".json")] for p in DATA.glob("ranking_*.json"))


def label_map_ids() -> list[str]:
    return sorted(p.name[len("label_map_"):-len(".json")] for p in DATA.glob("label_map_*.json"))


def overlay_ids() -> list[str]:
    """Authored overlays (`overlay_<id>.json`), e.g. `gate-D1a`, the gate in force at design time (H006)."""
    return sorted(p.name[len("overlay_"):-len(".json")] for p in DATA.glob("overlay_*.json"))


def raw_overlay(oid: str) -> dict:
    return _read(f"overlay_{oid}.json")


def raw_ruleset(rid: str) -> dict:
    """An authored rule set: `ruleset_<id>.json`, or a rule set of the plan's model M2 (`model_<id>.json`, H117), which
    resolves like any other but is not one of `ruleset_ids()`, the archive's rule sets the archive's import writes into
    the archive (package P5 of docs/open_walls.md makes it one)."""
    if not (DATA / f"ruleset_{rid}.json").is_file() and (DATA / f"model_{rid}.json").is_file():
        return _read(f"model_{rid}.json")
    return _read(f"ruleset_{rid}.json")


def model_ruleset_ids() -> list[str]:
    """The rule sets of the plan's model M2 (`model_<id>.json`): `base-2026-10-21` (H117) and `base-2026-10-22` (H127, the
    room inside the walls, AP49)."""
    return sorted(p.name[len("model_"):-len(".json")] for p in DATA.glob("model_*.json"))


def raw_ranking(rid: str) -> dict:
    return _read(f"ranking_{rid}.json")


def raw_label_map(lid: str) -> dict:
    return _read(f"label_map_{lid}.json")


def _rule_entry(entry: dict) -> dict:
    """A rule set's entry: a reference {"rule", "version"}, a reference with the panel its numbers are converted for
    {"rule", "version", "panel_m"} (the wall allowance, decision AP50: `stc.evals.allowance.convert`), or an inline rule
    (anything with more fields)."""
    if set(entry) == {"rule", "version"}:
        return library_rule(entry["rule"], entry["version"])
    if set(entry) == {"rule", "version", "panel_m"}:
        from . import allowance as AL
        return AL.convert(library_rule(entry["rule"], entry["version"]), entry["panel_m"], library_rule)
    keys = set(entry)
    if {"rule", "version"} <= keys and keys & NUMBER_KEYS and keys <= {"rule", "version", "panel_m"} | NUMBER_KEYS:
        return _with_numbers(entry)
    return copy.deepcopy(entry)


# A reference that carries a project's numbers (H187, T021): `{"rule", "version", "panel_m"?, "param"?, "args"?, "leaf"?,
# "applies_to"?}`. The reference is resolved as above, then the numbers are put in place: `param` replaces the rule's
# parameter (with `leaf`, the parameter of that leaf of a boolean rule), `args` merges into its arguments key by key,
# `applies_to` replaces its subject. The numbers are the floor inside the walls as typed (no allowance conversion); a rule
# with an `allowance` records `param_from: "criteria"` there and keeps the library's `centre_lines`.
NUMBER_KEYS = {"param", "args", "leaf", "applies_to"}


def _with_numbers(entry: dict) -> dict:
    ref = {k: entry[k] for k in ("rule", "version", "panel_m") if k in entry}
    r = _rule_entry(ref)
    if "leaf" in entry:
        leaves = [l for l in _leaves(r) if l.get("measure") == entry["leaf"]]
        if not leaves or "param" not in entry:
            raise RuleError(f"rule {r['rule']} {r.get('version')}: no leaf {entry['leaf']} to set, or no param")
        for l in leaves:
            l["param"] = copy.deepcopy(entry["param"])
    elif "param" in entry:
        if "param" not in r:
            raise RuleError(f"rule {r['rule']} {r.get('version')} is not parametric; name a leaf")
        r["param"] = copy.deepcopy(entry["param"])
        if isinstance(r.get("allowance"), dict):
            r["allowance"]["param_from"] = "criteria"
    if "args" in entry:
        r["args"] = _merge(r.get("args") or {}, entry["args"])
    if "applies_to" in entry:
        r["applies_to"] = copy.deepcopy(entry["applies_to"])
    return r


def resolve_ranking(rank: str | dict | None) -> dict | None:
    if rank is None:
        return None
    doc = raw_ranking(rank) if isinstance(rank, str) else copy.deepcopy(rank)
    lm = doc.get("label_map")
    if isinstance(lm, str):
        doc["label_map"] = raw_label_map(lm)
    return doc


def resolve(ruleset: str | dict, overlays: list[dict] | tuple = ()) -> dict:
    """The resolved rule set (rules, ranking and label map inlined; overlays applied)."""
    doc = raw_ruleset(ruleset) if isinstance(ruleset, str) else copy.deepcopy(ruleset)
    if "ruleset" not in doc:
        raise RuleError("a rule set needs its id in 'ruleset'")
    out = {k: v for k, v in doc.items() if k not in ("rules", "ranking", "label_map")}
    out["resolved_format"] = RESOLVED_FORMAT
    out["rules"] = [_rule_entry(e) for e in doc.get("rules", [])]
    out["ranking"] = resolve_ranking(doc.get("ranking"))
    lm = doc.get("label_map")
    out["label_map"] = raw_label_map(lm) if isinstance(lm, str) else lm
    _check(out)
    for ov in overlays:
        out = apply_overlay(out, ov)
    return out


def _check(rs: dict) -> None:
    ids = {r["rule"] for r in rs["rules"]}
    seen = set()
    for r in rs["rules"]:
        k = (r["rule"], r.get("version"))
        if k in seen:
            raise RuleError(f"rule set {rs['ruleset']}: {k} listed twice")
        seen.add(k)
    for lst in ("valid", "gate"):
        for rid in rs.get(lst) or []:
            if rid not in ids:
                raise RuleError(f"rule set {rs['ruleset']}: {lst} names {rid!r}, which is not one of its rules")


def ruleset_bytes(resolved: dict) -> bytes:
    """The canonical JSON line of a resolved rule set (the bytes of archive/rulesets/<id>.json)."""
    return canonical_line(resolved)


def ruleset_hash(resolved: dict) -> str:
    return sha256_bytes(canonical_line(resolved))


_REGISTERED: dict[str, dict] = {}


def register(resolved: dict) -> str:
    """Keep a resolved rule set that has no file (a base with a project's overlay, `<base id>+<overlay sha256>`) for this
    process, so a reader that names rule sets by id (`stc.evals.status.Archive.ruleset`) finds it (T015). Returns its id."""
    rid = resolved["ruleset"]
    if rid in _REGISTERED and ruleset_hash(_REGISTERED[rid]) != ruleset_hash(resolved):
        raise RuleError(f"rule set {rid}: registered with another content")
    _REGISTERED[rid] = copy.deepcopy(resolved)
    return rid


def registered(rid: str) -> dict | None:
    """A rule set kept by `register`, or None."""
    return copy.deepcopy(_REGISTERED[rid]) if rid in _REGISTERED else None


def overlay_sha256(overlay: dict) -> str:
    return sha256_bytes(canonical_line(overlay))


def _merge(old, new):
    if isinstance(old, dict) and isinstance(new, dict):
        out = copy.deepcopy(old)
        for k, v in new.items():
            out[k] = _merge(out.get(k), v) if k in out else copy.deepcopy(v)
        return out
    return copy.deepcopy(new)


def _leaves(node):
    if isinstance(node, dict):
        for k in ("all", "any"):
            if k in node:
                for n in node[k]:
                    yield from _leaves(n)
                return
        if "not" in node:
            yield from _leaves(node["not"])
            return
        if "measure" in node:
            yield node


def apply_overlay(base: dict, overlay: dict) -> dict:
    """Base (resolved) plus an overlay -> a resolved rule set with its own id `<base id>+<overlay sha256>`."""
    known = {"overlay", "base", "set", "add", "drop", "title", "why", "origin", "note"}
    if set(overlay) - known:
        raise RuleError(f"overlay: unknown fields {sorted(set(overlay) - known)}")
    root = base.get("root", base["ruleset"])
    if overlay.get("base") not in (None, base["ruleset"], root):
        raise RuleError(f"overlay is for base {overlay['base']!r}, not {base['ruleset']!r} (authored rule set {root!r})")
    sha = overlay_sha256(overlay)
    out = copy.deepcopy(base)
    for s in overlay.get("set", []):
        hit = [r for r in out["rules"] if r["rule"] == s["rule"] and ("version" not in s or r.get("version") == s["version"])]
        if not hit:
            raise RuleError(f"overlay set: no rule {s['rule']} {s.get('version', '')} in {base['ruleset']}")
        for r in hit:
            if "leaf" in s:
                leaves = [l for l in _leaves(r) if l.get("measure") == s["leaf"]]
                if not leaves:
                    raise RuleError(f"overlay set: rule {r['rule']} has no leaf {s['leaf']}")
                for l in leaves:
                    l["param"] = _merge(l.get("param"), s["param"])
            elif "param" in s:
                if "param" not in r:
                    raise RuleError(f"overlay set: rule {r['rule']} is not parametric; name a leaf")
                r["param"] = _merge(r["param"], s["param"])
            if "args" in s:
                r["args"] = _merge(r.get("args") or {}, s["args"])
            r["overlay"] = sha
    for rid in overlay.get("drop", []):
        if not any(r["rule"] == rid for r in out["rules"]):
            raise RuleError(f"overlay drop: no rule {rid} in {base['ruleset']}")
        out["rules"] = [r for r in out["rules"] if r["rule"] != rid]
        out["valid"] = [x for x in out.get("valid") or [] if x != rid]
        out["gate"] = [x for x in out.get("gate") or [] if x != rid]
    for a in overlay.get("add", []):
        a = dict(a)
        where = a.pop("in", "valid")
        r = _rule_entry(a)
        r["overlay"] = sha
        out["rules"].append(r)
        if where in ("valid", "gate") and r["rule"] not in out[where]:
            out[where] = list(out.get(where) or []) + [r["rule"]]
    out["base"] = {"ruleset": base["ruleset"], "hash": ruleset_hash(base)}
    out["root"] = root
    out["overlays"] = list(base.get("overlays") or []) + [{"sha256": sha, "overlay": copy.deepcopy(overlay)}]
    out["ruleset"] = f"{base['ruleset']}+{sha}"
    _check(out)
    return out


def all_resolved() -> dict[str, dict]:
    """{id: resolved rule set} of every authored rule set."""
    return {rid: resolve(rid) for rid in ruleset_ids()}


def ranking_paths(rank: dict | None) -> set[str]:
    """Measure paths a ranking reads (its order items, plus-criteria and pairwise input)."""
    out = set()
    if not rank:
        return out
    for item in rank.get("order", []):
        head = item[0]
        if head in ("count_failed_rules", "sum_deficit", "rule_passes"):
            opts = item[3] if len(item) > 3 and isinstance(item[3], dict) else (item[2] if head == "sum_deficit" and len(item) > 2 and isinstance(item[2], dict) else {})
            for leaf in opts.get("plus_unless", []):
                out.add(leaf["measure"])
            if opts.get("missing_if"):
                out.add(opts["missing_if"])
            continue
        out.add(head)
        opts = item[2] if len(item) > 2 and isinstance(item[2], dict) else {}
        if opts.get("missing_if"):
            out.add(opts["missing_if"])
    pw = rank.get("pairwise")
    if pw:
        out.add(pw["args"]["input"])
        out |= {"shape.W", "shape.H", "placement.design_label"}
    return out


def paths_used(resolved: dict) -> dict[str, set[str]]:
    """{measure path: {rule ids or 'ranking:<id>'}} of a resolved rule set."""
    out: dict[str, set[str]] = {}
    for r in resolved.get("rules", []):
        for p in rule_paths(r):
            out.setdefault(p, set()).add(f"{r['rule']}@{r.get('version')}")
    rk = resolved.get("ranking")
    for p in ranking_paths(rk):
        out.setdefault(p, set()).add(f"ranking:{rk['ranking']}")
    return out
