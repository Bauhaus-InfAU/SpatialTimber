// The detailed "How it works" page (inputs and outputs drawn, algorithms step by step) filled with the Structure Check's draft texts from the design canvas, to show every part in place. Each app
// writes its own content from its engine; the figures and numbers here are drafts.
import { CannotDo, FactsTable, HowFacts, HowFigure, HowSketch, HowSplit, HowText, HowList, IoFigure, MEASURE_RAMP, SketchArrow, SketchDim, SketchRaster, SketchStack, StepSequence, Walkthrough } from "../src/index";
import type { ReactNode } from "react";
import type { HowPage, Link } from "../src/index";

const R = MEASURE_RAMP;
// a small storey plan: outline, two inner walls, used by several drawings
function Plan({ x = 40, y = 30, w = 160, h = 100, colour }: { x?: number; y?: number; w?: number; h?: number; colour?: boolean }) {
  return (
    <g>
      <rect className="st-sk st-sk--heavy" x={x} y={y} width={w} height={h} />
      <path className="st-sk" d={`M${x + w * 0.4} ${y}V${y + h}`} style={colour ? { stroke: R[8], strokeWidth: 3 } : { strokeWidth: 2 }} />
      <path className="st-sk" d={`M${x + w * 0.4} ${y + h * 0.5}H${x + w}`} style={colour ? { stroke: R[3], strokeWidth: 3 } : { strokeWidth: 2 }} />
    </g>
  );
}
// a 16 x 10 raster of a plan's walls: 1 on the walls, null elsewhere
function wallCells(cols: number, rows: number, util?: boolean): (number | null)[] {
  const v: (number | null)[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const edge = r === 0 || c === 0 || r === rows - 1 || c === cols - 1, inner = c === Math.round(cols * 0.4) || (r === Math.round(rows / 2) && c > cols * 0.4);
    v.push(edge || inner ? (util ? (inner ? (c === Math.round(cols * 0.4) ? 0.92 : 0.35) : 0.12 + (c % 5) * 0.04) : 0.95) : null);
  }
  return v;
}

const S = (label: string, children: ReactNode, keyed?: boolean) => <HowSketch label={label} keyed={keyed}>{children}</HowSketch>;

export const DEEP_LINKS: Link[] = [
  { kind: "code", title: "Structure model and its training", url: "https://github.com/Bauhaus-InfAU/SpatialTimber", state: "live" },
  { kind: "model", title: "Trained weights", url: "https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", state: "live" },
];

export const DEEP_HOW: HowPage = {
  headline: "A learned estimate of how hard every wall works",
  kind: "Learned model",
  lead: "You draw the walls and slab of a timber extension; in about 90 ms the Structure Check estimates how hard each wall and slab cell works, its utilisation, where 1.0 is the limit. A structural calculation takes about a minute for the same; the model learned from 184,550 of them.",
  sections: [
    {
      title: "Inputs and outputs", note: "IoFigure",
      body: (
        <IoFigure
          inputs={[
            { title: "The storeys", caption: "Walls in X and Y and the slab of every storey, as you draw them.", drawing: S("A storey plan with its outline and two inner walls, 10 m by 6.25 m", <><Plan /><SketchDim x1={40} y1={130} x2={200} y2={130} label="10.0 m" off={-12} /><SketchDim x1={40} y1={30} x2={40} y2={130} label="6.25 m" off={-12} /></>), facts: [{ label: "Storeys", value: "1 to 6" }, { label: "Grid", value: "0.625 m cells" }] },
            { title: "Supports", caption: "Where the loads go down into the building below.", drawing: S("Supports as triangles under the outline", <><Plan /><path className="st-sk st-sk--key" d="M40 130l-7 12h14zM120 130l-7 12h14zM200 130l-7 12h14z" /></>) },
          ]}
          engine={{ kind: "Learned model", title: "U-Net", detail: "one pass on the GPU", facts: [{ label: "Parameters", value: "about 14 M" }, { label: "Time", value: "about 5 ms" }] }}
          outputs={[
            { title: "Utilisation", caption: "How hard each wall works on every storey; 1.0 is the limit.", drawing: S("The plan's walls coloured by utilisation, one wall near the limit", <Plan colour />), facts: [{ label: "Layers", value: "16" }, { label: "Range", value: "0 to 1.0 and above" }] },
            { title: "Slab deflection", caption: "How far each slab cell bends, per storey.", drawing: S("A slab raster coloured by deflection, deepest in the middle of the span", <SketchRaster x={40} y={30} cols={16} rows={10} values={Array.from({ length: 160 }, (_, i) => { const c = i % 16, r = Math.floor(i / 16); return Math.max(0, 0.9 - Math.hypot(c - 10, r - 5) / 7); })} />), facts: [{ label: "Layers", value: "6" }] },
          ]}
        />
      ),
    },
    {
      title: "From a plan to the picture", short: "From plan to picture", note: "StepSequence",
      body: (
        <StepSequence columns={3} steps={[
          { title: "Draw", lines: ["You draw walls and a slab on the canvas grid.", "Every edit starts a new estimate."], drawing: S("The plan as drawn", <Plan />) },
          { title: "Rasterise", lines: ["The plan becomes cells of 0.625 m.", "A wall marks the cells it covers."], drawing: S("The plan as a grid of cells, walls filled", <SketchRaster x={40} y={30} cols={16} rows={10} values={wallCells(16, 10)} colours={["var(--st-ink)"]} />) },
          { title: "Stack the layers", lines: ["Slab, X walls, Y walls per storey, roof, supports.", "17 layers, plus 3 helper layers."], drawing: S("Seventeen layers stacked behind each other", <SketchStack x={40} y={70} w={100} h={62} n={17} names={["slab", "X walls", "Y walls", "supports"]} keyed />) },
          { title: "Predict", lines: ["One pass through the network.", "About 5 ms on the GPU."], drawing: S("The layers going into the network and coming out as new layers", <><SketchStack x={20} y={80} w={50} h={40} n={6} step={4} count={false} /><path className="st-sk st-sk--key" d="M100 50L140 70V110L100 130Z" /><SketchArrow points={[[80, 90], [98, 90]]} /><SketchArrow points={[[142, 90], [170, 90]]} /><SketchStack x={175} y={80} w={30} h={40} n={6} step={4} count={false} /></>), key: true },
          { title: "Colour", lines: ["Each wall takes the colour of its utilisation.", "Oat is idle, deep clay near the limit."], drawing: S("The walls coloured by utilisation", <SketchRaster x={40} y={30} cols={16} rows={10} values={wallCells(16, 10, true)} />) },
          { title: "Mark", lines: ["A wall above 1.0 is drawn in ink.", "Point at it for its value on every storey."], drawing: S("One wall marked with its value", <><Plan colour /><rect className="st-sk st-sk--key st-sk-layer" x={120} y={60} width={40} height={20} /><text className="st-sk-t st-sk-t--ink" x={140} y={74} textAnchor="middle">0.92</text></>) },
        ]} />
      ),
    },
    {
      title: "One building, stage by stage", short: "Stage by stage", note: "Walkthrough",
      body: (
        <Walkthrough stages={[
          { title: "The extension is drawn", by: "You", text: "Three storeys of a timber extension on an existing building: outer walls, two inner walls and the slab, all on the 0.625 m grid.", figure: <HowFigure label="A storey plan"><rect x={20} y={20} width={360} height={160} fill="none" stroke="var(--st-ink)" strokeWidth={5} /><path d="M160 20V180M160 100H380" stroke="var(--st-ink)" strokeWidth={4} /></HowFigure> },
          { title: "The network estimates", by: "Learned model", text: "The storeys go in as layers; the utilisation of every wall and the slab deflection come out in one pass.", steps: ["Rasterise each storey into 32 by 96 cells.", "Stack the 17 layers and 3 helper layers.", "Run the U-Net once.", "Read 16 utilisation and 6 deflection layers."], measured: [{ label: "Most loaded wall", value: "0.92", note: "the inner wall over the support" }, { label: "Time", value: "about 90 ms", note: "with drawing and transfer" }] },
          { title: "Walls are suggested", by: "Procedure", text: "Running the network backwards rates each possible wall: how much would adding or removing it lower the highest utilisation.", steps: ["Take the gradient of the highest value.", "Rate every free grid line.", "Offer the three best."] },
        ]} />
      ),
    },
    {
      title: "Where it comes from", note: "HowFacts, FactsTable",
      body: (
        <>
          <HowFacts facts={[{ value: "184,550", label: "synthetic structures" }, { value: "R² 0.94", label: "agreement with FEM on held-out structures" }, { value: "5 ms", label: "a prediction" }]} />
          <FactsTable caption="Training data" rows={[{ label: "Structures", value: "184,550", note: "about 4,000 base variants, flipped and rotated" }, { label: "Calculated with", value: "FEM", note: "each structure calculated once, about a minute each" }, { label: "Held out", value: "10 %", note: "never seen in training, used to measure agreement" }]} />
          <FactsTable caption="The network" rows={[{ label: "Kind", value: "U-Net", note: "with attention and skip connections" }, { label: "Parameters", value: "about 14 M" }, { label: "Input", value: "20 layers", note: "32 by 96 cells of 0.625 m" }, { label: "Output", value: "22 layers", note: "16 utilisation, 6 slab deflection" }]} />
        </>
      ),
    },
    {
      title: "How to read the result", note: "HowSplit",
      body: (
        <HowSplit figure={<HowFigure label="A storey plan with each wall coloured by its utilisation" legend={{ lo: "0 idle", hi: "1.0 limit" }}><rect x={20} y={20} width={360} height={160} fill="none" stroke="var(--st-ink)" strokeWidth={5} /><path d="M120 20V180" stroke={R[4]} strokeWidth={5} /><path d="M300 20V180" stroke={R[9]} strokeWidth={5} /><path d="M220 110H380" stroke={R[6]} strokeWidth={5} /></HowFigure>}>
          <HowText>Oat is idle, deep clay is near the limit; a wall above 1.0 is drawn in ink.</HowText>
          <HowList items={["Most walls are pale; the most loaded piece is often beside a support.", "Point at a wall for its value on every storey."]} />
        </HowSplit>
      ),
    },
    {
      title: "Limits", note: "CannotDo",
      body: (
        <CannotDo items={[
          { title: "Replace an engineer", text: "An estimate for design: a structural engineer checks the final building." },
          { title: "Know measured buildings", text: "Trained on synthetic structures, not on measured buildings." },
          { title: "Other materials", text: "One material model is built in; other timber products need new training." },
          { title: "Plans off the grid", text: "Walls between grid lines are moved to the nearest line first." },
        ]} />
      ),
    },
  ],
  sources: DEEP_LINKS,
};
