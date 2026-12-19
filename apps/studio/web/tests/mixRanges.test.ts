// The ranges of a regulation's apartment mix and the ranges the engine gets for them (src/building/mixRanges.ts): the
// formula and where it inverts, the way in (prepare) and the way out (the layouts judged against the ranges shown) on
// both variants of the registry, and the proof that a project without a converting mix gives the engine what it gave
// before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assembleLayout, buildCombinations, buildRankedCatalog, corridorAllowancePerFloor, coreShadowAreaPerFloor, effectiveWallFactor, polygonArea, solveMix } from "../src/building/her";
import type { ApartmentType, PlacedUnit } from "../src/building/her";
import { inputsFromExport } from "../src/building/io";
import { coreAreaInside, prepare } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";
import { ENGINE_TOLERANCE, SIZE_SLACK, assembleShown, convertingSets, engineRange, engineTypes, judgeUnits, shownTypes } from "../src/building/mixRanges";
import type { RangeSet } from "../src/building/mixRanges";
import { choose, optionsDocOf, rankedOptions } from "../src/building/subdivision";
import { BAND_TOLERANCE, bandSlack } from "../../../../engines/apartment-mix/apartment-mix-app/src/layout";

const here = path.dirname(fileURLToPath(import.meta.url));
const ref = path.join(here, "..", "..", "..", "..", "engines", "apartment-mix", "reference");
const registry = JSON.parse(readFileSync(path.join(here, "..", "..", "server", "src", "stc_studio", "regulations.json"), "utf8"));
const bavaria = registry.documents.find((d: { id: string }) => d.id === "bavaria-wfb-2023").mix_ranges;
const params = { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 };
const bar = (): BuildingInputs => inputsFromExport(JSON.parse(readFileSync(path.join(ref, "inputs", "bar-25x12.json"), "utf8")), params);
const withRanges = (b: BuildingInputs, set: Record<string, number[]>): BuildingInputs => ({
  ...b,
  types: b.types.map((t) => ({ ...t, minArea: set[t.name][0], targetArea: set[t.name][1], maxArea: set[t.name][2] })),
});
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test("the formula: the engine's range plus its slack lands on the range shown", () => {
  assert.equal(ENGINE_TOLERANCE, BAND_TOLERANCE);
  for (const r of Object.values(bavaria.variants.gapless.ranges) as [number, number, number][]) {
    const e = engineRange(r)!;
    assert.ok(e, `no conversion for ${r}`);
    assert.ok(e[0] <= e[1] && e[1] <= e[2]);
    assert.ok(e[0] - bandSlack(e[0]) >= r[0] - 1e-9 && e[2] + bandSlack(e[2]) <= r[2] + 1e-9, `${r} -> ${e}`);
  }
  const two = engineRange([42, 56, 58])!;
  assert.ok(near(two[0], 42 / 0.95) && near(two[2], 58 / 1.05) && near(two[1], 58 / 1.05), "the target is clamped to the engine's maximum");
  assert.deepEqual(engineRange([10, 12, 20]), [11, 12, 19]);       // below 20 m² the slack is 1 m², not 5 %
  assert.deepEqual(engineRange([35, 37, 42])!.map((v) => Math.round(v * 100) / 100), [36.84, 37, 40]);
});

test("the formula inverts on a range too narrow for the engine's slack: that type is not converted", () => {
  for (const r of [[54, 56, 58], [70, 73, 75], [84, 87, 89], [98, 102, 105]] as const) assert.equal(engineRange(r), null, `${r}`);
  assert.deepEqual(engineRange([38, 40, 42]), [40, 40, 40]);        // min = max: the one point that holds both
  // a set that asks for the conversion with one narrow type: that type goes to the engine as it is shown
  const set: RangeSet = { a: [42, 56, 58], b: [70, 73, 75] };
  const types = [
    { id: "t1", name: "a", color: "#111", share: 50, locked: false, minArea: 42, targetArea: 56, maxArea: 58 },
    { id: "t2", name: "b", color: "#222", share: 50, locked: false, minArea: 70, targetArea: 73, maxArea: 75 },
  ] as ApartmentType[];
  const e = engineTypes(types, [set]);
  assert.notEqual(e, types);
  assert.ok(near(e[0].minArea, 42 / 0.95) && near(e[0].maxArea, 58 / 1.05));
  assert.equal(e[1], types[1]);
  assert.equal(shownTypes(e), types);
});

test("the registry: both variants as data, the variant in use is the one of today, only the gapless one converts", () => {
  assert.equal(bavaria.use, "as_today");
  assert.deepEqual(bavaria.variants.as_today, { engine_inside: false, ranges: { "1r": [38, 40, 42], "2r": [54, 56, 58], "3r": [70, 73, 75], "4r": [84, 87, 89], "5r": [98, 102, 105] } });
  assert.deepEqual(bavaria.variants.gapless, { engine_inside: true, ranges: { "1r": [35, 40, 42], "2r": [42, 56, 58], "3r": [58, 73, 75], "4r": [75, 87, 89], "5r": [89, 102, 105] } });
  assert.deepEqual(convertingSets(), [bavaria.variants.gapless.ranges]);
  assert.ok(!/—/.test(bavaria.note) && /only maxima/.test(bavaria.note));
});

test("a project without a converting mix gives the engine what it gave before, byte for byte", () => {
  // `prepare` as it was before the conversion, written out here
  const before = (b: BuildingInputs) => {
    const contours = b.shapes.filter((s) => s.kind === "contour");
    const cores = b.shapes.filter((s) => s.kind === "core");
    const activeCores = cores.filter((c) => coreAreaInside(contours, [c]) > 1e-6);
    const mix = solveMix({
      footprintArea: contours.reduce((s, c) => s + polygonArea(c.points), 0),
      coreFootprintArea: coreAreaInside(contours, cores),
      coreShadowAreaPerFloor: coreShadowAreaPerFloor(contours, activeCores),
      corridorAreaPerFloor: corridorAllowancePerFloor(contours, activeCores, b.program),
      coreCount: activeCores.length,
      drawnCoreCount: cores.length,
      types: b.types,
      program: b.program,
      countOverrides: {},
      wallFactor: effectiveWallFactor(b.types.map((t) => ({ area: t.targetArea, weight: t.share }))),
    });
    const combos = buildCombinations({ mix, floors: b.program.floors, floorNetArea: mix.netArea / b.program.floors, floorSlotCap: Infinity, diversifyFloors: false, sameFloors: false });
    return { mix, combos, inputs: { contours, cores: activeCores, program: b.program, supportPoints: b.supportPoints, types: b.types } };
  };
  const standard = bar();
  const today = withRanges(bar(), bavaria.variants.as_today.ranges);
  const byHand = withRanges(bar(), { ...bavaria.variants.gapless.ranges, "3r": [58, 72, 75] });      // one range changed by hand
  for (const b of [standard, today, byHand]) {
    assert.equal(engineTypes(b.types), b.types, "the same array");
    const p = prepare(b);
    assert.equal(p.inputs.types, b.types);
    assert.equal(shownTypes(p.inputs.types), null);
    const was = before(b);
    assert.equal(JSON.stringify(p.inputs), JSON.stringify(was.inputs));
    assert.equal(JSON.stringify(p.mix), JSON.stringify(was.mix));
    assert.equal(JSON.stringify(p.combos), JSON.stringify(was.combos));
  }
});

test("in: with the gapless variant the engine gets the narrower ranges, the building keeps the ranges shown", () => {
  const b = withRanges(bar(), bavaria.variants.gapless.ranges);
  const kept = JSON.stringify(b.types);
  const p = prepare(b);
  assert.notEqual(p.inputs.types, b.types);
  assert.equal(JSON.stringify(b.types), kept);
  assert.equal(shownTypes(p.inputs.types), b.types);
  assert.deepEqual(
    p.inputs.types.map((t) => [t.name, ...[t.minArea, t.targetArea, t.maxArea].map((v) => Math.round(v * 100) / 100)]),
    [["1r", 36.84, 40, 40], ["2r", 44.21, 55.24, 55.24], ["3r", 61.05, 71.43, 71.43], ["4r", 78.95, 84.76, 84.76], ["5r", 93.68, 100, 100]],
  );
  // the mix the engine solves and its combinations read the engine's ranges too
  assert.ok(p.mix.perType.every((r, i) => r.type === p.inputs.types[i]));
});

const unit = (over: Partial<PlacedUnit>): PlacedUnit =>
  ({ id: "u", typeId: "t2", typeName: "2r", color: "#2", area: 50, targetArea: 56, geometricArea: 55, rings: [], centroid: { x: 0, y: 0 }, fragmentIndex: 0, coreIds: [], onEdge: false, violations: [], ...over }) as PlacedUnit;
const shown = (set: Record<string, number[]>): ApartmentType[] =>
  Object.entries(set).map(([name, r], i) => ({ id: `t${i + 1}`, name, color: `#${i + 1}`, share: 20, locked: false, minArea: r[0], targetArea: r[1], maxArea: r[2] }));

test("out: a unit is judged against the ranges shown, not the engine's", () => {
  const gap = shown(bavaria.variants.gapless.ranges), today = shown(bavaria.variants.as_today.ranges);
  // inside its range: untouched (the same object); the engine's own range warning goes, another warning stays
  const u = unit({});
  assert.equal(judgeUnits([u], gap)[0], u);
  assert.deepEqual(judgeUnits([unit({ area: 57.9, violations: ["above 55 m² net maximum", "no entrance from a core"] })], gap)[0].violations, ["no entrance from a core"]);
  assert.deepEqual(judgeUnits([unit({ area: 58 + SIZE_SLACK / 2 })], gap)[0].violations, []);
  // outside its range, inside another type's: it becomes that type and remembers what it was planned as
  const r = judgeUnits([unit({ area: 60.4 })], gap)[0];
  assert.deepEqual([r.typeId, r.typeName, r.color, r.targetArea, r.retypedFrom, r.violations], ["t3", "3r", "#3", 73, "2r", []]);
  // back in the type it was planned as: no mark
  assert.equal(judgeUnits([unit({ area: 60.4, typeId: "t2", typeName: "2r", retypedFrom: "3r" })], gap)[0].retypedFrom, undefined);
  // inside no range (the ranges of today leave gaps): the type stays, the warning names the range shown
  const g = judgeUnits([unit({ area: 60.4 }), unit({ area: 52.7, violations: ["under its 53 m² net minimum"] })], today);
  assert.deepEqual(g.map((x) => [x.typeName, x.violations]), [["2r", ["above 58 m² net maximum"]], ["2r", ["below 54 m² net minimum"]]]);
  // below every range
  assert.deepEqual(judgeUnits([unit({ area: 30, typeId: "t1", typeName: "1r" })], gap)[0].violations, ["below 35 m² net minimum"]);
});

test("out: on the bar the catalogue of the gapless variant comes out judged, the one of today as the engine gives it", () => {
  const outside = (u: { typeName: string; area: number }, set: Record<string, number[]>) => u.area < set[u.typeName][0] - SIZE_SLACK || u.area > set[u.typeName][2] + SIZE_SLACK;
  for (const name of ["as_today", "gapless"] as const) {
    const set = bavaria.variants[name].ranges as Record<string, number[]>;
    const b = withRanges(bar(), set);
    const p = prepare(b);
    const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
    const opts = rankedOptions(cat);
    assert.ok(opts.length > 0, name);
    const doc = optionsDocOf(b, cat, opts);
    // the document the server ranks reads the ranges shown
    assert.deepEqual(doc.types.map((t) => [t.name, t.minArea, t.targetArea, t.maxArea]), b.types.map((t) => [t.name, t.minArea, t.targetArea, t.maxArea]));
    const units = doc.options.flatMap((o) => o.floors.flatMap((f) => f.units));
    assert.ok(units.length > 0);
    if (name === "gapless") {
      // a range warning exactly where the unit is outside the range shown, in the words of the range shown
      for (const u of units) {
        const warned = u.violations.some((v) => /minimum|maximum/.test(v));
        assert.equal(warned, outside(u, set), `${u.typeName} ${u.area} ${u.violations}`);
        for (const v of u.violations.filter((x) => /minimum|maximum/.test(x))) assert.match(v, new RegExp(`^(below ${set[u.typeName][0]} m² net minimum|above ${set[u.typeName][2]} m² net maximum)$`));
      }
      const ch = choose(cat, opts[0], null)!;
      assert.deepEqual(ch.floors.flatMap((f) => f.units.map((u) => u.violations)), doc.options[0].floors.flatMap((f) => f.units.map((u) => u.violations)));
    } else {
      // no conversion: what the page takes is the engine's own layout, the same objects
      const own = assembleShown(cat, opts[0].selection)!;
      assert.equal(shownTypes(cat.inputs.types), null);
      assert.deepEqual(own, assembleLayout(cat, opts[0].selection));
    }
  }
});
