// The apartment label on the design canvas (H085): the id tag, the type beside it and the area below, never overlapping
// at any zoom; the tag alone where the whole label does not fit; nothing where not even the tag fits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { APT_LABEL, aptLabelAt, areaWords, tagPx } from "../src/studio/aptLabel";
import { LABEL } from "../src/studio/canvasDraw";
import type { XY } from "../src/design/model";

const rect = (w: number, h: number): XY[][] => [[[0, 0], [w, 0], [w, h], [0, h]]];
const box = (at: XY, w: number, h: number) => ({ x0: at[0] - w / 2, x1: at[0] + w / 2, y0: at[1] - h / 2, y1: at[1] + h / 2 });
const overlap = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test("the area in words with her marks of the type's band", () => {
  assert.deepEqual(areaWords(34.123), { text: "34.1 m²", warn: false });
  assert.deepEqual(areaWords(95.7, ["area over the band"]), { text: "95.7 m² ▲", warn: true });
  assert.deepEqual(areaWords(20, ["below the minimum"]), { text: "20.0 m² ▼", warn: true });
  assert.deepEqual(areaWords(50, ["other"]), { text: "50.0 m² !", warn: true });
});

test("type beside the tag and area below it: no two of the three overlap, at every zoom where they fit", () => {
  const rings = rect(5, 7.5);
  for (const mPerPx of [0.005, 0.01, 0.02, 0.04, 0.06]) {
    const u = (px: number) => px * mPerPx;
    const l = aptLabelAt("F1-02", "1r", areaWords(34.1), rings, [2.5, 3.75], u);
    assert.ok(l, `a label at ${mPerPx} m/px`);
    if (!l.type || !l.area) continue;
    const t = tagPx("F1-02");
    const tag = box(l.id, u(t.w), u(t.h));
    const typeW = u("1r".length * APT_LABEL.type * LABEL.charSans);
    const type = box([l.type.at[0] + typeW / 2, l.type.at[1]], typeW, u(APT_LABEL.type));
    const areaW = u("34.1 m²".length * APT_LABEL.area * LABEL.charMono);
    const area = box(l.area.at, areaW, u(APT_LABEL.area));
    assert.ok(!overlap(tag, type) && !overlap(tag, area) && !overlap(type, area), `no overlap at ${mPerPx} m/px`);
    assert.ok(l.type.at[0] > l.id[0] && Math.abs(l.type.at[1] - l.id[1]) < 1e-9, "the type beside the tag");
    assert.ok(l.area.at[1] > l.id[1], "the area below the tag (y down on the canvas)");
    for (const b of [tag, type, area]) assert.ok(b.x0 >= -1e-9 && b.x1 <= 5 + 1e-9 && b.y0 >= -1e-9 && b.y1 <= 7.5 + 1e-9, "inside the outline");
  }
});

test("zoomed far out: the tag alone, then nothing", () => {
  const rings = rect(5, 7.5);
  const u1 = (px: number) => px * 0.09;      // the tag fits, the whole label does not
  const a = aptLabelAt("F1-02", "1r", areaWords(34.1), rings, [2.5, 3.75], u1);
  assert.ok(a && a.type === null && a.area === null);
  const u2 = (px: number) => px * 0.5;
  assert.equal(aptLabelAt("F1-02", "1r", areaWords(34.1), rings, [2.5, 3.75], u2), null);
  assert.equal(aptLabelAt("F1-02", "1r", null, [], [0, 0], u1), null);
});
