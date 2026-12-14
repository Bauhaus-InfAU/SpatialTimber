"""Checker entry point of a designer run folder (copied by `stc designer prepare` to `<run>/scripts/check.py`).

    python check.py brief <shape>
    python check.py check ../designs/<shape>/<variant>.layout.json [--final]

No logic here: everything is `stc.designer.check` (the stc package). If the Python that runs this file cannot import
stc, the interpreter recorded in `run.json` (the one `stc` was installed into) is used instead.
"""
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
RUN = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

try:
    from stc.designer.check import main
except ImportError:
    with open(os.path.join(RUN, "run.json"), encoding="utf-8") as fh:
        py = json.load(fh).get("python")
    if not py or os.path.abspath(py) == os.path.abspath(sys.executable):
        sys.exit("stc is not importable; install it with `pip install -e <clone of SpatialTimber-Building_Composer>`")
    sys.exit(subprocess.call([py, os.path.abspath(__file__)] + sys.argv[1:], env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1")))

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], run_dir=RUN))
