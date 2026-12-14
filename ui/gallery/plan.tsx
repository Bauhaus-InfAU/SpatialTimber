// The gallery's plan: one floor drawn with @spatialtimber/ui at each level of detail, and the colours. Rooms are the
// archive's way: polygons with a 0.15 m gap between them; walls, windows and doors are found and drawn by the package.
// Lines and text stay the same on screen at any zoom.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { DOOR_DRAWN_M, MEASURE_RAMP, ROOM_COLOUR_DARK, TYPE_COLOUR, WALL_M, PlanApartment, PlanCore, PlanDefs, PlanDimension, PlanDoor, PlanEntrance, PlanEmpty, PlanFloorTag, PlanHandles, PlanLabel, PlanOpenSides, PlanSupports, PlanTooLarge, SupportLegend, PlanWalls, PlanWindow, doorShape, windowDetail, nearestEdge, outwardNormal, isExteriorAt, wallThickness, kindFromRuns, rampColour, wallBand, wallRuns, windowShape, windowWidth } from "../src/index";
import type { KindOf, KindRun, Pt, RoomGroup } from "../src/index";

type Room = { x: number; y: number; w: number; h: number; group: RoomGroup; name: string; area: string; value?: number };
const ROOMS: Room[] = [
  { x: 0, y: 0, w: 5.625, h: 4.375, group: "living", name: "Living", area: "24.6", value: 0.82 },
  { x: 5.625, y: 0, w: 3.125, h: 2.5, group: "open-kitchen", name: "Kitchen", area: "7.8", value: 0.55 },
  { x: 5.625, y: 2.5, w: 3.125, h: 1.875, group: "bathroom", name: "Bath", area: "5.9", value: 0.12 },
  { x: 11.25, y: 0, w: 5, h: 4.375, group: "studio", name: "Studio", area: "21.9", value: 0.94 },
  { x: 16.25, y: 0, w: 3.125, h: 2.5, group: "kitchen", name: "Kitchen", area: "7.8", value: 0.46 },
  { x: 16.25, y: 2.5, w: 3.125, h: 1.875, group: "wc", name: "WC", area: "5.9", value: 0.12 },
  { x: 0, y: 4.375, w: 19.375, h: 1.25, group: "corridor", name: "Hall", area: "24.2" },
  { x: 0, y: 5.625, w: 3.75, h: 3.125, group: "bedroom", name: "Bedroom", area: "11.7", value: 0.71 },
  { x: 3.75, y: 5.625, w: 3.125, h: 3.125, group: "children", name: "Child", area: "9.8", value: 0.38 },
  { x: 6.875, y: 5.625, w: 1.875, h: 3.125, group: "bathroom", name: "Bath", area: "5.9", value: 0.05 },
  { x: 8.75, y: 5.625, w: 3.75, h: 3.125, group: "living", name: "Living", area: "11.7", value: 0.82 },
  { x: 12.5, y: 5.625, w: 3.75, h: 3.125, group: "living", name: "Living", area: "11.7", value: 0.71 },
  { x: 16.25, y: 5.625, w: 3.125, h: 3.125, group: "bedroom", name: "Bedroom", area: "9.8", value: 0.3 },
  { x: 8.75, y: 0, w: 2.5, h: 4.375, group: "core", name: "", area: "" },
];
const G = WALL_M.inner / 2;
/** each room inset by half the gap: the archive's 0.15 m between rooms */
const POLY: Pt[][] = ROOMS.map((r) => [[r.x + G, r.y + G], [r.x + r.w - G, r.y + G], [r.x + r.w - G, r.y + r.h - G], [r.x + G, r.y + r.h - G]]);
// the kitchen of A1 is open to its living room: the two touch with no gap, so no wall, a dashed line (PlanOpenSides)
POLY[0][1][0] = 5.625; POLY[0][2][0] = 5.625; POLY[1][0][0] = 5.625; POLY[1][3][0] = 5.625;
// the wall kinds as the archive gives them (the Furnisher's cases.json walls): runs on the grid lines, the walls' axes
const KIND_RUNS: KindRun[] = [
  { kind: "facade", a: [0, 0], b: [8.75, 0] }, { kind: "facade", a: [11.25, 0], b: [19.375, 0] }, { kind: "facade", a: [0, 8.75], b: [19.375, 8.75] },
  { kind: "facade", a: [0, 0], b: [0, 4.375] }, { kind: "facade", a: [0, 5.625], b: [0, 8.75] }, { kind: "facade", a: [19.375, 0], b: [19.375, 4.375] }, { kind: "facade", a: [19.375, 5.625], b: [19.375, 8.75] },
  { kind: "corridor", a: [0, 4.375], b: [8.75, 4.375] }, { kind: "corridor", a: [11.25, 4.375], b: [19.375, 4.375] }, { kind: "corridor", a: [0, 5.625], b: [19.375, 5.625] },
  { kind: "core", a: [8.75, 0], b: [8.75, 4.375] }, { kind: "core", a: [11.25, 0], b: [11.25, 4.375] },
  { kind: "party", a: [12.5, 5.625], b: [12.5, 8.75] },
];
/** hall and core are not in an apartment: their walls come from the probe */
const ARCHIVE = kindFromRuns(KIND_RUNS);
const KIND_OF: KindOf = (ri, e, p, n) => (ri === 6 || ri === 13 ? null : ARCHIVE(ri, e, p, n));
const PARTY_ID = wallRuns(POLY, undefined, undefined, KIND_OF).find((w) => w.kind === "party")?.id ?? null;
const APTS = [
  { x: 0, y: 0, w: 8.75, h: 4.375, type: "2r", id: "A1" },
  { x: 11.25, y: 0, w: 8.125, h: 4.375, type: "1r", id: "A2" },
  { x: 0, y: 5.625, w: 12.5, h: 3.125, type: "3r", id: "A3" },
  { x: 12.5, y: 5.625, w: 6.875, h: 3.125, type: "2r", id: "A4" },
];
/** an apartment's outline on its walls' centre lines: each wall is drawn outward from the room face (side "inner"), so its
 *  centre lies t/2 - G outside the axis: facade 0.10 m, corridor and core 0.05 m; the party wall is shared, its centre is the axis */
const aptEdge = (v: number, outer: number, shared: boolean) => (shared ? 0 : v === outer ? WALL_M.facade / 2 - G : WALL_M.boundary / 2 - G);
function aptOutline(a: (typeof APTS)[number]) {
  const share = (x: number) => APTS.some((b) => b !== a && (b.x === x || b.x + b.w === x) && b.y === a.y);
  const l = a.x - aptEdge(a.x, 0, share(a.x)), r = a.x + a.w + aptEdge(a.x + a.w, 19.375, share(a.x + a.w));
  const t = a.y - aptEdge(a.y, 0, false), b = a.y + a.h + aptEdge(a.y + a.h, 8.75, false);
  return { x: l, y: t, width: r - l, height: b - t };
}
// windows: the archive's centre points on facade edges, [room index, x, y]
const WINDOWS: [number, number, number][] = [[0, 2.8, G], [0, G, 2.2], [1, 7.2, G], [3, 13.75, G], [4, 17.8, G], [7, 1.875, 8.75 - G], [8, 5.3, 8.75 - G], [9, 7.8, 8.75 - G], [10, 10.6, 8.75 - G], [11, 14.4, 8.75 - G], [12, 17.8, 8.75 - G], [12, 19.375 - G, 7.2]];
// doors on the hall walls: [room it opens into, x, y, entrance]
const DOORS: [number, number, number, boolean][] = [[0, 3.4, 4.375 - G, true], [3, 13.4, 4.375 - G, true], [10, 9.9, 5.625 + G, true], [11, 13.9, 5.625 + G, true], [7, 1.5, 5.625 + G, false], [8, 5.1, 5.625 + G, false], [9, 7.6, 5.625 + G, false]];
const FURNITURE = "M.5 .45 h2.4 v.85 h-2.4 Z M1.1 2.3 h1.7 v.95 h-1.7 Z M5.8 .25 h2.8 v.6 h-2.8 Z M11.55 .35 h1.6 v2.05 h-1.6 Z M13.9 3.25 h1.9 v.8 h-1.9 Z M16.4 .25 h2.8 v.6 h-2.8 Z M.55 6.5 h1.6 v2.05 h-1.6 Z M5.75 6.4 h.95 v1.95 h-.95 Z M7.05 6.15 h.75 v1.65 h-.75 Z M9.05 7.75 h2.2 v.8 h-2.2 Z M12.8 7.75 h2.2 v.8 h-2.2 Z M17.3 6.5 h1.6 v2.05 h-1.6 Z";
const FURNITURE_DETAIL = "M.5 .75 H2.9 M1.1 2.55 H2.8 M11.55 .75 H13.15 M.55 6.9 H2.15 M17.3 6.9 H18.9";
const VB = { x: -1.2, y: -1.2, w: 21.775, h: 11.6 };
const LEVELS = ["Apartments", "Rooms", "Furniture", "Detail", "Measure"] as const;
const path = (p: Pt[]) => "M" + p.map((q) => q.join(" ")).join("L") + "Z";

/** the door and window openings, where the walls' cut turns at the jambs (level 3: the windows cut through their frames) */
const OPENINGS: Pt[][] = [
  ...WINDOWS.map(([ri, x, y]) => windowDetail(POLY[ri], [x, y], windowWidth(ROOMS[ri].group), wallBand(WALL_M.facade, "inner")).opening),
  ...DOORS.map(([ri, x, y, ent]) => doorShape(POLY[ri], [x, y], ent ? DOOR_DRAWN_M.entrance : DOOR_DRAWN_M.door, ent ? wallBand(WALL_M.boundary, "inner") : doorBand(ri, x, y)).opening),
];

/** a door's band: the whole wall it sits in, by the wall's kind (a door on the hall wall cuts the 0.25 m boundary wall) */
function doorBand(ri: number, x: number, y: number): [number, number] {
  const e = nearestEdge(POLY[ri], [x, y]), n = outwardNormal(POLY[ri], e.i);
  const kind = KIND_OF(ri, e.i, [x, y], n) ?? (isExteriorAt(POLY, ri, [x, y], n) ? "facade" : "inner");
  return wallBand(wallThickness(kind), "inner");
}

/** At the rooms' level one apartment has no interior yet (A2): hatched, its rooms and inner doors not drawn */
const EMPTY = APTS[1];
const inApt = (r: Room, a: (typeof APTS)[number]) => r.x >= a.x - 1e-6 && r.x + r.w <= a.x + a.w + 1e-6 && r.y >= a.y - 1e-6 && r.y + r.h <= a.y + a.h + 1e-6;
/** the apartments' corners on their outlines: the handles */
const corners: Pt[] = APTS.flatMap((a) => { const o = aptOutline(a); return [[o.x, o.y], [o.x + o.width, o.y], [o.x + o.width, o.y + o.height], [o.x, o.y + o.height]] as Pt[]; });

/** Metres per screen px of an svg drawn with the viewBox VB (preserveAspectRatio meet). */
function useK(ref: React.RefObject<SVGSVGElement | null>) {
  const [k, setK] = useState(0.03);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setK(Math.max(VB.w / r.width, VB.h / r.height)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return k;
}

/** The sample floor at a level of detail (0 apartments, 1 rooms, 2 furniture, 3 a measure). `onK` reports the metres
 *  per screen px, for aligning the canvas grid. */
export function SampleFloor({ lv, style, onK }: { lv: number; style?: CSSProperties; onK?: (k: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [wall, setWall] = useState<string | null>(PARTY_ID);
  const k = useK(ref);
  useEffect(() => { onK?.(k); }, [k, onK]);
  const outer = wallBand(WALL_M.facade, "inner"), inner = wallBand(WALL_M.inner, "inner"), boundary = wallBand(WALL_M.boundary, "inner");
  const rooms = useMemo(() => POLY, []);
  const hidden = (ri: number) => lv === 1 && inApt(ROOMS[ri], EMPTY);
  // lv: 0 apartments, 1 rooms, 2 furniture, 3 detail, 4 a measure shown (an overlay, here over the rooms' level)
  const meas = lv === 4, det = lv === 3, furn = lv === 2 || lv === 3;
  return (
    <svg ref={ref} className="st-plan" viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} style={style ?? { display: "block", width: "100%", maxWidth: 820 }} role="img" aria-label={`Sample floor at the ${LEVELS[lv]} level`}>
      <PlanDefs k={k} />
      {lv === 0 ? (
        <g className="st-lod" key="l0">
          {ROOMS.map((r, i) => r.group === "corridor" ? <rect key={i} className="st-plan-common" x={r.x} y={r.y} width={r.w} height={r.h} /> : null)}
          {ROOMS.map((r, i) => r.group === "core" ? <PlanCore key={i} x={r.x} y={r.y} w={r.w} h={r.h} entry="bottom" k={k} /> : null)}
          {APTS.map((a) => { const o = aptOutline(a); return <PlanApartment key={a.id} x={o.x} y={o.y} w={o.width} h={o.height} type={a.type} k={k} />; })}
          {DOORS.filter((d) => d[3]).map(([ri, x, y], i) => <PlanEntrance key={i} room={POLY[ri]} at={[x, y]} k={k} offset={WALL_M.boundary / 2 - G} />)}
          <PlanHandles points={corners} k={k} />
          <PlanFloorTag x={0} y={0} text={`Floor 2 · ${APTS.length} units`} k={k} />
          <PlanDimension variant="outline" a={[19.375, 8.75]} b={[0, 8.75]} offset={30} k={k} />
          <PlanDimension variant="outline" a={[19.375, 0]} b={[19.375, 8.75]} offset={30} k={k} />
        </g>
      ) : (
        <g className={"st-lod" + (det ? " st-plan-d3" : "")} key={"l" + lv}>
          {ROOMS.map((r, i) => meas
            ? <path key={i} className={r.value === undefined ? "st-plan-room faded" : undefined} data-room={r.group} d={path(POLY[i])} fill={r.value !== undefined ? rampColour(r.value) : undefined} />
            : <path key={i} className="st-plan-room" data-room={r.group} d={path(POLY[i])} />)}
          {lv === 1 && <PlanEmpty x={EMPTY.x + G} y={EMPTY.y + G} w={EMPTY.w - 2 * G} h={EMPTY.h - 2 * G} id={EMPTY.id} type={EMPTY.type} k={k} />}
          <PlanWalls rooms={rooms} kindOf={KIND_OF} selected={lv === 1 ? wall : null} onSelect={lv === 1 ? (id) => setWall(id) : undefined} detail={det ? "buildup" : "solid"} k={k} openings={OPENINGS}
            under={det ? WINDOWS.map(([ri, x, y], i) => <PlanWindow key={i} room={POLY[ri]} centre={[x, y]} width={windowWidth(ROOMS[ri].group)} band={outer} detail="cut" k={k} part="paper" />) : undefined} />
          <PlanOpenSides rooms={rooms} />
          {ROOMS.map((r, i) => r.group === "core" ? <PlanCore key={i} x={r.x + G} y={r.y + G} w={r.w - 2 * G} h={r.h - 2 * G} outline={false} entry="bottom" k={k} /> : null)}
          {WINDOWS.map(([ri, x, y], i) => <PlanWindow key={i} room={POLY[ri]} centre={[x, y]} width={windowWidth(ROOMS[ri].group)} band={outer} detail={det ? "cut" : "plain"} k={k} part={det ? "lines" : "all"} />)}
          {DOORS.map(([ri, x, y, ent], i) => !ent && hidden(ri) ? null : <PlanDoor key={i} room={POLY[ri]} at={[x, y]} band={ent ? boundary : doorBand(ri, x, y)} into={hidden(ri) ? undefined : ROOMS[ri].group} floor={hidden(ri) ? "var(--st-canvas)" : meas && ROOMS[ri].value !== undefined ? rampColour(ROOMS[ri].value!) : undefined} entrance={ent} k={k} />)}
          {furn && <path className="st-plan-furniture" d={FURNITURE} />}
          {furn && <path className="st-plan-furniture-detail" d={FURNITURE_DETAIL} />}
          {furn && <rect className="st-plan-free" x={0.5} y={1.4} width={2.4} height={0.75} />}
          {ROOMS.map((r, i) => r.name && !hidden(i) ? (
            <PlanLabel key={i} x={r.x + r.w / 2} y={r.y + r.h / 2} name={r.name} group={r.group} k={k} size={det ? 1.35 : 1}
              area={r.area} score={lv >= 2 && r.value !== undefined ? r.value.toFixed(2) : undefined} scoreFill={r.value !== undefined ? (meas ? "transparent" : rampColour(r.value)) : undefined}
              floor={meas && r.value !== undefined ? rampColour(r.value) : undefined} />
          ) : null)}
          {furn && <path className="st-plan-selected" d={path(POLY[0])} />}
          {lv === 1 && <PlanHandles points={corners} k={k} shape="square" />}
          {lv === 1 && <PlanFloorTag x={-WALL_M.facade} y={-WALL_M.facade} text={`Floor 2 · ${APTS.length} units`} k={k} />}
          <PlanDimension a={[19.375 - G + WALL_M.facade, 8.75 - G + WALL_M.facade]} b={[G - WALL_M.facade, 8.75 - G + WALL_M.facade]} k={k} />
        </g>
      )}
    </svg>
  );
}

export function PlanGallery() {
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("Rooms");
  const [k, setK] = useState(0.03);
  const lv = LEVELS.indexOf(level);
  const pad = 18, cell = 0.625 / k;
  return (
    <>
      <div className="st-seg">{LEVELS.map((s) => <button key={s} className={s === level ? "active" : ""} onClick={() => setLevel(s)}>{s}</button>)}</div>
      <div className="st-canvas" style={{ overflow: "auto", maxHeight: lv === 3 ? 720 : undefined, borderRadius: 12, padding: pad, border: "1px solid var(--st-line)", ["--st-cell" as string]: `${cell}px`, ["--st-grid-x" as string]: `${pad - VB.x / k}px`, ["--st-grid-y" as string]: `${pad - VB.y / k}px` }}>
        <SampleFloor lv={lv} onK={setK} style={lv === 3 ? { display: "block", width: Math.round(VB.w * 128), maxWidth: "none" } : undefined} />
      </div>
      <p className="st-muted" style={{ marginTop: 8 }}>Walls by kind: facade 0.35 m, apartment boundary 0.25 m (to the corridor, the core, the next apartment), inner 0.15 m; kinds from the archive's outline runs (kindFromRuns), the probe where none is given. At Rooms level a wall can be picked (the party wall between A3 and A4 is selected). Windows from centre points, 1.50 m, 1.00 m in kitchens, baths and WCs. Entrances in clay with the arrow outside. At furniture level: a selected room and a free area, the walls still solid. Detail (level 3, from 80 px a cell, shown here at 128 px a metre, scroll it): the studio's construction drawing, the walls' build-up with the grid ticks, the windows cut through their frames, finer doors and furniture. Measure is an overlay over any level from 1. Lines and text keep their size at any zoom; every rule is in PLAN_SPEC.md.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 18, marginTop: 6 }}>
        <div>
          <span className="st-label">Room colours (dark)</span>
          {(Object.keys(ROOM_COLOUR_DARK) as RoomGroup[]).map((g) => (
            <div key={g} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 5, fontSize: 13 }}>
              <svg width="30" height="14" aria-hidden="true"><rect className="st-plan-room" data-room={g} width="30" height="14" rx="3" /></svg>
              <span style={{ flex: 1 }}>{g}</span><code style={{ fontFamily: "var(--st-mono)", fontSize: 11, color: "var(--st-gray)" }}>{ROOM_COLOUR_DARK[g]}</code>
            </div>
          ))}
        </div>
        <div>
          <span className="st-label">Apartment types</span>
          {Object.entries(TYPE_COLOUR).map(([t, c]) => (
            <div key={t} style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 5, fontSize: 13 }}>
              <i style={{ width: 30, height: 14, borderRadius: 3, background: c }} /><span style={{ flex: 1 }}>{t}</span><code style={{ fontFamily: "var(--st-mono)", fontSize: 11, color: "var(--st-gray)" }}>{c}</code>
            </div>
          ))}
        </div>
        <div>
          <span className="st-label">Measure ramp, low to high</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(10, minmax(0, 1fr))", gap: 2, height: 26, marginTop: 6 }}>{MEASURE_RAMP.map((c) => <i key={c} style={{ background: c }} />)}</div>
        </div>
      </div>
      <SupportsSample />
      <TooLargeSample />
    </>
  );
}

/** An input outline too large for the structure model (PlanTooLarge): 65 × 21.25 m against at most 59.38 × 19.38 m. */
function TooLargeSample() {
  const o: Pt[] = [[0, 0], [65, 0], [65, 21.25], [0, 21.25]], W = 900, k = 75 / W;
  return (
    <div style={{ marginTop: 18 }}>
      <span className="st-label">Outline too large for a model</span>
      <div className="st-canvas" style={{ borderRadius: 12, padding: 12, border: "1px solid var(--st-line)", marginTop: 6 }}>
        <svg width={W} height={W * 30 / 75} viewBox="-5 -4 75 30" aria-hidden="true">
          <path d={"M" + o.map((p) => p.join(" ")).join("L") + "Z"} fill="none" stroke="var(--st-ink)" strokeWidth={1.5 * k} strokeDasharray={`${6 * k} ${4 * k}`} />
          <PlanTooLarge outline={o} frame={[19.375, 59.375]} k={k} />
          <PlanHandles points={o} k={k} tone="caution" />
        </svg>
      </div>
    </div>
  );
}

/** Support points on an apartment's outer walls (PlanSupports, look D): three placed, the second selected, a dashed ring
 *  where the next click would place one. */
function SupportsSample() {
  const o: Pt[] = [[0, 0], [8.125, 0], [8.125, 13.75], [0, 13.75]], W = 360, k = 11 / W;
  return (
    <div style={{ marginTop: 18 }}>
      <span className="st-label">Support points (where inner walls may meet the outer walls)</span>
      <div className="st-canvas" style={{ display: "flex", gap: 24, alignItems: "center", borderRadius: 12, padding: 12, border: "1px solid var(--st-line)", marginTop: 6 }}>
        <svg width={W} height={W * 16 / 11} viewBox="-1.5 -1 11 16" aria-hidden="true">
          <path className="st-plan-common" d={"M" + o.map((p) => p.join(" ")).join("L") + "Z"} />
          <path d={"M" + o.map((p) => p.join(" ")).join("L") + "Z"} fill="none" stroke="var(--st-ink)" strokeWidth={6 * k} />
          <PlanSupports points={[{ at: [3.75, 0] }, { at: [8.125, 6.25] }, { at: [0, 9.375] }]} outline={o} k={k} selected={1} ghost={[4.375, 13.75]} onPick={() => {}} />
        </svg>
        <div><SupportLegend count={3} /><p className="st-muted" style={{ maxWidth: 360 }}>A hollow clay ring on the outer wall, numbered inside the apartment as its menu names it; the selected one filled; a dashed ring where the next click would place one.</p></div>
      </div>
    </div>
  );
}

/** The sample floor's data, for the design canvas (ui/canvas), which draws it as markup. */
export const SAMPLE = { ROOMS, POLY, APTS, WINDOWS, DOORS, KIND_OF, PARTY_ID, FURNITURE, FURNITURE_DETAIL, VB, G, aptOutline };
