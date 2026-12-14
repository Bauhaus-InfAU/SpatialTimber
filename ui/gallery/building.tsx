// Setting up a building (@spatialtimber/ui/building): the panel sections beside a canvas, floor 1 editable, the floors
// below greyed, as the Apartment Mix and the Structure Check use it.
import { useMemo, useState } from "react";
import { PlanDefs, ZoomCanvas } from "../src/index";
import { BuildingGhosts, BuildingSections, PRESETS, blockedWhy, buildingOf, L_PRESET, stackBounds, useBuildingSetup } from "../src/building/index";
import type { Building, BuildingPart } from "../src/building/index";

// the three presets with the L in place of the long bar, as an app adds it
const GALLERY_PRESETS = [...PRESETS.slice(0, 2), L_PRESET];

export function BuildingDemo() {
  const [b, setB] = useState<Building>(() => buildingOf(L_PRESET));
  const [floors, setFloors] = useState(L_PRESET.floors);
  const [open, setOpen] = useState<BuildingPart | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [log, setLog] = useState("");
  const setup = useBuildingSetup({
    value: b, presets: GALLERY_PRESETS, onChange: (next, how) => { setB(next); if (!how?.live) setLog(`changed · ${next.cores.length} cores · ${next.columns.length} columns`); },
    onPreset: (p) => setFloors(p.floors), onFit: () => setFitKey((f) => f + 1), onSelect: setOpen,
  });
  const why = blockedWhy(b, setup.editor.drawing, { maxFloors: 5, maxSize: [19.375, 59.375] });
  const bounds = useMemo(() => stackBounds(b.outline.points.length >= 3 ? b.outline.points : [[0, 0], [10, 0], [10, 10], [0, 10]], floors), [fitKey, floors]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: 16 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <BuildingSections value={b} setup={setup} open={open} onOpen={setOpen} />
        <p className="st-rank-more">{why ?? "ready"} · {floors} floors{log ? ` · ${log}` : ""}</p>
      </div>
      <div {...setup.hostProps} style={{ position: "relative", height: 520, borderRadius: 10, overflow: "hidden" }}>
        <ZoomCanvas bounds={bounds} fitKey={fitKey} pad={60} cursor={setup.editor.drawing ? "crosshair" : undefined} legendReserve={0}
          onBackground={setup.onBackground} onPointer={setup.onPointer} onView={setup.onView}
          overlay={(view) => setup.overlay(view, { w: 900, h: 520 })}>
          {(_v, k) => <>
            <PlanDefs k={k} />
            {!setup.editor.drawing ? <BuildingGhosts b={b} floors={floors} k={k} /> : null}
            {setup.layer(k)}
          </>}
        </ZoomCanvas>
      </div>
    </div>
  );
}
