// The selected apartment at the plan's detail in 3D (src/site/extension3d/detail.ts, ui's EXTENSION_3D detail): the
// plan's own walls stood up, each part the apartment owns a box of the storey's height in its kind's colour with its cut
// top in the plan's ink; a window's frame and glass; a door's head and its leaf standing open; the floor in the rooms'
// colours, the furniture's lines on it; no ceiling; the room boxes of that apartment not drawn.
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
import { buildDetail, clipRect, detailedOf, kindOf } from "../src/site/extension3d/detail";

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

/** One storey of the walls fixture; F1-04 (seven rooms, six doors) gets a piece of furniture; `windows` on its facade. */
function data(selection: string[] = [APT], windows: FloorInput["windows"] = []): StoreysData {
  const plans: Record<string, Placed> = { ...fx.plans };
  plans[APT] = { ...plans[APT], furniture: [{ room: plans[APT].rooms[0].key, name: "bed", lines: [{ closed: true, points: centreBox(plans[APT].rooms[0].rings[0]) }] }] } as unknown as Placed;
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

test("the detail model: the plan's walls by kind with cut tops, doors with leaves, the floor in the rooms' colours, the furniture; nothing above the storey, nothing of the neighbours", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const m = buildDetail(d, 0, new Set([APT]), c, H, 0.12);
  assert.ok(m, "a model");
  assert.ok(m.faces.positions.length > 0 && m.faces.positions.length === m.faces.colors.length);
  for (let i = 1; i < m.faces.positions.length; i += 3) assert.ok(m.faces.positions[i] >= 0 && m.faces.positions[i] <= H + 1e-6, "between the floor and the storey's height: no ceiling over it");
  assert.ok(hasColour(m.faces, L.detail.cutTop), "the walls' cut tops in the plan's ink");
  assert.ok(hasSide(m.faces, L.detail.wall.facade, 0.12), "a facade");
  assert.ok(hasSide(m.faces, L.detail.wall.inner, 0.12), "an inner wall");
  assert.ok(hasSide(m.faces, L.detail.wall.boundary, 0.12), "a wall to a neighbour");
  assert.ok(hasSide(m.faces, L.detail.door, 0.12), "the door leaves");
  for (const r of fx.plans[APT].rooms) assert.ok(hasColour(m.faces, L.room[roomGroup(r.type)]), `the floor of ${r.key} in its room colour`);
  assert.ok(m.furniture.positions.length >= 4 * 2 * 3, "the bed's four lines");
  for (let i = 1; i < m.furniture.positions.length; i += 3) assert.ok(m.furniture.positions[i] > 0 && m.furniture.positions[i] < 0.1, "on the floor");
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

test("a window on the apartment's facade: its frame, the glass apart (see-through), the wall above and below", () => {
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
  const c = colours({ dark: true, typeOf, selection: d!.selection, paint: null });
  const m = buildDetail(d!, 0, new Set([APT]), c, H, 0.16)!;
  assert.ok(m.glass.positions.length > 0 && hasColour(m.glass, EXTENSION_3D.dark.detail.glass), "the glass, in its own layer");
  assert.ok(hasColour(m.faces, EXTENSION_3D.dark.detail.frame), "the frame (its tops)");
});

test("the apartment at detail draws no room boxes of its own in the Cardboard layers; its dashed line stays", () => {
  const d = data();
  const c = colours({ dark: false, typeOf, selection: d.selection, paint: null });
  const plain = buildExtension(d, c, H, 0.12).storeys[0];
  const det = buildExtension(d, c, H, 0.12, null, new Set([APT])).storeys[0];
  assert.ok(det.solid.positions.length < plain.solid.positions.length, "its room boxes left out");
  assert.equal(det.dashed.length, plain.dashed.length, "the same dashed lines");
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
