// The four steps (T022, IN78, IN79, H288; src/studio/steps.ts, src/ui/StepBar.tsx) and the numbers of the fill and the
// structure run in the panel (src/ui/StepPanel.tsx): how far the steps are made, what a press does (go, make, run to a
// later step, make again, stop), the steps and the bar drawn, the run's one line; the routes' answers read through a
// stubbed call. The six-step bar of IN76 (Brief and Refine as steps, the per-step arrows of the variants) went with
// IN78 and IN79 (H288): four steps, a line of status under each name, the view switch Plan, 3D, Variants at the end.
// The buttons of the old panel (Fill the apartments, Fill again, Run) are the step bar's steps: the tests of the
// numbers say that they carry no button.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "../src/api";
import { MISSING_WORDS, NOTHING, NOT_A_PROOF, NO_PENDING, OUT_OF_DATE, PENDING_MS, failureOf, fillEnded, fillRunOver, fillSummary, withLimit, madeUpTo, openingStep, outOfDateWords, peakPlace, pendingAfter, pillsOf, pressOf, progressWords, runLine, shouldPoll, readSteps, stepStatus, stepsUpTo, stretchedWords, structureNumbers } from "../src/studio/steps";
import type { Caller, FillApartment, FillRun, Pending, ResultSlab, ResultWall, Step, StepFacts, StepsData, StructureRead, StructureResult } from "../src/studio/steps";
import { StepNumbers } from "../src/ui/StepPanel";
import type { StepNumbersProps } from "../src/ui/StepPanel";
import { StepBar } from "../src/ui/StepBar";

const APTS = Array.from({ length: 24 }, (_, i) => `F${Math.floor(i / 8) + 1}-${String((i % 8) + 1).padStart(2, "0")}`);
// the four steps (IN78): the facts of a project with a subdivision of 24 apartments, 9 with a design in use
const base: StepFacts = { hasSubdivision: true, apartments: 24, withDesign: 9, filled: false, structureCurrent: false };
const none: StepFacts = { hasSubdivision: false, apartments: 0, withDesign: 0, filled: false, structureCurrent: false };

test("how far the steps are made: the building always, the floor with a subdivision, the apartments when all have a design or a fill ran, the walls with a current run", () => {
  assert.equal(madeUpTo(none), 0);
  assert.equal(madeUpTo(base), 1, "9 of 24 by hand, no fill: the apartments are not made");
  assert.equal(madeUpTo({ ...base, filled: true }), 2, "a fill ran, even with apartments it could not fill");
  assert.equal(madeUpTo({ ...base, withDesign: 24 }), 2);
  assert.equal(madeUpTo({ ...base, withDesign: 24, structureCurrent: true }), 3);
  assert.equal(madeUpTo({ ...base, filled: false, structureCurrent: true }), 1, "a step counts only when every step before it is made");
  assert.equal(openingStep(none), "building");
  assert.equal(openingStep(base), "interiors");
  assert.equal(openingStep({ ...base, filled: true }), "structure");
  assert.equal(openingStep({ ...base, withDesign: 24, structureCurrent: true }), "structure", "every step made: the last, Walls");
});

test("a press: a made step is gone to, the next is made, a later one makes every step up to it, the shown one is made again, the running one stops", () => {
  assert.deepEqual(pressOf("building", 0, "building", null), { kind: "go", step: "building" }, "Building makes nothing of its own");
  assert.deepEqual(pressOf("apartments", 0, "building", null), { kind: "make", steps: ["apartments"], arrive: "apartments", again: false });
  assert.deepEqual(pressOf("structure", 0, "building", null), { kind: "make", steps: ["apartments", "interiors", "structure"], arrive: "structure", again: false }, "from Building: generate, fill, find");
  assert.deepEqual(pressOf("structure", 1, "interiors", null), { kind: "make", steps: ["interiors", "structure"], arrive: "structure", again: false }, "from Floor: fill and find");
  assert.deepEqual(pressOf("structure", 2, "interiors", null), { kind: "make", steps: ["structure"], arrive: "structure", again: false });
  assert.deepEqual(pressOf("interiors", 3, "interiors", null), { kind: "make", steps: ["interiors"], arrive: "interiors", again: true }, "the shown step again");
  assert.deepEqual(pressOf("interiors", 3, "structure", null), { kind: "go", step: "interiors" });
  assert.deepEqual(pressOf("structure", 3, "interiors", null), { kind: "go", step: "structure" });
  assert.deepEqual(pressOf("interiors", 1, "interiors", "interiors"), { kind: "stop" });
  assert.equal(pressOf("building", 1, "interiors", "interiors").kind, "none", "nothing else while a step runs");
  assert.deepEqual(stepsUpTo(0, "building"), []);
});

test("the steps: the next carries its word, the running one Stop and how far it is, the steps a run waits for are marked; one step is shown", () => {
  const idle = pillsOf(1, "interiors", null, null);
  assert.deepEqual(idle.map((p) => [p.n, p.name, p.state]), [[0, "Building", "done"], [1, "Floor", "done"], [2, "Apartments", "next"], [3, "Walls", "ahead"]]);
  assert.deepEqual(idle.map((p) => p.verb), [null, null, "Fill", null]);
  assert.equal(idle.filter((p) => p.on).length, 1);
  assert.deepEqual(pillsOf(1, "apartments", null, null).find((p) => p.id === "apartments")?.verb, "Generate", "the shown made step can be made again");
  const run = { steps: ["apartments", "interiors", "structure"] as Step[], arrive: "structure" as Step, at: 1 };
  const going = pillsOf(1, "interiors", { step: "interiors", fraction: 0.4 }, run);
  const by = Object.fromEntries(going.map((p) => [p.id, p]));
  assert.equal(by.interiors.state, "run");
  assert.equal(by.interiors.verb, "Stop");
  assert.equal(by.interiors.fraction, 0.4);
  assert.equal(by.structure.state, "wait");
  assert.ok(going.every((p) => p.id === "interiors" || p.verb === null), "no other word while a step runs");
});

test("the line under a step's name: what runs, what waits, outdated after an edit, what a made step holds, what a press does", () => {
  const l = { lines: { building: "B1, 40 x 13.75 m, 3 storeys", apartments: "S1, 21 apartments" }, stale: { structure: true } };
  assert.equal(stepStatus({ id: "interiors", state: "run", verb: "Stop" }, l, "choosing interiors: 5 of 21"), "choosing interiors: 5 of 21");
  assert.equal(stepStatus({ id: "interiors", state: "run", verb: "Stop" }, l, null), "running");
  assert.equal(stepStatus({ id: "structure", state: "wait", verb: null }, l, null), "waits for the run");
  assert.equal(stepStatus({ id: "building", state: "done", verb: null }, l, null), "B1, 40 x 13.75 m, 3 storeys");
  assert.equal(stepStatus({ id: "structure", state: "done", verb: null }, l, null), "outdated: press to find again");
  assert.equal(stepStatus({ id: "interiors", state: "done", verb: null }, l, null), "made", "a made step the page has no words for");
  assert.equal(stepStatus({ id: "interiors", state: "next", verb: "Fill" }, l, null), "press to fill");
  assert.equal(stepStatus({ id: "interiors", state: "ahead", verb: null }, l, null), "press to run up to here");
  // H296: a step ahead that an edit of the outlines made outdated (Walls found before, Apartments to make again) says so
  assert.equal(stepStatus({ id: "structure", state: "ahead", verb: null }, l, null), "outdated: press to run up to here");
});

test("the ribbon drawn (IN83, H316; IN88, H320: superseding the four pills of IN79 and the Building block): the Brief button and the three steps numbered 1 to 3 with kind, name and line; the state as a class; the running group's progress and Stop; the view switch at the end", () => {
  const rib = { made: 1, running: null, run: null, links: [true, true] as const, onLink: () => undefined, onRun: () => undefined, onStop: () => undefined, brief: { ready: true, missing: 0, changed: null, line: "ready", title: "", onClick: () => undefined } };
  const html = renderToStaticMarkup(createElement(StepBar, { ...rib, lines: { apartments: "S1, 24 apartments" } }));
  assert.match(html, /<div class="sn-brf"><button type="button" class="sn-briefb ready"[^>]*>.*?<span class="nm">Brief<\/span><span class="st">ready<\/span>/);
  assert.doesNotMatch(html, /sn-bld|<span class="nm">Building<\/span>/, "Building is no step of the header");
  for (const [n, name] of [[1, "Floor"], [2, "Apartments"], [3, "Walls"]] as const) assert.match(html, new RegExp(`<span class="n">${n}</span><span class="tx"><span class="kk">[a-z]+</span><span class="nm">${name}</span>`));
  assert.match(html, /class="sn-st is-done"[^>]*>.*?Floor<\/span><span class="st">S1, 24 apartments<\/span>/);
  assert.match(html, /class="sn-st is-next"[^>]*>.*?Apartments<\/span><span class="st">not made yet<\/span>/);
  assert.match(html, /class="sn-st is-ahead"[^>]*>.*?Walls<\/span><span class="st">after Apartments<\/span>/);
  assert.doesNotMatch(html, /sn-views/, "no view switch unless it is given");
  const run = renderToStaticMarkup(createElement(StepBar, { ...rib, running: { step: "interiors", fraction: 0.25 }, run: { steps: ["interiors", "structure"], arrive: "structure", at: 0 }, runWords: "choosing interiors: 5 of 21", view: "plan", onView: () => undefined, variants: 6 }));
  assert.match(run, /class="sn-grp linked is-run" style="flex:3 1 0;--p:25%"/);
  assert.match(run, /class="sn-st is-run"[^>]*>.*?<span class="st">choosing interiors: 5 of 21<\/span>/);
  assert.match(run, /class="sn-st is-wait"/);
  assert.match(run, /class="sn-run stop"/);
  assert.match(run, /<span class="pg" aria-hidden="true"><\/span>/);
  assert.match(run, /<div class="sn-views" role="tablist"[^>]*><button[^>]*aria-selected="true" class="on">Plan<\/button><button[^>]*>3D<\/button><button[^>]*>Variants<span class="c">6<\/span><\/button>/);
});

test("the run's one line: one step in its words, more steps with their state, a failure with its reason", () => {
  const one = { steps: ["interiors"] as Step[], arrive: "interiors" as Step, at: 0 };
  assert.equal(runLine(one, [], "placing interiors 5 of 13", false), "Apartments: placing interiors 5 of 13");
  assert.equal(runLine(one, [], null, true), "Stopped at Apartments; you take over here.", "a stopped single step says so");
  const all = { steps: ["apartments", "interiors", "structure"] as Step[], arrive: "structure" as Step, at: 1 };
  assert.equal(runLine(all, [{ step: "apartments", ok: true, words: "S3 in use" }], null, false), "To Walls. done Floor: S3 in use · Apartments: starting · Walls waits");
  assert.equal(runLine(all, [{ step: "apartments", ok: false, words: "the generator found no subdivision for this brief" }], null, false), "Floor stopped: the generator found no subdivision for this brief");
  assert.equal(runLine(all, [{ step: "apartments", ok: true, words: "S3 in use" }], null, true), "Stopped at Apartments; you take over here. · done Floor: S3 in use", "a stop names what was made, not what waited");
});

// ── the routes through a stubbed call ──

const missingServer: Caller = async (name) => {
  throw new ApiError("the studio's routes are not on this server yet", 404, { error: `no route ${name}` });
};
const emptyProject: Caller = async <T>(name: string) => {
  const answers: Record<string, unknown> = {
    fill_state: { run: null, state: "none" },
    fill_read: { run: null },
    structure_state: { run: null, state: "none" },
    structure_read: { run: null, current: false, result: null },
  };
  return answers[name] as T;
};

const props = (step: "interiors" | "structure", data: StepsData, inUse: ReadonlySet<string> = new Set()): StepNumbersProps => ({
  step,
  ctl: { data, busy: null, note: null },
  apartments: APTS,
  inUse,
  switches: { light: true, util: false },
  onSwitch: () => undefined,
  onSelectApartment: () => undefined,
});
const noError = (html: string) => {
  assert.doesNotMatch(html, /st-alert|Error|undefined|NaN/, "no error box, no raw error, no missing value");
};

test("an older server without the routes: every answer reads as nothing yet, the numbers say so in one plain sentence and carry no button", async () => {
  const calls: { name: string; body: unknown }[] = [];
  const d = await readSteps(async (name, body) => {
    calls.push({ name, body });
    return missingServer(name, body);
  }, "C:/p", "S2");
  assert.deepEqual(calls.map((c) => c.name).sort(), ["fill_read", "fill_state", "structure_read", "structure_state"]);
  assert.deepEqual(calls[0].body, { folder: "C:/p", subdivision: "S2" });
  assert.equal(d.missing, true);
  assert.equal(d.note, MISSING_WORDS);
  assert.deepEqual({ ...d, missing: false, note: null }, NOTHING);
  const a = renderToStaticMarkup(createElement(StepNumbers, props("interiors", d)));
  assert.doesNotMatch(a, /<button/, "the starts are the step bar's pills");
  assert.match(a, new RegExp(MISSING_WORDS.replace(/\./g, "\\.")));
  noError(a);
  const b = renderToStaticMarkup(createElement(StepNumbers, props("structure", d, new Set(["F1-01"]))));
  assert.doesNotMatch(b, />Run</);
  assert.match(b, /walls that do not carry/);
  assert.match(b, /utilisation/);
  noError(b);
});

test("a project created before this work: the routes answer nothing yet, the panel says so without an error", async () => {
  const d = await readSteps(emptyProject, "C:/p", "S1");
  assert.equal(d.missing, false);
  assert.equal(d.note, null);
  const a = renderToStaticMarkup(createElement(StepNumbers, props("interiors", d)));
  assert.match(a, /0 of 24 apartments filled/);
  assert.match(a, /No fill yet\./);
  noError(a);
  const b = renderToStaticMarkup(createElement(StepNumbers, props("structure", d)));
  assert.match(b, /No structure run yet\./);
  assert.doesNotMatch(b, /<button/, "no Run: Find is the step bar's pill");
  noError(b);
});

test("a call that answers nonsense or another failure: still nothing yet and a plain sentence", async () => {
  const d = await readSteps(async (name) => {
    if (name === "fill_read") throw new Error("boom");
    return null as never;
  }, "C:/p", "S1");
  assert.equal(d.missing, false);
  assert.equal(d.note, "The server did not answer: boom");
  assert.equal(d.fill.run, null);
  assert.equal(d.structure.current, false);
});

// ── the panel with answers ──

test("Interiors after a fill: 9 of 24 filled, the empty apartments grouped by reason with their count, the rule lines failed most often, the warnings; one click each", async () => {
  const inUse = new Set(APTS.slice(0, 9));
  const empty = APTS.slice(9);   // 15 empty apartments
  const fill: FillRun = {
    run: "F1",
    filled: 9,
    empty: 15,
    warnings: ["2 plans could not be measured"],
    apartments: [
      ...APTS.slice(0, 9).map((a) => ({ apartment: a, chosen: `d${a}:id`, reason: null })),
      ...empty.map((a, i): FillApartment =>
        i < 3
          ? { apartment: a, chosen: null, reason: "no interior of this shape in the archive", failing: {} }
          : i === 3
            ? { apartment: a, chosen: null, reason: "the subdivision's export has no cells for this apartment" }
            : { apartment: a, chosen: null, reason: `${10 + i} interiors of this shape, none complies`, failing: { R3: 2, R12: 7 } },
      ),
    ],
  };
  const s = fillSummary(fill, APTS, inUse);
  assert.equal(s.words, "9 of 24 apartments filled");
  assert.deepEqual(s.groups.map((g) => [g.reason, g.count]), [["interiors of this shape exist, none complies", 11], ["no interior of this shape in the archive", 3], ["the subdivision's export has no cells for this apartment", 1]]);
  assert.deepEqual(s.groups[0].apartments.slice(0, 2).map((e) => [e.apartment, e.n]), [[empty[4], 14], [empty[5], 15]]);
  assert.equal(s.failing, "R12 (77), R3 (22)", "summed over the apartments when the run gives no count of its own");
  assert.equal(fillSummary({ ...fill, failing: { R40: 3 } }, APTS, inUse).failing, "R40 (3)", "the run's own count first");
  assert.deepEqual(s.warnings, ["2 plans could not be measured"]);
  const d: StepsData = { ...NOTHING, fillState: { run: "F1", state: "done" }, fill };
  const html = renderToStaticMarkup(createElement(StepNumbers, props("interiors", d, inUse)));
  assert.match(html, /9 of 24 apartments filled/);
  assert.match(html, /interiors of this shape exist, none complies <b>11<\/b>/);
  assert.match(html, /no interior of this shape in the archive <b>3<\/b>/);
  assert.match(html, /Rule lines failed most often: <b>R12 \(77\), R3 \(22\)<\/b>/);
  assert.match(html, new RegExp(`${empty[4]}<i>14 checked</i>`), "the number beside an apartment says what it counts");
  assert.match(html, /2 plans could not be measured/);
  assert.equal((html.match(/<button type="button" title="/g) ?? []).length, 15, "every empty apartment once, a button that selects it");
  assert.doesNotMatch(html, /Accept/);
  noError(html);
  const running = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...d, fillState: { run: "F2", state: "placing", done: 5, total: 13, message: "placing interiors" } }, inUse)));
  assert.match(running, /placing interiors 5 of 13/);
  assert.doesNotMatch(running, /Fill the apartments/, "no second fill from here: while a step runs its pill only stops it (pressOf)");
  const stErr = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...d, fill: { ...fill, structure_error: "no apartment has a fitting design in use" } }, inUse)));
  assert.match(stErr, /The structure run after the fill did not start: no apartment has a fitting design in use/);
});

test("a refusal (HTTP 400) is shown in the server's words, never read as an older server", () => {
  const f = failureOf(new ApiError("a fill of this project is running: wait until it ends", 400, {}));
  assert.equal(f.missing, false);
  assert.match(f.words, /a fill of this project is running/);
  assert.equal(failureOf(new ApiError("the subdivision S3 was not found in the project", 400, {})).missing, false, "words with 'not found' are a refusal");
  assert.equal(failureOf(new ApiError("no route POST /api/studio/fill_state", 404, {})).missing, true);
});

const RESULT: StructureRead = {
  run: "R1",
  current: true,
  inputs: { designs: { "F1-01": "J3-A" } },
  result: {
    format: "stc-structure-result@1",
    measures: { outline: null, filled: { max_util: 0.9 }, relooped: null, thinned: { max_util: 0.82, p99_util: 0.7, mean_util: 0.3, overloaded_px: 0, max_disp: 0.01, wall_m: 180 } },
    storeys: [],
    thinning: { tol: 0.05, pieces: 42, pieces_all: 105, removed_m: 93.75, interior_m: 276.25 },
  },
};

test("Structure with a run: the highest utilisation, the share that does not carry, never without the words on the proof", () => {
  const n = structureNumbers(RESULT.result);
  assert.equal(n.peak, 0.82);
  assert.ok(Math.abs(n.share! - 93.75 / 276.25) < 1e-12);
  const d: StepsData = { ...NOTHING, structureState: { run: "R1", state: "done" }, structure: RESULT };
  const html = renderToStaticMarkup(createElement(StepNumbers, props("structure", d, new Set(["F1-01"]))));
  assert.match(html, /<p class="sn-sp-nums"><span>highest <b>82\u202f%<\/b>/, "a result without its cells says no average, and not the 99 % value either");
  assert.equal(n.p99, 0.7);
  assert.doesNotMatch(html, /highest <b>82\u202f%<\/b>, /, "no place said when the result has no cells or walls");
  assert.match(html, /<b>34\u202f%<\/b> of the interior wall length does not carry \(93\.8 of 276\.3 m\)/);
  assert.ok(html.includes(NOT_A_PROOF));
  assert.ok(!html.includes(OUT_OF_DATE));
  noError(html);
  const stale = renderToStaticMarkup(createElement(StepNumbers, props("structure", { ...d, structure: { ...RESULT, current: false } }, new Set(["F1-01"]))));
  assert.ok(stale.includes(OUT_OF_DATE), "a run of other designs says it is out of date");
  assert.ok(stale.includes(NOT_A_PROOF));
});

test("progress as the worker writes it (plain words), a count said once and only when the sentence has none", () => {
  assert.equal(progressWords({ state: "running", stage: "load", done: 0, total: 1, message: "loading the structural model" }), "loading the structural model");
  assert.equal(progressWords({ state: "choosing", done: 3, total: 10, message: "choosing interiors: 3 of 10 apartments" }), "choosing interiors: 3 of 10 apartments");
  assert.equal(progressWords({ state: "choosing", done: 4, total: 12, message: "second pass: apartment 4 of 12, round 2 of 3" }), "second pass: apartment 4 of 12, round 2 of 3");
  assert.equal(progressWords({ state: "running", stage: "thin", done: 120, total: 310, message: "checking which walls can be left out" }), "checking which walls can be left out 120 of 310");
  assert.equal(progressWords({ state: "placing", done: 5, total: 10, message: "5 of 10 apartment layouts measured" }), "5 of 10 apartment layouts measured");
  assert.equal(progressWords({ state: "collecting", done: 0, total: 0, message: "" }), "collecting");
});

// a read of the four routes as the page holds it
const R = (fill: Partial<StepsData["fillState"]>, structure: Partial<StepsData["structureState"]>, fillRun: Partial<FillRun> = {}): StepsData => ({
  ...NOTHING,
  fillState: { ...NOTHING.fillState, ...fill },
  structureState: { ...NOTHING.structureState, ...structure },
  fill: { ...NOTHING.fill, ...fillRun },
});

test("a fill that starts and ends between two polls is not missed: the started run is waited for, its end reloads the designs once, the structure run it started is waited for", () => {
  const t0 = 1000;
  let w: Pending = { ...NO_PENDING, fill: "F2", since: t0 };
  const k = fillEnded(null, R({ run: "F1", state: "done" }, { run: "R1", state: "done" }));
  assert.equal(k.ended, false, "the first read reports nothing");
  const d1 = R({ run: "F2", state: "done" }, { run: "R1", state: "done" }, { run: "F2", structure: "R2" });
  const e1 = fillEnded(k.key, d1);
  assert.equal(e1.ended, true, "a new run that is done counts as ended, seen running or not");
  w = pendingAfter(d1, w, t0 + 2000);
  assert.deepEqual([w.fill, w.structure], [null, "R2"]);
  assert.equal(shouldPoll(d1, w), true, "polls on while it waits for R2");
  assert.equal(fillEnded(e1.key, d1).ended, false, "the same read again: not ended twice");
  const d2 = R({ run: "F2", state: "done" }, { run: "R2", state: "running", stage: "thin" }, { run: "F2", structure: "R2" });
  w = pendingAfter(d2, w, t0 + 4000);
  assert.equal(shouldPoll(d2, w), true);
  const d3 = R({ run: "F2", state: "done" }, { run: "R2", state: "done" }, { run: "F2", structure: "R2" });
  w = pendingAfter(d3, w, t0 + 6000);
  assert.deepEqual(w, NO_PENDING);
  assert.equal(shouldPoll(d3, w), false, "nothing left to wait for");
  assert.deepEqual(pendingAfter(R({ run: "F1", state: "done" }, {}), { ...NO_PENDING, fill: "F9", since: t0 }, t0 + PENDING_MS + 1), NO_PENDING, "a run the server never shows is not waited for forever");
});

test("out of date with the time it became so (stale_since), else the words without a time", () => {
  const at = new Date(2026, 10, 24, 14, 32, 5).toISOString();
  assert.equal(outOfDateWords(at), "out of date since 14:32: the interiors changed");
  assert.equal(outOfDateWords(null), OUT_OF_DATE);
  assert.equal(outOfDateWords("not a time"), OUT_OF_DATE);
  const d: StepsData = { ...NOTHING, structureState: { run: "R1", state: "done" }, structure: { ...RESULT, current: false, stale_since: at } };
  const html = renderToStaticMarkup(createElement(StepNumbers, props("structure", d, new Set(["F1-01"]))));
  assert.match(html, /out of date since 14:32: the interiors changed/);
});

// ── the polish after the first real run (H226) ──

test("rule lines failed most often: the titles the server sends, never the ids; the ids only when no title comes", () => {
  const inUse = new Set(APTS.slice(0, 23));
  const apt: FillApartment = { apartment: APTS[23], chosen: null, reason: "160 interiors of this shape, none complies", failing: [{ id: "furniture-min-score", title: "Furniture fits the rooms", count: 147 }, { id: "min-room-width", title: "Rooms at least 2.75 m wide", count: 120 }] };
  const run: FillRun = { run: "F1", apartments: [apt], failing: [{ id: "furniture-quality-threshold", title: "Furniture of good quality", count: 160 }, { id: "min-room-width", title: "Rooms at least 2.75 m wide", count: 120 }] };
  const s = fillSummary(run, APTS, inUse);
  assert.equal(s.failing, "Furniture of good quality (160), Rooms at least 2.75 m wide (120)");
  assert.doesNotMatch(s.failing!, /furniture-quality-threshold|min-room-width/);
  assert.match(s.groups[0].apartments[0].title, /failed most often: Furniture fits the rooms \(147\)/);
  assert.equal(fillSummary({ ...run, failing: [] }, APTS, inUse).failing, "Furniture fits the rooms (147), Rooms at least 2.75 m wide (120)", "summed over the apartments when the run's list is empty");
  assert.equal(fillSummary({ ...run, failing: [{ id: "R9", count: 4 }] }, APTS, inUse).failing, "R9 (4)", "an id alone when no title comes");
  assert.equal(fillSummary({ ...run, failing: { R1: 2 } }, APTS, inUse).failing, "R1 (2)", "an older answer's counts by id");
});

test("warnings are shown, the technical details behind a small disclosure, closed by default", () => {
  const inUse = new Set(APTS.slice(0, 23));
  const fill: FillRun = { run: "F1", warnings: ["Three walls were moved a little to fit the grid."], details: ["3 points off the 0.625 m grid, rounded to the nearest node: (9.375, -1)"], apartments: [{ apartment: APTS[23], chosen: null, reason: "no interior of this shape in the archive" }] };
  const html = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...NOTHING, fillState: { run: "F1", state: "done" }, fill }, inUse)));
  assert.match(html, /<p class="sn-sp-warning">Three walls were moved a little to fit the grid\.<\/p>/);
  assert.match(html, /<details class="sn-sp-details"><summary>details<\/summary><p>3 points off the 0\.625 m grid/);
  assert.doesNotMatch(html, /<details[^>]* open/, "closed by default");
  const none = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...NOTHING, fillState: { run: "F1", state: "done" }, fill: { ...fill, details: [] } }, inUse)));
  assert.doesNotMatch(none, /<details/);
});

const placeResult = (slab: ResultSlab[], walls: ResultWall[], storey = 2): StructureResult => ({ format: "stc-structure-result@1", storeys: [{ storey, slab, walls }] });
const W = (a: [number, number], b: [number, number], util: number | null, load_bearing = true): ResultWall => ({ a, b, kind: "interior", load_bearing, util });

test("the most used place is said only from what the result gives: next to a support, at the end of a wall, in the slab, in a wall; the floor counted from 1", () => {
  const support = placeResult([{ x: 0, y: 0, util: 2.5, excluded: false }, { x: 0.625, y: 0, util: 0.9, excluded: true }], [W([5, 5], [5, 5.625], 0.3)]);
  assert.deepEqual(peakPlace(support), { floor: 3, where: "next to a support", value: 2.5 });
  // a wall of two sides from (0.625, 0.625) up: its lower end is a corner of the cell
  const end = placeResult([{ x: 0, y: 0, util: 1.7, excluded: false }], [W([0.625, 0.625], [0.625, 1.25], 0.3), W([0.625, 1.25], [0.625, 1.875], 0.3)], 0);
  assert.deepEqual(peakPlace(end), { floor: 1, where: "at the end of a wall", value: 1.7 });
  const slab = placeResult([{ x: 5, y: 5, util: 1.2, excluded: false }], [W([0.625, 0.625], [0.625, 1.25], 0.3), W([0.625, 1.25], [0.625, 1.875], 0.3)], 1);
  assert.deepEqual(peakPlace(slab), { floor: 2, where: "in the slab", value: 1.2 });
  const wall = placeResult([{ x: 5, y: 5, util: 0.2, excluded: false }], [W([0, 0], [0, 0.625], 0.9), W([0, 0.625], [0, 1.25], 0.95), W([0, 1.25], [0, 1.875], 0.4)]);
  assert.deepEqual(peakPlace(wall), { floor: 3, where: "in a wall", value: 0.95 });
  assert.equal(peakPlace(placeResult([{ x: 0, y: 0, util: 9, excluded: true }], [W([0, 0], [0, 0.625], null, false)])), null, "nothing counted: nothing said");
  // the panel: first the load nearly everywhere, then the highest with its place, then the share that does not carry
  const d: StepsData = { ...NOTHING, structureState: { run: "R1", state: "done" }, structure: { ...RESULT, result: { ...RESULT.result!, storeys: support.storeys } } };
  const html = renderToStaticMarkup(createElement(StepNumbers, props("structure", d, new Set(["F1-01"]))));
  assert.match(html, /floors used <b>250\u202f%<\/b> on average, 0\.4 m² in 1 spot above the limit<\/span><span>highest <b>250 %<\/b>, next to a support, floor 3<\/span><span><b>34 %<\/b> of the interior wall length does not carry/);
  assert.ok(html.includes(NOT_A_PROOF));
});

test("H278: a fill's result line says what is true: nothing to fill when every apartment had an interior, else filled, empty and how many have one", async () => {
  const { fillWords } = await import("../src/studio/steps");
  assert.equal(fillWords({ run: "F2", filled: 0, empty: 0, apartments: [] }, 21), "all 21 apartments have an interior; nothing to fill");
  assert.equal(fillWords({ run: "F1", filled: 19, empty: 2 }, 21), "19 filled, 2 left empty; 19 of 21 apartments have an interior");
  assert.equal(fillWords({ run: "F3", filled: 3, empty: 0 }, 21), "3 filled; 21 of 21 apartments have an interior");
  assert.equal(fillWords({ run: "F1", apartments: [{ apartment: "a", chosen: "x" }, { apartment: "b", chosen: null }] }, 2), "1 filled, 1 left empty; 1 of 2 apartments have an interior");
  assert.ok(!/\b0 filled\b/.test(fillWords({ run: "F2", filled: 0, empty: 0 }, 21)));
});

test("R22: a step an edit made outdated runs again when pressed, with the outdated steps before it; it says so under its name", () => {
  assert.deepEqual(pressOf("structure", 3, "interiors", null, { structure: true }), { kind: "make", steps: ["structure"], arrive: "structure", again: true });
  assert.deepEqual(pressOf("structure", 3, "building", null, { interiors: true, structure: true }), { kind: "make", steps: ["interiors", "structure"], arrive: "structure", again: true });
  assert.deepEqual(pressOf("interiors", 3, "structure", null, {}), { kind: "go", step: "interiors" }, "not outdated: only gone to");
  assert.equal(stepStatus({ id: "interiors", state: "next", verb: "Fill" }, { lines: {}, stale: { interiors: true } }, null), "outdated: press to fill again");
});

test("H372: an apartment the fill placed is never listed as \"no interior chosen\", whatever the designs read say", () => {
  const fill: FillRun = { run: "F1", filled: 2, empty: 1, apartments: [
    { apartment: "F1-01", chosen: "a:id", reason: null },
    { apartment: "F1-02", chosen: "b:id", reason: null },
    { apartment: "F2-03", chosen: null, reason: "no interior of this shape in the archive" },
  ] };
  const apts = ["F1-01", "F1-02", "F2-03"];
  const right = fillSummary(fill, apts, new Set(["F1-01", "F1-02"]));
  assert.equal(right.words, "2 of 3 apartments filled");
  assert.deepEqual(right.groups.map((g) => [g.reason, g.count]), [["no interior of this shape in the archive", 1]]);
  // the designs read before the fill put its designs in use (the architect's 0 of 12): no "no interior chosen"
  const stale = fillSummary(fill, apts, new Set());
  assert.ok(!stale.groups.some((g) => g.reason === "no interior chosen"));
  assert.deepEqual(stale.groups.map((g) => [g.reason, g.count]), [["placed by the fill, its design not in use now", 2], ["no interior of this shape in the archive", 1]]);
});

test("the run's line about stretched layouts (H369): placed from them, not ready in time, the time limit; nothing when the run says nothing of them", () => {
  const fill: FillRun = {
    run: "F2",
    apartments: [
      { apartment: APTS[0], chosen: "c1", chosen_fit: "stretched", stretched: { ran: true, stopped: null, complying: 1 } },
      { apartment: APTS[1], chosen: "c2", chosen_fit: "stretched", stretched: { ran: true, stopped: "budget", complying: 1 } },
      { apartment: APTS[2], chosen: "c3", chosen_fit: "shape", stretched: { ran: false, why: "4 complying archive interiors" } },
      { apartment: APTS[3], chosen: "c4", chosen_fit: "outline", stretched: { ran: false, why: "the stretched list was not ready; filled from the archive only" } },
      { apartment: APTS[4], chosen: null, reason: "no interior of this shape in the archive", stretched: { ran: true, stopped: "budget", complying: 0 } },
    ],
  };
  assert.equal(stretchedWords(fill), "2 apartments placed from stretched layouts; stretched layouts not ready in time for 1 apartment: filled from the archive only; the time limit for stretched layouts was reached for 2 apartments.");
  assert.equal(stretchedWords({ run: "F1", apartments: [{ apartment: APTS[0], chosen: "x", chosen_fit: "shape", stretched: { ran: false, why: "the source is archive only" } }] }), null);
  assert.equal(stretchedWords({ run: "F1", apartments: [{ apartment: APTS[0], chosen: "x" }] }), null, "an older run without the stretched step");
  const inUse = new Set(APTS.slice(0, 4));
  assert.equal(fillSummary(fill, APTS, inUse).stretched, stretchedWords(fill));
  const html = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...NOTHING, fillState: { run: "F2", state: "done" }, fill }, inUse)));
  assert.match(html, /<p class="sn-sp-quiet sn-sp-stretched">2 apartments placed from stretched layouts; /);
  const running = renderToStaticMarkup(createElement(StepNumbers, props("interiors", { ...NOTHING, fillState: { run: "F3", state: "collecting" }, fill }, inUse)));
  assert.doesNotMatch(running, /sn-sp-stretched/, "not while a run is going");
});

test("the Run's wait for a fill ends when its answer is read, or when it failed (no answer comes then)", () => {
  // browser test on the served machine, 2026-12-10: a fill that failed left the Run on "the engine chooses the interiors"
  assert.equal(fillRunOver({ run: "F1", state: "placing" }, false, null, "F1"), false, "still placing");
  assert.equal(fillRunOver({ run: "F1", state: "done" }, false, { run: "F0" }, "F1"), false, "done, its answer not read yet");
  assert.equal(fillRunOver({ run: "F1", state: "done" }, true, { run: "F1" }, "F1"), false, "the page still waits for it");
  assert.equal(fillRunOver({ run: "F1", state: "done" }, false, { run: "F1" }, "F1"), true);
  assert.equal(fillRunOver({ run: "F1", state: "failed", error: "StructureError: no Python with torch" }, false, { run: "F0" }, "F1"), true, "failed: no answer comes");
  assert.equal(fillRunOver({ run: "F1", state: "failed" }, false, null, "F2"), false, "another run failed");
});

test("a run's ending stays with its project: opening another project clears it (the served machine, 2026-12-10)", () => {
  const run = readFileSync(new URL("../src/ui/useRun.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(run, /const clear = useCallback\(\(\) => \{\s*if \(going\.current\) return;\s*setOutcome\(null\);/);
  assert.match(app, /useEffect\(\(\) => \{ clearRun\(\); \}, \[projectKey, clearRun\]\);/);
});

test("a call the Run waits for fails in words when the server does not answer in time (v52)", async () => {
  assert.equal(await withLimit(Promise.resolve(7), 50, "x"), 7);
  await assert.rejects(withLimit(Promise.reject(new Error("refused")), 50, "x"), /refused/);
  const never = new Promise<number>(() => {});
  await assert.rejects(withLimit(never, 30, "the start of the fill"), /^Error: the server did not answer the start of the fill in 0 s; Run tries again$/);
  await assert.rejects(withLimit(never, 120000 / 4000, "y"), /in 0 s/);
  const late = new Promise<number>((ok) => setTimeout(() => ok(1), 10));
  assert.equal(await withLimit(late, 200, "z"), 1);
});
