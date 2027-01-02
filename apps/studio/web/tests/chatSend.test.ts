// H372 (the architect on v48: "design the plan for this appt" sent with Enter; the server had the turn, but the closed chat bar
// kept their words in the field, Send greyed out and no sign of the agent working, so they thought it was not sent): the
// words leave the field at once and come back only when the message did not go; the pill says the studio agent is
// working from the press on; Send's title says why it is greyed out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sendFromField } from "../src/studio/sendDraft";
import { pillOf, sendTitle } from "../src/studio/talkBar";
import { setLang } from "@spatialtimber/ui/lang";
import { api } from "../src/api";

const field = (start: string) => {
  let v = start;
  return { get: () => v, type: (w: string) => (v = w), f: { clear: () => (v = ""), restore: (w: string) => (v = v || w) } };
};

test("the words leave the field at once, before the server answers the send", async () => {
  const x = field("design the plan for this appt");
  let release!: (ok: boolean) => void;
  const p = sendFromField("design the plan for this appt", x.f, () => new Promise<boolean>((r) => (release = r)));
  assert.equal(x.get(), "", "the field is empty while the send is on its way");
  release(true);
  assert.equal(await p, true);
  assert.equal(x.get(), "");
});

test("a send that did not go gives the words back; never over words typed meanwhile", async () => {
  const x = field("make F2-03 wider");
  assert.equal(await sendFromField("make F2-03 wider", x.f, async () => false), false);
  assert.equal(x.get(), "make F2-03 wider");
  const y = field("one");
  await assert.rejects(sendFromField("one", y.f, async () => { throw new Error("HTTP 500"); }));
  assert.equal(y.get(), "one", "a failed call gives the words back too");
  const z = field("first");
  let release!: (ok: boolean) => void;
  const p = sendFromField("first", z.f, () => new Promise<boolean>((r) => (release = r)));
  z.type("second");
  release(false);
  await p;
  assert.equal(z.get(), "second");
});

test("from the press on the pill says the studio agent is working (with its seconds once it runs)", () => {
  const sending = pillOf({ run: null, agent: { since: null }, jobs: [], furnishing: null }, Date.parse("2026-12-09T16:25:10Z"));
  assert.equal(sending!.text, "Studio agent: working");
  assert.equal(sending!.spin, true);
  const runningP = pillOf({ run: null, agent: { since: "2026-12-09T16:24:58Z" }, jobs: [], furnishing: null }, Date.parse("2026-12-09T16:25:10Z"));
  assert.equal(runningP!.text, "Studio agent: working · 12 s");
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /agent=\{chat\.running \|\| chat\.sending \?/, "the pill shows the agent while the message is being sent too");
  const chat = readFileSync(new URL("../src/ui/Chat.tsx", import.meta.url), "utf8");
  assert.match(chat, /!open && \(running \|\| chat\.sending\) && \(\s*<button[^>]*bc-stop-bar/, "the closed bar carries Stop while the agent answers");
});

test("Send's title says why it is greyed out", () => {
  assert.match(sendTitle({ running: true, sending: false, reading: false, empty: true }), /studio agent is answering.*Stop/);
  assert.match(sendTitle({ running: false, sending: true, reading: false, empty: true }), /being sent/);
  assert.equal(sendTitle({ running: false, sending: false, reading: true, empty: false }), "Waits until your files are read");
  assert.match(sendTitle({ running: false, sending: false, reading: false, empty: true }), /Write a message first/);
  assert.equal(sendTitle({ running: false, sending: false, reading: false, empty: false }), "Send to the studio agent (Enter)");
});

test("the frame's legend stands in the row at the foot of the plan, under the chat bar", () => {
  // APP_RULES.md 17, foot="strip" (2027-01-02): the frame's legend (or a measure's) is the one legend of ui's CanvasFoot,
  // in the canvas host (not in the layer clipped to the floor band), at the left of the foot's row
  const dc = readFileSync(new URL("../src/ui/DesignCanvas.tsx", import.meta.url), "utf8");
  assert.match(dc, /legend=\{perfLegend\.length > 0 \? perfLegendEl : complyLegendEl \? complyLegendEl : materialShown\(structure, sid\) \? materialLegend\(\) : utilShown\(structure, sid\) \? utilLegend\(\) : frame \? frameLegendEl : null\}/);
  assert.match(dc, /const frameLegendEl = \(\s*<div className=\{`sn-fr-legend d\$\{detail\}`\}/);
  const css = readFileSync(new URL("../src/styles/canvas3.css", import.meta.url), "utf8");
  assert.match(css, /\.st-zc > \.st-zc-legend > \.sn-fr-legend/);
});

test("a message carries the language the page is shown in, so the studio agent answers in it", async () => {
  const sent: { url: string; body: unknown }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: { body?: string }) => {
    sent.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ turn: { n: 1 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const context = { selection: [] } as never;
  try {
    await api.chatSend("C:/p", "Hello.", context);
    setLang("de");
    await api.chatSend("C:/p", "Hallo.", context);
  } finally {
    setLang("en");
    globalThis.fetch = real;
  }
  assert.deepEqual(sent.map((s) => s.url.split("/").pop()), ["chat_send", "chat_send"]);
  assert.deepEqual(sent[0].body, { folder: "C:/p", text: "Hello.", context: { selection: [] }, lang: "en" });
  assert.deepEqual(sent[1].body, { folder: "C:/p", text: "Hallo.", context: { selection: [] }, lang: "de" });
});
