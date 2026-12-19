# Filling and adapting the Apartment Archive with design agents

A Run of the Design Studio gives every apartment an interior from the Apartment Archive. An apartment whose shape the archive does not know stays empty, and an interior that complied yesterday may fail after the criteria were changed. This command closes both gaps at a scale larger than one request in the chat: it lists what is missing, lets design agents make it through the studio's own job path, judges every result with the studio's own checks, adds what passes to an archive home, and proves that a later Run finds it.

The code is `server/src/stc_studio/archive_fill.py`, its tests are `server/tests/integration/test_studio_archive_fill.py`.

## The rule for the real archive

The command writes only into a throwaway copy of the archive. The real archive is written only after an explicit decision of the project lead, with the flag `--write-real-archive`. Nobody passes that flag on their own judgement, and no agent passes it at all.

Two checks stand behind the rule. A home is accepted only when it carries the file `ARCHIVE_FILL_COPY.json`, which `archive-fill copy` writes. The folder `<repository>/archive` (also seen from a git worktree of the repository) is refused even when somebody put that file into it.

## How the studio does it today, for one apartment

- **Empty.** The Run's step Apartments (`fill.py`) collects for every apartment the stored interiors of the same shape (`candidates.placements_of`, `for_apartment`): the archive's, the stretched ones and the project's own designs. It judges them under the project's `brief/` files and takes the complying ones. An apartment with none stays empty, with the reason "no interior of this shape in the archive" (or "N interiors of this shape, none complies").
- **A design job.** The chat proposes a job of kind `design` (the desk verb `propose`), the studio validates it (`jobs.validate_proposal`), and the architect's confirm freezes the brief and the apartment into the job folder (`jobs.confirm`, `jobfolder.py`) and queues it. One runner process per job (`runner.py`).
- **A new design** runs as the fast designer (`fastdesign.py`): the command `stc floorplan design <brief> --prompt fast`, the same one the old archive batch ran, on Claude Opus at low effort, one retry at medium.
- **A changed design** runs as the fast adapt task (`adaptfast.py`): the plan, its check and the request in the agent's first message, one repair round.
- **Judged.** The runner measures and checks every plan with the tools (`valid`, `target`). Whether a plan complies with the project's criteria is the verdict of `stc.floorplan.compliance.Judge` (`candidates.judge_facts`): valid, on target, and every ticked criterion that has a check.
- **Offered.** The plan is listed as a design of the apartment; the architect puts it in use.
- **Add to archive.** The button (or the desk verb `archive-add`) makes a card; the architect's click appends the design to `<STC_HOME>/archive/` (`archive_add.py`, `stc.archive.studio.add_designs`), builds the facts of the new interior (`facts_after_add`) and starts the stretch index of the new archive state. From then on every Run on that archive home finds the interior for apartments of that shape, and the stretched step can use it for near shapes.

What is here from the old archive-making workflow: the designer's command `stc floorplan design` with its run folder and tools (`stc/src/stc/floorplan/`), and the archive's own commands (`stc archive add`, `import-refill`, `facts`, `health`, `commit`, `remove`, in `stc/src/stc/archive/`). The driver that ran the old batch over many briefs is not in this repository. This command takes its place and uses the studio's path instead.

## The two modes

**fill** designs new interiors. It reads each project's floor plan in use and lists the apartments that have no complying interior: none in use that complies, and no complying candidate in the archive, among the stretched or among the project's own designs. Apartments of the same shape are one piece of work: the same outline, sides, entrance and type under the same criteria is designed once, also across projects.

**adapt** changes interiors that no longer comply. It lists the interiors in use that fail the project's criteria as they are now, one per shape and drawing, and starts the fast adapt task from the interior in use with the failing checks as the request. The archive only grows: the changed design is a new entry, linked to the one it looks like, and the original stays as it is.

The criteria are always the project's own `brief/` files. To design for other criteria, change the brief of a copy of the project and run the command on the copy.

### Several variants per shape

`fill --variants N` (2 to 6) asks for N complying interiors of every shape in the archive, so that an architect has a choice. It counts per shape what the archive alone holds under the project's criteria (the stretched interiors and the project's own designs are not counted) and lists one piece of work per missing design. This includes shapes whose apartment already has a complying interior in use.

The variants of a shape are designed one after the other. Variant 2 starts only when variant 1 is in the archive, variant 3 when variant 2 is. A later variant is started from the apartment's designs in the project (the page's "design a different one"): the designer is shown them and told to place the living room, the order of the rooms and the hall differently. When the project holds no design of that apartment, because the archive's interior came from another project, the task is a plain new design.

A later variant is held to differ. The archive side decides: a design it calls a near duplicate of an existing interior (85 % of the cells or more in the same room type) is not added. It counts as a failed try, and the next task of that variant is told why. A first variant is still added with its link when it looks like an existing interior, as without `--variants`.

When a variant is not made within its attempts, the later variants of that shape are not tried. The report says so (`not tried: variant 1 of this shape was not made`). `--max-attempts` holds per variant, `--max-usd` and `--max-min` for the whole run, so plan the ceilings for N times the shapes.

```
& $py -m stc_studio archive-fill fill --dry-run --variants 2 --project "<projects>\reg 1" --archive-home local\scratch\fill_archive_home --run local\scratch\fill_runs\try
```

## Prerequisites

- A machine set up as the hub's `setup/README.md` says, with the Python environment `local\envs\stc` and the agent's command line (Claude Code) signed in.
- One or more project folders, each with a floor plan in use. Work on copies of projects, and never on a project that is open in a studio at the same time.
- A copy of an archive home (next section).
- No studio has to run and no page is needed. No GPU is needed for the designing, judging and adding. `--place` runs the studio's own fill afterwards, which uses Structure Check as a Run does.

Environment, in PowerShell from the hub's root:

```
$env:PYTHONPATH = "$PWD\apps\studio\server\src;$PWD\stc\src"
$env:PYTHONIOENCODING = "utf-8"
$py = "$PWD\local\envs\stc\Scripts\python.exe"
```

## The commands

Make the throwaway copy once (924 MB for the archive home of December 2026, most of it the rebuildable cache):

```
& $py -m stc_studio archive-fill copy --from <archive home> --to local\scratch\fill_archive_home
```

See what a run would do. Nothing is started and nothing is written:

```
& $py -m stc_studio archive-fill fill --dry-run --project "<projects>\fill 2" --archive-home local\scratch\fill_archive_home --run local\scratch\fill_runs\try
```

A small run: one project, at most two shapes, 5 USD and 20 minutes:

```
& $py -m stc_studio archive-fill fill --project "<projects>\fill 2" --archive-home local\scratch\fill_archive_home --run local\scratch\fill_runs\small --limit 2 --max-usd 5 --max-min 20
```

A large run: several projects, more agents, the studio's own fill at the end:

```
& $py -m stc_studio archive-fill fill --project "<projects>\fill 1" --project "<projects>\fill 2" --project "<projects>\fill 3" --archive-home local\scratch\fill_archive_home --run local\scratch\fill_runs\large --agents 6 --max-attempts 2 --max-usd 60 --max-min 180 --place
```

Adapt after a change of the criteria:

```
& $py -m stc_studio archive-fill adapt --project "<projects>\fill 1 bav" --archive-home local\scratch\fill_archive_home --run local\scratch\fill_runs\adapt --max-usd 10 --max-min 40 --place
```

The report again, and a stop of the running tasks:

```
& $py -m stc_studio archive-fill report --run local\scratch\fill_runs\large
& $py -m stc_studio archive-fill stop --run local\scratch\fill_runs\large
```

### Options

| Option | Default | What it does |
|---|---|---|
| `--project <folder>` | | A project with a floor plan in use. Several times for several projects. |
| `--archive-home <folder>` | | The archive home to read and to add to: a copy made by `copy`. |
| `--run <folder>` | | The run's own folder: `state.json`, `agent_settings.json`, `report.json`, `report.txt`. |
| `--only <apartment>` | all | Only these apartments: `F2-03`, or `<project folder name>:F2-03`. Several times. |
| `--limit <n>` | all | At most this many shapes. |
| `--variants <n>` | 1 | Fill: this many complying interiors per shape in the archive (1 to 6). The missing ones are designed one after the other, each held to differ from the ones before. See "Several variants per shape". |
| `--agents <n>` | 3 | Designer processes at once (1 to 12). |
| `--max-attempts <n>` | 2 | Per shape. In fill: designer runs. In adapt: tasks, each with its own repair round. |
| `--max-usd <x>` | 10 | The cost ceiling of the whole run. |
| `--max-min <x>` | 60 | The time ceiling of the whole run, counted over all its starts. |
| `--est-usd <x>` | 2 | The cost assumed for one agent run while none is recorded yet. |
| `--side-by-side <n>` | 1 | Fill: designers started together for one shape; the first complying plan is taken, the others are stopped. |
| `--first-effort`, `--first-min` | low, 8 | Fill: the effort and the time limit of the first attempt. |
| `--retry-effort`, `--retry-min` | medium, 15 | Fill: the effort and the time limit of the retry. |
| `--design-checks` | 5 | Fill: different drawings one designer run may check (3 to 24). |
| `--adapt-effort`, `--adapt-min`, `--adapt-repairs` | medium, 8, 1 | Adapt: the effort, the time limit and the repair rounds of one task. |
| `--model <name>` | the studio's | The designing model (the studio's default is Claude Opus). |
| `--place` | off | After the tasks, run the studio's own fill on each project (scope "only the missing" after fill, "the missing and every unlocked one" after adapt). |
| `--dry-run` | | Only list what would be designed. |
| `--write-real-archive` | | Write an archive home that is not a marked copy. Only with the project lead's decision. |

The limits and efforts of a run are its own. They go into `<run>/agent_settings.json`, which the run's jobs read in place of `<studio home>/agent_settings.json`. The interactive defaults of the studio stay as they are: a first attempt of 4 minutes, two designers side by side, an adapt task of 4 minutes at low effort. A batch run uses one designer per shape and 8 minutes for the first attempt, because nobody waits for a single result and a second designer for the same shape doubles its cost. Three settings were added for this, each with the old value as its default: `design.first_min`, `design.retry_min`, `design.retries`. A fourth, `design.max_checks` (5), is the number of different drawings one designer run may check; `--design-checks` sets it for a run.

## How results are judged

A task's plan is taken only when the job ended done and the runner measured it. It is then judged by the studio's check under the project's criteria as they are at that moment (`Studio.verdict`): valid, on target, and complying with every ticked criterion that has a check. A criterion without a check is not judged, as everywhere in the studio. Nothing else is added.

A plan that passes goes through the archive side's own steps, as "Add to archive" (`stc.archive.studio.add_designs`). A design that looks like an existing one (85 % of the cells or more) is added with the link to it; in adapt mode that is the normal case. A drawing the archive already has is recorded as one more use.

A plan that fails is not added. While attempts are left, the shape gets another task that names the failed checks; in adapt mode it goes on from the last valid plan of the run.

After the tasks, every added design is looked up again the way a Run looks into the archive, without the project's own designs (`Studio.found`, `candidates.for_apartment`). The report says `found again` for each. Then each project is read again.

## Bounds, and how to resume

- No task starts when the attempts of its shape are used up, when less than 3 minutes of the run's time are left, or when the cost so far plus the assumed cost of what runs and of the new task would pass the ceiling. A run without a recorded cost (stopped at its limit) is counted at the mean of the recorded ones.
- The time limits of a task are cut to the time the run has left. At the time ceiling the running tasks are stopped.
- A usage or credit stop of an agent ends the run: nothing further is started.
- A shape that failed all its attempts is reported as open with the reason. It is never tried again by the same run.
- `state.json` is written after every step. Start the same command with the same `--run` again and it goes on: finished shapes stay finished, the results of tasks that ended meanwhile are taken, the rest is started. The bounds (`--agents`, `--max-attempts`, `--max-usd`, `--max-min`) may be changed on a later start; the mode, the projects and the archive home may not.
- Each task is a job of the project with its own runner process. When the command is interrupted, running tasks go on to their own end. `archive-fill stop` stops them.

## What a run costs and how long it takes

Measured on 2026-12-17 on copies of the three demo buildings, on a copy of the archive, with Claude Opus. The numbers are from one run each; the cost is what the agent's command line recorded.

**Fill, standard criteria.** 8 shapes (9 apartments, 49 to 107 m², 2 to 5 rooms), 3 agents at once, first attempt at low effort.

| Project | Apartment | Type | m² | Agent runs | Seconds | USD | Verdict |
|---|---|---|---|---|---|---|---|
| fill 2 | F1-01 | 5r | 106.5 | 1 | 140 | 0.39 | added, found again |
| fill 2 | F1-04 (also F2-01) | 4r | 94.2 | 1 | 46 | 0.29 | added, found again |
| fill 2 | F2-03 | 3r | 68.3 | 1 | 88 | 0.44 | added, found again |
| fill 2 | F2-05 | 3r | 64.6 | 1 | 141 | 0.54 | added, found again |
| fill 2 | F3-01 | 4r | 102.5 | 1 | 166 | 0.45 | added, found again |
| fill 1 | F2-05 | 3r | 67.1 | 1 | 69 | 0.40 | added, found again |
| fill 1 | F3-04 | 2r | 51.6 | 1 | 111 | 0.39 | added, found again |
| fill 3 | F2-05 | 2r | 49.2 | 1 | 150 | 0.44 | added, found again |

All 8 passed at the first attempt. 3.33 USD and 9.4 minutes for the tasks, 12.4 minutes with the look into the archive and the studio's fill of the three projects. Per shape: 0.42 USD and 114 seconds on average (46 to 166 s). Filled before and after: 9 of 15 to 15 of 15, 13 of 15 to 15 of 15, 22 of 23 to 23 of 23.

**Adapt, tightened criteria.** A copy of the first building with the room sizes and the second WC that the Bavarian rules for subsidised housing (WFB 2023) need: bedroom at least 14 m², children's room at least 10 m², a WC required in apartments of 4 and 5 rooms. 8 of 15 interiors in use still complied. 5 failing interiors, 3 agents at once, medium effort, 8 minutes per task.

| Project | Apartment | Type | m² | Tasks | Seconds | USD | Verdict |
|---|---|---|---|---|---|---|---|
| fill 1 bav | F1-01 | 5r | 114.1 | 1 | 124 | 0.40 | added, found again |
| fill 1 bav | F1-04 | 2r | 53.8 | 1 | 39 | 0.23 | added with the link to the design it looks like, found again |
| fill 1 bav | F2-01 | 4r | 96.9 | 1 | 99 | 0.39 | added, found again |
| fill 1 bav | F3-01 | 4r | 90.5 | 1 | 438 | 1.18 | added, found again |
| fill 1 bav | F3-05 | 4r | 90.5 | 1 | 155 | 0.59 | added, found again |

All 5 passed with one task each. 2.79 USD and 9.0 minutes for the tasks, 10.0 minutes with the look into the archive and the studio's fill. Per interior: 0.56 USD and 171 seconds on average; the one that had to grow two rooms at once took 438 seconds and 1.18 USD. Complying interiors in use before and after the studio's fill: 8 of 15 to 13 of 15. The two left are the apartments that were empty before; they are work for fill mode under the tightened criteria.

Rule of thumb from these runs: a new design costs about 0.4 USD and two minutes of one agent, a changed one about 0.4 to 0.6 USD and two to three minutes, with single cases at three times that. Adding a design to the archive takes 15 to 60 seconds of the command's own time and is done one after the other; with 3 agents it did not hold the designers up. Set the ceilings to about three times the expected cost, since a shape that needs its retry at medium effort costs several times a first attempt.

## Looking at what was added, and taking it out again

- `report.txt` and `report.json` in the run's folder list every shape with its verdict, the archive id of the added drawing (`archive_id`, the drawing's hash), its occurrence and the design it came from (`<job>/<apartment>/A` in the project).
- The design itself is a design of the project: open the project copy in a studio on a copy port and look at the apartment's designs, or read `jobs/<job>/result/plans/<apartment>/A.png`.
- The archive home is a git checkout. `git status --short` in it shows what the runs added: new files under `archive/drawings`, `archive/shapes` and `archive/blobs`, and appended lines in `archive/tables` and `archive/measures`. Nothing is committed by this command.
- To take everything out of a throwaway copy: delete the copy and make a new one.
- To take additions out of an archive home that must be kept, before they are committed: restore `archive/` with git in that home (`git checkout -- archive`, then `git clean -fd archive`) and build the derived stores again (`stc archive facts build`, `stc archive index`). This was not tried in the pilot.
- After a commit, an interior leaves the archive only through the archive's own removal (`stc archive remove`, a list with a reason, a record in `tables/removed.jsonl`).

### The first larger run, 2026-12-18: the three demo buildings under the tightened criteria

The same three projects with the tightened criteria (bedroom 14 m², children's room 10 m², a WC for 4 and 5 rooms), first `adapt`, then `fill`, 3 agents, 2 attempts, ceilings of 12 and 13 USD and 30 minutes each.

| Run | Shapes | Added | Open | Agent runs | Minutes | USD recorded | USD assumed for runs without a recorded cost |
|---|---|---|---|---|---|---|---|
| adapt | 13 | 10 | 3 | 15 | 27.6 | 9.18 | 3.34 |
| fill | 8 | 6 | 2 | 10 | 26.5 | 3.99 | 1.71 |

Complying interiors in use, before and after both runs: 13 of 15 to 15 of 15, 6 of 15 to 15 of 15, 11 of 23 to 21 of 23. Per interior added: 0.82 USD recorded, 1.14 USD with the assumed part (18.22 USD for 16 interiors), and 3.4 minutes of the run. Per shape tried, added or not: about 0.87 USD. The adapt run ended at its time ceiling with two shapes in their first attempt; the fill run took both up again.

Two shapes stayed open after two attempts each, both 4 room apartments at the lower end of their size (79.7 and 83.9 m²): with the larger rooms the living room no longer takes the sofa and the dining table. A third (a 3 room apartment of 64.4 m², bathroom too small for its furniture) stayed open in adapt and was served by a new design from the fill. Such shapes are a matter for the apartment sizes of the mix, not for more attempts.

Against the pilot: under tightened criteria an interior costs two to three times as much, one in five shapes needs its second attempt or stays open, and single tasks run 7 to 8 minutes. Plan with about 1.2 USD and 3.5 minutes per interior added, with 3 agents.

### What makes a designer draw early, measured on 2026-12-19

On hard apartments (two of 3 rooms and one of 4 rooms under tightened criteria, where the living room's furniture decides) the designers of two rounds had reasoned until their time limit, most without one check. Seven variants were run on these three apartments, each twice per apartment, 15 minutes per run, one designer run per task, nothing added to an archive. Seconds and checks are medians of 6 runs; a check is one call of the check tool.

| Variant | Seconds to the first drawing | Checks | Ended by itself | Runs without a check | Valid plans | Complying plans |
|---|---|---|---|---|---|---|
| Effort medium, 5 checks, the task text as it is | 229 | 4 | 2 of 6 | 0 | 5 | 0 |
| Effort low, 5 checks | 110 | 5 | 5 of 6 | 0 | 5 | 0 |
| Effort low, 15 checks | 83 | 10 | 3 of 6 | 0 | 5 | 1 |
| Effort low, 15 checks, one more sentence in the task on the size and place of the living room | 395 | 2.5 | 0 of 6 | 2 | 2 | 0 |
| Effort medium, 12 checks, a first step in the task (three rough drawings, each checked) | 209 | 10 | 1 of 6 | 0 | 6 | 0 |
| Effort low, 15 checks, the same first step | 76 | 10.5 | 4 of 6 | 0 | 5 | 0 |
| The fast adapt task at medium from the best failing plan of the round before | 68 | 8.5 | 5 of 6 | 0 | 5 | 0 |

What this says, and what it does not:

- Run the first attempt at low effort, the command's default. At medium the first drawing came after two to seven minutes and four of six runs ended at the limit. The two rounds before had been started with `--first-effort medium --retry-effort high`.
- Put no advice on sizes or geometry into the task text. One sentence on the living room's rectangle moved the first drawing from about 80 seconds to about 400 and left two of six runs without any check. The check's own answer names these sizes when a drawing fails.
- At low effort the limit of 5 checks ends the run: all five runs that ended by themselves had used their 5 checks and handed in a failing best attempt. `--design-checks 15` lets a run go on to its time limit (9 to 14 calls of the check in 15 minutes; one run gave up after 3).
- None of this made the plans comply: 1 of 42 runs did. Early drawing and many checks are not enough for these apartments; every other valid plan still failed the furniture test or, twice after an adapt task, the depth of the loggia.
- Not tried: a limit on the thinking of one turn, another model, and a second stage that adapts the plan of a low first attempt.

### The tests behind this document

The standard server set failed one test on the first version of the command (a format check, fixed in the following commit). After that fix the full standard set was run once on main, on 2026-12-18: 1232 passed, 4 skipped, 86 deselected. The 86 tests marked deep, slow or timing were not run.

## What was not tried

The pilot of 2026-12-17 did not need a retry, a second task, a stop at a ceiling or a second start with work left; the run of 2026-12-18 needed second attempts and ended once at its time ceiling, a second start with work left is still covered by the tests with scripted agents only. `--side-by-side` above 1, `archive-fill stop` and `archive-fill copy` on a full archive home were not run with real agents or real data either.

## What it does not do

- It does not write the real archive, does not commit and does not push.
- It does not take bare shapes without a project. A shape is named as an apartment of a project (`--only`).
- It does not walk the whole archive in adapt mode. It adapts the interiors that are in use in the given projects. To adapt more of the archive, place the interiors in projects first (a Run does that).
- It does not put a new design in use in the project. `--place` runs the studio's fill, which chooses among everything that complies.
- It does not judge criteria that have no check, and it does not review a design by eye. An architect's look at the added designs is a step of its own.
- It does not design with moved walls, with windows from the architect, or for more than one floor plan per project (only the one in use).
- The stretch index of the new archive state is started when a design is added, and is not waited for. The first Run afterwards may still say that the stretched interiors are not ready.
