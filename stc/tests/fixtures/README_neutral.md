# Neutral test buildings (rebuild R4)

T1-bar: a plain 32.5 x 12.5 m bar of three storeys with one stair core. T2-core: a 36.25 x 13.75 m bar of three storeys with two stair cores.
Each holds `brief/` (brief.json, brief.schema.json, subdivisions.json: the layout of a brief folder), `export.json` (the subdivision app's export, 125 options), `export.meta.json` and `stub.json` (the app's input).
`neutral_archive/` is an STC_HOME with a slice of the archive's pool: the shapes on the outlines of options 0 and 1 of both buildings, up to 12 placements per outline, their drawings, table and measure lines and blobs.
The page's tests read a copy of the two brief.json files in `apps/studio/web/tests/fixtures/briefs/`.
Made by `stc/tools/fixtures/build_fixtures.py` (with `--app` the briefs are made again by `stc brief new --app`); `neutral_manifest.json` holds the sha256 of every file, the counts and the lines that still name a paper brief.
