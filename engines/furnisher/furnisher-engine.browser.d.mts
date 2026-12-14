type Pt = [number, number];
type Shape = { furnitureName: string; bbox: Pt[]; smallBbox: Pt[] };
/** Rules for one call; a missing part keeps the engine's own. weights: per pipeline section, one weight per step. */
export type FurnishRules = { library?: unknown; pipeline?: Record<string, string[][]>; fallbacks?: unknown; weights?: Record<string, number[]> };
export type PlacementViolation = { code: "outside-room" | "free-area-outside-room" | "overlaps-piece" | "free-area-blocked" | "blocks-free-area" | "blocks-door" | "off-wall" | "fitted"; other?: number; door?: number };
export function furnish(req: unknown, rules?: FurnishRules): unknown;
export function defaults(): unknown;
export function checkPlacement(input: { room: { name: string; polygon: Pt[] }; doors?: Pt[]; piece: Shape; others?: Shape[] }): { ok: boolean; violations: PlacementViolation[] };
export function levelWeights(roomName: string, stepCount: number): number[];
