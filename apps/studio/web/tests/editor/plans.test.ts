// The editor's model on the fixture plans (fixtures/editor/plans.json, written by
// tests/integration/studio_fakes/editor_fixture.py from T2-core briefs with the server's `edits.malformed` answers):
// `planProblems` equals `malformed` on every plan (as given, after each of the editor's steps, broken on purpose); the
// fixture's steps replayed give its plans; every wall piece lies in exactly one segment and segments end only at
// junctions; every movable segment moved by each k up to its limit (since N1 the outline) keeps the plan whole (no
// problems, `#` unchanged, no room in more parts, every room it cuts off one piece, within the old stop its doors on
// it), and one step beyond the limit is refused with its reason. Since N2 (H118) `planProblems` is P0's `malformed`: it
// also equals the answers of P0's shared cases (fixtures/plan2/cases.json, written by tests/unit/plan2_fixture.py from
// src/stc/plan2.py), plans with room lines and free-standing walls and plans broken on purpose among them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditBrief, EditPlan } from "../../src/studio/editor/cells";
import { aptMap, partsAll } from "../../src/studio/editor/grid";
import { doorsOnSegment, moveRange, moveWall } from "../../src/studio/editor/move";
import { apply, startState } from "../../src/studio/editor/ops";
import type { Step } from "../../src/studio/editor/ops";
import { planProblems } from "../../src/studio/editor/plan";
import { aptLimits, aptSegments, junctionsOf, piecesOf } from "../../src/studio/editor/segments";
import { hashes } from "./helpers";

type StepRow = { step: Step | null; changed: boolean; refused: string | null; notes: string[]; plan: EditPlan | null; malformed: string[] | null };
type Case = { id: string; apartment: string; brief: EditBrief; plan: EditPlan; malformed: string[]; steps: StepRow[]; broken?: { name: string; plan: unknown; malformed: string[] }[] };
const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "editor", "plans.json"), "utf8")) as { zones: string[]; cases: Case[] };
const ZONES = fx.zones;
const plansOf = (c: Case): EditPlan[] => [c.plan, ...c.steps.filter((s) => s.plan).map((s) => s.plan!)];

test("the fixture: nine plans on T2-core outlines, the dense one 12 rows of at least 19 cells with eight rooms", () => {
  assert.equal(fx.cases.length, 9);
  const dense = fx.cases.find((c) => c.id.endsWith(" dense"))!;
  assert.equal(dense.plan.grid.length, 12);
  assert.ok(dense.plan.grid[0].length >= 19);
  assert.equal(Object.keys(dense.plan.legend).length, 8);
  assert.deepEqual(ZONES, ["Loggia"]);
});

test("planProblems equals the server's malformed on every plan: as given, after each step, broken on purpose", () => {
  let n = 0;
  for (const c of fx.cases) {
    const b = c.brief;
    assert.deepEqual(planProblems(b, c.plan, ZONES), c.malformed, c.id);
    n++;
    for (const s of c.steps)
      if (s.plan) {
        assert.deepEqual(planProblems(b, s.plan, ZONES), s.malformed, `${c.id}: ${JSON.stringify(s.step)}`);
        n++;
      }
    for (const k of c.broken ?? []) {
      assert.deepEqual(planProblems(b, k.plan, ZONES), k.malformed, `${c.id}: ${k.name}`);
      n++;
    }
  }
  assert.ok(n > 150, `${n} plans compared`);
});

test("planProblems equals P0's malformed on every plan of the shared cases: format 1 and 2, and broken on purpose", () => {
  const p0 = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "plan2", "cases.json"), "utf8")) as { zones: string[]; plans: { id: string; rows: string[]; plan: unknown; answer: { malformed: string[] } }[] };
  for (const c of p0.plans) assert.deepEqual(planProblems({ rows: c.rows }, c.plan, p0.zones), c.answer.malformed, c.id);
  assert.ok(p0.plans.length >= 33 && p0.plans.filter((c) => c.answer.malformed.length).length >= 20, `${p0.plans.length} plans`);
});

test("the fixture's steps replayed from each plan give its plans (the fixture is current with the page's code)", () => {
  for (const c of fx.cases) {
    const ctx = { brief: c.brief, zones: ZONES };
    let state = startState(c.plan);
    for (const s of c.steps) {
      if (!s.step) continue;
      const r = apply(state, s.step, ctx);
      assert.equal(r.changed, s.changed, `${c.id}: ${JSON.stringify(s.step)}`);
      assert.deepEqual(r.notes, s.notes);
      if (s.plan) assert.deepEqual(r.state.plan, s.plan);
      state = r.state;
    }
  }
});

test("on every fixture plan every wall piece lies in exactly one segment, and segments end only at junctions", () => {
  for (const c of fx.cases)
    for (const p of plansOf(c)) {
      const m = aptMap(p);
      const segs = aptSegments(p);
      const covered = new Map<string, number>();
      for (const s of segs) for (let a = s.from; a < s.to; a++) covered.set(`${s.axis}${s.line}:${a}`, (covered.get(`${s.axis}${s.line}:${a}`) ?? 0) + 1);
      const pieces = piecesOf(m);
      for (const q of pieces) assert.equal(covered.get(`${q.axis}${q.line}:${q.at}`), 1, `${c.id}: piece ${q.axis}${q.line}:${q.at}`);
      assert.equal([...covered.values()].reduce((a, b) => a + b, 0), pieces.length, "no segment covers a side without a piece");
      for (const s of segs) for (let a = s.from; a < s.to; a++) {
        const q = pieces.find((x) => x.axis === s.axis && x.line === s.line && x.at === a)!;
        assert.deepEqual([q.low, q.high], [s.low, s.high], "one pair of regions along a segment");
      }
      const j = new Set(junctionsOf(m).map((q) => q.join(",")));
      for (const s of segs) {
        const ends = s.axis === "v" ? [[s.line, s.from], [s.line, s.to]] : [[s.from, s.line], [s.to, s.line]];
        for (const e of ends) assert.ok(j.has(e.join(",")), `${c.id}: ${s.id} ends at ${e} which is no junction`);
      }
    }
});

test("every movable segment moved by each k up to its new limit (the outline, N1) keeps the plan whole and every room one piece; one step beyond is refused with its reason", () => {
  // N1 (EDITOR2.md 3.1, 3.2, AP44): the old stop (`aptLimits`, the squeezed room one step wide or about to fall into
  // parts) is a pause now; past it the wall lands on the next wall, swallows the strip and moves on, a room cut in two
  // becomes two rooms and a room swallowed whole is gone; only the outline stops a move. This test replaces the one
  // that refused the step past the old stop.
  let moves = 0;
  let past = 0;
  let made = 0;
  let gone = 0;
  for (const c of fx.cases) {
    const ctx = { brief: c.brief, zones: ZONES };
    for (const p of plansOf(c)) {
      const before = partsAll(aptMap(p));
      const state = startState(p);
      for (const s of aptSegments(p).filter((x) => x.movable)) {
        const old = aptLimits(p, s);
        const on = doorsOnSegment(p, s).map((i) => p.doors[i]);
        for (const dir of [1, -1] as const) {
          const range = moveRange(state, [s], s.axis, dir, ctx);
          const kOld = dir > 0 ? old.plus.k : old.minus.k;
          const where0 = `${c.id}: ${s.id} ${dir > 0 ? "+" : "-"}`;
          assert.ok(range.hard > kOld, `${where0}: the new limit ${range.hard} lies past the old stop ${kOld}`);
          assert.equal(range.outcomes.length, range.hard, where0);
          assert.ok(range.detents.includes(kOld), `${where0}: the old stop ${kOld} is a pause (detents ${range.detents})`);
          for (const e of range.events) assert.ok(e.k >= 1 && e.k <= range.hard && e.what.length > 0, `${where0}: event ${JSON.stringify(e)}`);
          for (let n = 1; n <= range.hard; n++) {
            const k = dir * n;
            const r = range.outcomes[n - 1];
            const where = `${c.id}: ${s.id} by ${k}`;
            moves++;
            if (n > kOld) past++;
            made += r.made?.length ?? 0;
            gone += r.gone?.length ?? 0;
            assert.ok(r.changed, where);
            assert.deepEqual(planProblems(c.brief, r.state.plan, ZONES), [], where);
            assert.deepEqual(hashes(r.state.plan), hashes(p), `${where}: # unchanged`);
            const after = partsAll(aptMap(r.state.plan));
            const fresh = new Set((r.made ?? []).map((x) => x.room));
            for (const [room, q] of after) {
              if (fresh.has(room)) assert.equal(q, 1, `${where}: the new room ${room} is one piece`);
              else assert.ok(before.has(room) && q <= before.get(room)!, `${where}: ${room} in ${q} parts, was ${before.get(room)}`);
            }
            if (n <= kOld)
              for (const d of on) {
                const at = s.axis === "v" ? [d.at[0] + k, d.at[1]] : [d.at[0], d.at[1] + k];
                assert.ok(r.state.plan.doors.some((e) => e.room === d.room && e.from === d.from && e.at[0] === at[0] && e.at[1] === at[1]), `${where}: its door moved with it`);
              }
          }
          // the step the history keeps (`apply`, which drops a moved door's hand-set direction, AP60) gives the same plan
          // as the drag's preview
          for (const n of new Set([kOld + 1, range.hard])) assert.deepEqual(apply(state, { op: "move", wall: s, k: dir * n }, ctx).state.plan, range.outcomes[n - 1].state.plan, `${where0}${n}`);
          const over = moveWall(state, s, dir * (range.hard + 1), ctx);
          assert.equal(over.changed, false, `${where0}: beyond the outline`);
          assert.equal(over.refused, range.stop.words);
          assert.match(range.stop.words, /reaches the apartment's outline$/);
        }
      }
    }
  }
  // 13079 moves on the fixture of 2026-10-21: 6682 past the old stop, 1145 rooms cut off, 2921 rooms gone
  assert.ok(moves > 10000, `${moves} moves`);
  assert.ok(past > 5000 && made > 1000 && gone > 2000, `${past} moves past the old stop, ${made} rooms cut off, ${gone} rooms gone`);
});
