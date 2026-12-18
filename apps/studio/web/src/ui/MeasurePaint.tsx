/** @jsxRuntime automatic */
// The measure shown, coloured on the plan unit by unit (IN95, H329; studio/perfBrush.ts `paintOf`): every room (or, for a
// line that counts apartments, every room of the apartment) with a value takes the colour of its place on ui's measure
// ramp, the good end clay and the poor end oat, as the Archive and the Apartment Mix read the ramp (the project lead,
// 2026-12-15; before, good was pale and a unit that missed its target took the caution colour: the ramp alone says
// good or poor now, ui's rule 25). The analyses the Archive has too take its colours and marks (studio/measureLook.ts
// `roomFill`, ui/MeasureMarks.tsx `UnderMarks`: the hall and the ways of Efficiency, the wet rooms' marks, a room the
// analysis says nothing about in ui's neutral). The units brushed on the card's range keep their colour while the rest
// fades (the canvas's fading, AP46; ui/PerfLayer.tsx `usePerfLit`). The plan under an analysis is neutral (the project
// lead, 2026-12-16: "on top of neutral background"): while an analysis is shown no room keeps its type colour, every
// room without a colour of the analysis lies in ui's neutral (MEASURE_NONE, the ground of the Archive's analyses), in
// every apartment drawn, also one the analysis does not cover; apartments without a design keep the light hatch.
// Daylight keeps its own field (AP62, ui/DaylightLayer.tsx), drawn over this ground. Drawn into each plan over its
// rooms' colours and under its furniture, walls, doors and labels, from the rooms' level on; zoomed out the
// apartments' tags carry the values.
// A layer that lives in Select with no tool, no key and no handlers: render only (registered in ui/canvasLayers.ts).
import type { ReactNode } from "react";
import { ringsPath } from "../design/model";
import { DAYLIGHT_LINE } from "../studio/daylight";
import { layersChanged } from "../studio/layers";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { NONE, lookOf, roomFill } from "../studio/measureLook";
import type { Paint, PaintUnit } from "../studio/perfBrush";
import { drawable, structureNow } from "../parts/structureLayer";
import { UnderMarks, dyOf } from "./MeasureMarks";
import { perfCanvasNow } from "./PerfLayer";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { PERF } from "../texts/performance";
import { overlayLineNow, shownLine } from "./usePerfOverlay";

/** How opaque the colours lie over the rooms' own: fully, no type colour shows through an analysis. */
export const PAINT_OPACITY = 1;

/** The paint's units by apartment: per room key its unit, "all" for the apartment as a whole. */
export function paintByApartment(p: Paint): Map<string, { all: PaintUnit | null; rooms: Map<string, PaintUnit> }> {
  const out = new Map<string, { all: PaintUnit | null; rooms: Map<string, PaintUnit> }>();
  for (const u of p.units) {
    const cur = out.get(u.apartment) ?? { all: null, rooms: new Map<string, PaintUnit>() };
    if (u.room === null) cur.all = u;
    else cur.rooms.set(u.room, u);
    out.set(u.apartment, cur);
  }
  return out;
}

/** The paint the plan draws now: the panel's, while its line is the measure shown and is not Daylight. */
export function paintNow(): Paint | null {
  const s = overlayLineNow();
  const p = s.paint;
  if (!p || p.line === DAYLIGHT_LINE || shownLine(s) !== p.line) return null;
  return p;
}

/** The paint whose plans are drawn now, Daylight's too (its field lies over the neutral ground drawn here). */
export function groundNow(): Paint | null {
  const s = overlayLineNow();
  const p = s.paint;
  return p && shownLine(s) === p.line ? p : null;
}

/** The paint in the plans, per apartment drawn (every one, so the whole plan is neutral under the analysis): its rooms' colours (`roomFill`: the ramp, or the Archive's colours for the
 *  analyses it has too) and under them what the look adds (`UnderMarks`). The ways of Efficiency come with the
 *  overlay's answer (`access`), read from the canvas's last render. */
export function paintRooms(p: Paint, view: LayerView): Record<string, ReactNode> {
  const look = lookOf(p.line);
  const c = perfCanvasNow();
  const access = c && c.line === p.line ? c.overlay?.access ?? null : null;
  const rooms: Record<string, ReactNode> = {};
  const by = paintByApartment(p);
  for (const apt of Object.keys(view.model.shown)) {
    const x = by.get(apt) ?? { all: null, rooms: new Map<string, PaintUnit>() };
    const covered = by.has(apt);
    const d = view.model.shown[apt]?.drawing;
    const dy = dyOf(view, apt);
    if (!d || dy === null) continue;
    const parts = d.rooms
      .map((r) => {
        const u = x.rooms.get(r.key) ?? x.all;
        const fill = (look === "daylight" ? null : roomFill(look, r, u ?? null, covered)) ?? NONE;
        return fill ? <path key={r.key} d={ringsPath(r.rings, dy)} fill={fill} fillOpacity={PAINT_OPACITY} fillRule="evenodd" className={`mp-room${u?.miss ? " miss" : ""}${u ? "" : " none"}`} /> : null;
      })
      .filter(Boolean);
    const under = !covered || look === "daylight" ? null : UnderMarks({ look, apt, view, access: access?.[apt] ?? null, units: [...x.rooms.values()] });
    if (parts.length || under)
      rooms[apt] = (
        <g key={`mp${apt}`} className="mp-paint" data-look={look ?? undefined}>
          {parts}
          {under}
        </g>
      );
  }
  return rooms;
}

/** Program fit opened in the panel (ui/PerfPanel.tsx): each apartment's colour, its type's; null while it is closed. */
let fitPaint: Readonly<Record<string, string>> | null = null;
export function setFitPaint(c: Readonly<Record<string, string>> | null): void {
  fitPaint = c;
  layersChanged();
}
export const fitPaintNow = (): Readonly<Record<string, string>> | null => fitPaint;

/** Program fit on the plan: every room of an apartment in its type's colour (the types are the analysis), an apartment
 *  without a type in the neutral; no room colour. */
export function fitRooms(fit: Readonly<Record<string, string>>, view: LayerView): Record<string, ReactNode> {
  const rooms: Record<string, ReactNode> = {};
  for (const apt of Object.keys(view.model.shown)) {
    const d = view.model.shown[apt]?.drawing;
    const dy = dyOf(view, apt);
    if (!d || dy === null) continue;
    rooms[apt] = (
      <g key={`mp${apt}`} className="mp-paint" data-look="fit">
        {d.rooms.map((r) => <path key={r.key} d={ringsPath(r.rings, dy)} fill={fit[apt] ?? NONE} fillRule="evenodd" className="mp-room" />)}
      </g>
    );
  }
  return rooms;
}

/** The ground alone, under the Structure analysis: no unit, every room neutral. */
const STRUCTURE_GROUND: Paint = { line: "structure", title: "Structure", units: [] };

export const measurePaintLayer: CanvasLayer = {
  tool: "measurepaint",
  key: "",
  get label() { return textsIn(PERF).paintLayer; },
  get title() { return textsIn(PERF).paintLayerTitle; },
  enabled: true,
  inSelect: true,
  render: (view) => {
    // Structure kept: its slab cells and walls lie on the same neutral ground (a cell outside the range set on the card
    // shows the ground, never a room colour); Material kept: its walls too
    const st = structureNow();
    const p = groundNow() ?? ((st.util || st.material) && drawable(st, view.subdivision) ? STRUCTURE_GROUND : null);
    if ((view.detail ?? 0) < 1) return null;
    if (!p) return fitPaint ? { rooms: fitRooms(fitPaint, view) } : null;
    return { rooms: paintRooms(p, view) };
  },
};
