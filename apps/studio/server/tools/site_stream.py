"""Build the streamed city of the 3D view (H354; IN119, IN123) once: every LoD2 tile of a city on disk into the cells
of `cache/stream/v1/` of its map data (format: apps/studio/server/src/stc_studio/site_stream.py; the cities: cities.py).

    python tools/site_stream.py --all [--city berlin] [--workers 12] [--progress FILE]
    python tools/site_stream.py --tiles 392_5825 391_5821

Resumable: a tile whose file is there is skipped (its tally read from the file), so a stop loses at most the tiles under
way. The progress file (JSON) says how far it is, after every tile. Reads the city model only (the `LoD2_<te>_<tn>.zip` of
the map data's `lod2/`, Berlin's in `lod2/berlin_full/`); writes only into the cache. Faster with `mapbox_earcut` and `lxml` installed (both
optional).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from stc_studio import cities as C  # noqa: E402
from stc_studio import site_stream as T  # noqa: E402


def _one(key: tuple[int, int], city: str) -> dict:
    try:
        return T.write_tile(*key, city=C.city(city))
    except Exception as e:   # noqa: BLE001  (one broken tile must not stop the others)
        return {"tile": f"{key[0]}_{key[1]}", "error": f"{type(e).__name__}: {e}"}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--city", default=C.BERLIN.id, choices=sorted(C.CITIES), help="the city (default berlin)")
    ap.add_argument("--all", action="store_true", help="every tile on disk")
    ap.add_argument("--tiles", nargs="*", default=[], help="tiles te_tn")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--progress", default=None, help="a JSON file written after every tile")
    ap.add_argument("--force", action="store_true", help="build again tiles already built")
    a = ap.parse_args(argv)
    city = C.city(a.city)
    keys = T.tiles_on_disk(city=city) if a.all else [tuple(int(x) for x in t.split("_")) for t in a.tiles]
    if not keys:
        print("no tiles (--all or --tiles te_tn ...)")
        return 2
    out = T.stream_dir(city)
    out.mkdir(parents=True, exist_ok=True)
    done, todo = [], []
    for k in keys:
        p = T.tile_path(*k, city)
        if p.exists() and not a.force:
            done.append(T.stats_of(p) | {"skipped": True})
        else:
            todo.append(k)
    t0 = time.time()
    failed: list[dict] = []
    prog = Path(a.progress) if a.progress else None

    def write(final=False):
        tot = {k: sum(d.get(k, 0) for d in done) for k in ("buildings", "tri0", "tri1", "lines0", "bytes")}
        built = [d for d in done if not d.get("skipped")]
        state = {"total": len(keys), "done": len(done), "failed": failed, "built_now": len(built), "skipped": len(done) - len(built),
                 "elapsed_s": round(time.time() - t0, 1), "cpu_s_built": round(sum(d.get("s", 0) for d in built), 1),
                 "workers": a.workers, "out": str(out), "finished": final, **tot}
        if prog:
            prog.parent.mkdir(parents=True, exist_ok=True)
            tmp = prog.with_suffix(".tmp")
            try:   # a reader holding the file open on Windows makes the rename fail: the next tile writes it again
                tmp.write_text(json.dumps(state, indent=1), encoding="utf-8", newline="\n")
                tmp.replace(prog)
            except OSError:
                pass
        return state

    write()
    print(f"{len(todo)} tiles to build, {len(done)} there already, {a.workers} workers, into {out}", flush=True)
    with ProcessPoolExecutor(max_workers=max(1, a.workers)) as pool:
        futs = [pool.submit(_one, k, city.id) for k in todo]
        for i, fu in enumerate(as_completed(futs), 1):
            r = fu.result()
            if "error" in r:
                failed.append(r)
                print(f"[{i}/{len(todo)}] {r['tile']} FAILED: {r['error']}", flush=True)
            else:
                done.append(r)
                if i % 25 == 0 or i == len(todo):
                    print(f"[{i}/{len(todo)}] {r['tile']} {r['buildings']} buildings {r['s']} s; {time.time() - t0:.0f} s so far", flush=True)
            write()
    st = write(final=True)
    print(json.dumps({k: v for k, v in st.items() if k != "failed"} | {"failed": len(failed)}), flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
