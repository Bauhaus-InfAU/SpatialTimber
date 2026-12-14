/** @jsxRuntime automatic */
// The Design Brief, the panel on the left in every step (R16, R24, IN78, IN79; H288; section 2 of the proposal of
// round 2): one panel with the tabs Building (first since IN88, H320: the building's inputs, ui/BuildingTab.tsx; its
// opening puts the canvas into building mode, so the tab is held by the page), Programme (IN80, IN87; its own layout
// since IN82 part 1, ui/MixTab.tsx), Criteria, Goals, Strategies and Measures, in two rows. The four files of the brief as their
// sheets (ui/BriefPanel.tsx; the criteria as compact rows, `CriteriaRows`), and the apartment mix, which moved out of
// the building's inputs into the brief (2026-12-01): the mix is edited where the building is open for a change
// (Building and Floor) and read in the later steps, as the version note says.
import { FILES, fileLabel } from "../brief/model";
import type { BriefTab } from "../studio/briefButton";
import type { BuildingVersion } from "../studio/contract";
import type { Shown } from "../studio/stages";
import { BriefSheet } from "./BriefPanel";
import { BuildingTab } from "./BuildingTab";
import type { Layer } from "../studio/buildingLayers";
import { CriteriaRows } from "./CriteriaRows";
import { MixTab } from "./MixTab";
import type { Building } from "./useBuilding";
import type { BriefCtl } from "./useBrief";
import { useSettings } from "./useSettings";

type Tab = BriefTab;
/** A tab's name: the measures file is "Measures" here (the panel's own name is Performance on the right). */
const tabName = (t: Tab, names: Parameters<typeof fileLabel>[1]): string => (t === "building" ? "Building" : t === "mix" ? "Programme" : t === "measures" ? "Measures" : fileLabel(t, names));

/** The Building tab's own wiring (IN88): the version changed but not used yet, its count ("3/5"), the search and the
 *  grid in 3D. */
export type BuildingTabWiring = { changed: { version: string; from: string } | null; count: string; onFind: () => void; onSearch?: () => void; onGrid: () => void; layer?: Layer | null; onLayer?: (l: Layer | null) => void; facts?: { hasSubdivision: boolean; nextVersion: string | null } };

export function DesignBrief({ b, building, shown, buildings, onChangeBuilding, touched, drawn, metBy, tab, onTab, bt }: { b: BriefCtl; building: Building; shown: Shown | null; buildings: BuildingVersion[]; onChangeBuilding: () => void; touched: Set<string>; drawn?: Readonly<Record<string, readonly number[]>> | null; metBy?: MetBy | null; tab: Tab; onTab: (t: Tab) => void; bt: BuildingTabWiring }) {
  const S = useSettings();
  // Building and Programme shape the floor, the four files of the brief judge it (IN88: two rows)
  const tabs: Tab[] = ["building", "mix", ...FILES];
  const count = (t: Tab): string | null => {
    if (t === "building") return bt.count;
    if (t === "mix") return String(building.prepared.mix.totalUnits);
    const c = b.view?.files?.[t]?.counts;
    return c ? String(c.ticked) : null;
  };
  const go = (t: Tab) => {
    onTab(t);
    if (t !== "mix" && t !== "building") b.setTab(t);
  };
  return (
    <div className="sn-brief">
      <div className="sn-btabs" role="tablist" aria-label="The Design Brief">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`${tab === t ? "on" : ""}${t === "building" ? " bld" : ""}`} data-tab={t} onClick={() => go(t)}>
            {tabName(t, S.names)}
            {count(t) !== null && <i>{count(t)}</i>}
          </button>
        ))}
      </div>
      {b.running && (
        <div className="bp-busy">
          <span className="bp-pulse" /> The studio agent is answering; your own edits wait until it has.
        </div>
      )}
      {tab === "building" ? (
        <BuildingTab s={building} shown={shown} buildings={buildings} changed={bt.changed} onFind={bt.onFind} onSearch={bt.onSearch} onGrid={bt.onGrid} onChangeBuilding={onChangeBuilding} layer={bt.layer} onLayer={bt.onLayer} facts={bt.facts} />
      ) : tab === "mix" ? (
        <div className="sn-bmix">
          <MixTab s={building} shown={shown} buildings={buildings} onChangeBuilding={onChangeBuilding} drawn={drawn ?? null} />
        </div>
      ) : tab === "criteria" ? (
        <CriteriaRows b={b} touched={touched} metBy={metBy ?? null} />
      ) : (
        // IN121 (H355): no band over the file; where the project differs from the standard, the sheet says so in one
        // plain sentence with "Use the standard" (ui/BriefPanel.tsx `StandardBar`)
        <BriefSheet b={b} files={[tab]} touched={touched} />
      )}
    </div>
  );
}

/** Per criterion id how many of the interiors in use meet it, of those it applies to (the page's check, when the
 *  server sends it), and the number of interiors counted. */
export type MetBy = { counted: number; lines: Record<string, { met: number; of: number }> };
