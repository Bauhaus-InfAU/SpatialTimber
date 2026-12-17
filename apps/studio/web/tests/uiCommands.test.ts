// What the studio agent sets up on the screen (studio/uiCommands.ts): the closed list as the page reads it, each card run
// exactly once (a reload, a second poll, a first visit, a store that fails), the order of a run, the notes of what was
// not done, the zoom levels' factor and what the page says it shows. Pure. The lists are the server's (uicmd.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DONE, UI_LOOKS, UI_PANELS, UI_SECTIONS, UI_VIEWS, UI_ZOOMS, briefSectionOf, commandOf, failOf, forgetUi, keepResults, levelFactor, notDone, onUiCards, onUiResults, readKept, runCommands, screenMeasures, sentRange, takeNew, uiCardOf, uiCardsSeen, uiStoreKey } from "../src/studio/uiCommands";
import type { KeyStore, UiActions, UiCard, UiCommand } from "../src/studio/uiCommands";
import { askStorey, setStoreyTaker, storeyShown, storeysTaken, tellStorey } from "../src/site/storeyAsk";

const store = (): KeyStore & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const card = (id: number, ...commands: UiCommand[]): UiCard => ({ id, commands });
const view3d: UiCommand = { do: "view", to: "3d", words: "Switched to 3D" };

test("the page's lists are the server's", () => {
  const py = readFileSync(new URL("../../server/src/stc_studio/uicmd.py", import.meta.url), "utf8");
  const list = (name: string) => [...(new RegExp(`^${name} = \\(([^)]*)\\)`, "m").exec(py)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list("VIEWS"), [...UI_VIEWS]);
  assert.deepEqual(list("ZOOMS"), [...UI_ZOOMS]);
  assert.deepEqual(list("PANELS"), [...UI_PANELS]);
  assert.deepEqual(list("SECTIONS"), [...UI_SECTIONS]);
  assert.deepEqual(list("LOOKS"), [...UI_LOOKS]);
  // every command of the server's list is read here, and nothing else
  for (const c of list("COMMANDS")) assert.ok(["view", "floor", "zoom", "select", "panel", "performance", "options", "analysis"].includes(c), c);
  assert.equal(list("COMMANDS").length, 8);
});

test("a command is read against the closed list; anything else is dropped", () => {
  assert.deepEqual(commandOf({ do: "view", to: "3d", words: "Switched to 3D" }), view3d);
  assert.equal(commandOf({ do: "view", to: "map", words: "x" }), null);
  assert.equal(commandOf({ do: "view", to: "3d" }), null);                       // no words: not the server's
  assert.deepEqual(commandOf({ do: "floor", to: 2, words: "Showing floor 2" }), { do: "floor", to: 2, words: "Showing floor 2" });
  assert.deepEqual(commandOf({ do: "floor", to: "all", words: "w" }), { do: "floor", to: "all", words: "w" });
  assert.equal(commandOf({ do: "floor", to: 0, words: "w" }), null);
  assert.equal(commandOf({ do: "floor", to: 1.5, words: "w" }), null);
  assert.equal(commandOf({ do: "zoom", to: "closer", words: "w" }), null);
  assert.deepEqual(commandOf({ do: "select", none: true, words: "w" }), { do: "select", none: true, words: "w" });
  assert.deepEqual(commandOf({ do: "select", apartments: ["F1-03"], words: "w" }), { do: "select", apartments: ["F1-03"], words: "w" });
  assert.deepEqual(commandOf({ do: "select", apartment: "F2-04", room: { key: "B", name: "Living room" }, design: "D3", words: "w" }), { do: "select", apartment: "F2-04", room: { key: "B", name: "Living room" }, design: "D3", words: "w" });
  assert.equal(commandOf({ do: "select", apartments: [], words: "w" }), null);
  assert.deepEqual(commandOf({ do: "panel", panel: "brief", open: true, section: "criteria", words: "w" }), { do: "panel", panel: "brief", open: true, section: "criteria", words: "w" });
  assert.equal(commandOf({ do: "panel", panel: "tasks", open: true, words: "w" }), null);
  assert.deepEqual(commandOf({ do: "performance", measure: "daylight-depth", on: true, range: [0.5, 0.8], name: "Daylight", words: "w" }), { do: "performance", measure: "daylight-depth", on: true, range: [0.5, 0.8], name: "Daylight", words: "w" });
  assert.equal(commandOf({ do: "performance", measure: null, on: true, words: "w" }), null);
  assert.deepEqual(commandOf({ do: "performance", measure: null, on: false, words: "w" }), { do: "performance", measure: null, on: false, words: "w" });
  assert.deepEqual(commandOf({ do: "options", show: "table", words: "w" }), { do: "options", show: "table", words: "w" });
  // a later kind (one that changes the project) is not run by a page that does not know it
  assert.equal(commandOf({ do: "storeys", to: 4, words: "Set the storeys to 4" }), null);
  assert.deepEqual(uiCardOf({ type: "ui", id: 3, commands: [{ do: "view", to: "3d", words: "Switched to 3D" }, { do: "storeys", to: 4, words: "x" }] }), card(3, view3d));
  assert.equal(uiCardOf({ type: "settings", id: 3, commands: [] }), null);
  assert.equal(uiCardOf({ type: "ui", id: "3", commands: [] }), null);
  assert.equal(briefSectionOf("programme"), "mix");
  assert.equal(briefSectionOf("criteria"), "criteria");
});

test("a card is taken once: not at a second poll, not after a reload, not in a second tab", () => {
  forgetUi();
  const s = store();
  // the first sight of a project: what is there is old, nothing runs
  assert.deepEqual(takeNew("p", [card(1, view3d), card(2, view3d)], s), []);
  assert.equal(readKept("p", s)?.done, 2);
  // a new card runs once
  assert.deepEqual(takeNew("p", [card(1, view3d), card(2, view3d), card(3, view3d)], s).map((c) => c.id), [3]);
  assert.deepEqual(takeNew("p", [card(1, view3d), card(2, view3d), card(3, view3d)], s), []);
  // a reload: this page's memory is gone, the browser's store is not
  forgetUi();
  assert.deepEqual(takeNew("p", [card(3, view3d)], s), []);
  // two new ones come in their order
  assert.deepEqual(takeNew("p", [card(5, view3d), card(4, view3d), card(3, view3d)], s).map((c) => c.id), [4, 5]);
  // another project has its own count
  assert.deepEqual(takeNew("q", [], s), []);
  assert.deepEqual(takeNew("q", [card(1, view3d)], s).map((c) => c.id), [1]);
  assert.ok(s.m.has(uiStoreKey("p")) && s.m.has(uiStoreKey("q")));
});

test("a project without cards yet: the first card that comes runs; ids that start again are taken as seen first", () => {
  forgetUi();
  const s = store();
  assert.deepEqual(takeNew("p", [], s), []);
  assert.deepEqual(takeNew("p", [card(1, view3d)], s).map((c) => c.id), [1]);
  // the project's folder made anew: its ids start again below what was kept; nothing old is run, the next one is
  writeAll(s, "p", 9);
  forgetUi();
  assert.deepEqual(takeNew("p", [card(1, view3d), card(2, view3d)], s), []);
  assert.deepEqual(takeNew("p", [card(1, view3d), card(2, view3d), card(3, view3d)], s).map((c) => c.id), [3]);
});
function writeAll(s: KeyStore, folder: string, done: number) {
  s.setItem(uiStoreKey(folder), JSON.stringify({ done, fails: {} }));
}

test("a store that fails (private mode): this page's memory keeps the count, nothing runs twice, nothing throws", () => {
  forgetUi();
  const broken: KeyStore = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.deepEqual(takeNew("p", [], broken), []);
  assert.deepEqual(takeNew("p", [card(1, view3d)], broken).map((c) => c.id), [1]);
  assert.deepEqual(takeNew("p", [card(1, view3d)], broken), []);
  keepResults("p", 1, [notDone("no plan")], broken);
  assert.equal(failOf("p", 1, 0, broken), "no plan");
  // a store with rubbish in it reads as nothing kept
  forgetUi();
  const s = store();
  s.setItem(uiStoreKey("p"), "{not json");
  assert.equal(readKept("p", s), null);
});

test("the poll hands new cards to the page only while a page listens, and once", () => {
  forgetUi();
  const s = store();
  const got: number[] = [];
  // nobody listens: nothing is taken, so the card is not lost
  uiCardsSeen("p", [], s);
  assert.equal(readKept("p", s), null);
  const stop = onUiCards((_folder, cards) => got.push(...cards.map((c) => c.id)));
  uiCardsSeen("p", [], s);
  uiCardsSeen("p", [card(1, view3d)], s);
  uiCardsSeen("p", [card(1, view3d)], s);
  uiCardsSeen("p", [card(1, view3d), card(2, view3d)], s);
  assert.deepEqual(got, [1, 2]);
  stop();
  uiCardsSeen("p", [card(1, view3d), card(2, view3d), card(3, view3d)], s);
  assert.deepEqual(got, [1, 2]);
});

test("the commands run in their order with the page's actions of that moment; one that cannot run says why and the rest still run", async () => {
  const log: string[] = [];
  let n = 0;
  const actions = (): UiActions => {
    const mine = ++n;   // asked again for every command
    return {
      view: (c) => (log.push(`view ${c.to} #${mine}`), DONE),
      floor: (c) => (log.push(`floor ${c.to} #${mine}`), notDone("the plan is not shown")),
      zoom: () => { throw new Error("no canvas"); },
      select: async (c) => (log.push(`select ${"none" in c ? "none" : "some"} #${mine}`), DONE),
      panel: (c) => (log.push(`panel ${c.panel} ${c.open}`), DONE),
      performance: async (c) => (log.push(`performance ${c.measure}`), DONE),
      options: (c) => (log.push(`options ${c.show}`), DONE),
      analysis: (c) => (log.push(`analysis ${c.on} ${c.rule}`), DONE),
    };
  };
  let settled = 0;
  const out = await runCommands(
    [view3d, { do: "floor", to: 2, words: "w" }, { do: "zoom", to: "rooms", words: "w" }, { do: "select", none: true, words: "w" }, { do: "panel", panel: "brief", open: false, words: "w" }, { do: "performance", measure: "daylight-depth", on: true, words: "w" }, { do: "options", show: "table", words: "w" }],
    actions,
    async () => void settled++,
  );
  assert.deepEqual(log, ["view 3d #1", "floor 2 #2", "select none #4", "panel brief false", "performance daylight-depth", "options table"]);
  assert.deepEqual(out, [DONE, notDone("the plan is not shown"), notDone("no canvas"), DONE, DONE, DONE, DONE]);
  assert.equal(settled, 6);
  // the project closed meanwhile: nothing runs, and each line says so
  assert.deepEqual(await runCommands([view3d], () => null), [notDone("the project is no longer open")]);
});

test("what was not done is kept with its reason and told to the chat's lines", () => {
  forgetUi();
  const s = store();
  takeNew("p", [], s);
  let told = 0;
  const stop = onUiResults(() => void told++);
  keepResults("p", 4, [DONE, notDone("the plan is not shown")], s);
  assert.equal(failOf("p", 4, 0, s), null);
  assert.equal(failOf("p", 4, 1, s), "the plan is not shown");
  assert.equal(failOf("p", 3, 1, s), null);
  assert.equal(told, 1);
  assert.equal(readKept("p", s)?.done, 4);
  stop();
  // after a reload the note is still there
  forgetUi();
  assert.equal(failOf("p", 4, 1, s), "the plan is not shown");
});

test("the factor into a zoom level: 1 when the plan stands in it, else to a place well inside it", () => {
  const thr = { rooms: 22.4, furniture: 64 };
  assert.equal(levelFactor("apartments", 10, thr), 1);
  assert.equal(levelFactor("rooms", 40, thr), 1);
  assert.equal(levelFactor("furniture", 90, thr), 1);
  const inLevel = (ppm: number) => (ppm >= thr.furniture ? "furniture" : ppm >= thr.rooms ? "rooms" : "apartments");
  for (const from of [8, 20, 23, 40, 62, 66, 200]) {
    for (const to of ["apartments", "rooms", "furniture"] as const) {
      const ppm = from * levelFactor(to, from, thr);
      assert.equal(inLevel(ppm), to, `${from} to ${to}: ${ppm}`);
      // and beyond the band either way, so the level shown does change
      if (to === "apartments") assert.ok(ppm < thr.rooms * 0.92);
      if (to === "furniture") assert.ok(ppm >= thr.furniture * 1.08);
      if (to === "rooms") assert.ok(ppm >= thr.rooms * 1.08 && ppm < thr.furniture * 0.92);
    }
  }
  assert.equal(levelFactor("rooms", 0, thr), 1);
});

test("the measures the page says it can show, and a range as it is sent", () => {
  const units = (values: number[], more: object = {}) => ({ unit: "room", units: "rooms", kind: "number", from: null, whole: false, percent: false, value_unit: "m", worse: null, finding: null, yes: null, no: null, compare: "value", target: null, values: values.map((value, i) => ({ apartment: "F1-01", room: { key: String(i), name: "Room" }, value })), ...more }) as never;
  const rows = [
    { id: "daylight-depth", title: "Daylight depth.", units: units([0.2, 0.9], { percent: true }), overlay: true },
    { id: "other", title: "Something else. ", units: null, overlay: true },
    { id: "text-only", title: "Only words", units: null, overlay: false },
  ];
  // only the panel's named analyses are told, and the measure kept now
  assert.deepEqual(screenMeasures(rows, { "daylight-depth": "Daylight" }).map((m) => m.id), ["daylight-depth"]);
  assert.deepEqual(screenMeasures(rows, { "daylight-depth": "Daylight" }, [], "other").map((m) => m.id), ["daylight-depth", "other"]);
  assert.deepEqual(screenMeasures(rows, { "daylight-depth": "Daylight", "text-only": "Words" }).map((m) => m.id), ["daylight-depth"]);
  const ms = screenMeasures(rows, { "daylight-depth": "Daylight", other: "Something else" });
  assert.deepEqual(ms.map((m) => [m.id, m.name]), [["daylight-depth", "Daylight"], ["other", "Something else"]]);
  assert.ok(ms[0].lo !== undefined && ms[0].hi !== undefined && ms[0].lo <= 0.2 && ms[0].hi >= 0.9);
  assert.equal(ms[0].unit, "a share: 0.5 is 50 %");
  assert.equal(ms[1].lo, undefined);
  // without an answer: the panel's analyses by name, without values
  assert.deepEqual(screenMeasures(null, { a: "A" }, ["a", "b"]), [{ id: "a", name: "A" }, { id: "b", name: "b" }]);
  assert.deepEqual(sentRange([0.5, 0.8], ms[0]), [0.5, 0.8]);
  assert.deepEqual(sentRange([0.5, Infinity], { id: "x", name: "X", lo: 0, hi: 1 }), [0.5, 1]);
  assert.equal(sentRange([0.5, Infinity], { id: "x", name: "X" }), null);
  assert.equal(sentRange(null, ms[0]), null);
});

test("the 3D view's storey picker is asked only while the scene takes picks", () => {
  assert.equal(askStorey(2), "the 3D view shows no storeys now");
  assert.equal(storeyShown(), null);
  const picked: (number | "all")[] = [];
  const take = (f: number | "all") => (f !== "all" && f > 3 ? "the 3D view shows 3 storeys" : (picked.push(f), null));
  setStoreyTaker(take);
  tellStorey("all");
  assert.equal(storeysTaken(), true);
  assert.equal(askStorey(2), null);
  assert.equal(askStorey("all"), null);
  assert.equal(askStorey(4), "the 3D view shows 3 storeys");
  assert.deepEqual(picked, [2, "all"]);
  tellStorey(2);
  assert.equal(storeyShown(), 2);
  // another scene's leaving does not take this one's taker away
  setStoreyTaker(null, () => null);
  assert.equal(storeysTaken(), true);
  setStoreyTaker(null, take);
  assert.equal(storeysTaken(), false);
  assert.equal(storeyShown(), null);
});
