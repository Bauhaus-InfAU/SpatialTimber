// Pieces placed by hand (furniture can be moved freely, and a piece placed by hand keeps its
// score as long as it breaks no rule). A move is kept against the engine's own placement: when the engine places the piece
// elsewhere (the room changed), the move no longer applies. The rules are the engine's own (checkPlacement, browser build
// from 0f0601a): inside the room, its free area clear, no overlap with other pieces or their free areas, doors clear,
// against a wall unless free standing; fitted kitchens do not move.
import type { Pt, RoomOut, Step } from "./engine/types";
import { centroid, pieceName } from "./model";

/** A move: the engine's footprint centre when it was made (`base`), the shift and the quarter turns about that centre. */
export interface Move { base: Pt; d: Pt; rot: number }
export type Moves = Record<string, Move>;
export const pieceKey = (room: string, step: number, name: string) => `${room}|${step}|${name}`;

const centreOf = (s: Step): Pt => centroid(s.smallBbox);
const turn = (p: Pt, c: Pt, q: number): Pt => { let x = p[0] - c[0], y = p[1] - c[1]; for (let i = 0; i < ((q % 4) + 4) % 4; i++) [x, y] = [-y, x]; return [c[0] + x, c[1] + y]; };
const tf = (m: Move) => (p: Pt): Pt => { const t = turn(p, m.base, m.rot); return [t[0] + m.d[0], t[1] + m.d[1]]; };

/** The move for this step, if it still belongs to the engine's placement. */
export function moveOf(moves: Moves | undefined, room: string, i: number, s: Step): Move | null {
  const m = moves?.[pieceKey(room, i, s.furnitureName)];
  if (!m || !s.smallBbox?.length) return null;
  const c = centreOf(s);
  return Math.hypot(c[0] - m.base[0], c[1] - m.base[1]) < 0.01 ? m : null;
}
/** The step as drawn: moved and turned when placed by hand. */
export function placed(s: Step, m: Move | null): Step {
  if (!m) return s;
  const f = tf(m);
  return { ...s, bbox: s.bbox.map(f), smallBbox: s.smallBbox.map(f), geometry: s.geometry.map((g) => ({ ...g, points: g.points.map(f) })) };
}
/** The room's placed steps (selectedIndex ≥ 0) with their index in the engine's answer, moves applied. */
export function stepsOf(out: RoomOut | undefined, room: string, moves: Moves | undefined) {
  return (out?.steps ?? []).map((s, i) => ({ s, i })).filter((x) => x.s.selectedIndex >= 0 && x.s.smallBbox?.length)
    .map(({ s, i }) => { const m = moveOf(moves, room, i, s); return { i, step: placed(s, m), moved: !!m, engine: s }; });
}
export const isFitted = (name: string) => /^Kitchen/.test(name);
export const startMove = (s: Step): Move => ({ base: centreOf(s), d: [0, 0], rot: 0 });

export type Violation = { code: string; other?: number; door?: number };
/** A rule a hand placed piece breaks, in words. `others` names the other pieces by their index in the check. */
export function violationText(v: Violation, others: string[]): string {
  const o = v.other != null && others[v.other] ? `the ${pieceName(others[v.other]).toLowerCase()}` : "another piece";
  switch (v.code) {
    case "outside-room": return "it is not inside the room";
    case "free-area-outside-room": return "its free area leaves the room";
    case "overlaps-piece": return `it overlaps ${o}`;
    case "free-area-blocked": return `its free area is blocked by ${o}`;
    case "blocks-free-area": return `it stands in the free area of ${o}`;
    case "blocks-door": return "it blocks a door";
    case "off-wall": return "it is not against a wall";
    case "fitted": return "a fitted kitchen stays where the engine puts it";
    default: return v.code;
  }
}
