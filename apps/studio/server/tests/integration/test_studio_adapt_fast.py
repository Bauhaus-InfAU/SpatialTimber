"""The fast adapt task (`stc_studio/adaptfast.py`): a design job of one apartment that starts from a design gets its
whole task in the agent's first message (the architect's words, the plan, its check, the board, the ticked lines, three
worked examples), the agent tries its drawings in one call and hands one in, and the studio writes the job report, the
attempts' words and the design report from the tools' results, saying plainly what no tool judged.

Only fake agents are used: the job tests' fake for the design the task starts from, `fake_adapt_agent.py` for the
adapt task. The project is laid out from option 0 of the T2-core test building's export in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import adaptfast as AF
from stc_studio import agentset as AS
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path
APT = "F2-02"
FAKE = Path(__file__).with_name("studio_fakes") / "fake_adapt_agent.py"


def adapt_agents(folder: Path, fast_adapt=True) -> Path:
    """The job tests' agent list with `claude-code` as the fake adapt agent, flagged for the fast adapt task."""
    f = JP.write_agents(folder)
    doc = json.loads(f.read_text(encoding="utf-8"))
    cc = doc["agents"]["claude-code"]
    cc["argv"] = [str(FAKE) if x == str(JP.FAKE) else x for x in cc["argv"]]
    if fast_adapt:
        cc["fast_adapt"] = True
    out = Path(folder) / "adapt_agents.json"
    out.write_text(json.dumps(doc), encoding="utf-8")
    return out


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def ok(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data)
    assert st == 200, r
    return r


@pytest.fixture
def env(tmp_path, monkeypatch):
    """A project whose F2-02 has an accepted design (the job tests' fake plan); then the agent list of the adapt fake."""
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "starts.jsonl"))
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", JP.t2core())
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[APT], instructions="Draw it."))
    assert probs == [], probs
    j1 = J.add_proposal(p, d, 1)
    ok("job_confirm", {"folder": str(p), "job": j1})
    assert R.run_job(J.job_dir(p, j1))["state"] == "done"
    ok("accept", {"folder": str(p), "proposals": [f"{j1}/{APT}/A"]})
    (tmp_path / "starts.jsonl").unlink(missing_ok=True)
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(adapt_agents(tmp_path)))
    yield p
    q.close()


def propose(p, instructions: str, turn: int = 2, **kw) -> str:
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[{"id": APT, "start": "accepted"}],
                                                  summary="The architect wants a hall.", instructions=instructions, **kw))
    assert probs == [], probs
    return J.add_proposal(p, d, turn)


def adapt(p, instructions: str, state: str = "done", **kw):
    jid = propose(p, instructions, **kw)
    ok("job_confirm", {"folder": str(p), "job": jid})
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == state, st
    return jid, J.job_dir(p, jid)


def starts(p) -> list[dict]:
    f = p.parent / "starts.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


def load(f: Path):
    return json.loads(f.read_text(encoding="utf-8"))


def test_whole_task_in_the_first_message_and_the_studio_writes_the_report(env):
    p = env
    jid, d = adapt(p, 'The architect\'s words: "Give it a hall at the entrance."')
    job = load(d / "job.json")
    assert job["adapt_fast"] == {"limit_min": 4.0, "repair_rounds": 1, "max_checks": 9, "prompt": "adapt_fast"}
    assert job["limits"]["max_checks"] == 9 and "fast" not in job
    # the agent's first message is the whole task: the words, the plan, its check, the board, the lines, the examples
    (st,) = starts(p)
    msg = st["prompt"]
    assert msg == (d / "agent" / "prompt.md").read_text(encoding="utf-8") and len(msg) <= AF.INLINE_MAX
    assert f"# Task: adapt the plan of apartment {APT}" in msg and "{{" not in msg
    assert 'The architect\'s words: "Give it a hall at the entrance."' in msg and "The architect wants a hall." in msg
    base = load(d / "agent" / "apts" / APT / "existing" / "J1-A.layout.json")
    for row in base["grid"]:
        assert f'"{row}"' in msg
    assert '"source"' not in msg                                   # the stored provenance is left out
    assert "## Its check as it is" in msg and "Not valid:" in msg  # the job tests' two-room plan fails the check
    assert "Door wall (d on the board)" in msg and "Minimum widths (grids)" in msg
    assert "(min-room-width)" in msg and "(furniture-quality-threshold)" in msg and "Strategies:" in msg
    for head in ('### Example 1: "Add a loggia', '### Example 2: "Make the lower children\'s room one cell wider."', "### Example 3: \"Align the wall"):
        assert head in msg
    assert f"python tools/try.py {APT} attempts/{APT}/1.layout.json attempts/{APT}/2.layout.json" in msg
    assert "At most 9 different drawings" in msg and "about 4 minutes" in msg and job["limits"]["agent_min"] == 4.0
    assert "One tool command per call".lower() in msg.lower() and "no `cd`" in msg and "no `tools/report.py`" in msg
    # the plan handed in is measured by the runner as any plan
    res = d / "result"
    chk = load(res / "plans" / APT / "A.check.json")
    assert chk["valid"] is True and chk["target"] is True
    assert (res / "plans" / APT / "A.png").is_file() and (res / "plans" / APT / "A.values.json").is_file()
    run = load(d / "run.json")
    assert run["adapt_fast"]["handed_in"] == "agent" and run["problems"] == [], run["problems"]
    assert run["adapt_fast"][f"{APT}/A"]["valid"] is True
    # the job report is the studio's, from the try tool's results and the agent's two sentences
    rep = load(res / "report.json")
    assert rep["written_by"] == AF.BY and rep["format"] == R.REPORT_FORMAT and rep["job"] == jid
    assert rep["done"] == [{"apartment": APT, "what": "the accepted design adapted (handed in by the agent; 2 drawings tried)", "plans": ["A"]}]
    assert rep["summary"].startswith("The apartment now has a hall, a bathroom and an open kitchen.")
    assert AF.NOT_JUDGED in rep["summary"] and rep["not_judged"] == AF.NOT_JUDGED
    assert any(x.startswith("Drawing 2: hall at the entrance") and "Valid, target met" in x for x in rep["worked"])
    bad = next(x for x in rep["did_not_work"] if x["what"].startswith("Drawing 1"))
    assert "Bedroom" in bad["why"]
    # the attempts with their drawings and the tools' words, as the sheet shows them
    att = load(res / "attempts.json")["apartments"][APT]
    assert [a["n"] for a in att] == [1, 2] and all(a["drawing"] and a["problem"] is None for a in att)
    assert att[0]["tried"] == "the bedroom without its door" and att[0]["worked"] is None and "Bedroom" in att[0]["did_not_work"]
    assert att[1]["worked"].startswith("Valid, target met; furniture score") and att[1]["did_not_work"] is None
    assert [a["n"] for a in SH.job_sheet(p, jid)["result"]["attempts"][APT]] == [1, 2]
    # the design report: every item by the tools, the lines no tool covers named as not judged
    des = load(res / "plans" / APT / "A.design.json")
    assert des["written_by"] == AF.BY and des["not_judged"] == AF.NOT_JUDGED and des["outcome"] == "plan"
    assert des["concept"] == "hall at the entrance, bedroom and living room on the facade"
    assert des["message"].startswith("The apartment now has a hall")
    assert des["items"] and len(des["filled_by_tool"]) == len(des["items"])
    assert des["left_open"] and all(":" in x for x in des["left_open"])
    assert rep["not_judged_lines"] == des["left_open"] and des["left_open"][0] in rep["summary"]
    assert run["adapt_fast"][f"{APT}/A"]["left_open"] == des["left_open"]


def test_the_studio_hands_in_the_best_checked_drawing(env):
    p = env
    jid, d = adapt(p, "Give it a hall. FAKE:nohandin")
    run = load(d / "run.json")
    assert run["adapt_fast"]["handed_in"] == "studio" and run["adapt_fast"]["taken_attempt"] == 2
    assert run["adapt_fast"]["taken_valid"] is True and run["adapt_fast"]["taken_target"] is True
    res = d / "result"
    assert load(res / "plans" / APT / "A.layout.json")["grid"] == load(d / "agent" / "attempts" / APT / "2.layout.json")["grid"]
    assert load(res / "plans" / APT / "A.check.json")["valid"] is True
    rep = load(res / "report.json")
    assert "the studio took the best checked drawing" in rep["done"][0]["what"]


def test_one_repair_round_when_the_plan_handed_in_is_not_valid(env):
    p = env
    jid, d = adapt(p, "Give it a hall. FAKE:handbad")
    one, two = starts(p)
    assert one["resumed"] is False and two["resumed"] is True
    sid = one["argv"][one["argv"].index("--session-id") + 1]
    assert two["argv"][two["argv"].index("--resume") + 1] == sid                    # the same conversation
    assert two["prompt"].startswith(f"The studio measured the plan you handed in (`plans/{APT}/A.layout.json`). It is not valid yet:")
    assert "Not valid:" in two["prompt"] and "Bedroom" in two["prompt"]
    assert f"attempts/{APT}/3.layout.json" in two["prompt"] and AF.OVERRULED in two["prompt"]
    run = load(d / "run.json")
    assert sorted(run["steps"]) == ["agent", "agent.2"] and run["steps"]["agent.2"]["resumed"] is True
    assert run["adapt_fast"]["repair_rounds"] == 1 and run["problems"] == [], run["problems"]
    assert run["summary"]["cost_usd"] == 0.04                                     # both runs counted
    res = d / "result"
    assert load(res / "plans" / APT / "A.check.json")["valid"] is True
    rep = load(res / "report.json")
    assert "3 drawings tried; 1 repair round)" in rep["done"][0]["what"]
    assert rep["summary"].startswith("Repaired: the bedroom has its door again.")
    assert [a["n"] for a in load(res / "attempts.json")["apartments"][APT]] == [1, 2, 3]


def test_only_one_repair_round_and_none_when_the_setting_is_zero(env, tmp_path):
    p = env
    jid, d = adapt(p, "Give it a hall. FAKE:handbad FAKE:stubborn")
    assert len(starts(p)) == 2                                                    # the repair did not help: no second round
    run = load(d / "run.json")
    assert run["adapt_fast"]["repair_rounds"] == 1
    assert load(d / "result" / "plans" / APT / "A.check.json")["valid"] is False  # reported as it is
    (tmp_path / "starts.jsonl").unlink()
    (tmp_path / "agent_settings.json").write_text(json.dumps({"adapt.repair_rounds": 0, "adapt.limit_min": 6}), encoding="utf-8")
    jid, d = adapt(p, "Give it a hall. FAKE:handbad", turn=3)
    assert len(starts(p)) == 1 and load(d / "run.json")["adapt_fast"]["repair_rounds"] == 0
    job = load(d / "job.json")
    assert job["limits"]["agent_min"] == 6.0 and "about 6 minutes" in (d / "agent" / "prompt.md").read_text(encoding="utf-8")


def test_a_valid_plan_gets_no_repair_round_and_the_architects_word_can_overrule(env):
    p = env
    jid, d = adapt(p, "Give it a hall.")
    assert len(starts(p)) == 1 and load(d / "run.json")["adapt_fast"]["repair_rounds"] == 0
    one = {"verdict": {"failed": ["loggia-entry"]}}
    assert AF.overruled({"final": "A loggia off the bedroom.\nNot met on the architect's word: Loggia entered from the living room"}, one)
    assert not AF.overruled({"final": "A loggia off the bedroom."}, one)
    assert not AF.overruled({"final": "Not met on the architect's word: x"}, {"verdict": {"failed": ["a", "b"]}})   # more than the one line


def test_at_the_time_limit_the_best_checked_drawing_is_kept(env, monkeypatch):
    p = env
    monkeypatch.setenv("STC_STUDIO_JOB_AGENT_MIN", "0.25")                         # 15 s; the fake stalls for 60 s after its try
    jid, d = adapt(p, "Give it a hall. FAKE:stall")
    run = load(d / "run.json")
    assert run["steps"]["agent"]["timed_out"] is True and len(starts(p)) == 1     # no repair round after a limit
    assert run["adapt_fast"]["handed_in"] == "studio" and run["adapt_fast"]["taken_attempt"] == 2 and run["adapt_fast"]["kept_at_limit"] is True
    assert any("reached its time limit (0.25 min); the best checked drawing was kept" in x for x in run["problems"])
    assert load(d / "result" / "plans" / APT / "A.check.json")["valid"] is True
    rep = load(d / "result" / "report.json")
    assert "the studio took the best checked drawing" in rep["done"][0]["what"]


def test_at_the_time_limit_without_a_checked_drawing_the_job_fails(env, monkeypatch):
    p = env
    monkeypatch.setenv("STC_STUDIO_JOB_AGENT_MIN", "0.05")
    jid, d = adapt(p, "Give it a hall. FAKE:stall-first", state="failed")
    st = load(d / "status.json")
    assert st["error"] == "the agent reached its time limit (0.05 min)"
    rep = load(d / "result" / "report.json")
    assert rep["written_by"] == AF.BY and rep["did_not_work"][0]["why"] == st["error"]


def test_best_orders_valid_target_then_problems():
    rows = [{"n": 1, "valid": False, "target": False, "problems": 1}, {"n": 2, "valid": True, "target": False, "problems": 2},
            {"n": 3, "valid": True, "target": True, "problems": 0}, {"n": 4, "valid": True, "target": True, "problems": 0}]
    assert AF.best(rows)["n"] == 3 and AF.best(rows[:2])["n"] == 2 and AF.best(rows[:1])["n"] == 1 and AF.best([]) is None
    assert AF.best([{"n": 1, "valid": False, "target": False, "problems": 4}, {"n": 2, "valid": False, "target": False, "problems": 2}])["n"] == 2


def test_no_drawing_checked_is_no_plan_and_says_so(env):
    p = env
    jid, d = adapt(p, "Give it a hall. FAKE:untried")
    run = load(d / "run.json")
    assert run["adapt_fast"]["handed_in"] is None
    assert not (d / "result" / "plans").exists() or not any((d / "result" / "plans").rglob("A.layout.json"))
    rep = load(d / "result" / "report.json")
    assert rep["done"] == [] and rep["did_not_work"][0] == {"what": f"{APT}: no plan", "why": "no drawing was handed in and none was checked"}


def test_the_agents_own_report_is_replaced(env):
    p = env
    jid, d = adapt(p, "Give it a hall. FAKE:report")
    rep = load(d / "result" / "report.json")
    assert rep["written_by"] == AF.BY and "The agent's own summary." not in rep["summary"]


def test_where_the_fast_adapt_task_applies(env, tmp_path, monkeypatch):
    p = env
    ad = {"fast_adapt": True}
    one = [{"id": APT, "start": "accepted", "base": f"J1/{APT}/A"}]
    job = {"kind": "design", "review": False}
    assert AF.applies(job, ad, one, False) is True
    assert AF.applies(job, {}, one, False) is False                                   # an agent entry without the flag
    assert AF.applies(job, ad, one, True) is False                                    # a job that may move walls
    assert AF.applies(dict(job, review=True), ad, one, False) is False                # a job with a reviewer
    assert AF.applies(dict(job, kind="archive"), ad, one, False) is False
    assert AF.applies(job, ad, one + [{"id": "F1-02", "start": "accepted", "base": "J1/F1-02/A"}], False) is False
    for start in ("new", "differ"):
        assert AF.applies(job, ad, [{"id": APT, "start": start, "base": None}], False) is False
    assert AF.applies(job, ad, [{"id": APT, "start": f"J1/{APT}/A", "base": f"J1/{APT}/A"}], False) is True   # a named proposal
    # the setting turns it off: the job then runs on the studio agent's standard path
    (tmp_path / "agent_settings.json").write_text(json.dumps({"adapt.fast": False}), encoding="utf-8")
    assert AF.applies(job, ad, one, False) is False
    jid = propose(p, "Give it a hall.")
    ok("job_confirm", {"folder": str(p), "job": jid})
    job = load(J.job_dir(p, jid) / "job.json")
    assert "adapt_fast" not in job and job["limits"]["max_checks"] == 5
    # an agent entry without the flag: the standard path too
    (tmp_path / "agent_settings.json").unlink()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(adapt_agents(tmp_path, fast_adapt=False)))
    jid = propose(p, "Give it a hall.", turn=3)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert "adapt_fast" not in load(J.job_dir(p, jid) / "job.json")


def test_a_new_design_keeps_its_own_path(env):
    p = env
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[{"id": APT, "start": "new"}], instructions="Draw it."))
    assert probs == [], probs
    jid = J.add_proposal(p, d, 2)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert "adapt_fast" not in load(J.job_dir(p, jid) / "job.json")


def test_a_long_task_is_read_from_prompt_md(env, monkeypatch):
    p = env
    monkeypatch.setattr(AF, "INLINE_MAX", 2000)
    jid, d = adapt(p, "Give it a hall.")
    (st,) = starts(p)
    assert st["prompt"] == AF.POINTER
    assert (d / "agent" / "prompt.md").read_text(encoding="utf-8").startswith(f"# Task: adapt the plan of apartment {APT}")


def test_plan_text_is_compact_json():
    plan = {"shape_id": "S1-X", "variant": "J1-A", "concept": 'two "rooms"', "legend": {"l": "Living room"}, "grid": ["ll", "ll"],
            "doors": [{"room": "l", "from": "entrance", "at": [0.5, 2]}], "source": {"kind": "project"}}
    t = AF.plan_text(plan)
    back = json.loads(t)
    assert back == {k: v for k, v in plan.items() if k != "source"}
    assert t.count("\n") == 12 and '  "ll",' in t
    assert json.loads(AF.plan_text(dict(plan, open=[]))) == dict(back, open=[])


def test_agent_settings_defaults_file_and_bad_values(tmp_path, monkeypatch):
    f = tmp_path / "s.json"
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(f))
    assert AS.get("adapt.fast") is True and AS.get("adapt.limit_min") == 4.0 and AS.get("adapt.repair_rounds") == 1
    assert AS.get("design.parallel") == 2 and AS.get("chat.warm") is True and AS.get("bash.policy") is True
    assert AS.model("design") is None and AS.effort("chat") is None
    f.write_text(json.dumps({"adapt.limit_min": 6, "adapt.repair_rounds": 0, "adapt.fast": "yes", "design.parallel": 9,
                             "model.design": "sonnet", "effort.design": "medium", "effort.chat": "fastest", "model.nokind": "opus"}),
                 encoding="utf-8")
    assert AS.get("adapt.limit_min") == 6.0 and AS.get("adapt.repair_rounds") == 0
    assert AS.get("adapt.fast") is True          # not a boolean: the default
    assert AS.get("design.parallel") == 2        # outside 1 to 4: the default
    assert AS.model("design") == "sonnet" and AS.effort("design") == "medium"
    assert AS.effort("chat") is None and AS.model("nokind") is None
    assert AS.all_values()["model.design"] == "sonnet" and "model.nokind" not in AS.all_values()
    f.write_text("not json", encoding="utf-8")
    assert AS.get("adapt.limit_min") == 4.0
    with pytest.raises(KeyError):
        AS.get("no.such.setting")
