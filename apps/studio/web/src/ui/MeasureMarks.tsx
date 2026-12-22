/** @jsxRuntime automatic */
// What the plan draws for the analyses the Archive has too, with ui's own parts as the Archive uses them (the project
// lead, 2026-12-15; studio/measureLook.ts says which analysis takes which look). Each apartment is handed to ui as an
// interior of its own (`planOf`, `detailOf`), moved to its floor's place in the stack:
// - under the furniture, the walls and the labels (`UnderMarks`, drawn by ui/MeasurePaint.tsx with the rooms' colours):
//   Efficiency's hatched hall and the ways from the entrance as bands (ui's EfficiencyUnder), the wet rooms' marks (ui's
//   MeasureOverlay: oat with an outside wall, the clay hatch without one);
// - over the plan (`OverMarks`, drawn by ui/PerfLayer.tsx): the access tree of the walk-through rooms (ui's
//   MeasureOverlay with PlanAccessTree: every way from the entrance, the way through another room in clay, the room it
//   crosses ringed), the shafts with their numbers and the drains to them (ui's PlanShafts, from the overlay's items);
// - the legend (`LookLegend`, in the canvas's legend chip): ui's marks of the analysis (`measureLegend`), or ui's
//   ramp legend with the ramp's two ends in words, the poor end left (oat) and the good end right (clay).
// Daylight keeps its own layer (ui/DaylightLayer.tsx): its field is the studio's, drawn in the same look.
// Render only; imported by the node tests too (hence the automatic JSX runtime).
import type { ReactNode } from "react";
import { EfficiencyUnder, MeasureLegend, MeasureOverlay, PlanDefs, PlanShafts, RampLegend, measureLegend } from "@spatialtimber/ui";
import type { PerfAccess } from "../studio/contract";
import type { LayerView } from "../studio/layers";
import { UI_MEASURE, detailOf, lookOf, planOf, rampLegend, reachWords, shaftNumber, wetOf } from "../studio/measureLook";
import type { ArchiveLook } from "../studio/measureLook";
import type { Paint, PaintUnit } from "../studio/perfBrush";
import type { DrawnItem } from "../studio/perfOverlay";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../texts/performance";

/** An apartment's place in the stack (its floor's copy); null when the canvas does not hold it. */
export const dyOf = (view: Pick<LayerView, "model">, apt: string): number | null => {
  const a = view.model.apartments.find((q) => q.id === apt);
  const fi = a ? view.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
  return fi < 0 ? null : view.model.offset * fi;
};

const placed = (dy: number, key: string, cls: string, node: ReactNode): ReactNode => (
  <g key={key} className={cls} transform={dy ? `translate(0 ${dy})` : undefined}>
    {node}
  </g>
);

/** What an apartment's plan carries under its furniture and walls for the look: Efficiency's hall and ways, the wet
 *  rooms' marks; null for a look that has nothing there. `units` the paint's units of the apartment. */
export function UnderMarks({ look, apt, view, access, units }: { look: ArchiveLook | null; apt: string; view: LayerView; access: PerfAccess | null; units: readonly PaintUnit[] }): ReactNode {
  if (look !== "efficiency" && look !== "wet") return null;
  const d = view.model.shown[apt]?.drawing;
  const dy = dyOf(view, apt);
  if (!d || dy === null) return null;
  const plan = planOf(d.rooms);
  const k = view.u(1);
  if (look === "efficiency") return placed(dy, `mm${apt}`, "mm-under mm-efficiency", <EfficiencyUnder plan={plan} detail={detailOf(apt, access)} k={k} />);
  return placed(
    dy,
    `mm${apt}`,
    "mm-under mm-wet",
    <>
      <PlanDefs k={k} />
      <MeasureOverlay plan={plan} detail={detailOf(apt, null, wetOf(units))} measure={UI_MEASURE.wet} k={k} />
    </>,
  );
}

/** What lies over the plan for the look: the access trees of the apartments with ways (`access`), or the shafts and
 *  drains of the overlay's items (`items`, placed in the stack already); null when there is nothing. */
export function OverMarks({ look, view, access, items }: { look: ArchiveLook | null; view: LayerView; access: Readonly<Record<string, PerfAccess>> | null | undefined; items: readonly DrawnItem[] }): ReactNode {
  const k = view.u(1);
  if (look === "walk") {
    const trees = Object.entries(access ?? {})
      .map(([apt, acc]) => {
        const d = view.model.shown[apt]?.drawing;
        const dy = dyOf(view, apt);
        if (!d || dy === null || !Object.keys(acc.routes).length) return null;
        return placed(dy, `mm${apt}`, "mm-over mm-walk st-on-neutral", <MeasureOverlay plan={planOf(d.rooms)} detail={detailOf(apt, acc)} measure={UI_MEASURE.walk} k={k} />);
      })
      .filter(Boolean);
    return trees.length ? <g className="mm-marks">{trees}</g> : null;
  }
  if (look === "shafts") {
    const shafts = items.filter((it) => it.draw === "node").map((it) => (it.draw === "node" ? { at: it.at as [number, number], n: shaftNumber(it.text) } : null)).filter((x): x is { at: [number, number]; n: number | undefined } => !!x);
    const pipes = items.filter((it) => it.draw === "line").map((it) => (it.draw === "line" ? (it.points as [number, number][]) : []));
    if (!shafts.length && !pipes.length) return null;
    return (
      <g className="mm-marks mm-shafts" pointerEvents="none">
        {/* a whole storey on the canvas is drawn far smaller than one interior in the Archive: the squares and their
            numbers a half larger than ui's default, so they read at that zoom */}
        <PlanShafts look="clay" k={k * SHAFT_SCALE} size={0.3 * SHAFT_SCALE} shafts={shafts} pipes={pipes} />
      </g>
    );
  }
  return null;
}

/** How much larger than ui's default the shafts' squares and numbers are on the storey plan. */
export const SHAFT_SCALE = 1.5;

/** Whether ui's marks draw this item of the overlay in the studio's place (the shafts and the drains to them). */
export const drawnByMarks = (look: ArchiveLook | null, it: Pick<DrawnItem, "draw">): boolean => look === "shafts" && (it.draw === "node" || it.draw === "line");

/** What the plan's colours and marks mean for the analysis shown: ui's marks as under the Archive's plan, else ui's
 *  ramp legend from the poor end (oat) to the good end (clay); null for Daylight (its own legend, ui/DaylightLayer.tsx)
 *  and for a paint without units. */
export function LookLegend({ paint, daylight }: { paint: Paint | null; daylight?: { ramp: string; hatch: string } }): ReactNode {
  if (!paint || !paint.units.length) return null;
  const look = lookOf(paint.line);
  // Daylight: its marks in the chip too (its own line sits low on the canvas, under the chat when that is open)
  if (look === "daylight") return daylight ? <MeasureLegend items={[{ mark: "ramp", label: daylight.ramp }, { mark: "shade", label: daylight.hatch }]} /> : null;
  if (look === "shafts") {
    const reach = reachWords(paint);
    return <MeasureLegend items={[{ mark: "shaft", label: textsIn(PERF).shaft }, { mark: "pipe", label: textsIn(PERF).drain }, ...(reach ? [{ mark: "ramp" as const, label: reach }] : [])]} />;
  }
  if (look === "efficiency" || look === "walk" || look === "wet") return measureLegend(UI_MEASURE[look]);
  const r = rampLegend(paint);
  if (r && "all" in r) return <span className="st-ramp-legend"><b>{r.all}</b></span>;
  return r ? <RampLegend label={r.label} lo={r.lo} hi={r.hi} /> : null;
}
