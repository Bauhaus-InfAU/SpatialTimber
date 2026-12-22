"""Furniture sets (H204, decision IN45): `pinned` reproduces today's engine id, pins and rule set id; every set has its
own engine id, versions, rule set id, furniture cache and sizes table; an unknown set is an error; the set files agree
with their edits, their gzip CLI and their pins (`pins.lock`); the switch's precedence."""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import subprocess
from pathlib import Path

import pytest

from stc import config
from stc.archive import doors as D
from stc.archive.store import canonical_bytes
from stc.evals.measures import furn as FN
from stc.evals.measures import furn2 as F2
from stc.evals.measures import furnsets as FS
from stc.evals.measures import versioning as V
from stc.floorplan import cells as CE
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

SETS = ("furnisher-8130eaf", "furnisher-8a08d0f", "furnisher-8b81e91", "loose-a", "loose-b", "loose-c", "pinned")   # H212: furnisher-8a08d0f, not in force
IN_FORCE = "furnisher-8b81e91"          # 2026-12-20: the living room fallbacks; before: furnisher-8130eaf (H206, IN47), before that pinned
# the rule set id of the master design files: the one of before H206 and H204 again since H211 took the line
# furniture-dining-table-exception out (IN48, IN49; with the line, H206 to H208: fcccf5a26df2bc12...)
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"


def _furnisher():
    try:
        FN.engine()
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no pinned Furnisher on this machine: {e}")


def test_the_sets_and_an_unknown_one():
    assert tuple(FS.names()) == SETS
    for bad in ("nope", "Pinned", ""):
        with pytest.raises(FS.FurnitureSetError):
            FS.check_name(bad)
    with pytest.raises(FS.FurnitureSetError):
        FS.engine("nope")
    with pytest.raises(FS.FurnitureSetError):
        TL.effective_ruleset(None, furniture_set="nope")
    with pytest.raises(FS.FurnitureSetError):
        FS.set_process("nope")
    with pytest.raises(FS.FurnitureSetError):
        with FS.use("nope"):
            pass


def test_the_archive_family_furn_is_untouched():
    """furn.py is the archive's family (its version is stored in archive/measures/): H204 leaves it as it was."""
    import inspect
    assert "furniture_set" not in inspect.signature(FN.engine).parameters and not hasattr(FN, "furnish_one")


def test_a_set_with_a_rule_set_of_furn_is_refused():
    from stc.floorplan import brief as B
    fx = Path(__file__).resolve().parents[1] / "integration" / "floorplan_fakes" / "H204"
    b = B.load(fx / "r0003-1r.brief.json")
    lay = json.loads((fx / "r0003_q1.layout.json").read_text(encoding="utf-8"))
    with pytest.raises(FS.FurnitureSetError):
        TL.run_measure(b, {k: lay[k] for k in ("grid", "legend", "doors")}, ruleset=TL.RULESET_BEFORE, furniture_set="loose-a")


def test_the_pinned_set_is_todays_engine_and_pins():
    _furnisher()
    e = FS.engine("pinned")
    assert e is FN.engine()
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["external"]["furnisher"]
    assert e["dist"] == {FN.CLI_REL: lock["dist"][FN.CLI_REL]}
    assert "set" not in e and "library_sha256" not in e
    # the engine id by today's formula (dist, node, wrapper, cache format): the cache of today is the pinned set's
    core = Path(FN.__file__).resolve().parents[2] / "core"     # the wrapper is own code since rebuild R3 (stc.core)
    wrapper = {f"core/{n}.py": V.sha256_file(core / f"{n}.py") for n in sorted(FN.CORE)}
    node = subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip()
    eid = hashlib.sha256(canonical_bytes({"dist": e["dist"], "node": node, "wrapper": wrapper, "cache_format": FN.CACHE_FORMAT})).hexdigest()[:16]
    assert e["engine_id"] == eid
    assert FS.furnisher_pins(e) == {"commit": lock["commit"], "dist": e["dist"], "node": node}
    assert FS.engine() is e and FS.engine("pinned") is e     # nobody switched: pinned, furn's own engine
    assert F2.version() == F2.version("pinned")


def test_the_pinned_rule_set_id_is_todays_and_a_set_names_itself():
    _furnisher()
    files = DF.load(DF.master_dir())
    ids = {n: TL.effective_ruleset(files, furniture_set=n)["ruleset"] for n in SETS}
    assert ids["pinned"] == MASTER_ID
    assert TL.effective_ruleset(files)["ruleset"] == f"{MASTER_ID}@{IN_FORCE}"     # H206: the set in force names itself
    for n in ("furnisher-8130eaf", "furnisher-8a08d0f", "furnisher-8b81e91", "loose-a", "loose-b", "loose-c"):
        assert ids[n] == f"{MASTER_ID}@{n}"
        rs = TL.effective_ruleset(files, furniture_set=n)
        assert rs["furniture_set"]["name"] == n and rs["furniture_set"]["library_sha256"] == FS.load(n)["library_sha256"]
    assert "furniture_set" not in TL.effective_ruleset(files, furniture_set="pinned")


def test_every_set_has_its_own_engine_versions_stamp_and_cache(tmp_path, monkeypatch):
    _furnisher()
    eids = {n: FS.engine(n)["engine_id"] for n in SETS}
    assert len(set(eids.values())) == len(SETS)
    assert len({F2.version(n) for n in SETS}) == len(SETS)
    assert len({TL.tools_stamp(n)["id"] for n in SETS}) == len(SETS)
    assert "furniture_set" not in TL.tools_stamp("pinned") and TL.tools_stamp("loose-b")["furniture_set"] == "loose-b"
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path)
    dirs = {n: FS.cache_dir(n) for n in SETS}
    assert len(set(dirs.values())) == len(SETS) and dirs["pinned"] == FN.cache_dir()
    sha = "ab" + "0" * 62
    FS.cache_put(sha, {"rooms": []}, {"score": 1.0}, 0.1, "pinned")
    assert FS.cache_get(sha, "pinned") == {"score": 1.0} == FN.cache_get(sha)
    for n in ("loose-a", "loose-b", "loose-c"):
        assert FS.cache_get(sha, n) is None                # one set's cache is never read for another
    FS.cache_put(sha, {"rooms": []}, {"score": 2.0}, 0.1, "loose-b")
    assert FS.cache_get(sha, "loose-b") == {"score": 2.0} and FS.cache_get(sha, "pinned") == {"score": 1.0}
    with FS.use("loose-a"):
        assert FS.cache_dir() == dirs["loose-a"] and FS.cache_get(sha) is None


def test_the_set_files_agree_with_their_edits_gzip_and_pins():
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["external"]["furnisher"]
    assert "sets" not in lock                                # deps.lock.json is recorded by the frozen briefs: untouched
    lock["sets"] = json.loads((FS.data_dir() / FS.PINS).read_text(encoding="utf-8"))["sets"]
    for n in SETS:
        d = FS.load(n)
        if d.get("kind") == "checkout":           # H206: a Furnisher commit of its own, an empty edit list
            assert d["edits"] == [] and d["source"]["commit"] != lock["commit"]
        else:
            assert d["source"]["commit"] == lock["commit"]
        for ed in d["edits"]:
            assert ed["reason"] and ed["piece"] and ed["parameter"] and ed["before"] and ed["after"]
        if n == "pinned":
            assert d["edits"] == [] and d["cli_sha256"] is None
            assert not (FS.data_dir() / "pinned.furnisher-cli.cjs.gz").exists()
            continue
        raw = gzip.decompress((FS.data_dir() / f"{n}.furnisher-cli.cjs.gz").read_bytes())
        assert hashlib.sha256(raw).hexdigest() == d["cli_sha256"] == lock["sets"][n]["dist"][FN.CLI_REL]
        assert d["library_sha256"] == lock["sets"][n]["library_sha256"]
    a, b, c = (FS.load(n)["edits"] for n in ("loose-a", "loose-b", "loose-c"))
    ids = lambda es: [e["id"] for e in es]  # noqa: E731
    assert set(ids(a)) < set(ids(b)) < set(ids(c))
    assert {e["proposal"] for e in a} == {1, 2, 3} and {e["proposal"] for e in b} == {1, 2, 3, 5} and {e["proposal"] for e in c} == {1, 2, 3, 4, 5}


def test_the_library_of_every_set_from_the_pinned_clone():
    try:
        repo = Path(D.Toolkit.get().C.config.FURNISHER_REPO)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no Furnisher clone: {e}")
    lib = repo / FS.LIBRARY_REL
    if not lib.is_file():
        pytest.skip("no Furnisher clone")
    base = lib.read_bytes()
    for n in (s for s in SETS if FS.load(s).get("kind") != "checkout"):     # a checkout set has its own library
        assert hashlib.sha256(FS.library_bytes(base, FS.load(n)["edits"])).hexdigest() == FS.load(n)["library_sha256"]
    assert FS.library_bytes(base, []) is base


def test_the_unpacked_cli_is_checked(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path)
    p, sha = FS.cli_path("loose-a", FN.CLI_REL)
    assert p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest() == sha
    p.write_bytes(b"tampered")
    p2, _ = FS.cli_path("loose-a", FN.CLI_REL)          # a changed copy is unpacked again
    assert hashlib.sha256(p2.read_bytes()).hexdigest() == sha
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path("pinned", FN.CLI_REL)


def test_the_switch_precedence(monkeypatch):
    monkeypatch.delenv(FS.ENV, raising=False)
    monkeypatch.setattr(FS, "_process", [None])
    assert FS.current() is None and TL.furniture_set_in_use() == TL.FURNITURE_SET == IN_FORCE     # H206; before: "pinned"
    monkeypatch.setenv(FS.ENV, "loose-c")
    assert TL.furniture_set_in_use() == "loose-c"
    FS.set_process("loose-b")
    assert TL.furniture_set_in_use() == "loose-b"
    with FS.use("loose-a"):
        assert TL.furniture_set_in_use() == "loose-a" and TL.furniture_set_in_use("pinned") == "pinned"
    assert TL.furniture_set_in_use() == "loose-b"
    FS.set_process(None)
    monkeypatch.delenv(FS.ENV)
    assert TL.furniture_set_in_use() == IN_FORCE


def test_the_sizes_table_is_per_set():
    assert CE.furniture_sizes_file("pinned").name == "furniture_sizes.json"
    for n in ("furnisher-8130eaf", "furnisher-8a08d0f", "furnisher-8b81e91", "loose-a", "loose-b", "loose-c"):
        p = CE.furniture_sizes_file(n)
        assert p.name == f"furniture_sizes.{n}.json"
        assert p.is_file(), f"the sizes table of {n} is generated by tools/furniture_sizes.py --furniture-set {n}"
        doc = CE.furniture_sizes(n)
        assert doc["furniture_set"] == n and doc["made_by"] == "tools/furniture_sizes.py"
    pin = CE.furniture_sizes("pinned")
    assert "furniture_set" not in pin
    # the loosened sets only add rectangles (H203: nothing lost; H205 for its build) and loose-a adds the 3 x 4 bathroom of a 1-room apartment
    for n in ("furnisher-8130eaf", "furnisher-8a08d0f", "furnisher-8b81e91", "loose-a", "loose-b", "loose-c"):
        doc = CE.furniture_sizes(n)
        for apt, rows in pin["sizes"].items():
            for t, row in rows.items():
                for door, r in row.items():
                    assert {tuple(x) for x in r["fitting"]} <= {tuple(x) for x in doc["sizes"][apt][t][door]["fitting"]}, (n, apt, t, door)
    fit = lambda doc, apt, t: {tuple(x) for d in ("corner", "middle") for x in doc["sizes"][apt][t][d]["fitting"]}  # noqa: E731
    assert (3, 4) not in fit(pin, "1r", "Bathroom") and (3, 4) in fit(CE.furniture_sizes("loose-a"), "1r", "Bathroom")
    with FS.use("loose-a"):
        assert CE.furniture_sizes() is CE.furniture_sizes("loose-a")


def test_a_checkout_set_is_a_commit_with_its_built_cli(tmp_path, monkeypatch):
    """IN46: a set may be a Furnisher commit with its built CLI and an empty edit list (the pinned clone stands in for a
    checkout here): its CLI is used where it is, checked against its pin; it has its own engine id; a wrong hash or a
    missing checkout is an error."""
    _furnisher()
    pin_cli = Path(FS.engine("pinned")["cli"])
    repo = pin_cli.parents[3]
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["external"]["furnisher"]
    d = tmp_path / "sets"
    d.mkdir()
    for n in SETS:
        (d / f"{n}.json").write_bytes((FS.data_dir() / f"{n}.json").read_bytes())
    doc = {"format": FS.FORMAT, "name": "fb-test", "kind": "checkout", "source": {"commit": lock["commit"]}, "edits": [],
           "library_sha256": None, "cli_sha256": lock["dist"][FN.CLI_REL]}
    (d / "fb-test.json").write_text(json.dumps(doc), encoding="utf-8")
    pins = {"fb-test": {"library_sha256": None, "dist": {FN.CLI_REL: lock["dist"][FN.CLI_REL]}}}
    monkeypatch.setattr(FS, "data_dir", lambda: d)
    monkeypatch.setattr(FS, "_DOCS", {})
    monkeypatch.setattr(FS, "lock_pins", lambda n: pins.get(n))
    monkeypatch.delenv(FS.checkout_env("fb-test"), raising=False)
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path("fb-test", FN.CLI_REL)                 # no checkout named
    monkeypatch.setenv(FS.checkout_env("fb-test"), str(repo))
    p, sha = FS.cli_path("fb-test", FN.CLI_REL)
    assert p == pin_cli and sha == lock["dist"][FN.CLI_REL]
    monkeypatch.setattr(FS, "_engines", {})
    e = FS.engine("fb-test")
    assert e["set"] == "fb-test" and e["engine_id"] != FS.engine("pinned")["engine_id"]
    req = {"rooms": [{"name": "Bathroom", "polygon": [[0, 0], [2.35, 0], [2.35, 1.725], [0, 1.725]], "windows": [[1.0, 0]],
                      "area": 4.05, "subtype": "Bathroom"}], "doors": [[1.0, 1.725]], "aptType": 3}
    assert FS.furnish_one(req, "fb-test") == FS.furnish_one(req, "pinned")
    pins["fb-test"]["dist"][FN.CLI_REL] = "0" * 64
    doc["cli_sha256"] = "0" * 64
    (d / "fb-test.json").write_text(json.dumps(doc), encoding="utf-8")
    monkeypatch.setattr(FS, "_DOCS", {})
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path("fb-test", FN.CLI_REL)


def test_the_kept_furniture_key_holds_the_set_in_use():
    # 2026-12-20: furniture kept for the canvas under one set must not be drawn under the next (other pieces are placed)
    from stc.floorplan import furniture as FU
    brief, plan = {"id": "b"}, {"grid": [], "legend": {}, "doors": [], "open": [], "walls": []}
    now = FU.fingerprint(brief, plan)
    with FS.use(IN_FORCE):
        assert FU.fingerprint(brief, plan) == now
    with FS.use("furnisher-8130eaf"):
        assert FU.fingerprint(brief, plan) != now
