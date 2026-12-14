"""A stand-in for the archive side of the studio's reuse and archive work (H054; ARCHIVE.md section 5.3),
with the signatures WP-A provides, for the studio side's tests while (and besides) the real modules are not in:

- as `stc.floorplan.reuse`: `search`, `validate_conditions`, `place` (also as a script: `python archive_standin.py place
  <agent folder>`, the direct placement through the adapter path, a plain text log with a JSON last line);
- as `stc.archive.studio`: `precheck`, `add_designs`, `approve`, `withdraw`, `approvals`, `drawing_hash`;
- as `stc.archive.health`: `check`.

It keeps its own small store under `<home>/standin/` (JSON lines, append only: drawings, occurrences, verdicts,
lineage), never the clone's `archive/`: every write refuses a home inside the repository. Simplifications against the
real side: a drawing's hash is the sha256 of its cells, legend and doors on the archive outline key (no mirror
canonicalisation); every candidate is placed unchanged with symmetry `id` (studio briefs are in the canonical frame of
their archive key, so a plan lies on the cells of every apartment with the same key); the check and the measures of a
candidate are the stored ones of its source; near duplicates are found by the share of cells with the same room type.
"""
from __future__ import annotations

from stc import config  # rebuild R1

import hashlib
import json
import os
import shutil
import struct
import sys
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = config.library_root().parent  # rebuild R1: the library's root, not the data root
FIELDS = ("sources", "fit", "same_type", "mirror", "approved", "brief", "measures", "rank_by", "provenance", "exclude", "judge", "n")
FITS = ("shape", "outline", "similar")
THRESHOLD = 0.85


# ------------------------------------------------------------------------------------------------- the store --

def store(home) -> Path:
    return Path(home) / "standin"


def _guard(home) -> Path:
    h = Path(home).resolve()
    if config.repository_root_of(h) is not None:
        raise RuntimeError(f"the archive stand-in never writes inside the repository ({h})")
    return store(h)


def _lines(home, name: str) -> list[dict]:
    f = store(home) / f"{name}.jsonl"
    if not f.is_file():
        return []
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines() if x.strip()]


def _append(home, name: str, obj: dict) -> None:
    d = _guard(home)
    d.mkdir(parents=True, exist_ok=True)
    with open(d / f"{name}.jsonl", "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(obj, sort_keys=True, ensure_ascii=False) + "\n")


def _sha(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def seed(home, drawings: list[dict]) -> None:
    """Put archive drawings into a fresh stand-in store: [{outline_key, apt_type, layout: {grid, legend, doors}, provenance}]."""
    for d in drawings:
        h = "dz1-" + _sha({"k": d["outline_key"], "g": d["layout"]["grid"], "l": d["layout"]["legend"], "d": _doors(d["layout"])})[:24]
        if not any(x["hash"] == h for x in _lines(home, "drawings")):
            _append(home, "drawings", dict(d, hash=h))


# ------------------------------------------------------------------------------------------------ the drawing --

def archive_key(brief: dict) -> str | None:
    v = ((brief.get("extra") or {}).get("source") or {}).get("value") or {}
    if isinstance(v, dict) and v.get("outline_key"):
        return v["outline_key"]
    try:
        from stc.floorplan import brief as FB
        sh, _, _ = FB.shape_of(brief)
        return (sh or {}).get("outline_key")
    except Exception:   # noqa: BLE001
        return None


def _doors(plan: dict) -> list:
    return sorted(json.dumps(d, sort_keys=True) for d in plan.get("doors") or [] if isinstance(d, dict))


def drawing_hash(brief: dict, plan: dict) -> dict:
    key = archive_key(brief)
    if not isinstance(plan, dict) or not plan.get("grid"):
        return {"hash": None, "sym": None, "shape_id": None, "problems": ["a plan in polygon form (no cells)"]}
    h = "dz1-" + _sha({"k": key, "g": plan["grid"], "l": plan.get("legend") or {}, "d": _doors(plan)})[:24]
    return {"hash": h, "sym": "id", "shape_id": "sh1-" + _sha(key)[:16], "problems": []}


def _labels(plan: dict) -> dict:
    lg = plan.get("legend") or {}
    return {(x, y): lg.get(ch, ch) for y, row in enumerate(plan.get("grid") or []) for x, ch in enumerate(row) if ch != "#"}


def agreement(a: dict, b: dict) -> float:
    la, lb = _labels(a), _labels(b)
    cells = set(la) | set(lb)
    return sum(1 for c in cells if la.get(c) == lb.get(c)) / len(cells) if cells else 0.0


# ----------------------------------------------------------------------------------------- approvals (verdicts) --

def approvals(home) -> dict:
    """{drawing hash: verdict} of the approvals in force."""
    vs = _lines(home, "verdicts")
    gone = {v["refers_to"] for v in vs if v.get("kind") == "withdraws"}
    out = {}
    for v in vs:
        if v.get("kind") == "approved" and v["verdict_id"] not in gone:
            out[v["target"]["hash"]] = v
    return out


def approve(home, drawing_hash_: str, approval: dict, sources: list) -> str:
    design = (sources or [{}])[0].get("design")
    vid = "AV-" + _sha([drawing_hash_, ((sources or [{}])[0].get("project") or {}).get("path_sha256"), design, approval.get("at")])[:16]
    if not any(v.get("verdict_id") == vid for v in _lines(home, "verdicts")):
        _append(home, "verdicts", {"verdict_id": vid, "kind": "approved", "target": {"level": "drawing", "hash": drawing_hash_,
                                                                                    "occ_id": approval.get("occ_id")},
                                   "refers_to": None, "who": approval.get("by") or "the architect", "when": approval.get("at"), "rule": None,
                                   "text": approval.get("note"), "sources": sources})
    return vid


def withdraw(home, verdict_id: str, at: str, who: str) -> str:
    vid = "AW-" + _sha([verdict_id, at])[:16]
    if not any(v.get("verdict_id") == vid for v in _lines(home, "verdicts")):
        _append(home, "verdicts", {"verdict_id": vid, "kind": "withdraws", "target": None, "refers_to": verdict_id, "who": who,
                                   "when": at, "rule": None, "text": None, "sources": []})
    return vid


# ------------------------------------------------------------------------------------------------- the adding --

def _pre(home, it: dict, earlier: list[dict]) -> dict:
    d = it.get("design")
    if not isinstance(it.get("plan"), dict) or not it["plan"].get("grid"):
        return {"design": d, "status": "refused", "hash": None, "sym": None, "shape_id": None, "shape_new": None, "near": [],
                "why": "the plan is in polygon form (no cells)"}
    if not (it.get("reports") or {}).get("measures"):
        return {"design": d, "status": "refused", "hash": None, "sym": None, "shape_id": None, "shape_new": None, "near": [],
                "why": "the plan has no measures"}
    r = drawing_hash(it["brief"], it["plan"])
    key = archive_key(it["brief"])
    shapes = {x["shape_id"] for x in _lines(home, "occurrences")} | {"sh1-" + _sha(x["outline_key"])[:16] for x in _lines(home, "drawings")}
    base = {"design": d, "hash": r["hash"], "sym": r["sym"], "shape_id": r["shape_id"], "shape_new": r["shape_id"] not in shapes, "near": [], "why": None}
    draws = _lines(home, "drawings")
    if any(x["hash"] == r["hash"] for x in draws):
        return dict(base, status="exact")
    ok = approvals(home)
    near = []
    for x in draws + earlier:
        if x.get("outline_key") != key or x.get("hash") == r["hash"]:
            continue
        a = agreement(it["plan"], x["layout"])
        if a >= THRESHOLD - 1e-12:
            near.append({"hash": x["hash"], "agreement": round(a, 4), "apt_type": x.get("apt_type"), "approved": x["hash"] in ok,
                         "provenance": x.get("provenance"), "layout": dict(x["layout"], shape_id=it["brief"].get("id"))})
    if near:
        near.sort(key=lambda n: -n["agreement"])
        return dict(base, status="near", near=near)
    return dict(base, status="new")


def precheck(home, items: list[dict]) -> list[dict]:
    out, earlier = [], []
    for it in items:
        r = _pre(home, it, earlier)
        out.append(r)
        if r["status"] in ("new", "near") and r["hash"]:
            earlier.append({"hash": r["hash"], "outline_key": archive_key(it["brief"]), "layout": {k: it["plan"].get(k) for k in ("grid", "legend", "doors")},
                            "apt_type": it["brief"].get("apartment_type"), "provenance": {"project": (it.get("project") or {}).get("name")}})
    return out


def add_designs(home, items: list[dict], near_ok, confirmed_at: str) -> list[dict]:
    _guard(home)
    near_ok = set(near_ok or [])
    pres = precheck(home, items)
    out = []
    for it, r in zip(items, pres):
        d = it["design"]
        if r["status"] == "refused":
            out.append({"design": d, "status": "refused", "hash": None, "occ_id": None, "shape_id": None, "shape_new": None, "pl_id": None,
                        "verdict_id": None, "lineage": None, "measured": False, "problems": [r["why"]]})
            continue
        if r["status"] == "near" and d not in near_ok:
            out.append({"design": d, "status": "left_out", "hash": r["hash"], "occ_id": None, "shape_id": r["shape_id"], "shape_new": r["shape_new"],
                        "pl_id": None, "verdict_id": None, "lineage": None, "measured": False, "problems": [],
                        "near": {k: r["near"][0].get(k) for k in ("hash", "agreement")}})
            continue
        key = archive_key(it["brief"])
        if r["status"] in ("new", "near") and not any(x["hash"] == r["hash"] for x in _lines(home, "drawings")):
            _append(home, "drawings", {"hash": r["hash"], "outline_key": key, "apt_type": it["brief"].get("apartment_type"),
                                       "layout": {k: it["plan"].get(k) for k in ("grid", "legend", "doors")},
                                       "provenance": {"model": (it.get("who") or {}).get("model"), "project": (it.get("project") or {}).get("name"),
                                                      "brief": f"studio-next:{(it.get('project') or {}).get('id')}", "record": d, "time": it.get("time")}})
        occ = "occ-" + _sha([r["hash"], r["shape_id"], d, (it.get("project") or {}).get("path"), it.get("time")])[:16]
        if not any(x["occ_id"] == occ for x in _lines(home, "occurrences")):
            _append(home, "occurrences", {"occ_id": occ, "hash": r["hash"], "shape_id": r["shape_id"], "sym": r["sym"], "design": d,
                                          "project": (it.get("project") or {}).get("name"), "event_time": it.get("time"),
                                          "who": it.get("who"), "job": it.get("job"), "stamp": bool(it.get("stamp"))})
        lin = None
        if r["status"] == "near":
            nr = r["near"][0]
            lin = {"level": "drawing", "child": {"hash": r["hash"]}, "parent": {"hash": nr["hash"]}, "relation": "near_duplicate_of",
                   "agreement": nr["agreement"], "threshold": THRESHOLD, "who": "the architect", "when": confirmed_at, "claims": [occ]}
            if not any(x == lin for x in _lines(home, "lineage")):
                _append(home, "lineage", lin)
        vid = None
        if isinstance(it.get("approval"), dict) and it["approval"].get("approved"):
            a = it["approval"]
            vid = approve(home, r["hash"], {"by": a.get("by"), "at": a.get("at"), "note": a.get("note"), "occ_id": occ},
                          [{"root": "studio-next", "project": {"name": (it.get("project") or {}).get("name")}, "design": d, "via": a.get("via"),
                            "context": a.get("context")}])
        out.append({"design": d, "status": r["status"], "hash": r["hash"], "occ_id": occ,
                    "shape_id": r["shape_id"], "shape_new": r["shape_new"], "pl_id": "pl-" + _sha([r["hash"], r["shape_id"]])[:12],
                    "verdict_id": vid, "lineage": lin, "measured": True, "problems": []})
    return out


# ------------------------------------------------------------------------------------------------ the health --

def check(home, project=None) -> dict:
    """Read only: additions of the project's ledger missing from the store (fix by server: replay), project approvals of
    designs in the store without a verdict (fix by server), studio occurrences not committed (by orchestrator)."""
    findings = []
    occs = _lines(home, "occurrences")
    have = {(o.get("design"), o.get("hash")) for o in occs}
    n = 0
    if project is not None:
        led = json.loads((Path(project) / "archive.json").read_text(encoding="utf-8")) if (Path(project) / "archive.json").is_file() else {}
        for a in led.get("additions") or []:
            if a.get("status") in ("new", "exact", "near") and (a.get("design"), a.get("hash")) not in have:
                n += 1
                findings.append({"id": f"F{n}", "check": "broken links: ledger addition missing", "severity": "fix",
                                 "what": f"the addition of {a['design']} is not in the archive", "where": {"design": a["design"]},
                                 "fix": {"what": "replay the addition from the ledger", "by": "server", "kind": "replay_addition", "design": a["design"]}})
        apr = json.loads((Path(project) / "approvals.json").read_text(encoding="utf-8")) if (Path(project) / "approvals.json").is_file() else {}
        last = {}
        for e in apr.get("entries") or []:
            last[e["design"]] = e
        ok = approvals(home)
        added = {a.get("design"): a.get("hash") for a in led.get("additions") or [] if a.get("hash")}
        for dsg, e in last.items():
            if e.get("approved") and dsg in added and added[dsg] not in ok:
                n += 1
                findings.append({"id": f"F{n}", "check": "broken links: approval verdict missing", "severity": "fix",
                                 "what": f"the approval of {dsg} has no verdict in the archive", "where": {"design": dsg},
                                 "fix": {"what": "write the approval verdict", "by": "server", "kind": "approval_verdict", "design": dsg}})
    for o in occs:
        n += 1
        findings.append({"id": f"F{n}", "check": "broken links: uncommitted additions", "severity": "info",
                         "what": f"the addition of {o.get('design')} is not committed yet", "where": {"occ_id": o["occ_id"]},
                         "fix": {"what": "stc archive commit", "by": "orchestrator", "kind": "commit"}})
    return {"checked": ["duplicates", "outdated checks", "missing records", "broken links"],
            "counts": {"drawings": len(_lines(home, "drawings")), "occurrences": len(occs), "findings": len(findings)}, "findings": findings}


# ------------------------------------------------------------------------------------------------- the search --

def validate_conditions(conditions, measure_ids) -> list[str]:
    if conditions is None:
        return []
    if not isinstance(conditions, dict):
        return ["conditions must be a JSON object"]
    out = [f"unknown condition {k!r} (known: {', '.join(FIELDS)})" for k in conditions if k not in FIELDS]
    if conditions.get("fit") is not None and conditions["fit"] not in FITS:
        out.append(f"fit must be one of {', '.join(FITS)}")
    for k in ("measures", "rank_by"):
        for m in conditions.get(k) or []:
            if not isinstance(m, dict) or m.get("id") not in set(measure_ids or []):
                out.append(f"{k}: {m.get('id') if isinstance(m, dict) else m!r} is no measure id of the project's measures.md")
    if conditions.get("brief") not in (None, "rank", "meets", "ignore"):
        out.append("brief must be rank, meets or ignore")
    return out


def _png() -> bytes:
    def chunk(t, data):
        return struct.pack(">I", len(data)) + t + data + struct.pack(">I", zlib.crc32(t + data) & 0xffffffff)
    return (bytes([0x89]) + b"PNG" + bytes([13, 10, 26, 10]) + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(5))) + chunk(b"IEND", b""))


def _hand(brief: dict) -> int:
    cf = ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value") or {}
    return int(cf.get("sx") or 1) * int(cf.get("sy") or 1)


def _fs(m) -> float | None:
    try:
        return ((m or {}).get("measures") or {}).get("apartment-furniture-score", {}).get("score")
    except AttributeError:
        return None


def search(brief, *, conditions=None, project_designs=(), files=None, zones=None, home=None, n=3, limit_eval=None, out_dir=None) -> dict:
    c = dict(conditions or {})
    srcs = c.get("sources") or ["project", "archive"]
    key = archive_key(brief)
    excl = set(c.get("exclude") or [])
    cands = []
    if "project" in srcs:
        for e in project_designs or []:
            if e.get("outline_key") != key or e.get("id") in excl:
                continue
            if c.get("same_type", True) and e.get("type") != brief.get("apartment_type"):
                continue
            sb = json.loads(Path(e["brief"]).read_text(encoding="utf-8"))
            mirrored = _hand(sb) != _hand(brief)
            if c.get("mirror") is False and mirrored:
                continue
            if c.get("approved") and not e.get("approved"):
                continue
            plan = json.loads(Path(e["plan"]).read_text(encoding="utf-8"))
            ms = json.loads(Path(e["measures"]).read_text(encoding="utf-8")) if e.get("measures") and Path(e["measures"]).is_file() else None
            src = {"kind": "project", "fit": "outline", "drawing": drawing_hash(sb, plan)["hash"], "pl_id": None, "design": e["id"],
                   "subdivision": e.get("subdivision"), "sym": "id", "mirrored_in_building": mirrored, "changed": False,
                   "approved": dict(e["approved"], where="project") if e.get("approved") else None,
                   "provenance": {"model": None, "project": "this project", "brief": None, "record": e["id"], "time": e.get("finished")}}
            cands.append({"src": src, "plan": plan, "fs": _fs(ms), "picture": e.get("picture"), "approved": bool(e.get("approved"))})
    if "archive" in srcs and home is not None:
        ok = approvals(home)
        for x in _lines(home, "drawings"):
            if x.get("outline_key") != key or x["hash"] in excl:
                continue
            if c.get("same_type", True) and x.get("apt_type") not in (None, brief.get("apartment_type")):
                continue
            if c.get("approved") and x["hash"] not in ok:
                continue
            v = ok.get(x["hash"])
            src = {"kind": "archive", "fit": "outline", "drawing": x["hash"], "pl_id": "pl-" + x["hash"][4:16], "design": None, "sym": "id",
                   "changed": False, "approved": {"by": v.get("who"), "at": v.get("when"), "where": "archive"} if v else None,
                   "provenance": x.get("provenance") or {}}
            cands.append({"src": src, "plan": dict(x["layout"]), "fs": None, "picture": None, "approved": bool(v)})
    cands.sort(key=lambda z: (not z["approved"], -(z["fs"] or 0), z["src"].get("design") or z["src"].get("drawing")))
    out = []
    for rank, z in enumerate(cands[: max(1, int(n))], 1):
        plan = dict(z["plan"], shape_id=brief.get("id"), variant=f"cand-{rank}")
        conds = []
        for m in c.get("measures") or []:
            val = z["fs"] if m.get("id") == "apartment-furniture-score" else None
            okm = val is not None and (m.get("min") is None or val >= m["min"]) and (m.get("max") is None or val <= m["max"])
            conds.append({"name": f"measure {m.get('id')}", "state": "met" if okm else ("not met" if val is not None else "not evaluated"),
                          "value": val, "why": None})
        for j in c.get("judge") or []:
            conds.append({"name": "judge", "state": "judge", "value": j, "why": "the tools cannot evaluate this; the agent judges it"})
        if c.get("approved"):
            conds.append({"name": "approved", "state": "met", "value": True, "why": None})
        cid = f"project:{z['src']['design']}:id" if z["src"]["kind"] == "project" else f"archive:{z['src']['drawing']}:id"
        cand = {"rank": rank, "id": cid, "source": z["src"], "plan": plan, "picture": f"{rank}.png",
                "check": {"valid": True, "target_met": True, "failed": [], "judge": list(c.get("judge") or [])},
                "measures": {"apartment-furniture-score": {"score": z["fs"]}} if z["fs"] is not None else {}, "conditions": conds,
                "meets_all": all(x["state"] == "met" for x in conds if x["state"] != "judge") and not any(x["state"] == "judge" for x in conds)}
        if out_dir is not None:
            od = Path(out_dir)
            od.mkdir(parents=True, exist_ok=True)
            (od / f"{rank}.layout.json").write_text(json.dumps(plan, indent=1), encoding="utf-8")
            if z["picture"] and Path(z["picture"]).is_file():
                shutil.copyfile(z["picture"], od / f"{rank}.png")
            else:
                (od / f"{rank}.png").write_bytes(_png())
            (od / f"{rank}.candidate.json").write_text(json.dumps(cand, indent=1), encoding="utf-8")
        out.append(cand)
    return {"apartment": brief.get("id"), "target": {"outline_key": key, "type": brief.get("apartment_type"), "shape_id": None},
            "conditions": c, "candidates": out, "not_evaluated": max(0, len(cands) - len(out)), "no_exact": not out, "similar": [],
            "text": f"{len(out)} candidate(s)"}


def place(agent_dir) -> int:
    """The direct placement (no AI): per apartment of the job the top candidate meeting every condition, unchanged, with
    its source block; else no plan and the reason in report.json."""
    a = Path(agent_dir)
    S = json.loads((a / "tools" / "settings.json").read_text(encoding="utf-8"))
    cond = json.loads((a / "conditions.json").read_text(encoding="utf-8")) if (a / "conditions.json").is_file() else {}
    pdes = json.loads((a / "project_designs.json").read_text(encoding="utf-8")) if (a / "project_designs.json").is_file() else []
    rep = {"format": "studio-job-report@1", "job": S.get("job"), "asked": "direct placement", "done": [], "worked": [], "did_not_work": [],
           "summary": "", "designs": {}}
    for apt in S["apartments"]:
        b = json.loads((a / "apts" / apt / "brief.json").read_text(encoding="utf-8"))
        res = search(b, conditions=cond, project_designs=pdes, home=S.get("archive_home"), n=3, out_dir=a / "apts" / apt / "work" / "reuse")
        top = next((c for c in res["candidates"] if c["meets_all"]), None)
        if top is None:
            rep["did_not_work"].append({"what": apt, "why": "no candidate meets every condition"})
            continue
        plan = dict(top["plan"], source=top["source"], variant="A")
        (a / "plans" / apt).mkdir(parents=True, exist_ok=True)
        (a / "plans" / apt / "A.layout.json").write_text(json.dumps(plan, indent=1), encoding="utf-8")
        rep["done"].append({"apartment": apt, "what": f"placed {top['id']} unchanged", "plans": ["A"]})
        rep["designs"][f"{apt}/A"] = {"format": "floorplan-designer-design-report@1", "brief_id": b["id"], "variant": "A", "outcome": "plan",
                                      "concept": f"placed {top['id']}", "items": []}
    rep["summary"] = f"{len(rep['done'])} placed, {len(rep['did_not_work'])} without a plan."
    (a / "report.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(rep["summary"], flush=True)
    print(json.dumps({"cost_usd": 0, "duration_s": 0.1}), flush=True)
    return 0


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "place":
        sys.path.insert(0, str(config.library_root() / "src"))
        sys.exit(place(sys.argv[2]))
    print("usage: python archive_standin.py place <agent folder>", file=sys.stderr)
    sys.exit(2)
