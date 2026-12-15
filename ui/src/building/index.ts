// @spatialtimber/ui/building: setting up a building (outline, cores, columns, floors) the same way in the Apartment Mix
// and the Structure Check (H22, 2026-12-13). A separate entry, so the engine (engines/apartment-mix) and its reference
// inputs reach only the apps that use it.
export { GRID, snap, CORE_NAME, CORE_TITLE, coreSize, PRESETS, buildingOf, L_PRESET, shapesOfDoc, bboxOf, outlineArea, outlineSize, placeCores, placeEditorCores, placeColumns, contourOf, replace, setCoreType, removeCore, coreMoved, handId, blockedWhy, coreWhy, coreToward, coreMovedTo, coreRotated, coreEntry, rotateCore, isL, APARTMENT_CLEAR, FLOOR_GAP, fl, boxOf, floorDy, stackBounds } from "./model";
export type { CorePlaceOptions, CoreFacade } from "./model";
export type { Building, BuildingDoc, BuildingLimits, CoreSettings, CoreTypeId, Facing, Preset, Shape, SupportPoint } from "./model";
export { useBuildingSetup, BuildingGhosts } from "./setup";
export type { BuildingPart, BuildingSetup } from "./setup";
export { BuildingPresets, BuildingSections } from "./panel";
