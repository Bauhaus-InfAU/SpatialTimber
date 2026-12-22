// The German of the 3D view and the site view (texts/site.ts): English reads as before, German says each sentence
// whole, and the words made outside React follow the language shown at the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { SITE as T, fx } from "../src/texts/site";
import { ADD_WORDS, SUPPORT_ACTIONS, addingWords } from "../src/site/SelectionBar";
import { menuLine } from "../src/site/pickRule";
import { storeyPicks } from "../src/site/storeys";
import { askStorey } from "../src/site/storeyAsk";
import { tipOf, typeWords } from "../src/site/extension3d/hover";
import { readFileSync } from "node:fs";
import { said, setServerTables } from "../src/texts/server";
import { areaMessage } from "../src/site/area";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

test("the table: English as it was written in the files, German whole", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(fx(12.5, 2, "en"), "12.50");
  assert.equal(fx(12.5, 2, "de"), "12,50");
  assert.equal(en.roofSize(12.5, 8), "roof 12.50 m x 8.00 m");
  assert.equal(de.roofSize(12.5, 8), "Dach 12,50 m x 8,00 m");
  assert.equal(en.baseAt(19.2), "base at 19.2 m");
  assert.equal(de.baseAt(19.2), "Basis auf 19,2 m");
  assert.equal(en.gridStep(0.625), "0.625 m");
  assert.equal(de.gridStep(0.625), "0,625 m");
  assert.equal(en.gridGaps([0.31, 0.31], [0.1, 0.25]), "to the roof's edges: 0.31 m at both ends along, 0.10 m and 0.25 m across");
  assert.equal(de.gridGaps([0.31, 0.31], [0.1, 0.25]), "bis zu den Dachkanten: 0,31 m an beiden Enden längs, 0,10 m und 0,25 m quer");
  assert.equal(en.north(12), "north 12°");
  assert.equal(en.nSelected(3), "3 selected");
  assert.equal(de.nSelected(3), "3 gewählt");
  assert.equal(en.parts({ outline: true, cores: 1, supports: 5 }), "the outline, 1 core, 5 supports");
  assert.equal(de.parts({ outline: true, cores: 2, supports: 5 }), "der Umriss, 2 Kerne, 5 Auflager");
  assert.equal(en.farApart(2), "2 over 6.25 m apart");
  assert.equal(de.farApart(2), "2 mit über 6,25 m Abstand");
  assert.equal(en.fromLeftTop(1.25, 2.5), "1.25 m from the left, 2.50 m from the top");
  assert.equal(de.fromLeftTop(1.25, 2.5), "1,25 m von links, 2,50 m von oben");
  assert.equal(en.atXY(1.25, 2.5), "1.25 m, 2.50 m");
  assert.equal(en.size(5.625, 3.125), "5.63 m x 3.13 m");
  assert.equal(en.area(412.4), "412 m²");
  assert.equal(en.coreName("Core 2"), "Core 2");
  assert.equal(de.coreName("Core 2"), "Kern 2");
  assert.equal(de.coreName("Treppe Nord"), "Treppe Nord");
  assert.equal(en.placeAgain("inner", null), "Place all on the inner facades");
  assert.equal(en.placeAgain("north", "north-east"), "Place all on the north-east facade");
  assert.equal(en.placeAgain("even", null), "Space all evenly");
  assert.equal(de.placeAgain("north", "north-east"), "Alle an der Nordost-Fassade platzieren");
  assert.equal(de.placeAgain("even", null), "Alle gleichmäßig verteilen");
  assert.equal(
    en.placeAgainTitle(true),
    "Every core placed again, the first at the inner corner of the L, the others along its inner facades, alternating legs; the supports generated again with them, none over 6.25 m apart (one Ctrl+Z brings both back)",
  );
  assert.equal(
    en.placeAgainTitle(false),
    "Every core placed again, evenly spaced along the long facade that gets the least sun, so the sunny one stays free for living rooms; the supports generated again with them, none over 6.25 m apart (one Ctrl+Z brings both back)",
  );
  assert.match(de.placeAgainTitle(false), /^Alle Kerne werden neu platziert, gleichmäßig verteilt .* \(einmal Strg\+Z stellt beides wieder her\)$/);
  assert.equal(en.coreTypeOption("stair-wrap", "Type 1 · L-stair round one lift"), "Type 1 · L-stair round one lift");
  assert.match(de.coreTypeOption("stair-wrap", "Type 1 · L-stair round one lift"), /^Typ 1 · /);
  assert.equal(en.barAria("Core 1"), "Core 1: its numbers and actions");
  assert.equal(en.typeOf("Core 1"), "type of Core 1");
  assert.equal(de.typeOf("Core 1"), "Typ von Kern 1");
  assert.equal(en.deleteTitle, "Delete (Del); Ctrl+Z brings it back");
  assert.equal(de.deleteTitle, "Löschen (Entf); Strg+Z stellt es wieder her");
  assert.equal(en.showsStoreys(1), "the 3D view shows 1 storey");
  assert.equal(en.showsStoreys(4), "the 3D view shows 4 storeys");
  assert.equal(de.showsStoreys(4), "die 3D-Ansicht zeigt 4 Geschosse");
  assert.equal(en.nBuildings(1), "1 building");
  assert.equal(en.nBuildings(2), "2 buildings");
  assert.equal(en.metres1(19.25), "19.3 m");
  assert.equal(de.metres1(19.2), "19,2 m");
  assert.equal(en.roofsLine(1, 19.2, 21), "1 roof, base at 19.2 m");
  assert.equal(en.roofsLine(2, null, 21.4), "2 roofs, 21.4 m high");
  assert.equal(de.roofsLine(2, null, 21.4), "2 Dächer, 21,4 m hoch");
  assert.equal(en.hintInUse("Musterweg 1", "1 roof, 21.4 m high"), "The building in use in its city: Musterweg 1, 1 roof, 21.4 m high.");
  assert.equal(en.hintInUse(null, "1 roof, 21.4 m high"), "The building in use in its city: 1 roof, 21.4 m high.");
  assert.equal(en.hintSearch, "Search an address in the Design Brief's Building tab, or click the building to build on. Shift-click adds more roofs.");
  assert.equal(en.loadingAround("the building clicked"), "Loading the buildings around the building clicked ...");
  assert.equal(de.loadingAround(de.buildingClicked), "Die Gebäude um das angeklickte Gebäude werden geladen ...");
  assert.equal(en.notLoaded("x", "504"), "The buildings around x could not be loaded: 504");
  assert.equal(en.noBuildingAt("Musterweg 1"), "No building of the model stands at Musterweg 1");
  assert.equal(en.noMap("Error: 504"), "No map: the server did not answer (Error: 504).");
  assert.equal(de.noMap("Error: 504"), "Keine Karte: Der Server hat nicht geantwortet (Error: 504).");
  assert.equal(en.northAria(12), "north, 12 degrees from the plan's up");
  assert.equal(en.storeyTitle(3), "Storey 3: in full, the ones above lifted away");
  assert.equal(de.storeyTitle(3), "Geschoss 3: vollständig, die Geschosse darüber abgehoben");
});

test("after a building is picked: what was set by hand, what one Ctrl+Z brings back", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.work({ outline: true, cores: 2, supports: 12 }, true), "The outline, 2 cores and 12 supports");
  assert.equal(en.work({ outline: false, cores: 1, supports: 0 }, true), "1 core");
  assert.equal(de.work({ outline: true, cores: 2, supports: 12 }, true), "Der Umriss, 2 Kerne und 12 Auflager");
  assert.equal(en.coresRemoved(2), "2 core(s) outside the new outline removed");
  assert.equal(de.coresRemoved(1), "1 Kern außerhalb des neuen Umrisses entfernt");
  assert.equal(en.picked("Musterweg 1"), "Musterweg 1 picked");
  assert.equal(en.picked(null), "Building picked");
  assert.equal(en.pickedProposed("Building picked", "x", "y"), "Building picked: the outline starts on the first full grid line inside the roof; x; the outline is y, so its structure is not checked");
  assert.equal(en.pickedProposed("Building picked", "", null), "Building picked: the outline starts on the first full grid line inside the roof");
  assert.equal(en.pickedKept("Building picked"), "Building picked: no grid cell fits inside its roof, so the outline stays as it was");
  assert.equal(en.bringsBack(null, { outline: true, cores: 1, supports: 0 }), "Ctrl+Z brings back the building before (the outline and 1 core)");
  assert.equal(en.bringsBack("Musterweg 1", null), "Ctrl+Z brings back Musterweg 1");
  assert.equal(de.bringsBack(null, { outline: true, cores: 1, supports: 0 }), "Strg+Z stellt das vorherige Gebäude wieder her (der Umriss und 1 Kern)");
  assert.equal(en.startOver("J7-A"), "; Floor, Apartments and Walls start over, J7-A stays in Variants");
  assert.equal(de.startOver("J7-A"), "; Geschoss, Wohnungen und Wände beginnen neu, J7-A bleibt im Variantenbaum");
});

test("every entry of the table has its German", () => {
  const en = textsIn(T, "en") as Record<string, unknown>, de = textsIn(T, "de") as Record<string, unknown>;
  const same = Object.keys(en).filter((k) => typeof en[k] === "string" && en[k] === de[k]);
  assert.deepEqual(same, ["tipMaterial"]);      // "Material" is the same word in both
  for (const k of Object.keys(en)) assert.equal(typeof de[k], typeof en[k], k);
});

test("the words made outside React follow the language shown when they are read", () => {
  const s = { dims: [12.5, 8] as [number, number], height: 21.4, inUse: false, count: 1, cadastre: true };
  assert.equal(menuLine(s), "12.50 x 8.00 m · 21.4 m high · Shift-click adds roofs · no 3D model here: its footprint raised by its storeys (cadastre)");
  assert.equal(menuLine({ ...s, dims: null, count: 3, cadastre: false }), "21.4 m high · 3 buildings selected");
  assert.equal(menuLine({ ...s, inUse: true, cadastre: false }), "12.50 x 8.00 m · 21.4 m high · the building in use");
  assert.equal(ADD_WORDS.supports.name, "Supports: generate");
  assert.equal(ADD_WORDS.outline.hint, "the footprint of the extension");
  assert.deepEqual(SUPPORT_ACTIONS.map((a) => [a.id, a.name]), [["generate", "Generate again"], ["clear", "Clear all"]]);
  assert.equal(addingWords("contour", "rectangle"), "Outline: click two corners");
  assert.equal(addingWords("contour", "polygon"), "Outline: click its corners, Enter closes it");
  assert.equal(addingWords("select", "polygon"), null);
  assert.equal(askStorey(2), "the 3D view shows no storeys now");
  assert.equal(storeyPicks([{ index: 0, floor: 0 }], null)[0].title, "The closed building");
  assert.equal(typeWords("4r"), "4-room apartment");
  german(() => {
    assert.equal(menuLine({ ...s, dims: null, count: 3, cadastre: false }), "21,4 m hoch · 3 Gebäude gewählt");
    assert.equal(ADD_WORDS.supports.name, "Auflager: generieren");
    assert.equal(ADD_WORDS.outline.hint, "die Grundfläche der Aufstockung");
    assert.deepEqual(SUPPORT_ACTIONS.map((a) => a.name), ["Neu generieren", "Alle entfernen"]);
    assert.equal(addingWords("core", "rectangle"), "Kern: zwei Ecken anklicken");
    assert.equal(askStorey(2), "die 3D-Ansicht zeigt derzeit keine Geschosse");
    assert.equal(storeyPicks([{ index: 0, floor: 0 }], null)[1].title, "Geschoss 1: vollständig, die Geschosse darüber abgehoben");
    assert.equal(typeWords("4r"), "4-Zimmer-Wohnung");
    const tip = tipOf({ id: "F3-01", typeName: "4r", area: 91.2 }, { name: "Bedroom", area: 14.06 });
    assert.equal(tip.eyebrow, "4-Zimmer-Wohnung");
    assert.match(tip.label, / · 14,1 m²$/);
    assert.doesNotMatch(tip.label, /Bedroom/);
  });
});

test("the 3D hover label of a wall: its kind by the glossary", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.wallLabel(en.wallKind("facade"), 4.25), "Facade wall · 4.3 m");
  assert.equal(de.wallLabel(de.wallKind("facade"), 4.2), "Außenwand · 4,2 m");
  assert.equal(de.wallKind("boundary"), "Wohnungstrennwand");
  assert.equal(en.tipUtilisation, "Utilisation");
  assert.equal(de.tipUtilisation, "Ausnutzung");
  assert.equal(en.takenOut, "taken out");
  assert.equal(en.kept, "kept");
});

test("the map's credit: the holders and the licences stay, the words around them follow the language", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const en = stc("en").sentences, de = stc("de").sentences;
  // the 3D site's credit is the page's, the same words as the server's for the 2D map
  assert.equal(textsIn(T, "en").credit, en["ground.licence.berlin"]);
  assert.equal(textsIn(T, "de").credit, de["ground.licence.berlin"]);
  assert.equal(textsIn(T, "en").credit, "Geodata (c) Geoportal Berlin, dl-de/zero-2.0");
  assert.equal(textsIn(T, "de").credit, "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0");
  // the 2D map's credit as the server sends it (`ground.licence_codes`), said by its codes
  const licence = "Geodata (c) Geoportal Berlin, dl-de/zero-2.0; benches, playgrounds (c) OpenStreetMap contributors, ODbL";
  const codes = [{ text: en["ground.licence.berlin"], code: "ground.licence.berlin", params: {} }, { text: en["ground.licence.osm"], code: "ground.licence.osm", params: {} }];
  assert.equal(codes.map((c) => c.text).join("; "), licence);
  setServerTables({ lang: "de", sentences: de, names: stc("de").names });
  assert.equal(said(licence, codes, "en"), licence);
  assert.equal(said(licence, codes, "de"), "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0; Bänke, Spielplätze (c) OpenStreetMap-Mitwirkende, ODbL");
  assert.equal(said(codes[0].text, [codes[0]], "de"), "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0");
  // an answer of a server before the codes: as sent
  assert.equal(said(licence, undefined, "de"), licence);
  // the holder, the licence and the credit OpenStreetMap asks for stand in both
  for (const name of ["(c) Geoportal Berlin", "dl-de/zero-2.0"]) assert.ok(en["ground.licence.berlin"].includes(name) && de["ground.licence.berlin"].includes(name), name);
  for (const name of ["(c) OpenStreetMap", "ODbL"]) assert.ok(en["ground.licence.osm"].includes(name) && de["ground.licence.osm"].includes(name), name);
});

test("a place outside the preview area: the server's message by its code, in the language shown", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const text = stc("en").sentences["site.outside.area"];
  const a = { message: text, message_code: { text, code: "site.outside.area", params: {} } };
  assert.equal(text, "Outside the preview area: no buildings here. All of Berlin: see setup/README.md.");
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  assert.equal(areaMessage(a), text);
  assert.equal(areaMessage({}), null);
  german(() => {
    assert.equal(areaMessage(a), stc("de").sentences["site.outside.area"]);
    assert.equal(areaMessage(a), "Außerhalb des Vorschaugebiets: hier keine Gebäude. Ganz Berlin: siehe setup/README.md.");
    // an answer of a server before the code: the English as sent
    assert.equal(areaMessage({ message: text }), text);
  });
  // the scene shows what this gives, not the answer's English
  const scene = readFileSync(new URL("../src/site/SiteScene.tsx", import.meta.url), "utf8");
  assert.ok(scene.includes("onLoading(areaMessage(a))") && !scene.includes("onLoading(a.message"));
});
