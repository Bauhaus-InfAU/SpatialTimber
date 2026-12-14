// The template parts as an app uses them: Start over in the header with
// its question, How it works filled for the Structure Check, this tool's links on About with a QR code for every live
// link, and the diagram language (E4) on a flowchart and a structure. The texts are the design canvas's drafts; each app
// session writes its own from its engine.
import { useState } from "react";
import { AppShell, Diagram, HowFigure, IoDiagram, MEASURE_RAMP, QrCode, Section, StepDiagram } from "../src/index";
import { DEEP_HOW } from "./howDetail";
import type { DiagramEdge, DiagramNode, HowItWorks, Link } from "../src/index";

/** The Structure Check's own links, as apps/structure/web/src/links.ts would hold them. */
export const STRUCTURE_LINKS: Link[] = [
  { kind: "code", title: "Structure model and its training", url: "https://github.com/Bauhaus-InfAU/SpatialTimber", state: "live" },
  { kind: "model", title: "Trained weights", url: "https://huggingface.co/Bauhaus-InfAU/SpatialTimber-StructureSurrogate", state: "live" },
];

const R = MEASURE_RAMP;
/** The Structure Check's page, as apps/structure/web/src/how.tsx would hold it (draft texts from the canvas). */
export const STRUCTURE_HOW: HowItWorks = {
  headline: "A learned estimate of how hard every wall works",
  kind: "Learned model",
  does: "You draw the walls and slab of a timber extension; in about 90 ms the Structure Check estimates how hard each wall and slab cell works, its utilisation, where 1.0 is the limit. A structural calculation (FEM) takes about a minute for the same; the model learned from 184,550 of them.",
  io: {
    inputs: [{ title: "Walls", detail: "X and Y, per storey" }, { title: "Slab", detail: "per storey" }, { title: "Supports", detail: "where loads go down" }],
    engine: { kind: "Learned model", title: "U-Net", detail: "about 14 M parameters" },
    outputs: [{ title: "Utilisation", detail: "per wall and storey" }, { title: "Slab deflection", detail: "per storey" }],
  },
  steps: [
    { title: "Rasterise", text: "The plan becomes 17 layers on a grid of 0.625 m cells." },
    { title: "Predict", text: "One pass through the network, about 5 ms on the GPU." },
    { title: "Suggest", text: "The gradient rates which walls to add or take away." },
  ],
  origin: {
    kind: "training",
    facts: [{ value: "184,550", label: "synthetic wall and slab structures" }, { value: "~4,000", label: "base variants, flipped and rotated" }, { value: "R² 0.94", label: "mean agreement with FEM on held-out structures" }, { value: "5 ms", label: "a prediction; the FEM it imitates takes about a minute" }],
    text: "Each training structure was calculated with FEM in Karamba. The network learned to reproduce those results: it sees examples, never the formulas.",
  },
  reading: {
    figure: (
      <HowFigure label="A storey plan with each wall coloured by its utilisation; one wall near the limit is deep clay" legend={{ lo: "0 idle", hi: "1.0 limit" }}>
        <rect x={20} y={20} width={360} height={160} fill="none" stroke="var(--st-ink)" strokeWidth={5} />
        <path d="M120 20V180" stroke={R[4]} strokeWidth={5} /><path d="M220 20V110" stroke={R[1]} strokeWidth={5} /><path d="M300 20V180" stroke={R[9]} strokeWidth={5} /><path d="M220 110H380" stroke={R[6]} strokeWidth={5} /><path d="M20 100H120" stroke={R[2]} strokeWidth={5} />
        <path d="M300 70H326" stroke="var(--st-ink-2)" /><rect x={326} y={59} width={40} height={22} fill="var(--st-paper)" stroke="var(--st-clay)" />
        <text x={346} y={74.5} textAnchor="middle" style={{ font: "600 12px var(--st-sans)", fill: "var(--st-ink)" }}>0.90</text>
      </HowFigure>
    ),
    points: ["Oat is idle, deep clay is near the limit; a wall above 1.0 is drawn in ink.", "Most walls are pale; the most loaded piece is often beside a support.", "Point at a wall for its value on every storey."],
  },
  limits: ["Trained on synthetic structures, not on measured buildings.", "One material model is built in; other timber products need new training.", "An estimate for design: a structural engineer checks the final building."],
  sources: [...STRUCTURE_LINKS],
};

const FLOW_NODES: DiagramNode[] = [
  { id: "a", x: 0, y: 14, w: 110, h: 36, title: "Plan drawn", shape: "pill" },
  { id: "b", x: 160, y: 14, w: 110, h: 36, title: "Rasterise" },
  { id: "c", x: 320, y: 14, w: 110, h: 36, title: "Predict" },
  { id: "d", x: 305, y: 96, w: 140, h: 76, title: "Above 1.0?", shape: "decision" },
  { id: "e", x: 110, y: 116, w: 130, h: 36, title: "Suggest walls" },
  { id: "f", x: 305, y: 216, w: 140, h: 36, title: "Mark the wall", key: true },
];
const FLOW_EDGES: DiagramEdge[] = [
  { points: [[110, 32], [160, 32]] }, { points: [[270, 32], [320, 32]] }, { points: [[375, 50], [375, 96]] },
  { points: [[305, 134], [240, 134]], label: "no", at: [262, 126] }, { points: [[375, 172], [375, 216]], label: "yes", at: [384, 198] },
];
const PART_NODES: DiagramNode[] = [
  { id: "s", x: 0, y: 0, w: 170, h: 92, title: "Design Studio", attrs: ["app · port 8765", "draws the plan"], shape: "part" },
  { id: "t", x: 280, y: 0, w: 190, h: 92, title: "Structure service", attrs: ["HTTP · port 8775", "model loaded once"], shape: "part", key: true },
  { id: "f", x: 0, y: 160, w: 170, h: 92, title: "Furnisher service", attrs: ["HTTP · port 8774", "rules, no training"], shape: "part" },
  { id: "w", x: 280, y: 160, w: 190, h: 92, title: "U-Net weights", attrs: ["file · 14 M parameters", "on the GPU"], shape: "part" },
];
const PART_EDGES: DiagramEdge[] = [
  { points: [[170, 46], [280, 46]], label: "calls", at: [210, 38] },
  { points: [[85, 92], [85, 160]], label: "calls", at: [94, 130] },
  { points: [[375, 92], [375, 160]], label: "loads", at: [384, 130] },
];

export function TemplateDemo({ onBack }: { onBack: () => void }) {
  const [edits, setEdits] = useState(3);
  const [deep, setDeep] = useState(true);
  return (
    <AppShell app="structure" engine="ready" links={STRUCTURE_LINKS} how={deep ? DEEP_HOW : STRUCTURE_HOW}
      onStartOver={() => setEdits(0)} startOverAsk={edits > 0 ? "Back to the start plan. Your walls and the undo history are cleared." : undefined}
      headerRight={<button className="st-topbtn" onClick={onBack}>Back to the gallery</button>}
      leftTitle="Try it" right={undefined}
      left={<>
        <Section title="Start over"><p className="st-muted">Edits since the start: {edits}. With edits, Start over asks first; without, it starts over at once.</p><button className="st-btn st-btn--secondary st-btn--sm" onClick={() => setEdits(edits + 1)}>Make an edit</button></Section>
        <Section title="How it works page"><p className="st-muted">{deep ? "Detailed page (HowPage): sections of the app's own, drawn inputs and outputs, step sequences, a walkthrough, tables." : "Seven fixed sections (HowItWorks); `more` adds content under any of them."}</p><button className="st-btn st-btn--secondary st-btn--sm" onClick={() => setDeep(!deep)}>{deep ? "Show the seven-section page" : "Show the detailed page"}</button></Section>
        <Section title="How it works and About"><p className="st-muted">How it works and About are in the header. On About, a live link's QR button shows its code over the sheet; a click anywhere goes back.</p></Section>
      </>}>
      <div className="st-stage-fill" style={{ overflow: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 28, background: "var(--st-paper)" }}>
        <Section title="Inputs and outputs" tag="IoDiagram"><IoDiagram io={STRUCTURE_HOW.io} /></Section>
        <Section title="Steps" tag="StepDiagram"><StepDiagram steps={STRUCTURE_HOW.steps} /></Section>
        <div style={{ display: "flex", gap: 48, flexWrap: "wrap", alignItems: "flex-start" }}>
          <Section title="Flowchart" tag="Diagram"><Diagram nodes={FLOW_NODES} edges={FLOW_EDGES} width={450} height={252} label="A flowchart: plan drawn, rasterise, predict; above 1.0 marks the wall, otherwise suggest walls." /></Section>
          <Section title="Structure" tag="Diagram, shape part"><Diagram nodes={PART_NODES} edges={PART_EDGES} width={470} height={252} label="The studio calls the structure and furnisher services; the structure service loads the U-Net weights." /></Section>
        </div>
        <div style={{ display: "flex", gap: 48, flexWrap: "wrap", alignItems: "flex-start" }}>
          <Section title="Reading figure" tag="HowFigure">{STRUCTURE_HOW.reading.figure}</Section>
          <Section title="QR code" tag="QrCode"><div style={{ background: "#fff", padding: 12, borderRadius: 12, width: "max-content" }}><QrCode value="https://doi.org/10.52842/conf.ecaade.2026.1.261" size={180} /></div><p className="st-muted">Scan it: the eCAADe 2026 paper.</p></Section>
        </div>
      </div>
    </AppShell>
  );
}
