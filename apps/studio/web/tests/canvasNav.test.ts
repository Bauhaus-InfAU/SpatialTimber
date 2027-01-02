// D3 round 3 part A: the canvas's navigation and places (studio/canvasNav.ts; ui APP_RULES.md 15 to 19).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIT_PAD_PX, LEVEL_NAME, OVERLAY_PX, PAN_PX, PX_PER_M, fitInto, fitMargins, isPan, levelPxPerM, panBy, pressPans, pxPerM, refitDue, wheelFactor, zoomAt } from "../src/studio/canvasNav";
import { ZOOM_PX } from "../src/studio/look";

const size = { w: 1000, h: 600 };
const near = (a: number, b: number, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

test("the wheel zooms at the pointer: the plan point under it stays", () => {
  const t = { metresAcross: 50, centerX: 10, centerY: 5 };
  const at = { x: 800, y: 150 };
  const k = t.metresAcross / size.w;
  const wx = t.centerX + (at.x - size.w / 2) * k, wy = t.centerY + (at.y - size.h / 2) * k;
  const z = zoomAt(t, size, at, 1.2);
  const k2 = z.metresAcross / size.w;
  near(z.centerX + (at.x - size.w / 2) * k2, wx);
  near(z.centerY + (at.y - size.h / 2) * k2, wy);
  near(z.metresAcross, 50 / 1.2);
  assert.equal(wheelFactor(-3), 1.2);
  assert.equal(wheelFactor(3), 1 / 1.2);
});

test("the zoom stays within 6 to 400 px a metre", () => {
  const t = { metresAcross: 50, centerX: 0, centerY: 0 };
  assert.equal(pxPerM(zoomAt(t, size, { x: 500, y: 300 }, 1e6), size.w), PX_PER_M.max);
  near(pxPerM(zoomAt(t, size, { x: 500, y: 300 }, 1e-6), size.w), PX_PER_M.min);
});

test("a drag pans after 4 px, the plan following the pointer", () => {
  assert.equal(PAN_PX, 4);
  assert.equal(isPan(2, 2), false);
  assert.equal(isPan(3, 3), true);
  const p = panBy({ metresAcross: 100, centerX: 0, centerY: 0 }, size, 10, -20);
  near(p.centerX, -1);
  near(p.centerY, 2);
});

test("a press pans outside the plan (grown by 1 m), draws a box on it, and Shift draws a box anywhere", () => {
  const box = { minX: 0, minY: 0, maxX: 40, maxY: 12 };
  assert.equal(pressPans({ x: -2, y: 5 }, box, false), true);
  assert.equal(pressPans({ x: -0.5, y: 5 }, box, false), false);
  assert.equal(pressPans({ x: 20, y: 6 }, box, false), false);
  assert.equal(pressPans({ x: 20, y: 30 }, box, true), false);
  assert.equal(pressPans({ x: 20, y: 30 }, null, false), true);
});

test("Fit frames the plan in the part the overlays leave free, the foot measured, plus the pad", () => {
  const m = fitMargins(130);
  assert.deepEqual(m, { top: OVERLAY_PX.top, right: OVERLAY_PX.right, bottom: 130, left: OVERLAY_PX.left });
  const box = { minX: 0, minY: 0, maxX: 40, maxY: 12 };
  const t = fitInto(box, size, m);
  const k = t.metresAcross / size.w;
  const sx = (x: number) => size.w / 2 + (x - t.centerX) / k, sy = (y: number) => size.h / 2 + (y - t.centerY) / k;
  // inside the free area, padded
  assert.ok(sx(box.minX) >= m.left + FIT_PAD_PX - 1e-6);
  assert.ok(sx(box.maxX) <= size.w - m.right - FIT_PAD_PX + 1e-6);
  assert.ok(sy(box.minY) >= m.top + FIT_PAD_PX - 1e-6);
  assert.ok(sy(box.maxY) <= size.h - m.bottom - FIT_PAD_PX + 1e-6);
  // and as large as it can be: one of the two directions touches its padded edges
  const wide = sx(box.maxX) - sx(box.minX), tall = sy(box.maxY) - sy(box.minY);
  assert.ok(Math.abs(wide - (size.w - m.left - m.right - 2 * FIT_PAD_PX)) < 1e-6 || Math.abs(tall - (size.h - m.top - m.bottom - 2 * FIT_PAD_PX)) < 1e-6);
});

test("Fit on a tiny canvas uses the whole of it", () => {
  const t = fitInto({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { w: 200, h: 150 }, fitMargins(120));
  assert.ok(t.metresAcross > 0 && Number.isFinite(t.centerX) && Number.isFinite(t.centerY));
});

test("the view fits again only while untouched and when what it shows changed", () => {
  assert.equal(refitDue(false, "a", null), true);
  assert.equal(refitDue(false, "a", "a"), false);
  assert.equal(refitDue(true, "b", "a"), false);
});

test("the zoom row names the plan's level; the levels from 22.4 and 64 px a metre", () => {
  assert.deepEqual(LEVEL_NAME, { 0: "apartments", 1: "rooms", 2: "furniture" });
  const l = levelPxPerM(ZOOM_PX);
  near(l.rooms, 22.4);
  near(l.furniture, 64);
});

test("the places: the canvases host ui's CanvasFoot as one row with the site's north, the attribution under it, no Fit in the top pill", () => {
  for (const f of ["DesignCanvas.tsx", "BuildingCanvas.tsx"]) {
    const src = readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
    assert.match(src, /<CanvasFoot/);
    assert.match(src, /st-zc/);
    assert.match(src, /--st-foot/);
    assert.match(src, /north=\{(b|building)\.site\?\.northDeg\}\s*foot="strip"/);
    assert.match(src, /className="sn-credit"/);
    assert.doesNotMatch(src, /title="Fit the view"/);
    assert.match(src, /<FullScreenButton \/>/);
  }
  const css = readFileSync(new URL("../src/styles/canvas3.css", import.meta.url), "utf8");
  assert.match(css, /\.sn-mid \.scale-bar \{ display: none; \}/);
  assert.match(css, /\.sn-credit \{ position: absolute; left: 50%; bottom: 5px;/);
});

test("Fit keeps the tallest legend's room (ui 06ea9dd, APP_RULES 18): a measure's legend appearing never moves the plan", () => {
  const src = readFileSync(new URL("../src/ui/canvasHost.ts", import.meta.url), "utf8");
  assert.match(src, /export const LEGEND_RESERVE_PX = 52;/);
  assert.equal((src.match(/measureFoot\((host|el), LEGEND_RESERVE_PX\)/g) ?? []).length, 2, "the fit and the foot's change both reserve it");
  assert.doesNotMatch(src, /measureFoot\((host|el)\)/);
});

test("the supports being edited: a 15 px clay square behind each (ui PlanColumns editable look), the selected stronger", () => {
  const src = readFileSync(new URL("../src/ui/LayerOverlay.tsx", import.meta.url), "utf8");
  assert.match(src, /className="st-plan-col-edit ly-sup-edit" data-sel=\{sel === p\.id \? "" : undefined\} x=\{q\.x - u\(7\.5\)\} y=\{q\.y - u\(7\.5\)\} width=\{u\(15\)\} height=\{u\(15\)\}/);
});
