// H296 (R24, R22, IN78): the apartment outlines are moved in the Floor step, without a step of its own. A double click on
// an apartment of her plan shows the design canvas's floor editor for the subdivision in use (studio/still.ts
// `planLayers`, its third state; studio/outlines.ts), Done or Esc saves the steps as a new subdivision, and the step bar
// says which steps the edit made outdated. Pure parts on the fixture project (tests/fixtures/test_building), and the
// page's wiring read from its source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { floorStackOffset } from "../src/building/her";
import { apartmentAt, outlineBlock, outlineLine, staleSteps } from "../src/studio/outlines";
import type { StaleFacts } from "../src/studio/outlines";
import { planLayers } from "../src/studio/still";
import { pressOf, stepStatus } from "../src/studio/steps";

const root = new URL("../../server/tests/fixtures/test_building/project/", import.meta.url);
const sub = JSON.parse(readFileSync(new URL("subdivisions/S1/subdivision.json", root), "utf8"));
const project = JSON.parse(readFileSync(new URL("project.json", root), "utf8"));
const building = project.buildings[0].building;
const points = building.shapes.flatMap((s: { points: { x: number; y: number }[] }) => s.points);
const aptOf = (floor: number, unit: string) => sub.apartments.find((a: { floor: number; unitId: string }) => a.floor === floor && a.unitId === unit).id;

test("H296: a point of her plan names the apartment under it, on every floor of the stack", () => {
  const off = floorStackOffset(points);
  assert.ok(off > 13.75, `the floors are drawn apart (${off} m)`);
  // floor 0: f0-161 spans x -20 to -9.375, y -10 to -2.5; floor 1 at the same place: f1-190; floor 2: f2-308
  assert.equal(apartmentAt(sub, building.types, points, { x: -15, y: -5 }), aptOf(0, "f0-161"));
  assert.equal(apartmentAt(sub, building.types, points, { x: -15, y: -5 + off }), aptOf(1, "f1-190"));
  assert.equal(apartmentAt(sub, building.types, points, { x: -15, y: -5 + 2 * off }), aptOf(2, "f2-308"));
  assert.equal(apartmentAt(sub, building.types, points, { x: -5, y: -6 }), aptOf(0, "f0-162"));
  // outside the building, and in the gutter between two floors: no apartment
  assert.equal(apartmentAt(sub, building.types, points, { x: 40, y: 0 }), null);
  assert.equal(apartmentAt(sub, building.types, points, { x: -15, y: 3.75 + (off - 13.75) / 2 }), null);
});

test("H296: the edit starts only in Floor, on the plan, with a subdivision in use and nothing running", () => {
  const ok = { step: "apartments" as const, plan: true, inUse: "S1", running: false };
  assert.equal(outlineBlock(ok), null);
  assert.match(outlineBlock({ ...ok, inUse: null }) ?? "", /Choose an option first/);
  assert.match(outlineBlock({ ...ok, running: true }) ?? "", /running/);
  assert.ok(outlineBlock({ ...ok, step: "interiors" }));
  assert.ok(outlineBlock({ ...ok, plan: false }));
});

test("H296: the line on the plan says what is edited, and that a ranked option is edited once chosen", () => {
  const own = outlineLine("S1", null, "G1-3");
  assert.match(own, /^Moving the outlines of S1: drag a wall between two apartments; Ctrl\+Z takes a step back; Done or Esc saves them as a new subdivision\.$/);
  assert.equal(outlineLine("S1", "G1-3", "G1-3"), own, "the option shown is the one in use");
  assert.match(outlineLine("S1", "G2-7", "G1-3"), /^Moving the outlines of S1, the subdivision in use \(option G2-7 is edited once it is chosen\)/);
  assert.ok(!/—/.test(own), "no em dash");
});

test("H296: planLayers' third state shows the design canvas in Floor, over her place, in the same box", () => {
  assert.deepEqual(planLayers(false, true, true), { her: { on: false }, design: { on: true }, missing: false, outlines: true });
  // nothing to edit without a subdivision, and in Apartments or Walls the design canvas is shown anyway
  assert.deepEqual(planLayers(false, false, true), { her: { on: true }, design: null, missing: false, outlines: false });
  assert.deepEqual(planLayers(true, true, true), { her: { on: false }, design: { on: true }, missing: false, outlines: false });
});

const base: StaleFacts = { edited: false, apartments: 21, inUse: 21, filled: true, structureRun: true, structureCurrent: true, parentStructure: false, made: 3 };

test("H296: after the outlines moved, Apartments and Walls are outdated until they are made again on the new subdivision", () => {
  // the new subdivision S2 from S1: the interiors came along (the moved ones carried), no fill and no structure on it yet
  const edited = { ...base, edited: true, filled: false, structureRun: false, structureCurrent: false, parentStructure: true, made: 2 };
  assert.deepEqual(staleSteps(edited), { interiors: true, structure: true });
  // the step bar: both say so, and a press on Walls makes Apartments again first, then Walls
  const lines = { lines: {}, stale: staleSteps(edited) };
  assert.equal(stepStatus({ id: "interiors", state: "done", verb: "Fill" }, lines, null), "outdated: press to fill again");
  assert.equal(stepStatus({ id: "structure", state: "next", verb: "Find" }, lines, null), "outdated: press to find again");
  assert.deepEqual(pressOf("structure", 2, "apartments", null, staleSteps(edited)), { kind: "make", steps: ["interiors", "structure"], arrive: "structure", again: true });
  // a fill on the new subdivision: Apartments made again; the structure run on it: Walls made again
  assert.deepEqual(staleSteps({ ...edited, filled: true }), { interiors: false, structure: true });
  assert.deepEqual(staleSteps({ ...edited, filled: true, structureRun: true, structureCurrent: true, made: 3 }), { interiors: false, structure: false });
});

test("a fill that leaves apartments empty still makes Apartments current (test 26-12-04 S4: 3 of 13 kept, 10 without an archive interior)", () => {
  const s4 = { ...base, edited: true, apartments: 13, inUse: 3, filled: true, structureRun: false, structureCurrent: false, parentStructure: false, made: 2 };
  assert.equal(staleSteps(s4).interiors, false);
  assert.equal(staleSteps({ ...s4, filled: false }).interiors, true);
});

test("H296: Walls found before the edit stays outdated while Apartments is still to make again (a step ahead)", () => {
  // the browser case: 20 of 21 interiors came along, no fill and no structure on the new subdivision: made is 1
  const f = { ...base, edited: true, inUse: 20, filled: false, structureRun: false, structureCurrent: false, parentStructure: true, made: 1 };
  assert.deepEqual(staleSteps(f), { interiors: true, structure: true });
  const lines = { lines: {}, stale: staleSteps(f) };
  assert.equal(stepStatus({ id: "structure", state: "ahead", verb: "Find" }, lines, null), "outdated: press to run up to here");
  assert.equal(stepStatus({ id: "structure", state: "ahead", verb: "Find" }, { lines: {} }, null), "press to run up to here");
});

test("H296: outlines moved before the interiors or before any structure leave those steps as they were", () => {
  // edited before any interior: Apartments is simply the next step
  assert.deepEqual(staleSteps({ ...base, edited: true, inUse: 0, filled: false, structureRun: false, structureCurrent: false, made: 1 }), { interiors: false, structure: false });
  // edited after the interiors, before any structure: Walls is the next step, not outdated
  assert.deepEqual(staleSteps({ ...base, edited: true, filled: false, structureRun: false, structureCurrent: false, parentStructure: false, made: 2 }), { interiors: true, structure: false });
});

test("H300: outlines moved in Floor make a subdivision without interiors: Apartments and Walls are empty, not outdated", () => {
  const fresh = { ...base, edited: true, inUse: 0, filled: false, structureRun: false, structureCurrent: false, parentStructure: true, made: 1 };
  assert.deepEqual(staleSteps(fresh), { interiors: false, structure: false });
  const lines = { lines: {}, stale: staleSteps(fresh) };
  assert.equal(stepStatus({ id: "interiors", state: "next", verb: "Fill" }, lines, null), "press to fill");
  assert.equal(stepStatus({ id: "structure", state: "ahead", verb: "Find" }, lines, null), "press to run up to here");
  // the Floor step's save asks for it (`fresh`), the editor of Apartments and Walls still carries the rooms that follow
  const src = (f: string) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
  assert.match(src("DesignCanvas.tsx"), /fresh: !!outlines,/);
  assert.match(src("editor/FloorLevel.tsx"), /view\.fresh\s*\?\s*\{ folder: s\.folder, from: s\.sid, ops: s\.h\.ops, fresh: true \}/);
});

test("H288's rules stay: an unedited subdivision, and the interiors changed since the structure run", () => {
  assert.deepEqual(staleSteps(base), { interiors: false, structure: false });
  assert.deepEqual(staleSteps({ ...base, structureCurrent: false, made: 2 }), { interiors: false, structure: true });
  // a subdivision from an edit where some apartments have no interior yet: after a fill on it, Apartments is current
  // (changed 2026-12-04 on the architect's report: it said "out of date" after every fill that left an apartment empty)
  assert.deepEqual(staleSteps({ ...base, edited: true, inUse: 15, filled: true, made: 1 }).interiors, false);
});

test("H296: the page wires the edit: a double click on the plan's box, her keys off, the save stays in Floor", () => {
  const src = (f: string) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
  const app = src("App.tsx");
  assert.match(app, /<div ref=\{stackRef\} className="sn-stack" onDoubleClick=\{outline\.onDoubleClick\}[ >]/);
  assert.match(app, /active: !design && !outlineSid\[0\]/, "Ctrl+Z belongs to the floor editor while the outlines are edited");
  assert.match(app, /planLayers\(design, !!opened\?\.subdivision, outline\.on, runShown\)/);
  assert.match(app, /await openSubdivision\(id, !design\);/, "a walls save in Floor stays in Floor");
  assert.match(app, /outlines=\{plans\.outlines \? \{ line: outline\.line, onDone: outline\.done \} : null\}/);
  const dc = src("DesignCanvas.tsx");
  assert.match(dc, /if \(now\.outlines\) \{\s*if \(e\.key === "Escape"\) \{\s*e\.preventDefault\(\);\s*void now\.finishOutlines\(\);/, "Esc is Done");
  assert.ok(dc.indexOf("if (selectKey(now.layers, e, now.view)) return;") < dc.indexOf("if (now.outlines) {"), "the floor editor gets the key first (Ctrl+Z, Esc on a dragged or selected wall)");
  assert.match(dc, /await floorSave\(view\);\s*if \(floorFor\(view\)\) return;/, "a refused save keeps the edit open");
});
