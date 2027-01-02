// The buildings around a place anywhere in a city (H290, R29): the server's `site_area` (apps/studio/server/src/stc_studio/
// site.py) sends each building as its polygons in scene metres (the LoD2 city model, or the cadastre's footprints raised
// by their storeys where no 3D tile covers the place); here they become one mesh each, named by their id like the
// meshes of the site model, so picking, the roof outline and the grid work the same. Loaded with the 3D view only.
import * as THREE from "three";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import type { CityId } from "./sites";

export type AreaBuilding = { id: string; p: [number, number, number][][] };
/** `source` "outside" and `message` (2026-12-15): a place outside the preview map data's area (src/site/mapData.ts). */
export type AreaAnswer = { source: "lod2" | "cadastre" | "outside"; x: number; z: number; r: number; ground: number; hit: string | null; buildings: AreaBuilding[]; licence?: string; message?: string;
  /** the message's code (`site.outside.area`), for the language shown */
  message_code?: Code };

/** The triangles of one building: every polygon triangulated in its own plane (Newell's normal), as a flat array of
 *  positions (x, y, z per corner, three corners per triangle). */
export function buildingTriangles(polys: readonly (readonly (readonly [number, number, number])[])[]): Float32Array {
  const out: number[] = [];
  for (const ring of polys) {
    if (ring.length < 3) continue;
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const n = new THREE.Vector3(nx / len, ny / len, nz / len);
    const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = new THREE.Vector3().crossVectors(n, ref).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    const o = ring[0];
    const flat = ring.map((p) => {
      const d = new THREE.Vector3(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
      return new THREE.Vector2(d.dot(u), d.dot(v));
    });
    const faces = THREE.ShapeUtils.triangulateShape(flat, []);
    for (const f of faces) for (const k of f) out.push(ring[k][0], ring[k][1], ring[k][2]);
  }
  return new Float32Array(out);
}

/** One mesh per building not yet in `have`, named by its id. */
export function areaMeshes(a: AreaAnswer, have: ReadonlySet<string>, material: THREE.Material): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  for (const b of a.buildings) {
    if (have.has(b.id)) continue;
    const pos = buildingTriangles(b.p);
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.name = b.id;
    m.castShadow = true;
    m.receiveShadow = true;
    out.push(m);
  }
  return out;
}

/** Ask the server for the buildings within `r` metres of a point of a city's scene. */
export async function fetchArea(city: CityId, x: number, z: number, r = 220): Promise<AreaAnswer> {
  const res = await fetch(`/api/studio/site_area?x=${x.toFixed(2)}&z=${z.toFixed(2)}&r=${r}&city=${city}`);
  if (!res.ok) throw new Error(`site_area: HTTP ${res.status}`);
  return (await res.json()) as AreaAnswer;
}

/** What an answer says to the visitor (a place outside the preview map data's area), in the language shown: by the
 *  code the server sends beside it, the English as sent where it sends none. Null: nothing to say. */
export const areaMessage = (a: Pick<AreaAnswer, "message" | "message_code">): string | null => (a.message ? said(a.message, a.message_code) : null);
