"""Floor's options kept with the project (T028, H352; H341's leftover b; `stc_studio.floor_kept`): the last
Generate's options, written by the page once ranked, read back when the project opens; bad bodies are refused in words
and nothing is written. Set-up as in `test_studio_pipeline.py`."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import floor_kept as FK

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import call, ok   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


BODY = {"building": {"shapes": [], "program": {"floors": 3}}, "snapshot": {"space": {"combos": []}, "entries": [], "preferred": [],
        "buildings": [], "axis": "x", "fragmentCount": 1, "warnings": {}, "fillMs": 12.5},
        "options": [{"key": "G1-1", "combo": 0, "rank": 0, "score": 0.9, "selection": {"combo": 0, "floors": []}},
                    {"key": "G2-1", "combo": 1, "rank": 0, "score": 0.8, "selection": {"combo": 1, "floors": []}}],
        "scores": [["G1-1", {"total": 0.7, "rank": 1}], ["G2-1", {"total": 0.6, "rank": 2}]]}


def test_kept_options_written_and_read_back(env):
    p = env["p"]
    assert ok("floor_kept_read", {"folder": str(p)}) == {"kept": None}
    r = ok("floor_kept_write", dict(BODY, folder=str(p)))
    assert r["options"] == 2
    k = ok("floor_kept_read", {"folder": str(p)})["kept"]
    assert k["format"] == FK.FORMAT and k["ranking"] == "ranked"
    for f in ("building", "snapshot", "options", "scores"):
        assert k[f] == BODY[f], f
    # a new Generate replaces it
    ok("floor_kept_write", dict(BODY, folder=str(p), options=BODY["options"][:1], scores=BODY["scores"][:1]))
    assert [o["key"] for o in ok("floor_kept_read", {"folder": str(p)})["kept"]["options"]] == ["G1-1"]


@pytest.mark.parametrize("bad, words", [({"building": None}, "building"), ({"snapshot": None}, "snapshot"),
                                        ({"options": []}, "options"), ({"scores": [["G1-1"]]}, "scores"),
                                        ({"ranking": "half"}, "ranking")])
def test_bad_bodies_are_refused_and_nothing_is_written(env, bad, words):
    p = env["p"]
    st, r = call("floor_kept_write", dict(BODY, folder=str(p), **bad))
    assert st == 400 and words in r["error"], r
    assert not (p / FK.FILE).exists()
