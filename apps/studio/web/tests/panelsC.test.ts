// The panels in one language (2026-12-15, the board "Design Studio panels: one canvas", proposal C): the Design Brief is
// one column of four folding sections and no tabs (Building, Programme, Criteria, Strategies), the Performance panel
// one object per analysis (General, Program fit, Structure, Architectural quality, The run); goals and the measures file stand with the measures on the right; every part is
// ui's. The components render in react-dom/server; what a click opens is asked for with `opened`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { textsIn } from "@spatialtimber/ui/lang";
import { DESIGNS } from "../src/texts/designs";
import { readdirSync, readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { BRIEF_OPEN, BRIEF_SECTIONS, DesignBrief } from "../src/ui/DesignBrief";
import { BriefFile, fileSummary, fileTouched } from "../src/ui/BriefPanel";
import { layerSummary } from "../src/ui/BuildingTab";
import { programmeSummary } from "../src/ui/MixTab";
import { PerfPanel, UTIL_SCALE, fitRows, generalSummary, materialLine, materialRows } from "../src/ui/PerfPanel";
import { CLT_T, MATERIAL_HOW, MATERIAL_LEGEND, QUALITY_MEASURES, QUALITY_NAMES, STOREY_H, materialOf, wallsByStorey } from "../src/studio/perfPanel";
import { apartmentValue, figureShare, keysIn, qualitySummary, rangeScale } from "../src/studio/perfRange";
import { materialDrawing, materialLegend, setStructure, structureLayer, utilDrawing } from "../src/parts/structureLayer";
import { colours } from "../src/site/extension3d/colours";
import type { PerfUnits, PerfUnitValue } from "../src/studio/contract";
import type { PerfPanelProps } from "../src/ui/PerfPanel";
import { goalMeasure, goalsByMeasure } from "../src/studio/goals";
import { OptionsPanel, orderWords } from "../src/ui/OptionsPanel";
import type { IndicatorFacts } from "../src/studio/perfPanel";
import { runHeadline } from "../src/studio/steps";
import { upToDateOf } from "../src/studio/perfKnown";
import { prepare } from "../src/building/model";
import type { BriefCtl } from "../src/ui/useBrief";
import type { DesignFile, Item } from "../src/brief/model";
import { LOAD } from "./fixtures/load";

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

function run(locked = false): Building {
  let last: Building | null = null;
  function Probe() {
    const s = useBuilding({ locked, active: false, onChange: () => undefined, say: () => undefined });
    useState(0);
    last = s;
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

const item = (id: string, text: string, ticked = true, origin: Item["origin"] = "master"): Item => ({ kind: "item", id, ticked, text, segments: [], line: 1, origin });
const file = (title: string, groups: [string, Item[]][]): DesignFile => {
  const items = groups.flatMap(([, x]) => x);
  return { title, intro: ["About."], counts: { ticked: items.filter((x) => x.ticked).length, total: items.length }, blocks: groups.flatMap(([h, x]) => [{ kind: "heading" as const, level: 2, text: h }, ...x]) };
};
const criteria = file("Criteria", [["Programme and sizes", [item("min-room-area", "**Minimum room areas.** A bedroom has at least **8 m²**."), item("max-hall", "**Maximum hall width.** At most **1.725 m**.", false)]], ["Access", [item("loggia", "**Loggia on a facade.** Every loggia lies on a facade.")]]]);
const strategies = file("Strategies", [["Layout", [item("wet", "**Wet rooms at the core.** Bathrooms stand at the shafts."), item("day", "**Living to the sun.** The living room faces south.", true, "own")]]]);
const goals = file("Goals", [["A good layout", [item("dark", "**Little dark area.** Little floor far from a window."), item("hall", "**Little hall area.** At most **15 %** is hall."), item("quiet", "**Quiet bedrooms.** Away from the corridor.", false)]]]);
const measures = file("Measures", [["Basic measures", [item("area", "**Area.** The floor area.")]], ["Quality measures", [item("daylight-depth", "**Daylight.** The dark floor.")]]]);
const ctl = { view: { files: { criteria, goals, strategies, measures }, standard: { files: {}, notices: [], measuring: false }, checks: { lines: {} }, stamp: "s" }, error: null, tab: "criteria", setTab: () => undefined, edit: async () => true, reset: async () => undefined, takeOver: async () => undefined, running: false, reload: () => undefined, folder: "x" } as unknown as BriefCtl;

const bt = { changed: null, count: "3/3", onFind: () => undefined, onGrid: () => undefined, layer: null, onLayer: () => undefined, facts: { hasSubdivision: true, nextVersion: "B2" } };
const brief = (over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(DesignBrief, { b: ctl, building: run(), shown: null, buildings: [], onChangeBuilding: () => undefined, touched: new Set<string>(), drawn: null, metBy: null, tab: "building", ask: 0, bt, ...over } as never));
/** The html of one section of the brief. */
function part(html: string, id: string): string {
  const a = html.indexOf(`data-section="${id}"`);
  assert.ok(a >= 0, `the ${id} section is rendered`);
  const next = html.indexOf("data-section=", a + 1);
  return html.slice(a, next < 0 ? undefined : next);
}

// ── the Design Brief ──

test("the Design Brief: no tabs, four folding sections in their order; Building and Programme open, Criteria and Strategies folded", () => {
  const html = brief();
  assert.ok(!/role="tab(list)?"|class="st-tabs?\b|sn-btabs/.test(html), "no tabs");
  assert.deepEqual([...html.matchAll(/data-section="(\w+)"/g)].map((m) => m[1]), [...BRIEF_SECTIONS]);
  assert.deepEqual(BRIEF_OPEN, { building: true, mix: true, criteria: false, strategies: false });
  assert.deepEqual([...html.matchAll(/<button type="button" class="st-sec-btn" aria-expanded="(true|false)">.*?<span>([^<]+)<\/span>/g)].map((m) => [m[2], m[1]]), [["Building", "true"], ["Programme", "true"], ["Criteria", "false"], ["Strategies", "false"]]);
  assert.ok(!html.includes("Goals") && !html.includes("Measures"), "goals and the measures file stand in the Performance panel");
  assert.ok(!html.includes("Add type") && !html.includes("Different mix per floor"));
});

test("the folded sections say what they hold: 'n of m on', 'n for the studio agent'", () => {
  const html = brief();
  assert.match(part(html, "criteria"), /<span class="st-sec-sum">2 of 3 on<\/span>/);
  assert.match(part(html, "strategies"), /<span class="st-sec-sum">2 for the studio agent<\/span>/);
  assert.equal(fileSummary(criteria), "2 of 3 on");
  assert.equal(fileSummary(undefined), null);
  assert.ok(!part(html, "criteria").includes("data-entry"), "folded: no entry is drawn");
});

test("Building and Programme open with their rows folded: each row a summary of its values, no parameter shown", () => {
  const s = run();
  const b = part(brief({ building: s }), "building");
  assert.match(b, /<span class="st-row-title">Site<\/span>/);
  assert.deepEqual([...b.matchAll(/<div data-layer="(\w+)"/g)].map((m) => m[1]), ["outline", "cores", "supports"]);
  assert.ok(!b.includes("st-ly-stepper") && !b.includes("st-ly-choice"), "the layers' parameters wait behind their rows");
  assert.match(b, /<span class="st-ly-tag">40\.00 × 13\.75 m<\/span>/, "the outline's size");
  const m = part(brief({ building: s }), "mix");
  assert.equal((m.match(/class="st-mx-stp"/g) ?? []).length, 3, "storeys, apartments per core, corridor as value rows");
  assert.match(m, /<button type="button" class="st-row-head" aria-expanded="false">.*?<span class="st-row-title">Mix<\/span><span class="st-row-sum">[\d ·]+ %<\/span>/, "the mix folded, its shares as the summary");
  assert.ok(!m.includes('class="st-mx-bar"'), "the share bar waits behind the Mix row");
});

test("the row summaries: the layers say what is placed, the Programme its storeys and apartments", () => {
  const s = run();
  assert.equal(layerSummary("outline", s, "40.00 x 13.75 m · first grid line", true), "40.00 × 13.75 m");
  assert.match(layerSummary("cores", s, "", true), /^2 · L-stair · 5\.00 × 6\.25$/);
  assert.equal(layerSummary("supports", s, "none yet", false), "none yet", "not placed: the row's own words");
  assert.equal(programmeSummary(3, 13), "3 storeys · 13");
  assert.equal(programmeSummary(1, 4), "1 storey · 4");
});

test("the section the page asks for opens (the step bar's Brief button, a change of the agent)", () => {
  const html = brief({ tab: "criteria" });
  const c = part(html, "criteria");
  assert.match(c, /class="st-sec-btn" aria-expanded="true"/);
  assert.deepEqual([...c.matchAll(/<span class="st-row-title">([^<]+)<\/span><span class="st-row-sum">([^<]*)<\/span>/g)].map((m) => [m[1], m[2]]), [["Programme and sizes", "1 of 2 on"], ["Access", "1 of 1 on"]], "its groups as fold rows with their counts");
  const app = src("ui/App.tsx");
  assert.match(app, /<DesignBrief [^\n]*tab=\{briefTab\} ask=\{briefAsk\}/);
  assert.ok(!/<Tabs\b|sn-btabs/.test(src("ui/DesignBrief.tsx")), "the brief holds no tabs");
});

test("every input still edits what it edited: the brief's switch and text, the layers' steppers, the mix, the storeys", () => {
  const panel = src("ui/BriefPanel.tsx");
  assert.match(panel, /b\.edit\(\{ op: "tick", file, id: it\.id, ticked: [^}]+\}\)/, "the switch ticks the entry");
  assert.match(panel, /b\.edit\(\{ op: "remove", file, id: it\.id \}\)/);
  assert.match(panel, /b\.edit\(\{ op: "add", file, title, text, section \}\)/);
  assert.match(panel, /b\.edit\(\{ op: "bold", file, id: it\.id, index, value: x \}\)/, "a number of the sentence");
  assert.match(panel, /b\.edit\(\{ op: "text", file, id: it\.id, title, text \}\)/);
  const tab = src("ui/BuildingTab.tsx");
  for (const k of ["offset", "cores", "coreType", "coreSize", "supports"]) assert.match(tab, new RegExp(`s\\.setLayerParams\\(\\{ ${k}\\b`), `${k} goes to the building's parameters`);
  assert.match(tab, /postAddress\(a\)/, "the search flies to the address");
  assert.match(tab, /postRecut\(\)/, "Set in 3D opens the cutting plane");
  const mix = src("ui/MixTab.tsx");
  for (const call of ["s.setProgram", "s.setShare"]) assert.ok(mix.includes(call), `${call} in the Programme rows`);
});

test("a locked version stays read-only: the layers, the search, the mix; and says so over the first section", () => {
  const s = { ...run(), locked: true } as Building;
  const html = brief({ building: s, shown: { version: "B1", edit: null, from: null }, buildings: [{ id: "B1", fixed: true, subdivisions: ["S1"] }] });
  assert.ok(html.indexOf("Building B1 is fixed") < html.indexOf('data-section="building"'), "the version note stands over the first section");
  assert.match(html, /Change the building<\/button>/);
  assert.match(part(html, "mix"), /<fieldset class="st-mx-body" disabled="">/);
  const open = renderToStaticMarkup(createElement(DesignBrief, { b: ctl, building: s, shown: null, buildings: [], onChangeBuilding: () => undefined, touched: new Set<string>(), drawn: null, metBy: null, tab: "building", ask: 0, bt: { ...bt, layer: "cores" } } as never));
  const cores = open.slice(open.indexOf('data-layer="cores"'), open.indexOf('data-layer="supports"'));
  assert.ok((cores.match(/<button type="button" disabled=""[^>]*aria-label="[^"]*: (less|more)"/g) ?? []).length >= 6, "every stepper of the open layer is off");
  assert.ok(!cores.includes("Place from the settings") || /disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Place from the settings/.test(cores));
});

test("the agent's change shows: a dot on the section, on the group and on the entry, and the 'changed' tag in the open entry", () => {
  const touched = new Set<string>(["criteria:loggia"]);
  assert.equal(fileTouched("criteria", criteria, touched), true);
  assert.equal(fileTouched("strategies", strategies, touched), false);
  const folded = brief({ touched });
  assert.match(part(folded, "criteria"), /<span class="st-sec-sum"><i class="st-changed-dot"[^>]*><\/i> 2 of 3 on<\/span>/);
  assert.ok(!part(folded, "strategies").includes("st-changed-dot"));
  const f = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "criteria", touched, opened: ["loggia"] }));
  assert.match(f, /<span class="st-row-title"><i class="st-changed-dot"[^>]*><\/i> Access<\/span>/, "its group");
  const entry = f.slice(f.indexOf('data-entry="loggia"'));
  assert.match(entry, /^data-entry="loggia" data-changed=""/);
  assert.match(entry, /<i class="st-changed-dot"/);
  assert.match(entry, /<span class="st-tag" data-tone="changed"[^>]*><i class="st-changed-dot"[^>]*><\/i>changed<\/span>/);
  const quiet = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "criteria", touched: new Set<string>(), opened: ["loggia"] }));
  assert.ok(!quiet.includes("st-changed-dot") && !quiet.includes('data-tone="changed"'));
});

// ── the Performance panel ──

const seed = run().building;
const s = { building: seed, prepared: prepare(seed), overSpacedIds: new Set<string>(), options: [], scores: new Map(), browsing: null } as unknown as PerfPanelProps["s"];
const FACTS: IndicatorFacts = { drawn: { "1r": 4, "2r": 6, "3r": 4, "4r": 4, "5r": 2 }, goal: seed.types.map((t) => ({ name: t.name, share: t.share })), check: { counted: 20, valid: 19, apartments: 20 }, structure: { stage: "after walls left out", load: LOAD, p99: 0.64, wallM: 778.8, removedM: 182.5, interiorM: 404, current: true } };
const basePerf = { step: "structure", facts: FACTS, upToDate: upToDateOf(3, {}), s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: createElement("section", { "data-measures": "" }, "MEASURES"), typeApartments: { "1r": ["F1-01"] }, run: createElement("i", null, "RUN"), runSummary: "16 % on average, 1 small spot above the limit" };
const perf = (over: Partial<PerfPanelProps> = {}) => renderToStaticMarkup(createElement(PerfPanel, { ...basePerf, ...over } as PerfPanelProps));

test("the Performance panel: General, Program fit, Structure, the quality section, The run; no Building and no Apartments section", () => {
  const html = perf();
  assert.match(html, /^<div class="sn-perf"><section class="st-secbox st-sec-fold"><h3 class="st-sec"><button type="button" class="st-sec-btn" aria-expanded="false">.*?<span>General<\/span><span class="st-sec-sum">1,650 m² gross · ≈ \d+ apts<\/span>/);
  assert.deepEqual([...html.matchAll(/<h3 class="st-sec"><button[^>]*>.*?<span>([^<]+)<\/span>/g)].map((m) => m[1]), ["General", "The run"], "the sections of the panel itself (the quality section comes with the measures)");
  assert.ok(!/<span>(Building|Apartments)<\/span>/.test(html));
  assert.deepEqual([...html.matchAll(/data-result="(\w+)"/g)].map((m) => m[1]), ["fit", "structure", "material"]);
  const at = (w: string) => html.indexOf(w);
  assert.ok(at("General") < at('data-result="fit"') && at('data-result="fit"') < at('data-result="structure"') && at('data-result="structure"') < at('data-result="material"') && at('data-result="material"') < at("MEASURES") && at("MEASURES") < at("The run"), "the order");
  assert.match(html, /<button type="button" class="st-sec-btn" aria-expanded="false">.*?<span>The run<\/span><span class="st-sec-sum">16 % on average, 1 small spot above the limit<\/span>/);
  assert.ok(!html.includes("RUN<"), "folded: the run's numbers wait");
  assert.ok(perf({ opened: ["run"] }).includes("<i>RUN</i>"));
  assert.ok(!html.includes("to come") && !html.includes("Furnishable"), "no measure that only waits for a decision, Furnishability once (with the analyses)");
});

test("General: plain value rows without a visual; the material is a measure of its own now, not shown twice", () => {
  assert.ok(!perf().includes("Roof (footprint)"), "folded");
  const html = perf({ opened: ["general"] });
  const g = html.slice(0, html.indexOf('data-result="fit"'));
  assert.deepEqual([...g.matchAll(/<div class="st-ly-row"[^>]*><span class="st-ly-label">([^<]+)<\/span>/g)].map((m) => m[1]).map((x) => x.replace(/,.*$/, "")), ["Roof (footprint)", "Gross floor area", "For apartments (less cores", "Apartments the mix gives", "Supports over 6.25 m apart"]);
  assert.ok(!g.includes("m³") && !g.includes("Material"), "the timber stands in the Material measure only");
  assert.ok(!g.includes("st-perf") && !g.includes("st-bar") && !/class="st-row[ "]/.test(g), "no card, no bar, no boxed row");
  assert.equal(generalSummary(() => "-", false), "no outline yet");
});

test("Program fit: folded the fit and one bar, open the shares per type; a type's row lights its apartments on the canvas", () => {
  const closed = perf();
  assert.ok(!closed.includes("pk-detail"), "nothing open at first");
  assert.match(closed, /data-result="fit">.*?<span class="st-perf-name">Program fit<\/span><span class="st-perf-num">\d+ %<\/span>/);
  const fit = perf({ opened: ["fit"] });
  // opened it is the same raised card as any other opened measure (ui's selected card), and the detail takes the
  // place of the folded share bar; the long line stands behind the info button, closed at first
  const d = fit.slice(fit.indexOf('data-result="fit"'), fit.indexOf('data-result="structure"'));
  assert.match(d, /^data-result="fit" data-open=""><div class="st-perf-wrap"><button type="button" class="st-perf" data-look="row" data-selected="" aria-pressed="true">/);
  assert.ok(!d.includes("st-splitbar") && !closed.includes("st-sharebar") && closed.includes("st-splitbar"), "one or the other, never both");
  assert.ok(!d.includes("20 apartments drawn") && !d.includes("ms-info\""), "no long line under it");
  assert.match(d, /<span class="st-perf-action"[^>]*><button type="button" class="st-icon-btn" data-size="sm" aria-label="How it is measured" title="How it is measured" aria-pressed="false">/);
  assert.deepEqual([...d.matchAll(/class="st-sharebar" data-id="(\w+)"/g)].map((m) => m[1]), ["1r", "2r", "3r", "4r", "5r"]);
  const rows = fitRows({ "1r": 1, "2r": 3 }, [{ name: "1r", share: 50 }, { name: "2r", share: 30 }, { name: "3r", share: 20 }], (n) => `c-${n}`);
  assert.deepEqual(rows.map((r) => [r.id, Math.round(r.share), Math.round(r.target ?? -1), r.count, r.colour]), [["1r", 25, 50, 1, "c-1r"], ["2r", 75, 30, 3, "c-2r"], ["3r", 0, 20, 0, "c-3r"]]);
  // the wiring: ShareBars' onHot gives the type's apartments to the canvas's own lighting, leaving lets go
  const pp = src("ui/PerfPanel.tsx");
  assert.match(pp, /<ShareBars rows=\{fitRows\(facts\.drawn, facts\.goal, colour\)\} onHot=\{hot\} \/>/);
  assert.match(pp, /const hot = \(name: string \| null\) => previewUnits\(name && p\.typeApartments\?\.\[name\]\?\.length \? p\.typeApartments\[name\]\.map\(\(apartment\) => \(\{ apartment, room: null \}\)\) : null\);/);
  // in 3D the other types are dimmed (no new colour: the type colours, ui's dim look)
  const c = colours({ dark: true, typeOf: (a) => (a === "x" ? null : "#AABBCC"), selection: [], paint: null, lit: [{ apartment: "F1-01", room: null }] });
  assert.equal(c.mode, "type");
  assert.equal(c.apartment("F1-01").look, "solid");
  assert.equal(c.apartment("F1-02").look, "dim");
  assert.equal(c.apartment("F1-02").col, "#AABBCC");
  assert.equal(colours({ dark: true, typeOf: () => "#AABBCC", selection: [], paint: null, lit: null }).apartment("F1-02").look, "solid");
});

test("Structure: one object; kept, the walls' utilisation is on the plan and in 3D and the card opens into ui's range", () => {
  const html = perf();
  // without a run that may be drawn: the figure, the bar with the tick of the limit, no button
  assert.match(html, /data-result="structure"><div class="st-perf" data-look="row">.*?<span class="st-perf-num">16 % <span class="st-perf-unit">used on average<\/span><\/span>.*?<span class="st-perf-meter">.*?<i class="st-perf-limit" style="left:[\d.]+%"><\/i>/);
  assert.ok(Math.abs(UTIL_SCALE - 1.05) < 1e-9);
  const read = { current: true, result: { storeys: [{ storey: 0, slab: [{ x: 0, y: 0, util: 0.4 }, { x: 1, y: 0, util: 0.9 }], walls: [{ a: [0, 0], b: [3, 0], kind: "interior", load_bearing: true, util: 0.5 }, { a: [0, 1], b: [3, 1], kind: "interior", load_bearing: true, util: 1.2 }] }] } };
  setStructure({ subdivision: "S3", read: read as never, util: false, range: null });
  try {
    const off = perf();
    assert.match(off, /data-result="structure"><button type="button" class="st-perf" data-look="row" aria-pressed="false">/, "a click keeps it");
    setStructure({ util: true });
    const on = perf();
    assert.match(on, /data-result="structure" data-open=""><div class="st-perf-wrap"><div class="st-perf" data-look="row" data-selected="">/, "kept: the one selected mark");
    assert.match(on, /<button type="button" class="st-perf-hit" aria-pressed="true" title="Click again to let go">/, "a second click on its head lets go");
    assert.match(on, /<div class="st-range">/, "ui's histogram and range");
    assert.ok(on.includes("floor area") && on.includes("wall length"), "the two series, as the Structure Check shows them");
    // the range greys what lies outside it on the plan: the cell is left out, the wall drawn in the line grey
    const draw = (range: [number, number] | null) => renderToStaticMarkup(createElement("svg", null, utilDrawing(read as never, [0], 0, (px) => px, "h", range)));
    assert.equal((draw(null).match(/class="st-util-cell"/g) ?? []).length, 2);
    const cut = draw([0.45, 1]);
    assert.equal((cut.match(/class="st-util-cell"/g) ?? []).length, 1);
    assert.equal((cut.match(/class="st-util-wall st-util-out"/g) ?? []).length, 1);
    assert.match(cut, /class="st-util-wall st-util-out"[^>]*style="stroke:var\(--st-line\)"|style="stroke:var\(--st-line\)"[^>]*class="st-util-wall st-util-out"/);
  } finally {
    setStructure({ subdivision: null, read: null, util: false, range: null });
  }
  const pp = src("ui/PerfPanel.tsx");
  assert.match(pp, /onClick=\{storeys \? keepStructure : undefined\}/);
  assert.match(pp, /if \(!kept\) closeOverlay\(\);\s+setStructure\(\{ util: !kept, range: null, material: false \}\);/, "one analysis kept at a time: a kept quality analysis is let go");
  assert.match(src("ui/NumbersPanel.tsx"), /if \(structureNow\(\)\.util \|\| structureNow\(\)\.material\) setStructure\(\{ util: false, range: null, material: false \}\);\s+ol\.pickMeasure\(r\.id, add\);/, "and the other way round");
  assert.match(src("site/extension3d/Extension3D.tsx"), /structure\.range && !\(u >= structure\.range\[0\] && u <= structure\.range\[1\]\) \? T\.ghost\.edge/, "in 3D the walls outside the range are ghosts");
  // an outline too large: said in caution, nothing to keep
  const big = renderToStaticMarkup(createElement(PerfPanel, { ...basePerf, s: { ...s, prepared: { ...s.prepared } } } as PerfPanelProps));
  assert.ok(big.includes('data-result="structure"'));
});

test("before Apartments: the quality section names its six analyses, each waiting", () => {
  const html = perf({ upToDate: upToDateOf(3, { apartments: true }), measures: null });
  assert.ok(!html.includes("MEASURES"));
  assert.match(html, /<span>Architectural quality<\/span>/);
  assert.deepEqual(QUALITY_MEASURES.map((id) => QUALITY_NAMES[id]), ["Furnishability", "Daylight", "Efficiency", "Shafts", "Wet rooms ventilation", "Walk-through rooms"]);
  const q = html.slice(html.indexOf("Architectural quality"));
  assert.deepEqual([...q.matchAll(/<span class="st-perf-name">([^<]+)<\/span>/g)].map((m) => m[1]), ["Furnishability", "Daylight", "Efficiency", "Shafts", "Wet rooms ventilation", "Walk-through rooms"]);
  assert.equal((q.match(/<span class="st-perf-compare">after Apartments<\/span>/g) ?? []).length, 6);
});

const U = (over: Partial<PerfUnits>, values: Partial<PerfUnitValue>[]): PerfUnits => ({ unit: "room", units: "rooms", kind: "number", from: null, whole: false, percent: false, value_unit: "", worse: "higher", finding: null, yes: null, no: null, compare: "value", target: null, values: values.map((v) => ({ apartment: "F1-01", design: "d", room: null, value: 0, yes: false, miss: null, ...v })) as PerfUnitValue[], ...over });

test("an analysis as ui's range: the ramp from good to bad as the plan colours it, the units as the histogram, the range picks units", () => {
  // higher is better (Furnishability): the domain as it is, good at the clay end (right), as ui's ramp means everywhere
  const fur = U({ worse: "lower", target: { better: "higher", value: 90, range: null } }, [{ apartment: "A", room: { key: "a", name: "Bedroom" } as never, value: 100 }, { apartment: "A", room: { key: "b", name: "Living" } as never, value: 80 }, { apartment: "B", room: { key: "a", name: "Bedroom" } as never, value: 70 }]);
  const sf = rangeScale(fur)!;
  assert.deepEqual(sf.domain, [70, 100]);
  assert.deepEqual(sf.ticks.map((t) => t.v), [70, 90, 100]);
  assert.equal(sf.ticks[1].strong, true, "the target is the inked tick");
  assert.deepEqual(sf.series, [{ label: "rooms", values: [100, 80, 70] }]);
  assert.deepEqual(keysIn(fur, [75, Infinity]), ["A|a", "A|b"]);
  assert.equal(apartmentValue(fur, "A"), 90, "the selected apartment's marker: the mean of its rooms");
  assert.equal(apartmentValue(fur, "C"), null);
  // lower is better (a share): the domain runs reversed, so the good (low) share is at the clay end
  const hall = U({ percent: true, unit: "apartment", units: "apartments" }, [{ apartment: "A", value: 0.1 }, { apartment: "B", value: 0.2 }]);
  assert.deepEqual(rangeScale(hall)!.domain, [0.2, 0.1]);
  assert.equal(figureShare(hall), 0.5);
  // yes or no: two bins, the good answer at the clay end (right)
  const walk = U({ kind: "yesno", yes: "only through another room", no: "reached directly" }, [{ apartment: "A", yes: true }, { apartment: "B", yes: false }, { apartment: "B", room: { key: "c", name: "Room" } as never, yes: false }]);
  const sw = rangeScale(walk)!;
  assert.deepEqual([sw.domain, sw.bins, sw.ticks.map((t) => t.label)], [[1, 0], 2, ["only through another room", "reached directly"]]);
  assert.deepEqual(keysIn(walk, [0, 0.5]), ["B|", "B|c"]);
  // a fixed axis with bands (Shafts)
  const sh = U({ axis: [0, 3], bands: [{ upto: 1, words: "within reach" }, { upto: 2, words: "with a long pipe" }, { upto: null, words: "beyond reach" }] }, [{ value: 0.5 }, { value: 2.5 }]);
  assert.deepEqual(rangeScale(sh)!.ticks.map((t) => t.v), [3, 2, 1, 0], "within reach at the clay end");
  assert.equal(rangeScale(U({}, [])), null);
  assert.equal(qualitySummary([1, 2, 3, 4, 5, 6], "7/15 designed · measuring 2"), "7 of 15 designed · measuring 2 · 6 analyses");
});

test("the quality section in the source: ui's card in its range mode, the brush behind the range, one scope", () => {
  const np = src("ui/NumbersPanel.tsx");
  assert.match(np, /title=\{t\.quality\}/);
  assert.equal(textsIn(DESIGNS, "en").quality, "Architectural quality");
  assert.ok(!/MeasureStrip|ms-main|<select/.test(np), "no strip of the studio's own, no scope switch");
  assert.match(np, /<PerformanceCard\s+look="row"\s+bar="range"\s+selected=\{kept\}/);
  assert.match(np, /range=\{spec\}/);
  assert.match(np, /ol\.brushRange\(line, v, keys, litUnitsOf\(indicesOf\(u, keys\)\.map\(\(i\) => u\.values\[i\]\)\)\);/, "the range brushes its units: the canvas greys the rest (the range itself is kept in the overlay's store, so the chat's view commands set it too)");
  assert.match(np, /const choice: ScopeChoice = BUILDING;/, "the building is measured; a selected apartment shows inside the object");
  assert.match(np, /const marker = u && c\.apartment \? apartmentValue\(u, c\.apartment\) : null;/);
  assert.match(np, /ol\.pickMeasure\(r\.id, add\);/, "a click keeps, a second lets go, Shift adds a second measure");
  // opened, a measure shows its chart only: no summary sentence, no issues, no long text; how it is measured behind ui's info button
  assert.ok(!/pf-issues|pf-words|ms-pick|ms-own|Select all|<Expanded|apartment-furniture-score" && fur/.test(np), "nothing listed under the chart");
  assert.match(np, /action=\{kept \? <InfoButton open=\{info\} onToggle=\{toggleInfo\} \/> : undefined\}/);
  assert.match(np, /\{kept && info && \(\s*<InfoSection text=\{how\.text\} target=\{how\.target\}>/);
});

test("the run's headline: the structure's load, the fill's count", () => {
  assert.equal(runHeadline("interiors", {} as never, ["a", "b", "c"], new Set(["a", "c"])), "2 of 3 filled");
  assert.equal(runHeadline("interiors", {} as never, [], new Set()), null);
  assert.equal(runHeadline("structure", { structure: { result: null } } as never, [], new Set()), "no run yet");
  assert.equal(runHeadline("building", {} as never, [], new Set()), null);
});

test("a goal is a tag on the measure it aims at (the panel's reading of the goal's words); goals and the measures file stand under the measures", () => {
  assert.equal(goalMeasure("Little dark area."), "daylight-depth");
  assert.equal(goalMeasure("Little hall area."), "hall-share");
  assert.equal(goalMeasure("Rooms take their furniture."), "apartment-furniture-score");
  assert.equal(goalMeasure("Quiet bedrooms."), null);
  assert.deepEqual(goalsByMeasure(goals), { "daylight-depth": "Little dark area.", "hall-share": "Little hall area." }, "only goals switched on");
  assert.deepEqual(goalsByMeasure(undefined), {});
  const np = src("ui/NumbersPanel.tsx");
  assert.match(np, /<BriefFile b=\{props\.brief\} file="goals"/);
  assert.match(np, /<BriefFile b=\{props\.brief\} file="measures"/);
  // a file with one group lists its entries directly, with the measure as each goal's tag
  const g = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "goals", touched: new Set<string>(), tagOf: (it) => (it.id === "dark" ? "Daylight" : null) }));
  assert.equal((g.match(/data-entry="/g) ?? []).length, 3);
  assert.ok(!g.includes(">A good layout<"), "no group row over a single group");
  assert.match(g, /data-entry="dark".*?<span class="st-row-sum">Daylight<\/span>/);
  const m = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "measures", touched: new Set<string>() }));
  assert.deepEqual([...m.matchAll(/<span class="st-row-title">([^<]+)<\/span><span class="st-row-sum">([^<]*)<\/span>/g)].map((x) => [x[1], x[2]]), [["Basic measures", "1 of 1 on"], ["Quality measures", "1 of 1 on"]]);
});

// ── the frame, the Options, what is gone ──

test("the frame: ui's SidePanel in ui's st-frame row and ui's RunButton inline in the step bar; nothing of the studio's own left", () => {
  const ui = readdirSync(new URL("../src/ui", import.meta.url)), st = readdirSync(new URL("../src/studio", import.meta.url));
  assert.ok(!ui.includes("SidePanel.tsx") && !st.includes("panels.ts"), "the local panel and its state are gone");
  const app = src("ui/App.tsx");
  assert.match(app, /import \{ SidePanel \} from "@spatialtimber\/ui";/);
  assert.match(app, /className=\{`sd-body sn-work st-frame\$\{drawerOpen \? " brief-open" : ""\}`\}/);
  assert.match(app, /<SidePanel app=\{PANEL_APP\} side="left" title=\{briefPanelTitle\(\)\} width=\{panelW\.left\} open=\{briefOpen\} onOpen=\{setBriefOpen\} badge=\{briefCount\} mark=\{briefMark\} pulse=\{briefPulse\}>/, "the Brief button opens it, the strip carries the mark and the count, the agent's change pulses it");
  assert.match(app, /<SidePanel app=\{PANEL_APP\} side="right" title=\{tPerf\.panel\} width=\{panelW\.right\} open=\{panels\.performance\} onOpen=\{\(open\) => setPanels\(\(x\) => panelsAfter\(x, "performance", open\)\)\}>/, "its open state is the page's: opening the Options folds it");
  assert.match(app, /<SidePanel app=\{PANEL_APP\} side="right" slot="right2" title=\{tOpt\.panel\} defaultOpen=\{false\}/, "the Options: ui's second panel on the right");
  assert.match(app, /const expandBrief = \(\) => setBriefOpen\(true\);/);
  const bar = src("ui/PipelineBar.tsx");
  assert.match(bar, /<RunButton \{\.\.\.run\} \/>/, "every prop in one object");
  assert.match(bar, /look: "inline",/);
  assert.match(bar, /onPreview: setPv,/, "the studio's own preview of the steps");
  // 2026-12-17: the one menu also offers a current step to run again from
  // the menu's words are in the frame's text table (texts/frame.ts)
  assert.match(bar, /menu: b\.kind === "running" \? undefined : \{\s+label: t\.nextPress,\s+items: \[\.\.\.STOP_CHOICES\.map\(\(id\) => \(\{ id, label: id === "end" \? t\.runToEnd : t\.stopAfter\(PIPE_NAME\[id\]\) \}\)\), \.\.\.againChoices\(steps\)\.map\(\(s\) => \(\{ id: `again:\$\{s\}`, label: t.runAgainFrom\(PIPE_NAME\[s\]\) \}\)\)\],/);
  assert.match(bar, /hint: t\.nextPressHint,/);
  assert.match(bar, /onBlocked: p\.onNeeds,/);
  const css = ["pipeline.css", "stepbar.css", "panels.css", "round2.css"].map((f) => src(`styles/${f}`)).join("\n");
  assert.ok(!/\.(sn-runw|sn-runb|sn-runarr|sn-runmenu|sb-run|sb-run-main|sb-run-ic|sb-run-t|sb-run-more|sn-panel|sn-panel-left|sn-panel-right)(?![\w-])/.test(css), "their rules are gone");
});

test("the Options list: ui's plan rows, ranked table, cards, bars and tags, the picked row with the one selected mark, no colour of its own", () => {
  const op = src("ui/OptionsPanel.tsx");
  assert.match(op, /import \{ PlanPreview, PlanPreviewMark, PlanRow, PlanTile, RankTable, Section, Tag \} from "@spatialtimber\/ui";/);
  assert.match(op, /<RankTable look="focus" useAt="lead" ramp="high"/, "the Apartment Mix's table");
  assert.match(op, /<PlanRow\b/);
  assert.match(op, /<PlanTile\b/);
  assert.ok(!/<table className="rk"|<ul className="sn-optlist"/.test(op), "the copied table and the local list are gone");
  const css = src("styles/options.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), "no hex in the Options sheet");
  assert.ok(!/font-family|--st-clay/.test(css), "no font and no clay of its own: the selected mark is ui's");
  assert.equal(orderWords("ranked"), "best first");
  assert.equal(orderWords("failed"), "in the generator's order (the ranking failed)");
  const row = { id: "G1-1", label: "G1-1", line: "option 1 of 2", tags: [] as string[], index: 0, score: undefined, subdivision: null, inUse: false, at: null };
  const base = { subject: { kind: "floor" }, floor: { generated: [row, { ...row, id: "G1-2", label: "G1-2", index: 1, inUse: true, tags: ["in use"] }], project: [], history: [], ranking: "ranked", solving: false, tree: null, thumbs: { catalog: null, options: [], tree: null, shapes: [], floor: 0 } }, apt: null, picked: null, onPick: () => undefined, onHover: () => undefined, onApply: () => undefined };
  const html = renderToStaticMarkup(createElement(OptionsPanel, { ...base, density: "table" } as never));
  assert.match(html, /<table class="st-rank-table">/);
  assert.deepEqual([...html.matchAll(/<th[^>]*><button[^>]*>([^<]+)<\/button><\/th>/g)].map((m) => m[1]), ["all ↓", "furn.", "shape", "struct."]);
  assert.match(html, /<tr data-use="" data-pin="" data-pick=""[^>]*><td class="n">2<\/td>.*?<span class="st-rank-badge">.*?in use<\/span>/, "the one in use first, with its own place number and ui's badge");
  const rows = renderToStaticMarkup(createElement(OptionsPanel, { ...base, density: "rows" } as never));
  assert.match(rows, /<div class="st-rows sn-optrows"><button type="button" class="st-row st-prow" aria-pressed="false"/);
  assert.match(rows, /<button type="button" class="st-row st-prow" data-in-use="" aria-pressed="false"[^>]*>.*?<span class="st-prow-use">in use<\/span>/);
});

test("what the new panels replace is gone: the files, the tabs, the local rows and their rules", () => {
  const ui = readdirSync(new URL("../src/ui", import.meta.url));
  for (const f of ["InputsRail.tsx", "RightList.tsx", "CriteriaRows.tsx", "OptionScores.tsx"]) assert.ok(!ui.includes(f), `${f} is gone`);
  assert.ok(!readdirSync(new URL("../src/styles", import.meta.url)).includes("mix.css"));
  const tab = src("ui/BuildingTab.tsx");
  assert.ok(!/function (Stepper|Row|LayerSection|CheckIcon)\b/.test(tab), "no local copy of ui's layer parts");
  assert.match(tab, /import \{[^}]*LayerSection[^}]*LayerStepper[^}]*\} from "@spatialtimber\/ui";/);
  const css = readdirSync(new URL("../src/styles", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => src(`styles/${f}`).replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
  for (const c of ["sn-btabs", "sn-bmix", "ly-sec", "ly-mark", "ly-div", "ly-done", "bp-item", "bp-tick", "bp-sheet", "pk-table", "pk-info", "ms-rail", "rail-full", "sn-ph", "sn-pb", "sn-grip", "pf-tab", "pf-morefold"])
    assert.ok(!new RegExp(`\\.${c}(?![\\w-])`).test(css), `no rule for .${c}`);
  for (const f of ["options.css", "round2.css"]) assert.ok(!/\.rk\b/.test(src(`styles/${f}`)), `the copied rank table's rules are gone from ${f}`);
});

test("every action in the two panels is ui's small button with a leading icon, never plain text (ui APP_RULES 23)", () => {
  for (const f of ["ui/BuildingTab.tsx", "ui/DesignBrief.tsx", "ui/BriefPanel.tsx", "ui/CheckBadge.tsx", "ui/PerfPanel.tsx", "ui/MixTab.tsx"]) assert.ok(!/sn-linkbtn/.test(src(f)), `${f}: no text link`);
  const np = src("ui/NumbersPanel.tsx");
  assert.ok(!/sn-linkbtn/.test(np));
  const tab = src("ui/BuildingTab.tsx");
  assert.match(tab, /<Icon name="layers" \/>\s*\{t\.setIn3d\}/);
  assert.match(tab, /<Icon name="swap" \/>\s*\{t\.pickAnother\}/);
  assert.match(src("ui/BriefPanel.tsx"), /<Icon name="plus" \/>\s*\{t\.addA\(file\)\}/);
  for (const f of ["ui/BuildingTab.tsx", "ui/BriefPanel.tsx", "ui/CheckBadge.tsx"]) {
    const code = src(f);
    for (const m of code.matchAll(/className="(st-btn[^"]*st-btn--(?:secondary|ghost)[^"]*)"/g)) assert.match(m[1], /st-btn--sm/, `${f}: ${m[1]}`);
  }
});

test("an issue that needs attention carries ui's warn tag, the rest none; a value is never cut", async () => {
  const { issueMark, shortValue } = await import("../src/studio/perfPanel");
  assert.deepEqual(issueMark("bad"), { tone: "warn", label: "misses" });
  assert.equal(issueMark("warn"), null);
  assert.equal(issueMark("note"), null);
  assert.equal(issueMark("good"), null);
  assert.ok(!src("ui/NumbersPanel.tsx").includes("mark.label"), "the panel lists no issues any more (2026-12-16)");
  const long = "39 of 61 rooms with a floor darker than the line of the brief";
  assert.equal(shortValue(`${long} · worst F1-04`), long);
  const css = src("styles/panels.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/\.ms \.st-perf-num/.test(css), "no local rule on the value: ui wraps it right-aligned");
  assert.ok(!/text-overflow: ellipsis/.test(css.split("\n").filter((l) => /\.ms\b/.test(l)).join("\n")));
});

test("the run slot only places ui's button (one cap on its width); the engine's sheet comes in inside the cascade layer engine, so its bare element rules never beat ui or the studio", () => {
  const css = src("styles/stepbar.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = css.split("\n").filter((l) => /\.sb-runslot/.test(l)).map((l) => l.trim());
  assert.deepEqual(rules, [".sb-runslot { flex: none; max-width: 440px; margin-left: 14px; }"]);
  assert.match(src("styles/engine.css"), /@import "[^"]*engines\/apartment-mix\/apartment-mix-app\/src\/styles\.css" layer\(engine\);/);
  assert.match(src("styles/engine.css").replace(/\/\*[\s\S]*?\*\//g, ""), /layer\(engine\);\s*:where\(button:disabled\) \{ opacity: 1; \}\s*$/, "one rule of no specificity takes the engine's fade off disabled buttons");
  const main = src("main.tsx");
  assert.match(main, /import "\.\/styles\/engine\.css";/);
  assert.ok(!/import "[^"]*engines\/[^"]*\.css"/.test(main), "the engine sheet is never imported bare");
  assert.ok(main.indexOf("styles/engine.css") < main.indexOf("@spatialtimber/ui/src/styles/tokens.css"), "the layer is declared first");
  const own = readdirSync(new URL("../src/styles", import.meta.url)).filter((f) => f.endsWith(".css") && f !== "engine.css");
  for (const f of own) assert.ok(!/@layer|layer\(/.test(src("styles/" + f)), f + " stays unlayered");
});

test("a headline that is a figure plus words goes to ui's card as value and unit; one without a leading figure stays a string", async () => {
  const { figureAndWords } = await import("../src/studio/perfPanel");
  assert.deepEqual(figureAndWords("15 of 91 rooms below 90"), { value: "15 of 91", unit: "rooms below 90" });
  assert.deepEqual(figureAndWords("10 shafts for 19 apartments"), { value: "10", unit: "shafts for 19 apartments" });
  assert.deepEqual(figureAndWords("1,5 of 2.5 m"), { value: "1,5 of 2.5", unit: "m" });
  assert.deepEqual(figureAndWords("no rooms measured yet"), { value: "no rooms measured yet" });
  assert.deepEqual(figureAndWords("0.56"), { value: "0.56" });
  // (the value's numbers are bound to their units on the way, German only: texts/performance.ts `unitsBound`)
  assert.match(src("ui/NumbersPanel.tsx"), /\{\.\.\.figureAndWords\(unitsBound\(shortValue\(r\.headline\)\)\)\}/);
});

// ── Material (the project lead, 2026-12-16) ──

test("Material's figures are the structure run's own: the share of the interior wall taken out by length, the timber of the walls that stay and of what was saved", () => {
  // the run of the walk's project: 264.375 m of 367.5 m interior wall out, 799.375 m of wall carry afterwards
  const m = materialOf({ stage: "after walls left out", load: LOAD, p99: 0.5611, wallM: 799.375, removedM: 264.375, interiorM: 367.5, current: true })!;
  assert.ok(Math.abs(m.share! - 264.375 / 367.5) < 1e-12);
  assert.equal(Math.round(m.share! * 100), 72);
  assert.equal(m.outM, 264.375);
  assert.equal(m.keptM, 103.125);
  assert.ok(Math.abs(m.timberM3 - 799.375 * STOREY_H * CLT_T) < 1e-9 && Math.round(m.timberM3) === 336, "the figure General showed before");
  assert.ok(Math.abs(m.savedM3! - 264.375 * STOREY_H * CLT_T) < 1e-9 && Math.round(m.savedM3!) === 111, "the same constants on the length taken out");
  assert.equal(materialLine(m, { out: 120, all: 156 }), "264.4 m of 367.5 m interior wall taken out, 120 of 156 pieces; 336 m³ of timber in the 799.4 m of wall that stay.");
  // no run, or a run without its wall length: nothing; a run that left no wall out to count: the timber alone, no share
  assert.equal(materialOf(null), null);
  assert.equal(materialOf({ stage: "outlines only", load: LOAD, p99: 0.9, wallM: null, removedM: null, interiorM: null, current: true }), null);
  const bare = materialOf({ stage: "outlines only", load: LOAD, p99: 0.9, wallM: 100, removedM: null, interiorM: null, current: true })!;
  assert.deepEqual([bare.share, bare.outM, bare.keptM, bare.savedM3, bare.timberM3], [null, null, null, null, 42]);
  assert.equal(materialOf({ stage: "after walls left out", load: LOAD, p99: 0.9, wallM: 100, removedM: 0, interiorM: 0, current: true })!.share, null, "no interior wall: no share, never a division by nothing");
  assert.equal(materialLine(bare, null), "42 m³ of timber in the 100.0 m of wall that stay.");
  // per storey from the run's wall sides: interior only, by length, lowest storey first
  const storeys = [
    { storey: 1, walls: [{ a: [0, 0], b: [0, 2.5], kind: "interior", load_bearing: false }, { a: [0, 0], b: [10, 0], kind: "outline", load_bearing: true }] },
    { storey: 0, walls: [{ a: [0, 0], b: [3, 0], kind: "interior", load_bearing: true }, { a: [0, 1], b: [1, 1], kind: "interior", load_bearing: false }, { a: [0, 0], b: [0, 9], kind: "outline", load_bearing: true }] },
    { storey: 2, walls: [{ a: [0, 0], b: [0, 9], kind: "outline", load_bearing: true }] },
  ];
  assert.deepEqual(wallsByStorey(storeys), [{ storey: 0, outM: 1, keptM: 3 }, { storey: 1, outM: 2.5, keptM: 0 }], "a storey without interior walls is left out");
  assert.deepEqual(wallsByStorey(null), []);
  assert.deepEqual(materialRows(wallsByStorey(storeys)).map((r) => [r.id, r.label, r.share, r.count, r.colour]), [["s0", "F1", 25, 1, "var(--st-clay)"], ["s1", "F2", 100, 3, "var(--st-clay)"]]);
});

test("Material: after Structure, a card like its neighbours; kept, it opens into its chart with the info button under it, and the walls are drawn on the plan", () => {
  const before = perf({ upToDate: upToDateOf(3, { structure: true }) });
  assert.match(before, /data-result="material"><div class="st-perf" data-look="row" data-waiting=""[^>]*>.*?<span class="st-perf-name">Material<\/span>.*?after Walls/, "before Walls: it waits, as its neighbours");
  // without a run that may be drawn: the figure and the bar, no button
  const html = perf();
  const share = Math.round((182.5 / 404) * 100);
  assert.match(html, new RegExp(`data-result="material"><div class="st-perf" data-look="row">.*?<span class="st-perf-name">Material</span><span class="st-perf-num">${share} % <span class="st-perf-unit">walls out</span></span>`));
  assert.ok(html.slice(html.indexOf('data-result="material"')).includes("its run is not of the designs in use now"));
  const read = { current: true, result: { thinning: { pieces: 3, pieces_all: 5, removed_m: 182.5, interior_m: 404 }, storeys: [
    { storey: 0, slab: [], walls: [{ a: [0, 0], b: [3, 0], kind: "interior", load_bearing: true, util: 0.5 }, { a: [0, 1], b: [1, 1], kind: "interior", load_bearing: false, util: null }, { a: [0, 0], b: [0, 9], kind: "outline", load_bearing: true, util: 0.2 }] },
    { storey: 1, slab: [], walls: [{ a: [0, 0], b: [0, 2.5], kind: "interior", load_bearing: false, util: null }, { a: [0, 5], b: [0, 7.5], kind: "interior", load_bearing: true, util: 0.3 }] },
  ] } };
  setStructure({ subdivision: "S3", read: read as never, util: false, range: null, material: false });
  try {
    const off = perf();
    assert.match(off, /data-result="material"><button type="button" class="st-perf" data-look="row" aria-pressed="false">/, "a click keeps it");
    assert.ok(!off.slice(off.indexOf('data-result="material"')).includes("st-splitbar"), "folded: the name, the figure and one bar");
    setStructure({ material: true });
    const on = perf();
    const d = on.slice(on.indexOf('data-result="material"'), on.indexOf("MEASURES"));
    assert.match(d, /^data-result="material" data-open=""><div class="st-perf-wrap"><button type="button" class="st-perf" data-look="row" data-selected="" aria-pressed="true">/, "kept: the one selected mark, a second click lets go");
    assert.equal((d.match(/class="st-splitbar"/g) ?? []).length, 2, "the wall out against the wall kept, the timber saved against the timber that stays");
    assert.ok(d.includes("183 m interior wall out") && d.includes("222 m kept"), "the run's lengths (182.5 m of 404 m)");
    assert.ok(d.includes(`${Math.round(182.5 * STOREY_H * CLT_T)} m³ timber saved`) && d.includes("327 m³ in the walls that stay"));
    assert.deepEqual([...d.matchAll(/class="st-sharebar" data-id="(\w+)"/g)].map((m) => m[1]), ["s0", "s1"], "the share out per floor");
    assert.match(d, /<span class="st-perf-action"[^>]*><button type="button" class="st-icon-btn" data-size="sm" aria-label="How it is measured" title="How it is measured" aria-pressed="false">/);
    assert.ok(!d.includes('class="ms-info"'), "how it is measured stays behind the button");
    assert.ok(on.indexOf('data-result="structure"><button') > 0, "Structure above it is as it was: nothing above moves");
    // the utilisation kept instead: Material lets go
    setStructure({ util: true });
    assert.ok(!perf().includes('data-result="material" data-open'));
    setStructure({ util: false });
    // on the plan: the walls taken out in ui's clay, the walls kept in ink, interior walls only, each floor in its place
    const svg = renderToStaticMarkup(createElement("svg", null, materialDrawing(read as never, [0, 1], 30, (px) => px / 50)));
    assert.match(svg, /<path d="M 0 0 L 3 0 M 0 35 L 0 37.5" style="stroke:var\(--st-ink\)"[^>]*class="st-material-kept"/);
    assert.match(svg, /<path d="M 0 1 L 1 1 M 0 30 L 0 32.5" style="stroke:var\(--st-clay\)"[^>]*class="st-material-out"/);
    const legend = renderToStaticMarkup(createElement("div", null, materialLegend()));
    assert.match(legend, /class="sn-fr-legend" aria-label="Material legend"><b>Material<\/b><span class="st-kind-legend st-mlegend"><span><i data-mark="through"><\/i>taken out: less timber \(good\)<\/span><span><i data-mark="window"><\/i>kept: carries<\/span>/);
    assert.equal(MATERIAL_LEGEND.out, "taken out: less timber (good)", "the legend says in words which way is good");
    // the layer draws it only while Material is kept
    const view = { subdivision: "S3", detail: 1, model: { layouts: [{ floor: 1, units: [] }, { floor: 2, units: [] }], offset: 30, apartments: [], shown: {} }, u: (px: number) => px / 50, size: { w: 800, h: 600 }, toScreen: (q: { x: number; y: number }) => q };
    const drawn = () => renderToStaticMarkup(createElement("svg", null, (structureLayer.render!(view as never) as { svg?: unknown } | null)?.svg as never));
    assert.ok(drawn().includes("st-material-out") && drawn().includes('class="st-material st-on-neutral"'), "from the rooms' level on: on the neutral ground, in the ink that reads there");
    assert.ok(renderToStaticMarkup(createElement("svg", null, (structureLayer.render!({ ...view, detail: 0 } as never) as { svg?: unknown } | null)?.svg as never)).includes('<g class="st-material"'), "at the outline level there is no ground: the theme's own ink");
    setStructure({ material: false });
    assert.ok(!drawn().includes("st-material"));
  } finally {
    setStructure({ subdivision: null, read: null, util: false, range: null, material: false });
  }
  assert.match(MATERIAL_HOW, /^Walls checks which interior walls have to carry/);
  assert.ok(MATERIAL_HOW.includes("2.8 m high and 0.15 m thick") && !MATERIAL_HOW.includes("\u2014"));
  const pp = src("ui/PerfPanel.tsx");
  assert.match(pp, /onClick=\{storeys \? keepMaterial : undefined\}/);
  assert.match(pp, /if \(!matKept\) closeOverlay\(\);\s+setStructure\(\{ material: !matKept, util: false, range: null \}\);/, "one analysis kept at a time");
  assert.match(src("ui/MeasurePaint.tsx"), /\(st\.util \|\| st\.material\) && drawable\(st, view\.subdivision\) \? STRUCTURE_GROUND/, "on the neutral ground, as every analysis");
  assert.match(src("ui/DesignCanvas.tsx"), /legend=\{perfLegend\.length > 0 \? perfLegendEl : complyLegendEl \? complyLegendEl : materialShown\(structure, sid\) \? materialLegend\(\) : utilShown\(structure, sid\) \? utilLegend\(\) : frame \? frameLegendEl : null\}/, "its legend in the foot's one centred pill");
  assert.match(src("site/extension3d/Extension3D.tsx"), /const material = !!structure\.material && !structure\.util;/, "and in 3D");
});
