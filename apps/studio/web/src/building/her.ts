// The one door to the Apartment Mix's app, apartment-mix-app (studio/vendor/apartment-mix-app, the one copy, AP7).
// Every module of the studio imports her code through this file, so an update of the copy shows up in one place.
export { boundingBox, floorStackOffset, pointInPolygon, polygonArea, polygonCentroid, rectanglePoints } from "../../../../../engines/apartment-mix/apartment-mix-app/src/geometry";
export { balanceShares, rebalanceShares, removeTypeBalanced, solveMix } from "../../../../../engines/apartment-mix/apartment-mix-app/src/mix";
export type { MixResult } from "../../../../../engines/apartment-mix/apartment-mix-app/src/mix";
export { coreShadowAreaPerFloor } from "../../../../../engines/apartment-mix/apartment-mix-app/src/placement";
export { buildCombinations } from "../../../../../engines/apartment-mix/apartment-mix-app/src/combinations";
export type { Combination } from "../../../../../engines/apartment-mix/apartment-mix-app/src/combinations";
export { assembleLayout, buildRankedCatalog, restoreCatalog } from "../../../../../engines/apartment-mix/apartment-mix-app/src/catalog";
export type { Catalog, CatalogInputs, GenerateProgress, GenerateReport } from "../../../../../engines/apartment-mix/apartment-mix-app/src/catalog";
export type { GenerateMessage, GenerateRequest } from "../../../../../engines/apartment-mix/apartment-mix-app/src/generate.worker";
export { buildExport, exportCore } from "../../../../../engines/apartment-mix/apartment-mix-app/src/exportLayouts";
export type { ExportDoc, ExportedCore, ExportedUnit } from "../../../../../engines/apartment-mix/apartment-mix-app/src/exportLayouts";
export { CORE_TYPES, coreFrame, corePlan, resizeCoreToType, toWorld } from "../../../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
export type { CoreType, CoreTypeId } from "../../../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
export { lCorner, wingsOf } from "../../../../../engines/apartment-mix/apartment-mix-app/src/lshape";
export { buildingIndexOf, clampSelection } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
export type { Selection, VariantSpace } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
export { SUPPORT_MAX_SPACING, facadeEdges, generateSupportPoints, overSpacedSupportIds, projectToFacade, syncCoreAnchors } from "../../../../../engines/apartment-mix/apartment-mix-app/src/supports";
export type { ApartmentType, Draft, DrawMode, Point2D, Program, Shape, ShapeKind, SupportPoint, ToolId } from "../../../../../engines/apartment-mix/apartment-mix-app/src/types";
export { DEFAULT_PROGRAM, DEFAULT_TYPES, GRID_STEP, TYPE_PALETTE } from "../../../../../engines/apartment-mix/apartment-mix-app/src/types";
export { effectiveWallFactor } from "../../../../../engines/apartment-mix/apartment-mix-app/src/walls";
export { corridorAllowancePerFloor } from "../../../../../engines/apartment-mix/apartment-mix-app/src/middleCorridor";
export type { FloorLayout, PlacedUnit } from "../../../../../engines/apartment-mix/apartment-mix-app/src/layout";
// what the plan needs to show her candidates while she places (building/floorPreview.ts): the parts her
// buildRankedCatalog deals its candidates with
export { createCatalog } from "../../../../../engines/apartment-mix/apartment-mix-app/src/catalog";
export type { ComboUnit } from "../../../../../engines/apartment-mix/apartment-mix-app/src/combinations";
export { MIN_UNIT_SPAN } from "../../../../../engines/apartment-mix/apartment-mix-app/src/layout";
export { wingDepth } from "../../../../../engines/apartment-mix/apartment-mix-app/src/lshape";
export { CANDIDATES, ENGINES, buildVariantSpace, floorSpec } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
export type { Engine, Grouping } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
export { wallFactorFor } from "../../../../../engines/apartment-mix/apartment-mix-app/src/walls";
