"""The floor divisions that remain when every division holding a proven-impossible arrangement is discarded (IN53, IN55;
handover H214), and the counts the refill batch reads from them.

    python tools/refill/kept_floors.py counts --unfit <unfit_shapes.json> [--unfit <another>] --out <kept_floors.json> [--home <main clone>]

Input: the shape study H174 (`<home>/scratch/H174/shapes.json`, `<home>/scratch/H174/runs/vendored/*/result.json`: per
building setup the apartments of every floor division, by `subdivision`, each linked to its shape id) and one or more
unfit lists (`impossible[].shape_ids`: the arrangements, shape ids, proven impossible). A division is discarded when one
of its apartments has a proven-impossible shape id; a hard (not proven) arrangement discards nothing.

Output (`kept_floors.json`, format `stc-kept-floors@1`): the head (divisions, discarded, apartments, apartments
remaining, the unfit lists read and the impossible shape ids) and `shapes` {shape id: [apartments on all floors, on the
remaining floors]} for every shape id that occurs. The batch (`tools/refill/batch.py`) reads `shapes` to choose the
arrangement a pair is designed on (`stc.archive.refill.chosen_variant`): the most frequent on the remaining floors, never
a proven-impossible one. `relist` here builds the work list of the remaining floors from the present one."""
from __future__ import annotations

import argparse
import datetime
import json
import sys
from collections import defaultdict
from pathlib import Path

FORMAT = "stc-kept-floors@1"


def jf(p: Path):
    return json.loads(Path(p).read_text(encoding="utf-8-sig"))


def divisions(home: Path):
    """Yield (setup name, [shape id of each apartment]) for every floor division of the shape study H174."""
    root = Path(home) / "scratch" / "H174" / "runs" / "vendored"
    for rd in sorted(root.iterdir()):
        f = rd / "result.json"
        if not f.is_file():
            continue
        d = jf(f)
        rec = {ln["record"]: ln["shape_id"] for ln in d["links"]}
        by = defaultdict(list)
        for a in d["apartments"]:
            by[a["subdivision"]].append(rec[a["record"]])
        name = f'{d["building"]} D{d["depth"]} {d["mix"]}'
        for k in sorted(by):
            yield name, by[k]


def impossible_ids(unfit_docs: list[dict]) -> set[str]:
    return {sid for u in unfit_docs for r in u.get("impossible") or [] for sid in r.get("shape_ids") or []}


def count(home: Path, impossible: set[str]) -> dict:
    """The counts of the module docstring for a set of impossible shape ids."""
    n_div = n_bad = n_apt = n_kept = 0
    shapes = defaultdict(lambda: [0, 0])
    for _name, vs in divisions(home):
        bad = any(v in impossible for v in vs)
        n_div += 1
        n_bad += bad
        n_apt += len(vs)
        n_kept += 0 if bad else len(vs)
        for v in vs:
            shapes[v][0] += 1
            if not bad:
                shapes[v][1] += 1
    return {"divisions": n_div, "discarded": n_bad, "apartments": n_apt, "apartments_remaining": n_kept,
            "shapes": {k: shapes[k] for k in sorted(shapes)}}


def pair_counts(shapes_json: list[dict], kept: dict) -> dict[str, list[int]]:
    """{pair (outline_key|type): [apartments on all floors, on the remaining floors]} from `kept["shapes"]`."""
    out = defaultdict(lambda: [0, 0])
    for s in shapes_json:
        c = kept["shapes"].get(s["shape_id"])
        if c:
            k = f"{s['outline_key']}|{s['type']}"
            out[k][0] += c[0]
            out[k][1] += c[1]
    return dict(out)


def cut80(pc: dict[str, list[int]], rank_of: dict[str, int], share: float = 0.8) -> list[str]:
    """The pairs that cover `share` of the apartments on the remaining floors, most frequent there first (ties: a pair of
    the present list before a new one, by its rank; then by the pair key)."""
    tot = sum(v[1] for v in pc.values())
    order = sorted((k for k, v in pc.items() if v[1] > 0), key=lambda k: (-pc[k][1], rank_of.get(k, 10 ** 9), k))
    out, cum = [], 0
    for k in order:
        cum += pc[k][1]
        out.append(k)
        if cum >= share * tot:
            break
    return out


def relist(present: dict, pc: dict[str, list[int]], top: list[str], new_rows: dict[str, dict], unfit_pairs: set[str], why_unfit: dict | None = None) -> list[dict]:
    """The rows of the work list on the remaining floors. Every row of `present` stays with its rank and slug (run folders,
    briefs and staged interiors are named by them); the pairs of `top` that are not in it get the next free ranks in the
    order of their frequency on the remaining floors (`new_rows[pair]` gives their complying fields). Per row:
    `occurrences` (apartments on all floors, as before), `occurrences_kept` (on the remaining floors), `share_cum_kept`
    (cumulative share on the remaining floors, in the order of `top`; None outside it), `in_80_all_floors` (the row's
    former `in_80`), `in_80` (in `top`: what the batch reads, `stc.archive.refill.work_list`), and for the rows the batch
    leaves out `left_out` (why, plain words), which the batch reads as well."""
    tot = sum(v[1] for v in pc.values())
    cum, share = 0, {}
    for k in top:
        cum += pc[k][1]
        share[k] = round(cum / tot, 4)
    in_top = set(top)
    rows = []
    for p in present["pairs"]:
        k = p["pair"]
        a, kk = pc.get(k, [0, 0])
        if a != int(p["occurrences"]):
            raise SystemExit(f"{k}: the study counts {a} apartments on all floors, the list {p['occurrences']}")
        # a list made by relist before (H216 on H214's): in_80_all_floors stays, an earlier left_out is said again or removed
        q = dict(p, occurrences_kept=kk, share_cum_kept=share.get(k), in_80_all_floors=p.get("in_80_all_floors", p.get("in_80", True)), in_80=k in in_top)
        q.pop("left_out", None)
        if k not in in_top:
            if k in unfit_pairs and kk == 0:
                q["left_out"] = "IN53, IN55: proven impossible; none of its apartments is on the remaining floors"
            elif k in unfit_pairs:
                q["left_out"] = (f"IN53, IN55: proven impossible on its most frequent arrangement; on the remaining floors only {kk} apartments "
                                 "(other arrangements), outside the pairs that cover 80 % there")
            else:
                q["left_out"] = f"IN55: {kk} of its {a} apartments are on the remaining floors, outside the pairs that cover 80 % there"
            if why_unfit and k in why_unfit:
                q["left_out"] += f" ({why_unfit[k]})"
        rows.append(q)
    have = {p["pair"] for p in present["pairs"]}
    rank = max(int(p["rank"]) for p in present["pairs"])
    for k in top:
        if k in have:
            continue
        rank += 1
        ok, t = k.rsplit("|", 1)
        rows.append(dict({"pair": k, "rank": rank, "outline_key": ok, "type": t, "occurrences": pc[k][0], "share_cum": None,
                          "in_80": True, "occurrences_kept": pc[k][1], "share_cum_kept": share[k], "in_80_all_floors": False,
                          "new_in": "IN55: among the pairs that cover 80 % of the apartments on the remaining floors"}, **new_rows[k]))
    return rows


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=("counts",))
    ap.add_argument("--unfit", action="append", required=True, help="an unfit list (its impossible[].shape_ids); may be given more than once")
    ap.add_argument("--out", required=True)
    ap.add_argument("--home", default=None, help="the main clone (default: this file's repository)")
    a = ap.parse_args(argv)
    home = Path(a.home).resolve() if a.home else Path(__file__).resolve().parents[2]
    docs = [jf(Path(u)) for u in a.unfit]
    imp = impossible_ids(docs)
    c = count(home, imp)
    head = {"format": FORMAT,
            "meaning": "The floor divisions of the shape study H174 that remain when every division holding an apartment with a proven-impossible "
                       "arrangement (shape id in an unfit list's impossible[].shape_ids) is discarded (IN53). shapes: {shape id: [apartments on all floors, "
                       "on the remaining floors]}.",
            "made_by": "tools/refill/kept_floors.py counts", "date": datetime.date.today().isoformat(),
            "unfit_lists": [str(u).replace("\\", "/") for u in a.unfit], "impossible_shape_ids": sorted(imp)}
    out = dict(head, **c)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k not in ("shapes", "impossible_shape_ids", "meaning")} | {"impossible_shape_ids": len(imp)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
