# SpatialTimber (home)

The home page of the SpatialTimber demonstrator. It introduces the research project, opens the Design Studio and the five tools inside it, and lets the person at the stand start them and see their state.

The page has two parts:

- The tiles a visitor sees: the Design Studio first and large, then the five tools in the order of the design (Apartment Mix, Apartment Archive, Layout Generator, Furnisher, Structure Check). A tool that is running opens with one click. A tool that is not running starts with one click and shows its progress.
- The control panel on the right, for the operator: the two model services and the apps, each with its state, what it is doing, its background workers and its log, with Start, Stop and Restart. It also shows the computer: graphics card, processor, memory, disk, network and whether public access is on. It can run the read-only setup check.

The page binds to 127.0.0.1 only and fetches nothing from outside.

## Start it

From the hub root, after `npm install` and `npm run build`:

```
node apps/launcher/server/server.mjs
```

Then open http://127.0.0.1:8760/.

On Windows, `setup\start_launcher.ps1` does the same, and `setup\stop_launcher.ps1` stops it together with everything it started. The button `setup\buttons\Start SpatialTimber.cmd` starts it with a double click.

At its own start the launcher starts the two model services (layout and structure) if they are not running. The apps start only on a click.

Settings, as environment variables:

- `ST_LAUNCHER_PORT`: another port than 8760 (the tests use one).
- `ST_LAUNCHER_NO_AUTOSTART=1`: do not start the model services by itself.
- `ST_LAUNCHER_DIST`: serve a page built in another folder.

For work on the page, `npm run dev` in `apps/launcher/web` serves it on port 9760 and passes `/api` to the server on 8760.

## The app.json contract

The launcher knows the apps only through `apps/<name>/app.json`, one per app (the full contract and the ports: docs/APP_CONTRACT.md). It reads every one of them on each request, so a new or changed app needs no change here.

```json
{
  "name": "layout",
  "title": "Layout Generator",
  "description": "A trained model draws room layouts for an apartment.",
  "port": 8773,
  "health": "http://127.0.0.1:8773/api/health",
  "needs_gpu": true,
  "uses": [],
  "start": { "cwd": "apps/layout", "command": "..." },
  "stop": { "cwd": "apps/layout", "command": "..." },
  "log": "local/logs/layout.log"
}
```

- `name`, `title`, `port` and `health` are required. `cwd` is relative to the hub root.
- `uses` names the model services the app calls. The launcher starts them first, and asks for a confirmation before it stops a service that a running app uses.
- `start` is the only way the launcher starts an app. Without it the tile shows "No start command yet".
- `stop` is optional: an app that has its own stop command can be stopped from the panel even when something else started it.
- `log` is optional: the file the panel shows. An app the launcher started logs to `local/logs/<name>.log`.

An app counts as running when its `health` address answers. The launcher reads these fields of the answer, all optional:

- `ok: false`: the app has a problem.
- `model`: `"loading"`, `"ready"` or `"failed"`, for a model service.
- `activity`: a short line on what the app is doing.
- `workers`: its background workers.
- `engine`: what it runs on.

## API

All routes answer JSON.

- `GET /api/health`: the launcher's own health, `{ ok, app: "launcher", engine: { apps }, gpu: false }`.
- `GET /api/apps`: every app with its state. `state` is one of `running`, `loading`, `starting`, `stopped`, `ended` or `error`. `owner` is `here` (started by this launcher), `script` (has its own stop command) or `elsewhere`. The entry also carries `can_start`, `can_stop`, `can_restart`, `uses`, `used_by`, `model`, `activity`, `workers` and `has_log`.
- `GET /api/computer`: graphics cards, processor, memory, disk, network and public access, measured now.
- `GET /api/text`: the server's own sentences, `{ en, de }` by code (`server/text/en.json`, `de.json`). Every failed request answers `{ ok: false, status, error, code, params }`: `error` is the English sentence as before, `code` and `params` let the page say it in German. `note` and `network_note` come with `note_code` and `network_note_code` the same way.
- `GET /api/apps/<name>/log`: the last 80 lines of the app's log.
- `POST /api/apps/<name>/start`, `/stop`, `/restart`: a stop or restart that needs a confirmation answers 409 with `needs_confirm`; send `{ "confirm": true }` to go ahead.
- `POST /api/start-all`, `POST /api/stop-all`: start every app that is not running; stop everything this launcher started, the apps before the model services.
- `POST /api/setup-check`: run `setup/check.ps1`, which only reads.

The POST routes accept requests from the launcher's own page only.

Rules the server keeps:

- It starts an app only with the command in that app's app.json, and never twice. A running launcher, an app that answers, a port in use or a start under way are each a reason not to start again.
- It stops only what it started itself (the process tree of that start), or an app through that app's own `stop` command after a confirmed click. It never stops a server someone else started.
- Nothing restarts by itself.
- What it started is kept in `local/run/launcher.json` and checked before it is trusted. A second launcher finds the port taken and leaves before it starts anything.

## Tests

```
node --test apps/launcher/server/server.test.mjs
npm test --workspace apps/launcher/web
```

The server tests build a hub of small test apps in a temporary folder. They start, stop and restart these apps and check the rules above: no double start, no stop of a foreign server, confirmation for a used service, stop-all. They also start a second launcher on a taken port. The page test checks the launcher's own app.json.

## Files

- `app.json`: the launcher's own entry in the contract.
- `server/server.mjs`: the server, plain Node with no packages.
- `web/`: the page (React, Vite), built into `web/dist`. The shared look comes from `@spatialtimber/ui`.
