"""The tiers of the test set (IN63, H248): `tests/deep.txt` and the hook that marks the deep tests."""
from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parents[1]
ROOT = TESTS.parent
_spec = importlib.util.spec_from_file_location("stc_test_tiers_t", TESTS / "tiers.py")
tiers = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tiers)


def _tree(tmp_path):
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "test_a.py").write_text("", encoding="utf-8")
    (tmp_path / "tests" / "test_b.py").write_text("", encoding="utf-8")
    return ["tests/test_a.py::test_1", "tests/test_a.py::test_2", "tests/test_b.py::test_3[x]",
            "tests/test_b.py::test_3[y]", "tests/test_b.py::TestK::test_4", "tests/test_b.py::test_5"]


def test_listed_file_is_deep(tmp_path):
    ids = _tree(tmp_path)
    deep, unknown = tiers.deep_ids(["tests/test_a.py"], ids, tmp_path)
    assert unknown == []
    assert deep == {"tests/test_a.py::test_1", "tests/test_a.py::test_2"}


def test_listed_node_id_is_deep(tmp_path):
    ids = _tree(tmp_path)
    deep, unknown = tiers.deep_ids(["tests/test_b.py::test_5", "tests/test_b.py::test_3", "tests/test_b.py::TestK"], ids, tmp_path)
    assert unknown == []
    assert deep == {"tests/test_b.py::test_5", "tests/test_b.py::test_3[x]", "tests/test_b.py::test_3[y]",
                    "tests/test_b.py::TestK::test_4"}
    deep, _ = tiers.deep_ids(["tests/test_b.py::test_3[y]"], ids, tmp_path)
    assert deep == {"tests/test_b.py::test_3[y]"}


def test_unknown_line_is_reported(tmp_path):
    ids = _tree(tmp_path)
    _, unknown = tiers.deep_ids(["tests/test_gone.py", "tests/test_a.py::test_9", "tests/test_a.py::test_1"], ids, tmp_path)
    assert unknown == ["tests/test_gone.py: no such file", "tests/test_a.py::test_9: no such test in tests/test_a.py"]
    # a file of which the command line chose single tests cannot be checked for its other tests
    _, unknown = tiers.deep_ids(["tests/test_a.py::test_9"], ids[:1], tmp_path, partial={"tests/test_a.py"})
    assert unknown == []


def test_comments_and_separators(tmp_path):
    p = tmp_path / "deep.txt"
    p.write_text("# head\n\ntests\\x.py  # 12 s, copies the archive\n  tests/y.py::t  \n", encoding="utf-8")
    assert tiers.read_lines(p) == ["tests/x.py", "tests/y.py::t"]


def test_the_real_list_names_existing_files():
    entries = tiers.read_lines()
    assert entries, "tests/deep.txt is empty"
    missing = [e for e in entries if not (ROOT / e.split("::", 1)[0]).is_file()]
    assert missing == []
    assert len(entries) == len(set(entries)), "a line stands twice in tests/deep.txt"


def test_unknown_line_stops_pytest(tmp_path):
    """End to end: a project with the same hook and a stale line stops at collection, a good list marks the test."""
    (tmp_path / "tests").mkdir()
    (tmp_path / "pytest.ini").write_text("[pytest]\nmarkers =\n    deep: x\n", encoding="utf-8")
    (tmp_path / "tests" / "tiers.py").write_text((TESTS / "tiers.py").read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / "tests" / "conftest.py").write_text(
        "import importlib.util, pytest\nfrom pathlib import Path\n"
        "@pytest.hookimpl(tryfirst=True)\n"
        "def pytest_collection_modifyitems(config, items):\n"
        "    s = importlib.util.spec_from_file_location('t', Path(__file__).with_name('tiers.py'))\n"
        "    m = importlib.util.module_from_spec(s); s.loader.exec_module(m); m.mark_deep(config, items)\n", encoding="utf-8")
    (tmp_path / "tests" / "test_s.py").write_text("def test_quick():\n    pass\n\ndef test_slow():\n    pass\n", encoding="utf-8")

    def run(deep_txt):
        (tmp_path / "tests" / "deep.txt").write_text(deep_txt, encoding="utf-8")
        return subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-m", "not deep", "tests"],
                              cwd=tmp_path, capture_output=True, text=True, timeout=120)

    good = run("tests/test_s.py::test_slow  # slow\n")
    assert good.returncode == 0, good.stdout + good.stderr
    assert "1 passed, 1 deselected" in good.stdout
    bad = run("tests/test_s.py::test_gone\n")
    assert bad.returncode != 0
    assert "tests/deep.txt names what does not exist" in bad.stdout + bad.stderr
