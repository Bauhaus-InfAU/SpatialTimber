// The German of the Options panel (texts/options.ts): English reads as before, German says each sentence whole, and
// the logic's words follow the language shown at the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { missingGerman, setLang, textsIn } from "@spatialtimber/ui/lang";
import { SRC, scanFile } from "../tools/germanScan";
import { OPTIONS } from "../src/texts/options";
import { scoreWords } from "../src/building/ranking";
import type { OptionScore } from "../src/building/ranking";
import { APT_MEASURES, APT_SECTIONS, FLOOR_MEASURES, FLOOR_SECTIONS, aptMeasures, floorMeasures, generatedRows, optionChips } from "../src/studio/options";
import type { AptRow, FloorRow } from "../src/studio/options";
import { DensitySwitch, orderWords } from "../src/ui/OptionsPanel";

const score: OptionScore = {
  index: 0,
  her: { combo: 0, rank: 0, score: 1 },
  apartments: 21,
  furnishable: { available: true, apartments: 21, yes: 19, maybe: 1, none: 1, share: 0.9, not_yes: [{ storey: 2, unit: "f2-313", type: "1r", verdict: "maybe" }] },
  shape: { value: 0.92, parts: { compact: 0.95, corners: 0.9, facade: 0.88, depth: 0.91 }, weakest: { compact: 0, corners: 0, facade: 0, depth: 0, storey: 1, unit: "f1-03", type: "2r", value: 0.8 } },
  structure: { state: "done", value: 0.47, outline: { max_util: 5.51, p99_util: 1.2 }, engine: "standin" },
  total: 0.666,
  rank: 1,
};
const apt: AptRow = { id: "J7/F1-04/A", label: "J7-A", line: "", tags: [], inUse: false, drawable: true, why: null, mirrored: false, score: 80.4, daylight: 0.754, efficiency: 0.9, unmet: 0 };

test("the Options panel's table has its German, and its files carry no English of their own", () => {
  assert.deepEqual(missingGerman(OPTIONS), []);
  for (const f of ["studio/options.ts", "ui/OptionsPanel.tsx", "building/ranking.ts"]) assert.deepEqual(scanFile(path.join(SRC, f)).map((x) => `${f}:${x.line} ${x.rule}: ${x.text}`), []);
});

test("English reads as before", () => {
  const en = textsIn(OPTIONS, "en");
  assert.deepEqual(FLOOR_SECTIONS.map((s) => s.name), ["Generated", "This project", "History"]);
  assert.deepEqual(APT_SECTIONS.map((s) => s.name), ["Archive", "Generated", "This project", "History"]);
  assert.deepEqual(FLOOR_MEASURES.map((m) => [m.label, m.title]), [
    ["all", "The rank's total: furnishable, shape and structure weighted. Click for the ranked order."],
    ["furn.", "Sort by furnishable: the apartments with an interior in the archive"],
    ["shape", "Sort by shape"],
    ["struct.", "Sort by structure"],
  ]);
  assert.deepEqual(APT_MEASURES.map((m) => [m.label, m.short, m.title]), [
    ["Furnishability", "furn.", "Sort by furnishability: the furniture score, 0 to 100"],
    ["Daylight", "daylight", "Sort by daylight: the share of the floor in daylight"],
    ["Efficiency", "effic.", "Sort by efficiency: the share of the floor that is rooms, not hall"],
  ]);
  assert.deepEqual(["rank", "furnishable", "shape", "structure"].map((k) => en.floorBar(k)), ["all", "furn.", "shape", "struct"]);
  const w = scoreWords(score);
  assert.deepEqual(w.map((x) => [x.label, x.value]), [["furnishable", "19/21"], ["shape", "92"], ["structure", "47"]]);
  assert.equal(w[0].title, "19 of 21 apartments have an interior in the archive for exactly their arrangement, 1 only for their outline (maybe), 1 none: f2-313 (1r, maybe)");
  assert.equal(w[1].title, "shape 92 of 100: compact 95, corners 90, facade per room 88, depth 91; weakest f1-03 (2r) 80");
  assert.equal(w[2].title, "structure 47 of 100 from the surrogate on the bare subdivision: highest load 5.51, typical (99 %) 1.20 (stand-in engine, not the surrogate)");
  assert.equal(scoreWords({ ...score, structure: { state: "pending", value: null, queue: 3 } })[2].title, "structure: computing (3 ahead)");
  assert.deepEqual(scoreWords({ ...score, structure: { state: "failed", value: null, error: "boom" } })[2], { key: "structure", label: "structure", value: "n/a", title: "structure not available: boom", weak: false });
  assert.equal(scoreWords({ ...score, shape: { value: null, parts: null, weakest: null } })[1].title, "no apartments");
  const row: FloorRow = { id: "G1-1", label: "G1-1", line: "", tags: [], index: 0, score, inUse: false };
  assert.deepEqual(floorMeasures(row).map((m) => [m.label, m.text]), [["all", "0.67"], ["furn.", "19/21"], ["shape", "92"], ["struct.", "47"]]);
  assert.equal(floorMeasures(row)[0].title, "the rank's total: furnishable, shape and structure weighted");
  const rec: FloorRow = { id: "S2", label: "S2", line: "", tags: [], inUse: false, recorded: { total: 0.66, furnishable: 0.5, shape: 0.92, structure: 0.7 } };
  assert.deepEqual(floorMeasures(rec).map((m) => [m.text, m.title]), [["0.66", "the rank's total when this floor plan was taken"], ["50", "furnishable when it was taken, of 100"], ["92", "shape when it was taken, of 100"], ["70", "structure when it was taken, of 100"]]);
  assert.deepEqual(aptMeasures(apt).map((m) => [m.label, m.text, m.title]), [
    ["Furnishability", "80 / 100", "the furniture score of its rooms, 0 to 100"],
    ["Daylight", "75 % daylit", "the share of its floor within reach of daylight"],
    ["Efficiency", "90 % rooms", "the share of its floor that is rooms, not hall"],
  ]);
  assert.equal(generatedRows([{ key: "G1-1" }, { key: "G1-2" }] as never, new Map(), [], null, null)[1].line, "option 2 of 2");
  assert.equal(orderWords("best"), "best first (the best is certain; the others' structure scores still coming)");
  assert.equal(orderWords("scoring"), "best first so far (ranking ...)");
  assert.equal(orderWords("none"), "in the generator's order");
  const chips = optionChips(true, { kind: "apartment", apartment: "F1-04" }, { label: "floor plan G3-3" }, true);
  assert.deepEqual(chips.map((c) => [c.label, c.title]), [["Options F1-04", "Options is open on the interior options of apartment F1-04"], ["plan G3-3", "Picked in Options, not applied: floor plan G3-3"]]);
  assert.equal(optionChips(true, { kind: "floor" }, { label: "floor plan G3-3" })[1].title, "Previewed in Options, not applied: floor plan G3-3");
  assert.equal(optionChips(true, { kind: "floor" }, null)[0].title, "Options is open on the floor plan options of the building in use");
  assert.equal(en.tag("filled before"), "filled before");
  assert.equal(en.floorCountRanked(32, en.order("ranked")), "32 floor plans, best first");
  assert.equal(en.floorCountSorted(32, "furn."), "32 floor plans, the highest furn. first");
  assert.equal(en.apartmentLead("1r · 38.9 m²"), "1r · 38.9 m² · its interiors. Point at one to see it in the apartment, click to pick it; applying one makes only Walls out of date.");
  assert.equal(en.apartmentLead(""), "its interiors. Point at one to see it in the apartment, click to pick it; applying one makes only Walls out of date.");
  assert.equal(en.emptyApt("archive"), "No interior from the archive was placed in this apartment yet: Fill places one.");
  assert.equal(en.criteriaNotMet(2), "2 criteria not met");
  assert.equal(en.thumbLabel("G1-2", 1), "Floor plan G1-2, floor 1");
  // the panel's lines of the page
  assert.equal(en.panel, "Options");
  assert.equal(en.letGoNote(en.floorPlanOf("G1-2")), "The pick of floor plan G1-2 was let go.");
  assert.equal(en.aptLine("1r", 38.94), "1r · 38.9 m²");
  assert.equal(en.fillNote(4), "The fill found 4 complying for this shape.");
  assert.equal(en.markDesign("J9-A"), "Preview · J9-A");
  assert.equal(en.markFloor("G1-2"), "Preview · G1-2 · not applied");
  assert.equal(`${en.footPicked} ${en.footDesign} ${en.footStays}`, "is picked, not applied. Apply puts it in the apartment: only Walls is out of date. The design in use stays in History.");
  assert.deepEqual([en.apply, en.applyTitle, en.letGo, en.letGoTitle], ["Apply", "Make it the design (Enter)", "Let go", "Drop the pick: the plan shows the design in use again (Esc)"]);
  const sw = renderToStaticMarkup(createElement(DensitySwitch, { value: "table", onChange: () => {}, of: "apartment" }));
  assert.match(sw, /aria-label="How the interiors are listed"/);
  assert.match(sw, />Tiles<\/button>.*>Table<\/button>/);
});

test("German says each sentence whole, in the glossary's words; the logic follows the language shown", () => {
  const de = textsIn(OPTIONS, "de");
  assert.equal(de.panel, "Varianten");
  assert.deepEqual(["rank", "furnishable", "shape", "structure"].map((k) => de.floorHead(k as never)), ["ges.", "möbl.", "Zuschn.", "Trag."]);
  assert.equal(de.aptLine("2r", 72.45), "2 Zi. · 72,5 m²");
  assert.equal(de.total(0.666), "0,67");
  assert.equal(de.letGoNote(de.floorPlanOf("G1-2")), "Die Auswahl von Geschossgrundriss G1-2 wurde aufgehoben.");
  assert.equal(de.floorCountRanked(1, de.order("ranked")), "1 Geschossgrundriss, der beste zuerst");
  assert.equal(de.criteriaNotMet(1), "1 Kriterium nicht erfüllt");
  // the tools' public names stay English in German
  assert.equal(de.whereGenerator, "Layout Generator");
  assert.match(de.emptyApt("generated"), /Layout Generator/);
  try {
    setLang("de");
    assert.deepEqual(APT_SECTIONS.map((s) => s.name), ["Archiv", "Generiert", "Dieses Projekt", "Verlauf"]);
    assert.deepEqual(FLOOR_MEASURES.map((m) => m.label), ["ges.", "möbl.", "Zuschn.", "Trag."]);
    assert.deepEqual(APT_MEASURES.map((m) => m.label), ["Möblierbarkeit", "Belichtung", "Flächeneffizienz"]);
    const w = scoreWords(score);
    assert.deepEqual(w.map((x) => x.label), ["Möblierbarkeit", "Zuschnitt", "Tragwerk"]);
    assert.equal(w[0].title, "19 von 21 Wohnungen haben im Archiv einen Grundriss für genau ihren Zuschnitt, 1 nur für ihren Umriss (bedingt), 1 keinen: f2-313 (1 Zi., bedingt)");
    assert.equal(w[1].title, "Zuschnitt 92 von 100: Kompaktheit 95, Ecken 90, Fassade je Raum 88, Tiefe 91; schwächste Wohnung f1-03 (2 Zi.) 80");
    assert.equal(w[2].title, "Tragwerk 47 von 100 aus dem Tragwerksmodell für die Aufteilung ohne Grundrisse: höchste Ausnutzung 5,51, typische Spitzenausnutzung (99 %) 1,20 (Ersatzverfahren, nicht das Tragwerksmodell)");
    assert.deepEqual(aptMeasures(apt).map((m) => m.text), ["80 / 100", "75 % belichtet", "90 % Räume"]);
    assert.equal(generatedRows([{ key: "G1-1" }] as never, new Map(), [], null, null)[0].line, "Variante 1 von 1");
    assert.equal(orderWords("failed"), "in der Reihenfolge des Generators (die Rangfolge ist fehlgeschlagen)");
    const chips = optionChips(true, { kind: "floor" }, { label: "Geschossgrundriss G3-3" }, true);
    assert.deepEqual(chips.map((c) => [c.label, c.title]), [["Geschossgrundrisse", "Varianten zeigt die Geschossgrundrisse des verwendeten Gebäudes"], ["Geschossgrundriss G3-3", "In Varianten gewählt, nicht übernommen: Geschossgrundriss G3-3"]]);
    // what the studio agent reads stays English
    assert.match(chips[0].words, /^The architect has Options open on the floor plan options/);
    // a row's tag keeps its id; the panel says it in German
    assert.deepEqual(generatedRows([{ key: "G1-1" }] as never, new Map(), [{ id: "S1", key: "G1-1" }] as never, null, "S1")[0].tags, ["in use"]);
    assert.equal(de.tag("in use"), "verwendet");
    assert.equal(de.tag("in archive"), "in archive", "a word of another part passes through");
    // (a component drawn to a string reads English whatever is set: ui's useLang answers "en" there; its German is the table's)
    assert.deepEqual([de.densityFloorPlans, de.plans, de.table], ["Darstellung der Geschossgrundrisse", "Pläne", "Tabelle"]);
    // beside a plan row's bars a score there is none of is a dash in German (the word leads the tooltip); English as before
    assert.deepEqual([de.notAvailableBar, de.notAvailableWhy("kein Archiv"), de.notAvailableWhy("")], ["–", "entfällt: kein Archiv", "entfällt"]);
    assert.deepEqual([textsIn(OPTIONS, "en").notAvailableBar, textsIn(OPTIONS, "en").notAvailableWhy("no archive"), textsIn(OPTIONS, "en").notAvailable], ["n/a", "no archive", "n/a"]);
    // the tables' lead heads
    assert.deepEqual([textsIn(OPTIONS, "en").planHead, de.planHead, textsIn(OPTIONS, "en").interiorHead, de.interiorHead], ["plan", "Plan", "interior", "Grundriss"]);
  } finally {
    setLang("en");
  }
  assert.equal(FLOOR_SECTIONS[2].name, "History");
});
