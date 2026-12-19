// The seams of the design canvas (STEP2.md section 9, WP0; EDITOR.md section 6, P6): the canvas layer slot (a tool shows
// on the bar only when its layer is enabled and has a tool; keys; hidden apartments), the plan editor living in Select
// (no Edit and no Walls tool on the bar, E and W pick nothing, the editor gets Select's events before the canvas, a click
// still selects for the chat), the generic `call`, and the optional context fields.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, call } from "../src/api";
import type { CanvasContext, SelectionItem } from "../src/studio/contract";
import {
  barTools, enabledLayers, hiddenApartments, layerOfTool, selectClick, selectDoubleClick, selectKey, selectLayers, selectPointer, toolForKey,
} from "../src/studio/layers";
import type { CanvasLayer, LayerKey, LayerPointer, LayerView } from "../src/studio/layers";
import { CANVAS_LAYERS } from "../src/ui/canvasLayers";
import { daylightLayer } from "../src/ui/DaylightLayer";
import { perfLayer } from "../src/ui/PerfLayer";
import { complyLayer } from "../src/ui/ComplyLayer";
import { failLayer } from "../src/ui/FailLayer";
import { measurePaintLayer } from "../src/ui/MeasurePaint";
import { editorLayer } from "../src/ui/editor/EditorLayer";
import { sketchLayer } from "../src/ui/SketchLayer";
import { windowsLayer } from "../src/ui/WindowsLayer";

const layer = (over: Partial<CanvasLayer>): CanvasLayer => ({ tool: "sketch", key: "s", label: "Sketch", title: "Draw (S)", enabled: false, ...over });
const view = {} as LayerView;
const press = (key: string, o: { ctrlKey?: boolean; metaKey?: boolean } = {}) => ({ key, ctrlKey: false, metaKey: false, ...o });
const keyOf = (key: string): LayerKey => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: () => undefined });
const pointer = (o: Partial<LayerPointer> = {}): LayerPointer => ({ clientX: 10, clientY: 10, button: 0, shiftKey: false, preventDefault: () => undefined, ...o });
/** A layer in Select that records what it is offered and uses what `uses` says. */
function recorder(name: string, log: string[], uses: (what: string) => boolean = () => false, over: Partial<CanvasLayer> = {}): CanvasLayer {
  const on = (what: string) => {
    log.push(`${name}:${what}`);
    return uses(what);
  };
  return layer({
    tool: "plan", key: "", label: name, enabled: true, inSelect: true,
    onPointerDown: () => on("down"), onPointerMove: () => on("move"), onPointerUp: () => on("up"), onKey: (e) => on(`key ${e.key}`),
    onDoubleClick: () => on("double"), onSelectClick: (hit) => on(`click ${hit?.apartment ?? "-"}`),
    ...over,
  });
}

test("a tool shows on the bar only when its layer is enabled and has one; a layer living in Select shows none", () => {
  const layers = [layer({ tool: "sketch", key: "s", enabled: true }), layer({ tool: "plan", key: "", label: "Plan", enabled: true, inSelect: true })];
  assert.deepEqual(barTools(layers).map((t) => t.tool), ["sketch"]);
  assert.deepEqual(enabledLayers(layers).map((l) => l.tool), ["sketch", "plan"]);
  assert.equal(layerOfTool(layers, "sketch")?.tool, "sketch");
  assert.equal(layerOfTool(layers, "plan"), null, "a layer living in Select owns no tool");
  assert.equal(layerOfTool(layers, "select"), null);
  assert.equal(layerOfTool([layer({ tool: "sketch" })], "sketch"), null, "the tool of a disabled layer cannot be active");
  assert.deepEqual(barTools(layers.map((l) => ({ ...l, enabled: false }))), []);
});

test("a key picks the tool of an enabled layer, never with Ctrl or Meta, and never a layer living in Select", () => {
  const layers = [layer({ tool: "sketch", key: "s", enabled: true }), layer({ tool: "plan", key: "p", enabled: true, inSelect: true })];
  assert.equal(toolForKey(layers, press("s")), "sketch");
  assert.equal(toolForKey(layers, press("S")), "sketch");
  assert.equal(toolForKey(layers, press("p")), null);
  assert.equal(toolForKey(layers, press("s", { ctrlKey: true })), null);
  assert.equal(toolForKey(layers, press("s", { metaKey: true })), null);
  assert.equal(toolForKey(layers, press("Escape")), null);
  assert.equal(toolForKey([layer({ tool: "sketch", key: "s" })], press("s")), null, "a disabled layer's key picks nothing");
});

test("the apartments a layer hides count only while the layer is enabled, a layer in Select included", () => {
  const plan = layer({ tool: "plan", key: "", enabled: true, inSelect: true, hidden: () => new Set(["F2-03", "F2-04"]) });
  const sketch = layer({ tool: "sketch", key: "s", enabled: true, hidden: () => new Set(["F2-03"]) });
  const off = layer({ tool: "sketch", key: "s", hidden: () => new Set(["F9-99"]) });
  assert.deepEqual([...hiddenApartments([plan, sketch, off], view)].sort(), ["F2-03", "F2-04"]);
  assert.equal(hiddenApartments([off, layer({ tool: "sketch", key: "s", enabled: true })], view).size, 0);
});

test("the layers that ship: Sketch (off), the windows and the plan editor in Select and Design performance's overlay (render only); the bar has no Edit and no Walls, E and W pick nothing", () => {
  // the measure's colours on the plan (IN95, H329) between the overlay and the daylight gradient; a compliance table of
  // the chat (ui/ComplyLayer.tsx) beside the overlay, and after it the always-on mark of an interior that does not comply
  // (ui/FailLayer.tsx, 2026-12-20)
  assert.deepEqual(CANVAS_LAYERS.slice(0, 8), [sketchLayer, windowsLayer, editorLayer, perfLayer, complyLayer, failLayer, measurePaintLayer, daylightLayer]);
  // after them the one part's layer (the structure step, T022 H226: render only, in Select)
  assert.equal(CANVAS_LAYERS.length, 9);
  assert.equal(CANVAS_LAYERS[8].tool, "part:structure");
  assert.deepEqual(barTools(CANVAS_LAYERS), [], "Sketch is off and the editor has no tool");
  for (const label of ["Edit", "Walls"]) assert.ok(!barTools(CANVAS_LAYERS).some((t) => t.label === label), label);
  for (const k of ["e", "E", "w", "W", "v", "c", "n"]) assert.equal(toolForKey(CANVAS_LAYERS, press(k)), null, k);
  // the windows on the facade (H153) before the editor: a press on a facade wall reaches them first, and they take it only
  // once it moves along the wall or lands on a window (ui/WindowsLayer.tsx); the editor then gets Select's events
  assert.deepEqual(selectLayers(CANVAS_LAYERS), [windowsLayer, editorLayer, perfLayer, complyLayer, failLayer, measurePaintLayer, daylightLayer, CANVAS_LAYERS[8]], "the windows, then the editor, before any other");
  assert.ok(windowsLayer.enabled && windowsLayer.inSelect && windowsLayer.key === "" && typeof windowsLayer.render === "function" && !windowsLayer.hidden);
  for (const h of [windowsLayer.onPointerDown, windowsLayer.onPointerMove, windowsLayer.onPointerUp, windowsLayer.onPointerCancel, windowsLayer.onKey]) assert.equal(typeof h, "function");
  assert.equal(typeof editorLayer.onPointerCancel, "function", "the editor forgets a press the windows took");
  // the overlay and the daylight gradient (H152) live in Select with no tool, no key and no handlers: they only draw
  // the structure part's layer (T022 H226) draws, and looks at a press only to note the wall under it: it never keeps it
  const st = CANVAS_LAYERS[8];
  assert.ok(st.enabled && st.inSelect && st.key === "" && typeof st.render === "function" && !st.hidden);
  assert.equal(typeof st.onPointerDown, "function");
  for (const h of [st.onPointerMove, st.onPointerUp, st.onKey, st.onDoubleClick, st.onSelectClick]) assert.equal(h, undefined);
  for (const l of [perfLayer, complyLayer, failLayer, measurePaintLayer, daylightLayer]) {
    assert.ok(l.enabled && l.inSelect && l.key === "" && typeof l.render === "function" && !l.hidden, l.tool);
    for (const h of [l.onPointerDown, l.onPointerMove, l.onPointerUp, l.onKey, l.onDoubleClick, l.onSelectClick]) assert.equal(h, undefined);
  }
  assert.ok(editorLayer.enabled && editorLayer.inSelect && editorLayer.key === "");
  for (const h of [editorLayer.onPointerDown, editorLayer.onPointerMove, editorLayer.onPointerUp, editorLayer.onKey, editorLayer.onDoubleClick, editorLayer.onSelectClick]) assert.equal(typeof h, "function");
  assert.ok(editorLayer.render && editorLayer.hidden);
  for (const l of CANVAS_LAYERS) assert.ok(l.label && l.title);
  // the sketch layer keeps its own tool and key, none of the canvas's (V, C) or Numbers' (N)
  assert.ok(sketchLayer.key.length === 1 && !["v", "c", "n", "e", "w"].includes(sketchLayer.key.toLowerCase()));
});

test("the editor gets Select's events first: each goes to the layers in Select in order until one uses it", () => {
  const log: string[] = [];
  const first = recorder("editor", log, (w) => w === "down" || w === "key Delete" || w === "double");
  const second = recorder("other", log, () => true);
  const tool = layer({ tool: "sketch", key: "s", enabled: true, onPointerDown: () => (log.push("sketch:down"), true), onKey: () => (log.push("sketch:key"), true) });
  const layers = [tool, first, second];
  assert.equal(selectPointer(layers, "onPointerDown", pointer(), view), true);
  assert.deepEqual(log.splice(0), ["editor:down"], "the first layer used the press: nothing else sees it");
  assert.equal(selectPointer(layers, "onPointerMove", pointer(), view), true);
  assert.deepEqual(log.splice(0), ["editor:move", "other:move"], "a move the first layer leaves goes on to the next");
  assert.equal(selectKey(layers, keyOf("Delete"), view), true);
  assert.equal(selectKey(layers, keyOf("x"), view), true);
  assert.equal(selectDoubleClick(layers, pointer(), view), true);
  assert.deepEqual(log.splice(0), ["editor:key Delete", "editor:key x", "other:key x", "editor:double"]);
  assert.ok(!log.includes("sketch:down"), "a layer with its own tool never gets Select's events");
  // no layer in Select (a job's walls proposal is shown): the canvas gets everything
  assert.equal(selectPointer([tool], "onPointerDown", pointer(), view), false);
  assert.equal(selectKey([], keyOf("Delete"), view), false);
  assert.equal(selectDoubleClick([], pointer(), view), false);
});

test("a click in Select still selects for the chat: an apartment, a second click its room, Shift adds; nothing when the editor used the press or keeps the click", () => {
  const apt = (a: string): SelectionItem => ({ apartment: a, room: null, design: "J1/F2-03/A" });
  const hit = (a: string) => ({ apartment: a, room: { key: "b", name: "Bedroom" }, design: "J1/F2-03/A" });
  const v = (selection: SelectionItem[]) => ({ ...view, selection }) as LayerView;
  const log: string[] = [];
  const editor = recorder("editor", log, (w) => w === "click F2-03");   // inside F2-03: its own clicks are the editor's
  assert.deepEqual(selectClick([editor], v([]), hit("F2-04"), false, false), [apt("F2-04")]);
  assert.deepEqual(selectClick([editor], v([apt("F2-04")]), hit("F2-04"), false, false), [{ ...apt("F2-04"), room: { key: "b", name: "Bedroom" } }], "a second click: its room");
  assert.deepEqual(selectClick([editor], v([apt("F2-04")]), hit("F2-05"), true, false), [apt("F2-04"), apt("F2-05")], "Shift adds");
  assert.deepEqual(selectClick([editor], v([apt("F2-04")]), null, false, false), [], "a click on nothing clears");
  assert.equal(selectClick([editor], v([apt("F2-03")]), hit("F2-03"), false, false), null, "inside the apartment entered: the editor's");
  assert.equal(selectClick([editor], v([]), hit("F2-04"), false, true), null, "a press the editor used (a wall, a drag): no selection");
  assert.deepEqual(log, ["editor:click F2-04", "editor:click F2-04", "editor:click F2-05", "editor:click -", "editor:click F2-03"]);
  // the editor as it ships, outside any apartment and with no walls loaded: a press on an apartment is the canvas's, and
  // its click selects the apartment for the chat (E and W are keys of nothing)
  const real = { ...view, selection: [], folder: "/p", subdivision: "S1" } as LayerView;
  assert.equal(selectPointer(CANVAS_LAYERS, "onPointerDown", { ...pointer(), pointerType: "mouse", pointerId: 1 } as LayerPointer, real), false);
  assert.deepEqual(selectClick(CANVAS_LAYERS, real, hit("F2-04"), false, false), [apt("F2-04")]);
  assert.deepEqual(selectClick(CANVAS_LAYERS, { ...real, selection: [apt("F2-04")] } as LayerView, hit("F2-05"), true, false), [apt("F2-04"), apt("F2-05")]);
  for (const k of ["e", "w"]) assert.equal(selectKey(CANVAS_LAYERS, keyOf(k), real), false, k);
});

async function withFetch<T>(reply: { status: number; body: unknown }, run: (calls: { url: string; init?: RequestInit }[]) => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = real;
  }
}

test("call: a POST with a JSON body, a GET without one, errors as ApiError", async () => {
  await withFetch({ status: 200, body: { sketches: [] } }, async (calls) => {
    const r = await call<{ sketches: unknown[] }>("sketches", { folder: "/p", archived: false });
    assert.deepEqual(r, { sketches: [] });
    assert.equal(calls[0].url, "/api/studio/sketches");
    assert.equal(calls[0].init?.method, "POST");
    assert.equal(calls[0].init?.body, JSON.stringify({ folder: "/p", archived: false }));
    await call("info");
    assert.equal(calls[1].url, "/api/studio/info");
    assert.equal(calls[1].init?.method, "GET");
    assert.equal(calls[1].init?.body, undefined);
  });
  await withFetch({ status: 400, body: { error: "no such sketch" } }, async () => {
    await assert.rejects(call("sketch_archive", { folder: "/p", id: "K9" }), (e: unknown) => e instanceof ApiError && e.status === 400 && e.message === "no such sketch");
  });
});

test("the context may carry sketches, uploads and research, and is valid without them", () => {
  const plain: CanvasContext = { subdivision: "S1", selection: [], comments: [], sheet: null };
  const more: CanvasContext = { ...plain, sketches: ["K1"], uploads: ["U2"], research: ["J9", "N1"] };
  assert.deepEqual(JSON.parse(JSON.stringify(more)), { subdivision: "S1", selection: [], comments: [], sheet: null, sketches: ["K1"], uploads: ["U2"], research: ["J9", "N1"] });
  assert.deepEqual(Object.keys(plain), ["subdivision", "selection", "comments", "sheet"]);
});
