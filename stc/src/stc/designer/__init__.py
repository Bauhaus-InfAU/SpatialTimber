"""The `generate-interiors` driver (TASK.md section 4 items 6 and 8; ticket T007): ported from the T029 and T032 designer
(`optimizer_tasks_work/scripts/v4_designer.py`, `v4_alternatives.py`, `scripts_task04/v4_designer_t04.py`,
`v4_alternatives_t04.py`, `cap5_t04.py`, `doorwall_t04.py`, `v4_best_drawing_t04.py`) with the decisions of 2026-10-12
and 13 as one change (RD7 to RD10, DP4 to DP8, DP10):

- `board`: the brief of one shape from the archive (board with the door wall `d`, door-wall runs, programme, rule numbers);
- `prompts`: the V1 and alternatives prompts from the templates in `plugin/shared/templates/` (door wall, R12, 2-cell
  interior doors, R13, DOOR version 2, gate D1 (a), the 5-check budget and the 30 s check limit);
- `check`: the in-folder checker (measures in memory, rule set `base-2026-10-13` with gate D1 (a), distinctness for
  alternatives, budget, time limit, `checks.jsonl`, spool);
- `runfolder`: one run folder per batch (everything the designer and the checker need, no archive access at check time);
- `plan`: the archive first (library under the active rule set): what is missing per record;
- `driver`: batches, the designer call (any model: a `Designer` object; the Codex call of `deps.lock.json` is one of them,
  with a dry run that only prints the command), finalisation (5-try cap, ranking v4, `no_alternative`), the spool import
  through `stc.archive.add` with full provenance, resume and credit stops.

No Codex call is made by anything here unless a `CodexDesigner` is run without `dry_run`; the command line refuses that
without `--go` (the architect's go, DP11).
"""
