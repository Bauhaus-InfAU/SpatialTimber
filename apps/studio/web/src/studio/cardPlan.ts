// An apartment's drawing as the plan of the Archive's card (ui's PlanTile, the rooms level of ui's plan drawing): the
// rooms as their faces inside the walls, the outer wall by its kind (a facade where it lies on the building's outline,
// a core's wall), the entrance. The studio's drawing has its rooms on the walls' centre lines (world metres, y down);
// ui's interiors have them on the faces, y up. A side on a room line (an open kitchen's) stays on the line, as the
// archive's own plans have it, so no wall is drawn there. No React here.
import { WALL_M, insetPolygon } from "@spatialtimber/ui";
import type { InteriorPlan, Pt } from "@spatialtimber/ui";
import type { Placed, XY } from "../design/model";

type Shape = { kind: string; points: readonly { x: number; y: number }[] };
const up = (p: readonly [number, number]): Pt => [p[0], -p[1]];

/** Whether `p` lies on the stretch a to b (within `tol` metres). */
function onStretch(p: XY, a: XY, b: XY, tol = 0.02): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return false;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  if (t < -1e-6 || t > 1 + 1e-6) return false;
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)) <= tol;
}

/** The card's plan of a placed drawing; `shapes` the building's outline and cores (the kinds of the outer wall). */
export function cardPlanOf(d: Placed, shapes: readonly Shape[]): InteriorPlan {
  const half = WALL_M.halfPanel;
  const lines = ((d as { room_lines?: [XY, XY][] }).room_lines ?? []) as [XY, XY][];
  const rooms = d.rooms
    .filter((r) => r.rings.length > 0 && r.rings[0].length > 2)
    .map((r) => {
      const ring = r.rings[0];
      const closed = ring.length > 3 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
      const pts = closed ? ring.slice(0, -1) : ring;
      // each side moves in by half a panel, but a side on a room line stays
      const by = pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        return lines.some(([p, q]) => onStretch(mid, p, q)) ? 0 : half;
      });
      return { id: r.key, type: r.type, name: r.name, polygon: insetPolygon(pts.map(up), by), windows: [], area: r.area_m2, area_drawn: null, score: null };
    });
  const walls = shapes
    .filter((s) => s.kind === "contour" || s.kind === "core")
    .flatMap((s) => s.points.map((a, i) => {
      const b = s.points[(i + 1) % s.points.length];
      return { kind: s.kind === "contour" ? "facade" : "core", a: up([a.x, a.y]), b: up([b.x, b.y]) };
    }));
  const doors = d.doors.map((x) => ({ at: up([(x.a[0] + x.b[0]) / 2, (x.a[1] + x.b[1]) / 2]), into: x.room, from: x.from, entrance: x.entrance }));
  return { w: 0, h: 0, rooms, doors, walls, entrance_wall: [], type: null, area: null, furn: null };
}
