// The windows layer on the canvas (H153, step W1 of WINDOWS.md section 1; src/ui/WindowsLayer.tsx): the gestures through
// the layer as the canvas hands it the events (Select, before the plan editor), on the test project's building (the
// golden file's T2-core) with a stand-in for the server (`windows_edit` answered by the same rules): a press on a facade
// wall that moves along it places a window (the others told, the click selecting nothing), a press that does not move
// or moves across the wall is left to the editor and the canvas, a click selects a window, its body moves it along its
// wall, an end widens it and dragged onto the other removes it, Delete and the chip remove it, Ctrl+Z and Ctrl+Y undo and
// redo on the canvas's timeline (an undone removal keeps its id), a version not fixed and a refusal of the server say
// why; nothing at the outlines' level but a light mark; the walls get each floor's windows, the one being dragged left
// out, the same object while nothing changes. The flags (H155, W2): a clash as a red bar across the window at the wall,
// live while a window is dragged and while the plan editor's plan changes, the selected window's chip naming its flags
// in words, nothing blocked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import type { ReactElement } from "react";
import type { CanvasModel } from "../src/studio/anchor";
import type { LayerKey, LayerPointer, LayerTool, LayerView } from "../src/studio/layers";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { applyOps } from "../src/studio/windows";
import { studioUndo } from "../src/studio/undo";
import type { BuildingLike, Win, WinOp } from "../src/studio/windows";
import { WindowsLivePlan, floorFlags, liveWindowsOn, resetWindows, setLivePlan, setWindows, widthDim, windowsForWalls, windowsLayer, windowsNow, windowsSaved } from "../src/ui/WindowsLayer";

const here = path.dirname(fileURLToPath(import.meta.url));
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "cases.json"), "utf8")) as { buildings: { building: BuildingLike }[] };
const BUILDING = GOLD.buildings[0].building;
const K = 50;   // px a metre
const OFFSET = 20;

// ── the stand-in server ──

type Call = { name: string; body: { ops?: WinOp[] } };
let calls: Call[] = [];
let server: { windows: Win[]; next: number } = { windows: [], next: 1 };
let refuse: string | null = null;
globalThis.fetch = (async (url: string, init?: { body?: string }) => {
  const name = String(url).split("/").pop()!;
  const body = init?.body ? JSON.parse(init.body) : {};
  calls.push({ name, body });
  if (name === "windows_edit") {
    if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: 400 });
    const r = applyOps(BUILDING, server, body.ops, "2026-10-28T10:00:00");
    server = { windows: r.windows, next: r.next };
  }
  return new Response(JSON.stringify({ building: "B1", fixed: true, floors: 3, windows: server.windows, next: server.next, steps: 0 }), { status: 200 });
}) as typeof fetch;
const settle = async () => {
  await windowsSaved();
  for (let i = 0; i < 6; i++) await new Promise((ok) => setTimeout(ok, 0));
  await windowsSaved();
};

// ── the view the canvas hands the layer ──

let claimed: LayerTool[] = [];
function view(over: Partial<LayerView> = {}): LayerView {
  const model = { layouts: [0, 1, 2].map((floor) => ({ floor, units: [], corridors: [] })), offset: OFFSET, apartments: [], shown: {}, box: null } as unknown as CanvasModel;
  return {
    model, settings: DEFAULT_SETTINGS, subdivision: "S1", selection: [], tool: "select", size: { w: 1600, h: 1000 }, detail: 1, folder: "F",
    worldOf: (e) => ({ x: e.clientX / K, y: e.clientY / K }),
    toScreen: (p) => ({ x: p.x * K, y: p.y * K }),
    u: (px) => px / K,
    building: BUILDING,
    claimPress: (by) => claimed.push(by),
    setCursor: () => undefined,
    ...over,
  };
}
const ptr = (x: number, y: number, over: Record<string, unknown> = {}): LayerPointer =>
  ({ clientX: x * K, clientY: y * K, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", shiftKey: false, preventDefault: () => undefined, ...over }) as unknown as LayerPointer;
const key = (k: string, over: Partial<LayerKey> = {}): LayerKey => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: () => undefined, ...over });
const L = windowsLayer;

function fresh(windows: Win[] = [], fixed = true): void {
  resetWindows();   // the tests await settle() before they end, so no save of an earlier test comes in here
  calls = [];
  claimed = [];
  refuse = null;
  server = { windows, next: 1 + Math.max(0, ...windows.map((w) => Number(w.id.slice(1)))) };
  setWindows({ key: "F|S1", folder: "F", subdivision: "S1", building: "B1", fixed, windows, next: server.next });
}
const wins = () => (windowsNow().loaded?.windows ?? []).map((w) => [w.id, w.floor, w.side, w.line, w.from, w.to]);
const W = (id: string, from: number, to: number, floor = 1): Win => ({ id, floor, side: "S", line: -16, from, to, sill_m: null, head_m: null });

/** A press at (x, y) dragged through the points, released at the last; what each handler answered. */
function drag(v: LayerView, pts: [number, number][]): boolean[] {
  const out = [L.onPointerDown!(ptr(...pts[0]), v)];
  for (const p of pts.slice(1)) out.push(L.onPointerMove!(ptr(...p), v));
  out.push(L.onPointerUp!(ptr(...pts[pts.length - 1], { buttons: 0 }), v));
  return out;
}

test("a press on a facade wall that moves along it places a window from the press point in modules, saved at once; the others are told", async () => {
  fresh();
  const v = view();
  // the long facade at y -10, 0.1 m outside the grid line, from x 1.0 along to x 3.1
  const r = drag(v, [[1.0, -10.1], [1.3, -10.1], [3.1, -10.1]]);
  assert.deepEqual(r, [false, true, true, true], "the press is left to the others until it moves along the wall");
  assert.deepEqual(claimed, ["windows"]);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 2, 5]]);
  assert.equal(windowsNow().sel, "W1", "the new window is selected");
  await settle();
  assert.deepEqual(calls.map((c) => c.name), ["windows_edit"]);
  assert.deepEqual(calls[0].body.ops, [{ op: "add", floor: 1, side: "S", line: -16, from: 2, to: 5, id: "W1" }]);
  // dragged a little: the default width (windows.width_m, 1.25 m: two modules) in the drag's direction; on floor 2
  drag(v, [[10.1, -10.1 + OFFSET], [10.25, -10.1 + OFFSET], [10.3, -10.1 + OFFSET]]);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 2, 5], ["W2", 2, "S", -16, 16, 18]]);
  // a gable, along y: T2-core's east gable at x 18.125 (grid line 29), 0.1 m outside it
  drag(v, [[18.225, -4.0], [18.225, -3.7], [18.225, -1.9]]);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 2, 5], ["W3", 1, "E", 29, -6, -3], ["W2", 2, "S", -16, 16, 18]], "ordered by floor, side, line");
  await settle();
  assert.deepEqual(server.windows.map((w) => w.id), ["W1", "W3", "W2"], "the server holds them all");
});

test("a press that does not move, or moves across the wall, or lies off the facade, is left to the editor and the canvas", () => {
  fresh();
  const v = view();
  assert.deepEqual(drag(v, [[1.0, -10.1]]), [false, false], "a click: nothing placed, the wall or apartment is selected by the others");
  assert.deepEqual(drag(v, [[1.0, -10.1], [1.02, -10.2], [1.0, -9.0]]), [false, false, false, false], "across the wall: the editor's");
  assert.deepEqual(drag(v, [[-9.0, 3.9], [-8.0, 3.9]]), [false, false, false], "in front of a core: no facade");
  assert.deepEqual(drag(v, [[1.0, -8.0], [3.0, -8.0]]), [false, false, false], "inside the building");
  assert.deepEqual(drag(view({ detail: 0 }), [[1.0, -10.1], [3.0, -10.1]]), [false, false, false], "zoomed out: no editing");
  assert.deepEqual(claimed, []);
  assert.deepEqual(wins(), []);
});

test("a click selects a window; its body moves it along its wall, stopped by a neighbour; an end widens it, onto the other end it goes", async () => {
  fresh([W("W1", 2, 4), W("W2", 8, 10)]);
  const v = view();
  assert.deepEqual(drag(v, [[1.8, -10.1]]), [true, true], "a click on W1 is the layer's");
  assert.equal(windowsNow().sel, "W1");
  // its body dragged 10 modules along: stops at W2
  drag(v, [[1.8, -10.1], [2.0, -10.1], [8.05, -10.1]]);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 6, 8], ["W2", 1, "S", -16, 8, 10]]);
  // W2's high end dragged out (select it first: the handles are the selected window's)
  drag(v, [[5.6, -10.1]]);
  assert.equal(windowsNow().sel, "W2");
  drag(v, [[6.25, -10.1], [6.5, -10.1], [7.6, -10.1]]);
  assert.deepEqual(wins().at(-1), ["W2", 1, "S", -16, 8, 12]);
  // its low end dragged onto its high end: the window goes
  drag(v, [[5.0, -10.1], [5.3, -10.1], [7.6, -10.1]]);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 6, 8]]);
  await settle();
  assert.deepEqual(calls.map((c) => c.body.ops?.[0]?.op), ["move", "move", "remove"], JSON.stringify(calls));
});

test("Delete and the chip remove the selected window; Ctrl+Z puts it back with its id, Ctrl+Y takes it again; the arrows move it a module", async () => {
  fresh([W("W1", 2, 4), W("W5", 8, 10)]);
  const v = view();
  drag(v, [[1.8, -10.1]]);
  assert.equal(L.onKey!(key("ArrowRight"), v), true);
  assert.deepEqual(wins()[0], ["W1", 1, "S", -16, 3, 5]);
  assert.equal(L.onKey!(key("Delete"), v), true);
  assert.deepEqual(wins().map((w) => w[0]), ["W5"]);
  assert.equal(L.onKey!(key("z", { ctrlKey: true }), v), true);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 3, 5], ["W5", 1, "S", -16, 8, 10]], "back with its id and place");
  assert.equal(L.onKey!(key("z", { ctrlKey: true }), v), true);
  assert.deepEqual(wins()[0], ["W1", 1, "S", -16, 2, 4], "the arrow's move undone too");
  assert.equal(L.onKey!(key("z", { ctrlKey: true }), v), false, "nothing left: the key goes on to the editor");
  assert.equal(L.onKey!(key("y", { ctrlKey: true }), v), true);
  assert.equal(L.onKey!(key("Z", { ctrlKey: true, shiftKey: true }), v), true);
  assert.deepEqual(wins().map((w) => w[0]), ["W5"]);
  await settle();
  assert.deepEqual(server.windows.map((w) => w.id), ["W5"], "every step saved in order");
  // the chip of the selected window removes it
  drag(v, [[5.6, -10.1]]);
  const html = renderToString((L.render!(v) as { html: ReactElement }).html);
  assert.match(html, /Remove the window W5, 1.25 m \(Delete\)/);
  assert.equal(L.onKey!(key("Escape"), v), true);
  assert.equal(windowsNow().sel, null);
  assert.equal(L.onKey!(key("Escape"), v), false, "nothing selected: Esc goes on");
});

test("a version not fixed and a refusal of the server say why; the server's windows come back", async () => {
  fresh([], false);
  const v = view();
  drag(v, [[1.0, -10.1], [1.3, -10.1], [3.1, -10.1]]);
  assert.deepEqual(wins(), []);
  assert.match(windowsNow().note?.text ?? "", /building B1 is not fixed yet/);
  fresh([W("W1", 2, 4)]);
  refuse = "windows go on the facade only: test";
  drag(v, [[1.0 + 5, -10.1], [1.3 + 5, -10.1], [3.1 + 5, -10.1]]);
  assert.equal(wins().length, 2, "shown at once");
  await settle();
  assert.match(windowsNow().note?.text ?? "", /Not saved: windows go on the facade only: test/);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, 2, 4]], "read again from the server");
});

test("drawn: zoomed out a break in the outline with one thin line (the window, AP62); the selected window ringed with its handles and its width; the window being dragged at its live place", () => {
  fresh([W("W1", 2, 5), W("W2", 2, 4, 2)]);
  const html = (x: unknown) => renderToString(x as ReactElement);
  const z0 = html((L.render!(view({ detail: 0 })) as { svg: ReactElement }).svg);
  assert.match(z0, /class="wn-mark" d="M 1.25 -10 L 3.125 -10 M 1.25 10 L 2.5 10"/, "both floors, each in its place in the stack");
  assert.match(z0, /class="wn-mark-line" d="M 1.25 -10 L 3.125 -10 M 1.25 10 L 2.5 10"/, "the window's thin line along the break");
  assert.ok(z0.indexOf('class="wn-mark"') < z0.indexOf('class="wn-mark-line"'), "the line over the break");
  const v = view();
  drag(v, [[2.0, -10.1]]);
  const z1 = html((L.render!(v) as { svg: ReactElement }).svg);
  assert.match(z1, /class="wn-sel"/);
  assert.equal((z1.match(/class="wn-handle"/g) ?? []).length, 2);
  assert.match(z1, /1\.87<!-- -->⁵|1\.87⁵/, "its width in the one style (AP54)");
  assert.deepEqual(widthDim("S", -16, { from: 2, to: 5 }, 0, 0.5), { axis: "x", at: -10.5, stops: [1.25, 3.125], ext: [-10, -10], side: -1, labels: ["1.87⁵"] });
  // while W1 is moved, the walls leave it out and the layer draws it live
  const before = windowsForWalls();
  assert.equal(windowsForWalls(), before, "the same object while nothing changes");
  assert.deepEqual([...before.keys()], [1, 2]);
  L.onPointerDown!(ptr(2.0, -10.1), v);
  L.onPointerMove!(ptr(2.3, -10.1), v);
  L.onPointerMove!(ptr(3.3, -10.1), v);
  assert.deepEqual(windowsForWalls().get(1), undefined, "W1 left out of the walls while it is dragged");
  const live = html((L.render!(v) as { svg: ReactElement }).svg);
  assert.match(live, /class="wn-live"/);
  assert.match(live, /class="dz-openings d1"/);
  L.onPointerUp!(ptr(3.3, -10.1, { buttons: 0 }), v);
  assert.deepEqual(windowsForWalls().get(1)?.map((w) => [w.id, w.a, w.b]), [["W1", [2.5, -10], [4.375, -10]]], "moved two modules");
});

// ── the flags (W2, H155) ──

/** Floor 1 with two apartments side by side (A x -20..0, B x 0..20, the building's whole depth) and A's plan: a living
 *  room x -5..0 and a bedroom x -10..-5 along the south facade, a hall behind; B without a plan. */
function flagView(over: Partial<LayerView> = {}): LayerView {
  const R = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] as [number, number][][];
  const P = (rs: [number, number][][]) => rs.map((r) => r.map(([x, y]) => ({ x, y })));
  const units = [{ id: "u1", rings: P(R(-20, -10, 0, 3.75)) }, { id: "u2", rings: P(R(0, -10, 20, 3.75)) }];
  const room = (key: string, type: string, rings: [number, number][][], area: number) => ({ key, type, name: type, area_m2: area, cells: 0, rings, label: [0, 0] });
  const drawing = {
    placed: true, storey: 1, grid_m: 0.625, doors: [],
    rooms: [room("l", "Living room", R(-5, -10, 0, -5), 25), room("b", "Bedroom", R(-10, -10, -5, -5), 25), room("h", "Corridor", R(-20, -5, 0, 3.75), 175)],
  };
  const model = {
    layouts: [{ floor: 0, units, corridors: [] }, { floor: 1, units: [], corridors: [] }, { floor: 2, units: [], corridors: [] }], offset: OFFSET,
    apartments: [{ id: "F1-01", floor: 0, unitId: "u1" }, { id: "F1-02", floor: 0, unitId: "u2" }],
    shown: { "F1-01": { design: "J1/F1-01/A", drawing }, "F1-02": { design: null, drawing: null } }, box: null,
  } as unknown as CanvasModel;
  return view({ model, ...over });
}

test("the flags of a floor: a wall between apartments and one between two rooms end in windows; the red bars drawn across them", () => {
  fresh([W("W1", -2, 2), W("W2", -10, -6), W("W3", -15, -13)]);
  const v = flagView();
  const f = floorFlags(v, 0);
  assert.deepEqual(f.filter((x) => x.kind === "clash").map((x) => [x.windows, x.at, x.words]), [
    [["W1"], [0, -10], "the wall between F1-01 and F1-02 ends in W1"],
    [["W2"], [-5, -10], "the wall between Bedroom and Living room ends in W2"],
  ]);
  assert.equal(floorFlags(v, 0), f, "kept while nothing changes");
  assert.deepEqual(floorFlags(v, 1), [], "no window on floor 2");
  const svg = renderToString((L.render!(v) as { svg: ReactElement }).svg);
  const bar = svg.match(/class="wn-clash" d="([^"]+)"/);
  assert.ok(bar, "the red bars");
  // across the facade at x -5 and x 0: from the panel's room face (inside, y > -10) to past the cladding's face
  const segs = bar![1].split("M ").filter(Boolean).map((t) => t.trim().split(/ L | /).map(Number));
  assert.equal(segs.length, 2);
  for (const [x0, y0, x1, y1] of segs) {
    assert.ok(x0 === x1 && (x0 === -5 || x0 === 0), "across the wall at the wall's place");
    assert.ok(y0 > -10 && y1 < -10 - 0.2, "from inside the room to outside the cladding");
  }
  // zoomed out: the bars stay, short, beside the light marks
  const z0 = renderToString((L.render!(flagView({ detail: 0 })) as { svg: ReactElement }).svg);
  assert.match(z0, /class="wn-mark"/);
  assert.match(z0, /class="wn-clash"/);
});

test("live while a window is dragged: the bar comes as it slides over the wall and goes past it; nothing is refused", async () => {
  fresh([W("W1", -14, -12)]);
  const v = flagView();
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash"), []);
  // W1 (x -8.75..-7.5) dragged right by 2.5 m: its end at the bedroom's wall to the living room at x -5, fine
  L.onPointerDown!(ptr(-8.1, -10.1), v);
  L.onPointerMove!(ptr(-7.8, -10.1), v);
  L.onPointerMove!(ptr(-5.6, -10.1), v);
  assert.deepEqual(liveWindowsOn(1).map((w) => [w.id, w.from, w.to]), [["W1", -10, -8]], "at its live place");
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash"), [], "its end at the wall");
  // a module further: over the wall
  L.onPointerMove!(ptr(-4.975, -10.1), v);
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash").map((x) => x.words), ["the wall between Bedroom and Living room ends in W1"]);
  assert.match(renderToString((L.render!(v) as { svg: ReactElement }).svg), /class="wn-clash"/);
  L.onPointerMove!(ptr(-3.1, -10.1), v);
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash"), [], "past the wall");
  L.onPointerMove!(ptr(-4.975, -10.1), v);
  L.onPointerUp!(ptr(-4.975, -10.1, { buttons: 0 }), v);
  assert.deepEqual(wins(), [["W1", 1, "S", -16, -9, -7]], "released over the wall: saved, never blocked (AP34)");
  await settle();
  assert.deepEqual(calls.map((c) => c.name), ["windows_edit"]);
  // a new window being placed across the wall between the apartments is named with the next free id
  L.onPointerDown!(ptr(-0.9, -10.1), v);
  L.onPointerMove!(ptr(-0.6, -10.1), v);
  L.onPointerMove!(ptr(1.0, -10.1), v);
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash").map((x) => x.words).at(-1), "the wall between F1-01 and F1-02 ends in W2");
  L.onPointerUp!(ptr(1.0, -10.1, { buttons: 0 }), v);
  await settle();
});

test("live while the plan editor changes the plan: the flags read its plan as it is now, then the canvas's again", () => {
  fresh([W("W1", -6, -2)]);
  const v = flagView();
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash"), [], "the wall at x -5 is outside W1 (x -3.75..-1.25)");
  const R = (x0: number, y0: number, x1: number, y1: number) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]] as [number, number][][];
  // the editor's wall between the bedroom and the living room dragged to x -2.5, under W1
  setLivePlan("F1-01", { rooms: [
    { key: "l", type: "Living room", name: "Living room", area_m2: 12.5, rings: R(-2.5, -10, 0, -5) },
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 37.5, rings: R(-10, -10, -2.5, -5) },
  ] });
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash").map((x) => [x.at, x.words]), [[[-2.5, -10], "the wall between Bedroom and Living room ends in W1"]]);
  // the editor draws the bars of its apartment over its own walls; another apartment's none
  const own = renderToString(createElement(WindowsLivePlan, { apt: "F1-01", d: null, view: v }));
  assert.match(own, /class="wn-clash" d="M -2.5 [-0-9.]+ L -2.5 [-0-9.]+"/);
  assert.equal(renderToString(createElement(WindowsLivePlan, { apt: "F1-02", d: null, view: v })), "");
  setLivePlan("F1-01", null);
  assert.deepEqual(floorFlags(v, 0).filter((x) => x.kind === "clash"), [], "the editor closed: the canvas's plan again");
});

test("the selected window's chip names its flags in words, red for a clash; a window without flags shows none", () => {
  fresh([W("W1", -2, 2), W("W2", -14, -12)]);
  const v = flagView();
  drag(v, [[0.2, -10.1]]);
  assert.equal(windowsNow().sel, "W1");
  const html = renderToString((L.render!(v) as { html: ReactElement }).html);
  assert.match(html, /class="wn-flags sn-hit-ignore"/);
  assert.match(html, /class="wn-flag t-bad">the wall between F1-01 and F1-02 ends in W1</);
  drag(v, [[-8.1, -10.1]]);
  assert.equal(windowsNow().sel, "W2");
  const h2 = renderToString((L.render!(v) as { html: ReactElement }).html);
  assert.match(h2, /class="wn-flag t-info">Bedroom has 1.69 m² of window for 25.00 m² of floor, less than one eighth</);
  assert.doesNotMatch(h2, /t-bad/);
  // on a building without plans or with no clash: no words at all
  fresh([W("W1", 4, 6)]);
  drag(v, [[3.1, -10.1]]);
  assert.equal(windowsNow().sel, "W1");
  assert.doesNotMatch(renderToString((L.render!(v) as { html: ReactElement }).html), /wn-flags/);
});

test("H308: the windows' steps are steps of the studio's one undo, in order with the other steps' (Ctrl+Z, Ctrl+Y on the page)", async () => {
  fresh([W("W1", 2, 4), W("W5", 8, 10)]);
  studioUndo.clear();
  const said: string[] = [];
  studioUndo.setSay((m) => said.push(m));
  const v = view();
  const log: string[] = [];
  const off = studioUndo.register("other", { undo: () => (log.push("undo other"), "done"), redo: () => (log.push("redo other"), "done") });
  drag(v, [[1.8, -10.1]]);
  assert.equal(L.onKey!(key("ArrowRight"), v), true);
  studioUndo.record("other", null, "storeys 3 to 4");
  assert.equal(L.onKey!(key("Delete"), v), true);
  assert.deepEqual(studioUndo.now().done.map((e) => e.words), ["moved window W1", "storeys 3 to 4", "removed window W1"]);
  // Ctrl+Z three times: the removal, the other step, the move, newest first
  await studioUndo.undo();
  assert.deepEqual(wins().map((w) => w[0]), ["W1", "W5"]);
  await studioUndo.undo();
  assert.deepEqual(log, ["undo other"]);
  await studioUndo.undo();
  assert.deepEqual(wins()[0], ["W1", 1, "S", -16, 2, 4]);
  assert.deepEqual(said, ["Undone: removed window W1", "Undone: storeys 3 to 4", "Undone: moved window W1"]);
  // Ctrl+Y brings the move back; a new step then clears what could be redone
  await studioUndo.redo();
  assert.deepEqual(wins()[0], ["W1", 1, "S", -16, 3, 5]);
  assert.equal(studioUndo.now().undone.length, 2, "the other step and the removal can be redone");
  drag(v, [[5.6, -10.1]]);
  assert.equal(windowsNow().sel, "W5");
  assert.equal(L.onKey!(key("ArrowRight"), v), true);
  assert.equal(studioUndo.now().undone.length, 0);
  assert.equal(windowsNow().redos, 0);
  await settle();
  off();
  studioUndo.clear();
});
