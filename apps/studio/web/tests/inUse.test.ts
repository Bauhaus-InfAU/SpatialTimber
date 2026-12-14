// The design in use as one chain (T022, H300; the architect's review round 3, R35, R36, R44, R47; src/studio/chain.ts): the page's
// rule is the server's (stc_studio.project `in_use`, tests/integration/test_studio_in_use.py); a change
// of the building empties Floor, Apartments and Walls; the Building step always shows the building in use, editable; the
// storeys drawn in 3D stand on the picked roof only when the subdivision in use lies on the picked building.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Matrix4, Vector3 } from "three";
import { afterBuildingChange, inUseOf, shownInUse } from "../src/studio/chain";
import { parseProjectAnswer } from "../src/studio/project";
import type { BuildingVersion, SubdivisionRef } from "../src/studio/contract";
import { initialWorkspace, saveTarget, stageReducer } from "../src/studio/stages";
import { madeUpTo, openingStep } from "../src/studio/steps";
import { frameAngle } from "../src/site/storeys";
import { planToScene, setbackProposal } from "../src/site/plan";
import type { P2, SiteRef } from "../src/site/plan";

const B = (id: string, from: string | null, subdivisions: string[]): BuildingVersion => ({ id, from, created: null, building: null, fixed: subdivisions.length > 0, subdivisions });
const S = (id: string, building: string, from: string | null = null): SubdivisionRef => ({ id, key: `G4-4`, apartments: 20, building, from });

// The architect's "test 26-12-01" as they left it (2026-12-03): S1 to S3 chosen on B1, a new building picked into B2 (not fixed),
// then S4 made from S3 by moving outlines (still on B1); project.json has no `building_in_use` yet
const VS = [B("B1", null, ["S1", "S2", "S3", "S4"]), B("B2", "B1", [])];
const SUBS = [S("S1", "B1"), S("S2", "B1"), S("S3", "B1"), S("S4", "B1", "S3")];

test("the rule: the building in use is the one set last; the subdivision in use only while it lies on it", () => {
  // their project: B2 in use, nothing after it (R35: no old subdivision over the new building)
  assert.deepEqual(inUseOf(VS, SUBS, "S4", null), { building: "B2", subdivision: null });
  // written by the new server: as it says
  assert.deepEqual(inUseOf(VS, SUBS, "S4", "B1"), { building: "B1", subdivision: "S4" });
  assert.deepEqual(inUseOf(VS, SUBS, "S4", "B2"), { building: "B2", subdivision: null });
  // without a version not fixed: the current subdivision's; a new project: B1 and nothing
  assert.deepEqual(inUseOf(VS.slice(0, 1), SUBS, "S2", null), { building: "B1", subdivision: "S2" });
  assert.deepEqual(inUseOf([B("B1", null, [])], [], null, null), { building: "B1", subdivision: null });
  // an unknown name falls back to the rule
  assert.deepEqual(inUseOf(VS, SUBS, "S9", "B7"), { building: "B2", subdivision: null });
});

test("a change of the building empties the steps after it; a choice and opening a subdivision fill them again", () => {
  const u = { building: "B1", subdivision: "S4" };
  // a new version from the fixed B1 (a new pick, outline, grid, cores, supports, storeys): nothing chosen on it
  assert.deepEqual(afterBuildingChange(u, "B2", SUBS), { building: "B2", subdivision: null });
  // a change saved into the version the subdivision in use lies on keeps it (only before a choice: B1 is fixed after)
  assert.deepEqual(afterBuildingChange({ building: "B3", subdivision: "S5" }, "B3", [...SUBS, S("S5", "B3")]), { building: "B3", subdivision: "S5" });
  // what the step bar makes of it: nothing made after the building, the project opens on Building
  const facts = { hasSubdivision: false, apartments: 0, withDesign: 0, filled: false, structureCurrent: false };
  assert.equal(madeUpTo(facts), 0);
  assert.equal(openingStep(facts), "building");
  // the page's workspace leaves the old subdivision (nothing of it drawn), keeping where the architect left it for later
  let w = stageReducer(initialWorkspace, { type: "opened", current: "S4" });
  w = stageReducer(w, { type: "select", selection: [{ apartment: "F1-02", room: null, design: null }] });
  w = stageReducer(w, { type: "cleared" });
  assert.deepEqual([w.stage, w.current, w.returnTo, w.selection], ["building", null, null, []]);
  w = stageReducer(w, { type: "open", id: "S4" });
  assert.deepEqual([w.stage, w.current, w.selection.length], ["design", "S4", 1]);
});

test("the answer of project_open: an older server's answer is read with the same rule; the server's own name wins", () => {
  const project = { format: "stc-studio-project@2", version: 1, id: "p-1", name: "test 26-12-01", created: "", buildings: VS.map((v) => ({ id: v.id, from: v.from, building: null })), subdivisions: SUBS, current: "S4" };
  const sub = { key: "G4-4~1", floors: [], apartments: [] };
  const old = parseProjectAnswer({ folder: "x", project, current: "S4", subdivision: sub });
  assert.deepEqual([old.buildingInUse, old.current, old.subdivision, old.project.current], ["B2", null, null, null]);
  const now = parseProjectAnswer({ folder: "x", project, current: "S4", subdivision: sub, building_in_use: "B1" });
  assert.deepEqual([now.buildingInUse, now.current, !!now.subdivision], ["B1", "S4", true]);
});

test("R36: the Building step shows the building in use and can change it, after Floor, Apartments or Walls were made", () => {
  // on a fixed version (a subdivision was chosen on it): the first change starts a new version from it
  const fixed = shownInUse(false, { building: "B1", subdivision: "S4" }, VS);
  assert.deepEqual(fixed, { version: "B1", edit: "new", from: "B1" });
  assert.deepEqual(saveTarget(fixed), { from: "B1" });
  // on the version not fixed yet (their B2): into it
  const draft = shownInUse(false, { building: "B2", subdivision: null }, VS);
  assert.deepEqual(draft, { version: "B2", edit: "draft", from: "B1" });
  assert.deepEqual(saveTarget(draft), { version: "B2" });
  // never another version not fixed than the one in use (before: the draft B2 was shown whenever one existed, also
  // with S1 of B1 in use, so Floor drew S1 over B2)
  assert.deepEqual(shownInUse(false, { building: "B1", subdivision: "S1" }, VS).version, "B1");
  // in Apartments and Walls it is shown fixed
  assert.deepEqual(shownInUse(true, { building: "B1", subdivision: "S4" }, VS), { version: "B1", edit: null, from: null });
});

// ── R47: the storeys in 3D stand on the picked roof ─────────────────────────────────────────────────────────────────
// The architect's B2 (Stiftsweg 14, 16, 18 picked in 3D) and B1 (their first building, drawn by hand around the origin)
const SITE: SiteRef = {
  id: "berlin-demonstrator", buildings: ["DEBE03YY700049dM"], anchor: { x: -67.176, z: -45.853 }, bearingDeg: 132.3206, roofHeight: 17.65, northDeg: 317.6794,
  setback: "first-grid-line", roof: [[[0, 0], [53.082, -0.006], [53.082, 9.864], [0, 9.862]]],
};
const B1_OUTLINE: P2[] = [[-20, -10], [20, -10], [20, 3.75], [-20, 3.75]];

/** The place of a plan point in the scene as Storeys3D puts its storeys: the group at the anchor and the roof's height,
 *  turned by `frameAngle` (src/site/Storeys3D.tsx). */
function storeyPoint(px: number, py: number, site: SiteRef): Vector3 {
  const m = new Matrix4().makeTranslation(site.anchor.x, site.roofHeight + 0.02, site.anchor.z).multiply(new Matrix4().makeRotationY(frameAngle(site.bearingDeg)));
  return new Vector3(px, 0, py).applyMatrix4(m);
}
function inside(ring: { x: number; z: number }[], x: number, z: number, tol = 1e-3): boolean {
  // inside, or on an edge within `tol`
  let on = false, inn = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if ((b.z > z) !== (a.z > z) && x < ((a.x - b.x) * (z - b.z)) / (a.z - b.z) + b.x) inn = !inn;
    const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
    if (Math.hypot(a.x + t * dx - x, a.z + t * dz - z) < tol) on = true;
  }
  return inn || on;
}

test("R47: the storeys' footprint on the building in use lies on the picked roof, at its height", () => {
  const roof = SITE.roof[0].map(([x, y]) => planToScene(x, y, SITE.anchor, SITE.bearingDeg));
  // the outline the pick sets (set back to the first full grid line), which every subdivision of B2 fills
  const outline = setbackProposal(SITE.roof)!;
  assert.ok(outline.length >= 4);
  for (const [x, y] of outline) {
    const v = storeyPoint(x, y, SITE);
    assert.ok(inside(roof, v.x, v.z), `${x},${y} -> ${v.x.toFixed(3)},${v.z.toFixed(3)} is off the roof`);
    assert.ok(Math.abs(v.y - (SITE.roofHeight + 0.02)) < 1e-9);
  }
  // the outline of B1, on which S4 was chosen, stands beside the roof (review3/9.png) ...
  const off = B1_OUTLINE.filter(([x, y]) => { const v = storeyPoint(x, y, SITE); return !inside(roof, v.x, v.z); });
  assert.ok(off.length >= 2, "B1's outline would stand beside the picked roof");
  // ... which is why S4 is no longer in use once B2 is: nothing of it is drawn on B2's roof
  assert.equal(inUseOf(VS, SUBS, "S4", null).subdivision, null);
});
