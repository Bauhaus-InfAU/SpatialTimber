"""One process that runs a project tool on a batch of designs (STEP2.md section 5.3):

    <python> -I -X utf8 <this file> <tool.py> <batch.json> <answer.json>

`batch.json`: `{"items": [{"key", "brief", "plan", "line": {title, numbers}}], "limit_s": 5}`. The tool's static check
(`static.tool_problems`) first; then the batch is read, the answer file opened, the modules a script may import loaded,
the tool compiled and the guard's audit hook installed with no folder to write in and nothing of the project to read
(`guard.install`): the tool reads no file, it gets each design's brief, plan and line as dicts. Then
`measure(brief, plan, line)` runs once per item; the answer `{"format", "ok", "problems", "items": [{key, value, error,
refused, wall_s, over_time}]}` is written into the file opened before the hook. A value that is not JSON is an error.
Started by the studio's checks (`toolbox.py`) and by the job's wrapper `tools/ptool.py`, through `launch.py`.
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
FORMAT = "stc-studio-ptool-answer@1"


def _load(name, file):
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) != 3:
        print("usage: ptool.py <tool.py> <batch.json> <answer.json>", file=sys.stderr)
        return 2
    tool, batch_f, answer_f = argv
    guard = _load("_stc_script_guard", "guard.py")
    static = sys.modules.get("_stc_script_static") or _load("_stc_script_static", "static.py")
    with open(tool, "rb") as fh:
        src = fh.read().decode("utf-8", errors="replace")
    with open(batch_f, "rb") as fh:
        batch = json.loads(fh.read().decode("utf-8"))
    out = open(answer_f, "w", encoding="utf-8")
    probs = static.tool_problems(src)
    if probs:
        json.dump({"format": FORMAT, "ok": False, "problems": probs, "items": []}, out, indent=1)
        out.close()
        return 3
    guard.preload(list(static.ALLOWED) + list(guard.GUARD_MODULES))
    code = compile(src, tool, "exec", dont_inherit=True)
    items = list(batch.get("items") or [])
    limit = float(batch.get("limit_s") or 5.0)
    os.environ.pop("__PYVENV_LAUNCHER__", None)
    count = guard.install(None, [tool, sys.prefix, sys.base_prefix, sys.exec_prefix, HERE], code, os.dup(2))
    import builtins
    g = {"__name__": "stc_project_tool", "__file__": tool, "__builtins__": builtins}
    answers, problems = [], []
    try:
        exec(code, g)
        fn = g.get("measure")
        if not callable(fn):
            problems.append("the tool defines no function measure(brief, plan, line)")
    except BaseException as e:   # noqa: BLE001
        fn = None
        problems.append(f"the tool failed when loaded: {type(e).__name__}: {e}")
    for it in items if fn else []:
        before = count()
        t0 = time.perf_counter()
        rec = {"key": it.get("key"), "value": None, "error": None, "refused": False}
        try:
            v = fn(it.get("brief"), it.get("plan"), it.get("line") or {})
            rec["value"] = json.loads(json.dumps(v, allow_nan=False))
        except BaseException as e:   # noqa: BLE001
            rec["error"] = f"{type(e).__name__}: {e}"[:600]
        rec["wall_s"] = round(time.perf_counter() - t0, 4)
        rec["over_time"] = rec["wall_s"] > limit
        rec["refused"] = count() > before
        answers.append(rec)
    json.dump({"format": FORMAT, "ok": not problems, "problems": problems, "items": answers, "refused": count()}, out, indent=1)
    out.close()
    return 0 if not problems else 1


if __name__ == "__main__":
    code_ = main()
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:   # noqa: BLE001
        pass
    os._exit(code_)
