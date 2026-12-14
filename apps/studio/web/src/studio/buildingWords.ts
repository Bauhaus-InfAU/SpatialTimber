// A change of the building in a few words, for the note of the one undo (H308, IN82 part 2: "Undone: moved Core 1").
// The words compare the inputs before and after: what changed first in the order the Building step lists them (the
// building picked, the outline, the grid, the cores, the supports), then the storeys and the mix. No React here.
import type { BuildingInputs } from "../building/model";
import type { Shape } from "../building/her";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Pt = { x: number; y: number };
/** Whether `b` is `a` shifted by one vector (a move, not a change of shape). */
function shifted(a: readonly Pt[], b: readonly Pt[]): boolean {
  if (a.length !== b.length || !a.length) return false;
  const dx = b[0].x - a[0].x, dy = b[0].y - a[0].y;
  return a.every((p, i) => Math.abs(b[i].x - p.x - dx) < 1e-6 && Math.abs(b[i].y - p.y - dy) < 1e-6);
}

function shapeWords(before: readonly Shape[], after: readonly Shape[], kind: "contour" | "core"): string | null {
  const a = before.filter((s) => s.kind === kind), b = after.filter((s) => s.kind === kind);
  const what = (s: Shape) => (kind === "contour" ? "the outline" : s.name);
  const added = b.filter((s) => !a.some((x) => x.id === s.id));
  const removed = a.filter((s) => !b.some((x) => x.id === s.id));
  if (added.length === 1 && !removed.length) return `added ${what(added[0])}`;
  if (removed.length === 1 && !added.length) return `deleted ${what(removed[0])}`;
  if (added.length > 1 && !removed.length && kind === "core") return `added ${added.length} cores`;
  if (removed.length > 1 && !added.length && kind === "core") return `deleted ${removed.length} cores`;
  if (added.length || removed.length) return kind === "contour" ? "changed the outline" : "changed the cores";
  const changed = b.filter((s) => { const o = a.find((x) => x.id === s.id); return !!o && !same(o, s); });
  if (!changed.length) return null;
  if (changed.length > 1) return kind === "contour" ? "moved the outline" : `moved ${changed.length} cores`;
  const s = changed[0], o = a.find((x) => x.id === s.id)!;
  if (s.coreType !== o.coreType) return `made ${s.name} ${(s.coreType ?? "stair-wrap").replace(/-/g, " ")}`;
  if (s.kind !== o.kind) return `made ${o.name} ${s.kind === "core" ? "a core" : "an outline"}`;
  return `${shifted(o.points, s.points) ? "moved" : "resized"} ${what(s)}`;
}

/** What changed from `a` to `b`, in a few words ("moved Core 1", "added 12 supports", "storeys 3 to 4"). */
export function buildingChangeWords(a: BuildingInputs, b: BuildingInputs): string {
  if (!same(a.site?.buildings ?? null, b.site?.buildings ?? null)) return b.site ? `picked ${b.site.address ?? "another building"}` : "the building picked";
  // the cutting plane (2026-12-15): the same building used again at another base
  if (b.site?.cut && a.site && Math.abs((a.site.cut?.base ?? a.site.roofHeight) - b.site.cut.base) > 0.004) return `set the base to ${b.site.cut.base.toFixed(1)} m`;
  const outline = shapeWords(a.shapes, b.shapes, "contour");
  if (outline) return outline;
  if (!same(a.site, b.site)) return "placed the grid";
  const cores = shapeWords(a.shapes, b.shapes, "core");
  const sa = a.supportPoints, sb = b.supportPoints;
  if (!same(sa, sb)) {
    if (cores) return cores;   // a core's supports follow it
    if (!sb.length) return `deleted ${sa.length === 1 ? "a support" : `${sa.length} supports`}`;
    const added = sb.filter((p) => !sa.some((q) => q.id === p.id)).length;
    const removed = sa.filter((p) => !sb.some((q) => q.id === p.id)).length;
    if (added && removed) return `placed ${sb.length} supports`;
    if (added) return `added ${added === 1 ? "a support" : `${added} supports`}`;
    if (removed) return `deleted ${removed === 1 ? "a support" : `${removed} supports`}`;
    const moved = sb.filter((p) => { const q = sa.find((x) => x.id === p.id); return !!q && (q.x !== p.x || q.y !== p.y); }).length;
    return moved === 1 ? "moved a support" : `moved ${moved} supports`;
  }
  if (cores) return cores;
  if (a.program.floors !== b.program.floors) return `storeys ${a.program.floors} to ${b.program.floors}`;
  if (!same(a.program, b.program)) return "changed the access";
  if (!same(a.types, b.types)) return "changed the apartment mix";
  if (a.storeyHeight !== b.storeyHeight) return "changed the storey height";
  if (a.diversifyFloors !== b.diversifyFloors) return "changed the floors' mix";
  return "changed the building";
}
