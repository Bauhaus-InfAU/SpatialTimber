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

## Tests

```
npm test --workspace @spatialtimber/app-structure          # the page: its model of the building and a smoke test (node:test)
npm run typecheck --workspace @spatialtimber/app-structure
python -m pytest server/test_service.py -q                 # the service, against a running service (STRUCTURE_URL, default http://127.0.0.1:8775)
```

The service tests check health, bad requests, prediction, the check with suggestions, the stand-in engine, cancelling, two clients at once and the activity report.
Where studio runs are stored on the machine (`local/studio/projects`), they also run them again and require the same result as the studio's own worker; without them that part is skipped.

## Other files

- `app.json`: what the launcher reads (name, port, health, start command).
- `mock/howdata.py`, `mock/howfig.py`, `mock/data2.py`: write `web/src/howData.ts` and `web/src/howFigure.ts`, the real model answers behind the drawings of "How it works". Run them with the structure environment's Python while the service runs.
- `web/src/how.tsx`, `web/src/howDraw.tsx`: the "How it works" page and its drawings.

## Licence

The demonstrator code is under the Apache 2.0 licence of this repository. The model weights are under the Apache 2.0 licence too.
