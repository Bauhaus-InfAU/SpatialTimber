"""Jobs for the measuring pool's tests (H250): run in a pool process, they answer what the process holds."""
from __future__ import annotations

import os


def state(_job):
    """(pid, the furniture set in effect, the set the facts are measured with)."""
    from stc.evals.measures import furnsets as FS
    from stc_studio import candidates as C
    return os.getpid(), FS.effective(), C._W.get("fset")


def pid(_job):
    import time
    time.sleep(0.05)
    return os.getpid()


def slow(_job):
    import time
    time.sleep(0.4)
    return os.getpid()


def main_that_dies():
    """Run as a script: keep a pool of two processes, print their pids once both have done a job, then end without any
    clean-up (as a server that is killed). On a loaded laptop the first process can do every job of a round before the
    second is up (H258, C23), so rounds follow until both answered, for at most two minutes."""
    import sys
    import time
    from stc_studio import candidates as C
    C.keep_pool(True, procs=2)
    seen: set = set()
    t0 = time.monotonic()
    while len(seen) < 2 and time.monotonic() - t0 < 120:
        with C.fill_pool() as pool:
            seen |= set(pool.imap(pid, list(range(6))))
    pids = sorted(seen)
    print(" ".join(str(p) for p in pids), flush=True)
    time.sleep(0.2)
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main_that_dies()
