# What every tool must provide

The contract between a tool under `apps/<name>/`, the home page and the shared look. A new tool that keeps to it appears on the home page, starts and stops with the others and looks like them.

## 1. Folder

`apps/<name>/` with `web/` (React 19, TypeScript, Vite 6, Node 20.11.0) and `server/` (a thin adapter in the language of the engine's environment). The repository root is one npm workspace: run `npm` from the root, add a dependency with `npm install <pkg> --workspace @spatialtimber/app-<name>`, and commit the root `package-lock.json` together with the tool's `package.json`. A `README.md` in the folder says what the tool does, how to start it alone, its API and its tests.

## 2. Look

The page imports `@spatialtimber/ui` for tokens, fonts, the header and the base components. No own colours, no own fonts, no copied tokens. `AppShell` brings the header, the frame with side panels and run line, the About sheet, the How it works page and the tab icon. Plans are drawn with the shared plan drawing, never with a tool's own drawing code. Read `ui/README.md` (section "Use in an app"), `ui/APP_RULES.md` (the rules for every tool) and `ui/PLAN_SPEC.md` (every plan element at every zoom level) before the first screen. What is missing in `ui` is added to `ui`. A local stopgap is marked `TODO(ui)`.

## 3. Server

Binds 127.0.0.1 on the tool's port, serves the built page at `/` and a JSON API under `/api/`.

`GET /api/health` answers 200 at once, also while a job runs:

```json
{ "ok": true, "app": "<name>", "engine": { "...": "version or pin" }, "gpu": false }
```

Optional fields the home page reads:

| Field | Meaning |
|---|---|
| `activity` | what the tool is doing now, left out when idle: `{ "busy": true, "text": "Generating 8 layouts", "progress": 0.4, "queue": 2, "since": "<iso time>" }`. `text` is public English, `progress` is 0 to 1 or left out. A tool may add `"text_de"`, the same sentence in German; the home page shows it when the visitor's language is German and falls back to `text` when it is missing |
| `workers` | background processes the server started: `[{ "name": "worker 1", "pid": 1234, "state": "ready" }]` |
| `model` | for a model service: `loading`, `ready` or `failed` |

A normal stop (Ctrl+C or `POST /api/shutdown` from localhost) ends every child process the server started.

## 4. `app.json`

The home page reads only this file.

| Field | Meaning |
|---|---|
| `name` | the folder name |
| `title` | the public name |
| `description` | one line |
| `port` | the tool's port |
| `start` | command and working folder. The command puts Node 20.11.0 first (`setup\env.ps1`) |
| `health` | the health address |
| `needs_gpu` | true or false |
| `uses` (optional) | the model services the tool calls, by tool name, for example `["structure"]`. The home page starts those first and shows them on the tile |
| `log` (optional) | path of the server's log when the tool is not started by the home page, which otherwise writes `local\logs\<name>.log` |
| `stop` (optional) | a command like `start`, for a tool that hands over to its own keeper |

## 5. Runs alone

`npm run dev` plus the server works without the home page and without the other tools. A tool uses only the engines, `stc`, `ui` and the model services, never another tool's code or server.

## 6. Live engine, unchanged

Every result on screen comes from the real engine at its pin, called through its own interface. No canned results. Bundled example inputs are welcome, so a presenter can start from a prepared case.

## 7. No network

Nothing is fetched from outside 127.0.0.1 at run time.

## 8. Wording

English, public names only. The About panel names the people and the funding; its text comes from `ui`. The Links block and the How it works page follow the formats in `ui` (`links.ts` and `how.tsx` per tool).

## 9. Presented, not self-service

The tools are driven by a presenter on a large screen: few controls, large and legible, a result within seconds where the engine allows it, a visible state while the engine works. No dead ends: every error says what happened and offers a way back.

## 10. Tests

At least a health test, one API test against the real engine, and a build. The tool's `README.md` names the commands.

## Ports

| Tool | Port |
|---|---|
| Home page | 8760 |
| Design Studio | 8765 |
| Archive | 8771 |
| Apartment Mix | 8772 |
| Layout Generator and layout model service | 8773 |
| Furnisher | 8774 |
| Structure Check and structure model service | 8775 |
