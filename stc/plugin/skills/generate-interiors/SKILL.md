---
name: generate-interiors
description: Draw the missing apartment interiors of a SpatialTimber brief (V1 first interiors and V2/V3 alternatives with a different organising idea) through the stc designer driver - archive first, door wall and a required entrance (R12; a drawing without one fails), 2-cell interior doors (DOOR version 2), R13, gate D1 (a), 5-try cap, 30 s check limit, ranking exception-v4 for gate exceptions, spool to the archive with provenance, resume after credit stops. Use when a brief lacks interiors, when asked to "generate interiors", "draw the missing shapes", "run the designer" or "draw alternatives". A Codex designer run needs the user's explicit go.
---

# generate-interiors

Every step is an `stc` command (the package of the SpatialTimber Building Composer clone, `pip install -e <clone>`). Do not assume the current folder is the clone: `stc` finds its archive through `STC_HOME` (option `--home`, the environment variable, the user config, then the clone root). Work folders go where the user says (a project folder or a scratch folder), never into the clone's `archive/` or `sources/`.

## Hard stops

- **No Codex designer run without the user's explicit go in this conversation** (credits are limited and shared; DP11). Without the go, run only the dry run (no `--go`): it writes the run folders and prints the exact command of each batch. A ping or a version check of Codex is a Codex call too.
- Before a resume after a credit stop: ask for the go again, then ping Codex once, then resume.
- Never edit a run folder's `scripts/check.py`, `run.json` or `ruleset.json`; never relax a rule.

## Protocol

1. Check the tool: `stc --version`; `stc designer --help`.
2. Archive first: `stc designer plan --brief <BRIEF> [--ruleset base-2026-10-13] [--record <C...>]`. It lists, per record, V1 to draw (no passing interior), alternatives to draw (fewer than 3) or complete. Report the counts to the user. Draw nothing the plan does not list unless the user asks (`prepare` below).
3. Dry run (always first): `stc designer run --brief <BRIEF> --work <WORK> --designer codex [--record ...] [--max-par 2] [--batch-size 3]`. It writes `<WORK>/runs/<batch>/` (prompt.md, brief_<record>.txt, scripts/check.py, shapes, references) and prints `<batch> (not run): <command>`. Show the user the prompt of one batch and the commands.
4. Real run, only after the user's go: the same command with `--go`. It runs the batches (at most `--max-par` at once), finalises each (5-try cap; V1 without an accepted drawing becomes a flagged gate exception, the best failed drawing by ranking `exception-v4` (v3 plus R13 and DOOR version 2 counted as failures, decision AR29), or infeasible; an alternative without one becomes `no_alternative`; no second run) and imports every checked drawing into the archive with its provenance event.
5. Credit stop (`stop: credit or quota stop ...` in `stc designer status --work <WORK>`): report it; after a new go, `stc designer resume --work <WORK> --designer codex --go`.
6. Report: `stc designer status --work <WORK>` (designed, gate exceptions with the rules they fail, infeasible, no_alternative, not reached), tokens per batch from the state file, and the archive counts (`stc archive query --level occurrences -p archive=stc_add -p brief=<BRIEF> --count`). New drawings are committed only with `stc archive commit` when the user asks.

## Any other designer (model-agnostic)

The run folder is self-contained: any agent can be the designer. `stc designer prepare --brief <BRIEF> --record <C> --kind V1|alternatives --out <RUN>` writes one folder; the designer reads `<RUN>/prompt.md`, works only inside `<RUN>/designs/<record>/`, and checks with `python check.py brief <record>` and `python check.py check ../designs/<record>/<variant>.layout.json [--final]` from `<RUN>/scripts/`. Then `stc designer finalize --run <RUN>` gives the verdicts and `stc designer import-spool --run <RUN>` adds every checked drawing to the archive (record the designer and model: they come from `run.json`, written at prepare).

## What the checker enforces (for reading its output)

The rule set `base-2026-10-13` (R12 entrance: exactly 2 consecutive cell sides on the door wall `d`; DOOR version 2: every interior door exactly 2 consecutive collinear cell sides of the wall the two rooms share; R13: every room except an Open kitchen zone has exactly one door; R1 to R11 as before) and the gate D1 (a) (every furnished room complete, apartment score at least 90, the `TARGET` line). **The entrance is required** (decisions AR30, AR31): a drawing without an entrance entry (no door with `"from": "entrance"`) fails R12 (`no_entrance_entry`), although the rule set alone would judge it with the building's default door. The library judges it the same way: a new drawing without an entrance gets no default door, fails R12 under every rule set with R12, is never a library interior, and the composer refuses a recipe that names it; it is still archived. Tell the designer to draw the entrance as 2 consecutive cell sides on the door wall `d`. New drawings are judged as drawn: their doors are never inferred (AR28) and never moved to 2-cell positions (AR31), so a 1-cell interior door stays a DOOR version 2 failure. Alternatives also need a cell agreement below 0.85 with every reference (`ALTERNATIVE ACCEPTED`). At most 5 checked drawings per variant (`CHECK LIMIT REACHED`, exit 3); each check at most 30 s (a timeout is logged as rejected, exit 4). Shared files: `plugin/shared/` (templates, checker entry point, `rules.md`, `archive_query.md`).
