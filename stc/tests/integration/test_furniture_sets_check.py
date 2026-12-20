"""Furniture sets through the commands (H204): `stc floorplan check --furniture-set`, a run folder's settings, the
archive judge and the screen. The plan r0003_q1 (H202, the 1-room apartment r0003 with a 3 x 4 bathroom) fails the
furniture gate with the pinned set (the washbasin finds no place) and complies with loose-a (H203 proposal 1) and with the set in
force, furnisher-8b81e91 (the bathtub 1.60 m fallback it has from furnisher-8130eaf, in force since H206)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.archive import refill as RF
from stc.archive import screen as SC
from stc.cli import main
from stc.evals.measures import furn as FN
from stc.evals.measures import furnsets as FS
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import runfolder as RFD

FX = Path(__file__).resolve().parent / "floorplan_fakes" / "H204"
BRIEF = FX / "r0003-1r.brief.json"
PLAN = FX / "r0003_q1.layout.json"
# H211 (IN48, IN49): the line furniture-dining-table-exception left the master again, the id is the one of before H206 (with it: fcccf5a2..);
# the set in force is furnisher-8b81e91 (before: furnisher-8130eaf, before that pinned), so a check without the switch names it
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"
IN_FORCE = "furnisher-8b81e91"


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    try:
        FN.engine()
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no pinned Furnisher on this machine: {e}")
    monkeypatch.delenv(FS.ENV, raising=False)
    monkeypatch.setattr(FS, "_process", [None])


def _check(capsys, *extra) -> dict:
    code = main(["floorplan", "check", "--brief", str(BRIEF), str(PLAN), "--json", *extra])
    out = capsys.readouterr().out
    assert code == 0, out
    FS.set_process(None)
    return json.loads(out)


def test_check_with_and_without_the_switch(capsys):
    now = _check(capsys)
    assert now["ruleset"] == f"{MASTER_ID}@{IN_FORCE}" and now["valid"] is True and now["target"] is True     # H206; before: pinned, target False
    assert [x["fallback"]["id"] for x in now["furniture"]["rooms"].values() if x.get("fallback")] == ["bathtub-160"]
    pin = _check(capsys, "--furniture-set", "pinned")
    assert pin["ruleset"] == MASTER_ID and pin["valid"] is True and pin["target"] is False
    assert pin["rules"]["D1a"] == "fail"
    a = _check(capsys, "--furniture-set", "loose-a")
    assert a["ruleset"] == f"{MASTER_ID}@loose-a" and a["target"] is True and a["rules"]["D1a"] == "pass"
    again = _check(capsys, "--furniture-set", IN_FORCE)
    assert again == now                                   # the set in force is the answer without the switch
    with pytest.raises(FS.FurnitureSetError):
        main(["floorplan", "check", "--brief", str(BRIEF), str(PLAN), "--json", "--furniture-set", "nope"])


def test_the_archive_judge_and_the_screen_per_set():
    files = DF.load(DF.master_dir())
    b = B.load(BRIEF)
    lay = json.loads(PLAN.read_text(encoding="utf-8"))
    plan = {k: lay[k] for k in ("grid", "legend", "doors", "open", "walls") if lay.get(k)}
    r0, _, _ = RF.judge(b, plan, files, furniture_set="pinned")
    rn, _, _ = RF.judge(b, plan, files)
    assert rn["outcome"] == "complies" and rn["ruleset"] == f"{MASTER_ID}@{IN_FORCE}"     # H206: the set in force
    ra, _, _ = RF.judge(b, plan, files, furniture_set="loose-a")
    assert r0["outcome"] == "fails" and r0["rules_failed"] == ["D1a"] and r0["ruleset"] == MASTER_ID
    assert ra["outcome"] == "complies" and ra["ruleset"] == f"{MASTER_ID}@loose-a"
    with FS.use("loose-a"):
        rb, _, _ = RF.judge(b, plan, files)
    assert rb["outcome"] == "complies"
    s0, sa = SC.screen(b, files, furniture_set="pinned"), SC.screen(b, files, furniture_set="loose-a")
    assert "furniture_set" not in s0 and sa["furniture_set"] == "loose-a" and sa["ruleset"].endswith("@loose-a")


def test_a_run_folder_carries_the_set(tmp_path):
    b = B.load(BRIEF)
    base = {"max_checks": 5, "tool_timeout_s": 90}
    RFD.write(tmp_path / "p", role="designer", brief=b, design_dir=DF.master_dir(), variant="V1", mode="new", settings=base)
    RFD.write(tmp_path / "l", role="designer", brief=b, design_dir=DF.master_dir(), variant="V1", mode="new",
              settings=dict(base, furniture_set="loose-b"))
    sp = json.loads((tmp_path / "p" / "tools" / "settings.json").read_text(encoding="utf-8"))
    sl = json.loads((tmp_path / "l" / "tools" / "settings.json").read_text(encoding="utf-8"))
    assert "furniture_set" not in sp and sl["furniture_set"] == "loose-b"
    from stc import cli as C

    class A:
        furniture_set = None
        run = str(tmp_path / "l")
    C._furniture_set_switch(A)
    assert FS.current() == "loose-b"
    FS.set_process(None)
    A.run = str(tmp_path / "p")
    C._furniture_set_switch(A)
    assert FS.current() is None


def test_the_set_of_8a08d0f_through_the_command_and_the_judge(capsys):
    """H212: furnisher-8a08d0f (not in force) through `--furniture-set`, the archive judge and the screen: its rule set id
    names it, the furniture block says the Furnisher judged, and the plan complies as under the set in force (its
    bathroom keeps the bathtub 1.60 m fallback)."""
    new = "furnisher-8a08d0f"
    c = _check(capsys, "--furniture-set", new)
    assert c["ruleset"] == f"{MASTER_ID}@{new}" and c["valid"] is True and c["target"] is True
    assert c["furniture"]["verdict"] == "furnisher"
    assert [x["fallback"]["id"] for x in c["furniture"]["rooms"].values() if x.get("fallback")] == ["bathtub-160"]
    assert "verdict" not in _check(capsys)["furniture"]          # the set in force: the Composer computes
    files = DF.load(DF.master_dir())
    b = B.load(BRIEF)
    lay = json.loads(PLAN.read_text(encoding="utf-8"))
    plan = {k: lay[k] for k in ("grid", "legend", "doors", "open", "walls") if lay.get(k)}
    r, _, _ = RF.judge(b, plan, files, furniture_set=new)
    assert r["outcome"] == "complies" and r["ruleset"] == f"{MASTER_ID}@{new}" and r["furniture"]["verdict"] == "furnisher"
    s = SC.screen(b, files, furniture_set=new)
    assert s["furniture_set"] == new and s["ruleset"].endswith(f"@{new}")
