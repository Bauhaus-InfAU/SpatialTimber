"""The static check of an agent's script (STEP2.md section 5.2), on its syntax tree, before anything runs.

`problems(source) -> [str]` (empty: the script may run): imports only of the allowed modules (`ALLOWED`); none of the
names that make code at run time or reach around the check (`__import__`, `importlib`, `eval`, `exec`, `compile`,
`globals`, `vars`, `breakpoint`, `input`); `getattr`, `setattr`, `delattr` and `hasattr` only called directly with a
written name that does not start with `__`; no attribute or name starting with `__` other than `__name__`, `__init__`
and `__file__`; no `operator.attrgetter` or `methodcaller`; at most `MAX_LINES` lines. `tool_problems(source)` adds
what a project tool needs: a top-level `def measure(brief, plan, line)`.

Standard library only: the guard (`guard.py`) loads this file by its path, outside the server's package.
"""
from __future__ import annotations

import ast

MAX_LINES = 400
# The modules a script may import; the guard loads every one of them before the script starts (STEP2.md 5.2).
ALLOWED = ("math", "cmath", "statistics", "fractions", "decimal", "random", "itertools", "functools", "operator",
           "collections", "collections.abc", "heapq", "bisect", "copy", "dataclasses", "enum", "typing", "re", "string",
           "textwrap", "json", "csv", "io", "pathlib", "datetime", "numpy", "numpy.linalg", "numpy.random", "shapely",
           "shapely.geometry", "shapely.ops", "shapely.affinity", "scriptlib", "__future__")
BANNED_NAMES = {"__import__", "importlib", "eval", "exec", "compile", "globals", "vars", "breakpoint", "input", "locals",
                "__builtins__", "__loader__", "__spec__"}
ATTR_CALLS = {"getattr", "setattr", "delattr", "hasattr"}
DUNDER_OK = {"__name__", "__init__", "__file__"}
NAME_RE_MAX = 40


def _dunder(s: str) -> bool:
    return isinstance(s, str) and s.startswith("__") and s not in DUNDER_OK


def problems(source: str, max_lines: int = MAX_LINES) -> list[str]:
    """Why the script may not run, one sentence per finding with its line (empty: it may run)."""
    if not isinstance(source, str):
        return ["the script is not text"]
    n = len(source.splitlines())
    out: list[str] = []
    if n > max_lines:
        out.append(f"the script has {n} lines; at most {max_lines} are allowed (split the work or simplify it)")
    try:
        tree = ast.parse(source, filename="<script>", mode="exec")
    except SyntaxError as e:
        return out + [f"line {e.lineno}: the script does not parse: {e.msg}"]
    allowed = set(ALLOWED)
    direct_attr_calls: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ATTR_CALLS:
            direct_attr_calls.add(id(node.func))
            name = node.args[1] if len(node.args) > 1 else None
            if not (isinstance(name, ast.Constant) and isinstance(name.value, str)):
                out.append(f"line {node.lineno}: {node.func.id}() needs the attribute's name written out, not computed")
            elif _dunder(name.value):
                out.append(f"line {node.lineno}: {node.func.id}() with the name {name.value!r} is not allowed")
    for node in ast.walk(tree):
        line = getattr(node, "lineno", "?")
        if isinstance(node, (ast.AsyncFunctionDef, ast.Await, ast.AsyncFor, ast.AsyncWith)):
            out.append(f"line {line}: async code is not allowed")
        elif isinstance(node, ast.Import):
            for a in node.names:
                if a.name not in allowed:
                    out.append(f"line {line}: import of {a.name!r} is not allowed (allowed: {', '.join(m for m in ALLOWED if m != '__future__')})")
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if node.level:
                out.append(f"line {line}: a relative import is not allowed")
            elif mod not in allowed:
                out.append(f"line {line}: import from {mod!r} is not allowed (allowed: {', '.join(m for m in ALLOWED if m != '__future__')})")
            elif mod in ("numpy", "shapely"):
                for a in node.names:
                    sub = f"{mod}.{a.name}"
                    if a.name in ("linalg", "random", "geometry", "ops", "affinity", "testing", "ctypeslib", "lib", "f2py",
                                  "distutils") and sub not in allowed:
                        out.append(f"line {line}: import of {sub!r} is not allowed")
            for a in node.names:
                if _dunder(a.name) or a.name == "*" and mod not in allowed:
                    out.append(f"line {line}: importing {a.name!r} is not allowed")
        elif isinstance(node, ast.Name):
            if node.id in BANNED_NAMES:
                out.append(f"line {line}: {node.id!r} is not allowed (no code made at run time; write the calculation out)")
            elif node.id in ATTR_CALLS and id(node) not in direct_attr_calls:
                out.append(f"line {line}: {node.id} may only be called directly with a written name")
            elif _dunder(node.id):
                out.append(f"line {line}: the name {node.id!r} is not allowed")
        elif isinstance(node, ast.Attribute):
            if _dunder(node.attr):
                out.append(f"line {line}: the attribute {node.attr!r} is not allowed")
            elif node.attr in ("attrgetter", "methodcaller"):
                out.append(f"line {line}: operator.{node.attr} is not allowed")
        elif isinstance(node, (ast.FunctionDef, ast.ClassDef)):
            if _dunder(node.name) and not node.name.endswith("__"):
                out.append(f"line {line}: the name {node.name!r} is not allowed")
        elif isinstance(node, ast.alias) and node.asname and _dunder(node.asname):
            out.append(f"line {line}: the name {node.asname!r} is not allowed")
    # a class may define its own dunder methods (`__init__`, `__repr__`, `__lt__`): they are definitions, not access
    return _dedupe(out)


def _dedupe(xs: list[str]) -> list[str]:
    seen, out = set(), []
    for x in xs:
        if x not in seen:
            seen.add(x)
            out.append(x)
    return out


def tool_problems(source: str) -> list[str]:
    """`problems` plus what a project tool needs: a top-level `def measure(brief, plan, line)` (three positional
    parameters), which the studio calls once per design."""
    out = problems(source)
    try:
        tree = ast.parse(source if isinstance(source, str) else "", mode="exec")
    except SyntaxError:
        return out
    fn = next((n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "measure"), None)
    if fn is None:
        out.append("the tool defines no top-level function measure(brief, plan, line)")
    else:
        pos = [a.arg for a in fn.args.posonlyargs + fn.args.args]
        if len(pos) < 3 and not fn.args.vararg:
            out.append(f"measure() takes {len(pos)} parameters; it must take (brief, plan, line)")
    return out


def name_problem(name) -> str | None:
    """Why `name` is not a script name (lower case letters, digits and `_`, starting with a letter, at most 40), or None."""
    import re
    if not isinstance(name, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", name):
        return (f"the script name {name!r} is not allowed: lower case letters, digits and _, starting with a letter, at most "
                f"{NAME_RE_MAX} characters (the file is scripts/<name>.py)")
    return None
