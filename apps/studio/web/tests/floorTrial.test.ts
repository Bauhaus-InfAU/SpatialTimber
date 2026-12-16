// The plan while Floor generates: the real candidates, as the Apartment Mix shows them (src/studio/floorTrial.ts,
// src/building/floorPreview.ts, src/ui/useFloorTrial.ts). Against a real run of the engine on the reference bar: the
// second worker's count is the engine's own (read from its progress), its candidate n is the floor the engine's own
// batch places at that slot, and every floor the engine keeps is one of them. Then the pure parts: which candidate to
// ask for, the floors drawn, the tag's words; and the page: no stand-in, no fade with reduced motion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINES, buildRankedCatalog, createCatalog } from "../src/building/her";
import { inputsFromExport } from "../src/building/io";
import { prepare } from "../src/building/model";
import { candidateOf, previewJob } from "../src/building/floorPreview";
import { FILL_BATCH, PLACING_END, TRIAL_TICK_MS, candidateAt, owedAfter, placedOf, trialFloors, trialStart, trialTag, trialWith } from "../src/studio/floorTrial";
import type { TrialCand } from "../src/studio/floorTrial";

const here = path.dirname(fileURLToPath(import.meta.url));
const ref = path.join(here, "..", "..", "..", "..", "engines", "apartment-mix", "reference");
const params = { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 };
const bar = () => inputsFromExport(JSON.parse(readFileSync(path.join(ref, "inputs", "bar-25x12.json"), "utf8")), params);
const src = (f: string) => readFileSync(path.join(here, "..", "src", f), "utf8");
const rings = (l: { units: { rings: unknown }[] } | null) => (l ? JSON.stringify(l.units.map((u) => u.rings)) : "null");

for (const same of [false, true]) {
  test(`the second worker's candidates are the engine's own (${same ? "same plan on every floor" : "a plan per floor"})`, () => {
    const b = bar();
    const p = prepare(b, { sameFloors: same });
    const req = { inputs: p.inputs, combos: p.combos, coreCount: p.activeCores.length };
    const job = previewJob(req)!;
    assert.ok(job && job.total > 0);
    assert.equal(job.every, same && b.program.floors > 1);
    assert.equal(job.total, job.slots.length * ENGINES.length);
    // the count: the engine reports 0.02 + 0.53 * done / total after each batch of FILL_BATCH, per method
    const msgs: { stage: string; fraction: number }[] = [];
    const cat = buildRankedCatalog(req.inputs, req.combos, req.coreCount, (m) => msgs.push(m));
    const placing = msgs.filter((m) => m.stage.startsWith("Placing"));
    const batches = Math.ceil(job.slots.length / FILL_BATCH);
    assert.equal(placing.length, batches * ENGINES.length, "one report per batch and method");
    assert.ok(Math.abs(placing[0].fraction - (0.02 + (0.53 * Math.min(FILL_BATCH, job.slots.length)) / job.total)) < 1e-9, "the engine's total is the second worker's");
    assert.equal(placedOf(placing[0], job.total), Math.min(FILL_BATCH, job.slots.length));
    assert.equal(placedOf(placing[placing.length - 1], job.total), job.total);
    assert.deepEqual([...new Set(placing.map((m) => m.stage))], ["Placing with Apartments-first", "Placing with Fragments"], "the methods in the order of ENGINES");
    assert.deepEqual(ENGINES, ["freeform", "strips"]);
    assert.ok(msgs.find((m) => m.stage === "Ranking the floor plans")!.fraction >= PLACING_END);
    // candidate n, placed alone, is the floor the engine's own batch (fillAll) places at that slot
    const batch = createCatalog(req.inputs, job.space);
    batch.fillAll();
    const mine = new Set<string>();
    for (let n = 1; n <= job.total; n++) {
      const c = candidateOf(job, n);
      const s = job.slots[(n - 1) % job.slots.length];
      assert.equal(c.n, n);
      assert.equal(c.engine, ENGINES[Math.floor((n - 1) / job.slots.length)]);
      assert.equal(c.f, s.f);
      assert.equal(rings(c.layout), rings(batch.get(s.a, s.f, s.b, s.c, c.engine)), `candidate ${n}: the same apartments as in the engine's batch`);
      mine.add(c.engine + rings(c.layout));
    }
    // every floor the run keeps is one of the candidates shown
    for (const [key, l] of cat.snapshot().entries) if (l) assert.ok(mine.has(key.split(":")[4] + rings(l)), `the kept floor ${key} was a candidate`);
    // the last candidate of each floor of the recipes
    assert.equal(job.lastOf.length, same ? 1 : b.program.floors);
    job.lastOf.forEach((n, f) => assert.equal(candidateOf(job, n).f, f));
    assert.equal(Math.max(...job.lastOf), job.total);
  });
}

test("nothing to place: no job, so the plan keeps the bare slab", () => {
  const b = bar();
  const p = prepare(b);
  assert.equal(previewJob({ inputs: p.inputs, combos: [], coreCount: p.activeCores.length }), null);
});

test("the batch size is the engine's own", () => {
  const cat = readFileSync(path.join(ref, "..", "apartment-mix-app", "src", "catalog.ts"), "utf8");
  assert.match(cat, new RegExp(`const FILL_BATCH = ${FILL_BATCH};`));
  assert.match(cat, /fraction: 0\.02 \+ \(0\.53 \* done\) \/ Math\.max\(1, total\)/);
  assert.match(cat, /stage: "Ranking the floor plans", fraction: 0\.56/);
});

test("which candidate to ask for: one of the batch she places now, one further per tick; after placing each floor's last", () => {
  assert.equal(placedOf(null, 960), 0);
  assert.equal(placedOf({ stage: "Dealing candidates", fraction: 0 }, 960), 0);
  assert.equal(placedOf({ stage: "Placing with Apartments-first", fraction: 0.02 + (0.53 * 480) / 960 }, 960), 480);
  assert.equal(placedOf({ stage: "Snapping buildings to the columns", fraction: 0.7 }, 960), 960);
  assert.equal(placedOf({ stage: "Placing with Fragments", fraction: 0.4 }, 0), 0);
  assert.equal(candidateAt(0, 960, 0), 1, "before her first report: the first batch");
  assert.equal(candidateAt(48, 960, 0), 49);
  assert.equal(candidateAt(48, 960, 5), 54);
  assert.equal(candidateAt(48, 960, 500), 96, "never past the batch she is placing");
  assert.equal(candidateAt(940, 960, 500), 960);
  assert.equal(candidateAt(960, 960, 3), 960);
  assert.equal(candidateAt(0, 0, 3), 0);
  assert.ok(TRIAL_TICK_MS >= 100 && TRIAL_TICK_MS <= 250, "several a second");
  assert.equal(owedAfter([900, 960], [900, 700]), 960);
  assert.equal(owedAfter([900, 960], []), 900);
  assert.equal(owedAfter([900, 960], [900, 960]), 0);
});

test("the floors and the tag: each floor its last candidate, a hole is the bare slab, the tag names the candidate as the Apartment Mix does", () => {
  type L = { units: number[] };
  const c = (o: Partial<TrialCand<L>>): TrialCand<L> => ({ n: 1, total: 5376, engine: "freeform", f: 0, every: false, wanted: 6, layout: { units: [1, 2, 3, 4, 5] }, ...o });
  let t = trialStart<L>();
  assert.deepEqual(trialFloors(t, 3), [undefined, undefined, undefined]);
  assert.equal(trialTag(t, null), "waiting for the first candidate");
  assert.equal(trialTag(t, 1), "Floor 2 · waiting for its first candidate");
  t = trialWith(t, c({ n: 1234, f: 1, engine: "strips" }), 3);
  assert.deepEqual(trialFloors(t, 3), [undefined, { units: [1, 2, 3, 4, 5] }, undefined]);
  assert.equal(trialTag(t, null), "Floor 2 · candidate 1,234 · Fragments · 5 of 6 apartments");
  assert.equal(trialTag(t, 1), "Floor 2 · candidate 1,234 · Fragments · 5 of 6 apartments");
  assert.equal(trialTag(t, 0), "Floor 1 · waiting for its first candidate", "one floor shown: its own candidate");
  // a method that placed nothing: the bare slab, said so
  t = trialWith(t, c({ n: 1300, f: 2, layout: null }), 3);
  assert.equal(trialFloors(t, 3)[2], undefined);
  assert.equal(trialTag(t, null), "Floor 3 · candidate 1,300 · Apartments-first · 0 of 6 apartments");
  assert.equal(trialTag({ ...t, after: true }, 1), "Floor 2 · last candidate 1,234 · Fragments · 5 of 6 apartments");
  // same plan on every floor: the candidate on every floor
  const e = trialWith(trialStart<L>(), c({ n: 7, every: true }), 3);
  assert.deepEqual(trialFloors(e, 3).map((l) => l?.units.length), [5, 5, 5]);
  assert.equal(trialTag(e, null), "Every floor · candidate 7 · Apartments-first · 5 of 6 apartments");
  assert.equal(trialTag(e, 2), "Every floor · candidate 7 · Apartments-first · 5 of 6 apartments");
  for (const s of [trialTag(t, null), trialTag(e, 2)]) assert.ok(!s.includes("\n"), "one line");
});

test("the page: her canvas draws the candidates as it draws an option's floors; a failing second worker leaves the slab; no fade with reduced motion; nothing of the Apartment Mix imported", () => {
  const her = src("ui/BuildingCanvas.tsx");
  assert.match(her, /const trialLayouts = useMemo\(\(\) => \(trial \? trialFloors\(trial, b\.program\.floors\) : null\)/);
  assert.match(her, /floorLayouts=\{herLayouts\}/, "the same drawing as an option's floors");
  assert.match(her, /\{trial\s+\? trialTag\(trial, one\)/, "the tag in the plan: the floor shown, or the newest of all");
  assert.match(her, /: s\.solving\s+\? "generating the floor plans"/, "no candidate to name (before the first, or the second worker failed): the plain words, the bare slab");
  assert.match(her, /el\.classList\.add\("sn-rs-cand"\)/);
  const hook = src("ui/useFloorTrial.ts");
  assert.match(hook, /worker\.onerror = \(\) => \{\s+end\(\);\s+setTrial\(null\);/, "a crash: back to the bare slab");
  assert.match(hook, /if \(total > 0\) setTrial\(trialStart<FloorLayout>\(\)\);\s+else end\(\);/, "nothing to place: the bare slab");
  assert.doesNotMatch(hook, /say\(|console\./, "never an error on screen");
  const css = src("styles/runstage.css");
  assert.match(css, /\.sn-rs-cand \{ animation: sn-rs-cand \.14s ease-out; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s+\.sn-rs-cand,[^}]*\{ animation: none;/);
  assert.doesNotMatch(css, /sn-rs-hatch|sn-rs-slab|sn-rs-edge/);
  for (const f of ["building/floorPreview.ts", "building/floorPreview.worker.ts", "studio/floorTrial.ts", "ui/useFloorTrial.ts"]) assert.doesNotMatch(src(f), /apps\/mix|\/mix\/web|from "[^"]*\/mix\//, `${f} imports nothing of another tool`);
});
