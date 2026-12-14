// The supports as part of the structure from step 3 on (R12, H280; src/studio/supportSquares.ts, src/ui/SupportSquares.tsx):
// on the test building T2-core (tests/fixtures/briefs/T2-core) each of the 18 support points of step 1 is one square of the panel's width centred on the
// outline's grid line at its place (a corner point at the corner), in step 1's order; a point off the outline where it
// is; the square at least 5 px on screen; the paper hairline only at the rooms' level; the design canvas draws the
// squares and the frame without its columns (no tube, joint or bracket outside), and the building stage keeps its points.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { XY } from "../src/design/model";
import { frameOf, frameUse } from "../src/studio/frame";
import { SUPPORT_SQ_PX, squareSide, supportSquares } from "../src/studio/supportSquares";
import { SupportSquaresSvg } from "../src/ui/SupportSquares";
import { FrameSvg } from "../src/ui/FrameSvg";

const here = path.dirname(fileURLToPath(import.meta.url));
type Brief = { outline: { polygon_m: XY[] }; cores: { polygon_m: XY[] }[]; supports: { id: string; x_m: number; y_m: number }[] };
const T2 = JSON.parse(readFileSync(path.join(here, "fixtures", "briefs", "T2-core", "brief.json"), "utf8")) as Brief;
const pts = T2.supports.map((s) => ({ id: s.id, x: s.x_m, y: s.y_m }));
const frame = frameOf([T2.outline.polygon_m], T2.cores.map((c) => c.polygon_m), pts)!;
const LOOK = { panel: 0.15, insulation: 0.12, cladding: 0.05 };

test("T2-core: one square a support point, in step 1's order, centred on the outline at its place, the panel's width", () => {
  const sq = supportSquares(frame, 0.15);
  assert.equal(pts.length, 18, "the brief's 18 points");
  assert.equal(sq.length, pts.length);
  assert.deepEqual(sq.map((s) => s.id), pts.map((p) => p.id));
  const xs = T2.outline.polygon_m.map((p) => p[0]);
  const ys = T2.outline.polygon_m.map((p) => p[1]);
  for (const [i, s] of sq.entries()) {
    assert.equal(s.side, 0.15);
    // on the outline's box (the old house's facade grid line), at the point's place along it
    const onX = Math.abs(s.at[0] - Math.min(...xs)) < 1e-6 || Math.abs(s.at[0] - Math.max(...xs)) < 1e-6;
    const onY = Math.abs(s.at[1] - Math.min(...ys)) < 1e-6 || Math.abs(s.at[1] - Math.max(...ys)) < 1e-6;
    assert.ok(onX || onY, `${s.id} at ${s.at} lies on the outline`);
    assert.ok(Math.hypot(s.at[0] - pts[i].x, s.at[1] - pts[i].y) < 0.16, `${s.id} where step 1 put it`);
  }
  const corners = sq.filter((s) => (Math.abs(s.at[0] - Math.min(...xs)) < 1e-6 || Math.abs(s.at[0] - Math.max(...xs)) < 1e-6) && (Math.abs(s.at[1] - Math.min(...ys)) < 1e-6 || Math.abs(s.at[1] - Math.max(...ys)) < 1e-6));
  assert.equal(corners.length, 4, "the four corner points at the corners");
  assert.deepEqual(supportSquares(null, 0.15), []);
  assert.deepEqual(supportSquares(frame, 0), []);
});

test("a point off the outline is drawn where it is; the square never smaller than 5 px on screen", () => {
  const BOX: XY[] = [[-20, -10], [20, -10], [20, 3.75], [-20, 3.75]];
  const f = frameOf([BOX], [], [{ id: "c1", x: -20, y: -10 }, { id: "in", x: 2.5, y: -3.125 }])!;
  const sq = supportSquares(f, 0.15);
  assert.deepEqual(sq.find((s) => s.id === "in")!.at, [2.5, -3.125]);
  assert.deepEqual(sq.find((s) => s.id === "c1")!.at, [-20, -10]);
  const far = (px: number) => px * 0.2;          // 5 px a metre: zoomed far out
  const close = (px: number) => px / 200;        // 200 px a metre
  assert.equal(squareSide(sq[0], far), far(SUPPORT_SQ_PX.min));
  assert.equal(squareSide(sq[0], close), 0.15);
});

test("the drawing: ink squares at every level, the paper hairline only at the rooms' level", () => {
  const sq = supportSquares(frame, 0.15);
  const u = (px: number) => px / 60;
  for (const detail of [0, 1, 2] as const) {
    const html = renderToString(createElement(SupportSquaresSvg, { squares: sq, dy: 0, u, detail }));
    assert.equal((html.match(/class="st-support-sq"/g) ?? []).length, pts.length, `level ${detail}`);
    assert.equal(/stroke-width/.test(html), detail === 1, `level ${detail}: the hairline only at the rooms' level`);
  }
  assert.equal(renderToString(createElement(SupportSquaresSvg, { squares: [], u, detail: 1 })), "");
});

test("the frame without its columns: the column lines and bays stay, no tube, joint, bracket or connection", () => {
  const use = frameUse(frame, [], []);
  for (const detail of [0, 1, 2] as const) {
    const u = (px: number) => px / (detail === 2 ? 150 : 60);
    const html = renderToString(createElement(FrameSvg, { f: frame, use, u, detail, look: LOOK, columns: false }));
    assert.ok(/fr-axis/.test(html) && /fr-bay/.test(html), `level ${detail}: lines and bays`);
    assert.ok(!/fr-col|fr-join|fr-bracket|fr-steel|fr-break|fr-dowel/.test(html), `level ${detail}: no column parts`);
    const withCols = renderToString(createElement(FrameSvg, { f: frame, use, u, detail, look: LOOK }));
    assert.ok(/fr-col/.test(withCols), "the columns are still drawn where asked for (the default)");
  }
});

test("the design canvas draws the supports as squares and the frame without columns; the building stage keeps its points", () => {
  const canvas = readFileSync(path.join(here, "..", "src", "ui", "DesignCanvas.tsx"), "utf8");
  assert.match(canvas, /<FrameSvg [^>]*columns=\{false\}/);
  assert.match(canvas, /<SupportSquaresSvg /);
  assert.match(canvas, /supportSquares\(frame, look\.panel\)/);
  const stage = readFileSync(path.join(here, "..", "src", "ui", "BuildingCanvas.tsx"), "utf8");
  assert.match(stage, /supportPoints=\{b\.supportPoints\}/);
});
