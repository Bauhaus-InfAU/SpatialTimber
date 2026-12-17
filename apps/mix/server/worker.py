"""The Mix's scores worker: furnishable and shape of the Mix's options, without the studio (one copy of the code in stc,
a resident worker in local/envs/stc, no GPU). A resident
child of server.mjs, one JSON request per line on stdin, one JSON answer per line on stdout ({"id", "ok", "result" |
"error"}), as the layout's worker. It imports `stc.floorplan.option_scores` (the studio's code, moved into stc) and warms its archive lookup once at start.

Requests (`op`):
- `scores` {doc}: `mix_scores(doc)`: per option furnishable, shape, total and rank, with structure from the shared
  structure service (MIX_STRUCTURE_URL, default 127.0.0.1:8775) merged in and the total recomputed by stc's total_of. doc: the Mix's options document (apartment-mix-layouts v1, optionsDocOf form).
The first line it writes is {"ready": true} or {"ready": false, "why"} (stc or the module not in place, no archive).

Run: ..\\..\\..\\local\\envs\\stc\\Scripts\\python.exe -u worker.py (server.mjs starts it).
Environment: STC_HOME (the archive's data root; server.mjs sets <hub>\\archive), STC_SCRATCH.
"""
from __future__ import annotations

import json
import os
import sys
import traceback
import urllib.request

# the shared structure service (apps/structure, INTERFACE.md draft 1): the model loaded once on the GPU for every app
STRUCTURE = os.environ.get("MIX_STRUCTURE_URL", "http://127.0.0.1:8775").rstrip("/")


def with_structure(OS, res: dict, doc: dict) -> dict:
    """The structure service's values merged into `res` (mix_scores' answer), the total recomputed by stc's own total_of
    (one rule, one set of weights). Without the service each option says why; the page then asks the studio."""
    try:
        req = urllib.request.Request(STRUCTURE + "/api/structure/options", data=json.dumps({"doc": doc, "client": "mix"}).encode("utf-8"),
                                     headers={"content-type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=120) as r:
            got = json.loads(r.read().decode("utf-8")).get("options") or {}
        why = None
    except Exception as e:  # noqa: BLE001  not running (refused), 501 not yet able, timeout
        got, why = {}, f"the structure service did not answer ({getattr(e, 'code', None) or type(e).__name__})"
    total_of = getattr(OS, "total_of", None)
    for o in res.get("options", []):
        s = got.get(str(o["index"]))
        if s and s.get("state") == "done":
            o["structure"] = {"state": "done", "value": s.get("value"), "source": "structure service"}
            if total_of:
                f = o["furnishable"].get("share") if o["furnishable"].get("available") else None
                o["total"] = total_of({"furnishable": f, "shape": (o.get("shape") or {}).get("value"), "structure": s.get("value")})
        else:
            o["structure"] = {"state": "not available", "value": None, "why": why or (s or {}).get("why") or "no value for this option",
                              # a code beside the words, for the page's own language: the service's (no_floors, failed) or this worker's
                              "why_code": "no_answer" if why else (s or {}).get("why_code") or "no_value"}
    rank = getattr(OS, "rank", None)
    if rank and res.get("options"):   # the order again with structure in it, by stc's own rule
        res["order"] = rank(res["options"])
        pos = {ix: n for n, ix in enumerate(res["order"])}
        for o in res["options"]:
            o["rank"] = pos[o["index"]] + 1   # 1-based, as the studio and stc give it
    res["structure_pending"] = 0
    return res


def out(m: dict) -> None:
    sys.stdout.write(json.dumps(m) + "\n")
    sys.stdout.flush()


def main() -> None:
    try:
        from stc.floorplan import option_scores as OS
    except Exception as e:  # noqa: BLE001  the module is not in stc yet, or stc is missing
        out({"ready": False, "why": f"stc.floorplan.option_scores is not available ({type(e).__name__}: {e})"})
        OS = None
    else:
        try:
            OS.warm()
            out({"ready": True})
        except Exception as e:  # noqa: BLE001
            out({"ready": False, "why": f"the archive lookup could not be built ({type(e).__name__}: {e})"})
            OS = None
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        rid = None
        try:
            req = json.loads(line)
            rid = req.get("id")
            if OS is None:
                raise RuntimeError("the scores module is not available")
            if req.get("op") != "scores":
                raise ValueError(f"unknown op {req.get('op')!r}")
            out({"id": rid, "ok": True, "result": with_structure(OS, OS.mix_scores(req["doc"]), req["doc"])})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc(limit=3)})


if __name__ == "__main__":
    main()
