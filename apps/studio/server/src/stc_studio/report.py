"""The design report as a PDF (the page's view Report; web/src/report/).

The sheets are drawn by the page, in the browser, from the project as the page holds it. For the file the page hands that
same input, and the map round the building, to this part (`report_make`), and the Edge every Windows has prints the studio's own page that draws nothing
but those sheets (`/?report=print&id=<id>`): one drawing for the view and for the PDF.

How the file is made:

- One at a time (`_busy`); a second request is refused in words (`busy`), it does not wait.
- Edge runs without a window on a throwaway profile folder under the studio's scratch, with the environment cut to the
  names a program needs (`agentenv`), no first-run pages, and every host but 127.0.0.1 unknown to it
  (`--host-resolver-rules`), so neither the page nor Edge itself reaches the internet.
- When it prints: `--print-to-pdf` prints once the page has loaded, and a page has loaded when its pictures have. The
  print page asks for one more picture as its first act (`report_hold`), and this part answers it only after the page
  has said that its sheets are drawn and its fonts in (`report_ready`). No fixed wait, and no DevTools port.
  A file printed without that word (the page failed) is thrown away.
- `LIMIT_S` ends a run that hangs. The process started here is always ended, with its children, and only that one; its
  profile folder is removed.
- The file goes into the project's folder, `reports/`, under the building's name and the day, in the report's language;
  the one of the same name is replaced. The name is made here from the project, never taken from the page.

Routes: POST `report_make {folder, job: {lang, title, sheets, input, site}}` -> `{id, name, bytes, seconds}`, or an error with
`reason` (`busy` 409, `no_edge` 503, `timeout`, `not_ready`, `failed` 502), which the page words in its language; GET
`report_file?id=` the file, shown in the browser, with `save=1` as a download. For the print page alone: GET
`report_input?id=`, POST `report_ready {id}`, GET `report_hold?id=`. An id is good for this server only, for the last
`KEEP` files. The routes take no lock of the server: a file takes some seconds, and the page it prints asks this server
for its data meanwhile. The chat's lock does not concern them: no agent is started.
"""
from __future__ import annotations

import datetime
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import quote

from . import agentenv
from . import project as PJ

PREFIX = "/api/studio/"
FOLDER = "reports"
LIMIT_S = 60.0          # a run of Edge; on the demonstrator's machine one takes 3 to 6 s
KEEP = 20               # the files an id still names
LANGS = ("en", "de")
SHEET_RE = re.compile(r"^(site|figures|list|storey-[0-9]{1,2})$")
TITLE_MAX = 120
GIF = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;"
WORDS = {"busy": "another report is being made",
         "no_edge": "Microsoft Edge was not found on this computer",
         "timeout": "Microsoft Edge took too long",
         "not_ready": "the sheets were not drawn in time",
         "failed": "Microsoft Edge ended without a file"}
STATUS = {"busy": 409, "no_edge": 503}

_busy = threading.Lock()
_jobs: dict[str, dict] = {}      # the id of a run: {job, ready (an Event)}
_files: dict[str, tuple[Path, str]] = {}      # the id of a file made: where it lies, its name


class ReportError(ValueError):
    """A request this part does not take (400)."""


class NoReport(RuntimeError):
    """No file was made; `reason` is one of `WORDS`."""

    def __init__(self, reason: str):
        super().__init__(WORDS[reason])
        self.reason = reason


# ------------------------------------------------------------------------------------------------------------ Edge --

def edge() -> list[str] | None:
    """The command that starts Edge, from the places its installer puts it; None when it is in none of them."""
    for name in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        root = os.environ.get(name)
        if root:
            p = Path(root) / "Microsoft" / "Edge" / "Application" / "msedge.exe"
            if p.is_file():
                return [str(p)]
    return None


def command(program: list[str], url: str, out: Path, profile: Path) -> list[str]:
    """Edge's command line for one file: no window, its own profile, nothing of its own on the network, no host but this
    machine, the sheets without the browser's header and footer."""
    return [*program, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
            "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update",
            "--disable-default-apps", "--no-pings", "--no-proxy-server",
            "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            f"--user-data-dir={profile}", "--no-pdf-header-footer", f"--print-to-pdf={out}", url]


def _env() -> dict:
    """The names a program of Windows needs, none of the studio's own."""
    return {k: v for k, v in agentenv.for_agent().items() if not k.upper().startswith("STC_")}


def _end(proc: subprocess.Popen) -> None:
    """End the process started here and its children (Edge starts several), nothing else."""
    try:
        import psutil
        try:
            p = psutil.Process(proc.pid) if proc.poll() is None else None
        except psutil.NoSuchProcess:
            p = None
        procs = [*p.children(recursive=True), p] if p is not None else []
        for q in procs:
            try:
                q.kill()
            except psutil.NoSuchProcess:
                pass
        psutil.wait_procs(procs, timeout=10)
    except Exception:  # noqa: BLE001  (without psutil's view of the children: the process itself)
        if proc.poll() is None:
            proc.kill()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        pass


def _sweep(folder: Path) -> None:
    """Remove a run's folder; Windows keeps a file of an ended process for a moment."""
    for k in range(10):
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
        time.sleep(0.1 * (k + 1))


def whole(data: bytes) -> bool:
    """A PDF written to its end."""
    return data.startswith(b"%PDF-") and b"%%EOF" in data[-1024:]


def print_pdf(url: str, ready: threading.Event, limit: float = LIMIT_S) -> bytes:
    """The page at `url` as a PDF. `ready` is set once the page has said that it is drawn."""
    from stc.config import scratch_dir
    program = edge()
    if program is None:
        raise NoReport("no_edge")
    root = scratch_dir() / "report"
    root.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="edge_", dir=root))
    out = work / "report.pdf"
    proc = None
    try:
        proc = subprocess.Popen(command(program, url, out, work / "profile"), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, cwd=str(work), env=_env(), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        try:
            proc.wait(timeout=limit)
        except subprocess.TimeoutExpired:
            raise NoReport("timeout" if ready.is_set() else "not_ready") from None
        data = out.read_bytes() if out.is_file() else b""
        if not ready.is_set():
            raise NoReport("not_ready" if data else "failed")
        if not whole(data):
            raise NoReport("failed")
        return data
    except OSError as e:
        sys.stderr.write(f"the report: {type(e).__name__}: {e}\n")
        raise NoReport("failed") from None
    finally:
        if proc is not None:
            _end(proc)
        _sweep(work)


# ------------------------------------------------------------------------------------------------------- the file --

def building_name(doc: dict) -> str:
    """What the file is called after: the address of the building in use, else the project's name."""
    vs = [v for v in doc.get("buildings") or [] if isinstance(v, dict)]
    try:
        used = PJ.in_use(doc).get("building")
    except Exception:  # noqa: BLE001  (an odd record: the newest version)
        used = None
    for v in [x for x in vs if x.get("id") == used] + vs[::-1]:
        site = (v.get("building") or {}).get("site") or {}
        if isinstance(site.get("address"), str) and site["address"].strip():
            return site["address"].strip()
    return str(doc.get("name") or "").strip()


def file_name(building: str, lang: str, day: datetime.date | None = None) -> str:
    """"Report Damerowstraße 58B to 58G 2026-12-24.pdf", in German "Bericht ... 58B bis 58G ...": only what a file name of
    Windows may hold."""
    b = building.split(";")[0]
    if lang == "de":
        b = re.sub(r"(\d\S*) to (?=\d)", r"\1 bis ", b)
    b = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", b)
    b = re.sub(r"\s+", " ", b).strip(" .")[:80].strip(" .")
    word = "Bericht" if lang == "de" else "Report"
    return " ".join(x for x in (word, b, (day or datetime.date.today()).isoformat()) if x) + ".pdf"


_PLAIN = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "Ä": "Ae", "Ö": "Oe", "Ü": "Ue", "ß": "ss"})


def disposition(name: str, save: bool) -> str:
    """The header that names the file: in ASCII for an old reader, in UTF-8 beside it."""
    import unicodedata
    plain = unicodedata.normalize("NFKD", name.translate(_PLAIN)).encode("ascii", "ignore").decode("ascii").replace('"', "").replace("\\", "")
    return f"{'attachment' if save else 'inline'}; filename=\"{plain}\"; filename*=UTF-8''{quote(name, safe='')}"


def _store(p: Path, name: str, data: bytes) -> Path:
    folder = p / FOLDER
    folder.mkdir(exist_ok=True)
    to = folder / name
    tmp = folder / f".{secrets.token_hex(6)}.tmp"
    try:
        tmp.write_bytes(data)
        for k in range(20):      # an older file of this name a reader still holds open for a moment
            try:
                os.replace(tmp, to)
                break
            except PermissionError:
                if k == 19:
                    raise
                time.sleep(0.05 * (k + 1))
    finally:
        tmp.unlink(missing_ok=True)
    return to


def checked(job) -> dict:
    """The page's request as this part takes it, or `ReportError`."""
    if not isinstance(job, dict) or not isinstance(job.get("input"), dict):
        raise ReportError("the report needs what it draws (`job.input`)")
    if job.get("lang") not in LANGS:
        raise ReportError(f"the report's language is one of {', '.join(LANGS)}")
    sheets = job.get("sheets")
    if not isinstance(sheets, list) or not 1 <= len(sheets) <= 60 or not all(isinstance(s, str) and SHEET_RE.match(s) for s in sheets) \
            or len(set(sheets)) != len(sheets):
        raise ReportError("the report needs at least one of its sheets, each once")
    title = " ".join(str(job.get("title") or "").split())[:TITLE_MAX]
    if not title:
        raise ReportError("the report needs a title")
    return {"lang": job["lang"], "title": title, "sheets": sheets, "input": job["input"],
            "site": job["site"] if isinstance(job.get("site"), dict) else {"state": "none"}}


def make(folder, job, port: int | None = None) -> dict:
    """Print the report `job` of the project `folder` and keep it there: `{id, name, bytes, seconds}`."""
    p = PJ.check_folder(folder)
    job = checked(job)
    if port is None:
        from . import app
        port = app._state.get("port")
    if not _busy.acquire(blocking=False):
        raise NoReport("busy")
    rid = secrets.token_urlsafe(16)
    t0 = time.monotonic()
    try:
        run = _jobs[rid] = {"job": job, "ready": threading.Event()}
        data = print_pdf(f"http://127.0.0.1:{port}/?report=print&id={rid}", run["ready"])
        name = file_name(building_name(PJ.load(p)), job["lang"])
        _files[rid] = (_store(p, name, data), name)
        for old in list(_files)[:-KEEP]:
            _files.pop(old, None)
        return {"id": rid, "name": name, "bytes": len(data), "seconds": round(time.monotonic() - t0, 1)}
    finally:
        run = _jobs.pop(rid, None)
        if run is not None:
            run["over"] = True
            run["ready"].set()      # a picture still held is let go
        _busy.release()


# --------------------------------------------------------------------------------------------------------- routes --

def _run(rid) -> dict:
    run = _jobs.get(rid) if isinstance(rid, str) else None
    if run is None:
        raise ReportError("no report of this name is being made")
    return run


def _report_make(query, body):
    body = body or {}
    try:
        return 200, make(body.get("folder"), body.get("job"))
    except NoReport as e:
        return STATUS.get(e.reason, 502), {"error": str(e), "reason": e.reason}


def _report_input(query, body):
    return 200, _run((query or {}).get("id"))["job"]


def _report_ready(query, body):
    _run((body or {}).get("id"))["ready"].set()
    return 200, {"ok": True}


def _report_hold(query, body):
    run = _run((query or {}).get("id"))
    run["ready"].wait(LIMIT_S)
    return 200, GIF, "image/gif"


def _report_file(query, body):
    q = query or {}
    path, name = _files.get(q.get("id")) or (None, None) if isinstance(q.get("id"), str) else (None, None)
    if path is None or not path.is_file():
        return 404, {"error": "this report is not there any more; make it again"}
    return 200, path.read_bytes(), "application/pdf", {"Content-Disposition": disposition(name, q.get("save") == "1")}


ROUTES = {("POST", PREFIX + "report_make"): _report_make,
          ("GET", PREFIX + "report_file"): _report_file,
          ("GET", PREFIX + "report_input"): _report_input,
          ("POST", PREFIX + "report_ready"): _report_ready,
          ("GET", PREFIX + "report_hold"): _report_hold}
for _fn in ROUTES.values():
    _fn.unlocked = True      # see the head of this file
