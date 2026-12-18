// Two measures at once (IN79 3B, H294): one plan, two hatch directions. In round 2 a click on a measure selects it and
// draws it on the plan; Shift and a click adds a second one, drawn with the hatch the other way; the legend names both
// (src/ui/usePerfOverlay.ts `pickMeasure`, `secondLine`; src/ui/PerfLayer.tsx `perfDrawn`, `legendLines`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { DESIGNS } from "../src/texts/designs";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { closeOverlay, overlayLineNow, pickMeasure, pinLine, resetOverlayLine, secondLine, shownLine } from "../src/ui/usePerfOverlay";
import { legendLines, perfDrawn } from "../src/ui/PerfLayer";
import type { PerfCanvas } from "../src/ui/PerfLayer";
import { daylightCover } from "../src/ui/DaylightLayer";
import { DAYLIGHT_LINE } from "../src/studio/daylight";
import { HatchMark } from "../src/ui/HatchMark";
import type { Drawing, Overlay } from "../src/studio/perfOverlay";
import type { LayerView } from "../src/studio/layers";

const two = () => [shownLine(), secondLine()];

test("3B: a click selects one measure, Shift and a click adds a second; a plain click leaves the clicked one alone", () => {
  resetOverlayLine();
  pickMeasure("daylight-depth");
  assert.deepEqual(two(), ["daylight-depth", null]);
  pickMeasure("zoning-paths", true);
  assert.deepEqual(two(), ["daylight-depth", "zoning-paths"], "Shift and a click: a second measure");
  pickMeasure("walk-through-rooms", true);
  assert.deepEqual(two(), ["daylight-depth", "walk-through-rooms"], "another Shift and click replaces the second");
  pickMeasure("walk-through-rooms", true);
  assert.deepEqual(two(), ["daylight-depth", null], "Shift and a click on the second takes it off");
  pickMeasure("zoning-paths", true);
  pickMeasure("daylight-depth");
  assert.deepEqual(two(), ["zoning-paths", null], "a click on the first takes it off; the second becomes the first");
  pickMeasure("daylight-depth", true);
  pickMeasure("check");
  assert.deepEqual(two(), ["check", null], "a plain click on another: the only one");
  pickMeasure("check", true);
  assert.deepEqual(two(), [null, null], "Shift and a click on the only one takes it off");
  pickMeasure("zoning-paths", true);
  assert.deepEqual(two(), ["zoning-paths", null], "Shift and a click with none shown: the first");
  pickMeasure("check", true);
  closeOverlay();
  assert.deepEqual([overlayLineNow().pinned, overlayLineNow().also, ...two()], [null, null, null, null], "the cross closes both");
  pickMeasure("check");
  pickMeasure("zoning-paths", true);
  pinLine(null);
  assert.deepEqual(two(), [null, null], "nothing pinned: no second either");
  resetOverlayLine();
});

test("3B: the Daylight gradient shows when Daylight is the first measure or the second", () => {
  const apts = [{ id: "F1-01", floor: 0 }, { id: "F2-01", floor: 1 }];
  assert.equal(daylightCover({ expanded: null, pinned: "check", also: null, scope: { building: true } }, [], apts), null);
  assert.deepEqual([...daylightCover({ expanded: null, pinned: "check", also: DAYLIGHT_LINE, scope: { building: true } }, [], apts)!], ["F1-01", "F2-01"]);
  assert.deepEqual([...daylightCover({ expanded: null, pinned: DAYLIGHT_LINE, also: "check", scope: { floor: 2 } }, [], apts)!], ["F2-01"]);
});

const area = (k: string) => ({ draw: "area", rings: [[[0, 0], [4, 0], [4, 3], [0, 3]]], faded: false, ref: null, kind: "area", key: k }) as unknown as Drawing["items"][number];
const label = (k: string, x: number) => ({ key: k, text: k, at: [x, 1], angle: 0, nudge: "none", kind: "area", apartment: "F1-01", room: null, issue: null, index: null, faded: false }) as unknown as Drawing["labels"][number];
const drawing = (k: string, x: number) => ({ detail: 2, apartments: [], items: [area(k)], labels: [label(k, x)], legend: k }) as unknown as Drawing;
const overlay = (legend: string) => ({ overlay: true, legend, draft: 0 }) as unknown as Overlay;
const view = { u: (px: number) => px / 20, toScreen: (p: { x: number; y: number }) => ({ x: p.x * 20, y: p.y * 20 }), size: { w: 800, h: 600 }, selection: [], model: { shown: {} } } as unknown as LayerView;

test("3B: one plan, two hatch directions: the first measure's areas hatched at 45 degrees, the second's the other way, both labels", () => {
  const c: PerfCanvas = { line: "daylight-depth", overlay: overlay("Daylight: 3 rooms deep"), drawing: drawing("first", 1), computing: 0, error: null, second: { line: "zoning-paths", overlay: overlay("Zoning: 2 crossings"), drawing: drawing("second", 30), computing: 0, error: null } };
  const d = perfDrawn(c, view)!;
  const svg = renderToStaticMarkup(createElement("svg", null, d.svg));
  // D3 round 2: the first measure's areas are ui's room marks (PlanRoomMark "bad", the clay hatch of PlanDefs at 45 degrees)
  assert.match(svg, /<pattern id="st-plan-hatch-bad"[^>]*patternTransform="rotate\(45\)"/);
  assert.match(svg, /<g class="pf-mark"><g class="st-roommark" data-look="bad"><path d="M0 0L4 0L4 3L0 3Z"/, "the first's area");
  assert.match(svg, /<pattern id="pf-l-area-b"[^>]*patternTransform="rotate\(-45\)"/);
  assert.match(svg, /class="pf-area pf-b" fill="url\(#pf-l-area-b\)"/, "the second's area, the hatch the other way");
  const html = renderToStaticMarkup(createElement(Fragment, null, d.html));
  assert.ok(html.includes(">first<") && html.includes(">second<"), "the labels of both");
  const one = perfDrawn({ ...c, second: null }, view)!;
  const svg1 = renderToStaticMarkup(createElement("svg", null, one.svg));
  assert.ok(!svg1.includes("pf-l-area-b"), "one measure: one hatch");
  assert.equal(perfDrawn({ ...c, drawing: null, second: null }, view), null);
  const onlySecond = perfDrawn({ ...c, drawing: null }, view)!;
  assert.ok(renderToStaticMarkup(createElement("svg", null, onlySecond.svg)).includes("pf-l-area-b"), "the first's answer still on its way: the second drawn");
});

test("3B: the legend names both measures, each with its hatch", () => {
  const c: PerfCanvas = { line: "a", overlay: overlay("Daylight: 3 rooms deep"), drawing: null, computing: 0, error: null, second: { line: "b", overlay: overlay("Zoning: 2 crossings"), drawing: null, computing: 1, error: null } };
  assert.deepEqual(legendLines(c), [{ text: "Daylight: 3 rooms deep", hatch: "a" }, { text: "Zoning: 2 crossings · measuring 1", hatch: "b" }]);
  assert.deepEqual(legendLines({ ...c, second: null }), [{ text: "Daylight: 3 rooms deep", hatch: "a" }]);
  const a = renderToStaticMarkup(createElement(HatchMark, { way: "a" }));
  const b = renderToStaticMarkup(createElement(HatchMark, { way: "b" }));
  assert.ok(a.includes("M 1 9 L 9 1") && b.includes("M 1 1 L 9 9"), "the squares hatched as the plan: rising for the first, falling for the second");
});

test("3B: the measure rows say Shift adds a second, and the page draws the legend from both", async () => {
  const { readFileSync } = await import("node:fs");
  const np = readFileSync(new URL("../src/ui/NumbersPanel.tsx", import.meta.url), "utf8");
  assert.match(np, /onClickCapture=\{\(e\) => \{ shift\.current = e\.shiftKey; \}\}/);
  assert.match(np, /onClick=\{\(\) => onSelect\(shift\.current\)\}/);
  assert.match(np, /ol\.pickMeasure\(r\.id, add\)/);
  assert.match(np, /title=\{kept \? undefined : t\.measureTitle\(name, r\.why\)\}/);
  assert.match(textsIn(DESIGNS, "en").measureTitle("Daylight", ""), /Shift and click to add it beside the one shown/);
  const dc = readFileSync(new URL("../src/ui/DesignCanvas.tsx", import.meta.url), "utf8");
  assert.match(dc, /const perfLegend = perf \? legendLines\(perf\) : \[\];/);
});
