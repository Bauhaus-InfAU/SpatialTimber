// A selected wall's dimensions in the interior edit mode (H139, AP53; src/ui/editor/EditorLayer.tsx `wallDimsNow`,
// src/studio/dims.ts `wallDims`), through the plan editor itself: the architect's J22-A of F1-05 entered through a fake server, a
// click on a wall between two rooms selects it (its chips as before) and draws the clear distance to the next parallel
// wall on either side; a click on the apartment's outline from inside selects that wall for its dimensions only (inner
// side, no chips), a click further into a room still selects the room; Esc clears the wall and its dimensions; a drag of
// the selected wall shows the numbers of where it is now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import type { ReactNode } from "react";
import { editorApartment, editorLayer, enter, leave } from "../../src/ui/editor/EditorLayer";
import type { EditorView } from "../../src/ui/editor/EditorLayer";
import type { LayerKey, LayerPointer } from "../../src/studio/layers";
import { J22, J22_ENTRANCE, brief } from "./helpers";

const BRIEF = { ...brief(J22, { entrance_wall: J22_ENTRANCE }), panel_m: 0.15 };
const TYPES = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"];

/** A server that opens J22-A with no draft kept and answers every check. */
function server(): typeof globalThis.fetch {
  return (async (url: string, init?: RequestInit) => {
    const route = String(url).split("/").pop()!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    let reply: unknown = { state: "idle" };
    if (route === "edit_open") reply = { subdivision: "S4", apartment: "F1-05", from: body.from ?? null, source: null, plan: J22, draft: null, brief: BRIEF, room_types: TYPES, zones: [] };
    else if (route === "edit_check") reply = { state: "asked", seq: body.seq };
    return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof globalThis.fetch;
}

/** The page's view: F1-05 on floor 1 (the plan's frame the identity: world = cell x 0.625, y upward in the plan is y
 *  downward on the screen), the screen in world metres times 40 px. */
const PX = 40;
const view = {
  folder: "C:/tmp/p", subdivision: "S4", selection: [], size: { w: 1000, h: 700 }, transform: { centerX: 2.5, centerY: 3.75, metresAcross: 25 },
  model: {
    layouts: [{ floor: 1, units: [{ id: "u5", rings: [[{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 7.5 }, { x: 0, y: 7.5 }]] }] }],
    offset: 0,
    apartments: [{ id: "F1-05", floor: 1, unitId: "u5" }],
    shown: {},
    outlineKeys: {},
    box: null,
  },
  select: () => undefined, zoomTo: () => undefined, setTransform: () => undefined, setCursor: () => undefined,
  sourceOf: () => ({ design: "J22/F1-05/A", drawing: null, fits: true }),
  u: (px: number) => px / PX, toScreen: (p: { x: number; y: number }) => ({ x: p.x * PX, y: p.y * PX }),
  worldOf: (e: { clientX: number; clientY: number }) => ({ x: e.clientX / PX, y: e.clientY / PX }), tool: "select",
  designsRead: true,
} as unknown as EditorView;

const tick = () => new Promise((r) => setTimeout(r, 30));
const ev = (x: number, y: number): LayerPointer => ({ clientX: x * PX, clientY: y * PX, button: 0, pointerId: 1, pointerType: "mouse", shiftKey: false, preventDefault: () => undefined, stopPropagation: () => undefined }) as unknown as LayerPointer;
/** A click (no movement) at a world point. */
function click(x: number, y: number) {
  editorLayer.onPointerDown!(ev(x, y), view);
  editorLayer.onPointerUp!(ev(x, y), view);
}
const svg = () => renderToString(editorLayer.render!(view)!.svg as ReactNode);
const html = () => renderToString(editorLayer.render!(view)!.html as ReactNode);
/** The numbers of the wall's dimensions drawn now. */
const numbers = (s: string) => {
  const g = s.match(/<g class="dz-dims ex-wall-dims">([\s\S]*?)<\/g><\/g>/);
  return g ? [...g[0].matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]) : [];
};

test("interior edit mode: a selected wall shows the clear distances to its neighbours; an outline wall only inside; Esc clears", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = server();
  try {
    await enter(view, "F1-05");
    await tick();
    assert.equal(editorApartment(), "F1-05");
    assert.deepEqual(numbers(svg()), [], "nothing selected: no dimensions");
    // the wall between the bath and the studio, x = 4 cells (2.5 m), from y = 8 to 12 cells (5 to 7.5 m), clicked off
    // its doors
    click(2.5, 5.3125);
    let s = svg();
    assert.deepEqual(numbers(s), ["2.35", "2.35"], "to the outline on the left and on the right, face to face");
    assert.ok(html().includes("The selected wall"), "its chips as before");
    // the dimension lines through the wall's middle, or moved along it off its length label (left) and chips (right)
    assert.ok(s.includes("dz-dim-line"));
    // a click inside the studio close to the apartment's west outline (within the pick tolerance): that wall, for its
    // dimensions only, the inner side: to the east outline, 8 cells less a panel
    click(0.1, 3.0);
    s = svg();
    assert.deepEqual(numbers(s), ["4.85"]);
    assert.ok(s.includes("ex-sel-fixed"), "highlighted");
    assert.ok(!html().includes("The selected wall"), "no chips: it does not move");
    // a click further into the room selects the room as before: no wall dimensions
    click(1.5, 3.0);
    assert.deepEqual(numbers(svg()), []);
    // the wall again, then Esc: cleared
    click(2.5, 5.3125);
    assert.equal(numbers(svg()).length, 2);
    editorLayer.onKey!({ key: "Escape", shiftKey: false, ctrlKey: false, metaKey: false, preventDefault: () => undefined } as unknown as LayerKey, view);
    assert.deepEqual(numbers(svg()), []);
    // the wall between the kitchen and the studio (x = 4 cells, y = 0 to 4 cells) dragged one step to the right: the
    // numbers of where it is now, live
    click(2.5, 0.3125);
    assert.deepEqual(numbers(svg()), ["2.35", "2.35"]);
    editorLayer.onPointerDown!(ev(2.5, 0.3125), view);
    editorLayer.onPointerMove!(ev(2.7, 0.3125), view);
    editorLayer.onPointerMove!(ev(2.5 + 0.625 + 0.05, 0.3125), view);
    assert.deepEqual(numbers(svg()), ["2.97⁵", "1.72⁵"]);
    editorLayer.onPointerUp!(ev(2.5 + 0.625 + 0.05, 0.3125), view);
    await tick();
    assert.deepEqual(numbers(svg()), ["2.97⁵", "1.72⁵"], "after the step, the moved wall still selected");
  } finally {
    leave(view, false);
    globalThis.fetch = real;
  }
});
