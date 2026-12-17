// The Structure Check's "How it works", the detailed page: inputs and outputs
// drawn, algorithms step by step. Sources: the engine repo at its pin (README, model.py,
// inference.py), the weights file, the bridge's code (stbridge encode, evaluate, thin) and this app's server (check.py),
// measurements of the running service, and the project's own documentation of the training
// (the simulation setup, the data set's size, the accuracy). What is inferred says so. MODEL_CARD.md has the same facts.
// People are named on About only. Every drawing is a real answer of the model (howDraw.tsx, howData.ts).
// One document per language (APP_RULES 31): howPage("en") and howPage("de"), each text written whole in both, side by
// side; German after ui/GLOSSARY.md.
import { CannotDo, FactsTable, HowFacts, HowFigure, HowList, HowSplit, HowSub, HowText, IoFigure, StepSequence, num, pct, useLang, utilColour } from "@spatialtimber/ui";
import type { HowPage, Lang } from "@spatialtimber/ui";
import { FIG_M_PER_PX, FIG_OUTLINE, FIG_TOP, FIG_WALLS } from "./howFigure";
import { HOW_DATA } from "./howData";
import {
  CandidatesSketch, DispSketch, EstimateSketch, FieldSketch, GridSketch, HelperSketch, InputAtlas, NetSketch, OutputAtlas, PickSketch,
  PixelSketch, PlanSketch, RoundsSketch, ScaleSketch, SoftplusSketch, StackSketch, SumSketch, SummarySketch, UNetSketch, UtilSketch,
} from "./howDraw";
import { HOW_SOURCES } from "./links";

const [ox, oy, ow, oh] = FIG_OUTLINE;
const E = HOW_DATA.empty.measures, F = HOW_DATA.final.measures;

function ReadingFigure() {
  const L = useLang(), s = (en: string, de: string) => (L === "de" ? de : en), u = num(FIG_TOP.u, 2, L);
  return (
    <HowFigure metresPerPx={FIG_M_PER_PX} legend={{ lo: s("0 idle", "0 ungenutzt"), hi: s("1.0 limit", "1,0 Grenze") }}
      label={s(`Floor 1 of a three-storey building, 40 by 13.75 metres, each wall coloured by its utilisation as the model predicts it; the most loaded piece, by a support on the facade, is at ${u}`,
        `Geschoss 1 eines dreigeschossigen Gebäudes, 40 mal 13,75 Meter, jede Wand gefärbt nach ihrer Ausnutzung, wie das Modell sie vorhersagt; das am stärksten belastete Stück, an einem Auflager der Fassade, liegt bei ${u}`)}>
      <rect x={ox} y={oy} width={ow} height={oh} fill="none" stroke="var(--st-line)" strokeWidth={1} />
      {FIG_WALLS.map(([x1, y1, x2, y2, v], i) => <path key={i} d={`M${x1} ${y1}L${x2} ${y2}`} stroke={utilColour(v)} strokeWidth={4} strokeLinecap="square" />)}
      <path d={`M${FIG_TOP.x} ${FIG_TOP.y + 3}V${FIG_TOP.y + 14}`} stroke="var(--st-ink-2)" />
      <rect x={FIG_TOP.x - 20} y={FIG_TOP.y + 14} width={40} height={20} fill="var(--st-paper)" stroke="var(--st-clay)" />
      <text x={FIG_TOP.x} y={FIG_TOP.y + 28.5} textAnchor="middle" style={{ font: "600 12px var(--st-sans)", fill: "var(--st-ink)" }}>{u}</text>
      <text x={ox} y={oy - 10} style={{ font: "500 11px var(--st-sans)", fill: "var(--st-ink-2)" }}>{s("Floor 1 of 3", "Geschoss 1 von 3")}</text>
    </HowFigure>
  );
}

function howPage(L: Lang): HowPage {
  const s = (en: string, de: string) => (L === "de" ? de : en);
  const n = (v: number, d = 0) => num(v, d, L), p = (v: number) => pct(v, 0, L);
  const ms = (sec: number) => `${n(Math.max(1, Math.round(sec * 1000)))} ms`;
  return {
    headline: s("A learned estimate of how hard every wall works", "Eine gelernte Abschätzung, wie stark jede Wand arbeitet"),
    kind: "Learned model",   // an id: ui says it in the language shown
    lead: s("Draw the walls of a timber building of up to five storeys, and a neural network estimates at once how hard every wall and slab works, its utilisation, where 1.0 is the limit, and how far the slabs move. It learned this from 184,550 synthetic buildings calculated with the finite element method. Below: what goes in and out, every step, the network, its data and its limits.",
      "Zeichnen Sie die Wände eines Holzgebäudes mit bis zu fünf Geschossen, und ein neuronales Netz schätzt sofort ab, wie stark jede Wand und jede Decke arbeitet, ihre Ausnutzung, bei der 1,0 die Grenze ist, und wie weit sich die Decken verformen. Gelernt hat es das an 184.550 synthetischen Gebäuden, berechnet mit der Finite-Elemente-Methode. Unten: was hineingeht und herauskommt, jeder Schritt, das Netz, seine Daten und seine Grenzen."),
    sections: [
      {
        title: s("What goes in, what comes out", "Was hineingeht, was herauskommt"), short: s("Inputs and outputs", "Ein- und Ausgaben"),
        body: (
          <>
            <IoFigure
              inputs={[
                { title: s("The building on a grid", "Das Gebäude auf einem Raster"), caption: s("Up to five storeys of walls and slabs on 0.625 m cells, centred in a fixed grid of 32 by 96.", "Bis zu fünf Geschosse aus Wänden und Decken auf Zellen von 0,625 m, mittig in einem festen Raster von 32 mal 96."), drawing: <GridSketch />,
                  facts: [{ label: s("Grid", "Raster"), value: s("32 × 96 nodes", "32 × 96 Knoten") }, { label: s("Cell", "Zelle"), value: s("0.625 m", "0,625 m") }, { label: s("Largest footprint", "Größte Grundfläche"), value: s("19.375 × 59.375 m", "19,375 × 59,375 m") }, { label: s("Storeys", "Geschosse"), value: s("1 to 5", "1 bis 5") }] },
                { title: s("17 layers of 0 and 1", "17 Ebenen aus 0 und 1"), caption: s("Per storey its slab, its walls along X and along Y; the roof's slab; the supports.", "Je Geschoss seine Decke, seine Wände in X und in Y; die Dachdecke; die Auflager."), drawing: <StackSketch />,
                  facts: [{ label: s("Layers", "Ebenen"), value: s("17, plus 3 added", "17, dazu 3 ergänzte") }, { label: s("A pixel", "Ein Pixel"), value: s("0 or 1", "0 oder 1") }, { label: s("Not inputs", "Keine Eingaben"), value: s("thickness, material, loads", "Dicke, Material, Lasten") }] },
              ]}
              engine={{ kind: s("Learned model", "Trainiertes Modell"), title: "U-Net", detail: s("ResNet encoder, CBAM attention", "ResNet-Encoder, CBAM-Attention"), facts: [{ label: s("Parameters", "Parameter"), value: s("13.9 M", "13,9 Mio.") }, { label: s("In", "Ein"), value: "20 × 32 × 96" }, { label: s("Out", "Aus"), value: "22 × 32 × 96" }, { label: s("One pass here", "Ein Durchlauf hier"), value: s("about 5 ms", "etwa 5 ms") }] }}
              outputs={[
                { title: s("Utilisation", "Ausnutzung"), caption: s("For every slab cell and wall pixel: the share of its capacity in use. 1.0 is the limit.", "Für jede Deckenzelle und jedes Wandpixel: der genutzte Anteil seiner Tragfähigkeit. 1,0 ist die Grenze."), drawing: <UtilSketch />,
                  facts: [{ label: s("Layers", "Ebenen"), value: s("16, one per input layer", "16, eine je Eingabeebene") }, { label: s("Above 1.0", "Über 1,0"), value: s("overloaded", "überlastet") }] },
                { title: s("Slab displacement", "Verformung der Decken"), caption: s("How far each slab cell moves, one layer per slab level. Shown only relative: its unit is not settled.", "Wie weit sich jede Deckenzelle verschiebt, eine Ebene je Deckenlage. Nur relativ gezeigt: Ihre Einheit ist nicht geklärt."), drawing: <DispSketch />,
                  facts: [{ label: s("Layers", "Ebenen"), value: s("6, one per slab level", "6, eine je Deckenlage") }, { label: s("Unit", "Einheit"), value: s("not settled, see below", "nicht geklärt, siehe unten") }] },
              ]}
            />
            <HowSub>{s("Every input layer of the example", "Jede Eingabeebene des Beispiels")}</HowSub>
            <HowText>{s("The example on this page is the start building of Structure Check, 40 by 13.75 m on three floors, after the model's four best walls. Below is everything the network reads for it. Each storey fills three layers; the slab over the top storey, the roof, goes into the slab layer of the next level (here 9), so layers 10 to 15 stay zero. The engine adds three layers of its own: the position along and across the grid, from 0 to 1, and the nearness to the closest support, e to the power of minus 0.2 times the distance in pixels.",
              "Das Beispiel auf dieser Seite ist das Startgebäude von Structure Check, 40 mal 13,75 m auf drei Geschossen, nach den vier besten Wänden des Modells. Unten steht alles, was das Netz dafür liest. Jedes Geschoss füllt drei Ebenen; die Decke über dem obersten Geschoss, das Dach, geht in die Deckenebene der nächsten Lage (hier 9), daher bleiben die Ebenen 10 bis 15 null. Die Engine ergänzt drei eigene Ebenen: die Lage längs und quer im Raster, von 0 bis 1, und die Nähe zum nächsten Auflager, e hoch minus 0,2 mal der Abstand in Pixeln.")}</HowText>
            <InputAtlas />
            <HowSub>{s("What one pixel means", "Was ein Pixel bedeutet")}</HowSub>
            <HowSplit figure={<PixelSketch />}>
              <HowList items={L === "de" ? [
                "Ein Deckenpixel ist eine Zelle, 0,625 mal 0,625 m; es ist 1, wo der Mittelpunkt der Zelle im Umriss liegt.",
                "Ein Wandpixel ist eine Seite einer Zelle, von ihrem Knoten zum nächsten: Eine 5 m lange Wand in X setzt 8 Pixel in einer Reihe der X-Wand-Ebene ihres Geschosses.",
                "Ein Auflager ist ein Knoten des Umrisses, auf dem das Gebäude ruht.",
                "Lasten sind keine Eingabe: Jedes Trainingsgebäude trug denselben einen vertikalen Lastfall, 1,35 mal Eigenlast plus 1,5 mal Nutzlast.",
                "Dicke und Material auch nicht: Wände und Decken waren in jedem Trainingsgebäude 150 mm Brettsperrholz.",
              ] : [
                "A slab pixel is one cell, 0.625 by 0.625 m; it is 1 where the cell's centre lies inside the outline.",
                "A wall pixel is one side of a cell, from its node to the next: a 5 m wall along X sets 8 pixels in a row of its storey's X-wall layer.",
                "A support is one node of the outline, where the building rests.",
                "Loads are no input: every training building carried the same single vertical load case, 1.35 times the dead load plus 1.5 times the live load.",
                "Nor are thickness and material: walls and slabs were 150 mm cross-laminated timber in every training building.",
              ]} />
            </HowSplit>
            <HowSub>{s("Every output layer of the example", "Jede Ausgabeebene des Beispiels")}</HowSub>
            <HowText>{s("The network writes 22 layers on the same grid. Layers 0 to 15 are utilisation, pixel for pixel over the input layer of the same number; layers 16 to 21 are the displacement of the slab of each level. The raw numbers are multiplied by 85 for utilisation and by 10 for displacement, constants taken from the training data, and set to zero wherever the input has no material.",
              "Das Netz schreibt 22 Ebenen auf demselben Raster. Die Ebenen 0 bis 15 sind die Ausnutzung, Pixel für Pixel über der Eingabeebene mit derselben Nummer; die Ebenen 16 bis 21 sind die Verformung der Decke jeder Lage. Die Rohwerte werden für die Ausnutzung mit 85 und für die Verformung mit 10 multipliziert, Konstanten aus den Trainingsdaten, und überall dort auf null gesetzt, wo die Eingabe kein Material hat.")}</HowText>
            <OutputAtlas />
            <HowSub>{s("Displacement: which unit?", "Verformung: welche Einheit?")}</HowSub>
            <HowText>{s(`The model's documentation gives millimetres. The numbers do not fit that: on this building with no inner walls, its slabs spanning 13.75 m, the largest value is ${n(E.max_disp_mm, 2)}; with the four walls ${n(F.max_disp_mm, 2)}. Read as millimetres, the slabs would be far stiffer than 150 mm of timber can be. The project's own check found the values 100 to 1,000 times smaller than a simple beam estimate, and the factor is not constant, so no change of unit explains it. The question is open with the model's author.`,
              `Die Dokumentation des Modells nennt Millimeter. Dazu passen die Zahlen nicht: Bei diesem Gebäude ohne Innenwände, dessen Decken 13,75 m spannen, ist der größte Wert ${n(E.max_disp_mm, 2)}; mit den vier Wänden ${n(F.max_disp_mm, 2)}. Als Millimeter gelesen wären die Decken weit steifer, als 150 mm Holz sein können. Die eigene Prüfung des Projekts fand die Werte 100- bis 1.000-mal kleiner als eine einfache Balkenabschätzung, und der Faktor ist nicht konstant, also erklärt kein Wechsel der Einheit den Unterschied. Die Frage ist beim Autor des Modells offen.`)}</HowText>
            <HowText>{s("Our inference: the unit cannot be settled from the model, its code or its weights. Structure Check therefore shows deflection only relative: the largest value against the same building with no inner walls, which is 100 %, never with a unit. That keeps comparisons between options, as far as the model ranks stiffness correctly; it gives no absolute value.",
              "Unser Schluss: Aus dem Modell, seinem Code oder seinen Gewichten lässt sich die Einheit nicht klären. Structure Check zeigt die Durchbiegung deshalb nur relativ: den größten Wert gegenüber demselben Gebäude ohne Innenwände, das 100 % ist, nie mit einer Einheit. Vergleiche zwischen Varianten bleiben so möglich, soweit das Modell die Steifigkeit richtig ordnet; einen absoluten Wert gibt es nicht.")}</HowText>
          </>
        ),
      },
      {
        title: s("From a plan to the picture", "Vom Grundriss zum Bild"), short: s("Plan to picture", "Grundriss zum Bild"),
        body: (
          <>
            <StepSequence columns={4} title={s("Every time you draw a wall", "Jedes Mal, wenn Sie eine Wand zeichnen")} steps={[
              { title: s("Your plan", "Ihr Grundriss"), lines: [s("The outline, its supports, the cores and your walls.", "Der Umriss, seine Auflager, die Kerne und Ihre Wände."), s("Floor by floor, every point on the 0.625 m grid.", "Geschoss für Geschoss, jeder Punkt auf dem Raster von 0,625 m.")], drawing: <PlanSketch /> },
              { title: s("Onto the grid", "Auf das Raster"), lines: [s("The long side along the 96 columns, the building centred.", "Die lange Seite entlang der 96 Spalten, das Gebäude mittig."), s("Larger than 19.375 × 59.375 m does not fit: the check stops.", "Größer als 19,375 × 59,375 m passt nicht: Die Prüfung hält an.")], drawing: <GridSketch /> },
              { title: s("Seventeen layers", "Siebzehn Ebenen"), lines: [s("Per floor slab, X walls, Y walls; the roof; the supports.", "Je Geschoss Decke, X-Wände, Y-Wände; das Dach; die Auflager."), s("Core walls, and the facade when on, are walls on every floor.", "Kernwände und, wenn eingeschaltet, die Außenwände sind Wände auf jedem Geschoss.")], drawing: <StackSketch /> },
              { title: s("Three helper layers", "Drei Hilfsebenen"), lines: [s("Position along, position across, nearness to a support.", "Lage längs, Lage quer, Nähe zu einem Auflager."), s("The engine adds them: they tell the network where it is.", "Die Engine ergänzt sie: Sie sagen dem Netz, wo es ist.")], drawing: <HelperSketch /> },
              { title: s("One pass", "Ein Durchlauf"), lines: [s("20 layers in, 22 out, in one pass through the U-Net.", "20 Ebenen hinein, 22 heraus, in einem Durchlauf durch das U-Net."), s("About 5 ms on this machine's graphics card.", "Etwa 5 ms auf der Grafikkarte dieses Rechners.")], drawing: <NetSketch />, key: true },
              { title: s("Units and mask", "Einheiten und Maske"), lines: [s("Utilisation times 85, displacement times 10.", "Ausnutzung mal 85, Verformung mal 10."), s("Zero wherever the input has no material.", "Null überall dort, wo die Eingabe kein Material hat.")], drawing: <ScaleSketch /> },
              { title: s("Back onto the plan", "Zurück auf den Grundriss"), lines: [s("Each 0.625 m wall piece and slab cell takes its value.", "Jedes Wandstück von 0,625 m und jede Deckenzelle erhält ihren Wert."), s("Coloured from oat, idle, to clay at the limit.", "Gefärbt von Hell, ungenutzt, bis Tonrot an der Grenze.")], drawing: <PlanSketch coloured /> },
              { title: s("The summary", "Die Zusammenfassung"), lines: [s("Typical high load: 99 of 100 loaded pixels lie below it.", "Typische Spitzenausnutzung: 99 von 100 belasteten Pixeln liegen darunter."), s("Cells touching a support are left out: peaks there are unreliable.", "Zellen an einem Auflager bleiben außen vor: Spitzen dort sind unzuverlässig.")], drawing: <SummarySketch /> },
            ]} />
            <HowText>{s("The whole answer, the drawing data included, reaches the page in about 90 ms on this machine. Nothing is calculated in the finite element sense: the network has learned what such a calculation returns.",
              "Die ganze Antwort, samt den Daten für die Zeichnung, erreicht die Seite auf diesem Rechner in etwa 90 ms. Nichts wird im Sinne der Finiten Elemente berechnet: Das Netz hat gelernt, was eine solche Berechnung liefert.")}</HowText>
          </>
        ),
      },
      {
        title: s("Inside the network", "Im Inneren des Netzes"), short: s("The network", "Das Netz"),
        body: (
          <>
            <UNetSketch />
            <HowText>{s("A U-Net reads the grid at three resolutions. Going down, residual blocks in the manner of ResNet widen the layers from 64 to 512 while the grid halves twice, to 8 by 24 pixels of 2.5 m: there one pixel sees whole bays and walls far apart. Going up, each step doubles the grid again and joins the fine layers handed across from the way down, the skip connections, so the answer keeps its 0.625 m detail. Attention (CBAM) in the bridge and in every up step weighs first which layers matter, then where in the plan.",
              "Ein U-Net liest das Raster in drei Auflösungen. Abwärts verbreitern Residualblöcke nach Art von ResNet die Ebenen von 64 auf 512, während sich das Raster zweimal halbiert, auf 8 mal 24 Pixel von 2,5 m: Dort sieht ein Pixel ganze Felder und weit auseinanderliegende Wände. Aufwärts verdoppelt jeder Schritt das Raster wieder und verbindet es mit den feinen Ebenen, die vom Weg nach unten herübergereicht werden, den Skip-Verbindungen, sodass die Antwort ihr Detail von 0,625 m behält. Attention (CBAM) in der Brücke und in jedem Aufwärtsschritt gewichtet zuerst, welche Ebenen zählen, dann, wo im Grundriss.")}</HowText>
            <FactsTable caption={s("The network, as its code builds it", "Das Netz, wie sein Code es aufbaut")} rows={[
              { label: s("Start", "Anfang"), value: s("7 × 7 convolution", "7 × 7 Faltung"), note: s("20 layers to 64, on the full 32 × 96 grid", "20 Ebenen auf 64, auf dem vollen Raster von 32 × 96") },
              { label: s("Going down", "Abwärts"), value: s("4 stages of 2 residual blocks", "4 × 2 Residualblöcke"), note: s("64, 128, 256, 512 layers; the grid to 16 × 48, then 8 × 24", "64, 128, 256, 512 Ebenen; das Raster auf 16 × 48, dann 8 × 24") },
              { label: s("Bridge", "Brücke"), value: s("3 × 3 convolution, attention", "3 × 3 Faltung, Attention"), note: s("the two deepest stages joined, to 256 layers", "die zwei tiefsten Stufen verbunden, auf 256 Ebenen") },
              { label: s("Going up", "Aufwärts"), value: s("3 steps", "3 Schritte"), note: s("each: upsample, join the skip, attention, two 3 × 3 convolutions; 128, 64, 64 layers; the middle step stays at 16 × 48, matched to its skip", "jeder: hochskalieren, Skip anfügen, Attention, zwei 3 × 3 Faltungen; 128, 64, 64 Ebenen; der mittlere Schritt bleibt bei 16 × 48, passend zu seinem Skip") },
              { label: s("Head", "Kopf"), value: s("3 × 3, then 1 × 1 convolution", "3 × 3, dann 1 × 1 Faltung"), note: s("to 22 layers", "auf 22 Ebenen") },
              { label: s("Mask", "Maske"), value: s("times the input", "mal die Eingabe"), note: s("utilisation only where material is, displacement only on slabs", "Ausnutzung nur, wo Material ist, Verformung nur auf Decken") },
              { label: s("Parameters", "Parameter"), value: n(13922282), note: s("counted in the weights in use", "gezählt in den verwendeten Gewichten") },
            ]} />
          </>
        ),
      },
      {
        title: s("What it learned from", "Woraus es gelernt hat"), short: s("Data and training", "Daten und Training"),
        body: (
          <>
            <HowFacts facts={[
              { value: n(184550), label: s("synthetic layouts to learn from", "synthetische Grundrisse zum Lernen") },
              { value: n(21000), label: s("more, kept apart for testing", "weitere, zum Testen zurückgehalten") },
              { value: `R² ${n(0.749, 3)}`, label: s("agreement with the simulations, all output layers", "Übereinstimmung mit den Simulationen, alle Ausgabeebenen") },
              { value: s("13.9 M", "13,9 Mio."), label: s("parameters set in training", "im Training eingestellte Parameter") },
            ]} />
            <HowText>{s("Each layout was calculated with the finite element method, then the network learned to return the same fields: it sees examples, never formulas. Where a fact is not in the project's files, the tables say so.",
              "Jeder Grundriss wurde mit der Finite-Elemente-Methode berechnet, dann lernte das Netz, dieselben Felder zu liefern: Es sieht Beispiele, nie Formeln. Wo eine Angabe nicht in den Unterlagen des Projekts steht, sagen es die Tabellen.")}</HowText>
            <FactsTable caption={s("The simulations", "Die Simulationen")} rows={[
              { label: s("Method", "Verfahren"), value: s("finite elements", "Finite Elemente"), note: s("linear elastic, Karamba3D in Grasshopper; its version is not documented", "linear-elastisch, Karamba3D in Grasshopper; die Version ist nicht dokumentiert") },
              { label: s("Walls and slabs", "Wände und Decken"), value: s("CLT, 150 mm", "BSP, 150 mm"), note: s("cross-laminated timber, 5 layers, as shells with an equivalent stiffness after Eurocode 5; the stiffness values are not documented", "Brettsperrholz, 5 Lagen, als Schalen mit einer Ersatzsteifigkeit nach Eurocode 5; die Steifigkeitswerte sind nicht dokumentiert") },
              { label: s("Load", "Last"), value: s("one vertical case", "ein vertikaler Lastfall"), note: s("1.35 × dead load + 1.5 × live load; no wind, taken by the cores; the loads in kN/m² are not documented", "1,35 × Eigenlast + 1,5 × Nutzlast; kein Wind, den die Kerne aufnehmen; die Lasten in kN/m² sind nicht dokumentiert") },
              { label: s("Joints", "Anschlüsse"), value: s("line joints", "Linienanschlüsse"), note: s("between walls and slabs; how the supports were modelled is not documented", "zwischen Wänden und Decken; wie die Auflager modelliert wurden, ist nicht dokumentiert") },
              { label: s("Stair cores", "Treppenhauskerne"), value: s("not in the training", "nicht im Training"), note: s("one continuous slab, no openings", "eine durchgehende Decke, keine Öffnungen") },
            ]} />
            <FactsTable caption={s("The data", "Die Daten")} rows={[
              { label: s("Training set", "Trainingsdaten"), value: s("184,550 layouts", "184.550 Grundrisse"), note: s("in 110 files", "in 110 Dateien") },
              { label: s("Test set", "Testdaten"), value: s("21,000 layouts", "21.000 Grundrisse") },
              { label: s("How they were made", "Wie sie entstanden"), value: s("random synthetic buildings", "zufällige Gebäude"), note: s("each calculated, then multiplied by shifting, turning by 180° and mirroring", "jedes berechnet, dann vervielfacht durch Verschieben, Drehen um 180° und Spiegeln") },
              { label: s("Failures included", "Auch Versagen"), value: s("layouts without walls", "Grundrisse ohne Wände"), note: s("added after an earlier model missed that such buildings fail", "ergänzt, nachdem ein früheres Modell übersah, dass solche Gebäude versagen") },
              { label: s("Ranges", "Bereiche"), value: s("not documented", "nicht dokumentiert"), note: s("the footprints, wall counts and storeys of the final set", "die Grundflächen, Wandanzahlen und Geschosse der endgültigen Daten") },
            ]} />
            <FactsTable caption={s("The training", "Das Training")} rows={[
              { label: s("Loss", "Verlustfunktion"), value: s("relative squared error", "relativer Quadratfehler"), note: s("counted only where material is; utilisation weighted 10 to 1 over displacement", "nur gezählt, wo Material ist; Ausnutzung 10 zu 1 gegenüber der Verformung gewichtet") },
              { label: s("Batch, learning rate", "Batch, Lernrate"), value: s("128, 1e-5", "128, 1e-5"), note: s("halved after 15 epochs without progress", "halbiert nach 15 Epochen ohne Fortschritt") },
              { label: s("Precision", "Genauigkeit der Zahlen"), value: "bfloat16" },
              { label: s("Weights in use", "Verwendete Gewichte"), value: s("epoch 422", "Epoche 422"), note: s("validation loss 0.0049", "Validierungsverlust 0,0049") },
              { label: s("Accuracy", "Genauigkeit"), value: s("R² 0.749 overall", "R² 0,749 insgesamt"), note: s("utilisation layers 0.69 to 0.88, displacement 0.69 to 0.95; the training repository's evaluation notebook, on a set it does not name", "Ausnutzungsebenen 0,69 bis 0,88, Verformung 0,69 bis 0,95; das Auswertungs-Notebook des Trainings-Repositorys, auf Daten, die es nicht nennt") },
            ]} />
          </>
        ),
      },
      {
        title: s("Running it backwards: which wall helps", "Rückwärts gerechnet: welche Wand hilft"), short: s("Which wall helps", "Welche Wand hilft"),
        body: (
          <>
            <HowText>{s("A network can be differentiated. One pass backwards tells, for every pixel of every wall layer at once, how a measure of overload would change if that pixel were wall. Ask the model uses this to rate every wall that could be added or taken out, then checks the best ones exactly. The drawings show the example before its four walls.",
              "Ein Netz lässt sich ableiten. Ein Durchlauf rückwärts sagt für jedes Pixel jeder Wandebene zugleich, wie sich ein Maß der Überlastung ändern würde, wenn dieses Pixel Wand wäre. „Das Modell fragen“ bewertet damit jede Wand, die hinzukommen oder herausgenommen werden könnte, und prüft dann die besten genau. Die Zeichnungen zeigen das Beispiel vor seinen vier Wänden.")}</HowText>
            <StepSequence columns={3} title={s("Ask the model, one round", "Das Modell fragen, eine Runde")} steps={[
              { title: s("A smooth overload measure", "Ein glattes Maß der Überlastung"), lines: [s("J = Σ softplus(10 (u − 0.8)) / 10 over every loaded pixel.", "J = Σ softplus(10 (u − 0,8)) / 10 über jedes belastete Pixel."), s("About zero up to 0.8, then rising like u − 0.8.", "Etwa null bis 0,8, danach steigend wie u − 0,8.")], drawing: <SoftplusSketch /> },
              { title: s("One pass backwards", "Ein Durchlauf rückwärts"), lines: [s("dJ/dx for every wall pixel of every layer, at once.", "dJ/dx für jedes Wandpixel jeder Ebene, zugleich."), s(`Here ${ms(HOW_DATA.seconds.gradient)} for the whole building.`, `Hier ${ms(HOW_DATA.seconds.gradient)} für das ganze Gebäude.`)], drawing: <FieldSketch />, key: true },
              { title: s("Walls from wall to wall", "Wände von Wand zu Wand"), lines: [s("Every free grid line inside the slab, cut where walls cross; at least 2.5 m long and 2.5 m from any wall alongside, a room's width.", "Jede freie Rasterlinie in der Decke, geteilt, wo Wände kreuzen; mindestens 2,5 m lang und 2,5 m von jeder Wand daneben, eine Raumbreite."), s(`On one floor, or on all where free on all: ${HOW_DATA.rated} here.`, `Auf einem Geschoss oder auf allen, wo auf allen frei: hier ${n(HOW_DATA.rated)}.`)], drawing: <CandidatesSketch /> },
              { title: s("An estimate for each", "Eine Schätzung für jede"), lines: [s("The gradient summed over the candidate's pixels and floors.", "Der Gradient, summiert über die Pixel und Geschosse des Kandidaten."), s("Taking out: the drawn walls, with the sign turned round.", "Beim Herausnehmen: die gezeichneten Wände, mit umgekehrtem Vorzeichen.")], drawing: <SumSketch /> },
              { title: s("Check the best 24", "Die besten 24 prüfen"), lines: [s("Each predicted in full with the wall in place, in one batch.", "Jede vollständig vorhergesagt, mit der Wand an ihrem Ort, in einem Stapel."), s("Ranked by the true change of J, not by the estimate.", "Geordnet nach der wahren Änderung von J, nicht nach der Schätzung.")], drawing: <EstimateSketch /> },
              { title: s("The pick", "Der Vorschlag"), lines: [s("The best, with its effect on the typical high load.", "Die beste, mit ihrer Wirkung auf die typische Spitzenausnutzung."), s("Keep adding repeats the round until the threshold.", "„Weiter hinzufügen“ wiederholt die Runde bis zur Grenze.")], drawing: <PickSketch /> },
            ]} />
            <HowSub>{s("Why the exact check", "Warum die genaue Prüfung")}</HowSub>
            <HowText>{s("The gradient is a slope at the building as it stands, and a wall is not a small change. On a test block the gradient's best wall was also the exactly best one and 6 of its top 10 were in the exact top 30, but over all candidates the two rankings agreed only weakly (Spearman 0.12, measured by Structure Check). So the gradient chooses what to check, and a full prediction decides.",
              "Der Gradient ist eine Steigung am Gebäude, wie es dasteht, und eine Wand ist keine kleine Änderung. An einem Testblock war die beste Wand des Gradienten auch die genau beste, und 6 seiner besten 10 lagen unter den genau besten 30, aber über alle Kandidaten stimmten die beiden Rangfolgen nur schwach überein (Spearman 0,12, gemessen von Structure Check). Der Gradient wählt also aus, was geprüft wird, und eine volle Vorhersage entscheidet.")}</HowText>
            <HowSub>{s("Four rounds on the example", "Vier Runden am Beispiel")}</HowSub>
            <RoundsSketch />
            <HowText>{s(`From no inner walls: a wall between the cores, a cross wall, a wall along the rooms and one from the facade to a core, each on all three floors. The typical high load falls from ${p(HOW_DATA.rounds[0].before)} to ${p(HOW_DATA.rounds.at(-1)!.after)}.`,
              `Ohne Innenwände beginnend: eine Wand zwischen den Kernen, eine Querwand, eine Wand entlang der Räume und eine von der Fassade zu einem Kern, jede auf allen drei Geschossen. Die typische Spitzenausnutzung fällt von ${p(HOW_DATA.rounds[0].before)} auf ${p(HOW_DATA.rounds.at(-1)!.after)}.`)}</HowText>
          </>
        ),
      },
      {
        title: s("How to read the result", "Wie das Ergebnis zu lesen ist"), short: s("Reading the result", "Das Ergebnis lesen"),
        body: (
          <HowSplit figure={<ReadingFigure />}>
            <HowList items={L === "de" ? [
              "Jedes Wandstück von 0,625 m und jede Deckenzelle ist nach ihrer Ausnutzung gefärbt: Hell ist ungenutzt, tiefes Tonrot nahe 1,0, Dunkel darüber.",
              "Typische Spitzenausnutzung: 99 von 100 belasteten Pixeln liegen darunter. Sie ist die Zahl des Gebäudes für die Ausnutzung; Ziel ist unter 100 %.",
              "Höchste Stelle: der einzelne größte Wert, oft ein Pixel an einem Wandende, wo das Modell am wenigsten verlässlich ist.",
              "Durchbiegung: die größte Verformung einer Decke gegenüber demselben Gebäude ohne Innenwände, das 100 % ist; weniger ist steifer.",
              "Über 100 %: die Deckenfläche und Wandlänge über der Grenze.",
            ] : [
              "Each 0.625 m wall piece and slab cell is coloured by its utilisation: oat is idle, deep clay near 1.0, ink above it.",
              "Typical high load: 99 of 100 loaded pixels lie below it. It is the building's number for utilisation; aim under 100 %.",
              "Highest spot: the single largest value, often one pixel at a wall end, where the model is least reliable.",
              "Deflection: the largest slab displacement against the same building without inner walls, which is 100 %; lower is stiffer.",
              "Over 100 %: the slab area and wall length above the limit.",
            ]} />
          </HowSplit>
        ),
      },
      {
        title: s("Limits", "Grenzen"),
        body: (
          <>
            <CannotDo items={L === "de" ? [
              { title: "Kein statischer Nachweis", text: "Eine Abschätzung aus einem Simulationsaufbau, um Varianten früh zu vergleichen; das echte Gebäude bemisst und prüft eine Tragwerksplanerin oder ein Tragwerksplaner." },
              { title: "Nur ein Lastfall", text: "Nur vertikale Lasten, 1,35 × Eigenlast plus 1,5 × Nutzlast. Kein Wind, kein Erdbeben, keine Einzellasten." },
              { title: "Nur ein Aufbau", text: "Überall 150 mm Brettsperrholz; andere Dicken, Produkte oder Materialien brauchen ein neues Training." },
              { title: "Keine Treppenhauskerne im Training", text: "Kerne werden als Wände gelesen und die Decke über ihnen als geschlossen; wie sich ein Kern wirklich verhält, steckt nicht im Modell." },
              { title: "Keine Öffnungen", text: "Türen, Fenster und Deckenöffnungen sind keine Eingaben." },
              { title: "Keine absolute Durchbiegung", text: "Die Einheit der Verformung ist nicht geklärt; Structure Check zeigt sie nur relativ." },
            ] : [
              { title: "Not a structural verification", text: "An estimate of one simulation setup, for comparing options early; an engineer designs and checks the real building." },
              { title: "One load case only", text: "Vertical loads only, 1.35 × dead plus 1.5 × live load. No wind, no earthquake, no point loads." },
              { title: "One build-up only", text: "150 mm cross-laminated timber everywhere; other thicknesses, products or materials need new training." },
              { title: "No stair cores in training", text: "Cores are read as walls and the slab over them as closed; how a core really behaves is not in the model." },
              { title: "No openings", text: "Doors, windows and openings in the slab are not inputs." },
              { title: "No absolute deflection", text: "The unit of the displacement is not settled; Structure Check shows it only relative." },
            ]} />
            <HowSub>{s("Where it is not valid", "Wo es nicht gilt")}</HowSub>
            <HowList items={L === "de" ? [
              "Mehr als fünf Geschosse oder eine Grundfläche über 19,375 mal 59,375 m: Das passt nicht in das Raster.",
              "Wände abseits des Rasters von 0,625 m oder nicht rechtwinklig.",
              "Gebäude, die den synthetischen Trainingsgrundrissen nicht gleichen; welche Grundflächen und Wände diese abdecken, ist nicht dokumentiert.",
              "Spitzen neben Auflagern und an Wandenden; die Zusammenfassung lässt die Zellen an Auflagern deshalb außen vor.",
              "Einzelwerte bis etwa ±0,1: Ein gespiegeltes Gebäude ändert 95 von 100 Wänden um weniger als 0,11.",
            ] : [
              "More than five storeys, or a footprint over 19.375 by 59.375 m: it does not fit the grid.",
              "Walls off the 0.625 m grid or not at right angles.",
              "Buildings unlike the synthetic training layouts; the range of footprints and walls they cover is not documented.",
              "Peaks next to supports and at wall ends; the summary leaves the cells at supports out for this reason.",
              "Single values to about ±0.1: mirroring a building changes 95 of 100 walls by less than 0.11.",
            ]} />
          </>
        ),
      },
    ],
    sources: HOW_SOURCES,
  };
}

export const HOW: HowPage = howPage("en");
export const HOW_DE: HowPage = howPage("de");
