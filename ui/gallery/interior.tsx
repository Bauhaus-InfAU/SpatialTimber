// An interior of the archive on a canvas with its panels (the archive's screen parts, lifted for the layout app), fed
// by one real interior saved from the archive server (fixtures/).
import { useMemo, useState } from "react";
import { DaylightUnder, EfficiencyUnder, WindowsUnder, KindLegend, FurnitureLayer, MeasureOverlay, PanelHead, PerformancePanel, PlanDrawing, PlanLegend, PlanTile, RoomWaffle, ZoomCanvas, boundsOf, detailLevel, flipY, measureFill, withClearRooms } from "../src/index";
import type { InteriorFurniture, InteriorMeasure, InteriorMeasures, InteriorPlan, InteriorRow, RoomGroup, MeasureRange } from "../src/index";
import planJ from "./fixtures/plan.json";
import furnJ from "./fixtures/furniture.json";
import measJ from "./fixtures/measures.json";
import rowsJ from "./fixtures/rows4r.json";

const plan = planJ as unknown as InteriorPlan, fu = furnJ as unknown as InteriorFurniture, detail = measJ as unknown as InteriorMeasures, rows = rowsJ as unknown as InteriorRow[];
const row = rows[0];
const TILES: (InteriorMeasure | null)[] = [null, "furn", "day"];

export function InteriorDemo() {
  const [kept, setKept] = useState<InteriorMeasure | null>("walk");
  const [preview, setPreview] = useState<InteriorMeasure | null>(null);
  const [tile, setTile] = useState(0);
  const [hl, setHl] = useState<RoomGroup | null>(null);
  const [range, setRange] = useState<MeasureRange | null>(null);
  const measure = preview ?? kept;
  const shown = useMemo(() => withClearRooms(plan, fu)!, []);
  const bounds = useMemo(() => boundsOf(plan.rooms.flatMap((r) => r.polygon.map(flipY))), []);
  const fill = measureFill(plan, measure, row, measure === kept ? range : null);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "250px minmax(0, 1fr)", gridTemplateRows: "460px auto", gap: 16 }}>
      <div className="st-ar-left">
        <PanelHead title={<span className="st-ar-sub"><b className="st-ar-count">3</b> tiles</span>} note="one plan, three colourings" />
        <div className="st-ar-cards">
          {TILES.map((m, i) => <PlanTile key={i} plan={plan} fill={measureFill(plan, m, row)} cap={`${row.type} · ${Math.round(row.area)} m²`} tag={i === 2 ? "daylight" : undefined} value={row.furn === null ? "–" : row.furn.toFixed(0)} selected={tile === i} onClick={() => setTile(i)} />)}
        </div>
        <PanelHead title="Where the area goes" note="one square = 1 m²" />
        <RoomWaffle plan={plan} highlight={hl} onHighlight={setHl} />
      </div>
      <div className="st-ar-view">
        <ZoomCanvas bounds={bounds} fitKey={plan} level={(_z, s) => (detailLevel(1 / s) === 3 ? "detail" : "furniture")} pad={80}
          legend={<PlanLegend plan={plan} measure={measure} detail={detail} highlight={hl} onHighlight={setHl} />} kinds={<KindLegend kinds={["facade", "party", "entrance"]} labels={{ facade: "outer wall", party: "inner wall" }} />}>
          {(_v, k) => <PlanDrawing plan={shown} k={k} fill={fill} highlight={hl} under={measure === "day" ? <DaylightUnder plan={shown} detail={detail} k={k} /> : measure === "eff" ? <EfficiencyUnder plan={shown} detail={detail} k={k} /> : measure === "win" ? <WindowsUnder plan={shown} k={k} /> : undefined}><FurnitureLayer furniture={fu} look={measure ? "analysis" : undefined} /><MeasureOverlay plan={shown} detail={detail} measure={measure} k={k} /></PlanDrawing>}
        </ZoomCanvas>
      </div>
      <div className="st-ar-right" style={{ gridColumn: "1 / -1", maxWidth: 420 }}>
        <PanelHead title="Performance" note={`vs. ${rows.length} ${row.type} · pick one to colour the plan`} />
        <PerformancePanel row={row} rows={rows} measure={kept} onMeasure={setKept} onPreview={setPreview} plan={plan} detail={detail} range={range} onRange={setRange} />
      </div>
    </div>
  );
}
