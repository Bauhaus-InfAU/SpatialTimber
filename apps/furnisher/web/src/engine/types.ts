// The Furnisher's request and answer (furnisher-for-rhino/engine-cli/src/core.ts at 8b81e91), the fields the page reads.
export type Pt = [number, number];
export interface ReqRoom { name: string; polygon: Pt[]; windows?: Pt[]; area?: number; subtype?: string }
export interface Request { rooms: ReqRoom[]; doors: Pt[]; aptType?: number }
export interface Step {
  furnitureName: string; optionCount: number; selectedIndex: number;
  geometry: { closed: boolean; points: Pt[] }[]; bbox: Pt[]; smallBbox: Pt[]; replaces?: string; selectedVariant?: number; selectedPosition?: number;
}
export interface DoorOut { rect: Pt[]; width: number; hingeAtIndex: 0 | 1 }
export interface Fallback { id: string; label: string; penaltyPoints: number; scoreBeforePenalty: number; pieces: { furnitureName: string; replaces: string }[] }
export interface StepScore { furnitureName: string; preferredCount: number; fallbackCount: number; usedFallback: boolean; nodeScore: number; levelWeight: number }
export interface RoomOut { name: string; score: number | null; stepScores?: StepScore[]; steps: Step[]; doors: DoorOut[]; warnings: string[]; fallback?: Fallback; error?: string }
export interface Answer { aptType: number; rooms: RoomOut[]; error?: string }

// The engine's rules (furnisher-engine/src/library/types.ts at 8b81e91: a fallback rule may carry its own penaltyPoints): the furniture library, the placement order per
// room section (each step a list of alternatives) and the fallback rules.
export interface BboxDef { points: Pt[] }
export interface Variant { linePlacement: { points: Pt[] }; bboxBig: BboxDef; bboxSmall: BboxDef; geometry: { closed: boolean; points: Pt[] }[] }
export interface LibEntry { id: string; apartmentType: number; category: string; furnitureName: string; pieces: { variants: Variant[] }[] }
export interface FallbackRule { id: string; room: string; aptTypes: number[]; replace: Record<string, string | { name: string; aptType: number }>; label: string; penaltyPoints?: number }
/** What one request runs with: the rules panel's rules and its weights per pipeline section (engine furnish(request, rules)). */
export type RunRules = Partial<Rules> & { weights?: Record<string, number[]> };
export interface Rules { library: { furniture: LibEntry[]; [k: string]: unknown }; pipeline: Record<string, string[][]>; fallbacks: { penaltyPoints: number; rules: FallbackRule[]; [k: string]: unknown } }
