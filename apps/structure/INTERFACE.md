# Structure model service: interface

Written for the clients of the structure model: the studio (`stc.structure.client`), the Apartment Mix (`apps/mix`) and this app's page. The studio's structure client and the Mix's scores worker use it as described here.

## The service

- One process, `apps/structure/server/service.py`, in `local\envs\structure` (Python 3.12.1, torch 2.8.0+cu128), on `127.0.0.1:8775` only. It is Structure Check's server and the only process on the machine that loads the structure model: one model on the GPU, shared by every client. It runs whether or not the page is open; the launcher starts it (`app.json`), a client never starts it itself.
- **The model** is the FEM_Surrogate engine (pin 62cafca) as the studio runs it: the studio's own worker `stc/src/stc/structure/worker.py` with its `vendor/` copies (`surrogate`, byte for byte the engine's; `stbridge`, the bridge), loaded by file path, unchanged, and called in this process. So every result equals what the studio's own worker gives for the same request: checked on the studio's stored structure and fill runs in `local\studio\projects` (measures, units, walls, slab cells equal; `server/test_service.py`).
- The model loads at start, in the background: about 2 s, about 60 MB on the card (300 MB at the peak of a run). Every route answers at once while it loads; jobs wait and start when it is ready.
- One job at a time on the model, in the order they came. Several clients at once work: tested with a studio-like client (12 Walls and fill runs) and two Mix-like clients (12 batches of 12 outlines) overlapping, every answer equal to the one given alone, longest wait 1.7 s for a run and 0.5 s for a batch (`test_two_clients_at_once`). On the card a full Walls run takes 0.1 to 0.6 s, a fill with reloop 0.4 to 1.6 s, one outline measure about 10 ms. On the CPU (`--device cpu`) about 40 times slower.
- Device: `--device auto|cpu|cuda` (or `STRUCTURE_DEVICE`) is the service's setting for every job; the `device` field of a request is not followed (one model on one device). The result's `engine.device` says where it ran.
- Engine per job: `"engine": "stbridge"` (default, the model) or `"standin"` (the studio's stand-in: no torch, made-up numbers, named as such), so a client's tests can use the service without the model.
- `POST /api/shutdown` (localhost only) or Ctrl+C: the job on the model is cancelled at its next step, the process ends.

## Routes

All bodies JSON, UTF-8, only from 127.0.0.1. The request and result formats are the studio's, `stc/src/stc/structure/formats.py` (`stc-structure-request@1`, `stc-structure-result@1`, `stc-structure-error@1`, `stc-structure-outlines@1`, `stc-structure-outlines-result@1`); the service checks every request with that module's `request_problems`.

### `GET /api/health`

Always 200, at once:

```json
{ "ok": true, "app": "structure", "gpu": true, "model": "ready", "error": null,
  "engine": { "name": "FEM_Surrogate", "pin": "62cafca", "bridge": "stbridge (stc vendor copy)",
              "manifest_sha256": "45d35e7f...", "weights_sha256": "275f0c21...", "device": "cuda", "device_setting": "auto",
              "gpu_name": "NVIDIA ...", "torch": "2.8.0+cu128", "load_s": 1.8 },
  "queue": { "jobs": 0, "running": null, "runs": 12, "outlines": 3, "predictions": 1, "cache_hits": 3 },
  "options": false, "pid": 66588 }
```

`model`: `loading`, `ready`, `failed` (`error` says why; `ok` is then false). While a job runs or waits, `activity` (for the launcher): `{"busy": true, "text": "Estimating the structure of 12 options", "text_de": "Das Tragwerk von 12 Varianten wird abgeschätzt", "progress": 0.4, "queue": 2, "since": "<iso>"}`; left out when idle. Health answers within about 0.1 s while a job runs (tested). `options`: whether `POST /api/structure/options` can answer (below). Not running at all: the connection is refused; a client says "not available".

### `GET /api/routes`

`{"routes": ["POST /api/structure/runs", ...]}`: what this service offers (as the studio's own route list).

### `POST /api/structure/runs`: a full structure run (the Walls step, a fill)

```json
{ "request": { "format": "stc-structure-request@1", ... }, "client": "studio", "engine": "stbridge",
  "folder": "D:\\...\\subdivisions\\S6\\structure\\R5" }
```

Answer 202 at once: `{ "run": "r-00012-a1b2c3", "state": "queued", "position": 0, ... }` (the run's view, below). 400 `bad_request` with `problems` (the format module's sentences) when the request is not valid.

- `folder` (optional, absolute): the service writes the run's files there, the same files the studio's worker writes today: `request.json`, `progress.json`, `live.jsonl`, `result.partial.json` (after every stage but the last), `result.json` (the result or an error document). So the studio's `state`, `result`, `partial` and `live` can keep reading its run folder as they do now. Without `folder` the files go to the service's own `.state\runs\<run>` and are read through the routes below.

### `GET /api/structure/runs/{run}?wait=S`

```json
{ "run": "r-00012-a1b2c3", "kind": "run", "client": "studio", "engine": "stbridge",
  "state": "running", "position": null, "stage": "thin", "done": 41, "total": 120,
  "message": "checking which walls can be left out: 41 of 120", "seconds": 0.21, "error": null, "folder": "D:\\..." }
```

`state`: `queued` (`position`: jobs ahead), `running`, `done`, `failed` (`error`: the worker's own sentence, as in its error document), `cancelled`. `stage`, `done`, `total`, `message` are the worker's progress (plain words for people). With `wait` (seconds, up to 30) the call returns as soon as the state or the progress changes (long poll). Runs are kept 30 minutes after they end.

### `GET /api/structure/runs/{run}/result`, `.../partial`, `.../live?since=K`

The run's `result.json` (an `stc-structure-result@1`, or the `stc-structure-error@1` of a refused or failed run), its `result.partial.json`, and its live lines `{ "lines": [ {seq, kind, ...} ] }` with `seq` above K (the worker's `live.jsonl`). 409 while there is no such file yet, 404 for an unknown run.

### `POST /api/structure/runs/{run}/cancel`

Body `{}`. A queued run is taken out of the queue; a running run stops at its next step (the worker reports progress on every step). Either way `result.json` becomes `{"format": "stc-structure-error@1", "error": "the structure run was cancelled", "unit": null}` and the stages finished stay in `result.partial.json`. Answer: `{"cancelled": true, ...the run's view}`.

### `POST /api/structure/outlines`: the outline measures of many requests (the ranking)

```json
{ "runs": [ { "key": "<sha or index>", "request": { "format": "stc-structure-request@1", ... } } ], "client": "studio" }
```

Answers when done (a few ms per request): the `stc-structure-outlines-result@1` of the studio's worker, `{ "format": "...", "runs": { "<key>": { "state": "done", "outline": {max_util, p99_util, mean_util, overloaded_px, max_disp, wall_m}, "engine": "stbridge", "seconds": 0.009 } | { "state": "failed", "error": "..." } } }`. Each request is predicted alone, exactly as the worker's `outlines` does, so the numbers are the same. Answers are kept in memory by request sha (engine and request without `export.exportedAt`, as the studio's ranking keys them), so asking again costs nothing.

### `POST /api/structure/options`: the structure score of a mix's options (for the Mix)

```json
{ "doc": { "format": "apartment-mix-layouts", "options": [ ... ], ... }, "indices": [0, 3, 7], "client": "mix" }
```

Answer: `{ "engine": "stbridge", "options": { "0": { "state": "done", "outline": {...}, "engine": "stbridge", "seconds": 0.01, "value": 0.6834 }, "5": { "state": "not available", "why": "the option has no floors", "why_code": "no_floors", "value": null } } }`. Per option the bare subdivision is measured (every unit, no interior: the outlines' walls) and `value` is the studio's structure score of it (mean of the highest and the typical load's parts, 1 up to a utilisation of 1, then 1 over the utilisation). `outline.max_util` is the highest load, `outline.p99_util` the typical high load.

The answer is keyed by the doc's option index with `{state, value, why}` like the studio's `mix_scores` structure field (`why` when the state is not `done`, in English, with `why_code` beside it for a page that says it in its own words: `no_floors` the option has no floors, `failed` the estimate failed, `why` then carries the engine's error). The request and the score come from `stc/structure/options.py` (`structure_request`, `structure_value`; studio 0da0c2b), the one copy the studio's ranking also uses, loaded by file path. Should that file be missing the route answers 501 `not_available` and health says `"options": false`. Engine names stay `stbridge` and `standin`: they are part of the studio's request sha.

### `POST /api/structure/predict`: one prediction of the walls as placed (this app's page; any client)

Body: `{ "request": stc-structure-request@1, "client": "..." }`. Every unit with `fixed` gets that candidate's walls (`walls` when given, else its room borders); no stage runs (the request's `stages` are checked but not run). Answer within a few ms on the card:

```json
{ "format": "structure-prediction@1", "engine": {"name": "stbridge", "device": "cuda", "torch": "..."},
  "measures": { "outline": {...}, "placed": {...} },
  "units": [ ... as in the result ... ],
  "storeys": [ { "storey": 0, "walls": [ {a, b, kind, load_bearing, util} ], "slab": [ {x, y, util, excluded, disp} ] } ],
  "roof": { "slab": [ ... ] }, "warnings": [], "seconds": 0.012 }
```

`disp` is the slab's displacement (the engine's channel of that slab level, after `to_real`; the engine documents it as mm, but the unit is not settled: use it only relative, see `MODEL_CARD.md`); everything else as in the result format.

### `POST /api/structure/check`: a building as drawn, with the model's suggestions (this app's page)

Structure Check's own question (format `structure-check@1`, code `server/check.py`): no export, no apartments, the building straight into the model's raster.
Body: `{"building": {"outline": [[x, y], ...], "floors": 1..5, "supports": [[x, y], ...], "cores": [[[x, y], ...], ...]}, "walls": [{"storey": 0.., "a": [x, y], "b": [x, y]}, ...], "suggest": {"add": 5, "remove": 5, "length": 2.5, "gap": 2.5}?, "client": "..."}`; metres on the 0.625 m grid, walls orthogonal.
The facade (the outline) and the cores' walls stand on every storey; a support off the outline goes to its nearest outline node.
Answer: `measures` (max_util, p99_util, mean_util, overloaded_px, over_m, max_disp_mm (the name is the engine's, the unit is not settled), wall_m, smooth), `storeys` (levels 0..floors, the last the roof slab): `slab` cells `{x, y, u, d}` (lower-left corner, utilisation, displacement) and `walls` sides `{a, b, u, role}` (facade, core, interior), `supports` as placed, `warnings`, `seconds` (encode, predict, all).
With `suggest`: one backward pass of the smooth stress measure (softplus(10 (u - 0.8)) / 10 over loaded pixels, the engine's thin.py) rates every wall that could be added (from wall to wall on a grid line, on one storey or stacked on all; at least `length` metres long and `gap` metres from every parallel wall alongside it and from the slab's edge, so the walls leave rooms between them) and every drawn wall piece that could go; the best 24 of each are checked exactly; `add` and `remove` list `{storeys, a, b, m, est, exact, measures}` sorted by the exact change of the measure; `field` the gradient per side `[storey, ax, ay, bx, by, value, present]`.
Timing on the Mix's 40 x 13.75 m preset: 5 ms the model, about 90 ms the whole answer, about 0.3 s with suggestions.

## Errors

`{"error": {"code": "...", "message": "..."}}`: 400 `bad_request` (with `problems` for a request), 403 when not from this machine, 404 `unknown_run`, 409 `no_result` while the run has not written that file, 501 `not_available` (options, above), 503 `model_failed` when the model could not load, 503 `not_done` when a synchronous answer (outlines, options, predict, check) is not ready in time. The time a synchronous request may take counts from its job's start: waiting in the queue behind other clients' jobs does not use it up (at most 600 s queued). The message says what happened in words.
When nothing answers on the port, the studio's client says: "the structure service is not running (nothing answers at <url>): start it from the launcher".

## How the studio's client uses it

`start(request, run_dir)` posts `runs` with `folder = run_dir` and writes `run.json` with `{"service": "http://127.0.0.1:8775", "run": <id>, "engine", "started_at", "budget_s"}`; `state` asks `GET runs/{run}` (or, when the service is gone, reads the folder: a result there is final, no result is `failed` with "the structure service is not running"); `result`, `partial`, `live` read the folder as today; `cancel` posts `runs/{run}/cancel`. `start_outlines` posts `outlines` (in a thread, writing the answer to the run folder's `result.json`) or the ranking calls `outlines` directly. `available()` is `GET /api/health` with `model` not `failed`; the stand-in stays local for tests (or `engine: "standin"` here). `keep_warm`, `warm_up` and `stop_warm` become no-ops.
