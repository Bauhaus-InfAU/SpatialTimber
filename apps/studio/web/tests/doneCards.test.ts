// The message of an ended task in the chat (src/studio/doneCards.ts, src/ui/DoneCard.tsx): which job gets which card and
// once, what it says from the job's own data in both languages, what it offers, its place among the messages, the count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import type { AptDesigns, JobSheet, JobView } from "../src/studio/contract";
import { doneActions, doneHead, doneSentence, doneTone, factsOf, needsSheet, newlyDone, placeDoneCards, unreadAfter } from "../src/studio/doneCards";
import type { DoneCard } from "../src/studio/doneCards";
import { DoneCardView } from "../src/ui/DoneCard";

const job = (over: Partial<JobView> = {}): JobView =>
  ({ id: "J5", kind: "design", title: "F2-01 with a loggia", apartments: [{ id: "F2-01", start: "new" }], summary: "", suggested: null, agent: null, state: "done", finished: "2027-01-02T14:10:51", plans: 1, ...over }) as JobView;
const plan = (over: object = {}) => ({ proposal: "J5/F2-01/A", apartment: "F2-01", valid: true, target: true, check: "valid, target met", unmet: [], accepted: false, fits: true, why: null, ...over });
const sheet = (plans: object[], lines: object[] = []) => ({ head: {}, result: { plans, lines }, inputs: { summary: "" }, report: {} }) as unknown as JobSheet;
const card = (j: Partial<JobView> = {}, plans: object[] | null = [plan()]): DoneCard => ({ job: job(j), facts: plans ? factsOf(sheet(plans)) : null });
const drawing = { placed: true };
const designs = (rows: object[], accepted: string | null = null, apt = "F2-01"): Record<string, AptDesigns> =>
  ({ [apt]: { accepted, drawing, proposals: rows.map((r) => ({ id: (r as { id: string }).id, job: "J5", drawing })), designs: rows } }) as unknown as Record<string, AptDesigns>;
const row = (over: object = {}) => ({ id: "J5/F2-01/A", job: "J5", letter: "A", variant: "J5-A", accepted: false, fits: true, why: null, ...over });
const inGerman = (f: () => void) => {
  try {
    setLang("de");
    f();
  } finally {
    setLang("en");
  }
};

test("each ended task once, the architect's edits never; the sheet only where the card needs it", () => {
  const had = new Set(["J4"]);
  const ended = [job(), job({ id: "J4" }), job({ id: "J6", kind: "edit" }), job({ id: "J7", state: "failed" }), job({ id: "J8", state: "working" })];
  assert.deepEqual(newlyDone(ended, had).map((j) => j.id), ["J5", "J7"]);
  assert.deepEqual(newlyDone(ended, new Set(["J4", "J5", "J7"])), []);
  assert.ok(needsSheet(job()) && needsSheet(job({ kind: "archive" })) && needsSheet(job({ kind: "brief" })));
  assert.ok(!needsSheet(job({ state: "failed" })) && !needsSheet(job({ kind: "research" })));
  assert.ok(!needsSheet(job({ kind: "archive", title_code: { text: "Fill the apartments (F1)", code: "job.title.fill", params: { run: "F1" } } })), "a Run's placement: its large sheet is not read while the Run goes on");
});

test("the words: what was made and the result, 'meets all criteria' only where the check says so", () => {
  assert.equal(doneHead(card()), "Ready: F2-01 with a loggia");
  assert.equal(doneSentence(card()), "The plan for F2-01 meets all criteria.");
  assert.equal(doneTone(card()), "ok");
  const unmet = card({}, [plan({ target: false, unmet: [{ id: "c1", name: "Loggia on the facade" }, { id: "c2", name: "Bathroom size" }] })]);
  assert.equal(doneSentence(unmet), "The plan for F2-01 does not meet 2 criteria: Loggia on the facade, Bathroom size.");
  assert.equal(doneTone(unmet), "plain");
  for (const p of [plan({ unmet: null }), plan({ target: false, check: "valid, target not met" }), plan({ valid: false, check: "not valid" }), plan({ valid: null, target: null, check: null, unmet: null })]) {
    const c = card({}, [p]);
    assert.doesNotMatch(doneSentence(c), /meets all/, JSON.stringify(p));
    assert.equal(doneTone(c), "plain");
  }
  assert.equal(doneSentence(card({}, [plan({ valid: null, target: null, check: null, unmet: null })])), "The plan for F2-01 has not been checked against the criteria.");
  assert.equal(doneSentence(card({}, [plan({ valid: false, check: "not valid" })])), "The plan for F2-01 was checked: not valid.");
  const three = (n: number) => [0, 1, 2].map((i) => plan({ proposal: `J5/F2-01/${"ABC"[i]}`, target: i < n, unmet: i < n ? [] : [{ id: "c1", name: "x" }] }));
  assert.equal(doneSentence(card({}, three(3))), "3 plans for F2-01: all of them meet all criteria.");
  assert.equal(doneSentence(card({}, three(1))), "3 plans for F2-01: 1 of them meets all criteria.");
  assert.equal(doneSentence(card({}, three(0))), "3 plans for F2-01: none of them meets all criteria.");
  assert.equal(doneSentence(card({}, [])), "The task ended without a plan for F2-01.");
  assert.equal(doneTone(card({}, [])), "plain");
  assert.equal(doneSentence(card({ plans: 2 }, null)), "It made 2 plans for F2-01.", "its sheet was not read: the task's own count");
  assert.equal(doneTone(card({ plans: 2 }, null)), "plain");
});

test("a failed or stopped task says so, without the colour of success", () => {
  const failed = card({ state: "failed", error: "The agent stopped: no credit" }, null);
  assert.equal(doneHead(failed), "Failed: F2-01 with a loggia");
  assert.equal(doneSentence(failed), "The task ended without a result: The agent stopped: no credit");
  assert.equal(doneTone(failed), "failed");
  assert.equal(doneSentence(card({ state: "failed" }, null)), "The task ended without a result.");
  const stopped = card({ state: "stopped" }, null);
  assert.equal(doneHead(stopped), "Stopped: F2-01 with a loggia");
  assert.equal(doneSentence(stopped), "The task was stopped before it had a result.");
  assert.equal(doneTone(stopped), "plain");
  assert.deepEqual(doneActions(failed, designs([row()])), { show: null, use: null, inUse: false });
});

test("the other kinds: a brief task's changes, a Run's placement by its own summary, a report by its sheet", () => {
  const brief: DoneCard = { job: job({ kind: "brief" }), facts: factsOf(sheet([], [{}, {}])) };
  assert.match(doneSentence(brief), /^It proposes 2 changes to the /);
  assert.equal(doneSentence(card({ kind: "research" }, null)), "The result is on the task's sheet.");
  const fill = (fallback: boolean) => card({
    kind: "archive", title: "Fill the apartments (F1)", title_code: { text: "Fill the apartments (F1)", code: "job.title.fill", params: { run: "F1" } },
    summary: "The fill F1 placed 15 interiors.", summary_codes: [{ text: "The fill F1 placed 15 interiors.", code: "job.summary.fill.chosen" }, ...(fallback ? [{ text: "x", code: "job.summary.fill.fallback" }] : [])],
  }, null);
  assert.equal(doneSentence(fill(false)), "The fill F1 placed 15 interiors.");
  assert.equal(doneTone(fill(false)), "ok");
  assert.equal(doneTone(fill(true)), "plain", "an apartment got an interior that does not comply");
});

test("in German", () => inGerman(() => {
  assert.equal(doneHead(card()), "Fertig: F2-01 with a loggia");
  assert.equal(doneSentence(card()), "Der Grundriss für F2-01 erfüllt alle Kriterien.");
  assert.equal(doneSentence(card({}, [plan({ target: false, unmet: [{ id: "zz", name: "Loggia" }] })])), "Der Grundriss für F2-01 erfüllt 1 Kriterium nicht: Loggia.");
  assert.equal(doneHead(card({ state: "failed" }, null)), "Fehlgeschlagen: F2-01 with a loggia");
  assert.equal(doneSentence(card({ state: "stopped" }, null)), "Der Auftrag wurde angehalten, bevor ein Ergebnis vorlag.");
  assert.equal(doneSentence(card({ plans: 1 }, null)), "1 Grundriss wurde für F2-01 erstellt.");
}));

test("what it offers follows the designs of the floor plan shown", () => {
  const c = card();
  assert.deepEqual(doneActions(c, designs([row()], "J1/F2-01/A")), { show: { "F2-01": "J5/F2-01/A" }, use: ["J5/F2-01/A"], inUse: false });
  assert.deepEqual(doneActions(c, designs([row()], "J5/F2-01/A")), { show: { "F2-01": "J5/F2-01/A" }, use: null, inUse: true });
  assert.equal(doneActions(c, designs([row({ why: "the outline has changed" })])).use, null);
  assert.deepEqual(doneActions(c, designs([row({ fits: false })])), { show: null, use: null, inUse: false });
  assert.deepEqual(doneActions(c, {}), { show: null, use: null, inUse: false }, "another floor plan is shown");
  assert.deepEqual(doneActions(card({ walls: true }), designs([row()])), { show: null, use: null, inUse: false }, "moved walls have their own card");
  const ab = [plan(), plan({ proposal: "J5/F2-01/B" })];
  const two = doneActions(card({}, ab), designs([row(), row({ id: "J5/F2-01/B" })]));
  assert.deepEqual(two, { show: { "F2-01": "J5/F2-01/A" }, use: null, inUse: false }, "candidates: shown, chosen on the sheet");
  const all = { ...designs([row()]), ...designs([row({ id: "J5/F2-02/A" })], null, "F2-02") };
  assert.deepEqual(doneActions(card({}, [plan(), plan({ proposal: "J5/F2-02/A", apartment: "F2-02" })]), all).use, ["J5/F2-01/A", "J5/F2-02/A"]);
});

test("its place among the messages by the time the task ended; a cleared chat leaves the earlier ones out", () => {
  const items = ["2027-01-02T14:06:00", "2027-01-02T14:08:00", "2027-01-02T14:20:00"].map((at) => ({ kind: "turn", at }));
  const timeOf = (x: { at: string }) => Date.parse(x.at);
  const order = (cards: DoneCard[], cleared?: string) => placeDoneCards(items, cards, timeOf as never, cleared ?? null).map((x) => ("card" in x ? (x as { card: DoneCard }).card.job.id : "t"));
  const early = card({ id: "J4", finished: "2027-01-02T14:07:00" }, null), late = card({ id: "J9", finished: null }, null);
  assert.deepEqual(order([late, card(), early]), ["t", "J4", "t", "J5", "t", "J9"]);
  assert.deepEqual(order([late, card(), early], "2027-01-02T14:09:00"), ["t", "t", "J5", "t", "J9"]);
});

test("the count on the closed chat: new cards add, opening it reads them all", () => {
  assert.equal(unreadAfter(0, 1, false), 1);
  assert.equal(unreadAfter(1, 2, false), 3);
  assert.equal(unreadAfter(3, 1, true), 0);
});

test("the card drawn: the two actions, or the way to the sheet", () => {
  const draw = (c: DoneCard, d: Record<string, AptDesigns>) => renderToStaticMarkup(createElement(DoneCardView, { card: c, acts: { designs: d, show: () => undefined, use: () => undefined }, onOpenSheet: () => undefined }));
  const ok = draw(card(), designs([row()], "J1/F2-01/A"));
  assert.match(ok, /class="sn-done is-ok"/);
  assert.match(ok, />Show on the plan<\/button>.*>Use this design<\/button>/);
  assert.doesNotMatch(ok, /design sheet/);
  const used = draw(card(), designs([row()], "J5/F2-01/A"));
  assert.match(used, /In use/);
  assert.doesNotMatch(used, /Use this design/);
  const failed = draw(card({ state: "failed" }, null), {});
  assert.match(failed, /class="sn-done is-failed"/);
  assert.match(failed, /Open the design sheet/);
  assert.doesNotMatch(failed, /is-ok|Show on the plan/);
});

test("the page: a task that ends leaves its card; the line at the foot says it only while the chat is locked", () => {
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /void done\.add\(ended\);/);
  assert.match(app, /if \(ids\.length && !chatLock\.shown\) p\.say\(textsIn\(CHAT\)\.jobsDone/);
  assert.equal(app.split(".jobsDone(").length - 1, 1, "not said twice");
});
