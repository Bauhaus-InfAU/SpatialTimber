"""The measures beyond the stored ones, measured by the archive's own code in stc (`stc.archive.interiors`), and what
the plan draws for each.

Two forms:
- `summary`: for every interior the values the plot and the panel read (efficiency, daylight, walk-through rooms, the
  kitchen, wet rooms on the facade, shafts). They are the archive's shared rows (`stc.archive.interiors.rows`), one
  file under `<hub>/local/cache/archive_rows/` that the Layout Generator reads too. When it is missing or stale the
  server builds it in the background (with the furniture it keeps); `python server/measures.py [processes]` builds it
  faster (a few minutes with 6 processes when none exists, seconds when only some interiors changed).
- `detail(id)`: one interior's drawing data for the selected plan: the daylight of its day rooms cell by cell, the
  access tree with the walking routes from door to door, the shafts with their fixtures, the wet rooms, the kitchen.
  Measured on demand (well under a second once the furniture is cached) and kept under `.state/measures/detail/`.

Engines used, never edited: `stc.floorplan.tools` (run_measure without furniture, compute_measures, daylight_spaces) and
`stc.evals.shafts` (analyse_apartment on the Furnisher's pieces, as the studio does). Walk-through rooms are read with a
hall as a hall, also one open to the living room (`stc.floorplan.hallway`, as the Design Studio counts them).
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path

from stc.archive import interiors as I
from stc.archive.interiors import (CELL, DARK_M, DAY, DETAIL_VERSION, G, _measured, detail_of, outline_rings,  # noqa: F401
                                   routes, shafts_of, shared_side, summary_of)

EXTRA = I.ROW_KEYS_EXTRA
# The judging safety net writes to the archive's facts store, so only the server run as itself does it (server.main sets
# this); the tests and any import never judge
JUDGE = False


class Measures:
    """The shared rows of every interior (read through `stc.archive.interiors.rows`, built in the background when
    missing or stale) and the detail of one, measured on demand and kept."""

    def __init__(self, archive, state_dir: Path):
        self.archive = archive
        self.dir = Path(state_dir) / "measures"
        self.lock = threading.Lock()
        got = I.rows(build=False, stale_ok=True)
        self.state = got["state"]                       # ready, stale (the last rows, being rebuilt), missing, building
        self.summary: dict[str, dict] = {r["id"]: r for r in got["rows"]}
        self.activity: dict | None = None             # while building: {busy, text, progress, since}

    def start(self) -> None:
        """Build the rows in the background if they are missing or stale (one process, with the furniture kept here),
        and first judge the archive under every criteria set if a set has no judgement kept for the archive as it is."""
        judged = self._judged() if JUDGE else True
        if self.state == "ready" and judged:
            return
        if self.state == "missing" or not judged:
            self.state = "building"
        threading.Thread(target=self._build, args=(judged,), daemon=True).start()

    @staticmethod
    def _judged() -> bool:
        from stc.archive import criteria_sets as CS
        try:
            return all(s["judged"] for s in CS.for_rows(I.archive_home(), cache=I.facts_path(), facts="none")["sets"])
        except Exception as e:  # noqa: BLE001  (the rows are built as they are)
            print("measures: reading the criteria sets failed:", e, file=sys.stderr)
            return True

    def _judge(self) -> None:
        """The safety net after a tools or furniture change (the studio's carry-over runs it first): facts and judgement
        of every criteria set, what is missing only (`criteria_sets.build`, resumable; seconds when only judging)."""
        from stc.archive import criteria_sets as CS
        self.activity = {"busy": True, "text": "Checking the archive against its criteria", "text_de": "Das Archiv wird nach seinen Kriterien geprüft",
                         "progress": None, "since": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
        CS.build(I.archive_home(), cache=I.facts_path(), procs=max(1, min(8, (os.cpu_count() or 2) // 2)),
                 progress=lambda *a: print("criteria:", *a, flush=True))
        self.archive.load()       # the store changed: the rows' sets as judged now

    def _build(self, judged: bool = True) -> None:
        if not judged:
            try:
                self._judge()
            except Exception as e:  # noqa: BLE001  (the rows are built as they are: their plans count as not judged)
                print("measures: judging the criteria sets failed:", e, file=sys.stderr)
        self.activity = {"busy": True, "text": "Measuring the archive", "text_de": "Das Archiv wird gemessen", "progress": 0.0,
                         "since": time.strftime("%Y-%m-%dT%H:%M:%S%z")}

        def step(done, total):
            self.activity = {**self.activity, "progress": round(done / total, 3) if total else 1.0}
        try:
            doc = I.build_rows(furniture=self.archive.furniture, progress=step)
        except Exception as e:  # noqa: BLE001
            print("measures: building the shared rows failed:", e, file=sys.stderr)
            return
        finally:
            self.activity = None
        with self.lock:
            self.summary, self.state = {r["id"]: r for r in doc["rows"]}, "ready"

    def row_extra(self, iid: str) -> dict:
        s = self.summary.get(iid)
        if not s or "error" in s:
            return {k: None for k in EXTRA}
        # the criteria sets are the archive's own (data.py, as judged now), never those of an older rows file
        return {k: v for k, v in s.items() if k not in ("id", "ckey", *I.CRITERIA_KEYS)}

    def detail(self, iid: str) -> dict | None:
        rec = self.archive.records.get(iid)
        if rec is None:
            return None
        f = self.dir / "detail" / f"{iid}.json"
        if f.is_file():
            try:
                got = json.loads(f.read_text(encoding="utf-8"))
                if got.get("version") == DETAIL_VERSION:
                    return got
            except ValueError:
                pass
        planj = self.archive.interior(iid)
        fu = self.archive.furniture(iid)
        got = detail_of(iid, rec, planj, fu)
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(got), encoding="utf-8")
        os.replace(tmp, f)
        return got


if __name__ == "__main__":
    # python server/measures.py [processes]: build the archive's shared rows now
    HERE = Path(__file__).resolve().parent
    os.environ.setdefault("STC_HOME", str(HERE.parents[2] / "archive"))
    os.environ.setdefault("STC_SCRATCH", str(HERE.parent / ".state" / "stc"))
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    t = time.time()
    doc = I.build_rows(processes=n, log=lambda s: print(s, flush=True))
    print("done", len(doc["rows"]), "measured now", doc["meta"]["measured_now"], "errors", doc["meta"]["errors"],
          f"{time.time() - t:.0f}s", I.rows_path())
