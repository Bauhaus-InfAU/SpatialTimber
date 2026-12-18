from stc import config  # rebuild R1
"""H193 (T021 round 2): the design report filled by the tools, the archive lookup switch, the Claude permissions of a run
folder, the recording of a run, and the round runner (dry run, queue order, resumability, aggregation).

No real agent is called: the runs use the fake agent of `floorplan_fakes/`; the recording is tested on two agent records
of round 1 (`rounds_fixtures/`, shortened, see its README)."""
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc.floorplan import agents as AG
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import recording as RC
from stc.floorplan import report as RP
from stc.floorplan import run as RN
from stc.floorplan import runfolder as RF
from stc.floorplan import tools as TL

HERE = Path(__file__).resolve().parent
FAKES = HERE / "floorplan_fakes"
FIX = HERE / "rounds_fixtures"
OLD = FAKES / "design_old_form"
REPO = HERE.parents[1]
ROUNDS = config.library_root() / "tools" / "rounds"
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"


def cli(*args, timeout=300):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


@pytest.fixture(scope="module")
def c243():
    return B.from_archive(C243[:12])


@pytest.fixture(scope="module")
def valid_plan():
    return json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))


@pytest.fixture()
def brief_file(tmp_path, c243):
    p = tmp_path / "C243.brief.json"
    p.write_text(json.dumps(c243), encoding="utf-8")
    return p


@pytest.fixture()
def fake_agents(tmp_path):
    def ad(behaviour):
        return {"kind": "command", "label": f"fake ({behaviour})", "executable": "", "models": [], "default_model": None,
                "needs_confirmation": False, "argv": ["{python}", str(FAKES / "fake_agent.py"), "{role}", behaviour],
                "stdin": "closed", "output": "plain"}
    doc = {"format": "floorplan-agents@1", "agents": {"ok": ad("ok"), "nothing": ad("nothing")}}
    p = tmp_path / "agents.json"
    p.write_text(json.dumps(doc), encoding="utf-8")
    return p


# ------------------------------------------------------------------------------------------- A1: the report ---

def test_report_items_from_the_check(c243, valid_plan):
    files = DF.load(OLD)
    r = TL.run_measure(c243, valid_plan, files=files)
    comp = TL.compute_measures(c243, valid_plan, r)
    c = TL.check_plan(c243, valid_plan, files, run=r, comp=comp)
    m = TL.measure_plan(c243, valid_plan, files, run=r, comp=comp)
    items = RP.tool_items(c)
    covered = [x for x in c["lines"] if x["covered"] or x["verdict"] == "not applicable"]
    assert items and len(items) == len(covered)
    assert all(it["by"] == "tools" and it["how"] in ("tool", "none") for it in items)
    left = RP.left_to_agent(c, files)
    n_ticked = sum(len(DF.ticked(files, f)) for f in ("criteria", "goals", "strategies"))
    assert len(items) + len(left) == n_ticked          # every ticked line is either the tools' or the agent's
    assert {x["file"] for x in left if x["file"] == "strategies"} == {"strategies"}
    # nothing written by the agent: the tools write their items, the outcome from the check, the measures
    rep = RP.merge(None, c, m, files, brief_id="C243", variant="V1")
    assert rep["format"] == RP.FORMAT and rep["outcome"] == ("plan" if c["valid"] else "best attempt") and rep["outcome_by"] == "tools"
    assert len(rep["filled_by_tool"]) == len(items) and len(rep["left_open"]) == len(left)
    assert rep["measures"] == m["measures"]
    assert RP.merge(rep, c, m, files)["filled_by_tool"] == rep["filled_by_tool"]   # report.py during the run, then the run's own merge
    # the agent's own item for a tool line is kept as written; a judged line without `how` is marked judged (IN30)
    t0 = items[0]
    own = {"outcome": "plan", "concept": "Day zone on the facade.", "message": "Calm.",
           "items": [{"file": t0["file"], "id": t0["id"], "status": "my own", "how": "tool"},
                     {"file": left[0]["file"], "id": left[0]["id"], "status": "met"}]}
    rep2 = RP.merge(own, c, m, files)
    mine = [x for x in rep2["items"] if (x["file"], x["id"]) == (t0["file"], t0["id"])]
    assert mine == [own["items"][0]] and f"{t0['file']}:{t0['id']}" not in rep2["filled_by_tool"]
    j = next(x for x in rep2["items"] if (x["file"], x["id"]) == (left[0]["file"], left[0]["id"]))
    assert (j.get("how") == "judgement") == (left[0]["file"] != "strategies")
    assert len(rep2["left_open"]) == len(left) - 1 and rep2["outcome"] == "plan" and "outcome_by" not in rep2


def test_report_command_in_a_run_folder(brief_file, fake_agents, tmp_path, valid_plan):
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only",
            "--design", OLD, "--no-archive-lookup")
    assert r.returncode == 0, r.stderr + r.stdout
    d = out / "designer"
    (d / "plans" / "V1.layout.json").write_text(json.dumps(valid_plan), encoding="utf-8")
    (d / "plans" / "V1.design.json").write_text(json.dumps({"outcome": "plan", "concept": "C.", "message": "M."}), encoding="utf-8")
    p = subprocess.run([sys.executable, "tools/report.py", "plans/V1.layout.json"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert p.returncode == 0, p.stdout + p.stderr
    assert "written by the tools" in p.stdout and "still to write by you" in p.stdout
    rep = json.loads((d / "plans" / "V1.design.json").read_text(encoding="utf-8"))
    assert rep["concept"] == "C." and rep["message"] == "M." and rep["filled_by_tool"] and rep["left_open"]
    calls = RC.tool_calls(d)            # the wrapper's own record (B)
    assert [c["tool"] for c in calls] == ["report"] and calls[0]["exit"] == 0 and calls[0]["seconds"] > 0
    assert calls[0]["args"] == ["plans/V1.layout.json"] and calls[0]["start"][:4].isdigit()


# --------------------------------------------------------------------------------- A2: archive lookup switch ---

def test_archive_lookup_switch(brief_file, fake_agents, tmp_path):
    names = {}
    for flag in ((), ("--no-archive-lookup",)):
        out = tmp_path / ("off" if flag else "on")
        r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only", *flag)
        assert r.returncode == 0, r.stderr + r.stdout
        d = out / "designer"
        names[bool(flag)] = sorted(p.name for p in (d / "tools").glob("*.py"))
        readme = (d / "tools" / "README.md").read_text(encoding="utf-8")
        prompt = (d / "prompt.md").read_text(encoding="utf-8")
        allow = json.loads((d / "tools" / RF.CLAUDE_SETTINGS).read_text(encoding="utf-8"))["permissions"]["allow"]
        st = json.loads((d / "tools" / "settings.json").read_text(encoding="utf-8"))
        run = json.loads((out / "run.json").read_text(encoding="utf-8"))
        if flag:
            assert "similar" not in readme and "reuse" not in readme and "similar" not in prompt and "reuse.py" not in prompt
            assert not any("similar" in a or "reuse" in a for a in allow)
            assert st["archive_lookup"] is False and run["settings"]["archive_lookup"] is False
        else:
            assert "tools/similar.py" in readme and "tools/reuse.py" in readme and st["archive_lookup"] is True
            assert "Bash(python tools/reuse.py:*)" in allow
    assert names[False] == ["board.py", "cells.py", "check.py", "measure.py", "picture.py", "report.py", "reuse.py", "similar.py"]
    assert names[True] == ["board.py", "cells.py", "check.py", "measure.py", "picture.py", "report.py"]


# ------------------------------------------------------------------------------- A3: the Claude permissions ---

def test_claude_settings_of_a_run_folder(tmp_path):
    tools = RF.folder_tools("designer", archive_lookup=False)
    s = RF.claude_settings(tools)
    allow = s["permissions"]["allow"]
    assert allow[:5] == ["Read", "Write", "Edit", "Glob", "Grep"]
    assert set(allow[5:]) == {f"Bash(python tools/{t}.py{a})" for t in tools for a in ("", ":*")}
    assert not any(a.startswith("Bash(") and "tools/" not in a for a in allow)     # no shell beyond the folder's tools
    from stc.floorplan import toolseal as TS
    assert s["permissions"]["deny"] == ["WebFetch", "WebSearch"] + TS.DENY_BASH and "Bash(sed:*)" in TS.DENY_BASH
    assert "hooks" not in s                          # no seal named: no check (the folder's writer names it)
    h = RF.claude_settings(tools, tmp_path / "x.seal.json")["hooks"]["PreToolUse"][0]
    assert h["matcher"] == TS.HOOKED and "toolseal.py" in h["hooks"][0]["command"] and "x.seal.json" in h["hooks"][0]["command"]
    ad = {"name": "c", "executable": "", "argv": ["x", "{model}"], "settings_file": "tools/claude-settings.json"}
    rd = tmp_path / "rd"
    (rd / "tools").mkdir(parents=True)
    a = AG.argv(ad, model="m", prompt="p", prompt_file=rd / "prompt.md", run_dir=rd, last_message=rd / "l", role="designer")
    assert "--settings" not in a                     # no file, no flag (a studio job folder has none)
    (rd / "tools" / "claude-settings.json").write_text("{}", encoding="utf-8")
    a = AG.argv(ad, model="m", prompt="p", prompt_file=rd / "prompt.md", run_dir=rd, last_message=rd / "l", role="designer")
    assert a[-2:] == ["--settings", str((rd / "tools" / "claude-settings.json").resolve())]
    for f in (config.library_root() / "src" / "stc" / "floorplan" / "agents.json", ROUNDS / "agents.json"):
        c = AG.load(f)["agents"]["claude-code"]
        assert c["settings_file"] == "tools/claude-settings.json" and "Bash(python tools/cells.py:*)" in c["allowed_tools"]
    cx = AG.load(ROUNDS / "agents.json")["agents"]["codex"]["argv"]
    assert "model_reasoning_summary=detailed" in cx and cx[cx.index("--approve-for-me"):] == [
        "--approve-for-me", "--skip-git-repo-check", "-C", "{run_dir}", "-o", "{last_message}", "{prompt}"]


# -------------------------------------------------------------------------------------- B: the recording ---

def test_recording_of_a_whole_run(brief_file, fake_agents, tmp_path):
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--design", OLD,
            "--no-review", "--no-archive-lookup")
    assert r.returncode in (0, 1), r.stderr + r.stdout
    st = RN.read_status(out)
    assert st["state"] == "done", st
    ph = st["phases"]
    for k in ("started", "first_drawing", "first_check", "report_started", "finished"):
        assert k in ph and ph[k]["s"] >= 0 and ph[k]["at"][:4].isdigit(), (k, ph)
    assert ph["started"]["s"] == 0 and ph["first_drawing"]["s"] <= ph["first_check"]["s"] + 1 <= ph["finished"]["s"] + 1
    run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    step = run["steps"]["designer"]
    assert step["calls"]["tool"] >= 2 and step["calls"]["tool_seconds"] > 0 and "recording_error" not in step
    assert (out / "logs" / "designer.calls.jsonl").is_file()
    tc = RC.tool_calls(out / "designer")
    assert {c["tool"] for c in tc} >= {"check", "picture"} and all(isinstance(c["exit"], int) for c in tc)
    ck = [json.loads(x) for x in (out / "designer" / "work" / "checks.jsonl").read_text(encoding="utf-8").splitlines()]
    assert all("at" in c and c["seconds"] > 0 for c in ck)
    rep = json.loads((out / "result" / "V1.design.json").read_text(encoding="utf-8"))
    assert "filled_by_tool" in rep and "left_open" in rep
    assert st["summary"]["report_items"] == len(rep["items"]) and st["summary"]["report_items_by_tool"] == len(rep["filled_by_tool"])
    raw = (out / "result" / "V1.design.json").read_bytes()
    assert not raw.startswith(b"\xef\xbb\xbf") and b"\r\n" not in raw
    raw.decode("utf-8")


def test_recording_claude_stream_of_round_1():
    log = FIX / "claude_A1-1r_sonnet.designer.log"
    calls = RC.claude_calls(log)
    # H190 counted 3 refused calls in this run, and this token split from its result event
    assert len(calls) == 22 and sum(c["denied"] for c in calls) == 3
    assert all(c["start"] and c["end"] and c["seconds"] >= 0 for c in calls)
    t = RC.claude_tokens(log)
    assert (t["in"], t["cached"], t["out"], t["total"]) == (34, 455555, 11460, 513164) and t["reasoning"] is None
    m = RC.claude_meters(log)
    assert m["seven_day_first_pct"] == 10.0 and m["rejected"] is False


def test_recording_codex_rollout_of_round_1(tmp_path):
    src = FIX / "codex_A1-1r_gpt-6.1-terra.rollout.jsonl"
    u = RC.codex_usage(src)
    # H190: in 335146, cached 290304, out 2542, reasoning 298, total 337688; a team plan has no credits and is no stop
    assert u["tokens"]["in"] == 335146 and u["tokens"]["cached"] == 290304 and u["tokens"]["out"] == 2542
    assert u["tokens"]["reasoning"] == 298 and u["tokens"]["total"] == 337688
    assert u["five_hour_first_pct"] == 16.0 and u["no_credits"] is True and u["limit_reached"] is None
    calls = RC.codex_calls(src)
    assert len(calls) == 9 and all(c["seconds"] is not None for c in calls)
    assert RC.reasoning_summaries(src) == []          # round 1 had no summaries switched on
    # the rollout is found by its working folder under a Codex home (no Codex call)
    rd = tmp_path / "run" / "designer"
    rd.mkdir(parents=True)
    home = tmp_path / "codexhome"
    day = home / "sessions" / "2026" / "11" / "22"
    day.mkdir(parents=True)
    lines = src.read_text(encoding="utf-8").splitlines()
    first = json.loads(lines[0])
    first["payload"]["cwd"] = str(rd)
    (day / "rollout-x.jsonl").write_text("\n".join([json.dumps(first)] + lines[1:]) + "\n", encoding="utf-8")
    assert RC.codex_rollout(rd, t0=0, home=home) == day / "rollout-x.jsonl"
    assert RC.codex_rollout(tmp_path / "other", t0=0, home=home) is None
    # a summary in the form Codex writes it with model_reasoning_summary on
    with open(day / "rollout-x.jsonl", "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"timestamp": "2026-11-22T08:40:00Z", "type": "response_item",
                             "payload": {"type": "reasoning", "summary": [{"type": "summary_text", "text": "Kitchen on the facade."}]}}) + "\n")
    assert RC.reasoning_summaries(day / "rollout-x.jsonl") == [{"at": "2026-11-22T08:40:00Z", "text": "Kitchen on the facade."}]


# ------------------------------------------------------------------------------------- C: the round runner ---

def _runner(*args, cwd=None):
    return subprocess.run([sys.executable, str(ROUNDS / "runner.py"), *map(str, args)], capture_output=True, text=True,
                          encoding="utf-8", errors="replace", cwd=cwd)


def test_round2_definition_and_dry_run(tmp_path):
    d = json.loads((ROUNDS / "round2.json").read_text(encoding="utf-8"))
    ids = [a["id"] for a in d["apartments"]]
    assert ids == ["A1-1r", "A2-2r", "A3-3r", "A4-4r", "A5-5r", "N1-1r", "N2-2r", "N3-3r", "N4-4r", "N5-5r"]
    per = {m["model"]: m["apartments"] for m in d["models"]}
    assert per["gpt-6-astra"] == ["A1-1r", "A3-3r"] and per["haiku"] == ids[:5] and per["gpt-6-luna"] == ids[:5]
    assert per["opus"] == per["sonnet"] == per["gpt-6.1-sol"] == per["gpt-6.1-terra"] == ids
    assert d["switches"]["archive_lookup"] is False and d["switches"]["no_review"] is True
    r = _runner(ROUNDS / "round2.json", "--dry-run", "--home", tmp_path)
    assert r.returncode == 0, r.stderr
    cmds = [ln for ln in r.stdout.splitlines() if " floorplan design " in ln]
    assert len(cmds) == 52 and sum("--confirm" in c for c in cmds) == 27 and sum("--agent claude-code" in c for c in cmds) == 25
    assert all("--no-review" in c and "--no-archive-lookup" in c for c in cmds)
    assert not (tmp_path / "scratch").exists()                     # a dry run writes nothing
    claude = [c for c in cmds if "--agent claude-code" in c]
    assert claude[0].split("--out ")[1].split()[0].endswith(str(Path("round2/runs/A1-1r/opus")))
    only = _runner(ROUNDS / "round2.json", "--dry-run", "--home", tmp_path, "--only-provider", "claude")
    assert sum(" floorplan design " in ln for ln in only.stdout.splitlines()) == 25


def _mini_round(tmp_path, fake_agents, brief_file):
    rd = {"format": "stc-design-round@1", "round": "rtest", "agents_file": str(fake_agents), "design_dir": str(OLD),
          "switches": {"timeout_min": 5, "run_timeout_min": 10},
          "apartments": [{"id": "C243", "type": json.loads(brief_file.read_text(encoding="utf-8"))["apartment_type"], "brief": str(brief_file)}],
          "models": [{"model": "m1", "agent": "ok", "label": "Fake OK", "apartments": ["C243"]},
                     {"model": "m2", "agent": "nothing", "label": "Fake nothing", "apartments": ["C243"]}]}
    p = tmp_path / "rtest.json"
    p.write_text(json.dumps(rd), encoding="utf-8")
    return p


def test_runner_queue_resume_and_aggregate(tmp_path, fake_agents, brief_file, c243):
    import importlib
    sys.path.insert(0, str(ROUNDS))
    try:
        runner = importlib.import_module("runner")
        aggregate = importlib.import_module("aggregate")
    finally:
        sys.path.remove(str(ROUNDS))
    defn = runner.load_round(_mini_round(tmp_path, fake_agents, brief_file))
    assert runner.PROVIDER.get("ok", "ok") == "ok"
    home = tmp_path / "home"
    home.mkdir()
    bp = {"C243": brief_file}
    q = [(a, m["model"]) for a, m in runner.queue(defn, "ok")]
    assert q == [("C243", "m1")]
    log = runner.Log(home / "round.log")
    res = runner.run_queue(defn, home, "ok", bp, log, dry=False)
    out = runner.run_dir(home, "rtest", "C243", "m1")
    assert res["ran"] == ["C243 m1"] and res["stopped"] is None and RN.read_status(out)["state"] == "done"
    again = runner.run_queue(defn, home, "ok", bp, log, dry=False)      # resumable: a finished run is not repeated
    assert again["ran"] == [] and again["done_before"] == ["C243 m1"]
    res2 = runner.run_queue(defn, home, "nothing", bp, log, dry=False)
    assert res2["ran"] == ["C243 m2"] and RN.read_status(runner.run_dir(home, "rtest", "C243", "m2"))["state"] == "failed"
    agg = aggregate.aggregate(defn, home, log=lambda s: None)
    r1 = next(r for r in agg["results"] if r["model"] == "m1")
    assert r1["state"] == "done" and r1["valid"] is not None and r1["furniture_score"] is not None and r1["picture"]
    assert Path(r1["picture"]).is_file() and r1["programme_rooms"] == int(c243["apartment_type"][0]) and r1["report_items_by_tool"] is not None
    r2 = next(r for r in agg["results"] if r["model"] == "m2")
    assert r2["state"] == "failed" and r2["plan"] is False
    p1 = next(p for p in agg["process"] if p["model"] == "m1")
    assert p1["total_min"] is not None and p1["checks"] >= 1 and p1["tool_record"]["calls"] >= 2
    assert p1["phase_marks"]["first_check"]["s"] >= 0
    page = json.loads((home / "scratch" / "rounds" / "page_data.json").read_text(encoding="utf-8"))
    assert page["rounds"] == ["rtest"] and len(page["runs"]) == 2
    s = page["summary"][0]
    assert s["round"] == "rtest" and s["n"] == 1 and s["valid"] in (0, 1)


def test_page_data_round_1_marks_what_it_did_not_record(tmp_path):
    import importlib
    sys.path.insert(0, str(ROUNDS))
    try:
        aggregate = importlib.import_module("aggregate")
    finally:
        sys.path.remove(str(ROUNDS))
    h179 = tmp_path / "scratch" / "H179"
    h179.mkdir(parents=True)
    (h179 / "results.json").write_text(json.dumps({"models": {"sonnet": {"provider": "Claude", "label": "Claude Sonnet"}}, "apartments": [
        {"id": "A1-1r", "type": "1r", "runs": {"sonnet": {"status": "done", "valid": True, "target": True, "furniture_score": 100.0,
                                                          "dark_area_m2": 11.6, "hall_share": 0.0, "failed_lines": [],
                                                          "rooms": {"a": "Studio", "b": "Open kitchen", "c": "Bathroom"}}}}]}), encoding="utf-8")
    (tmp_path / "scratch" / "H190").mkdir(parents=True)
    (tmp_path / "scratch" / "H190" / "process.json").write_text(json.dumps([
        {"apartment": "A1-1r", "model": "sonnet", "total_min": 1.44, "drawings": 2, "calls_denied": 3, "tokens_in": 34,
         "tokens_cached": 455555, "tokens_out": 11460, "tokens_total": 513164, "before_first_drawing_s": 31.0, "between_attempts_s": 15.3,
         "report_and_finish_s": 27.8, "tool_wait_union_s": 9.6, "outside_stream_s": 2.7, "checks_jsonl": [{"valid": False, "failed": ["F60", "D1a"]}],
         "tool_seconds": {"check": 3.0}, "own_scripts": 0, "report_items": 39}]), encoding="utf-8")
    page = aggregate.page_data(tmp_path)
    r = page["runs"][0]
    assert r["round"] == "round1" and r["total_min"] == 1.44 and r["first_check_passed"] is False and r["first_check_failed_on"] == ["F60", "D1a"]
    assert r["phase_marks"] == "not recorded" and r["report_items_by_tool"] == "not recorded" and r["tokens"]["reasoning"] == "not recorded"
    assert r["refused_calls"] == 3 and r["rooms_match_programme"] is True
    assert page["summary"] == [{"round": "round1", "model": "sonnet", "label": "Claude Sonnet", "n": 1, "valid": 1, "median_minutes": 1.44,
                                "median_furniture_score": 100.0, "median_dark_area_m2": 11.6, "median_hall_share": 0.0}]


# ------------------------------------------------------------------------- A4: where the furniture fits ---

def test_cells_names_where_the_furniture_fits(monkeypatch):
    from stc.floorplan import cells as CE
    table = {"format": "stc-furniture-sizes@1", "max_side": 10, "sizes": {"3r": {
        "Bedroom": {"corner": {"smallest": [[5, 6], [4, 8]], "stable": {"5x6": True, "4x8": True}},
                    "middle": {"smallest": [[6, 6]], "stable": {"6x6": False}}},
        "WC": {"corner": {"smallest": [], "stable": {}}, "middle": {"smallest": [], "stable": {}}}}}}
    from stc.floorplan import tools as TL      # H206: the table cached for the set in force (before: "doc", pinned's)
    monkeypatch.setitem(CE._FURNITURE, "doc" if TL.furniture_set_in_use() == "pinned" else f"doc:{TL.furniture_set_in_use()}", table)
    t, row = CE.furniture_text("Bedroom", 3)
    assert "5 x 6 or 4 x 8 with the door at a corner" in t and "6 x 6 with the door in the middle" in t and "fail again" in t
    assert "no rectangle of up to 10 x 10" in CE.furniture_text("WC", 3)[0]
    assert CE.furniture_text("Kitchen", 3) == (None, None)
    ans = CE.answer("bedroom", apt="3r")
    assert "furniture: every piece placed from 5 x 6 or 4 x 8" in ans["lines"][0]
    assert ans["items"][0]["furniture"] == {"corner": [[5, 6], [4, 8]], "middle": [[6, 6]]}
    monkeypatch.setitem(CE._FURNITURE, "doc" if TL.furniture_set_in_use() == "pinned" else f"doc:{TL.furniture_set_in_use()}", None)
    assert "furniture" not in CE.answer("bedroom", apt="3r")["lines"][0]


def test_furniture_sizes_table_is_the_scripts_output():
    """The table in the package is what tools/furniture_sizes.py wrote (format, how, every apartment and room type)."""
    p = config.library_root() / "src" / "stc" / "floorplan" / "furniture_sizes.json"
    doc = json.loads(p.read_text(encoding="utf-8"))
    assert doc["format"] == "stc-furniture-sizes@1" and doc["made_by"] == "tools/furniture_sizes.py"
    assert sorted(doc["sizes"]) == ["1r", "2r", "3r", "4r", "5r"]
    for apt, rows in doc["sizes"].items():
        assert set(rows) == {"Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC"}
        for rt, row in rows.items():
            for door in ("corner", "middle"):
                fit = {tuple(r) for r in row[door]["fitting"]}
                assert all(tuple(r) in fit for r in row[door]["smallest"])


# --------------------------------------------------------- the tools of a run folder are sealed (2026-12-18) ---

def test_a_run_folder_seals_its_tools_and_its_wrappers_stay_inside(brief_file, fake_agents, tmp_path):
    """The folder's writer makes the tools read-only, puts their sha256 beside the folder and names the check in the
    agent's settings; a tool's wrapper refuses an argument that names a place outside the folder and still runs with
    one inside."""
    import stat
    from stc.floorplan import toolseal as TS
    out = tmp_path / "run"
    r = cli("floorplan", "design", brief_file, "--out", out, "--agent", "ok", "--agents", fake_agents, "--prepare-only",
            "--design", OLD, "--no-archive-lookup")
    assert r.returncode == 0, r.stderr + r.stdout
    d = out / "designer"
    seal = RF.seal_file(d)
    assert seal == out / "designer.seal.json" and seal.is_file()
    doc = TS.load(seal)
    assert set(doc["files"]) == {"tools/" + f.name for f in (d / "tools").iterdir()} and "tools/board.py" in doc["files"]
    assert TS.changed(doc) == []
    for f in (d / "tools").iterdir():
        assert not (f.stat().st_mode & stat.S_IWRITE), f.name
    s = json.loads((d / "tools" / RF.CLAUDE_SETTINGS).read_text(encoding="utf-8"))
    assert "Bash(sed:*)" in s["permissions"]["deny"] and str(seal).replace("\\", "/") in s["hooks"]["PreToolUse"][0]["hooks"][0]["command"]
    assert TS.decide({"tool_name": "Write", "tool_input": {"file_path": "tools/board.py"}}, doc)
    assert TS.decide({"tool_name": "Bash", "tool_input": {"command": "python tools/board.py"}}, doc) is None
    p = subprocess.run([sys.executable, "tools/board.py", "--png", "../outside.png"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert p.returncode == 2 and p.stdout.startswith("REFUSED: ") and not (out / "outside.png").exists(), p.stdout + p.stderr
    p = subprocess.run([sys.executable, "tools/board.py", "--run", str(tmp_path)], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert p.returncode == 2 and p.stdout.startswith("REFUSED: "), p.stdout + p.stderr
    p = subprocess.run([sys.executable, "tools/board.py", "--png", "work/board.png"], cwd=d, capture_output=True, text=True, encoding="utf-8")
    assert p.returncode == 0 and (d / "work" / "board.png").is_file(), p.stdout + p.stderr
    assert TS.changed(TS.load(seal)) == []                  # the tools' own record (tools/calls.jsonl) is no change
