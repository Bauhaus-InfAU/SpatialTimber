"""Deterministic JSON text for the brief files: indented one space per level, a container whose values are all scalars
on one line (a point, a support, an apartment row), UTF-8 without escapes, LF line ends, a final newline.

`dumps(doc, compact_keys=("app_export",))` writes the value of a top-level key named in `compact_keys` as compact JSON
on one line (`separators=(",", ":")`, `ensure_ascii=False`): for the subdivision app export this reproduces the
export file byte for byte, so the embedded export's SHA256 equals the recorded export SHA256.
"""
from __future__ import annotations

import json


def _scalar(v) -> bool:
    return not isinstance(v, (dict, list))


def _inline(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def _fmt(v, level: int) -> str:
    pad, pad1 = " " * level, " " * (level + 1)
    if isinstance(v, dict):
        if not v:
            return "{}"
        if all(_scalar(x) for x in v.values()):
            return _inline(v)
        items = [f"{pad1}{json.dumps(k, ensure_ascii=False)}: {_fmt(x, level + 1)}" for k, x in v.items()]
        return "{\n" + ",\n".join(items) + "\n" + pad + "}"
    if isinstance(v, list):
        if not v:
            return "[]"
        if all(_scalar(x) for x in v):
            return _inline(v)
        return "[\n" + ",\n".join(f"{pad1}{_fmt(x, level + 1)}" for x in v) + "\n" + pad + "]"
    return _inline(v)


def compact(v) -> str:
    return json.dumps(v, ensure_ascii=False, separators=(",", ":"))


def dumps(doc: dict, compact_keys: tuple = ()) -> str:
    """The text of a top-level object (see the module docstring)."""
    if not isinstance(doc, dict):
        raise TypeError("dumps writes a top-level object")
    items = []
    for k, x in doc.items():
        val = compact(x) if k in compact_keys else _fmt(x, 1)
        items.append(f" {json.dumps(k, ensure_ascii=False)}: {val}")
    return "{\n" + ",\n".join(items) + "\n}\n"


def dump_bytes(doc: dict, compact_keys: tuple = ()) -> bytes:
    return dumps(doc, compact_keys).encode("utf-8")
