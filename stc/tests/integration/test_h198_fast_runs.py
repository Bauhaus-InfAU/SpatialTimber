from stc import config  # rebuild R1
"""H198 (T021, round 4): three fixes of the checks' answers and the fast design run.

1. Overlapping furniture is not a furnished room (`tools.amend_furniture`, H195): the plan of round 3 A4-4r gpt-6.1-terra,
   whose dining group the Furnisher put on the sofa group, is not furnished and fails D1a, naming the room and the pieces.
2. The FAIL line of R3 names the room by the plan's letter and the width in metres, as the criteria line does.
3. The furniture failure names what the room needs (`tools.furniture_words`, the table of furniture sizes).
4. The switches of `stc floorplan design`: `--prompt fast` and `--effort` (`agents.with_effort`), the kept attempts and
   the first valid drawing, and the variants of a round definition (`tools/rounds/runner.py`).

No real agent is called."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc.floorplan import agents as AG
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import run as RN
from stc.floorplan import runfolder as RF
from stc.floorplan import tools as TL

HERE = Path(__file__).resolve().parent
FAKES = HERE / "floorplan_fakes"
H198 = FAKES / "H198"
REPO = HERE.parents[1]
ROUNDS = config.library_root() / "tools" / "rounds"
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"


def cli(*args, timeout=300):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


def sq(x0, y0, x1, y1):
    return {"closed": True, "points": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]}


def step(name, *geo, n=1):
    return {"furnitureName": name, "optionCount": n, "geometry": list(geo) + [{"closed": False, "points": [[0, 0], [9, 9]]}]}


# ------------------------------------------------------------------------------- 1: overlapping furniture ---

def test_overlap_makes_a_room_incomplete_and_a_fallback_without_overlap_a_note():
    rep = {"error": None, "score": 95.0, "complete": True, "rooms": [
        {"char": "a", "type": "Living room", "ok": True, "steps": [["Sofa", 4], ["Dining", 8]], "warnings": ['"Dining": all placements interfere with clearance zones']},
        {"char": "b", "type": "Bathroom", "ok": True, "steps": [["Sink", 2]], "warnings": ['"Sink": all placements interfere with clearance zones']},
        {"char": "c", "type": "Bedroom", "ok": True, "steps": [["Bed", 2], ["Wardrobe", 1]], "warnings": []}]}
    raw = {"rooms": [
        {"steps": [step("Sofa", sq(0, 0, 2, 1)), step("Dining", sq(1, 0.5, 3, 2))]},          # 1 x 0.5 = 0.5 m2 shared
        {"steps": [step("Sink", sq(0, 0, 1, 1))]},
        {"steps": [step("Bed", sq(0, 0, 2, 2)), step("Wardrobe", sq(1.995, 0, 3, 1))]}]}      # 0.005 m2: below the tolerance
    out = TL.amend_furniture(json.loads(json.dumps(rep)), raw)
    a, b, c = out["rooms"]
    assert a["ok"] is False and a["overlaps"] == [{"a": "Sofa", "b": "Dining", "m2": 0.5}]
    assert b["ok"] is True and b["notes"] and "overlaps" not in b
    assert c["ok"] is True and "overlaps" not in c and "notes" not in c
    assert out["complete"] is False
    assert TL.OVERLAP_M2 == 0.01
    # an error report or no answer is left as it is
    assert TL.amend_furniture({"error": "x", "rooms": []}, raw) == {"error": "x", "rooms": []}
    assert TL.amend_furniture(json.loads(json.dumps(rep)), None) == rep


@pytest.fixture(scope="module")
def a4():
    return json.loads((H198 / "A4-4r.brief.json").read_text(encoding="utf-8"))


def _check(brief, name):
    plan = json.loads((H198 / name).read_text(encoding="utf-8"))
    return TL.check_plan(brief, plan, DF.load(DF.master_dir()))


def test_round3_A4_terra_overlap_is_not_furnished(a4):
    c = _check(a4, "A4-4r_terra_overlap.layout.json")
    assert c["rules"]["D1a"] == "fail" and c["target"] is False
    assert c["furniture"]["every_room_complete"] is False
    over = {k: v for k, v in c["furniture"]["rooms"].items() if v.get("overlaps")}     # keyed by the checker's letter
    assert len(over) == 1 and c["letters"].get(next(iter(over)), next(iter(over))) == "l"
    lr = next(iter(over.values()))
    assert lr["complete"] is False and lr["overlaps"][0]["a"] == "Sofa" and lr["overlaps"][0]["b"] == "Dining"
    assert lr["overlaps"][0]["m2"] > TL.OVERLAP_M2
    fl = [f for f in c["failures"] if f.startswith("FAIL D1a Living room")]
    assert len(fl) == 1 and "the Sofa and the Dining overlap by" in fl[0], c["failures"]
    line = next(x for x in c["lines"] if x["id"] == "furniture-quality-threshold")
    assert line["verdict"] == "not met" and "the Sofa and the Dining overlap" in line["why"]
    txt = TL.check_text(c)
    assert "complete False, the Sofa and the Dining overlap by" in txt
    # the leaf read to its end, no longer `None`; D1a 2 again since H211 (H206 to H208, D1a 3: "apartment.furn2.gate_complete False (needs == True)")
    assert "apartment.furn2.complete False (needs == True)" in txt


# ----------------------------------------------------------------------------------- 2 and 3: R3 and furniture ---

def test_round3_A4_opus_r3_names_the_plans_room_in_metres_and_the_wc_its_size(a4):
    c = _check(a4, "A4-4r_opus_narrow.layout.json")
    r3 = [f for f in c["failures"] if f.startswith("FAIL R3")]
    assert len(r3) == 1 and r3[0].endswith("Living room 'l' is 1.8 m wide, below 2.35 m"), r3
    line = next(x for x in c["lines"] if x["id"] == "min-room-width")
    assert "Living room 'l' is 1.8 m wide, below 2.35 m" in line["why"]       # the FAIL line and the criteria line agree
    assert "value 2.88" not in TL.check_text(c) and "needs 3.76" not in TL.check_text(c)
    assert c["letters"] and all(v in "lkthwbcd" for v in c["letters"].values())
    txt = TL.check_text(c)
    assert "rooms: l Living room" in txt and "into room 'h' (Corridor)" in txt
    # the WC lacks its sink: the failure names the piece and the rectangles of the table of furniture sizes
    wc = [f for f in c["failures"] if f.startswith("FAIL D1a WC 'w'")]
    assert len(wc) == 1 and "the Sinc fits nowhere" in wc[0] and "3 x 3 with the door at a corner" in wc[0], c["failures"]


def test_furniture_words_without_a_table_row_invent_no_number():
    m = {"apartment": {"type": "2r", "furn2": {"score": 50, "complete": False}},
         "rooms": [{"char": "a", "type": "Hall", "furn2": {"complete": False, "missing_steps": ["Wardrobe"], "subtype": "Hall"}}]}
    w = TL.furniture_words(m, {"a": "h"})
    assert w == ["Hall 'h': the Wardrobe fits nowhere"]


# --------------------------------------------------------------------------------------- 4: the effort ---

def test_effort_replaces_the_lists_setting_or_follows_the_model(tmp_path):
    rd = tmp_path / "rd"
    rd.mkdir()
    kw = dict(prompt="p", prompt_file=rd / "prompt.md", run_dir=rd, last_message=rd / "l", role="designer")
    rounds = dict(AG.load(ROUNDS / "agents.json")["agents"]["claude-code"], name="claude-code", executable="")
    base = AG.argv(rounds, model="opus", **kw)
    assert base[base.index("--effort") + 1] == "medium"                 # round 3's fixed setting
    low = AG.argv(rounds, model="opus", effort="low", **kw)
    assert low.count("--effort") == 1 and low[low.index("--effort") + 1] == "low" and low.index("--effort") == base.index("--effort")
    assert [a for a in low if a != "low"] == [a for a in base if a != "medium"]
    src = dict(AG.load(config.library_root() / "src" / "stc" / "floorplan" / "agents.json")["agents"]["claude-code"], name="claude-code", executable="")
    plain = AG.argv(src, model="sonnet", **kw)
    assert "--effort" not in plain                                      # the default: nothing changes
    hi = AG.argv(src, model="sonnet", effort="high", **kw)
    i = hi.index("--model")
    assert hi[i:i + 4] == ["--model", "sonnet", "--effort", "high"] and len(hi) == len(plain) + 2
    with pytest.raises(AG.AgentError):
        AG.argv(src, model="sonnet", effort="fastest", **kw)
    cx = dict(AG.load(ROUNDS / "agents.json")["agents"]["codex"], name="codex", executable="")
    c = AG.argv(cx, model="gpt-6.1-terra", effort="low", **kw)
    assert "model_reasoning_effort=low" in c and "model_reasoning_effort=medium" not in c and "model_reasoning_summary=detailed" in c
    with pytest.raises(AG.AgentError):
        AG.check_effort({"name": "x", "argv": []}, "low")


# ----------------------------------------------------------------------------------- 4: the fast prompt ---

@pytest.fixture()
def brief_file(tmp_path):
    p = tmp_path / "C243.brief.json"
    p.write_text(json.dumps(B.from_archive(C243[:12])), encoding="utf-8")
    return p


@pytest.fixture()
def fake_agents(tmp_path):
    ad = {"kind": "command", "label": "fake", "executable": "", "models": [], "default_model": None, "needs_confirmation": False,
          "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", "ok"], "stdin": "closed", "output": "plain"}
    p = tmp_path / "agents.json"
    p.write_text(json.dumps({"format": "floorplan-agents@1", "agents": {"ok": ad}}), encoding="utf-8")
    return p


def test_fast_prompt_folder_and_the_standard_one_unchanged(brief_file, fake_agents, tmp_path):
    outs = {}
    for kind in ("standard", "fast"):
        out = tmp_path / kind
        extra = ("--prompt", "fast") if kind == "fast" else ()
        r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only",
                "--no-archive-lookup", "--no-review", *extra)
        assert r.returncode == 0, r.stderr + r.stdout
        outs[kind] = out / "designer"
    std, fast = outs["standard"], outs["fast"]
    files = DF.load(std / "design")
    brief = json.loads((std / "brief.json").read_text(encoding="utf-8"))
    assert (std / "prompt.md").read_text(encoding="utf-8") == RF.designer_prompt("V1", "new", files, brief, 5, tool_report=True)
    src = RF.floorplan_dir()
    assert (std / "protocol.md").read_bytes() == (src / "protocol.md").read_bytes()
    assert "prompt" not in json.loads((std / "tools" / "settings.json").read_text(encoding="utf-8"))
    p = (fast / "prompt.md").read_text(encoding="utf-8")
    assert "Hand in at the first TARGET" in p and "no picture, no measure, no `tools/report.py`" in p
    assert "`measure` is not a check" in p and "Do not read `design/measures.md`" in p
    assert "measures (report the ones you compute" not in p                 # no measure ids to report
    for f in ("criteria", "goals", "strategies"):                          # the ids come from the same files
        assert ", ".join(DF.label(x) for x in DF.ticked(files, f)) in p
    proto = (fast / "protocol.md").read_text(encoding="utf-8")
    assert RF.REVIEW_SECTION not in proto and "## 5. The design report" in proto and "## 7. What is fixed" in proto
    assert proto == RF.protocol_text((src / "protocol.md").read_text(encoding="utf-8"), "fast")
    assert "Not a check" in (fast / "tools" / "README.md").read_text(encoding="utf-8")
    assert (fast / "design" / "measures.md").is_file()                     # the run still measures the plan with it
    run = json.loads((tmp_path / "fast" / "run.json").read_text(encoding="utf-8"))
    assert run["settings"]["prompt"] == "fast" and run["settings"]["effort"] is None
    # an effort the agent cannot take is refused before anything is written
    r = cli("floorplan", "design", brief_file, "--out", tmp_path / "eff", "--agent", "ok", "--agents", fake_agents, "--prepare-only",
            "--effort", "low")
    assert r.returncode == 2 and "no effort setting" in r.stderr


def test_attempts_kept_and_the_first_valid_drawing(brief_file, fake_agents, tmp_path):
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only", "--no-review")
    assert r.returncode == 0, r.stderr
    d = out / "designer"
    plan = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    (d / "work" / "a.json").write_text(json.dumps(plan), encoding="utf-8")
    for _ in range(2):
        p = subprocess.run([sys.executable, "tools/check.py", "work/a.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
        assert p.returncode == 0, p.stdout + p.stderr
    plan["doors"] = plan["doors"][:-1]
    (d / "work" / "a.json").write_text(json.dumps(plan), encoding="utf-8")         # the agent overwrites its file
    subprocess.run([sys.executable, "tools/check.py", "work/a.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    ck = [json.loads(x) for x in (d / "work" / "checks.jsonl").read_text(encoding="utf-8").splitlines()]
    assert len(ck) == 3 and ck[0]["copy"] == ck[1]["copy"] != ck[2]["copy"] and ck[0]["copy"].startswith("checked/01_")
    assert sorted(x.name for x in (d / "work" / "checked").iterdir()) == [ck[0]["copy"].split("/")[1], ck[2]["copy"].split("/")[1]]
    first = json.loads((d / "work" / ck[0]["copy"]).read_text(encoding="utf-8"))
    assert first["doors"] != plan["doors"]                                    # the first drawing kept as it was checked
    # first_valid: the first entry with valid true and a copy (the verdicts set here by hand: only the third is valid)
    es = [json.loads(x) for x in (d / "work" / "checks.jsonl").read_text(encoding="utf-8").splitlines()]
    for k, x in enumerate(es):
        x["valid"] = x["target"] = k == 2
    e = es[2]
    (d / "work" / "checks.jsonl").write_text("".join(json.dumps(x) + "\n" for x in es), encoding="utf-8")
    fv = RN.first_valid(d, plan)
    assert fv["check"] == 3 and fv["same_as_final"] is True and fv["path"] == d / "work" / e["copy"]
    assert RN.first_valid(d, first)["same_as_final"] is False
    assert RN.first_valid(tmp_path, plan) is None


# ----------------------------------------------------------------------------------- 4: the round variants ---

def _runner_mod():
    import importlib
    sys.path.insert(0, str(ROUNDS))
    try:
        return importlib.import_module("runner")
    finally:
        sys.path.remove(str(ROUNDS))


def test_round4_variants_and_round3_unchanged(tmp_path):
    R = _runner_mod()
    d4 = R.load_round(ROUNDS / "round4.json")
    assert [m["slot"] for m in d4["models"]] == ["opus__fast", "opus__fast-low", "sonnet__fast", "sonnet__fast-low"]
    assert {m["agent"] for m in d4["models"]} == {"claude-code"} and len(R.queue(d4, "claude")) == 40 and R.queue(d4, "codex") == []
    d3 = R.load_round(ROUNDS / "round3.json")
    assert [a["id"] for a in d4["apartments"]] == [a["id"] for a in d3["apartments"]]
    assert [a.get("brief") for a in d4["apartments"]] == [a.get("brief") for a in d3["apartments"]]
    assert d4["switches"] == d3["switches"]
    home = tmp_path
    apt, m = R.queue(d4, "claude")[1]
    cmd = R.command(d4, home, apt, m, R.run_dir(home, "round4", apt, R.slot(m)), Path("b.json"))
    assert cmd[cmd.index("--out") + 1].endswith(str(Path("round4/runs/A1-1r/opus__fast-low")))
    assert cmd[cmd.index("--effort") + 1] == "low" and cmd[cmd.index("--prompt") + 1] == "fast"
    for apt, m in R.queue(d3, "claude") + R.queue(d3, "codex"):     # round 3 runs unchanged: no switch, the model's folder
        c3 = R.command(d3, home, apt, m, R.run_dir(home, "round3", apt, R.slot(m)), Path("b.json"))
        assert "--effort" not in c3 and "--prompt" not in c3 and R.slot(m) == m["model"]
    r = subprocess.run([sys.executable, str(ROUNDS / "runner.py"), str(ROUNDS / "round4.json"), "--dry-run", "--home", str(tmp_path)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    assert r.returncode == 0, r.stderr
    cmds = [ln for ln in r.stdout.splitlines() if " floorplan design " in ln]
    assert len(cmds) == 40 and sum("--effort low" in c for c in cmds) == 20 and all("--prompt fast" in c for c in cmds)
    assert not (tmp_path / "scratch").exists()
    with pytest.raises(SystemExit):
        R.expand([{"model": "x", "agent": "claude-code", "apartments": [], "variants": [{"name": "a"}, {"name": "a"}]}])
