// The plan editor's logic in German (src/studio/editor, src/texts/editorOps.ts): English reads as it did before the
// words moved into the table, German says each sentence whole, and both follow the language shown at the moment a
// sentence is worded. The problems of a check are said from stc's table by the server's codes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS, roomDe } from "../src/texts/editorOps";
import { setServerTables } from "../src/texts/server";
import type { EditPlan } from "../src/studio/editor/cells";
import { ENTER_REFUSED, NOT_OFFERED, OUTSIDE_RANGE, RANGE_NOTE, aptChip, cardHead, cardNotes, enterRefused, flagWords, notOffered, outsideRange, problemLines, rangeNote, savedWords, typeChoices, typeItems, verdictWords, wallsHead, wallsRows } from "../src/studio/editor/check";
import type { Verdict } from "../src/studio/editor/check";
import { LINE_CLOSES_NOTHING, NOTHING_TO_DRAW } from "../src/studio/editor/chain";
import { NOT_A_POINT, REACH } from "../src/studio/editor/cut";
import { doorWords } from "../src/studio/editor/doors";
import { closedWallRefusal, restWords } from "../src/studio/editor/gestures";
import { OLD_EDITOR_NOTE, REPLAY_NOTE } from "../src/studio/editor/history";
import { enterRefusal } from "../src/studio/editor/outside";
import { LISTS_NOT_SAVED, LISTS_UNDO } from "../src/studio/editor/plan";
import { badgeOf, furnishingWords, nothingWhy } from "../src/studio/editor/refurnish";
import { NOT_ALONG, NO_ROOM } from "../src/studio/editor/roommove";
import { fixedWords, metres, partsWords, roomWords } from "../src/studio/editor/segments";

const PLAN: EditPlan = { grid: ["lbbh", "lcch"], legend: { l: "Living room", b: "Bedroom", c: "Bedroom", h: "Corridor" }, doors: [] };
const german = <T,>(f: () => T): T => {
  setLang("de");
  try { return f(); } finally { setLang("en"); }
};

test("the editor's English constants read as before", () => {
  assert.equal(RANGE_NOTE, "The mix's area ranges are information only after an edit: an apartment outside its range is shown, never refused.");
  assert.equal(OUTSIDE_RANGE, "outside the mix range: allowed after an edit");
  assert.equal(ENTER_REFUSED, "save or discard the apartment walls first: the plans inside would no longer match their outlines");
  assert.equal(NOT_OFFERED, "apartments are not removed, merged, split or drawn here: move the walls between them");
  assert.equal(NOTHING_TO_DRAW, "the new wall runs only along walls, doors and the outline: nothing to draw");
  assert.equal(LINE_CLOSES_NOTHING, "a room line divides a room into two: this one closes no part of a room");
  assert.equal(REACH, "reach the opposite wall to divide the room");
  assert.equal(NOT_A_POINT, "start the new wall at the end of a wall: a corner, a junction or a split point");
  assert.equal(NOT_ALONG, "a room moves along the grid: each leg straight along x or along y, in whole steps");
  assert.equal(NO_ROOM, "this room is no longer there");
  assert.equal(OLD_EDITOR_NOTE, "earlier steps were made with the old editor and cannot be undone");
  assert.equal(REPLAY_NOTE, "the draft's steps no longer give its plan: resumed as its plan, without its steps");
  assert.equal(LISTS_NOT_SAVED, "the studio cannot save a free-standing wall or an open piece of wall yet");
  assert.equal(LISTS_UNDO, "the studio cannot save a free-standing wall or an open piece of wall yet: undo the step that made it to save");
});

test("the table's English is the editor's English, sentence by sentence", () => {
  const en = textsIn(EDITOR_OPS, "en");
  const wall = en.stepWall("the hall", "the bathroom", false);
  assert.equal(en.moved(wall, 1, "0.625 m"), "the wall between the hall and the bathroom moved 1 step (0.625 m)");
  assert.equal(en.moved(en.stepWall("the hall", "the bathroom", true), 2, "1.25 m"), "a piece of the wall between the hall and the bathroom moved 2 steps (1.25 m)");
  assert.equal(en.moved(wall, null, ""), "the wall between the hall and the bathroom moved");
  assert.equal(en.wallsTogether(3, 2, "1.25 m"), "3 walls moved together 2 steps (1.25 m)");
  assert.equal(en.wallsTogether(3, null, ""), "3 walls moved together");
  assert.equal(en.stepFreeWall("the studio", true), "a piece of a free-standing wall in the studio");
  assert.equal(en.cutByWall("the bedroom", "WC", 1), "the bedroom divided by a new wall: a new wc of 1 cell");
  assert.equal(en.wallAgainBetween("the kitchen", "the living room", true, "1.25 m"), "a wall again on a piece between the kitchen and the living room (1.25 m)");
  assert.equal(en.retyped("the bedroom", "Children"), "the bedroom made a children");
  assert.equal(en.pieceStep("the bedroom", "piece_flip"), "a piece of furniture in the bedroom flipped");
  assert.equal(en.chainDivides("a new wall", ["the studio"], ["the studio 2 (10.5 m²)"]), "a new wall divides the studio: the studio 2 (10.5 m²) new");
  assert.equal(en.chainOf("a new wall", "1.25 m", ["the studio"]), "a new wall of 1.25 m in the studio");
  assert.equal(en.chainOf("a room line", "1.25 m", []), "a room line of 1.25 m");
  assert.equal(en.roomsMoved("the kitchen and the bath", true, ["0.625 m"], []), "the kitchen and the bath moved together 0.625 m");
  assert.equal(en.roomsMoved("the bath", false, ["2.5 m", "1.25 m"], ["the kitchen"]), "the bath moved 2.5 m, then 1.25 m, pushing the kitchen along");
  assert.equal(en.cutIn("the hall", 2), "the hall is cut in two");
  assert.equal(en.cutIn("the hall", 3), "the hall is cut in three parts");
  assert.equal(en.cutInParts("the hall", 3, ["the hall 2 (3.1 m²)", "the hall 3 (1.6 m²)"]), "the hall is cut in three parts: the hall 2 (3.1 m²) and the hall 3 (1.6 m²) are new rooms");
  assert.equal(en.stripsGo([["the hall", "0.8 m²"]], "the bath"), "the hall's strip (0.8 m²) goes to the bath");
  assert.equal(en.stripsGo([["the hall", "0.8 m²"], ["the wc", "0.4 m²"]], "the bath"), "the hall's strip (0.8 m²) and the wc's strip (0.4 m²) go to the bath");
  assert.equal(en.freeJoins({ kind: "between", a: "the hall", b: "the bath" }), "the free-standing wall joins the wall between the hall and the bath");
  assert.equal(en.freeJoins({ kind: "outline" }).replace(en.joinsWord, en.meetsWord), "the free-standing wall meets the apartment's outline");
  assert.equal(en.endComesAway({ kind: "free", room: "the studio" }), "the free-standing wall's end comes away from the free-standing wall in the studio");
  assert.equal(en.newWallPartFree("0.625 m", 1, ["the studio"]), "0.625 m of the new wall stands free in the studio");
  assert.equal(en.newWallPartFree("1.25 m", 2, ["the studio", "the hall"]), "1.25 m of the new wall stand free in the studio and the hall");
  assert.equal(en.doorToNew("the hall", "WC", true), "a door between the hall and the new wc");
  assert.equal(en.doorToNew("the hall", "WC", false), "a door between the new wc and the hall");
  assert.equal(en.wouldBeInParts("the hall", 2), "the hall would be in two parts");
  assert.equal(en.wouldBeInParts("the hall", 3), "the hall would be in 3 parts");
  assert.equal(en.entranceMovedInto("the hall", null), "the entrance moved along the entrance wall into the hall");
  assert.equal(en.entranceMovedInto("the hall", 3), "the entrance moved along the entrance wall into the hall, now 3 sides wide");
  assert.ok(en.entranceMovedInto("the hall", null).startsWith(en.entranceMoved) && en.entranceMoved.startsWith(en.entranceLead));
  assert.equal(en.entranceMovedStaying("the hall").replace(en.entranceMoved, en.entranceMovesLead), "the entrance moves along the entrance wall, staying in the hall");
  assert.equal(en.noWallForDoor(1), "no wall between two rooms takes a door of 1 side");
  assert.equal(en.pushedReaches(["the kitchen"], null), "the kitchen would be cut in two, and pushed along it reaches the apartment's outline");
  assert.equal(en.pushedReaches(["the kitchen", "the wc"], "the bath"), "the kitchen and the wc would be cut in two, and pushed along the bath reaches the apartment's outline");
  assert.equal(en.pushAhead(["the kitchen", "the wc"]), "one more step cuts the kitchen and the wc in two: drag on to push them along");
  assert.equal(en.pushAhead(["the kitchen"]), "one more step cuts the kitchen in two: drag on to push it along");
  assert.equal(en.oneMoreAnd(en.doorDropped("the door between the hall and the bath")), "one more step and the door between the hall and the bath is dropped");
  assert.equal(en.notCover(2, 1), "its plan does not cover its outline (2 cell(s) outside, 1 without a room)");
  assert.equal(en.cellsNoRoom(1), "1 cell of its new outline has no room");
  assert.equal(en.cellsNoRoom(2), "2 cells of its new outline have no room");
  assert.equal(en.metres2(1.875), "1.88 m");
  assert.equal(en.overlaps(""), "overlaps the piece");
  assert.equal(en.overlaps("Bed"), "overlaps the bed");
  assert.equal(en.checkFailedLower(null), "the check failed");
  assert.equal(en.checkFailedLower("timeout"), "the check failed: timeout");
});

test("the editor's words in English, as before, and in German", () => {
  const view = { seq: 1, state: "done", check: { valid: true, target_met: false, failed: [] }, bar: { net_area_m2: 71.94, type_drawn: "3r", type_briefed: "2r", furniture_score: 91.6, circulation_share: 0.112 }, problems: [], error: null, project: null, furniture: null };
  const head = () => cardHead({ apartment: "F2-03", variant: "J7-A", steps: 4, view });
  const saved = () => savedWords({ id: "S2", from: "S1", carried: [{ apartment: "F1-01" }, { apartment: "F1-02" }], not_carried: [{ apartment: "F1-03", why: "x" }], not_fitting: ["F1-01", "F1-04"] });
  const rows = () => wallsRows([{ id: "F2-03", floor: 2, unit: "u", type: "3r", area: 71.94, range: { min: 60, max: 80, inside: true }, outline: true, retyped: false, entrance_moved: false, changed: true }], { carry: { "F2-03": {} }, notCarried: [] });

  assert.deepEqual(head(), ["F2-03", "from J7-A", "4 steps", "Valid, target not met", "71.9 m²", "3r (brief 2r)", "furniture 92", "hall 11 %"]);
  assert.deepEqual(cardHead({ apartment: "F2-03", variant: null, steps: 1, view: null }), ["F2-03", "from one room", "1 step", "Not checked yet"]);
  assert.equal(verdictWords("done", { valid: false, target_met: false, failed: [1, 2] }), "Not valid: 2 lines not met");
  assert.equal(verdictWords("done", { valid: false, target_met: false, failed: [1] }), "Not valid: 1 line not met");
  assert.equal(verdictWords("running", null), "Checking");
  assert.equal(verdictWords("failed", null), "The check failed");
  assert.equal(verdictWords("done", null), "Not judged");
  assert.equal(verdictWords("done", null, ["the plan has no room"]), "Not a plan yet: the plan has no room");
  assert.deepEqual(cardNotes({ resumed: null, notes: ["the door between the corridor and the bathroom is dropped"], refused: "the corridor would fall into two parts", flags: [], error: "boom" }), ["Not done: the hall would fall into two parts.", "The door between the hall and the bath is dropped.", "The check failed: boom"]);
  assert.equal(flagWords("Bed", "the bedroom", ["crosses a wall of the bedroom", "overlaps the wardrobe"]), "The bed in the bedroom crosses a wall of the bedroom, overlaps the wardrobe.");
  assert.deepEqual(typeItems(["Open kitchen", "Corridor"], ["Loggia"]), [{ value: "Open kitchen", label: "Kitchen", tag: "open" }, { value: "Corridor", label: "Hall", tag: null }, { value: "Loggia", label: "Loggia", tag: "zone" }]);
  assert.deepEqual(aptChip({ id: "F2-03", type: "3r", area: 71.94 }), ["F2-03", "3r", "71.9 m²"]);
  assert.deepEqual(aptChip({ id: "F2-03", type: null, area: null }), ["F2-03", "no type", "– m²"]);
  assert.deepEqual(typeChoices([{ id: "t3", name: "3r", minArea: 60, maxArea: 80 }], "3r"), [{ name: "3r", range: "60 to 80 m²", on: true }]);
  assert.deepEqual(rows(), [{ id: "F2-03", text: "F2-03 3r · 71.9 m² (mix 60 to 80 m²)", outside: false, follow: "its rooms follow" }]);
  assert.deepEqual(wallsHead("S1", 3), ["Walls of S1", "3 steps"]);
  assert.equal(saved(), "Saved as S2 (from S1); the rooms of F1-01 and F1-02 followed (being measured); the designs of F1-03 did not follow; F1-04 has no design that fits now");
  assert.equal(savedWords({ id: "S2", from: "S1", again: true }), "S2 has these walls already: opened again");
  assert.equal(doorWords(PLAN, { room: "b", from: "h" }), "the door between the corridor and the bedroom 1");
  assert.equal(roomWords(PLAN)("c"), "the bedroom 2");
  assert.equal(roomWords(PLAN)("#"), "the outside");
  assert.deepEqual([metres(0.625), metres(2.5), partsWords(2), partsWords(12)], ["0.625 m", "2.5 m", "two parts", "12 parts"]);
  assert.equal(fixedWords({ kind: "outline" } as never), "the apartment's outline: move it from outside");
  assert.equal(fixedWords({ kind: "fixed" } as never), "fixed: the building's outline, a core or a corridor");
  assert.equal(restWords({ kind: "point" } as never), "drag to draw a wall from here (with Shift a room line)");
  assert.equal(restWords({ kind: "wall", seg: { kind: "free", from: 0, to: 2 } } as never), "free-standing · 1.25 m");
  assert.equal(closedWallRefusal({ low: "F1-01", high: "F1-02" }, (a) => a === "F1-02"), "the wall between F1-01 and F1-02 stays: F1-02 is locked (unlock to move it)");
  assert.equal(closedWallRefusal({ low: "F1-01", high: "F1-02" }, () => true), "the wall between F1-01 and F1-02 stays: F1-01 and F1-02 are locked (unlock to move it)");
  assert.deepEqual(badgeOf({ key: null, asked: null, since: 1000, why: null, at: 0 }, "F2-04", 7400), { busy: true, text: "Refurnishing F2-04 · 6 s" });
  assert.deepEqual(badgeOf({ key: null, asked: null, since: null, why: "the check brought no furniture", at: 0 }, "F2-04", 0), { busy: false, text: "Not furnished: the check brought no furniture" });
  assert.deepEqual([furnishingWords(1), furnishingWords(2), furnishingWords(0)], ["Furnishing 1 apartment", "Furnishing 2 apartments", null]);
  assert.equal(nothingWhy(null, { score: null, complete: false, rooms: { b: { missing_steps: ["Bed", "Wardrobe"] } } }, () => "Bedroom"), "Bedroom: no place for Bed, Wardrobe");
  assert.equal(nothingWhy(" ", null), "the Furnisher placed no furniture in this plan");
  assert.equal(enterRefusal(null), null);
  assert.deepEqual([rangeNote(), outsideRange(), enterRefused(), notOffered()], [RANGE_NOTE, OUTSIDE_RANGE, ENTER_REFUSED, NOT_OFFERED]);

  german(() => {
    assert.deepEqual(head(), ["F2-03", "aus J7-A", "4 Schritte", "Gültig, Ziel nicht erreicht", "71,9 m²", "3 Zi. (Vorgabe 2 Zi.)", "Möblierbarkeit 92", "Flur 11 %"]);
    assert.equal(verdictWords("done", { valid: false, target_met: false, failed: [1] }), "Nicht gültig: 1 Kriterium nicht erfüllt");
    assert.equal(verdictWords("running", null), "Wird geprüft");
    assert.deepEqual(typeItems(["Open kitchen", "Corridor"], ["Loggia"]), [{ value: "Open kitchen", label: "Küche", tag: "offen" }, { value: "Corridor", label: "Flur", tag: null }, { value: "Loggia", label: "Loggia", tag: "Zone" }]);
    assert.deepEqual(aptChip({ id: "F2-03", type: "3r", area: 71.94 }), ["F2-03", "3 Zi.", "71,9 m²"]);
    assert.deepEqual(rows(), [{ id: "F2-03", text: "F2-03 3 Zi. · 71,9 m² (Mix 60 bis 80 m²)", outside: false, follow: "die Räume werden mitgeführt" }]);
    assert.deepEqual(wallsHead("S1", 1), ["Wände von S1", "1 Schritt"]);
    assert.equal(saved(), "Gespeichert als S2 (aus S1); die Räume von F1-01 und F1-02 wurden mitgeführt (werden gemessen); die Entwürfe von F1-03 wurden nicht mitgeführt; F1-04 hat keinen Entwurf, der jetzt passt");
    assert.equal(doorWords(PLAN, { room: "b", from: "h" }), "Tür zwischen Flur und Schlafzimmer 1");
    assert.equal(roomWords(PLAN)("c"), "Schlafzimmer 2");
    assert.deepEqual([metres(0.625), partsWords(2)], ["0,625 m", "2 Teile"]);
    assert.equal(fixedWords({ kind: "fixed" } as never), "fest: Gebäudeumriss, Kern oder Flur");
    assert.equal(restWords({ kind: "wall", seg: { kind: "free", from: 0, to: 2 } } as never), "frei stehend · 1,25 m");
    assert.equal(closedWallRefusal({ low: "F1-01", high: "F1-02" }, () => true), "die Wand zwischen F1-01 und F1-02 bleibt: F1-01 und F1-02 sind gesperrt (zum Verschieben die Sperre aufheben)");
    assert.deepEqual(badgeOf({ key: null, asked: null, since: 1000, why: null, at: 0 }, "F2-04", 7400), { busy: true, text: "F2-04 wird neu möbliert · 6 s" });
    assert.deepEqual([furnishingWords(1), furnishingWords(2)], ["1 Wohnung wird möbliert", "2 Wohnungen werden möbliert"]);
    assert.equal(nothingWhy(null, { score: null, complete: false, rooms: { b: { missing_steps: ["Bed", "Wardrobe"] } } }, () => "Bedroom"), "Schlafzimmer: kein Platz für Bett, Kleiderschrank");
    assert.equal(flagWords("Bed", "the bedroom", ["schneidet eine Wand im Raum Schlafzimmer"]), "Bett (Schlafzimmer) schneidet eine Wand im Raum Schlafzimmer.");
    assert.notEqual(enterRefused(), ENTER_REFUSED);
    assert.equal(ENTER_REFUSED.startsWith("save or discard"), true);
  });
  assert.equal(roomWords(PLAN)("c"), "the bedroom 2");
});

test("German names a room bare and says each sentence whole", () => {
  const de = textsIn(EDITOR_OPS, "de");
  assert.deepEqual(["the bedroom 2", "Hall", "corridor", "Child 1", "the open kitchen", "WC", "loggia", "x", "Bad"].map(roomDe), ["Schlafzimmer 2", "Flur", "Flur", "Kinderzimmer 1", "Offene Küche", "WC", "Loggia", "x", "Bad"]);
  const wall = de.stepWall("Flur", "Bad", false);
  assert.equal(de.moved(wall, 1, "0,625 m"), "Wand zwischen Flur und Bad um 1 Rasterschritt (0,625 m) verschoben");
  assert.equal(de.wallsTogether(3, 2, "1,25 m"), "3 Wände gemeinsam um 2 Rasterschritte (1,25 m) verschoben");
  assert.equal(de.wallsTogether(3, null, ""), "3 Wände gemeinsam verschoben");
  assert.equal(de.cutByWall("Schlafzimmer", "WC", 4), "Schlafzimmer durch eine neue Wand geteilt: neuer Raum WC mit 4 Rasterfeldern");
  assert.equal(de.retyped("Schlafzimmer", "Children"), "Schlafzimmer zu Kinderzimmer geändert");
  assert.equal(de.roomsMoved("Bad", false, ["2,5 m", "1,25 m"], ["Küche"]), "Bad um 2,5 m, dann 1,25 m verschoben, Küche mitgeschoben");
  assert.equal(de.freeJoins({ kind: "between", a: "Flur", b: "Bad" }), "die frei stehende Wand trifft auf die Wand zwischen Flur und Bad");
  assert.equal(de.endComesAway({ kind: "outline" }), "das Ende der frei stehenden Wand löst sich von dem Wohnungsumriss");
  assert.equal(de.entranceMovedInto("Flur", 3), "Eingang verschoben entlang der Eingangswand, dahinter liegt Flur, jetzt 3 Rasterschritte breit");
  assert.ok(de.entranceMovedInto("Flur", null).startsWith(de.entranceMoved) && de.entranceMoved.startsWith(de.entranceLead) && de.entranceTwoRooms.startsWith(de.entranceLead) && de.entrancePartlyOutside.startsWith(de.entranceLead));
  assert.equal(de.entranceMovedStaying("Flur").replace(de.entranceMoved, de.entranceMovesLead), "Eingang verschiebt sich entlang der Eingangswand, bleibt im Raum Flur");
  assert.equal(de.pushedReaches(["Küche"], null), "Küche würde geteilt und erreicht mitgeschoben den Wohnungsumriss");
  assert.equal(de.cellsNoRoom(1), "1 Rasterfeld des neuen Umrisses gehört zu keinem Raum");
  assert.equal(de.noWallForDoor(2), "keine Wand zwischen zwei Räumen nimmt eine Tür mit 2 Rasterschritten auf");
  assert.equal(de.overlaps("Wardrobe"), "überschneidet sich mit: Kleiderschrank");
  assert.equal(de.rangeTo(47.5, 60), "47,5 bis 60 m²");
});

test("the problems of a check: English as the page words them, German from stc's table by the server's codes", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const en = stc("en"), de = stc("de");
  assert.ok(en.sentences["problem.R13.not_a_tree"] && de.sentences["problem.R13.not_a_tree"] && de.sentences["problem.REACH.no_entrance_room"], "stc's tables have changed: pick other codes for this test");
  const check: Verdict = {
    valid: false, target_met: false,
    failed: [{ id: "doors", title: "One way into every room", why: null, rules: ["R13", "REACH"], title_code: null }],
    failures: [{ rule: "R13", kind: "not_a_tree", text: "R13 the doors do not form a tree" }, { rule: "REACH", kind: "no_entrance_room", text: "REACH no room" }],
    problems: [
      { text: "The doors and openings do not form one way into every room", room: null, title: "One way into every room", line: "doors", code: "problem.R13.not_a_tree", params: {} },
      { text: "No room lies behind the entrance", room: null, title: "One way into every room", line: "doors", code: null, params: {} },
    ],
  };
  const english = [{ text: "The doors and openings do not form one way into every room", room: null, title: "One way into every room" }, { text: "No room lies behind the entrance", room: null, title: "One way into every room" }];
  assert.deepEqual(problemLines(check, () => null), english);
  setServerTables({ lang: "de", sentences: de.sentences, names: { ...en.names, ...de.names } });
  assert.deepEqual(problemLines(check, () => null), english, "English does not read the server's lines");
  german(() => {
    const lines = problemLines(check, () => null);
    assert.equal(lines[0].text, de.sentences["problem.R13.not_a_tree"]);
    assert.equal(lines[1].text, "No room lies behind the entrance", "a line without a code stays English");
    assert.equal(lines[0].title, "One way into every room");
    // an answer without the server's lines: the page's own English
    assert.deepEqual(problemLines({ ...check, problems: null }, () => null), english);
  });
});
