"""The interior explorer's API (ticket T008), mounted by `stc.serve.app` under `/api/interiors/`.

Routes (contract of `stc.serve.app`: `handler(query, body) -> (status, dict)`):

| route | what |
|---|---|
| `GET /api/interiors/status` | loading state (the archive is read into memory at start-up, about 15 s) |
| `GET /api/interiors/meta` | briefs, presets, measure paths, filter vocabulary |
| `POST /api/interiors/evaluate` | `{brief, scope, ruleset, filters, sort, offset, limit}`: counts, facets, a page of rows, timing |
| `POST /api/interiors/ruleset` | `{ruleset}`: the resolved active rule set for the editor (id, hash, rules, parameters) |
| `POST /api/interiors/placement` | `{pl_id, ruleset, brief}`: plan, rule results per room, Furnisher, measures, provenance, alternatives |
| `POST /api/interiors/library_shape` | `{pl_id or shape_id, ruleset, brief}`: the library of one shape under the active rule set |
| `POST /api/interiors/library` | `{brief, ruleset}`: the library of a brief (slow on a new rule set) |

`ruleset` is `{"preset": <rule set id>, "set": [...], "drop": [...], "add": [...]}`, the overlay format of
`stc.evals.rulesets` on a preset (`base-2026-10-13`).
"""
from __future__ import annotations

from pathlib import Path

from .engine import Engine

_engine: Engine | None = None


def init(home: Path | None) -> None:
    """Called by `stc.serve.app` at start-up: start loading the archive in the background."""
    global _engine
    if home is None:
        from ... import config
        home = config.resolve_home(None).path
    _engine = Engine(Path(home))


def get_engine() -> Engine:
    if _engine is None:
        init(None)
    return _engine


def _status(q, b):
    e = get_engine()
    return 200, {"ready": e.ready.is_set() and not e.error, "error": e.error, "load_seconds": e.load_seconds,
                 "n_loaded": len(e.a.mem)}


def _meta(q, b):
    return 200, get_engine().meta()


def _evaluate(q, b):
    return 200, get_engine().evaluate(b or {})


def _ruleset(q, b):
    e = get_engine()
    spec = (b or {}).get("ruleset") or {}
    return 200, e.ruleset_summary(e.resolve(spec), e.a.ruleset(spec.get("preset") or "base-2026-10-13"))


def _placement(q, b):
    b = dict(b or {})
    if q.get("pl_id") and not b.get("pl_id"):
        b["pl_id"] = q["pl_id"]
    return 200, get_engine().placement(b)


def _library_shape(q, b):
    return 200, get_engine().library_shape(b or {})


def _library(q, b):
    return 200, get_engine().library_brief(b or {})


ROUTES = {
    ("GET", "/api/interiors/status"): _status,
    ("GET", "/api/interiors/meta"): _meta,
    ("POST", "/api/interiors/evaluate"): _evaluate,
    ("POST", "/api/interiors/ruleset"): _ruleset,
    ("POST", "/api/interiors/placement"): _placement,
    ("POST", "/api/interiors/library_shape"): _library_shape,
    ("POST", "/api/interiors/library"): _library,
}
