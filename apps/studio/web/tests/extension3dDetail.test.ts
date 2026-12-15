// The selected apartment at the plan's detail in 3D, look A "Plan on top" (src/site/extension3d/detail.ts, ui's
// EXTENSION_3D level3): the plan's own walls stood up, each part the apartment owns a box to the cut with plain paper
// sides and its layer's top (the CLT hatched, the insulation, the cladding); one heavy cut line round them, each layer
// outlined; a window's glass in a frame line; a door's head and its mark on the floor (no door standing in it), the
// entrance's doorway closed by a panel at its outer face; the edges from the walls' outline (corners, foot, openings; no
// seam between two parts of one wall); the floor in the rooms' colours with edges in their darker hue, the furniture's
// lines on it; no ceiling; a lower cut; the room boxes of that apartment not drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXTENSION_3D, TYPE_COLOUR, roomGroup } from "@spatialtimber/ui";
import type { Placed, XY } from "../src/design/model";
import type { StoreysData } from "../src/site/storeysData";
import type { FloorInput, WallsLook } from "../src/studio/walls";
import { floorShapes } from "../src/studio/walls";
import { DEFAULT_SETTINGS } from "../src/studio/settings";
import { colours, shade } from "../src/site/extension3d/colours";
import { buildExtension } from "../src/site/extension3d/build";
import type { ExtLayer } from "../src/site/extension3d/build";
import { buildDetail, clipRect, cornersOf, darken, detailedOf, doorMark, entrancePanel, footRuns, kindOf } from "../src/site/extension3d/detail";
import type { Colours } from "../src/site/extension3d/colours";
import type { DetailStorey } from "../src/site/extension3d/detail";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "walls", "floor1.json"), "utf8")) as {
  contour: XY[][];
  units: { apt: string; rings: XY[][]; entrance: { a: XY; b: XY } | null }[];
  plans: Record<string, Placed>;
};
const look: WallsLook = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const APT = "F1-04";
const H = 2.8;
const L = EXTENSION_3D.light;
const K = L.level3;
/** the fat lines of a pen */
const penOf = (m: DetailStorey, l: { colour: string; px: number; opacity: number }) => m.fat.find((f) => f.colour === l.colour && f.px === l.px && f.opacity === l.opacity);
/** the segments of a fat line */
const segsOf = (f: { pts: [number, number, number][] } | undefined) => { const out: [number, number, number][][] = []; if (f) for (let i = 0; i + 1 < f.pts.length; i += 2) out.push([f.pts[i], f.pts[i + 1]]); return out; };

/** One storey of the walls fixture; F1-04 (seven rooms, six doors) gets a piece of furniture; `windows` on its facade. */
function data(selection: string[] = [APT], windows: FloorInput["windows"] = [], more: { name: string; lines: { closed: boolean; points: XY[] }[] }[] = []): StoreysData {
  const plans: Record<string, Placed> = { ...fx.plans };
  const room = plans[APT].rooms[0].key;
  plans[APT] = { ...plans[APT], furniture: [{ room, name: "bed", lines: [{ closed: true, points: centreBox(plans[APT].rooms[0].rings[0]) }] }, ...more.map((m) => ({ room, ...m }))] } as unknown as Placed;
  const input: FloorInput = { contours: fx.contour, units: fx.units.map((u) => ({ apt: u.apt, rings: u.rings, plan: plans[u.apt] ?? null, entrance: u.entrance })), windows };
  const shown = Object.fromEntries(Object.entries(plans).map(([k, d]) => [k, { drawing: d }]));
  return {
    sid: "S1",
    model: { layouts: [], offset: 0, apartments: [], shown, box: null },
    floors: [{ dy: 0, input }],
    look,
    widths: DEFAULT_SETTINGS.doors,
    cores: [],
    selection: selection.map((a) => ({ apartment: a, room: null, design: null })),
    onSelect: () => undefined,
  } as unknown as StoreysData;
}
function centreBox(r: XY[]): XY[] {
  const x = r.reduce((s, p) => s + p[0], 0) / r.length, y = r.reduce((s, p) => s + p[1], 0) / r.length;
  return [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x + 0.5, y + 0.5], [x - 0.5, y + 0.5]];
}
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hasColour = (l: ExtLayer, hex: string) => {
  const c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  for (let i = 0; i < l.colors.length; i += 3) if (c.every((v, k) => Math.abs(l.colors[i + k] - v) < 1e-4)) return true;
  return false;
};
const typeOf = () => TYPE_COLOUR["3r"];
/** the colours with the furniture drawn (its lines on the floor), not modelled */
const drawn = (c: Colours): Colours => ({ ...c, T: { ...c.T, level3: { ...c.T.level3, furniture: { ...c.T.level3.furniture, style: "drawn" } } } });
/** A colour on a side face: under the flat light (colours.ts shade) for one of the four directions a wall faces. */
const hasSide = (l: ExtLayer, hex: string, side: number) => {
  const near = (c: number[]) => { const t = c.map(lin); for (let i = 0; i < l.colors.length; i += 3) if (t.every((v, k) => Math.abs(l.colors[i + k] - v) < 1e-4)) return true; return false; };
  return ([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const).some((n) => near(shade(hex, n, side)));
};

test("a wall rectangle clipped to what the apartment owns, along its long axis", () => {
  assert.deepEqual(clipRect([0, 0, 10, 0.2], (p) => p[0] < 4).map((r) => r.map((v) => Math.round(v * 100) / 100)), [[0, 0, 4, 0.2]]);
  assert.deepEqual(clipRect([0, 0, 0.2, 10], (p) => p[1] > 6 || p[1] < 1).length, 2, "two runs");
  assert.deepEqual(clipRect([0, 0, 10, 0.2], () => false), []);
});

test("a wall part's kind: the envelope and the contour a facade, the apartment's outline a boundary, else inner", () => {
  const contour: XY[][] = [[[0, 0], [20, 0], [20, 10], [0, 10]]];
  const outline: XY[][] = [[[0, 0], [10, 0], [10, 10], [0, 10]]];
  assert.equal(kindOf([2, -0.3, 4, -0.1], "envelope", contour, outline), "facade");
  assert.equal(kindOf([2, -0.05, 4, 0.1], "panel", contour, outline), "facade");
  assert.equal(kindOf([9.93, 2, 10.08, 4], "panel", contour, outline), "boundary");
  assert.equal(kindOf([4.93, 2, 5.08, 4], "panel", contour, outline), "inner");
});

test("the apartments at detail: the selected ones with an interior, none while the walls' utilisation is shown", () => {
  assert.deepEqual([...detailedOf(data([APT, "F1-01"]), false)], [APT], "F1-01 has no interior");
  assert.equal(detailedOf(data([APT]), true).size, 0);
});

test("the detail model, look A cut at the storey's height: plain paper sides, the cut tops by layer, the floor in the rooms' colours with their edges, the furniture drawn; nothing above the storey, nothing of the neighbours", () => {
  const d = data();
  const c = drawn(colours({ dark: false, typeOf, selection: d.selection, paint: null }));
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12, null, null);
  assert.ok(m, "a model");
  assert.ok(m.faces.positions.length > 0 && m.faces.positions.length === m.faces.colors.length);
  for (let i = 1; i < m.faces.positions.length; i += 3) assert.ok(m.faces.positions[i] >= 0 && m.faces.positions[i] <= H + 1e-6, "between the floor and the storey's height: no ceiling over it");
  assert.ok(hasSide(m.faces, K.side.paper, K.side.shadeMax), "the sides plain paper, shaded by the light");
  for (const k of ["facade", "boundary", "inner"] as const) assert.ok(!hasSide(m.faces, L.detail.wall[k], K.side.shadeMax), `no side in the old ${k} colour`);
  assert.ok(hasColour(m.faces, K.cut.clt) && hasColour(m.hatched, K.cut.clt), "the CLT tops, hatched in their own layer");
  assert.ok(hasColour(m.faces, K.cut.cladding), "the cladding's band on top");
  for (let i = 1; i < m.hatched.positions.length; i += 3) assert.ok(Math.abs(m.hatched.positions[i] - H) < 0.01, "the hatch on the tops only");
  for (const r of fx.plans[APT].rooms) {
    assert.ok(hasColour(m.faces, L.room[roomGroup(r.type)]), `the floor of ${r.key} in its room colour`);
    assert.ok(penOf(m, { colour: L.roomLine[roomGroup(r.type)], px: K.roomEdge.px, opacity: K.roomEdge.opacity }), `the edge of ${r.key} in its darker hue`);
  }
  assert.ok(m.wash.positions.length > 0 && hasColour(m.wash, K.furniture.line.colour), "the wash on the closed pieces");
  const furn = penOf(m, K.furniture.line);
  assert.ok(furn && furn.pts.length >= 4 * 2, "the bed's four lines");
  for (const q of furn!.pts) assert.ok(q[1] > 0 && q[1] < 0.1, "on the floor");
  // everything within the apartment's outline grown by the facade's layers
  const ring = fx.units.find((u) => u.apt === APT)!.rings[0];
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const box = [Math.min(...xs) - 0.55, Math.min(...ys) - 0.55, Math.max(...xs) + 0.55, Math.max(...ys) + 0.55];
  for (let i = 0; i < m.faces.positions.length; i += 3) {
    const x = m.faces.positions[i], z = m.faces.positions[i + 2];
    assert.ok(x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3], `inside the apartment's reach: ${x.toFixed(2)}, ${z.toFixed(2)}`);
  }
  // the whole floor's walls are more than the apartment's
  const all = floorShapes({ ...d.floors[0].input }, look, d.widths).shapes;
  assert.ok(all.bearing.length + all.light.length > 0);
});

/** The fixture with a 1.25 m window on the facade edge the apartment's outline shares with the contour. */
function withWindow(): StoreysData {
  // a 1.25 m window on the facade edge the apartment's outline shares with the contour
  const ring = fx.units.find((u) => u.apt === APT)!.rings[0];
  const onContour = (p: XY) => fx.contour.some((r) => r.some((a, i) => { const b = r[(i + 1) % r.length]; const ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1; const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)); return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey) < 1e-6; }));
  // the first place on a facade edge of the apartment, on the 0.625 m grid, where the plan cuts a 1.25 m window (one room
  // behind it)
  let d: StoreysData | null = null;
  for (let i = 0; i < ring.length && !d; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 2 || !onContour(a) || !onContour(b)) continue;
    const u: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (let s = 0.625; s + 1.25 <= l - 0.625 + 1e-9 && !d; s += 0.625) {
      const win = { a: [a[0] + u[0] * s, a[1] + u[1] * s] as XY, b: [a[0] + u[0] * (s + 1.25), a[1] + u[1] * (s + 1.25)] as XY };
      const t = data([APT], [win]);
      if (floorShapes(t.floors[0].input, look, t.widths).shapes.openings.length > 0) d = t;
    }
  }
  assert.ok(d, "a place on the apartment's facade where the plan cuts a window");
  return d!;
}

test("a window on the apartment's facade, cut at the storey's height: its frame, the glass apart (see-through), the wall above and below", () => {
  const d = withWindow();
  const c = colours({ dark: true, typeOf, selection: d.selection, paint: null });
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.16, null, null)!;
  const K2 = EXTENSION_3D.dark.level3;
  assert.ok(m.glass.positions.length > 0 && hasColour(m.glass, K2.glass.colour), "the glass, in its own layer");
  const frame = segsOf(penOf(m, K2.frame));
  assert.ok(frame.length >= 4, "the frame: a line round the glass");
  const op = segsOf(penOf(m, K2.side.opening));
  assert.ok(op.some(([a, b]) => Math.abs(a[1] - 0.9) < 1e-6 && Math.abs(b[1] - 0.9) < 1e-6), "the sill's line");
  assert.ok(op.some(([a, b]) => Math.abs(a[1] - 2.3) < 1e-6 && Math.abs(b[1] - 2.3) < 1e-6), "the head's line");
  // the head over the window in its layers: the CLT's top, the insulation's, the cladding's
  assert.ok(hasColour(m.faces, K2.cut.cladding), "the cladding over the window");
});

test("the apartment at detail draws no room boxes of its own in the Cardboard layers; its dash gives way to the cut line", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const plain = buildExtension(d, c, H, 0.12).storeys[0];
  const det = buildExtension(d, c, H, 0.12, null, new Set([APT])).storeys[0];
  assert.ok(det.solid.positions.length < plain.solid.positions.length, "its room boxes left out");
  assert.ok(plain.dashed.length > 0, "the selected apartment, not at detail, keeps its dash");
  assert.equal(det.dashed.length, 0, "at detail no dash: the cut line draws it (the others, context K3, have none)");
});

test("the room under the cursor: its floor a lighter hue of its colour", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const r = fx.plans[APT].rooms[0];
  const lit = buildDetail(d, 0, new Set([APT]), c, H, 0.12, { apt: APT, room: r.key })!;
  const plain = buildDetail(d, 0, new Set([APT]), c, H, 0.12)!;
  let changed = 0;
  for (let i = 0; i < lit.faces.colors.length; i++) if (Math.abs(lit.faces.colors[i] - plain.faces.colors[i]) > 1e-6) changed++;
  assert.ok(changed > 0, "the hovered room's floor changes");
});

test("every door of the plan gets its mark on the floor: the leaf from the hinge and the quarter swing; the entrance in its own colour", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const w = floorShapes(d.floors[0].input, look, d.widths).doors[APT];
  assert.ok(w.length >= 6, `the plan's doors: ${w.length}`);
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12)!;
  assert.deepEqual(m.doors, { drawn: w.length, skipped: 0 }, "a mark for each door");
  const ent = m.fat.filter((f) => f.colour === K.door.entrance.colour);
  assert.equal(ent.length, 2, "the entrance: its leaf and its swing in its colour");
  const [eLeaf, eSwing] = ent[0].pts.length === 2 ? [ent[0], ent[1]] : [ent[1], ent[0]];
  assert.ok(eLeaf.px === K.door.entrance.leafPx && eLeaf.px > eSwing.px && eSwing.pts.length > 2, "the leaf heavier than the swing");
  const leaf = penOf(m, K.door.leaf)!, swing = penOf(m, K.door.swing)!;
  assert.equal(leaf.pts.length, (w.length - 1) * 2, "a leaf for each inner door");
  assert.ok(leaf.px > swing.px, "the leaf heavier than the swing");
  // the entrance's doorway closed by a panel in the side's colour darkened, edged
  assert.ok(hasSide(m.faces, darken(K.side.paper, K.door.entrance.panelDarken), K.side.shadeMax), "the entrance's panel");
  assert.ok(penOf(m, K.door.entrance.panelEdge), "its edge");
  for (const f of m.fat) for (const q of f.pts) assert.ok(q[1] >= 0 && q[1] <= H + 0.01);
  // a mark: the leaf from the hinge to its free end, the swing a quarter circle round the hinge ending at the other end
  const mk = doorMark({ a: [0, 0], b: [0.9, 0], leaf: [0, 0.9], width: 0.9 })!;
  assert.deepEqual(mk.leaf, [[0, 0], [0, 0.9]]);
  for (const q of mk.swing) assert.ok(Math.abs(Math.hypot(q[0], q[1]) - 0.9) < 1e-9, "on the swing's circle");
  assert.ok(Math.hypot(mk.swing.at(-1)![0] - 0.9, mk.swing.at(-1)![1]) < 1e-9, "it ends at the opening's other end");
  assert.equal(doorMark({ a: [0, 0], b: [0, 0], leaf: [0, 0], width: 0 }), null, "a door of no width has none");
});

test("the walls' edges come from their outline: a full-height edge only at a corner of the cut, never a seam between two parts", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  for (const at of [null, 1.5]) {
    const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12, null, at)!;
    const top = at ?? H;
    const cut = penOf(m, K.cut.outline)!;
    assert.ok(cut && cut.pts.length > 8, "the cut line round the tops");
    const corners = new Set(cut.pts.map((q) => `${q[0].toFixed(3)},${q[2].toFixed(3)}`));
    const edges = m.fat.flatMap((f) => { const out: [number, number, number][][] = []; for (let i = 0; i + 1 < f.pts.length; i += 2) out.push([f.pts[i], f.pts[i + 1]]); return out; });
    assert.ok(penOf(m, K.cut.layerLine), "each layer outlined on the tops");
    const full = edges.filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[2] - b[2]) < 1e-9 && Math.min(a[1], b[1]) < 1e-6 && Math.max(a[1], b[1]) > top - 0.01);
    assert.ok(full.length >= 4, "the corners");
    for (const [a] of full) assert.ok(corners.has(`${a[0].toFixed(3)},${a[2].toFixed(3)}`), `a full-height edge at a corner of the cut: ${a[0].toFixed(2)}, ${a[2].toFixed(2)}`);
  }
});

test("the wall's foot runs along the outline but not across a doorway; the entrance's panel at the face away from the apartment", () => {
  // an edge along y = 0 from x 0 to 10 with a doorway from 4 to 5 whose long side lies on it
  const runs = footRuns([0, 0], [10, 0], [{ r: [4, -0.075, 5, 0.075], ax: "h" }]);
  assert.equal(runs.length, 1, "the doorway's long sides are 0.075 off the edge: no gap");
  const on = footRuns([0, 0.075], [10, 0.075], [{ r: [4, -0.075, 5, 0.075], ax: "h" }]);
  assert.deepEqual(on.map(([a, b]) => [a[0], b[0]]), [[0, 4], [5, 10]], "a gap at the doorway");
  assert.deepEqual(footRuns([0, 0], [0, 6], [{ r: [-0.075, 2, 0, 3], ax: "v" }]).map(([a, b]) => [a[1], b[1]]), [[0, 2], [3, 6]]);
  // the apartment above y = 0: an entrance in a wall along y = 0 gets its panel on the low face
  const outline: XY[][] = [[[0, 0], [10, 0], [10, 8], [0, 8]]];
  assert.deepEqual(entrancePanel([4, -0.075, 5, 0.075], true, outline), [4, -0.075, 5, -0.075 + 0.04]);
  assert.deepEqual(entrancePanel([9.925, 3, 10.075, 4], false, outline), [10.075 - 0.04, 3, 10.075, 4]);
  assert.equal(darken("#F3F0E8", 0.06), "#E4E2DA");
});

test("the cut at 1.5 m (level3.cut.heightM): nothing above it; the windows open in the cut (the parapet to the sill, the glass up to the cut, its top edge in the cut line); the doorways gaps; the entrance's panel up to the cut; the outline and the hatch from the walls only", () => {
  assert.equal(K.cut.heightM, 1.5, "the token");
  const top = K.cut.heightM!;
  const d = withWindow();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12)!;
  for (let i = 1; i < m.faces.positions.length; i += 3) assert.ok(m.faces.positions[i] <= top + 1e-6, "under the cut");
  for (const f of m.fat) for (const q of f.pts) assert.ok(q[1] <= top + 0.01, "every line under the cut");
  for (let i = 1; i < m.hatched.positions.length; i += 3) assert.ok(Math.abs(m.hatched.positions[i] - top) < 0.01, "the hatched tops at the cut");
  // the window: no head, no head line; the sill's line; the glass from the sill to the cut, its top edge in the cut line
  const op = segsOf(penOf(m, K.side.opening));
  assert.ok(op.some(([a, b]) => Math.abs(a[1] - 0.9) < 1e-6 && Math.abs(b[1] - 0.9) < 1e-6), "the sill's line");
  let gy = 0;
  for (let i = 1; i < m.glass.positions.length; i += 3) gy = Math.max(gy, m.glass.positions[i]);
  assert.ok(Math.abs(gy - top) < 1e-6, "the glass up to the cut");
  const cutLines = segsOf(penOf(m, K.cut.outline));
  const full = buildDetail(d, 0, new Set([APT]), c, H, 0.12, null, null)!;
  const glassTop = segsOf(penOf(m, K.frame)).length;
  assert.equal(glassTop, segsOf(penOf(full, K.frame)).length - 1, "the frame without its top: the cut line draws it");
  // the openings break the cut's outline: more cut lines than at the full height, where the heads close them
  assert.ok(cutLines.length > segsOf(penOf(full, K.cut.outline)).length + 4, "the outline from the walls only");
  // the entrance's panel up to the cut
  const P = darken(K.side.paper, K.door.entrance.panelDarken);
  assert.ok(hasSide(m.faces, P, K.side.shadeMax), "the entrance's panel");
  // a lower cut keeps working as a parameter
  const low = buildDetail(d, 0, new Set([APT]), c, H, 0.12, null, 1.2)!;
  for (let i = 1; i < low.faces.positions.length; i += 3) assert.ok(low.faces.positions[i] <= 1.2 + 1e-6);
});

test("the furniture modelled (level3.furniture.style): each piece in parts with the block's pens, a part above the cut cut at it with the CLT hatch and its ordinary edges; drawn: lines on the floor", () => {
  assert.equal(K.furniture.style, "modelled", "the token");
  const wardrobe = { name: "Wardrobe", lines: [{ closed: true, points: [[0, 0], [0.9, 0], [0.9, 0.6], [0, 0.6]] as XY[] }] };
  const room = fx.plans[APT].rooms[0].rings[0];
  const x = room.reduce((s, p) => s + p[0], 0) / room.length, y = room.reduce((s, p) => s + p[1], 0) / room.length;
  wardrobe.lines[0].points = wardrobe.lines[0].points.map(([a, b]) => [a + x - 0.45, b + y + 0.6]);
  const d = data([APT], [], [wardrobe]);
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12)!;
  const B = K.furniture.block;
  assert.ok(hasColour(m.faces, B.top), "the parts' tops");
  assert.ok(hasSide(m.faces, B.side, K.side.shadeMax), "their sides");
  const edges = segsOf(penOf(m, B.edge));
  assert.ok(edges.length > 0, "their edges in the block's pen");
  assert.equal(m.wash.positions.length, 0, "no wash on the floor");
  assert.ok(!penOf(m, K.furniture.line), "no plan lines on the floor");
  // the wardrobe's body (to 2.1 m) cut at 1.5: its top hatched as the CLT, edged in the block's pen, no heavier line
  const [wx0, wz0] = wardrobe.lines[0].points[0], wx1 = wardrobe.lines[0].points[2][0];
  const wz1 = wardrobe.lines[0].points[2][1];
  const inW = (px: number, pz: number) => px >= wx0 - 1e-6 && px <= wx1 + 1e-6 && pz >= wz0 - 1e-6 && pz <= wz1 + 1e-6;
  let hatched = 0;
  for (let i = 0; i < m.hatched.positions.length; i += 3) if (inW(m.hatched.positions[i], m.hatched.positions[i + 2])) { hatched++; assert.ok(Math.abs(m.hatched.positions[i + 1] - 1.5) < 0.01); }
  assert.ok(hatched > 0, "the cut wardrobe's top hatched");
  assert.ok(edges.some(([a, b]) => inW(a[0], a[2]) && Math.abs(a[1] - 1.5) < 0.01 && Math.abs(b[1] - 1.5) < 0.01), "its top's edge in the block's pen");
  assert.ok(!segsOf(penOf(m, K.cut.outline)).some(([a]) => inW(a[0], a[2])), "no cut line round it");
  // drawn: the lines on the floor with their wash
  const dr = buildDetail(d, 0, new Set([APT]), drawn(c), H, 0.12)!;
  assert.ok(dr.wash.positions.length > 0 && penOf(dr, K.furniture.line));
  assert.equal(segsOf(penOf(dr, B.edge)).length, 0);
  // a part's corners: a box's four, a smooth ring's none
  assert.equal(cornersOf([[0, 0], [1, 0], [1, 1], [0, 1]]).length, 4);
  assert.equal(cornersOf(Array.from({ length: 32 }, (_, k) => [Math.cos(k / 5), Math.sin(k / 5)] as XY)).length, 0);
});
