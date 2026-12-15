// The Layout Generator's "How it works" page, the detailed form (ui HowPage): the inputs, the training data, the
// adapters, the outputs, the limits, the raster grid, the post-processing, with drawings. Every figure is sourced in apps/layout/HOW.md; the example is a real run (howExample.ts).
// Models, adapters and datasets by their names; people stay on About.
import type { ReactNode } from "react";
import { CannotDo, Diagram, FactsTable, HowFacts, HowFigure, HowFigureRow, HowList, HowSketch, HowSplit, HowSub, HowText, IoFigure, SketchArrow, SketchDim, StepSequence, roomGroup } from "@spatialtimber/ui";
import type { DiagramEdge, DiagramNode, HowPage, Link } from "@spatialtimber/ui";
import { LAYOUT_LINKS, LAYOUT_REFERENCES } from "./links";
import { EXAMPLE } from "./howExample";

// ---- drawing helpers ---------------------------------------------------------------------------------------------------
type Pt = readonly [number, number];
type Room = { type: string; polygon: readonly Pt[]; windows?: readonly Pt[] };
const W = EXAMPLE.outline.w, H = EXAMPLE.outline.h;   // 8.125 x 13.75 m, y up
const fill = (type: string) => `var(--st-plan-${roomGroup(type)})`;
/** The example apartment lying down (rotated a quarter turn), `s` units a metre, from (x0, y0): a point (x, y) of the
 *  apartment (y up) goes to (x0 + y s, y0 + x s). */
const at = (s: number, x0: number, y0: number) => (p: Pt): [number, number] => [x0 + p[1] * s, y0 + p[0] * s];
const path = (pts: readonly Pt[], f: (p: Pt) => [number, number]) => "M" + pts.map((p) => f(p).join(" ")).join("L") + "Z";

/** Rooms of the example, filled in their colours; `walls` draws them as the processed plan (room outlines, doors). */
function Rooms({ rooms, s, x0, y0, walls, grid, doors }: { rooms: readonly Room[]; s: number; x0: number; y0: number; walls?: boolean; grid?: boolean; doors?: readonly { at: Pt; entrance: boolean }[] }) {
  const f = at(s, x0, y0), c = 0.625 * s;
  const lines: ReactNode[] = [];
  if (grid) {
    for (let i = 1; i < W / 0.625; i++) lines.push(<path key={"r" + i} d={`M${x0} ${y0 + i * c}H${x0 + H * s}`} stroke="var(--st-ink)" strokeOpacity={0.14} strokeWidth={0.6} />);
    for (let j = 1; j < H / 0.625; j++) lines.push(<path key={"c" + j} d={`M${x0 + j * c} ${y0}V${y0 + W * s}`} stroke="var(--st-ink)" strokeOpacity={0.14} strokeWidth={0.6} />);
  }
  return <g>
    {rooms.map((r, i) => <path key={i} d={path(r.polygon, f)} fill={fill(r.type)} stroke={walls ? "var(--st-ink)" : "none"} strokeWidth={walls ? 1.2 : 0} />)}
    {lines}
    {walls ? (doors ?? []).map((d, i) => { const [x, y] = f(d.at); return <circle key={i} cx={x} cy={y} r={d.entrance ? 3.2 : 2.2} fill={d.entrance ? "var(--st-clay)" : "var(--st-paper)"} stroke="var(--st-ink)" strokeWidth={0.8} />; }) : null}
    <rect x={x0} y={y0} width={H * s} height={W * s} fill="none" stroke="var(--st-ink)" strokeWidth={walls ? 3 : 1.5} />
  </g>;
}
const S = (label: string, children: ReactNode, keyed?: boolean) => <HowSketch label={label} keyed={keyed}>{children}</HowSketch>;
const Txt = ({ x, y, children, ink, anchor }: { x: number; y: number; children: ReactNode; ink?: boolean; anchor?: "start" | "middle" | "end" }) => <text className={"st-sk-t" + (ink ? " st-sk-t--ink" : "")} x={x} y={y} textAnchor={anchor}>{children}</text>;

// the example's outline in a 240 x 160 sketch at 12 units a metre: 165 x 97.5 from (38, 30)
const K = 12, X0 = 38, Y0 = 30;
const ENT = EXAMPLE.outline.entrance as unknown as Pt[];
// support points on the outer walls, illustrative: two on the long facade, one on the short one
const SUP: Pt[] = [[0, 4.375], [0, 10], [1.875, 0]];
function OutlineDrawn() {
  const f = at(K, X0, Y0), [e0, e1] = [f(ENT[0]), f(ENT[1])];
  return <g>
    <rect x={X0} y={Y0} width={H * K} height={W * K} fill="var(--st-plan-living)" fillOpacity={0.35} />
    {/* outer walls heavy, the inner (party) wall thin; the side x = W is the inner wall, drawn at the bottom */}
    <path className="st-sk st-sk--heavy" d={`M${X0} ${Y0 + W * K}V${Y0}H${X0 + H * K}V${Y0 + W * K}`} />
    <path className="st-sk" d={`M${X0} ${Y0 + W * K}H${X0 + H * K}`} style={{ strokeWidth: 2 }} />
    <path d={`M${e0[0]} ${e0[1]}H${e1[0]}`} stroke="var(--st-clay)" strokeWidth={5} />
    <Txt x={(e0[0] + e1[0]) / 2} y={Y0 + W * K + 14} anchor="middle">entrance</Txt>
    {SUP.map((p, i) => { const [px, py] = f(p); return <circle key={i} cx={px} cy={py} r={4} fill="var(--st-ink)" />; })}
    <SketchDim x1={X0} y1={Y0} x2={X0 + H * K} y2={Y0} label="13.75 m" off={10} />
    <SketchDim x1={X0} y1={Y0 + W * K} x2={X0} y2={Y0} label="8.13 m" off={-10} />
  </g>;
}
// the picture the model reads: 64 x 64 cells over 40 x 40 m, here 2 units a cell (128 x 128) from (16, 16)
function ModelPicture({ markers }: { markers?: boolean }) {
  const c = 2, ox = 16, oy = 16, k = c / 0.625;           // 3.2 units a metre
  const ax = ox + 20 * c, ay = oy + 24 * c;               // the apartment placed in the canvas (illustrative position)
  const f = (p: Pt): [number, number] => [ax + p[1] * k, ay + p[0] * k];
  const [e0, e1] = [f(ENT[0]), f(ENT[1])];
  return <g>
    <rect x={ox} y={oy} width={64 * c} height={64 * c} fill="#000" />
    <rect x={ax} y={ay} width={H * k} height={W * k} fill="#fff" />
    <rect x={e0[0]} y={e0[1] - c} width={e1[0] - e0[0]} height={2 * c} fill="#f00" />
    {markers ? SUP.map((p, i) => { const [px, py] = f(p); return <rect key={i} x={px - c} y={py - c} width={2 * c} height={2 * c} fill="#00f" />; }) : null}
    <Txt x={ox + 64 * c + 8} y={oy + 10} ink>64 × 64 cells</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 24}>40 × 40 m</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 46}>black: outside</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 59}>white: apartment</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 72}>red: entrance</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 85}>blue: supports</Txt>
  </g>;
}
function CountDrawn() {
  return <g>
    {[0, 1, 2, 3, 4].map((n) => <g key={n}><rect className={"st-sk" + (n === 3 ? " st-sk--key" : "")} x={30 + n * 38} y={52} width={30} height={30} />
      <Txt x={45 + n * 38} y={72} anchor="middle" ink={n === 3}>{n}</Txt></g>)}
    <Txt x={30} y={40}>bedrooms wanted, one number</Txt>
    <Txt x={30} y={104}>4 rooms = living room + 3 bedrooms</Txt>
    <Txt x={30} y={118}>→ the model is asked for 3</Txt>
  </g>;
}
const D5 = EXAMPLE.designs[0], D2 = EXAMPLE.designs[1];
const RawSketch = () => <><Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} grid /><Txt x={X0} y={Y0 + W * K + 16}>a label in every 0.625 m cell</Txt></>;
const PlanSketch = () => <><Rooms rooms={D5.proc as unknown as Room[]} s={K} x0={X0} y0={Y0} walls doors={D5.doors as unknown as { at: Pt; entrance: boolean }[]} /><Txt x={X0} y={Y0 + W * K + 16}>rooms, walls, doors, then furniture</Txt></>;

// ---- the model's conditioning, as a diagram -------------------------------------------------------------------------------
const MN: DiagramNode[] = [
  { id: "pic", x: 0, y: 0, w: 150, h: 46, title: "Outline picture", detail: "RGB, 64 × 64 → 512" },
  { id: "vae", x: 190, y: 0, w: 150, h: 46, title: "VAE encoder", detail: "frozen, 1,024 tokens" },
  { id: "lora", x: 380, y: 0, w: 170, h: 46, title: "Spatial Condition-LoRA", detail: "rank 32, learned" },
  { id: "cnt", x: 0, y: 80, w: 150, h: 46, title: "Bedrooms", detail: "0 to 4" },
  { id: "k4", x: 190, y: 80, w: 150, h: 46, title: "K4 Count", detail: "4 tokens, learned" },
  { id: "ili", x: 190, y: 160, w: 150, h: 46, title: "ILI Global", detail: "count over 4, 768 values" },
  { id: "noise", x: 0, y: 240, w: 150, h: 46, title: "Noise", detail: "from the seed" },
  { id: "flux", x: 590, y: 60, w: 170, h: 86, title: "FLUX.1-schnell", detail: "frozen, 8 Euler steps", key: true },
  { id: "dec", x: 800, y: 0, w: 140, h: 46, title: "VAE decoder", detail: "RGB 512 × 512" },
  { id: "pal", x: 800, y: 80, w: 140, h: 46, title: "Nearest colour", detail: "12 room labels" },
  { id: "vote", x: 800, y: 160, w: 140, h: 46, title: "8 × 8 vote", detail: "labels 64 × 64" },
];
const ME: DiagramEdge[] = [
  { points: [[150, 23], [190, 23]] }, { points: [[340, 23], [380, 23]] }, { points: [[550, 23], [590, 80]] },
  { points: [[150, 103], [190, 103]] }, { points: [[340, 103], [590, 103]] }, { points: [[150, 112], [190, 183]] },
  { points: [[340, 183], [590, 125]] }, { points: [[150, 263], [590, 140]] },
  { points: [[760, 80], [800, 23]] }, { points: [[870, 46], [870, 80]] }, { points: [[870, 126], [870, 160]] },
];

// ---- the post-processing steps, drawn on the example -----------------------------------------------------------------------
const Box = ({ x, y, w, h, t, key_ }: { x: number; y: number; w: number; h: number; t: string; key_?: boolean }) => <g><rect className={"st-sk" + (key_ ? " st-sk--key" : "")} x={x} y={y} width={w} height={h} /><Txt x={x + w / 2} y={y + h / 2 + 4} anchor="middle">{t}</Txt></g>;

const RUN = EXAMPLE.run;
const rawOk = RUN.filter((r) => r.raw).length, procOk = RUN.filter((r) => r.proc).length;

const ECAADE: Link = { kind: "paper", title: "Modular Cross-scale Residential Layout Generation with Performance-aware Control · eCAADe 2026", url: "https://doi.org/10.52842/conf.ecaade.2026.1.261", state: "live" };
const CAADRIA: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027, accepted", address: "no DOI yet", state: "in press" };

export const LAYOUT_HOW: HowPage = {
  headline: "A learned model that paints apartment layouts",
  kind: "Learned model",
  lead: "You draw the outline of one apartment and ask for a number of rooms. An image model, FLUX.1-schnell with three adapters trained by the project, paints a room label into every 0.625 m cell of it in eight steps, about 3.4 s. The studio's own code then turns the painting into a plan with walls and doors, repairs it, checks it against the plan rules, furnishes it and measures it.",
  sections: [
    {
      title: "What goes in and what comes out", short: "Inputs and outputs",
      body: <>
        <IoFigure
          inputs={[
            { title: "The outline you draw", caption: "Corners on the 0.625 m grid; each side an outer or an inner wall; an entrance zone on an inner wall; optional support points on the outer walls (dots).", drawing: S("The Deep apartment, 13.75 by 8.13 m, outer walls heavy, the inner wall thin, the entrance in clay, three support points on the outer walls", <OutlineDrawn />), facts: [{ label: "Grid", value: "0.625 m" }, { label: "Sides", value: "outer or inner wall" }] },
            { title: "The picture the model reads", caption: "The app turns the outline into a 64 × 64 picture: outside black, the apartment white, the entrance red, each support point a blue mark of 2 × 2 cells.", drawing: S("A black square of 64 by 64 cells with the apartment in white, the entrance in red and the support points in blue", <ModelPicture markers />), facts: [{ label: "Size", value: "64 × 64 cells, 40 × 40 m" }, { label: "Supports (blue)", value: "the points you place", note: "none placed: no blue; the training floors had them, see Where it comes from" }] },
            { title: "How many bedrooms", caption: "One number, 0 to 4: the rooms you ask for, less the living room.", drawing: S("Five boxes 0 to 4, the box 3 marked", <CountDrawn />), facts: [{ label: "Range", value: "0 to 4 bedrooms" }] },
          ]}
          engine={{ kind: "Learned model", title: "FLUX.1-schnell + adapters", detail: "Final Model v1, step 23,805", facts: [{ label: "Learned", value: "133.9 M parameters" }, { label: "Steps", value: "8" }, { label: "Time", value: "about 3.4 s a layout" }] }}
          outputs={[
            { title: "Raw: the painted labels", caption: "A room label in every cell of the apartment, as the model painted it. No walls, doors or windows.", drawing: S("The example's raw layout: rooms as blocks of cells on the grid", <RawSketch />), facts: [{ label: "Labels", value: "12 kinds of room" }, { label: "Grid", value: "64 × 64 cells" }] },
            { title: "Processed: a plan", caption: "The studio's code reads the labels as rooms, repairs them, adds walls, doors and windows, furnishes and measures it.", drawing: S("The example's processed plan with walls and doors", <PlanSketch />, true), facts: [{ label: "By", value: "the studio's code, no learning" }] },
          ]}
        />
        <HowText>The example on this page is a real run: the first starting outline, 4 rooms, 8 designs. {rawOk} of 8 had the right number of bedrooms as painted, {procOk} of 8 after processing. The design drawn here is number {D5.n}.</HowText>
      </>,
    },
    {
      title: "The model and its adapters", short: "The model",
      note: "Final Model v1",
      body: <>
        <HowText>The base is FLUX.1-schnell by Black Forest Labs, an image generator with about 12 billion parameters (its model card). It stays frozen: it is never retrained. Three small parts learned by the project tell it where to paint and how many bedrooms; the combination of several conditions comes from UniCombine.</HowText>
        <Diagram nodes={MN} edges={ME} width={940} height={286} label="The outline picture goes through the frozen VAE encoder and the Spatial Condition-LoRA; the bedroom count through K4 Count and ILI Global; with noise from the seed they condition FLUX.1-schnell for 8 steps; the VAE decoder, the nearest colour and an 8 by 8 vote give the 64 by 64 labels." />
        <FactsTable caption="The parts" rows={[
          { label: "FLUX.1-schnell", value: "frozen base", note: "transformer and VAE by Black Forest Labs, pinned revision 741f7c3; text input not used" },
          { label: "Spatial Condition-LoRA", value: "learned, rank 32", note: "alpha 32; the outline picture, encoded by the frozen VAE into 1,024 tokens of 64 values, steers every block" },
          { label: "K4 Count", value: "learned, 4 tokens", note: "the bedroom count through a periodic embedding (256) and two layers (4,096) into four tokens; after AttriCtrl" },
          { label: "ILI Global", value: "frozen + learned", note: "the count over 4 through a frozen numeric encoder from iCCDM (128) and a learned projection (768)" },
          { label: "Training helper", value: "training only", note: "the ostris FLUX.1-schnell training adapter; switched off when painting" },
          { label: "Learned in total", value: "133.9 M", note: "133,851,904 parameters in 693 tensors, a 535.9 MB file; everything else is frozen" },
          { label: "Trained weights", value: "public", note: "on Hugging Face, Bauhaus-InfAU/SpatialTimber-LayoutGenerator, Apache-2.0; linked under Sources" },
        ]} />
        <StepSequence title="Painting one layout" columns={4} steps={[
          { title: "Encode the outline", lines: ["The 64 × 64 picture is enlarged to 512 × 512.", "The VAE encodes it into 1,024 tokens."], drawing: S("The outline picture", <ModelPicture />) },
          { title: "Encode the count", lines: ["The number of bedrooms becomes 4 tokens (K4)", "and one global vector (ILI)."], drawing: S("The count", <CountDrawn />) },
          { title: "Start from noise", lines: ["A random field, fixed by the seed:", "the same seed paints the same layout."], drawing: S("A field of noise", <g>{Array.from({ length: 140 }, (_, i) => <rect key={i} x={40 + (i % 14) * 11} y={25 + Math.floor(i / 14) * 11} width={10} height={10} fill="var(--st-ink)" fillOpacity={((i * 37) % 11) / 14} />)}</g>) },
          { title: "Eight steps", lines: ["Eight Euler steps of FLUX, each guided", "by the outline and the count."], drawing: S("Eight steps from noise to layout", <g>{Array.from({ length: 8 }, (_, i) => <rect key={i} className={"st-sk" + (i === 7 ? " st-sk--key" : "")} x={20 + i * 26} y={60} width={20} height={34} style={{ fill: i === 7 ? "var(--st-plan-bedroom)" : "var(--st-ink)", fillOpacity: i === 7 ? 1 : 0.5 - i * 0.06 }} />)}<SketchArrow points={[[20, 112], [220, 112]]} label="8 steps" at={[100, 130]} /></g>), key: true },
          { title: "Decode to colour", lines: ["The VAE decodes a 512 × 512 colour picture.", "Each room kind has its own colour."], drawing: S("A colour picture of rooms", <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: "Nearest colour", lines: ["Every pixel takes the nearest of 12 room colours", "inside the apartment; outside stays empty."], drawing: S("The rooms with clear colours", <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: "Vote 8 × 8", lines: ["Each block of 8 × 8 pixels votes for one label:", "a 64 × 64 grid of 0.625 m cells."], drawing: S("The rooms as cells", <RawSketch />) },
        ]} />
      </>,
    },
    {
      title: "Where it comes from", short: "Training data",
      note: "apartment2000",
      body: <>
        <HowFacts facts={[{ value: "500", label: "floors chosen from Swiss Dwellings" }, { value: "1,987", label: "apartments cut from them, after checks" }, { value: "23,805", label: "training updates" }, { value: "92 m²", label: "mean apartment area, 21 to 275 m²" }]} />
        <HowSplit figure={S("A training apartment with its room labels and blue support markers on the outer walls", <ModelPicture markers />)}>
          <HowText>The floors are a hand-cleaned subset of Swiss Dwellings, a published collection of Swiss residential buildings by Archilyse AG, published on Zenodo. The project took 500 whole floors, cleaned them by hand, adapted them to the 0.625 m grid and added support points on the facade: the places where inner walls may meet it. 2,000 apartments were cut out; 13 failed the geometry checks, 1,987 remain.</HowText>
          <HowText>Each apartment is one training pair: the picture (outline, entrance, supports in blue) and the number of bedrooms in, the room labels of the real plan out. The supports were placed by a fixed rule: 5 to 6.25 m apart along the facade, first where a room wall of the real plan meets it, then at returns, turns and ends of the facade.</HowText>
        </HowSplit>
        <StepSequence title="Preparing one floor (by hand, about 10 minutes a floor)" columns={3} steps={[
          { title: "Check the outline", lines: ["The floor's outline is checked against the plan;", "plans with curved walls are dropped."], drawing: S("A floor outline checked", <><rect className="st-sk st-sk--heavy" x={30} y={30} width={180} height={100} /><path className="st-sk st-sk--dash" d="M30 30Q120 0 210 30" /><Txt x={120} y={148} anchor="middle">curved: dropped</Txt></>) },
          { title: "Centre and rotate", lines: ["The floor is centred and turned", "so its walls run along the grid."], drawing: S("A floor turned onto the grid", <><rect className="st-sk st-sk--dash" x={60} y={40} width={120} height={70} transform="rotate(-12 120 75)" /><rect className="st-sk st-sk--heavy" x={60} y={40} width={120} height={70} /></>) },
          { title: "Build the grid", lines: ["A grid of 0.625 m modules is laid over it;", "every wall is snapped to a grid line."], drawing: S("The 0.625 m grid over the floor", <><rect className="st-sk st-sk--heavy" x={40} y={30} width={160} height={100} />{Array.from({ length: 15 }, (_, i) => <path key={i} className="st-sk st-sk--thin" d={`M${50 + i * 10} 30V130`} />)}{Array.from({ length: 9 }, (_, i) => <path key={"h" + i} className="st-sk st-sk--thin" d={`M40 ${40 + i * 10}H200`} />)}</>) },
          { title: "Label the cells", lines: ["Each cell gets its room: living room, kitchen,", "bath, bedroom, corridor, storeroom, balcony."], drawing: S("Cells labelled by room", <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} grid />), key: true },
          { title: "Doors and supports", lines: ["Every door at least 2 cells wide;", "support points added on the facade."], drawing: S("Support points on the facade", <><rect className="st-sk st-sk--heavy" x={40} y={30} width={160} height={100} />{[70, 130, 200].map((x) => <rect key={x} x={x - 4} y={26} width={8} height={8} fill="#00f" />)}<rect x={36} y={86} width={8} height={8} fill="#00f" /></>) },
          { title: "Cut the apartments", lines: ["Each apartment of the floor becomes one sample:", "2,000 cut, 1,987 passed the checks."], drawing: S("A floor cut into apartments", <><rect className="st-sk st-sk--heavy" x={30} y={40} width={180} height={80} /><path className="st-sk" d="M90 40V120M150 40V120" /><rect className="st-sk st-sk--key" x={150} y={40} width={60} height={80} /></>) },
        ]} />
        <FactsTable caption="The data" rows={[
          { label: "Source", value: "Swiss Dwellings", note: "by Archilyse AG; a manually cleaned subset; which release was used is not recorded in the engine" },
          { label: "Floors and apartments", value: "1,987 apartments", note: "from 499 of the 500 floors; 13 apartments excluded in checks" },
          { label: "Split by whole floor", value: "1,587 / 200 / 200", note: "train, validation, test: 399, 50 and 50 floors; no floor in two parts" },
          { label: "Grid", value: "0.625 m", note: "64 × 64 cells = 40 × 40 m; conditioning at 512 × 512, 0.078 m a pixel" },
          { label: "Bedrooms", value: "0 to 4", note: "0: 9 %, 1: 24 %, 2: 39 %, 3: 24 %, 4: 4 %; so 4 bedrooms is rare in what it learned from" },
          { label: "Rooms present", value: "living, kitchen, bath", note: "in every apartment; corridor 95 %, balcony 34 %, storeroom 16 %, a second bath 38 %" },
        ]} />
        <FactsTable caption="The training" rows={[
          { label: "Updates", value: "23,805", note: "batch 1 × 4; 40 passes over the data, then 7,935 updates balanced by bedroom count" },
          { label: "Objective", value: "flow matching", note: "the error is measured only on the apartment's cells" },
          { label: "Optimiser", value: "AdamW", note: "learning rate 0.0001; BF16 base, FP32 adapters" },
        ]} />
        <HowText>The project's eCAADe 2026 paper describes the method on an earlier training set, 1,768 apartments chosen from 18,510 cleaned apartments of Swiss Dwellings, and adds reward adapters trained afterwards for functional completeness, circulation and geometry (51 % valid layouts without them, 80 % with them, on one apartment). The model running here is the later Final Model v1, trained on the 1,987 apartments above; its own documents list no reward adapters.</HowText>
      </>,
    },
    {
      title: "What it paints", short: "Room types and sizes",
      body: <>
        <FactsTable caption="Room labels it can paint" rows={[
          { label: "Living room", value: "1", note: "in every training apartment" },
          { label: "Kitchen", value: "1" },
          { label: "Bathroom", value: "1 to 3", note: "ranked by size; a 4th is reserved, never seen" },
          { label: "Bedroom", value: "0 to 4", note: "ranked by size; the largest becomes the Bedroom, the others Children's rooms" },
          { label: "Corridor", value: "the hall" },
          { label: "Storeroom, balcony", value: "zones", note: "a balcony inside the outline becomes a loggia" },
        ]} />
        <HowList items={[
          "Size: anything that fits in 40 × 40 m (64 × 64 cells); the training apartments ran from 21 to 275 m².",
          "Shape: right angles on the 0.625 m grid only; no curves, no diagonals.",
          "No walls, doors, windows or furniture: only a label per cell. Those come from the processing.",
        ]} />
        <HowFigureRow items={[
          { figure: <HowFigure label={`Design ${D5.n} as painted`}><Rooms rooms={D5.raw as unknown as Room[]} s={16} x0={20} y0={30} grid /></HowFigure>, caption: `Design ${D5.n} as painted: hall, living room, kitchen, bath, three bedrooms.` },
          { figure: <HowFigure label={`Design ${D5.n} processed`}><Rooms rooms={D5.proc as unknown as Room[]} s={16} x0={20} y0={30} walls doors={D5.doors as unknown as { at: Pt; entrance: boolean }[]} /></HowFigure>, caption: `The same after processing: rooms repaired and typed, doors added (dots; the entrance in clay).` },
        ]} />
      </>,
    },
    {
      title: "From labels to a plan", short: "Processing",
      note: "the studio's code",
      body: <>
        <HowText>The processing is not learned: it is the studio's own code (stc.floorplan), the same that judges the apartments of the Design Studio. It tries three ways for every painting (no repair, a strict repair and a bold repair) and keeps the best.</HowText>
        <StepSequence title="Processing one painting" columns={4} steps={[
          { title: "Read the cells", lines: ["The labels are read on the outline's own cells;", "a balcony outside the outline is dropped."], drawing: S("The painted labels", <RawSketch />) },
          { title: "Find the rooms", lines: ["Each connected piece of one label is a room.", "Pieces under 4 cells join the neighbour."], drawing: S("Rooms as connected pieces", <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} walls />) },
          { title: "Tidy", lines: ["Thin balcony strips go to the room behind;", "extra rooms merge, a missing bath is carved."], drawing: S("Tidy: merge and carve", <><Box x={30} y={40} w={80} h={70} t="extra room" /><SketchArrow points={[[112, 75], [140, 75]]} /><Box x={142} y={40} w={70} h={70} t="merged" key_ /></>) },
          { title: "Repair", lines: ["Cells move between rooms, up to 40 moves:", "thin spurs, walls shifted, narrow rooms grown."], drawing: S("A wall moved by one cell", <><rect className="st-sk" x={40} y={40} width={160} height={80} /><path className="st-sk st-sk--dash" d="M110 40V120" /><path className="st-sk st-sk--key" d="M125 40V120" /><SketchArrow points={[[110, 132], [125, 132]]} label="one cell" at={[130, 136]} /></>), key: true },
          { title: "Name the rooms", lines: ["Largest bedroom Bedroom, the others Children;", "a kitchen open to the living room is open."], drawing: S("Typed rooms", <Rooms rooms={D5.proc as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: "Entrance and doors", lines: ["The entrance must open into the hall or living room;", "doors are inferred from a hall outwards."], drawing: S("Doors added", <PlanSketch />) },
          { title: "Judge and pick", lines: ["Each way is checked against the plan rules;", "the best of the three is kept, then ranked."], drawing: S("Three ways, one kept", <><Box x={20} y={50} w={60} h={50} t="none" /><Box x={90} y={50} w={60} h={50} t="strict" key_ /><Box x={160} y={50} w={60} h={50} t="bold" /></>) },
          { title: "Furnish and measure", lines: ["The Furnisher places furniture in every room;", "fit, daylight and efficiency are measured."], drawing: S("The furnished plan", <PlanSketch />) },
        ]} />
        <FactsTable caption="What the repair may do" rows={[
          { label: "Keeps", value: "outline, entrance, count", note: "every room stays one piece of at least 4 cells" },
          { label: "Moves", value: "spurs, walls, grow", note: "walls by 1 to 4 cells, towards the minimum width and area of the plan rules" },
          { label: "Access", value: "extend the hall", note: "a room reached only through another gets a 2-cell-wide hall" },
          { label: "Swaps", value: "room kinds", note: "also living room and bedroom: when a room lacks a window, or the living room is smaller than a bedroom" },
        ]} />
      </>,
    },
    {
      title: "Valid, and in which order", short: "Valid and ranked",
      body: <>
        <HowText>A design counts as valid when it has the right number of rooms, nothing else: as painted (Raw) by the model's own count of bedrooms, after processing (Processed) as the studio's code reads it. The plan rules (room sizes, widths, windows, access, the hall) do not decide validity; they order the valid designs, best first: all rules met before any broken, then by how much the broken rules weigh.</HowText>
        <FactsTable caption="The example run, 8 designs of 4 rooms: valid as painted / processed" rows={RUN.map((r) => ({ label: `Design ${r.n}`, value: `${r.raw ? "valid" : "no"} / ${r.proc ? "valid" : "no"}`, note: r.rawWhy ? `painted with ${r.rawWhy}` : "painted with 3 of 3 bedrooms" }))} />
        <HowText>The commonest failure is too few bedrooms. Processing can change the count: design {D2.n} was painted with 2 of 3 bedrooms, and the studio's code read 3 bedrooms from it (how exactly, the run does not record).</HowText>
      </>,
    },
    {
      title: "Limits", short: "Limits",
      body: <>
        <CannotDo items={[
          { title: "More than 4 bedrooms", text: "The count is 0 to 4; 4 bedrooms made up 4 % of the training apartments, so it is painted least reliably." },
          { title: "Support points", text: "The training floors marked where inner walls may meet the facade (blue), always 5 to 6.25 m apart. Points are optional here: without them the model places walls freely; with them it reads them as it learned, but it is not bound to put a wall at each one." },
          { title: "Walls, doors, windows", text: "The model paints labels only. Walls, doors and windows come from the studio's processing, not from the model." },
          { title: "Free geometry", text: "Right angles on the 0.625 m grid only, inside 40 × 40 m; one apartment at a time, never a whole floor." },
          { title: "Building rules", text: "It learned from examples and knows no rules. The plan rules are checked afterwards; an architect checks the final plan." },
          { title: "Every count", text: "It often paints one bedroom too few: in the example run, 7 of 8 paintings had fewer than the 3 asked for." },
        ]} />
        <HowText>Hardware: the model needs about 25 GB on the graphics card and about a minute to load once; it then stays loaded.</HowText>
      </>,
    },
  ],
  sources: [ECAADE, CAADRIA, ...LAYOUT_REFERENCES, ...LAYOUT_LINKS],
};
void HowSub;
