# Apartment Mix

One of the SpatialTimber demonstrator apps. You give a building (outline, stair cores, support columns, storeys) and a target mix of apartment types; the page subdivides every floor into apartments and corridors, many ways, and ranks the whole buildings it finds. Each option is scored on four measures: mix match, furnishable, shape and structure.

The subdivision is a procedure, not a trained model: the apartment mix generator (`engines/apartment-mix`, commit 0a3147a0), used unchanged. It runs in the page, in a Web Worker. The page's "How it works" explains it step by step on one real run.

## Layout

- `web/` the page: React 19, TypeScript, Vite 6, the shared look from `@spatialtimber/ui`.
  - `src/App.tsx` the frame: the building setup (ui's `useBuildingSetup`), Generate, the canvas and the two panels.
  - `src/model.ts` the building model (from `@spatialtimber/ui/building/model`), the start mix and programme, the engine's inputs.
  - `src/engine/` the engine run in a Web Worker (`run.ts`, `worker.ts`, `client.ts`) and the running animation (`preview.ts`: a second worker places the same candidates as the engine, in step with its count).
  - `src/panels.tsx` the left panel (building, target mix), the right panel (the option on the canvas with its four measure cards, the ranked options), the measure painting.
  - `src/plan.tsx` the floors on the canvas; `src/load.ts` the slab load for the Structure measure.
  - `src/how.tsx`, `src/how/` the "How it works" page; `src/links.ts` the About links.
  - `scripts/howdata.ts` writes `src/how/data.json`, the run the "How it works" page draws.
  - `tests/` the model and a headless engine run on the presets; the launcher contract.
- `server/` a small Node server without dependencies, and the scores worker: see `server/README.md`.
- `app.json` what the launcher reads (port 8772, health, start command).

## Run it alone

Needs Node 20.11.0 and, for the scores, the hub's Python environment for `stc` (`local/envs/stc`) with the project's archive.

```
npm install                                         # hub root, once
npm run build --workspace @spatialtimber/app-mix    # the page into web/dist
node apps/mix/server/server.mjs                     # http://127.0.0.1:8772/
```

For development, `npm run dev --workspace @spatialtimber/app-mix` serves the page on http://127.0.0.1:9772/ and sends `/api` to the server.

Without the Python environment set `MIX_SCORES=off`: the page then ranks by the mix match and shows the other scores as not available. Without the structure service (127.0.0.1:8775) the structure score and the slab load are not available; everything else works.

## API

On 127.0.0.1:8772, details in `server/README.md`:

- `GET /api/health` the app, the engine copy checked against its manifest, the scores worker, the structure service.
- `POST /api/scores` `{doc}` furnishable, shape and structure of a run's options, with their total and order.
- `POST /api/structure/check` the slab load of one building and its walls, passed through to the structure service.
- `POST /api/shutdown` from this machine only.

## The scores

- Mix match: computed in the page, 100 minus half the sum of the gaps between reached and target shares, in percentage points.
- Furnishable and shape: `stc.floorplan.option_scores`, in the app's own resident Python worker (`server/worker.py`). Furnishable checks every apartment against the project's archive of furnished interiors and, where the archive has none, against its interiors of another size stretched to the apartment (archive and stretched, as the Design Studio counts it; a stretched match counts half); shape reads every outline (compactness, corners, facade, depth).
- Structure: the shared structure service's FEM_Surrogate model on the bare subdivision of each option.
- Total: stc's weighted mean, furnishable 0.6, shape 0.25, structure 0.15.

## Tests

```
npm test --workspace @spatialtimber/app-mix
```

The page's model and a headless engine run on the presets (`web/tests`), then the server on port 18772 with the real scores worker on a fixture of three options (`server/test`). Typecheck: `npx tsc --noEmit -p apps/mix/web`.

## How it works: sources

The "How it works" page states only what these show:

- the engine's code and its README and update notes, `engines/apartment-mix` at 0a3147a0 (`mix.ts`, `combinations.ts`, `variants.ts`, `freeform.ts`, `placement.ts`, `snap.ts`, `frontage.ts`, `middleCorridor.ts`, `walls.ts`, `catalog.ts`);
- the engine repository's specification and method notes (`Apartment_mix_SPEC.md`, `Apartment_mix_HOWTO.md`);
- `stc/src/stc/floorplan/option_scores.py` for furnishable, shape and the total;
- `apps/structure/INTERFACE.md` for the structure score and the slab load;
- one run of the engine and the scores on the start building, written by `web/scripts/howdata.ts`.

To refresh the page's figures after a change to the engine or the scores, start the server and the structure service and run `npx tsx scripts/howdata.ts` in `web/`.
