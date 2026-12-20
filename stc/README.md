# stc: the library of the Design Studio and the Apartment Archive

`stc` is the Python library under the Design Studio (`apps/studio`) and the Apartment Archive (`apps/archive`). It reads and writes the archive of apartment interiors, checks a floor plan against the plan rules, measures it (daylight, furniture, circulation, shafts and more), furnishes it through the Furnisher, scores floor options and talks to the structure model. It has a command line, `stc`, and no user interface of its own.

Python 3.12, Apache License 2.0. Dependencies are pinned exactly (`pyproject.toml`, `deps.lock.json`): stored ids and measures hash file bytes, so the same inputs must give the same bytes.

## Install

In the hub's environment (`setup\bootstrap.ps1` makes it), or by hand:

```
python -m venv .venv
.venv\Scripts\python -m pip install -e "stc[dev]"
```

Clone with `core.autocrlf=false`: line endings are part of the bytes that are hashed.

## Use it

```
stc --help
stc archive query ...         the archive: query, add, export, index, health, facts, remove
stc floorplan check <plan>    one floor plan against the plan rules
stc floorplan measure <plan>  its measures
stc brief show <brief>        a brief: the apartment, its outline, its rules
stc rules show                the rule sets
```

`STC_HOME` names the data root (the archive and its caches). The archive itself, the Furnisher and the model weights are outside this folder: the hub's `setup/repos.lock.json` lists where they come from.

## Texts in two languages

stc says its sentences and names in English and German (`stc.text`). English is the source; the German is `src/stc/text/de.json` beside `en.json`, and its terms follow `ui/GLOSSARY.md` (terms the glossary lacks: `src/stc/text/GLOSSARY_ADDITIONS.md`).

- `say(code, params=None, lang="en", names=None)`: the sentence of a code. A code without German says the English; an unknown code raises `KeyError`. `say_or(text, code, params, lang)` falls back to the English `text`, for a stored record without a known code.
- `fill(template, params, lang, names=None)`: the renderer. The template syntax is the contract with the pages' renderer and is written down in one place, `ui/README.md`, "Templates of a server's sentences"; `ui/tests/lang-golden.json` holds the examples both sides must give, and `tests/unit/test_text.py` runs them.
- `table(lang)`: code to template, the English filled in where a language lacks a code. `own("de")`: the German alone. `names(lang)`: `{kind: {id: name}}` for the kinds `room`, `roomtype`, `roomtypeid`, `roomshort`, `apt`, `aptlong`, `fit`, `criterion`, `rule`, `measure`, and the titles a page shows by id: `goal`, `strategy`, `briefgroup` (the headings of the standard's files), `pool` and `poolgroup` (the studio's pool of criteria). `titles_en()`: the English titles of `criterion`, `goal` and `strategy`, which a page compares a line's title with, so a title a project reworded stays as written. `codes()`: every code. `missing("de")`: codes and names without German.
- `long_texts("de")`, `long_stamps("de")`, `stamp_of(text)`: the long texts in German (`src/stc/text/long_de.json`): the sentences of the standard's criteria, goals, strategies and measures, the paragraphs of those files, the words of the room types table and the studio's pool of criteria, by key (`criteria/<line id>`, `intro/<file>/<n>`, `paras/<file>/<n>`, `cell/<English>`, `pool/line/<id>`, `pool/how/<id>`, `pool/cost/<cost>`). The English is not copied: it stays in the files that hold it (`floorplan-designer/design/*.md`, the studio's `criteria_pool.json`), and `long_de.json` keeps beside each German text the stamp of the English it was written for. A text whose English has changed is not shown in German until it is reviewed and stamped anew; a sentence keeps the bold numbers of its English in the same order. The studio's server pairs the two for its page (`apps/studio/server/src/stc_studio/longtexts.py`). Nothing German is written into the standard's files.
- `stc.text.reasons`: the problems of a check as the edit card words them (`problem_lines`), and the same with `{code, params}` beside each (`problem_codes`). The checker's own words are not changed for this: `floorplan/tools.py`, `floorplan/zones.py` and `evals/lightspace.py` stamp every stored fact.
- `coded(text, code, **params)`: the sentence as a `Coded`, a `str` that knows its code and values, where a sentence is worded; it keeps the code only when the code's English template gives `text` again, so the English never changes for a code (with `STC_TEXT_STRICT=1`, the tests, a template that does not give its sentence raises). `joined(sep, parts)` keeps each part's message, `matched(text, table)` names words made elsewhere by their pattern, `message_of(text)` and `messages_of(text)` give `{text, code, params}` where an answer is built. An answer carries them beside its English field `X` as `X_code` (one message) or `X_codes` (a list).
- `stc.text.checkwords`: the wrapper for the three stamped files. `line_why(why)` names a check line's own words (the plan malformed, not parsed, the brief unreadable, a room over its maximum area and kin) by pattern, from outside those files; `tests/unit/test_text_codes.py` holds each row against the checker's real sentences.
- Helpers beside the functions whose words they name, none of which changes what those functions return: `stretch_match.why_codes(why)`, `stretched_count.why_codes(row)`, `generated_rank.why_codes(why)`, `reuse.why_code(why)` and `reuse.why_codes(whys)`, `option_scores.why_code(why)`.

A server hands the tables to its page once, and sends each sentence as its English `text` with `code` and `params` beside it:

```python
from stc import text
tables = {"de": text.own("de"), "names": {"en": text.names("en"), "de": text.names("de")}}   # e.g. GET /api/texts
message = text.message(why, code, params)                                                    # {text, code, params}
```

The page shows `serverText(message, tables.de, lang, tables.names[lang])` (`@spatialtimber/ui`). A server that words a sentence itself calls `text.say(code, params, lang)`.

The rule: an English string stc returns never changes without the template of its code in `en.json` changing with it, and `de.json` keeps the same codes with the same slots. `tests/unit/test_text.py` holds each pair together.

## Test it

```
cd stc
python -m pytest -m "not deep and not slow and not timing"    # the standard set
python -m pytest                                              # everything; tests/deep.txt lists the deep tests
```

The tests run on fixtures in `tests/fixtures` (a small neutral archive, test briefs and buildings) and never on real data; tests that need the real archive or the GPU skip themselves when it is not there.

## The code

```
src/stc/
  archive/      the archive of interiors: content-addressed blobs, tables, query, add, health; the criteria sets an
                interior is judged under and which of them it meets (criteria_sets.py: the standard and each
                regulation set of the Design Studio, facts and judgement per set, `for_rows` for a page's rows)
  briefs/       briefs: an apartment's outline, side kinds, entrance and type
  floorplan/    plans on the 0.625 m grid: the plan checker, compliance, measures, reuse of archive interiors,
                floor option scores (option_scores.py; furnishable with the stretched count, one call for the Design
                Studio and the Apartment Mix: stretched_count.py), the Furnisher's interface
  evals/        the measures and their families (daylight, furniture, shafts, ...) and their runs
  structure/    the client of the structure model (the Structure Check service, port 8775), its formats, the search
                that chooses interiors and the thinning of walls (vendor/stbridge: the model's own code, unchanged)
  designer/     the run folder of a design agent: brief, protocol, board, checks
  core/         code taken over verbatim from the project's earlier research code (checked by apps/studio/tools)
  deps/         the pinned dependencies and the version stamp of every stored result
  serve/        a small local explorer of the archive
  text/         the sentences and names in English and German (en.json, de.json), the renderer, the reasons of a check
  data/         rule sets, furniture sets, relabel maps, the criteria sets (criteria_sets/: the table and each
                regulation set's criteria.md)
floorplan-designer/   the design rules as plain text: criteria, goals, strategies, measures, and the protocol an agent
                      follows when it designs an interior
plugin/               a Claude Code plugin: skills to query the archive, evaluate, compose a building, generate interiors
tools/                scripts around the library: refill of the archive, study and benchmark tools, design rounds
tests/                unit, integration and regression tests with their fixtures
```

## Licence

Apache License 2.0, as the hub.

Except the copied structure code under `src/stc/structure/vendor/` by Patrick Schäferling: its author, source and licence line are in `src/stc/structure/VENDOR.md`.
