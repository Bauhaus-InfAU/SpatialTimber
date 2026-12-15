/** @jsxRuntime automatic */
// The Building tab of the Design Brief (IN93, H328 package D; proposal 2 of the target layout;
// redesigned by IN120, IN124 1A and 2-1, H355): on top the one address search of the page over all of Berlin (IN100,
// IN118; site/AddressSearch.tsx), which flies the city in 3D to the address, where its building is picked; once a
// building is used, its card ("Pick another building"); below, the three layers Outline, Cores and Supports stacked, all
// open at once, one row per parameter (placed from them when the building is picked, site/chain.ts). A click on a
// section makes its layer the one edited on the plan (IN93: one at a time; as does a click on its element on the plan,
// ui/LayerOverlay.tsx); the active one carries an accent bar on its left edge, its title in the accent colour and
// "editing on the plan" in a neutral tone (2-1). The help of each layer stands behind its small "?"; what a change does
// to the design now is said in the active section before any edit (studio/buildingLayers.ts `changeWords`: the supports
// keep it, IN94; an outline or core change starts a new version). Opening this tab changes nothing on the canvas. Every
// change goes through `useBuilding`, one step of the studio's one undo.
import { Fragment, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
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
  shown: Shown | null;
  buildings: BuildingVersion[];
  /** the version of the building changed but not used yet, and the one it came from */
  changed: { version: string; from: string } | null;
  /** "Pick another building": the city in 3D in search mode, the cursor in the search (IN118) */
  onFind: () => void;
  /** an address chosen in the search: the city in 3D in search mode (the scene then flies to it, site/searchBus.ts) */
  onSearch?: () => void;
  /** kept for the wiring of IN88; the grid is no layer (IN93) */
  onGrid?: () => void;
  onChangeBuilding?: () => void;
  /** the layer open on the plan, and opening or closing one */
  layer?: Layer | null;
  onLayer?: (l: Layer | null) => void;
  /** a floor plan is in use, and the version a change of the outline or the cores would start */
  facts?: { hasSubdivision: boolean; nextVersion: string | null };
};

/** The version line on top of the tab, when the building in use was changed and the design does not use it yet. */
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

export function BuildingTab({ s, shown, buildings, changed, onFind, onSearch, layer = null, onLayer = () => undefined, facts = { hasSubdivision: false, nextVersion: null } }: BuildingTabProps) {
  const b = s.building;
  const site = b.site ?? null;
  const d = site ? roofDims(site.roof) : null;
  const head = changed ? versionLine(shown, buildings, changed) : null;
  const placed = b.shapes.some((x) => x.kind === "contour");
  const addresses = useSiteAddresses(siteById(site?.id).addresses);
  const preview = previewLine(useMapData());
  return (
    <div className="bf-tab ly-tab" aria-label="The building's inputs">
      {head && (
        <div className="bf-vline changed">
          <b>{head.head}</b>
          {head.text}
        </div>
      )}
      {/* IN100, IN118: the one address search of the page */}
      <AddressSearch addresses={addresses} disabled={s.locked} onChoose={(a) => { (onSearch ?? onFind)(); postAddress(a); }} />
      {/* 2026-12-15: on the preview map data (the square around the site), one plain line and where to get all of Berlin */}
      {preview && <p className="ly-note" role="note">{preview}</p>}
      {site ? (
        <div className="ly-bhead">
          <b className="t">{site.address ?? `${site.buildings.length} ${site.buildings.length === 1 ? "building" : "buildings"}`}</b>
          <div className="s">{[d ? `roof ${dimText(d.along)} x ${dimText(d.across)} m` : "", `north ${Math.round(site.northDeg)}°`].filter(Boolean).join(" · ")}</div>
          {/* the cutting plane (2026-12-15): the base the extension stands on, set again in 3D (Use then applies it, one step of the undo) */}
          <div className="ly-bbase">
            <span className="k">Base</span>
            <span className="v" data-row="base">{siteBaseWords(site)}</span>
            <button type="button" className="a" onClick={() => { (onSearch ?? onFind)(); postRecut(); }} disabled={s.locked} title="The building in use in 3D with its cutting plane: drag the plane, then Use this building">
              Set in 3D
            </button>
          </div>
          {/* D3 round 2: a link under the building's line, as on the board */}
          <button type="button" className="a" onClick={onFind} disabled={s.locked} title="The city in 3D: pick another building; Floor, Apartments and Walls start over on it (the design in use stays in Variants)">
            Pick another building
          </button>
        </div>
      ) : null}
      {site ? null : (
        <p className="bf-note ly-first">
          Search the address, or{" "}
          <button type="button" className="sn-linkbtn" onClick={onFind} disabled={s.locked} title="The city in 3D, where a click on a building picks it">
            pick the building in the city in 3D
          </button>
          : the outline, the cores and the supports are then placed from the settings below.
        </p>
      )}
      {/* D3 round 2: the steps under the package's mono heading, divided by a 1 px line */}
      <section className="ly-steps" aria-label="Floor plan">
        <h3 className="st-sec"><span>Floor plan</span></h3>
        {LAYERS.map((l, i) => (
          <Fragment key={l}>
            {i > 0 && <div className="ly-div" aria-hidden="true" />}
            <LayerSection l={l} s={s} active={layer === l} layer={layer} placed={placed} facts={facts} onLayer={onLayer} />
          </Fragment>
        ))}
      </section>
    </div>
  );
}

function Stepper({ value, onMinus, onPlus, minus, plus, label }: { value: ReactNode; onMinus: () => void; onPlus: () => void; minus: boolean; plus: boolean; label: string }) {
  return (
    <span className="ly-stepper" role="group" aria-label={label}>
      <button type="button" onClick={onMinus} disabled={!minus} aria-label={`${label}: less`}>−</button>
      <span className="v">{value}</span>
      <button type="button" onClick={onPlus} disabled={!plus} aria-label={`${label}: more`}>+</button>
    </span>
  );
}

/** One parameter: its label on the left, its control or value on the right. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ly-pr">
      <span className="ly-pl">{label}</span>
      {children}
    </div>
  );
}

/** One layer as a section (1A): its title with the set mark, the small "?" of its help, "editing on the plan" when it
 *  is the active one (2-1), then its parameters one per row. A click anywhere in it makes it the active layer; a click on
 *  the title of the active one closes it. Before a building is picked the parameters show, greyed. */
function LayerSection({ l, s, active, layer, placed, facts, onLayer }: { l: Layer; s: Building; active: boolean; layer: Layer | null; placed: boolean; facts: { hasSubdivision: boolean; nextVersion: string | null }; onLayer: (l: Layer | null) => void }) {
  const [help, setHelp] = useState(false);
  const b = s.building;
  const row = layerRow(l, b, { ...facts, red: s.overSpacedIds.size });
  const p = paramsOf(b);
  const name = LAYER_NAME[l];
  // 2026-12-15: an outline too large for the structure model: the Size row in caution with the sentence (never a block)
  const large = l === "outline" && precheck.on && tooLarge(s.prepared.contours);
  const cores = b.shapes.filter((x) => x.kind === "core").length;
  // D3 round 2: the step's state from the readiness the chain knows (studio/stepStates.ts); a step not ready is off as
  // the layers are before a building is picked (nothing to place it on)
  const look: StepLook = stepLook(l, stepFacts(s), layer, row.hand);
  const nr = look.state === "notReady";
  const off = !placed || nr;
  const dis = s.locked || off;
  const dash = "–";
  const q1 = REQUEST_ON.q1;
  // Q1 (T033): leaving the layer (Esc, its title, a click on its section, a click elsewhere) lets go of the keyboard focus
  // inside the section, whose clay ring made the layer look selected still
  const sec = useRef<HTMLElement | null>(null);
  const was = useRef(active);
  useEffect(() => {
    const release = leaveReleases({ was: was.current, now: active, q1 });
    was.current = active;
    const el = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    if (release && el && sec.current?.contains(el)) el.blur();
  }, [active, q1]);
  return (
    <section
      ref={sec}
      className={`ly-sec${active ? " sel" : ""}${off ? " off" : ""}${nr ? " nr" : ""}${look.dim ? " dim" : ""}`}
      data-layer={l}
      aria-label={`The ${name} layer`}
      onClick={(e) => {
        const control = !!(e.target as HTMLElement | null)?.closest?.("button, input, select, textarea, a, label, [role=group]");
        const a = sectionClick({ active, off, control, q1 });
        if (a === "open") onLayer(l);
        else if (a === "close") onLayer(null);
      }}
    >
      <div className="ly-h">
        <button
          type="button"
          className="ly-ht"
          aria-pressed={active}
          disabled={off}
          onClick={(e) => { e.stopPropagation(); onLayer(active ? null : l); }}
          title={off ? "Placed when the building is picked" : active ? `Stop editing the ${name.toLowerCase()} on the plan (Esc)` : `Edit the ${name.toLowerCase()} on the plan`}
        >
          <span className={`ly-mark${row.set ? " set" : ""}`} aria-label={row.set ? "set" : nr ? "not ready" : "not set yet"}>{row.set ? <CheckIcon /> : ""}</span>
          <b>{name}</b>
        </button>
        <button type="button" className={`ly-q${help ? " on" : ""}`} aria-expanded={help} aria-label={`How the ${name.toLowerCase()} is edited`} title={hint(l)} onClick={(e) => { e.stopPropagation(); setHelp((x) => !x); }}>?</button>
        <span className="ly-tag">{look.note || (off ? "placed when you pick" : "")}</span>
        {/* D3 round 2: Done ends the editing on the plan, as the title and Esc do */}
        {active && (
          <button type="button" className="st-btn st-btn--secondary st-btn--sm ly-done" onClick={(e) => { e.stopPropagation(); onLayer(null); }} title={`Stop editing the ${name.toLowerCase()} on the plan (Esc)`}>
            Done
          </button>
        )}
      </div>
      {help && <p className="ly-help">{hint(l)}</p>}
      <div className="ly-b">
        {l === "outline" && (
          <>
            <Row label="Size"><span className={`ly-val${large && !nr ? " caution" : ""}`}>{nr ? dash : row.set ? row.value.split(" · ")[0] : "not placed yet"}</span></Row>
            {large && !nr && <p className="ly-note ly-caution" role="status">{SIZE_ROW_WORDS}</p>}
            <Row label="Offset to the grid">
              <Stepper label="Offset" value={nr ? dash : p.offset === 0 ? "first grid line" : `${p.offset} ${p.offset === 1 ? "step" : "steps"} in`} minus={!dis && !!b.site && p.offset > 0} plus={!dis && !!b.site && p.offset < OFFSET_MAX} onMinus={() => s.setLayerParams({ offset: p.offset - 1 })} onPlus={() => s.setLayerParams({ offset: p.offset + 1 })} />
            </Row>
          </>
        )}
        {l === "cores" && (
          <>
            <Row label="Count">
              <Stepper label="Cores" value={nr ? dash : cores !== p.cores && !off ? `${cores} of ${p.cores}` : p.cores} minus={!dis && p.cores > 1} plus={!dis && p.cores < CORES_MAX} onMinus={() => s.setLayerParams({ cores: p.cores - 1 })} onPlus={() => s.setLayerParams({ cores: p.cores + 1 })} />
            </Row>
            <Row label="Placement"><span className="ly-val" title={placementWord(b) === "inner facades" ? "On the inner facades of the L, the first at its inner corner" : "On the facade with the least sun"}>{nr ? dash : placementWord(b)}</span></Row>
            {/* IN133: her core types; a pick sets the width and depth to the type's size and places the cores again */}
            <Row label="Type">
              <span className="bf-seg ly-types" role="group" aria-label="Core type">
                {CORE_TYPES.map((t) => (
                  <button key={t.id} type="button" className={p.coreType === t.id ? "on" : ""} aria-pressed={p.coreType === t.id} disabled={dis} onClick={() => p.coreType !== t.id && s.setLayerParams({ coreType: t.id })} title={typeTitle(t.id)}>
                    {CORE_TYPE_SHORT[t.id].replace(/^Type /, "")}
                  </button>
                ))}
              </span>
            </Row>
            {/* IN103: the cores' size, along the facade and into the building, on the grid */}
            <Row label="Width">
              <Stepper label="Core width" value={nr ? dash : `${dimText(p.coreSize.width)} m`} minus={!dis && p.coreSize.width > CORE_SIZE_MIN + 1e-6} plus={!dis && p.coreSize.width < CORE_SIZE_MAX - 1e-6} onMinus={() => s.setLayerParams({ coreSize: { ...p.coreSize, width: p.coreSize.width - GRID_STEP } })} onPlus={() => s.setLayerParams({ coreSize: { ...p.coreSize, width: p.coreSize.width + GRID_STEP } })} />
            </Row>
            <Row label="Depth">
              <Stepper label="Core depth" value={nr ? dash : `${dimText(p.coreSize.depth)} m`} minus={!dis && p.coreSize.depth > CORE_SIZE_MIN + 1e-6} plus={!dis && p.coreSize.depth < CORE_SIZE_MAX - 1e-6} onMinus={() => s.setLayerParams({ coreSize: { ...p.coreSize, depth: p.coreSize.depth - GRID_STEP } })} onPlus={() => s.setLayerParams({ coreSize: { ...p.coreSize, depth: p.coreSize.depth + GRID_STEP } })} />
            </Row>
            {sizeDiffers(p.coreType, p.coreSize) && <p className="ly-note ly-typesize">{sizeDiffers(p.coreType, p.coreSize)}</p>}
            {!off && cores !== p.cores && <p className="ly-note">{cores} of {p.cores} placed: no room for more, or removed by hand.</p>}
          </>
        )}
        {l === "supports" && (
          <>
            <Row label="Max. span">
              <Stepper label="Max. span" value={nr ? dash : `${dimText(p.supports.span)} m`} minus={!dis && p.supports.span > SPAN_MIN + 1e-6} plus={!dis && p.supports.span < SPAN_MAX - 1e-6} onMinus={() => s.setLayerParams({ supports: { span: p.supports.span - GRID_STEP } })} onPlus={() => s.setLayerParams({ supports: { span: p.supports.span + GRID_STEP } })} />
            </Row>
            <Row label="Points">
              <span className="ly-val">
                {nr ? dash : off ? "none yet" : b.supportPoints.length}
                {s.overSpacedIds.size ? <span className="ly-far"> · {s.overSpacedIds.size} too far apart</span> : null}
              </span>
            </Row>
          </>
        )}
        {placeOffered({ hand: row.hand, off, q1 }) && (
          <div className="ly-pr">
            {/* the hand adjustments stand in the title's note, unless that says "editing on the plan" */}
            <span className="ly-hand">{active ? row.hand : ""}</span>
            <button type="button" className="ly-link" disabled={s.locked} onClick={(e) => { e.stopPropagation(); s.placeLayer(l); }} title={row.hand ? `The ${name.toLowerCase()} placed again from the settings: the hand adjustments go (one Ctrl+Z brings them back)` : `The ${name.toLowerCase()} placed again from the settings (one Ctrl+Z brings the last ones back)`}>
              Place from the settings
            </button>
          </div>
        )}
        {active && row.change && <p className={`ly-change${row.keeps ? "" : " new"}`}>{row.change}</p>}
      </div>
    </section>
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

/** The done mark's check (the board's: a clay disc, the check in white). */
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
