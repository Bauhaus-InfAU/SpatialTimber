// The catalogue of 3D crowns (H356c; IN130, IN131): the architect wants a crown of one volume ("a crown of several spheres
// looks like an ice cream") in the spirit of their reference picture: round, oval, pear, gently tiered or wavy crowns, a
// broad dome, a tall column and a tapered cone, each one smooth closed surface on a thin trunk. Every tree takes one form,
// seeded by its place; the Baumkataster's names decide where they can (`cls`: 1 the fastigiate cultivars take the column,
// 2 the conifers the cone, ground.py `crown_class`), its height sets the crown's height where given.
//
// A form is a surface of revolution with gentle bulges: at the polar angle th (0 at the crown's foot, PI at its top) and
// the turn ph, its distance from the axis is `rho(th, ph)` and its height `(1 - cos th) * aspect - aspect`, so the crown
// is 2 wide (radius 1 at its widest) and 2 * aspect tall, centred on its middle. No three.js here (the tests use it);
// ground3d.ts makes the instances.
import { TREE, rng, treeSeed, trunkH } from "./trees";

export type CrownKind = "round" | "oval" | "pear" | "tiered" | "wavy" | "dome" | "column" | "cone";
type Form = { id: CrownKind; name: string; aspect: number; cls: 0 | 1 | 2; weight: number; rho: (th: number, ph: number) => number };

const broad = (ph: number) => 1 + 0.03 * Math.cos(2 * ph) + 0.02 * Math.cos(3 * ph + 1);
/** The cone: a straight taper (to a point above the crown) met by the round profile in a smooth minimum, so its foot and
 *  its tip are round and its sides straight. */
const smin = (a: number, b: number, k: number) => -k * Math.log(Math.exp(-a / k) + Math.exp(-b / k));
const cone = (t: number) => { const u = (1 - Math.cos(t)) / 2; return Math.max(0, smin(Math.sin(t), (1.25 - u) * 0.9, 0.05)); };
/** The forms, broad ones first (their `weight`: how often a broad tree takes them). */
export const CROWNS: Form[] = [
  { id: "round", name: "Round", aspect: 0.92, cls: 0, weight: 0.24, rho: (t, p) => Math.sin(t) * broad(p) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "oval", name: "Oval", aspect: 1.3, cls: 0, weight: 0.2, rho: (t, p) => Math.sin(t) * (1 + 0.06 * Math.cos(t)) * broad(p) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "pear", name: "Pear", aspect: 1.32, cls: 0, weight: 0.14, rho: (t, p) => Math.sin(t) * (1 + 0.2 * Math.cos(t) + 0.05 * Math.cos(3 * t)) * broad(p) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "tiered", name: "Tiered", aspect: 1.2, cls: 0, weight: 0.12, rho: (t, p) => Math.sin(t) * (1 + 0.05 * Math.cos(t) + 0.05 * Math.cos(6 * t)) * broad(p) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "wavy", name: "Wavy", aspect: 0.98, cls: 0, weight: 0.16, rho: (t, p) => Math.sin(t) * (1 + 0.06 * Math.cos(3 * p + 3 * t) + 0.03 * Math.cos(4 * t)) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "dome", name: "Broad dome", aspect: 0.62, cls: 0, weight: 0.14, rho: (t, p) => Math.sin(t) * (1 + 0.06 * Math.cos(t)) * broad(p) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "column", name: "Column", aspect: 2.6, cls: 1, weight: 0, rho: (t, p) => Math.sin(t) * (1 + 0.08 * Math.cos(t)) * (1 + 0.03 * Math.cos(2 * p)) },      // not-text: a crown form of the catalogue; its name is not drawn
  { id: "cone", name: "Cone", aspect: 2.0, cls: 2, weight: 0, rho: (t, p) => cone(t) * (1 + 0.02 * Math.cos(3 * p)) },      // not-text: a crown form of the catalogue; its name is not drawn
];
export const CROWN_N = CROWNS.length;
/** The rings from foot to top and the steps around: about 750 triangles a crown, its outline smooth at street level
 *  (with 12 rings the side outline showed straight pieces). */
export const CROWN_MESH = { rings: 18, around: 22 };

/** The widest reach of a form (all forms are scaled to reach 1). */
const REACH = CROWNS.map((f) => {
  let m = 0;
  for (let i = 1; i < 180; i++) for (let k = 0; k < 72; k++) m = Math.max(m, f.rho((i / 180) * Math.PI, (k / 72) * Math.PI * 2));
  return m;
});

/** One form's mesh: positions (x, y, z) and triangles (indices), one closed surface, centred on its middle. */
export function crownMesh(kind: number): { positions: Float32Array; index: Uint32Array } {
  const f = CROWNS[kind], s = 1 / REACH[kind], { rings, around } = CROWN_MESH;
  const pos: number[] = [0, -f.aspect, 0];
  for (let i = 1; i < rings; i++) {
    const th = (i / rings) * Math.PI, y = (1 - Math.cos(th)) * f.aspect - f.aspect;
    for (let k = 0; k < around; k++) {
      const ph = (k / around) * Math.PI * 2, r = f.rho(th, ph) * s;
      pos.push(Math.cos(ph) * r, y, Math.sin(ph) * r);
    }
  }
  pos.push(0, f.aspect, 0);
  const top = pos.length / 3 - 1, at = (i: number, k: number) => 1 + (i - 1) * around + (k % around);
  const idx: number[] = [];
  for (let k = 0; k < around; k++) idx.push(0, at(1, k), at(1, k + 1));
  for (let i = 1; i < rings - 1; i++)
    for (let k = 0; k < around; k++) idx.push(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k), at(i + 1, k + 1), at(i, k + 1));
  for (let k = 0; k < around; k++) idx.push(top, at(rings - 1, k + 1), at(rings - 1, k));
  return { positions: new Float32Array(pos), index: new Uint32Array(idx) };
}

/** Which form a tree takes: the class's own (column, cone), else a broad one drawn by the tree's seed (by `weight`). */
export function crownKind(x: number, y: number, cls: number): number {
  if (cls === 1) return CROWNS.findIndex((f) => f.id === "column");
  if (cls === 2) return CROWNS.findIndex((f) => f.id === "cone");
  const g = rng(treeSeed(x, y) ^ 0x5bd1e995);
  let u = g(), k = 0;
  for (; k < CROWN_N - 1; k++) { u -= CROWNS[k].weight; if (u < 0) break; }
  return CROWNS[k].cls === 0 ? k : 0;
}

/** How tall a tree's crown stands: its scale in height (`kH`, the form's own height times kH; from the cadastre's height
 *  where given: a broad crown within 0.8 and 1.25, so it keeps its form, a column or cone within 0.7 and 1.4) and the
 *  height of its foot (the trunk: at least 1.2 m, at most a third of the tree and a metre, a fifth for a column or cone)
 *  and of its middle. `r` the crown's radius (m), `hDm` the tree's height (dm, 0 not given). */
export function crownFit(kind: number, r: number, hDm: number): { kH: number; foot: number; mid: number } {
  const f = CROWNS[kind], hn = 2 * r * f.aspect, broadForm = f.cls === 0;
  let kH = 1, foot: number;
  if (hDm > 0) {
    const h = hDm / 10;
    kH = broadForm ? Math.min(1.25, Math.max(0.8, (0.72 * h) / hn)) : Math.min(1.4, Math.max(0.7, (0.85 * h) / hn));
    foot = Math.min(Math.max(1.2, h - hn * kH), Math.max(1.2, (broadForm ? h / 3 : h / 5) + 1));
  } else foot = broadForm ? trunkH(r) : Math.max(1.2, 0.12 * hn);
  return { kH, foot, mid: foot + (hn * kH) / 2 };
}
/** The crown's radius (m) for the cadastre's diameter (dm), as the 2D map takes it (trees.ts `treePose`). */
export const crownR = (dDm: number): number => (TREE.scale * (dDm > 0 ? Math.min(TREE.maxD, Math.max(TREE.minD, dDm / 10)) : TREE.noDataD)) / 2;
