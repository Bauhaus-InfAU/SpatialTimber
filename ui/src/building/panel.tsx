// The building's sections in a left panel (lifted from the Apartment Mix's panels.tsx, its look kept; H22, 2026-12-13):
// the preset tiles (the bare footprints at one scale, a last tile to draw your own), then the layer sections Outline,
// Cores and Supports, closed with a summary, open when selected. The Mix and the Structure Check read the same.
import type { ReactNode } from "react";
import { LayerChoice, LayerNote, LayerRow, LayerSection, LayerStepper } from "../layers";
import { SUPPORT_MAX_SPACING } from "../../../engines/apartment-mix/apartment-mix-app/src/supports";
import { CORE_NAME, CORE_TITLE, GRID, PRESETS, coreSize, outlineArea, outlineSize } from "./model";
import type { Building, CoreTypeId, Facing, Preset } from "./model";
import type { BuildingPart, BuildingSetup } from "./setup";

const f2 = (v: number) => v.toFixed(2);

/** The preset tiles: each preset's footprint and cores at one scale with its size, and a last tile to draw your own. */
export function BuildingPresets({ on, onPick, onDraw, disabled, presets = PRESETS }: { on: string; onPick: (key: string) => void; onDraw: () => void; disabled?: boolean; presets?: Preset[] }) {
  const W = 64, H = 26, sc = W / 50;
  const tile = (key: string, label: string, pic: ReactNode, title: string, click: () => void) => (
    <button key={key} type="button" title={title} aria-pressed={key === on} disabled={disabled} onClick={click} className="st-bld-tile" data-on={key === on ? "" : undefined}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>{pic}</svg>
      <span>{label}</span>
    </button>
  );
  return (
    <div role="group" aria-label="Building" className="st-bld-tiles">
      {presets.map((p) => {
        const sh = [...p.doc.building.contours, ...(p.doc.building.cores ?? [])];
        const xs = sh.flatMap((q) => q.points.map((pt) => pt.x)), ys = sh.flatMap((q) => q.points.map((pt) => -pt.y));
        const x0 = Math.min(...xs), y0 = Math.min(...ys), w = (Math.max(...xs) - x0) * sc, h = (Math.max(...ys) - y0) * sc, ox = (W - w) / 2, oy = (H - h) / 2;
        const pts = (q: { points: { x: number; y: number }[] }) => q.points.map((pt) => `${(ox + (pt.x - x0) * sc).toFixed(1)},${(oy + (-pt.y - y0) * sc).toFixed(1)}`).join(" ");
        const pic = <>{p.doc.building.contours.map((q, i) => <polygon key={i} points={pts(q)} fill="none" stroke="currentColor" strokeWidth={1.2} />)}{(p.doc.building.cores ?? []).map((q, i) => <polygon key={"c" + i} points={pts(q)} fill="currentColor" />)}</>;
        return tile(p.key, p.size, pic, `${p.name} · ${p.size} m`, () => onPick(p.key));
      })}
      {tile("own", "draw", <path d={`M${W / 2 - 7} ${H / 2}h14M${W / 2} ${H / 2 - 7}v14`} stroke="currentColor" strokeWidth={1.4} />, "Your own: draw the outline on the canvas", onDraw)}
    </div>
  );
}

/** The building's sections: the preset tiles, then Outline, Cores and Supports. `open` is the section shown open (the
 *  app keeps it, so a pick on the canvas opens its section through useBuildingSetup's onSelect). `setup` is the app's
 *  useBuildingSetup, whose actions the rows call. `why`: the reason cores do not fit, under Cores (default the
 *  building's own). */
export function BuildingSections({ value: b, setup, open, onOpen, disabled = false, coreLimits = { count: [1, 4], size: [2.5, 10] }, why }: {
  value: Building; setup: BuildingSetup; open: BuildingPart | null; onOpen: (part: BuildingPart | null) => void; disabled?: boolean;
  /** The steppers' limits: core count, core width and depth in metres. */
  coreLimits?: { count: [number, number]; size: [number, number] };
  why?: string | null;
}) {
  const closed = setup.closed;
  const size = outlineSize(b.outline.points), area = outlineArea(b.outline.points);
  const nCore = b.cores.length, nCol = b.columns.length, sel = (l: BuildingPart) => (on: boolean) => onOpen(on ? l : null);
  const reason = why === undefined ? b.why : why;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <BuildingPresets presets={setup.presets} on={setup.editor.drawing ? "own" : b.preset} onPick={setup.choosePreset} onDraw={setup.startDraw} disabled={disabled} />
      <div>
        <LayerSection name="Outline" set={!closed} selected={open === "outline"} onSelect={sel("outline")} tag={open === "outline" ? undefined : closed ? "" : `${f2(size.w)} × ${f2(size.h)} m`}
          help="Drag a corner or a side on floor 1; double-click a side for a new corner; right-click for presets and more.">
          {open === "outline" ? (closed
            ? <LayerNote strong>Click the corners on the canvas; click the first one to close the outline.</LayerNote>
            : <><LayerRow label="Size">{`${f2(size.w)} × ${f2(size.h)} m`}</LayerRow><LayerRow label="Footprint">{`${area.toFixed(0)} m²`}</LayerRow></>) : null}
        </LayerSection>
        <LayerSection name="Cores" set={nCore > 0} off={closed} selected={open === "cores"} onSelect={sel("cores")} disabled={disabled}
          tag={closed ? "placed when the outline is closed" : open === "cores" ? undefined : nCore ? `${nCore} · ${CORE_NAME[b.core.type]}` : "none"}
          onPlace={open === "cores" && b.handCores ? setup.resetCores : undefined} placeLabel="Reset" hand={open === "cores" && b.handCores ? `${b.handCores} moved by hand` : undefined}>
          {open === "cores" ? <>
            <LayerRow label="Count"><LayerStepper label="Cores" value={b.core.count} min={coreLimits.count[0]} max={coreLimits.count[1]} disabled={disabled} onChange={(v) => setup.setCores({ count: v })} /></LayerRow>
            <LayerRow label="Stair"><LayerChoice<CoreTypeId> label="Core: stair" value={b.core.type} disabled={disabled} onPick={(t) => setup.setCores({ type: t, ...coreSize(t) })}
              options={(["stair-wrap", "twin-lift"] as CoreTypeId[]).map((t) => ({ id: t, label: CORE_NAME[t], title: CORE_TITLE[t] }))} /></LayerRow>
            <LayerRow label="Width"><LayerStepper label="Core width" value={b.core.width} shown={`${f2(b.core.width)} m`} step={GRID} min={coreLimits.size[0]} max={coreLimits.size[1]} disabled={disabled} onChange={(v) => setup.setCores({ width: v })} /></LayerRow>
            <LayerRow label="Depth"><LayerStepper label="Core depth" value={b.core.depth} shown={`${f2(b.core.depth)} m`} step={GRID} min={coreLimits.size[0]} max={coreLimits.size[1]} disabled={disabled} onChange={(v) => setup.setCores({ depth: v })} /></LayerRow>
            <LayerRow label="Placement">automatic, an apartment clear of the ends</LayerRow>
            {reason ? <LayerNote strong>{reason}.</LayerNote> : b.dropped ? <LayerNote>{b.dropped === 1 ? "1 core" : `${b.dropped} cores`} left out: no room with an apartment at each end and between.</LayerNote> : null}
          </> : null}
        </LayerSection>
        <LayerSection name="Supports" set={nCol > 0} off={closed} selected={open === "supports"} onSelect={sel("supports")} disabled={disabled}
          tag={closed ? "placed when the outline is closed" : open === "supports" ? undefined : nCol ? `${nCol} columns · ${f2(SUPPORT_MAX_SPACING)} m span` : "no columns"}
          onPlace={open === "supports" ? (nCol ? (b.handColumns ? setup.resetColumns : undefined) : () => setup.setColumns(true)) : undefined} placeLabel={nCol ? "Reset" : "Place columns"}
          onClear={open === "supports" && nCol ? () => setup.setColumns(false) : undefined} hand={open === "supports" && b.handColumns ? `${b.handColumns} moved by hand` : undefined}>
          {open === "supports" ? <>
            <LayerRow label="Max. span" title="The engine's own spacing rule">{`${f2(SUPPORT_MAX_SPACING)} m`}</LayerRow>
            <LayerRow label="Facing"><LayerChoice<Facing> label="Facing" value={b.facing} disabled={disabled || !nCol} onPick={setup.setFacing} options={[{ id: "independent", label: "each facade" }, { id: "mirrored", label: "mirrored" }]} /></LayerRow>
            <LayerRow label="Columns">{nCol ? `${nCol}, placed automatically` : "none"}</LayerRow>
            {!nCol ? <LayerNote>Without columns the walls go anywhere; the structure score has nothing to read.</LayerNote> : null}
          </> : null}
        </LayerSection>
      </div>
    </div>
  );
}
