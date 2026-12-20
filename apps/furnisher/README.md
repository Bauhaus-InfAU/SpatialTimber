# Furnisher

Automatic furnishing as a test of a floor plan. Part of the SpatialTimber demonstrator.

You draw an apartment, or load one of 52 from the archive, and the Furnisher engine places the furniture every room needs, each piece with the free space in front of it. It counts in how many ways each piece fits and scores every room from 0 to 100; the apartment's score is the rooms' scores weighted by floor area. Every change to the plan (a wall moved, a room added, a door placed) furnishes it again at once. The rules can be changed in the app: the pieces per room, their variants, their weights, the fallback pieces. All changes are temporary and local; Start over returns to the opening state.

The page explains the engine in depth under "How it works" in its header.

## Start it

Needs Node 20 (the engine's results are checked under v20.11.0) and npm. From the hub root:

```
npm install
npm run build --workspace @spatialtimber/app-furnisher
node apps/furnisher/server/server.mjs
```

Then open http://127.0.0.1:8774/. For development, `npm run dev --workspace @spatialtimber/app-furnisher` serves the page with live reload on http://127.0.0.1:9774/ and sends `/api` to the server on 8774.

The server listens on 127.0.0.1 only. `FURNISHER_PORT` sets another port, `FURNISHER_ENGINE_DIR` another engine folder.

## What is where

- `web/` the page: React, TypeScript, Vite, built on the shared look in `ui/` (`@spatialtimber/ui`).
- `web/src/engine/` the page furnishes in a Web Worker with the engine's browser build, so it answers while you drag.
- `web/public/cases.json` the archive: 52 apartments with their rooms, doors, windows and wall kinds, and the scores the engine gave them.
- `server/` a small Node server without dependencies: the built page, the health check, and the engine's command line tool behind `/api/furnish`. See `server/README.md`.
- `tools/` scripts that regenerate the engine's browser build and the archive (not part of the app's build).
- `app.json` what the demonstrator's launcher reads: name, port 8774, health address, start command.

## The engine

The Furnisher engine (github.com/Bauhaus-InfAU/SpatialTimber-Furnisher, TypeScript) is used unchanged, from the hub's runtime copy in `engines/furnisher/`:

- `furnisher-cli.cjs`: the engine's command line tool at commit 8b81e91 (furniture set `furnisher-8b81e91`: 8130eaf with smaller fallback pieces for the living room), one JSON request on stdin, one JSON answer on stdout. The server checks its SHA-256 against `manifest.json` at start and refuses another file.
- `furnisher-engine.browser.mjs`: the engine's own app interface (furnish, default rules, placement check, level weights) bundled for the browser by `tools/build_browser_engine.mjs`: the app interface of 0f0601a (`browser_pin`) with the set's own changes 8130eaf..8b81e91 merged on top in the extracted source (the clone is only read; give `FURNISHER_CLONE` from a worktree without `repos/`). `npm run test:engine --workspace @spatialtimber/app-furnisher` checks it against the studio's answers in `.state/export/studio.json`; `node tools/check_browser_engine.mjs --cli [requests.json]` against the command line tool on the same requests.
- `manifest.json`: where both come from, their hashes, the Node version, the authors.

## API

- `GET /api/health`: `{"ok": true, "app": "furnisher", "engine": {"set", "commit", "cli_sha256", "node"}, "gpu": false, "workers": [...]}`, plus `activity` while a call runs.
- `POST /api/furnish`: a request, answered with `{"answer", "ms"}`; the answer is the engine's own, unchanged.
- `POST /api/shutdown`: from this machine only; ends the server and the engine processes it started.

A request, coordinates in metres:

```json
{
  "rooms": [
    { "name": "Bedroom", "polygon": [[0, 0], [3, 0], [3, 4.5], [0, 4.5]], "windows": [[1.5, 4.5]] }
  ],
  "doors": [[3, 0.6], [3.15, 0.6]],
  "aptType": 3
}
```

- `name`: Bedroom, Children (or Children 1 to 4), Living room, Kitchen, Bathroom, WC. Other rooms are not furnished.
- `polygon`: the room's inside; `windows`: points on its walls.
- `doors`: points on the walls; a door between two rooms is given by a point on each side.
- `aptType`: 1 to 4 rooms; when left out, the engine counts it from the living room, bedroom and children's rooms.

The answer has one entry per room: `score` (0 to 100), `stepScores` (per piece: positions found, value, weight), `steps` (per piece: the placed geometry, its footprint `smallBbox` and free area `bbox`, its variant and the number of positions), `doors`, `warnings`, and `fallback` when a smaller piece was used (2 points off).

## Tests

```
npm test --workspace @spatialtimber/app-furnisher
```

The page's smoke tests, then the server's: health and its fields, the start apartment scored as the studio scores it (93.63, every room furnished), a request that is not JSON, shutdown. The server tests start their own server on another port.

## Rules source

The furniture each room must hold follows the HOWOGE planning catalogue "Das Wohnungsbewertungssystem für Neubauprojekte" (2016). It is cited, not included. If a copy is present at `local/docs/howoge.pdf`, the server offers it at `/api/docs/howoge.pdf` and the rules panel links to it; otherwise the link is hidden.
