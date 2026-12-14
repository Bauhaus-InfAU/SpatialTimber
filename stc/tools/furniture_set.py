"""Build a furniture set (H204, decision IN45): the Furnisher's library with the set's edits, and its CLI.

    python tools/furniture_set.py build <name> [<name> ...] [--write] [--keep]
    python tools/furniture_set.py check

`build` copies what the build needs from a checkout of the Furnisher at the pinned commit (`E10_FURNISHER_REPO`, no
default since rebuild R5: the hub's `engines/` copies hold only the built CLI; the checkout is only read): `furnisher-engine/src`, its three runtime packages and `package.json`, and
`furnisher-for-rhino/engine-cli` without `dist`, into `scratch/furniture_set_build/<name>/`. It writes the set's library
(`stc.evals.measures.furnsets.library_bytes`: the pinned library for an empty edit list, else the edited one), runs the
CLI's own `node build.mjs` there, and normalises the one line of the bundle that holds the build folder (the
`// raw-md:<folder>\\...\\placement_order.md` comment becomes `// raw-md:<furnisher>\\...`), so the CLI's sha256 does
not depend on the machine or folder. It prints the library and CLI sha256. With `--write` it stores, for a set other
than `pinned`, `<name>.furnisher-cli.cjs.gz` (gzip, mtime 0) and the hashes in `src/stc/data/furniture_sets/<name>.json`;
the pin in `src/stc/data/furniture_sets/pins.lock` (`sets.<name>`) is written by hand from the printed lines.

For `pinned` the build is a check: the normalised CLI equals the clone's own dist, normalised the same way (the clone's
dist itself, with its machine path, stays the pin of the pinned set).

`check` compares every set file with its gzip, its pin in `pins.lock` and a fresh library from its edits.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

CLI_REL = "furnisher-for-rhino/engine-cli/dist/furnisher-cli.cjs"
RAW_MD = re.compile(rb"^// raw-md:(.*?)([\\/]furnisher-engine[\\/]src[\\/]library[\\/]default[\\/]placement_order\.md)\r?$", re.M)
ENGINE_PACKAGES = ("polygon-clipping", "robust-predicates", "splaytree")


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def normalise(cli: bytes) -> bytes:
    """The bundle with the build folder in its raw-md comment replaced by `<furnisher>` (exactly one such line)."""
    out, n = RAW_MD.subn(lambda m: b"// raw-md:<furnisher>" + m.group(2), cli)
    if n != 1:
        raise RuntimeError(f"expected one raw-md comment in the bundle, found {n}")
    return out


def clone_dir() -> Path:
    env = (os.environ.get("E10_FURNISHER_REPO") or "").strip()
    if not env:
        raise SystemExit("set E10_FURNISHER_REPO to a checkout of the Furnisher at the pinned commit (the hub's engines/ "
                         "copies hold only the built CLI, not the sources a build needs)")
    return Path(env)


def pinned_commit() -> str:
    lock = json.loads((REPO / "deps.lock.json").read_text(encoding="utf-8"))
    return lock["external"]["furnisher"]["commit"]


def clone_head(clone: Path) -> str:
    return subprocess.run(["git", "-C", str(clone), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()


def build(name: str, keep: bool = False) -> dict:
    from stc.evals.measures import furnsets as FS
    doc = FS.load(name)
    clone = clone_dir()
    head = clone_head(clone)
    if head != pinned_commit() or head != doc["source"]["commit"]:
        raise RuntimeError(f"the Furnisher clone {clone} is at {head}, the pin is {pinned_commit()}, the set names {doc['source']['commit']}")
    d = REPO / "scratch" / "furniture_set_build" / name
    if d.exists():
        shutil.rmtree(d)
    eng = d / "furnisher-engine"
    shutil.copytree(clone / "furnisher-engine" / "src", eng / "src")
    shutil.copy2(clone / "furnisher-engine" / "package.json", eng / "package.json")
    for pk in ENGINE_PACKAGES:
        shutil.copytree(clone / "furnisher-engine" / "node_modules" / pk, eng / "node_modules" / pk)
    shutil.copytree(clone / "furnisher-for-rhino" / "engine-cli", d / "furnisher-for-rhino" / "engine-cli",
                    ignore=lambda src, names: ["dist"] if Path(src).name == "engine-cli" else [])
    base = (clone / FS.LIBRARY_REL).read_bytes()
    lib = FS.library_bytes(base, doc["edits"])
    (d / FS.LIBRARY_REL).write_bytes(lib)
    r = subprocess.run(["node", "build.mjs"], cwd=d / "furnisher-for-rhino" / "engine-cli", capture_output=True, text=True)
    cli_p = d / CLI_REL
    if r.returncode != 0 or not cli_p.is_file():
        raise RuntimeError(f"node build.mjs failed: {r.stderr[-800:]}")
    cli = normalise(cli_p.read_bytes())
    node = subprocess.run(["node", "--version"], capture_output=True, text=True).stdout.strip()
    esb = json.loads((d / "furnisher-for-rhino/engine-cli/node_modules/esbuild/package.json").read_text(encoding="utf-8"))["version"]
    out = {"name": name, "library_sha256": sha(lib), "cli_sha256": sha(cli), "cli_bytes": len(cli), "library_bytes": len(lib),
           "built_with": {"node": node, "esbuild": esb, "furnisher_commit": head,
                          "normalised": "the raw-md comment's build folder replaced by <furnisher> (tools/furniture_set.py)"},
           "cli": cli}
    if name == FS.PINNED:
        own = normalise((clone / CLI_REL).read_bytes())
        out["equals_clone_dist_normalised"] = cli == own
    if not keep:
        shutil.rmtree(d)
    return out


def write(res: dict) -> Path:
    from stc.evals.measures import furnsets as FS
    name = res["name"]
    p = FS.data_dir() / f"{name}.json"
    doc = json.loads(p.read_text(encoding="utf-8"))
    doc["library_sha256"] = res["library_sha256"]
    doc["cli_sha256"] = res["cli_sha256"] if name != FS.PINNED else None
    doc["built_with"] = res["built_with"] if name != FS.PINNED else None
    p.write_bytes((json.dumps(doc, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    if name != FS.PINNED:
        (FS.data_dir() / f"{name}.furnisher-cli.cjs.gz").write_bytes(gzip.compress(res["cli"], compresslevel=9, mtime=0))
    return p


def check() -> int:
    from stc.evals.measures import furnsets as FS
    bad = 0
    base = (clone_dir() / FS.LIBRARY_REL).read_bytes()
    for n in FS.names():
        doc = FS.load(n)
        lib = sha(FS.library_bytes(base, doc["edits"]))
        msgs = []
        if lib != doc["library_sha256"]:
            msgs.append(f"library from the edits {lib} != {doc['library_sha256']}")
        if n != FS.PINNED:
            pin = FS.lock_pins(n) or {}
            gz = FS.data_dir() / f"{n}.furnisher-cli.cjs.gz"
            c = sha(gzip.decompress(gz.read_bytes())) if gz.is_file() else None
            if c != doc["cli_sha256"]:
                msgs.append(f"gzip CLI {c} != {doc['cli_sha256']}")
            if (pin.get("dist") or {}).get(CLI_REL) != doc["cli_sha256"] or pin.get("library_sha256") != doc["library_sha256"]:
                msgs.append("pins.lock pin differs")
        print(f"{n}: {'OK' if not msgs else 'FAIL ' + '; '.join(msgs)}")
        bad += bool(msgs)
    return 1 if bad else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("names", nargs="+")
    b.add_argument("--write", action="store_true")
    b.add_argument("--keep", action="store_true")
    sub.add_parser("check")
    a = ap.parse_args(argv)
    if a.cmd == "check":
        return check()
    for n in a.names:
        res = build(n, a.keep)
        if a.write:
            write(res)
        show = {k: v for k, v in res.items() if k != "cli"}
        print(json.dumps(show, indent=1))
        if n != "pinned":
            print(f'pin: "{n}": {{"library_sha256": "{res["library_sha256"]}", "dist": {{"{CLI_REL}": "{res["cli_sha256"]}"}}}}')
    return 0


if __name__ == "__main__":
    sys.exit(main())
