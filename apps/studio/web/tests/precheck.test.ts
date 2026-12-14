// Q2 (ticket T032, IN146; 2026-12-10): the pre-check of the picked building. The outline comes from the flat
// roof (a set-back storey's roof, not the footprint; a lift's housing does not count); a building without a flat roof
// large enough cannot be picked, with the reason; an outline larger than the structure model's raster (19.375 x
// 59.375 m) is refused in the brief with the limit named, so nothing runs on it. The switch off gives version 53.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLAT_MAX_DEG, flatRoof, pickRefusal, precheck, precheckOf, rasterFit, RASTER_MAX, roofTrianglesAll, tooLargeWords, TOO_LARGE_NEEDS } from "../src/site/precheck";
import type { RoofFace } from "../src/site/precheck";
import { GRID_M, outlineOfTriangles, roofDims, setbackProposal } from "../src/site/plan";
import type { P2, SiteRef } from "../src/site/plan";
import { briefState, briefWords, needsOf, needsTitle } from "../src/studio/briefButton";
import { toolItems } from "../src/site/tools";
import { prepare } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";
import { seedBuilding } from "../src/ui/useBuilding";
import { pickedWords, withSite } from "../src/site/apply";

/** A rectangle as two faces at height `y` with the normal's up part `ny`. */
function rect(x0: number, y0: number, x1: number, y1: number, y: number, ny = 1, part = "b1"): RoofFace[] {
  const a: P2 = [x0, y0], b: P2 = [x1, y0], c: P2 = [x1, y1], d: P2 = [x0, y1];
  return [{ t: [a, b, c], ny, y, part }, { t: [a, c, d], ny, y, part }];
}
const outline = (faces: RoofFace[]) => outlineOfTriangles(flatRoof(faces).tris);
const dims = (faces: RoofFace[]) => { const d = roofDims(outline(faces)); return d ? [d.along, d.across] : null; };

test("a flat roof: its outline is the roof, as before", () => {
  const faces = rect(0, 0, 30, 12, 18);
  assert.deepEqual(dims(faces), [30, 12]);
  assert.equal(flatRoof(faces).height, 18);
  assert.deepEqual(outlineOfTriangles(roofTrianglesAll(faces)), outline(faces), "the same as version 53 on a flat roof");
});

test("a set-back storey: the outline follows the top roof, not the footprint", () => {
  // footprint 30 x 12 at 15 m; the top storey 20 x 9 at 18 m (60 % of the flat area)
  const lower = [...rect(0, 0, 30, 3, 15), ...rect(0, 3, 5, 12, 15), ...rect(25, 3, 30, 12, 15)];
  const faces = [...lower, ...rect(5, 3, 25, 12, 18)];
  assert.deepEqual(dims(faces), [20, 9], "the top storey holds half of the flat area");
  assert.equal(flatRoof(faces).height, 18);
  assert.deepEqual(roofDims(outlineOfTriangles(roofTrianglesAll(faces)))!.along, 30, "version 53 took the footprint");
});

test("a pitched part: only the flat part is the roof", () => {
  // a flat roof 20 x 12 and a pitched wing 10 x 12 (both pitches 35 degrees)
  const ny = Math.cos((35 * Math.PI) / 180);
  const faces = [...rect(0, 0, 20, 12, 18), ...rect(20, 0, 30, 6, 20, ny), ...rect(20, 6, 30, 12, 20, ny)];
  assert.deepEqual(dims(faces), [20, 12]);
  assert.equal(flatRoof(faces).height, 18, "the ridge is not the roof's height");
  assert.equal(roofDims(outlineOfTriangles(roofTrianglesAll(faces)))!.along, 30, "version 53 took the pitched wing too");
});

test("a lift's housing or a stair tower on the roof is not the roof; a slight slope still counts as flat", () => {
  // the main roof with a hole where the housing stands, and the housing's roof 3 m higher
  const main = [...rect(0, 0, 30, 4, 18), ...rect(0, 4, 10, 7, 18), ...rect(13, 4, 30, 7, 18), ...rect(0, 7, 30, 12, 18)];
  const faces = [...main, ...rect(10, 4, 13, 7, 21)];
  assert.deepEqual(dims(faces), [30, 12]);
  assert.equal(outline(faces).length, 1, "one ring, no notch where the housing stands");
  // a stair tower at the edge, 40 % of the flat area (Leipziger Straße 50): the roof below it with the tower's place
  const tower = [...rect(0, 0, 18, 12, 33), ...rect(18, 0, 30, 12, 39)];
  assert.deepEqual(dims(tower), [30, 12]);
  // a set-back storey that covers half the roof or more is the roof
  const setback = [...rect(0, 0, 30, 2, 15), ...rect(0, 2, 30, 12, 18)];
  assert.deepEqual(dims(setback), [30, 10]);
  const slight = rect(0, 0, 30, 12, 18, Math.cos(((FLAT_MAX_DEG - 1) * Math.PI) / 180));
  assert.deepEqual(dims(slight), [30, 12]);
});

test("several buildings: each its own roof level", () => {
  const faces = [...rect(0, 0, 15, 12, 18, 1, "a"), ...rect(15, 0, 30, 12, 16.5, 1, "b")];
  assert.deepEqual(dims(faces), [30, 12]);
  assert.equal(flatRoof(faces).height, 18);
});

test("a building without a flat roof, or with one too small, cannot be picked, with the reason", () => {
  const ny = Math.cos((35 * Math.PI) / 180);
  const pitched = [...rect(0, 0, 30, 6, 20, ny), ...rect(0, 6, 30, 12, 20, ny)];
  assert.equal(flatRoof(pitched).tris.length, 0);
  assert.match(pickRefusal(outline(pitched).length, null)!, /^No flat roof: only a building with a flat roof can be built on/);
  // a flat roof 4 x 30: its grid outline is narrower than 6.25 m
  const narrow = outline(rect(0, 0, 30, 4, 18));
  assert.match(pickRefusal(narrow.length, setbackProposal(narrow, GRID_M, 0))!, /^Its flat roof is too small: the outline would be 30\.00 x 3\.75 m, at least 6\.25 m each way/);
  assert.match(pickRefusal(1, null)!, /no outline on the 0\.625 m grid fits/);
  const fine = outline(rect(0, 0, 30, 12, 18));
  assert.equal(pickRefusal(fine.length, setbackProposal(fine, GRID_M, 0)), null);
});

test("the structure model's raster: 19.375 x 59.375 m either way round, one cell more is too large", () => {
  assert.deepEqual(RASTER_MAX, { width: 19.375, length: 59.375 });
  const box = (w: number, h: number) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  assert.equal(rasterFit(box(59.375, 19.375))!.fits, true);
  assert.equal(rasterFit(box(19.375, 59.375))!.fits, true);
  assert.equal(rasterFit(box(60, 19.375))!.fits, false);
  assert.equal(rasterFit(box(59.375, 20))!.fits, false);
  assert.equal(rasterFit([]), null);
  assert.equal(tooLargeWords(box(81.25, 51.875), true), "81.25 x 51.88 m: larger than the structure model takes (at most 19.375 x 59.375 m)");
  assert.equal(tooLargeWords(box(81.25, 51.875), false), null, "the switch off: version 53");
  assert.equal(tooLargeWords(box(40, 13.75), true), null);
});

const large = (w: number, h: number): BuildingInputs => {
  const b = seedBuilding();
  const pts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  return { ...b, shapes: [{ id: "c1", kind: "contour", name: "Contour 1", points: pts }, ...b.shapes.filter((s) => s.kind !== "contour")] };
};

test("an outline too large is refused in the brief: the Outline section not set, the run needs a smaller one, the limit named", () => {
  const b = large(81.25, 51.875);
  const items = toolItems(b, prepare(b));
  const o = items.find((i) => i.id === "outline")!;
  assert.equal(o.done, false);
  assert.match(o.value, /81\.25 x 51\.88 m: larger than the structure model takes \(at most 19\.375 x 59\.375 m\)/);
  const st = briefState(items, true);
  assert.equal(st.ready, false);
  assert.ok(st.missing.includes("outline"));
  const n = needsOf(st)!;
  assert.ok(n.words.includes(TOO_LARGE_NEEDS), n.words);
  assert.match(needsTitle(n), /needs a smaller outline: the structure model takes at most 19\.375 x 59\.375 m.*: Brief, Building$/);
  assert.match(briefWords(st, null).title, /a smaller outline \(the structure model takes at most 19\.375 x 59\.375 m\)/);
  // the switch off: version 53
  precheck.on = false;
  try {
    assert.equal(toolItems(b, prepare(b)).find((i) => i.id === "outline")!.done, true);
  } finally {
    precheck.on = true;
  }
  // an outline that fits is set as before
  const ok = large(40, 13.75);
  const oi = toolItems(ok, prepare(ok)).find((i) => i.id === "outline")!;
  assert.equal(oi.done, true);
  assert.equal(oi.refused, undefined);
});

test("a pick of a building too large says so at once", () => {
  const roof: P2[][] = [[[0, 0], [81.25, 0], [81.25, 51.875], [0, 51.875]]];
  const site: SiteRef = { id: "berlin", buildings: ["x"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 20, northDeg: 0, setback: "first-grid-line", roof, address: "Karl-Marx-Allee 90" };
  const before = seedBuilding();
  const a = withSite(before, site);
  assert.match(pickedWords(before, a, site), /Karl-Marx-Allee 90 picked: .*the outline is [0-9.]+ x [0-9.]+ m: larger than the structure model takes \(at most 19\.375 x 59\.375 m\), so nothing runs on it/);
  const small: SiteRef = { ...site, roof: [[[0, 0], [30, 0], [30, 12], [0, 12]]], address: "Small 1" };
  assert.doesNotMatch(pickedWords(before, withSite(before, small), small), /structure model/);
});

test("the switch: info's precheck, on unless it is false", () => {
  assert.equal(precheckOf(null), true);
  assert.equal(precheckOf({}), true);
  assert.equal(precheckOf({ precheck: true }), true);
  assert.equal(precheckOf({ precheck: false }), false);
});
