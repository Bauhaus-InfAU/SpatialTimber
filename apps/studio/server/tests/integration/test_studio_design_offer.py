"""The archive first and the fast design step (the architect's review R9, handover H270).

- `design_offer`: a design proposal made in the chat asks the archive (the fill's search, replaced here by a fake
  `collect`) and offers what fits under its turn; "use these" places the first stored interior of each apartment that
  has one (the fill's `place`, real) and sends only the rest to the design agent; "design new ones" confirms the whole
  job with the shown interiors as designs to differ from; the architect's words "design a new one" skip the look; the usage
  meter is read from the newest stream and named above 60 %; the job card has no Confirm while the offer waits.
- `fastdesign`: one designer per apartment, the batch's command (fast task, low, no archive lookup, no review), one
  retry at medium after a miss, none after a usage stop, the kept plan and the report in the agent folder. The designer
  runs are replaced by fakes (no model is called).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import design_offer as DO
from stc_studio import fastdesign as FD
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT, APT2 = "F1-02", "F1-03"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv(DO.SWITCH, "1")             # off for the other tests (tests/conftest.py)
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    home = tmp_path / "home"
    AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    yield p
    q.close()


def propose(p, apts, turn_words="Design F1-02 and F1-03."):
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=list(apts)))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    t = {"n": 1, "user": turn_words, "auto": None, "cards": []}
    CH._offer(p, jid, t)
    return jid, t


def fake_collect(have: dict):
    """`collect` answering, per apartment, `have[apt]` complying interiors (plans on its own outline, `plan_of`)."""
    def collect(p, sid, apts):
        out = {}
        for apt in apts:
            b = PJ.apartment_brief(p, sid, apt)
            out[apt] = {"fitting": 2 * have.get(apt, 0) + 1, "complying": [
                {"id": f"arch{apt}{k}", "plan": JP.plan_of(b, "A" if k % 2 else "B"), "source": {"kind": "archive", "sym": "id"},
                 "fit": "shape"} for k in range(have.get(apt, 0))]}
        return out
    return collect


def wait_offer(p, jid):
    return JP.wait(lambda: (DO.load(p, jid) or {}).get("state") not in (None, "asking") and DO.load(p, jid), timeout=60)


def test_the_offer_and_use_these(env, monkeypatch):
    p = env
    monkeypatch.setattr(DO, "collect", fake_collect({APT: 4}))
    jid, t = propose(p, [APT, APT2])
    assert t["cards"] == [{"type": "options", "id": f"{jid}-offer"}]
    doc = wait_offer(p, jid)
    assert doc["state"] == "offered", doc
    rows = {r["apartment"]: r for r in doc["apartments"]}
    assert rows[APT]["complying"] == 4 and len(rows[APT]["shown"]) == DO.SHOW and rows[APT2]["complying"] == 0
    assert "Nothing stored fits F1-03" in doc["words"]
    v = J.job_view(p, jid)
    assert v["offer"]["state"] == "offered" and v["state"] == "proposed"
    (card,) = [c for c in CH.option_cards(p) if c["id"] == f"{jid}-offer"]
    assert card["turn"] == 1 and card["offer"] is True and [o["key"] for o in card["options"]] == ["use", "design"]
    assert "F1-02: 4 stored interiors fit and comply" in card["options"][0]["text"] and "F1-03: none fits" in card["options"][0]["text"]
    # The architect: use these. F1-02 is placed and in use (a placer job naming the offer), F1-03 goes to the design agent
    r = CH.choose_option(p, f"{jid}-offer", "use")
    assert r["turn"] is None and r["choice"]["key"] == "use"
    ans = DO.load(p, jid)["answer"]
    assert ans["placed"] == [APT] and ans["designed"] == [APT2], ans
    pj = J.load_job(p, ans["placed_job"])
    assert pj["offer"] == {"job": jid} and "fill" not in pj and pj["agent"]["name"] == "placer"
    job = J.load_job(p, jid)
    assert [a["id"] for a in job["apartments"]] == [APT2] and J.job_state(p, jid) == "waiting"
    assert job["agent"]["model"] == "opus"          # (the fake list names no effort levels)
    # the card is answered: no second answer
    with pytest.raises(CH.ChatError):
        CH.choose_option(p, f"{jid}-offer", "design")


def test_design_new_ones_differs_from_the_shown(env, monkeypatch):
    p = env
    monkeypatch.setattr(DO, "collect", fake_collect({APT: 2}))
    jid, _t = propose(p, [APT])
    assert wait_offer(p, jid)["state"] == "offered"
    CH.choose_option(p, f"{jid}-offer", "design")
    job = J.load_job(p, jid)
    assert J.job_state(p, jid) == "waiting" and [a["id"] for a in job["apartments"]] == [APT]
    assert job["differ_from"] == {APT: [f"offer/{APT}/1.layout.json", f"offer/{APT}/2.layout.json"]}
    files = FD.differ_files(J.job_dir(p, jid), job, APT)
    assert [f.name for f in files] == ["1.layout.json", "2.layout.json"]


def test_nothing_fits_and_words_skip_the_look(env, monkeypatch):
    p = env
    monkeypatch.setenv(DO.SWITCH, "0")
    assert DO.start(p, propose(p, [APT])[0]) is None          # the switch off: no look, the old proposal
    monkeypatch.setenv(DO.SWITCH, "1")
    monkeypatch.setattr(DO, "collect", fake_collect({}))
    jid, _t = propose(p, [APT])
    doc = wait_offer(p, jid)
    assert doc["state"] == "none" and not [c for c in CH.option_cards(p) if c["id"] == f"{jid}-offer"]
    assert J.job_view(p, jid)["offer"]["state"] == "none"            # the job card's Confirm starts the design
    calls = []
    monkeypatch.setattr(DO, "collect", lambda *a: calls.append(a) or {})
    j2, _t = propose(p, [APT], turn_words="Please design a new one for F1-02, do not use the archive.")
    d2 = DO.load(p, j2)
    assert d2["state"] == "skipped" and calls == [] and "design a new one" in d2["words"]
    assert DO.skip_words("Design F1-02 with the bedrooms south.") is None
    assert DO.skip_words("Don't use the archive for these") and DO.skip_words("new designs only please")


def test_a_wish_is_designed_and_not_answered_from_the_archive(env, monkeypatch):
    """The project lead, 2027-01-02: "design layout with loggia" was answered with stored interiors without a loggia."""
    p = env
    calls = []
    monkeypatch.setattr(DO, "collect", lambda *a: calls.append(a) or {})
    jid, _t = propose(p, [APT], turn_words="design  layout with loggia")
    doc = DO.load(p, jid)
    assert doc["state"] == "skipped" and doc["said"] == "with loggia" and calls == []
    assert not [c for c in CH.option_cards(p) if c["id"] == f"{jid}-offer"]
    (code,) = J.job_view(p, jid)["offer"]["words_code"]                # the job card says why, in the language shown
    assert code["code"] == "offer.skipped.wish" and code["params"] == {"said": "with loggia"}


@pytest.mark.parametrize("words", ["design F2-01", "Design F1-02 and F1-03.", "new layout for this apartment please",
                                   "Please design all apartments on floor 2", "entwirf die Wohnung F2-01 neu", "", None])
def test_a_plain_request_holds_no_wish(words):
    assert DO.wish_words(words) is None


@pytest.mark.parametrize("words, said", [("Design F1-02 with the bedrooms south.", "with the bedrooms south"),
                                         ("entwirf F2-01 mit Loggia", "mit Loggia"), ("desgin new one", "desgin new one"),
                                         ("a larger bath for F2-01", "larger bath for F2-01")])
def test_a_wish_is_named(words, said):
    assert DO.wish_words(words) == said


def test_the_offer_card_has_its_codes(env, monkeypatch):
    import stc.text as TX
    p = env
    monkeypatch.setattr(DO, "collect", fake_collect({APT: 1}))
    jid, _t = propose(p, [APT, APT2])
    wait_offer(p, jid)
    (card,) = [c for c in CH.option_cards(p) if c["id"] == f"{jid}-offer"]
    both = [(card["question"], card["question_code"])] + [(o[k], o[f"{k}_code"]) for o in card["options"] for k in ("title", "text")]
    for text, codes in both:
        assert all(c["code"] for c in codes) and " ".join(TX.say(c["code"], c["params"]) for c in codes) == text
    assert "J1/" not in card["options"][0]["text"] and "1 stored interior fits and complies" in card["options"][0]["text"]


@pytest.mark.parametrize("sx, sy, want", [
    (1, -1, ["ab#", "aac"]), (-1, -1, ["#ba", "caa"]), (1, 1, ["aac", "ab#"]), (-1, 1, ["caa", "#ba"])])
def test_the_picture_lies_as_the_apartment_on_the_canvas(sx, sy, want):
    """The brief's own frame may be mirrored or turned against the building; the canvas shows the world, y downward."""
    brief = {"outline": {"rows": ["..#", "..."]}, "edges": [{"kind": "facade", "side": "W", "line": 0, "from": 0, "to": 2}],
             "entrance_wall": [{"side": "S", "line": 0, "from": 0, "to": 2}], "default_entrance": [[0.5, 0]],
             "extra": {"canonical_frame": {"value": {"sx": sx, "sy": sy, "ox": 0, "oy": 0}}}}
    plan = {"grid": ["ab#", "aac"], "doors": [{"room": "a", "from": "entrance", "at": [0.5, 0]}, {"room": "c", "from": "a", "at": [2, 0.5]}]}
    b, q = DO.as_on_canvas(brief, plan)
    fx, fy = sx < 0, sy > 0
    assert q["grid"] == want and [r.replace("a", ".").replace("b", ".").replace("c", ".") for r in want] == b["outline"]["rows"]
    assert q["doors"][0]["at"] == [2.5 if fx else 0.5, 2 if fy else 0] and q["doors"][1]["at"] == [1 if fx else 2, 1.5 if fy else 0.5]
    assert b["edges"] == [{"kind": "facade", "side": "E" if fx else "W", "line": 3 if fx else 0, "from": 0, "to": 2}]
    e = b["entrance_wall"][0]
    assert (e["side"], e["line"], e["from"], e["to"]) == ("N" if fy else "S", 2 if fy else 0, 1 if fx else 0, 3 if fx else 2)
    assert plan["grid"] == ["ab#", "aac"], "the plan itself stays as it is"


def test_the_meter_is_named_above_60(env, monkeypatch):
    p = env
    logs = p / "chat" / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    ev = {"type": "rate_limit_event", "rate_limit_info": {"status": "allowed", "unifiedWindows": {"five_hour": {"utilization": 0.72}}}}
    (logs / "turn-1.log").write_text(json.dumps(ev) + "\n", encoding="utf-8")
    u = DO.usage(p)
    assert u["pct"] == 72.0 and u["log"] == "chat/logs/turn-1.log"
    assert DO.usage_words(u) == "The shared usage is at 72 % of its five-hour limit."
    assert DO.usage_words({"pct": 41.0}) is None and DO.usage(p, now=(logs / "turn-1.log").stat().st_mtime + 6 * 3600) is None
    monkeypatch.setattr(DO, "collect", fake_collect({APT: 1}))
    jid, _t = propose(p, [APT])
    doc = wait_offer(p, jid)
    (card,) = [c for c in CH.option_cards(p) if c["id"] == f"{jid}-offer"]
    assert "72 %" in card["question"] and "72 %" in doc["words"]


# ----------------------------------------------------------------------------------------------- the fast step --

def fast_job(p, apts, at_once=2):
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=list(apts)))
    assert probs == []
    jid = J.add_proposal(p, doc, 1)
    J.confirm(p, jid)
    job = J.load_job(p, jid)
    job["fast"] = FD.settings_of(at_once)
    J.save_job(p, job)
    return jid, job


def test_the_batch_command(env):
    p = env
    jid, job = fast_job(p, [APT])
    d = J.job_dir(p, jid)
    cmd = FD.command(d, job, APT, d / "fast" / APT / "1", "low", 4.0, [])
    s = " ".join(cmd)
    for part in ("stc.cli floorplan design", "--prompt fast", "--no-review", "--no-archive-lookup", "--effort low",
                 "--model opus", "--agent claude-code", "--max-checks 5", "--tool-timeout-s 90", "--timeout-min 4"):
        assert part in s, part
    assert "--mode" not in cmd and (d / "fast" / APT / "message.md").read_text(encoding="utf-8").startswith("The architect wants a design job.")
    assert sorted(x.name for x in (d / "fast" / "design").iterdir()) >= ["criteria.md", "goals.md", "measures.md", "strategies.md"]
    cmd2 = FD.command(d, job, APT, d / "fast" / APT / "2", "medium", 15.0, [d / "x.layout.json"])
    assert cmd2[cmd2.index("--mode") + 1] == "alternative" and cmd2[cmd2.index("--existing") + 1].endswith("x.layout.json")


def test_one_designer_per_apartment_with_one_retry(env, monkeypatch):
    p = env
    jid, job = fast_job(p, [APT, APT2])
    d = J.job_dir(p, jid)
    b1 = PJ.apartment_brief(p, "S1", APT)
    calls = []

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs):
        calls.append((apt, n, effort, limit))
        out = d_ / "fast" / apt / str(n) / "result"
        out.mkdir(parents=True, exist_ok=True)
        (out / "V1.layout.json").write_text(json.dumps(JP.plan_of(b1 if apt == APT else PJ.apartment_brief(p, "S1", apt), "A")), encoding="utf-8")
        hit = apt == APT or n == 2                      # F1-03 misses at low, reaches TARGET at medium
        return {"n": n, "effort": effort, "wall_s": 60.0 * n, "tokens": 200000, "cost_usd": 0.5, "valid": True, "target": hit,
                "stop": False, "stopped": False, "plan": f"fast/{apt}/{n}/result/V1.layout.json", "design": None, "five_hour_pct": 30.0}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    run_doc = {"steps": {}, "problems": []}
    step = FD.run(d, job, run_doc)
    assert sorted(calls) == [(APT, 1, "low", 4.0), (APT2, 1, "low", 4.0), (APT2, 2, "medium", 15.0)]
    assert step["at_once"] == 2 and step["plans"] == 2 and step["staged"] == 2 and step["tokens"] == 600000
    assert step.get("error") is None and step["effort"] == "low" and step["model"] == "opus"
    assert run_doc["fast"]["apartments"][APT2]["kept"] == 2
    assert (d / "agent" / "plans" / APT / "A.layout.json").is_file() and (d / "agent" / "plans" / APT2 / "A.layout.json").is_file()
    rep = json.loads((d / "agent" / "report.json").read_text(encoding="utf-8"))
    assert "2 of 2 apartments designed, 2 reaching TARGET" in rep["summary"]


def test_a_usage_stop_is_not_retried_and_its_plan_kept(env, monkeypatch):
    p = env
    jid, job = fast_job(p, [APT], at_once=1)
    d = J.job_dir(p, jid)
    b1 = PJ.apartment_brief(p, "S1", APT)
    calls = []

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs):
        calls.append(n)
        out = d_ / "fast" / apt / str(n) / "designer" / "plans"
        out.mkdir(parents=True, exist_ok=True)
        (out / "V1.layout.json").write_text(json.dumps(JP.plan_of(b1, "A")), encoding="utf-8")
        return {"n": n, "effort": effort, "wall_s": 90.0, "valid": None, "target": None, "stop": True, "stopped": False,
                "error": "the designer stopped on a usage or credit limit", "plan": f"fast/{apt}/{n}/designer/plans/V1.layout.json"}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    step = FD.run(d, job, {"steps": {}, "problems": []})
    assert calls == [1] and step["plans"] == 1 and step.get("error") is None and step.get("stop") is None
    assert (d / "agent" / "plans" / APT / "A.layout.json").is_file()


def test_the_tokens_of_a_run_stopped_at_its_limit(tmp_path):
    log = tmp_path / "designer.log"
    ev = lambda mid, i, o: json.dumps({"type": "assistant", "message": {"id": mid, "usage": {"input_tokens": i, "output_tokens": o,
                                       "cache_read_input_tokens": 100, "cache_creation_input_tokens": 0}}})
    log.write_text("\n".join([ev("m1", 10, 1), ev("m1", 10, 5), ev("m2", 20, 7), "not json"]) + "\n", encoding="utf-8")
    assert FD.stream_tokens(log) == {"tokens": 10 + 5 + 100 + 20 + 7 + 100, "out_tokens": None, "tokens_from": "messages (a lower bound)"}
    assert FD.stream_tokens(tmp_path / "none.log") == {}


def test_the_best_checked_drawing_of_a_designer_that_handed_in_none(tmp_path):
    """At a limit the designer's best checked drawing is taken instead of nothing (`best_checked`)."""
    wd = tmp_path / "designer" / "work"
    (wd / "checked").mkdir(parents=True)
    assert FD.best_checked(tmp_path / "designer") is None
    rows = [{"key": "a", "valid": False, "target": False, "failed": ["R8", "D1a"], "copy": "checked/01_a.json"},
            {"key": "b", "valid": True, "target": False, "failed": [], "copy": "checked/02_b.json", "furniture_score": 81.0},
            {"key": "c", "valid": False, "target": False, "failed": ["R8"], "copy": "checked/03_c.json"},
            {"key": "d", "valid": True, "target": True, "failed": [], "copy": "checked/04_gone.json"}]
    (wd / "checks.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\nnot json\n", encoding="utf-8")
    for n in ("01_a", "03_c"):
        (wd / "checked" / f"{n}.json").write_text("{}", encoding="utf-8")
    got = FD.best_checked(tmp_path / "designer")              # no valid one with a copy: the fewest failed rules
    assert got["file"].name == "03_c.json" and got["valid"] is False
    (wd / "checked" / "02_b.json").write_text("{}", encoding="utf-8")
    got = FD.best_checked(tmp_path / "designer")              # a valid one wins; the one on target has no copy left
    assert got["file"].name == "02_b.json" and got["valid"] is True and got["target"] is False and got["furniture_score"] == 81.0


def test_the_fast_design_folder_survives_workers_that_start_at_once(tmp_path):
    """H322: three workers made the folder at once and one lost its apartment to FileExistsError."""
    import threading
    (tmp_path / "agent" / "design").mkdir(parents=True)
    for f in FD.DESIGN_FILES:
        (tmp_path / "agent" / "design" / f"{f}.md").write_text(f"# {f}\n", encoding="utf-8")
    errors: list[BaseException] = []
    start = threading.Barrier(6)

    def work():
        try:
            start.wait()
            FD.design_dir(tmp_path)
        except BaseException as e:   # noqa: BLE001 (the test reports any failure)
            errors.append(e)

    ts = [threading.Thread(target=work) for _ in range(6)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    assert errors == []
    assert all((tmp_path / FD.FAST_FILE / "design" / f"{f}.md").is_file() for f in FD.DESIGN_FILES)


def test_the_limits_and_the_retry_are_settings(env, monkeypatch, tmp_path):
    """`design.first_min`, `design.retry_min` and `design.retries` of the agent settings (a batch run sets them for its
    own jobs, `archive_fill`); with nothing set a job is as before."""
    p = env
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    f = FD.settings_of(2)
    assert (f["soft_min"], f["retry_min"], f["retries"]) == (4.0, 15.0, 1)
    (tmp_path / "agent_settings.json").write_text(json.dumps({"design.first_min": 8, "design.retry_min": 12.5, "design.retries": 0}),
                                                  encoding="utf-8")
    jid, job = fast_job(p, [APT])
    assert (job["fast"]["soft_min"], job["fast"]["retry_min"], job["fast"]["retries"]) == (8.0, 12.5, 0)
    calls = []

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs, cancel=None):
        calls.append((apt, n, effort, limit))
        return {"n": n, "effort": effort, "wall_s": 60.0, "valid": True, "target": False, "stop": False, "stopped": False, "plan": None}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    job["fast"]["parallel"] = 1
    r = FD.apartment(J.job_dir(p, jid), job, APT, {})
    assert calls == [(APT, 1, "low", 8.0)] and len(r["attempts"]) == 1          # below TARGET, and no retry
    job["fast"]["retries"] = 1
    FD.apartment(J.job_dir(p, jid), job, APT, {})
    assert calls[1:] == [(APT, 1, "low", 8.0), (APT, 2, "medium", 12.5)]
    del job["fast"]["retries"]                                                 # a job record of before the setting: one retry
    FD.apartment(J.job_dir(p, jid), job, APT, {})
    assert len(calls) == 5


def test_the_check_limit_is_a_setting(env, monkeypatch, tmp_path):
    """`design.max_checks` of the agent settings: the different drawings one designer run may check. A batch run gives
    its designers more with `--design-checks` (measured on 2026-12-19: at low effort every run that ended by itself had
    used its 5 checks); with nothing set, and for a job record of before the setting, it stays 5."""
    p = env
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))

    def checks(job, jid):
        d = J.job_dir(p, jid)
        cmd = FD.command(d, job, APT, d / "fast" / APT / "1", "low", 8.0, [])
        return cmd[cmd.index("--max-checks") + 1]
    jid, job = fast_job(p, [APT])
    assert job["fast"]["max_checks"] == 5 and checks(job, jid) == "5"
    del job["fast"]["max_checks"]                                              # a job record of before the setting
    assert checks(job, jid) == "5"
    (tmp_path / "agent_settings.json").write_text(json.dumps({"design.max_checks": 15}), encoding="utf-8")
    jid2, job2 = fast_job(p, [APT2])
    d2 = J.job_dir(p, jid2)
    cmd = FD.command(d2, job2, APT2, d2 / "fast" / APT2 / "1", "low", 8.0, [])
    assert job2["fast"]["max_checks"] == 15 and cmd[cmd.index("--max-checks") + 1] == "15"
    (tmp_path / "agent_settings.json").write_text(json.dumps({"design.max_checks": 99}), encoding="utf-8")
    assert FD.settings_of(1)["max_checks"] == 5, "a value outside 3 to 24 falls back to the default"


# ------------------------------------------------------------------------------- fast designers side by side --

def parallel_job(p, apts, at_once=3, parallel=2):
    jid, job = fast_job(p, apts, at_once=at_once)
    job["fast"]["parallel"] = parallel
    J.save_job(p, job)
    return jid, job


def test_how_many_designers_an_apartment_gets(env, monkeypatch, tmp_path):
    assert FD.settings_of(3)["parallel"] == 2                         # the setting's default
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    (tmp_path / "agent_settings.json").write_text(json.dumps({"design.parallel": 1}), encoding="utf-8")
    assert FD.settings_of(3)["parallel"] == 1
    one = {"apartments": [{"id": APT}]}
    two = {"apartments": [{"id": APT}, {"id": APT2}]}
    assert FD.side_by_side(dict(one, fast={"at_once": 3, "parallel": 2})) == 2
    assert FD.side_by_side(dict(one, fast={"at_once": 1, "parallel": 2})) == 1      # one place: one designer
    assert FD.side_by_side(dict(two, fast={"at_once": 3, "parallel": 2})) == 1      # no free place for a second each
    assert FD.side_by_side(dict(two, fast={"at_once": 4, "parallel": 2})) == 2
    assert FD.side_by_side(dict(one, fast={"at_once": 3, "parallel": 1})) == 1
    assert FD.side_by_side(dict(one, fast={"at_once": 3})) == 1                     # a job confirmed before the setting


def test_the_first_complying_designer_is_taken_and_the_other_stopped(env, monkeypatch):
    import time as _time
    p = env
    jid, job = parallel_job(p, [APT])
    d = J.job_dir(p, jid)
    b1 = PJ.apartment_brief(p, "S1", APT)
    calls = []

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs, cancel=None):
        calls.append((n, effort))
        if n == 2:                                       # the slower one: it runs until the other's plan is taken
            assert cancel is not None and cancel.wait(10), "the first plan did not stop the second designer"
            return {"n": n, "effort": effort, "wall_s": 1.0, "tokens": 50000, "cost_usd": 0.1, "valid": None, "target": None,
                    "stop": False, "stopped": False, "cancelled": True, "plan": None, "design": None}
        _time.sleep(0.2)
        out = d_ / "fast" / apt / str(n) / "result"
        out.mkdir(parents=True, exist_ok=True)
        (out / "V1.layout.json").write_text(json.dumps(JP.plan_of(b1, "A")), encoding="utf-8")
        return {"n": n, "effort": effort, "wall_s": 0.2, "tokens": 100000, "cost_usd": 0.3, "valid": True, "target": True,
                "stop": False, "stopped": False, "plan": f"fast/{apt}/{n}/result/V1.layout.json", "design": None}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    run_doc = {"steps": {}, "problems": []}
    step = FD.run(d, job, run_doc)
    assert sorted(calls) == [(1, "low"), (2, "low")], "no retry at medium: a plan reached TARGET"
    r = run_doc["fast"]["apartments"][APT]
    assert r["kept"] == 1 and r["staged"] and r["side_by_side"] == 2 and [t["n"] for t in r["attempts"]] == [1, 2]
    assert step["plans"] == 1 and step["tokens"] == 150000 and step["cost_usd"] == 0.4
    rep = json.loads((d / "agent" / "report.json").read_text(encoding="utf-8"))
    assert "stopped when another designer's plan was taken" in json.dumps(rep)


def test_the_retry_at_medium_waits_for_every_designer_of_the_first_round(env, monkeypatch):
    import time as _time
    p = env
    jid, job = parallel_job(p, [APT])
    d = J.job_dir(p, jid)
    b1 = PJ.apartment_brief(p, "S1", APT)
    times = {}

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs, cancel=None):
        times[n] = [_time.time(), None, effort, cancel is not None]
        _time.sleep({1: 0.1, 2: 0.6}.get(n, 0.0))        # the second designer of the first round is still running
        out = d_ / "fast" / apt / str(n) / "result"
        out.mkdir(parents=True, exist_ok=True)
        (out / "V1.layout.json").write_text(json.dumps(JP.plan_of(b1, "A")), encoding="utf-8")
        times[n][1] = _time.time()
        return {"n": n, "effort": effort, "wall_s": 1.0, "valid": True, "target": n == 3, "stop": False, "stopped": False,
                "plan": f"fast/{apt}/{n}/result/V1.layout.json", "design": None}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    run_doc = {"steps": {}, "problems": []}
    FD.run(d, job, run_doc)
    assert sorted(times) == [1, 2, 3] and times[3][2] == "medium" and times[1][2] == times[2][2] == "low"
    assert times[3][0] >= times[2][1] >= times[1][1], "the retry started only when both had ended"
    assert times[1][3] and times[2][3] and not times[3][3]
    assert run_doc["fast"]["apartments"][APT]["kept"] == 3


def test_a_usage_stop_of_one_designer_ends_the_retry(env, monkeypatch):
    p = env
    jid, job = parallel_job(p, [APT])
    d = J.job_dir(p, jid)
    calls = []

    def fake_attempt(d_, job_, apt, n, effort, limit, existing, procs, cancel=None):
        calls.append(n)
        return {"n": n, "effort": effort, "wall_s": 1.0, "valid": None, "target": None, "stop": n == 1, "stopped": False,
                "error": "the designer stopped on a usage or credit limit" if n == 1 else None, "plan": None}
    monkeypatch.setattr(FD, "attempt", fake_attempt)
    step = FD.run(d, job, {"steps": {}, "problems": []})
    assert sorted(calls) == [1, 2] and step.get("stop") is True


def test_a_designer_that_is_told_to_stop_ends_its_process(tmp_path, monkeypatch):
    import sys as _sys
    import threading as _threading
    import time as _time
    monkeypatch.setattr(FD, "command", lambda *a: [_sys.executable, "-c", "import time; time.sleep(60)"])
    cancel = _threading.Event()
    procs: dict = {}
    _threading.Timer(1.0, cancel.set).start()
    t0 = _time.time()
    rec = FD.attempt(tmp_path, {"fast": {}}, "F1-01", 2, "low", 4.0, [], procs, cancel=cancel)
    assert rec["cancelled"] is True and rec["stopped"] is False and rec["plan"] is None and _time.time() - t0 < 20
    assert procs == {} and rec["folder"] == "fast/F1-01/2"
