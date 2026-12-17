// H352 (T028; proposal H337 v3, section 05): what the canvas shows while each step of a Run works. The stage words, the
// drawing classes of each stage, that no invented plan is drawn while Floor places, the words that move, the count of
// the scores (no strip of small plans over the plan), the waiting, judged and counted apartments, Walls' stages, the search's seam and
// the Run button while a design job works (IN138: nothing armed, nothing starts by itself; supersedes scenario 7's armed run).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STAGE_CLASSES, STAGE_KIND, TICK_MS, aptWait, apartmentsStage, floorStage, herDuringFloor, readyWords, scoreCount,
  searchWords, wallsStage, withDesigning, withElapsed,
} from "../src/studio/runStage";
import type { FloorFacts, StageId } from "../src/studio/runStage";
import type { OptionScore } from "../src/building/ranking";

const none = { quick: 0, structure: 0, pending: 0 };
const fl = (x: Partial<FloorFacts>): FloorFacts => ({ solving: false, progress: null, ranking: "none", options: 0, scored: none, ...x });
const ready = { key: "k", ready: true, comply: 1249, total: 1711, unchecked: [], computed: false, seconds: 0.21 };

test("Floor: her stage and percent while she places, then the scores as they come, with the count (both real)", () => {
  const a = floorStage(fl({ solving: true, progress: { stage: "Placing with Fragments", fraction: 0.234 } }))!;
  assert.deepEqual(a, { id: "floor-place", words: "generating the floor plans: Placing with Fragments 23 %", fraction: 0.234 });
  assert.equal(floorStage(fl({ solving: true }))!.words, "generating the floor plans: Starting 0 %", "H371: the line says what happens");
  assert.equal(STAGE_KIND["floor-place"], "real");
  const q = floorStage(fl({ ranking: "scoring", options: 125 }))!;
  assert.equal(q.id, "floor-rank");
  assert.equal(q.words, "scoring the 125 floor plans: furnishable and shape");
  const s = floorStage(fl({ ranking: "structure", options: 125, scored: { quick: 125, structure: 48, pending: 77 } }))!;
  assert.equal(s.words, "structure scores: 48 of 125");
  assert.equal(s.fraction, 48 / 125);
  assert.match(floorStage(fl({ ranking: "best", options: 125, scored: { quick: 125, structure: 64, pending: 61 } }))!.words, /64 of 125, the first is certain/);
  assert.deepEqual(floorStage(fl({ ranking: "ranked", options: 125 })), { id: "floor-rank", words: "all 125 scored: taking the first", fraction: 1 }, "ranked while the run is in Floor: it takes the first, still drawn");
  assert.equal(floorStage(fl({ ranking: "none", options: 125 })), null, "the run is past Floor (App passes none): nothing of Floor drawn");
  assert.equal(STAGE_KIND["floor-rank"], "real");
});

test("while Floor places: her canvas draws neither the plan in use nor an option, only her real candidates; once scored, the real first", () => {
  const placing = floorStage(fl({ solving: true, progress: { stage: "Snapping buildings to the columns", fraction: 0.7 } }));
  assert.deepEqual(herDuringFloor(placing), { inUse: false, option: false });
  assert.deepEqual(herDuringFloor(floorStage(fl({ ranking: "structure", options: 9, scored: { quick: 9, structure: 2, pending: 7 } }))), { inUse: false, option: true });
  assert.deepEqual(herDuringFloor(null), { inUse: true, option: false });
  // the page passes it to her canvas; the canvas draws the candidates of the second worker, no stand-in
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /herDuringFloor\(floorNow\)/);
  assert.match(app, /floorShow\.inUse \?/, "the plan in use only when Floor is not placing");
  const her = readFileSync(new URL("../src/ui/BuildingCanvas.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /standIn/);
  assert.match(app, /const plans = optPick\?\.kind === "option" \|\| floorNow \? \{ \.\.\.inPlans, her: \{ on: true \}/, "a running Floor is shown by her canvas, over a design in use too");
  assert.doesNotMatch(her, /FloorStandIn|hatchSpan|sn-rs-hatch/, "the hatch stand-in is gone");
  assert.match(her, /useFloorTrial\(!hidden && s\.solving, \{ inputs: s\.prepared\.inputs, combos: s\.prepared\.combos, coreCount: s\.prepared\.activeCores\.length \}, s\.progress, b\.program\.floors\)/, "the second worker gets the run's own request");
  assert.equal(STAGE_KIND["floor-place"], "real");
});

test("the counts of the scores in; no strip of small plans over the plan", () => {
  const sc = (state: "done" | "pending") => ({ structure: state === "done" ? { state, value: 0.5, outline: null, engine: "x" } : { state, value: null, queue: 1 } }) as unknown as OptionScore;
  const scores = new Map<string, OptionScore>([["a", sc("done")], ["b", sc("pending")], ["c", sc("done")]]);
  const keys = ["c", "a", "b", "d", "e", "f", "g", "h", "i", "j"];
  assert.deepEqual(scoreCount(keys, scores), { quick: 3, structure: 2, pending: 1 });
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /FloorStrip|sn-rs-nostrip/);
  assert.doesNotMatch(readFileSync(new URL("../src/styles/runstage.css", import.meta.url), "utf8"), /sn-rs-strip/);
});

test("Apartments: the readiness first, then the check of each apartment's interiors, the model, the build, the improve, the layouts placed and measured in the server's words", () => {
  assert.equal(readyWords(ready), "archive ready for this brief: 1,249 of 1,711 comply (stored, read in 0.2 s)");
  assert.equal(readyWords({ ...ready, computed: true, seconds: 3.42 }), "archive ready for this brief: 1,249 of 1,711 comply (checked now in 3.4 s, kept for the next run)");
  assert.equal(readyWords(null), null);
  const r = apartmentsStage({ run: "F2", state: "collecting", message: "reading which archive interiors comply on their own shape" }, ready, null)!;
  assert.deepEqual(r, { id: "apt-ready", words: "archive ready for this brief: 1,249 of 1,711 comply (stored, read in 0.2 s)", fraction: null });
  const c = apartmentsStage({ run: "F2", state: "collecting", message: "checking interiors for F1-02: 7 of 18", done: 7, total: 40 }, ready, null)!;
  assert.deepEqual(c, { id: "apt-check", words: "checking interiors for F1-02: 7 of 18", fraction: 7 / 40 });
  assert.equal(apartmentsStage({ run: "F2", state: "choosing", message: "loading the structural model" }, ready, null)!.id, "apt-model");
  assert.equal(STAGE_KIND["apt-model"], "stand-in");
  const b = apartmentsStage({ run: "F2", state: "choosing", message: "choosing interiors: 3 of 13 apartments", done: 3, total: 13 }, ready, "placing 3 of 13 (F1-03)")!;
  assert.deepEqual(b, { id: "apt-build", words: "placing 3 of 13 (F1-03)", fraction: 3 / 13 });
  assert.equal(apartmentsStage({ run: "F2", state: "choosing", message: "x" }, ready, "second pass, apartment 2 of 13: F1-02 gets another interior")!.id, "apt-improve");
  assert.deepEqual(apartmentsStage({ run: "F2", state: "placing", message: "placing 41 apartment layouts into 18 apartment outlines", done: 0, total: 41 }, ready, null), { id: "apt-place", words: "placing 41 apartment layouts into 18 apartment outlines", fraction: 0 });
  assert.deepEqual(apartmentsStage({ run: "F2", state: "placing", message: "5 of 41 apartment layouts measured", done: 5, total: 41 }, ready, null), { id: "apt-place", words: "5 of 41 apartment layouts measured", fraction: 5 / 41 });
  assert.deepEqual(apartmentsStage({ run: "F2", state: "placing", message: "", done: 0, total: 0 }, ready, null), { id: "apt-place", words: "placing the apartment layouts", fraction: null });
  assert.doesNotMatch(readFileSync(new URL("../src/studio/runStage.ts", import.meta.url), "utf8"), /interiors measured|placing the chosen interiors/, "the words of before are gone");
  assert.equal(apartmentsStage({ run: "F2", state: "done" }, ready, null), null);
});

test("H351's seam: the search's stage, round, shafts and gain in words; the shaft count beside the build; nothing when absent", () => {
  assert.equal(searchWords(null), null);
  assert.equal(searchWords({}), null);
  assert.equal(searchWords({ stage: "build", shafts: 7 }), "build: 7 shafts in the building");
  // the fields (DESIGN.md, "The search of Apartments"): gain negative is better; H363: stability, no check
  assert.equal(searchWords({ stage: "improve", start: 1, starts: 4, round: 2, rounds: 3, shafts: 6, shafts_first: 7, gain: { shafts: -1, stability: 0.01, total: -0.03 } }), "improve, round 2 of 3: the last swap 1 shaft fewer, stability +1 %, weighted total -3 % (6 shafts, 7 at the start)");
  assert.equal(searchWords({ stage: "improve", round: 1, rounds: 3, gain: { shafts: 0, stability: -0.024, total: -0.012 } }), "improve, round 1 of 3: the last swap stability -2 %, weighted total -1 %");
  assert.equal(searchWords({ stage: "improve", round: 1, rounds: 3, gain: null }), "improve, round 1 of 3");
  // a change below half a percent is not shown (the Chrome proof read "weighted total -0 %")
  assert.equal(searchWords({ stage: "improve", round: 1, rounds: 3, gain: { shafts: 0, stability: -0.002, total: -0.002 } }), "improve, round 1 of 3");
  assert.equal(searchWords({ stage: "improve", start: 3, starts: 4, round: 2, rounds: 3, shafts: 5, shafts_first: 7 }), "improve: another start, 3 of 4, tried quietly (5 shafts, 7 at the start)");
  // the check stage is gone (H363): a stage the page does not know is shown by its name, never as the Walls rule
  assert.equal(searchWords({ stage: "check" }), "check");
  assert.equal(searchWords({ stage: "done", shafts: 5, shafts_first: 7 }), "search done: 5 shafts (7 at the start)");
  const s = { run: "F3", state: "choosing" as const, message: "choosing interiors: 4 of 13 apartments" };
  assert.equal(apartmentsStage({ ...s, search: { stage: "build", shafts: 5 } }, ready, "placing 4 of 13 (F1-04)")!.words, "placing 4 of 13 (F1-04) · 5 shafts in the building");
  assert.equal(apartmentsStage({ ...s, search: { stage: "improve", round: 1, rounds: 3 } }, ready, null)!.id, "apt-improve");
  assert.equal(apartmentsStage({ ...s, search: { stage: "done", shafts: 5 } }, ready, null)!.id, "apt-build");
});

test("the apartments in scope hatched and waiting, the judged one glowing, each judged one's count (a gap shows as 0)", () => {
  const st = { run: "F2", state: "collecting" as const, message: "checking interiors for F1-02: 7 of 18", apartments: ["F1-01", "F1-02", "F1-03", "F1-04"], judging: ["F1-02", "F1-03"], counts: { "F1-01": 0 } };
  const w = aptWait(st, apartmentsStage(st, ready, null))!;
  assert.deepEqual(w, { waiting: ["F1-04"], judging: ["F1-02", "F1-03"], counts: { "F1-01": 0 } });
  assert.equal(aptWait({ run: "F2", state: "placing", message: "1 of 3 apartment layouts measured" }, apartmentsStage({ run: "F2", state: "placing", message: "1 of 3 apartment layouts measured" }, ready, null)), null);
  // an older server without the fields: nothing waits, nothing glows
  const old = { run: "F2", state: "collecting" as const, message: "checking interiors for F1-02: 7 of 18" };
  assert.deepEqual(aptWait(old, apartmentsStage(old, ready, null)), { waiting: [], judging: [], counts: {} });
});

test("Walls: the model (stand-in), the load with every wall in place, then the pieces going out", () => {
  assert.equal(wallsStage({ state: "running", stage: "load", message: "loading the structural model" }, null)!.id, "walls-model");
  assert.deepEqual(wallsStage({ state: "running", stage: "thin", done: 3, total: 40, message: "x" }, "the load of every spot with every wall in place"), { id: "walls-load", words: "the load of every spot with every wall in place", fraction: 3 / 40 });
  assert.equal(wallsStage({ state: "running", stage: "thin", done: 30, total: 40 }, "pieces out: 20 of 52 (30 of 40 checked)")!.id, "walls-out");
  assert.equal(wallsStage({ state: "done" }, null), null);
});

test("the drawing classes of every stage, as the components draw them", () => {
  const all: StageId[] = ["floor-place", "floor-rank", "apt-ready", "apt-check", "apt-model", "apt-build", "apt-improve", "apt-place", "walls-model", "walls-load", "walls-out"];
  assert.deepEqual(Object.keys(STAGE_CLASSES).sort(), [...all].sort());
  assert.deepEqual(STAGE_CLASSES["floor-place"], ["sn-rs-cand", "sn-rs-tag"]);
  assert.deepEqual(STAGE_CLASSES["floor-rank"], ["sn-rs-tag"]);
  assert.deepEqual(STAGE_CLASSES["apt-check"], ["dz-waiting", "sn-judging", "sn-aptcount"]);
  assert.deepEqual(STAGE_CLASSES["walls-out"], ["st-live-batch", "dz-walls-light"]);
  // each class is drawn by a component and styled
  const src = ["ui/BuildingCanvas.tsx", "ui/DesignCanvas.tsx", "parts/structureLayer.ts", "ui/editor/PlanSvg.tsx"].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).join("\n");
  const css = ["styles/runstage.css", "styles/round2.css", "styles/studio.css", "styles/structure.css"].map((f) => { try { return readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"); } catch { return ""; } }).join("\n");
  for (const c of new Set(Object.values(STAGE_CLASSES).flat())) {
    assert.ok(src.includes(c), `${c} is drawn`);
    assert.ok(css.includes(`.${c}`), `${c} is styled`);
  }
});

test("the words move: the seconds a step has run, every second", () => {
  assert.equal(withElapsed("Placing with Fragments 23 %", 14_400), "Placing with Fragments 23 % · 14 s");
  assert.equal(withElapsed("structure scores: 48 of 125", 75_000), "structure scores: 48 of 125 · 1 min 15 s");
  assert.ok(TICK_MS <= 2000);
  assert.notEqual(withElapsed("x", 1000), withElapsed("x", 1000 + TICK_MS));
});

// IN138 (2026-12-09: "i do not want any automatic triggers"): the armed run of scenario 7 ("Run Walls after 1
// redesign", "Waiting for 1 redesign", a start by itself once the design is in use) is gone; its expectations went with it
test("IN138: while a design job works the Run button runs now what can run now; up to date, its sub-line says what is being designed; nothing is armed", () => {
  const idle = { kind: "idle", label: "Up to date", sub: "every step is current", title: "Every step is current: a press does nothing", plan: [] as string[] };
  assert.deepEqual(withDesigning(idle, []), idle, "no design job: the button as it is");
  const one = withDesigning(idle, ["F2-03"]);
  assert.equal(one.label, "Up to date", "never \"Run Walls after 1 redesign\" nor \"Waiting for\"");
  assert.equal(one.sub, "F2-03 being designed");
  assert.deepEqual(one.plan, [], "a press runs nothing more than before: nothing waits to start by itself");
  assert.match(one.title, /run on your press/);
  const lit = { kind: "lit", label: "Run Walls", sub: "about 5 s", title: "Runs Walls", plan: ["walls"] };
  const l2 = withDesigning(lit, ["F2-03"]);
  assert.equal(l2.label, "Run Walls");
  assert.equal(l2.sub, "about 5 s", "a step out of date keeps its own sub-line and runs now on a press");
  assert.deepEqual(l2.plan, ["walls"]);
  assert.equal(withDesigning({ kind: "idle", label: "", sub: "", title: "t" }, ["A", "B", "C", "D"]).sub, "4 apartments being designed");
  const running = { kind: "running", label: "Stop", sub: "Walls 1 of 1", title: "Stop" };
  assert.deepEqual(withDesigning(running, ["F2-03"]), running);
});

test("IN138: the page has no armed run: no start by itself, no wait for a redesign", () => {
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /setArmed|armedGo|redesignWait|armedStarts|fromArmed/);
  const rs = readFileSync(new URL("../src/studio/runStage.ts", import.meta.url), "utf8");
  assert.doesNotMatch(rs, /export (function|const) (redesignWait|armedStarts)/);
});

test("Floor's options kept (H341's leftover b): written once ranked, read back only on the same building, no Generate", () => {
  const src = readFileSync(new URL("../src/ui/useBuilding.ts", import.meta.url), "utf8");
  // written after every score is in, with the snapshot of the Generate that made them, only for that building
  assert.match(src, /setRanking\("ranked"\);\s*keepOptions\(folder, b, inShareOrder\(sent, ans, sharesRef\.current\), scoresByKey\(sent, ans\)\)/);
  assert.match(src, /if \(!snap \|\| canon\(snap\.building\) !== canon\(b\) \|\| snap\.sameFloors !== sameFloorsRef\.current\) return;/);
  // read when the project opens with nothing generated, compared whole with the building now
  assert.match(src, /call<\{ kept: Kept \| null \}>\("floor_kept_read", \{ folder \}\)/);
  // held per folder and applied every time the browser is empty on the kept building (a project's open empties it more than once)
  assert.match(src, /\}, \[bKey, keptTick\]\);/);
  assert.match(src, /if \(canon\(k\.building\) !== canon\(buildingRef\.current\) \|\| !preparedRef\.current\) return;/);
  assert.match(src, /setOptions\(k\.options\);[\s\S]{0,80}setScores\(new Map\(k\.scores\)\);\s*setRanking\("ranked"\);/);
  // Same plan on every floor: the kept floor plans come back only when they are of the kind now asked for (their keys
  // say it), the read is asked again when the setting switches, and a switch empties the browser (catalogue, options,
  // scores, a Generate or a ranking still running) so the two kinds are never listed or ranked together
  assert.match(src, /const keptSame = isSameFloorsKey\(k\.options\[0\]\?\.key\);\s*if \(keptSame !== sameFloorsRef\.current\) return;\s*const cat = restoreCatalog/);
  assert.match(src, /const bKey = [^\n]*&& !opts\.keptHold \? `\$\{opts\.folder\}\|\$\{sameFloors \? "same" : "free"\}\|\$\{canon\(building\)\}/);
  assert.match(src, /if \(sameWas\.current === sameFloors\) return;[\s\S]{0,400}workerRef\.current\?\.terminate\(\);[\s\S]{0,200}rankRun\.current\+\+;\s*snapRef\.current = null;[\s\S]{0,200}setCatalog\(null\);\s*setOptions\(\[\]\);[\s\S]{0,80}setScores\(new Map\(\)\);[\s\S]{0,80}setRanking\("none"\);\s*\}, \[sameFloors\]\);/);
  // a Generate asks the engine with the setting and names its options by it
  assert.match(src, /const prepared = useMemo\(\(\) => prepare\(building, \{ sameFloors \}\), \[building, sameFloors\]\);/);
  assert.match(src, /const opts = rankedOptions\(cat, same\);/);
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  // the page records a variant only when no server step works and its designs read have stood (H341's leftover c)
  assert.match(app, /REC_SETTLE_MS/);
  // the setting reaches the building's Generate from the pipeline's settings, and Floor's stamp records the kind taken
  // (nothing kept comes back before the project's settings are read: the kind asked for is not known until then)
  assert.match(app, /shares: pipe\.settings\.floor\.mix, sameFloors: pipe\.settings\.floor\.sameFloors, keptHold: !pipe\.loaded \}\);/);
  assert.match(app, /floorMade\(\{[^\n]*mix: sh, sameFloors: isSameFloorsKey\(opt\.key\),/);
});

test("Apartments takes no walls out (H363, IN129): Walls' words in the fill's live lines stay Apartments' own stage", () => {
  const st = apartmentsStage({ run: "F3", state: "placing", message: "placing 9 apartment layouts into 9 apartment outlines", done: 0, total: 9 }, ready, "pieces out: 20 of 52")!;
  assert.equal(st.id, "apt-place");
  assert.doesNotMatch(readFileSync(new URL("../src/studio/runStage.ts", import.meta.url), "utf8"), /apt-verify|from the search's check/);
  assert.equal(apartmentsStage({ run: "F3", state: "placing", message: "3 of 9 apartment layouts measured", done: 3, total: 9 }, ready, "placing 3 of 9 (F1-03)")!.id, "apt-place");
});

test("Stop ends the run at once in every stage: the server calls of a run do not hold it (H352)", () => {
  const src = readFileSync(new URL("../src/ui/useRun.ts", import.meta.url), "utf8");
  // v52: each also within a time limit (withLimit), so no answer fails the step in words instead of holding the run
  for (const call of ["D.fill(scope)", "D.find()", "D.chooseFirst()"]) assert.ok(src.includes(`await stoppable(withLimit(${call}, CALL_LIMIT_MS,`), call);
  assert.doesNotMatch(src, /await D\.(fill|find|chooseFirst)\(/, "no server call of the run is awaited without Stop");
  assert.match(src, /if \(!done && stopRef\.current\) \{\s*done = true;\s*clearInterval\(t\);\s*no\(new Stopped\(\)\);/);
});

test("H372: the last words of a fill's run played on the plan never stand for Walls (\"Walls: second pass: F3-02 ...\")", async () => {
  const { nowWords } = await import("../src/ui/useRun");
  const n = { liveWords: "second pass: F3-02 gets another interior", liveSource: "fill", fillState: { state: "done" }, structureState: { state: "running", run: "R2", message: "starting" } } as never;
  assert.notEqual(nowWords("structure", n), "second pass: F3-02 gets another interior");
  assert.equal(nowWords("interiors", n), "second pass: F3-02 gets another interior");
  const w = { liveWords: "pieces out: 14 of 70", liveSource: "structure", fillState: { state: "done" }, structureState: { state: "running" } } as never;
  assert.equal(nowWords("structure", w), "pieces out: 14 of 70");
});
