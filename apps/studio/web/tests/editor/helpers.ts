// Hand-made plans and briefs for the editor's tests (src/studio/editor/): a plan from its rows (top row first, protocol
// 3.1), a brief of the same outline, the context of a step, and small readers.
import type { EditBrief, EditPlan, Frame, Stretch, XYg } from "../../src/studio/editor/cells";
import { cellsOf } from "../../src/studio/editor/cells";
import type { Ctx, EditorState } from "../../src/studio/editor/ops";
import { aptMap, partsOf } from "../../src/studio/editor/grid";

export const TYPES: Record<string, string> = {
  l: "Living room", s: "Studio", b: "Bedroom", c: "Children", k: "Kitchen", o: "Open kitchen", t: "Bathroom", w: "WC", h: "Corridor",
  R: "Bedroom", a: "Bedroom", d: "Bedroom", x: "Bathroom",
};

/** A plan from rows (top first); the legend in the order the characters first appear unless given. */
export function mk(rows: string[], doors: { room: string; from: string; at: XYg }[] = [], legend?: Record<string, string>): EditPlan {
  const lg: Record<string, string> = {};
  if (legend) Object.assign(lg, legend);
  else for (const ch of rows.join("")) if (ch !== "#" && !(ch in lg)) lg[ch] = TYPES[ch] ?? "Bedroom";
  return { shape_id: "test", variant: "A", concept: "", legend: lg, grid: rows, doors };
}

export function brief(plan: EditPlan, opts: { entrance_wall?: Stretch[]; entrance?: XYg[] | null; frame?: Frame | null } = {}): EditBrief {
  return {
    id: "test",
    grid_m: 0.625,
    rows: plan.grid.map((r) => r.replace(/[^#]/g, ".")),
    entrance_wall: opts.entrance_wall ?? [],
    entrance: opts.entrance ?? null,
    default_entrance: null,
    canonical_frame: opts.frame === undefined ? { sx: 1, sy: 1, ox: 0, oy: 0 } : opts.frame,
  };
}

export const ctxOf = (plan: EditPlan, opts: Parameters<typeof brief>[1] = {}, zones: string[] = []): Ctx => ({ brief: brief(plan, opts), zones });
export const st = (plan: EditPlan): EditorState => ({ plan, splits: [] });
export const count = (p: EditPlan, ch: string) => cellsOf(p).get(ch)?.length ?? 0;
export const parts = (p: EditPlan, ch: string) => partsOf(aptMap(p), ch);
/** Every `#` of the plan, as a string per row. */
export const hashes = (p: EditPlan) => p.grid.map((r) => r.replace(/[^#]/g, "."));
export const doorsBetween = (p: EditPlan, a: string, b: string) => p.doors.filter((d) => (d.room === a && d.from === b) || (d.room === b && d.from === a));

/** The architect's J22-A of F1-05 (H113, `scratch/H113/J22_F1-05_A.layout.json`) in its own frame (y up): the bath on top, the
 *  studio, the kitchen below, each door on the studio's side; the entrance on the top edge, its wall the whole edge. */
export const J22 = mk(
  ["bbbbaaaa", "bbbbaaaa", "bbbbaaaa", "bbbbaaaa", "aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "ccccaaaa", "ccccaaaa", "ccccaaaa", "ccccaaaa"],
  [
    { room: "b", from: "a", at: [4, 10.5] },
    { room: "b", from: "a", at: [4, 9.5] },
    { room: "c", from: "a", at: [4, 1.5] },
    { room: "c", from: "a", at: [4, 2.5] },
    { room: "a", from: "entrance", at: [4.5, 12] },
    { room: "a", from: "entrance", at: [5.5, 12] },
  ],
  { a: "Studio", b: "Bathroom", c: "Kitchen" },
);
export const J22_ENTRANCE: Stretch[] = [{ side: "N", line: 12, from: 0, to: 8 }];
