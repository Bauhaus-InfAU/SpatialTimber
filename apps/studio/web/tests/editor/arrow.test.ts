// The entrance's arrow (src/ui/editor/entranceArrow.ts; H083, H080's open point c): it points into the apartment and
// lies beside the opening on the side the leaf does not swing to, outside for an entrance that opens in (as before) and
// just inside for one that opens out (AP30), so it is clear of the swing at every zoom. On the edit fixture's plans
// (fixtures/edit/ops.json, picked by property in edit_fixture.picks): K2 (F3-02 on T2-core: frame +1 +1, its entrance
// in the top wall) and K4 (F2-07: frame sx -1, its entrance moved onto the lower upright stretch of its entrance wall), each with the four directions of AP30, drawn as the page draws them (`editDrawing`,
// `drawnDoors`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { XY } from "../../src/design/model";
import { drawnDoors } from "../../src/studio/canvasDraw";
import type { DoorMark } from "../../src/studio/canvasDraw";
import { editDrawing } from "../../src/studio/editDraw";
import { moveEntrance } from "../../src/studio/editor/cells";
import type { EditBrief, EditPlan } from "../../src/studio/editor/cells";
import { ARROW_PX, entranceArrow } from "../../src/ui/editor/entranceArrow";

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "edit", "ops.json"), "utf8"));
const [K2, K4] = Object.keys(fx.cases) as [string, string];
const B2 = fx.cases[K2].brief as EditBrief;
const P2 = fx.cases[K2].plan as EditPlan;
const B4 = fx.cases[K4].brief as EditBrief;
// onto the lower upright stretch of its entrance wall (2 sides; x = 5 on the old building, x = 10 on T2-core)
const west4 = Math.min(...B4.entrance_wall.filter((w) => w.side === "E").map((w) => w.line));
const S4 = moveEntrance(fx.cases[K4].start as EditPlan, B4, [west4 + 0.2, 1.0]).plan;

const dot = (p: XY, q: XY) => p[0] * q[0] + p[1] * q[1];
const sub = (p: XY, q: XY): XY => [p[0] - q[0], p[1] - q[1]];
const turned = (plan: EditPlan, det: Record<string, string>): EditPlan => ({ ...plan, doors: plan.doors.map((d) => (d.from === "entrance" ? { ...d, ...det } : d)) });

/** The entrance as the page draws it, with the given details on its entries. */
function entranceOf(brief: EditBrief, plan: EditPlan): DoorMark {
  const d = editDrawing(brief, plan);
  assert.ok(d);
  const e = drawnDoors(d).filter((x) => x.entrance);
  assert.equal(e.length, 1);
  return e[0];
}

/** A point lies in the quarter circle the leaf sweeps: within the door's width of the hinge `a`, toward `b` along the
 *  opening and on the side the leaf opens to. */
const inSwing = (e: DoorMark, p: XY) => {
  const q = sub(p, e.a);
  return Math.hypot(q[0], q[1]) <= e.width + 1e-9 && dot(q, sub(e.b, e.a)) >= 0 && dot(q, e.toward) >= 0;
};

const PLANS: [string, EditBrief, EditPlan, "h" | "v"][] = [[K2, B2, P2, "h"], [`${K4} (sx -1)`, B4, S4, "v"]];
const ZOOMS = [6, 20, 60, 200];   // screen pixels per metre: zoomed far out to close in

test("the fixture's entrances: K2's in a level wall, K4's (frame sx -1) in an upright one", () => {
  assert.equal(B4.canonical_frame!.sx, -1);
  assert.ok(S4.doors.filter((d) => d.from === "entrance").every((d) => d.at[0] === west4), "K4's entrance moved onto its upright stretch");
  for (const [name, b, p, axis] of PLANS) {
    const e = entranceOf(b, p);
    assert.equal(Math.abs(e.a[axis === "h" ? 1 : 0] - e.b[axis === "h" ? 1 : 0]) < 1e-9, true, name);
    assert.ok(Math.abs(dot(e.inward, e.toward) - 1) < 1e-9, `${name}: by default the entrance opens in`);
  }
});

test("the arrow points in and lies on the side the leaf does not swing to, clear of the swing, in the four directions", () => {
  for (const [name, b, p] of PLANS)
    for (const hinge of ["low", "high"])
      for (const opens of ["room", "from"]) {
        const e = entranceOf(b, turned(p, { ...(hinge === "high" ? { hinge } : {}), ...(opens === "from" ? { opens } : {}) }));
        const out = opens === "from";
        assert.equal(dot(e.inward, e.toward) < 0, out, `${name} ${hinge} ${opens}: the leaf swings ${out ? "out" : "in"}`);
        const m: XY = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
        for (const ppm of ZOOMS) {
          const u = (px: number) => px / ppm;
          const r = entranceArrow(e, u);
          const why = `${name}, hinge ${hinge}, opens ${opens}, ${ppm} px/m`;
          assert.equal(r.inside, out, why);
          const [tip, c1, c2] = r.points;
          const baseMid: XY = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2];
          assert.ok(dot(sub(tip, baseMid), e.inward) > 0, `${why}: it points into the apartment`);
          for (const q of r.points) {
            assert.ok(dot(sub(q, m), e.toward) < 0, `${why}: on the side the leaf does not swing to`);
            assert.ok(!inSwing(e, q), `${why}: clear of the swing`);
            assert.equal(dot(sub(q, m), e.inward) > 0, out, `${why}: ${out ? "inside" : "outside"} the apartment`);
          }
          assert.ok(Math.abs(Math.hypot(...sub(c1, c2)) - u(2 * ARROW_PX.half)) < 1e-9, why);
          if (!out) {
            // opening in: where it always was, outside from 3.5 px to 12 px off the middle of the opening
            assert.deepEqual(tip.map((v) => +v.toFixed(9)), [m[0] - e.inward[0] * u(3.5), m[1] - e.inward[1] * u(3.5)].map((v) => +v.toFixed(9)), why);
            assert.deepEqual(baseMid.map((v) => +v.toFixed(9)), [m[0] - e.inward[0] * u(12), m[1] - e.inward[1] * u(12)].map((v) => +v.toFixed(9)), why);
          } else if (ppm >= 20) {
            // opening out: that old place lies in the swing once the swing is drawn (rooms from 14 px a cell, 22.4 px/m)
            assert.ok(inSwing(e, [m[0] - e.inward[0] * u(3.5), m[1] - e.inward[1] * u(3.5)]), `${why}: the old place is in the swing`);
          }
        }
      }
});
