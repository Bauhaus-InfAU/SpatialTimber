// The automatic windows and the windows on a loggia's walls on the page (H164; AP66 to AP68; WINDOWS.md section 9;
// src/studio/windows.ts, src/studio/windowFlags.ts, src/ui/WindowsLayer.tsx): the golden file the server writes
// (fixtures/windows/auto.json) for the loggias' walls, the steps on them and the flags of hand-placed windows there, both
// sides alike; the inverse steps of the architect's edits of an automatic window; on the canvas a window drawn by hand on a
// loggia's back wall beside its door and on its side wall (flagged, never refused), a door's stretch refused, the selected
// window's chip and the floor's switch line, a run of the placement as one step of the timeline (Ctrl+Z and Ctrl+Y
// through windows_edit), the designs followed without a step, and the chat's run taken into the timeline once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import type { ReactElement } from "react";
import type { CanvasModel } from "../src/studio/anchor";
import type { LayerKey, LayerPointer, LayerView } from "../src/studio/layers";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { windowFlags } from "../src/studio/windowFlags";
import type { FlagsInput, WindowFlag } from "../src/studio/windowFlags";
import { WindowError, applyOps, inverseOps, loggiaSides, loggiaStretches, windowShown } from "../src/studio/windows";
import type { BuildingLike, LoggiaFloors, Win, WinOp } from "../src/studio/windows";
import { windowsRunsSeen } from "../src/studio/cardActs";
import { normChat } from "../src/studio/normalize";
import { floorFlags, resetWindows, setLivePlan, setWindows, subscribeWindows, windowsAutoRun, windowsForWalls, windowsLayer, windowsNow, windowsSaved } from "../src/ui/WindowsLayer";
import type { FlagPlan } from "../src/studio/windowFlags";

const here = path.dirname(fileURLToPath(import.meta.url));
type Plan = { rooms: { key: string; type: string; name: string; area_m2: number; rings: number[][][] }[]; doors: { a: number[]; b: number[] }[] };
type Gold = {
  loggia: {
    floor: { building: BuildingLike; apartments: { id: string; rings: number[][][]; plan: Plan }[]; contour: number[][][]; cores: number[][][]; gables: { a: number[]; b: number[] }[] };
    sides: { side: string; line: number; pos: number; apartment: string; kind: string; room: string | null; other: string | null }[];
    cases: { name: string; before: Win[]; ops: WinOp[]; answer: { windows?: Win[]; next?: number; done?: string[]; error?: string } }[];
    flags: { name: string; input: FlagsInput; flags: WindowFlag[] }[];
  };
};
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "auto.json"), "utf8")) as Gold;
const LF = GOLD.loggia.floor;
const plans = LF.apartments.map((a) => ({ id: a.id, plan: a.plan }));
const SIDES1 = loggiaSides(plans, LF.contour);
const LOGGIAS: LoggiaFloors = new Map([[1, SIDES1]]);

test("the loggias' walls of the golden floor, as the server finds them: the back wall split by the door, the side wall to the core and the neighbour", () => {
  const got = [...SIDES1].map(([k, v]) => {
    const [side, line, pos] = k.split(",");
    return { side, line: Number(line), pos: Number(pos), ...v };
  });
  const key = (x: { side: string; line: number; pos: number }) => `${x.side}|${String(x.line).padStart(4, "0")}|${String(x.pos + 1000).padStart(5, "0")}`;
  assert.deepEqual(got.sort((a, b) => (key(a) < key(b) ? -1 : 1)), [...GOLD.loggia.sides].sort((a, b) => (key(a) < key(b) ? -1 : 1)));
  assert.deepEqual(GOLD.loggia.sides.filter((s) => s.kind === "door").map((s) => s.pos), [10, 11], "the door to the loggia");
  // the stretches the architect draws on by hand: the back wall either side of the door, the west wall, the side wall
  assert.deepEqual(loggiaStretches(SIDES1).map((s) => [s.side, s.line, s.from, s.to, s.apartment]), [
    ["S", 3, 8, 10, "F1-01"], ["S", 3, 12, 16, "F1-01"], ["E", 8, 0, 3, "F1-01"], ["W", 16, 0, 3, "F1-01"],
  ]);
});

test("every step on the loggias' walls is answered as the server answers it, the refusals in its very words", () => {
  let refusals = 0;
  for (const c of GOLD.loggia.cases) {
    const next = 1 + Math.max(0, ...c.before.map((w) => Number(w.id.slice(1))));
    let got: unknown;
    try {
      const r = applyOps(LF.building, { windows: c.before, next }, c.ops, "2026-10-28T10:00:00", "architect", LOGGIAS);
      got = { windows: r.windows.map(({ at: _at, ...w }) => w), next: r.next, done: r.done };
    } catch (e) {
      assert.ok(e instanceof WindowError, `${c.name}: ${String(e)}`);
      got = { error: (e as Error).message };
      refusals++;
    }
    assert.deepEqual(got, c.answer, c.name);
  }
  assert.equal(refusals, 5, "across the door, off the loggia, another apartment's loggia, over a window, moved onto the door");
});

test("the flags of hand-placed windows on a loggia's walls, as the server's: the side wall named, a door over a window named, a back wall none", () => {
  for (const c of GOLD.loggia.flags) assert.deepEqual(windowFlags(c.input), c.flags, c.name);
  const byName = Object.fromEntries(GOLD.loggia.flags.map((c) => [c.name, c.flags.map((f) => f.kind)]));
  assert.deepEqual(byName["a side wall window to the core and the neighbour"], ["clash", "wall"]);
  assert.deepEqual(byName["a door placed over a back wall window"], ["door"]);
  assert.deepEqual(byName["a back wall window beside the door"], []);
  assert.deepEqual(byName["a loggia window while the plan has no loggia"], [], "it follows its plan: not counted without the loggia");
});

const AW: Win = { id: "W1", floor: 1, side: "S", line: 0, from: 2, to: 4, sill_m: null, head_m: null, by: "auto", placed: { wall: [0, 8], span: [2, 4], room: "Living room" } };

test("The architect's steps on an automatic window and their undo: moved or set it is their, undone it is automatic again; removed and undone it comes back automatic", () => {
  const strip = (ws: Win[]) => ws.map(({ at: _at, ...w }) => w);
  for (const ops of [
    [{ op: "move", id: "W1", from: 3, to: 5 }],
    [{ op: "set", id: "W1", sill_m: 0.5 }],
    [{ op: "remove", id: "W1" }],
    [{ op: "set", id: "W1", auto: false }],
  ] as WinOp[][]) {
    const r = applyOps(LF.building, { windows: [AW], next: 2 }, ops);
    if (ops[0].op !== "remove") assert.equal(r.windows[0].by, "architect", `${JSON.stringify(ops)}: their now`);
    const inv = inverseOps([AW], ops, r.done);
    const back = applyOps(LF.building, { windows: r.windows, next: r.next }, inv);
    assert.deepEqual(strip(back.windows), strip([AW]), JSON.stringify(ops));
  }
  // the inverse of the architect's add of their own window stays the plain removal (as before H164)
  assert.deepEqual(inverseOps([], [{ op: "add", floor: 1, side: "S", line: 0, from: 2, to: 4, id: "W2" }], ["W2"]), [{ op: "remove", id: "W2" }]);
  // a window on a loggia's wall shows while its apartment's plan has the loggia
  const lw: Win = { id: "W3", floor: 1, side: "S", line: 3, from: 13, to: 15, sill_m: null, head_m: null, apartment: "F1-01" };
  assert.equal(windowShown(lw, LOGGIAS), true);
  assert.equal(windowShown(lw, new Map()), false);
  assert.equal(windowShown({ ...lw, apartment: "F1-02" }, LOGGIAS), false);
});

// ── the canvas: the layer with a stand-in server ──

const K = 50;
type Call = { name: string; body: Record<string, unknown> };
let calls: Call[] = [];
let server: { windows: Win[]; next: number } = { windows: [], next: 1 };
let runs: Record<string, unknown>[] = [];
let autoAnswer: ((body: Record<string, unknown>) => { run: Record<string, unknown> | null }) | null = null;
globalThis.fetch = (async (url: string, init?: { body?: string }) => {
  const name = String(url).split("/").pop()!;
  const body = init?.body ? JSON.parse(init.body) : {};
  calls.push({ name, body });
  let extra: Record<string, unknown> = {};
  if (name === "windows_edit") {
    const r = applyOps(LF.building, server, body.ops, "2026-10-28T10:00:00", "architect", LOGGIAS);
    server = { windows: r.windows, next: r.next };
  } else if (name === "windows_auto") {
    const a = autoAnswer ? autoAnswer(body) : { run: null };
    const run = a.run as { ops: WinOp[] } | null;
    if (run && run.ops.length) {
      const r = applyOps(LF.building, server, run.ops, "", "auto", LOGGIAS);
      server = { windows: r.windows, next: r.next };
      runs.push(run as unknown as Record<string, unknown>);
    }
    extra = { run, rooms: {} };
  }
  return new Response(JSON.stringify({ building: "B1", fixed: true, floors: 1, windows: server.windows, next: server.next, steps: 0, auto: { off: [], runs }, ...extra }), { status: 200 });
}) as typeof fetch;
const settle = async () => {
  await windowsSaved();
  for (let i = 0; i < 6; i++) await new Promise((ok) => setTimeout(ok, 0));
  await windowsSaved();
};

function view(shown: Record<string, unknown> | null = null): LayerView {
  const P = (rs: number[][][]) => rs.map((r) => r.map(([x, y]) => ({ x, y })));
  const units = LF.apartments.map((a, i) => ({ id: `u${i + 1}`, rings: P(a.rings) }));
  const model = {
    layouts: [{ floor: 0, units, corridors: [] }], offset: 20,
    apartments: LF.apartments.map((a, i) => ({ id: a.id, floor: 0, unitId: `u${i + 1}` })),
    shown: shown ?? Object.fromEntries(LF.apartments.map((a) => [a.id, { design: `J1/${a.id}/A`, drawing: { placed: true, storey: 1, grid_m: 0.625, ...a.plan }, accepted: true }])),
    box: null,
  } as unknown as CanvasModel;
  return {
    model, settings: DEFAULT_SETTINGS, subdivision: "S1", selection: [], tool: "select", size: { w: 1600, h: 1000 }, detail: 1, folder: "F",
    worldOf: (e) => ({ x: e.clientX / K, y: e.clientY / K }),
    toScreen: (p) => ({ x: p.x * K, y: p.y * K }),
    u: (px) => px / K,
    building: LF.building,
    claimPress: () => undefined,
    setCursor: () => undefined,
  };
}
const ptr = (x: number, y: number, over: Record<string, unknown> = {}): LayerPointer =>
  ({ clientX: x * K, clientY: y * K, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", shiftKey: false, preventDefault: () => undefined, ...over }) as unknown as LayerPointer;
const key = (k: string, over: Partial<LayerKey> = {}): LayerKey => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: () => undefined, ...over });
const L = windowsLayer;
function drag(v: LayerView, pts: [number, number][]): void {
  L.onPointerDown!(ptr(...pts[0]), v);
  for (const p of pts.slice(1)) L.onPointerMove!(ptr(...p), v);
  L.onPointerUp!(ptr(...pts[pts.length - 1], { buttons: 0 }), v);
}
function fresh(windows: Win[] = []): void {
  resetWindows();
  calls = [];
  runs = [];
  autoAnswer = null;
  server = { windows, next: 1 + Math.max(0, ...windows.map((w) => Number(w.id.slice(1)))) };
  setWindows({ key: "F|S1", folder: "F", subdivision: "S1", building: "B1", fixed: true, windows, next: server.next });
}
const html = (v: LayerView) => renderToString((L.render!(v) as { html: ReactElement }).html);
const svg = (v: LayerView) => renderToString((L.render!(v) as { svg: ReactElement }).svg);

test("by hand on a loggia's back wall beside its door and on its side wall (flagged, not refused); the door's stretch is not taken", async () => {
  fresh();
  autoAnswer = () => ({ run: null });
  const v = view();
  svg(v);   // the layer reads the loggias' walls of the plans shown
  await settle();
  assert.equal(windowsNow().loggias?.get(1)?.size, 14);
  calls = [];
  // the back wall y 1.875 (line 3), from x 8.3 along to x 9.3, 0.1 m on the loggia's side
  drag(v, [[8.3, 1.775], [8.6, 1.775], [9.3, 1.775]]);
  await settle();
  assert.deepEqual(calls.map((c) => c.name), ["windows_edit"]);
  assert.deepEqual(calls[0].body.ops, [{ op: "add", floor: 1, side: "S", line: 3, from: 13, to: 15, apartment: "F1-01", id: "W1" }]);
  // dragged from beside the door toward it: it stops at the door (the back wall's stretch ends there)
  drag(v, [[5.4, 1.775], [5.7, 1.775], [7.4, 1.775]]);
  await settle();
  assert.deepEqual(server.windows.map((w) => [w.id, w.line, w.from, w.to]), [["W2", 3, 8, 10], ["W1", 3, 13, 15]], "the stretch left of the door, no further");
  // the side wall x 10 (line 16), facing the loggia toward smaller x, from y 0.1 to y 1.8
  drag(v, [[10.1, 0.1], [10.1, 0.4], [10.1, 1.8]]);
  await settle();
  const w3 = server.windows.find((w) => w.side === "W")!;
  assert.deepEqual([w3.line, w3.from, w3.to, w3.apartment], [16, 0, 3, "F1-01"]);
  const flags = floorFlags(v, 0).filter((f) => f.windows.includes(w3.id)).map((f) => f.words);
  assert.deepEqual(flags, [`the wall between a core and F1-02 ends in ${w3.id}`, `${w3.id} lies on the wall between the loggia of F1-01 and a core and F1-02`]);
  // the walls cut all three on floor 1; without the loggia in the plan shown none of them shows
  assert.equal(windowsForWalls().get(1)?.length, 3);
  const noLoggia = view(Object.fromEntries(LF.apartments.map((a) => [a.id, { design: `J2/${a.id}/A`, drawing: { placed: true, storey: 1, grid_m: 0.625, ...a.plan, rooms: a.plan.rooms.filter((r) => r.type !== "Loggia") }, accepted: true }])));
  svg(noLoggia);
  await settle();
  assert.equal(windowsForWalls().get(1)?.length ?? 0, 0, "hidden, kept");
  assert.equal(server.windows.length, 3);
});

test("the selected window's chip: automatic, or their with the way back; the floor's switch line; a run is one step that Ctrl+Z and Ctrl+Y undo and redo", async () => {
  fresh([AW, { ...AW, id: "W2", from: 5, to: 7, by: "architect", placed: { wall: [0, 8], span: [5, 7], room: "Living room" } }]);
  const v = view();
  autoAnswer = () => ({ run: null });
  svg(v);
  await settle();
  // select W1 (S facade y 0, x 1.25 to 2.5) by a click
  L.onPointerDown!(ptr(1.9, -0.1), v);
  L.onPointerUp!(ptr(1.9, -0.1, { buttons: 0 }), v);
  assert.equal(windowsNow().sel, "W1");
  let h = html(v);
  assert.match(h, /aria-label="Window W1, automatic"/);
  assert.match(h, /Automatic, Living room/);
  assert.match(h, /Automatic windows on floor 1: on/);
  assert.match(h, /Place again/);
  assert.match(h, /Turn off/);
  assert.doesNotMatch(h, /Automatic again/);
  L.onPointerDown!(ptr(3.8, -0.1), v);
  L.onPointerUp!(ptr(3.8, -0.1, { buttons: 0 }), v);
  assert.equal(windowsNow().sel, "W2");
  h = html(v);
  assert.match(h, /Yours \(was automatic\)/);
  assert.match(h, /Automatic again: the automatic placement takes W2 back/);
  // "Turn off": the server's run removes the automatic window; one step of the timeline
  autoAnswer = (b) => ({
    run: b.action === "off" ? { id: "A1", at: "", by: "architect", action: "off", floors: [1], follow: false, words: "Automatic windows switched off for floor 1 of B1: 1 automatic window removed, yours kept.",
      ops: [{ op: "switch", floor: 1, on: false }, { op: "remove", id: "W1", auto: true }],
      inv: [{ op: "add", id: "W1", floor: 1, side: "S", line: 0, from: 2, to: 4, sill_m: null, head_m: null, auto: true, placed: AW.placed }, { op: "switch", floor: 1, on: true }] } : null,
  });
  calls = [];
  windowsAutoRun("off", 1);
  await settle();
  assert.deepEqual(calls.map((c) => [c.name, c.body.action]), [["windows_auto", "off"]]);
  assert.deepEqual(windowsNow().loaded?.windows.map((w) => w.id), ["W2"]);
  assert.equal(windowsNow().undos, 1);
  assert.match(windowsNow().note?.text ?? "", /switched off/);
  calls = [];
  L.onKey!(key("z", { ctrlKey: true }), v);
  await settle();
  assert.deepEqual(calls.map((c) => c.name), ["windows_edit"]);
  assert.deepEqual(calls[0].body.ops, [{ op: "add", id: "W1", floor: 1, side: "S", line: 0, from: 2, to: 4, sill_m: null, head_m: null, auto: true, placed: AW.placed }, { op: "switch", floor: 1, on: true }]);
  assert.equal(server.windows.find((w) => w.id === "W1")?.by, "auto", "back, automatic");
  calls = [];
  L.onKey!(key("y", { ctrlKey: true }), v);
  await settle();
  assert.deepEqual(calls[0].body.ops, [{ op: "switch", floor: 1, on: false }, { op: "remove", id: "W1", auto: true }]);
  assert.deepEqual(server.windows.map((w) => w.id), ["W2"]);
});

test("the designs followed: asked once per change of the accepted designs shown, no step of the timeline; the chat's run taken once", async () => {
  fresh();
  autoAnswer = (b) => ({
    run: b.action === "follow" ? { id: "A1", at: "", by: "architect", action: "follow", floors: [1], follow: true, words: "The automatic windows followed the designs on floor 1 of B1: 1 placed, 0 removed.",
      ops: [{ op: "add", id: "W1", floor: 1, side: "S", line: 0, from: 2, to: 4, sill_m: null, head_m: null, auto: true, placed: AW.placed }], inv: [{ op: "remove", id: "W1", auto: true }] } : null,
  });
  const v = view();
  svg(v);
  svg(v);
  await settle();
  assert.deepEqual(calls.filter((c) => c.name === "windows_auto").map((c) => c.body.action), ["follow"], "once for the designs shown");
  assert.equal(windowsNow().undos, 0, "following the designs is no step");
  assert.deepEqual(windowsNow().loaded?.windows.map((w) => [w.id, w.by]), [["W1", "auto"]]);
  // a preview or a sheet's proposal shown instead is no accepted design: nothing asked
  const shown = Object.fromEntries(LF.apartments.map((a) => [a.id, { design: `J9/${a.id}/A`, drawing: { placed: true, storey: 1, grid_m: 0.625, ...a.plan }, accepted: false }]));
  svg(view(shown));
  await settle();
  assert.equal(calls.filter((c) => c.name === "windows_auto").length, 1);
  // another accepted design: asked again
  const other = Object.fromEntries(LF.apartments.map((a) => [a.id, { design: `J3/${a.id}/A`, drawing: { placed: true, storey: 1, grid_m: 0.625, ...a.plan }, accepted: true }]));
  autoAnswer = () => ({ run: null });
  svg(view(other));
  await settle();
  assert.equal(calls.filter((c) => c.name === "windows_auto").length, 2);
  // the chat's run (desk verb `windows auto`): the runs already there when the chat is first read are old
  runs = [{ id: "A2", at: "", by: { chat: 4 }, action: "clear", floors: [1], follow: false, words: "1 automatic window deleted on floor 1 of B1.", ops: [{ op: "remove", id: "W1", auto: true }], inv: [{ op: "add", id: "W1", floor: 1, side: "S", line: 0, from: 2, to: 4, sill_m: null, head_m: null, auto: true, placed: AW.placed }] }];
  windowsRunsSeen("F", ["A0"]);
  windowsRunsSeen("F", ["A0", "A2"]);
  await settle();
  windowsRunsSeen("F", ["A0", "A2"]);
  await settle();
  assert.equal(windowsNow().undos, 1, "the chat's run is one step, taken once");
  const chat = normChat({ turns: [{ n: 4, at: "", state: "done", cards: [{ type: "windows", id: "A2", words: "1 automatic window deleted on floor 1 of B1." }] }] }, "F");
  assert.deepEqual(chat.turns[0].windows, [{ id: "A2", words: "1 automatic window deleted on floor 1 of B1." }]);
});

test("H166: the plan editor handing its plan anew (a new object, the same rooms) on a floor with a loggia tells the layer nothing, so the canvas is not drawn again in an endless round", async () => {
  fresh();
  const v = view();
  svg(v);
  await settle();
  const first = windowsNow().loggias;
  assert.equal(first?.get(1)?.size, 14, "the floor's loggia walls");
  let told = 0;
  const off = subscribeWindows(() => told++);
  const apt = LF.apartments.find((a) => a.plan.rooms.some((r) => r.type === "Loggia"))!;
  const anew = (rooms = apt.plan.rooms) => ({ placed: true, storey: 1, grid_m: 0.625, ...structuredClone(apt.plan), rooms: structuredClone(rooms) }) as unknown as FlagPlan;
  // the round as it runs on the page: the plan editor hands its plan (WindowsLivePlan), the canvas draws the layer (which
  // reads the loggias' walls); a word to the layer draws the canvas and the plan editor again, which hands its plan anew
  const t0 = Date.now();
  let rounds = 0;
  try {
    for (; rounds < 200 && Date.now() - t0 < 3000; rounds++) {
      const before = told;
      setLivePlan(apt.id, anew());
      svg(v);
      await new Promise((ok) => setTimeout(ok, 0));
      if (told === before) break;
    }
    assert.equal(rounds, 0, `the round stops at once (it went ${rounds} rounds, ${told} words to the layer, ${Date.now() - t0} ms)`);
    assert.equal(windowsNow().loggias, first, "the same walls, the same object");
    // a real change of the walls is still told: the loggia taken out of the plan being edited
    setLivePlan(apt.id, anew(apt.plan.rooms.filter((r) => r.type !== "Loggia")));
    svg(v);
    await new Promise((ok) => setTimeout(ok, 0));
    assert.equal(told, 1, "told once of the change");
    assert.equal(windowsNow().loggias?.get(1), undefined, "no loggia walls on the floor any more");
  } finally {
    off();
    setLivePlan(apt.id, null);
  }
});
