// The one-button pipeline (T028, H341; src/studio/pipeline.ts): the settings' shape and defaults, the Floor mixer, the
// re-sort of the kept floor plans without generating, each out-of-date reason, the steps' states, the run order and
// "stop after", the button's words and the preview.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  APT_MIX_STEP, DEFAULT_PIPELINE, SCOPE_OF_PLACE, mixBorders, mixKey, mixMove, mixNearest, changeKind, changedSince, decidedBy, pipelineOf,
  againChoices, placeLine, placeWords, planRun, doneWords, elapsedWords, previewWords, programFit, rankFloor, reasonsOf, reorderOptions, runButton, sameApt, seamOf, floorFromKept, floorKindChanged, stepStates, timeOf, tookWords, willLine,
} from "../src/studio/pipeline";
import type { FloorRow, Mix, PipeFacts, Source } from "../src/studio/pipeline";

const M = (o: Record<string, number>): Mix => Object.entries(o).map(([id, share]) => ({ id, share }));
/** The four former Floor presets as mixes (the presets went in H364; the ranking's checks keep them as data). */
const SHAPE_FIRST = M({ furnishable: 30, shape: 50, structure: 20, program: 0 });
const STRUCTURE_FIRST = M({ furnishable: 20, shape: 20, structure: 60, program: 0 });
const FIT_FIRST = M({ furnishable: 40, shape: 20, structure: 10, program: 30 });

test("the settings: exactly the shape and the defaults (H364: each mixer a list of chosen criteria, the sources a list); an older answer reads as before; a bad answer falls back part by part", () => {
  assert.deepEqual(DEFAULT_PIPELINE, {
    floor: { mix: M({ furnishable: 60, shape: 25, structure: 15, program: 0 }), sameFloors: false },
    apartments: { mix: M({ shafts: 50, stability: 50 }), sources: ["archive", "stretched", "project"], place: "missing", generator: { tries: 5, collect: 1 } },
    walls: { tolerance: 5 },
  });
  assert.deepEqual(Object.keys(DEFAULT_PIPELINE.floor).sort(), ["mix", "sameFloors"], "Floor: the mix and Same plan on every floor (off), as the server's DEFAULTS");
  assert.deepEqual(Object.keys(DEFAULT_PIPELINE).sort(), ["apartments", "floor", "walls"]);
  assert.deepEqual(pipelineOf(null), DEFAULT_PIPELINE);
  const good = { floor: { mix: M({ facade: 40, furnishable: 30, circulation: 30 }), sameFloors: true }, apartments: { mix: M({ shafts: 30, stability: 30, furnish: 20, dark: 20 }), sources: ["archive", "project", "generated"], place: "unlocked", generator: { tries: 20, collect: 2 } }, walls: { tolerance: 12 } };
  assert.deepEqual(pipelineOf(good), good);
  // Same plan on every floor: an answer without it (an older file or server) reads as off, and so does a value that is not true or false
  assert.equal(pipelineOf({ floor: { mix: good.floor.mix } }).floor.sameFloors, false);
  for (const v of ["yes", 1, null, "true"]) assert.equal(pipelineOf({ floor: { mix: good.floor.mix, sameFloors: v } }).floor.sameFloors, false, String(v));
  assert.equal(pipelineOf({ floor: { sameFloors: true } }).floor.sameFloors, true, "without a mix too");
  assert.deepEqual(pipelineOf({ floor: { sameFloors: true } }).floor.mix, DEFAULT_PIPELINE.floor.mix);
  // an older answer: the four goals' shares, the shafts' share, the source switch
  const old = pipelineOf({ floor: { shares: { furnishable: 40, shape: 20, structure: 10, program: 30 } }, apartments: { shafts: 70, place: "unlocked", source: "archive" }, walls: { tolerance: 12 } });
  assert.deepEqual(old, { floor: { mix: FIT_FIRST, sameFloors: false }, apartments: { mix: M({ shafts: 70, stability: 30 }), sources: ["archive", "project"], place: "unlocked", generator: { tries: 5, collect: 1 } }, walls: { tolerance: 12 } });
  assert.deepEqual(pipelineOf({ apartments: { source: "stretched" } }).apartments.sources, ["archive", "stretched", "project"]);
  // shares not summing to 100, a place it does not know, a tolerance above 20: each part at its default
  const bad = pipelineOf({ floor: { shares: { furnishable: 50, shape: 20, structure: 10, program: 10 } }, apartments: { shafts: 30, place: "all" }, walls: { tolerance: 25 } });
  assert.deepEqual(bad.floor, DEFAULT_PIPELINE.floor);
  assert.deepEqual(bad.apartments.mix, M({ shafts: 30, stability: 70 }));
  assert.equal(bad.apartments.place, "missing");
  assert.equal(bad.walls.tolerance, 5);
  // a mix with a criterion of the other step, not built yet, twice, six of them, or not summing to 100: the default
  for (const mix of [M({ shafts: 100 }), M({ furnishable: 50, shape: 45 }), [{ id: "shape", share: 50 }, { id: "shape", share: 50 }]]) assert.deepEqual(pipelineOf({ floor: { mix } }).floor, DEFAULT_PIPELINE.floor);
  for (const mix of [M({ north: 100 }), M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 10, vent: 10 })]) assert.deepEqual(pipelineOf({ apartments: { mix } }).apartments.mix, DEFAULT_PIPELINE.apartments.mix);
  assert.deepEqual(pipelineOf({ apartments: { sources: [] } }).apartments.sources, DEFAULT_PIPELINE.apartments.sources, "no source: the default");
  // G3: the layout generator is a source of its own, off by default; its numbers out of range fall back one by one
  assert.ok(!DEFAULT_PIPELINE.apartments.sources.includes("generated"));
  assert.deepEqual(pipelineOf({ apartments: { generator: { tries: 0, collect: 3 } } }).apartments.generator, { tries: 5, collect: 3 });
  assert.deepEqual(pipelineOf({ apartments: { generator: { tries: 51, collect: 11 } } }).apartments.generator, { tries: 5, collect: 1 });
  const on = { ...DEFAULT_PIPELINE.apartments, sources: ["archive", "generated"] as Source[] };
  assert.equal(sameApt(on, { ...on, generator: { tries: 6, collect: 1 } }), false, "its numbers count while it is a source");
  assert.equal(sameApt(DEFAULT_PIPELINE.apartments, { ...DEFAULT_PIPELINE.apartments, generator: { tries: 6, collect: 1 } }), true, "and not while it is off");
  assert.deepEqual(SCOPE_OF_PLACE, { missing: "empty", unlocked: "unlocked" });
});

test("the Floor mixer: three borders over four criteria, held between their neighbours; arrows by 1, Shift by 5; ties pick by direction", () => {
  const s = DEFAULT_PIPELINE.floor.mix.map((x) => x.share);
  assert.deepEqual(mixBorders(s), [60, 85, 100]);
  assert.deepEqual(mixMove(s, 0, 50), [50, 35, 15, 0]);
  assert.deepEqual(mixMove(s, 0, 95), [85, 0, 15, 0], "held at the next border");
  assert.deepEqual(mixMove(s, 2, 70), [60, 25, 0, 15], "held at the previous border");
  assert.deepEqual(mixKey(s, 2, "ArrowLeft", false), [60, 25, 14, 1]);
  assert.deepEqual(mixKey(s, 1, "ArrowLeft", true), [60, 20, 20, 0]);
  assert.equal(mixKey(s, 1, "a", false), null);
  for (const x of [mixMove(s, 1, 3), mixKey(s, 0, "ArrowRight", true)!]) assert.equal(x.reduce((a, b) => a + b, 0), 100);
  // borders 85 and 100 apart: the nearest; 100 and 100 on top of each other (program 0, structure 0): by the drag's direction
  assert.equal(mixNearest(s, 80, 0), 1);
  const top = [60, 40, 0, 0];
  assert.equal(mixNearest(top, 99, 0), null);
  assert.equal(mixNearest(top, 99, -1), 1);
  assert.equal(mixNearest(top, 99, 1), 2);
});

const ROWS: FloorRow[] = [
  { key: "A", furnishable: 0.115, shape: 0.78, structure: 0.69, her: 100, order: 0 },
  { key: "B", furnishable: 0.231, shape: 0.7, structure: 0.62, her: 180, order: 1 },
  { key: "C", furnishable: 0.077, shape: 0.86, structure: 0.72, her: 160, order: 2 },
  { key: "D", furnishable: 0.154, shape: 0.74, structure: 0.83, her: 220, order: 3 },
];

test("Floor re-sorts the kept floor plans by the shares, without generating: program fit min-max over the options, points 0 to 100, the influence of each goal and the line 'decided by'", () => {
  const fit = programFit(ROWS);
  assert.equal(fit.get("A"), 1);
  assert.equal(fit.get("D"), 0);
  assert.ok(Math.abs(fit.get("B")! - 1 / 3) < 1e-9);
  const today = rankFloor(ROWS, DEFAULT_PIPELINE.floor.mix);
  assert.deepEqual(today.order, ["B", "D", "C", "A"]);
  const b = today.points.get("B")!;
  assert.ok(Math.abs(b.total! - (60 * 0.231 + 25 * 0.7 + 15 * 0.62)) < 1e-9, "the shares sum to 100: points are the shares times the scores");
  assert.ok(Math.abs(b.parts.furnishable! - 13.86) < 1e-9);
  assert.equal(b.parts.program, 0);
  const d = decidedBy(today.points, today.order);
  assert.equal(d?.goal, "furnishable");
  assert.match(d!.words, /^decided by Furnishable \(\+4\.6 points over D\)$/);
  // a small lead keeps its size: "+0.04", "+<0.01", never "+0.0"
  const pts = (st: number) => { const parts = { furnishable: 30, shape: 12, structure: 8 + st, program: 0 }; return { key: "", total: 50 + st, parts, scores: parts }; };
  assert.match(decidedBy(new Map([["A", pts(0.04)], ["B", pts(0)]]), ["A", "B"])!.words, /\(\+0\.04 points over B\)$/);
  assert.match(decidedBy(new Map([["A", pts(0.001)], ["B", pts(0)]]), ["A", "B"])!.words, /\(\+<0\.01 points over B\)$/);
  // Shape first and Structure first and Fit first change the first
  assert.equal(rankFloor(ROWS, SHAPE_FIRST).order[0], "C");
  assert.equal(rankFloor(ROWS, STRUCTURE_FIRST).order[0], "D");
  assert.equal(rankFloor(ROWS, FIT_FIRST).order[0], "A");
  // a missing structure score: the shares of the scores there are count as the whole
  const pend = rankFloor([{ ...ROWS[0], structure: null }], DEFAULT_PIPELINE.floor.mix).points.get("A")!;
  assert.ok(Math.abs(pend.total! - ((60 * 0.115 + 25 * 0.78) * 100) / 85) < 1e-9);
  // the options' list re-sorted, the option shown kept on screen
  const opts = ROWS.map((r) => ({ key: r.key }));
  const re = reorderOptions(opts, ROWS, STRUCTURE_FIRST, "A");
  assert.deepEqual(re.options.map((o) => o.key), rankFloor(ROWS, STRUCTURE_FIRST).order);
  assert.equal(re.options[re.index].key, "A");
});

test("Floor's chosen criteria (H364, IN132): the outline criteria weigh by the mix, lean circulation scaled over the options; at 100 a criterion picks its best; IN111's order stays first", () => {
  const rows: FloorRow[] = ROWS.map((r, i) => ({ ...r, facade: [0.6, 0.9, 0.7, 0.8][i], two_sided: [0.5, 0.25, 1, 0.75][i], circulation: [0.2, 0.25, 0.18, 0.3][i] }));
  assert.equal(rankFloor(rows, M({ facade: 100 })).order[0], "B", "facade 0.9 is the best");
  assert.equal(rankFloor(rows, M({ two_sided: 100 })).order[0], "C", "every apartment two-sided");
  assert.equal(rankFloor(rows, M({ circulation: 100 })).order[0], "C", "the leanest (0.18)");
  const lean = rankFloor(rows, M({ circulation: 100 })).points;
  assert.equal(lean.get("C")!.scores.circulation, 1);
  assert.equal(lean.get("D")!.scores.circulation, 0);
  const mixed = rankFloor(rows, M({ furnishable: 50, facade: 50 })).points.get("B")!;
  assert.ok(Math.abs(mixed.total! - (50 * 0.231 + 50 * 0.9)) < 1e-9);
  assert.deepEqual(Object.keys(mixed.parts), ["furnishable", "facade"], "only the chosen criteria give points");
  // a floor plan cutting a locked apartment, then one with an impossible apartment, last whatever their points (IN111)
  const cut = rankFloor(rows.map((r) => (r.key === "C" ? { ...r, cut: true } : r.key === "B" ? { ...r, impossible: true } : r)), M({ two_sided: 100 })).order;
  assert.deepEqual(cut.slice(-2), ["B", "C"]);
  // the regulation flow: fewer apartments outside their type's area range first, whatever the points; inside IN111's
  // groups; rows without the count (a project that does not limit the living area) are ranked as before
  const plain = rankFloor(rows, M({ two_sided: 100 })).order;
  assert.equal(plain[0], "C");
  const sized = rankFloor(rows.map((r) => ({ ...r, outside: r.key === "C" ? 3 : r.key === "A" ? 1 : 2 })), M({ two_sided: 100 })).order;
  assert.equal(sized[0], "A", "one apartment outside its range beats two and three");
  assert.equal(sized[sized.length - 1], "C");
  assert.deepEqual(rankFloor(rows.map((r) => ({ ...r, outside: 2 })), M({ two_sided: 100 })).order, plain, "the same count everywhere: the order by points");
  assert.equal(rankFloor(rows.map((r) => ({ ...r, outside: r.key === "A" ? 0 : 5, impossible: r.key === "A" })), M({ two_sided: 100 })).order.slice(-1)[0], "A", "an impossible apartment still ranks the floor plan last");
  assert.match(decidedBy(rankFloor(rows, M({ facade: 60, two_sided: 40 })).points, rankFloor(rows, M({ facade: 60, two_sided: 40 })).order)!.words, /^decided by (Facade per apartment|Two-sided apartments) /);
});

const base = (over: Partial<PipeFacts> = {}): PipeFacts => ({
  subdivision: "S5", needs: null, buildingChange: null, floorByRun: true, firstNow: "k5", inUseKey: "k5", kept: 125,
  apartments: 13, withDesign: 13, filled: true, outlinesMoved: false, takenOut: [], locked: [], empty: [],
  structureRun: true, structureCurrent: true, interiorsChanged: [], supportsChanged: false,
  criteria: { key: "c1", comply: 1711, total: 1711 },
  settings: JSON.parse(JSON.stringify(DEFAULT_PIPELINE)),
  made: {
    floor: { subdivision: "S5", shares: { furnishable: 60, shape: 25, structure: 15, program: 0 }, criteria: "c1", by: "run" },
    apartments: { subdivision: "S5", run: "F1", scope: "empty", criteria: "c1", settings: { ...DEFAULT_PIPELINE.apartments }, by: "run" },
    walls: { subdivision: "S5", run: "R1", tolerance: 5, by: "run" },
  },
  ...over,
});

test("each out-of-date reason, on the step it belongs to", () => {
  assert.deepEqual(reasonsOf(base()), { floor: [], apartments: [], walls: [] });
  // Floor: the building, the mix
  assert.deepEqual(reasonsOf(base({ buildingChange: { kind: "building", version: "B2" } })).floor, ["the building changed (B2)"]);
  assert.deepEqual(reasonsOf(base({ buildingChange: { kind: "mix", version: "B2" } })).floor, ["the brief's mix changed"]);
  // Floor's settings: only while the floor plan in use is the automatic first one and another now comes first
  const moved = (o: Partial<PipeFacts>) => base({ ...o, settings: { ...DEFAULT_PIPELINE, floor: { ...DEFAULT_PIPELINE.floor, mix: STRUCTURE_FIRST } } });
  assert.deepEqual(reasonsOf(moved({ firstNow: "k9" })).floor, ["its settings changed"]);
  assert.deepEqual(reasonsOf(moved({ firstNow: "k5" })).floor, [], "the same floor plan still comes first");
  assert.deepEqual(reasonsOf(moved({ firstNow: "k9", floorByRun: false })).floor, [], "a floor plan you chose stays yours");
  assert.deepEqual(reasonsOf(moved({ kept: 0, firstNow: null })).floor, ["its settings changed"], "no options kept: the shares alone");
  // only the shares moved and the floor plans are kept: a Run takes the first of them without generating, in seconds
  const quick = moved({ firstNow: "k9" });
  assert.equal(floorFromKept(quick), true);
  assert.equal(floorFromKept(moved({ kept: 0, firstNow: null })), false, "nothing kept: Floor generates");
  assert.equal(willLine("floor", ["floor"], quick), `will take the first of ${quick.kept} kept`);
  assert.equal(timeOf(["floor"], true), "about 2 to 8 s");
  assert.match(runButton(stepStates(quick, {}, null, null), "end", null, null, null, null, true).sub, /^Floor, Apartments, Walls · about 25 to 80 s$/);
  // Same plan on every floor switched since the Run that took the floor plan: always a reason (it changes the floor plans
  // themselves), whatever comes first among the kept; the stamp without the value reads as off
  const same = (on: boolean, o: Partial<PipeFacts> = {}) => base({ ...o, settings: { ...DEFAULT_PIPELINE, floor: { ...DEFAULT_PIPELINE.floor, sameFloors: on } } });
  assert.deepEqual(reasonsOf(same(true)).floor, ["its settings changed"], "the same floor plan still first among the kept: out of date all the same");
  assert.deepEqual(reasonsOf(same(true, { kept: 0, firstNow: null })).floor, ["its settings changed"]);
  assert.equal(floorKindChanged(same(true)), true);
  assert.equal(floorFromKept(same(true)), false, "never the first of the kept: they are of the other kind, Floor generates");
  assert.equal(willLine("floor", ["floor"], same(true)), "will generate and take the best");
  assert.equal(stepStates(same(true), {}, null, null)[0].state, "stale");
  assert.equal(stepStates(same(true), {}, null, null)[0].line, "out of date: its settings changed");
  assert.deepEqual(reasonsOf(same(true, { floorByRun: false })).floor, [], "a floor plan you chose stays yours");
  assert.deepEqual(reasonsOf(same(false)).floor, [], "off and stamped without it: the same");
  const stamped = (made: boolean, on: boolean) => {
    const f = same(on);
    f.made.floor = { ...f.made.floor!, sameFloors: made };
    return f;
  };
  assert.deepEqual(reasonsOf(stamped(true, true)).floor, [], "made with it and still on");
  assert.deepEqual(reasonsOf(stamped(true, false)).floor, ["its settings changed"], "made with it, switched off");
  assert.deepEqual(reasonsOf(stamped(false, true)).floor, ["its settings changed"]);
  assert.deepEqual(reasonsOf(stamped(false, false)).floor, []);
  // with the mix moved too: one reason, not two; and still no take from the kept
  const both = base({ firstNow: "k9", settings: { ...DEFAULT_PIPELINE, floor: { mix: STRUCTURE_FIRST, sameFloors: true } } });
  assert.deepEqual(reasonsOf(both).floor, ["its settings changed"]);
  assert.equal(floorFromKept(both), false);
  // the stamp of another floor plan says nothing of the one in use
  const other = same(true);
  other.made.floor = { ...other.made.floor!, subdivision: "S4" };
  assert.deepEqual(reasonsOf(other).floor, []);
  // the criteria (IN108): Floor and Apartments with the count
  const crit = reasonsOf(base({ criteria: { key: "c2", comply: 1249, total: 1711 } }));
  assert.deepEqual(crit.floor, ["the criteria changed (1,249 of 1,711 archive interiors comply)"]);
  assert.deepEqual(crit.apartments, ["the criteria changed (1,249 of 1,711 archive interiors comply)"]);
  assert.deepEqual(crit.walls, []);
  // Apartments: another floor plan, the outlines, taken out, its settings
  assert.deepEqual(reasonsOf(base({ subdivision: "S6", withDesign: 0, filled: false, structureRun: false, structureCurrent: false })).apartments, ["another floor plan"]);
  assert.deepEqual(reasonsOf(base({ outlinesMoved: true })).apartments, ["the outlines moved"]);
  assert.deepEqual(reasonsOf(base({ takenOut: ["F1-05", "F1-06", "F1-07"], withDesign: 10 })).apartments, ["3 missing"]);
  assert.deepEqual(reasonsOf(base({ settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, place: "unlocked" } } })).apartments, ["its settings changed"]);
  assert.deepEqual(reasonsOf(base({ settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, mix: M({ shafts: 30, stability: 70 }) } } })).apartments, ["its settings changed"]);
  // H364: another criterion or a source unticked is a change; an older stamp (shafts, source) of the same settings is none
  assert.deepEqual(reasonsOf(base({ settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, mix: M({ shafts: 50, dark: 50 }) } } })).apartments, ["its settings changed"]);
  assert.deepEqual(reasonsOf(base({ settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, sources: ["archive"] } } })).apartments, ["its settings changed"]);
  const oldStamp = base();
  oldStamp.made.apartments = { ...oldStamp.made.apartments!, settings: { shafts: 50, place: "missing", source: "stretched" } };
  assert.deepEqual(reasonsOf(oldStamp).apartments, []);
  // Floor's mix written by a Run (H364) compares the same way as the older shares
  const newStamp = base({ settings: { ...DEFAULT_PIPELINE, floor: { ...DEFAULT_PIPELINE.floor, mix: STRUCTURE_FIRST } }, firstNow: "k9" });
  newStamp.made.floor = { subdivision: "S5", mix: STRUCTURE_FIRST, criteria: "c1", by: "run" };
  assert.deepEqual(reasonsOf(newStamp).floor, []);
  // Walls: the interiors, the tolerance, the supports, another floor plan
  assert.deepEqual(reasonsOf(base({ structureCurrent: false, interiorsChanged: ["F1-03"] })).walls, ["F1-03 changed"]);
  assert.deepEqual(reasonsOf(base({ structureCurrent: false, interiorsChanged: ["F1-02", "F1-03", "F2-01"] })).walls, ["3 interiors changed"]);
  assert.deepEqual(reasonsOf(base({ settings: { ...DEFAULT_PIPELINE, walls: { tolerance: 10 } } })).walls, ["its tolerance changed"]);
  assert.deepEqual(reasonsOf(base({ subdivision: "S7", structureRun: false, structureCurrent: false, supportsChanged: true })).walls, ["the supports changed"]);
  assert.deepEqual(reasonsOf(base({ subdivision: "S6", withDesign: 0, filled: false, structureRun: false, structureCurrent: false })).walls, ["another floor plan"]);
});

test("each state of a step: not made, done, done with gaps, out of date, needs, running with its stage, waiting, stopped, failed, busy; the lock count", () => {
  const fresh = base({ subdivision: null, withDesign: 0, filled: false, structureRun: false, structureCurrent: false, made: {} });
  assert.deepEqual(stepStates(fresh, {}, null, null).map((s) => s.state), ["none", "none", "none"]);
  assert.equal(stepStates({ ...fresh, needs: "needs the supports" }, {}, null, null)[0].state, "needs");
  const done = stepStates(base(), { floor: "S5 · first of 125", apartments: "13 of 13 placed", walls: "18 of 52 pieces out" }, null, null);
  assert.deepEqual(done.map((s) => [s.state, s.line]), [["done", "S5 · first of 125"], ["done", "13 of 13 placed"], ["done", "18 of 52 pieces out"]]);
  const gaps = stepStates(base({ withDesign: 10, empty: ["F1-01", "F1-02", "F1-03"] }), {}, null, null)[1];
  assert.equal(gaps.state, "gaps");
  assert.equal(gaps.line, "10 of 13 placed · 3 apartments without an archive interior");
  // 2026-12-20: with interiors in use that do not comply (the nearest one, placed where none complies), the line counts them
  assert.equal(stepStates(base({ withDesign: 10, notComplying: 2, empty: ["F1-01", "F1-02", "F1-03"] }), {}, null, null)[1].line, "10 of 13 placed, 2 do not comply · 3 empty");
  const stale = stepStates(base({ structureCurrent: false, interiorsChanged: ["F1-03"] }), {}, null, null)[2];
  assert.deepEqual([stale.state, stale.line], ["stale", "out of date: F1-03 changed"]);
  const run = stepStates(base(), {}, { plan: ["apartments", "walls"], at: 0, words: "choosing interiors: 6 of 13", fraction: 0.46 }, null);
  assert.deepEqual(run.map((s) => s.state), ["done", "run", "wait"]);
  assert.equal(run[1].line, "choosing interiors: 6 of 13");
  assert.equal(run[1].fraction, 0.46);
  assert.equal(run[2].line, "waits for Apartments");
  const stopped = stepStates(base(), {}, null, { step: "apartments", kind: "stopped", words: "6 of 13 placed" })[1];
  assert.deepEqual([stopped.state, stopped.line], ["stopped", "stopped: 6 of 13 placed; Run goes on"]);
  const failed = stepStates(base(), {}, null, { step: "walls", kind: "failed", words: "the structure engine stopped" })[2];
  assert.deepEqual([failed.state, failed.line], ["failed", "failed: the structure engine stopped; Run tries again"]);
  const busy = stepStates(base({ busy: { apartments: "2 being redesigned" } }), {}, null, null)[1];
  assert.deepEqual([busy.state, busy.line], ["busy", "2 being redesigned"]);
  assert.equal(stepStates(base({ locked: ["F1-01", "F1-03"] }), {}, null, null)[1].locks, 2);
});

test("the run order: from the first step not made or out of date to the end; stop after Floor or after Apartments for the next press", () => {
  const all = stepStates(base({ subdivision: null, withDesign: 0, filled: false, structureRun: false, structureCurrent: false, made: {} }), {}, null, null);
  assert.deepEqual(planRun(all), ["floor", "apartments", "walls"]);
  assert.deepEqual(planRun(all, "floor"), ["floor"]);
  assert.deepEqual(planRun(all, "apartments"), ["floor", "apartments"]);
  const s4 = stepStates(base({ subdivision: "S6", withDesign: 0, filled: false, structureRun: false, structureCurrent: false, floorByRun: false }), {}, null, null);
  assert.deepEqual(planRun(s4), ["apartments", "walls"], "scenario 4: Floor does not run, your choice stands");
  const s5 = stepStates(base({ structureCurrent: false, interiorsChanged: ["F1-03"] }), {}, null, null);
  assert.deepEqual(planRun(s5), ["walls"], "scenario 5: Walls only");
  assert.deepEqual(planRun(s5, "floor"), ["walls"], "a stop before the first step to run does not cut it");
  const s8 = stepStates(base({ takenOut: ["F1-05", "F1-06", "F1-07"], withDesign: 10, structureCurrent: false, interiorsChanged: ["F1-05", "F1-06", "F1-07"] }), {}, null, null);
  assert.deepEqual(planRun(s8), ["apartments", "walls"], "scenario 8");
  assert.deepEqual(planRun(s8, "apartments"), ["apartments"]);
  assert.deepEqual(planRun(stepStates(base(), {}, null, null)), [], "up to date");
  // a failure: Retry runs the step that failed and those after it
  assert.deepEqual(planRun(stepStates(base(), {}, null, { step: "walls", kind: "failed", words: "x" })), ["walls"]);
});

test("Run again from: a current step runs again with the steps after it, only when it and the steps before it are made", () => {
  const up = stepStates(base(), {}, null, null);
  assert.deepEqual(againChoices(up), ["floor", "apartments", "walls"]);
  assert.deepEqual(planRun(up, "end", "floor"), ["floor", "apartments", "walls"]);
  assert.deepEqual(planRun(up, "end", "apartments"), ["apartments", "walls"]);
  assert.deepEqual(planRun(up, "floor", "walls"), ["walls"], "where to stop does not apply");
  const b = runButton(up, "end", null, null, null, null, false, "apartments");
  assert.deepEqual([b.kind, b.label], ["lit", "Run again from Apartments"]);
  assert.match(b.sub, /^Apartments, Walls · about /);
  assert.equal(runButton(up, "end", null, null).kind, "idle", "not armed: up to date as before");
  // Walls out of date: Floor and Apartments can run again, Walls is due anyway; from Walls is no choice
  const f5 = base({ structureCurrent: false, interiorsChanged: ["F1-05"] });
  const s5 = stepStates(f5, {}, null, null);
  assert.deepEqual(planRun(s5), ["walls"]);
  assert.deepEqual(againChoices(s5), ["floor", "apartments"]);
  assert.deepEqual(planRun(s5, "end", "floor"), ["floor", "apartments", "walls"]);
  assert.deepEqual(planRun(s5, "end", "walls"), ["walls"], "a step that is due is no run again");
  assert.equal(runButton(s5, "end", null, null, null, null, false, "walls").label, "Run 1 step");
});

test("the button and the preview: Up to date, Run n steps with the time, blocked with the reason, Stop while running, Retry; the preview names the apartments", () => {
  const up = runButton(stepStates(base(), {}, null, null), "end", null, null);
  assert.equal(up.kind, "idle");
  assert.equal(up.label, "Up to date");
  const f8 = base({ takenOut: ["F1-05", "F1-06", "F1-07"], withDesign: 10, structureCurrent: false, interiorsChanged: ["F1-05"] });
  const st8 = stepStates(f8, {}, null, null);
  const b8 = runButton(st8, "end", null, null);
  assert.deepEqual([b8.kind, b8.label, b8.sub], ["lit", "Run 2 steps", "Apartments, Walls · about 25 to 70 s"]);
  assert.equal(previewWords(planRun(st8), f8, "S5"), "Will run: Apartments (3 of 13 apartments: F1-05, F1-06, F1-07), then Walls. Floor stays (S5). About 25 to 70 s.");
  assert.equal(willLine("apartments", planRun(st8), f8), "will place the 3 missing apartments");
  assert.equal(willLine("walls", planRun(st8), f8), "will run on the interiors then in use");
  assert.equal(willLine("floor", planRun(st8), f8), null);
  // unlocked: the missing and every unlocked one, around the locked
  const f9 = { ...f8, locked: ["F1-01", "F1-03"], settings: { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, place: "unlocked" as const } } };
  assert.equal(placeWords(f9).detail, "up to 11 of 13 apartments, 2 locked ones kept");
  const blocked = runButton(stepStates(base({ subdivision: null, withDesign: 0, filled: false, structureRun: false, structureCurrent: false, made: {}, needs: "needs the supports" }), {}, null, null), "end", null, null);
  assert.deepEqual([blocked.kind, blocked.sub], ["blocked", "the building needs the supports"]);
  // IN144: supports taken away after the floor plan was made still hold every run back (Run opens the brief)
  const madeNeeds = stepStates(base({ needs: "needs the supports" }), {}, null, null);
  assert.deepEqual([madeNeeds[0].state, madeNeeds[0].line], ["needs", "needs the supports"]);
  const blockedMade = runButton(stepStates(base({ needs: "needs the supports" }), {}, null, null), "end", null, null);
  assert.equal(blockedMade.kind, "blocked");
  // D3 round 1: the run block says which step of how many and how long the run has gone; the step's own words stand on
  // the running step; its progress line is the whole run's
  const running = runButton(st8, "end", { plan: ["floor", "apartments", "walls"], at: 0, words: "placing", fraction: 0.38 }, null);
  assert.deepEqual([running.kind, running.label, running.sub], ["running", "Stop", "Floor, step 1 of 3"]);
  const running2 = runButton(st8, "end", { plan: ["apartments", "walls"], at: 0, words: "Layout generator: 8 apartments, try 2 of 5 · 40 s", fraction: 0.4, ms: 40400 }, null);
  assert.deepEqual([running2.label, running2.sub], ["Stop", "Apartments, step 1 of 2 · 40 s"]);
  assert.ok(running2.kind === "running" && Math.abs((running2.overall ?? 0) - 0.2) < 1e-9, "the whole run's progress: step 1 of 2 at 40 %");
  const running3 = runButton(st8, "end", { plan: ["apartments", "walls"], at: 1, words: null, fraction: null, ms: 125000 }, null);
  assert.equal(running3.sub, "Walls, step 2 of 2 · 2 min 05 s");
  const retry = runButton(stepStates(base(), {}, null, { step: "walls", kind: "failed", words: "the structure engine stopped" }), "end", null, { step: "walls", kind: "failed", words: "the structure engine stopped" });
  assert.deepEqual([retry.kind, retry.label], ["failed", "Retry Walls"]);
  assert.equal(timeOf(["floor", "apartments", "walls"]), "about 1 to 2.5 minutes");
  assert.equal(timeOf(["walls"]), "about 2 to 7 s");
  // Done for about four seconds after a run (the page passes the run's time only then), then Up to date again
  const done = runButton(stepStates(base(), {}, null, null), "end", null, null, "14:02", { ms: 112000, words: "18 of 52 pieces out" });
  assert.deepEqual([done.kind, done.label, done.sub], ["done", "Done in 1 min 52 s", "18 of 52 pieces out"]);
  // D3 round 1: after a Floor run the number of options goes into the title, the floor plan in use under it
  const doneFloor = runButton(stepStates(base(), {}, null, null), "end", null, null, null, { ms: 28000, words: "42 options; S2 (G4-2) in use, the first of 42 floor plans" });
  assert.deepEqual([doneFloor.label, doneFloor.sub], ["Done in 28 s · 42 options", "S2 (G4-2) in use, the first of 42 floor plans"]);
  const doneApt = runButton(stepStates(base(), {}, null, null), "end", null, null, null, { ms: 159000, words: "8 filled; 15 of 15 apartments have an interior" });
  assert.deepEqual([doneApt.label, doneApt.sub], ["Done in 2 min 39 s", "8 filled; 15 of 15 apartments have an interior"]);
  assert.deepEqual(doneWords(5000, ""), { label: "Done in 5 s", sub: "every step is current" });
  assert.deepEqual([elapsedWords(40400), elapsedWords(65000), elapsedWords(0)], ["40 s", "1 min 05 s", "0 s"]);
  assert.equal(runButton(stepStates(base(), {}, null, null), "end", null, null, "14:02", null).kind, "idle");
  assert.equal(runButton(st8, "end", null, null, null, { ms: 5000, words: "x" }).kind, "lit", "a step still to run wins over Done");
  assert.deepEqual([tookWords(4600), tookWords(60000), tookWords(300)], ["5 s", "1 min", "1 s"]);
  // while the answers of the floor plan in use are read, nothing is offered (a press could fill apartments that have interiors)
  const rd = stepStates(base({ reading: true, withDesign: 0, filled: false, structureRun: false, structureCurrent: false }), {}, null, null);
  assert.deepEqual(rd.map((x) => x.state), ["done", "busy", "busy"]);
  assert.deepEqual(planRun(rd), []);
  assert.equal(runButton(rd, "end", null, null).kind, "reading");
});

test("the seams: H342's taken-out and locked apartments read from the designs answer; the interiors changed since a structure run; the building's change is the mix or the building", () => {
  assert.deepEqual(seamOf({ a: { taken_out: true }, b: { locked: "hand" }, c: { locked: true, taken_out: true }, d: {} }, ["a", "b", "c", "d"]), { takenOut: ["a", "c"], locked: ["b", "c"] });
  assert.deepEqual(seamOf({}, ["a"]), { takenOut: [], locked: [] });
  assert.deepEqual(changedSince({ a: "J1", b: "J2" }, { a: "J1", b: "J3", c: "J4" }), ["b", "c"]);
  const b0 = { shapes: [], supportPoints: [], types: [{ id: "t1" }], program: { a: 1 }, diversifyFloors: false } as never;
  assert.equal(changeKind(b0, { ...(b0 as object), types: [{ id: "t2" }] } as never), "mix");
  assert.equal(changeKind(b0, { ...(b0 as object), shapes: [{ id: "s" }] } as never), "building");
  assert.equal(changeKind(b0, b0), null);
});

test("apartments without an interior on a floor plan no fill has run on are missing: the run places them", () => {
  const f = base({ filled: false, withDesign: 9, unplaced: ["F1-01", "F1-02", "F1-03", "F1-04"], made: { ...base().made, apartments: null } });
  assert.deepEqual(reasonsOf(f).apartments, ["4 missing"]);
  assert.equal(placeWords(f).detail, "4 of 13 apartments: F1-01, F1-02, F1-03, F1-04");
  // after a fill the same apartments are gaps, not out of date
  assert.deepEqual(reasonsOf(base({ withDesign: 9, empty: ["F1-01", "F1-02", "F1-03", "F1-04"] })).apartments, []);
});

// ── the bar and the cards drawn (ui/PipelineBar.tsx, ui/StepCard.tsx) ──
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PipelineBar, RUN_STATE } from "../src/ui/PipelineBar";
import { StepCard } from "../src/ui/StepCard";

const brief = { ready: true, missing: 0, changed: null, line: "ready", title: "", onClick: () => {} };

test("the bar (D3 round 1: in clay, the Run block at the end of the steps): three steps that open their card (never run), no links, their status in full, one Run button with its words and the arrow; Stop while running", () => {
  const f = base({ takenOut: ["F1-05", "F1-06", "F1-07"], withDesign: 10, structureCurrent: false, interiorsChanged: ["F1-05"] });
  const steps = stepStates(f, { floor: "S5 · first of 125" }, null, null);
  const props = { brief, steps, will: {}, preview: "", button: runButton(steps, "end", null, null), stopAfter: "end" as const, onStopAfter: () => {}, onRun: () => {}, onStop: () => {}, open: null, onOpen: () => {} };
  const html = renderToStaticMarkup(createElement(PipelineBar, props));
  assert.equal((html.match(/class="sn-pst sb-step /g) ?? []).length, 3);
  assert.match(html, /^<div class="sn-pipe-wrap"><div class="sb-bar">/);
  assert.match(html, /aria-expanded="false"[^>]*title="Floor: S5 · first of 125\. Click: its settings \(a click never runs\)"/);
  assert.match(html, /k-stale[^"]*"[^>]*title="Apartments: out of date: 3 missing/);
  // the status in full: no step line is cut (no ellipsis), an out-of-date line carries the ink dot
  assert.match(html, /<span class="st warn">out of date: 3 missing/);
  assert.doesNotMatch(html, /…/);
  // the Run is ui's RunButton, inline at the end of the bar (ui 920fff2), with the studio's words
  assert.match(html, /<div class="sb-runslot" data-run="lit"[^>]*><div class="st-runbtn-wrap" data-look="inline"><button type="button" class="st-runbtn" data-state="idle" data-look="inline" data-split="">[\s\S]*?<span class="st-runbtn-msg">Run 2 steps<\/span><span class="st-runbtn-detail"[^>]*>Apartments, Walls · about 25 to 70 s<\/span>/);
  assert.deepEqual(RUN_STATE, { lit: "idle", failed: "failed", blocked: "blocked", running: "running", idle: "done", done: "done", reading: "waiting" });
  assert.match(html, /aria-label="What the next press runs"/);
  assert.doesNotMatch(html, /sn-lk|Run all three|Run both|>Generate<|>Fill<|>Optimise</);
  const running = renderToStaticMarkup(createElement(PipelineBar, { ...props, steps: stepStates(f, {}, { plan: ["apartments", "walls"], at: 0, words: "choosing interiors: 6 of 13", fraction: 0.4 }, null), button: runButton(steps, "end", { plan: ["apartments", "walls"], at: 0, words: "choosing interiors: 6 of 13", fraction: 0.4 }, null) }));
  assert.match(running, /<div class="st-runbtn" data-state="running" data-look="inline" role="status" style="--st-run-p:20%">/, "the whole run's fraction, a fill behind the words");
  assert.match(running, /<span class="st-runbtn-msg">Running<\/span><span class="st-runbtn-detail"[^>]*>Apartments, step 1 of 2<\/span><button type="button" class="st-runbtn-stop"[^>]*aria-label="Stop"/);
  assert.match(running, /class="sn-pst sb-step k-run"[\s\S]*?<span class="st">choosing interiors: 6 of 13<\/span>[\s\S]*?<span class="sb-prog" style="--p:40%"/, "the running step: its words and its progress");
  assert.match(running, /k-wait[\s\S]*waits for Apartments/);
  assert.doesNotMatch(running, /aria-label="What the next press runs"/, "no menu while running");
  // the views on the right: Plan, 3D, Variants with their number
  const v = renderToStaticMarkup(createElement(PipelineBar, { ...props, view: "plan", onView: () => {}, variants: 4 }));
  assert.match(v, /<div class="st-seg sb-views" role="tablist" aria-label="What the canvas shows"><button type="button" role="tab" aria-selected="true" class="active">Plan<\/button><button type="button" role="tab" aria-selected="false" class="">3D<\/button><button type="button" role="tab" aria-selected="false" class="">Variants<i>4<\/i><\/button><button type="button" role="tab" aria-selected="false" class="">Report<\/button><\/div>/);
  // the Run block in its other states: up to date, done
  const idle = renderToStaticMarkup(createElement(PipelineBar, { ...props, button: runButton(stepStates(base(), {}, null, null), "end", null, null) }));
  assert.match(idle, /data-run="idle"[\s\S]*class="st-runbtn" data-state="done" data-look="inline" data-split="" disabled="" aria-disabled="true"[\s\S]*<span class="st-runbtn-msg">Up to date<\/span><span class="st-runbtn-detail"[^>]*>every step is current<\/span>/);
  const done = renderToStaticMarkup(createElement(PipelineBar, { ...props, button: runButton(stepStates(base(), {}, null, null), "end", null, null, null, { ms: 28000, words: "42 options; S2 (G4-2) in use, the first of 42 floor plans" }) }));
  assert.match(done, /data-run="done"[\s\S]*data-state="done"[\s\S]*<span class="st-runbtn-msg">Done in 28 s · 42 options<\/span><span class="st-runbtn-detail"[^>]*>S2 \(G4-2\) in use, the first of 42 floor plans<\/span>/);
});

test("the cards: one pattern (mixer, a line per criterion with its ×, + Add criterion, the lock line, How it is measured), no presets (H364); Floor's three borders as sliders; the sources as checkboxes, Place as one checkbox with its line; the tolerance 0 to 20", () => {
  const facts = { floor: { kept: 0, first: null, decided: null }, apartments: { ready: { key: "k", ready: true, comply: 1249, total: 1711, unchecked: [] }, checking: false, candidates: { exact: 3, near: 5, of: 13, name: "S5" }, placeLines: { missing: "places the 1 empty apartment (F2-03)", unlocked: "redoes 12 apartments, keeps 1 locked" } } };
  const card = (step: "floor" | "apartments" | "walls", settings = DEFAULT_PIPELINE) => renderToStaticMarkup(createElement(StepCard, { step, settings, set: () => {}, onClose: () => {}, ...facts }));
  for (const st of ["floor", "apartments", "walls"] as const) {
    const h = card(st);
    // in this order: the mixer, the criteria, the lock line, How it is measured; no presets in any card
    const at = ["class=\"c4m\"", "class=\"c4g", "Locked apartments and rooms stay as they are.", "<summary>How it is measured</summary>"].map((x) => h.indexOf(x));
    assert.ok(at.every((x) => x >= 0), `${st}: ${at}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at, st);
    assert.doesNotMatch(h, /Presets|class="pre|class="c4p"/, `${st}: no presets`);
  }
  const fl = card("floor");
  assert.equal((fl.match(/role="slider"/g) ?? []).length, 3);
  assert.match(fl, /aria-valuenow="60"[\s\S]*aria-valuenow="85"[\s\S]*aria-valuenow="100"/);
  assert.equal((fl.match(/class="gx"/g) ?? []).length, 4, "a × on each of the four rows");
  assert.match(fl, /aria-label="Take Program fit out of the mix"/);
  assert.match(fl, /<button type="button" class="addbtn" aria-expanded="false">\+ Add criterion<\/button>/);
  assert.match(fl, /<b>Furnishable:<\/b> per apartment: does the archive hold/, "How it is measured follows the chosen criteria");
  const ap = card("apartments");
  assert.match(ap, /archive ready for this brief: 1,249 of 1,711 interiors comply/);
  assert.match(ap, /Candidates on S5: <b>3 of 13<\/b> apartments from the archive, 5 more near/);
  // Interiors from: three switches (D3 round 1: the package's st-toggle in place of checkboxes), every one on by default; no "not ready yet" note
  assert.equal((ap.match(/<label class="ck st-toggle"><input type="checkbox" checked=""\/><span class="track"><\/span>/g) ?? []).length, 3);
  assert.match(ap, /<legend class="mute">Interiors from<\/legend>[\s\S]*Archive as drawn[\s\S]*Archive stretched to the outline[\s\S]*This project&#x27;s designs/);
  assert.doesNotMatch(ap, /role="radio"|not ready yet|archive plus stretched/);
  // G3: the layout generator, a fourth checkbox, off by default; its two numbers only while it is ticked
  assert.match(ap, /<input type="checkbox"\/><span class="track"><\/span><span><b>Layout generator<\/b>/);
  assert.doesNotMatch(ap, /Most tries per apartment/);
  const gen = card("apartments", { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, sources: ["archive", "generated"], generator: { tries: 5, collect: 1 } } });
  // D3 round 2: the two numbers as the package's steppers (− value +), indented under their source
  assert.match(gen, /<span>Most tries per apartment<\/span><span class="st-ly-stepper" role="group" aria-label="Most tries per apartment"><button[^>]*>−<\/button><span class="v">5<\/span><button[^>]*>\+<\/button><\/span>/);
  assert.match(gen, /<span>Layouts to collect<\/span><span class="st-ly-stepper" role="group" aria-label="Layouts to collect"><button[^>]*disabled=""[^>]*>−<\/button><span class="v">1<\/span>/, "at 1 the minus is off");
  assert.doesNotMatch(gen, /type="number"/);
  // Place: one switch, off (only the empty ones), with the line of what a run does now
  assert.match(ap, /<label class="ck st-toggle"><input type="checkbox"\/><span class="track"><\/span><b>Also redo apartments that are not locked<\/b>/);
  assert.match(ap, /A run places the 1 empty apartment \(F2-03\)\./);
  const un = card("apartments", { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, place: "unlocked", sources: ["archive"] } });
  assert.match(un, /A run redoes 12 apartments, keeps 1 locked\./);
  assert.match(un, /class="ck st-toggle last"[^>]*title="At least one source stays on"><input type="checkbox" aria-disabled="true" checked=""/);
  // the mixer: two parts, one border; How it is measured names the criterion not built yet
  assert.equal((ap.match(/role="slider"/g) ?? []).length, 1);
  assert.match(ap, /class="mixbar"[\s\S]*class="seg g1"[^>]*>Fewer shafts 50<\/span><span class="seg g2"[^>]*>Structural stability 50<\/span>/);
  assert.match(ap, /aria-label="Border between Fewer shafts and Structural stability"[^>]*aria-valuenow="50"[^>]*aria-valuetext="Fewer shafts 50, Structural stability 50"/);
  assert.doesNotMatch(ap, /Fewer load-bearing walls/);
  assert.match(ap, /<b>Structural stability<\/b><span class="gv">50<\/span><span class="gt">low load on the structure with every wall standing<\/span>/);
  assert.match(ap, /Not built yet: No north-only rooms \(needs the brief&#x27;s north/);
  // five criteria: + Add criterion is disabled and says why
  const five = card("apartments", { ...DEFAULT_PIPELINE, apartments: { ...DEFAULT_PIPELINE.apartments, mix: M({ shafts: 20, stability: 20, furnish: 20, dark: 20, wet: 20 }) } });
  assert.match(five, /class="addbtn" aria-expanded="false" disabled="">\+ Add criterion<\/button><span class="note">5 in use: take one out first<\/span>/);
  assert.equal((five.match(/role="slider"/g) ?? []).length, 4);
  // one criterion: no × (the last one stays)
  const one = card("floor", { ...DEFAULT_PIPELINE, floor: { ...DEFAULT_PIPELINE.floor, mix: M({ facade: 100 }) } });
  assert.doesNotMatch(one, /class="gx"/);
  // Floor: "Same plan on every floor", one switch of the package (st-toggle), off by default, with its line; after the
  // mixer and before the lock line
  assert.match(fl, /<label class="ck st-toggle"><input type="checkbox"\/><span class="track"><\/span><span><b>Same plan on every floor<\/b> <span class="mute">One plan repeated on every storey\. The mix is then matched by one floor alone, so less closely\.<\/span><\/span><\/label>/);
  assert.equal((fl.match(/st-toggle/g) ?? []).length, 1);
  assert.ok(fl.indexOf("class=\"c4m\"") < fl.indexOf("Same plan on every floor") && fl.indexOf("Same plan on every floor") < fl.indexOf("Locked apartments and rooms stay as they are."));
  const sameOn = card("floor", { ...DEFAULT_PIPELINE, floor: { ...DEFAULT_PIPELINE.floor, sameFloors: true } });
  assert.match(sameOn, /<input type="checkbox" checked=""\/><span class="track"><\/span><span><b>Same plan on every floor<\/b>/);
  for (const st of ["apartments", "walls"] as const) assert.doesNotMatch(card(st), /Same plan on every floor/, `${st}: Floor's setting only`);
  // a change of the mix keeps the switch, a change of the switch keeps the mix (what the card writes)
  const wrote: (typeof DEFAULT_PIPELINE)[] = [];
  const on = { ...DEFAULT_PIPELINE, floor: { mix: M({ facade: 60, shape: 40 }), sameFloors: true } };
  const el = StepCard({ step: "floor", settings: on, set: (x) => wrote.push(x), onClose: () => {}, ...facts }) as unknown as { props: { children: unknown } };
  const found: { type: unknown; props: Record<string, unknown> }[] = [];
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const e = n as { type: unknown; props?: Record<string, unknown> };
    if (!e.props) return;
    found.push({ type: e.type, props: e.props });
    if (typeof e.type === "function" && e.type.name === "FloorBody") walk((e.type as (p: unknown) => unknown)(e.props));
    else walk(e.props.children);
  };
  walk(el);
  const mixer = found.find((x) => typeof x.type === "function" && typeof x.props.onChange === "function" && x.props.step === "floor");
  const box = found.find((x) => x.type === "input" && x.props.type === "checkbox");
  assert.ok(mixer && box, "the mixer and the switch are in Floor's card");
  (mixer!.props.onChange as (m: unknown) => void)(M({ facade: 100 }));
  (box!.props.onChange as (e: unknown) => void)({ target: { checked: false } });
  assert.deepEqual(wrote.map((x) => x.floor), [{ mix: M({ facade: 100 }), sameFloors: true }, { mix: M({ facade: 60, shape: 40 }), sameFloors: false }]);
  assert.deepEqual(wrote.map((x) => [x.apartments, x.walls]), [[on.apartments, on.walls], [on.apartments, on.walls]]);
  const wl = card("walls");
  assert.match(wl, /type="range" min="0" max="20" step="1"[^>]*value="5"/);
});

test("Place's line (H364): what a run will do on the current state with each choice", () => {
  const f = base({ withDesign: 12, empty: ["F2-03"], locked: ["F1-01"] });
  assert.equal(placeLine(f, "missing"), "places the 1 empty apartment (F2-03)");
  assert.equal(placeLine(f, "unlocked"), "redoes 12 apartments, keeps 1 locked");
  assert.equal(placeLine(base({ withDesign: 10, takenOut: ["F1-05", "F1-06", "F1-07"] }), "missing"), "places the 3 empty apartments (F1-05, F1-06, F1-07)");
  assert.equal(placeLine(base(), "missing"), "places nothing: no apartment is empty");
  assert.equal(placeLine(base({ withDesign: 0, filled: false }), "unlocked"), "places all 13 apartments");
  assert.equal(placeLine(base({ subdivision: null }), "missing"), null);
});

test("the mixer of N parts (ui/MixBar.tsx): Apartments' two parts on steps of 5, dragged and keyed; the shares add up to 100", () => {
  const v = [50, 50];
  assert.deepEqual(mixBorders(v), [50]);
  // a drag: the pointer at 63 % of the bar puts the border on the nearest step of 5 (65), at 2 % on 0, past the end on 100
  assert.equal(mixNearest(v, 63, 0), 0, "the one border is always the nearest");
  assert.deepEqual(mixMove(v, 0, 63, APT_MIX_STEP), [65, 35]);
  assert.deepEqual(mixMove(v, 0, 62.4, APT_MIX_STEP), [60, 40]);
  assert.deepEqual(mixMove(v, 0, 2, APT_MIX_STEP), [0, 100]);
  assert.deepEqual(mixMove(v, 0, 140, APT_MIX_STEP), [100, 0]);
  // keys: arrows by 5, Shift by 25, Home and End; other keys are not the mixer's
  assert.deepEqual(mixKey(v, 0, "ArrowRight", false, APT_MIX_STEP, 25), [55, 45]);
  assert.deepEqual(mixKey(v, 0, "ArrowDown", false, APT_MIX_STEP, 25), [45, 55]);
  assert.deepEqual(mixKey(v, 0, "ArrowLeft", true, APT_MIX_STEP, 25), [25, 75]);
  assert.deepEqual(mixKey([90, 10], 0, "ArrowUp", true, APT_MIX_STEP, 25), [100, 0], "held at the end of the bar");
  assert.deepEqual(mixKey(v, 0, "Home", false, APT_MIX_STEP, 25), [0, 100]);
  assert.deepEqual(mixKey(v, 0, "End", false, APT_MIX_STEP, 25), [100, 0]);
  assert.equal(mixKey(v, 0, "a", false, APT_MIX_STEP, 25), null);
  for (let x = -10; x <= 110; x += 7) {
    const m = mixMove(v, 0, x, APT_MIX_STEP);
    assert.equal(m[0] + m[1], 100);
    assert.equal(m[0] % 5, 0, `${x}: ${m}`);
  }
  // Floor's four parts through the same code: the border held between its neighbours, the others unchanged
  assert.deepEqual(mixMove([60, 25, 15, 0], 1, 95), [60, 35, 5, 0]);
  assert.deepEqual(mixMove([60, 25, 15, 0], 1, 120), [60, 40, 0, 0], "held at the next border");
  assert.deepEqual(mixMove([60, 25, 15, 0], 1, 10), [60, 0, 40, 0]);
});

test("the cards use one mixer (ui/CriteriaMix.tsx over ui/MixBar.tsx): Apartments' on steps of 5, the drag only in MixBar", () => {
  const src = readFileSync(new URL("../src/ui/StepCard.tsx", import.meta.url), "utf8");
  assert.match(src, /<CriteriaMix step="apartments" mix=\{ap\.mix\} onChange=\{\(m\) => setAp\(\{ mix: m \}\)\} barStep=\{APT_MIX_STEP\}/);
  assert.match(src, /<CriteriaMix\s+step="floor"/);
  assert.doesNotMatch(src, /onPointerDown|Presets|PRESETS/, "the drag lives in MixBar only; no presets");
  const cm = readFileSync(new URL("../src/ui/CriteriaMix.tsx", import.meta.url), "utf8");
  assert.match(cm, /<MixBar/);
  assert.doesNotMatch(cm, /onPointerDown/);
});

test("the mixer drawn: a long name shows from its own share on, the number below it", async () => {
  const { MixBar } = await import("../src/ui/MixBar");
  const bar = (shafts: number) => renderToStaticMarkup(createElement(MixBar, { parts: [{ key: "shafts", name: "Fewer shafts", value: shafts, cls: "g1" }, { key: "walls", name: "Structural stability", value: 100 - shafts, cls: "g3", nameAt: 45 }], step: 5, big: 25, nameAt: 25, onChange: () => {} }));
  assert.match(bar(50), />Fewer shafts 50<\/span><span class="seg g3"[^>]*>Structural stability 50</);
  assert.match(bar(70), />Fewer shafts 70<\/span><span class="seg g3"[^>]*>30</);
  assert.match(bar(100), />Fewer shafts 100<\/span><span class="seg g3"[^>]*><\/span>/);
  assert.match(bar(70), /role="slider"[^>]*aria-valuenow="70"/);
});

test("IN138: a design job is a job, not Apartments running: a calm note under the step, never its spinner; once its design is in use Walls is out of date and waits for Run", () => {
  const lines = { floor: "S1 · first of 125", apartments: "11 of 12 placed", walls: "29 of 70 pieces out" };
  const working = stepStates(base({ designing: ["F2-03"] }), lines, null, null);
  assert.deepEqual(working.map((s) => s.state), ["done", "done", "done"], "no busy state (spinner) on Apartments for a design job");
  assert.equal(working[1].line, "11 of 12 placed · F2-03 being designed");
  assert.deepEqual(planRun(working), [], "nothing to run while the design job works: nothing is armed");
  assert.equal(stepStates(base({ designing: ["A", "B", "C", "D"] }), lines, null, null)[1].line, "11 of 12 placed · 4 apartments being designed");
  const gaps = stepStates(base({ withDesign: 11, empty: ["F2-03"], designing: ["F2-03"] }), {}, null, null)[1];
  assert.equal(gaps.state, "gaps");
  assert.equal(gaps.line, "11 of 13 placed · 1 apartment without an archive interior · F2-03 being designed");
  // the design is put in use: the structure run no longer matches the interiors
  const after = stepStates(base({ structureCurrent: false, interiorsChanged: ["F2-03"] }), lines, null, null);
  assert.deepEqual(after.map((s) => s.state), ["done", "done", "stale"]);
  assert.equal(after[2].line, "out of date: F2-03 changed");
  assert.deepEqual(planRun(after), ["walls"], "Walls runs on the next press, not by itself");
  assert.equal(runButton(after, "end", null, null).kind, "lit");
  // a running step keeps its own line (the note stands beside a step at rest only)
  const run = stepStates(base({ designing: ["F2-03"] }), lines, { plan: ["walls"], at: 0, words: "loads", fraction: null }, null);
  assert.equal(run[1].line, "11 of 12 placed · F2-03 being designed");
  assert.equal(run[2].line, "loads");
});
