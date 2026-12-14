// "n of m interiors meet it" per criterion (H294): the server's `criteria_met` read for the criteria rows of the Design
// Brief (src/ui/useMetBy.ts `metByOf`; src/ui/CriteriaRows.tsx, src/ui/BriefPanel.tsx `ItemRow`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { metByOf } from "../src/ui/useMetBy";
import { CriteriaRows } from "../src/ui/CriteriaRows";
import type { BriefCtl } from "../src/ui/useBrief";
import type { DesignFile, Item } from "../src/brief/model";

test("the answer read: counts per line; nothing in use or anything broken shows nothing", () => {
  const a = { format: "stc-criteria-met@1", subdivision: "S1", in_use: 21, counted: 21, lines: { "min-room-area": { met: 19, of: 21 }, "loggia-entry": { met: 0, of: 0 }, broken: { met: "x" } } };
  assert.deepEqual(metByOf(a), { counted: 21, lines: { "min-room-area": { met: 19, of: 21 }, "loggia-entry": { met: 0, of: 0 } } });
  assert.equal(metByOf({ ...a, counted: 0, lines: {} }), null, "no interior in use: no counts");
  assert.equal(metByOf(null), null);
  assert.equal(metByOf("x"), null);
  assert.equal(metByOf({ counted: 3 }), null);
});

const item = (id: string, ticked = true): Item => ({ kind: "item", id, ticked, text: `**${id}.** A line.`, segments: [{ kind: "text", text: `${id}. A line.` }] as unknown as Item["segments"], line: 1, origin: "master", title: id, titled: true, sentence: "A line." });
const file: DesignFile = { title: "Criteria", intro: [], blocks: [{ kind: "heading", level: 2, text: "Programme and sizes" }, item("min-room-area"), item("loggia-entry"), item("max-room-area", false)], counts: { ticked: 2, total: 3 } };
const ctl = { view: { files: { criteria: file }, stamp: "s" }, tab: "criteria", setTab: () => {}, error: null, running: false, edit: async () => {} } as unknown as BriefCtl;

test("the criteria rows say per ticked line how many interiors in use meet it", () => {
  const html = renderToStaticMarkup(createElement(CriteriaRows, { b: ctl, touched: new Set<string>(), metBy: { counted: 21, lines: { "min-room-area": { met: 19, of: 21 }, "loggia-entry": { met: 0, of: 0 }, "max-room-area": { met: 2, of: 21 } } } }));
  assert.ok(html.includes("Counted over the 21 interiors in use."));
  assert.ok(html.includes("<b>19 of 21</b> interiors meet it"));
  assert.ok(html.includes("applies to none of the interiors"), "a line no interior was judged on");
  assert.ok(!html.includes("2 of 21"), "an unticked line is not counted on the page");
  const none = renderToStaticMarkup(createElement(CriteriaRows, { b: ctl, touched: new Set<string>(), metBy: null }));
  assert.ok(!none.includes("interiors meet it") && !none.includes("Counted over"), "before an answer: nothing");
});

test("the page asks the server's route and hands the counts to the Design Brief", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /const metBy = useMetBy\(folder, cur, `\$\{designsStamp\}\|\$\{knowledge\.view\?\.stamp \?\? ""\}`\);/);
  assert.match(app, /<DesignBrief [^\n]*metBy=\{metBy\} \/>/);
  const hook = readFileSync(new URL("../src/ui/useMetBy.ts", import.meta.url), "utf8");
  assert.match(hook, /call<unknown>\("criteria_met", \{ folder, subdivision \}\)/);
});
