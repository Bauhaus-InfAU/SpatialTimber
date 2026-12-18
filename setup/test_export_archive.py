"""Tests of setup/export_archive.py on a made-up archive (no real archive is read).

    local\\envs\\stc\\Scripts\\python.exe -m unittest setup/test_export_archive.py -v
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

_spec = importlib.util.spec_from_file_location("export_archive", Path(__file__).resolve().parent / "export_archive.py")
EX = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(EX)

BS = "\\"
# made-up user folder paths in the three forms a file holds (built here, so this file names no real folder)
WS = "C:" + BS + "Users" + BS + "someone" + BS + "Dev" + BS + "SpatialTimber" + BS + "tool" + BS + "run.json"
DOCS = "C:/" + "Users" + "/someone/Some Firm/SpatialTimber - Documents/Papers/Conf 2027/brief.py"
# two document paths that end in the same name: both get a short hash of their dropped folders
CLASH = ["C:" + BS + "Users" + BS + "someone" + BS + "Some Firm" + BS + "SpatialTimber - Documents" + BS + f + BS + "scripts" for f in ("Papers", "Tasks")]
HOME = "/" + "Users" + "/someone/notes.txt"


def canon(o) -> bytes:
    return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


class Archive:
    """A tiny archive home: blobs with metas, one occurrence table, one drawing."""

    def __init__(self, root: Path):
        self.root = root
        (root / "archive" / "blobs").mkdir(parents=True)
        (root / "archive" / "tables" / "occurrences").mkdir(parents=True)
        (root / "archive" / "drawings" / "ab").mkdir(parents=True)

    def blob(self, data: bytes, kind: str) -> str:
        h = hashlib.sha256(data).hexdigest()
        (self.root / "archive" / "blobs" / h).write_bytes(data)
        (self.root / "archive" / "blobs" / f"{h}.meta.json").write_bytes(canon({"bytes": len(data), "kind": kind, "sha256": h}) + b"\n")
        return h

    def write(self, rel: str, data: bytes) -> None:
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)


def made_up(root: Path, leftover: str | None = None) -> dict:
    a = Archive(root)
    clean = a.blob(canon({"note": "no path here"}), "clean")                       # stays as it is
    leaf = a.blob(canon({"work_list": WS}), "stage")                               # a path: re-addressed
    # its meta names the file it was imported from in an older archive (history: kept, not a reference)
    a.write(f"archive/blobs/{leaf}.meta.json", canon({"bytes": len(canon({"work_list": WS})), "kind": "stage", "sha256": leaf,
                                                     "source_files": [f"old_archive/blobs/{leaf}"]}) + b"\n")
    code = a.blob(f'import sys\nsys.path.insert(0, r"{DOCS}")\nsys.path.insert(0, r"{CLASH[0]}")\nsys.path.insert(0, r"{CLASH[1]}")\n'.encode(), "code")
    mid = a.blob(canon({"stage": leaf, "code": code}), "set")                      # cites two changed blobs
    top = a.blob(canon({"set": mid, "clean": clean, "home": HOME}), "run")         # cites a blob that changes only by citing
    occ = {"occ_id": "0123456789abcdef0123", "hash": "d" * 64, "inputs": {"prompt_sent_blob": top, "clean_blob": clean},
           "kept_floors": WS.replace(BS, BS + BS) if leftover is None else leftover, "project": {"path_sha256": "e" * 64}}
    a.write("archive/tables/occurrences/2026-12.jsonl", canon(occ) + b"\n")
    a.write("archive/drawings/ab/" + "d" * 64 + ".json", canon({"hash": "d" * 64, "layout": {"legend": {"a": "living"}}}) + b"\n")
    a.write(".gitignore", b"/cache/\n")
    return {"clean": clean, "leaf": leaf, "code": code, "mid": mid, "top": top}


class ExportTest(unittest.TestCase):
    def run_export(self, leftover=None, deny=()):
        d = Path(self.tmp.name)
        ids = made_up(d / "home", leftover)
        rep = EX.export(d / "home", d / "out", list(deny))
        return ids, rep, d / "out" / "tree"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_paths_cleaned_and_chain_readdressed(self):
        ids, rep, tree = self.run_export(deny=["someone", "Some Firm"])
        self.assertTrue(rep["passed"], rep["first"])
        self.assertEqual(rep["counts_export"]["blobs"], 5)
        # the clean blob keeps its name; the four others (two by their own path, two only by citing) are re-addressed
        names = {p.name for p in (tree / "archive" / "blobs").iterdir() if not p.name.endswith(".meta.json")}
        self.assertIn(ids["clean"], names)
        for k in ("leaf", "code", "mid", "top"):
            self.assertNotIn(ids[k], names, k)
        self.assertEqual(rep["blobs_readdressed"], 4)
        self.assertGreaterEqual(rep["rounds"], 3)
        # every blob hashes to its name and the chain resolves from the table down
        for n in names:
            self.assertEqual(hashlib.sha256((tree / "archive" / "blobs" / n).read_bytes()).hexdigest(), n)
            m = json.loads((tree / "archive" / "blobs" / f"{n}.meta.json").read_bytes())
            self.assertEqual((m["sha256"], m["bytes"]), (n, (tree / "archive" / "blobs" / n).stat().st_size))
        occ = json.loads((tree / "archive" / "tables" / "occurrences" / "2026-12.jsonl").read_text(encoding="utf-8"))
        top = json.loads((tree / "archive" / "blobs" / occ["inputs"]["prompt_sent_blob"]).read_bytes())
        mid = json.loads((tree / "archive" / "blobs" / top["set"]).read_bytes())
        leaf = json.loads((tree / "archive" / "blobs" / mid["stage"]).read_bytes())
        code = (tree / "archive" / "blobs" / mid["code"]).read_text(encoding="utf-8")
        self.assertEqual(leaf["work_list"], "<workspace>" + BS + "tool" + BS + "run.json")
        self.assertIn('r"<documents>/brief.py"', code)
        for f in ("Papers", "Tasks"):
            h = hashlib.sha256(f.encode()).hexdigest()[:6]
            self.assertIn(f'r"<documents>{BS}{h}{BS}scripts"', code)
        self.assertNotIn("Conf 2027", code)
        self.assertEqual((tree / ".gitattributes").read_text(encoding="utf-8").splitlines()[-1], "* -text")
        self.assertEqual(top["home"], "<home>/notes.txt")
        self.assertEqual(occ["kept_floors"], "<workspace>" + BS + BS + "tool" + BS + BS + "run.json")
        # kept as they are: the occurrence id, the project hash, the drawing; *.pkl ignored; a README draft
        self.assertEqual(occ["occ_id"], "0123456789abcdef0123")
        lm = json.loads((tree / "archive" / "blobs" / f"{mid['stage']}.meta.json").read_bytes())
        self.assertEqual(lm["source_files"], [f"old_archive/blobs/{ids['leaf']}"])
        self.assertEqual(occ["project"]["path_sha256"], "e" * 64)
        self.assertTrue((tree / "archive" / "drawings" / "ab" / ("d" * 64 + ".json")).is_file())
        self.assertIn("*.pkl", (tree / ".gitignore").read_text(encoding="utf-8").split("\n"))
        self.assertIn("CC BY 4.0", (tree / "README.md").read_text(encoding="utf-8"))

    def test_leftover_fails_the_gate(self):
        # a user folder path the cleaning does not take (no drive, no leading slash) and a mail address
        _, rep, _ = self.run_export(leftover="Users" + BS + "someone" + BS + "x and someone" + "@" + "example.org and <documents>/Papers/x.md", deny=["someone"])
        self.assertFalse(rep["passed"])
        self.assertIn("user folder path", rep["by_check"])
        self.assertIn("mail address", rep["by_check"])
        self.assertIn("denied word", rep["by_check"])
        self.assertIn("documents folder kept", rep["by_check"])

    def test_refuses_bad_outputs(self):
        d = Path(self.tmp.name)
        made_up(d / "home")
        (d / "taken").mkdir()
        with self.assertRaises(SystemExit):
            EX.check_out(d / "taken", d / "home")
        with self.assertRaises(SystemExit):
            EX.check_out(d / "home" / "export", d / "home")


if __name__ == "__main__":
    unittest.main()
