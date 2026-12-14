# Shape study

A study over many runs of the apartment mix engine: which apartment shapes (outline and type) its subdivisions produce, how often, and which of them an accepted interior already serves.

- `shape_study.py`: the whole study as one command; every step can be resumed. `python tools/study/shape_study.py --help` lists the options.
- `catalogue.py`: reads a folder of engine exports, derives the shapes of every setup and writes `shapes.json` and `summary.json`.
- `steps.py`: the steps after the catalogue (compliance, screen, list, compare, fit).
- `fit.py`: which shapes without an interior of their own are served by an accepted interior of another arrangement of the same outline and type, placed with the archive's own placement rule.

The inputs (engine exports, an archive) are not part of this repository.
The results of the study are not published here.
