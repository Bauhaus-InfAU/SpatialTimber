"""A tiny example part of the studio, used only by the tests (EXTEND.md 3.4, E0; T018 H107): marks, a short
note the architect pins on an apartment ("quiet side"), built on the seams alone, so it proves that a feature needs no sealed
file. Every seam is used once:

- its data in a file of its own in the project, `example_part/marks.json` (`{format, next, marks: [{id, apartment,
  words, by, at}]}`), written by its own route `example_mark {folder, apartment, words}` (the architect's click on the page);
- `brief_parts`: every marked apartment of a job gets the optional brief part `neighbours` naming the mark, so the
  design agent reads "Neighbour: quiet side of F1-02 behind ..." in its brief text;
- `write_view`: `view/example_part.md`, the marks for the orchestrator;
- `events_since`: "The architect marked F1-02: quiet side.", or "... (from card O1)";
- `plan_flags`: a red line on every plan of a marked apartment, and a grey one for a plan with fewer than 3 rooms;
- a card: the orchestrator suggests a mark (`python ../desk-tools/studio.py card example_part notes/<file>.json` with
  `{apartment, words}`): `validate_card` (an apartment of the current subdivision, not marked yet), `card_content`
  ("Mark it"), `card_picture` (a small PNG drawn here), `card_action` (the mark, `by: {card}`), only on the architect's click.

Its page half is `apps/studio/web/tests/examplePart.tsx` (a canvas layer, a chip, a sheet block). Copied to
`apps/studio/server/src/stc_studio/example_part.py` and named in `PART_NAMES` it would be a feature of its own: the test of
E0 checks with the scope rules and the static scan that every path it needs is one a studio change may touch.
"""
from __future__ import annotations

import json
import struct
import zlib
from pathlib import Path

from stc_studio import project as PJ
from stc_studio import seams as SM

PREFIX = "/api/studio/"
FORMAT = "stc-example-marks@1"
MAX_WORDS = 120


def path(p) -> Path:
    return Path(p) / "example_part" / "marks.json"


def load(p) -> dict:
    d = PJ.read_json(path(p))
    return d if isinstance(d, dict) and isinstance(d.get("marks"), list) else {"format": FORMAT, "next": 1, "marks": []}


def marks_of(p, apt: str) -> list[dict]:
    return [m for m in load(p)["marks"] if m.get("apartment") == apt]


def _problems(p, doc) -> list[str]:
    if not isinstance(doc, dict):
        return ["a mark is {apartment, words}"]
    out = []
    sid = PJ.current(p)
    known = {a["id"] for a in PJ.apartments(p, sid)} if sid else set()
    if doc.get("apartment") not in known:
        out.append(f"no apartment {doc.get('apartment')!r} in the current subdivision")
    w = doc.get("words")
    if not isinstance(w, str) or not w.strip() or len(w) > MAX_WORDS:
        out.append(f"the words of a mark: 1 to {MAX_WORDS} characters")
    return out


def add(p, apt: str, words: str, by) -> dict:
    d = load(p)
    m = {"id": f"M{d['next']}", "apartment": apt, "words": " ".join(words.split()), "by": by, "at": PJ.now()}
    d["next"] += 1
    d["marks"].append(m)
    PJ.write_json(path(p), d)
    return m


# ------------------------------------------------------------------------------------------------- the seams --

def brief_parts(p, job, apartment):
    ms = marks_of(p, apartment["id"])
    if not ms:
        return None
    return {"neighbours": [{"room": m["words"], "apartment": apartment["id"], "wall": "the example's mark"} for m in ms]}


def write_view(p, view_dir):
    L = ["# Marks (the example part)", ""]
    for m in load(p)["marks"]:
        L.append(f"- {m['id']} on {m['apartment']}: {m['words']}")
    if len(L) == 2:
        L.append("None yet.")
    f = Path(view_dir) / "example_part.md"
    f.write_text("\n".join(L) + "\n", encoding="utf-8")
    return ["example_part.md"]


def events_since(p, since):
    since = since or ""
    out = []
    for m in load(p)["marks"]:
        if (m.get("at") or "") > since:
            by = m.get("by")
            src = f" (from card {by['card']})" if isinstance(by, dict) and by.get("card") else ""
            out.append((m["at"], f"The architect marked {m['apartment']}{src}: {m['words']}."))
    return out


def plan_flags(p, pid):
    plan = SM.plan_of(p, pid)
    if plan is None:
        return []
    out = [{"words": f"example: {m['apartment']} is marked \"{m['words']}\"", "tone": "bad"} for m in marks_of(p, plan["apartment"])]
    rooms = (plan.get("layout") or {}).get("legend") or {}       # the plan's rooms by letter
    if isinstance(rooms, dict) and 0 < len(rooms) < 3:
        out.append({"words": f"example: only {len(rooms)} rooms", "tone": "info"})
    return out


def validate_card(p, doc):
    probs = _problems(p, doc)
    if not probs and marks_of(p, doc["apartment"]):
        probs.append(f"{doc['apartment']} is marked already")
    return probs


def card_content(p, doc):
    return {"title": f"Mark {doc['apartment']}", "text": f"\"{doc['words']}\" on {doc['apartment']}",
            "actions": [{"key": "apply", "label": "Mark it"}]}


def _png(w: int = 4, h: int = 3) -> bytes:
    raw = b"".join(b"\x00" + b"\xc8\x96\x50" * w for _ in range(h))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def card_picture(p, doc):
    return _png()


def card_action(p, doc, action, card):
    m = add(p, doc["apartment"], doc["words"], {"card": card})
    return f"{m['id']} on {m['apartment']}"


# ------------------------------------------------------------------------------------------------------ routes --

def _example_mark(query, body):
    body = body or {}
    p = PJ.check_folder(body.get("folder"))
    probs = _problems(p, body)
    if probs:
        raise ValueError("; ".join(probs))
    return 200, {"mark": add(p, body["apartment"], body["words"], "architect")}


ROUTES = {("POST", PREFIX + "example_mark"): _example_mark}


if __name__ == "__main__":   # pragma: no cover
    print(json.dumps(sorted(ROUTES)))
