// The editor's steps inside an apartment (EDITOR.md section 2): each a pure function of the state ({plan, splits}),
// the brief and the step, giving the new state, the notes to show (a door dropped, the entrance moved), whether anything
// changed and, when refused, why. Every step carries what it depends on beyond the cells (a furniture `take`), so a
// history replayed from its start plan gives the same plan. Grid units are the apartment's grid; G = 0.625 m. Since N2
// the plan may hold room lines and free-standing walls (`walls.ts`); a `remove_wall` step with `rest: "free"` removes
// only the wall's own pieces and leaves the rest of the wall between the two rooms standing free (EDITOR2.md 7.8), the
// page writing it only once the studio saves such plans (`plan.ts` LISTS_SAVED); without it the rooms join as in N1.
// Since N3 (EDITOR2.md 4.1, 4.2, `chain.ts`): a wall chain (`chain`, through grid points, walls or with Shift room
// lines) and a wall's end moved along its line (`wall_end`); a free-standing wall moves with `move` like any wall.
// Since N4 (EDITOR2.md 3.4, 3.6, 4.5; AP41, `rooms.ts`): the sides of a wall or a stretch of one set to a room line or
// a wall again (`sides`), and a door whose width is a run of sides (`door_span`: on a marked stretch, or a door's end
// dragged). Since N5 (EDITOR2.md 4.4, `roommove.ts`): whole rooms moved by their names (`room_move`, the legs of one
// drag or one arrow), the others flowing into the place they leave, a room that would be cut in two pushed along.
import { charAt, moveEntrance, roomNames, sideCells } from "./cells";
import type { EditBrief, EditPlan } from "./cells";
import { addDoor, detailDoorWords, doorWords, doorsOnSpan, groupAt, isEntranceFrom, keepHand, moveDoor, removeDoor, setDoorAuto, setDoorDetail } from "./doors";
import type { DoorChange, Hinge, Opens } from "./doors";
import { pieceStep } from "./furniture";
import type { PieceStep } from "./furniture";
import type { XY } from "./grid";
import { moveWall, moveWalls, resolveWall, segmentsOfState, splitWall, unchanged } from "./move";
import { cutRoom, cutWhere } from "./cut";
import { chainWords, drawChain, moveEnd } from "./chain";
import type { ChainKind } from "./chain";
import { deleteRoom, doorStretch, removeWall, retypeRoom, setSides } from "./rooms";
import { roomMove, roomMoveWords } from "./roommove";
import { metres, roomWords } from "./segments";
import type { SegRef, Stop } from "./segments";

/** The editor's state inside an apartment: the plan in the cell form of protocol 4 and the splits the architect made. */
export type EditorState = { plan: EditPlan; splits: XY[] };
/** What a step needs besides the state: the apartment's brief (`edits.brief_view`) and the ticked zone types. */
export type Ctx = { brief: EditBrief; zones?: readonly string[] };
/** A room a wall move made: the part of room `from` cut off by the move, now room `room` of `cells` cells (N1). */
export type Made = { room: string; from: string; cells: number };
/** The state after a step, the notes to show, whether anything changed, why it was refused (null: it was not); for a
 *  move, where it stopped, the rooms it cut off (`made`) and the rooms it swallowed (`gone`); the doors it dropped (to
 *  draw them crossed out during a drag). */
export type Outcome = { state: EditorState; notes: string[]; changed: boolean; refused: string | null; stop?: Stop | null; dropped?: DoorChange[]; made?: Made[]; gone?: string[] };

type Stamp = { t?: string; words?: string };
export type Step = (
  | { op: "move"; wall: SegRef; k: number }
  | { op: "moves"; walls: SegRef[]; kv: number; kh: number }
  | { op: "split"; wall: SegRef; at: number }
  | { op: "remove_wall"; wall: SegRef; rest?: "free" }
  | { op: "delete_room"; room: string }
  | { op: "cut"; from: XY; to: XY; type: string; room: string }
  | { op: "chain"; points: XY[]; kind: ChainKind }
  | { op: "wall_end"; wall: SegRef; end: "from" | "to"; to: number }
  | { op: "sides"; wall: SegRef; state: "wall" | "open" }
  | { op: "door_span"; wall: SegRef }
  | { op: "room_move"; rooms: string[]; legs: XY[] }
  | { op: "retype"; room: string; type: string }
  | { op: "door_add"; at: XY }
  | { op: "door_move"; door: XY; to: XY }
  | { op: "door_remove"; door: XY }
  | { op: "door_hinge"; door: XY; hinge: Hinge }
  | { op: "door_opens"; door: XY; opens: Opens }
  | { op: "door_auto"; door: XY }
  | { op: "entrance"; at: XY }
  | PieceStep
) &
  Stamp;

export const startState = (plan: EditPlan): EditorState => ({ plan, splits: [] });

const fromDoor = (state: EditorState, r: { plan: EditPlan; changed: boolean; refused: string | null; note: string | null }): Outcome =>
  r.changed ? { state: { plan: r.plan, splits: state.splits }, notes: r.note ? [r.note] : [], changed: true, refused: null } : unchanged(state, r.refused);

/** One step applied to the state; a door's direction set by hand kept only where the door stayed (AP60,
 *  `keepHandInPlace`): a door the step moved, slid, carried or resized is automatic again. */
export function apply(state: EditorState, step: Step, ctx: Ctx): Outcome {
  return keepHand(state.plan, applyStep(state, step, ctx));
}

function applyStep(state: EditorState, step: Step, ctx: Ctx): Outcome {
  switch (step.op) {
    case "move":
      return moveWall(state, step.wall, step.k, ctx);
    case "moves":
      return moveWalls(state, step.walls, step.kv, step.kh, ctx);
    case "split":
      return splitWall(state, step.wall, step.at);
    case "remove_wall":
      return removeWall(state, step.wall, ctx, step.rest === "free");
    case "delete_room":
      return deleteRoom(state, step.room, ctx);
    case "cut":
      return cutRoom(state, step.from, step.to, step.type, step.room, ctx);
    case "chain":
      return drawChain(state, step.points, step.kind, ctx);
    case "wall_end":
      return moveEnd(state, step, ctx);
    case "sides":
      return setSides(state, step.wall, step.state, ctx);
    case "door_span":
      return doorStretch(state, step.wall, ctx);
    case "room_move":
      return roomMove(state, step.rooms, step.legs, ctx);
    case "retype":
      return retypeRoom(state, step.room, step.type, ctx);
    case "door_add":
      return fromDoor(state, addDoor(state.plan, step.at));
    case "door_move":
      return fromDoor(state, moveDoor(state.plan, step.door, step.to));
    case "door_remove":
      return fromDoor(state, removeDoor(state.plan, step.door));
    case "door_hinge":
      return fromDoor(state, setDoorDetail(state.plan, step.door, "hinge", step.hinge));
    case "door_opens":
      return fromDoor(state, setDoorDetail(state.plan, step.door, "opens", step.opens));
    case "door_auto":
      return fromDoor(state, setDoorAuto(state.plan, step.door));
    case "entrance": {
      // the entrance moved along its wall: automatic again (AP60, `keepHandInPlace` in `apply`)
      const r = moveEntrance(state.plan, ctx.brief, step.at);
      if (!r.changed) return unchanged(state, r.note);
      return { state: { plan: r.plan, splits: state.splits }, notes: [], changed: true, refused: null };
    }
    case "piece_move":
    case "piece_turn":
    case "piece_flip":
    case "piece_remove":
    case "furniture_back":
      return pieceStep(state, step, ctx);
    default:
      // a kind of step the editor no longer makes (the rectangle's `new_room`, dropped by AP29): a draft holding one
      // resumes as its plan without its steps (`history.resume`)
      return unchanged(state, `a step of the kind ${String((step as { op?: unknown }).op)} is no longer made`);
  }
}

const lower = (s: string) => s.toLowerCase();
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A step in a few words, for the edit card and the job sheet ("the wall between the hall and the bathroom moved 1 step
 *  (0.625 m)"). */
export function stepWords(before: EditorState, step: Step, after: Outcome, ctx: Ctx): string {
  const plan = before.plan;
  const words = roomWords(plan);
  const G = ctx.brief.grid_m || 0.625;
  const between = (w: SegRef) => {
    const r = findWall(before, w);
    if (r && r.seg.kind === "free") return `${r.stretch ? "a piece of " : ""}a free-standing wall in ${words(r.seg.low)}`;
    return r ? `${r.stretch ? "a piece of " : ""}the wall between ${words(r.seg.low)} and ${words(r.seg.high)}` : "a wall";
  };
  switch (step.op) {
    case "move":
      return `${between(step.wall)} moved ${plural(Math.abs(step.k), "step")} (${metres(Math.abs(step.k) * G)})`;
    case "moves": {
      const ks = [...new Set(step.walls.map((w) => Math.abs(w.axis === "v" ? step.kv : step.kh)))].filter((k) => k);
      const by = ks.length === 1 ? ` ${plural(ks[0], "step")} (${metres(ks[0] * G)})` : "";
      return step.walls.length === 1 ? `${between(step.walls[0])} moved${by}` : `${step.walls.length} walls moved together${by}`;
    }
    case "split":
      return `${between(step.wall)} split`;
    case "remove_wall":
      return `${between(step.wall)} removed`;
    case "delete_room":
      return `${words(step.room)} removed`;
    case "cut": {
      const n = after.state.plan.grid.join("").split(step.room).length - 1;
      return `${cutRoomWords(before, step)} divided by a new wall: a new ${lower(step.type)} of ${plural(n, "cell")}`;
    }
    case "chain":
      return chainWords(before, step, after, G);
    case "wall_end": {
      const was = findWall(before, step.wall);
      const len = was ? was.seg.to - was.seg.from : 0;
      const at = was ? (step.end === "from" ? was.seg.from : was.seg.to) : step.to;
      const longer = step.end === "from" ? step.to < at : step.to > at;
      const by = Math.abs(step.to - at);
      const whose = was ? between(step.wall) : "a wall";
      return longer ? `${whose} lengthened by ${metres(by * G)}` : by >= len ? `${whose} removed from its end` : `${whose} shortened by ${metres(by * G)}`;
    }
    case "sides": {
      const len = metres((step.wall.to - step.wall.from) * G);
      if (step.state === "open") return `${between(step.wall)} opened (${len})`;
      const r = findWall(before, step.wall);
      return r ? `a wall again ${r.stretch ? "on a piece " : ""}between ${words(r.seg.low)} and ${words(r.seg.high)} (${len})` : `a wall again (${len})`;
    }
    case "door_span": {
      const w = metres((step.wall.to - step.wall.from) * G);
      const was = doorsOnSpan(plan, { axis: step.wall.axis, line: step.wall.line, from: step.wall.from, to: step.wall.to });
      if (was.length === 1) return `${doorWords(plan, was[0])} made ${w} wide`;
      const c = sideCells(step.wall.axis === "v" ? [step.wall.line, step.wall.from + 0.5] : [step.wall.from + 0.5, step.wall.line]);
      return c ? `a door of ${w} between ${words(charAt(plan, ...c[0]))} and ${words(charAt(plan, ...c[1]))}` : `a door of ${w}`;
    }
    case "room_move":
      return roomMoveWords(before, step, after, G);
    case "retype":
      return `${words(step.room)} made a ${lower(step.type)}`;
    case "door_add": {
      const d = after.state.plan.doors[after.state.plan.doors.length - 1];
      return d ? `a door between ${roomWords(after.state.plan)(d.from)} and ${roomWords(after.state.plan)(d.room)}` : "a door";
    }
    case "door_move": {
      const g = groupAt(plan, step.door);
      return g ? `${doorWords(plan, g)} moved` : "a door moved";
    }
    case "door_remove": {
      const g = groupAt(plan, step.door);
      return g ? `${doorWords(plan, g)} removed` : "a door removed";
    }
    case "door_hinge": {
      const g = groupAt(plan, step.door);
      return `${g ? detailDoorWords(plan, g) : "a door"} hinged at its other end`;
    }
    case "door_opens": {
      const g = groupAt(plan, step.door);
      if (g && isEntranceFrom(g.from)) return step.opens === "from" ? "the entrance opens out of the apartment" : "the entrance opens into the apartment";
      const into = g ? roomWords(plan)(step.opens === "from" ? g.from : g.room) : null;
      return g && into ? `${doorWords(plan, g)} opens into ${into}` : "a door opens the other way";
    }
    case "door_auto": {
      const g = groupAt(plan, step.door);
      return `${g ? detailDoorWords(plan, g) : "a door"} back to its automatic direction`;
    }
    case "entrance":
      return "the entrance moved";
    case "piece_move":
    case "piece_turn":
    case "piece_flip":
    case "piece_remove": {
      const verb = { piece_move: "moved", piece_turn: "turned", piece_flip: "flipped", piece_remove: "removed" }[step.op];
      return `a piece of furniture in ${words(step.room)} ${verb}`;
    }
    case "furniture_back":
      return `the furniture of ${words(step.room)} back to the program's`;
  }
}

const findWall = (state: EditorState, w: SegRef) => resolveWall(segmentsOfState(state), w);

/** The room a cut divides, in words ("the bedroom"), or "a room". */
function cutRoomWords(state: EditorState, step: { from: XY; to: XY }): string {
  const w = cutWhere(state, step.from, step.to);
  return "why" in w ? "a room" : roomWords(state.plan)(w.room);
}

/** The names of the rooms as the canvas labels them ("Bedroom 2"), for the chips. */
export const namesOf = (plan: EditPlan) => roomNames(plan);
