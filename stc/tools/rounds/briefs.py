"""The briefs of a design round (H193): one `<id>.brief.json` per apartment of the round definition, in
`<home>/scratch/rounds/<round>/briefs/`.

Three routes, the first that applies (the routes of round 1, `scratch/H179/tools/build_briefs.py`):

1. `brief` in the definition: that file (relative to the home), copied unchanged (round 2 takes round 1's five briefs, so
   the two rounds compare);
2. the archive holds the shape (`<home>/archive/shapes/<2>/<shape_id>.json`): `stc.floorplan.brief.from_archive`;
3. else the studio route: `stc.serve.studio.briefs.apartment_briefs` on the app export of a subdivision that holds the
   shape (`<home>/scratch/H174/runs/vendored/*D<depth>*/`).

A brief already written is kept (a round is resumable). `plan()` names the route of every apartment without writing.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path


def _dump(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(obj, indent=1, ensure_ascii=False) + "\n")


def route(apt: dict, home: Path) -> tuple[str, str]:
    if apt.get("brief"):
        return "copy", str(home / apt["brief"])
    sid = apt["shape_id"]
    if (home / "archive" / "shapes" / sid[:2] / f"{sid}.json").is_file():
        return "archive", sid
    return "studio", sid


def from_export(sid: str, home: Path, depth: float, aid: str) -> tuple[dict, str]:
    from stc.floorplan.apartment_briefs import apartment_briefs
    tag = f"D{depth:g}"
    for rp in sorted((home / "scratch" / "H174" / "runs" / "vendored").glob(f"*{tag}_*/result.json")):
        r = json.loads(rp.read_text(encoding="utf-8"))
        recs = {lk["record"] for lk in r["links"] if lk["shape_id"] == sid}
        hits = [a for a in r["apartments"] if a["record"] in recs]
        if not hits:
            continue
        h = hits[0]
        doc = json.loads((rp.parent / "export.json").read_text(encoding="utf-8"))
        opt = next(o for o in doc["options"] if o["index"] == h["subdivision"])
        res = apartment_briefs(dict(doc, options=[opt]), project="T021 design round")
        for a in res["apartments"]:
            if a["storey"] == h["storey"] and a["unit_id"] == h["unit_id"]:
                b = res["briefs"][a["id"]]
                b["id"] = aid
                return b, f"{rp.parent.name} option {h['subdivision']} apartment {a['id']}"
    raise RuntimeError(f"no app export at {tag} holds the shape {sid}")


def plan(defn: dict, home: Path, out_dir: Path) -> list[dict]:
    return [{"id": a["id"], "route": route(a, home)[0], "source": route(a, home)[1], "brief": str(out_dir / f"{a['id']}.brief.json"),
             "exists": (out_dir / f"{a['id']}.brief.json").is_file()} for a in defn["apartments"]]


def build(defn: dict, home: Path, out_dir: Path, log=print) -> dict:
    """Write the missing briefs; returns {apartment id: brief path}. Checks the apartment type against the definition."""
    from stc.floorplan import brief as B
    out = {}
    for a in defn["apartments"]:
        bp = out_dir / f"{a['id']}.brief.json"
        if not bp.is_file():
            kind, src = route(a, home)
            if kind == "copy":
                bp.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, bp)
            elif kind == "archive":
                _dump(bp, B.from_archive(src, str(home), record=a["id"]))
            else:
                b, where = from_export(src, home, float(defn.get("depth_m") or 13.75), a["id"])
                _dump(bp, b)
                src = f"{src} ({where})"
            log(f"brief {a['id']}: {kind} {src}")
        b = json.loads(bp.read_text(encoding="utf-8"))
        if b.get("apartment_type") != a["type"]:
            raise RuntimeError(f"the brief of {a['id']} has the apartment type {b.get('apartment_type')!r}, the round says {a['type']!r}")
        out[a["id"]] = bp
    return out
