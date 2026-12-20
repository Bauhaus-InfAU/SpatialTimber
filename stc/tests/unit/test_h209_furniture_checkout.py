"""H209: a furniture set of kind checkout reads nothing outside the repo unless the environment names it: the folder of
`STC_FURNISHER_<NAME>` when set (sha256 checked, another CLI there an error), else the gzip copy in the repo; a `checkout`
field in a set file is never read. Since rebuild R3 the hub's engine copy (`engines/furnisher`, the hub is the repo) comes
first when the variable is not set (sha256 checked); the tests of the gzip copy run without it."""
import gzip
import hashlib
import shutil

import pytest

from stc import config
from stc.evals.measures import furn as FN
from stc.evals.measures import furnsets as FS
from stc.floorplan import designfiles as DF
from stc.floorplan import tools as TL

SET = "furnisher-8130eaf"
CLI_SHA = "67ddb1e8b7b59d072576a06b0c5095eea2dea7df51e0f9df3b24d7a5b8019097"
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb"


def _raw():
    return gzip.decompress((FS.data_dir() / f"{SET}.furnisher-cli.cjs.gz").read_bytes())


def test_the_set_file_names_no_folder_and_the_ids_stay():
    assert "checkout" not in FS.load(SET)
    assert TL.effective_ruleset(DF.load(DF.master_dir()), furniture_set=SET)["ruleset"] == f"{MASTER_ID}@{SET}"
    assert FS.lock_pins(SET)["dist"][FN.CLI_REL] == CLI_SHA


def test_without_the_variable_the_gzip_copy_even_with_a_stale_checkout_field(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path / "scratch")
    monkeypatch.setattr(config, "engine_furnisher_cli", lambda name: None)     # no hub engine copy (rebuild R3)
    monkeypatch.delenv(FS.checkout_env(SET), raising=False)
    # a stale field naming a folder that exists and holds another CLI: ignored, no error
    stale = tmp_path / "old_checkout"
    (stale / FN.CLI_REL).parent.mkdir(parents=True)
    (stale / FN.CLI_REL).write_bytes(b"another CLI")
    doc = dict(FS.load(SET), checkout=str(stale))
    monkeypatch.setattr(FS, "_DOCS", {SET: doc})
    p, sha = FS.cli_path(SET, FN.CLI_REL)
    assert sha == CLI_SHA and str(tmp_path / "scratch") in str(p) and hashlib.sha256(p.read_bytes()).hexdigest() == CLI_SHA


def test_with_the_variable_its_folder_checked(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path / "scratch")
    good = tmp_path / "good"
    (good / FN.CLI_REL).parent.mkdir(parents=True)
    (good / FN.CLI_REL).write_bytes(_raw())
    monkeypatch.setenv(FS.checkout_env(SET), str(good))
    p, sha = FS.cli_path(SET, FN.CLI_REL)
    assert p == good / FN.CLI_REL and sha == CLI_SHA
    bad = tmp_path / "bad"
    (bad / FN.CLI_REL).parent.mkdir(parents=True)
    (bad / FN.CLI_REL).write_bytes(b"other")
    monkeypatch.setenv(FS.checkout_env(SET), str(bad))
    with pytest.raises(FS.FurnitureSetError):            # another CLI there is an error, never the gzip copy
        FS.cli_path(SET, FN.CLI_REL)
    monkeypatch.setenv(FS.checkout_env(SET), str(tmp_path / "missing"))
    with pytest.raises(FS.FurnitureSetError):
        FS.cli_path(SET, FN.CLI_REL)


def test_neither_variable_nor_gzip_copy_is_an_error(tmp_path, monkeypatch):
    d = tmp_path / "sets"
    d.mkdir()
    for f in FS.data_dir().glob("*.json"):
        shutil.copyfile(f, d / f.name)
    shutil.copyfile(FS.data_dir() / FS.PINS, d / FS.PINS)
    monkeypatch.setattr(FS, "data_dir", lambda: d)
    monkeypatch.setattr(FS, "_DOCS", {})
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path / "scratch")
    monkeypatch.setattr(config, "engine_furnisher_cli", lambda name: None)     # no hub engine copy (rebuild R3)
    monkeypatch.delenv(FS.checkout_env(SET), raising=False)
    with pytest.raises(FS.FurnitureSetError, match=FS.checkout_env(SET)):
        FS.cli_path(SET, FN.CLI_REL)


def test_without_the_variable_the_hubs_engine_copy_checked(tmp_path, monkeypatch):
    """Rebuild R3: the hub's `engines/furnisher` copy of the set is used when the variable is not set; another CLI there
    is an error, never the gzip copy; the variable still comes first."""
    monkeypatch.setattr(config, "scratch_dir", lambda: tmp_path / "scratch")
    monkeypatch.delenv(FS.checkout_env(SET), raising=False)
    hub = tmp_path / "engines" / "furnisher" / "furnisher-cli.cjs"
    hub.parent.mkdir(parents=True)
    hub.write_bytes(_raw())
    monkeypatch.setattr(config, "engine_furnisher_cli", lambda name: hub if name == SET else None)
    assert FS.cli_path(SET, FN.CLI_REL) == (hub, CLI_SHA)
    hub.write_bytes(b"another CLI")
    with pytest.raises(FS.FurnitureSetError, match="engine copy"):
        FS.cli_path(SET, FN.CLI_REL)
    good = tmp_path / "good"
    (good / FN.CLI_REL).parent.mkdir(parents=True)
    (good / FN.CLI_REL).write_bytes(_raw())
    monkeypatch.setenv(FS.checkout_env(SET), str(good))
    assert FS.cli_path(SET, FN.CLI_REL) == (good / FN.CLI_REL, CLI_SHA)
