"""A job's `zones.md` written from the project's table "Room types" (2026-12-18, the full regulation set).

The studio judges a plan's zones by the zone rows of the project's criteria table (`stc.floorplan.compliance.project_zones`:
a loggia of the size the table gives, a storage room once its row is ticked). A design job's agent and the runner's own
measure read the job's `zones.md` instead (`zones.load_for`), which the job folder copies from the master. Where the two
say the same, nothing is to do. Where the project's table asks something else (another minimum size, a zone type the
master does not have), the agent would design against the master's list and the runner would refuse a zone type the
project allows. `text_for` gives the master's file with its zone lines replaced by lines that say what the table says, in
the words `zones.read_line` reads; `write` puts it into a job's agent folder.

The text is taken only when reading it back gives the project's list (`compliance.same_zone_list`); else the master's
file stays, as before.
"""
from __future__ import annotations

from pathlib import Path

ROOM_WORD = {"Living room": "the living room", "Studio": "the studio", "Bedroom": "the bedroom", "Children": "the children's room",
             "Kitchen": "the kitchen", "Open kitchen": "the open kitchen zone", "Bathroom": "the bathroom", "WC": "the WC",
             "Corridor": "the hall", "*": "any room"}
ABOUT = {"loggia": "An outdoor space recessed into the apartment outline, open to the outside on its facade side and covered by the "
                   "storey above.",
         "storage room": "A small room for storage inside the apartment, with a door."}


def _n(v) -> str:
    return f"{float(v):g}"


def line_of(t: dict) -> str | None:
    """The line of one zone type (`zones.from_table`'s record) in the words `zones.read_line` reads; None when a part
    is not known (the master's line then stays)."""
    if t.get("outdoor") is None or t.get("counts") is None or t.get("facade") is None or not t.get("entry") or t.get("unread"):
        return None
    words = [ROOM_WORD.get(e) for e in t["entry"]]
    if any(w is None for w in words):
        return None
    entry = "any room" if "*" in t["entry"] else " or ".join(words)
    sizes = []
    if t.get("min_depth_m") is not None:
        sizes.append(f"at least **{_n(t['min_depth_m'])} m** deep")
    if t.get("min_area_m2") is not None:
        sizes.append(f"at least **{_n(t['min_area_m2'])} m²** in area")
    name = str(t["name"]).strip()
    about = ABOUT.get(name.casefold(), "")
    s = (f"**{name}.** {about + ' ' if about else ''}It is {'outdoor' if t['outdoor'] else 'indoor'} and "
         f"{'counts' if t['counts'] else 'does not count'} toward the living area. It "
         f"{'lies on a facade' if t['facade'] else 'needs no facade'}, is entered from {entry}"
         + (", and is " + " and ".join(sizes) if sizes else "") + ".")
    return f"- [{'x' if t.get('ticked') else ' '}] {s} <!-- id: {t.get('id') or name.casefold().replace(' ', '-')} -->"


def text_for(files: dict | None, master_text: str) -> str | None:
    """The master's `zones.md` with its zone lines replaced by the project's (`files`: its design files), or None when
    the project's table says what the master says, or when the lines could not be written so that they read back."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import zones as Z
    try:
        want = CO.project_zones(files)
        master = Z.parse(master_text)
        if CO.same_zone_list(master, want):
            return None
        new = [line_of(t) for t in want.get("types") or []]
        if not new or any(x is None for x in new):
            return None
        eol = "\r\n" if "\r\n" in master_text else "\n"
        lines = master_text.splitlines(keepends=True)
        at = [i for i, raw in enumerate(lines) if raw.lstrip().startswith(("- [x]", "- [ ]", "- [X]")) and "<!-- id:" in raw]
        if not at:
            return None
        head, tail = lines[:at[0]], lines[at[-1] + 1:]
        text = "".join(head) + eol.join(new) + eol + "".join(tail)
        return text if CO.same_zone_list(Z.parse(text), want) else None
    except Exception:   # noqa: BLE001  (the master's file then stays, as before)
        return None


def write(path, files: dict | None) -> bool:
    """`path` (a job's `zones.md`, already the master's copy) rewritten for the project's table; True when it changed."""
    path = Path(path)
    try:
        text = text_for(files, path.read_text(encoding="utf-8"))
        if text is None:
            return False
        path.write_bytes(text.encode("utf-8"))
        return True
    except OSError:
        return False
