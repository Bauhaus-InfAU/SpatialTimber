"""`stc brief new|register|show` (T003, H015): scaffolding from parameters and from the T2-core app export (tests/fixtures/T2-core), content ids,
registering into a temporary home, the summary, and the headless app call's clear message when it cannot run."""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import shutil
from pathlib import Path

import pytest

from stc import cli, config
from stc.briefs import app as APP
from stc.briefs import new as N
from stc.briefs import store as S

ROOT = config.resolve_home().path
T2 = Path(__file__).resolve().parents[1] / "fixtures" / "T2-core"
T1 = T2.parent / "T1-bar"
T2_EXPORT = T2 / "export.json"     # the app export of the test building T2-core, its .meta.json next to it


@pytest.fixture
def home(tmp_path):
    h = tmp_path / "home"
    (h / "briefs").mkdir(parents=True)
    (h / "archive").mkdir()
    return h


def _new(argv, capsys):
    rc = cli.main(["brief", "new", *argv])
    cap = capsys.readouterr()
    return rc, cap.out, cap.err


def test_new_from_parameters(tmp_path, capsys):
    out = tmp_path / "proj" / "brief"
    rc, so, se = _new(["--out", str(out), "--outline", "20x12.5", "--origin=-10,-10", "--storeys", "3", "--storey-height", "2.8",
                       "--core=-2.5,-3.75,2.5,2.5", "--support=-10,-10", "--support", "10,-10", "--support", "0.3,2.5",
                       "--mix", "30/30/10/20/10", "--description", "test brief"], capsys)
    assert rc == 0, se
    doc = json.loads((out / "brief.json").read_text(encoding="utf-8"))
    S.validate(doc)
    assert doc["id"] == S.content_id(doc) and S.CONTENT_ID.match(doc["id"])
    assert doc["outline"]["polygon_m"] == [[-10, -10], [10, -10], [10, 2.5], [-10, 2.5]]
    assert doc["grid"] == {"module_m": 0.625, "origin_m": [-10, -10], "cells_x": 32, "cells_y": 20}
    assert doc["outline"]["area_m2"] == 250.0 and doc["storeys"] == 3 and doc["storey_height_m"] == 2.8
    assert doc["cores"] == [{"id": "core-1", "type": "stair-wrap", "polygon_m": [[-2.5, -3.75], [2.5, -3.75], [2.5, 2.5], [-2.5, 2.5]]}]
    assert doc["supports"][0] == {"id": "support-1", "x_m": -10, "y_m": -10, "node": [0, 0]}
    assert "node" not in doc["supports"][2]                    # 0.3 is not on the grid
    assert doc["mix"]["target_shares_pct"] == {"1r": 30.0, "2r": 30.0, "3r": 10.0, "4r": 20.0, "5r": 10.0}
    assert (out / "brief.schema.json").read_bytes() == S.SCHEMA_PATH.read_bytes()
    # the same brief again: same content id; another brief into the same folder is refused
    rc2, _, _ = _new(["--out", str(out), "--outline", "20x12.5", "--origin=-10,-10", "--storeys", "3", "--storey-height", "2.8",
                      "--core=-2.5,-3.75,2.5,2.5", "--support=-10,-10", "--support", "10,-10", "--support", "0.3,2.5",
                      "--mix", "30/30/10/20/10"], capsys)
    assert rc2 == 0 and json.loads((out / "brief.json").read_text(encoding="utf-8"))["id"] == doc["id"]
    rc3, _, se3 = _new(["--out", str(out), "--outline", "20x12.5", "--storeys", "2", "--mix", "30/30/10/20/10"], capsys)
    assert rc3 == 2 and "another brief" in se3


def test_new_from_a_spec_file(tmp_path, capsys):
    spec = tmp_path / "spec.json"
    spec.write_text(json.dumps({"outline": [[0, 0], [15, 0], [15, 10], [0, 10]], "storeys": 2, "cores": ["5,5,10,10:stair-wrap"],
                                "supports": [[0, 0], [15, 0]], "mix": {"1r": 50, "2r": 50, "3r": 0, "4r": 0, "5r": 0}, "id": "P15-2S"}))
    rc, so, se = _new(["--out", str(tmp_path / "b"), "--spec", str(spec), "--json"], capsys)
    assert rc == 0, se
    res = json.loads(so)
    assert res["id"] == "P15-2S" and res["content_id"].startswith("h-")


@pytest.mark.parametrize("argv,msg", [(["--outline", "20.3x12.5", "--storeys", "3", "--mix", "30/30/10/20/10"], "off the 0.625 m grid"),
                                      (["--outline", "20x12.5", "--storeys", "3", "--mix", "30/30/10/20/20"], "sum to 110"),
                                      (["--outline", "20x12.5", "--storeys", "3"], "no mix"),
                                      (["--outline", "20x12.5", "--storeys", "3", "--mix", "30/30/10/20/10", "--core", "30,0,35,5"],
                                       "outside the outline")])
def test_new_rejects_bad_input_with_a_message(tmp_path, capsys, argv, msg):
    rc, so, se = _new(["--out", str(tmp_path / "b"), *argv], capsys)
    assert rc == 2 and msg in se
    assert not (tmp_path / "b" / "brief.json").exists()


def test_new_refuses_the_central_briefs(capsys):
    rc, _, se = _new(["--out", str(config.resolve_home().path / "briefs" / "X"), "--outline", "20x12.5", "--storeys", "1", "--mix", "30/30/10/20/10"], capsys)
    assert rc == 2 and "stc brief register" in se
    assert not (config.resolve_home().path / "briefs" / "X").exists()


def test_new_from_the_T2_app_export_gives_the_T2_brief(tmp_path, capsys):
    """The T2-core app export (with its .meta.json next to it) scaffolds the T2-core brief: outline, grid, storeys, cores,
    supports, shares and type bands equal tests/fixtures/T2-core/brief/brief.json, so the content ids are equal."""
    out = tmp_path / "t2"
    rc, so, se = _new(["--out", str(out), "--from-export", str(T2_EXPORT), "--storey-height", "2.8", "--json"], capsys)
    assert rc == 0, se
    doc = json.loads((out / "brief.json").read_text(encoding="utf-8"))
    ref = json.loads((T2 / "brief" / "brief.json").read_text(encoding="utf-8"))
    for k in ("outline", "storeys", "storey_height_m", "cores", "supports"):
        assert doc[k] == ref[k], k
    assert {k: ref["grid"][k] for k in doc["grid"]} == doc["grid"]
    assert doc["mix"]["target_shares_pct"] == ref["mix"]["target_shares_pct"] and doc["mix"]["types"] == ref["mix"]["types"]
    assert doc["id"] == S.content_id(ref)
    assert doc["provenance"]["sources"][0]["sha256"] == "b074a0545f6ca3a0ba675da7ca94b47a4f563ab81f60fd40ad000cf284eed9ca"
    sub = json.loads((out / "subdivisions.json").read_text(encoding="utf-8"))
    assert sub["counts"]["options"] == 125 and len(sub["options"]) == 125
    assert sum(len(o["apartments"]) for o in sub["options"]) == sum(
        len(u) for o in sub["app_export"]["options"] for u in (f["units"] for f in o["floors"]))
    # explicit shares override the meta; an export without shares and without --mix is refused
    lone = tmp_path / "lone" / "export.json"
    lone.parent.mkdir()
    shutil.copyfile(T2_EXPORT, lone)
    rc, _, se = _new(["--out", str(tmp_path / "x"), "--from-export", str(lone)], capsys)
    assert rc == 2 and "no target shares" in se
    rc, _, se = _new(["--out", str(tmp_path / "y"), "--from-export", str(lone), "--mix", "10/20/30/30/10"], capsys)
    assert rc == 0, se
    assert json.loads((tmp_path / "y" / "brief.json").read_text(encoding="utf-8"))["id"] != doc["id"]


def test_stub_export_is_what_the_T2_runner_read():
    """The app input built from a brief equals, in every field the runner reads, the stub T2-core was generated from."""
    ref = json.loads((T2 / "brief" / "brief.json").read_text(encoding="utf-8"))
    stub = N.stub_export(ref)
    old = json.loads((T2 / "stub.json").read_text(encoding="utf-8"))
    b, ob = stub["building"], old["building"]
    assert b["floors"] == ob["floors"] and b["supportPoints"] == ob["supportPoints"]
    assert b["contours"] == [{k: c[k] for k in ("id", "name", "points")} for c in ob["contours"]]
    assert b["cores"] == [{k: c[k] for k in ("id", "name", "type", "points")} for c in ob["cores"]]
    assert stub["types"] == old["types"]
    assert N.runner_shares(ref) == [30.0, 30.0, 10.0, 20.0, 10.0]


def test_content_id_ignores_id_text_and_number_form():
    ref = json.loads((T1 / "brief" / "brief.json").read_text(encoding="utf-8"))
    alt = json.loads(json.dumps(ref))
    alt["id"], alt["description"], alt["grid"]["note"] = "other", "other text", None
    assert ref["mix"]["target_shares_pct"]["1r"] == 10.0 and isinstance(ref["mix"]["target_shares_pct"]["1r"], float)
    alt["mix"]["target_shares_pct"]["1r"] = int(alt["mix"]["target_shares_pct"]["1r"])     # 10.0 written as 10
    assert S.content_id(alt) == S.content_id(ref)
    alt["storeys"] = 4
    assert S.content_id(alt) != S.content_id(ref)


def test_register_show_and_versions(tmp_path, home, capsys):
    proj = tmp_path / "proj"
    rc, _, se = _new(["--out", str(proj), "--outline", "20x12.5", "--storeys", "2", "--mix", "30/30/10/20/10"], capsys)
    assert rc == 0, se
    cid = json.loads((proj / "brief.json").read_text(encoding="utf-8"))["id"]
    # an unregistered brief needs a stable id
    assert cli.main(["brief", "register", str(proj), "--home", str(home)]) == 2
    assert "pass --id" in capsys.readouterr().err
    assert cli.main(["brief", "register", str(proj), "--id", "P20-2S", "--home", str(home), "--json"]) == 0
    r = json.loads(capsys.readouterr().out)
    assert r["status"] == "registered" and r["id"] == "P20-2S" and r["content_id"] == cid
    reg = home / "briefs" / "P20-2S"
    doc = json.loads((reg / "brief.json").read_text(encoding="utf-8"))
    assert doc["id"] == "P20-2S" and doc["version"] == "v1.0" and doc["provenance"]["registered"]["from_content_id"] == cid
    assert S.content_id(doc) == cid
    assert "- v1.0 (" in (reg / "CHANGELOG.md").read_text(encoding="utf-8")
    # idempotent
    assert cli.main(["brief", "register", str(proj), "--id", "P20-2S", "--home", str(home), "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["status"] == "unchanged"
    # show by id (from the home) and by path (no home needed)
    assert cli.main(["brief", "show", "P20-2S", "--home", str(home)]) == 0
    out = capsys.readouterr().out
    assert out.startswith("P20-2S v1.0") and "20 x 12.5 m" in out and "storeys   2" in out
    assert cli.main(["brief", "show", str(proj), "--json"]) == 0
    s = json.loads(capsys.readouterr().out)
    assert s["registered"] is False and s["id"] == cid
    # changed content: same version refused, newer version accepted with a changelog line
    rc, _, se = _new(["--out", str(tmp_path / "proj2"), "--outline", "20x12.5", "--storeys", "3", "--mix", "30/30/10/20/10"], capsys)
    assert rc == 0, se
    assert cli.main(["brief", "register", str(tmp_path / "proj2"), "--id", "P20-2S", "--home", str(home)]) == 2
    assert "newer version" in capsys.readouterr().err
    assert cli.main(["brief", "register", str(tmp_path / "proj2"), "--id", "P20-2S", "--version", "v1.1", "--home", str(home)]) == 0
    assert "updated" in capsys.readouterr().out
    cl = (reg / "CHANGELOG.md").read_text(encoding="utf-8")
    assert "- v1.0 (" in cl and "- v1.1 (" in cl
    assert json.loads((reg / "brief.json").read_text(encoding="utf-8"))["storeys"] == 3


def test_register_never_changes_a_frozen_brief(tmp_path, home, capsys):
    shutil.copytree(config.resolve_home().path / "briefs" / "A40-3S", home / "briefs" / "A40-3S")
    before = {p.name: p.read_bytes() for p in (home / "briefs" / "A40-3S").iterdir()}
    proj = tmp_path / "proj"
    rc, _, se = _new(["--out", str(proj), "--outline", "20x12.5", "--storeys", "2", "--mix", "30/30/10/20/10"], capsys)
    assert rc == 0, se
    assert cli.main(["brief", "register", str(proj), "--id", "A40-3S", "--version", "v2.0", "--home", str(home)]) == 2
    assert "frozen release" in capsys.readouterr().err
    assert {p.name: p.read_bytes() for p in (home / "briefs" / "A40-3S").iterdir()} == before


def test_show_unknown_id_names_the_registered_ones(home, capsys):
    shutil.copytree(T1 / "brief", home / "briefs" / "T1-bar")
    assert cli.main(["brief", "show", "X40", "--home", str(home)]) == 2
    err = capsys.readouterr().err
    assert "no brief 'X40'" in err and "T1-bar" in err


def test_app_status_without_a_clone_is_a_clear_message(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_CLONE_SUBDIVISION_APP", str(tmp_path / "no-clone"))
    st = APP.status()
    assert st["ok"] is False and "STC_CLONE_SUBDIVISION_APP" in st["message"] and "not on this machine" in st["message"]
    with pytest.raises(APP.AppUnavailable, match="not on this machine"):
        APP.run({}, [], tmp_path / "run")


def test_app_status_without_tsx_is_a_clear_message(tmp_path, monkeypatch):
    st0 = APP.status()
    if st0["commit"] is None:
        pytest.skip(f"no app clone at the pinned commit on this machine: {st0['message']}")
    monkeypatch.setenv("STC_TSX", str(tmp_path / "no-tsx" / "tsx.cmd"))
    st = APP.status()
    assert st["ok"] is False and "tsx is not installed" in st["message"] and "STC_TSX" in st["message"]


def test_new_with_app_when_the_app_cannot_run(tmp_path, monkeypatch, capsys):
    """`--app` without a usable app: the brief is written, no subdivisions, exit 3 and the reason."""
    monkeypatch.setenv("STC_CLONE_SUBDIVISION_APP", str(tmp_path / "no-clone"))
    rc, so, se = _new(["--out", str(tmp_path / "b"), "--outline", "20x12.5", "--storeys", "2", "--mix", "30/30/10/20/10", "--app"], capsys)
    assert rc == 3 and "no subdivisions" in se and "not on this machine" in se
    assert (tmp_path / "b" / "brief.json").is_file() and not (tmp_path / "b" / "subdivisions.json").exists()
