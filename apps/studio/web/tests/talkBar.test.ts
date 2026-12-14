// The chat and task bar (IN82 part 5, R43, H310; src/studio/talkBar.ts, src/studio/context.ts, src/ui/TaskPill.tsx): the
// context chips start with the step and the subdivision, a click leaves one out and the agent then no longer gets it;
// the running task's pill names what runs, its seconds and how many more; nothing runs, no pill.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildContext, chips, removeChip } from "../src/studio/context";
import type { JobView, SelectionItem } from "../src/studio/contract";
import { pillOf, pillTicks, runningItems } from "../src/studio/talkBar";
import { TaskPill } from "../src/ui/TaskPill";

const A: SelectionItem = { apartment: "F2-04", room: null, design: "J6/F2-04/A" };
const none = { excluded: new Set<string>(), attached: new Set<string>(), comments: [], sheet: null };

test("the chips: the step and the subdivision first, then the selection", () => {
  const list = chips({ ...none, selection: [A], step: "Apartments", subdivision: "S3" });
  assert.deepEqual(list.map((c) => [c.kind, c.label]), [["step", "Apartments"], ["subdivision", "S3"], ["selection", "F2-04"]]);
  assert.deepEqual(buildContext("S3", list, none.excluded), { subdivision: "S3", selection: [A], comments: [], sheet: null, step: "Apartments" });
  // nothing opened yet: no step, no subdivision chip
  assert.deepEqual(chips({ ...none, selection: [], step: null, subdivision: null }), []);
});

test("a click on a chip leaves it out: no step, no subdivision (said as left out), no selection", () => {
  let st: { selection: SelectionItem[]; excluded: ReadonlySet<string>; attached: ReadonlySet<string> } = { selection: [A], excluded: new Set<string>() as ReadonlySet<string>, attached: new Set<string>() as ReadonlySet<string> };
  const make = () => chips({ ...none, ...st, step: "Apartments", subdivision: "S3" });
  st = removeChip(make().find((c) => c.kind === "step")!, st);
  st = removeChip(make().find((c) => c.kind === "subdivision")!, st);
  const list = make();
  assert.deepEqual(list.map((c) => c.kind), ["selection"]);
  assert.deepEqual(buildContext("S3", list, st.excluded), { subdivision: null, selection: [A], comments: [], sheet: null, left_out: ["subdivision"] });
  st = removeChip(list[0], st);
  assert.deepEqual(st.selection, [], "a selection chip deselects on the canvas, as before");
  assert.deepEqual(buildContext("S3", make(), st.excluded), { subdivision: null, selection: [], comments: [], sheet: null, left_out: ["subdivision"] });
  // without the excluded set (the callers of before): the subdivision as given
  assert.equal(buildContext("S3", [], undefined).subdivision, "S3");
});

const job = (over: Partial<JobView>): JobView => ({ id: "J8", kind: "design", title: "Bedrooms to the courtyard", apartments: [], summary: "", suggested: null, agent: null, state: "working", ...over }) as JobView;
const NOW = Date.parse("2026-12-03T10:00:30Z");

test("the pill: the step run first, then a question, the agent, a working task, a waiting one, the furnisher", () => {
  assert.equal(pillOf({ run: null, agent: null, jobs: [], furnishing: null }, NOW), null);
  const all = { run: { words: "Apartments: placing 5 of 13" }, agent: { since: "2026-12-03T10:00:24Z" }, jobs: [job({ id: "J9", state: "waiting" }), job({ id: "J7", started: "2026-12-03T09:58:30Z" }), job({ id: "J8", state: "asking", question: { n: 1, question: "Which bedroom?", options: [] } as never })], furnishing: { n: 1, secs: 6 } };
  assert.deepEqual(runningItems(all, NOW).map((x) => x.label), ["Apartments: placing 5 of 13", "J8 asks you", "Studio agent: working", "J7 design", "J9 waits", "Furnishing 1"]);
  const p = pillOf(all, NOW)!;
  assert.equal(p.text, "Apartments: placing 5 of 13");
  assert.equal(p.more, 5);
  assert.equal(pillOf({ ...all, run: null, jobs: [] }, NOW)!.text, "Studio agent: working · 6 s");
  assert.equal(pillOf({ run: null, agent: null, jobs: [job({ id: "J7", started: "2026-12-03T09:58:30Z" })], furnishing: null }, NOW)!.text, "J7 design · 2 min 00 s");
  assert.equal(pillOf({ run: null, agent: null, jobs: [], furnishing: { n: 2, secs: 6 } }, NOW)!.text, "Furnishing 2 · 6 s");
  // The architect's own edits are designs, not tasks; ended tasks are not running
  assert.equal(pillOf({ run: null, agent: null, jobs: [job({ kind: "edit" as never }), job({ state: "done" })], furnishing: null }, NOW), null);
  assert.equal(pillTicks({ run: null, agent: null, jobs: [job({ state: "done" })], furnishing: null }), false);
  assert.equal(pillTicks({ run: null, agent: null, jobs: [], furnishing: { n: 1, secs: 0 } }), true);
});

test("the pill drawn: spinner, words, the count of the others; a click opens the task list", () => {
  const html = renderToStaticMarkup(createElement(TaskPill, { run: null, agent: null, jobs: [job({ id: "J7", started: new Date(Date.now() - 6000).toISOString() }), job({ id: "J9", state: "waiting" })], furnishing: null, onOpen: () => undefined }));
  assert.match(html, /class="sn-pill busy"/);
  assert.match(html, /<i class="spin"/);
  assert.match(html, /J7 design · \d s/);
  assert.match(html, /\+1/);
  assert.match(html, /Open the task list/);
  assert.equal(renderToStaticMarkup(createElement(TaskPill, { run: null, agent: null, jobs: [], furnishing: null, onOpen: () => undefined })), "");
});
