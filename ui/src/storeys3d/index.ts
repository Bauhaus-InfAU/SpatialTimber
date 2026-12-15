// @spatialtimber/ui/storeys3d: a building's storeys in 3D with their loads. A separate export so only apps that use it
// compile three. An app that uses it must list three 0.183.2, @react-three/fiber 9.5.0 and @react-three/drei 10.7.7 (the
// studio's versions) in its own package.json; ui declares no peer dependency for them (orchestrator, 2026-12-13).
export { Storeys3D, tagText } from "./Storeys3D";
export type { Storeys3DProps, Suggestion3D, Hover3D } from "./Storeys3D";
export { LOOKS_3D, STOREYS_3D, SUPPORT_3D, HATCH_TILE, buildLevel, buildCore, levelY, wallBox, previewBox3D } from "./model";
export type { Core3D, CoreLevel3D, Look3D, LookName, Level3D, Tris } from "./model";
