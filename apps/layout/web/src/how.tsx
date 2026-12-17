// The Layout Generator's "How it works" page, the detailed form (ui HowPage): the inputs, the training data, the
// adapters, the outputs, the limits, the raster grid, the post-processing, with drawings. Every figure is sourced in apps/layout/HOW.md; the example is a real run (howExample.ts).
// Models, adapters and datasets by their names; people stay on About.
// One document per language (APP_RULES 31): `makeHow(de)` writes each text in English and in German side by side
// (`w(en, de)`), the drawings' labels included; LAYOUT_HOW is the English, LAYOUT_HOW_DE the German.
import type { ReactNode } from "react";
import { CannotDo, Diagram, FactsTable, HowFacts, HowFigure, HowFigureRow, HowList, HowSketch, HowSplit, HowSub, HowText, IoFigure, SketchArrow, SketchDim, StepSequence, roomGroup } from "@spatialtimber/ui";
import type { DiagramEdge, DiagramNode, HowPage, Link } from "@spatialtimber/ui";
import { LAYOUT_LINKS, LAYOUT_REFERENCES } from "./links";
import { EXAMPLE } from "./howExample";

// ---- drawing helpers ---------------------------------------------------------------------------------------------------
type Pt = readonly [number, number];
type Room = { type: string; polygon: readonly Pt[]; windows?: readonly Pt[] };
type W2 = (en: string, de: string) => string;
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
function OutlineDrawn({ w }: { w: W2 }) {
  const f = at(K, X0, Y0), [e0, e1] = [f(ENT[0]), f(ENT[1])];
  return <g>
    <rect x={X0} y={Y0} width={H * K} height={W * K} fill="var(--st-plan-living)" fillOpacity={0.35} />
    {/* outer walls heavy, the inner (party) wall thin; the side x = W is the inner wall, drawn at the bottom */}
    <path className="st-sk st-sk--heavy" d={`M${X0} ${Y0 + W * K}V${Y0}H${X0 + H * K}V${Y0 + W * K}`} />
    <path className="st-sk" d={`M${X0} ${Y0 + W * K}H${X0 + H * K}`} style={{ strokeWidth: 2 }} />
    <path d={`M${e0[0]} ${e0[1]}H${e1[0]}`} stroke="var(--st-clay)" strokeWidth={5} />
    <Txt x={(e0[0] + e1[0]) / 2} y={Y0 + W * K + 14} anchor="middle">{w("entrance", "Eingang")}</Txt>
    {SUP.map((p, i) => { const [px, py] = f(p); return <circle key={i} cx={px} cy={py} r={4} fill="var(--st-ink)" />; })}
    <SketchDim x1={X0} y1={Y0} x2={X0 + H * K} y2={Y0} label={w("13.75 m", "13,75 m")} off={10} />
    <SketchDim x1={X0} y1={Y0 + W * K} x2={X0} y2={Y0} label={w("8.13 m", "8,13 m")} off={-10} />
  </g>;
}
// the picture the model reads: 64 x 64 cells over 40 x 40 m, here 2 units a cell (128 x 128) from (16, 16)
function ModelPicture({ markers, w }: { markers?: boolean; w: W2 }) {
  const c = 2, ox = 16, oy = 16, k = c / 0.625;           // 3.2 units a metre
  const ax = ox + 20 * c, ay = oy + 24 * c;               // the apartment placed in the canvas (illustrative position)
  const f = (p: Pt): [number, number] => [ax + p[1] * k, ay + p[0] * k];
  const [e0, e1] = [f(ENT[0]), f(ENT[1])];
  return <g>
    <rect x={ox} y={oy} width={64 * c} height={64 * c} fill="#000" />
    <rect x={ax} y={ay} width={H * k} height={W * k} fill="#fff" />
    <rect x={e0[0]} y={e0[1] - c} width={e1[0] - e0[0]} height={2 * c} fill="#f00" />
    {markers ? SUP.map((p, i) => { const [px, py] = f(p); return <rect key={i} x={px - c} y={py - c} width={2 * c} height={2 * c} fill="#00f" />; }) : null}
    <Txt x={ox + 64 * c + 8} y={oy + 10} ink>{w("64 × 64 cells", "64 × 64 Zellen")}</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 24}>40 × 40 m</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 46}>{w("black: outside", "schwarz: außen")}</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 59}>{w("white: apartment", "weiß: Wohnung")}</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 72}>{w("red: entrance", "rot: Eingang")}</Txt>
    <Txt x={ox + 64 * c + 8} y={oy + 85}>{w("blue: supports", "blau: Auflager")}</Txt>
  </g>;
}
function CountDrawn({ w }: { w: W2 }) {
  return <g>
    {[0, 1, 2, 3, 4].map((n) => <g key={n}><rect className={"st-sk" + (n === 3 ? " st-sk--key" : "")} x={30 + n * 38} y={52} width={30} height={30} />
      <Txt x={45 + n * 38} y={72} anchor="middle" ink={n === 3}>{n}</Txt></g>)}
    <Txt x={30} y={40}>{w("bedrooms wanted, one number", "gewünschte Schlafzimmer, eine Zahl")}</Txt>
    <Txt x={30} y={104}>{w("4 rooms = living room + 3 bedrooms", "4 Zi. = Wohnzimmer + 3 Schlafzimmer")}</Txt>
    <Txt x={30} y={118}>{w("→ the model is asked for 3", "→ das Modell bekommt 3")}</Txt>
  </g>;
}
const D5 = EXAMPLE.designs[0], D2 = EXAMPLE.designs[1];
const RawSketch = ({ w }: { w: W2 }) => <><Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} grid /><Txt x={X0} y={Y0 + W * K + 16}>{w("a label in every 0.625 m cell", "eine Raumart je 0,625-m-Zelle")}</Txt></>;
const PlanSketch = ({ w }: { w: W2 }) => <><Rooms rooms={D5.proc as unknown as Room[]} s={K} x0={X0} y0={Y0} walls doors={D5.doors as unknown as { at: Pt; entrance: boolean }[]} /><Txt x={X0} y={Y0 + W * K + 16}>{w("rooms, walls, doors, then furniture", "Räume, Wände, Türen, dann Möbel")}</Txt></>;

// ---- the model's conditioning, as a diagram -------------------------------------------------------------------------------
const MN = (w: W2): DiagramNode[] => [
  { id: "pic", x: 0, y: 0, w: 150, h: 46, title: w("Outline picture", "Umrissbild"), detail: "RGB, 64 × 64 → 512" },
  { id: "vae", x: 190, y: 0, w: 150, h: 46, title: w("VAE encoder", "VAE-Encoder"), detail: w("frozen, 1,024 tokens", "eingefroren, 1024 Token") },
  { id: "lora", x: 380, y: 0, w: 170, h: 46, title: "Spatial Condition-LoRA", detail: w("rank 32, learned", "Rang 32, gelernt") },
  { id: "cnt", x: 0, y: 80, w: 150, h: 46, title: w("Bedrooms", "Schlafzimmer"), detail: w("0 to 4", "0 bis 4") },
  { id: "k4", x: 190, y: 80, w: 150, h: 46, title: "K4 Count", detail: w("4 tokens, learned", "4 Token, gelernt") },
  { id: "ili", x: 190, y: 160, w: 150, h: 46, title: "ILI Global", detail: w("count over 4, 768 values", "Anzahl / 4, 768 Werte") },
  { id: "noise", x: 0, y: 240, w: 150, h: 46, title: w("Noise", "Rauschen"), detail: w("from the seed", "aus dem Startwert") },
  { id: "flux", x: 590, y: 60, w: 170, h: 86, title: "FLUX.1-schnell", detail: w("frozen, 8 Euler steps", "eingefroren, 8 Euler-Schritte"), key: true },
  { id: "dec", x: 800, y: 0, w: 140, h: 46, title: w("VAE decoder", "VAE-Decoder"), detail: w("RGB 512 × 512", "RGB 512 × 512") },
  { id: "pal", x: 800, y: 80, w: 140, h: 46, title: w("Nearest colour", "Nächste Farbe"), detail: w("12 room labels", "12 Raumzuordnungen") },
  { id: "vote", x: 800, y: 160, w: 140, h: 46, title: w("8 × 8 vote", "8 × 8 Mehrheit"), detail: w("labels 64 × 64", "Raumzuordnungen 64 × 64") },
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
/** the example's raw reason ("2 of 3 bedrooms") in German */
const whyDe = (s: string) => s.replace(/^(\d+) of (\d+) bedrooms$/, "$1 von $2 Schlafzimmern");

const ECAADE: Link = { kind: "paper", title: "Modular Cross-scale Residential Layout Generation with Performance-aware Control · eCAADe 2026", url: "https://doi.org/10.52842/conf.ecaade.2026.1.261", state: "live" };
const CAADRIA: Link = { kind: "paper", title: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027, accepted", titleDe: "Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions · CAADRIA 2027, angenommen", address: "no DOI yet", state: "in press" };

function makeHow(de: boolean): HowPage {
  const w: W2 = (en, d) => (de ? d : en);
  return {
  headline: w("A learned model that paints apartment layouts", "Ein trainiertes Modell, das Wohnungsgrundrisse malt"),
  kind: "Learned model",
  lead: w("You draw the outline of one apartment and ask for a number of rooms. An image model, FLUX.1-schnell with three adapters trained by the project, paints a room label into every 0.625 m cell of it in eight steps, about 3.4 s. The studio's own code then turns the painting into a plan with walls and doors, repairs it, checks it against the plan rules, furnishes it and measures it.",
    "Sie zeichnen den Umriss einer Wohnung und geben eine Zahl von Zimmern vor. Ein Bildmodell, FLUX.1-schnell mit drei vom Projekt trainierten Adaptern, malt in acht Schritten, in etwa 3,4 s, eine Raumzuordnung in jede ihrer Zellen von 0,625 m. Der Code des Design Studio macht daraus dann einen Grundriss mit Wänden und Türen, repariert ihn, prüft ihn gegen die Grundrissregeln, möbliert ihn und misst ihn."),
  sections: [
    {
      title: w("What goes in and what comes out", "Was hineingeht und was herauskommt"), short: w("Inputs and outputs", "Eingaben und Ergebnisse"),
      body: <>
        <IoFigure
          inputs={[
            { title: w("The outline you draw", "Der Umriss, den Sie zeichnen"), caption: w("Corners on the 0.625 m grid; each side an outer or an inner wall; an entrance zone on an inner wall; optional support points on the outer walls (dots).", "Ecken auf dem Raster von 0,625 m; jede Seite eine Außen- oder Innenwand; ein Eingangsbereich auf einer Innenwand; optional Auflagerpunkte auf den Außenwänden (Punkte)."), drawing: S(w("The Deep apartment, 13.75 by 8.13 m, outer walls heavy, the inner wall thin, the entrance in clay, three support points on the outer walls", "Die tiefe Wohnung, 13,75 auf 8,13 m, Außenwände kräftig, die Innenwand dünn, der Eingang in Ton, drei Auflagerpunkte auf den Außenwänden"), <OutlineDrawn w={w} />), facts: [{ label: w("Grid", "Raster"), value: w("0.625 m", "0,625 m") }, { label: w("Sides", "Seiten"), value: w("outer or inner wall", "Außen- oder Innenwand") }] },
            { title: w("The picture the model reads", "Das Bild, das das Modell liest"), caption: w("The app turns the outline into a 64 × 64 picture: outside black, the apartment white, the entrance red, each support point a blue mark of 2 × 2 cells.", "Das Werkzeug macht aus dem Umriss ein Bild von 64 × 64 Zellen: außen schwarz, die Wohnung weiß, der Eingang rot, jeder Auflagerpunkt eine blaue Marke von 2 × 2 Zellen."), drawing: S(w("A black square of 64 by 64 cells with the apartment in white, the entrance in red and the support points in blue", "Ein schwarzes Quadrat von 64 auf 64 Zellen mit der Wohnung in Weiß, dem Eingang in Rot und den Auflagerpunkten in Blau"), <ModelPicture markers w={w} />), facts: [{ label: w("Size", "Größe"), value: w("64 × 64 cells, 40 × 40 m", "64 × 64 Zellen, 40 × 40 m") }, { label: w("Supports (blue)", "Auflager (blau)"), value: w("the points you place", "die Punkte, die Sie setzen"), note: w("none placed: no blue; the training floors had them, see Where it comes from", "keine gesetzt: kein Blau; die Trainingsgrundrisse hatten welche, siehe Woher es kommt") }] },
            { title: w("How many bedrooms", "Wie viele Schlafzimmer"), caption: w("One number, 0 to 4: the rooms you ask for, less the living room.", "Eine Zahl, 0 bis 4: die gewünschten Zimmer ohne das Wohnzimmer."), drawing: S(w("Five boxes 0 to 4, the box 3 marked", "Fünf Kästchen 0 bis 4, das Kästchen 3 markiert"), <CountDrawn w={w} />), facts: [{ label: w("Range", "Bereich"), value: w("0 to 4 bedrooms", "0 bis 4 Schlafzimmer") }] },
          ]}
          engine={{ kind: "Learned model", title: w("FLUX.1-schnell + adapters", "FLUX.1-schnell + Adapter"), detail: w("Final Model v1, step 23,805", "Final Model v1, Schritt 23.805"), facts: [{ label: w("Learned", "Gelernt"), value: w("133.9 M parameters", "133,9 Mio. Parameter") }, { label: w("Steps", "Schritte"), value: "8" }, { label: w("Time", "Zeit"), value: w("about 3.4 s a layout", "etwa 3,4 s je Grundriss") }] }}
          outputs={[
            { title: w("Raw: the painted labels", "Roh: die gemalten Raumzuordnungen"), caption: w("A room label in every cell of the apartment, as the model painted it. No walls, doors or windows.", "Eine Raumzuordnung in jeder Zelle der Wohnung, so wie das Modell sie gemalt hat. Keine Wände, Türen oder Fenster."), drawing: S(w("The example's raw layout: rooms as blocks of cells on the grid", "Der rohe Grundriss des Beispiels: Räume als Blöcke von Zellen auf dem Raster"), <RawSketch w={w} />), facts: [{ label: w("Labels", "Raumzuordnungen"), value: w("12 kinds of room", "12 Raumarten") }, { label: w("Grid", "Raster"), value: w("64 × 64 cells", "64 × 64 Zellen") }] },
            { title: w("Processed: a plan", "Nachbearbeitet: ein Grundriss"), caption: w("The studio's code reads the labels as rooms, repairs them, adds walls, doors and windows, furnishes and measures it.", "Der Code des Design Studio liest die Raumzuordnungen als Räume, repariert sie, ergänzt Wände, Türen und Fenster, möbliert und misst den Grundriss."), drawing: S(w("The example's processed plan with walls and doors", "Der nachbearbeitete Grundriss des Beispiels mit Wänden und Türen"), <PlanSketch w={w} />, true), facts: [{ label: w("By", "Durch"), value: w("the studio's code, no learning", "den Code des Design Studio, ohne Lernen") }] },
          ]}
        />
        <HowText>{de
          ? <>Das Beispiel auf dieser Seite ist ein echter Durchlauf: der erste Startumriss, 4 Zimmer, 8 Entwürfe. {rawOk} von 8 hatten wie gemalt die richtige Zahl von Schlafzimmern, {procOk} von 8 nach der Nachbearbeitung. Gezeichnet ist hier der Entwurf Nummer {D5.n}.</>
          : <>The example on this page is a real run: the first starting outline, 4 rooms, 8 designs. {rawOk} of 8 had the right number of bedrooms as painted, {procOk} of 8 after processing. The design drawn here is number {D5.n}.</>}</HowText>
      </>,
    },
    {
      title: w("The model and its adapters", "Das Modell und seine Adapter"), short: w("The model", "Das Modell"),
      note: "Final Model v1",
      body: <>
        <HowText>{w("The base is FLUX.1-schnell by Black Forest Labs, an image generator with about 12 billion parameters (its model card). It stays frozen: it is never retrained. Three small parts learned by the project tell it where to paint and how many bedrooms; the combination of several conditions comes from UniCombine.",
          "Die Grundlage ist FLUX.1-schnell von Black Forest Labs, ein Bildgenerator mit etwa 12 Milliarden Parametern (laut seiner Modellbeschreibung). Es bleibt eingefroren: Es wird nie nachtrainiert. Drei kleine, vom Projekt gelernte Teile sagen ihm, wo es malen soll und wie viele Schlafzimmer; die Verbindung mehrerer Bedingungen stammt aus UniCombine.")}</HowText>
        <Diagram nodes={MN(w)} edges={ME} width={940} height={286} label={w("The outline picture goes through the frozen VAE encoder and the Spatial Condition-LoRA; the bedroom count through K4 Count and ILI Global; with noise from the seed they condition FLUX.1-schnell for 8 steps; the VAE decoder, the nearest colour and an 8 by 8 vote give the 64 by 64 labels.",
          "Das Umrissbild geht durch den eingefrorenen VAE-Encoder und die Spatial Condition-LoRA, die Zahl der Schlafzimmer durch K4 Count und ILI Global; mit dem Rauschen aus dem Startwert steuern sie FLUX.1-schnell über 8 Schritte; der VAE-Decoder, die nächste Farbe und eine Mehrheit über 8 auf 8 Pixel ergeben die Raumzuordnungen von 64 auf 64 Zellen.")} />
        <FactsTable caption={w("The parts", "Die Teile")} rows={[
          { label: "FLUX.1-schnell", value: w("frozen base", "eingefrorene Grundlage"), note: w("transformer and VAE by Black Forest Labs, pinned revision 741f7c3; text input not used", "Transformer und VAE von Black Forest Labs, festgelegte Revision 741f7c3; die Texteingabe wird nicht genutzt") },
          { label: "Spatial Condition-LoRA", value: w("learned, rank 32", "gelernt, Rang 32"), note: w("alpha 32; the outline picture, encoded by the frozen VAE into 1,024 tokens of 64 values, steers every block", "Alpha 32; das Umrissbild, vom eingefrorenen VAE in 1024 Token zu 64 Werten kodiert, steuert jeden Block") },
          { label: "K4 Count", value: w("learned, 4 tokens", "gelernt, 4 Token"), note: w("the bedroom count through a periodic embedding (256) and two layers (4,096) into four tokens; after AttriCtrl", "die Zahl der Schlafzimmer über eine periodische Einbettung (256) und zwei Schichten (4096) in vier Token; nach AttriCtrl") },
          { label: "ILI Global", value: w("frozen + learned", "eingefroren + gelernt"), note: w("the count over 4 through a frozen numeric encoder from iCCDM (128) and a learned projection (768)", "die Anzahl durch 4 über einen eingefrorenen Zahlen-Encoder aus iCCDM (128) und eine gelernte Projektion (768)") },
          { label: w("Training helper", "Trainingshilfe"), value: w("training only", "nur im Training"), note: w("the ostris FLUX.1-schnell training adapter; switched off when painting", "der Trainingsadapter von ostris für FLUX.1-schnell; beim Malen ausgeschaltet") },
          { label: w("Learned in total", "Insgesamt gelernt"), value: w("133.9 M", "133,9 Mio."), note: w("133,851,904 parameters in 693 tensors, a 535.9 MB file; everything else is frozen", "133.851.904 Parameter in 693 Tensoren, eine Datei von 535,9 MB; alles andere ist eingefroren") },
          { label: w("Trained weights", "Trainierte Gewichte"), value: w("public", "öffentlich"), note: w("on Hugging Face, Bauhaus-InfAU/SpatialTimber-LayoutGenerator, Apache-2.0; linked under Sources", "auf Hugging Face, Bauhaus-InfAU/SpatialTimber-LayoutGenerator, Apache-2.0; verlinkt unter Quellen") },
        ]} />
        <StepSequence title={w("Painting one layout", "Einen Grundriss malen")} columns={4} steps={[
          { title: w("Encode the outline", "Den Umriss kodieren"), lines: [w("The 64 × 64 picture is enlarged to 512 × 512.", "Das Bild von 64 × 64 wird auf 512 × 512 vergrößert."), w("The VAE encodes it into 1,024 tokens.", "Der VAE kodiert es in 1024 Token.")], drawing: S(w("The outline picture", "Das Umrissbild"), <ModelPicture w={w} />) },
          { title: w("Encode the count", "Die Anzahl kodieren"), lines: [w("The number of bedrooms becomes 4 tokens (K4)", "Die Zahl der Schlafzimmer wird zu 4 Token (K4)"), w("and one global vector (ILI).", "und einem globalen Vektor (ILI).")], drawing: S(w("The count", "Die Anzahl"), <CountDrawn w={w} />) },
          { title: w("Start from noise", "Mit Rauschen beginnen"), lines: [w("A random field, fixed by the seed:", "Ein Zufallsfeld, festgelegt durch den Startwert:"), w("the same seed paints the same layout.", "derselbe Startwert malt denselben Grundriss.")], drawing: S(w("A field of noise", "Ein Feld aus Rauschen"), <g>{Array.from({ length: 140 }, (_, i) => <rect key={i} x={40 + (i % 14) * 11} y={25 + Math.floor(i / 14) * 11} width={10} height={10} fill="var(--st-ink)" fillOpacity={((i * 37) % 11) / 14} />)}</g>) },
          { title: w("Eight steps", "Acht Schritte"), lines: [w("Eight Euler steps of FLUX, each guided", "Acht Euler-Schritte von FLUX, jeder geführt"), w("by the outline and the count.", "vom Umriss und von der Anzahl.")], drawing: S(w("Eight steps from noise to layout", "Acht Schritte vom Rauschen zum Grundriss"), <g>{Array.from({ length: 8 }, (_, i) => <rect key={i} className={"st-sk" + (i === 7 ? " st-sk--key" : "")} x={20 + i * 26} y={60} width={20} height={34} style={{ fill: i === 7 ? "var(--st-plan-bedroom)" : "var(--st-ink)", fillOpacity: i === 7 ? 1 : 0.5 - i * 0.06 }} />)}<SketchArrow points={[[20, 112], [220, 112]]} label={w("8 steps", "8 Schritte")} at={[100, 130]} /></g>), key: true },
          { title: w("Decode to colour", "In Farbe dekodieren"), lines: [w("The VAE decodes a 512 × 512 colour picture.", "Der VAE dekodiert ein Farbbild von 512 × 512."), w("Each room kind has its own colour.", "Jede Raumart hat ihre eigene Farbe.")], drawing: S(w("A colour picture of rooms", "Ein Farbbild der Räume"), <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: w("Nearest colour", "Nächste Farbe"), lines: [w("Every pixel takes the nearest of 12 room colours", "Jedes Pixel nimmt die nächste von 12 Raumfarben"), w("inside the apartment; outside stays empty.", "innerhalb der Wohnung; außen bleibt es leer.")], drawing: S(w("The rooms with clear colours", "Die Räume in klaren Farben"), <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: w("Vote 8 × 8", "Mehrheit über 8 × 8"), lines: [w("Each block of 8 × 8 pixels votes for one label:", "Jeder Block von 8 × 8 Pixeln wählt eine Raumzuordnung:"), w("a 64 × 64 grid of 0.625 m cells.", "ein Raster von 64 × 64 Zellen zu 0,625 m.")], drawing: S(w("The rooms as cells", "Die Räume als Zellen"), <RawSketch w={w} />) },
        ]} />
      </>,
    },
    {
      title: w("Where it comes from", "Woher es kommt"), short: w("Training data", "Trainingsdaten"),
      note: "apartment2000",
      body: <>
        <HowFacts facts={[{ value: "500", label: w("floors chosen from Swiss Dwellings", "Geschosse aus Swiss Dwellings ausgewählt") }, { value: w("1,987", "1987"), label: w("apartments cut from them, after checks", "daraus geschnittene Wohnungen, nach den Prüfungen") }, { value: w("23,805", "23.805"), label: w("training updates", "Trainingsschritte") }, { value: "92 m²", label: w("mean apartment area, 21 to 275 m²", "mittlere Wohnfläche, 21 bis 275 m²") }]} />
        <HowSplit figure={S(w("A training apartment with its room labels and blue support markers on the outer walls", "Eine Trainingswohnung mit ihren Raumzuordnungen und blauen Auflagermarken auf den Außenwänden"), <ModelPicture markers w={w} />)}>
          <HowText>{w("The floors are a hand-cleaned subset of Swiss Dwellings, a published collection of Swiss residential buildings by Archilyse AG, published on Zenodo. The project took 500 whole floors, cleaned them by hand, adapted them to the 0.625 m grid and added support points on the facade: the places where inner walls may meet it. 2,000 apartments were cut out; 13 failed the geometry checks, 1,987 remain.",
            "Die Geschosse sind eine von Hand bereinigte Auswahl aus Swiss Dwellings, einer veröffentlichten Sammlung Schweizer Wohngebäude von Archilyse AG, erschienen auf Zenodo. Das Projekt nahm 500 ganze Geschosse, bereinigte sie von Hand, passte sie an das Raster von 0,625 m an und setzte Auflagerpunkte auf die Fassade: die Stellen, an denen Innenwände auf sie treffen dürfen. 2000 Wohnungen wurden herausgeschnitten; 13 bestanden die Geometrieprüfungen nicht, 1987 bleiben.")}</HowText>
          <HowText>{w("Each apartment is one training pair: the picture (outline, entrance, supports in blue) and the number of bedrooms in, the room labels of the real plan out. The supports were placed by a fixed rule: 5 to 6.25 m apart along the facade, first where a room wall of the real plan meets it, then at returns, turns and ends of the facade.",
            "Jede Wohnung ist ein Trainingspaar: hinein das Bild (Umriss, Eingang, Auflager in Blau) und die Zahl der Schlafzimmer, heraus die Raumzuordnungen des echten Grundrisses. Die Auflager wurden nach einer festen Regel gesetzt: 5 bis 6,25 m voneinander entlang der Fassade, zuerst dort, wo eine Raumwand des echten Grundrisses auf sie trifft, dann an Vorsprüngen, Ecken und Enden der Fassade.")}</HowText>
        </HowSplit>
        <StepSequence title={w("Preparing one floor (by hand, about 10 minutes a floor)", "Ein Geschoss vorbereiten (von Hand, etwa 10 Minuten je Geschoss)")} columns={3} steps={[
          { title: w("Check the outline", "Den Umriss prüfen"), lines: [w("The floor's outline is checked against the plan;", "Der Umriss des Geschosses wird mit dem Grundriss abgeglichen;"), w("plans with curved walls are dropped.", "Grundrisse mit gekrümmten Wänden fallen weg.")], drawing: S(w("A floor outline checked", "Ein geprüfter Geschossumriss"), <><rect className="st-sk st-sk--heavy" x={30} y={30} width={180} height={100} /><path className="st-sk st-sk--dash" d="M30 30Q120 0 210 30" /><Txt x={120} y={148} anchor="middle">{w("curved: dropped", "gekrümmt: entfällt")}</Txt></>) },
          { title: w("Centre and rotate", "Zentrieren und drehen"), lines: [w("The floor is centred and turned", "Das Geschoss wird zentriert und gedreht,"), w("so its walls run along the grid.", "damit seine Wände dem Raster folgen.")], drawing: S(w("A floor turned onto the grid", "Ein auf das Raster gedrehtes Geschoss"), <><rect className="st-sk st-sk--dash" x={60} y={40} width={120} height={70} transform="rotate(-12 120 75)" /><rect className="st-sk st-sk--heavy" x={60} y={40} width={120} height={70} /></>) },
          { title: w("Build the grid", "Das Raster anlegen"), lines: [w("A grid of 0.625 m modules is laid over it;", "Ein Raster aus Modulen von 0,625 m wird darübergelegt;"), w("every wall is snapped to a grid line.", "jede Wand wird auf eine Rasterlinie gesetzt.")], drawing: S(w("The 0.625 m grid over the floor", "Das Raster von 0,625 m über dem Geschoss"), <><rect className="st-sk st-sk--heavy" x={40} y={30} width={160} height={100} />{Array.from({ length: 15 }, (_, i) => <path key={i} className="st-sk st-sk--thin" d={`M${50 + i * 10} 30V130`} />)}{Array.from({ length: 9 }, (_, i) => <path key={"h" + i} className="st-sk st-sk--thin" d={`M40 ${40 + i * 10}H200`} />)}</>) },
          { title: w("Label the cells", "Die Zellen beschriften"), lines: [w("Each cell gets its room: living room, kitchen,", "Jede Zelle bekommt ihren Raum: Wohnzimmer, Küche,"), w("bath, bedroom, corridor, storeroom, balcony.", "Bad, Schlafzimmer, Flur, Abstellraum, Balkon.")], drawing: S(w("Cells labelled by room", "Zellen nach Raum beschriftet"), <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} grid />), key: true },
          { title: w("Doors and supports", "Türen und Auflager"), lines: [w("Every door at least 2 cells wide;", "Jede Tür mindestens 2 Zellen breit;"), w("support points added on the facade.", "Auflagerpunkte auf der Fassade ergänzt.")], drawing: S(w("Support points on the facade", "Auflagerpunkte auf der Fassade"), <><rect className="st-sk st-sk--heavy" x={40} y={30} width={160} height={100} />{[70, 130, 200].map((x) => <rect key={x} x={x - 4} y={26} width={8} height={8} fill="#00f" />)}<rect x={36} y={86} width={8} height={8} fill="#00f" /></>) },
          { title: w("Cut the apartments", "Die Wohnungen schneiden"), lines: [w("Each apartment of the floor becomes one sample:", "Jede Wohnung des Geschosses wird ein Beispiel:"), w("2,000 cut, 1,987 passed the checks.", "2000 geschnitten, 1987 bestanden die Prüfungen.")], drawing: S(w("A floor cut into apartments", "Ein in Wohnungen geteiltes Geschoss"), <><rect className="st-sk st-sk--heavy" x={30} y={40} width={180} height={80} /><path className="st-sk" d="M90 40V120M150 40V120" /><rect className="st-sk st-sk--key" x={150} y={40} width={60} height={80} /></>) },
        ]} />
        <FactsTable caption={w("The data", "Die Daten")} rows={[
          { label: w("Source", "Quelle"), value: "Swiss Dwellings", note: w("by Archilyse AG; a manually cleaned subset; which release was used is not recorded in the engine", "von Archilyse AG; eine von Hand bereinigte Auswahl; welche Ausgabe genutzt wurde, hält die Engine nicht fest") },
          { label: w("Floors and apartments", "Geschosse und Wohnungen"), value: w("1,987 apartments", "1987 Wohnungen"), note: w("from 499 of the 500 floors; 13 apartments excluded in checks", "aus 499 der 500 Geschosse; 13 Wohnungen bei den Prüfungen ausgeschlossen") },
          { label: w("Split by whole floor", "Aufteilung nach ganzen Geschossen"), value: "1,587 / 200 / 200".replace(/,/g, de ? "" : ","), note: w("train, validation, test: 399, 50 and 50 floors; no floor in two parts", "Training, Validierung, Test: 399, 50 und 50 Geschosse; kein Geschoss in zwei Teilen") },
          { label: w("Grid", "Raster"), value: w("0.625 m", "0,625 m"), note: w("64 × 64 cells = 40 × 40 m; conditioning at 512 × 512, 0.078 m a pixel", "64 × 64 Zellen = 40 × 40 m; Steuerung mit 512 × 512, 0,078 m je Pixel") },
          { label: w("Bedrooms", "Schlafzimmer"), value: w("0 to 4", "0 bis 4"), note: w("0: 9 %, 1: 24 %, 2: 39 %, 3: 24 %, 4: 4 %; so 4 bedrooms is rare in what it learned from", "0: 9 %, 1: 24 %, 2: 39 %, 3: 24 %, 4: 4 %; 4 Schlafzimmer sind in den Lerndaten also selten") },
          { label: w("Rooms present", "Vorhandene Räume"), value: w("living, kitchen, bath", "Wohnzimmer, Küche, Bad"), note: w("in every apartment; corridor 95 %, balcony 34 %, storeroom 16 %, a second bath 38 %", "in jeder Wohnung; Flur 95 %, Balkon 34 %, Abstellraum 16 %, ein zweites Bad 38 %") },
        ]} />
        <FactsTable caption={w("The training", "Das Training")} rows={[
          { label: w("Updates", "Trainingsschritte"), value: w("23,805", "23.805"), note: w("batch 1 × 4; 40 passes over the data, then 7,935 updates balanced by bedroom count", "Stapel 1 × 4; 40 Durchgänge über die Daten, dann 7935 Schritte, ausgeglichen nach Zahl der Schlafzimmer") },
          { label: w("Objective", "Zielfunktion"), value: "flow matching", note: w("the error is measured only on the apartment's cells", "der Fehler wird nur auf den Zellen der Wohnung gemessen") },
          { label: w("Optimiser", "Optimierer"), value: "AdamW", note: w("learning rate 0.0001; BF16 base, FP32 adapters", "Lernrate 0,0001; Grundlage in BF16, Adapter in FP32") },
        ]} />
        <HowText>{w("The project's eCAADe 2026 paper describes the method on an earlier training set, 1,768 apartments chosen from 18,510 cleaned apartments of Swiss Dwellings, and adds reward adapters trained afterwards for functional completeness, circulation and geometry (51 % valid layouts without them, 80 % with them, on one apartment). The model running here is the later Final Model v1, trained on the 1,987 apartments above; its own documents list no reward adapters.",
          "Der Beitrag des Projekts zur eCAADe 2026 beschreibt das Verfahren an einem früheren Trainingssatz, 1768 Wohnungen aus 18.510 bereinigten Wohnungen von Swiss Dwellings, und ergänzt nachträglich trainierte Belohnungsadapter für funktionale Vollständigkeit, Erschließung und Geometrie (51 % gültige Grundrisse ohne sie, 80 % mit ihnen, an einer Wohnung). Das hier laufende Modell ist das spätere Final Model v1, trainiert auf den 1987 Wohnungen oben; seine eigenen Unterlagen nennen keine Belohnungsadapter.")}</HowText>
      </>,
    },
    {
      title: w("What it paints", "Was es malt"), short: w("Room types and sizes", "Raumarten und Größen"),
      body: <>
        <FactsTable caption={w("Room labels it can paint", "Raumzuordnungen, die es malen kann")} rows={[
          { label: w("Living room", "Wohnzimmer"), value: "1", note: w("in every training apartment", "in jeder Trainingswohnung") },
          { label: w("Kitchen", "Küche"), value: "1" },
          { label: w("Bathroom", "Bad"), value: w("1 to 3", "1 bis 3"), note: w("ranked by size; a 4th is reserved, never seen", "nach Größe geordnet; ein viertes ist vorgesehen, kam aber nie vor") },
          { label: w("Bedroom", "Schlafzimmer"), value: w("0 to 4", "0 bis 4"), note: w("ranked by size; the largest becomes the Bedroom, the others Children's rooms", "nach Größe geordnet; das größte wird das Schlafzimmer, die anderen Kinderzimmer") },
          { label: w("Corridor", "Flur"), value: w("the hall", "der Flur") },
          { label: w("Storeroom, balcony", "Abstellraum, Balkon"), value: w("zones", "Zonen"), note: w("a balcony inside the outline becomes a loggia", "ein Balkon innerhalb des Umrisses wird eine Loggia") },
        ]} />
        <HowList items={[
          w("Size: anything that fits in 40 × 40 m (64 × 64 cells); the training apartments ran from 21 to 275 m².", "Größe: alles, was in 40 × 40 m passt (64 × 64 Zellen); die Trainingswohnungen hatten 21 bis 275 m²."),
          w("Shape: right angles on the 0.625 m grid only; no curves, no diagonals.", "Form: nur rechte Winkel auf dem Raster von 0,625 m; keine Kurven, keine Diagonalen."),
          w("No walls, doors, windows or furniture: only a label per cell. Those come from the processing.", "Keine Wände, Türen, Fenster oder Möbel: nur eine Raumzuordnung je Zelle. Diese kommen aus der Nachbearbeitung."),
        ]} />
        <HowFigureRow items={[
          { figure: <HowFigure label={w(`Design ${D5.n} as painted`, `Entwurf ${D5.n} wie gemalt`)}><Rooms rooms={D5.raw as unknown as Room[]} s={16} x0={20} y0={30} grid /></HowFigure>, caption: w(`Design ${D5.n} as painted: hall, living room, kitchen, bath, three bedrooms.`, `Entwurf ${D5.n} wie gemalt: Flur, Wohnzimmer, Küche, Bad, drei Schlafzimmer.`) },
          { figure: <HowFigure label={w(`Design ${D5.n} processed`, `Entwurf ${D5.n} nachbearbeitet`)}><Rooms rooms={D5.proc as unknown as Room[]} s={16} x0={20} y0={30} walls doors={D5.doors as unknown as { at: Pt; entrance: boolean }[]} /></HowFigure>, caption: w(`The same after processing: rooms repaired and typed, doors added (dots; the entrance in clay).`, `Derselbe nach der Nachbearbeitung: Räume repariert und benannt, Türen ergänzt (Punkte; der Eingang in Ton).`) },
        ]} />
      </>,
    },
    {
      title: w("From labels to a plan", "Von Raumzuordnungen zum Grundriss"), short: w("Processing", "Nachbearbeitung"),
      note: w("the studio's code", "der Code des Design Studio"),
      body: <>
        <HowText>{w("The processing is not learned: it is the studio's own code (stc.floorplan), the same that judges the apartments of the Design Studio. It tries three ways for every painting (no repair, a strict repair and a bold repair) and keeps the best.",
          "Die Nachbearbeitung ist nicht gelernt: Es ist der eigene Code des Design Studio (stc.floorplan), derselbe, der die Wohnungen im Design Studio bewertet. Er versucht für jedes Bild drei Wege (keine Reparatur, eine strenge und eine kühne Reparatur) und behält den besten.")}</HowText>
        <StepSequence title={w("Processing one painting", "Ein gemaltes Bild nachbearbeiten")} columns={4} steps={[
          { title: w("Read the cells", "Die Zellen lesen"), lines: [w("The labels are read on the outline's own cells;", "Die Raumzuordnungen werden auf den Zellen des Umrisses gelesen;"), w("a balcony outside the outline is dropped.", "ein Balkon außerhalb des Umrisses fällt weg.")], drawing: S(w("The painted labels", "Die gemalten Raumzuordnungen"), <RawSketch w={w} />) },
          { title: w("Find the rooms", "Die Räume finden"), lines: [w("Each connected piece of one label is a room.", "Jedes zusammenhängende Stück einer Raumzuordnung ist ein Raum."), w("Pieces under 4 cells join the neighbour.", "Stücke unter 4 Zellen gehen an den Nachbarn.")], drawing: S(w("Rooms as connected pieces", "Räume als zusammenhängende Stücke"), <Rooms rooms={D5.raw as unknown as Room[]} s={K} x0={X0} y0={Y0} walls />) },
          { title: w("Tidy", "Ordnen"), lines: [w("Thin balcony strips go to the room behind;", "Schmale Balkonstreifen gehen an den Raum dahinter;"), w("extra rooms merge, a missing bath is carved.", "überzählige Räume werden zusammengelegt, ein fehlendes Bad wird herausgeschnitten.")], drawing: S(w("Tidy: merge and carve", "Ordnen: zusammenlegen und herausschneiden"), <><Box x={30} y={40} w={80} h={70} t={w("extra room", "Raum zu viel")} /><SketchArrow points={[[112, 75], [140, 75]]} /><Box x={142} y={40} w={70} h={70} t={w("merged", "vereint")} key_ /></>) },
          { title: w("Repair", "Reparieren"), lines: [w("Cells move between rooms, up to 40 moves:", "Zellen wandern zwischen Räumen, bis zu 40 Schritte:"), w("thin spurs, walls shifted, narrow rooms grown.", "schmale Ausläufer, verschobene Wände, vergrößerte schmale Räume.")], drawing: S(w("A wall moved by one cell", "Eine um eine Zelle verschobene Wand"), <><rect className="st-sk" x={40} y={40} width={160} height={80} /><path className="st-sk st-sk--dash" d="M110 40V120" /><path className="st-sk st-sk--key" d="M125 40V120" /><SketchArrow points={[[110, 132], [125, 132]]} label={w("one cell", "eine Zelle")} at={[130, 136]} /></>), key: true },
          { title: w("Name the rooms", "Die Räume benennen"), lines: [w("Largest bedroom Bedroom, the others Children;", "Das größte Schlafzimmer wird Schlafzimmer, die anderen Kinderzimmer;"), w("a kitchen open to the living room is open.", "eine zum Wohnzimmer offene Küche ist offen.")], drawing: S(w("Typed rooms", "Benannte Räume"), <Rooms rooms={D5.proc as unknown as Room[]} s={K} x0={X0} y0={Y0} />) },
          { title: w("Entrance and doors", "Eingang und Türen"), lines: [w("The entrance must open into the hall or living room;", "Der Eingang muss in den Flur oder das Wohnzimmer führen;"), w("doors are inferred from a hall outwards.", "die Türen werden vom Flur nach außen abgeleitet.")], drawing: S(w("Doors added", "Türen ergänzt"), <PlanSketch w={w} />) },
          { title: w("Judge and pick", "Bewerten und wählen"), lines: [w("Each way is checked against the plan rules;", "Jeder Weg wird gegen die Grundrissregeln geprüft;"), w("the best of the three is kept, then ranked.", "der beste der drei bleibt und wird dann eingereiht.")], drawing: S(w("Three ways, one kept", "Drei Wege, einer bleibt"), <><Box x={20} y={50} w={60} h={50} t={w("none", "keine")} /><Box x={90} y={50} w={60} h={50} t={w("strict", "streng")} key_ /><Box x={160} y={50} w={60} h={50} t={w("bold", "kühn")} /></>) },
          { title: w("Furnish and measure", "Möblieren und messen"), lines: [w("The Furnisher places furniture in every room;", "Der Furnisher stellt Möbel in jeden Raum;"), w("fit, daylight and efficiency are measured.", "Möblierbarkeit, Belichtung und Flächeneffizienz werden gemessen.")], drawing: S(w("The furnished plan", "Der möblierte Grundriss"), <PlanSketch w={w} />) },
        ]} />
        <FactsTable caption={w("What the repair may do", "Was die Reparatur darf")} rows={[
          { label: w("Keeps", "Behält"), value: w("outline, entrance, count", "Umriss, Eingang, Anzahl"), note: w("every room stays one piece of at least 4 cells", "jeder Raum bleibt ein Stück aus mindestens 4 Zellen") },
          { label: w("Moves", "Verschiebt"), value: w("spurs, walls, grow", "Ausläufer, Wände, Größen"), note: w("walls by 1 to 4 cells, towards the minimum width and area of the plan rules", "Wände um 1 bis 4 Zellen, hin zur Mindestbreite und Mindestfläche der Grundrissregeln") },
          { label: w("Access", "Erschließung"), value: w("extend the hall", "den Flur verlängern"), note: w("a room reached only through another gets a 2-cell-wide hall", "ein Raum, der nur durch einen anderen erreichbar ist, bekommt einen Flur von 2 Zellen Breite") },
          { label: w("Swaps", "Tauscht"), value: w("room kinds", "Raumarten"), note: w("also living room and bedroom: when a room lacks a window, or the living room is smaller than a bedroom", "auch Wohnzimmer und Schlafzimmer: wenn einem Raum ein Fenster fehlt oder das Wohnzimmer kleiner als ein Schlafzimmer ist") },
        ]} />
      </>,
    },
    {
      title: w("Valid, and in which order", "Gültig, und in welcher Reihenfolge"), short: w("Valid and ranked", "Gültig und gereiht"),
      body: <>
        <HowText>{w("A design counts as valid when it has the right number of rooms, nothing else: as painted (Raw) by the model's own count of bedrooms, after processing (Processed) as the studio's code reads it. The plan rules (room sizes, widths, windows, access, the hall) do not decide validity; they order the valid designs, best first: all rules met before any broken, then by how much the broken rules weigh.",
          "Ein Entwurf gilt als gültig, wenn er die richtige Zahl von Zimmern hat, sonst nichts: wie gemalt (Roh) nach der eigenen Zählung der Schlafzimmer durch das Modell, nach der Nachbearbeitung (Nachbearbeitet) so, wie der Code des Design Studio ihn liest. Die Grundrissregeln (Raumgrößen, Breiten, Fenster, Erschließung, der Flur) entscheiden nicht über die Gültigkeit; sie ordnen die gültigen Entwürfe, den besten zuerst: alle Regeln erfüllt vor jeder verletzten, dann nach dem Gewicht der verletzten Regeln.")}</HowText>
        <FactsTable caption={w("The example run, 8 designs of 4 rooms: valid as painted / processed", "Der Beispieldurchlauf, 8 Entwürfe mit 4 Zimmern: gültig wie gemalt / nachbearbeitet")} rows={RUN.map((r) => ({ label: w(`Design ${r.n}`, `Entwurf ${r.n}`), value: de ? `${r.raw ? "gültig" : "nein"} / ${r.proc ? "gültig" : "nein"}` : `${r.raw ? "valid" : "no"} / ${r.proc ? "valid" : "no"}`, note: r.rawWhy ? w(`painted with ${r.rawWhy}`, `gemalt mit ${whyDe(r.rawWhy)}`) : w("painted with 3 of 3 bedrooms", "gemalt mit 3 von 3 Schlafzimmern") }))} />
        <HowText>{de
          ? <>Der häufigste Fehler sind zu wenige Schlafzimmer. Die Nachbearbeitung kann die Anzahl ändern: Entwurf {D2.n} wurde mit 2 von 3 Schlafzimmern gemalt, und der Code des Design Studio las daraus 3 Schlafzimmer (wie genau, hält der Durchlauf nicht fest).</>
          : <>The commonest failure is too few bedrooms. Processing can change the count: design {D2.n} was painted with 2 of 3 bedrooms, and the studio's code read 3 bedrooms from it (how exactly, the run does not record).</>}</HowText>
      </>,
    },
    {
      title: w("Limits", "Grenzen"), short: w("Limits", "Grenzen"),
      body: <>
        <CannotDo items={[
          { title: w("More than 4 bedrooms", "Mehr als 4 Schlafzimmer"), text: w("The count is 0 to 4; 4 bedrooms made up 4 % of the training apartments, so it is painted least reliably.", "Die Anzahl reicht von 0 bis 4; 4 Schlafzimmer hatten nur 4 % der Trainingswohnungen, daher wird diese Zahl am wenigsten verlässlich gemalt.") },
          { title: w("Support points", "Auflagerpunkte"), text: w("The training floors marked where inner walls may meet the facade (blue), always 5 to 6.25 m apart. Points are optional here: without them the model places walls freely; with them it reads them as it learned, but it is not bound to put a wall at each one.", "Die Trainingsgrundrisse markierten, wo Innenwände auf die Fassade treffen dürfen (blau), immer 5 bis 6,25 m voneinander. Hier sind die Punkte optional: Ohne sie setzt das Modell Wände frei; mit ihnen liest es sie so, wie es gelernt hat, ist aber nicht verpflichtet, an jedem eine Wand anzuschließen.") },
          { title: w("Walls, doors, windows", "Wände, Türen, Fenster"), text: w("The model paints labels only. Walls, doors and windows come from the studio's processing, not from the model.", "Das Modell malt nur Raumzuordnungen. Wände, Türen und Fenster kommen aus der Nachbearbeitung des Design Studio, nicht vom Modell.") },
          { title: w("Free geometry", "Freie Geometrie"), text: w("Right angles on the 0.625 m grid only, inside 40 × 40 m; one apartment at a time, never a whole floor.", "Nur rechte Winkel auf dem Raster von 0,625 m, innerhalb von 40 × 40 m; eine Wohnung nach der anderen, nie ein ganzes Geschoss.") },
          { title: w("Building rules", "Bauvorschriften"), text: w("It learned from examples and knows no rules. The plan rules are checked afterwards; an architect checks the final plan.", "Es hat aus Beispielen gelernt und kennt keine Regeln. Die Grundrissregeln werden danach geprüft; den endgültigen Grundriss prüft ein Architekt oder eine Architektin.") },
          { title: w("Every count", "Jede Anzahl"), text: w("It often paints one bedroom too few: in the example run, 7 of 8 paintings had fewer than the 3 asked for.", "Es malt oft ein Schlafzimmer zu wenig: im Beispieldurchlauf hatten 7 von 8 Bildern weniger als die verlangten 3.") },
        ]} />
        <HowText>{w("Hardware: the model needs about 25 GB on the graphics card and about a minute to load once; it then stays loaded.", "Hardware: Das Modell braucht etwa 25 GB auf der Grafikkarte und einmalig etwa eine Minute zum Laden; danach bleibt es geladen.")}</HowText>
      </>,
    },
  ],
  sources: [ECAADE, de ? { ...CAADRIA, address: "noch keine DOI" } : CAADRIA, ...LAYOUT_REFERENCES, ...LAYOUT_LINKS],
  };
}

export const LAYOUT_HOW: HowPage = makeHow(false);
export const LAYOUT_HOW_DE: HowPage = makeHow(true);
void HowSub;
