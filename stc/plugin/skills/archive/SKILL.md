---
name: archive
description: Work with the single SpatialTimber design archive through stc - query drawings, placements and occurrences by measure, rule result, status and provenance; add a drawing with its provenance event (rejected without one); export events and outcomes as CSV; rebuild the index and INDEX.md; commit new archive data with git (never pushes). Use when asked to "query the archive", "how many drawings", "add this drawing", "export provenance", "update the index" or "commit the archive".
---

# archive

Every step is an `stc` command; the archive is `<STC_HOME>/archive` (option `--home`, the environment variable `STC_HOME`, the user config, then the clone root). Never edit archive files by hand: drawings are content-addressed and the tables are append-only.

## Protocol

1. Query: `stc archive query [--level placements|drawings|occurrences] [-m "<measure path><op><value>"] [-r "<ruleset>[:<rule>]=<state>"] [-s <status label>] [-p "<provenance field>=<value>"] [--show <paths>] [--limit N] [--count] [--json]`. Examples: `--level occurrences -p model=gpt-6-astra --count`; `-r base-2026-10-13:DOOR=fail --count`; `--level occurrences -p archive=stc_add -p brief=<BRIEF>` (drawings added by designer runs).
2. Add a drawing: `stc archive add --drawing <drawing or layout JSON> --event <provenance event JSON> [--shape <shape_id>] [--sym <sym>] [--check]`. A drawing without a complete schema-1 event is rejected and nothing is written (run with `--check` first). Designer runs add their drawings themselves (`stc designer import-spool`).
3. Export: `stc archive export --out <file.csv> [-p <field>=<value>] [--ruleset <R>] [--no-status]` (one row per occurrence: provenance joined with outcomes; not inside `sources/` or the archive).
4. Index: `stc archive index` (index.sqlite and INDEX.md) or `--md-only`.
5. Commit: `stc archive commit --dry-run` first, then `stc archive commit -m "<message>"` only when the user asks. It commits archive data in STC_HOME and never pushes; pushing needs the architect's go.

Report the counts and, for an add, the drawing hash and whether the drawing and the occurrence were new. The query vocabulary (measure paths, provenance fields) is in `plugin/shared/archive_query.md`.
