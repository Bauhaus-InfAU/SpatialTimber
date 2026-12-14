"""`stc` called from a temporary folder outside the repo (T003, H015; DECISIONS UO1, UO2): a home named only by the user
config file is the one `stc` reads (a temporary config path: `APPDATA` and `XDG_CONFIG_HOME` point into the test folder,
so the real user config is never read or written), and a missing or wrong home gives a clear error naming where it was
set.

Each command runs as its own process (the `stc` console script of the editable install). The four commands found through
`STC_HOME` and through the user config on a regression fixture recipe of A40-3S v1.0 left with the frozen releases
(IN71, H262); the home and config lookup stays in tests/unit/test_config.py.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from stc import config

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


def _stc() -> list:
    exe = Path(sys.executable).parent / ("stc.exe" if os.name == "nt" else "stc")
    return [str(exe)] if exe.is_file() else [sys.executable, "-m", "stc.cli"]


@pytest.fixture(scope="module")
def outside(tmp_path_factory):
    work = tmp_path_factory.mktemp("elsewhere")
    assert ROOT.resolve() not in work.resolve().parents
    cfgroot = work / "cfg"
    env = {k: v for k, v in os.environ.items() if k not in (config.ENV_HOME, "APPDATA", "XDG_CONFIG_HOME")}
    env["APPDATA"] = str(cfgroot / "appdata")
    env["XDG_CONFIG_HOME"] = str(cfgroot / "xdg")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    cfg = config.user_config_path(env)
    assert str(cfg).startswith(str(cfgroot))
    return {"work": work, "env": env, "cfg": cfg}


def run(o, args, env_extra=None, cwd=None):
    env = dict(o["env"], **(env_extra or {}))
    p = subprocess.run(_stc() + args, cwd=str(cwd or o["work"]), env=env, capture_output=True, text=True, encoding="utf-8",
                       errors="replace", timeout=900, stdin=subprocess.DEVNULL)
    return p.returncode, p.stdout, p.stderr


def _set_config(o, home):
    o["cfg"].parent.mkdir(parents=True, exist_ok=True)
    o["cfg"].write_text(json.dumps({"home": str(home)}), encoding="utf-8")


def test_user_config_home_is_the_one_used(outside, tmp_path):
    """A home named only by the user config file is the one `stc` reads (not the clone root)."""
    o = outside
    home = tmp_path / "home2"
    shutil.copytree(config.resolve_home().path / "briefs" / "A40-3S", home / "briefs" / "A40-3S")
    (home / "archive").mkdir()
    _set_config(o, home)
    try:
        rc, so, se = run(o, ["brief", "show", "A40-3S", "--json"])
    finally:
        o["cfg"].unlink()
    assert rc == 0, se
    assert Path(json.loads(so)["path"]) == home.resolve() / "briefs" / "A40-3S"


@pytest.mark.parametrize("cmd", [["brief", "show", "A40-3S"],
                                 ["archive", "query", "--count"]])
def test_missing_or_wrong_home_is_a_clear_error(outside, tmp_path, cmd):
    o = outside
    cmd = [str(tmp_path / "out") if c == "OUT" else c for c in cmd]
    rc, so, se = run(o, cmd, {config.ENV_HOME: str(tmp_path / "missing")})
    assert rc == 2 and "does not exist" in se and "environment variable STC_HOME" in se and "Traceback" not in se, se
    empty = tmp_path / "empty"
    empty.mkdir()
    _set_config(o, empty)
    try:
        rc, so, se = run(o, cmd)
    finally:
        o["cfg"].unlink()
    assert rc == 2 and "is not an stc home" in se and str(o["cfg"]) in se and "Traceback" not in se, se
    assert not (tmp_path / "out").exists()
