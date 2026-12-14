"""Taken over from the research code: `experiments/E10_interior-generator/scripts/furnish.py` (sha256 9ca1ef034f487015f149a60fa09bbd91ee6f1aeaaeeea9dcdd9311f3b2f21fa8).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: furnish_one_with_geometry, json, os, subprocess.
"""
from __future__ import annotations

import json

import os

import subprocess

from . import room_config as config

def furnish_one_with_geometry(request):
    """Single request through furnisher-cli.cjs (stdin/stdout) with full geometry, for rendering."""
    cli = os.path.join(config.ENGINE_CLI, "dist", "furnisher-cli.cjs")
    req = {k: v for k, v in request.items() if k in ("rooms", "doors", "aptType")}
    p = subprocess.run(["node", cli], input=json.dumps(req), capture_output=True, text=True)
    try:
        return json.loads(p.stdout)
    except json.JSONDecodeError:
        return {"error": p.stdout[-300:] + p.stderr[-300:]}
