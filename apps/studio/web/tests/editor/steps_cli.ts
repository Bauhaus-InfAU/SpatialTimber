// The editor's steps run for the fixture writer (tests/integration/studio_fakes/editor_fixture.py): reads
// {cases: [{id, brief, plan, zones, script}]} on stdin, turns each item of a script into a concrete step on the state
// it meets (the n-th movable wall moved to its limit, a split and a part of it moved, a room divided by a new wall from
// a wall point, the largest room first, a door added and moved, a room retyped, the entrance moved, a piece taken over
// and moved, a wall removed, a room deleted, a door's hinge and opening side turned, AP30), applies it, and writes {cases: [{id, steps: [{step, changed, refused, notes, plan}]}]} on stdout. The
// writer asks the server's `edits.malformed` about every plan, which `planProblems` must equal (tests/editor/plan.test.ts).
// Run from apps/studio/web/: node --import tsx tests/editor/steps_cli.ts < in.json > out.json
import { cellsOf, doorGroups, freeChar, moveEntrance, stretchSides } from "../../src/studio/editor/cells";
import type { EditBrief, EditPlan } from "../../src/studio/editor/cells";
import { addDoor, groupDetails, isEntranceFrom, moveDoor } from "../../src/studio/editor/doors";
import type { FPiece } from "../../src/studio/editor/furniture";
import type { XY } from "../../src/studio/editor/grid";
import { segmentsOfState, splitPoints } from "../../src/studio/editor/move";
import { apply, startState } from "../../src/studio/editor/ops";
import type { Ctx, EditorState, Step } from "../../src/studio/editor/ops";
import { cutLine, cutWhere, wallPointsOf } from "../../src/studio/editor/cut";
import { aptMap } from "../../src/studio/editor/grid";
import { roomsOf } from "../../src/studio/editor/rooms";
import { aptLimits, refOf } from "../../src/studio/editor/segments";
import type { Segment } from "../../src/studio/editor/segments";

type Item = { op: string; pick?: number | "split" | "entrance"; k?: "max" | "min"; type?: string };
type Case = { id: string; brief: EditBrief; plan: EditPlan; zones?: string[]; script: Item[] };

const G = 0.625;
const mid = (s: Segment): XY => (s.axis === "v" ? [s.line + 0.02, (s.from + s.to) / 2 + 0.01] : [(s.from + s.to) / 2 + 0.01, s.line + 0.02]);
const rot = <T>(xs: T[], k: number): T[] => (xs.length ? [...xs.slice(k % xs.length), ...xs.slice(0, k % xs.length)] : []);

function largestRoom(plan: EditPlan): string {
  const cells = cellsOf(plan);
  const order = roomsOf(plan);
  return [...order].sort((a, b) => (cells.get(b)?.length ?? 0) - (cells.get(a)?.length ?? 0) || order.indexOf(a) - order.indexOf(b))[0];
}

function resolve(state: EditorState, it: Item, ctx: Ctx, lastSplit: XY | null): Step | null {
  const plan = state.plan;
  const segs = segmentsOfState(state).filter((s) => s.movable);
  const pick = typeof it.pick === "number" ? it.pick : 0;
  switch (it.op) {
    case "move": {
      const cand = it.pick === "split" ? segs.filter((s) => lastSplit && ((s.axis === "v" && s.line === lastSplit[0] && (s.from === lastSplit[1] || s.to === lastSplit[1])) || (s.axis === "h" && s.line === lastSplit[1] && (s.from === lastSplit[0] || s.to === lastSplit[0])))) : rot(segs, pick);
      for (const s of cand) {
        const lim = aptLimits(plan, s, G);
        const want = it.k === "min" ? [-lim.minus.k, lim.plus.k] : [lim.plus.k, -lim.minus.k];
        const k = want.find((v) => v !== 0);
        if (k) return { op: "move", wall: refOf(s), k };
      }
      return null;
    }
    case "split": {
      const s = rot(segs.filter((x) => splitPoints(plan, x).length), pick)[0];
      return s ? { op: "split", wall: refOf(s), at: (s.from + s.to) / 2 } : null;
    }
    case "remove_wall": {
      const s = rot(segs, pick)[0];
      return s ? { op: "remove_wall", wall: refOf(s) } : null;
    }
    case "delete_room": {
      const rooms = roomsOf(plan);
      return rooms.length > 1 ? { op: "delete_room", room: rot(rooms, pick)[0] } : null;
    }
    case "retype": {
      for (const r of rot(roomsOf(plan), pick)) if (plan.legend[r] !== it.type) return { op: "retype", room: r, type: it.type! };
      return null;
    }
    case "cut": {
      // a new wall from a wall point that divides a room, the largest room first (AP28)
      const type = it.type ?? "WC";
      const room = freeChar(plan, type);
      const big = largestRoom(plan);
      const m = aptMap(plan);
      const cand = wallPointsOf(state).flatMap((w) => w.dirs.map((d) => ({ w, d, line: cutLine(m, w.at, d)! })));
      cand.sort((a, b) => +(b.line.room === big) - +(a.line.room === big));
      for (const c of cand) if (!("why" in cutWhere(state, c.w.at, c.line.end))) return { op: "cut", from: c.w.at, to: c.line.end, type, room };
      return null;
    }
    case "door_add": {
      for (const s of rot(segs.filter((x) => x.kind === "room" && x.to - x.from >= 2), pick)) if (addDoor(plan, mid(s)).changed) return { op: "door_add", at: mid(s) };
      return null;
    }
    case "door_move": {
      const groups = doorGroups(plan).filter((g) => !isEntranceFrom(g.from));
      const g = rot(groups, pick)[0];
      if (!g) return null;
      for (const s of segs.filter((x) => x.kind === "room" && x.to - x.from >= g.sides.length)) {
        const to: XY = s.axis === "v" ? [s.line, (s.from + s.to) / 2] : [(s.from + s.to) / 2, s.line];
        if (moveDoor(plan, g.sides[0], to).changed) return { op: "door_move", door: [g.sides[0][0], g.sides[0][1]], to };
      }
      return null;
    }
    case "door_hinge":
    case "door_opens": {
      // the door's direction (AP30): the pick-th door (or the entrance) turned to its other hinge or side
      const groups = doorGroups(plan).filter((g) => (it.pick === "entrance") === isEntranceFrom(g.from));
      const g = rot(groups, typeof it.pick === "number" ? it.pick : 0)[0];
      if (!g) return null;
      const det = groupDetails(plan, g);
      const door: XY = [g.sides[0][0], g.sides[0][1]];
      return it.op === "door_hinge" ? { op: "door_hinge", door, hinge: det.hinge === "high" ? "low" : "high" } : { op: "door_opens", door, opens: det.opens === "from" ? "room" : "from" };
    }
    case "entrance": {
      const cur = plan.doors.filter((d) => isEntranceFrom(d.from)).map((d) => d.at);
      const c: XY = cur.length ? [cur.reduce((a, d) => a + d[0], 0) / cur.length, cur.reduce((a, d) => a + d[1], 0) / cur.length] : [0, 0];
      const sides = (ctx.brief.entrance_wall ?? []).flatMap((st) => stretchSides(st));
      sides.sort((a, b) => Math.hypot(b[0] - c[0], b[1] - c[1]) - Math.hypot(a[0] - c[0], a[1] - c[1]));
      for (const at of sides) if (moveEntrance(plan, ctx.brief, at).changed) return { op: "entrance", at: [at[0], at[1]] };
      return null;
    }
    case "piece_move": {
      const big = largestRoom(plan);
      const [x, y] = (cellsOf(plan).get(big) ?? [])[0] ?? [0, 0];
      const x0 = +(x * G + 0.1).toFixed(3);
      const y0 = +(y * G + 0.1).toFixed(3);
      const piece: FPiece = { name: "Table", lines: [{ closed: true, points: [[x0, y0], [x0 + 0.4, y0], [x0 + 0.4, y0 + 0.4], [x0, y0 + 0.4]].map((q) => q.map((v) => +v.toFixed(3)) as XY) }] };
      return { op: "piece_move", room: big, index: 0, by: [0.05, 0.05], take: [piece] };
    }
  }
  return null;
}

function runCase(c: Case) {
  const ctx: Ctx = { brief: c.brief, zones: c.zones ?? [] };
  let state = startState(c.plan);
  let lastSplit: XY | null = null;
  const steps: { step: Step | null; item: Item; changed: boolean; refused: string | null; notes: string[]; plan: EditPlan | null }[] = [];
  for (const it of c.script) {
    const step = resolve(state, it, ctx, lastSplit);
    if (!step) {
      steps.push({ step: null, item: it, changed: false, refused: "no such place in this plan", notes: [], plan: null });
      continue;
    }
    const r = apply(state, step, ctx);
    if (step.op === "split" && r.changed) lastSplit = r.state.splits[r.state.splits.length - 1];
    state = r.state;
    steps.push({ step, item: it, changed: r.changed, refused: r.refused, notes: r.notes, plan: r.changed ? r.state.plan : null });
  }
  return { id: c.id, steps };
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  const input = JSON.parse(raw) as { cases: Case[] };
  process.stdout.write(JSON.stringify({ cases: input.cases.map(runCase) }));
});
