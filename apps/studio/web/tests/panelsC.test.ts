// The panels in one language (2026-12-15, the board "Design Studio panels: one canvas", proposal C): the Design Brief is
// one column of four folding sections and no tabs (Building, Programme, Criteria, Strategies), the Performance panel
// three (Building, Apartments, The run); goals and the measures file stand with the measures on the right; every part is
// ui's. The components render in react-dom/server; what a click opens is asked for with `opened`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { BRIEF_OPEN, BRIEF_SECTIONS, DesignBrief } from "../src/ui/DesignBrief";
import { BriefFile, fileSummary, fileTouched } from "../src/ui/BriefPanel";
import { layerSummary } from "../src/ui/BuildingTab";
import { programmeSummary } from "../src/ui/MixTab";
import { PerfPanel, UTIL_SCALE, buildingSummary, fitRows } from "../src/ui/PerfPanel";
import type { PerfPanelProps } from "../src/ui/PerfPanel";
import { goalMeasure, goalsByMeasure } from "../src/studio/goals";
import { OptionsPanel, orderWords } from "../src/ui/OptionsPanel";
import { indicatorsOf } from "../src/studio/perfPanel";
import type { IndicatorFacts } from "../src/studio/perfPanel";
import { runHeadline } from "../src/studio/steps";
import { upToDateOf } from "../src/studio/perfKnown";
import { prepare } from "../src/building/model";
import type { BriefCtl } from "../src/ui/useBrief";
import type { DesignFile, Item } from "../src/brief/model";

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
  assert.ok(!cores.includes("Place from the settings") || /disabled=""[^>]*>Place from the settings/.test(cores));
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
const FACTS: IndicatorFacts = { drawn: { "1r": 4, "2r": 6, "3r": 4, "4r": 4, "5r": 2 }, goal: seed.types.map((t) => ({ name: t.name, share: t.share })), check: { counted: 20, valid: 19, apartments: 20 }, structure: { stage: "after walls left out", p99: 0.64, wallM: 778.8, removedM: 182.5, interiorM: 404, current: true } };
const perf = (over: Partial<PerfPanelProps> = {}) =>
  renderToStaticMarkup(createElement(PerfPanel, { step: "structure", facts: FACTS, upToDate: upToDateOf(3, {}), s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: createElement("section", { "data-measures": "" }, "MEASURES"), furnishable: { filled: 18, of: 20 }, run: createElement("i", null, "RUN"), runSummary: "load below 64 % in 99 of 100", ...over } as PerfPanelProps));

test("the Performance panel: Building, the measures, The run; the run folded with its headline", () => {
  const html = perf();
  assert.match(html, /^<div class="sn-perf"><section class="st-sec-fold" data-open=""><h3 class="st-sec"><button type="button" class="st-sec-btn" aria-expanded="true">.*?<span>Building<\/span><span class="tag" title="variant S3">variant S3<\/span>/);
  assert.ok(html.indexOf("MEASURES") > html.indexOf("Architectural quality") && html.indexOf("MEASURES") < html.indexOf("The run"), "the measures between the building and the run");
  assert.match(html, /<button type="button" class="st-sec-btn" aria-expanded="false">.*?<span>The run<\/span><span class="st-sec-sum">load below 64 % in 99 of 100<\/span>/);
  assert.ok(!html.includes("RUN<"), "folded: the run's numbers wait");
  assert.ok(perf({ opened: ["run"] }).includes("<i>RUN</i>"));
});

test("the Building section: Areas as a fold row, then the results as ui's cards in their order; Architectural quality waits", () => {
  const html = perf();
  assert.match(html, /<span class="st-row-title">Areas<\/span><span class="st-row-sum">1,650 m² gross · ≈ \d+ apts<\/span>/);
  assert.ok(!html.includes("Roof (footprint)"), "folded");
  assert.ok(perf({ opened: ["areas"] }).includes("Roof (footprint)"));
  assert.deepEqual([...html.matchAll(/data-result="(\w+)"/g)].map((m) => m[1]), ["fit", "furnishable", "structure", "material", "quality"]);
  assert.equal((html.match(/class="st-perf" data-look="row"/g) ?? []).length, 5, "ui's PerformanceCard, the row look");
  assert.ok(!/class="(ind|pk-table|pk-info)\b/.test(html), "none of the old rows");
  assert.match(html, /<span class="st-perf-name">Furnishable<\/span><span class="st-perf-num">18 of 20<\/span>/);
  assert.match(html, /data-result="quality"><button type="button" class="st-perf" data-look="row" data-waiting=""[^>]*>.*?<span class="st-perf-compare">to come<\/span>/);
  // Structure: lower is better, the bar and the ink tick of the limit on one scale
  assert.match(html, /data-result="structure">.*?<span class="st-perf-meter">.*?<i class="st-perf-limit" style="left:[\d.]+%"><\/i>/);
  assert.ok(Math.abs(UTIL_SCALE - 1.05) < 1e-9);
});

test("Program fit opens into the shares per type; Furnishable into the split of the apartments", () => {
  const closed = perf();
  assert.ok(!closed.includes("pk-detail"), "nothing open at first");
  assert.match(closed, /data-result="fit">.*?<span class="st-perf-name">Program fit<\/span><span class="st-perf-num">\d+ %<\/span>/);
  const fit = perf({ opened: ["fit"] });
  const d = fit.slice(fit.indexOf('<div class="pk-detail">'), fit.indexOf('data-result="furnishable"'));
  assert.ok(d.includes("20 apartments drawn") && d.includes("19 of 20 interiors meet the criteria"), "the long line");
  assert.equal((d.match(/class="st-share-row"|class="st-shares-row"|data-share-row/g) ?? []).length || (d.match(/>[1-5]r</g) ?? []).length, 5, "one bar per type");
  const rows = fitRows({ "1r": 1, "2r": 3 }, [{ name: "1r", share: 50 }, { name: "2r", share: 30 }, { name: "3r", share: 20 }], (n) => `c-${n}`);
  assert.deepEqual(rows.map((r) => [r.id, Math.round(r.share), Math.round(r.target ?? -1), r.count, r.colour]), [["1r", 25, 50, 1, "c-1r"], ["2r", 75, 30, 3, "c-2r"], ["3r", 0, 20, 0, "c-3r"]]);
  const fur = perf({ opened: ["furnishable"] });
  assert.match(fur, /data-result="furnishable" data-open="">.*?<div class="pk-detail"><p>The apartments of the design in use that have an interior from the archive\.<\/p>/);
});

test("the folded Building section says its results; a result that waits is left out", () => {
  const ind = indicatorsOf(FACTS);
  assert.equal(buildingSummary(ind, { filled: 18, of: 20 }), `fit ${ind[0].value} · 18 of 20 · ${ind[1].value}`);
  assert.equal(buildingSummary(indicatorsOf({ drawn: null, goal: [], check: null, structure: null }), null), "");
  assert.equal(buildingSummary(indicatorsOf({ ...FACTS, tooLarge: true }), null), `fit ${ind[0].value}`, "an outline too large gives no structure number");
});

test("before Apartments: the Apartments section names the measures, each waiting; Furnishable waits with them", () => {
  const html = perf({ upToDate: upToDateOf(3, { apartments: true }), measures: null });
  assert.ok(!html.includes("MEASURES"));
  assert.match(html, /<span>Apartments<\/span>/);
  assert.ok((html.match(/<span class="st-perf-compare">after Apartments<\/span>/g) ?? []).length >= 5);
  assert.match(html, /data-result="furnishable"><button type="button" class="st-perf" data-look="row" data-waiting=""/);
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
  assert.match(np, /title=\{view\.one \? `Apartment \$\{[^}]+\}` : "Apartments"\}|`Apartment \$\{/, "one apartment selected: the section takes its name");
  assert.match(np, /meter=\{<MeasureStrip r=\{r\} c=\{c\} \/>\}/, "the studio's strip as the card's bar, itself untouched");
  // a file with one group lists its entries directly, with the measure as each goal's tag
  const g = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "goals", touched: new Set<string>(), tagOf: (it) => (it.id === "dark" ? "Daylight" : null) }));
  assert.equal((g.match(/data-entry="/g) ?? []).length, 3);
  assert.ok(!g.includes(">A good layout<"), "no group row over a single group");
  assert.match(g, /data-entry="dark".*?<span class="st-row-sum">Daylight<\/span>/);
  const m = renderToStaticMarkup(createElement(BriefFile, { b: ctl, file: "measures", touched: new Set<string>() }));
  assert.deepEqual([...m.matchAll(/<span class="st-row-title">([^<]+)<\/span><span class="st-row-sum">([^<]*)<\/span>/g)].map((x) => [x[1], x[2]]), [["Basic measures", "1 of 1 on"], ["Quality measures", "1 of 1 on"]]);
});

// ── the frame, the Options, what is gone ──

test("the frame: ui's side panel look on the studio's own state; the run button stays in the step bar", () => {
  const sp = src("ui/SidePanel.tsx");
  for (const c of ["st-side", "st-side-head", "st-side-title", "st-side-fold", "st-side-body st-scroll", "st-side-grip", "st-side-strip"]) assert.ok(sp.includes(c), c);
  assert.match(sp, /TODO\(ui\)/, "what ui lacks for AppShell to take over is said in the file");
  assert.ok(src("ui/PipelineBar.tsx").includes("sb-run") || /Run/.test(src("ui/PipelineBar.tsx")), "the step bar keeps its Run block");
});

test("the Options list: ui's ranked table and tags, the previewed row with the one selected mark, no colour of its own", () => {
  const op = src("ui/OptionsPanel.tsx");
  assert.match(op, /<RankTable\b/);
  assert.ok(!/<table className="rk"/.test(op), "the copied table is gone");
  assert.match(op, /data-selected=\{i === at \? "" : undefined\}/);
  const css = src("styles/options.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), "no hex in the Options sheet");
  assert.match(css, /\.sn-optlist li\[data-selected\] \{ box-shadow: inset 3px 0 0 var\(--st-clay\); \}/);
  assert.ok(!/li\.prev|tr\.prev|--sn-tint/.test(css), "no clay border, no wash on the previewed row");
  assert.equal(orderWords("ranked"), "best first");
  assert.equal(orderWords("failed"), "in the generator's order (the ranking failed)");
  const row = { id: "G1-1", label: "G1-1", line: "option 1 of 2", tags: [] as string[], index: 0, score: undefined, subdivision: null, inUse: false, at: null };
  const html = renderToStaticMarkup(createElement(OptionsPanel, { subject: { kind: "floor" }, open: true, onOpen: () => undefined, onClose: () => undefined, width: 400, floor: { generated: [row, { ...row, id: "G1-2", label: "G1-2", index: 1, inUse: true, tags: ["in use"] }], project: [], history: [], options: [], ranking: "ranked", solving: false, tree: null }, apt: null, onPreview: () => undefined, onUse: () => undefined } as never));
  assert.match(html, /<div class="bd st-scroll">/, "the thin scrollbar");
  assert.match(html, /<table class="st-rank-table">/);
  assert.deepEqual([...html.matchAll(/<th[^>]*><button[^>]*>([^<]+)<\/button><\/th>/g)].map((m) => m[1]), ["all", "furn.", "shape", "struct."]);
  assert.match(html, /<tr data-use="" data-pick=""[^>]*>.*?<span class="st-rank-use">in use<\/span>/);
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
  assert.match(tab, /<Icon name="layers" \/>\s*Set in 3D/);
  assert.match(tab, /<Icon name="swap" \/>\s*Pick another building/);
  assert.match(src("ui/BriefPanel.tsx"), /<Icon name="plus" \/>\s*\{`Add a \$\{one\}`\}/);
  for (const f of ["ui/BuildingTab.tsx", "ui/BriefPanel.tsx", "ui/CheckBadge.tsx"]) {
    const code = src(f);
    for (const m of code.matchAll(/className="(st-btn[^"]*st-btn--(?:secondary|ghost)[^"]*)"/g)) assert.match(m[1], /st-btn--sm/, `${f}: ${m[1]}`);
  }
});
