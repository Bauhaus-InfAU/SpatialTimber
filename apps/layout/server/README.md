# Server of Layout Generator

The app's server and the resident layout model service in one process (Python, `local\envs\ag050`, 127.0.0.1:8773). Its interface for the page and the studio: `../INTERFACE.md`.

- `app.py`: the page's side: one session in memory (the drawn outline, its runs, their designs; nothing saved), runs as jobs on the service's own queue, the routes `/api/app/*` (INTERFACE.md, "The page's routes"). Starts the workers.
- `worker.py`: the processing worker, three of them side by side, child processes in `local\envs\stc` (JSON lines on stdin and stdout): the drawn outline as the engine's export and the studio's brief (`outline_export.py`), every sample raw (the model's labels on the cells) and processed (the studio's `judge_try`: convert, repair, room count, rank; the studio's master brief files as the plan rules), a valid plan measured and furnished as the archive does it (`stc.archive.interiors`: plan_of, furniture_of, measures, read-only), all in world coordinates of the outline. Logs in `../.state/worker1.log` to `worker3.log`.
- `outline_export.py`: the drawn outline (corners on the 0.625 m grid, a kind per side, the entrance zone) as a one-floor apartment-mix-layouts export with a neighbour unit across inner sides and a corridor across the entrance zone, so the engine and the studio read the kinds as drawn.
- `test_app.py`: tests of the page's side, `local\envs\stc`: without arguments the outline as export and brief; with `--live` a run on the running service.
- `service.py`: HTTP server, job queue (one sample on the card at a time, round robin by job), serves `../web/dist` at `/`. Loads the model once in the background at start; `POST /api/shutdown` or Ctrl+C frees the card and ends the process.
- `engine.py`: the engine (Apartment_Generators v0.5.0) used through its own code, unchanged: Catalog and Builder for inputs, `load_model` and `sample`, Strict Validity v1.2; rooms traced into world polygons.
- `test_service.py`: tests. Without arguments on CPU (model not loaded); with `--gpu` on the real engine (needs 28 GB free on the card; checks bit-equality with the engine's own web app run of 2026-12-10).
- `tools/first_run.py`: the first test and the validity sweep of 2026-12-12 (`--sweep N`).

Start, from `apps/layout`: `..\..\local\envs\ag050\python.exe server\service.py` (options: `--port`, `--no-model`, `--state`, `--resources`). Its run-time state is under `../.state/` (not in git); the engine's own state folder in LOCALAPPDATA is never written.
