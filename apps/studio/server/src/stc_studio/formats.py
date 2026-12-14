"""The names of the studio's file formats across its rename (rebuild R7).

Until R7 the studio was called studio-next and so were its formats: `stc-studio-next-<name>@<n>` (the files of a
project, a job, the caches) and `studio-next-<name>@<n>` (what an agent writes: the job report, the review, the options,
the try record). Every file the studio writes now carries the new name, `stc-studio-<name>@<n>` and
`studio-<name>@<n>`; the project itself is `stc-studio-project@2` (the dropped old studio's projects were
`stc-studio-project`, which stays refused). A reader takes a file under either name (`same`), so a project, a job
folder or a cache written before R7 reads as before.

Not renamed (their bytes enter a key or the archive): the own-shape result `stc-studio-next-fill-own-shape@3` (its
format is part of its key), the walls of an option `stc-studio-next-walls@1` (written and read by `subedit.py`, whose
sha256 a walls proposal records), the job prompt's version `studio-next-job@1` and the blob format `studio-next-blob@1`
in the archive (`stc.archive`). Standard library only.
"""
from __future__ import annotations

PROJECT = "stc-studio-project@2"
OLD_PROJECT = "stc-studio-next-project@1"


def old_name(fmt: str) -> str | None:
    """The name a format had before rebuild R7, or None for a format that had no other name."""
    if fmt == PROJECT:
        return OLD_PROJECT
    if fmt.startswith("stc-studio-"):
        return "stc-studio-next-" + fmt[len("stc-studio-"):]
    if fmt.startswith("studio-"):
        return "studio-next-" + fmt[len("studio-"):]
    return None


def same(value, fmt: str) -> bool:
    """Whether a file's `format` is `fmt` under its name now or before rebuild R7."""
    return isinstance(value, str) and (value == fmt or value == old_name(fmt))
