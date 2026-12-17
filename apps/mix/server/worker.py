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

# the sentences this worker sends: English from text/en.json, unchanged, with the code and its raw values beside it
# (the German is text/de.json, filled by the page)
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "text", "en.json"), encoding="utf-8") as _f:
    EN = json.load(_f)


def said(code: str, **params) -> dict:
    text = EN[code]
    for k, v in params.items():
        text = text.replace("{" + k + "}", str(v))
    return {"why": text, "code": code, "params": {k: str(v) for k, v in params.items()}}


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
        got, why = {}, said("no_answer", detail=getattr(e, "code", None) or type(e).__name__)
    total_of = getattr(OS, "total_of", None)
    for o in res.get("options", []):
        s = got.get(str(o["index"]))
        if s and s.get("state") == "done":
            o["structure"] = {"state": "done", "value": s.get("value"), "source": "structure service"}
            if total_of:
                f = o["furnishable"].get("share") if o["furnishable"].get("available") else None
                o["total"] = total_of({"furnishable": f, "shape": (o.get("shape") or {}).get("value"), "structure": s.get("value")})
        else:
            # the words and, beside them, a code for the page's own language: this worker's (no_answer, no_value) or the
            # structure service's (no_floors, failed; its English why kept as it came)
            w = why or ({"why": s["why"], "code": s.get("why_code"), "params": {}} if (s or {}).get("why") else said("no_value"))
            o["structure"] = {"state": "not available", "value": None, "why": w["why"], "why_code": w["code"], "why_params": w["params"]}
    rank = getattr(OS, "rank", None)
    if rank and res.get("options"):   # the order again with structure in it, by stc's own rule
        res["order"] = rank(res["options"])
        pos = {ix: n for n, ix in enumerate(res["order"])}
        for o in res["options"]:
            o["rank"] = pos[o["index"]] + 1   # 1-based, as the studio and stc give it
    res["structure_pending"] = 0
    return res


def with_texts(OS, res: dict) -> dict:
    """stc's own sentences on the Mix's page, said in two languages: beside a furnishable `why` its code and values
    (`option_scores.why_code`), and in `texts.de` the German templates of the codes used (`stc.text`). An stc without
    the text module leaves the English alone."""
    why_code = getattr(OS, "why_code", None)
    if not why_code:
        return res
    used = set()
    for o in res.get("options", []):
        f = o.get("furnishable") or {}
        if f.get("why") and not f.get("available"):
            m = why_code(f["why"])
            o["furnishable"] = dict(f, why_code=m.get("code"), why_params=m.get("params") or {})
            if m.get("code"):
                used.add(m["code"])
    try:
        from stc import text
        de = text.own("de")
        res["texts"] = {"de": {c: de[c] for c in used if c in de}}
    except Exception:  # noqa: BLE001  no text module: the page shows the English
        pass
    return res


def out(m: dict) -> None:
    sys.stdout.write(json.dumps(m) + "\n")
    sys.stdout.flush()


def main() -> None:
    try:
        from stc.floorplan import option_scores as OS
    except Exception as e:  # noqa: BLE001  the module is not in stc yet, or stc is missing
        out({"ready": False, **said("no_module", detail=f"{type(e).__name__}: {e}")})
        OS = None
    else:
        try:
            OS.warm()
            out({"ready": True})
        except Exception as e:  # noqa: BLE001
            out({"ready": False, **said("no_lookup", detail=f"{type(e).__name__}: {e}")})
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
            out({"id": rid, "ok": True, "result": with_texts(OS, with_structure(OS, OS.mix_scores(req["doc"]), req["doc"]))})
        except Exception as e:  # noqa: BLE001
            out({"id": rid, "ok": False, "error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc(limit=3)})


if __name__ == "__main__":
    main()
