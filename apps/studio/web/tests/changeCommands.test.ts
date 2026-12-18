// What the studio agent offers to change in the project (studio/changeCommands.ts, ui/ChangeCards.tsx): the closed list
// as the page reads it, the card's states as they are drawn, the order of an Apply (the server asked first, the page's
// own function run, the outcome told; never twice; Apply all stops at the first that does not apply), why the cards
// wait, and what a step setting and a lock become. The lists are the server's (changecmd.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CHANGE_ACTS, CHANGE_COMMANDS, CHANGE_SETTING_STEPS, CHANGE_STATES, CHANGE_STEPS, CHANGE_STOPS, applied, applyCards, canApply, changeBusy, changeCardOf, changeCommandOf, changeWait, forgetChanges, listWords, lockTargets, notApplied, runChange, setChangeHost, settingsAfter } from "../src/studio/changeCommands";
import type { ChangeActions, ChangeCard, ChangeCommand, ChangeHost, ChangeResult } from "../src/studio/changeCommands";
import { COLLECT_MAX, DEFAULT_PIPELINE, PIPE, SOURCES, TOLERANCE_MAX, TRIES_MAX } from "../src/studio/pipeline";
import { normChat } from "../src/studio/normalize";
import { ChangeCardView, ChangeCards } from "../src/ui/ChangeCards";
import { LIMITS } from "../src/ui/MixTab";

const py = readFileSync(new URL("../../server/src/stc_studio/changecmd.py", import.meta.url), "utf8");
const list = (name: string) => [...(new RegExp(`^${name} = \\(([^)]*)\\)`, "m").exec(py)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const numberOf = (name: string) => Number(new RegExp(`^${name} = ([0-9.]+)`, "m").exec(py)?.[1]);

const raw = (over: Record<string, unknown>) => ({ type: "change", id: 1, title: "T", words: "W.", effect: "E.", state: "open", outcome: null, ...over });
const card = (id: number, command: ChangeCommand, over: Partial<ChangeCard> = {}): ChangeCard => ({ id, title: `Card ${id}`, words: "It does this.", effect: "It sets that off.", state: "open", outcome: null, command, ...over });
const RUN_WALLS: ChangeCommand = { do: "run", from: "walls" };
const TOL: ChangeCommand = { do: "step_setting", step: "walls", tolerance: 10 };

test("the page's lists are the server's", () => {
  assert.deepEqual(list("COMMANDS"), [...CHANGE_COMMANDS]);
  assert.deepEqual(list("STEPS"), [...CHANGE_STEPS]);
  assert.deepEqual(list("STEPS"), [...PIPE]);
  assert.deepEqual(list("STOPS"), [...CHANGE_STOPS]);
  assert.deepEqual(list("SETTING_STEPS"), [...CHANGE_SETTING_STEPS]);
  assert.deepEqual(list("SOURCES"), [...SOURCES]);
  assert.deepEqual(list("STATES"), [...CHANGE_STATES]);
  assert.deepEqual(list("ACTS"), [...CHANGE_ACTS]);
  // the Programme's ranges are the steppers'
  assert.equal(numberOf("STOREYS_MAX"), LIMITS.floors[1]);
  assert.equal(numberOf("PER_CORE_MAX"), LIMITS.perCore[1]);
  assert.deepEqual([numberOf("CORRIDOR_MIN"), numberOf("CORRIDOR_MAX"), numberOf("CORRIDOR_STEP")], LIMITS.corridor);
  // every command of the server's list is read here: one example each
  const examples: Record<string, unknown> = {
    run: { do: "run", from: "floor" },
    building: { do: "building", storeys: 4 },
    floor_plan: { do: "floor_plan", rank: 2 },
    option: { do: "option", apartment: "F1-02", design: "J7/F1-02/B" },
    step_setting: { do: "step_setting", step: "walls", tolerance: 10 },
    criterion: { do: "criterion", id: "max-corners", on: false },
    room_type: { do: "room_type", row: "type-bedroom", column: "min_area", apartment: "all", value: "14" },
    mix_area: { do: "mix_area", type: "1r", min: 38, target: 40, max: 42 },
    lock: { do: "lock", apartments: ["F1-02"], locked: true },
  };
  for (const c of list("COMMANDS")) assert.equal(changeCommandOf(examples[c])?.do, c, c);
  assert.equal(list("COMMANDS").length, 9);
});

test("a change is read again against the closed list", () => {
  assert.deepEqual(changeCommandOf({ do: "run", from: "apartments", title: "x" }), { do: "run", from: "apartments" });
  assert.deepEqual(changeCommandOf({ do: "run", steps: "due" }), { do: "run", steps: "due" });
  assert.deepEqual(changeCommandOf({ do: "run", steps: "due", stop_after: "floor" }), { do: "run", steps: "due", stop_after: "floor" });
  for (const bad of [{ do: "run" }, { do: "run", from: "structure" }, { do: "run", steps: "all" }, { do: "run", steps: "due", stop_after: "walls" }, { do: "run", from: "floor", steps: "due" }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(changeCommandOf({ do: "building", storeys: 4, per_core: 5, corridor: 1.75, mix: [{ name: "1r", share: 40 }, { name: "2r", share: 60 }] }), { do: "building", storeys: 4, per_core: 5, corridor: 1.75, mix: [{ name: "1r", share: 40 }, { name: "2r", share: 60 }] });
  for (const bad of [{ do: "building" }, { do: "building", storeys: 2.5 }, { do: "building", storeys: "4" }, { do: "building", corridor: 0 }, { do: "building", mix: [] }, { do: "building", mix: [{ name: "1r", share: 140 }] }, { do: "building", mix: { "1r": 100 } }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(changeCommandOf({ do: "floor_plan", rank: 2 }), { do: "floor_plan", rank: 2 });
  assert.deepEqual(changeCommandOf({ do: "floor_plan", id: "S1", kind: "subdivision" }), { do: "floor_plan", id: "S1", kind: "subdivision" });
  assert.deepEqual(changeCommandOf({ do: "floor_plan", id: "G2-4", kind: "option" }), { do: "floor_plan", id: "G2-4", kind: "option" });
  for (const bad of [{ do: "floor_plan" }, { do: "floor_plan", rank: 0 }, { do: "floor_plan", rank: 1.5 }, { do: "floor_plan", id: "S1" }, { do: "floor_plan", rank: 1, id: "S1", kind: "subdivision" }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(changeCommandOf({ do: "option", apartment: "F1-02", design: "J7/F1-02/B" }), { do: "option", apartment: "F1-02", design: "J7/F1-02/B" });
  assert.equal(changeCommandOf({ do: "option", apartment: "F1-02" }), null);
  assert.deepEqual(changeCommandOf({ do: "step_setting", step: "apartments", sources: { generated: true }, redo_unlocked: true, tries: 8, collect: 2 }), { do: "step_setting", step: "apartments", sources: { generated: true }, redo_unlocked: true, tries: 8, collect: 2 });
  assert.deepEqual(changeCommandOf({ do: "step_setting", step: "walls", tolerance: 0 }), { do: "step_setting", step: "walls", tolerance: 0 });
  for (const bad of [{ do: "step_setting", step: "floor" }, { do: "step_setting", step: "apartments" }, { do: "step_setting", step: "apartments", sources: { web: true } }, { do: "step_setting", step: "apartments", sources: {} }, { do: "step_setting", step: "apartments", tries: TRIES_MAX + 1 }, { do: "step_setting", step: "apartments", collect: COLLECT_MAX + 1 }, { do: "step_setting", step: "apartments", redo_unlocked: 1 }, { do: "step_setting", step: "walls", tolerance: TOLERANCE_MAX + 1 }, { do: "step_setting", step: "walls" }])
    assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(changeCommandOf({ do: "criterion", id: "max-corners", on: false }), { do: "criterion", id: "max-corners", on: false });
  assert.deepEqual(changeCommandOf({ do: "criterion", id: "max-corners", value: "6", index: 0 }), { do: "criterion", id: "max-corners", value: "6", index: 0 });
  for (const bad of [{ do: "criterion", on: true }, { do: "criterion", id: "x" }, { do: "criterion", id: "x", value: "6" }, { do: "criterion", id: "x", on: true, value: "6", index: 0 }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(changeCommandOf({ do: "lock", apartments: ["F1-02"], locked: false }), { do: "lock", apartments: ["F1-02"], locked: false });
  for (const bad of [{ do: "lock", apartments: [], locked: true }, { do: "lock", apartments: ["F1-02"] }, { do: "lock", apartments: [3], locked: true }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  // nothing outside the list, and no wall or furniture edit
  for (const bad of [null, "run", [], { do: "walls" }, { do: "view", to: "3d" }, { do: "furniture" }]) assert.equal(changeCommandOf(bad), null);
});

test("a card is read with its three lines and its state; a card the page does not know is left out", () => {
  assert.deepEqual(changeCardOf(raw({ command: { do: "run", from: "walls" } })), { id: 1, title: "T", words: "W.", effect: "E.", state: "open", outcome: null, command: RUN_WALLS });
  assert.equal(changeCardOf(raw({ command: { do: "run", from: "walls" }, state: "applied", outcome: "Started: Walls." }))?.state, "applied");
  assert.equal(changeCardOf(raw({ command: { do: "run", from: "walls" }, state: "strange" }))?.state, "open");
  assert.equal(changeCardOf(raw({ command: { do: "run", from: "walls" }, type: "ui" })), null);
  assert.equal(changeCardOf(raw({ command: { do: "run", from: "walls" }, id: 0 })), null);
  assert.equal(changeCardOf(raw({ command: { do: "run", from: "walls" }, effect: "" })), null);
  assert.equal(changeCardOf(raw({ command: { do: "teleport" } })), null);
  // a command's own id (a criterion's line, a floor plan) stays apart from the card's number
  assert.deepEqual(changeCardOf(raw({ id: 4, command: { do: "criterion", id: "max-corners", on: false } }))?.command, { do: "criterion", id: "max-corners", on: false });
  assert.equal(changeCardOf(raw({ id: 4, do: "criterion", on: false })), null);
  // the chat's turn carries them (beside the lines the turn changed in the brief, which keep their name)
  const chat = normChat({ running: false, turns: [{ n: 1, user: "x", state: "done", changes: [], cards: [raw({ command: { do: "run", from: "walls" } }), raw({ id: 2, command: { do: "teleport" } }), raw({ id: 3, command: { do: "step_setting", step: "walls", tolerance: 10 }, state: "dismissed" }), { type: "ui", id: 1, commands: [] }] }] }, "F");
  assert.deepEqual(chat.turns[0].changeCards?.map((c) => [c.id, c.command.do, c.state]), [[1, "run", "open"], [3, "step_setting", "dismissed"]]);
  assert.deepEqual(chat.turns[0].changes, []);
  assert.ok(canApply({ state: "open" }) && canApply({ state: "failed" }));
  assert.ok(!canApply({ state: "applied" }) && !canApply({ state: "dismissed" }) && !canApply({ state: "applying" }));
});

const actions = (log: string[], over: Partial<ChangeActions> = {}): ChangeActions => ({
  run: (c) => (log.push(`run:${"from" in c ? c.from : "due"}`), applied("Started: Walls.")),
  building: (c) => (log.push(`building:${c.storeys}`), applied("Building B3 started.")),
  floor_plan: () => (log.push("floor_plan"), applied("S3 is in use.")),
  option: () => (log.push("option"), applied("In use.")),
  step_setting: async (c) => (log.push(`setting:${c.step}`), applied("Set.")),
  criterion: () => (log.push("criterion"), notApplied("the studio agent is answering")),
  room_type: (c) => (log.push(`cell:${c.row}:${c.column}:${c.apartment}:${c.value}`), applied("Set.")),
  mix_area: (c) => (log.push(`mix:${c.type}:${c.min}/${c.target}/${c.max}`), applied("Set.")),
  lock: () => {
    throw new Error("the server said no");
  },
  ...over,
});

test("a change runs with the page's function of its kind; one that throws did not apply", async () => {
  const log: string[] = [];
  const a = actions(log);
  assert.deepEqual(await runChange(RUN_WALLS, a), applied("Started: Walls."));
  assert.deepEqual(await runChange(TOL, a), applied("Set."));
  assert.deepEqual(await runChange({ do: "criterion", id: "x", on: false }, a), notApplied("the studio agent is answering"));
  assert.deepEqual(await runChange({ do: "lock", apartments: ["F1-02"], locked: true }, a), notApplied("the server said no"));
  assert.deepEqual(await runChange(RUN_WALLS, null), notApplied("the project is no longer open"));
  assert.deepEqual(log, ["run:walls", "setting:walls", "criterion"]);
});

/** A stand-in for the server's `change_card`: the same rule (a start only from open or failed), and what it was told. */
function server(states: Record<number, string>, refuse: number[] = []) {
  const told: string[] = [];
  const act = async (_f: string, id: number, what: string, words?: string): Promise<{ started?: boolean }> => {
    told.push(`${id}:${what}${words ? `:${words}` : ""}`);
    if (what === "start") {
      if (states[id] !== "open" && states[id] !== "failed") throw new Error("this change was applied already");
      if (refuse.includes(id)) {
        states[id] = "failed";
        return { started: false };
      }
      states[id] = "applying";
      return { started: true };
    }
    if (what === "dismiss") states[id] = "dismissed";
    else states[id] = what;
    return {};
  };
  return { told, act };
}
const hostOf = (log: string[], wait: string | null = null, over: Partial<ChangeActions> = {}): ChangeHost => ({ folder: "F", wait, run: (c) => runChange(c, actions(log, over)) });

test("Apply asks the server first, runs the change on the page and tells what happened", async () => {
  forgetChanges();
  const log: string[] = [];
  const states: Record<number, string> = { 1: "open" };
  const s = server(states);
  let reads = 0;
  const r = await applyCards("F", [card(1, TOL)], { act: s.act, host: () => hostOf(log), changed: () => void reads++ });
  assert.deepEqual(r, { applied: 1, stopped: null });
  assert.deepEqual(s.told, ["1:start", "1:applied:Set."]);
  assert.deepEqual(log, ["setting:walls"]);
  assert.equal(states[1], "applied");
  assert.equal(reads, 1);
  assert.equal(changeBusy("F", 1), false);
});

test("a card that was applied is never run again: the server refuses the start and the page's function is not called", async () => {
  forgetChanges();
  const log: string[] = [];
  const s = server({ 1: "applied" });
  // the page still holds the card as open (an old poll, a second tab): it asks, and is refused
  const r = await applyCards("F", [card(1, TOL)], { act: s.act, host: () => hostOf(log) });
  assert.deepEqual(r, { applied: 0, stopped: "this change was applied already" });
  assert.deepEqual(log, []);
  assert.deepEqual(s.told, ["1:start"]);
  // a card the page already shows as applied, dismissed or applying is not even asked for
  const s2 = server({ 2: "applied", 3: "dismissed", 4: "applying" });
  const r2 = await applyCards("F", [card(2, TOL, { state: "applied" }), card(3, TOL, { state: "dismissed" }), card(4, TOL, { state: "applying" })], { act: s2.act, host: () => hostOf(log) });
  assert.deepEqual(r2, { applied: 0, stopped: null });
  assert.deepEqual(s2.told, []);
  assert.deepEqual(log, []);
});

test("the project no longer takes the change: the server marks it failed and the page runs nothing", async () => {
  forgetChanges();
  const log: string[] = [];
  const states: Record<number, string> = { 1: "open", 2: "open" };
  const s = server(states, [1]);
  const r = await applyCards("F", [card(1, TOL), card(2, RUN_WALLS)], { act: s.act, host: () => hostOf(log) });
  assert.deepEqual(r, { applied: 0, stopped: "the project no longer takes this change" });
  assert.deepEqual(log, []);
  assert.equal(states[2], "open");
});

test("Apply all runs the cards in their order and stops at the first that does not apply", async () => {
  forgetChanges();
  const log: string[] = [];
  const states: Record<number, string> = { 1: "open", 2: "open", 3: "open", 4: "open" };
  const s = server(states);
  let pauses = 0;
  const cards = [card(1, TOL), card(2, { do: "building", storeys: 4 }), card(3, { do: "criterion", id: "x", on: false }), card(4, RUN_WALLS)];
  const r = await applyCards("F", cards, { act: s.act, host: () => hostOf(log), settle: async () => void pauses++ });
  assert.deepEqual(r, { applied: 2, stopped: "the studio agent is answering" });
  assert.deepEqual(log, ["setting:walls", "building:4", "criterion"]);
  assert.deepEqual(s.told, ["1:start", "1:applied:Set.", "2:start", "2:applied:Building B3 started.", "3:start", "3:failed:the studio agent is answering"]);
  assert.deepEqual(states, { 1: "applied", 2: "applied", 3: "failed", 4: "open" });
  assert.equal(pauses, 2);
  // Try again on the failed one, then the rest
  const r2 = await applyCards("F", [card(3, { do: "criterion", id: "x", on: false }, { state: "failed" }), cards[3]], { act: s.act, host: () => hostOf(log, null, { criterion: () => applied("Off.") }) });
  assert.deepEqual(r2, { applied: 2, stopped: null });
  assert.deepEqual(states, { 1: "applied", 2: "applied", 3: "applied", 4: "applied" });
});

test("while a run is going the cards wait: nothing is asked and nothing runs", async () => {
  forgetChanges();
  const log: string[] = [];
  const s = server({ 1: "open" });
  const r = await applyCards("F", [card(1, RUN_WALLS)], { act: s.act, host: () => hostOf(log, "Waits until the run has ended.") });
  assert.deepEqual(r, { applied: 0, stopped: "Waits until the run has ended." });
  assert.deepEqual(s.told, []);
  assert.deepEqual(log, []);
  // a run card started the run: the cards after it wait
  let wait: string | null = null;
  const states: Record<number, string> = { 1: "open", 2: "open" };
  const s2 = server(states);
  const r2 = await applyCards("F", [card(1, RUN_WALLS), card(2, TOL)], { act: s2.act, host: () => hostOf(log, wait, { run: () => ((wait = "Waits until the run has ended."), applied("Started: Walls.")) }) });
  assert.deepEqual(r2, { applied: 1, stopped: "Waits until the run has ended." });
  assert.deepEqual(states, { 1: "applied", 2: "open" });
  // another project's page, or none
  assert.equal((await applyCards("G", [card(1, RUN_WALLS)], { act: s.act, host: () => hostOf(log) })).stopped, "The project is not open in this page.");
  assert.equal((await applyCards("F", [card(1, RUN_WALLS)], { act: s.act, host: () => null })).stopped, "The project is not open in this page.");
});

test("the page says why the cards wait, for its own project only", () => {
  forgetChanges();
  assert.equal(changeWait("F"), "The project is not open in this page.");
  setChangeHost({ folder: "F", wait: null, run: async () => applied("x") });
  assert.equal(changeWait("F"), null);
  assert.equal(changeWait("G"), "The project is not open in this page.");
  setChangeHost({ folder: "F", wait: "Waits until the run has ended.", run: async () => applied("x") });
  assert.equal(changeWait("F"), "Waits until the run has ended.");
  setChangeHost(null);
  assert.equal(changeWait("F"), "The project is not open in this page.");
});

test("the card's states as they are drawn", () => {
  const view = (c: ChangeCard, wait: string | null = null, busy = false) => renderToStaticMarkup(createElement(ChangeCardView, { card: c, wait, busy, onApply: () => undefined, onNotNow: () => undefined }));
  const open = view(card(7, { do: "building", storeys: 4 }, { title: "Set the storeys to 4", words: "Storeys 3 to 4.", effect: "Starts building B3, a copy of B2." }));
  assert.match(open, /class="sn-archive sn-change s-open" data-change="7"/);
  assert.match(open, /Change · Building/);
  assert.match(open, /<p class="sn-options-q">Set the storeys to 4<\/p><p class="sn-archive-note">Storeys 3 to 4\.<\/p><p class="sn-archive-note">Starts building B3, a copy of B2\.<\/p>/);
  assert.match(open, /st-btn--primary[^>]*>Apply<\/button>/);
  assert.match(open, />Not now<\/button>/);
  assert.doesNotMatch(open, /disabled/);
  // while a run is going: why it waits, Apply off, Not now still on
  const waits = view(card(7, RUN_WALLS), "Waits until the run has ended.");
  assert.match(waits, /st-btn--primary" disabled=""[^>]*>Apply<\/button>/);
  assert.match(waits, /<span class="sn-archive-sum">Waits until the run has ended\.<\/span>/);
  assert.doesNotMatch(waits, /st-btn--ghost" disabled/);
  // being applied: no buttons
  const busy = view(card(7, RUN_WALLS), null, true);
  assert.match(busy, /s-applying/);
  assert.match(busy, /Applying \.\.\./);
  assert.doesNotMatch(busy, /<button/);
  assert.doesNotMatch(view(card(7, RUN_WALLS, { state: "applying" })), /<button/);
  // applied: a check and what happened, no button (it cannot be applied twice)
  const done = view(card(7, RUN_WALLS, { state: "applied", outcome: "Started: Walls. The Run bar shows how far it is." }));
  assert.match(done, /s-applied/);
  assert.match(done, /<p class="sn-archive-state s-done sn-change-done"><svg[^>]*>.*<\/svg><span>Started: Walls\. The Run bar shows how far it is\.<\/span><\/p>/);
  assert.doesNotMatch(done, /<button/);
  assert.doesNotMatch(view(card(7, RUN_WALLS, { state: "applied", outcome: "x" }), null, true), /<button|Applying/);
  // not now
  const no = view(card(7, RUN_WALLS, { state: "dismissed" }));
  assert.match(no, /s-dismissed/);
  assert.match(no, /<p class="sn-archive-state">Not now\.<\/p>/);
  assert.doesNotMatch(no, /<button/);
  // failed: the reason and Try again
  const failed = view(card(7, RUN_WALLS, { state: "failed", outcome: "every step is up to date, so there is nothing to run" }));
  assert.match(failed, /<p class="sn-invalid">Not applied: every step is up to date, so there is nothing to run<\/p>/);
  assert.match(failed, />Try again<\/button>/);
  assert.match(failed, />Not now<\/button>/);
  // the look is ui's: no colour and no font of its own
  for (const html of [open, waits, busy, done, no, failed]) assert.doesNotMatch(html, /style=|#[0-9a-fA-F]{3,6}\b|font-family/);
  const src = readFileSync(new URL("../src/ui/ChangeCards.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|font-family|rgb\(/);
});

test("the cards of a turn: Apply all only for more than one open card", () => {
  forgetChanges();
  setChangeHost({ folder: "F", wait: null, run: async () => applied("x") });
  const deps = { act: async () => ({}) };
  const two = renderToStaticMarkup(createElement(ChangeCards, { cards: [card(1, TOL), card(2, RUN_WALLS), card(3, RUN_WALLS, { state: "applied", outcome: "Started." })], folder: "F", deps }));
  assert.match(two, /sn-confirm-all[^>]*>Apply all 2<\/button>/);
  assert.equal((two.match(/data-change=/g) ?? []).length, 3);
  const one = renderToStaticMarkup(createElement(ChangeCards, { cards: [card(1, TOL), card(3, RUN_WALLS, { state: "applied", outcome: "Started." })], folder: "F", deps }));
  assert.doesNotMatch(one, /Apply all/);
  assert.equal(renderToStaticMarkup(createElement(ChangeCards, { cards: [], folder: "F", deps })), "");
  // a run is going: every open card says why it waits, and Apply all is off
  setChangeHost({ folder: "F", wait: "Waits until the run has ended.", run: async () => applied("x") });
  const waits = renderToStaticMarkup(createElement(ChangeCards, { cards: [card(1, TOL), card(2, RUN_WALLS)], folder: "F", deps }));
  assert.equal((waits.match(/Waits until the run has ended\./g) ?? []).length >= 2, true);
  assert.match(waits, /sn-confirm-all" disabled=""/);
  forgetChanges();
});

test("a step setting becomes the card's own settings; a lock changes only what is not so already", () => {
  const now = DEFAULT_PIPELINE;
  const walls = settingsAfter(now, { do: "step_setting", step: "walls", tolerance: 10 });
  assert.ok(typeof walls !== "string" && walls.walls.tolerance === 10 && walls.apartments === now.apartments);
  const ap = settingsAfter(now, { do: "step_setting", step: "apartments", sources: { generated: true, stretched: false }, redo_unlocked: true, tries: 8 });
  assert.ok(typeof ap !== "string");
  if (typeof ap !== "string") {
    assert.deepEqual(ap.apartments.sources, ["archive", "project", "generated"]);
    assert.equal(ap.apartments.place, "unlocked");
    assert.deepEqual(ap.apartments.generator, { tries: 8, collect: 1 });
    assert.deepEqual(ap.apartments.mix, now.apartments.mix);
    assert.equal(ap.walls, now.walls);
  }
  assert.deepEqual(DEFAULT_PIPELINE.apartments.sources, ["archive", "stretched", "project"], "the settings given are not changed in place");
  assert.equal(settingsAfter(now, { do: "step_setting", step: "apartments", sources: { archive: false, stretched: false, project: false } }), "at least one source must stay on");
  const off = settingsAfter({ ...now, apartments: { ...now.apartments, place: "unlocked" } }, { do: "step_setting", step: "apartments", redo_unlocked: false });
  assert.ok(typeof off !== "string" && off.apartments.place === "missing");
  const marks = { "F1-01": { locked: true }, "F1-02": { locked: false } };
  assert.deepEqual(lockTargets(["F1-01", "F1-02", "F1-03"], true, marks), ["F1-02", "F1-03"]);
  assert.deepEqual(lockTargets(["F1-01", "F1-02", "F1-03"], false, marks), ["F1-01"]);
  assert.deepEqual(lockTargets(["F1-01"], true, marks), []);
  assert.equal(listWords(["Floor"]), "Floor");
  assert.equal(listWords(["Apartments", "Walls"]), "Apartments and Walls");
  assert.equal(listWords(["Floor", "Apartments", "Walls"]), "Floor, Apartments and Walls");
});

test("a result is applied with its line, or not applied with the reason", () => {
  const a: ChangeResult = applied("Done.");
  const b: ChangeResult = notApplied("why");
  assert.deepEqual([a, b], [{ ok: true, words: "Done." }, { ok: false, why: "why" }]);
});

test("a cell of the table Room types and the areas of an apartment type: read against the closed list, run by the page", async () => {
  const cell = { do: "room_type", row: "type-wc", column: "count", apartment: "4r", value: "1" };
  assert.deepEqual(changeCommandOf(cell), cell);
  for (const bad of [{ ...cell, column: "facade" }, { ...cell, value: 1 }, { ...cell, row: "" }, { do: "room_type", row: "type-wc", column: "count", value: "1" }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  // the full regulation set: a count for every apartment size at once, and a zone type's tick (the column Allowed)
  for (const zone of [{ do: "room_type", row: "loggia", column: "count", apartment: "all", value: "1" }, { do: "room_type", row: "storage-room", column: "allowed", apartment: "all", value: "[x]" }]) assert.deepEqual(changeCommandOf(zone), zone);
  const mix = { do: "mix_area", type: "4r", min: 85, target: 88, max: 90 };
  assert.deepEqual(changeCommandOf(mix), mix);
  for (const bad of [{ ...mix, min: 89 }, { ...mix, target: 88.5 }, { ...mix, max: undefined }, { ...mix, type: 4 }]) assert.equal(changeCommandOf(bad), null, JSON.stringify(bad));
  // a line the project does not hold yet is added by its card: the command says so
  assert.deepEqual(changeCommandOf({ do: "criterion", id: "apartment-living-area", on: true, add: true }), { do: "criterion", id: "apartment-living-area", on: true, add: true });
  assert.deepEqual(changeCommandOf({ do: "criterion", id: "apartment-living-area", value: "42.5 m²", index: 1, add: true }), { do: "criterion", id: "apartment-living-area", value: "42.5 m²", index: 1, add: true });
  assert.deepEqual(changeCommandOf({ do: "criterion", id: "max-corners", on: true, add: false }), { do: "criterion", id: "max-corners", on: true });
  const log: string[] = [];
  const a = actions(log);
  assert.deepEqual(await runChange(changeCommandOf(cell)!, a), applied("Set."));
  assert.deepEqual(await runChange(changeCommandOf(mix)!, a), applied("Set."));
  assert.deepEqual(log, ["cell:type-wc:count:4r:1", "mix:4r:85/88/90"]);
  // such a card draws its name, before and after and its source as a criteria card does
  const c = changeCardOf({ type: "change", id: 7, title: "t", words: "w", effect: "e", state: "open", command: mix, name: "4 room apartments, area (min / target / max)", before: "80 / 93 / 100 m²", after: "85 / 88 / 90 m²", source: { document: "WFB 2023 (Bavaria)", rule: "12.2", words: "Four rooms: living area at most 90 m²" }, group: 7 });
  assert.deepEqual([c?.name, c?.before, c?.after, c?.source?.rule, c?.group], ["4 room apartments, area (min / target / max)", "80 / 93 / 100 m²", "85 / 88 / 90 m²", "12.2", 7]);
});
