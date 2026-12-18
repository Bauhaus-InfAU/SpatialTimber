# The job report (the studio)

What a job agent of the studio writes when it stops, whatever its job (decision AP12). The plan of an apartment and its design report keep the forms of `protocol.md` (sections 4 and 5); this file adds only the report of the whole job, the review of the whole job (only in a job with a reviewer: a design or archive job runs one agent, and the studio's tools check and measure every plan, decision DP25), the options for the architect, the question you may ask them while you work (decision AP19), your own calculation scripts and how their numbers are marked (section 8), a tool you may propose for the project (section 9, decision DP23), only in a job that may, moving the walls between its apartments (section 10, decision AP14), the record of your design attempts (section 11), and, only when the architect asked for them, their windows (section 12, decision AP61). Write the files at the top of this folder.

**Commands (design, archive and analytics jobs; decision AP38).** `tools/README.md` lists them; every refused command costs a turn. One tool command per call is fastest: `python tools/<tool>.py ...` (the word `python`, then the relative path); several joined with `&&` or `;`, piped into `grep`, `head` or `tail`, or redirected into a file of this folder also run. Every command starts in this folder, so no `cd` is needed. Write files with the Write and Edit tools, not with a heredoc. Reading files of this folder: the Read, Grep and Glob tools, or `grep`, `head`, `tail`, `cat`, `ls` and `wc` (`sed`, `awk`, `find`, `sort` and `jq` do not run: use those tools, or `python tools/py.py -c "<code>"`). Code of your own always runs as `python tools/py.py -c "<code>"` or `python tools/py.py <file.py>` (section 8); `tools/README.md` says whether plain `python -c`, a heredoc and a shell loop run in this job too. Never runs: `rm`, `mv`, `chmod`, `git`, `pip`, `npm`, the network, PowerShell, other interpreters, and anything outside this folder (reading too). A studio job has no `tools/report.py` (protocol.md names it for another kind of run): check the report with `python tools/report_check.py`. Try drawings with `python tools/try.py <apartment> <plan> [<plan2> ...]` (several at once) and check this report with `python tools/report_check.py` before you stop.

## 1. `report.json` (every job, written when you stop, also when nothing worked)

```json
{
  "format": "studio-job-report@1",
  "job": "J8",
  "asked": "One or two sentences: what the job asked for, in your words.",
  "done": [
    {"apartment": "F2-03", "what": "A plan with both bedrooms on the courtyard side.", "plans": ["A"]},
    {"apartment": null, "what": "For a job without apartments: what was done.", "plans": []}],
  "worked": ["What worked, one point per entry."],
  "did_not_work": [{"what": "A wider entrance in F2-03", "why": "the core leaves only 1.25 m at the entrance wall"}],
  "summary": "Two or three plain sentences for the architect.",
  "designs": {"F2-03/A": {"the design report of protocol.md section 5 for this plan": "..."}},
  "attempts": {"F2-03": [{"n": 1, "tried": "Both bedrooms on the courtyard, hall along the core.", "worked": "quiet bedrooms", "did_not_work": "the living room got only 2.5 m of facade"}]}
}
```

- `done`: one entry per apartment of the job (or one with `apartment` null for a job without apartments), with the plan letters written for it.
- `designs` (design and archive jobs only): the design report of each plan (protocol section 5), keyed `<apartment>/<letter>`, for example `F2-03/A`. Each report covers every ticked line of the job's four files by its id, as protocol section 5 says.
- `attempts` (design and archive jobs): your attempts per apartment, in order (section 11).
- Plain words, no engineering jargon: the architect reads the summary first.

## 2. The plans (design and archive jobs)

One plan per apartment as `plans/<apartment>/A.layout.json`; when the job asks the architect to choose, up to three candidates `A`, `B`, `C`. The form is protocol section 4 with `shape_id` = the apartment brief's `id` and `variant` = the letter. A plan placed or adapted from another drawing names it in `adapted_from`. A design the architect edited may hold `furniture`, their own placement of furniture per room (protocol section 4): no tool reads it, and a plan adapted from that design keeps it for the rooms that stay as they were. A plan for an apartment that is not part of the job is dropped.

A plan of an archive job that comes from a candidate of `python tools/reuse.py <apartment>` carries the candidate's `source` block, copied from its `<rank>.candidate.json`:

```json
"source": {"kind": "archive", "fit": "outline", "drawing": "<drawing hash>", "pl_id": "<archive placement>",
           "design": null, "sym": "mx", "changed": false,
           "provenance": {"model": "gpt-6-astra", "project": null, "brief": "A40-3S", "record": "C057", "time": "2026-10-10T..."}}
```

- `kind`: `archive` (a drawing of the archive), `project` (a design of this project: `design` is its id, such as `J7/F2-03/A`) or `new`.
- Copy the block as it is, also when you adapt the plan. The studio recomputes it after your turn from the tool's candidate files: `changed` is false only when your plan's cells, legend and doors equal the candidate's. A block that names no candidate of your reuse runs is recorded as a new design.
- A design report of such a plan may hold `conditions`: one entry per condition the tool left to judge (`judge`), `{"name": "judge", "state": "met" | "not met", "how": "one sentence: how you judged it"}`.
- Plans of design jobs carry no `source` block.

## 3. `options.json` (only for a question that is not a plan)

```json
{"question": "Which entrance do you prefer for F2-03?",
 "options": [{"key": "A", "title": "Entrance at the corner", "text": "One or two sentences.", "picture": "apts/F2-03/work/a.png"},
             {"key": "B", "title": "Entrance in the middle", "text": "...", "picture": null}],
 "about": {"apartments": ["F2-03"]}}
```

Two to six options, keys `A` to `F`; `picture` is a PNG in this folder or null. The architect's choice comes back to the studio's chat, which proposes what follows. `options.json` is read when the job has ended; to ask while you work and then go on, use `question.json` (section 6).

## 4. `report.md` (analytics and research jobs; optional for the others)

A short text for the architect in Markdown. Pictures are PNG files in this folder, linked with relative paths (`![F2-03](apts/F2-03/work/f2-03.png)`). A research report names its sources (title and address) under a heading `Sources`.

## 5. `review.json` (the reviewer, only in a design or archive job proposed with a review)

```json
{"format": "studio-job-review@1", "job": "J8",
 "reviews": {"F2-03/A": {"the review report of protocol.md section 6 for this plan": "..."}},
 "summary": "Two or three plain sentences for the architect about all plans of the job."}
```

## 6. `question.json` (asking the architect while you work, when `prompt.md` allows it)

Ask only for a real choice that changes what you do next and that `MESSAGE.md`, the design files and the tools do not settle: for example archive candidates to choose from before you adapt one or search further, or two clearly different organising ideas when the instructions leave it open. Never ask about what you can decide yourself, and never to have your work approved. At most 5 questions per job; a sixth is not asked.

```json
{"question": "Which of these three archive plans should I adapt for F2-03?",
 "options": [{"key": "A", "title": "Plan 1203, hall with wardrobe", "text": "Closest outline; the kitchen needs moving.", "picture": "apts/F2-03/work/similar/1.png"},
             {"key": "B", "title": "Plan 877, open kitchen", "text": "One or two sentences.", "picture": null}],
 "then": "A or B: I adapt that plan to the outline and the brief. Any other answer: I search the archive again with the architect's words in mind.",
 "about": {"apartments": ["F2-03"]}}
```

- `question`: one or two plain sentences for the architect.
- `options`: none (the architect answers in their words) or two to six, keys `A` to `F`, each with a short title, a sentence and a PNG of this folder or null. The architect may add words to their choice.
- `then`: what you will do with each answer, in one or two sentences.
- Write the file, then end your turn at once: do not write `report.json` yet and do not wait. The studio shows the question to the architect; nothing runs while they think. Their answer comes back as your next message in this same conversation, with the number of questions you have left; then go on from where you stopped and finish as `prompt.md` says.

## 7. The archive check (`archive_check` jobs)

The studio has run the archive's health check (it only reads) and put its findings in `health.json`: `{checked, counts, findings: [{id, check, severity: "info" | "fix" | "stop", what, where, fix: {what, by: "server" | "orchestrator"} | null}]}`. You only report; nothing is fixed without the architect's OK.

- `report.md`: in plain words what is fine, what needs a fix, what each fix would do and who would do it (`server`: the studio, on the architect's click; `orchestrator`: the development agent). A finding of severity `stop` goes to the architect and the development agent and is never fixed by the studio.
- `options.json` (section 3): the fixes you recommend that the studio can apply (`by: server`), one option per fix or group, its text naming the finding ids; the architect chooses on the card and the studio agent posts the fixes for their click.
- `report.json` (section 1), with one `done` entry whose `apartment` is null.

## 8. Your own scripts (design, archive and analytics jobs; decision DP23)

When no tool of `tools/` computes what you need (a measure in words, a count over several plans, a check the tools cannot judge), you may write a small calculation script and run it. Agents that go online (research and brief jobs, the studio agent) have no command tool and write no code.

- Write it to `scripts/<name>.py` (`name`: lower case letters, digits and `_`, at most 40 characters), never into `tools/` (the job's tools are sealed; a change there is flagged).
- Run it only as `python tools/script.py <name> [arguments]`. For a quick look, a loop or a one-off change of your files, `python tools/py.py -c "<code>" [arguments]` (or `python tools/py.py <file.py>` for a file of this folder) runs under the same guard and limits, in this folder, and may also write files of this folder (never in `tools/`); the studio records it as run `<n>` of `py`. The studio's guard runs it with these limits: it may import only `math`, `cmath`, `statistics`, `fractions`, `decimal`, `random`, `itertools`, `functools`, `operator`, `collections`, `heapq`, `bisect`, `copy`, `dataclasses`, `enum`, `typing`, `re`, `string`, `textwrap`, `json`, `csv`, `io`, `pathlib`, `datetime`, `numpy`, `shapely` (with `geometry`, `ops`, `affinity`) and `scriptlib`; no `eval`, `exec`, `compile`, `__import__`, no attribute starting with `__` other than `__name__`, `__init__`, `__file__`, at most 400 lines; it reads only this job's folder and the project's brief, subdivisions and job results, writes only in its out folder `scripts/out/<name>/<n>/` (its working folder), starts no other program, has no network and stops after 120 s. A refused operation ends the run with exit code 3 and names what was refused; change the script rather than work around the guard.
- `import scriptlib` gives read helpers: `brief(apt)`, `plan(path or design id)`, `cells(plan)`, `rooms(plan, brief)`, `doors(plan)`, `entrance(plan)`, `room_of(plan, (x, y))`, `polygon(cells, grid_m)`, `designs()` (the project's designs with their job, apartment and whether accepted), `values(design)` and `measures(design)` (their stored numbers), `args()` (the arguments after the name), `out_dir()`.
- The studio keeps every run in its own record (the script as run, its sha256, the arguments, the output, the exit code, the files written), out of your reach; the wrapper prints its number: `run <n>`.
- Mark a number you took from a run, in a design report's `items` or in `measures_how`, or in an analytics job's `values`, as `"how": "script", "script": {"name": "<name>", "run": <n>}` (`"name": "py"` for a run of `tools/py.py`):

```json
"items": [{"file": "goals", "id": "little-hall-area", "status": "reported", "how": "script", "script": {"name": "hall", "run": 2}, "evidence": "hall 4.7 m², 8 % of the net floor area"}],
"measures_how": {"hall-share": {"how": "script", "script": {"name": "hall", "run": 2}}}
```

An analytics job may give values for lines no tool computes in `report.json` `values`: `{"<design id>": {"<line id>": {"value": 0.08, "how": "script", "script": {"name": "hall", "run": 2}}}}` (`"how": "judgement"` for a value you judged). The studio checks each mark against its records after your turn: a run that exists and ended with exit code 0 is attached to the result, the architect sees "computed by the agent's own script" with the script and its output; a mark without such a run is shown as your judgement with the problem "script run not found". These numbers stay with the design; a project measure comes only from a tool the architect adds (section 9).

## 9. A tool proposal (`tool_proposal.json`, only when the job or the architect asks for a lasting tool)

A script that computes a line of the brief well may be proposed as a permanent tool of the project. The architect adds it with one click after the studio's automatic checks; from then on it computes that line for every design, the Numbers panel and later jobs use it, and every value names the tool's version.

```json
{"name": "hall_share",
 "title": "Hall share",
 "explains": "The share of the net floor area taken by halls and corridors. It adds the cells of every room named hall, corridor or entrance and divides by all cells of the apartment.",
 "serves": {"file": "measures", "id": null, "line": "- [x] **Hall share.** Halls take at most **12 %** of the net floor area."},
 "script": "scripts/hall_share.py",
 "params": [{"index": 0, "name": "max_share", "unit": "%", "default": 12}],
 "output": {"headline": "share", "unit": "", "kind": "number", "better": "lower"},
 "aggregate": "mean_by_area",
 "tests": [{"design": "J3/F1-02/A", "expect": {"share": 0.0}, "tolerance": 0.001, "why": "no hall: one living room and one bedroom"},
           {"design": "J3/F2-02/A", "expect": {"share": 0.0}, "tolerance": 0.001, "why": "..."},
           {"design": "J4/F1-02/B", "expect": {"share": 0.0}, "tolerance": 0.001, "why": "..."}]}
```

- `explains`: 2 to 6 plain sentences for the architect. `serves`: the line it computes, an existing one by its `id`, or a new line in the brief's form (title in bold, a sentence with its numbers in bold) with `id` null. `params`: the bold numbers of that line the tool reads, by their place in the line (from 0), so a number the architect changes reaches the tool. `output.headline`: the field of the answer that is the value; `kind` number, count, flag or category; `better` higher, lower or null. `aggregate`: how several apartments add up: `sum`, `mean`, `mean_by_area`, `lowest`, `highest`, `count_per` (per category), `count_if` (flags that are true), or `{"rule": "share", "num": "<field>", "den": "<field>" | "@area"}`. `tests`: at least 3 designs of the project you worked out by hand (`expect` the fields and values, `tolerance` for numbers).
- The script defines `measure(brief, plan, line)` and returns a dict holding the headline field; `line` is `{"title", "numbers" (as written), "params": {"max_share": 12.0}}`. It reads no file (the studio gives it the brief and the plan); it may import what section 8 allows. A tool serving a criteria line (`serves.file` "criteria") is a project check and must say whether the design meets the line: return the field `met` (true or false) beside the headline, or make the headline itself the verdict with `kind` "flag"; without either the studio shows "gave no verdict". The floorplan tools' `valid` stays as it is.
- The studio checks after your turn, in the guard: the static check; `measure` exists; the line exists in the brief, or the new line reads as one with numbers matching `params`; every test value within its tolerance; the declared kind without error within 5 s on every design with measures of the subdivision (at most 40); two runs give the same values. Then the card goes to the architect with "Add to toolbox" and "Not now" (no Add when a check fails). An existing tool changes only by a new proposal of the same `name` and the architect's click (version 2), never inside a job.

## 10. Moving apartment walls (only when prompt.md says this job may)

This job may move the walls between its own apartments (decision AP14). The building outline, the stair cores and the corridors never move; every apartment keeps its type; no apartment is merged, split or removed; walls move only between the apartments of this job, on the grid of 0.625 m. Move walls only where it serves what MESSAGE.md asks, and keep every apartment inside its type's area range of the mix unless MESSAGE.md says otherwise.

- Look first: `python tools/walls.py show` prints each floor of the job as a board of grid cells (cell (i, j) spans x from 0.625 i to 0.625 (i + 1) m and y from 0.625 j to 0.625 (j + 1) m on the floor), the apartments of the job as letters with their type, area and the type's range, the walls they share with ready-made steps, and writes the picture `walls/now/floor<n>.png`.
- Write an option as `walls/A.json`, `walls/B.json` or `walls/C.json` (at most three): {"format": "stc-studio-next-walls@1", "from": "<the subdivision named in walls/README.md>", "ops": [{"op": "take", "apartment": "F2-03", "rect": [i0, j0, i1, j1]}], "why": "two or three plain sentences for the architect", "apartments": {"F2-03": "one sentence"}}. A `take` gives the apartment the listed cells (`cells`: [[i, j], ...], or `rect`: both corners included) where they lie in another apartment of this job; cells on a core, a corridor or outside stay as they are.
- Try it: `python tools/walls.py try B` applies walls/B.json as the studio will and prints each apartment's area before and after, its range, and whether its outline and entrance changed. A step the rules forbid is refused with its reason (exit code 3; nothing of the option is written). When all holds it writes the briefs of option B to `apts/<apartment>@B/` and a board and a picture to `walls/B/`.
- Design option B on those briefs: every tool takes `<apartment>@B` (`python tools/board.py F2-03@B`, `python tools/check.py F2-03@B plans/F2-03/B.layout.json`), with its own check budget. Write option B's plans as `plans/<apartment>/B.layout.json`: in this job the letter of a plan is its option. Give every apartment of the job a plan in every option. Whenever you change walls/B.json, run `try B` again: it rewrites the briefs, and a plan drawn for the old ones no longer fits.
- An option without a walls file keeps today's walls: draw its plans with the apartment's own id (`F2-03`). If moving walls does not help, say so in the report and design on today's walls.
- The entrance of the subdivision follows the walls by itself; draw each apartment's entrance in its plan on its wall to the core or a corridor (`entrance_wall` of the brief), as always.
- After your turn the studio applies every walls file again from its own copy of the subdivision and measures each plan on the brief it derives itself; an option with a refused step is dropped with its plans. The architect sees each option with its walls, the areas before and after, your `why` and the designs; nothing changes before they accept one. Say in each design report what the new walls gave the apartment.

## 11. Your design attempts (design and archive jobs)

The architect reads your attempts first, right after their task: what you tried, what worked and what did not, each with its picture. Keep a record of them as you work.

- Every drawing you try for an apartment is an attempt: write it, in the plan form of protocol section 4 on the apartment's own outline, as `attempts/<apartment>/<n>.layout.json`, numbered from 1 in the order you tried them (at most 12 per apartment; in a job that may move walls, an attempt on option B's walls is `attempts/<apartment>@B/<n>.layout.json`). Your final plan may be the same drawing as your last attempt; copy it.
- In `report.json`, `attempts` lists them per apartment by the same numbers: `{"F2-03": [{"n": 1, "tried": "one sentence: the idea", "worked": "what worked", "did_not_work": "what did not, and why"}]}`. Plain words, one or two short sentences each; `worked` and `did_not_work` may be null.
- The studio draws each attempt for the architect as it draws a plan. An attempt file that is not a plan of the apartment (another grid size, a cell outside every room, an unknown room type) is listed with your words and the reason, without a picture.

## 12. Windows (only when the architect asked for them)

By default a job ignores windows: no brief has a `windows` part, the tools use their window model (a window on every straight piece of a room's outside wall of at least 1.25 m) and you design as always. The architect may ask a job to take the windows they drew on the facade (decision AP61); MESSAGE.md then has a section "Windows" that says which of the two below holds.

- Respect their windows: an apartment with windows of theirs on its facade has them in its brief as the part `windows`, in the apartment's own grid in wall stretch form (`{"id": "W4", "side": "N", "line": 10, "from": 3, "to": 6, "sill_m": 0.9, "head_m": 2.25}`; `python tools/board.py <apartment>` prints each as "Given window: ..." and draws it). Keep every wall out of them: no wall between two rooms and no wall to a neighbour may meet the facade strictly inside a given window (a wall ending exactly at a window's end is fine). Give every habitable room a window where the given ones allow it, and place the rooms that need light behind them. The tools still measure daylight and window directions with their window model and hand those lines back to you to judge with the given windows; judge them so. An apartment whose brief has no `windows` part has no window of their: design it as always. Say in each design report how the plan uses the given windows.
- Suggest windows: as above, and for every plan also write `plans/<apartment>/<letter>.windows.json` with the windows you suggest besides the given ones: `{"format": "stc-studio-window-suggestion@1", "why": "one or two sentences for the architect", "windows": [{"side": "N", "line": 10, "from": 7, "to": 9, "sill_m": 0.9, "head_m": 2.25, "room": "Bedroom", "why": "a few words"}]}`, in the plan's grid as the brief's windows. Each lies on one straight stretch of the outline of kind `facade` (the brief's `edges`), from one cell side to the whole stretch, not over a given window or another of yours, its ends where no wall of your plan meets the facade inside it; leave out `sill_m` and `head_m` for the studio's 0.90 m and 2.25 m. An empty list says the given windows are enough. The studio applies none of them: the architect sees them on a card and decides (Apply or Not now).
