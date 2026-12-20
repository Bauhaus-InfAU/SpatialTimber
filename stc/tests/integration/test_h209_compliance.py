"""H209 task 2: the facts of a placed plan and the judge (`tools.facts_of`, `tools.judge`), the archive against a
project's files from stored facts (`tools.archive_compliance`, `stc archive facts`), equal to a fresh check
(`stc.archive.refill.judge`: `run_measure` and `check_plan`) under the master's files, a threshold changed and a line
unticked. Runs the Furnisher (the set in force)."""
import copy
import json
import subprocess
import sys
from pathlib import Path

import pytest

import archive_copy as AC
from stc import config
from stc.archive import refill as RF
from stc.floorplan import brief as B
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import reuse as RU
from stc.floorplan import tools as T

HOME = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
# archive interiors (the drawing's hash, as reuse takes it): complying with a fallback piece; complying without; failing
# only on bedroom-largest (BEDL; the gate D1a then fails as the plan is not valid, so the furniture line is not met with
# it); failing the furniture threshold with a living room that lacks its dining table. The two failing ones are removed
# from the archive by the clean-archive removal (IN68, IN71, H257): they are fixtures (`h209_fixtures/`, their brief and
# plan as `compliance.plan_on_own_shape` placed them on the archive of b542856c), staged where the archive is judged.
COMPLIES_FALLBACK = "7b0cca1f5645aee79b82a2f1ee1543cdedce3a0ac022df7609d310c39e504984"
COMPLIES = "5f809e43a112a05101ac8a10d91a71201b07f55655e59c60305031b590c3e30d"
BEDROOM_ONLY = "862810ce255b7fbb25c4edf7201a16f07ed36bfca24f65deab5fd33c255db4ca"
DINING = "80c6cc4f8f72af524da16d7aa69e5444877bb68b8d2311bc70fa7a865bce8365"
IN_ARCHIVE = [COMPLIES_FALLBACK, COMPLIES]
FIXTURES = {BEDROOM_ONLY: "bedroom_only", DINING: "dining"}
HASHES = [COMPLIES_FALLBACK, COMPLIES, BEDROOM_ONLY, DINING]
FIELDS = ("outcome", "valid", "target", "failed", "rules_failed", "failures", "furniture")


def fixture(h: str) -> dict:
    return json.loads((Path(__file__).with_name("h209_fixtures") / f"{FIXTURES[h]}.json").read_text(encoding="utf-8"))


def master():
    return DF.load(DF.master_dir())


def threshold_85():
    f = master()
    x = next(x for x in f["criteria"] if x["id"] == "furniture-quality-threshold")
    x["text"], x["sentence"], x["bold"] = x["text"].replace("**90**", "**85**"), x["sentence"].replace("**90**", "**85**"), ["85"]
    return f


def untick(lid):
    f = master()
    next(x for x in f["criteria"] if x["id"] == lid)["ticked"] = False
    return f


@pytest.fixture(scope="module")
def rows():
    rs = {r["id"]: r for r in CO.archive_interiors(HOME, IN_ARCHIVE)}
    assert set(rs) == set(IN_ARCHIVE) and not any(r.get("left_out") for r in rs.values())
    rs.update({h: fixture(h)["row"] for h in FIXTURES})
    return rs


@pytest.fixture(scope="module")
def placed(rows):
    briefs = {}
    out = {h: CO.plan_on_own_shape(rows[h], HOME, briefs) for h in IN_ARCHIVE}
    out.update({h: (fixture(h)["brief"], fixture(h)["plan"]) for h in FIXTURES})
    return out


@pytest.fixture(scope="module")
def facts(placed):
    return {h: T.facts_of(b, p, master()) for h, (b, p) in placed.items()}


def test_facts_are_plain_json_and_name_their_keys(facts):
    for h, f in facts.items():
        assert json.loads(json.dumps(f)) == f
        assert f["format"] == CO.FACTS_FORMAT and f["furniture_set"] == T.FURNITURE_SET and f["stamp"] == T.tools_stamp()["id"]
        assert f["zones_key"] == CO.zones_key(CO.zones_in_force(master()))
        assert f["meas"]["m"]["apartment"]["furn2"]["score"] is not None


@pytest.mark.parametrize("which", ["master", "threshold_85", "untick_bedroom_largest"])
def test_judge_from_facts_equals_a_fresh_check(which, placed, facts):
    files = {"master": master, "threshold_85": threshold_85, "untick_bedroom_largest": lambda: untick("bedroom-largest")}[which]()
    for h, (b, p) in placed.items():
        v = T.judge(facts[h], files)
        res, _run, _c = RF.judge(b, p, files)
        assert {k: v[k] for k in FIELDS} == {k: res[k] for k in FIELDS}, (which, h)
        assert v["ruleset"] == res["ruleset"]


def test_the_verdicts_and_their_words(facts):
    files = master()
    v = T.judge(facts[COMPLIES_FALLBACK], files)
    assert v["outcome"] == "complies" and v["verdict"] == "valid" and v["complies"] and v["fallbacks"]
    assert all(x["words"] and x["room"] for x in v["fallbacks"])
    v = T.judge(facts[BEDROOM_ONLY], files)
    assert v["outcome"] == "fails" and [x["id"] for x in v["failed"]] == ["bedroom-largest", "furniture-quality-threshold"]
    assert v["failed"][0]["why"].startswith("BEDL: fail") and v["rules_failed"] == ["BEDL", "D1a"] and v["furniture_fails"] is False
    assert T.judge(facts[BEDROOM_ONLY], untick("bedroom-largest"))["outcome"] == "complies"
    # 2026-12-20: the living room without its dining table is the plan under furnisher-8130eaf; under the set in force
    # (furnisher-8b81e91, the living room fallbacks) the room takes a fallback and says so, as a bathroom does
    b, p = fixture(DINING)["brief"], fixture(DINING)["plan"]
    v = T.judge(T.facts_of(b, p, files, furniture_set="furnisher-8130eaf"), files)
    assert v["outcome"] == "fails" and v["dining_table_missing"] and "furniture-quality-threshold" in [x["id"] for x in v["failed"]]
    v = T.judge(facts[DINING], files)
    living = [x for x in v["fallbacks"] if "sofa" in x["label"] or "dining table" in x["label"]]
    assert not v["dining_table_missing"] and len(living) == 1
    assert living[0]["room"] and living[0]["penalty"] and living[0]["words"] == f"{living[0]['label']}, {living[0]['penalty']:g} points off the room score"
    # other zone list or no facts: not checked, with the reason
    f = dict(facts[COMPLIES], zones_key="0" * 16)
    assert T.judge(f, files)["verdict"] == "not checked" and "zone list" in T.judge(f, files)["reason"]
    assert T.judge(None, files)["outcome"] == "not_checked"


def test_archive_compliance_builds_keeps_and_judges(tmp_path, placed, rows):
    cache = tmp_path / "facts.sqlite"
    files = master()
    # staged interiors (the stage layout of stc.archive.refill): the complying archive plan, and the two failing examples
    # (fixtures since H257; their brief as a file the stage's provenance names, for when their shape is not in the archive)
    stage = tmp_path / "stage"
    sh = {}
    for h in (COMPLIES, BEDROOM_ONLY, DINING):
        b, p = placed[h]
        res, run, c = RF.judge(b, p, files)
        key = rows[h]["outline_key"]
        kp, sym = RF.to_key_frame(p, key)
        bf = tmp_path / f"brief_{h[:8]}.json"
        bf.write_text(json.dumps(b), encoding="utf-8")
        _d, sh[h] = RF.write_stage(stage, rows[h]["shape_id"], b, kp, key, rows[h]["apt_type"], res, run, c,
                                   {"made_by": "test_h209", "brief": str(bf), "mirror_to_key_frame": sym}, "test")
    ids = IN_ARCHIVE + [sh[h] for h in (COMPLIES, BEDROOM_ONLY, DINING)]
    r1 = T.archive_compliance(files, home=HOME, hashes=ids, cache=cache, build=True, stage=stage)
    assert r1["built"]["measured"] == 5 and not r1["built"]["failed"]
    by = {(x["id"], x["source"]): x for x in r1["interiors"]}
    st = f"stage:{stage.as_posix()}"
    assert by[(COMPLIES, "archive")]["complies"] and by[(sh[COMPLIES], st)]["complies"]
    assert by[(sh[COMPLIES], st)]["variant_id"] == rows[COMPLIES]["variant_id"]
    assert by[(sh[BEDROOM_ONLY], st)]["outcome"] == by[(sh[DINING], st)]["outcome"] == "fails"
    assert r1["counts"]["complies"] == 3 and r1["counts"]["fails"] == 2 and r1["counts"]["not_checked"] == 0
    assert r1["lines"]["bedroom-largest"]["alone"] == 1 and r1["lines"]["furniture-quality-threshold"]["fails"] >= 1
    # from the cache: nothing measured, the same verdicts; under other files the facts are judged again
    r2 = T.archive_compliance(files, home=HOME, hashes=ids, cache=cache, stage=stage)
    assert r2["built"] is None
    assert [(x["id"], x["outcome"], x["failed"]) for x in r2["interiors"]] == [(x["id"], x["outcome"], x["failed"]) for x in r1["interiors"]]
    r3 = T.archive_compliance(untick("bedroom-largest"), home=HOME, hashes=ids[:2] + ids[3:], cache=cache, stage=stage)
    assert {x["id"]: x["outcome"] for x in r3["interiors"]}[sh[BEDROOM_ONLY]] == "complies"
    # an interior without facts: not checked, with the reason
    r4 = T.archive_compliance(files, home=HOME, hashes=ids[:2] + ids[3:], cache=tmp_path / "empty.sqlite", stage=stage)
    assert r4["counts"]["not_checked"] == 4 and "stc archive facts build" in r4["interiors"][0]["reason"]


def test_the_reuse_search_can_drop_non_complying_candidates_before_its_limit():
    """The call the app's reuse search makes per placed candidate (it is not changed here): facts once, then the judge
    under the project's files; a candidate whose verdict is not `complies` is dropped before the limit of evaluations."""
    files = master()
    sid = json.loads(json.dumps(CO.archive_interiors(HOME, [COMPLIES])[0]["shape_id"]))
    brief = B.from_archive(sid, HOME)
    t = RU.target_of(brief)
    designs, _left = RU._archive_designs(HOME, t, RU.normalise(None))
    kept, seen = [], 0
    designs = [d for d in designs if d["id"] == COMPLIES] + [d for d in designs if d["id"] != COMPLIES][:2]
    for d in designs:
        plan = RU.place_on(t, d["src"], "id", d.get("entrance_room"))["plan"]
        f = T.facts_of(brief, plan, files)          # stored per candidate and kept
        v = T.judge(f, files)                       # under the project's files, without measuring again
        res, _r, _c = RF.judge(brief, plan, files)
        assert v["outcome"] == res["outcome"] and v["failed"] == res["failed"]
        seen += 1
        if v["outcome"] == "complies":
            kept.append(d["id"])
    assert seen == len(designs) >= 1 and COMPLIES in kept


def test_the_command(tmp_path):
    cache = tmp_path / "c.sqlite"
    env = dict(__import__("os").environ)
    p = subprocess.run([sys.executable, "-m", "stc.cli", "archive", "facts", "status", "--home", str(HOME), "--cache", str(cache)],
                       capture_output=True, text=True, env=env, timeout=900)
    assert p.returncode == 0, p.stderr[-2000:]
    st = json.loads(p.stdout)
    # the archive's interiors judged (not left out): archive_copy.ARCHIVE_SIZES, one table for every import and removal (H257)
    assert st["facts_stored"] == 0 and st["judged_interiors"] == AC.ARCHIVE_SIZES["judged interiors"] and st["missing"] == st["judged_interiors"]
