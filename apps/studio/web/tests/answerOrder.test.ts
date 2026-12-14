// H372: the page said "0 of 12 placed" while Walls ran, although the fill had put 11 designs in use: an answer to a
// question sent before the fill's designs went in use came after the answer to one sent later, and replaced it
// (src/studio/answerOrder.ts; ui/useCanvasData.ts `useDesigns` and ui/StepPanel.tsx `useSteps` take answers in order).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerOrder } from "../src/studio/answerOrder";

/** A reader as the page's hooks read: ask, and take the answer only when the order lets it. */
function reader<T>(order = answerOrder()) {
  let shown: T | null = null;
  return {
    order,
    shown: () => shown,
    read: async (answer: Promise<T>) => {
      const n = order.send();
      const a = await answer;
      if (order.take(n)) shown = a;
    },
  };
}

const later = <T,>(v: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(v), ms));

test("The architect's run (H372): the read sent when the job ended (none in use yet) answers after the read sent when the fill ended (11 in use); the page keeps 11", async () => {
  const r = reader<number>();
  const a = r.read(later(0, 40));   // sent at the job's end, before the accept: draws the 11 proposals, slow
  const b = r.read(later(11, 5));   // sent at the fill's end, after the accept
  await Promise.all([a, b]);
  assert.equal(r.shown(), 11, "the older answer, which saw no design in use, must not replace the newer one");
});

test("answers in the order sent are all taken; a newer answer still on its way never holds an older one back", async () => {
  const o = answerOrder();
  const n1 = o.send();
  const n2 = o.send();
  const n3 = o.send();
  assert.equal(o.take(n1), true, "the first answer is taken while the later ones are still on their way (a poll every 2 s)");
  assert.equal(o.take(n3), true);
  assert.equal(o.take(n2), false, "an answer older than one taken is dropped");
  assert.equal(o.take(n3), false, "one answer is taken once");
});

test("another subdivision: every answer still on its way is dropped, the next question's is taken", () => {
  const o = answerOrder();
  const old = o.send();
  o.reset();
  const fresh = o.send();
  assert.equal(o.take(old), false);
  assert.equal(o.take(fresh), true);
});

test("a poll slower than its interval still shows answers (no question waits for the newest)", async () => {
  const r = reader<number>();
  const reads: Promise<void>[] = [];
  const seen: (number | null)[] = [];
  for (let i = 1; i <= 5; i++) {
    reads.push(r.read(later(i, 30)));
    await later(null, 10);
    seen.push(r.shown());
  }
  await Promise.all(reads);
  assert.equal(r.shown(), 5);
  assert.ok(seen.some((x) => x !== null), "answers come in while newer questions are still on their way");
});

// The cause the architect met (H372, measured on their copy: the designs read after the fill took 12.4 s, Walls started at the
// fill's end): between the end of a fill and the read of the designs it put in use, the page held the designs from
// before the fill (none on a new floor plan) and said "0 of 12 placed", drew an empty plan and listed 11 apartments as
// "no interior chosen". Now Apartments reads them (its line, the Interiors numbers), the fill's last frame stays on
// the plan, and a run's Apartments step ends only once they are in: Walls starts over the placed interiors.
import { readIn } from "../src/studio/answerOrder";
import { PLACED_READING, stepStates } from "../src/studio/pipeline";
import { DEFAULT_PIPELINE } from "../src/studio/pipeline";
import type { PipeFacts } from "../src/studio/pipeline";

test("the read asked at the fill's end is in once an answer to it (or to a later read) came", () => {
  assert.equal(readIn(0, 0), true, "none asked: nothing to wait for");
  assert.equal(readIn(7, 6), false, "the read asked at the fill's end is on its way");
  assert.equal(readIn(7, 7), true);
  assert.equal(readIn(7, 9), true);
});

test("while the placed interiors are read, Apartments says so: never \"0 of 12 placed\" for the designs from before the fill", () => {
  const apts = Array.from({ length: 12 }, (_, i) => `A${i}`);
  const f: PipeFacts = {
    subdivision: "S1", needs: null, buildingChange: null, floorByRun: true, firstNow: "G1-3", inUseKey: "G1-3", kept: 125,
    apartments: 12, withDesign: 0, filled: true, outlinesMoved: false, takenOut: [], locked: [], empty: apts, unplaced: [],
    structureRun: false, structureCurrent: false, interiorsChanged: [], supportsChanged: false, criteria: null,
    settings: DEFAULT_PIPELINE, made: {}, busy: { apartments: PLACED_READING },
  };
  const s = stepStates(f, { apartments: "0 of 12 placed" }, null, null)[1];
  assert.deepEqual([s.state, s.line], ["busy", "reading the placed interiors"]);
  const run = readFileSync(new URL("../src/ui/useRun.ts", import.meta.url), "utf8");
  assert.match(run, /until\(\(x\) => x\.designsRead !== false, DESIGNS_WAIT_MS\)/, "a run's Apartments step waits for the read before Walls starts");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /fillRead\.current = designs\.asked\(\);/);
  assert.match(app, /designsRead: designsIn,/);
  assert.match(app, /reading=\{!designsIn\}/);
});
