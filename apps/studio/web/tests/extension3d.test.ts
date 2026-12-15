// The extension's proposed styles in 3D (src/site/extension3d): the switch keeps today's look by default; the colours
// follow the three modes (type colours, an apartment's rooms, a measure over everything); the core is open with a
// stair that climbs from the floor to the next and a well in the floor above; every style draws no window and no wall.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MEASURE_RAMP, ROOM_COLOUR_LIGHT, TYPE_COLOUR, rampColour } from "@spatialtimber/ui";
import { EXT_STYLES, extPick, readExtPick } from "../src/site/extension3d/style";
import { colours, mixHex, MUTE_K, neutrals } from "../src/site/extension3d/colours";
import { core3d, coreTypeFor } from "../src/site/extension3d/core";
import { buildExtension, EXT_M } from "../src/site/extension3d/build";
import type { StoreysData } from "../src/site/storeysData";
import type { XY } from "../src/design/model";

const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

test("the switch: today's look unless the address or the storage asks for a style", () => {
  assert.equal(extPick().style, "today");                               // node: no page, the default
  assert.deepEqual(readExtPick("", null), { style: "today", sel: "keep", explode: false });
  assert.equal(readExtPick("?ext3d=cardboard", null).style, "cardboard");
  assert.equal(readExtPick("?ext3d=nonsense", null).style, "today");
  const kept = JSON.stringify({ style: "massing", sel: "mute", explode: true });
  assert.deepEqual(readExtPick("", kept), { style: "massing", sel: "mute", explode: true });
  assert.deepEqual(readExtPick("?ext3d=today&ext3dx=0", kept), { style: "today", sel: "mute", explode: false });
  assert.equal(readExtPick("", "{broken").style, "today");
  assert.deepEqual(EXT_STYLES.map((s) => s.id), ["today", "cardboard", "massing", "plates", "lines"]);
});

const typeOf = (apt: string) => (apt === "A" ? TYPE_COLOUR["2r"] : apt === "B" ? TYPE_COLOUR["4r"] : null);
const bed = { key: "r1", type: "Bedroom" };
const kitchen = { key: "r2", type: "Kitchen" };

test("colours by default: every room in its apartment's type colour", () => {
  const c = colours({ dark: true, typeOf, selection: [], paint: null, sel: "keep" });
  assert.equal(c.mode, "type");
  assert.equal(c.room("A", bed), TYPE_COLOUR["2r"]);
  assert.equal(c.apartment("B"), TYPE_COLOUR["4r"]);
  assert.equal(c.apartment("unknown"), neutrals(true).other);
  assert.equal(c.opened("A"), false);
});

test("an apartment selected: its rooms in their function colours, the others kept or muted", () => {
  const sel = [{ apartment: "A", room: null, design: null }];
  const keep = colours({ dark: false, typeOf, selection: sel, paint: null, sel: "keep" });
  assert.equal(keep.mode, "rooms");
  assert.equal(keep.room("A", bed), ROOM_COLOUR_LIGHT.bedroom);
  assert.equal(keep.room("A", kitchen), ROOM_COLOUR_LIGHT.kitchen);
  assert.equal(keep.room("B", bed), TYPE_COLOUR["4r"]);
  assert.ok(keep.opened("A") && !keep.opened("B"));
  const mute = colours({ dark: true, typeOf, selection: sel, paint: null, sel: "mute" });
  assert.equal(mute.room("B", bed), mixHex(TYPE_COLOUR["4r"], neutrals(true).other, MUTE_K));
  assert.equal(mute.room("A", bed), ROOM_COLOUR_LIGHT.bedroom);
});

test("a measure shown overrides the selection: its ramp, units without a value neutral", () => {
  const paint = { line: "furnishability", title: "Furnishability", units: [{ apartment: "A", room: "r1", t: 0, miss: false }, { apartment: "A", room: "r2", t: 0.95, miss: false }, { apartment: "B", room: null, t: 0.5, miss: true }] };
  const c = colours({ dark: true, typeOf, selection: [{ apartment: "A", room: null, design: null }], paint, sel: "mute" });
  assert.equal(c.mode, "measure");
  assert.equal(c.room("A", bed), rampColour(0));
  assert.equal(c.room("A", kitchen), rampColour(0.95));
  assert.equal(c.room("A", { key: "r9", type: "WC" }), neutrals(true).other);
  assert.equal(c.room("B", bed), MEASURE_RAMP[9]);
  assert.equal(c.apartment("A"), rampColour(0.95));                   // as one volume: its worst room
  assert.equal(c.apartment("C"), neutrals(true).other);
  assert.ok(c.opened("A") && !c.opened("B"));
});

const contour = rect(0, 0, 30, 12);

test("the core is open: a stair from the floor to the next, a landing between its runs, a well inside the core", () => {
  assert.equal(coreTypeFor(5, 6.25), "stair-wrap");
  assert.equal(coreTypeFor(5.625, 3.125), "twin-lift");
  const h = 3;
  // a deep core on the facade (y 0): 5 wide along the facade, 6.25 deep
  const deep = core3d(rect(10, 0, 15, 6.25), [contour], h);
  assert.ok(deep);
  assert.ok(deep!.blocks.length > 10);
  const tops = deep!.blocks.map((b) => b.y1);
  assert.ok(Math.max(...tops) <= h + 1e-9 && Math.max(...tops) > h - 0.3, `the stair reaches the next floor: ${Math.max(...tops)}`);
  assert.ok(Math.min(...deep!.blocks.map((b) => b.y0)) >= 0);
  assert.ok(deep!.well && deep!.well.every(([x, y]) => x > 10 && x < 15 && y > 0 && y < 6.25), "the well lies inside the core");
  assert.equal(deep!.shaft.length, 12, "the lift's shaft: four corners and two rings");
  // a flat core: the landing halfway up
  const flat = core3d(rect(10, 0, 15.625, 3.125), [contour], h);
  assert.ok(flat);
  const land = flat!.blocks.filter((b) => Math.abs(b.y1 - h / 2) < 1e-6);
  assert.ok(land.length >= 1, "a landing halfway up");
  // not a rectangle: no plan, the core is its floor only
  assert.equal(core3d([[0, 0], [5, 0], [6, 6], [0, 5]], [contour], h), null);
});

/** Two storeys of a 30 x 12 m building: two apartments (A with two rooms drawn, B without), a corridor, a core. */
function data(): StoreysData {
  const units = [
    { apt: "A", rings: [rect(0, 0, 10, 12)], plan: { rooms: [{ key: "r1", type: "Bedroom", rings: [rect(0, 0, 10, 6)] }, { key: "r2", type: "Kitchen", rings: [rect(0, 6, 10, 12)] }] } },
    { apt: "B", rings: [rect(20, 0, 30, 12)], plan: null },
  ];
  const floors = [0, 1].map((f) => ({ dy: f * 20, input: { contours: [contour], units, corridors: [rect(15, 6.25, 20, 12)], cores: [rect(10, 0, 15, 6.25)] } }));
  return { floors, cores: [rect(10, 0, 15, 6.25)], selection: [], model: { layouts: [], offset: 20, apartments: [], shown: {}, box: null } } as unknown as StoreysData;
}

test("every style draws the storeys without windows or walls, with its own layers", () => {
  const c = colours({ dark: true, typeOf, selection: [], paint: null, sel: "keep" });
  const h = 3;
  for (const style of ["cardboard", "massing", "plates", "lines"] as const) {
    const b = buildExtension(data(), style, c, h, 0.16);
    assert.equal(b.storeys.length, 2);
    for (const s of b.storeys) {
      assert.ok(s.solid.positions.length > 0 && s.solid.positions.length === s.solid.colors.length, style);
      assert.equal(s.solid.positions.length % 9, 0);
      // nothing stands above the storey's height (no parapet, no roof deck)
      for (let i = 1; i < s.solid.positions.length; i += 3) assert.ok(s.solid.positions[i] <= h + 1e-6, `${style}: ${s.solid.positions[i]}`);
      assert.equal(s.skin !== null, style === "plates", `${style}: the skin`);
      assert.equal(s.dashed.length > 0, style !== "massing", `${style}: the dashed apartment lines`);
      assert.ok(s.lines.length > 0);
    }
    const tops = { cardboard: h, massing: h, plates: EXT_M.plate + EXT_M.roomPlate, lines: EXT_M.floor };
    assert.equal(b.storeys[0].top, tops[style]);
  }
});
