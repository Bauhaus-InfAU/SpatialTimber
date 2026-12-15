// The furniture modelled in parts for the apartment at detail in 3D (level3.furniture.style "modelled"): each piece of the
// furniture program's plan symbol stood up in a few parts (seat, back, arms; top on legs; frame, mattress, headboard,
// pillows; plinth, body, worktop; ...), with the symbol's detail lines on their tops. The piece's kind comes from the
// library's piece name; a part's back side from the table it faces, from the pillows, or from the nearest wall. Heights
// in metres over the floor. detail.ts draws the parts and cuts the ones above the cut.
import type { XY } from "../../design/model";

/** An axis box in plan: x0, y0, x1, y1. */
export type Box = [number, number, number, number];
/** A side of a box. */
export type Side = "x0" | "x1" | "y0" | "y1";
/** One part: its outline in plan, from y0 to y1 over the floor, its detail lines (plan points at height y, at b's end yb
 *  when the line stands up), smooth when its sides are a curve (no edge up its facets). */
export type Part = { role: string; ring: XY[]; y0: number; y1: number; lines: { a: XY; b: XY; y: number; yb?: number }[]; smooth?: boolean };
type Line = { closed: boolean; points: XY[] };
/** A piece of the furniture program: the library's name and its plan symbol. */
export type Piece = { name?: string; lines: Line[] };

const OPP: Record<Side, Side> = { x0: "x1", x1: "x0", y0: "y1", y1: "y0" };

export const bbox = (pts: readonly XY[]): Box => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const ringOf = (b: Box): XY[] => [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
const centre = (b: Box): XY => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const within = (b: Box, pts: readonly XY[], tol = 0.02) => pts.every(([x, y]) => x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol);
const openOf = (pts: readonly XY[]): XY[] => (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.slice(0, -1) : [...pts]);

/** The side of box `b` facing the point `t`. */
export function sideToward(b: Box, t: XY): Side {
  const [cx, cy] = centre(b), dx = t[0] - cx, dy = t[1] - cy;
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "x1" : "x0") : dy > 0 ? "y1" : "y0";
}
/** The side of box `b` nearest to a wall of the room `room` (its box). */
export function nearestWallSide(b: Box, room: Box): Side {
  const d: [Side, number][] = [["x0", b[0] - room[0]], ["x1", room[2] - b[2]], ["y0", b[1] - room[1]], ["y1", room[3] - b[3]]];
  return d.sort((p, q) => p[1] - q[1])[0][0];
}
/** The strip of depth `d` along side `s` of box `b`. */
export function strip(b: Box, s: Side, d: number): Box {
  const [x0, y0, x1, y1] = b;
  return s === "x0" ? [x0, y0, x0 + d, y1] : s === "x1" ? [x1 - d, y0, x1, y1] : s === "y0" ? [x0, y0, x1, y0 + d] : [x0, y1 - d, x1, y1];
}
/** Box `b` shrunk by `d` on every side but `keep`. */
export function shrink(b: Box, d: number, keep: Side | null = null): Box {
  return [b[0] + (keep === "x0" ? 0 : d), b[1] + (keep === "y0" ? 0 : d), b[2] - (keep === "x1" ? 0 : d), b[3] - (keep === "y1" ? 0 : d)];
}
/** The segments of plan lines at height y. */
function segsOf(lines: readonly Line[], y: number): Part["lines"] {
  const out: Part["lines"] = [];
  for (const l of lines) {
    const p = l.closed ? openOf(l.points) : l.points;
    const n = l.closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) out.push({ a: p[i], b: p[(i + 1) % p.length], y });
  }
  return out;
}
const box = (role: string, b: Box, y0: number, y1: number, lines: Part["lines"] = []): Part => ({ role, ring: ringOf(b), y0, y1, lines });
/** Four legs of width w, set in by ins, under a top at h. */
const legs = (b: Box, h: number, w = 0.035, ins = 0.03): Part[] => {
  const [x0, y0, x1, y1] = shrink(b, ins);
  return [x0, x1 - w].flatMap((x) => [y0, y1 - w].map((y) => box("leg", [x, y, x + w, y + w], 0, h)));
};
/** A seat with its back on side `back` and arms on the two sides across it; `seams` the symbol's open lines on the seat. */
function seat(b: Box, back: Side, open: readonly Line[]): Part[] {
  const arms: Side[] = back === "x0" || back === "x1" ? ["y0", "y1"] : ["x0", "x1"];
  // the seams: open lines inside the seat, clear of the back and of the arms
  let s = strip(b, OPP[back], (back[0] === "x" ? b[2] - b[0] : b[3] - b[1]) - 0.2);
  for (const a of arms) s = strip(s, OPP[a], (a[0] === "x" ? s[2] - s[0] : s[3] - s[1]) - 0.23);
  const seams = open.filter((l) => within(s, l.points, 0.001));
  return [box("seat", b, 0, 0.4, segsOf(seams, 0.402)), box("back", strip(b, back, 0.2), 0.4, 0.8), ...arms.map((a) => box("arm", strip(b, a, 0.18), 0.4, 0.62))];
}

/** The kind of a piece from the library's name. */
export function kindOf(name = ""): "sofa" | "dining" | "bed" | "wardrobe" | "kitchen" | "bath" | "toilet" | "basin" | "other" {
  const n = name.toLowerCase();
  if (n.startsWith("sofa")) return "sofa";
  if (n.startsWith("dining")) return "dining";
  if (n.startsWith("bed")) return "bed";
  if (n.startsWith("wardrobe")) return "wardrobe";
  if (n.startsWith("kitchen")) return "kitchen";
  if (n.startsWith("bathtub")) return "bath";
  if (n.startsWith("toilet")) return "toilet";
  if (n.startsWith("sinc") || n.startsWith("sink") || n.startsWith("basin")) return "basin";
  return "other";
}

/** A piece in parts (refined.py of the drawings): `room` the box of the room it stands in, for the nearest wall. */
export function modelPiece(pc: Piece, room: Box): Part[] {
  const lines = pc.lines.filter((l) => Array.isArray(l.points) && l.points.length >= 2);
  const closed = lines.filter((l) => l.closed && l.points.length >= 3);
  const open = lines.filter((l) => !l.closed);
  const boxes = closed.map((l) => ({ b: bbox(openOf(l.points)), l })).sort((p, q) => area(q.b) - area(p.b));
  /** the piece's lines other than `own` lying on box b: its detail on b's top at y */
  const onTop = (b: Box, y: number, own: readonly Line[]) => segsOf(lines.filter((l) => !own.includes(l) && within(b, l.points)), y);
  const P: Part[] = [];
  switch (kindOf(pc.name)) {
    case "sofa": {
      // the sofa (longer than 1.5 m), the armchair, the coffee table (narrower than 0.6 m): the backs away from the table
      let sofa: Box | null = null, chair: Box | null = null, table: Box | null = null;
      for (const { b } of boxes) {
        const w = b[2] - b[0], d = b[3] - b[1];
        if (Math.max(w, d) > 1.5) sofa = b; else if (Math.min(w, d) < 0.6) table = b; else chair = b;
      }
      for (const b of [sofa, chair]) if (b) P.push(...seat(b, table ? OPP[sideToward(b, centre(table))] : nearestWallSide(b, room), open));
      if (table) P.push(box("top", table, 0.36, 0.4), ...legs(table, 0.36));
      break;
    }
    case "dining": {
      // the table (the largest outline) a top on legs; each chair a seat on legs, its backrest away from the table
      const t = boxes[0]?.b;
      if (!t) break;
      P.push(box("top", t, 0.71, 0.75), ...legs(t, 0.71, 0.05, 0.05));
      for (const { b } of boxes.slice(1)) P.push(box("seat", b, 0.42, 0.46), ...legs(b, 0.42, 0.03, 0.02), box("back", strip(b, OPP[sideToward(b, centre(t))], 0.04), 0.46, 0.86));
      break;
    }
    case "bed": {
      // the frame (the largest outline); inside it the pillows (under 0.5 m2) and the duvet; outside it the nightstands;
      // the headboard on the pillows' side
      const main = boxes[0]?.b;
      if (!main) break;
      const rest = boxes.slice(1).map((x) => x.b);
      const inner = rest.filter((b) => b[0] >= main[0] - 1e-3 && b[2] <= main[2] + 1e-3 && b[1] >= main[1] - 1e-3 && b[3] <= main[3] + 1e-3);
      const pillows = inner.filter((b) => area(b) < 0.5), duvet = inner.filter((b) => area(b) >= 0.5);
      const pc_: XY | null = pillows.length ? [pillows.reduce((s, b) => s + centre(b)[0], 0) / pillows.length, pillows.reduce((s, b) => s + centre(b)[1], 0) / pillows.length] : null;
      const head = pc_ ? sideToward(main, pc_) : nearestWallSide(main, room);
      const m0 = shrink(main, 0.03);
      const mat = strip(m0, OPP[head], (head[0] === "x" ? m0[2] - m0[0] : m0[3] - m0[1]) - 0.04);
      // the duvet's fold: its edge toward the pillows, a line across the mattress
      const fold = duvet.map((b) => {
        const [x0, y0, x1, y1] = b;
        const [a, c]: [XY, XY] = head === "x0" ? [[x0, y0], [x0, y1]] : head === "x1" ? [[x1, y0], [x1, y1]] : head === "y0" ? [[x0, y0], [x1, y0]] : [[x0, y1], [x1, y1]];
        return { a, b: c, y: 0.482 };
      });
      P.push(box("frame", main, 0, 0.25), box("mattress", mat, 0.25, 0.48, fold), box("headboard", strip(main, head, 0.05), 0, 0.95));
      for (const b of pillows) P.push(box("pillow", shrink(b, 0.02), 0.48, 0.58));
      for (const b of rest.filter((b) => !inner.includes(b))) P.push(box("nightstand", b, 0, 0.5));
      break;
    }
    case "wardrobe":
      // each unit on a plinth set back on every side but the wall's
      for (const { b } of boxes) P.push(box("plinth", shrink(b, 0.04, nearestWallSide(b, room)), 0, 0.08), box("body", b, 0.08, 2.1));
      break;
    case "kitchen": {
      // the units (deeper than 0.5 m): plinth, body, worktop; the hob, the sink and the tap on the worktop
      const units = boxes.filter(({ b }) => Math.min(b[2] - b[0], b[3] - b[1]) > 0.5);
      for (const { b, l } of units) P.push(box("plinth", shrink(b, 0.05), 0, 0.1), box("body", shrink(b, 0.02), 0.1, 0.86), box("worktop", b, 0.86, 0.9, onTop(b, 0.902, units.map((u) => u.l).concat([l]))));
      break;
    }
    case "bath": {
      const t = boxes[0];
      if (t) P.push(box("tub", t.b, 0, 0.55, onTop(t.b, 0.552, [t.l])));
      break;
    }
    case "toilet": {
      // a wall-hung WC: the concealed cistern a pre-wall box against the wall nearest the bowl's symbol, its flush plate
      // on its face; the bowl a smooth shell hung from it (the floor seen under it), the seat and its opening on top
      const sym = closed[0] ? bbox(openOf(closed[0].points)) : null;
      if (!sym) break;
      const back = nearestWallSide(sym, room);
      const at = wcFrame(back, back === "x0" ? room[0] : back === "x1" ? room[2] : back === "y0" ? room[1] : room[3], back[0] === "x" ? (sym[1] + sym[3]) / 2 : (sym[0] + sym[2]) / 2);
      const pre = 0.2, L = 0.54, half = 0.18, top = 0.42;
      const plate = [at(pre + 0.001, -0.11), at(pre + 0.001, 0.11)];
      P.push({ role: "cistern", ring: [at(0, -0.3), at(pre, -0.3), at(pre, 0.3), at(0, 0.3)], y0: 0, y1: 1.12, lines: [
        { a: plate[0], b: plate[1], y: 0.98 }, { a: plate[1], b: plate[1], y: 0.98, yb: 1.1 }, { a: plate[1], b: plate[0], y: 1.1 }, { a: plate[0], b: plate[0], y: 1.1, yb: 0.98 },
      ] });
      P.push({ role: "bowl-lower", ring: wcShell(pre, L * 0.78, half * 0.62).map(([u, v]) => at(u, v)), y0: 0.14, y1: 0.3, lines: [], smooth: true });
      const ringSegs = (r: XY[], y: number) => r.map((p, k) => ({ a: p, b: r[(k + 1) % r.length], y }));
      const seatRing = wcShell(pre + 0.02, L - 0.03, half - 0.012).map(([u, v]) => at(u, v));
      const hole: XY[] = Array.from({ length: 32 }, (_, k) => at(pre + 0.12 + (L - 0.16) / 2 + ((L - 0.22) / 2) * Math.cos((2 * Math.PI * k) / 32), (half - 0.075) * Math.sin((2 * Math.PI * k) / 32)));
      P.push({ role: "bowl", ring: wcShell(pre, L, half).map(([u, v]) => at(u, v)), y0: 0.3, y1: top, lines: [...ringSegs(seatRing, top + 0.002), ...ringSegs(hole, top + 0.002)], smooth: true });
      break;
    }
    case "basin": {
      // hung on the wall from 0.72 to 0.85 m, its bowl and tap on top
      const t = boxes[0];
      if (t) P.push(box("basin", t.b, 0.72, 0.85, onTop(t.b, 0.852, [t.l])));
      break;
    }
    default:
      for (const { b } of boxes) P.push(box("block", b, 0, 0.75));
  }
  return P;
}

/** The WC's frame: u along its axis away from the wall on side `back` (at `wall`), v across it, centred on `c`. */
export function wcFrame(back: Side, wall: number, c: number): (u: number, v: number) => XY {
  const s = back === "x0" || back === "y0" ? 1 : -1;
  return back[0] === "x" ? (u, v) => [wall + s * u, c + s * v] : (u, v) => [c + v, wall + s * u];
}

/** A WC bowl in plan (u, v): a narrower straight back at u0 (0.78 of the half width), an elliptic front (a = 0.62 of the
 *  length); its corners rounded by 0.035. */
export function wcShell(u0: number, length: number, half: number, k = 32): XY[] {
  const a = length * 0.62, c = u0 + length - a;
  const front: XY[] = Array.from({ length: k + 1 }, (_, i) => { const t = -Math.PI / 2 + (Math.PI * i) / k; return [c + a * Math.cos(t), half * Math.sin(t)]; });
  return fillet([[u0, -half * 0.78], ...front, [u0, half * 0.78]], 0.035);
}

/** A convex polygon's corners sharper than 20 degrees rounded by radius r (as shapely's buffer(-r).buffer(r)). */
export function fillet(ring: readonly XY[], r: number, n = 4): XY[] {
  const out: XY[] = [];
  const m = ring.length;
  for (let i = 0; i < m; i++) {
    const p = ring[i], a = ring[(i - 1 + m) % m], b = ring[(i + 1) % m];
    const u: XY = [a[0] - p[0], a[1] - p[1]], w: XY = [b[0] - p[0], b[1] - p[1]];
    const lu = Math.hypot(...u), lw = Math.hypot(...w);
    const th = Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (lu * lw))));
    if (Math.PI - th < Math.PI / 9 || lu < 1e-9 || lw < 1e-9) { out.push(p); continue; }
    const t = Math.min(r / Math.tan(th / 2), lu / 2, lw / 2), rr = t * Math.tan(th / 2);
    const p0: XY = [p[0] + (u[0] / lu) * t, p[1] + (u[1] / lu) * t], p1: XY = [p[0] + (w[0] / lw) * t, p[1] + (w[1] / lw) * t];
    const bis: XY = [u[0] / lu + w[0] / lw, u[1] / lu + w[1] / lw], lb = Math.hypot(...bis), d = rr / Math.sin(th / 2);
    const o: XY = [p[0] + (bis[0] / lb) * d, p[1] + (bis[1] / lb) * d];
    let t0 = Math.atan2(p0[1] - o[1], p0[0] - o[0]), t1 = Math.atan2(p1[1] - o[1], p1[0] - o[0]);
    while (t1 - t0 > Math.PI) t1 -= 2 * Math.PI;
    while (t1 - t0 < -Math.PI) t1 += 2 * Math.PI;
    for (let k = 0; k <= n; k++) { const t2 = t0 + ((t1 - t0) * k) / n; out.push([o[0] + rr * Math.cos(t2), o[1] + rr * Math.sin(t2)]); }
  }
  return out;
}
