// The stages (DESIGN.md section 6): the building steps fold away after the choice; another subdivision is opened from
// the strip; "Choose another subdivision" goes back to the browser; the way back restores the design where the architect
// left it (selection and open sheet), and a subdivision opened again shows its own. The building (AP18): fixed once a
// subdivision is chosen on it; "Change the building" opens it again, the first change makes the next version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialWorkspace, saveTarget, shownBuilding, stageReducer, versionNote } from "../src/studio/stages";
import type { BuildingVersion, SubdivisionRef } from "../src/studio/contract";
import type { StageEvent, Workspace } from "../src/studio/stages";

const run = (w: Workspace, ...events: StageEvent[]) => events.reduce(stageReducer, w);
const F203 = { apartment: "F2-03", room: null, design: null };
const F104 = { apartment: "F1-04", room: null, design: "J2/F1-04/A" };

test("a new project starts in the building stage; an opened one in the design of its current subdivision", () => {
  assert.equal(run(initialWorkspace, { type: "opened", current: null }).stage, "building");
  const w = run(initialWorkspace, { type: "opened", current: "S2" });
  assert.deepEqual([w.stage, w.current, w.strip], ["design", "S2", false]);
});

test("choosing a subdivision folds the building steps away", () => {
  const w = run(initialWorkspace, { type: "opened", current: null }, { type: "chosen", id: "S1" });
  assert.deepEqual([w.stage, w.current, w.strip, w.selection], ["design", "S1", false, []]);
  assert.equal(run(w, { type: "strip" }).strip, true);
  assert.equal(run(w, { type: "strip" }, { type: "strip" }).strip, false);
});

test("choose another subdivision and come back to the design where the architect left it", () => {
  let w = run(initialWorkspace, { type: "opened", current: "S1" }, { type: "select", selection: [F203] }, { type: "sheet", job: "J7" });
  w = run(w, { type: "strip", open: true }, { type: "chooseAnother" });
  assert.deepEqual([w.stage, w.returnTo, w.strip], ["building", "S1", false]);
  w = run(w, { type: "back" });
  assert.deepEqual([w.stage, w.current, w.selection, w.sheet], ["design", "S1", [F203], "J7"]);
});

test("a new choice from the browser starts empty; opening S1 again restores S1", () => {
  let w = run(initialWorkspace, { type: "opened", current: "S1" }, { type: "select", selection: [F203] }, { type: "sheet", job: "J7" });
  w = run(w, { type: "chooseAnother" }, { type: "chosen", id: "S2" });
  assert.deepEqual([w.stage, w.current, w.selection, w.sheet, w.returnTo], ["design", "S2", [], null, null]);
  w = run(w, { type: "select", selection: [F104] }, { type: "strip", open: true }, { type: "open", id: "S1" });
  assert.deepEqual([w.current, w.selection, w.sheet, w.strip], ["S1", [F203], "J7", false]);
  w = run(w, { type: "open", id: "S2" });
  assert.deepEqual([w.current, w.selection, w.sheet], ["S2", [F104], null]);
});

test("back without a subdivision to return to changes nothing", () => {
  const w = run(initialWorkspace, { type: "opened", current: null });
  assert.equal(run(w, { type: "back" }), w);
});

// ── the versions of the building (AP18): fixed after the choice, going back to change it ──
const B = (id: string, from: string | null, subdivisions: string[]): BuildingVersion => ({ id, from, created: null, building: null, fixed: subdivisions.length > 0, subdivisions });
const S = (id: string, building: string): SubdivisionRef => ({ id, key: `G1-${id.slice(1)}`, apartments: 21, building });

test("a new project: the building B1 is drawn and saved into B1 until a subdivision is chosen on it", () => {
  const w = run(initialWorkspace, { type: "opened", current: null });
  const shown = shownBuilding(w, [B("B1", null, [])], []);
  assert.deepEqual(shown, { version: "B1", edit: "draft", from: null });
  assert.deepEqual(saveTarget(shown), { version: "B1" });
  const after = run(w, { type: "chosen", id: "S1" });
  assert.deepEqual(shownBuilding(after, [B("B1", null, ["S1"])], [S("S1", "B1")]), { version: "B1", edit: null, from: null });
});

test("fixed after the choice: the design, and choosing another subdivision, show the building fixed", () => {
  const vs = [B("B1", null, ["S1"])];
  const subs = [S("S1", "B1")];
  let w = run(initialWorkspace, { type: "opened", current: "S1" });
  assert.deepEqual(shownBuilding(w, vs, subs), { version: "B1", edit: null, from: null });
  w = run(w, { type: "chooseAnother" });
  assert.deepEqual([w.stage, w.changing, w.returnTo], ["building", false, "S1"]);
  const shown = shownBuilding(w, vs, subs);
  assert.deepEqual(shown, { version: "B1", edit: null, from: null });
  assert.equal(saveTarget(shown), null, "a fixed building is never saved");
  const note = versionNote(shown, vs);
  assert.equal(note.change, true);
  assert.match(note.text, /^Building B1 is fixed: subdivision S1 was chosen on it\./);
});

test("going back to change the building: the first change makes B2; leaving without a change makes nothing", () => {
  const vs1 = [B("B1", null, ["S1"])];
  const subs1 = [S("S1", "B1")];
  let w = run(initialWorkspace, { type: "opened", current: "S1" }, { type: "select", selection: [F203] }, { type: "strip", open: true }, { type: "changeBuilding" });
  assert.deepEqual([w.stage, w.changing, w.returnTo, w.strip], ["building", true, "S1", false]);
  let shown = shownBuilding(w, vs1, subs1);
  assert.deepEqual(shown, { version: "B1", edit: "new", from: "B1" });
  assert.deepEqual(saveTarget(shown), { from: "B1" }, "the first change goes to building_new from B1");
  assert.match(versionNote(shown, vs1).text, /^Your first change starts building B2, a copy of B1/);
  // back without a change: the design of S1 as the architect left it, the building B1 fixed, no new version asked for
  const back = run(w, { type: "back" });
  assert.deepEqual([back.stage, back.current, back.selection, back.changing], ["design", "S1", [F203], false]);
  assert.equal(saveTarget(shownBuilding(back, vs1, subs1)), null);
  // the first change made B2 (the server answered): changes go into B2, not fixed
  const vs2 = [B("B1", null, ["S1"]), B("B2", "B1", [])];
  shown = shownBuilding(w, vs2, subs1);
  assert.deepEqual(shown, { version: "B2", edit: "draft", from: "B1" });
  assert.deepEqual(saveTarget(shown), { version: "B2" });
  assert.match(versionNote(shown, vs2).text, /^Building B2, a new version from B1: it is fixed once you choose a subdivision on it\./);
  // generate and choose on B2: S2, the design shows B2 fixed; S1 opens with B1
  const vs3 = [B("B1", null, ["S1"]), B("B2", "B1", ["S2"])];
  const subs3 = [S("S1", "B1"), S("S2", "B2")];
  w = run(w, { type: "chosen", id: "S2" });
  assert.deepEqual([w.stage, w.current, w.changing, w.returnTo], ["design", "S2", false, null]);
  assert.deepEqual(shownBuilding(w, vs3, subs3), { version: "B2", edit: null, from: null });
  w = run(w, { type: "open", id: "S1" });
  assert.deepEqual([w.current, w.selection], ["S1", [F203]]);
  assert.deepEqual(shownBuilding(w, vs3, subs3), { version: "B1", edit: null, from: null });
  // from the fixed building step ("Choose another subdivision"), the rail's "Change the building" opens it for a change
  w = run(w, { type: "chooseAnother" }, { type: "changeBuilding" });
  assert.deepEqual([w.stage, w.changing, w.returnTo], ["building", true, "S1"]);
  assert.deepEqual(shownBuilding(w, vs3, subs3), { version: "B1", edit: "new", from: "B1" });
});

test("a version not fixed yet is continued, from whichever subdivision the architect goes back", () => {
  const vs = [B("B1", null, ["S1"]), B("B2", "B1", ["S2"]), B("B3", "B2", [])];
  const subs = [S("S1", "B1"), S("S2", "B2")];
  const w = run(initialWorkspace, { type: "opened", current: "S1" }, { type: "changeBuilding" });
  assert.deepEqual(shownBuilding(w, vs, subs), { version: "B3", edit: "draft", from: "B2" });
  assert.equal(versionNote(shownBuilding(w, vs, subs), vs).change, false);
});

test("the step bar moves the stage (IN76): steps 0 to 2 the building, 0 fixed, 1 and 2 open for a change; 3 to 5 the design of the current subdivision", () => {
  const vs: BuildingVersion[] = [{ id: "B1", from: null, building: null, fixed: true, subdivisions: ["S1"] }];
  const subs = [S("S1", "B1")];
  const opened = run(initialWorkspace, { type: "opened", current: "S1" });
  const zero = run(opened, { type: "step", building: true, changing: false });
  assert.equal(zero.stage, "building");
  assert.deepEqual(shownBuilding(zero, vs, subs), { version: "B1", edit: null, from: null }, "step 0 shows the building fixed");
  const one = run(zero, { type: "step", building: true, changing: true });
  assert.deepEqual(shownBuilding(one, vs, subs), { version: "B1", edit: "new", from: "B1" }, "step 1: the first change starts a new version");
  assert.equal(run(one, { type: "step", building: true, changing: false }).changing, false, "back to step 0: fixed again");
  const back = run(one, { type: "step", building: false, changing: true });
  assert.equal(back.stage, "design");
  assert.equal(back.current, "S1");
  assert.equal(run(initialWorkspace, { type: "step", building: false, changing: true }).stage, "building", "no subdivision: the design steps wait for one");
});

test("a subdivision chosen in step 2 is the current one and the page stays on step 2; the design steps open it", () => {
  const w = run(initialWorkspace, { type: "step", building: true, changing: true }, { type: "chosen", id: "S1", stay: true });
  assert.equal(w.stage, "building");
  assert.equal(w.current, "S1");
  const d = run(w, { type: "step", building: false, changing: true });
  assert.equal(d.stage, "design");
  assert.equal(d.current, "S1");
  assert.equal(run(initialWorkspace, { type: "chosen", id: "S2" }).stage, "design", "without stay: the design, as before");
});
