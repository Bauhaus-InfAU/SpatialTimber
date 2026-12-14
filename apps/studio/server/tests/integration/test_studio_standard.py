"""A project follows the standard design files (decision IN75, handover H269; `stc_studio/standard.py`).

The list of the standard's versions ends with the current standard; a project made from an older standard follows it
(also one made before the record existed); a file changed in the project does not follow, says what differs, and the
take-over keeps the project's version; the keys made from the files change with them; a copy that differs only in its
line endings counts as the standard's. Each test makes its own standard in a temporary folder (no git, no measuring).
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import designfiles as DF
from stc_studio import app as A
from stc_studio import brief as BR
from stc_studio import project as PJ
from stc_studio import standard as SD

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
MASTER = config.library_root() / "floorplan-designer" / "design"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


class Standard:
    """A standard of its own in a folder, with its list of versions, put in place of the repo's."""

    def __init__(self, tmp_path: Path, monkeypatch):
        self.dir = tmp_path / "standard"
        shutil.copytree(MASTER, self.dir)
        self.list = tmp_path / "versions.json"
        self.doc = {"format": SD.VERSIONS_FORMAT, "files": {f: [] for f in SD.FILES}}
        for f in SD.FILES:
            self._add(f, "2026-11-01")
        self._save()
        monkeypatch.setattr(DF, "master_dir", lambda: self.dir)
        monkeypatch.setattr(SD, "VERSIONS_FILE", self.list)
        SD._VCACHE.clear()

    def _add(self, f, date):
        self.doc["files"][f].append({"hash": SD.content_hash((self.dir / f"{f}.md").read_bytes()), "date": date, "commit": None})

    def _save(self):
        self.list.write_bytes((json.dumps(self.doc, indent=1) + "\n").encode("utf-8"))
        SD._VCACHE.clear()

    def change(self, f, old, new, date="2026-11-24"):
        """A newer standard: `old` replaced by `new` in file `f`, the version added to the list."""
        fp = self.dir / f"{f}.md"
        t = fp.read_bytes().decode("utf-8")
        assert t.count(old) == 1, old
        fp.write_bytes(t.replace(old, new).encode("utf-8"))
        self._add(f, date)
        self._save()


def _line(f: str, iid: str) -> str:
    t = (MASTER / f"{f}.md").read_bytes().decode("utf-8")
    return next(ln for ln in t.splitlines() if f"<!-- id: {iid} -->" in ln)


def _first_number_line(f: str) -> tuple[str, str, str]:
    """(id, the line, the line with the first number in bold of its sentence raised by one) of the first ticked line
    that has one."""
    import re
    for x in DF.parse((MASTER / f"{f}.md").read_text(encoding="utf-8"), f):
        if not x["ticked"] or not x.get("id"):
            continue
        raw = _line(f, x["id"])
        bolds = list(re.finditer(r"\*\*([^*]+)\*\*", raw))
        if bolds and bolds[0].start() == raw.index("]") + 2 and bolds[0].group(1).endswith("."):
            bolds = bolds[1:]   # the title (DP22)
        for m in bolds:
            n = re.search(r"\d+(?:\.\d+)?", m.group(1))
            if n:
                a, z = m.start(1) + n.start(), m.start(1) + n.end()
                bumped = f"{float(n.group(0)) + 1:g}"
                return x["id"], raw, raw[:a] + bumped + raw[z:]
    raise AssertionError(f"no ticked line with a number in {f}")


def new_project(tmp_path, name="Std") -> Path:
    r = PJ.new(name, str(tmp_path / name))
    return Path(r["folder"])


# ---------------------------------------------------------------------------------------------------- tests --

def test_the_list_of_versions_ends_with_the_current_standard():
    """Run `python tools/design_standard_versions.py` after a change of a standard file (and commit the list)."""
    vs = json.loads(SD.VERSIONS_FILE.read_bytes().decode("utf-8"))
    assert vs["format"] == SD.VERSIONS_FORMAT
    for f in SD.FILES:
        cur = SD.content_hash((MASTER / f"{f}.md").read_bytes())
        entries = vs["files"][f]
        assert entries and entries[-1]["hash"] == cur, (
            f"{f}.md: the standard's current content {cur} is not the last entry of {SD.VERSIONS_FILE}; "
            "run python tools/design_standard_versions.py")
        assert len({e["hash"] for e in entries}) == len(entries), f"{f}: a version listed twice"


def test_a_project_made_from_an_older_standard_follows(tmp_path, monkeypatch):
    std = Standard(tmp_path, monkeypatch)
    p = new_project(tmp_path)
    rec = SD.read_record(p)
    assert set(rec["files"]) == set(SD.FILES) and all(rec["files"][f]["date"] == "2026-11-01" for f in SD.FILES)
    old_stamp, old_snap = BR.stamp(p), BR.snapshot(p)
    from stc_studio import candidates as C
    from stc_studio import edits as ED
    old_key = ED.inputs_key({"id": "x"}, old_snap, "")
    old_files = C.files_of(p)
    iid, raw, new = _first_number_line("criteria")
    std.change("criteria", raw, new)
    v = ok("brief_read", {"folder": str(p)})
    assert (p / "brief" / "criteria.md").read_bytes() == (std.dir / "criteria.md").read_bytes()
    for f in ("goals", "strategies", "measures"):
        assert (p / "brief" / f"{f}.md").read_bytes() == (MASTER / f"{f}.md").read_bytes()
    st = v["standard"]
    assert {f: st["files"][f]["state"] for f in SD.FILES} == dict.fromkeys(SD.FILES, "follows")
    assert st["files"]["criteria"]["standard_date"] == "2026-11-24" and st["files"]["criteria"]["current"]
    n = st["notices"][-1]
    assert n["kind"] == "standard" and n["files"] == ["criteria"] and n["why"] == "follow"
    assert [c["id"] for c in n["changes"]] == [iid] and n["changes"][0]["change"] == "number"
    assert iid in n["line"] and "no accepted interiors" in n["line"], n["line"]
    assert SD.read_record(p)["files"]["criteria"]["date"] == "2026-11-24"
    # the keys made from the files follow
    assert BR.stamp(p) != old_stamp
    assert ED.inputs_key({"id": "x"}, BR.snapshot(p), "") != old_key
    assert C.files_of(p)["criteria"] != old_files["criteria"]
    # nothing moves twice; the page's stamp holds while nothing changes
    assert SD.follow(p)["moved"] == [] and len(SD.notices(p)) == 1
    assert ok("brief_read", {"folder": str(p), "stamp": v["stamp"]}) == {"same": True, "stamp": v["stamp"]}


def test_a_project_made_before_the_record_follows_by_the_list(tmp_path, monkeypatch):
    std = Standard(tmp_path, monkeypatch)
    p = new_project(tmp_path)
    SD.record_path(p).unlink()
    # a copy with CRLF line endings and no newline at the end still counts as the standard's version
    fp = p / "brief" / "goals.md"
    fp.write_bytes(fp.read_bytes().replace(b"\n", b"\r\n").rstrip(b"\r\n"))
    iid, raw, new = _first_number_line("criteria")
    std.change("criteria", raw, new)
    r = PJ.open_project(str(p))
    assert r["folder"] == str(p)
    assert (p / "brief" / "criteria.md").read_bytes() == (std.dir / "criteria.md").read_bytes()
    assert SD.file_state(p, "goals")["state"] == "follows"
    assert b"\r\n" in (p / "brief" / "goals.md").read_bytes()   # left as it is: the same content, nothing to move
    assert set(SD.read_record(p)["files"]) == set(SD.FILES)
    kept = [d for d in (p / "brief" / ".history").iterdir()]
    assert len(kept) == 1 and (kept[0] / "criteria.md").read_bytes() == (MASTER / "criteria.md").read_bytes()


def test_a_changed_file_keeps_its_version_and_the_take_over_keeps_it_aside(tmp_path, monkeypatch):
    std = Standard(tmp_path, monkeypatch)
    p = new_project(tmp_path)
    iid, raw, new = _first_number_line("criteria")
    ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": iid, "ticked": False})
    mine = (p / "brief" / "criteria.md").read_bytes()
    assert SD.file_state(p, "criteria")["state"] == "changed"
    assert SD.file_state(p, "criteria")["standard_changed_since"] is False
    std.change("criteria", raw, new)
    v = ok("brief_read", {"folder": str(p)})
    assert (p / "brief" / "criteria.md").read_bytes() == mine
    s = v["standard"]["files"]["criteria"]
    assert s["state"] == "changed" and s["standard_changed_since"] is True and s["standard_date"] == "2026-11-24"
    kinds = {(c["id"], c["change"]) for c in s["differs"]}
    assert (iid, "number") in kinds and (iid, "ticked") in kinds, s["differs"]
    assert all(c["words"].startswith(iid) for c in s["differs"]) and "->" in next(c["words"] for c in s["differs"] if c["change"] == "number")
    assert v["standard"]["notices"] == []
    # the take-over: the standard's file, the project's version kept and named
    r = ok("brief_take_over", {"folder": str(p), "file": "criteria"})
    assert (p / "brief" / "criteria.md").read_bytes() == (std.dir / "criteria.md").read_bytes()
    kept = p / r["done"]["kept"]
    assert kept.read_bytes() == mine and kept.parent.parent.name == ".history"
    assert r["done"]["kept"] in r["done"]["notice"]["line"]
    assert r["brief"]["standard"]["files"]["criteria"]["state"] == "follows"
    st, e = call("brief_take_over", {"folder": str(p), "file": "nope"})
    assert st == 400 and "unknown design file" in json.dumps(e)


def test_a_reset_file_follows_again(tmp_path, monkeypatch):
    std = Standard(tmp_path, monkeypatch)
    p = new_project(tmp_path)
    iid, raw, new = _first_number_line("criteria")
    ok("brief_edit", {"folder": str(p), "op": "tick", "file": "criteria", "id": iid, "ticked": False})
    ok("brief_reset", {"folder": str(p), "files": ["criteria"]})
    std.change("criteria", raw, new)
    SD.follow(p)
    assert (p / "brief" / "criteria.md").read_bytes() == (std.dir / "criteria.md").read_bytes()
