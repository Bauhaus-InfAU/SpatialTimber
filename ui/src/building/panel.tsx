// The building's sections in a left panel (lifted from the Apartment Mix's panels.tsx, its look kept; H22, 2026-12-13):
// the preset tiles (the bare footprints at one scale, a last tile to draw your own), then the layer sections Outline,
// Cores and Supports, closed with a summary, open when selected. The Mix and the Structure Check read the same.
import type { ReactNode } from "react";
import { LayerChoice, LayerNote, LayerRow, LayerSection, LayerStepper } from "../layers";
import { SUPPORT_MAX_SPACING } from "../../../engines/apartment-mix/apartment-mix-app/src/supports";
import { CORE_NAME, CORE_TITLE, GRID, PRESETS, coreSize, outlineArea, outlineSize } from "./model";
import type { Building, CoreTypeId, Facing, Preset } from "./model";
import type { BuildingPart, BuildingSetup } from "./setup";

import { num, texts, useTexts } from "../lang";

const f2 = (v: number) => num(v, 2);
const T = texts({
  presetTip: [(n: string, s: string) => `${n} · ${s} m`, (n: string, s: string) => `${n} · ${s} m`],
  draw: ["draw", "zeichnen"], ownTip: ["Your own: draw the outline on the canvas", "Eigener Umriss: auf der Zeichenfläche zeichnen"],
  outline: ["Outline", "Umriss"], outlineHelp: ["Drag a corner or a side on floor 1; double-click a side for a new corner; right-click for presets and more.", "Ecke oder Seite in Geschoss 1 ziehen; Doppelklick auf eine Seite für eine neue Ecke; Rechtsklick für Vorlagen und mehr."],
  clickCorners: ["Click the corners on the canvas; click the first one to close the outline.", "Die Ecken auf der Zeichenfläche klicken; die erste klicken schließt den Umriss."],
  size: ["Size", "Größe"], footprint: ["Footprint", "Grundfläche"], cores: ["Cores", "Kerne"], whenClosed: ["placed when the outline is closed", "platziert, sobald der Umriss geschlossen ist"],
  none: ["none", "keine"], reset: ["Reset", "Zurücksetzen"], byHand: [(n: number) => `${n} moved by hand`, (n: number) => `${n} von Hand verschoben`],
  count: ["Count", "Anzahl"], stair: ["Stair", "Treppe"], coreStair: ["Core: stair", "Kern: Treppe"], width: ["Width", "Breite"], coreWidth: ["Core width", "Kernbreite"],
  depth: ["Depth", "Tiefe"], coreDepth: ["Core depth", "Kerntiefe"], placement: ["Placement", "Lage"], auto: ["automatic, an apartment clear of the ends", "automatisch, eine Wohnung Abstand zu den Enden"],
  dropped: [(n: number) => `${n === 1 ? "1 core" : `${n} cores`} left out: no room with an apartment at each end and between.`, (n: number) => `${n === 1 ? "1 Kern" : `${n} Kerne`} ausgelassen: kein Platz mit einer Wohnung an jedem Ende und dazwischen.`],
  supports: ["Supports", "Stützen"], colTag: [(n: number, s: string) => `${n} columns · ${s} m span`, (n: number, s: string) => `${n} Stützen · ${s} m Spannweite`], noCols: ["no columns", "keine Stützen"],
  placeCols: ["Place columns", "Stützen setzen"], maxSpan: ["Max. span", "Max. Spannweite"], spanTip: ["The engine's own spacing rule", "Die Abstandsregel der Engine"],
  facing: ["Facing", "Anordnung"], eachFacade: ["each facade", "je Außenwand"], mirrored: ["mirrored", "gespiegelt"], columns: ["Columns", "Stützen"],
  colsAuto: [(n: number) => `${n}, placed automatically`, (n: number) => `${n}, automatisch gesetzt`],
  noColsNote: ["Without columns the walls go anywhere; the structure score has nothing to read.", "Ohne Stützen stehen die Wände frei; die Tragwerksbewertung hat nichts zu lesen."],
});

/** The preset tiles: each preset's footprint and cores at one scale with its size, and a last tile to draw your own. */
export function BuildingPresets({ on, onPick, onDraw, disabled, presets = PRESETS }: { on: string; onPick: (key: string) => void; onDraw: () => void; disabled?: boolean; presets?: Preset[] }) {
  const W = 64, H = 26, sc = W / 50, t = useTexts(T);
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
        return tile(p.key, p.size, pic, t.presetTip(p.name, p.size), () => onPick(p.key));
      })}
      {tile("own", t.draw, <path d={`M${W / 2 - 7} ${H / 2}h14M${W / 2} ${H / 2 - 7}v14`} stroke="currentColor" strokeWidth={1.4} />, t.ownTip, onDraw)}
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
  const t = useTexts(T);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <BuildingPresets presets={setup.presets} on={setup.editor.drawing ? "own" : b.preset} onPick={setup.choosePreset} onDraw={setup.startDraw} disabled={disabled} />
      <div>
        <LayerSection name={t.outline} set={!closed} selected={open === "outline"} onSelect={sel("outline")} tag={open === "outline" ? undefined : closed ? "" : `${f2(size.w)} × ${f2(size.h)} m`}
          help={t.outlineHelp}>
          {open === "outline" ? (closed
            ? <LayerNote strong>{t.clickCorners}</LayerNote>
            : <><LayerRow label={t.size}>{`${f2(size.w)} × ${f2(size.h)} m`}</LayerRow><LayerRow label={t.footprint}>{`${num(area)} m²`}</LayerRow></>) : null}
        </LayerSection>
        <LayerSection name={t.cores} set={nCore > 0} off={closed} selected={open === "cores"} onSelect={sel("cores")} disabled={disabled}
          tag={closed ? t.whenClosed : open === "cores" ? undefined : nCore ? `${nCore} · ${CORE_NAME[b.core.type]}` : t.none}
          onPlace={open === "cores" && b.handCores ? setup.resetCores : undefined} placeLabel={t.reset} hand={open === "cores" && b.handCores ? t.byHand(b.handCores) : undefined}>
          {open === "cores" ? <>
            <LayerRow label={t.count}><LayerStepper label={t.cores} value={b.core.count} min={coreLimits.count[0]} max={coreLimits.count[1]} disabled={disabled} onChange={(v) => setup.setCores({ count: v })} /></LayerRow>
            <LayerRow label={t.stair}><LayerChoice<CoreTypeId> label={t.coreStair} value={b.core.type} disabled={disabled} onPick={(t) => setup.setCores({ type: t, ...coreSize(t) })}
              options={(["stair-wrap", "twin-lift"] as CoreTypeId[]).map((t) => ({ id: t, label: CORE_NAME[t], title: CORE_TITLE[t] }))} /></LayerRow>
            <LayerRow label={t.width}><LayerStepper label={t.coreWidth} value={b.core.width} shown={`${f2(b.core.width)} m`} step={GRID} min={coreLimits.size[0]} max={coreLimits.size[1]} disabled={disabled} onChange={(v) => setup.setCores({ width: v })} /></LayerRow>
            <LayerRow label={t.depth}><LayerStepper label={t.coreDepth} value={b.core.depth} shown={`${f2(b.core.depth)} m`} step={GRID} min={coreLimits.size[0]} max={coreLimits.size[1]} disabled={disabled} onChange={(v) => setup.setCores({ depth: v })} /></LayerRow>
            <LayerRow label={t.placement}>{t.auto}</LayerRow>
            {reason ? <LayerNote strong>{reason}.</LayerNote> : b.dropped ? <LayerNote>{t.dropped(b.dropped)}</LayerNote> : null}
          </> : null}
        </LayerSection>
        <LayerSection name={t.supports} set={nCol > 0} off={closed} selected={open === "supports"} onSelect={sel("supports")} disabled={disabled}
          tag={closed ? t.whenClosed : open === "supports" ? undefined : nCol ? t.colTag(nCol, f2(SUPPORT_MAX_SPACING)) : t.noCols}
          onPlace={open === "supports" ? (nCol ? (b.handColumns ? setup.resetColumns : undefined) : () => setup.setColumns(true)) : undefined} placeLabel={nCol ? t.reset : t.placeCols}
          onClear={open === "supports" && nCol ? () => setup.setColumns(false) : undefined} hand={open === "supports" && b.handColumns ? t.byHand(b.handColumns) : undefined}>
          {open === "supports" ? <>
            <LayerRow label={t.maxSpan} title={t.spanTip}>{`${f2(SUPPORT_MAX_SPACING)} m`}</LayerRow>
            <LayerRow label={t.facing}><LayerChoice<Facing> label={t.facing} value={b.facing} disabled={disabled || !nCol} onPick={setup.setFacing} options={[{ id: "independent", label: t.eachFacade }, { id: "mirrored", label: t.mirrored }]} /></LayerRow>
            <LayerRow label={t.columns}>{nCol ? t.colsAuto(nCol) : t.none}</LayerRow>
            {!nCol ? <LayerNote>{t.noColsNote}</LayerNote> : null}
          </> : null}
        </LayerSection>
      </div>
    </div>
  );
}
