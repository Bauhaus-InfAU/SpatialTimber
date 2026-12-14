"""Measuring-run records: which dependency stamp was in force when measure lines were appended (T011, H017).

Measure lines are append-only facts keyed by their measure family version (`versioning.py`); existing lines are never
rewritten and new lines get no extra field. Instead every measuring run that appends lines writes, once per family
version and distinct set of lines, one row to `tables/measure_runs.jsonl` of the store it appended to (the archive, or the
cache `<STC_HOME>/cache/` for first-query measuring, AR25):

    stamp_sha256   sha256 of the canonical stamp (`stc.deps.stamp_sha256`); the stamp itself is the blob `blobs/<stamp_sha256>`
    lock_sha256    the lock hash inside the stamp (for a quick look without reading the blob)
    family_version `geom@<16 hex>`, ...
    kind           `import` (`stc archive import`, step 8) or `first_query` (library measuring)
    time           ISO time of the run
    added          number of lines appended
    keys_blob      sha256 of the blob holding the sorted 16-hex prefixes of the keys (`pl_id` or `shape_id`) appended

Key of the table: (stamp_sha256, family_version, keys_blob). A rerun that appends nothing writes nothing, so the import
stays idempotent. `stamp_of` answers "under which stamp was this line measured" and returns None (quality `unknown`) for
the lines measured before this record existed. A line moved between archive and cache by `stc.archive.cache.split` keeps
its record (the lookup reads both stores).
"""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

from ...archive.store import canonical_bytes

TABLE = "tables/measure_runs.jsonl"
KEY_PREFIX = 16


def new_keys(table, records, key) -> list[str]:
    """The keys of `records` not yet in the (sharded) table: call before `table.append(records)`. `table` needs only
    `keys()` (the set of keys present). When it is a store's table (`store.Table` or `store.ShardedTable`: a `store`
    with an `exclude`, and `rel`, or `rel_dir` and `shard`), a record the store's exclusion skips (a removed line, AR37)
    is not appended, so it is no new key either; a table without a store has no exclusion (H264)."""
    have = table.keys()
    ex = getattr(getattr(table, "store", None), "exclude", None)

    def excluded(r) -> bool:
        if ex is None:
            return False
        rel = table.rel if hasattr(table, "rel") else f"{table.rel_dir}/{table.shard(r)}.jsonl"
        return ex.skips_line(rel, r)
    return [key(r) for r in records if key(r) not in have and not excluded(r)]


def record(store, stamp: dict, appended: dict, kind: str, time: str | None = None) -> list[dict]:
    """Write the run records of one measuring run. `appended`: {family_version: [keys appended]}. Under the store's lock.
    Returns the rows newly written (empty when nothing was appended or the records exist)."""
    from ...deps import stamp_sha256
    ssha = stamp_sha256(stamp)
    rows = []
    tab = store.table(TABLE, lambda r: (r["stamp_sha256"], r["family_version"], r["keys_blob"]))
    for fv, keys in sorted(appended.items()):
        if not keys:
            continue
        kb, _ = store.put_blob(canonical_bytes(sorted(str(k)[:KEY_PREFIX] for k in keys)),
                               {"kind": "measure_run_keys"})      # the same bytes (same keys in two families) must have the same meta
        rows.append({"stamp_sha256": ssha, "lock_sha256": stamp.get("lock_sha256"), "family_version": fv, "kind": kind,
                     "time": time or dt.datetime.now().isoformat(timespec="seconds"), "added": len(keys), "keys_blob": kb})
    have = tab.keys()
    rows = [r for r in rows if (r["stamp_sha256"], r["family_version"], r["keys_blob"]) not in have]
    if rows:
        sb, _ = store.put_blob(canonical_bytes(stamp), {"kind": "dependency_stamp"})
        assert sb == ssha, "stamp blob name differs from stamp_sha256"
        tab.append(rows)
    return rows


def rows(root) -> list[dict]:
    p = Path(root) / TABLE
    if not p.is_file():
        return []
    return [json.loads(ln) for ln in p.read_bytes().splitlines() if ln.strip()]


def stamp_of(roots, family_version: str, key: str) -> dict | None:
    """The run record (with the stamp under `stamp`) that appended the line `key` of `family_version`, searching the
    stores in `roots` (archive and cache folders); None when no record names it (the lines of the phase 1 import)."""
    k = str(key)[:KEY_PREFIX]
    for root in ([roots] if isinstance(roots, (str, Path)) else list(roots)):
        for r in rows(root):
            if r["family_version"] != family_version:
                continue
            blob = Path(root) / "blobs" / r["keys_blob"]
            if k in json.loads(blob.read_bytes().decode("utf-8")):
                sp = Path(root) / "blobs" / r["stamp_sha256"]
                return {**r, "stamp": json.loads(sp.read_bytes().decode("utf-8")) if sp.is_file() else None}
    return None


def carry(cache_root, store, moved: dict) -> list[dict]:
    """After `stc.archive.cache.split` moved measure lines from the cache into the archive: give the archive the run
    records of exactly those lines (the cache may be deleted at any time and must not take their stamp with it).
    `moved`: {family_version: [keys moved]}. `store`: the archive Store; takes its lock itself. Returns the rows written."""
    out = []
    want = {fv: {str(k)[:KEY_PREFIX] for k in keys} for fv, keys in moved.items() if keys}
    if not want:
        return out
    pending = {}
    for r in rows(cache_root):
        fv = r["family_version"]
        if fv not in want:
            continue
        keys = json.loads((Path(cache_root) / "blobs" / r["keys_blob"]).read_bytes().decode("utf-8"))
        sub = [k for k in keys if k in want[fv]]
        sp = Path(cache_root) / "blobs" / r["stamp_sha256"]
        if sub and sp.is_file():
            pending.setdefault((r["stamp_sha256"], r["kind"], r["time"]), {}).setdefault(fv, []).extend(sub)
    with store.lock:
        for (_ssha, kind, t), by_fv in sorted(pending.items()):
            stamp = json.loads((Path(cache_root) / "blobs" / _ssha).read_bytes().decode("utf-8"))
            out += record(store, stamp, by_fv, kind, time=t)
    return out
