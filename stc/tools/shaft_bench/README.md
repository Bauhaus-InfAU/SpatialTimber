# Shaft bench (T025)

Every rule for the shaft algorithm (`src/stc/evals/shafts.py`) on one test set, timed, shown on a page where the architect marks each result right or wrong and leaves notes.

- Page: a private page "Shaft bench" (files `index.html` from `page/index.html` and `bench.json` from the run).
- Test set: `cases.py`. Five hand-made apartments (the architect's F1-01 screenshot, bath and kitchen back to back, family flat with two wet groups, open kitchen with the counter at the far wall, mirrored pair sharing a shaft), a composed 3-storey building, and every real building in `tests/fixtures/shaft_bench/building_*.json` (exported from the studio projects by H338).
- Rules: `RULES` in `bench.py`. A rule is a name, a sentence and the `params` of `analyse`. An improved algorithm gets its own rule entry (or a switch in `params`), so it stays side by side with the old one.

## Rerun and republish

1. `.venv/Scripts/python.exe tools/shaft_bench/bench.py` writes `scratch/shaft_bench/bench.json` (median of 7 runs per rule and case; each run is appended to `history` in that file, so keep the file between runs).
2. Publish `page/index.html` as `index.html` and the new `bench.json` as `bench.json` to the artifact (publish_files with slug and the live version; the db declaration carries over).
3. Commit the code first, so the bench records a clean commit (a `+` after the commit on the page means local changes to `shafts.py`).

## The architect's feedback

It is kept in the page's db, not in the repo. Read it with `db_list` / `db_query` on the slug:
- `fb/<case>__<rule>`: `{verdict: right | wrong | unsure, note, bench, commit, at}`
- `expect/<case>`: `{shafts, why}`, the count they expect
- `notes/<id>`: `{text, case, when}`

Times are on the machine that ran the bench and vary with its load (the same case can differ by 1.5 times between runs); compare runs from the same machine.
