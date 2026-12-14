// D3 round 3 part B: the plan by levels (board PlanLevels; ui PlanDefs, PlanApartment, st-plan-furniture).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LABEL, detailOf, furniturePaths } from "../src/studio/canvasDraw";
import type { FurniturePiece } from "../src/studio/canvasDraw";

const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("level 1 words: room names 12 px, areas 10 px", () => {
  assert.equal(LABEL.name, 12);
  assert.equal(LABEL.area, 10);
});

test("the levels: apartments, rooms from 14 px a cell, furniture from 40", () => {
  assert.equal(detailOf(10), 0);
  assert.equal(detailOf(14), 1);
  assert.equal(detailOf(39), 1);
  assert.equal(detailOf(40), 2);
});

test("level 2: the furniture split into closed outlines and open detail lines, shifted to the floor", () => {
  const pieces: FurniturePiece[] = [
    { room: "r1", name: "Bed", lines: [{ closed: true, points: [[0, 0], [2, 0], [2, 1.6]] }, { closed: false, points: [[0, 0.3], [2, 0.3]] }] },
    { room: "r1", name: "Chair", lines: [{ closed: true, points: [[3, 3]] }] },
  ];
  const p = furniturePaths(pieces, 10);
  assert.equal(p.closed, "M 0 10 L 2 10 L 2 11.6 Z");
  assert.equal(p.open, "M 0 10.3 L 2 10.3");
  assert.deepEqual(furniturePaths([]), { closed: "", open: "" });
});

test("the canvas draws the levels with ui's plan look", () => {
  const dc = src("ui/DesignCanvas.tsx");
  // the patterns, the no-design hatch zoomed out, the empty apartment's closer
  assert.ok(dc.includes("<PlanDefs k={u(1)} />"));
  assert.match(dc, /detail === 0 \? "url\(#st-plan-hatch-nodesign\)" : "url\(#st-plan-hatch-empty\)"/);
  assert.ok(dc.includes("fill={noDesignFill(detail)}"));
  // level 0: the type over the area at the apartment's middle, no id tag
  assert.ok(dc.includes('className="st-plan-apt-type"'));
  assert.ok(dc.includes("st-plan-apt-area"));
  assert.ok(dc.includes('data-level={detail}'));
  // level 2: ui's furniture classes
  assert.ok(dc.includes('className="st-plan-furniture dz-lod"'));
  assert.ok(dc.includes('className="st-plan-furniture-detail dz-lod"'));
  const css = src("styles/canvas3.css");
  assert.ok(css.includes('.sd-overlay[data-level="0"] .st-walls-outline { display: none; }'), "no inner lines at level 0");
  assert.match(css, /\.sn-mid \.ss-dims line \{ stroke: var\(--st-plan-dim-line, var\(--st-gray\)\)/, "dimensions grey");
});
