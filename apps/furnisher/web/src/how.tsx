// The Furnisher's "How it works" page, in depth: inputs and outputs drawn, the placing algorithm step by step, in ui's
// detailed format (HowPage). Every statement is backed by the engine at its pin 8130eaf:
// furnisher-engine/src/engine/placer.ts, pipeline.ts, scorer.ts, library/default/*, furnisher-for-rhino/engine-cli/src/core.ts.
// The worked example is the engine's own answer for the start apartment 81a5b061 (server test: 93.63). Readings of ours
// are marked "our reading".
import type { ReactNode, SVGProps } from "react";
import { CannotDo, HowFigure, HowList, HowSketch, HowSplit, HowSub, HowText, IoFigure, Walkthrough, inkOn, rampColour } from "@spatialtimber/ui";
import type { HowPage } from "@spatialtimber/ui";
import { BENCHMARK_DATA, FURNISHER_LINKS, RULE_SOURCE } from "./links";

type R = [number, number, number, number];   // u0, v0, u1, v1 in metres

// ---- drawing parts ---------------------------------------------------------------------------------------------------
const INK = "var(--st-ink)", INK2 = "var(--st-ink-2)", GRAY = "var(--st-gray)", CLAY = "var(--st-clay)";
const T = ({ x, y, children, anchor = "start", w = 500, c = INK2, size = 11 }: { x: number; y: number; children: ReactNode; anchor?: "start" | "middle" | "end"; w?: number; c?: string; size?: number }) =>
  <text x={x} y={y} textAnchor={anchor} style={{ font: `${w} ${size}px var(--st-sans)`, fill: c }}>{children}</text>;

/** A frame: `s` px per metre, the room's corner at (x0, y0). Rooms are drawn in their own (u, v), in metres. */
function frame(s: number, x0: number, y0: number) {
  const X = (u: number) => x0 + u * s, Y = (v: number) => y0 + v * s;
  const box = ([u0, v0, u1, v1]: R, p: SVGProps<SVGRectElement> = {}) => <rect x={X(u0)} y={Y(v0)} width={(u1 - u0) * s} height={(v1 - v0) * s} {...p} />;
  return {
    X, Y, s, box,
    foot: (r: R, hot = false) => box(r, { fill: hot ? CLAY : "var(--st-gray-2)", fillOpacity: hot ? 0.55 : 0.35, stroke: INK, strokeWidth: 1.4 }),
    free: (r: R, bad = false) => box(r, { fill: bad ? CLAY : "none", fillOpacity: bad ? 0.12 : 0, stroke: bad ? CLAY : INK, strokeWidth: 1, strokeDasharray: "4 3" }),
    door: (r: R) => box(r, { fill: INK, fillOpacity: 0.12, stroke: INK2, strokeWidth: 0.8 }),
    line: (u0: number, v0: number, u1: number, v1: number, p: SVGProps<SVGPathElement> = {}) => <path d={`M${X(u0)} ${Y(v0)}L${X(u1)} ${Y(v1)}`} fill="none" {...p} />,
  };
}
type Frame = ReturnType<typeof frame>;
const scaleBar = (x: number, y: number, px: number, label: string) => <g><path className="st-how-fig-scale" d={`M${x} ${y - 5}V${y}H${x + px}V${y - 5}M${x + px / 2} ${y - 2.5}V${y}`} /><T x={x + px + 4} y={y + 2} c={GRAY} size={10}>{label}</T></g>;

// The start apartment's bedroom (81a5b061), turned a quarter so its long side runs across: u along the 4.85 m side,
// v across the 2.975 m side. Door in the lower wall at u 0.10 to 1.00; windows in the upper wall and the right wall
// (both facades); the left and lower walls are inner walls.
const BED_W = 4.85, BED_D = 2.975;
const DOOR: R = [0.1, BED_D - 0.9, 1.0, BED_D];
const BED_V1: R = [2.75, 0.4875, 4.85, 2.4875], BED_V1_FREE: R = [1.85, -0.3625, 4.85, 3.3375];
const BED_V2: R = [2.75, 0.875, 4.85, 2.875], BED_V2_FREE: R = [1.85, 0.075, 4.85, 2.975];
const WARD_V2: R = [0, 0.05, 0.6, 1.85], WARD_V2_FREE: R = [0, 0, 1.2, 1.9];
function Bedroom({ f, kinds = false, label }: { f: Frame; kinds?: boolean; label?: boolean }) {
  const { X, Y, line, s } = f;
  const facade = kinds ? 5 : 3, inner = kinds ? 1.5 : 3;
  return (
    <g>
      <rect x={X(0)} y={Y(0)} width={BED_W * s} height={BED_D * s} fill="var(--st-paper)" fillOpacity={0.35} />
      {line(0, 0, BED_W, 0, { stroke: INK, strokeWidth: facade })}{line(BED_W, 0, BED_W, BED_D, { stroke: INK, strokeWidth: facade })}
      {line(0, 0, 0, BED_D, { stroke: INK, strokeWidth: inner })}
      {line(0, BED_D, 0.1, BED_D, { stroke: INK, strokeWidth: inner })}{line(1.0, BED_D, BED_W, BED_D, { stroke: INK, strokeWidth: inner })}
      {line(1.825, 0, 3.025, 0, { stroke: "var(--st-canvas)", strokeWidth: 2 })}{line(BED_W, 0.8875, BED_W, 2.0875, { stroke: "var(--st-canvas)", strokeWidth: 2 })}
      <path d={`M${X(1.0)} ${Y(BED_D)}L${X(1.0)} ${Y(BED_D - 0.9)}A${0.9 * s} ${0.9 * s} 0 0 0 ${X(0.1)} ${Y(BED_D)}`} fill="none" stroke={INK2} strokeWidth={0.8} />
      {label ? <T x={X(BED_W / 2)} y={Y(BED_D / 2) + 4} anchor="middle" w={600} c={INK} size={12}>Bedroom</T> : null}
    </g>
  );
}

/** A walkthrough stage's figure: 400 x 200, shown 1:1 in the walkthrough's figure column, the bedroom at 40 px per metre, notes on the right. */
function Stage({ label, notes = [], children }: { label: string; notes?: [string, number, boolean?][]; children: (f: Frame) => ReactNode }) {
  const f = frame(40, 24, 34);
  return (
    <HowSketch label={label} width={400} height={200}>
      {children(f)}
      {notes.map(([t, y, hot]) => <T key={t} x={234} y={y} c={hot ? CLAY : INK2} w={hot ? 600 : 500}>{t}</T>)}
      {scaleBar(24, 186, 80, "2 m")}
    </HowSketch>
  );
}

// ---- inputs and outputs, drawn ----------------------------------------------------------------------------------------
const ioFrame = () => frame(30, 22, 34);
const IN_ROOM = (
  <HowSketch label="The bedroom's outline with its room type">
    {(() => { const f = ioFrame(); return <><Bedroom f={f} kinds label /><T x={22} y={22} c={GRAY} size={10}>4.85 × 2.975 m · thick: facade</T></>; })()}
  </HowSketch>
);
const IN_OPENINGS = (
  <HowSketch label="The bedroom's door with the square kept clear, and its two windows">
    {(() => { const f = ioFrame(); return <><Bedroom f={f} />{f.door(DOOR)}{f.line(1.825, 0.12, 3.025, 0.12, { stroke: CLAY, strokeWidth: 2.5 })}{f.line(BED_W - 0.12, 0.8875, BED_W - 0.12, 2.0875, { stroke: CLAY, strokeWidth: 2.5 })}<T x={22} y={148} c={GRAY} size={10}>door square · window walls</T></>; })()}
  </HowSketch>
);
const IN_SIZE = (
  <HowSketch label="The living room's sofa in a 1-room and in a 3-room apartment, with free areas">
    {(() => { const a = frame(30, 14, 40), b = frame(30, 96, 40); return <>
      {a.free([0, 0, 2.0, 1.3])}{a.foot([0.3, 0, 1.7, 0.8])}{a.line(0, 0, 2.0, 0, { stroke: CLAY, strokeWidth: 3 })}
      {b.free([0, 0, 4.1, 2.8])}{b.foot([0, 0, 3.1, 1.8])}{b.line(0, 0, 4.1, 0, { stroke: CLAY, strokeWidth: 3 })}
      <T x={14} y={96} c={INK2}>1 room</T><T x={96} y={142} c={INK2}>3 rooms</T><T x={14} y={28} c={GRAY} size={10}>sofa</T>
    </>; })()}
  </HowSketch>
);
const OUT_FURNITURE = (
  <HowSketch label="The bedroom furnished: bed in a corner and wardrobe, with their free areas">
    {(() => { const f = ioFrame(); return <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2)}<T x={22} y={148} c={GRAY} size={10}>bed: 2 positions · wardrobe: 5</T></>; })()}
  </HowSketch>
);
// the start apartment, turned a quarter (across = plan y, down = plan x)
const APT: { name: string; poly: [number, number][]; score?: number }[] = [
  { name: "Bedroom", score: 85, poly: [[0.075, 10.075], [3.05, 10.075], [3.05, 14.925], [0.075, 14.925]] },
  { name: "Children's room", score: 100, poly: [[3.2, 11.325], [6.175, 11.325], [6.175, 14.925], [3.2, 14.925]] },
  { name: "Corridor", poly: [[3.125, 8.825], [6.175, 8.825], [6.175, 11.175], [3.2, 11.175], [3.2, 9.925], [3.125, 9.925]] },
  { name: "Living room", score: 100, poly: [[0.075, 5], [1.875, 5], [1.875, 0.075], [4.925, 0.075], [4.925, 6.175], [3.05, 6.175], [3.05, 8.825], [3.125, 8.825], [3.125, 9.925], [0.075, 9.925]] },
  { name: "Bathroom", score: 98, poly: [[3.2, 6.325], [4.925, 6.325], [4.925, 8.675], [3.2, 8.675]] },
  { name: "Kitchen", score: 75, poly: [[0.075, 0.075], [1.875, 0.075], [1.875, 5], [0.075, 5]] },
];
function Apartment({ x, y, s, labels }: { x: number; y: number; s: number; labels: boolean }) {
  return <>
    {APT.map((r) => {
      const pts = r.poly.map(([px, py]) => [x + py * s, y + px * s] as const);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      return (
        <g key={r.name}>
          <path d={"M" + pts.map((p) => p.join(" ")).join("L") + "Z"} fill={r.score == null ? "none" : rampColour(r.score, 0, 100)} stroke={INK} strokeWidth={1.3} />
          {labels ? (r.score != null ? <T x={cx} y={cy + 4} anchor="middle" w={600} c={inkOn(rampColour(r.score, 0, 100))} size={s > 15 ? 12 : 10.5}>{r.score}</T> : <T x={cx} y={cy + 4} anchor="middle" c={GRAY}>–</T>) : null}
        </g>
      );
    })}
    <rect x={x} y={y} width={14.925 * s} height={6.175 * s} fill="none" stroke={INK} strokeWidth={2.5} />
  </>;
}
const OUT_SCORES = (
  <HowSketch label="The start apartment with the score of every room; the corridor is not scored">
    <Apartment x={8} y={36} s={15} labels />
    <T x={8} y={24} c={GRAY} size={10}>rooms 0 to 100 · apartment 93.6</T>
  </HowSketch>
);

// ---- the furniture sets -----------------------------------------------------------------------------------------------
/** One piece drawn at 32 px per metre: free area dashed, footprint grey, the edge that goes against the wall in clay. */
function Piece({ x, y, free, foot, wall, title, sub }: { x: number; y: number; free: [number, number]; foot: R; wall: R[]; title: string; sub: string }) {
  const s = 32;
  return (
    <g>
      <rect x={x} y={y} width={free[0] * s} height={free[1] * s} fill="none" stroke={INK} strokeWidth={1} strokeDasharray="4 3" />
      <rect x={x + foot[0] * s} y={y + foot[1] * s} width={(foot[2] - foot[0]) * s} height={(foot[3] - foot[1]) * s} fill="var(--st-gray-2)" fillOpacity={0.35} stroke={INK} strokeWidth={1.3} />
      {wall.map(([a, b, c, d], i) => <path key={i} d={`M${x + a * s} ${y + b * s}L${x + c * s} ${y + d * s}`} stroke={CLAY} strokeWidth={3} />)}
      <T x={x} y={y + free[1] * s + 15} w={600} c={INK}>{title}</T>
      <T x={x} y={y + free[1] * s + 29} c={GRAY} size={10.5}>{sub}</T>
    </g>
  );
}
const SetFigure = (
  <HowSketch label="The bedroom set of a 3-room apartment: the double bed in two variants and the wardrobe in three, each with its free area" width={400} height={300}>
    <Piece x={14} y={18} free={[3.7, 3.0]} foot={[0.85, 0, 2.85, 2.1]} wall={[[0, 0, 3.7, 0]]} title="Bed, variant 1" sub="free 3.70 × 3.00" />
    <Piece x={146} y={18} free={[2.9, 3.0]} foot={[0.8, 0, 2.8, 2.1]} wall={[[0, 0, 2.9, 0], [2.9, 0, 2.9, 3.0]]} title="Variant 2, corner" sub="free 2.90 × 3.00" />
    <Piece x={256} y={18} free={[2.8, 1.2]} foot={[0.05, 0, 2.75, 0.6]} wall={[[0, 0, 2.8, 0]]} title="Wardrobe, variant 1" sub="2.70 m, free 1.20 deep" />
    <Piece x={256} y={110} free={[1.9, 1.2]} foot={[0.05, 0, 1.85, 0.6]} wall={[[0, 0, 1.9, 0]]} title="Variant 2" sub="1.80 m" />
    <Piece x={256} y={202} free={[1.0, 1.2]} foot={[0.05, 0, 0.95, 0.6]} wall={[[0, 0, 1.0, 0]]} title="Variant 3" sub="0.90 m" />
    {scaleBar(14, 289, 64, "2 m")}
    <rect x={146} y={256} width={14} height={8} fill="var(--st-gray-2)" fillOpacity={0.35} stroke={INK} /><T x={164} y={264} c={GRAY} size={10}>footprint</T>
    <rect x={146} y={270} width={14} height={8} fill="none" stroke={INK} strokeDasharray="3 2" /><T x={164} y={278} c={GRAY} size={10}>free area</T>
    <path d="M146 288H160" stroke={CLAY} strokeWidth={3} /><T x={164} y={292} c={GRAY} size={10}>against the wall</T>
  </HowSketch>
);
const SET_ROWS: [string, string, string][] = [
  ["Bedroom", "bed, wardrobe", "double bed 2.00 × 2.10, free 3.70 × 3.00 (in a corner 2.90 × 3.00); wardrobe 2.70, 1.80 or 0.90 m, free 1.20 deep"],
  ["Children's room", "bed, wardrobe", "bed 1.00 × 2.10 in a corner or along a wall, free 1.90 × 3.00; wardrobe 1.80 or 0.90 m"],
  ["Living room", "sofa, dining table", "1 room: sofa 1.40 × 0.80, table 1.40 × 0.80; 3 rooms: sofa 3.10 × 1.80, table 1.40 × 1.60"],
  ["Kitchen", "counter", "1 room: 2.40 m in a corner; 2 and 3 rooms: an L of 2.40 + 1.80 m or a 3.60 m line; 4 rooms: 3.00 + 2.40 m or 4.80 m"],
  ["Bathroom", "shower or bathtub, toilet, washbasin", "1 and 2 rooms: shower 0.90 × 0.90; 3 and 4 rooms: bathtub 1.70 × 0.75; toilet free 0.90 × 1.20, washbasin 0.90 × 1.15"],
  ["WC", "toilet, washbasin", "4 rooms only"],
];
const table = (head: string[], rows: string[][], cls = "") => (
  <table className={"fu-how-table " + cls}>
    <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
  </table>
);

// ---- the score, worked through ----------------------------------------------------------------------------------------
const SCORE_ROWS: { room: string; rows: string[][]; total: ReactNode }[] = [
  { room: "Bedroom", rows: [["Bed", "2, variant 2 only", "1.0 × 0.85 = 0.85", "0.6", "0.51"], ["Wardrobe", "5, variants 2 and 3", "1.0 × 0.85 = 0.85", "0.4", "0.34"]], total: <>100 × (0.51 + 0.34) = <b>85</b></> },
  { room: "Bathroom", rows: [["Bathtub 1.60 m", "5", "1.0", "1/3", "0.33"], ["Toilet", "4", "1.0", "1/3", "0.33"], ["Washbasin", "3", "1.0", "1/3", "0.33"]], total: <>the 1.70 m bathtub fits nowhere; with the 1.60 m one: 100, minus 2 = <b>98</b></> },
  { room: "Kitchen", rows: [["Counter, L", "1", "0.75", "1", "0.75"]], total: <>100 × 0.75 = <b>75</b></> },
];
const ScoreTable = (
  <table className="fu-how-table fu-how-score">
    <thead><tr><th>Piece</th><th>Positions</th><th>Value</th><th>Weight</th><th>Share</th></tr></thead>
    {SCORE_ROWS.map((g) => (
      <tbody key={g.room}>
        <tr className="fu-how-group"><td colSpan={5}>{g.room}</td></tr>
        {g.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}
        <tr className="fu-how-total"><td colSpan={5}>{g.total}</td></tr>
      </tbody>
    ))}
  </table>
);
const AptFigure = (
  <HowFigure label="The start apartment with each room coloured by its score; the corridor is not scored" legend={{ lo: "0", hi: "100" }}>
    <Apartment x={30} y={40} s={16} labels />
    <T x={30} y={30} c={GRAY}>Start apartment, 3 rooms, 70.0 m² scored</T>
    <T x={30} y={161} c={INK2} size={10.5}>(85 × 14.4 + 100 × 10.7 + 100 × 32.0 + 98 × 4.1 + 75 × 8.9) ÷ 70.0</T>
    <T x={30} y={182} w={600} c={INK} size={13}>= 93.6</T>
  </HowFigure>
);

// ---- the guideline ----------------------------------------------------------------------------------------------------
const GUIDE_ROWS: string[][] = [
  ["A module is a piece of furniture with its movement area (p. 26)", "A footprint with its free area", "Same idea (our reading)"],
  ["Double bed 200 × 210 cm, module 370 × 300 cm (pp. 30 to 41)", "2.00 × 2.10 m, free 3.70 × 3.00 m", "Same"],
  ["Two-seat couch 140 × 80 cm, module 200 × 130 cm", "1-room sofa 1.40 × 0.80 m, free 2.00 × 1.30 m", "Same"],
  ["Wardrobe of three 90 cm modules, module 280 × 150 cm", "2.70 m, free 2.80 × 1.20 m", "Width same, 30 cm less deep"],
  ["Shower 90 × 90 cm, module 120 × 165 cm", "0.90 × 0.90 m, free 0.90 × 1.28 m", "Smaller free area"],
  ["Toilet, module 185 × 135 cm", "free 0.90 × 1.20 m", "Smaller free area"],
  ["1 to 3 points per room; 3 for more modules or for several placement variants (p. 28, pp. 42 and 43)", "0, 0.75 or 1.0 per piece by its number of positions", "Related, on another scale (our reading)"],
  ["Rooms weighted 3, 2 or 1 by room type (p. 28)", "Rooms weighted by floor area", "Different"],
  ["Area ranges per apartment type (hard factors)", "Not checked", "Not in the engine"],
];

/** The scoring section's title: the app's "How scoring works" links open the page there. */
export const SCORE_SECTION = "The score, worked through";

// ---- the page ---------------------------------------------------------------------------------------------------------
export const FURNISHER_HOW: HowPage = {
  headline: "Rules that test whether a room can hold its furniture",
  kind: "Rule engine",
  lead: "You draw an apartment or load one. The Furnisher places the furniture each room needs, every piece with the free space in front of it, and counts in how many ways each piece fits. The result is a score from 0 to 100 for every room and for the apartment. No training behind it: only rules and a furniture library.",
  sections: [
    {
      title: "What you see",
      body: (
        <HowSplit figure={
          <HowFigure label="The start apartment with each room coloured by its score, the bedroom marked 85" legend={{ lo: "0", hi: "100" }}>
            <Apartment x={30} y={40} s={16} labels={false} />
            <path d={`M${30 + 12.5 * 16} ${40 + 1.5 * 16}V24H300`} stroke={INK2} fill="none" /><rect x={300} y={13} width={36} height={22} fill="var(--st-paper)" stroke={CLAY} />
            <T x={318} y={28.5} anchor="middle" w={600} c={INK} size={12}>85</T><T x={342} y={28.5}>bedroom</T>
          </HowFigure>
        }>
          <HowList items={[
            "Every room gets the pieces its type needs, each with its free area drawn dashed.",
            "Deep clay: every piece fits in two or more ways. Pale: the room only just holds its furniture.",
            "Select a room for its pieces, their positions and what kept a piece out.",
          ]} />
        </HowSplit>
      ),
    },
    {
      title: "Inputs and outputs",
      body: (
        <IoFigure
          inputs={[
            { title: "Room outline and type", caption: "The inside of each room, a polygon in metres. Wall kinds are drawn by this app; the engine reads only the outline.", drawing: IN_ROOM, facts: [{ label: "Shapes", value: "rectangles and L-shapes" }, { label: "Types", value: "bedroom, children's room, living room, kitchen, bathroom, WC" }] },
            { title: "Doors and windows", caption: "A door keeps a square clear in front of it; a window closes its wall to the wardrobe.", drawing: IN_OPENINGS, facts: [{ label: "Door square", value: "0.90 m", note: "0.80 m in a bathroom or WC" }, { label: "Window", value: "no wardrobe within 0.75 m" }] },
            { title: "Apartment size", caption: "1 to 4 rooms, counted from the living room, bedroom and children's rooms. It sets the furniture sizes.", drawing: IN_SIZE, facts: [{ label: "Libraries", value: "one per size, 1 to 4 rooms" }] },
          ]}
          engine={{ kind: "Rule engine", title: "Furnisher", detail: "rules and a furniture library", facts: [{ label: "Library", value: "50 pieces, 80 variants" }, { label: "Order", value: "fixed per room type" }, { label: "Time", value: "a few tenths of a second", note: "per apartment, in this app" }] }}
          outputs={[
            { title: "Furniture", caption: "One valid arrangement per room, and for every piece the number of positions it could take.", drawing: OUT_FURNITURE },
            { title: "Scores", caption: "A score of 0 to 100 per room, and for the apartment the rooms' scores weighted by floor area.", drawing: OUT_SCORES, facts: [{ label: "Start apartment", value: "93.6" }] },
          ]}
        />
      ),
    },
    {
      title: "The furniture sets",
      body: <>
        <HowText>Each room type has a set of pieces in a fixed order, and each piece one or more variants in order of preference. A variant carries three shapes: its footprint, its free area (the footprint with the space needed in front of and beside it), and the edge that goes against the wall. Four libraries, one per apartment size, hold 50 pieces in 80 variants.</HowText>
        <div className="fu-how-row"><figure style={{ width: 400 }}>{SetFigure}</figure>{table(["Room", "In this order", "Sizes in metres"], SET_ROWS)}</div>
      </>,
    },
    {
      title: "Placing, step by step",
      short: "Placing",
      note: "the start apartment's bedroom",
      body: <>
        <HowText>The bedroom of the start apartment, 4.85 × 2.975 m, with one door and two windows, as the engine furnishes it. A bedroom asks for a bed, then a wardrobe.</HowText>
        <Walkthrough stages={[
          {
            title: "Mark what must stay clear", by: "Rule engine",
            text: "The door keeps a square of 0.90 × 0.90 m clear in front of it, and no piece stands in the door opening. The two walls with windows are closed to the wardrobe.",
            figure: <Stage label="The bedroom with the door square and the window walls marked" notes={[["door square 0.90 m", 150], ["window walls:", 64], ["no wardrobe", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.line(1.825, 0.1, 3.025, 0.1, { stroke: CLAY, strokeWidth: 2.5 })}{f.line(BED_W - 0.1, 0.8875, BED_W - 0.1, 2.0875, { stroke: CLAY, strokeWidth: 2.5 })}</>}</Stage>,
          },
          {
            title: "Bed, variant 1: no position", by: "Rule engine",
            text: "Variant 1 puts the bed's head against a wall and needs 3.70 m along it and 3.00 m into the room. The room is 2.975 m wide: whichever wall the bed takes, it is 2.5 cm short.",
            steps: [
              "Take a wall and extend it along its line to the next wall.",
              "Skip it if it is shorter than the piece's wall edge.",
              "Walk along it in 40 steps; at each, send a ray into the room.",
              "The footprint's ray must not reach a wall, the door square or another piece's free area; the free area's ray must not reach a wall or a footprint.",
              "The longest run of good steps is the usable stretch. The piece goes in its middle, and at both ends when the stretch is 1.4 times the piece's width or more.",
            ],
            measured: [{ label: "Needs", value: "3.70 × 3.00 m" }, { label: "Room", value: "4.85 × 2.975 m" }, { label: "Positions", value: "0" }],
            figure: <Stage label="The double bed's first variant does not fit: its free area crosses the walls" notes={[["free area 3.70 m", 64, true], ["room 2.975 m", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V1_FREE, true)}{f.foot(BED_V1)}</>}</Stage>,
          },
          {
            title: "Bed, variant 2, in a corner", by: "Rule engine",
            text: "The second variant pushes the bed into a corner, 0.80 m free on its open side: its free area is 2.90 × 3.00 m. It fits in 2 corners. Only now does the engine choose between them.",
            steps: [
              "Put the bed in the first corner, furnish the rest of the room after it, and score the room.",
              "Do the same with the second corner.",
              "Keep the corner with the better room score; on a tie, the first found.",
            ],
            measured: [{ label: "Positions", value: "2" }, { label: "Variant", value: "2 of 2" }],
            figure: <Stage label="The bed in a corner, its free area inside the room" notes={[["bed in a corner", 64, true], ["free 2.90 × 3.00", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2, true)}</>}</Stage>,
          },
          {
            title: "Take it out of the room", by: "Rule engine",
            text: "The bed's footprint and its free area are taken out of the room for the next piece. Free areas may overlap each other; a footprint never stands in a free area or a door square. Each piece sees only what the pieces before it left.",
            figure: <Stage label="What is left for the wardrobe after the bed" notes={[["left for the", 64], ["wardrobe", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.box(BED_V2_FREE, { fill: INK, fillOpacity: 0.18 })}{f.foot(BED_V2)}</>}</Stage>,
          },
          {
            title: "The wardrobe", by: "Rule engine",
            text: "Variant 1, 2.70 m, finds no wall: two walls have windows, and the door wall is cut by the door square and the bed's free area. Variant 2, 1.80 m, fits in 2 positions and variant 3, 0.90 m, in 3. The engine places the first variant that fits: 1.80 m, with 5 positions in all.",
            measured: [{ label: "2.70 m", value: "0 positions" }, { label: "1.80 m", value: "2 positions" }, { label: "0.90 m", value: "3 positions" }],
            figure: <Stage label="The wardrobe of 1.80 m against the inner wall beside the door" notes={[["wardrobe 1.80 m", 64, true], ["free 1.20 m deep", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2, true)}</>}</Stage>,
          },
          {
            title: "The room's score", by: "Rule engine",
            text: "Both pieces have two or more positions, so each is worth 1.0; both fit only as a later variant, so each counts 0.85. In a bedroom the bed weighs 0.6 and the wardrobe 0.4.",
            measured: [{ label: "Bed", value: "0.85 × 0.6 = 0.51" }, { label: "Wardrobe", value: "0.85 × 0.4 = 0.34" }, { label: "Room", value: "100 × 0.85 = 85" }],
            figure: <Stage label="The furnished bedroom, coloured by its score of 85" notes={[["85", 64, true], ["of 100", 80]]}>{(f) => <><rect x={f.X(0)} y={f.Y(0)} width={BED_W * f.s} height={BED_D * f.s} fill={rampColour(85, 0, 100)} /><Bedroom f={f} />{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2)}</>}</Stage>,
          },
        ]} />
        <HowSub>More rules of placing</HowSub>
        <HowList items={[
          "Each variant is also tried mirrored, so a piece with an open side can face either way.",
          "Corner variants (the corner bed, the kitchen's L) go into the room's corners; the kitchen counter follows its two walls even where they do not meet at 90°.",
          "The dining table is not tied to the room's walls: it may also line up with the edge of what the pieces before it left free.",
          "If every position of a piece would put its free area on a piece already placed, the engine keeps them anyway and notes a warning.",
          "Every room is furnished on its own; doors and windows count for the rooms they belong to.",
        ]} />
      </>,
    },
    {
      title: SCORE_SECTION,
      short: "The score",
      note: "the start apartment",
      body: <>
        <HowList items={[
          <span><b>Piece value</b> from the number of positions found: none 0, one 0.75, two or more 1.0.</span>,
          <span>When only a later variant fits, the value is multiplied by <b>0.85</b>.</span>,
          <span><b>Weights</b>: bedroom bed 0.6 and wardrobe 0.4; children's room bed 0.7 and wardrobe 0.3; in the other rooms every piece the same. Room score = 100 × the sum of value × weight.</span>,
          <span><b>Fallback pieces</b>: when a regular piece fits nowhere, smaller pieces are tried, one rule after another: a bathtub of 1.60 m instead of 1.70, a double bed of 1.60 m, a children's bed with 0.80 m at its end, shorter kitchen counters. The first rule that furnishes the whole room is used, and the room loses <b>2 points</b>. If none does, the regular result stands and the missing piece counts 0.</span>,
          <span>The <b>apartment score</b> is the mean of the room scores, weighted by floor area. Corridors are not scored.</span>,
        ]} />
        <div className="fu-how-row">{ScoreTable}<figure>{AptFigure}</figure></div>
      </>,
    },
    {
      title: "The housing guideline",
      short: "The guideline",
      note: "cited, not reproduced",
      body: <>
        <HowText>The furniture each room must hold, by room type and apartment size, follows the planning catalogue of HOWOGE, a Berlin housing company: "Das Wohnungsbewertungssystem für Neubauprojekte", Planungskatalog V 2.0, Stand September 2016 (confirmed by the project team). There, furnishability is checked by hand, with modules laid on the plan, and rated 1 to 3 points per room. The engine turns that check into rules; the comparison below is ours, page by page.</HowText>
        <HowText>One difference: where a module does not fit, the engine first tries smaller fallback pieces and takes 2 points off, instead of only marking the room as failed.</HowText>
        <HowText>The engine's repository also runs it over the public Neufert 4.0 dataset of 20,419 Swiss apartments.</HowText>
        {table(["HOWOGE planning catalogue, 2016", "Furnisher engine", "Relation"], GUIDE_ROWS)}
      </>,
    },
    {
      title: "Limits",
      body: (
        <CannotDo items={[
          { title: "Walk through the apartment", text: "Rooms are tested one by one; whether every room can be reached with its furniture is not checked." },
          { title: "Furnish halls, storage rooms, balconies", text: "There are no rules for them: they stay empty and are not scored." },
          { title: "Judge daylight, sound or cost", text: "It tests only whether furniture fits with its free areas." },
          { title: "Follow every catalogue size", text: "The shower's and the toilet's free areas are smaller than the catalogue's modules; the wardrobe's is 30 cm less deep." },
          { title: "Explain its weights", text: "How 0.6, 0.85 and the 2 points were chosen is not documented in the engine." },
        ]} />
      ),
    },
  ],
  sources: [RULE_SOURCE, ...FURNISHER_LINKS, BENCHMARK_DATA],
};
