/** @jsxRuntime automatic */
// The measure shown, coloured on the plan unit by unit (IN95, H329; studio/perfBrush.ts `paintOf`): every room (or, for a
// line that counts apartments, every room of the apartment) with a value takes the colour of its place on the strip's
// gradient (the ramp r0 to r9 of styles/round2.css), a unit that misses the target the accent; the units brushed on the
// strip keep their colour while the rest fades (the canvas's fading, AP46; ui/PerfLayer.tsx `usePerfLit`). Units
// without a value are not coloured; apartments without a design keep the light hatch. Daylight keeps its own field
// (AP62, ui/DaylightLayer.tsx), so it is not coloured here. Drawn into each plan over its rooms' colours and under its
// furniture, walls, doors and labels, from the rooms' level on; zoomed out the apartments' tags carry the values.
// A layer that lives in Select with no tool, no key and no handlers: render only (registered in ui/canvasLayers.ts).
import type { ReactNode } from "react";
import { ringsPath } from "../design/model";
import { DAYLIGHT_LINE } from "../studio/daylight";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { rampColour } from "../studio/perfBrush";
import type { Paint, PaintUnit } from "../studio/perfBrush";
import { overlayLineNow, shownLine } from "./usePerfOverlay";

/** How opaque the colours lie over the rooms' own (the type colours show faintly through). */
export const PAINT_OPACITY = 0.82;

/** An apartment's place in the stack (its floor's copy). */
const dyOf = (view: LayerView, apt: string): number | null => {
  const a = view.model.apartments.find((q) => q.id === apt);
  const fi = a ? view.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
  return fi < 0 ? null : view.model.offset * fi;
};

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

export const measurePaintLayer: CanvasLayer = {
  tool: "measurepaint",
  key: "",
  label: "Measure colours",
  title: "The measure shown, each room (or apartment) coloured from good to bad along its strip",
  enabled: true,
  inSelect: true,
  render: (view) => {
    const p = paintNow();
    if (!p || (view.detail ?? 0) < 1) return null;
    const rooms: Record<string, ReactNode> = {};
    for (const [apt, x] of paintByApartment(p)) {
      const d = view.model.shown[apt]?.drawing;
      const dy = dyOf(view, apt);
      if (!d || dy === null) continue;
      const parts = d.rooms
        .map((r) => {
          const u = x.rooms.get(r.key) ?? x.all;
          return u ? <path key={r.key} d={ringsPath(r.rings, dy)} fill={rampColour(u.t, u.miss)} fillOpacity={PAINT_OPACITY} fillRule="evenodd" className={`mp-room${u.miss ? " miss" : ""}`} /> : null;
        })
        .filter(Boolean);
      if (parts.length) rooms[apt] = <g key={`mp${apt}`} className="mp-paint">{parts}</g>;
    }
    return { rooms };
  },
};
