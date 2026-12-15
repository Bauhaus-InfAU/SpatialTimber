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
import { MixEditor } from "@spatialtimber/ui";
import type { MixProgram } from "@spatialtimber/ui";
import { balanceShares, DEFAULT_TYPES, rebalanceShares } from "../building/her";
import type { ApartmentType } from "../building/her";
import type { BuildingVersion } from "../studio/contract";
import { capacityOf } from "../studio/mixTab";
import { typeColour } from "../studio/settings";
import { versionNote } from "../studio/stages";
import type { Shown } from "../studio/stages";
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

export function MixTab({ s, shown, buildings, onChangeBuilding, drawn }: { s: Building; shown: Shown | null; buildings: BuildingVersion[]; onChangeBuilding: () => void; drawn?: Readonly<Record<string, readonly number[]>> | null }) {
  const S = useSettings();
  const b = s.building;
  const { mix, footprintArea, contours } = s.prepared;
  const locked = s.locked;
  const note = versionNote(shown, buildings);
  const cap = capacityOf(footprintArea, b.program.floors, mix.netArea, mix.totalUnits);
  const showNote = locked || shown?.edit === "new";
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
        capacityEmpty="Draw the outline in Building: the capacity follows from its roof."
        counts={countsOf(mix.perType)}
        drawn={drawn ?? null}
        drawnWords="the apartments drawn in Floor"
        diversify={b.diversifyFloors}
        onDiversify={s.setDiversify}
        warnings={mix.warnings}
        colour={(t) => typeColour(S, t)}
        disabled={locked}
        note={
          showNote ? (
            <>
              <span className="mx-note-t">
                <InfoIcon />
                <span>{note.text}</span>
              </span>
              {note.change && (
                <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onChangeBuilding} disabled={s.solving}>
                  Change the building
                </button>
              )}
            </>
          ) : undefined
        }
        // no "Add type" (the project lead, 2026-12-15): the standard types are the mix; a stored project with more
        // keeps them and may still remove one
        onRemoveType={b.types.length > DEFAULT_TYPES.length ? s.removeType : undefined}
      />
      {tooMany && <p className="mx-caution" role="status">{tooMany}</p>}
    </div>
  );
}

/** The quiet note's icon (the board's info circle). */
export function InfoIcon() {
  return (
    <svg className="mx-info" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 11v5.5 M12 7.6v.2" />
    </svg>
  );
}
