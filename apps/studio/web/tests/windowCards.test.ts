// The windows an agent suggests, on a card (H158, step W4 of WINDOWS.md sections 3 and 7; studio/windowCards.ts,
// studio/cardActs.ts, ui/WindowCards.tsx, the card step of ui/WindowsLayer.tsx): a job's windows cards placed at the job's
// end among the chat's messages; the card drawn with its picture, Apply per plan and Not now; the architect's Apply (the
// server's answer told through `cardActed`) takes the windows the card placed into the canvas's timeline once, so
// Ctrl+Z removes them (saved through `windows_edit`) and Ctrl+Y puts them again with their ids; Not now, another part's
// card, another project and a card applied before add no step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import type { CanvasModel } from "../src/studio/anchor";
import { cardActed } from "../src/studio/cardActs";
import type { PartCard } from "../src/studio/contract";
import type { LayerKey, LayerView } from "../src/studio/layers";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { cardOfWindow, normWindowCards, placeWindowCards } from "../src/studio/windowCards";
import type { WindowJobCard } from "../src/studio/windowCards";
import { applyOps } from "../src/studio/windows";
import type { BuildingLike, Win, WinOp } from "../src/studio/windows";
import { WindowCardView } from "../src/ui/WindowCards";
import type { WindowCardsCtl } from "../src/ui/WindowCards";
import { resetWindows, setWindows, takeCardStep, windowsLayer, windowsNow, windowsSaved } from "../src/ui/WindowsLayer";

const here = path.dirname(fileURLToPath(import.meta.url));
const GOLD = JSON.parse(readFileSync(path.join(here, "fixtures", "windows", "cases.json"), "utf8")) as { buildings: { building: BuildingLike }[] };
const BUILDING = GOLD.buildings[0].building;

// ── the stand-in server: `windows` answers its list, `windows_edit` applies the steps by the same rules ──

type Call = { name: string; body: { ops?: WinOp[] } };
let calls: Call[] = [];
let server: { windows: Win[]; next: number } = { windows: [], next: 1 };
globalThis.fetch = (async (url: string, init?: { body?: string }) => {
  const name = String(url).split("/").pop()!;
  const body = init?.body ? JSON.parse(init.body) : {};
  calls.push({ name, body });
  if (name === "windows_edit") {
    const r = applyOps(BUILDING, server, body.ops, "2026-10-28T11:00:00");
    server = { windows: r.windows, next: r.next };
  }
  return new Response(JSON.stringify({ building: "B1", fixed: true, floors: 3, windows: server.windows, next: server.next, steps: 0 }), { status: 200 });
}) as typeof fetch;
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((ok) => setTimeout(ok, 0));
  await windowsSaved();
  for (let i = 0; i < 4; i++) await new Promise((ok) => setTimeout(ok, 0));
};

function view(): LayerView {
  const model = { layouts: [0, 1, 2].map((floor) => ({ floor, units: [], corridors: [] })), offset: 20, apartments: [], shown: {}, box: null } as unknown as CanvasModel;
  return {
    model, settings: DEFAULT_SETTINGS, subdivision: "S1", selection: [], tool: "select", size: { w: 1600, h: 1000 }, detail: 1, folder: "F",
    worldOf: (e) => ({ x: e.clientX / 50, y: e.clientY / 50 }),
    toScreen: (p) => ({ x: p.x * 50, y: p.y * 50 }),
    u: (px) => px / 50,
    building: BUILDING,
    claimPress: () => undefined,
    setCursor: () => undefined,
  };
}
const key = (k: string, over: Partial<LayerKey> = {}): LayerKey => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: () => undefined, ...over });
const W = (id: string, from: number, to: number, by: unknown = "architect"): Win => ({ id, floor: 1, side: "S", line: -16, from, to, sill_m: null, head_m: null, by });
const ids = () => (windowsNow().loaded?.windows ?? []).map((w) => w.id);

function fresh(onPage: Win[], onServer: Win[]): void {
  resetWindows();
  calls = [];
  server = { windows: onServer, next: 1 + Math.max(0, ...onServer.map((w) => Number(w.id.slice(1)))) };
  setWindows({ key: "F|S1", folder: "F", subdivision: "S1", building: "B1", fixed: true, windows: onPage, next: 1 + Math.max(0, ...onPage.map((w) => Number(w.id.slice(1)))) });
}

const card = (over: Partial<PartCard> = {}): PartCard => ({
  id: "O3", type: "part", part: "windows", turn: null, title: "J7 suggests windows for floor 1: plan A, plan B", text: "Plan A: 2 windows.",
  actions: [{ key: "apply_a", label: "Apply plan A" }, { key: "apply_b", label: "Apply plan B" }], state: "done", picture_url: "/api/studio/card_picture?card=O3&key=picture",
  acted: { action: "apply_a", label: "Apply plan A", at: "2026-10-28T11:00:00", words: "placed 2 windows on floor 1 of B1 (W5 to W6)." }, problem: null, ...over,
});

// ── the card step on the canvas's timeline ──

test("The architect's Apply: the card's windows come in as one step; Ctrl+Z removes them (saved), Ctrl+Y puts them again with their ids", async () => {
  const mine = [W("W5", 4, 6, { card: "O3" }), W("W6", 9, 11, { card: "O3" })];
  fresh([W("W1", -13, -11)], [W("W1", -13, -11), ...mine]);
  cardActed("F", { card: card() });
  await settle();
  assert.deepEqual(ids(), ["W1", "W5", "W6"], "the server's windows read again");
  assert.equal(windowsNow().undos, 1, "one step for the card");
  const v = view();
  assert.equal(windowsLayer.onKey!(key("z", { ctrlKey: true }), v), true);
  assert.deepEqual(ids(), ["W1"]);
  await settle();
  const edit = calls.filter((c) => c.name === "windows_edit");
  assert.deepEqual(edit.map((c) => c.body.ops), [[{ op: "remove", id: "W5" }, { op: "remove", id: "W6" }]], "the removal saved at once");
  assert.deepEqual(server.windows.map((w) => w.id), ["W1"]);
  assert.equal(windowsLayer.onKey!(key("y", { ctrlKey: true }), v), true);
  await settle();
  assert.deepEqual(server.windows.map((w) => [w.id, w.from, w.to]), [["W1", -13, -11], ["W5", 4, 6], ["W6", 9, 11]], "back with their ids and places");
  assert.equal(windowsNow().undos, 1);
});

test("no step for Not now, another part's card, another project, a card without windows here, or the same card again", async () => {
  fresh([], [W("W5", 4, 6, { card: "O3" })]);
  cardActed("F", { card: card({ state: "dismissed", acted: { action: "not_now", label: "Not now", at: "2026-10-28T11:00:00", words: null } }) });
  cardActed("F", { card: card({ part: "example_part" }) });
  cardActed("G", { card: card() });
  cardActed("F", { error: "O3 is done, not open" });
  await settle();
  assert.equal(windowsNow().undos, 0);
  assert.equal(calls.length, 0, "nothing asked of the server");
  cardActed("F", { card: card({ id: "O4" }) });
  await settle();
  assert.equal(windowsNow().undos, 0, "O4 placed no window on this version");
  cardActed("F", { card: card() });
  await settle();
  assert.equal(windowsNow().undos, 1);
  await takeCardStep("F", "O3");
  await settle();
  assert.equal(windowsNow().undos, 1, "once per card");
});

// ── the cards in the chat ──

const jobCard = (over: Partial<WindowJobCard> = {}): WindowJobCard => ({ ...card({ state: "open", acted: null }), job: "J7", floor: 1, at: "2026-10-28T12:00:00", ...over });

test("the route's cards, malformed ones left out; placed at their job's end among the messages; the card of a window", () => {
  assert.deepEqual(normWindowCards({ cards: [jobCard(), { id: "O9" }, null] }).map((c) => c.id), ["O3"]);
  assert.deepEqual(normWindowCards(null), []);
  type It = { kind: "turn"; at: string };
  const items: It[] = [{ kind: "turn", at: "2026-10-28T10:00:00" }, { kind: "turn", at: "2026-10-28T13:00:00" }];
  const placed = placeWindowCards(items, [jobCard({ id: "O5", floor: 2 }), jobCard(), jobCard({ id: "O8", at: null })], (x) => Date.parse(x.at));
  assert.deepEqual(placed.map((x) => (x.kind === "windows-card" ? x.card.id : x.at)), ["2026-10-28T10:00:00", "O3", "O5", "2026-10-28T13:00:00", "O8"]);
  assert.equal(cardOfWindow({ card: "O3" }), "O3");
  assert.equal(cardOfWindow("architect"), null);
  assert.equal(cardOfWindow(null), null);
});

test("a windows card: its title, picture, Apply per plan and Not now while open; what was done after", () => {
  const ctl = { cards: [], busy: null, notes: {}, act: async () => undefined, reload: async () => undefined } as unknown as WindowCardsCtl;
  const html = renderToString(createElement(WindowCardView, { card: jobCard(), ctl }));
  assert.match(html, /J7 suggests windows for floor 1: plan A, plan B/);
  assert.match(html, /<img[^>]*class="sn-partcard-pic"[^>]*src="\/api\/studio\/card_picture\?card=O3&amp;key=picture"/);
  assert.deepEqual([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]), ["Apply plan A", "Apply plan B", "Not now"]);
  assert.match(html, /data-job="J7"/);
  const done = renderToString(createElement(WindowCardView, { card: jobCard({ state: "done", acted: card().acted }), ctl }));
  assert.doesNotMatch(done, /<button/);
  assert.match(done, /Apply plan A: placed 2 windows on floor 1 of B1 \(W5 to W6\)\./);
  const refused = renderToString(createElement(WindowCardView, { card: jobCard({ problem: "window 2: floor 1 ... overlaps window W4" }), ctl: { ...ctl, notes: { O3: "O3 cannot be applied now: ..." } } }));
  assert.match(refused, /overlaps window W4/);
  assert.doesNotMatch(refused, /cannot be applied now/, "the card's own reason is shown once");
});
