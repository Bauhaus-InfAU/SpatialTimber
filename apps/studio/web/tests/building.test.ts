// The building part without a browser (a copy of studio/tests/building.test.ts, reading studio/reference): her generator
// through the studio's code on the plain bar, then the own steps (ranked options, choose, apartments, the export doc, the layouts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRankedCatalog } from "../src/building/her";
import { inputsFromExport } from "../src/building/io";
import { prepare, readiness } from "../src/building/model";
import { apartmentsOf, choose, exportDocOf, floorLayoutsOf, idMap, isSameFloorsKey, rankedOptions, repeatedCoverage } from "../src/building/subdivision";

const ref = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "engines", "apartment-mix", "reference");
const params = { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 };
const bar = () => inputsFromExport(JSON.parse(readFileSync(path.join(ref, "inputs", "bar-25x12.json"), "utf8")), params);

test("the bar is ready to generate; an empty drawing is not", () => {
  const b = bar();
  assert.deepEqual(readiness(b, prepare(b)), []);
  const empty = { ...b, shapes: [] };
  assert.ok(readiness(empty, prepare(empty)).some((m) => /outline/.test(m)));
});

test("generate, browse, choose: apartments, ids and the export doc agree", () => {
  const b = bar();
  const p = prepare(b);
  const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
  const opts = rankedOptions(cat);
  assert.ok(opts.length > 0);
  assert.equal(new Set(opts.map((o) => o.key)).size, opts.length);
  const ch = choose(cat, opts[0], "test");
  assert.ok(ch);
  const apts = apartmentsOf(ch!);
  const nUnits = ch!.floors.reduce((n, f) => n + f.units.length, 0);
  assert.equal(apts.length, nUnits);
  assert.equal(new Set(apts.map((a) => a.id)).size, apts.length);
  for (const a of apts) assert.match(a.id, /^F\d+-\d{2}$/);
  assert.equal(ch!.floors.length, b.program.floors);
  const doc = exportDocOf(b, ch!);
  assert.equal(doc.options.length, 1);
  assert.deepEqual(doc.options[0].floors, ch!.floors);
  assert.equal(doc.building.cores.length, 1);
  assert.equal(Object.keys(idMap(apts)).length, apts.length);
  // a saved choice draws again with the same units and areas
  const layouts = floorLayoutsOf(JSON.parse(JSON.stringify(ch)), b.types);
  assert.deepEqual(
    layouts.map((l) => l.units.map((u) => [u.id, u.area])),
    ch!.floors.map((f) => f.units.map((u) => [u.id, u.area])),
  );
});

test("Same plan on every floor: prepare passes the flag, every combination is marked with it and none without; the catalogue repeats one plan on every storey and its keys start with R", () => {
  const b = { ...bar(), program: { ...bar().program, floors: 3 } };
  const free = prepare(b);
  assert.ok(free.combos.length > 0);
  assert.ok(free.combos.every((c) => !c.sameFloors), "without the flag none is marked");
  assert.ok(prepare(b, {}).combos.every((c) => !c.sameFloors));
  assert.ok(prepare(b, { sameFloors: false }).combos.every((c) => !c.sameFloors));
  const same = prepare(b, { sameFloors: true });
  assert.ok(same.combos.length > 0 && same.combos.length <= 18, `up to 18 one-floor recipes, ${same.combos.length}`);
  assert.ok(same.combos.every((c) => c.sameFloors === true), "with the flag all are marked");
  // the rest of what prepare gives is the same building
  assert.deepEqual(same.mix, free.mix);
  assert.deepEqual(same.inputs, free.inputs);
  for (const c of same.combos) {
    assert.equal(c.floors.length, 3);
    const one = (f: (typeof c.floors)[number]) => f.units.map((u) => [u.typeId, u.area]);
    for (const f of c.floors) assert.deepEqual(one(f), one(c.floors[0]), "the same recipe on every floor");
  }
  const cat = buildRankedCatalog(same.inputs, same.combos, same.activeCores.length);
  const opts = rankedOptions(cat, true);
  assert.ok(opts.length > 0);
  assert.ok(opts.every((o) => /^R\d+-\d+$/.test(o.key) && isSameFloorsKey(o.key)), "a same-floors option says its kind by its key");
  const ch = choose(cat, opts[0], "test")!;
  assert.equal(ch.floors.length, 3);
  const plan = (f: (typeof ch.floors)[number]) => f.units.map((u) => [u.typeId, u.area, u.rings]);
  for (const f of ch.floors) assert.deepEqual(plan(f), plan(ch.floors[0]), "every storey carries the same units, areas and outlines");
  assert.equal(new Set(apartmentsOf(ch).map((a) => a.id)).size, ch.floors.length * ch.floors[0].units.length, "and each apartment its own id");
  // the free catalogue's keys start with G: no key is shared between the two kinds
  const freeOpts = rankedOptions(buildRankedCatalog(free.inputs, free.combos, free.activeCores.length));
  assert.ok(freeOpts.length > 0 && freeOpts.every((o) => /^G\d+-\d+$/.test(o.key) && !isSameFloorsKey(o.key)));
  assert.ok(!freeOpts.some((o) => opts.some((x) => x.key === o.key)));
  // the supports' hits of the one plan count on every storey the canvas draws; a free building's stay per storey
  const one = { hitOnFloor: [["a", "b"]], served: ["a", "b"] };
  assert.deepEqual(repeatedCoverage(one, 3), { hitOnFloor: [["a", "b"], ["a", "b"], ["a", "b"]], served: ["a", "b"] });
  assert.equal(repeatedCoverage(one, 1), one);
  const per = { hitOnFloor: [["a"], [], ["b"]] };
  assert.equal(repeatedCoverage(per, 3), per);
  assert.equal(repeatedCoverage(null, 3), null);
  assert.equal(isSameFloorsKey("R2-1~1"), true, "an edited floor plan keeps its kind");
  assert.equal(isSameFloorsKey("G2-1~1"), false);
  assert.equal(isSameFloorsKey(null), false);
});

test("the same inputs give the same subdivisions twice", () => {
  const run = () => {
    const p = prepare(bar());
    const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
    return JSON.stringify(rankedOptions(cat).map((o) => [o.key, o.score, o.selection]));
  };
  assert.equal(run(), run());
});
