// The outline's size check in 2D (2026-12-15, the board "The outline's size check in 2D"; src/building/outlineCheck.ts):
// the outline against the structure model's frame (at most 59.38 x 19.38 m, as the structure code counts it, checked on
// the table of cases the server's test checks against make_frame of encode.py), never a block: on the plan ui's caution
// drawing while the Outline layer is open, the Size row of the Building tab and the Structure row of the Performance
// panel in caution, the Outline section set as any other, Walls skipped with "outline too large" in a Run, storeys over
// 5 in caution; Floor skipped with its reason on an outline the apartment mix engine cannot take (neither a rectangle
// nor an L), and the engine's own warning as Floor's reason when it gives no floor plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF2 } from "../src/texts/brief2";
import { createElement, useState } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { LIMIT_WORDS, L_NEEDS_CORES, MAX_LONG, MAX_SHORT, MODEL, ONLY_RECT_OR_L, SIZE_ROW_WORDS, STRUCTURE_SKIPPED, engineReason, isLShape, isRectangle, mixDeclines, roundHalfEven, sizeCheck, sizeLines, skipsOf, storeysOver, tooLarge } from "../src/building/outlineCheck";
import { rasterFit, precheck } from "../src/site/precheck";
import { toolItems } from "../src/site/tools";
import { briefState } from "../src/studio/briefButton";
import { prepare } from "../src/building/model";
import { buildRankedCatalog } from "../src/building/her";
import { inputsFromExport } from "../src/building/io";
import { rankedOptions } from "../src/building/subdivision";
import type { BuildingInputs } from "../src/building/model";
import { seedBuilding, useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { LayerOverlay } from "../src/ui/LayerOverlay";
import { BuildingTab } from "../src/ui/BuildingTab";
import { MixTab } from "../src/ui/MixTab";
import { PerfPanel } from "../src/ui/PerfPanel";
import type { PerfPanelProps } from "../src/ui/PerfPanel";
import { indicatorsOf } from "../src/studio/perfPanel";
import { upToDateOf } from "../src/studio/perfKnown";
import { endedWords, runLine } from "../src/studio/steps";
import { DEFAULT_PIPELINE, planRun, runButton, stepStates } from "../src/studio/pipeline";
import type { PipeFacts } from "../src/studio/pipeline";
import { LOAD } from "./fixtures/load";

type Case = { name: string; contours: { points: { x: number; y: number }[] }[]; fits: boolean; longOver: boolean; shortOver: boolean };
const CASES: Case[] = JSON.parse(readFileSync(new URL("./fixtures/outline_cases.json", import.meta.url), "utf8")).cases;

// ── the rule ──

test("the size rule agrees with the structure code on every case of the shared table (the server checks the table against make_frame)", () => {
  assert.ok(CASES.length >= 15);
  for (const c of CASES) {
    const r = sizeCheck(c.contours.flatMap((x) => x.points))!;
    assert.deepEqual([r.fits, r.longOver, r.shortOver], [c.fits, c.longOver, c.shortOver], c.name);
    assert.equal(tooLarge(c.contours), !c.fits, c.name);
    // the selection check's measure (site/precheck.ts rasterFit) says the same
    assert.equal(rasterFit(c.contours.flatMap((x) => x.points))!.fits, c.fits, c.name);
  }
  assert.deepEqual([MAX_LONG, MAX_SHORT, MODEL.rows, MODEL.cols, MODEL.step, MODEL.storeys], [59.375, 19.375, 32, 96, 0.625, 5]);
  assert.equal(sizeCheck([]), null);
});

test("Python's rounding: a half to the even number", () => {
  assert.deepEqual([0.5, 1.5, 2.5, 94.5, 95.5, 31.5, 30.5, 2.4, 2.6].map(roundHalfEven), [0, 2, 2, 94, 96, 32, 30, 2, 3]);
});

test("the words: by how much, the limit, the Size row's sentence, the storeys", () => {
  const box = (w: number, h: number) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  assert.deepEqual(sizeLines(sizeCheck(box(64.375, 12.5))), ["64.38 m long: the structure model takes at most 59.38 m"]);
  assert.deepEqual(sizeLines(sizeCheck(box(12.5, 64.375))), ["64.38 m long: the structure model takes at most 59.38 m"], "either way round");
  assert.deepEqual(sizeLines(sizeCheck(box(40, 22.5))), ["22.50 m deep: the structure model takes at most 19.38 m"]);
  assert.deepEqual(sizeLines(sizeCheck(box(81.25, 51.875))), ["81.25 m long: the structure model takes at most 59.38 m", "51.88 m deep: the structure model takes at most 19.38 m"]);
  assert.deepEqual(sizeLines(sizeCheck(box(52.5, 12.5))), [], "it fits: nothing said");
  assert.equal(LIMIT_WORDS, "at most 59.38 x 19.38 m");
  assert.equal(SIZE_ROW_WORDS, "Too large for the structure model: at most 59.38 x 19.38 m. The structure will not be checked.");
  assert.equal(STRUCTURE_SKIPPED, "outline too large");
  assert.equal(storeysOver(5), null);
  assert.equal(storeysOver(8), "8 storeys: the structure model takes at most 5.");
});

test("a rectangle is the apartment mix engine's slab (its bounding box); corners on a straight edge do not count", () => {
  const r = { points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 12.5 }, { x: 0, y: 12.5 }] };
  const onEdge = { points: [{ x: 0, y: 0 }, { x: 15, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 12.5 }, { x: 0, y: 12.5 }] };
  const L = { points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 18.75 }, { x: 20, y: 18.75 }, { x: 20, y: 12.5 }, { x: 0, y: 12.5 }] };
  assert.equal(isRectangle([r]), true);
  assert.equal(isRectangle([onEdge]), true);
  assert.equal(isRectangle([L]), false);
  assert.equal(isRectangle([r, r]), false, "two contours are no slab");
  assert.equal(isRectangle([]), false);
  assert.deepEqual(skipsOf([r]), { floor: null, walls: null });
  assert.deepEqual(skipsOf([L]), { floor: null, walls: null }, "an L goes to the engine (two wings)");
  assert.equal(ONLY_RECT_OR_L, "only rectangular and L-shaped outlines for now");
  const big = { points: [{ x: 0, y: 0 }, { x: 64.375, y: 0 }, { x: 64.375, y: 12.5 }, { x: 0, y: 12.5 }] };
  assert.deepEqual(skipsOf([big]), { floor: null, walls: STRUCTURE_SKIPPED });
  assert.deepEqual(skipsOf([big], [], false), { floor: null, walls: null }, "the pre-check's switch off: version 53");
  assert.deepEqual(skipsOf([]), { floor: null, walls: null }, "no outline: Floor needs it (the brief says so), nothing skipped");
  // the one rule of what the engine declines: a rectangle or an L goes to it, nothing else
  assert.equal(mixDeclines([r]), null);
  assert.equal(mixDeclines([L], []), null);
  assert.equal(mixDeclines([]), null);
});

test("an L is the engine's own L (lCorner): six right-angled corners, one inner corner; anything else is skipped", () => {
  const ring = (...xy: number[]) => ({ points: Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] })) });
  const L = ring(0, 0, 30, 0, 30, 18.75, 20, 18.75, 20, 12.5, 0, 12.5);
  const Lcw = ring(0, 12.5, 20, 12.5, 20, 18.75, 30, 18.75, 30, 0, 0, 0);
  const LonEdge = ring(0, 0, 15, 0, 30, 0, 30, 18.75, 20, 18.75, 20, 12.5, 0, 12.5);
  const U = ring(0, 0, 30, 0, 30, 15, 22.5, 15, 22.5, 6.25, 7.5, 6.25, 7.5, 15, 0, 15);
  const T = ring(0, 0, 30, 0, 30, 10, 20, 10, 20, 25, 10, 25, 10, 10, 0, 10);
  const Z = ring(0, 0, 20, 0, 20, 10, 30, 10, 30, 20, 10, 20, 10, 10, 0, 10);
  const chamfer = ring(0, 0, 30, 0, 30, 10, 25, 15, 0, 15);
  const slanted = ring(0, 0, 30, 0, 30, 18.75, 20, 18.75, 18, 12.5, 0, 12.5);
  // a cut mansard's roof outline: 12 corners, stepped
  const mansard = ring(0, 0, 40, 0, 40, 2.5, 41.25, 2.5, 41.25, 10, 40, 10, 40, 12.5, 0, 12.5, 0, 10, -1.25, 10, -1.25, 2.5, 0, 2.5);
  for (const [name, c] of Object.entries({ L, Lcw, LonEdge })) {
    assert.equal(isLShape([c]), true, name);
    assert.equal(mixDeclines([c]), null, name);
  }
  for (const [name, c] of Object.entries({ U, T, Z, chamfer, slanted, mansard })) {
    assert.equal(isLShape([c]), false, name);
    assert.equal(mixDeclines([c]), ONLY_RECT_OR_L, name);
    assert.deepEqual(skipsOf([c]).floor, ONLY_RECT_OR_L, name);
  }
  assert.equal(mixDeclines([L, L]), ONLY_RECT_OR_L, "two contours: neither a rectangle nor an L");
});

test("no floor plan from the engine: its own reason is Floor's reason, never an empty plan", () => {
  const why = "An L-shaped floor needs a core in each leg, each wholly inside its leg.";
  assert.equal(engineReason({ freeform: [why], strips: [why, "Floor 2: no layout for this option."] }), why, "once, the per-floor lines left out");
  assert.equal(engineReason({ freeform: [why], strips: ["Fragments plans bars only; an L-shaped floor is planned by Apartments-first."] }), why, "the bar engine's note on an L is no reason");
  assert.equal(engineReason({ freeform: [], strips: [] }), null);
  assert.equal(engineReason(null), null);
  const gen = readFileSync(new URL("../src/ui/useBuilding.ts", import.meta.url), "utf8");
  assert.match(gen, /const why = opts\.length \? null : engineReason\(msg\.snapshot\.warnings\);/);
  // the words are the text table's (texts/brief2.ts) since the page's German
  assert.match(gen, /words: opts\.length \? textsIn\(BRIEF2\)\.optionsCount\(opts\.length\) : why \?\? textsIn\(BRIEF2\)\.noSubdivision/);
  assert.equal(textsIn(BRIEF2, "en").optionsCount(7), "7 options");
  assert.equal(textsIn(BRIEF2, "en").noSubdivision, "the generator found no subdivision for this brief");
});

test("the engine itself on an L with one core against the seam: since the pin 15b671a it serves both legs and plans the floor", () => {
  const ref = new URL("../../../../engines/apartment-mix/reference/inputs/bar-25x12.json", import.meta.url);
  const b = inputsFromExport(JSON.parse(readFileSync(ref, "utf8")), { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 });
  const L = [{ x: -12.5, y: -6.25 }, { x: 12.5, y: -6.25 }, { x: 12.5, y: 18.75 }, { x: 0, y: 18.75 }, { x: 0, y: 6.25 }, { x: -12.5, y: 6.25 }];
  const lb = { ...b, shapes: b.shapes.map((s) => (s.kind === "contour" ? { ...s, points: L } : s)) };
  const p = prepare(lb);
  assert.equal(p.activeCores.length, 1);
  assert.equal(mixDeclines(p.contours, p.activeCores), null, "the engine's own wingsOf takes it: the core serves both legs");
  const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
  assert.ok(rankedOptions(cat).length > 0, "floor plans");
  assert.doesNotMatch(engineReason(cat.warnings) ?? "", /L-shaped floor needs/, "no decline of the L");
});

// ── a building of a given size ──

const sized = (w: number, h: number): BuildingInputs => {
  const b = seedBuilding();
  const pts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  return { ...b, shapes: [{ id: "c1", kind: "contour", name: "Contour 1", points: pts }, ...b.shapes.filter((s) => s.kind !== "contour")] };
};

test("nothing is blocked: an outline too large is set in the brief as any other", () => {
  const b = sized(81.25, 51.875);
  const items = toolItems(b, prepare(b));
  const o = items.find((i) => i.id === "outline")!;
  assert.equal(o.done, true);
  assert.equal(o.refused, undefined);
  assert.match(o.value, /^81\.25 x 51\.88 m/);
  assert.ok(!briefState(items, true).missing.includes("outline"));
});

// ── the plan ──

function fakeBuilding(b: BuildingInputs): Building {
  return { building: b, prepared: prepare(b), transform: { centerX: 30, centerY: 10, metresAcross: 100 }, locked: false, overSpacedIds: new Set<string>(), onDeleteSupport: () => undefined, deleteShape: () => undefined } as unknown as Building;
}
const overlay = (b: BuildingInputs, layer: "outline" | "cores" | null) =>
  renderToStaticMarkup(createElement(LayerOverlay, { s: fakeBuilding(b), layer, onOpen: () => undefined, onClose: () => undefined, off: false, say: () => undefined }));

test("the plan: the Outline layer open, an outline too large is drawn by ui in caution (hatch beyond the frame, the frame, the line), the handles ui's in caution", () => {
  const html = overlay(sized(64.375, 12.5), "outline");
  assert.match(html, /class="st-plan-toolarge"/, "ui's PlanTooLarge");
  assert.match(html, /class="st-plan-toolarge-over"/, "the part beyond the frame hatched");
  assert.match(html, /class="st-plan-toolarge-frame"[^>]*width="59\.375"[^>]*height="19\.375"/, "the frame at the outline's corner, long side along the outline's");
  assert.match(html, /class="st-plan-toolarge-text"[^>]*>64\.38 m long: the structure model takes at most 59\.38 m</, "the line by how much");
  assert.match(html, /class="st-plan-handles" data-tone="caution"><circle class="st-plan-handle"/, "ui's handles in caution, round as the Apartment Mix's");
  assert.match(html, /<rect[^>]*class="ly-corner"/, "the studio's squares stay the hit areas");
  // the order: over the dashed outline (ly-floor), under the handles
  assert.ok(html.indexOf("ly-floor") < html.indexOf("st-plan-toolarge") && html.indexOf("st-plan-toolarge") < html.indexOf("ly-grab-edge"));
});

test("the plan: an outline that fits, or another layer open, or the switch off: nothing in caution, the handles as ever", () => {
  for (const html of [overlay(sized(52.5, 12.5), "outline"), overlay(sized(64.375, 12.5), "cores"), overlay(sized(64.375, 12.5), null)]) {
    assert.ok(!html.includes("st-plan-toolarge") && !html.includes("data-tone=\"caution\""));
  }
  // the handles are ui's whatever the size: a round handle on every corner of the outline and of a core, the studio's
  // squares their unpainted hit areas (2026-12-16)
  const fits = overlay(sized(52.5, 12.5), "outline");
  assert.match(fits, /<rect[^>]*class="ly-corner"/);
  assert.equal((fits.match(/<circle class="st-plan-handle"/g) ?? []).length, (fits.match(/class="ly-corner"/g) ?? []).length, "one ui handle per corner");
  const cores = overlay(sized(52.5, 12.5), "cores");
  assert.ok((cores.match(/<circle class="st-plan-handle"/g) ?? []).length >= 4 && !cores.includes("ly-corner-hit"));
  const css = readFileSync(new URL("../src/styles/layers.css", import.meta.url), "utf8");
  assert.match(css, /\.ly-corner \{ fill: transparent; stroke: none; pointer-events: all; cursor: move; \}/, "no paint of the studio's own on a handle");
  assert.doesNotMatch(css, /\.ly-grab-edge:hover/, "an edge's hover is ui's side handle, not a tint of the studio's");
  precheck.on = false;
  try {
    assert.ok(!overlay(sized(64.375, 12.5), "outline").includes("st-plan-toolarge"));
  } finally {
    precheck.on = true;
  }
  // both ways round: dragged deeper than 19.38 m
  assert.match(overlay(sized(40, 22.5), "outline"), />22\.50 m deep: the structure model takes at most 19\.38 m</);
});

// ── the Building tab's Size row ──

function realBuilding(b: BuildingInputs): Building {
  let last: Building | null = null;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined });
    useState(0);
    last = s;
    return null;
  }
  renderToString(createElement(Probe));
  const s = last as unknown as Building;
  return { ...s, building: { ...s.building, shapes: b.shapes }, prepared: prepare({ ...s.building, shapes: b.shapes }) } as Building;
}
function outlineSection(html: string): string {
  const a = html.indexOf('data-layer="outline"');
  return html.slice(a, html.indexOf("</section>", a));
}
const tab = (s: Building, layer: "outline" | null = "outline") => renderToString(createElement(BuildingTab, { s, onFind: () => undefined, layer, onLayer: () => undefined, facts: { hasSubdivision: false, nextVersion: null } }));

test("the Building tab: the Size row in caution with the sentence while the outline is too large; as ever when it fits", () => {
  const big = outlineSection(tab(realBuilding(sized(64.375, 12.5))));
  assert.match(big, /<span class="st-ly-val ly-val caution">64\.37⁵ × 12\.50 m<\/span>/);
  assert.match(outlineSection(tab(realBuilding(sized(64.375, 12.5)), null)), /<span class="st-ly-tag">64\.37⁵ × 12\.50 m · too large<\/span>/, "folded: the summary says so");
  assert.ok(big.includes(`<p class="st-ly-note ly-note ly-caution" role="status">${SIZE_ROW_WORDS}</p>`));
  const fits = outlineSection(tab(realBuilding(sized(52.5, 12.5))));
  assert.match(fits, /<span class="st-ly-val ly-val">52\.50 × 12\.50 m<\/span>/);
  assert.ok(!fits.includes("caution"));
  const whole = tab(realBuilding(sized(64.375, 12.5)));
  assert.ok(!whole.includes("Nothing runs on it") && !whole.includes('role="alert"'), "no refusal in the tab");
});

// ── the Performance panel's Structure row ──

test("the Performance panel: Structure reads 'outline too large' in caution, before and after a run", () => {
  const facts = { drawn: null, goal: [], check: null, structure: null };
  const st = indicatorsOf({ ...facts, tooLarge: true }).find((x) => x.key === "structure")!;
  assert.deepEqual([st.value, st.caution, st.empty], ["outline too large", true, false]);
  const after = indicatorsOf({ ...facts, structure: { stage: "after walls left out", load: LOAD, p99: 0.64, wallM: 10, removedM: null, interiorM: null, current: false }, tooLarge: true }).find((x) => x.key === "structure")!;
  assert.equal(after.value, "outline too large", "an older run's number never stands for a building too large");
  assert.equal(indicatorsOf(facts).find((x) => x.key === "structure")!.value, "after Walls", "fits: as ever");
  const panel = (b: BuildingInputs) => {
    const s = { building: b, prepared: prepare(b), overSpacedIds: new Set<string>(), options: [], scores: new Map(), browsing: null } as unknown as PerfPanelProps["s"];
    return renderToStaticMarkup(createElement(PerfPanel, { step: "building", facts, upToDate: upToDateOf(0, {}), s, shown: null, subdivisions: [], current: null, choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: null }));
  };
  assert.match(panel(sized(64.375, 12.5)), /<div class="pk-card st-ar-perf-item caution" data-result="structure">.*?<span class="st-perf-name">Structure<\/span><span class="st-perf-num" data-words="">outline too large<\/span>/);
  assert.match(panel(sized(52.5, 12.5)), /<div class="pk-card st-ar-perf-item" data-result="structure">.*?<span class="st-perf-name">Structure<\/span>.*?<span class="st-perf-compare">after Walls<\/span>/);
});

// ── the storeys ──

test("the Mix tab: storeys over 5 said in caution, not in the editor's clay warning", () => {
  const s0 = realBuilding(sized(52.5, 12.5));
  const s = { ...s0, building: { ...s0.building, program: { ...s0.building.program, floors: 8 } } } as Building;
  const html = renderToStaticMarkup(createElement(MixTab, { s }));
  assert.ok(html.includes('<p class="mx-caution" role="status">8 storeys: the structure model takes at most 5.</p>'));
  assert.ok(!/st-alert--warning[^<]*8 storeys/.test(html));
  const ok = renderToStaticMarkup(createElement(MixTab, { s: s0 }));
  assert.ok(!ok.includes("mx-caution"));
});

// ── the run ──

const PF: PipeFacts = {
  subdivision: "S1", needs: null, buildingChange: null, floorByRun: true, firstNow: null, inUseKey: null, kept: 0, apartments: 12, withDesign: 12,
  filled: true, outlinesMoved: false, takenOut: [], locked: [], empty: [], structureRun: false, structureCurrent: false, interiorsChanged: [],
  supportsChanged: false, criteria: null, settings: DEFAULT_PIPELINE, made: {},
};

test("a Run: Walls skipped with 'outline too large' (done, not failed), the step bar says so and Run has nothing left to do", () => {
  const st = stepStates({ ...PF, skip: { walls: STRUCTURE_SKIPPED } }, {}, null, null);
  const w = st.find((x) => x.id === "walls")!;
  assert.deepEqual([w.state, w.line, w.skipped], ["done", "skipped: outline too large", "outline too large"]);
  assert.deepEqual(planRun(st), []);
  assert.equal(runButton(st, "end", null, null).kind, "idle");
  // without the skip Walls is to be made
  assert.deepEqual(planRun(stepStates(PF, {}, null, null)), ["walls"]);
  // before Apartments is made, a Run plans Walls and skips it at its turn
  assert.deepEqual(planRun(stepStates({ ...PF, withDesign: 0, filled: false, skip: { walls: STRUCTURE_SKIPPED } }, {}, null, null)), ["apartments", "walls"]);
  const e = { step: "structure" as const, ok: true, skipped: true, words: STRUCTURE_SKIPPED };
  assert.equal(endedWords(e), "Walls skipped: outline too large");
  assert.equal(runLine({ steps: ["interiors", "structure"], arrive: "structure", at: 1 }, [{ step: "interiors", ok: true, words: "12 of 12 placed" }, e], null, false), "To Walls. done Apartments: 12 of 12 placed · Walls skipped: outline too large");
});

test("a Run on an outline that is not a rectangle: Floor skipped with its reason, nothing after it runs, never failed", () => {
  const st = stepStates({ ...PF, subdivision: null, apartments: 0, withDesign: 0, filled: false, skip: { floor: ONLY_RECT_OR_L } }, {}, null, null);
  assert.deepEqual(st.map((x) => [x.id, x.state, x.line]), [
    ["floor", "done", `skipped: ${ONLY_RECT_OR_L}`],
    ["apartments", "done", "skipped: no floor plan"],
    ["walls", "done", "skipped: no floor plan"],
  ]);
  assert.deepEqual(planRun(st), []);
  assert.equal(endedWords({ step: "apartments", ok: true, skipped: true, halt: true, words: ONLY_RECT_OR_L }), `Floor skipped: ${ONLY_RECT_OR_L}`);
  // the page's Run: Floor checks the skip before it generates; Walls before it starts a run, and takes the server's skip
  const src = readFileSync(new URL("../src/ui/useRun.ts", import.meta.url), "utf8");
  assert.match(src, /if \(n0\.skip\?\.floor\) return \{ step: s, ok: true, skipped: true, halt: true, words: n0\.skip\.floor \};\n[^\n]*\n\s*if \(opts\?\.floorKept\)|if \(n0\.skip\?\.floor\) return \{ step: s, ok: true, skipped: true, halt: true, words: n0\.skip\.floor \};/);
  assert.ok(src.indexOf("n0.skip?.floor") < src.indexOf("D.generate()"), "Floor is skipped before the generator is asked");
  assert.match(src, /if \(!st\.run && st\.skipped\) return \{ step: s, ok: true, skipped: true, words: st\.skipped \};/);
  assert.match(src, /if \(!e\.ok \|\| e\.halt\) break;/);
  const gen = readFileSync(new URL("../src/ui/useBuilding.ts", import.meta.url), "utf8");
  assert.ok(gen.indexOf("const declined = mixDeclines(prepared.contours, prepared.activeCores);") < gen.indexOf("new Worker("), "a Generate on its own never asks the engine either");
});


test("an L whose cores stand all in one leg, none against the seam, is skipped before the run; a corner core or a core in the other leg lets it run", () => {
  // the project lead's case of 2026-12-15 on the served studio: a bar 39.375 x 12.5 and a leg 10.625 wide down to 19.375
  const L = { points: [{ x: 0, y: 0 }, { x: 39.375, y: 0 }, { x: 39.375, y: 19.375 }, { x: 28.75, y: 19.375 }, { x: 28.75, y: 12.5 }, { x: 0, y: 12.5 }] };
  const box = (x0: number, y0: number, x1: number, y1: number) => ({ points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
  const atKnee = box(23.75, 6.25, 28.75, 12.5), inBar = box(10, 6.25, 15, 12.5);
  // since the pin 15b671a a core against the seam serves both legs: his case runs, with or without the bar's core
  assert.equal(mixDeclines([L], [atKnee, inBar]), null, "the corner core serves the leg");
  assert.equal(mixDeclines([L], [atKnee]), null, "the corner core alone serves both");
  assert.equal(skipsOf([L], [atKnee, inBar]).floor, null);
  // a core in the bar away from the seam still leaves the leg without one
  assert.equal(mixDeclines([L], [inBar]), L_NEEDS_CORES);
  assert.equal(skipsOf([L], [inBar]).floor, L_NEEDS_CORES);
  assert.equal(mixDeclines([L], [box(28.75, 6.25, 33.75, 12.5), inBar]), null, "one core wholly inside the right leg");
  assert.equal(mixDeclines([L], []), null, "no cores: the studio's own blocker speaks");
});
