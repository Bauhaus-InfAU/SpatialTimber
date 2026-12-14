"""A rule set with a project's overlay (T015), `with_overlay`.

Until rebuild R5 this module also held the composer's source for a derived brief (`DerivedBriefSource`, a subclass of the
frozen-release adapter `stc.composer.brief_source.BriefSource`); both went with the frozen briefs and the composer.
"""
from __future__ import annotations

import json
import os
from pathlib import Path


def with_overlay(base: str, overlay, home=None) -> str:
    """Resolve rule set `base` with a project's overlay (a dict, or the path of its JSON file); returns its id
    `<base id>+<overlay sha256>`, usable as `ruleset` anywhere (library, count, recipes, `--ruleset`). The resolved rule
    set is kept for this process (`stc.evals.rulesets.register`) and in the rebuildable cache
    (`<STC_HOME>/cache/rulesets/<id>.json`, the archive's form), so a saved recipe naming it composes again later."""
    from ..archive.store import ArchiveLock, canonical_line, replace_with_retry
    from ..evals import rulesets as RS
    from ..evals.status import Archive
    from .. import config
    ov = overlay if isinstance(overlay, dict) else json.loads(Path(overlay).read_text(encoding="utf-8"))
    hp = config.resolve_home(home).path
    doc = RS.apply_overlay(Archive(hp).ruleset(base), ov)
    rid = RS.register(doc)
    p = hp / "cache" / "rulesets" / f"{rid}.json"
    data = canonical_line(doc)
    if not p.exists() or p.read_bytes() != data:
        p.parent.mkdir(parents=True, exist_ok=True)
        with ArchiveLock(hp / "cache" / ".lock"):
            tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
            tmp.write_bytes(data)
            replace_with_retry(tmp, p)
    return rid
