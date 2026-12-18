// The plan editor's page parts in German (src/texts/editor.ts): English reads as before, German says each sentence
// whole, and the logic's words (the one undo, the outlines line, a tag's design sheet) follow the language shown at
// the moment they are read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { missingGerman, setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR } from "../src/texts/editor";
import { noteOf, studioUndo } from "../src/studio/undo";
import { outlineBlock, outlineLine } from "../src/studio/outlines";
import { sheetOf } from "../src/studio/nameTag";
import { buildingStep } from "../src/ui/useStudioUndo";
import { RoomNameTag } from "../src/ui/NameTag";
import { screenBox } from "../src/studio/boxPlace";
import { OriginPill } from "../src/ui/editor/OriginChip";
import { EditCard } from "../src/ui/editor/EditCard";
import type { CardProps } from "../src/ui/editor/EditCard";
import { scanFile, SRC } from "../tools/germanScan";
import path from "node:path";

const FILES = ["ui/editor/EditorLayer.tsx", "ui/editor/FloorLevel.tsx", "ui/editor/EditCard.tsx", "ui/editor/OriginChip.tsx", "ui/editor/Chips.tsx", "ui/editor/PlanSvg.tsx", "ui/editor/entranceArrow.ts",
  "editor/Shell.tsx", "editor/main.tsx", "studio/undo.ts", "ui/useStudioUndo.ts", "ui/NameTag.tsx", "studio/nameTag.ts", "studio/outlines.ts", "ui/useOutlineEdit.ts"];

test("the editor's table has its German, and its files carry no English of their own", () => {
  assert.deepEqual(missingGerman(EDITOR), []);
  for (const f of FILES) assert.deepEqual(scanFile(path.join(SRC, f)).map((x) => `${f}:${x.line} ${x.rule}: ${x.text}`), []);
});

test("the editor's English reads as before", () => {
  const en = textsIn(EDITOR, "en");
  assert.equal(en.undoKey, "Undo (Ctrl+Z)");
  assert.equal(en.redoKey, "Redo (Ctrl+Shift+Z or Ctrl+Y)");
  assert.equal(en.editing("F2-03"), "Editing F2-03");
  assert.equal(en.allProblems(3), "all 3 problems");
  assert.equal(en.hinge("the door between the hall and the bedroom", "automatic"), "Hinge the door between the hall and the bedroom at its other end (F; now automatic)");
  assert.equal(en.opens(en.theEntrance, en.outOfApartment, en.setByHand), "Open the entrance out of the apartment (Shift+F; now set by hand)");
  assert.equal(en.opens("the door", en.intoRoom("the bath"), en.automatic), "Open the door into the bath (Shift+F; now automatic)");
  assert.equal(en.backToAutomatic(true, "the bath"), "The entrance back to its automatic direction: into the apartment, toward the larger part of the room");
  assert.equal(en.backToAutomatic(false, "the bath"), "The door back to its automatic direction: into the bath, toward the larger part of the room");
  assert.equal(en.openWall("the hall", "the living"), "Open the wall: no wall between the hall and the living, still two rooms (O)");
  assert.equal(en.openPiece("the hall", "the living", "1.25 m"), "Open this piece: no wall between the hall and the living over 1.25 m, still two rooms (O)");
  assert.equal(en.removePiece("the hall", "the living", false), "Remove: the hall and the living become one room (Delete)");
  assert.equal(en.removePiece("the hall", "the living", true), "Remove: the hall and the living become one room, the rest of the wall stands free (Delete)");
  assert.equal(en.doorOfHere("0.625 m"), "A door of 0.625 m here (D)");
  assert.equal(en.newRoomIs("Bedroom"), "The new room is a … (a click elsewhere keeps Bedroom)");
  assert.equal(en.programPlaces("the bedroom 2"), "Let the program place the bedroom 2");
  assert.equal(`+1.25 m · ${en.wallsCount(2)} · ${en.stops("the bath would be 0.625 m wide")}`, "+1.25 m · 2 walls · stops: the bath would be 0.625 m wide");
  assert.equal(en.oneMoreStep(en.and(["the door goes", "the bath closes"])), "one more step and the door goes and the bath closes");
  assert.equal(en.wide("the bath", "1.875 m"), "the bath 1.875 m wide");
  assert.equal(en.legs(["1.25 m", "0.625 m"]), "1.25 m, then 0.625 m");
  assert.equal(en.pushesAlong(en.and(["the bath", "the hall"])), "pushes the bath and the hall along");
  assert.equal(en.stretchTip("1.25 m"), "1.25 m of the wall · drag it across to move it on its own, or open it (O), a door (D)");
  assert.equal(en.doorWidth("0.875 m"), "door 0.875 m");
  assert.equal(en.closesRoom("9.4 m²"), "closes a room of 9.4 m²");
  assert.equal(en.closesRooms(["9.4 m²", "6.3 m²"]), "closes 2 rooms: 9.4 m² and 6.3 m²");
  // the walls level
  assert.equal(en.wallMoved(en.wallBetween("F1-01", "F1-02"), 1, 0.625), "the wall between F1-01 and F1-02 moved 1 step (0.625 m)");
  assert.equal(en.wallMoved(en.anApartmentWall, 2, 1.25), "an apartment wall moved 2 steps (1.25 m)");
  assert.equal(en.wallSplit(en.wallBetween("F1-01", "F1-02")), "the wall between F1-01 and F1-02 split");
  assert.equal(en.becomesType("F2-03", "3r"), "F2-03 becomes a 3r");
  assert.equal(en.entranceMoved("F2-03"), "the entrance of F2-03 moved");
  assert.equal(en.apartmentWallsNote(en.aStep), "apartment walls: a step");
  assert.equal(en.apartmentLabel("3r", 71.94), "3r · 71.9 m²");
  assert.equal(en.apartmentLabel("3r", null), "3r");
  assert.equal(en.typeListHead("F2-03"), "F2-03: the type (ranges as information)");
  assert.equal(`+1.25 m · ${en.notAllowed("F1-02 would be too small")}`, "+1.25 m · not allowed: F1-02 would be too small");
  assert.equal(en.saveSubdivisionTitle("S3"), "Save as a new subdivision from S3; S3 stays as it is (Ctrl+S)");
  assert.equal(en.notDone("the wall is fixed"), "Not done: the wall is fixed.");
  assert.equal(en.toEnter("save or discard the walls first"), "To enter an apartment, save or discard the walls first.");
  // the try-out page
  assert.equal(en.openingFolder("p1"), "Opening p1 …");
  assert.equal(`S4 saved${en.notMeasuredJobs(2)}`, "S4 saved; 2 could not be measured: see their jobs");
  assert.equal(en.savedNote("J7-A", "one wall moved."), "J7-A saved: one wall moved.");
  assert.equal(en.acceptTitle("J7-A", "F2-03"), "Accept J7-A for F2-03");
  assert.equal(en.insideHint("F2-03"), "Inside F2-03: click an object for what it offers, drag walls, doors and furniture, drag on the floor to draw walls (Shift: room lines; W: a click per corner); Esc leaves.");
});

test("the editor's German says each sentence whole", () => {
  const de = textsIn(EDITOR, "de");
  assert.equal(de.undoKey, "Rückgängig (Strg+Z)");
  assert.equal(de.editing("F2-03"), "F2-03 wird bearbeitet");
  assert.equal(de.wallMoved(de.wallBetween("F1-01", "F1-02"), 2, 1.25), "die Wand zwischen F1-01 und F1-02 um 2 Rasterschritte verschoben (1,25 m)");
  assert.equal(de.wallMoved(de.anApartmentWall, 1, 0.625), "eine Wohnungstrennwand um 1 Rasterschritt verschoben (0,625 m)");
  assert.equal(de.becomesType("F2-03", "3r"), "F2-03 erhält den Typ 3 Zi.");
  assert.equal(de.apartmentLabel("3r", 71.94), "3 Zi. · 71,9 m²");
  assert.equal(de.removePiece("A", "B", true), "Entfernen: A und B werden ein Raum, der Rest der Wand steht frei (Entf)");
  assert.equal(de.closesRooms(["9,4 m²", "6,3 m²"]), "schließt 2 Räume: 9,4 m² und 6,3 m²");
  assert.equal(de.notMeasuredJobs(1), "; 1 konnte nicht gemessen werden: siehe die zugehörigen Aufträge");
  assert.equal(de.acceptTitle("J7-A", "F2-03"), "J7-A für F2-03 übernehmen");
  assert.equal(de.takeOut, "Grundriss herausnehmen");
});

const D = { accepted: "J7/F2-03/A", designs: [{ id: "J7/F2-03/A", job: "J7", variant: "J7-A" }] } as never;
const NAMES = { sheet: "design sheet", task: "task" } as never;
const edit = { before: { b: {} as never, on: "B1", leave: null }, after: {} as never };
const opened = { buildingInUse: "B2", current: "S1", buildings: [] } as never;

test("the editor's logic words follow the language shown at the moment they are read", async () => {
  const e = { id: 1, domain: "x", scope: null, words: "storeys 3 to 4", at: 0 };
  const ok = { step: "apartments" as const, plan: true, inUse: "S1", running: false };
  const notes: string[] = [];
  studioUndo.clear();
  studioUndo.setSay((m) => notes.push(m));
  try {
    assert.equal(noteOf("undo", e), "Undone: storeys 3 to 4");
    assert.equal(outlineBlock({ ...ok, plan: false }), "not in Floor");
    assert.equal(outlineBlock({ ...ok, inUse: null }), "Choose an option first: its outlines can be moved once it is the subdivision in use");
    assert.equal(outlineBlock({ ...ok, running: true }), "Something is running: wait for it or stop it, then move the outlines");
    assert.equal(outlineLine("S1", null, "G1-3"), "Moving the outlines of S1: drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.");
    assert.equal(outlineLine("S1", "G2-7", "G1-3"), "Moving the outlines of S1, the subdivision in use (option G2-7 is edited once it is chosen): drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.");
    assert.equal(sheetOf(D, "J7/F2-03/A", NAMES)!.title, "Open the design sheet of J7-A (task J7)");
    assert.deepEqual(buildingStep("undo", edit, opened, null, true), { kind: "refused", why: "a subdivision is being chosen" });
    assert.deepEqual(buildingStep("undo", edit, opened, null), { kind: "refused", why: "it was made on building B1, and building B2 is in use now" });
    await studioUndo.undo();
    await studioUndo.redo();
    assert.deepEqual(notes, ["Nothing to undo", "Nothing to redo"]);
    setLang("de");
    assert.equal(noteOf("undo", e), "Rückgängig gemacht: storeys 3 to 4");
    assert.equal(noteOf("redo", e), "Wiederholt: storeys 3 to 4");
    assert.equal(outlineBlock({ ...ok, plan: false }), "nicht im Schritt Geschoss");
    assert.match(outlineLine("S1", "G2-7", "G1-3"), /^Die Umrisse von S1, der verwendeten Aufteilung, werden verschoben \(Variante G2-7 wird bearbeitet, sobald sie gewählt ist\): .+ Strg\+Z .+ als neue Aufteilung\.$/);
    assert.equal(sheetOf(D, "J7/F2-03/A", NAMES)!.title, "Auftragsblatt von J7-A öffnen (Auftrag J7)");
    assert.deepEqual(buildingStep("undo", edit, opened, null), { kind: "refused", why: "die Änderung entstand an Gebäude B1, verwendet wird jetzt Gebäude B2" });
    await studioUndo.undo();
    assert.equal(notes[notes.length - 1], "Nichts rückgängig zu machen");
  } finally {
    setLang("en");
    studioUndo.setSay(() => undefined);
    studioUndo.clear();
  }
});

test("the editor's components draw their words in the language shown", () => {
  const html = (el: Parameters<typeof renderToString>[0]) => renderToString(el).replace(/<!-- -->/g, "");
  const tag = () => html(createElement(RoomNameTag, { box: screenBox({ x: 100, y: 100 }, { x: 200, y: 200 }), size: { w: 800, h: 600 }, name: "Bedroom 2", area: "12.5 m²", type: "Bedroom", open: true, onToggle: () => undefined, onRetype: () => undefined, sheet: null, onOpenSheet: () => undefined, editable: true }));
  const pill = () => html(createElement(OriginPill, { origin: { source: "Archive", n: 1, of: 2, prev: null, next: "x", unmet: [], onStep: () => undefined } as never }));
  const card = (): string => html(createElement(EditCard, { apartment: "F2-03", variant: null, steps: 1, view: null, notes: [], canUndo: true, canRedo: false, dirty: true, saving: false, error: null, folded: false, showFailed: true, roomName: () => null, grid: 0.625, onRoom: () => undefined, selected: null, onAll: () => undefined, onFold: () => undefined, onFailed: () => undefined, onUndo: () => undefined, onRedo: () => undefined, onSave: () => undefined, onDiscard: () => undefined } satisfies CardProps));
  try {
    assert.ok(tag().includes('title="Change the type of this room: the apartment opens with the change"') && tag().includes('aria-label="Room type"') && tag().includes('<div class="ex-list-head">Room type</div>'), tag());
    assert.ok(pill().includes('aria-label="Previous variant" title="Previous variant"') && pill().includes('title="Criteria: '), pill());
    for (const x of ['aria-label="Editing F2-03"', 'title="Fold to one line"', 'title="Undo (Ctrl+Z)" aria-label="Undo"', 'title="Redo (Ctrl+Shift+Z or Ctrl+Y)" aria-label="Redo"', 'title="Throw this edit away and start again from the design">discard</button>', 'title="Save the edit as one more design of this apartment (Ctrl+S)">Save as variant</button>'])
      assert.ok(card().includes(x), `${x}\n${card()}`);
    setLang("de");
    // a component that reads its texts with the hook draws English in a server render (the hook's server snapshot),
    // so only the card, which reads the language shown, is looked at in German here
    for (const x of ['aria-label="F2-03 wird bearbeitet"', 'title="Rückgängig (Strg+Z)" aria-label="Rückgängig"', ">verwerfen</button>", ">Als Variante speichern</button>"]) assert.ok(card().includes(x), `${x}\n${card()}`);
  } finally {
    setLang("en");
  }
});
