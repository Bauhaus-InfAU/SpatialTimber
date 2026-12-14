// The 3D view's look (H356; IN122, IN124, IN125; src/site/look3d.ts, trees.ts, ground3d.ts): the pick from the address
// and the storage, the ground's colours made solid exactly as the 2D map blends them, the trees' forms (the same tree in
// the plan and in 3D, within its crown, the same at every visit), the map's polygons as triangles, the edges of a box.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SITE_3D } from "@spatialtimber/ui";
import { HATCH, LOOK3D_DEFAULT, groundColours, hexOf, over, palette, parseCss, readLook3d } from "../src/site/look3d";
import { TREE_VARIANTS, crown2d, crown3d, crownPath, hull, lobes, noiseRadius, treePose, trunkH } from "../src/site/trees";
import { TREE3D, TREE_NEAR, catalogueRow, cityMaterial, cutoutGeometry, edgesOf, hatchNormal, hullMaterial, polygonTriangles, setTone, sharedUniforms, tonesOf, treeGroup, treeMaterial, trunkMaterial } from "../src/site/ground3d";
import { CROWNS, CROWN_N, crownFit, crownKind, crownMesh, crownR } from "../src/site/crowns";
import type { TreeMats } from "../src/site/ground3d";

test("the look: A, i, the lobes in the plan, the drawn crown (b) and the catalogue in 3D by default (IN124, IN130, IN131); the address before the storage; anything unknown is the default", () => {
  assert.deepEqual(readLook3d("", null), LOOK3D_DEFAULT);
  assert.deepEqual(LOOK3D_DEFAULT, { look: "A", after: "i", tree: "lobes", tree3d: "outline", crown: "catalogue" });
  assert.deepEqual(readLook3d("?look3d=C&tree=poly&crown=plan", JSON.stringify({ look: "B", after: "ii", tree3d: "float" })), { look: "C", after: "ii", tree: "poly", tree3d: "float", crown: "plan" });
  assert.equal(readLook3d("?crown=spheres", null).crown, "catalogue");
  assert.equal(readLook3d("?tree3d=cutout", null).tree3d, "cutout");
  assert.equal(readLook3d("?tree3d=cylinder", null).tree3d, LOOK3D_DEFAULT.tree3d);
  assert.deepEqual(readLook3d("?look3d=Z&after3d=x", "not json"), LOOK3D_DEFAULT);
});

test("the ground's colours are the 2D map's, blended over the canvas (dark: the street darker than the canvas, as in 2D)", () => {
  const dark = groundColours({ bg: "#1C1B19", ink: "236, 233, 225", street: "rgba(0, 0, 0, .34)", walk: "rgba(236, 233, 225, .06)", green: "rgba(157, 178, 127, .16)", tree: "rgba(150, 178, 118, .2)", dark: true });
  assert.equal(hexOf(dark.bg), "#1c1b19");
  assert.equal(hexOf(dark.street), hexOf(over([0, 0, 0], 0.34, parseCss("#1C1B19").rgb)));
  assert.equal(hexOf(dark.street), "#121210");
  assert.ok(dark.street[0] < dark.bg[0] && dark.walk[0] > dark.bg[0]);
  assert.equal(dark.outlineA, 0.5);
  const light = groundColours({ bg: "#F6F3EC", ink: "20, 20, 19", street: "rgba(20, 20, 19, .075)", walk: "rgba(255, 255, 255, .75)", green: "rgba(110, 140, 80, .17)", tree: "rgba(96, 132, 70, .3)", dark: false });
  assert.ok(light.street[0] < light.bg[0]);
  assert.equal(light.outlineA, 0.55);
});

test("every style in both themes: roofs a touch lighter than walls in the dark (a light theme's roofs lighter too), the step back is quieter", () => {
  const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  for (const look of ["A", "B", "C"] as const)
    for (const dark of [true, false]) {
      const p = palette(look, dark);
      assert.ok(lum(p.roof) > lum(p.wall), `${look} ${dark}: roof lighter`);
      assert.ok(p.edgeBackA <= p.edgeA);
      // stepped back: closer to the ground's tone (the canvas) than the city in front
      const g = lum(parseCss(dark ? "#1C1B19" : "#F6F3EC").rgb);
      for (const [front, back] of [[p.roof, p.roofBack], [p.wall, p.wallBack]]) assert.ok(Math.abs(lum(back) - g) < Math.abs(lum(front) - g), `${look} ${dark}: steps back`);
    }
});

test("a tree's pose is seeded by its place: the same at every call, different between neighbours, sized by its crown", () => {
  const a = treePose(1234, -567, 80), b = treePose(1234, -567, 80), c = treePose(1244, -567, 80);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.r, 4);
  assert.equal(treePose(0, 0, 0).r, 2.5);         // no crown given: 5 m
  assert.equal(treePose(0, 0, 900).r, 11);        // at most 22 m
  assert.ok(a.v >= 0 && a.v < TREE_VARIANTS);
  assert.ok(trunkH(4) >= 1.8);
});

test("the base shapes stay within the unit crown; the lobes number three to five; the hull is convex", () => {
  for (let v = 0; v < TREE_VARIANTS; v++) {
    for (let k = 0; k < 64; k++) { const r = noiseRadius(v, (k / 64) * Math.PI * 2); assert.ok(r <= 1 + 1e-9 && r > 0.6, `noise ${v} ${r}`); }
    const L = lobes(v);
    assert.ok(L.length >= 3 && L.length <= 6);
    for (const [x, y, r] of L) assert.ok(Math.hypot(x, y) + r <= 1.0001, `lobe ${v}`);
    for (const form of ["noise", "poly"] as const) {
      const s = crown2d(form, v);
      assert.ok("ring" in s);
      if ("ring" in s) for (const [x, y] of s.ring) assert.ok(Math.hypot(x, y) <= 1.0001);
    }
  }
  const h = hull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2], [1, 0.5]]);
  assert.equal(h.length, 4);
});

test("the 3D crown seen from above is the 2D outline: its widest reach at every angle matches the outline's", () => {
  for (const form of ["noise", "lobes", "poly"] as const)
    for (let v = 0; v < TREE_VARIANTS; v++) {
      const c = crown3d(form, v);
      assert.equal(c.positions.length % 9, 0);
      assert.equal(c.positions.length, c.normals.length);
      let max3 = 0;
      for (let i = 0; i < c.positions.length; i += 3) max3 = Math.max(max3, Math.hypot(c.positions[i], c.positions[i + 2]));
      const s = crown2d(form, v);
      const max2 = "ring" in s ? Math.max(...s.ring.map(([x, y]) => Math.hypot(x, y))) : Math.max(...s.circles.map(([x, y, r]) => Math.hypot(x, y) + r));
      assert.ok(Math.abs(max3 - max2) < 0.04, `${form} ${v}: ${max3} vs ${max2}`);
    }
});

test("the 2D path of a tree: lobes as ellipses, the other forms as one ring, around the tree's place", () => {
  const calls: string[] = [];
  let far = 0;
  const p = {
    moveTo: (x: number, y: number) => { calls.push("m"); far = Math.max(far, Math.hypot(x - 500, y - 300)); },
    lineTo: (x: number, y: number) => { calls.push("l"); far = Math.max(far, Math.hypot(x - 500, y - 300)); },
    ellipse: () => { calls.push("e"); },
    closePath: () => { calls.push("z"); },
  };
  crownPath(p, "noise", 500, 300, 60);
  assert.equal(calls.filter((c) => c === "z").length, 1);
  assert.ok(far <= 30 * 1.09 + 1e-6, `within the crown (3 m) stretched at most 8 %: ${far}`);
  calls.length = 0;
  crownPath(p, "lobes", 500, 300, 60);
  assert.ok(calls.filter((c) => c === "e").length >= 3);
});

test("the map's polygons become flat triangles; a hole stays open", () => {
  const sq = [0, 0, 100, 0, 100, 100, 0, 100, 0, 0];
  const hole = [40, 40, 60, 40, 60, 60, 40, 60];
  const t1 = polygonTriangles([[sq]]);
  assert.equal(t1.length, 2 * 9);
  const t2 = polygonTriangles([[sq, hole]]);
  let area = 0;
  for (let i = 0; i < t2.length; i += 9) area += Math.abs((t2[i + 3] - t2[i]) * (t2[i + 8] - t2[i + 2]) - (t2[i + 6] - t2[i]) * (t2[i + 5] - t2[i + 2])) / 2;
  assert.ok(Math.abs(area - (100 - 4)) < 1e-6, `10 x 10 m less 2 x 2 m: ${area}`);
  for (let i = 1; i < t2.length; i += 3) assert.equal(t2[i], 0);
});

test("a box's edges: 12, the 4 at the top and the 4 at the foot are eaves (the outline from above), the 4 upright are not", () => {
  const g = new THREE.BoxGeometry(10, 6, 4).translate(0, 3, 0);
  const e = edgesOf(g);
  const pos = e.attributes.position, kind = e.attributes.kind;
  assert.equal(pos.count, 24);
  let eaves = 0, upright = 0;
  for (let i = 0; i < pos.count; i += 2) {
    const flatEdge = Math.abs(pos.getY(i) - pos.getY(i + 1)) < 1e-6;
    if (kind.getX(i) === 1) { eaves++; assert.ok(flatEdge); } else { upright++; assert.ok(!flatEdge); }
  }
  assert.equal(eaves, 8);
  assert.equal(upright, 4);
});

test("the stylized trees (IN127): no modelled trunk in any style; line and drawn crown: one line per tree; cut-out: no crown mesh; floating: a disc per tree", () => {
  const m = new THREE.ShaderMaterial();
  const M: TreeMats = { crown: m, flat: m, hull: m, trunk: m, cut: m, disc: m };
  const tr = [[1000, 2000, 60], [1100, 2000, 80], [1200, 2050, 0], [900, 1900, 120], [1500, 2500, 40]];
  const parts = (style: "line" | "outline" | "cutout" | "float") => {
    const g = treeGroup(tr, "lobes", style, M);
    const n: Record<string, number> = {};
    g.children.forEach((o) => { n[o.name] = (n[o.name] ?? 0) + ((o as THREE.InstancedMesh).count ?? (o as THREE.LineSegments).geometry.attributes.position.count / 2); });
    for (const o of g.children) assert.ok(!(o as THREE.Mesh).geometry || (o as THREE.Mesh).geometry.type !== "CylinderGeometry", "no modelled trunk");
    return n;
  };
  assert.deepEqual(parts("line"), { "tree:crown": 5, "tree:trunks": 5 });
  const o = parts("outline");
  assert.equal(o["tree:crown"], 5); assert.equal(o["tree:hull"], 5); assert.equal(o["tree:trunks"], 5);
  assert.deepEqual(parts("cutout"), { "tree:cut": 5 });
  assert.deepEqual(parts("float"), { "tree:crown": 5, "tree:disc": 5 });
  // the trunk line runs from the ground into the crown
  const L = treeGroup(tr, "lobes", "line", M).children.find((c) => c.name === "tree:trunks") as THREE.LineSegments;
  const pa = L.geometry.attributes.position;
  for (let i = 0; i < pa.count; i += 2) { assert.equal(pa.getY(i), 0); assert.ok(pa.getY(i + 1) >= 1.8); }
});

test("the cut-out's base shapes: the crown within the unit circle, flat, and a thin stem from the ground (0) to the crown's centre (1)", () => {
  for (const form of ["noise", "lobes", "poly"] as const)
    for (let v = 0; v < TREE_VARIANTS; v++) {
      const g = cutoutGeometry(form, v);
      const p = g.attributes.position, t = g.attributes.aTrunk;
      let stem = 0;
      for (let i = 0; i < p.count; i++) {
        assert.equal(p.getZ(i), 0);
        if (t.getX(i) > 0.5) { stem++; assert.ok(Math.abs(p.getX(i)) <= TREE3D.stem + 1e-6 && p.getY(i) >= 0 && p.getY(i) <= 1); }
        else assert.ok(Math.hypot(p.getX(i), p.getY(i)) <= 1.0001, `${form} ${v}`);
      }
      assert.equal(stem, 6);
    }
});

test("the catalogue of crowns (IN131): every form one closed surface, turned outward, as wide as the cadastre's crown, as tall as its form says", () => {
  assert.ok(CROWN_N >= 6 && CROWN_N <= 8);
  for (let k = 0; k < CROWN_N; k++) {
    const { positions: p, index: ix } = crownMesh(k);
    const edges = new Map<string, number>();
    let vol = 0;
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]];
      for (const [u, v] of [[a, b], [b, c], [c, a]]) { const key = u < v ? `${u}_${v}` : `${v}_${u}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
      const A = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]], C = [p[c * 3], p[c * 3 + 1], p[c * 3 + 2]];
      vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    }
    assert.ok([...edges.values()].every((n) => n === 2), `${CROWNS[k].id}: closed, every edge between two triangles`);
    assert.ok(vol > 0, `${CROWNS[k].id}: turned outward`);
    let reach = 0, lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.length; i += 3) { reach = Math.max(reach, Math.hypot(p[i], p[i + 2])); lo = Math.min(lo, p[i + 1]); hi = Math.max(hi, p[i + 1]); }
    assert.ok(reach <= 1.0001 && reach > 0.95, `${CROWNS[k].id}: reach ${reach}`);
    assert.ok(Math.abs(hi - lo - 2 * CROWNS[k].aspect) < 1e-5);
    assert.ok(ix.length / 3 <= 800, "cheap: at most 800 triangles a crown");
  }
});

test("a tree's crown form: the column for a fastigiate cultivar, the cone for a conifer, else a broad form by its seed (the same at every visit, all broad forms in use)", () => {
  assert.equal(CROWNS[crownKind(100, 200, 1)].id, "column");
  assert.equal(CROWNS[crownKind(100, 200, 2)].id, "cone");
  assert.equal(crownKind(1234, -567, 0), crownKind(1234, -567, 0));
  const seen = new Map<string, number>();
  for (let i = 0; i < 4000; i++) { const id = CROWNS[crownKind(i * 37, i * 91 - 5000, 0)].id; seen.set(id, (seen.get(id) ?? 0) + 1); }
  for (const f of CROWNS) if (f.cls === 0) assert.ok((seen.get(f.id) ?? 0) / 4000 > f.weight * 0.6, `${f.id} in use`);
  assert.ok(!seen.has("column") && !seen.has("cone"));
});

test("a crown's height: the cadastre's tree height where given (a broad crown within 0.8 to 1.25 of its form's own, a column within 0.7 to 1.4), the trunk at least 1.2 m and at most a third of the tree; the radius as the plan's", () => {
  const round = CROWNS.findIndex((f) => f.id === "round"), col = CROWNS.findIndex((f) => f.id === "column");
  assert.equal(crownR(80), 4); assert.equal(crownR(0), 2.5);
  const a = crownFit(round, 4, 0);
  assert.equal(a.kH, 1); assert.ok(a.foot >= 1.8 && Math.abs(a.mid - (a.foot + 4 * CROWNS[round].aspect)) < 1e-9);
  const b = crownFit(col, 2, 180);           // an 18 m Lombardy poplar 4 m wide
  assert.ok(b.kH > 1 && b.kH <= 1.4 && b.foot >= 1.2);
  assert.ok(Math.abs(b.foot + 2 * 2 * CROWNS[col].aspect * b.kH - 18) < 1e-9 || b.foot === 1.2);
  const c = crownFit(round, 5, 40);          // a 4 m tree 10 m wide: the crown no lower than 0.8 of its form
  assert.equal(c.kH, 0.8); assert.equal(c.foot, 1.2);
  const d = crownFit(round, 3, 150);         // a 15 m street tree 6 m wide: the crown keeps its form, the trunk at most 6 m
  assert.equal(d.kH, 1.25); assert.ok(d.foot <= 15 / 3 + 1 + 1e-9 && d.foot >= 1.2);
});

test("the trees take the server's height and class (5 fields) and also the old 3; the catalogue row has every form; near the eye a tree is cut whole, no screen pattern", () => {
  const m = new THREE.ShaderMaterial();
  const M: TreeMats = { crown: m, flat: m, hull: m, trunk: m, cut: m, disc: m };
  const g = treeGroup([[1000, 2000, 40, 180, 1], [1100, 2000, 60, 120, 2], [1200, 2000, 80]], "lobes", "outline", M);
  const crowns = g.children.filter((o) => o.name === "tree:crown") as THREE.InstancedMesh[];
  assert.equal(crowns.reduce((s, o) => s + o.count, 0), 3);
  assert.equal(crowns.length, 3, "three different meshes: column, cone and a broad form");
  const row = catalogueRow(0, 0, M).children.filter((o) => o.name === "tree:crown");
  assert.equal(row.length, CROWN_N);
  const S = sharedUniforms();
  for (const mat of [treeMaterial(S, { color: [0, 0, 0], back: [0, 0, 0], meet: [0, 0, 0], flat: 0.8 }), hullMaterial(S, { color: [0, 0, 0], back: [0, 0, 0], meet: [0, 0, 0], px: 1 }), trunkMaterial(S, { color: [0, 0, 0], a: 1, backA: 1 })]) {
    assert.ok(!/bayer/.test(mat.fragmentShader), "no screen pattern");
    assert.ok(mat.vertexShader.includes(TREE_NEAR.cut.toFixed(1)), "the near cut in the vertex shader");
  }
});

// Variant A (2026-12-14): a selection that cannot be built on is a warm grey with its roof hatched, its edges dark; the
// pick and these greys are ui's SITE_3D (no colour of the studio's own for these states).
test("a selection that cannot be built on: warm grey, not the accent, its hatch darker than its roof, in every style and theme", () => {
  const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const chroma = (c: readonly number[]) => Math.max(...c) - Math.min(...c);
  for (const look of ["A", "B", "C"] as const)
    for (const dark of [true, false]) {
      const p = palette(look, dark);
      const { pick, unavailable: u } = SITE_3D[dark ? "dark" : "light"];
      assert.deepEqual([p.offWall, p.offRoof, p.offHatch, p.offEdge], [u.wall, u.roof, u.hatch, u.edge].map((h) => parseCss(h).rgb), "ui's unavailable");
      assert.deepEqual([p.pickWall, p.pickRoof, p.pickEdge], [pick.wall, pick.roof, pick.edge].map((h) => parseCss(h).rgb), "ui's pick");
      for (const c of [p.offWall, p.offRoof]) {
        assert.ok(chroma(c) < 0.08, `${look} ${dark}: grey, not orange`);
        assert.ok(c[0] >= c[2], `${look} ${dark}: warm`);
        assert.ok(chroma(c) < chroma(p.pickWall) / 3);
      }
      assert.ok(lum(p.offHatch) < lum(p.offRoof) - 0.1, "the hatch a darker line");
      assert.ok(lum(p.offEdge) < 0.2, "the edges dark");
      assert.ok(lum(p.offRoof) > lum(p.offWall), "the roof a touch lighter");
      const t = tonesOf(p);
      assert.deepEqual(t.refused.hatch, p.offHatch);
      assert.equal(t.picking.hatch, undefined, "a passing selection is not hatched");
    }
  // the material: the hatch only on the refused one, switched by a uniform (one shader for the city)
  const U = sharedUniforms();
  const t = tonesOf(palette("A", true));
  const on = cityMaterial(U, t.refused), off = cityMaterial(U, t.picking);
  assert.equal(on.uniforms.uHatchOn.value, 1);
  assert.equal(off.uniforms.uHatchOn.value, 0);
  assert.equal(on.fragmentShader, off.fragmentShader);
  assert.equal(HATCH, SITE_3D.hatch);
  assert.match(on.fragmentShader, new RegExp(`/ ${SITE_3D.hatch.pitch.toFixed(4)}`), "a line every pitch metres");
  assert.match(on.fragmentShader, new RegExp((SITE_3D.hatch.width / 2 / SITE_3D.hatch.pitch).toFixed(4)), "width metres wide");
  setTone(on, tonesOf(palette("A", false)).refused);
  assert.deepEqual(on.uniforms.uHatch.value.toArray(), [...palette("A", false).offHatch], "a change of theme recolours the hatch");
});

test("the roof hatch's lines lie at SITE_3D.hatch.angleDeg to the plan's x axis, whatever the grid's bearing", () => {
  const deg = (r: number) => (r * 180) / Math.PI;
  for (const bearing of [90, 0, 30, 123.4, 200]) {
    const n = hatchNormal(bearing);
    assert.ok(Math.abs(Math.hypot(n[0], n[1]) - 1) < 1e-12, "a unit normal");
    const line = [-n[1], n[0]];                                    // the lines' direction in the scene
    const b = (bearing * Math.PI) / 180;
    const px = [Math.sin(b), -Math.cos(b)];                        // the plan's x axis in the scene (plan.ts gridToScene)
    const ang = deg(Math.acos(Math.abs(line[0] * px[0] + line[1] * px[1])));
    assert.ok(Math.abs(ang - SITE_3D.hatch.angleDeg) < 1e-9, `${bearing}: ${ang}`);
  }
  // a grid along the scene's x (bearing 90): the lines from bottom left to top right of the plan
  const n = hatchNormal(90);
  assert.ok(Math.abs(n[0] + Math.SQRT1_2) < 1e-12 && Math.abs(n[1] - Math.SQRT1_2) < 1e-12);
});
