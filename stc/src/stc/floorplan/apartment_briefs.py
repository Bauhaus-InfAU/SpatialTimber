"""The brief of every apartment of a chosen subdivision, in the protocol's JSON form (`floorplan-designer/protocol.md`
section 3, format `floorplan-designer-brief@1`).

The studio sends the chosen subdivision as an app export with one option (the building of Iuliia's export form, the
option's floors with their units and corridors). The geometry is derived with the archive's own code, so a studio brief
and an archive shape record cannot drift apart:

- every apartment's outline cells, side kinds and app door: `stc.briefs.shapes.derive_records` (the E13 occurrence
  with the world-raster side flags, as for a new brief), which also groups equal outlines into records;
- the entrance wall: `stc.archive.importer.doorwall.compute_records` (rule `full`, the A40-3S method);
- stretches: `stc.designer.board.wall_runs`.

The brief is in the canonical frame of the outline (the frame of the archive's shapes, toolbox.md "Moved from the protocol");
`position_in_building` and `extra.canonical_frame` say how it sits in the building. Nothing is written here.
"""
from __future__ import annotations

from collections import defaultdict

FORMAT = "floorplan-designer-brief@1"
G = 0.625
KINDS = ("facade", "core", "corridor", "party")


def _mid(i: int, j: int, s: str) -> list:
    """A cell side as its midpoint in grid units (protocol 3.1)."""
    return {"S": [i + 0.5, j], "N": [i + 0.5, j + 1], "W": [i, j + 0.5], "E": [i + 1, j + 0.5]}[s]


def _stretches(sides) -> list:
    from ..designer.board import wall_runs
    return [{"side": r["side"], "line": r["line"], "from": r["a"], "to": r["b"]} for r in wall_runs(sides)]


def _rows(cells, W: int, H: int) -> list:
    inside = {(int(c[0]), int(c[1])) for c in cells}
    return ["".join("." if (i, j) in inside else "#" for i in range(W)) for j in range(H - 1, -1, -1)]


def brief_of(rec: dict, row: dict, door_wall: dict | None, apt_id: str, project: str) -> dict:
    """One apartment's brief from its occurrence record, its apartment row and its door-wall entry."""
    by_kind = defaultdict(list)
    for sd in rec["sides"]:
        by_kind[sd["flag"]].append((sd["cell"][0], sd["cell"][1], sd["side"]))
    edges = []
    for k in KINDS:
        edges += [dict(kind=k, **st) for st in _stretches(by_kind.get(k, []))]
    unknown = sum(len(v) for k, v in by_kind.items() if k not in KINDS)
    dw_sides = [tuple(s) for s in (door_wall or {}).get("sides") or []]
    sx, sy, ox, oy = row["sx"], row["sy"], row["ox"], row["oy"]
    brief = {
        "format": FORMAT,
        "id": apt_id,
        "project": project,
        "message": "",
        "grid_m": G,
        "outline": {"rows": _rows(rec["cells"], rec["W"], rec["H"])},
        "edges": edges,
        "entrance_wall": _stretches(dw_sides),
        "default_entrance": [_mid(*d) for d in rec["door"]["sides"]],
        "apartment_type": row["type"],
        "occurrences": rec.get("n_apartments", 1),
        "position_in_building": {"storey": row["storey"] + 1, "origin_m": [round(sx * ox, 6), round(sy * oy, 6)],
                                 "rotation_deg": 180 if sx < 0 and sy < 0 else 0, "mirror": (sx * sy) < 0},
        "extra": {
            "canonical_frame": {"meaning": "world position of a grid point (x, y) of this brief: (sx * (x * grid_m + ox), "
                                           "sy * (y * grid_m + oy)) in metres, the frame of the archive's outline key",
                                "value": {"sx": sx, "sy": sy, "ox": ox, "oy": oy}},
            "net_area_m2": {"meaning": "net area of the apartment as the subdivision app placed it", "value": row["net_area_m2"]},
            "planned_as": {"meaning": "the type the mix asked for when the app re-typed the unit by its placed area",
                           "value": row.get("planned_as")},
            "source": {"meaning": "where the outline comes from: the subdivision app's unit on this storey, and the outline "
                                  "record shared by equal apartments of this building",
                       "value": {"storey_index": row["storey"], "unit_id": row["unit_id"], "record": row["record"],
                                 "outline_key": rec["key"]}},
        },
    }
    if unknown:
        brief["extra"]["unknown_sides"] = {"meaning": "outline cell sides whose kind could not be read (left out of edges)",
                                           "value": unknown}
    return brief


def apartment_briefs(doc: dict, ids: dict | None = None, project: str = "") -> dict:
    """{"apartments": [{"id", "storey", "unit_id", "type", "net_area_m2", "record"}], "briefs": {id: brief},
    "counts"} of the one option of `doc` (an app export). `ids` maps "storey/unit_id" to the studio's apartment id
    (default `F<storey+1>-<unit_id>`)."""
    from ..archive.importer import doorwall as DW
    from ..briefs.shapes import derive_records
    if doc.get("format") != "apartment-mix-layouts" or not doc.get("options"):
        raise ValueError("not an apartment-mix export with an option")
    if len(doc["options"]) != 1:
        raise ValueError("the export must hold exactly the chosen option")
    idx = doc["options"][0]["index"]
    rr = derive_records(doc, [idx])
    dw = DW.compute_records(doc, rr["records"])["records"]
    recs = {r["shape_id"]: r for r in rr["records"]}
    out, briefs = [], {}
    for row in rr["apartments"]:
        key = f"{row['storey']}/{row['unit_id']}"
        aid = (ids or {}).get(key) or f"F{row['storey'] + 1}-{row['unit_id']}"
        rec = recs[row["record"]]
        briefs[aid] = brief_of(rec, row, dw.get(row["record"]), aid, project)
        out.append({"id": aid, "storey": row["storey"], "unit_id": row["unit_id"], "type": row["type"],
                    "net_area_m2": row["net_area_m2"], "record": row["record"]})
    return {"apartments": out, "briefs": briefs,
            "counts": {"apartments": len(out), "outlines": len(recs), "unassigned": rr["unassigned"].get(idx, [])}}
