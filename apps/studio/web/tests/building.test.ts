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
import { apartmentsOf, choose, exportDocOf, floorLayoutsOf, idMap, rankedOptions } from "../src/building/subdivision";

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

test("the same inputs give the same subdivisions twice", () => {
  const run = () => {
    const p = prepare(bar());
    const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
    return JSON.stringify(rankedOptions(cat).map((o) => [o.key, o.score, o.selection]));
  };
  assert.equal(run(), run());
});
