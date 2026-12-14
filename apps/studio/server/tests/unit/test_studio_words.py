"""The server's words the architect reads, after their renames of 2026-10-19 (H084, backlog item 20): a job is a task to them.
The architect's choice on a task's option card goes to the orchestrator naming the task; the walls line of a task that may
move apartment walls says "this task" (jobs.walls_line, walls_proposals.permission_line and the page's studio/jobs.ts say
the same). Ids, fields and files keep their names. Nothing is written outside pytest's temporary folder."""
from __future__ import annotations

from stc_studio import chat as C
from stc_studio import jobs as J
from stc_studio import walls_proposals as WP

LONG = "May move the walls between the apartments of this task (F2-01 to F2-06); their types, the building outline and the cores stay."


def test_a_choice_on_a_tasks_card_names_the_task(monkeypatch, tmp_path):
    cards = [{"id": "J8", "job": "J8", "question": "Which candidate?", "options": [{"key": "B", "title": "The second"}], "chosen": None},
             {"id": "O1", "question": "Which entrance?", "options": [{"key": "A", "title": "Open"}], "chosen": None}]
    sent = []
    monkeypatch.setattr(C, "busy", lambda p: False)
    monkeypatch.setattr(C, "option_cards", lambda p: cards)
    monkeypatch.setattr(C.PJ, "current", lambda p: None)
    monkeypatch.setattr(C, "send", lambda p, text, ctx, auto=None: sent.append((text, auto)) or {"n": len(sent)})
    monkeypatch.setattr(C, "_turn_head", lambda t: t)
    r = C.choose_option(tmp_path, "J8", "B")
    assert sent[-1] == ('The architect chose B ("The second") on "Which candidate?" (task J8).', {"card": "J8", "key": "B"})
    assert r["choice"]["key"] == "B"
    C.choose_option(tmp_path, "O1", "A")
    assert sent[-1][0] == 'The architect chose A ("Open") on "Which entrance?".', "the orchestrator's own card names no task"


def test_the_walls_line_says_task():
    ids = [f"F2-0{k}" for k in range(1, 7)]
    assert J.walls_line(ids) == LONG
    assert WP.permission_line({"kind": "design", "walls": True, "apartments": [{"id": i} for i in ids]}) == LONG
    assert J.walls_line(["F2-03", "F2-04"]) == "May move the walls between F2-03 and F2-04; their types, the building outline and the cores stay."
