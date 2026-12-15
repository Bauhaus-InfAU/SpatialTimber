// Small shared parts (2026-12-15): panel tabs, read-only tags, the changed mark, icon buttons, share bars, a split bar.
import { useState } from "react";
import { ChangedDot, FoldRow, IconButton, MEASURE_RAMP, ShareBars, SplitBar, Tabs, Tag, TYPE_COLOUR } from "../src/index";

export function PartsDemo() {
  const [tab, setTab] = useState("programme");
  const [pin, setPin] = useState(false);
  const [hot, setHot] = useState<string | null>(null);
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
        <span className="st-blocks-text" style={{ color: "var(--st-gray)" }}>{hot ? `pointer on ${hot}` : "point at a type"}</span>
        <SplitBar label="Furnishable" parts={[
          { id: "yes", label: "fits", value: 17, colour: MEASURE_RAMP[9] }, { id: "maybe", label: "maybe", value: 3, colour: MEASURE_RAMP[5] }, { id: "none", label: "none", value: 1, colour: MEASURE_RAMP[0] },
        ]} />
      </div>
    </div>
  );
}
