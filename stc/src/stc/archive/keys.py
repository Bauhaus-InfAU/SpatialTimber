"""Natural keys of two archive tables, shared by the archive's writers and readers (moved here in rebuild R5 from the
paper importer, `importer.verdicts_lineage.lineage_key` and `importer.shapes.link_key`, unchanged).

- `lineage_key`: `tables/lineage.jsonl`, (level, child, parent, relation) with child and parent as canonical JSON;
- `link_key`: `tables/shape_links.jsonl` (and a brief's derived links), (shape_id, brief, version, record).
"""
from __future__ import annotations

from .store import canonical_bytes


def lineage_key(l: dict):
    return (l["level"], canonical_bytes(l["child"]).decode(), canonical_bytes(l["parent"]).decode(), l["relation"])


def link_key(l: dict):
    return (l["shape_id"], l["brief"], l["version"], l["record"])
