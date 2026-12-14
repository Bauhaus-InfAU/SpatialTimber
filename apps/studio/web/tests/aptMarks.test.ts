// H342 (T028; IN20, IN104 to IN107; proposal H337 v3, section 06): apartments selected by a box, taken out and locked on
// the plan. The pure parts (studio/aptMarks.ts, studio/placeScope.ts, studio/outlines.ts) and the page's wiring read from its
// source: the drawing classes (one lock for a hand lock and IN20's; the hatch of an interior taken out), what L and
// Delete do with a selection, the box in single-floor and in All, the scope a run of Apartments sends, Apartments out of
// date after a take-out, Floor stopping when no floor plan keeps the locked apartments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { FloorLayout } from "../src/building/her";
import type { Apartment } from "../src/building/subdivision";
import { aptClasses, boxOf, boxPick, boxSelection, emptyWord, lockChange, lockTitle, markOf, marksOf, ringTouches, selectedApartments, selectionWords, takeOutOf } from "../src/studio/aptMarks";
import type { AptMark } from "../src/studio/aptMarks";
import type { AptDesigns } from "../src/studio/contract";
import { staleSteps } from "../src/studio/outlines";
import { scopeForRun } from "../src/studio/placeScope";

const d = (x: Partial<AptDesigns>): AptDesigns => ({ accepted: null, ...x });
const designs: Record<string, AptDesigns> = {
  "F1-01": d({ accepted: "J7/F1-01/A", lock: { locked: true, by: "hand" } }),
  "F1-02": d({ accepted: "J3/F1-02/A", lock: { locked: true, by: "auto" } }),
  "F1-03": d({ accepted: "J1/F1-03/A", lock: { locked: false, by: null } }),
  "F1-04": d({ accepted: null, taken_out: "2026-12-08T10:00:00", lock: { locked: false, by: null } }),
  "F1-05": d({ accepted: null, taken_out: null, lock: { locked: true, by: "hand" } }),
};

test("H342: the marks from the designs answer, and the drawing classes: one lock for a hand lock and IN20's, the hatch of an interior taken out", () => {
  const m = marksOf(designs);
  assert.deepEqual(m["F1-01"], { locked: true, by: "hand", takenOut: false, empty: false, rooms: [] });
  assert.deepEqual(m["F1-02"], { locked: true, by: "auto", takenOut: false, empty: false, rooms: [] });
  assert.deepEqual(m["F1-04"], { locked: false, by: null, takenOut: true, empty: true, rooms: [] });
  assert.deepEqual(markOf(undefined), { locked: false, by: null, takenOut: false, empty: true, rooms: [] });
  // a taken_out time beside a design in use (an old mark) does not draw the hatch
  assert.equal(markOf(d({ accepted: "J1/F1-03/A", taken_out: "x" })).takenOut, false);
  assert.deepEqual(aptClasses(m["F1-01"], false), ["dz-locked", "dz-locked-hand"]);
  assert.deepEqual(aptClasses(m["F1-02"], true), ["dz-sel", "dz-locked", "dz-locked-auto"]);
  assert.deepEqual(aptClasses(m["F1-03"], false), []);
  assert.deepEqual(aptClasses(m["F1-04"], false), ["dz-takenout"]);
  assert.deepEqual(aptClasses(m["F1-05"], false), ["dz-locked", "dz-locked-hand", "dz-empty"], "an empty apartment can be locked: it stays empty");
  assert.equal(emptyWord(m["F1-04"]), "taken out");
  assert.equal(emptyWord(m["F1-05"]), null);
  assert.equal(emptyWord(m["F1-03"]), null);
  assert.match(lockTitle("F1-01", m["F1-01"]), /locked by you/);
  assert.match(lockTitle("F1-02", m["F1-02"]), /chose, edited or had its interior redesigned/);
  assert.match(lockTitle("F1-03", m["F1-03"]), /unlocked/);
});

test("H342: L locks the selection, or unlocks it when every one is locked; Delete takes out those with an interior", () => {
  const m = marksOf(designs);
  assert.deepEqual(lockChange(["F1-01", "F1-03", "F1-04"], m), { "F1-03": true, "F1-04": true }, "the unlocked ones are locked; F1-01 stays");
  assert.deepEqual(lockChange(["F1-01", "F1-02"], m), { "F1-01": false, "F1-02": false }, "all locked: all unlocked by hand (IN20's too)");
  assert.equal(lockChange([], m), null);
  assert.deepEqual(takeOutOf(["F1-01", "F1-03", "F1-04", "F1-05"], m), ["F1-01", "F1-03"]);
  assert.deepEqual(selectionWords(["F1-03", "F1-04", "F1-01"], m), { head: "3 selected", lock: "lock all", takeOut: "take out 2" });
  assert.deepEqual(selectionWords(["F1-01", "F1-02"], m), { head: "2 selected", lock: "unlock all", takeOut: "take out" });
  assert.deepEqual(selectionWords(["F1-04", "F1-05"], m), { head: "2 selected", lock: "lock all", takeOut: null });
  const sel = [
    { apartment: "F1-01", room: null, design: null },
    { apartment: "F1-01", room: { key: "r1", name: "Bedroom" }, design: null },
    { apartment: "F1-03", room: null, design: null },
  ];
  assert.deepEqual(selectedApartments(sel), ["F1-01", "F1-03"]);
});

// two floors of two 5 x 4 m units side by side; the stack drawn 20 m apart (her floorStackOffset)
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const layouts = [0, 1].map((floor) => ({ floor, units: [{ id: `u${floor}a`, rings: [rect(0, 0, 5, 4)] }, { id: `u${floor}b`, rings: [rect(5, 0, 10, 4)] }] })) as unknown as FloorLayout[];
const apartments: Apartment[] = [0, 1].flatMap((floor) => ["a", "b"].map((k, i) => ({ id: `F${floor + 1}-0${i + 1}`, floor, unitId: `u${floor}${k}`, typeName: "2r", area: 20, plannedAs: null })));

test("H342: a box selects every apartment it touches, in All on every floor of the stack and with the floor selector on its floor only", () => {
  assert.equal(ringTouches(rect(0, 0, 5, 4), boxOf({ x: 1, y: 1 }, { x: 2, y: 2 })), true, "a box inside the ring");
  assert.equal(ringTouches(rect(0, 0, 5, 4), boxOf({ x: -1, y: -1 }, { x: 11, y: 5 })), true, "a box around it");
  assert.equal(ringTouches(rect(0, 0, 5, 4), boxOf({ x: 2, y: -1 }, { x: 3, y: 5 })), true, "a box across it, no corner inside either");
  assert.equal(ringTouches(rect(0, 0, 5, 4), boxOf({ x: 6, y: 1 }, { x: 7, y: 2 })), false);
  const all = { layouts, offset: 20, apartments, only: null };
  assert.deepEqual(boxPick(boxOf({ x: 4, y: 1 }, { x: 6, y: 2 }), all), ["F1-01", "F1-02"]);
  assert.deepEqual(boxPick(boxOf({ x: 4, y: 21 }, { x: 6, y: 22 }), all), ["F2-01", "F2-02"], "the second floor, drawn 20 m lower");
  assert.deepEqual(boxPick(boxOf({ x: 1, y: 1 }, { x: 2, y: 22 }), all), ["F1-01", "F2-01"], "a box over two floors");
  assert.deepEqual(boxPick(boxOf({ x: 4, y: 21 }, { x: 6, y: 22 }), { ...all, only: 0 }), [], "the floor selector on floor 1: floor 2 is not shown");
  assert.deepEqual(boxPick(boxOf({ x: 4, y: 21 }, { x: 6, y: 22 }), { ...all, only: 1 }), ["F2-01", "F2-02"]);
  const was = [{ apartment: "F1-01", room: null, design: "J1/F1-01/A" }];
  assert.deepEqual(boxSelection(was, ["F1-01", "F1-02"], false, () => null).map((x) => x.apartment), ["F1-01", "F1-02"]);
  assert.deepEqual(boxSelection(was, ["F1-01", "F2-02"], true, (a) => `J9/${a}/A`), [was[0], { apartment: "F2-02", room: null, design: "J9/F2-02/A" }], "Shift adds, once each");
});

test("H342: the scope a run of Apartments sends; Apartments out of date while an interior is taken out", () => {
  assert.equal(scopeForRun("empty", false, 13, 10), "empty", "only the missing");
  assert.equal(scopeForRun("unlocked", false, 13, 10), "unlocked", "the missing and every unlocked one");
  assert.equal(scopeForRun("empty", true, 13, 13), "unlocked", "run again with every apartment filled: as before");
  assert.equal(scopeForRun("empty", true, 13, 10), "empty");
  const base = { edited: false, apartments: 13, inUse: 10, filled: true, structureRun: true, structureCurrent: false, parentStructure: false, made: 2 };
  assert.equal(staleSteps({ ...base, takenOut: 3 }).interiors, true);
  assert.equal(staleSteps({ ...base, takenOut: 0 }).interiors, false);
  assert.equal(staleSteps(base).interiors, false);
});

test("H342: the page's wiring: Delete and L in Select, the box, the undo's domain, Floor's stop, the run's scope", () => {
  const canvas = readFileSync(new URL("../src/ui/DesignCanvas.tsx", import.meta.url), "utf8");
  assert.match(canvas, /e\.key === "Delete" \|\| e\.key === "Backspace"\) && sel\.length && now\.acts\.takeOut/);
  assert.match(canvas, /e\.key\.toLowerCase\(\) === "l" && sel\.length && now\.acts\.lock/);
  assert.match(canvas, /boxPick\(boxOf\(b\.a, w\), model\)/);
  const floor = readFileSync(new URL("../src/ui/editor/FloorLevel.tsx", import.meta.url), "utf8");
  assert.match(floor, /if \(!s\.sel && selApt\) return false;/, "the plan editor leaves Delete on one selected apartment to the take-out");
  assert.match(canvas, /outside the layer: its clip/, "the action bar sits outside the clipped layer");
  const acts = readFileSync(new URL("../src/ui/useAptActions.ts", import.meta.url), "utf8");
  assert.match(acts, /studioUndo\.register\(DOMAIN/);
  assert.match(acts, /which === "undo" \? x\.before : x\.node/, "Ctrl+Z goes back to the variant before the take-out");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /lk && !lk\.kept\) return \{ ok: false/);
  const run = readFileSync(new URL("../src/ui/useRun.ts", import.meta.url), "utf8");
  // H352: one control of the choice, the Apartments card's "Place"; the run reads it (no store in the browser)
  assert.match(run, /scopeForRun\(n0\.place \?\? "empty", again/);
  assert.doesNotMatch(canvas, /PlaceChoice/, "no second control on the plan");
  const m: Record<string, AptMark> = { a: { locked: false, by: null, takenOut: false, empty: false, rooms: [] } };
  assert.deepEqual(lockChange(["a"], m), { a: true });
});
