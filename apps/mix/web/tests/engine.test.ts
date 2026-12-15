import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, START_PROGRAM, blockedWhy, buildingOf, inputsOf, replace, startTypes } from "../src/model";
import { planBuilding, runBuilding } from "../src/engine/run";

// The page's own building model and the engine run it hands to the worker, on the presets (engines/apartment-mix 15b671af).
test("every preset gets its cores and columns placed and can be generated", () => {
  for (const p of PRESETS) {
    const b = buildingOf(p);
    assert.ok(b.cores.length >= 1, `${p.key}: cores`);
    assert.equal(b.withColumns, b.columns.length > 0, `${p.key}: columns as the reference input has them`);
    assert.equal(blockedWhy(b, false), null, `${p.key}: not blocked`);
    const plan = planBuilding(inputsOf(b, startTypes(), { ...START_PROGRAM, floors: p.floors }));
    assert.ok(plan.units > 0, `${p.key}: apartments counted`);
  }
});

test("the bar preset generates ranked options with one plan per storey", () => {
  const p = PRESETS[0], b = buildingOf(p);
  const stages: string[] = [];
  const r = runBuilding(inputsOf(b, startTypes(), { ...START_PROGRAM, floors: p.floors }), (s) => stages.push(s.stage));
  assert.ok(r.options.length > 0, "options");
  assert.ok(r.options.every((o) => o.floors.length === p.floors), "one plan per storey");
  for (let i = 1; i < r.options.length; i++) assert.ok(r.options[i - 1].score <= r.options[i].score, "best first (the engine score is a cost)");
  assert.ok(stages.length > 0, "progress reported");
});

test("an outline too small for a core says why and blocks Generate", () => {
  const b = buildingOf(PRESETS[0]);
  const tiny = replace(b, { outline: { ...b.outline, points: [[0, 0], [3, 0], [3, 3], [0, 3]] } });
  assert.ok(tiny.why, "a reason");
  assert.ok(blockedWhy(tiny, false));
});
