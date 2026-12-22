"""Rebuild R3: `stc archive relabel` (`stc.archive.relabel`) and its map `stc/data/relabel/R3.json`.

The step is run on a small home made here: the labels change, the lines otherwise not; a second run changes nothing; a
run broken off after the new folder was in place finishes; the studio's real home and the old clone are refused. The map
names the labels the code computes today (a later code change that moves a label must write a new map, with its proof).
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.archive import relabel as RL
from stc.archive.store import canonical_line

M = RL.load_map("R3")
GEOM = M["families"]["geom"]


def _home(tmp: Path) -> Path:
    h = tmp / "home"
    a = h / "archive"
    d = a / "measures" / GEOM["old"]
    d.mkdir(parents=True)
    (d / "version.json").write_bytes(canonical_line({"pins": {"family": "geom", "old": True}, "version": GEOM["old"]}))
    (d / "0a.jsonl").write_bytes(canonical_line({"family": "geom", "pl_id": "0a1", "version": GEOM["old"], "x": 1})
                                 + canonical_line({"family": "geom", "pl_id": "0a2", "version": GEOM["old"], "x": [2, "y"]}))
    (a / "tables").mkdir()
    (a / "tables" / "measure_runs.jsonl").write_bytes(
        canonical_line({"added": 2, "family_version": GEOM["old"], "kind": "studio_add"})
        + canonical_line({"added": 1, "family_version": "other@0000000000000000", "kind": "import"}))
    (a / "INDEX.md").write_bytes(f"Measure versions: `{GEOM['old']}`.\n".encode())
    (a / "drawings").mkdir()
    (a / "drawings" / "untouched.json").write_bytes(f'{{"note":"{GEOM["old"]}"}}\n'.encode())
    return h


def test_relabel_changes_the_labels_and_nothing_else(tmp_path):
    h = _home(tmp_path)
    before_lines = (h / "archive" / "measures" / GEOM["old"] / "0a.jsonl").read_bytes()
    chk = RL.relabel(h, write=False)
    assert chk["actions"] and not chk["written"]
    assert (h / "archive" / "measures" / GEOM["old"]).is_dir()
    r = RL.relabel(h)
    assert r["written"]
    nd = h / "archive" / "measures" / GEOM["new"]
    assert not (h / "archive" / "measures" / GEOM["old"]).exists()
    assert (nd / "0a.jsonl").read_bytes() == before_lines.replace(GEOM["old"].encode(), GEOM["new"].encode())
    assert json.loads((nd / "version.json").read_bytes()) == {"pins": GEOM["new_pins"], "version": GEOM["new"]}
    runs = (h / "archive" / "tables" / "measure_runs.jsonl").read_bytes().decode().splitlines()
    assert json.loads(runs[0])["family_version"] == GEOM["new"] and json.loads(runs[1])["family_version"] == "other@0000000000000000"
    assert (h / "archive" / "INDEX.md").read_bytes() == f"Measure versions: `{GEOM['new']}`.\n".encode()
    assert GEOM["old"] in (h / "archive" / "drawings" / "untouched.json").read_text()
    again = RL.relabel(h)
    assert again["actions"] == [] and not again["written"]


def test_relabel_finishes_a_run_broken_off_after_the_new_folder(tmp_path):
    h = _home(tmp_path)
    od = h / "archive" / "measures" / GEOM["old"]
    nd = h / "archive" / "measures" / GEOM["new"]
    nd.mkdir()
    (nd / "0a.jsonl").write_bytes((od / "0a.jsonl").read_bytes().replace(GEOM["old"].encode(), GEOM["new"].encode()))
    (nd / "version.json").write_bytes(canonical_line({"pins": GEOM["new_pins"], "version": GEOM["new"]}))
    RL.relabel(h)
    assert not od.exists() and nd.is_dir()


def test_relabel_refuses_a_line_without_its_label_in_the_version_field(tmp_path):
    h = _home(tmp_path)
    p = h / "archive" / "measures" / GEOM["old"] / "0b.jsonl"
    p.write_bytes(canonical_line({"family": "geom", "pl_id": "0b1", "version": GEOM["old"], "note": GEOM["old"]}))
    with pytest.raises(RL.RelabelError):
        RL.relabel(h)
    assert (h / "archive" / "measures" / GEOM["old"]).is_dir()


@pytest.mark.parametrize("parts", [("local", "STC_studio"), ("local", "STC_studio", "archive")])
def test_relabel_refuses_the_studio_home(tmp_path, parts):
    h = tmp_path.joinpath(*parts)
    assert RL.refuse(h) and "studio's real home" in RL.refuse(h)
    with pytest.raises(RL.RelabelError):
        RL.relabel(h, write=False)


def test_relabel_refuses_the_old_clone(tmp_path):
    clone = tmp_path / "clone"
    (clone / "sources" / "caadria").mkdir(parents=True)
    for h in (clone, clone / "archive"):
        assert "old Building Composer clone" in RL.refuse(h)
        with pytest.raises(RL.RelabelError):
            RL.relabel(h, write=False)


def test_the_map_names_the_labels_the_code_computes():
    from stc.evals.measures import geom, plan2, qual, shape
    for fam, mod in (("geom", geom), ("qual", qual), ("shape", shape), ("plan2", plan2)):
        assert M["families"][fam]["new"] == mod.version(), fam
        assert M["families"][fam]["new_pins"] == mod.pins(), fam


def test_the_map_names_the_furn_label_the_code_computes():
    from stc.evals.measures import furn
    try:
        v, pins = furn.version(), furn.pins()
    except furn.FurnisherError as e:
        pytest.skip(f"the Furnisher of the pinned set is not here: {e}")
    if pins["extra"]["furnisher"]["node"] != M["node"]:
        pytest.skip(f"node {pins['extra']['furnisher']['node']}, the map was made with {M['node']}")
    assert M["families"]["furn"]["new"] == v
    assert M["families"]["furn"]["new_pins"] == pins


def test_relabel_rewrites_the_measure_versions_a_release_reads(tmp_path):
    h = _home(tmp_path)
    rel = h / "archive" / "releases"
    rel.mkdir()
    doc = {"brief": "A40-3S", "format": 1, "measures": {"geom": GEOM["old"], "other": "other@0000000000000000"}, "slots": [1, 2]}
    (rel / "A40-3S_v1.0.json").write_bytes(json.dumps(doc, separators=(",", ":"), sort_keys=True).encode())
    RL.relabel(h)
    got = json.loads((rel / "A40-3S_v1.0.json").read_bytes())
    assert got == dict(doc, measures={"geom": GEOM["new"], "other": "other@0000000000000000"})
    assert RL.relabel(h)["actions"] == []


ST = M["stamps"]["furnisher-8130eaf"]


def test_relabel_moves_the_facts_store_to_the_new_stamp(tmp_path):
    from stc.floorplan import compliance as CO
    h = _home(tmp_path)
    st = CO.FactsStore(h / "archive" / "facts.sqlite")
    facts = {"brief": {"grid_m": 0.625, "outline": {"rows": ["..", ".."]}}, "plan": {"grid": ["ab", "ab"]}, "stamp": ST["old"],
             "furniture_set": "furnisher-8130eaf", "zones_key": "z1", "meas": {"computed_with": {"geom": GEOM["old"]}}, "x": [1, 2]}
    st.put("dz1-a", "sh1", facts)
    st.put_list(f"archive|4|{'0' * 16}", ["dz1-a"])
    st.put_list(f"ownsigs|4|{'0' * 16}|{ST['old']}|furnisher-8130eaf|z1|abc", {})
    st.close()
    r = RL.relabel(h)
    assert any("facts.sqlite: 1 content rows, 1 index rows, 1 lists dropped" in a for a in r["actions"])
    st = CO.FactsStore(h / "archive" / "facts.sqlite")
    want = dict(facts, stamp=ST["new"], meas={"computed_with": {"geom": GEOM["new"]}})
    k = CO.facts_key("dz1-a", "sh1", ST["new"], "furnisher-8130eaf", "z1")
    assert st.get_many([k]) == {k: want}
    assert st.content_keys() == {CO.content_key_of(want)}
    assert [x for (x,) in st.db.execute("SELECT key FROM facts")] == [k]
    assert [x for (x,) in st.db.execute("SELECT key FROM lists")] == [f"archive|4|{'0' * 16}"]
    st.close()
    assert not [a for a in RL.relabel(h)["actions"] if "facts" in a]


def test_relabel_scratch_copies_the_furnisher_answers_under_the_new_engine_id(tmp_path):
    e = M["engines"]["pinned"]
    od = tmp_path / "scratch" / "furn_cache" / e["old"] / "ab"
    od.mkdir(parents=True)
    doc = {"cache_format": 1, "engine": {"dist": {"x": "y"}, "engine_id": e["old"], "node": "v20.11.0"}, "report": {"rooms": [1]},
           "request": {"a": 1}, "request_sha256": "ab" + "0" * 62, "seconds": 1.0}
    (od / f"ab{'0' * 62}.json").write_bytes(canonical_line(doc))
    r = RL.relabel_scratch(tmp_path / "scratch")
    assert r["written"] and len(r["actions"]) == 1
    got = json.loads((tmp_path / "scratch" / "furn_cache" / e["new"] / "ab" / f"ab{'0' * 62}.json").read_bytes())
    assert got == dict(doc, engine=dict(doc["engine"], engine_id=e["new"]))
    assert (od / f"ab{'0' * 62}.json").is_file()
    assert RL.relabel_scratch(tmp_path / "scratch")["actions"] == []


def test_relabel_project_rewrites_kept_values_and_refuses_the_real_projects(tmp_path):
    p = tmp_path / "STC_studio_projects" / "P1"
    (p / "cache" / "values").mkdir(parents=True)
    (p / "project.json").write_text("{}", encoding="utf-8")
    doc = {"design": "J1/F1-01/A", "values": {"stamp": {"id": ST["old"], "geom": GEOM["old"]}, "computed_with": {"geom": GEOM["old"]},
                                             "note": "kept " + GEOM["old"]}}
    f = p / "cache" / "values" / "J1_F1-01_A.json"
    f.write_text(json.dumps(doc, indent=1) + "\n", encoding="utf-8")
    with pytest.raises(RL.RelabelError, match="real projects"):
        RL.relabel_project(p)
    r = RL.relabel_project(p, force_real=True)
    assert r["written"]
    got = json.loads(f.read_text(encoding="utf-8"))
    assert got["values"]["stamp"] == {"id": ST["new"], "geom": GEOM["new"]} and got["values"]["computed_with"] == {"geom": GEOM["new"]}
    assert got["values"]["note"] == "kept " + GEOM["old"]       # only whole values are labels
    assert RL.relabel_project(p, force_real=True)["actions"] == []


# ---- a change of the furniture set in force (`set_change`, `stc archive relabel --set-change`) -------------------------

OLD_SET, NEW_SET = "furnisher-8130eaf", "furnisher-8b81e91"


def _room(complete=True, fallback=None, warnings=()):
    f2 = {"name": "Living room", "score": 100, "complete": complete, "missing_steps": [] if complete else ["Sofa"], "error": None,
          "warnings": list(warnings)}
    if fallback:
        f2["fallback"] = {"id": fallback, "label": "x", "penalty": 2, "score_before": 100, "pieces": [["Bathtube160", "Bathtube"]]}
    return {"furn2": f2}


def _facts(i, rooms, stamp, complete=True):
    return {"brief": {"grid_m": 0.625, "outline": {"rows": ["..", ".."]}, "id": f"b{i}"}, "plan": {"grid": ["ab", "a" + "bcdefgh"[i]]},
            "stamp": stamp, "furniture_set": OLD_SET, "zones_key": "z1",
            "meas": {"m": {"apartment": {"furn2": {"score": 95.0, "complete": complete, "error": None}}, "rooms": [{"name": "Corridor"}] + rooms}}}


def test_the_rule_of_a_set_change_carries_only_answers_that_stay():
    warn = '"Sinc": all placements interfere with clearance zones, using best available'
    assert RL.carries(_facts(0, [_room()], "s"))                                            # the regular pieces, complete
    assert RL.carries(_facts(0, [_room(), _room(fallback="bathtub-160")], "s"))             # a fallback of the old set, clean
    assert RL.carries(_facts(0, [_room(warnings=[warn])], "s"))                             # the warning on the regular pieces: the first way in both sets
    assert not RL.carries(_facts(0, [_room(fallback="bathtub-160", warnings=[warn])], "s"))  # a later rule may win now
    assert not RL.carries(_facts(0, [_room(), _room(complete=False)], "s", complete=False))   # a new rule may complete it
    assert not RL.carries(_facts(0, [], "s"))                                               # no furnished room
    assert not RL.carries(dict(_facts(0, [_room()], "s"), meas=None))                       # not measured (the plan did not parse)
    assert not RL.carries(dict(_facts(0, [_room()], "s"), furnished=False))                 # measured without the furniture program
    f = _facts(0, [_room()], "s")
    f["meas"]["m"]["apartment"]["furn2"]["error"] = "node is not on PATH"
    assert not RL.carries(f)


def _set_change_map(tmp_path, old_stamp, new_stamp):
    p = tmp_path / "change.json"
    p.write_text(json.dumps({"format": RL.SET_CHANGE_FORMAT, "id": "test-change", "rule": "complete-without-clearance-warning",
                             "old": {"set": OLD_SET, "stamp": old_stamp}, "new": {"set": NEW_SET, "stamp": new_stamp}}), encoding="utf-8")
    return str(p)


def test_a_set_change_carries_the_facts_that_stay_and_drops_the_rest(tmp_path):
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    new_stamp, old_stamp = TL.tools_stamp(NEW_SET)["id"], "0" * 16
    h = _home(tmp_path)
    st = CO.FactsStore(h / "archive" / "facts.sqlite")
    keep = _facts(0, [_room(), _room(fallback="bathtub-160")], old_stamp)
    fail = _facts(1, [_room(), _room(complete=False)], old_stamp, complete=False)
    other = dict(_facts(2, [_room()], "1" * 16))                                # another stamp of the old set: not touched
    st.put("dz1-a", "sh1", keep)
    st.put("dz1-b", "sh2", fail)
    st.put("dz1-c", "sh3", other)
    st.put_content(_facts(3, [_room()], old_stamp))                             # a placed plan without an index row (the fill's)
    st.put_list(f"archive|4|{'0' * 16}", ["dz1-a"])
    st.put_list(f"ownsigs|4|{'0' * 16}|{old_stamp}|{OLD_SET}|z1|abc", {})
    st.close()
    mp = _set_change_map(tmp_path, old_stamp, new_stamp)
    chk = RL.set_change(h, mp, write=False)
    assert chk["carried"] == 2 and chk["dropped"] == 1 and not chk["written"]
    assert "2 content rows and 1 index rows carried; 1 content rows and 1 index rows dropped, to be measured again; 1 lists dropped" in chk["actions"][0]
    r = RL.set_change(h, mp)
    assert r["written"] and r["actions"] == chk["actions"]
    st = CO.FactsStore(h / "archive" / "facts.sqlite")
    want = dict(keep, stamp=new_stamp, furniture_set=NEW_SET)
    k = CO.facts_key("dz1-a", "sh1", new_stamp, NEW_SET, "z1")
    assert st.get_many([k]) == {k: want}
    assert st.keys(new_stamp, NEW_SET, "z1") == {k} and st.keys(old_stamp, OLD_SET, "z1") == set()     # the failing plan has no row: measured again
    assert st.content_keys(new_stamp, NEW_SET) == {CO.content_key_of(want), CO.content_key_of(dict(_facts(3, [_room()], old_stamp), stamp=new_stamp, furniture_set=NEW_SET))}
    assert st.content_keys(old_stamp, OLD_SET) == set()
    ko = CO.facts_key("dz1-c", "sh3", "1" * 16, OLD_SET, "z1")
    assert st.get_many([ko]) == {ko: other}
    assert [x for (x,) in st.db.execute("SELECT key FROM lists")] == [f"archive|4|{'0' * 16}"]
    st.close()
    again = RL.set_change(h, mp)
    assert again["actions"] == [] and not again["written"]                     # run again: nothing


def test_a_set_change_refuses_a_map_made_for_another_code(tmp_path):
    h = _home(tmp_path)
    with pytest.raises(RL.RelabelError, match="nothing is carried"):
        RL.set_change(h, _set_change_map(tmp_path, "0" * 16, "f" * 16))
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"format": RL.SET_CHANGE_FORMAT, "id": "x", "rule": "everything", "old": {"set": OLD_SET, "stamp": "0" * 16},
                               "new": {"set": NEW_SET, "stamp": "f" * 16}}), encoding="utf-8")
    with pytest.raises(RL.RelabelError, match="unknown rule"):
        RL.set_change(h, str(bad))


def test_the_map_of_the_living_room_fallbacks_names_two_known_sets_and_a_known_rule():
    from stc.evals.measures import furnsets as FS
    m = RL.load_set_change("living-room-fallbacks")
    assert (m["old"]["set"], m["new"]["set"]) == (OLD_SET, NEW_SET) and {OLD_SET, NEW_SET} <= set(FS.names())
    assert m["rule"] in RL.SET_CHANGE_RULES and m["old"]["stamp"] != m["new"]["stamp"]
    assert all(len(m[k]["stamp"]) == 16 for k in ("old", "new")) and m["why"] and m["proof"]
    with pytest.raises(RL.RelabelError, match="not a set change map"):
        RL.load_set_change("R3")
