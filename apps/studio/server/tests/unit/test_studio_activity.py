"""The activity, tokens and cost of a job agent read from its log while it works (DESIGN.md section 3,
"Activity and cost"; H044). Synthetic logs only; no agent is started."""
from __future__ import annotations

import json

from stc_studio import activity as AC


def ev(obj) -> str:
    return json.dumps(obj) + "\n"


def asst(mid, content, inp=10, out=5, cache=0):
    return ev({"type": "assistant", "message": {"id": mid, "content": content,
                                                "usage": {"input_tokens": inp, "output_tokens": out, "cache_read_input_tokens": cache}}})


def tool(name, **inp):
    return {"type": "tool_use", "name": name, "input": inp}


def test_claude_stream_activity_tokens_and_cost(tmp_path):
    log = tmp_path / "agent.log"
    log.write_text(ev({"type": "system", "subtype": "init", "session_id": "s1"}), encoding="utf-8")
    r = AC.read(log)
    assert r == {"activity": "starting", "tokens": None, "cost_usd": None, "ended": False}

    steps = [
        (asst("m1", [{"type": "text", "text": "I read the brief first.\nThen the files."}], 100, 20), "I read the brief first."),
        (asst("m1", [tool("Read", file_path="C:/x/agent/apts/F2-03/brief.json")], 100, 20), "reading brief.json"),
        (asst("m2", [tool("Bash", command="python tools/similar.py F2-03 --n 5")], 50, 10), "searching the archive for F2-03"),
        (asst("m3", [tool("Bash", command="python tools/check.py F2-03 plans/F2-03/A.layout.json")], 7, 3, 1000),
         "checking a drawing of F2-03"),
        (asst("m4", [tool("Bash", command="python tools/measure.py F2-04 work/a.json")]), "measuring a drawing of F2-04"),
        (asst("m5", [tool("Write", file_path="C:\\x\\agent\\plans\\F2-03\\A.layout.json")]), "writing the plan of F2-03"),
        (asst("m6", [tool("Edit", file_path="/p/jobs/J3/agent/brief/criteria.md")]), "editing the brief (criteria)"),
        (asst("m7", [tool("WebSearch", query="minimum bedroom width Germany")]), "searching the web: minimum bedroom width Germany"),
        (asst("m8", [tool("WebFetch", url="https://www.example.org/norm/din-18011", prompt="x")]), "reading a web page: www.example.org"),
        (asst("m9", [tool("Glob", pattern="**/*.json")]), "looking through the files"),
        (asst("m10", [tool("Write", file_path="report.json")]), "writing the report"),
        (asst("m11", [tool("Bash", command="dir")]), "running a command"),
    ]
    for text, want in steps:
        with open(log, "a", encoding="utf-8") as fh:
            fh.write(text)
        r = AC.read(log)
        assert r["activity"] == want, (text, r)
        assert r["cost_usd"] is None and r["ended"] is False      # no cost before the result event
    # tokens: m1 counted once although it came twice (120), m2 60, m3 1010, m4..m11 8 x 15
    assert r["tokens"] == 120 + 60 + 1010 + 8 * 15

    # a half-written line is not read until it is complete
    res = ev({"type": "result", "subtype": "success", "is_error": False, "total_cost_usd": 0.4321, "result": "Done."})
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(res[:20])
    assert AC.read(log)["cost_usd"] is None
    with open(log, "a", encoding="utf-8") as fh:
        fh.write(res[20:])
    r = AC.read(log)
    assert r["cost_usd"] == 0.4321 and r["ended"] is True
    assert r["tokens"] == 120 + 60 + 1010 + 8 * 15

    # a log written again from the start (a new step) is read from its beginning
    log.write_text(asst("n1", [{"type": "text", "text": "Reviewing."}], 1, 1), encoding="utf-8")
    r = AC.read(log)
    assert r == {"activity": "Reviewing.", "tokens": 2, "cost_usd": None, "ended": False}


def test_describe_tool_names_the_apartment_and_tool():
    assert AC.describe_tool("Bash", {"command": "python tools/picture.py F1-01 plans/F1-01/A.layout.json --out x.png"}) \
        == "drawing a picture of F1-01"
    assert AC.describe_tool("Bash", {"command": "python tools/board.py F3-12"}) == "reading the outline of F3-12"
    assert AC.describe_tool("Write", {"file_path": "options.json"}) == "writing options for the architect"
    assert AC.describe_tool("Write", {"file_path": "review.json"}) == "writing the review"
    assert AC.describe_tool("Frobnicate", {}) == "using Frobnicate"


def test_codex_text_log(tmp_path):
    log = tmp_path / "agent.log"
    log.write_text("[2026-10-18] OpenAI Codex\nworkdir: x\nthinking\nI will draw F2-03 first.\n", encoding="utf-8")
    r = AC.read(log, "codex-text")
    assert r["activity"] == "I will draw F2-03 first." and r["tokens"] is None and r["cost_usd"] is None
    with open(log, "a", encoding="utf-8") as fh:
        fh.write("exec python tools/check.py F2-03 plans/F2-03/A.layout.json\ntokens used\n12,345\n")
    r = AC.read(log, "codex-text")
    assert r["activity"] == "exec python tools/check.py F2-03 plans/F2-03/A.layout.json"
    assert r["tokens"] == 12345
    with open(log, "a", encoding="utf-8") as fh:
        fh.write("Writing the report.\ntokens used\n20,001\n")
    r = AC.read(log, "codex-text")
    assert r["activity"] == "Writing the report." and r["tokens"] == 20001
