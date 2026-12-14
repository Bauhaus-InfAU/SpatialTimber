"""G4: the whole review in one command: outlines, samples (GPU or cache), judging, the page and the PNGs.

    python apps/studio/tools/gen/review/run.py [--root local/scratch/g4] [--from-cache] [--publish] [--only id,id]

Steps: `outlines.py` (only when `<root>/outlines.json` is missing, or with `--outlines`), `generate.py` (the layout
service on 127.0.0.1:8773, 10 samples per outline with fixed seeds; skipped with `--from-cache`, which reads the samples
kept in `<root>/samples/`), `judge.py` (the G2 pipeline as the live loop runs it, with the code of the hub as it is now:
change the repair or the ranking, rerun with `--from-cache`), `page.py` (`<root>/page/index.html`, `<root>/png/*.png`).

`--publish`: a script cannot reach the artifact server (it is a tool of the agent), so this writes
`<root>/publish.json`: the artifact's slug (from `<root>/artifact.json`, written when it was first published) and the
file to send; an agent then calls publish_files with them (`as` "index.html", `path` the page) and records the new
version in `<root>/artifact.json`. Run in the environment of `<root>/env.sh` (Git Bash: `source local/scratch/g4/env.sh`).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
HUB = HERE.parents[4]


def step(name: str, args: list[str]) -> None:
    t = time.time()
    print(f"== {name}: {' '.join(args)}", flush=True)
    r = subprocess.run([sys.executable, str(HERE / f"{name}.py")] + args)
    if r.returncode:
        raise SystemExit(f"{name} failed ({r.returncode})")
    print(f"== {name}: {time.time() - t:.1f} s", flush=True)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", default=str(HUB / "local" / "scratch" / "g4"))
    ap.add_argument("--from-cache", action="store_true", help="no GPU: judge the samples kept in <root>/samples")
    ap.add_argument("--outlines", action="store_true", help="make outlines.json again (asks the service's prepare)")
    ap.add_argument("--publish", action="store_true", help="write <root>/publish.json for the agent that publishes")
    ap.add_argument("--only", default="", help="only these outline ids (generated and judged again; the others keep their judgement)")
    ap.add_argument("--no-png", action="store_true")
    a = ap.parse_args(argv)
    root = Path(a.root).resolve()
    if a.outlines or not (root / "outlines.json").is_file():
        step("outlines", ["--root", str(root)])
    if not a.from_cache:
        step("generate", ["--root", str(root)] + (["--only", a.only] if a.only else []))
    elif not any((root / "samples").glob("*.json")):
        raise SystemExit(f"no samples kept in {root / 'samples'}: run once without --from-cache")
    step("judge", ["--root", str(root)] + (["--only", a.only] if a.only else []))
    step("page", ["--root", str(root)] + (["--no-png"] if a.no_png else []))
    if a.publish:
        art = json.loads((root / "artifact.json").read_text(encoding="utf-8")) if (root / "artifact.json").is_file() else {}
        pub = {"slug": art.get("slug"), "base_version": art.get("version"), "title": "Layout generator: review of generated and repaired layouts",
               "files": [{"as": "index.html", "path": str(root / "page" / "index.html")}],
               "made": time.strftime("%Y-%m-%d %H:%M:%S")}
        (root / "publish.json").write_text(json.dumps(pub, indent=1), encoding="utf-8")
        print(f"publish: {root / 'publish.json'} (slug {pub['slug']}, base version {pub['base_version']}): an agent sends it with publish_files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
