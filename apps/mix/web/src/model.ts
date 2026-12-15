// The Mix's own part of the model: the target mix (types, shares, programme) and how a building becomes the engine's
// input. The building itself (outline, cores, columns, presets, automatic placement, the edits) is the shared building
// setup in ui (`@spatialtimber/ui/building`, lifted from this file into ui), re-exported
// here so the page and the tests keep one import. From the model-only entry `@spatialtimber/ui/building/model`:
// the full entry also brings the setup components, which node cannot load in the engine test (an .svg in ui).
import { contourOf } from "@spatialtimber/ui/building/model";
import type { Building } from "@spatialtimber/ui/building/model";
import type { BuildingInputs } from "../../server/engine";
import { DEFAULT_TYPES } from "../../../../engines/apartment-mix/apartment-mix-app/src/types";
import type { ApartmentType, Program } from "../../../../engines/apartment-mix/apartment-mix-app/src/types";

export { GRID, snap, CORE_NAME, CORE_TITLE, coreSize, PRESETS, buildingOf, bboxOf, outlineArea, outlineSize, placeCores, placeColumns, contourOf, replace, setCoreType, removeCore, blockedWhy } from "@spatialtimber/ui/building/model";
export type { Building, CoreSettings, CoreTypeId, Facing, Preset, Shape, SupportPoint } from "@spatialtimber/ui/building/model";
export type { ApartmentType, Program };

export const START_SHARES = [30, 30, 10, 20, 10];
export const START_PROGRAM: Program = { floors: 3, apartmentsPerCore: 4, corridorWidth: 1.5 };
export const startTypes = (): ApartmentType[] => DEFAULT_TYPES.map((t, i) => ({ ...t, share: START_SHARES[i] }));

/** What the engine gets. */
export function inputsOf(b: Building, types: ApartmentType[], program: Program, sameFloors = false): BuildingInputs {
  return { shapes: [contourOf(b.outline.points), ...b.cores], supportPoints: b.columns, types, program, diversifyFloors: false, sameFloors };
}
