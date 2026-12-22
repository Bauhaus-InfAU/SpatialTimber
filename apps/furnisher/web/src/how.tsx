// The Furnisher's "How it works" page, in depth: inputs and outputs drawn, the placing algorithm step by step, in ui's
// detailed format (HowPage). Every statement is backed by the engine at its pin (furniture set furnisher-8b81e91, 8130eaf with the living room fallbacks):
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
function Bedroom({ f, kinds = false, label }: { f: Frame; kinds?: boolean; label?: string }) {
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
      {label ? <T x={X(BED_W / 2)} y={Y(BED_D / 2) + 4} anchor="middle" w={600} c={INK} size={12}>{label}</T> : null}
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
// The drawings take the language: `de` picks the German words drawn in them; the English reads as before.
const L = (de: boolean, en: string, deText: string) => (de ? deText : en);
const ioFrame = () => frame(30, 22, 34);
const inRoom = (de: boolean) => (
  <HowSketch label={L(de, "The bedroom's outline with its room type", "Der Umriss des Schlafzimmers mit seinem Raumtyp")}>
    {(() => { const f = ioFrame(); return <><Bedroom f={f} kinds label={L(de, "Bedroom", "Schlafzimmer")} /><T x={22} y={22} c={GRAY} size={10}>{L(de, "4.85 × 2.975 m · thick: facade", "4,85 × 2,975 m · dick: Außenwand")}</T></>; })()}
  </HowSketch>
);
const inOpenings = (de: boolean) => (
  <HowSketch label={L(de, "The bedroom's door with the square kept clear, and its two windows", "Die Tür des Schlafzimmers mit der freizuhaltenden Türfläche und seine zwei Fenster")}>
    {(() => { const f = ioFrame(); return <><Bedroom f={f} />{f.door(DOOR)}{f.line(1.825, 0.12, 3.025, 0.12, { stroke: CLAY, strokeWidth: 2.5 })}{f.line(BED_W - 0.12, 0.8875, BED_W - 0.12, 2.0875, { stroke: CLAY, strokeWidth: 2.5 })}<T x={22} y={148} c={GRAY} size={10}>{L(de, "door square · window walls", "Türfläche · Fensterwände")}</T></>; })()}
  </HowSketch>
);
const inSize = (de: boolean) => (
  <HowSketch label={L(de, "The living room's sofa in a 1-room and in a 3-room apartment, with free areas", "Das Sofa des Wohnzimmers in einer 1-Zimmer- und einer 3-Zimmer-Wohnung, mit Bewegungsflächen")}>
    {(() => { const a = frame(30, 14, 40), b = frame(30, 96, 40); return <>
      {a.free([0, 0, 2.0, 1.3])}{a.foot([0.3, 0, 1.7, 0.8])}{a.line(0, 0, 2.0, 0, { stroke: CLAY, strokeWidth: 3 })}
      {b.free([0, 0, 4.1, 2.8])}{b.foot([0, 0, 3.1, 1.8])}{b.line(0, 0, 4.1, 0, { stroke: CLAY, strokeWidth: 3 })}
      <T x={14} y={96} c={INK2}>{L(de, "1 room", "1 Zimmer")}</T><T x={96} y={142} c={INK2}>{L(de, "3 rooms", "3 Zimmer")}</T><T x={14} y={28} c={GRAY} size={10}>{L(de, "sofa", "Sofa")}</T>
    </>; })()}
  </HowSketch>
);
const outFurniture = (de: boolean) => (
  <HowSketch label={L(de, "The bedroom furnished: bed in a corner and wardrobe, with their free areas", "Das möblierte Schlafzimmer: Bett in einer Ecke und Kleiderschrank, mit ihren Bewegungsflächen")}>
    {(() => { const f = ioFrame(); return <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2)}<T x={22} y={148} c={GRAY} size={10}>{L(de, "bed: 2 positions · wardrobe: 5", "Bett: 2 Positionen · Kleiderschrank: 5")}</T></>; })()}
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
const outScores = (de: boolean) => (
  <HowSketch label={L(de, "The start apartment with the score of every room; the corridor is not scored", "Die Startwohnung mit der Bewertung jedes Raums; der Flur wird nicht bewertet")}>
    <Apartment x={8} y={36} s={15} labels />
    <T x={8} y={24} c={GRAY} size={10}>{L(de, "rooms 0 to 100 · apartment 93.6", "Räume 0 bis 100 · Wohnung 93,6")}</T>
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
const setFigure = (de: boolean) => (
  <HowSketch label={L(de, "The bedroom set of a 3-room apartment: the double bed in two variants and the wardrobe in three, each with its free area", "Der Möbelsatz des Schlafzimmers einer 3-Zimmer-Wohnung: das Doppelbett in zwei Varianten und der Kleiderschrank in drei, jeweils mit Bewegungsfläche")} width={400} height={300}>
    <Piece x={14} y={18} free={[3.7, 3.0]} foot={[0.85, 0, 2.85, 2.1]} wall={[[0, 0, 3.7, 0]]} title={L(de, "Bed, variant 1", "Bett, Variante 1")} sub={L(de, "free 3.70 × 3.00", "frei 3,70 × 3,00")} />
    <Piece x={146} y={18} free={[2.9, 3.0]} foot={[0.8, 0, 2.8, 2.1]} wall={[[0, 0, 2.9, 0], [2.9, 0, 2.9, 3.0]]} title={L(de, "Variant 2, corner", "Variante 2, Ecke")} sub={L(de, "free 2.90 × 3.00", "frei 2,90 × 3,00")} />
    <Piece x={256} y={18} free={[2.8, 1.2]} foot={[0.05, 0, 2.75, 0.6]} wall={[[0, 0, 2.8, 0]]} title={L(de, "Wardrobe, variant 1", "Schrank, Variante 1")} sub={L(de, "2.70 m, free 1.20 deep", "2,70 m, frei 1,20 tief")} />
    <Piece x={256} y={110} free={[1.9, 1.2]} foot={[0.05, 0, 1.85, 0.6]} wall={[[0, 0, 1.9, 0]]} title={L(de, "Variant 2", "Variante 2")} sub={L(de, "1.80 m", "1,80 m")} />
    <Piece x={256} y={202} free={[1.0, 1.2]} foot={[0.05, 0, 0.95, 0.6]} wall={[[0, 0, 1.0, 0]]} title={L(de, "Variant 3", "Variante 3")} sub={L(de, "0.90 m", "0,90 m")} />
    {scaleBar(14, 289, 64, "2 m")}
    <rect x={146} y={256} width={14} height={8} fill="var(--st-gray-2)" fillOpacity={0.35} stroke={INK} /><T x={164} y={264} c={GRAY} size={10}>{L(de, "footprint", "Stellfläche")}</T>
    <rect x={146} y={270} width={14} height={8} fill="none" stroke={INK} strokeDasharray="3 2" /><T x={164} y={278} c={GRAY} size={10}>{L(de, "free area", "Bewegungsfläche")}</T>
    <path d="M146 288H160" stroke={CLAY} strokeWidth={3} /><T x={164} y={292} c={GRAY} size={10}>{L(de, "against the wall", "an der Wand")}</T>
  </HowSketch>
);
const SET_ROWS_DE: [string, string, string][] = [
  ["Schlafzimmer", "Bett, Kleiderschrank", "Doppelbett 2,00 × 2,10, frei 3,70 × 3,00 (in einer Ecke 2,90 × 3,00); Kleiderschrank 2,70, 1,80 oder 0,90 m, frei 1,20 tief"],
  ["Kinderzimmer", "Bett, Kleiderschrank", "Bett 1,00 × 2,10 in einer Ecke oder an einer Wand, frei 1,90 × 3,00; Kleiderschrank 1,80 oder 0,90 m"],
  ["Wohnzimmer", "Sofa, Esstisch", "1 Zimmer: Sofa 1,40 × 0,80, Tisch 1,40 × 0,80; 3 Zimmer: Sofa 3,10 × 1,80, Tisch 1,40 × 1,60"],
  ["Küche", "Küchenzeile", "1 Zimmer: 2,40 m in einer Ecke; 2 und 3 Zimmer: ein L aus 2,40 + 1,80 m oder eine Zeile von 3,60 m; 4 Zimmer: 3,00 + 2,40 m oder 4,80 m"],
  ["Bad", "Dusche oder Badewanne, WC-Becken, Waschtisch", "1 und 2 Zimmer: Dusche 0,90 × 0,90; 3 und 4 Zimmer: Badewanne 1,70 × 0,75; WC-Becken frei 0,90 × 1,20, Waschtisch 0,90 × 1,15"],
  ["WC", "WC-Becken, Waschtisch", "nur 4 Zimmer"],
];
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
const SCORE_ROWS_DE: { room: string; rows: string[][]; total: ReactNode }[] = [
  { room: "Schlafzimmer", rows: [["Bett", "2, nur Variante 2", "1,0 × 0,85 = 0,85", "0,6", "0,51"], ["Kleiderschrank", "5, Varianten 2 und 3", "1,0 × 0,85 = 0,85", "0,4", "0,34"]], total: <>100 × (0,51 + 0,34) = <b>85</b></> },
  { room: "Bad", rows: [["Badewanne 1,60 m", "5", "1,0", "1/3", "0,33"], ["WC-Becken", "4", "1,0", "1/3", "0,33"], ["Waschtisch", "3", "1,0", "1/3", "0,33"]], total: <>die Badewanne mit 1,70 m passt nirgends; mit der von 1,60 m: 100, minus 2 = <b>98</b></> },
  { room: "Küche", rows: [["Küchenzeile, L", "1", "0,75", "1", "0,75"]], total: <>100 × 0,75 = <b>75</b></> },
];
const scoreTable = (de: boolean) => (
  <table className="fu-how-table fu-how-score">
    <thead><tr>{(de ? ["Möbelstück", "Positionen", "Wert", "Gewichtung", "Anteil"] : ["Piece", "Positions", "Value", "Weight", "Share"]).map((h) => <th key={h}>{h}</th>)}</tr></thead>
    {(de ? SCORE_ROWS_DE : SCORE_ROWS).map((g) => (
      <tbody key={g.room}>
        <tr className="fu-how-group"><td colSpan={5}>{g.room}</td></tr>
        {g.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}
        <tr className="fu-how-total"><td colSpan={5}>{g.total}</td></tr>
      </tbody>
    ))}
  </table>
);
const aptFigure = (de: boolean) => (
  <HowFigure label={L(de, "The start apartment with each room coloured by its score; the corridor is not scored", "Die Startwohnung, jeder Raum nach seiner Bewertung eingefärbt; der Flur wird nicht bewertet")} legend={{ lo: "0", hi: "100" }}>
    <Apartment x={30} y={40} s={16} labels />
    <T x={30} y={30} c={GRAY}>{L(de, "Start apartment, 3 rooms, 70.0 m² scored", "Startwohnung, 3 Zimmer, 70,0 m² bewertet")}</T>
    <T x={30} y={161} c={INK2} size={10.5}>{L(de, "(85 × 14.4 + 100 × 10.7 + 100 × 32.0 + 98 × 4.1 + 75 × 8.9) ÷ 70.0", "(85 × 14,4 + 100 × 10,7 + 100 × 32,0 + 98 × 4,1 + 75 × 8,9) ÷ 70,0")}</T>
    <T x={30} y={182} w={600} c={INK} size={13}>{L(de, "= 93.6", "= 93,6")}</T>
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

const GUIDE_ROWS_DE: string[][] = [
  ["Ein Modul ist ein Möbelstück mit seiner Bewegungsfläche (S. 26)", "Eine Stellfläche mit ihrer Bewegungsfläche", "Gleiche Idee (unsere Lesart)"],
  ["Doppelbett 200 × 210 cm, Modul 370 × 300 cm (S. 30 bis 41)", "2,00 × 2,10 m, frei 3,70 × 3,00 m", "Gleich"],
  ["Zweisitzer 140 × 80 cm, Modul 200 × 130 cm", "Sofa der 1-Zimmer-Wohnung 1,40 × 0,80 m, frei 2,00 × 1,30 m", "Gleich"],
  ["Kleiderschrank aus drei Modulen zu 90 cm, Modul 280 × 150 cm", "2,70 m, frei 2,80 × 1,20 m", "Gleiche Breite, 30 cm weniger tief"],
  ["Dusche 90 × 90 cm, Modul 120 × 165 cm", "0,90 × 0,90 m, frei 0,90 × 1,28 m", "Kleinere Bewegungsfläche"],
  ["WC, Modul 185 × 135 cm", "frei 0,90 × 1,20 m", "Kleinere Bewegungsfläche"],
  ["1 bis 3 Punkte je Raum; 3 für mehr Module oder mehrere Stellvarianten (S. 28, S. 42 und 43)", "0, 0,75 oder 1,0 je Möbelstück nach der Zahl seiner Positionen", "Verwandt, auf anderer Skala (unsere Lesart)"],
  ["Räume nach Raumtyp mit 3, 2 oder 1 gewichtet (S. 28)", "Räume nach Wohnfläche gewichtet", "Anders"],
  ["Flächenspannen je Wohnungstyp (harte Faktoren)", "Nicht geprüft", "Nicht in der Engine"],
];

/** The scoring section's title: the app's "How scoring works" links open the page there. */
export const SCORE_SECTION = "The score, worked through";
/** The same section's title in the German page. */
export const SCORE_SECTION_DE = "Die Bewertung, durchgerechnet";

// The opening figure: the start apartment, the bedroom marked. In German the room's name sits under its badge, where
// the longer word has room inside the 400 px figure.
const whatYouSee = (de: boolean) => (
  <HowFigure label={L(de, "The start apartment with each room coloured by its score, the bedroom marked 85", "Die Startwohnung, jeder Raum nach seiner Bewertung eingefärbt, das Schlafzimmer mit 85 markiert")} legend={{ lo: "0", hi: "100" }}>
    <Apartment x={30} y={40} s={16} labels={false} />
    <path d={`M${30 + 12.5 * 16} ${40 + 1.5 * 16}V24H300`} stroke={INK2} fill="none" /><rect x={300} y={13} width={36} height={22} fill="var(--st-paper)" stroke={CLAY} />
    <T x={318} y={28.5} anchor="middle" w={600} c={INK} size={12}>85</T>{de ? <T x={318} y={50} anchor="middle">Schlafzimmer</T> : <T x={342} y={28.5}>bedroom</T>}
  </HowFigure>
);

// ---- the page ---------------------------------------------------------------------------------------------------------
export const FURNISHER_HOW: HowPage = {
  headline: "Rules that test whether a room can hold its furniture",
  kind: "Rule engine",
  lead: "You draw an apartment or load one. The Furnisher places the furniture each room needs, every piece with the free space in front of it, and counts in how many ways each piece fits. The result is a score from 0 to 100 for every room and for the apartment. No training behind it: only rules and a furniture library.",
  sections: [
    {
      title: "What you see",
      body: (
        <HowSplit figure={whatYouSee(false)}>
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
            { title: "Room outline and type", caption: "The inside of each room, a polygon in metres. Wall kinds are drawn by this app; the engine reads only the outline.", drawing: inRoom(false), facts: [{ label: "Shapes", value: "rectangles and L-shapes" }, { label: "Types", value: "bedroom, children's room, living room, kitchen, bathroom, WC" }] },
            { title: "Doors and windows", caption: "A door keeps a square clear in front of it; a window closes its wall to the wardrobe.", drawing: inOpenings(false), facts: [{ label: "Door square", value: "0.90 m", note: "0.80 m in a bathroom or WC" }, { label: "Window", value: "no wardrobe within 0.75 m" }] },
            { title: "Apartment size", caption: "1 to 4 rooms, counted from the living room, bedroom and children's rooms. It sets the furniture sizes.", drawing: inSize(false), facts: [{ label: "Libraries", value: "one per size, 1 to 4 rooms" }] },
          ]}
          engine={{ kind: "Rule engine", title: "Furnisher", detail: "rules and a furniture library", facts: [{ label: "Library", value: "58 pieces, 91 variants" }, { label: "Order", value: "fixed per room type" }, { label: "Time", value: "a few tenths of a second", note: "per apartment, in this app" }] }}
          outputs={[
            { title: "Furniture", caption: "One valid arrangement per room, and for every piece the number of positions it could take.", drawing: outFurniture(false) },
            { title: "Scores", caption: "A score of 0 to 100 per room, and for the apartment the rooms' scores weighted by floor area.", drawing: outScores(false), facts: [{ label: "Start apartment", value: "93.6" }] },
          ]}
        />
      ),
    },
    {
      title: "The furniture sets",
      body: <>
        <HowText>Each room type has a set of pieces in a fixed order, and each piece one or more variants in order of preference. A variant carries three shapes: its footprint, its free area (the footprint with the space needed in front of and beside it), and the edge that goes against the wall. Four libraries, one per apartment size, hold 50 pieces in 80 variants.</HowText>
        <div className="fu-how-row"><figure style={{ width: 400 }}>{setFigure(false)}</figure>{table(["Room", "In this order", "Sizes in metres"], SET_ROWS)}</div>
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
          <span><b>Fallback pieces</b>: when a regular piece fits nowhere, smaller pieces are tried, one rule after another: a bathtub of 1.60 m instead of 1.70, a double bed of 1.60 m, a children's bed with 0.80 m at its end, shorter kitchen counters, and in the living room first a sofa group and a dining table with less free area, then the sofa of a smaller apartment and a table with fewer seats. The first rule that furnishes the whole room is used, and the room loses <b>2 to 15 points</b>: 2 for less free area, 5 for a piece one size smaller, 10 for two sizes smaller, and the sum when two pieces change. If no rule does, the regular result stands and the missing piece counts 0.</span>,
          <span>The <b>apartment score</b> is the mean of the room scores, weighted by floor area. Corridors are not scored.</span>,
        ]} />
        <div className="fu-how-row">{scoreTable(false)}<figure>{aptFigure(false)}</figure></div>
      </>,
    },
    {
      title: "The housing guideline",
      short: "The guideline",
      note: "cited, not reproduced",
      body: <>
        <HowText>The furniture each room must hold, by room type and apartment size, follows the planning catalogue of HOWOGE, a Berlin housing company: "Das Wohnungsbewertungssystem für Neubauprojekte", Planungskatalog V 2.0, Stand September 2016 (confirmed by the project team). There, furnishability is checked by hand, with modules laid on the plan, and rated 1 to 3 points per room. The engine turns that check into rules; the comparison below is ours, page by page.</HowText>
        <HowText>One difference: where a module does not fit, the engine first tries smaller fallback pieces and takes 2 to 15 points off, instead of only marking the room as failed.</HowText>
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
          { title: "Explain its weights", text: "How 0.6, 0.85 and the deductions were chosen is not documented in the engine." },
        ]} />
      ),
    },
  ],
  sources: [RULE_SOURCE, ...FURNISHER_LINKS, BENCHMARK_DATA],
};

// ---- the page in German (APP_RULES 31): the same page, written for an architect in Germany, its drawings in German.
// The kinds ("Rule engine") stay codes: ui says them in German.
export const FURNISHER_HOW_DE: HowPage = {
  headline: "Regeln, die prüfen, ob ein Raum seine Möbel aufnehmen kann",
  kind: "Rule engine",
  lead: "Sie zeichnen eine Wohnung oder laden eine. Der Furnisher stellt die Möbel, die jeder Raum braucht, jedes Möbelstück mit der freien Fläche davor, und zählt, auf wie viele Arten jedes Möbelstück passt. Das Ergebnis ist eine Bewertung von 0 bis 100 für jeden Raum und für die Wohnung. Kein Training dahinter: nur Regeln und eine Möbelbibliothek.",
  sections: [
    {
      title: "Was Sie sehen",
      body: (
        <HowSplit figure={whatYouSee(true)}>
          <HowList items={[
            "Jeder Raum erhält die Möbelstücke, die sein Typ braucht, jedes mit seiner gestrichelt gezeichneten Bewegungsfläche.",
            "Kräftiger Farbton: jedes Möbelstück passt auf zwei oder mehr Arten. Heller Farbton: der Raum fasst seine Möbel gerade noch.",
            "Einen Raum wählen: seine Möbelstücke, ihre Positionen und was ein Möbelstück ausgeschlossen hat.",
          ]} />
        </HowSplit>
      ),
    },
    {
      title: "Eingaben und Ergebnisse",
      body: (
        <IoFigure
          inputs={[
            { title: "Raumumriss und Raumtyp", caption: "Die Innenkontur jedes Raums, ein Polygon in Metern. Die Wandarten zeichnet diese Anwendung; die Engine liest nur den Umriss.", drawing: inRoom(true), facts: [{ label: "Formen", value: "Rechtecke und L-Formen" }, { label: "Typen", value: "Schlafzimmer, Kinderzimmer, Wohnzimmer, Küche, Bad, WC" }] },
            { title: "Türen und Fenster", caption: "Eine Tür hält eine quadratische Fläche vor sich frei; ein Fenster sperrt seine Wand für den Kleiderschrank.", drawing: inOpenings(true), facts: [{ label: "Türfläche", value: "0,90 m", note: "0,80 m in Bad und WC" }, { label: "Fenster", value: "kein Kleiderschrank näher als 0,75 m" }] },
            { title: "Wohnungsgröße", caption: "1 bis 4 Zimmer, gezählt aus Wohnzimmer, Schlafzimmer und Kinderzimmern. Sie bestimmt die Größen der Möbel.", drawing: inSize(true), facts: [{ label: "Bibliotheken", value: "eine je Größe, 1 bis 4 Zimmer" }] },
          ]}
          engine={{ kind: "Rule engine", title: "Furnisher", detail: "Regeln und eine Möbelbibliothek", facts: [{ label: "Bibliothek", value: "58 Möbelstücke, 91 Varianten" }, { label: "Reihenfolge", value: "fest je Raumtyp" }, { label: "Zeit", value: "wenige Zehntelsekunden", note: "je Wohnung, in dieser Anwendung" }] }}
          outputs={[
            { title: "Möbel", caption: "Eine gültige Anordnung je Raum und für jedes Möbelstück die Zahl der Positionen, die es einnehmen könnte.", drawing: outFurniture(true) },
            { title: "Bewertungen", caption: "Eine Punktzahl von 0 bis 100 je Raum und für die Wohnung die Punktzahlen der Räume, nach Wohnfläche gewichtet.", drawing: outScores(true), facts: [{ label: "Startwohnung", value: "93,6" }] },
          ]}
        />
      ),
    },
    {
      title: "Die Möbelsätze",
      body: <>
        <HowText>Jeder Raumtyp hat einen Satz von Möbelstücken in fester Reihenfolge, jedes Möbelstück eine oder mehrere Varianten in der Reihenfolge des Vorzugs. Eine Variante trägt drei Formen: ihre Stellfläche, ihre Bewegungsfläche (die Stellfläche mit dem Platz, der davor und daneben gebraucht wird) und die Kante, die an der Wand steht. Vier Bibliotheken, eine je Wohnungsgröße, enthalten 50 Möbelstücke in 80 Varianten.</HowText>
        <div className="fu-how-row"><figure style={{ width: 400 }}>{setFigure(true)}</figure>{table(["Raum", "In dieser Reihenfolge", "Maße in Metern"], SET_ROWS_DE)}</div>
      </>,
    },
    {
      title: "Platzieren, Schritt für Schritt",
      short: "Platzieren",
      note: "das Schlafzimmer der Startwohnung",
      body: <>
        <HowText>Das Schlafzimmer der Startwohnung, 4,85 × 2,975 m, mit einer Tür und zwei Fenstern, so wie die Engine es möbliert. Ein Schlafzimmer verlangt ein Bett, dann einen Kleiderschrank.</HowText>
        <Walkthrough stages={[
          {
            title: "Freizuhaltendes markieren", by: "Rule engine",
            text: "Die Tür hält vor sich eine Fläche von 0,90 × 0,90 m frei, und kein Möbelstück steht in der Türöffnung. Die beiden Wände mit Fenstern sind für den Kleiderschrank gesperrt.",
            figure: <Stage label="Das Schlafzimmer mit Türfläche und markierten Fensterwänden" notes={[["Türfläche 0,90 m", 150], ["Fensterwände:", 64], ["kein Kleiderschrank", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.line(1.825, 0.1, 3.025, 0.1, { stroke: CLAY, strokeWidth: 2.5 })}{f.line(BED_W - 0.1, 0.8875, BED_W - 0.1, 2.0875, { stroke: CLAY, strokeWidth: 2.5 })}</>}</Stage>,
          },
          {
            title: "Bett, Variante 1: keine Position", by: "Rule engine",
            text: "Variante 1 stellt das Kopfende des Betts an eine Wand und braucht 3,70 m an der Wand entlang und 3,00 m in den Raum. Der Raum ist 2,975 m breit: an welche Wand das Bett auch kommt, es fehlen 2,5 cm.",
            steps: [
              "Eine Wand nehmen und in ihrer Flucht bis zur nächsten Wand verlängern.",
              "Sie überspringen, wenn sie kürzer ist als die Wandkante des Möbelstücks.",
              "In 40 Schritten an ihr entlanggehen; bei jedem einen Strahl in den Raum senden.",
              "Der Strahl der Stellfläche darf keine Wand, keine Türfläche und keine Bewegungsfläche eines anderen Möbelstücks erreichen; der Strahl der Bewegungsfläche keine Wand und keine Stellfläche.",
              "Die längste Folge guter Schritte ist der nutzbare Abschnitt. Das Möbelstück kommt in seine Mitte, und an beide Enden, wenn der Abschnitt mindestens das 1,4-Fache der Breite des Möbelstücks misst.",
            ],
            measured: [{ label: "Braucht", value: "3,70 × 3,00 m" }, { label: "Raum", value: "4,85 × 2,975 m" }, { label: "Positionen", value: "0" }],
            figure: <Stage label="Die erste Variante des Doppelbetts passt nicht: ihre Bewegungsfläche schneidet die Wände" notes={[["Bewegungsfläche 3,70 m", 64, true], ["Raum 2,975 m", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V1_FREE, true)}{f.foot(BED_V1)}</>}</Stage>,
          },
          {
            title: "Bett, Variante 2, in einer Ecke", by: "Rule engine",
            text: "Die zweite Variante schiebt das Bett in eine Ecke, mit 0,80 m frei an seiner offenen Seite: seine Bewegungsfläche misst 2,90 × 3,00 m. Es passt in 2 Ecken. Erst jetzt wählt die Engine zwischen ihnen.",
            steps: [
              "Das Bett in die erste Ecke stellen, den übrigen Raum danach möblieren und den Raum bewerten.",
              "Dasselbe mit der zweiten Ecke.",
              "Die Ecke mit der besseren Raumbewertung behalten; bei Gleichstand die zuerst gefundene.",
            ],
            measured: [{ label: "Positionen", value: "2" }, { label: "Variante", value: "2 von 2" }],
            figure: <Stage label="Das Bett in einer Ecke, seine Bewegungsfläche im Raum" notes={[["Bett in einer Ecke", 64, true], ["frei 2,90 × 3,00", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2, true)}</>}</Stage>,
          },
          {
            title: "Aus dem Raum nehmen", by: "Rule engine",
            text: "Stellfläche und Bewegungsfläche des Betts werden für das nächste Möbelstück aus dem Raum genommen. Bewegungsflächen dürfen sich überlagern; eine Stellfläche steht nie in einer Bewegungsfläche oder einer Türfläche. Jedes Möbelstück sieht nur, was die Möbelstücke davor übrig gelassen haben.",
            figure: <Stage label="Was nach dem Bett für den Kleiderschrank bleibt" notes={[["übrig für den", 64], ["Kleiderschrank", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.box(BED_V2_FREE, { fill: INK, fillOpacity: 0.18 })}{f.foot(BED_V2)}</>}</Stage>,
          },
          {
            title: "Der Kleiderschrank", by: "Rule engine",
            text: "Variante 1 mit 2,70 m findet keine Wand: zwei Wände haben Fenster, und die Türwand ist durch die Türfläche und die Bewegungsfläche des Betts unterbrochen. Variante 2 mit 1,80 m passt an 2 Positionen, Variante 3 mit 0,90 m an 3. Die Engine stellt die erste Variante, die passt: 1,80 m, mit insgesamt 5 Positionen.",
            measured: [{ label: "2,70 m", value: "0 Positionen" }, { label: "1,80 m", value: "2 Positionen" }, { label: "0,90 m", value: "3 Positionen" }],
            figure: <Stage label="Der Kleiderschrank von 1,80 m an der Innenwand neben der Tür" notes={[["Kleiderschrank 1,80 m", 64, true], ["frei 1,20 m tief", 80]]}>{(f) => <><Bedroom f={f} />{f.door(DOOR)}{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2, true)}</>}</Stage>,
          },
          {
            title: "Die Bewertung des Raums", by: "Rule engine",
            text: "Beide Möbelstücke haben zwei oder mehr Positionen, also ist jedes 1,0 wert; beide passen nur als spätere Variante, also zählt jedes 0,85. Im Schlafzimmer wiegt das Bett 0,6 und der Kleiderschrank 0,4.",
            measured: [{ label: "Bett", value: "0,85 × 0,6 = 0,51" }, { label: "Kleiderschrank", value: "0,85 × 0,4 = 0,34" }, { label: "Raum", value: "100 × 0,85 = 85" }],
            figure: <Stage label="Das möblierte Schlafzimmer, eingefärbt nach seiner Punktzahl von 85" notes={[["85", 64, true], ["von 100", 80]]}>{(f) => <><rect x={f.X(0)} y={f.Y(0)} width={BED_W * f.s} height={BED_D * f.s} fill={rampColour(85, 0, 100)} /><Bedroom f={f} />{f.free(BED_V2_FREE)}{f.foot(BED_V2)}{f.free(WARD_V2_FREE)}{f.foot(WARD_V2)}</>}</Stage>,
          },
        ]} />
        <HowSub>Weitere Regeln des Platzierens</HowSub>
        <HowList items={[
          "Jede Variante wird auch gespiegelt probiert, sodass ein Möbelstück mit offener Seite in beide Richtungen zeigen kann.",
          "Eckvarianten (das Eckbett, das L der Küche) kommen in die Ecken des Raums; die Küchenzeile folgt ihren zwei Wänden auch dort, wo diese sich nicht im rechten Winkel treffen.",
          "Der Esstisch ist nicht an die Wände des Raums gebunden: er darf sich auch an der Kante dessen ausrichten, was die Möbelstücke davor frei gelassen haben.",
          "Würde jede Position eines Möbelstücks seine Bewegungsfläche auf ein schon gestelltes Möbelstück legen, behält die Engine sie trotzdem und vermerkt eine Warnung.",
          "Jeder Raum wird für sich möbliert; Türen und Fenster zählen für die Räume, zu denen sie gehören.",
        ]} />
      </>,
    },
    {
      title: SCORE_SECTION_DE,
      short: "Die Bewertung",
      note: "die Startwohnung",
      body: <>
        <HowList items={[
          <span><b>Wert eines Möbelstücks</b> aus der Zahl der gefundenen Positionen: keine 0, eine 0,75, zwei oder mehr 1,0.</span>,
          <span>Passt nur eine spätere Variante, wird der Wert mit <b>0,85</b> multipliziert.</span>,
          <span><b>Gewichtungen</b>: im Schlafzimmer Bett 0,6 und Kleiderschrank 0,4; im Kinderzimmer Bett 0,7 und Kleiderschrank 0,3; in den übrigen Räumen jedes Möbelstück gleich. Raumbewertung = 100 × Summe aus Wert × Gewicht.</span>,
          <span><b>Ersatzmöbel</b>: Passt ein reguläres Möbelstück nirgends, werden kleinere probiert, eine Regel nach der anderen: eine Badewanne von 1,60 m statt 1,70 m, ein Doppelbett von 1,60 m, ein Kinderbett mit 0,80 m am Fußende, kürzere Küchenzeilen, im Wohnzimmer erst Sofagruppe und Esstisch mit weniger Bewegungsfläche, dann das Sofa einer kleineren Wohnung und ein Esstisch mit weniger Plätzen. Die erste Regel, die den ganzen Raum möbliert, gilt, und der Raum verliert <b>2 bis 15 Punkte</b>: 2 für weniger Bewegungsfläche, 5 für ein Möbelstück, das eine Größe kleiner ist, 10 für zwei Größen kleiner, und die Summe, wenn sich zwei Möbelstücke ändern. Gelingt das mit keiner Regel, bleibt das reguläre Ergebnis, und das fehlende Möbelstück zählt 0.</span>,
          <span>Die <b>Bewertung der Wohnung</b> ist der Mittelwert der Raumbewertungen, nach Wohnfläche gewichtet. Flure werden nicht bewertet.</span>,
        ]} />
        <div className="fu-how-row">{scoreTable(true)}<figure>{aptFigure(true)}</figure></div>
      </>,
    },
    {
      title: "Der Planungskatalog",
      short: "Der Katalog",
      note: "zitiert, nicht wiedergegeben",
      body: <>
        <HowText>Welche Möbel jeder Raum nach Raumtyp und Wohnungsgröße aufnehmen muss, folgt dem Planungskatalog der HOWOGE, einer Berliner Wohnungsbaugesellschaft: „Das Wohnungsbewertungssystem für Neubauprojekte“, Planungskatalog V 2.0, Stand September 2016 (vom Projektteam bestätigt). Dort wird die Möblierbarkeit von Hand geprüft, mit Modulen, die auf den Grundriss gelegt werden, und mit 1 bis 3 Punkten je Raum bewertet. Die Engine macht aus dieser Prüfung Regeln; der Vergleich unten ist unserer, Seite für Seite.</HowText>
        <HowText>Ein Unterschied: Wo ein Modul nicht passt, probiert die Engine zuerst kleinere Ersatzmöbel und zieht 2 bis 15 Punkte ab, statt den Raum nur als nicht erfüllt zu kennzeichnen.</HowText>
        <HowText>Das Repository der Engine wendet sie außerdem auf den öffentlichen Datensatz Neufert 4.0 mit 20.419 Schweizer Wohnungen an.</HowText>
        {table(["HOWOGE-Planungskatalog, 2016", "Furnisher-Engine", "Verhältnis"], GUIDE_ROWS_DE)}
      </>,
    },
    {
      title: "Grenzen",
      body: (
        <CannotDo items={[
          { title: "Die Wohnung begehen", text: "Die Räume werden einzeln geprüft; ob jeder Raum mit seinen Möbeln erreichbar ist, wird nicht geprüft." },
          { title: "Flure, Abstellräume und Balkone möblieren", text: "Für sie gibt es keine Regeln: sie bleiben leer und werden nicht bewertet." },
          { title: "Tageslicht, Schallschutz oder Kosten beurteilen", text: "Die Engine prüft nur, ob Möbel mit ihren Bewegungsflächen passen." },
          { title: "Jedes Maß des Katalogs einhalten", text: "Die Bewegungsflächen von Dusche und WC-Becken sind kleiner als die Module des Katalogs; die des Kleiderschranks ist 30 cm weniger tief." },
          { title: "Ihre Gewichtungen begründen", text: "Wie 0,6, 0,85 und die Abzüge gewählt wurden, ist in der Engine nicht dokumentiert." },
        ]} />
      ),
    },
  ],
  sources: [RULE_SOURCE, ...FURNISHER_LINKS, BENCHMARK_DATA],
};
