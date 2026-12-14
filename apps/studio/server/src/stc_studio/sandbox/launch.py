"""How a guarded process is started (STEP2.md section 5.2): the guard of an agent's script, or the runner
of a project tool. Standard library only: this file is also the first part of the sealed wrappers `tools/script.py` and
`tools/ptool.py` of a job (`wrappers.py`), which run with any Python.

`run_guarded(argv, cwd, env, timeout_s, ...)` starts `argv` with stdin closed, the environment `env` as given (the
caller passes a minimal one), no window, in its own process group, and:

- on Windows a job object (kernel32 through ctypes) that allows one active process (so the guarded interpreter can
  start no other program), caps its memory at `mem_bytes` and kills what is left when the job ends; the process is
  created suspended, put into the job, then resumed, so it never runs outside it. When the job object cannot be made or
  cannot take the process, the run goes on and `job_object` says why (the guard alone then stands);
- on other systems `RLIMIT_NPROC` 0 (no further process) and `RLIMIT_AS` `mem_bytes`;
- a time limit (`timeout_s`; then the whole tree is ended, `timed_out`), the output (stdout and stderr together) kept up
  to `out_cap` bytes (`cut`), and the size of `size_dir` checked twice a second against `size_cap` (then ended,
  `size_exceeded`).

Returns `{exit, output (text), cut, timed_out, size_exceeded, wall_s, job_object}`.

`minimal_env(out_dir, python, launcher)` is the environment of a script: `SYSTEMROOT`, `PATH` (the interpreter's
folder), `TEMP` and `TMP` inside the out folder, `PYTHONIOENCODING=utf-8`, `PYTHONDONTWRITEBYTECODE=1`, nothing else (no
key or token of the user's environment), plus `__PYVENV_LAUNCHER__` when the interpreter of a Windows virtual
environment is started directly (`interpreter`).
"""
import os
import subprocess
import sys
import threading
import time

OUT_CAP = 64 * 1024
SIZE_CAP = 20 * 1024 * 1024
MEM_BYTES = 2 * 1024 * 1024 * 1024


def interpreter(python, base=None):
    """(the executable to start, the value of `__PYVENV_LAUNCHER__` or None). On Windows a virtual environment's
    `python.exe` is a launcher that starts the base interpreter as a second process, which a job object of one process
    would refuse; so the base interpreter is started directly and told the environment by `__PYVENV_LAUNCHER__`."""
    if os.name == "nt" and base and os.path.normcase(os.path.abspath(base)) != os.path.normcase(os.path.abspath(python)) \
            and os.path.isfile(base):
        return base, python
    return python, None


def minimal_env(out_dir, exe, launcher=None):
    env = {"PATH": os.path.dirname(os.path.abspath(exe)), "TEMP": str(out_dir), "TMP": str(out_dir),
           "PYTHONIOENCODING": "utf-8", "PYTHONDONTWRITEBYTECODE": "1"}
    sr = os.environ.get("SYSTEMROOT") or os.environ.get("SystemRoot")
    if sr:
        env["SYSTEMROOT"] = sr
    if launcher:
        env["__PYVENV_LAUNCHER__"] = str(launcher)
    return env


def dir_size(d):
    total = 0
    for root, _dirs, files in os.walk(d):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


class _Job:
    """A Windows job object of one process with a memory cap; `note` says what was taken or why not."""

    def __init__(self, mem_bytes):
        self.handle = None
        self.note = None
        self.k32 = None
        try:
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            self.k32 = k32
            self.ctypes = ctypes

            class BASIC(ctypes.Structure):
                _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                            ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                            ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                            ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]

            class IO(ctypes.Structure):
                _fields_ = [(n, ctypes.c_uint64) for n in ("ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
                                                           "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]

            class EXT(ctypes.Structure):
                _fields_ = [("BasicLimitInformation", BASIC), ("IoInfo", IO), ("ProcessMemoryLimit", ctypes.c_size_t),
                            ("JobMemoryLimit", ctypes.c_size_t), ("PeakProcessMemoryUsed", ctypes.c_size_t),
                            ("PeakJobMemoryUsed", ctypes.c_size_t)]
            k32.CreateJobObjectW.restype = wintypes.HANDLE
            k32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
            k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
            k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
            k32.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
            k32.CloseHandle.argtypes = [wintypes.HANDLE]
            h = k32.CreateJobObjectW(None, None)
            if not h:
                self.note = f"not taken: CreateJobObject failed ({ctypes.get_last_error()})"
                return
            info = EXT()
            # one active process, a memory cap per process, kill on close, no error dialog
            info.BasicLimitInformation.LimitFlags = 0x8 | 0x100 | 0x2000 | 0x400
            info.BasicLimitInformation.ActiveProcessLimit = 1
            info.ProcessMemoryLimit = int(mem_bytes)
            if not k32.SetInformationJobObject(h, 9, ctypes.byref(info), ctypes.sizeof(info)):
                self.note = f"not taken: SetInformationJobObject failed ({ctypes.get_last_error()})"
                k32.CloseHandle(h)
                return
            self.handle = h
        except Exception as e:   # noqa: BLE001
            self.note = f"not taken: {e!r}"
            self.handle = None

    def take(self, proc):
        """Put the suspended process into the job and resume it; True when the job holds it."""
        ok = False
        if self.handle is not None:
            try:
                ok = bool(self.k32.AssignProcessToJobObject(self.handle, int(proc._handle)))
                if not ok:
                    self.note = f"not taken: AssignProcessToJobObject failed ({self.ctypes.get_last_error()})"
            except Exception as e:   # noqa: BLE001
                self.note = f"not taken: {e!r}"
        resumed = False
        try:
            import ctypes
            nt = ctypes.WinDLL("ntdll")
            nt.NtResumeProcess.argtypes = [ctypes.c_void_p]
            resumed = nt.NtResumeProcess(ctypes.c_void_p(int(proc._handle))) == 0
        except Exception as e:   # noqa: BLE001
            self.note = (self.note or "") + f"; the process could not be resumed: {e!r}"
        if not resumed:
            try:
                proc.kill()
            except Exception:   # noqa: BLE001
                pass
            return False
        if ok:
            self.note = "taken: one process, memory capped"
        return ok

    def kill(self, code=4):
        if self.handle is not None:
            try:
                self.k32.TerminateJobObject(self.handle, code)
            except Exception:   # noqa: BLE001
                pass

    def close(self):
        if self.handle is not None:
            try:
                self.k32.CloseHandle(self.handle)
            except Exception:   # noqa: BLE001
                pass
            self.handle = None


def _kill_tree(proc, job=None):
    if job is not None and job.handle is not None:
        job.kill()
        try:
            proc.wait(timeout=3)
            return
        except subprocess.TimeoutExpired:
            pass
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
    else:
        try:
            os.killpg(proc.pid, 9)
        except Exception:   # noqa: BLE001
            pass
    try:
        proc.kill()
    except Exception:   # noqa: BLE001
        pass


def run_guarded(argv, cwd, env, timeout_s, out_cap=OUT_CAP, size_dir=None, size_cap=SIZE_CAP, mem_bytes=MEM_BYTES):
    t0 = time.time()
    job = None
    kw = {"cwd": str(cwd), "env": env, "stdin": subprocess.DEVNULL, "stdout": subprocess.PIPE, "stderr": subprocess.STDOUT}
    if os.name == "nt":
        job = _Job(mem_bytes)
        kw["creationflags"] = 0x00000004 | 0x08000000 | 0x00000200   # suspended, no window, own process group
    else:
        def limits():
            try:
                import resource
                resource.setrlimit(resource.RLIMIT_NPROC, (0, 0))
                resource.setrlimit(resource.RLIMIT_AS, (int(mem_bytes), int(mem_bytes)))
            except Exception:   # noqa: BLE001
                pass
        kw["preexec_fn"] = limits
        kw["start_new_session"] = True
    proc = subprocess.Popen([str(a) for a in argv], **kw)
    note = "rlimit: no further process, memory capped" if os.name != "nt" else None
    if job is not None:
        job.take(proc)
        note = job.note
    buf = bytearray()
    total = [0]

    def reader():
        while True:
            chunk = proc.stdout.read(8192)
            if not chunk:
                break
            total[0] += len(chunk)
            if len(buf) < out_cap:
                buf.extend(chunk[: out_cap - len(buf)])
    th = threading.Thread(target=reader, daemon=True)
    th.start()
    timed_out = size_exceeded = False
    last_size = 0.0
    while True:
        try:
            proc.wait(timeout=0.25)
            break
        except subprocess.TimeoutExpired:
            pass
        if time.time() - t0 > timeout_s:
            timed_out = True
            _kill_tree(proc, job)
            break
        if size_dir and time.time() - last_size > 0.5:
            last_size = time.time()
            if dir_size(size_dir) > size_cap:
                size_exceeded = True
                _kill_tree(proc, job)
                break
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        _kill_tree(proc, job)
    th.join(timeout=5)
    if size_dir and not size_exceeded and dir_size(size_dir) > size_cap:
        size_exceeded = True
    if job is not None:
        job.close()
    code = proc.returncode
    if timed_out:
        code = 4
    elif size_exceeded:
        code = 5
    text = bytes(buf).decode("utf-8", errors="replace").replace("\r\n", "\n")
    return {"exit": code, "output": text, "cut": total[0] > out_cap, "output_bytes": total[0], "timed_out": timed_out,
            "size_exceeded": size_exceeded, "wall_s": round(time.time() - t0, 2), "job_object": note}
