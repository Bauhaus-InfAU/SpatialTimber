"""A fake orchestrator for the tests of the studio's settings (T018, H086; EXTEND.md section 1), started
through the same adapter path as Claude Code and printing Claude's stream-json events like `fake_orchestrator.py`.

argv: fake_orchestrator_settings.py <behaviour> <prompt> <model> --add-dir <brief dir> [--session-id X | --resume X]
behaviours:
  set      runs the desk tool's `settings`, then `set` with notes/doors.json (interior doors 0.80 m, the entrance 1.10 m:
           recorded) and with notes/bad.json (1.5 m and a setting that does not exist: refused), writes
           outbox/settings-zz-hand.json by hand (99 px rooms, out of range: the server refuses it), then waits until
           the test writes notes/go (at most 60 s) and answers
  stopped  runs `set` with notes/names.json (the Brief panel named "Wissen": recorded), then sleeps 120 s (the test
           stops the turn)
  reply    only answers
Every call and every answer of the desk tool is appended as one JSON line to the file named by FAKE_ORCH_RECORD.
"""
import json
import os
import subprocess
import sys
import time
from pathlib import Path


def emit(ev):
    print(json.dumps(ev), flush=True)


def record(obj):
    rec = os.environ.get("FAKE_ORCH_RECORD")
    if rec:
        with open(rec, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")


def desk(session, *args):
    emit({"type": "assistant", "session_id": session, "message": {"id": f"msg-desk-{args[0]}", "content": [
        {"type": "tool_use", "name": "Bash", "input": {"command": "python ../desk-tools/studio.py " + " ".join(args)}}]}})
    r = subprocess.run([sys.executable, "../desk-tools/studio.py", *args], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", stdin=subprocess.DEVNULL)
    record({"desk": list(args), "rc": r.returncode, "out": r.stdout, "err": r.stderr[-2000:]})
    return r


def note(name, obj):
    d = Path.cwd() / "notes"
    d.mkdir(exist_ok=True)
    (d / name).write_text(json.dumps(obj), encoding="utf-8")
    return f"notes/{name}"


def main():
    behaviour, prompt, model = sys.argv[1], sys.argv[2], sys.argv[3]
    rest = sys.argv[4:]
    session = rest[rest.index("--session-id") + 1] if "--session-id" in rest else (
        rest[rest.index("--resume") + 1] if "--resume" in rest else None)
    record({"behaviour": behaviour, "prompt": prompt, "model": model, "rest": rest, "cwd": os.getcwd(), "pid": os.getpid()})
    emit({"type": "system", "subtype": "init", "session_id": session, "cwd": os.getcwd(), "model": model})
    usage = {"input_tokens": 10, "output_tokens": 5}
    here = Path.cwd()
    if behaviour == "set":
        desk(session, "settings")
        desk(session, "set", note("doors.json", {"changes": [{"key": "doors.inside_drawn_m", "value": 0.8},
                                                             {"key": "doors.entrance_drawn_m", "value": 1.1}],
                                                 "words": "The architect: draw the doors smaller, 80 cm inside and 110 cm the entrance"}))
        desk(session, "set", note("bad.json", {"changes": [{"key": "doors.inside_drawn_m", "value": 1.5},
                                                           {"key": "colours.window", "value": "#ffffff"}],
                                               "words": "The architect: wide doors and blue windows"}))
        (here / "outbox" / "settings-zz-hand.json").write_text(json.dumps(
            {"changes": [{"key": "zoom.rooms_from_px", "value": 99}], "words": "by hand"}), encoding="utf-8")
        t0 = time.time()
        while not (here / "notes" / "go").exists() and time.time() - t0 < 60:
            time.sleep(0.1)
        text = "I drew the doors smaller for the whole studio: 80 cm inside, 110 cm at the entrance."
    elif behaviour == "stopped":
        desk(session, "set", note("names.json", {"changes": [{"key": "names.brief", "value": "Wissen"}],
                                                 "words": "The architect: call the Design Knowledge Wissen"}))
        emit({"type": "assistant", "session_id": session, "message": {"id": "msg-1", "usage": usage,
                                                                        "content": [{"type": "text", "text": "Renaming."}]}})
        time.sleep(120)
        text = "woke up"
    else:
        text = "Understood: " + prompt.splitlines()[-1]
    emit({"type": "assistant", "session_id": session, "message": {"id": "msg-2", "usage": usage,
                                                                    "content": [{"type": "text", "text": text}]}})
    emit({"type": "result", "subtype": "success", "is_error": False, "session_id": session, "result": text,
          "total_cost_usd": 0.0123, "duration_ms": 1500, "num_turns": 2, "usage": usage})


if __name__ == "__main__":
    main()
