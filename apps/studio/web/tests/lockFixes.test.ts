// H350 (T028; IN93, IN100, IN105): a click near a wall between apartments selects the apartment unless wall editing is
// the open layer (the pure rule `floorTakes` is in tests/editor/gestures.test.ts; here its wiring), and rooms are locked
// like apartments: L on selected rooms or the lock on a room's tag, the mark from the designs answer, the lock drawn in
// the room's corner, one step of the one undo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markOf, roomLockChange, roomLockTitle, roomsSelected } from "../src/studio/aptMarks";
import type { AptMark } from "../src/studio/aptMarks";
import type { AptDesigns, SelectionItem } from "../src/studio/contract";

const room = (apartment: string, key: string, name = "Bedroom"): SelectionItem => ({ apartment, room: { key, name }, design: "J1/x/A" });
const apt = (apartment: string): SelectionItem => ({ apartment, room: null, design: null });
const mark = (rooms: string[], empty = false): AptMark => ({ locked: false, by: null, takenOut: false, empty, rooms });

test("the click: the walls between apartments take a press only in Floor's edit of the outlines, in both views", () => {
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const floor = src("ui/editor/FloorLevel.tsx");
  assert.match(floor, /if \(!floorTakes\(target, view\.wallsOpen !== false\)\) \{/, "floorDown asks the rule before taking the press");
  assert.match(floor, /view\.wallsOpen === false \? \{ kind: "none" \} : t0/, "no wall hover while the walls are closed");
  const canvas = src("ui/DesignCanvas.tsx");
  assert.match(canvas, /wallsOpen: !!outlines,/, "open only while Floor's outlines are edited (single floor and All alike)");
});

test("room marks come from the designs answer; only rooms of an interior in use", () => {
  const d = (x: Partial<AptDesigns>): AptDesigns => ({ accepted: null, ...x });
  assert.deepEqual(markOf(d({ accepted: "J1/F1-01/A", room_locks: ["b", "c"] })).rooms, ["b", "c"]);
  assert.deepEqual(markOf(d({ room_locks: ["b"] })).rooms, [], "no interior in use: no locked room");
  assert.deepEqual(markOf(d({ accepted: "J1/F1-01/A" })).rooms, []);
});

test("L on rooms: lock the unlocked ones, unlock when all are locked, per apartment", () => {
  const marks = { "F1-01": mark(["b"]), "F1-02": mark([]), "F1-03": mark([], true) };
  assert.equal(roomsSelected([room("F1-01", "b")]), true);
  assert.equal(roomsSelected([room("F1-01", "b"), apt("F1-02")]), false, "a whole apartment in the selection: L locks apartments");
  assert.equal(roomsSelected([]), false);
  assert.deepEqual(roomLockChange([room("F1-01", "a"), room("F1-02", "c")], marks), { "F1-01": { a: true }, "F1-02": { c: true } });
  assert.deepEqual(roomLockChange([room("F1-01", "a"), room("F1-01", "b")], marks), { "F1-01": { a: true } }, "the locked one stays");
  assert.deepEqual(roomLockChange([room("F1-01", "b")], marks), { "F1-01": { b: false } }, "all locked: unlocked");
  assert.equal(roomLockChange([room("F1-03", "a")], marks), null, "an apartment without an interior has no room to lock");
  assert.match(roomLockTitle("F1-01", "Bedroom", true), /^Bedroom of F1-01 is locked: its walls, doors and furniture stay/);
});

test("the page's wiring: L, the room tag's lock, the drawn lock, the undo step", () => {
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const canvas = src("ui/DesignCanvas.tsx");
  assert.match(canvas, /e\.key\.toLowerCase\(\) === "l" && roomsSelected\(now\.acts\.selection\)/, "L on rooms comes before L on apartments");
  assert.match(canvas, /className="sn-aptlock sn-roomlock sn-hit-ignore hand"/, "the lock drawn in a locked room");
  assert.match(canvas, /lock=\{\s*onToggleRoomLock/, "the room tag carries the lock");
  assert.match(src("ui/NameTag.tsx"), /aria-pressed=\{lock\.locked\}/);
  assert.match(src("ui/App.tsx"), /onToggleRoomLock=\{\(rooms\) => void aptActs\.toggleRoomLock\(rooms\)\}/);
  const acts = src("ui/useAptActions.ts");
  assert.match(acts, /call<RoomsAnswer>\("rooms_lock"/);
  assert.match(acts, /x\.kind === "rooms"/, "Ctrl+Z sets the rooms back");
});
