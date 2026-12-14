"""The headless subdivision app call (Iuliia Osintseva's apartment-mix app, decision DV3: called at the pinned commit,
never copied).

The call runs the E9 runner `app_runner/batch-generate.ts` with `tsx` on the app's own `src/` in the local clone. The
runner is our own file since rebuild R5: a byte copy (sha256 `RUNNER_SHA256`) of the old Building Composer clone's
`sources/caadria/experiments/E9_catalogue-closure/scripts/batch-generate.ts` (last changed there in d7f260fb, copied at
the clone's c3ef5892); each run copies it into its run folder first. It needs, all local (no network, no `npm install`,
no `git fetch`):

- the clone of `deps.lock.json` (`external.subdivision_app`; environment override `STC_CLONE_SUBDIVISION_APP`, else
  the machine path of the lock), checked out at the pinned commit;
- `node_modules/` of the app (for `polygon-clipping`);
- `tsx` (`STC_TSX`, else `node_modules/.bin/tsx` of the app, else `tsx` on PATH).

`status()` says what is missing; `run()` raises `AppUnavailable` with that message instead of trying anything else.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from .. import config

RUNNER = Path(__file__).resolve().parent / "app_runner" / "batch-generate.ts"
RUNNER_SHA256 = "206ed410ce555142d895885fe2376c7445eeee0631e1a589b17c231b28bfb64d"


class AppUnavailable(RuntimeError):
    pass


def _lock() -> dict:
    return json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))


def _clone() -> Path | None:
    if os.environ.get("STC_CLONE_SUBDIVISION_APP"):
        return Path(os.environ["STC_CLONE_SUBDIVISION_APP"])
    for p, desc in _lock().get("machine_paths", {}).items():
        if isinstance(desc, str) and "subdivision app clone" in desc:
            return Path(p)
    return None


def _tsx(app: Path) -> Path | None:
    if os.environ.get("STC_TSX"):
        p = Path(os.environ["STC_TSX"])
        return p if p.is_file() else None
    for name in ("tsx.cmd", "tsx"):
        p = app / "node_modules" / ".bin" / name
        if p.is_file():
            return p
    w = shutil.which("tsx")
    return Path(w) if w else None


def status() -> dict:
    """{"ok", "message", "clone", "commit", "pinned", "tsx", "node"} of the local app set-up (nothing is changed)."""
    lk = _lock()["external"]["subdivision_app"]
    pinned = lk["commit"]
    clone = _clone()
    out = {"ok": False, "clone": str(clone) if clone else None, "pinned": pinned, "commit": None, "tsx": None, "node": None}
    if clone is None or not (clone / ".git").exists():
        out["message"] = (f"the subdivision app clone is not on this machine ({clone or 'no path in deps.lock.json'}); "
                          f"set STC_CLONE_SUBDIVISION_APP to a clone of {lk['repo']} at commit {pinned}")
        return out
    r = subprocess.run(["git", "-C", str(clone), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=60)
    out["commit"] = r.stdout.strip() if r.returncode == 0 else None
    if out["commit"] != pinned:
        out["message"] = (f"the subdivision app clone {clone} is at {out['commit']}, not at the pinned commit {pinned} "
                          "(check out the pinned commit; stc does not change the clone)")
        return out
    app = clone / lk["path_in_repo"]
    if not (app / "node_modules" / "polygon-clipping").is_dir():
        out["message"] = f"{app}/node_modules has no polygon-clipping (run `npm ci` in {app} once; stc never installs)"
        return out
    tsx = _tsx(app)
    if tsx is None:
        out["message"] = ("tsx is not installed (looked at STC_TSX, " + str(app / "node_modules" / ".bin") + " and PATH); "
                          "the headless runner needs tsx 4.19.4 (deps: task.json source.tsx); install it once, "
                          "for example in a folder outside the repo, and set STC_TSX")
        return out
    out["tsx"] = str(tsx)
    n = shutil.which("node")
    if n:
        r = subprocess.run([n, "--version"], capture_output=True, text=True, timeout=60)
        out["node"] = r.stdout.strip()
    out["ok"], out["message"] = True, f"subdivision app ready: {clone} at {pinned}, tsx {tsx}, node {out['node']}"
    return out


def run(stub: dict, shares: list, run_dir: str | Path, label: str = "brief", apc: int = 4, corridor: float = 1.5,
        timeout: int = 600) -> Path:
    """Run the headless app on a stub export (`stc.briefs.new.stub_export`) in `run_dir`; returns the path of the
    export it wrote (with its `.meta.json` next to it)."""
    st = status()
    if not st["ok"]:
        raise AppUnavailable(st["message"])
    run_dir = Path(run_dir).resolve()
    run_dir.mkdir(parents=True, exist_ok=True)
    runner = run_dir / "batch-generate.ts"
    shutil.copyfile(RUNNER, runner)
    stub_path = run_dir / "stub.json"
    stub_path.write_text(json.dumps(stub, indent=1), encoding="utf-8")
    out = run_dir / "export.json"
    app_src = Path(st["clone"]) / _lock()["external"]["subdivision_app"]["path_in_repo"] / "src"
    cmd = [st["tsx"], str(runner), "--export", str(stub_path), "--src", str(app_src), "--out", str(out),
           "--shares", ",".join(f"{s:g}" for s in shares), "--apc", str(apc), "--corridor", f"{corridor:g}", "--label", label]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL, cwd=str(run_dir))
    if r.returncode != 0 or not out.is_file():
        raise AppUnavailable(f"the headless app run failed (exit {r.returncode}): {(r.stderr or r.stdout)[-2000:]}")
    return out
