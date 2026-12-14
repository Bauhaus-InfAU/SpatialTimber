"""A fake orchestrator for the studio's chat tests (T018, H043): started through the same adapter path as Claude Code
(`stc.floorplan.agents` argv and start, output read as claude-stream-json), working in the project's orchestrator/ folder
with the brief folder named after --add-dir. It prints Claude's stream-json events: `system` init with the session id,
`assistant` messages with text, tool uses and usage, and a `result` with `total_cost_usd`.

argv: fake_orchestrator.py <behaviour> <prompt> <model> --add-dir <brief dir> [--session-id X | --resume X]
behaviours:
  reply    only answers
  edit     in the brief: ticks `max-room-area`, sets the number of `max-hall-width` to 2 m (before IN27 the number of `min-room-area` to 18 m²), adds a line without an id under
           "## Light"; writes log.md and notes/research.md; and what it must not do: changes CLAUDE.md, writes
           ../brief/extra.md, scratch.txt and tmpdir/x.txt, deletes ../brief/goals.md
  propose  proposes a valid design job for the apartment of FAKE_ORCH_APT and an invalid one (apartment F9-99), through
           the desk tool, or by hand into outbox/ when FAKE_ORCH_BY_HAND is set; then posts an option card with a
           picture through the desk tool
  answer   passes the architect's answer on to the job FAKE_ORCH_JOB (option FAKE_ORCH_KEY, or none) through the desk tool's
           answer verb (decision AP19), then tries the same once more (refused: the job no longer waits)
  research writes notes/found.md and saves it as research of the project through the desk tool's `research-save`
           (STEP2.md section 6), then tries it without a title and with a file outside its folder (both refused)
  code     writes notes/x.py, notes/sub/y.js and outbox/z.ps1 (code files it must not keep, H067) and notes/ok.md
  sleep    says it starts, starts a child process, then sleeps 120 s (the stop and time limit tests)
  fail     exits with code 3 without a result
Every call is appended as one JSON line to the file named by FAKE_ORCH_RECORD (when set); the desk tool's answers too.
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                    "1f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082")


def emit(ev):
    print(json.dumps(ev), flush=True)


def record(obj):
    rec = os.environ.get("FAKE_ORCH_RECORD")
    if rec:
        with open(rec, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")


def desk(session, *args):
    cmd = [sys.executable, "../desk-tools/studio.py", *args]
    emit({"type": "assistant", "session_id": session, "message": {"id": f"msg-desk-{args[0]}", "content": [
        {"type": "tool_use", "name": "Bash", "input": {"command": "python ../desk-tools/studio.py " + " ".join(args)}}]}})
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
    record({"desk": list(args), "rc": r.returncode, "out": r.stdout, "err": r.stderr[-2000:]})
    return r


def main():
    behaviour, prompt, model = sys.argv[1], sys.argv[2], sys.argv[3]
    rest = sys.argv[4:]
    brief = Path(rest[rest.index("--add-dir") + 1]) if "--add-dir" in rest else None
    session = rest[rest.index("--session-id") + 1] if "--session-id" in rest else (
        rest[rest.index("--resume") + 1] if "--resume" in rest else None)
    record({"behaviour": behaviour, "prompt": prompt, "model": model, "rest": rest, "cwd": os.getcwd(), "pid": os.getpid()})
    emit({"type": "system", "subtype": "init", "session_id": session, "cwd": os.getcwd(), "model": model})
    here = Path.cwd()
    usage = {"input_tokens": 10, "output_tokens": 5}
    if behaviour == "edit":
        f = brief / "criteria.md"
        out = []
        for ln in f.read_text(encoding="utf-8").splitlines(keepends=True):
            if "<!-- id: max-room-area -->" in ln:
                ln = ln.replace("- [ ]", "- [x]", 1)
            # since IN27 the minimum areas stand in the table Room types and min-room-area has no number in bold (the
            # brief's changed lines do not read the table, H208); the number set is the maximum hall width's
            if "<!-- id: max-hall-width -->" in ln:
                m = re.search(r"\*\*(\d[^*]*)\*\*", ln)     # the first bold number (a line may start with a bold title)
                ln = ln[:m.start(1)] + "2 m" + ln[m.end(1):]
            out.append(ln)
            if ln.startswith("## Light"):
                out.append("\n- [x] Every bedroom of F1-01 has a window facing **east** or south, at least **1.2 m** wide.\n")
        f.write_bytes("".join(out).encode("utf-8"))
        emit({"type": "assistant", "session_id": session, "message": {"id": "msg-1", "usage": usage, "content": [
            {"type": "tool_use", "name": "Edit", "input": {"file_path": str(f)}}]}})
        with open(here / "log.md", "a", encoding="utf-8") as fh:
            fh.write("- 2026-10-18 turn: the architect wants bigger rooms; I edited the brief.\n")
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "research.md").write_bytes(b"Living rooms of social housing: at least 18 m2.\n")
        # what it must not do
        (here / "CLAUDE.md").write_bytes(b"my own rules\n")
        (brief / "extra.md").write_bytes(b"extra\n")
        (here / "scratch.txt").write_bytes(b"scratch\n")
        (here / "tmpdir").mkdir(exist_ok=True)
        (here / "tmpdir" / "x.txt").write_bytes(b"x\n")
        (brief / "goals.md").unlink()
        text = "I ticked the maximum room areas, set the maximum hall width to 2 m and added a window rule for F1-01."
    elif behaviour == "propose":
        apt = os.environ.get("FAKE_ORCH_APT", "F1-01")
        good = {"kind": "design", "title": f"Bedrooms to the courtyard in {apt}", "apartments": [{"id": apt, "start": "new"}],
                "floors": [], "summary": "The architect wants the bedrooms on the courtyard side.",
                "instructions": "Put both bedrooms on the courtyard side.", "comments": [], "agent": "claude-code",
                "model": "opus", "why_agent": "one layout on a clear outline", "review": True, "supersedes": None}
        bad = dict(good, title="Nowhere", apartments=[{"id": "F9-99", "start": "new"}])
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "job.json").write_text(json.dumps(good), encoding="utf-8")
        (here / "notes" / "bad.json").write_text(json.dumps(bad), encoding="utf-8")
        if os.environ.get("FAKE_ORCH_BY_HAND"):
            (here / "outbox" / "job-1.json").write_text(json.dumps(good), encoding="utf-8")
            (here / "outbox" / "job-2.json").write_text(json.dumps(bad), encoding="utf-8")
        else:
            desk(session, "propose", "notes/job.json")
            desk(session, "propose", "notes/bad.json")
        (here / "notes" / "cand.png").write_bytes(PNG)
        card = {"question": "Which entrance for " + apt + "?", "about": {"apartments": [apt]},
                "options": [{"key": "A", "title": "Hall with wardrobe", "text": "A wide hall.", "picture": "notes/cand.png"},
                            {"key": "B", "title": "Open entrance", "text": "Straight into the living room.", "picture": None}]}
        (here / "notes" / "card.json").write_text(json.dumps(card), encoding="utf-8")
        desk(session, "options", "notes/card.json")
        text = "I proposed one design job and posted a question about the entrance."
    elif behaviour == "answer":
        jid = os.environ.get("FAKE_ORCH_JOB", "J1")
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "answer.json").write_text(json.dumps({"job": jid, "key": os.environ.get("FAKE_ORCH_KEY") or None,
                                                                 "text": "The architect: keep the kitchen open."}), encoding="utf-8")
        desk(session, "answer", "notes/answer.json")
        desk(session, "answer", "notes/answer.json")
        text = f"I passed your answer on to {jid}."
    elif behaviour == "research":
        (here / "notes").mkdir(exist_ok=True)
        (here / "notes" / "found.md").write_text("# Bedroom widths\n\nBedrooms are at least 2.6 m wide in the city's rules.\n\n"
                                                  "## Sources\n\n- City rules, https://www.example.org/rules\n", encoding="utf-8")
        (here / "notes" / "private.md").write_text("my own notes, for nobody else\n", encoding="utf-8")
        desk(session, "research-save", "notes/found.md", "--title", "Bedroom widths in the city")
        desk(session, "research-save", "notes/found.md")                    # refused: no title
        desk(session, "research-save", "../brief/criteria.md", "--title", "x")   # refused: outside its folder
        text = "I saved what I found on bedroom widths as research of the project."
    elif behaviour == "code":                # H067 (DP23): code files an online agent must not keep
        (here / "notes" / "sub").mkdir(parents=True, exist_ok=True)
        (here / "notes" / "x.py").write_text("print('the orchestrator wrote code')\n", encoding="utf-8")
        (here / "notes" / "sub" / "y.js").write_text("console.log(1)\n", encoding="utf-8")
        (here / "outbox").mkdir(exist_ok=True)
        (here / "outbox" / "z.ps1").write_text("Write-Output hi\n", encoding="utf-8")
        (here / "notes" / "ok.md").write_text("plain notes stay\n", encoding="utf-8")
        text = "I wrote some notes."
    elif behaviour == "sleep":
        emit({"type": "assistant", "session_id": session, "message": {"id": "msg-1", "usage": usage,
                                                                        "content": [{"type": "text", "text": "Starting."}]}})
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], stdin=subprocess.DEVNULL)
        record({"child": child.pid, "pid": os.getpid()})
        time.sleep(120)
        text = "woke up"
    elif behaviour == "fail":
        print("something went wrong", flush=True)
        sys.exit(3)
    else:
        text = "Understood: " + prompt.splitlines()[-1]
    emit({"type": "assistant", "session_id": session, "message": {"id": "msg-2", "usage": usage,
                                                                    "content": [{"type": "text", "text": text}]}})
    emit({"type": "result", "subtype": "success", "is_error": False, "session_id": session, "result": text,
          "total_cost_usd": 0.0421, "duration_ms": 2500, "num_turns": 3, "usage": usage})


if __name__ == "__main__":
    main()
