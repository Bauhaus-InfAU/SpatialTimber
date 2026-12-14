# Design rounds of the model trial (T021, H193)

One command runs a round: the briefs, one Claude queue and one Codex queue side by side (one run at a time per queue, resumable), and the aggregation into results, process data, pictures and the page data of all rounds.

- `round2.json`: round 2 (ten apartments, seven models; 52 runs, 27 of them Codex). `round2-smoke.json`: the smoke round (Claude Sonnet on A1-1r and N1-1r).
- `agents.json`: the agent list of the rounds (round 1's list with effort medium, the Claude permissions of the run folder, Codex reasoning summaries on).
- `runner.py`: `python tools/rounds/runner.py tools/rounds/round2.json [--only-provider claude|codex] [--confirm-codex] [--dry-run]`. Codex runs need `--confirm-codex` (the architect's go, DP11). The runs land in `scratch/rounds/<round>/runs/<apartment>/<model>/` of the main clone; the code is this clone's `src/`.
- `briefs.py`: the briefs (round 1's copied, new shapes by the archive or the studio route of round 1).
- `aggregate.py`: `scratch/rounds/<round>/results.json`, `process.json`, `pictures/`, and `scratch/rounds/page_data.json` (round 1 from `scratch/H179` and `scratch/H190`).

What a run records itself (H193): the tools' calls (`designer/tools/calls.jsonl`), check times (`work/checks.jsonl`), the phase marks in `status.json`, the token split and meters and the agent's calls in `run.json` and `logs/designer.calls.jsonl`, and for Codex the session rollout (`logs/designer.rollout.jsonl`) with its reasoning summaries (`logs/designer.reasoning.jsonl`).
