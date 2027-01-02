// The open chat window's size and the place of its tasks (src/studio/talkWindow.ts): the default, the least and the most,
// what a pull and an arrow key do, what is kept in the browser and how it comes back on a smaller canvas; the tasks'
// fold; the tasks as a strip (src/ui/JobsPanel.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import type { JobView } from "../src/studio/contract";
import { endedCounts } from "../src/studio/panel";
import { TALK_WINDOW_KEY } from "../src/studio/storage";
import { CHAT_MIN_W, KEY_STEP_PX, TALK_MIN, TASKS_W, clampTalk, dragTalk, keepSize, keepTalk, keyTalk, parseTalk, readTalk, talkDefault, talkMax, talkSize, tasksPlace, twoColumnsFit } from "../src/studio/talkWindow";
import { JobsPanel } from "../src/ui/JobsPanel";

const WIDE = { w: 1180, h: 936 };      // the canvas at 1920 x 1080 with both panels open
const SMALL = { w: 626, h: 624 };      // at 1366 x 768
const LOW = { w: 540, h: 576 };        // at 1280 x 720
const NONE = { w: null, h: null, folded: false };

test("the default: 980 wide and 62 % of the canvas, at least 420 px high where there is room; within the canvas at every size", () => {
  assert.deepEqual(talkDefault(WIDE), { w: 980, h: 580 });
  assert.deepEqual(talkDefault(SMALL), { w: 594, h: 420 });
  assert.deepEqual(talkDefault(LOW), { w: 508, h: 404 });
  assert.ok(twoColumnsFit(talkDefault(WIDE).w) && !twoColumnsFit(talkDefault(SMALL).w));
});

test("the least and the most; a canvas too small for the least gets all it has", () => {
  assert.deepEqual(talkMax(WIDE), { w: 1148, h: 764 });
  assert.deepEqual(clampTalk({ w: 5000, h: 5000 }, WIDE), { w: 1148, h: 764 });
  assert.deepEqual(clampTalk({ w: 1, h: 1 }, WIDE), TALK_MIN);
  assert.deepEqual(clampTalk({ w: 900, h: 600 }, { w: 400, h: 300 }), { w: 368, h: 128 });
});

test("a pull: the top edge the height alone, a corner both, its side staying under the pointer (the window is centred)", () => {
  const from = { w: 800, h: 500 };
  assert.deepEqual(dragTalk(from, "top", 70, -60, WIDE), { w: 800, h: 560 });
  assert.deepEqual(dragTalk(from, "right", 40, -60, WIDE), { w: 880, h: 560 });
  assert.deepEqual(dragTalk(from, "left", -40, 30, WIDE), { w: 880, h: 470 });
  assert.deepEqual(dragTalk(from, "left", 400, 900, WIDE), TALK_MIN);
});

test("the arrow keys change the size by a step, another key is not the grip's", () => {
  const from = { w: 800, h: 500 };
  assert.deepEqual(keyTalk(from, "ArrowUp", WIDE), { w: 800, h: 500 + KEY_STEP_PX });
  assert.deepEqual(keyTalk(from, "ArrowDown", WIDE), { w: 800, h: 500 - KEY_STEP_PX });
  assert.deepEqual(keyTalk(from, "ArrowRight", WIDE), { w: 800 + KEY_STEP_PX, h: 500 });
  assert.deepEqual(keyTalk(from, "ArrowLeft", WIDE), { w: 800 - KEY_STEP_PX, h: 500 });
  assert.equal(keyTalk(from, "a", WIDE), null);
});

test("kept in the browser under one key; on a smaller canvas the size is clamped, the choice stays", () => {
  const m = new Map<string, string>();
  const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  assert.deepEqual(readTalk(store), NONE);
  const kept = { w: 1100, h: 700, folded: true };
  keepTalk(kept, store);
  assert.deepEqual([...m.keys()], [TALK_WINDOW_KEY]);
  assert.deepEqual(readTalk(store), kept);
  assert.deepEqual(talkSize(kept, SMALL), { w: 594, h: 452 });
  assert.deepEqual(talkSize(kept, WIDE), { w: 1100, h: 700 });
  // pulling only the top edge on the small canvas keeps the width chosen on the large one
  assert.deepEqual(keepSize(kept, { w: 594, h: 452 }, { w: 594, h: 400 }), { w: 1100, h: 400, folded: true });
  for (const bad of [null, "", "{", "null", "[]", '{"w":"wide","h":-3}', '{"w":null}']) assert.deepEqual(parseTalk(bad), NONE, String(bad));
  const refusing = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
  assert.deepEqual(readTalk(refusing), NONE);
  assert.doesNotThrow(() => keepTalk(kept, refusing));
});

test("the tasks: a column while two fit and it was not folded, by itself a strip where they do not, over the chat on a click", () => {
  assert.ok(twoColumnsFit(TASKS_W + CHAT_MIN_W) && !twoColumnsFit(TASKS_W + CHAT_MIN_W - 1));
  assert.equal(tasksPlace(true, false, false), "column");
  assert.equal(tasksPlace(true, true, false), "strip");
  assert.equal(tasksPlace(false, false, false), "strip");
  assert.equal(tasksPlace(false, false, true), "over");
  assert.equal(tasksPlace(true, true, true), "strip", "wide again: the fold that was kept");
  const css = readFileSync(new URL("../src/styles/talkwindow.css", import.meta.url), "utf8");
  assert.match(css, new RegExp(`\\.sn-cols \\.sn-jobs \\{[^}]*width: ${TASKS_W}px`), "the stylesheet's column is TASKS_W wide");
});

const job = (id: string, state: string): JobView => ({ id, kind: "design", title: id, apartments: [], summary: "", suggested: null, agent: null, state }) as unknown as JobView;
const strip = (jobs: JobView[]) => {
  const j = { jobs, queue: null, error: null, busy: null } as never;
  return renderToStaticMarkup(createElement(JobsPanel, { j, sheet: null, onOpenSheet: () => undefined, place: "strip", onToggle: () => undefined }));
};
const words = (html: string) => html.replace(/<[^>]+>/g, "");

test("the strip: the name and the counts, what runs first, a failed task never among the done", () => {
  assert.deepEqual(endedCounts([job("J1", "done"), job("J2", "failed"), job("J3", "stopped"), job("J4", "done"), job("J5", "working")]), { done: 2, failed: 1, stopped: 1 });
  assert.equal(words(strip([job("J1", "done"), job("J2", "done"), job("J3", "done")])), "Tasks · 3 done");
  const busy = strip([job("J1", "done"), job("J2", "failed"), job("J3", "working"), job("J4", "asking")]);
  assert.equal(words(busy), "Tasks · 1 waiting for you · 1 working · 1 failed · 1 done");
  assert.match(busy, /class="sn-jobs at-strip busy"/);
  assert.match(busy, /aria-expanded="false"/);
  assert.equal(strip([]), "", "no task, no strip");
  try {
    setLang("de");
    assert.equal(words(strip([job("J1", "done"), job("J3", "working")])), "Aufträge · 1 in Arbeit · 1 abgeschlossen");
  } finally {
    setLang("en");
  }
});
