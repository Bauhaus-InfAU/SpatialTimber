// Where the names stand on the report's storey plan (pure): every label is a small block of lines (an apartment's number
// over its hall's name and area; a room's name over its area), set at the room's label point or as near to it as it
// stands clear of the walls, of the other labels and, where it costs little, of the furniture. A block that fits
// nowhere gets a little smaller, then loses its area, and is turned upright only when nothing else helps. No React here.
import { inRings } from "../studio/canvasDraw";
import type { XY } from "../design/model";

export type Row = { text: string; size: number; kind: "number" | "name" | "area" };
export type LabelIn = { key: string; at: XY; rows: Row[]; /** a shorter wording, for a place too small for the first */ short?: Row[]; /** the room or apartment it has to stay in */ rings?: XY[][]; /** where its number may stand alone when its own place is too small for it */ spare?: { at: XY; rings: XY[][] }[] };
export type LabelOut = { key: string; x: number; y: number; turn: boolean; rows: Row[]; w: number; h: number };
type Box = readonly [number, number, number, number];

/** The height of a line over its type size, and a character's width (sans; the number is set bold). */
export const LINE = 1.28;
const CHAR = { number: 0.6, name: 0.59, area: 0.55 };
export const blockOf = (rows: readonly Row[]): { w: number; h: number } => ({ w: Math.max(...rows.map((r) => r.text.length * r.size * CHAR[r.kind])), h: rows.reduce((s, r) => s + r.size * LINE, 0) });

const meets = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Does the segment p to q pass through the box? */
function through(p: XY, q: XY, b: Box): boolean {
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [d, n] of [[-dx, p[0] - b[0]], [dx, b[2] - p[0]], [-dy, p[1] - b[1]], [dy, b[3] - p[1]]] as const) {
    if (Math.abs(d) < 1e-9) { if (n < 0) return false; continue; }
    const t = n / d;
    if (d < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

const COST = { wall: 30, out: 16, edge: 7, label: 12, near: 6, turn: 5.5, soft: 0.35 };
/** Under this the block stands well: clear of every wall and label, inside its room, upright. */
const GOOD = 5;

type Place = { c: number; x: number; y: number; turn: boolean };
function best(l: LabelIn, rows: readonly Row[], walls: readonly Box[], taken: readonly Box[], near: readonly Box[], soft: readonly Box[], k: number): Place {
  const { w, h } = blockOf(rows);
  const pad = 0.045 * k;
  const reach = (l.rows[0].kind === "number" ? 22 : 14) * 0.1 * Math.max(1, Math.sqrt(k));
  const close = walls.filter((b) => meets(b, [l.at[0] - reach - w, l.at[1] - reach - w, l.at[0] + reach + w, l.at[1] + reach + w]));
  const soften = soft.filter((b) => meets(b, [l.at[0] - reach - w, l.at[1] - reach - w, l.at[0] + reach + w, l.at[1] + reach + w]));
  let got: Place | null = null;
  for (const turn of [false, true]) {
    const bw = (turn ? h : w) + 2 * pad, bh = (turn ? w : h) + 2 * pad;
    for (let q = 0; q * 0.1 <= reach + 1e-9; q++)
      for (let t = 0; t < (q ? 16 : 1); t++) {
        const x = l.at[0] + q * 0.1 * Math.cos((t * Math.PI) / 8), y = l.at[1] + q * 0.1 * Math.sin((t * Math.PI) / 8);
        let c = q * 0.1 + (turn ? COST.turn : 0);
        if (got && c >= got.c) continue;
        const b: Box = [x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2];
        if (close.some((s) => meets(s, b))) c += COST.wall;
        if (close.some((s) => through(l.at, [x, y], s))) c += COST.wall;
        if (l.rings && !inRings([x, y], l.rings)) c += COST.out;
        else if (l.rings && ([[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]] as XY[]).some((q) => !inRings(q, l.rings!))) c += COST.edge;
        if (taken.some((s) => meets(s, b))) c += COST.label;
        if (near.some((s) => meets(s, b))) c += COST.near;
        c += COST.soft * Math.min(3, soften.filter((s) => meets(s, b)).length);
        if (!got || c < got.c - 1e-9) got = { c, x, y, turn };
      }
  }
  return got!;
}

/** The places of the labels: the ones with an apartment's number first, then the rooms, in the order given. `walls` the
 *  walls' rectangles, `soft` what a label keeps clear of only when a place beside it is near (furniture). */
export function placeLabels(labels: readonly LabelIn[], walls: readonly Box[], soft: readonly Box[] = [], k = 1): LabelOut[] {
  const order = [...labels].sort((a, b) => Number(b.rows[0].kind === "number") - Number(a.rows[0].kind === "number"));
  const taken: Box[] = [];
  const out: LabelOut[] = [];
  const anchorBox = (l: LabelIn): Box => { const r = l.rows.filter((x) => x.kind !== "number"); const { w, h } = blockOf(r.length ? r : l.rows); return [l.at[0] - w / 2, l.at[1] - h / 2, l.at[0] + w / 2, l.at[1] + h / 2]; };
  const set = (key: string, rows: readonly Row[], p: Place) => {
    const z = blockOf(rows), bw = p.turn ? z.h : z.w, bh = p.turn ? z.w : z.h;
    taken.push([p.x - bw / 2, p.y - bh / 2, p.x + bw / 2, p.y + bh / 2]);
    out.push({ key, x: p.x, y: p.y, turn: p.turn, rows: [...rows], w: z.w, h: z.h });
  };
  const rest: LabelIn[] = [];
  const place = (l: LabelIn, i: number) => {
    const near = order.slice(i + 1).map(anchorBox);
    const less = l.rows.filter((r) => r.kind !== "area");
    const small = (rows: readonly Row[], s: number) => rows.map((r) => ({ ...r, size: r.size * s }));
    let pick: { rows: readonly Row[]; p: Place } | null = null;
    for (const rows of [l.rows, small(l.rows, 0.82), ...(l.short ? [l.short] : []), ...(less.length && less.length < l.rows.length ? [less] : []), small(less.length ? less : l.rows, 0.72)]) {
      const p = best(l, rows, walls, taken, near, soft, k);
      if (!pick || p.c < pick.p.c - 4) pick = { rows, p };
      if (p.c < GOOD) break;
    }
    // a hall too small for its apartment's number: the number stands in another room, the hall keeps its own words
    if (pick!.p.c >= GOOD && l.spare?.length && l.rows[0].kind === "number" && l.rows.length > 1) {
      const number = [l.rows[0]];
      const at = l.spare.map((s) => best({ key: l.key, at: s.at, rings: s.rings, rows: number }, number, walls, taken, near, soft, k)).sort((a, b) => a.c - b.c)[0];
      if (at.c < pick!.p.c) { set(l.key, number, at); rest.push({ ...l, key: `${l.key}+`, rows: l.rows.slice(1), spare: undefined }); return; }
    }
    set(l.key, pick!.rows, pick!.p);
  };
  order.forEach(place);
  rest.forEach((l) => place(l, order.length));
  return out;
}
