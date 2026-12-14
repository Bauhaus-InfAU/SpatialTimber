"""Archive storage: canonical JSON, content-addressed files, append-only JSONL tables and the archive lock.

Formats (also in `archive/FORMAT.md`):

- Canonical JSON: `json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)`,
  encoded UTF-8, written as bytes; a file holds one record and ends with one LF; a table line is one record plus LF. No
  CR is ever written (JSON escapes control characters inside strings), so a git diff shows exactly what was added and
  `.gitattributes` (`* -text`) keeps the bytes.
- Content-addressed files: `drawings/<h2>/<hash>.json` (`hash` = the drawing's `dz1` hash), `shapes/<h2>/<shape_id>.json`
  (`sh1`), `blobs/<sha256>` (sha256 of the stored bytes) with `blobs/<sha256>.meta.json`. Written once; writing the same
  address again with the same bytes is a no-op, with different bytes an error (`ImmutableConflict`).
- Append-only tables: a line is appended only if its natural key is not present yet; lines are never edited.
- Every write happens while this process holds the archive lock (`archive/.lock`, created with O_EXCL; a lock older than
  STALE seconds is broken), ported from `design_archive/scripts/archive_lib.lock`. Writes use a temporary file and
  `os.replace` with a retry (synced folders can refuse `os.replace` with WinError 5).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Callable, Iterable


class StoreError(RuntimeError):
    pass


class ImmutableConflict(StoreError):
    pass


class LockError(StoreError):
    pass


def canonical_bytes(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def canonical_line(obj) -> bytes:
    return canonical_bytes(obj) + b"\n"


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256_file(path: str | os.PathLike) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def replace_with_retry(tmp: str | os.PathLike, dst: str | os.PathLike, tries: int = 50, wait: float = 0.05) -> None:
    for k in range(tries):
        try:
            os.replace(tmp, dst)
            return
        except PermissionError:
            if k == tries - 1:
                raise
            time.sleep(wait)


class ArchiveLock:
    """Exclusive archive lock (port of archive_lib.lock): lock file created with O_CREAT | O_EXCL, holding the pid and
    time; broken when older than STALE seconds (a crashed writer); TimeoutError after `timeout` seconds."""
    STALE = 300
    TIMEOUT = 120

    def __init__(self, path: str | os.PathLike, timeout: float | None = None, stale: float | None = None):
        self.path = str(path)
        self.timeout = self.TIMEOUT if timeout is None else timeout
        self.stale = self.STALE if stale is None else stale
        self.fd = None

    @property
    def held(self) -> bool:
        return self.fd is not None

    def acquire(self):
        t0 = time.time()
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        while True:
            try:
                self.fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(self.fd, f"{os.getpid()} {dt.datetime.now().isoformat(timespec='seconds')}".encode())
                return self
            except (FileExistsError, PermissionError):
                try:
                    if time.time() - os.path.getmtime(self.path) > self.stale:
                        os.remove(self.path)
                        continue
                except OSError:
                    pass
                if time.time() - t0 > self.timeout:
                    raise TimeoutError(f"archive lock {self.path} held for more than {self.timeout} s")
                time.sleep(0.02)

    def release(self):
        if self.fd is None:
            return
        try:
            os.close(self.fd)
        finally:
            self.fd = None
            for _ in range(50):
                try:
                    os.remove(self.path)
                    break
                except FileNotFoundError:
                    break
                except PermissionError:   # Windows: a waiting process may be probing the file
                    time.sleep(0.01)

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *exc):
        self.release()
        return False


class Table:
    """Append-only JSONL table (one file) with a natural key. `append` writes only lines whose key is new."""

    def __init__(self, store: "Store", rel: str, key: Callable[[dict], object]):
        self.store, self.rel, self.key = store, rel, key
        self._keys: set | None = None

    @property
    def path(self) -> Path:
        return self.store.root / self.rel

    def rows(self) -> list[dict]:
        out = []
        if self.path.exists():
            with open(self.path, "rb") as fh:
                for ln in fh:
                    ln = ln.strip()
                    if ln:
                        out.append(json.loads(ln))
        out += self.store._dry_rows(self.path)
        return out

    def keys(self) -> set:
        if self._keys is None:
            self._keys = {_hashable(self.key(r)) for r in self.rows()}
        return self._keys

    def append(self, records: Iterable[dict]) -> int:
        new = []
        have = self.keys()
        for r in records:
            k = _hashable(self.key(r))
            if k in have:
                continue
            if self.store._excluded_line(self.rel, r):
                continue
            have.add(k)
            new.append(r)
        if new:
            self.store._append(self.path, b"".join(canonical_line(r) for r in new))
        return len(new)


class ShardedTable:
    """Append-only JSONL table split into shard files (`<dir>/<shard>.jsonl`); the natural key is unique across shards."""

    def __init__(self, store: "Store", rel_dir: str, key: Callable[[dict], object], shard: Callable[[dict], str]):
        self.store, self.rel_dir, self.key, self.shard = store, rel_dir, key, shard
        self._keys: set | None = None

    @property
    def dir(self) -> Path:
        return self.store.root / self.rel_dir

    def files(self) -> list[Path]:
        return sorted(self.dir.glob("*.jsonl")) if self.dir.exists() else []

    def rows(self) -> list[dict]:
        out = []
        for p in self.files():
            with open(p, "rb") as fh:
                for ln in fh:
                    ln = ln.strip()
                    if ln:
                        out.append(json.loads(ln))
        for p in sorted(self.store._dry_appends):
            if Path(p).parent == self.dir:
                out += self.store._dry_rows(Path(p))
        return out

    def keys(self) -> set:
        if self._keys is None:
            self._keys = {_hashable(self.key(r)) for r in self.rows()}
        return self._keys

    def append(self, records: Iterable[dict]) -> int:
        have = self.keys()
        by_shard: dict[str, list[bytes]] = {}
        n = 0
        for r in records:
            k = _hashable(self.key(r))
            if k in have:
                continue
            if self.store._excluded_line(f"{self.rel_dir}/{self.shard(r)}.jsonl", r):
                continue
            have.add(k)
            by_shard.setdefault(self.shard(r), []).append(canonical_line(r))
            n += 1
        for s in sorted(by_shard):
            self.store._append(self.dir / f"{s}.jsonl", b"".join(by_shard[s]))
        return n


def _hashable(k):
    if isinstance(k, (list, tuple)):
        return tuple(_hashable(x) for x in k)
    if isinstance(k, dict):
        return tuple(sorted((a, _hashable(b)) for a, b in k.items()))
    return k


class Store:
    """The archive folder (`<STC_HOME>/archive`). With `dry=True` nothing is written; the counters still count what a
    real run would write (used by `stc archive import --check-only`). With `exclude` (a `stc.archive.remove.Exclusion`, the
    record of removed interiors, AR37) a write of a removed file or table line is skipped and counted (`excluded_files`,
    `excluded_lines`): a re-import from the sources never brings a removed interior back."""

    def __init__(self, root: str | os.PathLike, dry: bool = False, exclude=None):
        self.root = Path(root)
        self.dry = dry
        self.exclude = exclude if exclude else None
        self.lock = ArchiveLock(self.root / ".lock")
        self.counts = {"files_written": 0, "files_same": 0, "lines_appended": 0}
        self._dry_files: dict[str, bytes] = {}
        self._dry_appends: dict[str, list[bytes]] = {}   # dry run: what a real run would append (read back by rows())

    def _excluded_line(self, rel: str, record: dict) -> bool:
        if self.exclude is None or not self.exclude.skips_line(rel, record):
            return False
        self.counts["excluded_lines"] = self.counts.get("excluded_lines", 0) + 1
        return True

    # ---- writing primitives (all under the lock) ----------------------------------------------------------------
    def _require_lock(self):
        if not self.dry and not self.lock.held:
            raise LockError("archive write outside the archive lock")

    def _append(self, path: Path, data: bytes) -> None:
        self._require_lock()
        self.counts["lines_appended"] += data.count(b"\n")
        if self.dry:
            self._dry_appends.setdefault(str(path), []).append(data)
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "ab") as fh:
            fh.write(data)

    def _dry_rows(self, path: Path) -> list[dict]:
        out = []
        for data in self._dry_appends.get(str(path), ()):
            out += [json.loads(ln) for ln in data.split(b"\n") if ln.strip()]
        return out

    def read_bytes(self, rel: str) -> bytes | None:
        """A write-once file's bytes (also one written by this dry run), or None."""
        if self.dry and rel in self._dry_files:
            return self._dry_files[rel]
        p = self.root / rel
        return p.read_bytes() if p.exists() else None

    def put_bytes(self, rel: str, data: bytes) -> bool:
        """Write-once file. Returns True when written, False when the same bytes are already there."""
        self._require_lock()
        if self.exclude is not None and self.exclude.skips_file(rel):
            self.counts["excluded_files"] = self.counts.get("excluded_files", 0) + 1
            return False
        p = self.root / rel
        if self.dry and rel in self._dry_files:
            old = self._dry_files[rel]
        elif p.exists():
            with open(p, "rb") as fh:
                old = fh.read()
        else:
            old = None
        if old is not None:
            if old != data:
                raise ImmutableConflict(f"{rel} exists with different content (sha256 {sha256_bytes(old)} vs {sha256_bytes(data)})")
            self.counts["files_same"] += 1
            return False
        self.counts["files_written"] += 1
        if self.dry:
            self._dry_files[rel] = data
            return True
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
        with open(tmp, "wb") as fh:
            fh.write(data)
        replace_with_retry(tmp, p)
        return True

    def put_json(self, rel: str, obj) -> bool:
        return self.put_bytes(rel, canonical_line(obj))

    def put_text(self, rel: str, text: str) -> bool:
        """A text file written by the import (FORMAT.md is authored, not written here); LF only."""
        if "\r" in text:
            raise StoreError(f"{rel}: CR in text")
        return self.put_bytes(rel, text.encode("utf-8"))

    # ---- content-addressed entities --------------------------------------------------------------------------
    @staticmethod
    def drawing_rel(h: str) -> str:
        return f"drawings/{h[:2]}/{h}.json"

    @staticmethod
    def shape_rel(shape_id: str) -> str:
        return f"shapes/{shape_id[:2]}/{shape_id}.json"

    @staticmethod
    def blob_rel(sha: str) -> str:
        return f"blobs/{sha}"

    def put_drawing(self, doc: dict) -> bool:
        return self.put_json(self.drawing_rel(doc["hash"]), doc)

    def put_shape(self, doc: dict) -> bool:
        return self.put_json(self.shape_rel(doc["shape_id"]), doc)

    def put_blob(self, data: bytes, meta: dict) -> tuple[str, bool]:
        sha = sha256_bytes(data)
        m = dict(meta)
        m["sha256"] = sha
        m.setdefault("bytes", len(data))
        w1 = self.put_bytes(self.blob_rel(sha), data)
        w2 = self.put_json(self.blob_rel(sha) + ".meta.json", m)
        return sha, (w1 or w2)

    # ---- tables ---------------------------------------------------------------------------------------------
    def table(self, rel: str, key: Callable[[dict], object]) -> Table:
        return Table(self, rel, key)

    def sharded(self, rel_dir: str, key: Callable[[dict], object], shard: Callable[[dict], str]) -> ShardedTable:
        return ShardedTable(self, rel_dir, key, shard)


def tree_sha256(root: str | os.PathLike, skip: Iterable[str] = (".lock",)) -> dict[str, str]:
    """{relative path: sha256} of every file under root (for the idempotency test)."""
    root = Path(root)
    skip = set(skip)
    out = {}
    if not root.exists():
        return out
    for p in sorted(root.rglob("*")):
        if p.is_file() and p.name not in skip:
            out[p.relative_to(root).as_posix()] = sha256_file(p)
    return out
