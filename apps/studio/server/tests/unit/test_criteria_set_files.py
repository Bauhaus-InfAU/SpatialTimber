"""The criteria sets stc keeps are the studio's regulation sets (2026-12-20; `stc.archive.criteria_sets`,
`regulations.set_criteria_text`, `regulations.applied_set`).

stc judges the archive under each set's files and cannot import the studio, so it keeps a regulation set's criteria.md
as a file (`stc/src/stc/data/criteria_sets/<id>.criteria.md`). Held here: that file is exactly the standard's
criteria.md with the set's criteria cards applied. When this fails after a change of the standard's criteria or of
`regulations.json`, write the file again:

    python -c "from stc_studio import regulations as RG; from stc.archive import criteria_sets as CS; \
        [CS.criteria_path(i).write_bytes(RG.set_criteria_text(RG.get(i)).encode('utf-8')) for i in CS.ids()[1:]]"

and build the sets' facts again (`stc archive facts build`): the kept judgements are keyed by the files.

Also: how a project records the regulation set it applied (the cards of the chat), which the add writes into the
archive as `inputs.studio.criteria_set`.
"""
from __future__ import annotations

import json

from stc.archive import criteria_sets as CS
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF

from stc_studio import chat as CH
from stc_studio import comply as CP
from stc_studio import regulations as RG

BAV, BER = "bavaria-wfb-2023", "berlin-wfb-2026"


def test_every_set_but_the_standard_is_a_regulation_set_and_its_file_is_the_cards_applied_to_the_standard():
    ids = CS.ids()
    assert ids[0] == "standard" and CS.criteria_path("standard") == DF.master_dir() / "criteria.md"
    held = {d["id"] for d in RG.registry()}
    assert ids[1:] == [BAV] and set(ids[1:]) <= held
    for i in ids[1:]:
        want = RG.set_criteria_text(RG.get(i))
        assert CS.criteria_path(i).read_bytes() == want.encode("utf-8"), f"{i}: stc's kept criteria.md is not the set applied to the standard (module docstring)"
        assert "\r" not in want


def test_the_edits_are_the_cards_in_their_order_and_change_what_the_cards_say():
    d = RG.get(BAV)
    edits = RG.criteria_edits(d)
    assert len(edits) == len(d["cards"]["criteria"]) == 16
    assert edits[0] == {"cell": {"row": "Bedroom", "column": "min_area", "apartment": "all", "value": "14"}}
    assert {"id": "loggia-entry", "on": False, "add": True} in edits and {"id": "storage-room-entry", "on": True, "add": True} in edits
    master = (DF.master_dir() / "criteria.md").read_text(encoding="utf-8")
    text = RG.set_criteria_text(d)
    assert text != master and RG.set_criteria_text(d, master) == text
    files = dict(DF.load(DF.master_dir()), criteria=DF.parse(text, "criteria"))
    on = {x["id"] for x in DF.ticked(files, "criteria")}
    assert {"storage-room-entry", "apartment-living-area", "no-walk-through-bedroom", "loggia-largest-area"} <= on and "loggia-entry" not in on
    zl = CO.project_zones(files)
    assert {t["name"] for t in zl["types"] if t.get("ticked")} >= {"Loggia", "Storage room"}
    # every card is held by the text: applying the set a second time changes nothing but is refused cell by cell or is
    # the same switch, so the text stays
    again = text
    for e in edits:
        try:
            again = CP.edited(again, [e])
        except CP.ComplyError:
            pass
    assert again == text
    # a set whose cards set a number (the Berlin one) is edited the same way
    assert {"id": "apartment-living-area", "value": "42.5", "index": 1, "add": True} in RG.criteria_edits(RG.get(BER))
    assert RG.set_criteria_text(RG.get(BER)) != master


def _chat(p, turns):
    (p / "chat").mkdir(parents=True, exist_ok=True)
    (p / "chat" / CH.STATE).write_text(json.dumps({"format": CH.FORMAT, "session": None, "session_started": False, "turns": turns}), encoding="utf-8")


def _group(doc_id, ids, states, kind="criteria", verified=True, title=None):
    cards = [{"type": "change_group", "id": ids[0], "kind": kind, "title": title or RG.document_name(RG.get(doc_id)), "cards": list(ids),
              "count": None, "verified": verified}]
    return cards + [{"type": "change", "id": i, "state": s, "command": {"do": "criterion"}} for i, s in zip(ids, states)]


def test_the_applied_set_is_read_from_the_cards_of_the_chat(tmp_path):
    p = tmp_path / "p"
    p.mkdir()
    assert RG.applied_set(p) is None                                    # no chat: no record
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2, 3], ["applied"] * 3)}])
    assert RG.applied_set(p) == BAV
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2, 3], ["applied", "open", "applied"])}])
    assert RG.applied_set(p) is None                                    # a card not applied: the set is not
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2], ["applied", "dismissed"])}])
    assert RG.applied_set(p) is None
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2], ["applied"] * 2, verified=False)}])
    assert RG.applied_set(p) is None                                    # an agent's own file, not the registry's cards
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2], ["applied"] * 2, title="Some other document")}])
    assert RG.applied_set(p) is None
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2], ["applied"] * 2, kind="mix")}])
    assert RG.applied_set(p) is None                                    # the mix cards alone are no criteria set
    # the cards offered again after a part was applied by hand are fewer: all of them applied is the set applied
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2, 3], ["applied", "open", "open"])},
              {"n": 2, "cards": _group(BAV, [4, 5], ["applied", "applied"])}])
    assert RG.applied_set(p) == BAV
    # the newest applied group decides
    _chat(p, [{"n": 1, "cards": _group(BAV, [1, 2], ["applied"] * 2)}, {"n": 2, "cards": _group(BER, [3, 4], ["applied"] * 2)}])
    assert RG.applied_set(p) == BER
    (p / "chat" / CH.STATE).write_text("{ not json", encoding="utf-8")
    assert RG.applied_set(p) is None
