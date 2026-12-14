// The 3D view's city in the look of the plan (H356; IN122, IN124, IN125; site/look3d.ts): the 2D map's ground draped on
// the ground (street surfaces, dashed plot lines), the trees as instances, and the materials of the buildings and their
// edges. Geometry and material are kept apart, so the tiles of the full city (IN123, H354) can carry the geometry alone:
// - the buildings: plain triangles; one material decides walls from roofs by the facet's slope (no labels per face),
//   shades the walls by their turn to a fixed sun and darkens their foot (a cheap stand-in for ambient occlusion);
// - their edges: a line list per building, each edge marked as eave (the outline from above) or inner (ridges, corners);
// - the ground: one mesh per layer of the map, flat at y = 0, drawn first without depth (no fighting of flat layers);
// - the trees: one instance per tree (x, z, crown diameter), a few base shapes (site/trees.ts).
// Every material writes its colour as given (sRGB, no tone mapping), so the ground is the 2D map colour for colour, and
// shares the uniforms of the moment: the turn to the plan (`uMeet`: the buildings, edges and trees take the 2D map's
// tones, so the hand-over to the 2D canvas shows no seam), the step back after a pick (`uBack`), the cut-away (`uCut`)
// and the fog around the point the view looks at.
import * as THREE from "three";
import type { GroundData } from "./ground";
import type { CrownSet, Ground3d, Palette, RGB, Tree3d, TreeForm } from "./look3d";
import { CROWNS, crownFit, crownKind, crownMesh, crownR } from "./crowns";
import { CUT, FOG, HATCH } from "./look3d";
import { TREE, crown2d, crown3d, treePose, trunkH } from "./trees";

const v3 = (c: RGB) => new THREE.Vector3(c[0], c[1], c[2]);

/** The uniforms every material of the city shares. */
export type Shared = {
  uBg: { value: THREE.Vector3 }; uMeet: { value: number }; uBack: { value: number }; uSun: { value: THREE.Vector3 };
  uFogC: { value: THREE.Vector2 }; uFogN: { value: number }; uFogF: { value: number };
  uCut: { value: number }; uPickC: { value: THREE.Vector3 }; uPickR: { value: number };
};
export function sharedUniforms(): Shared {
  return {
    uBg: { value: new THREE.Vector3(0.11, 0.106, 0.098) }, uMeet: { value: 0 }, uBack: { value: 0 },
    uSun: { value: new THREE.Vector3(-0.55, 0.62, 0.56).normalize() },
    uFogC: { value: new THREE.Vector2(0, 0) }, uFogN: { value: FOG.near }, uFogF: { value: FOG.far },
    uCut: { value: 0 }, uPickC: { value: new THREE.Vector3() }, uPickR: { value: 10 },
  };
}

const FOG_GLSL = /* glsl */ `
uniform vec3 uBg; uniform vec2 uFogC; uniform float uFogN, uFogF;
float fogOf(vec3 w) { return smoothstep(uFogN, uFogF, length(w.xz - uFogC)); }`;
const CUT_GLSL = /* glsl */ `
uniform float uCut, uPickR; uniform vec3 uPickC;
// how far the point lies in the cut-away: near the line from the eye to the picked building, and in front of it
float cutOf(vec3 w) {
  vec3 d = uPickC - cameraPosition; float L = length(d); d /= max(L, 1e-3);
  vec3 q = w - cameraPosition; float t = dot(q, d); float perp = length(q - d * t);
  return uCut * (1.0 - smoothstep(uPickR + ${CUT.pad.toFixed(1)}, uPickR + ${(CUT.pad + CUT.soft).toFixed(1)}, perp)) * (1.0 - smoothstep(L - uPickR - 2.0, L - uPickR * 0.4, t));
}
float bayer(vec2 p) { vec2 q = mod(floor(p), 4.0); int i = int(q.x) + int(q.y) * 4;
  int b[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); return (float(b[i]) + 0.5) / 16.0; }`;

// ── the buildings ───────────────────────────────────────────────────────────────────────────────────────────────────
/** The colours one building material shows: its walls and roofs, and the same stepped back. */
export type Tone = { wall: RGB; roof: RGB; wallBack: RGB; roofBack: RGB; side: number; ao: number; cut: boolean; /** the roof hatched in this colour (a selection that cannot be built on, look3d.ts HATCH) */ hatch?: RGB };
export function cityMaterial(S: Shared, t: Tone): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uWall: { value: v3(t.wall) }, uRoof: { value: v3(t.roof) }, uWallB: { value: v3(t.wallBack) }, uRoofB: { value: v3(t.roofBack) }, uSide: { value: t.side }, uAo: { value: t.ao }, uCutOn: { value: t.cut ? 1 : 0 }, uHatch: { value: v3(t.hatch ?? [0, 0, 0]) }, uHatchOn: { value: t.hatch ? 1 : 0 }, uHatchN: { value: new THREE.Vector2(...hatchNormal(90)) } },
    vertexShader: /* glsl */ `varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}${CUT_GLSL}
      uniform vec3 uWall, uRoof, uWallB, uRoofB, uSun, uHatch; uniform float uSide, uAo, uMeet, uBack, uCutOn, uHatchOn; uniform vec2 uHatchN;
      varying vec3 vW;
      void main() {
        float k = cutOf(vW) * uCutOn;
        if (k > 0.0 && bayer(gl_FragCoord.xy) > mix(1.0, ${CUT.keep.toFixed(2)}, k)) discard;
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        if (dot(n, cameraPosition - vW) < 0.0) n = -n;
        float roof = smoothstep(0.35, 0.7, abs(n.y));
        vec3 base = mix(mix(uWall, uWallB, uBack), mix(uRoof, uRoofB, uBack), roof);
        vec2 nh = normalize(n.xz + vec2(1e-5)), sh = normalize(uSun.xz);
        float side = mix(1.0 - uSide, 1.0, 0.5 + 0.5 * dot(nh, sh));
        float slope = 1.0 + 0.06 * dot(n, uSun) - 0.03;
        float foot = mix(uAo, 1.0, smoothstep(0.0, 7.0, vW.y));
        vec3 col = base * mix(side * foot, slope, roof);
        if (uHatchOn > 0.5) {
          // the hatch of a selection that cannot be built on (ui's SITE_3D.hatch): lines on its roof at angleDeg to the
          // plan's x axis (uHatchN: their normal in the scene, hatchNormal), a line every pitch metres, width metres
          // wide; faded where finer than a pixel
          float hu = dot(vW.xz, uHatchN) / ${HATCH.pitch.toFixed(4)};
          float hw = fwidth(hu);
          float hd = min(fract(hu), 1.0 - fract(hu));
          float line = 1.0 - smoothstep(${(HATCH.width / 2 / HATCH.pitch).toFixed(4)} - hw, ${(HATCH.width / 2 / HATCH.pitch).toFixed(4)} + hw, hd);
          col = mix(col, uHatch, line * roof * (1.0 - smoothstep(0.25, 0.5, hw)));
        }
        col = mix(col, uBg, uMeet);
        col = mix(col, uBg, fogOf(vW));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
}

/** The normal (scene x, z) of the roof hatch's lines for a grid at `bearingDeg` (plan.ts gridToScene): the lines run at
 *  SITE_3D.hatch.angleDeg to the plan's x axis, so the hatch lies along the building as the grid does. */
export function hatchNormal(bearingDeg: number, angleDeg = HATCH.angleDeg): [number, number] {
  const b = (bearingDeg * Math.PI) / 180, a = (angleDeg * Math.PI) / 180;
  const s = Math.sin(b), c = Math.cos(b);
  // the plan's x axis in the scene is (s, -c), its y axis (down) is (c, s); the lines' normal on the plan (-sin a, cos a)
  const nx = -Math.sin(a), ny = Math.cos(a);
  return [nx * s + ny * c, -nx * c + ny * s];
}

/** The edges of one building as a line list, each edge marked eave (1: where a wall meets a roof, the outline seen from
 *  above) or inner (0: ridges, the corners of walls); an edge between two faces turned by less than `deg` is no edge. */
export function edgesOf(g: THREE.BufferGeometry, deg = 24): THREE.BufferGeometry {
  const pos = g.attributes.position;
  const idx = g.index;
  const n = idx ? idx.count : pos.count;
  const key = (i: number) => `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
  const map = new Map<string, { a: number; b: number; ns: THREE.Vector3[] }>();
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let f = 0; f + 2 < n; f += 3) {
    const ii = [0, 1, 2].map((k) => (idx ? idx.getX(f + k) : f + k));
    A.fromBufferAttribute(pos, ii[0]); B.fromBufferAttribute(pos, ii[1]); C.fromBufferAttribute(pos, ii[2]);
    const nn = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
    if (nn.lengthSq() < 1e-12) continue;
    nn.normalize();
    for (let e = 0; e < 3; e++) {
      const a = ii[e], b = ii[(e + 1) % 3];
      const ka = key(a), kb = key(b);
      if (ka === kb) continue;
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const it = map.get(k);
      if (it) it.ns.push(nn); else map.set(k, { a, b, ns: [nn] });
    }
  }
  const cos = Math.cos((deg * Math.PI) / 180);
  const out: number[] = [], kind: number[] = [];
  for (const { a, b, ns } of map.values()) {
    // the faces on the two sides (their winding is not to be trusted, so only the planes count): an edge where they
    // turn; an eave where an upright face meets a flat or sloping one; an open border is an edge
    const flat = (v: THREE.Vector3) => Math.abs(v.y) >= 0.3, wall = (v: THREE.Vector3) => Math.abs(v.y) < 0.3;
    let edge = true, eave = flat(ns[0]);
    if (ns.length >= 2) {
      const [p, q] = ns;
      edge = Math.abs(p.dot(q)) < cos;
      eave = (flat(p) && wall(q)) || (flat(q) && wall(p));
    }
    if (!edge) continue;
    out.push(pos.getX(a), pos.getY(a), pos.getZ(a), pos.getX(b), pos.getY(b), pos.getZ(b));
    kind.push(eave ? 1 : 0, eave ? 1 : 0);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  lg.setAttribute("kind", new THREE.Float32BufferAttribute(kind, 1));
  return lg;
}
export function edgeMaterial(S: Shared, e: { color: RGB; a: number; backA: number; cut: boolean; outline: RGB; outlineA: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uEdge: { value: v3(e.color) }, uEdgeA: { value: e.a }, uEdgeB: { value: e.backA }, uOut: { value: v3(e.outline) }, uOutA: { value: e.outlineA }, uCutOn: { value: e.cut ? 1 : 0 } },
    vertexShader: /* glsl */ `attribute float kind; varying vec3 vW; varying float vK;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vK = kind; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}${CUT_GLSL}
      uniform vec3 uEdge, uOut; uniform float uEdgeA, uEdgeB, uOutA, uMeet, uBack, uCutOn;
      varying vec3 vW; varying float vK;
      void main() {
        float a = mix(uEdgeA, uEdgeB, uBack);
        vec3 c = mix(uEdge, uOut, uMeet);
        a = mix(a, vK * uOutA, uMeet);
        a *= 1.0 - fogOf(vW);
        a *= 1.0 - 0.55 * cutOf(vW) * uCutOn;
        if (a < 0.004) discard;
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true, depthWrite: false,
  });
}

// ── the ground ──────────────────────────────────────────────────────────────────────────────────────────────────────
function flatMaterial(S: Shared, c: RGB, order: number): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c) } },
    vertexShader: /* glsl */ `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `${FOG_GLSL} uniform vec3 uC; varying vec3 vW; void main() { gl_FragColor = vec4(mix(uC, uBg, fogOf(vW)), 1.0); }`,
    depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  });
  m.userData.order = order;
  return m;
}
function dashMaterial(S: Shared, c: RGB): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c) } },
    vertexShader: /* glsl */ `attribute float lineDistance; varying vec3 vW; varying float vD;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vD = lineDistance; gl_Position = projectionMatrix * viewMatrix * w; }`,
    // the 2D map's dash: 1.5 m drawn, 1 m left out (ground.ts PLOT_LINES)
    fragmentShader: /* glsl */ `${FOG_GLSL} uniform vec3 uC; varying vec3 vW; varying float vD;
      void main() { if (mod(vD, 2.5) > 1.5) discard; gl_FragColor = vec4(mix(uC, uBg, fogOf(vW)), 1.0); }`,
    depthTest: false, depthWrite: false,
  });
}

/** The triangles of the map's polygons (each a list of rings: the first the outer one, the others holes; decimetres,
 *  x east, y south), flat at y = 0 in scene metres. */
export function polygonTriangles(polys: readonly (readonly (readonly number[])[])[]): Float32Array {
  const out: number[] = [];
  const ring = (r: readonly number[]) => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i + 1 < r.length; i += 2) pts.push(new THREE.Vector2(r[i] / 10, r[i + 1] / 10));
    if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop();
    return pts;
  };
  for (const p of polys) {
    if (!p.length) continue;
    const outer = ring(p[0]);
    if (outer.length < 3) continue;
    const holes = p.slice(1).map(ring).filter((h) => h.length >= 3);
    const all = [outer, ...holes].flat();
    let faces: number[][];
    try { faces = THREE.ShapeUtils.triangulateShape(outer, holes); } catch { continue; }
    for (const f of faces) for (const k of f) out.push(all[k].x, 0, all[k].y);
  }
  return new Float32Array(out);
}

/** The map's layers in 3D, bottom first, with their colours (the 2D map's: ground.ts `groundSteps`). */
const LAYERS: [keyof GroundData, keyof Ground3d][] = [["sb_gehweg", "walk"], ["sb_gruenflaeche", "green"], ["sb_fahrbahn", "street"], ["sb_parkflaeche", "park"], ["sb_radweg", "cycle"], ["sb_gleiskoerper", "rail"]];

/** The ground of one box of the map: a mesh per layer and the dashed plot lines, drawn before everything else in their
 *  order (`renderOrder` below zero), without depth. */
export function groundGroup(d: GroundData, G: Ground3d, S: Shared): THREE.Group {
  const g = new THREE.Group();
  g.name = `ground ${d.x},${d.z}`;
  LAYERS.forEach(([k, c], i) => {
    const list = (d[k] ?? []) as number[][][];
    const pos = polygonTriangles(list);
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.Mesh(geo, flatMaterial(S, G[c] as RGB, i));
    m.renderOrder = -90 + i;
    m.name = `ground:${String(k)}`;
    m.raycast = () => undefined;
    m.frustumCulled = false;
    g.add(m);
  });
  // the plot lines: each edge once (the server's `parE`), dashed as the 2D map
  const seg: number[] = [];
  for (const l of d.parE) for (let i = 0; i + 3 < l.length; i += 2) seg.push(l[i] / 10, 0, l[i + 1] / 10, l[i + 2] / 10, 0, l[i + 3] / 10);
  if (seg.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(seg, 3));
    const ls = new THREE.LineSegments(geo, dashMaterial(S, mixPlot(G)));
    ls.computeLineDistances();
    ls.renderOrder = -60;
    ls.name = "ground:plots";
    ls.raycast = () => undefined;
    ls.frustumCulled = false;
    g.add(ls);
  }
  return g;
}
/** The plot line made solid over the canvas (drawn without blending, so it does not need sorting). */
const mixPlot = (G: Ground3d): RGB => [G.plot[0] * G.plotA + G.bg[0] * (1 - G.plotA), G.plot[1] * G.plotA + G.bg[1] * (1 - G.plotA), G.plot[2] * G.plotA + G.bg[2] * (1 - G.plotA)];

/** The ground beyond the map: one large square in the canvas's colour (clicked, it clears the selection). */
export function basePlane(S: Shared, G: Ground3d): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), flatMaterial(S, G.bg, -1));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = -100;
  m.frustumCulled = false;
  m.name = "";
  return m;
}
/** Set the ground's colours anew (the theme changed): every flat material keeps its layer's name. */
export function recolourGround(g: THREE.Object3D, G: Ground3d): void {
  g.traverse((o) => {
    // only the map's layers (the trees under the same root keep their own colours)
    const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
    if (!m?.uniforms?.uC || !o.name.startsWith("ground:")) return;
    const k = o.name.slice(7);
    const c = k === "plots" ? mixPlot(G) : (LAYERS.find(([l]) => l === k)?.[1] as keyof Ground3d | undefined);
    const rgb = Array.isArray(c) ? c : c ? (G[c] as RGB) : G.bg;
    m.uniforms.uC.value.set(rgb[0], rgb[1], rgb[2]);
  });
}

// ── the trees (IN127: stylized, not modelled) ───────────────────────────────────────────────────────────────────────
// Four ways to draw a tree in 3D (look3d.ts `Tree3d`), all as instances of the form's few base shapes:
// - "line": the shaded crown on a trunk drawn as one thin line in the edge colour (all trunks of an area: one line list);
// - "outline": the crown as a flat matte fill with an outline of constant width (its back faces pushed out by a pixel or
//   so on the screen, drawn in the edge colour over the crown), drawn like the buildings, on the line trunk;
// - "cutout": a flat silhouette of the 2D crown with a thin stem, turned to the eye (seen from above it lies flat on its
//   place, as the 2D crown);
// - "float": the shaded crown with no trunk, floating at its height, over a small soft dark disc on the ground.
const INST = /* glsl */ `
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vT = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vT = instanceColor;
        #endif
        vNear = distance(cameraPosition, (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz) - length(m[0].xyz);`;
/** A tree whose crown's rim comes nearer to the eye than `cut` metres is left out whole, crown, outline and trunk (IN130:
 *  at street level the eye stands under the street trees; a crisp cut, no screen pattern). */
export const TREE_NEAR = { cut: 8 };
const NEAR_CLIP = /* glsl */ `
        if (vNear < ${TREE_NEAR.cut.toFixed(1)}) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);`;
/** The crown: shaded by a fixed sun (`flat` 1: one matte colour, for the drawn crown; between: a lighter shading). */
export function treeMaterial(S: Shared, c: { color: RGB; back: RGB; meet: RGB; flat?: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c.color) }, uCB: { value: v3(c.back) }, uM: { value: v3(c.meet) }, uFlat: { value: c.flat ?? 0 } },
    vertexShader: /* glsl */ `varying vec3 vW; varying vec3 vN; varying float vY; varying vec3 vT; varying float vNear;
      void main() {${INST}
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz; vN = normalize(mat3(m) * normal); vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * w;${NEAR_CLIP}
      }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}
      uniform vec3 uC, uCB, uM, uSun; uniform float uMeet, uBack, uFlat;
      varying vec3 vW; varying vec3 vN; varying float vY; varying vec3 vT; varying float vNear;
      void main() {
        vec3 n = normalize(vN);
        float shade = 0.74 + 0.2 * n.y + 0.14 * max(dot(n, uSun), 0.0);
        shade *= mix(0.86, 1.0, smoothstep(-0.9, 0.6, vY));
        shade = mix(shade, 0.9, uFlat);
        vec3 col = mix(uC, uCB, uBack) * vT * shade;
        col = mix(col, uM, uMeet);
        col = mix(col, uBg, fogOf(vW));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
/** The drawn crown's outline: its back faces pushed out along their normals by `px` pixels on the screen (uRes: the
 *  drawing buffer's size, set every frame), in one colour; gone in the turn's meeting with the plan. */
export function hullMaterial(S: Shared, c: { color: RGB; back: RGB; meet: RGB; px: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c.color) }, uCB: { value: v3(c.back) }, uM: { value: v3(c.meet) }, uPx: { value: c.px }, uRes: { value: new THREE.Vector2(1000, 1000) } },
    vertexShader: /* glsl */ `uniform vec2 uRes; uniform float uPx, uMeet; varying vec3 vW; varying vec3 vT; varying float vNear;
      void main() {${INST}
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz;
        vec3 n = normalize(mat3(m) * normal);
        vec4 c0 = projectionMatrix * viewMatrix * w, c1 = projectionMatrix * viewMatrix * vec4(w.xyz + n * 0.1, 1.0);
        vec2 d = c1.xy / c1.w - c0.xy / c0.w;
        float L = length(d);
        d = L > 1e-7 ? d / L : vec2(0.0);
        c0.xy += d * uPx * (1.0 - uMeet) * 2.0 / uRes * c0.w;
        gl_Position = c0;${NEAR_CLIP}
      }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}
      uniform vec3 uC, uCB, uM; uniform float uMeet, uBack; varying vec3 vW; varying vec3 vT; varying float vNear;
      void main() {
        vec3 col = mix(mix(uC, uCB, uBack), uM, uMeet);
        gl_FragColor = vec4(mix(col, uBg, fogOf(vW)), 1.0);
      }`,
    side: THREE.BackSide,
  });
}
/** The cut-out: the instance's place is the crown's centre and its scale the crown's radius; the crown's vertices
 *  (aTrunk 0, unit radius) are laid in the plane facing the eye, the stem's (aTrunk 1: x its half width in metres, y the
 *  share of the height from the ground to the crown's centre) stand upright, turned to the eye. */
export function cutoutMaterial(S: Shared, c: { color: RGB; back: RGB; meet: RGB }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c.color) }, uCB: { value: v3(c.back) }, uM: { value: v3(c.meet) } },
    vertexShader: /* glsl */ `attribute float aTrunk; varying vec3 vW; varying vec3 vT; varying float vNear;
      void main() {${INST}
        vec3 C = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float r = length(m[0].xyz);
        vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 Up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 w;
        if (aTrunk > 0.5) {
          vec3 Rh = vec3(R.x, 0.0, R.z);
          Rh = length(Rh) > 1e-4 ? normalize(Rh) : vec3(1.0, 0.0, 0.0);
          w = vec3(C.x, 0.0, C.z) + Rh * position.x + vec3(0.0, position.y * C.y, 0.0);
        } else {
          w = C + R * position.x * r + Up * position.y * r;
        }
        vW = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);${NEAR_CLIP}
      }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}
      uniform vec3 uC, uCB, uM; uniform float uMeet, uBack; varying vec3 vW; varying vec3 vT; varying float vNear;
      void main() {
        vec3 col = mix(mix(uC, uCB, uBack) * vT, uM, uMeet);
        gl_FragColor = vec4(mix(col, uBg, fogOf(vW)), 1.0);
      }`,
    side: THREE.DoubleSide,
  });
}
/** The floating canopy's disc on the ground: `color` at alpha `a` in its middle, soft toward its rim; gone in the
 *  meeting with the plan (the 2D map has no discs). */
export function discMaterial(S: Shared, c: { color: RGB; a: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uC: { value: v3(c.color) }, uA: { value: c.a } },
    vertexShader: /* glsl */ `varying vec3 vW; varying float vL; varying vec3 vT; varying float vNear;
      void main() {${INST}
        vec4 w = m * vec4(position, 1.0); vW = w.xyz; vL = length(position.xz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}
      uniform vec3 uC; uniform float uA, uMeet; varying vec3 vW; varying float vL; varying vec3 vT;
      void main() {
        float a = uA * (1.0 - smoothstep(0.45, 1.0, vL)) * (1.0 - uMeet) * (1.0 - fogOf(vW));
        if (a < 0.004) discard;
        gl_FragColor = vec4(uC, a);
      }`,
    transparent: true, depthWrite: false,
  });
}

/** The materials of the trees in one style (made once in the scene, recoloured with the palette). */
export type TreeMats = { crown: THREE.ShaderMaterial; flat: THREE.ShaderMaterial; hull: THREE.ShaderMaterial; trunk: THREE.ShaderMaterial; cut: THREE.ShaderMaterial; disc: THREE.ShaderMaterial };
/** The disc under a floating crown, as a share of its radius; the cut-out's stem half width (m). */
export const TREE3D = { disc: 0.6, stem: 0.09 };

/** The cut-out's base shape `v`: the 2D crown (its circles or its ring) as triangles, and the stem. */
export function cutoutGeometry(form: TreeForm, v: number): THREE.BufferGeometry {
  const pos: number[] = [], tr: number[] = [];
  const tri = (a: number[], b: number[], c: number[], t: number) => { pos.push(a[0], a[1], 0, b[0], b[1], 0, c[0], c[1], 0); tr.push(t, t, t); };
  const s = crown2d(form, v);
  if ("circles" in s)
    for (const [x, y, r] of s.circles)
      for (let k = 0, n = 20; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
        tri([x, -y], [x + Math.cos(a0) * r, -y + Math.sin(a0) * r], [x + Math.cos(a1) * r, -y + Math.sin(a1) * r], 0);
      }
  else
    for (let k = 0; k < s.ring.length; k++) {
      const a = s.ring[k], b = s.ring[(k + 1) % s.ring.length];
      tri([0, 0], [a[0], -a[1]], [b[0], -b[1]], 0);
    }
  const w = TREE3D.stem;
  tri([-w, 0], [w, 0], [w, 1], 1); tri([-w, 0], [w, 1], [-w, 1], 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aTrunk", new THREE.Float32BufferAttribute(tr, 1));
  return g;
}

/** The trunk lines: an edge of the trees (the edge colour and strength, gone on the plan); each line carries its crown's
 *  middle and radius (`aTop`), so a tree cut near the eye loses its trunk too. */
export function trunkMaterial(S: Shared, e: { color: RGB; a: number; backA: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...S, uEdge: { value: v3(e.color) }, uEdgeA: { value: e.a }, uEdgeB: { value: e.backA } },
    vertexShader: /* glsl */ `attribute vec4 aTop; varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        if (distance(cameraPosition, (modelMatrix * vec4(aTop.xyz, 1.0)).xyz) - aTop.w < ${TREE_NEAR.cut.toFixed(1)}) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `${FOG_GLSL}
      uniform vec3 uEdge; uniform float uEdgeA, uEdgeB, uMeet, uBack; varying vec3 vW;
      void main() {
        float a = mix(uEdgeA, uEdgeB, uBack) * (1.0 - uMeet) * (1.0 - fogOf(vW));
        if (a < 0.004) discard;
        gl_FragColor = vec4(uEdge, a);
      }`,
    transparent: true, depthWrite: false,
  });
}

/** One tree in 3D: which mesh (a catalogue form, or a base shape of the plan's form), where its crown's middle stands,
 *  its turn and scale, its crown's foot and radius. */
type Placed = { key: number; x: number; z: number; mid: number; foot: number; r: number; rot: number; sx: number; sy: number; sh: number; tone: number };
function place(t: readonly number[], crown: CrownSet, kind?: number): Placed {
  const q = treePose(t[0], t[1], t[2]);
  if (crown === "catalogue") {
    const k = kind ?? crownKind(t[0], t[1], t[4] ?? 0), r = crownR(t[2]), f = crownFit(k, r, t[3] ?? 0);
    return { key: k, x: t[0] / 10, z: t[1] / 10, mid: f.mid, foot: f.foot, r, rot: q.rot, sx: q.sx, sy: q.sy, sh: f.kH, tone: q.tone };
  }
  const foot = trunkH(q.r);
  return { key: q.v, x: t[0] / 10, z: t[1] / 10, mid: foot + q.r * TREE.squash * 0.85, foot, r: q.r, rot: q.rot, sx: q.sx, sy: q.sy, sh: TREE.squash, tone: q.tone };
}
function meshOf(crown: CrownSet, form: TreeForm, key: number): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  if (crown === "catalogue") {
    const m = crownMesh(key);
    geo.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(m.index, 1));
    geo.computeVertexNormals();
  } else {
    const c = crown3d(form, key);
    geo.setAttribute("position", new THREE.BufferAttribute(c.positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(c.normals, 3));
  }
  return geo;
}

/** The trees of the map's `tr` ([x, y, crown diameter dm, height dm, class], decimetres; the last two may be missing) in
 *  the style `style` with the crowns `crown`: instances (one draw for each mesh and part), the trunks of an area as one
 *  line list. `kinds` (the proof's catalogue) gives each tree its catalogue form. */
export function treeGroup(tr: readonly (readonly number[])[], form: TreeForm, style: Tree3d, M: TreeMats, crown: CrownSet = "catalogue", kinds?: number[]): THREE.Group {
  const g = new THREE.Group();
  g.name = `trees ${crown} ${form} ${style}`;
  const P0 = tr.map((t, i) => place(t, style === "cutout" ? "plan" : crown, kinds?.[i]));
  const keys = [...new Set(P0.map((p) => p.key))].sort((a, b) => a - b);
  const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const quiet = (o: THREE.Object3D, name: string) => { o.name = name; o.raycast = () => undefined; g.add(o); };
  const tone = (im: THREE.InstancedMesh, k: number, t: number) => { const s = 1 + t * 0.07; im.setColorAt(k, col.setRGB(s, s, s, THREE.LinearSRGBColorSpace)); };
  for (const key of keys) {
    const ids = P0.flatMap((p, i) => (p.key === key ? [i] : []));
    if (style === "cutout") {
      const im = new THREE.InstancedMesh(cutoutGeometry(form, key), M.cut, ids.length);
      ids.forEach((i, k) => { const p = P0[i]; im.setMatrixAt(k, Mx.compose(P.set(p.x, p.mid, p.z), Q.identity(), Sc.set(p.r, p.r, p.r))); tone(im, k, p.tone); });
      im.frustumCulled = false;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      quiet(im, "tree:cut");
      continue;
    }
    const geo = meshOf(crown, form, key);
    const im = new THREE.InstancedMesh(geo, style === "outline" ? M.flat : M.crown, ids.length);
    ids.forEach((i, k) => {
      const p = P0[i];
      Q.setFromAxisAngle(Y, -p.rot);
      im.setMatrixAt(k, Mx.compose(P.set(p.x, p.mid, p.z), Q, Sc.set(p.r * p.sx, p.r * p.sh, p.r * p.sy)));
      tone(im, k, p.tone);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    quiet(im, "tree:crown");
    if (style === "outline") {
      const hm = new THREE.InstancedMesh(geo, M.hull, ids.length);
      hm.instanceMatrix = im.instanceMatrix;
      hm.boundingSphere = im.boundingSphere;
      quiet(hm, "tree:hull");
    }
  }
  if ((style === "line" || style === "outline") && tr.length) {
    // one line from the ground into the crown for every tree, with its crown's middle and radius
    const p = new Float32Array(tr.length * 6), top = new Float32Array(tr.length * 8);
    P0.forEach((q, k) => {
      p.set([q.x, 0, q.z, q.x, q.foot + (q.mid - q.foot) * 0.6, q.z], k * 6);
      top.set([q.x, q.mid, q.z, q.r, q.x, q.mid, q.z, q.r], k * 8);
    });
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(p, 3));
    lg.setAttribute("aTop", new THREE.BufferAttribute(top, 4));
    quiet(new THREE.LineSegments(lg, M.trunk), "tree:trunks");
  }
  if (style === "float" && tr.length) {
    const dg = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2).translate(0, 0.04, 0);
    const dm = new THREE.InstancedMesh(dg, M.disc, tr.length);
    P0.forEach((q, k) => { const rr = q.r * TREE3D.disc; dm.setMatrixAt(k, Mx.compose(P.set(q.x, 0, q.z), Q.identity(), Sc.set(rr, 1, rr))); });
    dm.computeBoundingSphere();
    quiet(dm, "tree:disc");
  }
  return g;
}

/** The proof's catalogue: one tree of every form in a row along x from (x, z) (scene metres), `gap` metres apart, the
 *  broad ones 9 m wide, the column 4 m, the cone 6 m, their own heights. */
export function catalogueRow(x: number, z: number, M: TreeMats, gap = 16): THREE.Group {
  const tr = CROWNS.map((f, i) => [Math.round((x + i * gap) * 10), Math.round(z * 10), f.cls === 1 ? 40 : f.cls === 2 ? 60 : 90, 0, f.cls]);
  const g = treeGroup(tr, "lobes", "outline", M, "catalogue", CROWNS.map((_, i) => i));
  g.name = "tree:catalogue";
  return g;
}

/** The palette's colours into the materials (a change of style or theme needs no new geometry). */
export function setTone(m: THREE.ShaderMaterial, t: Partial<Tone>): void {
  const u = m.uniforms;
  if (t.wall) u.uWall.value.set(...t.wall);
  if (t.roof) u.uRoof.value.set(...t.roof);
  if (t.wallBack) u.uWallB.value.set(...t.wallBack);
  if (t.roofBack) u.uRoofB.value.set(...t.roofBack);
  if (t.side !== undefined) u.uSide.value = t.side;
  if (t.ao !== undefined) u.uAo.value = t.ao;
  if (t.hatch && u.uHatch) u.uHatch.value.set(...t.hatch);
}
/** Lighter (k > 0) or darker (k < 0) by a share. */
export const shift = (c: RGB, k: number): RGB => (k >= 0 ? [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k] : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k)]);
/** The tones of the materials of a palette: the city, the building under the pointer, the selection and the building
 *  in use (both in the accent). */
export function tonesOf(p: Palette): { base: Tone; hover: Tone; picking: Tone; picked: Tone; refused: Tone } {
  const base: Tone = { wall: p.wall, roof: p.roof, wallBack: p.wallBack, roofBack: p.roofBack, side: p.side, ao: p.ao, cut: true };
  const hover: Tone = { ...base, wall: shift(p.wall, p.hover), roof: shift(p.roof, p.hover), wallBack: shift(p.wall, p.hover), roofBack: shift(p.roof, p.hover), cut: false };
  const picked: Tone = { wall: p.pickWall, roof: p.pickRoof, wallBack: p.pickWall, roofBack: p.pickRoof, side: 0.2, ao: 0.75, cut: false };
  const picking: Tone = { ...picked, wall: shift(p.pickWall, 0.1), roof: shift(p.pickRoof, 0.1), wallBack: shift(p.pickWall, 0.1), roofBack: shift(p.pickRoof, 0.1) };
  // variant A (2026-12-14): a selection that fails the building checks, a warm grey with its roof hatched
  const refused: Tone = { wall: p.offWall, roof: p.offRoof, wallBack: p.offWall, roofBack: p.offRoof, side: 0.2, ao: 0.75, cut: false, hatch: p.offHatch };
  return { base, hover, picking, picked, refused };
}
