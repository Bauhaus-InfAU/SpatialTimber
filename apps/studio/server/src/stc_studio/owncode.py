"""The code every process the server starts for an agent or a tool runs: the server's own (T018, H110).

The server starts the tools of its agents in isolated mode (`-I`: neither `PYTHONPATH` nor the working folder is read),
so an agent cannot steer what they import through the environment or a file in its folder. Isolated, though, `import
stc` found the package through the venv's editable install, which names the main checkout's `src/` (H109): the architect's
studio, served from a copy (`STC_studio/live/<hash>`, `PYTHONPATH=<copy>/src`), ran its agents' desk, job tools, try
tool and upload converter from the development branch's working tree, and a check's lanes tested the main checkout's
tools instead of the commit's. So every such process is started as

    <python> -I [flags] -c BOOT <src> <module> [arguments]

`BOOT` refuses a `<src>` that holds no package `stc`, puts `<src>` first on `sys.path` and runs `<module>` as `-m` would
(`runpy.run_module`, `sys.argv[0]` its file, the arguments after it). `<src>` is `src()` of the process that writes the
command: the server, or a tool started this way (the try tool's workers). A launcher written into a project or a job
folder (`desk-tools/studio.py`, the job's `tools/*.py`) reads it from the `settings.json` the server wrote next to it, so
a job confirmed under version 2 keeps version 2's tools. It never comes from the environment, the project or the agent. The runner of a job is started the same way, without
`-I` (it keeps the environment's settings as before), so it too runs the server's code, and its environment names the
server's `src` first on `PYTHONPATH` (`first_on_path`), for a Python agent it starts without `-I` (the placer).

The guard of an agent's script and the runner of a project tool (`sandbox/guard.py`, `sandbox/ptool.py`) are started by
their path in the server's own `src` (`sandbox/wrappers.settings`) and import no `stc`: they need no `BOOT`.

The agents' own command line is `python ...` (`python ../desk-tools/studio.py`, `python tools/<tool>.py`: the one command
their Bash rule allows), so the agent's process must find a `python` on its `PATH`. A studio started without one could
post no card and run no tool. `python_first` puts the folder of this process's interpreter first on the `PATH` of an
environment (the job runner's, the fast designer's), and `own_python_on_path` does the same for the moment a process is
started with this process's environment (`stc.floorplan.agents.start`, which takes none). The launcher found that way
only starts the interpreter named in its `settings.json`, as before.

Standard library only; `BOOT` is also written into the launchers' text.
"""
from __future__ import annotations

from pathlib import Path

# one line for `-c` (no quote of its own but '): the folder, then the module, are taken off sys.argv before the module runs
BOOT = ("import os, runpy, sys; s = sys.argv.pop(1); m = sys.argv.pop(1); ss = s.split(os.pathsep); "
        "any(os.path.isfile(os.path.join(x, 'stc', '__init__.py')) for x in ss) or sys.exit('REFUSED: the studio code this tool belongs to "
        "is gone (' + s + ' holds no stc); the tool was not run'); "
        "sys.path[0:0] = ss; runpy.run_module(m, run_name='__main__', alter_sys=True)")


def src() -> str:
    """The `src` folders of the code this process runs, joined by `os.pathsep`: the folder that holds the package
    `stc_studio` it imported, then the one that holds `stc` (one folder when it holds both)."""
    import os
    import stc
    import stc_studio
    parts = [str(Path(stc_studio.__file__).resolve().parent.parent), str(Path(stc.__file__).resolve().parent.parent)]
    return os.pathsep.join(dict.fromkeys(parts))


def command(python, module: str, args=(), *, flags=("-I",), src_dir=None) -> list[str]:
    """`<python> <flags> -c BOOT <src> <module> <args>`: as `<python> <flags> -m <module> <args>`, with `src_dir` (by
    default this process's own `src()`) first on `sys.path`."""
    return [str(python), *flags, "-c", BOOT, str(src_dir or src()), module, *[str(a) for a in args]]


def first_on_path(env: dict, src_dir=None) -> dict:
    """`env` with this process's `src()` (or `src_dir`) first on `PYTHONPATH`: for the job runner's environment, so a
    process it starts without `-I` (a Python agent such as the placer, `python -m stc.floorplan.reuse place`) imports the
    same code as the runner."""
    import os
    s = str(src_dir or src()).split(os.pathsep)
    mine = {os.path.normcase(x) for x in s}
    rest = [p for p in (env.get("PYTHONPATH") or "").split(os.pathsep) if p and os.path.normcase(p) not in mine]
    return dict(env, PYTHONPATH=os.pathsep.join(s + rest))


def python_dir() -> str:
    """The folder of this process's interpreter (in a venv on Windows its `Scripts`, else its `bin`)."""
    import sys
    return str(Path(sys.executable).parent)


def python_first(env: dict, folder: str | None = None) -> dict:
    """`env` with the folder of this process's interpreter (or `folder`) first on `PATH`, so `python` in a process
    started with it is the server's own interpreter, whatever the shell that started the server had on its path. An
    entry naming the same folder further back is dropped."""
    import os
    d = folder or python_dir()
    key = next((k for k in env if k.upper() == "PATH"), "PATH")
    rest = [x for x in (env.get(key) or "").split(os.pathsep) if x and os.path.normcase(os.path.normpath(x)) != os.path.normcase(os.path.normpath(d))]
    return dict(env, **{key: os.pathsep.join([d] + rest)})


_PATH_LOCK = __import__("threading").RLock()


class own_python_on_path:
    """`with own_python_on_path(): start(...)`: this process's `PATH` starts with its interpreter's folder while a child
    is started with the process's own environment, and is put back after. One start at a time (a lock)."""

    def __enter__(self):
        import os
        _PATH_LOCK.acquire()
        self.key = next((k for k in os.environ if k.upper() == "PATH"), "PATH")
        self.was = os.environ.get(self.key)
        os.environ[self.key] = python_first({self.key: self.was or ""})[self.key]
        return self

    def __exit__(self, *exc):
        import os
        try:
            if self.was is None:
                os.environ.pop(self.key, None)
            else:
                os.environ[self.key] = self.was
        finally:
            _PATH_LOCK.release()
        return False
