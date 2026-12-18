// Plan drawing components, by the plan drawing rules (README "Plan drawing", PLAN_SPEC.md). Geometry in metres, lines and text in screen
// pixels: strokes use non-scaling-stroke (styles/plan.css), text and marks take `k`, the metres per screen pixel
// (planK(cellPx)). Use inside <svg class="st-plan">, in this order: rooms, PlanWalls, windows, doors, furniture, free
// areas, labels, selection, dimensions.
import { useId, useMemo } from "react";
import type { ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { DOOR_DRAWN_M, inkOn, roomGroup, aptType } from "./plan";
import { getLang, num, texts, useTexts } from "./lang";

const T = texts({
  served: ["carries a wall", "trägt eine Wand"], unserved: ["no wall on it", "keine Wand darauf"], awkward: ["wall off its line", "Wand neben der Achse"],
  model: ["the structure model", "das Tragwerksmodell"],
  long: [(m: string) => `${m} m too long`, (m: string) => `${m} m zu lang`], deep: [(m: string) => `${m} m too deep`, (m: string) => `${m} m zu tief`],
  tooLarge: [(model: string, over: string, a: string, b: string) => `Too large for ${model}: ${over} (at most ${a} × ${b} m)`, (model: string, over: string, a: string, b: string) => `Zu groß für ${model}: ${over} (höchstens ${a} × ${b} m)`],
  support: ["support point", "Auflagerpunkt"], apartments: ["Apartments", "Wohnungen"], columns: ["Columns", "Stützen"],
});
import { PlanRooms } from "./rooms0";
import type { RoomGroup } from "./plan";
import { WALL_M, corePlan, pointInPolygon, doorShape, gridTicks, insetPolygon, isExteriorAt, kindFromRuns, labelPoint, outwardNormal, wallThickness, windowWidth, openSides, planWalls, planWeights, ringsPath, wallBand, wallLayers, wallOutline, windowDetail, windowShape } from "./planGeom";
import type { CoreType, KindOf, KindRun, Pt, WallKind, WallOpts } from "./planGeom";

/** Line widths in screen px (rule 1); plan.css applies them, these are for canvases and custom marks. */
export const PLAN_LINE_PX = { furniture: 1.1, furnitureDetail: 0.7, doorLeaf: 1.6, doorSwing: 1, entranceLeaf: 2, entranceSwing: 0.8, glass: 0.8, dim: 0.8, grid: 1, selected: 2.5, aptOutline: 1.5, halo: 3 } as const;

/** Text sizes in screen px (rule 7 and 10): room name, score, area, dimension. */
export const PLAN_TEXT_PX = { name: 12, score: 11.5, area: 10, dim: 10 } as const;
/** The room label's size by level, a factor on PLAN_TEXT_PX (PlanLabel `size`): at level 3 the plan is drawn at 128 px a
 *  metre and more, and the labels grow with it, so they stay readable. */
export const PLAN_LABEL_SIZE = { 0: 1, 1: 1, 2: 1, 3: 1.35 } as const;

const pts = (p: Pt[]) => "M" + p.map((q) => `${+q[0].toFixed(4)} ${+q[1].toFixed(4)}`).join("L") + "Z";

/** The hatches for free areas (rule 6), for an apartment with no interior yet (PlanEmpty) and the studio's no-design
 *  hatch (PlanApartment `empty`: 7 px at 45 degrees, mute lines on paper) and the clay hatch of a measure's poor part
 *  (st-plan-hatch-bad: no daylight, no outside wall, the hall); put once in the svg.
 *  `k` metres per screen px. */
export function PlanDefs({ k }: { k: number }) {
  const s = 6 * k;
  return (
    <defs>
      <pattern id="st-plan-hatch" patternUnits="userSpaceOnUse" width={s} height={s} patternTransform="rotate(45)">
        <line className="st-plan-hatch-line" x1={0} y1={0} x2={0} y2={s} />
      </pattern>
      <pattern id="st-plan-hatch-empty" patternUnits="userSpaceOnUse" width={9 * k} height={9 * k} patternTransform="rotate(-45)">
        <rect className="st-plan-empty-bg" x={0} y={0} width={9 * k} height={9 * k} />
        <line className="st-plan-empty-line" x1={0} y1={0} x2={0} y2={9 * k} />
      </pattern>
      <pattern id="st-plan-hatch-bad" patternUnits="userSpaceOnUse" width={6 * k} height={6 * k} patternTransform="rotate(45)">
        <line className="st-plan-bad-line" x1={0} y1={0} x2={0} y2={6 * k} />
      </pattern>
      <pattern id="st-plan-hatch-nodesign" patternUnits="userSpaceOnUse" width={7 * k} height={7 * k} patternTransform="rotate(45)">
        <rect className="st-plan-nodesign-bg" x={0} y={0} width={7 * k} height={7 * k} />
        <line className="st-plan-nodesign-line" x1={0} y1={0} x2={0} y2={7 * k} />
      </pattern>
    </defs>
  );
}

/** The walls as filled shapes: facade 0.35 m, apartment boundary (party, core,
 *  corridor) 0.25 m, inner 0.15 m, each from the room's face outward by default. Kinds come from `kindOf` where known
 *  (kindFromRuns(case.walls) for archive plans); elsewhere an edge with no other room within 0.25 m outward is a facade
 *  and the rest inner. The sides say which face of the wall a room's edge is (for rooms traced over an image).
 *  `selected` is a run id to outline; `onSelect` makes the runs clickable (the app's wall tool).
 *  `detail="buildup"` (level 3, the studio's closest zoom; needs `k`): the CLT panels hatched, a facade's insulation white
 *  with its wave and its cladding a light band, an apartment boundary's two fire linings dotted, the 0.625 m grid as short ticks on the rooms' faces (`ticks`, from
 *  `gridOrigin`), the cut's outline heaviest round them all; pass the door and window `openings` (doorShape .opening,
 *  windowDetail .opening) so the outline turns at the jambs. Open sides (rooms touching) get no wall: draw
 *  PlanOpenSides. `under` is drawn over the layers and under the cut: the windows' paper at level 3 (PlanWindow
 *  part="paper"), so the cut's heavy line stays whole at the jambs. `centreLines`: the rooms are given on their walls'
 *  centre lines, touching (as an engine gives apartments; mix, 2026-12-12): each edge's kind is read there (`kindOf`,
 *  else a facade where no room touches it and a party wall where one does), each edge is brought in by half its wall's
 *  thickness, and the walls are drawn from those faces. PLAN_SPEC.md has every element of every level. */
export function PlanWalls(props: { rooms: Pt[][]; selected?: string | null; onSelect?: (id: string, kind: string) => void; detail?: "solid" | "buildup"; k?: number; openings?: Pt[][]; ticks?: boolean; gridOrigin?: Pt; under?: ReactNode; centreLines?: boolean } & WallOpts) {
  const { centreLines, rooms: rooms0, kindOf: kindOf0 } = props;
  const faced = useMemo(() => {
    if (!centreLines) return null;
    const kinds: WallKind[][] = rooms0.map((p, ri) => p.map((a, ei) => {
      const b = p[(ei + 1) % p.length], mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = outwardNormal(p, ei);
      return kindOf0?.(ri, ei, mid, n) ?? (isExteriorAt(rooms0, ri, mid, n, 0.05) ? "facade" : "party");
    }));
    const t = { facade: props.facade ?? props.outer, boundary: props.boundary, inner: props.inner };
    const rooms = rooms0.map((p, ri) => insetPolygon(p, kinds[ri].map((kd) => wallThickness(kd, t) / 2)));
    const kindOf: KindOf = (ri, ei) => kinds[ri]?.[ei] ?? null;
    return { rooms, kindOf };
  }, [centreLines, rooms0, kindOf0, props.facade, props.outer, props.boundary, props.inner]);
  return <PlanWallsFaced {...props} rooms={faced?.rooms ?? rooms0} kindOf={faced?.kindOf ?? kindOf0} />;
}
function PlanWallsFaced({ rooms, selected, onSelect, detail = "solid", k, openings, ticks = true, gridOrigin, under, centreLines: _c, ...opts }: { rooms: Pt[][]; selected?: string | null; onSelect?: (id: string, kind: string) => void; detail?: "solid" | "buildup"; k?: number; openings?: Pt[][]; ticks?: boolean; gridOrigin?: Pt; under?: ReactNode; centreLines?: boolean } & WallOpts) {
  const { facade, boundary, inner, outer, facadeSide, boundarySide, innerSide, outerSide, kindOf, probe, step } = opts;
  const deps = [rooms, facade, boundary, inner, outer, facadeSide, boundarySide, innerSide, outerSide, kindOf, probe, step];
  const o: WallOpts = { facade, boundary, inner, outer, facadeSide, boundarySide, innerSide, outerSide, kindOf, probe, step };
  const shapes = useMemo(() => planWalls(rooms, o), deps); // eslint-disable-line react-hooks/exhaustive-deps
  const build = detail === "buildup";
  const layers = useMemo(() => (build ? wallLayers(rooms, o) : []), [build, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  const cut = useMemo(() => (build ? wallOutline(shapes, openings) : null), [build, shapes, openings]);
  const tk = useMemo(() => (build && ticks ? gridTicks(rooms, openings, gridOrigin) : []), [build, ticks, rooms, openings, gridOrigin]);
  const id = useId().replace(/:/g, "");
  const sel = selected ? shapes.find((x) => x.id === selected) : undefined;
  if (build) {
    // the studio's closest zoom (PlanSvg WallsSvg, planWeights): the cut heaviest, the layers' outlines thin, the CLT hatch
    // and the insulation's wave lightest; screen px at ppm = 1 / k px a metre
    const kk = k ?? 0.015, ppm = 1 / kk, w = planWeights(ppm), sp = Math.max(3 * kk, 0.03);
    const of = (l: string) => layers.filter((x) => x.layer === l);
    return (
      <g className="st-plan-walls buildup">
        <defs>
          <pattern id={`${id}clt`} patternUnits="userSpaceOnUse" width={sp} height={sp} patternTransform="rotate(45)">
            <rect className="st-plan-clt-bg" width={sp} height={sp} />
            <line className="st-plan-clt-line" x1={0} y1={0} x2={0} y2={sp} strokeWidth={w.light} />
          </pattern>
          <pattern id={`${id}fire`} patternUnits="userSpaceOnUse" width={sp} height={sp}>
            <rect className="st-plan-fire-bg" width={sp} height={sp} />
            <circle className="st-plan-fire-dot" cx={sp / 2} cy={sp / 2} r={Math.max(0.6 * kk, 0.004)} />
          </pattern>
        </defs>
        {of("cladding").map((x) => <path key={"c" + x.id} className="st-plan-clad" data-kind={x.kind} fillRule="evenodd" d={ringsPath(x.rings)} strokeWidth={w.div} />)}
        {of("insulation").map((x) => <path key={"i" + x.id} className="st-plan-ins" data-kind={x.kind} fillRule="evenodd" d={ringsPath(x.rings)} strokeWidth={w.div} />)}
        {of("insulation").map((x) => (x.wave ? <path key={"w" + x.id} className="st-plan-ins-wave" d={x.wave} strokeWidth={w.light} /> : null))}
        {of("fire").map((x) => <path key={"f" + x.id} className="st-plan-fire" data-kind={x.kind} fillRule="evenodd" d={ringsPath(x.rings)} fill={`url(#${id}fire)`} strokeWidth={w.div} />)}
        {of("panel").map((x) => (
          <path key={"p" + x.id} className={"st-plan-clt" + (onSelect ? " pickable" : "")} data-kind={x.kind} fillRule="evenodd" d={ringsPath(x.rings)} fill={`url(#${id}clt)`} strokeWidth={w.div}
            onClick={onSelect ? (e) => { e.stopPropagation(); onSelect(x.id, x.kind); } : undefined} />
        ))}
        {under}
        {tk.length ? <path className="st-plan-tick" d={tk.map(([a, b]) => `M${+a[0].toFixed(4)} ${+a[1].toFixed(4)}L${+b[0].toFixed(4)} ${+b[1].toFixed(4)}`).join("")} strokeWidth={w.div} /> : null}
        {cut !== null ? <path className="st-plan-cut" d={cut} strokeWidth={w.cut} />
          : shapes.map((x) => <path key={"o" + x.id} className="st-plan-cut" fillRule="evenodd" d={ringsPath(x.rings)} strokeWidth={w.cut} />)}
        {sel ? <path className="st-plan-selected" fillRule="evenodd" d={ringsPath(sel.rings)} /> : null}
      </g>
    );
  }
  return (
    <g className="st-plan-walls">
      {shapes.map((x) => (
        <path key={x.id} className={"st-plan-wallfill" + (onSelect ? " pickable" : "")} data-kind={x.kind} data-exterior={x.exterior ? "" : undefined} fillRule="evenodd" d={ringsPath(x.rings)}
          onClick={onSelect ? (e) => { e.stopPropagation(); onSelect(x.id, x.kind); } : undefined} />
      ))}
      {sel ? <path className="st-plan-selected" fillRule="evenodd" d={ringsPath(sel.rings)} /> : null}
    </g>
  );
}

/** The open sides of a plan: where two rooms touch with no wall between them (an
 *  open kitchen and its living room), a dashed line in gray, 1.1 px, 4 / 3 px. Draw after the walls. */
export function PlanOpenSides({ rooms }: { rooms: Pt[][]; k?: number }) {
  const segs = useMemo(() => openSides(rooms), [rooms]);
  if (!segs.length) return null;
  return <path className="st-plan-openside" d={segs.map(([p, q]) => `M${+p[0].toFixed(4)} ${+p[1].toFixed(4)}L${+q[0].toFixed(4)} ${+q[1].toFixed(4)}`).join("")} />;
}

/** A window (rule 3): an opening through the exterior wall in the canvas colour with two glass lines (levels 1 and 2).
 *  `centre` is the archive's point; `width` defaults by room type with windowWidth(). `band` is the outer wall's,
 *  wallBand(outer, side). `detail="cut"` (level 3, needs `k`; the studio's): cut at 1.1 m through the window, the frame at
 *  each jamb and the glass between in the thin weight, the sill board, the frame's bottom member and the outside sill seen
 *  below in the lightest; give windowDetail(...).opening to PlanWalls `openings`, and draw it in two parts: `part="paper"`
 *  inside PlanWalls `under`, `part="lines"` after the walls. */
export function PlanWindow({ room, centre, width, band = wallBand(WALL_M.outer, "inner"), detail = "plain", k, part = "all" }: { room: Pt[]; centre: Pt; width: number; band?: [number, number]; detail?: "plain" | "cut"; k?: number; part?: "paper" | "lines" | "all" }) {
  if (detail === "cut") {
    const d = windowDetail(room, centre, width, band), w = planWeights(1 / (k ?? 0.01));
    const seg = (p: [Pt, Pt]) => `M${+p[0][0].toFixed(4)} ${+p[0][1].toFixed(4)}L${+p[1][0].toFixed(4)} ${+p[1][1].toFixed(4)}`;
    return (
      <g className="st-plan-window-g cut">
        {part !== "lines" ? <path className="st-plan-window" d={pts(d.paper)} /> : null}
        {part !== "paper" ? <>
          <path className="st-plan-win-seen" d={d.seen.map(seg).join("")} strokeWidth={w.light} />
          <path className="st-plan-win-frame" d={d.frames.map(pts).join("")} strokeWidth={w.div} />
          <path className="st-plan-win-glass" d={seg(d.glass)} strokeWidth={Math.max(1.1, w.div)} />
        </> : null}
      </g>
    );
  }
  const w = windowShape(room, centre, width, band);
  return (
    <g className="st-plan-window-g">
      <path className="st-plan-window" d={pts(w.opening)} />
      {w.glass.map(([a, b], i) => <line key={i} className="st-plan-glass" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />)}
    </g>
  );
}

/** A door (rule 4): the opening as deep as the wall in the floor colour of `into` (the room it opens into), the leaf
 *  from the hinge and the quarter swing dashed. `entrance` (the apartment's entrance: a door on an exterior wall) draws
 *  it in the entrance colour, 1.00 m wide by default, with a small arrow outside pointing in. `floor` overrides the
 *  opening's fill (a room shown in a measure's colour). `k` metres per px. */
export function PlanDoor({ room, at, band, into, floor, entrance = false, width, hinge = "start", k }: { room: Pt[]; at: Pt; band: [number, number]; into?: RoomGroup | string; floor?: string; entrance?: boolean; width?: number; hinge?: "start" | "end"; k: number }) {
  const w = width ?? (entrance ? DOOR_DRAWN_M.entrance : DOOR_DRAWN_M.door);
  const d = doorShape(room, at, w, band, hinge);
  const group = into === undefined ? undefined : (into as string) in GROUPS ? (into as RoomGroup) : roomGroup(into);
  const cls = entrance ? " entrance" : "";
  let arrow: ReactNode = null;
  if (entrance) {
    const n = d.normal, t: Pt = [-n[1], n[0]], s = 7 * k, o = band[1] + 6 * k;
    const tip: Pt = [d.middle[0] + n[0] * o, d.middle[1] + n[1] * o];
    const back: Pt = [tip[0] + n[0] * s, tip[1] + n[1] * s];
    arrow = <path className="st-plan-entrance-arrow" d={pts([tip, [back[0] + t[0] * s * 0.6, back[1] + t[1] * s * 0.6], [back[0] - t[0] * s * 0.6, back[1] - t[1] * s * 0.6]])} />;
  }
  return (
    <g className="st-plan-door-g">
      <path className="st-plan-gap" data-room={group} d={pts(d.opening)} style={floor ? { fill: floor } : undefined} />
      <line className={"st-plan-door-leaf" + cls} x1={d.leaf[0][0]} y1={d.leaf[0][1]} x2={d.leaf[1][0]} y2={d.leaf[1][1]} />
      <path className={"st-plan-door-swing" + cls} d={d.swing} />
      {arrow}
    </g>
  );
}
const GROUPS: Record<string, true> = { living: true, studio: true, bedroom: true, children: true, kitchen: true, "open-kitchen": true, bathroom: true, wc: true, corridor: true, core: true, other: true };

/** The width free for a label at (x, y) inside `room`: the room's span along the horizontal line through the point. */
function spanAt(room: Pt[], x: number, y: number): number {
  const xs: number[] = [];
  for (let i = 0; i < room.length; i++) {
    const a = room[i], b = room[(i + 1) % room.length];
    if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
  }
  xs.sort((p, q) => p - q);
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i] <= x && x <= xs[i + 1]) return xs[i + 1] - xs[i];
  return Infinity;
}
/** About how wide a name is set in Inter at `size` (a little generous, so a label rather wraps than touches a wall). */
const textWidth = (s: string, size: number) => s.length * 0.58 * size;
/** A room's name fitted to `free` (PLAN_SPEC rule 7a): on one line if it fits; else on two lines, broken at a space
 *  ("Wohn- und | Schlafraum"); else made smaller, down to 75 %. Returns the lines and the factor on the font size. */
export function fitRoomName(name: string, size: number, free: number): { lines: string[]; scale: number } {
  if (!(free < Infinity) || textWidth(name, size) <= free) return { lines: [name], scale: 1 };
  const words = name.split(" ");
  let lines = [name], wide = textWidth(name, size);
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")], w = Math.max(...two.map((s) => textWidth(s, size)));
    if (w < wide) { lines = two; wide = w; }
  }
  return { lines, scale: wide <= free ? 1 : Math.max(0.75, free / wide) };
}

/** A room's label (rule 7): its name, plain, and a second line with the score in a small badge filled from the ramp
 *  (`scoreFill`, e.g. rampColour) and the area beside it. A 3 px halo in the room's floor colour keeps it readable over
 *  furniture (`floor` overrides it, for a room shown in a measure's colour). A corridor shows its name only, muted.
 *  `k` metres per px; (x, y) the label's centre. `room` (the room's outline): a name wider than the room wraps onto two
 *  lines and then shrinks (fitRoomName, PLAN_SPEC rule 7a); without it the name stays on one line. */
export function PlanLabel({ x, y, name, group, area, score, scoreFill, floor, k: k0, size = 1, room }: { x: number; y: number; name: string; group: RoomGroup; area?: string; score?: string; scoreFill?: string; floor?: string; k: number; size?: number; room?: Pt[] }) {
  const k = k0 * size; // `size` scales the whole label: PLAN_LABEL_SIZE[level]
  const T = PLAN_TEXT_PX, halo = PLAN_LINE_PX.halo * k;
  const quiet = group === "corridor" || group === "core";
  const second = !quiet && (score !== undefined || area !== undefined);
  const fitted = fitRoomName(name, T.name * k, room ? spanAt(room, x, y) - 2 * PLAN_LINE_PX.halo * k - 8 * k : Infinity);
  const nameSize = T.name * k * fitted.scale, lineH = nameSize * 1.12, extra = (fitted.lines.length - 1) * lineH;
  const nameY = (second ? y - 7 * k : y) - extra / 2;
  const badgeW = score !== undefined ? (score.length * 0.62 * T.score + 8) * k : 0, badgeH = 16 * k;
  const areaW = area !== undefined ? (area.length + 3) * 0.6 * T.area * k : 0;
  const gap = score !== undefined && area !== undefined ? 6 * k : 0;
  const x0 = x - (badgeW + gap + areaW) / 2, ly = y + 10 * k + extra / 2;
  const halo_ = floor ? { stroke: floor, fill: inkOn(floor) } : undefined;
  return (
    <g className="st-plan-tag">
      <text className={"st-plan-name" + (quiet ? " quiet" : "")} data-room={group} x={x} y={nameY} fontSize={nameSize} strokeWidth={halo} style={halo_}>
        {fitted.lines.length === 1 ? name : fitted.lines.map((s, i) => <tspan key={i} x={x} dy={i ? lineH : 0}>{s}</tspan>)}
      </text>
      {second && score !== undefined ? (
        <g>
          <rect className="st-plan-badge" x={x0} y={ly - badgeH / 2} width={badgeW} height={badgeH} rx={4 * k} style={scoreFill ? { fill: scoreFill } : undefined} />
          <text className="st-plan-score" x={x0 + badgeW / 2} y={ly} fontSize={T.score * k}>{score}</text>
        </g>
      ) : null}
      {second && area !== undefined ? <text className="st-plan-size" data-room={group} x={x0 + badgeW + gap + areaW / 2} y={ly} fontSize={T.area * k} strokeWidth={halo} style={halo_}>{area} m²</text> : null}
    </g>
  );
}

/** A length in metres as the studio writes it: to the centimetre, a half centimetre as a raised 5 (16.87⁵). Returns the
 *  figure and whether the raised 5 follows. */
export function planDimParts(v: number): [string, boolean] {
  const s = v.toFixed(3), c = (x: string) => (getLang() === "de" ? x.replace(".", ",") : x);
  return s.endsWith("5") ? [c(s.slice(0, -1)), true] : [c(v.toFixed(2)), false];
}

/** An overall dimension outside the plan (rule 10): a line from a to b with its length, `offset` px away on the left of
 *  a to b. `variant` "plan" (levels 1 to 3): 0.8 px with slashed ends, mono 10 px; "outline" (level 0, the studio's
 *  subdivision canvas): 1 px gray with square ticks, sans 600 11 px. Half centimetres as a raised 5. `k` metres per px. */
export function PlanDimension({ a, b, offset = 18, k, variant = "plan" }: { a: Pt; b: Pt; offset?: number; k: number; variant?: "plan" | "outline" }) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, n: Pt = [dy / l, -dx / l], u: Pt = [dx / l, dy / l];
  const o = offset * k, t = (variant === "outline" ? 5 : 4) * k;
  const p = (q: Pt, s: number): Pt => [q[0] + n[0] * s, q[1] + n[1] * s];
  const A = p(a, o), B = p(b, o), m = p([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], o + 8 * k);
  const f = (q: Pt) => `${+q[0].toFixed(4)} ${+q[1].toFixed(4)}`;
  // ends: square ticks across the line, or slashes at 45 degrees
  const tick = (Q: Pt) => { const d: Pt = variant === "outline" ? [n[0] * t, n[1] * t] : [(n[0] + u[0]) * t * 0.75, (n[1] + u[1]) * t * 0.75]; return `M${f([Q[0] - d[0], Q[1] - d[1]])}L${f([Q[0] + d[0], Q[1] + d[1]])}`; };
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const up = ang > 90 || ang < -90 ? ang + 180 : ang;
  const [fig, half] = planDimParts(l), fs = (variant === "outline" ? 11 : PLAN_TEXT_PX.dim) * k;
  return (
    <g className={"st-plan-dimension" + (variant === "outline" ? " outline" : "")}>
      <path className="st-plan-dim" d={`M${f(A)}L${f(B)}${tick(A)}${tick(B)}`} />
      <text className="st-plan-dim-num" x={m[0]} y={m[1]} fontSize={fs} transform={`rotate(${up} ${m[0]} ${m[1]})`} dominantBaseline="middle">
        {fig}{half ? <tspan dy={-fs * 0.35} fontSize={fs * 0.7}>5</tspan> : null}
      </text>
    </g>
  );
}

// ---------- levels 0 and 1, the studio's look ----------

const rectD = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;

/** An apartment at level 0 (the subdivision): its type colour at 55 % over the canvas inside a 1.5 px outline on the
 *  walls' centre lines, the type in bold and the area under it at its centre. No wall thickness at this level. Draw the
 *  common parts first (a path with class st-plan-common, PlanCore), then the apartments, entrances, PlanHandles, the
 *  PlanFloorTag and the outline dimensions (PlanDimension variant "outline"). Entrances: PlanDoor inside a
 *  <g className="st-plan-l0">, which draws them as a thin leaf and swing only. */
export function PlanApartment({ x = 0, y = 0, w = 0, h = 0, points, rings, at, type, area, k, label = true, outline = true, empty = false }: { x?: number; y?: number; w?: number; h?: number; points?: Pt[]; rings?: Pt[][]; at?: Pt; type: string; area?: string; k: number; label?: boolean; outline?: boolean; empty?: boolean }) {
  const shapes = rings ?? (points ? [points] : null);
  const [cx, cy] = at ?? (shapes ? labelPoint(shapes[0]) : [x + w / 2, y + h / 2]);
  const a = area ?? (shapes ? "" : num(w * h, 1));
  return (
    <g className="st-plan-apt-g" data-filled={outline ? undefined : ""} data-empty={empty ? "" : undefined}>
      {shapes ? <path className="st-plan-apt" data-type={type} d={shapes.map(pts).join("")} /> : <rect className="st-plan-apt" data-type={type} x={x} y={y} width={w} height={h} />}
      {label ? <>
        <text className="st-plan-apt-type" x={cx} y={cy - 7 * k} fontSize={13 * k}>{aptType(type)}</text>
        {a ? <text className="st-plan-apt-area" x={cx} y={cy + 9 * k} fontSize={11 * k}>{a} m²</text> : null}
      </> : null}
    </g>
  );
}

/** The core in clay at every level, with the studio's plan of its stair and lift (corePlan: Type 1 "stair-wrap", an
 *  L-stair round one lift; Type 2 "twin-lift", a lift, a hall and a straight two-flight stair; by default the type that
 *  fits its proportions). `entry` is the side the corridor is on. The outline over a clay tint at level 0; at level 1 and
 *  on the core is a room in `--st-plan-core`: pass `outline={false}`. `k` metres per px (the walking line's start). */
export function PlanCore({ x, y, w, h, outline = true, entry = "bottom", type, k = 0.02, selected = false, onHandleDown }: { x: number; y: number; w: number; h: number; outline?: boolean; entry?: "top" | "bottom" | "left" | "right"; type?: CoreType; k?: number; selected?: boolean; onHandleDown?: (end: 0 | 1, e: ReactPointerEvent<SVGRectElement>) => void }) {
  // `selected` (the Mix, 2026-12-13): the selected outline's look, the running clay dash round the core, and a white
  // capsule on each end across the corridor, to drag the core along it (cursor ew or ns; `onHandleDown` with the end).
  const along: "x" | "y" = entry === "top" || entry === "bottom" ? "x" : "y";
  const cw = 10 * k, ch = 30 * k;
  const els = useMemo(() => corePlan(x, y, w, h, entry, type), [x, y, w, h, entry, type]);
  const d = (kinds: string[]) => els.filter((e) => kinds.includes(e.kind)).map((e) => "M" + e.points.map((p) => `${+p[0].toFixed(4)} ${+p[1].toFixed(4)}`).join("L") + (e.closed ? "Z" : "")).join("");
  const start = els.find((e) => e.kind === "start")?.points[0];
  return (
    <g className="st-plan-core">
      {outline ? <path className="st-plan-core-box" d={rectD(x, y, w, h)} /> : null}
      <path className="st-plan-core-line" d={d(["line"])} />
      <path className="st-plan-lift" d={d(["shaft"])} />
      <path className="st-plan-core-cross" d={d(["cross"])} />
      <path className="st-plan-core-door" d={d(["door"])} />
      <path className="st-plan-walk" d={d(["walk"])} />
      {start ? <circle className="st-plan-walk-start" cx={start[0]} cy={start[1]} r={2.5 * k} /> : null}
      {selected ? <>
        <path className="st-outline-active" d={rectD(x, y, w, h)} />
        {([0, 1] as const).map((end) => {
          const c: Pt = along === "x" ? [end ? x + w : x, y + h / 2] : [x + w / 2, end ? y + h : y];
          const [rw, rh] = along === "x" ? [cw, ch] : [ch, cw];
          return <rect key={end} className="st-outline-side" data-dir={along === "x" ? "ew" : "ns"} x={+(c[0] - rw / 2).toFixed(4)} y={+(c[1] - rh / 2).toFixed(4)} width={+rw.toFixed(4)} height={+rh.toFixed(4)} rx={+(cw / 2).toFixed(4)} onPointerDown={onHandleDown ? (e) => onHandleDown(end, e) : undefined} />;
        })}
      </> : null}
    </g>
  );
}

/** The corners that can be moved: round white handles at level 0 (10 px), square ones at level 1 (8 px). `k` metres per px. */
export function PlanHandles({ points, k, shape = "round", tone }: { points: Pt[]; k: number; shape?: "round" | "square"; tone?: "caution" }) {
  const seen = new Set<string>();
  const uniq = points.filter((p) => { const key = p.map((v) => v.toFixed(3)).join(","); if (seen.has(key)) return false; seen.add(key); return true; });
  return (
    <g className="st-plan-handles" data-tone={tone}>
      {uniq.map((p, i) => shape === "round"
        ? <circle key={i} className="st-plan-handle" cx={p[0]} cy={p[1]} r={5 * k} />
        : <rect key={i} className="st-plan-handle" x={p[0] - 4 * k} y={p[1] - 4 * k} width={8 * k} height={8 * k} />)}
    </g>
  );
}

/** The floor's tag above the plan, as the studio writes it: "FLOOR 2 · 4 units", mono 700 11 px caps. (x, y) is its
 *  bottom left, usually the plan's top left corner; it sits `gap` px above. */
export function PlanFloorTag({ x, y, text, k, gap = 12 }: { x: number; y: number; text: string; k: number; gap?: number }) {
  return <text className="st-plan-floortag" x={x} y={y - gap * k} fontSize={11 * k} letterSpacing={1.1 * k}>{text.toUpperCase()}</text>;
}

/** An apartment with no interior yet (level 1 and on): hatched over the canvas, with its id in a pill, its type and
 *  area at the centre. Needs PlanDefs. (x, y, w, h) inside its walls; `area` defaults to w × h. */
export function PlanEmpty({ x, y, w, h, id, type, area, k }: { x: number; y: number; w: number; h: number; id: string; type?: string; area?: string; k: number }) {
  const cx = x + w / 2, cy = y + h / 2, pw = (id.length * 7.4 + 18) * k, ph = 18 * k, tw = type ? (type.length * 7.6 + 6) * k : 0;
  const x0 = cx - (pw + tw) / 2;
  return (
    <g className="st-plan-empty-g">
      <rect className="st-plan-empty" x={x} y={y} width={w} height={h} />
      <rect className="st-plan-pill" x={x0} y={cy - 6 * k - ph / 2} width={pw} height={ph} rx={ph / 2} />
      <text className="st-plan-pill-id" x={x0 + pw / 2} y={cy - 6 * k} fontSize={12 * k}>{id}</text>
      {type ? <text className="st-plan-apt-type" x={x0 + pw + tw / 2} y={cy - 6 * k} fontSize={12 * k}>{type}</text> : null}
      <text className="st-plan-size" x={cx} y={cy + 13 * k} fontSize={10 * k} style={{ stroke: "none" }}>{area ?? num(w * h, 1)} m²</text>
    </g>
  );
}

/** The entrance at level 0 (the studio's, zoomed out: no leaf and no swing): the opening as a gap in the apartment's
 *  outline (4.6 px in the canvas colour), the sill along it in the entrance colour (1.6 px) and a filled arrow outside
 *  pointing in (3.5 to 12 px from the line, 11 px wide). On the edge of `room` nearest to `at`, `width` wide, shifted
 *  `offset` metres outward from the room's face (to the walls' centre line, where the level 0 outline runs: half the
 *  boundary wall less half the gap between rooms). `k` metres per px. */
export function PlanEntrance({ room, at, k, width = DOOR_DRAWN_M.entrance, offset = 0 }: { room: Pt[]; at: Pt; k: number; width?: number; offset?: number }) {
  const d = doorShape(room, at, width, [offset, offset]);
  const n = d.normal, t: Pt = [-n[1], n[0]], m: Pt = [d.middle[0] + n[0] * offset, d.middle[1] + n[1] * offset];
  const a: Pt = [m[0] - t[0] * width / 2, m[1] - t[1] * width / 2], b: Pt = [m[0] + t[0] * width / 2, m[1] + t[1] * width / 2];
  const off = (px: number): Pt => [m[0] + n[0] * px * k, m[1] + n[1] * px * k], tip = off(3.5), base = off(12), h = 5.5 * k;
  return (
    <g className="st-plan-entrance0">
      <line className="st-plan-entr-gap" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
      <line className="st-plan-entr-sill" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
      <path className="st-plan-entrance-arrow" d={pts([tip, [base[0] + t[0] * h, base[1] + t[1] * h], [base[0] - t[0] * h, base[1] - t[1] * h]])} />
    </g>
  );
}

/** A plan to preview: the archive's shape. Rooms as clear polygons in metres with their archive type (the colour comes
 *  from roomGroup(type)) and their windows' centres on the room face; walls as the grid-line runs with their kind
 *  (kindFromRuns, half a panel off the room faces). */
export type PreviewPlan = { rooms: { id: string; type: string; polygon: Pt[]; name?: string; windows?: Pt[]; area?: number }[]; walls?: KindRun[] };

/** A small plan in a card (lists, result strips; archive, 2026-12-12): drawn at level 1, rooms in their colours, walls
 *  solid by kind so the facade, thickest, reads at a glance (APP_RULES 11), windows, no labels, no grid. `size` is the
 *  plan's longer side in px; `yUp` flips an engine's y-up frame; `fill` colours a room by id (a measure, rampColour),
 *  else its group's colour; `title` and `sub` under it; `selected` outlines the card in clay; `onClick` makes it a button.
 *  `tag` (a chip, left) and `value` (mono, right) make the caption row of a result card (archive round 2).
 *  `look="rooms"` draws it as level 0: rooms (PlanRooms: fills, gaps, outer wall and facade lines) instead of wall bands. */
export function PlanPreview({ plan, size = 160, yUp = false, fill, title, sub, selected, onClick, halfPanel = WALL_M.halfPanel, look = "walls", tag, value }: { tag?: ReactNode; value?: ReactNode; plan: PreviewPlan & { doors?: { at: Pt; into: string; entrance?: boolean }[] }; look?: "walls" | "rooms"; size?: number; yUp?: boolean; fill?: (roomId: string) => string | undefined; title?: ReactNode; sub?: ReactNode; selected?: boolean; onClick?: () => void; halfPanel?: number }) {
  const g = useMemo(() => {
    const D = (p: Pt): Pt => (yUp ? [p[0], -p[1]] : [p[0], p[1]]);
    const rooms = plan.rooms.map((r) => r.polygon.map(D));
    const kindOf = plan.walls?.length ? kindFromRuns(plan.walls.map((w) => ({ ...w, a: D(w.a), b: D(w.b) })), halfPanel) : undefined;
    const all = rooms.flat(), m = WALL_M.facade + 0.15;
    const x0 = Math.min(...all.map((p) => p[0])) - m, y0 = Math.min(...all.map((p) => p[1])) - m, x1 = Math.max(...all.map((p) => p[0])) + m, y1 = Math.max(...all.map((p) => p[1])) + m;
    const windows = plan.rooms.flatMap((r, i) => (r.windows ?? []).map((c) => ({ room: rooms[i], centre: D(c), width: windowWidth(r.type) })));
    return { rooms, kindOf, windows, x0, y0, w: x1 - x0, h: y1 - y0 };
  }, [plan, yUp, halfPanel]);
  const s = size / Math.max(g.w, g.h, 1e-6);
  const svg = (
    <svg className="st-plan st-preview-plan" viewBox={`${+g.x0.toFixed(3)} ${+g.y0.toFixed(3)} ${+g.w.toFixed(3)} ${+g.h.toFixed(3)}`} width={Math.round(g.w * s)} height={Math.round(g.h * s)} aria-hidden="true">
      {look === "rooms" ? <PlanRooms plan={plan} k={1 / s} yUp={yUp} half={halfPanel} fill={fill} labels={false} /> : <>
      {plan.rooms.map((r, i) => { const f = fill?.(r.id); return <path key={r.id} className="st-plan-room" data-room={roomGroup(r.type)} d={pts(g.rooms[i])} style={f ? { fill: f } : undefined} />; })}
      <PlanWalls rooms={g.rooms} kindOf={g.kindOf} />
      {g.windows.map((w, i) => <PlanWindow key={i} room={w.room} centre={w.centre} width={w.width} band={wallBand(WALL_M.facade, "inner")} />)}
      </>}
    </svg>
  );
  const body = <>{svg}{title || sub ? <span className="st-preview-cap">{title ? <b>{title}</b> : null}{sub ? <span>{sub}</span> : null}</span> : null}{tag !== undefined || value !== undefined ? <span className="st-preview-row">{tag !== undefined ? <span className="st-preview-tag">{tag}</span> : <span />}{value !== undefined ? <span className="st-preview-value">{value}</span> : null}</span> : null}</>;
  return onClick
    ? <button type="button" className="st-preview" data-selected={selected ? "" : undefined} aria-pressed={selected} onClick={onClick}>{body}</button>
    : <div className="st-preview" data-selected={selected ? "" : undefined}>{body}</div>;
}

/** Timber columns, as the studio draws its supports (one look for all, no legend): a
 *  filled square of the panel's width in the walls' ink at each point, at least 5 px on screen; at level 1 and on, where
 *  the walls are one solid shape, a 0.8 px hairline in the canvas colour inside its edge keeps it readable. `at` in
 *  metres on the panel's grid line, `panel` the panel's width, `k` metres per px. A point's `state` says whether a
 *  wall stands on it: `served` (or none) the filled square; `unserved`,
 *  no wall meets it, an empty square with a warning edge; `awkward`, a wall meets it off its line, filled in the warning
 *  colour; those two at least 7 px. Pass states only where the app wants them read; the legend is ColumnLegend. */
export type ColumnState = "served" | "unserved" | "awkward";

/** The columns' states named, in the KindLegend look: a small square of each state shown. */
export function ColumnLegend({ states = ["served", "unserved", "awkward"], labels }: { states?: ColumnState[]; labels?: Partial<Record<ColumnState, string>> }) {
  const L: Record<ColumnState, string> = useTexts(T);
  return <span className="st-kind-legend st-col-legend">{states.map((t) => <span key={t}><i data-col={t} />{labels?.[t] ?? L[t]}</span>)}</span>;
}

/** An input outline too large for a model (the Structure Check's: at most 59.38 × 19.38 m): the outline in caution, the
 *  part beyond the model's frame hatched in caution, the frame a dotted caution box at the outline's corner (its long side
 *  along the outline's longer side), and one line under the outline saying by how much. `outline` the corners as
 *  drawn (y down), `frame` [short, long] in metres, `k` metres per px; `words` replaces the line. Draws nothing while the
 *  outline fits. Pair it with PlanHandles tone "caution" for the handles. */
export function PlanTooLarge({ outline, frame, k, words, model: model0 }: { outline: Pt[]; frame: [number, number]; k: number; words?: ReactNode; model?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const t = useTexts(T), model = model0 ?? t.model;
  if (outline.length < 3) return null;
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const [fs, fl] = [...frame].sort((a, b) => a - b);
  const [fw, fh] = w >= h ? [fl, fs] : [fs, fl];
  const overW = Math.max(0, w - fw), overH = Math.max(0, h - fh);
  if (overW < 1e-6 && overH < 1e-6) return null;
  const f2 = (v: number) => num(v, 2), r = (v: number) => +v.toFixed(4);
  const d = "M" + outline.map((p) => `${r(p[0])} ${r(p[1])}`).join("L") + "Z";
  const over = [overW > 1e-6 ? t.long(f2(overW)) : "", overH > 1e-6 ? t.deep(f2(overH)) : ""].filter(Boolean).join(", ");
  const line = words ?? t.tooLarge(model, over, f2(fl), f2(fs));
  const sp = 7 * k, m = 40 * k;
  return (
    <g className="st-plan-toolarge">
      <defs>
        <pattern id={id + "h"} patternUnits="userSpaceOnUse" width={r(sp)} height={r(sp)} patternTransform="rotate(45)">
          <line className="st-plan-toolarge-hatch" x1={0} y1={0} x2={0} y2={r(sp)} />
        </pattern>
        <mask id={id + "m"} maskUnits="userSpaceOnUse" x={r(x0 - m)} y={r(y0 - m)} width={r(w + 2 * m)} height={r(h + 2 * m)}>
          <rect x={r(x0 - m)} y={r(y0 - m)} width={r(w + 2 * m)} height={r(h + 2 * m)} fill="#fff" />
          <rect x={r(x0)} y={r(y0)} width={r(fw)} height={r(fh)} fill="#000" />
        </mask>
      </defs>
      <path className="st-plan-toolarge-over" d={d} fill={`url(#${id}h)`} mask={`url(#${id}m)`} />
      <rect className="st-plan-toolarge-frame" x={r(x0)} y={r(y0)} width={r(fw)} height={r(fh)} />
      <path className="st-plan-toolarge-outline" d={d} />
      <text className="st-plan-toolarge-text" x={r(x0)} y={r(y0 + h + 22 * k)} fontSize={r(12 * k)} dominantBaseline="central">{line}</text>
    </g>
  );
}

/** Support points on the outer walls (the Layout Generator; look D): where inner walls may meet the outer walls. Each a
 *  hollow clay ring (9 px, 2.5 px stroke), its number (1, 2, 3, as its menu names it) 24 px inside along the wall's
 *  inward normal. `points` in plan coordinates as drawn; each point's `inward` normal, or `outline` (the corners as
 *  drawn) to find it: the nearest side's normal that points inside. `selected` fills the ring; `ghost` a dashed ring
 *  where the next click would place one; `onPick` a 14 px hit circle (its pointer down, with the index). `k` metres per
 *  px. The legend is SupportLegend. */
export function PlanSupports({ points, k, outline, selected = null, ghost = null, onPick }: { points: { at: Pt; inward?: Pt; label?: string }[]; k: number; outline?: Pt[]; selected?: number | null; ghost?: Pt | null; onPick?: (i: number, e: ReactPointerEvent<SVGCircleElement>) => void }) {
  const inwardOf = (q: Pt): Pt => {
    if (!outline || outline.length < 3) return [0, 0];
    let best = -1, bd = Infinity;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i], b = outline[(i + 1) % outline.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2)), d = Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]);
      if (d < bd) { bd = d; best = i; }
    }
    const a = outline[best], b = outline[(best + 1) % outline.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: Pt = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], t = Math.max(0.05, 4 * k);
    return pointInPolygon([q[0] + n[0] * t, q[1] + n[1] * t], outline) ? n : [-n[0], -n[1]];
  };
  const r = +(9 * k).toFixed(4), f = (v: number) => +v.toFixed(4);
  return (
    <g className="st-plan-sups">
      {points.map((p, i) => {
        const n = p.inward ?? inwardOf(p.at), tx = p.at[0] + n[0] * 24 * k, ty = p.at[1] + n[1] * 24 * k;
        return <g key={i} data-sel={i === selected ? "" : undefined}>
          <circle className="st-plan-sup" cx={f(p.at[0])} cy={f(p.at[1])} r={r} />
          {n[0] || n[1] ? <text className="st-plan-sup-n" x={f(tx)} y={f(ty)} fontSize={f(12 * k)} textAnchor="middle" dominantBaseline="central">{p.label ?? i + 1}</text> : null}
          {onPick ? <circle className="st-plan-sup-hit" cx={f(p.at[0])} cy={f(p.at[1])} r={f(14 * k)} onPointerDown={(e) => onPick(i, e)} /> : null}
        </g>;
      })}
      {ghost ? <circle className="st-plan-sup st-plan-sup-ghost" cx={f(ghost[0])} cy={f(ghost[1])} r={r} /> : null}
    </g>
  );
}

/** The support points named, in the KindLegend look: a small clay ring, "support point", with the count when given. */
export function SupportLegend({ count, label: label0 }: { count?: number; label?: string }) {
  const label = label0 ?? useTexts(T).support;
  return <span className="st-kind-legend st-sup-legend"><span><i />{label}{count ? ` · ${count}` : ""}</span></span>;
}

/** The foot legend of a plan of apartments (the Mix): the types in their colours, then, with `columns`, the column
 *  states. Goes in ZoomCanvas's `legend`. */
export function TypeLegend({ types = ["1r", "2r", "3r", "4r", "5r"], label: label0, columns, columnLabel: columnLabel0 }: { types?: string[]; label?: string; columns?: ColumnState[] | boolean; columnLabel?: string }) {
  const t = useTexts(T), label = label0 ?? t.apartments, columnLabel = columnLabel0 ?? t.columns;
  return (
    <span className="st-ramp-legend st-type-legend">
      <b>{label}</b>
      {types.map((t) => <span key={t}><svg width={10} height={10} aria-hidden="true"><rect className="st-plan-apt" data-type={t} width={10} height={10} rx={2} style={{ stroke: "none", fillOpacity: 1 }} /></svg>{aptType(t)}</span>)}
      {columns ? <><b>{columnLabel}</b><ColumnLegend states={Array.isArray(columns) ? columns : undefined} /></> : null}
    </span>
  );
}

export function PlanColumns({ points, k, panel = 0.15, level = 1, selected = null, hover = null, onPick, editable = false }: { points: { id?: string; at: Pt; state?: ColumnState }[]; k: number; panel?: number; level?: 0 | 1 | 2 | 3; selected?: number | null; hover?: number | null; editable?: boolean; onPick?: (i: number, e: ReactPointerEvent<SVGRectElement>) => void }) {
  // `selected` and `hover` (the Mix, 2026-12-13): a clay square ring 4 px outside the column, solid when selected, at
  // 45 % when pointed at; `onPick` puts a 16 px hit square on each column (its pointer down, with the index).
  // `editable` (editable elements bigger and always visible): a 15 px clay square behind
  // every column, 12 % fill and a 1.5 px stroke, 30 % and 2.5 px on the selected one.
  const e = level >= 1 ? 0.8 * k : 0;
  const side = (st?: ColumnState) => Math.max(panel, (st && st !== "served" ? 7 : 5) * k) - e;
  return (
    <g className="st-plan-cols" data-level={level}>
      {editable ? points.map((p, i) => <rect key={"e" + i} className="st-plan-col-edit" data-sel={i === selected ? "" : undefined} x={+(p.at[0] - 7.5 * k).toFixed(4)} y={+(p.at[1] - 7.5 * k).toFixed(4)} width={+(15 * k).toFixed(4)} height={+(15 * k).toFixed(4)} rx={+(2 * k).toFixed(4)} />) : null}
      {points.map((p, i) => { const s = side(p.state); return <rect key={p.id ?? i} className="st-plan-col" data-state={p.state} x={+(p.at[0] - s / 2).toFixed(4)} y={+(p.at[1] - s / 2).toFixed(4)} width={+s.toFixed(4)} height={+s.toFixed(4)} strokeWidth={e && p.state !== "unserved" ? +e.toFixed(4) : undefined} />; })}
      {[selected, hover].map((j, q) => { if (j === null || j === undefined || !points[j] || (q === 1 && j === selected)) return null; const s = side(points[j].state) + e + 8 * k, p = points[j].at; return <rect key={"r" + q} className="st-plan-col-ring" data-hover={q ? "" : undefined} x={+(p[0] - s / 2).toFixed(4)} y={+(p[1] - s / 2).toFixed(4)} width={+s.toFixed(4)} height={+s.toFixed(4)} rx={+(2 * k).toFixed(4)} />; })}
      {onPick ? points.map((p, i) => <rect key={"h" + i} className="st-plan-col-hit" x={+(p.at[0] - 8 * k).toFixed(4)} y={+(p.at[1] - 8 * k).toFixed(4)} width={+(16 * k).toFixed(4)} height={+(16 * k).toFixed(4)} onPointerDown={(ev) => onPick(i, ev)} />) : null}
    </g>
  );
}
