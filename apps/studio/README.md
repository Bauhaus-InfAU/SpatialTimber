# Design Studio

The Design Studio takes a timber extension on an existing roof from the site to furnished, checked apartments. You pick an existing building and set with a cutting plane the height you build on (or draw a building), set an apartment mix and the plan rules; one Run cuts every storey into apartments, gives every apartment a checked and furnished interior, and shows how hard every wall works. It joins the project's other tools: the Apartment Mix engine, the Apartment Archive, the Furnisher, the Layout Generator and Structure Check.

How it works, step by step on one example, is the page "How it works" in the studio's header; every statement on it and its source in the code are in `HOW.md`.

Port 8765. Server: Python package `stc_studio` (`server/`), on the library `stc` (`../../stc`). Page: React and TypeScript (`web/`), built with Vite.

## Start it

On a machine set up by the hub's `setup\bootstrap.ps1` (see the hub's README):

```
powershell -ExecutionPolicy Bypass -File setup\start_studio.ps1
```

Then open http://127.0.0.1:8765/. `setup\stop_studio.ps1` stops it. The script sets every variable the server reads (below) and serves the built page (`web/dist`); build it first with `npm run build` in `web/`.

The studio needs two resident services for a full Run, both started by the launcher: Structure Check on port 8775 (the structure model; without it the Walls step and the structure scores say they are not available) and the Layout Generator on port 8773. The Layout Generator draws a layout for an apartment the archive has no plan for (with its source ticked it is asked earlier, before a plan that does not comply is taken); without it such an apartment stays empty and the Run says so.

A second studio for trying things out runs on another port with its own data folders, never on the data of the served one:

```
powershell -File setup\start_studio.ps1 -Port 8766 -StcHome <copy of the archive> -Projects <folder> -StudioHome <folder>
```

### What the server reads

| Variable | What it is |
|---|---|
| `STC_HOME` | the data root: the Apartment Archive (`archive/`), briefs, caches |
| `STC_STUDIO_PROJECTS` | the folder of the studio's projects |
| `STC_STUDIO_HOME` | the studio's own state |
| `STC_SCRATCH` | scratch space for runs |
| `STC_BERLIN_DATA` | the Berlin city model and map data for the site picker; `preview` reads the bundled preview pack even where the full data is there |
| `STC_MUNICH_DATA` | the same for Munich, default `local/data/munich` of the hub; where the folder is missing the studio offers Berlin only |
| `STC_GROUND_ONLINE` | `1` lets the 2D map ask the Geoportal Berlin and OpenStreetMap for what the local data lacks; off by default (nothing is fetched at run time) |
| `STC_STRUCTURE_SERVICE` | the structure service, default `http://127.0.0.1:8775` |
| `STC_LAYOUT_URL` | the layout service, default `http://127.0.0.1:8773` |

The archive, the model weights and the full Berlin data are not in git: the hub's `setup/repos.lock.json` lists them under `data_outside_git`.
A preview of the Berlin map data is in git: `server/data/berlin_preview/`, the 1 x 1 km square around the site, frozen and dated in its `PREVIEW.json` (made by `setup/fetch_berlin.py --preview`). Without the full data in `local/data/berlin` the studio reads it, and the site picker says so; `setup/README.md` says how to get all of Berlin.

Several cities stand side by side in one server (`server/src/stc_studio/cities.py`); the site picker offers those whose data folder is on the computer. Munich's folder holds `lod2/LoD2_<te>_<tn>.zip` (CityGML tiles of 1 x 1 km), `ground/munich_ground.sqlite`, `cache/addresses.sqlite` and `cache/stream/v1/`, all in EPSG:25832, in the formats of Berlin's files; `server/tools/site_stream.py`, `site_addresses.py --index` and `ground_store.py` make them with `--city munich`. An optional `city.json` in a city's folder names where its 3D view opens (`home`, [e, n]) and, when the data covers only a part of the city, its `extent` ([e0, n0, e1, n1]).

### The chat's lock

The chat's agent can run commands, so the chat can be locked with a PIN of four digits while the person showing the studio is away. Set it with the studio's Python, with `STC_STUDIO_HOME` naming the studio's own state as the start script sets it:

```
python -m stc_studio.chat_pin set
```

The command asks for the PIN twice without showing it (or reads one line from its input); `clear` removes it, `status` says whether one is set. Only a salted hash is kept, in `chat_pin.json` in the studio's own state. With a PIN set the chat is locked whenever the server starts: the header shows a lock, nothing of the chat is on the canvas, and the server takes no message and no file for the chat. A click on the lock and the PIN open it; a click on the open lock locks it again. Three wrong PINs give a wait of 30 seconds. Without a PIN there is no lock.

The Tasks and the running task stay on the canvas while the chat is locked, and a job's own buttons work. To have the lock also refuse everything outside the chat that starts an agent (a job's go, an answer to a job's question, a card's action, adding to the archive, writing a check), set `"chat.lock_all_agents": true` in `agent_settings.json` in the studio's own state; it is off by default.

What the lock does not do. It guards the page and the server, not the disk: four digits have only 10,000 combinations, so anyone who can read `chat_pin.json` in the studio's own state can find the PIN from the hash within seconds, and that includes the chat's agent once the chat is open. Wrong PINs are counted for the whole server, not for each visitor, and the wait stays at 30 seconds however often it is reached. The person showing the studio types the PIN in themselves; it belongs in no file, no test and no message.

### A project for many demonstrations

A prepared project (a building with its programme and criteria, nothing run yet) can serve one visitor after the other. Keep it once as its own start, with the studio's Python and the studio's projects folder in `STC_STUDIO_PROJECTS` (or give full paths):

```
python -m stc_studio keep-start "<project folder>"
```

From then on "Start over" in the header makes that project empty again: a new project with the same name, made from the kept start, opens in its place, also while a run is still working. The used one stays on disk with everything in it, in the same projects folder, and leaves the list of projects. Every use therefore leaves one folder behind (10 to 30 MB); they are the ones whose `project.json` has `started_over`, and they can be moved away or deleted at any time. In every other project "Start over" closes the project, as before.

Layouts the Layout Generator made are kept in the project's folder `generated/`. A start that holds them gives every visitor the same layout for the same apartment at once, without a new one being drawn.

### A document in the chat

The chat reads an attached PDF and reports from its text. A document the studio holds checked rules for (`regulations.json`) is known by its bytes, by its title, gazette and date, or, for our own summary of it, by every rule standing in it word for word; its cards are built from the checked rules, and the chat names what differs in the document. Any other document is the chat's own reading, and the page says so above its cards. The WFB 2023 were valid until 31 December 2026; the studio keeps them as its example and says what followed.

### The report

The view "Report" beside Plan, 3D and Variants draws the project as it stands as A3 landscape sheets: a site plan 1:500, the task with the key figures, one dimensioned floor plan per storey.
Its title, its language and its sheets are set beside it and kept in the browser; what a step has not made yet, or what is out of date, is said above the sheets and left out of the figures.

"Open PDF" and "Download PDF" let the server print exactly these sheets with the Microsoft Edge that Windows has, without a window, on a profile folder of its own that is removed afterwards and with no host but 127.0.0.1 known to it (`server/src/stc_studio/report.py`).
The file is kept in the project's folder, `reports/`, under the building's name and the day; the one of the same name is replaced.
Where Edge is not found the page says so and offers the browser's own print dialog.

## Test it

Page (Node 20.11):

```
cd apps\studio\web
npm test          # the unit tests of the page
npm run build     # typecheck, bundle, and the bundle's own tests
```

Server (Python 3.12, the hub's environment `local\envs\stc`):

```
cd apps\studio\server
python -m pytest -m "not deep and not slow and not timing"     # the standard set, about 15 minutes
python -m pytest                                               # everything, with the deep tests (tests/deep.txt)
```

The tests never touch a real studio: `tests/conftest.py` gives every run its own temporary studio home and projects folder. Tests that need a real project or the GPU skip themselves when it is not there.

## Filling the archive

`python -m stc_studio archive-fill` designs interiors for the apartments the Apartment Archive cannot serve, or changes interiors that no longer comply after the criteria changed, with design agents and within a cost and a time ceiling. It works on a throwaway copy of the archive; the real archive is written only with the project lead's explicit decision. `docs/ARCHIVE_FILL.md` has the commands, what a run costs and how results are judged.

## The code

```
server/src/stc_studio/
  app.py                the HTTP server: the page, /api/studio/<route>
  pipeline.py           the Run: the steps Floor, Apartments, Walls and their settings
  ranking.py            Floor: scoring the Apartment Mix engine's options (furnishable, shape, structure)
  fill.py, candidates.py, fill_search.py, parametric.py, generator.py
                        Apartments: finding, judging and choosing an interior for every apartment
  structure.py          Walls: the structure run, which walls need not carry
  perf.py, measures_now.py, interior_measures.py
                        the measures of every interior and of the building
  project.py, designs.py, jobs.py
                        projects, building versions, designs and the jobs that make them
  start_state.py        a project's kept start, and making it empty again ("Start over")
  chat.py, prompts/, job_agents.json, orchestrator_agents.json, orchestrator_rules.md, job_protocol.md
                        the studio's chat and the agents it can start (their instructions are plain text here)
  cities.py             the cities of the site picker: coordinates, data folders, credits
  site.py, ground.py    the site: the city model and the map under the plan
  report.py             the design report as a PDF, printed by Edge
  archive_fill.py       filling and adapting the Apartment Archive with design agents, as a run (docs/ARCHIVE_FILL.md)
web/src/
  ui/                   the page's frame: header, step bar, panels, canvas
  studio/               the page's logic: pipeline, steps, measures, layers (no React)
  building/             the building, its outline, cores, columns, and the Apartment Mix engine's interface
  site/                 the site picker and the 3D view
  report/               the design report: its view, its sheets and the page its PDF is printed from
  editor/, design/      the plan editor and the plan model
  parts/                layers on the canvas (structure, daylight, windows)
  how.tsx, howFigures.tsx, howExample.ts
                        the How it works page and its drawings
web/tests/              the page's tests (node --test)
server/tests/           unit and integration tests of the server
tools/gen/              offline checks of the Layout Generator's layouts against the studio's rules
```

The Apartment Mix engine is used unchanged from `engines/apartment-mix` (its own licence); the Furnisher from `engines/furnisher`. The shared look (header, colours, plan drawing) comes from `@spatialtimber/ui` (`ui/`).

## Licence

Apache License 2.0, as the hub. The engines keep their own terms: see the hub's `NOTICE`.
