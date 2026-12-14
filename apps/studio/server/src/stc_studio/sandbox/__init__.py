"""Agent-written scripts and project tools of the studio (decision DP23; `STEP2.md` section 5, WP5).

An offline job agent (design, archive, analytics) may write a small calculation script into `agent/scripts/<name>.py`
and run it only through the sealed wrapper `python tools/script.py <name> [arguments]`; a script it proposes as a
permanent tool of the project is checked by the studio and added by the architect's click (`toolbox.py`).

- `static.py`: the static check of a script on its syntax tree (allowed imports, no dynamic code, no dunder access,
  at most 400 lines).
- `guard.py`: the guard a script runs in (preloaded modules, then an audit hook that refuses new modules, dynamic code,
  processes, network, native calls and files outside the allowed folders).
- `scriptlib.py`: read helpers for scripts (plans, briefs, cells, rooms, doors, the project's designs and values).
- `ptool.py`: one process that runs a project tool's `measure(brief, plan, line)` on a batch of designs, under the
  guard, reading nothing and writing only its answer.
- `launch.py`: how the guard's process is started (minimal environment, stdin closed, a time limit, on Windows a job
  object that allows no further process and caps memory at 2 GB, elsewhere resource limits; output and size caps);
  standard library only, so it is also the body of the job's wrappers.
- `wrappers.py`: the text of the sealed wrappers `tools/script.py` and `tools/ptool.py` of a job.

The guard and the tool runner are started by file path (`<python> -I -X utf8 <src>/.../sandbox/guard.py ...`), not
with `-m`: so the guarded process never imports the server's package (`stc_studio` loads `subprocess` and
much else). An audit hook is a guard, not an operating-system sandbox (Python's documentation says so); see
`guard.py` for what holds regardless.
"""
