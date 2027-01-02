// A small structure run for the tests of the panel: 202 rated cells of one storey, 16 % on average, two that touch above the
// limit (one small spot, 0.8 m2), one cell at a support that is not rated, a carrying wall at 7 % and one that carries nothing.
import { structureLoad } from "../../src/studio/structureFigures";
import type { LoadStoreys } from "../../src/studio/structureFigures";

const at = (i: number) => ({ x: (i % 20) * 0.625, y: Math.floor(i / 20) * 0.625 });
export const LOAD_STOREYS: LoadStoreys = [
  {
    storey: 0,
    slab: [...Array.from({ length: 200 }, (_, i) => ({ ...at(i), util: 0.15, excluded: false })), { ...at(200), util: 1.1, excluded: false }, { ...at(201), util: 1.1, excluded: false }, { ...at(203), util: 3, excluded: true }],
    walls: [{ a: [0, 0], b: [2.5, 0], load_bearing: true, util: 0.07 }, { a: [0, 0], b: [0, 2.5], load_bearing: false, util: null }],
  },
];
export const LOAD = structureLoad(LOAD_STOREYS)!;
