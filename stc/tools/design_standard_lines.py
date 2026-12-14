"""Write every text a line of the standard criteria ever had (IN108, IN110, H343).

A criteria line of a project keeps the standard's check only while it says what the standard's line says: word for word
the text of some version of the standard's line (`floorplan-designer/design/criteria.md`, same id), or such a text with
other numbers in bold that the tools read. Anything else is a reworded line: its old check no longer holds and the line
is "not checked yet" until a check for it is approved (`stc.floorplan.linestate`). The served studio runs from a built
copy without git history, so the texts are kept as data: `src/stc/data/design_standard/criteria_lines.json`,
`{format, lines: {<id>: [text, ...]}}`, the texts in the order they first appeared. Run after every change of the
standard's criteria and commit the list with it (a test fails when the current standard's texts are missing).

    python tools/design_standard_lines.py           # write the list
    python tools/design_standard_lines.py --check   # exit 1 when the list is not up to date
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from stc.floorplan import designfiles as DF  # noqa: E402
from stc.floorplan import linestate as LS  # noqa: E402

REL = "floorplan-designer/design/criteria.md"
PAPER_HISTORY = ROOT / "tools" / "data" / "criteria_history_paper.json"


def _git(*args, cwd=ROOT) -> bytes:
    return subprocess.run(["git", "-C", str(cwd), *args], capture_output=True, check=True).stdout


def lines() -> dict:
    out: dict[str, list[str]] = {}
    # rebuild R5: the old repository's history of the file, frozen as data (by the recorder of slice 0, commit af53bf8),
    # then the hub's history (`rev:./path`, below stc/)
    texts = [t["text"] for t in json.loads(PAPER_HISTORY.read_text(encoding="utf-8"))["texts"]]
    for root in (ROOT,):
        try:
            revs = _git("log", "--full-history", "--reverse", "--format=%H", "HEAD", "--", REL, cwd=root).decode().split()
        except subprocess.CalledProcessError:
            revs = []
        for c in revs:
            try:
                texts.append(_git("show", f"{c}:./{REL}", cwd=root).decode("utf-8"))
            except subprocess.CalledProcessError:
                continue
    texts.append((ROOT / REL).read_bytes().decode("utf-8"))
    for t in texts:
        for x in DF.parse(t, "criteria"):
            if x["id"] and x["text"] not in out.setdefault(x["id"], []):
                out[x["id"]].append(x["text"])
    return {"format": LS.LINES_FORMAT, "note": __doc__.split("\n\n")[0].strip(), "lines": dict(sorted(out.items()))}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args(argv)
    doc = lines()
    data = (json.dumps(doc, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    if a.check:
        ok = LS.LINES_FILE.is_file() and LS.LINES_FILE.read_bytes() == data
        print("OK" if ok else f"{LS.LINES_FILE} is not up to date: run python tools/design_standard_lines.py")
        return 0 if ok else 1
    LS.LINES_FILE.write_bytes(data)
    print(f"wrote {LS.LINES_FILE} ({len(doc['lines'])} lines)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
