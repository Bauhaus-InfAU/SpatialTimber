// A small made-up project for the report's tests: a rectangle of 10 x 5 m with one core-less pair of apartments on each of two
// storeys, the first of each storey with an interior (a studio, a bath, half a loggia's worth of living area), one
// window on the facade and one off it, a structure run of seven walls.
import { DEFAULT_SETTINGS } from "../../src/studio/settings";
import type { Placed, XY } from "../../src/design/model";
import { INPUT_FORMAT } from "../../src/report/model";
import type { ReportInput } from "../../src/report/model";

export const RECT: XY[] = [[0, 0], [10, 0], [10, 5], [0, 5]];
export const L_SHAPE: XY[] = [[0, 0], [10, 0], [10, 5], [5, 5], [5, 10], [0, 10]];
const P = (r: readonly XY[]) => r.map(([x, y]) => ({ x, y }));
const A: XY[] = [[0, 0], [5, 0], [5, 5], [0, 5]], B: XY[] = [[5, 0], [10, 0], [10, 5], [5, 5]];

const plan = (): Placed => ({
  placed: true, storey: 1, grid_m: 0.625, panel_m: 0.15,
  rooms: [
    { key: "a", type: "Studio", name: "Studio", area_m2: 14, cells: 40, rings: [[[0, 0], [3.125, 0], [3.125, 5], [0, 5]]], label: [1.5, 2.5] },
    { key: "b", type: "Bathroom", name: "Bathroom", area_m2: 4, cells: 12, rings: [[[3.125, 2.5], [5, 2.5], [5, 5], [3.125, 5]]], label: [4, 3.75] },
    { key: "c", type: "Loggia", name: "Loggia", area_m2: 4, cells: 12, rings: [[[3.125, 0], [5, 0], [5, 2.5], [3.125, 2.5]]], label: [4, 1.25] },
  ],
  doors: [
    { room: "b", from: "a", entrance: false, a: [3.125, 3.125], b: [3.125, 4.375] },
    { room: "a", from: "", entrance: true, a: [1.25, 5], b: [2.5, 5] },
  ],
}) as Placed;
const unit = (id: string, type: string, r: XY[]) => ({ id, typeId: type, typeName: type, area: 25, geometricArea: 25, rings: [P(r)], entrance: { a: { x: 6.25, y: 5 }, b: { x: 7.5, y: 5 }, inward: { x: 0, y: -1 } }, violations: [], plannedAs: null });
const floors = [0, 1].map((floor) => ({ floor, units: [unit(`u${floor}a`, "1r", A), unit(`u${floor}b`, "2r", B)], corridors: [] }));
const apartments = [0, 1].flatMap((floor) => [{ id: `F${floor + 1}-01`, floor, unitId: `u${floor}a`, typeName: "1r", area: 25, plannedAs: null }, { id: `F${floor + 1}-02`, floor, unitId: `u${floor}b`, typeName: "2r", area: 25, plannedAs: null }]);
const type = (name: string) => ({ id: name, name, color: "", share: 50, locked: false, targetArea: 25, minArea: 20, maxArea: 30 });
const building = () => ({ shapes: [{ id: "c", kind: "contour", name: "Contour 1", points: P(RECT) }], supportPoints: [], types: [type("1r"), type("2r")], program: { floors: 2, apartmentsPerCore: 4, corridorWidth: 1.5 }, diversifyFloors: false });
const wall = (len: number, load_bearing: boolean, kind: string) => ({ a: [0, 0], b: [len, 0], kind, load_bearing, util: 0.3 });
const win = (id: string, line: number) => ({ id, floor: 1, side: "N", line, from: 1, to: 3, sill_m: null, head_m: null });

/** The project, `x` in place of some of its fields. */
export const project = (x: Partial<ReportInput> = {}): ReportInput => ({
  format: INPUT_FORMAT, project: "Test", sid: "S1", building: building(), sub: { floors, apartments },
  interiors: { "F1-01": { design: "J1/F1-01/A", plan: plan(), fits: true, fails: false }, "F2-01": { design: "J1/F2-01/A", plan: plan(), fits: true, fails: false } },
  windows: [win("W1", 0), win("W2", 2)],
  structure: { run: "R1", current: true, result: { format: "", storeys: [{ storey: 0, walls: [wall(20, true, "outline"), wall(5, false, "interior")], slab: [] }, { storey: 1, walls: [wall(10, true, "interior")], slab: [] }] }, inputs: { designs: {} } },
  walls: "current", upToDate: { floor: true, apartments: true, walls: true }, running: false, criteria: 24, checked: 2,
  look: { insulation: DEFAULT_SETTINGS.walls.insulation, cladding: DEFAULT_SETTINGS.walls.cladding }, doors: DEFAULT_SETTINGS.doors, colours: { "1r": DEFAULT_SETTINGS.colours["1r"], "2r": DEFAULT_SETTINGS.colours["2r"] },
  ...x,
}) as unknown as ReportInput;
/** The same building with nothing designed in it. */
export const blank = (x: Partial<ReportInput> = {}): ReportInput => project({ sub: null, sid: null, interiors: {}, windows: null, structure: null, walls: "none", upToDate: { floor: false, apartments: false, walls: false }, checked: null, ...x });
