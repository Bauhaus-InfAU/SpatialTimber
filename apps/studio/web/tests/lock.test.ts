// The building fixed after the choice (AP18), on the page: with `locked` (the version shown is fixed, or a choice is
// being made) no path changes the building or sends a change: the canvas (drags, a core's type, convert, delete, drawing
// tools), the rail (floors and access, mix), the support tools, "+ Add", a selection's Delete, Start from the template
// and Clear; none of them records a step of the one undo (H308: the studio's history, studio/undo.ts). The same calls
// on an editable building do change it (the control), so the probe sees changes when there are any. The hook runs in
// react-dom/server: every call is made in its first render, its own state updates re-render it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CORE_TYPES } from "../src/building/her";
import type { BuildingInputs } from "../src/building/model";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";

function probe(locked: boolean) {
  const sent: BuildingInputs[] = [];
  const recorded: [BuildingInputs, BuildingInputs][] = [];
  let first: BuildingInputs | null = null;
  let last: Building | null = null;
  let done = false;
  const tools: string[] = [];
  function Probe() {
    const s = useBuilding({ locked, active: false, onChange: (b) => sent.push(b), say: () => undefined, onRecord: (a, b) => recorded.push([a, b]) });
    last = s;
    if (!done) {
      done = true;
      first = s.building;
      const contour = s.building.shapes.find((x) => x.kind === "contour")!;
      const core = s.building.shapes.find((x) => x.kind === "core")!;
      const p0 = contour.points[0];
      // the drawing tools: refused while fixed
      for (const t of ["contour", "core", "support"] as const) {
        s.selectTool(t);
        tools.push(t);
      }
      s.onDraftPoint({ x: p0.x + 1, y: p0.y + 1 });
      s.onCloseDraft();
      // the canvas: a drag of a core and of a wall, a core's type, convert, delete
      s.onUpdateShape(core.id, core.points.map((p) => ({ x: p.x + 1.25, y: p.y })));
      s.onUpdateShape(contour.id, contour.points.map((p) => ({ x: p.x, y: p.y - 0.625 })));
      s.setCoreType(core.id, CORE_TYPES[CORE_TYPES.length - 1].id);
      s.convertShape(core.id);
      s.deleteShape(core.id);
      // the rail: floors and access, the mix
      s.setProgram({ floors: 5, apartmentsPerCore: 3, corridorWidth: 2 });
      s.setDiversify(true);
      s.setShare(s.building.types[0].id, 55);
      s.updateType(s.building.types[0].id, { targetArea: 99, minArea: 80, maxArea: 120, locked: true });
      s.addType();
      s.removeType(s.building.types[1].id);
      s.balanceMix();
      // the support tools
      s.generateSupports();
      s.onAddSupport({ x: p0.x + 2, y: p0.y });
      s.onMoveSupport("support-x", { x: p0.x + 3, y: p0.y });
      s.onDeleteSupport("support-x");
      s.clearSupports();
      // H308: "+ Add" (supports along the facades), a selection on the canvas and in the list, its Delete
      s.add("supports");
      s.add("core");
      s.pickOnCanvas({ shape: core.id }, false);
      s.selectItem("supports");
      s.deleteSelected();
      // Start from the template, Clear
      s.startFromTemplate();
      s.clearDrawing();
    }
    return null;
  }
  renderToString(createElement(Probe));
  return { sent, recorded, first: first as BuildingInputs | null, last: last as Building | null, tools };
}

test("fixed: no path changes the building or sends a change", () => {
  const r = probe(true);
  assert.equal(r.sent.length, 0, "a change was sent while fixed");
  assert.ok(r.last && r.first);
  assert.equal(r.last.building, r.first, "the building changed while fixed");
  assert.equal(r.last.tool, "select");
  assert.equal(r.last.draft, null);
  assert.equal(r.recorded.length, 0, "a step of the one undo was recorded while fixed");
  assert.deepEqual(r.last.selection, [], "something was selected while fixed");
  assert.equal(r.last.locked, true);
});

test("editable (the control): the same calls change the building and send every change", () => {
  const r = probe(false);
  assert.ok(r.sent.length >= 15, `only ${r.sent.length} changes were sent`);
  assert.equal(r.recorded.length, r.sent.length, "every change sent is a step of the one undo");
  assert.ok(r.last && r.first);
  assert.notEqual(r.last.building, r.first);
  assert.deepEqual(r.last.building.shapes, [], "Clear the drawing came last");
  assert.equal(r.last.building.program.floors, 3, "Start from the template set the floors back to 3");
});
