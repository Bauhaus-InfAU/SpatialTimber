// Editing an outline on the plan (archive and layout, 2026-12-12): the outline a visitor draws, its wall kinds per
// segment, its corner points, the entrance zone, and fixed points on the facade that can be left out. Geometry in
// metres (drawing frame, y down), marks in screen px through `k` (metres per px). Inside <svg class="st-plan">.
import type { PointerEvent as ReactPointerEvent } from "react";
import { useMemo } from "react";
import { WALL_M, labelPoint, nearestEdge, outwardNormal, wallBand, wallThickness, windowWidth } from "./planGeom";
import type { KindOf, Pt, WallKind, WallSide } from "./planGeom";
import { PlanDoor, PlanLabel, PlanWalls, PlanWindow } from "./planDraw";
import type { PreviewPlan } from "./planDraw";
import { roomGroup, roomLabel } from "./plan";
import { num, withGerman } from "./lang";

const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const f = (v: number) => +v.toFixed(4);
const quad = (q: Pt[]) => "M" + q.map((p) => `${f(p[0])} ${f(p[1])}`).join("L") + "Z";

/** The entrance zone on an outline: on segment `seg`, from `t0` to `t1` metres along it (from its first point). */
export type OutlineEntrance = { seg: number; t0: number; t1: number };

/** An outline being edited (the archive's "match an outline"): each segment as a wall band of its kind (facade 0.35 m,
 *  the others 0.25 m, all in the wall ink; a corridor wall with a thin line along its middle, a core wall with a dashed one;
 *  clay stays for the selection and the entrance), on the outline as its centre
 *  line by default (`side`); a split tick across the band where the kind changes; the entrance zone as a clay band
 *  with a round handle at each end; the corners as clay dots (PlanPoints' look), shown only while `over` or with a
 *  selection (`corners`), the selected one ringed; `over` draws the whole outline in clay; the selected side a clay
 *  dashed line with running dashes and a white capsule handle across its middle (`onSideDown`); place its ContextMenu
 *  with `outlineSideMenu`. `bands={false}` (a plan placed inside, PlanPlaced): each segment as a 1.6 px line on
 *  the centre line instead of a band, dashed for a corridor, dotted for a core, so the plan's own walls show. Handlers get the index (and the pointer event, to start a drag in the app). */
export function PlanOutline({ points, kinds, k, side = "mid", bands = true, entrance, selectedSeg, selectedPoint, over = false, corners = "active", onPointDown, onSegClick, onEntranceDown, onSideDown }: {
  points: Pt[]; kinds: WallKind[]; k: number; side?: WallSide; bands?: boolean; entrance?: OutlineEntrance | null; selectedSeg?: number | null; selectedPoint?: number | null;
  /** The pointer is over the outline (the app hit-tests): the whole outline in clay, 3 px on its line, and the corners shown. */
  over?: boolean;
  /** When the corner dots show: "active" (default) only while `over` or with a selected side or corner, "always", "never". */
  corners?: "active" | "always" | "never";
  onPointDown?: (i: number, e: ReactPointerEvent<SVGElement>) => void; onSegClick?: (i: number) => void; onEntranceDown?: (end: 0 | 1, e: ReactPointerEvent<SVGElement>) => void;
  /** Pointer down on the selected side's handle (a capsule across its middle): the app drags the side. */
  onSideDown?: (i: number, e: ReactPointerEvent<SVGElement>) => void;
}) {
  const n = points.length;
  if (n < 2) return null;
  const seg = (i: number) => {
    const a = points[i], b = points[(i + 1) % n], d = sub(b, a), l = len(d) || 1, u = mul(d, 1 / l), nr = outwardNormal(points, i);
    const [o0, o1] = wallBand(wallThickness(kinds[i] ?? "facade"), side);
    const ext = Math.max(Math.abs(o0), Math.abs(o1)); // reach past the corner, so corners close
    const P = (s: number, o: number): Pt => add(add(a, mul(u, s)), mul(nr, o));
    return { a, b, l, u, nr, o0, o1, P, band: (s0: number, s1: number) => quad([P(s0, o0), P(s1, o0), P(s1, o1), P(s0, o1)]), ext };
  };
  const segs = points.map((_, i) => seg(i));
  const E = entrance && segs[entrance.seg] ? segs[entrance.seg] : null;
  return (
    <g className="st-outline">
      {!bands ? segs.map((s, i) => (
        <path key={"l" + i} className="st-outline-line" data-kind={kinds[i] ?? "facade"} d={`M${f(s.a[0])} ${f(s.a[1])}L${f(s.b[0])} ${f(s.b[1])}`}
          onClick={onSegClick ? () => onSegClick(i) : undefined} style={onSegClick ? { cursor: "pointer" } : undefined} />
      )) : segs.map((s, i) => (
        <path key={"b" + i} className="st-outline-band" data-kind={kinds[i] ?? "facade"} d={s.band(-s.ext, s.l + s.ext)}
          onClick={onSegClick ? () => onSegClick(i) : undefined} style={onSegClick ? { cursor: "pointer" } : undefined} />
      ))}
      {segs.map((s, i) => {
        const kd = kinds[i] ?? "facade";
        if (!bands || (kd !== "corridor" && kd !== "core")) return null;
        const m = (s.o0 + s.o1) / 2, a = s.P(0, m), b = s.P(s.l, m);
        return <path key={"m" + i} className="st-outline-mid" data-kind={kd} d={`M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`} />;
      })}
      {segs.map((s, i) => {
        const prev = (i - 1 + n) % n;
        if ((kinds[prev] ?? "facade") === (kinds[i] ?? "facade")) return null;
        const o = Math.max(s.o1, segs[prev].o1) + 4 * k, oi = Math.min(s.o0, segs[prev].o0) - 4 * k; // across both bands at the corner
        const a = add(s.a, mul(s.nr, oi)), b = add(s.a, mul(s.nr, o));
        return <path key={"t" + i} className="st-outline-split" d={`M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`} />;
      })}
      {over ? <path className="st-outline-over" d={"M" + points.map((p) => `${f(p[0])} ${f(p[1])}`).join("L") + "Z"} /> : null}
      {selectedSeg != null && segs[selectedSeg] ? (() => { // the selected side: a clay dashed line on its centre line, dashes running
        const s = segs[selectedSeg], m = (s.o0 + s.o1) / 2, a = s.P(0, m), b = s.P(s.l, m);
        return <path className="st-outline-active" d={`M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`} />;
      })() : null}
      {E && entrance ? (
        <g className="st-outline-entrance">
          <path className="st-outline-entr-band" d={E.band(Math.max(0, entrance.t0), Math.min(E.l, entrance.t1))} />
          {([0, 1] as const).map((end) => { const c = E.P(end ? entrance.t1 : entrance.t0, (E.o0 + E.o1) / 2); return <circle key={end} className="st-outline-entr-handle" cx={f(c[0])} cy={f(c[1])} r={5 * k} onPointerDown={onEntranceDown ? (e) => onEntranceDown(end, e) : undefined} />; })}
        </g>
      ) : null}
      {selectedSeg != null && segs[selectedSeg] ? (() => { // the selected side's drag handle: a white capsule across its middle
        const s = segs[selectedSeg], c = s.P(s.l / 2, side === "mid" ? 0 : (s.o0 + s.o1) / 2), ang = Math.atan2(s.u[1], s.u[0]) * 180 / Math.PI;
        const w = 30 * k, h = 10 * k, dir = Math.abs(s.u[0]) >= Math.abs(s.u[1]) ? "ns" : "ew";
        return <rect className="st-outline-side" data-dir={dir} x={f(c[0] - w / 2)} y={f(c[1] - h / 2)} width={f(w)} height={f(h)} rx={f(h / 2)}
          transform={`rotate(${f(ang)} ${f(c[0])} ${f(c[1])})`} onPointerDown={onSideDown ? (e) => onSideDown(selectedSeg, e) : undefined} />;
      })() : null}
      {corners === "always" || (corners === "active" && (over || selectedSeg != null || selectedPoint != null)) ? points.map((p, i) => (
        <g key={"p" + i} className="st-point st-outline-point" data-selected={i === selectedPoint ? "" : undefined} onPointerDown={onPointDown ? (e) => onPointDown(i, e) : undefined}>
          <circle className="st-point-hit" cx={f(p[0])} cy={f(p[1])} r={f(11 * k)} />
          {i === selectedPoint ? <circle className="st-point-sel" cx={f(p[0])} cy={f(p[1])} r={f(9.5 * k)} /> : null}
          <circle className="st-point-dot" cx={f(p[0])} cy={f(p[1])} r={f(5.5 * k)} />
        </g>
      )) : null}
    </g>
  );
}

/** Fixed points on the facade (the layout's partition points, where an inner wall may meet the facade): the visitor
 *  never moves or adds one, only leaves it out and uses it again. Used: a clay dot with a ring in the canvas colour, so
 *  it reads over the wall; left out (`off`): a hollow dashed ring, clearly off but still there to restore; hover grows
 *  it; `selected` adds a clay ring round it (open its ContextMenu: "Leave this point out" / "Use this point again"). */
export function PlanPoints({ points, k, selected, onSelect }: { points: { at: Pt; off?: boolean }[]; k: number; selected?: number | null; onSelect?: (i: number) => void }) {
  return (
    <g className="st-points">
      {points.map((p, i) => (
        <g key={i} className="st-point" data-off={p.off ? "" : undefined} data-selected={i === selected ? "" : undefined} onClick={onSelect ? () => onSelect(i) : undefined} style={onSelect ? { cursor: "pointer" } : undefined}>
          <circle className="st-point-hit" cx={f(p.at[0])} cy={f(p.at[1])} r={11 * k} />
          {i === selected ? <circle className="st-point-sel" cx={f(p.at[0])} cy={f(p.at[1])} r={9.5 * k} /> : null}
          <circle className="st-point-dot" cx={f(p.at[0])} cy={f(p.at[1])} r={5.5 * k} />
        </g>
      ))}
    </g>
  );
}

/** The menu entries for a fixed point (PlanPoints), for ContextMenu: leave it out, or use it again. */
export const POINT_ACTIONS = {
  leaveOut: { id: "leaveOut", label: "Leave this point out", icon: "pointRemove" },
  useAgain: { id: "useAgain", label: "Use this point again", icon: "pointAdd" },
} as const;
withGerman<{ label: string }>(POINT_ACTIONS.leaveOut, { label: "Diesen Punkt auslassen" });
withGerman<{ label: string }>(POINT_ACTIONS.useAgain, { label: "Diesen Punkt wieder verwenden" });

/** A plan to place: PreviewPlan plus its doors (`at` on the wall's centre line, `into` the room id it opens into). */
export type PlacedPlan = PreviewPlan & { doors?: { at: Pt; into: string; entrance?: boolean }[] };



/** A found interior placed inside a visitor's outline (archive, 2026-12-12), at level 1: its rooms (in their colours, or
 *  `fill` by id), walls by the outline's kinds (a room face whose wall's centre line lies on an outline segment takes
 *  that segment's kind; every other wall is inner), windows, doors, labels. `at` moves the plan into the outline's
 *  frame, `yUp` flips an engine's frame first. Draw `<PlanOutline bands={false}>` over it for the outline's kinds and
 *  handles. `half` is how far a room face lies inside the walls' centre lines (the archive's half panel). */
export function PlanPlaced({ plan, outline, kinds, k, at = [0, 0], yUp = false, fill, labels = true, half = WALL_M.halfPanel }: { plan: PlacedPlan; outline: Pt[]; kinds: WallKind[]; k: number; at?: Pt; yUp?: boolean; fill?: (roomId: string) => string | undefined; labels?: boolean; half?: number }) {
  const g = useMemo(() => {
    const D = (p: Pt): Pt => add(yUp ? [p[0], -p[1]] : [p[0], p[1]], at);
    const rooms = plan.rooms.map((r) => r.polygon.map(D));
    const kindAt = (p: Pt): WallKind | null => {
      let best: WallKind | null = null, bd = 0.06;
      outline.forEach((a, i) => { const b = outline[(i + 1) % outline.length], d = sub(b, a), l2 = d[0] * d[0] + d[1] * d[1] || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)), q = add(a, mul(d, t)), e = len(sub(p, q)); if (e < bd) { bd = e; best = kinds[i] ?? "facade"; } });
      return best;
    };
    const kindOf: KindOf = (_r, _e, p, n) => kindAt(add(p, mul(n, half))) ?? "inner";
    const byId = new Map(plan.rooms.map((r, i) => [r.id, i] as const));
    const doors = (plan.doors ?? []).flatMap((d) => {
      const ri = byId.get(d.into); if (ri === undefined) return [];
      const room = rooms[ri], c = D(d.at), e = nearestEdge(room, c), nrm = outwardNormal(room, e.i), kd = kindOf(ri, e.i, c, nrm) ?? "inner";
      return [{ room, at: c, band: wallBand(wallThickness(kd), "inner"), into: roomGroup(plan.rooms[ri].type), entrance: !!d.entrance }];
    });
    const windows = plan.rooms.flatMap((r, i) => (r.windows ?? []).map((c) => ({ room: rooms[i], centre: D(c), width: windowWidth(r.type) })));
    return { rooms, kindOf, doors, windows };
  }, [plan, outline, kinds, at, yUp, half]);
  return (
    <g className="st-placed">
      {plan.rooms.map((r, i) => { const fc = fill?.(r.id); return <path key={r.id} className="st-plan-room" data-room={roomGroup(r.type)} d={quad(g.rooms[i])} style={fc ? { fill: fc } : undefined} />; })}
      <PlanWalls rooms={g.rooms} kindOf={g.kindOf} />
      {g.windows.map((w, i) => <PlanWindow key={"w" + i} room={w.room} centre={w.centre} width={w.width} band={wallBand(WALL_M.facade, "inner")} />)}
      {g.doors.map((d, i) => <PlanDoor key={"d" + i} room={d.room} at={d.at} band={d.band} into={d.into} entrance={d.entrance} k={k} />)}
      {labels ? plan.rooms.map((r, i) => { const c = labelPoint(g.rooms[i]); return <PlanLabel key={"t" + r.id} x={c[0]} y={c[1]} room={g.rooms[i]} name={roomLabel(r.name, r.type)} group={roomGroup(r.type)} area={r.area !== undefined ? num(r.area, 1) : undefined} k={k} />; }) : null}
    </g>
  );
}

/** Where a selected side's ContextMenu goes: beside the side, never across it. Outside the outline when the menu (`menu`,
 *  px) fits in `view` ([x0, y0, x1, y1], metres) there, else on the inner side; `gap` px clear of the side's band.
 *  Returns the menu's top-left corner in metres (drawing frame) and which side it went to. */
export function outlineSideMenu(points: Pt[], i: number, k: number, menu: { w: number; h: number }, view: [number, number, number, number], gap = 12, reach = WALL_M.facade): { at: Pt; side: "out" | "in" } {
  const n = points.length, a = points[i], b = points[(i + 1) % n], d = sub(b, a), l = len(d) || 1, u = mul(d, 1 / l), nr = outwardNormal(points, i);
  const mid = add(a, mul(d, 0.5)), W = menu.w * k, H = menu.h * k;
  const place = (sgn: 1 | -1): Pt => {
    const half = Math.abs(nr[0]) * W / 2 + Math.abs(nr[1]) * H / 2, c = add(mid, mul(nr, sgn * (reach / 2 + gap * k + half)));
    let x = c[0] - W / 2, y = c[1] - H / 2;
    if (Math.abs(u[0]) >= Math.abs(u[1])) x = Math.min(Math.max(x, view[0]), view[2] - W); else y = Math.min(Math.max(y, view[1]), view[3] - H); // slide along the side only
    return [x, y];
  };
  const fits = (q: Pt) => q[0] >= view[0] && q[1] >= view[1] && q[0] + W <= view[2] && q[1] + H <= view[3];
  const out = place(1);
  return fits(out) ? { at: out, side: "out" } : { at: place(-1), side: "in" };
}
