"""project.read_json waits out a writer replacing the file (Windows refuses a read during os.replace with
PermissionError; seen in test_studio_chat as a 500 from chat_state, 2026-10-20)."""
import json
from pathlib import Path

from stc_studio import project as PJ


def test_read_json_retries_a_read_during_a_replace(tmp_path, monkeypatch):
    f = tmp_path / "project.json"
    f.write_text(json.dumps({"format": "x", "n": 1}), encoding="utf-8")
    real = Path.read_bytes
    calls = {"n": 0}

    def flaky(self):
        if self == f and calls["n"] < 2:
            calls["n"] += 1
            raise PermissionError(13, "Permission denied", str(self))
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", flaky)
    assert PJ.read_json(f) == {"format": "x", "n": 1}
    assert calls["n"] == 2


def test_read_json_missing_file_gives_the_default(tmp_path):
    assert PJ.read_json(tmp_path / "none.json", default={"d": 1}) == {"d": 1}


def test_read_json_still_fails_when_the_file_stays_locked(tmp_path, monkeypatch):
    f = tmp_path / "project.json"
    f.write_text("{}", encoding="utf-8")

    def locked(self):
        raise PermissionError(13, "Permission denied", str(self))

    monkeypatch.setattr(Path, "read_bytes", locked)
    monkeypatch.setattr(PJ.time, "sleep", lambda s: None)
    try:
        PJ.read_json(f)
    except PermissionError:
        return
    raise AssertionError("a file locked for good must still raise")
