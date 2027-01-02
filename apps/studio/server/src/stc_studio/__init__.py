"""The agentic design studio (ticket T018; decisions AP9 to AP20; design `DESIGN.md`).

The design notes cited by name across the studio (DESIGN.md, STEP2.md, STEP3.md, ARCHIVE.md, EXTEND.md, WINDOWS.md,
WALLS.md, WALLS_FURNITURE.md, WALLS_RESEARCH.md, PERFORMANCE.md, EDITOR.md, EDITOR2.md, SPEED.md) are the files of the
folder `studio-next/` of the old repository (the Building Composer), the studio's name until rebuild R7.

The page (`apps/studio/web/`, built into `apps/studio/web/dist/`, served at `/` by `stc_studio.app`) talks only to
`/api/studio/*`. The routes come from the parts of this package, each with its own `ROUTES` in the contract of
`stc.serve.app` (`handler(query, body) -> (status, dict)`):

- `project`: info, projects, project_new, project_open, project_building, building_new (a new version of the building,
  AP18), subdivision_choose, subdivision_open (WP1);
- `brief`: brief_read, brief_edit, brief_reset (WP1);
- `canvas`: comments, comment_add, comment_edit, comment_archive (WP1);
- `chat`: chat_state, chat_send, chat_stop, chat_new, option_choose, card_picture (WP1);
- `chatlock`: chat_lock_state, chat_unlock, chat_lock (the chat locked by a PIN while the person showing it is away);
- `jobs`: jobs, job_confirm, job_dismiss, job_stop, job_limit, job_sheet, job_picture, job_answer (the answer to a job
  that asks the architect, AP19) (WP2);
- `designs`: designs (per apartment the accepted design and the list of all its designs, AP20), accept, accept_brief (WP2).
- `archive_add`: archive_confirm, archive_dismiss, archive_ask, archive_status, archive_card (adding designs to the archive on the architect's click, AR34; ARCHIVE.md
  sections 3 and 4).

Parts of step 2 (`STEP2.md` sections 0 and 9, WP0; each is built by its own work package and skipped until
it exists):

- `perf`: the Numbers of a selection (AP16); `uploads`, `research`: files from the architect's computer and research reports
  (backlog 10, 11); `edits`: the architect's interior edits (AP14); `subedit`: the architect's wall edits (AP14); `toolbox`: tools
  written by agents (DP23). Sketches (AP13) are part of `canvas` and need no name of their own here.

Part of step 3 (`STEP3.md` section 7, W2): `walls_proposals`: the walls a job proposes and the architect's choice
(walls_proposal, walls_accept, walls_dismiss; AP14, AP27).

The self-extending studio (`EXTEND.md` section 7, S1): `settings`: the settings of the studio for every
project (settings, settings_undo; AP31 layer 1). E1b: `extend.routes`: the studio changes (studio_change,
studio_preview, studio_update, studio_go_back, studio_versions, studio_change_drop, studio_change_fix; AP31 layer 2).
`extend.idle` (E2): studio_busy and studio_hold, what the supervisor asks before it restarts the server (EXTEND.md 2.9).
`extend.cards` (E0): card_act, the architect's click on a card a part posted through the desk verb `card` (EXTEND.md 3.4).

Windows and daylight (`WINDOWS.md` section 7, AP61): `windows` (W1, H153): the windows on the facade of each
floor of a building version (windows, windows_edit; EXTEND.md 4.1). `window_jobs` (W3, H157): no routes; the windows
in the briefs of a job whose option `windows` is `respect` or `place` (its `brief_parts`), and the agent's suggested
windows read for W4 (`suggestions`); the option itself is kept by `jobs` (route job_windows).
`window_auto` (H164, AP66 to AP68): the automatic placement of the windows from the designs shown, its switch per floor
and the architect's deletions (windows_auto).

Steps 3 and 4 with Patrick Schäferling's structural surrogate (docs/integration/PLAN_steps-3-4.md, IN56, H225): `fill`:
Fill the apartments (fill_start, fill_state, fill_read); `structure`: which interior walls carry (structure_run,
structure_state, structure_read). `ranking` (H274): the options of a Generate scored and ranked (subdivision_scores).

The seams (EXTEND.md 3.4, E0; `extend/seams.py`): a part may also define `brief_parts`, `write_view`, `events_since`,
`plan_flags` and the card hooks (`validate_card`, `card_action`, `card_content`, `card_picture`); the sealed code calls
them for every part loaded here, so a feature of the studio is a module of its own plus its name in `PART_NAMES`.

The one-button pipeline (T028, H341; IN104 to IN108): `pipeline`: the settings of Floor, Apartments and Walls stored
with the project and what each step last ran with (pipeline_read, pipeline_write), and the archive's readiness for the
project's criteria (archive_ready); `criteria_pool`: the criteria the mixers of Floor and Apartments choose from
(H364, IN132; criteria_pool); `floor_kept`: the last Generate's options with their scores, kept so a Run after a
reload need not generate again (H352; floor_kept_write, floor_kept_read). `scoring_live`: Floor's scoring shown while it runs, its
events per option under a ticket the page chose (H371; subdivision_scores_live,
subdivision_scores_progress, subdivision_scores_result).

The Building step's city (H290): `site`: the address search over a city and the buildings around a point (site_search,
site_area; the cities, Berlin and Munich: `cities.py`). The map under the 2D top views (H326, IN92): `ground`: the footprints, plots, street surfaces and street names
of a site's box (site_ground).

The design report as a PDF: `report` (report_make, report_file, and what the page Edge prints asks for).

A part that does not import (not built yet, or broken) is skipped; `PARTS` names each part with its state, and
`/api/routes` shows it under the app's `parts`, so the parts can be merged in any order.
"""
from __future__ import annotations

import importlib

PART_NAMES = ("project", "start_state", "brief", "canvas", "chat", "chatlock", "jobs", "designs", "locks", "archive_add",
              "perf", "uploads", "research", "edits", "subedit", "toolbox", "walls_proposals", "settings",
              "idle", "cards", "windows", "window_jobs", "window_auto",
              "fill", "structure", "ranking", "variants", "site", "ground", "criteria_checks", "pipeline", "criteria_pool", "floor_kept", "site_stream",
              "scoring_live", "report")


def load_parts(names, package: str | None = None) -> tuple[dict, dict, dict]:
    """Import the parts `names` of `package` (default: this package). Returns `(parts, routes, modules)`: the state of
    every part ("N routes" or "skipped: <why>"), the routes of the parts that imported, and those modules. A part that
    does not import, or has no `ROUTES` dict, is skipped and takes no other part down."""
    package = package or __name__
    parts: dict = {}
    routes: dict = {}
    modules: dict = {}
    for name in names:
        try:
            mod = importlib.import_module(f"{package}.{name}")
        except Exception as e:   # noqa: BLE001  (a missing or broken part must not take the others down)
            parts[name] = f"skipped: {type(e).__name__}: {e}"
            continue
        part_routes = getattr(mod, "ROUTES", None)
        if not isinstance(part_routes, dict):
            parts[name] = "skipped: the module has no ROUTES"
            continue
        routes.update(part_routes)
        modules[name] = mod
        parts[name] = f"{len(part_routes)} routes"
    return parts, routes, modules


PARTS, ROUTES, _modules = load_parts(PART_NAMES)


def warm_up(home) -> None:
    """Called once by `stc.serve.app.run` when a server starts serving (never by the tests' `make_server`): passed on to
    every part that has a `warm_up`; each returns at once and works in the background (H250)."""
    for name, mod in _modules.items():
        fn = getattr(mod, "warm_up", None)
        if callable(fn):
            try:
                fn(home)
            except Exception as e:   # noqa: BLE001
                PARTS[name] = f"{PARTS.get(name)}; warm-up failed: {type(e).__name__}: {e}"


def init(home) -> None:
    """Called once by `stc.serve.app` at start-up; passed on to every part that has an `init`."""
    for name, mod in _modules.items():
        fn = getattr(mod, "init", None)
        if callable(fn):
            try:
                fn(home)
            except Exception as e:   # noqa: BLE001
                PARTS[name] = f"{PARTS.get(name)}; init failed: {type(e).__name__}: {e}"
