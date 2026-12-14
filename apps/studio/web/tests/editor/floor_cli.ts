// The floor model's steps run for the fixture writer (tests/integration/test_studio_editor_floor.py): reads
// {source, cases: [{id, steps}]} on stdin (the floors with her units, the apartments, the designs that fit, and the architect's
// steps outside), and writes on stdout every floor's segments with their limits on the start state, and per case each
// step's outcome, the compiled ops, the apartments' cells after the steps and the carry of a walls save. The writer runs
// the ops through the server's `subedit.apply` and the carry through `subedit.carried_plan` and `edits.malformed`.
// Run from apps/studio/web/: node --import tsx tests/editor/floor_cli.ts < in.json > out.json
import { aptCells, carryOf, floorLimits, floorSegments, replayFloor, startFloor } from "../../src/studio/editor/floor";
import type { FloorSource, FloorState, FloorStep } from "../../src/studio/editor/floor";
import type { Limit } from "../../src/studio/editor/segments";

type Case = { id: string; steps: FloorStep[] };

const lim = (l: Limit) => ({ k: l.k, why: l.stop.why, region: l.stop.region.replace("\u0001", "/"), row: l.stop.row, words: l.stop.words });

function segments(state: FloorState) {
  const out: Record<string, unknown[]> = {};
  for (const fm of state.floors) {
    out[String(fm.floor)] = floorSegments(state, fm.floor).map((s) => {
      const l = s.movable ? floorLimits(state, fm.floor, s) : null;
      return { wall: { axis: s.axis, line: s.line, from: s.from, to: s.to }, low: s.low, high: s.high, kind: s.kind, movable: s.movable, plus: l ? lim(l.plus) : null, minus: l ? lim(l.minus) : null };
    });
  }
  return out;
}

function cellsOf(state: FloorState) {
  const out: Record<string, [number, number][]> = {};
  for (const fm of state.floors)
    for (const apt of Object.keys(state.apts).filter((a) => state.apts[a].floor === fm.floor).sort())
      out[apt] = aptCells(fm.rooms, apt).sort((a, b) => a[0] - b[0] || a[1] - b[1]) as [number, number][];
  return out;
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  const input = JSON.parse(raw) as { source: FloorSource; cases: Case[] };
  const start = startFloor(input.source);
  const cases = input.cases.map((c) => {
    const outcomes = [];
    let state = start;
    for (let i = 0; i < c.steps.length; i++) {
      const r = replayFloor(state, [c.steps[i]]);
      outcomes.push({ refused: r.refused[0]?.why ?? null, notes: r.notes, op: r.ops[0] ?? null });
      state = r.state;
    }
    const all = replayFloor(start, c.steps);
    const carried = carryOf(start, all.state);
    return { id: c.id, outcomes, ops: all.ops, cells: cellsOf(all.state), carry: carried.carry, not_carried: carried.notCarried };
  });
  const plans = Object.fromEntries(Object.entries(start.plans).map(([a, p]) => [a, p.off]));
  process.stdout.write(JSON.stringify({ segments: segments(start), cells: cellsOf(start), plans, cases }));
});
