"""Tests of setup/export_archive.py on a made-up archive (no real archive is read).

    local\\envs\\stc\\Scripts\\python.exe -m unittest setup/test_export_archive.py -v
"""
from __future__ import annotations

import hashlib
import hmac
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
# two document paths that end in the same name: both get a numbered folder (dir1, dir2) in front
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


def shape(origin_root: str) -> dict:
    """A one-cell shape whose id is stc's own sh1 of its geometry; `origins` names a source root."""
    from stc.archive.importer.shapes import sh1
    c = {"key": "0,0;0.625,0;0.625,0.625;0,0.625", "type": "1r", "W": 1, "H": 1, "cells": [[0, 0]],
         "sides": [{"cell": [0, 0], "side": "N", "flag": "facade"}], "app_door": {"sides": [[0, 0, "S"]], "a_m": [0.1], "b_m": [0.5]}}
    sid = sh1(c, None)
    return {"format": 1, "id_version": "sh1", "shape_id": sid, "outline_key": c["key"], "type": c["type"], "W": 1, "H": 1,
            "cells": c["cells"], "sides": c["sides"], "app_door": c["app_door"], "door_wall": None,
            "origins": [{"file": "a.json", "root": origin_root}]}


RENAME = [("oldsrc_repo", "design_repo"), ("sources/oldsrc", "sources/design_repo"), ("rejected_by_alex", "rejected_by_lead")]
WORDS = [("Kim's", "the subdivision app's"), ("Alex", "the project lead"), ("when he approves", "when they approve")]
FIELDS = [("drop", "app.owner", None), ("set", "app.repo", "<subdivision_app_repo>")]
UUID = "123e4567-e89b-12d3-a456-426614174000"
KEY = b"k" * 32
def keyed(v: str, n: int) -> str:
    return hmac.new(KEY, v.encode(), hashlib.sha256).hexdigest()[:n]


def made_up(root: Path, leftover: str | None = None) -> dict:
    a = Archive(root)
    sh = shape("oldsrc_repo")
    a.write(f"archive/shapes/{sh['shape_id'][:2]}/{sh['shape_id']}.json", canon(sh) + b"\n")
    a.write("archive/FORMAT.md", b"Imported from `sources/oldsrc/` (read-only). Alex decided this. It is added when he approves it.\n")
    # a rule set file (named by id, referenced by the sha256 of its bytes) with a person in it, and its registry line
    rs = canon({"id": "r1", "rules": [{"id": "R1", "origin": {"by": "Alex (T024)"}}]}) + b"\n"
    a.write("archive/rulesets/r1.json", rs)
    a.write("archive/tables/rulesets.jsonl", canon({"file": "rulesets/r1.json", "id": "r1", "sha256": hashlib.sha256(rs).hexdigest()}) + b"\n")
    # a verdict whose field name and text name the person; keys must stay sorted after the rename
    a.write("archive/tables/verdicts.jsonl", canon({"rejected_by_alex": True, "text": "Line one.\nAlex rejected it", "who": "Alex"}) + b"\n")
    # an indented brief with the app's owner, a private repository and a possessive
    a.write("briefs/X/subdivisions.json", json.dumps({"app": {"repo": "https://example.org/private", "owner": "Kim Doe",
            "inputs_used": "Kim's export"}}, indent=1).encode() + b"\n")
    run = a.blob(canon({"run_header": True, "session_id": UUID}), "run_header")
    clean = a.blob(canon({"note": "no path here"}), "clean")                       # stays as it is
    leaf = a.blob(canon({"work_list": WS, "source_ref": {"root": "oldsrc_repo"}}), "stage")  # a path and a name: re-addressed
    # its meta names the file it was imported from in an older archive (history: kept, not a reference)
    a.write(f"archive/blobs/{leaf}.meta.json", canon({"bytes": len(canon({"work_list": WS, "source_ref": {"root": "oldsrc_repo"}})), "kind": "stage", "sha256": leaf,
                                                     "source_files": [f"old_archive/blobs/{leaf}"]}) + b"\n")
    code = a.blob(f'import sys\nsys.path.insert(0, r"{DOCS}")\nsys.path.insert(0, r"{CLASH[0]}")\nsys.path.insert(0, r"{CLASH[1]}")\n'.encode(), "code")
    mid = a.blob(canon({"stage": leaf, "code": code}), "set")                      # cites two changed blobs
    top = a.blob(canon({"set": mid, "clean": clean, "home": HOME}), "run")         # cites a blob that changes only by citing
    occ = {"occ_id": "0123456789abcdef0123", "hash": "d" * 64, "inputs": {"prompt_sent_blob": top, "clean_blob": clean, "run_blob": run},
           "who": {"session_id": UUID}, "design_time_ruleset": {"effective": {"hash": hashlib.sha256(rs).hexdigest()}},
           "kept_floors": WS.replace(BS, BS + BS) if leftover is None else leftover, "project": {"path_sha256": "e" * 64},
           "quality": {"who.model": "reconstructed"}}
    a.write("archive/tables/occurrences/2026-12.jsonl", canon(occ) + b"\n")
    a.write("archive/drawings/ab/" + "d" * 64 + ".json", canon({"hash": "d" * 64, "layout": {"legend": {"a": "living"}}}) + b"\n")
    a.write(".gitignore", b"/cache/\n")
    return {"clean": clean, "leaf": leaf, "code": code, "mid": mid, "top": top, "shape": sh["shape_id"]}


class ExportTest(unittest.TestCase):
    def run_export(self, leftover=None, deny=(), binary=None):
        d = Path(self.tmp.name)
        ids = made_up(d / "home", leftover)
        if binary is not None:
            (d / "home" / "briefs").mkdir(exist_ok=True)
            (d / "home" / "briefs" / "plan.png").write_bytes(b"\x89PNG\xff\xfe" + binary)
        rep = EX.export(d / "home", d / "out", list(deny), RENAME, WORDS, FIELDS, ["session_id", "path_sha256"], hash_secret=KEY)
        return ids, rep, d / "out" / "tree"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_paths_cleaned_and_chain_readdressed(self):
        ids, rep, tree = self.run_export(deny=["someone", "Some Firm", "Kim Doe", "Alex", "oldsrc"])
        self.assertTrue(rep["passed"], rep["first"])
        self.assertEqual(rep["counts_export"]["blobs"], 6)
        # the clean blob keeps its name; the four others (two by their own path, two only by citing) are re-addressed
        names = {p.name for p in (tree / "archive" / "blobs").iterdir() if not p.name.endswith(".meta.json")}
        self.assertIn(ids["clean"], names)
        for k in ("leaf", "code", "mid", "top"):
            self.assertNotIn(ids[k], names, k)
        self.assertEqual(rep["readdressed"], 6)   # five blobs (one by its session id) and the rule set file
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
        for f, n in (("Papers", "dir1"), ("Tasks", "dir2")):
            self.assertIn(f'r"<documents>{BS}{n}{BS}scripts"', code)
        self.assertNotIn("Conf 2027", code)
        self.assertEqual((tree / ".gitattributes").read_text(encoding="utf-8").splitlines()[-1], "* -text")
        self.assertEqual(top["home"], "<home>/notes.txt")
        self.assertEqual(occ["kept_floors"], "<workspace>" + BS + BS + "tool" + BS + BS + "run.json")
        # kept as they are: the occurrence id, the project hash, the drawing; *.pkl ignored; a README draft
        self.assertEqual(occ["occ_id"], "0123456789abcdef0123")
        lm = json.loads((tree / "archive" / "blobs" / f"{mid['stage']}.meta.json").read_bytes())
        self.assertEqual(lm["source_files"], [f"old_archive/blobs/{ids['leaf']}"])
        # the names renamed everywhere, the shape keeps its id (sh1 of the geometry), the gate checked it
        self.assertEqual(leaf["source_ref"]["root"], "design_repo")
        self.assertIn("sources/design_repo/", (tree / "archive" / "FORMAT.md").read_text(encoding="utf-8"))
        sp = tree / "archive" / "shapes" / ids["shape"][:2] / f"{ids['shape']}.json"
        self.assertEqual(json.loads(sp.read_bytes())["origins"][0]["root"], "design_repo")
        self.assertEqual(rep["shape_ids"], {"checked": 1, "differ": 0, "error": None})
        self.assertEqual([r["replaced"] for r in rep["renamed"]], [2, 1, 1])
        # words: as a word, after an escaped newline, capitalised at a sentence start; the possessive keeps its 's
        fm = (tree / "archive" / "FORMAT.md").read_text(encoding="utf-8")
        self.assertIn("(read-only). The project lead decided this. It is added when they approve it.", fm)
        vd = (tree / "archive" / "tables" / "verdicts.jsonl").read_text(encoding="utf-8")
        self.assertEqual(json.loads(vd), {"rejected_by_lead": True, "text": "Line one.\nThe project lead rejected it", "who": "the project lead"})
        self.assertEqual(vd, canon(json.loads(vd)).decode() + "\n")   # canonical again after the key's rename
        # the rule set file changed: its registry line and the occurrence name its new sha256
        rsb = (tree / "archive" / "rulesets" / "r1.json").read_bytes()
        self.assertIn(b"the project lead (T024)", rsb)
        reg = json.loads((tree / "archive" / "tables" / "rulesets.jsonl").read_bytes())
        self.assertEqual(reg["sha256"], hashlib.sha256(rsb).hexdigest())
        self.assertEqual(occ["design_time_ruleset"]["effective"]["hash"], hashlib.sha256(rsb).hexdigest())
        # fields: owner dropped, repository replaced, the indented format kept; the possessive replaced
        sd = (tree / "briefs" / "X" / "subdivisions.json").read_text(encoding="utf-8")
        self.assertEqual(json.loads(sd), {"app": {"repo": "<subdivision_app_repo>", "inputs_used": "the subdivision app's export"}})
        self.assertEqual(sd, json.dumps(json.loads(sd), indent=1) + "\n")
        # session ids: 12 hex of the keyed hash, equal in the table and the blob; the path hash 64 hex of it
        h12 = keyed(UUID, 12)
        self.assertEqual(occ["who"]["session_id"], h12)
        self.assertEqual(json.loads((tree / "archive" / "blobs" / occ["inputs"]["run_blob"]).read_bytes())["session_id"], h12)
        self.assertEqual(rep["hashed_values"], 2)
        self.assertEqual(occ["project"]["path_sha256"], keyed("e" * 64, 64))
        readme = (tree / "README.md").read_text(encoding="utf-8")
        self.assertIn("`reconstructed` (1 occurrences)", readme)
        self.assertIn("`sources[].field`", readme)
        self.assertNotIn("{", readme.split("## Reading it")[0].replace("`{", ""))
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

    def test_renamed_name_left_and_shape_id_fail_the_gate(self):
        # a binary file is not rewritten, so an old name in it stays and fails the gate
        _, rep, _ = self.run_export(binary=b"oldsrc_repo")
        self.assertFalse(rep["passed"])
        self.assertIn("renamed name left", rep["by_check"])
        # a shape whose stored id is not the sh1 of its geometry is found
        sh = shape("x")
        bad = dict(sh, cells=[[0, 0], [1, 0]])
        self.assertEqual(EX.shape_ids({f"archive/shapes/aa/{sh['shape_id']}.json": canon(bad)})["differ"], [f"archive/shapes/aa/{sh['shape_id']}.json"])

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
