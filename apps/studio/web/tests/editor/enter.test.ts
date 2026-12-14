// Entering an apartment only once the page has read the designs (src/ui/editor/EditorLayer.tsx `enter`, `enterWhenRead`;
// the race found in the browser try of H122): before the designs are read the design an apartment shows is not known,
// so it would open from one room and its first check would replace the draft the server keeps for its design (one
// draft per apartment, `edits.open_edit` hands it back only to the design it was started from, `edits.check` writes
// what it is sent). A double-click, Enter or a type picked from the overview meanwhile asks nothing of the server and
// waits; once the designs are read the apartment opens from its design and resumes the draft kept for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EDITOR } from "../../src/studio/editor/history";
import { apply, startState } from "../../src/studio/editor/ops";
import type { Step } from "../../src/studio/editor/ops";
import { editorApartment, enter, enterRetyping, enterWhenRead, leave, waitingApartment } from "../../src/ui/editor/EditorLayer";
import type { EditorView } from "../../src/ui/editor/EditorLayer";
import { J22, J22_ENTRANCE, brief } from "./helpers";

const FROM = "J22/F1-05/A";
const STEP: Step = { op: "room_move", rooms: ["c"], legs: [[4, 0]] };
const BRIEF = brief(J22, { entrance_wall: J22_ENTRANCE });
const TYPES = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"];

type Draft = { editor?: unknown; from: string | null; base?: unknown; plan: unknown; ops: { op: string }[]; at?: unknown };

/** A server keeping one draft per apartment as the studio's does: the kept draft, started from J22-A with one room move. */
function server() {
  const moved = apply(startState(J22), STEP, { brief: BRIEF }).state.plan;
  const box: { stored: Draft | null; asked: string[] } = { stored: { editor: EDITOR, from: FROM, base: J22, plan: moved, ops: [STEP], at: 1 }, asked: [] };
  const fake: typeof globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const route = String(url).split("/").pop()!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    box.asked.push(route);
    let reply: unknown = { state: "idle" };
    if (route === "edit_open") {
      const draft = box.stored && box.stored.from === (body.from ?? null) ? box.stored : null;
      reply = { subdivision: "S4", apartment: "F1-05", from: body.from ?? null, source: null, plan: J22, draft, brief: BRIEF, room_types: TYPES, zones: [] };
    } else if (route === "edit_check") {
      box.stored = { editor: body.editor, from: body.from ?? null, base: body.base, plan: body.plan, ops: body.ops, at: body.at };
      reply = { state: "asked", seq: body.seq };
    }
    return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { fetch: fake, box };
}

/** The page's view: the designs not read yet (the design F1-05 shows unknown), or read (J22-A). */
const viewOf = (read: boolean, over: Record<string, unknown> = {}) =>
  ({
    folder: "C:/tmp/p", subdivision: "S4", selection: [], size: { w: 1000, h: 700 }, transform: { cx: 0, cy: 0, metresAcross: 40 },
    model: { layouts: [], offset: 0, apartments: [], shown: {}, outlineKeys: {}, box: null },
    select: () => undefined, zoomTo: () => undefined, setTransform: () => undefined, setCursor: () => undefined,
    sourceOf: () => ({ design: read ? FROM : null, drawing: null, fits: true }),
    u: (px: number) => px / 25, toScreen: (p: { x: number; y: number }) => p, worldOf: () => null, tool: "select",
    designsRead: read,
    ...over,
  }) as unknown as EditorView;

const tick = () => new Promise((r) => setTimeout(r, 30));

test("entering before the designs are read asks nothing of the server and never writes or replaces the draft kept; once they are read it opens from its design and resumes that draft", async () => {
  const srv = server();
  const real = globalThis.fetch;
  globalThis.fetch = srv.fetch;
  const kept = JSON.stringify(srv.box.stored);
  const after = viewOf(true);
  try {
    await enter(viewOf(false), "F1-05");
    await tick();
    assert.deepEqual(srv.box.asked, [], "no edit_open, no check: nothing written");
    assert.equal(JSON.stringify(srv.box.stored), kept, "the draft kept for J22-A is untouched");
    assert.equal(editorApartment(), null, "not entered");
    assert.equal(waitingApartment(), "F1-05", "it waits for the designs");
    // still reading: still nothing
    assert.equal(enterWhenRead(viewOf(false)), null);
    assert.deepEqual(srv.box.asked, []);
    // the designs are read: it opens from J22-A and resumes the kept draft; its first check carries the draft's step
    await enterWhenRead(after);
    await tick();
    assert.equal(editorApartment(), "F1-05");
    assert.equal(waitingApartment(), null);
    const asked = srv.box.asked as string[];
    assert.equal(asked[0], "edit_open");
    assert.ok(asked.includes("edit_check"), asked.join(", "));
    assert.equal(srv.box.stored?.from, FROM, "the draft stays the one of J22-A");
    assert.deepEqual(srv.box.stored?.ops.map((o) => o.op), ["room_move"], "with its step");
  } finally {
    leave(after, false);
    globalThis.fetch = real;
  }
});

test("a type picked from the overview while the designs are read is made once they are; a wait is dropped when another subdivision opens", async () => {
  const srv = server();
  const real = globalThis.fetch;
  globalThis.fetch = srv.fetch;
  const after = viewOf(true);
  try {
    // another subdivision opens while F1-05 waits: the wait goes, nothing is asked
    await enter(viewOf(false), "F1-05");
    assert.equal(waitingApartment(), "F1-05");
    assert.equal(enterWhenRead(viewOf(true, { subdivision: "S2" })), null);
    assert.equal(waitingApartment(), null);
    assert.equal(editorApartment(), null);
    assert.deepEqual(srv.box.asked, []);
    // a type picked from the overview while reading: kept, made once the designs are read, after the kept draft's step
    await enterRetyping(viewOf(false), "F1-05", "c", "WC");
    await tick();
    assert.deepEqual(srv.box.asked, []);
    assert.equal(waitingApartment(), "F1-05");
    await enterWhenRead(after);
    await tick();
    assert.equal(editorApartment(), "F1-05");
    assert.equal(srv.box.stored?.from, FROM);
    assert.deepEqual(srv.box.stored?.ops.map((o) => o.op), ["room_move", "retype"]);
  } finally {
    leave(after, false);
    globalThis.fetch = real;
  }
});
