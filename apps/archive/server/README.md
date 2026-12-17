# Server of Apartment Archive

A thin adapter to the engine (stc, in the hub's environment `local/envs/stc`) and to the archive (read-only).

Start, from `apps/archive`: `..\..\local\envs\stc\Scripts\python.exe server\server.py` (the command in `../app.json`).
It listens on 127.0.0.1:8771 only and serves the built page (`../web/dist`) at `/`, or a 503 note if the page is not built.
The archive's place comes from `STC_HOME` (default `<hub>\archive`). The engine's caches go to `STC_SCRATCH` (default here `apps/archive/.state/stc`). The parsed archive is cached in `.state/archive_index.pkl` and rebuilt when `facts.sqlite` changes.
It starts no child processes and uses no GPU.

## Files

- `server.py` the HTTP server and its routes.
- `data.py` the archive: one summary row per interior (the measures the plot reads) and one interior's plan for the drawing.
- `measures.py` the measures beyond the stored ones (efficiency, daylight of the day rooms, walk-through rooms, the kitchen, wet rooms on the facade, shafts), by stc's own tools, and what the selected plan draws for each.
- `match.py` the visitor's outline: its check, the interiors with the same outline, and the engine's search as a background job.
- `test_server.py` tests against the real archive and engine.

## Routes

- `GET /api/health` gives `{ok, app: "archive", engine: {name, archive, furniture_set, tools_stamp, interiors}, gpu: false}`. While it measures or searches it adds `activity` with `text` and `text_de`.
- `GET /api/texts` gives the server's sentences by code, `{en, de}` from `server/text/en.json` and `de.json`. An outline the server refuses answers 400 with `{error, code, params}`; a refused fit has `reason`, `reason_code` and `reason_params`. The English words stay as they were; the page says them in German from the code (ui rule 32). The reasons that come from stc (`outline.engine`) stay English until stc has its own codes.
- `GET /api/interiors` gives `{meta, rows}`, one row per interior: id, type, area, rooms, furn, hall, win, fac, outline, and the new measures eff, day, walk, kitchen, wet, shafts with the rooms each concerns (null while `meta.measures` is not `ready`).
- A row carries `made` {designer: agent or human, model, time} when the interior came into the archive from the Design Studio alone (every occurrence of its drawing written by the studio's archive addition, `inputs.studio`); the page tags it "Added" and says in the panel that it is not one of the archive's original interiors. The archive's own interiors (imported archives, refill runs) carry no `made`. `meta.studio_made` counts them; read from `tables/occurrences` and `tables/lineage.jsonl` at every start.
- `GET /api/measures/<id>` gives what the selected plan draws: daylight cell by cell for the day rooms, the access tree with walking routes from door to door, the shafts with each fixture's shaft, the wet rooms, the kitchens (metres, y up; kept in `.state/measures/detail/`).
- `GET /api/interior/<id>` gives one interior's plan: rooms (clear-room polygons in metres, y up, with windows and scores), doors, walls, entrance wall.
- `POST /api/outline` with `{points, kinds, entrance: {seg, t0, t1}, type}` answers at once: area, cells, notes, the counts with the same outline per type, and their ids.
- `POST /api/fit` with the same body plus `drawing` (an interior id) and `t` (its last variant) fits that one interior to the outline at once, so the page can follow it while the visitor changes the outline: as drawn on its own outline, else stretched by whole 0.625 m bands when the stretch index finds that certain on every plan rule, else (a step or a notch of the outline) by whole bands plus one room grown or cut by a block (both from stc's one stretch call, `stretch_match.stretch_matches`), taken only when the full judge finds it valid (`{ok, fit, rid, job, plan, dx, dy, t, local?: {kind, room, m2}}`), else `{ok: false, reason}`. The stretched list of `/api/outline` carries those edits too (`local`); Search judges them in full. The furniture route serves the placement under `job`.
- `POST /api/search` with the same body starts the engine's search (`stc.floorplan.reuse.search`, fit "outline", source archive) and gives `{id, state}`.
- `GET /api/search/<id>` gives the state, progress and, when done, the placed and judged plans, best first. A finished search is kept for 10 minutes.
- `POST /api/shutdown` stops the server (from this machine only).

## The new measures

The measured rows of all interiors (stored measures and the further ones) are the archive's shared rows: one file under `<hub>\local\cache\archive_rows\`, named by the tools' and the archive store's stamp, read and built through `stc.archive.interiors.rows` and `build_rows` (the Layout Generator reads the same file). Build it with `..\..\local\envs\stc\Scripts\python.exe server\measures.py` (6 processes; about 23 minutes when no file of the current tools exists, seconds when only some interiors changed, since unchanged ones keep their row). A server that finds the file missing or stale builds it in the background in one process, with the furniture cached in `.state/furniture/`, and shows that in `/api/health` as `activity`.
Walk-through rooms are the engine's own (plan2 judges spaces: a hall open to the living room counts every room behind it).

## Tests

From `apps/archive`: `..\..\local\envs\stc\Scripts\python.exe server\test_server.py -v` (about 5 s; it serves on a free port, so a running server is not touched).
With `ARCHIVE_SLOW=1` it also runs one full engine search (about 45 to 60 s cold).
