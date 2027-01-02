"""TARGET counts the zones (the check command, a design run's result, the reuse search).

`tools.check_plan` judges every zone of a plan (a loggia, a storage room) against its line of the zone list and says so in
`zones`, but its `target` reads only the design rules and the furniture, and the judge of stored facts
(`compliance.Judge`) fails a plan for such a zone. `gate` closes that gap on a check's answer, outside the stamped
files: `target` is false while a zone is not met, and `zones_not_met` names each with what is not met. A zone the tools
leave to the reader (verdict None) changes nothing.

Not used by the archive's own gate (`stc.archive.refill.judge`) and its health check, which compare stored plans with
`check_plan` as they were staged.
"""
from __future__ import annotations


def failing(chk: dict | None) -> list[dict]:
    """[{line, type, char, why}] of the zones a check's answer calls not met; `why` only the parts that are not."""
    out = []
    for z in ((chk or {}).get("zones") or {}).get("zones") or []:
        if z.get("verdict") == "not met":
            parts = [str(p.get("why")) for p in (z.get("parts") or {}).values() if p.get("verdict") == "not met"]
            out.append({"line": z.get("line") or z.get("type"), "type": z.get("type"), "char": z.get("char"), "why": "; ".join(parts) or z.get("why")})
    return out


def gate(chk: dict) -> dict:
    """The check's answer with the zones in its `target`; the same object where every zone is met or there is none."""
    bad = failing(chk)
    if not bad:
        return chk
    return dict(chk, target=False if chk.get("target") else chk.get("target"), zones_not_met=bad)


def check_text(chk: dict) -> str:
    """`tools.check_text` of a `gate` answer: a TARGET line that fails names the zones not met behind it."""
    from . import tools as TL
    text = TL.check_text(chk)
    bad = chk.get("zones_not_met")
    if not bad:
        return text
    words = "; ".join(f"{z['type']} '{z['char']}' not met: {z['why']}" for z in bad)
    return "\n".join(f"{x} ({words})" if x.startswith("TARGET (") and x.endswith(": FAIL") else x for x in text.split("\n"))
