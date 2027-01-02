// Options (the project lead, 2026-12-16; src/studio/options.ts, src/ui/OptionsPanel.tsx): Options follows the selection
// (nothing selected: the floor plans; an apartment: its interiors), the rows of each section with their tags and
// measures, sorting by a measure, the apartment's history where every step is an option, the panel (the second on the
// right: sections stacked, plan rows or the table, cards; folded at first; Apply at its foot) and the rule of the
// panels (opening one right panel folds the other unless the Design Brief is folded).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { OptionRef } from "../src/building/subdivision";
import type { OptionScore } from "../src/building/ranking";
import type { AptDesigns, DesignRow, SelectionItem, SubdivisionRef } from "../src/studio/contract";
import { APT_SECTIONS, aptHistory, aptMeasures, aptRows, floorMeasures, generatedRows, lineageOf, optionChips, optionCount, sortApt, sortFloor, subjectOf, treeFloorRows } from "../src/studio/options";
import type { FloorRow } from "../src/studio/options";
import { keepPanelOpen, openOf, panelOpenStored, panelWidth, panelsAfter, panelsAtStart } from "../src/studio/panelFrame";
import { buildContext, removeChip } from "../src/studio/context";
import { readFileSync } from "node:fs";
import type { Tree, TreeNode } from "../src/studio/tree";
import { DensitySwitch, OptionsPanel } from "../src/ui/OptionsPanel";
import type { OptionsPanelProps } from "../src/ui/OptionsPanel";

const sel = (apartment: string, room: string | null = null): SelectionItem => ({ apartment, room: room ? ({ key: room } as unknown as SelectionItem["room"]) : null, design: null });

test("Options follows the selection: nothing selected lists the floor plans, one apartment (or a room of it) its interiors; several apartments, or a plan without interiors, the floor plans", () => {
  assert.deepEqual(subjectOf([], true), { kind: "floor" });
  assert.deepEqual(subjectOf([sel("F1-04")], true), { kind: "apartment", apartment: "F1-04" });
  assert.deepEqual(subjectOf([sel("F1-04", "b")], true), { kind: "apartment", apartment: "F1-04" });
  assert.deepEqual(subjectOf([sel("F1-04"), sel("F1-05")], true), { kind: "floor" });
  assert.deepEqual(subjectOf([sel("F1-04")], false), { kind: "floor" }, "the floor plan alone shows no interiors to choose");
  // the count on the folded strip: the generated floor plans (else those used before), an apartment's interiors once each
  assert.equal(optionCount({ kind: "floor" }, { generated: new Array(125).fill(0), history: [1, 2] }, null), 125);
  assert.equal(optionCount({ kind: "floor" }, { generated: [], history: [1, 2] }, null), 2);
  assert.equal(optionCount({ kind: "apartment", apartment: "F1-04" }, { generated: [], history: [] }, { archive: [{ id: "a" }, { id: "b" }], project: [{ id: "b" }, { id: "c" }] }), 3);
  assert.equal(optionCount({ kind: "apartment", apartment: "F1-04" }, { generated: [], history: [] }, null), 0);
});

const opt = (key: string): OptionRef => ({ key, combo: 0, rank: 0, score: 1, selection: { combo: 0, floors: [] } as unknown as OptionRef["selection"] });
const sub = (id: string, key: string, accepted = 0, building = "B1", from: string | null = null): SubdivisionRef => ({ id, key, apartments: 20, accepted, building, from });

test("Generated: the options in the order of the last Generate, tagged in use (the subdivision in use was made of it) and filled before (a subdivision of it on this building has interiors)", () => {
  const options = [opt("G4-4"), opt("G4-8"), opt("G3-2"), opt("G1-1")];
  const scores = new Map<string, OptionScore>([["G4-8", { total: 0.9 } as OptionScore]]);
  const subs = [sub("S1", "G4-8", 18), sub("S3", "G4-4", 20), sub("S9", "G3-2", 5, "B2")];
  const rows = generatedRows(options, scores, subs, "B1", "S3");
  assert.deepEqual(rows.map((r) => [r.id, r.tags, r.subdivision, r.inUse]), [
    ["G4-4", ["in use"], "S3", true],
    ["G4-8", ["filled before"], "S1", false],
    ["G3-2", [], null, false],
    ["G1-1", [], null, false],
  ]);
  assert.equal(rows[1].score?.total, 0.9);
  assert.deepEqual(rows.map((r) => r.index), [0, 1, 2, 3]);
});

test("Generated after a switch of Same plan on every floor: the options of one kind (keys R) are never tagged by a floor plan taken from the other (keys G), though both number their options alike", () => {
  const subs = [sub("S1", "G1-1", 18), sub("S3", "G1-2", 20)];
  const same = generatedRows([opt("R1-1"), opt("R1-2")], new Map(), subs, "B1", "S3");
  assert.deepEqual(same.map((r) => [r.id, r.tags, r.subdivision, r.inUse]), [["R1-1", [], null, false], ["R1-2", [], null, false]]);
  // and the other way round; a floor plan of the kind shown is tagged as before
  const free = generatedRows([opt("G1-1"), opt("G1-2")], new Map(), [sub("S4", "R1-1", 12), sub("S5", "G1-2", 0)], "B1", "S5");
  assert.deepEqual(free.map((r) => [r.id, r.tags, r.subdivision, r.inUse]), [["G1-1", [], null, false], ["G1-2", ["in use"], "S5", true]]);
});

const node = (n: Partial<TreeNode> & { id: string; kind: TreeNode["kind"] }): TreeNode => ({ step: 2, parent: null, auto: n.id, name: n.id, named: false, in_use: false, ...n });
const T: Tree = {
  current: "I8",
  path: ["B1", "S3", "S4", "I5", "I8"],
  brief: null,
  nodes: [
    node({ id: "B1", kind: "building", step: 1, in_use: true }),
    node({ id: "S1", kind: "subdivision", building: "B1", at: "2026-12-01T20:59:03", by: { kind: "generate" }, numbers: { designed: 18, apartments: 20, key: "G4-8" } }),
    node({ id: "S3", kind: "subdivision", building: "B1", at: "2026-12-01T21:06:20", by: { kind: "generate" }, in_use: true, numbers: { designed: 20, apartments: 20, key: "G4-4" } }),
    node({ id: "S4", kind: "subdivision", building: "B1", at: "2026-12-03T11:58:52", by: { kind: "walls" }, in_use: true, numbers: { designed: 20, apartments: 20, key: "G4-4~1" } }),
    node({ id: "S7", kind: "subdivision", building: "B2", at: "2026-12-04T10:00:00", by: { kind: "generate" } }),
    node({ id: "I3", kind: "interiors", subdivision: "S3", at: "2026-12-01T21:07:11", by: { kind: "fill", ref: "F1" }, designs: { "F1-04": "J3/F1-04/A" } }),
    node({ id: "I4", kind: "interiors", subdivision: "S3", at: "2026-12-03T11:56:58", by: { kind: "fill", ref: "F2" }, designs: { "F1-04": "J3/F1-04/A" } }),
    node({ id: "I5", kind: "interiors", subdivision: "S4", at: "2026-12-03T11:56:59", by: { kind: "carried", from: "S3" }, designs: { "F1-04": "J3/F1-04/A" } }),
    node({ id: "I6", kind: "interiors", subdivision: "S4", at: "2026-12-03T11:58:58", by: { kind: "accept", job_kind: "edit" }, designs: { "F1-04": "J5/F1-04/A" } }),
    node({ id: "I8", kind: "interiors", subdivision: "S4", at: "2026-12-03T12:59:06", by: { kind: "fill", ref: "F1" }, designs: { "F1-04": "J7/F1-04/A" }, in_use: true }),
    node({ id: "I9", kind: "interiors", subdivision: "S1", at: "2026-12-04T09:00:00", by: { kind: "fill", ref: "F1" }, designs: { "F1-04": "J1/F1-04/A" } }),
  ],
};

test("This project and History of the floor plans: the subdivisions on the building in use; This project those not generated (the architect's edits, an agent's walls), History all, newest first; in use only the one in use", () => {
  const r = treeFloorRows(T, "B1", "S4");
  assert.deepEqual(r.project.map((x) => [x.id, x.tags]), [["S4", ["in use"]]]);
  assert.deepEqual(r.history.map((x) => [x.id, x.tags]), [["S4", ["in use"]], ["S3", ["filled before"]], ["S1", ["filled before"]]], "S3 is on the way to S4 but not in use");
  assert.match(r.project[0].line, /^agent: walls moved · G4-4~1 · 20 of 20 with an interior$/);
  assert.deepEqual(treeFloorRows(null, "B1", "S4"), { project: [], history: [] });
});

const row = (id: string, extra: Partial<DesignRow> = {}): DesignRow => ({ id, job: id.split("/")[0], letter: "A", variant: `${id.split("/")[0]}-A`, accepted: false, ...extra });
const D: AptDesigns = {
  accepted: "J7/F1-04/A",
  drawing: { placed: true } as unknown as AptDesigns["drawing"],
  proposals: [{ id: "J3/F1-04/A", job: "J3", drawing: { placed: true } as never }, { id: "J5/F1-04/A", job: "J5", drawing: { placed: true } as never }, { id: "J8/F1-04/A", job: "J8", drawing: null }],
  designs: [
    row("J7/F1-04/A", { accepted: true, kind: "archive", furniture_score: 100, source: { kind: "project", fit: "shape", subdivision: "S1" } }),
    row("J3/F1-04/A", { kind: "archive", furniture_score: 97, source: { kind: "archive", fit: "shape", mirrored: true }, accepted_before: [{ at: "2026-12-01T21:07:10" }] }),
    row("J5/F1-04/A", { kind: "edit", furniture_score: 88 }),
    row("J8/F1-04/A", { kind: "design", agent: { name: "Designer" } as DesignRow["agent"], fits: false, why: "drawn for another outline" }),
  ],
};

test("an apartment's Archive and This project: the fills' interiors (archive or reused, mirrors marked) and the edits and proposals, in use first; one that cannot be drawn says why", () => {
  const a = aptRows(D, "archive");
  assert.deepEqual(a.map((x) => [x.id, x.tags, x.drawable]), [["J7/F1-04/A", ["in use"], true], ["J3/F1-04/A", ["used before", "mirrored"], true]]);
  assert.match(a[1].line, /^own shape · archive · /);
  const p = aptRows(D, "project");
  assert.deepEqual(p.map((x) => [x.id, x.drawable, x.why]), [["J5/F1-04/A", true, null], ["J8/F1-04/A", false, "drawn for another outline"]]);
  assert.match(p[0].line, /your edit/);
  assert.deepEqual(aptRows(undefined, "archive"), []);
});

test("the three options of one fill: plan A in use and plans B and C of the same job beside it, each named by its variant and with true words for where it comes from (the archive as drawn, stretched, the Layout Generator, this project); each can be picked but the one in use", () => {
  const title = "Fill the apartments (F3)";
  const opt = (k: string, extra: Partial<DesignRow>): DesignRow => ({ ...row(`J9/F1-04/${k}`, { kind: "archive", title, ...extra }), letter: k, variant: `J9-${k}` });
  const d: AptDesigns = {
    accepted: "J9/F1-04/A",
    drawing: { placed: true } as unknown as AptDesigns["drawing"],
    proposals: ["A", "B", "C"].map((k) => ({ id: `J9/F1-04/${k}`, job: "J9", drawing: { placed: true } as never })),
    designs: [
      opt("A", { accepted: true, furniture_score: 96, source: { kind: "archive", fit: "outline" } }),
      opt("B", { furniture_score: 99, source: { kind: "stretched", fit: "stretched" } }),
      opt("C", { furniture_score: 98, source: { kind: "project", fit: "shape", subdivision: "S1" } }),
    ],
  };
  const a = aptRows(d, "archive");
  assert.deepEqual(a.map((x) => [x.label, x.tags, x.inUse, x.drawable]), [["J9-A", ["in use"], true, true], ["J9-B", [], false, true], ["J9-C", [], false, true]], "the one in use first, then by furnishability");
  assert.deepEqual(a.map((x) => x.line), [`similar shape · archive · ${title}`, `stretched · archive · ${title}`, `own shape · this project, S1 · ${title}`]);
  assert.deepEqual(aptRows(d, "project"), []);
  assert.equal(optionCount({ kind: "apartment", apartment: "F1-04" }, { generated: [], history: [] }, { archive: a, project: [] }), 3);
  // a layout of the Layout Generator is never called an archive interior of a similar shape
  const g = aptRows({ ...d, designs: [opt("A", { accepted: true, source: { kind: "generated", fit: "generated" } as DesignRow["source"] })] }, "generated");
  assert.equal(g[0].line, `generated · Layout Generator · ${title}`);
});

test("the layouts of the Layout Generator have their own heading, Generated, between Archive and This project: their rows are no longer the Archive's, the heading shows only while there is one, and the count on the folded strip stays each design once", () => {
  assert.deepEqual(APT_SECTIONS.map((s) => [s.id, s.name]), [["archive", "Archive"], ["generated", "Generated"], ["project", "This project"], ["history", "History"]]);
  const title = "Fill the apartments (F4)";
  const gen = { kind: "generated", fit: "generated" } as DesignRow["source"];
  const d: AptDesigns = {
    ...D,
    proposals: [...D.proposals!, { id: "J9/F1-04/A", job: "J9", drawing: { placed: true } as never }, { id: "J9/F1-04/B", job: "J9", drawing: { placed: true } as never }],
    designs: [
      ...D.designs!,
      { ...row("J9/F1-04/A", { kind: "archive", title, furniture_score: 90, source: gen }), variant: "J9-A" },
      { ...row("J9/F1-04/B", { kind: "archive", title, furniture_score: 95, source: gen }), variant: "J9-B" },
    ],
  };
  const a = aptRows(d, "archive"), g = aptRows(d, "generated"), p = aptRows(d, "project");
  assert.deepEqual(a.map((x) => x.id), ["J7/F1-04/A", "J3/F1-04/A"], "the Archive without the generated layouts");
  assert.deepEqual(g.map((x) => [x.id, x.line]), [["J9/F1-04/B", `generated · Layout Generator · ${title}`], ["J9/F1-04/A", `generated · Layout Generator · ${title}`]], "by furnishability");
  assert.deepEqual(p.map((x) => x.id), ["J5/F1-04/A", "J8/F1-04/A"]);
  assert.equal(a.length + g.length + p.length, d.designs!.length, "every design in one section, none in two");
  assert.equal(optionCount({ kind: "apartment", apartment: "F1-04" }, { generated: [], history: [] }, { archive: a, generated: g, project: p }), 6);
  assert.equal(optionCount({ kind: "apartment", apartment: "F1-04" }, { generated: [], history: [] }, { archive: a, project: p }), 4);
  // a generated layout in use is the first of its section
  const used = aptRows({ ...d, accepted: "J9/F1-04/A", designs: d.designs!.map((r) => ({ ...r, accepted: r.id === "J9/F1-04/A" })) }, "generated");
  assert.deepEqual(used.map((x) => [x.id, x.inUse]), [["J9/F1-04/A", true], ["J9/F1-04/B", false]]);
  // the panel: the heading with its count between Archive and This project, its tiles in the same grid
  const apt = { archive: a, generated: g, project: p, history: [], line: "1r · 38.9 m²", fillNote: null };
  const html = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt })));
  assert.deepEqual(heads(html), [["Archive", true, "2"], ["Generated", true, "2"], ["This project", true, "2"]]);
  assert.equal([...html.matchAll(/<div class="st-ar-cards sn-opttiles">/g)].length, 3);
  assert.equal([...html.matchAll(/<span class="sn-opttile"/g)].length, 6);
  assert.ok(html.indexOf("J3-A") < html.indexOf("J9-B") && html.indexOf("J9-A") < html.indexOf("J5-A"), "the generated tiles between the Archive's and This project's");
  // no generated layout: no heading (not an empty one), with or without the list given
  for (const none of [{ ...apt, generated: [] }, { archive: a, project: p, history: [], line: "", fillNote: null }]) {
    const h = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt: none })));
    assert.deepEqual(heads(h), [["Archive", true, "2"], ["This project", true, "2"]]);
    assert.ok(!/Generated/.test(h));
  }
  // only generated layouts: Archive and This project say none as before, Generated lists them
  const only = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt: { ...apt, archive: [], project: [] } })));
  assert.deepEqual(heads(only), [["Archive", false, "none"], ["Generated", true, "2"], ["This project", false, "none"]]);
  // the page gives the panel and the preview the generated rows
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /generated: aptRows\(d, "generated"\),/);
  assert.match(app, /\.\.\.aptOpts\.archive, \.\.\.aptOpts\.generated, \.\.\.aptOpts\.project, \.\.\.aptOpts\.history/);
});

test("an apartment's History: a timeline newest on top over the subdivision in use and those it came from, one step per change of its design, the top one Now; every older step an option", () => {
  const h = aptHistory(T, D, "F1-04", ["S4", "S3"]);
  assert.deepEqual(h.map((x) => [x.label, x.id, x.now ?? false]), [["Now", "J7/F1-04/A", true], ["J5/F1-04/A", "J5/F1-04/A", false], ["J3/F1-04/A", "J3/F1-04/A", false]], "the fill F2 and the carry left the design as it was: no step; S1 is not on the way");
  assert.match(h[0].line, /^fill F1 · /);
  assert.match(h[1].line, /^your edit · /);
  assert.ok(h[1].drawable && h[2].drawable, "older steps can be previewed and used");
  assert.deepEqual(lineageOf([sub("S3", "G4-4"), sub("S4", "G4-4~1", 20, "B1", "S3")], "S4"), ["S4", "S3"]);
  assert.deepEqual(lineageOf([{ id: "S1", from: "S1" }], "S1"), ["S1"], "a loop ends");
});

const score = (total: number, yes: number, shape: number, structure: number | null): OptionScore =>
  ({ index: 0, her: { combo: 0, rank: 0, score: 1 }, apartments: 21, furnishable: { available: true, share: yes / 21, yes, maybe: 0, none: 21 - yes, apartments: 21, not_yes: [] }, shape: { value: shape, parts: { compact: 1, corners: 1, facade: 1, depth: 1 }, weakest: null }, structure: structure === null ? { state: "pending", value: null, queue: 1 } : { state: "done", value: structure }, total, rank: 0 }) as unknown as OptionScore;
const frow = (id: string, index: number, sc?: OptionScore, extra: Partial<FloorRow> = {}): FloorRow => ({ id, label: id, line: "", tags: [], index, score: sc, subdivision: null, inUse: false, at: null, ...extra });

test("a floor plan's measures and the sort: the rank's total and its three parts as the server scored them (a structure score still to come has no value), a plan of the project's as recorded when it was taken; sorting puts the highest first and those without a value last, the ranked order stays under 'all'", () => {
  const rows = [frow("G1-1", 0, score(0.67, 7, 0.92, 0.67)), frow("G1-2", 1, score(0.66, 5, 0.93, null)), frow("G1-3", 2, score(0.66, 4, 0.9, 0.75)), frow("G1-4", 3)];
  assert.deepEqual(floorMeasures(rows[0]).map((m) => [m.key, m.label, m.value === null ? null : Math.round(m.value * 100), m.text]), [["rank", "all", 67, "0.67"], ["furnishable", "furn.", 33, "7/21"], ["shape", "shape", 92, "92"], ["structure", "struct.", 67, "67"]]);
  assert.equal(floorMeasures(rows[1])[3].value, null, "pending: no value");
  assert.deepEqual(floorMeasures(rows[3]), [], "not scored: no measures");
  assert.deepEqual(sortFloor(rows, "rank").map((r) => r.id), ["G1-1", "G1-2", "G1-3", "G1-4"]);
  assert.deepEqual(sortFloor(rows, "structure").map((r) => r.id), ["G1-3", "G1-1", "G1-2", "G1-4"]);
  assert.deepEqual(sortFloor(rows, "shape").map((r) => r.id), ["G1-2", "G1-1", "G1-3", "G1-4"]);
  assert.deepEqual(sortFloor(rows, "furnishable").map((r) => r.id), ["G1-1", "G1-2", "G1-3", "G1-4"]);
  // a plan of the project's: the scores recorded when it was taken, and how many apartments are filled
  const rec = treeFloorRows({ ...T, nodes: T.nodes.map((n) => (n.id === "S3" ? { ...n, recorded: { scores: { furnishable: 0.5, shape: 0.92, structure: 0.7, total: 0.66, rank: 1, of: 27 } } } : n)) }, "B1", "S4").history;
  assert.deepEqual(floorMeasures(rec[1]).map((m) => [m.key, m.text]), [["rank", "0.66"], ["furnishable", "50"], ["shape", "92"], ["structure", "70"]]);
  assert.deepEqual(rec[0].filled, { designed: 20, apartments: 20 });
  assert.deepEqual(floorMeasures(rec[0]), [], "S4 has no record");
});

test("an interior's measures and the sort: furnishability, daylight (1 less the dark share) and efficiency (1 less the hall's share) as the design was stored, none invented; the design in use stays first, a history keeps its order", () => {
  const d: AptDesigns = { ...D, designs: [
    row("J7/F1-04/A", { accepted: true, kind: "archive", furniture_score: 80, dark_share: 0.25, hall_share: 0.1, unmet: [] }),
    row("J3/F1-04/A", { kind: "archive", furniture_score: 97, dark_share: 0, hall_share: 0.2 }),
    row("J5/F1-04/A", { kind: "archive", furniture_score: 88, hall_share: 0.05 }),
  ] };
  const a = aptRows(d, "archive");
  assert.deepEqual(a.map((x) => x.id), ["J7/F1-04/A", "J3/F1-04/A", "J5/F1-04/A"]);
  assert.deepEqual(aptMeasures(a[0]).map((m) => [m.key, m.value, m.text]), [["furnishability", 0.8, "80 / 100"], ["daylight", 0.75, "75 % daylit"], ["efficiency", 0.9, "90 % rooms"]]);
  assert.equal(a[0].unmet, 0);
  assert.equal(a[1].unmet, null, "never checked");
  assert.deepEqual(aptMeasures(a[2]).map((m) => [m.value, m.text])[1], [null, "-"], "not measured: no value, no number");
  assert.deepEqual(sortApt(a, "efficiency").map((x) => x.id), ["J7/F1-04/A", "J5/F1-04/A", "J3/F1-04/A"], "in use first, then the highest");
  assert.deepEqual(sortApt(a, "daylight").map((x) => x.id), ["J7/F1-04/A", "J3/F1-04/A", "J5/F1-04/A"]);
  const h = aptHistory(T, D, "F1-04", ["S4", "S3"]);
  assert.deepEqual(sortApt(h, "furnishability", true).map((x) => x.id), h.map((x) => x.id));
});

test("the rule of the panels: opening one right panel folds the other; with the Design Brief folded both may be open; opening the brief with both open folds the Options; folding opens nothing; the Options are folded on a first visit", () => {
  const all = { brief: true, options: false, performance: true };
  assert.deepEqual(panelsAfter(all, "options", true), { brief: true, options: true, performance: false }, "Options opened: the Performance folds");
  assert.deepEqual(panelsAfter({ brief: true, options: true, performance: false }, "performance", true), { brief: true, options: false, performance: true }, "and the other way round");
  assert.deepEqual(panelsAfter({ brief: false, options: false, performance: true }, "options", true), { brief: false, options: true, performance: true }, "the brief folded: both right panels open");
  assert.deepEqual(panelsAfter({ brief: false, options: true, performance: true }, "brief", true), { brief: true, options: false, performance: true });
  assert.deepEqual(panelsAfter({ brief: true, options: true, performance: false }, "options", false), { brief: true, options: false, performance: false }, "folding the Options does not open the Performance");
  assert.deepEqual(panelsAfter({ brief: true, options: true, performance: false }, "brief", false), { brief: false, options: true, performance: false });
  assert.deepEqual(panelsAtStart({ brief: true, options: true, performance: true }), { brief: true, options: false, performance: true });
  assert.deepEqual(panelsAtStart({ brief: false, options: true, performance: true }), { brief: false, options: true, performance: true });
  assert.deepEqual([openOf(null, false), openOf("{not json", false), openOf(JSON.stringify({ open: true, width: 340 }), false), openOf(JSON.stringify({ open: false, width: 340 }), false)], [false, false, true, false], "folded until the architect opened it");
  assert.equal(panelWidth("right2", 2560), 340);
  // a panel the rule folded is kept folded where ui keeps the panels (its own form), the width kept stays
  const kept = new Map<string, string>([["spatialtimber.studio.panel.right", JSON.stringify({ open: true, width: 420, base: 360 })]]);
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
  try {
    keepPanelOpen("right", false, 360);
    assert.deepEqual(JSON.parse(kept.get("spatialtimber.studio.panel.right")!), { open: false, width: 420, base: 360 });
    assert.equal(panelOpenStored("right"), false);
    keepPanelOpen("right2", true, 340);
    assert.deepEqual(JSON.parse(kept.get("spatialtimber.studio.panel.right2")!), { open: true, width: 340, base: 340 });
    assert.equal(panelOpenStored("right2", false), true);
  } finally {
    if (had) Object.defineProperty(globalThis, "localStorage", had);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /panelsAtStart\(\{ brief: panelOpenStored\("left"\), options: panelOpenStored\("right2", false\), performance: panelOpenStored\("right"\) \}\)/);
  assert.match(app, /<SidePanel app=\{PANEL_APP\} side="right" slot="right2" title=\{tOpt\.panel\} defaultOpen=\{false\} width=\{panelW\.options\} open=\{panels\.options\} onOpen=\{\(open\) => setPanels\(\(x\) => panelsAfter\(x, "options", open\)\)\}/);
  assert.ok(app.indexOf('slot="right2"') < app.indexOf("title={tPerf.panel}"), "the Options stand left of the Performance");
  assert.ok(!/setPanels\(\(x\) => panelsAfter\(x, "options", true\)\)/.test(app) && !/options: true/.test(app), "the page never opens the Options by itself (not after a Generate either)");
});

const noop = () => undefined;
const THUMBS = { catalog: null, options: [], tree: T, shapes: [{ kind: "contour", points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 10 }, { x: 0, y: 10 }] }, { kind: "core", points: [{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 5, y: 6 }] }], floor: 0 };
const props = (extra: Partial<OptionsPanelProps> = {}): OptionsPanelProps => ({
  subject: { kind: "floor" },
  floor: { generated: [], project: [], history: treeFloorRows(T, "B1", "S4").history, ranking: "none", solving: false, tree: T, thumbs: THUMBS },
  apt: null,
  density: "rows",
  picked: null,
  onPick: noop,
  onHover: noop,
  onApply: noop,
  ...extra,
});
const GEN = [frow("G1-1", 0, score(0.67, 7, 0.92, 0.67), { inUse: true, tags: ["in use"] }), frow("G1-2", 1, score(0.66, 5, 0.93, null)), frow("G1-3", 2, score(0.66, 4, 0.9, 0.75), { tags: ["filled before"], subdivision: "S1" })];
const heads = (html: string) => [...html.matchAll(/<button type="button" class="st-sec-btn" aria-expanded="(true|false)">.*?<span>([^<]+)<\/span>(?:<span class="(?:tag|st-sec-sum)"[^>]*>([^<]*)<\/span>)?/g)].map((m) => [m[2], m[1] === "true", m[3] ?? null]);

test("the floor plans in the panel: Generated, This project and History stacked in one scroll (no tabs), an empty section folded and saying none; plan rows with the rank, the small plan, the name and the measure bars, the row in use tagged and the picked row the one selected; no Use in a row", () => {
  const html = renderToStaticMarkup(createElement(OptionsPanel, props({ floor: { ...props().floor, generated: GEN, ranking: "ranked" }, picked: { kind: "option", index: 1, id: "G1-2", label: "floor plan G1-2", subdivision: null, row: "generated:G1-2" } })));
  assert.deepEqual(heads(html), [["Generated", true, "3"], ["This project", false, "none"], ["History", true, "3"]]);
  assert.ok(!/role="tab"/.test(html), "no tabs");
  assert.match(html, /<b>Floor plans<\/b>/);
  assert.match(html, /3 floor plans, best first/);
  assert.match(html, /<div class="st-rank-sortrow sn-optsort"><span>Sort by<\/span><div class="st-seg"><button type="button" class="active"[^>]*>all<\/button><button[^>]*>furn\.<\/button><button[^>]*>shape<\/button><button[^>]*>struct\.<\/button>/);
  const rows = [...html.matchAll(/<button type="button" class="st-row st-prow"([^>]*)>(.*?)<\/button>/g)];
  assert.equal(rows.length, 6, "three generated and three used before, each a plan row of ui");
  assert.match(rows[0][1], /data-in-use=""/);
  assert.match(rows[0][2], /<span class="st-prow-n">1<\/span>.*<svg class="sn-optthumb" width="128"[^>]*aria-label="Floor plan G1-1, floor 1">.*<span class="sn-optkey">G1-1<\/span><span class="st-prow-use">in use<\/span>/);
  assert.match(rows[1][1], /data-selected="" aria-pressed="true"/, "the picked row carries the one selected mark");
  assert.equal([...html.matchAll(/data-selected=""/g)].length, 1);
  assert.match(rows[2][2], /<span class="sn-optkey">G1-3<\/span><span title="[^"]*">filled<\/span>/);
  assert.equal([...rows[0][2].matchAll(/class="st-blocks"/g)].length, 4, "four measure bars: all, furn., shape, struct");
  assert.match(rows[0][2], /0\.67.*7\/21.*92.*67/);
  // a plan used before: its small plan from the tree, the bar of its filled apartments
  assert.match(rows[3][2], /<span class="sn-optkey">S4<\/span><span class="st-prow-use">in use<\/span>/);
  assert.match(rows[4][2], /filled.*20\/20/);
  assert.ok(!/>Use<|Use this/.test(html), "nothing in the list applies");
  const src = readFileSync(new URL("../src/ui/OptionsPanel.tsx", import.meta.url), "utf8");
  assert.ok(!/sn-optbtn|sn-optpan|PreviewBanner|role="tab"/.test(src), "the panel over the canvas, its button, its tabs and its banner are gone");
});

test("the table density: the Apartment Mix's table in Generated (the focus look, the ramp by the value, Sort by, a small plan as the lead), the other sections stay plan rows", () => {
  const html = renderToStaticMarkup(createElement(OptionsPanel, props({ density: "table", floor: { ...props().floor, generated: GEN, ranking: "ranked" }, picked: { kind: "option", index: 2, id: "G1-3", label: "floor plan G1-3", subdivision: "S1", row: "generated:G1-3" } })));
  assert.match(html, /<div class="st-rank" data-look="focus"><div class="st-rank-sortrow">/);
  assert.equal([...html.matchAll(/class="st-rank-sortrow/g)].length, 1, "one Sort by: the table's");
  assert.deepEqual([...html.matchAll(/<th[^>]*><button[^>]*>([^<]+)<\/button><\/th>/g)].map((m) => m[1]), ["all ↓", "furn.", "shape", "struct."]);
  assert.match(html, /<th class="lead">plan<\/th>/);
  const trs = [...html.matchAll(/<tr([^>]*)>(.*?)<\/tr>/g)].slice(1);
  assert.equal(trs.length, 3);
  assert.match(trs[0][2], /<svg class="sn-optthumb" width="62".*<\/svg><\/span><span class="st-rank-badge">.*?in use<\/span><\/span><\/td>/, "the row in use has ui's badge");
  assert.equal([...trs[0][2].matchAll(/in use/g)].length, 1, "and says it once");
  assert.match(trs[2][1], /data-on=""/, "the picked row");
  assert.match(html, /Deep orange is the highest of this list, pale the lowest\./);
  assert.equal([...html.matchAll(/class="st-row st-prow"/g)].length, 3, "History stays plan rows");
});

test("one apartment selected: Archive and This project as the Archive's tiles in its grid (ui's PlanTile: the plan, the name, the furnishability), under each grid the measures of one tile as numbers and where it is from; History as compact rows; the one in use tagged, one that cannot be drawn faded with its reason, the picked one selected", () => {
  const d: AptDesigns = { ...D, designs: D.designs!.map((r) => (r.id === "J3/F1-04/A" ? { ...r, dark_share: 0.2, hall_share: 0.1, unmet: [] } : r)) };
  const apt = { archive: aptRows(d, "archive"), project: aptRows(d, "project"), history: aptHistory(T, d, "F1-04", ["S4", "S3"]), line: "1r · 38.9 m²", fillNote: "The fill found 4 complying for this shape." };
  const html = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt, picked: { kind: "design", apartment: "F1-04", id: "J3/F1-04/A", label: "F1-04, J3-A", row: "archive:J3/F1-04/A#1" } })));
  assert.match(html, /<b>Apartment F1-04<\/b><span>1r · 38\.9 m² · its interiors\./);
  assert.match(html, /The fill found 4 complying for this shape\./);
  assert.deepEqual(heads(html), [["Archive", true, "2"], ["This project", true, "2"], ["History", true, "3"]]);
  assert.ok(!/role="tab"/.test(html), "no tabs: all three at once");
  assert.equal([...html.matchAll(/<div class="st-ar-cards sn-opttiles">/g)].length, 2, "the Archive's grid, for Archive and for This project");
  const tiles = [...html.matchAll(/<span class="sn-opttile"([^>]*)>(<button type="button" class="st-ar-card".*?<\/button>)<\/span>/g)];
  assert.equal(tiles.length, 4);
  assert.match(tiles[0][1], /data-in-use=""/);
  assert.match(tiles[0][2], /aria-pressed="false">.*<span class="st-ar-tag">in use<\/span><b>100<\/b>/, "the tile in use: its tag and its furnishability");
  assert.match(tiles[1][2], /aria-pressed="true">.*<b>J3-A<\/b><\/span><b>97<\/b>/, "the picked tile");
  assert.equal([...html.matchAll(/aria-pressed="true"/g)].length, 1, "one selected mark, though the same design is a step of the history too");
  assert.match(tiles[3][1], /data-off="" title="drawn for another outline"/, "cannot be drawn here: faded, with the reason");
  assert.ok(!/class="st-blocks"/.test(html), "no bars on the tiles");
  // under each grid the measures of one tile as numbers: the picked one in Archive
  const reads = [...html.matchAll(/<div class="sn-optread">(.*?)<\/small><\/div>/g)];
  assert.equal(reads.length, 2);
  assert.match(reads[0][1], /<b>J3-A<\/b>.*used before.*mirrored.*picked/);
  assert.match(reads[0][1], /<dt>Furnishability<\/dt><dd>97<\/dd>.*<dt>Daylight<\/dt><dd>80 %<\/dd>.*<dt>Efficiency<\/dt><dd>90 %<\/dd>/);
  assert.match(reads[0][1], /own shape · archive · .* · all criteria met/);
  // History: compact rows, the newest step first
  const steps = [...html.matchAll(/<button type="button" class="st-ar-card sn-optstep"([^>]*)>(.*?)<\/button>/g)];
  assert.equal(steps.length, 3);
  assert.match(steps[0][1], /data-in-use=""/);
  assert.match(steps[0][2], /<b>Now<\/b><span class="st-tag"[^>]*>in use<\/span>/, "the history's newest step");
  assert.match(html, /<div class="st-rank-sortrow sn-optsort"><span>Sort by<\/span><div class="st-seg"><button type="button" class="active"[^>]*>furn\.<\/button><button[^>]*>daylight<\/button><button[^>]*>effic\.<\/button>/);
  // a history of the step in use alone is not listed: the design is the Archive's or This project's tile already
  const lone = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt: { ...apt, history: apt.history.slice(0, 1) } })));
  assert.deepEqual(heads(lone), [["Archive", true, "2"], ["This project", true, "2"]]);
  assert.ok(!/sn-optstep/.test(lone));
  // none at all: the sections folded, each saying none
  const none = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F3-01" }, apt: { archive: [], project: [], history: [], line: "", fillNote: null } })));
  assert.deepEqual(heads(none), [["Archive", false, "none"], ["This project", false, "none"]]);
  assert.match(none, /Nothing to choose from yet\./);
});

test("only Apply makes a pick the design: the foot is ui's PanelFoot with Apply and the quiet Let go, there while something is picked; Apply runs the calls taking an option always made; a change of the selection, a click on the plan, folding the panel and Esc let the pick go; hover previews without picking", () => {
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /const optPick = optHover \?\? optPicked;/, "the canvas previews the one pointed at, else the pick");
  assert.match(app, /const optFoot = optPicked \? \(\s*<PanelFoot/);
  assert.match(app, /primary=\{\{ label: tOpt\.apply, onClick: \(\) => void useOption\(optPicked\), disabled: optBusy \|\| choosing,/);
  assert.match(app, /quiet=\{\{ label: tOpt\.letGo, onClick: letGoOption,/);
  assert.match(app, /const optFeet = archFoot \|\| optFoot \? \(/, "the foot: the archive part, then Apply and Let go");
  assert.match(app, /foot=\{optFeet\}/);
  assert.match(app, /const id = await chooseOption\(opt, "Options: Apply"\);/, "a generated floor plan is chosen as a new subdivision, as before");
  assert.match(app, /if \(x\.id !== opened\?\.current && \(await openSubdivision\(x\.id\)\)\)/, "one made before is opened again");
  assert.match(app, /await accept\(\[x\.id\]\);/, "an interior is accepted for its apartment");
  assert.match(app, /const selKey = ws\.selection\.map\(\(x\) => x\.apartment\)\.join\("\|"\);\s*useEffect\(\(\) => \{\s*const was = optLive\.current\.picked;\s*setOptNote\(was && !optLive\.current\.applying \? tOpt\.letGoNote\(was\.label\) : null\);\s*letGoOption\(\);\s*\}, \[selKey\]\);/, "another selection drops the pick without asking and says so once");
  assert.match(app, /if \(!panels\.options \|\| !optVisible\) letGoOption\(\);/);
  assert.match(app, /optBase\.current = b\.optionIndex;[\s\S]{0,200}b\.setOptionIndex\(optBase\.current\);/, "a preview that ends gives the canvas back the option it showed");
  const panel = readFileSync(new URL("../src/ui/OptionsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /onPick=\{\(\) => onPick\(r\.inUse \? null : pick\)\}/);
  assert.match(panel, /onHover=\{\(on\) => onHover\(on && !r\.inUse \? pick : null\)\}/);
  assert.match(panel, /k\.onApply\(\);/, "Enter applies while the focus is in the panel");
  assert.ok(!/onUse/.test(panel), "no row takes an option by itself");
  for (const f of ["options.css", "round2.css", "studio.css"]) assert.ok(!/sn-optbtn|sn-optpan|sn-optban|sn-chatbtn|sn-optlist/.test(readFileSync(new URL(`../src/styles/${f}`, import.meta.url), "utf8")), `${f}: the rules of the panel over the canvas are gone`);
});

test("the chat's context chips show what Options has selected: the list it is open on and the pick previewed; the agent reads their words; a cross leaves one out; closed Options gives none", () => {
  assert.deepEqual(optionChips(false, { kind: "floor" }, null), []);
  const floor = optionChips(true, { kind: "floor" }, { label: "floor plan G3-3" });
  assert.deepEqual(floor.map((c) => [c.key, c.label]), [["part:options:list", "Floor plans"], ["part:options:pick", "plan G3-3"]]);
  assert.match(floor[1].words, /^They preview floor plan G3-3 in Options; .* not the design in use\.$/);
  assert.match(optionChips(true, { kind: "floor" }, { label: "floor plan G3-3" }, true)[1].words, /^They picked floor plan G3-3 in Options/);
  const apt = optionChips(true, { kind: "apartment", apartment: "F1-04" }, null);
  assert.deepEqual(apt.map((c) => c.label), ["Options F1-04"]);
  assert.match(apt[0].words, /interior options of apartment F1-04\./);
  const ctx = buildContext("S4", floor, new Set());
  assert.deepEqual(ctx.parts?.map((x) => x.key), ["list", "pick"], "the agent reads both with the next message");
  const after = removeChip(floor[1], { selection: [], excluded: new Set(), attached: new Set() });
  assert.ok(after.excluded.has("part:options:pick"), "the cross leaves the pick out of the next message");
});

test("Esc in the chat (H316): while the focus or the last click is in the chat bar or its history, Esc is the chat's own and comes before the plan's keys and Options' keys; an Options preview or pick ends first, then the history closes", () => {
  const chat = readFileSync(new URL("../src/ui/Chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /addEventListener\("pointerdown", onDown, true\)/, "a click in the chat (a chip, a task, a button) counts as being in it");
  assert.match(chat, /addEventListener\("keydown", onOwnKey, true\)/, "the chat's Esc on the window's capture phase");
  assert.match(chat, /if \(escFirst\.current\?\.\(\)\) return;\s*toggle\.current\?\.\(\);/, "the preview first, then the history closes");
  const opts = readFileSync(new URL("../src/ui/OptionsPanel.tsx", import.meta.url), "utf8");
  assert.match(opts, /document\.addEventListener\("keydown", onKey, true\)/, "Options' keys on the document, after the chat's");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /escFirst=\{\(\) => \{\s*if \(!optPick\) return false;\s*letGoOption\(\);/, "the page ends the Options preview and lets the pick go");
});

test("the tiles say whether their interior is in the archive: new or in archive beside the name, the tile in use keeps in use and says it in the read-out; no tag while not known", () => {
  const apt = { archive: aptRows(D, "archive"), project: aptRows(D, "project"), history: [], line: "", fillNote: null };
  const ids = apt.archive.map((r) => r.id);
  const st = (design: string, in_archive: boolean) => ({ design, status: in_archive ? "exact" : "new", in_archive });
  const base = props({ subject: { kind: "apartment", apartment: "F1-04" }, apt });
  const html = renderToStaticMarkup(createElement(OptionsPanel, { ...base, archive: { [ids[0]]: st(ids[0], false), [ids[1]]: st(ids[1], true) } }));
  const tiles = [...html.matchAll(/<span class="sn-opttile"([^>]*)>(<button type="button" class="st-ar-card".*?<\/button>)<\/span>/g)];
  assert.match(tiles[0][2], /<span class="st-ar-tag">in use<\/span>/, "the tile in use keeps its one tag");
  assert.match(tiles[1][2], /<span class="sn-opttilecap"><b>[^<]+<\/b><span class="st-ar-tag">in archive<\/span><\/span>/);
  assert.ok(!/st-ar-tag">(new|in archive)</.test(tiles[2][2]), "not known: no tag");
  const read = html.match(/<div class="sn-optread">(.*?)<\/small><\/div>/)![1];
  assert.match(read, /<span class="st-tag"[^>]*>in use<\/span><span class="st-tag"[^>]*>new<\/span>/, "the read-out of the tile in use says new");
  const bare = renderToStaticMarkup(createElement(OptionsPanel, base));
  assert.ok(!/>(new|in archive)</.test(bare), "no status, no tag");
});

test("one apartment selected, the table (the default density): Archive and This project as the floor plans' table (ui's RankTable): a small plan, the name and the tags as the lead, furnishability, daylight and efficiency as the read-out's numbers, the heads sort; History stays compact rows; the tiles are one click away by the one switch", () => {
  const d: AptDesigns = { ...D, designs: D.designs!.map((r) => (r.id === "J3/F1-04/A" ? { ...r, dark_share: 0.2, hall_share: 0.1, unmet: [] } : r)) };
  const apt = { archive: aptRows(d, "archive"), project: aptRows(d, "project"), history: aptHistory(T, d, "F1-04", ["S4", "S3"]), line: "1r · 38.9 m²", fillNote: null };
  const ids = apt.archive.map((r) => r.id);
  const st = (design: string, in_archive: boolean) => ({ design, status: in_archive ? "exact" : "new", in_archive });
  const base = props({ density: "table", subject: { kind: "apartment", apartment: "F1-04" }, apt, archive: { [ids[0]]: st(ids[0], false), [ids[1]]: st(ids[1], true) }, picked: { kind: "design", apartment: "F1-04", id: "J3/F1-04/A", label: "F1-04, J3-A", row: "archive:J3/F1-04/A#1" } });
  const html = renderToStaticMarkup(createElement(OptionsPanel, base));
  assert.deepEqual(heads(html), [["Archive", true, "2"], ["This project", true, "2"], ["History", true, "3"]]);
  assert.equal([...html.matchAll(/<div class="sn-opttable sn-optatable" data-section="(archive|project)"><div class="st-rank" data-look="focus">/g)].length, 2, "ui's table in its focus look, for Archive and for This project");
  assert.ok(!/st-ar-cards|sn-optread/.test(html), "no tiles and no read-out in the table");
  const table = html.match(/data-section="archive">(.*?)<\/table>/)![1];
  assert.deepEqual([...table.matchAll(/<th[^>]*>(?:<button[^>]*>)?([^<]+)/g)].map((m) => m[1]), ["#", "interior", "furn. ↓", "daylight", "effic."]);
  const rows = [...table.matchAll(/<tr([^>]*)>(.*?)<\/tr>/g)].slice(1);
  assert.equal(rows.length, 2);
  // the line in use: its small plan's place, its name, in use and new; the picked line: selected, in archive, picked
  assert.match(rows[0][1], /data-use=""/);
  assert.match(rows[0][2], /<td class="lead"><span class="st-rank-lead"><span class="sn-optalead"><span class="sn-optstep-plan">.*?<\/span><span class="sn-optcap"><b>[^<]+<\/b><span class="st-tag"[^>]*>new<\/span>/);
  assert.match(rows[0][2], /<span class="st-rank-badge">.*in use<\/span>/);
  assert.equal([...rows[0][2].matchAll(/in use/g)].length, 1, "in use is said once, by ui's badge");
  assert.match(rows[1][1], /data-on=""/);
  assert.match(rows[1][2], /<b>J3-A<\/b>.*>picked<\/span><span class="st-tag"[^>]*>in archive<\/span>/);
  // the numbers of the read-out: furnishability 0 to 100, the shares in per cent
  assert.deepEqual([...rows[1][2].matchAll(/<span class="st-rank-cell"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]), ["97", "80 %", "90 %"]);
  assert.equal([...html.matchAll(/data-on=""/g)].length, 1, "one selected mark");
  assert.equal([...html.matchAll(/class="st-ar-card sn-optstep"/g)].length, 3, "History stays compact rows");
  assert.ok(!/class="st-rank-sortrow/.test(html), "the heads sort: no Sort by row over the tables");
  // the tiles by the same switch
  const tiles = renderToStaticMarkup(createElement(OptionsPanel, { ...base, density: "rows" }));
  assert.equal([...tiles.matchAll(/<div class="st-ar-cards sn-opttiles">/g)].length, 2);
  assert.ok(!/sn-optatable/.test(tiles));
  const sw = (of: "floor" | "apartment") => renderToStaticMarkup(createElement(DensitySwitch, { value: "table", onChange: noop, of }));
  assert.deepEqual([...sw("apartment").matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]]), [["Tiles", "false"], ["Table", "true"]]);
  assert.deepEqual([...sw("floor").matchAll(/aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]]), [["Plans", "false"], ["Table", "true"]]);
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /useState<Density>\("table"\)/, "the table is the default");
  assert.match(app, /head=\{!optOff \? <DensitySwitch value=\{optDensity\} onChange=\{setOptDensity\} of=\{subject\.kind === "apartment" \? "apartment" : "floor"\} \/> : undefined\}/, "one switch, one setting, for both lists");
});
