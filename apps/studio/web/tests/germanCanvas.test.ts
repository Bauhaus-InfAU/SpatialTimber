// The canvas's texts (src/texts/canvas.ts): English reads as before, German says each sentence whole, and the logic's
// words follow the language shown at the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { CANVAS, coreName, roomFull, roomWord, shapesSaid } from "../src/texts/canvas";
import { emptyWord, lockTitle, roomLockTitle, selectionWords } from "../src/studio/aptMarks";
import type { AptMark } from "../src/studio/aptMarks";
import { outlineBlock, outlineLine } from "../src/studio/outlines";
import { addStroke } from "../src/studio/sketch";
import { pickWords } from "../src/studio/floorView";
import { areaText } from "../src/studio/canvasDraw";
import { areaWords } from "../src/studio/aptLabel";
import { dimText } from "../src/studio/dims";
import { changeWords, coreFree, outlineKept, removeCorner } from "../src/studio/buildingLayers";
import { CORE_TYPE_SHORT, sizeDiffers } from "../src/studio/coreMenu";
import { legendWords } from "../src/studio/daylight";
import { sheetOf } from "../src/studio/nameTag";
import { LEGEND } from "../src/parts/structureLayer";

const en = textsIn(CANVAS, "en"), de = textsIn(CANVAS, "de");
const NAMES = { knowledge: "Design Knowledge", task: "task", tasks: "Tasks", sheet: "design sheet", performance: "Design performance", documents: "Documents" } as never;

test("the canvas's English reads as before", () => {
  assert.equal(en.select, "Select");
  assert.equal(en.comment, "Comment");
  assert.equal(en.levelName(1), "rooms");
  assert.equal(en.archivedCount(3), "archived 3");
  assert.equal(en.frameUsed, "support, carries a wall");
  assert.equal(en.frameBay, "braced bay");
  assert.equal(en.perfOnCanvas("Design performance"), "Design performance on the canvas");
  assert.equal(en.notMeasured("J7-A", false), "J7-A could not be measured yet: see its task");
  assert.equal(en.notMeasured("J7-A", true), "J7-A could not be measured: see its task");
  assert.equal(en.commentUsed("J4"), "used by J4");
  assert.equal(en.commentUsed(null), "used");
  assert.equal(en.commentSent([2, 3]), "sent in turn 2, 3");
  assert.equal(en.sketchAcross(["F2-03", "F2-04"]), "sketch across F2-03, F2-04");
  assert.equal(en.sketchAcross([]), "sketch");
  assert.equal(en.deleteAsk("C3", true), "Delete C3 and its sketch?");
  assert.equal(en.strokes(1), "1 stroke");
  assert.equal(en.strokes(4), "4 strokes");
  assert.equal(en.acceptOne("B"), "Accept B");
  assert.equal(en.acceptOne(null), "Accept");
  assert.equal(en.designsCount(1, false), "1 design");
  assert.equal(en.designsCount(3, true), "3 designs · previewing");
  assert.equal(en.rowOpens(null, "design sheet"), "It has no drawing: opens its design sheet");
  assert.equal(en.openSheetAt("design sheet", "J7", "J7-A"), "Open the design sheet of J7 at J7-A");
  assert.equal(en.sheetName("design sheet"), "design sheet");
  assert.equal(en.complyingSoFar("F1-02", 4), "F1-02: 4 complying interiors so far");
  assert.equal(en.nComply(4), "4 comply");
  assert.equal(en.buildingVersion("B2"), "Building B2");
  assert.equal(en.optionsOf("B2"), "Options of building b2");
  assert.equal(en.optionsOf(null), "Options of building");
  assert.equal(en.optionTag("G1-3", true, 2, 32, true), "G1-3 · rank 2 of 32 (ranking ...)");
  assert.equal(en.optionTag("G1-3", false, 2, 32, false), "G1-3 · option 2 of 32");
  assert.equal(en.layerOpened("cores"), "Cores layer open: drag a core, Delete removes it; Esc closes it");
  assert.equal(en.layerOpenAria("supports"), "Supports layer, open: Esc closes it");
  assert.equal(en.outlineValue("31.25", "11.87⁵", 2), "31.25 x 11.87⁵ m · offset 2 grid steps in");
  assert.equal(en.coresValue(2, 3, false), "2 of 3 · least sun");
  assert.equal(en.supportsValue(18, 2, "6.25"), "18 · 2 too far apart · max. span 6.25 m");
  assert.equal(en.editNoFloor("move"), "That move leaves no floor: the outline stays as it was");
  assert.equal(en.editCrosses("remove"), "Removing that corner makes the outline cross itself: the outline stays as it was");
  assert.equal(en.tooCloseToCorner(0.625), "Too close to a corner to add one (corners stand on the 0.625 m grid): double-click further along the edge");
  assert.equal(en.coreTypeBare("stair-wrap"), "1 · L-stair");
  assert.equal(en.coreAsRefused("Core 1", "twin-lift", "5.62⁵ x 3.12⁵ m", "overlap"), "Core 1 as Type 2 · flat (5.62⁵ x 3.12⁵ m) would overlap another core: not changed");
  assert.equal(en.coreSizeRefused("Core 1", "5.62⁵", true, "outside"), "Core 1 5.62⁵ m wide would reach outside the outline: not changed");
  assert.equal(en.coreTurnRefused("Core 1", "it would leave the outline"), "Core 1 turned by 90° would reach outside the outline: not changed");
  assert.equal(en.coreTurnRefused("Core 1", "it would overlap Core 2"), "Core 1 turned by 90° would overlap Core 2: not changed");
  assert.equal(en.coreTurnRefused("Core 1", "no room"), "Core 1 turned by 90° has no room to turn: not changed");
  assert.equal(en.coreStepLess("Core 1", false), "Core 1 depth: less");
  assert.equal(en.wallCarriesUsed(41), "carries, used 41\u202f%");
  assert.equal(en.daylightDark("2.5", true), "dark 2.5 m² with your windows");
  assert.equal(en.winAdded("", ""), "added window ");
  assert.equal(en.winAdded("W3", en.winMore(2)), "added window W3 (and 2 more)");
  assert.equal(en.winSwitched(2, false, ""), "windows of floor 2 off");
  assert.equal(en.winWallDeleted(false, ""), "brought back a wall's windows");
  assert.equal(en.winWhat(true, "Bedroom 2", true), "Automatic, Bedroom 2");
  assert.equal(en.winWhat(false, null, true), "Yours (was automatic)");
  assert.equal(en.winRemoveTitle("W3", "1.25", true), "Remove the window W3, 1.25 m (Delete): the automatic placement leaves it out while its wall stays as it is");
  assert.equal(en.flagWallBetween("F1-02", "the hall", "W3"), "the wall between F1-02 and the hall ends in W3");
  assert.equal(en.flagLoggiaWall("W3", "F1-02", ["F1-03", "a core"]), "W3 lies on the wall between the loggia of F1-02 and F1-03 and a core");
  assert.equal(en.flagEighth("Bedroom", "1.2", "14.5"), "Bedroom has 1.2 m² of window for 14.5 m² of floor, less than one eighth");
  assert.equal(en.area(72.45), "72.5 m²");
});

test("the canvas's German says each sentence whole, in the glossary's words", () => {
  assert.equal(de.select, "Auswählen");
  assert.equal(de.levelName(0), "Wohnungen");
  assert.equal(de.levelName(2), "Möbel");
  assert.equal(de.perfOnCanvas("Design performance"), "Kennwerte auf der Zeichenfläche");
  assert.equal(de.notMeasured("J7-A", false), "J7-A konnte noch nicht gemessen werden: siehe Auftrag");
  assert.equal(de.carriedNotMeasured(1, "S3"), "1 der nach S3 mitgeführten Entwürfe konnte nicht gemessen werden: siehe Aufträge");
  assert.equal(de.deleteAsk("C3", true), "C3 und die zugehörige Skizze löschen?");
  assert.equal(de.strokes(1), "1 Strich");
  assert.equal(de.acceptOne("B"), "B übernehmen");
  assert.equal(de.designsCount(1, true), "1 Entwurf · Vorschau");
  assert.equal(de.openSheetAt("design sheet", "J7", "J7-A"), "Auftragsblatt von J7 bei J7-A öffnen");
  assert.equal(de.complyingSoFar("F1-02", 1), "F1-02: bisher erfüllt 1 Grundriss die Kriterien");
  assert.equal(de.optionsOf("B2"), "Varianten von Gebäude B2");
  assert.equal(de.optionTag("G1-3", true, 2, 32, false), "G1-3 · Rang 2 von 32");
  assert.equal(de.layerOpened("supports"), "Ebene Auflager geöffnet: Auflager ziehen, auf eine Fassade klicken, um eines hinzuzufügen, Entf entfernt; Esc schließt sie");
  assert.equal(de.outlineValue("31,25", "11,87⁵", 1), "31,25 x 11,87⁵ m · Versatz 1 Rasterschritt nach innen");
  assert.equal(de.editInsideOut("move"), "Diese Verschiebung würde den Umriss umstülpen: der Umriss bleibt, wie er war");
  assert.equal(de.tooCloseToCorner(0.625).includes("Raster 0,625 m"), true);
  assert.equal(de.coreAsRefused("Kern 1", "twin-lift", "5,62⁵ x 3,12⁵ m", "overlap"), "Kern 1 als Typ 2 · gerade Treppe (5,62⁵ x 3,12⁵ m) würde einen anderen Kern überlagern: nicht geändert");
  assert.equal(de.coreTurnRefused("Kern 1", "er würde den Umriss verlassen"), "Kern 1 um 90° drehen: er würde den Umriss verlassen; nicht geändert");
  assert.equal(de.daylightDark("2.5", false), "unbelichtet 2,5 m²");
  assert.equal(de.winWhat(true, "Bedroom 2", true), "Automatisch, Schlafzimmer 2");
  assert.equal(de.flagRoomWall("Living room", "Bedroom 2", "W3"), "die Wand zwischen Wohnzimmer und Schlafzimmer 2 endet in W3");
  assert.equal(de.flagEighth("Bedroom", "1.2", "14.5"), "Schlafzimmer hat 1,2 m² Fensterfläche bei 14,5 m² Grundfläche, weniger als ein Achtel");
  // room and core names: ui's names, a number kept
  assert.equal(roomWord("Living room", "en"), "Living");
  assert.equal(roomWord("Bathroom", "en"), "Bath");
  assert.equal(roomWord("Bedroom 2", "de"), "Schlafzimmer 2");
  assert.equal(roomWord("Corridor", "de"), "Flur");
  assert.equal(roomFull("Living room", "en"), "Living room");
  assert.equal(roomFull("Children", "de"), "Kinderzimmer");
  // a name the server wrote in lower case is the same room (the tables' one helper, `roomDe`); English stays as sent
  assert.deepEqual(["living room", "bedroom 2", "open kitchen", "corridor", "wc", "Bedroom 2", "Nordzimmer"].map((n) => roomFull(n, "de")), ["Wohnzimmer", "Schlafzimmer 2", "Offene Küche", "Flur", "WC", "Schlafzimmer 2", "Nordzimmer"]);
  assert.equal(roomFull("living room", "en"), "living room");
  assert.equal(textsIn(CANVAS, "de").flagNoWindow("living room"), "Wohnzimmer hat kein Fenster");
  assert.equal(textsIn(CANVAS, "de").flagRoomWall("bedroom 2", "corridor", "W3"), "die Wand zwischen Schlafzimmer 2 und Flur endet in W3");
  assert.equal(coreName("Core 2", "de"), "Kern 2");
  assert.equal(coreName("Core 2", "en"), "Core 2");
  assert.equal(coreName("Nordkern", "de"), "Nordkern");
  assert.deepEqual(shapesSaid([{ kind: "contour", name: "Contour 1" }, { kind: "contour", name: "Haus A" }, { kind: "core", name: "Core 2" }], "de").map((x) => x.name), ["Umriss 1", "Haus A", "Kern 2"]);
});

test("the canvas logic's words follow the language shown at the moment they are read", () => {
  const hand: AptMark = { locked: true, by: "hand", takenOut: false, empty: false, rooms: [] };
  const out: AptMark = { locked: false, by: null, takenOut: true, empty: true, rooms: [] };
  const marks = { "F1-01": hand, "F1-02": out };
  const ok = { step: "apartments", plan: true, inUse: "S1", running: false } as never;
  const tri = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }];
  const said = () => [
    lockTitle("F1-01", hand), emptyWord(out), roomLockTitle("F1-01", roomWord("Bedroom 2"), false), selectionWords(["F1-01", "F1-02"], marks).lock,
    outlineBlock({ ...(ok as object), inUse: null } as never), outlineLine("S1", "G2-7", "G1-3"), addStroke([], [[0, 0]]).refused, pickWords("all"), pickWords(1),
    areaText(72.45), areaWords(125.04, ["over"]).text, dimText(9.375), dimText(-2.5), changeWords("supports", { hasSubdivision: true, nextVersion: null }).change,
    changeWords("cores", { hasSubdivision: true, nextVersion: "B3" }).change, outlineKept(), removeCorner(tri, 0).why, coreFree([{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }], tri, []),
    CORE_TYPE_SHORT["twin-lift"], sizeDiffers("twin-lift", { width: 5, depth: 5 }), legendWords(4.4).hatch, legendWords().ramp, sheetOf(undefined, "J7/F2-03/A", NAMES)?.title, LEGEND.over,
  ];
  try {
    assert.deepEqual(said(), [
      "F1-01 is locked by you: every step keeps it as it is (L unlocks)", "taken out", "Lock Bedroom 2 of F1-01 (L): its walls, doors and furniture stay when the apartment is placed again", "lock all",
      "Choose an option first: its outlines can be moved once it is the subdivision in use",
      "Moving the outlines of S1, the subdivision in use (option G2-7 is edited once it is chosen): drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.",
      "too short to be a stroke", "All", "2",
      "72.5 m²", "125.0 m² ▲", "9.37⁵", "-2.50", "A change keeps the floor plan, the apartments and their interiors; the numbers are computed again.",
      "A change here starts building B3: Floor, Apartments and Walls are made again on it (the design in use stays in Variants).", "the outline stays as it was", "An outline needs three corners at least: the outline stays as it was",
      "A core stands inside the outline: not placed there",
      "Type 2 · flat", "Not the type's size (5.62⁵ x 3.12⁵ m): set by hand.", "less light than 4.4 m from a full window", "bright to dim", "Open the design sheet of J7-A (task J7)", "over the limit",
    ]);
    setLang("de");
    assert.deepEqual(said(), [
      "F1-01 ist von Ihnen gesperrt: Jeder Schritt behält sie, wie sie ist (L entsperrt)", "herausgenommen", "Schlafzimmer 2 von F1-01 sperren (L): Wände, Türen und Möbel bleiben, wenn die Wohnung neu eingesetzt wird", "alle sperren",
      "Zuerst eine Variante wählen: Ihre Umrisse lassen sich verschieben, sobald sie die verwendete Aufteilung ist",
      "Die Umrisse von S1, der verwendeten Aufteilung, werden verschoben (Variante G2-7 wird bearbeitet, sobald sie gewählt ist): eine Wand zwischen zwei Wohnungen ziehen; Strg+Z geht einen Schritt zurück; „Fertig“ oder Esc speichert sie als neue Aufteilung.",
      "zu kurz für einen Strich", "Alle", "2",
      "72,5 m²", "125,0 m² ▲", "9,37⁵", "-2,50", "Eine Änderung behält den Geschossgrundriss, die Wohnungen und ihre Grundrisse; die Kennwerte werden neu berechnet.",
      "Eine Änderung hier beginnt Gebäude B3: Geschoss, Wohnungen und Wände werden darauf neu berechnet (der verwendete Entwurf bleibt unter Varianten erhalten).", "der Umriss bleibt, wie er war", "Ein Umriss braucht mindestens drei Ecken: der Umriss bleibt, wie er war",
      "Ein Kern steht innerhalb des Umrisses: dort nicht gesetzt",
      "Typ 2 · gerade Treppe", "Nicht die Größe des Typs (5,62⁵ x 3,12⁵ m): von Hand festgelegt.", "weniger Licht als 4,4 m hinter einem vollen Fenster", "hell bis schwach", "Auftragsblatt von J7-A öffnen (Auftrag J7)", "über der Grenze",
    ]);
  } finally {
    setLang("en");
  }
  assert.equal(pickWords("all"), "All");
});

test("a floor's caption on the plan: English as the Apartment Mix's canvas wrote it, German in the studio's words, one apartment in the singular", () => {
  const en = textsIn(CANVAS, "en"), de = textsIn(CANVAS, "de");
  assert.deepEqual([en.floorTag(1, 5), en.floorTag(2, 1), en.floorTag(3, 0), en.floorTag(1, null)], ["FLOOR 1 · 5 units", "FLOOR 2 · 1 unit", "FLOOR 3 · 0 units", "FLOOR 1"]);
  assert.deepEqual([de.floorTag(1, 5), de.floorTag(2, 1), de.floorTag(3, 0), de.floorTag(1, null)], ["GESCHOSS 1 · 5 Wohnungen", "GESCHOSS 2 · 1 Wohnung", "GESCHOSS 3 · 0 Wohnungen", "GESCHOSS 1"]);
});

test("the cores go to the plan under their German names in German, and as they are in English", () => {
  const shapes = [{ id: "a", kind: "contour", name: "Building 1" }, { id: "b", kind: "core", name: "Core 2" }, { id: "c", kind: "core", name: "Treppe Ost" }];
  assert.equal(shapesSaid(shapes, "en"), shapes, "English: the same list");
  assert.deepEqual(shapesSaid(shapes, "de").map((x) => x.name), ["Building 1", "Kern 2", "Treppe Ost"]);
  assert.equal(shapes[1].name, "Core 2", "the building's own shapes are not changed");
});
