"""The one-button pipeline on the server (T028, H341; `stc_studio.pipeline`): the settings stored with the
project, what each step last ran with, the tolerance in the Walls request, "by Run" in the tree, and the route
`archive_ready`.

Set-up as in `test_studio_structure.py` (`studio_fakes/fill_fixture.py`): a project of 21 apartments, a fill
with the stand-in engine.

1. `test_settings_shape_and_defaults`: a project without `pipeline.json` reads exactly the defaults (H364: Floor's mix
   60 / 25 / 15 / 0, Apartments' mix fewer shafts 50 / structural stability 50, every source, place missing, Walls 5 %); a
   write is read back; bad values (shares not summing to 100, a criterion twice, of the other step, not built yet, six
   criteria, no source, an unknown place, a tolerance above 20, a part it does not know) are refused in words and nothing
   is written; an older file's shape (shares, shafts, source) reads as before.
2. `test_fill_and_walls_record_the_settings`: a fill started with the settings and `by_run` keeps them in its log, on
   its variant ("by Run") and in `made.apartments`; a structure run started with tolerance 12 sends `tol` 0.12 in its
   request, keeps the tolerance in its inputs and in `made.walls`, and its tree node says "by Run"; one started without
   a tolerance takes the project's setting.
3. `test_floor_made_and_tree`: Floor's `made` written by the page marks its subdivision "by Run" in the tree, with the
   shares.
5. `test_apartments_other_share_is_read` (H363, IN129; H364): an old `pipeline.json` with the shafts' share reads as
   the mix fewer shafts n / structural stability 100 minus n; settings that name the other share instead (`stability`,
   or the old name `walls`) are read the same way; a bad one is refused in words.
4. `test_archive_ready_route`: GET archive_ready answers {key, ready, comply, total, unchecked} from the own-shape
   judgement; without a store of facts it is not ready.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import pipeline as PL
from stc_studio import structure as ST
from stc_studio import variants as VA

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import call, ok, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


DEFAULTS = {"floor": {"mix": [{"id": "furnishable", "share": 60}, {"id": "shape", "share": 25}, {"id": "structure", "share": 15},
                              {"id": "program", "share": 0}], "sameFloors": False},     # Same plan on every floor: off
            "apartments": {"mix": [{"id": "shafts", "share": 50}, {"id": "stability", "share": 50}],
                           "sources": ["archive", "stretched", "project"], "place": "missing",
                           "generator": {"tries": 5, "collect": 1}},          # G3: the layout generator off, 5 tries, collect 1
            "walls": {"tolerance": 5}}


def test_settings_shape_and_defaults(env):
    p = env["p"]
    r = ok("pipeline_read", {"folder": str(p)})
    assert r["settings"] == DEFAULTS and r["defaults"] == DEFAULTS and r["made"] == {}
    assert not (p / PL.FILE).exists()
    new = {"floor": {"mix": [{"id": "facade", "share": 40}, {"id": "furnishable", "share": 30}, {"id": "circulation", "share": 30}],
                     "sameFloors": True},
           "apartments": {"mix": [{"id": "shafts", "share": 30}, {"id": "stability", "share": 30}, {"id": "furnish", "share": 20},
                                  {"id": "dark", "share": 20}], "sources": ["archive", "project", "generated"], "place": "unlocked",
                          "generator": {"tries": 20, "collect": 2}},
           "walls": {"tolerance": 12}}
    assert ok("pipeline_write", {"folder": str(p), "settings": new})["settings"] == new
    assert ok("pipeline_read", {"folder": str(p)})["settings"] == new
    before = (p / PL.FILE).read_bytes()
    six = [{"id": i, "share": s} for i, s in (("shafts", 20), ("stability", 20), ("furnish", 20), ("dark", 20), ("wet", 10), ("vent", 10))]
    bad = [
        {"floor": {"shares": {"furnishable": 60, "shape": 25, "structure": 10, "program": 0}}},      # sums to 95
        {"floor": {"shares": {"furnishable": 60, "shape": 40}}},                                       # goals missing
        {"floor": {"mix": [{"id": "furnishable", "share": 60}, {"id": "shape", "share": 35}]}},          # sums to 95
        {"floor": {"mix": [{"id": "furnishable", "share": 50}, {"id": "furnishable", "share": 50}]}},    # twice
        {"floor": {"mix": [{"id": "shafts", "share": 100}]}},                                            # Apartments' criterion
        {"floor": {"mix": []}},
        {"floor": {"sameFloors": "yes"}},                                                                # true or false only
        {"floor": {"sameFloors": 1}},
        {"apartments": {"mix": six}},                                                                    # six, at most five
        {"apartments": {"mix": [{"id": "north", "share": 100}]}},                                        # not built yet
        {"apartments": {"place": "all"}},
        {"apartments": {"source": "parametric"}},
        {"apartments": {"sources": []}},                                                                 # at least one
        {"apartments": {"sources": ["archive", "agents"]}},
        {"apartments": {"shafts": 101}},
        {"apartments": {"generator": {"tries": 0}}},                                                     # G3: 1 to 50 tries
        {"apartments": {"generator": {"tries": 51}}},
        {"apartments": {"generator": {"collect": 11}}},
        {"apartments": {"generator": {"tries": 5, "seeds": [1]}}},
        {"walls": {"tolerance": 21}},
        {"walls": {"tolerance": 5.5}},
        {"rooms": {}},
    ]
    for b in bad:
        st, ans = call("pipeline_write", {"folder": str(p), "settings": b})
        assert st == 400 and ans["error"], (b, ans)
    assert "not built yet" in call("pipeline_write", {"folder": str(p), "settings": bad[9]})[1]["error"]
    assert call("pipeline_write", {"folder": str(p), "settings": bad[6]})[1]["error"] == "floor.sameFloors must be true or false, is 'yes'"
    assert (p / PL.FILE).read_bytes() == before
    # a part left out takes its default (the other packages rely on the whole shape)
    assert ok("pipeline_write", {"folder": str(p), "settings": {"walls": {"tolerance": 0}}})["settings"] == dict(DEFAULTS, walls={"tolerance": 0})
    # Same plan on every floor: a file or a request without it reads as false; the mix left out keeps its default
    assert PL.DEFAULTS["floor"]["sameFloors"] is False and set(PL.DEFAULTS["floor"]) == {"mix", "sameFloors"}
    assert PL.check({"floor": {"mix": new["floor"]["mix"]}})["floor"] == {"mix": new["floor"]["mix"], "sameFloors": False}
    assert PL.check({"floor": {"sameFloors": True}})["floor"] == {"mix": DEFAULTS["floor"]["mix"], "sameFloors": True}
    doc = json.loads((p / PL.FILE).read_text(encoding="utf-8"))
    del doc["settings"]["floor"]["sameFloors"]
    doc["settings"]["floor"]["mix"] = new["floor"]["mix"]
    (p / PL.FILE).write_text(json.dumps(doc), encoding="utf-8")
    assert ok("pipeline_read", {"folder": str(p)})["settings"]["floor"] == {"mix": new["floor"]["mix"], "sameFloors": False}
    # H364: an older file's shape reads as before (the four goals' shares, the shafts' share, the source switch)
    old = {"floor": {"shares": {"furnishable": 40, "shape": 30, "structure": 20, "program": 10}},
           "apartments": {"shafts": 70, "place": "unlocked", "source": "archive"}, "walls": {"tolerance": 12}}
    got = ok("pipeline_write", {"folder": str(p), "settings": old})["settings"]
    assert got["floor"]["mix"] == [{"id": "furnishable", "share": 40}, {"id": "shape", "share": 30}, {"id": "structure", "share": 20},
                                   {"id": "program", "share": 10}]
    assert got["floor"]["sameFloors"] is False
    assert got["apartments"] == {"mix": [{"id": "shafts", "share": 70}, {"id": "stability", "share": 30}], "sources": ["archive", "project"],
                                 "place": "unlocked", "generator": {"tries": 5, "collect": 1}}
    assert PL.check({"apartments": {"source": "stretched"}})["apartments"]["sources"] == ["archive", "stretched", "project"]
    # the sources are kept in one order whatever order is sent
    assert PL.check({"apartments": {"sources": ["project", "stretched"]}})["apartments"]["sources"] == ["stretched", "project"]


def test_fill_and_walls_record_the_settings(env):
    p = env["p"]
    settings = {"floor": {"mix": [{"id": "furnishable", "share": 60}, {"id": "shape", "share": 25}, {"id": "structure", "share": 15}],
                          "sameFloors": True},
                "apartments": {"mix": [{"id": "shafts", "share": 0}, {"id": "stability", "share": 100}], "sources": ["archive", "project"],
                               "place": "missing", "generator": {"tries": 5, "collect": 1}}, "walls": {"tolerance": 12}}
    ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings, "by_run": True})
    assert wait_fill(p)["state"] == "done"
    log = json.loads((FX.F.fill_dir(p, "S1") / "F1.json").read_text(encoding="utf-8"))
    assert log["pipeline"] == settings and log["by_run"] is True and log["scope"] == "empty"
    made = ok("pipeline_read", {"folder": str(p)})["made"]
    assert made["apartments"]["subdivision"] == "S1" and made["apartments"]["run"] == "F1" and made["apartments"]["scope"] == "empty"
    assert made["apartments"]["settings"] == settings["apartments"] and made["apartments"]["by"] == "run"
    t = VA.tree(p)
    fills = [n for n in t["nodes"] if n["kind"] == "interiors"]
    assert fills and fills[-1]["by"]["run"] is True and fills[-1]["by"]["pipeline"] == settings
    assert fills[-1]["words"] == "the fill (F1) by Run"

    # Walls: the tolerance of the request is the one sent (12 % -> tol 0.12)
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1", "pipeline": settings, "by_run": True}) == {"run": "R1"}
    assert wait_structure(p)["state"] == "done"
    req = json.loads((ST.structure_dir(p, "S1") / "R1" / "request.json").read_text(encoding="utf-8"))
    assert req["tol"] == pytest.approx(0.12)
    inputs = json.loads((ST.structure_dir(p, "S1") / "R1" / "inputs.json").read_text(encoding="utf-8"))
    assert inputs["tolerance"] == 12 and inputs["by_run"] is True and inputs["pipeline"] == settings
    made = ok("pipeline_read", {"folder": str(p)})["made"]
    assert made["walls"]["tolerance"] == 12 and made["walls"]["run"] == "R1" and made["walls"]["by"] == "run"
    node = next(n for n in VA.tree(p)["nodes"] if n["id"] == "S1/R1")
    assert node["by"]["run"] is True and node["by"]["tolerance"] == 12 and node["words"] == "by Run"

    # without a tolerance in the body: the project's setting (stored 7 %), not the old fixed 5 %
    ok("pipeline_write", {"folder": str(p), "settings": dict(settings, walls={"tolerance": 7})})
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1"}) == {"run": "R2"}
    assert wait_structure(p)["state"] == "done"
    req = json.loads((ST.structure_dir(p, "S1") / "R2" / "request.json").read_text(encoding="utf-8"))
    assert req["tol"] == pytest.approx(0.07)
    assert ok("pipeline_read", {"folder": str(p)})["made"]["walls"]["by"] == "step"
    # a tolerance out of range is refused in words, nothing starts
    st, ans = call("structure_run", {"folder": str(p), "subdivision": "S1", "tolerance": 25})
    assert st == 400 and "tolerance" in ans["error"]
    assert ST.run_ids(p, "S1") == ["R1", "R2"]


def test_floor_made_and_tree(env):
    p = env["p"]
    shares = {"furnishable": 50, "shape": 20, "structure": 20, "program": 10}
    r = ok("pipeline_write", {"folder": str(p), "made": {"floor": {"subdivision": "S1", "building": "B1", "shares": shares, "criteria": "k1", "by": "run"}}})
    assert r["made"]["floor"]["subdivision"] == "S1" and r["made"]["floor"]["shares"] == shares and r["made"]["floor"]["at"]
    node = next(n for n in VA.tree(p)["nodes"] if n["id"] == "S1")
    assert node["by"]["run"] is True and node["by"]["pipeline"] == {"floor": {"shares": shares}} and node["words"] == "by Run"
    # H364: a page that sends the mix keeps the mix
    mix = [{"id": "facade", "share": 60}, {"id": "two_sided", "share": 40}]
    ok("pipeline_write", {"folder": str(p), "made": {"floor": {"subdivision": "S2", "building": "B1", "mix": mix, "criteria": "k1", "by": "run"}}})
    assert PL.floors_made(p)["S2"]["floor"] == {"mix": mix}
    assert "sameFloors" not in ok("pipeline_read", {"folder": str(p)})["made"]["floor"]      # a stamp without it: off
    # Same plan on every floor: the stamp of a Run records it (the page then says Floor is out of date after a switch),
    # and so does the floor plan's "by Run"; a value that is not true or false is refused and nothing is written
    r = ok("pipeline_write", {"folder": str(p), "made": {"floor": {"subdivision": "S3", "building": "B1", "mix": mix, "sameFloors": True,
                                                                     "criteria": "k1", "by": "run"}}})
    assert r["made"]["floor"]["sameFloors"] is True and ok("pipeline_read", {"folder": str(p)})["made"]["floor"]["sameFloors"] is True
    assert PL.floors_made(p)["S3"]["floor"] == {"mix": mix, "sameFloors": True}
    r = ok("pipeline_write", {"folder": str(p), "made": {"floor": {"subdivision": "S4", "mix": mix, "sameFloors": False, "by": "run"}}})
    assert r["made"]["floor"]["sameFloors"] is False and PL.floors_made(p)["S4"]["floor"] == {"mix": mix}
    before = (p / PL.FILE).read_bytes()
    st, ans = call("pipeline_write", {"folder": str(p), "made": {"floor": {"subdivision": "S5", "mix": mix, "sameFloors": "true", "by": "run"}}})
    assert st == 400 and ans["error"] == "made.floor.sameFloors must be true or false, is 'true'"
    assert (p / PL.FILE).read_bytes() == before
    st, ans = call("pipeline_write", {"folder": str(p), "made": {"walls": {"run": "R9"}}})
    assert st == 400 and "made may only hold floor" in ans["error"]


def test_archive_ready_route(env, monkeypatch):
    p = env["p"]

    def judged(_p, files, zones, **kw):
        return {"way": C.OWN_JUDGED, "key": "abc123", "computed": False, "seconds": 0.2,
                "counts": {"interiors": 1711, "complies": 1249, "fails": 462}, "interiors": {}}
    monkeypatch.setattr(C, "own_shape", judged)
    st, ctype, data = A.call_route("GET", "/api/studio/archive_ready", {"folder": str(p)}, None)
    assert st == 200, data
    r = json.loads(data)
    assert {k: r[k] for k in ("key", "ready", "comply", "total", "unchecked")} == {"key": "abc123", "ready": True, "comply": 1249, "total": 1711, "unchecked": []}

    monkeypatch.setattr(C, "own_shape", lambda _p, f, z, **kw: {"way": C.OWN_NO_STORE, "key": None, "counts": None, "interiors": {}})
    r = json.loads(A.call_route("GET", "/api/studio/archive_ready", {"folder": str(p)}, None)[2])
    assert r["ready"] is False and r["key"] is None and r["comply"] is None and r["unchecked"] == []


def test_apartments_other_share_is_read(env):
    p = env["p"]
    old = {"format": PL.FORMAT, "settings": {"apartments": {"shafts": 30, "place": "missing", "source": "archive"}}, "made": {}}
    (p / PL.FILE).write_text(json.dumps(old), encoding="utf-8")
    two = lambda n: [{"id": "shafts", "share": n}, {"id": "stability", "share": 100 - n}]   # noqa: E731
    assert PL.settings_of(p)["apartments"] == {"mix": two(30), "sources": ["archive", "project"], "place": "missing",
                                               "generator": {"tries": 5, "collect": 1}}
    assert PL.check({"apartments": {"stability": 70}})["apartments"]["mix"] == two(30)
    assert PL.check({"apartments": {"walls": 100}})["apartments"]["mix"] == two(0)
    assert PL.check({"apartments": {"shafts": 20, "stability": 0}})["apartments"]["mix"] == two(20)     # shafts wins
    st, ans = call("pipeline_write", {"folder": str(p), "settings": {"apartments": {"stability": 101}}})
    assert st == 400 and "apartments.stability" in ans["error"]
