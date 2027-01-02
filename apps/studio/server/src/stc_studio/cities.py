"""The cities the Building step knows, side by side in one running server: Berlin, as it always was, and Munich.

A `City` says what differs between them: the names, the UTM zone of its coordinates (ETRS89; Berlin 33, EPSG:25833;
Munich 32, EPSG:25832), the origin of its 3D scene (x = E - e0, z = -(N - n0), y up from the local ground), the folder
of its map data and the names in it, and the credit its data asks for. What a city has in memory (its tiles, its index, its
boxes under way) is kept per city in `site_stream.py` and `ground.py`.

Every site route takes `city=` (default `berlin`, whose answers do not change with a second city). A city whose folder is not on this
computer is not offered (`offered`). A data folder may hold a `city.json` with two optional keys, in metres of the
city's own EPSG code: `home` [e, n], where the 3D view opens when no building is picked there, and `extent` [e0, n0, e1,
n1], when the data covers only a part of the city.
"""
from __future__ import annotations

import json
import math
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from stc import config
from . import texts as T


# ── ETRS89 / UTM and geographic degrees (GRS80; the Krueger series to n^3, well under a millimetre here) ─────────────

_A, _F, _K0 = 6378137.0, 1 / 298.257222101, 0.9996
_N = _F / (2 - _F)
_AA = _A / (1 + _N) * (1 + _N ** 2 / 4 + _N ** 4 / 64)
_ALPHA = (_N / 2 - 2 * _N ** 2 / 3 + 5 * _N ** 3 / 16, 13 * _N ** 2 / 48 - 3 * _N ** 3 / 5, 61 * _N ** 3 / 240)
_BETA = (_N / 2 - 2 * _N ** 2 / 3 + 37 * _N ** 3 / 96, _N ** 2 / 48 + _N ** 3 / 15, 17 * _N ** 3 / 480)
_DELTA = (2 * _N - 2 * _N ** 2 / 3 - 2 * _N ** 3, 7 * _N ** 2 / 3 - 8 * _N ** 3 / 5, 56 * _N ** 3 / 15)


def _meridian(zone: int) -> float:
    return math.radians(6.0 * zone - 183.0)


def utm_of(lat: float, lon: float, zone: int = 33) -> tuple[float, float]:
    """(easting, northing) in ETRS89 / UTM `zone` north of a point in degrees."""
    phi, dl = math.radians(lat), math.radians(lon) - _meridian(zone)
    c = 2 * math.sqrt(_N) / (1 + _N)
    t = math.sinh(math.atanh(math.sin(phi)) - c * math.atanh(c * math.sin(phi)))
    xi, eta = math.atan2(t, math.cos(dl)), math.atanh(math.sin(dl) / math.sqrt(1 + t * t))
    e = eta + sum(a * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, a in enumerate(_ALPHA, 1))
    n = xi + sum(a * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, a in enumerate(_ALPHA, 1))
    return 500000.0 + _K0 * _AA * e, _K0 * _AA * n


def latlon_of(e: float, n: float, zone: int = 33) -> tuple[float, float]:
    """(latitude, longitude) in degrees of a point in ETRS89 / UTM `zone` north."""
    xi, eta = n / (_K0 * _AA), (e - 500000.0) / (_K0 * _AA)
    xi1 = xi - sum(b * math.sin(2 * j * xi) * math.cosh(2 * j * eta) for j, b in enumerate(_BETA, 1))
    eta1 = eta - sum(b * math.cos(2 * j * xi) * math.sinh(2 * j * eta) for j, b in enumerate(_BETA, 1))
    chi = math.asin(math.sin(xi1) / math.cosh(eta1))
    phi = chi + sum(d * math.sin(2 * j * chi) for j, d in enumerate(_DELTA, 1))
    return math.degrees(phi), math.degrees(_meridian(zone) + math.atan2(math.sinh(eta1), math.cos(xi1)))


# ── the cities ──────────────────────────────────────────────────────────────────────────────────────────────────────

@dataclass(frozen=True, eq=False)
class City:
    id: str
    name: dict                       # {"en", "de"}
    zone: int                        # the UTM zone (ETRS89)
    epsg: int
    e0: float                        # the scene's origin
    n0: float
    env: str                         # the environment variable that names its data folder
    data: Callable[[], Path]         # its data folder (that variable, else the default place)
    lod2: str                        # the folder of the LoD2 zips, under the data folder
    store: str                       # the local ground store, under the data folder
    credit: str                      # the credit of its geodata, with its code
    credit_osm: str                  # the credit of the OpenStreetMap layers, with its code
    home: tuple[float, float]        # where the 3D view opens without a building picked there


CENTRE_MUNICH = (48.13743, 11.57549)           # the city centre, latitude and longitude

# The credits: the holders and the licences are names and stay; the words around them have their German in stc's table
# ("(c) OpenStreetMap contributors" is the credit OpenStreetMap asks for, in German "OpenStreetMap-Mitwirkende"). The
# Munich sentence is the one the Bavarian survey prescribes.
BERLIN = City(
    id="berlin", name={"en": "Berlin", "de": "Berlin"}, zone=33, epsg=25833,
    e0=392795.9518, n0=5825964.6534,           # the Demonstrator's site anchor
    env=config.ENV_BERLIN_DATA, data=config.berlin_data, lod2="lod2/berlin_full", store="ground/berlin_ground.sqlite",
    credit=T.coded("Geodata (c) Geoportal Berlin, dl-de/zero-2.0", "ground.licence.berlin"),
    credit_osm=T.coded("benches, playgrounds (c) OpenStreetMap contributors, ODbL", "ground.licence.osm"),
    home=(392795.9518, 5825964.6534),
)
MUNICH = City(
    id="munich", name={"en": "Munich", "de": "München"}, zone=32, epsg=25832,
    e0=692000.0, n0=5331000.0,
    env=config.ENV_MUNICH_DATA, data=config.munich_data, lod2="lod2", store="ground/munich_ground.sqlite",
    credit=T.coded("Geodata: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, edited", "ground.licence.munich"),
    credit_osm=T.coded("street names, cycle paths, benches, playgrounds (c) OpenStreetMap contributors, ODbL", "ground.licence.osm.munich"),
    home=tuple(round(v, 2) for v in utm_of(*CENTRE_MUNICH, 32)),
)
CITIES: dict[str, City] = {c.id: c for c in (BERLIN, MUNICH)}


def city(city_id: str | None) -> City:
    """The city of an id, Berlin for none; a ValueError in plain words for an id nobody knows."""
    if not city_id:
        return BERLIN
    c = CITIES.get(str(city_id))
    if c is None:
        raise ValueError(f"no such city: {city_id} (one of {', '.join(CITIES)})")
    return c


# ── city.json of a data folder ──────────────────────────────────────────────────────────────────────────────────────

def _numbers(v, count: int) -> list[float] | None:
    if not isinstance(v, (list, tuple)) or len(v) != count or any(isinstance(x, bool) or not isinstance(x, (int, float)) for x in v):
        return None
    out = [float(x) for x in v]
    return out if all(math.isfinite(x) for x in out) else None


def city_json(folder: Path) -> dict:
    """{"home", "extent"} of a data folder's `city.json`, each None where it is not given or not readable."""
    try:
        doc = json.loads((Path(folder) / "city.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        doc = {}
    doc = doc if isinstance(doc, dict) else {}
    ext = _numbers(doc.get("extent"), 4)
    if ext and not (ext[0] < ext[2] and ext[1] < ext[3]):
        ext = None
    return {"home": _numbers(doc.get("home"), 2), "extent": ext}
