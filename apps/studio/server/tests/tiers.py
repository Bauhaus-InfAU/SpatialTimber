"""The tiers of the test set (IN63, H248): which tests are deep.

`tests/deep.txt` lists the deep tests, one per line: a file (every test of that file is deep) or a node id (that test,
and every parametrisation of it when the id has no brackets). A `#` starts a comment with the reason and the seconds.
`tests/conftest.py` calls `mark_deep` while pytest collects, so `-m "not deep"` is the standard set and the whole set is
the deep check. A line that names no existing file, or a node id that matches no collected test of a collected file,
stops the run: a stale line would otherwise move a test silently between the tiers.
"""
from __future__ import annotations

from pathlib import Path

DEEP_FILE = Path(__file__).resolve().parent / "deep.txt"


def read_lines(path: Path = DEEP_FILE) -> list[str]:
    """The entries of the list, comments and blank lines removed, `\\` turned into `/`."""
    out = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip().replace("\\", "/")
        if line:
            out.append(line)
    return out


def _covers(entry: str, nodeid: str) -> bool:
    if "::" not in entry:
        return nodeid.split("::", 1)[0] == entry
    if nodeid == entry:
        return True
    if nodeid.startswith(entry + "::"):  # a class covers its tests
        return True
    return "[" not in entry and nodeid.startswith(entry + "[")  # a function covers its parametrisations


def deep_ids(entries: list[str], nodeids: list[str], rootpath: Path, partial: set[str] = frozenset()) -> tuple[set[str], list[str]]:
    """The node ids among `nodeids` that are deep, and the entries that are unknown (with the reason).

    `partial` holds the files of which the command line selected single tests: their other tests were never collected,
    so a node id line of such a file cannot be checked."""
    deep: set[str] = set()
    unknown: list[str] = []
    collected_files = {n.split("::", 1)[0] for n in nodeids} - set(partial)
    for entry in entries:
        fpart = entry.split("::", 1)[0]
        if not (rootpath / fpart).is_file():
            unknown.append(f"{entry}: no such file")
            continue
        hit = {n for n in nodeids if _covers(entry, n)}
        if "::" in entry and fpart in collected_files and not hit:
            unknown.append(f"{entry}: no such test in {fpart}")
            continue
        deep |= hit
    return deep, unknown


def mark_deep(config, items) -> None:
    """Give the marker `deep` to every listed test; stop the run on an unknown line."""
    import pytest

    entries = read_lines()
    ids = [it.nodeid.replace("\\", "/") for it in items]
    root = Path(str(config.rootpath)).resolve()
    partial = set()
    for arg in config.args:
        if "::" in arg:
            p = Path(arg.split("::", 1)[0])
            p = (Path(str(config.invocation_params.dir)) / p).resolve() if not p.is_absolute() else p.resolve()
            try:
                partial.add(p.relative_to(root).as_posix())
            except ValueError:
                pass
    deep, unknown = deep_ids(entries, ids, root, partial)
    if unknown:
        raise pytest.UsageError("tests/deep.txt names what does not exist:\n  " + "\n  ".join(unknown))
    for it, nid in zip(items, ids):
        if nid in deep:
            it.add_marker(pytest.mark.deep)
