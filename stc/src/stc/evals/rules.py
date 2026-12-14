"""The rule evaluator: the rule format of `archive_design.md` section 3, evaluated over measure dicts.

A rule is a predicate over measures with named parameters; it never reads another rule's result except through a rule
set's `valid` list (the leaf `{"ruleset": "valid"}` of D1a). Measures are facts, rules are data (decision AR4).

Measure dict (one placement). The layout of a `geom` measure record (`src/stc/evals/measures/paths.json`,
`record_layout`), plus the facts and families the rules read:

    {"parse": {"ok": bool, "errors": [...]},                                  G01
     "rooms": [{"char": "a", "type": "Living room", "area_m2": ..., ...}],    one entry per room, sorted by char
     "pairs": [{"a": "h", "b": "l", "max_run_grids": 4, ...}],               room pairs (G12)
     "doors": [{"kind": "interior", "origin": "designed", "form": "point", ...}],
     "apartment": {"type": "2r", "entrance_room": "h", ..., "furnisher": {...} | None},
     "shape": {...}, "occurrence": {"time": ...}, "placement": {"sym": "id", "context": "exact", ...}}

A measure path is `<scope>.<field>[.<field>...]`, optionally with `[k]` (an int, a quoted string, or `param`, the
rule's parameter for this item): `room.*`, `door.*`, `pair.*` read one entry of `rooms`, `doors`, `pairs` (the level the
rule iterates); `parse.*`, `apartment.*`, `shape.*`, `occurrence.*`, `placement.*` read that block of the placement.
`[k]` on a list is element k (0-based; `room.narrow_cells[4]` is the k = 4 entry of the 9-entry list).

Three-valued results. A missing value (absent key, or a path through a missing block) is NOT COMPUTABLE; a null value is
not computable too (paths.json: "a null value means not computable for that entry"), except in a leaf whose parameter is
itself null (`apartment.furnisher.error == null` in F60), where null is the value compared. `all` fails when any leaf
fails, else is not computable when any leaf is, else passes; `any` mirrors it; `not` keeps not computable. A rule's
`requires` paths must be computable and not false, else the item is not computable (never pass).

Per rule and placement the result is `pass`, `fail` (with one item per failing room, door, pair or the apartment: values,
parameters, deficit), `not_computable` (with the reasons) or `not_applicable` (the `applies_to.apt_types` or the `when`
guard exclude the apartment). A room-level rule fails if it fails for any room it applies to; a rule that applies to no
room passes. Several versions of one rule id in one rule set (DOOR 1 and 2 in `base-2026-10-13`) give one result under
that id: it fails if any version fails.

Built-ins (versioned code, `BUILTINS`): `programme` (R1) and `reach` (R8 version 3: a walk over the stored doors); for the
rule set that reads the plan's model M2 (docs/open_walls.md section 2, H117) `door_form` (DOOR 3, DOORW 1), `reach_graph`
(REACH 1, R8 5 on the access graph), `graph_tree` (R13 2), `openings` (OPENW 1, STUB 1) and `design` (H194: HALLF, ENTH, SLEEPH, ENCL, JOG, HALLD 1; H196: BEDL, KOPEN 1). A room-level rule may name
`room_type`, the path of the type its `applies_to.room_types` and `by_room_type` read (default the type as drawn; R3 2,
R6 2 and R7 2 read `room.judged_type`, an open kitchen by the plan's model). A rule's `allowance` (decision AP50,
`stc.evals.allowance`) says which of its numbers are lowered by the wall allowance and, once converted, for which panel;
the evaluator reads the parameter as it stands.

Use: `compile_ruleset(resolved)` once (`stc.evals.rulesets.resolve` gives the resolved rule set), then `.evaluate(m)`
or `.evaluate_many(ms)`.
"""
from __future__ import annotations

import ast
import math
import re
import string
from typing import Any, Callable, Iterable

__all__ = ["NC", "RuleError", "compile_rule", "compile_ruleset", "CompiledRuleSet", "rule_paths", "BUILTINS",
           "PLACEMENT_SCOPES", "ITEM_SCOPES"]


class RuleError(ValueError):
    """A rule or rule set that does not follow the format."""


class _NC:
    __slots__ = ()

    def __repr__(self):
        return "NC"

    def __bool__(self):
        raise TypeError("NC (not computable) has no truth value; compare with `is NC`")


NC = _NC()                      # not computable
NA = "not_applicable"           # a builtin's answer when the rule does not concern the plan (H196: BEDL, KOPEN)
_MISSING = NC                   # a missing value is not computable

ITEM_SCOPES = {"room": "rooms", "door": "doors", "pair": "pairs"}          # scope -> collection of the measure dict
LEVEL_SCOPE = {"room": "room", "door": "door", "room_pair": "pair", "apartment": None}
PLACEMENT_SCOPES = ("parse", "apartment", "shape", "occurrence", "placement")
OPS = (">=", "<=", ">", "<", "==", "!=", "in", "not_in")
FUNCS = {"ceil": math.ceil, "floor": math.floor, "round": round, "min": min, "max": max, "abs": abs}
STATUS = ("pass", "fail", "not_computable", "not_applicable")


# ------------------------------------------------------------------------------------------------ three-valued logic --

def _and(vals: Iterable) -> Any:
    nc = False
    for v in vals:
        if v is False:
            return False
        if v is NC:
            nc = True
    return NC if nc else True


def _or(vals: Iterable) -> Any:
    nc = False
    for v in vals:
        if v is True:
            return True
        if v is NC:
            nc = True
    return NC if nc else False


def _truth(v) -> Any:
    if v is NC or v is True or v is False:
        return v
    if v is None:
        return NC
    return bool(v)


_RAW_OPS = {">=": lambda v, p: v >= p, "<=": lambda v, p: v <= p, ">": lambda v, p: v > p, "<": lambda v, p: v < p,
            "==": lambda v, p: v == p, "!=": lambda v, p: v != p, "in": lambda v, p: v in p, "not_in": lambda v, p: v not in p}


def _mk_cmp(op: str) -> Callable:
    """cmp(value, param) for one op, with the null rule of the module docstring: True, False or NC."""
    if op not in _RAW_OPS:
        raise RuleError(f"unknown op {op!r}; use one of {OPS}")
    f = _RAW_OPS[op]

    def cmp(value, param):
        if value is NC or (value is None and param is not None):
            return NC
        try:
            return f(value, param)
        except TypeError:
            return NC
    return cmp


_CMP = {op: _mk_cmp(op) for op in _RAW_OPS}


def compare(value, op: str, param) -> Any:
    """`value op param` with the null rule of the module docstring. Returns True, False or NC."""
    c = _CMP.get(op)
    if c is None:
        raise RuleError(f"unknown op {op!r}; use one of {OPS}")
    return c(value, param)


# ------------------------------------------------------------------------------------------------ placement context --

class Ctx:
    """One placement during evaluation: the measure dict plus lazily built lookups."""
    __slots__ = ("m", "_rooms", "_by_char", "valid")

    def __init__(self, m: dict):
        self.m = m
        self._rooms = None
        self._by_char = None
        self.valid = NC

    def collection(self, name: str):
        nc = self.m.get("not_computable")
        if nc and name in nc:                                 # the record says the whole block is not computable
            return None
        v = self.m.get(name)
        if name == "rooms" and isinstance(v, dict):          # tolerated: rooms keyed by char
            if self._rooms is None:
                self._rooms = [v[k] for k in sorted(v)]
            return self._rooms
        return v

    def by_char(self) -> dict:
        if self._by_char is None:
            rooms = self.collection("rooms") or []
            self._by_char = {r.get("char"): r for r in rooms}
        return self._by_char


# ------------------------------------------------------------------------------------------------ expressions --------

class _Expr:
    """A compiled expression (guard `when`, `deficit`, door-count conditions of built-ins): fn(ctx, item, env) -> value.
    `env` carries `value` and `param` (the item's measured value and parameter). Paths read like leaves."""

    def __init__(self, src: str, level_scope: str | None):
        self.src = src
        self.level_scope = level_scope
        self.paths: set[str] = set()
        self.getter = None
        try:
            tree = ast.parse(src, mode="eval")
        except SyntaxError as e:
            raise RuleError(f"expression {src!r}: {e}") from None
        self._root = tree.body
        self._raw: dict = {}
        self.fn = self._c(tree.body)

    # path of an Attribute/Subscript chain rooted at a scope name, or None
    def _path(self, node):
        keys = []
        while True:
            if isinstance(node, ast.Attribute):
                keys.append(("k", node.attr))
                node = node.value
            elif isinstance(node, ast.Subscript):
                keys.append(("i", node.slice))
                node = node.value
            else:
                break
        if isinstance(node, ast.Name) and (node.id in ITEM_SCOPES or node.id in PLACEMENT_SCOPES) and keys:
            keys.reverse()
            return node.id, keys
        return None

    def _c(self, node) -> Callable:
        p = self._path(node) if isinstance(node, (ast.Attribute, ast.Subscript)) else None
        if p is not None:
            scope, keys = p
            if scope in ITEM_SCOPES and scope != self.level_scope:
                raise RuleError(f"expression {self.src!r}: scope '{scope}' is not the rule's level")
            steps = []
            text = scope
            for kind, k in keys:
                if kind == "k":
                    steps.append(("k", k))
                    text += "." + k
                else:
                    if isinstance(k, ast.Name) and k.id == "param":
                        steps.append(("param", None))
                        text += "[param]"
                    elif isinstance(k, ast.Constant) and isinstance(k.value, (int, str)):
                        steps.append(("i", k.value))
                        text += f"[{k.value!r}]"
                    else:
                        raise RuleError(f"expression {self.src!r}: index must be an int, a string or param")
            self.paths.add(_strip_index(text))
            getter = _make_getter(scope, steps)
            if node is self._root:
                self.getter = getter
            fn = lambda ctx, item, env: getter(ctx, item, env.get("param") if env else None)   # noqa: E731
            if not any(k == "param" for k, _ in steps):
                self._raw[id(fn)] = getter
            return fn
        if isinstance(node, ast.Constant):
            v = node.value
            return lambda ctx, item, env: v
        if isinstance(node, ast.Name):
            if node.id in ("value", "param"):
                nm = node.id
                return lambda ctx, item, env: (env.get(nm, NC) if env else NC)
            if node.id in ("true", "false", "null"):
                v = {"true": True, "false": False, "null": None}[node.id]
                return lambda ctx, item, env: v
            raise RuleError(f"expression {self.src!r}: unknown name {node.id!r}")
        if isinstance(node, (ast.List, ast.Tuple)):
            parts = [self._c(e) for e in node.elts]
            return lambda ctx, item, env: [f(ctx, item, env) for f in parts]
        if isinstance(node, ast.BoolOp):
            parts = [self._c(e) for e in node.values]
            stop = isinstance(node.op, ast.Or)             # Or stops at True, And at False

            def _bool(ctx, item, env):
                nc = False
                for f in parts:
                    t = _truth(f(ctx, item, env))
                    if t is stop:
                        return stop
                    if t is NC:
                        nc = True
                return NC if nc else (not stop)
            return _bool
        if isinstance(node, ast.UnaryOp):
            f = self._c(node.operand)
            if isinstance(node.op, ast.Not):
                def _not(ctx, item, env):
                    t = _truth(f(ctx, item, env))
                    return NC if t is NC else (not t)
                return _not
            if isinstance(node.op, ast.USub):
                return lambda ctx, item, env: _arith(lambda a: -a, f(ctx, item, env))
            if isinstance(node.op, ast.UAdd):
                return f
        if isinstance(node, ast.BinOp):
            a, b = self._c(node.left), self._c(node.right)
            ops = {ast.Add: lambda x, y: x + y, ast.Sub: lambda x, y: x - y, ast.Mult: lambda x, y: x * y,
                   ast.Div: lambda x, y: x / y, ast.FloorDiv: lambda x, y: x // y, ast.Mod: lambda x, y: x % y,
                   ast.Pow: lambda x, y: x ** y}
            op = ops.get(type(node.op))
            if op is None:
                raise RuleError(f"expression {self.src!r}: operator {type(node.op).__name__} not allowed")
            return lambda ctx, item, env: _arith(op, a(ctx, item, env), b(ctx, item, env))
        if isinstance(node, ast.Compare):
            left = self._c(node.left)
            rights = [self._c(c) for c in node.comparators]
            names = {ast.GtE: ">=", ast.LtE: "<=", ast.Gt: ">", ast.Lt: "<", ast.Eq: "==", ast.NotEq: "!=",
                     ast.In: "in", ast.NotIn: "not_in"}
            ops = [names.get(type(o)) for o in node.ops]
            if None in ops:
                raise RuleError(f"expression {self.src!r}: comparison not allowed")
            if len(ops) == 1 and id(left) in self._raw and isinstance(node.comparators[0], ast.Constant):
                cmpc, g, const = _CMP[ops[0]], self._raw[id(left)], node.comparators[0].value

                def _cmpc(ctx, item, env):
                    return cmpc(g(ctx, item, None), const)
                return _cmpc
            if len(ops) == 1:
                cmp1, right = _CMP[ops[0]], rights[0]

                def _cmp1(ctx, item, env):
                    y = right(ctx, item, env)
                    return NC if y is NC else cmp1(left(ctx, item, env), y)
                return _cmp1

            def _cmp(ctx, item, env):
                x = left(ctx, item, env)
                res = []
                for op, r in zip(ops, rights):
                    y = r(ctx, item, env)
                    res.append(compare(x, op, y) if y is not NC else NC)
                    x = y
                return _and(res)
            return _cmp
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUNCS and not node.keywords:
            fn = FUNCS[node.func.id]
            args = [self._c(a) for a in node.args]
            return lambda ctx, item, env: _arith(fn, *[f(ctx, item, env) for f in args])
        raise RuleError(f"expression {self.src!r}: {type(node).__name__} not allowed")

    def __call__(self, ctx, item=None, env=None):
        return self.fn(ctx, item, env)


def _arith(fn, *args):
    for a in args:
        if a is NC or a is None:
            return NC
    try:
        return fn(*args)
    except (TypeError, ZeroDivisionError, ValueError, OverflowError):
        return NC


def _strip_index(path: str) -> str:
    """`room.narrow_cells[param]` -> `room.narrow_cells[k]` (the form paths.json lists)."""
    out, depth = [], 0
    i = 0
    while i < len(path):
        ch = path[i]
        if ch == "[":
            j = path.index("]", i)
            out.append("[k]")
            i = j + 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def _make_getter(scope: str, steps: list) -> Callable:
    """getter(ctx, item, param) for a path; NC when anything on the way is missing or null."""
    item_scope = scope in ITEM_SCOPES
    if item_scope and len(steps) == 1 and steps[0][0] == "k":
        key = steps[0][1]
        return lambda ctx, item, param: item.get(key, NC) if isinstance(item, dict) else NC

    def get(ctx, item, param):
        if item_scope:
            obj = item
        else:
            m = ctx.m
            nc = m.get("not_computable")
            obj = NC if (nc and scope in nc) else m.get(scope, NC)
        for kind, k in steps:
            if obj is NC or obj is None:
                return NC
            if kind == "param":
                k = param
                if k is NC or k is None:
                    return NC
                if isinstance(k, float) and k.is_integer():
                    k = int(k)
            if isinstance(obj, dict):
                if kind == "k":
                    obj = obj.get(k, NC)
                else:
                    obj = obj[k] if k in obj else obj.get(str(k), NC)
            elif isinstance(obj, (list, tuple)) and kind != "k":
                if isinstance(k, int) and 0 <= k < len(obj):
                    obj = obj[k]
                else:
                    return NC
            else:
                return NC
        return obj
    return get


def _parse_path(path: str, level_scope: str | None):
    """A measure path as used in `measure` and `requires`: compiled with the expression compiler (one path only)."""
    e = _Expr(path, level_scope)
    if len(e.paths) != 1 or e.getter is None:
        raise RuleError(f"not a measure path: {path!r}")
    return e


# ------------------------------------------------------------------------------------------------ derived measures --

def _derived_max_shared_run_with(spec: dict) -> Callable:
    """room.max_shared_run_with (paths.json, 'provided (derived)'): the longest straight shared run of the room with any
    room of `with_types`, from `room.max_shared_run_by_type`; a run shorter than `adjacency_min_grids` counts as 0 (E12
    counts only adjacent rooms, check.py lines 365 to 370 and 467 to 468)."""
    with_types = list(spec.get("with_types") or [])
    min_g = spec.get("adjacency_min_grids", 0)

    def get(ctx, item, param):
        by = item.get("max_shared_run_by_type", NC) if isinstance(item, dict) else NC
        if by is NC or by is None:
            return NC
        best = 0
        for t in with_types:
            v = by.get(t)
            if v is not None and v >= min_g and v > best:
                best = v
        return best
    return get


def _derived_judged_type(spec: dict) -> Callable:
    """room.judged_type (paths.json, 'provided (derived)'; docs/open_walls.md 2.4): the type a room is judged by under
    the rule sets that read the plan's model M2: "Open kitchen" for a Kitchen that counts as open (`room.plan2.kitchen_kind`
    "open": its longest straight opening toward a Living room or Studio is at least the open kitchen's number), else the
    room's type after the lift (`room.plan2.type`: an Open kitchen of an older plan is a Kitchen; one that fails today's
    R10 is a closed kitchen). Not computable without the plan2 fields."""
    def get(ctx, item, param):
        p = item.get("plan2", NC) if isinstance(item, dict) else NC
        if not isinstance(p, dict):
            return NC
        t = p.get("type")
        if t is None:
            return NC
        return "Open kitchen" if p.get("kitchen_kind") == "open" else t
    return get


DERIVED = {"room.max_shared_run_with": (_derived_max_shared_run_with, "room.max_shared_run_by_type"),
           "room.judged_type": (_derived_judged_type, ("room.plan2.type", "room.plan2.kitchen_kind"))}


def _derived_sources(path: str) -> set:
    src = DERIVED[path][1]
    return set(src) if isinstance(src, (tuple, list)) else {src}


def _type_getter(rule: dict) -> Callable:
    """getter(ctx, item) of the room type that selects `applies_to.room_types` and `by_room_type` parameters: the field
    `room_type` of the rule (a room measure path or a derived path, H117: `room.judged_type`), default the room's own
    `type` (the type as drawn, G02)."""
    path = rule.get("room_type")
    if not path:
        return lambda ctx, item: item.get("type") if isinstance(item, dict) else None
    if path in DERIVED:
        g = DERIVED[path][0](dict(rule))
    else:
        g = _parse_path(path, "room").getter
    return lambda ctx, item: _nc_if_null(g(ctx, item, None))


def _nc_if_null(v):
    return NC if v is None else v


def _derived_pieces(spec: dict) -> Callable:
    """room.pieces (paths.json, 'provided (derived)'; app check S1 2, docs/open_walls.md 2.1): the number of pieces a
    room is in: its cells' 4-connected components (G04), or more where free-standing walls cut it apart (the regions of
    the plan's model M2 holding its letter, `room.plan2_checks.regions`). Without the regions it is the components when
    the plan has no free-standing wall (`apartment.plan2.n_free_walls` 0), else not computable."""
    def get(ctx, item, param):
        if not isinstance(item, dict):
            return NC
        comp = item.get("components", NC)
        if comp is NC or comp is None:
            return NC
        pc = item.get("plan2_checks")
        if isinstance(pc, dict) and pc.get("regions") is not None:
            return max(comp, pc["regions"])
        apt = ctx.m.get("apartment")
        p2 = apt.get("plan2") if isinstance(apt, dict) else None
        if isinstance(p2, dict) and p2.get("n_free_walls") == 0:
            return comp
        return NC
    return get


DERIVED["room.pieces"] = (_derived_pieces, ("room.components", "room.plan2_checks.regions", "apartment.plan2.n_free_walls"))


# ------------------------------------------------------------------------------------------------ leaves and trees ---

def _per_apt(ctx, v):
    """A value of `by_room_type` that differs by apartment type (H192, T021: the table Room types with a column per
    apartment type): `{"by_apt_type": {"1r": ..., ..., "5r": ...}}` gives the apartment's own; any other value as it is."""
    if isinstance(v, dict) and "by_apt_type" in v:
        apt = ctx.m.get("apartment") or {}
        return v["by_apt_type"].get(apt.get("type"), NC)
    return v


class _Leaf:
    __slots__ = ("path", "op", "param_spec", "getter", "level_scope", "is_ruleset", "src", "pk", "table", "cmp", "type_of")

    def __init__(self, leaf: dict, level_scope: str | None, rule: dict):
        self.src = leaf
        self.type_of = _type_getter(rule) if (level_scope == "room" and rule.get("room_type")) else None
        self.is_ruleset = "ruleset" in leaf
        if self.is_ruleset:
            if leaf["ruleset"] != "valid":
                raise RuleError(f"leaf {leaf}: only {{'ruleset': 'valid'}} is supported")
            self.path = "ruleset:valid"
            return
        if set(leaf) - {"measure", "op", "param", "with_types", "adjacency_min_grids", "note"}:
            raise RuleError(f"leaf {leaf}: unknown fields {sorted(set(leaf) - {'measure', 'op', 'param', 'with_types', 'adjacency_min_grids', 'note'})}")
        self.path = leaf["measure"]
        self.op = leaf["op"]
        if self.op not in OPS:
            raise RuleError(f"leaf {leaf}: op must be one of {OPS}")
        self.param_spec = leaf.get("param")
        self.cmp = _CMP[self.op]
        self.pk, self.table = 0, None
        if isinstance(self.param_spec, dict):
            if "by_room_type" in self.param_spec:
                self.pk, self.table = 1, self.param_spec["by_room_type"]
            elif "by_apt_type" in self.param_spec:
                self.pk, self.table = 2, self.param_spec["by_apt_type"]
        self.level_scope = level_scope
        if self.path in DERIVED:
            spec = dict(rule)
            spec.update({k: leaf[k] for k in ("with_types", "adjacency_min_grids") if k in leaf})
            self.getter = DERIVED[self.path][0](spec)
        else:
            e = _parse_path(self.path, level_scope)
            self.getter = e.getter

    def param_for(self, ctx, item):
        p = self.param_spec
        if isinstance(p, dict):
            if "by_room_type" in p:
                t = self.type_of(ctx, item) if self.type_of is not None else (item.get("type") if isinstance(item, dict) else None)
                return NC if t is NC else _per_apt(ctx, p["by_room_type"].get(t, NC))
            if "by_apt_type" in p:
                apt = ctx.m.get("apartment") or {}
                return p["by_apt_type"].get(apt.get("type"), NC)
        return p

    def __call__(self, ctx, item):
        """(truth, value, param)"""
        if self.is_ruleset:
            return ctx.valid, None, None
        pk = self.pk
        if pk == 0:
            param = self.param_spec
        elif pk == 1:
            if not isinstance(item, dict):
                param = NC
            else:
                t = self.type_of(ctx, item) if self.type_of is not None else item.get("type")
                if t is NC:
                    return NC, NC, None          # the type is not computable: the item is (not skipped as typeless)
                param = _per_apt(ctx, self.table.get(t, NC))
        else:
            apt = ctx.m.get("apartment") or {}
            param = self.table.get(apt.get("type"), NC)
        if param is NC:
            return NC, NC, NC
        value = self.getter(ctx, item, param)
        return self.cmp(value, param), value, param


def _compile_tree(node: dict, level_scope, rule) -> Callable:
    """fn(ctx, item) -> truth for a boolean predicate tree; leaves via _Leaf."""
    if "all" in node or "any" in node:
        key = "all" if "all" in node else "any"
        stop = key == "any"                                  # any stops at True, all at False
        simple = _simple_leaves(node[key], level_scope)
        if simple is not None:
            def _fused(ctx, item):
                nc = False
                for k, cmp, param in simple:
                    t = cmp(item.get(k, NC), param)
                    if t is stop:
                        return stop
                    if t is NC:
                        nc = True
                return NC if nc else (not stop)
            return _fused
        parts = [_compile_tree(n, level_scope, rule) for n in node[key]]

        def _comb(ctx, item):
            nc = False
            for f in parts:
                t = f(ctx, item)
                if t is stop:
                    return stop
                if t is NC:
                    nc = True
            return NC if nc else (not stop)
        return _comb
    if "not" in node:
        f = _compile_tree(node["not"], level_scope, rule)

        def _n(ctx, item):
            t = f(ctx, item)
            return NC if t is NC else (not t)
        return _n
    leaf = _Leaf(node, level_scope, rule)
    return lambda ctx, item: leaf(ctx, item)[0]


def _simple_leaves(nodes: list, level_scope):
    """[(field, cmp, param)] when every node is a leaf `<level scope>.<field> <op> <constant>`, else None."""
    if level_scope is None:
        return None
    out = []
    for n in nodes:
        if set(n) - {"measure", "op", "param"} or "measure" not in n:
            return None
        path, param = n["measure"], n.get("param")
        if path in DERIVED or isinstance(param, dict) or n["op"] not in _CMP:
            return None
        if not re.fullmatch(level_scope + r"\.[A-Za-z_]\w*", path):
            return None
        out.append((path.split(".", 1)[1], _CMP[n["op"]], param))
    return out


def _tree_leaves(node: dict, level_scope, rule) -> list:
    if "all" in node or "any" in node:
        out = []
        for n in node["all" if "all" in node else "any"]:
            out += _tree_leaves(n, level_scope, rule)
        return out
    if "not" in node:
        return _tree_leaves(node["not"], level_scope, rule)
    return [_Leaf(node, level_scope, rule)]


# ------------------------------------------------------------------------------------------------ built-ins -----------

def builtin_programme(ctx: Ctx, args: dict, rule: dict):
    """R1: `rules.programme_fail` (E10 rules.py lines 171 to 191) on `apartment.room_types` for `apartment.type`.
    One failure item per failure string, as the checker printed one R1 line per string (check.py lines 288 to 292).
    args: required {type: [room types, with repeats]}, optional_at_most_once {type: [...]}, kitchens_exactly (int or
    null: the kitchen-zone rule of 2026-10-02), kitchen_types, optional_any {type: [...]} (any number of times, H192)."""
    apt = ctx.m.get("apartment")
    if not isinstance(apt, dict):
        return NC, [], "apartment block missing"
    typ, have = apt.get("type"), apt.get("room_types")
    if typ is None or have is None:
        return NC, [], "apartment.type or apartment.room_types not computable"
    req = args["required"].get(typ)
    if req is None:
        return NC, [], f"no programme for apartment type {typ!r}"
    fails = []
    extra = list(have)
    for t in req:
        if t in extra:
            extra.remove(t)
        else:
            fails.append({"kind": "missing", "missing": t, "message": f"R1 missing {t}"})
    k = args.get("kitchens_exactly")
    if k is not None:
        kt = args.get("kitchen_types", ["Kitchen", "Open kitchen"])
        kitchens = [t for t in extra if t in kt]
        if len(kitchens) != k:
            fails.append({"kind": "kitchens", "value": len(kitchens), "param": k,
                          "message": f"R1 needs exactly one kitchen (Kitchen or Open kitchen), has {len(kitchens)}"})
        for t in kitchens:
            extra.remove(t)
    # H192: the types an apartment of this type may have any number of times (the table's `any` and `N+`); absent in
    # every authored rule set, so their verdicts do not change
    free = set((args.get("optional_any") or {}).get(typ) or [])
    extra = [t for t in extra if t not in free]
    optional = args["optional_at_most_once"].get(typ, [])
    if any(t not in optional for t in extra) or len(extra) != len(set(extra)):
        fails.append({"kind": "programme", "extra": sorted(extra), "message": "R1 programme"})
    return (False if fails else True), fails, None


def builtin_reach(ctx: Ctx, args: dict, rule: dict):
    """R8 version 3 (and the rule (a) variant, version 4): a walk over the stored doors (D01), no inference.

    - Entrance room: `apartment.entrance_room` (G14). None: one item `no_entrance_room`. Not a hub: one item
      `entrance_not_hub`. With `walk_after_entrance_failure` false nothing else is evaluated, as in E12 (check.py lines
      419 to 423: the walk runs only when the entrance room is a hub).
    - `entry_via_open_kitchen` (rule (a), 2026-10-02 to 07): an entrance into an Open kitchen zone sharing a straight
      run of at least `min_shared_run_grids` with a Living room or Studio counts as entering that room (the longest
      run, then the larger char; check.py lines 410 to 418).
    - A stored interior door counts when `door_counts_when` holds for it (by default every door; the release rule sets
      drop a designed point door that fails E12's door checks, which E12 dropped: check.py lines 371 to 401).
    - A room other than an Open kitchen zone is reached when a counted door enters it from a reached hub; an Open kitchen
      zone when it shares a run of at least `open_kitchen_min_shared_run_grids` (`room.neighbours`) with a reached room
      of `open_kitchen_reached_from` (check.py lines 446 to 452). A walk from the entrance room (E12 repeats its loop
      until nothing changes; reachability is monotone, so both reach the same rooms).
    - Every room left unreached is one item: `entered_from_non_hub` when a counted door enters it from a room that is
      not a hub (E12's R8/R9 line, check.py lines 457 to 459), else `unreached`.
    """
    rooms = ctx.collection("rooms")
    doors = ctx.collection("doors")
    apt = ctx.m.get("apartment")
    if rooms is None or doors is None or not isinstance(apt, dict) or "entrance_room" not in apt:
        return NC, [], "rooms, doors or apartment.entrance_room not computable"
    hubs = set(args["hubs"])
    by_char = ctx.by_char()
    typ = {c: r.get("type") for c, r in by_char.items()}
    entry = apt.get("entrance_room")
    if entry is not None and entry not in by_char:
        return NC, [], f"entrance room {entry!r} is not a room"
    if entry is None:
        return False, [{"kind": "no_entrance_room", "message": "R8 no room owns the entrance door cells"}], None
    reached = set()
    via = args.get("entry_via_open_kitchen")
    redirected = False
    if via and typ.get(entry) == "Open kitchen":
        nb = by_char[entry].get("neighbours") or {}
        cand = [b for b, run in nb.items() if b in typ and typ[b] in via["to"]
                and run is not None and run >= args.get("open_kitchen_min_shared_run_grids", 2) and run >= via["min_shared_run_grids"]]
        if cand:
            reached.add(entry)
            entry = max(cand, key=lambda b: (nb[b], b))
            redirected = True
    if args.get("entrance_must_be_hub", True) and typ.get(entry) not in hubs:
        items = [{"kind": "entrance_not_hub", "room": entry, "type": typ.get(entry),
                  "message": f"R8 entrance opens into '{entry}' ({typ.get(entry)}); must be one of {sorted(hubs)}"}]
        if not args.get("walk_after_entrance_failure", False):
            return False, items, None
    else:
        items = []
    reached.add(entry)
    cond = _reach_cond(args)
    entering: dict[str, list] = {}
    children: dict[str, list] = {}
    for d in doors:
        if d.get("kind") != "interior":
            continue
        rm, fr = d.get("room"), d.get("from")
        if rm not in by_char or fr not in by_char:
            continue
        if cond is not None and cond(ctx, d, None) is not True:
            continue
        entering.setdefault(rm, []).append(fr)
        if typ[rm] != "Open kitchen":
            children.setdefault(fr, []).append(rm)
    ok_from = args.get("open_kitchen_reached_from", ["Living room", "Studio"])
    ok_min = args.get("open_kitchen_min_shared_run_grids", 2)
    zones_of: dict[str, list] = {}                     # a living room or studio -> the zones it reaches
    for c, r in by_char.items():
        if typ[c] == "Open kitchen":
            for b, run in (r.get("neighbours") or {}).items():
                if run is not None and run >= ok_min and typ.get(b) in ok_from and typ.get(b) in hubs:
                    zones_of.setdefault(b, []).append(c)
    stack = list(reached)
    while stack:
        x = stack.pop()
        if typ.get(x) not in hubs:
            continue
        for c in children.get(x, ()):
            if c not in reached:
                reached.add(c)
                stack.append(c)
        for c in zones_of.get(x, ()):
            if c not in reached:
                reached.add(c)
                stack.append(c)
    unreached = [c for c in sorted(by_char) if c not in reached]
    # a door completion under rule (a) stores the redirect (`apartment.entrance_via`, H008): its tree is complete and a
    # room left unreached is unreached; without it, rooms behind the zone may lack their (never inferred) door
    if redirected and not apt.get("entrance_via") and any(c for c in unreached if typ[c] != "Open kitchen" and not entering.get(c)):
        return NC, [], ("entrance rule (a): the stored door tree was completed without rule (a), so rooms behind an "
                        "entrance into an Open kitchen zone have no stored door")
    for c in unreached:
        nh = [f for f in entering.get(c, ()) if typ[f] not in hubs]
        if nh:
            items.append({"kind": "entered_from_non_hub", "room": c, "type": typ[c], "from": nh[-1],
                          "message": f"R8/R9 room '{c}' ({typ[c]}) entered from '{nh[-1]}' ({typ[nh[-1]]}), which is not a hub"})
        else:
            items.append({"kind": "unreached", "room": c, "type": typ[c],
                          "message": f"R8 room '{c}' ({typ[c]}) not reachable"})
    return (False if items else True), items, None


_REACH_COND_CACHE: dict = {}


def _reach_cond(args):
    src = args.get("door_counts_when")
    if not src:
        return None
    if src not in _REACH_COND_CACHE:
        _REACH_COND_CACHE[src] = _Expr(src, "door")
    return _REACH_COND_CACHE[src]


# ---- built-ins of the rule set that reads the plan's model M2 (docs/open_walls.md section 2; package P2, H117) --------

def _side_of(at):
    """(orientation, line, position) of a cell side given by its midpoint (grid units), or None for a point that is no
    cell side (`stc.plan2.side_at`)."""
    try:
        x, y = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError, KeyError):
        return None
    if x.is_integer() and not y.is_integer() and (y - 0.5).is_integer():
        return ("v", int(x), int(y - 0.5))
    if y.is_integer() and not x.is_integer() and (x - 0.5).is_integer():
        return ("h", int(y), int(x - 0.5))
    return None


def _side_runs(sides) -> list:
    """Maximal straight runs of consecutive sides: [[side, ...]] in (orientation, line, position) order."""
    out = []
    for s in sorted(set(sides)):
        if out and out[-1][-1][0] == s[0] and out[-1][-1][1] == s[1] and out[-1][-1][2] + 1 == s[2]:
            out[-1].append(s)
        else:
            out.append([s])
    return out


def _run_ends(run) -> list:
    o, line, lo, hi = run[0][0], run[0][1], run[0][2], run[-1][2] + 1
    return [[line, lo], [line, hi]] if o == "v" else [[lo, line], [hi, line]]


def builtin_door_form(ctx: Ctx, args: dict, rule: dict):
    """DOOR version 3 (`check: form`, the app check: form only, any width) and DOORW version 1 (`check: width`, a design
    rule: every designed interior door exactly `sides` cell sides), over the stored doors as geom groups them (G13: the
    entries of one room, `from` and origin).

    - form, a designed interior door (origin `designed`): both rooms are rooms of the plan, every entry is a cell side
      (a point that is no cell side is a legacy point door, which the plan's model cannot hold as a door of the drawing),
      and every side lies on the boundary the two rooms share (`door.sides_on_shared_wall` for 2 or more entries,
      `door.on_shared_run` for one). Its sides may form several straight runs: each is one door (several doors per room,
      decision AP41).
    - form, an inferred or app door drawn as a point (`door.form` point): E12's check of a door point, exactly DOOR
      version 1 (known rooms, not into an Open kitchen, on a shared run of at least 2 grids, at least 0.75 grid from both
      its ends); an inferred door of 2 or more entries is not judged (as under every rule set before).
    - width, a designed interior door: every straight run of its sides has exactly `sides` sides; a point door has none.

    One failure item per door (form) or per door run of the wrong width (width), with `kind`, `door` (the geom index),
    `room`, `from`, `origin` and for the width `value` (sides) and `param`."""
    doors = ctx.collection("doors")
    if doors is None:
        return NC, [], "doors not computable"
    check = args.get("check", "form")
    want = args.get("sides", 2)
    tag = rule.get("rule", "DOOR")
    items, nc = [], False
    for d in doors:
        if d.get("kind") != "interior":
            continue
        rm, fr = d.get("room"), d.get("from")
        base = {"door": d.get("index"), "room": rm, "from": fr, "origin": d.get("origin"), "type": d.get("target_type")}
        designed = d.get("origin", "designed") == "designed"
        ats = d.get("at") or []
        sides = [_side_of(a) if a is not None else None for a in ats]
        if check == "width":
            if not designed:
                continue
            if not ats or None in sides:
                items.append(dict(base, kind="no_width", value=None, param=want,
                                  message=f"{tag} door of room '{rm}' from '{fr}' is a point, not {want} cell sides"))
                continue
            for run in _side_runs(sides):
                if len(run) != want:
                    n = len(run)
                    items.append(dict(base, kind="width", value=n, param=want, ends=_run_ends(run),
                                      message=f"{tag} door of room '{rm}' from '{fr}' is {n} cell side{'' if n == 1 else 's'} wide; exactly {want}"))
            continue
        if designed:
            if not d.get("known"):
                items.append(dict(base, kind="unknown_room", message=f"{tag} door of room '{rm}' from '{fr}' names a room the plan does not have"))
            elif not ats or None in sides:
                items.append(dict(base, kind="not_on_a_side", message=f"{tag} door of room '{rm}' from '{fr}' is a point, not on cell sides"))
            else:
                on = d.get("sides_on_shared_wall") if len(ats) >= 2 else d.get("on_shared_run")
                if on is None:
                    nc = True
                elif on is not True:
                    items.append(dict(base, kind="not_on_shared_wall",
                                      message=f"{tag} door of room '{rm}' from '{fr}' does not lie on the wall the two rooms share"))
            continue
        if d.get("form") != "point":
            continue
        names = ["door.known", "door.target_type", "door.on_shared_run", "door.run_grids", "door.end_distance_grids"]
        tests = [d.get("known") is True, d.get("target_type") != "Open kitchen", d.get("on_shared_run"),
                 None if d.get("run_grids") is None else d["run_grids"] >= 2,
                 None if d.get("end_distance_grids") is None else d["end_distance_grids"] >= 0.75]
        if any(t is False for t in tests):
            bad = [n for n, t in zip(names, tests) if t is False]
            items.append(dict(base, kind="point", failed=bad,
                              message=f"{tag} {d.get('origin')} door point of room '{rm}' from '{fr}' at {d.get('at')}: {', '.join(bad)}"))
        elif any(t is None for t in tests):
            nc = True
    if items:
        return False, items, None
    if nc:
        return NC, [], "a door's position is not computable"
    return True, [], None


def builtin_reach_graph(ctx: Ctx, args: dict, rule: dict):
    """REACH version 1 (`through: any`, the app check) and R8 version 5 (`through: hubs`, a design rule), on the access
    graph of the plan's model M2 (`plan2`: rooms and the entrance joined by doors and openings).

    - The entrance room is geom's (`apartment.entrance_room`, G14): absent (a tied vote, AR21) is not computable; null is
      one item `no_entrance_room`.
    - R8 5: the entrance room must be a hub (`entrance_must_be_hub`), else one item `entrance_not_hub` and, with
      `walk_after_entrance_failure` false, nothing else (as R8 3); every room must be reached on a path whose inner rooms
      are all hubs (`room.plan2.reached_through_circulation`); a room that is not is `entered_from_non_hub` when it is
      reached at all (`from` the nearest room on its tree path that is not a hub), else `unreached`.
    - REACH 1: every room on some path from the entrance (`room.plan2.reached`), whatever rooms it passes; one item
      `unreached` per room that is not."""
    apt = ctx.m.get("apartment")
    rooms = ctx.collection("rooms")
    if rooms is None or not isinstance(apt, dict) or "entrance_room" not in apt:
        return NC, [], "rooms or apartment.entrance_room not computable"
    entry = apt.get("entrance_room")
    hubs = set(args.get("hubs") or ())
    by = {r.get("char"): r for r in rooms}
    typ = {c: r.get("type") for c, r in by.items()}
    tag = rule.get("rule", "R8")
    if entry is None:
        return False, [{"kind": "no_entrance_room", "message": f"{tag} no room owns the entrance door cells"}], None
    p2 = apt.get("plan2")
    if not isinstance(p2, dict) or entry not in by:
        return NC, [], "the access graph (apartment.plan2) is not computable"
    items = []
    via_hubs = args.get("through") == "hubs"
    if via_hubs and args.get("entrance_must_be_hub", True) and typ.get(entry) not in hubs:
        items.append({"kind": "entrance_not_hub", "room": entry, "type": typ.get(entry),
                      "message": f"{tag} entrance opens into '{entry}' ({typ.get(entry)}); must be one of {sorted(hubs)}"})
        if not args.get("walk_after_entrance_failure", False):
            return False, items, None
    for c in sorted(by):
        rp = by[c].get("plan2")
        if not isinstance(rp, dict) or rp.get("reached") is None:
            return NC, [], f"room.plan2.reached of '{c}' not computable"
        ok = rp.get("reached_through_circulation") if via_hubs else rp.get("reached")
        if ok is True:
            continue
        if via_hubs and rp.get("reached"):
            frm, seen, cur = None, set(), rp.get("entered_from")
            while cur in by and cur not in seen:
                seen.add(cur)
                if typ.get(cur) not in hubs:
                    frm = cur
                    break
                cur = (by[cur].get("plan2") or {}).get("entered_from")
            if frm is not None:
                items.append({"kind": "entered_from_non_hub", "room": c, "type": typ[c], "from": frm,
                              "message": f"R8/R9 room '{c}' ({typ[c]}) entered from '{frm}' ({typ[frm]}), which is not a hub"})
                continue
        msg = (f"{tag} room '{c}' ({typ[c]}) not reachable" if via_hubs
               else f"{tag} room '{c}' ({typ[c]}) cannot be reached from the entrance: no door or opening leads to it")
        items.append({"kind": "unreached", "room": c, "type": typ[c], "message": msg})
    return (False if items else True), items, None


def builtin_graph_tree(ctx: Ctx, args: dict, rule: dict):
    """R13 version 2 (a design rule, unticked by default, decision AP41): the doors and openings form a tree from the
    entrance, one way into every room and no loop (`apartment.plan2.graph_is_tree`). Items: every room the graph does
    not reach (`unreached`), and every connection beyond the tree (`second_way`: a joining door that is not the door a
    room is entered by, or a pair of rooms joined by openings that is not the way a room is entered), with the two rooms
    and `by` (door or opening)."""
    apt = ctx.m.get("apartment")
    rooms = ctx.collection("rooms")
    p2 = apt.get("plan2") if isinstance(apt, dict) else None
    if rooms is None or not isinstance(p2, dict) or p2.get("graph_is_tree") is None:
        return NC, [], "the access graph (apartment.plan2) is not computable"
    if p2["graph_is_tree"] is True:
        return True, [], None
    by = {r.get("char"): r for r in rooms}
    typ = {c: r.get("type") for c, r in by.items()}
    rp = {c: (r.get("plan2") or {}) for c, r in by.items()}
    tag = rule.get("rule", "R13")
    items = []
    for c in sorted(by):
        if rp[c].get("reached") is False:
            items.append({"kind": "unreached", "room": c, "type": typ[c], "message": f"{tag} room '{c}' ({typ[c]}) has no way in from the entrance"})
    tree_doors = {r.get("entered_by_door") for r in rp.values() if r.get("entered_by") == "door"}
    for d in p2.get("doors") or []:
        if d.get("joins") and d.get("index") not in tree_doors:
            a, b = d.get("room"), d.get("from")
            items.append({"kind": "second_way", "room": a, "type": typ.get(a), "rooms": sorted([a, b]), "by": "door", "door": d.get("index"),
                          "message": (f"{tag} rooms '{a}' ({typ.get(a)}) and '{b}' ({typ.get(b)}) are joined by a second way (a door): "
                                      "the doors and openings make a loop")})
    for op in p2.get("open_pairs") or []:
        a, b = op["rooms"]
        used_a = rp.get(a, {}).get("entered_by") == "open" and rp.get(a, {}).get("entered_from") == b
        used_b = rp.get(b, {}).get("entered_by") == "open" and rp.get(b, {}).get("entered_from") == a
        if not (used_a or used_b):
            items.append({"kind": "second_way", "room": b, "type": typ.get(b), "rooms": [a, b], "by": "opening",
                          "message": (f"{tag} rooms '{a}' ({typ.get(a)}) and '{b}' ({typ.get(b)}) are joined by a second way (an opening): "
                                      "the doors and openings make a loop")})
    if not items:
        items.append({"kind": "not_a_tree", "message": f"{tag} the doors and openings do not form a tree from the entrance"})
    return False, items, None


def opening_chains(ops) -> list:
    """The openings of a plan (`apartment.plan2.openings`: straight pieces) joined where pieces between the same two rooms
    meet at an end point (an opening may turn a corner): [{rooms, pieces, longest (sides of the longest piece), sides
    (all), a, b (the ends of the longest piece)}], in the order of their first piece."""
    groups = {}
    for i, o in enumerate(ops):
        groups.setdefault(tuple(o["rooms"]), []).append(i)
    up = list(range(len(ops)))

    def find(x):
        while up[x] != x:
            up[x] = up[up[x]]
            x = up[x]
        return x
    for idx in groups.values():
        at = {}
        for i in idx:
            for q in (tuple(ops[i]["a"]), tuple(ops[i]["b"])):
                if q in at:
                    ra, rb = find(i), find(at[q])
                    if ra != rb:
                        up[max(ra, rb)] = min(ra, rb)
                else:
                    at[q] = i
    chains = {}
    for i in range(len(ops)):
        chains.setdefault(find(i), []).append(i)
    out = []
    for root in sorted(chains, key=lambda r: min(chains[r])):
        ps = [ops[i] for i in chains[root]]
        best = max(ps, key=lambda o: o["sides"])
        out.append({"rooms": list(ps[0]["rooms"]), "pieces": len(ps), "longest": best["sides"], "sides": sum(o["sides"] for o in ps),
                    "a": best["a"], "b": best["b"]})
    return out


def builtin_openings(ctx: Ctx, args: dict, rule: dict):
    """OPENW version 1 (`check: width`, a design rule): every opening is at least `min_sides` cell sides wide, an opening
    being the room-line sides between two rooms joined at their ends (it may turn a corner: the lift opens the whole
    boundary of an older plan's open kitchen, which turns a corner in 701 drawings) and its width its longest straight
    piece; one item `narrow_opening` per opening narrower. STUB version 1 (`check: wall_left`, a design rule, unticked by
    default): every wall left beside an opening (the wall between the same two rooms continuing the opening's line at
    one of its ends, `wall_before`, `wall_after` of `apartment.plan2.openings`) is at least `min_sides`; one item
    `short_wall` per such wall shorter. Values and parameters in cell sides (0.625 m)."""
    apt = ctx.m.get("apartment")
    p2 = apt.get("plan2") if isinstance(apt, dict) else None
    if not isinstance(p2, dict) or p2.get("openings") is None:
        return NC, [], "apartment.plan2.openings not computable"
    ops = p2["openings"]
    want = args.get("min_sides", 2)
    tag = rule.get("rule")
    items = []
    if args.get("check", "width") == "width":
        for ch in opening_chains(ops):
            if ch["longest"] < want:
                a, b = ch["rooms"]
                items.append({"kind": "narrow_opening", "room": a, "rooms": ch["rooms"], "value": ch["longest"], "param": want, "a": ch["a"], "b": ch["b"],
                              "message": f"{tag} the opening between '{a}' and '{b}' is {ch['longest']} cell side(s) wide; at least {want}"})
    else:
        for o in ops:
            for k, end in (("wall_before", "a"), ("wall_after", "b")):
                w = o.get(k) or 0
                if 0 < w < want:
                    a, b = o["rooms"]
                    items.append({"kind": "short_wall", "room": a, "rooms": list(o["rooms"]), "value": w, "param": want, "at": o[end],
                                  "message": f"{tag} the wall left beside the opening between '{a}' and '{b}' at {o[end]} is {w} cell side(s); at least {want}"})
    return (False if items else True), items, None


_SHOWN = {"Living room": "living room", "Studio": "studio", "Bedroom": "bedroom", "Children": "children's room", "Kitchen": "kitchen",
          "Open kitchen": "open kitchen zone", "Bathroom": "bathroom", "WC": "WC", "Corridor": "hall"}


def _named(types: dict, c, first: bool = False) -> str:
    w = _SHOWN.get(types.get(c), types.get(c) or "room")
    return f"{w[0].upper() + w[1:] if first else w} '{c}'"


def builtin_design(ctx: Ctx, args: dict, rule: dict):
    """The design rules of the architect's ratings of rounds 1 and 2 (H194), on the design facts `apartment.plan2_checks.design`
    (`stc.floorplan.tools.design_facts`), by `args.check`:

    - `hall_facade` (HALLF 1): no hall has more than `max_grids` cell sides of outside wall (0: none); one item per hall;
    - `entrance_hall` (ENTH 1): in an apartment of `min_rooms` rooms or more the entrance opens into a hall (the hall may
      be open to the living room); one apartment item;
    - `sleeping_via_day` (SLEEPH 1): at most `max_count` bedrooms and children's rooms are reached only through a living
      room, studio or kitchen (a hall open to the living room stays circulation); one item per such room, naming the day
      room;
    - `enclosed` (ENCL 1): no bedroom, children's room, bathroom or WC is open to another room (doors only); one item
      per such room;
    - `wall_jog` (JOG 1): at most `max_count` places where a wall between rooms ends and continues on a parallel line
      `offset_grids` away; one item per place;
    - `hall_per_door` (HALLD 1): no hall has more than `max_m2` of floor per door or opening it serves, the entrance
      included; one item per hall;
    - `bedroom_largest` (BEDL 1, H196): no children's room has more floor inside the walls than the largest bedroom
      (equal to the hundredth of a m² passes); one item per larger children's room; not applicable without a bedroom or
      without a children's room;
    - `kitchen_open` (KOPEN 1, H196): a kitchen that is not open by the open kitchen's definition and is reached only
      through a living room or studio fails; one item per such kitchen; not applicable without such a separate kitchen.
    A builtin returns `NA` where the rule does not concern the plan."""
    apt = ctx.m.get("apartment")
    pc = apt.get("plan2_checks") if isinstance(apt, dict) else None
    d = pc.get("design") if isinstance(pc, dict) else None
    if not isinstance(d, dict):
        why = (pc or {}).get("design_error") if isinstance(pc, dict) else None
        return NC, [], "apartment.plan2_checks.design not computable" + (f" ({why})" if why else "")
    tag, check, types = rule.get("rule"), args.get("check"), d.get("types") or {}
    items = []
    if check == "hall_facade":
        want = args.get("max_grids", 0)
        for h, x in (d.get("halls") or {}).items():
            if (x.get("facade_grids") or 0) > want:
                items.append({"kind": "hall_on_facade", "room": h, "type": "Corridor", "value": x["facade_grids"], "param": want,
                              "message": f"{tag} {_named(types, h, True)} has {x['facade_grids'] * 0.625:g} m of outside wall; a hall lies away from the facade"})
    elif check == "entrance_hall":
        want, n = args.get("min_rooms", 2), d.get("apt_rooms")
        if n is None:
            return NC, [], "the apartment type is not known"
        if n >= want and d.get("entrance_room_type") != "Corridor":
            e = d.get("entrance_room")
            items.append({"kind": "entrance_not_into_hall", "room": e, "type": types.get(e), "value": n, "param": want,
                          "message": f"{tag} the entrance opens into the {_named(types, e)}, not into a hall (a {n}-room apartment; "
                                     f"from {want} rooms on the entrance opens into a hall, which may be open to the living room)"})
    elif check == "sleeping_via_day":
        want = args.get("max_count", 0)
        via = d.get("sleeping_via_day") or {}
        if len(via) > want:
            for s, o in sorted(via.items()):
                items.append({"kind": "sleeping_room_via_day", "room": s, "type": types.get(s), "from": o, "value": len(via), "param": want,
                              "message": f"{tag} {_named(types, s, True)} is reached only through the {_named(types, o)}"})
    elif check == "enclosed":
        for c, os_ in (d.get("not_enclosed") or {}).items():
            items.append({"kind": "private_room_open", "room": c, "type": types.get(c), "rooms": [c] + list(os_), "value": len(os_), "param": 0,
                          "message": f"{tag} {_named(types, c, True)} is open to the " + " and the ".join(_named(types, o) for o in os_)
                                     + "; it is enclosed by walls with doors only"})
    elif check == "wall_jog":
        off, want = args.get("offset_grids", 1), args.get("max_count", 0)
        js = [j for j in d.get("wall_jogs") or [] if j.get("offset_grids") == off]
        if len(js) > want:
            for j in js:
                items.append({"kind": "wall_jog", "room": None, "at": j["at"], "value": len(js), "param": want,
                              "message": f"{tag} a wall steps aside by {off * 0.625:g} m at {j['at']} (grid units); walls continue on one line or "
                                         "step by more"})
    elif check == "hall_per_door":
        want = args.get("max_m2", 2.0)
        for h, x in (d.get("halls") or {}).items():
            v = x.get("m2_per_connection")
            if v is not None and v > want + 1e-9:
                items.append({"kind": "long_hall", "room": h, "type": "Corridor", "value": v, "param": want,
                              "message": f"{tag} {_named(types, h, True)} has {v:.2f} m² of floor per door or opening it serves "
                                         f"({x['area_m2']:.2f} m², {x['n_connections']} doors and openings); at most {want:g} m²"})
    elif check == "bedroom_largest":
        sm = d.get("sleeping_m2")
        if sm is None:
            return NC, [], "the design facts hold no sleeping room areas (computed before H196)"
        beds = {c: a for c, a in sm.items() if types.get(c) == "Bedroom"}
        kids = {c: a for c, a in sm.items() if types.get(c) == "Children"}
        if not beds or not kids:
            return NA, [], None
        if any(a is None for a in list(beds.values()) + list(kids.values())):
            return NC, [], "a sleeping room's floor is not computable"
        b = max(sorted(beds), key=lambda c: beds[c])
        for k in sorted(kids):
            if round(kids[k], 2) > round(beds[b], 2):           # equal to the printed hundredth passes
                items.append({"kind": "children_larger_than_bedroom", "room": k, "type": "Children", "rooms": [k, b],
                              "value": round(kids[k], 2), "param": round(beds[b], 2),
                              "message": f"{tag} {_named(types, k, True)} ({kids[k]:.2f} m²) is larger than the {_named(types, b)} "
                                         f"({beds[b]:.2f} m²); the bedroom is the largest bedroom (swap the two labels)"})
    elif check == "kitchen_open":
        ks = d.get("kitchens")
        if ks is None:
            return NC, [], "the design facts hold no kitchens (computed before H196)"
        sep = {c: x for c, x in ks.items() if x.get("kind") != "open"}
        if not sep:
            return NA, [], None
        for c, x in sorted(sep.items()):
            if not x.get("only_via_living"):
                continue
            lv = x.get("living_neighbours") or []
            og = x.get("opening_grids") or 0
            how = (f"its widest straight opening toward it is {og * 0.625:g} m" if og else "it has only a door")
            items.append({"kind": "kitchen_off_living_closed", "room": c, "type": types.get(c), "rooms": [c] + list(lv),
                          "value": og, "param": None,
                          "message": f"{tag} {_named(types, c, True)} is reached only from the " + " and the ".join(_named(types, o) for o in lv)
                                     + f" and is closed to it ({how}); open it as an open kitchen or give it a door to the hall"})
    else:
        raise RuleError(f"rule {tag}: unknown design check {check!r}")
    return (False if items else True), items, None


BUILTINS = {
    "programme": {"fn": builtin_programme, "version": 1, "reads": ["apartment.type", "apartment.room_types"]},
    "reach": {"fn": builtin_reach, "version": 1,
              "reads": ["apartment.entrance_room", "apartment.entrance_via", "room.char", "room.type", "room.neighbours", "door.kind",
                        "door.room", "door.from"]},
    "door_form": {"fn": builtin_door_form, "version": 1,
                  "reads": ["door.kind", "door.origin", "door.index", "door.room", "door.from", "door.at", "door.known", "door.form",
                            "door.target_type", "door.sides_on_shared_wall", "door.on_shared_run", "door.run_grids", "door.end_distance_grids"]},
    "reach_graph": {"fn": builtin_reach_graph, "version": 1,
                    "reads": ["apartment.entrance_room", "apartment.plan2", "room.char", "room.type", "room.plan2.reached",
                              "room.plan2.reached_through_circulation", "room.plan2.entered_from"]},
    "graph_tree": {"fn": builtin_graph_tree, "version": 1,
                   "reads": ["apartment.plan2.graph_is_tree", "apartment.plan2.doors", "apartment.plan2.open_pairs", "room.char", "room.type",
                             "room.plan2.reached", "room.plan2.entered_by", "room.plan2.entered_by_door", "room.plan2.entered_from"]},
    "openings": {"fn": builtin_openings, "version": 1, "reads": ["apartment.plan2.openings"]},
    "design": {"fn": builtin_design, "version": 1, "reads": ["apartment.plan2_checks.design"]},
}


# ------------------------------------------------------------------------------------------------ rules ---------------

RULE_FIELDS = {"rule", "version", "title", "why", "level", "applies_to", "when", "measure", "op", "param", "all", "any",
               "not", "builtin", "args", "deficit", "deficit_note", "unit", "range", "origin", "requires", "message",
               "with_types", "adjacency_min_grids", "source", "note", "reconstructed", "overlay", "room_type", "allowance"}


class CompiledRule:
    """One rule version, compiled to closures. Call with a Ctx: (status, items, info)."""

    def __init__(self, rule: dict):
        unknown = set(rule) - RULE_FIELDS
        if unknown:
            raise RuleError(f"rule {rule.get('rule')}: unknown fields {sorted(unknown)}")
        self.rule = rule
        self.rid = rule["rule"]
        self.version = rule.get("version")
        self.level = rule.get("level", "apartment")
        if self.level not in LEVEL_SCOPE:
            raise RuleError(f"rule {self.rid}: level must be one of {sorted(LEVEL_SCOPE)}")
        self.scope = LEVEL_SCOPE[self.level]
        if rule.get("room_type") and self.scope != "room":
            raise RuleError(f"rule {self.rid}: room_type is for a room-level rule")
        self.type_of = _type_getter(rule) if rule.get("room_type") else None
        ap = rule.get("applies_to") or {}
        self.room_types = set(ap["room_types"]) if ap.get("room_types") else None
        self.apt_types = set(ap["apt_types"]) if ap.get("apt_types") else None
        self.when = _Expr(rule["when"], self.scope) if rule.get("when") else None
        self.requires = [_parse_path(p, self.scope) for p in rule.get("requires") or []]
        self.requires_src = list(rule.get("requires") or [])
        self.deficit = _Expr(str(rule["deficit"]), self.scope) if rule.get("deficit") is not None else None
        self.message = rule.get("message")
        self.builtin = None
        self.uses_valid = False
        self.leaf = None
        self.leaves = []
        self.pred = None
        if "builtin" in rule:
            b = BUILTINS.get(rule["builtin"])
            if b is None:
                raise RuleError(f"rule {self.rid}: unknown builtin {rule['builtin']!r}")
            if self.level != "apartment":
                raise RuleError(f"rule {self.rid}: a builtin rule is apartment-level")
            self.builtin = b["fn"]
            self.args = rule.get("args") or {}
            if self.args.get("door_counts_when"):
                _reach_cond(self.args)
            self.pred = None
        elif "measure" in rule:
            self.leaf = _Leaf({k: rule[k] for k in ("measure", "op", "param", "with_types", "adjacency_min_grids") if k in rule},
                              self.scope, rule)
            self.pred = None
        elif any(k in rule for k in ("all", "any", "not")):
            node = {k: rule[k] for k in ("all", "any", "not") if k in rule}
            if len(node) != 1:
                raise RuleError(f"rule {self.rid}: exactly one of all, any, not")
            self.pred = _compile_tree(node, self.scope, rule)
            self.leaves = _tree_leaves(node, self.scope, rule)
            self.uses_valid = any(l.is_ruleset for l in self.leaves)
            self.leaf = None
        else:
            raise RuleError(f"rule {self.rid}: needs measure/op/param, all/any/not, or builtin")
        self.fast = self._fast_spec()
        # the runner evaluate() calls: the specialised loop when the rule has one and no apartment-type filter
        self.run = self._run_fast if (self.fast is not None and self.apt_types is None) else self.__call__

    def _fast_spec(self):
        """A room-level parametric rule on a plain `room.<field>` with plain `room.<field>` requires and no guard is run
        by a specialised loop (same results as the general path, about twice as fast)."""
        if self.scope != "room" or self.leaf is None or self.when is not None or self.leaf.pk == 2:
            return None
        if self.leaf.path in DERIVED or not re.fullmatch(r"room\.[A-Za-z_]\w*", self.leaf.path):
            return None
        reqs = []
        for src in self.requires_src:
            if not re.fullmatch(r"room\.[A-Za-z_]\w*", src):
                return None
            reqs.append((src.split(".", 1)[1], src))
        return (self.leaf.path.split(".", 1)[1], reqs, self.leaf.pk, self.leaf.table, self.leaf.param_spec, self.leaf.cmp)

    def _run_fast(self, ctx):
        coll = ctx.collection("rooms")
        if coll is None:
            return "not_computable", [], ["rooms not computable"]
        key, reqs, pk, table, const, cmp = self.fast
        rt = self.room_types
        type_of = self.type_of
        fails, ncs = [], []
        for item in coll:
            typ = item.get("type") if type_of is None else type_of(ctx, item)
            if typ is NC:
                ncs.append({"room": item.get("char"), "type": item.get("type"), "why": f"room_type {self.rule.get('room_type')} not computable"})
                continue
            if rt is not None and typ not in rt:
                continue
            why = None
            for rk, src in reqs:
                v = item.get(rk, NC)
                if v is NC or v is None or v is False:
                    why = f"requires {src}"
                    break
            if why is not None:
                ncs.append({"room": item.get("char"), "type": typ, "why": why})
                continue
            param = const if pk == 0 else table.get(typ, NC)
            if type(param) is dict:              # H192: a value per apartment type
                param = _per_apt(ctx, param)
                if param is NC:
                    ncs.append({"room": item.get("char"), "type": typ, "why": "apartment.type not computable"})
                    continue
            if param is NC:
                continue
            value = item.get(key, NC)
            t = cmp(value, param)
            if t is True:
                continue
            if t is NC:
                ncs.append({"room": item.get("char"), "type": typ, "why": "a measure is not computable"})
                continue
            it = {"room": item.get("char"), "type": typ, "value": value, "param": param}
            it["deficit"] = self._deficit(ctx, item, it)
            it["version"] = self.version
            if self.message:
                it["message"] = self._msg(item, {"value": value, "param": param})
            fails.append(it)
        if fails:
            return "fail", fails, (ncs or None)
        if ncs:
            return "not_computable", [], ncs
        return "pass", [], None

    # -- one item (a room, a door, a pair, or the apartment) --
    def _item(self, ctx, item):
        """(truth, detail) of one item; detail holds value/param or the failed leaves."""
        for rq, src in zip(self.requires, self.requires_src):
            v = rq(ctx, item, None)
            if v is NC or v is None or v is False:
                return NC, {"not_computable": f"requires {src}"}
        if self.pred is None:
            t, value, param = self.leaf(ctx, item)
            if param is NC:
                return "skip", None       # the item's type has no parameter in the table: the rule does not apply to it
            return t, {"value": value, "param": param}
        t = self.pred(ctx, item)
        if t is False:
            failed = [l.path for l in self.leaves if l(ctx, item)[0] is False]
            return t, {"failed": failed}
        return t, None

    def _deficit(self, ctx, item, detail):
        if self.deficit is None:
            return None
        env = {"value": detail.get("value", NC), "param": detail.get("param", NC)} if detail else {}
        v = self.deficit(ctx, item, env)
        return None if v is NC or v is None else float(v)

    def _describe(self, item):
        if not isinstance(item, dict):
            return {}
        if self.scope == "room":
            return {"room": item.get("char"), "type": item.get("type")}
        if self.scope == "door":
            return {"door": item.get("index"), "room": item.get("room"), "from": item.get("from"), "origin": item.get("origin")}
        if self.scope == "pair":
            return {"a": item.get("a"), "b": item.get("b")}
        return {}

    def _msg(self, item, detail):
        if not self.message:
            return None
        vals = {}
        if isinstance(item, dict):
            vals.update({k: v for k, v in item.items() if isinstance(v, (str, int, float, bool)) or v is None})
        if detail:
            vals.update({k: v for k, v in detail.items() if k in ("value", "param")})
        return string.Formatter().vformat(self.message, (), _SafeMap(vals))

    def __call__(self, ctx: Ctx):
        apt = ctx.m.get("apartment")
        if self.apt_types is not None:
            t = apt.get("type") if isinstance(apt, dict) else None
            if t is None:
                return "not_computable", [], ["apartment.type"]
            if t not in self.apt_types:
                return "not_applicable", [], None
        if self.builtin is not None:
            if self.when is not None:
                w = _truth(self.when(ctx, None, None))
                if w is NC:
                    return "not_computable", [], [f"when {self.rule['when']}"]
                if w is False:
                    return "not_applicable", [], None
            t, items, why = self.builtin(ctx, self.args, self.rule)
            if t is NC:
                return "not_computable", [], [why]
            if t is NA:
                return "not_applicable", [], None
            if t is True:
                return "pass", [], None
            out = []
            for it in items:
                it = dict(it)
                it["deficit"] = self._deficit(ctx, None, it)
                it["version"] = self.version
                out.append(it)
            return "fail", out, None
        if self.scope is None:                          # apartment level
            if self.when is not None:
                w = _truth(self.when(ctx, None, None))
                if w is NC:
                    return "not_computable", [], [f"when {self.rule['when']}"]
                if w is False:
                    return "not_applicable", [], None
            t, detail = self._item(ctx, None)
            if t == "skip":
                return "not_applicable", [], None
            if t is True:
                return "pass", [], None
            if t is NC:
                return "not_computable", [], [(detail or {}).get("not_computable", "a measure is not computable")]
            it = dict(detail or {})
            it["deficit"] = self._deficit(ctx, None, it)
            it["version"] = self.version
            if self.message:
                it["message"] = self._msg(apt, detail)
            if detail and detail.get("failed") and set(detail["failed"]) <= {"ruleset:valid"}:
                it["kind"] = "valid_failed"
            return "fail", [it], None
        if self.fast is not None:
            return self._run_fast(ctx)
        coll = ctx.collection(ITEM_SCOPES[self.scope])
        if coll is None:
            return "not_computable", [], [f"{ITEM_SCOPES[self.scope]} not computable"]
        fails, ncs = [], []
        for item in coll:
            if self.room_types is not None:
                if self.scope == "room":
                    t = item.get("type") if self.type_of is None else self.type_of(ctx, item)
                else:
                    t = item.get("target_type")
                if t is NC:
                    ncs.append(dict(self._describe(item), why=f"room_type {self.rule.get('room_type')} not computable"))
                    continue
                if t not in self.room_types:
                    continue
            if self.when is not None:
                w = _truth(self.when(ctx, item, None))
                if w is False:
                    continue
                if w is NC:
                    ncs.append(dict(self._describe(item), why=f"when {self.rule['when']}"))
                    continue
            t, detail = self._item(ctx, item)
            if t is True or t == "skip":
                continue
            if t is NC:
                ncs.append(dict(self._describe(item), why=(detail or {}).get("not_computable", "a measure is not computable")))
                continue
            it = self._describe(item)
            it.update(detail or {})
            it["deficit"] = self._deficit(ctx, item, detail)
            it["version"] = self.version
            if self.message:
                it["message"] = self._msg(item, detail)
            fails.append(it)
        if fails:
            return "fail", fails, (ncs or None)
        if ncs:
            return "not_computable", [], ncs
        return "pass", [], None


class _SafeMap(dict):
    def __missing__(self, k):
        return "{" + k + "}"


def compile_rule(rule: dict) -> CompiledRule:
    return CompiledRule(rule)


def _combine(a: str, b: str) -> str:
    """Status of one rule id over several versions: fail > not computable > pass > not applicable."""
    order = {"fail": 3, "not_computable": 2, "pass": 1, "not_applicable": 0}
    return a if order[a] >= order[b] else b


def _list_status(statuses: list[str]) -> str:
    if any(s == "fail" for s in statuses):
        return "fail"
    if any(s == "not_computable" for s in statuses):
        return "not_computable"
    return "pass"


class CompiledRuleSet:
    """A resolved rule set compiled once; evaluate() runs over measure dicts.

    Result of evaluate(m): {"rules": {rule id: {"status", "items", "deficit", "not_computable"?}},
    "valid": status, "gate": status, "passed": bool, "failed": [ids], "not_computable": [ids]}."""

    def __init__(self, resolved: dict):
        self.resolved = resolved
        self.id = resolved.get("ruleset")
        self.compiled: list[CompiledRule] = [CompiledRule(r) for r in resolved.get("rules", [])]
        self.ids = []
        for c in self.compiled:
            if c.rid not in self.ids:
                self.ids.append(c.rid)
        self.valid = list(resolved.get("valid") or [])
        self.gate = list(resolved.get("gate") or [])
        for rid in self.valid + self.gate:
            if rid not in self.ids:
                raise RuleError(f"rule set {self.id}: {rid!r} in valid/gate but not among its rules")
        for c in self.compiled:
            if c.uses_valid and c.rid in self.valid:
                raise RuleError(f"rule set {self.id}: {c.rid} reads the valid list and is in it")
        self._first = [c for c in self.compiled if not c.uses_valid]
        self._second = [c for c in self.compiled if c.uses_valid]

    def _phase(self, ctx, rules, res):
        for c in rules:
            status, items, nc = c.run(ctx)
            prev = res.get(c.rid)
            if prev is None:
                r = {"status": status}
                if items:
                    r["items"] = items
                    if status == "fail":
                        ds = [it.get("deficit") for it in items]
                        r["deficit"] = None if None in ds else sum(ds)     # sum(): compensated in Python 3.12
                if nc:
                    r["not_computable"] = nc
                res[c.rid] = r
            else:
                prev["status"] = _combine(prev["status"], status)
                if items:
                    prev.setdefault("items", []).extend(items)
                if nc:
                    prev.setdefault("not_computable", []).extend(nc)
                if prev["status"] == "fail":
                    ds = [it.get("deficit") for it in prev.get("items", [])]
                    prev["deficit"] = None if any(d is None for d in ds) else sum(ds)

    def evaluate(self, m: dict) -> dict:
        ctx = Ctx(m)
        res: dict[str, dict] = {}
        self._phase(ctx, self._first, res)
        if self._second:
            ctx.valid = {"pass": True, "fail": False}.get(_list_status([_st(res, r) for r in self.valid]), NC)
            self._phase(ctx, self._second, res)
        failed, ncs = [], []
        for rid in self.ids:
            st_ = res[rid]["status"]
            if st_ == "fail":
                failed.append(rid)
            elif st_ == "not_computable":
                ncs.append(rid)
        valid = _list_status([_st(res, r) for r in self.valid])
        gate = _list_status([_st(res, r) for r in self.gate])
        return {"rules": res, "valid": valid, "gate": gate, "passed": valid == "pass" and gate == "pass",
                "failed": failed, "not_computable": ncs}

    def evaluate_many(self, ms: Iterable[dict]) -> list[dict]:
        ev = self.evaluate
        return [ev(m) for m in ms]


def _st(res, rid):
    s = res[rid]["status"]
    return "pass" if s == "not_applicable" else s


def compile_ruleset(resolved: dict) -> CompiledRuleSet:
    return CompiledRuleSet(resolved)


# ------------------------------------------------------------------------------------------------ paths read -----------

def rule_paths(rule: dict) -> set[str]:
    """Every measure path a rule reads (leaves, requires, when, deficit, built-in inputs), in the form of paths.json."""
    c = CompiledRule(rule)
    out = set()
    if c.when is not None:
        out |= c.when.paths
    for rq in c.requires:
        out |= rq.paths
    if c.deficit is not None:
        out |= c.deficit.paths
    if c.builtin is not None:
        out |= set(BUILTINS[rule["builtin"]]["reads"])
        if c.args.get("door_counts_when"):
            out |= _reach_cond(c.args).paths
        if c.args.get("entry_via_open_kitchen") is not None:
            out.add("room.neighbours")
    leaves = [c.leaf] if c.leaf is not None else list(c.leaves)
    for l in leaves:
        if l.is_ruleset:
            continue
        if l.path in DERIVED:
            out.add(l.path)
            out |= _derived_sources(l.path)
        else:
            out.add(_strip_index(l.path))
    if c.scope == "room":
        out |= {"room.char", "room.type"}
        rt = rule.get("room_type")
        if rt:
            out |= _derived_sources(rt) | {rt} if rt in DERIVED else {_strip_index(rt)}
    if c.room_types is not None and c.scope == "door":
        out.add("door.target_type")
    if c.apt_types is not None:
        out.add("apartment.type")
    return out
