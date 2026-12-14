"""The batch of new interiors for the archive refill (T021, decision IN44, handover H201).

    python tools/refill/batch.py run    [--pairs N] [--runs N] [--types 1r,2r] [--only r0001-1r,...] [--workers 2] [--model sonnet]
                                        [--prompt fast] [--effort low] [--effort-retry medium] [--effort-hard medium] [--skip-impossible]
                                        [--furniture-set <set>] [--to-design <list>] [--unfit <list>] [--kept-floors <counts>] [--target 2] [--retries 1]
                                        [--shapes <catalogue shapes.json>] [--briefs <folder>]
                                        [--dry-run] [--home <main clone>]
    python tools/refill/batch.py status [--target 2] [--workers 2] [--home <main clone>]
    python tools/refill/batch.py stop   [--home <main clone>]

A tool of its own, not a mode of `tools/rounds/runner.py`: a round is a fixed table of apartments times models, run
once; the refill is a work list of pairs that shrinks as interiors are staged, with a second interior that must differ
from the first, a retry, parallel workers and a status. It reuses the round runner's pieces (the brief's studio route,
the command of `stc floorplan design`, the usage stop) and `stc.archive.refill` (judge, stage, work list, resume).

The furniture set (H207): `--furniture-set`, default the set in force (`stc.floorplan.tools.FURNITURE_SET`); the design
runs, the judge and every record (`furniture_set`, `ruleset`) use it. The work list is the list of that set
(`<home>/scratch/archive_refill/to_design.<set>.json`, made by scratch/H207/make_list.py) when it exists, else H200's
(`--to-design` names another); a list that names another set is refused (H200's names none and is taken, with a note). New set, new attempts: a pair's misses count
against `--retries` only under the set they were made under (`stc.archive.refill.next_run`), so pairs left open under
pinned are tried again. The unfit list of the set (`<stage>/unfit_shapes.json`, H206) names the hard pairs (their first
run takes `--effort-hard`, IN45) and, with `--skip-impossible`, the pairs proven impossible on the designed variant.

H200's work list: `<home>/scratch/H200/to_design.json` (H174's 323 pairs of outline and apartment type within the 80 % cut,
with the complying interiors after H200's cures), most frequent first, filtered by `--types`, cut by `--pairs`; a pair
needs `target` minus its count new interiors (H242: the count is the largest set of its accepted interiors that differ
from each other, `stc.archive.refill.count_distinct`; the count before, once per drawing, is `count_by_drawing`). Each pair is designed on its most frequent facade and entrance variant (the
H174 shape with the most apartments; recorded in `briefs/<pair>.variant.json`; H214, IN53, IN55: with the counts on the
remaining floors, `--kept-floors` or the file the list's head names in `kept_floors`, made by `tools/refill/kept_floors.py`,
the variant with the most apartments on the floors that remain when the divisions with a proven-impossible arrangement are
discarded, never a proven-impossible one, `Batch.design_variant`; a row with `in_80` false or `left_out` is left out). Its brief: the archive's shape record
when the archive holds that shape, else the studio route of the rounds (`tools/rounds/briefs.from_export`, the app export
of an H174 building that holds the shape).

A run: `stc floorplan design` with this clone's code and master design files, `--no-review --no-archive-lookup
--max-checks 5`, the model, `--prompt` and `--effort` of the command line. A pair with no accepted interior gets
`--mode new`; a pair with one gets `--mode alternative --existing <each accepted interior the count keeps>` (the strategy
`alternative-new-idea`: a different organising idea). H243: every accepted interior is shown alike, one of each set that
does not differ (the count's `kept`): the pair's own staged runs as `E<k>` (their result layout), an archive interior as
`A<j>` and a designed one staged outside the pair's runs as `D<j>`, each its stored plan placed on the brief as the reuse
search places it (`Batch.shown_of`, `Batch.placed_on`). The dry run names the mode and what is shown per pair. The batch then judges the plan with the tools: at the target
(valid, every furnished room complete, no covered criterion line not met) and different from every accepted interior of
the pair (H242: the archive's with their plans from the list's `interior_plans`, the cured and every staged designed one;
cell agreement of the room types as the check reads them below 0.85, not the same drawing: `stc.archive.refill.differs_key`,
H241) it is staged under
`<stage>/designed/<shape id>/<hash>/`; else the run is copied to `<stage>/not_complying/<pair>/<run>/` with its failed
lines and the interior is tried once more (`--retries`), then the pair is left open and listed.

Resumable: a relaunch skips covered pairs and judged runs (`refill.json` in the run folder); an interrupted run folder is
moved aside (`<run>_aborted<k>`). `stop` writes `<stage>/STOP`: the workers end after their running runs. A usage or
rate limit (the round runner's `stop_reason`) stops the batch and is logged as such. One log line per run in
`<stage>/batch.log`, one record per run in `<stage>/runs.jsonl`.
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
SRC = REPO / "src"
sys.path.insert(0, str(SRC))
sys.path.insert(0, str(REPO / "tools" / "rounds"))

from stc.archive import refill as RF          # noqa: E402

EFFORTS = ("low", "medium", "high", "xhigh", "max")
SWITCHES = {"max_checks": 5, "tool_timeout_s": 90, "timeout_min": 30, "run_timeout_min": 45, "stop_five_hour_pct": 60}


def main_clone() -> Path:
    try:
        out = subprocess.run(["git", "-C", str(REPO), "worktree", "list", "--porcelain"], capture_output=True, text=True, timeout=30).stdout
        return Path(next(ln[len("worktree "):] for ln in out.splitlines() if ln.startswith("worktree "))).resolve()
    except Exception:   # noqa: BLE001
        return REPO


def code_commit() -> str:
    try:
        h = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--short=8", "HEAD"], capture_output=True, text=True, timeout=30).stdout.strip()
        dirty = subprocess.run(["git", "-C", str(REPO), "status", "--porcelain", "--", "src", "floorplan-designer"],
                               capture_output=True, text=True, timeout=60).stdout.strip()
        return h + ("+uncommitted" if dirty else "")
    except Exception:   # noqa: BLE001
        return "unknown"


class Batch:
    def __init__(self, home: Path, args):
        self.home = home
        self.a = args
        self.stage = home / "scratch" / "archive_refill"
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.stop_why = None
        self.runs_started = 0
        # H234: the catalogue of arrangements (`--shapes`, a study's shapes.json, tools/study/shape_study.py); default the
        # shape study H174. With a catalogue given, a staged interior whose arrangement the catalogue does not hold counts for
        # the pair its provenance names, and a brief is written from the catalogue's derived record (`setups/` beside it).
        shp = getattr(args, "shapes", None)
        self.catalogue_given = bool(shp)
        self.shapes_file = Path(shp).resolve() if shp else home / "scratch" / "H174" / "shapes.json"
        shapes = json.loads(self.shapes_file.read_text(encoding="utf-8"))["shapes"]
        self.by_pair = RF.variants_by_pair(shapes)
        self.shape_pair = {s["shape_id"]: f"{s['outline_key']}|{s['type']}" for s in shapes}
        self._records = None
        # H234: the folder of the briefs (`--briefs`); default `<stage>/briefs`
        bd = getattr(args, "briefs", None)
        self.briefs_dir = Path(bd).resolve() if bd else self.stage / "briefs"
        from stc.floorplan import tools as T
        self.fset = T.furniture_set_in_use(getattr(args, "furniture_set", None))     # H207: the set of the runs, the judge and the records
        td = getattr(args, "to_design", None)
        self.to_design = Path(td).resolve() if td else RF.to_design_of(home, self.fset)
        lset = json.loads(self.to_design.read_text(encoding="utf-8")).get("furniture_set")
        self.list_note = None if lset else f"the work list {self.to_design.name} names no furniture set (H200's, counted under {RF.LEGACY_SET})"
        if lset and lset != self.fset:
            raise SystemExit(f"the work list {self.to_design} was counted under the furniture set {lset!r}, the batch runs under {self.fset!r}: "
                             f"make the list of {self.fset!r} (scratch/H207/make_list.py) or name the set with --furniture-set")
        self.pairs = RF.load_pairs(self.to_design)
        uf = getattr(args, "unfit", None)
        uf = Path(uf) if uf else self.stage / "unfit_shapes.json"
        self.unfit_file = uf
        self.unfit_raw = json.loads(uf.read_text(encoding="utf-8")) if uf.is_file() else None
        self.unfit = RF.unfit_of(self.unfit_raw, self.fset)
        # H214 (IN53, IN55): the counts on the remaining floors (tools/refill/kept_floors.py): `--kept-floors`, else the file
        # the list's head names (`kept_floors`, relative to the home); without either the arrangement is chosen over all floors
        kf = getattr(args, "kept_floors", None)
        head = json.loads(self.to_design.read_text(encoding="utf-8"))
        if not kf and head.get("kept_floors"):
            kf = home / head["kept_floors"]
            if not Path(kf).is_file():
                raise SystemExit(f"the work list {self.to_design} names the counts on the remaining floors {kf}, which do not exist")
        self.kept_file = Path(kf) if kf else None
        self.kept = json.loads(self.kept_file.read_text(encoding="utf-8"))["shapes"] if self.kept_file else None
        # H242: the plans of the list's accepted archive interiors (`interior_plans` in the list's head, relative to the home;
        # {format, interiors: {hash: {plan (the outline key's frame), cured, ...}}}): the count of a pair and the comparison of a
        # new interior read them. Without it an archive interior has no plan: it counts as different from every other and a new
        # interior is compared with it by its hash only (named `not_comparable` in the run's record).
        ipf = head.get("interior_plans")
        self.interior_plans_file = home / ipf if ipf else None
        if self.interior_plans_file is not None and not self.interior_plans_file.is_file():
            raise SystemExit(f"the work list {self.to_design} names the plans of its interiors {self.interior_plans_file}, which do not exist")
        self.interior_plans = json.loads(self.interior_plans_file.read_text(encoding="utf-8"))["interiors"] if self.interior_plans_file else {}
        self._labels = {}
        self._folder_plans = {}
        self.impossible_ids = set()
        if self.kept_file:
            self.impossible_ids |= set(json.loads(self.kept_file.read_text(encoding="utf-8")).get("impossible_shape_ids") or [])
        for r in self.unfit["impossible"].values():
            self.impossible_ids |= set(r.get("shape_ids") or [])
        self._files = None
        self._ruleset = None
        self.commit = code_commit()

    # ---- bookkeeping
    def log(self, msg: str) -> None:
        line = f"- {time.strftime('%Y-%m-%d %H:%M:%S')} {msg}\n"
        with self.lock:
            print(line, end="", flush=True)
            if not getattr(self.a, "dry_run", False):
                self.stage.mkdir(parents=True, exist_ok=True)
                with open(self.stage / "batch.log", "a", encoding="utf-8", newline="\n") as fh:
                    fh.write(line)

    def record(self, rec: dict) -> None:
        with self.lock:
            with open(self.stage / "runs.jsonl", "a", encoding="utf-8", newline="\n") as fh:
                fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def files(self):
        if self._files is None:
            from stc.floorplan import designfiles as DF
            self._files = DF.load(DF.master_dir())
        return self._files

    def ruleset_id(self) -> str:
        """The rule set id the batch judges by: the master criteria under the furniture set of the batch."""
        if self._ruleset is None:
            from stc.floorplan import tools as T
            self._ruleset = T.effective_ruleset(self.files(), furniture_set=self.fset)["ruleset"]
        return self._ruleset

    def designed(self) -> dict:
        return RF.designed_by_pair(self.stage / "designed", self.shape_pair, provenance=self.catalogue_given)

    def designed_folders(self) -> dict:
        return RF.designed_folders_by_pair(self.stage / "designed", self.shape_pair, provenance=self.catalogue_given)

    # ---- the count of a pair (H242)
    def members(self, p: dict, folders: list | None = None) -> list[tuple[str, dict | None, str]]:
        """The accepted interiors of a pair in the order of preference of the count (`RF.COUNT_RULE`): [(hash, plan in the
        outline key's frame or None, source)]: the list's complying archive interiors (`complying_ids`, their plans from
        `interior_plans`), the cured ones after the others, then the staged designed interiors of the pair (any arrangement,
        `designed_folders`), in run order."""
        ids = list(p.get("complying_ids") or [])
        ip = self.interior_plans
        cured = lambda h: bool((ip.get(h) or {}).get("cured"))     # noqa: E731
        out = [(h, (ip.get(h) or {}).get("plan"), "archive cured" if cured(h) else "archive")
               for h in [h for h in ids if not cured(h)] + [h for h in ids if cured(h)]]
        # a list that gives a number without the ids (H200's): the unnamed interiors count, not comparable
        now = p["complying_now_by_drawing"] if p.get("complying_now_by_drawing") is not None else p.get("complying_now")
        out += [(f"unnamed-archive-interior-{i + 1}", None, "archive unnamed") for i in range(max(0, int(now or 0) - len(set(ids))))]
        if folders is None:
            folders = self.designed_folders().get(p["pair"], [])
        rows = []
        for d in folders:
            k = str(d)
            if k not in self._folder_plans:
                pv = json.loads((d / "provenance.json").read_text(encoding="utf-8"))
                pl = json.loads((d / "plan.json").read_text(encoding="utf-8")).get("plan")      # no plan: not comparable
                self._folder_plans[k] = (str(pv.get("run") or ""),
                                         {x: pl[x] for x in ("grid", "legend", "doors", "open", "walls") if pl.get(x) is not None} if isinstance(pl, dict) and pl.get("grid") else None)
            rows.append((self._folder_plans[k][0], d.name, self._folder_plans[k][1]))
        out += [(h, pl, "designed") for _r, h, pl in sorted(rows, key=lambda x: (x[0], x[1]))]
        return out

    def count(self, p: dict, folders: list | None = None) -> dict:
        """`RF.count_distinct` of the pair's accepted interiors (`members`), with `members` beside it."""
        ms = self.members(p, folders)
        c = RF.count_distinct(p["outline_key"], [(h, pl) for h, pl, _s in ms], self._labels)
        c["members"] = [{"id": h, "source": s} for h, _pl, s in ms]
        return c

    def slots(self, p: dict, c: dict, pair_dir: Path) -> tuple[int, set]:
        """(need_total, uncounted) for `RF.next_run` under the H242 count `c`: the staged attempts of the pair's runs that
        `c` leaves out as repeats are `uncounted` (read as not distinct); the interiors the runs must stage in all are the
        ones they staged that count plus the ones still missing."""
        att = RF.attempts_of(pair_dir)
        runs = {RF.staged_hash(r) for rs in att.values() for r in rs if r["outcome"] == "staged"}
        kept = set(c["kept"])
        ids = {m["id"] for m in c["members"]}
        uncounted = (runs & ids) - kept
        return int(self.a.target) - (c["count"] - len(runs & kept)), uncounted

    def records(self) -> dict:
        """{shape id: derived shape record} of the catalogue's `setups/*.json` (a study's output, H223); {} without them."""
        if self._records is None:
            self._records = {}
            sd = self.shapes_file.parent / "setups"
            if self.catalogue_given and sd.is_dir():
                for f in sorted(sd.glob("*.json")):
                    for s in json.loads(f.read_text(encoding="utf-8")).get("shapes") or []:
                        self._records.setdefault(s["shape_id"], s)
        return self._records

    def is_hard(self, p: dict) -> bool:
        """The pair is listed as hard (not proven unfit) in the unfit list of the batch's furniture set (H206, IN45)."""
        return p["pair"] in self.unfit["hard"]

    def proven_unfit(self, p: dict) -> dict | None:
        """The unfit list's row when it proves the pair impossible on the variant the batch designs it on (the proof holds
        for the row's `shape_ids` only), else None."""
        r = self.unfit["impossible"].get(p["pair"])
        if r is None:
            return None
        return r if self.design_variant(p)["shape_id"] in (r.get("shape_ids") or []) else None

    # ---- the arrangement and the brief of a pair
    def design_variant(self, p: dict) -> dict:
        """The arrangement the batch designs the pair on (no file written): {shape_id, variant (`RF.chosen_variant` or
        the brief's own record), brief, meta (the brief's paths), why}. The rule (H214, IN53): the most frequent arrangement
        on the remaining floors, never a proven-impossible one (`RF.chosen_variant` with the counts of `self.kept`). A brief
        already written for the pair (`briefs/<slug>.brief.json`) is used when it is on that arrangement, and also when the
        pair has a staged interior on the brief's arrangement (its further interiors are alternatives to those; nothing
        is redone); otherwise the brief of the new arrangement is `briefs/<slug>.<shape id[:12]>.brief.json`."""
        slug = RF.pair_slug(p)
        v = RF.chosen_variant(p, self.by_pair, self.kept, self.impossible_ids)
        bdir = self.briefs_dir
        bp0, vp0 = bdir / f"{slug}.brief.json", bdir / f"{slug}.variant.json"
        if vp0.is_file():
            old = json.loads(vp0.read_text(encoding="utf-8"))
            if old.get("shape_id") == v["shape_id"]:
                return {"shape_id": v["shape_id"], "variant": v, "brief": bp0, "meta": vp0, "why": "the pair's brief is on this arrangement"}
            if old.get("shape_id") in self.designed_shapes():
                return {"shape_id": old["shape_id"], "variant": old, "brief": bp0, "meta": vp0,
                        "why": f"keeps the arrangement of its staged interiors (on the remaining floors the most frequent is {v['shape_id'][:12]})"}
            tag = v["shape_id"][:12]
            return {"shape_id": v["shape_id"], "variant": v, "brief": bdir / f"{slug}.{tag}.brief.json", "meta": bdir / f"{slug}.{tag}.variant.json",
                    "why": f"a new arrangement ({v.get('basis')}; the pair's earlier brief is on {old.get('shape_id', '')[:12]})"}
        return {"shape_id": v["shape_id"], "variant": v, "brief": bp0, "meta": vp0, "why": f"most frequent arrangement ({v.get('basis')})"}

    def designed_shapes(self) -> set:
        """The shape ids with a staged designed interior (`<stage>/designed/<shape id>/`)."""
        return set(RF.staged(self.stage / "designed"))

    def brief(self, p: dict) -> tuple[Path, dict]:
        slug = RF.pair_slug(p)
        dv = self.design_variant(p)
        bp, vp = dv["brief"], dv["meta"]
        if bp.is_file() and vp.is_file():
            return bp, json.loads(vp.read_text(encoding="utf-8"))
        from stc.floorplan import brief as B
        v = dv["variant"]
        sid = v["shape_id"]
        if sid in self.records():       # H234: a catalogue with derived records: the brief of the record (as the study screens it)
            from stc.floorplan import compliance as CO
            b, route = CO.brief_of_record(self.records()[sid], slug), f"derived record of {self.shapes_file.parent.name} (compliance.brief_of_record)"
        elif (self.home / "archive" / "shapes" / sid[:2] / f"{sid}.json").is_file():
            b, route = B.from_archive(sid, str(self.home), record=slug), "archive shape record"
        else:
            import briefs as BR
            err = None
            for depth in v.get("depths") or []:
                try:
                    b, where = BR.from_export(sid, self.home, float(depth), slug)
                    route = f"studio route: {where}"
                    break
                except RuntimeError as e:
                    err = e
            else:
                raise RuntimeError(f"no brief for {slug}: {err}")
        if b.get("apartment_type") != p["type"]:
            raise RuntimeError(f"the brief of {slug} has the type {b.get('apartment_type')!r}, the pair {p['type']!r}")
        rows = b["outline"]["rows"]
        RF.to_key_frame({"grid": ["a" * len(r) if set(r) == {"."} else "".join("a" if c == "." else "#" for c in r) for r in rows],
                         "legend": {"a": "Living room"}, "doors": []}, p["outline_key"])     # raises when the frames do not match
        meta = dict(v, pair=p["pair"], rank=p["rank"], type=p["type"], outline_key=p["outline_key"], occurrences=p["occurrences"],
                    complying_now=p["complying_now"], route=route, written=datetime.datetime.now().isoformat(timespec="seconds"))
        if p.get("occurrences_kept") is not None:
            meta.update(occurrences_kept=p["occurrences_kept"], kept_floors=str(self.kept_file) if self.kept_file else None, why=dv["why"])
        bp.parent.mkdir(parents=True, exist_ok=True)
        with open(bp, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(b, indent=1, ensure_ascii=False) + "\n")
        with open(vp, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")
        self.log(f"brief {slug}: {route}; variant {sid[:12]} ({v['n_apartments']} of the pair's apartments, share {v['share']}, {v['n_variants']} variants"
                 + (f"; {v['n_apartments_kept']} on the remaining floors, {dv['why']}" if v.get("basis") == "remaining floors" else "") + ")")
        return bp, meta

    # ---- one run
    def effort_of(self, attempt: int, hard: bool = False):
        """The thinking effort of attempt `attempt` of an interior (counted under the batch's furniture set, `next_run`'s
        `n`): `--effort`, and `--effort-retry` from the second attempt on when it is given (H202: low first, medium after a
        miss). On a hard pair (`is_hard`) `--effort-hard` when it is given, from the first attempt on (IN45); a retry there
        takes the higher of `--effort-retry` and `--effort-hard`."""
        cands = [self.a.effort]
        if hard and getattr(self.a, "effort_hard", None):
            cands = [self.a.effort_hard]
        if attempt > 1 and getattr(self.a, "effort_retry", None):
            cands.append(self.a.effort_retry)
        cands = [c for c in cands if c]
        return max(cands, key=lambda e: EFFORTS.index(e) if e in EFFORTS else -1) if cands else None

    def command(self, brief_path: Path, out: Path, existing: list[Path], effort=None) -> list[str]:
        sw = SWITCHES
        cmd = [sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", "floorplan", "design", str(brief_path),
               "--out", str(out), "--agent", "claude-code", "--model", self.a.model, "--agents", str(REPO / "tools" / "rounds" / "agents.json"),
               "--max-checks", str(sw["max_checks"]), "--tool-timeout-s", str(sw["tool_timeout_s"]), "--timeout-min", str(sw["timeout_min"]),
               "--no-review", "--no-archive-lookup", "--prompt", self.a.prompt]
        if getattr(self, "fset", None):
            cmd += ["--furniture-set", self.fset]
        if effort:
            cmd += ["--effort", effort]
        if existing:
            cmd += ["--mode", "alternative"]
            for e in existing:
                cmd += ["--existing", str(e)]
        return cmd

    def _staged_runs(self, pair_dir: Path, before: int, uncounted=()) -> list[tuple[int, str | None, dict]]:
        """[(k, hash, attempt record)] of the pair's runs that staged an interior before interior `before` and count for the
        pair (H242: not those in `uncounted`)."""
        att = RF.counted_attempts(RF.attempts_of(pair_dir), uncounted)
        return [(k, RF.staged_hash(r), r) for k in sorted(x for x in att if x < before) for r in att[k] if r["outcome"] == "staged"]

    def existing_of(self, pair_dir: Path, before: int, uncounted=()) -> list[Path]:
        """The pair's interiors staged before interior `before`, as layout files for --existing (copied as
        E<k>.layout.json, variant E<k>); H242: not those that repeat an accepted interior of the pair (`uncounted`)."""
        out = []
        for k, _h, r in self._staged_runs(pair_dir, before, uncounted):
            lay = json.loads((pair_dir / r["run"] / "result" / f"{r['variant']}.layout.json").read_text(encoding="utf-8"))
            e = pair_dir / f"E{k}.layout.json"
            with open(e, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(json.dumps(dict(lay, variant=f"E{k}"), indent=1, ensure_ascii=False) + "\n")
            out.append(e)
        return out

    # ---- what the designer of a further interior is shown (H243)
    @staticmethod
    def placed_on(brief: dict, key_plan: dict, outline_key: str) -> dict:
        """An accepted interior's plan in the outline key's frame placed on the pair's brief as the reuse search places it and
        as H242 checked it (`reuse.place_on`, under `id` first, then the mirrors; the first whose squares are the brief's and
        whose judged room types equal the stored plan's): {plan (the brief's frame), mirror, entrance}. Raises ValueError when
        no placement fits."""
        from stc.floorplan import reuse as RU
        t = RU.target_of(brief)
        if t.get("shape") is None:
            raise ValueError("the brief gives the reuse search no target")
        cells = set(map(tuple, t["cells"]))
        for q in ("id", "mx", "my", "mxy"):
            try:
                pp = RU.place_on(t, key_plan, q, None)
            except Exception:   # noqa: BLE001
                continue
            g = pp["plan"]["grid"]
            if len(g) != t["H"] or {(x, len(g) - 1 - r) for r, row in enumerate(g) for x, ch in enumerate(row) if ch != "#"} != cells:
                continue
            try:
                back = RF.to_key_frame(pp["plan"], outline_key)[0]
            except ValueError:
                continue
            if RF.agreement_key(outline_key, back, key_plan) < 1.0:
                continue
            return {"plan": pp["plan"], "mirror": q, "entrance": pp["entrance"]}
        raise ValueError("no placement on the brief's arrangement reads the stored plan's room types")

    def shown_of(self, p: dict, c: dict, pair_dir: Path, before: int, uncounted=(), brief: dict | None = None, write: bool = True,
                 brief_path: Path | None = None) -> dict:
        """What the designer of interior `before` of a pair is shown to differ from (H243): one of each set of the pair's
        accepted interiors that do not differ from each other, the ones the count keeps (`c["kept"]`, `count_distinct`), each
        in the form a staged one has (a layout file for --existing, the brief's frame). The pair's own staged runs as before
        (E<k>, the run's result layout); an accepted interior of the archive (cured included) as `A<j>`, a designed interior
        staged outside the pair's runs as `D<j>`, each its stored plan placed on the brief (`placed_on`), with no concept (it
        has none). Returns {files [paths, in the order shown], shown [{name, id, source, how}], not_shown [{id, source, why}]};
        `write` False (the dry run) writes no file (files empty); without `brief` the brief is read from `brief_path` when a
        placement needs it, and without either (or when it cannot be read) the placement is named as pending."""
        pending = "placed on the brief when it is written"
        if brief is None and brief_path is not None and Path(brief_path).is_file():
            def _load():
                from stc.floorplan import brief as B
                try:
                    return B.load(brief_path)
                except B.BriefError as e:
                    return f"not placed yet: the brief cannot be read ({e})"
        else:
            _load = None
        src = {m["id"]: m["source"] for m in c["members"]}
        plans = {h: pl for h, pl, _s in self.members(p)}
        staged = {h: (k, r) for k, h, r in self._staged_runs(pair_dir, before, uncounted)}
        e_files = {}
        if write:
            for e in self.existing_of(pair_dir, before, uncounted):
                e_files[e.name.split(".")[0]] = e
        files, shown, not_shown = [], [], []
        na = nd = 0
        for h in c["kept"]:
            s = src.get(h, "")
            if h in staged:
                k, r = staged[h]
                name = f"E{k}"
                shown.append({"name": name, "id": h, "source": "designed (this pair's runs)", "how": f"the result layout of {r['run']}"})
                if write:
                    files.append(e_files[name])
                continue
            pl = plans.get(h)
            if pl is None:
                not_shown.append({"id": h, "source": s, "why": "no plan (not comparable)"})
                continue
            if s.startswith("archive"):
                na += 1
                name = f"A{na}"
            elif s == "designed":
                nd += 1
                name = f"D{nd}"
            else:
                not_shown.append({"id": h, "source": s, "why": f"an unknown source {s!r}"})
                continue
            if brief is None and _load is not None:
                brief, _load = _load(), None
                if isinstance(brief, str):
                    pending, brief = brief, None
            if brief is None:
                shown.append({"name": name, "id": h, "source": s, "how": pending})
                continue
            try:
                pp = self.placed_on(brief, pl, p["outline_key"])
            except ValueError as e:
                not_shown.append({"id": h, "source": s, "why": str(e)})
                if s.startswith("archive"):
                    na -= 1
                else:
                    nd -= 1
                continue
            shown.append({"name": name, "id": h, "source": s,
                          "how": f"its stored plan placed on the brief under {pp['mirror']}, entrance {pp['entrance']['how']}"})
            if write:
                f = pair_dir / f"{name}.layout.json"
                f.parent.mkdir(parents=True, exist_ok=True)
                with open(f, "w", encoding="utf-8", newline="\n") as fh:
                    fh.write(json.dumps(dict({"shape_id": brief.get("id"), "variant": name, "concept": None}, **pp["plan"]),
                                        indent=1, ensure_ascii=False) + "\n")
                files.append(f)
        for h, (k, r) in staged.items():        # a staged run the count does not know (as before H243: shown)
            if h not in c["kept"]:
                shown.append({"name": f"E{k}", "id": h, "source": "designed (this pair's runs, not among the counted members)",
                              "how": f"the result layout of {r['run']}"})
                if write:
                    files.append(e_files[f"E{k}"])
        return {"files": files, "shown": shown, "not_shown": not_shown}

    def take_run(self) -> bool:
        with self.lock:
            if self.stop_event.is_set():
                return False
            if (self.stage / "STOP").exists():
                self.stop_why = self.stop_why or "the stop file"
                self.stop_event.set()
                return False
            if self.a.runs is not None and self.runs_started >= self.a.runs:
                return False
            self.runs_started += 1
            return True

    def do_pair(self, w: dict) -> str:
        from stc.floorplan import brief as B
        p = w["pair"]
        slug = RF.pair_slug(p)
        pair_dir = self.stage / "runs" / slug
        bp, meta = self.brief(p)
        while True:
            c = self.count(p)                   # H242: the mutually different accepted interiors, read anew after every run
            if c["count"] >= int(self.a.target):
                return "covered"
            need_total, uncounted = self.slots(p, c, pair_dir)
            nx = RF.next_run(pair_dir, need_total, self.a.retries, furniture_set=self.fset, uncounted=uncounted)
            if nx["do"] == "covered":
                return "covered"
            if nx["do"] == "open":
                self.log(f"{slug}: left open, interior {nx['k']}: {nx['why']}")
                return "open"
            out = pair_dir / nx["run"]
            st0 = None
            if out.exists():
                import runner as RN
                st0 = RN._status(out) or {}
            if st0 and st0.get("state") in ("done", "failed", "stopped"):
                # a run that ended but was not judged (the batch stopped between the two): judge it, do not run it again
                self.log(f"{slug} {nx['run']}: judging a finished run that was not judged yet")
                sh = self.shown_of(p, c, pair_dir, nx["k"], uncounted, brief=B.load(bp))
                rec = self.finish(p, meta, bp, out, nx, sh["files"], None, float((st0.get("summary") or {}).get("wall_s") or 0), shown=sh)
                if rec["outcome"] == "usage_stop":
                    with self.lock:
                        self.stop_why = rec["why"]
                        self.stop_event.set()
                    return "stopped"
                continue
            if not self.take_run():
                return "stopped"
            if out.exists():
                k = 1
                while out.with_name(f"{nx['run']}_aborted{k}").exists():
                    k += 1
                out.rename(out.with_name(f"{nx['run']}_aborted{k}"))
                self.log(f"{slug} {nx['run']}: an interrupted run moved aside to {nx['run']}_aborted{k}")
            # H243: every accepted interior of the pair the count keeps is shown, the archive's placed on the brief
            sh = self.shown_of(p, c, pair_dir, nx["k"], uncounted, brief=B.load(bp))
            existing = sh["files"]
            eff =self.effort_of(nx["n"], self.is_hard(p))
            cmd = self.command(bp, out, existing, eff)
            out.parent.mkdir(parents=True, exist_ok=True)
            self.log(f"{slug} {nx['run']}: start ({'alternative to ' + ', '.join(shown_text(x) for x in sh['shown']) if existing else 'new'}; "
                     f"{self.a.model}, prompt {self.a.prompt}, effort {eff}{', hard pair' if self.is_hard(p) else ''}; {self.fset})")
            t0 = time.time()
            try:
                env = dict(__import__("os").environ, PYTHONPATH=str(SRC), PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
                pr = subprocess.run(cmd, cwd=str(self.home), env=env, capture_output=True, text=True, encoding="utf-8", errors="replace",
                                    timeout=SWITCHES["run_timeout_min"] * 60, stdin=subprocess.DEVNULL)
                text, code = pr.stdout + pr.stderr, pr.returncode
            except subprocess.TimeoutExpired as e:
                text, code = f"batch time limit: {e}", None
            out.mkdir(parents=True, exist_ok=True)
            with open(out / "batch_runner.log", "w", encoding="utf-8", newline="\n") as fh:
                fh.write(" ".join(cmd) + "\n\n" + (text or ""))
            rec = self.finish(p, meta, bp, out, nx, existing, code, time.time() - t0, shown=sh)
            if rec["outcome"] == "usage_stop":
                with self.lock:
                    self.stop_why = rec["why"]
                    self.stop_event.set()
                self.log(f"BATCH STOPPED: {rec['why']}")
                return "stopped"

    def finish(self, p, meta, bp, out: Path, nx: dict, existing, code, secs: float, shown: dict | None = None) -> dict:
        import runner as RN
        from stc.floorplan import brief as B
        slug = RF.pair_slug(p)
        st = RN._status(out) or {}
        try:
            run = json.loads((out / "run.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            run = {}
        step = (run.get("steps") or {}).get("designer") or {}
        ts = step.get("token_split") or {}
        var = st.get("variant") or run.get("variant") or "V1"
        rec = {"pair": p["pair"], "slug": slug, "rank": p["rank"], "type": p["type"], "run": nx["run"], "k": nx["k"], "a": nx["a"],
               "mode": "alternative" if existing else "new", "existing": [e.name for e in existing],
               "shown": (shown or {}).get("shown"), "not_shown": (shown or {}).get("not_shown"), "variant": var,
               "shape_id": meta["shape_id"], "model": self.a.model, "prompt": self.a.prompt, "effort": self.effort_of(nx.get("n", nx["a"]), self.is_hard(p)),
               "n": nx.get("n"), "hard": self.is_hard(p), "furniture_set": self.fset, "ruleset": self.ruleset_id(),
               "state": st.get("state"), "exit": code, "minutes": round(secs / 60, 2),
               "designer_s": (st.get("summary") or {}).get("wall_s"), "tokens_out": ts.get("out"), "tokens_total": ts.get("total"),
               "cost_usd": (st.get("summary") or {}).get("cost_usd"), "at": datetime.datetime.now().isoformat(timespec="seconds")}
        why = RN.stop_reason(out, dict(SWITCHES))
        if why:
            rec.update(outcome="usage_stop", why=why)
        else:
            lay_p = out / "result" / f"{var}.layout.json"
            brief = B.load(bp)
            if not lay_p.is_file():
                rec.update(outcome="not_complying", why=f"no plan handed in (state {st.get('state')}, error {st.get('error')})", failed=[])
            else:
                lay = json.loads(lay_p.read_text(encoding="utf-8"))
                plan = {"grid": lay["grid"], "legend": lay["legend"], "doors": lay.get("doors") or []}
                for k_ in ("open", "walls"):
                    if lay.get(k_):
                        plan[k_] = lay[k_]
                res, mrun, c = RF.judge(brief, plan, self.files(), furniture_set=self.fset)
                if isinstance(res.get("ruleset"), str):
                    rec["ruleset"] = res["ruleset"]
                rec.update(valid=res["valid"], target=res["target"], furniture_score=(res.get("furniture") or {}).get("score"),
                           failed=[f"{x['id']}: {x['why']}" for x in res["failed"]] + [f for f in res.get("failures") or [] if f.startswith("FAIL")])
                if res["outcome"] != "complies":
                    rec.update(outcome="not_complying", why=f"the plan {res['outcome']}" + (f": {res.get('reason')}" if res.get("reason") else ""))
                else:
                    kplan, mirror = RF.to_key_frame(plan, p["outline_key"])
                    rec_, _ = RF.staged_record(kplan, p["outline_key"], p["type"])
                    # H242: compared with every accepted interior of the pair (`members`: the archive's with their plans, the
                    # cured and every staged designed one, any arrangement), all in the outline key's frame; an interior without
                    # a plan by its hash only (`not_comparable`). The `existing` layouts are staged interiors of the pair, so
                    # they are among the members.
                    others = [(h, o) for h, o, _s in self.members(p)]
                    dif = RF.differs_key(p["outline_key"], kplan, rec_["hash"], others)
                    same_archive = rec_["hash"] in (p.get("complying_ids") or [])
                    rec["differs"] = dif
                    if not dif["distinct"] or same_archive:
                        rec.update(outcome="not_distinct", hash=rec_["hash"],
                                   why=f"complies but repeats a design of the pair (max agreement {dif['max_agreement']}, threshold 0.85"
                                       + (", the same drawing as a complying archive interior" if same_archive else "") + ")")
                    else:
                        prov = {"pair": p["pair"], "pair_rank": p["rank"], "pair_occurrences": p["occurrences"], "variant": meta,
                                "brief": str(bp.relative_to(self.home)).replace("\\", "/"), "run": str(out.relative_to(self.home)).replace("\\", "/"),
                                "mode": rec["mode"], "shown": rec.get("shown"), "differs": dif, "designer": "agent", "agent": "claude-code", "model": self.a.model,
                                "prompt": self.a.prompt, "effort": rec["effort"], "snapshot_commit": self.commit, "ruleset": c.get("ruleset"),
                                "furniture_set": self.fset, "hard_pair": rec["hard"], "work_list": str(self.to_design),
                                "design_files": "the master design files of the snapshot (floorplan-designer/design)",
                                "made_by": "tools/refill/batch.py (H201)", "date": datetime.date.today().isoformat(),
                                "minutes": rec["minutes"], "designer_s": rec["designer_s"], "tokens_out": rec["tokens_out"],
                                "tokens_total": rec["tokens_total"], "cost_usd": rec["cost_usd"], "mirror_to_key_frame": mirror}
                        d, h = RF.write_stage(self.stage / "designed", meta["shape_id"], brief, kplan, p["outline_key"], p["type"], res, mrun, c, prov,
                                              title=f"{h_short(rec_['hash'])} {p['type']} designed ({self.a.model}, {slug} {nx['run']})",
                                              frame="the outline key's frame (the designed plan mirrored by mirror_to_key_frame)")
                        RF.write_judged(d, self.fset, rec["ruleset"], "complies", rec.get("furniture_score"), by="tools/refill/batch.py (staged)")
                        rec.update(outcome="staged", hash=h, stage=str(d.relative_to(self.home)).replace("\\", "/"))
            if rec["outcome"] != "staged":
                nc = self.stage / "not_complying" / slug / nx["run"]
                nc.mkdir(parents=True, exist_ok=True)
                for sub in ("result",):
                    if (out / sub).is_dir():
                        shutil.copytree(out / sub, nc / sub, dirs_exist_ok=True)
                with open(nc / "refill.json", "w", encoding="utf-8", newline="\n") as fh:
                    fh.write(json.dumps(rec, indent=1, ensure_ascii=False) + "\n")
        with open(out / "refill.json", "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(rec, indent=1, ensure_ascii=False) + "\n")
        self.record(rec)
        self.log(f"{slug} {nx['run']}: {rec['outcome']} state={rec['state']} valid={rec.get('valid')} target={rec.get('target')} "
                 f"furniture={rec.get('furniture_score')} min={rec['minutes']} tokens_out={rec['tokens_out']}"
                 + (f" agreement={rec['differs']['max_agreement']}" if rec.get("differs") else "")
                 + (f" hash={rec['hash'][:12]}" if rec.get("hash") else "") + (f" why={rec.get('why')}" if rec["outcome"] != "staged" else ""))
        return rec

    def run(self) -> int:
        pairs = [p for p in self.pairs if RF.pair_slug(p) in self.a.only] if self.a.only else self.pairs
        fo = self.designed_folders()
        wl = RF.work_list(pairs, self.designed(), int(self.a.target), self.a.types, self.a.pairs,
                          count=lambda p: self.count(p, fo.get(p["pair"], []))["count"])      # H242: mutually different interiors
        if getattr(self.a, "skip_impossible", False):
            wl = self.screened(wl)
        if self.a.dry_run:
            rows = self.plan(wl)
            print(f"# work list: {len(wl)} pairs (target {self.a.target}); furniture set {self.fset}, rule set {self.ruleset_id()}; "
                  f"list {self.to_design}; unfit list {self.unfit_file} ({'used' if self.unfit['hard'] or self.unfit['impossible'] else 'not of this set'}); "
                  f"arrangements {'on the remaining floors of ' + str(self.kept_file) if self.kept_file else 'over all floors'}; "
                  f"code {SRC}, home {self.home}")
            for r in rows:
                print(f"{r['slug']} {r['occurrences']} apartments" + (f" ({r['occurrences_kept']} on the remaining floors)" if r["occurrences_kept"] is not None else "")
                      + f", have {r['have']}, need {r['need']}, variant {r['variant'][:12]} share {r['share']} ({r['variant_why']}), "
                      f"{'HARD, ' if r['hard'] else ''}next {r['next']}" + (f", effort {r['effort']}" if r['next'].get('do') == 'run' else "")
                      + (f", mode {r['mode']}" + (" shown " + "; ".join(f"{shown_text(x)}: {x['how']}" for x in r["shown"]) if r["shown"] else "")
                         + (" NOT SHOWN " + "; ".join(f"{x['source']} {x['id'][:12]}: {x['why']}" for x in r["not_shown"]) if r["not_shown"] else "")
                         if r['next'].get('do') == 'run' else ""))
            print("# summary " + json.dumps(self.plan_summary(rows), ensure_ascii=False))
            print("# modes " + json.dumps(self.plan_modes(rows), ensure_ascii=False))
            return 0
        if (self.stage / "STOP").exists():
            (self.stage / "STOP").unlink()
            self.log("a stop file of an earlier batch removed")
        self.log(f"batch start: {len(wl)} pairs, workers {self.a.workers}, runs limit {self.a.runs}, {self.a.model} prompt {self.a.prompt} "
                 f"effort {self.a.effort}" + (f" (retry {self.a.effort_retry})" if getattr(self.a, "effort_retry", None) else "")
                 + (f" (hard pairs {self.a.effort_hard})" if getattr(self.a, "effort_hard", None) else "")
                 + f", furniture set {self.fset}, rule set {self.ruleset_id()}, list {self.to_design.name}, target {self.a.target}, retries {self.a.retries}, code {self.commit}")
        q = list(wl)
        res = {}

        def worker(i):
            while True:
                with self.lock:
                    if not q or self.stop_event.is_set():
                        return
                    w = q.pop(0)
                slug = RF.pair_slug(w["pair"])
                try:
                    res[slug] = self.do_pair(w)
                except Exception as e:   # noqa: BLE001
                    res[slug] = f"error: {type(e).__name__}: {e}"
                    self.log(f"{slug}: ERROR {type(e).__name__}: {e}")
                if res[slug] == "stopped":
                    return

        th = [threading.Thread(target=worker, args=(i,)) for i in range(int(self.a.workers))]
        for t in th:
            t.start()
        for t in th:
            t.join()
        cnt = {}
        for v in res.values():
            cnt[v.split(":")[0]] = cnt.get(v.split(":")[0], 0) + 1
        self.log(f"batch end: {cnt}; runs started {self.runs_started}" + (f"; stopped by {self.stop_why}" if self.stop_why else ""))
        return 0

    def plan(self, wl: list[dict]) -> list[dict]:
        """The dry run's rows (no file written): per pair of the work list, in its order (most frequent first), the
        interiors it has and needs, whether it is hard, what it gets next under the batch's furniture set and at which
        effort."""
        out = []
        for w in wl:
            p = w["pair"]
            dv = self.design_variant(p)
            v = dv["variant"]
            slug = RF.pair_slug(p)
            c = self.count(p)
            nt, un = self.slots(p, c, self.stage / "runs" / slug)
            nx = RF.next_run(self.stage / "runs" / slug, nt, self.a.retries, furniture_set=self.fset, uncounted=un)
            sh = {"shown": [], "not_shown": []}
            if nx["do"] == "run":       # H243: what the designer would be shown (no file written; the brief read when it exists)
                sh = self.shown_of(p, c, self.stage / "runs" / slug, nx["k"], un, write=False, brief_path=dv["brief"])
            out.append({"slug": slug, "pair": p["pair"], "type": p["type"], "occurrences": p["occurrences"], "have": w["have"], "need": w["need"],
                        "variant": v["shape_id"], "share": v.get("share"), "variant_why": dv["why"], "occurrences_kept": p.get("occurrences_kept"),
                        "hard": self.is_hard(p), "next": nx, "mode": ("alternative" if sh["shown"] else "new") if nx["do"] == "run" else None,
                        "shown": sh["shown"], "not_shown": sh["not_shown"],
                        "effort": self.effort_of(nx["n"], self.is_hard(p)) if nx["do"] == "run" else None})
        return out

    @staticmethod
    def plan_summary(rows: list[dict]) -> dict:
        n = lambda f: sum(1 for r in rows if f(r))
        return {"pairs": len(rows), "interiors_needed": sum(r["need"] for r in rows),
                "on_hard_pairs": {"pairs": n(lambda r: r["hard"]), "interiors": sum(r["need"] for r in rows if r["hard"])},
                "next_run": n(lambda r: r["next"]["do"] == "run"), "left_open_under_this_set": n(lambda r: r["next"]["do"] == "open"),
                "retry_next": n(lambda r: r["next"]["do"] == "run" and r["next"].get("n", 1) > 1)}

    @staticmethod
    def plan_modes(rows: list[dict]) -> dict:
        """H243: of the dry run's rows that get a run, how many are new and how many alternative runs, the archive interiors
        shown and the accepted interiors not shown."""
        return {"mode_new": sum(1 for r in rows if r.get("mode") == "new"), "mode_alternative": sum(1 for r in rows if r.get("mode") == "alternative"),
                "shown_archive": sum(1 for r in rows for x in r.get("shown") or [] if x["source"].startswith("archive")),
                "shown_staged": sum(1 for r in rows for x in r.get("shown") or [] if x["name"].startswith("E")),
                "not_shown": sum(len(r.get("not_shown") or []) for r in rows)}

    def screened(self, wl: list[dict]) -> list[dict]:
        """The work list without the pairs proven impossible (`--skip-impossible`), each skipped pair logged with the proof.
        By the unfit list of the batch's furniture set (`unfit_shapes.json`, H206/H207) when there is one: a pair is left
        out when the list proves it on the variant the batch designs it on. Else by `stc.archive.screen` on the pair's
        brief (H202)."""
        if self.unfit_raw is not None and (self.unfit_raw.get("furniture_set") or RF.LEGACY_SET) == self.fset:
            keep = []
            for w in wl:
                r = self.proven_unfit(w["pair"])
                if r is not None:
                    self.log(f"{RF.pair_slug(w['pair'])}: skipped, proven impossible under {self.fset} ({r.get('proof')}): {r.get('reason')}")
                else:
                    keep.append(w)
            return keep
        from stc.archive import screen as SC
        from stc.floorplan import brief as B
        self.log(f"no unfit list of {self.fset} at {self.unfit_file}: the screen judges each pair")
        keep = []
        for w in wl:
            bp, _meta = self.brief(w["pair"])
            r = SC.screen(B.load(bp), self.files())
            if r["verdict"] == "impossible":
                self.log(f"{RF.pair_slug(w['pair'])}: skipped, proven impossible (argument {r['argument']}): {r['proof']}")
            else:
                keep.append(w)
        return keep

    def status(self) -> dict:
        target = int(self.a.target)
        designed = self.designed()
        rows = []
        if (self.stage / "runs.jsonl").is_file():
            rows = [json.loads(ln) for ln in (self.stage / "runs.jsonl").read_text(encoding="utf-8").splitlines() if ln.strip()]
        att = [r for r in rows if r.get("outcome") in RF.ATTEMPT_OUTCOMES]
        in80 = [p for p in self.pairs if p.get("in_80", True) and not p.get("left_out")]
        fo = self.designed_folders()
        cnt = {p["pair"]: self.count(p, fo.get(p["pair"], [])) for p in in80}          # H242: mutually different interiors
        cov = [p for p in in80 if cnt[p["pair"]]["count"] >= target]
        left = sum(max(0, target - cnt[p["pair"]]["count"]) for p in in80)
        cov_old = [p for p in in80 if RF.count_by_drawing(p, designed) >= target]
        left_old = sum(max(0, target - RF.count_by_drawing(p, designed)) for p in in80)
        opened = []
        for p in in80:
            if cnt[p["pair"]]["count"] >= target:
                continue
            pd = self.stage / "runs" / RF.pair_slug(p)
            nt, un = self.slots(p, cnt[p["pair"]], pd)
            nx = RF.next_run(pd, nt, self.a.retries, furniture_set=self.fset, uncounted=un)
            if nx["do"] == "open":
                opened.append(RF.pair_slug(p))
        by = {}
        for r in att:
            b = by.setdefault(r["type"], {"runs": 0, "staged": 0, "at_target": 0, "minutes": [], "tokens_out": [], "tokens_total": []})
            b["runs"] += 1
            b["staged"] += r["outcome"] == "staged"
            b["at_target"] += r["outcome"] in ("staged", "not_distinct")
            for k in ("minutes", "tokens_out", "tokens_total"):
                if r.get(k) is not None:
                    b[k].append(r[k])
        mean = lambda v: round(sum(v) / len(v), 2) if v else None
        per_type = {t: {"runs": b["runs"], "staged": b["staged"], "target_rate": round(b["at_target"] / b["runs"], 3),
                        "staged_rate": round(b["staged"] / b["runs"], 3), "mean_minutes": mean(b["minutes"]),
                        "mean_tokens_out": mean(b["tokens_out"]), "mean_tokens_total": mean(b["tokens_total"])} for t, b in sorted(by.items())}
        n_st = sum(r["outcome"] == "staged" for r in att)
        rate = n_st / len(att) if att else None
        mm = mean([r["minutes"] for r in att if r.get("minutes") is not None])
        est = None
        if rate and mm:
            est = round(left * mm / rate / max(1, int(self.a.workers)) / 60, 1)
        return {"target": target, "count_rule": RF.COUNT_RULE, "pairs_in_cut": len(in80), "pairs_covered": len(cov), "pairs_open": len(in80) - len(cov),
                "pairs_left_open_after_retry": opened, "interiors_still_needed": left,
                "by_drawing": {"what": "the count before H242 (RF.count_by_drawing), for comparison", "pairs_covered": len(cov_old),
                               "interiors_still_needed": left_old},
                "repeats_not_counted": sum(len(c["repeats"]) for c in cnt.values()),
                "not_comparable": sum(len(c["not_comparable"]) for c in cnt.values()),
                "staged_designed": sum(len(v) for v in designed.values()),
                "runs_done": len(att), "usage_stops": sum(r.get("outcome") == "usage_stop" for r in rows),
                "target_rate": round(sum(r["outcome"] in ("staged", "not_distinct") for r in att) / len(att), 3) if att else None,
                "staged_rate": round(rate, 3) if rate is not None else None, "mean_minutes": mm, "by_type": per_type,
                "estimated_hours_left": est, "estimate_basis": f"interiors still needed x mean minutes per run / staged rate / {self.a.workers} workers",
                "stop_file": (self.stage / "STOP").exists()}


def h_short(h: str) -> str:
    return h[:12]


def shown_text(x: dict) -> str:
    """One shown interior for a log or dry-run line: `A1 (archive 1a2b3c4d5e6f)`."""
    return f"{x['name']} ({x['source']} {x['id'][:12]})"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=("run", "status", "stop"))
    ap.add_argument("--pairs", type=int, default=None, help="the first N pairs of the work list")
    ap.add_argument("--runs", type=int, default=None, help="start at most N runs")
    ap.add_argument("--types", default=None, help="comma-separated apartment types, e.g. 1r,2r")
    ap.add_argument("--only", default=None, help="comma-separated pair slugs (r<rank>-<type>, e.g. r0001-1r)")
    ap.add_argument("--workers", type=int, default=2)
    ap.add_argument("--model", default="sonnet")
    ap.add_argument("--prompt", default="fast", choices=("fast", "standard"))
    ap.add_argument("--effort", default=None, help="low, medium, high, xhigh, max (default: the agent list's own)")
    ap.add_argument("--effort-retry", default=None, help="the effort of a retry (the second attempt of an interior, H202), e.g. medium; default: --effort")
    ap.add_argument("--effort-hard", default=None, help="the effort on the hard pairs of the unfit list of the set, from the first attempt (IN45), e.g. medium")
    ap.add_argument("--skip-impossible", action="store_true",
                    help="leave out the pairs proven impossible: by the unfit list of the set (--unfit), else by the screen (stc.archive.screen, H202)")
    ap.add_argument("--to-design", dest="to_design", default=None,
                    help="the work list (default: scratch/archive_refill/to_design.<set>.json when it exists, else scratch/H200/to_design.json)")
    ap.add_argument("--kept-floors", dest="kept_floors", default=None,
                    help="the counts on the remaining floors (tools/refill/kept_floors.py, H214); default: the file the list's head names (kept_floors), else none "
                         "(the arrangement over all floors)")
    ap.add_argument("--unfit", default=None, help="the unfit list (default: scratch/archive_refill/unfit_shapes.json; used when made under the set)")
    ap.add_argument("--shapes", default=None,
                    help="the catalogue of arrangements, a shapes.json (H234; e.g. a study's output, tools/study/shape_study.py, with its setups/ beside it); "
                         "default: scratch/H174/shapes.json")
    ap.add_argument("--briefs", default=None, help="the folder of the briefs, read and written (H234); default: scratch/archive_refill/briefs")
    ap.add_argument("--target", type=int, default=2, help="complying interiors per pair")
    ap.add_argument("--retries", type=int, default=1)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--home", default=None)
    ap.add_argument("--furniture-set", dest="furniture_set", default=None,
                    help="the furniture set of the design runs, the judge and the screen (src/stc/data/furniture_sets; default: the set in force, H204)")
    a = ap.parse_args(argv)
    if a.furniture_set:
        from stc.evals.measures import furnsets as FS
        FS.set_process(a.furniture_set)
    a.types = [t.strip() for t in a.types.split(",")] if a.types else None
    a.only = [t.strip() for t in a.only.split(",")] if a.only else None
    home = Path(a.home).resolve() if a.home else main_clone()
    if a.cmd == "stop":
        st = home / "scratch" / "archive_refill" / "STOP"
        st.parent.mkdir(parents=True, exist_ok=True)
        st.write_text(f"stop requested {datetime.datetime.now().isoformat(timespec='seconds')}\n", encoding="utf-8")
        print(f"wrote {st}: the workers end after their running runs")
        return 0
    b = Batch(home, a)
    if a.cmd == "status":
        print(json.dumps(b.status(), indent=1, ensure_ascii=False))
        return 0
    return b.run()


if __name__ == "__main__":
    sys.exit(main())
