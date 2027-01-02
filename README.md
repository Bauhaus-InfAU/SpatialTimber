# SpatialTimber Demonstrator

The demonstrator of the research project SpatialTimber (Zukunft Bau): a home page, the Design Studio and five small tools, each running its real engine, in one look. It shows how timber storeys can be added to existing roofs, from the site to the furnished apartment. Built for BAU Munich, January 2027.

**New here? Read the [User Guide](docs/guide/README.md):** how to start the apps and how to use each of them, with pictures.

| Tool | What it does | Folder | Port |
|---|---|---|---|
| Home page | shows every tool with its state, starts and stops them | `apps/launcher` | 8760 |
| Design Studio | the whole path: site, building, floors, apartments, interiors | `apps/studio` | 8765 |
| Archive | the collection of designed apartments with their measures | `apps/archive` | 8771 |
| Apartment Mix | divides a floor into apartments by a target mix | `apps/mix` | 8772 |
| Layout Generator | a generative model draws apartment layouts into an outline | `apps/layout` | 8773 |
| Furnisher | places furniture by rule and scores a plan | `apps/furnisher` | 8774 |
| Structure Check | a surrogate model estimates how a floor structure bends | `apps/structure` | 8775 |

## What is where

| Folder | What |
|---|---|
| `apps/` | one folder per tool: a page (`web/`, React and TypeScript) and a thin server (`server/`) around the engine. Each has its own `README.md` |
| `stc/` | the shared Python library of the Design Studio and the Archive: plan rules, measures, archive reading |
| `ui/` | the shared look every tool imports (`@spatialtimber/ui`): tokens, header, panels, plan drawing |
| `engines/` | pinned runtime copies of the project's engines, each with a `manifest.json` naming source, commit, authors and terms |
| `setup/` | which repositories and versions belong together (`repos.lock.json`), bootstrap, check, start and stop scripts |
| `docs/` | `guide/` (the User Guide), `ARCHITECTURE.md` (how the parts fit) and `APP_CONTRACT.md` (what every tool must provide) |

Not in this repository: model weights, the archive of designed apartments, the Berlin map data. `setup/repos.lock.json` lists them under `data_outside_git`; `setup/README.md` says how to get them. The archive of designed apartments is published as data in its own repository, [SpatialTimber-Apartment-Archive](https://github.com/Bauhaus-InfAU/SpatialTimber-Apartment-Archive), under CC BY 4.0.

## Run it

Windows, git, Node 20.11.0 (fnm), Python 3.12; an NVIDIA card for the two tools with a model.

```
git -c core.autocrlf=false clone https://github.com/Bauhaus-InfAU/SpatialTimber.git
cd SpatialTimber
powershell -ExecutionPolicy Bypass -File setup\bootstrap.ps1
setup\buttons\Start SpatialTimber.cmd
```

Then open http://127.0.0.1:8760/. `setup\check.ps1` reads the machine and says what is missing; it changes nothing. Details, the data bundle and how to give feedback or propose a change: `CONTRIBUTING.md`.

## Work on it

`npm install` once at the root (one npm workspace). `npm run typecheck`, `npm run build`, `npm test --workspaces --if-present`. One tool's page: `npm run dev --workspace @spatialtimber/app-<name>`. The gallery of the shared look: `npm run gallery`.

For people: `CONTRIBUTING.md`. For coding agents: `CLAUDE.md` (the same rules are linked from `AGENTS.md`). How the parts fit: `docs/ARCHITECTURE.md`.

## Terms

The repository's own code is under the Apache License 2.0 (`LICENSE`). The engines under `engines/`, the model weights and the data keep their own terms: see `NOTICE`.
