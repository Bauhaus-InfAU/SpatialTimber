// The drawings of Structure Check's "How it works" (inputs and outputs drawn, the algorithms step by
// step). Every raster, value and wall here is a real answer of the structure service (howData.ts, from mock/howdata.py):
// the start building, 40 x 13.75 m, three floors, after the model's four best walls (and, for the gradient, before them).
// Rasters are drawn as the model sees them: one square per pixel of the 32 x 96 grid, row 0 at the bottom.
import type { ReactNode } from "react";
import { HowSketch, MEASURE_RAMP, SketchArrow, SketchDim, SketchStack, num, rampColour, useLang, utilColour } from "@spatialtimber/ui";
import { HOW_DATA } from "./howData";
import type { HowPiece } from "./howData";

const D = HOW_DATA, H = D.grid.h, W = D.grid.w, G = D.grid.cell, N = D.grid.floors;
const LV = D.final.levels;
type Pix = [number, number, string];

const INK = "var(--st-ink)", INK2 = "var(--st-ink-2)", CLAY = "var(--st-clay)", FAINT = "color-mix(in srgb, var(--st-ink) 16%, transparent)";
const t = (cls = "") => "st-sk-t" + (cls ? " st-sk-t--" + cls : "");
/** the language of the page (APP_RULES 31: every label of a drawing in both): s(en, de) the words, n(v, digits) a number */
function useSay() { const L = useLang(); return { L, s: (en: string, de: string) => (L === "de" ? de : en), n: (v: number, d = 0) => num(v, d, L) }; }

/** pixels as one path per colour, (x0, y0) the raster's top left, s units a pixel */
function Pixels({ px, s, x0, y0 }: { px: Pix[]; s: number; x0: number; y0: number }) {
  const by = new Map<string, string[]>();
  for (const [r, c, col] of px) {
    const d = `M${(x0 + c * s).toFixed(2)} ${(y0 + (H - 1 - r) * s).toFixed(2)}h${s}v${s}h${-s}z`;
    (by.get(col) ?? by.set(col, []).get(col)!).push(d);
  }
  return <g>{[...by].map(([col, ds]) => <path key={col} d={ds.join("")} fill={col} />)}</g>;
}
/** a node of the grid (wall ends, supports) on screen */
const nodeXY = (r: number, c: number, s: number, x0: number, y0: number): [number, number] => [x0 + c * s, y0 + (H - r) * s];
const worldNode = (p: number[]): [number, number] => [D.grid.offR + Math.round((p[1] - D.grid.y0) / G), D.grid.offC + Math.round((p[0] - D.grid.x0) / G)];

// ---------------------------------------------------------------- the layers, as the model reads and writes them
/** input channel ch of the start building with its four walls (stbridge encode: floor k uses 3k, 3k+1, 3k+2; the slab
 *  above the top floor, the roof, goes into 3N; 16 the supports) */
function inputPx(ch: number, col = INK2): Pix[] {
  if (ch === 16) return D.supports.map(([r, c]) => [r, c, CLAY]);
  const k = Math.floor(ch / 3), kind = ch % 3;
  if (k > N || (k === N && kind > 0)) return [];
  const L = LV[k];
  return (kind === 0 ? L.slab : kind === 1 ? L.xw : L.yw).map((p) => [p[0], p[1], col]);
}
/** output channel ch: utilisation (0 to 15, the same pixels as the input) or slab displacement (16 + level) */
function outputPx(ch: number, dMax: number): Pix[] {
  if (ch >= 16) { const k = ch - 16; return k <= N ? LV[k].slab.map((p) => [p[0], p[1], rampColour(Math.abs(p[3]), 0, dMax)]) : []; }
  const k = Math.floor(ch / 3), kind = ch % 3;
  if (k > N || (k === N && kind > 0)) return [];
  const L = LV[k];
  return (kind === 0 ? L.slab : kind === 1 ? L.xw : L.yw).map((p) => [p[0], p[1], utilColour(p[2])]);
}
const D_MAX = Math.max(...LV.flatMap((L) => L.slab.map((p) => Math.abs(p[3]))));
/** the three layers the engine adds itself (inference.py): position along, across, nearness to a support exp(-0.2 d) */
function helperPx(which: 0 | 1 | 2): Pix[] {
  const out: Pix[] = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let v: number;
    if (which === 0) v = c / (W - 1);
    else if (which === 1) v = r / (H - 1);
    else v = Math.exp(-0.2 * Math.min(...D.supports.map(([sr, sc]) => Math.hypot(sr - r, sc - c))));
    out.push([r, c, MEASURE_RAMP[Math.min(9, Math.floor(v * 10))]]);
  }
  return out;
}

function Thumb({ x, y, s, px, title, sub }: { x: number; y: number; s: number; px: Pix[]; title: string; sub?: string }) {
  const say = useSay();
  return (
    <g>
      <text className={t(px.length ? "ink" : "")} x={x} y={y - 5}>{title}</text>
      {sub ? <text className={t()} x={x + W * s} y={y - 5} textAnchor="end">{sub}</text> : null}
      <rect x={x} y={y} width={W * s} height={H * s} fill="var(--st-canvas)" stroke="var(--st-line)" />
      <Pixels px={px} s={s} x0={x} y0={y} />
      {!px.length ? <text className={t()} x={x + (W * s) / 2} y={y + (H * s) / 2 + 4} textAnchor="middle">{say.s("all zero", "alles null")}</text> : null}
    </g>
  );
}

/** All 20 layers the network reads: 17 from the building, 3 added by the engine. */
export function InputAtlas() {
  const { s: say } = useSay();
  const ROWS = [1, 2, 3, 4, 5].map((k) => say(`Floor ${k}`, `Geschoss ${k}`));
  const s = 2, cw = W * s, gap = 18, lx = 0, x0 = 112, rh = H * s + 30;
  const cell = (row: number, col: number) => [x0 + col * (cw + gap), 22 + row * rh] as const;
  const names = [say("slab", "Decke"), say("X walls", "X-Wände"), say("Y walls", "Y-Wände")];
  const items: ReactNode[] = [];
  for (let k = 0; k < 5; k++) {
    items.push(<text key={"l" + k} className={t("ink")} x={lx} y={cell(k, 0)[1] + 20}>{ROWS[k]}</text>);
    if (k === N) items.push(<text key="roof" className={t()} x={lx} y={cell(k, 0)[1] + 34}>{say("here: the roof", "hier: das Dach")}</text>);
    for (let j = 0; j < 3; j++) { const ch = 3 * k + j, [x, y] = cell(k, j); items.push(<Thumb key={ch} x={x} y={y} s={s} px={inputPx(ch)} title={`${ch} · ${names[j]}`} />); }
  }
  items.push(<text key="l5" className={t("ink")} x={lx} y={cell(5, 0)[1] + 20}>{say("Top, supports", "Oben, Auflager")}</text>);
  items.push(<Thumb key={15} x={cell(5, 0)[0]} y={cell(5, 0)[1]} s={s} px={inputPx(15)} title={say("15 · slab over floor 5", "15 · Decke über Geschoss 5")} />);
  items.push(<Thumb key={16} x={cell(5, 1)[0]} y={cell(5, 1)[1]} s={s} px={inputPx(16)} title={say("16 · supports", "16 · Auflager")} sub={say("one pixel each", "je ein Pixel")} />);
  const hy = 6 * rh + 22;
  items.push(<text key="lh" className={t("key")} x={lx} y={hy + 20}>{say("Added by", "Ergänzt von")}</text>, <text key="lh2" className={t("key")} x={lx} y={hy + 34}>{say("the engine", "der Engine")}</text>);
  const hn = [say("17 · position along", "17 · Lage längs"), say("18 · position across", "18 · Lage quer"), say("19 · near a support", "19 · Nähe zum Auflager")];
  ([0, 1, 2] as const).forEach((h) => items.push(<Thumb key={"h" + h} x={cell(6, h)[0]} y={hy} s={s} px={helperPx(h)} title={hn[h]} />));
  const width = x0 + 3 * cw + 2 * gap + 4, height = hy + H * s + 8;
  return <HowSketch label={say("The twenty input layers of the example building: per floor its slab, X walls and Y walls, the roof slab in channel 9, the supports in 16, and three helper layers added by the engine", "Die zwanzig Eingabeebenen des Beispielgebäudes: je Geschoss seine Decke, X-Wände und Y-Wände, die Dachdecke in Kanal 9, die Auflager in 16 und drei Hilfsebenen, die die Engine ergänzt")} width={width} height={height} grid={false}>{items}</HowSketch>;
}

/** All 22 layers the network writes, per level: utilisation of slab, X walls, Y walls, and the slab's displacement. */
export function OutputAtlas() {
  const { s: say } = useSay();
  const s = 1.55, cw = W * s, gap = 14, x0 = 96, rh = H * s + 28;
  const cell = (row: number, col: number) => [x0 + col * (cw + gap), 20 + row * rh] as const;
  const names = [say("slab", "Decke"), say("X walls", "X-Wände"), say("Y walls", "Y-Wände")];
  const items: ReactNode[] = [];
  for (let k = 0; k < 6; k++) {
    items.push(<text key={"l" + k} className={t("ink")} x={0} y={cell(k, 0)[1] + 18}>{k === 5 ? say("Over floor 5", "Über Geschoss 5") : say(`Level ${k + 1}`, `Lage ${k + 1}`)}</text>);
    if (k === 3) items.push(<text key="roof" className={t()} x={0} y={cell(k, 0)[1] + 32}>{say("here: the roof", "hier: das Dach")}</text>);
    for (let j = 0; j < 3; j++) {
      const ch = 3 * k + j; if (k === 5 && j > 0) continue;
      const [x, y] = cell(k, j); items.push(<Thumb key={ch} x={x} y={y} s={s} px={outputPx(ch, D_MAX)} title={`${ch} · ${names[j]}`} />);
    }
    const [x, y] = cell(k, 3); items.push(<Thumb key={16 + k} x={x} y={y} s={s} px={outputPx(16 + k, D_MAX)} title={`${16 + k} · ${say("displacement", "Verformung")}`} />);
  }
  const width = x0 + 4 * cw + 3 * gap + 4, height = 20 + 6 * rh;
  return <HowSketch label={say("The twenty-two output layers of the example building: per level the utilisation of its slab, X walls and Y walls, and the displacement of its slab", "Die zweiundzwanzig Ausgabeebenen des Beispielgebäudes: je Lage die Ausnutzung ihrer Decke, X-Wände und Y-Wände und die Verformung ihrer Decke")} width={width} height={height} grid={false}>{items}</HowSketch>;
}

// ---------------------------------------------------------------- small drawings (240 x 160)
const S = 2.0, FX = 10, FY = 36; // the full raster in a 240 x 160 sketch

/** the building on the full raster: floor 1's slab, its walls, the supports; the raster's size dimensioned */
export function GridSketch() {
  const L = LV[0], { s, n } = useSay();
  return (
    <HowSketch label={s("Floor 1 of the example building placed in the middle of the 32 by 96 grid, long side along the 96 columns, with its walls and supports", "Geschoss 1 des Beispielgebäudes mittig im Raster von 32 mal 96, die lange Seite entlang der 96 Spalten, mit seinen Wänden und Auflagern")}>
      <rect x={FX} y={FY} width={W * S} height={H * S} fill="none" stroke="var(--st-ink-2)" strokeDasharray="3 2" />
      <Pixels px={L.slab.map((p) => [p[0], p[1], FAINT])} s={S} x0={FX} y0={FY} />
      <Pixels px={[...L.xw, ...L.yw].map((p) => [p[0], p[1], INK])} s={S} x0={FX} y0={FY} />
      <Pixels px={D.supports.map(([r, c]) => [r, c, CLAY])} s={S} x0={FX} y0={FY} />
      <SketchDim x1={FX} y1={FY} x2={FX + W * S} y2={FY} label={s(`96 nodes · ${n(59.375, 3)} m`, `96 Knoten · ${n(59.375, 3)} m`)} off={12} />
      <SketchDim x1={FX + W * S} y1={FY} x2={FX + W * S} y2={FY + H * S} label={`32 · ${n(19.4, 1)} m`} off={10} />
      <text className={t()} x={FX} y={FY + H * S + 16}>{s(`${n(0.625, 3)} m a pixel · the building centred`, `${n(0.625, 3)} m je Pixel · das Gebäude mittig`)}</text>
    </HowSketch>
  );
}
/** what one pixel of each kind means: a slab cell, the side of a cell (a wall piece), a node (a support) */
export function PixelSketch() {
  const say = useSay();
  const s = 34, x0 = 30, y0 = 30, nodes: ReactNode[] = [];
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= 4; c++) nodes.push(<circle key={`${r}.${c}`} cx={x0 + c * s} cy={y0 + r * s} r={1.6} fill="var(--st-gray)" />);
  return (
    <HowSketch label={say.s("Three by four cells of the grid: a slab cell shaded, an X wall piece on the side of a cell, a Y wall piece, a support on a node", "Drei mal vier Zellen des Rasters: eine Deckenzelle schattiert, ein X-Wandstück an der Seite einer Zelle, ein Y-Wandstück, ein Auflager auf einem Knoten")}>
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} className="st-sk-cell" x={x0 + c * s} y={y0 + r * s} width={s} height={s} />))}
      <rect x={x0 + s} y={y0 + s} width={s} height={s} fill={FAINT} />
      {nodes}
      <path d={`M${x0} ${y0 + 2 * s}H${x0 + 2 * s}`} stroke={INK} strokeWidth={4} />
      <path d={`M${x0 + 3 * s} ${y0}V${y0 + 2 * s}`} stroke={INK} strokeWidth={4} />
      <path className="st-sk st-sk--key" d={`M${x0 + 4 * s} ${y0 + 3 * s}l-6 10h12z`} />
      <text className={t("ink")} x={x0 + 1.5 * s} y={y0 + 1.5 * s + 4} textAnchor="middle">{say.s("slab", "Decke")}</text>
      <text className={t()} x={x0 + s} y={y0 + 2 * s + 14} textAnchor="middle">{say.s("2 X wall pixels", "2 X-Wandpixel")}</text>
      <text className={t()} x={x0 + 3 * s + 6} y={y0 + s - 4}>{say.s("Y wall", "Y-Wand")}</text>
      <text className={t("key")} x={x0 + 4 * s - 6} y={y0 + 3 * s + 24} textAnchor="end">{say.s("support on a node", "Auflager auf einem Knoten")}</text>
      <SketchDim x1={x0} y1={y0} x2={x0 + s} y2={y0} label={`${say.n(0.625, 3)} m`} off={10} />
    </HowSketch>
  );
}
export function StackSketch({ keyed }: { keyed?: boolean }) {
  const { s } = useSay();
  return (
    <HowSketch label={s("Seventeen layers stacked: per floor a slab, X walls and Y walls, then the roof and the supports", "Siebzehn Ebenen gestapelt: je Geschoss eine Decke, X-Wände und Y-Wände, dann das Dach und die Auflager")}>
      <SketchStack x={30} y={88} w={96} h={42} n={17} names={[s("slab, X, Y a floor", "3 je Geschoss"), s("the roof", "das Dach"), s("the supports", "die Auflager")]} keyed={keyed} />
    </HowSketch>
  );
}
export function HelperSketch() {
  const { s: say } = useSay();
  const s = 1.15, x = 30;
  return (
    <HowSketch label={say("The three helper layers the engine adds: the position along the grid, across it, and the nearness to a support", "Die drei Hilfsebenen, die die Engine ergänzt: die Lage längs im Raster, quer dazu und die Nähe zu einem Auflager")}>
      {([0, 1, 2] as const).map((h) => (
        <g key={h}>
          <rect x={x} y={14 + h * 46} width={W * s} height={H * s} fill="var(--st-canvas)" stroke="var(--st-line)" />
          <Pixels px={helperPx(h)} s={s} x0={x} y0={14 + h * 46} />
          <text className={t()} x={x + W * s + 6} y={14 + h * 46 + 22}>{[say("along", "längs"), say("across", "quer"), say("near a support", "Nähe Auflager")][h]}</text>
        </g>
      ))}
    </HowSketch>
  );
}
export function UtilSketch({ level = 0 }: { level?: number }) {
  const L = LV[level], { s } = useSay();
  return (
    <HowSketch label={s("Floor 1's utilisation as the model writes it: slab cells and wall pixels coloured from oat (idle) to clay (near the limit), ink over 1.0", "Die Ausnutzung von Geschoss 1, wie das Modell sie schreibt: Deckenzellen und Wandpixel gefärbt von hell (ungenutzt) bis Tonrot (nahe der Grenze), dunkel über 1,0")}>
      <rect x={FX} y={FY} width={W * S} height={H * S} fill="none" stroke="var(--st-line)" />
      <Pixels px={L.slab.map((p) => [p[0], p[1], utilColour(p[2])])} s={S} x0={FX} y0={FY} />
      <Pixels px={[...L.xw, ...L.yw].map((p) => [p[0], p[1], utilColour(p[2])])} s={S} x0={FX} y0={FY} />
      <text className={t()} x={FX} y={FY + H * S + 16}>{s("floor 1 · slab and walls in one picture", "Geschoss 1 · Decke und Wände in einem Bild")}</text>
    </HowSketch>
  );
}
export function DispSketch({ level = 0 }: { level?: number }) {
  const { s } = useSay();
  const L = LV[level], m = Math.max(...L.slab.map((p) => Math.abs(p[3])));
  return (
    <HowSketch label={s("The displacement of floor 1's slab: deepest where the slab spans furthest between walls", "Die Verformung der Decke von Geschoss 1: am tiefsten, wo die Decke am weitesten zwischen Wänden spannt")}>
      <rect x={FX} y={FY} width={W * S} height={H * S} fill="none" stroke="var(--st-line)" />
      <Pixels px={L.slab.map((p) => [p[0], p[1], rampColour(Math.abs(p[3]), 0, m)])} s={S} x0={FX} y0={FY} />
      <text className={t()} x={FX} y={FY + H * S + 16}>{s("floor 1 · relative, its largest value = clay", "Geschoss 1 · relativ, ihr größter Wert = Tonrot")}</text>
    </HowSketch>
  );
}
/** the plan as drawn: floor 1's walls as lines on the nodes, supports as triangles */
function planWalls(level: number, s: number, x0: number, y0: number, colour?: (u: number) => string, inner = true) {
  const L = LV[level], seg: ReactNode[] = [];
  for (const [list, kind] of [[L.xw, 0], [L.yw, 1]] as const) for (const p of list) {
    if (!inner && p[3] === 2) continue;
    const [ax, ay] = nodeXY(p[0], p[1], s, x0, y0), [bx, by] = kind === 0 ? nodeXY(p[0], p[1] + 1, s, x0, y0) : nodeXY(p[0] + 1, p[1], s, x0, y0);
    seg.push(<path key={`${kind}.${p[0]}.${p[1]}`} d={`M${ax} ${ay}L${bx} ${by}`} stroke={colour ? colour(p[2]) : INK} strokeWidth={colour ? 3 : 2} strokeLinecap="square" />);
  }
  return seg;
}
// the plan's own frame: the footprint fills the sketch
const PS = 3.4, PX = 12 - D.grid.offC * PS, PY = 30 - (H - D.grid.offR - D.grid.ny) * PS;
export function PlanSketch({ coloured }: { coloured?: boolean }) {
  const { s } = useSay();
  return (
    <HowSketch label={coloured ? s("Floor 1 back on the plan, every 0.625 m wall piece in the colour of its utilisation", "Geschoss 1 zurück im Grundriss, jedes Wandstück von 0,625 m in der Farbe seiner Ausnutzung") : s("Floor 1 as drawn: the facade, two cores and the model's four walls, the supports along the facade", "Geschoss 1 wie gezeichnet: die Fassade, zwei Kerne und die vier Wände des Modells, die Auflager entlang der Fassade")}>
      {planWalls(0, PS, PX, PY, coloured ? utilColour : undefined)}
      {!coloured ? D.supports.map(([r, c]) => { const [x, y] = nodeXY(r, c, PS, PX, PY); return <rect key={`${r}.${c}`} x={x - 2.5} y={y - 2.5} width={5} height={5} fill={CLAY} />; }) : null}
      <SketchDim x1={PX + D.grid.offC * PS} y1={PY + (H - D.grid.offR) * PS + 10} x2={PX + (D.grid.offC + D.grid.nx) * PS} y2={PY + (H - D.grid.offR) * PS + 10} label="40 m" off={-8} />
    </HowSketch>
  );
}
export function NetSketch() {
  const { s } = useSay();
  return (
    <HowSketch label={s("Twenty layers go into the network, twenty-two come out", "Zwanzig Ebenen gehen in das Netz, zweiundzwanzig kommen heraus")}>
      <SketchStack x={14} y={96} w={46} h={30} n={20} step={3} />
      <path className="st-sk st-sk--key st-sk-fill--key" d="M104 40L136 64V96L104 120Z" />
      <path className="st-sk st-sk--key st-sk-fill--key" d="M168 40L136 64V96L168 120Z" />
      <SketchArrow points={[[88, 80], [102, 80]]} />
      <text className={t("ink")} x={136} y={140} textAnchor="middle">{s("U-Net · one pass", "U-Net · ein Durchlauf")}</text>
      <SketchStack x={178} y={96} w={30} h={30} n={22} step={3} />
    </HowSketch>
  );
}
export function ScaleSketch() {
  const { s } = useSay();
  return (
    <HowSketch label={s("The raw output is multiplied by 85 for utilisation and by 10 for displacement, and set to zero where the input has no material", "Die Rohausgabe wird für die Ausnutzung mit 85 und für die Verformung mit 10 multipliziert und auf null gesetzt, wo die Eingabe kein Material hat")}>
      <rect className="st-sk" x={20} y={40} width={60} height={40} /><text className={t()} x={50} y={64} textAnchor="middle">{s("raw", "roh")}</text>
      <SketchArrow points={[[84, 60], [112, 60]]} label="× 85, × 10" at={[78, 50]} />
      <rect className="st-sk" x={116} y={40} width={60} height={40} /><text className={t()} x={146} y={64} textAnchor="middle">{s("real", "real")}</text>
      <SketchArrow points={[[180, 60], [204, 60]]} />
      <rect className="st-sk st-sk--key" x={206} y={40} width={22} height={40} />
      <text className={t()} x={20} y={110}>{s("utilisation × 85 · displacement × 10", "Ausnutzung × 85 · Verformung × 10")}</text>
      <text className={t()} x={20} y={126}>{s("then × the input: zero where nothing stands", "dann × die Eingabe: null, wo nichts steht")}</text>
    </HowSketch>
  );
}
/** the summary: a histogram of every loaded pixel's utilisation, its 99th percentile and its largest value */
export function SummarySketch() {
  const { s, n: fmt } = useSay();
  const sup = new Set(D.supports.map(([r, c]) => `${r},${c}`));
  const nearSupport = (r: number, c: number) => [[r, c], [r + 1, c], [r, c + 1], [r + 1, c + 1]].some(([a, b]) => sup.has(`${a},${b}`));
  const vals: number[] = [];
  for (const L of LV) { for (const p of L.slab) if (!nearSupport(p[0], p[1])) vals.push(p[2]); for (const p of [...L.xw, ...L.yw]) vals.push(p[2]); }
  const bins = 16, top = 1.6, n = Array(bins).fill(0);
  for (const v of vals) n[Math.min(bins - 1, Math.floor((v / top) * bins))]++;
  const mx = Math.max(...n), x0 = 20, bw = 12.5, base = 120, X = (u: number) => x0 + (Math.min(u, top) / top) * bins * bw;
  const p99 = D.final.measures.p99_util;
  return (
    <HowSketch label={s(`Every loaded pixel's utilisation as a histogram; 99 of 100 lie below ${fmt(p99, 2)}`, `Die Ausnutzung jedes belasteten Pixels als Histogramm; 99 von 100 liegen unter ${fmt(p99, 2)}`)}>
      {n.map((v, i) => <rect key={i} x={x0 + i * bw + 1} y={base - (v / mx) * 80} width={bw - 2} height={(v / mx) * 80} fill={utilColour((i + 0.5) * (top / bins))} />)}
      <path className="st-sk" d={`M${x0} ${base}H${x0 + bins * bw}`} />
      <path d={`M${X(p99)} ${base + 4}V30`} stroke={CLAY} strokeWidth={1.6} />
      <text className={t("key")} x={X(p99) - 4} y={28} textAnchor="end">{s(`99 of 100 below ${fmt(p99 * 100)} %`, `99 von 100 unter ${fmt(p99 * 100)} %`)}</text>
      <path d={`M${X(1)} ${base}V${base + 6}`} stroke={INK} />
      {[0, 0.5, 1, 1.5].map((u) => <text key={u} className={t()} x={X(u)} y={base + 18} textAnchor="middle">{fmt(u, u % 1 ? 1 : 0)}</text>)}
      <text className={t()} x={x0} y={150}>{s(`${fmt(vals.length)} loaded pixels, every level`, `${fmt(vals.length)} belastete Pixel, alle Lagen`)}</text>
    </HowSketch>
  );
}

// ---------------------------------------------------------------- the network
/** The U-Net of the model (surrogate/model.py, ResNetUNet with CBAM): blocks as tall as the grid they work on, as wide as
 *  their channels; skip connections across. */
export function UNetSketch() {
  const { s, n } = useSay();
  const lv = [{ y: 40, h: 96, name: `32 × 96 · ${n(0.625, 3)} m` }, { y: 178, h: 48, name: `16 × 48 · ${n(1.25, 2)} m` }, { y: 262, h: 24, name: `8 × 24 · ${n(2.5, 1)} m` }];
  const wOf = (ch: number) => 6 + Math.sqrt(ch) * 1.6;
  const B = [
    { id: "in", x: 128, l: 0, ch: 20, t: s("in", "ein"), d: "20" },
    { id: "stem", x: 176, l: 0, ch: 64, t: s("7×7 conv", "7×7 Faltung"), d: "64" },
    { id: "l1", x: 232, l: 1, ch: 64, t: s("residual", "Residual"), d: "64" },
    { id: "l2", x: 296, l: 1, ch: 128, t: s("residual", "Residual"), d: "128" },
    { id: "l3", x: 366, l: 2, ch: 256, t: s("residual", "Residual"), d: "256" },
    { id: "l4", x: 440, l: 2, ch: 512, t: s("residual", "Residual"), d: "512" },
    { id: "br", x: 524, l: 2, ch: 256, t: s("bridge", "Brücke"), d: "256", key: true },
    { id: "u2", x: 604, l: 1, ch: 128, t: s("up", "auf"), d: "128" },
    { id: "u3", x: 672, l: 1, ch: 64, t: s("up", "auf"), d: "64" },
    { id: "u4", x: 736, l: 0, ch: 64, t: s("up", "auf"), d: "64" },
    { id: "hd", x: 796, l: 0, ch: 22, t: s("head", "Kopf"), d: "22" },
  ];
  const box = (b: (typeof B)[number]) => { const L = lv[b.l], w = wOf(b.ch); return { x: b.x, y: L.y, w, h: L.h, cx: b.x + w / 2, cy: L.y + L.h / 2 }; };
  const at = Object.fromEntries(B.map((b) => [b.id, box(b)]));
  const flow: ReactNode[] = [];
  for (let i = 1; i < B.length; i++) {
    const a = at[B[i - 1].id], b = at[B[i].id];
    flow.push(<SketchArrow key={"f" + i} points={a.cy === b.cy ? [[a.x + a.w + 2, a.cy], [b.x - 2, b.cy]] : [[a.x + a.w + 2, a.cy], [b.x - 2, b.cy]]} />);
  }
  const skip = (from: string, to: string, y: number, key: string) => {
    const a = at[from], b = at[to];
    return <g key={key}><path className="st-sk st-sk--dash" d={`M${a.cx} ${a.y}V${y}H${b.cx}V${b.y - 2}`} /><path className="st-sk" d={`M${b.cx - 3} ${b.y - 7}L${b.cx} ${b.y - 2}L${b.cx + 3} ${b.y - 7}`} /></g>;
  };
  return (
    <HowSketch label={s("The U-Net: a 7 by 7 convolution, four stages of residual blocks going down to 8 by 24, a bridge with attention, three up steps with attention fed by skip connections, a 1 by 1 convolution to 22 layers, then the mask", "Das U-Net: eine 7-mal-7-Faltung, vier Stufen aus Residualblöcken abwärts bis 8 mal 24, eine Brücke mit Attention, drei Aufwärtsschritte mit Attention, gespeist von Skip-Verbindungen, eine 1-mal-1-Faltung auf 22 Ebenen, dann die Maske")} width={880} height={350} grid={false}>
      {lv.map((L, i) => <text key={i} className={t()} x={0} y={L.y + L.h / 2 + 4}>{L.name}</text>)}
      {flow}
      {skip("stem", "u4", 24, "s1")}{skip("l1", "u3", 166, "s2")}{skip("l2", "u2", 158, "s3")}{skip("l3", "br", 252, "s4")}
      {B.map((b) => { const q = at[b.id]; return (
        <g key={b.id}>
          <rect className={"st-sk" + (b.key ? " st-sk--key st-sk-fill--key" : " st-sk-fill")} x={q.x} y={q.y} width={q.w} height={q.h} />
          <text className={t("ink")} x={q.cx} y={q.y + q.h + 13} textAnchor="middle">{b.d}</text>
          <text className={t()} x={q.cx} y={q.y + q.h + 26} textAnchor="middle">{b.t}</text>
        </g>); })}
      <rect className="st-sk st-sk--key" x={846} y={40} width={10} height={96} />
      <SketchArrow points={[[at.hd.x + at.hd.w + 2, 88], [844, 88]]} />
      <text className={t("key")} x={851} y={150} textAnchor="middle">{s("× mask", "× Maske")}</text>
      <text className={t()} x={128} y={334}>{s("layers per block in bold · residual: 2 ResNet blocks · bridge and up steps with CBAM attention · dashed: skip connections", "Ebenen je Block fett · Residual: 2 ResNet-Blöcke · Brücke und Aufwärtsschritte mit CBAM-Attention · gestrichelt: Skip-Verbindungen")}</text>
    </HowSketch>
  );
}

// ---------------------------------------------------------------- running it backwards
export function SoftplusSketch() {
  const { s, n } = useSay();
  const X = (u: number) => 26 + (u / 1.6) * 196, Y = (j: number) => 128 - (j / 0.8) * 100;
  const pts: string[] = [];
  for (let u = 0; u <= 1.6001; u += 0.02) pts.push(`${X(u).toFixed(1)},${Y(Math.log1p(Math.exp(10 * (u - 0.8))) / 10).toFixed(1)}`);
  return (
    <HowSketch label={s("The smooth measure of one pixel: almost zero up to a utilisation of 0.8, then rising like the utilisation minus 0.8", "Das glatte Maß eines Pixels: fast null bis zu einer Ausnutzung von 0,8, dann steigend wie die Ausnutzung minus 0,8")}>
      <path className="st-sk" d={`M${X(0)} ${Y(0)}H${X(1.6)}M${X(0)} ${Y(0)}V${Y(0.8)}`} />
      <polyline points={pts.join(" ")} fill="none" stroke={CLAY} strokeWidth={2} />
      <path className="st-sk st-sk--dash" d={`M${X(0.8)} ${Y(0)}V${Y(0.75)}`} />
      <path className="st-sk st-sk--thin" d={`M${X(1)} ${Y(0)}V${Y(0) + 5}`} />
      {[0, 0.8, 1, 1.6].map((u) => <text key={u} className={t(u === 0.8 ? "key" : "")} x={X(u)} y={Y(0) + 16} textAnchor="middle">{n(u, u % 1 ? 1 : 0)}</text>)}
      <text className={t()} x={X(0) + 4} y={Y(0.8) + 8}>{s("its share of J", "sein Anteil an J")}</text>
      <text className={t()} x={X(1.6)} y={Y(0) + 30} textAnchor="end">{s("utilisation of the pixel", "Ausnutzung des Pixels")}</text>
    </HowSketch>
  );
}
/** the gradient on floor 1 of the building with no inner walls: every free side of a cell inside the slab, clay where a
 *  wall there would lower the measure most */
export function FieldSketch() {
  const { s } = useSay();
  const help = D.field.filter((f) => f[3] < 0), m = Math.max(...help.map((f) => -f[3]));
  const seg = D.field.map(([r, c, d, v], i) => {
    const [ax, ay] = nodeXY(r, c, PS, PX, PY), [bx, by] = d === 0 ? nodeXY(r, c + 1, PS, PX, PY) : nodeXY(r + 1, c, PS, PX, PY);
    const k = v < 0 ? -v / m : 0;
    return <path key={i} d={`M${ax} ${ay}L${bx} ${by}`} stroke={k > 0.04 ? rampColour(k, 0, 1) : FAINT} strokeWidth={k > 0.04 ? 1 + 2.2 * k : 0.8} />;
  });
  return (
    <HowSketch label={s("Floor 1 without inner walls: every place a wall could stand, coloured by how much the gradient says it would help", "Geschoss 1 ohne Innenwände: jeder Ort, an dem eine Wand stehen könnte, gefärbt danach, wie sehr sie laut Gradient helfen würde")}>
      {seg}
      {planWalls(0, PS, PX, PY, undefined, false)}
      <text className={t()} x={12} y={150}>{s("floor 1, no inner walls · clay: helps most", "Geschoss 1 · Tonrot: hilft am meisten")}</text>
    </HowSketch>
  );
}
function pieceLine(p: HowPiece, cls: string, key: string | number, w = 2.5) {
  const [ar, ac] = worldNode(p.a), [br, bc] = worldNode(p.b);
  const [ax, ay] = nodeXY(ar, ac, PS, PX, PY), [bx, by] = nodeXY(br, bc, PS, PX, PY);
  return <path key={key} className={cls} d={`M${ax} ${ay}L${bx} ${by}`} style={{ strokeWidth: w }} />;
}
export function CandidatesSketch() {
  const { s, n } = useSay();
  return (
    <HowSketch label={s("The 24 candidate walls the gradient rates best, each from wall to wall on a grid line, drawn on floor 1", "Die 24 Kandidatenwände, die der Gradient am besten bewertet, jede von Wand zu Wand auf einer Rasterlinie, gezeichnet auf Geschoss 1")}>
      {planWalls(0, PS, PX, PY, undefined, false)}
      {D.ranked.map((p, i) => pieceLine(p, "st-sk st-sk--key", i, 1.6))}
      <text className={t()} x={12} y={150}>{s(`${D.rated} candidates · the best 24 drawn`, `${n(D.rated)} Kandidaten · die besten 24 gezeichnet`)}</text>
    </HowSketch>
  );
}
/** the gradient's estimate against the exact change, for the 24 checked */
export function EstimateSketch() {
  const { s } = useSay();
  const xs = D.ranked.map((p) => p.est), ys = D.ranked.map((p) => p.exact);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (v: number) => 40 + ((v - x0) / (x1 - x0 || 1)) * 180, Y = (v: number) => 20 + ((v - y0) / (y1 - y0 || 1)) * 100;
  return (
    <HowSketch label={s("Each of the 24 candidates: the gradient's estimate across, the exact change down; the best by exact check marked", "Jeder der 24 Kandidaten: die Schätzung des Gradienten waagrecht, die genaue Änderung senkrecht; der genau beste markiert")}>
      <path className="st-sk" d="M36 124H224M36 124V16" />
      {D.ranked.map((p, i) => <circle key={i} cx={X(p.est)} cy={Y(p.exact)} r={i === 0 ? 4.5 : 3} fill={i === 0 ? CLAY : "var(--st-ink-2)"} />)}
      <text className={t()} x={224} y={140} textAnchor="end">{s("estimate: helps more ←", "Schätzung: hilft mehr ←")}</text>
      <text className={t()} x={30} y={12}>{s("exact: helps more ↑", "genau: hilft mehr ↑")}</text>
      <text className={t("key")} x={X(D.ranked[0].est) + 8} y={Y(D.ranked[0].exact) + 4}>{s("the pick", "der Vorschlag")}</text>
    </HowSketch>
  );
}
export function PickSketch() {
  const { s, n } = useSay();
  const p = D.rounds[0].piece, len = `${n(Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), 2)} m`, hor = p.a[1] === p.b[1], all = p.storeys.length === N;
  const where = all ? s("every floor", "alle Geschosse") : s(`floor ${p.storeys.map((k) => k + 1).join(", ")}`, `Geschoss ${p.storeys.map((k) => k + 1).join(", ")}`);
  const what = hor ? s(`${len} along, ${where}`, `${len} längs, ${where}`) : s(`${len} across, ${where}`, `${len} quer, ${where}`);
  return (
    <HowSketch keyed label={s(`The model's pick on the building without inner walls: ${what}`, `Der Vorschlag des Modells für das Gebäude ohne Innenwände: ${what}`)}>
      {planWalls(0, PS, PX, PY, undefined, false)}
      {pieceLine(p, "st-sk st-sk--key", "p", 3.5)}
      <text className={t("key")} x={12} y={22}>{what}</text>
      <text className={t()} x={12} y={150}>{s(`${n(D.rounds[0].before * 100)} % → ${n(D.rounds[0].after * 100)} % typical high load`, `${n(D.rounds[0].before * 100)} % → ${n(D.rounds[0].after * 100)} % typische Spitzenausnutzung`)}</text>
    </HowSketch>
  );
}
/** the four rounds of "Keep adding" on the example: the typical high load after each */
export function RoundsSketch() {
  const { s } = useSay();
  const v = [D.rounds[0].before, ...D.rounds.map((r) => r.after)], top = 3, bw = 70, base = 150, x0 = 60;
  const Y = (u: number) => base - (u / top) * 120;
  return (
    <HowSketch label={s(`Four rounds of adding the model's best wall: the typical high load falls from ${Math.round(D.rounds[0].before * 100)} % to ${Math.round(D.rounds.at(-1)!.after * 100)} %`, `Vier Runden, in denen die beste Wand des Modells hinzukommt: Die typische Spitzenausnutzung fällt von ${Math.round(D.rounds[0].before * 100)} % auf ${Math.round(D.rounds.at(-1)!.after * 100)} %`)} width={480} height={180} grid={false}>
      <path className="st-sk" d={`M${x0 - 10} ${base}H${x0 + v.length * bw}`} />
      <path className="st-sk st-sk--dash" d={`M${x0 - 10} ${Y(1)}H${x0 + v.length * bw}`} /><text className={t()} x={x0 - 14} y={Y(1) + 4} textAnchor="end">100 %</text>
      {v.map((u, i) => (
        <g key={i}>
          <rect x={x0 + i * bw + 10} y={Y(u)} width={bw - 20} height={base - Y(u)} fill={utilColour(Math.min(u, 1.2))} />
          <text className={t("ink")} x={x0 + i * bw + bw / 2} y={Y(u) - 6} textAnchor="middle">{Math.round(u * 100)} %</text>
          <text className={t()} x={x0 + i * bw + bw / 2} y={base + 16} textAnchor="middle">{i === 0 ? s("no walls", "ohne Wände") : s(`+ wall ${i}`, `+ Wand ${i}`)}</text>
        </g>
      ))}
    </HowSketch>
  );
}
/** one candidate's estimate: the gradient of each of its pixels (floor 1, the pick's line), summed */
export function SumSketch() {
  const { s, n } = useSay();
  const p = D.rounds[0].piece, [r, c0] = worldNode(p.a), [, c1] = worldNode(p.b);
  const g = new Map(D.field.filter((f) => f[2] === 0 && f[0] === r).map((f) => [f[1], f[3]]));
  const vals = Array.from({ length: c1 - c0 }, (_, i) => g.get(c0 + i) ?? 0), m = Math.max(...vals.map((v) => -v), 1e-9);
  const w = 200 / vals.length;
  return (
    <HowSketch label={s(`The pick's line on floor 1: the gradient of each of its ${vals.length} wall pixels, summed into one estimate`, `Die Linie des Vorschlags auf Geschoss 1: der Gradient jedes ihrer ${vals.length} Wandpixel, summiert zu einer Schätzung`)}>
      {vals.map((v, i) => <rect key={i} x={20 + i * w} y={70 - Math.max(0, -v / m) * 40} width={Math.max(w - 0.6, 0.6)} height={Math.max(0, -v / m) * 40} fill={rampColour(Math.max(0, -v / m), 0, 1)} />)}
      <path className="st-sk" d="M20 70H220" />
      <path d="M20 80H220" stroke={INK} strokeWidth={3} />
      <text className={t()} x={20} y={96}>{s(`${vals.length} pixels of ${n(0.625, 3)} m, floor 1`, `${vals.length} Pixel von ${n(0.625, 3)} m, Geschoss 1`)}</text>
      <text className={t("ink")} x={20} y={124}>{s("Σ over its pixels and floors", "Σ über ihre Pixel und Geschosse")}</text>
      <text className={t("key")} x={20} y={140}>{s(`= the estimate, ${n(p.est, 1)}`, `= die Schätzung, ${n(p.est, 1)}`)}</text>
    </HowSketch>
  );
}
