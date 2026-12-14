"""No test reaches the architect's real studio (T018, H108): the session-wide setting of `tests/conftest.py` and the refusal in
the code while pytest runs.

On 2026-10-21 the empty-call test of `test_studio_project.py` (every route called with `{}`) ran without a studio
home of its own and acted on the default home. Here a sentinel stands in for the architect's studio home (`local\\STC_studio` of
the hub, which serves version 53 from `live/<tree>/`): `studiohome.default_path` points at it, so even a failure here
cannot reach the real one:

- with the setting, the empty-call test itself leaves the sentinel untouched;
- without it (`STC_STUDIO_HOME` removed), the empty-call test still writes nothing, a route that writes the home fails
  loudly with the refusal's words, and every writer of the home refuses a default home while pytest runs; outside pytest
  nothing is refused;
- the real homes the guard knows are the architect's (`<hub>\\local\\STC_studio`) and the default beside the library;
- no test of this session adds a worktree to, or moves a branch of, the hub or the old clone (checked over the module).

Rebuild R2 (hub port of the R1-dropped file): the assertions about Go back, versions, `studio-live` and `gitops` are gone
with that code (layer 2, H19); they are listed in `local/rebuild/R2/move_map.md`.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import settings as S
from stc_studio import studiohome as H
from stc_studio.folders import projects_root

import test_studio_project as PT   # noqa: E402  (the empty-call test itself, called below; tests/integration on sys.path)

HUB = config.hub_root()
REFUSED = "refused: a test never writes the default studio home"


def _repos() -> list[Path]:
    """The repositories no test may give a worktree or move a branch of: the hub (rebuild R5, slice 4: the old clone,
    the paper root, is no repository of the library any more)."""
    out = [p for p in (HUB,) if p is not None and (Path(p) / ".git").exists()]
    return [Path(p).resolve() for p in dict.fromkeys(out)]


def _git(repo: Path, *args: str) -> str:
    env = dict(os.environ, GIT_OPTIONAL_LOCKS="0")
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", env=env, stdin=subprocess.DEVNULL, timeout=60)
    assert r.returncode == 0, (repo, args, r.stderr)
    return r.stdout


def repo_state(repo: Path) -> dict:
    return {"worktrees": _git(repo, "worktree", "list", "--porcelain"),
            "refs": _git(repo, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads")}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(None)


@pytest.fixture(scope="module", autouse=True)
def repos_untouched():
    before = {str(r): repo_state(r) for r in _repos()}
    assert before, "neither the hub nor the old clone was found"
    yield
    after = {str(r): repo_state(r) for r in _repos()}
    assert after == before, "a worktree was added or a branch moved in the hub or the old clone"


def snapshot(folder: Path) -> dict:
    return {f.relative_to(folder).as_posix(): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in sorted(folder.rglob("*")) if f.is_file()}


@pytest.fixture
def sentinel(tmp_path, monkeypatch):
    """A default studio home as the architect's is (`local\\STC_studio` serving version 53 from a copy in `live/`), with a
    change left `updating`; written before it becomes the default."""
    home = tmp_path / "MARTINS_STC_studio"
    H.ensure(home, clone=tmp_path / "no_clone")
    H.write_json(home / "settings.json", {"format": "stc-studio-settings@1"})
    H.write_json(home / "current.json", {"version": 53, "commit": "c" * 40, "tree": "405309fc717c", "copy": "live/405309fc717c"})
    served = home / "live" / "405309fc717c" / "src" / "stc"
    served.mkdir(parents=True)
    (served / "__init__.py").write_text("# the served copy of version 53\n", encoding="utf-8")
    H.new_change(home, project="The architect's project", job="J1", title="an update the server never finished",
                 base={"version": 53, "commit": "c" * 40}, state="updating")
    monkeypatch.setattr(H, "default_path", lambda: home)
    assert H.is_real_home(home) is not None, "the sentinel is a default studio home for the guard"
    return {"home": home.resolve(), "before": snapshot(home)}


def untouched(s) -> None:
    assert snapshot(s["home"]) == s["before"], "the sentinel default studio home changed"
    assert not (s["home"] / "busy.json").exists() and not (s["home"] / "restart_requested.json").exists()


def test_every_test_has_a_temporary_studio_home_and_projects_folder():
    home, projects = Path(os.environ["STC_STUDIO_HOME"]), Path(os.environ["STC_STUDIO_PROJECTS"])
    for p in (home, projects):
        assert p.parent.name.startswith("stc_test_studio_"), p
        assert config.repository_root_of(p) is None, f"{p} lies inside the repository"
    assert H.studio_home() == home.resolve() and H.is_real_home(home) is None
    assert S.studio_home() == home.resolve()
    assert projects_root() == projects and projects != config.library_root().parent / "STC_studio_projects"
    assert H.under_test() and H.under_test({"PYTEST_CURRENT_TEST": "x"}) and not H.under_test({})


def test_martins_studio_home_in_the_hub_is_a_real_home():
    assert HUB is not None, "the tests run in the hub"
    martin = (HUB / "local" / "STC_studio").resolve()
    homes = [os.path.normcase(str(p)) for p in H.real_homes()]
    assert os.path.normcase(str(martin)) in homes and os.path.normcase(str(H.default_path().resolve())) in homes
    served = martin / "live" / "405309fc717c" / "src" / "stc" / "x.py"     # a file of the served version 53
    assert H.is_real_home(served) == martin
    with pytest.raises(H.RealHomeError, match=REFUSED):
        H.refuse_real(served)
    with pytest.raises(H.RealHomeError, match=REFUSED):
        H.write_json(martin / "x.json", {})
    assert not (martin / "x.json").exists()


def test_the_empty_call_test_leaves_a_sentinel_default_home_untouched(sentinel):
    PT.test_routes_listed_and_every_route_answers_an_empty_call()
    assert H.load_change(sentinel["home"], "X1")["state"] == "updating", "the change left updating was not rewritten"
    untouched(sentinel)


def test_without_the_setting_the_empty_call_test_writes_nothing_and_a_writer_fails_loudly(sentinel, monkeypatch):
    monkeypatch.delenv("STC_STUDIO_HOME")
    assert H.studio_home() == sentinel["home"], "without the setting the default home is the sentinel"
    # the two empty calls that wrote the default home (studio_change, studio_go_back; H108 audit) left with layer 2:
    # every route now answers an empty call without reaching the home
    PT.test_routes_listed_and_every_route_answers_an_empty_call()
    # a route that does write the home (a settings undo) answers 500 with the refusal's words
    monkeypatch.setattr(S, "studio_home", lambda: sentinel["home"])
    st, ctype, data = A.call_route("POST", "/api/studio/settings_undo", {}, {"id": "G1"})
    err = json.loads(data)
    assert st == 500 and err["type"] == "RealHomeError" and REFUSED in err["error"], err
    assert "monkeypatch.setenv" in err["error"], "the words say how to give the test its own home"
    assert H.load_change(sentinel["home"], "X1")["state"] == "updating"
    untouched(sentinel)


def test_every_writer_of_the_home_refuses_a_default_home_while_pytest_runs(sentinel, tmp_path, monkeypatch):
    home = sentinel["home"]
    for fn in (lambda: H.ensure(home, clone=tmp_path / "no_clone"), lambda: H.write_json(home / "x.json", {}),
               lambda: H.append_line(home / "x.jsonl", {}), lambda: H.notice(home, "test", "a line"),
               lambda: H.development_request(home, "p", "w", ["l"]), lambda: H.new_numbered_dir(home, "fixes", "F"),
               lambda: H.set_current(home, 1, "c", "t", None), lambda: H.request_switch(home, 1, "c", "why")):
        with pytest.raises(H.RealHomeError, match=REFUSED):
            fn()
    with pytest.raises(H.RealHomeError, match=REFUSED):
        with H.locked(home):
            pass
    sub = home / "versions" / "deeper" / "v9.json"
    with pytest.raises(H.RealHomeError):
        H.write_json(sub, {})
    H.write_json(tmp_path / "elsewhere" / "x.json", {"ok": 1})      # any other folder is written
    monkeypatch.delenv(H.TEST_ENV)
    H.refuse_real(home / "x.json")                       # outside pytest (the architect's server) nothing is refused
    untouched(sentinel)


def test_the_settings_and_the_projects_folder_refuse_the_defaults_while_pytest_runs(sentinel, tmp_path, monkeypatch):
    with pytest.raises(H.RealHomeError, match=REFUSED):
        S._writable(sentinel["home"])                     # a settings change into the default studio home
    S._writable(tmp_path / "elsewhere")                   # any other home outside the repository is written
    monkeypatch.delenv("STC_STUDIO_PROJECTS")
    with pytest.raises(RuntimeError, match="a test never uses the default projects folder"):
        projects_root()
    monkeypatch.delenv(H.TEST_ENV)
    assert projects_root() == config.library_root().parent / "STC_studio_projects"   # outside pytest the default holds
    untouched(sentinel)
