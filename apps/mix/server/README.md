# Server of Apartment Mix

A small Node server (no dependencies), `server.mjs`, on 127.0.0.1:8772.

Start (hub root, Node 20.11.0): `node apps/mix/server/server.mjs`. Build the page first: `npm run build --workspace @spatialtimber/app-mix`.

The engine (`engines/apartment-mix`, commit ec84f0d5) does not run here: it runs in the page, in a Web Worker, bundled at build time from the hub's runtime copy (`web/src/engine/`). At start the server checks that copy's source files against the engine's `manifest.json` and refuses to start when they differ.

Routes:

- `GET /api/health`: `{"ok": true, "app": "mix", "engine": {...}, "gpu": false, "scores": {"ready", "why"}, "structure": {"url", "answering"}, "workers": [...], "activity": {...}}` (activity only while scoring).
- `POST /api/scores` `{doc}`: furnishable, shape and structure of the options with total and rank, from the Mix's own resident worker `worker.py` (in `local\envs\stc`: `stc.floorplan.option_scores` for furnishable and shape, the shared structure service on 8775 for structure, stc's `total_of` and `rank`; no other app, no GPU in the Mix); 503 `{why}` while the worker or the module is not available. Health shows `scores {ready, why}`.
- `POST /api/structure/check` `{building, walls, client}`: passed through to the structure service (`/api/structure/check`, its own question for a building and its walls); the page sends the option on the canvas, its apartment outlines as walls per storey, and draws the slab load it answers. 503 `{why}` when the service does not answer.
- `POST /api/shutdown`: from this machine only, ends the server.
- everything else: the built page from `../web/dist`.

Environment: `MIX_PORT`, `MIX_STRUCTURE_URL` (default http://127.0.0.1:8775), `MIX_ENGINE_DIR`, `MIX_STC_PYTHON` (default `local\envs\stc\Scripts\python.exe`), `STC_HOME` (default `<hub>\archive`), `MIX_SCORES=off` (no worker).

Tests: `npm test --workspace @spatialtimber/app-mix` (the page's model and engine run on the presets, then this server on port 18772 with the structure service pointed at an unused port and the real scores worker on a fixture of three options).
