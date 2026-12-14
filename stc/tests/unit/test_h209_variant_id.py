"""H209 task 1: one id for a shape variant (`stc.floorplan.compliance.variant_id`, `sv1`) from a brief or a shape record.

Why two ids differed: the archive's and the catalogue's `sh1` hash the app door's segment in metres (the subdivision
app's 1 m door), a brief keeps only its two cell sides, so `brief.shape_of` rebuilds the segment over both sides and its
`sh1` differs. `sv1` leaves the segment out and is taken over the outline's mirrors (and the half turn)."""
import copy
import json
from pathlib import Path

import pytest

from stc import config
from stc.archive.importer import shapes as SH
from stc.floorplan import brief as B
from stc.floorplan import compliance as CO
from stc.floorplan import tools as T

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "h209"
HOME = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


def _brief(slug):
    return json.loads((FIX / f"{slug}.brief.json").read_text(encoding="utf-8"))


def transform_brief(b, a, bb, c, d):
    """The brief moved by the grid symmetry x' = a x + bb y, y' = c x + d y: rows, edges, entrance wall, default entrance."""
    from stc.designer.board import wall_runs
    W, H, cells = B.cells_of(b)

    def pt(x, y):
        return (a * x + bb * y, c * x + d * y)
    corners = [pt(0, 0), pt(W, 0), pt(0, H), pt(W, H)]
    ox, oy = min(p[0] for p in corners), min(p[1] for p in corners)

    def P(x, y):
        x2, y2 = pt(x, y)
        return (x2 - ox, y2 - oy)
    W2, H2 = (W, H) if bb == 0 else (H, W)
    cells2 = {(int(P(i + 0.5, j + 0.5)[0] - 0.5), int(P(i + 0.5, j + 0.5)[1] - 0.5)) for (i, j) in cells}
    nb = copy.deepcopy(b)
    nb["outline"]["rows"] = ["".join("." if (i, j) in cells2 else "#" for i in range(W2)) for j in range(H2 - 1, -1, -1)]

    def moved(e):
        return [B.side_of_mid(list(P(*B.side_mid(*sd))), cells2) for sd in B.stretch_sides(e)]
    nb["edges"] = [dict(kind=e["kind"], side=r["side"], line=r["line"], **{"from": r["a"], "to": r["b"]})
                   for e in b.get("edges") or [] for r in wall_runs(moved(e))]
    nb["entrance_wall"] = [{"side": r["side"], "line": r["line"], "from": r["a"], "to": r["b"]}
                           for e in b.get("entrance_wall") or [] for r in wall_runs(moved(e))]
    nb["default_entrance"] = [list(P(*m)) for m in b.get("default_entrance") or []]
    nb.get("extra", {}).pop("source", None)
    return nb


@pytest.mark.parametrize("slug", ["r0001-1r", "r0022-2r", "r0009-2r", "r0041-1r", "r0033-1r"])
def test_mirrors_equal_quarter_turns_differ(slug):
    b = _brief(slug)
    v = CO.variant_id(b)
    assert v and len(v) == 64
    for M in CO.D4[1:4]:          # mx, my, the half turn: the same variant (the archive places drawings under these)
        assert CO.variant_id(transform_brief(b, *M)) == v
    for M in CO.D4[4:]:           # a quarter turn or a transpose: another outline key in the archive, another variant
        assert CO.variant_id(transform_brief(b, *M)) != v


def test_a_facade_turned_party_or_another_entrance_wall_differs():
    b = _brief("r0022-2r")
    v = CO.variant_id(b)
    nb = copy.deepcopy(b)
    next(e for e in nb["edges"] if e["kind"] == "facade")["kind"] = "party"
    assert CO.variant_id(nb) != v
    nb = copy.deepcopy(b)
    nb["entrance_wall"] = nb["entrance_wall"][:1]
    nb["entrance_wall"][0] = dict(nb["entrance_wall"][0], to=nb["entrance_wall"][0]["from"] + 1)
    assert CO.variant_id(nb) != v
    nb = copy.deepcopy(b)
    nb["apartment_type"] = "1r"
    assert CO.variant_id(nb) != v


def test_brief_and_record_and_tools_name_give_one_id():
    b = _brief("r0001-1r")
    rec, fit, _notes = B.shape_of(b)
    assert not fit
    assert CO.variant_id(b) == CO.variant_id(rec) == T.variant_id(b)
    ids = CO.ids_of(b)
    assert ids["variant_id"] == CO.variant_id(b) and ids["outline_id"] and ids["outline_id"] != ids["variant_id"]
    # the brief written back from the record has the same id
    assert CO.variant_id(CO.brief_of_record(rec)) == CO.variant_id(b)


def test_the_app_door_segment_changes_sh1_not_sv1():
    """The cause of the two ids: the same shape with the app door's 1 m segment elsewhere on its two sides."""
    b = _brief("r0001-1r")
    rec, _fit, _n = B.shape_of(b)
    other = copy.deepcopy(rec)
    a, z = other["app_door"]["a_m"], other["app_door"]["b_m"]
    other["app_door"]["a_m"], other["app_door"]["b_m"] = [round(a[0] + 0.125, 4), a[1]], [round(z[0] - 0.125, 4), z[1]]
    c = {"key": other["outline_key"], "type": other["type"], "W": other["W"], "H": other["H"], "cells": other["cells"], "sides": other["sides"],
         "app_door": other["app_door"]}
    sid2 = SH.sh1(c, [tuple(x) for x in other["door_wall"]["sides"]])
    assert sid2 != rec["shape_id"]
    other["shape_id"] = sid2
    assert CO.variant_id(other) == CO.variant_id(rec)


def test_archive_shape_records_and_their_briefs_agree():
    """A brief written from an archive shape record (`brief.from_archive`) gives the record's variant id (both releases)."""
    n = 0
    for f in sorted((config.resolve_home().path / "archive" / "shapes").glob("*/*.json"))[:400]:
        s = json.loads(f.read_text(encoding="utf-8"))
        if not s.get("door_wall"):
            continue
        assert CO.variant_id(B.from_archive(s["shape_id"], HOME)) == CO.variant_id(s), s["shape_id"]
        n += 1
        if n >= 40:
            break
    assert n >= 20


def test_the_unfit_list_in_the_repo_carries_variant_ids():
    doc = CO.load_unfit()
    assert doc["format"] == "stc-unfit-shapes@4" and doc["furniture_set"] == T.FURNITURE_SET
    for kind in ("impossible", "hard"):
        for r in doc[kind]:
            assert r["variant_ids"], r["slug"]
            assert not set(r["variant_ids"]) & set(r.get("variant_ids_not_covered") or [])
            assert r["made_on_variant_id"] in r["variant_ids"]
    # the made-on brief of a row is found by its variant id
    for slug in ("r0022-2r", "r0009-2r", "r0041-1r", "r0033-1r"):
        rows = CO.unfit_rows(doc, CO.variant_id(_brief(slug)))
        assert [r["slug"] for _k, r in rows if r["slug"] is not None] == [slug]
        # H212: rows without a slug (added for the whole pair by H214 and H216) are of the same pair only
        pair = next(r["pair"] for _k, r in rows if r["slug"] == slug)
        assert all(r["pair"] == pair for _k, r in rows)
    assert CO.unfit_rows(doc, CO.variant_id(_brief("r0001-1r"))) == []
