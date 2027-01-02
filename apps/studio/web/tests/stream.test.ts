// The streamed city of the 3D view (H354; IN119, IN123; src/site/stream.ts): which cells load around the point looked at
// and at which level, nothing beyond the fog, the 1 km ground boxes, and the server's binary format read back from a
// batch the server wrote (tests/fixtures/stream_batch.bin: tests/unit/test_site_stream.py's small tile, built by
// site_stream.py and served by `cells` for the keys 393_5826_0_0, _5_0, _5_1, _1_0 and 398_5826_0_0).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as ST from "../src/site/stream";
import { STREAM, blank, buildingOfTriangle, parseBatch, parseCell } from "../src/site/stream";
import { CITIES } from "../src/site/sites";
import { FOG } from "../src/site/look3d";

// the origin of the scene is given to each (site/sites.ts): here Berlin's, as the fixture was built; two cities side by
// side: tests/cities.test.ts
const B = CITIES.berlin.origin, E0 = B.e0, N0 = B.n0;
const cellOf = (x: number, z: number) => ST.cellOf(B, x, z);
const cellsAround = (x: number, z: number, tiles: ReadonlySet<string>) => ST.cellsAround(B, x, z, tiles);
const groundBoxesAround = (x: number, z: number) => ST.groundBoxesAround(B, x, z);
const cellDistance = (cell: string, x: number, z: number) => ST.cellDistance(B, cell, x, z);

const at = (e: number, n: number) => ({ x: e - E0, z: -(n - N0) });
const all = (from: [number, number], to: [number, number]) => {
  const s = new Set<string>();
  for (let e = from[0]; e <= to[0]; e++) for (let n = from[1]; n <= to[1]; n++) s.add(`${e}_${n}`);
  return s;
};

test("the radii follow the fog: shown to its far edge and a margin, LoD2 where it is clear, dropped well beyond", () => {
  assert.equal(STREAM.show, FOG.far + 30);
  assert.equal(STREAM.full, FOG.near + 10);
  assert.ok(STREAM.drop > STREAM.show + STREAM.cell);
  assert.equal(STREAM.cell * STREAM.per, 1000);
});

test("a scene point's cell: the tile in km of EPSG:25833 and c = j * 4 + i (i east, j north)", () => {
  const p = at(392_510, 5_825_990);
  assert.deepEqual(cellOf(p.x, p.z), { te: 392, tn: 5825, c: 3 * 4 + 2 });
  assert.deepEqual(cellOf(0, 0), { te: 392, tn: 5825, c: 3 * 4 + 3 });   // the scene's origin: E 392795.95, N 5825964.65
  const q = at(393_000.01, 5_825_000.0);
  assert.deepEqual(cellOf(q.x, q.z), { te: 393, tn: 5825, c: 0 });
});

test("the cells around a point: within the shown disc, level 0 near, level 1 in the ring, nearest first, none outside the city", () => {
  const tiles = all([380, 5815], [400, 5835]);
  const p = at(392_625, 5_825_625);          // the middle of a cell
  const w = cellsAround(p.x, p.z, tiles);
  assert.equal(w[0].d, 0);
  assert.deepEqual([w[0].te, w[0].tn, w[0].c, w[0].level], [392, 5825, 2 * 4 + 2, 0]);
  for (let i = 1; i < w.length; i++) assert.ok(w[i].d >= w[i - 1].d);
  assert.ok(w.every((x) => x.d <= STREAM.show));
  assert.ok(w.every((x) => (x.d <= STREAM.full) === (x.level === 0)));
  assert.equal(new Set(w.map((x) => x.cell)).size, w.length);
  // the disc of 650 m from a cell's middle: the cells whose nearest point is within it (computed by hand: 7 x 7 less
  // the 4 corners, whose nearest point is sqrt(2) * 625 = 884 m away, and the 8 next to them, sqrt(625^2 + 375^2) = 729 m)
  assert.equal(w.length, 49 - 4 - 8);
  assert.equal(w.filter((x) => x.level === 0).length, 9);   // the 3 x 3 around it (125 m and 177 m to their edges)
  // where the city model has no tile nothing is asked for
  const half = all([392, 5825], [392, 5825]);
  assert.ok(cellsAround(p.x, p.z, half).every((x) => x.te === 392 && x.tn === 5825));
  assert.equal(cellsAround(p.x, p.z, new Set()).length, 0);
  // a point far outside: nothing
  const far = at(300_000, 5_700_000);
  assert.equal(cellsAround(far.x, far.z, tiles).length, 0);
});

test("a cell's distance from a point: 0 inside, to its nearest edge or corner outside", () => {
  const p = at(392_625, 5_825_625);
  assert.equal(cellDistance("392_5825_10", p.x, p.z), 0);
  assert.ok(Math.abs(cellDistance("392_5825_11", p.x, p.z) - 125) < 1e-6);
  assert.ok(Math.abs(cellDistance("392_5825_15", p.x, p.z) - Math.hypot(125, 125)) < 1e-6);
});

test("the ground's 1 km boxes around a point: those that meet the shown disc, centred on the km grid", () => {
  const p = at(392_500, 5_825_500);          // a tile's middle: the disc of 650 m reaches the 4 tiles beside, not the corners
  const b = groundBoxesAround(p.x, p.z);
  assert.equal(b.length, 5);
  assert.equal(b[0].key, "s:392_5825");
  const c = at(392_500, 5_825_500);
  assert.ok(Math.abs(b[0].x - c.x) < 1e-6 && Math.abs(b[0].z - c.z) < 1e-6);
  const corner = at(393_000, 5_826_000);     // a corner: the 4 tiles around it (the next ones are 1 km away)
  assert.equal(groundBoxesAround(corner.x, corner.z).length, 4);
});

const fixture = () => {
  const b = readFileSync(new URL("./fixtures/stream_batch.bin", import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

test("the server's batch read back: statuses, the cells' buildings, their foot, their ranges", () => {
  const buf = fixture();
  const items = parseBatch(buf);
  assert.deepEqual(items.map((i) => i.status), [0, 0, 0, 0, 2]);
  assert.equal(items[3].len, 0);              // an empty cell
  const b1 = parseCell(buf, items[0].off, items[0].len);
  assert.deepEqual(b1.ids, ["B1"]);
  assert.equal(b1.level, 0);
  assert.equal(b1.index.length / 3, 10);      // 4 walls and the roof
  assert.equal(b1.eave.length / 2, 8);
  assert.equal(b1.inner.length / 2, 4);
  assert.deepEqual([...b1.ranges], [0, 10, 0, 8, 0, 4]);
  const ys = [...b1.positions].filter((_, k) => k % 3 === 1).map((v) => v * b1.q);
  assert.ok(Math.abs(Math.min(...ys)) < 0.01 && Math.abs(Math.max(...ys) - 18) < 0.01);
  assert.ok(Math.abs(b1.centres[3] - 40) < 1e-4);   // the foot above sea level
  // the cell's origin is its centre: B1 lies at 100 to 110 m east of the tile's corner, in cell 0 (0 to 250 m)
  const xs = [...b1.positions].filter((_, k) => k % 3 === 0).map((v) => v * b1.q + b1.ox);
  assert.ok(Math.abs(Math.min(...xs) - (393_100 - E0)) < 0.01);
  assert.ok(Math.abs(b1.ox - (393_125 - E0)) < 0.01);
  const h1 = parseCell(buf, items[1].off, items[1].len), h1b = parseCell(buf, items[2].off, items[2].len);
  assert.deepEqual([h1.ids, h1.level, h1b.ids, h1b.level], [["H1"], 0, ["H1"], 1]);
  assert.equal(h1b.inner.length, 0);
});

test("a triangle's building, and a building blanked in its cell and brought back", () => {
  const ranges = new Uint32Array([0, 10, 0, 8, 0, 4, 10, 6, 8, 3, 4, 0, 16, 2, 11, 1, 4, 1]);
  assert.deepEqual([0, 9, 10, 15, 16, 17, 18].map((t) => buildingOfTriangle(ranges, 3, t)), [0, 0, 1, 1, 2, 2, -1]);
  const buf = fixture();
  const it = parseBatch(buf)[0];
  const d = parseCell(buf, it.off, it.len);
  const index = d.index.slice(), eave = d.eave.slice(), inner = d.inner.slice(), was = new Set<string>();
  assert.equal(blank(d, index, eave, inner, new Set(["B1"]), was), true);
  assert.ok(index.every((v) => v === 0) && eave.every((v) => v === 0) && inner.every((v) => v === 0));
  assert.equal(blank(d, index, eave, inner, new Set(["B1"]), was), false);    // nothing new
  assert.equal(blank(d, index, eave, inner, new Set(), was), true);
  assert.deepEqual([...index], [...d.index]);
  assert.deepEqual([...eave], [...d.eave]);
  assert.equal(was.size, 0);
});
