import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBits, qrMatrix, rsDivisor, rsRemainder } from "../src/qr";

test("Reed-Solomon: the standard's HELLO WORLD 1-M example", () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test("format bits: level M with mask 0 is 101010000010010", () => {
  assert.equal(formatBits(0).toString(2).padStart(15, "0"), "101010000010010");
});

// A small reader for the codes qrMatrix makes (byte mode, level M): it finds the format, removes the mask, reads the
// zigzag, takes the blocks apart, checks every block's error correction and returns the text.
const ECC_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
function read(g: boolean[][]): string {
  const size = g.length, ver = (size - 17) / 4;
  let fb = 0;
  for (let i = 0; i <= 5; i++) fb |= (g[i][8] ? 1 : 0) << i;
  fb |= (g[7][8] ? 1 : 0) << 6; fb |= (g[8][8] ? 1 : 0) << 7; fb |= (g[8][7] ? 1 : 0) << 8;
  for (let i = 9; i < 15; i++) fb |= (g[8][14 - i] ? 1 : 0) << i;
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => formatBits(k) === fb);
  assert.notEqual(mask, undefined, "format bits are valid");
  // the same copy at the other corner
  let fb2 = 0;
  for (let i = 0; i < 8; i++) fb2 |= (g[8][size - 1 - i] ? 1 : 0) << i;
  for (let i = 8; i < 15; i++) fb2 |= (g[size - 15 + i][8] ? 1 : 0) << i;
  assert.equal(fb2, fb, "both format copies agree");
  // function modules, as the standard places them
  const fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const mark = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < size && y < size) fn[y][x] = true; };
  for (let i = 0; i < size; i++) { mark(6, i); mark(i, 6); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, al = [6];
    for (let p = size - 7; al.length < n; p -= step) al.splice(1, 0, p);
    al.forEach((ax, i) => al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(ax + dx, ay + dy);
    }));
  }
  for (let i = 0; i < 9; i++) { mark(8, i); mark(i, 8); }
  for (let i = 0; i < 8; i++) { mark(size - 1 - i, 8); mark(8, size - 1 - i); }
  if (ver >= 7) for (let i = 0; i < 18; i++) { mark(size - 11 + (i % 3), Math.floor(i / 3)); mark(Math.floor(i / 3), size - 11 + (i % 3)); }
  assert.equal(g[size - 8][8], true, "the dark module");
  const MASKS = [
    (x: number, y: number) => (x + y) % 2 === 0, (_x: number, y: number) => y % 2 === 0, (x: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0, (x: number, y: number) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0, (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y][x]) bits.push(g[y][x] !== MASKS[mask as number](x, y) ? 1 : 0);
    }
  }
  const words: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  const nb = BLOCKS_M[ver], ecc = ECC_M[ver], raw = words.length, nShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
  const blocks: number[][] = Array.from({ length: nb }, () => []);
  let k = 0;
  for (let i = 0; i < shortLen + 1; i++) for (let j = 0; j < nb; j++) {
    if (i === shortLen - ecc && j < nShort) continue;
    blocks[j].push(words[k++]);
  }
  const data: number[] = [];
  blocks.forEach((b) => {
    const dLen = b.length - ecc;
    assert.deepEqual(rsRemainder(b.slice(0, dLen), rsDivisor(ecc)), b.slice(dLen), "block error correction");
    data.push(...b.slice(0, dLen));
  });
  const db = data.map((w) => w.toString(2).padStart(8, "0")).join("");
  assert.equal(db.slice(0, 4), "0100", "byte mode");
  const cl = ver < 10 ? 8 : 16, n = parseInt(db.slice(4, 4 + cl), 2), out: number[] = [];
  for (let i = 0; i < n; i++) out.push(parseInt(db.slice(4 + cl + i * 8, 12 + cl + i * 8), 2));
  return new TextDecoder().decode(new Uint8Array(out));
}

test("every code reads back: short, long, umlauts, versions 1 to 10", () => {
  const texts = [
    "A",
    "https://doi.org/10.52842/conf.ecaade.2026.1.261",
    "https://www.uni-weimar.de/en/university/faculties/architecture-and-urbanism/chairs/computer-science-in-architecture-and-urbanism/research/spatial-timber/",
    "Bauhaus-Universität Weimar, Lübeck",
    "x".repeat(213),
  ];
  for (const t of texts) {
    const g = qrMatrix(t);
    assert.equal(read(g), t);
  }
  assert.equal(qrMatrix("A").length, 21);
  assert.equal(qrMatrix("x".repeat(213)).length, 57);
  assert.throws(() => qrMatrix("x".repeat(214)));
});
