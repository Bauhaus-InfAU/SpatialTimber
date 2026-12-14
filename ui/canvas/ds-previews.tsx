// The design system artifact's cards for the three template parts (Start over, About with links and
// QR, How it works in diagram style E4), rendered from the package itself so the cards match the apps exactly.
// Built and written by `node ui/canvas/ds-previews.cjs <out dir>`.
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { About, AppHeader, Diagram, HowItWorksPage, IoDiagram, QrCode, StepDiagram } from "../src/index";
import { STRUCTURE_HOW, STRUCTURE_LINKS } from "../gallery/template";
import type { DiagramEdge, DiagramNode } from "../src/index";

const html = (n: ReactNode) => renderToStaticMarkup(<>{n}</>);
const noop = () => undefined;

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
  { id: "s", x: 0, y: 0, w: 170, h: 92, title: "Design Studio", attrs: ["app", "draws the plan"], shape: "part" },
  { id: "t", x: 280, y: 0, w: 190, h: 92, title: "Structure service", attrs: ["HTTP", "model loaded once"], shape: "part", key: true },
  { id: "f", x: 0, y: 160, w: 170, h: 92, title: "Furnisher service", attrs: ["HTTP", "rules, no training"], shape: "part" },
  { id: "w", x: 280, y: 160, w: 190, h: 92, title: "U-Net weights", attrs: ["file", "on the GPU"], shape: "part" },
];
const PART_EDGES: DiagramEdge[] = [
  { points: [[170, 46], [280, 46]], label: "calls", at: [210, 38] },
  { points: [[85, 92], [85, 160]], label: "calls", at: [94, 130] },
  { points: [[375, 92], [375, 160]], label: "loads", at: [384, 130] },
];

const ASK = `<div class="st-startover-ask" role="dialog" aria-label="Start over?"><b>Start over?</b><p>Back to the start plan. Your walls and the undo history are cleared.</p><div><button class="st-btn st-btn--secondary st-btn--sm">Keep working</button><button class="st-btn st-btn--primary st-btn--sm">Start over</button></div></div>`;

export function cards(): Record<string, string> {
  const header = html(<AppHeader app="structure" engine="ready" onStartOver={noop} how={STRUCTURE_HOW} />);
  return {
    StartOver: header.replace(/(<span class="st-startover">[\s\S]*?<\/button>)/, `$1${ASK}`),
    AboutLinks: html(<About app="structure" links={STRUCTURE_LINKS} onClose={noop} />),
    QrCode: html(<QrCode value="https://doi.org/10.52842/conf.ecaade.2026.1.261" size={200} />),
    HowItWorks: html(<HowItWorksPage app="structure" how={STRUCTURE_HOW} onClose={noop} />),
    DiagramE4: html(<div style={{ display: "grid", gap: 28 }}>
      <IoDiagram io={STRUCTURE_HOW.io} />
      <StepDiagram steps={STRUCTURE_HOW.steps} />
      <div style={{ display: "flex", gap: 40, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ width: 450 }}><Diagram nodes={FLOW_NODES} edges={FLOW_EDGES} width={450} height={252} label="A flowchart" /></div>
        <div style={{ width: 470 }}><Diagram nodes={PART_NODES} edges={PART_EDGES} width={470} height={252} label="A structure of parts" /></div>
      </div>
    </div>),
  };
}
