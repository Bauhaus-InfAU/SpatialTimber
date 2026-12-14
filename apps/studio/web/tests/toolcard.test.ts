// Tools agents write (DP23; STEP2.md section 5, WP5): the tool card's model, its place among the chat's messages, the
// Numbers row's label of a project tool, and the script marks of the job sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardActions, cardStatus, lineWords, normToolCards, placeToolCards, scriptFileUrl, scriptMarks, testRows, toolLabel } from "../src/studio/toolcard";

const raw = (over: Record<string, unknown> = {}) => ({
  id: "T1", job: "J3", job_title: "Hall tool", state: "open", ok: true, name: "hall_share", title: "Hall share",
  explains: "The share of halls. It counts hall cells.",
  serves: { file: "measures", id: "tool-hall_share", new: true, line: "**Hall share.** Halls take at most **12 %** of the area.", title: "Hall share." },
  output: { headline: "share", unit: "", kind: "number", better: "lower" }, aggregate: "mean_by_area",
  tests: [
    { design: "J1/F1-02/A", expect: { rooms: 2, share: 0 }, got: { rooms: 2, share: 0 }, ok: true, picture_url: "/api/studio/job_picture?x" },
    { design: "J1/F2-02/A", expect: { rooms: 3, share: 0 }, got: { rooms: 2, share: 0 }, ok: false, why: "by hand" },
  ],
  checks: [{ id: "fields", title: "The proposal is complete", ok: true, detail: "" }, { id: "tests", title: "Tests", ok: true, detail: "" }],
  designs: 5, script: "def measure(brief, plan, line):\n    return {}\n", version: 1, replaces: null, at: "2026-10-19T10:00:05",
  added: null, dismissed: null, ...over,
});

test("tool cards are read from the route; a card without id or job is left out", () => {
  const cs = normToolCards({ cards: [raw(), { id: "T2" }, null, raw({ id: "T3", state: "weird" })] });
  assert.deepEqual(cs.map((c) => c.id), ["T1", "T3"]);
  assert.equal(cs[1].state, "broken");
  assert.equal(cs[0].serves.new, true);
  assert.equal(normToolCards([raw()]).length, 1);
});

test("Add only for an open card whose checks passed; no Add when a check failed; nothing once added or dismissed", () => {
  const [c] = normToolCards([raw()]);
  assert.deepEqual(cardActions(c), { add: true, notNow: true });
  const [bad] = normToolCards([raw({ ok: false, checks: [{ id: "tests", title: "Tests", ok: false, detail: "2 of 3 met" }] })]);
  assert.deepEqual(cardActions(bad), { add: false, notNow: true });
  assert.equal(cardStatus(bad), "1 of 1 checks failed, so it cannot be added");
  const [added] = normToolCards([raw({ state: "added", added: { v: 2, at: "x" } })]);
  assert.deepEqual(cardActions(added), { add: false, notNow: false });
  assert.equal(cardStatus(added), "Added to the toolbox as hall_share@2");
  const [gone] = normToolCards([raw({ state: "dismissed" })]);
  assert.deepEqual(cardActions(gone), { add: false, notNow: false });
  assert.equal(cardStatus(normToolCards([raw({ replaces: 1, version: 2 })])[0]), "All checks passed; it would replace version 1 as version 2");
});

test("the line it serves and its tests in words: the agent's value beside the script's", () => {
  const [c] = normToolCards([raw()]);
  assert.equal(lineWords(c), "A new measures line: Hall share. Halls take at most 12 % of the area.");
  assert.equal(lineWords(normToolCards([raw({ serves: { file: "criteria", id: "max-hall", new: false, title: "Small halls." } })])[0]),
    'The criteria line "Small halls."');
  const rows = testRows(c);
  assert.deepEqual(rows.map((r) => [r.design, r.agent, r.script, r.ok]), [
    ["J1/F1-02/A", "rooms 2, share 0", "rooms 2, share 0", true],
    ["J1/F2-02/A", "rooms 3, share 0", "rooms 2, share 0", false],
  ]);
  assert.equal(rows[0].picture, "/api/studio/job_picture?x");
});

test("a tool card goes among the chat's messages at its job's end", () => {
  type It = { kind: "turn"; at: string };
  const items: It[] = [{ kind: "turn", at: "2026-10-19T10:00:00" }, { kind: "turn", at: "2026-10-19T10:00:10" }];
  const [c] = normToolCards([raw()]);
  const out = placeToolCards(items, [c], (x) => Date.parse(x.at));
  assert.deepEqual(out.map((x) => x.kind), ["turn", "tool", "turn"]);
  const late = placeToolCards(items, normToolCards([raw({ at: "2026-10-19T11:00:00" }), raw({ id: "T2", at: null })]), (x) => Date.parse(x.at));
  assert.deepEqual(late.map((x) => (x.kind === "tool" ? (x as { card: { id: string } }).card.id : "turn")), ["turn", "turn", "T1", "T2"]);
});

test("a Numbers row of a project tool names the tool and its version", () => {
  assert.equal(toolLabel({ from: "project tool", tool: "hall_share@1" }), "the project's tool hall_share@1");
  assert.equal(toolLabel({ from: "tool" }), null);
  assert.equal(toolLabel({ from: "agent" }), null);
});

test("the sheet lists the numbers of an agent's own scripts once per plan, and a claim without its run as judgement", () => {
  const design = {
    items: [{ file: "goals", id: "little-hall-area", how: "script", script: { name: "hall", run: 2, sha256: "ab" } },
            { file: "criteria", id: "x", how: "judgement", script_claimed: { name: "ghost", run: 7 }, problem: "script run not found" },
            { file: "criteria", id: "y", how: "tool" }],
    measures_how: { "hall-share": { how: "script", script: { name: "hall", run: 2 } } },
  };
  const marks = scriptMarks({ "J4/F1-02/A": { design }, "F1-02/A": { design } });
  assert.equal(marks.length, 3);
  assert.deepEqual(marks.map((m) => [m.plan, m.what, m.ok]), [["F1-02/A", "goals little-hall-area", true], ["F1-02/A", "criteria x", false], ["F1-02/A", "measure hall-share", true]]);
  assert.equal(marks[0].words, "computed by the agent's own script hall (run 2)");
  assert.match(marks[1].words, /ghost \(run 7\), but script run not found: shown as the agent's judgement/);
  assert.equal(scriptMarks(null).length, 0);
  assert.equal(scriptFileUrl("C:/p", "J4", "hall", 2, "output.txt"), "/api/studio/tool_file?folder=C%3A%2Fp&job=J4&path=scripts%2Fhall%2F2%2Foutput.txt");
});
