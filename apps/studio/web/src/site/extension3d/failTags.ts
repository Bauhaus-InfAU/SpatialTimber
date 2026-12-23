// The tags of the apartments that do not comply in the 3D view (2026-12-23, the project lead: only the tags, the
// apartments' lines stay as they are). Which apartments they are (studio/failMarks.ts, the plan's own test: the reasons
// are of the design shown), what their tags say (the plan's words: one short tag, or one a reason for a selected
// apartment) and where a tag may stand on the apartment's box: over its top, or on the middle of one of its facades.
// Pure: no React, no three.
import type { XY } from "../../design/model";
import type { StoreysData } from "../storeysData";
import { failLines, failTag, failTitle, failUnits } from "../../studio/failMarks";
import { inside, open } from "./build";

export type V3 = [number, number, number];
export type Fail3D = {
  apartment: string;
  /** the storey's index in the stack */
  storey: number;
  design: string;
  /** selected: its tags say the reasons, one each */
  picked: boolean;
  words: string[];
  title: string;
  /** where a tag may stand, in the storey's frame (x the plan's x, y up, z the plan's y): the top first, then the facades */
  anchors: V3[];
};

function centre(r: readonly XY[]): XY {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    const w = p[0] * q[1] - q[0] * p[1];
    a += w; cx += (p[0] + q[0]) * w; cy += (p[1] + q[1]) * w;
  }
  if (Math.abs(a) < 1e-9) return r[0];
  const c: XY = [cx / (3 * a), cy / (3 * a)];
  if (inside(c, r)) return c;
  // an L: half a metre inside its longest side
  let best = 0, bl = 0;
  r.forEach((p, i) => { const q = r[(i + 1) % r.length]; const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > bl) { bl = l; best = i; } });
  const p = r[best], q = r[(best + 1) % r.length];
  const sgn = a > 0 ? 1 : -1;
  return [(p[0] + q[0]) / 2 - ((q[1] - p[1]) / bl) * sgn * 0.5, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / bl) * sgn * 0.5];
}

/** How see-through a tag is whose apartment is hidden behind the building. */
export const BEHIND_OPACITY = 0.45;

/** The failing apartments shown, with their tags and anchors. `h` the storey's height. */
export function fails3d(data: Pick<StoreysData, "model" | "floors" | "selection" | "fails">, h: number): Fail3D[] {
  const fails = data.fails;
  if (!fails) return [];
  const out: Fail3D[] = [];
  const picked = new Set(data.selection.map((s) => s.apartment));
  for (const f of failUnits(fails)) {
    const a = data.model.apartments.find((x) => x.id === f.apartment);
    if (!a || data.model.shown[a.id]?.design !== fails[a.id].design) continue;
    const storey = data.model.layouts.findIndex((l) => l.floor === a.floor);
    const fl = data.floors[storey];
    const unit = fl?.input.units.find((u) => u.apt === a.id);
    const ring = unit ? open(unit.rings[0] ?? []) : [];
    if (!fl || ring.length < 3) continue;
    const sel = picked.has(a.id);
    const c = centre(ring);
    // a selected one: its tags stand over it, a storey's height up (it is drawn at detail, cut lower: they must not cover it)
    const anchors: V3[] = [[c[0], h + (sel ? 0.9 : 0.2), c[1]]];
    let area = 0;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; });
    const sgn = area > 0 ? 1 : -1;
    if (!sel) ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const ex = q[0] - p[0], ez = q[1] - p[1], l = Math.hypot(ex, ez);
      if (l < 1.5) return;
      const nx = (ez / l) * sgn, nz = (-ex / l) * sgn;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      // a facade: just outside it lies no part of the building
      if (fl.input.contours.some((k) => inside([mx + nx * 0.3, mz + nz * 0.3], open(k)))) return;
      anchors.push([mx + nx * 0.08, h * 0.55, mz + nz * 0.08]);
    });
    out.push({ apartment: a.id, storey, design: fails[a.id].design, picked: sel, words: sel ? failLines(f) : [failTag(f)], title: failTitle(f), anchors });
  }
  return out;
}
