// The Apartment Mix's "How it works" page: inputs and outputs drawn, the subdivision step by step, the rules, the
// scoring, the origin and the limits, on ui's detailed page (HowPage) and its parts. Every drawing is one real run of the
// engine on the start building (how/data.json, written by scripts/howdata.ts). Sources: README.md, "How it works".
import type { ReactNode } from "react";
import {
  CannotDo, FactsTable, HowFacts, HowFigure, HowFigureRow, HowSketch, HowSub, HowText, IoFigure, SketchArrow, SketchDim, SketchStack, Walkthrough, MEASURE_RAMP, utilColour, UTIL_OVER,
} from "@spatialtimber/ui";
import type { HowPage, HowStage } from "@spatialtimber/ui";
import { MIX_LINKS, MIX_PAPER } from "./links";
import { Chips, FloorSketch, LoadSketch, T, TYPE_NAMES, at, data, pathOf, typeFill, typeInk } from "./how/draw";
import type { Frame, Unit, XY } from "./how/draw";

const fmt = (v: number, d = 0) => v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const b = data.building, mix = data.mix, types: any[] = data.types, sc = data.scored, best = sc.floors as { units: Unit[]; corridors: XY[][] }[];
const cols = b.columns as { id: string; x: number; y: number }[];
const colState = (id: string) => (sc.supports.served.includes(id) ? "served" as const : "unserved" as const);
const nUnits = best.reduce((s, f) => s + f.units.length, 0);

// the option the app shows first: its mix against the target (the app's Mix match: 100 - half the sum of the gaps in points)
const reached = Object.fromEntries(TYPE_NAMES.map((t) => [t, best.reduce((s, f) => s + f.units.filter((u) => u.name === t).length, 0)]));
const match = 100 - 0.5 * types.reduce((s, t) => s + Math.abs((reached[t.name] / nUnits) * 100 - t.share), 0);
const furn = sc.option.furnishable, shape = sc.option.shape, struct = sc.option.structure, W = sc.weights;
const weak = shape.weakest, weakUnit = best[weak.storey].units.find((u) => u.id === weak.unit)!;

// ---------------------------------------------------------------------------------------------------- inputs, outputs
const small: Frame = { ox: 10, oy: 34, s: 5.5 };   // the 40 m building across 220 of 240 units
const buildingIn = (
  <HowSketch label="The building: outline, two cores, eighteen columns" width={240} height={160}>
    <path d={pathOf(small, b.outline)} className="st-sk st-sk--heavy" fill="none" />
    {b.cores.map((c: XY[], i: number) => <path key={i} d={pathOf(small, c)} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />)}
    {cols.map((c) => { const [x, y] = at(small, [c.x, c.y]); return <rect key={c.id} x={x - 2.5} y={y - 2.5} width={5} height={5} fill="var(--st-ink)" />; })}
    <SketchDim x1={10} y1={110} x2={230} y2={110} label="40 m" off={-12} />
    <SketchDim x1={10} y1={34} x2={10} y2={109.6} label="13.75 m" off={-0.1} />
    <T x={120} y={22} anchor="middle">cores on one long edge</T>
  </HowSketch>
);
const storeysIn = (
  <HowSketch label="Three storeys of the same outline" width={240} height={160} grid={false}>
    <SketchStack x={14} y={96} w={96} h={40} n={b.floors} step={14} names={["a plan each", "same outline", "same cores", "same columns"]} />
  </HowSketch>
);
const mixIn = (() => {
  const x0 = 34, w = 160, lo = 20, hi = 120, X = (a: number) => x0 + ((a - lo) / (hi - lo)) * w;
  return (
    <HowSketch label="The target mix: five types, their shares and area ranges" width={240} height={160} grid={false}>
      {types.map((t, i) => { const y = 14 + i * 24; return (
        <g key={t.name}>
          <rect x={4} y={y} width={22} height={14} fill={typeFill(t.name)} /><text x={15} y={y + 10.5} textAnchor="middle" style={{ font: "600 9px var(--st-sans)", fill: typeInk(t.name) }}>{t.name}</text>
          <line x1={X(t.min)} x2={X(t.max)} y1={y + 7} y2={y + 7} stroke={typeFill(t.name)} strokeWidth={6} strokeLinecap="round" />
          <line x1={X(t.target)} x2={X(t.target)} y1={y + 1} y2={y + 13} stroke="var(--st-ink)" strokeWidth={1.4} />
          <T x={236} y={y + 10} anchor="end">{t.share} %</T>
        </g>); })}
      {[20, 60, 100].map((a) => <T key={a} x={X(a)} y={150} anchor="middle">{a} m²</T>)}
    </HowSketch>
  );
})();
const tiny: Frame = { ox: 52, oy: 8, s: 3.4 };
const optionsOut = (
  <HowSketch label="One ranked option: three floors subdivided into apartments" width={240} height={160} grid={false}>
    {best.map((fl, i) => <FloorSketch key={i} f={{ ...tiny, oy: 6 + i * 52 }} units={fl.units} corridors={fl.corridors} labels={false} />)}
  </HowSketch>
);
const columnsOut = (
  <HowSketch label="Which columns a wall stands on" width={240} height={160}>
    <FloorSketch f={{ ...small, oy: 40 }} units={best[0].units} corridors={best[0].corridors} labels={false} fill={() => "color-mix(in srgb, var(--st-ink) 6%, transparent)"} cols={cols} col={colState} />
    <rect x={14} y={136} width={6} height={6} fill="var(--st-ink)" /><T x={24} y={142}>carries a wall</T>
    <rect x={110} y={136} width={6} height={6} fill="var(--st-bg, #fff)" stroke="var(--st-ink)" /><T x={120} y={142}>no wall on it</T>
  </HowSketch>
);
const bar = (y: number, label: string, v: number, text: string) => (
  <g key={label}><T x={4} y={y + 9}>{label}</T><rect x={86} y={y} width={120} height={10} fill="color-mix(in srgb, var(--st-ink) 8%, transparent)" /><rect x={86} y={y} width={120 * v} height={10} fill={MEASURE_RAMP[Math.min(9, Math.floor(v * 10))]} /><T x={236} y={y + 9} anchor="end" ink>{text}</T></g>
);
const scoresOut = (
  <HowSketch label="Four measures per option" width={240} height={160} grid={false}>
    {bar(22, "Mix match", match / 100, fmt(match))}
    {bar(50, "Furnishable", furn.share, `${furn.yes}/${furn.apartments}`)}
    {bar(78, "Shape", shape.value, fmt(shape.value * 100))}
    {bar(106, "Structure", struct.value, fmt(struct.value * 100))}
    <T x={4} y={146}>total {sc.option.total.toFixed(2)}, the first of {data.run.options}</T>
  </HowSketch>
);

// ------------------------------------------------------------------------------------------------- the subdivision
const fig = (label: string, children: ReactNode) => <HowSketch label={label} width={400} height={200} grid={false}>{children}</HowSketch>;
const plan = (label: string, s: number, children: ReactNode, legend?: { lo: string; hi: string; colours?: string[] }) => <HowFigure label={label} metresPerPx={1 / s} legend={legend}>{children}</HowFigure>;
const big: Frame = { ox: 20, oy: 30, s: 9 };   // 40 m across 360 of 400 units

// 1 the programme
const programme = (() => {
  const wf = (mix.gross - mix.cores - mix.corridors - mix.shadow) / mix.net;
  const k = 360 / mix.gross, parts: [string, number, string][] = [["cores", mix.cores, "color-mix(in srgb, var(--st-clay) 45%, transparent)"], ["corridor", mix.corridors, "color-mix(in srgb, var(--st-ink) 18%, transparent)"], ["walls", mix.gross - mix.cores - mix.corridors - mix.shadow - mix.net, "color-mix(in srgb, var(--st-ink) 9%, transparent)"], ["net for apartments", mix.net, "color-mix(in srgb, var(--st-ink) 3%, transparent)"]];
  let x = 20;
  const units = mix.perType.flatMap((t: any) => Array.from({ length: t.count }, () => ({ name: t.name, area: t.size })));
  return { wf, figure: fig("The programme: gross area, what is taken off, and the apartments that fill the rest", <>
    <T x={20} y={22} ink>{fmt(mix.gross)} m² gross = 550 m² × {b.floors} storeys</T>
    {parts.map(([n, a, c]) => { const w = a * k, g = <g key={n}><rect x={x} y={30} width={w} height={26} fill={c} stroke="var(--st-ink)" strokeWidth={0.6} />{w > 40 ? <T x={x + 4} y={47}>{n} {fmt(a)}</T> : null}</g>; x += w; return g; })}
    <T x={20} y={72}>cores {fmt(mix.cores, 1)} · corridor allowance {fmt(mix.corridors)} · walls (÷ {wf.toFixed(3)}) · net {fmt(mix.net)} m²</T>
    <SketchArrow points={[[200, 78], [200, 96]]} />
    <T x={20} y={112} ink>{mix.units} apartments, each drawn to its area</T>
    <Chips x={20} y={120} names={units.map((u: any) => u.name)} areas={units.map((u: any) => u.area)} perM2={360 / (mix.net + mix.units * 2 * 2.6)} h={26} gap={2} />
    {mix.perType.map((t: any, i: number) => <T key={t.name} x={20 + (i % 3) * 124} y={164 + Math.floor(i / 3) * 14}>{t.count} × {t.name} at {fmt(t.size, 1)} m²</T>)}
    <T x={20} y={196}>target {types.map((t) => t.target).join(" / ")} m², trued up to fill the net area</T>
  </>) };
})();

// 2 dealing onto floors
const dealing = fig("Combination 1: the 21 apartments dealt onto three floors", <>
  {data.combos[0].floors.map((f: any, i: number) => <g key={i}>
    <T x={20} y={40 + i * 46} ink>floor {i + 1}</T>
    <Chips x={70} y={28 + i * 46} names={f.units.map((u: any) => u.name)} areas={f.units.map((u: any) => u.area)} perM2={310 / 470} h={20} />
    <T x={70} y={60 + i * 46}>{f.units.length} apartments, {fmt(f.units.reduce((s: number, u: any) => s + u.area, 0))} m² of {fmt(f.target)} m²</T>
  </g>)}
  <T x={20} y={184}>{data.combos.length} combinations are kept, each a different split of the same 21 apartments</T>
</>);

// 3 around the cores
const grouping = fig("Floor 1: which apartments share a core, and in which order", (() => {
  const g: string[][] = data.recipe.groups, area = (n: string) => mix.perType.find((t: any) => t.name === n).size;
  return <>
    <T x={20} y={20} ink>the floor's 8 apartments, largest first</T>
    <Chips x={20} y={26} names={data.recipe.units} areas={data.recipe.units.map(area)} perM2={0.62} h={18} />
    {g.map((grp, i) => { const x = 20 + i * 190; return <g key={i}>
      <rect x={x} y={64} width={170} height={20} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />
      <T x={x + 85} y={78} anchor="middle" ink>core {i + 1}</T>
      <Chips x={x} y={90} names={grp} areas={grp.map(area)} perM2={0.62} h={18} />
    </g>; })}
    <T x={20} y={128} ink>other groupings and orders of the same floor</T>
    {data.groupings.slice(1, 4).map((gg: string[][], i: number) => <g key={i}>{gg.map((grp, k) => <Chips key={k} x={20 + k * 190} y={136 + i * 16} names={grp} areas={grp.map(area)} perM2={0.42} h={11} label={false} />)}</g>)}
  </>;
})());

// 4 two ways to cut the floor
const af = data.methods.apartmentsFirst, fr = data.methods.fragments;
const half: Frame = { ox: 20, oy: 18, s: 6 };
const methods = plan("The same floor cut by both methods", half.s, <>
  <T x={20} y={12} ink>Apartments-first</T>
  <FloorSketch f={half} units={af.units} corridors={af.corridors} ring={(u: any) => u.violations?.length > 0} size={9} />
  <T x={292} y={40}>{af.units.filter((u: any) => u.violations?.length).length} narrow 1r fail</T><T x={292} y={54}>the facade rule</T><T x={292} y={68}>(ringed)</T>
  <T x={20} y={112} ink>Fragments</T>
  <FloorSketch f={{ ...half, oy: 116 }} units={fr.units} corridors={fr.corridors} size={9} />
  <T x={292} y={150}>every apartment</T><T x={292} y={164}>passes</T>
</>);

// 5 buildings: floors paired, walls snapped to the columns
const stack: Frame = { ox: 20, oy: 8, s: 4.4 };
const snapped = plan("The option ranked first: three floors, the walls snapped to the columns", stack.s, <>
  {best.map((fl, i) => <g key={i}><FloorSketch f={{ ...stack, ox: 20 + (i % 2) * 190, oy: 14 + Math.floor(i / 2) * 82 }} units={fl.units} corridors={fl.corridors} cols={cols} col={colState} size={7} /><T x={20 + (i % 2) * 190} y={10 + Math.floor(i / 2) * 82}>floor {i + 1}</T></g>)}
  <T x={210} y={110} ink>{sc.supports.served.length} of {cols.length} columns carry a wall</T>
  <T x={210} y={124}>filled: a wall of some floor stands on it</T>
  <T x={210} y={138}>hollow: free, room for a partition later</T>
  <T x={210} y={160}>{data.run.options} buildings kept here, {fmt(data.run.ms / 1000, 1)} s</T>
</>);

const subdivision: HowStage[] = [
  {
    wide: true, title: "The programme: how many, how big", by: "Procedure", figure: programme.figure,
    text: "The mix is settled before any geometry is cut. From the gross area the solver takes off the cores, an allowance for the corridor and one for the walls (6.5 % of an apartment's gross area at 30 m², rising to 11.5 % at 100 m²); the rest is the net area. It then asks how many packages of 100 apartments in the target shares fit, rounds, deals the count out by share and trues up every type's size so the apartments fill the net area exactly, each inside its range.",
    steps: ["gross = footprint × storeys", "net = (gross − cores − corridor allowance) ÷ wall factor", "apartments = round(100 × net ÷ area of 100 apartments in the mix)", "count per type: largest remainder of its share", "size per type: the target, trued up to fill the net, clamped to its range"],
    measured: [{ label: "Net area", value: `${fmt(mix.net)} m²`, note: `of ${fmt(mix.gross)} m² gross` }, { label: "Apartments", value: `${mix.units}`, note: mix.perType.map((t: any) => `${t.count} ${t.name}`).join(", ") }, { label: "Sizes", value: mix.perType.map((t: any) => fmt(t.size)).join(" / ") + " m²", note: `target ${types.map((t) => t.target).join(" / ")}` }],
  },
  {
    wide: true, title: "Dealing the apartments onto floors", by: "Procedure", figure: dealing,
    text: "The list is dealt onto the floors by three rules, ten times in all; splits that put the same apartments on the same floors count once. A floor is kept only when its apartments can fill it: their smallest sizes fit its net area and their largest cover it. Otherwise apartments are moved or swapped between floors. Each floor's sizes are then trued up to its net area. The building's mix never changes, only which floor holds what.",
    steps: [
      "balanced: largest, smallest, next largest, next smallest, each onto the emptiest floor",
      "clustered: the two largest together on one floor, the rest smallest first",
      "staggered, 8 fixed seeds: one large apartment per floor, the rest shuffled, each onto the emptier of two floors drawn",
      "repair: move or swap apartments until every floor can be filled, then true up its sizes",
    ],
    measured: [{ label: "Combinations kept", value: `${data.combos.length}`, note: "the engine keeps up to six" }],
  },
  {
    wide: true, title: "Around each core, in an order", by: "Procedure", figure: grouping,
    text: "On every floor each apartment is served by exactly one core. The engine tries several groupings (which apartments share a core) and several orders (which one comes first around it). Big apartments suit the building's ends, small ones sit opposite the cores. A grouping whose end apartment could not span the building's depth is dropped before any geometry is cut.",
    measured: [{ label: "Per floor", value: "up to 8 groupings × 8 orders" }, { label: "Candidate floors", value: "2,136", note: "for this building, both methods counted" }],
  },
  {
    wide: true, title: "Cutting each floor, two ways", by: "Procedure", figure: methods, steps: [
      "Apartments-first: the two rows either side of the corridor line, apartments fitted along the facade",
      "Fragments: one piece per core, cut in 0.625 m stripes around it",
      "both: every apartment on the grid, reachable from a core, a corridor or a lobby",
      "both: the floor scored on missing apartments, broken rules, area drift, extra corners, the largest at an end",
    ],
    text: "Every candidate floor is cut by both methods, Apartments-first (freeform in the code) and Fragments. The figure shows the same eight apartments around the same two cores, cut both ways. Here Apartments-first leaves two 1-room apartments only 3.75 m wide and 7.5 m deep, which the facade rule does not accept; Fragments places all eight. The best five orders per grouping and five groupings per floor are kept, from both methods, and identical geometry counts once.",
  },
  {
    wide: true, title: "Whole buildings, walls on the columns", by: "Procedure", figure: snapped, steps: [
      "per floor group, the eight best plans of each floor are paired into buildings",
      "the thirty best are snapped to the columns, all floors together (up to 64 while few are clean)",
      "snap: slide a wall up to 3 squares, swap two neighbours, or zig-zag the wall's facade part",
      "score: +40 per wall too close to a column to reach it, +4 per column without a wall, +15 per repeated piece",
      "the 25 best buildings per floor group are kept: up to 125 options",
    ],
    text: "Floors are tied together by the mix and by the columns, so whole buildings are ranked. A column is served once a wall of any floor stands on it. A building with a wall too close to a column to snap (it would leave no room for a partition) or with an apartment short of facade is not offered while any building avoids them. With \"same floors\" on the Generate button one plan is repeated on every storey instead: up to 18 mixes for a single floor are tried, the nearest to the target first, a column then needs a wall of that one plan, and the mix is met by one floor alone, so it is met worse.",
    measured: [{ label: "Options here", value: `${data.run.options}`, note: `in ${fmt(data.run.ms / 1000, 1)} s on a desktop` }, { label: "Columns served", value: `${sc.supports.served.length} of ${cols.length}`, note: "the option ranked first by the scores" }],
  },
];

// ------------------------------------------------------------------------------------------------- the rules
// one scale in all six: a grid square (0.625 m) is 8 units; the facade is the heavy line
const G = 8;
const Apt = ({ x, y, w, h, t, ring }: { x: number; y: number; w: number; h: number; t: string; ring?: boolean }) =>
  <g><rect x={x} y={y} width={w * G} height={h * G} fill={typeFill(t)} stroke={ring ? "var(--st-clay)" : "var(--st-bg, #fff)"} strokeWidth={ring ? 2 : 1} strokeDasharray={ring ? "4 3" : undefined} />
    <text x={x + (w * G) / 2} y={y + (h * G) / 2 + 3} textAnchor="middle" style={{ font: "600 9px var(--st-sans)", fill: typeInk(t) }}>{t}</text></g>;
const Facade = ({ x1, x2, y }: { x1: number; x2: number; y: number }) => <line x1={x1} x2={x2} y1={y} y2={y} stroke="var(--st-ink)" strokeWidth={2.4} />;
const corridorFill = "color-mix(in srgb, var(--st-ink) 16%, transparent)";
const rules = [
  { caption: "No room-deep part narrower than 6 squares, 3.75 m. An apartment with windows on two sides is at least 7 squares, 4.375 m, wide.", figure: (
    <HowSketch label="Minimum width" width={240} height={160}>
      <Apt x={32} y={24} w={6} h={12} t="1r" /><Facade x1={32} x2={80} y={24} />
      <Apt x={136} y={24} w={7} h={12} t="2r" /><Facade x1={136} x2={192} y={24} /><Facade x1={136} x2={192} y={120} />
      <SketchDim x1={32} y1={120} x2={80} y2={120} label="3.75 m" off={-12} /><SketchDim x1={136} y1={120} x2={192} y2={120} label="4.375 m" off={-20} />
      <T x={32} y={16}>one side</T><T x={136} y={16}>two sides</T>
    </HowSketch>) },
  { caption: "Straight facade for every room with a window: 4 squares (2.5 m) a room, and one square to spare on a single run. A 3-room apartment needs 13 squares, 8.125 m.", figure: (
    <HowSketch label="Facade per room" width={240} height={160}>
      <Apt x={16} y={30} w={13} h={11} t="3r" /><Facade x1={16} x2={16 + 13 * G} y={30} />
      {[0, 1, 2].map((i) => <g key={i}><line x1={16 + (i + 1) * 4 * G} x2={16 + (i + 1) * 4 * G} y1={24} y2={36} stroke="var(--st-ink)" /><T x={16 + i * 4 * G + 2 * G} y={22} anchor="middle">room</T></g>)}
      <T x={16 + 12.5 * G} y={22} anchor="middle">+1</T>
      <SketchDim x1={16} y1={118} x2={16 + 13 * G} y2={118} label="13 squares, 8.125 m" off={-12} />
    </HowSketch>) },
  { caption: "A 1-room apartment narrower than 7 squares must be at least 14 squares, 8.75 m, deep. Here, 6 wide and 12 deep: refused (dashed).", figure: (
    <HowSketch label="The narrow 1-room rule" width={240} height={160}>
      <Apt x={40} y={20} w={6} h={14} t="1r" /><Facade x1={40} x2={88} y={20} />
      <SketchDim x1={40} y1={20} x2={40} y2={132} label="8.75 m" off={-12} />
      <Apt x={140} y={20} w={6} h={12} t="1r" ring /><Facade x1={140} x2={188} y={20} />
      <SketchDim x1={188} y1={20} x2={188} y2={116} label="7.5 m" off={12} />
    </HowSketch>) },
  { caption: "Every apartment is reached from a core, a corridor or a lobby: its door (clay) sits on one of them.", figure: (
    <HowSketch label="Every apartment reachable" width={240} height={160}>
      <rect x={16} y={88} width={208} height={2 * G + 4} fill={corridorFill} /><T x={20} y={101}>corridor</T>
      <rect x={96} y={88} width={40} height={56} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" /><T x={116} y={124} anchor="middle" ink>core</T>
      <Apt x={16} y={16} w={9} h={9} t="2r" /><Apt x={88} y={16} w={8} h={9} t="1r" /><Apt x={152} y={16} w={9} h={9} t="3r" />
      {[[50, 88], [120, 88], [190, 88]].map(([x, y], i) => <line key={i} x1={x - 6} x2={x + 6} y1={y} y2={y} stroke="var(--st-clay)" strokeWidth={4} />)}
      <Facade x1={16} x2={224} y={16} />
    </HowSketch>) },
  { caption: "A corridor stops 3 squares into the last apartment it serves; the rest of its strip belongs to that apartment.", figure: (
    <HowSketch label="Where a corridor ends" width={240} height={160}>
      <Apt x={16} y={24} w={12} h={8} t="2r" /><Apt x={112} y={24} w={14} h={8} t="4r" />
      <rect x={16} y={88} width={96 + 3 * G} height={3 * G} fill={corridorFill} />
      <rect x={112 + 3 * G} y={88} width={11 * G} height={3 * G} fill={typeFill("4r")} opacity={0.7} />
      <line x1={112 + 3 * G} x2={112 + 3 * G} y1={84} y2={116} stroke="var(--st-ink)" strokeWidth={1.4} />
      <SketchDim x1={112} y1={112} x2={112 + 3 * G} y2={112} label="3 squares" off={-12} /><T x={20} y={104}>corridor</T>
    </HowSketch>) },
  { caption: "Where the band beyond the cores would be deeper than 8.75 m, the corridor runs in front of the cores, 3 squares (1.875 m) wide, and that band gets less deep.", figure: (
    <HowSketch label="Middle corridor in a deep building" width={240} height={160}>
      <rect x={16} y={12} width={208} height={136} fill="none" stroke="var(--st-ink)" strokeWidth={1.4} />
      <rect x={56} y={12} width={8 * G} height={10 * G} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />
      <rect x={16} y={92} width={208} height={3 * G} fill={corridorFill} /><T x={140} y={108}>corridor</T>
      <SketchDim x1={224} y1={116} x2={224} y2={148} label="band" off={-8} /><T x={20} y={140}>less deep band of apartments</T>
    </HowSketch>) },
];

// ------------------------------------------------------------------------------------------------- the scores

const mixFig = fig("The reached mix against the target", <>
  {types.map((t, i) => { const y = 24 + i * 30, r = (reached[t.name] / nUnits) * 100; return <g key={t.name}>
    <rect x={20} y={y} width={22} height={18} fill={typeFill(t.name)} /><text x={31} y={y + 13} textAnchor="middle" style={{ font: "600 10px var(--st-sans)", fill: typeInk(t.name) }}>{t.name}</text>
    <rect x={54} y={y + 2} width={t.share * 3.6} height={6} fill="color-mix(in srgb, var(--st-ink) 22%, transparent)" /><rect x={54} y={y + 10} width={r * 3.6} height={6} fill={typeFill(t.name)} />
    <T x={380} y={y + 13} anchor="end">target {t.share} % · reached {fmt(r, 1)} % ({reached[t.name]})</T></g>; })}
  <T x={20} y={186} ink>Mix match {fmt(match)} = 100 − ½ × the sum of the gaps in points</T>
</>);
const furnFig = plan("Furnishable: each apartment of the option checked against the archive", 4.4, <>
  {best.map((fl, i) => <FloorSketch key={i} f={{ ox: 20 + (i % 2) * 190, oy: 10 + Math.floor(i / 2) * 82, s: 4.4 }} units={fl.units} labels={false}
    fill={(u) => { const v = furn.not_yes.find((x: any) => x.storey === i && x.unit === u.id)?.verdict ?? "yes"; return v === "yes" ? MEASURE_RAMP[9] : v === "maybe" ? MEASURE_RAMP[5] : MEASURE_RAMP[0]; }} />)}
  <T x={210} y={110} ink>{furn.yes} fit, {furn.maybe} maybe, {furn.none} none</T>
  <T x={210} y={126}>({furn.yes} + ½ × {furn.maybe}) ÷ {furn.apartments} = {furn.share.toFixed(3)}</T>
</>, { lo: "none", hi: "fits" });
const weakFig = (() => {
  const xs = weakUnit.ring.map((p) => p[0]), ys = weakUnit.ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), s = Math.min(220 / (x1 - x0), 150 / (y1 - y0));
  const f: Frame = { ox: 30 - (x0 + 20) * s, oy: 20 - (3.75 - y1) * s, s };
  const [bx, by] = at(f, [x0, y1]);
  const corners = weakUnit.ring.length - (weakUnit.ring[0][0] === weakUnit.ring[weakUnit.ring.length - 1][0] && weakUnit.ring[0][1] === weakUnit.ring[weakUnit.ring.length - 1][1] ? 1 : 0);
  return { corners, figure: plan(`Shape: the weakest apartment of the option, a ${weak.type} on floor ${weak.storey + 1}`, s, <>
    <rect x={bx} y={by} width={(x1 - x0) * s} height={(y1 - y0) * s} fill="none" className="st-sk st-sk--dash" />
    <path d={pathOf(f, weakUnit.ring)} fill={typeFill(weakUnit.name)} stroke="var(--st-ink)" strokeWidth={1.5} />
    <T x={262} y={40} ink>compact {weak.compact.toFixed(2)}</T><T x={262} y={54}>area ÷ box (dashed)</T>
    <T x={262} y={76} ink>corners {weak.corners.toFixed(2)}</T><T x={262} y={90}>4 ÷ {corners} corners</T>
    <T x={262} y={112} ink>facade {weak.facade.toFixed(2)}</T><T x={262} y={126}>rooms held ÷ rooms</T>
    <T x={262} y={148} ink>depth {weak.depth.toFixed(2)}</T><T x={262} y={162}>8.75 m ÷ depth</T>
    <T x={262} y={186} ink>mean {weak.value.toFixed(2)}</T>
  </>) };
})();
const loadLevel = (() => { let k = 0, m = -1; sc.load.storeys.forEach((st: any, i: number) => { const n = st.slab.filter((c: any) => c[2] > 1).length; if (n > m) { m = n; k = i; } }); return k; })();
const loadFig = plan(`Structure: the load of slab level ${loadLevel}, cell by cell`, big.s, <>
  <LoadSketch f={big} cells={sc.load.storeys[loadLevel].slab} walls={sc.load.storeys[loadLevel].walls} />
  <T x={20} y={176}>highest load {fmt(sc.load.measures.max_util * 100)} %, typical high load (99th percentile) {fmt(sc.load.measures.p99_util * 100)} %</T>
</>, { lo: "0", hi: "over 100 %", colours: [utilColour(0), utilColour(0.25), utilColour(0.5), utilColour(0.75), utilColour(1), UTIL_OVER] });
const totalFig = fig("The total: a weighted mean of the three scores", (() => {
  const parts: [string, number, number][] = [["furnishable", W.furnishable, furn.share], ["shape", W.shape, shape.value], ["structure", W.structure, struct.value]];
  let x = 20;
  return <>
    {parts.map(([n, w, v]) => { const g = <g key={n}><rect x={x} y={40} width={w * 360} height={30} fill="color-mix(in srgb, var(--st-ink) 8%, transparent)" stroke="var(--st-ink)" strokeWidth={0.6} /><rect x={x} y={40} width={w * 360 * v} height={30} fill={MEASURE_RAMP[Math.min(9, Math.floor(v * 10))]} /><T x={x + 4} y={34}>{n} × {w}</T><T x={x + 4} y={88}>{v.toFixed(3)}</T></g>; x += w * 360; return g; })}
    <T x={20} y={122} ink>{parts.map(([, w, v]) => `${w} × ${v.toFixed(3)}`).join(" + ")} = {sc.option.total.toFixed(3)}</T>
    <T x={20} y={142}>the options are sorted by this total, the engine's own score breaks ties</T>
    <T x={20} y={162}>Mix match is shown beside it, not part of it</T>
  </>;
})());

const scoring: HowStage[] = [
  { wide: true, title: "Mix match", by: "This app", figure: mixFig, text: "How close the counts per type come to the target shares: 100 minus half the sum of the gaps in percentage points. 80 would mean a fifth of the apartments would have to change type. Computed in the page; the engine aims at the mix already, so most options score above 85." },
  { wide: true, title: "Furnishable", by: "stc, the project's archive", figure: furnFig, text: "For every apartment the project's archive of accepted furnished interiors is searched: an interior that complies on this apartment's own outline and that the archive's fitting would place on it (fits), only one for the same outline and type (maybe, counts half), or none. Run by the shared library stc in this app's own Python worker." },
  { wide: true, title: "Shape", by: "stc", figure: weakFig.figure, text: "Every apartment's outline is read on the 0.625 m grid and given four parts from 0 to 1: compact (its area over its bounding box), corners (4 over its corners), facade (rooms with a window its straight facade can hold, against the rooms it needs) and depth (1 with windows on two sides, otherwise 8.75 m over its depth). Its value is their mean; the option's is the mean over its apartments.", measured: [{ label: "This option", value: shape.value.toFixed(3), note: `compact ${shape.parts.compact.toFixed(2)}, corners ${shape.parts.corners.toFixed(2)}, facade ${shape.parts.facade.toFixed(2)}, depth ${shape.parts.depth.toFixed(2)}` }] },
  { wide: true, title: "Structure", by: "Learned model", figure: loadFig, text: "The bare subdivision, every apartment wall and no interior, is read by FEM_Surrogate, a neural network of 13.9 million parameters trained to stand in for a finite-element analysis of a timber slab on its walls and columns. It is loaded once on the graphics card by the shared structure service. The score is 1 up to a utilisation of 100 % and 1 over the utilisation above it, the mean of the highest and the typical high load.", measured: [{ label: "This option", value: struct.value.toFixed(3), note: "from the service's options route; the figure is its building route, the same model" }] },
  { wide: true, title: "The total", by: "stc", figure: totalFig, text: "The weighted mean of the scores there are: furnishable 0.6, shape 0.25, structure 0.15. When a service does not answer, its score is left out and the others carry the weight. The engine itself knows none of these scores: its own ranking counts only columns, repeated pieces and broken rules." },
];

// ------------------------------------------------------------------------------------------------- the page
export const MIX_HOW: HowPage = {
  headline: "Floor plans subdivided into apartments for a target mix",
  kind: "Procedure",
  lead: "You give a building (its outline, stair cores, support columns and storeys) and a target mix of apartment types. A procedure, not a trained model, works out how many apartments of which size fit, deals them onto floors and around cores, cuts every floor many ways by two methods, ties the floors into whole buildings with walls on the columns, and ranks them. Three scores from the project's other tools then sort the options.",
  sections: [
    { title: "What it does", body: <>
      <HowText>The Apartment Mix answers an early design question: with this building and this mix, which apartments fit, and how could each floor be divided? It does not draw one plan but a ranked catalogue of whole buildings, so the trade-offs between the mix, the shapes and the structure can be compared. Everything below is one real run on the building the app opens with.</HowText>
      <HowFacts facts={[{ value: `${mix.units}`, label: "apartments planned for the start building" }, { value: "2,136", label: "candidate floor plans cut" }, { value: `${data.run.options}`, label: "whole buildings ranked" }, { value: `${fmt(data.run.ms / 1000)} s`, label: "for the whole search, one run on a desktop" }]} />
    </> },
    { title: "Inputs and outputs", body: <IoFigure
      inputs={[
        { title: "Building", caption: "The outline on a 0.625 m grid, stair cores cut out of it, support columns on the facades.", drawing: buildingIn, facts: [{ label: "Here", value: "40 × 13.75 m" }, { label: "Cores", value: "2 · stair round a lift, 5 × 6.25 m" }, { label: "Columns", value: `${cols.length}, 6.25 m span` }] },
        { title: "Storeys", caption: "One outline, repeated on every floor; each floor gets its own plan.", drawing: storeysIn, facts: [{ label: "Here", value: `${b.floors}` }, { label: "In this app", value: "1 to 6" }] },
        { title: "Target mix", caption: "Per type a share, an area range and a target size. Also: apartments per core, corridor width.", drawing: mixIn, facts: [{ label: "Shares", value: types.map((t) => t.share).join(" / ") + " %" }, { label: "Apartments per core", value: `${b.program.apartmentsPerCore}` }, { label: "Corridor", value: `${b.program.corridorWidth} m` }] },
      ]}
      engine={{ kind: "Procedure", title: "Apartment mix generator", detail: "programme solver, two placement methods, column snap", facts: [{ label: "Code", value: "TypeScript, about 9,800 lines" }, { label: "Runs", value: "in the page, a Web Worker" }, { label: "Trained", value: "nothing: rules and search" }] }}
      outputs={[
        { title: "Ranked buildings", caption: "Up to 125 whole buildings, every floor divided into apartments and corridors, doors on the corridor.", drawing: optionsOut },
        { title: "Column coverage", caption: "Per option which columns a wall stands on and which stay free for a later partition.", drawing: columnsOut },
        { title: "Scores", caption: "Mix match from the page; furnishable, shape and structure from the project's services.", drawing: scoresOut },
      ]} /> },
    { title: "The subdivision, step by step", short: "Step by step", note: "one real run", body: <>
      <HowText>Programme first, geometry second: the list of apartments is fixed before a single wall is placed, then searched for floor plans that hold it. The search runs at three independent levels, which apartments on which floor, which around which core, and in which order, and cuts every candidate twice.</HowText>
      <Walkthrough stages={subdivision} />
    </> },
    { title: "The rules every floor keeps", short: "The rules", body: <>
      <HowText>Both methods cut on the 0.625 m grid of the timber structure and keep the same rules. A floor that breaks one is scored down; a building with an apartment short of facade is not offered while another avoids it.</HowText>
      <HowFigureRow items={rules} />
    </> },
    { title: "How the options are scored", short: "Scoring", note: "three services, one page", body: <>
      <HowText>The engine ranks by its own rules. The app then asks the project's other tools about every option and sorts by their verdict. The figures show the option that comes first.</HowText>
      <Walkthrough stages={scoring} />
    </> },
    { title: "Where it comes from", body: <>
      <HowText>The project first meant a neural network to divide floors into apartments as well. Because the task proved too complex for one network, and floors that differ from one another more so, the subdivision became a procedure that works reliably, and the learned floor plan model was left the walls inside the apartments it outlines. The method builds on earlier work by the author in the research project DigiWo.</HowText>
      <HowText>It began in early 2025 as a script that turned a floor area and a mix into a list of apartments with sizes, for quick feasibility checks; the type sizes and ranges follow the HOWOGE guideline for municipal housing, and they are still the defaults. In 2025 it grew into a Grasshopper definition with Python components: the list packed onto floors by Best-Fit Decreasing (the largest apartment first, onto the floor whose remaining area is the smallest that still holds it), a uniform true-up of each floor, a distributor that groups the apartments around the cores by several strategies, and the floor cut into 0.625 m stripes added up to each apartment's area. A specification then fixed what any reimplementation must do, in three separable parts: a programme solver, a layout engine and a layer for variants and reporting. In autumn 2026 it was rebuilt to that boundary as the web engine used here, its scope fixed to slab buildings.</HowText>
      <HowText>The facade rule and the middle corridor were added on 2026-11-24, after deep buildings had produced apartments no interior could be designed for. The generator is the first stage of the pipeline described in the paper “Rooftop Chess: Automated Design of Mixed Housing Vertical Extensions”, accepted for CAADRIA 2027.</HowText>
    </> },
    { title: "Limits", body: <>
      <FactsTable rows={[
        { label: "Grid", value: "0.625 m", note: "every wall and column on it" },
        { label: "Narrowest part", value: "3.75 m", note: "4.375 m with windows on two sides" },
        { label: "Facade per room", value: "2.5 m", note: "one square to spare on a single run" },
        { label: "Storeys", value: "1 to 6", note: "in this app" },
        { label: "Cores", value: "up to 4", note: "in this app; on the long edge of a bar, on the inner edges of an L" },
        { label: "Outlines", value: "bar or L", note: "an L is cut at its inner corner into two bars; a core against the cut can serve both" },
        { label: "Options", value: "up to 125", note: "5 floor groups × 25 buildings" },
      ]} />
      <CannotDo items={[
        { title: "Any outline", text: "It plans a bar, or an L as two bars cut at the inner corner (only the Apartments-first method; each leg needs a core of its own, or a core against the cut that serves both). U, T, courtyard or turned outlines are outside what it was built for." },
        { title: "Different floors", text: "Every storey has the same outline; set-backs, a different ground floor or a roof storey are not modelled." },
        { title: "Interior walls on columns", text: "The snap moves only walls that reach the facade; interior walls and the split between the two rows stay where they were cut." },
        { title: "Structure while cutting", text: "The engine places walls by rules and the column snap; the structural load is measured afterwards, not optimised." },
        { title: "Always a complete floor", text: "Some Apartments-first plans have been found to leave small parts of the floor to no apartment; this is open with the engine's author." },
        { title: "The best possible plan", text: "It is a heuristic search: it finds many good plans and ranks them, it does not prove that a better one does not exist." },
      ]} />
    </> },
  ],
  sources: [...MIX_LINKS, MIX_PAPER],
};
