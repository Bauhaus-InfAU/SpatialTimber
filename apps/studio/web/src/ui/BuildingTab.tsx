/** @jsxRuntime automatic */
// The Building section of the Design Brief (the panels' proposal C, 2026-12-15; before: the Building tab, IN93, IN120,
// IN124): four rows in ui's one panel behaviour. Site, a fold row with the address as its summary: the one address
// search of the page (IN100, IN118; site/AddressSearch.tsx), the building's facts, its base ("Set in 3D") and "Pick
// another building". Then the three layers Outline, Cores and Supports as ui's LayerSection: folded, each says what is
// placed; a click opens it, and the open one is the layer edited on the plan (IN93: one at a time; as does a click on
// its element on the plan, ui/LayerOverlay.tsx), so it carries the one selected mark. A second click on its title, or
// Esc, ends the editing. The help of each layer stands behind its "?"; what a change does to the design now is said in
// the open row before any edit (studio/buildingLayers.ts `changeWords`). Every change goes through `useBuilding`, one
// step of the studio's one undo.
import { useEffect, useRef } from "react";
import { FoldRow, Icon, LayerChoice, LayerNote, LayerRow, LayerSection, LayerStepper } from "@spatialtimber/ui";
import type { BuildingVersion } from "../studio/contract";
import { SECTION_NAME } from "../studio/briefButton";
import { dimText } from "../studio/dims";
import { layerRow, leaveReleases, placeOffered, sectionClick } from "../studio/buildingLayers";
import { REQUEST_ON } from "../studio/requests";
import { stepLook } from "../studio/stepStates";
import type { StepFacts, StepLook } from "../studio/stepStates";
import type { Layer } from "../studio/buildingLayers";
import { versionNote } from "../studio/stages";
import type { Shown } from "../studio/stages";
import { CORES_MAX, CORE_SIZE_MAX, CORE_SIZE_MIN, LAYERS, LAYER_NAME, OFFSET_MAX, SPAN_MAX, SPAN_MIN, paramsOf } from "../site/chain";
import { roofDims } from "../site/plan";
import { placementWord } from "../site/cores";
import { precheck } from "../site/precheck";
import { SIZE_ROW_WORDS, tooLarge } from "../building/outlineCheck";
import type { ToolItem } from "../site/tools";
import { CORE_TYPES, GRID_STEP } from "../building/her";
import { CORE_TYPE_SHORT, sizeDiffers, typeTitle } from "../studio/coreMenu";
import type { Building } from "./useBuilding";
import { AddressSearch, useSiteAddresses } from "../site/AddressSearch";
import { previewLine, useMapData } from "../site/mapData";
import { postAddress, postRecut } from "../site/searchBus";
import { siteBaseWords } from "../site/cut";
import { siteById } from "../site/sites";

/** The largest span between supports along a facade (the red ones are further apart). */
export const MAX_SPAN = SPAN_MAX;

export type BuildingTabProps = {
  s: Building;
  /** "Pick another building": the city in 3D in search mode, the cursor in the search (IN118) */
  onFind: () => void;
  /** an address chosen in the search: the city in 3D in search mode (the scene then flies to it, site/searchBus.ts) */
  onSearch?: () => void;
  /** the layer open on the plan, and opening or closing one */
  layer?: Layer | null;
  onLayer?: (l: Layer | null) => void;
  /** a floor plan is in use, and the version a change of the outline or the cores would start */
  facts?: { hasSubdivision: boolean; nextVersion: string | null };
  /** the Site row, open or folded (left out: open while no building is picked) */
  siteOpen?: boolean;
  onSiteOpen?: (open: boolean) => void;
};

/** The version line over the brief, when the building in use was changed and the design does not use it yet. */
export function versionLine(shown: Shown | null, buildings: BuildingVersion[], changed: { version: string; from: string } | null): { head: string; text: string; change: boolean } {
  if (changed && shown && shown.version === changed.version)
    return { head: `Building ${changed.version}`, text: `, changed from ${changed.from}: the design stays on ${changed.from} (in Variants) until Floor runs again on ${changed.version}.`, change: false };
  const n = versionNote(shown, buildings);
  return { head: shown ? `Building ${shown.version}` : "Building", text: ` · ${n.text}`, change: n.change };
}

/** How far the building is set, in the sections' own names ("3 of 5 set: cores next"; the Brief button's count). */
export function setWords(items: readonly ToolItem[]): string {
  const done = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done);
  return `${done} of ${items.length} set: ${next ? `${SECTION_NAME[next.id].toLowerCase()} next` : "ready for Floor"}`;
}

/** A layer's summary while its row is folded: what is placed, in the plan's numbers ("35.62 × 10.00 m",
 *  "2 · L-stair · 5.00 × 6.25", "18 · span 6.25 m"); the words of a layer not placed yet otherwise. */
export function layerSummary(l: Layer, s: Pick<Building, "building" | "overSpacedIds">, value: string, set: boolean): string {
  if (!set) return value;
  const b = s.building;
  const p = paramsOf(b);
  if (l === "outline") return value.split(" · ")[0].replace(" x ", " × ");
  if (l === "cores") {
    const k = b.shapes.filter((x) => x.kind === "core").length;
    return `${k !== p.cores ? `${k} of ${p.cores}` : k} · ${CORE_TYPE_SHORT[p.coreType].replace(/^Type \d · /, "")} · ${dimText(p.coreSize.width)} × ${dimText(p.coreSize.depth)}`;
  }
  const far = s.overSpacedIds.size;
  return `${b.supportPoints.length}${far ? ` · ${far} too far` : ""} · span ${dimText(p.supports.span)} m`;
}

/** The Building section's rows: Site, then the three layers. */
export function BuildingTab({ s, onFind, onSearch, layer = null, onLayer = () => undefined, facts = { hasSubdivision: false, nextVersion: null }, siteOpen, onSiteOpen }: BuildingTabProps) {
  const b = s.building;
  const site = b.site ?? null;
  const d = site ? roofDims(site.roof) : null;
  const placed = b.shapes.some((x) => x.kind === "contour");
  const addresses = useSiteAddresses(siteById(site?.id).addresses);
  const preview = previewLine(useMapData());
  const find = () => (onSearch ?? onFind)();
  return (
    <div className="st-rows bf-rows" aria-label="The building's inputs">
      <FoldRow title="Site" summary={site ? site.address ?? `${site.buildings.length} ${site.buildings.length === 1 ? "building" : "buildings"}` : "no building yet"} open={siteOpen} defaultOpen={!site} onOpen={onSiteOpen}>
        {/* IN100, IN118: the one address search of the page */}
        <AddressSearch addresses={addresses} disabled={s.locked} onChoose={(a) => { find(); postAddress(a); }} />
        {/* 2026-12-15: on the preview map data (the square around the site), one plain line and where to get all of Berlin */}
        {preview && <LayerNote>{preview}</LayerNote>}
        {site ? (
          <>
            <LayerRow label="Address">{site.address ?? `${site.buildings.length} ${site.buildings.length === 1 ? "building" : "buildings"}`}</LayerRow>
            {d && <LayerRow label="Roof">{`${dimText(d.along)} × ${dimText(d.across)} m`}</LayerRow>}
            <LayerRow label="North">{`${Math.round(site.northDeg)}°`}</LayerRow>
            {/* the cutting plane (2026-12-15): the base the extension stands on, set again in 3D (Use then applies it, one step of the undo) */}
            <LayerRow label="Base"><span className="st-ly-val" data-row="base">{siteBaseWords(site)}</span></LayerRow>
            <div className="bf-acts">
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => { find(); postRecut(); }} disabled={s.locked} title="The building in use in 3D with its cutting plane: drag the plane, then Use this building"><Icon name="layers" /> 
                Set in 3D
              </button>
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onFind} disabled={s.locked} title="The city in 3D: pick another building; Floor, Apartments and Walls start over on it (the design in use stays in Variants)"><Icon name="swap" /> 
                Pick another building
              </button>
            </div>
          </>
        ) : (
          <>
            <LayerNote>Search the address, or pick the building in the city in 3D: the outline, the cores and the supports are then placed from the settings below.</LayerNote>
            <div className="bf-acts">
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onFind} disabled={s.locked} title="The city in 3D, where a click on a building picks it"><Icon name="swap" /> Pick in 3D</button>
            </div>
          </>
        )}
      </FoldRow>
      {LAYERS.map((l) => (
        <LayerPart key={l} l={l} s={s} active={layer === l} layer={layer} placed={placed} facts={facts} onLayer={onLayer} />
      ))}
    </div>
  );
}

/** One layer as ui's LayerSection: folded with its summary; open while it is the layer edited on the plan, then with
 *  its parameters one per row. Before a building is picked it is off ("placed when you pick"). */
function LayerPart({ l, s, active, layer, placed, facts, onLayer }: { l: Layer; s: Building; active: boolean; layer: Layer | null; placed: boolean; facts: { hasSubdivision: boolean; nextVersion: string | null }; onLayer: (l: Layer | null) => void }) {
  const b = s.building;
  const row = layerRow(l, b, { ...facts, red: s.overSpacedIds.size });
  const p = paramsOf(b);
  const name = LAYER_NAME[l];
  // 2026-12-15: an outline too large for the structure model: the Size row in caution with the sentence (never a block)
  const large = l === "outline" && precheck.on && tooLarge(s.prepared.contours);
  const cores = b.shapes.filter((x) => x.kind === "core").length;
  // the step's state from the readiness the chain knows (studio/stepStates.ts); a step not ready is off as the layers are
  // before a building is picked (nothing to place it on)
  const look: StepLook = stepLook(l, stepFacts(s), layer, row.hand);
  const nr = look.state === "notReady";
  const off = !placed || nr;
  const dis = s.locked || off;
  const q1 = REQUEST_ON.q1;
  // Q1 (T033): leaving the layer (Esc, its title, a click elsewhere) lets go of the keyboard focus inside the row, whose
  // ring made the layer look selected still
  const box = useRef<HTMLDivElement | null>(null);
  const was = useRef(active);
  useEffect(() => {
    const release = leaveReleases({ was: was.current, now: active, q1 });
    was.current = active;
    const el = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    if (release && el && box.current?.contains(el)) el.blur();
  }, [active, q1]);
  const tag = active ? undefined : nr ? look.note : off ? undefined : [layerSummary(l, s, row.value, row.set), large ? "too large" : ""].filter(Boolean).join(" · ");
  return (
    <div
      ref={box}
      data-layer={l}
      data-set={row.set ? "" : undefined}
      onClick={(e) => {
        // Q1 (T033): a click on the open row outside its controls leaves the layer, as Esc does (opening a closed row is
        // ui's LayerSection)
        const control = !!(e.target as HTMLElement).closest("button, input, select, textarea, a, label, [role=group]");
        const a = sectionClick({ active, off, control, q1 });
        if (a === "close") onLayer(null);
      }}
    >
      <LayerSection
        name={name}
        set={row.set}
        selected={active}
        off={off}
        tag={tag}
        help={hint(l)}
        onSelect={(on) => onLayer(on ? l : null)}
        onPlace={active && placeOffered({ hand: row.hand, off, q1 }) ? () => s.placeLayer(l) : undefined}
        placeLabel="Place from the settings"
        hand={row.hand}
        disabled={s.locked}
      >
        {active && l === "outline" && (
          <>
            <LayerRow label="Size"><span className={`st-ly-val ly-val${large ? " caution" : ""}`}>{row.set ? row.value.split(" · ")[0].replace(" x ", " × ") : "not placed yet"}</span></LayerRow>
            {large && <p className="st-ly-note ly-note ly-caution" role="status">{SIZE_ROW_WORDS}</p>}
            <LayerRow label="Offset to the grid">
              <LayerStepper label="Offset" value={p.offset} shown={p.offset === 0 ? "first grid line" : `${p.offset} ${p.offset === 1 ? "step" : "steps"} in`} min={0} max={OFFSET_MAX} disabled={dis || !b.site} onChange={(v) => s.setLayerParams({ offset: v })} />
            </LayerRow>
          </>
        )}
        {active && l === "cores" && (
          <>
            <LayerRow label="Count">
              <LayerStepper label="Cores" value={p.cores} shown={cores !== p.cores && !off ? `${cores} of ${p.cores}` : p.cores} min={1} max={CORES_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ cores: v })} />
            </LayerRow>
            <LayerRow label="Placement" title={placementWord(b) === "inner facades" ? "On the inner facades of the L, the first at its inner corner" : "On the facade with the least sun"}>{placementWord(b)}</LayerRow>
            {/* IN133: the core types; a pick sets the width and depth to the type's size and places the cores again */}
            <LayerRow label="Type">
              <LayerChoice label="Core type" value={p.coreType} disabled={dis} onPick={(id) => s.setLayerParams({ coreType: id })} options={CORE_TYPES.map((t) => ({ id: t.id, label: CORE_TYPE_SHORT[t.id].replace(/^Type /, ""), title: typeTitle(t.id) }))} />
            </LayerRow>
            {/* IN103: the cores' size, along the facade and into the building, on the grid */}
            <LayerRow label="Width">
              <LayerStepper label="Core width" value={p.coreSize.width} shown={`${dimText(p.coreSize.width)} m`} step={GRID_STEP} min={CORE_SIZE_MIN} max={CORE_SIZE_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ coreSize: { ...p.coreSize, width: v } })} />
            </LayerRow>
            <LayerRow label="Depth">
              <LayerStepper label="Core depth" value={p.coreSize.depth} shown={`${dimText(p.coreSize.depth)} m`} step={GRID_STEP} min={CORE_SIZE_MIN} max={CORE_SIZE_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ coreSize: { ...p.coreSize, depth: v } })} />
            </LayerRow>
            {sizeDiffers(p.coreType, p.coreSize) && <LayerNote>{sizeDiffers(p.coreType, p.coreSize)}</LayerNote>}
            {!off && cores !== p.cores && <LayerNote>{cores} of {p.cores} placed: no room for more, or removed by hand.</LayerNote>}
          </>
        )}
        {active && l === "supports" && (
          <>
            <LayerRow label="Max. span">
              <LayerStepper label="Max. span" value={p.supports.span} shown={`${dimText(p.supports.span)} m`} step={GRID_STEP} min={SPAN_MIN} max={SPAN_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ supports: { span: v } })} />
            </LayerRow>
            <LayerRow label="Points">{`${b.supportPoints.length}${s.overSpacedIds.size ? ` · ${s.overSpacedIds.size} too far apart` : ""}`}</LayerRow>
          </>
        )}
        {active && row.change && <LayerNote strong={!row.keeps}>{row.change}</LayerNote>}
      </LayerSection>
    </div>
  );
}

function hint(l: Layer): string {
  if (l === "outline") return "On the plan, over any step: drag an edge or a corner (on the grid); line an edge up with another and the step between them goes. Double-click an edge to add a corner, a corner to remove it. A new offset places it again. Esc stops editing.";
  if (l === "cores") return "On the plan, over any step: drag a core to move it, drag its edges or corners to resize it, drag a rectangle on free floor to draw a new one, click one then Delete to remove it (all on the grid). Click a core for its menu: its type, width and depth, or Delete. A new count, type or size places them all again. Esc stops editing.";
  return "On the plan, over any step: drag a support along its facade, click a facade to add one, click one then Delete to remove it. A new setting places them all again and drops the hand changes (one Ctrl+Z brings them back). Esc stops editing.";
}

/** What the steps' states read of the building (studio/stepStates.ts). */
function stepFacts(s: Building): StepFacts {
  const b = s.building;
  return { site: !!b.site, contour: b.shapes.some((x) => x.kind === "contour"), cores: b.shapes.filter((x) => x.kind === "core").length, supports: b.supportPoints.length };
}
