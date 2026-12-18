// The "How it works" page and the diagram language of SpatialTimber (diagram
// style E4, "technical line, curved and open"). Square boxes with one line weight, the key element outlined in
// clay, links as thin curves with open, line-drawn arrowheads, Inter only. Every app fills a `HowItWorks` object
// (apps/<name>/web/src/how.tsx); ui draws the page, its two diagrams and the reading figure's canvas.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./brand";
import { APPS } from "./project";
import { num, texts, useLang, useTexts } from "./lang";
import { LINK_KIND_DE, LINK_STATE_DE, linkTitle } from "./links";
import type { AppName } from "./project";
import { MEASURE_RAMP } from "./plan";
import { linkAddress } from "./links";
import type { Link } from "./links";

// ---- the content format --------------------------------------------------------------------------------------------
/** One input or output of the tool: title up to 18 characters, detail up to 24. */
export type IoItem = { title: string; detail: string };
/** One step: title up to 18 characters, text up to 80. */
export type HowStep = { title: string; text: string };
/** One figure of where the tool comes from: value up to 9 characters, label up to 60. */
export type HowFact = { value: string; label: string };
// the frame's words; the page's own text is the tool's, one document per language (the tool passes the German one
// to `how` while the language is German)
const T = texts({
  in: ["In", "Eingabe"], out: ["Out", "Ausgabe"], measured: ["Measured", "Gemessen"], cannot: ["What it cannot do", "Was es nicht kann"],
  sources: ["Sources and links", "Quellen und Links"], back: ["Back to the app", "Zurück zum Werkzeug"], sections: ["Sections", "Abschnitte"], contents: ["Contents", "Inhalt"],
  how: ["How it works", "So funktioniert es"], people: ["The people behind this tool are named on About.", "Die Menschen hinter diesem Werkzeug sind unter „Über das Projekt“ genannt."],
  notOnline: ["not online", "nicht online"],
  ioLabel: [(i: string, e: string, o: string) => `${i} go into the ${e}; it gives ${o}.`, (i: string, e: string, o: string) => `${i} gehen in: ${e}; heraus kommen: ${o}.`],
  and: [" and ", " und "], then: [", then ", ", dann "], steps: ["Steps", "Schritte"],
  s1: ["What it does", "Was es tut"], s2: ["Inputs and outputs", "Eingaben und Ergebnisse"], s3: ["How it works", "Das Verfahren"], s4: ["Where it comes from", "Woher es kommt"],
  s5: ["How to read the result", "Wie man das Ergebnis liest"], s6: ["Limits", "Grenzen"],
});
/** The kinds of engine in German (a tool writes the English kind; ui shows it in the language in force). */
const KIND_DE: Record<string, string> = { "Learned model": "Trainiertes Modell", "Rule engine": "Regelbasiertes Verfahren", Procedure: "Verfahren", Collection: "Sammlung", You: "Sie", "Learned model + rule engine": "Trainiertes Modell + regelbasiertes Verfahren" };
const kindIn = (k: string, de: boolean) => (de ? KIND_DE[k] ?? k : k);
/** a length with up to 2 decimals and no trailing zeros, the decimal comma in German: 2,5 */
const short = (v: number) => { const r = +v.toFixed(2); return num(r, (String(r).split(".")[1] ?? "").length); };

/** What an app's "How it works" page says, in a fixed order of seven sections. Lengths are the most that fits. */
export type HowItWorks = {
  /** one line, up to 60 characters */
  headline: string;
  kind: "Learned model" | "Rule engine" | "Procedure" | "Collection";
  /** 1 What it does, up to 320 characters */
  does: string;
  /** 2 Inputs and outputs: 1 to 3 each; the engine's detail is one line, up to 28 characters */
  io: { inputs: IoItem[]; engine: { kind: string; title: string; detail: string }; outputs: IoItem[] };
  /** 3 How it works: 3 to 5 steps, 4 is best */
  steps: HowStep[];
  /** 4 Where it comes from: exactly 4 facts, the text up to 240 characters */
  origin: { kind: "training" | "rule source" | "method" | "collection"; facts: HowFact[]; text: string };
  /** 5 How to read the result: a figure on the canvas (`HowFigure`) and 2 to 3 points, up to 100 characters each */
  reading: { figure: ReactNode; points: string[] };
  /** 6 Limits: 2 to 4, up to 110 characters each */
  limits: string[];
  /** 7 Sources and links: the same Link as the About sheet */
  sources: Link[];
  /** More under a section, after ui's own content, full width (archive, structure, furnisher, 2026-12-14): figures,
   *  an `IoFigure`, a `StepSequence`, a `FactsTable`, `CannotDo`, text parts. Keyed by section number, 1 to 7. */
  more?: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, ReactNode>>;
};

// ---- the diagram language (E4) -------------------------------------------------------------------------------------
/** A box of a diagram, in the diagram's own units (px at 1:1). `key` outlines it in clay: the one element the diagram is
 *  about. `shape`: "box" (default), "pill" (a start or an end), "decision" (a diamond), "part" (a UML-like part with
 *  `attrs` under a rule). */
export type DiagramNode = { id: string; x: number; y: number; w: number; h: number; title: string; detail?: string; attrs?: string[]; key?: boolean; shape?: "box" | "pill" | "decision" | "part" };
/** A link from point to point (at least two). Two points at different heights are drawn as one curve; more points as
 *  straight segments. The arrowhead is open, at the last point. `label` sits at `at` (default: beside the middle). */
export type DiagramEdge = { points: [number, number][]; label?: string; at?: [number, number] };

function edgePath(p: [number, number][]): string {
  const [a, b] = [p[0], p[p.length - 1]];
  if (p.length === 2 && a[0] !== b[0] && a[1] !== b[1]) { const mx = (a[0] + b[0]) / 2; return `M${a[0]} ${a[1]}C${mx} ${a[1]} ${mx} ${b[1]} ${b[0]} ${b[1]}`; }
  return "M" + p.map((q) => q.join(" ")).join("L");
}
function edgeHead(p: [number, number][], size = 7): string {
  const b = p[p.length - 1], a = p[p.length - 2];
  let dx = b[0] - a[0], dy = b[1] - a[1];
  if (p.length === 2 && dx !== 0 && dy !== 0) { dx = Math.sign(dx); dy = 0; }
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const bx = b[0] - dx * size, by = b[1] - dy * size, px = -dy * size * 0.6, py = dx * size * 0.6;
  return `M${bx + px} ${by + py}L${b[0]} ${b[1]}L${bx - px} ${by - py}`;
}

function NodeShape({ n }: { n: DiagramNode }) {
  const cls = "st-dg-box" + (n.key ? " st-dg-box--key" : "");
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
  if (n.shape === "part") {
    return (
      <g>
        <rect className={cls} x={n.x} y={n.y} width={n.w} height={n.h} />
        <path className="st-dg-rule" d={`M${n.x} ${n.y + 32}H${n.x + n.w}`} />
        <text className="st-dg-t" x={n.x + 12} y={n.y + 21}>{n.title}</text>
        {(n.attrs ?? []).map((a, i) => <text key={i} className="st-dg-s" x={n.x + 12} y={n.y + 52 + i * 18}>{a}</text>)}
      </g>
    );
  }
  const shape = n.shape === "decision"
    ? <path className={cls} d={`M${cx} ${n.y}L${n.x + n.w} ${cy}L${cx} ${n.y + n.h}L${n.x} ${cy}Z`} />
    : <rect className={cls} x={n.x} y={n.y} width={n.w} height={n.h} rx={n.shape === "pill" ? n.h / 2 : 0} />;
  const ts = n.key ? 16 : 14, ss = 12;
  return (
    <g>
      {shape}
      {n.detail
        ? <><text className="st-dg-t" data-key={n.key ? "" : undefined} x={cx} y={cy - 3} textAnchor="middle">{n.title}</text><text className="st-dg-s" x={cx} y={cy + ss + 2} textAnchor="middle">{n.detail}</text></>
        : <text className="st-dg-t" data-key={n.key ? "" : undefined} x={cx} y={cy + ts * 0.35} textAnchor="middle">{n.title}</text>}
    </g>
  );
}

/** A diagram in the SpatialTimber diagram language: boxes and links, drawn in a `width` x `height` box that scales to
 *  its container. Use it for flowcharts and structures; `IoDiagram` and `StepDiagram` are built on it. */
export function Diagram({ nodes, edges, width, height, label, top = 0 }: { nodes: DiagramNode[]; edges: DiagramEdge[]; width: number; height: number; label: string; top?: number }) {
  return (
    <svg className="st-dg" role="img" aria-label={label} viewBox={`0 ${-top} ${width} ${height + top}`} width="100%" style={{ maxWidth: width }}>
      {edges.map((e, i) => {
        const a = e.points[0], b = e.points[e.points.length - 1];
        const [lx, ly] = e.at ?? [(a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 - 6];
        return (
          <g key={i}>
            <path className="st-dg-link" d={edgePath(e.points)} />
            <path className="st-dg-link" d={edgeHead(e.points)} />
            {e.label ? <text className="st-dg-label" x={lx} y={ly}>{e.label}</text> : null}
          </g>
        );
      })}
      {nodes.map((n) => <NodeShape key={n.id} n={n} />)}
    </svg>
  );
}

/** Section 2: the inputs, the engine (outlined in clay) and the outputs, linked by curves. */
export function IoDiagram({ io, width = 856 }: { io: HowItWorks["io"]; width?: number }) {
  const RH = 52, GAP = 20, BW = Math.round(width * 0.245), EW = Math.round(width * 0.257), EH = 72;
  const rows = Math.max(io.inputs.length, io.outputs.length, 2);
  const H = rows * RH + (rows - 1) * GAP, mid = H / 2;
  const col = (n: number) => { const t = (H - (n * RH + (n - 1) * GAP)) / 2; return (i: number) => t + i * (RH + GAP); };
  const iy = col(io.inputs.length), oy = col(io.outputs.length);
  const ex = (width - EW) / 2, ox = width - BW;
  const nodes: DiagramNode[] = [
    ...io.inputs.map((p, i) => ({ id: "i" + i, x: 0, y: iy(i), w: BW, h: RH, title: p.title, detail: p.detail })),
    { id: "e", x: ex, y: mid - EH / 2, w: EW, h: EH, title: io.engine.title, detail: io.engine.detail, key: true },
    ...io.outputs.map((p, i) => ({ id: "o" + i, x: ox, y: oy(i), w: BW, h: RH, title: p.title, detail: p.detail })),
  ];
  const edges: DiagramEdge[] = [
    ...io.inputs.map((_, i) => ({ points: [[BW, iy(i) + RH / 2], [ex, mid]] as [number, number][] })),
    ...io.outputs.map((_, i) => ({ points: [[ex + EW, mid], [ox, oy(i) + RH / 2]] as [number, number][] })),
  ];
  const t = useTexts(T), de = useLang() === "de";
  const label = t.ioLabel(io.inputs.map((p) => p.title).join(", "), io.engine.title, io.outputs.map((p) => p.title).join(t.and));
  return (
    <div className="st-how-io">
      <div className="st-how-io-labels"><span>{t.in}</span><span>{kindIn(io.engine.kind, de)}</span><span>{t.out}</span></div>
      <Diagram nodes={nodes} edges={edges} width={width} height={H} label={label} />
    </div>
  );
}

/** Section 3: the steps as numbered boxes in a row, the last outlined in clay, each step's text under its box. */
export function StepDiagram({ steps, width = 856 }: { steps: HowStep[]; width?: number }) {
  const n = steps.length, gap = 44, w = (width - gap * (n - 1)) / n;
  const nodes: DiagramNode[] = steps.map((s, i) => ({ id: "s" + i, x: i * (w + gap), y: 0, w, h: 48, title: `${i + 1}  ${s.title}`, key: i === n - 1 }));
  const edges: DiagramEdge[] = steps.slice(1).map((_, i) => ({ points: [[i * (w + gap) + w, 24], [(i + 1) * (w + gap), 24]] }));
  const t = useTexts(T);
  return (
    <div className="st-how-steps" style={{ ["--st-steps" as string]: n }}>
      <Diagram nodes={nodes} edges={edges} width={width} height={48} label={`${t.steps}: ${steps.map((s) => s.title).join(t.then)}.`} />
      <div className="st-how-steps-text">{steps.map((s) => <p key={s.title}>{s.text}</p>)}</div>
    </div>
  );
}

/** Section 5's figure: a 400 x 200 drawing (`children`, in those units) on the canvas grid, with a scale bar and the
 *  colour legend inside the frame. The grid has a cell of 10 px and a stronger line every 40 px; `metresPerPx` sets the
 *  scale bar (default 0.0625: one cell is 0.625 m, as on the studio canvas). */
export function HowFigure({ children, label, legend, metresPerPx = 0.0625 }: { children: ReactNode; label: string; legend?: { lo: string; hi: string; colours?: string[] }; metresPerPx?: number }) {
  const ramp = legend?.colours ?? MEASURE_RAMP;
  const bar = 80, m = bar * metresPerPx;
  const id = "st-how-ramp";
  useLang(); // the scale's numbers follow the language
  return (
    <svg className="st-how-fig" role="img" aria-label={label} viewBox="0 0 400 232" width="400" height="232">
      <defs><linearGradient id={id}>{ramp.map((c, i) => <stop key={i} offset={`${(i / (ramp.length - 1)) * 100}%`} stopColor={c} />)}</linearGradient></defs>
      {children}
      <path className="st-how-fig-scale" d={`M20 206V212H${20 + bar}V206M${20 + bar / 2} 209V212`} />
      <text className="st-how-fig-t" x={20} y={225}>0</text>
      <text className="st-how-fig-t" x={20 + bar / 2} y={225} textAnchor="middle">{short(m / 2)}</text>
      <text className="st-how-fig-t" x={20 + bar} y={225} textAnchor="middle">{short(m)} m</text>
      {legend ? <><rect x={260} y={205} width={120} height={6} fill={`url(#${id})`} /><text className="st-how-fig-t" x={260} y={225}>{legend.lo}</text><text className="st-how-fig-t" x={380} y={225} textAnchor="end">{legend.hi}</text></> : null}
    </svg>
  );
}


// ---- the detailed page: inputs and outputs drawn, algorithms step by step ----------------------------------------------
/** A drawing on the canvas grid (cell 10 units, a stronger line every 40), `width` x `height` units, scaling to its
 *  container. Draw in it with the `st-sk*` classes and the Sketch parts below; ui's plan parts draw in it too. `keyed`
 *  outlines the frame in clay. */
export function HowSketch({ children, label, width = 240, height = 160, grid = true, keyed }: { children: ReactNode; label: string; width?: number; height?: number; grid?: boolean; keyed?: boolean }) {
  return (
    <svg className={"st-sk-frame" + (grid ? " st-sk-frame--grid" : "") + (keyed ? " st-sk-frame--key" : "")} role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} width="100%" style={{ aspectRatio: `${width} / ${height}`, backgroundSize: `${4000 / width}% ${4000 / height}%, ${4000 / width}% ${4000 / height}%, ${1000 / width}% ${1000 / height}%, ${1000 / width}% ${1000 / height}%` }}>
      {children}
    </svg>
  );
}
/** A dimension line from (x1, y1) to (x2, y2) with extension lines, end ticks and its `label` (a size: "12.5 m"), set
 *  `off` units away: above a line drawn left to right, right of a line drawn downwards; a negative `off` the other side. */
export function SketchDim({ x1, y1, x2, y2, label, off = 10 }: { x1: number; y1: number; x2: number; y2: number; label: string; off?: number }) {
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = uy, ny = -ux;
  const a = [x1 + nx * off, y1 + ny * off], b = [x2 + nx * off, y2 + ny * off], t = 3;
  const tick = (p: number[]) => `M${p[0] - (nx + ux) * t} ${p[1] - (ny + uy) * t}L${p[0] + (nx + ux) * t} ${p[1] + (ny + uy) * t}`;
  const s = Math.sign(off) || 1, mx = (a[0] + b[0]) / 2 + nx * 8 * s, my = (a[1] + b[1]) / 2 + ny * 8 * s;
  const vertical = Math.abs(dy) > Math.abs(dx);
  return (
    <g className="st-sk-dim">
      <path d={`M${x1 + nx * 2 * s} ${y1 + ny * 2 * s}L${a[0] + nx * 3 * s} ${a[1] + ny * 3 * s}M${x2 + nx * 2 * s} ${y2 + ny * 2 * s}L${b[0] + nx * 3 * s} ${b[1] + ny * 3 * s}`} />
      <path d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}${tick(a)}${tick(b)}`} />
      <text className="st-sk-t" x={mx} y={my} dominantBaseline="middle" textAnchor="middle" transform={vertical ? `rotate(-90 ${mx} ${my})` : undefined}>{label}</text>
    </g>
  );
}
/** A link in a sketch in the E4 manner: a curve (two points at different heights) or straight segments, an open head. */
export function SketchArrow({ points, label, at }: { points: [number, number][]; label?: string; at?: [number, number] }) {
  const a = points[0], b = points[points.length - 1];
  const [lx, ly] = at ?? [(a[0] + b[0]) / 2 + 4, (a[1] + b[1]) / 2 - 5];
  return <g><path className="st-dg-link" d={edgePath(points)} /><path className="st-dg-link" d={edgeHead(points, 6)} />{label ? <text className="st-sk-t" x={lx} y={ly}>{label}</text> : null}</g>;
}
/** A raster: `cols` x `rows` cells of `cell` units from (x, y). `values` (row by row, 0..1, null for empty) fill the
 *  cells from the measure ramp (or `colours`); without values the cells are outlined only. For the grids a model reads. */
export function SketchRaster({ x, y, cols, rows, cell = 10, values, colours = MEASURE_RAMP, label }: { x: number; y: number; cols: number; rows: number; cell?: number; values?: (number | null)[]; colours?: readonly string[]; label?: string }) {
  const cells: ReactNode[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = values?.[r * cols + c];
    const fill = v == null ? "none" : colours[Math.max(0, Math.min(colours.length - 1, Math.floor(v * colours.length)))];
    cells.push(<rect key={r * cols + c} className="st-sk-cell" x={x + c * cell} y={y + r * cell} width={cell} height={cell} style={{ fill }} />);
  }
  return <g>{cells}<rect className="st-sk" x={x} y={y} width={cols * cell} height={rows * cell} />{label ? <text className="st-sk-t" x={x} y={y + rows * cell + 12}>{label}</text> : null}</g>;
}
/** A stack of `n` layers (a model's input channels), offset up and right behind the front one at (x, y). `names` label
 *  up to four of them beside the stack; `keyed` outlines the front one in clay; `count={false}` leaves out "n layers". */
export function SketchStack({ x, y, w, h, n, step = 6, names, keyed, count = true }: { x: number; y: number; w: number; h: number; n: number; step?: number; names?: string[]; keyed?: boolean; count?: boolean }) {
  const shown = Math.min(n, 6), tx = x + (shown - 1) * step + w + 8, ty = y - (shown - 1) * step, de = useLang() === "de";
  return (
    <g>
      {Array.from({ length: shown }, (_, k) => shown - 1 - k).map((i) => <rect key={i} className={"st-sk st-sk-layer" + (i === 0 && keyed ? " st-sk--key" : "")} x={x + i * step} y={y - i * step} width={w} height={h} />)}
      {count ? <text className="st-sk-t st-sk-t--ink" x={tx} y={ty + 10}>{n} {de ? (n === 1 ? "Ebene" : "Ebenen") : n === 1 ? "layer" : "layers"}</text> : null}
      {(names ?? []).slice(0, 4).map((t, i) => <text key={t} className="st-sk-t" x={tx} y={ty + 25 + i * 13}>{t}</text>)}
    </g>
  );
}

/** One line of a facts list or table: a size, a grid, a channel count, a limit. Label up to 28 characters, value up to
 *  40, note up to 120. */
export type HowFactRow = { label: string; value: string; note?: string };
function FactList({ rows }: { rows: HowFactRow[] }) {
  return <dl className="st-how-fl">{rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}{r.note ? <span>{r.note}</span> : null}</dd></div>)}</dl>;
}
/** An input or an output, drawn: a `HowSketch` (240 x 160 units is best), a title up to 28 characters, a caption up to
 *  140, and 0 to 5 facts (sizes, grid, channels, limits). */
export type IoPanel = { title: string; caption: string; drawing: ReactNode; facts?: HowFactRow[] };
/** The input/output figure: drawn inputs on the left, the model or procedure in the middle (outlined in clay, with its
 *  own facts), drawn outputs on the right, open arrows between. 1 to 3 panels a side; it stacks on a narrow page. */
export function IoFigure({ inputs, engine, outputs }: { inputs: IoPanel[]; engine: { kind: string; title: string; detail?: string; facts?: HowFactRow[] }; outputs: IoPanel[] }) {
  const panel = (p: IoPanel) => (
    <figure key={p.title} className="st-how-iop">
      {p.drawing}
      <figcaption><b>{p.title}</b><span>{p.caption}</span></figcaption>
      {p.facts?.length ? <FactList rows={p.facts} /> : null}
    </figure>
  );
  const t = useTexts(T), de = useLang() === "de";
  const arrow = <div className="st-how-iof-arrow" aria-hidden><svg viewBox="0 0 40 12"><path className="st-dg-link" d="M2 6H37M31 2L37 6L31 10" /></svg></div>;
  return (
    <div className="st-how-iof">
      <div className="st-how-iof-col"><span className="st-how-iof-head">{t.in}</span>{inputs.map(panel)}</div>
      {arrow}
      <div className="st-how-iof-engine">
        <span className="st-how-iof-head">{kindIn(engine.kind, de)}</span>
        <div className="st-how-iof-box"><b>{engine.title}</b>{engine.detail ? <span>{engine.detail}</span> : null}{engine.facts?.length ? <FactList rows={engine.facts} /> : null}</div>
      </div>
      {arrow}
      <div className="st-how-iof-col"><span className="st-how-iof-head">{t.out}</span>{outputs.map(panel)}</div>
    </div>
  );
}

/** One step of an algorithm: a small drawing (a `HowSketch`, 240 x 160 units is best), a title up to 32 characters and
 *  two lines (up to 90 characters each). `key` outlines its drawing in clay: the step the algorithm turns on. */
export type HowStepDrawn = { title: string; lines: string[]; drawing?: ReactNode; key?: boolean };
/** A numbered step sequence, read left to right and row by row, an open arrow between neighbours in a row. 3 to 9 steps;
 *  `columns` 3 (default) or 4; two columns, then one on a narrow page. `title` names the algorithm above it. */
export function StepSequence({ steps, columns = 3, title }: { steps: HowStepDrawn[]; columns?: 3 | 4; title?: string }) {
  return (
    <div className="st-how-seq-wrap">
      {title ? <h3 className="st-how-sub">{title}</h3> : null}
      <ol className="st-how-seq" style={{ ["--st-seq" as string]: columns }}>
        {steps.map((s, i) => (
          <li key={i} data-end={(i + 1) % columns === 0 || i === steps.length - 1 ? "" : undefined} data-key={s.key ? "" : undefined}>
            {s.drawing ? <div className="st-how-seq-fig">{s.drawing}</div> : null}
            <div className="st-how-seq-t"><span>{i + 1}</span><b>{s.title}</b></div>
            {s.lines.map((l) => <p key={l}>{l}</p>)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One stage of a walkthrough on one example: a figure (a `HowFigure`, 400 x 200), a title up to 40 characters, who does
 *  it (`by`: "Rule engine", "Learned model", "Procedure", "You"), a paragraph up to 500 characters, an algorithm as 3 to
 *  6 short numbered steps (`steps`, up to 120 characters each) and what is measured (`measured`, 1 to 4 rows). The figure
 *  is any ReactNode: it sits in a 400 px column beside the text (an svg in it takes the column's width), or with `wide`
 *  above the text at the full width, for plans of a long building (mix, 2026-12-14). */
export type HowStage = { title: string; by?: string; text: string; figure?: ReactNode; wide?: boolean; steps?: string[]; measured?: HowFactRow[] };
/** A walkthrough: 4 to 8 numbered stages down the page, each its figure on the left and its text on the right, a line
 *  joining the numbers so the stages read as one run (the studio, 2026-12-14: site to measures on one example). */
export function Walkthrough({ stages }: { stages: HowStage[] }) {
  const t = useTexts(T), de = useLang() === "de";
  return (
    <ol className="st-how-walk">
      {stages.map((s, i) => (
        <li key={i}>
          <span className="st-how-walk-n">{i + 1}</span>
          <div className="st-how-walk-body">
            <div className="st-how-walk-head"><h3>{s.title}</h3>{s.by ? <span className="st-how-tag">{kindIn(s.by, de)}</span> : null}</div>
            <div className={"st-how-walk-row" + (s.wide ? " st-how-walk-row--wide" : "")}>
              {s.figure ? <figure>{s.figure}</figure> : null}
              <div className="st-how-walk-text">
                <p>{s.text}</p>
                {s.steps?.length ? <ol className="st-how-algo">{s.steps.map((t) => <li key={t}>{t}</li>)}</ol> : null}
                {s.measured?.length ? <div className="st-how-measured"><span>{t.measured}</span><FactList rows={s.measured} /></div> : null}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A facts table: what a model was trained on, its parameters, its limits. Rows of label, value and an optional note;
 *  `caption` heads it. Several tables may follow one another. */
export function FactsTable({ rows, caption }: { rows: HowFactRow[]; caption?: string }) {
  return (
    <table className="st-how-table">
      {caption ? <caption>{caption}</caption> : null}
      <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.value}</td><td>{r.note ?? ""}</td></tr>)}</tbody>
    </table>
  );
}
/** "What it cannot do": 2 to 6 items, each a short title (up to 40 characters) and a sentence (up to 160). */
export function CannotDo({ items, title }: { items: { title: string; text: string }[]; title?: string }) {
  const t = useTexts(T);
  title ??= t.cannot;
  return (
    <div className="st-how-cannot">
      <h3>{title}</h3>
      <ul>{items.map((it) => <li key={it.title}><svg viewBox="0 0 12 12" aria-hidden><path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" /></svg><div><b>{it.title}</b><span>{it.text}</span></div></li>)}</ul>
    </div>
  );
}
/** Text parts for a section's body: a paragraph, a subheading, a bullet list, the big-number facts row (2 to 4), a
 *  figure beside its text, and a row of captioned figures that wraps. */
export function HowText({ children }: { children: ReactNode }) { return <p className="st-how-text">{children}</p>; }
export function HowSub({ children }: { children: ReactNode }) { return <h3 className="st-how-sub">{children}</h3>; }
export function HowList({ items }: { items: ReactNode[] }) { return <ul className="st-how-list">{items.map((t, i) => <li key={i}><span>{t}</span></li>)}</ul>; }
export function HowFacts({ facts }: { facts: HowFact[] }) {
  return <div className="st-how-facts" style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}>{facts.map((f) => <div key={f.label}><b>{f.value}</b><span>{f.label}</span></div>)}</div>;
}
export function HowSplit({ figure, children }: { figure: ReactNode; children: ReactNode }) {
  return <div className="st-how-read"><figure>{figure}</figure><div className="st-how-split-text">{children}</div></div>;
}
export function HowFigureRow({ items }: { items: { figure: ReactNode; caption: string }[] }) {
  return <div className="st-how-figrow">{items.map((it, i) => <figure key={i}>{it.figure}<figcaption>{it.caption}</figcaption></figure>)}</div>;
}

/** One section of the detailed page: a title up to 40 characters, an optional note beside it, a body built from the
 *  parts above. `short` names it in the contents rail when the title is long (up to 24 characters). */
export type HowSection = { title: string; short?: string; note?: string; body: ReactNode };
/** The detailed "How it works" page: a headline, a lead paragraph (up to 400 characters), four to
 *  eight sections of the app's own choosing, then "Sources and links", added by ui. Pass it to `how` as the
 *  seven-section `HowItWorks` is passed; the contents rail follows the reading. */
export type HowPage = { headline: string; kind: HowItWorks["kind"]; lead?: string; sections: HowSection[]; sources: Link[] };

/** Opens the app's How it works page from anywhere in the app (a "How scoring works" link, furnisher 2026-12-14), at a
 *  section if given: its number (1 is the first) or its title or short title, case ignored. The page's own header
 *  button does the same with no section. Needs `how` on `AppShell` or `AppHeader`. */
export function openHowItWorks(section?: string | number): void {
  window.dispatchEvent(new CustomEvent("st-how-open", { detail: section }));
}

// ---- the page --------------------------------------------------------------------------------------------------------


function SourceRow({ l }: { l: Link }) {
  const live = l.state === "live" && l.url;
  const t = useTexts(T), lang = useLang(), de = lang === "de", title = linkTitle(l, lang);
  return (
    <div className="st-how-src">
      <span className="st-how-src-kind">{de ? LINK_KIND_DE[l.kind] : l.kind}</span>
      <span className="st-how-src-main">
        {live ? <a href={l.url} target="_blank" rel="noopener noreferrer">{title}</a> : <span>{title}</span>}
        <span className="st-how-src-addr">{linkAddress(l) || (l.state === "reference" ? t.notOnline : "")}</span>
      </span>
      {live ? <Icon name="next" /> : <span className="st-link-state">{de ? LINK_STATE_DE[l.state] : l.state}</span>}
    </div>
  );
}

/** The "How it works" page of a tool: over the app like About, seven sections in a fixed order. Escape, the button or a
 *  click beside the sheet closes it. `AppHeader` opens it when given `how`; an app does not place it itself. */
export function HowItWorksPage({ app, how, onClose, at }: { app: AppName; how: HowItWorks | HowPage; onClose: () => void; at?: string | number }) {
  // onClose in a ref, subscribed once: an app re-rendering during the key press (a new arrow each render) must not
  // swap the listener out before it runs (studio, 2026-12-13)
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const detailed = "sections" in how;
  const t = useTexts(T), de = useLang() === "de";
  const SECTIONS = [t.s1, t.s2, t.s3, t.s4, t.s5, t.s6, t.sources];
  const titles = detailed ? [...how.sections.map((x) => x.short ?? x.title), t.sources] : SECTIONS;
  const [active, setActive] = useState(0);
  const back = useRef<HTMLDivElement>(null);
  // the contents rail follows the reading: the active section is the last whose head has passed the top third
  useEffect(() => {
    const el = back.current; if (!el) return;
    const spy = () => {
      const lim = el.getBoundingClientRect().top + el.clientHeight / 3;
      let a = 0;
      for (let i = 0; i < titles.length; i++) { const x = document.getElementById(`st-how-s${i + 1}`); if (x && x.getBoundingClientRect().top <= lim) a = i; }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) a = titles.length - 1;
      setActive(a);
    };
    spy(); el.addEventListener("scroll", spy, { passive: true });
    return () => el.removeEventListener("scroll", spy);
  }, [titles.length]);
  // open at a section (openHowItWorks): by number from 1, or by title or short title
  useEffect(() => {
    if (at == null) return;
    const want = typeof at === "string" ? at.trim().toLowerCase() : "";
    const full = detailed ? [...how.sections.map((x) => x.title), t.sources] : SECTIONS;
    const i = typeof at === "number" ? at - 1 : Math.max(full.findIndex((t) => t.toLowerCase() === want), titles.findIndex((t) => t.toLowerCase() === want));
    if (i < 0 || i >= titles.length) return;
    const f = requestAnimationFrame(() => document.getElementById(`st-how-s${i + 1}`)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(f);
  }, [at]);
  const go = (i: number) => document.getElementById(`st-how-s${i + 1}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const head = (i: number, extra?: ReactNode) => <div className="st-how-head"><span>{i + 1}</span><h2>{detailed ? how.sections[i]?.title ?? titles[i] : SECTIONS[i]}</h2>{extra}</div>;
  const list = (items: string[]) => <ul className="st-how-list">{items.map((t) => <li key={t}><span>{t}</span></li>)}</ul>;
  return (
    <div className="st-how-back" ref={back} onClick={onClose}>
      <article className="st-how" role="dialog" aria-label={`${t.how}: ${APPS[app].title}`} onClick={(e) => e.stopPropagation()}>
        <header className="st-how-top">
          <div>
            <span className="st-how-eyebrow">{t.how} · {APPS[app].title}</span>
            <h1>{how.headline}</h1>
            <span className="st-how-kind">{kindIn(how.kind, de)}</span>
            {detailed && how.lead ? <p className="st-how-lead">{how.lead}</p> : null}
          </div>
          <button className="st-btn st-btn--secondary st-btn--sm" onClick={onClose}><Icon name="x" />{t.back}</button>
        </header>
        <div className="st-how-body">
          <nav className="st-how-nav" aria-label={t.sections}>{titles.map((x, i) => <button key={x} aria-current={active === i ? "true" : undefined} onClick={() => go(i)}><span>{i + 1}</span>{x}</button>)}</nav>
          <div className="st-how-main">
            <nav className="st-how-toc" aria-label={t.contents}>{titles.map((x, i) => <button key={x} onClick={() => go(i)}><span>{i + 1}</span>{x}</button>)}</nav>
            {detailed ? <>
              {how.sections.map((x, i) => <section key={x.title} id={`st-how-s${i + 1}`}>{head(i, x.note ? <span className="st-how-head-note">{x.note}</span> : undefined)}{x.body}</section>)}
              <section id={`st-how-s${titles.length}`}>{head(titles.length - 1)}{how.sources.map((l) => <SourceRow key={l.title} l={l} />)}<p className="st-how-people">{t.people}</p></section>
            </> : <>
            <section id="st-how-s1">{head(0)}<p className="st-how-does">{how.does}</p>{how.more?.[1]}</section>
            <section id="st-how-s2">{head(1)}<IoDiagram io={how.io} />{how.more?.[2]}</section>
            <section id="st-how-s3">{head(2)}<StepDiagram steps={how.steps} />{how.more?.[3]}</section>
            <section id="st-how-s4">{head(3, <span className="st-how-head-note">{how.origin.kind}</span>)}
              <div className="st-how-facts">{how.origin.facts.map((f) => <div key={f.label}><b>{f.value}</b><span>{f.label}</span></div>)}</div>
              <p className="st-how-text">{how.origin.text}</p>
              {how.more?.[4]}
            </section>
            <section id="st-how-s5">{head(4)}<div className="st-how-read"><figure>{how.reading.figure}</figure>{list(how.reading.points)}</div>{how.more?.[5]}</section>
            <section id="st-how-s6">{head(5)}{list(how.limits)}{how.more?.[6]}</section>
            <section id="st-how-s7">{head(6)}{how.sources.map((l) => <SourceRow key={l.title} l={l} />)}<p className="st-how-people">{t.people}</p>{how.more?.[7]}</section>
            </>}
          </div>
        </div>
      </article>
    </div>
  );
}
