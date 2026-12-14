// The door's automatic direction (AP60, H150): one rule for every place a door is drawn or its swing is used. A door
// opens into its room (`room`; the entrance into the apartment), hinged at the end of its opening nearer the room's
// corner along that wall, so the open leaf rests against the near wall and the door opens toward the larger part of the
// room. Measured inside the room the leaf opens into: from each end of the opening along the wall to where that wall
// of the room ends: a corner of the room, a free-standing wall meeting it from inside, an open piece (a room line, an
// open kitchen's side), the next door. The hinge goes to the end with the shorter stretch; a tie gives the plan's low
// end (`a`, the lower coordinate along the door's grid line in the plan, as the default of AP30).
// The odd cases (H150 defaults): an end where the room's wall stops without a wall the leaf can rest against (a
// re-entrant corner of an L-shaped room, where the room goes on round the corner; an open piece on the line; a corner
// whose other side is open, an open kitchen's side to its living room, or a door) counts after any end that stops at a
// wall (a corner, a wall meeting it, the next door), whatever their lengths; between two such ends the shorter again.
// Open pieces or another door drawn through the opening count only beside it. A door as wide as its wall: both
// stretches 0, the low end. A door that does not lie on one wall of its room (an entrance over two rooms, a plan the
// check names): the low end.
// The rule is geometric and frame-free: the editor calls it on the plan in grid units (`editor/doors.ts`), the canvas
// on the placed drawing in world metres (`canvasDraw.planDoors`), so both give the same end of the same door.
export type P = [number, number];
/** What stops a stretch of wall: `wall` a corner of the room or a wall meeting it (the leaf rests against it), `door`
 *  the next door, `open` an open piece, `turn` a re-entrant corner (the room goes on round it), `none` no wall found. */
export type Stop = "wall" | "door" | "open" | "turn" | "none";
export type End = { len: number; stop: Stop };
export type RuleIn = {
  /** the rings of the room the leaf opens into (its outer loops and holes, either orientation) */
  rings: P[][];
  /** the opening: `a` its plan-low end, `b` the other */
  a: P;
  b: P;
  /** the unit normal from the opening into the room */
  n: P;
  /** the other doors' openings (any room), the open pieces and the free-standing walls, as segments */
  doors: readonly [P, P][];
  open: readonly [P, P][];
  free: readonly [P, P][];
  /** one grid step in the units of the input (1 in grid units, the grid in metres) */
  unit: number;
};
export type RuleOut = { hinge: "low" | "high"; low: End; high: End };

/** Even-odd point in rings (as the canvas fills them). */
function inside(p: P, rings: readonly P[][]): boolean {
  let r = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i++) {
      const a = ring[i];
      const b = ring[j];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
    }
  return r;
}

const rank = (s: Stop) => (s === "wall" || s === "door" ? 0 : 1);

/** The automatic hinge of a door (AP60): which end of its opening, with the two stretches measured. */
export function autoHinge(x: RuleIn): RuleOut {
  const L = Math.hypot(x.b[0] - x.a[0], x.b[1] - x.a[1]);
  const none: RuleOut = { hinge: "low", low: { len: 0, stop: "none" }, high: { len: 0, stop: "none" } };
  if (!(L > 0)) return none;
  const tol = x.unit * 1e-3;
  const eps = x.unit * 0.25;
  const t = [(x.b[0] - x.a[0]) / L, (x.b[1] - x.a[1]) / L];
  const n = x.n;
  const T = (p: P) => (p[0] - x.a[0]) * t[0] + (p[1] - x.a[1]) * t[1];
  const U = (p: P) => (p[0] - x.a[0]) * n[0] + (p[1] - x.a[1]) * n[1];
  const at = (tt: number, uu: number): P => [x.a[0] + t[0] * tt + n[0] * uu, x.a[1] + t[1] * tt + n[1] * uu];
  const onLine = (p: P) => Math.abs(U(p)) < tol;
  // the room's boundary on the door's line with the room on the side of n: intervals, merged where they touch
  const ivs: [number, number][] = [];
  for (const ring of x.rings)
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % ring.length];
      if (!onLine(p) || !onLine(q)) continue;
      const lo = Math.min(T(p), T(q));
      const hi = Math.max(T(p), T(q));
      if (hi - lo < tol) continue;
      if (inside(at((lo + hi) / 2, eps), x.rings)) ivs.push([lo, hi]);
    }
  ivs.sort((u, v) => u[0] - v[0]);
  const runs: [number, number][] = [];
  for (const iv of ivs) {
    const last = runs[runs.length - 1];
    if (last && iv[0] <= last[1] + tol) last[1] = Math.max(last[1], iv[1]);
    else runs.push([iv[0], iv[1]]);
  }
  const run = runs.find((r) => r[0] <= tol && r[1] >= L - tol);
  if (!run) return none;
  // the stops on the line: other doors and open pieces (their intervals), free-standing walls meeting it from the room
  type S = { lo: number; hi: number; stop: Stop };
  const stops: S[] = [];
  const seg = (s: readonly [P, P], stop: Stop) => {
    if (!onLine(s[0]) || !onLine(s[1])) return;
    const lo = Math.min(T(s[0]), T(s[1]));
    const hi = Math.max(T(s[0]), T(s[1]));
    if (hi <= run[0] + tol || lo >= run[1] - tol) return;   // off the room's wall (at most touching its end)
    // the parts beside the opening (a run of open pieces drawn through the door, an entrance's other piece) count
    if (lo < -tol) stops.push({ lo, hi: Math.min(hi, 0), stop });
    if (hi > L + tol) stops.push({ lo: Math.max(lo, L), hi, stop });
  };
  for (const d of x.doors) seg(d, "door");
  for (const o of x.open) seg(o, "open");
  for (const f of x.free)
    for (const [e, o] of [[f[0], f[1]], [f[1], f[0]]] as [P, P][]) {
      if (!onLine(e) || U(o) < tol) continue;
      const te = T(e);
      if (te >= run[0] - tol && te <= run[1] + tol) stops.push({ lo: te, hi: te, stop: "wall" });
    }
  // the corners at the run's ends: re-entrant where the room goes on past the corner on its side of the line; open
  // where the room's boundary leaving the corner is an open piece (an open kitchen's side) or a door (the leaf would
  // stand in front of it), else a wall
  const onSeg = (q: P, s: readonly [P, P]) => {
    const dx = s[1][0] - s[0][0];
    const dy = s[1][1] - s[0][1];
    const l2 = dx * dx + dy * dy;
    if (!(l2 > 0)) return false;
    const k = ((q[0] - s[0][0]) * dx + (q[1] - s[0][1]) * dy) / l2;
    if (k < 0 || k > 1) return false;
    return Math.hypot(s[0][0] + k * dx - q[0], s[0][1] + k * dy - q[1]) < tol;
  };
  const corner = (tt: number, dir: number): Stop => {
    if (inside(at(tt + dir * eps, eps), x.rings)) return "turn";
    const m = at(tt, x.unit / 2);
    return x.open.some((o) => onSeg(m, o)) || x.doors.some((o) => onSeg(m, o)) ? "open" : "wall";
  };
  let low: End = { len: -run[0], stop: corner(run[0], -1) };
  let high: End = { len: run[1] - L, stop: corner(run[1], 1) };
  for (const s of stops) {
    if (s.hi <= tol && -s.hi < low.len + tol) low = -s.hi < low.len - tol || rank(s.stop) <= rank(low.stop) ? { len: Math.max(0, -s.hi), stop: s.stop } : low;
    if (s.lo >= L - tol && s.lo - L < high.len + tol) high = s.lo - L < high.len - tol || rank(s.stop) <= rank(high.stop) ? { len: Math.max(0, s.lo - L), stop: s.stop } : high;
  }
  low = { len: Math.max(0, low.len), stop: low.stop };
  high = { len: Math.max(0, high.len), stop: high.stop };
  const rl = rank(low.stop);
  const rh = rank(high.stop);
  const hinge = rh < rl || (rh === rl && high.len < low.len - tol) ? "high" : "low";
  return { hinge, low, high };
}
