"""One verdict of a plan (`stc_studio.verdict`): what a design agent's `tools/try.py` says in its headline is what the
studio's judge (`stc.floorplan.compliance.Judge`) says of the same plan under the same brief, files and zones.

The three plans of `EVIDENCE` are drawings a design agent made under the Bavarian criteria in January 2027: the tools'
check called each "valid, target met" although its loggia missed its row of the zone list. The other plans are the
measured fixtures of `zones_fixtures/`. Nothing here starts an agent; the plans are measured in this process.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import text as TX
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import extra_checks as EX
from stc.floorplan import projectchecks as PC
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z
from stc_studio import changecmd as CC
from stc_studio import comply as CP
from stc_studio import criteria_checks as CK
from stc_studio import edits as ED
from stc_studio import fastdesign as FD
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import overlay as OV
from stc_studio import regulations as RG
from stc_studio import reuse as RU
from stc_studio import sheet as SH
from stc_studio import try_tool as TT
from stc_studio import verdict as VD
from stc_studio import zonefile as ZF

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ZFX = Path(__file__).resolve().parent / "zones_fixtures"
FIXTURES = ("J1_F1-04", "J1_F1-05", "J1_F1-06", "J1_F1-07", "REG_F2-02")
BAV = "bavaria-wfb-2023"
APT = "T"
DEPTH = "Loggia: depth (clear width) 1.25 m, at least 1.5 m"


def _brief(bid: str, kind: str, rows: list[str], edges, wall, entrance) -> dict:
    keys = ("kind", "side", "line", "from", "to")
    return {"format": "floorplan-designer-brief@1", "id": bid, "grid_m": 0.625, "outline": {"rows": rows},
            "edges": [dict(zip(keys, e)) for e in edges], "entrance_wall": [dict(zip(keys[1:], w)) for w in wall],
            "default_entrance": entrance, "apartment_type": kind}


def _plan(bid: str, legend: dict, grid: list[str], doors: dict, opens: dict) -> dict:
    """`doors`: {"room<from": [points]}, `opens`: {"ab": [points]}."""
    return {"shape_id": bid, "variant": "A", "concept": "t", "legend": legend, "grid": grid,
            "doors": [{"room": k[0], "from": "entrance" if k[2:] == "*" else k[2:], "at": at} for k, ats in doors.items() for at in ats],
            "open": [{"rooms": list(k), "at": at} for k, ats in opens.items() for at in ats]}


def evidence() -> dict:
    """{name: (brief, plan, the problems the agent must be told)}."""
    a = (_brief("E1", "3r", ["." * 12] * 10 + ["." * 9 + "###"] * 10,
                [("facade", "N", 20, 0, 12), ("facade", "S", 0, 0, 9), ("facade", "W", 0, 0, 20), ("core", "E", 9, 0, 10), ("core", "S", 10, 9, 12),
                 ("party", "E", 12, 10, 20)], [("E", 9, 7, 10), ("S", 10, 9, 12)], [[9.5, 10], [10.5, 10], [11.5, 10]]),
         _plan("E1", {"a": "Children", "b": "Bedroom", "c": "Bathroom", "d": "Corridor", "e": "Kitchen", "f": "Living room", "z": "Loggia"},
               ["aaaaaabbbbbb"] * 6 + ["ccccddbbbbbb"] * 2 + ["ccccdddddddd"] * 2 + ["eeeefffff###"] * 4 + ["fffffffff###"] * 4 + ["zzzzzzzzz###"] * 2,
               {"a<d": [[4.5, 14], [5.5, 14]], "b<d": [[9.5, 12], [10.5, 12]], "c<d": [[4, 11.5], [4, 12.5]], "f<d": [[5.5, 10], [6.5, 10]],
                "d<*": [[9.5, 10], [10.5, 10]], "z<f": [[4.5, 2], [5.5, 2]]},
               {"ef": [[x + 0.5, 6] for x in range(4)] + [[4, y + 0.5] for y in range(6, 10)]}),
         [DEPTH])
    b = (_brief("E2", "4r", ["#" * 10 + "." * 9] * 10 + ["." * 19] * 10,
                [("facade", "N", 20, 10, 19), ("facade", "E", 19, 0, 20), ("facade", "S", 0, 0, 19), ("core", "N", 10, 0, 10), ("party", "W", 10, 10, 20),
                 ("party", "W", 0, 0, 10)], [("N", 10, 0, 10)], [[5.5, 10], [6.5, 10]]),
         _plan("E2", {"a": "Bedroom", "b": "Corridor", "c": "Children", "d": "Children", "e": "Bathroom", "f": "Living room", "g": "Kitchen", "z": "Loggia"},
               ["##########aaaaaaaaa"] * 6 + ["##########bbccccccc"] * 4 + ["bbbbbbbbbbbbddddddd"] * 2 + ["eeeeefffffffddddddd"] * 3 + ["ggggffffffffffffzzz"] * 5,
               {"a<b": [[10.5, 14], [11.5, 14]], "c<b": [[12, 10.5], [12, 11.5]], "d<b": [[12, 8.5], [12, 9.5]], "e<b": [[3.5, 8], [4.5, 8]],
                "b<*": [[5.5, 10], [6.5, 10]], "z<f": [[16, 1.5], [16, 2.5]]},
               {"fg": [[4, y + 0.5] for y in range(5)], "bf": [[x + 0.5, 8] for x in range(5, 12)]}),
         ["Loggia: area 5.85938 m2, at least 6 m2"])
    c = (_brief("E3", "2r", ["." * 9] * 10 + ["." * 7 + "##"] * 10,
                [("facade", "N", 20, 0, 9), ("facade", "S", 0, 0, 7), ("core", "E", 9, 10, 20), ("party", "E", 7, 0, 10), ("party", "S", 10, 7, 9),
                 ("party", "W", 0, 0, 20)], [("E", 9, 10, 13)], [[9, 10.5], [9, 11.5]]),
         _plan("E3", {"a": "Bedroom", "b": "Bathroom", "c": "Corridor", "d": "Kitchen", "e": "Living room", "z": "Loggia"},
               ["aaaaaaaaa"] * 4 + ["bbbbbcccc"] * 4 + ["dddddcccc"] * 2 + ["dddddcc##"] * 2 + ["eeeeecc##"] + ["eeeeeee##"] * 5 + ["zzzzzzz##"] * 2,
               {"a<c": [[5.5, 16], [6.5, 16]], "b<c": [[5, 12.5], [5, 13.5]], "c<*": [[9, 10.5], [9, 11.5]], "z<e": [[2.5, 2], [3.5, 2]]},
               {"de": [[x + 0.5, 8] for x in range(5)], "ce": [[5.5, 7], [6.5, 7]]}),
         [DEPTH, "Loggia: area 5.46875 m2, at least 6 m2"])
    return {"E1": a, "E2": b, "E3": c}


EVIDENCE = evidence()


def fixture_plan(n: str) -> tuple[dict, dict]:
    return tuple(json.loads((ZFX / f"{n}.{k}.json").read_text(encoding="utf-8")) for k in ("brief", "layout"))


def all_plans() -> dict:
    return dict({k: v[:2] for k, v in EVIDENCE.items()}, **{n: fixture_plan(n) for n in FIXTURES})


def agent_folder(job: Path, texts: dict, brief: dict) -> Path:
    """The parts of a job's agent folder the try tool reads: the apartment's brief, the four files, the zone list."""
    root = job / "agent"
    for d in (root / "design", root / "apts" / APT / "design"):
        d.mkdir(parents=True, exist_ok=True)
        for n, t in texts.items():
            (d / n).write_text(t, encoding="utf-8", newline="")
    (root / "apts" / APT / "brief.json").write_text(json.dumps(brief), encoding="utf-8")
    z = root / "apts" / APT / "zones.md"
    z.write_bytes(Z.master_path().read_bytes())
    ZF.write(z, DF.load(root / "design"))
    (root / "zones.md").write_bytes(z.read_bytes())
    return root


def tried(root: Path, plan: dict, n: int = 1) -> dict:
    doc = TT.try_plan(TT.Inputs(root, APT), f"attempts/{APT}/{n}.layout.json", plan, True)
    assert doc["picture_error"] is None
    return doc


def words(doc: dict) -> str:
    return TT.summary_text({"plan": doc["plan"], "apartment": APT, "state": "done", "doc": doc, "json": "x.json"})


def judge_of(root: Path, brief: dict, plan: dict, files: dict | None = None) -> dict:
    """The studio's verdict by its own way: a fresh measurement, then the judge."""
    files = files if files is not None else DF.load(root / "apts" / APT / "design")
    zones = Z.load_for(root / "apts" / APT)
    return CO.Judge(files, zones).judge(CO.facts_of(brief, plan, files, zones))


def agree(doc: dict, v: dict) -> None:
    """The headline, the JSON's verdict and the failed lines are the judge's."""
    good = doc["verdict"]["valid"] is True and doc["verdict"]["target_met"] is True
    assert good is v["complies"] and ("Valid, target met" in words(doc).splitlines()[0]) is v["complies"]
    assert doc["check"]["valid"] == v["valid"] and (doc["check"]["target"] is True) is v["complies"]
    assert [f["id"] for f in doc["verdict"]["failed"]] == [f["id"] for f in v["failed"]]
    assert bool(doc["problems"]) is (not v["complies"])


@pytest.fixture(autouse=True)
def no_shaft_pick(monkeypatch):
    """Without the choice of a wet room's furniture by its shaft: one plan here takes 14 s with it, and both sides of
    every comparison are measured alike."""
    from stc.floorplan import shaft_pick as SP
    monkeypatch.setattr(SP, "enabled", lambda: False)


@pytest.fixture(scope="module")
def standard() -> dict:
    return {f"{f}.md": (DF.master_dir() / f"{f}.md").read_text(encoding="utf-8") for f in DF.FILES}


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    return JP.make_project(tmp_path_factory.mktemp("verdict") / "p1", JP.t2core())


@pytest.fixture(scope="module")
def bavaria(project, standard) -> dict:
    cards, probs = CC.check(project, RG.changes_of(RG.get(BAV), "criteria"), None, CC.MAX_HELD)
    assert probs == []
    return dict(standard, **{"criteria.md": CP.edited(CP.criteria_text(project), [CC._edit_of(c) for c in cards])})


# ------------------------------------------------------------------------------------------- the agents' check --

@pytest.mark.parametrize("name", sorted(EVIDENCE))
def test_a_loggia_that_misses_its_row_is_not_on_target(name, standard, tmp_path):
    brief, plan, problems = EVIDENCE[name]
    doc = tried(agent_folder(tmp_path / "J1", standard, brief), plan)
    # the tools' own check passes it, which is what the agents were told
    assert doc["check"]["studio"]["checker"] == {"valid": True, "target": True}
    assert (doc["verdict"]["valid"], doc["verdict"]["target_met"], doc["verdict"]["words"]) == (True, False, "valid, target not met")
    assert [(p["text"], p["room"]) for p in doc["problems"]] == [(t, "z") for t in problems]
    text = words(doc)
    assert text.splitlines()[0].endswith("Valid, target not met") and all(f"   - {t}  [room z]" in text for t in problems)
    agree(doc, judge_of(tmp_path / "J1" / "agent", brief, plan))


def test_the_studios_own_checks_and_a_storage_room_under_the_bavarian_set(bavaria, tmp_path):
    brief, plan = fixture_plan("J1_F1-07")
    root = agent_folder(tmp_path / "J1", bavaria, brief)
    doc = tried(root, plan)
    living = next(p["text"] for p in doc["problems"] if p["text"].startswith("Apartment living area: "))
    v = judge_of(root, brief, plan)
    why = next(f["why"] for f in v["failed"] if f["id"] == EX.AREA)
    assert " is above " in living and " for 4 rooms" in living and why == living.replace(": ", ": not met (", 1) + ")"
    agree(doc, v)
    # no line the studio judges is left to the agent, met or not
    left = words(doc).split("judge them yourself: ")[1].splitlines()[0] if "judge them yourself" in words(doc) else ""
    assert not [i for i in EX.ids() if EX.title_of(i) in left]
    lines = {x["id"]: x for x in doc["check"]["lines"] if x["file"] == "criteria"}
    assert {lines[i]["verdict"] for i in EX.ids() if i in lines} <= {"met", "not met"} and lines[EX.AREA]["by"] == "studio"

    # a storage room that misses its row: only the part not met, with the number and the limit
    brief, plan = fixture_plan("REG_F2-02")
    root = agent_folder(tmp_path / "J2", bavaria, brief)
    doc = tried(root, plan)
    assert [(p["text"], p["room"]) for p in doc["problems"]] == [("Largest loggia: Loggia 'g' has 7.03 m², above 5 m² for 2 rooms", "g")]
    agree(doc, judge_of(root, brief, plan))
    # the same plan where the zone list asks a storage room of 9 m²
    zones = Z.load_for(root / "apts" / APT)
    for t in zones["types"]:
        if t["name"] == "Storage room":
            t["min_area_m2"] = 9.0
    f = DF.load(root / "design")
    rf, zl = VD.in_force(f, zones)
    chk = VD.check(brief, plan, f, zones, TL.run_measure(brief, plan, zl, files=rf))
    summ = ED.check_summary(chk, f, {"failures": []}, plan)
    assert [p["text"] for p in summ["problems"] if p["text"].startswith("Storage room: ")][0].endswith(" m2, at least 9 m2")
    assert summ["target_met"] is False


@pytest.mark.parametrize("which", ["standard", "bavaria"])
def test_the_headline_is_the_judges_verdict_for_every_plan(which, request, tmp_path):
    texts = request.getfixturevalue(which)
    seen = set()
    for n, (name, (brief, plan)) in enumerate(all_plans().items()):
        root = agent_folder(tmp_path / f"J{n}", texts, brief)
        doc = tried(root, plan)
        v = judge_of(root, brief, plan)
        agree(doc, v)
        seen.add(v["complies"])
    assert seen == ({True, False} if which == "standard" else {False})


def test_a_plan_that_fails_a_rule_and_one_that_does_not_parse(standard, tmp_path):
    brief, plan = fixture_plan("J1_F1-04")
    root = agent_folder(tmp_path / "J1", standard, brief)
    for bad in (dict(plan, doors=plan["doors"][2:]), dict(plan, legend=dict(plan["legend"], **{next(iter(plan["legend"])): "Sauna"}))):
        doc = tried(root, bad)
        v = judge_of(root, brief, bad)
        assert v["complies"] is False and doc["verdict"]["target_met"] is not True
        assert doc["verdict"]["valid"] == v["valid"] and "Valid, target met" not in words(doc)


def test_a_line_whose_words_no_check_reads_any_more_stays_with_the_agent(standard, tmp_path):
    text = standard["criteria.md"]
    line = next(x for x in DF.parse(text, "criteria") if x["id"] == "max-corners" and x["ticked"])
    texts = dict(standard, **{"criteria.md": text.replace(line["sentence"], "Rooms have at most **3** corners, whatever else holds.", 1)})
    brief, plan = fixture_plan("J1_F1-04")
    root = agent_folder(tmp_path / "J1", texts, brief)
    doc = tried(root, plan)
    row = next(x for x in doc["check"]["lines"] if x["id"] == "max-corners")
    assert row["covered"] is False and row["verdict"] is None and "no longer holds" in row["why"]
    assert len(doc["verdict"]["judge"]) >= 1 and "judge them yourself" in words(doc)
    agree(doc, judge_of(root, brief, plan))


def test_an_approved_project_check_is_judged_and_writes_only_into_the_job_folder(project, standard, tmp_path, monkeypatch):
    brief, plan = fixture_plan("J1_F1-04")
    text = standard["criteria.md"].rstrip("\n") + "\n- [x] **Quiet kitchen.** The kitchen has at least **8 m²**. <!-- id: quiet-kitchen -->\n"
    root = agent_folder(project / "jobs" / "J9", dict(standard, **{"criteria.md": text}), brief)
    x = next(y for y in DF.parse(text, "criteria") if y["id"] == "quiet-kitchen")
    tool = project / "toolbox" / "checks" / "L1" / "tool.py"
    tool.parent.mkdir(parents=True)
    tool.write_text("# a check\n", encoding="utf-8")
    CK.save(project, {"format": CK.FORMAT, "checks": {"L1": {"id": "L1", "line": x["id"], "text": x["text"], "decision": "approved"}}, "last": None})
    value = {"met": False, "words": "the kitchen has 5.9 m²"}
    monkeypatch.setattr(PC, "RUN", lambda f, items, work: {"items": [{"key": it["key"], "value": dict(value)} for it in items]})
    try:
        doc = tried(root, plan)
        assert [p["text"] for p in doc["problems"]] == ["Quiet kitchen: the kitchen has 5.9 m², by the project check L1:check"]
        assert doc["verdict"]["target_met"] is False and "Quiet kitchen" not in " ".join(doc["verdict"]["judge"])
        assert not (tool.parent / "values").exists() and list((root / "apts" / APT / "work" / "try" / ".checks").rglob("*.json"))
        assert "quiet-kitchen" not in JF.judge_text(root, DF.load(root / "design"))
        value["met"] = True
        doc = tried(root, plan, n=2)
        assert doc["problems"] == [] and doc["verdict"]["target_met"] is True
        # a check that gives no verdict never counts as met
        value.pop("met")
        doc = tried(root, plan, n=3)
        assert doc["verdict"]["target_met"] is False and doc["problems"][0]["text"].startswith("Quiet kitchen: no verdict (")
    finally:
        CK.record_path(project).unlink()


# ------------------------------------------------------------------------------------- the same verdict elsewhere --

def test_the_lines_the_studio_judges_are_not_left_to_the_agent_in_the_task(bavaria, tmp_path):
    root = agent_folder(tmp_path / "J1", bavaria, fixture_plan("REG_F2-02")[0])
    files = DF.load(root / "design")
    assert not [i for i in EX.ids() if i in JF.judge_text(root, files)] and "judge_text" in JF.write_agent.__code__.co_names


def _job(project: Path, jid: str, brief: dict, plan: dict, check: dict, standard: dict) -> str:
    d = project / "jobs" / jid
    agent_folder(d, standard, brief)
    base = d / "result" / "plans" / APT
    base.mkdir(parents=True)
    (d / "job.json").write_text(json.dumps({"id": jid, "kind": "design", "subdivision": "S1", "apartments": [{"id": APT}]}), encoding="utf-8")
    (base / "A.layout.json").write_text(json.dumps(plan), encoding="utf-8")
    (base / "A.check.json").write_text(json.dumps(check), encoding="utf-8")
    return f"{jid}/{APT}/A"


def test_the_done_card_the_sheet_the_performance_row_and_the_archive(project, standard):
    brief, plan, _ = EVIDENCE["E1"]
    files = DF.load(DF.master_dir())
    m = ED.measure(brief, plan, files, Z.load())
    assert (m["check"]["valid"], m["check"]["target"]) == (True, False)
    old = TL.check_plan(brief, plan, files)                 # a check file written before: the tools' own words
    assert (old["valid"], old["target"]) == (True, True) and "studio" not in old
    for jid, chk in (("J71", m["check"]), ("J72", old)):
        s = J.plan_summary(project, _job(project, jid, brief, plan, chk, standard))
        assert (s["valid"], s["target"], s["check"], s["unmet"]) == (True, False, "valid, target not met", [{"id": "loggia", "name": "Loggia"}]), jid
        d = OV.Design(APT, s["proposal"], m["values"], plan, brief, check=chk)
        assert OV.check_verdict(d) == (True, False)
        issues, _items = OV._check(d, None, None, files, None)
        assert [x["words"] for x in issues] == [DEPTH]
    assert J.checked_words(project, [f"J71/{APT}/A"]) == "checked by the tools: 1 of 1 valid, 0 meet the target; no review"
    # the archive keeps the tools' own verdict, which its health check makes again and compares
    a = VD.for_archive(m["check"])
    assert (a["valid"], a["target"]) == (True, True) and a["studio"]["complies"] is False and VD.for_archive(old) is old
    # a line of the studio's own checks left open by an old check file, judged for the sheet: the row says the same
    row = {"target": True, "check": "valid, target met", "unmet": [], "source": None}
    good = {"valid": True, "target": True, "lines": [{"file": "criteria", "id": EX.AREA, "verdict": "not met", "why": "w", "by": "studio"}]}
    SH._agree(row, good, project / "jobs" / "J71")
    assert row["target"] is False and row["check"] == "valid, target not met" and [u["id"] for u in row["unmet"]] == [EX.AREA]


def test_a_fast_design_below_the_studios_verdict_is_not_taken_as_staged(project, standard, monkeypatch):
    brief, plan, _ = EVIDENCE["E1"]
    d = project / "jobs" / "J73"
    agent_folder(d, standard, brief)
    f = d / "fast" / APT / "1" / "result" / "V1.layout.json"
    f.parent.mkdir(parents=True)
    f.write_text(json.dumps(plan), encoding="utf-8")
    assert FD.studio_verdict(d, APT, f) == {"valid": True, "target": False, "missed": ["loggia"]}
    good_brief, good = fixture_plan("J1_F1-04")
    (d / "agent" / "apts" / APT / "brief.json").write_text(json.dumps(good_brief), encoding="utf-8")
    f.write_text(json.dumps(good), encoding="utf-8")
    assert FD.studio_verdict(d, APT, f) == {"valid": True, "target": True, "missed": []}
    assert FD.studio_verdict(d, APT, f.with_name("none.json")) == {}
    # one that fails it is tried once more, and the report says which line
    ran = []

    def attempt(d_, job, apt, n, effort, limit, existing, procs, cancel=None):
        ran.append(n)
        return {"n": n, "effort": effort, "plan": "x", "valid": True, "target": n > 1, "missed": ["loggia"] if n == 1 else [], "wall_s": 1}
    monkeypatch.setattr(FD, "attempt", attempt)
    r = FD.apartment(d, {"id": "J73", "apartments": [{"id": APT}], "fast": {}}, APT, {})
    assert ran == [1, 2] and r["kept"] == 2 and r["staged"] is True
    FD.write_report(d, {"apartments": [{"id": APT}]}, {APT: r}, {APT: ["A"]})
    assert "valid, below TARGET (not met: loggia)" in json.loads((d / "agent" / "report.json").read_text(encoding="utf-8"))["done"][0]["what"]


def test_the_quick_look_says_a_candidate_meets_the_target_only_under_the_studios_verdict():
    brief, plan, _ = EVIDENCE["E1"]
    good_brief, good = fixture_plan("J1_F1-04")
    files = DF.load(DF.master_dir())
    c = {"rank": 1, "plan": plan, "check": {"valid": True, "target_met": True, "failed": [], "judge": []}}
    RU.studio_verdict(brief, files, [c])
    assert c["check"]["target_met"] is False and "; valid, lines not met: loggia;" in RU._cand_line(c)
    c = {"rank": 1, "plan": good, "check": {"valid": True, "target_met": True, "failed": [], "judge": []}}
    RU.studio_verdict(good_brief, files, [c])
    assert "; valid, meets the target line;" in RU._cand_line(c)


# -------------------------------------------------------------------------------------------------- the sentences --

def test_the_problems_have_their_codes_in_both_languages(bavaria, tmp_path):
    brief, plan, _ = EVIDENCE["E3"]
    files = DF.load(DF.master_dir())
    m = ED.measure(brief, plan, files, Z.load(), furniture=True)
    s = ED.check_summary(m["check"], files, m["detail"], plan)
    assert [p["code"] for p in s["problems"]] == ["problem.zone", "problem.zone"] and s["verdict_code"]["code"] == "verdict.valid.no_target"
    assert [TX.say(p["code"], p["params"], "de") for p in s["problems"]] == [
        "Loggia: Tiefe (lichte Breite) 1,25 m, mindestens 1,5 m", "Loggia: Fläche 5,46875 m², mindestens 6 m²"]
    brief, plan = fixture_plan("REG_F2-02")
    root = agent_folder(tmp_path / "J1", bavaria, brief)
    f = DF.load(root / "design")
    m = ED.measure(brief, plan, f, Z.load(), furniture=True)          # the master's list given: the project's table decides
    (p,) = ED.check_summary(m["check"], f, m["detail"], plan)["problems"]
    assert p["code"] == "problem.line.why" and p["line"] == EX.LOGGIA_MAX
    assert TX.say(p["code"], p["params"], "de") == "Größte Loggia: Loggia „g“ mit 7,03 m², Höchstwert 5 m² für 2 Zimmer"


def test_why_a_zone_is_entered_wrongly_is_said_in_german():
    from stc.text import checkwords as CW

    def de(why):
        (m,) = CW.why_codes(why)
        assert m["text"] == why and m["code"], why
        return TX.say(m["code"], m["params"], "de")
    assert de("entered from 'e' (Bedroom), the line asks for the Living room or Studio") == \
        "Zugang von „e“ (Schlafzimmer), das Kriterium verlangt den Zugang von: Wohnzimmer oder Wohn- und Schlafraum"
    assert de("no door of the plan leads into 'z'; the line asks for an entry from the Living room") == \
        "keine Tür führt in „z“; das Kriterium verlangt den Zugang von: Wohnzimmer"
    assert de("no door of the plan leads into 'z'; the line asks for an entry from the Living room or Studio") == \
        "keine Tür führt in „z“; das Kriterium verlangt den Zugang von: Wohnzimmer oder Wohn- und Schlafraum"
    assert de("no door of the plan leads into 's' (nor an opening); the line asks for an entry from the Corridor") == \
        "weder Tür noch Öffnung führt in „s“; das Kriterium verlangt den Zugang von: Flur"
    assert de("no door of the plan leads into 'z' (nor an opening); the line asks for an entry from the Living room or Studio") == \
        "weder Tür noch Öffnung führt in „z“; das Kriterium verlangt den Zugang von: Wohnzimmer oder Wohn- und Schlafraum"
    # a line of the studio's own checks that gave no verdict
    f = {"id": EX.AREA, "title": "Apartment living area", "why": "the plan's rooms were not measured", "rules": [], "kind": "own", "no_verdict": True,
         "parts": ["the plan's rooms were not measured"]}
    from stc.text import reasons as RS
    (p,) = RS.problem_codes({"failed": [f], "failures": []}, lambda ch: None)
    assert p["text"] == "Apartment living area: no verdict (the plan's rooms were not measured)" and p["code"] == "problem.line.no_verdict"
    assert TX.say(p["code"], p["params"], "de").startswith("Wohnfläche der Wohnung: kein Ergebnis (")
