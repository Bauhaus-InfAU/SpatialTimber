"""A change of the supports keeps the design (IN94, H328 package A): on a copy of `STC_studio_projects/test 26-12-04`
(read only; skipped where that folder does not exist). After Apartments (S2 on B2: 19 apartments, 7 interiors in use) a
support is moved, one added and one deleted through `building_edit`: no apartment and no interior is lost, the edits in
a row make one version (B3 with S3, merged), the windows go along, and what is measured from the supports (the windows'
flags read the supports of the subdivision's version; the structure reads `export.json`) follows the new supports. The
original supports again go back to B2 and S2; a change of the cores is today's `building_new` (the steps empty).
"""
from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

import pytest

from stc_studio import designs as DS
from stc_studio import project as PJ
from stc_studio import windows as W
from stc_studio import variants as V

REAL = Path(os.environ.get("STC_TEST_SUPPORTS_PROJECT", "(set STC_TEST_SUPPORTS_PROJECT)"))


@pytest.fixture()
def proj(tmp_path):
    if not (REAL / "project.json").is_file():
        pytest.skip(f"the project {REAL} is not on this machine")
    p = tmp_path / "p"
    p.mkdir()
    for part in REAL.iterdir():
        if part.name in ("cache", "scratch"):
            continue
        (shutil.copytree if part.is_dir() else shutil.copyfile)(part, p / part.name)
    # the state after Apartments on B2 (the architect may have gone on in the original since): S2 in use
    PJ.open_subdivision(p, "S2")
    return p


def next_ids(p):
    doc = PJ.load(p)
    return f"B{1 + len(PJ.versions(doc))}", f"S{1 + len(doc['subdivisions'])}"


def building(p, vid):
    return json.loads(json.dumps(next(v for v in PJ.versions(PJ.load(p)) if v["id"] == vid)["building"]))


def interiors(p, sid):
    return dict(PJ.accepted_of(p, sid))


def export_supports(p, sid):
    e = PJ.read_json(PJ.subdivision_dir(p, sid) / "export.json")
    return sorted((round(q["x"], 3), round(q["y"], 3)) for q in e["building"]["supportPoints"])


def flag_supports(p, sid):
    """The supports the windows' flags read for subdivision `sid` (its version's building), every floor with windows."""
    out = []
    for fl in (1, 2, 3):
        inp = W.floor_input(p, sid, fl)
        if inp:
            out.append(sorted(tuple(round(c, 3) for c in s) for s in inp["supports"]))
    return out


def test_move_add_delete_a_support_after_apartments_keeps_every_apartment_and_interior(proj):
    p = proj
    u = PJ.in_use(PJ.load(p))
    assert u == {"building": "B2", "subdivision": "S2"}
    apts = [a["id"] for a in PJ.apartments(p, "S2")]
    acc = interiors(p, "S2")
    assert len(apts) == 19 and len(acc) == 7
    flags_before = flag_supports(p, "S2")
    wins_before = W.load(p, "B2")["windows"]
    NB, NS = next_ids(p)
    n_versions, n_subs = len(PJ.versions(PJ.load(p))), len(PJ.load(p)["subdivisions"])

    # move one support along the south facade (29.375 -> 30.0)
    b = building(p, "B2")
    k = next(i for i, q in enumerate(b["supportPoints"]) if abs(q["x"] - 29.375) < 1e-6 and abs(q["y"]) < 1e-6)
    moved_id = b["supportPoints"][k]["id"]
    b["supportPoints"][k] = dict(b["supportPoints"][k], x=30.0, by="hand")
    r = PJ.building_edit(p, "B2", b)
    assert r["kept"] and not r["merged"] and not r["returned"]
    assert (r["version"], r["subdivision"]) == (NB, NS)
    assert PJ.in_use(PJ.load(p)) == {"building": NB, "subdivision": NS}
    assert [a["id"] for a in PJ.apartments(p, NS)] == apts, "an apartment was lost"
    assert interiors(p, NS) == acc, "an interior was lost"
    # the fill's runs come along (the step bar counts Apartments as made from them)
    if (PJ.subdivision_dir(p, "S2") / "fill").is_dir():
        assert sorted(x.name for x in (PJ.subdivision_dir(p, NS) / "fill").iterdir()) == sorted(x.name for x in (PJ.subdivision_dir(p, "S2") / "fill").iterdir())
    # the designs resolve in S3 through its lineage (the jobs were made on S2)
    st = DS.read_state(p, NS)["apartments"]
    assert sorted(a for a, v in st.items() if (v or {}).get("accepted")) == sorted(acc)
    assert all(PJ.outline_key(PJ.apartment_brief(p, NS, a)) == PJ.outline_key(PJ.apartment_brief(p, "S2", a)) for a in apts)
    assert (30.0, 0.0) in export_supports(p, NS) and (29.375, 0.0) not in export_supports(p, NS)
    assert (29.375, 0.0) in export_supports(p, "S2"), "S2 must stay as it was"
    assert W.load(p, NB)["windows"] == wins_before, "the windows did not go along"
    flags_moved = flag_supports(p, NS)
    assert flags_moved and flags_moved != flags_before, "the windows' flags still read the old supports"
    assert r["structure"] == {}   # Walls was not made on S2: nothing to run again
    sub3 = PJ.subdivision(p, NS)
    assert sub3["from"] == "S2" and sub3["supports_of"] == "S2" and sub3["building"] == NB
    assert len(sub3["chosen_supports"]) == 23

    # add one (edits in a row: written into B3 and S3 in place)
    b["supportPoints"].append({"id": "support-test-add", "x": 20.0, "y": 0.0, "by": "hand"})
    r = PJ.building_edit(p, NB, b)
    assert r["kept"] and r["merged"] and (r["version"], r["subdivision"]) == (NB, NS)
    assert len(PJ.versions(PJ.load(p))) == n_versions + 1 and len(PJ.load(p)["subdivisions"]) == n_subs + 1
    assert (20.0, 0.0) in export_supports(p, NS) and len(export_supports(p, NS)) == 24
    assert interiors(p, NS) == acc and len(PJ.apartments(p, NS)) == 19

    # delete the moved one
    b["supportPoints"] = [q for q in b["supportPoints"] if q["id"] != moved_id]
    r = PJ.building_edit(p, NB, b)
    assert r["kept"] and r["merged"]
    assert len(export_supports(p, NS)) == 23 and (30.0, 0.0) not in export_supports(p, NS)
    assert interiors(p, NS) == acc and len(PJ.apartments(p, NS)) == 19
    assert flag_supports(p, NS) != flags_moved

    # the tree: B3 under B2, S3 under B3, named by the edit
    t = V.tree(p)
    node = {n["id"]: n for n in t["nodes"]}
    assert node[NB]["parent"] == "B2" and node[NB]["auto"].startswith("Supports changed")
    assert node[NS]["parent"] == NB and node[NS]["by"]["kind"] == "supports"

    # the open project lists S3 as made by a change of the supports, not as a walls edit
    o = PJ.open_project(p)
    s3 = next(s for s in o["subdivisions"] if s["id"] == NS)
    assert s3["supports_of"] == "S2" and s3["by"] is None


def test_the_original_supports_go_back_to_their_version(proj):
    p = proj
    b0 = building(p, "B2")
    b = json.loads(json.dumps(b0))
    b["supportPoints"][3] = dict(b["supportPoints"][3], x=b["supportPoints"][3]["x"] + 0.625)
    NB, _ = next_ids(p)
    n_versions = len(PJ.versions(PJ.load(p)))
    assert PJ.building_edit(p, "B2", b)["version"] == NB
    # back: equal to B2 (and to B1, whose S1 has no interiors: not that one)
    back = json.loads(json.dumps(b0))
    for q in back["supportPoints"]:
        q["id"] = q["id"] + "-again"            # ids do not count
    r = PJ.building_edit(p, NB, back)
    assert r["returned"] and (r["version"], r["subdivision"]) == ("B2", "S2")
    assert PJ.in_use(PJ.load(p)) == {"building": "B2", "subdivision": "S2"}
    assert len(PJ.versions(PJ.load(p))) == n_versions + 1     # the new version stays as a record
    # the same once more: nothing changes
    r = PJ.building_edit(p, "B2", back)
    assert r.get("unchanged") and r["version"] == "B2"


def test_a_change_of_the_cores_is_todays_new_version_with_the_steps_empty(proj):
    p = proj
    b = building(p, "B2")
    core = next(s for s in b["shapes"] if s["kind"] == "core")
    core["points"] = [dict(q, x=q["x"] + 0.625) for q in core["points"]]
    NB, _ = next_ids(p)
    r = PJ.building_edit(p, "B2", b)
    assert not r["kept"] and r["subdivision"] is None and r["version"] == NB
    assert PJ.in_use(PJ.load(p)) == {"building": NB, "subdivision": None}


def test_supports_only_and_the_inputs_key():
    a = {"shapes": [{"id": "c", "kind": "contour", "points": [{"x": 0, "y": 0}]}], "supportPoints": [{"id": "s1", "x": 1, "y": 0}],
         "params": {"offset": 0, "cores": 2, "supports": {"mode": "independent", "span": 6.25}}}
    b = json.loads(json.dumps(a))
    assert not PJ.supports_only(a, b)                          # no change at all
    b["supportPoints"][0]["x"] = 2
    assert PJ.supports_only(a, b)
    c = json.loads(json.dumps(a))
    c["params"]["supports"]["mode"] = "mirrored"
    assert PJ.supports_only(a, c)
    d = json.loads(json.dumps(b))
    d["params"]["cores"] = 3
    assert not PJ.supports_only(a, d)
    e = json.loads(json.dumps(a))
    e["supportPoints"][0] = {"id": "other", "x": 1.0, "y": 0.0, "by": "hand"}
    e["shapes"][0]["by"] = "hand"
    assert PJ.inputs_key(a) == PJ.inputs_key(e)
