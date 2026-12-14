// The designed storeys in 3D (H298; DESIGN.md 5.2, IN16; src/site/storeys.ts): built from what the design canvas
// publishes (src/site/storeysData.ts), one triangle list per storey with a colour per vertex; the storey's frame turned
// onto the site is the same map as `planToScene`; Floor shows the apartments in their type's colour, Apartments a grey
// block where an apartment has no interior, Walls the carrying walls in their utilisation's colour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Color, Matrix4, Vector3 } from "three";
import { DECK_M, LOOK3D, buildStoreys, frameAngle } from "../src/site/storeys";
import type { StoreyStep } from "../src/site/storeys";
import { onStoreys, publishStoreys, storeysNow } from "../src/site/storeysData";
import type { StoreysData } from "../src/site/storeysData";
import { planToScene } from "../src/site/plan";
import { floorShapes } from "../src/studio/walls";
import type { FloorInput, WallsLook } from "../src/studio/walls";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { OVER } from "../src/parts/structureLayer";
import type { StructureRead } from "../src/studio/steps";
import type { XY } from "../src/design/model";

const look: WallsLook = { panel: 0.1, insulation: 0.16, cladding: 0.03 };
const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const COLOURS = ["#e0b080", "#90b0d0"];

/** Two storeys of a 20 x 10 m building, each with two 10 x 10 m apartments and no interior drawn. */
function data(floors = 2): StoreysData {
  const contour = rect(0, 0, 20, 10);
  const offset = 14;
  const layouts = Array.from({ length: floors }, (_, f) => ({
    floor: f,
    units: [0, 1].map((k) => ({ id: `u${k}`, color: COLOURS[k], rings: [rect(k * 10, 0, k * 10 + 10, 10).map(([x, y]) => ({ x, y }))] })),
  }));
  const apartments = layouts.flatMap((l) => l.units.map((u, k) => ({ id: `F${l.floor + 1}-0${k + 1}`, floor: l.floor, unitId: u.id, typeName: "2-room", area: 100, plannedAs: null })));
  const input = (f: number): FloorInput => ({ contours: [contour], units: [0, 1].map((k) => ({ apt: `F${f + 1}-0${k + 1}`, rings: [rect(k * 10, 0, k * 10 + 10, 10)], plan: null })), corridors: [] });
  return {
    sid: "S1",
    model: { layouts: layouts as never, offset, apartments, shown: {}, box: { minX: 0, minY: 0, maxX: 20, maxY: 10 } },
    floors: layouts.map((_, f) => ({ dy: offset * f, input: input(f) })),
    look,
    widths: DEFAULT_SETTINGS.doors,
    cores: [],
    selection: [],
    onSelect: () => undefined,
  };
}

const build = (step: StoreyStep, run: StructureRead | null = null, d = data()) => buildStoreys({ data: d, step, run, storeyH: 2.8 });
/** The colours of a triangle list, as hex in the sRGB the page writes. */
function coloursOf(c: Float32Array): Set<string> {
  const out = new Set<string>();
  const k = new Color();
  for (let i = 0; i < c.length; i += 3) out.add(`#${k.setRGB(c[i], c[i + 1], c[i + 2]).getHexString()}`);
  return out;
}
const hexOf = (h: string) => `#${new Color(h).getHexString()}`;

for (const [step, out] of [["apartments", 0.15], ["interiors", 0.1 / 2 + 0.16 + 0.03]] as const)
test(`${step}: one triangle list per storey, unit normals, heights from the base to the storey's height, the deck to the facade's outer face`, () => {
  const b = build(step);
  assert.equal(b.storeys.length, 2);
  assert.ok(b.roof && b.roof.positions.length > 0, "the roof");
  assert.equal(b.h, 2.8);
  for (const s of b.storeys) {
    assert.ok(s.positions.length > 0 && s.positions.length % 9 === 0, "whole triangles");
    assert.equal(s.normals.length, s.positions.length);
    assert.equal(s.colors.length, s.positions.length);
    for (let i = 0; i < s.normals.length; i += 3) assert.ok(Math.abs(Math.hypot(s.normals[i], s.normals[i + 1], s.normals[i + 2]) - 1) < 1e-5);
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < s.positions.length; i += 3) { y0 = Math.min(y0, s.positions[i]); y1 = Math.max(y1, s.positions[i]); }
    assert.ok(Math.abs(y0) < 1e-6 && Math.abs(y1 - 2.8) < 1e-5, `heights ${y0} to ${y1}`);
    // the deck reaches the facade's outer face: in Floor half the plain facade wall, from Apartments on half a panel,
    // the insulation and the cladding
    const want = [-out, -out, 20 + out, 10 + out];
    s.box.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-6, `box ${s.box} not ${want}`));
  }
  assert.deepEqual(b.storeys.map((s) => s.dy), [0, 14]);
  assert.deepEqual(b.box, b.storeys[0].box);
});

for (const step of ["apartments", "interiors"] as const)
test(`${step}: each triangle faces its normal`, () => {
  const s = build(step).storeys[0];
  const p = s.positions, n = s.normals;
  for (let i = 0; i < p.length; i += 9) {
    const a = new Vector3(p[i], p[i + 1], p[i + 2]), b = new Vector3(p[i + 3], p[i + 4], p[i + 5]), c = new Vector3(p[i + 6], p[i + 7], p[i + 8]);
    const f = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
    if (f.length() < 1e-12) continue;
    assert.ok(f.dot(new Vector3(n[i], n[i + 1], n[i + 2])) > 0, `triangle ${i / 9}`);
  }
});

test("the storeys' frame turned onto the site is the map of planToScene, for several bearings", () => {
  const anchor = { x: 31.5, z: -12.25 };
  for (const bearing of [0, 37, 90, 151.5, 270]) {
    const m = new Matrix4().makeTranslation(anchor.x, 0, anchor.z).multiply(new Matrix4().makeRotationY(frameAngle(bearing)));
    for (const [px, py] of [[0, 0], [7, 0], [0, 5], [12.5, -3.75], [-4, 9]]) {
      const v = new Vector3(px, 0, py).applyMatrix4(m);
      const s = planToScene(px, py, anchor, bearing);
      assert.ok(Math.abs(v.x - s.x) < 1e-9 && Math.abs(v.z - s.z) < 1e-9, `${bearing}: ${px},${py}`);
    }
  }
});

test("Floor: the apartments in their type's colour; Apartments: a grey block where an apartment has no interior", () => {
  const floor = coloursOf(build("apartments").storeys[0].colors);
  for (const c of COLOURS) assert.ok(floor.has(hexOf(c)), `Floor shows ${c}`);
  assert.ok(!floor.has(hexOf(LOOK3D.empty)));
  const apts = build("interiors").storeys[0];
  const cs = coloursOf(apts.colors);
  assert.ok(cs.has(hexOf(LOOK3D.empty)), "the grey block");
  for (const c of COLOURS) assert.ok(!cs.has(hexOf(c)), `no plate of ${c} under the block`);
});

test("Walls: a carrying wall takes the colour of its utilisation (over the limit: the clay)", () => {
  const d = data(1);
  const sh = floorShapes(d.floors[0].input, look, d.widths).shapes;
  assert.ok(sh.bearing.length > 0, "the test building has load-bearing panels");
  const [x0, y0, x1, y1] = sh.bearing[0];
  const horiz = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
  const a: [number, number] = horiz ? [x0, (y0 + y1) / 2] : [(x0 + x1) / 2, y0];
  const b: [number, number] = horiz ? [x1, (y0 + y1) / 2] : [(x0 + x1) / 2, y1];
  const run: StructureRead = { run: "R1", current: true, result: { format: "x", storeys: [{ storey: 0, walls: [{ a, b, kind: "outline", load_bearing: true, util: 1.3 }], slab: [] }] } };
  assert.ok(coloursOf(build("structure", run, d).storeys[0].colors).has(hexOf(OVER)), "the colour of an overload (ui's ink, request Q4)");
  assert.ok(!coloursOf(build("structure", null, d).storeys[0].colors).has(hexOf(OVER)), "no run, no colour");
});

test("the store: a publish reaches the listeners once; the same data again does not", () => {
  let n = 0;
  const off = onStoreys(() => { n += 1; });
  const d = data();
  publishStoreys(d);
  publishStoreys(d);
  assert.equal(n, 1);
  assert.equal(storeysNow(), d);
  publishStoreys(null);
  off();
  assert.equal(n, 2);
  assert.equal(DECK_M > 0, true);
});
