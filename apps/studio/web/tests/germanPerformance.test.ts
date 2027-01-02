// The German of the Performance panel (texts/performance.ts): English reads as before, German says each sentence
// whole, a line is named in German by its id, and a word of the server's unit spec is said by its code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { PERF as T, dative, dot, lineName, nw, pw, roomSaid, specWord, targetSaid, typeSaid, unitSaid, unitsBound } from "../src/texts/performance";
import { setServerTables } from "../src/texts/server";
import { MAIN_NAMES, MATERIAL_HOW, MEASURES_HINT, QUALITY_NAMES, materialHow } from "../src/studio/perfPanel";
import { FIT_HOW } from "../src/ui/PerfPanel";
import { INFO_LABEL } from "../src/ui/MeasureInfo";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

test("the numbers: English as the panel always wrote them, German with its comma and its grouping", () => {
  assert.equal(nw(87, "en"), "87");
  assert.equal(nw(2.44, "en"), "2.4");
  assert.equal(nw(0.316, "en"), "0.32");
  assert.equal(nw(1234, "en"), "1234");
  assert.equal(nw(2.44, "de"), "2,4");
  assert.equal(nw(0.316, "de"), "0,32");
  assert.equal(nw(1234, "de"), "1234");      // ui groups from five digits on
  assert.equal(nw(12345, "de"), "12.345");
  assert.equal(pw(0.417, "en"), "41.7 %");
  assert.equal(pw(0.417, "de"), "41,7 %");
  assert.equal(pw(0.02, "de"), "2 %");
  assert.equal(dot("0.16 to 2.5", "en"), "0.16 to 2.5");
  assert.equal(dot("0.16 to 2.5", "de"), "0,16 to 2,5");
});

test("the table: English as it was written in the files, German whole", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.general, "General");
  assert.equal(de.general, "Allgemein");
  assert.equal(en.programAndStructure, "Program and structure");
  assert.equal(de.programAndStructure, "Programm und Tragwerk");
  assert.equal(en.quality, "Architectural quality");
  assert.equal(de.quality, "Architektonische Qualität");
  assert.equal(en.generalSummary("1,240 m²", "18"), "1,240 m² gross · 18 apts");
  assert.equal(de.generalSummary("1.240 m²", "18"), "1.240 m² brutto · 18 Whg.");
  assert.equal(en.m2(1240.4), "1,240 m²");
  assert.equal(de.m2(12400.4), "12.400 m²");
  assert.equal(en.rowGross(1), "Gross floor area, 1 storey");
  assert.equal(en.rowGross(4), "Gross floor area, 4 storeys");
  assert.equal(de.rowGross(4), "Bruttogrundfläche, 4 Geschosse");
  assert.equal(en.fitLine(18, 0.92, { valid: 16, apartments: 18 }, "; "), "18 apartments drawn; mix 92 % of the goal; 16 of 18 interiors meet the criteria");
  assert.equal(de.fitLine(18, 0.92, { valid: 16, apartments: 18 }, "; "), "18 Wohnungen gezeichnet; Wohnungsmix 92 % des Ziels; 16 von 18 Grundrissen erfüllen die Kriterien");
  assert.equal(en.fitLine(1, null, null, ", "), "1 apartments drawn, mix not comparable; the interiors: Apartments fills this");
  assert.equal(de.fitLine(1, null, null, ", "), "1 Wohnung gezeichnet, Wohnungsmix nicht vergleichbar; die Grundrisse folgen mit dem Schritt Wohnungen");
  assert.equal(en.structureLine(0.1649, "3 small spots above the limit", "outlines only", false), "16 % used on average, 3 small spots above the limit (outlines only); outdated, Walls runs it again");
  assert.equal(de.structureLine(0.1649, "nichts über der Grenze", "after walls left out", true), "16 % Ausnutzung im Mittel, nichts über der Grenze (nach entfallenen Wänden)");
  assert.equal(
    en.materialLine({ outM: 12.34, interiorM: 80, timberM3: 41.6, wallM: 67.66 }, { out: 3, all: 20 }),
    "12.3 m of 80.0 m interior wall taken out, 3 of 20 pieces; 42 m³ of timber in the 67.7 m of wall that stay.",
  );
  assert.equal(
    de.materialLine({ outM: 12.34, interiorM: 80, timberM3: 41.6, wallM: 67.66 }, { out: 3, all: 20 }),
    "12,3 m von 80,0 m Innenwand entfallen, 3 von 20 Wandabschnitten; 42 m³ Holz in den 67,7 m Wand, die bleiben.",
  );
  assert.equal(en.materialLine({ outM: null, interiorM: null, timberM3: 41.6, wallM: 67.66 }, null), "42 m³ of timber in the 67.7 m of wall that stay.");
  assert.equal(en.runLater(true), "after Floor: the building changed since this subdivision was made; its structure run is shown again once Floor is made on the new building.");
  assert.equal(en.runLater(false), "after Floor: the building changed since this subdivision was made; its fill is shown again once Floor is made on the new building.");
  assert.equal(en.moreMeasures(4), "More measures (4)");
  assert.equal(de.moreMeasures(4), "Weitere Kennwerte (4)");
  assert.equal(en.statusSeveral(9, 21, 2), "9/21 designed · measuring 2");
  assert.equal(de.statusSeveral(9, 21, 2), "9/21 entworfen · 2 werden gemessen");
  assert.equal(de.statusSeveral(9, 21, 1), "9/21 entworfen · 1 wird gemessen");
  assert.equal(en.qualitySummary("9/21 designed", 7), "9 of 21 designed · 7 analyses");
  assert.equal(de.qualitySummary("9/21 entworfen", 1), "9 von 21 entworfen · 1 Analyse");
  assert.equal(en.naTail(1), " · 1 does not apply");
  assert.equal(en.naTail(3), " · 3 do not apply");
  assert.equal(de.naTail(3), " · 3 nicht anwendbar");
  assert.equal(en.naTail(0), "");
  assert.equal(en.allMeet(9, "F1-04 87", ""), "9 of 9 meet · worst F1-04 87");
  assert.equal(de.allMeet(9, "F1-04 87", ""), "9 von 9 erfüllt · schlechtester Wert F1-04 87");
  assert.equal(en.someMiss(2, 9, { kind: "below", words: "60" }, "worst F1-04 50", ""), "2 of 9 below 60 · worst F1-04 50");
  assert.equal(de.someMiss(2, 9, { kind: "below", words: "60" }, "schlechtester Wert F1-04 50", ""), "2 von 9 unter 60 · schlechtester Wert F1-04 50");
  assert.equal(en.someMiss(2, 9, { kind: "outside", words: "1 to 2" }, "x", ""), "2 of 9 outside the target · x");
  assert.equal(de.someMiss(2, 9, { kind: "outside", words: "1 bis 2" }, "x", ""), "2 von 9 außerhalb des Ziels · x");
  assert.equal(en.roomsInApartments(1, 1, "F1-04", ""), "1 room in 1 apartment · F1-04");
  assert.equal(de.roomsInApartments(3, 2, "F1-04, F1-05", ""), "3 Räume in 2 Wohnungen · F1-04, F1-05");
  assert.equal(en.checkValid(7, 9, "F1-04", 2), "7 of 9 valid · F1-04 · 2 not judged");
  assert.equal(de.checkValid(7, 9, "", 2), "7 von 9 gültig · 2 nicht bewertet");
  assert.equal(en.unitsYes(0, 4, "rooms", "with unlit floor"), "none of 4 rooms with unlit floor");
  assert.equal(en.unitsYes(2, 4, "rooms", "with unlit floor"), "2 of 4 rooms with unlit floor");
  assert.equal(de.unitsYes(2, 4, "Räume", "mit unbelichteter Fläche"), "2 von 4 Räumen mit unbelichteter Fläche");
  assert.equal(en.unitsAllMeet(4, "rooms", "at most 2.5", ""), "all 4 rooms meet at most 2.5");
  assert.equal(de.unitsAllMeet(4, "Räume", "höchstens 2,5", ""), "alle 4 Räume erfüllen höchstens 2,5");
  assert.equal(de.unitsAllMeet(1, "Raum", "höchstens 2,5", ""), "1 Raum erfüllt höchstens 2,5");
  assert.equal(en.unitsMiss(1, 4, "rooms", { kind: "above", words: "2.5" }, ""), "1 of 4 rooms above 2.5");
  assert.equal(de.unitsMiss(1, 4, "Räume", { kind: "above", words: "2,5" }, ""), "1 von 4 Räumen über 2,5");
  assert.equal(en.namedTail("worst", "F1-04 Living room: 50"), " · worst F1-04 Living room: 50");
  assert.equal(de.namedTail("highest", "F1-04 Wohnzimmer: 50"), " · höchster Wert F1-04 Wohnzimmer: 50");
  assert.equal(de.unitsEnd("lowest", "F1-01 Kinderzimmer 1: 2 Türen", "21 Schlafräume"), "niedrigster Wert F1-01 Kinderzimmer 1: 2 Türen · 21 Schlafräume");
  // a number and its unit stay together in German (a no-break space); English as it is
  assert.equal(unitsBound("höchster Wert F1-01: 0,32 m/m²", "de"), "höchster Wert F1-01: 0,32\u00a0m/m²");
  assert.equal(unitsBound("14 von 14 Fluren mit Fläche jenseits von 3,75 m", "de"), "14 von 14 Fluren mit Fläche jenseits von 3,75\u00a0m");
  assert.equal(unitsBound("niedrigster Wert F1-01 Schlafzimmer: 2 Türen", "de"), "niedrigster Wert F1-01 Schlafzimmer: 2\u00a0Türen");
  assert.equal(unitsBound("81 %", "de"), "81\u00a0%");
  assert.equal(unitsBound("9 von 35 Räumen mit unbelichteter Fläche", "de"), "9 von 35 Räumen mit unbelichteter Fläche");
  assert.equal(unitsBound("7 of 23 apartments above 15 %, 0.32 m/m²", "en"), "7 of 23 apartments above 15\u00a0%, 0.32\u00a0m/m²");
  assert.equal(en.dotAgainst("good", "at most 12 %"), "good against the target: at most 12 %");
  assert.equal(de.dotAgainst("ok", "höchstens 12 %"), "in Ordnung gegenüber dem Ziel: höchstens 12 %");
  assert.equal(en.dotNotJudged(false, null), "not judged: the measures line states no threshold");
  assert.equal(en.dotNotJudged(true, null), "not judged: the target's unit does not match the value");
  assert.equal(en.targetHead("at most 12 %", "Design Knowledge"), "Target: at most 12 % (Design Knowledge)");
  assert.equal(de.targetHead("höchstens 12 %", "Design Knowledge"), "Ziel: höchstens 12 % (Entwurfsvorgaben)");
  assert.equal(en.asBriefed("2r"), "2r as briefed");
  assert.equal(de.drawnBriefed("2r", "3r"), `${typeSaid("2r", "de")} gezeichnet, ${typeSaid("3r", "de")} vorgegeben`);
  assert.equal(en.ventKind("through", ["N", "S"]), "through N S");
  assert.equal(de.ventKind("corner", ["N", "E"]), "über Eck N O");
  assert.equal(en.ventKind("none", []), "no facade");
  assert.equal(en.designState("d3", true, false), "d3 · draft");
  assert.equal(de.designState("d3", false, true), "d3 · Vorschau");
  assert.equal(en.designRequestOne("F1-04"), "Please start a design task for F1-04.");
  assert.equal(de.designRequestOne("F1-04"), "Bitte einen Entwurfsauftrag für F1-04 starten.");
  assert.equal(en.designRequest("floor 1", ["F1-01", "F1-02", "F1-03"]), "Please start design tasks for the apartments of floor 1 that have no design yet (F1-01, F1-02 and F1-03).");
  assert.equal(de.designRequest("Geschoss 1", ["F1-01", "F1-02"]), "Bitte Entwurfsaufträge für die Wohnungen starten, die noch keinen Entwurf haben (Bereich: Geschoss 1; F1-01 und F1-02).");
  assert.equal(en.analyticsRequest("Daylight", "the building"), "Please compute 'Daylight' for the building (an analytics task).");
  assert.equal(de.analyticsRequest("Belichtung", "das Gebäude"), "Bitte „Belichtung“ für das Gebäude berechnen (ein Analyseauftrag).");
  assert.equal(en.legendIssues("Daylight", 1), "Daylight: 1 apartment");
  assert.equal(en.legendIssues("Daylight", 0), "Daylight: no issues");
  assert.equal(de.legendIssues("Belichtung", 2), "Belichtung: 2 Wohnungen");
  assert.equal(en.legendCheck("Check", 0), "Check: all valid");
  assert.equal(de.legendCheck("Prüfung", 2), "Prüfung: 2 nicht gültig");
  assert.equal(en.issueTitle("F1-04", "unlit floor", true), "F1-04 · unlit floor: click selects the room for the chat, Shift adds");
});

test("every entry of the table has its German, and none says the English again where a sentence stands", () => {
  const en = textsIn(T, "en") as Record<string, unknown>, de = textsIn(T, "de") as Record<string, unknown>;
  const same = Object.keys(en).filter((k) => typeof en[k] === "string" && en[k] === de[k]);
  assert.deepEqual(same, ["material"]);      // "Material" is the same word in both
  for (const k of Object.keys(en)) assert.equal(typeof de[k], typeof en[k], k);
});

test("names by id: the standard's lines in German, a project's own line as its file names it", () => {
  assert.equal(lineName("hall-share", "Hall share", "en"), "Hall share");
  assert.equal(lineName("hall-share", "Hall share", "de"), "Fluranteil");
  assert.equal(lineName("zoning-paths", "x", "de"), "Trennung von Tag- und Schlafbereich");
  assert.equal(lineName("my-own-line", "Balcony depth", "de"), "Balcony depth");
  assert.equal(MAIN_NAMES["hall-share"], "Efficiency (circulation share)");
  assert.equal(QUALITY_NAMES["wet-rooms-outside-wall"], "Wet rooms ventilation");
  assert.equal(QUALITY_NAMES["no-such-line"], undefined);
  german(() => {
    assert.equal(MAIN_NAMES["hall-share"], "Flächeneffizienz (Fluranteil)");
    assert.equal(QUALITY_NAMES["wet-rooms-outside-wall"], "Lüftung der Nassräume");
    assert.equal(QUALITY_NAMES["daylight-depth"], "Belichtung");
  });
});

test("a row's unit, a target's words, a room and a type, in the language shown", () => {
  assert.equal(unitSaid("rooms", 1, "en"), "room");
  assert.equal(unitSaid("rooms", 3, "en"), "rooms");
  assert.equal(unitSaid("rooms", 1, "de"), "Raum");
  assert.equal(unitSaid("doors", 3, "de"), "Türen");
  assert.equal(unitSaid("door", 1, "de"), "Tür");
  assert.equal(unitSaid("widgets", 2, "de"), "widgets");
  assert.equal(dative("Räume"), "Räumen");
  assert.equal(dative("Bäder und WCs"), "Bädern und WCs");
  assert.equal(dative("Türen"), "Türen");
  assert.equal(targetSaid("at most 12 %", "en"), "at most 12 %");
  assert.equal(targetSaid("at most 12 %", "de"), "höchstens 12 %");
  assert.equal(targetSaid("at least 0.5", "de"), "mindestens 0,5");
  assert.equal(targetSaid("between 1 and 2", "de"), "zwischen 1 und 2");
  assert.equal(targetSaid("exactly 1", "de"), "genau 1");
  assert.equal(targetSaid("no walk-through rooms", "de"), "no walk-through rooms");
  assert.equal(roomSaid("Bedroom 2", "en"), "Bedroom 2");
  assert.notEqual(roomSaid("Bedroom 2", "de"), "Bedroom 2");
  assert.equal(typeSaid("2r", "en"), "2r");
  assert.notEqual(typeSaid("2r", "de"), "2r");
});

test("a word of the server's unit spec: said by its code in German, as sent in English and without a code", () => {
  const u = { unit: "room", units: "rooms", yes: "with unlit floor", no: "lit", codes: { units: { text: "rooms", code: "perf.spec.units.room", params: {} }, yes: { text: "with unlit floor", code: "perf.spec.x.yes", params: {} }, no: { text: "lit", code: null, params: {} } } };
  assert.equal(specWord(u, "units", "en"), "rooms");
  assert.equal(specWord(null, "units", "de"), null);
  assert.equal(specWord({ unit: null }, "unit", "de"), null);
  assert.equal(specWord(u, "units", "de"), "rooms");      // the tables not in yet: as the server sent it
  setServerTables({ lang: "de", sentences: { "perf.spec.units.room": "Räume", "perf.spec.x.yes": "mit unbelichteter Fläche" }, names: {} });
  assert.equal(specWord(u, "units", "de"), "Räume");
  assert.equal(specWord(u, "yes", "de"), "mit unbelichteter Fläche");
  assert.equal(specWord(u, "no", "de"), "lit");      // no code: as the server sent it
  assert.equal(specWord(u, "unit", "de"), "room");
});

test("the English constants other files and tests read stay the English; the page reads the table", () => {
  const en = textsIn(T, "en");
  assert.equal(FIT_HOW, en.fitHow);
  assert.equal(MEASURES_HINT, "Point at a measure to preview it on the plan, click to keep it.");
  assert.equal(INFO_LABEL, "How it is measured");
  assert.equal(materialHow(), MATERIAL_HOW);
  german(() => {
    assert.match(materialHow(), /^Der Schritt Wände prüft/);
    assert.equal(FIT_HOW, en.fitHow);
  });
});
