// A support standing in a window is the window's mullion (review round 2, R20, H284): the window is split there and
// loses only the support's square (the panel's width), drawn (studio/walls.ts `openingsOf`) and lit (studio/daylight.ts
// `apartmentLight`) so; the server places and counts its windows the same way (`window_auto.pieces`). Pure.
import type { XY } from "../design/model";

/** The parts of [g0, g1] along a facade line (`ax`, at `at`) that a support's square (`half` either side of its point
 *  on the outline) leaves free: a support standing in a window is its mullion (R20, H284; the server's
 *  `window_auto.pieces`). [[g0, g1]] when none stands in it. */
export function mullionParts(ax: "h" | "v", at: number, g0: number, g1: number, supports: readonly XY[] | undefined, half: number): [number, number][] {
  const cuts = (supports ?? [])
    .filter((p) => Math.abs((ax === "h" ? p[1] : p[0]) - at) < 1e-6)
    .map((p) => (ax === "h" ? p[0] : p[1]))
    .map((x) => [x - half, x + half] as [number, number])
    .filter(([c0, c1]) => c1 > g0 + 1e-9 && c0 < g1 - 1e-9)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let x = g0;
  for (const [c0, c1] of cuts) {
    if (c0 - x > 1e-6) out.push([x, c0]);
    x = Math.max(x, c1);
  }
  if (g1 - x > 1e-6) out.push([x, g1]);
  return out;
}
