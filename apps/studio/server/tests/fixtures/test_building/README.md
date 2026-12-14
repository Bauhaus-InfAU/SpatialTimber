# The test building (T022, H261)

The architect's test building `test_26-11-24` (subdivision S1: 21 apartments on three floors, B1's contour 40 x 13.75 m, the master criteria files unchanged), as the app needs it to fill: `project/` holds `project.json`, the four brief files, `subdivisions/S1/subdivision.json`, its `export.json` and each apartment's `brief.json`. No designs, fills, structure runs, chat, caches or scratch: every candidate comes from the archive.

Where it came from: `scratch/serve_v29_test/projects/two` (a copy of `scratch/H226/run/test_26-11-24`, filled 21 of 21 by version 29, 8495794a, on 26 November 2026; its fill record `subdivisions/S1/fill/F2.json`).

`expect.json` is what the stages give on this archive and these tools, and what `tests/integration/test_app_building.py` holds them to: per apartment the complying candidates with their tier and the interior chosen (the fill F2's choice; where F2 chose a design of the project's first fill J1, which this fixture does not hold, the archive interior J1 placed, which has the same walls), the 21 placed designs (plan geometry, the interior and symmetry placed, the check outcome), what the app shows for the placed building (`perf.rows`), and the hashes of the engine's request. Its `made` block says under which archive state (`archive_state`), tools stamp (`tools`), furniture set and commit it was made.

Made again, by hand, from a filled project (the choice of its newest fill, or `--run`):

    PYTHONPATH=src .venv/Scripts/python.exe tests/integration/app_building.py --from <filled project> --run F2

It rewrites `project/` and `expect.json` and prints what changed (fixture files, per apartment the candidates gained or lost, a changed choice, placed design, the checks, the request). Run it only when the archive or the criteria changed on purpose (an import, a removal, a new rule set); a red test after an unintended change is a finding, not a reason to make the expectation again.

What a reviewer of a changed `expect.json` looks at, in this order: `made.archive_state` and `made.tools` (the reason it changed); every candidate lost per apartment (an interior gone from the archive, or no longer complying: is that meant?); a changed `chosen` (only when the chosen interior was lost, then the new choice must come from a fill of the app, not by hand); in `placed.designs` any `check` with `valid` or `target` false or changed `rules`; in `checks` the Check row's counts (all 21 counted and valid today) and the measures rows; `request.sha256` changes whenever a candidate changes and alone means nothing more.
