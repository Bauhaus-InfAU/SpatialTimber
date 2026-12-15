// Q1 (T033, 2026-12-10, request in apps/studio/REQUESTS.md): place again from the settings in every layer, leaving
// a layer releases its selection and focus, a second click on the open layer's section leaves it, the walls between
// apartments drag in Apartments and Walls (a click still selects the apartment). Each behind the switch `q1` (on by
// default; `?q1=off` or localStorage `stc.request.q1` = "off" gives version 53's behaviour). The pure rules, then their
// wiring in the components (read as source, as tests/lockFixes.test.ts does).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REQUEST_ON, requestOn } from "../src/studio/requests";
import { leaveReleases, placeOffered, sectionClick } from "../src/studio/buildingLayers";
import { closedWallPress, closedWallRefusal, floorTakes } from "../src/studio/editor/gestures";
import type { FloorTarget } from "../src/studio/editor/gestures";
import type { Segment } from "../src/studio/editor/segments";

const store = (v: string | null) => ({ getItem: (k: string) => (k === "stc.request.q1" ? v : null) });
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("the switch: on by default, off by the address or the storage, the address wins", () => {
  assert.equal(REQUEST_ON.q1, true, "outside a browser every request is on");
  assert.equal(requestOn("q1", "", null), true);
  assert.equal(requestOn("q1", "?folder=x", store(null)), true);
  assert.equal(requestOn("q1", "?q1=off", null), false);
  assert.equal(requestOn("q1", "?a=1&q1=0", null), false);
  assert.equal(requestOn("q1", "", store("off")), false);
  assert.equal(requestOn("q1", "?q1=on", store("off")), true, "the address wins over the storage");
  assert.equal(requestOn("q1", "?q1=maybe", store(null)), true, "an unknown word reads as on");
  const refusing = { getItem: () => { throw new Error("private mode"); } };
  assert.equal(requestOn("q1", "", refusing), true, "a storage that refuses reads as on");
});

test("1. place from the settings: every placed layer with the switch on, only hand-adjusted ones off", () => {
  assert.equal(placeOffered({ hand: "", off: false, q1: true }), true, "the Supports with nothing moved by hand get it");
  assert.equal(placeOffered({ hand: "2 adjusted by hand", off: false, q1: true }), true);
  assert.equal(placeOffered({ hand: "", off: true, q1: true }), false, "not before a building is picked");
  assert.equal(placeOffered({ hand: "", off: false, q1: false }), false, "version 53: none without hand adjustments");
  assert.equal(placeOffered({ hand: "1 adjusted by hand", off: false, q1: false }), true);
  const tab = src("ui/BuildingTab.tsx");
  assert.match(tab, /onPlace=\{active && placeOffered\(\{ hand: row\.hand, off, q1 \}\) \? \(\) => s\.placeLayer\(l\) : undefined\}/, "the row asks the rule");
  assert.match(tab, /s\.placeLayer\(l\)/, "the button places the layer again (and the ones after it)");
});

test("2. leaving a layer releases its selection and the focus inside its section", () => {
  assert.equal(leaveReleases({ was: true, now: false, q1: true }), true);
  assert.equal(leaveReleases({ was: false, now: false, q1: true }), false);
  assert.equal(leaveReleases({ was: false, now: true, q1: true }), false, "opening releases nothing");
  assert.equal(leaveReleases({ was: true, now: true, q1: true }), false);
  assert.equal(leaveReleases({ was: true, now: false, q1: false }), false, "version 53: the focus ring stays");
  const tab = src("ui/BuildingTab.tsx");
  assert.match(tab, /if \(release && el && box\.current\?\.contains\(el\)\) el\.blur\(\);/, "the section lets go of the focus inside it");
  const app = src("ui/App.tsx");
  assert.match(app, /if \(leaveReleases\(\{ was: !!was, now: !!layer, q1: REQUEST_ON\.q1 \}\)\) clearBuildingSelection\(\);/, "the page clears the building's selection");
});

test("3. a click on a layer's section: opens it; on the open one outside its controls it leaves it", () => {
  assert.equal(sectionClick({ active: false, off: false, control: false, q1: true }), "open");
  assert.equal(sectionClick({ active: false, off: false, control: true, q1: true }), "open", "a control of a closed section opens it, as before");
  assert.equal(sectionClick({ active: true, off: false, control: false, q1: true }), "close", "a second click leaves it, as Esc does");
  assert.equal(sectionClick({ active: true, off: false, control: true, q1: true }), null, "a stepper or a button of the open section keeps it open");
  assert.equal(sectionClick({ active: false, off: true, control: false, q1: true }), null, "nothing before a building is picked");
  assert.equal(sectionClick({ active: true, off: false, control: false, q1: false }), null, "version 53: only the title leaves it");
  assert.equal(sectionClick({ active: false, off: false, control: false, q1: false }), "open");
  const tab = src("ui/BuildingTab.tsx");
  assert.match(tab, /const a = sectionClick\(\{ active, off, control, q1 \}\);/);
  assert.match(tab, /if \(a === "close"\) onLayer\(null\);/);
  assert.match(tab, /onSelect=\{\(on\) => onLayer\(on \? l : null\)\}/, "opening a closed row is ui's LayerSection");
});

const seg = (low: string, high: string): Segment => ({ axis: "v", line: 12, from: 3, to: 9, id: "v12:3-9", low, high, kind: "apartment", movable: true });
const wall: FloorTarget = { kind: "wall", seg: seg("F1-01", "F1-02"), along: 5 };

test("4. a wall between apartments: held back while the walls are closed, its click the apartment's (H350)", () => {
  assert.equal(floorTakes(wall, false), false, "H350 unchanged: the press is not the wall's at once");
  assert.equal(closedWallPress(wall, { wallsOpen: false, q1: true }), true, "the press is held back for a drag");
  assert.equal(closedWallPress(wall, { wallsOpen: true, q1: true }), false, "open walls take the press themselves");
  assert.equal(closedWallPress(wall, { wallsOpen: false, q1: false }), false, "version 53: a drag draws a box");
  for (const t of [{ kind: "apartment", apt: "F1-01" }, { kind: "none" }, { kind: "entrance", apt: "F1-01" }, { kind: "fixed", seg: seg("F1-01", "") }] as FloorTarget[])
    assert.equal(closedWallPress(t, { wallsOpen: false, q1: true }), false, `not on ${t.kind}`);
});

test("4. a wall beside a locked apartment stays, in words", () => {
  assert.equal(closedWallRefusal(seg("F1-01", "F1-02"), () => false), null);
  assert.equal(closedWallRefusal(seg("F1-01", "F1-02"), (a) => a === "F1-02"), "the wall between F1-01 and F1-02 stays: F1-02 is locked (unlock to move it)");
  assert.equal(closedWallRefusal(seg("F1-01", "F1-02"), () => true), "the wall between F1-01 and F1-02 stays: F1-01 and F1-02 are locked (unlock to move it)");
});

test("4. the wiring: a held-back press becomes the wall's drag once it moves, else stays the canvas's click", () => {
  const floor = src("ui/editor/FloorLevel.tsx");
  assert.match(floor, /fpress = closedWallPress\(target, \{ wallsOpen: view\.wallsOpen !== false, q1: REQUEST_ON\.q1 \}\)/);
  assert.match(floor, /if \(!isDragMove\(pr\.start, \{ x: e\.clientX, y: e\.clientY \}, pr\.kind\)\) return false;\n    pr\.latent = false;\n    capture\(e\);\n    view\.claimPress\?\.\("plan"\);/, "a drag claims the press (no box, no selection on its click)");
  assert.match(floor, /if \(pr\.latent\) return false;/, "a press that never moved is the canvas's click");
  assert.match(floor, /closedWallRefusal\(pr\.target\.seg, \(apt\) => !!view\.aptActsFor\?\.\(apt\)\?\.locked\)/);
});
