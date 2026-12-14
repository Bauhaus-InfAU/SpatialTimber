// The names on the canvas as handles (H084, backlog items 20d and 20e; src/studio/nameTag.ts, src/ui/NameTag.tsx): a
// selected room's tag lists the nine room types named as on the canvas, a pick enters the apartment with the change as
// the editor's first step (EDITOR.md 3.1); a selected apartment's or room's tag carries a small design sheet icon when a
// design sheet exists for its design (the accepted design's task), which opens that sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { aptSheet, roomPick, roomSheet, roomTypeItems, sheetOf } from "../src/studio/nameTag";
import type { AptDesigns } from "../src/studio/contract";
import { DesignsButton, RoomNameTag, SheetIcon } from "../src/ui/NameTag";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editorApartment, enterRetyping, leave } from "../src/ui/editor/EditorLayer";
import type { EditorView } from "../src/ui/editor/EditorLayer";
import { brief, mk } from "./editor/helpers";

const html = (el: Parameters<typeof renderToString>[0]) => renderToString(el).replace(/<!-- -->/g, "");

const D: AptDesigns = {
  accepted: "J7/F2-03/A",
  designs: [
    { id: "J9/F2-03/B", job: "J9", letter: "B", variant: "J9-B", accepted: false },
    { id: "J7/F2-03/A", job: "J7", letter: "A", variant: "J7-A", accepted: true },
  ],
};

test("the design sheet of a name tag: the task of the accepted design, or of the room's design; none without a task", () => {
  assert.deepEqual(aptSheet(D), { job: "J7", design: "J7/F2-03/A", title: "Open the design sheet of J7-A (task J7)" });
  assert.deepEqual(roomSheet(D, "J9/F2-03/B"), { job: "J9", design: "J9/F2-03/B", title: "Open the design sheet of J9-B (task J9)" });
  assert.equal(roomSheet(D, null)?.job, "J7", "a room selected without a design: the accepted one's");
  // a design missing from the list: the task from its id
  assert.deepEqual(sheetOf({ accepted: "J12/F1-01/C" }, "J12/F1-01/C"), { job: "J12", design: "J12/F1-01/C", title: "Open the design sheet of J12-C (task J12)" });
  assert.equal(aptSheet({ accepted: null }), null, "no accepted design: no icon");
  assert.equal(aptSheet(undefined), null);
  assert.equal(sheetOf({ accepted: "old-plan" }, "old-plan"), null, "a design no task made: no icon");
});

test("a room's type list from the overview: the nine room types named as on the canvas, the current one marked", () => {
  const items = roomTypeItems("Open kitchen");
  assert.deepEqual(items.map((x) => x.label), ["Living", "Studio", "Bedroom", "Child", "Kitchen", "Kitchen", "Bath", "WC", "Hall"]);
  assert.deepEqual(items.map((x) => x.value), ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"]);
  assert.deepEqual(items.filter((x) => x.on).map((x) => [x.value, x.tag]), [["Open kitchen", "open"]]);
  assert.equal(roomPick("b", "Bedroom", "Bedroom"), null, "the current type: nothing");
  assert.deepEqual(roomPick("b", "Bedroom", "Children"), { op: "retype", room: "b", type: "Children" });
});

test("the room's name tag: its name, area and type list, the design sheet icon; a design that no longer fits lists no types", () => {
  const base = { box: { x0: 120, y0: 150, x1: 280, y1: 260 }, size: { w: 1000, h: 700 }, name: "Bedroom 2", area: "12.5 m²", type: "Bedroom", onToggle: () => undefined, onRetype: () => undefined, onOpenSheet: () => undefined };
  const closed = html(createElement(RoomNameTag, { ...base, open: false, sheet: aptSheet(D), editable: true }));
  assert.ok(closed.includes("Bedroom 2") && closed.includes("12.5 m²") && closed.includes('aria-expanded="false"'), closed);
  assert.ok(closed.includes('title="Open the design sheet of J7-A (task J7)"') && closed.includes("sn-sheet-icon"), closed);
  assert.ok(!closed.includes('role="menu"'));
  const open = html(createElement(RoomNameTag, { ...base, open: true, sheet: null, editable: true }));
  assert.equal((open.match(/role="menuitem"/g) ?? []).length, 9);
  assert.ok(open.includes("Room type") && !open.includes("sn-sheet-icon"), "no icon without a sheet");
  assert.equal((open.match(/disabled=""/g) ?? []).length, 1, "the current type cannot be picked again");
  const faded = html(createElement(RoomNameTag, { ...base, open: true, sheet: aptSheet(D), editable: false }));
  assert.ok(!faded.includes('role="menu"') && !faded.includes("aria-expanded") && faded.includes("sn-sheet-icon"), faded);
  const icon = html(createElement(SheetIcon, { link: aptSheet(D)!, onOpen: () => undefined }));
  assert.ok(icon.startsWith("<button") && icon.includes('aria-label="Open the design sheet of J7-A (task J7)"'), icon);
});

test("changing a room's type from the overview enters its apartment with the change as the editor's first step", async () => {
  // a bedroom above a corridor; the server answers edit_open with it and records every check
  const plan = mk(["bbbb", "bbbb", "hhhh"], [{ room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] }]);
  const asked: { route: string; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const route = String(url).split("/").pop()!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    asked.push({ route, body });
    const reply = route === "edit_open"
      ? { subdivision: "S1", apartment: "F2-03", from: "J7/F2-03/A", source: null, plan, draft: null, brief: brief(plan), room_types: ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"], zones: [] }
      : route === "edit_check" ? { state: "asked", seq: body.seq } : { state: "idle" };
    return new Response(JSON.stringify(reply), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  const selected: unknown[] = [];
  const view = {
    folder: "C:/tmp/p", subdivision: "S1", selection: [], size: { w: 1000, h: 700 }, transform: { cx: 0, cy: 0, metresAcross: 40 },
    model: { layouts: [], offset: 0, apartments: [], shown: {}, outlineKeys: {}, box: null },
    select: (s: unknown) => selected.push(s), zoomTo: () => undefined, setTransform: () => undefined, setCursor: () => undefined,
    sourceOf: () => ({ design: "J7/F2-03/A", drawing: null, fits: true }),
    u: (px: number) => px / 25, toScreen: (p: { x: number; y: number }) => p, worldOf: () => null, tool: "select",
  } as unknown as EditorView;
  try {
    await enterRetyping(view, "F2-03", "b", "Children");
    assert.equal(editorApartment(), "F2-03", "the apartment is entered");
    assert.deepEqual(selected[0], [{ apartment: "F2-03", room: null, design: "J7/F2-03/A" }]);
    const checks = asked.filter((x) => x.route === "edit_check");
    assert.ok(checks.length >= 2, `the start and the step are checked (${checks.length})`);
    const ops = checks[checks.length - 1].body.ops as { op: string; room?: string; type?: string }[];
    assert.equal(ops.length, 1, "the change is the first step");
    assert.deepEqual([ops[0].op, ops[0].room, ops[0].type], ["retype", "b", "Children"]);
    assert.equal((checks[checks.length - 1].body.plan as { legend: Record<string, string> }).legend.b, "Children");
  } finally {
    leave(view, false);
    globalThis.fetch = real;
  }
});

// AP64: the designs button beside the design sheet icon, on a selected room's tag and on the apartment's chip
test("AP64: the designs button shows the number of designs, is pressed while the list is open, and toggles on a click", () => {
  let clicks = 0;
  const closed = html(createElement(DesignsButton, { apartment: "F2-03", count: 3, open: false, onToggle: () => clicks++ }));
  assert.ok(closed.startsWith("<button") && closed.includes("sn-designs-btn") && !closed.includes("sn-designs-btn on"), closed);
  assert.ok(closed.includes('title="Designs of F2-03 (3): browse and preview"') && closed.includes('aria-pressed="false"'), closed);
  assert.match(closed, /<span class="num">3<\/span>/);
  const open = html(createElement(DesignsButton, { apartment: "F2-03", count: 3, open: true, onToggle: () => undefined }));
  assert.ok(open.includes("sn-designs-btn on") && open.includes('aria-pressed="true"') && open.includes("close the list (Esc)"), open);
  // the click handler is the toggle
  const el = DesignsButton({ apartment: "F2-03", count: 3, open: false, onToggle: () => clicks++ });
  (el.props as { onClick: () => void }).onClick();
  assert.equal(clicks, 1);
});

test("AP64: a selected room's tag carries the designs button after the sheet icon, alone without a sheet, none without designs", () => {
  const base = { box: { x0: 120, y0: 150, x1: 280, y1: 260 }, size: { w: 1000, h: 700 }, name: "Bedroom 2", area: "12.5 m²", type: "Bedroom", open: false, onToggle: () => undefined, onRetype: () => undefined, onOpenSheet: () => undefined, editable: true };
  const designs = { apartment: "F2-03", count: 2, open: false, onToggle: () => undefined };
  const both = html(createElement(RoomNameTag, { ...base, sheet: aptSheet(D), designs }));
  assert.ok(both.indexOf("sn-sheet-icon") > 0 && both.indexOf("sn-designs-btn") > both.indexOf("sn-sheet-icon"), "the button after the sheet icon");
  assert.ok(both.includes('title="Designs of F2-03 (2): browse and preview"'), both);
  const alone = html(createElement(RoomNameTag, { ...base, sheet: null, designs }));
  assert.ok(alone.includes("sn-designs-btn") && !alone.includes("sn-sheet-icon"), "no sheet: the button alone");
  const none = html(createElement(RoomNameTag, { ...base, sheet: aptSheet(D), designs: null }));
  assert.ok(!none.includes("sn-designs-btn") && none.includes("sn-sheet-icon"), "no designs: no button");
  const zero = html(createElement(RoomNameTag, { ...base, sheet: null, designs: { ...designs, count: 0 } }));
  assert.ok(!zero.includes("sn-designs-btn"), "zero designs: no button");
});

test("AP64: the canvas opens the list only from the button, closes it keeping the selection, and Esc closes the list first", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = (f: string) => readFileSync(path.join(here, "..", "src", f), "utf8");
  const canvas = src("ui/DesignCanvas.tsx");
  // the list is drawn only while open (no longer for every single-apartment selection)
  assert.match(canvas, /\{listShown && listApt && \(\s*<div className="sn-designs sn-hit-ignore"/);
  assert.match(canvas, /const listShown = listOpen && !!listApt && rows\.length > 0 && !\(inside && !wallsView\);/);
  // the close button closes the list and ends the preview; it no longer clears the selection
  assert.match(canvas, /className="sd-iconbtn sn-designs-x"[^>]*onClick=\{closeList\}/);
  assert.doesNotMatch(canvas, /sn-designs-x"[^>]*onSelect\(\[\]\)/);
  assert.match(canvas, /const closeList = \(\) => \{\s*setListOpen\(false\);\s*setPreview\(null\);\s*\};/);
  // Esc: the open list first (the selection stays), else the selection as before
  assert.match(canvas, /else if \(e\.key === "Escape" && listShownRef\.current\.shown\) listShownRef\.current\.close\(\);[^\n]*\n\s*else if \(e\.key === "Escape"\) \{\s*setDraft\(null\);\s*setOpenPin\(null\);\s*onSelect\(\[\]\);/);
  // sticky across apartments, closed after deselecting or entering
  assert.match(canvas, /useEffect\(\(\) => setListOpen\(\(o\) => listOpenNext\(o, selection, inside\)\), \[selection, inside\]\);/);
  // the chip and the room's tag get the button
  assert.match(canvas, /designsFor: designsToggle,/);
  assert.match(canvas, /designs=\{designsToggle\(roomTag\.apt\)\}/);
  assert.match(src("ui/editor/FloorLevel.tsx"), /\{sheet && <SheetIcon link=\{sheet\} onOpen=\{view\.openSheet!\} \/>\}\s*\{designs && designs\.count > 0 && <DesignsButton \{\.\.\.designs\} \/>\}/);
});
