// The furniture modelled in parts (src/site/extension3d/furniture3d.ts, level3.furniture.style "modelled"): each piece
// of the furniture program's plan symbol in its parts, on the furniture of one 3-room apartment of the demo project
// (tests/fixtures/furniture/apartment.json): the part counts, the heights, the back sides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bbox, fillet, kindOf, modelPiece, nearestWallSide, sideToward, wcShell } from "../src/site/extension3d/furniture3d";
import type { Box, Part, Piece } from "../src/site/extension3d/furniture3d";
import type { XY } from "../src/design/model";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "furniture", "apartment.json"), "utf8")) as {
  rooms: { name: string; type: string; rings: XY[][] }[];
  furniture: (Piece & { room: string; name: string })[];
};
const piece = (name: string, room: string) => fx.furniture.find((p) => p.name === name && p.room === room)!;
/** the room the piece stands in: the one holding its centre, as detail.ts finds it */
const roomBox = (pc: Piece): Box => {
  const b = bbox(pc.lines.filter((l) => l.closed).flatMap((l) => l.points)), c: XY = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  return fx.rooms.map((r) => bbox(r.rings[0])).find((r) => c[0] >= r[0] && c[0] <= r[2] && c[1] >= r[1] && c[1] <= r[3])!;
};
const parts = (name: string, room: string) => modelPiece(piece(name, room), roomBox(piece(name, room)));
const of = (P: Part[], role: string) => P.filter((p) => p.role === role);
const bb = (p: Part) => bbox(p.ring);
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;

test("the piece's kind from the library's name", () => {
  assert.deepEqual(["Sofa", "Dining", "Bed", "Wardrobe", "Kitchen", "Bathtube160", "Toilet", "Sinc112", "Lamp"].map(kindOf), ["sofa", "dining", "bed", "wardrobe", "kitchen", "bath", "toilet", "basin", "other"]);
  assert.equal(sideToward([0, 0, 2, 1], [1, 5]), "y1");
  assert.equal(nearestWallSide([1, 0.1, 2, 1], [0, 0, 5, 5]), "y0");
});

test("the sofa and the armchair: seat, back and two arms, the backs away from the coffee table; the table a top on four legs", () => {
  const P = parts("Sofa", "Living room");
  assert.equal(P.length, 4 + 4 + 5);
  const seats = of(P, "seat"), backs = of(P, "back");
  assert.equal(seats.length, 2);
  assert.ok(seats.every((s) => s.y0 === 0 && s.y1 === 0.4) && backs.every((b) => b.y0 === 0.4 && b.y1 === 0.8));
  assert.ok(of(P, "arm").length === 4 && of(P, "arm").every((a) => a.y1 === 0.62));
  // the sofa (y 9.125 to 9.925) faces the table below it: its back along y1; the armchair (x 31.45 to 32.25) faces the
  // table to its right: its back along x0
  const sofa = seats.find((s) => bb(s)[2] - bb(s)[0] > 1.5)!, chair = seats.find((s) => s !== sofa)!;
  const sofaBack = backs.find((b) => bb(b)[2] - bb(b)[0] > 1.5)!, chairBack = backs.find((b) => b !== sofaBack)!;
  assert.ok(near(bb(sofaBack)[3], bb(sofa)[3]) && near(bb(sofaBack)[3] - bb(sofaBack)[1], 0.2), "the sofa's back on the far side");
  assert.ok(near(bb(chairBack)[0], bb(chair)[0]) && near(bb(chairBack)[2] - bb(chairBack)[0], 0.2), "the armchair's back on the far side");
  assert.equal(sofa.lines.length, 2, "the two cushion seams on the sofa's seat");
  assert.ok(sofa.lines.every((l) => near(l.y, 0.402)));
  assert.equal(chair.lines.length, 0);
  const top = of(P, "top");
  assert.ok(top.length === 1 && top[0].y0 === 0.36 && top[0].y1 === 0.4);
  assert.equal(of(P, "leg").length, 4);
});

test("the dining table a top on legs; each chair a seat on legs, its backrest on the side away from the table", () => {
  const P = parts("Dining", "Living room");
  assert.equal(P.length, 5 + 5 * 6);
  const top = of(P, "top")[0];
  assert.ok(top.y0 === 0.71 && top.y1 === 0.75);
  const t = bb(top);
  const backs = of(P, "back");
  assert.equal(backs.length, 5);
  assert.ok(backs.every((b) => b.y0 === 0.46 && b.y1 === 0.86));
  assert.ok(of(P, "seat").every((s) => s.y0 === 0.42 && s.y1 === 0.46));
  for (const b of backs) {
    const [x0, y0, x1, y1] = bb(b);
    // the backrest farther from the table than the chair's seat
    const seat = of(P, "seat").find((s) => { const q = bb(s); return x0 >= q[0] - 1e-6 && x1 <= q[2] + 1e-6 && y0 >= q[1] - 1e-6 && y1 <= q[3] + 1e-6; })!;
    const q = bb(seat);
    const dist = (r: Box) => Math.hypot(Math.max(t[0] - r[2], r[0] - t[2], 0), Math.max(t[1] - r[3], r[1] - t[3], 0)) + Math.hypot((r[0] + r[2]) / 2 - (t[0] + t[2]) / 2, (r[1] + r[3]) / 2 - (t[1] + t[3]) / 2);
    assert.ok(dist(bb(b)) > dist(q), "away from the table");
  }
});

test("the bed: frame, mattress, headboard on the pillows' side, pillows and nightstands, the duvet's fold on the mattress", () => {
  const P = parts("Bed", "Bedroom");
  assert.deepEqual(P.map((p) => p.role), ["frame", "mattress", "headboard", "pillow", "pillow", "nightstand", "nightstand"]);
  const [frame, mat, head] = P;
  assert.ok(frame.y1 === 0.25 && mat.y0 === 0.25 && mat.y1 === 0.48 && head.y1 === 0.95);
  // the pillows lie at y 9.4 to 9.8 of a frame from 7.825 to 9.925: the headboard along y1
  assert.ok(near(bb(head)[3], bb(frame)[3]) && near(bb(head)[3] - bb(head)[1], 0.05));
  assert.equal(mat.lines.length, 1, "the duvet's fold");
  assert.ok(near(mat.lines[0].y, 0.482) && near(mat.lines[0].a[1], 9.335));
  assert.ok(of(P, "pillow").every((p) => p.y0 === 0.48 && p.y1 === 0.58));
  assert.ok(of(P, "nightstand").every((p) => p.y1 === 0.5));
  // the single bed: its pillow at x1
  const S = parts("Bed", "Children 1");
  assert.deepEqual(S.map((p) => p.role), ["frame", "mattress", "headboard", "pillow", "nightstand"]);
  assert.ok(near(bb(S[2])[2], bb(S[0])[2]));
});

test("the wardrobe on a plinth set back on every side but the wall's", () => {
  const P = parts("Wardrobe", "Bedroom");
  assert.equal(P.length, 3 * 2);
  for (let i = 0; i < 3; i++) {
    const [pl, body] = [P[2 * i], P[2 * i + 1]];
    assert.ok(pl.role === "plinth" && pl.y1 === 0.08 && body.y0 === 0.08 && body.y1 === 2.1);
    const p = bb(pl), b = bb(body);
    assert.ok(near(p[1], b[1]), "flush with the wall (y0)");
    assert.ok(near(p[3], b[3] - 0.04) && near(p[0], b[0] + 0.04), "set back elsewhere");
  }
  assert.equal(parts("Wardrobe", "Children 1").length, 2 * 2);
});

test("the kitchen units: plinth, body, worktop; the hob and the sink on the worktop", () => {
  const P = parts("Kitchen", "Kitchen");
  assert.equal(P.length, 6 * 3);
  const tops = of(P, "worktop");
  assert.ok(tops.every((t) => t.y0 === 0.86 && t.y1 === 0.9));
  assert.ok(of(P, "body").every((b) => b.y0 === 0.1 && b.y1 === 0.86) && of(P, "plinth").every((b) => b.y1 === 0.1));
  const hob = tops.find((t) => near(bb(t)[0], 26.925))!;
  assert.equal(hob.lines.length, 4 * 8, "the hob's four rings");
  assert.ok(tops.find((t) => near(bb(t)[0], 27.525))!.lines.length >= 9, "the sink");
  assert.ok(tops.every((t) => t.lines.every((l) => near(l.y, 0.902))));
});

test("the bath a block with its basin lines; the basin hung from 0.72 to 0.85 m", () => {
  const [tub] = parts("Bathtube160", "Bathroom");
  assert.ok(tub.role === "tub" && tub.y0 === 0 && tub.y1 === 0.55);
  assert.ok(tub.lines.length >= 15 + 13, "the basin's rim lines");
  const B = parts("Sinc112", "Bathroom");
  assert.equal(B.length, 1);
  assert.ok(B[0].y0 === 0.72 && B[0].y1 === 0.85 && B[0].lines.length >= 8);
});

test("the wall-hung WC: the pre-wall cistern against the nearest wall with its flush plate, the bowl a smooth shell hung from it, the seat and its opening on top", () => {
  const P = parts("Toilet", "Bathroom");
  assert.deepEqual(P.map((p) => p.role), ["cistern", "bowl-lower", "bowl"]);
  const [cis, low, bowl] = P;
  // the bathroom's wall at x 24.375 is nearest the symbol (x 24.539 to 25.046)
  assert.deepEqual(bb(cis).map((v) => Math.round(v * 1000) / 1000), [24.375, 8.117, 24.575, 8.717]);
  assert.ok(cis.y0 === 0 && cis.y1 === 1.12);
  const plate = cis.lines;
  assert.equal(plate.length, 4);
  assert.ok(plate.every((l) => near(l.a[0], 24.576)), "on the cistern's face");
  assert.deepEqual([Math.min(...plate.map((l) => l.y)), Math.max(...plate.map((l) => Math.max(l.y, l.yb ?? l.y)))], [0.98, 1.1]);
  assert.ok(low.y0 === 0.14 && low.y1 === 0.3 && low.smooth, "the lower bowl floats over the floor");
  assert.ok(bowl.y0 === 0.3 && bowl.y1 === 0.42 && bowl.smooth);
  const b = bb(bowl);
  assert.ok(near(b[0], 24.575, 1e-3) && near(b[2], 24.375 + 0.2 + 0.54, 1e-3), "from the cistern 0.54 m out");
  assert.ok(near(b[1] + b[3], 8.217 + 8.617, 1e-6), "centred on the symbol");
  assert.ok(near(b[3] - b[1], 0.36, 1e-3));
  assert.ok(bb(low)[2] < b[2] && bb(low)[3] - bb(low)[1] < b[3] - b[1], "the lower part narrower");
  assert.ok(bowl.lines.length > 32 && bowl.lines.every((l) => near(l.y, 0.422)), "the seat ring and the opening on top");
});

test("the WC's bowl in plan: a narrower straight back, an elliptic front, the corners rounded", () => {
  const s = wcShell(0.2, 0.54, 0.18);
  const us = s.map((p) => p[0]), vs = s.map((p) => p[1]);
  assert.ok(near(Math.min(...us), 0.2, 1e-9) && near(Math.max(...us), 0.74, 1e-9));
  assert.ok(near(Math.max(...vs), 0.18, 1e-9));
  const back = s.filter((p) => near(p[0], 0.2, 1e-9)).map((p) => Math.abs(p[1]));
  assert.ok(Math.max(...back) < 0.18 * 0.78, "the back's corners rounded off");
  // a square's corners rounded: the corner point itself gone, the sides kept
  const sq = fillet([[0, 0], [1, 0], [1, 1], [0, 1]], 0.1);
  assert.ok(!sq.some((p) => near(p[0], 0) && near(p[1], 0)) && sq.length === 4 * 5);
});
