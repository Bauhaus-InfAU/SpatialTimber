"""Shared set-up of the tests of the chat's context (T018 H063, STEP2.md WP2: comments with sketches,
uploads, research): a project laid out from option 0 of the T2-core test building's export (read only, `jobs_project.py`), the
fake job agents as the job agent list, the fake orchestrator as the orchestrator's agent list, and a queue that does not
start runners (the tests run jobs in this process with `runner.run_job`). No real agent is called.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

from stc_studio import app as A

HERE = Path(__file__).resolve().parent
FAKE_ORCH = HERE / "fake_orchestrator.py"
BEHAVIOURS = ("reply", "research", "propose")


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data), ctype


def ok(path, body=None, **kw):
    st, r, _ = call(path, body, **kw)
    assert st == 200, r
    return r


def orchestrators(tmp: Path) -> Path:
    """An orchestrator agent list naming the fake orchestrator once per behaviour (agent name = behaviour)."""
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in BEHAVIOURS:
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"],
                            "default_model": "opus", "needs_confirmation": False,
                            "argv": ["{python}", str(FAKE_ORCH), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = Path(tmp) / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    return f


def records(f: Path) -> list[dict]:
    return [json.loads(x) for x in Path(f).read_text(encoding="utf-8").splitlines()] if Path(f).is_file() else []


def wait_turn(p, limit: float = 60) -> dict:
    t0 = time.time()
    while time.time() - t0 < limit:
        s = ok("chat_state", {"folder": str(p)})
        if not s["running"]:
            return s
        time.sleep(0.2)
    raise AssertionError("the turn did not finish")


def unit_ring(p, sid: str, apt: str) -> list[tuple[float, float]]:
    """The outer ring of an apartment's unit (metres, its floor's frame)."""
    from stc_studio import project as PJ
    a = next(x for x in PJ.apartments(p, sid) if x["id"] == apt)
    fl = next(f for f in PJ.subdivision(p, sid)["floors"] if f["floor"] == a["floor"])
    u = next(u for u in fl["units"] if u["id"] == a["unitId"])
    return [(q["x"], q["y"]) for q in u["rings"][0]]


def box(ring) -> tuple[float, float, float, float]:
    xs, ys = [q[0] for q in ring], [q[1] for q in ring]
    return min(xs), min(ys), max(xs), max(ys)
