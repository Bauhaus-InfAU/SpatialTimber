"""H369: Floor's impossible-shape check (IN111, `criteria_checks.impossible`) keeps the shape variant's id per the brief
fields `brief.shape_of` reads, so the same shape in many options is worked out once; the id is the one
`compliance.variant_id` gives."""
from __future__ import annotations

import copy

from stc.floorplan import compliance as CO
from stc_studio import criteria_checks as CC


def rect_brief(bid: str, origin: float = 16.875) -> dict:
    """A 7.5 x 10 m through-apartment (Test_26-12-09 S1 F2-03's shape): facades N and S, party W, the core E with the
    entrance."""
    return {"format": "floorplan-designer-brief@1", "id": bid, "project": "p-test", "grid_m": 0.625,
            "outline": {"rows": ["." * 12] * 16},
            "edges": [{"kind": "facade", "side": "N", "line": 16, "from": 0, "to": 12},
                      {"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 12},
                      {"kind": "core", "side": "E", "line": 12, "from": 0, "to": 10},
                      {"kind": "party", "side": "E", "line": 12, "from": 10, "to": 16},
                      {"kind": "party", "side": "W", "line": 0, "from": 0, "to": 16}],
            "entrance_wall": [{"side": "E", "line": 12, "from": 7, "to": 10}],
            "default_entrance": [[12, 8.5], [12, 9.5]], "apartment_type": "3r", "occurrences": 1,
            "position_in_building": {"storey": 2, "origin_m": [origin, 0], "rotation_deg": 0, "mirror": False}}


def test_the_kept_variant_id_is_the_one_compliance_gives_and_is_worked_out_once_per_shape(monkeypatch):
    CC._VIDS.clear()
    a, b = rect_brief("S1-F2-03"), rect_brief("S2-F3-03", origin=40.0)     # the same shape elsewhere in the building
    want = CO.variant_id(a)
    assert want is not None
    calls = []
    real = CO.variant_id
    monkeypatch.setattr(CO, "variant_id", lambda x: calls.append(x["id"]) or real(x))
    assert CC._variant_of(a) == want
    assert CC._variant_of(b) == want
    assert calls == ["S1-F2-03"], "the second brief of the same shape reads the kept id"
    c = copy.deepcopy(a)
    c["edges"][0]["kind"] = "party"                    # another shape variant: one facade fewer
    assert CC._variant_of(c) == real(c) != want
    d = copy.deepcopy(a)
    d["apartment_type"] = "2r"
    assert CC._variant_of(d) == real(d) != want
    e = copy.deepcopy(a)
    e["entrance_wall"] = [{"side": "E", "line": 12, "from": 1, "to": 4}]
    assert CC._variant_of(e) == real(e) != want
    assert len(calls) == 4


def test_the_proof_reads_the_kept_id(monkeypatch):
    CC._VIDS.clear()
    CC._PROOFS.clear()
    monkeypatch.setattr(CO, "load_unfit", lambda *a, **k: None)      # no unfit list: no proof, but the id is worked out
    a, b = rect_brief("S1-F2-03"), rect_brief("S2-F3-03", origin=40.0)
    assert CC._proof(a, {}, "k") is None and CC._proof(b, {}, "k") is None
    assert len(CC._VIDS) == 1
