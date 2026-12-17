"""A fake orchestrator for the tests of the chat's repairs and of the view commands (`test_studio_chat_demo.py`): started
through the adapter path of Claude Code like `fake_orchestrator.py`, it prints Claude's stream-json events. No real agent.

argv: fake_orchestrator_demo.py <behaviour> <prompt> <model> --add-dir <brief dir> [--session-id X | --resume X]
behaviours:
  which    records what `python` on its PATH resolves to (`shutil.which`), the way the agent's shell finds its one command
  ui       writes the JSON of FAKE_UI to notes/ui.json and posts it with the desk verb `ui`; then, when set, the JSON of
           FAKE_UI_BAD (expected to be refused)
  change   writes the JSON of FAKE_CHANGE to notes/change.json and posts it with the desk verb `change`; then, when set,
           the JSON of FAKE_CHANGE_BAD (expected to be refused)
  comply   writes the JSON of FAKE_COMPLY to notes/rules.json and judges it with the desk verb `comply`; then, when set,
           the JSON of FAKE_COMPLY_BAD (expected to be refused)
  server   stands in for the server's own writes during a turn: a new stamp in ../brief/criteria_state.json and a new
           record in ../brief/checks.json; with FAKE_DELETE it deletes ../brief/checks.json instead
  reply    only answers
Every run ends with a `result` whose `total_cost_usd` is FAKE_COST (the conversation's running total), default 0.05.
Every call is appended as one JSON line to the file named by FAKE_ORCH_RECORD (when set); the desk tool's answers too.
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path


def emit(ev):
    print(json.dumps(ev), flush=True)


def record(obj):
    rec = os.environ.get("FAKE_ORCH_RECORD")
    if rec:
        with open(rec, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")


def desk(*args):
    r = subprocess.run([sys.executable, "../desk-tools/studio.py", *args], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", stdin=subprocess.DEVNULL)
    record({"desk": list(args), "rc": r.returncode, "out": r.stdout, "err": r.stderr[-2000:]})
    return r


def main():
    behaviour, prompt, model = sys.argv[1], sys.argv[2], sys.argv[3]
    rest = sys.argv[4:]
    brief = Path(rest[rest.index("--add-dir") + 1]) if "--add-dir" in rest else None
    session = rest[rest.index("--session-id") + 1] if "--session-id" in rest else (
        rest[rest.index("--resume") + 1] if "--resume" in rest else None)
    record({"behaviour": behaviour, "prompt": prompt, "model": model, "rest": rest, "cwd": os.getcwd()})
    emit({"type": "system", "subtype": "init", "session_id": session, "cwd": os.getcwd(), "model": model})
    here = Path.cwd()
    text = "Done."
    if behaviour == "which":
        record({"which": shutil.which("python"), "path": os.environ.get("PATH")})
    elif behaviour == "ui":
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "ui.json").write_text(os.environ["FAKE_UI"], encoding="utf-8")
        desk("ui", "notes/ui.json")
        if os.environ.get("FAKE_UI_BAD"):
            (here / "notes" / "bad.json").write_text(os.environ["FAKE_UI_BAD"], encoding="utf-8")
            desk("ui", "notes/bad.json")
        text = "I set up the screen."
    elif behaviour == "change":
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "change.json").write_text(os.environ["FAKE_CHANGE"], encoding="utf-8")
        desk("change", "notes/change.json")
        if os.environ.get("FAKE_CHANGE_BAD"):
            (here / "notes" / "bad.json").write_text(os.environ["FAKE_CHANGE_BAD"], encoding="utf-8")
            desk("change", "notes/bad.json")
        text = "I have put the cards under this reply."
    elif behaviour == "comply":
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "rules.json").write_text(os.environ["FAKE_COMPLY"], encoding="utf-8")
        desk("comply", "notes/rules.json")
        if os.environ.get("FAKE_COMPLY_BAD"):
            (here / "notes" / "bad.json").write_text(os.environ["FAKE_COMPLY_BAD"], encoding="utf-8")
            desk("comply", "notes/bad.json")
        text = "The table stands under this reply."
    elif behaviour == "server":
        if os.environ.get("FAKE_DELETE"):
            (brief / "checks.json").unlink()
        else:
            (brief / "criteria_state.json").write_text(json.dumps({"format": "stc-studio-criteria-state@1", "stamp": "new-stamp"}),
                                                       encoding="utf-8")
            (brief / "checks.json").write_text(json.dumps({"format": "stc-studio-criteria-checks@1", "checks": {"L1": {}}}),
                                               encoding="utf-8")
    emit({"type": "assistant", "session_id": session, "message": {"id": "msg-2", "content": [{"type": "text", "text": text}]}})
    emit({"type": "result", "subtype": "success", "is_error": False, "session_id": session, "result": text,
          "total_cost_usd": float(os.environ.get("FAKE_COST", "0.05")), "duration_ms": 1000, "num_turns": 1,
          "usage": {"input_tokens": 1, "output_tokens": 1}})


if __name__ == "__main__":
    main()
