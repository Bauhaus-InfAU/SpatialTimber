// The extension in 3D, style A "Cardboard" (src/site/extension3d, ui's EXTENSION_3D): Cardboard is the view, the look
// before it only with ?ext3d=today; the colours follow the three modes (type colours, an apartment's rooms with the
// rest faded, a measure over everything); a missing apartment or value is no face but the hatch; the core and the
// corridors are white card, the stair treads and the turn landing flat (top faces only, no risers, no slab; ui's buildCore
// with its landings), the lift's shaft see-through; faded apartments keep their outline only; the base building
// is light once an extension stands and the clay pick before one or while the building is set up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTENSION_3D, MEASURE_RAMP, SITE_3D, TYPE_COLOUR, hover3D, rampColour, roomLine3D, unfurnished3D, UTIL_OVER, utilColour3D } from "@spatialtimber/ui";
import { extStyle, readExtStyle } from "../src/site/extension3d/style";
import { baseOf, colours, dashColour, unitAt } from "../src/site/extension3d/colours";
import { core3d, coreTypeFor, entryOf } from "../src/site/extension3d/core";
import type { Quad } from "../src/site/extension3d/core";
import { buildExtension, EXT_M, storeysShown, unfurnishedOf, wallSlabs } from "../src/site/extension3d/build";
import type { ExtLayer } from "../src/site/extension3d/build";
import type { StoreysData } from "../src/site/storeysData";
import { firstSolid, hitAlong, isClick, pickSlab, stepBack, tipOf, typeWords } from "../src/site/extension3d/hover";
import { previewColours, previewOf } from "../src/site/extension3d/detail";
import type { See } from "../src/site/extension3d/hover";
import { pick } from "../src/studio/context";
import type { CanvasModel } from "../src/studio/anchor";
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

test("Cardboard with an apartment selected, context K3: it stays solid, the rest steps back (see-through volumes outlined thin, no dash, no room volumes, the core in clay)", () => {
  for (const dark of [false, true]) {
    const c = colours({ dark, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
    const b = buildExtension(data(), c, 3, 0.12);
    const T = EXTENSION_3D[dark ? "dark" : "light"], X = T.context;
    const none = buildExtension(data(), colours({ dark, typeOf, selection: [], paint: null }), 3, 0.12);
    for (const s of b.storeys) {
      assert.ok(hasColour(s.solid, T.room.bedroom) && hasColour(s.solid, T.room.kitchen), "A's rooms solid");
      assert.ok(!hasColour(s.solid, T.core.floor), "the corridor fades with the rest");
      for (let i = 0; i < s.faded.positions.length; i += 3) if (s.faded.positions[i] > 10 && s.faded.positions[i] < 15 && s.faded.positions[i + 2] < 6.25) assert.fail("nothing of the core in the faded layer: it is clay now");
      assert.ok(hasColour(s.faded, TYPE_COLOUR["4r"]), "a context apartment keeps its own colour");
      assert.equal(s.missing.length, 0, "a missing place fades too");
      // the context apartments: one volume each (B and C: 2 x 12 side triangles + 2 x 2 top + bottom on the first), no rooms
      assert.equal(s.fadedLines.positions.length > 0, true, "the corridor's ring");
      // no dash, no halo for the context; A's dash stays (not at detail here)
      assert.equal(s.dashedGhost.length, 0, "no ghost dash");
      assert.equal(s.footGhost.length, 0);
      assert.ok(s.dashed.length > 0 && s.dashed.every((p) => p[0] <= 10 + 1e-6), "the dash is A's alone (x 0 to 10)");
      assert.equal(s.shaft.positions.length, 0, "no shaft cards");
      // the context's lines in their pens
      const pen = (l: { colour: string; px: number; opacity: number }) => s.context.find((x) => x.colour === l.colour && x.px === l.px && x.opacity === l.opacity);
      const out = pen(X.apartment.outline)!;
      assert.ok(out && out.pts.length % 2 === 0, "the context apartments outlined");
      assert.ok(out.pts.every((p) => p[0] >= 20 - 1e-6), "B and C outlined, not A");
      // along the top and the foot, and at the corners only: B and C are rectangles, 4 edges top + 4 foot + 4 corners each
      assert.equal(out.pts.length / 2, 2 * 12);
      assert.ok(out.pts.some((p) => Math.abs(p[1] - (3 + 0.003)) < 1e-6), "along the top");
      const core = pen(X.core.outline)!;
      assert.ok(core && core.pts.length / 2 === 12, "the core outlined in clay");
      assert.ok(hasColour(s.coreFaces, X.core.face), "the core a clay volume");
      assert.ok(!pen(X.room), "B and C have no rooms drawn: no hairlines");
    }
    for (const s of none.storeys) {
      assert.equal(s.context.length, 0, "the full view: no context lines");
      assert.equal(s.coreFaces.positions.length, 0);
      assert.ok(s.dashed.length > 0, "the full view keeps the bold dash");
    }
  }
});

test("context K3: a context apartment's rooms as hairlines on the floor (the design shown, else the plan's), never as volumes; the apartment at detail without a dash", () => {
  const d = data();
  const rooms = [{ key: "q1", type: "Bedroom", rings: [rect(20, 0, 25, 5)] }, { key: "q2", type: "Living", rings: [rect(20, 5, 25, 12)] }];
  (d.model as unknown as { shown: Record<string, unknown> }).shown = { B: { drawing: { placed: true, rooms } } };
  const c = colours({ dark: false, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
  const X = EXTENSION_3D.light.context;
  const s = buildExtension(d, c, 3, 0.12).storeys[0];
  const hair = s.context.find((x) => x.colour === X.room.colour && x.px === X.room.px && x.opacity === X.room.opacity)!;
  assert.ok(hair, "the hairlines");
  assert.equal(hair.pts.length / 2, 8, "two rooms, four edges each");
  assert.ok(hair.pts.every((p) => Math.abs(p[1] - 0.025) < 1e-6 && p[0] >= 20 - 1e-6), "on B's floor");
  assert.ok(!hasColour(s.faded, EXTENSION_3D.light.room.bedroom), "no room volume");
  const det = buildExtension(d, c, 3, 0.12, null, new Set(["A"])).storeys[0];
  assert.equal(det.dashed.length + det.foot.length, 0, "A at detail: its cut line carries it, no dash");
  // the Walls utilisation keeps its own picture: no context
  const w = colours({ dark: false, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null, walls: true });
  assert.equal(buildExtension(d, w, 3, 0.12).storeys[0].context.length, 0, "no K3 under the Walls utilisation");
});

test("the storeys drawn: the one picked alone, else all of them; a selection hides none", () => {
  assert.deepEqual([...storeysShown(3, null)], [0, 1, 2]);
  assert.deepEqual([...storeysShown(3, 1)], [1], "the picked storey alone");
  assert.deepEqual([...storeysShown(3, 5)], [0, 1, 2], "a storey not in the stack: all");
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
  assert.deepEqual(tipOf(a, { name: "Bedroom", area: 14.06 }, { title: "Daylight", value: "0.82", colour: rampColour(0.8) }), { eyebrow: "Daylight · F3-01", label: "Bedroom · 14.1 m²", value: "0.82", swatch: rampColour(0.8) });
});

test("the hover lights the apartment (or, in a selected one, the room) under the cursor: its own colour, lighter", () => {
  const c = colours({ dark: true, typeOf, selection: [], paint: null });
  const plain = buildExtension(data(), c, 3, 0.16).storeys[0].solid.colors;
  const lit = buildExtension(data(), c, 3, 0.16, { apt: "B", room: null }).storeys[0].solid.colors;
  assert.equal(plain.length, lit.length, "the same faces");
  let up = 0, same = 0;
  for (let i = 0; i < plain.length; i++) { if (lit[i] > plain[i] + 1e-6) up++; else if (Math.abs(lit[i] - plain[i]) < 1e-9) same++; }
  assert.ok(up > 0 && same > 0, "B lifted, the rest unchanged");
  // B's top face: its type colour as ui's hover3D lightens it (hue and saturation kept)
  const hv = hover3D(TYPE_COLOUR["4r"], D.hover);
  const top = [1, 3, 5].map((k) => lin(parseInt(hv.slice(k, k + 2), 16) / 255));
  let found = false;
  for (let i = 0; i < lit.length; i += 3) if (top.every((v, k) => Math.abs(lit[i + k] - v) < 1e-4)) found = true;
  assert.ok(found, "the top face lightened");
  // a room of a selected apartment: only that room
  const cs = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
  const p0 = buildExtension(data(), cs, 3, 0.16).storeys[0].solid.colors;
  const p1 = buildExtension(data(), cs, 3, 0.16, { apt: "A", room: "r1" }).storeys[0].solid.colors;
  let changed = 0;
  for (let i = 0; i < p0.length; i++) if (Math.abs(p1[i] - p0[i]) > 1e-6) changed++;
  assert.ok(changed > 0 && changed < p0.length, "the bedroom lifted, the kitchen not (A alone is solid while selected)");
});

test("the hover on the analysis colours: the ramp colour under the cursor, a lighter hue of it", () => {
  const paint = { line: "daylight", title: "Daylight", units: [{ apartment: "B", room: null, t: 0.7, miss: false, words: "0.4" }] };
  const c = colours({ dark: false, typeOf, selection: [], paint });
  const lit = buildExtension(data(), c, 3, 0.12, { apt: "B", room: null }).storeys[0];
  assert.ok(hasColour(lit.solid, hover3D(rampColour(0.7), EXTENSION_3D.light.hover)), "the ramp colour, lighter");
  assert.ok(!hasColour(lit.solid, rampColour(0.7)), "not the plain ramp colour where hovered");
  assert.equal(EXTENSION_3D.light.hover.intensity, 0, "no emissive");
});

test("analysis: a band lit in the panel dims the values outside it; the Walls utilisation ghosts every room", () => {
  const paint = { line: "daylight", title: "Daylight", units: [{ apartment: "A", room: "r1", t: 0.1, miss: false, words: "0.82" }, { apartment: "A", room: "r2", t: 0.9, miss: false, words: "0.31" }, { apartment: "B", room: null, t: 0.5, miss: false, words: "0.55" }] };
  const c = colours({ dark: true, typeOf, selection: [], paint, lit: [{ apartment: "A", room: "r1" }] });
  assert.equal(c.room("A", bed).look, "solid", "lit");
  assert.equal(c.room("A", kitchen).look, "dim", "outside the band");
  assert.equal(c.room("A", kitchen).col, rampColour(0.9), "dimmed in its own value's colour");
  assert.equal(c.apartment("B").look, "dim");
  assert.equal(colours({ dark: true, typeOf, selection: [], paint, lit: null }).room("A", kitchen).look, "solid", "no band: nothing dims");
  const b = buildExtension(data(), c, 3, 0.16);
  assert.ok(b.storeys[0].dim.positions.length > 0 && hasColour(b.storeys[0].dim, rampColour(0.9)));
  assert.ok(D.analysis.dimOpacity > 0 && D.analysis.dimOpacity < 0.2);
  // the hover label's value
  assert.deepEqual(unitAt(paint, "A", "r1"), { words: "0.82", colour: rampColour(0.1) });
  assert.deepEqual(unitAt(paint, "B", "r7"), { words: "0.55", colour: rampColour(0.5) }, "a room of an apartment measured as one");
  assert.equal(unitAt(paint, "C", null), null);
  // the Walls utilisation: everything a ghost, no solid face of a room
  const w = colours({ dark: true, typeOf, selection: [], paint: null, walls: true });
  assert.equal(w.mode, "walls");
  assert.equal(w.room("A", bed).look, "faded");
  assert.equal(w.apartment("B").look, "faded");
  assert.equal(w.shared().look, "faded");
});

test("the carrying walls: slabs of their kind's thickness, the storey's height, in their utilisation's colour", () => {
  const contour: XY[] = [[0, 0], [30, 0], [30, 12], [0, 12]];
  const loads = [
    { a: [0, 0] as XY, b: [10, 0] as XY, util: 0.4, kind: "outline" as const },        // on the contour: a facade
    { a: [10, 0] as XY, b: [10, 12] as XY, util: 0.9, kind: "outline" as const },       // between two apartments
    { a: [0, 6] as XY, b: [10, 6] as XY, util: 1.2, kind: "interior" as const },        // inside an apartment, over 1.0
  ];
  const colourOf = (u: number) => (u > 1 ? UTIL_OVER : utilColour3D(u));
  const r = wallSlabs(loads, [contour], 3, 0, colourOf, { facade: 0.35, boundary: 0.25, inner: 0.15 });
  assert.deepEqual(r.walls.map((x) => x.kind), ["facade", "boundary", "inner"]);
  assert.deepEqual(r.walls.map((x) => x.thick), [0.35, 0.25, 0.15]);
  // the facade's slab in its own (see-through) layer, the boundary and the inner wall solid; twelve triangles a wall
  assert.equal(r.facade.positions.length / 9, 12, "the facade apart");
  assert.equal(r.faces.positions.length / 9, 2 * 12);
  assert.deepEqual(r.facadeIdx, [0]);
  assert.deepEqual(r.solidIdx, [1, 2]);
  for (const l of [r.faces, r.facade]) for (let i = 1; i < l.positions.length; i += 3) assert.ok(l.positions[i] === 0 || l.positions[i] === 3, "from the floor to the storey's height");
  // the facade's slab is 0.35 thick across its line
  const zs: number[] = [];
  for (let i = 0; i < 12 * 9; i += 3) zs.push(r.facade.positions[i + 2]);
  assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - 0.35) < 1e-6, `0.35 thick: ${Math.max(...zs) - Math.min(...zs)}`);
  assert.ok(hasColour(r.faces, UTIL_OVER) && hasColour(r.facade, utilColour3D(0.4)), "in the utilisation's colours");
  assert.ok(D.analysis.facadeOpacity > 0 && D.analysis.facadeOpacity < 1, "the facade drawn see-through");
  // the hovered wall lighter
  const h = wallSlabs(loads, [contour], 3, 0, colourOf, { facade: 0.35, boundary: 0.25, inner: 0.15 }, D.hover, 1);
  let changed = 0;
  for (let i = 0; i < h.faces.colors.length; i++) if (Math.abs(h.faces.colors[i] - r.faces.colors[i]) > 1e-9) changed++;
  assert.equal(changed, 12 * 3 * 3, "the second wall's twelve triangles only");
  // the facade's slab lit too, in its own layer
  const hf = wallSlabs(loads, [contour], 3, 0, colourOf, { facade: 0.35, boundary: 0.25, inner: 0.15 }, D.hover, 0);
  assert.ok(hf.facade.colors.some((v, i) => Math.abs(v - r.facade.colors[i]) > 1e-9), "the facade under the cursor lighter");
});

test("what the pointer hits: a ray at a lower storey's side face picks that storey's apartment (the one it enters)", () => {
  // two storeys of two apartments side by side, 0..10 and 10..20 m, the plan's stack 20 m apart
  const ring = (x0: number, x1: number) => [[{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 12 }, { x: x0, y: 12 }]];
  const model = {
    layouts: [0, 1].map((f) => ({ floor: f, units: [{ id: `w${f}`, rings: ring(0, 10) }, { id: `e${f}`, rings: ring(10, 20) }] })),
    offset: 20,
    apartments: [0, 1].flatMap((f) => [{ id: `F${f + 1}-01`, floor: f, unitId: `w${f}`, typeName: "2r", area: 120, plannedAs: null }, { id: `F${f + 1}-02`, floor: f, unitId: `e${f}`, typeName: "3r", area: 120, plannedAs: null }]),
    shown: {},
    box: null,
  } as unknown as CanvasModel;
  // the lower storey (dy 0): a ray from the west at its west face (x = 0), a little down
  assert.equal(hitAlong([0, 1.5, 6], [1, -0.2, 0.1], 0, model)?.apartment, "F1-01");
  // the same face from inside the east apartment's side: a hit on the shared wall at x = 10 going east enters F1-02,
  // going west enters F1-01 (the point alone, on the outline, could go either way)
  assert.equal(hitAlong([10, 1.5, 6], [1, -0.3, 0], 0, model)?.apartment, "F1-02");
  assert.equal(hitAlong([10, 1.5, 6], [-1, -0.3, 0], 0, model)?.apartment, "F1-01");
  // the upper storey (dy 20): the same side face picks its own apartment
  assert.equal(hitAlong([0, 1.5, 6], [1, -0.2, 0.1], 20, model)?.apartment, "F2-01");
  // a top face: the ray goes down into the box
  assert.equal(hitAlong([15, 3, 6], [0.2, -1, 0.3], 0, model)?.apartment, "F1-02");
  // a ray leaving the building at its outline enters nothing
  assert.equal(hitAlong([0, 1.5, 6], [-1, -0.2, 0], 0, model), null);
});

test("the apartments without an interior carry the still hatch (a darker tone of their face), the others none", () => {
  // A shows a design, B none (no interior); C is a place without an apartment (the missing hatch, not this one)
  const d = data();
  (d.model as { shown: Record<string, unknown> }).shown = { A: { drawing: { rooms: [] } } };
  assert.equal(unfurnishedOf(d, "A"), false);
  assert.equal(unfurnishedOf(d, "B"), true);
  const xs = (l: ExtLayer) => { const out: number[] = []; for (let i = 0; i < l.positions.length; i += 3) out.push(l.positions[i]); return out; };
  const inB = (l: ExtLayer) => xs(l).every((x) => x >= 20 - 1e-6 && x <= 25 + 1e-6);
  // solid: B's box hatched over its type colour (in its own layer, at unfurnished.opacity), A and C not
  for (const dark of [true, false]) {
    const T = EXTENSION_3D[dark ? "dark" : "light"];
    const s = buildExtension(d, colours({ dark, typeOf, selection: [], paint: null }), 3, 0.16).storeys[0];
    assert.ok(s.hatch.positions.length > 0, "B hatched");
    assert.ok(inB(s.hatch), "only B: A has an interior, C is missing");
    assert.equal(s.hatchGhost.positions.length, 0);
    assert.ok(hasColour(s.hatch, unfurnished3D(TYPE_COLOUR["4r"], T.unfurnished)), "a darker tone of B's own colour");
    assert.ok(s.missing.length > 0, "C keeps the missing hatch");
  }
  // a ghost (A selected): B's hatch goes with it into the ghosts' layer
  const g = buildExtension(d, colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null }), 3, 0.16).storeys[0];
  assert.equal(g.hatch.positions.length, 0);
  assert.ok(g.hatchGhost.positions.length > 0 && inB(g.hatchGhost));
  // on an analysis colour: the ramp colour's darker tone
  const paint = { line: "efficiency", title: "Efficiency", units: [{ apartment: "B", room: null, t: 0.5, miss: false }] };
  const m = buildExtension(d, colours({ dark: true, typeOf, selection: [], paint }), 3, 0.16).storeys[0];
  assert.ok(inB(m.hatch) && hasColour(m.hatch, unfurnished3D(rampColour(0.5), D.unfurnished)));
  // every apartment with an interior: no hatch at all
  (d.model as { shown: Record<string, unknown> }).shown = { A: { drawing: {} }, B: { drawing: {} } };
  const none = buildExtension(d, colours({ dark: true, typeOf, selection: [], paint: null }), 3, 0.16).storeys[0];
  assert.equal(none.hatch.positions.length + none.hatchGhost.positions.length, 0);
});

test("the Walls analysis: a ray through a see-through facade slab picks the wall behind it; into empty space, the facade", () => {
  type H = { slab: "facade" | "solid" | null; id: string };
  // through the facade's slab onto an inner wall: the inner wall
  assert.equal(pickSlab<H>([{ slab: "facade", id: "facade" }, { slab: "solid", id: "inner" }])?.id, "inner");
  // through two facade layers (both faces of the slab) onto a boundary wall: still the wall behind
  assert.equal(pickSlab<H>([{ slab: "facade", id: "f1" }, { slab: "facade", id: "f2" }, { slab: "solid", id: "boundary" }])?.id, "boundary");
  // through the facade into empty space: the facade
  assert.equal(pickSlab<H>([{ slab: "facade", id: "facade" }])?.id, "facade");
  // something else after the facade (the core, the base building) ends the walk: the facade
  assert.equal(pickSlab<H>([{ slab: "facade", id: "facade" }, { slab: null, id: "core" }, { slab: "solid", id: "far" }])?.id, "facade");
  // a solid wall in front: itself; nothing but other things: none
  assert.equal(pickSlab<H>([{ slab: "solid", id: "inner" }, { slab: "facade", id: "facade" }])?.id, "inner");
  assert.equal(pickSlab<H>([{ slab: null, id: "core" }, { slab: "solid", id: "inner" }]), null);
  assert.equal(pickSlab<H>([]), null);
});

test("one apartment selected: the ghosts take hover and click, seen through to the selected apartment's walls and rooms", () => {
  // the same storey of two apartments side by side, F1-01 (0..10 m) selected and drawn at detail, F1-02 (10..20 m) a ghost
  const ring = (x0: number, x1: number) => [[{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 12 }, { x: x0, y: 12 }]];
  const model = {
    layouts: [{ floor: 0, units: [{ id: "w0", rings: ring(0, 10) }, { id: "e0", rings: ring(10, 20) }] }],
    offset: 20,
    apartments: [{ id: "F1-01", floor: 0, unitId: "w0", typeName: "2r", area: 120, plannedAs: null }, { id: "F1-02", floor: 0, unitId: "e0", typeName: "3r", area: 120, plannedAs: null }],
    shown: {},
    box: null,
  } as unknown as CanvasModel;
  // the ray's hits in its order, as three gives them: the mesh's role (userData.see) and the point
  type H = { see: See; point: [number, number, number]; dir: [number, number, number] };
  const means = (hits: H[]) => {
    const x = firstSolid(hits, (h) => h.see);
    return x ? hitAlong(x.point, x.dir, 0, model) : null;
  };
  const sel = [{ apartment: "F1-01", room: null, design: null }];
  // a hover on the ghost's top with nothing behind it: the ghost, its whole apartment (no room), and a click picks it
  const onGhost = means([{ see: "through", point: [15, 3, 6], dir: [0, -1, 0.1] }]);
  assert.equal(onGhost?.apartment, "F1-02");
  assert.deepEqual(pick(sel, onGhost, false).map((s) => s.apartment), ["F1-02"], "a click on a ghost selects it alone");
  // a ray through the ghost's side onto the selected apartment's wall behind it: the selected apartment wins
  const behind = means([{ see: "through", point: [10.0, 1.5, 6], dir: [-1, -0.2, 0] }, { see: "solid", point: [9.8, 1.5, 6], dir: [-1, -0.2, 0] }]);
  assert.equal(behind?.apartment, "F1-01");
  // the selected apartment's walls in front of a ghost: the selected one
  const front = means([{ see: "solid", point: [9.9, 1.5, 6], dir: [1, -0.2, 0] }, { see: "through", point: [10.1, 1.5, 6], dir: [1, -0.2, 0] }]);
  assert.equal(front?.apartment, "F1-01");
  // something else between (the core, the base building) ends the walk at the ghost
  assert.equal(means([{ see: "through", point: [15, 3, 6], dir: [0, -1, 0] }, { see: null, point: [15, 2, 6], dir: [0, -1, 0] }, { see: "solid", point: [5, 1, 6], dir: [0, -1, 0] }])?.apartment, "F1-02");
});

test("every storey shown: a click on any storey's apartment selects it; a ghost of another storey in front of the selected apartment is what the pointer means; the outer face of an apartment at detail still hits it", () => {
  // the hits along a ray in its order: a ghost of storey 2 (see-through), then the selected apartment's wall on storey 1
  type H = { see: See; storey: number; id: string };
  const hits: H[] = [{ see: "through", storey: 1, id: "F2-01 ghost" }, { see: "solid", storey: 0, id: "F1-01 wall" }];
  assert.equal(firstSolid(hits, (h) => h.see, (h) => h.storey)?.id, "F2-01 ghost", "another storey's ghost wins");
  assert.equal(firstSolid(hits, (h) => h.see)?.id, "F1-01 wall", "without storeys the walk looks through, as before");
  const same: H[] = [{ see: "through", storey: 0, id: "F1-02 ghost" }, { see: "solid", storey: 0, id: "F1-01 wall" }];
  assert.equal(firstSolid(same, (h) => h.see, (h) => h.storey)?.id, "F1-01 wall", "on the same storey the selected apartment behind its ghost neighbour wins");
  // the outer face of an apartment at detail lies outside its outline by the facade's layers (0.245 m): a hit there
  // still enters the apartment
  const ring = (x0: number, x1: number) => [[{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 12 }, { x: x0, y: 12 }]];
  const model = { layouts: [{ floor: 0, units: [{ id: "w0", rings: ring(0, 10) }] }], offset: 20, apartments: [{ id: "F1-01", floor: 0, unitId: "w0", typeName: "2r", area: 120, plannedAs: null }], shown: {}, box: null } as unknown as CanvasModel;
  assert.equal(hitAlong([-0.245, 1.2, 6], [1, -0.2, 0], 0, model)?.apartment, "F1-01");
  assert.equal(hitAlong([-0.6, 1.2, 6], [1, -0.2, 0], 0, model), null, "farther out, nothing");
});

test("a click outside the building steps back: rooms to their apartments, apartments to none; a drag is no click", () => {
  const r = { key: "r1", type: "Bedroom" };
  assert.deepEqual(stepBack([{ apartment: "A", room: r, design: null }, { apartment: "A", room: { key: "r2" }, design: null }, { apartment: "B", room: null, design: null }]), [{ apartment: "A", room: null, design: null }, { apartment: "B", room: null, design: null }]);
  assert.deepEqual(stepBack([{ apartment: "A", room: null, design: null }]), []);
  assert.deepEqual(stepBack([]), []);
  assert.ok(isClick([100, 100], [102, 103]));
  assert.ok(!isClick([100, 100], [130, 100]), "an orbit");
  assert.ok(!isClick(null, [100, 100]));
});

test("the hover preview: while an apartment is selected another one with an interior under the pointer shows at detail, in its room colours a lighter hue", () => {
  const d = { model: { shown: { B: { drawing: {} }, C: {} } } } as unknown as StoreysData;
  assert.equal(previewOf(d, true, "B", new Set(["A"])), "B");
  assert.equal(previewOf(d, false, "B", new Set(["A"])), null, "not without a selection (the full view)");
  assert.equal(previewOf(d, true, "A", new Set(["A"])), null, "the selected one is no preview");
  assert.equal(previewOf(d, true, "C", new Set(["A"])), null, "no interior: the hatch and the tip only");
  assert.equal(previewOf(d, true, null, new Set(["A"])), null);
  const C = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint: null });
  const withB = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }, { apartment: "B", room: null, design: null }], paint: null });
  const P = previewColours(C, withB);
  assert.equal(P.room("B", bed).col, hover3D(D.room.bedroom, D.hover), "B's bedroom in the room colour, lighter");
  assert.notEqual(P.room("B", bed).col, C.room("A", bed).col, "told apart from the selected one's");
  // a preview is drawn at detail: its boxes and its dash give way (build.ts, as the selected one's)
  const b = buildExtension(data(), withB, 3, 0.12, null, new Set(["A", "B"])).storeys[0];
  assert.ok(!hasColour(b.faded, TYPE_COLOUR["4r"]), "no ghost box of B");
  assert.equal(b.dashed.length, 0);
});

test("the topmost storey: no stair rising to the roof (no treads, no turn landing above its floor); the storeys below keep theirs", () => {
  const h = 3;
  const c = colours({ dark: true, typeOf, selection: [], paint: null });
  const d = data();
  const k = core3d(d.cores[0], [contour], h)!;
  assert.ok(k.treads.length > 0, "a core with a stair");
  const b = buildExtension(d, c, h, 0.16);
  const above = (s: (typeof b.storeys)[number]) => { let n = 0; for (let i = 1; i < s.solid.positions.length; i += 3) { const x = s.solid.positions[i - 1], z = s.solid.positions[i + 1], y = s.solid.positions[i]; if (x > 10 && x < 15 && z < 6.25 && y > EXT_M.card + 1e-3) n++; } return n; };
  assert.ok(above(b.storeys[0]) > 0, "the lower storey's flight rises");
  assert.equal(above(b.storeys[b.storeys.length - 1]), 0, "nothing of the stair above the top storey's floor");
  assert.equal(b.storeys[b.storeys.length - 1].shaft.positions.length, 4 * 2 * 9, "the lift's shaft as before");
});
