# Rules for coding agents in this repository

This is the SpatialTimber demonstrator: a home page, the Design Studio and five tools on live engines. Read `README.md` for the map, `docs/ARCHITECTURE.md` for how the parts fit and `docs/APP_CONTRACT.md` before touching a tool. The `README.md` of the folder you work in says how to start and test that part.

## Rules

- **Stay in one folder.** A change belongs to one tool (`apps/<name>/`), the shared look (`ui/`), the shared library (`stc/`) or the setup (`setup/`). A change that needs a second folder says so in the pull request and keeps the second part as small as it can.
- **Engines are used, never edited.** The folders under `engines/` are pinned runtime copies. A tool talks to its engine through the engine's own interface (CLI, HTTP, import). An engine changes in its own repository and arrives here as a new pin in `setup/repos.lock.json` with a new `manifest.json`.
- **Tools do not depend on each other.** A tool uses only the engines, `stc`, `ui` and the two model services (layout on 8773, structure on 8775). It never imports another tool's code and never needs another tool's page or server running.
- **The look comes from `ui`.** No own colours, fonts or copied tokens, no own header, no own plan drawing. Read `ui/README.md`, `ui/APP_RULES.md` and `ui/PLAN_SPEC.md` first. What is missing in `ui` is added there, not built locally.
- **Results are real.** Everything on screen comes from the real engine at its pin. No canned results; bundled example inputs are fine.
- **Nothing is fetched at run time** from outside 127.0.0.1: no CDN, no web fonts, no live map services. The one exception is the Design Studio's chat: its agent may search and read the web when a question needs it (a setting of the studio, on by the project lead's decision); pages and tools themselves still fetch nothing.
- **Public wording.** All text a visitor reads exists in English and in German, switched by the language switch that comes from `ui`; English is the source, and no text is written into a page outside that mechanism. Both languages use the tools' public names (Design Studio, Apartment Archive, Apartment Mix, Layout Generator, Furnisher, Structure Check). People are named on the About panel only. Unpublished results are not shown as published.
- **The User Guide stays true.** `docs/guide/` tells colleagues how to start and use the tools, with pictures taken by a script. A change to what a visitor sees or does in a tool says in its pull request which page of the guide it touches; the page and its pictures are brought up to date before or right after the merge (`docs/guide/README.md`, last section).
- **Never commit** model files, data sets, documents under `local/`, passwords, keys or tokens. Never commit a machine's user paths.
- **Tests are honest.** Run what the folder's `README.md` names before you say something works. A failing test is reported as failing, with its output. Say plainly what you did not check.
- **Changes to `main` go through a pull request** that the project lead approves. Do not push to `main`, do not force push, do not rewrite history.

## When you set the project up for someone

- Read `setup/README.md` first and follow it. It names every step and everything that is not in git.
- **Say what is a preview.** A fresh clone carries only a preview of the Berlin map data: 1 x 1 km around the demonstrator's site (`apps/studio/server/data/berlin_preview`). When the set-up is done, tell the person so in plain words, and offer the full city: `setup/fetch_berlin.py`, about 4.5 GB and several hours. Start that download only when they say yes.
- The same goes for the model files: say which tools cannot run without them, and where they come from (`setup/README.md`). Download nothing large unasked.
- The preview pack is the one data set that is committed, on purpose. It is rebuilt only when the project lead asks for it.

## How to run things

- Node 20.11.0 first on the path: `. setup\env.ps1` in PowerShell before any `npm`, `node` or server command.
- Whole workspace: `npm install`, `npm run typecheck`, `npm run build`, `npm test --workspaces --if-present`.
- One tool alone: its page with `npm run dev --workspace @spatialtimber/app-<name>`, its server with the `start` command in `apps/<name>/app.json`. Every tool must also work without the home page and without the other tools.
- Python parts (`stc`, `apps/studio/server`, the model services) run from the environments under `local\envs`, made by `setup\bootstrap.ps1`.
- `setup\check.ps1` reads the machine and lists what is missing. It changes nothing.

## Prose in documents

No em dashes. One paragraph or list item per line.
