# The H266 test brief (content id h-2ae0d03d9284)

What it is for: `tests/integration/test_brief_cli.py::test_export_designs_and_instructions`. The test exports several designs of one brief and the same buildings as instructions. With `--interiors random:<seed>` it draws one interior per apartment, so it needs at least 2 subdivisions in which every apartment has an interior the library offers. After the clean-archive removal of 2026-11-26 (IN68, IN71), the T015 brief (`../t015_brief/`) has one such subdivision; its other tests keep it.

How it was made (H266, 2026-11-26): `stc brief new --outline 15x12.5 --origin=-15,-10 --core=-8.75,-3.75,-3.75,2.5:stair-wrap --storeys 1` with the 8 supports of the T015 brief (the corners and the core's edges on both facades), `--mix 50/50/0/0/0` (1r and 2r) and `--app` (the subdivision app, headless, at the pinned commit). This is the T015 geometry (one storey of a 15 m bar, one core) with small apartments. `brief.json` and `subdivisions.json` are as the command wrote them.

How it was chosen: 17 mixes of this geometry were counted on a copy of the clean archive. None had more than 2 such subdivisions. Two had exactly 2: this one (50/50) and 0/60/40 (h-f1c871f39d1a, the T015 shapes C001 and C002 with the 3r and 2r L shapes of the other subdivision). This one was taken because more of its shapes are on the refill's 80 % list (`scratch/archive_refill/to_design.furnisher-8130eaf.json`), so design rounds add to them.

What it stands on. Of the 4 subdivisions, these two have an interior for every apartment in the library of a derived brief (`base-2026-10-13`); subdivisions 0 and 2 each have a shape without one:

| subdivision | record | type | outline (canonical key) | on the 80 % list | interiors the library offers |
|---|---|---|---|---|---|
| 1 | C004 | 1r | 0.0,0.0;6.25,0.0;6.25,6.25;0.0,6.25 | rank 8 | 1 |
| 1 | C005 | 2r | 0.0,0.0;10.625,0.0;10.625,6.25;0.0,6.25 | no | 1 |
| 1, 3 | C006 | 2r | 0.0,0.0;3.75,0.0;3.75,6.25;4.375,6.25;4.375,12.5;0.0,12.5 (an L beside the core) | no | 3 |
| 3 | C009 | 2r | 0.0,0.0;3.75,0.0;3.75,6.25;6.25,6.25;6.25,12.5;0.0,12.5 (an L beside the core) | rank 60 | 2 |
| 3 | C010 | 1r | 0.0,0.0;6.875,0.0;6.875,6.25;0.0,6.25 | rank 80 | 3 |

`stc count run --brief <this folder> --measure` gives 2 subdivisions and 21 buildings per apartment. The export of `random:<seed>` gives 2 buildings, one per subdivision. Every interior of the archive complies with the criteria in force since the removal, so a later import only adds to these.

If a removal, or a change of the library's rule set, takes these interiors away, the test stops with a message naming this folder (fewer than 2 such subdivisions). Then:

1. Count the brief again on a copy of the archive: `stc count run --brief <folder> --measure --json` with STC_HOME on the copy, and `stc library show --brief h-2ae0d03d9284 --ruleset base-2026-10-13 --shapes` for the interiors per shape.
2. Make a new brief the same way, with a mix or a core position whose subdivisions stand on shapes with interiors. Keep it at one storey and one core.
3. Never lower the test's `>= 2`.
