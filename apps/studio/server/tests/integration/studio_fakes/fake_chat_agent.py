"""A fake brief agent for the studio chat tests (H036): started through the same adapter path as Claude Code
(`stc.floorplan.agents` argv and start, output read as claude-stream-json), working in the project's briefs/ folder.

argv: fake_chat_agent.py <behaviour> <prompt> <model> [--session-id X | --resume X]
behaviours:
  edit     ticks `max-room-area` and sets the first number of `min-room-area` to 18 m² in F1-01's criteria, adds a line
           without an id under "## Light", writes F1-02's message; and tries what it must not: changes F1-01/brief.json,
           _master/criteria.md and APARTMENTS.md, creates notes.txt and F1-01/extra.md
  reply    only answers
  sleep    says it starts, then sleeps 120 s (for the stop test)
  fail     exits with code 3 without a result
Every call is appended as one JSON line to the file named by FAKE_CHAT_RECORD (when set).
"""
import json
import os
import sys
import time
from pathlib import Path


def emit(ev):
    print(json.dumps(ev), flush=True)


def main():
    behaviour, prompt, model = sys.argv[1], sys.argv[2], sys.argv[3]
    rest = sys.argv[4:]
    session = rest[rest.index("--session-id") + 1] if "--session-id" in rest else (
        rest[rest.index("--resume") + 1] if "--resume" in rest else None)
    rec = os.environ.get("FAKE_CHAT_RECORD")
    if rec:
        with open(rec, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"behaviour": behaviour, "prompt": prompt, "model": model, "rest": rest, "cwd": os.getcwd(),
                                 "pid": os.getpid()}) + "\n")
    emit({"type": "system", "subtype": "init", "session_id": session, "cwd": os.getcwd(), "model": model})
    here = Path.cwd()
    if behaviour == "edit":
        f = here / "F1-01" / "criteria.md"
        lines = f.read_text(encoding="utf-8").splitlines(keepends=True)
        out = []
        for ln in lines:
            if "<!-- id: max-room-area -->" in ln:
                ln = ln.replace("- [ ]", "- [x]", 1)
            if "<!-- id: min-room-area -->" in ln:
                a = ln.index("**") + 2
                b = ln.index("**", a)
                ln = ln[:a] + "18 m²" + ln[b:]
            out.append(ln)
            if ln.startswith("## Light"):
                out.append("\n- [x] Every bedroom has a window facing **east** or south, at least **1.2 m** wide.\n")
        f.write_bytes("".join(out).encode("utf-8"))
        emit({"type": "assistant", "session_id": session, "message": {"content": [
            {"type": "tool_use", "name": "Edit", "input": {"file_path": str(f)}}]}})
        (here / "F1-02" / "message.md").write_bytes("A quiet bedroom towards the courtyard.\n".encode("utf-8"))
        # what it must not do
        bj = here / "F1-01" / "brief.json"
        bj.write_bytes(bj.read_bytes().replace(b'"F1-01"', b'"HACKED"', 1))
        (here / "_master" / "criteria.md").write_bytes(b"gone\n")
        (here / "APARTMENTS.md").write_bytes(b"changed\n")
        (here / "notes.txt").write_bytes(b"scratch\n")
        (here / "F1-01" / "extra.md").write_bytes(b"extra\n")
        text = "I ticked the maximum room areas and set the living room minimum to 18 m² in F1-01, added a window rule, and wrote F1-02's message."
    elif behaviour == "sleep":
        emit({"type": "assistant", "session_id": session, "message": {"content": [{"type": "text", "text": "Starting."}]}})
        time.sleep(120)
        text = "woke up"
    elif behaviour == "fail":
        print("something went wrong", flush=True)
        sys.exit(3)
    else:
        text = f"Understood: {prompt}"
    emit({"type": "assistant", "session_id": session, "message": {"content": [{"type": "text", "text": text}]}})
    emit({"type": "result", "subtype": "success", "is_error": False, "session_id": session, "result": text,
          "total_cost_usd": 0.0123, "duration_ms": 1500, "num_turns": 2, "usage": {"input_tokens": 10, "output_tokens": 5}})


if __name__ == "__main__":
    main()
