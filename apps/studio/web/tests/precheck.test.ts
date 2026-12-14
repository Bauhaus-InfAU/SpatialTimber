// Q2 (ticket T032, IN146; 2026-12-10): the pre-check of the picked building. The outline comes from the flat
// roof (a set-back storey's roof, not the footprint; a lift's housing does not count); a building without a flat roof
// large enough cannot be picked, with the reason; an outline larger than the structure model's raster (19.375 x
// 59.375 m) is refused in the brief with the limit named, so nothing runs on it. The switch off gives version 53.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CANNOT_BUILD, FLAT_MAX_DEG, FLAT_MIN_SHARE, checkRows, L_SHAPES_ALLOWED, flatRoof, flatShare, pickChecks, pickRefusal, precheck, precheckOf, rasterFit, RASTER_MAX, refusalOf, roofTrianglesAll, shapeCheck, tooLargeWords, TOO_LARGE_NEEDS } from "../src/site/precheck";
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

// ── the building checks at selection (2026-12-14): roof flat share, size, structure model, shape; all measured ──────
/** The checks of a selection of these faces, as the site step's card gets them (the outline on the grid of the flat roof). */
const checksOf = (faces: RoofFace[]) => {
  const o = outline(faces);
  return pickChecks(flatShare(faces), o.length ? setbackProposal(o, GRID_M, 0) : null);
};
const byKey = (cs: ReturnType<typeof pickChecks>) => Object.fromEntries(cs.map((c) => [c.key, c]));
const PITCH = Math.cos((35 * Math.PI) / 180);

test("checks at selection: a flat box passes every check, each with its words", () => {
  const cs = checksOf(rect(0, 0, 30, 12.5, 18));
  assert.deepEqual(cs.map((c) => c.key), ["roof", "size", "structure", "shape"], "all four, in this order");
  assert.deepEqual(cs.map((c) => c.ok), [true, true, true, true]);
  const k = byKey(cs);
  assert.equal(k.roof.words, "Roof 100 % flat");
  assert.equal(k.size.words, "Outline 30.00 x 12.50 m on the grid");
  assert.equal(k.structure.words, "Fits the structure model");
  assert.equal(k.shape.words, "Rectangle");
  assert.equal(refusalOf(cs), null);
});

test("checks at selection: the roof's flat share over the upward faces (ny > 0.25, on the plan), 90 % needed", () => {
  assert.equal(FLAT_MIN_SHARE, 0.9);
  // a flat top 20 x 12.5 and a pitched wing 10 x 12.5: two thirds flat
  const faces = [...rect(0, 0, 20, 12.5, 18), ...rect(20, 0, 30, 12.5, 20, PITCH)];
  assert.ok(Math.abs(flatShare(faces) - 2 / 3) < 1e-9);
  const k = byKey(checksOf(faces));
  assert.equal(k.roof.ok, false);
  assert.equal(k.roof.words, "Roof 67 % flat: at least 90 % must be flat");
  assert.equal(k.size.ok, true, "the other checks are still measured, on the flat part");
  assert.equal(k.shape.ok, true);
  assert.equal(refusalOf(checksOf(faces)), "Roof 67 % flat: at least 90 % must be flat");
  // a small housing pitched at 35 degrees on a large flat roof: 95 % flat passes
  const most = [...rect(0, 0, 19, 12.5, 18), ...rect(19, 0, 20, 12.5, 19, PITCH)];
  assert.equal(byKey(checksOf(most)).roof.words, "Roof 95 % flat");
  // faces turned down and walls do not count; a slight slope within FLAT_MAX_DEG is flat
  assert.equal(flatShare([...rect(0, 0, 10, 10, 18), ...rect(0, 0, 10, 10, 0, -1), ...rect(0, 0, 10, 1, 9, 0.1)]), 1);
  assert.equal(flatShare(rect(0, 0, 10, 10, 18, Math.cos(((FLAT_MAX_DEG - 0.5) * Math.PI) / 180))), 1);
  // just under the limit never reads as the limit
  const under = pickChecks(0.8996, [[0, 0], [30, 0], [30, 12.5], [0, 12.5]]);
  assert.equal(under[0].words, "Roof 89.9 % flat: at least 90 % must be flat");
  assert.equal(pickChecks(0.9, [[0, 0], [30, 0], [30, 12.5], [0, 12.5]])[0].ok, true);
});

test("checks at selection: no flat roof says so once; the outline's checks are not measured", () => {
  const faces = [...rect(0, 0, 30, 6.25, 20, PITCH), ...rect(0, 6.25, 30, 12.5, 20, PITCH)];
  const cs = checksOf(faces);
  assert.deepEqual(cs.map((c) => c.ok), [false, null, null, null]);
  assert.equal(refusalOf(cs), "No flat roof: only a building with a flat roof can be built on");
});

test("checks at selection: not too small, as before (at least 6.25 m each way)", () => {
  const k = byKey(checksOf(rect(0, 0, 30, 4, 18)));
  assert.equal(k.size.ok, false);
  assert.match(k.size.words, /^Its flat roof is too small: the outline would be 30\.00 x 3\.75 m, at least 6\.25 m each way/);
  // no outline at all on the grid: the size fails, structure and shape are not measured
  const none = pickChecks(1, null);
  assert.deepEqual(none.map((c) => c.ok), [true, false, null, null]);
  assert.match(none[1].words, /no outline on the 0\.625 m grid fits/);
});

test("checks at selection: an outline too large for the structure model is refused at once, its size and the limit named", () => {
  const long = byKey(checksOf(rect(0, 0, 62.5, 12.5, 18)));
  assert.equal(long.structure.ok, false);
  assert.equal(long.structure.words, "Too large for the structure model: 62.50 x 12.50 m, at most 19.375 x 59.375 m");
  assert.equal(long.shape.ok, true);
  // either way round: 59.375 x 19.375 fits, 20 m across does not
  assert.equal(byKey(checksOf(rect(0, 0, 59.375, 19.375, 18))).structure.ok, true);
  assert.equal(byKey(checksOf(rect(0, 0, 19.375, 59.375, 18))).structure.ok, true);
  assert.equal(byKey(checksOf(rect(0, 0, 30, 20, 18))).structure.ok, false);
  // the same measure as after the pick (tooLargeWords on the outline)
  const pts = setbackProposal(outline(rect(0, 0, 62.5, 12.5, 18)), GRID_M, 0)!.map(([x, y]) => ({ x, y }));
  assert.ok(tooLargeWords(pts, true));
});

test("checks at selection: only rectangles; an L waits for the next engine version, more corners are counted", () => {
  // an L: 30 x 12.5 and a wing 12.5 x 6.25
  const L = [...rect(0, 0, 30, 12.5, 18), ...rect(0, 12.5, 12.5, 18.75, 18)];
  const k = byKey(checksOf(L));
  assert.equal(k.shape.ok, false);
  assert.equal(k.shape.words, "L shape: L shapes come with the next engine version");
  assert.equal(k.roof.ok && k.size.ok && k.structure.ok, true, "only the shape fails");
  // a U: 8 corners
  const U = [...rect(0, 0, 30, 6.25, 18), ...rect(0, 6.25, 6.25, 18.75, 18), ...rect(23.75, 6.25, 30, 18.75, 18)];
  const u = byKey(checksOf(U));
  assert.equal(u.shape.words, "8 corners: only rectangles can be built on so far");
  // the switch for the next engine version: an L passes, the words for more corners name both
  assert.equal(L_SHAPES_ALLOWED, false);
  assert.deepEqual(shapeCheck(6, true), { key: "shape", ok: true, words: "L shape" });
  assert.equal(shapeCheck(8, true).words, "8 corners: only rectangles and L shapes can be built on so far");
  assert.equal(shapeCheck(4).ok, true);
});

test("checks at selection: every failing check is said, one line each", () => {
  // a long L with a pitched wing: roof, structure and shape fail together
  const faces = [...rect(0, 0, 62.5, 12.5, 18), ...rect(0, 12.5, 12.5, 25, 18), ...rect(62.5, 0, 100, 25, 21, PITCH)];
  const cs = checksOf(faces);
  assert.deepEqual(cs.map((c) => c.ok), [false, true, false, false]);
  assert.deepEqual(refusalOf(cs)!.split("\n"), [
    "Roof 50 % flat: at least 90 % must be flat",
    "Too large for the structure model: 62.50 x 25.00 m, at most 19.375 x 59.375 m",
    "L shape: L shapes come with the next engine version",
  ]);
});

// Variant A (2026-12-14): the card shows every check measured as a row (a check mark or a cross, ui's Icon, and the
// words); when one fails "Cannot be built on here" above the rows, and SiteScene shows no "Use this building".
test("the card's rows: a passing selection, a failing one, and checks not measured left out", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { SelectionChecks } = await import("../src/site/SelectionChecks");
  const html = (faces: RoofFace[]) => renderToStaticMarkup(createElement(SelectionChecks, { checks: checksOf(faces) }));
  const rows = (h: string) => [...h.matchAll(/<li class="(ok|no)" data-check="(\w+)"><svg[^]*?<\/svg><span>([^<]*)<\/span><\/li>/g)].map((m) => [m[1], m[2], m[3]]);
  // a flat rectangle that fits: four rows, all ticked, no headline
  const pass = html(rect(0, 0, 30, 12.5, 18));
  assert.deepEqual(rows(pass), [["ok", "roof", "Roof 100 % flat"], ["ok", "size", "Outline 30.00 x 12.50 m on the grid"], ["ok", "structure", "Fits the structure model"], ["ok", "shape", "Rectangle"]]);
  assert.doesNotMatch(pass, new RegExp(CANNOT_BUILD));
  assert.match(pass, /<path d="M5 12\.5l4\.5 4\.5L19 7\.5"/, "ui's check mark");
  // a long building: the structure row crossed, with its size and the limit; the headline above the rows
  const fail = html(rect(0, 0, 88.125, 9.375, 18));
  assert.ok(fail.indexOf(CANNOT_BUILD) >= 0 && fail.indexOf(CANNOT_BUILD) < fail.indexOf("<ul"), "the headline above the rows");
  assert.deepEqual(rows(fail).map((r) => r[0]), ["ok", "ok", "no", "ok"]);
  assert.equal(rows(fail)[2][2], "Too large for the structure model: 88.13 x 9.38 m, at most 19.375 x 59.375 m");
  assert.match(fail, /<path d="M6 6l12 12M18 6L6 18"/, "ui's cross");
  // no flat roof: one row, the outline's checks are not measured and left out
  const none = checksOf([...rect(0, 0, 30, 6.25, 20, PITCH), ...rect(0, 6.25, 30, 12.5, 20, PITCH)]);
  assert.deepEqual(checkRows(none).rows.map((r) => r.key), ["roof"]);
  assert.equal(checkRows(none).refused, true);
  // no checks (the switch off, or the building in use): nothing
  assert.equal(renderToStaticMarkup(createElement(SelectionChecks, { checks: [] })), "");
  // no em dash in the words
  assert.doesNotMatch(pass + fail, /\u2014/);
});
