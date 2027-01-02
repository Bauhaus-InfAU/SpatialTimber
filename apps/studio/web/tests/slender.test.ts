// The needles of the city model left out of the 3D view (site/slender.ts) and the joint of a building and its added base
// (ground3d.ts seamOf, edgesOf).
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { dropSeamFaces, edgesOf, seamOf, trianglesOf } from "../src/site/ground3d";
import { hullArea, slenderIds } from "../src/site/slender";

const box = (id: string, x: number, z: number, w: number, d: number, h: number) =>
  ({ id, tri: trianglesOf(new THREE.BoxGeometry(w, h, d).translate(x, h / 2, z)) });

test("a needle standing alone goes; a house, a shed and a tower of some size stay", () => {
  const all = [box("house", 0, 0, 12, 40, 16), box("needle", 20, 0, 2, 2.5, 15), box("shed", 30, 0, 3, 3, 3), box("tower", 50, 0, 8, 8, 40)];
  assert.deepEqual([...slenderIds(all)], ["needle"]);
});

test("a needle against one house goes, one that fills the gap between two houses stays", () => {
  const house = box("house", 0, 0, 12, 40, 16), next = box("next", 14, 0, 12, 40, 16);
  const gap = box("gap", 7, 3, 2, 3, 16);
  assert.deepEqual([...slenderIds([house, gap])], ["gap"]);
  assert.equal(slenderIds([house, gap, next]).size, 0);
  assert.deepEqual([...slenderIds([house, gap, box("low", 14, 0, 12, 40, 3)])], ["gap"], "a low shed on the other side is no house");
});

test("the hull's area seen from above", () => {
  assert.equal(hullArea([[0, 0], [4, 0], [4, 3], [0, 3], [2, 1]]), 12);
  assert.equal(hullArea([[0, 0], [1, 1]]), 0);
});

/** A building as the site model has it: walls from `foot` up, its ground face, and a base down to y = -0.5. */
const onBase = (foot: number) => {
  const a = new THREE.BoxGeometry(10, 12, 6).translate(0, foot + 6, 0), b = new THREE.BoxGeometry(10, foot + 0.5, 6).translate(0, (foot - 0.5) / 2, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([...trianglesOf(a), ...trianglesOf(b)]), 3));
  return g;
};
const levels = (g: THREE.BufferGeometry) => {
  const p = g.attributes.position, out = new Set<number>();
  for (let i = 0; i < p.count; i += 2) if (Math.abs(p.getY(i) - p.getY(i + 1)) < 1e-6) out.add(Math.round(p.getY(i) * 100) / 100);
  return [...out].sort((x, y) => x - y);
};

test("the joint of a building and its added base is no line; its foot and its roof are", () => {
  const g = onBase(1.35);
  assert.ok(Math.abs(seamOf(g)! - 1.35) < 1e-5);
  assert.deepEqual(levels(edgesOf(g)), [-0.5, 1.35, 13.35]);
  assert.deepEqual(levels(edgesOf(g, undefined, seamOf(g))), [-0.5, 13.35]);
});

test("the floor plate at the joint goes, every other face stays", () => {
  const g = onBase(1.35), n = trianglesOf(g).length / 9;
  dropSeamFaces(g, seamOf(g)!);
  assert.equal(trianglesOf(g).length / 9, n - 4, "the two plates of two triangles each");
  assert.deepEqual(levels(edgesOf(g, undefined, 1.35)), [-0.5, 13.35]);
});

test("a building without an added base has no joint", () => {
  assert.equal(seamOf(new THREE.BoxGeometry(10, 6, 4).translate(0, 3, 0)), null);
});
