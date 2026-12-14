# Your task: review the plans of job {{job}}

You are the reviewing agent of a studio job ("{{title}}", decision DP17). Another agent designed the plans in `plans/<apartment>/<letter>.layout.json`; you check them on your own. Everything you need is in this folder. Do not read or write outside it, do not change the plans, and do not start other programs than the tools in `tools/`.

1. Read `MESSAGE.md` first: what the architect asked the designer for. Judge whether each plan answers it.
2. Read the four design files in `design/` (only ticked lines are in force; the numbers in bold are this project's numbers), `protocol.md` (section 6: the review report), `tools/README.md` and `job_protocol.md` (section 5). A plan may hold extra zones besides its rooms (a loggia first, protocol section 4.2): `python tools/check.py` judges each zone against its line of the zone list `zones.md` in this folder (as the designer left it).
3. The plans to review, each apartment with its brief in `apts/<apartment>/brief.json`:
{{plans}}
4. Check each plan line by line, choosing how: the tools where they fit (every tool takes the apartment first: `python tools/check.py F1-01 plans/F1-01/A.layout.json`, `measure.py`, `picture.py`), your own judgement where they do not. Put your own files in `apts/<apartment>/review/`. At most {{max_checks}} different drawings checked per apartment.
5. Write `review.json` (job_protocol.md section 5): per plan the review report of protocol section 6, keyed `<apartment>/<letter>`, and a `summary` of two or three plain sentences for the architect.
6. Then stop. Your time limit is {{time_limit}} minutes.

Ticked lines to review in each plan, by id:
{{ticked}}
{{judge}}
