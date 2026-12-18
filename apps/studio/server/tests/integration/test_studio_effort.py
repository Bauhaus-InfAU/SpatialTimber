"""The effort of a job's agent (decision AP25, handover H060; since R9, handover H270, the studio's rule
`effort.level`): the level comes from the rule by the kind and size of the task; a level a proposal or the confirm
names is checked and not used, one the agent does not take is refused. The runner passes it (Claude
Code `--effort <level>`, Codex `-c model_reasoning_effort=<level>`, the reviewer of a job with the review option the
same level) and `run.json` records it; every design records it: the designs row, the sheet's agent line and the archive
add's `reasoning_effort` (the stand-in).

Only the fake job agent and the archive stand-in (its store in a temporary home) are used; no real agent is called and
the clone's `archive/` is checked unchanged. The fake list is the shared one with the levels added (as the shipped list
has them).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import agents as AG
from stc_studio import app as A
from stc_studio import archive_add as AA
from stc_studio import chat as CH
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT = "F1-02"
LEVELS = ["low", "medium", "high", "xhigh", "max"]


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


def write_agents(folder: Path) -> Path:
    """The shared fake list (claude-code, codex, placer) with the levels and effort arguments of the shipped list."""
    f = AE.write_agents(folder)
    doc = json.loads(f.read_text(encoding="utf-8"))
    cc, cx = doc["agents"]["claude-code"], doc["agents"]["codex"]
    cc.update(efforts=LEVELS, default_effort="medium", effort_argv=["--effort", "{effort}"])
    i = cc["argv"].index("{session_argv}")
    cc["argv"] = cc["argv"][:i + 1] + ["{effort_argv}"] + cc["argv"][i + 1:]
    cx.update(efforts=LEVELS, default_effort="high", effort_argv=["-c", "model_reasoning_effort={effort}"])
    cx["argv"] = cx["argv"][:-1] + ["{effort_argv}"] + cx["argv"][-1:]
    f.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    return f


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    home = tmp_path / "home"
    rec = AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home, "rec": rec, "record": tmp_path / "record.jsonl"}
    q.close()


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def records(f: Path, jid: str | None = None) -> list[dict]:
    rows = [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []
    return [r for r in rows if jid is None or r["job"] == jid]


def arg(argv: list[str], name: str) -> str | None:
    return argv[argv.index(name) + 1] if name in argv and argv.index(name) + 1 < len(argv) else None


def propose(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(**kw))
    assert probs == [], probs
    return J.add_proposal(p, doc, 1)


def run(p, jid: str, **confirm) -> dict:
    ok("job_confirm", dict({"folder": str(p), "job": jid}, **confirm))
    st = R.run_job(J.job_dir(p, jid))
    assert st["state"] == "done", st
    return json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))


# ------------------------------------------------------------------------------------------------- the field --
# R9 (the architect's review, handover H270): the studio chooses the level by one rule (`effort.level`); a level a proposal
# or the confirm names is checked (refused when the agent does not take it) but not used.

def test_a_proposal_gets_the_level_of_the_studios_rule(env):
    p = env["p"]
    want = {"design": "low", "archive": "low", "brief": "low", "research": "medium", "analytics": "low", "archive_check": "low"}
    assert {k: J.KIND_EFFORT[k] for k in want} == want
    for kind, level in want.items():
        apts = [APT] if kind in J.APT_KINDS else []
        doc, probs = J.validate_proposal(p, JP.proposal(kind=kind, apartments=apts))
        assert probs == [], (kind, probs)
        assert doc["suggested"]["effort"] == level, kind
    # named in the proposal: checked, not used
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[APT], effort=" XHigh "))
    assert probs == [] and doc["suggested"]["effort"] == "low"
    doc, probs = J.validate_proposal(p, JP.proposal(kind="archive", apartments=[APT], agent="placer", model="none"))
    assert probs == [] and doc["suggested"]["effort"] is None
    # the size of the task: a long brief edit and a long research task get more
    doc, probs = J.validate_proposal(p, JP.proposal(kind="brief", apartments=[], instructions="x" * 700))
    assert probs == [] and doc["suggested"]["effort"] == "medium"
    doc, probs = J.validate_proposal(p, JP.proposal(kind="research", apartments=[], instructions="y" * 1600))
    assert probs == [] and doc["suggested"]["effort"] == "high"
    # the agent list names each agent's levels and default (and its default per kind)
    agents = {a["name"]: a for a in ok("jobs", {"folder": str(p)})["agents"]}
    assert agents["claude-code"]["efforts"] == LEVELS and agents["claude-code"]["default_effort"] == "medium"
    assert {k: agents["claude-code"]["effort_by_kind"][k] for k in want} == want
    assert agents["codex"]["effort_by_kind"]["design"] == "low" and agents["codex"]["default_effort"] == "high"
    assert agents["placer"]["efforts"] == [] and agents["placer"]["default_effort"] is None


def test_the_rule_by_kind_and_size():
    from stc_studio import effort as EF
    assert EF.level("design") == "low" and EF.level("design", retry=True) == "medium" and EF.level("design", walls=True) == "xhigh"
    assert EF.level("archive", apartments=2) == "low" and EF.level("archive", apartments=3) == "medium"
    assert EF.level("chat", text="Design F1-02.") == "low" and EF.level("chat", text="z" * 400) == "medium"
    assert EF.level("chat", text="z" * 400, auto=True) == "low" and EF.level("research", docs=3) == "high"
    assert EF.level("studio") == "high" and EF.level("nothing") is None


def test_a_level_the_agent_does_not_take_is_refused(env):
    p = env["p"]
    probs = J.validate_proposal(p, JP.proposal(apartments=[APT], effort="ultra"))[1]
    assert probs == ["effort 'ultra' is not a level of agent 'claude-code' (low, medium, high, xhigh, max)"], probs
    probs = J.validate_proposal(p, JP.proposal(apartments=[APT], effort=3))[1]
    assert any("effort 3 is not a level" in x for x in probs), probs
    probs = J.validate_proposal(p, JP.proposal(kind="archive", apartments=[APT], agent="placer", model="none", effort="high"))[1]
    assert "agent 'placer' takes no effort level (it runs without a model), got 'high'" in probs, probs
    # at confirm: refused (400), the job stays a proposal and nothing ran
    jid = propose(p, apartments=[APT])
    st, r = call("job_confirm", {"folder": str(p), "job": jid, "effort": "ultra"})
    assert st == 400 and "effort 'ultra' is not a level of agent 'claude-code'" in r["error"], r
    assert J.job_state(p, jid) == "proposed" and not (J.job_dir(p, jid) / "agent").exists()
    assert records(env["record"]) == []


# -------------------------------------------------------------------------------------------- the argv, run.json --

def test_the_argv_carries_the_rules_level(env):
    p, rec = env["p"], env["record"]
    # a design: low, whatever the proposal named
    j1 = propose(p, apartments=[APT], effort="xhigh")
    r1 = run(p, j1)
    (a1,) = records(rec, j1)
    assert arg(a1["argv"], "--effort") == "low" and a1["argv"].index("--effort") < a1["argv"].index("--tools")
    assert J.load_job(p, j1)["agent"]["effort"] == "low"
    assert r1["agent"]["effort"] == "low" and r1["steps"]["agent"]["effort"] == "low"
    assert r1["steps"]["agent"]["command"][r1["steps"]["agent"]["command"].index("--effort") + 1] == "low"
    # analytics: low
    j2 = propose(p, kind="analytics", apartments=[APT], instructions="Compare the furniture scores.")
    r2 = run(p, j2)
    assert arg(records(rec, j2)[0]["argv"], "--effort") == "low" and r2["steps"]["agent"]["effort"] == "low"
    # a level sent with the confirm is not used
    j3 = propose(p, apartments=[APT], effort="high")
    r3 = run(p, j3, effort="max")
    assert arg(records(rec, j3)[0]["argv"], "--effort") == "low" and r3["steps"]["agent"]["effort"] == "low"
    # another model named for a design on Claude Code: the batch's model (opus) runs
    j4 = propose(p, apartments=[APT], effort="medium")
    run(p, j4, model="sonnet")
    a4 = records(rec, j4)[0]
    assert a4["model"] == "opus" and arg(a4["argv"], "--effort") == "low"
    assert "{effort_argv}" not in a4["argv"] and "{effort}" not in " ".join(a4["argv"])


def test_codex_gets_its_reasoning_effort_setting(env):
    p, rec = env["p"], env["record"]
    # the agent changed to Codex at confirm (asks first): the rule's level in Codex's form
    jid = propose(p, apartments=[APT], effort="xhigh")
    st, r = call("job_confirm", {"folder": str(p), "job": jid, "agent": "codex"})
    assert st == 409 and r["needs_confirmation"] is True
    r = run(p, jid, agent="codex", confirm=True)
    (a,) = records(rec, jid)
    assert "--codex" in a["argv"] and arg(a["argv"], "-c") == "model_reasoning_effort=low" and "--effort" not in a["argv"]
    ag = J.load_job(p, jid)["agent"]
    assert r["steps"]["agent"]["effort"] == "low" and (ag["name"], ag["effort"]) == ("codex", "low")


def test_the_reviewer_of_a_job_with_the_review_option_gets_the_same_level(env):
    p, rec = env["p"], env["record"]
    jid = propose(p, apartments=[APT], review=True, review_because="Please have a second agent review the designs.", effort="max")
    r = run(p, jid)
    got = {x["role"]: arg(x["argv"], "--effort") for x in records(rec, jid)}
    assert got == {"agent": "low", "reviewer": "low"}
    assert r["steps"]["reviewer"]["effort"] == "low"
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["reviewer"]["effort"] == "low" and sh["head"]["steps"]["reviewer"]["effort"] == "low"


def test_the_direct_placement_and_an_old_job_pass_no_level():
    placer = {"name": "placer", "efforts": [], "argv": ["{python}", "-m", "stc.floorplan.reuse", "place", "{run_dir}"]}
    run_ = {"problems": []}
    assert R.effort_args(placer, {"agent": {"name": "placer", "effort": None}}, "agent", run_) == ([], None)
    cc = {"name": "claude-code", "efforts": LEVELS, "effort_argv": ["--effort", "{effort}"], "argv": ["x", "{effort_argv}", "--tools", "T"]}
    # a job confirmed before levels were recorded: no level, the placeholder disappears, the model's default
    assert R.argv_template(cc, {"agent": {"name": "claude-code"}}, "agent", run=run_) == (["x", "--tools", "T"], None)
    # a level the agent does not take (a hand-edited record): not passed, and said in run.json's problems
    assert R.argv_template(cc, {"agent": {"name": "claude-code", "effort": "ultra"}}, "agent", run=run_) == (["x", "--tools", "T"], None)
    assert run_["problems"] == ["the effort 'ultra' is not a level of agent 'claude-code'; it ran at its own default"]


def test_the_shipped_list_passes_the_level_in_its_place():
    shipped = AG.load(Path(J.__file__).with_name("job_agents.json"))
    cc = dict(shipped["agents"]["claude-code"], name="claude-code", executable="")
    cx = dict(shipped["agents"]["codex"], name="codex", executable="")
    assert J.efforts(cc) == LEVELS and J.efforts(cx) == LEVELS and J.efforts(shipped["agents"]["placer"]) == []
    assert "ultra" not in cx["efforts"] and cx["default_effort"] == "high"
    job = {"kind": "design", "can_ask": True, "agent": {"name": "claude-code", "model": "opus", "effort": "high"}}
    argv_t, eff = R.argv_template(R.with_profile(cc, "design"), job, "agent", session="S1")
    cmd = AG.argv(dict(cc, argv=argv_t), model="opus", prompt="go", prompt_file="p.md", run_dir=".", last_message="l.md", role="agent")
    assert eff == "high" and cmd[cmd.index("--effort") + 1] == "high" and cmd.index("--effort") < cmd.index("--tools")
    assert cmd[cmd.index("--disallowedTools") + 1:] == ["WebSearch", "WebFetch", "PowerShell", "Bash(git:*)", "Bash(rm:*)", "Bash(mv:*)", "Bash(chmod:*)", "Bash(sed:*)", "Bash(pip:*)", "Bash(npm:*)", "Bash(curl:*)", "Bash(wget:*)", "Bash(awk:*)", "Bash(gawk:*)", "Bash(perl:*)", "Bash(tee:*)", "Bash(dd:*)", "Bash(install:*)", "Bash(truncate:*)", "Bash(ln:*)", "Bash(patch:*)"]
    assert arg(cmd, "--session-id") == "S1" and not any("{" in x for x in cmd if x != "go")
    job = {"kind": "design", "agent": {"name": "codex", "model": "gpt-6-astra", "effort": "xhigh"}}
    argv_t, eff = R.argv_template(R.with_profile(cx, "design"), job, "agent")
    cmd = AG.argv(dict(cx, argv=argv_t), model="gpt-6-astra", prompt="go", prompt_file="p.md", run_dir=".", last_message="l.md", role="agent")
    assert cmd[:6] == ["exec", "-m", "gpt-6-astra", "-c", "model_reasoning_effort=xhigh", "--approve-for-me"] and cmd[-1] == "go"


# ----------------------------------------------------------------------------------------------- the records --

def test_every_design_records_its_effort(env, capsys):
    p, home = env["p"], env["home"]
    jid = propose(p, apartments=[APT], effort="xhigh")      # named, not used (R9): the rule's low
    r = run(p, jid)
    pid = f"{jid}/{APT}/A"
    # the designs row
    ok("accept", {"folder": str(p), "job": jid, "all": True})
    ds = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][APT]
    (row,) = [x for x in ds["designs"] if x["id"] == pid]
    assert row["agent"] == {"name": "claude-code", "model": "opus", "effort": "low"}
    # the sheet's agent line; the cost line unchanged
    sh = ok("job_sheet", {"folder": str(p), "job": jid})
    assert sh["head"]["agent_line"] == "Claude Opus, effort low" and sh["head"]["effort"] == "low"
    assert sh["head"]["agent"]["effort"] == "low" and sh["inputs"]["suggested"]["effort"] == "low"
    assert sh["head"]["steps"]["agent"]["effort"] == "low"
    assert sh["head"]["cost"] == {"agent": r["steps"]["agent"]["cost_usd"], "reviewer": None}
    assert SH.agent_line("Direct placement (no AI)", None) == "Direct placement (no AI)" and SH.agent_line(None, "high") is None
    # the archive add's event (the stand-in's store)
    it = AA.item(p, pid)
    assert it["who"]["reasoning_effort"] == "low"
    (p / "orchestrator" / "notes" / "add.json").write_text(json.dumps({"designs": [pid], "note": "add it"}), encoding="utf-8")
    from stc_studio import desk as DK
    assert DK.main(["--project", str(p), "archive-add", "notes/add.json"]) == 0, capsys.readouterr().out
    st = CH.load_state(p)
    st["turns"].append({"n": 1, "at": "2026-10-18T10:00:00", "user": "add it", "state": "done", "cards": [], "auto": None})
    CH._ingest(p, st, final=True)
    CH._save_state(p, st)
    assert ok("archive_confirm", {"folder": str(p), "card": "R1", "near": []}) == {"card": "R1", "state": "adding"}
    AA.wait(p, "R1")
    assert AA.ledger(p)["cards"]["R1"]["state"] == "done"
    occ = [json.loads(x) for x in AE.store_bytes(home)["occurrences.jsonl"].decode("utf-8").splitlines()]
    assert [(o["design"], o["who"]["reasoning_effort"]) for o in occ] == [(pid, "low")]
