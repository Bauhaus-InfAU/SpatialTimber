/** @jsxRuntime automatic */
// The Building section of the Design Brief (the panels' proposal C, 2026-12-15; before: the Building tab, IN93, IN120,
// IN124): four rows in ui's one panel behaviour. Site, a fold row with the address as its summary: the one address
// search of the page (IN100, IN118; site/AddressSearch.tsx), over it the city when more than one is offered, the building's facts, its base ("Set in 3D") and "Pick
// another building". Then the three layers Outline, Cores and Supports as ui's LayerSection: folded, each says what is
// placed; a click opens it, and the open one is the layer edited on the plan (IN93: one at a time; as does a click on
// its element on the plan, ui/LayerOverlay.tsx), so it carries the one selected mark. A second click on its title, or
// Esc, ends the editing. The help of each layer stands behind its "?"; what a change does to the design now is said in
// the open row before any edit (studio/buildingLayers.ts `changeWords`). Every change goes through `useBuilding`, one
// step of the studio's one undo.
import { useEffect, useRef } from "react";
import { FoldRow, Icon, LayerChoice, LayerNote, LayerRow, LayerSection, LayerStepper, useTexts } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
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
import { placedInner, placementWord } from "../site/cores";
import { precheck } from "../site/precheck";
import { sizeRowWords, tooLarge } from "../building/outlineCheck";
import type { ToolItem } from "../site/tools";
import { CORE_TYPES, GRID_STEP } from "../building/her";
import { sizeDiffers, typeTitle } from "../studio/coreMenu";
import type { Building } from "./useBuilding";
import { AddressSearch, useSiteAddresses } from "../site/AddressSearch";
import { defaultCity, offeredIds, previewLine, useCities } from "../site/mapData";
import { postAddress, postRecut } from "../site/searchBus";
import { siteBaseWords } from "../site/cut";
import { cityOfSite, siteOfCity } from "../site/sites";
import type { CityId } from "../site/sites";

/** The largest span between supports along a facade (the red ones are further apart). */
export const MAX_SPAN = SPAN_MAX;

export type BuildingTabProps = {
  s: Building;
  /** "Pick another building": the city in 3D in search mode, the cursor in the search (IN118) */
  onFind: () => void;
  /** an address chosen in the search: the city in 3D in search mode (the scene then flies to it, site/searchBus.ts) */
  onSearch?: () => void;
  /** the city looked at instead of the building's own (studio: useSiteView `city`; null: the building's), and looking at
   *  one (`home`: no building is picked there, its 3D view opens at the city's home) */
  city?: CityId | null;
  onCity?: (city: CityId | null, home?: boolean) => void;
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
    return { head: textsIn(BRIEF).buildingHead(changed.version), text: textsIn(BRIEF).changedFrom(changed.version, changed.from), change: false };
  const n = versionNote(shown, buildings);
  return { head: textsIn(BRIEF).buildingHead(shown ? shown.version : null), text: ` · ${n.text}`, change: n.change };
}

/** How far the building is set, in the sections' own names ("3 of 5 set: cores next"; the Brief button's count). */
export function setWords(items: readonly ToolItem[]): string {
  const done = items.filter((i) => i.done).length;
  const next = items.find((i) => !i.done);
  return textsIn(BRIEF).setWords(done, items.length, next ? SECTION_NAME[next.id] : null);
}

/** A layer's summary while its row is folded: what is placed, in the plan's numbers ("35.62 × 10.00 m",
 *  "2 · L-stair · 5.00 × 6.25", "18 · span 6.25 m"); the words of a layer not placed yet otherwise. */
export function layerSummary(l: Layer, s: Pick<Building, "building" | "overSpacedIds">, value: string, set: boolean): string {
  if (!set) return value;
  const b = s.building, t = textsIn(BRIEF);
  const p = paramsOf(b);
  if (l === "outline") return t.outlineSummary(value);
  if (l === "cores") return t.coresSummary(b.shapes.filter((x) => x.kind === "core").length, p.cores, p.coreType, dimText(p.coreSize.width), dimText(p.coreSize.depth));
  return t.supportsSummary(b.supportPoints.length, s.overSpacedIds.size, dimText(p.supports.span));
}

/** The Building section's rows: Site, then the three layers. */
export function BuildingTab({ s, onFind, onSearch, city: looked = null, onCity = () => undefined, layer = null, onLayer = () => undefined, facts = { hasSubdivision: false, nextVersion: null }, siteOpen, onSiteOpen }: BuildingTabProps) {
  const t = useTexts(BRIEF);
  const b = s.building;
  const site = b.site ?? null;
  const d = site ? roofDims(site.roof) : null;
  const placed = b.shapes.some((x) => x.kind === "contour");
  // the city in use: the one looked at, else that of the building picked
  const offered = useCities(), cities = offeredIds(offered);
  const own = site ? cityOfSite(site.id) : null;
  const city = looked ?? own ?? defaultCity(offered);
  const addresses = useSiteAddresses(siteOfCity(city).addresses);
  const preview = previewLine(offered.find((c) => c.id === city) ?? null);
  const find = () => (onSearch ?? onFind)();
  return (
    <div className="st-rows bf-rows" aria-label={t.inputsAria}>
      <FoldRow title={t.site} summary={site ? site.address ?? t.buildingsCount(site.buildings.length) : t.noBuildingYet} open={siteOpen} defaultOpen={!site} onOpen={onSiteOpen}>
        {/* more than one city on the server's computer: the one shown in 3D and searched first (with one, as before) */}
        {cities.length > 1 && (
          <LayerRow label={t.city}>
            <LayerChoice label={t.city} value={city} disabled={s.locked} options={cities.map((c) => ({ id: c, label: t.cityName(c) }))} onPick={(c) => { find(); onCity(c, c !== own); }} />
          </LayerRow>
        )}
        {/* IN100, IN118: the one address search of the page */}
        <AddressSearch addresses={addresses} disabled={s.locked} city={city} cities={cities} onChoose={(a) => { find(); if (a.city && a.city !== city) onCity(a.city); postAddress(a); }} />
        {/* 2026-12-15: on the preview map data (the square around the site), one plain line and where to get all of Berlin;
            on the data of a part of a city, that it is a part */}
        {preview && <LayerNote>{preview}</LayerNote>}
        {site ? (
          <>
            <LayerRow label={t.address}>{site.address ?? t.buildingsCount(site.buildings.length)}</LayerRow>
            {d && <LayerRow label={t.roof}>{t.roofSize(dimText(d.along), dimText(d.across))}</LayerRow>}
            <LayerRow label={t.north}>{`${Math.round(site.northDeg)}°`}</LayerRow>
            {/* the cutting plane (2026-12-15): the base the extension stands on, set again in 3D (Use then applies it, one step of the undo) */}
            <LayerRow label={t.base}><span className="st-ly-val" data-row="base">{siteBaseWords(site)}</span></LayerRow>
            <div className="bf-acts">
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={() => { find(); onCity(null); postRecut(); }} disabled={s.locked} title={t.setIn3dTitle}><Icon name="layers" /> 
                {t.setIn3d}
              </button>
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onFind} disabled={s.locked} title={t.pickAnotherTitle}><Icon name="swap" /> 
                {t.pickAnother}
              </button>
            </div>
          </>
        ) : (
          <>
            <LayerNote>{t.siteNote}</LayerNote>
            <div className="bf-acts">
              <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onFind} disabled={s.locked} title={t.pickIn3dTitle}><Icon name="swap" /> {t.pickIn3d}</button>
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
  const t = useTexts(BRIEF);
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
  const tag = active ? undefined : nr ? look.note : off ? undefined : [layerSummary(l, s, row.value, row.set), large ? t.tooLarge : ""].filter(Boolean).join(" · ");
  return (
    <div
      ref={box}
      data-layer={l}
      data-set={row.set ? "" : undefined}
      onClick={(e) => {
        // Q1 (T033): a click on the open row outside its controls leaves the layer, as Esc does (opening a closed row is
        // ui's LayerSection)
        const control = !!(e.target as HTMLElement).closest("button, input, select, textarea, a, label, [role=group]");      // not-text: a selector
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
        help={t.hint(l)}
        onSelect={(on) => onLayer(on ? l : null)}
        onPlace={active && placeOffered({ hand: row.hand, off, q1 }) ? () => s.placeLayer(l) : undefined}
        placeLabel={t.placeFromSettings}
        hand={row.hand}
        disabled={s.locked}
      >
        {active && l === "outline" && (
          <>
            <LayerRow label={t.size}><span className={`st-ly-val ly-val${large ? " caution" : ""}`}>{row.set ? t.outlineSummary(row.value) : t.notPlacedYet}</span></LayerRow>
            {large && <p className="st-ly-note ly-note ly-caution" role="status">{sizeRowWords()}</p>}
            <LayerRow label={t.offsetToGrid}>
              <LayerStepper label={t.offset} value={p.offset} shown={p.offset === 0 ? t.firstGridLine : t.stepsIn(p.offset)} min={0} max={OFFSET_MAX} disabled={dis || !b.site} onChange={(v) => s.setLayerParams({ offset: v })} />
            </LayerRow>
          </>
        )}
        {active && l === "cores" && (
          <>
            <LayerRow label={t.count}>
              <LayerStepper label={t.cores} value={p.cores} shown={cores !== p.cores && !off ? t.countOf(cores, p.cores) : p.cores} min={1} max={CORES_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ cores: v })} />
            </LayerRow>
            <LayerRow label={t.placement} title={t.placementTitle(placedInner(b))}>{placementWord(b)}</LayerRow>
            {/* IN133: the core types; a pick sets the width and depth to the type's size and places the cores again */}
            <LayerRow label={t.type}>
              <LayerChoice label={t.coreType} value={p.coreType} disabled={dis} onPick={(id) => s.setLayerParams({ coreType: id })} options={CORE_TYPES.map((ct) => ({ id: ct.id, label: t.coreTypeChoice(ct.id), title: typeTitle(ct.id) }))} />
            </LayerRow>
            {/* IN103: the cores' size, along the facade and into the building, on the grid */}
            <LayerRow label={t.width}>
              <LayerStepper label={t.coreWidth} value={p.coreSize.width} shown={t.metres(dimText(p.coreSize.width))} step={GRID_STEP} min={CORE_SIZE_MIN} max={CORE_SIZE_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ coreSize: { ...p.coreSize, width: v } })} />
            </LayerRow>
            <LayerRow label={t.depth}>
              <LayerStepper label={t.coreDepth} value={p.coreSize.depth} shown={t.metres(dimText(p.coreSize.depth))} step={GRID_STEP} min={CORE_SIZE_MIN} max={CORE_SIZE_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ coreSize: { ...p.coreSize, depth: v } })} />
            </LayerRow>
            {sizeDiffers(p.coreType, p.coreSize) && <LayerNote>{sizeDiffers(p.coreType, p.coreSize)}</LayerNote>}
            {!off && cores !== p.cores && <LayerNote>{t.placedOf(cores, p.cores)}</LayerNote>}
          </>
        )}
        {active && l === "supports" && (
          <>
            <LayerRow label={t.maxSpan}>
              <LayerStepper label={t.maxSpan} value={p.supports.span} shown={t.metres(dimText(p.supports.span))} step={GRID_STEP} min={SPAN_MIN} max={SPAN_MAX} disabled={dis} onChange={(v) => s.setLayerParams({ supports: { span: v } })} />
            </LayerRow>
            <LayerRow label={t.points}>{t.pointsValue(b.supportPoints.length, s.overSpacedIds.size)}</LayerRow>
          </>
        )}
        {active && row.change && <LayerNote strong={!row.keeps}>{row.change}</LayerNote>}
      </LayerSection>
    </div>
  );
}

/** What the steps' states read of the building (studio/stepStates.ts). */
function stepFacts(s: Building): StepFacts {
  const b = s.building;
  return { site: !!b.site, contour: b.shapes.some((x) => x.kind === "contour"), cores: b.shapes.filter((x) => x.kind === "core").length, supports: b.supportPoints.length };
}
