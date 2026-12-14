// The run shown while it runs (R10, H280; src/studio/live.ts): the lines of a run gathered once each, a new run starting a
// new feed; a load decoded as the worker encodes it; the frame after n steps (the slab's load of the newest step with
// one, the interiors placed so far with the newest marked, an exchange replacing an interior, the walls taken out so far
// as not carrying with the newest batch); the words; the pace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addLines, decodeLoad, frameKey, IDLE_SHARE, liveFrame, paceAfter, paceMs, PACE, PACE_MAX, splitThin, steadyFrame, stepWords } from "../src/studio/live";
import type { LiveAnswer, LiveLine } from "../src/studio/live";

const b64 = (vals: number[]) => Buffer.from(Uint8Array.from(vals.map((v) => Math.round(v * 100)))).toString("base64");
const drawing = (k: string) => ({ placed: true as const, storey: 0, rooms: [{ key: k, type: "living", name: k, area_m2: 1, cells: 1, rings: [], label: [0, 0] as [number, number] }], doors: [], grid_m: 0.625 });
const grid: LiveLine = { seq: 0, kind: "grid", storeys: [{ storey: 0, cells: [[0.3, 0.3, false], [0.9, 0.3, true]] }], units: [{ storey: 0, unit: "u1", apartment: "A1", fixed: null, moved: null }, { storey: 0, unit: "u2", apartment: "A2", fixed: "D2", moved: [0.25, 0] }] };
const lines: LiveLine[] = [
  grid,
  { seq: 1, kind: "start", stage: "fill", load: [b64([0.1, 0.2])] },
  { seq: 2, kind: "place", stage: "fill", storey: 0, unit: "u1", apartment: "A1", interior: "i1", n: 1, of: 2, load: [b64([0.5, 0.6])], drawing: drawing("r1") },
  { seq: 3, kind: "place", stage: "fill", storey: 0, unit: "u3", apartment: "A3", interior: "i3", n: 2, of: 2, load: null, drawing: drawing("r3") },
  { seq: 4, kind: "swap", stage: "reloop", storey: 0, unit: "u1", apartment: "A1", from: "i1", to: "i9", words: "second pass: apartment 1 of 2, round 1 of 3", load: [b64([1.2, 0.4])], drawing: drawing("r9") },
];
const ans = (events: LiveLine[], state = "choosing", run = "F1"): LiveAnswer => ({ run, state, events });

test("lines are gathered once each; another run starts a new feed; no run clears it", () => {
  let f = addLines(null, "fill", ans(lines.slice(0, 3)));
  assert.ok(f && f.grid && f.steps.length === 2 && f.last === 2 && !f.ended);
  f = addLines(f, "fill", ans(lines, "done"));
  assert.equal(f!.steps.length, 4);
  assert.ok(f!.ended);
  assert.equal(addLines(f, "fill", ans(lines, "done")), f, "nothing new: the same feed");
  const g = addLines(f, "fill", ans(lines.slice(0, 2), "choosing", "F2"));
  assert.equal(g!.run, "F2");
  assert.equal(g!.steps.length, 1);
  assert.equal(addLines(g, "fill", { run: null, state: "none", events: [] }), null);
});

test("a load decodes as the worker encodes it (hundredths, one byte a cell)", () => {
  assert.deepEqual(decodeLoad(b64([0, 0.5, 1, 2.55])), [0, 0.5, 1, 2.55]);
  assert.deepEqual(decodeLoad(""), []);
});

test("the frame after n steps: the load, the interiors placed, the mark, an exchange", () => {
  const f = addLines(null, "fill", ans(lines))!;
  const f0 = liveFrame(f, 0);
  assert.deepEqual(f0.designs, {});
  assert.equal(f0.read!.result!.storeys![0].slab[0].util, null);
  const f1 = liveFrame(f, 1);
  assert.deepEqual(f1.read!.result!.storeys![0].slab.map((c) => c.util), [0.1, 0.2]);
  assert.equal(f1.read!.result!.storeys![0].slab[1].excluded, true);
  const f3 = liveFrame(f, 3, { A2: "D2" });
  assert.deepEqual(Object.keys(f3.designs).sort(), ["A1", "A3"]);
  assert.deepEqual(f3.read!.result!.storeys![0].slab.map((c) => c.util), [0.5, 0.6], "a step without a load keeps the last one");
  assert.deepEqual(f3.mark, { apartment: "A3", seq: 3 });
  assert.deepEqual(f3.read!.inputs!.designs, { A2: "D2" });
  assert.deepEqual(f3.read!.result!.units!.find((u) => u.unit === "u2")!.moved, [0.25, 0]);
  const f4 = liveFrame(f, 4);
  assert.equal(f4.designs.A1.id, "fill:i9", "the second pass exchanges the interior");
  assert.equal(f4.designs.A1.drawing.rooms[0].key, "r9");
  assert.deepEqual(f4.mark, { apartment: "A1", seq: 4 });
  assert.equal(f4.words, "second pass, apartment 1 of 2: A1 gets another interior");
  assert.equal(liveFrame(f, 99).at, 4);
});

test("the walls taken out batch after batch: not carrying, the newest batch marked", () => {
  const t: LiveLine[] = [
    grid,
    { seq: 1, kind: "start", stage: "thin", load: [b64([0.7, 0.7])] },
    { seq: 2, kind: "thin", stage: "thin", removed: [[0, 1, 1, 1, 1.625]], out: 1, pieces: 5, checked: 3, total: 5, load: [b64([0.8, 0.7])] },
    { seq: 3, kind: "thin", stage: "thin", removed: [[0, 2, 1, 2, 1.625], [0, 3, 1, 3, 1.625]], out: 3, pieces: 5, checked: 5, total: 5, load: [b64([0.9, 0.7])] },
  ];
  const f = addLines(null, "structure", { run: "R2", state: "running", events: t })!;
  const a = liveFrame(f, 2);
  assert.equal(a.read!.result!.storeys![0].walls.length, 1);
  assert.ok(a.read!.result!.storeys![0].walls.every((w) => w.kind === "interior" && !w.load_bearing));
  const b = liveFrame(f, 3);
  assert.equal(b.read!.result!.storeys![0].walls.length, 3);
  assert.equal(b.batch!.walls.length, 2);
  assert.equal(b.mark, null);
  // H352: the proposal's words, "pieces out: 20 of 52", with the checks done so far
  assert.equal(b.words, "pieces out: 3 of 5 (5 of 5 checked)");
  assert.equal(stepWords(t[2] as never), "pieces out: 1 of 5 (3 of 5 checked)");
  assert.equal(stepWords(t[1] as never), "the load of every spot with every wall in place");
});

test("H352: a round that takes out many pieces plays as steps of about 20, the count climbing to the round's own, its load with its last step", () => {
  const seg = (k: number): [number, number, number, number, number] => [0, k, 1, k, 1.625];
  const r1 = Array.from({ length: 60 }, (_, k) => seg(k));
  const r2 = Array.from({ length: 6 }, (_, k) => seg(100 + k));
  const t: LiveLine[] = [
    grid,
    { seq: 1, kind: "start", stage: "thin", load: [b64([0.7, 0.7])] },
    { seq: 2, kind: "thin", stage: "thin", removed: r1, out: 52, pieces: 80, checked: 60, total: 80, load: [b64([0.8, 0.7])] },
    { seq: 3, kind: "thin", stage: "thin", removed: r2, out: 57, pieces: 80, checked: 80, total: 80, load: [b64([0.9, 0.7])] },
  ];
  const f = addLines(null, "structure", { run: "R9", state: "running", events: t })!;
  const thin = f.steps.filter((s) => s.kind === "thin") as Extract<LiveLine, { kind: "thin" }>[];
  assert.equal(thin.length, 4, "52 pieces in 3 steps, then the round of 5 as one");
  assert.deepEqual(thin.map((s) => s.out), [17, 35, 52, 57]);
  assert.deepEqual(thin.map((s) => s.removed.length), [20, 20, 20, 6]);
  assert.deepEqual(thin.map((s) => s.load === null), [true, true, false, false], "the round's load comes with its last step");
  assert.deepEqual(thin.flatMap((s) => s.removed).map((w) => w[1]), [...r1, ...r2].map((w) => w[1]), "every wall once, in order");
  assert.equal(new Set(thin.map((s) => s.seq)).size, 4, "each step its own key");
  assert.equal(liveFrame(f, 2).words, "pieces out: 17 of 80 (60 of 80 checked)");
  assert.equal(liveFrame(f, 4).read!.result!.storeys![0].walls.length, 60);
  // a later answer with the same lines adds nothing twice
  assert.equal(addLines(f, "structure", { run: "R9", state: "running", events: t }), f);
});

test("the pace: 350 ms keeping up, faster when behind, the rest within 1.5 s after the end", () => {
  assert.equal(paceMs(0, false), PACE.step);
  assert.equal(paceMs(3, false), PACE.step);
  assert.equal(paceMs(10, false), PACE.fast);
  assert.equal(paceMs(2, true), PACE.step);
  assert.equal(paceMs(30, true), 4000 / 30);
  assert.ok(paceMs(1000, true) >= 40);
});

test("the apartments the run places later are hidden until their step, so the interiors appear one by one", () => {
  const f = addLines(null, "fill", ans(lines))!;
  assert.deepEqual(liveFrame(f, 1).hidden, ["A1", "A3"]);
  assert.deepEqual(liveFrame(f, 2).hidden, ["A3"]);
  assert.deepEqual(liveFrame(f, 4).hidden, []);
});

// R21 (review round 2, H284): during and after a fill the plan shows the load, never a wall that does not carry; those
// come only from step 4's own structure run (the server no longer starts one after a fill), and an older run of other
// interiors is not drawn (structureLayer.test.ts, "the layers draw nothing when the run is not current").
test("R21: a fill's frames carry the load and no wall taken out, so step 3 draws no wall that does not carry", async () => {
  const { lightSegments } = await import("../src/parts/structureLayer");
  const f = addLines(null, "fill", ans(lines, "done"))!;
  for (let at = 0; at <= f.steps.length; at++) {
    const fr = liveFrame(f, at);
    assert.ok(fr.read, "the load is drawn from the first frame on");
    assert.ok(fr.read!.result!.storeys!.every((s) => s.walls.length === 0), `frame ${at}: no wall taken out`);
    const segs = lightSegments({ subdivision: "S1", read: null, light: true, util: false, live: fr }, "S1", [0]);
    assert.equal(segs.size, 0, `frame ${at}: nothing drawn hollow`);
  }
  assert.ok(liveFrame(f, f.steps.length).read!.result!.storeys![0].slab.some((c) => typeof c.util === "number"), "the load of the last placement");
});

// H294 (the coordinator's finding C): during a run to the end the page's main thread was busy about three quarters of
// the time (long tasks up to 2.9 s), so clicks, the panels and Stop waited. The pace now follows what a frame costs on
// this page, and a frame that draws nothing new is the frame before.
test("H294: the next step waits at least three times what the last frame cost to draw, never more than 4 s", () => {
  assert.equal(IDLE_SHARE, 3);
  assert.equal(paceAfter(PACE.step, null), PACE.step, "before the first frame: the pace a person follows");
  assert.equal(paceAfter(PACE.step, 40), PACE.step, "a cheap frame: the pace as before");
  assert.equal(paceAfter(PACE.fast, 300), 900, "a frame of 300 ms: 900 ms, so the page is idle two thirds of the time");
  assert.equal(paceAfter(PACE.step, 2900), PACE_MAX, "never longer than 4 s");
  assert.equal(paceAfter(PACE.step, Number.NaN), PACE.step);
  assert.equal(paceAfter(PACE.step, -5), PACE.step);
  for (const cost of [10, 120, 333, 1000, 1333]) {
    const wait = paceAfter(PACE.fast, cost);
    assert.ok(cost / (cost + wait) <= 1 / (1 + IDLE_SHARE) + 1e-9 || wait === PACE_MAX, `${cost} ms a frame: busy at most a quarter of the time`);
  }
});

test("H294: a frame that draws the same picture as the one before is the one before (new lines alone draw nothing)", () => {
  // the start and A1 placed shown, A3 still to come; then the second pass's exchange arrives: nothing on the plan changes
  const f3 = addLines(null, "fill", ans(lines.slice(0, 4)))!;
  const a = liveFrame(f3, 2);
  const f4 = addLines(f3, "fill", ans(lines))!;
  const b = liveFrame(f4, 2);
  assert.notEqual(a, b);
  assert.notEqual(a.of, b.of, "more lines held");
  assert.deepEqual(a.hidden, ["A3"]);
  assert.deepEqual(b.hidden, ["A3"], "A1 exchanged later is no apartment still to come: the same picture");
  assert.equal(frameKey(a), frameKey(b));
  assert.equal(steadyFrame(a, b), a, "the frame before: the canvas is not drawn again");
  const c = liveFrame(f4, 3);
  assert.equal(steadyFrame(a, c), c, "the next step is a new picture");
  const early = liveFrame(addLines(null, "fill", ans(lines.slice(0, 3)))!, 1);
  assert.notEqual(frameKey(early), frameKey(liveFrame(f4, 1)), "a new placement still to come hides its apartment: a new picture");
  assert.notEqual(frameKey(liveFrame(f4, 2, { A2: "D2" })), frameKey(b), "other designs in use: a new picture");
  assert.equal(steadyFrame(null, c), c);
  assert.equal(steadyFrame(a, null), null);
});

// H334 (2026-12-08, version 46: "i did the step 2 fill but did not see the screen previewing the process"): the
// canvas follows what is in use (IN83, H316: `canvasStep`), so a first fill, started in Floor, ran while Floor showed her
// canvas, and the run was played onto the design canvas hidden under it. A fill or a structure run working or playing
// on the subdivision in use now shows the design canvas, whatever the step; once it is over the step decides again.
test("H334: a run working or playing shows the design canvas, also in Floor", async () => {
  const { planLayers, runOnPlan } = await import("../src/studio/still");
  const shown = (l: ReturnType<typeof planLayers>) => [l.her.on ? "her" : "", l.design?.on ? "design" : ""].filter(Boolean).join(",");
  // Floor (stage building), a subdivision in use, a fill running: the design canvas, which draws the run
  assert.equal(shown(planLayers(false, true, false, true)), "design");
  assert.deepEqual(planLayers(false, true, false, true), { her: { on: false }, design: { on: true }, missing: false, outlines: false });
  // nothing runs: Floor shows her canvas as before
  assert.equal(shown(planLayers(false, true, false, false)), "her");
  assert.equal(shown(planLayers(false, true)), "her");
  // Apartments and Walls show the design canvas anyway
  assert.equal(shown(planLayers(true, true, false, true)), "design");
  // no subdivision: no design canvas to draw on, her canvas stays
  assert.deepEqual(planLayers(false, false, false, true), { her: { on: true }, design: null, missing: false, outlines: false });
  // the outlines edit keeps its own state
  assert.deepEqual(planLayers(false, true, true, true), { her: { on: false }, design: { on: true }, missing: false, outlines: true });
  // which runs: a fill or a structure run working (or asked for), or a run's lines still playing; never without a subdivision
  assert.equal(runOnPlan({ subdivision: true, fill: true, structure: false, playing: false }), true);
  assert.equal(runOnPlan({ subdivision: true, fill: false, structure: true, playing: false }), true);
  assert.equal(runOnPlan({ subdivision: true, fill: false, structure: false, playing: true }), true, "the lines play on after the run ended");
  assert.equal(runOnPlan({ subdivision: true, fill: false, structure: false, playing: false }), false);
  assert.equal(runOnPlan({ subdivision: false, fill: true, structure: true, playing: true }), false);
});

test("H334: the page hands the run to the plan's layers, and the outlines' entry stays off while it shows", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /const runShown = runOnPlan\(\{ subdivision: !!opened\?\.subdivision, fill: fillOn, structure: structOn, playing: !!live \}\);/);
  assert.match(app, /planLayers\(design, !!opened\?\.subdivision, outline\.on, runShown\)/);
  assert.match(app, /herOn: !design && !runShown,/);
  assert.ok(app.indexOf("const runShown =") < app.indexOf("const outline = useOutlineEdit("), "known before the outlines' edit reads it");
});

test("H351's check thins in the fill's feed without a count of pieces: its segments play about 20 a step, counted in metres", () => {
  const seg = (k: number): [number, number, number, number, number] => [0, k * 0.625, 0, (k + 1) * 0.625, 0];
  const line = { seq: 24, kind: "thin" as const, stage: "thin", removed: Array.from({ length: 30 }, (_, k) => seg(k)), out: null, pieces: null, checked: null, total: null, load: null };
  const st = splitThin(line, 0);
  assert.equal(st.length, 2);
  assert.deepEqual(st.map((x) => x.removed.length), [15, 15]);
  assert.deepEqual(st.map((x) => stepWords(x)), ["walls out: 9.4 of 18.8 m", "walls out: 18.8 of 18.8 m"]);
  const one = splitThin({ ...line, removed: line.removed.slice(0, 9) }, 0);
  assert.equal(stepWords(one[0]), "walls out: 5.6 of 5.6 m");
});
