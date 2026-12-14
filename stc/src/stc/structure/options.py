"""The structure score of a floor-plan option without interiors, for every app (the studio's ranking, the Mix through the
structure service's `POST /api/structure/options`).

Moved from `stc_studio.ranking` (2026-12-13, the structure session's request: one resident structure service, the Mix
independent of the studio). Behaviour unchanged; the studio imports these from here.

- `structure_request(doc, opt)`: the engine's request for one option of an options document (the apartment-mix export,
  `optionsDocOf`'s form) without interiors: `stc-structure-request@1`, stage `thin`, no candidates.
- `request_sha(req, engine)`: the key of a run (the engine's name and the request without the export's time stamp).
- `structure_value(measures_outline)`: the score from 0 to 1, the mean of `util_part` of the highest and of the 99th
  percentile's utilisation.

This module imports nothing beyond the standard library: the structure service (a Python with torch but without `stc`)
loads it by file path, as it loads `formats.py`.
"""
from __future__ import annotations

import hashlib
import json

REQUEST = "stc-structure-request@1"      # `formats.REQUEST`
# the run's options, as the studio's fill sends them (`stc_studio.fill.OPTIONS`; a studio test holds the two equal)
OPTIONS = {"objective": "max", "tol": 0.05, "facade_walls": True, "support_exclude": True, "device": "auto", "threads": 4,
           "budget_s": {"fill": 600, "reloop": 300, "thin": 600}}
UTIL_OK = 1.0               # a utilisation up to 1 is within the capacity; the score falls from there (`util_part`)


def structure_request(doc: dict, opt: dict) -> dict:
    """The engine's request for one option without interiors (the fill's request form, no candidates)."""
    export = {k: doc[k] for k in ("format", "version", "units", "gridStep", "building", "types") if k in doc}
    export.update(exportedAt=doc.get("exportedAt"), plans=[], current=None,
                  options=[{k: opt.get(k) for k in ("index", "combo", "rank", "plans", "score", "floors", "supports")}])
    units = []
    for k, fl in enumerate(sorted(opt.get("floors") or [], key=lambda f: f["floor"])):
        for u in fl["units"]:
            units.append({"unit": u["id"], "storey": k, "apartment": None, "fixed": None, "candidates": []})
    return dict({"format": REQUEST, "export": export, "stages": ["thin"]}, **json.loads(json.dumps(OPTIONS)), units=units)


def request_sha(req: dict, engine: str = "") -> str:
    """The key of a run: the engine's name and the request without the export's time stamp."""
    body = dict(req, engine_name=engine)
    body["export"] = {k: v for k, v in req["export"].items() if k != "exportedAt"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def util_part(u) -> float | None:
    """1 for a utilisation up to `UTIL_OK`, else `UTIL_OK` over it (half the score at twice the capacity)."""
    if not isinstance(u, (int, float)) or u < 0:
        return None
    return round(min(1.0, UTIL_OK / u) if u > 0 else 1.0, 4)


def structure_value(m: dict | None) -> float | None:
    """The structure score of `measures.outline`: the mean of the highest load's part (`max_util`) and the typical
    load's part (`p99_util`), each `util_part`. Without interior walls the highest load is far above 1 (5.5 to 6.0 on
    the test building), so it is the comparison between options that counts, not the number itself."""
    if not isinstance(m, dict):
        return None
    a, b = util_part(m.get("max_util")), util_part(m.get("p99_util"))
    return None if a is None or b is None else round((a + b) / 2, 4)
