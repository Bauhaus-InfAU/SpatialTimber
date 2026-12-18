// The sketch of a comment (AP13, AP24; STEP2.md section 1 and "The architect's answers"): with the Comment tool a click opens
// the text box, a press and drag draws a stroke; further strokes add to the same comment, whose box takes the optional
// text and Done; Ctrl+Z (or "undo stroke") removes the last stroke. A sketch lies on the floor under its first point and
// its strokes are kept in that floor's own frame (metres), like comment anchors, so they stay in place whatever the
// stack's offset. Each stroke is simplified (Ramer-Douglas-Peucker, 0.05 m); a sketch has at most 20 strokes and 2000
// points. The server resolves it to apartments and rooms and draws the picture the agents read.
import type { XY } from "../design/model";
import type { Comment, CommentSketch } from "./contract";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS, roomFull } from "../texts/canvas";

export const SIMPLIFY_M = 0.05;
export const MAX_STROKES = 20;
export const MAX_POINTS = 2000;
/** a press that moves less than this (screen pixels) is a click, not a stroke */
export const DRAG_PX = 4;

function segDist(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer-Douglas-Peucker: the points of a stroke that keep it within `eps` metres; the ends always stay. */
export function simplify(pts: readonly XY[], eps = SIMPLIFY_M): XY[] {
  const clean: XY[] = [];
  for (const p of pts) {
    const last = clean[clean.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) clean.push([p[0], p[1]]);
  }
  if (clean.length <= 2) return clean;
  const keep = new Array<boolean>(clean.length).fill(false);
  keep[0] = keep[clean.length - 1] = true;
  const stack: [number, number][] = [[0, clean.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let best = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const d = segDist(clean[k], clean[i], clean[j]);
      if (d > best) {
        best = d;
        at = k;
      }
    }
    if (at >= 0 && best > eps) {
      keep[at] = true;
      stack.push([i, at], [at, j]);
    }
  }
  return clean.filter((_, k) => keep[k]);
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** A stroke drawn in the stack's frame, moved into its floor's own frame (`dy` = the floor's offset in the stack). */
export const toFloorFrame = (pts: readonly { x: number; y: number }[], dy: number): XY[] => pts.map((p) => [r3(p.x), r3(p.y - dy)] as XY);

export const pointCount = (strokes: readonly XY[][]) => strokes.reduce((n, s) => n + s.length, 0);

/** A finished stroke added to a sketch: simplified; refused (with the reason) when it is a dot or a limit is reached. */
export function addStroke(strokes: readonly XY[][], raw: readonly XY[]): { strokes: XY[][]; refused: string | null } {
  const s = simplify(raw);
  if (s.length < 2) return { strokes: [...strokes], refused: textsIn(CANVAS).strokeShort };
  if (strokes.length >= MAX_STROKES) return { strokes: [...strokes], refused: textsIn(CANVAS).strokesMost(MAX_STROKES) };
  if (pointCount(strokes) + s.length > MAX_POINTS) return { strokes: [...strokes], refused: textsIn(CANVAS).pointsMost(MAX_POINTS) };
  return { strokes: [...strokes, s], refused: null };
}

/** The last stroke taken back (Ctrl+Z while drawing). */
export const undoStroke = (strokes: readonly XY[][]): XY[][] => strokes.slice(0, -1);

/** Is a press that moved from `a` to `b` (screen pixels) a drag? */
export const isDrag = (a: { x: number; y: number }, b: { x: number; y: number }, px = DRAG_PX) => Math.hypot(b.x - a.x, b.y - a.y) >= px;

/** The strokes as one SVG path, shifted by `dy` into the floor's copy of the stack. */
export function strokesPath(strokes: readonly (readonly XY[])[], dy = 0): string {
  return strokes
    .filter((s) => s.length > 0)
    .map((s) => "M " + s.map((p) => `${p[0]} ${p[1] + dy}`).join(" L "))
    .join(" ");
}

/** The sketch as `comment_add` takes it: the floor, the strokes and what the canvas shows in the apartments of that floor. */
export function sketchBody(floor: number, strokes: readonly XY[][], shown: Record<string, string | null>): { floor: number; strokes: XY[][]; shown: Record<string, string | null> } {
  return { floor, strokes: strokes.map((s) => s.map((p) => [p[0], p[1]] as XY)), shown: { ...shown } };
}

/** The apartments the server found the sketch crosses or encloses. */
export const sketchApartments = (s: CommentSketch | null | undefined): string[] => (s?.resolved?.apartments ?? []).map((a) => a.id);

const short = (t: string, n = 28) => {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};

/** A comment in a few words for its chip: its text, else "sketch F2-03, F2-04". */
export function commentLabel(c: Comment): string {
  const t = (c.text ?? "").trim();
  if (t) return `${c.id} ${short(t)}`;
  const apts = sketchApartments(c.sketch);
  return textsIn(CANVAS).sketchLabel(c.id, apts.length ? short(apts.join(", "), 20) : "");
}

/** The tooltip of a comment: its text and, for a sketch, the places. */
export function commentTitle(c: Comment): string {
  const t = (c.text ?? "").trim();
  if (!c.sketch) return t;
  const where = (c.sketch.resolved?.apartments ?? [])
    .map((a) => (a.rooms?.length ? `${a.id} (${a.rooms.map((r) => (r.name ? roomFull(r.name) : r.key)).join(", ")})` : a.id))
    .join(", ");
  return [t, textsIn(CANVAS).sketchWhere(where)].filter(Boolean).join("\n");
}
