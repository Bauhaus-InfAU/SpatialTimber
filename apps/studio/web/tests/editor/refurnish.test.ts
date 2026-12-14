// The furnisher's busy state (IN82 part 4, R41, H310; src/studio/editor/refurnish.ts): an edit that changes the plan's
// rooms, walls or doors makes the program's furniture invalid until the check of the new plan brings new furniture;
// The architect's own pieces never do; the badge counts the seconds and gives the reason when nothing was placed; the step
// band says how many apartments are furnished.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FURNISH_NONE, badgeOf, furnishAnswered, furnishAsked, furnishOpened, furnishingWords, geomKey, isStale, nothingWhy, secondsSince } from "../../src/studio/editor/refurnish";
import type { CheckView } from "../../src/studio/editor/check";
import { stepStatus } from "../../src/studio/steps";

const plan = (w: number, furniture?: unknown) => ({ legend: { a: "Living", b: "Bath" }, rows: [`${"a".repeat(w)}bb`], doors: [], ...(furniture ? { furniture } : {}) });
const view = (p: Partial<CheckView>): CheckView => ({ seq: 1, state: "done", check: null, bar: {}, problems: [], error: null, project: null, furniture: null, ...p });
const piece = { name: "bed", char: "a", lines: [{ closed: true, points: [[0, 0], [1, 0], [1, 2]] as [number, number][] }] };

test("the key of a plan leaves the architect's own furniture out: moving their pieces invalidates nothing", () => {
  assert.equal(geomKey(plan(4)), geomKey(plan(4, { format: "stc-plan-furniture@1", rooms: { a: [] } })));
  assert.notEqual(geomKey(plan(4)), geomKey(plan(5)));
  assert.equal(geomKey(null), "");
});

test("opening: the saved furniture is valid for its plan; a resumed draft with other rooms starts as refurnishing", () => {
  const same = furnishOpened(geomKey(plan(4)), geomKey(plan(4)), 100);
  assert.equal(same.since, null);
  assert.equal(isStale(same), false);
  const resumed = furnishOpened(geomKey(plan(4)), geomKey(plan(5)), 100);
  assert.equal(resumed.since, 100);
  assert.equal(isStale(resumed), true);
});

test("a wall moved: invalid from that moment, the clock keeps its start over further steps, an undo back to the furniture's plan ends it", () => {
  const f0 = furnishOpened(geomKey(plan(4)), geomKey(plan(4)), 0);
  const f1 = furnishAsked(f0, geomKey(plan(5)), 1000);
  assert.equal(f1.since, 1000);
  assert.equal(isStale(f1), true);
  const f2 = furnishAsked(f1, geomKey(plan(6)), 2500);
  assert.equal(f2.since, 1000, "the seconds count from the first edit that made the furniture invalid");
  const back = furnishAsked(f2, geomKey(plan(4)), 3000);
  assert.equal(back.since, null);
  assert.equal(isStale(back), false);
  // a step that only moved the architect's own pieces
  const mine = furnishAsked(f0, geomKey(plan(4, { format: "stc-plan-furniture@1", rooms: { a: [] } })), 1000);
  assert.equal(mine.since, null);
});

test("the answer with furniture: valid again, the new pieces fade in once (only when they replace an invalid set)", () => {
  const busy = furnishAsked(furnishOpened("A", "A", 0), "B", 1000);
  const queued = furnishAnswered(busy, view({ state: "running" }));
  assert.equal(queued.f, busy, "a view still checking changes nothing");
  const r = furnishAnswered(busy, view({ furniture: { pieces: [piece], why: null } }));
  assert.deepEqual(r.f, { key: "B", asked: "B", since: null, why: null, at: 1 });
  assert.equal(r.fresh, true);
  assert.equal(isStale(r.f), false);
  // the same plan checked again (the architect moved one of their own pieces): no fade
  const again = furnishAnswered(r.f, view({ furniture: { pieces: [piece], why: null } }));
  assert.equal(again.fresh, false);
  assert.equal(again.f.at, 1);
});

test("nothing placed: the badge gives the Furnisher's reason, else the rooms it found no place in", () => {
  const busy = furnishAsked(furnishOpened("A", "A", 0), "B", 1000);
  const r = furnishAnswered(busy, view({ furniture: { pieces: [], why: "the plan does not parse: room b has no door" } }));
  assert.equal(r.f.since, null);
  assert.equal(r.f.why, "the plan does not parse: room b has no door");
  assert.equal(r.fresh, false);
  assert.deepEqual(badgeOf(r.f, "F2-04", 5000), { busy: false, text: "Not furnished: the plan does not parse: room b has no door" });
  const fu = { score: 0, complete: false, rooms: { a: { missing_steps: ["bed", "wardrobe"] }, b: { missing_steps: [] } } };
  assert.equal(nothingWhy(null, fu, (c) => (c === "a" ? "Bedroom" : c)), "Bedroom: no place for bed, wardrobe");
  assert.equal(nothingWhy("  ", null), "the Furnisher placed no furniture in this plan");
});

test("no furniture is coming (not a plan yet, the check failed): the trace stays, the badge says why", () => {
  const busy = furnishAsked(furnishOpened("A", "A", 0), "B", 1000);
  const np = furnishAnswered(busy, view({ problems: ["room b is cut in two"] }));
  assert.equal(np.f.since, null);
  assert.equal(np.f.why, "not a plan yet: room b is cut in two");
  assert.equal(isStale(np.f), true, "the old pieces stay as a trace");
  const failed = furnishAnswered(busy, view({ state: "failed", error: "the server did not answer" }));
  assert.equal(failed.f.why, "the check failed: the server did not answer");
  assert.equal(isStale(failed.f), true);
});

test("the badge counts whole seconds; none while the furniture is valid", () => {
  const busy = furnishAsked(furnishOpened("A", "A", 0), "B", 1000);
  assert.deepEqual(badgeOf(busy, "F2-04", 7400), { busy: true, text: "Refurnishing F2-04 · 6 s" });
  assert.equal(badgeOf(FURNISH_NONE, "F2-04", 7400), null);
  assert.equal(secondsSince(1000, 900), 0);
});

test("the step band: Furnishing N apartments in place of the Apartments step's line, outside a run", () => {
  assert.equal(furnishingWords(0), null);
  assert.equal(furnishingWords(1), "Furnishing 1 apartment");
  assert.equal(furnishingWords(2), "Furnishing 2 apartments");
  const lines = { lines: { interiors: "5 of 13 apartments with an interior" }, busy: { interiors: furnishingWords(1) } };
  assert.equal(stepStatus({ id: "interiors", state: "done", verb: "Fill" }, lines, null), "Furnishing 1 apartment");
  assert.equal(stepStatus({ id: "interiors", state: "done", verb: "Fill" }, { lines: lines.lines }, null), "5 of 13 apartments with an interior");
  assert.equal(stepStatus({ id: "interiors", state: "run", verb: "Fill" }, lines, "placing 5 of 13"), "placing 5 of 13", "a run's words come first");
});
