"""The subdivision app's copy and its record (T017, H032) and where a project folder may be. The update scheme's pure
parts (what is copied, how changes and changed results were reported) went with the update path in rebuild R5."""
from __future__ import annotations

import pytest

from stc import config
from stc_studio import folders as S
from stc_studio import vendor as V


def test_project_folder_never_inside_the_repo(tmp_path):
    with pytest.raises(ValueError, match="inside the repository"):
        S.check_folder(config.library_root() / "scratch" / "p")
    with pytest.raises(ValueError, match="no project folder"):
        S.check_folder("  ")
    assert S.check_folder(tmp_path / "p") == (tmp_path / "p").resolve()


def test_copy_matches_manifest():
    assert V.verify_copy() == []
