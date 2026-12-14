---
name: compose-building
description: Turn a SpatialTimber brief into buildings with the stc composer - pick a subdivision and an interior per apartment from the archive library (or by a rule such as slot i0, rank k, random seed), compose building.json, input.npy, plan.png and metrics.json, count the variants exactly, sample seeded recipes for optimisers, and export batches. Use when asked to "compose a building", "how many buildings", "sample buildings", "export a batch" or to go from a brief to buildings. Interiors that are missing come from the generate-interiors skill.
---

# compose-building

Every step is an `stc` command; the archive is found through `STC_HOME` (never assume the current folder is the clone). Outputs go to a folder the user names, outside the clone's `archive/` and `sources/` (the composer refuses those).

## Protocol

1. The brief: `stc brief show <BRIEF>` (registered id such as `B30-3S`, `A40-3S`, or a brief folder). A new brief: `stc brief new --out <folder> ... --app` (from an outline or from a subdivision-app export), then `stc brief shapes <folder>`: it derives the brief's shapes, door walls and shape links from its subdivisions into the rebuildable cache and reports the shapes no archive drawing fits; `stc brief register` only with the user's agreement. Every command below takes a new brief as `<BRIEF>` by its folder, its content id `h-<12 hex>` or its registered id. It has only the archive library (`--library archive`), under `base-2026-10-13` or a project overlay; its first `stc count run --brief <BRIEF> --measure` measures the library's candidates; its buildings carry footprint id `A` with the brief's own label.
2. Interiors: the library under the rule set in force, `stc library show --brief <BRIEF> [--ruleset <R>] --no-measure`. Shapes without interiors: offer the generate-interiors skill (its Codex runs need the architect's go).
3. Count: `stc count run --brief <BRIEF> [--ruleset <R>] [--library archive|slots|all] [--json]` (both formulas: every apartment on its own; the same interior per shape).
4. Sample (optimisers): `stc sample run --brief <BRIEF> --n <N> --seed <S> [--mode buildings|subdivision] [--per apartment|shape] --out <file.jsonl>`.
5. Compose one building: `stc compose run --brief <BRIEF> --subdivision <s> --rule "slot i0" --out <folder> [--save-recipe]`, or `--recipe <recipe.json>` (a sampled or saved recipe), or `--select`/`--interior KEY=PL_ID` per apartment. It writes `building.json`, `input.npy`, `plan.png` (every storey, stairs drawn) and `metrics.json`. Look at `plan.png` before reporting.
6. Batches: `stc export run --brief <BRIEF> --mode instructions|designs --out <folder> [--limit N] --dry-run` first (the estimate: buildings, files, bytes, time); write only after the user agrees (`--yes`).
7. Criteria for selection: `stc criteria list [--level interior|building]`.

Report the counts, the recipe (resolved interior ids) and where the files are.
