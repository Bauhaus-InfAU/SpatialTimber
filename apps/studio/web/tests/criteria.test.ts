// The pool of criteria of the mixers (T028, H364; IN132; src/studio/criteria.ts): the registry the server reads too, a
// mix checked, an added criterion at 15 taken from the others in proportion, a removed one giving its share back, at most
// five, the search of "+ Add criterion" with its groups.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADD_AT, COST_WORDS, MAX_CRITERIA, POOL, addCriterion, addList, colourOf, dropCriterion, mixOf, notBuilt, settle } from "../src/studio/criteria";
import type { Mix } from "../src/studio/criteria";

const M = (o: Record<string, number>): Mix => Object.entries(o).map(([id, share]) => ({ id, share }));
const sum = (m: Mix) => m.reduce((a, x) => a + x.share, 0);

test("the registry: one file for the page and the server; Floor's seven and Apartments' ten, each with group, one line, how and cost", () => {
  const raw = JSON.parse(readFileSync(new URL("../../server/src/stc_studio/criteria_pool.json", import.meta.url), "utf8"));
  assert.equal(raw.format, "stc-studio-criteria-pool@1");
  assert.equal(MAX_CRITERIA, 5);
  assert.equal(ADD_AT, 15);
  assert.deepEqual(POOL.floor.map((c) => c.id), ["furnishable", "shape", "structure", "program", "facade", "two_sided", "circulation"]);
  assert.deepEqual(POOL.apartments.map((c) => c.id), ["shafts", "stability", "furnish", "dark", "wet", "vent", "hall", "zones", "corners", "north"]);
  for (const st of ["floor", "apartments"] as const)
    for (const c of POOL[st]) {
      assert.ok(c.group && c.name && c.line && c.how, `${st}.${c.id}`);
      assert.ok(c.cost in COST_WORDS, `${st}.${c.id}: ${c.cost}`);
      assert.doesNotMatch(`${c.name} ${c.line} ${c.how}`, /—|–/, "no dashes");
      if (st === "apartments") assert.ok(c.kind === "building" || c.kind === "interior", c.id);
    }
  // not built yet: never listed, named apart
  assert.deepEqual(notBuilt("apartments").map((c) => c.id), ["north"]);
  assert.deepEqual(notBuilt("floor"), []);
  assert.equal(POOL.apartments.find((c) => c.id === "furnish")?.cost, "stored");
  assert.equal(colourOf("apartments", "shafts"), "g1");
  assert.equal(colourOf("apartments", "dark"), "g4");
});

test("a mix checked: 1 to 5 distinct listed criteria of the step, whole shares summing to 100", () => {
  assert.deepEqual(mixOf("floor", M({ facade: 60, furnishable: 40 })), M({ facade: 60, furnishable: 40 }));
  assert.equal(mixOf("floor", M({ shafts: 100 })), null, "Apartments' criterion");
  assert.equal(mixOf("apartments", M({ north: 100 })), null, "not built yet");
  assert.equal(mixOf("apartments", M({ shafts: 50, stability: 49 })), null);
  assert.equal(mixOf("apartments", M({ shafts: 50.5, stability: 49.5 })), null);
  assert.equal(mixOf("apartments", M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 10, vent: 10 })), null, "six");
  assert.equal(mixOf("apartments", []), null);
  assert.equal(mixOf("apartments", [{ id: "dark", share: 50 }, { id: "dark", share: 50 }]), null);
});

test("add: the new one at 15 at the end, the others keep their proportions, on the bar's step; at most five; never twice", () => {
  const two = M({ shafts: 50, stability: 50 });
  const a = addCriterion("apartments", two, "dark", 5);
  assert.deepEqual(a, M({ shafts: 45, stability: 40, dark: 15 }));
  assert.equal(sum(a), 100);
  assert.ok(a.every((x) => x.share % 5 === 0));
  // Floor on whole numbers: 60/25/15/0 gives 15 in proportion: 51/21.25/12.75/0, settled to 100
  const f = addCriterion("floor", M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "facade");
  assert.equal(f[4].id, "facade");
  assert.equal(f[4].share, 15);
  assert.equal(sum(f), 100);
  assert.deepEqual(f.slice(0, 4).map((x) => x.share), [51, 21, 13, 0]);
  // full, twice, unknown, not built: unchanged
  const five = M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 20 });
  assert.deepEqual(addCriterion("apartments", five, "vent", 5), [...five]);
  assert.deepEqual(addCriterion("apartments", two, "shafts", 5), [...two]);
  assert.deepEqual(addCriterion("apartments", two, "north", 5), [...two]);
  assert.deepEqual(addCriterion("apartments", two, "facade", 5), [...two]);
  // the others all at 0: they share the rest equally
  assert.deepEqual(addCriterion("apartments", M({ shafts: 100, stability: 0 }), "dark", 5), M({ shafts: 85, stability: 0, dark: 15 }));
});

test("remove: its share goes back in proportion; the last one stays", () => {
  assert.deepEqual(dropCriterion(M({ shafts: 45, stability: 40, dark: 15 }), "dark", 5), M({ shafts: 55, stability: 45 }));
  assert.deepEqual(dropCriterion(M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "program"), M({ furnishable: 60, shape: 25, structure: 15 }));
  assert.deepEqual(dropCriterion(M({ furnishable: 60, shape: 25, structure: 15 }), "furnishable"), M({ shape: 63, structure: 37 }));
  assert.deepEqual(dropCriterion(M({ facade: 100 }), "facade"), M({ facade: 100 }));
  assert.deepEqual(dropCriterion(M({ shafts: 100, stability: 0, dark: 0 }), "shafts", 5), M({ stability: 50, dark: 50 }), "the rest at 0: equally");
  // add then remove comes back where it began (on steps of 5 from 50 / 50)
  assert.deepEqual(dropCriterion(addCriterion("apartments", M({ shafts: 50, stability: 50 }), "wet", 5), "wet", 5), M({ shafts: 55, stability: 45 }), "rounding on steps of 5 may move 5 between the others");
});

test("settle: whole shares on the step summing to 100, nearest to the wish", () => {
  assert.deepEqual(settle([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(settle([1, 1, 1], 5), [35, 35, 30]);
  assert.deepEqual(settle([0, 0]), [50, 50]);
  for (const st of [1, 5]) for (const r of [[3, 7, 11], [0, 1, 0, 9], [51, 21.25, 12.75, 0, 15]]) assert.equal(settle(r, st).reduce((a, b) => a + b, 0), 100);
});

test("the list of + Add criterion: the listed ones not in the mix, by group, searched by name, line or group", () => {
  const l = addList("apartments", M({ shafts: 50, stability: 50 }), "");
  assert.deepEqual(l.map((g) => g.group), ["Living quality", "Daylight", "Circulation"]);
  assert.deepEqual(l.flatMap((g) => g.items.map((c) => c.id)).sort(), ["corners", "dark", "furnish", "hall", "vent", "wet", "zones"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "daylight").flatMap((g) => g.items.map((c) => c.id)), ["dark", "wet", "vent"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "WINDOW").flatMap((g) => g.items.map((c) => c.id)), ["dark", "vent"]);
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "zzz"), []);
  assert.deepEqual(addList("floor", M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), "").flatMap((g) => g.items.map((c) => c.id)), ["facade", "two_sided", "circulation"]);
});

// ── the titles in German (texts/titles.ts): the pool's criteria and groups, the brief's criteria, goals, strategies,
// measures and their groups, by the tables the server hands over; English as it was; a project's own or reworded
// title as written ──

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import { groupName, nameOf } from "../src/studio/criteria";
import { DEFAULT_PIPELINE, decidedBy, decidedOf, decidedRecord, decidedWords } from "../src/studio/pipeline";
import { shownTitle } from "../src/studio/perfView";
import { goalsByMeasure } from "../src/studio/goals";
import { checkRows } from "../src/studio/sheet";
import { complianceOf } from "../src/studio/compliance";
import { setServerTables } from "../src/texts/server";
import { fileLineName, lineName, lineTitle } from "../src/texts/performance";
import { entryTitle, lineSaid, nameSaid, titleSaid } from "../src/texts/titles";
import { BriefFile } from "../src/ui/BriefPanel";
import { ComplianceCardView } from "../src/ui/ComplianceCard";
import { CriteriaMix } from "../src/ui/CriteriaMix";
import { StepCard } from "../src/ui/StepCard";
import type { DesignFile, Item } from "../src/brief/model";
import type { BriefCtl } from "../src/ui/useBrief";

type Names = Record<string, Record<string, string>>;
const stcText = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Names };
const EN = stcText("en"), DE = stcText("de");
/** The tables as GET /api/texts?lang=de answers them (apps/studio/server/src/stc_studio/app.py). */
const handTables = () => setServerTables({ lang: "de", sentences: DE.sentences, names: { ...EN.names, ...DE.names }, english: { criterion: EN.names.criterion, goal: EN.names.goal, strategy: EN.names.strategy, measureline: Object.fromEntries([...standard("measures").matchAll(/^- \[[ x]\] \*\*(.+?)\.\*\* .*<!-- id: ([\w.-]+) -->\s*$/gm)].map((m) => [m[2], m[1]])) } });
const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const standard = (f: string) => readFileSync(new URL(`../../../../stc/floorplan-designer/design/${f}.md`, import.meta.url), "utf8");

const item = (id: string, text: string, origin: Item["origin"] = "master", more: Partial<Item> = {}): Item => ({ kind: "item", id, ticked: true, text, segments: [], line: 1, origin, ...more });
const file = (title: string, groups: [string, Item[]][]): DesignFile => {
  const items = groups.flatMap(([, x]) => x);
  return { title, intro: [], counts: { ticked: items.length, total: items.length }, blocks: groups.flatMap(([h, x]) => [{ kind: "heading" as const, level: 2, text: h }, ...x]) };
};
const AREA = "Every room has at least the minimum area of the table.";
const criteriaFile = file("Criteria", [
  ["Programme and sizes", [
    item("min-room-area", `**Minimum room areas.** ${AREA}`),
    item("max-hall-width", "**Narrow halls only.** A hall is at most **1.725 m** wide.", "changed", { master_text: "**Maximum hall width.** A hall is at most **1.725 m** wide." }),
    item("pantry-near-kitchen", "**A pantry beside the kitchen.** Every apartment of **3** rooms has one.", "own"),
  ]],
  ["Our own rules", [item("window-habitable", "**Window in every habitable room.** Every living room has a window.")]],
]);
const goalsFile = file("Goals", [["A good layout", [item("little-dark-area", "**Little dark area.** The less floor lies far from a window, the better."), item("quiet", "**Quiet bedrooms.** Away from the corridor.", "own")]]]);
const strategiesFile = file("Strategies", [["Rooms", [item("deliberate-doors", "**Place doors deliberately.** A door in the middle of a wall can block the bed.")]], ["Alternatives", [item("alternative-new-idea", "**Change the organising idea.** Choose another idea.")]]]);
const measuresFile = file("Measures", [
  ["Basic measures", [item("net-floor-area", "**Net floor area.** The sum of the floor areas of all rooms, in m².")]],
  ["Quality measures", [
    item("hall-share", "**Circulation share.** The floor area of the halls divided by the net floor area, at most **20 %**.", "changed", { master_text: "**Circulation share.** The floor area of the halls divided by the net floor area. Target: at most **15 %**." }),
    item("room-corners", "**Corners we count.** The number of corners of every room.", "changed", { master_text: "**Simple room shapes.** The number of corners of every room." }),
    item("our-own-measure", "**Balcony depth.** In m.", "own"),
  ]],
]);
const briefCtl = { view: { files: { criteria: criteriaFile, goals: goalsFile, strategies: strategiesFile, measures: measuresFile }, standard: { files: {}, notices: [], measuring: false }, checks: { lines: {} }, stamp: "s" }, error: null, tab: "criteria", setTab: () => undefined, edit: async () => true, reset: async () => undefined, takeOver: async () => undefined, running: false, reload: () => undefined, folder: "x" } as unknown as BriefCtl;
const briefFile = (f: "criteria" | "goals" | "strategies" | "measures", opened: string[] = []) => renderToStaticMarkup(createElement(BriefFile, { b: briefCtl, file: f, touched: new Set<string>(), opened }));
/** [group or null, title] of every row drawn, in order: a group's row has no entry around it. */
const rowTitles = (html: string): string[] => [...html.matchAll(/<span class="bp-title-text[^"]*">([^<]*)<\/span>/g)].map((m) => m[1]);
const groupTitles = (html: string): string[] => [...html.matchAll(/<span class="st-row-title">([^<]+)<\/span><span class="st-row-sum">\d+ of \d+ on|<span class="st-row-title">([^<]+)<\/span><span class="st-row-sum">\d+(?: von |\/)\d+/g)].map((m) => m[1] ?? m[2]);

const stepFacts = { floor: { kept: 0, first: null, decided: null }, apartments: { ready: { key: "k", ready: true, comply: 1249, total: 1711, unchecked: [] }, checking: false, candidates: { exact: 3, near: 5, of: 13, name: "S5" }, placeLines: { missing: "", unlocked: "" } } };
const stepCard = (step: "floor" | "apartments") => renderToStaticMarkup(createElement(StepCard, { step, settings: DEFAULT_PIPELINE, set: () => {}, onClose: () => {}, ...stepFacts } as never));
const mixer = (step: "floor" | "apartments", mix: Mix) => renderToStaticMarkup(createElement(CriteriaMix, { step, mix, onChange: () => {} }));
const floorPts = (lead: number) => { const parts = { furnishable: 30, shape: 12 + lead, structure: 8, program: 0 }; return { key: "", total: 50 + lead, parts, scores: parts }; };

test("before the server's tables are in, a German page shows every title as the files have it", () => {
  german(() => {
    assert.equal(titleSaid("criterion", "min-room-area", "Minimum room areas."), "Minimum room areas.");
    assert.equal(nameOf("floor", "shape"), "Shape");
    assert.equal(groupName("Fit"), "Fit");
    assert.equal(nameSaid("briefgroup", "Light"), "Light");
    assert.deepEqual(rowTitles(briefFile("goals")), ["Little dark area.", "Quiet bedrooms."]);
    assert.match(decidedBy(new Map([["A", floorPts(2)], ["B", floorPts(0)]]), ["A", "B"])!.words, /^entschieden durch Shape \(\+2,0 Punkte vor B\)$/);
    // a row of the Performance panel: by its id, as before (which title is the standard's is not known yet)
    assert.equal(shownTitle("hall-share", "Circulation share."), "Fluranteil");
    assert.equal(shownTitle("hall-share", "Our halls."), "Fluranteil");
    assert.deepEqual(decidedOf("entschieden durch Zuschnitt (+4,6 Punkte vor S6)"), { goal: "Zuschnitt", lead: 4.6, over: "S6" }, "an old German sentence before the tables are in: the name kept as written");
  });
});

test("a line's title: German by its id while it is the standard's English, its full stop kept; reworded, a project's own or unknown: as written; English untouched", () => {
  handTables();
  assert.equal(titleSaid("criterion", "min-room-area", "Minimum room areas."), "Minimum room areas.", "English: as it is");
  assert.equal(lineSaid("criteria", "min-room-area", "Minimum room areas", "en"), "Minimum room areas");
  german(() => {
    assert.equal(titleSaid("criterion", "min-room-area", "Minimum room areas."), "Mindestflächen der Räume.");
    assert.equal(titleSaid("criterion", "min-room-area", "Minimum room areas"), "Mindestflächen der Räume", "without the stop where the title has none");
    assert.equal(titleSaid("criterion", "min-room-area", "Rooms large enough."), "Rooms large enough.", "a title the project reworded");
    assert.equal(titleSaid("criterion", "pantry-near-kitchen", "A pantry beside the kitchen."), "A pantry beside the kitchen.", "a line the project added");
    assert.equal(titleSaid("criterion", null, "Minimum room areas."), "Minimum room areas.");
    assert.equal(titleSaid("goal", "little-hall-area", "Little hall area."), "Wenig Flurfläche.");
    assert.equal(titleSaid("goal", "min-room-area", "Minimum room areas."), "Minimum room areas.", "an id is read in its own file's table");
    assert.equal(lineSaid("strategies", "open-hall-to-living", "Open the hall to the living room."), "Flur zum Wohnzimmer öffnen.");
    assert.equal(lineSaid("measures", "hall-share", "Circulation share."), "Circulation share.", "the measures file's lines are the page's own table (entryTitle)");
    assert.equal(nameSaid("briefgroup", "Programme and sizes"), "Raumprogramm und Größen");
    assert.equal(nameSaid("briefgroup", "Our own rules"), "Our own rules", "a heading the project wrote");
  });
  // every line of the standard's goals and strategies and every heading of its four files has its German
  for (const [kind, f] of [["goal", "goals"], ["strategy", "strategies"], ["criterion", "criteria"]] as const)
    for (const m of standard(f).matchAll(/^- \[[ x]\] \*\*(.+?\.)\*\* .*<!-- id: ([\w.-]+) -->\s*$/gm)) {
      const de = titleSaid(kind, m[2], m[1], "de");
      assert.ok(de !== m[1] && de.endsWith(".") && de === `${DE.names[kind][m[2]]}.`, `${f}: ${m[2]} "${m[1]}" -> "${de}"`);
    }
  for (const f of ["criteria", "goals", "strategies", "measures"]) for (const m of standard(f).matchAll(/^## (.+?)\s*$/gm)) assert.notEqual(nameSaid("briefgroup", m[1], m[1], "de"), m[1], `${f}: ${m[1]}`);
  // and every line of the standard's measures file its name in the page's own table (texts/performance.ts)
  for (const m of standard("measures").matchAll(/<!-- id: ([\w.-]+) -->/g)) assert.notEqual(lineName(m[1], "?", "de"), "?", m[1]);
});

test("the pool's criteria and groups: German names by id from stc's table, the registry's English kept; the search finds both", () => {
  for (const st of ["floor", "apartments"] as const)
    for (const c of POOL[st]) {
      assert.equal(nameOf(st, c.id), c.name, "English: the registry's name");
      assert.equal(EN.names.pool[c.id], c.name, "stc's English is the registry's");
      assert.equal(EN.names.poolgroup[c.group], c.group);
      german(() => {
        assert.equal(nameOf(st, c.id), DE.names.pool[c.id]);
        assert.equal(groupName(c.group), DE.names.poolgroup[c.group]);
        assert.notEqual(groupName(c.group), c.group);
      });
    }
  assert.equal(nameOf("floor", "no-such"), "no-such");
  german(() => {
    assert.deepEqual(["shape", "structure", "program"].map((i) => nameOf("floor", i)), ["Zuschnitt", "Tragwerk", "Programmerfüllung"]);
    assert.deepEqual(["shafts", "stability", "furnish"].map((i) => nameOf("apartments", i)), ["Weniger Schächte", "Standsicherheit", "Möblierbarkeit"]);
    assert.equal(nameOf("floor", "no-such"), "no-such");
    const mix = M({ shafts: 50, stability: 50 });
    assert.deepEqual(addList("apartments", mix, "querlüftung").flatMap((g) => g.items.map((c) => c.id)), ["vent"]);
    assert.deepEqual(addList("apartments", mix, "belichtung").flatMap((g) => g.items.map((c) => c.id)), ["dark", "wet", "vent", "north"].filter((i) => POOL.apartments.find((c) => c.id === i)!.listed), "by the group's German name");
    assert.deepEqual(addList("apartments", mix, "daylight").flatMap((g) => g.items.map((c) => c.id)), ["dark", "wet", "vent"], "and by the registry's words");
  });
  assert.deepEqual(addList("apartments", M({ shafts: 50, stability: 50 }), "querlüftung"), [], "English: the registry's words only");
});

test("the step cards: the mixer's names, the list's groups and 'How it is measured' name the criteria in German; what a criterion measures stays as the registry words it; English as before", () => {
  const en = stepCard("floor");
  assert.match(en, /<b>Shape<\/b>/);
  assert.match(en, /<b>Shape:<\/b> per apartment the mean of compactness/);
  assert.ok(!/Zuschnitt|Tragwerk|Möblierbarkeit/.test(en), "no German on an English page");
  const enA = stepCard("apartments");
  assert.match(enA, /<b>Fewer shafts<\/b>/);
  assert.match(enA, /<b>Structural stability:<\/b>/);
  german(() => {
    const de = stepCard("floor");
    assert.match(de, /<b>Möblierbarkeit<\/b>/);
    assert.match(de, /<b>Zuschnitt<\/b>/);
    assert.match(de, /<b>Tragwerk<\/b>/);
    assert.match(de, /<b>Zuschnitt:<\/b> per apartment the mean of compactness/, "the name German, how it is measured as the registry has it");
    assert.match(de, /<span class="gt">compact, few corners, facade and depth that suit the type<\/span>/, "a criterion's line stays English");
    assert.ok(!/<b>(Shape|Structure|Furnishable|Program fit)[:<]/.test(de), "no English name left");
    const deA = stepCard("apartments");
    assert.match(deA, /<b>Weniger Schächte<\/b>/);
    assert.match(deA, /<b>Standsicherheit:<\/b>/);
    assert.match(deA, /Keine reinen Nordräume \(/, "a criterion not built yet is named in German too");
  });
  // the mixer alone: the bar's names and the remove button's label
  assert.match(mixer("floor", M({ shape: 60, structure: 40 })), /aria-label="[^"]*Shape[^"]*"/);
  german(() => {
    const m = mixer("floor", M({ shape: 60, structure: 40 }));
    assert.match(m, /aria-label="[^"]*Zuschnitt[^"]*"/);
    assert.ok(!m.includes("Shape") && !m.includes("Structure"));
  });
  const mixSrc = readFileSync(new URL("../src/ui/CriteriaMix.tsx", import.meta.url), "utf8");
  assert.match(mixSrc, /<div className="grp">\{groupName\(g\.group\)\}<\/div>/, "the list's groups by their shown name");
  assert.match(mixSrc, /<b>\{nameOf\(step, c\.id\)\}<\/b>/, "and its criteria");
  assert.match(mixSrc, /<span className="d">\{lineOf\(c\)\}<\/span>/, "and what each measures, in the language shown (texts/long.ts)");
});

test("'decided by' names the criterion in German on a German page", () => {
  const points = new Map([["A", floorPts(2)], ["B", floorPts(0)]]);
  assert.equal(decidedBy(points, ["A", "B"])!.words, "decided by Shape (+2.0 points over B)");
  german(() => assert.equal(decidedBy(points, ["A", "B"])!.words, "entschieden durch Zuschnitt (+2,0 Punkte vor B)"));
});

test("the brief's lists: titles and group names in German, the sentence as the file has it; a reworded title, a project's own line and its own heading as written; English as before", () => {
  const en = briefFile("criteria", ["min-room-area", "window-habitable"]);
  assert.deepEqual(rowTitles(en), ["Minimum room areas.", "Narrow halls only.", "A pantry beside the kitchen.", "Window in every habitable room."]);
  assert.deepEqual(groupTitles(en), ["Programme and sizes", "Our own rules"]);
  assert.match(en, /aria-label="Minimum room areas\.: on"/);
  german(() => {
    const de = briefFile("criteria", ["min-room-area", "window-habitable"]);
    assert.deepEqual(rowTitles(de), ["Mindestflächen der Räume.", "Narrow halls only.", "A pantry beside the kitchen.", "Fenster in jedem Aufenthaltsraum."]);
    assert.deepEqual(groupTitles(de), ["Raumprogramm und Größen", "Our own rules"]);
    assert.match(de, /aria-label="Mindestflächen der Räume\.: aktiviert"/, "the switch names the title shown");
    assert.ok(de.includes(AREA), "the sentence stays English");
    assert.match(de, /data-entry="min-room-area"/, "the id is the file's");
    assert.deepEqual(rowTitles(briefFile("goals")), ["Wenig unbelichtete Fläche.", "Quiet bedrooms."]);
    const st = briefFile("strategies", ["deliberate-doors", "alternative-new-idea"]);      // an open entry opens its group
    assert.deepEqual(rowTitles(st), ["Türen bewusst setzen.", "Das Grundrissprinzip wechseln."]);
    assert.deepEqual(groupTitles(st), ["Räume", "Alternativen"]);
    // the measures file: the page's own names, while the title is the standard's
    const ms = briefFile("measures", ["net-floor-area", "hall-share"]);
    assert.deepEqual(rowTitles(ms), ["Nettoraumfläche.", "Fluranteil.", "Corners we count.", "Balcony depth."], "a number changed keeps the German title, a reworded title and an own line are as written");
    assert.deepEqual(groupTitles(ms), ["Grundkennwerte", "Qualitätskennwerte"]);
  });
  assert.deepEqual(rowTitles(briefFile("goals")), ["Little dark area.", "Quiet bedrooms."]);
  assert.deepEqual(groupTitles(briefFile("measures")), ["Basic measures", "Quality measures"]);
  assert.equal(entryTitle("measures", item("hall-share", "**Circulation share.** x"), "Circulation share.", "en"), "Circulation share.");
  // the editor of a line keeps the title as the file has it (what is saved is the file's English)
  const panel = readFileSync(new URL("../src/ui/BriefPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /title0=\{editSource\(it\)\.title\}/);
  assert.match(panel, /b\.edit\(\{ op: "add", file, title, text, section \}\)/, "a line is added under the heading as the file has it");
});

test("where else a line is named: a goal on its measure, a rule's criterion in the compliance table, a plan's check rows", () => {
  assert.deepEqual(goalsByMeasure(goalsFile), { "daylight-depth": "Little dark area." });
  const table = { type: "compliance", id: 7, format: "stc-studio-compliance@1", document: "Rules.pdf", subdivision: "S2", apartments: { total: 2, checked: 2, measured: 2, ids: ["F1-01", "F1-02"], left_out: [], kept: [] },
    rules: [
      { rule: "2.1", source: "Minimum room areas by type", criterion: "min-room-area", name: "Minimum room areas", limit: null, project: { on: true, value: null }, differs: false, checkable: true, why: null, pass: 2, fail: 0, unknown: 0, failing: [] },
      { rule: "2.2", source: "A loggia of 4 m²", criterion: "loggia-in-larger-apartments", name: "Loggia", limit: "4", project: { on: true, value: null }, differs: false, checkable: true, why: null, pass: 2, fail: 0, unknown: 0, failing: [] },
    ], all: { pass: 2, fail: 0 }, verified: true };
  const card = complianceOf(table)!;
  assert.ok(card, "the table is read");
  const en = renderToStaticMarkup(createElement(ComplianceCardView, { card }));
  assert.match(en, /title="Minimum room areas by type">Minimum room areas<small>/);
  const rows = { check: { lines: [{ file: "criteria", id: "min-room-area", verdict: "met" }, { file: "goals", id: "little-hall-area", verdict: "met" }, { file: "criteria", id: "own-line", verdict: "met" }] }, lines: { "criteria:min-room-area": "Minimum room areas.", "goals:little-hall-area": "Little hall area.", "criteria:own-line": "Our own line." } } as never;
  assert.deepEqual(checkRows(rows).map((r) => r.name), ["Minimum room areas.", "Little hall area.", "Our own line."]);
  german(() => {
    assert.deepEqual(goalsByMeasure(goalsFile), { "daylight-depth": "Wenig unbelichtete Fläche." }, "the measure is still read from the file's English title");
    const de = renderToStaticMarkup(createElement(ComplianceCardView, { card }));
    assert.match(de, /title="Minimum room areas by type">Mindestflächen der Räume<small>/, "the criterion's title; the rule's own words stay");
    assert.match(de, />Loggia: 4<small>/, "a zone's name is no title of the line and stays as sent");
    assert.deepEqual(checkRows(rows).map((r) => r.name), ["Mindestflächen der Räume.", "Wenig Flurfläche.", "Our own line."]);
  });
});

test("the measures file's line 'Dark area.' reads 'Unbelichtete Fläche.' in the list; the daylight measure's row keeps 'Belichtung'", () => {
  assert.equal(fileLineName("daylight-depth", "Dark area", "de"), "Unbelichtete Fläche");
  assert.equal(fileLineName("hall-share", "Circulation share", "de"), "Fluranteil", "every other line: the row's name");
  assert.equal(fileLineName("daylight-depth", "Dark area", "en"), "Dark area");
  assert.equal(lineName("daylight-depth", "Daylight", "de"), "Belichtung");
  const dark = item("daylight-depth", "**Dark area.** The floor far from a window.");
  assert.equal(entryTitle("measures", dark, "Dark area.", "en"), "Dark area.");
  german(() => {
    assert.equal(entryTitle("measures", dark, "Dark area."), "Unbelichtete Fläche.");
    assert.equal(shownTitle("daylight-depth", "Daylight."), "Belichtung");
    assert.equal(shownTitle("daylight-depth", "Dark area."), "Belichtung", "the row is named by the studio's shown name whatever the file says");
  });
  assert.equal(shownTitle("daylight-depth", "Dark area."), "Daylight");
});

test("a row of the Performance panel: the German name only for the standard's title; a title the project reworded as written; a row that is no line of the file by its id; English as sent", () => {
  handTables();
  assert.equal(shownTitle("hall-share", "Circulation share."), "Circulation share");
  assert.equal(shownTitle("hall-share", "Our halls."), "Our halls");
  german(() => {
    assert.equal(shownTitle("hall-share", "Circulation share."), "Fluranteil");
    assert.equal(shownTitle("hall-share", "Our halls."), "Our halls", "reworded: as written");
    assert.equal(shownTitle("room-corners", "Corners we count"), "Corners we count");
    assert.equal(shownTitle("room-corners", "Simple room shapes."), "Einfache Raumformen");
    assert.equal(shownTitle("our-own-measure", "Balcony depth."), "Balcony depth", "a line the project added");
    assert.equal(shownTitle("shafts", "Shafts"), "Schächte", "no line of the measures file: by its id");
    assert.equal(lineTitle("hall-share", "Circulation share"), "Fluranteil");
    assert.equal(lineTitle("hall-share", "Circulation share", "en"), "Circulation share");
    // every line of the standard's file reads German on its row, by its standard title
    for (const m of standard("measures").matchAll(/^- \[[ x]\] \*\*(.+?\.)\*\* .*<!-- id: ([\w.-]+) -->\s*$/gm)) assert.notEqual(shownTitle(m[2], m[1]), m[1].replace(/\.$/, ""), m[2]);
  });
});

test("what decided Floor's first floor plan is recorded without words: the criterion's id, the lead, the floor plan led over; worded per language where shown; an older project's sentence, English or German, is read", () => {
  const points = new Map([["A", floorPts(2)], ["B", floorPts(0)]]);
  const d = german(() => decidedBy(points, ["A", "B"]))!;
  assert.deepEqual(decidedRecord(d), { goal: "shape", lead: 2, over: "B" }, "the same record whatever language the page shows");
  assert.deepEqual(decidedRecord(decidedBy(points, ["A", "B"])), { goal: "shape", lead: 2, over: "B" });
  assert.equal(decidedRecord(null), null);
  assert.deepEqual(JSON.parse(JSON.stringify(decidedRecord(d))), { goal: "shape", lead: 2, over: "B" }, "no words in what is stored");
  const rec = decidedOf(JSON.parse(JSON.stringify(decidedRecord(d))))!;
  assert.equal(decidedWords(rec), "decided by Shape (+2.0 points over B)");
  german(() => assert.equal(decidedWords(rec), "entschieden durch Zuschnitt (+2,0 Punkte vor B)"));
  assert.equal(decidedWords(null), null);
  // an older project's record: the sentence as the page showed it then
  const en = decidedOf("decided by Furnishable (+4.6 points over S6)");
  assert.deepEqual(en, { goal: "furnishable", lead: 4.6, over: "S6" });
  for (const old of ["entschieden durch Furnishable (+4,6 Punkte vor S6)", "entschieden durch Möblierbarkeit (+4,6 Punkte vor S6)"]) assert.deepEqual(decidedOf(old), en, old);
  assert.deepEqual(decidedOf("decided by Program fit (+0.04 points over G4-5)"), { goal: "program", lead: 0.04, over: "G4-5" });
  assert.deepEqual(decidedOf("entschieden durch Zweiseitig orientierte Wohnungen (+<0,01 Punkte vor S 2 (b))"), { goal: "two_sided", lead: 0.004, over: "S 2 (b)" });
  assert.equal(decidedWords(decidedOf("decided by Shape (+<0.01 points over B)")), "decided by Shape (+<0.01 points over B)", "a lead under 0.01 reads back as it was written");
  german(() => assert.equal(decidedWords(en), "entschieden durch Möblierbarkeit (+4,6 Punkte vor S6)"));
  assert.equal(decidedWords(en), "decided by Furnishable (+4.6 points over S6)");
  assert.deepEqual(decidedOf("decided by Our own measure (+1.0 points over B)"), { goal: "Our own measure", lead: 1, over: "B" }, "a name the pool does not have is kept as written");
  assert.equal(decidedWords(decidedOf("decided by Our own measure (+1.0 points over B)")), "decided by Our own measure (+1.0 points over B)");
  for (const bad of [null, undefined, "", "the first", 4, { goal: "shape" }, { goal: "shape", lead: "2", over: "B" }, { goal: "", lead: 1, over: "B" }]) assert.equal(decidedOf(bad), null, JSON.stringify(bad));
  // the run stores the record, and the card words it where it is shown
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /by: "run", of: x\.options\.length, decided: decidedRecord\(dec\) \}\)/);
  assert.match(app, /setFloorDecided\(decidedRecord\(dec\)\)/);
  assert.match(app, /decided: decidedBy\(ranked\.points, ranked\.order\)\?\.words \?\? decidedWords\(floorDecided\)/);
  assert.ok(!/decided: dec\?\.words/.test(app), "no words go into the record");
});

// ------------------------------------------------------------------------------------------- the long texts --
// German beside the English (stc.text's long_de.json, handed by GET /api/texts as `long`), shown while a text is the
// English the German was written for (texts/long.ts). The tables here are made by hand, so these tests hold the rule
// and the places, not the wording; the wording's completeness is the server's test (test_studio_longtexts.py).
import { COST_TITLES, howOf, lineOf } from "../src/studio/criteria";
import { cellSaid, longSaid, numberDe, paraSaid, poolSaid, sentenceSaid } from "../src/texts/long";
import { Para } from "../src/ui/BriefPanel";

const HALL = "A hall is at most **1.725 m** wide.";
const NFA = "The sum of the floor areas of all rooms, in m².";
const SHARE = "The floor area of the halls divided by the net floor area. Target: at most **15 %**.";
const INTRO = "This file holds the criteria a plan must meet.";
const ROOMS = "The types of room and zone a plan may hold.";
const poolOf = (step: "floor" | "apartments", id: string) => POOL[step].find((c) => c.id === id)!;
const LONG = {
  en: {
    "criteria/min-room-area": AREA, "criteria/max-hall-width": HALL, "measures/net-floor-area": NFA, "measures/hall-share": SHARE,
    "intro/criteria/0": INTRO, "paras/criteria/0": ROOMS,
    "pool/line/shape": poolOf("floor", "shape").line, "pool/how/shape": poolOf("floor", "shape").how, "pool/how/north": poolOf("apartments", "north").how,
    "pool/cost/run": COST_TITLES.run,
  },
  de: {
    "criteria/min-room-area": "Jeder Raum hat mindestens die Mindestfläche der Tabelle.", "criteria/max-hall-width": "Ein Flur ist höchstens **1,725\u00a0m** breit.",
    "measures/net-floor-area": "Die Summe der Flächen aller Räume, in m².", "measures/hall-share": "Die Fläche der Flure geteilt durch die Nettoraumfläche. Ziel: höchstens **15\u00a0%**.",
    "intro/criteria/0": "Diese Datei enthält die Kriterien.", "paras/criteria/0": "Die Raum- und Zonentypen eines Grundrisses.",
    "pool/line/shape": "kompakt, wenige Ecken", "pool/how/shape": "je Wohnung der Mittelwert", "pool/how/north": "der Anteil der Wohnungen; wartet auf die Himmelsrichtung",
    "pool/cost/run": "Wird beim Lauf gerechnet.",
  },
  cells: { Type: "Typ", Allowed: "Zulässig", "Min. area (m²)": "Mindestfläche (m²)", "Living room": "Wohnzimmer", yes: "ja", no: "nein", any: "beliebig" },
};
const handLong = () => { handTables(); setServerTables({ ...serverTablesNow(), long: LONG }); };
import { serverTables as tablesOf } from "../src/texts/server";
const serverTablesNow = () => tablesOf("de")!;

test("the long texts' rule: German while the text is the standard's English, spaces aside; a number changed keeps the German with the line's number; reworded, own or without a table: as written; English untouched", () => {
  handTables();
  assert.equal(longSaid("criteria/max-hall-width", HALL, "de"), HALL, "tables without long texts: as written");
  handLong();
  assert.equal(longSaid("criteria/max-hall-width", HALL, "de"), "Ein Flur ist höchstens **1,725\u00a0m** breit.");
  assert.equal(longSaid("criteria/max-hall-width", "A hall  is at most\n**1.725 m** wide. ", "de"), "Ein Flur ist höchstens **1,725\u00a0m** breit.", "spaces and line breaks do not count");
  assert.equal(longSaid("criteria/max-hall-width", HALL, "en"), HALL, "an English page shows the file");
  assert.equal(sentenceSaid("criteria", "max-hall-width", "A hall is at most **2.5 m** wide.", "de"), "Ein Flur ist höchstens **2,5\u00a0m** breit.", "the number is the line's own");
  assert.equal(sentenceSaid("measures", "hall-share", SHARE.replace("15 %", "20 %"), "de"), "Die Fläche der Flure geteilt durch die Nettoraumfläche. Ziel: höchstens **20\u00a0%**.");
  const reworded = "A hall is never wider than **1.725 m**.";
  assert.equal(sentenceSaid("criteria", "max-hall-width", reworded, "de"), reworded, "a reworded sentence is shown as written");
  assert.equal(sentenceSaid("criteria", "max-hall-width", "A hall is at most 1.725 m wide.", "de"), "A hall is at most 1.725 m wide.", "a number taken out of its bold is another sentence");
  assert.equal(sentenceSaid("criteria", "pantry-near-kitchen", HALL, "de"), HALL, "a line of the project has no German");
  assert.equal(sentenceSaid("criteria", null, HALL, "de"), HALL);
  assert.equal(sentenceSaid("goals", "max-hall-width", HALL, "de"), HALL, "the key is the file's");
  assert.equal(numberDe("3.75 m"), "3,75\u00a0m");
  assert.equal(numberDe("90"), "90");
  // a paragraph is found by its words among its file's
  assert.equal(paraSaid("criteria", "intro", INTRO, "de"), "Diese Datei enthält die Kriterien.");
  assert.equal(paraSaid("criteria", "paras", ROOMS, "de"), "Die Raum- und Zonentypen eines Grundrisses.");
  assert.equal(paraSaid("criteria", "paras", INTRO, "de"), INTRO, "an intro is no paragraph between the lines");
  assert.equal(paraSaid("goals", "intro", INTRO, "de"), INTRO, "nor another file's");
  assert.equal(paraSaid("criteria", "intro", INTRO + " And more.", "de"), INTRO + " And more.");
  assert.equal(paraSaid("criteria", "intro", INTRO, "en"), INTRO);
  // the table's cells: a word by the table, a number with a decimal comma, anything else as written
  assert.deepEqual(["Type", "Living room", "yes", "any", "8.5", "0-1", "1+", "Winter garden", "-"].map((c) => cellSaid(c, "de")), ["Typ", "Wohnzimmer", "ja", "beliebig", "8,5", "0-1", "1+", "Winter garden", "-"]);
  assert.deepEqual(["Type", "yes", "8.5"].map((c) => cellSaid(c, "en")), ["Type", "yes", "8.5"]);
  // the pool
  const shape = poolOf("floor", "shape");
  assert.equal(poolSaid("line", "shape", shape.line, "de"), "kompakt, wenige Ecken");
  assert.equal(poolSaid("line", "shape", shape.line, "en"), shape.line);
  assert.equal(poolSaid("how", "structure", poolOf("floor", "structure").how, "de"), poolOf("floor", "structure").how, "no German yet: English");
});

test("the long texts in the brief's lists: a standard sentence in German with its numbers as the chips, a reworded sentence and an own line as written, the table's words and its paragraph; the editor keeps the file's English", () => {
  handLong();
  const en = briefFile("criteria", ["min-room-area", "max-hall-width", "pantry-near-kitchen"]);
  assert.ok(en.includes(AREA) && en.includes("A hall is at most ") && !en.includes("Jeder Raum"), "English as before");
  german(() => {
    const de = briefFile("criteria", ["min-room-area", "max-hall-width", "pantry-near-kitchen", "window-habitable"]);
    assert.ok(de.includes("Jeder Raum hat mindestens die Mindestfläche der Tabelle.") && !de.includes(AREA));
    assert.ok(de.includes("Ein Flur ist höchstens ") && de.includes(">1,725\u00a0m</button>"), "the number chip reads as the German sentence writes it");
    assert.ok(de.includes("Every apartment of ") && de.includes("Every living room has a window."), "a project's own line, and a sentence that is not the standard's, as written");
    const ms = briefFile("measures", ["net-floor-area", "hall-share"]);
    assert.ok(ms.includes("Die Summe der Flächen aller Räume, in m²."));
    assert.ok(ms.includes("The floor area of the halls divided by the net floor area, at most ") && ms.includes(">20 %</button>"), "reworded: as written, its number as the file has it");
    const table = renderToStaticMarkup(createElement(Para, { file: "criteria", text: "| Type | Allowed | Min. area (m²) | Depth |\n|---|---|---|---|\n| Living room | [x] | 14.5 | any |\n| Winter garden | [ ] | 6 | - |" }));
    assert.deepEqual([...table.matchAll(/<t[hd]>([^<]*)<\/t[hd]>/g)].map((m) => m[1]), ["Typ", "Zulässig", "Mindestfläche (m²)", "Depth", "Wohnzimmer", "ja", "14,5", "beliebig", "Winter garden", "nein", "6", "-"]);
    assert.equal(renderToStaticMarkup(createElement(Para, { file: "criteria", text: ROOMS })), '<p class="bp-para">Die Raum- und Zonentypen eines Grundrisses.</p>');
    assert.equal(renderToStaticMarkup(createElement(Para, { file: "criteria", text: "Our own note." })), '<p class="bp-para">Our own note.</p>');
  });
  const panel = readFileSync(new URL("../src/ui/BriefPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /about && f\.intro\.map\(\(p, i\) => <p key=\{i\} className="bp-intro">\{paraSaid\(file, "intro", p\)\}<\/p>\)/, "'about this file' through the same rule");
  assert.match(panel, /sentence0=\{editSource\(it\)\.sentence\}/, "the editor of a line shows and saves the file's English");
  assert.match(panel, /value=\{own\[index\] \?\? sg\.b\} shown=\{sg\.b\}/, "a chip edits the file's number, shows the sentence's");
});

test("the long texts elsewhere: behind a measure's info button, a criterion's one line and 'How it is measured' on the step cards, what waits to be built, a cost's tooltip", () => {
  handLong();
  // the info section of a measure's card (NumbersPanel's howOf; the panel imports styles, so its line is read here)
  const numbers = readFileSync(new URL("../src/ui/NumbersPanel.tsx", import.meta.url), "utf8");
  assert.match(numbers, /text: typeof raw === "string" && raw\.trim\(\) \? plain\(sentenceSaid\("measures", r\.id, raw\)\) : null/);
  const plainOf = (x: string) => x.replace(/\*\*([^*]+)\*\*/g, "$1");
  const measureHow = (id: string, text: string) => plainOf(sentenceSaid("measures", id, text));
  assert.equal(measureHow("net-floor-area", NFA), NFA);
  assert.match(stepCard("floor"), /<b>Shape:<\/b> per apartment the mean of compactness/);
  assert.equal(COST_TITLES.run, LONG.en["pool/cost/run"]);
  german(() => {
    assert.equal(measureHow("net-floor-area", NFA), "Die Summe der Flächen aller Räume, in m².");
    assert.equal(measureHow("hall-share", SHARE.replace("15 %", "12.5 %")), "Die Fläche der Flure geteilt durch die Nettoraumfläche. Ziel: höchstens 12,5\u00a0%.");
    assert.equal(measureHow("net-floor-area", "Our own way to count it."), "Our own way to count it.");
    const de = stepCard("floor");
    assert.match(de, /<b>Zuschnitt:<\/b> je Wohnung der Mittelwert/);
    assert.match(de, /<span class="gt">kompakt, wenige Ecken<\/span>/);
    assert.match(de, /<b>Tragwerk:<\/b> [a-z]/, "a text without German stays English");
    assert.match(stepCard("apartments"), /Keine reinen Nordräume \(wartet auf die Himmelsrichtung\)/, "what a criterion waits for is the German's part after the semicolon");
    assert.equal(COST_TITLES.run, "Wird beim Lauf gerechnet.");
    assert.match(COST_TITLES.stored, /^[a-z ]*\b(the|is|a|of)\b/i, "a cost without German as the registry has it");
    assert.equal(lineOf(poolOf("floor", "shape")), "kompakt, wenige Ecken");
    assert.equal(howOf(poolOf("floor", "shape")), "je Wohnung der Mittelwert");
    assert.equal(poolOf("floor", "shape").line, LONG.en["pool/line/shape"], "the registry itself stays English");
    assert.ok(addList("floor", M({ structure: 100 }), "kompakt").some((g) => g.items.some((c) => c.id === "shape")), "the search finds a criterion by its German line");
  });
  assert.equal(lineOf(poolOf("floor", "shape")), poolOf("floor", "shape").line);
  handTables();                                            // the tables of the tests above, without long texts
});

test("the German long texts use the words the page shows: the measure a goal names by its German title, the table's column and its ja / nein, a wall jog, a switched line", () => {
  const long = JSON.parse(readFileSync(new URL("../../../../stc/src/stc/text/long_de.json", import.meta.url), "utf8")).texts as Record<string, string>;
  assert.ok(long["goals/little-hall-area"].includes(`des Kennwerts ${fileLineName("hall-share", "Circulation share", "de")} `), "the goal names the measure as its row is titled");
  // the room types paragraph speaks of the column as the table draws it: its head, and a tick box as ja / nein
  german(() => {
    const table = renderToStaticMarkup(createElement(Para, { file: "criteria", text: "| Type | Allowed |\n|---|---|\n| Living room | [x] |\n| WC | [ ] |" }));
    assert.match(table, /<td>ja<\/td>/);
    assert.match(table, /<td>nein<\/td>/);
  });
  assert.ok(long["paras/criteria/0"].includes(`Ein Typ mit „ja“ in der Spalte ${long["cell/Allowed"]} darf gezeichnet werden, ein Typ mit „nein“ nicht.`));
  assert.ok(long["paras/criteria/0"].includes("„Min. area, 4-5 rooms“"), "a column a project adds is written, read and shown in English");
  assert.equal(cellSaid("Min. area, 4-5 rooms", "de"), "Min. area, 4-5 rooms");
  assert.equal(DE.names.criterion["no-wall-jog"], "Keine Wandversprünge");
  assert.equal(DE.names.rule.JOG, "Kein Wandversprung");
  const all = Object.values(long).join(" ") + JSON.stringify(DE);
  assert.ok(!/Wandvers[aä]tz|eingeschaltet|ausgeschaltet|IN114|IN135|T025/.test(all));
  assert.ok(long["pool/how/structure"].startsWith("das trainierte Tragwerksmodell "));
});
