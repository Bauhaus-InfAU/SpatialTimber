/** @jsxRuntime automatic */
// The Design Studio's How it works page, the detailed form (2026-12-14: "much more in detail", inputs and outputs
// drawn, every algorithm step by step, on one example). ui's `HowPage` (sections of the app's choosing); the drawings are
// howFigures.tsx, drawn from one example (howExample.ts). The studio trains nothing itself: it joins the project's tools
// in one Run, so its kind is "Procedure". Every statement and its source is in apps/studio/HOW.md.
import { CannotDo, FactsTable, HowFacts, HowSplit, HowText, IoFigure, PROJECT_LINKS, Walkthrough } from "@spatialtimber/ui";
import type { HowPage, HowStage } from "@spatialtimber/ui";
import { STUDIO_LINKS } from "./links";
import { EXAMPLE as E } from "./howExample";
import { FigApartment, FigBuilding, FigFloors, FigInteriors, FigMix, FigSite, FigWalls, IO_PICTURES } from "./howFigures";

const S = E.structure;
const pct = (a: number, b: number) => Math.round((100 * a) / b);

/** The seven stages of one Run on the example, from the roof to the walls. */
export const STUDIO_STAGES: HowStage[] = [
  {
    title: "Site: an existing building",
    by: "You",
    figure: <FigSite />,
    text: `Pick an existing building on the 3D city model of Berlin and drag its cutting plane to the height you build on; the building is cut there and the extension stands on the cut. The studio reads the cut's outline and sets the new outline back to the first full 0.625 m grid line inside it. In the example the base is ${E.roofHeight.toFixed(1)} m above the ground. A building can also be drawn by hand, without a site.`,
    steps: [
      "The plane starts on the flat roof (faces within 5° of level, levels within 1 m), else at the eaves.",
      "The grid runs along the roof's longest edge; the outline keeps the grid cells wholly inside the roof, right angles only.",
      "Nothing is refused: an outline over 19.4 × 59.4 m turns yellow, and its structure is not checked.",
    ],
    measured: [
      { label: "Base height", value: `${E.roofHeight.toFixed(1)} m` },
      { label: "New outline", value: "35.625 × 10 m", note: "57 × 16 grid cells, 356 m² a storey" },
    ],
  },
  {
    title: "Building: cores and columns",
    by: "Procedure",
    figure: <FigBuilding />,
    text: "Stair cores and columns are placed by rule and can be moved by hand. The cores go along the long facade that faces north, each in the middle of an equal stretch and at least one apartment (4.375 m) from the ends and from each other; on an L-shaped building the first stands at the inner corner, the others along the inner facades. The external columns that carry the extension stand on the facade line, at most 6.25 m apart. Every storey has the same outline and is 2.8 m high.",
    steps: [
      "Cores: count, type and size from the Building tab; a stair round a lift takes 5 × 6.25 m.",
      "Core corners within 2.5 m of the facade anchor a column; the others are spaced evenly, at most the span apart.",
      "The far facade mirrors the columns of the side with the cores.",
    ],
    measured: [
      { label: "Storeys", value: `${E.storeys}`, note: "2.8 m each" },
      { label: "Stair cores", value: `${E.cores.length}`, note: "5 × 6.25 m, a stair round a lift" },
      { label: "Columns", value: `${E.supports.length}`, note: `span at most ${E.span} m` },
    ],
  },
  {
    title: "Mix: which apartments, how large",
    by: "You",
    figure: <FigMix />,
    text: "The apartment mix gives each type a share and a size range: here 30 % one-room, 30 % two-room, 10 % three-room, 20 % four-room and 10 % five-room apartments. The mix engine turns it into a list of apartments whose sizes together fill the floor area of all storeys.",
    steps: [
      "Net area = (outline × storeys − cores − corridors) ÷ a wall factor of 1.07 to 1.13 for the partitions.",
      "Count = 100 × net area ÷ the area 100 apartments of this mix need (the sum of share × target size), rounded.",
      "Each type gets its share of the count by largest remainder; a type at 0 % stays out.",
      "All sizes are scaled by the same percentage until they fill the net area, each kept within its range.",
    ],
    measured: [
      { label: "Apartments", value: "17", note: "5 one-room, 5 two-room, 2 three-room, 3 four-room, 2 five-room" },
    ],
  },
  {
    title: "Floor: every storey cut into apartments",
    by: "Rule engine",
    figure: <FigFloors />,
    text: "The mix engine deals the apartments onto the storeys and cuts each storey along the grid around the cores, in many variants, and keeps up to 100 whole buildings. The studio scores every one and takes the best. In the example 30 were kept; the first has four, five, three and five apartments on its four storeys, every one reached from a core.",
    steps: [
      "Deal the apartments onto the storeys in up to 10 ways (balanced, clustered, staggered) so each storey can be filled.",
      "Give each storey's apartments to the cores, the largest to the ends of the building and to the outer ends of a core.",
      "Try up to 8 orders around each core; place each along the facade, and again in stripes round the core.",
      "Score each storey: missing apartments, rule breaks, corridor area, size errors, corners; keep the best few.",
      "Pair the storeys into buildings, slide walls within 3 grid cells onto the columns, drop near copies; keep up to 100.",
      "Rank them: furnishable 60 %, shape 25 %, structure 15 % (see What is measured); Run takes the first.",
    ],
    measured: [
      { label: "Options kept", value: "30" },
      { label: "The first", value: "71 of 100 points", note: "furnishable 0.62, shape 0.93, structure 0.71" },
      { label: "Lead over the second", value: "2.0 points", note: "decided by furnishable" },
    ],
  },
  {
    title: "Apartments: a checked interior for each",
    by: "Rules and a learned model",
    figure: <FigInteriors />,
    text: "Every apartment gets a finished interior. The studio looks in the archive of 1,762 checked interiors and in the project's own designs for those drawn on the same outline, judges each against the plan rules, and lets the structure model choose among the ones that comply. On storey 2 three interiors come from the archive and two were drawn by the layout model, which this project allowed. One of the 17 apartments stayed empty: no interior fits its shape.",
    steps: [
      "Find every interior with the same outline, mirrored too; first those with the same facades and entrance wall.",
      "Judge each: the plan rules first (rooms, sizes, windows, doors), then the furniture test; only a full pass counts.",
      "Stop at 12 that comply with different walls; with fewer than 3, try archive interiors stretched to fit as well.",
      "Only if allowed, ask the layout model for apartments still without one: 5 tries, each judged the same way.",
      "Choose one interior at a time: the one the structure model says strains the building least; fewer shafts break ties.",
      "Then swap interiors while the total of shafts (50 %) and structural stability (50 %) falls, up to 3 rounds.",
    ],
    measured: [
      { label: "Interiors in the archive", value: "1,762" },
      { label: "Apartments with an interior", value: "16 of 17", note: "the archive had none of its shape, the layout model none with the right rooms in 5 tries" },
      { label: "Apartment F2-03", value: `${E.sources["F2-03"].fitting} fit, ${E.sources["F2-03"].complying} comply` },
    ],
  },
  {
    title: "One apartment close up",
    by: "Rule engine",
    figure: <FigApartment />,
    text: `Apartment ${E.zoom.id} is a two-room apartment of ${E.zoom.net.toFixed(1)} m², taken unchanged from the archive. Every interior placed is furnished and measured. The Furnisher tries every piece a room needs in every position along its walls, with doors, windows and clearances kept free.`,
    steps: [
      "Each room needs its pieces: a bedroom a bed and a wardrobe, a living room a sofa and a table, a bath a tub, WC, basin.",
      "A piece that fits in two or more places scores 1, in one place 0.75, nowhere 0; if only a smaller size fits, × 0.85.",
      "A room's score weighs its pieces (a bed 60 %, a wardrobe 40 %); the apartment's is the mean weighted by room area.",
      "The plan rule asks for every piece placed and at least 90 of 100.",
    ],
    measured: [
      { label: "Furnishability", value: `${E.zoom.furniture.toFixed(1)} of 100` },
      { label: "Net floor area", value: `${E.zoom.net.toFixed(1)} m²` },
      { label: "Dark area", value: `${Math.round(E.zoom.daylight.dark * 100)} %`, note: `floor farther than ${E.zoom.daylight.depth} m from a window of its room` },
    ],
  },
  {
    title: "Walls: which ones carry",
    by: "Learned model",
    figure: <FigWalls />,
    text: `The structure model reads the whole building as a raster of 0.625 m cells and tells how much of its capacity every wall and slab cell uses. Then the studio looks for interior walls that need not carry: they can be built as light partitions. In the example ${Math.round(S.removed)} of ${Math.round(S.interior)} m of interior wall need not carry, and the highest value in the building is ${S.after.max.toFixed(2)}. With the apartment walls alone it would be ${S.before.max.toFixed(2)}.`,
    steps: [
      "Encode: 17 yes/no layers of 32 × 96 cells; per storey the slab and the walls along x and y; the roof; the columns.",
      "Predict the utilisation of every wall and slab cell: the share of its capacity in use; above 1.0 is over the limit.",
      "Rank the interior wall pieces by how little taking each out should raise the strain, from the model's gradient.",
      "Check the best 48 exactly; take the largest set of up to 16 that lets no spot rise above its value + 5 % or 1.0.",
      "Repeat until no piece can go; a piece that failed once is not tried again; apartment outlines always carry.",
    ],
    measured: [
      { label: "Highest utilisation", value: S.after.max.toFixed(2), note: `in the slab; ${S.before.max.toFixed(2)} with the apartment walls alone` },
      { label: "Interior wall not carrying", value: `${Math.round(S.removed)} of ${Math.round(S.interior)} m`, note: `${pct(S.removed, S.interior)} %` },
      { label: "Cells over 1.0", value: `${S.after.over}`, note: `${S.before.over} with the apartment walls alone` },
      { label: "Predictions", value: `${S.evaluations}`, note: `in ${S.seconds} s on the graphics card` },
    ],
  },
];

export const STUDIO_HOW: HowPage = {
  headline: "From a rooftop to a furnished, checked timber extension",
  kind: "Procedure",
  lead: "You set a building on an existing roof, an apartment mix and the plan rules. One Run takes them through the project's tools: the mix engine cuts every storey into apartments, every apartment gets a checked and furnished interior from the archive, and the structure model shows how hard every wall works and which walls need not carry. Below, one Run on one example.",
  sections: [
    {
      title: "What goes in and what comes out",
      short: "Inputs and outputs",
      body: (
        <IoFigure
          inputs={[
            { title: "Site and building", caption: "An existing flat roof, the outline on the 0.625 m grid, stair cores and the columns that carry the extension.", drawing: IO_PICTURES.building(), facts: [{ label: "Storeys", value: "1 to 5 for the structure model" }] },
            { title: "Apartment mix", caption: "Share and size range of one- to five-room apartments.", drawing: IO_PICTURES.mix() },
            { title: "Plan rules", caption: "The Design Brief's criteria every interior must meet: rooms, sizes, windows, doors, furniture.", drawing: IO_PICTURES.rules() },
          ]}
          engine={{ kind: "Procedure", title: "Design pipeline", detail: "Floor, Apartments, Walls in one Run", facts: [{ label: "Floor", value: "40 to 80 s" }, { label: "Apartments", value: "21 to 64 s" }, { label: "Walls", value: "2 to 7 s" }] }}
          outputs={[
            { title: "Floor plans", caption: "Every storey cut into apartments of the mix, each reached from a core.", drawing: IO_PICTURES.floors() },
            { title: "Furnished interiors", caption: "A checked, furnished and measured interior for every apartment.", drawing: IO_PICTURES.interiors() },
            { title: "Walls that carry", caption: "How hard every wall and slab cell works; the walls that need not carry.", drawing: IO_PICTURES.walls() },
          ]}
        />
      ),
    },
    {
      title: "One Run, step by step",
      short: "Step by step",
      note: "one example",
      body: (
        <>
          <HowText>The example: a timber extension of four storeys on the flat roof of an apartment block in Berlin. Every drawing below is this building, as the studio made it.</HowText>
          <Walkthrough stages={STUDIO_STAGES} />
        </>
      ),
    },
    {
      title: "What is measured",
      body: (
        <>
          <FactsTable caption="To choose a floor plan (Floor)" rows={[
            { label: "Furnishable", value: "0 to 1", note: "per apartment: an archive interior fits it exactly (1), one of its outline and type only (0.5), none (0); the mean" },
            { label: "Shape", value: "0 to 1", note: "per apartment the mean of: compactness, 4 ÷ corners, facade for its rooms, depth behind one facade" },
            { label: "Structure", value: "0 to 1", note: "the structure model on the apartment walls alone: the mean of 1 ÷ highest and 1 ÷ 99th percentile, each at most 1" },
          ]} />
          <FactsTable caption="Every interior and the building (Performance)" rows={[
            { label: "Daylight", value: "m² and share", note: "floor of living and sleeping rooms farther than 3.75 m from a window of the room" },
            { label: "Furnishability", value: "0 to 100", note: "the Furnisher's score (step 6 above); the rule asks for at least 90" },
            { label: "Circulation share", value: "%", note: "hall floor ÷ net floor area; the target is at most 15 %" },
            { label: "Proportions", value: "ratio", note: "longer ÷ shorter side of the rectangle round each habitable room; the target is at most 2.5" },
            { label: "Shafts", value: "count", note: "fewest shared vertical shafts so every WC, basin, bath and sink is within 2.5 to 4 m of one" },
            { label: "Structure", value: "utilisation", note: "the value 99 of 100 places stay below, walls and slab together" },
            { label: "Material", value: "m³", note: "length of the walls that carry × 2.8 m × 0.15 m of cross-laminated timber" },
          ]} />
        </>
      ),
    },
    {
      title: "Where it comes from",
      note: "method",
      body: (
        <>
          <HowFacts facts={[
            { value: "4", label: "tools in one Run: two rule engines, two learned models" },
            { value: "1,762", label: "checked interiors in the archive" },
            { value: "12", label: "complying interiors per apartment, at most" },
            { value: "0.625 m", label: "grid every wall, apartment and interior is drawn on" },
          ]} />
          <HowText>The studio trains nothing itself: it joins the project's tools, each with its own page.</HowText>
          <FactsTable caption="The tools in one Run" rows={[
            { label: "Apartment Mix", value: "rule engine", note: "cuts storeys into apartments of a mix; written for the project, runs in the browser" },
            { label: "Apartment Archive", value: "1,762 interiors", note: "designed to written briefs; each checked by the plan rules and the Furnisher before it entered" },
            { label: "Furnisher", value: "rule engine", note: "the furnishing test of a housing guideline as a program: which pieces fit, and where" },
            { label: "Layout Generator", value: "learned model", note: "draws a room layout for an outline; learned from a manually cleaned subset of Swiss Dwellings" },
            { label: "Structure Check", value: "learned model", note: "13.9 million parameters; learned from finite element results of synthetic timber wall-and-slab structures" },
          ]} />
        </>
      ),
    },
    {
      title: "How to read the result",
      body: (
        <HowSplit figure={<FigWalls />}>
          <ul className="st-how-list">
            <li>A wall or slab cell from oat to clay carries: the darker, the more of its capacity it uses (the ramp ends at 0.95).</li>
            <li>A hollow wall carries nothing: it can be built as a light partition.</li>
            <li>Above 1.0 a spot is over the limit; the plan hatches it and the Walls panel names where it is.</li>
            <li>The step bar shows which steps are current; Run brings the rest up to date in order.</li>
          </ul>
        </HowSplit>
      ),
    },
    {
      title: "Limits",
      body: (
        <CannotDo items={[
          { title: "Only slab-like buildings", text: "One outline for every storey, a rectangle or an L, and at most 5 storeys. Over 19.4 × 59.4 m (the structure model's raster) the floors are planned but the structure is not checked." },
          { title: "Only buildings in Berlin", text: "The site picker knows one city model; anywhere else the building is drawn by hand." },
          { title: "Not every apartment gets an interior", text: "An outline the archive has no interior for stays empty unless the layout model is allowed; its layout may break a rule, and the log says which." },
          { title: "No structural proof", text: "The structure model sees walls as grid lines, without openings, thickness or loads; its numbers compare designs. An engineer checks the building." },
          { title: "One storey height", text: "Every storey is 2.8 m high; the studio does not change it yet." },
        ]} />
      ),
    },
  ],
  sources: [
    // the studio's own paper (Rooftop Chess) and the project's published paper on the cross-scale method, from ui's
    // PROJECT_LINKS (one source for their titles and addresses)
    ...PROJECT_LINKS.filter((l) => l.kind === "paper" && (l.title.startsWith("Rooftop Chess") || l.state === "live")),
    ...STUDIO_LINKS,
  ],
};
