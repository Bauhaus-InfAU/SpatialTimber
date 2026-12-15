"""The map data the site reads (2026-12-15): the full city on this computer, or the preview pack bundled in the
repository (apps/studio/server/data/berlin_preview, made by `setup/fetch_berlin.py --preview`). Read from the pack
itself: the 3D city's tiles without their zips, the address search, the buildings around a point, the 2D map from its
store; outside the pack's area every answer says so instead of failing. No network; nothing is written into the pack."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import ground as G
from stc_studio import site as S
from stc_studio import site_stream as T

PACK = Path(__file__).resolve().parents[2] / "data" / "berlin_preview"


def _files(d: Path) -> dict[str, int]:
    return {p.relative_to(d).as_posix(): p.stat().st_mtime_ns for p in d.rglob("*") if p.is_file()}


@pytest.fixture
def pack(monkeypatch):
    """The site pointed at the bundled pack, as `config.berlin_data()` does without the full data."""
    assert (PACK / "PREVIEW.json").is_file(), "the preview pack is missing"
    before = _files(PACK)
    monkeypatch.setattr(S, "BERLIN", PACK)
    monkeypatch.setattr(S, "LOD2_DIR", PACK / "lod2" / "berlin_full")      # not in the pack: no zip at all
    monkeypatch.setattr(S, "GPKG", PACK / "ground" / "gebaeude.gpkg")       # not in the pack either
    monkeypatch.setattr(G, "STORE", PACK / "ground" / "berlin_ground.sqlite")
    monkeypatch.setattr(G, "GPKG_BUILDINGS", PACK / "ground" / "gebaeude.gpkg")
    monkeypatch.setattr(G, "GPKG_PLOTS", PACK / "ground" / "flurstuecke.gpkg")
    monkeypatch.delenv(G.ENV_ONLINE, raising=False)
    monkeypatch.setattr(G, "_get", lambda url: (_ for _ in ()).throw(AssertionError("no WFS request")))
    monkeypatch.setattr(G, "_post_overpass", lambda q: (_ for _ in ()).throw(AssertionError("no Overpass request")))
    yield json.loads((PACK / "PREVIEW.json").read_text(encoding="utf-8"))
    assert _files(PACK) == before, "the studio wrote into the pack"


# ── which folder ──────────────────────────────────────────────────────────────────────────────────────────────────────

def test_without_the_full_data_the_hub_reads_the_pack_and_preview_picks_it_on_demand(monkeypatch, tmp_path):
    hub = tmp_path / "hub"
    (hub / config.BERLIN_PREVIEW_REL).mkdir(parents=True)
    (hub / config.BERLIN_PREVIEW_REL / "PREVIEW.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(config, "hub_root", lambda: hub)
    monkeypatch.delenv(config.ENV_BERLIN_DATA, raising=False)
    assert config.berlin_data() == hub / config.BERLIN_PREVIEW_REL            # no local/data/berlin: the pack
    (hub / "local" / "data" / "berlin").mkdir(parents=True)
    assert config.berlin_data() == hub / "local" / "data" / "berlin"          # the full data first
    monkeypatch.setenv(config.ENV_BERLIN_DATA, "preview")
    assert config.berlin_data() == hub / config.BERLIN_PREVIEW_REL            # the check of the pack on a full machine
    monkeypatch.setenv(config.ENV_BERLIN_DATA, str(tmp_path / "elsewhere"))
    assert config.berlin_data() == (tmp_path / "elsewhere").resolve()
    (hub / config.BERLIN_PREVIEW_REL / "PREVIEW.json").unlink()
    monkeypatch.setenv(config.ENV_BERLIN_DATA, "preview")
    with pytest.raises(config.HomeError):
        config.berlin_data()
    monkeypatch.delenv(config.ENV_BERLIN_DATA)
    assert config.berlin_data() == hub / "local" / "data" / "berlin"


def test_map_data_says_preview_with_its_date_and_area_or_full(tmp_path, pack):
    md = S.map_data()
    assert md["kind"] == "preview" and md["built"] == pack["built"] and md["extent"] == pack["extent"]
    assert md["words"] == f"Map data: a preview of the site's surroundings (1 x 1 km, {pack['built']}). All of Berlin: see setup/README.md."
    e0, n0, e1, n1 = pack["extent"]
    assert S.in_preview((e0 + e1) / 2, (n0 + n1) / 2) is True and S.in_preview(e1 + 1, n0) is False
    full = tmp_path / "full"
    full.mkdir()
    assert S.map_data(full) == {"kind": "full"} and S.in_preview(0, 0, S.map_data(full)) is None
    assert S.map_data(tmp_path / "nothing") == {"kind": "none"}
    st, body = S.ROUTES[("GET", S.PREFIX + "site_map_data")]({}, None)
    assert st == 200 and body == md
    st, _, raw = A.call_route("GET", "/api/health", {}, None)
    assert st == 200 and json.loads(raw)["map_data"] == {"kind": "preview", "built": pack["built"], "extent": pack["extent"]}


# ── the pack read: the 3D city, the search, a pick, the 2D map ─────────────────────────────────────────────────────────

def test_the_streamed_city_is_the_packs_four_tiles_without_zips(pack):
    assert T.tiles_on_disk() == []
    ix = T.index()
    assert len(ix["tiles"]) == 4 and ix["built"] == 4 and all(t[2] == 1 for t in ix["tiles"])


def test_the_address_search_finds_the_sites_street_and_says_when_an_address_is_outside(pack):
    st, body = S.ROUTES[("GET", S.PREFIX + "site_search")]({"q": "Damerowstr"}, None)
    assert st == 200 and body["addresses"] and all(a["a"].startswith("Damerowstraße") for a in body["addresses"])
    assert "note" not in body
    e0, n0, e1, n1 = pack["extent"]
    for a in body["addresses"]:
        e, n = S.E0 + a["x"], S.N0 - a["z"]
        assert e0 - 1 <= e <= e1 + 1 and n0 - 1 <= n <= n1 + 1
    st, body = S.ROUTES[("GET", S.PREFIX + "site_search")]({"q": "Unter den Linden 1"}, None)
    assert st == 200 and body["addresses"] == [] and body["note"] == S.OUTSIDE_SEARCH_WORDS


def test_a_pick_at_the_site_reads_the_pack_and_one_outside_says_so(pack):
    a = S.area(0.0, 0.0, 120)
    assert a["source"] == "lod2" and a["buildings"] and "message" not in a
    far = S.area(5000.0, 0.0, 120)                                   # no tile of the pack there
    assert far["source"] == "outside" and far["buildings"] == [] and far["hit"] is None and far["message"] == S.OUTSIDE_AREA_WORDS
    e0, n0, e1, n1 = pack["extent"]
    x = (e1 + 300) - S.E0                                           # in a tile of the pack, beyond its area
    edge = S.area(x, 0.0, 60)
    assert edge["source"] == "lod2" and edge["buildings"] == [] and edge["message"] == S.OUTSIDE_AREA_WORDS


def test_the_2d_map_comes_from_the_packs_store_without_openstreetmap(pack):
    g = G.ground(0.0, 0.0, 80)
    assert set(g["sources"]) == set(G.ALL_GROUPS) and set(g["sources"].values()) == {"local"} and g["missing"] == []
    assert g["licence"] == G.LICENCE and g["bn"] == [] and g["pg"] == []
    assert g["bld"] and g["parE"] and g["tr"]
