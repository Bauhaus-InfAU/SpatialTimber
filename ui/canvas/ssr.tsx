// The design canvas's markup, rendered from the package on the build machine (node): the components through
// react-dom/server with their real classes, the plan drawn as positioned elements from the same geometry the apps use
// (planGeom), so every wall, door, window and label is one element a viewer can select and comment on.
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { About, AppHeader, AppShell, Busy, CanvasPill, EngineChip, ErrorNote, Glyph, Icon, RunLine, Section, PartnerLogos, APPS } from "../src/index";
import { DOOR_DRAWN_M, WALL_M, doorShape, inkOn, planWalls, rampColour, wallBand, windowShape, windowWidth } from "../src/index";
import type { AppName, Pt, RoomGroup } from "../src/index";
import { PlanDefs, PlanDimension, PlanDoor, PlanLabel, PlanWindow, nearestEdge, isExteriorAt, kindFromRuns, outwardNormal, ringsPath, roomGroup, wallThickness } from "../src/index";
import type { KindRun, WallKind } from "../src/index";
import { ContextMenu, SelectionBar, PLAN_ACTIONS } from "../src/index";
import type { MenuEntry } from "../src/index";
import { PlanCore, PlanEntrance, PlanOpenSides, doorShape as doorShape_, onOpenSide, openSides, wallLayers, wallOutline, gridTicks, planWeights, windowDetail } from "../src/index";
import { SAMPLE } from "../gallery/plan";
import { PlanWalls, PlanApartment, PlanHandles } from "../src/index";

const html = (n: ReactNode) => renderToStaticMarkup(<>{n}</>);
const r1 = (v: number) => Math.round(v * 10) / 10;

// ---------- plan as markup ----------
type Rect = { x: number; y: number; w: number; h: number };
/** split a rectilinear region (rings, even-odd) into rectangles: vertical strips, merged where they match */
function rects(rings: Pt[][]): Rect[] {
  const xs = [...new Set(rings.flat().map((p) => +p[0].toFixed(5)))].sort((a, b) => a - b);
  const strips: { x0: number; x1: number; iv: [number, number][] }[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const xm = (xs[i] + xs[i + 1]) / 2, ys: number[] = [];
    for (const ring of rings) for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      if ((a[0] - xm) * (b[0] - xm) < 0) ys.push(a[1] + ((xm - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
    }
    ys.sort((a, b) => a - b);
    const iv: [number, number][] = [];
    for (let k = 0; k + 1 < ys.length; k += 2) iv.push([ys[k], ys[k + 1]]);
    strips.push({ x0: xs[i], x1: xs[i + 1], iv });
  }
  const out: Rect[] = [];
  let open: { y0: number; y1: number; x0: number }[] = [];
  const close = (o: { y0: number; y1: number; x0: number }, x1: number) => out.push({ x: o.x0, y: o.y0, w: x1 - o.x0, h: o.y1 - o.y0 });
  for (const s of strips) {
    const next: typeof open = [];
    for (const [y0, y1] of s.iv) {
      const k = open.findIndex((o) => Math.abs(o.y0 - y0) < 1e-6 && Math.abs(o.y1 - y1) < 1e-6);
      if (k >= 0) { next.push(open[k]); open.splice(k, 1); } else next.push({ y0, y1, x0: s.x0 });
    }
    open.forEach((o) => close(o, s.x0));
    open = next;
  }
  open.forEach((o) => close(o, xs[xs.length - 1]));
  return out;
}
const bbox = (p: Pt[]): Rect => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };

export type Level = 0 | 1 | 2 | 3;
type SRoom = { poly: Pt[]; group: RoomGroup; name?: string; area?: string; value?: number };
export type PlanSpec = {
  rooms: SRoom[]; kindOf?: import("../src/index").KindOf; windows?: [number, number, number][]; doors?: [number, number, number, boolean][];
  apts?: { x: number; y: number; w: number; h: number; type: string; id: string }[]; aptOutline?: (a: any) => { x: number; y: number; width: number; height: number };
  furniture?: Rect[]; free?: Rect; selectedRoom?: number; selectedWall?: string | null; vb: { x: number; y: number; w: number; h: number }; dim?: [number, number, number]; grid?: boolean; empty?: string[]; floorTag?: string;
};
/** a plan as positioned elements at level `lv`, `S` px per metre */
export function drawPlan(sp: PlanSpec, lv: Level, S = 60): { html: string; width: number; height: number } {
  const VB = sp.vb, G = WALL_M.inner / 2;
  const X = (m: number) => r1((m - VB.x) * S), Y = (m: number) => r1((m - VB.y) * S), L = (m: number) => r1(m * S);
  const box = (r: Rect, cls: string, style = "", attrs = "") => `<div class="${cls}"${attrs} style="left:${X(r.x)}px;top:${Y(r.y)}px;width:${L(r.w)}px;height:${L(r.h)}px;${style}"></div>`;
  const line = (a: Pt, b: Pt, cls: string, wpx: number) => {
    const v = Math.abs(a[0] - b[0]) < 1e-6, x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    return v ? `<div class="${cls}" style="left:${r1(X(x) - wpx / 2)}px;top:${Y(y)}px;width:${wpx}px;height:${L(Math.abs(b[1] - a[1]))}px"></div>`
      : `<div class="${cls}" style="left:${X(x)}px;top:${r1(Y(y) - wpx / 2)}px;width:${L(Math.abs(b[0] - a[0]))}px;height:${wpx}px"></div>`;
  };
  const roomBg = (g: RoomGroup) => `var(--st-plan-${g})`;
  const POLY = sp.rooms.map((r) => r.poly);
  if (lv === 0) return level0(sp, S, X, Y, L, box, line);
  let o = "";
  sp.rooms.forEach((r) => {
    const bg = lv === 3 && r.value !== undefined ? rampColour(r.value) : r.group === "core" ? "color-mix(in srgb, var(--st-clay) 18%, var(--st-canvas))" : roomBg(r.group);
    o += box(bbox(r.poly), "pl-room" + (lv === 3 && r.value === undefined ? " pl-faded" : ""), `background:${bg}`, ` data-room="${r.group}" title="${r.name || r.group}"`);
  });
  for (const w of planWalls(POLY, { kindOf: sp.kindOf })) {
    const sel = lv === 1 && w.id === sp.selectedWall;
    o += `<div class="pl-wall" data-kind="${w.kind}" title="${w.kind} wall, ${(w.kind === "facade" ? WALL_M.facade : w.kind === "inner" ? WALL_M.inner : WALL_M.boundary).toFixed(2)} m">` + rects(w.rings).map((r) => box(r, "pl-wallpart" + (sel ? " pl-selected" : ""))).join("") + "</div>";
  }
  openSides(POLY).forEach(([a, b]) => { const v = Math.abs(a[0] - b[0]) < 1e-6; o += `<div class="pl-openside${v ? " v" : ""}" title="open side, no wall" style="left:${X(Math.min(a[0], b[0])) - (v ? 0.5 : 0)}px;top:${Y(Math.min(a[1], b[1])) - (v ? 0 : 0.5)}px;width:${v ? 1.1 : L(Math.abs(b[0] - a[0]))}px;height:${v ? L(Math.abs(b[1] - a[1])) : 1.1}px"></div>`; });
  sp.rooms.forEach((r) => { if (r.group === "core") o += coreSvg(bbox(r.poly), false, X, Y, L, S); });
  const emptyApts = (sp.apts ?? []).filter((a) => sp.empty?.includes(a.id));
  emptyApts.forEach((a) => o += box({ x: a.x + G, y: a.y + G, w: a.w - 2 * G, h: a.h - 2 * G }, "pl-empty", "", ` title="${a.id}: no interior yet"`));
  const inEmpty = (ri: number) => { const b = bbox(POLY[ri]); return emptyApts.some((a) => b.x >= a.x - 1e-6 && b.x + b.w <= a.x + a.w + 1e-6 && b.y >= a.y - 1e-6 && b.y + b.h <= a.y + a.h + 1e-6); };
  if (lv >= 1) {
    const outer = wallBand(WALL_M.facade, "inner"), inner = wallBand(WALL_M.inner, "inner"), boundary = wallBand(WALL_M.boundary, "inner");
    (sp.windows ?? []).forEach(([ri, x, y]) => {
      const ww = windowWidth(sp.rooms[ri].group), w = windowShape(POLY[ri], [x, y], ww, outer);
      o += `<div class="pl-window" title="window, ${ww.toFixed(2)} m">` + box(bbox(w.opening), "pl-window-open") + w.glass.map(([a, b]) => line(a, b, "pl-glass", 1)).join("") + "</div>";
    });
    (sp.doors ?? []).forEach(([ri, x, y, ent]) => {
      if (!ent && inEmpty(ri)) return;
      // the gap through the whole wall it sits in: its band from the wall's kind (a door on the hall wall cuts the 0.25 m boundary wall)
      const e = nearestEdge(POLY[ri], [x, y]), nrm = outwardNormal(POLY[ri], e.i);
      const kind = sp.kindOf?.(ri, e.i, [x, y], nrm) ?? (isExteriorAt(POLY, ri, [x, y], nrm) ? "facade" : "inner");
      const width = ent ? DOOR_DRAWN_M.entrance : DOOR_DRAWN_M.door, band = ent ? boundary : wallBand(wallThickness(kind), "inner");
      const d = doorShape(POLY[ri], [x, y], width, band);
      const room = sp.rooms[ri], floor = inEmpty(ri) ? "var(--st-canvas)" : lv === 3 && room.value !== undefined ? rampColour(room.value) : roomBg(room.group);
      const [h, tip] = d.leaf, u: Pt = [(tip[0] - h[0]) / width, (tip[1] - h[1]) / width];
      const ob = bbox(d.opening), mid: Pt = [ob.x + ob.w / 2, ob.y + ob.h / 2];
      const along: Pt = Math.abs(u[0]) > 0.5 ? [0, Math.sign(mid[1] - h[1]) || 1] : [Math.sign(mid[0] - h[0]) || 1, 0];
      const j: Pt = [h[0] + along[0] * width, h[1] + along[1] * width];
      const far: Pt = [tip[0] + j[0] - h[0], tip[1] + j[1] - h[1]];
      const right = far[0] > h[0], bottom = far[1] > h[1], cls = ent ? " pl-entrance" : "";
      const swing = `border-${right ? "right" : "left"}-style:solid;border-${bottom ? "bottom" : "top"}-style:solid;border-${bottom ? "bottom" : "top"}-${right ? "right" : "left"}-radius:100%`;
      let arrow = "";
      if (ent) {
        const n = d.normal, out = band[1] + 9 / S, c: Pt = [d.middle[0] + n[0] * out, d.middle[1] + n[1] * out];
        const dir = n[0] > 0.5 ? "left" : n[0] < -0.5 ? "right" : n[1] > 0.5 ? "up" : "down";
        arrow = `<div class="pl-arrow" data-dir="${dir}" style="left:${r1(X(c[0]) - 6)}px;top:${r1(Y(c[1]) - 6)}px"></div>`;
      }
      o += `<div class="pl-door${cls}" title="${ent ? "entrance" : "door"}, ${width.toFixed(2)} m">` + box(ob, "pl-door-gap", `background:${floor}`) + line(h, tip, "pl-door-leaf" + cls, ent ? 2.6 : 2.2)
        + `<div class="pl-door-swing${cls}" style="left:${X(Math.min(h[0], far[0]))}px;top:${Y(Math.min(h[1], far[1]))}px;width:${L(width)}px;height:${L(width)}px;${swing}"></div>` + arrow + "</div>";
    });
  }
  if (lv === 2) {
    (sp.furniture ?? []).forEach((f) => o += box(f, "pl-furniture", "", ' title="furniture"'));
    if (sp.free) o += box(sp.free, "pl-free", "", ' title="free area"');
    if (sp.selectedRoom !== undefined) o += box(bbox(POLY[sp.selectedRoom]), "pl-selected-room", "", ' title="selected room"');
  }
  if (lv >= 1 && sp.aptOutline) {
    const pts = new Map<string, Pt>();
    (sp.apts ?? []).forEach((a) => { const r = sp.aptOutline!(a); [[r.x, r.y], [r.x + r.width, r.y], [r.x + r.width, r.y + r.height], [r.x, r.y + r.height]].forEach((p) => pts.set(p.map((v) => v.toFixed(3)).join(","), p as Pt)); });
    if (lv === 1) pts.forEach((p) => o += `<div class="pl-handle" title="corner" style="left:${X(p[0])}px;top:${Y(p[1])}px"></div>`);
  }
  sp.rooms.forEach((r) => {
    if (!r.name || inEmpty(sp.rooms.indexOf(r))) return;
    const quiet = r.group === "corridor" || r.group === "core";
    const floor = lv === 3 && r.value !== undefined ? rampColour(r.value) : undefined, ink = floor ? `color:${inkOn(floor)};` : "";
    const b = bbox(r.poly);
    const score = lv >= 2 && r.value !== undefined ? `<span class="pl-score" style="${lv === 3 ? "background:transparent;" + ink : `background:${rampColour(r.value)}`}">${r.value.toFixed(2)}</span>` : "";
    o += `<div class="pl-label${quiet ? " quiet" : ""}" style="left:${X(b.x + b.w / 2)}px;top:${Y(b.y + b.h / 2)}px;--halo:${floor ?? roomBg(r.group)};${ink}"><span class="pl-name">${r.name}</span>${quiet || !r.area ? "" : `<span class="pl-second">${score}<span class="pl-area" style="${ink}">${r.area} m²</span></span>`}</div>`;
  });
  emptyApts.forEach((a) => { const r = sp.aptOutline ? sp.aptOutline(a) : { width: a.w, height: a.h }; o += `<div class="pl-emptytag" style="left:${X(a.x + a.w / 2)}px;top:${Y(a.y + a.h / 2)}px"><span class="pl-pill">${a.id}</span><b>${a.type}</b><i>${(r.width * r.height).toFixed(1)} m²</i></div>`; });
  if (sp.floorTag && sp.apts?.length) { const x0 = Math.min(...sp.apts.map((a) => a.x)), y0 = Math.min(...sp.apts.map((a) => a.y)); o += `<div class="l0-floor" style="left:${X(x0 - WALL_M.facade)}px;top:${r1(Y(y0 - WALL_M.facade) - 22)}px">${sp.floorTag}</div>`; }
  if (sp.dim) { const [a, b, y] = sp.dim; o += `<div class="pl-dim" title="overall dimension" style="left:${X(a)}px;top:${r1(Y(y) + 22)}px;width:${L(b - a)}px"><span>${dimText(b - a)}</span></div>`; }
  const width = L(VB.w), height = L(VB.h);
  return { html: `<div class="pl-plan${sp.grid === false ? "" : " st-canvas"}" style="width:${width}px;height:${height}px;--st-cell:${L(0.625)}px;--st-grid-x:${X(0)}px;--st-grid-y:${Y(0)}px">${o}</div>`, width, height };
}

/** the core's plan as the package draws it (PlanCore: the studio's stair and lift), an svg over the core's box */
function coreSvg(g: Rect, outline: boolean, X: (m: number) => number, Y: (m: number) => number, L: (m: number) => number, S: number) {
  return `<svg class="st-plan pl-coresvg" aria-label="core: stair and lift" viewBox="${g.x} ${g.y} ${g.w} ${g.h}" style="left:${X(g.x)}px;top:${Y(g.y)}px;width:${L(g.w)}px;height:${L(g.h)}px">${html(<PlanCore x={g.x} y={g.y} w={g.w} h={g.h} outline={outline} entry="bottom" k={1 / S} />)}</svg>`;
}
/** the earlier core symbol (a square lift, treads below), no longer drawn */
function coreSymbol(g: Rect, X: (m: number) => number, Y: (m: number) => number, L: (m: number) => number, line: (a: Pt, b: Pt, cls: string, wpx: number) => string) {
  const lw = Math.min(g.w - 0.5, 1.6), lx = g.x + (g.w - lw) / 2, ly = g.y + 0.35;
  let o = `<div class="l0-lift" title="lift" style="left:${X(lx)}px;top:${Y(ly)}px;width:${L(lw)}px;height:${L(lw)}px"></div>`;
  const sy0 = ly + lw + 0.35, sy1 = g.y + g.h - 0.35, n = Math.floor((sy1 - sy0) / 0.28);
  let treads = "";
  for (let k = 0; k <= n; k++) treads += line([lx, sy0 + k * 0.28], [lx + lw, sy0 + k * 0.28], "l0-tread", 1);
  return o + `<div class="l0-stair" title="stair">${treads}${line([lx + lw / 2, sy0], [lx + lw / 2, sy0 + n * 0.28], "l0-walk", 1)}</div>`;
}
/** a dimension in metres as the studio writes it: centimetres, a half centimetre as a raised 5 (16.87⁵) */
const dimText = (v: number) => { const s = v.toFixed(3); return s.endsWith("5") ? `${s.slice(0, -1)}<sup>5</sup>` : v.toFixed(2); };

/** level 0, the studio's subdivision canvas: no wall thickness; each
 *  apartment its type colour at 55 % over the canvas inside a 1.5 px light outline on the walls' centre lines, the type
 *  and area at its centre, the core in clay with its stair and lift, the entrances as leaf and swing, the corners as
 *  handles, the floor tag above and the overall dimensions outside. */
function level0(sp: PlanSpec, S: number, X: (m: number) => number, Y: (m: number) => number, L: (m: number) => number,
  box: (r: Rect, cls: string, style?: string, attrs?: string) => string, line: (a: Pt, b: Pt, cls: string, wpx: number) => string) {
  const VB = sp.vb, G = WALL_M.inner / 2;
  let o = "";
  const apts = (sp.apts ?? []).map((a) => { const r = sp.aptOutline ? sp.aptOutline(a) : { x: a.x, y: a.y, width: a.w, height: a.h }; return { ...a, r: { x: r.x, y: r.y, w: r.width, h: r.height } }; });
  // corridor and core: the common part, the core in clay
  sp.rooms.forEach((rm) => {
    if (rm.group !== "corridor" && rm.group !== "core") return;
    const b = bbox(rm.poly), g = { x: b.x - G, y: b.y - G, w: b.w + 2 * G, h: b.h + 2 * G };
    o += box(g, rm.group === "core" ? "l0-core" : "l0-common", "", ` title="${rm.group}"`);
    if (rm.group === "core") {
      // the core's plan: the lift (a square with its cross) above, the stair's treads below, a walking line
      o += coreSvg(g, false, X, Y, L, S);
    }
  });
  apts.forEach((a) => o += box(a.r, "l0-apt", `--t:var(--st-type-${a.type})`, ` title="${a.id}, ${a.type}"`));
  // entrances, the studio's at this zoom: a gap in the outline, the sill in clay, the arrow outside pointing in (PlanEntrance)
  (sp.doors ?? []).filter((d) => d[3]).forEach(([ri, x, y]) => {
    const vb = { x: x - 1.2, y: y - 1.2, w: 2.4, h: 2.4 };
    o += `<svg class="st-plan pl-coresvg" aria-label="entrance" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" style="left:${X(vb.x)}px;top:${Y(vb.y)}px;width:${L(vb.w)}px;height:${L(vb.h)}px">${html(<PlanEntrance room={sp.rooms[ri].poly} at={[x, y]} k={1 / S} offset={WALL_M.boundary / 2 - G} />)}</svg>`;
  });
  // labels: type bold, area below
  apts.forEach((a) => o += `<div class="l0-label" style="left:${X(a.r.x + a.r.w / 2)}px;top:${Y(a.r.y + a.r.h / 2)}px"><b>${a.type}</b><span>${(a.r.w * a.r.h).toFixed(1)} m²</span></div>`);
  // corner handles, once per point
  const pts = new Map<string, Pt>();
  apts.forEach(({ r }) => [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].forEach((p) => pts.set(p.map((v) => v.toFixed(3)).join(","), p as Pt)));
  pts.forEach((p) => o += `<div class="l0-handle" title="corner" style="left:${X(p[0])}px;top:${Y(p[1])}px"></div>`);
  // the floor tag and the overall dimensions
  const all = apts.map((a) => a.r), x0 = Math.min(...all.map((r) => r.x)), x1 = Math.max(...all.map((r) => r.x + r.w)), y0 = Math.min(...all.map((r) => r.y)), y1 = Math.max(...all.map((r) => r.y + r.h));
  o += `<div class="l0-floor" style="left:${X(x0)}px;top:${r1(Y(y0) - 26)}px">FLOOR 2 · ${apts.length} units</div>`;
  o += `<div class="l0-dim" title="overall length" style="left:${X(x0)}px;top:${r1(Y(y1) + 30)}px;width:${L(x1 - x0)}px"><span>${dimText(x1 - x0)}</span></div>`;
  o += `<div class="l0-dim l0-dim-v" title="overall depth" style="left:${r1(X(x1) + 30)}px;top:${Y(y0)}px;height:${L(y1 - y0)}px"><span>${dimText(y1 - y0)}</span></div>`;
  const width = L(VB.w), height = L(VB.h);
  return { html: `<div class="pl-plan pl-l0 st-canvas" style="width:${width}px;height:${height}px;--st-cell:${L(0.625)}px;--st-grid-x:${X(0)}px;--st-grid-y:${Y(0)}px">${o}</div>`, width, height };
}

// ---------- level 2 from a real engine result ----------
// One furnished 4r apartment of the Furnisher's archive (case a60e4f9e, the engine's answer as exported for the studio,
// copied to case-4r.json): rooms, walls by kind, windows, doors with the engine's hinge, every piece of furniture in the
// library's own linework, drawn with the package's plan components exactly as the Furnisher draws them. Each element is
// its own <svg> over the same frame, so it can be selected and commented on alone.
type CaseRoom = { id: string; type: string; area: number; polygon: Pt[]; windows: Pt[]; score?: number; doors?: { rect: Pt[]; width: number; hingeAtIndex: number }[];
  steps?: { name: string; geometry: { closed: boolean; points: Pt[] }[]; bbox: Pt[]; smallBbox: Pt[] }[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const CASE: { id: string; type: string; panel: number; walls: KindRun[]; doors: Pt[]; rooms: CaseRoom[] } = require("./case-4r.json");
const PIECE: Record<string, string> = { Bed: "Bed", Wardrobe: "Wardrobe", Sofa: "Sofa", Dining: "Dining table", Kitchen: "Kitchen", Bathtube: "Bathtub", Toilet: "Toilet", Sinc: "Washbasin", Shower: "Shower" };
const roomName = (t: string) => (t === "Children" ? "Children's room" : t);

export function furnished(S = 62, opts: { zonesIn?: string; selected?: string; level?: 2 | 3 } = {}) {
  const L3 = opts.level === 3;
  const D = (p: Pt): Pt => [p[0], -p[1]];
  const R = CASE.rooms.map((r) => r.polygon.map(D));
  const kindOf = kindFromRuns(CASE.walls.map((w) => ({ ...w, a: D(w.a), b: D(w.b) })), CASE.panel / 2);
  const kindAt = (ri: number, ei: number, p: Pt): WallKind => { const n = outwardNormal(R[ri], ei); return kindOf(ri, ei, p, n) ?? (isExteriorAt(R, ri, p, n) ? "facade" : "inner"); };
  const seg = (q: Pt, a: Pt, b: Pt) => { const d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1, t = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2)); return Math.hypot(q[0] - a[0] - d[0] * t, q[1] - a[1] - d[1] * t); };
  const edgeNear = (q: Pt, only?: number) => { let best: { ri: number; ei: number; d: number } | null = null; CASE.rooms.forEach((r, ri) => { if (only !== undefined && ri !== only) return; r.polygon.forEach((a, ei) => { const d = seg(q, a, r.polygon[(ei + 1) % r.polygon.length]); if (d <= 0.03 && (!best || d < best.d)) best = { ri, ei, d }; }); }); return best as { ri: number; ei: number; d: number } | null; };
  // frame: the rooms' bounds plus the facade and room for the dimensions
  const all = R.flat(), x0 = Math.min(...all.map((p) => p[0])) - WALL_M.facade, x1 = Math.max(...all.map((p) => p[0])) + WALL_M.facade;
  const y0 = Math.min(...all.map((p) => p[1])) - WALL_M.facade, y1 = Math.max(...all.map((p) => p[1])) + WALL_M.facade;
  const pad = 0.9, vb = { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad + 0.6, h: y1 - y0 + 2 * pad + 0.6 };
  const W = r1(vb.w * S), H = r1(vb.h * S), k = 1 / S;
  const layer = (inner: ReactNode, name: string, cls = "") => `<svg class="st-plan pl-layer${cls ? " " + cls : ""}" data-name="${name}" aria-label="${name}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${W}" height="${H}">${html(inner)}</svg>`;
  let o = layer(<PlanDefs k={k} />, "defs");
  CASE.rooms.forEach((r, i) => o += layer(<path className="st-plan-room" data-room={roomGroup(r.type)} d={"M" + R[i].map((p) => p.join(" ")).join("L") + "Z"} />, `${roomName(r.type)}, floor`));
  const wallOpts = { facade: WALL_M.facade, boundary: WALL_M.boundary, inner: WALL_M.inner, facadeSide: "inner" as const, boundarySide: "inner" as const, innerSide: "inner" as const, kindOf };
  const openings: Pt[][] = [], later: string[] = [], papers: ReactNode[] = [];
  CASE.rooms.forEach((r, ri) => r.windows.forEach((c) => {
    const width = windowWidth(r.type), band = wallBand(WALL_M.facade, "inner");
    openings.push(L3 ? windowDetail(R[ri], D(c), width, band).opening : windowShape(R[ri], D(c), width, band).opening);
    if (L3) papers.push(<PlanWindow key={papers.length} room={R[ri]} centre={D(c)} width={width} band={band} detail="cut" k={k} part="paper" />);
    later.push(layer(<PlanWindow room={R[ri]} centre={D(c)} width={width} band={band} detail={L3 ? "cut" : "plain"} k={k} part={L3 ? "lines" : "all"} />, `window, ${width.toFixed(2)} m`));
  }));
  // doors: one per group (one point, or a pair across a wall), on the room the engine opens it into, with its hinge
  const used = new Set<number>(), groups: number[][] = [];
  CASE.doors.forEach((p, i) => { if (used.has(i)) return; used.add(i); const g = [i]; CASE.doors.forEach((q, j) => { if (!used.has(j) && Math.hypot(p[0] - q[0], p[1] - q[1]) <= CASE.panel + 0.03) { used.add(j); g.push(j); } }); groups.push(g); });
  for (const g of groups) {
    if (g.length === 1 && onOpenSide(R, D(CASE.doors[g[0]]))) continue; // an open side: no wall, no door (the studio)
    let into = -1, at = CASE.doors[g[0]], hinge: "start" | "end" = "start", width: number | undefined, ei = -1;
    CASE.rooms.forEach((r, ri) => { if (into >= 0) return; const dd = r.doors?.find((x) => g.some((i) => Math.hypot((x.rect[0][0] + x.rect[1][0]) / 2 - CASE.doors[i][0], (x.rect[0][1] + x.rect[1][1]) / 2 - CASE.doors[i][1]) < 0.02));
      if (!dd) return; into = ri; const mid: Pt = [(dd.rect[0][0] + dd.rect[1][0]) / 2, (dd.rect[0][1] + dd.rect[1][1]) / 2], h = dd.hingeAtIndex === 0 ? dd.rect[0] : dd.rect[1]; at = mid; width = dd.width;
      const e = edgeNear(mid, ri); if (e) { ei = e.ei; const a = D(r.polygon[e.ei]), b = D(r.polygon[(e.ei + 1) % r.polygon.length]), u = [b[0] - a[0], b[1] - a[1]], hd = D(h), md = D(mid); hinge = (hd[0] - md[0]) * u[0] + (hd[1] - md[1]) * u[1] < 0 ? "start" : "end"; } });
    if (into < 0) { const e = edgeNear(at); if (!e) continue; into = e.ri; ei = e.ei; }
    if (ei < 0) ei = edgeNear(at, into)?.ei ?? 0;
    const kind = kindAt(into, ei, D(at)), entrance = g.length === 1 && kind !== "inner";
    openings.push(doorShape_(R[into], D(at), (entrance ? undefined : width) ?? (entrance ? DOOR_DRAWN_M.entrance : DOOR_DRAWN_M.door), wallBand(wallThickness(kind), "inner"), hinge).opening);
    later.push(layer(<PlanDoor room={R[into]} at={D(at)} band={wallBand(wallThickness(kind), "inner")} into={roomGroup(CASE.rooms[into].type)} entrance={entrance} hinge={hinge} width={entrance ? undefined : width} k={k} />,
      entrance ? "entrance, 1.00 m" : `door into ${roomName(CASE.rooms[into].type).toLowerCase()}, ${(width ?? 0.9).toFixed(2)} m`));
  }
  // level 2: the walls solid by kind, one run per element (PlanWalls). Level 3, the studio's build-up (PlanWalls detail
  // "buildup", drawn here one run per element): the CLT hatched, the facade's insulation with its wave and its cladding,
  // the windows' paper, the grid ticks, then the cut's outline over them all
  if (!L3) planWalls(R, wallOpts).forEach((x) => o += layer(<g className="st-plan-walls"><path className="st-plan-wallfill" data-kind={x.kind} fillRule="evenodd" d={ringsPath(x.rings)} /></g>, `${x.kind} wall, ${wallThickness(x.kind).toFixed(2)} m`));
  const ppm = S, wt = planWeights(ppm), sp = Math.max(3 / S, 0.03);
  if (L3) {
  o += layer(<defs><pattern id="cv-clt" patternUnits="userSpaceOnUse" width={sp} height={sp} patternTransform="rotate(45)"><rect className="st-plan-clt-bg" width={sp} height={sp} /><line className="st-plan-clt-line" x1={0} y1={0} x2={0} y2={sp} strokeWidth={wt.light} /></pattern></defs>, "hatch");
  const runs = new Map<string, ReturnType<typeof wallLayers>>();
  for (const l of wallLayers(R, wallOpts)) runs.set(l.id, [...(runs.get(l.id) ?? []), l]);
  runs.forEach((ls) => o += layer(<g className="st-plan-walls buildup">{ls.map((x, j) => x.layer === "panel"
    ? <path key={j} className="st-plan-clt" fillRule="evenodd" d={ringsPath(x.rings)} fill="url(#cv-clt)" strokeWidth={wt.div} />
    : <g key={j}><path className={x.layer === "insulation" ? "st-plan-ins" : "st-plan-clad"} fillRule="evenodd" d={ringsPath(x.rings)} strokeWidth={wt.div} />{x.wave ? <path className="st-plan-ins-wave" d={x.wave} strokeWidth={wt.light} /> : null}</g>)}</g>,
    `${ls[0].kind} wall, ${wallThickness(ls[0].kind).toFixed(2)} m${ls.length > 1 ? ": panel, insulation, cladding" : ", one panel"}`));
  const cut = wallOutline(planWalls(R, wallOpts), openings);
  if (papers.length) o += layer(<g>{papers}</g>, "windows, the opening seen from above");
  const tk = gridTicks(R, openings);
  if (tk.length) o += layer(<g className="st-plan-walls buildup"><path className="st-plan-tick" d={tk.map(([a, b]) => `M${+a[0].toFixed(4)} ${+a[1].toFixed(4)}L${+b[0].toFixed(4)} ${+b[1].toFixed(4)}`).join("")} strokeWidth={wt.div} /></g>, "grid ticks, every 0.625 m");
  if (cut) o += layer(<g className="st-plan-walls buildup"><path className="st-plan-cut" d={cut} strokeWidth={wt.cut} /></g>, "the cut, the walls' outline");
  }
  if (openSides(R).length) o += layer(<PlanOpenSides rooms={R} />, "open side, no wall");
  o += later.join("");
  // furniture: each piece in the library's linework; the free areas of one room
  const path = (p: Pt[], closed = true) => "M" + p.map((q) => D(q).map((v) => +v.toFixed(4)).join(" ")).join("L") + (closed ? "Z" : "");
  CASE.rooms.forEach((r) => (r.steps ?? []).forEach((s) => o += layer(<g>{s.geometry.map((g, j) => <path key={j} className="st-plan-furniture" d={path(g.points, g.closed)} />)}</g>, `${PIECE[s.name] ?? s.name} in ${roomName(r.type).toLowerCase()}`)));
  CASE.rooms.forEach((r) => { if (r.id !== opts.zonesIn) return; (r.steps ?? []).forEach((s) => { if (s.bbox.length && s.smallBbox.length) o += layer(<path className="st-plan-free" fillRule="evenodd" d={path(s.bbox) + path(s.smallBbox)} />, `free area of the ${(PIECE[s.name] ?? s.name).toLowerCase()}`); }); });
  const sel = CASE.rooms.findIndex((r) => r.id === opts.selected);
  if (sel >= 0) o += layer(<path className="st-plan-selected" d={"M" + R[sel].map((p) => p.join(" ")).join("L") + "Z"} />, "selected room");
  // labels: at the centre of the largest rectangle part of the room (the centroid of an L can fall outside)
  CASE.rooms.forEach((r, i) => {
    const parts = rects([R[i]]).sort((a, b) => b.w * b.h - a.w * a.h), c = parts[0];
    const g = roomGroup(r.type), score = r.score !== undefined ? r.score.toFixed(0) : undefined;
    o += layer(<PlanLabel x={c.x + c.w / 2} y={c.y + c.h / 2} name={roomName(r.type)} group={g} k={k} size={L3 ? 1.35 : 1} area={r.area.toFixed(1)} score={score} scoreFill={score ? rampColour(r.score!, 0, 100) : undefined} />, `${roomName(r.type)} label`);
  });
  o += layer(<PlanDimension a={[x0, y1]} b={[x1, y1]} offset={-24} k={k} />, `overall width ${(x1 - x0).toFixed(2)} m`);
  o += layer(<PlanDimension a={[x1, y1]} b={[x1, y0]} offset={-24} k={k} />, `overall depth ${(y1 - y0).toFixed(2)} m`);
  return { html: `<div class="pl-stack st-canvas${L3 ? " st-plan-d3" : ""}" style="width:${W}px;height:${H}px;--st-cell:${r1(0.625 * S)}px;--st-grid-x:${r1(-vb.x * S)}px;--st-grid-y:${r1(-vb.y * S)}px">${o}</div>`, width: W, height: H };
}

/** the furniture legend: every piece of the case alone, at one scale, with its name and size */
export function pieces(S = 90) {
  const seen = new Set<string>(), out: string[] = [];
  for (const r of CASE.rooms) for (const st of r.steps ?? []) {
    if (seen.has(st.name)) continue; seen.add(st.name);
    const ps = st.geometry.flatMap((g) => g.points), xs = ps.map((p) => p[0]), ys = ps.map((p) => -p[1]);
    const bx = Math.min(...xs), by = Math.min(...ys), bw = Math.max(...xs) - bx, bh = Math.max(...ys) - by, m = 0.12;
    const d = (p: Pt[], c: boolean) => "M" + p.map((q) => `${+(q[0]).toFixed(4)} ${+(-q[1]).toFixed(4)}`).join("L") + (c ? "Z" : "");
    const svg = `<svg class="st-plan" viewBox="${bx - m} ${by - m} ${bw + 2 * m} ${bh + 2 * m}" width="${r1((bw + 2 * m) * S)}" height="${r1((bh + 2 * m) * S)}">${html(<g>{st.geometry.map((g, j) => <path key={j} className="st-plan-furniture" d={d(g.points, g.closed)} />)}</g>)}</svg>`;
    out.push(`<div class="pl-piece" data-name="${PIECE[st.name] ?? st.name}"><div class="pl-piece-art" data-room="${roomGroup(r.type)}">${svg}</div><b>${PIECE[st.name] ?? st.name}</b><span>${bw.toFixed(2)} × ${bh.toFixed(2)} m · ${st.geometry.length} lines · in ${roomName(r.type).toLowerCase()}</span></div>`);
  }
  return out.join("");
}

/** the gallery's sample floor */
export function planMarkup(lv: Level, S = 60) {
  const { ROOMS, POLY, APTS, WINDOWS, DOORS, KIND_OF, PARTY_ID, FURNITURE, VB, G, aptOutline } = SAMPLE;
  const furniture = [...FURNITURE.matchAll(/M([\d.]+) ([\d.]+) h([\d.]+) v([\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  return drawPlan({ rooms: ROOMS.map((r, i) => ({ poly: POLY[i], group: r.group, name: r.name, area: r.area, value: r.value })), kindOf: KIND_OF, windows: WINDOWS, doors: DOORS, apts: APTS, aptOutline,
    furniture, free: { x: 0.5, y: 1.4, w: 2.4, h: 0.75 }, selectedRoom: 0, selectedWall: PARTY_ID, vb: VB, dim: [G - WALL_M.facade, 19.375 - G + WALL_M.facade, 8.75 - G + WALL_M.facade], empty: lv === 1 ? ["A2"] : [], floorTag: `FLOOR 2 · ${APTS.length} units` }, lv, S);
}

/** small scenes for the element sheet: one room or two, a window, a door, an entrance, each from the package's geometry */
const rr = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
export function scenes(S = 70) {
  const vb = (w: number, h: number) => ({ x: -0.6, y: -0.6, w: w + 1.2, h: h + 1.2 });
  const kinds = (k: "facade" | "corridor" | "inner") => drawPlan({ rooms: [{ poly: rr(0, 0, 2.6, 1.3), group: k === "inner" ? "bedroom" : "living" }], kindOf: () => k, vb: vb(2.6, 1.3), grid: false }, 1, S).html;
  const win = drawPlan({ rooms: [{ poly: rr(0, 0, 3, 1.6), group: "living", name: "Living" }], windows: [[0, 1.5, 0]], vb: vb(3, 1.6), grid: false }, 1, S).html;
  const door = drawPlan({ rooms: [{ poly: rr(0, 0, 2, 1.6), group: "living" }, { poly: rr(2.15, 0, 2, 1.6), group: "bedroom" }], doors: [[1, 2.15, 0.8, false]], vb: vb(4.15, 1.6), grid: false }, 1, S).html;
  const ent = drawPlan({ rooms: [{ poly: rr(0, 0, 3.4, 1.4), group: "living" }, { poly: rr(0, 1.65, 3.4, 0.9), group: "corridor" }], doors: [[0, 1.7, 1.4, true]],
    kindOf: (ri, e, p) => (ri === 0 && Math.abs(p[1] - 1.4) < 0.02) || (ri === 1 && Math.abs(p[1] - 1.65) < 0.02) ? "corridor" : "facade", vb: vb(3.4, 2.55), grid: false }, 1, S).html;
  return { kinds, win, door, ent };
}

/** the plan's own CSS: the package's plan tokens on markup (plan.css styles the SVG version) */
export const PLAN_CSS = `
.pl-plan{position:relative;border-radius:12px;overflow:hidden;border:1px solid var(--st-line)}
.pl-bare .pl-plan{border:0;border-radius:0;overflow:visible}
.pl-plan>div,.pl-plan>div>div{position:absolute;box-sizing:border-box}
.pl-room{border-radius:0}
.pl-faded{opacity:var(--st-plan-fade)}
.pl-apt{border:0}
.pl-wall{left:0;top:0;width:0;height:0}
.pl-wallpart{background:var(--st-plan-wall)}
.pl-wallpart.pl-selected{background:var(--st-plan-selected)}
.pl-window{left:0;top:0;width:0;height:0}
.pl-window-open{background:var(--st-canvas)}
.pl-glass{background:var(--st-plan-glass)}
.pl-door{left:0;top:0;width:0;height:0}
.pl-door-leaf{background:var(--st-plan-wall)}
.pl-door-leaf.pl-entrance{background:var(--st-plan-entrance)}
.pl-door-swing{border:0 solid color-mix(in srgb, var(--st-plan-wall) 80%, transparent);border-width:1px}
.pl-door-swing.pl-entrance{border-color:var(--st-plan-entrance);border-width:1.2px}
.pl-arrow{width:12px;height:12px;background:var(--st-plan-entrance);clip-path:polygon(50% 100%, 0 20%, 100% 20%)}
.pl-arrow[data-dir="up"]{clip-path:polygon(50% 0, 0 80%, 100% 80%)}
.pl-arrow[data-dir="left"]{clip-path:polygon(0 50%, 80% 0, 80% 100%)}
.pl-arrow[data-dir="right"]{clip-path:polygon(100% 50%, 20% 0, 20% 100%)}
.pl-furniture{background:var(--st-plan-surface);border:1.1px solid var(--st-plan-furniture);border-radius:2px}
.pl-free{border:1px dashed color-mix(in srgb, var(--st-plan-free) 80%, transparent);background:repeating-linear-gradient(45deg, color-mix(in srgb, var(--st-plan-free) 55%, transparent) 0 1px, transparent 1px 6px)}
.pl-selected-room{border:2.5px solid var(--st-plan-selected)}
.pl-apt-line{border:3px solid;background:transparent}
.pl-tag{transform:translate(-50%,-50%);background:var(--st-ink);color:var(--st-oat);font:600 15px var(--st-mono);padding:4px 12px;border-radius:999px;white-space:nowrap}
.pl-label{transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:3px;white-space:nowrap;color:var(--st-plan-label);text-shadow:0 0 3px var(--halo),0 0 3px var(--halo),0 0 2px var(--halo)}
.pl-name{font:500 12px var(--st-sans)}
.pl-label.quiet .pl-name{color:var(--st-plan-area)}
.pl-second{display:flex;gap:6px;align-items:center}
.pl-area{font:400 10px var(--st-mono);color:var(--st-plan-area)}
.pl-score{font:700 11.5px var(--st-mono);color:#1A1917;padding:1px 4px;border-radius:4px;text-shadow:none}
.pl-l0{overflow:visible}
.l0-apt{background:color-mix(in srgb, var(--t) 55%, transparent);border:1.5px solid var(--st-ink)}
.l0-common{background:color-mix(in srgb, var(--st-ink) 4%, transparent);border:1.5px solid var(--st-ink)}
.l0-core{background:color-mix(in srgb, var(--st-clay) 18%, transparent);border:1.5px solid var(--st-clay)}
.l0-lift{border:1.5px solid var(--st-clay);background:linear-gradient(to top right, transparent calc(50% - .6px), color-mix(in srgb, var(--st-clay) 55%, transparent) 50%, transparent calc(50% + .6px)),linear-gradient(to bottom right, transparent calc(50% - .6px), color-mix(in srgb, var(--st-clay) 55%, transparent) 50%, transparent calc(50% + .6px))}
.l0-stair,.l0-door{left:0;top:0;width:0;height:0}
.l0-tread{background:color-mix(in srgb, var(--st-clay) 75%, transparent)}
.l0-walk{background:var(--st-clay);opacity:.6}
.l0-leaf{background:var(--st-ink)}
.l0-swing{border:0 solid color-mix(in srgb, var(--st-ink) 60%, transparent);border-width:.8px}
.l0-label{transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;white-space:nowrap}
.l0-label b{font:700 13px var(--st-sans);letter-spacing:.04em;color:var(--st-ink)}
.l0-label span{font:500 11px var(--st-sans);color:color-mix(in srgb, var(--st-ink) 70%, transparent)}
.l0-handle{width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#FFFFFF;border:1.5px solid var(--st-canvas)}
.l0-floor{font:700 11px var(--st-mono);letter-spacing:.1em;color:var(--st-gray-2);white-space:nowrap}
.l0-dim{height:0;border-top:1px solid color-mix(in srgb, var(--st-gray-2) 70%, transparent)}
.l0-dim::before,.l0-dim::after{content:"";position:absolute;top:-5px;width:1px;height:10px;background:color-mix(in srgb, var(--st-gray-2) 70%, transparent)}
.l0-dim::before{left:0}.l0-dim::after{right:0}
.l0-dim span{position:absolute;left:50%;top:6px;transform:translateX(-50%);font:600 11px var(--st-sans);color:var(--st-gray-2);white-space:nowrap}
.l0-dim sup{font-size:.7em;vertical-align:.5em}
.l0-dim-v{width:0;height:auto;border-top:0;border-left:1px solid color-mix(in srgb, var(--st-gray-2) 70%, transparent)}
.l0-dim-v::before,.l0-dim-v::after{top:auto;left:-5px;width:10px;height:1px}
.l0-dim-v::before{top:0}.l0-dim-v::after{bottom:0;right:auto}
.l0-dim-v span{left:8px;top:50%;transform:translateY(-50%) rotate(90deg);transform-origin:center}
.pl-stack{position:relative;border-radius:12px;overflow:hidden;border:1px solid var(--st-line)}
.pl-stack>svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.pl-stack>svg *{pointer-events:visiblePainted}
.pl-stack .st-plan-furniture,.pl-piece .st-plan-furniture{fill:color-mix(in srgb, var(--st-ink) 9%, transparent);stroke:color-mix(in srgb, var(--st-ink) 82%, transparent)}
.pl-stack .st-plan-door-swing{stroke-dasharray:none;stroke-width:1px}
.pl-pieces{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.pl-piece{display:flex;flex-direction:column;gap:6px}
.pl-piece-art{height:250px;border-radius:12px;display:grid;place-items:center;background:var(--st-plan-other)}
.pl-piece-art[data-room="living"]{background:var(--st-plan-living)}.pl-piece-art[data-room="bedroom"]{background:var(--st-plan-bedroom)}.pl-piece-art[data-room="children"]{background:var(--st-plan-children)}
.pl-piece-art[data-room="kitchen"],.pl-piece-art[data-room="open-kitchen"]{background:var(--st-plan-open-kitchen)}.pl-piece-art[data-room="bathroom"]{background:var(--st-plan-bathroom)}
.pl-piece-art svg{max-width:92%;max-height:92%;width:auto;height:auto}
.pl-piece b{font:600 14px var(--st-sans);color:var(--st-ink)}.pl-piece span{font:400 12px var(--st-mono);color:var(--st-gray)}
.pl-core{left:0;top:0;width:0;height:0}
.pl-plan>svg.pl-coresvg{position:absolute;overflow:visible}
.pl-openside{background:repeating-linear-gradient(90deg, color-mix(in srgb, var(--st-gray) 90%, transparent) 0 4px, transparent 4px 7px)}
.pl-openside.v{background:repeating-linear-gradient(180deg, color-mix(in srgb, var(--st-gray) 90%, transparent) 0 4px, transparent 4px 7px)}
.pl-core div{position:absolute;box-sizing:border-box}
.pl-empty{background:repeating-linear-gradient(135deg, color-mix(in srgb, var(--st-ink) 16%, transparent) 0 1px, transparent 1px 9px), var(--st-canvas)}
.pl-emptytag{transform:translate(-50%,-50%);display:grid;grid-template-columns:auto auto;gap:3px 6px;align-items:center;justify-items:center;white-space:nowrap}
.pl-pill{font:600 12px var(--st-mono);color:var(--st-ink);border:1.3px solid var(--st-ink);border-radius:999px;padding:1px 8px;background:var(--st-canvas)}
.pl-emptytag b{font:700 12px var(--st-sans);color:var(--st-ink)}
.pl-emptytag i{grid-column:1 / span 2;font:500 10px var(--st-mono);font-style:normal;color:var(--st-plan-area)}
.pl-handle{width:8px;height:8px;margin:-4px 0 0 -4px;background:#FFFFFF;border:1px solid var(--st-canvas)}
.pl-plan .l0-floor{position:absolute}
.pl-dim sup{font-size:.7em;vertical-align:.5em}
.pl-dim{height:0;border-top:.8px solid var(--st-plan-dim-line)}
.pl-dim::before,.pl-dim::after{content:"";position:absolute;top:-5px;width:.8px;height:10px;background:var(--st-plan-dim-line);transform:rotate(45deg)}
.pl-dim::before{left:0}.pl-dim::after{right:0}
.pl-dim span{position:absolute;left:50%;top:5px;transform:translateX(-50%);font:500 10px var(--st-mono);color:var(--st-plan-dim-text)}
`;

// ---------- components as markup ----------
const noop = () => undefined;
export const header = (app: AppName | "home", engine?: "ready" | "busy", action?: string) => html(<AppHeader app={app} engine={engine}>{action ? <button className="st-topbtn">{action}</button> : null}</AppHeader>);
export const about = (app: AppName | "home") => html(<About app={app} onClose={noop} />);
export const partners = () => html(<PartnerLogos />);
export const states = () => html(<>
  <Section title="Engine state"><div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{(["ready", "busy", "down", "unknown"] as const).map((s) => <EngineChip key={s} state={s} />)}</div></Section>
  <Section title="Error"><ErrorNote title="The engine did not answer" text="Shown with what happened and a way back." onRetry={noop} /></Section>
  <Section title="This result" tag="st-table"><table className="st-table"><tbody><tr><td>Apartment area</td><td className="num">63.2 m²</td></tr><tr><td>Rooms drawn</td><td className="num">5</td></tr><tr><td>Circulation share</td><td className="num">11 %</td></tr></tbody></table></Section>
</>);
export const busy = () => html(<Busy title="Generating" sub="Step 1 of 3" />);
export const icons = (names: string[]) => names.map((n) => ({ n, svg: html(<Icon name={n as never} />) }));
export const tools = () => (Object.keys(APPS) as AppName[]).map((a) => ({ a, title: APPS[a].title, line: APPS[a].line, glyph: html(<Glyph name={a} />) }));

/** the app frame with the plan as markup in its stage */
export function frame(lv: Level, running = false): string {
  const p = planMarkup(lv, 33);
  const views = ["Rooms", "Furniture", "Measure"];
  return html(
    <AppShell app="layout" engine={running ? "busy" : "ready"}
      leftTitle="Apartment" leftBadge="A3" rightTitle="Result" rightBadge="3 of 8"
      left={<>
        <Section title="Source"><div className="st-seg"><button className="active">From the archive</button><button>Draw an outline</button></div></Section>
        <Section title="Rooms"><div className="st-slider-row"><input className="st-slider" type="range" min={1} max={5} defaultValue={3} /><span className="st-slider-val">3</span></div></Section>
        <Section title="Apartments in the archive"><div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>{["A3 · 63 m²", "A1 · 47 m²", "A2 · 30 m²", "A4 · 47 m²", "B2 · 84 m²", "B5 · 100 m²"].map((a, i) => <button key={a} className="st-btn st-btn--secondary st-btn--sm" style={i === 0 ? { borderColor: "var(--st-clay)" } : undefined}>{a}</button>)}</div></Section>
      </>}
      right={<>
        <Section title="This result"><table className="st-table"><tbody><tr><td>Apartment area</td><td>63.2 m²</td></tr><tr><td>Rooms drawn</td><td>5</td></tr><tr><td>Circulation share</td><td>11 %</td></tr></tbody></table></Section>
        <Section title="All 8 results"><div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <button key={n} className="st-btn st-btn--secondary st-btn--sm" style={n === 3 ? { borderColor: "var(--st-clay)" } : undefined}>{n}</button>)}</div></Section>
      </>}
      run={running
        ? <RunLine running message="Drawing layouts for A3" detail="3 of 8 done" progress={3 / 8} onStop={noop} />
        : <RunLine message="about 6 s on the GPU" action={<button className="st-btn st-btn--primary st-btn--sm">Generate</button>}><span className="st-chip st-chip--on">A3 · 3 rooms</span><span className="st-chip">8 samples</span></RunLine>}>
      <div className="st-stage-fill" style={{ display: "grid", placeItems: "center", padding: "70px 40px 110px" }}>
        <div className="pl-bare" dangerouslySetInnerHTML={{ __html: p.html.replace(" st-canvas", "") }} />
      </div>
      <CanvasPill at="top-left"><b>Result</b><span style={{ color: "var(--st-ink-2)" }}>3 of 8</span><span style={{ fontFamily: "var(--st-mono)", fontSize: 11, color: "var(--st-gray)" }}>seed 4127</span></CanvasPill>
      <CanvasPill at="top-right" round>{views.map((v, i) => <button key={v} aria-pressed={i + 1 === lv}>{v}</button>)}<button aria-label="Fit the plan"><Icon name="fit" /></button></CanvasPill>
      <CanvasPill at="left"><button aria-label="Zoom in"><Icon name="plus" /></button><button aria-label="Zoom out"><Icon name="minus" /></button></CanvasPill>
    </AppShell>,
  );
}

// ---------- acting on a selection: the selection bar and the context menu ----------
const A = PLAN_ACTIONS;
/** the menus of the plan's elements, as a proposal: what each offers */
export const MENUS: { title: string; sub: string; facts: [string, string][]; entries: MenuEntry[] }[] = [
  { title: "Bed", sub: "Furniture · bedroom", facts: [["Size", "1.60 × 2.00 m"], ["Free area", "0.60 m each side"], ["Placed by", "the engine"]],
    entries: [A.rotate, A.mirror, A.mirrorV, "-", A.duplicate, A.replace, A.lock, "-", A.info, "-", A.delete] },
  { title: "Door", sub: "Door · into the bedroom", facts: [["Width", "0.90 m"], ["Opens", "inward, hinge left"]],
    entries: [{ id: "flip", label: "Swing to the other side", icon: "swap", keys: "F" }, A.mirror, { ...A.edit, label: "Edit width…" }, "-", A.info, "-", A.delete] },
  { title: "Window", sub: "Window · living room facade", facts: [["Width", "1.50 m"], ["Wall", "facade, 0.35 m"]],
    entries: [{ ...A.edit, label: "Edit width…" }, { id: "centre", label: "Centre on the wall", icon: "fit" }, A.duplicate, "-", A.info, "-", A.delete] },
  { title: "Wall", sub: "Wall · party, 0.25 m", facts: [["Length", "3.13 m"], ["Between", "A3 and A4"]],
    entries: [{ title: "Kind" }, { id: "k-facade", label: "Facade" }, { id: "k-party", label: "Party wall", checked: true }, { id: "k-inner", label: "Inner wall" }, "-", { id: "open", label: "Make it an open side", icon: "minus" }, { id: "door", label: "Add a door", icon: "plus" }, { id: "window", label: "Add a window", icon: "plus", disabled: true }, "-", A.info] },
  { title: "Living room", sub: "Room · A1", facts: [["Area", "24.6 m²"], ["Score", "0.82"], ["Pieces", "4"]],
    entries: [{ id: "type", label: "Change the room type…", icon: "edit" }, { id: "furnish", label: "Furnish again", icon: "refresh", keys: "Ctrl R" }, { id: "free", label: "Show free areas", icon: "layers", checked: true }, "-", { id: "merge", label: "Open to the next room", icon: "minus" }, A.info, "-", { ...A.delete, label: "Clear the furniture" }] },
];
const noop2 = () => undefined;
/** the furnished case with its bed selected: the bar above it, the menu open beside it */
export function selectionScene(S = 62) {
  const p = furnished(S, {});
  const D = (q: Pt): Pt => [q[0], -q[1]];
  const all = CASE.rooms.map((r) => r.polygon.map(D)).flat(), x0 = Math.min(...all.map((q) => q[0])) - WALL_M.facade - 0.9, y0 = Math.min(...all.map((q) => q[1])) - WALL_M.facade - 0.9;
  const bed = CASE.rooms.flatMap((r) => (r.steps ?? []).filter((st) => st.name === "Bed").map((st) => ({ r, st })))[0];
  const ps = bed.st.geometry.flatMap((g) => g.points).map(D), bx0 = Math.min(...ps.map((q) => q[0])), bx1 = Math.max(...ps.map((q) => q[0])), by0 = Math.min(...ps.map((q) => q[1])), by1 = Math.max(...ps.map((q) => q[1]));
  const px = (v: number) => r1((v - x0) * S), py = (v: number) => r1((v - y0) * S);
  const sel = `<div class="sel-box" style="left:${px(bx0) - 4}px;top:${py(by0) - 4}px;width:${r1((bx1 - bx0) * S) + 8}px;height:${r1((by1 - by0) * S) + 8}px"></div>`;
  const size = `${(bx1 - bx0).toFixed(2)} × ${(by1 - by0).toFixed(2)} m`, room = roomName(bed.r.type).toLowerCase();
  const m = { ...MENUS[0], sub: `Furniture · ${room}`, facts: [["Size", size], ["Room", room], ["Placed by", "the engine"]] as [string, string][] };
  const bar = html(<SelectionBar x={(px(bx0) + px(bx1)) / 2} y={py(by0) - 12} title="Bed" facts={[size]} actions={[A.rotate, A.mirror, A.duplicate, A.delete]} onPick={noop2} onMore={noop2} />);
  const menu = html(<ContextMenu x={px(bx1) + 16} y={py(by1) - 30} title={m.title} sub={m.sub} facts={m.facts} entries={m.entries} onPick={noop2} onClose={noop2} />);
  return { html: `<div style="position:relative;width:${p.width}px;height:${p.height}px">${p.html}${sel}${bar}${menu.replace("class=\"st-ctx-icon\"", "class=\"st-ctx-icon tip-on\"")}</div>`, width: p.width, height: p.height };
}
/** each element's menu alone */
export const menus = () => MENUS.map((m) => `<div class="sel-menu"><div class="sel-cap">${m.title}</div><div style="position:relative;height:44px">${html(<ContextMenu x={0} y={0} title={m.title} sub={m.sub} facts={m.facts} entries={m.entries} onPick={noop2} onClose={noop2} />)}</div></div>`).join("");
export const SEL_CSS = `.sel-box{position:absolute;border:1.5px solid var(--st-clay);border-radius:3px;box-shadow:0 0 0 3px color-mix(in srgb, var(--st-clay) 22%, transparent);pointer-events:none}
.sel-menus{display:flex;flex-direction:column;gap:18px}
.sel-cap{font:500 11px var(--st-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--st-gray);margin-bottom:10px}
.sel-menu .st-ctx{position:absolute}`;

// ---------- every element at every zoom level: each element drawn by the package's own components at a zoom inside each level, the rule text from spec.cjs
type Lv = 0 | 1 | 2 | 3;
export const MATRIX_PPM: Record<Lv, number> = { 0: 36, 1: 56, 2: 84, 3: 128 };
const rectP = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const dP = (p: Pt[]) => "M" + p.map((q) => q.join(" ")).join("L") + "Z";
type Scene = { rooms: { poly: Pt[]; group: RoomGroup; kinds: WallKind[] }[]; w: number; h: number };
const ONE: Scene = { rooms: [{ poly: rectP(0, 0, 2.2, 1.4), group: "bedroom", kinds: ["facade", "inner", "corridor", "facade"] }], w: 2.2, h: 1.4 };
const TWO: Scene = { rooms: [{ poly: rectP(0, 0, 1.2, 1.4), group: "bedroom", kinds: ["facade", "inner", "corridor", "facade"] }, { poly: rectP(1.35, 0, 0.85, 1.4), group: "bathroom", kinds: ["facade", "facade", "corridor", "inner"] }], w: 2.2, h: 1.4 };
const OPEN: Scene = { rooms: [{ poly: rectP(0, 0, 1.3, 1.4), group: "living", kinds: ["facade", "inner", "corridor", "facade"] }, { poly: rectP(1.3, 0, 0.9, 1.4), group: "open-kitchen", kinds: ["facade", "facade", "corridor", "inner"] }], w: 2.2, h: 1.4 };
const sceneKind = (s: Scene) => (ri: number, e: number) => s.rooms[ri]?.kinds[e] ?? null;
function wallsOf(s: Scene, lv: Lv, k: number, openings: Pt[][] = [], under?: ReactNode) {
  const rooms = s.rooms.map((r) => r.poly), o = { kindOf: sceneKind(s), facadeSide: "inner" as const, boundarySide: "inner" as const, innerSide: "inner" as const };
  return <>{s.rooms.map((r, i) => <path key={i} className="st-plan-room" data-room={r.group} d={dP(r.poly)} />)}
    <PlanWalls rooms={rooms} {...o} detail={lv === 3 ? "buildup" : "solid"} k={k} openings={openings} under={under} />
    <PlanOpenSides rooms={rooms} /></>;
}
/** level 0: the apartment on the walls' centre lines */
function apt0(s: Scene, k: number, label = false) {
  const half = (kd: WallKind) => wallThickness(kd) / 2, r = s.rooms[0].kinds;
  const x0 = -half(r[3]), y0 = -half(r[0]), x1 = s.w + half(s.rooms[s.rooms.length - 1].kinds[1]), y1 = s.h + half(r[2]);
  return <PlanApartment x={x0} y={y0} w={x1 - x0} h={y1 - y0} type="3r" k={k} label={label} />;
}
const WIN_C: Pt = [1.1, 0], DOOR_C: Pt = [1.2, 0.75], ENT_C: Pt = [0.7, 1.4], BED = "M.25 .2h1.0v.95h-1.0Z", PILLOW = "M.25 .42h1.0";
const MATRIX: [string, (lv: Lv, k: number) => ReactNode | null][] = [
  ["Walls", (lv, k) => lv === 0 ? apt0(ONE, k) : wallsOf(ONE, lv, k)],
  ["Grid ticks", (lv, k) => lv === 3 ? wallsOf(ONE, lv, k) : null],
  ["Windows", (lv, k) => {
    if (lv === 0) return null;
    const band = wallBand(WALL_M.facade, "inner"), room = ONE.rooms[0].poly;
    if (lv < 3) return <>{wallsOf(ONE, lv, k)}<PlanWindow room={room} centre={WIN_C} width={1.2} band={band} /></>;
    const op = windowDetail(room, WIN_C, 1.2, band).opening;
    return <>{wallsOf(ONE, lv, k, [op], <PlanWindow room={room} centre={WIN_C} width={1.2} band={band} detail="cut" k={k} part="paper" />)}<PlanWindow room={room} centre={WIN_C} width={1.2} band={band} detail="cut" k={k} part="lines" /></>;
  }],
  ["Doors", (lv, k) => {
    if (lv === 0) return null;
    const room = TWO.rooms[0].poly, band = wallBand(WALL_M.inner, "inner"), op = doorShape(room, DOOR_C, DOOR_DRAWN_M.door, band).opening;
    return <>{wallsOf(TWO, lv, k, [op])}<PlanDoor room={room} at={DOOR_C} band={band} into="bedroom" k={k} /></>;
  }],
  ["Entrance", (lv, k) => {
    const room = ONE.rooms[0].poly;
    if (lv === 0) return <>{apt0(ONE, k)}<PlanEntrance room={room} at={ENT_C} k={k} offset={WALL_M.boundary / 2} /></>;
    const band = wallBand(WALL_M.boundary, "inner"), op = doorShape(room, ENT_C, DOOR_DRAWN_M.entrance, band).opening;
    return <>{wallsOf(ONE, lv, k, [op])}<PlanDoor room={room} at={ENT_C} band={band} into="bedroom" entrance k={k} /></>;
  }],
  ["Open side (rooms touching, no wall)", (lv, k) => lv === 0 ? null : wallsOf(OPEN, lv, k)],
  ["Rooms", (lv, k) => lv === 0 ? null : wallsOf(TWO, lv, k)],
  ["Room label", (lv, k) => lv === 0 ? null : <>{wallsOf(ONE, lv, k)}<PlanLabel x={1.1} y={0.7} name="Bedroom" group="bedroom" area="11.7" score={lv >= 2 ? "0.71" : undefined} scoreFill={rampColour(0.71)} k={k} size={lv === 3 ? 1.35 : 1} /></>],
  ["Furniture", (lv, k) => lv < 2 ? null : <>{wallsOf(ONE, lv, k)}<path className="st-plan-furniture" d={BED} /><path className="st-plan-furniture-detail" d={PILLOW} /></>],
  ["Free areas", (lv, k) => lv < 2 ? null : <>{wallsOf(ONE, lv, k)}<path className="st-plan-furniture" d={BED} /><rect className="st-plan-free" x={0.25} y={1.15} width={1.0} height={0.25} /></>],
  ["Core", (lv, k) => lv === 0 ? <PlanCore x={0} y={0} w={2.2} h={2.4} entry="bottom" k={k} /> : <><path className="st-plan-room" data-room="core" d={dP(rectP(0, 0, 2.2, 2.4))} /><PlanCore x={0} y={0} w={2.2} h={2.4} outline={false} entry="bottom" k={k} /></>],
  ["Corner handles", (lv, k) => lv === 0 ? <>{apt0(ONE, k)}<PlanHandles points={[[-0.175, -0.175], [2.2 + 0.075, -0.175], [2.2 + 0.075, 1.4 + 0.125], [-0.175, 1.4 + 0.125]]} k={k} /></> : <>{wallsOf(ONE, lv, k)}{lv >= 2 ? <path className="st-plan-selected" d={dP(ONE.rooms[0].poly)} /> : null}<PlanHandles points={ONE.rooms[0].poly} k={k} shape="square" /></>],
  ["Selection", (lv, k) => lv === 0 ? null : <>{wallsOf(ONE, lv, k)}<path className="st-plan-selected" d={dP(ONE.rooms[0].poly)} /></>],
  ["Dimensions", (lv, k) => lv === 0 ? <>{apt0(ONE, k)}<PlanDimension variant="outline" a={[2.275, 1.525]} b={[-0.175, 1.525]} offset={22} k={k} /></> : <>{wallsOf(ONE, lv, k)}<PlanDimension a={[2.35, 1.65]} b={[-0.35, 1.65]} offset={16} k={k} /></>],
  ["Measure (overlay)", (lv, k) => lv === 0 ? null : <><path d={dP(ONE.rooms[0].poly)} fill={rampColour(0.71)} /><PlanWalls rooms={[ONE.rooms[0].poly]} kindOf={sceneKind(ONE)} detail={lv === 3 ? "buildup" : "solid"} k={k} /><PlanLabel x={1.1} y={0.7} name="Bedroom" group="bedroom" area="11.7" score="0.71" scoreFill="transparent" floor={rampColour(0.71)} k={k} size={lv === 3 ? 1.35 : 1} /></>],
];
export function elementMatrix(spec: { EL: string[][] }) {
  const cell = (lv: Lv, n: ReactNode | null, h = 1.4, extra = 0) => {
    if (n === null) return `<div class="em-none">not drawn</div>`;
    const S = MATRIX_PPM[lv], k = 1 / S, vb = { x: -0.7, y: -0.6, w: 2.2 + 1.4, h: h + 1.25 + extra };
    return `<div class="st-canvas em-pic" style="--st-cell:${r1(0.625 * S)}px;--st-grid-x:${r1(-vb.x * S)}px;--st-grid-y:${r1(-vb.y * S)}px"><svg class="st-plan${lv === 3 ? " st-plan-d3" : ""}${lv === 0 ? " st-plan-l0" : ""}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${r1(vb.w * S)}" height="${r1(vb.h * S)}">${html(<><PlanDefs k={k} />{n}</>)}</svg></div>`;
  };
  const text = (name: string, lv: Lv) => { const row = spec.EL.find((e) => e[0] === name); const t = row ? row[lv + 1] : ""; return t || "none"; };
  const head = `<div class="em-row em-head"><div></div>${([0, 1, 2, 3] as Lv[]).map((lv) => `<div><b>Level ${lv}</b><span>${["Apartments", "Rooms", "Furniture", "Detail"][lv]} · drawn here at ${MATRIX_PPM[lv]} px a metre</span></div>`).join("")}</div>`;
  const rows = MATRIX.map(([name, f]) => { const how = spec.EL.find((e) => e[0] === name)?.[5] ?? ""; const h = name === "Core" ? 2.4 : 1.4, extra = name === "Dimensions" ? 0.6 : 0;
    return `<div class="em-row"><div class="em-name"><b>${name}</b><span>${how.replace(/</g, "&lt;")}</span></div>${([0, 1, 2, 3] as Lv[]).map((lv) => `<div class="em-cell">${cell(lv, f(lv, 1 / MATRIX_PPM[lv]), h, extra)}<p>${text(name, lv).replace(/</g, "&lt;")}</p></div>`).join("")}</div>`; }).join("");
  return head + rows;
}
export const MATRIX_CSS = `.em-row{display:grid;grid-template-columns:190px 160px 214px 314px 474px;gap:14px;padding:14px 0;border-bottom:1px solid var(--st-line)}
.em-head{padding-top:0}.em-head b{display:block;font:600 14px var(--st-sans);color:var(--st-ink)}.em-head span{font:500 11px var(--st-mono);color:var(--st-clay)}
.em-name b{display:block;font:600 14px var(--st-sans);color:var(--st-ink);margin-bottom:6px}.em-name span{display:block;font:400 10.5px/1.45 var(--st-mono);color:var(--st-gray)}
.em-cell{display:flex;flex-direction:column;gap:8px;min-width:0}.em-cell p{margin:0;font:400 11.5px/1.45 var(--st-sans);color:var(--st-ink-2)}
.em-pic svg{flex:none;max-width:none}
.em-pic{border-radius:8px;border:1px solid var(--st-line);overflow:hidden;display:flex;justify-content:center;align-items:center;min-height:120px}
.em-none{border-radius:8px;border:1px dashed var(--st-line);min-height:120px;display:grid;place-items:center;font:500 11px var(--st-mono);color:var(--st-gray-2)}`;

// ---------- results and measures (archive, 2026-12-12): AppShell bottom, PlanPreview, the measures, the editor icons ----------
import { AreaWaffle, MeasureBlocks, PerformanceCard, PlanPreview } from "../src/index";
import type { IconName, PreviewPlan } from "../src/index";
export function archiveKit(): string {
  const plan: PreviewPlan = { rooms: CASE.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon, windows: (r as unknown as { windows?: Pt[] }).windows })), walls: CASE.walls };
  const icons: [IconName, string][] = [["wallFacade", "Facade"], ["wallParty", "Party wall"], ["wallCorridor", "Corridor wall"], ["wallCore", "Core wall"], ["entrance", "Entrance zone"], ["pen", "Draw an outline"], ["pointAdd", "Add a point"], ["pointRemove", "Remove a point"]];
  return html(
    <div style={{ position: "relative", width: 1440, height: 900 }}>
      <AppShell app="archive" engine="ready" leftTitle="Outline" rightTitle="This interior"
        left={<Section title="Tools"><div style={{ display: "grid", gap: 6 }}>{icons.map(([n, t]) => <button key={n} className="st-btn st-btn--secondary st-btn--sm" style={{ justifyContent: "flex-start", gap: 10 }}><Icon name={n} />{t}</button>)}</div></Section>}
        right={<div style={{ display: "grid", gap: 8 }}>
          <PerformanceCard label="Furnishability" value="[n]" unit="/ 100" share={0.7} compare="better than [n] % of 4r" />
          <PerformanceCard label="Hall share" value="[n]" unit="%" share={0.3} compare="better than [n] % of 4r" />
          <Section title="Measures"><div style={{ display: "grid", gap: 6 }}><MeasureBlocks label="Windows" value={0.5} text="[n] / 10 m²" /><MeasureBlocks label="Facade" value={0.8} text="[n] %" /></div></Section>
          <Section title="Area"><AreaWaffle rooms={CASE.rooms.map((r) => ({ group: roomGroup(r.type), area: r.area, name: r.type }))} cols={16} cell={11} /></Section>
        </div>}
        bottom={<div style={{ display: "flex", gap: 10 }}>{[0, 1, 2, 3, 4, 5].map((i) => <PlanPreview key={i} plan={plan} yUp size={120} title={`[id]`} sub="[n] m² · 4r" selected={i === 1} onClick={noop} />)}</div>}
        bottomTitle="Matches" bottomCount={<><b>[n]</b>matches found · [n] same outline · [n] stretched</>} bottomHeight={250}
        run={<RunLine message="Searching the archive takes [n] s" action={<button className="st-btn st-btn--primary st-btn--sm">Search</button>} />}>
        <div className="st-stage-fill" style={{ display: "grid", placeItems: "center", paddingBottom: 60 }}><PlanPreview plan={plan} yUp size={340} /></div>
      </AppShell>
    </div>,
  );
}

// ---------- the outline editor and fixed points (archive and layout, 2026-12-12) ----------
import { PlanOutline, PlanPoints, PlanPlaced, POINT_ACTIONS } from "../src/index";
export function outlineKit(): string {
  const S = 52, k = 1 / S;
  const O: Pt[] = [[0, 0], [10, 0], [10, 6.25], [5.625, 6.25], [5.625, 9.375], [0, 9.375]];
  const kinds: WallKind[] = ["facade", "facade", "corridor", "core", "party", "facade"];
  const a = (
    <svg className="st-plan" viewBox="-1.2 -1.2 12.4 12" width={12.4 * S} height={12 * S}>
      <path className="st-plan-room" data-room="other" d={"M" + O.map((p) => p.join(" ")).join("L") + "Z"} style={{ opacity: 0.35 }} />
      <PlanOutline points={O} kinds={kinds} k={k} entrance={{ seg: 2, t0: 1.25, t1: 2.5 }} selectedSeg={4} selectedPoint={3} />
      <PlanDimension a={[0, 9.375]} b={[0, 0]} offset={30} k={k} variant="outline" />
    </svg>
  );
  const S2 = 38, k2 = 1 / S2;
  const R: Pt[][] = [[[0, 0], [9.375, 0], [9.375, 7.5], [0, 7.5]]];
  const pts = [{ at: [3.75, 0] as Pt }, { at: [6.25, 0] as Pt, off: true }, { at: [9.375, 3.125] as Pt }, { at: [5, 7.5] as Pt }];
  const b = (
    <div style={{ position: "relative" }}>
      <svg className="st-plan" viewBox="-1 -1 11.4 9.5" width={11.4 * S2} height={9.5 * S2}>
        <path className="st-plan-room" data-room="living" d={"M" + R[0].map((p) => p.join(" ")).join("L") + "Z"} />
        <PlanWalls rooms={R} kindOf={(_r, e) => (e === 3 ? "party" : "facade")} />
        <PlanPoints points={pts} k={k2} selected={2} onSelect={noop} />
      </svg>
      <ContextMenu x={(9.375 + 1) * S2 + 16} y={(3.125 + 1) * S2 - 20} title="Partition point" sub="Facade, used" entries={[POINT_ACTIONS.leaveOut, POINT_ACTIONS.useAgain]} onPick={noop} onClose={noop} />
    </div>
  );
  const S3 = 44, k3 = 1 / S3, F = (p: Pt): Pt => [p[0], -p[1] + 11.25];
  const OL: Pt[] = ([[0, 0], [10, 0], [10, 11.25], [2.5, 11.25], [2.5, 6.25], [0, 6.25]] as Pt[]).map(F);
  const OK: WallKind[] = ["facade", "facade", "facade", "party", "party", "core"];
  const placed = { rooms: CASE.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon.map(F), windows: r.windows.map(F), area: r.area })) };
  const c3 = (
    <svg className="st-plan" viewBox="-1.2 -1.2 12.4 13.6" width={12.4 * S3} height={13.6 * S3}>
      <PlanPlaced plan={placed} outline={OL} kinds={OK} k={k3} />
      <PlanOutline points={OL} kinds={OK} k={k3} bands={false} entrance={{ seg: 4, t0: 0.6, t1: 1.6 }} />
    </svg>
  );
  const cap = (t: string) => <p style={{ font: "400 13px/1.55 var(--st-sans)", color: "var(--st-gray)", maxWidth: 520, margin: "10px 0 0" }}>{t}</p>;
  return html(<div style={{ display: "flex", gap: 50, alignItems: "flex-start", flexWrap: "wrap" }}>
    <div>{a}{cap("PlanOutline (archive): the outline on its walls' centre lines, each segment a band of its kind (facade 0.35 m, the others 0.25 m, all in the wall ink; corridor with a thin line along its middle, core with a dashed one; clay only for the selection and the entrance), a split tick where the kind changes, the entrance zone in clay with a round handle at each end, a square handle at every corner (the selected one in clay), the selected segment outlined in clay. Icons in the tool panel: wall kinds, entrance, pen, add and remove a point.")}</div>
    <div>{c3}{cap("PlanPlaced (archive): a found interior placed inside the visitor's outline, its walls taking the outline's kinds (here facade, party and core), windows and labels, with PlanOutline bands={false} over it: the outline as a line on the walls' centre lines (dashed for a corridor, dotted for a core), the entrance zone and the corner handles. Level 1, 44 px a metre.")}</div>
    <div>{b}{cap("PlanPoints (layout): fixed partition points on the facade, never moved or added. Used: a clay dot ringed in the canvas colour, so it reads over the wall. Left out: a hollow dashed ring, still there to restore. Hover grows it; selected adds a clay ring and opens its icon menu (Leave this point out, Use this point again). Level 1, here at 38 px a metre.")}</div>
  </div>);
}

// ---------- mix (2026-12-12): apartments as polygons, walls from centre lines, timber columns ----------
import { PlanColumns, PlanDefs, ColumnLegend } from "../src/index";
import type { ColumnState } from "../src/index";
export function mixKit(): string {
  const A: { t: string; p: Pt[] }[] = [
    { t: "3r", p: [[0, 0], [7.5, 0], [7.5, 5.625], [0, 5.625]] },
    { t: "2r", p: [[7.5, 0], [13.75, 0], [13.75, 5.625], [7.5, 5.625]] },
    { t: "4r", p: [[13.75, 0], [20, 0], [20, 12.5], [15, 12.5], [15, 5.625], [13.75, 5.625]] },
    { t: "3r", p: [[0, 6.875], [7.5, 6.875], [7.5, 12.5], [0, 12.5]] },
    { t: "2r", p: [[7.5, 6.875], [15, 6.875], [15, 12.5], [7.5, 12.5]] },
  ];
  const COR: Pt[] = [[0, 5.625], [15, 5.625], [15, 6.875], [0, 6.875]];
  const area = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2).toFixed(1);
  const cols = [0, 5, 10, 15, 20].flatMap((x) => [[x, 0], [x, 12.5]] as Pt[]).concat([[0, 6.25], [20, 6.25]] as Pt[]).map((at, i) => ({ id: "c" + i, at }));
  // which columns carry a wall: a wall meets x 15 on the north side 1.25 m off it, none meets x 5 and 10 or the east gable's middle
  const ST = (p: Pt): ColumnState => (p[0] === 5 || p[0] === 10 || (p[0] === 20 && p[1] === 6.25) ? "unserved" : (p[0] === 15 && p[1] === 0) || (p[0] === 0 && p[1] === 6.25) ? "awkward" : "served");
  const colsS = cols.map((c) => ({ ...c, state: ST(c.at) }));
  const L0 = 14, k0 = 1 / L0, L1 = 34, k1 = 1 / L1;
  const lv0 = (
    <svg className="st-plan" viewBox="-1 -1 22 14.5" width={22 * L0 * 1.6} height={14.5 * L0 * 1.6}>
      <path className="st-plan-common" d={"M" + COR.map((q) => q.join(" ")).join("L") + "Z"} />
      {A.map((a, i) => <PlanApartment key={i} points={a.p} type={a.t} area={area(a.p)} k={k0 / 1.6} />)}
      <PlanColumns points={colsS} k={k0 / 1.6} level={0} />
    </svg>
  );
  const rooms = [...A.map((a) => a.p), COR];
  const lv1 = (
    <svg className="st-plan" viewBox="-1 -1 22 14.5" width={22 * L1} height={14.5 * L1}>
      <PlanDefs k={k1} />
      <path className="st-plan-room" data-room="corridor" d={"M" + COR.map((q) => q.join(" ")).join("L") + "Z"} />
      {A.map((a, i) => <PlanApartment key={i} points={a.p} type={a.t} area={area(a.p)} k={k1} outline={false} />)}
      <PlanWalls rooms={rooms} centreLines kindOf={(ri, _e, p, n) => (ri < A.length && Math.abs(p[1] + n[1] * 0.1 - 6.25) < 0.7 && p[0] < 15 ? "corridor" : null)} />
      <PlanColumns points={colsS} k={k1} level={1} />
    </svg>
  );
  const sel = (
    <svg className="st-plan" viewBox="-1 -1.5 22 8" width={22 * L1 * 0.8} height={8 * L1 * 0.8}>
      <path className="st-plan-common" d="M0 0H20V2.5H0Z" />
      <PlanCore x={8.75} y={2.5} w={3.75} h={3.75} entry="top" k={k1 / 0.8} outline selected />
      <PlanColumns points={[[0, 0], [5, 0], [10, 0], [15, 0], [20, 0], [0, 6.25], [20, 6.25]].map((at, i) => ({ id: "s" + i, at: at as Pt }))} k={k1 / 0.8} level={0} selected={2} hover={3} />
    </svg>
  );
  const cap = (t: string) => <p style={{ font: "400 13px/1.55 var(--st-sans)", color: "var(--st-gray)", maxWidth: 600, margin: "10px 0 0" }}>{t}</p>;
  return html(<div style={{ display: "flex", gap: 50, alignItems: "flex-start", flexWrap: "wrap" }}>
    <div>{lv0}{cap("Level 0: PlanApartment points (an L where an end apartment wraps the corner), its label at the point farthest from its edges; the corridor as the common area; the timber columns as the studio draws its supports (PlanColumns: a square of the panel's width in the walls' ink, at least 5 px). Each column's state, if the app passes it: filled where a wall stands on it, an empty square with a warning edge where none does, filled in the warning colour where a wall meets it off its line.")}<div style={{ marginTop: 10 }}><ColumnLegend /></div></div>
    <div>{lv1}{cap("Level 1: the same apartments given on their walls' centre lines, touching. PlanWalls centreLines reads each edge's kind there (facade where nothing touches, party where an apartment does, corridor by the app's kindOf), brings each edge in by half its wall and draws the walls from those faces. Every apartment in its type colour, here and in the previews. PlanApartment empty, the studio's no-design hatch, stays for an app that wants it. Columns with the 0.8 px hairline.")}</div>
    <div>{sel}{cap("Selecting on the building (the Mix, 2026-12-13): a column selected (PlanColumns selected, a clay ring 4 px outside it) and one pointed at (hover, the ring at 45 %; onPick puts a 16 px hit square on each). A core selected (PlanCore selected): the running clay dash round it and a white capsule on each end across the corridor to drag it along (onHandleDown).")}</div>
  </div>);
}

// ---------- level 0: rooms, next to level 0: apartments ----------
import { PlanRooms } from "../src/index";
export function rooms0Kit(): string {
  const NAME: Record<string, string> = { "Living room": "Living", "Open kitchen": "Kitchen", Children: "Room", Bedroom: "Bedroom", Bathroom: "Bath", Corridor: "Hall" };
  const plan = {
    rooms: CASE.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon, windows: r.windows, area: r.area, name: NAME[r.type] ?? r.type })),
    walls: CASE.walls,
    doors: CASE.doors.map((at) => ({ at, into: "", entrance: at[0] < 0.1 })),
  };
  const SCORE: Record<string, number> = { a: 0.82, b: 0.64, c: 0.4, d: 0.9, e: 0.73, f: 0.55, g: 0.95 };
  const ramp = (id: string) => rampColour(SCORE[id] ?? 0.5);
  const at: Pt = [0, 11.25];
  const one = (ppm: number, opts: { fill?: boolean; labels?: boolean; cls?: string } = {}) => {
    const k = 1 / ppm, m = 0.6;
    return (
      <svg className={"st-plan" + (opts.cls ? " " + opts.cls : "")} viewBox={`${-m} ${-m} ${10 + 2 * m} ${11.25 + 2 * m}`} width={Math.round((10 + 2 * m) * ppm)} height={Math.round((11.25 + 2 * m) * ppm)}>
        <PlanRooms plan={plan} k={k} yUp at={at} half={CASE.panel / 2} fill={opts.fill ? ramp : undefined} labels={opts.labels ?? "auto"} />
      </svg>
    );
  };
  const card = 7 / 0.625, big = 25 / 0.625;
  const h = (t: string) => <div style={{ font: "600 15px/1.3 var(--st-sans)", color: "var(--st-ink)", margin: "0 0 12px" }}>{t}</div>;
  const cap = (t: string) => <p style={{ font: "400 13px/1.55 var(--st-sans)", color: "var(--st-gray)", maxWidth: 470, margin: "10px 0 0" }}>{t}</p>;
  const zoom = (ppm: number, vb: string, wpx: number, hpx: number) => <svg className="st-plan" viewBox={vb} width={wpx} height={hpx}><PlanRooms plan={plan} k={1 / ppm} yUp at={at} half={CASE.panel / 2} labels={false} /></svg>;
  return html(<div style={{ display: "flex", flexDirection: "column", gap: 44 }}>
    <div style={{ display: "flex", gap: 56, alignItems: "flex-start" }}>
      <div>{h("Cards, 7 px a cell")}<div style={{ display: "flex", gap: 14, alignItems: "flex-end" }}>{one(card)}{one(card, { fill: true })}</div>
        {cap("One interior: rooms as flat fills (type colours, or a measure on the oat-to-clay ramp), no wall bands, no windows, no doors. For Archive cards, results strips, a placed plan. Level 0: apartments stays for a whole floor.")}</div>
      <div>{h("Corners, close up")}<div style={{ display: "flex", gap: 14 }}>{zoom(80, "5.2 1.8 5.1 3.6", 408, 288)}{zoom(80, "-0.25 3.6 4.5 3.6", 360, 288)}</div>
        {cap("The apartment's own walls are one closed dashed contour. The facade is a heavy band on it whose ends finish flush with the contour's outer face. Each wall between two rooms is one solid line from junction to junction, with no breaks for doors.")}</div>
    </div>
    <div>{h("Canvas, 25 px a cell")}<div style={{ display: "flex", gap: 24 }}>{one(big)}{one(big, { fill: true })}</div>
      {cap("Three weights in one ink: between rooms a solid line at 90 %, 2 px on cards, 3 px on large plans; the apartment's own walls (party, corridor, core) dashed, 1 px dash 3 2.5 on cards, 1.5 px dash 6 4 on large plans; the facade 6 px on cards, 9 px on large plans. The entrance is a clay line across the wall. Labels (name and area) from 14 px a cell, only where they fit.")}</div>
  </div>);
}

// ---------- exploring a pool ----------
import { ParallelPlot, PlanPager, ZoomPill, RampLegend, KindLegend, OptionCard, ShapeTile, BigCount, TYPE_COLOUR } from "../src/index";
import type { PlotAxis } from "../src/index";
type PoolRow = { type: string; area: number; rooms: number; furn: number; hall: number; win: number; fac: number };
function pool(n = 420): PoolRow[] {
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const T = ["1r", "2r", "3r", "4r", "5r"];
  return Array.from({ length: n }, () => {
    const t = Math.min(4, Math.floor(rnd() * rnd() * 5 + rnd() * 2.2)), area = 28 + t * 24 + rnd() * 22;
    return { type: T[t], area, rooms: Math.round(2 + t + rnd() * 2.4), furn: 90 + Math.pow(rnd(), 0.5) * 10, hall: 0.04 + rnd() * 0.18, win: 0.15 + rnd() * 0.9, fac: 0.35 + rnd() * 0.65 };
  });
}
const POOL_AXES: PlotAxis[] = [
  { id: "type", label: "Type", unit: "apartment", categories: ["5r", "4r", "3r", "2r", "1r"].map((id) => ({ id, colour: TYPE_COLOUR[id as keyof typeof TYPE_COLOUR] })) },
  { id: "area", label: "Area", unit: "m²", lo: 25, hi: 150, fmt: (v) => v.toFixed(0) },
  { id: "rooms", label: "Rooms", unit: "count", lo: 3, hi: 9, fmt: (v) => v.toFixed(0) },
  { id: "furn", label: "Furniture", unit: "score", lo: 90, hi: 100, fmt: (v) => v.toFixed(0) },
  { id: "hall", label: "Hall", unit: "share of area", lo: 0, hi: 0.3, fmt: (v) => `${Math.round(v * 100)} %` },
  { id: "win", label: "Windows", unit: "per 10 m²", lo: 0, hi: 1.2, fmt: (v) => v.toFixed(2) },
  { id: "fac", label: "Facade", unit: "rooms on it", lo: 0, hi: 1, fmt: (v) => `${Math.round(v * 100)} %` },
];
export function exploreKit(): string {
  const rows = pool(), picked = rows.find((r) => r.type === "3r" && r.furn > 98)!;
  const plan = { rooms: CASE.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon, area: r.area, name: ({ "Living room": "Living", "Open kitchen": "Kitchen", Children: "Child", Bedroom: "Bedroom", Bathroom: "Bath", Corridor: "Hall" } as Record<string, string>)[r.type] ?? r.type })), walls: CASE.walls, doors: CASE.doors.map((at) => ({ at, into: "", entrance: at[0] < 0.1 })) };
  const SC: Record<string, number> = { a: 0.9, b: 0.75, c: 0.35, d: 0.95, e: 0.8, f: 0.6, g: 0.97 };
  const fill = (id: string) => rampColour(SC[id] ?? 0.5);
  const ppm = 30, k = 1 / ppm;
  const big = (
    <svg className="st-plan" viewBox="-0.8 -0.8 11.6 12.85" width={Math.round(11.6 * ppm)} height={Math.round(12.85 * ppm)}>
      <PlanRooms plan={plan} k={k} yUp at={[0, 11.25]} half={CASE.panel / 2} fill={fill} score={(id) => String(Math.round(90 + (SC[id] ?? 0.5) * 10))} labels />
      <PlanDimension a={[10, 11.25 + 0.3]} b={[0, 11.25 + 0.3]} offset={14} k={k} />
    </svg>
  );
  const stage = (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", gap: 14, padding: 14 }}>
      <div style={{ background: "var(--st-card)", border: "1px solid var(--st-line)", borderRadius: 14, padding: "4px 6px" }}>
        <ParallelPlot rows={rows} axes={POOL_AXES} value={(r, a) => (r as unknown as Record<string, number | string>)[a]} ranges={{ furn: [97.5, 100], hall: [0, 0.1], type: ["3r"] }} colour={(r) => (r.furn - 90) / 10} picked={picked} width={1040} height={260} accent="furn" />
      </div>
      <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 14 }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", font: "500 11px var(--st-mono)", letterSpacing: ".08em", textTransform: "uppercase", color: "var(--st-gray)" }}><span>The archive · [n] in range</span><span style={{ textTransform: "none", letterSpacing: 0, fontFamily: "var(--st-sans)" }}>rooms coloured by furniture score</span></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <PlanPreview key={i} plan={plan} yUp size={86} look="rooms" fill={fill} tag={i < 4 ? "3r · 78 m²" : "3r · 81 m²"} value="100" selected={i === 0} onClick={noop} />)}
          </div>
        </div>
        <div style={{ position: "relative", width: 470, flex: "none", borderRadius: 14, border: "1px solid var(--st-line)", overflow: "hidden" }} className="st-stage">
          <div style={{ position: "absolute", left: 10, top: 10 }}><PlanPager title="3r · 78 m²" index={0} count={228} onNext={noop} /></div>
          <div style={{ position: "absolute", right: 10, top: 10 }}><ZoomPill level="rooms" onIn={noop} onOut={noop} onFit={noop} /></div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 46, display: "grid", placeItems: "center" }}>{big}</div>
          <div style={{ position: "absolute", left: 10, right: 10, bottom: 10, display: "flex" }}><RampLegend label="Furniture score per room" lo="90" hi="100" wide /></div>
        </div>
      </div>
    </div>
  );
  const right = (
    <div style={{ display: "grid", gap: 14 }}>
      <Section look="label" title="Where the area goes" tag="one square = 1 m²"><AreaWaffle fit rooms={CASE.rooms.map((r) => ({ group: roomGroup(r.type), area: r.area, name: r.type }))} cols={16} cell={11} /></Section>
      <Section look="label" title="Performance" tag="vs. all [n] 3r">
        <div style={{ display: "grid", gap: 4 }}>
          <PerformanceCard look="row" label="Furniture fits" value="100.0" share={0.95} compare="better than 95 % of 3r" selected onClick={noop} />
          <PerformanceCard look="row" label="Little hall" value="7 %" unit="hall" share={0.99} compare="better than 99 % of 3r" onClick={noop} />
          <PerformanceCard look="row" label="Windows" value="0.38" unit="per 10 m²" share={0.26} compare="better than 26 % of 3r" onClick={noop} />
          <PerformanceCard look="row" label="Rooms with daylight" value="75 %" unit="on the facade" share={0.3} compare="better than 30 % of 3r" onClick={noop} />
        </div>
      </Section>
    </div>
  );
  return html(
    <div style={{ position: "relative", width: 1440, height: 900 }}>
      <AppShell app="archive" engine="ready" rightTitle="This interior" right={right} rightWidth={330}
        headerRight={<span className="st-seg"><button aria-pressed="true">Explore</button><button>Match an outline</button></span>}>
        {stage}
      </AppShell>
    </div>,
  );
}
export function poolPieces(): string {
  const plan = { rooms: CASE.rooms.map((r) => ({ id: r.id, type: r.type, polygon: r.polygon })), walls: CASE.walls, doors: CASE.doors.map((at) => ({ at, into: "", entrance: at[0] < 0.1 })) };
  const cap = (t: string) => <p style={{ font: "400 13px/1.55 var(--st-sans)", color: "var(--st-gray)", maxWidth: 420, margin: "10px 0 0" }}>{t}</p>;
  const h = (t: string) => <div style={{ font: "600 15px/1.3 var(--st-sans)", color: "var(--st-ink)", margin: "0 0 12px" }}>{t}</div>;
  return html(<div style={{ display: "flex", gap: 48, alignItems: "flex-start", flexWrap: "wrap" }}>
    <div style={{ width: 300 }}>{h("Option cards")}<div style={{ display: "grid", gap: 8 }}>
      <OptionCard icon="wallFacade" title="Same outline" text="interiors drawn for exactly this shape, also mirrored" count="8" checked onChange={noop} />
      <OptionCard icon="wallParty" title="Stretched to fit" text="other interiors widened or narrowed by 0.625 m bands" count="[n]" checked={false} onChange={noop} />
    </div>{cap("OptionCard: an icon, a title and a line, a count, the switch. On, it takes the highlight's border and wash.")}</div>
    <div style={{ width: 300 }}>{h("Shape tiles")}<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      <ShapeTile shape={[[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]]} title="Rectangle" sub="11.25 × 7.50" selected onClick={noop} />
      <ShapeTile shape={[[5, 0], [10, 0], [10, 10], [0, 10], [0, 5], [5, 5]]} title="L-shape" sub="4r · 98 m²" onClick={noop} />
      <ShapeTile shape={[[0, 3], [5, 3], [5, 0], [10, 0], [10, 8], [0, 8]]} title="Step" sub="3r · 82 m²" onClick={noop} />
      <ShapeTile shape={[[0, 0], [8, 0], [8, 3], [10, 3], [10, 8], [0, 8]]} title="From the studio" sub="an apartment of its building" onClick={noop} />
    </div>{cap("ShapeTile: a preset to start from, its outline as a small grey shape, its name and a line; the chosen one in the highlight.")}</div>
    <div style={{ width: 640 }}>{h("A search's count and its result cards")}
      <BigCount value="[n]" label="matches found" parts={[{ value: "8", label: "same outline" }, { value: "[n]", label: "stretched to fit", accent: true }]} note="ranked by furniture score" />
      <div style={{ display: "flex", gap: 10, marginTop: 14 }}>{["100.0", "98.2", "97.2", "97.1"].map((v, i) => <PlanPreview key={i} plan={plan} yUp size={120} look="rooms" tag="same outline" value={v} selected={i === 0} onClick={noop} />)}</div>
      <div style={{ marginTop: 16 }}><KindLegend /></div>
      {cap("BigCount: the total in display mono, its parts, a note on how they are ranked. Result cards: PlanPreview look=rooms with tag (a chip) and value (mono). KindLegend: the outline's wall kinds under a drawn outline.")}</div>
  </div>);
}

// ---------- editing an outline: states, tools, legend, scale ----------
import { useOutlineEditor, OutlineTools, ShapesMenu, ScaleBar, closeDrawing, sideLength } from "../src/index";
import type { EditOutline, OutlineShape } from "../src/index";
const ED_O: EditOutline = { points: [[0, 0], [10, 0], [10, 7.5], [0, 7.5]], kinds: ["facade", "facade", "party", "facade"], entrance: { seg: 2, t0: 3.75, t1: 6.25 } };
const ED_P: EditOutline = { points: [[0, 0], [10, 0], [10, 7.5], [5, 7.5], [0, 7.5]], kinds: ["facade", "facade", "party", "party", "facade"], entrance: { seg: 2, t0: 1.25, t1: 3.75 } };
const ED_SHAPES: OutlineShape[] = [
  { id: "rect", title: "Rectangle", sub: "11.25 × 7.50", outline: { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "facade", "party", "facade"], entrance: null } },
  { id: "l", title: "L-shape", sub: "3r · 72 m²", outline: { points: [[0, 0], [10, 0], [10, 5], [5.625, 5], [5.625, 8.75], [0, 8.75]], kinds: ["facade", "facade", "party", "facade", "facade", "facade"], entrance: null } },
  { id: "step", title: "Step", sub: "2r · 58 m²", outline: { points: [[0, 0], [10, 0], [10, 6.25], [8.125, 6.25], [8.125, 7.5], [0, 7.5]], kinds: ["facade", "facade", "facade", "party", "facade", "facade"], entrance: null } },
  { id: "studio", title: "From the studio", sub: "a building's apartment", outline: { points: [[0, 0], [8.75, 0], [8.75, 8.75], [0, 8.75]], kinds: ["facade", "party", "party", "facade"], entrance: null } },
];
const EDS = 30, EDK = 1 / EDS, EDW = 420, EDH = 340, EDX0 = -2.2, EDY0 = -8.9;
const edDy = (p: Pt): Pt => [p[0], -p[1]];
/** One state of the editor, drawn from the package's pieces the way useOutlineEditor's layer and menu draw them. */
function EdState({ o, seg, point, over, menu }: { o: EditOutline; seg?: number; point?: number; over?: boolean; menu?: ReactNode }) {
  const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), off = 30 + WALL_M.facade / 2 / EDK;
  return <div style={{ position: "relative", width: EDW, height: EDH, borderRadius: 10, overflow: "hidden", background: "var(--st-canvas)", border: "1px solid var(--st-hair)" }}>
    <svg className="st-plan" width={EDW} height={EDH} viewBox={`${EDX0} ${EDY0} ${EDW / EDS} ${EDH / EDS}`}>
      <path className="st-plan-common" d={"M" + o.points.map((p) => `${p[0]} ${-p[1]}`).join("L") + "Z"} />
      <PlanOutline points={o.points.map(edDy)} kinds={o.kinds} k={EDK} entrance={o.entrance} selectedSeg={seg ?? null} selectedPoint={point ?? null} over={over} />
      <PlanDimension variant="outline" a={[x1, -y0]} b={[x0, -y0]} k={EDK} offset={off} />
      <PlanDimension variant="outline" a={[x0, -y0]} b={[x0, -y1]} k={EDK} offset={off} />
      {seg != null ? <PlanDimension variant="outline" a={edDy(o.points[(seg + 1) % o.points.length])} b={edDy(o.points[seg])} k={EDK} offset={14 + WALL_M.facade / 2 / EDK} /> : null}
    </svg>
    {menu}
  </div>;
}
const edPx = (p: Pt): [number, number] => [(p[0] - EDX0) * EDS, (-p[1] - EDY0) * EDS];
function EdTools() { const ed = useOutlineEditor({ value: ED_O, onChange: noop }); return <div style={{ position: "relative", width: 560, height: 56 }}><OutlineTools editor={ed} shapes={ED_SHAPES} /></div>; }
export function outlineEditorKit(): string {
  const cap = (t: string, d: string) => <div style={{ marginTop: 8, maxWidth: EDW }}><b style={{ font: "600 14px var(--st-sans)" }}>{t}</b><p style={{ font: "400 12.5px/1.5 var(--st-sans)", color: "var(--st-gray)", margin: "3px 0 0" }}>{d}</p></div>;
  const sideMenu = (() => { const [x, y] = edPx([5, 7.5]); return <ContextMenu x={x - 110} y={y + 46} title="Side 3 · 10.00 m" onPick={noop} onClose={noop} entries={[{ id: "facade", label: "Outer wall (windows)", icon: "wallFacade" }, { id: "party", label: "Inner wall", icon: "wallParty", checked: true }, "-", { id: "entrance", label: "Entrance zone here", icon: "entrance", checked: true }, "-", { id: "split", label: "Add a point (or double-click the side)", icon: "pointAdd" }]} />; })();
  const pointMenu = (() => { const [x, y] = edPx([5, 7.5]); return <ContextMenu x={x + 16} y={y - 52} title="Point 4" onPick={noop} onClose={noop} entries={[{ id: "remove", label: "Remove the point (or double-click it)", icon: "pointRemove", danger: true }]} />; })();
  const draft: Pt[] = [[0, 0], [10, 0], [10, 7.5]], tip: Pt = [3.75, 7.5];
  const drawing = <div style={{ position: "relative", width: EDW, height: EDH, borderRadius: 10, overflow: "hidden", background: "var(--st-canvas)", border: "1px solid var(--st-hair)" }}>
    <svg className="st-plan" width={EDW} height={EDH} viewBox={`${EDX0} ${EDY0} ${EDW / EDS} ${EDH / EDS}`}>
      <path className="st-outline-draft" d={"M" + [...draft, tip].map((p) => `${p[0]} ${-p[1]}`).join("L")} />
      <PlanDimension variant="outline" a={edDy(draft[2])} b={edDy(tip)} k={EDK} offset={22} />
      <PlanHandles points={draft.map(edDy)} k={EDK} />
    </svg>
  </div>;
  const closed = closeDrawing([[0, 0], [10, 0], [10, 7.5], [0, 7.5]]);
  return html(<div style={{ display: "flex", flexDirection: "column", gap: 34 }}>
    <div style={{ display: "grid", gridTemplateColumns: `repeat(3, ${EDW}px)`, gap: "26px 40px" }}>
      <div><EdState o={ED_O} />{cap("Idle", "Each side a wall band of its kind (outer 0.35 m, inner 0.25 m), the area in the common fill, the entrance zone in clay with a handle at each end, the overall width and depth outside. No corner dots.")}</div>
      <div><EdState o={ED_O} over />{cap("Hover", "The pointer on the outline: all of it in clay, 3 px on its line, with its corner dots, so it reads as something to click.")}</div>
      <div><EdState o={ED_O} seg={2} menu={sideMenu} />{cap("Side selected", "A clay dashed line with running dashes, a white capsule across its middle to drag it, its own length outside, and the side menu beside it (outside when it fits, never across the line).")}</div>
      <div><EdState o={ED_P} point={3} menu={pointMenu} />{cap("Point selected", "The point ringed; a point on a straight side slides along it. Its menu: remove the point, greyed out on a true corner or with four points left. Double-click a point removes it, double-click a side adds one.")}</div>
      <div>{drawing}{cap("Drawing", "Draw outline pressed: the corners so far, a clay dashed draft to the pointer along the stronger axis, the live length of the side being drawn. Click the first corner (four or more) to close.")}</div>
      <div><EdState o={closed} />{cap("Closed", `In-line corners dropped; every side an outer wall but the longest (${sideLength(closed, closed.entrance?.seg ?? 0).toFixed(2)} m), which is inner and takes the entrance zone, 2.5 m in its middle. The zone always sits on an inner side.`)}</div>
    </div>
    <div style={{ display: "flex", gap: 40, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div><EdTools />{cap("OutlineTools", "Top left of the canvas: Draw outline (clay while drawing), Shapes with its dropdown, the hint, Cancel while drawing.")}</div>
      <div><div style={{ position: "relative", width: 316, height: 300 }}><ShapesMenu x={0} y={0} shapes={ED_SHAPES} current={ED_SHAPES[0].outline.points} note="the archive's most frequent outlines" onPick={noop} onClose={noop} /></div>{cap("ShapesMenu", "Up to four shapes from the app, the one matching the outline highlighted; placing one takes its kinds and entrance and refits the view.")}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
        <div><KindLegend kinds={["facade", "party", "entrance"]} labels={{ facade: "outer wall", party: "inner wall" }} />{cap("KindLegend", "Bottom left: the two wall kinds and the entrance zone.")}</div>
        <div><span className="st-zoomrow"><ScaleBar pxPerM={36} /><ZoomPill level="Furniture" onOut={noop} onIn={noop} onFit={noop} /></span>{cap("ScaleBar beside ZoomPill", "Bottom right: a round length (0.5 to 50 m) at least 48 px long, then the zoom.")}</div>
      </div>
    </div>
  </div>);
}

// ---------- performance measures ----------
import { PerformanceCard as PCard, MeasureSteps, MeasureShare, PERFORMANCE_MEASURES, PlanDaylight, PlanRoomMark, PlanMeasureLine, PlanAccessTree, PlanShafts, AccessGraph, MeasureLegend, PlanLabel as PLabel, ContextMenu as CMenu } from "../src/index";
import type { AccessNode, RoomGroup } from "../src/index";
const PF_ROOMS: { id: string; name: string; group: RoomGroup; p: Pt[] }[] = [
  { id: "K", name: "Kitchen", group: "open-kitchen", p: [[0, 0], [3.75, 0], [3.75, 2.5], [0, 2.5]] },
  { id: "L", name: "Living", group: "living", p: [[3.75, 0], [7.5, 0], [7.5, 6], [0, 6], [0, 2.5], [3.75, 2.5]] },
  { id: "H", name: "Hall", group: "corridor", p: [[7.5, 0], [20, 0], [20, 1.25], [7.5, 1.25]] },
  { id: "W", name: "WC", group: "wc", p: [[7.5, 1.25], [9.375, 1.25], [9.375, 3.25], [7.5, 3.25]] },
  { id: "B", name: "Bath", group: "bathroom", p: [[7.5, 3.25], [9.375, 3.25], [9.375, 6], [7.5, 6]] },
  { id: "C1", name: "Child", group: "children", p: [[9.375, 1.25], [13, 1.25], [13, 6], [9.375, 6]] },
  { id: "C2", name: "Child", group: "children", p: [[13, 1.25], [16.5, 1.25], [16.5, 6], [13, 6]] },
  { id: "BR", name: "Bedroom", group: "bedroom", p: [[16.5, 1.25], [20, 1.25], [20, 6], [16.5, 6]] },
];
// windows on the facades: [room, a, b]
const PF_WIN: [string, Pt, Pt][] = [["L", [0.8, 6], [2.8, 6]], ["L", [4.2, 6], [6.6, 6]], ["K", [1, 0], [2.75, 0]], ["B", [7.95, 6], [8.95, 6]], ["C1", [10.4, 6], [12, 6]], ["C2", [14, 6], [15.5, 6]], ["BR", [17.5, 6], [19, 6]]];
const pf = (id: string) => PF_ROOMS.find((r) => r.id === id)!;
const pinPoly = (q: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const segD = (q: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };
function pfPlan(L: number, over: ReactNode, opt: { faint?: string[]; labels?: boolean; hide?: string[]; open?: boolean } = {}) {
  const k = 1 / L;
  return (
    <svg className="st-plan" viewBox="-0.5 -0.6 21 7.2" width={21 * L} height={7.2 * L}>
      <PlanDefs k={k} />
      {PF_ROOMS.map((r) => <path key={r.id} className="st-plan-room" data-room={r.group} d={"M" + r.p.map((q) => q.join(" ")).join("L") + "Z"} />)}
      <PlanWalls rooms={opt.open ? [[[0, 0], [7.5, 0], [7.5, 6], [0, 6]] as Pt[], ...PF_ROOMS.filter((r) => r.id !== "K" && r.id !== "L").map((r) => r.p)] : PF_ROOMS.map((r) => r.p)} centreLines />
      {PF_WIN.map(([, a, b], i) => <g key={i}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--st-canvas)" strokeWidth={4} vectorEffect="non-scaling-stroke" /><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--st-ink)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" /></g>)}
      {(opt.faint ?? []).map((id) => <PlanRoomMark key={id} points={pf(id).p} look="faint" k={k} />)}
      {over}
      {opt.labels === false ? null : PF_ROOMS.filter((r) => !(opt.hide ?? []).includes(r.id) && (r.id !== "H" || !opt.faint)).map((r) => { const xs = r.p.map((q) => q[0]), ys = r.p.map((q) => q[1]); const c: Pt = r.id === "L" ? [3.7, 4.3] : [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; return <PLabel key={r.id} x={c[0]} y={c[1]} name={r.name} group={r.group} k={k} />; })}
    </svg>
  );
}
const PF_CARDS: Record<string, { value: string; unit?: string; share: number | null; compare: string; bar?: "solid" | "steps" | "share"; steps?: number; step?: number }> = {
  furniture: { value: "94.9", share: 0.24, compare: "better than 24 % of 4r" },
  efficiency: { value: "87", unit: "% rooms", share: 0.51, compare: "better than 51 % of 4r" },
  daylight: { value: "84", unit: "% daylit", share: 0.28, compare: "of the living and sleeping floor · better than 28 % of 4r" },
  windows: { value: "0.66", unit: "per 10 m²", share: 0.64, compare: "better than 64 % of 4r" },
  walkthrough: { value: "1", unit: "room", share: null, compare: "reached through another room · better than 87 % of 4r", bar: "steps", steps: 8, step: 1 },
  kitchen: { value: "open", share: 0.93, compare: "like 93 % of 4r · the rest have a separate kitchen", bar: "share" },
  wet: { value: "1 of 2", share: 0.77, compare: "bathrooms and WCs with a window · better than 77 % of 4r" },
  shafts: { value: "2", unit: "shafts", share: null, compare: "better than 18 % of 4r · for its WCs, baths and kitchen on their own", bar: "steps", steps: 4, step: 1 },
};
const pfCard = (id: string, selected = false, onClick?: () => void) => { const m = PERFORMANCE_MEASURES.find((x) => x.id === id)!, c = PF_CARDS[id]; return <PCard key={id} look="row" label={m.label} value={c.value} unit={c.unit} share={c.share} compare={c.compare} bar={c.bar ?? "solid"} steps={c.steps} step={c.step} selected={selected} onClick={onClick} />; };
const pfP = (t: string) => <p style={{ font: "400 13px/1.55 var(--st-sans)", color: "var(--st-gray)", margin: 0 }}>{t}</p>;
const pfH = (t: string) => <span style={{ fontSize: 18, fontWeight: 600, color: "var(--st-ink)" }}>{t}</span>;
const pfSpec = (t: string) => <span className="ds-spec">{t}</span>;

export function perfPanel(): string {
  const noop = () => undefined;
  return html(<div style={{ display: "flex", gap: 48, alignItems: "flex-start" }}>
    <div style={{ width: 400, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
      <span className="st-label" style={{ display: "flex", justifyContent: "space-between" }}><span>Performance</span><span style={{ textTransform: "none", letterSpacing: 0 }}>vs. all 483 4r · pick one to colour the plans</span></span>
      <div style={{ display: "flex", flexDirection: "column" }}>{PERFORMANCE_MEASURES.map((m) => pfCard(m.id, m.id === "daylight", noop))}</div>
    </div>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 26, maxWidth: 820 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{pfH("Eight lines, one reading")}{pfP("Every bar reads the same way: longer is better. A count (walk-through rooms, shafts) shows its steps, best first, with this interior's step raised; a choice that is neither better nor worse (open kitchen) shows the share of the type that chose the same, in solid clay. Picking a line selects it (the clay rail, the others fade) and draws it on the plan, as on the next board. Little hall is now Efficiency (the hall share turned round); Rooms with daylight is now Daylight (the studio's analysis on day rooms only).")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 22 }}>
        {[["A value: the ramp", <MeasureShare key="x" share={null} />, "PerformanceCard bar=\"solid\" (MeasureBlocks look solid): the track filled to the share, oat to clay along the whole track."],
          ["A count: its steps", <MeasureSteps key="s" steps={8} at={1} />, "bar=\"steps\" with steps and step (MeasureSteps): one segment a step, best first, this interior's raised in its ramp colour."],
          ["A choice: its share", <MeasureShare key="h" share={0.93} />, "bar=\"share\" (MeasureShare): how many of the type chose the same, solid clay, no ramp: not better or worse."]].map(([t, el, s], i) =>
          <div key={i} className="st-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <b style={{ fontSize: 14 }}>{t as string}</b>
            <div style={{ display: "flex", width: "100%" }}>{i === 0 ? <span className="st-bar" style={{ width: "100%" }}><i style={{ width: "62%", backgroundImage: "linear-gradient(to right, var(--st-ramp-0), var(--st-ramp-1), var(--st-ramp-2), var(--st-ramp-3), var(--st-ramp-4), var(--st-ramp-5), var(--st-ramp-6), var(--st-ramp-7), var(--st-ramp-8), var(--st-ramp-9))", backgroundSize: "161% 100%" }} /></span> : el}</div>
            {pfSpec(s as string)}
          </div>)}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
        <span className="st-label" style={{ marginBottom: 8 }}>The measures (PERFORMANCE_MEASURES)</span>
        {PERFORMANCE_MEASURES.map((m) => <div key={m.id} style={{ display: "grid", gridTemplateColumns: "180px 70px 1fr", gap: 14, padding: "7px 0", borderTop: "1px solid var(--st-line)", fontSize: 13 }}>
          <b style={{ fontWeight: 600 }}>{m.label}</b><span className="ds-spec">{m.kind}</span><span style={{ color: "var(--st-gray)" }}>{m.text}. On the plan: {m.plan}.</span></div>)}
      </div>
    </div>
  </div>);
}

export function perfPlans(): string {
  const L = 30, k = 1 / L;
  // daylight cells
  const cells: { x: number; y: number; s: number; d: number | null }[] = [], darkBy: Record<string, { n: number; sx: number; sy: number }> = {};
  const s = 0.25;
  for (const id of ["L", "C1", "C2", "BR"]) {
    const r = pf(id), wins = PF_WIN.filter((w) => w[0] === id);
    for (let x = 0; x < 20; x += s) for (let y = 0; y < 6; y += s) {
      const c: Pt = [x + s / 2, y + s / 2]; if (!pinPoly(c, r.p)) continue;
      const d = Math.min(...wins.map((w) => segD(c, w[1], w[2])));
      cells.push({ x, y, s, d: d <= 3.75 ? d : null });
      if (d > 3.75) { const b = (darkBy[id] ??= { n: 0, sx: 0, sy: 0 }); b.n++; b.sx += c[0]; b.sy += c[1]; }
    }
  }
  const dark = Object.values(darkBy).map((b) => ({ at: [b.sx / b.n, Math.max(0.9, b.sy / b.n - 0.25)] as Pt, area: b.n * s * s }));
  const daylight = pfPlan(L, <PlanDaylight cells={cells} k={k} dark={dark} />, { faint: ["K", "H", "W", "B"] });
  // access tree
  const E: Pt = [8.4, 0];
  const routes = [
    { points: [E, [7.7, 0.7], [6.2, 2.4], [5.2, 3.6]] as Pt[] },
    { points: [[5.2, 3.6], [3.9, 2.9], [3.0, 1.8], [1.9, 1.25]] as Pt[] },
    { points: [[5.2, 3.6], [6.8, 4.5], [7.6, 4.6], [8.45, 4.6]] as Pt[], through: true },
    { points: [E, [8.45, 0.75], [8.45, 1.5], [8.45, 2.25]] as Pt[] },
    { points: [E, [9.6, 0.6], [11.0, 0.7], [11.2, 1.6], [11.2, 3.6]] as Pt[] },
    { points: [E, [10.5, 0.55], [14.4, 0.6], [14.75, 1.6], [14.75, 3.6]] as Pt[] },
    { points: [E, [11, 0.5], [17.8, 0.6], [18.25, 1.6], [18.25, 3.6]] as Pt[] },
  ];
  const nodes = [{ at: [5.2, 3.6] as Pt, crossed: true }, { at: [1.9, 1.25] as Pt }, { at: [8.45, 4.6] as Pt }, { at: [8.45, 2.25] as Pt }, { at: [11.2, 3.6] as Pt }, { at: [14.75, 3.6] as Pt }, { at: [18.25, 3.6] as Pt }];
  const access = pfPlan(L, <PlanAccessTree entrance={E} routes={routes} rooms={nodes} k={k} tag={{ at: [7.0, 5.45], text: "through living" }} />, { hide: ["H"] });
  const tree: AccessNode = { label: "Entrance", group: "entrance", children: [{ label: "Hall", group: "corridor", children: [
    { label: "Living", group: "living", crossed: true, children: [{ label: "Kitchen", group: "open-kitchen" }, { label: "Bath", group: "bathroom", walk: true }] },
    { label: "WC", group: "wc" }, { label: "Child", group: "children" }, { label: "Child", group: "children" }, { label: "Bedroom", group: "bedroom" }] }] };
  const shafts = pfPlan(L, <PlanShafts k={k} shafts={[{ at: [9.2, 3.25] }, { at: [3.55, 0.55] }]} fixtures={[[7.75, 1.9], [7.75, 4.1], [8.4, 5.7], [2.0, 0.3]]}
    pipes={[[[7.75, 1.9], [7.65, 1.9], [7.65, 3.25], [9.05, 3.25]], [[7.75, 4.1], [7.65, 4.1], [7.65, 3.4], [9.05, 3.4]], [[8.4, 5.7], [9.2, 5.7], [9.2, 3.4]], [[2.0, 0.3], [3.55, 0.3], [3.55, 0.4]]]} />);
  const wet = pfPlan(L, <><PlanRoomMark points={pf("B").p} look="good" label="window" at={[8.44, 5.45]} k={k} /><PlanRoomMark points={pf("W").p} look="bad" label="no outside wall" at={[8.44, 1.7]} k={k} /></>);
  const eff = pfPlan(L, <PlanRoomMark points={pf("H").p} look="bad" label="hall 15.6 m²" at={[14, 0.62]} k={k} />, { hide: ["H"] });
  const kitchen = pfPlan(L, <PlanMeasureLine points={[[0, 2.5], [3.75, 2.5], [3.75, 0]]} k={k} label="open to the living room" at={[2.4, 3.05]} />, { open: true });
  const row = (n: number, id: string, title: string, text: string, facts: string[], plan: ReactNode, legend: ReactNode, extra?: ReactNode) => (
    <div style={{ display: "grid", gridTemplateColumns: "330px 1fr", gap: 40, padding: "28px 0", borderTop: n > 1 ? "1px solid var(--st-line)" : undefined }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={{ fontSize: 18, fontWeight: 600 }}><span className="ds-spec" style={{ marginRight: 8 }}>{n}</span>{title}</span>
        {pfP(text)}
        <ul style={{ margin: 0, paddingLeft: 16, font: "400 11.5px/1.65 var(--st-mono)", color: "var(--st-gray)" }}>{facts.map((f) => <li key={f}>{f}</li>)}</ul>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 4 }}>{pfCard(id, true)}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 28, alignItems: "flex-start", flexWrap: "wrap" }}>{plan}{extra}</div>
        <div>{legend}</div>
      </div>
    </div>
  );
  return html(<div style={{ display: "flex", flexDirection: "column" }}>
    {row(1, "daylight", "Daylight, as the studio measures it", "Each square of a living room, studio, bedroom or child's room is shaded by its distance to the nearest window it can see: oat at the window, clay at 3.75 m. Beyond, or with no window in sight, the floor is hatched in clay: daylight does not carry there, and each dark patch gets a pill with its area. Kitchens, halls, baths and WCs are left out and washed out. The value is the daylit share of that floor.", ["PlanDaylight cells (x, y, s, d), reach 3.75, dark pills", "PlanRoomMark look=\"faint\" on the rooms left out", "an open kitchen counts with its living room"], daylight,
      <MeasureLegend items={[{ mark: "ramp", label: "0 to 3.75 m from a window" }, { mark: "hatch", label: "beyond: no daylight" }, { mark: "window", label: "window" }]} />)}
    {row(2, "walkthrough", "Walk-through rooms, as a graph", "Picking the measure draws the access tree: from the entrance door by door into every room, each way a smooth line as people would walk it. The way into a walk-through room is drawn in clay with a pill, the room it crosses gets a ring. The card shows the same tree as a diagram, so the count reads as a path, not as a coloured room.", ["PlanAccessTree: entrance, routes (through), rooms (crossed), tag", "AccessGraph in the card: AccessNode tree, walk and crossed", "smoothPath: a route through its door points"], access,
      <MeasureLegend items={[{ mark: "route", label: "the way from the entrance" }, { mark: "through", label: "the way through another room" }, { mark: "ring", label: "the room it crosses" }, { mark: "entrance", label: "entrance" }]} />,
      <div className="st-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}><span className="st-label">The graph in the card</span><AccessGraph root={tree} /></div>)}
    {row(3, "shafts", "Shafts", "The fewest vertical shafts this interior needs on its own, and where they stand: every WC, basin, bath and kitchen sink drains to a shaft at a wall within its reach, the pipes along the walls. Each shaft a square at its wall with its number; the pipes dashed in clay from each fixture.", ["PlanShafts: shafts (at, n), pipes, fixtures", "with the furniture drawn (level 2) leave out fixtures"], shafts,
      <MeasureLegend items={[{ mark: "shaft", label: "shaft" }, { mark: "pipe", label: "drain pipe to its shaft" }]} />)}
    {row(4, "wet", "Wet rooms on the facade", "Bathrooms and WCs with an outside wall can have a window. Picking the measure lights the wet rooms: oat with a window, clay hatched without an outside wall, each with its pill.", ["PlanRoomMark look=\"good\" label=\"window\"", "PlanRoomMark look=\"bad\" label=\"no outside wall\""], wet,
      <MeasureLegend items={[{ mark: "good", label: "with a window" }, { mark: "hatch", label: "no outside wall" }]} />)}
    {row(5, "efficiency", "Efficiency (was Little hall)", "The same measure turned round so that more is better, like every other line: the share of the floor that is rooms, not hall. The hall is hatched in clay with its area.", ["PlanRoomMark look=\"bad\" on the hall, label its area", "plot axis Hall becomes Efficiency, 70 to 100 %"], eff,
      <MeasureLegend items={[{ mark: "hatch", label: "hall" }]} />)}
    {row(6, "kitchen", "Open kitchen", "Whether the kitchen is open to the living room or a room of its own. Not better or worse, a choice: the card shows the share of the type instead of a bar, and the plot gets a two-value axis to filter by it. The open side is dashed in clay.", ["PlanMeasureLine dashed with its pill", "PerformanceCard bar=\"share\""], kitchen,
      <MeasureLegend items={[{ mark: "edge", label: "open to the living room" }]} />)}
  </div>);
}

export function perfPlot(): string {
  const rows = pool().map((r, i) => ({ ...r, eff: 1 - r.hall, day: 0.3 + ((i * 37) % 70) / 100 }));
  const picked = rows.find((r) => r.type === "4r" && r.furn > 96) ?? rows[0];
  const AX: PlotAxis[] = [POOL_AXES[0], POOL_AXES[1], POOL_AXES[2], POOL_AXES[3],
    { id: "eff", label: "Efficiency", unit: "rooms, not hall", lo: 0.7, hi: 1, fmt: (v) => `${Math.round(v * 100)} %` },
    POOL_AXES[5],
    { id: "day", label: "Daylight", unit: "daylit floor", lo: 0.3, hi: 1, fmt: (v) => `${Math.round(v * 100)} %` }];
  const SPARE: PlotAxis[] = [{ id: "walk", label: "Walk-through", unit: "rooms, fewer up" }, { id: "kit", label: "Kitchen", unit: "open or separate" }, { id: "wetf", label: "Wet on facade", unit: "share" }, { id: "sh", label: "Shafts", unit: "fewer up" }];
  const noop = () => undefined;
  return html(<div style={{ display: "flex", gap: 40, alignItems: "flex-start" }}>
    <div style={{ width: 300, flex: "none", display: "flex", flexDirection: "column", gap: 10 }}>
      {pfH("On the plot itself")}
      {pfP("The plot opens with seven measures (Type, Area, Rooms, Furniture, Efficiency, Windows, Daylight); the visitor adds or removes the others on the plot. Pointing at an axis head shows × (remove) and a grip (drag the axis elsewhere); a dashed slot at the right end adds one of the measures not on the plot, from a light menu. A range on a removed axis is let go. On touch a tap on a head shows its × and grip; the + slot is always visible.")}
      <ul style={{ margin: 0, paddingLeft: 16, font: "400 11.5px/1.65 var(--st-mono)", color: "var(--st-gray)" }}>
        <li>ParallelPlot onAxes(ids), spare, active</li><li>Remove: × on the axis head</li><li>Reorder: drag the head by its grip</li><li>Add: the + slot, ContextMenu look list</li></ul>
    </div>
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="st-card" style={{ position: "relative", width: 1000, boxSizing: "content-box" }}>
        <ParallelPlot rows={rows} axes={AX} value={(r, a) => (r as unknown as Record<string, number | string>)[a]} ranges={{ furn: [97.5, 100], eff: [0.82, 1] }} colour={(r) => (r.furn - 90) / 10} picked={picked} width={1000} height={280} accent="furn" onAxes={noop} spare={SPARE} active="win" onRanges={noop} />
        <div style={{ position: "absolute", left: 1000 - 228, top: 56, width: 0, height: 0 }}><div style={{ position: "relative" }}><CMenu x={0} y={0} title="Add a measure" look="list" entries={SPARE.map((a) => ({ id: a.id, label: `${a.label} · ${a.unit}` }))} onPick={noop} onClose={noop} /></div></div>
      </div>
      <span className="ds-spec">Windows shows its × and grip (pointed at); the + slot's menu is shown open. In the gallery: Parallel plot, live.</span>
    </div>
  </div>);
}
