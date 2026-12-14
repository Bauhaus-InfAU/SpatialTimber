// The settings of the studio in the page (AP31 layer 1, EXTEND.md 1.4 to 1.6; H087; src/studio/settings.ts,
// src/ui/useSettings.ts): the fallbacks of look.ts are the schema's defaults; a value from the server is taken only when
// it is of its kind and in its range, else its default; a changed name reaches every label (the helpers and the
// rendered panels, and no label keeps a name of its own); a changed zoom value changes the level of detail of the canvas
// and the editor; a changed door width changes the drawn door in all four directions it can open to, in the canvas, the
// editor's swing flags and the rendered plan; the change line under a reply offers Undo, then reads "undone".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { fileLabel } from "../src/brief/model";
import { usageNote } from "../src/design/model";
import type { Placed, XY } from "../src/design/model";
import { cellPx, detailOf, drawnDoors, drawnEntrance, planDoors } from "../src/studio/canvasDraw";
import { describeChange } from "../src/studio/chat";
import { chips } from "../src/studio/context";
import type { JobView } from "../src/studio/contract";
import { setDoorDetail, swingsOf } from "../src/studio/editor/doors";
import { wallsPermission } from "../src/studio/jobs";
import { DOOR_DRAWN_M, NAMES, TYPE_COLOURS, ZOOM_PX } from "../src/studio/look";
import { sheetOf } from "../src/studio/nameTag";
import { normChat } from "../src/studio/normalize";
import { targetWords } from "../src/studio/perfMark";
import { noTools, servesWords } from "../src/studio/ptools";
import {
  DEFAULT_SETTINGS, SETTING_DEFS, fallbackOf, layoutsColoured, setSettingsNow, settingsCardOf, settingsLineEnd, settingsNow, settingsOf, titleParts, typeColour, typesColoured,
} from "../src/studio/settings";
import type { Settings } from "../src/studio/settings";
import { SettingsLine } from "../src/ui/SettingsLine";
import { DocumentsButton } from "../src/ui/DocumentsPanel";
import { JobsPanel } from "../src/ui/JobsPanel";
import { PlanDoors } from "../src/ui/editor/PlanSvg";
import { detailOut } from "../src/ui/editor/FloorLevel";
import type { EditorView } from "../src/ui/editor/EditorLayer";
import { SettingsContext } from "../src/ui/useSettings";
import { mk } from "./editor/helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const html = (el: ReactNode) => renderToString(el as Parameters<typeof renderToString>[0]).replace(/<!-- -->/g, "");
const within = (s: Settings, el: ReactNode) => html(createElement(SettingsContext.Provider, { value: s }, el));
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;
const dist = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const mid = (d: { a: XY; b: XY }): XY => [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];

/** The settings with other values, as the route would answer after a change. */
const changed = (values: Record<string, unknown>, rev = 7): Settings => settingsOf({ rev, values });

// ------------------------------------------------------------------------------------------------ the fallbacks --

test("the fallbacks of look.ts are the schema's defaults, every setting with the same kind and range", () => {
  const schema = JSON.parse(readFileSync(path.join(here, "..", "..", "server", "src", "stc_studio", "settings.schema.json"), "utf8")) as {
    settings: { key: string; kind: string; min: number | null; max: number | null; default: unknown; above: string | null }[];
  };
  assert.deepEqual(schema.settings.map((d) => d.key).sort(), SETTING_DEFS.map((d) => d.key).sort(), "the page reads every setting of the schema, no other");
  for (const d of schema.settings) {
    const p = SETTING_DEFS.find((x) => x.key === d.key)!;
    assert.equal(p.kind, d.kind, d.key);
    assert.equal(p.min, d.min, `${d.key}: min`);
    assert.equal(p.max, d.max, `${d.key}: max`);
    assert.equal(fallbackOf(p), d.default, `${d.key}: the fallback is the schema's default`);
  }
  assert.equal(schema.settings.find((d) => d.key === "zoom.furniture_from_px")!.above, "zoom.rooms_from_px");
  assert.deepEqual(DEFAULT_SETTINGS.zoom, ZOOM_PX);
  assert.deepEqual(DEFAULT_SETTINGS.doors, DOOR_DRAWN_M);
  assert.deepEqual(DEFAULT_SETTINGS.colours, TYPE_COLOURS);
  assert.deepEqual(DEFAULT_SETTINGS.names, NAMES);
  assert.equal(DEFAULT_SETTINGS.rev, null, "not loaded");
});

test("the settings from the server: every value of its kind and in its range taken; a missing one at its default", () => {
  const s = changed({
    "doors.inside_drawn_m": 0.8, "doors.entrance_drawn_m": 1.2, "zoom.rooms_from_px": 10, "zoom.furniture_from_px": 30,
    "colours.type.2r": "#00AA11", "names.brief": "  Brief  ", "names.jobs": "Jobs", "names.job": "job", "names.numbers": "Numbers", "names.sheet": "job sheet",
    "names.documents": "Files", "some.newer_key": 5,
  }, 12);
  assert.equal(s.rev, 12);
  assert.deepEqual(s.doors, { door: 0.8, entrance: 1.2 });
  assert.deepEqual(s.zoom, { rooms: 10, furniture: 30 });
  assert.equal(s.colours["2r"], "#00aa11", "a colour as #rrggbb, lower case");
  assert.equal(s.colours["1r"], TYPE_COLOURS["1r"], "missing: its default");
  assert.deepEqual(s.names, { knowledge: "Brief", tasks: "Jobs", task: "job", performance: "Numbers", sheet: "job sheet", documents: "Files" });
  assert.deepEqual(s.bad, [], "a key the page does not know is ignored");
  assert.deepEqual(settingsOf(null), { ...DEFAULT_SETTINGS, bad: [] });
  assert.deepEqual(settingsOf({ rev: 3 }).doors, DOOR_DRAWN_M, "no values: the defaults");
});

test("a bad value from the server falls back to its default, and is named", () => {
  const bad: [string, unknown][] = [
    ["doors.inside_drawn_m", "0.8"], ["doors.inside_drawn_m", 1.5], ["doors.inside_drawn_m", 0.1], ["doors.inside_drawn_m", null], ["doors.entrance_drawn_m", true],
    ["zoom.rooms_from_px", 0], ["zoom.rooms_from_px", 41], ["zoom.furniture_from_px", 200], ["zoom.furniture_from_px", [24]],
    ["colours.type.1r", "red"], ["colours.type.1r", "#12345"], ["colours.type.1r", "#12345g"], ["colours.type.1r", "url(x)"], ["colours.type.1r", "#123456;background:red"], ["colours.type.1r", 0xff0000],
    ["names.brief", ""], ["names.brief", "   "], ["names.brief", "x".repeat(31)], ["names.brief", `a${String.fromCharCode(10)}b`], ["names.brief", `a${String.fromCharCode(0x2028)}b`],
    ["names.brief", `a${String.fromCharCode(0)}`], ["names.brief", 5], ["names.brief", { html: "<b>x</b>" }],
  ];
  for (const [key, v] of bad) {
    const s = changed({ [key]: v });
    const d = SETTING_DEFS.find((x) => x.key === key)!;
    assert.equal((s[d.part] as Record<string, unknown>)[d.field], fallbackOf(d), `${key} = ${JSON.stringify(v)}: the default`);
    assert.equal(s.bad.length, 1, `${key} = ${JSON.stringify(v)}: named`);
    assert.ok(s.bad[0].startsWith(key), s.bad[0]);
  }
  // furniture not above the rooms: both at their defaults
  const z = changed({ "zoom.rooms_from_px": 30, "zoom.furniture_from_px": 20 });
  assert.deepEqual(z.zoom, ZOOM_PX);
  assert.ok(z.bad.some((x) => x.includes("not above")), z.bad.join("; "));
  // a bad value keeps the good ones
  const m = changed({ "doors.inside_drawn_m": 0.7, "doors.entrance_drawn_m": "wide", "names.sheet": "drawing board" });
  assert.deepEqual([m.doors.door, m.doors.entrance, m.names.sheet], [0.7, DOOR_DRAWN_M.entrance, "drawing board"]);
  // a bad revision: not loaded
  for (const rev of [-1, 1.5, "3", null]) assert.equal(settingsOf({ rev, values: {} }).rev, null, String(rev));
  // markup in a name is text: taken as it is (1 to 30 characters), and shown escaped, never as markup
  const t = changed({ "names.documents": "<b>Files</b>" });
  assert.equal(t.names.documents, "<b>Files</b>");
  const out = within(t, createElement(DocumentsButton, { open: false, onToggle: () => undefined }));
  assert.ok(out.includes("&lt;b&gt;Files&lt;/b&gt;") && !out.includes("<b>Files</b>"), out);
});

// ------------------------------------------------------------------------------------------------------ names --

const OTHER = changed({ "names.brief": "Kbase", "names.jobs": "Jobz", "names.job": "jobz", "names.numbers": "Scorez", "names.sheet": "drawing board", "names.documents": "Filez" });

test("a changed name reaches every label: the helpers' words", () => {
  const n = OTHER.names;
  const D = { accepted: "J7/F2-03/A", designs: [{ id: "J7/F2-03/A", job: "J7", letter: "A", variant: "J7-A", accepted: true }] };
  assert.equal(sheetOf(D as never, "J7/F2-03/A", n)!.title, "Open the drawing board of J7-A (jobz J7)");
  const ch = chips({ selection: [], sheet: "J7", comments: [], excluded: new Set(), attached: new Set() }, n);
  assert.deepEqual([ch[0].label, ch[0].title], ["Drawing board J7", "The drawing board of J7 is open"]);
  assert.equal(fileLabel("measures", n), "Scorez");
  assert.equal(fileLabel("criteria", n), "Criteria");
  assert.equal(servesWords({ serves: { file: "measures", id: "m1", inBrief: false } } as never, n), "Scorez: the line m1 is no longer in the Kbase");
  assert.ok(noTools(n).includes("When a jobz's agent proposes a tool that computes a line of the Kbase"), noTools(n));
  assert.ok(wallsPermission(["F2-01", "F2-02", "F2-03", "F2-04"].map((id) => ({ id })), n).includes("of this jobz (F2-01 to F2-04)"));
  assert.ok(targetWords({ target: null } as never, n.knowledge).includes("the line in the Kbase states none"));
  assert.ok(usageNote(n.task).startsWith("What this jobz would cost"));
  assert.deepEqual(titleParts(n.sheet), { head: "Drawing", rest: "board" });
  assert.deepEqual(titleParts("Notes"), { head: "", rest: "Notes" });
  // words made outside a render (a message after a click, the chat's changed lines) read the settings in use
  const before = settingsNow();
  try {
    setSettingsNow(OTHER);
    assert.equal(describeChange({ file: "measures", id: "m1", change: "ticked", before: "", after: "Hall share" } as never).where, "Scorez");
    assert.equal(fileLabel("measures"), "Scorez");
    assert.ok(noTools().includes("Kbase"));
    assert.ok(usageNote().includes("jobz"));
    assert.equal(sheetOf(D as never, "J7/F2-03/A")!.title, "Open the drawing board of J7-A (jobz J7)");
  } finally {
    setSettingsNow(before);
  }
  assert.equal(fileLabel("measures"), NAMES.performance, "back to the settings in use");
});

const job = (over: Partial<JobView> = {}): JobView => ({ id: "J8", kind: "design", title: "Bedrooms to the courtyard", apartments: [{ id: "F2-03", start: "new" }], summary: "", suggested: null, agent: null, state: "done", ...over }) as JobView;

test("a changed name reaches every label: the rendered panels", () => {
  const j = { jobs: [job()], queue: null, error: null, busy: false, setLimit: () => undefined, stop: () => undefined } as never;
  const panel = (s: Settings) => within(s, createElement(JobsPanel, { j, sheet: null, onOpenSheet: () => undefined }));
  const a = panel(DEFAULT_SETTINGS);
  assert.ok(a.includes('aria-label="Tasks"') && a.includes(">Tasks<") && a.includes("open the design sheet"), a);
  const b = panel(OTHER);
  assert.ok(b.includes('aria-label="Jobz"') && b.includes(">Jobz<") && b.includes("open the drawing board") && !b.includes("Tasks") && !b.includes("design sheet"), b);
  const docs = within(OTHER, createElement(DocumentsButton, { open: false, onToggle: () => undefined }));
  assert.ok(docs.includes(">Filez<") && !docs.includes("Documents<"), docs);
});

test("no label keeps a name of its own: the names and look values are read from the settings everywhere", () => {
  const src = path.join(here, "..", "src");
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f)) files.push(p);
    }
  };
  walk(src);
  const rel = (p: string) => path.relative(src, p).split(path.sep).join("/");
  // the fallbacks are imported only by the settings and as the default arguments of the drawing helpers
  const mayImport = new Set(["studio/look.ts", "studio/settings.ts", "studio/canvasDraw.ts", "studio/editor/doors.ts", "studio/editor/furniture.ts"]);
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const found: string[] = [];
  for (const f of files) {
    const r = rel(f);
    if (r === "studio/look.ts") continue;
    const code = strip(readFileSync(f, "utf8"));
    if (/from "(\.\.?\/)+(next\/)?look"/.test(code) && !mayImport.has(r)) found.push(`${r} imports look.ts`);
    for (const name of ["Design Knowledge", "Design performance", "esign sheet"]) if (code.includes(name)) found.push(`${r}: "${name}"`);
    if (/\bNAMES\b/.test(code) && r !== "studio/settings.ts") found.push(`${r}: NAMES`);
  }
  assert.deepEqual(found, []);
});

// --------------------------------------------------------------------------------------------- level of detail --

test("a changed zoom value changes the level of detail, on the canvas and in the editor", () => {
  const z = changed({ "zoom.rooms_from_px": 20, "zoom.furniture_from_px": 50 }).zoom;
  assert.deepEqual(z, { rooms: 20, furniture: 50 });
  // a 0.625 m cell 16 px on screen: rooms at the defaults (from 14), outlines at 20; 45 px: furniture at the defaults
  // (from 40), rooms at 50
  assert.equal(detailOf(16), 1);
  assert.equal(detailOf(16, null, z), 0);
  assert.equal(detailOf(45), 2);
  assert.equal(detailOf(45, null, z), 1);
  assert.equal(detailOf(55, null, z), 2);
  // lower values: the rooms appear earlier
  assert.equal(detailOf(8, null, { rooms: 6, furniture: 10 }), 1);
  // the band around a threshold follows the setting
  assert.equal(detailOf(19, 1, z), 1, "just under 20 coming from the rooms: stays");
  assert.equal(detailOf(21, 0, z), 0, "just over 20 coming from the outlines: stays");
  // the editor's level outside reads the settings handed with the view
  const view = (zoom?: Settings["zoom"]) => ({ u: (px: number) => (px * 62.5) / 1000, size: { w: 1000, h: 700 }, settings: zoom ? { ...DEFAULT_SETTINGS, zoom } : undefined }) as unknown as EditorView;
  assert.equal(cellPx(62.5, 1000), 10);
  const v16 = (zoom?: Settings["zoom"]) => ({ ...(view(zoom) as object), u: (px: number) => (px * 39.0625) / 1000 }) as unknown as EditorView;
  for (let i = 0; i < 2; i++) assert.equal(detailOut(v16()), 1, "16 px a cell: the rooms at the defaults");
  for (let i = 0; i < 2; i++) assert.equal(detailOut(v16(z)), 0, "16 px a cell: the outlines from 20");
});

// --------------------------------------------------------------------------------------------------- the doors --

// a bedroom above a corridor (y up), a door of 2 cells (1.25 m) in the wall between them, and the same turned upright
const H: Placed = {
  placed: true, storey: 1, grid_m: 0.625,
  rooms: [
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 4.6875, cells: 12, rings: [[[0, 1.25], [2.5, 1.25], [2.5, 3.125], [0, 3.125]]], label: [1.25, 2.2] },
    { key: "h", type: "Corridor", name: "Corridor", area_m2: 3.125, cells: 8, rings: [[[0, 0], [2.5, 0], [2.5, 1.25], [0, 1.25]]], label: [1.25, 0.6] },
  ],
  doors: [{ room: "b", from: "h", entrance: false, a: [0.625, 1.25], b: [1.875, 1.25] }],
};
const V: Placed = {
  ...H,
  rooms: [
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 4.6875, cells: 12, rings: [[[1.25, 0], [3.125, 0], [3.125, 2.5], [1.25, 2.5]]], label: [2.2, 1.25] },
    { key: "h", type: "Corridor", name: "Corridor", area_m2: 3.125, cells: 8, rings: [[[0, 0], [1.25, 0], [1.25, 2.5], [0, 2.5]]], label: [0.6, 1.25] },
  ],
  doors: [{ room: "b", from: "h", entrance: false, a: [1.25, 0.625], b: [1.25, 1.875] }],
};

test("a changed door width changes the drawn door in all four directions it opens to, and the entrance", () => {
  const w = changed({ "doors.inside_drawn_m": 0.7, "doors.entrance_drawn_m": 0.95 }).doors;
  assert.deepEqual(w, { door: 0.7, entrance: 0.95 });
  // up (into the bedroom above), down (into the corridor), right and left, each hinged at either end
  const seen = new Set<string>();
  for (const [plan, opens, dirName] of [[H, undefined, "up"], [H, "from", "down"], [V, undefined, "right"], [V, "from", "left"]] as [Placed, "from" | undefined, string][]) {
    for (const hinge of [undefined, "high"] as ("high" | undefined)[]) {
      const d: Placed = { ...plan, doors: [{ ...plan.doors[0], ...(hinge ? { hinge } : {}), ...(opens ? { opens } : {}) }] };
      const [open] = planDoors(d);
      const [x0] = drawnDoors(d);
      const [x] = drawnDoors(d, w);
      const what = `${dirName}, hinge ${hinge ?? "low"}`;
      assert.ok(near(open.width, 1.25), `${what}: the plan keeps its opening`);
      assert.ok(near(x0.width, 0.9) && near(x.width, 0.7) && near(dist(x.a, x.b), 0.7), `${what}: drawn 0.70 m (was 0.90 m)`);
      assert.ok(near(mid(x)[0], mid(open)[0]) && near(mid(x)[1], mid(open)[1]), `${what}: centred on its opening`);
      assert.ok(near(dist(x.a, x.leaf), 0.7), `${what}: the leaf 0.70 m long`);
      assert.deepEqual(x.toward, x0.toward, `${what}: opens to the same side`);
      seen.add(x.toward.join(","));
    }
  }
  assert.deepEqual([...seen].sort(), ["-1,0", "0,-1", "0,1", "1,0"], "the leaf swung to each of the four directions");
  // her canvas's entrance (2 cells): 0.95 m, centred
  const e = drawnEntrance({ a: { x: 0, y: 5 }, b: { x: 1.25, y: 5 }, inward: { x: 0, y: -1 } }, w);
  assert.ok(near(e.b.x - e.a.x, 0.95) && near((e.a.x + e.b.x) / 2, 0.625));
});

test("a changed door width changes the editor's swings (its furniture flags) and the rendered plan's doors", () => {
  const G = 0.625;
  const p = mk(["bbbbbb", "bbbbbb", "hhhhhh", "hhhhhh"], [{ room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] }]);
  for (const [hinge, opens] of [["low", "room"], ["high", "room"], ["low", "from"], ["high", "from"]] as const) {
    const q = setDoorDetail(setDoorDetail(p, [0.5, 2], "hinge", hinge).plan, [0.5, 2], "opens", opens).plan;
    const [s0] = swingsOf(q, G);
    const [s] = swingsOf(q, G, { door: 0.7, entrance: 1.1 });
    assert.ok(near(s0.r, 0.9) && near(s.r, 0.7), `${hinge} ${opens}: the swing's radius ${s.r}`);
    assert.ok(near(Math.abs(s.c[0] - G), 0.35), `${hinge} ${opens}: hinged 0.35 m from the middle`);
  }
  // the plan drawn by the canvas, the editor and the try-out page: the door at the width of the settings in use
  const doorAt = (s: Settings) => {
    const out = within(s, createElement("svg", null, createElement(PlanDoors, { d: H, dy: 0, u: (px: number) => px / 100, detail: 1 })));
    const m = /<line class="dz-gap" x1="([-\d.e]+)" y1="([-\d.e]+)" x2="([-\d.e]+)" y2="([-\d.e]+)"/.exec(out);
    assert.ok(m, out);
    return Math.hypot(Number(m![3]) - Number(m![1]), Number(m![4]) - Number(m![2]));
  };
  assert.ok(near(doorAt(DEFAULT_SETTINGS), 0.9, 1e-6));
  assert.ok(near(doorAt(changed({ "doors.inside_drawn_m": 0.7 })), 0.7, 1e-6));
});

// ------------------------------------------------------------------------------------------------ type colours --

test("a changed type colour reaches the canvas's units and the type list; other types keep their own", () => {
  const s = changed({ "colours.type.2r": "#123abc" });
  assert.equal(typeColour(s, { name: "2r", color: "#f2a54a" }), "#123abc");
  assert.equal(typeColour(s, { name: "1r", color: "#000000" }), TYPE_COLOURS["1r"], "the setting, not the project's own");
  assert.equal(typeColour(s, { id: "t2", name: "", color: "#000000" }), "#123abc", "by its id when it has no name");
  assert.equal(typeColour(s, { name: "Studio", id: "t2", color: "#445566" }), "#445566", "a type the settings do not colour");
  const types = typesColoured([{ id: "t2", name: "2r", color: "#f2a54a" }], s);
  assert.equal(types[0].color, "#123abc");
  const lay = layoutsColoured([{ units: [{ typeName: "2r", typeId: "t2", color: "#f2a54a" }, { typeName: "Loft", typeId: "t9", color: "#999999" }] }], s);
  assert.deepEqual(lay[0].units.map((u) => u.color), ["#123abc", "#999999"]);
});

// ---------------------------------------------------------------------------------------- the line and its Undo --

const CARD = { type: "settings", id: "G3", settings: { id: "G3", text: "Changed for the whole studio: interior doors as drawn 0.70 m (was 0.90 m).", undone: null, can_undo: true, undo_of: null, changed_again: [], kept: [] } };

test("the change line under the reply: its words, Undo; after Undo, undone; changed again since, no Undo", () => {
  const chat = normChat({ running: false, turns: [{ n: 4, at: "2026-10-20T10:00:00Z", user: "doors 70 cm", state: "done", reply: "Done.", cards: [CARD] }], settings_rev: 5 }, "C:/p");
  assert.equal(chat.settings_rev, 5);
  assert.equal(chat.turns[0].settings!.length, 1);
  const c = chat.turns[0].settings![0];
  assert.deepEqual(settingsLineEnd(c), { undo: true, note: null });
  const line = html(createElement(SettingsLine, { c, onUndo: async () => undefined }));
  assert.ok(line.includes("interior doors as drawn 0.70 m (was 0.90 m)") && /<button[^>]*>Undo<\/button>/.test(line) && line.includes('data-settings="G3"'), line);
  const undone = settingsCardOf({ ...CARD, settings: { ...CARD.settings, undone: "G4", can_undo: false } })!;
  assert.deepEqual(settingsLineEnd(undone), { undo: false, note: "undone" });
  const u = html(createElement(SettingsLine, { c: undone, onUndo: async () => undefined }));
  assert.ok(u.includes(">undone<") && !u.includes(">Undo<") && u.includes("bc-settings undone"), u);
  const again = settingsCardOf({ ...CARD, settings: { ...CARD.settings, can_undo: false, changed_again: [{ key: "doors.inside_drawn_m", by: "G5" }] } })!;
  assert.deepEqual(settingsLineEnd(again), { undo: false, note: "changed again since (doors.inside_drawn_m by G5)" });
  // a card the server could not fill in: its id in words, no Undo
  const empty = settingsCardOf({ type: "settings", id: "G9", settings: null })!;
  assert.ok(empty.text.includes("G9") && !settingsLineEnd(empty).undo);
  // the words are text, never markup
  const tricky = settingsCardOf({ ...CARD, settings: { ...CARD.settings, text: 'Changed for the whole studio: name of the brief panel "<img src=x>" (was "Design Knowledge").' } })!;
  const t = html(createElement(SettingsLine, { c: tricky }));
  assert.ok(t.includes("&lt;img src=x&gt;") && !t.includes("<img"), t);
  // an older server: no settings cards, no revision
  const old = normChat({ running: false, turns: [{ n: 1, at: "2026-10-20T10:00:00Z", user: "hi", state: "done", reply: "Hello.", cards: [] }] }, "C:/p");
  assert.deepEqual([old.settings_rev, old.turns[0].settings], [null, []]);
});
