// The chat's lock on the page (src/studio/chatLock.ts, src/ui/useChatLock.ts; server stc_studio/chatlock.py): no PIN,
// no lock and the chat as ever; locked, nothing of the chat on the canvas; the control's states follow the server's
// answers (wrong, the wait and its seconds, open); a route that says "locked" is worded in the language shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { ApiError, api } from "../src/api";
import { LOCK_START, NO_LOCK, afterOpen, afterState, afterTick, afterUnlock, chatShown, lockOf, onLockRefused, pinOpen, pinTyping, setPinTyping, waitLeft } from "../src/studio/chatLock";
import type { LockView } from "../src/studio/chatLock";
import { FRAME } from "../src/texts/frame";
import { BRIEF2 } from "../src/texts/brief2";
import { saidError, setServerTables } from "../src/texts/server";

const T0 = 1_000_000;
const LOCKED = { set: true, locked: true, wait: 0 };
const OPEN = { set: true, locked: false, wait: 0 };
const src = (rel: string) => readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");

test("before the server has answered the chat is not on the canvas and the header has no lock", () => {
  assert.equal(chatShown(LOCK_START), false);
  assert.equal(LOCK_START.known, false);
  assert.equal(pinOpen(LOCK_START), false);
});

test("no PIN set: no lock, the chat is on the canvas", () => {
  const v = afterState(LOCK_START, NO_LOCK, T0);
  assert.deepEqual(v, { known: true, set: false, state: "unlocked", until: 0 });
  assert.equal(chatShown(v), true);
  // the lock's own steps change nothing without a PIN
  assert.deepEqual(afterOpen(v, T0), v);
});

test("a PIN set: locked at first, the slots on a click, checking is the hook's, the right PIN opens, the open lock locks", () => {
  let v = afterState(LOCK_START, LOCKED, T0);
  assert.deepEqual(v, { known: true, set: true, state: "locked", until: 0 });
  assert.equal(chatShown(v), false);
  v = afterOpen(v, T0);
  assert.equal(v.state, "entering");
  assert.equal(pinOpen(v), true);
  assert.equal(chatShown(v), false);
  v = afterUnlock({ ...v, state: "checking" }, { ok: true, lock: OPEN }, T0);
  assert.deepEqual(v, { known: true, set: true, state: "unlocked", until: 0 });
  assert.equal(chatShown(v), true);
  assert.equal(pinOpen(v), false);
  // the server locked again (the open lock's click, or a restarted server seen by the page's regular look)
  v = afterState(v, LOCKED, T0);
  assert.equal(v.state, "locked");
  assert.equal(chatShown(v), false);
});

test("a wrong PIN clears the slots and typing goes on; the third gives the server's wait, counted down, then typing again", () => {
  let v: LockView = { known: true, set: true, state: "checking", until: 0 };
  v = afterUnlock(v, { ok: false, lock: LOCKED, tries_left: 2 }, T0);
  assert.equal(v.state, "wrong");
  assert.equal(chatShown(v), false);
  // the page's regular look does not close slots that are open
  assert.equal(afterState(v, LOCKED, T0).state, "wrong");
  assert.equal(afterState({ ...v, state: "entering" }, LOCKED, T0).state, "entering");
  v = afterUnlock({ ...v, state: "checking" }, { ok: false, lock: { set: true, locked: true, wait: 30 }, tries_left: 0 }, T0);
  assert.equal(v.state, "waiting");
  assert.equal(waitLeft(v, T0), 30);
  assert.equal(waitLeft(v, T0 + 12_400), 18);
  assert.equal(afterTick(v, T0 + 29_900).state, "waiting");
  assert.equal(waitLeft(v, T0 + 29_900), 1);
  const after = afterTick(v, T0 + 30_000);
  assert.deepEqual(after, { known: true, set: true, state: "entering", until: 0 });
  assert.equal(waitLeft(after, T0 + 30_000), 0);
  // a try during the wait: the server answers the seconds left, the control keeps waiting
  const again = afterUnlock({ ...v, state: "checking" }, { ok: false, lock: { set: true, locked: true, wait: 18 }, tries_left: 0 }, T0 + 12_400);
  assert.equal(again.state, "waiting");
  assert.equal(waitLeft(again, T0 + 12_400), 18);
});

test("a wait the server still counts shows after a reload: the closed lock, and the wait on a click", () => {
  let v = afterState(LOCK_START, { set: true, locked: true, wait: 17 }, T0);
  assert.equal(v.state, "locked");
  v = afterOpen(v, T0 + 2000);
  assert.equal(v.state, "waiting");
  assert.equal(waitLeft(v, T0 + 2000), 15);
  // slots opened before the page knew of the wait: the look brings it
  const w = afterState({ known: true, set: true, state: "entering", until: 0 }, { set: true, locked: true, wait: 9 }, T0);
  assert.equal(w.state, "waiting");
  assert.equal(waitLeft(w, T0), 9);
  // and a wait that is over on the server ends on the page
  assert.equal(afterState(w, LOCKED, T0 + 9000).state, "entering");
});

test("an answer the page cannot read never shows the chat", () => {
  assert.equal(lockOf({}), null);
  assert.equal(lockOf(null), null);
  assert.deepEqual(lockOf({ lock: {} }), { set: true, locked: true, wait: 0 });
  assert.deepEqual(lockOf({ lock: { set: true } }), { set: true, locked: true, wait: 0 });
  assert.deepEqual(lockOf({ lock: { set: false, locked: true, wait: 4.2 } }), { set: false, locked: false, wait: 5 });
  const v = afterUnlock({ known: true, set: true, state: "checking", until: 0 }, { ok: true }, T0);
  assert.equal(chatShown(v), false);
});

test("the PIN's keys: the flag the canvases' own keys stand back for", () => {
  assert.equal(pinTyping(), false);
  setPinTyping(true);
  assert.equal(pinTyping(), true);
  setPinTyping(false);
  for (const f of ["ui/DesignCanvas.tsx", "ui/LayerOverlay.tsx", "ui/useBuilding.ts", "ui/WallsProposalLayer.tsx"]) assert.match(src(f), /pinTyping\(\)/, f);
});

test("a route that answers 423 locked: the words in the language shown, no server words, and the lock is read again", async () => {
  const real = globalThis.fetch;
  let heard = 0;
  const off = onLockRefused(() => heard++);
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "The chat is locked.", error_code: { text: "The chat is locked.", code: "refuse.chat_locked", params: {} }, locked: true, lock: LOCKED }), { status: 423, headers: { "Content-Type": "application/json" } })) as typeof fetch;
  try {
    setLang("en");
    await assert.rejects(api.chatSend("p", "Hello.", {} as never), (e: unknown) => e instanceof ApiError && e.status === 423 && e.message === "The chat is locked.");
    setLang("de");
    await assert.rejects(api.chatSend("p", "Hallo.", {} as never), (e: unknown) => e instanceof ApiError && e.message === "Der Chat ist gesperrt.");
    assert.equal(heard, 2);
    // with the server's tables in, the German is the table's (the usual path: the sentence's code)
    setServerTables({ lang: "de", sentences: { "refuse.chat_locked": "Der Chat ist gesperrt. (Tabelle)" }, names: {} });
    await assert.rejects(api.jobAnswer("p", "J1", "a", null), (e: unknown) => e instanceof ApiError && e.message === "Der Chat ist gesperrt. (Tabelle)" && saidError(e) === e.message);
    setServerTables({ lang: "de", sentences: {}, names: {} });
    assert.equal(heard, 3);
    // another 423 is not the lock's
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "something else" }), { status: 423 })) as typeof fetch;
    await assert.rejects(api.chatSend("p", "Hallo.", {} as never), (e: unknown) => e instanceof ApiError && e.message === "something else");
    assert.equal(heard, 3);
  } finally {
    globalThis.fetch = real;
    off();
    setLang("en");
  }
});

test("the lock's calls: the state is read with GET, the PIN goes in the body, never in the address", async () => {
  const real = globalThis.fetch;
  const calls: { url: string; method?: string; body?: string }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body as string | undefined });
    return new Response(JSON.stringify({ ok: true, lock: OPEN }), { status: 200 });
  }) as typeof fetch;
  try {
    await api.chatLockState();
    await api.chatUnlock("4821");
    await api.chatLock();
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(calls.map((c) => [c.method, c.url.split("/").pop()]), [["GET", "chat_lock_state"], ["POST", "chat_unlock"], ["POST", "chat_lock"]]);
  assert.equal(calls[1].body, JSON.stringify({ pin: "4821" }));
  assert.ok(!calls.some((c) => c.url.includes("4821")));
});

test("the page's notes of the lock are in English and German", () => {
  setLang("en");
  const en = textsIn(FRAME);
  assert.deepEqual([en.chatLocked, en.lockNoAnswer, en.lockNotLocked],
    ["The chat is locked.", "The server did not answer; the chat stays locked.", "The server did not answer; the chat may not be locked."]);
  setLang("de");
  const de = textsIn(FRAME);
  assert.deepEqual([de.chatLocked, de.lockNoAnswer, de.lockNotLocked],
    ["Der Chat ist gesperrt.", "Der Server hat nicht geantwortet; der Chat bleibt gesperrt.", "Der Server hat nicht geantwortet; der Chat ist möglicherweise nicht gesperrt."]);
  setLang("en");
});

test("the studio's page: the lock is the header's (ui), the chat bar is not drawn while locked; the editor's page has no chat and no lock", () => {
  const app = src("ui/App.tsx");
  assert.match(app, /const chatLock = useChatLock\(p\.say\);/);
  assert.match(app, /<Header [^\n]*lock=\{chatLock\.lock\}/);
  // locked: the bar holds the Tasks and the pill alone, the chat itself is not drawn
  assert.match(app, /className=\{chatLock\.shown \? `sn-talk[^\n]*: "sn-talk sn-talk-tasks"\}/);
  assert.match(app, /\{!chatLock\.shown \? \(\s*<section className="sn-chat sn-bar2 sn-tasksbar"[^\n]*>\s*\{tasksList\}\s*<div className="sn-tbar-row">\{taskPill\}<\/div>\s*<\/section>\s*\) : <Chat\s+above=\{tasksList\}\s+pill=\{taskPill\}/);
  assert.match(src("styles/talkbar.css"), /\.sn-talk-tasks:not\(:has\(\.sn-jobs, \.sn-pill\)\) \{ display: none; \}/);
  assert.equal(app.split(/<Chat\r?\n/).length - 1, 1, "one chat on the page, the one the lock takes away");
  const header = src("ui/Header.tsx");
  assert.match(header, /<AppHeader [^\n]*lock=\{lock\}/);
  assert.doesNotMatch(header, /<LockButton\b|className="st-lock/, "the header draws no lock of its own");
  const editor = src("editor/Shell.tsx") + src("editor/main.tsx");
  assert.doesNotMatch(editor, /useChat\b|<Chat\b|chat_send|useChatLock/);
  // the hook holds no PIN: it hands the four digits to the server and keeps nothing
  const hook = src("ui/useChatLock.ts");
  assert.doesNotMatch(hook, /localStorage|sessionStorage/);
  assert.match(hook, /api\.chatUnlock\(pin\)/);
});

test("a Generate that was stopped ends with words of the tables, in both languages", () => {
  setLang("en");
  assert.equal(textsIn(BRIEF2).genCancelled, "stopped");
  setLang("de");
  assert.equal(textsIn(BRIEF2).genCancelled, "angehalten");
  setLang("en");
  const hook = src("ui/useBuilding.ts");
  assert.doesNotMatch(hook, /words: "stopped"/);
  assert.match(hook, /words: textsIn\(BRIEF2\)\.genCancelled/);
});
