// Options (IN83, R49, H316; src/studio/options.ts, src/ui/OptionsPanel.tsx): Options follows the selection (nothing
// selected: the floor plans; an apartment: its interiors), the rows of each tab with their tags, the arrow keys, the
// apartment's history where every step is an option, and the layout with the chat (Options keeps the left third, the
// chat moves to its right; below 900 px of plan the one opened last stays).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { OptionRef } from "../src/building/subdivision";
import type { OptionScore } from "../src/building/ranking";
import type { AptDesigns, DesignRow, SelectionItem, SubdivisionRef } from "../src/studio/contract";
import { GAP, NARROW_PLAN, aptHistory, aptRows, buttonWords, generatedRows, keyStep, lineageOf, optionChips, panelWidth, sideBySide, subjectOf, treeFloorRows } from "../src/studio/options";
import { buildContext, removeChip } from "../src/studio/context";
import { readFileSync } from "node:fs";
import type { Tree, TreeNode } from "../src/studio/tree";
import { OptionsPanel } from "../src/ui/OptionsPanel";
import type { OptionsPanelProps } from "../src/ui/OptionsPanel";

const sel = (apartment: string, room: string | null = null): SelectionItem => ({ apartment, room: room ? ({ key: room } as unknown as SelectionItem["room"]) : null, design: null });

test("Options follows the selection: nothing selected lists the floor plans, one apartment (or a room of it) its interiors; several apartments, or a plan without interiors, the floor plans", () => {
  assert.deepEqual(subjectOf([], true), { kind: "floor" });
  assert.deepEqual(subjectOf([sel("F1-04")], true), { kind: "apartment", apartment: "F1-04" });
  assert.deepEqual(subjectOf([sel("F1-04", "b")], true), { kind: "apartment", apartment: "F1-04" });
  assert.deepEqual(subjectOf([sel("F1-04"), sel("F1-05")], true), { kind: "floor" });
  assert.deepEqual(subjectOf([sel("F1-04")], false), { kind: "floor" }, "the floor plan alone shows no interiors to choose");
  assert.equal(buttonWords({ kind: "floor" }, 125), "Options · Floor plans · 125");
  assert.equal(buttonWords({ kind: "apartment", apartment: "F1-04" }, 5), "Options · F1-04 · 5");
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

test("an apartment's History: a timeline newest on top over the subdivision in use and those it came from, one step per change of its design, the top one Now; every older step an option", () => {
  const h = aptHistory(T, D, "F1-04", ["S4", "S3"]);
  assert.deepEqual(h.map((x) => [x.label, x.id, x.now ?? false]), [["Now", "J7/F1-04/A", true], ["J5/F1-04/A", "J5/F1-04/A", false], ["J3/F1-04/A", "J3/F1-04/A", false]], "the fill F2 and the carry left the design as it was: no step; S1 is not on the way");
  assert.match(h[0].line, /^fill F1 · /);
  assert.match(h[1].line, /^your edit · /);
  assert.ok(h[1].drawable && h[2].drawable, "older steps can be previewed and used");
  assert.deepEqual(lineageOf([sub("S3", "G4-4"), sub("S4", "G4-4~1", 20, "B1", "S3")], "S4"), ["S4", "S3"]);
  assert.deepEqual(lineageOf([{ id: "S1", from: "S1" }], "S1"), ["S1"], "a loop ends");
});

test("the arrow keys: down from none to the first, up from none to the last, held at the ends", () => {
  assert.equal(keyStep(5, null, "ArrowDown"), 0);
  assert.equal(keyStep(5, null, "ArrowUp"), 4);
  assert.equal(keyStep(5, 4, "ArrowDown"), 4);
  assert.equal(keyStep(5, 0, "ArrowUp"), 0);
  assert.equal(keyStep(5, 2, "ArrowDown"), 3);
  assert.equal(keyStep(0, null, "ArrowDown"), null);
});

test("Options and the chat: Options keeps the left third, the chat moves to its right (about 820 px of a 1292 px plan at 1920 px); closed Options gives the chat its full width back; below 900 px the one opened last stays, neither covers the other", () => {
  const plan = 1920 - 292 - 336;
  const w = panelWidth(plan);
  assert.equal(w, 431);
  const both = sideBySide(plan, true, true, "chat");
  assert.deepEqual(both, { options: true, chat: true, chatLeft: GAP + w + GAP });
  assert.ok(plan - both.chatLeft! - GAP >= 800 && plan - both.chatLeft! - GAP <= 840, `the chat keeps ${plan - both.chatLeft! - GAP} px`);
  assert.deepEqual(sideBySide(plan, false, true, "chat"), { options: false, chat: true, chatLeft: null });
  assert.deepEqual(sideBySide(plan, true, false, "options").chatLeft, GAP + w + GAP, "the closed chat bar also stands right of the list");
  const narrow = NARROW_PLAN - 1;
  assert.deepEqual(sideBySide(narrow, true, true, "options"), { options: true, chat: false, chatLeft: GAP + panelWidth(narrow) + GAP });
  assert.deepEqual(sideBySide(narrow, true, true, "chat"), { options: false, chat: true, chatLeft: null });
  assert.equal(panelWidth(600), 340, "never narrower than 340 px");
  assert.equal(panelWidth(2400), 560, "never wider than 560 px");
});

const props = (extra: Partial<OptionsPanelProps> = {}): OptionsPanelProps => ({
  subject: { kind: "floor" },
  open: false,
  onOpen: () => undefined,
  onClose: () => undefined,
  width: 430,
  floor: { generated: [], project: [], history: treeFloorRows(T, "B1", "S4").history, options: [], ranking: "none", solving: false, tree: T },
  apt: null,
  onPreview: () => undefined,
  onUse: () => undefined,
  ...extra,
});

test("the Options button and the list it rolls out into: the button names what it lists and how many; the list has the three tabs with their counts", () => {
  const btn = renderToStaticMarkup(createElement(OptionsPanel, props()));
  assert.match(btn, /<button type="button" class="sn-optbtn"[^>]*><b>Options<\/b><span>Floor plans<\/span><span class="c">3<\/span>/);
  const open = renderToStaticMarkup(createElement(OptionsPanel, props({ open: true })));
  assert.match(open, /class="sn-optpan" style="width:430px"/);
  assert.match(open, /<button type="button" role="tab"[^>]*>Generated<i>0<\/i><\/button><button[^>]*>This project<i>0<\/i><\/button><button[^>]*>History<i>3<\/i><\/button>/);
  const apt = renderToStaticMarkup(createElement(OptionsPanel, props({ subject: { kind: "apartment", apartment: "F1-04" }, apt: { archive: aptRows(D, "archive"), project: aptRows(D, "project"), history: aptHistory(T, D, "F1-04", ["S4", "S3"]), line: "1r · 38.9 m²", fillNote: null } })));
  assert.match(apt, /<b>Options<\/b><span>F1-04<\/span><span class="c">4<\/span>/);
  const aptOpen = renderToStaticMarkup(createElement(OptionsPanel, props({ open: true, subject: { kind: "apartment", apartment: "F1-04" }, apt: { archive: aptRows(D, "archive"), project: aptRows(D, "project"), history: aptHistory(T, D, "F1-04", ["S4", "S3"]), line: "1r · 38.9 m²", fillNote: "the last fill found 4 complying interiors" } })));
  assert.match(aptOpen, /<b>Apartment F1-04<\/b><span class="m">1r · 38.9 m²<\/span>/);
  assert.match(aptOpen, />Archive<i>2<\/i><\/button><button[^>]*>This project<i>2<\/i><\/button><button[^>]*>History<i>3<\/i><\/button>/);
  assert.match(aptOpen, /the last fill found 4 complying interiors/);
});

test("the chat's context chips show what Options has selected: the list it is open on and the pick previewed; the agent reads their words; a cross leaves one out; closed Options gives none", () => {
  assert.deepEqual(optionChips(false, { kind: "floor" }, "Generated", null), []);
  const floor = optionChips(true, { kind: "floor" }, "Generated", { label: "floor plan G3-3" });
  assert.deepEqual(floor.map((c) => [c.key, c.label]), [["part:options:list", "Floor plans"], ["part:options:pick", "plan G3-3"]]);
  const apt = optionChips(true, { kind: "apartment", apartment: "F1-04" }, "Archive", null);
  assert.deepEqual(apt.map((c) => c.label), ["Options F1-04"]);
  assert.match(apt[0].words, /interior options of apartment F1-04 \(Archive\)/);
  const ctx = buildContext("S4", floor, new Set());
  assert.deepEqual(ctx.parts?.map((x) => x.key), ["list", "pick"], "the agent reads both with the next message");
  const after = removeChip(floor[1], { selection: [], excluded: new Set(), attached: new Set() });
  assert.ok(after.excluded.has("part:options:pick"), "the cross leaves the pick out of the next message");
});

test("Esc in the chat (H316): while the focus or the last click is in the chat bar or its history, Esc is the chat's own and comes before the plan's keys and Options' keys; an Options preview ends first, then the history closes", () => {
  const chat = readFileSync(new URL("../src/ui/Chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /addEventListener\("pointerdown", onDown, true\)/, "a click in the chat (a chip, a task, a button) counts as being in it");
  assert.match(chat, /addEventListener\("keydown", onOwnKey, true\)/, "the chat's Esc on the window's capture phase");
  assert.match(chat, /if \(escFirst\.current\?\.\(\)\) return;\s*toggle\.current\?\.\(\);/, "the preview first, then the history closes");
  const opts = readFileSync(new URL("../src/ui/OptionsPanel.tsx", import.meta.url), "utf8");
  assert.match(opts, /document\.addEventListener\("keydown", onKey, true\)/, "Options' keys on the document, after the chat's");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /escFirst=\{\(\) => \{\s*if \(!optPick\) return false;\s*setOptPick\(null\);/, "the page ends the Options preview");
});
