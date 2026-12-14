"""The tools the server starts run the server's own code (T018, H110; `owncode`).

H109 found that every tool the server starts for an agent ran in isolated mode (`python -I -m stc...`), so `import stc`
went through the venv's editable install to the main checkout's `src/`: the architect's studio, served from a copy, ran its
agents' desk, job tools, try tool and upload converter from the development branch's working tree, and a check's lanes
tested the main checkout's tools instead of the commit's. Here a stand-in `src` tree plays a copy at another commit (its
modules print their own file and the `stc` they imported): every launcher written into a project or a job folder, the
upload converter, the try tool's workers and the job runner run that copy's modules when the copy is the code that
wrote them. Environment steering is still refused: a planted `stc` on `PYTHONPATH` or in the working folder is never
imported; a copy that is gone is refused in words, and nothing else runs in its place. The server writes its own `src`
(that of the `stc` it imported) into the launchers' settings, and the guard of agents' scripts is the server's own file.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

import stc
from stc_studio import desk as DK
from stc_studio import jobfolder as JF
from stc_studio import owncode as OC
from stc_studio import queue as Q
from stc_studio import try_tool as TT
from stc_studio import uploads as UP
from stc_studio.sandbox import wrappers as SW

import stc_studio
STC_SRC = Path(stc.__file__).resolve().parents[1]
STUDIO_SRC = Path(stc_studio.__file__).resolve().parents[1]
OWN = [str(STUDIO_SRC)] + ([str(STC_SRC)] if STC_SRC != STUDIO_SRC else [])
OWN_SRC = os.pathsep.join(OWN)
# a module of the stand-in copy: prints where it runs from (one JSON line), and for the try tool's worker (`--one`)
# writes the answer the try tool reads
PROBE = r'''import json, os, sys
import stc
print("PROBE " + json.dumps({"file": __file__, "stc": stc.__file__, "argv": sys.argv[1:], "isolated": sys.flags.isolated,
                             "safe_path": sys.flags.safe_path, "pythonpath": os.environ.get("PYTHONPATH")}), flush=True)
a = sys.argv[1:]
if a[:1] == ["--one"]:
    root, apt, rel = a[1], a[2], a[3]
    stem = rel.replace("\\", "/").strip("/").replace(".layout.json", "").replace("/", "-")
    out = os.path.join(root, "apts", apt, "work", "try", stem + ".json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump({"plan": rel, "file": __file__, "stc": stc.__file__}, fh)
'''
PLANT = "open({marker!r}, 'w').write('planted stc imported')\nraise SystemExit('the planted stc ran')\n"


def standin_copy(root: Path, modules=("desk", "walls_tool", "try_tool", "report_check", "uploads_convert", "runner")) -> Path:
    """A `src` tree as a copy at another commit has it: the package `stc` with `stc.cli`, and `stc_studio` with the studio's modules."""
    src = root / "src"
    for part in ("stc", "stc_studio"):
        (src / part).mkdir(parents=True, exist_ok=True)
        (src / part / "__init__.py").write_text("", encoding="utf-8")
    d = src / "stc_studio"
    (src / "stc" / "cli.py").write_text(PROBE, encoding="utf-8")
    for m in modules:
        (d / f"{m}.py").write_text(PROBE, encoding="utf-8")
    return src


def planted(tmp_path: Path) -> dict:
    """A planted `stc` on `PYTHONPATH`; returns the environment and the marker it would write."""
    marker = tmp_path / "planted_ran.txt"
    pp = tmp_path / "planted_path"
    (pp / "stc").mkdir(parents=True)
    (pp / "stc" / "__init__.py").write_text(PLANT.format(marker=str(marker)), encoding="utf-8")
    env = dict(os.environ, PYTHONPATH=str(pp))
    return {"env": env, "marker": marker}


def plant_in(folder: Path, marker: Path) -> None:
    """A planted package `stc` in the working folder."""
    (folder / "stc").mkdir(parents=True, exist_ok=True)
    (folder / "stc" / "__init__.py").write_text(PLANT.format(marker=str(marker)), encoding="utf-8")


def probe(out: str) -> dict:
    lines = [ln for ln in out.splitlines() if ln.startswith("PROBE ")]
    assert len(lines) == 1, out
    return json.loads(lines[0][len("PROBE "):])


def ran_from(doc: dict, src: Path, module: str) -> None:
    assert Path(doc["stc"]).resolve() == (src / "stc" / "__init__.py").resolve(), doc
    assert Path(doc["file"]).resolve() == (src.joinpath(*module.split(".")).with_suffix(".py")).resolve(), doc


def run(cmd, cwd, env, timeout=120) -> subprocess.CompletedProcess:
    return subprocess.run([str(c) for c in cmd], cwd=str(cwd), env=env, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=timeout)


# ---------------------------------------------------------------------------------------------- the server's own --

def test_the_server_writes_its_own_src_into_the_launchers_and_the_guard_is_its_own_file(tmp_path):
    assert OC.src() == OWN_SRC and (STC_SRC / "stc" / "__init__.py").is_file() and (STUDIO_SRC / "stc_studio" / "__init__.py").is_file()
    p = tmp_path / "project"
    p.mkdir()
    DK.install(p)
    s = json.loads((p / "desk-tools" / "settings.json").read_text(encoding="utf-8"))
    assert s["src"] == OWN_SRC and Path(s["python"]) == Path(sys.executable)
    w = (p / "desk-tools" / "studio.py").read_text(encoding="utf-8")
    assert '[S["python"], "-I", "-c", BOOT, S["src"], "stc_studio.desk"' in w and repr(OC.BOOT) in w
    agent = tmp_path / "agent"
    job = {"id": "J1", "kind": "design"}
    JF._tools(agent, "designer", job, ["F1-01"], {"tool_s": 30, "max_checks": 3})
    t = json.loads((agent / "tools" / "settings.json").read_text(encoding="utf-8"))
    assert t["src"] == OWN_SRC
    for f in ("check.py", "try.py", "report_check.py"):
        text = (agent / "tools" / f).read_text(encoding="utf-8")
        assert ('"-c", BOOT, S["src"], "stc.' in text or '"-c", BOOT, S["src"], "stc_studio.' in text) and '"-m", "stc' not in text, f
    JF._tools(tmp_path / "reviewer", "reviewer", job, ["F1-01"], {"tool_s": 30, "max_checks": 3}, src="X:/v2/src")
    assert json.loads((tmp_path / "reviewer" / "tools" / "settings.json").read_text(encoding="utf-8"))["src"] == "X:/v2/src"
    g = SW.settings()
    for k in ("guard", "ptool"):
        assert Path(g[k]).resolve().is_relative_to(STUDIO_SRC), (k, g[k])
    assert Path(g["src"]).resolve() == STC_SRC
    cmd = OC.command("py", "stc.x", ["a", 1], flags=("-I", "-B"))
    assert cmd == ["py", "-I", "-B", "-c", OC.BOOT, OWN_SRC, "stc.x", "a", "1"]
    # the runner's environment: the server's src folders first on PYTHONPATH (once), the rest kept in order
    env = OC.first_on_path({"PYTHONPATH": os.pathsep.join(["A", OWN[-1], "B"]), "X": "1"})
    assert env["PYTHONPATH"].split(os.pathsep) == OWN + ["A", "B"] and env["X"] == "1"
    assert OC.first_on_path({})["PYTHONPATH"] == str(OWN_SRC)


# ----------------------------------------------------------------------------- a copy at another commit, steered --

def test_the_desk_launcher_runs_the_copys_desk_and_no_planted_stc(tmp_path):
    src = standin_copy(tmp_path / "copy")
    pl = planted(tmp_path)
    p = tmp_path / "project"
    (p / "orchestrator").mkdir(parents=True)
    plant_in(p / "orchestrator", pl["marker"])
    (p / "desk-tools").mkdir()
    (p / "desk-tools" / "settings.json").write_text(json.dumps({"python": sys.executable, "src": str(src), "timeout_s": 60}))
    (p / "desk-tools" / "studio.py").write_text(DK.WRAPPER, encoding="utf-8")
    r = run([sys.executable, "../desk-tools/studio.py", "settings"], p / "orchestrator", pl["env"])
    assert r.returncode == 0, r.stdout + r.stderr
    doc = probe(r.stdout)
    ran_from(doc, src, "stc_studio.desk")
    assert doc["argv"] == ["--project", str(p), "settings"]
    assert doc["isolated"] == 1, "the desk still runs isolated"
    assert not pl["marker"].exists()


def test_the_job_tools_run_the_code_of_the_server_that_confirmed_the_job(tmp_path):
    src = standin_copy(tmp_path / "copy_v2")
    pl = planted(tmp_path)
    root = tmp_path / "proj" / "jobs" / "J1" / "agent"
    (root / "apts" / "F1-01").mkdir(parents=True)
    plant_in(root, pl["marker"])
    plant_in(root / "tools", pl["marker"])
    (root / "tools" / "settings.json").write_text(json.dumps(
        {"job": "J1", "python": sys.executable, "src": str(src), "tool_timeout_s": 60, "apartments": ["F1-01"]}))
    (root / "tools" / "check.py").write_text(JF.WRAPPER.replace("{tool}", "check"), encoding="utf-8")
    (root / "tools" / "walls.py").write_text(JF.WALLS_WRAPPER, encoding="utf-8")
    for t in JF.AGENT_TOOLS:
        (root / "tools" / f"{t}.py").write_text(JF.module_wrapper(t), encoding="utf-8")
    cases = [(["tools/check.py", "F1-01", "plan.json"], "stc.cli", ["floorplan", "check", "--run", str(root / "apts" / "F1-01"), "plan.json"]),
             (["tools/walls.py", "show"], "stc_studio.walls_tool", [str(root), "show"]),
             (["tools/try.py", "F1-01", "a.json"], "stc_studio.try_tool", [str(root), "F1-01", "a.json"]),
             (["tools/report_check.py"], "stc_studio.report_check", [str(root)])]
    for args, module, argv in cases:
        r = run([sys.executable] + args, root, pl["env"])
        assert r.returncode == 0, (args, r.stdout, r.stderr)
        doc = probe(r.stdout)
        ran_from(doc, src, module)
        assert doc["argv"] == argv, (args, doc)
        assert doc["safe_path"] == 1, (args, "the working folder is not on sys.path")
        assert doc["isolated"] == (0 if module == "stc.cli" else 1), (args, "the floorplan tools run with -P, the rest with -I")
        assert not pl["marker"].exists(), args
    # the copy is gone (a removed copy): refused in words, and neither the planted nor the venv's stc runs instead
    gone = tmp_path / "copy_gone" / "src"
    (root / "tools" / "settings.json").write_text(json.dumps(
        {"job": "J1", "python": sys.executable, "src": str(gone), "tool_timeout_s": 60, "apartments": ["F1-01"]}))
    for args in (["tools/check.py", "F1-01", "plan.json"], ["tools/try.py", "F1-01", "a.json"]):
        r = run([sys.executable] + args, root, pl["env"])
        assert r.returncode == 1 and "REFUSED: the studio code this tool belongs to is gone" in r.stderr, (args, r.stdout, r.stderr)
        assert "PROBE" not in r.stdout and not pl["marker"].exists(), args


def test_the_server_started_processes_run_its_own_code(tmp_path, monkeypatch):
    """The upload converter, the try tool's workers and the job runner: `owncode.src()` of the process that starts them
    (here the stand-in copy plays the code of that process)."""
    src = standin_copy(tmp_path / "copy")
    pl = planted(tmp_path)
    monkeypatch.setattr(OC, "src", lambda: str(src))
    monkeypatch.delenv("STC_STUDIO_UPLOAD_CONVERTER", raising=False)
    work = tmp_path / "work"
    work.mkdir()
    plant_in(work, pl["marker"])
    # the upload converter
    r = run(UP.converter() + ["in.pdf", "out"], work, pl["env"])
    assert r.returncode == 0, r.stdout + r.stderr
    doc = probe(r.stdout)
    ran_from(doc, src, "stc_studio.uploads_convert")
    assert doc["argv"] == ["in.pdf", "out"] and doc["isolated"] == 1
    # the job runner, started by the queue (not isolated: it keeps the environment's settings, but runs the server's code
    # first, and names it first on PYTHONPATH for a Python agent it starts)
    job_dir = tmp_path / "proj" / "jobs" / "J1"
    job_dir.mkdir(parents=True)
    plant_in(job_dir, pl["marker"])
    monkeypatch.setenv("PYTHONPATH", pl["env"]["PYTHONPATH"])
    q = Q.Queue()
    q._start(str(job_dir))
    rec = q.running.pop(str(job_dir))
    assert rec["proc"].wait(timeout=120) == 0
    rec["fh"].close()
    doc = probe((job_dir / "logs" / "runner.log").read_text(encoding="utf-8"))
    ran_from(doc, src, "stc_studio.runner")
    assert doc["argv"] == [str(job_dir)]
    assert doc["pythonpath"].split(os.pathsep) == [str(src), pl["env"]["PYTHONPATH"]]
    # the try tool's workers
    root = tmp_path / "agent"
    (root / "apts" / "F1-01").mkdir(parents=True)
    plant_in(root, pl["marker"])
    monkeypatch.setenv("PYTHONPATH", pl["env"]["PYTHONPATH"])
    jobs = [{"rel": "attempts/F1-01/1.layout.json", "checked": True}, {"rel": "attempts/F1-01/2.layout.json", "checked": False}]
    TT.run_parallel(root, "F1-01", jobs, 120, 2)
    for j in jobs:
        assert j.get("doc"), (j, list((root / "apts" / "F1-01" / "work" / "try").iterdir()))
        assert Path(j["doc"]["stc"]).resolve() == (src / "stc" / "__init__.py").resolve(), j
        assert Path(j["doc"]["file"]).resolve() == (src / "stc_studio" / "try_tool.py").resolve(), j
    assert not pl["marker"].exists()


@pytest.mark.parametrize("flags", [("-I",), ("-P",), ()])
def test_boot_puts_the_given_src_first_whatever_the_environment_names(tmp_path, flags):
    src = standin_copy(tmp_path / "copy", modules=("desk",))
    pl = planted(tmp_path)
    plant_in(tmp_path, pl["marker"])
    r = run(OC.command(sys.executable, "stc_studio.desk", ["x"], flags=flags, src_dir=src), tmp_path, pl["env"])
    assert r.returncode == 0, r.stdout + r.stderr
    doc = probe(r.stdout)
    ran_from(doc, src, "stc_studio.desk")
    assert doc["argv"] == ["x"] and not pl["marker"].exists()
