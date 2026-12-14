"""Unit tests of stc.config: each STC_HOME resolution path (decision UO2), run from a temporary folder outside the repo."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc import config


@pytest.fixture(autouse=True)
def outside_repo(tmp_path, monkeypatch):
    """Every test runs with the working directory in a temporary folder outside the clone."""
    work = tmp_path / "elsewhere"
    work.mkdir()
    monkeypatch.chdir(work)
    root = config.find_library_root()
    assert root is not None
    assert not str(work.resolve()).startswith(str(root.resolve()))
    return work


def _env(**kw):
    return {k: str(v) for k, v in kw.items()}


def test_option_wins(tmp_path):
    cfg = tmp_path / "cfg.json"
    cfg.write_text(json.dumps({"home": str(tmp_path / "from-config")}))
    h = config.resolve_home(tmp_path / "opt", env=_env(STC_HOME=tmp_path / "from-env"), config_path=cfg)
    assert h.source == "option" and h.path == (tmp_path / "opt").resolve()


def test_env_second(tmp_path):
    cfg = tmp_path / "cfg.json"
    cfg.write_text(json.dumps({"home": str(tmp_path / "from-config")}))
    h = config.resolve_home(None, env=_env(STC_HOME=tmp_path / "from-env"), config_path=cfg)
    assert h.source == "env" and h.path == (tmp_path / "from-env").resolve()


def test_user_config_third(tmp_path):
    cfg = tmp_path / "cfg.json"
    cfg.write_text(json.dumps({"home": str(tmp_path / "from-config")}))
    h = config.resolve_home(None, env={}, config_path=cfg)
    assert h.source == "user-config" and h.path == (tmp_path / "from-config").resolve()


def test_user_config_default_location(tmp_path, monkeypatch):
    env = {"APPDATA": str(tmp_path / "appdata"), "XDG_CONFIG_HOME": str(tmp_path / "xdg")}
    p = config.user_config_path(env)
    assert p.name == "config.json" and p.parent.name == "stc"
    p.parent.mkdir(parents=True)
    p.write_text(json.dumps({"home": str(tmp_path / "h")}))
    h = config.resolve_home(None, env=env)
    assert h.source == "user-config" and h.path == (tmp_path / "h").resolve()


def test_library_root_fourth(tmp_path):
    h = config.resolve_home(None, env={}, config_path=tmp_path / "missing.json")
    assert h.source == "clone-root"
    assert (h.path / "pyproject.toml").is_file()
    assert h.path == config.library_root()


def test_empty_env_is_ignored(tmp_path):
    h = config.resolve_home(None, env={"STC_HOME": ""}, config_path=tmp_path / "missing.json")
    assert h.source == "clone-root"


def test_error_names_the_three_ways(tmp_path):
    with pytest.raises(config.HomeError) as e:
        config.resolve_home(None, env={}, config_path=tmp_path / "missing.json", clone=False)
    msg = str(e.value)
    assert "--home" in msg and "STC_HOME" in msg and "missing.json" in msg


def test_find_library_root_needs_pyproject_named_stc(tmp_path):
    (tmp_path / "pyproject.toml").write_text('[project]\nname = "other"\n')
    (tmp_path / "pkg").mkdir()
    assert config.find_library_root(tmp_path / "pkg") is None
    (tmp_path / "pyproject.toml").write_text('[project]\nname = "stc"\n')
    assert config.find_library_root(tmp_path / "pkg") == tmp_path.resolve()


def test_synced_folder_warning(tmp_path):
    h = config.resolve_home(tmp_path / "OneDrive - BUW" / "stc_home", env={})
    assert h.warning and "OneDrive" in h.warning
    assert config.resolve_home(tmp_path / "SharePoint" / "x", env={}).warning
    assert config.resolve_home(tmp_path / "plain", env={}).warning is None


def test_no_paper_root_and_the_old_names_are_aliases():
    """Rebuild R5: the old clone is no place of the library any more (no `paper_root`, `sources_dir` or `STC_PAPER_ROOT`);
    `clone_root` and its two companions are the old names of `library_root` and its companions, kept for one round."""
    for name in ("paper_root", "sources_dir", "ENV_PAPER_ROOT"):
        assert not hasattr(config, name), name
    assert config.clone_root is config.library_root and config.find_clone_root is config.find_library_root
    assert config.clone_roots is config.library_roots
    assert config.library_root() == config.find_library_root() and config.library_roots()[0] == config.library_root()


def test_check_home_missing_wrong_and_good(tmp_path):
    """A missing or wrong home is a HomeError that names where it was set (T003); a home with archive/ and briefs/ passes."""
    h = config.resolve_home(None, env={"STC_HOME": str(tmp_path / "missing")})
    with pytest.raises(config.HomeError, match="does not exist.*environment variable STC_HOME"):
        config.check_home(h)
    (tmp_path / "file").write_text("x")
    with pytest.raises(config.HomeError, match="not a folder.*--home"):
        config.check_home(config.resolve_home(tmp_path / "file", env={}))
    cfg = tmp_path / "cfg.json"
    (tmp_path / "half" / "archive").mkdir(parents=True)
    cfg.write_text(json.dumps({"home": str(tmp_path / "half")}))
    h = config.resolve_home(None, env={}, config_path=cfg)
    assert h.config_file == str(cfg)
    with pytest.raises(config.HomeError) as e:
        config.check_home(h)
    assert "no briefs/" in str(e.value) and str(cfg) in str(e.value)
    assert config.check_home(h, ("archive",)) is h
    (tmp_path / "half" / "briefs").mkdir()
    assert config.require_home(None, env={}, config_path=cfg).path == (tmp_path / "half").resolve()
    with pytest.raises(config.HomeError, match="library root"):
        config.check_home(config.resolve_home(None, env={}, config_path=tmp_path / "none.json"))
