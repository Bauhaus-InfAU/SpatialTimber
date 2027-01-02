// The whole city around the 3D view (H354; IN119, IN123): the server's cells of the LoD2 city model (site_stream.py:
// 250 m cells of Berlin's 925 tiles, built once into the cache) are loaded around the point the view looks at, and dropped
// when it has moved far away. The fog of the 3D style (look3d.ts FOG: clear to 320 m, gone at 620 m from that point)
// decides the radii: the cells that meet the disc of `show` metres are drawn, in full LoD2 (level 0) where they come
// within `full` metres, as footprints raised to their mean roof height (level 1) in the ring where the fog thins them;
// nothing beyond. Per cell: one mesh in the city's material (site/ground3d.ts cityMaterial: style, step back, cut-away,
// fog and the meeting with the plan all work as on the site's own buildings) and its edges as two line lists (eaves and
// inner edges, ground3d.ts edgeMaterial). A building also drawn as a mesh of its own (the site model, the buildings of
// `site_area` around a picked or searched place) is blanked in its cell; a click on a cell's building names it
// (`pick`), so the scene can load its area and select it.
// Every city has its own tiles in its own coordinates: the origin of its scene (site/sites.ts) is given to what turns
// metres of the scene into tiles, and each request names the city.
// The pure parts (which cells, the binary format, the ranges) are tested in tests/stream.test.ts.
import * as THREE from "three";
import { FOG } from "./look3d";
import { slenderIds } from "./slender";
import type { City, CityId, Origin } from "./sites";

export const STREAM = {
  cell: 250, per: 4,
  /** the cells that meet this disc around the point looked at are shown (the fog's far edge and a margin) */
  show: FOG.far + 30,
  /** level 0 (LoD2) for the cells within this distance, level 1 beyond */
  full: FOG.near + 10,
  /** a cell farther than this is dropped (between `show` and `drop` it is kept, hidden, for a quick way back) */
  drop: 950,
  /** cells per request, requests at once */
  batch: 16, inflight: 2,
  /** the plan is made again when the point looked at has moved this far */
  moveM: 15,
} as const;

export type Level = 0 | 1;
export type Want = { key: string; cell: string; te: number; tn: number; c: number; level: Level; d: number };

/** The cell of a point of the scene whose origin is `o`: tile (km of the city's UTM zone) and its number c = j * 4 + i (i east, j north). */
export function cellOf(o: Origin, x: number, z: number): { te: number; tn: number; c: number } {
  const e = o.e0 + x, n = o.n0 - z;
  const gi = Math.floor(e / STREAM.cell), gj = Math.floor(n / STREAM.cell);
  const te = Math.floor(gi / STREAM.per), tn = Math.floor(gj / STREAM.per);
  return { te, tn, c: (gj - tn * STREAM.per) * STREAM.per + (gi - te * STREAM.per) };
}

/** The cells to show around the scene point (x, z), nearest first: those that meet the disc of `show` metres and lie
 *  in a tile of the city model (`tiles`: "te_tn"), level 0 where they come within `full` metres. */
export function cellsAround(at: Origin, x: number, z: number, tiles: ReadonlySet<string>, o: { show: number; full: number } = STREAM): Want[] {
  const e = at.e0 + x, n = at.n0 - z, C = STREAM.cell, P = STREAM.per;
  const out: Want[] = [];
  for (let gi = Math.floor((e - o.show) / C); gi <= Math.floor((e + o.show) / C); gi++) {
    for (let gj = Math.floor((n - o.show) / C); gj <= Math.floor((n + o.show) / C); gj++) {
      const dx = Math.max(gi * C - e, 0, e - (gi + 1) * C), dy = Math.max(gj * C - n, 0, n - (gj + 1) * C);
      const d = Math.hypot(dx, dy);
      if (d > o.show) continue;
      const te = Math.floor(gi / P), tn = Math.floor(gj / P);
      if (!tiles.has(`${te}_${tn}`)) continue;
      const c = (gj - tn * P) * P + (gi - te * P);
      const level: Level = d <= o.full ? 0 : 1;
      out.push({ key: `${te}_${tn}_${c}_${level}`, cell: `${te}_${tn}_${c}`, te, tn, c, level, d });
    }
  }
  return out.sort((a, b) => a.d - b.d || (a.key < b.key ? -1 : 1));
}

/** The ground's boxes (the 2D map's layers and trees, `site_ground_cached`) on a 1 km grid of the city's UTM zone that meet the
 *  disc of `show` metres around the scene point: their centres in scene metres, nearest first. */
export function groundBoxesAround(o: Origin, x: number, z: number, show: number = STREAM.show): { key: string; x: number; z: number; d: number }[] {
  const e = o.e0 + x, n = o.n0 - z, out: { key: string; x: number; z: number; d: number }[] = [];
  for (let ge = Math.floor((e - show) / 1000); ge <= Math.floor((e + show) / 1000); ge++) {
    for (let gn = Math.floor((n - show) / 1000); gn <= Math.floor((n + show) / 1000); gn++) {
      const d = Math.hypot(Math.max(ge * 1000 - e, 0, e - (ge + 1) * 1000), Math.max(gn * 1000 - n, 0, n - (gn + 1) * 1000));
      if (d > show) continue;
      out.push({ key: `s:${ge}_${gn}`, x: (ge + 0.5) * 1000 - o.e0, z: -((gn + 0.5) * 1000 - o.n0), d });
    }
  }
  return out.sort((a, b) => a.d - b.d);
}

/** How far a cell ("te_tn_c") lies from a scene point (0 inside it). */
export function cellDistance(o: Origin, cell: string, x: number, z: number): number {
  const [te, tn, c] = cell.split("_").map(Number);
  const C = STREAM.cell, P = STREAM.per;
  const e0 = te * 1000 + (c % P) * C, n0 = tn * 1000 + Math.floor(c / P) * C;
  const e = o.e0 + x, n = o.n0 - z;
  return Math.hypot(Math.max(e0 - e, 0, e - (e0 + C)), Math.max(n0 - n, 0, n - (n0 + C)));
}

// ── the binary format (site_stream.py) ────────────────────────────────────────────────────────────────────────────
export type CellData = {
  level: Level; ox: number; oz: number; q: number; nB: number;
  positions: Int16Array; index: Uint16Array | Uint32Array; eave: Uint16Array | Uint32Array; inner: Uint16Array | Uint32Array;
  /** per building: centre x, centre z, top y, foot Z */
  centres: Float32Array;
  /** per building: first triangle, triangles, first eave, eaves, first inner, inners */
  ranges: Uint32Array;
  ids: string[];
  bytes: number;
};
const pad4 = (n: number) => n + ((4 - (n % 4)) % 4);

/** One cell's bytes (at `off`, `len` long, in `buf`) read into views (no copy). */
export function parseCell(buf: ArrayBuffer, off: number, len: number): CellData {
  const dv = new DataView(buf, off, len);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "BZC1") throw new Error(`not a cell: ${magic}`);
  const level = dv.getUint8(4) as Level, wide = dv.getUint8(5) === 1;
  const ox = dv.getFloat32(8, true), oz = dv.getFloat32(12, true), q = dv.getFloat32(16, true);
  const [nB, nV, nT, nE, nI, nId] = [20, 24, 28, 32, 36, 40].map((k) => dv.getUint32(k, true));
  let o = off + 48;
  const positions = new Int16Array(buf, o, nV * 3); o += pad4(nV * 6);
  const ix = (count: number) => {
    const a = wide ? new Uint32Array(buf, o, count) : new Uint16Array(buf, o, count);
    o += pad4(count * (wide ? 4 : 2));
    return a;
  };
  const index = ix(nT * 3), eave = ix(nE * 2), inner = ix(nI * 2);
  const centres = new Float32Array(buf, o, nB * 4); o += nB * 16;
  const ranges = new Uint32Array(buf, o, nB * 6); o += nB * 24;
  const ids = nId ? new TextDecoder().decode(new Uint8Array(buf, o, nId)).split("\n") : [];
  return { level, ox, oz, q, nB, positions, index, eave, inner, centres, ranges, ids, bytes: len };
}

/** The needles among a cell's buildings (slender.ts): left out of the view. */
export function needlesOf(d: CellData): Set<string> {
  return slenderIds(Array.from({ length: d.nB }, (_, b) => {
    const s = d.ranges[b * 6] * 3, n = d.ranges[b * 6 + 1] * 3, tri = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) tri[k * 3 + c] = d.positions[d.index[s + k] * 3 + c] * d.q;
    return { id: d.ids[b], tri };
  }));
}

export type BatchItem = { status: 0 | 1 | 2; off: number; len: number };
/** The batch answer of `site_cells`: per key its status (0 ready, 1 being built, 2 no tile there) and its bytes. */
export function parseBatch(buf: ArrayBuffer): BatchItem[] {
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "BZB1") throw new Error("not a batch of cells");
  const n = dv.getUint32(4, true);
  let o = 8 + n * 8;
  const out: BatchItem[] = [];
  for (let k = 0; k < n; k++) {
    const status = dv.getUint32(8 + k * 8, true) as 0 | 1 | 2, len = dv.getUint32(12 + k * 8, true);
    out.push({ status, off: o, len });
    o += pad4(len);
  }
  return out;
}

/** The building a triangle belongs to (the buildings' triangle ranges are in order), -1 for none. */
export function buildingOfTriangle(ranges: Uint32Array, nB: number, tri: number): number {
  let lo = 0, hi = nB - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1, s = ranges[m * 6], c = ranges[m * 6 + 1];
    if (tri < s) hi = m - 1;
    else if (tri >= s + c) lo = m + 1;
    else return m;
  }
  return -1;
}

/** Blank (or bring back) the triangles and lines of the buildings in `hide`: their indices set to 0 (a triangle or line
 *  of one point draws nothing), or copied back from the cell's own. Returns whether anything changed. */
export function blank(d: CellData, index: Uint16Array | Uint32Array, eave: Uint16Array | Uint32Array, inner: Uint16Array | Uint32Array, hide: ReadonlySet<string>, was: Set<string>): boolean {
  let changed = false;
  for (let b = 0; b < d.nB; b++) {
    const id = d.ids[b], h = hide.has(id);
    if (h === was.has(id)) continue;
    changed = true;
    const r = d.ranges.subarray(b * 6, b * 6 + 6);
    const set = (to: Uint16Array | Uint32Array, from: Uint16Array | Uint32Array, s: number, n: number) => (h ? to.fill(0, s, s + n) : to.set(from.subarray(s, s + n), s));
    set(index, d.index, r[0] * 3, r[1] * 3);
    set(eave, d.eave, r[2] * 2, r[3] * 2);
    set(inner, d.inner, r[4] * 2, r[5] * 2);
    if (h) was.add(id); else was.delete(id);
  }
  return changed;
}

// ── the cells in the scene ────────────────────────────────────────────────────────────────────────────────────────
type CellObj = { data: CellData; group: THREE.Group; mesh: THREE.Mesh; index: Uint16Array | Uint32Array; eave: Uint16Array | Uint32Array; inner: Uint16Array | Uint32Array; hidden: Set<string>; needles: ReadonlySet<string>; lines: THREE.LineSegments[] } | "empty";
type Entry = { cell: string; objs: Partial<Record<Level, CellObj>>; shown: Level | null };
export type StreamStats = { cells: number; shown: number; triangles: number; buildings: number; queued: number; inflight: number; pending: number; bytes: number; settled: boolean; requests: number; lastMs: number; at: [number, number] | null };

const noRaycast = () => undefined;
let ONES = new Uint8Array(0), ZEROS = new Uint8Array(0);
const constant = (n: number, one: boolean) => {
  if (ONES.length < n) { ONES = new Uint8Array(Math.max(n, ONES.length * 2)).fill(1); ZEROS = new Uint8Array(ONES.length); }
  return new THREE.BufferAttribute((one ? ONES : ZEROS).subarray(0, n), 1);
};

type StreamIndex = { tiles: [number, number, number][] };
const indexes = new Map<string, Promise<StreamIndex>>();
/** H370: the index of a streamed city, asked once per page and city (also by the prefetch while the page is idle, SiteLayer's
 *  `prefetch3d`), so a new 3D scene asks for its first cells at once; an answer without tiles is asked again next time. */
export function streamIndex(city: CityId, base = "/api/studio/"): Promise<StreamIndex> {
  const key = `${base} ${city}`;
  let p = indexes.get(key);
  if (!p) {
    p = fetch(`${base}site_stream_index?city=${city}`).then((r) => (r.ok ? r.json() : { tiles: [] }), () => ({ tiles: [] })) as Promise<StreamIndex>;
    indexes.set(key, p);
    void p.then((ix) => { if (!ix.tiles?.length) indexes.delete(key); });
  }
  return p;
}

export class CityStream {
  readonly root = new THREE.Group();
  private tiles = new Set<string>();
  private entries = new Map<string, Entry>();
  private queue: Want[] = [];
  private asked = new Set<string>();       // keys queued or in flight
  private retry = new Map<string, number>(); // keys being built on the server: when to ask again
  private inflight = 0;
  private hide: ReadonlySet<string> = new Set();
  private at: { x: number; z: number } | null = null;
  private want = new Map<string, Want>();
  private bytes = 0;
  private requests = 0;
  private lastMs = 0;
  private ready: Promise<void>;
  constructor(private mats: { city: THREE.Material; edge: THREE.Material }, private changed: () => void, private city: City, private base = "/api/studio/") {
    this.root.name = "city stream";      // not-text: the name of a scene object, never shown
    this.ready = streamIndex(city.id, base).then((ix) => {
      this.tiles = new Set((ix.tiles ?? []).map(([e, n]) => `${e}_${n}`));
      if (this.at) this.plan(this.at.x, this.at.z);
    }, () => undefined);
  }

  /** The point the view looks at (called every frame; plans again after `moveM` metres). */
  update(x: number, z: number): void {
    if (this.at && Math.hypot(this.at.x - x, this.at.z - z) < STREAM.moveM) { this.pump(); return; }
    this.at = { x, z };
    this.plan(x, z);
  }

  private plan(x: number, z: number): void {
    if (!this.tiles.size) return;
    const wants = cellsAround(this.city.origin, x, z, this.tiles);
    this.want = new Map(wants.map((w) => [w.cell, w]));
    // show what is there, ask for what is not (nearest first)
    this.queue = [];
    for (const w of wants) {
      const e = this.entries.get(w.cell) ?? { cell: w.cell, objs: {}, shown: null };
      this.entries.set(w.cell, e);
      const have = e.objs[w.level];
      if (have) this.show(e, w.level);
      else {
        // the other level stands in until this one comes
        const other = e.objs[(1 - w.level) as Level];
        if (other && e.shown === null) this.show(e, (1 - w.level) as Level);
        if (!this.asked.has(w.key)) this.queue.push(w);
      }
    }
    // hide the cells no longer wanted, drop those far away
    for (const [k, e] of this.entries) {
      if (this.want.has(k)) continue;
      if (cellDistance(this.city.origin, k, x, z) > STREAM.drop) this.dispose(k, e);
      else if (e.shown !== null) this.show(e, null);
    }
    this.pump();
    this.changed();
  }

  private show(e: Entry, level: Level | null): void {
    for (const lv of [0, 1] as Level[]) {
      const o = e.objs[lv];
      if (o && o !== "empty") o.group.visible = lv === level;
    }
    e.shown = level;
  }

  private dispose(k: string, e: Entry): void {
    for (const lv of [0, 1] as Level[]) {
      const o = e.objs[lv];
      if (!o || o === "empty") continue;
      this.root.remove(o.group);
      o.mesh.geometry.dispose();
      o.lines.forEach((l) => l.geometry.dispose());
      this.bytes -= o.data.bytes;
    }
    this.entries.delete(k);
  }

  private pump(): void {
    const now = performance.now();
    for (const [key, t] of this.retry) {
      if (t > now) continue;
      this.retry.delete(key);
      this.asked.delete(key);
      const w = [...this.want.values()].find((x) => x.key === key);
      if (w) this.queue.push(w);
    }
    while (this.inflight < STREAM.inflight && this.queue.length) {
      const batch = this.queue.splice(0, STREAM.batch).filter((w) => this.want.get(w.cell)?.key === w.key);
      if (!batch.length) continue;
      batch.forEach((w) => this.asked.add(w.key));
      this.inflight++;
      this.requests++;
      const t0 = performance.now();
      void fetch(`${this.base}site_cells?k=${batch.map((w) => w.key).join(",")}&city=${this.city.id}`)
        .then((r) => { if (!r.ok) throw new Error(`site_cells: HTTP ${r.status}`); return r.arrayBuffer(); })
        .then((buf) => {
          const items = parseBatch(buf);
          items.forEach((it, i) => this.take(batch[i], buf, it));
          this.lastMs = performance.now() - t0;
        })
        .catch(() => { batch.forEach((w) => this.retry.set(w.key, performance.now() + 3000)); this.later(3000); })
        .finally(() => { this.inflight--; this.pump(); this.changed(); });
    }
  }

  /** Ask again later (the page draws on demand: no frame comes by itself). */
  private timer = 0;
  private later(ms: number): void {
    if (this.timer) return;
    this.timer = window.setTimeout(() => { this.timer = 0; this.pump(); this.changed(); }, ms + 20);
  }

  private take(w: Want, buf: ArrayBuffer, it: BatchItem): void {
    if (it.status === 1) { this.retry.set(w.key, performance.now() + 1500); this.later(1500); return; }
    this.asked.delete(w.key);
    const e = this.entries.get(w.cell);
    if (!e) return;   // dropped meanwhile
    if (it.status === 2 || it.len === 0) { e.objs[w.level] = "empty"; this.settle(e); return; }
    const d = parseCell(buf, it.off, it.len);
    const index = d.index.slice(), eave = d.eave.slice(), inner = d.inner.slice();
    const g = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(d.positions, 3);
    g.setAttribute("position", pos);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mats.city);
    mesh.name = `cell:${w.key}`;
    mesh.raycast = noRaycast;
    mesh.userData.cell = d;
    const group = new THREE.Group();
    group.position.set(d.ox, 0, d.oz);
    group.scale.setScalar(d.q);
    group.name = `cell ${w.key}`;
    group.add(mesh);
    const lines: THREE.LineSegments[] = [];
    for (const [ix, kind] of [[eave, true], [inner, false]] as const) {
      if (!ix.length) continue;
      const lg = new THREE.BufferGeometry();
      lg.setAttribute("position", pos);
      lg.setAttribute("kind", constant(d.positions.length / 3, kind));
      lg.setIndex(new THREE.BufferAttribute(ix, 1));
      lg.boundingSphere = g.boundingSphere;
      const ls = new THREE.LineSegments(lg, this.mats.edge);
      ls.raycast = noRaycast;
      ls.renderOrder = 2;
      group.add(ls);
      lines.push(ls);
    }
    const o = { data: d, group, mesh, index, eave, inner, hidden: new Set<string>(), needles: needlesOf(d), lines };
    blank(d, index, eave, inner, this.hideIn(o.needles), o.hidden);
    group.visible = false;
    this.root.add(group);
    e.objs[w.level] = o;
    this.bytes += d.bytes;
    this.settle(e);
  }

  /** The level wanted is there: show it (the other one, if it stood in, goes). */
  private settle(e: Entry): void {
    const w = this.want.get(e.cell);
    if (!w) return;
    if (e.objs[w.level]) this.show(e, e.objs[w.level] === "empty" ? null : w.level);
  }

  /** What a cell does not draw: the buildings drawn as meshes of their own, and its needles. */
  private hideIn(needles: ReadonlySet<string>): ReadonlySet<string> { return needles.size ? new Set([...this.hide, ...needles]) : this.hide; }

  /** The buildings drawn as meshes of their own: blanked in their cells. */
  setHidden(ids: ReadonlySet<string>): void {
    this.hide = ids;
    let any = false;
    for (const e of this.entries.values()) {
      for (const lv of [0, 1] as Level[]) {
        const o = e.objs[lv];
        if (!o || o === "empty") continue;
        if (blank(o.data, o.index, o.eave, o.inner, this.hideIn(o.needles), o.hidden)) {
          (o.mesh.geometry.index as THREE.BufferAttribute).needsUpdate = true;
          o.lines.forEach((l) => ((l.geometry.index as THREE.BufferAttribute).needsUpdate = true));
          any = true;
        }
      }
    }
    if (any) this.changed();
  }

  /** The building of the cells under a ray (the nearest), with the point hit. */
  pick(ray: THREE.Ray): { id: string; point: THREE.Vector3; distance: number } | null {
    const rc = new THREE.Raycaster(ray.origin, ray.direction, 0, 5000);
    const hits: THREE.Intersection[] = [];
    this.root.updateMatrixWorld(true);
    for (const e of this.entries.values()) {
      if (e.shown === null) continue;
      const o = e.objs[e.shown];
      if (!o || o === "empty") continue;
      THREE.Mesh.prototype.raycast.call(o.mesh, rc, hits);
    }
    hits.sort((a, b) => a.distance - b.distance);
    for (const h of hits) {
      const d = (h.object as THREE.Mesh).userData.cell as CellData;
      const b = h.faceIndex === undefined || h.faceIndex === null ? -1 : buildingOfTriangle(d.ranges, d.nB, h.faceIndex);
      if (b >= 0) return { id: d.ids[b], point: h.point.clone(), distance: h.distance };
    }
    return null;
  }

  stats(): StreamStats {
    let shown = 0, triangles = 0, buildings = 0, pending = 0;
    for (const e of this.entries.values()) {
      if (e.shown === null) continue;
      const o = e.objs[e.shown];
      if (!o || o === "empty") continue;
      shown++;
      triangles += o.data.index.length / 3;
      buildings += o.data.nB - o.hidden.size;
    }
    for (const w of this.want.values()) if (!this.entries.get(w.cell)?.objs[w.level]) pending++;
    return { cells: this.entries.size, shown, triangles, buildings, queued: this.queue.length, inflight: this.inflight, pending, bytes: this.bytes, settled: pending === 0 && this.tiles.size > 0, requests: this.requests, lastMs: this.lastMs, at: this.at ? [this.at.x, this.at.z] : null };
  }

  whenReady(): Promise<void> { return this.ready; }

  disposeAll(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    for (const [k, e] of [...this.entries]) this.dispose(k, e);
    // nothing of a scene that is gone is asked for again, and an answer under way finds no cell to fill
    this.at = null;
    this.queue = [];
    this.want.clear();
    this.asked.clear();
    this.retry.clear();
  }
}
