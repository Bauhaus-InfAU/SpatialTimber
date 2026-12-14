# Archive queries the skills use

All through `stc` (the archive is `<STC_HOME>/archive`). The archive-first step of `generate-interiors` is `stc designer plan`, which reads the brief's library under the rule set in force; the queries below answer the questions around it.

| question | command |
|---|---|
| what is missing for a brief (V1, alternatives) | `stc designer plan --brief <B> [--ruleset base-2026-10-13] [--record <C>]` |
| interiors per shape under a rule set | `stc library show --brief <B> --ruleset <R> --shapes --no-measure` |
| drawings added by designer runs | `stc archive query --level occurrences -p archive=stc_add [-p brief=<B>] --count` |
| by model or designer | `stc archive query --level occurrences -p model=<model> --count`; `-p designer=<kind>` |
| by prompt template | `stc archive query --level occurrences -p "prompt~V1.md" --count` |
| placements failing a rule | `stc archive query -r base-2026-10-13:R13=fail --count` (STATE pass, fail, nc, na) |
| by measure | `stc archive query -m "apartment.furnisher.score>=90" -m "room.area_m2<9" [--quant all]` |
| by status | `stc archive query -s gate_exception --status-ruleset <R>` (`!` negates) |
| one interior in full | `stc eval run <pl_id> --ruleset <R>` |
| provenance as a table | `stc archive export --out <file.csv> [-p ...]` |

Provenance filters (`-p FIELD=VALUE`, `~` for contains): model, prompt, ruleset, derivation, project, brief, designer, tool, archive, source. The stored event fields of `provenance_schema` 1 are listed in `docs/provenance.md` of the clone (who, inputs, requirements, run, outcome, lineage, project). Measure paths: `src/stc/evals/measures/paths.json` of the clone.
