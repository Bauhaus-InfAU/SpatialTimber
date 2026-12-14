# stc: the library of the Design Studio and the Apartment Archive

`stc` is the Python library under the Design Studio (`apps/studio`) and the Apartment Archive (`apps/archive`). It reads and writes the archive of apartment interiors, checks a floor plan against the plan rules, measures it (daylight, furniture, circulation, shafts and more), furnishes it through the Furnisher, scores floor options and talks to the structure model. It has a command line, `stc`, and no user interface of its own.

Python 3.12, Apache License 2.0. Dependencies are pinned exactly (`pyproject.toml`, `deps.lock.json`): stored ids and measures hash file bytes, so the same inputs must give the same bytes.

## Install

In the hub's environment (`setup\bootstrap.ps1` makes it), or by hand:

```
python -m venv .venv
.venv\Scripts\python -m pip install -e "stc[dev]"
```

Clone with `core.autocrlf=false`: line endings are part of the bytes that are hashed.

## Use it

```
stc --help
stc archive query ...         the archive: query, add, export, index, health, facts, remove
stc floorplan check <plan>    one floor plan against the plan rules
stc floorplan measure <plan>  its measures
stc brief show <brief>        a brief: the apartment, its outline, its rules
stc rules show                the rule sets
```

`STC_HOME` names the data root (the archive and its caches). The archive itself, the Furnisher and the model weights are outside this folder: the hub's `setup/repos.lock.json` lists where they come from.

## Test it

```
cd stc
python -m pytest -m "not deep and not slow and not timing"    # the standard set
python -m pytest                                              # everything; tests/deep.txt lists the deep tests
```

The tests run on fixtures in `tests/fixtures` (a small neutral archive, test briefs and buildings) and never on real data; tests that need the real archive or the GPU skip themselves when it is not there.

## The code

```
src/stc/
  archive/      the archive of interiors: content-addressed blobs, tables, query, add, health
  briefs/       briefs: an apartment's outline, side kinds, entrance and type
  floorplan/    plans on the 0.625 m grid: the plan checker, compliance, measures, reuse of archive interiors,
                floor option scores (option_scores.py), the Furnisher's interface
  evals/        the measures and their families (daylight, furniture, shafts, ...) and their runs
  structure/    the client of the structure model (the Structure Check service, port 8775), its formats, the search
                that chooses interiors and the thinning of walls (vendor/stbridge: the model's own code, unchanged)
  designer/     the run folder of a design agent: brief, protocol, board, checks
  core/         code taken over verbatim from the project's earlier research code (checked by apps/studio/tools)
  deps/         the pinned dependencies and the version stamp of every stored result
  serve/        a small local explorer of the archive
  data/         rule sets, furniture sets, relabel maps
floorplan-designer/   the design rules as plain text: criteria, goals, strategies, measures, and the protocol an agent
                      follows when it designs an interior
plugin/               a Claude Code plugin: skills to query the archive, evaluate, compose a building, generate interiors
tools/                scripts around the library: refill of the archive, study and benchmark tools, design rounds
tests/                unit, integration and regression tests with their fixtures
```

## Licence

Apache License 2.0, as the hub.

Except the copied structure code under `src/stc/structure/vendor/` by Patrick Schäferling: its author, source and licence line are in `src/stc/structure/VENDOR.md`.
