---
name: evaluate
description: Evaluate SpatialTimber interiors and libraries with stc - the rule results per rule set (release sets, base-2026-10-13 with R12, R13 and DOOR version 2), the Furnisher per room and apartment, the apartment measures (area fit, zoning, privacy, cross-ventilation, daylight depth, bathroom and hall daylight, circulation share), the library of a brief under a rule set, filters over measures and the archive index. Use when asked to "evaluate an interior", "which interiors pass", "check against a rule set", "measures of a plan" or "rebuild the index".
---

# evaluate

Every step is an `stc` command; the archive is found through `STC_HOME` (never assume the current folder is the clone). Nothing here writes to the archive except the index rebuild.

## Protocol

1. One interior (placement): `stc eval run <pl_id or a unique prefix of 6+ hex> [--ruleset <R>] [--depth 5 --depth 6.25] [--json]`. Default rule set: the release rule set of the placement's brief. For new designs use `--ruleset base-2026-10-13`.
2. A brief's library under a rule set: `stc library show --brief <BRIEF> [--ruleset <R>] [--shapes] [--no-measure]` (counts per shape: 1, 2, 3 or more interiors; gate exceptions; infeasible). `--no-measure` counts candidates the archive has not measured yet instead of measuring them (measuring calls the Furnisher and takes minutes).
3. Filters: `stc archive query --measure "<path><op><value>" --rule "<ruleset>:<rule>=fail" --status <label> [--show <paths>] [--count]`, for example `--rule base-2026-10-13:R13=fail --count`.
4. Selection criteria (the measures with their directions): `stc criteria list --level interior`.
5. Index and counts: `stc archive index --md-only` rewrites `archive/INDEX.md` (counts per source, designer, type, shape, status, Furnisher); `stc archive index` also rebuilds `index.sqlite`. Ask before rebuilding in the central home.
6. A drawing not yet in the archive (a designer's layout): check it in its run folder (`python check.py check ...`, see the generate-interiors skill); the checker measures it exactly as the archive does.

Rule sets are data (`stc rules show` and `stc rules diff` are not built yet, T005); the rule ids and their meaning are summarised in `plugin/shared/rules.md`.
