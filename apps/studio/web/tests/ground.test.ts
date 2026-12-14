// The map under the top views (H326, IN92; src/site/ground.ts): the matrix lands a scene point where the plan draws it,
// the layer order of variant G, the plot labels' size rule, the thinning of the street names, the plot lines' dashes,
// the picked building left to the roof guide, and the buckets that cull what a view does not see.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LAYER_ORDER, PLOT, applyM, boxesMeet, bucketize, groundMatrix, placeNames, plotLabels, plotLineStyle, screenTurnDeg, uprightDeg, visibleBox, withoutPicked } from "../src/site/ground";
import type { NameCand } from "../src/site/ground";
import { BUILDING_LINES, FURNITURE, buildingLineStyle, labelBlocked, planOfPixel, stackBand, treeBox } from "../src/site/ground";
import type { KeepOut } from "../src/site/ground";
import { MARGIN, placeShot, shotExact, shotFor, shotServes } from "../src/site/groundRender";
import { northDeg, planPixel, sceneToPlan } from "../src/site/plan";
import type { P2 } from "../src/site/plan";

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;

test("the matrix puts a scene point (decimetres) on the pixel where the plan draws it, for several bearings and views", () => {
  const anchor = { x: -16.0156, z: -2.3911 };
  for (const bearing of [0, 71.7499, 90, 200])
    for (const view of [{ metresAcross: 60, centerX: 10, centerY: 4 }, { metresAcross: 600, centerX: -40, centerY: 120 }])
      for (const [x, z] of [[0, 0], [37, 65.4], [-250, 310]] as P2[]) {
        const m = groundMatrix(view, 1200, 800, anchor, bearing);
        const [X, Y] = applyM(m, x * 10, z * 10);
        const [px, py] = sceneToPlan(x, z, anchor, bearing);
        const [WX, WY] = planPixel(view, 1200, 800, px, py);
        assert.ok(near(X, WX) && near(Y, WY), `${bearing} ${x},${z}: ${X},${Y} vs ${WX},${WY}`);
      }
});

test("north on the map turns as the plan's north arrow does, and names stay upright", () => {
  const anchor = { x: 0, z: 0 };
  for (const bearing of [0, 30, 71.75, 160]) {
    const m = groundMatrix({ metresAcross: 100, centerX: 0, centerY: 0 }, 1000, 1000, anchor, bearing);
    const o = applyM(m, 0, 0), n = applyM(m, 0, -10);          // north is -y in the scene
    const deg = (Math.atan2(n[0] - o[0], -(n[1] - o[1])) * 180) / Math.PI;
    assert.ok(near(((deg % 360) + 360) % 360, northDeg(bearing), 1e-6), `${bearing}: ${deg}`);
    // an east-running street (0 degrees on the unturned map) on screen
    const e = applyM(m, 10, 0);
    const screen = (Math.atan2(e[1] - o[1], e[0] - o[0]) * 180) / Math.PI;
    assert.ok(near(uprightDeg(screen), uprightDeg(0 + screenTurnDeg(bearing)), 1e-6));
  }
  for (const a of [-270, -91, -90, 0, 89.9, 90, 135, 270]) {
    const u = uprightDeg(a);
    assert.ok(u >= -90 && u < 90, `${a} -> ${u}`);
    assert.ok(near(((u - a) % 180 + 180) % 180, 0) || near(((u - a) % 180 + 180) % 180, 180), `${a} -> ${u} is the same line`);
  }
});

test("the visible box holds every corner of the canvas", () => {
  const m = groundMatrix({ metresAcross: 200, centerX: 5, centerY: -3 }, 900, 600, { x: 3, z: 1 }, 71.75);
  const b = visibleBox(m, 900, 600);
  const det = m[0] * m[3] - m[1] * m[2];
  for (const [X, Y] of [[0, 0], [900, 0], [0, 600], [900, 600], [450, 300]]) {
    const x = X - m[4], y = Y - m[5];
    const sx = (m[3] * x - m[2] * y) / det, sy = (-m[1] * x + m[0] * y) / det;
    assert.ok(sx >= b[0] - 1e-6 && sx <= b[2] + 1e-6 && sy >= b[1] - 1e-6 && sy <= b[3] + 1e-6);
    const [bx, by] = applyM(m, sx, sy);
    assert.ok(near(bx, X, 1e-6) && near(by, Y, 1e-6));
  }
});

test("the layers of variant G, bottom first: street space, playgrounds, plot lines, trees and benches, buildings, plot numbers, street names (IN97)", () => {
  assert.deepEqual([...LAYER_ORDER], ["sb_gehweg", "sb_gruenflaeche", "sb_fahrbahn", "sb_parkflaeche", "sb_radweg", "sb_gleiskoerper", "pg", "parE", "tr", "bn", "bld", "parL", "strN"]);
  const at = (k: string) => LAYER_ORDER.indexOf(k as never);
  assert.ok(at("sb_fahrbahn") < at("parE") && at("parE") < at("bld") && at("bld") < at("parL") && at("parL") < at("strN"));
  // a crown reaching over a roof is covered by the building's fill
  assert.ok(at("tr") < at("bld") && at("bn") < at("bld") && at("pg") < at("parE"));
});

test("a tree's box is its crown's (IN97): the Baumkataster's diameter around its point", () => {
  assert.deepEqual(treeBox([100, -40, 80]), [60, -80, 140, 0]);
  assert.ok(FURNITURE.benchM < 1.5 && FURNITURE.benchMinPx >= 2 && FURNITURE.fromPpm < 1);
});

test("plot numbers: map-sized from 9 px up to 14 px, small fixed ones from 1 to 6 px per metre on large plots, none below", () => {
  assert.equal(plotLabels(0.99).mode, "none");
  const small = plotLabels(1);
  assert.ok(small.mode === "small" && small.f1 === PLOT.smallPx && small.minPx2 === 2500);
  assert.equal(plotLabels(5.99).mode, "small");
  const six = plotLabels(6);                                     // 1.5 m x 6 px = 9 px
  assert.ok(six.mode === "map" && near(six.f1, 9) && six.f2 === null);   // the area: 0.9 m x 6 = 5.4 px, below 6 px
  const firstArea = plotLabels(6 / 0.9);
  assert.ok(firstArea.mode === "map" && firstArea.f2 !== null && near(firstArea.f2, 6));
  // the cap: 14 px reached at 9.33 px per metre, the area kept at 0.6 of the number
  const atCap = plotLabels(14 / 1.5);
  assert.ok(atCap.mode === "map" && near(atCap.f1, 14) && near(atCap.f2 ?? 0, 8.4));
  for (const ppm of [9.4, 20, 60]) {
    const r = plotLabels(ppm);
    assert.ok(r.mode === "map" && near(r.f1, PLOT.mapMaxPx) && near(r.f2 ?? 0, 8.4), `${ppm}`);
  }
  assert.equal(PLOT.mapMaxPx, 14);
});

test("no label on the plan: none on the roof or an outline, none across the floors stacked below the first", () => {
  const view = { metresAcross: 100, centerX: 0, centerY: 0 }, w = 1000, h = 800;           // 10 px per metre
  assert.deepEqual(planOfPixel(view, w, h, 500, 400), [0, 0]);
  assert.deepEqual(planOfPixel(view, w, h, 600, 450), [10, 5]);
  const roof: P2[][] = [[[-10, -5], [10, -5], [10, 5], [-10, 5]]];
  const k: KeepOut = { areas: [roof], band: null };
  const box = (x: number, y: number, hw = 20, hh = 8) => [500 + x * 10 - hw, 400 + y * 10 - hh, 500 + x * 10 + hw, 400 + y * 10 + hh] as const;
  assert.ok(labelBlocked(...box(0, 0), view, w, h, k), "on the roof");
  assert.ok(labelBlocked(...box(11, 0), view, w, h, k), "its box reaches onto the roof");
  assert.ok(!labelBlocked(...box(14, 0), view, w, h, k), "beside the roof");
  // a label larger than a small outline: the outline's corner lies in its box
  const small: KeepOut = { areas: [[[[30, 30], [30.5, 30], [30.5, 30.5], [30, 30.5]]]], band: null };
  assert.ok(labelBlocked(...box(30.2, 30.2, 40, 10), view, w, h, small));
  // two areas that overlap stay areas each (an outline on the roof is not a hole in it)
  const both: KeepOut = { areas: [roof, [[[-2, -2], [2, -2], [2, 2], [-2, 2]]]], band: null };
  assert.ok(labelBlocked(...box(0, 0, 2, 2), view, w, h, both));
  // the stacked floors: her canvas draws floor k `offset` lower down; the band runs from the middle of the gap under the
  // first floor to the middle of the gap under the last
  assert.equal(stackBand(0, 12, 17.5, 1), null);
  assert.deepEqual(stackBand(0, 12, 17.5, 3), [14.75, 49.75]);
  const band: KeepOut = { areas: [], band: [14.75, 49.75] };
  assert.ok(labelBlocked(...box(40, 20), view, w, h, band), "beside floor 2, far to the side");
  assert.ok(labelBlocked(...box(0, 14.5, 20, 8), view, w, h, band), "its box reaches into the band");
  assert.ok(!labelBlocked(...box(0, 10), view, w, h, band) && !labelBlocked(...box(0, 55), view, w, h, band));
});

test("street names: none overlapping, each name at most once per 220 px, none cut by the edge", () => {
  const W = 800, H = 500;
  const c = (name: string, X: number, Y: number, w = 80): NameCand => ({ name, X, Y, w });
  const cands = [
    c("Damerowstraße", 200, 200),
    c("Damerowstraße", 380, 200),     // the same name 180 px on: dropped
    c("Damerowstraße", 430, 200),     // 230 px on: kept
    c("Mendelstraße", 250, 205),      // touches the first: dropped
    c("Mendelstraße", 250, 300),      // free: kept
    c("Hadlichstraße", 20, 300),      // cut by the left edge: dropped
    c("Hadlichstraße", 600, 495),     // cut by the bottom: dropped
  ];
  const kept = placeNames(cands, W, H);
  assert.deepEqual(kept, [0, 2, 4]);
  for (const i of kept)
    for (const j of kept) {
      if (i >= j) continue;
      const a = cands[i], b = cands[j];
      const d = Math.hypot(a.X - b.X, a.Y - b.Y);
      assert.ok(d >= a.w / 2 + b.w / 2 + 8, `${i} and ${j} touch`);
      if (a.name === b.name) assert.ok(d >= 220);
    }
});

test("plot lines are dashed near and solid and fainter far", () => {
  const near_ = plotLineStyle(8), far = plotLineStyle(0.9);
  assert.deepEqual(near_.dash, [15, 10]);
  assert.equal(far.dash, null);
  assert.ok(far.alpha < near_.alpha);
});

test("building outlines are 2.8 px near and two device pixels, a little darker, far (twice H326's, IN97)", () => {
  assert.deepEqual(buildingLineStyle(3, true), { width: 2.8, alpha: 0.5 });
  assert.equal(BUILDING_LINES.fineDevicePx, 2);
  const far = buildingLineStyle(2.9, false);
  assert.ok(far.width === null && far.alpha > buildingLineStyle(3, false).alpha);
});

test("the picture: larger than the view by the margin, placed where the view shows it, used while it covers the view", () => {
  const view = { metresAcross: 100, centerX: 10, centerY: -5 };
  const s = shotFor(view, 900, 700);
  assert.equal(s.w, Math.ceil(900 * (1 + 2 * MARGIN)));
  const p = placeShot(s, view, 900, 700);
  assert.ok(near(p.x, -900 * MARGIN, 0.5) && near(p.y, -700 * MARGIN, 0.5) && near(p.w, s.w));
  assert.ok(shotServes(s, view, 900, 700) && shotExact(s, view, 900));
  // a plan point lands on the same pixel through the picture as directly
  const panned = { ...view, centerX: 14, metresAcross: 80 };
  const q = placeShot(s, panned, 900, 700);
  const ppm = 900 / 80, k = ppm / s.ppm;
  const px = 3, py = 7;                                       // a plan point
  const inShot: P2 = [s.w / 2 + (px - s.cx) * s.ppm, s.h / 2 + (py - s.cy) * s.ppm];
  assert.ok(near(q.x + inShot[0] * k, 450 + (px - 14) * ppm, 1e-6) && near(q.y + inShot[1] * k, 350 + (py + 5) * ppm, 1e-6));
  assert.ok(shotServes(s, panned, 900, 700) && !shotExact(s, panned, 900));
  assert.ok(!shotServes(s, { ...view, centerX: 10 + 60 }, 900, 700), "panned past the margin");
  assert.ok(!shotServes(s, { ...view, metresAcross: 200 }, 900, 700), "zoomed out past the picture");
  assert.ok(!shotServes(s, { ...view, metresAcross: 50 }, 900, 700), "zoomed in past the scale limit");
});

test("the picked building is left to the roof guide: footprints on the roof are not drawn", () => {
  const anchor = { x: 0, z: 0 }, bearing = 90;            // plan = scene (x east, y south)
  const sq = (x: number, y: number, s: number) => [[x, y, x + s, y, x + s, y + s, x, y + s].map((v) => v * 10)];
  const bld = [sq(0, 0, 4), sq(2, 0, 4), sq(20, 20, 5)];
  const roof: P2[][] = [[[-1, -1], [7, -1], [7, 5], [-1, 5]]];
  assert.ok(near(sceneToPlan(3, 2, anchor, bearing)[0], 3) && near(sceneToPlan(3, 2, anchor, bearing)[1], 2));
  assert.deepEqual(withoutPicked(bld, roof, anchor, bearing), [bld[2]]);
  assert.equal(withoutPicked(bld, [], anchor, bearing).length, 3);
});

test("buckets: every item in one cell, and a cell's box holds its items", () => {
  const items = [[[0, 0, 50, 50]], [[990, 10, 1020, 30]], [[5000, 5000, 5100, 5100]], [[1500, 200, 1600, 260]]];
  const b = bucketize(items, 1000);
  assert.deepEqual(b.flatMap((x) => x.items).sort(), [0, 1, 2, 3]);
  for (const cell of b)
    for (const i of cell.items)
      for (const l of items[i]) for (let k = 0; k < l.length; k += 2)
        assert.ok(l[k] >= cell.box[0] && l[k] <= cell.box[2] && l[k + 1] >= cell.box[1] && l[k + 1] <= cell.box[3]);
  assert.ok(boxesMeet([0, 0, 10, 10], [10, 10, 20, 20]) && !boxesMeet([0, 0, 10, 10], [11, 0, 20, 10]));
});
