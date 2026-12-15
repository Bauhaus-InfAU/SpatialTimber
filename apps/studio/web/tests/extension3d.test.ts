// The extension in 3D, style A "Cardboard" (src/site/extension3d, ui's EXTENSION_3D): Cardboard is the view, the look
// before it only with ?ext3d=today; the colours follow the three modes (type colours, an apartment's rooms with the
// rest faded, a measure over everything); a missing apartment or value is no face but the hatch; the core and the
// corridors are white card, the stair treads and the turn landing flat (top faces only, no risers, no slab; ui's buildCore
// with its landings), the lift's shaft see-through; faded apartments keep their outline only; the base building
// is light once an extension stands and the clay pick before one or while the building is set up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTENSION_3D, MEASURE_RAMP, SITE_3D, TYPE_COLOUR, rampColour, roomLine3D } from "@spatialtimber/ui";
import { extStyle, readExtStyle } from "../src/site/extension3d/style";
import { baseOf, colours, dashColour } from "../src/site/extension3d/colours";
import { core3d, coreTypeFor, entryOf } from "../src/site/extension3d/core";
import type { Quad } from "../src/site/extension3d/core";
import { buildExtension, EXT_M, storeysShown } from "../src/site/extension3d/build";
import type { ExtLayer } from "../src/site/extension3d/build";
import type { StoreysData } from "../src/site/storeysData";
import { tipOf, typeWords } from "../src/site/extension3d/hover";
import type { XY } from "../src/design/model";

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const D = EXTENSION_3D.dark;

test("the switch: Cardboard, the look before it only with ?ext3d=today", () => {
  assert.equal(extStyle(), "cardboard");                                // node: no page, the default
  assert.equal(readExtStyle(""), "cardboard");
  assert.equal(readExtStyle("?ext3d=today"), "today");
  for (const gone of ["massing", "plates", "lines", "cardboard", "nonsense"]) assert.equal(readExtStyle(`?ext3d=${gone}`), "cardboard", gone);
});

const typeOf = (apt: string) => (apt === "A" ? TYPE_COLOUR["2r"] : apt === "B" ? TYPE_COLOUR["4r"] : null);
const bed = { key: "r1", type: "Bedroom" };
const kitchen = { key: "r2", type: "Kitchen" };

test("by default every room in its apartment's type colour, its line a darker hue of it; no apartment: missing", () => {
  const c = colours({ dark: true, typeOf, selection: [], paint: null });
  assert.equal(c.mode, "type");
  assert.deepEqual(c.room("A", bed), { col: TYPE_COLOUR["2r"], line: roomLine3D(TYPE_COLOUR["2r"]), look: "solid" });
  assert.equal(c.apartment("B").col, TYPE_COLOUR["4r"]);
  assert.equal(c.apartment("unknown").look, "missing");
  assert.equal(c.room("unknown", bed).look, "missing");
  assert.deepEqual(c.shared(), { col: D.core.floor, line: D.core.line, look: "solid" });
  assert.deepEqual(c.shared("shaft"), { col: D.core.shaft, line: D.core.line, look: "solid" });
  assert.equal(c.shared("tread").col, D.core.tread);
});

test("an apartment selected: its rooms in the room colours, everything else a ghost (its own colour, the ghost's edge)", () => {
  for (const dark of [true, false]) {
    const T = EXTENSION_3D[dark ? "dark" : "light"];
    const c = colours({ dark, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
    assert.equal(c.mode, "rooms");
    assert.deepEqual(c.room("A", bed), { col: T.room.bedroom, line: T.roomLine.bedroom, look: "solid" });
    assert.equal(c.room("A", kitchen).col, T.room.kitchen);
    assert.deepEqual(c.room("B", bed), { col: TYPE_COLOUR["4r"], line: T.ghost.edge, look: "faded" });
    assert.equal(c.apartment("B").look, "faded");
    assert.equal(c.apartment("unknown").look, "faded", "the rest fades, a missing place too");
    assert.deepEqual(c.shared(), { col: T.core.floor, line: T.ghost.edge, look: "faded" });
    assert.ok(T.ghost.faceOpacity >= 0.08 && T.ghost.faceOpacity <= 0.12, "semi-transparent as the old demonstrator's ghosts");
  }
});

test("a measure shown: its ramp; a room it leaves out faded; an apartment without a value missing; the others ghosts while one is selected", () => {
  const paint = { line: "daylight", title: "Daylight", units: [{ apartment: "A", room: "r1", t: 0, miss: false }, { apartment: "A", room: "r2", t: 0.95, miss: false }, { apartment: "B", room: null, t: 0.5, miss: true }] };
  const c = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint });
  assert.equal(c.mode, "measure");
  assert.equal(c.room("A", bed).col, rampColour(0));
  assert.equal(c.room("A", kitchen).col, rampColour(0.95));
  assert.equal(c.room("A", { key: "r9", type: "WC" }).look, "faded");
  assert.equal(c.apartment("A").col, rampColour(0.95));                // as one box: its worst room
  // A selected: B and C are ghosts in their measure colours
  assert.equal(c.room("B", bed).col, MEASURE_RAMP[9]);
  assert.equal(c.room("B", bed).look, "faded");
  assert.equal(c.shared().look, "faded");
  // nothing selected: everything in its value, the one without a value missing
  const c0 = colours({ dark: true, typeOf, selection: [], paint });
  assert.equal(c0.room("B", bed).col, MEASURE_RAMP[9]);
  assert.equal(c0.room("B", bed).look, "solid");
  assert.equal(c0.apartment("C").look, "missing");
  assert.equal(c0.room("C", bed).look, "missing");
  assert.equal(c0.shared().look, "solid");
});

test("the base building: light once an extension stands, the clay pick before one and while Building is set up", () => {
  for (const dark of [true, false]) {
    const t = dark ? "dark" : "light";
    assert.deepEqual(baseOf({ extension: true, editing: false, dark }), EXTENSION_3D[t].base.built);
    assert.deepEqual(baseOf({ extension: false, editing: false, dark }), EXTENSION_3D[t].base.editing);
    assert.deepEqual(baseOf({ extension: true, editing: true, dark }), EXTENSION_3D[t].base.editing);
    assert.equal(baseOf({ extension: true, editing: true, dark }).wall, SITE_3D[t].pick.wall);
    assert.notEqual(baseOf({ extension: true, editing: false, dark }).wall, SITE_3D[t].pick.wall);
  }
});

const contour = rect(0, 0, 30, 12);
const flat = (q: Quad) => q.every((p) => Math.abs(p[1] - q[0][1]) < 1e-9);
const upright = (q: Quad) => Math.abs(q[0][1] - q[1][1]) < 1e-9 && Math.abs(q[2][1] - q[0][1]) > 0.1;

test("the core: flat card treads and ui's turn landing (no risers, no thickness), the shaft four upright cards, a well", () => {
  assert.equal(coreTypeFor(5, 6.25), "stair-wrap");
  assert.equal(coreTypeFor(5.625, 3.125), "twin-lift");
  assert.equal(entryOf({ x: 0, y: -1 }), "bottom");
  assert.equal(entryOf({ x: 0, y: 1 }), "top");
  assert.equal(entryOf({ x: 1, y: 0 }), "left");
  const h = 3;
  for (const ring of [rect(10, 0, 15, 6.25), rect(10, 0, 15.625, 3.125)]) {
    const k = core3d(ring, [contour], h);
    assert.ok(k);
    assert.ok(k!.treads.length > 5, `treads: ${k!.treads.length}`);
    assert.ok(k!.treads.every(flat), "every tread is a top face only");
    const ys = k!.treads.map((q) => q[0][1]);
    assert.ok(Math.max(...ys) <= h + 1e-9 && Math.max(...ys) > h - 0.3, `the stair reaches the next floor: ${Math.max(...ys)}`);
    assert.ok(Math.min(...ys) >= 0 && Math.min(...ys) < 0.3);
    assert.equal(k!.landings.length, 1, "one landing at the turn (the floor landing is the core's floor card)");
    assert.ok(flat(k!.landings[0]));
    const ly = k!.landings[0][0][1];
    assert.ok(ly > 0.5 && ly < h - 0.5, `the landing halfway up: ${ly}`);
    assert.equal(k!.shaft.length, 4);
    assert.ok(k!.shaft.every(upright));
    const [x0, y0, x1, y1] = [ring[0][0], ring[0][1], ring[2][0], ring[2][1]];
    const inCore = ([x, , z]: [number, number, number]) => x >= x0 - 1e-6 && x <= x1 + 1e-6 && z >= y0 - 1e-6 && z <= y1 + 1e-6;
    assert.ok([...k!.treads, ...k!.landings, ...k!.shaft].every((q) => q.every(inCore)), "everything inside the core");
    assert.ok(k!.well && k!.well.every(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1), "the well lies inside the core");
  }
  // not a rectangle: no plan, the core is its floor only
  assert.equal(core3d([[0, 0], [5, 0], [6, 6], [0, 5]], [contour], h), null);
});

/** Two storeys of a 30 x 12 m building: A with two rooms drawn, B without, C a place without an apartment; a corridor
 *  and a core. */
function data(): StoreysData {
  const units = [
    { apt: "A", rings: [rect(0, 0, 10, 12)], plan: { rooms: [{ key: "r1", type: "Bedroom", rings: [rect(0, 0, 10, 6)] }, { key: "r2", type: "Kitchen", rings: [rect(0, 6, 10, 12)] }] } },
    { apt: "B", rings: [rect(20, 0, 25, 12)], plan: null },
    { apt: "C", rings: [rect(25, 0, 30, 12)], plan: null },
  ];
  const floors = [0, 1].map((f) => ({ dy: f * 20, input: { contours: [contour], units, corridors: [rect(15, 6.25, 20, 12)], cores: [rect(10, 0, 15, 6.25)] } }));
  return { floors, cores: [rect(10, 0, 15, 6.25)], selection: [], model: { layouts: [], offset: 20, apartments: [], shown: {}, box: null } } as unknown as StoreysData;
}
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hasColour = (l: ExtLayer, hex: string) => {
  const c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  for (let i = 0; i < l.colors.length; i += 3) if (c.every((v, k) => Math.abs(l.colors[i + k] - v) < 1e-4)) return true;
  return false;
};

test("Cardboard: room boxes of the storey's height, white card floors, the dashed apartment lines, a missing place hatched", () => {
  const h = 3;
  const c = colours({ dark: true, typeOf, selection: [], paint: null });
  const b = buildExtension(data(), c, h, 0.16);
  assert.equal(b.storeys.length, 2);
  for (const s of b.storeys) {
    assert.ok(s.solid.positions.length > 0 && s.solid.positions.length === s.solid.colors.length);
    assert.equal(s.solid.positions.length % 9, 0);
    for (let i = 1; i < s.solid.positions.length; i += 3) assert.ok(s.solid.positions[i] <= h + 1e-6, `nothing above the storey: ${s.solid.positions[i]}`);
    assert.equal(s.top, h);
    assert.ok(hasColour(s.solid, D.core.floor), "the white card (the corridor's and the core's floor, the stair)");
    assert.ok(s.missing.length > 0 && s.missing.length % 9 === 0, "C: no face but the hatch's box");
    assert.equal(s.faded.positions.length, 0, "nothing faded without a selection");
    assert.ok(s.dashed.length > 0 && s.dashed.length % 2 === 0);
    assert.ok(s.lines.positions.length > 0 && s.lines.positions.length === s.lines.colors.length);
    assert.ok(hasColour(s.lines, roomLine3D(TYPE_COLOUR["2r"])), "room lines a darker hue of the face");
    assert.ok(hasColour(s.lines, D.missing.edge), "the missing box's edges");
    assert.equal(s.shaft.positions.length, 4 * 2 * 9, "the lift's shaft: four cards in their own see-through layer");
    assert.ok(hasColour(s.lines, D.core.line), "the shaft's edges and the core's lines in full");
    // the corridor's floor is a card: one height only, just over the floor
    const ys = new Set<number>();
    for (let i = 1; i < s.solid.positions.length; i += 3) ys.add(Math.round(s.solid.positions[i] * 1000) / 1000);
    assert.ok(ys.has(EXT_M.card));
  }
  // the dashed line: along the top and down the corners; its foot ring apart (drawn on the lowest storey shown)
  for (const s of b.storeys) {
    assert.equal(s.dashed.filter((p) => Math.abs(p[1] - EXT_M.card) < 1e-6).length, 0, "no foot in the top line");
    assert.ok(s.foot.length > 0 && s.foot.every((p) => Math.abs(p[1] - EXT_M.card) < 1e-6));
  }
});

test("Cardboard with an apartment selected: it stays solid, the rest goes to the ghost layers", () => {
  const c = colours({ dark: false, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
  const b = buildExtension(data(), c, 3, 0.12);
  const L = EXTENSION_3D.light;
  for (const s of b.storeys) {
    assert.ok(hasColour(s.solid, L.room.bedroom) && hasColour(s.solid, L.room.kitchen), "A's rooms solid");
    assert.ok(!hasColour(s.solid, L.core.floor), "the core and the corridor fade with the rest");
    assert.ok(hasColour(s.faded, TYPE_COLOUR["4r"]), "a ghost keeps its own colour");
    assert.ok(hasColour(s.faded, L.core.floor));
    assert.equal(s.missing.length, 0, "a missing place fades too");
    // one white dash for every apartment, the ghosts too: as many line points as without a selection
    assert.equal(s.dashed.length, buildExtension(data(), colours({ dark: false, typeOf, selection: [], paint: null }), 3, 0.12).storeys[s.index].dashed.length);
    assert.ok(s.fadedLines.positions.length > 0);
    assert.equal(s.shaft.positions.length, 0, "the shaft fades with the rest");
    // the ghosts' edges (rooms, cores, corridors) all in the ghost's edge colour
    const only = [1, 3, 5].map((i) => lin(parseInt(L.ghost.edge.slice(i, i + 2), 16) / 255));
    for (let i = 0; i < s.fadedLines.colors.length; i += 3) assert.ok(only.every((v, k) => Math.abs(s.fadedLines.colors[i + k] - v) < 1e-4), "a ghost edge");
  }
});

test("the storeys drawn: the one picked alone, else the selected apartments' storeys, else all", () => {
  assert.deepEqual([...storeysShown(3, null, [])], [0, 1, 2]);
  assert.deepEqual([...storeysShown(3, 1, [])], [1]);
  assert.deepEqual([...storeysShown(3, 1, [2])], [1], "the picked storey wins");
  assert.deepEqual([...storeysShown(3, null, [2, 2])], [2]);
  assert.deepEqual([...storeysShown(3, null, [0, 2])].sort(), [0, 2]);
  assert.deepEqual([...storeysShown(3, null, [-1])], [0, 1, 2], "a selection not on a storey: all");
});

test("the dashed apartment line is white in both themes; under a measure the apartments not selected are ghosts", () => {
  for (const dark of [true, false]) {
    assert.equal(dashColour(EXTENSION_3D[dark ? "dark" : "light"]).toUpperCase(), "#FFFFFF");
    assert.equal(EXTENSION_3D[dark ? "dark" : "light"].apartmentLine.gapColour, null, "the gaps stay empty");
  }
  const paint = { line: "daylight", title: "Daylight", units: [{ apartment: "A", room: null, t: 0.2, miss: false }, { apartment: "B", room: null, t: 0.8, miss: false }] };
  const c = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint });
  assert.equal(c.mode, "measure");
  assert.equal(c.apartment("A").look, "solid");
  assert.equal(c.apartment("B").look, "faded");
  assert.equal(c.apartment("B").col, rampColour(0.8));
  assert.equal(c.apartment("C").look, "faded", "a ghost without a value is no hatch, a ghost");
  assert.equal(c.shared().look, "faded");
});

test("the hover label: an apartment's type, name and area; a room's name and area; an analysis with its value", () => {
  assert.equal(typeWords("4r"), "4-room apartment");
  assert.equal(typeWords("1r"), "1-room apartment");
  assert.equal(typeWords("Studio"), "Studio");
  const a = { id: "F3-01", typeName: "4r", area: 91.24 };
  assert.deepEqual(tipOf(a, null), { eyebrow: "4-room apartment", label: "F3-01 · 91.2 m²" });
  assert.deepEqual(tipOf(a, { name: "Bedroom", area: 14.06 }), { eyebrow: "4-room apartment", label: "Bedroom · 14.1 m²" });
  assert.deepEqual(tipOf(a, { name: "Bedroom", area: 14.06 }, { title: "Daylight", value: "0.82", colour: "#C5603C" }), { eyebrow: "Daylight · F3-01", label: "Bedroom · 14.1 m²", value: "0.82", swatch: "#C5603C" });
});

test("the hover lights the apartment (or, in a selected one, the room) under the cursor: its faces lifted toward the glow", () => {
  const c = colours({ dark: true, typeOf, selection: [], paint: null });
  const plain = buildExtension(data(), c, 3, 0.16).storeys[0].solid.colors;
  const lit = buildExtension(data(), c, 3, 0.16, { apt: "B", room: null }).storeys[0].solid.colors;
  assert.equal(plain.length, lit.length, "the same faces");
  let up = 0, same = 0;
  for (let i = 0; i < plain.length; i++) { if (lit[i] > plain[i] + 1e-6) up++; else if (Math.abs(lit[i] - plain[i]) < 1e-9) same++; }
  assert.ok(up > 0 && same > 0, "B lifted, the rest unchanged");
  const g = [1, 3, 5].map((k) => lin(parseInt(D.hover.glow.slice(k, k + 2), 16) / 255) * D.hover.intensity);
  // B's top face: its type colour plus the glow, in linear light
  const top = [1, 3, 5].map((k) => lin(parseInt(TYPE_COLOUR["4r"].slice(k, k + 2), 16) / 255));
  let found = false;
  for (let i = 0; i < lit.length; i += 3) if (top.every((v, k) => Math.abs(lit[i + k] - (v + g[k])) < 1e-4)) found = true;
  assert.ok(found, "the top face lifted by the glow");
  // a room of a selected apartment: only that room
  const cs = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
  const p0 = buildExtension(data(), cs, 3, 0.16).storeys[0].solid.colors;
  const p1 = buildExtension(data(), cs, 3, 0.16, { apt: "A", room: "r1" }).storeys[0].solid.colors;
  let changed = 0;
  for (let i = 0; i < p0.length; i++) if (Math.abs(p1[i] - p0[i]) > 1e-6) changed++;
  assert.ok(changed > 0 && changed < p0.length, "the bedroom lifted, the kitchen not (A alone is solid while selected)");
});
