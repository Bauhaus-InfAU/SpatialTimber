# Apartment Archive

One of the SpatialTimber demonstrator apps. It shows the project's archive of apartment interiors: 1,762 interiors, each designed by an AI model inside a given apartment outline, checked against the project's 24 design criteria and a furniture test, and measured by the project's own code.

- **Explore**: every interior as a line in a parallel coordinate plot (type, area, rooms, furniture score, efficiency, windows, daylight, walk-through rooms, kitchen, wet rooms on the facade, shafts). Drag on an axis, or on a measure's card, for a range; the interiors inside every range appear as a grid of plans, best furnished first. A picked interior opens with its furniture, where its area goes, and every measure against all interiors of its type, drawn on the plan.
- **Match an outline**: draw an apartment outline on the 0.625 m grid, mark each side as outer or inner wall and where the entrance may be. Interiors of the same outline appear at once; a search places further ones, stretched to fit, and judges each live with the plan rules and the Furnisher.
- **How it works**: the page behind the header button explains the archive step by step on one real interior (`web/src/how.tsx`).

## Layout

- `server/` the HTTP server, a thin adapter to the engine and the archive (Python). See `server/README.md` for its files, routes and the shared rows file.
- `web/` the page (React, TypeScript, Vite), built with the shared look `@spatialtimber/ui` of this repository (`ui/`).
- `app.json` what the demonstrator's launcher reads: name, title, port, health URL, start command.

## What it needs

- The engine: the `stc` library of this repository, installed in a Python environment (the demonstrator keeps it in `local/envs/stc`).
- The archive: a folder with `archive/facts.sqlite` and the archive's tables and drawings, given by `STC_HOME` (default `<repository>/archive`). The app only reads it.
- For the furniture: the Furnisher engine at the version `stc` pins (Node).
- Node 20 or later for the page.

## Start it alone

From the repository root:

```
# the server, on 127.0.0.1:8771
cd apps/archive
../../local/envs/stc/Scripts/python.exe server/server.py

# the page in development, on 127.0.0.1:9771 (sends /api to the server)
npm install
npm run dev --workspace @spatialtimber/app-archive

# or build the page; the server then serves it at http://127.0.0.1:8771/
npm run build --workspace @spatialtimber/app-archive
```

Environment variables: `STC_HOME` (the archive), `STC_SCRATCH` (the engine's caches, default `apps/archive/.state/stc`), `STC_ARCHIVE_ROWS` (the folder of the shared rows file, default `<repository>/local/cache/archive_rows`).
The server listens on 127.0.0.1 only, starts no child processes and uses no GPU. Its own state goes to `apps/archive/.state/` (not in git).

On first start without a rows file of the current tools, the server measures every interior in the background (about 23 minutes in one process; `server/measures.py` builds it with 6 processes) and reports the progress as `activity` in `/api/health`. Interiors whose plan did not change keep their row.

## API

All JSON, on 127.0.0.1:8771. Plans are in metres with y up.

| Route | Gives |
|---|---|
| `GET /api/health` | `{ok, app, engine, gpu, activity?}`; `activity` `{busy, text, progress, since}` while the rows build or a search runs |
| `GET /api/interiors` | `{meta, rows}`: one row per interior with every measure the plot reads |
| `GET /api/interior/<id>` | one interior's plan: rooms (polygons, windows, scores), doors, walls by kind, entrance wall |
| `GET /api/furniture/<id>` | its furniture: the Furnisher run on the stored plan |
| `GET /api/measures/<id>` | what the plan draws for each measure: daylight per cell, access routes, shafts, wet rooms, kitchens |
| `POST /api/outline` | `{points, kinds, entrance, type}`: the outline's check and the interiors with the same outline, at once |
| `POST /api/fit` | the same body plus `drawing` and `t`: that interior fitted to the outline (as drawn, stretched by whole bands, on a step or notch also one room grown or cut and judged in full, or not with a reason) |
| `POST /api/search` | the same body: starts the engine's search, gives `{id, state}` |
| `GET /api/search/<id>` | its state, progress and, when done, the placed and judged plans, best first |
| `GET /api/search/<id>/furniture/<result>` | the furniture of one placed result |
| `POST /api/shutdown` | stops the server (from this machine only) |

## What it reads from the archive

- `archive/facts.sqlite`: every interior's stored plan, brief and measures (read through `stc.archive.interiors`).
- The shared rows file: the measures of all interiors in one JSON file, named by the tools' stamp and the archive's state, built and read by `stc.archive.interiors.rows` and `build_rows`.
- `scratch/stretch_index/` under the archive: the stretch index for Match (read only).
- Nothing in the archive is written or deleted.

## Tests

- Server, against the real archive and engine: `../../local/envs/stc/Scripts/python.exe server/test_server.py -v` from `apps/archive` (about 5 s; it serves on a free port, so a running server is not touched). `ARCHIVE_SLOW=1` adds one full engine search (about 45 to 60 s).
- Page: `npm test --workspace @spatialtimber/app-archive` (the launcher contract) and `npm run typecheck --workspace @spatialtimber/app-archive`.

## Licence

As the rest of the demonstrator code in this repository.
