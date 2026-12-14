"""CLI skeleton: command groups, stubs, exit codes."""
import pytest

from stc import cli

GROUPS = ["brief", "eval", "library", "archive", "rules", "deps"]


def test_help_lists_groups(capsys):
    with pytest.raises(SystemExit) as e:
        cli.main(["--help"])
    assert e.value.code == 0
    out = capsys.readouterr().out
    for g in GROUPS:
        assert g in out


@pytest.mark.parametrize("group,subs", [("brief", ["new", "register", "show"]),
                                        ("archive", ["query", "add", "export", "index", "commit"]),
                                        ("rules", ["show", "diff"]), ("deps", ["update-check"]), ("library", ["export"])])
def test_group_help_names_subcommands(group, subs, capsys):
    assert cli.main([group]) == 2
    out = capsys.readouterr().out
    for s in subs:
        assert s in out


def test_serve_run_wired(capsys):
    """`stc serve run` is built (T008): its help names the port and home options, no stub remains."""
    with pytest.raises(SystemExit) as e:
        __import__("stc_studio.__main__", fromlist=["main"]).main(["serve", "--help"])
    assert e.value.code == 0
    out = capsys.readouterr().out
    assert "--port" in out and "--home" in out
    assert not [c for g in cli.GROUPS.values() for c in g[1] if c[2]], "a subcommand is still a stub"


def test_version(capsys):
    with pytest.raises(SystemExit) as e:
        cli.main(["--version"])
    assert e.value.code == 0
    assert capsys.readouterr().out.startswith("stc ")


