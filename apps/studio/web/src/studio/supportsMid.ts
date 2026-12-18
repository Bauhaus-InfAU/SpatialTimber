// IN94 (H328, package A; question 4 of docs/integration/EDIT_LAYERS_proposal.md, its default): a change of the supports
// keeps the floor plan, so a support moved or added after it may now stand in the middle of an apartment's facade (her
// generator's "unserved": no party wall meets it). Such an apartment is marked amber, on the plan and in its chip, with
// the words "a support stands in the middle of its facade; Floor could place the walls on it again"; nothing runs by
// itself. Only the supports that differ from those the floor plan was made with (`chosen_supports`, kept along every
// change of the supports) count: the ones the generator placed and left unserved were known when the plan was chosen.
// No React here.
import type { Point2D } from "../building/her";
import type { BuildingInputs } from "../building/model";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

const TOL = 0.05;
type Unit = { id: string; rings: Point2D[][] };
type Sub = { floors: { floor: number; units: Unit[] }[]; apartments: { id: string; floor: number; unitId: string }[]; chosen_supports?: { x: number; y: number }[] | null };

export const midWords = (): string => textsIn(CANVAS).midWords;

const key = (p: Point2D) => `${Math.round(p.x * 1000)}|${Math.round(p.y * 1000)}`;

/** A ring without its repeated last point and without points on a straight line between their neighbours. */
function corners(r: readonly Point2D[]): Point2D[] {
  let pts = r.slice();
  if (pts.length > 1 && Math.abs(pts[0].x - pts[pts.length - 1].x) < 1e-9 && Math.abs(pts[0].y - pts[pts.length - 1].y) < 1e-9) pts.pop();
  for (let changed = true; changed && pts.length > 3; ) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) < 1e-9) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** The distance from `p` to the segment `a`-`b`, and where along it (0 at `a`, the length at `b`). */
function along(p: Point2D, a: Point2D, b: Point2D): { d: number; t: number; len: number } {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1e-12;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len;
  const tc = Math.max(0, Math.min(len, t));
  return { d: Math.hypot(a.x + (dx * tc) / len - p.x, a.y + (dy * tc) / len - p.y), t, len };
}

/** Whether the segment lies on one of the outline's edges (the building's facade). */
function onFacade(a: Point2D, b: Point2D, outline: readonly Point2D[][]): boolean {
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return outline.some((r) => r.some((q, i) => { const s = r[(i + 1) % r.length]; const x = along(m, q, s); const y = along(a, q, s); const z = along(b, q, s); return x.d < TOL && y.d < TOL && z.d < TOL; }));
}

/** The apartments with a support in the middle of one of their facades that the floor plan was not made with:
 *  apartment id -> those supports. Empty when the floor plan keeps no record of its supports (it was chosen, not
 *  carried along a change of the supports: nothing moved since). */
export function supportsMidFacade(sub: Sub | null | undefined, b: Pick<BuildingInputs, "shapes" | "supportPoints">): Map<string, Point2D[]> {
  const out = new Map<string, Point2D[]>();
  if (!sub || !Array.isArray(sub.chosen_supports)) return out;
  const base = new Set(sub.chosen_supports.map(key));
  const moved = b.supportPoints.filter((p) => !base.has(key(p)));
  if (!moved.length) return out;
  const outline = b.shapes.filter((s) => s.kind === "contour").map((s) => s.points);
  for (const fl of sub.floors) {
    for (const u of fl.units) {
      const apt = sub.apartments.find((a) => a.floor === fl.floor && a.unitId === u.id);
      if (!apt) continue;
      const hits: Point2D[] = [];
      for (const ring of u.rings) {
        const c = corners(ring);
        for (let i = 0; i < c.length; i++) {
          const a = c[i], e = c[(i + 1) % c.length];
          if (!onFacade(a, e, outline)) continue;
          for (const p of moved) {
            const x = along(p, a, e);
            if (x.d < TOL && x.t > TOL && x.t < x.len - TOL && !hits.includes(p)) hits.push(p);
          }
        }
      }
      if (hits.length) out.set(apt.id, hits);
    }
  }
  return out;
}
