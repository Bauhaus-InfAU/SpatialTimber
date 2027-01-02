// The Performance panel never shows a number from an out-of-date step (IN82 part 3, H306; src/studio/perfKnown.ts,
// src/ui/PerfPanel.tsx): which steps are up to date (one chain), when Floor is out of date (the building changed after
// the subdivision in use was made), the building's rows, and the panel drawn for a project whose Floor is out of date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prepare } from "../src/building/model";
import type { BuildingVersion, SubdivisionRef } from "../src/studio/contract";
import { buildingRows, floorOutOfDate, knownFacts, upToDateOf } from "../src/studio/perfKnown";
import type { IndicatorFacts } from "../src/studio/perfPanel";
import { PerfPanel } from "../src/ui/PerfPanel";
import type { PerfPanelProps } from "../src/ui/PerfPanel";
import { seedBuilding } from "../src/ui/useBuilding";
import { LOAD } from "./fixtures/load";

test("up to date as one chain: a step out of date makes every later one out of date", () => {
  assert.deepEqual(upToDateOf(0, {}), { floor: false, apartments: false, walls: false });
  assert.deepEqual(upToDateOf(3, {}), { floor: true, apartments: true, walls: true });
  assert.deepEqual(upToDateOf(3, { apartments: true }), { floor: false, apartments: false, walls: false }, "Floor out of date: nothing after it");
  assert.deepEqual(upToDateOf(3, { interiors: true }), { floor: true, apartments: false, walls: false });
  assert.deepEqual(upToDateOf(3, { structure: true }), { floor: true, apartments: true, walls: false });
  assert.deepEqual(upToDateOf(1, {}), { floor: true, apartments: false, walls: false });
});

const V = (id: string, fixed: boolean): BuildingVersion => ({ id, from: null, building: null, fixed, subdivisions: [] });
const SUB: SubdivisionRef = { id: "S3", key: "k", apartments: 20, building: "B1" };

test("Floor is out of date when a version of the building not fixed yet lies beside the subdivision's", () => {
  assert.equal(floorOutOfDate([V("B1", true)], [SUB], "S3"), false, "the building as it was when S3 was made");
  assert.equal(floorOutOfDate([V("B1", true), V("B2", false)], [SUB], "S3"), true, "a new pick or an edit started B2");
  assert.equal(floorOutOfDate([V("B1", false)], [SUB], "S3"), false, "S3 lies on the version itself");
  assert.equal(floorOutOfDate([V("B1", true), V("B2", false)], [SUB], null), false, "no subdivision in use: nothing to be out of date");
  assert.equal(floorOutOfDate([V("B1", true), V("B2", false)], [SUB], "S3", "B1"), false, "back on S3 of B1 while the change B2 stays in the tree");
  assert.equal(floorOutOfDate([V("B1", true), V("B2", false)], [SUB], "S3", "B2"), true, "the building in use is B2");
});

test("the facts cut to the steps up to date", () => {
  const f: IndicatorFacts = { drawn: { "1r": 2 }, goal: [], check: { counted: 2, valid: 1, apartments: 2 }, structure: { stage: "outlines only", load: LOAD, p99: 0.5, wallM: 10, removedM: null, interiorM: null, current: true } };
  assert.deepEqual(knownFacts(f, { floor: true, apartments: false, walls: false }), { drawn: { "1r": 2 }, goal: [], check: null, structure: null });
  assert.equal(knownFacts(f, { floor: false, apartments: false, walls: false }).drawn, null);
});

test("the building's rows: roof, gross floor area of the storeys, area for apartments, apartments the mix gives, supports over 6.25 m apart", () => {
  const rows = buildingRows({ footprintArea: 364.2, floors: 3, netArea: 834.4, totalUnits: 13, supports: 8, overSpaced: 2, outline: true });
  assert.deepEqual(rows.map((r) => [r.name, r.value]), [
    ["Roof (footprint)", "364 m²"],
    ["Gross floor area, 3 storeys", "1,093 m²"],
    ["For apartments (less cores, corridor)", "≈ 834 m²"],
    ["Apartments the mix gives", "≈ 13"],
    ["Supports over 6.25 m apart", "2 of 8"],
  ]);
  assert.equal(buildingRows({ footprintArea: 0, floors: 1, netArea: 0, totalUnits: 0, supports: 0, overSpaced: 0, outline: false })[0].value, "-");
});

// the panel drawn for the building of R40: the old design had 20 apartments, a fit of 95 %, a structure of 16 % on average
const seed = seedBuilding();
const s = { building: seed, prepared: prepare(seed), overSpacedIds: new Set<string>(), options: [], scores: new Map(), browsing: null } as unknown as PerfPanelProps["s"];
const OLD: IndicatorFacts = {
  drawn: { "1r": 4, "2r": 6, "3r": 4, "4r": 4, "5r": 2 },
  goal: seed.types.map((t) => ({ name: t.name, share: t.share })),
  check: { counted: 20, valid: 19, apartments: 20 },
  structure: { stage: "after walls left out", load: LOAD, p99: 0.64, wallM: 778.8, removedM: 182.5, interiorM: 404, current: true },
};
const MARK = "MEASURES-OF-THE-DESIGN";
const panel = (up: PerfPanelProps["upToDate"], opened: string[] = ["general", "fit"]) =>
  renderToStaticMarkup(
    createElement(PerfPanel, { step: "building", facts: OLD, upToDate: up, s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: createElement("i", null, MARK), opened }),
  );

test("a project whose Floor is out of date: the panel shows no number of Floor, Apartments or Walls, names the step that brings each, and shows what the building tells", () => {
  const html = panel(upToDateOf(3, { apartments: floorOutOfDate([V("B1", true), V("B2", false)], [SUB], "S3") }));
  assert.ok(!html.includes("20 apartments drawn") && !html.includes('class="st-sharebar"'), "no apartments of the old subdivision");
  assert.ok(!/Program fit<\/span><span class="st-perf-num">\d/.test(html), "no program fit number");
  assert.match(html, /<div class="pk-card st-ar-perf-item" data-result="fit"[^>]*><button type="button" class="st-perf" data-look="row" data-waiting=""/, "the card waits");
  assert.ok(!html.includes("19 of 20"), "no interiors of the old design");
  assert.ok(!html.includes("used on average") && !html.includes("m³"), "no structure, no material");
  assert.ok(!html.includes(MARK), "no measures of the old design");
  assert.ok(html.includes("after Floor") && html.includes("after Apartments") && html.includes("after Walls"));
  // the seed: 40 x 13.75 m, 3 storeys
  const net = Math.round(s.prepared.mix.netArea);
  assert.ok(html.includes("Roof (footprint)") && html.includes("550 m²"), "the roof");
  assert.ok(html.includes("Gross floor area, 3 storeys") && html.includes("1,650 m²"), "roof x storeys");
  assert.ok(html.includes(`≈ ${String(net).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} m²`) && net > 0 && net < 1650, "the area for apartments, less cores and corridor");
  assert.ok(html.includes(`≈ ${s.prepared.mix.totalUnits}<`), "the apartments the mix gives");
  assert.ok(html.includes("Supports over 6.25 m apart") && html.includes("none placed"));
});

test("every step up to date: its numbers come back; Walls out of date hides only structure and material", () => {
  const all = panel(upToDateOf(3, {}));
  // Program fit opened: its types' rows (its long sentence stands behind the info button now)
  const ROWS = 'class="st-sharebar" data-id="1r"';
  assert.ok(all.includes(ROWS) && !all.includes("20 apartments drawn") && all.includes("used on average") && all.includes(MARK));
  const walls = panel(upToDateOf(3, { structure: true }));
  assert.ok(walls.includes(ROWS) && walls.includes(MARK));
  assert.ok(!walls.includes("used on average") && walls.includes("after Walls"));
});

test("Floor out of date: the step's own run (the fill, the structure run) is not shown either, its place says after Floor", () => {
  const RUN = "RUN-OF-THE-OLD-DESIGN";
  const props = (up: PerfPanelProps["upToDate"]): PerfPanelProps => ({ step: "structure", facts: OLD, upToDate: up, s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: null, run: createElement("i", null, RUN), runSummary: "16 % on average, nothing above the limit", opened: ["run"] });
  const out = renderToStaticMarkup(createElement(PerfPanel, props(upToDateOf(3, { apartments: true }))));
  assert.ok(!out.includes(RUN) && out.includes("after Floor: the building changed"));
  assert.ok(renderToStaticMarkup(createElement(PerfPanel, props(upToDateOf(3, {})))).includes(RUN));
  // folded, as the panel opens: the run's headline as the section's summary, its numbers behind the fold
  const folded = renderToStaticMarkup(createElement(PerfPanel, { ...props(upToDateOf(3, {})), opened: [] }));
  assert.ok(!folded.includes(RUN) && folded.includes("16 % on average, nothing above the limit"));
  assert.ok(renderToStaticMarkup(createElement(PerfPanel, { ...props(upToDateOf(3, { apartments: true })), opened: [] })).includes(">after Floor<"), "out of date: the summary says which step brings it");
});
