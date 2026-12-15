// The building editor's cores: placed on an L at the knee and along the legs, kept inside the outline, turned by 90°.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Pt } from "../src/planGeom";
import { APARTMENT_CLEAR, L_PRESET, bboxOf, coreMovedTo, coreToward, coreWhy, placeCores, replace, rotateCore, coreEntry, buildingOf, PRESETS, placeEditorCores } from "../src/building/model";
import { coreRotated } from "../src/building/cores";
import type { EditOutline } from "../src/outlineEdit";

// an L: a 30 x 12.5 m bar with a 12.5 m wide wing 25 m up; the knee at (12.5, 12.5)
const L: Pt[] = [[0, 0], [30, 0], [30, 12.5], [12.5, 12.5], [12.5, 37.5], [0, 37.5]];
const settings = { count: 2, type: "stair-wrap" as const, width: 5, depth: 6.25 };
const box = (s: { points: { x: number; y: number }[] }) => bboxOf(s.points);

test("an L gets its first core at the knee, against an inner facade, the second on the other leg", () => {
  const r = placeCores(L, settings);
  assert.ok("cores" in r);
  assert.equal(r.cores.length, 2);
  const [a] = r.cores.map(box);
  const touchesKnee = (q: ReturnType<typeof box>) => (Math.abs(q.x - 12.5) < 1e-6 || Math.abs(q.x + q.w - 12.5) < 1e-6) && (Math.abs(q.y - 12.5) < 1e-6 || Math.abs(q.y + q.h - 12.5) < 1e-6);
  assert.ok(touchesKnee(a), `first core at the knee: ${JSON.stringify(a)}`);
  r.cores.forEach((s, j) => assert.equal(coreWhy(L, r.cores, j, s.points), null));
});

test("an L with three and four cores keeps them all inside and apart", () => {
  for (const count of [1, 3, 4]) {
    const r = placeCores(L, { ...settings, count, type: "twin-lift", width: 5.625, depth: 3.125 });
    assert.ok("cores" in r, `count ${count}`);
    assert.equal(r.cores.length, count);
    r.cores.forEach((s, j) => assert.equal(coreWhy(L, r.cores, j, s.points), null, `count ${count} core ${j + 1}`));
  }
});

test("a rectangle is placed as before, against the longest facade", () => {
  const rect: Pt[] = [[0, 0], [25, 0], [25, 12.5], [0, 12.5]];
  const r = placeCores(rect, settings);
  assert.ok("cores" in r);
  for (const s of r.cores) { const q = box(s); assert.equal(q.y + q.h, 12.5); }
});

test("coreWhy refuses a core outside the outline or on another core", () => {
  const r = placeCores(L, settings);
  assert.ok("cores" in r);
  const out = [{ x: 20, y: 20 }, { x: 25, y: 20 }, { x: 25, y: 26.25 }, { x: 20, y: 26.25 }];   // in the L's missing corner
  assert.match(coreWhy(L, r.cores, 0, out) ?? "", /leave the outline/);
  assert.match(coreWhy(L, r.cores, 0, r.cores[1].points) ?? "", /overlap Core 2/);
});

test("rotateCore turns a core by 90° and keeps it inside; the entry follows the facade", () => {
  const outline: EditOutline = { points: L, kinds: L.map(() => "facade" as const), entrance: null };
  const b = replace(buildingOf(PRESETS[0]), { outline, core: settings });
  const before = box(b.cores[1]);
  const turned = rotateCore(b, 1);
  assert.ok("building" in turned);
  const after = box(turned.building.cores[1]);
  assert.equal(after.w, before.h); assert.equal(after.h, before.w);
  assert.equal(coreWhy(L, turned.building.cores, 1, turned.building.cores[1].points), null);
  assert.ok(["top", "bottom", "left", "right"].includes(coreEntry(turned.building.cores[1], L)));
});

test("rotateCore refuses with a reason where there is no room", () => {
  const thin: Pt[] = [[0, 0], [20, 0], [20, 5], [0, 5]];
  const outline: EditOutline = { points: thin, kinds: thin.map(() => "facade" as const), entrance: null };
  const b = replace(buildingOf(PRESETS[0]), { outline, core: { count: 1, type: "twin-lift", width: 5.625, depth: 3.125 } });
  const turned = rotateCore(b, 0);
  assert.ok("why" in turned);
  assert.match(turned.why, /leave the outline/);
});

test("coreToward stops at another core instead of jumping over it", () => {
  const r = placeCores(L, settings);
  assert.ok("cores" in r);
  // core 2 lies against the long inner facade; drag core 1 (at the knee) 30 m to the right along the bar
  const b2 = bboxOf(r.cores[1].points), b1 = bboxOf(r.cores[0].points);
  const down = b2.y - b1.y;   // to core 2's height
  const at = coreToward(L, r.cores, 0, [0, 0], [30, down]);
  const moved = r.cores[0].points.map((p) => ({ x: p.x + at[0], y: p.y + at[1] }));
  assert.equal(coreWhy(L, r.cores, 0, moved), null);
  assert.ok(bboxOf(moved).x + bboxOf(moved).w <= b2.x + 1e-6 || bboxOf(moved).y >= b2.y + b2.h - 1e-6 || bboxOf(moved).y + bboxOf(moved).h <= b2.y + 1e-6, "did not pass through core 2");
});

test("with the studio's options an L keeps its knee core at the corner and the clearance for the others", () => {
  const big: Pt[] = [[0, 0], [52.5, 0], [52.5, 12.5], [12.5, 12.5], [12.5, 40], [0, 40]];
  const keep = [1, 2, 3].map((i) => ({ id: `k${i}`, kind: "core" as const, name: `Core ${i}`, points: [] as { x: number; y: number }[] }));
  const r = placeCores(big, settings, { keep, clearance: APARTMENT_CLEAR, size: { width: 5, depth: 6.25 }, leaveOut: true });
  assert.ok("cores" in r);
  assert.equal(r.cores.length, 3);
  assert.equal(r.facade?.why, "inner");
  assert.deepEqual(r.cores.map((c) => c.id), ["k1", "k2", "k3"]);
  const k = box(r.cores[0]);
  assert.ok((Math.abs(k.x - 12.5) < 1e-6 || Math.abs(k.x + k.w - 12.5) < 1e-6) && (Math.abs(k.y - 12.5) < 1e-6 || Math.abs(k.y + k.h - 12.5) < 1e-6), "the knee core at the inner corner");
  for (const c of r.cores.slice(1)) {
    const q = box(c);
    // one apartment from the inner corner along its leg
    const along = Math.abs(q.y + q.h - 12.5) < 1e-6 || Math.abs(q.y - 12.5) < 1e-6 ? q.x - 12.5 : q.y - 12.5;
    assert.ok(along >= APARTMENT_CLEAR - 1e-6, `${c.name} clear of the corner: ${along}`);
  }
  r.cores.forEach((s, j) => assert.equal(coreWhy(big, r.cores, j, s.points), null));
});

test("coreMovedTo moves a core's centre to a point as far as the outline allows", () => {
  const r = placeCores(L, settings);
  assert.ok("cores" in r);
  const pts = coreMovedTo(L, r.cores, 1, { x: 100, y: 3 });
  const q = bboxOf(pts);
  assert.equal(q.x + q.w, 30);
  assert.equal(coreWhy(L, r.cores, 1, pts), null);
});

test("a core on a facade turned by 90° stays on that facade, its middle where it was along it", () => {
  const bar: Pt[] = [[0, 0], [25, 0], [25, 12.5], [0, 12.5]];
  const core = { id: "c1", name: "Core 1", points: [{ x: 10, y: 6.25 }, { x: 15, y: 6.25 }, { x: 15, y: 12.5 }, { x: 10, y: 12.5 }] };   // 5 × 6.25 on the upper facade
  const t = coreRotated(bar, [core], 0);
  assert.ok("points" in t);
  const q = bboxOf(t.points);
  assert.equal(q.w, 6.25); assert.equal(q.h, 5);
  assert.equal(q.y + q.h, 12.5, "still on the upper facade");
  assert.ok(Math.abs(q.x + q.w / 2 - 12.5) <= 0.3125 + 1e-9, `middle kept along the facade: ${q.x + q.w / 2}`);
  // a loose core turns about its centre
  const loose = { id: "c2", name: "Core 2", points: [{ x: 10, y: 3.125 }, { x: 15, y: 3.125 }, { x: 15, y: 6.25 }, { x: 10, y: 6.25 }] };
  const u = coreRotated(bar, [loose], 0);
  assert.ok("points" in u);
  const r = bboxOf(u.points);
  assert.ok(Math.abs(r.x + r.w / 2 - 12.5) <= 0.3125 + 1e-9 && Math.abs(r.y + r.h / 2 - 4.6875) <= 0.3125 + 1e-9);
});

test("L_PRESET: an L within the structure model's envelope, two cores by the L rule, columns, the type's size kept", () => {
  const b = buildingOf(L_PRESET);
  const box = bboxOf(b.outline.points.map(([x, y]) => ({ x, y })));
  assert.ok(Math.min(box.w, box.h) <= 19.375 && Math.max(box.w, box.h) <= 59.375);
  assert.equal(b.cores.length, 2);
  assert.ok(b.columns.length > 0);
  assert.deepEqual([b.core.width, b.core.depth], [5, 6.25]);
  b.cores.forEach((s, j) => assert.equal(coreWhy(b.outline.points, b.cores, j, s.points), null));
  // placing again gives the same cores
  const again = replace(b, {});
  assert.deepEqual(again.cores.map((c) => c.points), b.cores.map((c) => c.points));
});

test("an L places a core on the other leg when the leg in turn has no room (the studio's case: legs 40 and 30, 13.75 deep)", () => {
  const big: Pt[] = [[0, 0], [40, 0], [40, 13.75], [13.75, 13.75], [13.75, 30], [0, 30]];
  for (const count of [3, 4, 5]) {
    const keep = Array.from({ length: count }, (_, i) => ({ id: `k${i}`, kind: "core" as const, name: `Core ${i + 1}`, points: [] as { x: number; y: number }[] }));
    const r = placeCores(big, settings, { keep, clearance: APARTMENT_CLEAR, size: { width: 5, depth: 6.25 }, leaveOut: true });
    assert.ok("cores" in r);
    // the knee core and two on the long leg (26.25 m with an apartment at each end and between); the knee leg has no room for more
    assert.equal(r.cores.length, 3, `count ${count}`);
    assert.equal(r.dropped, count - 3);
    r.cores.forEach((s, j) => assert.equal(coreWhy(big, r.cores, j, s.points), null));
  }
  // without the clearance all five find room
  const r5 = placeCores(big, { ...settings, count: 5 });
  assert.ok("cores" in r5 && r5.cores.length === 5);
});

test("a corner core turned twice comes back where it stood", () => {
  const bar: Pt[] = [[0, 0], [40, 0], [40, 13.75], [0, 13.75]];
  const core = { id: "c", name: "Core 1", points: [{ x: 0, y: 7.5 }, { x: 5, y: 7.5 }, { x: 5, y: 13.75 }, { x: 0, y: 13.75 }] };
  const once = coreRotated(bar, [core], 0);
  assert.ok("points" in once);
  const twice = coreRotated(bar, [{ ...core, points: once.points }], 0);
  assert.ok("points" in twice);
  assert.deepEqual(bboxOf(twice.points), bboxOf(core.points));
});

test("the editor places cores by the one shared rule: an apartment clear of the ends and between, the rest left out", () => {
  const bar: Pt[] = [[0, 0], [25, 0], [25, 12.5], [0, 12.5]];
  const outline: EditOutline = { points: bar, kinds: bar.map(() => "facade" as const), entrance: null };
  const b = replace(buildingOf(PRESETS[0]), { outline, core: { count: 3, type: "stair-wrap", width: 5, depth: 6.25 } });
  assert.equal(b.cores.length, 2);
  assert.equal(b.dropped, 1);
  for (const c of b.cores) { const q = bboxOf(c.points); assert.ok(q.x >= APARTMENT_CLEAR - 1e-9 && 25 - (q.x + q.w) >= APARTMENT_CLEAR - 1e-9, `clear of the ends: ${JSON.stringify(q)}`); assert.ok(q.y === 0 || q.y + q.h === 12.5, "on a long facade"); }
  // on the facade the cores stood on (the preset's), not moved across
  const was = bboxOf(buildingOf(PRESETS[0]).cores[0].points), now = bboxOf(b.cores[0].points);
  assert.equal(now.y === 0, was.y === 0);
  const two = replace(b, { core: { ...b.core, count: 2 } });
  assert.equal(two.dropped, undefined);
  // too short for even one: the reason
  const stub: Pt[] = [[0, 0], [12.5, 0], [12.5, 12.5], [0, 12.5]];
  const s = replace(b, { outline: { points: stub, kinds: stub.map(() => "facade" as const), entrance: null }, core: { ...b.core, count: 1 } });
  assert.equal(s.cores.length, 0);
  assert.match(s.why ?? "", /apartment at each end/);
  // the shared rule's options give the same cores
  const r = placeEditorCores(bar, { count: 2, type: "stair-wrap", width: 5, depth: 6.25 }, b.cores);
  assert.ok("cores" in r);
  assert.deepEqual(r.cores.map((c) => c.points), two.cores.map((c) => c.points));
});

test("new cores take ids and names not in use (a preset's cores core-2 and core-3)", () => {
  const b = buildingOf(PRESETS[1]);
  const standing = b.cores.map((c, i) => ({ ...c, id: `core-${i + 2}`, name: `Core ${i + 2}` }));
  for (const count of [3, 4]) {
    const r = placeEditorCores(b.outline.points, { ...b.core, count }, standing);
    assert.ok("cores" in r);
    const ids = r.cores.map((c) => c.id), names = r.cores.map((c) => c.name);
    assert.equal(new Set(ids).size, ids.length, `ids unique: ${ids}`);
    assert.equal(new Set(names).size, names.length, `names unique: ${names}`);
  }
});
