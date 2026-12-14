"""G4: the set of outlines for the review of generated and repaired layouts (no GPU).

    python outlines.py --root <g4 folder> [--service http://127.0.0.1:8773]

Reads the copies of the projects under `<root>/projects` (made by hand before: `T1` the copy of the architect's project
"test 26-12-12", `FX` the test building fixture `stc/tests/fixtures/test_building/project`, `P2src` and `P3src` copies of
two other studio projects; in every copy the table row "Storage room" ticked, 2026-12-12), takes the apartments
listed in `PICKS`, describes each outline (room count, shape kind, size, mirrored) and asks the layout service's
`prepare` (no GPU) whether the engine can take it. Writes `<root>/outlines.json`.
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from collections import Counter
from pathlib import Path

G = 0.625
# (card id prefix, project folder, words for the source, subdivision, apartments or "*" for all of the subdivision)
PICKS = [
    ("P1", "T1", "The architect's project \"test 26-12-12\" (S1): an apartment the archive could not fill", "S1",
     ["F1-01", "F1-04", "F2-01", "F2-02", "F2-05", "F3-01", "F3-02", "F3-04"]),
    ("TB", "FX", "the test building (fixture, S1), the apartments of the layout session's sweep", "S1",
     ["F1-01", "F1-02", "F1-03", "F1-04", "F1-05", "F1-06", "F1-07", "F2-01", "F2-02", "F2-03", "F2-05", "F2-06",
      "F2-07", "F3-01", "F3-02", "F3-03", "F3-04", "F3-05", "F3-06", "F3-07"]),
    ("P2", "P2src", "another studio project (S1), for spread", "S1", ["F1-13", "F1-14", "F2-01", "F3-02", "F3-03", "F3-05"]),
    ("P3", "P3src", "a third studio project (S3), for spread", "S3", ["F2-02", "F2-04"]),
    ("P3", "P3src", "a third studio project (S4), for spread", "S4", ["F3-01"]),
    ("P3", "P3src", "a third studio project (S5), for spread", "S5", ["F1-01"]),
]


def post(service: str, path: str, body: dict, timeout: float = 120):
    r = urllib.request.Request(service + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(r, timeout=timeout))
    except urllib.error.HTTPError as e:
        return {"http": e.code, "error": e.read().decode("utf-8", "replace")[:2000]}


def corners(cells: set) -> int:
    """Corners of the outline of a set of cells (x, y) (a rectangle 4, an L 6)."""
    n = 0
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    for x in range(min(xs), max(xs) + 2):
        for y in range(min(ys), max(ys) + 2):
            q = [(x - 1, y - 1) in cells, (x, y - 1) in cells, (x - 1, y) in cells, (x, y) in cells]
            k = sum(q)
            if k in (1, 3):
                n += 1
            elif k == 2 and q[0] == q[3]:
                n += 2
    return n


def describe(brief: dict) -> dict:
    rows = brief["outline"]["rows"]
    H = len(rows)
    cells = {(x, H - 1 - r) for r, row in enumerate(rows) for x, c in enumerate(row) if c == "."}
    xs = [c[0] for c in cells]
    ys = [c[1] for c in cells]
    w, h = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
    k = corners(cells)
    kind = "rectangle" if len(cells) == w * h else ("L shape" if k == 6 else f"other ({k} corners)")
    long_, short = max(w, h) * G, min(w, h) * G
    pos = brief.get("position_in_building") or {}
    return {"kind": kind, "corners": k, "cells": len(cells), "area_m2": round(len(cells) * G * G, 1),
            "bbox_m": [round(w * G, 3), round(h * G, 3)], "proportion": round(long_ / short, 2),
            "slender": long_ / short >= 2.0, "mirrored": bool(pos.get("mirror")), "rotation": pos.get("rotation_deg")}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", required=True)
    ap.add_argument("--service", default="http://127.0.0.1:8773")
    a = ap.parse_args(argv)
    root = Path(a.root)
    from stc_studio import jobs as J
    out = []
    for prefix, proj, words, sid, apts in PICKS:
        p = root / "projects" / proj
        exp = p / "subdivisions" / sid / "export.json"
        units = {}
        for apt in apts:
            b = J._pj().apartment_brief(p, sid, apt)
            u = (((b.get("extra") or {}).get("source") or {}).get("value") or {}).get("unit_id")
            units[u] = (apt, b)
        prep = post(a.service, "/api/model/prepare", {"export_path": str(exp), "units": list(units)})
        by = {x["key"]: x for x in prep.get("apartments") or []}
        for u, (apt, b) in units.items():
            x = by.get(u) or {}
            out.append({"id": f"{prefix}-{apt}", "project": proj, "project_dir": str(p), "sid": sid, "apartment": apt,
                        "unit": u, "type": b.get("apartment_type"), "source": words, "export_path": str(exp),
                        "shape": describe(b), "prepare": {k: x.get(k) for k in ("status", "type", "bedrooms", "blockers", "input_sha256",
                                                                               "condition_id", "entrance")}})
            print(out[-1]["id"], u, out[-1]["type"], out[-1]["shape"]["kind"], out[-1]["shape"]["bbox_m"],
                  "mirrored" if out[-1]["shape"]["mirrored"] else "", x.get("status"), x.get("blockers") or "")
    (root / "outlines.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(Counter(o["type"] for o in out), Counter(o["shape"]["kind"] for o in out), len(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
