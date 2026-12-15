import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, START_PROGRAM, blockedWhy, buildingOf, inputsOf, replace, startTypes } from "../src/model";
import { planBuilding, runBuilding } from "../src/engine/run";

// The page's own building model and the engine run it hands to the worker, on the presets (engines/apartment-mix 0a3147a0).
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

test("same floors: every option repeats one plan on every storey, and the counts shown before follow", () => {
  const p = PRESETS[0], b = buildingOf(p), types = startTypes();
  const inp = inputsOf(b, types, { ...START_PROGRAM, floors: p.floors }, true);
  const plan = planBuilding(inp);
  assert.equal(plan.units % p.floors, 0, "the apartments are a multiple of the storeys");
  assert.equal(Object.values(plan.counts).reduce((s, c) => s + c.count, 0), plan.units, "the counts add up");
  const r = runBuilding(inp);
  assert.ok(r.options.length > 0, "options");
  const cut = (f: any) => JSON.stringify(f.units.map((u: any) => [u.typeName, u.rings]));
  for (const o of r.options) {
    assert.equal(o.floors.length, p.floors, "one plan per storey");
    assert.equal(new Set(o.floors.map(cut)).size, 1, "the same plan on every storey");
    o.floors.forEach((f: any, i: number) => assert.equal(f.floor, i, "storeys numbered"));
    const ids = o.floors.flatMap((f: any) => f.units.map((u: any) => u.id));
    assert.equal(new Set(ids).size, ids.length, "apartment ids unique in the building");
  }
  const free = runBuilding(inputsOf(b, types, { ...START_PROGRAM, floors: p.floors }));
  assert.ok(free.options.some((o) => new Set(o.floors.map(cut)).size > 1), "without it the storeys differ");
});

test("an outline too small for a core says why and blocks Generate", () => {
  const b = buildingOf(PRESETS[0]);
  const tiny = replace(b, { outline: { ...b.outline, points: [[0, 0], [3, 0], [3, 3], [0, 3]] } });
  assert.ok(tiny.why, "a reason");
  assert.ok(blockedWhy(tiny, false));
});
