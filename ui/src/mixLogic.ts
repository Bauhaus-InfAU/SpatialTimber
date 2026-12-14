// The target mix editor's rules (lifted from the studio's Mix tab, studio/mixTab.ts, unchanged in behaviour, so the
// studio can switch to them; orchestrator 2026-12-13): the share bar's dragged border (`dragBorder`, `pickBorder`), the
// shared m2 axis (`axisOf`), a dragged end or target (`rangeTo`), the capacity line (`capacityOf`, `grouped`) and the
// queue that changes the building at most once per animation frame (`frameQueue`). No React here. The shares' balancing
// (balanceShares, rebalanceShares) belongs to the apartment mix engine: the editor takes it as a prop, never a copy.

/** A type of the target mix, as the apartment mix engine's ApartmentType (structurally the same). */
export type MixType = { id: string; name: string; color?: string; share: number; locked?: boolean; minArea: number; targetArea: number; maxArea: number };
type ApartmentType = MixType;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** The places of the borders of the share bar, in % from its left end: border `k` lies after type `k`. */
export function borderPlaces(types: readonly Pick<ApartmentType, "share">[]): number[] {
  const out: number[] = [];
  let at = 0;
  for (let i = 0; i < types.length - 1; i++) {
    at += Math.max(0, types[i].share);
    out.push(r1(at));
  }
  return out;
}

/** The shares after border `k` (between type `k` and type `k + 1`) is dragged to `x` % of the bar, from the shares at
 *  the start of the drag. The border moves in whole percent. The side it moves into gives way: its unlocked types from
 *  the nearest outwards, each down to 0 before the next one gives; the nearest unlocked type on the other side takes the
 *  whole change. Locked types keep their share (a locked type beside the border moves with it). The sum stays what it
 *  was. With no unlocked type on one side the border stays where it is. Unchanged types keep their object. */
export function dragBorder<T extends MixType>(types: readonly T[], k: number, x: number): T[] {
  const n = types.length;
  if (k < 0 || k >= n - 1 || !Number.isFinite(x)) return types.slice();
  const shares = types.map((t) => Math.max(0, t.share));
  const at = shares.slice(0, k + 1).reduce((a, b) => a + b, 0);
  const d = Math.round(x - at);
  const left: number[] = [];
  for (let i = k; i >= 0; i--) if (!types[i].locked) left.push(i);
  const right: number[] = [];
  for (let i = k + 1; i < n; i++) if (!types[i].locked) right.push(i);
  if (!d || !left.length || !right.length) return types.slice();
  const [gain, lose] = d > 0 ? [left, right] : [right, left];
  let need = Math.min(Math.abs(d), lose.reduce((a, i) => a + shares[i], 0));
  if (need <= 1e-9) return types.slice();
  shares[gain[0]] += need;
  for (const i of lose) {
    const take = Math.min(shares[i], need);
    shares[i] -= take;
    need -= take;
    if (need <= 1e-9) break;
  }
  return types.map((t, i) => (Math.abs(shares[i] - t.share) < 1e-9 ? t : { ...t, share: r1(shares[i]) }));
}

/** The border a press at `x` % takes, of the borders within `tol` % of it: where several lie on one place (a type at
 *  0 %), the first move decides: to the left the first of them, to the right the last, so the empty type opens again on
 *  the side the pointer goes. `dir` 0 (no move yet): the nearest, the last of equals. Null: no border near. */
export function pickBorder(places: readonly number[], x: number, tol: number, dir: number): number | null {
  let best = Infinity;
  for (const p of places) best = Math.min(best, Math.abs(p - x));
  if (!(best <= tol)) return null;
  const near = places.map((p, k) => ({ p, k })).filter((b) => Math.abs(b.p - x) <= best + 1e-6);
  return dir < 0 ? near[0].k : near[near.length - 1].k;
}

/** The shared m2 axis of the rows: from below the smallest minimum to above the largest maximum, in steps of 20 m2 (40
 *  over a wide span); `at` the place of an area from 0 (left) to 1 (right), clamped. */
export type Axis = { lo: number; hi: number; ticks: number[]; at: (v: number) => number; of: (t: number) => number };
export function axisOf(types: readonly Pick<ApartmentType, "minArea" | "maxArea" | "targetArea">[]): Axis {
  const xs = types.flatMap((t) => [t.minArea, t.maxArea, t.targetArea]).filter((v) => Number.isFinite(v));
  const mn = xs.length ? Math.min(...xs) : 20;
  const mx = xs.length ? Math.max(...xs) : 120;
  const lo = Math.max(0, Math.floor((mn - 5) / 20) * 20);
  let hi = Math.ceil((mx + 5) / 20) * 20;
  if (hi <= lo) hi = lo + 20;
  const step = hi - lo > 160 ? 40 : 20;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
  const at = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  const of = (t: number) => lo + Math.max(0, Math.min(1, t)) * (hi - lo);
  return { lo, hi, ticks, at, of };
}

/** One of a type's three areas dragged or typed to `v` m2 (whole m2): the minimum between 1 and the target, the maximum
 *  at least the target, the target between the minimum and the maximum. */
export type AreaEnd = "minArea" | "targetArea" | "maxArea";
export function rangeTo(t: Pick<ApartmentType, "minArea" | "maxArea" | "targetArea">, end: AreaEnd, v: number): Partial<ApartmentType> {
  const x = Math.round(Number.isFinite(v) ? v : t[end]);
  if (end === "minArea") return { minArea: Math.max(1, Math.min(t.targetArea, x)) };
  if (end === "maxArea") return { maxArea: Math.max(t.targetArea, x) };
  return { targetArea: Math.max(t.minArea, Math.min(t.maxArea, x)) };
}

/** 1092 as "1,092". */
export const grouped = (v: number): string => {
  const s = String(Math.round(v));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

/** The capacity line from the numbers the app already computes (`prepare`): the roof, the gross floor area of the
 *  storeys, the area left for apartments (less cores and corridor), the apartments the mix gives. */
export type Capacity = { roof: number; floors: number; gross: number; net: number; units: number };
export function capacityOf(footprintArea: number, floors: number, netArea: number, totalUnits: number): Capacity {
  return { roof: footprintArea, floors, gross: footprintArea * floors, net: netArea, units: totalUnits };
}

/** A queue for a drag: `push` keeps the newest change and applies it at the next frame, so however many pointer moves
 *  come in a frame the building changes (and the mix is computed) once; `flush` applies a waiting change now (the
 *  pointer let go); `drop` forgets it. `schedule` is the browser's requestAnimationFrame. */
export function frameQueue(schedule: (cb: () => void) => unknown, cancel?: (id: unknown) => void) {
  let pending: (() => void) | null = null;
  let id: unknown = null;
  const run = () => {
    id = null;
    const f = pending;
    pending = null;
    f?.();
  };
  return {
    push(f: () => void) {
      pending = f;
      if (id === null) id = schedule(run) ?? true;
    },
    flush() {
      if (id !== null && cancel) cancel(id);
      run();
    },
    drop() {
      if (id !== null && cancel) cancel(id);
      id = null;
      pending = null;
    },
    get waiting() {
      return pending !== null;
    },
  };
}
