# Structure Check

A demonstrator of the research project SpatialTimber: draw the walls of a multi-storey timber building and see at once how hard every wall and slab works, and which wall would help most.
The estimate comes from a neural network trained on finite element simulations (the SpatialTimber Structure Surrogate, see [MODEL_CARD.md](MODEL_CARD.md); weights and card on Hugging Face: [Bauhaus-InfAU/SpatialTimber-StructureSurrogate](https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate)).
It is an estimate for comparing options early in design, not a structural verification.

The app has two parts:

- **The structure service** (`server/`, Python, port 8775): loads the model once and answers every client on this machine: this app's page, the SpatialTimber design studio and the Apartment Mix. It also serves the built page. Its routes are in [INTERFACE.md](INTERFACE.md).
- **The page** (`web/`, React, TypeScript, Vite): the building, the walls drawn on its floors, the result in 2D and 3D, "Ask the model" and "How it works". It uses the shared look in `ui/`.

## What it needs

- Python 3.12 with the packages of `setup/requirements-structure.txt` (torch with CUDA, numpy, scipy). `setup/bootstrap.ps1 -Structure` makes this environment in `local/envs/structure`.
- The model's inference code, `stc/src/stc/structure/vendor/surrogate`, and the studio's structure worker next to it (both in this repository). The service loads them by file path.
- The weights, `best_model.pth` (167 MB, sha256 `275f0c2155149b5335e9782db9f764ce7f6d3e134c701f0bbd77f6138a1471df`), the checkpoint the service loads. Download it from the model repository on Hugging Face, [Bauhaus-InfAU/SpatialTimber-StructureSurrogate](https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate) (https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate/resolve/main/best_model.pth), into `local/models/fem_surrogate/best_model.pth`, or point `STC_SURROGATE_WEIGHTS` at the file. The repository also has `model.safetensors`, the same weights alone, for use outside this app; `server/export_safetensors.py` makes it from the checkpoint and checks it.
- Node.js and the workspace's packages (`npm install` at the repository root) for the page.
- A CUDA GPU is used when there is one; on the CPU everything works about 40 times slower.

## Starting it alone

From `apps/structure`, with the structure environment's Python:

```
python server/service.py                      # 127.0.0.1:8775, device auto
python server/service.py --device cpu         # or STRUCTURE_DEVICE=cpu
python server/service.py --port 8780          # or STRUCTURE_PORT
```

The model loads in the background in about 2 s; `GET /api/health` says `"model": "ready"` when it is in.
The service listens on 127.0.0.1 only and answers only this machine. `POST /api/shutdown` or Ctrl+C ends it.
One service per port: a second start on a port that already has a listener ends at once with exit code 3 and loads no model.

The page, from the repository root:

```
npm run build --workspace @spatialtimber/app-structure    # into web/dist, served by the service at http://127.0.0.1:8775/
npm run dev --workspace @spatialtimber/app-structure      # or: a dev server on http://127.0.0.1:9775/, /api sent to 8775
```

In the full ensemble the launcher starts the service from `app.json`.

## The API

All under `/api/`, JSON, from 127.0.0.1 only; the full description with examples is [INTERFACE.md](INTERFACE.md).

| Route | What it does |
|---|---|
| `GET /api/health` | the service and the model: loading, ready or failed; the engine, weights hash, device; what it is doing |
| `GET /api/routes` | the routes offered |
| `POST /api/structure/check` | this page's question: a building as drawn (outline, floors, supports, cores, walls; `facade: false` leaves the facade walls out), the utilisation of every wall piece and slab cell, the building's measures, and with `suggest` the walls that would help most to add or could be taken out |
| `POST /api/structure/predict` | one prediction of a studio request with the walls as placed |
| `POST /api/structure/runs` | a full structure run of the studio (walls, then thinning), queued; `GET .../runs/{run}`, `.../result`, `.../partial`, `.../live`, `POST .../cancel` follow it |
| `POST /api/structure/outlines` | the outline measures of many studio requests, for ranking |
| `POST /api/structure/options` | the structure score of Apartment Mix options |
| `POST /api/shutdown` | ends the service |

One job runs on the model at a time, in the order they came; health and the other routes answer at once while it runs.

## How "Ask the model" picks a wall

On the page a wall is an object: a floor, a start and an end (a wall drawn on every floor is one object per floor). The server turns the walls into 0.625 m grid steps, which is what the model reads. Facade and core walls are never suggested for adding or taking out.

Both directions work the same way: list the candidates, rate all of them with one backward pass of the model (the gradient of a smooth overload measure), predict the best 24 again in full, and rank those by the real change. The page shows the best one; "Keep adding" and "Keep taking out" repeat this round by round.

Adding (`server/check.py`, `_spans`):

- A candidate is a straight wall on a free grid line inside the slab, from wall to wall: it runs until a crossing wall or the slab's edge stops it.
- It is offered on each floor where the line is free, and also on all floors at once where it is free on all.
- Room rules: it is at least 2.5 m long and keeps 2.5 m from every parallel wall alongside it (drawn, core or facade) and from the slab's edge, so the walls leave rooms between them. The request can change both (`suggest.length`, `suggest.gap`).
- "Add it" adds the candidate as a new wall on each of its floors.

Taking out (`server/check.py`, `suggest`, with the engine's `stbridge.thin.pieces`):

- A candidate is a stretch of a drawn wall on one floor, between two junctions: the drawn walls are cut wherever another wall meets them or the line has a gap. A 40 m wall met by three cross walls is four candidates.
- A stretch goes whole or not at all, and on one floor only; whole drawn walls and all floors at once are not offered.
- The rank is how little the overload rises without the stretch, not how little the stretch carries: a busy stretch can come first when the walls around it take over its load.
- "Take it out" cuts the stretch out of the wall object, which is then gone, shorter or split in two. A short stub can be left over; no rule removes it.

## Tests

```
npm test --workspace @spatialtimber/app-structure          # the page: its model of the building and a smoke test (node:test)
npm run typecheck --workspace @spatialtimber/app-structure
python -m pytest server/test_service.py -q                 # the service, against a running service (STRUCTURE_URL, default http://127.0.0.1:8775)
```

The service tests check health, bad requests, prediction, the check with suggestions, the stand-in engine, cancelling, two clients at once, the activity report and that a second service on the same port is refused.
Where studio runs are stored on the machine (`local/studio/projects`), they also run them again and require the same result as the studio's own worker; without them that part is skipped.

## Other files

- `app.json`: what the launcher reads (name, port, health, start command).
- `mock/howdata.py`, `mock/howfig.py`, `mock/data2.py`: write `web/src/howData.ts` and `web/src/howFigure.ts`, the real model answers behind the drawings of "How it works". Run them with the structure environment's Python while the service runs.
- `web/src/how.tsx`, `web/src/howDraw.tsx`: the "How it works" page and its drawings.

## Licence

The demonstrator code is under the Apache 2.0 licence of this repository. The model weights are under the Apache 2.0 licence too.
