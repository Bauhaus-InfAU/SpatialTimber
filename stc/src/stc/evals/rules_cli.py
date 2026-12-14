"""`stc rules show <ruleset-id>` and `stc rules diff <a> <b>` (T003 item 2; wired in `stc.cli`).

A rule set is named by its id: an authored one (`src/stc/data/rulesets/`, for example `base-2026-10-13`,
`e12-kitchen-zone+R11`; a unique prefix such as `e12-round1` is enough), optionally with authored overlays applied in order
(`--overlay gate-D1a`), or a resolved rule set of the archive (`<STC_HOME>/archive/rulesets/<id>.json`, for example
`e12-kitchen-zone+R11+<overlay sha256>`). `show` prints the resolved rule set; `diff` the rules added, removed and changed
(version and parameters) from the first to the second.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from . import rulesets as RS
from .rules import RuleError

# keys of a rule that are provenance or prose, not parameters
NOT_PARAMETERS = ("rule", "version", "origin", "source", "note", "deficit_note", "title", "reconstructed", "overlay", "why", "message")


class RulesCliError(ValueError):
    pass


def _home(a) -> Path | None:
    from .. import config
    try:
        h = config.resolve_home(getattr(a, "home", None))
    except config.HomeError:
        return None
    return h.path


def load(name: str, overlays: list | tuple = (), home=None) -> dict:
    """The resolved rule set named `name` (an authored id or a unique prefix of one, with `overlays` applied; or an archive id)."""
    ids = RS.ruleset_ids()
    archived = home is not None and (Path(home) / "archive" / "rulesets" / f"{name}.json").is_file()
    rid = name if name in ids else None
    if rid is None and not archived:
        hits = [i for i in ids if i.startswith(name)]
        if len(hits) == 1:
            rid = hits[0]
        elif len(hits) > 1:
            raise RulesCliError(f"{name!r} is ambiguous: {', '.join(hits)}")
    if rid is not None:
        try:
            return RS.resolve(rid, [RS.raw_overlay(o) for o in overlays])
        except RuleError as e:
            raise RulesCliError(str(e)) from None
    if archived:
        if overlays:
            raise RulesCliError("--overlay applies to an authored rule set, not to a resolved one of the archive")
        return json.loads((Path(home) / "archive" / "rulesets" / f"{name}.json").read_bytes().decode("utf-8"))
    raise RulesCliError(f"no rule set {name!r} (authored: {', '.join(ids)}; or an id of archive/rulesets/)")


def parameters(rule: dict) -> dict:
    """The parameters of a rule: every field but provenance and prose."""
    return {k: v for k, v in rule.items() if k not in NOT_PARAMETERS}


def _j(x) -> str:
    return json.dumps(x, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _in_lists(rs: dict, rid: str) -> str:
    return "+".join(n for n in ("valid", "gate") if rid in (rs.get(n) or [])) or "-"


def _name(x):
    if isinstance(x, dict):
        return x.get("ranking") or x.get("label_map") or x.get("id") or "(inline)"
    return x


def show_text(rs: dict) -> str:
    L = [f"rule set {rs['ruleset']}", f"hash {RS.ruleset_hash(rs)}"]
    if rs.get("title"):
        L.append(f"title {rs['title']}")
    for k in ("kind", "brief", "version"):
        if rs.get(k) is not None:
            L.append(f"{k} {rs[k]}")
    if rs.get("overlays"):
        L.append(f"base {rs['base']['ruleset']} (hash {rs['base']['hash']}); authored rule set {rs.get('root')}")
        for o in rs["overlays"]:
            ov = o["overlay"]
            L.append(f"overlay {ov.get('overlay')} (sha256 {o['sha256']}): set {len(ov.get('set', []))}, add {len(ov.get('add', []))}, "
                     f"drop {len(ov.get('drop', []))}" + (f" ({ov['title']})" if ov.get("title") else ""))
    else:
        L.append("overlays none (the authored rule set)")
    L.append(f"ranking {_name(rs.get('ranking'))}; label map {_name(rs.get('label_map'))}"
             + (f"; reads {', '.join(rs['reads'])}" if rs.get("reads") else ""))
    L.append(f"valid: {', '.join(rs.get('valid') or []) or '-'}")
    L.append(f"gate: {', '.join(rs.get('gate') or []) or '-'}")
    L.append(f"rules ({len(rs['rules'])}):")
    for r in rs["rules"]:
        ov = f" overlay {r['overlay'][:12]}" if r.get("overlay") else ""
        L.append(f"  {r['rule']} v{r['version']} [{_in_lists(rs, r['rule'])}]{ov} {r.get('title', '')}")
        for k, v in sorted(parameters(r).items()):
            L.append(f"      {k}: {_j(v)}")
    return "\n".join(L)


def _paths(a, b, prefix=""):
    """[(path, old, new, kind)] where nested dicts differ (leaf by leaf; lists and scalars as a whole)."""
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            p = f"{prefix}.{k}" if prefix else str(k)
            if k not in a:
                out.append((p, None, b[k], "added"))
            elif k not in b:
                out.append((p, a[k], None, "removed"))
            else:
                out += _paths(a[k], b[k], p)
        return out
    return [] if a == b else [(prefix, a, b, "changed")]


def diff(a: dict, b: dict) -> dict:
    """{added, removed, changed, valid, gate, other} from rule set a to b. A changed rule: its version (old, new) and the
    parameter changes (path, old, new, kind)."""
    ra = {r["rule"]: r for r in a["rules"]}
    rb = {r["rule"]: r for r in b["rules"]}
    changed = []
    for rid in ra:
        if rid in rb:
            ch = _paths(parameters(ra[rid]), parameters(rb[rid]))
            if ra[rid]["version"] != rb[rid]["version"] or ch:
                changed.append({"rule": rid, "version": (ra[rid]["version"], rb[rid]["version"]), "parameters": ch})
    out = {"added": [{"rule": r, "version": rb[r]["version"]} for r in rb if r not in ra],
           "removed": [{"rule": r, "version": ra[r]["version"]} for r in ra if r not in rb],
           "changed": changed}
    for n in ("valid", "gate"):
        sa, sb = a.get(n) or [], b.get(n) or []
        out[n] = {"added": [x for x in sb if x not in sa], "removed": [x for x in sa if x not in sb]}
    other = {}
    for k in ("ranking", "label_map", "reads"):
        va, vb = a.get(k), b.get(k)
        if va != vb:
            other[k] = (_name(va), _name(vb))
    out["other"] = other
    return out


def diff_text(a: dict, b: dict) -> str:
    d = diff(a, b)
    ra = {r["rule"]: r for r in a["rules"]}
    rb = {r["rule"]: r for r in b["rules"]}
    L = [f"diff {a['ruleset']} -> {b['ruleset']}", f"hash {RS.ruleset_hash(a)[:16]} -> {RS.ruleset_hash(b)[:16]}",
         f"rules: {len(ra)} -> {len(rb)}; added {len(d['added'])}, removed {len(d['removed'])}, changed {len(d['changed'])}"]
    for x in d["added"]:
        L.append(f"+ {x['rule']} v{x['version']} [{_in_lists(b, x['rule'])}] {rb[x['rule']].get('title', '')}")
    for x in d["removed"]:
        L.append(f"- {x['rule']} v{x['version']} [{_in_lists(a, x['rule'])}] {ra[x['rule']].get('title', '')}")
    for x in d["changed"]:
        va, vb = x["version"]
        L.append(f"~ {x['rule']} " + (f"v{va} -> v{vb}" if va != vb else f"v{va} (version unchanged)"))
        for p, old, new, kind in x["parameters"]:
            L.append(f"      {p}: " + {"added": f"(absent) -> {_j(new)}", "removed": f"{_j(old)} -> (absent)"}.get(kind, f"{_j(old)} -> {_j(new)}"))
    for n in ("valid", "gate"):
        if d[n]["added"] or d[n]["removed"]:
            L.append(f"{n}: " + "; ".join(f"{s} {', '.join(v)}" for s, v in (("added", d[n]["added"]), ("removed", d[n]["removed"])) if v))
    for k, (va, vb) in d["other"].items():
        L.append(f"{k}: {_j(va)} -> {_j(vb)}")
    if not (d["added"] or d["removed"] or d["changed"] or d["other"]
            or any(d[n]["added"] or d[n]["removed"] for n in ("valid", "gate"))):
        L.append("no differences in the rules")
    return "\n".join(L)


# ---------------------------------------------------------------------------------------------------- the commands -----

def _show(a) -> int:
    try:
        rs = load(a.ruleset, a.overlay or (), _home(a))
    except RulesCliError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    print(json.dumps(rs, indent=1, ensure_ascii=False) if a.json else show_text(rs))
    return 0


def _diff(a) -> int:
    try:
        ra = load(a.a, a.overlay_a or (), _home(a))
        rb = load(a.b, a.overlay_b or (), _home(a))
    except RulesCliError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    print(json.dumps(diff(ra, rb), indent=1, ensure_ascii=False) if a.json else diff_text(ra, rb))
    return 0


def configure(name: str, cp) -> None:
    cp.add_argument("--home", help="STC_HOME (for resolved rule sets of the archive; default: env STC_HOME, the user config, then the library root)")
    cp.add_argument("--json", action="store_true", help="machine-readable output")
    if name == "show":
        cp.add_argument("ruleset", help="rule set id (authored, a unique prefix of one, or an id in archive/rulesets/)")
        cp.add_argument("--overlay", action="append", help="authored overlay to apply, in order (repeatable), e.g. gate-D1a")
        cp.set_defaults(func=_show)
    else:
        cp.add_argument("a", help="first rule set id")
        cp.add_argument("b", help="second rule set id")
        cp.add_argument("--overlay-a", action="append", help="authored overlay applied to the first (repeatable)")
        cp.add_argument("--overlay-b", action="append", help="authored overlay applied to the second (repeatable)")
        cp.set_defaults(func=_diff)
