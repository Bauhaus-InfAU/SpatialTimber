"""`stc brief new`: scaffold a brief (brief.json + brief.schema.json) from an outline, storeys, cores, supports and a mix,
or from a subdivision app export (T003; TASK.md section 4 item 2).

From parameters: the outline is a polygon (or a W x D rectangle at an origin) whose corners lie on the grid (module
0.625 m by default); cores are polygons or rectangles with a type (default `stair-wrap`); supports are points (their
grid node is recorded where they lie on one); the mix is the target shares of the types in order (default types 1r to
5r with the app's default area bands, as in both frozen briefs). From an app export (`format`
`apartment-mix-layouts`): outline, cores, supports, storeys and type bands come from the export's `building` and
`types`; the target shares come from `--mix` or from the export's `.meta.json` (`params.shares`, written by the
headless runner). An export with options also gives a `subdivisions.json` scaffold (every option with its apartments;
no shape records yet: those are links of the archive and come with the library).

The new brief's id is its content id `h-<12 hex>` unless an id is given; `stc brief register` gives it a stable id.
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

from . import jsonfmt
from . import store as S

MODULE = 0.625
TYPE_NAMES = ("1r", "2r", "3r", "4r", "5r")
# the app's default type bands (apartment-mix-app DEFAULT_TYPES), as in both frozen briefs' task.json mix.types
DEFAULT_TYPES = [{"name": "1r", "target_area_m2": 33, "min_area_m2": 27, "max_area_m2": 40},
                 {"name": "2r", "target_area_m2": 52, "min_area_m2": 40, "max_area_m2": 60},
                 {"name": "3r", "target_area_m2": 70, "min_area_m2": 60, "max_area_m2": 80},
                 {"name": "4r", "target_area_m2": 93, "min_area_m2": 80, "max_area_m2": 100},
                 {"name": "5r", "target_area_m2": 100, "min_area_m2": 100, "max_area_m2": 115}]
EPS = 1e-9


class NewError(ValueError):
    pass


def _n(v: float):
    """A coordinate as written: an int where it is whole, else the float."""
    v = float(v)
    return int(v) if v == int(v) and abs(v) < 1e15 else v


def _on_grid(v: float, origin: float, module: float) -> int | None:
    k = (v - origin) / module
    r = round(k)
    return int(r) if abs(k - r) < 1e-9 else None


def _area(poly: list) -> float:
    a = 0.0
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        a += x0 * y1 - x1 * y0
    return abs(a) / 2


def parse_points(text: str) -> list:
    """`x,y;x,y;...` -> [[x, y], ...]."""
    try:
        pts = [[_n(float(c)) for c in p.split(",")] for p in text.replace(" ", "").split(";") if p]
    except ValueError:
        raise NewError(f"cannot read points {text!r} (expected x,y;x,y;...)") from None
    if any(len(p) != 2 for p in pts):
        raise NewError(f"cannot read points {text!r} (expected x,y;x,y;...)")
    return pts


def rectangle(x0, y0, x1, y1) -> list:
    x0, x1 = sorted((float(x0), float(x1)))
    y0, y1 = sorted((float(y0), float(y1)))
    return [[_n(x0), _n(y0)], [_n(x1), _n(y0)], [_n(x1), _n(y1)], [_n(x0), _n(y1)]]


def parse_outline(text: str, origin=(0.0, 0.0)) -> list:
    """`WxD` (a rectangle with its lower-left corner at `origin`) or a polygon `x,y;x,y;...`."""
    t = text.strip().lower().replace(" ", "")
    if ";" not in t and "x" in t:
        try:
            w, d = (float(v) for v in t.split("x"))
        except ValueError:
            raise NewError(f"cannot read outline {text!r} (expected WxD or x,y;x,y;...)") from None
        return rectangle(origin[0], origin[1], origin[0] + w, origin[1] + d)
    return parse_points(text)


def parse_core(text: str, k: int) -> dict:
    """`x0,y0,x1,y1[:type]` (a rectangle) or `x,y;x,y;...[:type]` (a polygon)."""
    geo, _, typ = text.partition(":")
    if ";" in geo:
        poly = parse_points(geo)
    else:
        try:
            x0, y0, x1, y1 = (float(v) for v in geo.split(","))
        except ValueError:
            raise NewError(f"cannot read core {text!r} (expected x0,y0,x1,y1[:type] or x,y;x,y;...[:type])") from None
        poly = rectangle(x0, y0, x1, y1)
    return {"id": f"core-{k}", "type": typ or "stair-wrap", "polygon_m": poly}


def parse_support(text: str, k: int) -> dict:
    try:
        x, y = (float(v) for v in text.split(","))
    except ValueError:
        raise NewError(f"cannot read support {text!r} (expected x,y)") from None
    return {"id": f"support-{k}", "x_m": _n(x), "y_m": _n(y)}


def parse_mix(text: str) -> dict:
    """`30/30/10/20/10` (shares of 1r..5r in order) or `1r=30,2r=30,...`."""
    t = text.replace(" ", "")
    try:
        if "=" in t:
            out = {k: float(v) for k, v in (p.split("=") for p in t.split(","))}
        else:
            vals = [float(v) for v in t.replace(",", "/").split("/")]
            if len(vals) != len(TYPE_NAMES):
                raise NewError(f"mix {text!r}: {len(vals)} shares, expected {len(TYPE_NAMES)} ({'/'.join(TYPE_NAMES)})")
            out = dict(zip(TYPE_NAMES, vals))
    except ValueError:
        raise NewError(f"cannot read mix {text!r} (expected 30/30/10/20/10 or 1r=30,2r=30,...)") from None
    return out


def build(outline: list, storeys: int, cores: list, supports: list, shares: dict, *, storey_height_m=None,
          module: float = MODULE, types: list | None = None, description: str = "", brief_id: str | None = None,
          version: str = "v1.0", provenance: dict | None = None) -> dict:
    """A brief.json document, checked (grid, cores inside the outline, shares sum to 100, schema). Its id is
    `brief_id` or the content id."""
    if len(outline) < 3:
        raise NewError("the outline needs at least 3 corners")
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    ox, oy = min(xs), min(ys)
    w, d = max(xs) - ox, max(ys) - oy
    bad = [p for p in outline if _on_grid(p[0], ox, module) is None or _on_grid(p[1], oy, module) is None]
    if bad:
        raise NewError(f"outline corners off the {module:g} m grid: {bad}")
    if not isinstance(storeys, int) or storeys < 1:
        raise NewError(f"storeys must be a whole number >= 1, not {storeys!r}")
    for c in cores:
        cx = [p[0] for p in c["polygon_m"]]
        cy = [p[1] for p in c["polygon_m"]]
        if min(cx) < ox - EPS or max(cx) > ox + w + EPS or min(cy) < oy - EPS or max(cy) > oy + d + EPS:
            raise NewError(f"core {c['id']} lies outside the outline's bounding box")
    sups = []
    for s in supports:
        s = dict(s)
        i, j = _on_grid(s["x_m"], ox, module), _on_grid(s["y_m"], oy, module)
        if i is not None and j is not None:
            s["node"] = [i, j]
        sups.append(s)
    types = [dict(t) for t in (types or DEFAULT_TYPES)]
    names = [t["name"] for t in types]
    unknown = sorted(set(shares) - set(names))
    if unknown:
        raise NewError(f"mix names types {unknown} that the brief does not have ({names})")
    tot = sum(shares.values())
    if abs(tot - 100) > 0.01:
        raise NewError(f"mix shares sum to {tot:g} %, not 100 %")
    doc = {"brief_schema": 1, "id": None, "version": version, "description": description,
           "outline": {"polygon_m": [[_n(x), _n(y)] for x, y in outline], "width_m": _n(w), "depth_m": _n(d),
                       "area_m2": round(_area(outline), 6)},
           "grid": {"module_m": module, "origin_m": [_n(ox), _n(oy)], "cells_x": _on_grid(ox + w, ox, module),
                    "cells_y": _on_grid(oy + d, oy, module)},
           "storeys": storeys, "storey_height_m": storey_height_m, "north": None, "cores": cores, "supports": sups,
           "mix": {"target_shares_pct": {n: float(shares.get(n, 0.0)) for n in names}, "types": types},
           "provenance": provenance or {"derived_by": "stc brief new"}}
    doc["id"] = brief_id or S.content_id(doc)
    S.validate(doc, "the new brief")
    return doc


def from_export(export_path: str | Path, *, shares: dict | None = None, meta_path: str | Path | None = None,
                storey_height_m=None, description: str = "", brief_id: str | None = None) -> tuple[dict, dict | None]:
    """(brief.json, subdivisions.json scaffold or None) from a subdivision app export (module docstring)."""
    p = Path(export_path)
    raw = p.read_bytes()
    try:
        exp = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise NewError(f"{p} is not JSON: {e}") from None
    if exp.get("format") != "apartment-mix-layouts":
        raise NewError(f"{p} is not a subdivision app export (format {exp.get('format')!r})")
    b = exp["building"]
    if len(b["contours"]) != 1:
        raise NewError(f"{p}: {len(b['contours'])} contours; a brief has one outline")
    outline = [[_n(q["x"]), _n(q["y"])] for q in b["contours"][0]["points"]]
    cores = [{"id": c["id"], "type": c["type"], "polygon_m": [[_n(q["x"]), _n(q["y"])] for q in c["points"]]} for c in b["cores"]]
    supports = [{"id": s["id"], "x_m": _n(s["x"]), "y_m": _n(s["y"])} for s in b.get("supportPoints") or []]
    types = [{"name": t["name"], "target_area_m2": t["targetArea"], "min_area_m2": t["minArea"], "max_area_m2": t["maxArea"]}
             for t in exp["types"]]
    meta = None
    mp = Path(meta_path) if meta_path else p.with_name(p.stem + ".meta.json")
    if mp.is_file():
        meta = json.loads(mp.read_text(encoding="utf-8"))
    if shares is None:
        sh = ((meta or {}).get("params") or {}).get("shares")
        if not sh:
            raise NewError(f"{p}: no target shares (give --mix, or put the runner's .meta.json next to the export)")
        if len(sh) != len(types):
            raise NewError(f"{mp}: {len(sh)} shares for {len(types)} types")
        shares = {t["name"]: float(v) for t, v in zip(types, sh)}
        share_src = f"{mp.name} params.shares"
    else:
        share_src = "--mix"
    exp_sha = hashlib.sha256(raw).hexdigest()
    prov = {"derived_by": "stc brief new --from-export",
            "sources": [{"path": str(p.resolve()), "sha256": exp_sha, "bytes": len(raw), "role": "subdivision app export"}]
            + ([{"path": str(mp.resolve()), "sha256": hashlib.sha256(mp.read_bytes()).hexdigest(), "bytes": mp.stat().st_size,
                 "role": "app run metadata"}] if meta else []),
            "fields": {"outline": "export #/building/contours/0/points", "cores": "export #/building/cores",
                       "supports": "export #/building/supportPoints", "storeys": "export #/building/floors",
                       "mix": f"types: export #/types; target shares: {share_src}"}}
    doc = build(outline, int(b["floors"]), cores, supports, shares, storey_height_m=storey_height_m,
                module=float(exp.get("gridStep") or MODULE), types=types, description=description, brief_id=brief_id,
                provenance=prov)
    sub = None
    if exp.get("options"):
        options = []
        for o in exp["options"]:
            apts = [{"storey": fl["floor"], "unit_id": u["id"], "type": u["typeName"], "planned_as": u.get("plannedAs"),
                     "net_area_m2": u.get("area"), "record": None}
                    for fl in sorted(o["floors"], key=lambda f: f["floor"]) for u in fl["units"]]
            options.append({"index": o["index"], "rank": o["rank"], "score": o["score"], "plans": o["plans"],
                            "status": "option", "apartments": apts})
        sub = {"subdivisions_schema": 1, "brief": doc["id"], "version": doc["version"],
               "what": "every option of the subdivision app export (scaffold: no duplicates merged, no shape records yet)",
               "counts": {"options": len(options)},
               "app": {"export": {"path": str(p.resolve()), "sha256": exp_sha, "bytes": len(raw), "format": exp["format"],
                                  "format_version": exp.get("version"), "exportedAt": exp.get("exportedAt"),
                                  "embedded_as": "app_export"},
                       "meta": meta},
               "options": options,
               "provenance": {"derived_by": "stc brief new --from-export", "sources": prov["sources"]},
               "app_export": exp}
    return doc, sub


def write(folder: str | Path, doc: dict, sub: dict | None = None) -> list:
    """Write brief.json, brief.schema.json (and subdivisions.json) into `folder`; refuses `STC_HOME/briefs/` and an
    existing brief.json of another brief. Returns the written paths."""
    from .. import config
    f = Path(folder).resolve()
    reg = (config.resolve_home(None).path / "briefs").resolve() if _home_ok() else None
    if reg is not None and (f == reg or reg in f.parents):
        raise NewError(f"{f} lies in STC_HOME/briefs/; scaffold in a project folder and use `stc brief register`")
    f.mkdir(parents=True, exist_ok=True)
    bj = f / "brief.json"
    if bj.is_file():
        old = json.loads(bj.read_text(encoding="utf-8"))
        if S.content_id(old) != S.content_id(doc):
            raise NewError(f"{bj} exists and holds another brief ({old.get('id')}); choose an empty folder")
    out = [bj, f / "brief.schema.json"]
    bj.write_bytes(jsonfmt.dump_bytes(doc))
    (f / "brief.schema.json").write_bytes(S.SCHEMA_PATH.read_bytes())
    if sub is not None:
        (f / "subdivisions.json").write_bytes(jsonfmt.dump_bytes(sub, compact_keys=("app_export",)))
        out.append(f / "subdivisions.json")
    return [str(p) for p in out]


def _home_ok() -> bool:
    from .. import config
    try:
        config.resolve_home(None)
        return True
    except config.HomeError:
        return False


def stub_export(doc: dict, colors: dict | None = None) -> dict:
    """The subdivision app input for a brief (the export form the headless runner reads: building and types)."""
    colors = colors or {"1r": "#B85C38", "2r": "#F2A54A", "3r": "#B39129", "4r": "#788C5D", "5r": "#6A9BCC"}
    pts = lambda poly: [{"x": x, "y": y} for x, y in poly]  # noqa: E731
    return {"format": "apartment-mix-layouts", "version": 1, "units": "m", "gridStep": doc["grid"]["module_m"],
            "building": {"floors": doc["storeys"],
                         "contours": [{"id": "contour-1", "name": "Contour 1", "points": pts(doc["outline"]["polygon_m"])}],
                         "cores": [{"id": c["id"], "name": f"Core {k + 1}", "type": c["type"], "points": pts(c["polygon_m"])}
                                   for k, c in enumerate(doc["cores"])],
                         "supportPoints": [{"id": s["id"], "x": s["x_m"], "y": s["y_m"]} for s in doc["supports"]]},
            "types": [{"id": f"t{k + 1}", "name": t["name"], "color": colors.get(t["name"], "#888888"),
                       "targetArea": t["target_area_m2"], "minArea": t["min_area_m2"], "maxArea": t["max_area_m2"]}
                      for k, t in enumerate(doc["mix"]["types"])]}


def runner_shares(doc: dict) -> list:
    return [doc["mix"]["target_shares_pct"].get(t["name"], 0.0) for t in doc["mix"]["types"]]


def is_close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=0, abs_tol=1e-9)
