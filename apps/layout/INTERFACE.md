# Layout model service: interface

Written for the clients of the layout model: this app's page and the studio (`apps/studio`). Draft 1, 2026-12-12, by the layout session; agreed with the studio session before it is built against. Changes go through the layout session.

## The service

- One process, `apps/layout/server`, in `local\envs\ag050`, on `127.0.0.1:8773` only. It is the layout app's server and the only process on the machine that loads the layout model. Each model on the machine is loaded once by its own resident service and stays loaded. It runs whether or not the page is open; the launcher starts it (`app.json`), a client never starts it itself.
- **The model loads at start**, in the background (about 52 s, about 25 GB on the card). Every route answers at once while it loads; generation requests wait in the queue and start when the model is ready.
- The engine (Apartment_Generators v0.5.0) is imported unchanged: inputs are built by its own Catalog and Builder, results come from `load_model` and `sample`, and every result is checked by its own Strict Validity v1.2 (`evaluate_candidate`). Nothing is written to the engine's state folder.
- One sample at a time on the card, about 3.3 s each. Several clients may send requests; the queue serves them in turns (below).
- `POST /api/shutdown` (localhost only) or Ctrl+C: finishes the sample on the card, frees the card, ends the process.

## Routes

All bodies JSON, UTF-8. Coordinates in metres in the caller's world frame, y up.

### `GET /api/health`

Always 200, within 1 s:

```json
{ "ok": true, "app": "layout", "gpu": true,
  "engine": { "name": "Apartment_Generators", "version": "0.5.0", "checkpoint_sha256": "db070344...", "step": 23805 },
  "model": "loading", "error": null, "load_s": null, "queue": { "jobs": 0, "samples": 0 }, "worker": "starting" }
```

`model` is one of `loading`, `ready`, `failed` (then `error` says why; nothing is retried by itself), `stopping`, or `off` (started with `--no-model`); the same field name and values as the studio's structure service, so the launcher reads both alike. `load_s` is the model's load time once ready. `activity` (the hub contract, point 3; left out when idle): what the service is doing, `{"busy": true, "text", "progress" (0 to 1, while generating), "queue" (jobs waiting behind the running one), "since" (ISO time)}`; the text is public English: "Generating 8 layouts for the studio", "Generating 4 layouts for the Layout Generator", "Waiting for the model to load", "Preparing the outline for the model", "Processing and furnishing 2 layouts". `workers`: the page's three processing workers, `[{"name": "worker 1", "pid", "state": "starting|ready|busy|failed"}]`. Health answers at once while a job runs (about 70 ms measured during a run). `worker` is the page's processing workers (`starting`, `ready`, `failed`); the studio's routes do not need them. `ok` is false only when the server cannot work at all. Not running at all: the connection is refused.

### `POST /api/model/prepare`

Builds the engine's input for one or more apartments without the GPU and says whether each can be generated. Cheap (well under a second per apartment); the answer is cached by input hash. Body: one input (below). Answer:

```json
{ "apartments": [ { "key": "f0-164", "status": "READY", "type": "3r", "bedrooms": 2,
    "partition_points": [ { "id": "support-mwuyag389", "x": 1.25, "y": -10.0, "used": true } ],
    "input_sha256": "...", "condition_id": "external_rgb_mask_...",
    "blockers": [] } ] }
```

`status` is `READY` or `BLOCKED`; a blocked apartment carries the engine's own reasons in `blockers` (for example `canonical_polygon_off_grid_no_silent_snap`) and cannot be generated.

### `POST /api/model/jobs`

Starts a job: proposals for one or more apartments. Answer 202 at once, the job id and its place in the queue:

```json
{ "job": "j-7f3c2a", "state": "queued", "position": 2 }
```

Body:

```json
{ "client": "studio",
  "input": { ... one of the two input forms ... },
  "apartments": [ { "key": "f0-164", "samples": 8, "seeds": [123, 456], "bedrooms": 2, "partition_points": "all",
                    "until": "all" } ],
  "interleave": true }
```

- `samples`: how many proposals for this apartment (1 to 50). `seeds`: optional exact integers in [0, 2^63); missing seeds are drawn by the service and returned. Same input and seed give the same layout, bit for bit (checked against the engine's own web app on 2026-12-12).
- `bedrooms`: optional, 0 to 4; default from the type (1r: 0 ... 5r: 4).
- `partition_points`: `"all"` (the engine's All Eligible, default) or a list of support ids from `prepare`.
- `until`: `"all"` (default) or `"first_valid"`: stop this apartment at its first `EXACT_VALID` result, or `"first_valid_or_fallback"` to also accept `COUNT_FALLBACK`.
- `interleave`: with several apartments, take one sample of each in turn (true, default), so every apartment gets its first result early; false runs them one after the other.

### `GET /api/model/jobs/{job}?after=K&wait=S`

The job's state and its results from index K on. With `wait` (seconds, up to 30) the call returns as soon as there is a result after K or the state changes (long poll). Answer:

```json
{ "job": "j-7f3c2a", "state": "running", "position": 0, "done": 3, "total": 8,
  "results": [ { ...one result... } ] }
```

`state`: `queued` (then `position` k: k jobs are ahead), `waiting_for_model`, `running`, `done`, `stopped`, `failed` (with `error`). Jobs and their results are kept in memory for 30 minutes after they end.

### `POST /api/model/jobs/{job}/stop`

Body `{}` stops the whole job, `{"key": "f0-164"}` only that apartment. The sample on the card is finished and returned; nothing after it starts. Other clients' jobs are not touched.

## One result

```json
{ "index": 3, "key": "f0-164", "seed": "2151266106555619928",
  "verdict": { "classification": "EXACT_VALID", "requested_bedrooms": 2, "bedrooms": 2,
               "functional": true, "accessibility": true, "geometry": true, "failure_codes": [] },
  "rooms": [ { "id": 1, "type": "Living", "engine_label": "livingroom", "area_m2": 28.1,
               "polygon": [[[x, y], ...]] } ],
  "labels64": "base64 of 4096 uint8, row-major, the engine's labels",
  "grid": { "cell_m": 0.625, "world_to_model": [[1,0,20],[0,1,10],[0,0,1]], "row_of_local_y": "row = 63 - floor(local_y / 0.625)" },
  "identity": { "checkpoint_sha256": "db070344...", "input_sha256": "...", "condition_id": "...", "tensor_sha256": "...",
                "source_sha256": "...", "unit_id": "f0-164", "engine": "0.5.0" },
  "timing": { "sample_s": 3.21, "evaluate_s": 0.2 } }
```

- `classification` is the engine's: `EXACT_VALID`, `COUNT_FALLBACK` (only for 4 or 5 rooms asked, one or two bedrooms short, all else passes) or `INVALID`. `failure_codes` are the engine's codes as it writes them (`Accessibility:room_path_unreachable`, `Functional:bedroom_count_mismatch`, `Geometry:<room>:<measure>`, ...). Clients add their own checks on top; the service never changes the engine's verdict.
- `rooms`: one per room the engine counts (four-connected cells of one label, components of 1 to 3 cells left out as the engine leaves them out), traced from the cells into world-metre polygons; `type` is the studio's room type name (Living, Kitchen, Bath, Bedroom, Corridor, Storeroom, Balcony). Walls are the shared edges. **No doors and no windows**: the engine draws none and the service invents none.
- `identity` is enough to repeat the result: same input sha and seed on the same checkpoint.

## The two input forms

(a) An apartment-mix-layouts v1 export as the studio writes it, with the apartments wanted by unit id:

```json
{ "export": { "format": "apartment-mix-layouts", "version": 1, ... }, "units": ["f0-164", "f0-167"] }
```

or `"export_path"` with an absolute path to such a file on this machine.

(b) One floor's apartments in plain terms; the service wraps them into a one-option v1 document and builds them the same way:

```json
{ "building": { "contours": [ { "points": [ {"x": -20, "y": -10}, ... ] } ], "cores": [ ...as in the export... ],
                "supportPoints": [ { "id": "support-1", "x": -15.625, "y": -10 } ] },
  "corridors": [],
  "units": [ { "id": "f0-164", "typeName": "3r", "rings": [[ {"x": -1.875, "y": -10}, ... ]],
               "entrance": { "a": {"x": 5, "y": -2.25}, "b": {"x": 5, "y": -1.25} } } ] }
```

The engine's limits hold for both: outlines orthogonal and on the 0.625 m grid, the entrance on the outline, no snapping or repair; anything else comes back `BLOCKED` with the engine's reason. The facade is found by the engine from the building's contours.

## Turns on the card

- One sample on the card at a time. Between samples the service takes the next sample from the jobs in turn (round robin by job), so a long studio job and a click on the page share the card: each waits at most one sample (about 3.3 s) per other active job.
- `position` in the job answer counts the jobs started before it that are still waiting for their first sample.

## Errors

HTTP 400 `{"error": {"code": "bad_request", "message": "..."}}` for a malformed body; 404 `unknown_job`; 409 `blocked` when every apartment asked for is BLOCKED (with the blockers); 503 `model_failed` when the model could not load. The message says what happened in words.

## The page's routes

For this app's page only (not for the studio). One session in memory: the drawn outline, its runs and their designs; nothing is saved. A changed outline or a reset clears the designs and raises the session's `gen`.

An outline is `{points, kinds, entrance, supports?}`: corners in metres on the 0.625 m grid (y up), one kind per side (`facade`: outer wall, `party`: inner wall), the entrance zone `{seg, t0, t1}` on an inner side, and optional support points `[[x, y], ...]`. A support point lies on an outer wall at a grid point inside the side, never at a corner; it goes to the engine as a building support point and becomes a blue partition marker of the model's input, as the training floors had them. An outline with a misplaced point is refused with a message.

- `GET /api/app/state?after=V&gen=G&wait=S`: the session `{v, gen, outline, runs, designs, drawing, frames, error, worker, model}`; with `after` and the same `gen` only the runs and designs changed since `v`, with `wait` (up to 30 s) as soon as something changes (long poll).
- `POST /api/app/run` `{outline, rooms (1 to 5), designs (1 to 50), stop_after_valid (null or n)}`: a run on the outline; a different outline than the session's clears it first. 400 when a run is going.
- `POST /api/app/stop`: stops the run (the sample on the card is finished and kept).
- `POST /api/app/outline` `{outline}`: a changed outline clears the designs.
- `POST /api/app/reset` `{outline}`: clears everything.
- `GET /api/app/archive?type=4r`: the archive's interiors of the type with the measures for the comparison (the shared rows file through `stc.archive.interiors.rows`, no other app needed; `state` is `ready`, `stale` (the archive has changed since, the page says so) or `missing` (`{"from": null, "rows": []}`, the page says the comparison is not available)).

A design: `{n, run, type, seed, stage (processing, done), sample_s, raw, processed}`; `raw` and `processed` each `{valid, why, plan}` in world metres of the outline, `processed` also `{rank, score, complies, failing, seconds, furnish_s, furniture, row, detail}` (the archive's plan, furniture, row and measure-detail forms, from `stc.archive.interiors`).

