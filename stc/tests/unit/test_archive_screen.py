"""The screen before a design run (H202): proven impossible only by a necessary condition, else the slack."""
import pytest

from stc.archive import screen as S
from stc.floorplan import designfiles as DF


def brief(apt, W, H, facade=None, entrance="N"):
    facade = W if facade is None else facade
    return {"id": "t", "apartment_type": apt, "grid_m": 0.625, "outline": {"rows": ["." * W] * H},
            "edges": [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": facade}]
                     + ([{"kind": "party", "side": "S", "line": 0, "from": facade, "to": W}] if facade < W else [])
                     + [{"kind": "core", "side": "N", "line": H, "from": 0, "to": W},
                        {"kind": "party", "side": "W", "line": 0, "from": 0, "to": H}, {"kind": "party", "side": "E", "line": W, "from": 0, "to": H}],
            "entrance_wall": [{"side": entrance, "line": H if entrance == "N" else 0, "from": 0, "to": W}]}


@pytest.fixture(scope="module")
# H206: every screen here names the pinned set: its proofs B (r0003, r0009, r0309) read the pinned furniture table; the
# set in force since H206 (furnisher-8130eaf) furnishes those rooms, so under it the plans are open (see test_h206_dining_gate)
def files():
    return DF.load(DF.master_dir())


def test_r0003_one_row_short_and_its_control(files):          # hand plans of H202 task 1
    r = S.screen(brief("1r", 6, 14), files, furniture_set="pinned")
    assert r["verdict"] == "impossible" and r["argument"] == "C" and r["margin"]["rows_short"] == 1
    assert S.screen(brief("1r", 6, 15), files, furniture_set="pinned")["verdict"] == "open"     # a 15-row copy complies (plans/r0003_15rows)
    assert S.screen(brief("1r", 6, 16), files, furniture_set="pinned")["verdict"] == "open"     # r0001-1r: two staged interiors


def test_r0009_exact_facade_fit_and_its_control(files):
    r = S.screen(brief("2r", 8, 16), files, furniture_set="pinned")
    assert r["verdict"] == "impossible" and r["argument"] == "B"
    assert S.screen(brief("2r", 9, 16), files, furniture_set="pinned")["verdict"] == "open"     # r0011-2r: one staged interior


def test_facade_capacity(files):
    r = S.screen(brief("2r", 7, 16), files, furniture_set="pinned")
    assert r["verdict"] == "impossible" and r["argument"] == "A" and r["margin"]["facade_rooms_short"] == 1
    # a facade that ends at an open end (a party wall goes on along the same line): the end room needs only the window squares
    assert S.screen(brief("2r", 10, 16, facade=6), files, furniture_set="pinned")["verdict"] == "open"


def test_slack_is_reported(files):
    s = S.screen(brief("3r", 14, 16), files, furniture_set="pinned")["slack"]
    assert s["facade_squares"] == 14 and s["facade_spare_squares"] == 2 and s["rectangle"] and s["corners"] == 4
    assert s["area_spare_m2"] == pytest.approx(s["area_m2"] - s["area_need_m2"])


def test_exact_fit_with_a_cut_out_behind_the_facade(files):     # r0309-2r: 8 x 18, a corner cut out opposite the facade
    b = brief("2r", 8, 18)
    b["outline"]["rows"] = ["....####"] * 2 + ["." * 8] * 16          # the first rows are the side opposite the facade (N)
    r = S.screen(b, files, furniture_set="pinned")
    assert r["verdict"] == "impossible" and r["argument"] == "B" and not r["slack"]["rectangle"]
