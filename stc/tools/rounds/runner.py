"""A design round of the model trial in one command (H193, T021): briefs, the two queues, the aggregation.

    python tools/rounds/runner.py tools/rounds/round2.json [--only-provider claude|codex] [--dry-run] [--confirm-codex]
                                  [--aggregate-only] [--home <main clone>]

The round definition (JSON, format stc-design-round@1): round name, apartments (id, type, shape id, outline, or a brief
file to copy), models (model, agent of the agent list, label, the apartments it runs on, optionally `variants`), switches
(no_review, archive_lookup, max_checks, tool_timeout_s, timeout_min, stop_five_hour_pct) and the agent list (`agents_file`).

Variants (H198): a model entry may name `variants`, a list of {name, effort, prompt}; each variant is a run of its own per
apartment, in the folder `runs/<apartment>/<model>__<variant>/` (the slot), passed to `stc floorplan design` as
`--effort <effort>` and `--prompt <prompt>` (each only when the variant sets it). A model without variants runs as before
(slot = model, no switch passed), so the definitions of rounds 2 and 3 run unchanged.

1. The briefs (`briefs.py`) into `<home>/scratch/rounds/<round>/briefs/`.
2. Two queues side by side, one per provider (Claude, Codex), each strictly one run after the other, apartment by apartment
   and the models inside, as in round 1 (`scratch/H179/tools/queue.py`). Each run is one call of `stc floorplan design`
   with the worktree's code (PYTHONPATH), the design files of this clone's master (`floorplan-designer/design`),
   `--no-review` and, with the switch off, `--no-archive-lookup`; its folder is
   `<home>/scratch/rounds/<round>/runs/<apartment>/<model>/`. Resumable: a run whose status is done, failed or stopped is
   not repeated; an interrupted one is moved aside (`<model>_aborted<k>`) and run again. A queue stops on a usage or
   credit message (Codex: the credit stop of its rollout) or when the five-hour meter reaches `stop_five_hour_pct`.
   Codex runs need `--confirm-codex` (each one is passed `--confirm`, DP11; the architect's go for every Codex round).
3. The aggregation (`aggregate.py`): results.json, process.json, one PNG per handed-in plan, and the page data over all
   rounds (`<home>/scratch/rounds/page_data.json`).

`--dry-run` prints every command (briefs, runs) and writes nothing. `--home` defaults to the main clone of this repo (the
first worktree of `git worktree list`), so a run from a worktree writes its runs under the main clone's `scratch/`.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]                      # the clone or worktree this runner (and the code it runs) belongs to
SRC = REPO / "src"
sys.path.insert(0, str(SRC))
sys.path.insert(0, str(HERE))
FINAL = ("done", "failed", "stopped")
PROVIDER = {"claude-code": "claude", "codex": "codex"}
DEFAULTS = {"no_review": True, "archive_lookup": False, "max_checks": 5, "tool_timeout_s": 90, "timeout_min": 30,
            "stop_five_hour_pct": 60, "run_timeout_min": 45}


def main_clone() -> Path:
    try:
        out = subprocess.run(["git", "-C", str(REPO), "worktree", "list", "--porcelain"], capture_output=True, text=True, timeout=30).stdout
        first = next(ln[len("worktree "):] for ln in out.splitlines() if ln.startswith("worktree "))
        return Path(first).resolve()
    except Exception:   # noqa: BLE001
        return REPO


def load_round(p) -> dict:
    d = json.loads(Path(p).read_text(encoding="utf-8"))
    if d.get("format") != "stc-design-round@1":
        raise SystemExit(f"{p} is not a round definition (format stc-design-round@1)")
    d["switches"] = dict(DEFAULTS, **(d.get("switches") or {}))
    ids = {a["id"] for a in d["apartments"]}
    for m in d["models"]:
        bad = [a for a in m["apartments"] if a not in ids]
        if bad:
            raise SystemExit(f"model {m['model']} names apartments the round lacks: {bad}")
    d["models"] = expand(d["models"])
    return d


def expand(models: list[dict]) -> list[dict]:
    """The model entries with their variants unfolded (H198): one entry per variant with `slot` (`<model>__<variant>`, the
    run folder's name and the column of the results), `variant`, `effort`, `prompt` and the label with the variant; an
    entry without variants keeps slot = model and sets no switch."""
    out = []
    for m in models:
        vs = m.get("variants") or []
        if not vs:
            out.append(dict(m, slot=m["model"], variant=None, effort=None, prompt=None))
            continue
        names = [v["name"] for v in vs]
        if len(set(names)) != len(names) or any(not n or "/" in n or "\\" in n for n in names):
            raise SystemExit(f"model {m['model']}: variant names must be distinct folder names, got {names}")
        for v in vs:
            if v.get("prompt") not in (None, "standard", "fast"):
                raise SystemExit(f"model {m['model']} variant {v['name']}: prompt must be standard or fast")
            out.append(dict({k: x for k, x in m.items() if k != "variants"}, slot=f"{m['model']}__{v['name']}", variant=v["name"],
                            effort=v.get("effort"), prompt=v.get("prompt"), label=f"{m.get('label', m['model'])} ({v['name']})"))
    return out


def slot(m: dict) -> str:
    return m.get("slot") or m["model"]


def queue(defn: dict, provider: str) -> list[tuple[str, dict]]:
    """(apartment id, model entry) in round order: apartment by apartment, the models inside (round 1's order)."""
    out = []
    for a in defn["apartments"]:
        for m in defn["models"]:
            if PROVIDER.get(m["agent"], m["agent"]) == provider and a["id"] in m["apartments"]:
                out.append((a["id"], m))
    return out


def run_dir(home: Path, rnd: str, apt: str, model: str) -> Path:
    """The run folder; `model` is the slot (the model, or `<model>__<variant>`)."""
    return home / "scratch" / "rounds" / rnd / "runs" / apt / model


def command(defn: dict, home: Path, apt: str, m: dict, out: Path, brief: Path) -> list[str]:
    sw = defn["switches"]
    cmd = [sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", "floorplan", "design", str(brief),
           "--out", str(out), "--agent", m["agent"], "--model", m["model"], "--agents", str(REPO / defn.get("agents_file", "tools/rounds/agents.json")),
           "--max-checks", str(sw["max_checks"]), "--tool-timeout-s", str(sw["tool_timeout_s"]), "--timeout-min", str(sw["timeout_min"])]
    if defn.get("design_dir"):
        cmd += ["--design", str(REPO / defn["design_dir"])]
    if sw["no_review"]:
        cmd.append("--no-review")
    if not sw["archive_lookup"]:
        cmd.append("--no-archive-lookup")
    if m.get("effort"):
        cmd += ["--effort", str(m["effort"])]
    if m.get("prompt"):
        cmd += ["--prompt", str(m["prompt"])]
    if PROVIDER.get(m["agent"]) == "codex":
        cmd.append("--confirm")
    return cmd


def env() -> dict:
    e = dict(os.environ, PYTHONPATH=str(SRC) + (os.pathsep + os.environ["PYTHONPATH"] if os.environ.get("PYTHONPATH") else ""),
             PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
    return e


def _status(out: Path) -> dict | None:
    p = out / "status.json"
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
    except (OSError, json.JSONDecodeError):
        return None


class Log:
    def __init__(self, path: Path | None):
        self.path = path
        self.lock = threading.Lock()

    def __call__(self, prov: str, msg: str) -> None:
        line = f"- {time.strftime('%Y-%m-%d %H:%M:%S')} [{prov}] {msg}\n"
        with self.lock:
            print(line, end="", flush=True)
            if self.path is not None:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                with open(self.path, "a", encoding="utf-8", newline="\n") as fh:
                    fh.write(line)


def stop_reason(out: Path, sw: dict) -> str | None:
    """Why the queue stops after this run: a usage or credit message, or the five-hour meter at the limit."""
    st = _status(out) or {}
    try:
        run = json.loads((out / "run.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        run = {}
    step = (run.get("steps") or {}).get("designer") or {}
    mt = step.get("meters") or {}
    if step.get("stop") or mt.get("rejected") or mt.get("limit_reached") or "usage or credit limit" in str(st.get("error")):
        return f"usage or credit limit: {st.get('error') or step.get('error')}"
    five = mt.get("five_hour_last_pct")
    if five is not None and five >= float(sw["stop_five_hour_pct"]):
        return f"the five-hour meter at {five} % (limit {sw['stop_five_hour_pct']} %)"
    return None


def run_queue(defn: dict, home: Path, provider: str, briefs: dict, log: Log, dry: bool) -> dict:
    sw = defn["switches"]
    rnd = defn["round"]
    done, ran, stopped = [], [], None
    for apt, m in queue(defn, provider):
        s_ = slot(m)
        out = run_dir(home, rnd, apt, s_)
        st = _status(out)
        if st and st.get("state") in FINAL:
            done.append(f"{apt} {s_}")
            continue
        cmd = command(defn, home, apt, m, out, briefs[apt])
        if dry:
            print(" ".join(f'"{c}"' if (" " in c or not c) else c for c in cmd))
            continue
        if stopped:
            continue
        if out.exists():
            k = 1
            while out.with_name(f"{s_}_aborted{k}").exists():
                k += 1
            out.rename(out.with_name(f"{s_}_aborted{k}"))
            log(provider, f"{apt} {s_}: an interrupted run moved aside to {s_}_aborted{k}")
        out.parent.mkdir(parents=True, exist_ok=True)
        log(provider, f"{apt} {s_}: start")
        t0 = time.time()
        try:
            p = subprocess.run(cmd, cwd=str(home), env=env(), capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=float(sw["run_timeout_min"]) * 60, stdin=subprocess.DEVNULL)
            text, code = p.stdout + p.stderr, p.returncode
        except subprocess.TimeoutExpired as e:
            text, code = f"runner time limit: {e}", None
        out.mkdir(parents=True, exist_ok=True)
        with open(out / "round_runner.log", "w", encoding="utf-8", newline="\n") as fh:
            fh.write(" ".join(cmd) + "\n\n" + (text or ""))
        st = _status(out) or {}
        s = st.get("summary") or {}
        ran.append(f"{apt} {s_}")
        log(provider, f"{apt} {s_}: {st.get('state')} exit={code} valid={s.get('valid')} furniture={s.get('furniture_score')} "
                      f"min={round((time.time() - t0) / 60, 1)} error={st.get('error')}")
        if st.get("state") not in FINAL:
            stopped = f"the run {apt} {s_} gave no final status (exit {code})"
        else:
            stopped = stop_reason(out, sw)
        if stopped:
            log(provider, "QUEUE STOPPED: " + stopped)
    left = [f"{a} {slot(m)}" for a, m in queue(defn, provider) if (_status(run_dir(home, rnd, a, slot(m))) or {}).get("state") not in FINAL]
    return {"provider": provider, "done_before": done, "ran": ran, "stopped": stopped, "left": left}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("round", help="the round definition (JSON)")
    ap.add_argument("--only-provider", choices=("claude", "codex"))
    ap.add_argument("--dry-run", action="store_true", help="print every command, run and write nothing")
    ap.add_argument("--confirm-codex", action="store_true", help="run the Codex queue (each Codex run needs the architect's go, DP11)")
    ap.add_argument("--aggregate-only", action="store_true", help="only the aggregation of the runs there are")
    ap.add_argument("--no-aggregate", action="store_true")
    ap.add_argument("--home", help="the clone whose scratch/ holds the round (default: the main clone)")
    a = ap.parse_args(argv)
    defn = load_round(a.round)
    home = Path(a.home).resolve() if a.home else main_clone()
    rdir = home / "scratch" / "rounds" / defn["round"]
    import briefs as BR
    provs = [a.only_provider] if a.only_provider else ["claude", "codex"]
    if a.dry_run:
        print(f"# round {defn['round']}: home {home}, code {SRC}; every run below with PYTHONPATH={SRC}, cwd {home}, stdin closed")
        for b in BR.plan(defn, home, rdir / "briefs"):
            print(f"# brief {b['id']}: {'kept' if b['exists'] else b['route']} {b['source']} -> {b['brief']}")
        bp = {x["id"]: Path(x["brief"]) for x in BR.plan(defn, home, rdir / "briefs")}
        for prov in provs:
            q = queue(defn, prov)
            print(f"# {prov} queue: {len(q)} runs" + (" (needs --confirm-codex)" if prov == "codex" else ""))
            run_queue(defn, home, prov, bp, Log(None), dry=True)
        print(f"# then: python {HERE / 'aggregate.py'} {Path(a.round).resolve()} --home {home}")
        return 0
    log = Log(rdir / "round.log")
    if not a.aggregate_only:
        if "codex" in provs and not a.confirm_codex:
            if a.only_provider == "codex":
                raise SystemExit("the Codex queue needs --confirm-codex (the architect's go for every Codex run, DP11)")
            provs = [p for p in provs if p != "codex"]
            log("round", "the Codex queue is left out (no --confirm-codex)")
        bp = BR.build(defn, home, rdir / "briefs", log=lambda s: log("briefs", s))
        res = {}
        threads = [threading.Thread(target=lambda p=p: res.__setitem__(p, run_queue(defn, home, p, bp, log, dry=False))) for p in provs]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        state = rdir / "queues.json"
        old = json.loads(state.read_text(encoding="utf-8")) if state.is_file() else {}
        old.update(res)
        with open(state, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(old, indent=1, ensure_ascii=False) + "\n")
        for p, r in res.items():
            log(p, f"queue end; ran {len(r['ran'])}, stopped: {r['stopped']}; left: {r['left']}")
    if not a.no_aggregate:
        import aggregate as AGG
        AGG.aggregate(defn, home, log=lambda s: log("aggregate", s))
    return 0


if __name__ == "__main__":
    sys.exit(main())
