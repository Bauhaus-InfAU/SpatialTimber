// IN94 (H328, package A), the page's side: which change keeps the design (`supportsOnly`, the server's
// `supports_only`), the undo across the versions a change of the supports made, and the amber apartments.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BuildingInputs } from "../src/building/model";
import type { BuildingVersion } from "../src/studio/contract";
import { canon, supportsOnly, supportsRoot } from "../src/studio/chain";
import { supportsMidFacade } from "../src/studio/supportsMid";
import { buildingStep, sameDesign } from "../src/ui/useStudioUndo";
import type { BuildingEdit } from "../src/ui/useStudioUndo";

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const B: BuildingInputs = {
  shapes: [{ id: "c", kind: "contour", name: "Contour 1", points: rect(0, 0, 20, 10) }, { id: "k", kind: "core", name: "Core 1", points: rect(5, 0, 10, 6.25) }],
  supportPoints: [{ id: "s1", x: 0, y: 0 }, { id: "s2", x: 5, y: 0 }, { id: "s3", x: 10, y: 0 }, { id: "s4", x: 20, y: 0 }, { id: "s5", x: 0, y: 10 }, { id: "s6", x: 20, y: 10 }],
  types: [],
  program: { floors: 2 } as never,
  diversifyFloors: false,
  params: { offset: 0, cores: 1, supports: { mode: "independent", span: 6.25 } },
};
const moved = (b: BuildingInputs, id: string, x: number, y: number): BuildingInputs => ({ ...b, supportPoints: b.supportPoints.map((p) => (p.id === id ? { ...p, x, y } : p)) });

test("a change of the supports only (points or their parameters) keeps the design; anything else does not", () => {
  assert.equal(supportsOnly(B, B), false, "no change");
  assert.equal(supportsOnly(B, moved(B, "s5", 2.5, 10)), true);
  assert.equal(supportsOnly(B, { ...B, supportPoints: [...B.supportPoints, { id: "s7", x: 12.5, y: 10 }] }), true);
  assert.equal(supportsOnly(B, { ...B, params: { ...B.params!, supports: { mode: "mirrored", span: 6.25 } } }), true);
  assert.equal(supportsOnly(B, { ...B, params: { ...B.params!, cores: 2 } }), false);
  assert.equal(supportsOnly(B, { ...B, shapes: B.shapes.map((s) => (s.kind === "core" ? { ...s, points: rect(5.625, 0, 10.625, 6.25) } : s)) }), false);
  // the same supports under other ids, in another order: no change
  assert.equal(supportsOnly(B, { ...B, supportPoints: [...B.supportPoints].reverse().map((p) => ({ ...p, id: `${p.id}x` })) }), false);
  assert.equal(canon({ b: 1, a: [2, { d: 1, c: 2 }] }), canon({ a: [2, { c: 2, d: 1 }], b: 1 }));
});

const V = (id: string, from: string | null, edit?: boolean): BuildingVersion => ({ id, from, building: B, fixed: true, subdivisions: [], ...(edit ? { edit: { kind: "supports", sub: `S${id.slice(1)}` } } : {}) });

test("undo goes back through the versions changes of the supports made", () => {
  const vs = [V("B1", null), V("B2", "B1"), V("B3", "B2", true), V("B4", "B3", true)];
  assert.equal(supportsRoot("B4", vs), "B2");
  assert.equal(supportsRoot("B2", vs), "B2");
  assert.ok(sameDesign("B2", "B4", null, vs), "a change made on B2 is undone while B4 (its supports' version) is in use");
  assert.ok(!sameDesign("B1", "B4", null, vs), "B1 is another design");
  // a change of the supports has no subdivision to reopen: its undo puts the supports back into the building in use
  const d: BuildingEdit = { before: { b: B, on: "B2", leave: null }, after: moved(B, "s5", 2.5, 10) };
  const st = buildingStep("undo", d, { buildingInUse: "B3", current: "S3", buildings: vs }, null);
  assert.equal(st.kind, "put");
  assert.deepEqual(st.kind === "put" ? st.target : null, { from: "B3" });
});

test("an apartment with a support moved into the middle of its facade is amber; one at its corner or the plan's own is not", () => {
  const sub = {
    floors: [{ floor: 0, units: [{ id: "u1", rings: [rect(0, 0, 5, 10)] }, { id: "u2", rings: [rect(10, 0, 20, 10)] }] }, { floor: 1, units: [{ id: "u3", rings: [rect(10, 0, 20, 10)] }] }],
    apartments: [{ id: "F1-01", floor: 0, unitId: "u1" }, { id: "F1-02", floor: 0, unitId: "u2" }, { id: "F2-01", floor: 1, unitId: "u3" }],
    chosen_supports: B.supportPoints.map(({ x, y }) => ({ x, y })),
  };
  assert.equal(supportsMidFacade(sub, B).size, 0, "the supports the plan was made with");
  // s6 (20, 10) moved to (15, 10): the middle of the north facade of F1-02 and F2-01
  const m = supportsMidFacade(sub, moved(B, "s6", 15, 10));
  assert.deepEqual([...m.keys()].sort(), ["F1-02", "F2-01"]);
  // moved to (10, 10): the corner of F1-02, not its middle
  assert.equal(supportsMidFacade(sub, moved(B, "s6", 10, 10)).size, 0);
  // without a record of the plan's supports (a plan chosen, never carried): nothing is marked
  assert.equal(supportsMidFacade({ ...sub, chosen_supports: undefined }, moved(B, "s6", 15, 10)).size, 0);
});
