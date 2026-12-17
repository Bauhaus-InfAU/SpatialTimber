// The Mix tab of the Design Brief (IN82 part 1, H306; src/studio/mixTab.ts): a dragged border of the share bar (the
// unlocked shares follow, the sum stays 100 %, locked ones stay), the border a press takes, the shared m2 axis, a
// dragged end or target, the capacity line, and the queue that changes the building at most once per animation frame.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ApartmentType } from "../src/building/her";
import { axisOf, borderPlaces, capacityOf, dragBorder, frameQueue, grouped, pickBorder, rangeTo } from "../src/studio/mixTab";

const T = (name: string, share: number, locked = false, min = 30, target = 40, max = 50): ApartmentType => ({ id: name, name, color: "#000", share, locked, minArea: min, targetArea: target, maxArea: max });
const MIX = () => [T("1r", 20), T("2r", 30), T("3r", 20), T("4r", 20), T("5r", 10)];
const shares = (ts: ApartmentType[]) => ts.map((t) => t.share);
const sum = (ts: ApartmentType[]) => Math.round(ts.reduce((a, t) => a + t.share, 0) * 10) / 10;

test("the borders lie at the running sums of the shares", () => {
  assert.deepEqual(borderPlaces(MIX()), [20, 50, 70, 90]);
});

test("a border dragged right: the type left of it grows, the one right of it gives way, the others stay; the sum stays 100 %", () => {
  const out = dragBorder(MIX(), 0, 28);
  assert.deepEqual(shares(out), [28, 22, 20, 20, 10]);
  assert.equal(sum(out), 100);
});

test("a border dragged further than the next type holds: that type goes to 0 and the next one gives the rest (pushed)", () => {
  const out = dragBorder(MIX(), 0, 70);
  assert.deepEqual(shares(out), [70, 0, 0, 20, 10]);
  assert.equal(sum(out), 100);
  assert.deepEqual(shares(dragBorder(out, 0, 20)), [20, 50, 0, 20, 10], "from the new state the freed share goes to the nearest type");
  assert.deepEqual(shares(dragBorder(MIX(), 0, 20)), shares(MIX()), "back at the start: as it was");
});

test("a border dragged left: the type right of it grows, the types left of it give way from the nearest", () => {
  assert.deepEqual(shares(dragBorder(MIX(), 1, 35)), [20, 15, 35, 20, 10]);
  assert.deepEqual(shares(dragBorder(MIX(), 1, 5)), [5, 0, 65, 20, 10]);
  assert.deepEqual(shares(dragBorder(MIX(), 1, -40)), [0, 0, 70, 20, 10], "never below 0: the border stops at the bar's end");
});

test("locked shares stay: the nearest unlocked type on each side changes, a locked type beside the border moves with it", () => {
  const m = MIX();
  m[1].locked = true; // 2r locked at 30
  const out = dragBorder(m, 1, 60); // border after 2r: the left side gains through 1r
  assert.deepEqual(shares(out), [30, 30, 10, 20, 10]);
  assert.equal(sum(out), 100);
  const out2 = dragBorder(m, 0, 40); // border between 1r and the locked 2r: the right side gives way past it
  assert.deepEqual(shares(out2), [40, 30, 0, 20, 10]);
  const out3 = dragBorder(m, 0, 70); // more than the unlocked types right of it hold beyond 2r
  assert.deepEqual(shares(out3), [70, 30, 0, 0, 0]);
  assert.equal(sum(out3), 100);
  const allLeftLocked = MIX().map((t, i) => ({ ...t, locked: i <= 1 }));
  assert.deepEqual(shares(dragBorder(allLeftLocked, 1, 80)), shares(allLeftLocked), "no unlocked type on one side: the border stays");
});

test("the border moves in whole percent and keeps a share's tenth; the unchanged types keep their object", () => {
  const m = [T("a", 33.3), T("b", 33.3), T("c", 33.4)];
  const out = dragBorder(m, 0, 40.2);
  assert.deepEqual(shares(out), [40.3, 26.3, 33.4]);
  assert.equal(sum(out), 100);
  assert.equal(out[2], m[2]);
});

test("the border a press takes: the nearest within reach; on one place the first move decides", () => {
  assert.equal(pickBorder([20, 50, 70, 90], 49, 3, 0), 1);
  assert.equal(pickBorder([20, 50, 70, 90], 35, 3, 0), null);
  // 2r and 3r at 0 %: three borders at 70
  const places = borderPlaces([T("1r", 70), T("2r", 0), T("3r", 0), T("4r", 20), T("5r", 10)]);
  assert.deepEqual(places, [70, 70, 70, 90]);
  assert.equal(pickBorder(places, 70, 3, -1), 0, "to the left: the first, so 2r opens");
  assert.equal(pickBorder(places, 70, 3, +1), 2, "to the right: the last, so 3r opens");
});

test("the shared axis: from below the smallest minimum to above the largest maximum in steps of 20 m2", () => {
  const a = axisOf([T("1r", 20, false, 27, 33, 40), T("5r", 10, false, 100, 100, 115)]);
  assert.equal(a.lo, 20);
  assert.equal(a.hi, 120);
  assert.deepEqual(a.ticks, [20, 40, 60, 80, 100, 120]);
  assert.equal(a.at(70), 0.5);
  assert.equal(a.at(500), 1);
  assert.equal(a.of(0.25), 45);
});

test("an end or the target dragged: whole m2, the minimum at most the target, the maximum at least the target, the target inside", () => {
  const t = T("2r", 30, false, 40, 52, 60);
  assert.deepEqual(rangeTo(t, "minArea", 44.6), { minArea: 45 });
  assert.deepEqual(rangeTo(t, "minArea", 58), { minArea: 52 });
  assert.deepEqual(rangeTo(t, "minArea", -3), { minArea: 1 });
  assert.deepEqual(rangeTo(t, "maxArea", 48), { maxArea: 52 });
  assert.deepEqual(rangeTo(t, "targetArea", 70), { targetArea: 60 });
  assert.deepEqual(rangeTo(t, "targetArea", 30), { targetArea: 40 });
});

test("the capacity line's numbers: the roof times the storeys is the gross area", () => {
  const c = capacityOf(364, 3, 834.2, 13);
  assert.equal(c.gross, 1092);
  assert.equal(grouped(c.gross), "1,092");
  assert.equal(grouped(834.2), "834");
  assert.equal(grouped(1234567), "1,234,567");
});

test("a drag changes the building at most once per animation frame, with the newest position; letting go applies it at once", () => {
  const frames: (() => void)[] = [];
  const q = frameQueue((cb) => frames.push(cb));
  let applied: number[] = [];
  for (let i = 1; i <= 12; i++) q.push(() => applied.push(i)); // 12 pointer moves within one frame
  assert.equal(frames.length, 1, "one frame asked for");
  assert.deepEqual(applied, [], "nothing before the frame");
  frames.shift()!();
  assert.deepEqual(applied, [12], "one change, the newest");
  q.push(() => applied.push(13));
  q.push(() => applied.push(14));
  q.flush();
  assert.deepEqual(applied, [12, 14], "let go: the newest at once");
  frames.shift()?.();
  assert.deepEqual(applied, [12, 14], "the frame asked before brings nothing twice");
  applied = [];
  q.push(() => applied.push(1));
  q.drop();
  frames.forEach((f) => f());
  assert.deepEqual(applied, [], "dropped: forgotten");
});

// The storey stepper (2026-12-14): 1 to 5, the most the structure model takes (before 1 to 40). A project stored with
// more keeps its number (never rewritten unasked): the stepper shows it, + is off, - goes to 5, and a line says why.
test("the storey stepper takes 1 to 5; a stored project with more keeps its number and is told why", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { MixStepper } = await import("@spatialtimber/ui");
  const { LIMITS, MAX_STOREYS, storeysWarning } = await import("../src/ui/MixTab");
  assert.equal(MAX_STOREYS, 5);
  assert.deepEqual(LIMITS.floors, [1, 5]);
  const stepper = (value: number) => {
    const set: number[] = [];
    // called inside a render: the stepper reads the page's language (a hook) since ui speaks two languages
    let el!: ReturnType<typeof MixStepper>;
    const html = renderToStaticMarkup(createElement(() => (el = MixStepper({ name: "Storeys", value, set: (v) => set.push(v), min: LIMITS.floors[0], max: LIMITS.floors[1] }))));
    const buttons = (el.props.children[1].props.children as { props: { onClick: () => void } }[]).filter((c) => c?.props?.onClick);
    return { html, less: buttons[0].props.onClick, more: buttons[1].props.onClick, set };
  };
  const at5 = stepper(5);
  assert.match(at5.html, /aria-label="more: Storeys" disabled=""/, "+ is off at 5");
  assert.doesNotMatch(at5.html, /aria-label="less: Storeys" disabled=""/);
  const at4 = stepper(4);
  at4.more();
  assert.deepEqual(at4.set, [5]);
  const at8 = stepper(8);
  assert.match(at8.html, /<b>8<\/b>/, "the stored number is shown as it is");
  assert.match(at8.html, /aria-label="more: Storeys" disabled=""/);
  at8.less();
  assert.deepEqual(at8.set, [5], "- goes to the limit");
  assert.equal(storeysWarning(5), null);
  assert.equal(storeysWarning(8), "8 storeys: the structure model takes at most 5.");
});
