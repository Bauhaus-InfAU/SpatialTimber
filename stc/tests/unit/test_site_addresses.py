"""The addresses of the Building step's search (H290, tools/site_addresses.py): splitting ALKIS addresses, the repair
of mis-decoded text, the GeoPackage header, and the committed addresses file of the Demonstrator's block (every entry
tied to a building of the site model or to none, never to a mesh that does not exist)."""
from __future__ import annotations

from stc import config  # rebuild R1

import importlib.util
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = config.library_root() / ".." / "apps" / "studio" / "web" / "public" / "sites" / "berlin-demonstrator"


def _tool():
    spec = importlib.util.spec_from_file_location("site_addresses", config.library_root() / ".." / "apps" / "studio" / "server" / "tools" / "site_addresses.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def test_split_address_one_entry_per_street_and_number():
    t = _tool()
    assert t.split_address("Mendelstraße 12, 14") == [("Mendelstraße", "12"), ("Mendelstraße", "14")]
    assert t.split_address("Bleicheroder Straße 2; Mendelstraße 22") == [("Bleicheroder Straße", "2"), ("Mendelstraße", "22")]
    assert t.split_address("Achtermannstraße 8, 9, 10, 8A") == [("Achtermannstraße", n) for n in ("8", "9", "10", "8A")]
    assert t.split_address("Mendelstraße") == []
    assert t.split_address("Am Schloßpark") == []


def test_fix_text_repairs_utf8_read_as_latin1_and_leaves_good_text():
    t = _tool()
    assert t.fix_text("Mendelstraße 3".encode("utf-8").decode("latin-1")) == "Mendelstraße 3"
    assert t.fix_text("Würtzstraße 1".encode("utf-8").decode("cp1252")) == "Würtzstraße 1"
    assert t.fix_text("Mendelstraße 3") == "Mendelstraße 3"


def test_gpkg_wkb_skips_the_header_and_its_envelope():
    t = _tool()
    wkb = b"\x01\x01\x00\x00\x00" + struct.pack("<dd", 1.0, 2.0)
    no_env = b"GP\x00\x01" + struct.pack("<i", 25833) + wkb
    xy_env = b"GP\x00\x03" + struct.pack("<i", 25833) + struct.pack("<4d", 0, 1, 0, 1) + wkb
    assert t.gpkg_wkb(no_env) == wkb
    assert t.gpkg_wkb(xy_env) == wkb


def test_number_key_sorts_house_numbers_as_numbers():
    t = _tool()
    assert sorted(["10", "2", "2A", "1"], key=t.number_key) == ["1", "2", "2A", "10"]


def _glb_meshes(path: Path) -> set[str]:
    b = path.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    return {x["name"] for x in j["nodes"] if "mesh" in x}


def test_committed_addresses_point_at_buildings_of_the_model():
    doc = json.loads((SITE / "addresses.json").read_text(encoding="utf-8"))
    assert doc["format"] == "stc-site-addresses@1"
    assert "dl-de/zero-2.0" in doc["licence"]
    meshes = _glb_meshes(SITE / "context.glb")
    rows = doc["addresses"]
    assert doc["counts"]["addresses"] == len(rows) > 100
    assert all(r["b"] is None or r["b"] in meshes for r in rows)
    assert doc["counts"]["with_building"] == sum(1 for r in rows if r["b"])
    # the frame of the model: every address within its radius of the origin
    assert all((r["x"] ** 2 + r["z"] ** 2) ** 0.5 <= doc["radius_m"] + 1 for r in rows)
    # no mis-decoded text left
    assert not any("Ã" in r["a"] or "�" in r["a"] for r in rows)
    assert any(r["a"] == "Mendelstraße 10" for r in rows)
