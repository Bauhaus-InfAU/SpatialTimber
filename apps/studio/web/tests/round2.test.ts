// The layout of review round 2 (IN78, IN79, H288): the theme (dark by default, light the alternative, kept per browser;
// src/studio/theme.ts), the two panels that stay (resizable, collapsible to a strip, wider than a column they lie over the
// plan; src/studio/panels.ts, src/ui/SidePanel.tsx), the criteria as compact rows (src/brief/model.ts `rowFacts`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_THEME, keepTheme, parseTheme, readTheme, THEME_KEY } from "../src/studio/theme";
import { PANEL_WIDTH, openOf, panelStoreKey, panelWidth } from "../src/studio/panelFrame";
import { rowFacts } from "../src/brief/model";
import { SidePanel } from "@spatialtimber/ui";

test("the two panels are ui's SidePanel: open with its name, the arrow and the handle; folded a strip with its name and count; their widths at first", () => {
  const open = renderToStaticMarkup(createElement(SidePanel, { app: "studio", side: "left", title: "Design Brief", width: 340, open: true, badge: 24, children: createElement("p", null, "rows") }));
  assert.match(open, /<aside class="st-side" data-side="left" style="width:340px">/);
  assert.match(open, /<span class="st-side-title">Design Brief<\/span>/);
  assert.match(open, /<button class="st-side-fold"[^>]*aria-label="Collapse the Design Brief panel"/);
  assert.match(open, /<div class="st-side-body"><p>rows<\/p><\/div><div class="st-side-grip"/);
  const strip = renderToStaticMarkup(createElement(SidePanel, { app: "studio", side: "right", title: "Performance", width: 360, open: false, badge: 4, children: createElement("p", null, "rows") }));
  assert.match(strip, /<aside class="st-side st-side--closed" data-side="right">/);
  assert.match(strip, /<span class="st-side-strip-title">Performance<\/span><span class="st-side-strip-badge">4<\/span>/);
  assert.doesNotMatch(strip, /rows/, "folded, the body is not drawn");
  // the widths at first, wider on a wide screen (IN81), and the open state ui keeps
  assert.deepEqual([panelWidth("left"), panelWidth("right")], [PANEL_WIDTH.left, PANEL_WIDTH.right]);
  assert.deepEqual([panelWidth("left", 2560), panelWidth("right", 2560), panelWidth("right", 1280), panelWidth("left", 5000)], [422, 448, 360, 480]);
  assert.equal(panelStoreKey("left"), "spatialtimber.studio.panel.left");
  assert.deepEqual([openOf(null), openOf("{not json"), openOf(JSON.stringify({ open: false, width: 300 })), openOf(JSON.stringify({ open: true, width: 300 }))], [true, true, false, true]);
});

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

test("the theme: dark by default, light when kept, anything else the default; a refusing storage changes nothing", () => {
  assert.equal(DEFAULT_THEME, "dark");
  assert.equal(parseTheme(null), "dark");
  assert.equal(parseTheme("light"), "light");
  assert.equal(parseTheme("sepia"), "dark");
  const s = memory();
  assert.equal(readTheme(s), "dark");
  keepTheme("light", s);
  assert.equal(s.m.get(THEME_KEY), "light");
  assert.equal(readTheme(s), "light");
  const refusing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readTheme(refusing), "dark");
  assert.doesNotThrow(() => keepTheme("light", refusing));
  assert.equal(readTheme(null), "dark");
});

test("a criterion as a compact row: its numbers as chips in order, the sentence as plain words", () => {
  const it = { text: "**Entrance position and width.** The entrance is one straight opening of exactly **1.25 m** on the entrance wall, for a door leaf of **1.0 m**." };
  assert.deepEqual(rowFacts(it), { chips: ["1.25 m", "1.0 m"], scope: "The entrance is one straight opening of exactly 1.25 m on the entrance wall, for a door leaf of 1.0 m." });
  assert.deepEqual(rowFacts({ text: "**Rooms in one piece.** Every room is one piece." }), { chips: [], scope: "Every room is one piece." });
});

import { indicatorsOf, MAIN_MEASURES, MAIN_NAMES, mixFit, rampStep, rankCells, shortValue } from "../src/studio/perfPanel";
import { LOAD } from "./fixtures/load";

test("program fit: 1 minus half the summed differences of the shares (the proposal's 97 % for 7/6/2/4/2 against 30/30/10/20/10)", () => {
  const fit = mixFit({ "1r": 7, "2r": 6, "3r": 2, "4r": 4, "5r": 2 }, [{ name: "1r", share: 30 }, { name: "2r", share: 30 }, { name: "3r", share: 10 }, { name: "4r", share: 20 }, { name: "5r", share: 10 }]);
  assert.ok(fit !== null && Math.abs(fit - 0.9667) < 1e-3, String(fit));
  assert.equal(mixFit({}, [{ name: "1r", share: 100 }]), null);
});

test("the indicators: each says which step fills it while it has nothing, and fills as the steps give data", () => {
  const none = indicatorsOf({ drawn: null, goal: [], check: null, structure: null });
  assert.deepEqual(none.map((x) => [x.name, x.value, x.empty]), [["Program fit", "after Floor", true], ["Structure", "after Walls", true], ["Material", "after Walls", true], ["Architectural quality", "to come", true]]);
  const all = indicatorsOf({ drawn: { "1r": 1, "2r": 1 }, goal: [{ name: "1r", share: 50 }, { name: "2r", share: 50 }], check: { counted: 2, valid: 1, apartments: 2 }, structure: { stage: "after walls left out", load: LOAD, p99: 0.551, wallM: 809.4, removedM: 142.5, interiorM: 381, current: true } });
  assert.equal(all[0].value, "100 %");
  assert.match(all[0].line, /1 of 2 interiors meet the criteria/);
  assert.deepEqual([all[1].value, all[1].unit], ["16 %", "used on average"]);
  assert.equal(all[2].value, "340 m³", "809.4 m x 2.8 m x 0.15 m");
  assert.match(all[2].line, /142.50 m of 381 m interior wall left out/);
});

// one gradient for every measure: studio/perfBrush.ts since IN95 (H329), one tick per unit; its tests are tests/perfBrush.test.ts

test("the five main measures (Shafts the fifth since H329), the short value, the options' gradient per column", () => {
  assert.deepEqual(MAIN_MEASURES, ["daylight-depth", "apartment-furniture-score", "hall-share", "room-elongation", "shafts"]);
  assert.deepEqual(MAIN_MEASURES.map((id) => MAIN_NAMES[id]), ["Daylight", "Furnishability", "Efficiency (circulation share)", "Proportions", "Shafts"]);
  assert.equal(shortValue("39 of 61 rooms with dark floor · worst F1-04 Living room 4.2 m²"), "39 of 61 rooms with dark floor");
  assert.deepEqual(rankCells([0.9, 0.5, null, 0.7]).map((x) => (x === null ? null : Math.round(x * 1000) / 1000)), [0, 1, null, 0.5]);
  assert.deepEqual(rankCells([2, 4], false), [0, 1]);
  assert.deepEqual([rampStep(0), rampStep(0.55), rampStep(1), rampStep(null)], [0, 5, 9, null]);
});
