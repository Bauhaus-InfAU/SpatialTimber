// The closed headers of the chat line and the Tasks (T018, H101; src/studio/panel.ts): what the closed chat says, its dot,
// the Tasks' counts, the clear button. IN76 (H272) took the right panel out (one list on the right, the chat as one line
// under the plan), and with it the tests of its layout: the stored layout, the shares and the dividers, the width by the
// edge and table.css's widths, the double tap on a divider, and the panel drawn with its slots; their behaviour is gone,
// not moved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { JobView } from "../src/studio/contract";
import { chatStatus, lastLineOf, newsKey, taskCounts } from "../src/studio/panel";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { JobsPanel } from "../src/ui/JobsPanel";
import { visibleTurns } from "../src/studio/chat";
import { SettingsContext } from "../src/ui/useSettings";

// ───────────────────────────────────────────────────────────────────────────────────────── the closed headers ──

test("the closed chat says 'agent working' or the last line of the last reply", () => {
  assert.equal(chatStatus([], true), "agent working");
  assert.equal(chatStatus([], false), "");
  const turns = [
    { state: "done", reply: "First answer." },
    { state: "done", reply: "## Plan\n\n- **J3** designs F1-02\n\nShall I start [the task](#J3)?\n\n" },
  ];
  assert.equal(chatStatus(turns, false), "Shall I start the task?");
  assert.equal(chatStatus(turns, true), "agent working");
  assert.equal(chatStatus([...turns, { state: "failed", reply: null, error: "The agent stopped: no credit" }], false), "The agent stopped: no credit");
  assert.equal(chatStatus([...turns, { state: "new-conversation" }], false), "", "AP70: right after a clear the closed chat has no last line");
  assert.equal(chatStatus([...turns, { state: "new-conversation" }, { state: "done", reply: "Fresh." }], false), "Fresh.");
  assert.equal(chatStatus([...turns, { state: "stopped", reply: "", error: null }], false), "Shall I start the task?", "a turn without words: the one before");
  assert.equal(lastLineOf("> quoted\n1. `stc` runs"), "stc runs");
  assert.equal(lastLineOf("*all of it*"), "all of it");
  assert.equal(lastLineOf("x".repeat(500)).length, 240);
});

test("the chat's dot: the key changes when a reply or a card arrives, not while the agent works or for the version line", () => {
  const turn = (state: string) => ({ kind: "turn", turn: { state } });
  const k0 = newsKey([turn("done")]);
  assert.equal(newsKey([turn("done"), turn("running")]), k0, "The architect's message while the agent works: no news yet");
  assert.notEqual(newsKey([turn("done"), turn("done")]), k0, "a reply");
  assert.notEqual(newsKey([turn("done"), { kind: "job-card" }]), k0, "a card");
  assert.notEqual(newsKey([turn("done"), { kind: "tool" }]), k0);
  assert.notEqual(newsKey([turn("done"), { kind: "question" }]), k0);
  assert.equal(newsKey([turn("done"), { kind: "version" }]), k0, "the version line is no news");
});

const job = (id: string, state: string): JobView => ({ id, kind: "design", title: id, apartments: [{ id: "F1-02", start: "new" }], summary: "", suggested: null, agent: null, state }) as unknown as JobView;

test("the Tasks' header counts the running and the ended, open or closed", () => {
  const list = [job("J1", "done"), job("J2", "failed"), job("J3", "working"), job("J4", "waiting"), job("J5", "asking"), job("J6", "stopped")];
  assert.deepEqual(taskCounts(list), { asking: 1, working: 1, waiting: 1, ended: 3 });
  const ctl = (jobs: JobView[]) => ({ jobs, queue: null, error: null, busy: false, setLimit: () => undefined, stop: () => undefined }) as never;
  const render = (el: ReactNode) => renderToString(createElement(SettingsContext.Provider, { value: DEFAULT_SETTINGS }, el));
  const closed = render(createElement(JobsPanel, { j: ctl(list), sheet: null, onOpenSheet: () => undefined, open: false, onToggle: () => undefined }));
  const text = closed.replace(/<!-- -->/g, "").replace(/<span class="bp-pulse"><\/span>/g, "●").replace(/<[^>]+>/g, "");
  assert.ok(text.includes("1 waiting for you · ● 1 working · 1 waiting · 3 ended"), text);
  assert.ok(closed.includes('aria-expanded="false"') && !closed.includes("sn-jobs-list") && !closed.includes("agents at once"), "closed: only the header");
  const open = render(createElement(JobsPanel, { j: ctl(list), sheet: null, onOpenSheet: () => undefined, open: true, onToggle: () => undefined }));
  assert.ok(open.includes('aria-expanded="true"') && open.includes("sn-jobs-list"));
  const ended = render(createElement(JobsPanel, { j: ctl([job("J1", "done")]), sheet: null, onOpenSheet: () => undefined }));
  assert.ok(ended.replace(/<!-- -->/g, "").includes(">1 ended<"), "without the panel's say: open, as before");
  assert.ok(ended.includes("sn-jobs-list"));
});

// ─────────────────────────────────────────────────────────────────────────────── the clear button (AP70) ──

test("visibleTurns: the turns after the last clear marker, the marker itself never shown", () => {
  const a = { state: "done", n: 1 };
  const b = { state: "done", n: 2 };
  const m = { state: "new-conversation", n: 3 };
  assert.deepEqual(visibleTurns([a, b]), [a, b], "no marker: all turns");
  assert.deepEqual(visibleTurns([]), []);
  assert.deepEqual(visibleTurns([a, b, m]), [], "a marker with nothing after it: the empty chat");
  const c = { state: "done", n: 4 };
  assert.deepEqual(visibleTurns([a, m, b, c]), [b, c], "one marker");
  const m2 = { state: "new-conversation", n: 5 };
  const d = { state: "running", n: 6 };
  assert.deepEqual(visibleTurns([a, m, b, c, m2, d]), [d], "two markers: after the last one");
});

test("the chat header button reads 'clear' with the AP70 title, same rule for disabled", () => {
  const src = readFileSync(new URL("../src/ui/Chat.tsx", import.meta.url), "utf8");
  // its words are in the chat's text table (texts/chat.ts), English as they were
  assert.match(src, /className="bc-new"[^\n]*title=\{t\.clearTitle\}>\s*\{t\.clear\}\s*<\/button>/, "the bc-new button is there");
  const table = readFileSync(new URL("../src/texts/chat.ts", import.meta.url), "utf8");
  assert.ok(table.includes('clear: ["clear", '));
  assert.ok(table.includes('"Clear the chat and start a new conversation (earlier messages stay saved in the project; the agent keeps its project log)"'));
  assert.ok(src.includes("disabled={running || !(state?.turns.length)}"));
  assert.ok(!src.includes("bc-divider"), "the marker is no longer drawn as a divider");
});
