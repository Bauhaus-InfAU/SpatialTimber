"""The criteria sets of the archive (`stc.archive.criteria_sets`, 2026-12-20): the table, the facts and the judgement
per set, what a page's rows read (`for_rows`), and the mark of the applied regulation set the studio's add writes.

On a copy of the neutral archive slice (`archive_copy.slice_copy`), never on real data. Two interiors of the slice are
measured (the rest stay without facts: "not judged", never "not met"). Then two plans of a project under the Bavarian
set are added through the studio's add (`stc.archive.studio.add_designs`): the plan of a real design job under those
criteria (`zones_fixtures/REG_F2-02`: a loggia and a storage room; its loggia of 7.03 m² fails the set's largest
loggia), and the same plan with a loggia of 4.69 m², which complies. Under the standard both are unreadable (a storage
room is no zone type of the standard). Runs the Furnisher (the set in force).
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc.archive import criteria_sets as CS
from stc.archive import health as HE
from stc.archive import studio as ST
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as T

BAV = "bavaria-wfb-2023"
CONFIRMED = "2026-12-20T10:00:00"


def store_rows(cache) -> dict:
    """{table|key: sha256 of the whole row} of the facts store, read only."""
    con = sqlite3.connect(f"file:{Path(cache).as_posix()}?mode=ro", uri=True)
    try:
        out = {}
        for t, kc in (("facts", "key"), ("content", "ckey"), ("lists", "key")):
            cols = [r[1] for r in con.execute(f"pragma table_info({t})")]
            for row in con.execute(f"select * from {t}"):
                out[f"{t}|{row[cols.index(kc)]}"] = hashlib.sha256(repr(row).encode("utf-8")).hexdigest()
        return out
    finally:
        con.close()


def reg_plans() -> tuple[dict, dict, dict]:
    """(brief, the job's plan, the same plan with the loggia two rows shorter and its door on the new wall)."""
    b, pl = AC.zones_fixture("REG_F2-02")
    grid = list(pl["grid"])
    for r in (14, 15):
        grid[r] = grid[r].replace("g", "l")
    doors = [dict(d, at=[d["at"][0], 4]) if d["room"] == "g" else d for d in pl["doors"]]
    return b, pl, dict(pl, grid=grid, doors=doors)


def bav_item(design: str, brief: dict, plan: dict, project, **more) -> dict:
    """An item as the studio gives it for a project under the Bavarian set: the set's criteria as the job's file, and
    the job's zone file as the studio writes it from those criteria (`zones_fixtures/REG_zones.md`, made once with
    `stc_studio.zonefile.text_for`), which the health check reads when it checks the design again."""
    it = AC.studio_item(design, brief, plan, project, **more)
    it["files"] = dict(it["files"], **{"criteria.md": CS.criteria_path(BAV).read_text(encoding="utf-8"),
                                       "zones.md": (AC.ZONES_FIXTURES / "REG_zones.md").read_text(encoding="utf-8")})
    return it


@pytest.fixture(scope="module", autouse=True)
def slice_untouched():
    before = AC.slice_state()
    yield
    AC.assert_slice_unchanged(before)


@pytest.fixture(scope="module")
def grown(tmp_path_factory):
    home = AC.slice_copy(tmp_path_factory.mktemp("criteria_sets") / "home")
    cache = CO.default_cache(home)
    quiet = lambda s: None      # noqa: E731
    ids = sorted(r["id"] for r in CO.archive_interiors(home) if not r.get("left_out"))[:2]
    out = {"home": home, "cache": cache, "ids": ids}
    # the standard's pass as it always was, then every set
    out["b0"] = CO.build_facts(None, None, home, hashes=ids, progress=quiet)
    out["rows0"] = store_rows(cache)
    out["none_yet"] = CS.for_rows(home)
    out["r1"] = CS.build(home, hashes=ids, progress=quiet)
    out["rows1"] = store_rows(cache)
    out["for1"] = CS.for_rows(home)
    out["status1"] = CS.status(home)
    out["again"] = CS.build(home, hashes=ids, progress=quiet)
    out["rows1b"] = store_rows(cache)
    # two plans of a project under the Bavarian set, added as the studio adds them
    proj = tmp_path_factory.mktemp("project") / "Regulation project"
    proj.mkdir()
    b, reg, small = reg_plans()
    items = [dict(bav_item("J3/F2-02/A", b, reg, proj, job="J3"), criteria_set=BAV),
             bav_item("J4/F2-02/A", b, small, proj, job="J4")]          # the second without a mark
    out["health0"] = HE.check(home)
    out["added"] = ST.add_designs(home, items, ["J3/F2-02/A", "J4/F2-02/A"], CONFIRMED)
    out["health1"] = HE.check(home)
    out["stale"] = CS.for_rows(home)
    new = [r["hash"] for r in out["added"]]
    out["r2"] = CS.build(home, hashes=ids + new, progress=quiet)
    out["for2"] = CS.for_rows(home)
    out["all2"] = CS.for_rows(home, facts="all")
    out["status2"] = CS.status(home)
    out["rows2"] = store_rows(cache)
    out.update(reg=new[0], small=new[1], brief=b, plan=reg)
    return out


def test_the_table_and_the_files_of_the_sets():
    assert CS.ids() == ["standard", BAV] and CS.STANDARD == "standard"
    std, bav = CS.files_of("standard"), CS.files_of(BAV)
    master = DF.load(DF.master_dir())
    assert std == master
    assert {f: bav[f] for f in ("goals", "strategies", "measures")} == {f: master[f] for f in ("goals", "strategies", "measures")}
    t = {s["id"]: s for s in CS.table()}
    assert list(t) == CS.ids()
    assert t["standard"]["criteria"] == len(DF.ticked(master, "criteria")) and t[BAV]["criteria"] == len(DF.ticked(bav, "criteria"))
    assert t[BAV]["criteria"] > t["standard"]["criteria"]
    assert t["standard"]["own_facts"] is False and t[BAV]["own_facts"] is True          # a storage room: measured otherwise
    assert t["standard"]["zones_key"] == CO.zones_key(CO.zones_in_force(master)) != t[BAV]["zones_key"]
    assert t["standard"]["rule_set_id"] != t[BAV]["rule_set_id"]
    assert all(s["name_kind"] == "criteriaset" and s["name_id"] == s["id"] for s in t.values())
    zl, files = CS.measure_args(BAV)
    assert files is bav and {x["name"] for x in zl["types"] if x.get("ticked")} >= {"Loggia", "Storage room"}
    with pytest.raises(CS.CriteriaSetError):
        CS.files_of("no-such-set")


def test_the_standards_rows_stay_byte_for_byte_and_each_set_is_judged(grown):
    r1, ids = grown["r1"], grown["ids"]
    assert grown["b0"]["measured"] == 2 and not grown["b0"]["failed"]
    # nothing kept before the first build of the sets: no set is judged, no interior listed
    assert [s["judged"] for s in grown["none_yet"]["sets"]] == [False, False] and grown["none_yet"]["interiors"] == {}
    # the standard: nothing measured again, every row of before is there unchanged (its `made` time included)
    assert r1["sets"]["standard"]["facts"]["measured"] == 0 and r1["sets"]["standard"]["facts"]["skipped"] == 2
    assert all(grown["rows1"].get(k) == v for k, v in grown["rows0"].items())
    new = [k for k in grown["rows1"] if k not in grown["rows0"]]
    bz = CS.table()[1]["zones_key"]
    assert sorted(k for k in new if k.startswith("facts|")) == sorted(
        f"facts|{CO.facts_key(i, s, r1['sets'][BAV]['facts']['stamp'], r1['sets'][BAV]['facts']['furniture_set'], bz)}"
        for i, s in ((i, grown["for1"]["interiors"][i]["shape_id"]) for i in ids))
    assert sum(k.startswith("lists|criteriaset|1|") for k in new) == 2
    assert r1["sets"][BAV]["facts"]["measured"] == 2 and r1["measured"] == 2 and r1["failed"] == []
    # a second build measures and judges nothing, and writes nothing
    assert grown["again"]["measured"] == 0 and all(x["judged"] is None for x in grown["again"]["sets"].values())
    assert grown["rows1b"] == grown["rows1"]


def test_what_the_rows_read_before_the_add(grown):
    f, ids = grown["for1"], grown["ids"]
    assert [(s["id"], s["judged"]) for s in f["sets"]] == [("standard", True), (BAV, True)]
    for i in ids:
        x = f["interiors"][i]
        # the slice's interiors comply with the standard; none has a storage room, so none meets the Bavarian set
        assert x["meets"] == ["standard"] and x["judged"] == ["standard", BAV] and x["measured_under"] == "standard"
        assert "programme-rooms" in x["failed"][BAV] and "standard" not in x["failed"]
        assert "facts" not in x and x["ckey"] and x["facts_key"].split("|")[0] == i
    # an interior without facts was not judged: it is in no list, which is not "not met"
    rest = [x for i, x in f["interiors"].items() if i not in ids]
    assert rest and all(x["judged"] == [] and x["meets"] == [] and x["failed"] == {} and x["measured_under"] is None for x in rest)
    st = grown["status1"]
    assert (st["standard"]["facts_stored"], st["standard"]["judged"], st["standard"]["meets"]) == (2, 2, 2)
    assert (st[BAV]["facts_stored"], st[BAV]["judged"], st[BAV]["meets"]) == (2, 2, 0)
    assert st["standard"]["wanted"] == st[BAV]["wanted"] == len(f["interiors"]) > 2


def test_the_add_writes_the_applied_set_and_the_health_check_takes_it(grown):
    a, b = grown["added"]
    assert a["status"] == "new" and b["status"] in ("new", "near") and not a.get("problems") and not b.get("problems"), grown["added"]
    occs = {o["hash"]: o for o in ST._occurrences_of(Path(grown["home"]) / "archive", a["hash"]) + ST._occurrences_of(Path(grown["home"]) / "archive", b["hash"])}
    sa, sb = occs[a["hash"]]["inputs"]["studio"], occs[b["hash"]]["inputs"]["studio"]
    assert sa["criteria_set"] == BAV and "criteria_set" not in sb            # an item without a set writes no field
    assert sa["zones"] == sb["zones"] == ["Loggia", "Storage room"]
    assert occs[a["hash"]]["requirements"]["rule_set_id"] == occs[b["hash"]]["requirements"]["rule_set_id"]
    # the health check: the occurrence records are well formed with the field, the designs check today as logged, and
    # what is new is only worth knowing (the additions are not committed, the two plans look alike)
    h0, h1 = grown["health0"], grown["health1"]
    old = {json.dumps(f, sort_keys=True) for f in h0["findings"]}
    new = [f for f in h1["findings"] if json.dumps(f, sort_keys=True) not in old]
    assert all(f["severity"] == "info" and f["check"] in ("working_tree", "near_duplicates") for f in new), new
    assert {"occurrence_records", "studio_rechecks"} <= set(h1["checked"])
    assert h1["counts"]["studio_occurrences"] == h0["counts"]["studio_occurrences"] + 2


def test_what_the_rows_read_after_the_add(grown):
    # the archive changed: until the next build no kept judgement is of this archive, so nothing is claimed
    assert [s["judged"] for s in grown["stale"]["sets"]] == [False, False] and grown["stale"]["interiors"] == {}
    f, ids, reg, small = grown["for2"], grown["ids"], grown["reg"], grown["small"]
    r2 = grown["r2"]
    assert r2["sets"]["standard"]["facts"]["measured"] == 2 and r2["sets"][BAV]["facts"]["measured"] == 2 and r2["failed"] == []
    for i in ids:
        assert f["interiors"][i]["meets"] == ["standard"] and f["interiors"][i]["judged"] == ["standard", BAV]
    x, y = f["interiors"][reg], f["interiors"][small]
    # judged under both, unreadable under the standard, so measured under the set that reads them
    assert x["judged"] == y["judged"] == ["standard", BAV] and x["measured_under"] == y["measured_under"] == BAV
    assert x["meets"] == [] and x["failed"][BAV] == ["loggia-largest-area"] and "standard" in x["failed"]
    assert y["meets"] == [BAV] and list(y["failed"]) == ["standard"]
    for z in (x, y):
        assert z["facts"]["meas"]["m"] is not None and z["facts"]["zones_key"] == CS.table()[1]["zones_key"] and z["ckey"]
        assert sorted(t["type"] for t in z["facts"]["zones"]["judged"]) == ["Loggia", "Storage room"]
    assert all("facts" not in f["interiors"][i] for i in ids)
    al = grown["all2"]["interiors"]
    assert all(al[i]["facts"]["meas"]["m"] is not None and al[i]["facts"]["zones_key"] == CS.table()[0]["zones_key"] for i in ids)
    assert al[reg]["facts"] == x["facts"]
    st = grown["status2"]
    assert (st["standard"]["facts_stored"], st["standard"]["judged"], st["standard"]["meets"]) == (4, 4, 2)
    assert (st[BAV]["facts_stored"], st[BAV]["judged"], st[BAV]["meets"]) == (4, 4, 1)
    # the rows of before the add are all there unchanged, but the two older judgements, which the new ones replaced
    gone = [k for k, v in grown["rows1"].items() if grown["rows2"].get(k) != v]
    assert len(gone) == 2 and all(k.startswith("lists|criteriaset|1|") for k in gone)
    assert sum(k.startswith("lists|criteriaset|1|") for k in grown["rows2"]) == 2


def test_a_plan_is_measured_as_its_set_reads_it(grown):
    b, plan = grown["brief"], grown["plan"]
    assert (T.run_measure(b, plan, furnish=False).get("meas") or {}).get("m") is None         # the standard's list: unreadable
    zl, files = CS.measure_args(BAV)
    assert T.run_measure(b, plan, zl, files=files, furnish=False)["meas"]["m"] is not None


def test_the_command_reports_every_set(grown):
    p = subprocess.run([sys.executable, "-m", "stc.cli", "archive", "facts", "status", "--home", str(grown["home"])],
                       capture_output=True, text=True, env=AC.env_for(grown["home"]), timeout=900)
    assert p.returncode == 0, p.stderr[-2000:]
    st = json.loads(p.stdout)
    assert st["facts_stored"] == 4 and st["criteria_sets"] == grown["status2"]
    assert store_rows(grown["cache"]) == grown["rows2"]                                       # the status writes nothing
