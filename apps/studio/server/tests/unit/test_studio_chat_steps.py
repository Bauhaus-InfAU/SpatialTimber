"""The steps of a running chat turn (chatsteps.py): names out of a closed list, never a command, a path or a query."""
from __future__ import annotations

import json

import pytest

from stc_studio import chat as CH
from stc_studio import chatsteps as CS

DESK = "python ../desk-tools/studio.py "


@pytest.mark.parametrize("cmd, steps", [
    (DESK + "regulation U1 propose", ["document", "changes"]),
    (DESK + "regulation U12", ["document"]),
    (DESK + "regulation bavaria-wfb-2023 propose 2>/dev/null", ["rules", "changes"]),
    (DESK + "regulation 2>/dev/null | head -20", ["rules"]),
    (DESK + "regulation bavaria comply", ["comply"]),
    (DESK + "comply notes/comply-U1.json", ["comply"]),
    (DESK + "similar F1-04 --n 3", ["archive"]),
    (DESK + "set notes/x.json", ["settings_set"]),
    ("echo '{\"changes\": [{\"do\": \"run\"}]}' > notes/run-due.json; " + DESK + "change notes/run-due.json", ["changes"]),
    ("cat > notes/a.json <<'EOF'\n{\"changes\": []}\nEOF\n" + DESK + "change notes/a.json && " + DESK + "ui notes/b.json", ["changes", "view"]),
    ("cat log.md; cat view/uploads/U1/text.md; cat ../brief/criteria.md", ["log", "document", "criteria"]),
    ("sed -n 1,40p 'view/windows.md'", ["project"]),
    ("ls view/uploads", ["files"]),
    ("echo \"- 2026-12-27 turn 1: the rules; posted\" >> log.md", ["log_write"]),
    (DESK + "card windows notes/w.json", ["other"]),
    (DESK + "verb-of-tomorrow x", ["other"]),
    ("curl http://127.0.0.1/secret", ["other"]),
    ("", ["other"]),
    (None, ["other"]),
])
def test_a_command_is_named_by_what_it_does(cmd, steps):
    assert CS.command(cmd) == steps


@pytest.mark.parametrize("name, inp, steps", [
    ("Read", {"file_path": "D:\\p\\orchestrator\\view\\uploads\\U1\\text.md"}, ["document"]),
    ("Read", {"file_path": "/p/orchestrator/view/uploads/U1/pages/2.png"}, ["document"]),
    ("Read", {"file_path": "/p/orchestrator/view/uploads/U2/image.png"}, ["picture"]),
    ("Read", {"file_path": "/p/orchestrator/view/comments/C1.png"}, ["picture"]),
    ("Read", {"file_path": "/p/orchestrator/log.md"}, ["log"]),
    ("Read", {"file_path": "/p/brief/goals.md"}, ["brief"]),
    ("Read", {"file_path": "/p/orchestrator/view/README.md"}, ["project"]),
    ("Edit", {"file_path": "/p/orchestrator/log.md"}, ["log_write"]),
    ("Edit", {"file_path": "D:\\p\\brief\\criteria.md"}, ["brief_write"]),
    ("Write", {"file_path": "/p/orchestrator/notes/run-due.json"}, ["other"]),
    ("WebSearch", {"query": "bedroom width"}, ["web"]),
    ("WebFetch", {"url": "https://www.example.org/"}, ["web_page"]),
    ("Grep", {"pattern": "x"}, ["files"]),
    ("ToolOfTomorrow", None, ["other"]),
])
def test_a_tool_use_is_named_by_what_it_does(name, inp, steps):
    assert CS.of_tool(name, inp) == steps


def test_the_list_keeps_other_only_as_the_latest_and_nothing_twice_in_a_row():
    assert CS.shown(["log", "project", "project", "other", "changes"]) == ["log", "project", "changes"]
    assert CS.shown(["changes", "other", "changes"]) == ["changes"]
    assert CS.shown(["document", "other", "other"]) == ["document", "other"]
    assert CS.shown([]) == []


def test_a_running_turn_gives_only_names_of_steps(tmp_path):
    log = tmp_path / "turn.log"
    uses = [("Read", {"file_path": "/p/orchestrator/log.md"}), ("Bash", {"command": DESK + "regulation U1 propose"}),
            ("Bash", {"command": "rm -rf secret"}), ("WebSearch", {"query": "secret"}), ("Write", {"file_path": "/p/orchestrator/notes/secret.json"})]
    log.write_text("\n".join(json.dumps({"type": "assistant", "session_id": "s", "message": {"content": [{"type": "tool_use", "name": n, "input": i}]}})
                             for n, i in uses), encoding="utf-8")
    r = CH._stream_progress(log)
    assert r == {"texts": [], "steps": ["log", "document", "changes", "web", "other"], "session": "s"}
    assert set(r["steps"]) <= set(CS.STEPS)


def test_every_step_the_code_can_give_is_in_the_list():
    assert set(CS.VERBS.values()) <= set(CS.STEPS) and len(set(CS.STEPS)) == len(CS.STEPS)
