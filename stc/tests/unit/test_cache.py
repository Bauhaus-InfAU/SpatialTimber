"""AR25: the rebuildable cache of query-measured placements (`stc.archive.cache`) and the merged readers
(`stc.evals.status.Archive`), on synthetic homes."""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import pytest

from stc.archive import cache as CA
from stc.archive.store import canonical_line
from stc.evals.status import Archive

V = {"geom": "geom@test", "furn": "furn@test", "qual": "qual@test"}


def _pl(k, h, drawn, kinds, sid="s1", sym="id"):
    return {"pl_id": k, "hash": h, "drawn_hash": drawn, "shape_id": sid, "sym": sym, "drawn_sym": sym, "completed": h != drawn,
            "sources": [{"kind": x} for x in kinds]}


def _drawing(h, completed_from=None, snapped_from=None):
    d = {"hash": h, "outline_key": "k", "apt_type": "2r", "malformed": False, "symmetries": ["id"], "layout_hash": "c" * 64,
         "doors_known": True, "layout": {"grid": ["a"], "legend": {"a": "Studio"}, "doors": []}}
    if completed_from:
        d["completed_from"] = completed_from
    if snapped_from:
        d["doors_snapped_from"] = snapped_from
    return d


def _write(root: Path, rel: str, recs: list[dict]):
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "ab") as fh:
        fh.write(b"".join(canonical_line(r) for r in recs))


def _put_drawing(root: Path, d: dict):
    p = root / "drawings" / d["hash"][:2] / f"{d['hash']}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(canonical_line(d))


def _all_lines(home: Path) -> Counter:
    c = Counter()
    for root in CA.roots(home):
        for p in root.rglob("*.jsonl"):
            c.update(ln for ln in p.read_bytes().split(b"\n") if ln.strip())
    return c


def _drawing_names(home: Path) -> dict:
    out = {}
    for name, root in zip(("archive", "cache"), CA.roots(home)):
        for p in (root / "drawings").glob("*/*.json") if (root / "drawings").exists() else []:
            assert p.name not in out
            out[p.name] = name
    return out


@pytest.fixture
def home(tmp_path):
    """archive: occurred placement P0 (drawn D0, completed C0), query placements Q1 (member, completed CQ1), Q2 (no member,
    completed CQ2, shares nothing), Q3 (no member, measured on the drawn D1); a moved version M0 of D0 (AR24) with its
    placement S0 in P0's shape and symmetry (committed original) and S1 of the moved version of D1's query placement Q3."""
    h = tmp_path / "home"
    A = h / "archive"
    (A / "tables").mkdir(parents=True)
    (A / "FORMAT.md").write_text("x", encoding="utf-8")
    hs = {n: (n * 64)[:64] for n in "abcdefgh"}
    D0, D1, C0, CQ1, CQ2, M0, M1, CM = (hs[x] for x in "abcdefgh")
    for d in (_drawing(D0), _drawing(D1), _drawing(C0, D0), _drawing(CQ1, D1), _drawing(CQ2, D1), _drawing(M0, snapped_from=D0),
              _drawing(M1, snapped_from=D1), _drawing(CM, M1)):
        _put_drawing(A, d)
    pls = [_pl("p0" + "0" * 62, C0, D0, ["occurrence"]),
           _pl("q1" + "0" * 62, CQ1, D1, ["first_query"], sid="s2"),
           _pl("q2" + "0" * 62, CQ2, D1, ["first_query"], sid="s3"),
           _pl("q3" + "0" * 62, D1, D1, ["first_query"], sid="s4"),
           _pl("s0" + "0" * 62, M0, M0, ["doors_snapped"]),
           _pl("s1" + "0" * 62, CM, M1, ["doors_snapped"], sid="s4")]
    _write(A, "tables/placements.jsonl", pls)
    _write(A, "tables/lineage.jsonl", [
        {"level": "drawing", "relation": "doors_completed", "child": {"hash": C0}, "parent": {"hash": D0}, "who": {"kind": "import"}},
        {"level": "drawing", "relation": "doors_completed", "child": {"hash": CQ1}, "parent": {"hash": D1}, "who": {"kind": "first_query"}},
        {"level": "drawing", "relation": "doors_completed", "child": {"hash": CQ2}, "parent": {"hash": D1}, "who": {"kind": "first_query"}},
        {"level": "drawing", "relation": "doors_snapped", "child": {"hash": M0}, "parent": {"hash": D0}, "who": {"kind": "decision"}},
        {"level": "drawing", "relation": "doors_snapped", "child": {"hash": M1}, "parent": {"hash": D1}, "who": {"kind": "decision"}},
        {"level": "drawing", "relation": "doors_completed", "child": {"hash": CM}, "parent": {"hash": M1}, "who": {"kind": "doors_snapped"}}])
    for fam, v in V.items():
        for p in pls:
            _write(A, f"measures/{v}/{p['pl_id'][:2]}.jsonl", [{"pl_id": p["pl_id"], "family": fam}])
    return {"home": h, "pls": pls, "h": dict(D0=D0, D1=D1, C0=C0, CQ1=CQ1, CQ2=CQ2, M0=M0, M1=M1, CM=CM)}


def test_split_moves_non_members_to_the_cache_and_loses_nothing(home):
    h, H = home["home"], home["h"]
    before_lines, before_files = _all_lines(h), set(_drawing_names(h))
    out = CA.split(h, {"q1" + "0" * 62})
    assert out["placements"] == {"archive": 3, "cache": 3}
    assert _all_lines(h) == before_lines and set(_drawing_names(h)) == before_files       # nothing lost, nothing doubled
    a, c = Archive(h, V, cache=False), Archive(h, V)
    assert sorted(a.placements) == sorted(["p0" + "0" * 62, "q1" + "0" * 62, "s0" + "0" * 62])   # occurred, member, moved of committed
    assert len(c.placements) == 6                                                              # the merged view sees all
    names = _drawing_names(h)
    assert names[f"{H['CQ2']}.json"] == "cache" and names[f"{H['CM']}.json"] == "cache"     # completions only cache placements use
    assert names[f"{H['CQ1']}.json"] == "archive" and names[f"{H['M1']}.json"] == "archive"  # drawn drawings stay
    cache_lineage = [l for l in CA.roots(h)[1].joinpath("tables/lineage.jsonl").read_bytes().split(b"\n") if l.strip()]
    assert {json.loads(l)["child"]["hash"] for l in cache_lineage} == {H["CQ2"], H["CM"]}
    for fam in V:
        assert set(a.measures(fam)) == set(a.placements) and len(c.measures(fam)) == 6
    # idempotent
    again = CA.split(h, {"q1" + "0" * 62})
    assert again["files_rewritten"] == 0 and not again["moved"]


def test_split_promotes_a_new_member_from_the_cache(home):
    h = home["home"]
    CA.split(h, {"q1" + "0" * 62})
    before = _all_lines(h)
    out = CA.split(h, {"q1" + "0" * 62, "q2" + "0" * 62})
    assert out["moved"].get("lines cache->archive", 0) >= 4 and out["placements"]["archive"] == 4
    assert _all_lines(h) == before
    assert "q2" + "0" * 62 in Archive(h, V, cache=False).placements
    assert _drawing_names(h)[f"{home['h']['CQ2']}.json"] == "archive"


def test_split_dry_writes_nothing_and_refuses_unknown_members(home):
    h = home["home"]
    before = _all_lines(h)
    out = CA.split(h, set(), dry=True)
    assert out["dry"] and _all_lines(h) == before and not CA.roots(h)[1].exists()
    with pytest.raises(CA.SplitError):
        CA.split(h, {"zz" + "0" * 62})


def test_merged_reader_and_cache_free_reader(home):
    h, H = home["home"], home["h"]
    CA.split(h, set())
    a, c = Archive(h, V, cache=False), Archive(h, V)
    assert not a.has_drawing(H["CQ2"]) and c.has_drawing(H["CQ2"])
    assert c.drawing(H["CQ2"])["completed_from"] == H["D1"]
    with pytest.raises(FileNotFoundError):
        a.drawing(H["CQ2"])
    assert len(c.drawing_files()) == len(a.drawing_files()) + 3          # CQ1, CQ2 and CM are cache-only completions
    assert len(c.table("tables/lineage.jsonl")) == 6 and len(a.table("tables/lineage.jsonl")) == 3
    assert c.versions_present("geom") == ["geom@test"]


def test_query_made():
    assert CA.query_made({"sources": [{"kind": "first_query"}]})
    assert CA.query_made({"sources": [{"kind": "doors_snapped"}, {"kind": "first_query"}]})
    assert not CA.query_made({"sources": [{"kind": "first_query"}, {"kind": "occurrence"}]})
    assert not CA.query_made({"sources": []})
