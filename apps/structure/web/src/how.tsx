// The Structure Check's "How it works", the detailed page: inputs and outputs
// drawn, algorithms step by step. Sources: the engine repo at its pin (README, model.py,
// inference.py), the weights file, the bridge's code (stbridge encode, evaluate, thin) and this app's server (check.py),
// measurements of the running service, and the project's own documentation of the training
// (the simulation setup, the data set's size, the accuracy). What is inferred says so. MODEL_CARD.md has the same facts.
// People are named on About only. Every drawing is a real answer of the model (howDraw.tsx, howData.ts).
import { CannotDo, FactsTable, HowFacts, HowFigure, HowList, HowSplit, HowSub, HowText, IoFigure, StepSequence, utilColour } from "@spatialtimber/ui";
import type { HowPage } from "@spatialtimber/ui";
import { FIG_M_PER_PX, FIG_OUTLINE, FIG_TOP, FIG_WALLS } from "./howFigure";
import { HOW_DATA } from "./howData";
import {
  CandidatesSketch, DispSketch, EstimateSketch, FieldSketch, GridSketch, HelperSketch, InputAtlas, NetSketch, OutputAtlas, PickSketch,
  PixelSketch, PlanSketch, RoundsSketch, ScaleSketch, SoftplusSketch, StackSketch, SumSketch, SummarySketch, UNetSketch, UtilSketch,
} from "./howDraw";
import { HOW_SOURCES } from "./links";
import { pc } from "./model";

const [ox, oy, ow, oh] = FIG_OUTLINE;
const E = HOW_DATA.empty.measures, F = HOW_DATA.final.measures;
const ms = (s: number) => `${Math.max(1, Math.round(s * 1000))} ms`;

function ReadingFigure() {
  return (
    <HowFigure metresPerPx={FIG_M_PER_PX} legend={{ lo: "0 idle", hi: "1.0 limit" }}
      label={`Floor 1 of a three-storey building, 40 by 13.75 metres, each wall coloured by its utilisation as the model predicts it; the most loaded piece, by a support on the facade, is at ${FIG_TOP.u.toFixed(2)}`}>
      <rect x={ox} y={oy} width={ow} height={oh} fill="none" stroke="var(--st-line)" strokeWidth={1} />
      {FIG_WALLS.map(([x1, y1, x2, y2, u], i) => <path key={i} d={`M${x1} ${y1}L${x2} ${y2}`} stroke={utilColour(u)} strokeWidth={4} strokeLinecap="square" />)}
      <path d={`M${FIG_TOP.x} ${FIG_TOP.y + 3}V${FIG_TOP.y + 14}`} stroke="var(--st-ink-2)" />
      <rect x={FIG_TOP.x - 20} y={FIG_TOP.y + 14} width={40} height={20} fill="var(--st-paper)" stroke="var(--st-clay)" />
      <text x={FIG_TOP.x} y={FIG_TOP.y + 28.5} textAnchor="middle" style={{ font: "600 12px var(--st-sans)", fill: "var(--st-ink)" }}>{FIG_TOP.u.toFixed(2)}</text>
      <text x={ox} y={oy - 10} style={{ font: "500 11px var(--st-sans)", fill: "var(--st-ink-2)" }}>Floor 1 of 3</text>
    </HowFigure>
  );
}

export const HOW: HowPage = {
  headline: "A learned estimate of how hard every wall works",
  kind: "Learned model",
  lead: "Draw the walls of a timber building of up to five storeys, and a neural network estimates at once how hard every wall and slab works, its utilisation, where 1.0 is the limit, and how far the slabs move. It learned this from 184,550 synthetic buildings calculated with the finite element method. Below: what goes in and out, every step, the network, its data and its limits.",
  sections: [
    {
      title: "What goes in, what comes out", short: "Inputs and outputs",
      body: (
        <>
          <IoFigure
            inputs={[
              { title: "The building on a grid", caption: "Up to five storeys of walls and slabs on 0.625 m cells, centred in a fixed grid of 32 by 96.", drawing: <GridSketch />,
                facts: [{ label: "Grid", value: "32 × 96 nodes" }, { label: "Cell", value: "0.625 m" }, { label: "Largest footprint", value: "19.375 × 59.375 m" }, { label: "Storeys", value: "1 to 5" }] },
              { title: "17 layers of 0 and 1", caption: "Per storey its slab, its walls along X and along Y; the roof's slab; the supports.", drawing: <StackSketch />,
                facts: [{ label: "Layers", value: "17, plus 3 added" }, { label: "A pixel", value: "0 or 1" }, { label: "Not inputs", value: "thickness, material, loads" }] },
            ]}
            engine={{ kind: "Learned model", title: "U-Net", detail: "ResNet encoder, CBAM attention", facts: [{ label: "Parameters", value: "13.9 M" }, { label: "In", value: "20 × 32 × 96" }, { label: "Out", value: "22 × 32 × 96" }, { label: "One pass here", value: "about 5 ms" }] }}
            outputs={[
              { title: "Utilisation", caption: "For every slab cell and wall pixel: the share of its capacity in use. 1.0 is the limit.", drawing: <UtilSketch />,
                facts: [{ label: "Layers", value: "16, one per input layer" }, { label: "Above 1.0", value: "overloaded" }] },
              { title: "Slab displacement", caption: "How far each slab cell moves, one layer per slab level. Shown only relative: its unit is not settled.", drawing: <DispSketch />,
                facts: [{ label: "Layers", value: "6, one per slab level" }, { label: "Unit", value: "not settled, see below" }] },
            ]}
          />
          <HowSub>Every input layer of the example</HowSub>
          <HowText>The example on this page is the start building of Structure Check, 40 by 13.75 m on three floors, after the model's four best walls. Below is everything the network reads for it. Each storey fills three layers; the slab over the top storey, the roof, goes into the slab layer of the next level (here 9), so layers 10 to 15 stay zero. The engine adds three layers of its own: the position along and across the grid, from 0 to 1, and the nearness to the closest support, e to the power of minus 0.2 times the distance in pixels.</HowText>
          <InputAtlas />
          <HowSub>What one pixel means</HowSub>
          <HowSplit figure={<PixelSketch />}>
            <HowList items={[
              "A slab pixel is one cell, 0.625 by 0.625 m; it is 1 where the cell's centre lies inside the outline.",
              "A wall pixel is one side of a cell, from its node to the next: a 5 m wall along X sets 8 pixels in a row of its storey's X-wall layer.",
              "A support is one node of the outline, where the building rests.",
              "Loads are no input: every training building carried the same single vertical load case, 1.35 times the dead load plus 1.5 times the live load.",
              "Nor are thickness and material: walls and slabs were 150 mm cross-laminated timber in every training building.",
            ]} />
          </HowSplit>
          <HowSub>Every output layer of the example</HowSub>
          <HowText>The network writes 22 layers on the same grid. Layers 0 to 15 are utilisation, pixel for pixel over the input layer of the same number; layers 16 to 21 are the displacement of the slab of each level. The raw numbers are multiplied by 85 for utilisation and by 10 for displacement, constants taken from the training data, and set to zero wherever the input has no material.</HowText>
          <OutputAtlas />
          <HowSub>Displacement: which unit?</HowSub>
          <HowText>{`The model's documentation gives millimetres. The numbers do not fit that: on this building with no inner walls, its slabs spanning 13.75 m, the largest value is ${E.max_disp_mm.toFixed(2)}; with the four walls ${F.max_disp_mm.toFixed(2)}. Read as millimetres, the slabs would be far stiffer than 150 mm of timber can be. The project's own check found the values 100 to 1,000 times smaller than a simple beam estimate, and the factor is not constant, so no change of unit explains it. The question is open with the model's author.`}</HowText>
          <HowText>Our inference: the unit cannot be settled from the model, its code or its weights. Structure Check therefore shows deflection only relative: the largest value against the same building with no inner walls, which is 100 %, never with a unit. That keeps comparisons between options, as far as the model ranks stiffness correctly; it gives no absolute value.</HowText>
        </>
      ),
    },
    {
      title: "From a plan to the picture", short: "Plan to picture",
      body: (
        <>
          <StepSequence columns={4} title="Every time you draw a wall" steps={[
            { title: "Your plan", lines: ["The outline, its supports, the cores and your walls.", "Floor by floor, every point on the 0.625 m grid."], drawing: <PlanSketch /> },
            { title: "Onto the grid", lines: ["The long side along the 96 columns, the building centred.", "Larger than 19.375 × 59.375 m does not fit: the check stops."], drawing: <GridSketch /> },
            { title: "Seventeen layers", lines: ["Per floor slab, X walls, Y walls; the roof; the supports.", "Core walls, and the facade when on, are walls on every floor."], drawing: <StackSketch /> },
            { title: "Three helper layers", lines: ["Position along, position across, nearness to a support.", "The engine adds them: they tell the network where it is."], drawing: <HelperSketch /> },
            { title: "One pass", lines: ["20 layers in, 22 out, in one pass through the U-Net.", "About 5 ms on this machine's graphics card."], drawing: <NetSketch />, key: true },
            { title: "Units and mask", lines: ["Utilisation times 85, displacement times 10.", "Zero wherever the input has no material."], drawing: <ScaleSketch /> },
            { title: "Back onto the plan", lines: ["Each 0.625 m wall piece and slab cell takes its value.", "Coloured from oat, idle, to clay at the limit."], drawing: <PlanSketch coloured /> },
            { title: "The summary", lines: ["Typical high load: 99 of 100 loaded pixels lie below it.", "Cells touching a support are left out: peaks there are unreliable."], drawing: <SummarySketch /> },
          ]} />
          <HowText>The whole answer, the drawing data included, reaches the page in about 90 ms on this machine. Nothing is calculated in the finite element sense: the network has learned what such a calculation returns.</HowText>
        </>
      ),
    },
    {
      title: "Inside the network", short: "The network",
      body: (
        <>
          <UNetSketch />
          <HowText>A U-Net reads the grid at three resolutions. Going down, residual blocks in the manner of ResNet widen the layers from 64 to 512 while the grid halves twice, to 8 by 24 pixels of 2.5 m: there one pixel sees whole bays and walls far apart. Going up, each step doubles the grid again and joins the fine layers handed across from the way down, the skip connections, so the answer keeps its 0.625 m detail. Attention (CBAM) in the bridge and in every up step weighs first which layers matter, then where in the plan.</HowText>
          <FactsTable caption="The network, as its code builds it" rows={[
            { label: "Start", value: "7 × 7 convolution", note: "20 layers to 64, on the full 32 × 96 grid" },
            { label: "Going down", value: "4 stages of 2 residual blocks", note: "64, 128, 256, 512 layers; the grid to 16 × 48, then 8 × 24" },
            { label: "Bridge", value: "3 × 3 convolution, attention", note: "the two deepest stages joined, to 256 layers" },
            { label: "Going up", value: "3 steps", note: "each: upsample, join the skip, attention, two 3 × 3 convolutions; 128, 64, 64 layers; the middle step stays at 16 × 48, matched to its skip" },
            { label: "Head", value: "3 × 3, then 1 × 1 convolution", note: "to 22 layers" },
            { label: "Mask", value: "times the input", note: "utilisation only where material is, displacement only on slabs" },
            { label: "Parameters", value: "13,922,282", note: "counted in the weights in use" },
          ]} />
        </>
      ),
    },
    {
      title: "What it learned from", short: "Data and training",
      body: (
        <>
          <HowFacts facts={[
            { value: "184,550", label: "synthetic layouts to learn from" },
            { value: "21,000", label: "more, kept apart for testing" },
            { value: "R² 0.749", label: "agreement with the simulations, all output layers" },
            { value: "13.9 M", label: "parameters set in training" },
          ]} />
          <HowText>Each layout was calculated with the finite element method, then the network learned to return the same fields: it sees examples, never formulas. Where a fact is not in the project's files, the tables say so.</HowText>
          <FactsTable caption="The simulations" rows={[
            { label: "Method", value: "finite elements", note: "linear elastic, Karamba3D in Grasshopper; its version is not documented" },
            { label: "Walls and slabs", value: "CLT, 150 mm", note: "cross-laminated timber, 5 layers, as shells with an equivalent stiffness after Eurocode 5; the stiffness values are not documented" },
            { label: "Load", value: "one vertical case", note: "1.35 × dead load + 1.5 × live load; no wind, taken by the cores; the loads in kN/m² are not documented" },
            { label: "Joints", value: "line joints", note: "between walls and slabs; how the supports were modelled is not documented" },
            { label: "Stair cores", value: "not in the training", note: "one continuous slab, no openings" },
          ]} />
          <FactsTable caption="The data" rows={[
            { label: "Training set", value: "184,550 layouts", note: "in 110 files" },
            { label: "Test set", value: "21,000 layouts" },
            { label: "How they were made", value: "random synthetic buildings", note: "each calculated, then multiplied by shifting, turning by 180° and mirroring" },
            { label: "Failures included", value: "layouts without walls", note: "added after an earlier model missed that such buildings fail" },
            { label: "Ranges", value: "not documented", note: "the footprints, wall counts and storeys of the final set" },
          ]} />
          <FactsTable caption="The training" rows={[
            { label: "Loss", value: "relative squared error", note: "counted only where material is; utilisation weighted 10 to 1 over displacement" },
            { label: "Batch, learning rate", value: "128, 1e-5", note: "halved after 15 epochs without progress" },
            { label: "Precision", value: "bfloat16" },
            { label: "Weights in use", value: "epoch 422", note: "validation loss 0.0049" },
            { label: "Accuracy", value: "R² 0.749 overall", note: "utilisation layers 0.69 to 0.88, displacement 0.69 to 0.95; the training repository's evaluation notebook, on a set it does not name" },
          ]} />
        </>
      ),
    },
    {
      title: "Running it backwards: which wall helps", short: "Which wall helps",
      body: (
        <>
          <HowText>A network can be differentiated. One pass backwards tells, for every pixel of every wall layer at once, how a measure of overload would change if that pixel were wall. Ask the model uses this to rate every wall that could be added or taken out, then checks the best ones exactly. The drawings show the example before its four walls.</HowText>
          <StepSequence columns={3} title="Ask the model, one round" steps={[
            { title: "A smooth overload measure", lines: ["J = Σ softplus(10 (u − 0.8)) / 10 over every loaded pixel.", "About zero up to 0.8, then rising like u − 0.8."], drawing: <SoftplusSketch /> },
            { title: "One pass backwards", lines: ["dJ/dx for every wall pixel of every layer, at once.", `Here ${ms(HOW_DATA.seconds.gradient)} for the whole building.`], drawing: <FieldSketch />, key: true },
            { title: "Walls from wall to wall", lines: ["Every free grid line inside the slab, cut where walls cross; at least 2.5 m long and 2.5 m from any wall alongside, a room's width.", `On one floor, or on all where free on all: ${HOW_DATA.rated} here.`], drawing: <CandidatesSketch /> },
            { title: "An estimate for each", lines: ["The gradient summed over the candidate's pixels and floors.", "Taking out: the drawn walls, with the sign turned round."], drawing: <SumSketch /> },
            { title: "Check the best 24", lines: ["Each predicted in full with the wall in place, in one batch.", "Ranked by the true change of J, not by the estimate."], drawing: <EstimateSketch /> },
            { title: "The pick", lines: ["The best, with its effect on the typical high load.", "Keep adding repeats the round until the threshold."], drawing: <PickSketch /> },
          ]} />
          <HowSub>Why the exact check</HowSub>
          <HowText>The gradient is a slope at the building as it stands, and a wall is not a small change. On a test block the gradient's best wall was also the exactly best one and 6 of its top 10 were in the exact top 30, but over all candidates the two rankings agreed only weakly (Spearman 0.12, measured by Structure Check). So the gradient chooses what to check, and a full prediction decides.</HowText>
          <HowSub>Four rounds on the example</HowSub>
          <RoundsSketch />
          <HowText>{`From no inner walls: a wall between the cores, a cross wall, a wall along the rooms and one from the facade to a core, each on all three floors. The typical high load falls from ${pc(HOW_DATA.rounds[0].before)} to ${pc(HOW_DATA.rounds.at(-1)!.after)}.`}</HowText>
        </>
      ),
    },
    {
      title: "How to read the result", short: "Reading the result",
      body: (
        <HowSplit figure={<ReadingFigure />}>
          <HowList items={[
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
      title: "Limits",
      body: (
        <>
          <CannotDo items={[
            { title: "Not a structural verification", text: "An estimate of one simulation setup, for comparing options early; an engineer designs and checks the real building." },
            { title: "One load case only", text: "Vertical loads only, 1.35 × dead plus 1.5 × live load. No wind, no earthquake, no point loads." },
            { title: "One build-up only", text: "150 mm cross-laminated timber everywhere; other thicknesses, products or materials need new training." },
            { title: "No stair cores in training", text: "Cores are read as walls and the slab over them as closed; how a core really behaves is not in the model." },
            { title: "No openings", text: "Doors, windows and openings in the slab are not inputs." },
            { title: "No absolute deflection", text: "The unit of the displacement is not settled; Structure Check shows it only relative." },
          ]} />
          <HowSub>Where it is not valid</HowSub>
          <HowList items={[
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
