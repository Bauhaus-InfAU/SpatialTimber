"""Shared by every test, in the main checkout or in a worktree (T018, H108): no test reaches the architect's real studio.

Before any test module is imported, every `STC_STUDIO*` and `STC_PROJECT*` variable of the shell is removed (as the night
check's lanes do, `extend/night.py` `lane_env`), and `STC_STUDIO_HOME` and `STC_STUDIO_PROJECTS` name a temporary studio
home and a temporary projects folder of this test run. Set unconditionally, so a developer's shell cannot leak the architect's
studio in; a test that needs its own sets it with `monkeypatch.setenv`, which wins for that test. Without this, a test
that calls the studio's routes with an empty body acted on the default home `<parent of the clone>/STC_studio` and the
real repository's `studio-live` (H108: two "Go back to version 1" versions in the architect's studio on 2026-10-21).

The second line of defence is in the code: while pytest runs (`PYTEST_CURRENT_TEST`), writing a default studio home or
moving `studio-live` in the real repository is refused in words (`extend/home.py` `refuse_real`, `extend/gitops.py`
`refuse_real_repo`), so a future test that removes this setting fails loudly instead of acting.
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

DROP_PREFIXES = ("STC_STUDIO", "STC_PROJECT")

for _k in [k for k in os.environ if k.startswith(DROP_PREFIXES)]:
    del os.environ[_k]
TEST_STUDIO = Path(tempfile.mkdtemp(prefix="stc_test_studio_")).resolve()
(TEST_STUDIO / "projects").mkdir()
os.environ["STC_STUDIO_HOME"] = str(TEST_STUDIO / "studio_home")
os.environ["STC_STUDIO_PROJECTS"] = str(TEST_STUDIO / "projects")

# 2026-12-13: the archive the tests read is never the served one (`<hub>/archive`, which the studio on 8765 reads).
# STC_HOME is `STC_TEST_HOME` when set, else the first `local/test/stc_home` above this folder (the hub's, also from a
# worktree under it; made by `stc/tests/make_test_home.py`, a copy of the archive). A shell's STC_HOME naming another
# home is kept; one naming the served archive is replaced.
def _is_served(p: Path) -> bool:
    p = p.resolve()
    return p.name == "archive" and (p.parent / "setup" / "repos.lock.json").is_file()


def _test_home() -> str | None:
    if os.environ.get("STC_TEST_HOME"):
        return os.environ["STC_TEST_HOME"]
    for d in Path(__file__).resolve().parents:
        c = d / "local" / "test" / "stc_home"
        if c.is_dir():
            return str(c)
    return None


if not os.environ.get("STC_HOME") or _is_served(Path(os.environ["STC_HOME"])):
    _th = _test_home()
    if _th is None:
        raise RuntimeError("no test home: run `local/envs/stc/Scripts/python.exe stc/tests/make_test_home.py` in the hub "
                           "(a copy of the archive at local/test/stc_home), or set STC_TEST_HOME")
    os.environ["STC_HOME"] = _th
# The German version, merge 2: a sentence wrapped with its code (`stc.text.coded`) must be what the code's English
# template gives; in the tests a template that does not give its sentence raises (a server just leaves the code out).
os.environ.setdefault("STC_TEXT_STRICT", "1")
# G3: no test reaches the layout model service on the GPU (port 8773); a test of the generator points this at its own
# stand-in (`integration/studio_fakes/layout_standin.py`). Port 9 (discard): nothing answers.
os.environ["STC_LAYOUT_URL"] = "http://127.0.0.1:9"
# the stand-in agents of the tests are told what to play through FAKE_ names: an agent gets them besides the short list
os.environ["STC_STUDIO_AGENT_ENV_ALSO"] = "FAKE_*"


def pytest_unconfigure(config):
    shutil.rmtree(TEST_STUDIO, ignore_errors=True)


def _load_tiers():
    import importlib.util

    spec = importlib.util.spec_from_file_location("stc_test_tiers", Path(__file__).with_name("tiers.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


import pytest  # noqa: E402


@pytest.hookimpl(tryfirst=True)
def pytest_collection_modifyitems(config, items):
    """The tiers of IN63 (H248): every test listed in `tests/deep.txt` gets the marker `deep`, before `-m` deselects."""
    _load_tiers().mark_deep(config, items)
# R9 (H270): a design proposal made in the chat looks into the archive on a thread (`design_offer.start`); the tests of
# the chat use fake projects and must not search the real archive behind their back. The tests of the offer turn it on.
os.environ["STC_STUDIO_ARCHIVE_FIRST"] = "0"
# IN108, IN109 (H343): a criteria edit starts a check job and re-runs the archive check on a thread; the tests of other
# parts edit criteria too and must neither start agents nor read the real archive behind their back. The tests of the
# criteria checks turn both on with fake agents and a copy of the facts.
os.environ["STC_STUDIO_CHECK_AUTO"] = "0"
os.environ["STC_STUDIO_CRITERIA_RECHECK"] = "0"


# rebuild R1: the shared test helpers of stc's tests (archive_copy, app_building, plan2_fixture, structure_fixture, ...)
# are imported by name; the studio's tests find them in stc/tests beside this hub folder.
import sys as _sys  # noqa: E402

_STC_TESTS = Path(__file__).resolve().parents[4] / "stc" / "tests"
for _d in ("integration", "unit"):
    if str(_STC_TESTS / _d) not in _sys.path:
        _sys.path.append(str(_STC_TESTS / _d))
