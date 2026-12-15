# Layout Generator

A demonstrator app of the SpatialTimber research project. You draw the outline of one apartment and ask for a number of rooms. A trained image model paints a room layout into it, and the project's floor-plan code turns each painting into a plan with walls, doors and windows, checks it, furnishes it and measures it against an archive of real apartments.

## What it does

- **Draw:** an outline on the 0.625 m grid, each side an outer or an inner wall, an entrance zone on an inner wall, and optional support points on the outer walls (where inner walls may meet the facade).
- **Generate:** the model (Apartment_Generators 0.5.0, Final Model v1: FLUX.1-schnell with a Spatial Condition-LoRA, K4 Count tokens and ILI Global) paints a 64 × 64 grid of room labels in eight steps, about 3.4 s a layout on the GPU.
- **Raw and Processed:** every design is shown as painted (Raw) and as a plan (Processed). Processing uses `stc.floorplan` (conversion, repair, the plan rules, ranking) and `stc.archive.interiors` (furnishing and measures).
- **Compare:** the selected design's measures (furniture fit, efficiency, daylight, windows, walk-through rooms, wet rooms on the facade, shafts) against the archive's apartments of the same type, with a range on each measure brushed onto the plan and the list.
- **How it works:** a page in the app explains the inputs, the model, its training data, the processing and the limits, with drawings and a real example run.

Nothing is saved: one session in memory, and Start over clears it.

## Parts

- `web/`: the page (React, TypeScript, Vite) built with the shared look `@spatialtimber/ui`.
- `server/`: the app's server and the resident model service in one Python process on 127.0.0.1:8773 (see `server/README.md`).
- `INTERFACE.md`: the HTTP interface, both the model service (used by this page and by the Design Studio) and the page's own routes.
- `app.json`: what the launcher reads (name, port, health, start command).

## Start it alone

Requirements: the hub's environments set up by `setup/` (`local/envs/ag050` for the engine, `local/envs/stc` for the processing workers), the engine `repos/SpatialTimber-Apartment_Generators` at the pin of `setup/repos.lock.json` with its model resources listed in `local/models/ag/resources.json` (the service's `--resources` option), and a GPU with about 25 GB free.

```powershell
# the server and the model service (loads the model once, about 60 s)
cd apps/layout
..\..\local\envs\ag050\python.exe server\service.py        # --port, --no-model, --state

# the page in development, from the hub root: http://127.0.0.1:9773/ (sends /api to 8773)
npm run dev --workspace @spatialtimber/app-layout

# or a build the server serves at http://127.0.0.1:8773/
npm run build --workspace @spatialtimber/app-layout
```

`GET /api/health` answers at once; `model` turns from `loading` to `ready` when the model is on the card. `POST /api/shutdown` (localhost only) or Ctrl+C frees the card and ends the process. Run-time state goes to `apps/layout/.state/` (not in git); the engine's own state folder is never written.

## API

All routes are in `INTERFACE.md`. In short:

- `GET /api/health`: state of the service, the model and the workers, and what is being generated.
- `POST /api/model/prepare`, `POST /api/model/jobs`, `GET /api/model/jobs/{job}`, `POST /api/model/jobs/{job}/stop`: the model service: an apartment-mix-layouts export in, samples of labels with the engine's verdict out.
- `GET /api/app/state`, `POST /api/app/run`, `POST /api/app/stop`, `POST /api/app/outline`, `POST /api/app/reset`, `GET /api/app/archive`: the page's session.

## Tests

```powershell
# page: typecheck, build, smoke test
npm run build --workspace @spatialtimber/app-layout
npm test --workspace @spatialtimber/app-layout

# service, on CPU (model not loaded); --gpu also loads the model and runs one job against a stored reference
..\..\local\envs\ag050\python.exe server\test_service.py

# the page's side: outline to export and brief on CPU; --live runs designs on the running service
..\..\local\envs\stc\Scripts\python.exe server\test_app.py
```

## Where the model comes from

The engine is SpatialTimber Apartment_Generators 0.5.0, used through its own code and never edited. Its model, Final Model v1 (step 23,805), adapts the frozen FLUX.1-schnell image model by Black Forest Labs with three parts the project trained: a Spatial Condition-LoRA (rank 32) for the outline picture, K4 Count tokens and ILI Global for the number of bedrooms (133.9 M learned parameters). It was trained on 1,987 apartments cut from 500 floors of a manually cleaned subset of Swiss Dwellings (Archilyse AG), on the 0.625 m grid. The method is described in "Modular Cross-scale Residential Layout Generation with Performance-aware Control", eCAADe 2026, https://doi.org/10.52842/conf.ecaade.2026.1.261. The trained weights are on Hugging Face under Apache-2.0: https://huggingface.co/Bauhaus-InfAU/SpatialTimber-LayoutGenerator (its model card is `MODEL_CARD.md` here).
