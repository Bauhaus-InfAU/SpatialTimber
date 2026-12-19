"""The architect as an id in stored data (`stc_studio.architect`): the role is written, the word of before 2026-12-20
is read as the role in every format that held it, and no stored file is rewritten by reading it.

Only folders of `tmp_path`. No server and no agent are started.
"""
from __future__ import annotations

import json

from stc_studio import architect as AR
from stc_studio import edits as ED
from stc_studio import project as PJ
from stc_studio import runner as RN
from stc_studio import settings as ST
from stc_studio import window_cards as WC
from stc_studio import windows as W

OLD = AR.OLD[0]      # the old word, never written out in this repository


def test_the_role_is_written_and_the_old_word_is_read_as_it():
    assert AR.ARCHITECT == "architect" and AR.KEY == "architect" and OLD != AR.ARCHITECT and len(AR.OLD) == 1
    assert AR.is_architect("architect") and AR.is_architect(OLD)
    assert not AR.is_architect("auto") and not AR.is_architect({"card": "O1"}) and not AR.is_architect(None)
    assert AR.read(OLD) == "architect" and AR.read("architect") == "architect" and AR.read("auto") == "auto"
    card = {"card": "O7"}
    assert AR.read(card) is card and AR.read(None) is None
    job = {"kind": "job", "job": "J3", "option": "A"}
    assert AR.read_by({"kind": OLD}) == {"kind": "architect"} and AR.read_by(job) is job and AR.read_by(None) is None
    assert AR.read_agent({"name": OLD, "model": None}) == {"name": "architect", "model": None}
    claude = {"name": "claude-code", "model": "opus"}
    assert AR.read_agent(claude) is claude and AR.read_agent(None) is None
    assert AR.said({"architect": "new"}) == "new" and AR.said({OLD: "old"}) == "old" and AR.said({"turn": 3}) is None
    assert AR.said({"architect": "new", OLD: "old"}) == "new" and AR.said(None) is None


def test_every_writer_names_the_role():
    assert ED.AGENT == "architect" and ST.ARCHITECT is AR.ARCHITECT and ST.OLD_ARCHITECT is AR.OLD
    assert WC._by("architect") == "the architect" and WC._by(OLD) == "the architect"


def test_an_old_windows_file_is_read_with_the_role_and_stays_as_written(tmp_path):
    p = tmp_path / "proj"
    (p / "windows").mkdir(parents=True)
    f = p / "windows" / "B1.json"
    win = {"id": "W1", "floor": 1, "side": "S", "line": -16, "from": 0, "to": 2, "sill_m": None, "head_m": None, "at": "t"}
    doc = {"format": W.FORMAT, "building": "B1", "next": 4,
           "windows": [dict(win, by=OLD), dict(win, id="W2", by="auto"), dict(win, id="W3", by={"card": "O2"})],
           "history": [{"at": "t", "by": OLD, "op": "add", "id": "W1", "floor": 1}],
           "auto": {"runs": [{"id": "A1", "at": "t", "by": OLD, "action": "off"}]}}
    raw = json.dumps(doc).encode("utf-8")
    f.write_bytes(raw)
    got = W.load(p, "B1")
    assert [w["by"] for w in got["windows"]] == ["architect", "auto", {"card": "O2"}]
    assert got["history"][0]["by"] == "architect" and got["auto"]["runs"][0]["by"] == "architect"
    assert f.read_bytes() == raw, "reading writes nothing"


def test_an_old_answer_still_gives_the_architects_own_message():
    q = {"n": 1, "question": "Which hall?", "answer": {"key": "B", "title": "the hall one", "text": None, "via": "chat", "turn": 4}}
    old = RN.answer_message(dict(q, answer=dict(q["answer"], **{OLD: "J8: the hall one"})), 1)
    new = RN.answer_message(dict(q, answer=dict(q["answer"], architect="J8: the hall one")), 1)
    assert old == new and "the architect's own message there: \"J8: the hall one\"" in new


def test_an_old_subdivision_says_the_architect_edited_it(tmp_path, monkeypatch):
    p = tmp_path / "proj"
    d = PJ.subdivision_dir(p, "S2")
    d.mkdir(parents=True)
    f = d / PJ.SUBDIVISION_FILE
    for by, want in (({"kind": OLD}, {"kind": "architect"}), ({"kind": "architect"}, {"kind": "architect"}), (None, {"kind": "architect"}),
                     ({"kind": "job", "job": "J3", "option": "A"}, {"kind": "job", "job": "J3", "option": "A"})):
        raw = json.dumps({"edited": {"by": by} if by is not None else {}}).encode("utf-8")
        f.write_bytes(raw)
        assert PJ._edited_by(p, "S2") == want and f.read_bytes() == raw
