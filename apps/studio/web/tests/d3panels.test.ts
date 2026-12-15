// D3 round 2 (the architect's go 2026-12-13): the panels as the boards "Left panel: Design Brief" and "Right panel: Performance",
// the generator's steppers of "Step card and Run". The steps of the Building tab and their states (studio/stepStates.ts),
// the Mix tab on the package's MixEditor, the results' one line with the long text behind an icon, the measures' lead
// sentence and their selection by the rail (pointing previews, a click keeps, a second click clears).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import { renderToString, renderToStaticMarkup } from "react-dom/server";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { BuildingTab } from "../src/ui/BuildingTab";
import { MixTab, countsOf } from "../src/ui/MixTab";
import { stepLook, stepReady, STEP_NEEDS } from "../src/studio/stepStates";
import type { StepFacts } from "../src/studio/stepStates";
import { indicatorsOf, measureLook, measuresLead, MEASURES_HINT } from "../src/studio/perfPanel";
import { overlayLineNow, pickMeasure, pointMeasure, resetOverlayLine, secondLine, shownLine } from "../src/ui/usePerfOverlay";
import type { Layer } from "../src/site/chain";

function run(): Building {
  let last: Building | null = null;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined });
    useState(0);
    last = s;
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}
const tab = (s: Building, layer: Layer | null) =>
  renderToString(createElement(BuildingTab, { s, shown: null, buildings: [], changed: null, onFind: () => undefined, layer, onLayer: () => undefined, facts: { hasSubdivision: true, nextVersion: "B2" } }));
function section(html: string, l: Layer): string {
  const a = html.lastIndexOf("<section", html.indexOf(`data-layer="${l}"`));
  return html.slice(a, html.indexOf("</section>", a));
}

// ── the steps of the Building tab ──

const all: StepFacts = { site: true, contour: true, cores: 2, supports: 21 };
const none: StepFacts = { site: false, contour: false, cores: 0, supports: 0 };

test("step states: done when placed, not ready when what it needs is missing (the chain's own readiness), else open", () => {
  for (const l of ["outline", "cores", "supports"] as Layer[]) assert.equal(stepLook(l, all, null).state, "done", l);
  // nothing picked: each step needs the one before it
  assert.deepEqual((["outline", "cores", "supports"] as Layer[]).map((l) => stepLook(l, none, null).note), ["not ready · needs a building", "not ready · needs Outline", "not ready · needs Cores"]);
  assert.deepEqual(STEP_NEEDS, { outline: "a building", cores: "Outline", supports: "Cores" });
  // an outline but no core: the supports wait for the cores (placeChain places them once there is a core)
  const noCore: StepFacts = { site: true, contour: true, cores: 0, supports: 0 };
  assert.equal(stepLook("cores", noCore, null).state, "open", "the cores can be placed: an empty ring, no 'not ready'");
  assert.equal(stepLook("supports", noCore, null).state, "notReady");
  assert.equal(stepReady("outline", { ...none, contour: true }), true, "an outline drawn by hand needs no building");
  // a step placed stays done when what it needs went since (a core removed by hand leaves the supports)
  assert.equal(stepLook("supports", { ...all, cores: 0 }, null).state, "done");
  // its hand adjustments stand in the note while it is not edited
  assert.equal(stepLook("outline", all, null, "8 adjusted by hand").note, "8 adjusted by hand");
});

test("step states: the step edited on the plan says so, the others drop to half strength", () => {
  const c = stepLook("cores", all, "cores", "1 adjusted by hand");
  assert.deepEqual([c.editing, c.dim, c.note], [true, false, "editing on the plan"]);
  for (const l of ["outline", "supports"] as Layer[]) assert.deepEqual([stepLook(l, all, "cores").editing, stepLook(l, all, "cores").dim], [false, true], l);
  assert.equal(stepLook("outline", all, null).dim, false, "nothing edited: every step at full strength");
});

test("the Building tab: the steps under the mono heading, divided by a line; the edited one with Done and the rail, the others dimmed", () => {
  const s = run();
  const idle = tab(s, null);
  assert.match(idle, /<h3 class="st-sec"><span>Floor plan<\/span><\/h3>/);
  assert.equal((idle.match(/class="ly-div"/g) ?? []).length, 2, "a line between Outline, Cores and Supports");
  assert.ok(!idle.includes(">Done<"), "no Done while nothing is edited");
  assert.ok(!/class="ly-sec[^"]*dim/.test(idle), "nothing dimmed");
  const html = tab(s, "cores");
  assert.match(section(html, "cores"), /class="ly-sec sel"/);
  assert.match(section(html, "cores"), /editing on the plan<\/span><button type="button" class="st-btn st-btn--secondary st-btn--sm ly-done"[^>]*>Done<\/button>/);
  for (const o of ["outline", "supports"] as Layer[]) assert.match(section(html, o), /class="ly-sec[^"]* dim"/, `${o} at half strength`);
  // "Place from the settings" a link, not a button
  assert.ok(!/st-btn[^"]*"[^>]*>Place from the settings/.test(html));
  if (/Place from the settings/.test(html)) assert.match(html, /class="ly-link"[^>]*>Place from the settings/);
});

test("the Building tab: a step not ready has an empty ring, its title grey, 'not ready · needs', its values as –", () => {
  const s0 = run();
  const s = { ...s0, building: { ...s0.building, site: undefined, shapes: [], supportPoints: [] } } as unknown as Building;
  const html = tab(s, null);
  for (const [l, need] of [["outline", "a building"], ["cores", "Outline"], ["supports", "Cores"]] as [Layer, string][]) {
    const h = section(html, l);
    assert.match(h, /class="ly-sec off nr"/, `${l}: not ready`);
    assert.match(h, /<span class="ly-mark" aria-label="not ready"><\/span>/, `${l}: an empty ring`);
    assert.ok(h.includes(`not ready · needs ${need}`), `${l}: needs ${need}`);
    assert.ok(!/\d+\.\d\d m</.test(h), `${l}: no values`);
    assert.ok(h.includes(">–<"), `${l}: its values as –`);
  }
});

// ── the Mix tab on the package's editor ──

test("the Mix tab is the package's MixEditor, with the studio's colours, the engine's counts and the quiet note", () => {
  const s = run();
  const html = renderToStaticMarkup(createElement(MixTab, { s, shown: null, buildings: [], onChangeBuilding: () => undefined, drawn: { "1r": [33, 35] } }));
  assert.match(html, /class="st-mx"/, "ui's editor");
  assert.ok(!html.includes('class="mx-body"'), "the studio's own editor is gone");
  assert.equal((html.match(/class="st-mx-stp"/g) ?? []).length, 3, "storeys, apartments per core, corridor");
  assert.equal((html.match(/class="st-mx-type"/g) ?? []).length, s.building.types.length);
  assert.equal((html.match(/class="st-mx-dot"/g) ?? []).length, 3, "two drawn 1r and the legend's");
  assert.match(html, /the apartments drawn in Floor/);
  assert.ok(!html.includes("Different mix per floor"), "not offered: the engine gets it off (building/model.ts)");
  assert.ok(!html.includes("Add type"), "no Add type");
  const counts = countsOf(s.prepared.mix.perType);
  for (const r of s.prepared.mix.perType) assert.deepEqual(counts[r.type.id], { count: r.count, size: r.adjustedSize });
  // a version shown and locked: the note, quiet, with its icon
  const locked = { ...s, locked: true } as Building;
  const ln = renderToStaticMarkup(createElement(MixTab, { s: locked, shown: null, buildings: [], onChangeBuilding: () => undefined }));
  assert.match(ln, /<div class="st-mx-note" role="note"><span class="mx-note-t"><svg class="mx-info"/);
  assert.match(ln, /<fieldset class="st-mx-body" disabled="">/);
});

// ── Performance: the results and the measures ──

test("each result one value and one line; the long text kept for the info icon", () => {
  const all4 = indicatorsOf({ drawn: { "1r": 1, "2r": 1 }, goal: [{ name: "1r", share: 50 }, { name: "2r", share: 50 }], check: { counted: 2, valid: 1, apartments: 2 }, structure: { stage: "after walls left out", p99: 0.551, wallM: 809.4, removedM: 142.5, interiorM: 381, current: true } });
  assert.equal(all4[0].short, "2 apartments drawn, mix 100 % of the goal; 1 of 2 interiors meet the criteria");
  assert.equal(all4[1].short, "99 % of the slab below 0.55 of its capacity");
  assert.equal(all4[2].short, "cross-laminated timber, 809 m of wall");
  assert.match(all4[2].line, /the decks and the CO2 come with the take-off/, "the long text stays for the icon");
  const none4 = indicatorsOf({ drawn: null, goal: [], check: null, structure: null });
  assert.ok(none4.every((x) => x.short === "" && x.line.length > 0), "a result that waits: its text behind the icon only");
});

test("the measures' sentence: the count and the hint; one apartment by its name, never a sentence starting with ';'", () => {
  assert.equal(measuresLead({ one: false, status: "7/15 designed", scope: "Building", kept: null }), `7 of 15 designed. ${MEASURES_HINT}`);
  assert.equal(MEASURES_HINT, "Point at a measure to preview it on the plan, click to keep it.");
  assert.equal(measuresLead({ one: true, status: "", scope: "F1-03", kept: "Daylight" }), "F1-03 only. Daylight colours the plan; click it again to clear.");
  assert.equal(measuresLead({ one: true, status: "", scope: "Selection (F1-03)", kept: "Daylight" }), "F1-03 only. Daylight colours the plan; click it again to clear.", "the scope's label");
  assert.equal(measuresLead({ one: true, status: "measuring", scope: "F1-03", kept: null }), `F1-03 only, measuring. ${MEASURES_HINT}`);
  assert.equal(measuresLead({ one: true, status: "", scope: "", kept: null }), MEASURES_HINT);
  assert.equal(measuresLead({ one: false, status: "3/20 designed · measuring 2", scope: "Floor 1", kept: null }), `3 of 20 designed · measuring 2. ${MEASURES_HINT}`);
  for (const one of [true, false]) assert.ok(!measuresLead({ one, status: "", scope: "", kept: null }).startsWith(";"));
});

test("the rail: pointing gives a faint rail and dims nothing; a kept measure the full rail and the others at half, the one pointed at back to full", () => {
  assert.deepEqual(measureLook("daylight", { kept: null, pointed: "daylight" }), { rail: "faint", dim: false });
  assert.deepEqual(measureLook("furn", { kept: null, pointed: "daylight" }), { rail: null, dim: false });
  assert.deepEqual(measureLook("daylight", { kept: "daylight", pointed: null }), { rail: "full", dim: false });
  assert.deepEqual(measureLook("furn", { kept: "daylight", pointed: null }), { rail: null, dim: true });
  assert.deepEqual(measureLook("furn", { kept: "daylight", pointed: "furn" }), { rail: "faint", dim: false });
  assert.deepEqual(measureLook("daylight", { kept: "daylight", pointed: "daylight" }), { rail: "full", dim: false });
  assert.deepEqual(measureLook("hall", { kept: "daylight", second: "hall", pointed: null }), { rail: "full", dim: false }, "the second kept beside the first");
});

test("pointing at a measure previews it on the plan; a click keeps it, a second click clears; leaving brings the kept one back", () => {
  resetOverlayLine();
  pointMeasure("daylight-depth");
  assert.equal(shownLine(), "daylight-depth", "the preview on the plan");
  pointMeasure(null);
  assert.equal(shownLine(), null, "left: nothing shown");
  pickMeasure("daylight-depth");
  assert.equal(shownLine(), "daylight-depth", "kept");
  pointMeasure("hall-share");
  assert.equal(shownLine(), "hall-share", "pointing at another previews it in place of the kept one");
  assert.equal(overlayLineNow().pinned, "daylight-depth", "the kept one stays kept");
  pointMeasure(null);
  assert.equal(shownLine(), "daylight-depth", "leaving brings the kept one back");
  pickMeasure("daylight-depth");
  assert.equal(shownLine(), null, "a second click clears");
  pickMeasure("daylight-depth");
  pickMeasure("hall-share", true);
  assert.equal(secondLine(), "hall-share", "Shift and a click adds a second, as before");
  resetOverlayLine();
  assert.equal(overlayLineNow().pointed, null);
});
