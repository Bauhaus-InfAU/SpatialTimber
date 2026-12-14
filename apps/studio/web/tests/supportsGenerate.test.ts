// The supports generated again (H318, IN86; a regression of H308): "+ Add" offers "Supports: generate" and "Supports:
// mirrored" on an outline, a selected support's bar offers Generate again, Mirrored and Clear all, each one step of the
// studio's one undo (through `setBuilding` and its `onRecord`); the tool list says where to find them while there are
// none. The hook runs in react-dom/server as in tests/buildingSelect.test.ts: every call is made in its first render.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { prepare } from "../src/building/model";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { ADD_WORDS, AddMenu, SUPPORT_ACTIONS, addMenuItems, selectionFacts, supportAction } from "../src/site/SelectionBar";
import { toolItems } from "../src/site/tools";
import { buildingChangeWords } from "../src/studio/buildingWords";

/** The hook with `calls` made one per render; every recorded edit lands in `records`. */
function run(calls: ((s: Building) => void)[], records: [BuildingInputs, BuildingInputs][] = []): Building {
  let last: Building | null = null;
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined, onRecord: (a, b) => records.push([a, b]) });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) {
      calls[i++](s);
      tick((t) => t + 1);
    }
    return null;
  }
  renderToString(createElement(Probe));
  return last as unknown as Building;
}

test("+ Add offers the supports generated on an outline (IN134: one placement, no mirrored entry), in plain words", () => {
  assert.deepEqual(addMenuItems(true), ["core", "support", "supports"]);
  assert.deepEqual(addMenuItems(false), ["outline", "core"], "no supports without an outline");
  assert.equal(ADD_WORDS.supports.name, "Supports: generate");
  assert.equal("supports-mirrored" in ADD_WORDS, false);
  // the menu is on the page: the canvas's tool bar holds it, and it opens on "+ Add"
  const bc = readFileSync(new URL("../src/ui/BuildingCanvas.tsx", import.meta.url), "utf8");
  assert.match(bc, /<AddMenu s=\{s\} \/>/);
  const s = run([]);
  assert.match(renderToString(createElement(AddMenu, { s })), /aria-haspopup="menu"[^>]*>\+ Add</);
});

test("generate, generate again and clear all: each change one step of the one undo, from + Add and from a selected support's bar", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let afterGen = 0, afterMirror = 0;
  const r = run(
    [
      (s) => s.add("supports"),
      (s) => { afterGen = s.building.supportPoints.length; s.selectItem("supports"); },
      (s) => {
        const f = selectionFacts(s.building, s.selection, s.picked, s.overSpacedIds);
        assert.equal(f.supports, true, "the bar of the selected supports offers the actions");
        supportAction(s, "generate");
      },
      (s) => { afterMirror = s.building.supportPoints.length; s.pickOnCanvas({ support: s.building.supportPoints[0].id }, false); },
      (s) => {
        const f = selectionFacts(s.building, s.selection, s.picked, s.overSpacedIds);
        assert.deepEqual([f.kind, f.supports], ["support", true], "one support selected: its bar offers them too");
        supportAction(s, "clear");
      },
    ],
    records,
  );
  assert.ok(afterGen > 4, `supports generated at once: ${afterGen}`);
  assert.ok(afterMirror > 4, `supports mirrored: ${afterMirror}`);
  assert.equal(r.building.supportPoints.length, 0, "Clear all removes every support");
  assert.equal(r.selection.length, 0, "nothing stays selected after Clear all");
  // IN134 (H367): one placement by spacing, deterministic: placing them again gives the same supports, no step of the undo
  assert.equal(afterMirror, afterGen);
  assert.equal(records.length, 2, "two edits that change something, two steps of the one undo");
  assert.deepEqual(records.map(([a, b]) => buildingChangeWords(a, b)), [`added ${afterGen} supports`, `deleted ${afterMirror} supports`]);
  // the undo of the last step brings the supports back exactly
  assert.equal(records[1][0].supportPoints.length, afterMirror);
  assert.deepEqual(SUPPORT_ACTIONS.map((a) => a.name), ["Generate again", "Clear all"]);
  // the bar draws the actions for supports only
  const bar = readFileSync(new URL("../src/site/SelectionBar.tsx", import.meta.url), "utf8");
  assert.match(bar, /\{f\.supports && SUPPORT_ACTIONS\.map/);
  const seed = run([]);
  const core = seed.building.shapes.find((x) => x.kind === "core")!;
  assert.equal(selectionFacts(seed.building, [core.id], null).supports, false, "a core's bar does not offer them");
});

test("the tool list's Supports line says where to generate them while there are none", () => {
  const s = run([]);
  const b = s.building;
  assert.equal(b.supportPoints.length, 0);
  const it = toolItems(b, prepare(b)).find((i) => i.id === "supports")!;
  assert.equal(it.value, "none yet: + Add, Supports");
  const noCores: BuildingInputs = { ...b, shapes: b.shapes.filter((x) => x.kind === "contour") };
  assert.equal(toolItems(noCores, prepare(noCores)).find((i) => i.id === "supports")!.value, "place the support points");
});
