// The layout of review round 2 (IN78, IN79, H288): the theme (dark by default, light the alternative, kept per browser;
// src/studio/theme.ts), the two panels that stay (resizable, collapsible to a strip, wider than a column they lie over the
// plan; src/studio/panels.ts, src/ui/SidePanel.tsx), the criteria as compact rows (src/brief/model.ts `rowFacts`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_THEME, keepTheme, parseTheme, readTheme, THEME_KEY } from "../src/studio/theme";
import { clampWidth, COLLAPSE_AT, DEFAULTS, DOCK_MAX, dragTo, layoutOf, MIN_W, parsePanel, STRIP_W } from "../src/studio/panels";
import { rowFacts } from "../src/brief/model";
import { SidePanel } from "../src/ui/SidePanel";
type SP = Parameters<typeof SidePanel>[0];
const panel = (p: Omit<SP, "children" | "ctl"> & { ctl: unknown }, children: SP["children"]) => createElement(SidePanel, { ...p, children } as SP);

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

test("a panel: dragged narrower than the edge it collapses, else its width clamped; wider than a column it lies over the plan; collapsed a strip", () => {
  const open = { width: 320, collapsed: false };
  assert.deepEqual(dragTo(COLLAPSE_AT - 1, 1440, open), { width: 320, collapsed: true }, "the width is kept for opening again");
  assert.deepEqual(dragTo(200, 1440, open), { width: MIN_W, collapsed: false });
  assert.deepEqual(dragTo(700, 1440, open), { width: 700, collapsed: false });
  assert.equal(clampWidth(5000, 1440), 900);
  assert.equal(clampWidth(5000, 1000), 700, "never more than 70 % of the window");
  assert.deepEqual(layoutOf(open), { column: 320, over: false });
  assert.deepEqual(layoutOf({ width: 700, collapsed: false }), { column: DOCK_MAX, over: true });
  assert.deepEqual(layoutOf({ width: 700, collapsed: true }), { column: STRIP_W, over: false });
  assert.deepEqual(layoutOf({ width: 600, collapsed: false }, 2560), { column: 600, over: false }, "a 27 inch screen of 2560 px docks up to 640 px (IN81)");
  assert.deepEqual(layoutOf({ width: 700, collapsed: false }, 2560), { column: 640, over: true });
});

test("a panel's kept state read back: broken or missing is the default, a width out of range is clamped", () => {
  assert.deepEqual(parsePanel(null, "brief"), DEFAULTS.brief);
  assert.deepEqual(parsePanel("{not json", "perf"), DEFAULTS.perf);
  assert.deepEqual(parsePanel(JSON.stringify({ width: 12, collapsed: true }), "brief"), { width: MIN_W, collapsed: true });
  assert.deepEqual(parsePanel(JSON.stringify({ width: 455.4 }), "brief"), { width: 455, collapsed: false });
  assert.deepEqual(parsePanel(null, "brief", 2560), { width: 422, collapsed: false }, "wider on a 27 inch screen (IN81)");
  assert.deepEqual(parsePanel(null, "perf", 2560), { width: 448, collapsed: false });
  assert.deepEqual(parsePanel(null, "perf", 1280), DEFAULTS.perf, "never below the default");
});

test("the panel drawn: open with its name, the arrow and the handle; collapsed a strip with its name and count that opens it", () => {
  const ctl = (collapsed: boolean, width = 320) => ({ state: { width, collapsed }, set: () => undefined, layout: layoutOf({ width, collapsed }), toggle: () => undefined });
  const open = renderToStaticMarkup(panel({ id: "brief", side: "left", title: "Design Brief", ctl: ctl(false), count: 24 }, createElement("p", null, "rows")));
  assert.match(open, /<aside class="st-side sn-panel sn-panel-left" data-side="left"/, "ui's side panel, placed in the studio's grid");
  assert.match(open, /<span class="st-side-title">Design Brief<\/span>/);
  assert.match(open, /<button type="button" class="st-side-fold"[^>]*aria-label="Collapse the Design Brief panel"/);
  assert.match(open, /<div class="st-side-body st-scroll"><p>rows<\/p><\/div>/, "the thin scrollbar");
  assert.ok(!/class="sn-(ph|pb|px|grip|strip)\b/.test(open), "no panel markup of the studio's own");
  assert.match(open, /role="separator"/);
  assert.match(open, /<p>rows<\/p>/);
  const wide = renderToStaticMarkup(panel({ id: "brief", side: "left", title: "Design Brief", ctl: ctl(false, 700) }, null));
  assert.match(wide, /sn-panel-left"[^>]* data-over=""/, "wider than a column it lies over the plan");
  const strip = renderToStaticMarkup(panel({ id: "perf", side: "right", title: "Performance", ctl: ctl(true), count: 4 }, createElement("p", null, "rows")));
  assert.match(strip, /class="st-side st-side--closed sn-panel sn-panel-right"/);
  assert.match(strip, /<span class="st-side-strip-title">Performance<\/span><span class="st-side-strip-badge">4<\/span>/);
  assert.doesNotMatch(strip, /rows/, "collapsed, the body is not drawn");
});

test("a criterion as a compact row: its numbers as chips in order, the sentence as plain words", () => {
  const it = { text: "**Entrance position and width.** The entrance is one straight opening of exactly **1.25 m** on the entrance wall, for a door leaf of **1.0 m**." };
  assert.deepEqual(rowFacts(it), { chips: ["1.25 m", "1.0 m"], scope: "The entrance is one straight opening of exactly 1.25 m on the entrance wall, for a door leaf of 1.0 m." });
  assert.deepEqual(rowFacts({ text: "**Rooms in one piece.** Every room is one piece." }), { chips: [], scope: "Every room is one piece." });
});

import { indicatorsOf, MAIN_MEASURES, MAIN_NAMES, mixFit, rampStep, rankCells, shortValue } from "../src/studio/perfPanel";

test("program fit: 1 minus half the summed differences of the shares (the proposal's 97 % for 7/6/2/4/2 against 30/30/10/20/10)", () => {
  const fit = mixFit({ "1r": 7, "2r": 6, "3r": 2, "4r": 4, "5r": 2 }, [{ name: "1r", share: 30 }, { name: "2r", share: 30 }, { name: "3r", share: 10 }, { name: "4r", share: 20 }, { name: "5r", share: 10 }]);
  assert.ok(fit !== null && Math.abs(fit - 0.9667) < 1e-3, String(fit));
  assert.equal(mixFit({}, [{ name: "1r", share: 100 }]), null);
});

test("the indicators: each says which step fills it while it has nothing, and fills as the steps give data", () => {
  const none = indicatorsOf({ drawn: null, goal: [], check: null, structure: null });
  assert.deepEqual(none.map((x) => [x.name, x.value, x.empty]), [["Program fit", "after Floor", true], ["Structure", "after Walls", true], ["Material", "after Walls", true], ["Architectural quality", "to come", true]]);
  const all = indicatorsOf({ drawn: { "1r": 1, "2r": 1 }, goal: [{ name: "1r", share: 50 }, { name: "2r", share: 50 }], check: { counted: 2, valid: 1, apartments: 2 }, structure: { stage: "after walls left out", p99: 0.551, wallM: 809.4, removedM: 142.5, interiorM: 381, current: true } });
  assert.equal(all[0].value, "100 %");
  assert.match(all[0].line, /1 of 2 interiors meet the criteria/);
  assert.equal(all[1].value, "0.55");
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
