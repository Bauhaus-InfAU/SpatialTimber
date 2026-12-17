"""Tests of the Apartment Archive server against the real archive and engine (read-only).

Run from apps/archive:  ..\\..\\local\\envs\\stc\\Scripts\\python.exe server\\test_server.py -v
The engine search (about 45 s cold) runs only with ARCHIVE_SLOW=1.
It serves on a free port of 127.0.0.1, so it does not touch a server already running on 8771.
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("archive_server", Path(__file__).resolve().parent / "server.py")
server = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(server)  # the folder is also named server, so load the file itself

RECT = {"points": [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], "kinds": ["facade", "facade", "party", "party"],
        "entrance": {"seg": 2, "t0": 5.0, "t1": 8.75}, "type": "3r"}


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.Handler.app = server.App()
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.srv.daemon_threads = True
        cls.base = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def call(self, path, body=None):
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"}, method="GET" if body is None else "POST")
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_health(self):
        code, h = self.call("/api/health")
        self.assertEqual(code, 200)
        self.assertTrue(h["ok"])
        self.assertEqual(h["app"], "archive")
        self.assertFalse(h["gpu"])
        self.assertNotIn("error", h["engine"])
        self.assertGreater(h["engine"]["interiors"], 1000)

    def test_interiors_and_one_plan(self):
        code, d = self.call("/api/interiors")
        self.assertEqual(code, 200)
        rows = d["rows"]
        self.assertEqual({r["type"] for r in rows}, {"1r", "2r", "3r", "4r", "5r"})
        self.assertTrue(all(r["furn"] is not None for r in rows))
        best = max(rows, key=lambda r: (r["furn"], -r["hall"]))
        code, p = self.call(f"/api/interior/{best['id']}")
        self.assertEqual(code, 200)
        self.assertGreater(len(p["rooms"]), 1)
        self.assertTrue(any(dr["entrance"] for dr in p["doors"]))
        self.assertTrue(any(r["windows"] for r in p["rooms"]))
        for r in p["rooms"]:
            for x, y in r["polygon"]:
                self.assertTrue(-0.01 <= x <= p["w"] + 0.01 and -0.01 <= y <= p["h"] + 0.01, (r["id"], x, y))

    def test_new_measures(self):
        code, d = self.call("/api/interiors")
        self.assertEqual(code, 200)
        rows = d["rows"]
        if d["meta"]["measures"] != "ready":
            self.skipTest("the measures summary is still being built (python server/measures.py builds it)")
        for k in ("eff", "day", "walk", "kitchen", "wet", "shafts"):
            self.assertGreater(sum(1 for r in rows if r[k] is not None), 1500, k)
        self.assertTrue(all(0 <= r["eff"] <= 1 for r in rows if r["eff"] is not None))
        r = next(r for r in rows if r["walk"] and r["shafts"])
        code, m = self.call(f"/api/measures/{r['id']}")
        self.assertEqual(code, 200)
        self.assertEqual(sorted(m["walk"]["rooms"]), sorted(r["walk_rooms"]))
        self.assertEqual(set(m["walk"]["routes"]), set(m["walk"]["entered_from"]))
        self.assertTrue(all(len(p) >= 2 for p in m["walk"]["routes"].values()))
        self.assertEqual(m["shafts"]["count"], r["shafts"])
        self.assertTrue(all(f["shaft"] is not None for f in m["shafts"]["fixtures"]))
        self.assertTrue(m["daylight"] and all(d["cells"] for d in m["daylight"]))
        self.assertEqual(self.call("/api/measures/nope")[0], 404)

    def test_outline_answers_at_once(self):
        t = time.time()
        code, o = self.call("/api/outline", RECT)
        self.assertEqual(code, 200)
        self.assertLess(time.time() - t, 5)
        self.assertAlmostEqual(o["area"], 84.375, places=2)
        self.assertGreaterEqual(o["same_type"], 1)
        self.assertGreaterEqual(o["same"], o["same_type"])

    def test_fit_follows_the_outline(self):
        """A picked interior fitted to a changed outline: as drawn on its own outline, stretched by whole bands on a
        wider one (the same rooms, each wider), refused with a reason when no stretch fits."""
        for _ in range(60):   # the stretch index loads on a thread at start
            code, o = self.call("/api/outline", RECT)
            if o.get("stretched") is not None or o.get("stretched_error"):
                break
            time.sleep(1)
        self.assertEqual(code, 200)
        if o.get("stretched_error"):
            self.skipTest(f"no stretch index: {o['stretched_error']}")
        same = o["items"][0]["id"]
        code, f = self.call("/api/fit", dict(RECT, drawing=same))
        self.assertEqual(code, 200)
        self.assertTrue(f["ok"], f)
        self.assertEqual(f["fit"], "same")
        wide = dict(RECT, points=[[0, 0], [11.875, 0], [11.875, 7.5], [0, 7.5]], entrance={"seg": 2, "t0": 5.0, "t1": 8.75})
        st = o["stretched_items"][0]
        code, a = self.call("/api/fit", dict(RECT, drawing=st["drawing"], t=st.get("t")))
        code2, b = self.call("/api/fit", dict(wide, drawing=st["drawing"], t=a.get("t")))
        self.assertEqual((code, code2), (200, 200))
        if b["ok"]:   # one band wider: the same rooms, the plan 0.625 m wider
            self.assertEqual(b["fit"], "stretched")
            self.assertEqual([r["id"] for r in a["plan"]["rooms"]], [r["id"] for r in b["plan"]["rooms"]])
            self.assertAlmostEqual(b["plan"]["w"] - a["plan"]["w"], 0.625, places=3)
            self.assertEqual(self.call(f"/api/search/{b['job']}/furniture/nope")[0], 404)
        far = dict(RECT, points=[[0, 0], [20, 0], [20, 7.5], [0, 7.5]], entrance={"seg": 2, "t0": 5.0, "t1": 8.75})
        code, c = self.call("/api/fit", dict(far, drawing=st["drawing"]))
        self.assertEqual(code, 200)
        self.assertFalse(c["ok"])
        self.assertTrue(c["reason"])
        self.assertEqual(self.call("/api/fit", dict(RECT, drawing="nope"))[0], 400)

    def test_fit_edits_one_room(self):
        """A step or a notch of the outline: the interior stretched by whole bands and one room edited (the engine's
        second pass), judged in full before it is taken; the block named in the answer."""
        for _ in range(60):
            code, o = self.call("/api/outline", RECT)
            if o.get("stretched") is not None or o.get("stretched_error"):
                break
            time.sleep(1)
        if o.get("stretched_error"):
            self.skipTest(f"no stretch index: {o['stretched_error']}")
        iid = next((r for r in self.call("/api/interiors")[1]["rows"] if r["id"].startswith("9b66466d4fed")), None)
        if iid is None:
            self.skipTest("the test interior is not in this archive")
        H = 8.125
        kinds = ["facade"] * 4 + ["party", "party"]
        step = {"points": [[0, -0.625], [7.5, -0.625], [7.5, 0], [12.5, 0], [12.5, H], [0, H]], "kinds": kinds,
                "entrance": {"seg": 4, "t0": 0, "t1": 12.5}, "type": "3r"}
        notch = dict(step, points=[[0, 0.625], [5.0, 0.625], [5.0, 0], [12.5, 0], [12.5, H], [0, H]])
        for name, oo in (("step", step), ("notch", notch)):
            code, f = self.call("/api/fit", dict(oo, drawing=iid["id"]))
            self.assertEqual(code, 200)
            self.assertTrue(f["ok"], (name, f))
            self.assertEqual(f["fit"], "stretched")
            self.assertIn(f["local"]["kind"], ("add", "cut"))
            self.assertTrue(f["local"]["room"])
            self.assertGreater(f["local"]["m2"], 0)
        code, info = self.call("/api/outline", step)
        self.assertEqual(code, 200)
        self.assertTrue(any("local" in x for x in info["stretched_items"]), "the step lists edited interiors")

    def test_bad_requests(self):
        self.assertEqual(self.call("/api/outline", {"points": [[0, 0], [1, 0], [1, 1]]})[0], 400)
        self.assertEqual(self.call("/api/interior/nope")[0], 404)
        self.assertEqual(self.call("/api/search/nope")[0], 404)
        self.assertEqual(self.call("/api/nothing")[0], 404)

    def test_sentences_in_two_languages(self):
        # an outline error keeps its English and carries its code; every code has English and German (ui rule 32)
        st, e = self.call("/api/outline", {"points": [[0, 0], [1, 0], [1, 1]]})
        self.assertEqual(st, 400)
        self.assertEqual(e["error"], "an outline needs at least four corners")
        self.assertEqual(e["code"], "outline.corners")
        st, t = self.call("/api/texts")
        self.assertEqual(st, 200)
        self.assertEqual(set(t["en"]), set(t["de"]))
        self.assertIn("fit.none", t["de"])

    @unittest.skipUnless(os.environ.get("ARCHIVE_SLOW") == "1", "the engine search takes about 45 s: set ARCHIVE_SLOW=1")
    def test_search_places_and_judges(self):
        code, j = self.call("/api/search", RECT)
        self.assertEqual(code, 200)
        deadline = time.time() + 240
        while j["state"] not in ("done", "failed") and time.time() < deadline:
            time.sleep(2)
            j = self.call(f"/api/search/{j['id']}")[1]
        self.assertEqual(j["state"], "done", j.get("error"))
        self.assertGreaterEqual(len(j["results"]), 1)
        top = j["results"][0]
        self.assertIsNotNone(top["furn"])
        self.assertTrue(top["plan"]["rooms"])


class MadeTest(unittest.TestCase):
    """The provenance read (data.studio_made) on a made-up archive home: no real archive row is touched."""

    def test_studio_made_on_a_test_home(self):
        import tempfile
        data = sys.modules.get("data") or __import__("data")
        with tempfile.TemporaryDirectory() as d:
            t = Path(d) / "archive" / "tables"
            (t / "occurrences").mkdir(parents=True)
            occ = [
                # an interior added by the studio's archive addition, designed by an agent
                {"hash": "a1", "archive": "stc_add", "time": "2026-12-20T10:00:00", "who": {"designer_kind": "agent", "model": "opus"},
                 "inputs": {"brief_id": "studio-next:p1", "studio": {"project_id": "p1"}}, "project": {"name": "a working name"}},
                # one drawn by a person in the studio, door-snapped afterwards (the facts id is the moved version)
                {"hash": "h1", "archive": "stc_add", "time": "2026-12-21T09:00:00", "who": {"designer_kind": "human"},
                 "inputs": {"brief_id": "studio-next:p1", "studio": {"project_id": "p1"}}},
                # the archive's own: a refill addition and an imported one
                {"hash": "r1", "archive": "stc_add", "time": "2026-11-23T00:00:00", "who": {"designer_kind": "agent", "model": "opus"},
                 "inputs": {"brief_id": "refill:x"}},
                {"hash": "i1", "archive": "design_archive", "time": "2026-10-01T00:00:00", "who": {"designer_kind": "agent"}},
                # a drawing the archive had, later also added from the studio: stays the archive's
                {"hash": "b1", "archive": "design_archive", "time": "2026-10-01T00:00:00", "who": {"designer_kind": "agent"}},
                {"hash": "b1", "archive": "stc_add", "time": "2026-12-20T10:00:00", "who": {"designer_kind": "agent"},
                 "inputs": {"brief_id": "studio-next:p1", "studio": {}}},
            ]
            (t / "occurrences" / "2026-12.jsonl").write_text("".join(json.dumps(o) + "\n" for o in occ), encoding="utf-8")
            (t / "lineage.jsonl").write_text(json.dumps({"relation": "doors_snapped", "parent": {"hash": "h1"}, "child": {"hash": "h1m"}}) + "\n", encoding="utf-8")
            got = data.studio_made(Path(d), {"a1", "h1m", "r1", "i1", "b1", "zz"})
        self.assertEqual(set(got), {"a1", "h1m"})
        self.assertEqual(got["a1"], {"designer": "agent", "model": "opus", "time": "2026-12-20T10:00:00"})
        self.assertEqual(got["h1m"]["designer"], "human")


if __name__ == "__main__":
    unittest.main()
