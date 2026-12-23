// 2026-12-23, before the fair: a change of the building that would remove the locks of the design in use is asked about
// first (ui/LocksDialog.tsx; ui/useBuilding.ts holds the change until the answer), and Start over in a project with a
// kept start says that it becomes empty again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { locksLost } from "../src/studio/aptMarks";
import type { AptMark } from "../src/studio/aptMarks";
import { parseProjectAnswer } from "../src/studio/project";
import { startOverAsk } from "../src/studio/startOver";
import { FRAME } from "../src/texts/frame";
import { textsIn } from "@spatialtimber/ui/lang";
import { LocksDialog } from "../src/ui/LocksDialog";
import { seedBuilding, useBuilding } from "../src/ui/useBuilding";
import type { Building, MayChange } from "../src/ui/useBuilding";

const mark = (x: Partial<AptMark> = {}): AptMark => ({ locked: false, by: null, takenOut: false, empty: false, rooms: [], ...x });
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

/** The drawing with the question `mayChange`; what it saved and what it recorded for the undo. */
function drawing(mayChange?: MayChange) {
  let s: Building | null = null;
  const saved: BuildingInputs[] = [];
  const records: [BuildingInputs, BuildingInputs][] = [];
  function Probe() {
    s = useBuilding({ locked: false, active: false, onChange: (b) => saved.push(b), say: () => undefined, onRecord: (a, b) => records.push([a, b]), mayChange });
    useState(0);
    return null;
  }
  renderToString(createElement(Probe));
  return { s: s as unknown as Building, saved, records };
}

test("locks are lost by a change of the storeys or the mix, not by a change of the supports; a locked room counts", () => {
  const a = seedBuilding();
  const storeys = { ...a, program: { ...a.program, floors: a.program.floors + 1 } };
  const supports = { ...a, supportPoints: [...a.supportPoints, { id: "x", x: 1.25, y: 0 }] };
  const marks = { "F1-01": mark({ locked: true, by: "hand" }), "F1-02": mark(), "F1-03": mark({ rooms: ["b"] }), "F1-04": mark({ locked: true, by: "auto" }) };
  assert.equal(locksLost(a, storeys, marks), 3);
  assert.equal(locksLost(a, supports, marks), 0);
  assert.equal(locksLost(a, storeys, { "F1-02": mark() }), 0, "nothing locked: nothing to ask");
});

test("nothing to ask: the change is made at once", async () => {
  const d = drawing(() => null);
  d.s.setProgram({ floors: 4 });
  assert.equal(d.saved.length, 1);
  assert.equal(await d.s.settled(), true);
});

test("asked: nothing is saved before the answer; a no leaves the building, a yes makes every change that waited, as one step", async () => {
  for (const yes of [false, true]) {
    let answer: (v: boolean) => void = () => undefined;
    let asked = 0;
    const d = drawing(() => { asked++; return new Promise((r) => { answer = r; }); });
    let said = 0;
    d.s.setBuilding((b) => ({ ...b, program: { ...b.program, floors: 4 } }), () => said++);
    d.s.setProgram({ apartmentsPerCore: 5 });
    assert.deepEqual([asked, d.saved.length, d.records.length, said], [1, 0, 0, 0], "asked once, nothing made yet");
    const settled = d.s.settled();
    answer(yes);
    assert.equal(await settled, yes);
    await new Promise((r) => setTimeout(r, 0));
    if (!yes) assert.deepEqual([d.saved.length, d.records.length, said], [0, 0, 0]);
    else {
      assert.deepEqual([asked, d.saved.length, d.records.length, said], [1, 1, 1, 1], "not asked again, one save, one step");
      assert.equal(d.saved[0].program.floors, 4);
      assert.equal(d.saved[0].program.apartmentsPerCore, 5);
    }
  }
});

test("the question names the apartments and keeps the locks by the first button", () => {
  const h = renderToString(createElement(LocksDialog, { n: 1, onAnswer: () => undefined }));
  assert.match(h, /role="alertdialog"/);
  assert.match(h, /A lock is set in 1 apartment\./);
  assert.match(textsIn(FRAME, "en").locksAskWhy(3), /^Locks are set in 3 apartments\./);
  assert.match(textsIn(FRAME, "de").locksAskWhy(1), /^In 1 Wohnung ist eine Sperre gesetzt\./);
  assert.match(textsIn(FRAME, "de").locksAskWhy(3), /^In 3 Wohnungen sind Sperren gesetzt\..* im Variantenbaum erhalten\.$/);
  assert.ok(h.indexOf("Keep the locks") < h.indexOf("Change the building"));
});

test("the page's wiring: the drawing, the undo and the agent's change cards ask the same question", () => {
  const app = src("ui/App.tsx");
  assert.match(app, /useBuilding\(\{ mayChange: locksAsk\.mayChange,/);
  assert.match(app, /saveBuilding: p\.saveBuilding, mayChange: locksAsk\.mayChange,/);
  assert.equal(app.match(/if \(!\(await b\.settled\(\)\)\) return refusedSaid\(\(t\) => t\.chLocksKept\);/g)?.length, 2, "the storeys and mix card, the areas card");
  assert.match(src("ui/useStudioUndo.ts"), /if \(answer && !\(await answer\)\) return \{ refused: textsIn\(EDITOR\)\.locksKept \};/);
});

test("Start over: a project with a kept start becomes empty again, any other closes", () => {
  const raw = (more: object) => ({ folder: "x", project: { format: "stc-studio-project@2", version: 1, id: "p-1", name: "A", buildings: [{ id: "B1", building: null }], subdivisions: [], current: null }, ...more });
  assert.equal(parseProjectAnswer(raw({ can_start_over: true })).canStartOver, true);
  assert.equal(parseProjectAnswer(raw({})).canStartOver, false);
  assert.match(startOverAsk(true), /becomes empty again/);
  assert.match(startOverAsk(), /closes and stays saved/);
  assert.match(src("ui/App.tsx"), /startOverAsk=\{opened \? startOverAsk\(empties\) : undefined\}/);
});
