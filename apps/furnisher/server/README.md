# Server of Furnisher

A small Node server with no dependencies (`server.mjs`), on 127.0.0.1:8774 only.

- `/` the built page (`../web/dist`; build it with `npm run build --workspace @spatialtimber/app-furnisher`).
- `GET /api/health`: `{"ok": true, "app": "furnisher", "engine": {"set", "commit", "cli_sha256", "node"}, "gpu": false, "workers": [...]}`, plus `activity` (`busy`, `text`, `queue`, `since`) while a CLI call runs, left out when idle. Furnishing in the page's own worker is not seen here.
- `POST /api/furnish`: a Furnisher request (`rooms`, `doors`, `aptType`, as the studio sends it) to `{"answer", "ms"}`. The answer is the engine's own, unchanged.
- `POST /api/shutdown` (from this machine only) ends the server and every engine process it started; so do Ctrl+C and the launcher's Stop.

The engine is `engines/furnisher/furnisher-cli.cjs` (furniture set furnisher-8130eaf), checked against `engines/furnisher/manifest.json` at start; the server refuses to start on a different file. One engine process is started ahead and waits for its request, so a call does not pay for Node's start. Other folder: `FURNISHER_ENGINE_DIR`; other port (tests): `FURNISHER_PORT`.

Start, from the hub root: `. setup\env.ps1; node apps/furnisher/server/server.mjs` (the launcher runs `node server/server.mjs` in `apps/furnisher`, see `../app.json`).

Tests: `node --test apps/furnisher/server/test/` (health, activity and workers, the start apartment against the studio's 93.63, a bad request, shutdown).
