// The pool of criteria of the mixers (T028, H364; IN132; src/studio/criteria.ts): the registry the server reads too, a
// mix checked, an added criterion at 15 taken from the others in proportion, a removed one giving its share back, at most
// five, the search of "+ Add criterion" with its groups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADD_AT, COST_WORDS, MAX_CRITERIA, POOL, addCriterion, addList, colourOf, dropCriterion, mixOf, notBuilt, settle } from "../src/studio/criteria";
import type { Mix } from "../src/studio/criteria";

const M = (o: Record<string, number>): Mix => Object.entries(o).map(([id, share]) => ({ id, share }));
const sum = (m: Mix) => m.reduce((a, x) => a + x.share, 0);

test("the registry: one file for the page and the server; Floor's seven and Apartments' ten, each with group, one line, how and cost", () => {
  const raw = JSON.parse(readFileSync(new URL("../../server/src/stc_studio/criteria_pool.json", import.meta.url), "utf8"));
  assert.equal(raw.format, "stc-studio-criteria-pool@1");
  assert.equal(MAX_CRITERIA, 5);
  assert.equal(ADD_AT, 15);
  assert.deepEqual(POOL.floor.map((c) => c.id), ["furnishable", "shape", "structure", "program", "facade", "two_sided", "circulation"]);
  assert.deepEqual(POOL.apartments.map((c) => c.id), ["shafts", "stability", "furnish", "dark", "wet", "vent", "hall", "zones", "corners", "north"]);
  for (const st of ["floor", "apartments"] as const)
    for (const c of POOL[st]) {
      assert.ok(c.group && c.name && c.line && c.how, `${st}.${c.id}`);
      assert.ok(c.cost in COST_WORDS, `${st}.${c.id}: ${c.cost}`);
      assert.doesNotMatch(`${c.name} ${c.line} ${c.how}`, /—|–/, "no dashes");
      if (st === "apartments") assert.ok(c.kind === "building" || c.kind === "interior", c.id);
    }
  // not built yet: never listed, named apart
  assert.deepEqual(notBuilt("apartments").map((c) => c.id), ["north"]);
  assert.deepEqual(notBuilt("floor"), []);
  assert.equal(POOL.apartments.find((c) => c.id === "furnish")?.cost, "stored");
  assert.equal(colourOf("apartments", "shafts"), "g1");
  assert.equal(colourOf("apartments", "dark"), "g4");
});

test("a mix checked: 1 to 5 distinct listed criteria of the step, whole shares summing to 100", () => {
  assert.deepEqual(mixOf("floor", M({ facade: 60, furnishable: 40 })), M({ facade: 60, furnishable: 40 }));
  assert.equal(mixOf("floor", M({ shafts: 100 })), null, "Apartments' criterion");
  assert.equal(mixOf("apartments", M({ north: 100 })), null, "not built yet");
  assert.equal(mixOf("apartments", M({ shafts: 50, stability: 49 })), null);
  assert.equal(mixOf("apartments", M({ shafts: 50.5, stability: 49.5 })), null);
  assert.equal(mixOf("apartments", M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 10, vent: 10 })), null, "six");
  assert.equal(mixOf("apartments", []), null);
  assert.equal(mixOf("apartments", [{ id: "dark", share: 50 }, { id: "dark", share: 50 }]), null);
});

test("add: the new one at 15 at the end, the others keep their proportions, on the bar's step; at most five; never twice", () => {
  const two = M({ shafts: 50, stability: 50 });
  const a = addCriterion("apartments", two, "dark", 5);
  assert.deepEqual(a, M({ shafts: 45, stability: 40, dark: 15 }));
  assert.equal(sum(a), 100);
  assert.ok(a.every((x) => x.share % 5 === 0));
  // Floor on whole numbers: 60/25/15/0 gives 15 in proportion: 51/21.25/12.75/0, settled to 100
  const f = addCriterion("floor", M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "facade");
  assert.equal(f[4].id, "facade");
  assert.equal(f[4].share, 15);
  assert.equal(sum(f), 100);
  assert.deepEqual(f.slice(0, 4).map((x) => x.share), [51, 21, 13, 0]);
  // full, twice, unknown, not built: unchanged
  const five = M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 20 });
  assert.deepEqual(addCriterion("apartments", five, "vent", 5), [...five]);
  assert.deepEqual(addCriterion("apartments", two, "shafts", 5), [...two]);
  assert.deepEqual(addCriterion("apartments", two, "north", 5), [...two]);
  assert.deepEqual(addCriterion("apartments", two, "facade", 5), [...two]);
  // the others all at 0: they share the rest equally
  assert.deepEqual(addCriterion("apartments", M({ shafts: 100, stability: 0 }), "dark", 5), M({ shafts: 85, stability: 0, dark: 15 }));
});

test("remove: its share goes back in proportion; the last one stays", () => {
  assert.deepEqual(dropCriterion(M({ shafts: 45, stability: 40, dark: 15 }), "dark", 5), M({ shafts: 55, stability: 45 }));
  assert.deepEqual(dropCriterion(M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "program"), M({ furnishable: 60, shape: 25, structure: 15 }));
  assert.deepEqual(dropCriterion(M({ furnishable: 60, shape: 25, structure: 15 }), "furnishable"), M({ shape: 63, structure: 37 }));
  assert.deepEqual(dropCriterion(M({ facade: 100 }), "facade"), M({ facade: 100 }));
  assert.deepEqual(dropCriterion(M({ shafts: 100, stability: 0, dark: 0 }), "shafts", 5), M({ stability: 50, dark: 50 }), "the rest at 0: equally");
  // add then remove comes back where it began (on steps of 5 from 50 / 50)
  assert.deepEqual(dropCriterion(addCriterion("apartments", M({ shafts: 50, stability: 50 }), "wet", 5), "wet", 5), M({ shafts: 55, stability: 45 }), "rounding on steps of 5 may move 5 between the others");
});

test("settle: whole shares on the step summing to 100, nearest to the wish", () => {
  assert.deepEqual(settle([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(settle([1, 1, 1], 5), [35, 35, 30]);
  assert.deepEqual(settle([0, 0]), [50, 50]);
  for (const st of [1, 5]) for (const r of [[3, 7, 11], [0, 1, 0, 9], [51, 21.25, 12.75, 0, 15]]) assert.equal(settle(r, st).reduce((a, b) => a + b, 0), 100);
});

test("the list of + Add criterion: the listed ones not in the mix, by group, searched by name, line or group", () => {
  const l = addList("apartments", M({ shafts: 50, stability: 50 }), "");
  assert.deepEqual(l.map((g) => g.group), ["Living quality", "Daylight", "Circulation"]);
  assert.deepEqual(l.flatMap((g) => g.items.map((c) => c.id)).sort(), ["corners", "dark", "furnish", "hall", "vent", "wet", "zones"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "daylight").flatMap((g) => g.items.map((c) => c.id)), ["dark", "wet", "vent"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "WINDOW").flatMap((g) => g.items.map((c) => c.id)), ["dark", "vent"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "zzz"), []);
  assert.deepEqual(addList("floor", M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "").flatMap((g) => g.items.map((c) => c.id)), ["facade", "two_sided", "circulation"]);
});
