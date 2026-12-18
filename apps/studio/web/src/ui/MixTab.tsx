/** @jsxRuntime automatic */
// The Mix tab of the Design Brief (IN82 part 1, H306; option A of the proposal of round 3, R31; it replaces the sections
// 03 Access and 04 Storeys and apartment mix of ui/InputsRail.tsx, their numbers dropped): the storeys, apartments per
// core and corridor as three steppers on top; a capacity line (the roof times the storeys is the gross floor area, the
// area left for apartments, how many apartments the mix gives: `s.prepared`, the numbers the app computes anyway); a
// share bar whose borders are dragged (the unlocked shares follow, the sum stays 100 %, locked ones stay; no Balance
// button); one row per type with its range and target on one shared m2 axis (drag the ends and the tick; after Floor
// dots for the apartments drawn); a click on a row opens its exact numbers in one line below it. Every drag goes through
// a frame queue: the building changes, and the mix is computed, at most once per frame.
// D3 round 2 (the architect's go 2026-12-13): the editor is the package's (@spatialtimber/ui MixEditor, lifted from this tab in
// ui 5a4a521, its behaviour kept). The studio passes the engine's balancing through building/her.ts (never copied), the
// colours of its settings (`typeColour`), its own rule for a typed share (`s.setShare`: a locked share exactly, an
// unlocked one through the engine's rebalanceShares) and the building's changes; the frame queue is the package's
// (mixLogic `frameQueue`, the same as studio/mixTab.ts). The board's look (one control height, the quiet note, the
// sections' mono headings) is the studio's stylesheet styles/panels.css.
// 2026-12-15: storeys over the structure model's most are said in ui's caution colour, under the editor (its own
// warnings box is the clay warning), as the outline too large is (building/outlineCheck.ts).
import { MixEditor, useTexts } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF } from "../texts/brief";
import type { MixProgram } from "@spatialtimber/ui";
import { balanceShares, DEFAULT_TYPES, rebalanceShares } from "../building/her";
import type { ApartmentType } from "../building/her";
import { capacityOf } from "../studio/mixTab";
import { typeColour } from "../studio/settings";
import type { Building } from "./useBuilding";
import { useSettings } from "./useSettings";
import { MODEL, storeysOver } from "../building/outlineCheck";

/** The most storeys the structure model takes (2026-12-14: the storey stepper's top, before 40). */
export const MAX_STOREYS = MODEL.storeys;
/** The steppers' ranges: storeys 1 to MAX_STOREYS, apartments per core 1 to 12, corridor 0.5 to 4 m by 0.125 m. */
export const LIMITS = { floors: [1, MAX_STOREYS] as [number, number], perCore: [1, 12] as [number, number], corridor: [0.5, 4, 0.125] as [number, number, number] };

/** A project stored with more storeys than the stepper allows keeps them (never rewritten unasked): the stepper shows
 *  the stored number, its + is off and its - goes to MAX_STOREYS; this line says why. Null within the limit. */
export function storeysWarning(floors: number): string | null {
  return storeysOver(floors);
}

/** The per-type counts of the mix as the editor takes them: the apartments the mix gives and their size. */
export function countsOf(perType: readonly { type: { id: string }; count: number; adjustedSize: number }[]): Record<string, { count: number; size: number }> {
  const out: Record<string, { count: number; size: number }> = {};
  for (const r of perType) out[r.type.id] = { count: r.count, size: r.adjustedSize };
  return out;
}

/** The Programme section of the Design Brief (the panels proposal C, 2026-12-15): the three steppers as value rows, the
 *  capacity line, and the mix as one fold row whose summary is the shares (ui MixEditor `mixRow`). The version note
 *  stands over the brief (ui/DesignBrief.tsx), not in the editor. */
export function MixTab({ s, drawn, mixOpen, onMixOpen }: { s: Building; drawn?: Readonly<Record<string, readonly number[]>> | null; mixOpen?: boolean; onMixOpen?: (open: boolean) => void }) {
  const S = useSettings();
  const t = useTexts(BRIEF);
  const b = s.building;
  const { mix, footprintArea, contours } = s.prepared;
  const locked = s.locked;
  const cap = capacityOf(footprintArea, b.program.floors, mix.netArea, mix.totalUnits);
  const tooMany = storeysWarning(b.program.floors);
  return (
    <div className={`mx${locked ? " is-locked" : ""}`} data-units={`${mix.totalUnits} ${mix.totalUnits === 1 ? "apartment" : "apartments"}`}>
      <MixEditor<ApartmentType>
        types={b.types}
        onTypes={s.setTypes}
        onType={s.updateType}
        onShare={s.setShare}
        balance={balanceShares}
        rebalance={rebalanceShares}
        program={b.program as MixProgram}
        onProgram={(patch) => s.setProgram(patch)}
        limits={LIMITS}
        capacity={contours.length ? cap : null}
        capacityEmpty={t.capacityEmpty}
        counts={countsOf(mix.perType)}
        drawn={drawn ?? null}
        drawnWords={t.drawnInFloor}
        warnings={mix.warnings}
        colour={(t) => typeColour(S, t)}
        disabled={locked}
        mixRow
        mixTitle={t.mix}
        mixOpen={mixOpen}
        onMixOpen={onMixOpen}
        // no "Add type" (the project lead, 2026-12-15): the standard types are the mix; a stored project with more
        // keeps them and may still remove one
        onRemoveType={b.types.length > DEFAULT_TYPES.length ? s.removeType : undefined}
      />
      {tooMany && <p className="mx-caution" role="status">{tooMany}</p>}
    </div>
  );
}

/** The Programme section while it is folded: the storeys and the apartments the mix gives ("3 storeys · 13"). */
export function programmeSummary(floors: number, units: number): string {
  return textsIn(BRIEF).programmeSummary(floors, units);
}
