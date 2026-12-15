// Small shared parts (2026-12-15): panel tabs, read-only tags, the changed mark, icon buttons, share bars, a split bar.
import { useState } from "react";
import { ChangedDot, FoldRow, IconButton, MEASURE_RAMP, PerformanceCard, ShareBars, SplitBar, Tabs, Tag, TYPE_COLOUR, ValueRow } from "../src/index";

export function PartsDemo() {
  const [tab, setTab] = useState("programme");
  const [pin, setPin] = useState(false);
  const [hot, setHot] = useState<string | null>(null);
  const [on, setOn] = useState(true);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 320px) minmax(0, 340px)", gap: 32, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Tabs label="Brief" value={tab} onChange={setTab} tabs={[
          { id: "building", label: "Building" }, { id: "programme", label: "Programme" }, { id: "criteria", label: "Criteria", count: 6 }, { id: "goals", label: "Goals" },
        ]} />
        <div className="st-rows">
          <FoldRow title={<><ChangedDot /> Daylight in living rooms</>} summary="at least 1.5 %" selected />
          <FoldRow title={<><ChangedDot /> Share of 2r</>} summary="30 %" />
          <FoldRow title="Storeys" summary="3" />
          <FoldRow title="Timber frame first" summary={on ? "on" : "off"} control={<label className="st-toggle" aria-label="Use this strategy"><input type="checkbox" checked={on} onChange={() => setOn(!on)} /><span className="track" /></label>}>A strategy: a switch in its head, the body says what it does.</FoldRow>
          <ValueRow label="Roof"><select className="st-select" defaultValue="flat"><option value="flat">Flat</option><option value="pitched">Pitched</option></select></ValueRow>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <Tag>One wall</Tag><Tag>Corner</Tag><Tag>Against a wall</Tag><Tag>C3</Tag><Tag tone="changed">changed</Tag><Tag tone="warn">out of date</Tag>
        </div>
        <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
          <IconButton icon="duplicate" label="Duplicate" /><IconButton icon="bin" label="Delete" tone="danger" />
          <IconButton icon="pin" label={pin ? "Unpin" : "Pin"} pressed={pin} onClick={() => setPin(!pin)} />
          <IconButton icon="brief" label="Brief" /><IconButton icon="seal" label="Checked" /><IconButton icon="edit" label="Edit" disabled />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <ShareBars onHot={setHot} rows={(["1r", "2r", "3r", "4r", "5r"] as const).map((t, i) => ({
          id: t, label: t, colour: TYPE_COLOUR[t], share: [28.6, 33.3, 9.5, 19, 9.5][i], target: [30, 30, 10, 20, 10][i], count: [6, 7, 2, 4, 2][i],
        }))} />
        <div className="st-rows">
          <PerformanceCard look="row" label="Embodied carbon" value="[n]" unit="kg/m²" share={0.62} limit={0.75} compare="limit [n]" />
          <PerformanceCard look="row" label="Daylight" value="22 of 66 rooms with dark floor" share={0.67} compare="a value in words: the lighter sans" />
          <PerformanceCard look="row" label="Daylight" value="[n]" share={0.4} waiting compare="being worked out" />
        </div>
        <span className="st-blocks-text" style={{ color: "var(--st-gray)" }}>{hot ? `pointer on ${hot}` : "point at a type"}</span>
        <SplitBar label="Furnishable" parts={[
          { id: "yes", label: "fits", value: 17, colour: MEASURE_RAMP[9] }, { id: "maybe", label: "maybe", value: 3, colour: MEASURE_RAMP[5] }, { id: "none", label: "none", value: 1, colour: MEASURE_RAMP[0] },
        ]} />
      </div>
    </div>
  );
}
