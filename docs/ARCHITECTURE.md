# How the parts fit

Written for people and coding agents who are new to the repository.

## The idea

Seven small web applications run side by side on one machine. One is the home page, one is the Design Studio, five are tools that each show one engine of the project. They share one look and two model services, and nothing else. Each can be started, tested and changed on its own.

```
                     home page (apps/launcher, 8760)
                     reads apps/<name>/app.json, starts, stops, shows state
                                   |
   +-----------+-----------+-------+-------+-------------+--------------+
   |           |           |               |             |              |
 Design      Archive   Apartment        Layout       Furnisher      Structure
 Studio       8771       Mix 8772     Generator        8774         Check 8775
  8765                                   8773
   |           |           |               |             |              |
   +-----------+-----+-----+               |             |              |
                     |                     |             |              |
        stc (shared Python library)   layout model   furnisher     structure model
        archive data, plan rules,     service 8773   engine files  service 8775
        measures                      (GPU)          (CPU)         (GPU or CPU)
```

## The parts

| Part | Where | What it is |
|---|---|---|
| A tool | `apps/<name>/` | `web/` is the page (React 19, TypeScript, Vite 6). `server/` is a thin adapter in the language of the engine's environment: it serves the built page at `/` and a JSON API under `/api/`, bound to 127.0.0.1 on the tool's port. `app.json` describes the tool to the home page |
| The home page | `apps/launcher/` | reads every `app.json`, starts model services first, then tools, shows health and activity, stops what it started |
| The shared look | `ui/` | npm package `@spatialtimber/ui`: tokens, fonts, the header and frame (`AppShell`), panels, the zoom canvas, plan and wall drawing, the About sheet, the How it works page parts, tab icons. Rules in `ui/APP_RULES.md`, the plan drawing in `ui/PLAN_SPEC.md` |
| The shared library | `stc/` | Python package used by the Design Studio, the Archive and the workers of Layout Generator and Apartment Mix: plan rules and judging, measures, option scores, reading the archive |
| The engines | `engines/<name>/` | runtime copies at a pinned commit, never edited here. `manifest.json` names the source repository, the commit, the authors and the terms |
| The setup | `setup/` | `repos.lock.json` (repositories, pins, data outside git), `bootstrap.ps1` (stands a machine up), `check.ps1` (reads a machine), `start_*.ps1` and `stop_*.ps1`, `buttons/` (the same as double-click files) |

## Shared resources

A tool is built from four kinds of shared things: the engines, `stc`, `ui` and the two model services. No tool imports another tool's code, and no tool needs another tool running.

| Resource | Kind | Used by | How |
|---|---|---|---|
| Layout model (GPU, about 25 GB loaded) | service on 8773, `apps/layout/INTERFACE.md` | Layout Generator, Design Studio | HTTP. Loaded once. The service queues jobs |
| Structure model (about 60 MB) | service on 8775, `apps/structure/INTERFACE.md` | Structure Check, Apartment Mix, Design Studio | HTTP. Loaded once. One job at a time in the order they came |
| Furnisher engine (CPU) | files in `engines/furnisher` | Furnisher (browser build and CLI) and, through `stc`, the studio, the archive, the layout and the mix | every caller runs the same pinned file. No service |
| Apartment mix engine (CPU) | files in `engines/apartment-mix` | Apartment Mix, Design Studio | each reads the same folder. No service |
| Plan rules, measures, option scores, archive reading | `stc/` | studio, archive, layout workers, mix worker | Python import from `local\envs\stc` |
| The archive of designed apartments | data at `<repository>\archive` (`STC_HOME`), its own repository | studio, archive, layout, mix | read from disk through `stc` |
| Look, canvas, plan drawing, panels | `ui/` | every tool | npm workspace import |

Each model is loaded once by its own resident service and stays loaded, so several tools can ask at the same time on one graphics card.

## What is outside git

`setup/repos.lock.json`, section `data_outside_git`, is the list. In short: `archive\` (the archive, its own git repository), `local\models\` (weights of the layout and the structure model), `local\data\berlin` (map data the Design Studio reads), `local\envs\` (Python environments), `local\docs\` (documents that are served locally and never published), `local\studio\projects` (the studio's projects on this machine). `setup\bootstrap.ps1` makes or fetches what it can and says what is left.

## Starting and stopping

- Everything: `setup\buttons\Start SpatialTimber.cmd` starts the home page, which starts the rest on demand. `Stop SpatialTimber.cmd` asks the home page to stop what it started, then ends it.
- One tool: the `start` command in its `app.json`. The page alone with hot reload: `npm run dev --workspace @spatialtimber/app-<name>` (dev pages use the tool's port plus 1000, for example 9773).
- Health: every server answers `GET /api/health` at once, also while a job runs. The fields are in `docs/APP_CONTRACT.md`.

## Rules that shape the code

- Everything runs without a network. Nothing is fetched from outside 127.0.0.1 at run time.
- Every result on screen comes from the real engine at its pin.
- Servers bind 127.0.0.1 only. Opening the machine to a network is a separate, deliberate step (`setup\start_public.ps1`) and is off by default.
- Stored ids hash file bytes, so the repository is cloned with `core.autocrlf=false`.
