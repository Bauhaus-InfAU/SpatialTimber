// The project's own tools beyond their cards (H068; STEP2.md sections 5.3 and 7): the Tools part of the Documents panel
// (every tool, its current version, the line it serves, older versions, Open with the explanation, the checks and the
// script; no Attach) and the verdict of a tool serving a criteria line beside the floorplan tools' check, in the job
// sheet and the edit bar (it follows each step; a tool that could not run says so in place of a verdict).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
  barProject, computing, noTools, normProjectChecks, normToolbox, olderVersions, openedTool, projectTone, servesWords, toolVersionFileUrl, versionWords,
} from "../src/studio/ptools";
import { ToolOpenView, ToolsPart } from "../src/ui/ToolsPart";
import { ProjectChecks } from "../src/ui/ProjectChecks";

const rawTool = (over: Record<string, unknown> = {}) => ({
  name: "bedroom_size", v: 2, tag: "bedroom_size@2", title: "Bedroom size",
  serves: { file: "criteria", id: "tool-bedroom_size", in_brief: true, ticked: true, title: "Bedroom size.", text: "**Bedroom size.** Every bedroom has at least **8 m²**." },
  output: { headline: "smallest_m2", unit: "m²", kind: "number", better: "higher" }, added: "2026-10-19T11:00:02", job: "J5", card: "T2",
  versions: [
    { v: 1, tag: "bedroom_size@1", current: false, title: "Bedroom size", added: "2026-10-19T10:00:01", job: "J3", card: "T1", sha256: "aa" },
    { v: 2, tag: "bedroom_size@2", current: true, title: "Bedroom size", added: "2026-10-19T11:00:02", job: "J5", card: "T2", sha256: "bb" },
  ],
  ...over,
});

const html = (el: Parameters<typeof renderToString>[0]) => renderToString(el).replace(/<!-- -->/g, "");
/** A text as React writes it into HTML. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;").replace(/</g, "&lt;");

test("the toolbox is read from the tools route: a tool without a name or version is left out, versions newest first", () => {
  const ts = normToolbox({ toolbox: [rawTool(), { name: "x" }, null, { v: 1 }] });
  assert.deepEqual(ts.map((t) => t.tag), ["bedroom_size@2"]);
  const t = ts[0];
  assert.deepEqual(t.versions.map((x) => [x.v, x.current]), [[2, true], [1, false]]);
  assert.deepEqual(olderVersions(t).map((x) => x.tag), ["bedroom_size@1"]);
  assert.equal(t.serves.file, "criteria");
  assert.equal(normToolbox([rawTool({ versions: undefined })])[0].versions.length, 1);   // without a list: the current one
  assert.deepEqual(normToolbox({ cards: [] }), []);
});

test("the line a tool serves in words: measures or criteria, the line's text; a line gone or unticked says so", () => {
  const [t] = normToolbox([rawTool()]);
  assert.equal(servesWords(t), "Criteria: Bedroom size. Every bedroom has at least 8 m².");
  const [m] = normToolbox([rawTool({ serves: { file: "measures", id: "tool-hall_share", in_brief: true, ticked: false, title: "Hall share.", text: "**Hall share.** Halls take at most **12 %**." } })]);
  assert.equal(servesWords(m), "Design performance: Hall share. Halls take at most 12 %. (not ticked, so not used)");
  const [g] = normToolbox([rawTool({ serves: { file: "criteria", id: "tool-bedroom_size", in_brief: false } })]);
  assert.equal(servesWords(g), "Criteria: the line tool-bedroom_size is no longer in the Design Knowledge");
  assert.equal(versionWords(t.versions[1]), "added 2026-10-19 10:00 from J3 (card T1)");
  assert.equal(toolVersionFileUrl("C:/p q", "bedroom_size", 1, "checks.json"), "/api/studio/tool_file?folder=C%3A%2Fp+q&tool=bedroom_size&v=1&path=checks.json");
});

test("the Tools part: one row per tool with its title, version and line, older versions under it, Open, no Attach; an empty state in plain words", () => {
  const empty = html(createElement(ToolsPart, { folder: "f", tools: [] }));
  assert.ok(empty.includes("Tools of this project") && empty.includes(esc(noTools())), empty);
  assert.ok(html(createElement(ToolsPart, { folder: "f", tools: null })).includes("Reading"));
  const ts = normToolbox([rawTool(), rawTool({ name: "hall_share", v: 1, tag: "hall_share@1", title: "Hall share", versions: [],
    serves: { file: "measures", id: "tool-hall_share", in_brief: true, ticked: true, title: "Hall share.", text: "**Hall share.** Halls take at most **12 %**." } })]);
  const out = html(createElement(ToolsPart, { folder: "f", tools: ts }));
  assert.equal((out.match(/class="dc-row pt-tool"/g) ?? []).length, 2);
  assert.ok(out.includes("bedroom_size@2") && out.includes("<b>Bedroom size</b>") && out.includes("Criteria: Bedroom size. Every bedroom has at least 8 m²."), out);
  assert.ok(out.includes("version 2 · added 2026-10-19 11:00 from J5 (card T2)"), out);
  assert.ok(out.includes("older: bedroom_size@1 · added 2026-10-19 10:00 from J3 (card T1)"), out);
  assert.ok(out.includes("Design performance: Hall share. Halls take at most 12 %.") && !out.includes("older: hall_share"), out);
  assert.equal((out.match(/>open</g) ?? []).length, 3);                // the two tools and the older version
  assert.ok(!/attach/i.test(out) && !/review/i.test(out), out);
  // Open: the version's files are read; while they are, it says so
  const opened = html(createElement(ToolsPart, { folder: "f", tools: ts, opened: "bedroom_size@1" }));
  assert.ok(opened.includes("Reading bedroom_size@1") && opened.includes(">close<"), opened);
});

test("Open shows the plain explanation, the checks and the script of a version", () => {
  const o = openedTool({ explains: "Whether every bedroom is large enough." },
    { ok: false, checks: [{ id: "fields", title: "The proposal is complete", ok: true, detail: "" }, { id: "tests", title: "Its values meet the agent's 3 worked examples", ok: false, detail: "2 of 3 met" }] },
    "def measure(brief, plan, line):\n    return {}\n");
  assert.deepEqual(o.checks.map((c) => [c.id, c.ok]), [["fields", true], ["tests", false]]);
  const out = html(createElement(ToolOpenView, { o, tag: "bedroom_size@1" }));
  assert.ok(out.includes("Whether every bedroom is large enough.") && out.includes("Its checks: some failed"), out);
  assert.ok(out.includes("failed</span>Its values meet the agent&#x27;s 3 worked examples: 2 of 3 met"), out);
  assert.ok(out.includes("def measure(brief, plan, line):"), out);
  const none = html(createElement(ToolOpenView, { o: openedTool(null, null, null), tag: "x@1" }));
  assert.ok(none.includes("No explanation was kept") && none.includes("No checks were kept") && none.includes("could not be read"), none);
});

const met = { tool: "bedroom_size@1", current: "bedroom_size@1", state: "met", reason: null, value: 18.75, unit: "m²", stale: false,
  words: "the project's tool bedroom_size@1: met (18.75 m²)", line: { id: "tool-bedroom_size", title: "Bedroom size." } };
const notMet = { ...met, state: "not met", value: 3.13, words: "the project's tool bedroom_size@1: not met (3.13 m²)" };
const refused = { ...met, state: "could not run", reason: "refused", value: null,
  words: "the project's tool bedroom_size@1 could not run: the guard refused what it tried (open: reading c:\\stc-fake-outside\\secret.txt)" };
const timedOut = { ...met, state: "could not run", reason: "timed out", value: null, words: "the project's tool bedroom_size@1 could not run: it took longer than its time limit" };

test("project checks are read from the sheet's plans and the edit bar; each has a tone; computing ones make the sheet read again", () => {
  const cs = normProjectChecks([met, notMet, refused, timedOut, { state: "weird", tool: "x@1" }, null, { state: "computing", tool: "x@2", words: "the project's tool x@2 is computing this design" }]);
  assert.deepEqual(cs.map((c) => [c.state, projectTone(c)]), [["met", "ok"], ["not met", "bad"], ["could not run", "off"], ["could not run", "off"], ["could not run", "off"], ["computing", "wait"]]);
  assert.equal(cs[2].reason, "refused");
  assert.equal(cs[3].reason, "timed out");
  assert.equal(computing(cs), true);
  assert.equal(computing(cs.slice(0, 4)), false);
  assert.equal(computing(normProjectChecks([{ ...met, stale: true }])), true);   // an older version's verdict while the current one computes
  assert.deepEqual(normProjectChecks(undefined), []);
});

test("beside the check in the sheet and the bar: the tool and its version with met or not met and its value, or why it could not run", () => {
  const out = html(createElement(ProjectChecks, { checks: normProjectChecks([met, notMet, refused, timedOut]), where: "sheet" }));
  assert.ok(out.includes('class="pt-check t-ok"') && out.includes("the project&#x27;s tool bedroom_size@1: met (18.75 m²)"), out);
  assert.ok(out.includes('class="pt-check t-bad"') && out.includes("bedroom_size@1: not met (3.13 m²)"), out);
  assert.ok(out.includes("could not run: the guard refused what it tried") && out.includes("could not run: it took longer than its time limit"), out);
  assert.ok(!out.includes("valid"), out);                                 // never the floorplan tools' words
  assert.equal(html(createElement(ProjectChecks, { checks: [], where: "bar" })), "");
  const wait = html(createElement(ProjectChecks, { checks: [], checking: true, where: "bar" }));
  assert.ok(wait.includes("checking with the project&#x27;s tools") && wait.includes("pt-bar checking"), wait);
  const err = html(createElement(ProjectChecks, { checks: [], error: "ValueError: x", where: "bar" }));
  assert.ok(err.includes("the project&#x27;s tools could not be run: ValueError: x"), err);
});

test("the edit bar's project checks follow each step: the newest step's when done, the last ones marked checking before", () => {
  const prev = { checks: normProjectChecks([met]) };
  assert.deepEqual(barProject(prev, null, 3), { checks: [], checking: false, error: null, ended: true });      // the project has no criteria tool
  const waiting = barProject(prev, { seq: 3, state: "queued", checks: [], error: null }, 3);
  assert.equal(waiting.checking, true);
  assert.equal(waiting.ended, false);
  assert.equal(waiting.checks[0].state, "met");                           // the last step's verdict, shown as checking
  const older = barProject(prev, { seq: 2, state: "done", checks: [notMet], error: null }, 3);
  assert.equal(older.ended, false);
  assert.equal(older.checks[0].state, "met");                             // an older step's answer is not this step's
  const done = barProject(prev, { seq: 3, state: "done", checks: [refused], error: null }, 3);
  assert.equal(done.ended, true);
  assert.equal(done.checking, false);
  assert.deepEqual(done.checks.map((c) => [c.state, c.reason]), [["could not run", "refused"]]);
  const failed = barProject(prev, { seq: 3, state: "failed", checks: [], error: "RuntimeError: worker" }, 3);
  assert.deepEqual([failed.ended, failed.error, failed.checks.length], [true, "RuntimeError: worker", 0]);
});
