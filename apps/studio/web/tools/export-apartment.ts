// The geometry of one apartment at the plan's detail, as the 3D view's detail model works it out (detail.ts), for
// drawing the look of the level 3 model by hand: per storey its height, the building's contour, the cores; for the
// apartment its outline, its rooms (with the group colour the 3D view gives them while it is selected), its wall parts
// (after clipRect, with kind and layer), its windows' openings, its door marks, its furniture; the other apartments of
// its storey as outlines. Metres, the plan's frame of the storey (x, y; the stack's shift `dy` not added).
//
// Input: the 3D view's own data, dumped from a running studio page with window.__ext3d.data() (plain JSON). Run:
//   node --import ./tests/setup/dedupe.mjs --import tsx tools/export-apartment.ts <dump.json> <out.json> <apartment id>
import { readFileSync, writeFileSync } from "node:fs";
import { EXTENSION_3D, roomGroup } from "@spatialtimber/ui";
import type { XY } from "../src/design/model";
import type { StoreysData } from "../src/site/storeysData";
import { furnitureOf } from "../src/studio/canvasDraw";
import { clipRect, doorMark, keepOf, kindOf, wallsOf } from "../src/site/extension3d/detail";
import { DOOR_HEAD_M, SILL_M, WINDOW_HEAD_M } from "../src/site/storeys";

const [dumpPath, outPath, apt] = process.argv.slice(2);
if (!dumpPath || !outPath || !apt) throw new Error("usage: export-apartment.ts <dump.json> <out.json> <apartment id>");
type Dump = Pick<StoreysData, "sid" | "model" | "floors" | "look" | "widths" | "cores"> & { storeys: { h: number; top: number; dy: number }[] };
const dump = JSON.parse(readFileSync(dumpPath, "utf8")) as Dump;
const data = { ...dump, selection: [{ apartment: apt, room: null, design: null }], onSelect: () => {} } as unknown as StoreysData;

const a = data.model.apartments.find((x) => x.id === apt);
if (!a) throw new Error(`no apartment ${apt}`);
const fi = data.model.layouts.findIndex((l) => l.floor === a.floor);
const fl = data.floors[fi];
const u = fl?.input.units.find((x) => x.apt === apt);
if (!fl || !u || !u.plan) throw new Error(`${apt}: no plan on its storey`);

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const pt = (p: readonly number[]): XY => [r6(p[0]), r6(p[1])];
const ring = (r: readonly (readonly number[])[]) => r.map(pt);
const area = (r: readonly (readonly number[])[]) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2;

const typeOfApt = (id: string) => data.model.apartments.find((x) => x.id === id)?.typeName ?? null;
const others = fl.input.units.filter((x) => x.apt !== apt);
const keep = keepOf(u.rings, others.flatMap((x) => x.rings));
const w = wallsOf(fl.input, data);
if (!w) throw new Error(`${apt}: the plan's walls could not be worked out`);
const S = w.shapes;

// the wall parts as the detail model takes them: each layer's rects clipped to the apartment, with their kind
const walls: { rect: [number, number, number, number]; layer: "bearing" | "light" | "ins" | "clad"; kind: string }[] = [];
for (const [list, layer] of [[S.bearing, "bearing"], [S.light, "light"], [S.ins, "ins"], [S.clad, "clad"]] as const)
  for (const r of list)
    for (const q of clipRect(r, keep))
      walls.push({ rect: [r6(Math.min(q[0], q[2])), r6(Math.min(q[1], q[3])), r6(Math.max(q[0], q[2])), r6(Math.max(q[1], q[3]))], layer, kind: kindOf(q, layer === "ins" || layer === "clad" ? "envelope" : "panel", fl.input.contours, u.rings) });

// the windows' openings the detail model draws for the apartment (the opening's middle kept)
const windows = S.openings.filter((o) => {
  const a0 = o.at - o.c * o.inner, a1 = o.at + o.c * o.outer;
  const mid: XY = o.ax === "h" ? [(o.g0 + o.g1) / 2, (a0 + a1) / 2] : [(a0 + a1) / 2, (o.g0 + o.g1) / 2];
  return keep(mid);
}).map((o) => ({ id: o.id ?? null, ax: o.ax, at: r6(o.at), g0: r6(o.g0), g1: r6(o.g1), c: o.c, inner: r6(o.inner), outer: r6(o.outer) }));

// the door marks: the leaf from the hinge `a` to `leaf` (swung 90 degrees), `b` the opening's other end, the quarter swing
const doors = (w.doors[apt] ?? []).map((d) => {
  const m = doorMark(d);
  return {
    entrance: d.entrance, room: d.room, from: d.from, width: r6(d.width), hinge: pt(d.a), a: pt(d.a), b: pt(d.b), leaf: pt(d.leaf),
    face: d.face ? pt(d.face) : null,
    mark: m ? { leaf: m.leaf.map(pt), swing: m.swing.map(pt) } : null,
  };
});

const T = EXTENSION_3D;
const rooms = u.plan.rooms.map((r) => {
  const g = roomGroup(r.type);
  return { key: r.key, type: r.type, name: (r as { name?: string }).name ?? null, group: g, colour: { dark: T.dark.room[g], light: T.light.room[g] }, line: { dark: T.dark.roomLine[g], light: T.light.roomLine[g] }, rings: r.rings.map(ring) };
});

const furniture = furnitureOf(u.plan).map((p) => {
  const { lines, ...rest } = p;
  return { ...rest, lines: lines.map((l) => ({ closed: l.closed, points: l.points.map(pt) })) };
});

const coreDist = (() => {
  let d = Infinity;
  for (const c of data.cores) for (const p of c) for (const r of u.rings) for (const q of r) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1]));
  return r6(d);
})();

const out = {
  about: "The geometry of one apartment at the plan's detail, as the studio's 3D detail model works it out (tools/export-apartment.ts). Metres, the plan's frame of the storey (x, y); a storey's place in the stack is `dy` (the page) and its floor level index * h (3D).",
  sid: data.sid,
  apartment: { id: apt, type: a.typeName, area: a.area, storey: fi, floor: a.floor, outline: u.rings.map(ring), nearestCoreCornerM: coreDist },
  heights: { storeys: dump.storeys.map((s, i) => ({ index: i, floor: data.model.layouts[i]?.floor ?? null, h: s.h, top: s.top, floorLevel: r6(i * s.h), dy: s.dy })), sill: SILL_M, windowHead: WINDOW_HEAD_M, doorHead: DOOR_HEAD_M },
  look: data.look,
  doorWidths: data.widths,
  contour: fl.input.contours.map(ring),
  cores: data.cores.map(ring),
  corridors: (fl.input.corridors ?? []).map(ring),
  rooms,
  walls,
  windows,
  doors,
  furniture,
  others: others.map((x) => ({ id: x.apt, type: typeOfApt(x.apt), interior: !!data.model.shown[x.apt]?.drawing && !!x.plan, area: r6(x.rings.reduce((s, r) => s + area(r), 0)), rings: x.rings.map(ring) })),
};
writeFileSync(outPath, JSON.stringify(out, null, 1));
console.log(`${apt} (${a.typeName}, storey ${fi}): ${rooms.length} rooms, ${walls.length} wall parts, ${windows.length} windows, ${doors.length} doors, ${furniture.length} furniture pieces, ${others.length} other apartments; nearest core ${coreDist} m -> ${outPath}`);
