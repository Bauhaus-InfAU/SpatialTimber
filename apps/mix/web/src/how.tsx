// The Apartment Mix's "How it works" page: inputs and outputs drawn, the subdivision step by step, the rules, the
// scoring, the origin and the limits, on ui's detailed page (HowPage) and its parts. Every drawing is one real run of the
// engine on the start building (how/data.json, written by scripts/howdata.ts). Sources: README.md, "How it works".
// One document per language (ui APP_RULES 31): `build` makes it from the words in howTexts.ts, the labels in the
// drawings included; MIX_HOW is the English one, MIX_HOW_DE the German. `kind` and the `by` of ui's own kinds stay
// English here: ui shows them in the language in force.
import type { ReactNode } from "react";
import {
  CannotDo, FactsTable, HowFacts, HowFigure, HowFigureRow, HowSketch, HowSub, HowText, IoFigure, SketchArrow, SketchDim, SketchStack, Walkthrough, MEASURE_RAMP, utilColour, UTIL_OVER,
  aptType, num, textsIn, unit,
} from "@spatialtimber/ui";
import type { HowPage, HowStage, Lang } from "@spatialtimber/ui";
import { MIX_LINKS, MIX_PAPER } from "./links";
import { Chips, FloorSketch, LoadSketch, T, TYPE_NAMES, at, data, pathOf, typeFill, typeInk } from "./how/draw";
import type { Frame, Unit, XY } from "./how/draw";
import { H } from "./howTexts";
import { furnCounts, verdictsOf } from "../../server/scores";

void HowSub;

const b = data.building, mix = data.mix, types: any[] = data.types, sc = data.scored, best = sc.floors as { units: Unit[]; corridors: XY[][] }[];
const cols = b.columns as { id: string; x: number; y: number }[];
const colState = (id: string) => (sc.supports.served.includes(id) ? "served" as const : "unserved" as const);
const nUnits = best.reduce((s, f) => s + f.units.length, 0);

// the option the app shows first: its mix against the target (the app's Mix match: 100 - half the sum of the gaps in points)
const reached = Object.fromEntries(TYPE_NAMES.map((t) => [t, best.reduce((s, f) => s + f.units.filter((u) => u.name === t).length, 0)]));
const match = 100 - 0.5 * types.reduce((s, t) => s + Math.abs((reached[t.name] / nUnits) * 100 - t.share), 0);
const furn = sc.option.furnishable, fc = furnCounts(furn), verdict = verdictsOf(sc.option), shape = sc.option.shape, struct = sc.option.structure, W = sc.weights;
const weak = shape.weakest, weakUnit = best[weak.storey].units.find((u) => u.id === weak.unit)!;
const loadLevel = (() => { let k = 0, m = -1; sc.load.storeys.forEach((st: any, i: number) => { const n = st.slab.filter((c: any) => c[2] > 1).length; if (n > m) { m = n; k = i; } }); return k; })();

function build(l: Lang): HowPage {
  const t = textsIn(H, l);
  const fmt = (v: number, d = 0) => num(v, d, l), m = (v: number, d = 0) => unit(v, d, "m", l), ty = (n: string) => aptType(n, l);
  const typeFont = (px: number) => ({ font: `600 ${l === "de" ? px - 1.5 : px}px var(--st-sans)` });

  // -------------------------------------------------------------------------------------------------- inputs, outputs
  const small: Frame = { ox: 10, oy: 34, s: 5.5 };   // the 40 m building across 220 of 240 units
  const buildingIn = (
    <HowSketch label={t.inBuildingLabel} width={240} height={160}>
      <path d={pathOf(small, b.outline)} className="st-sk st-sk--heavy" fill="none" />
      {b.cores.map((c: XY[], i: number) => <path key={i} d={pathOf(small, c)} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />)}
      {cols.map((c) => { const [x, y] = at(small, [c.x, c.y]); return <rect key={c.id} x={x - 2.5} y={y - 2.5} width={5} height={5} fill="var(--st-ink)" />; })}
      <SketchDim x1={10} y1={110} x2={230} y2={110} label={m(40)} off={-12} />
      <SketchDim x1={10} y1={34} x2={10} y2={109.6} label={m(13.75, 2)} off={-0.1} />
      <T x={120} y={22} anchor="middle">{t.inCoresEdge}</T>
    </HowSketch>
  );
  const storeysIn = (
    <HowSketch label={t.inStoreysLabel} width={240} height={160} grid={false}>
      <SketchStack x={14} y={96} w={96} h={40} n={b.floors} step={14} names={[t.stackPlan, t.stackOutline, t.stackCores, t.stackColumns]} />
    </HowSketch>
  );
  const mixIn = (() => {
    const x0 = 34, w = 160, lo = 20, hi = 120, X = (a: number) => x0 + ((a - lo) / (hi - lo)) * w;
    return (
      <HowSketch label={t.inMixLabel} width={240} height={160} grid={false}>
        {types.map((tp, i) => { const y = 14 + i * 24; return (
          <g key={tp.name}>
            <rect x={4} y={y} width={22} height={14} fill={typeFill(tp.name)} /><text x={15} y={y + 10.5} textAnchor="middle" style={{ ...typeFont(9), fill: typeInk(tp.name) }}>{ty(tp.name)}</text>
            <line x1={X(tp.min)} x2={X(tp.max)} y1={y + 7} y2={y + 7} stroke={typeFill(tp.name)} strokeWidth={6} strokeLinecap="round" />
            <line x1={X(tp.target)} x2={X(tp.target)} y1={y + 1} y2={y + 13} stroke="var(--st-ink)" strokeWidth={1.4} />
            <T x={236} y={y + 10} anchor="end">{tp.share} %</T>
          </g>); })}
        {[20, 60, 100].map((a) => <T key={a} x={X(a)} y={150} anchor="middle">{a} m²</T>)}
      </HowSketch>
    );
  })();
  const tiny: Frame = { ox: 52, oy: 8, s: 3.4 };
  const optionsOut = (
    <HowSketch label={t.outOptionLabel} width={240} height={160} grid={false}>
      {best.map((fl, i) => <FloorSketch key={i} f={{ ...tiny, oy: 6 + i * 52 }} units={fl.units} corridors={fl.corridors} labels={false} />)}
    </HowSketch>
  );
  const columnsOut = (
    <HowSketch label={t.outColumnsLabel} width={240} height={160}>
      <FloorSketch f={{ ...small, oy: 40 }} units={best[0].units} corridors={best[0].corridors} labels={false} fill={() => "color-mix(in srgb, var(--st-ink) 6%, transparent)"} cols={cols} col={colState} />
      <rect x={14} y={136} width={6} height={6} fill="var(--st-ink)" /><T x={24} y={142}>{t.colCarries}</T>
      <rect x={110} y={136} width={6} height={6} fill="var(--st-bg, #fff)" stroke="var(--st-ink)" /><T x={120} y={142}>{t.colFree}</T>
    </HowSketch>
  );
  const bar = (y: number, label: string, v: number, text: string) => (
    <g key={label}><T x={4} y={y + 9}>{label}</T><rect x={86} y={y} width={120} height={10} fill="color-mix(in srgb, var(--st-ink) 8%, transparent)" /><rect x={86} y={y} width={120 * v} height={10} fill={MEASURE_RAMP[Math.min(9, Math.floor(v * 10))]} /><T x={236} y={y + 9} anchor="end" ink>{text}</T></g>
  );
  const scoresOut = (
    <HowSketch label={t.outScoresLabel} width={240} height={160} grid={false}>
      {bar(22, t.mMix, match / 100, fmt(match))}
      {bar(50, t.mFurn, furn.share, `${furn.yes}/${furn.apartments}`)}
      {bar(78, t.mShape, shape.value, fmt(shape.value * 100))}
      {bar(106, t.mStruct, struct.value, fmt(struct.value * 100))}
      <T x={4} y={146}>{t.outTotal(fmt(sc.option.total, 2), data.run.options)}</T>
    </HowSketch>
  );

  // ------------------------------------------------------------------------------------------------ the subdivision
  const fig = (label: string, children: ReactNode) => <HowSketch label={label} width={400} height={200} grid={false}>{children}</HowSketch>;
  const plan = (label: string, s: number, children: ReactNode, legend?: { lo: string; hi: string; colours?: string[] }) => <HowFigure label={label} metresPerPx={1 / s} legend={legend}>{children}</HowFigure>;
  const big: Frame = { ox: 20, oy: 30, s: 9 };   // 40 m across 360 of 400 units

  // 1 the programme
  const programme = (() => {
    const wf = (mix.gross - mix.cores - mix.corridors - mix.shadow) / mix.net;
    const k = 360 / mix.gross, parts: [string, number, string][] = [[t.pCores, mix.cores, "color-mix(in srgb, var(--st-clay) 45%, transparent)"], [t.pCorridor, mix.corridors, "color-mix(in srgb, var(--st-ink) 18%, transparent)"], [t.pWalls, mix.gross - mix.cores - mix.corridors - mix.shadow - mix.net, "color-mix(in srgb, var(--st-ink) 9%, transparent)"], [t.pNet, mix.net, "color-mix(in srgb, var(--st-ink) 3%, transparent)"]];
    let x = 20;
    const units = mix.perType.flatMap((tp: any) => Array.from({ length: tp.count }, () => ({ name: tp.name, area: tp.size })));
    return { wf, figure: fig(t.progLabel, <>
      <T x={20} y={22} ink>{t.progGross(fmt(mix.gross), b.floors)}</T>
      {parts.map(([n, a, c]) => { const w = a * k, g = <g key={n}><rect x={x} y={30} width={w} height={26} fill={c} stroke="var(--st-ink)" strokeWidth={0.6} />{w > (l === "de" ? 60 : 40) ? <T x={x + 4} y={47}>{n} {fmt(a)}</T> : null}</g>; x += w; return g; })}
      <T x={20} y={72}>{t.progParts(fmt(mix.cores, 1), fmt(mix.corridors), fmt(wf, 3), fmt(mix.net))}</T>
      <SketchArrow points={[[200, 78], [200, 96]]} />
      <T x={20} y={112} ink>{t.progApts(mix.units)}</T>
      <Chips x={20} y={120} names={units.map((u: any) => u.name)} areas={units.map((u: any) => u.area)} perM2={360 / (mix.net + mix.units * 2 * 2.6)} h={26} gap={2} name={ty} />
      {mix.perType.map((tp: any, i: number) => <T key={tp.name} x={20 + (i % 3) * 124} y={164 + Math.floor(i / 3) * 14}>{t.progType(tp.count, ty(tp.name), fmt(tp.size, 1))}</T>)}
      <T x={20} y={196}>{t.progTarget(types.map((tp) => tp.target).join(" / "))}</T>
    </>) };
  })();

  // 2 dealing onto floors (the German floor label is longer: the chips start further right)
  const dealX = l === "de" ? 92 : 70;
  const dealing = fig(t.dealLabel, <>
    {data.combos[0].floors.map((f: any, i: number) => <g key={i}>
      <T x={20} y={40 + i * 46} ink>{t.floorN(i + 1)}</T>
      <Chips x={dealX} y={28 + i * 46} names={f.units.map((u: any) => u.name)} areas={f.units.map((u: any) => u.area)} perM2={(380 - dealX) / 470} h={20} name={ty} />
      <T x={dealX} y={60 + i * 46}>{t.dealFloor(f.units.length, fmt(f.units.reduce((s: number, u: any) => s + u.area, 0)), fmt(f.target))}</T>
    </g>)}
    <T x={20} y={184}>{t.dealKept(data.combos.length)}</T>
  </>);

  // 3 around the cores
  const grouping = fig(t.groupLabel, (() => {
    const g: string[][] = data.recipe.groups, area = (n: string) => mix.perType.find((tp: any) => tp.name === n).size;
    return <>
      <T x={20} y={20} ink>{t.groupFirst}</T>
      <Chips x={20} y={26} names={data.recipe.units} areas={data.recipe.units.map(area)} perM2={0.62} h={18} name={ty} />
      {g.map((grp, i) => { const x = 20 + i * 190; return <g key={i}>
        <rect x={x} y={64} width={170} height={20} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />
        <T x={x + 85} y={78} anchor="middle" ink>{t.coreN(i + 1)}</T>
        <Chips x={x} y={90} names={grp} areas={grp.map(area)} perM2={0.62} h={18} name={ty} />
      </g>; })}
      <T x={20} y={128} ink>{t.groupOther}</T>
      {data.groupings.slice(1, 4).map((gg: string[][], i: number) => <g key={i}>{gg.map((grp, k) => <Chips key={k} x={20 + k * 190} y={136 + i * 16} names={grp} areas={grp.map(area)} perM2={0.42} h={11} label={false} />)}</g>)}
    </>;
  })());

  // 4 two ways to cut the floor
  const af = data.methods.apartmentsFirst, fr = data.methods.fragments;
  const half: Frame = { ox: 20, oy: 18, s: 6 };
  const methods = plan(t.methLabel, half.s, <>
    <T x={20} y={12} ink>{t.methFree}</T>
    <FloorSketch f={half} units={af.units} corridors={af.corridors} ring={(u: any) => u.violations?.length > 0} size={9} name={ty} />
    <T x={292} y={40}>{t.methFail1(af.units.filter((u: any) => u.violations?.length).length, ty("1r"))}</T><T x={292} y={54}>{t.methFail2}</T><T x={292} y={68}>{t.methFail3}</T>{t.methFail4 ? <T x={292} y={82}>{t.methFail4}</T> : null}
    <T x={20} y={112} ink>{t.methStrips}</T>
    <FloorSketch f={{ ...half, oy: 116 }} units={fr.units} corridors={fr.corridors} size={9} name={ty} />
    <T x={292} y={150}>{t.methPass1}</T><T x={292} y={164}>{t.methPass2}</T>
  </>);

  // 5 buildings: floors paired, walls snapped to the columns
  const stack: Frame = { ox: 20, oy: 8, s: 4.4 };
  const snapped = plan(t.snapLabel, stack.s, <>
    {best.map((fl, i) => <g key={i}><FloorSketch f={{ ...stack, ox: 20 + (i % 2) * 190, oy: 14 + Math.floor(i / 2) * 82 }} units={fl.units} corridors={fl.corridors} cols={cols} col={colState} size={7} name={ty} /><T x={20 + (i % 2) * 190} y={10 + Math.floor(i / 2) * 82}>{t.floorN(i + 1)}</T></g>)}
    <T x={210} y={110} ink>{t.snapCols(sc.supports.served.length, cols.length)}</T>
    <T x={210} y={124}>{t.snapFilled}</T>
    <T x={210} y={138}>{t.snapHollow}</T>
    <T x={210} y={160}>{t.snapKept(data.run.options, fmt(data.run.ms / 1000, 1))}</T>
  </>);

  const subdivision: HowStage[] = [
    {
      wide: true, title: t.s1Title, by: "Procedure", figure: programme.figure, text: t.s1Text,
      steps: [t.s1Step1, t.s1Step2, t.s1Step3, t.s1Step4, t.s1Step5],
      measured: [{ label: t.s1Net, value: `${fmt(mix.net)} m²`, note: t.s1NetNote(fmt(mix.gross)) }, { label: t.apartments, value: `${mix.units}`, note: mix.perType.map((tp: any) => t.countType(tp.count, ty(tp.name))).join(", ") }, { label: t.s1Sizes, value: mix.perType.map((tp: any) => fmt(tp.size)).join(" / ") + " m²", note: t.s1SizesNote(types.map((tp) => tp.target).join(" / ")) }],
    },
    {
      wide: true, title: t.s2Title, by: "Procedure", figure: dealing, text: t.s2Text,
      steps: [t.s2Step1, t.s2Step2, t.s2Step3, t.s2Step4],
      measured: [{ label: t.s2Kept, value: `${data.combos.length}`, note: t.s2KeptNote }],
    },
    {
      wide: true, title: t.s3Title, by: "Procedure", figure: grouping, text: t.s3Text,
      measured: [{ label: t.s3PerFloor, value: t.s3PerFloorValue }, { label: t.s3Candidates, value: t.n2136, note: t.s3CandidatesNote }],
    },
    { wide: true, title: t.s4Title, by: "Procedure", figure: methods, steps: [t.s4Step1, t.s4Step2, t.s4Step3, t.s4Step4], text: t.s4Text },
    {
      wide: true, title: t.s5Title, by: "Procedure", figure: snapped, steps: [t.s5Step1, t.s5Step2, t.s5Step3, t.s5Step4, t.s5Step5], text: t.s5Text,
      measured: [{ label: t.s5Options, value: `${data.run.options}`, note: t.s5OptionsNote(fmt(data.run.ms / 1000, 1)) }, { label: t.s5Served, value: t.ofN(sc.supports.served.length, cols.length), note: t.s5ServedNote }],
    },
  ];

  // ------------------------------------------------------------------------------------------------ the rules
  // one scale in all six: a grid square (0.625 m) is 8 units; the facade is the heavy line
  const G = 8;
  const Apt = ({ x, y, w, h, t: tp, ring }: { x: number; y: number; w: number; h: number; t: string; ring?: boolean }) =>
    <g><rect x={x} y={y} width={w * G} height={h * G} fill={typeFill(tp)} stroke={ring ? "var(--st-clay)" : "var(--st-bg, #fff)"} strokeWidth={ring ? 2 : 1} strokeDasharray={ring ? "4 3" : undefined} />
      <text x={x + (w * G) / 2} y={y + (h * G) / 2 + 3} textAnchor="middle" style={{ font: "600 9px var(--st-sans)", fill: typeInk(tp) }}>{ty(tp)}</text></g>;
  const Facade = ({ x1, x2, y }: { x1: number; x2: number; y: number }) => <line x1={x1} x2={x2} y1={y} y2={y} stroke="var(--st-ink)" strokeWidth={2.4} />;
  const corridorFill = "color-mix(in srgb, var(--st-ink) 16%, transparent)";
  const rules = [
    { caption: t.r1, figure: (
      <HowSketch label={t.r1Label} width={240} height={160}>
        <Apt x={32} y={24} w={6} h={12} t="1r" /><Facade x1={32} x2={80} y={24} />
        <Apt x={136} y={24} w={7} h={12} t="2r" /><Facade x1={136} x2={192} y={24} /><Facade x1={136} x2={192} y={120} />
        <SketchDim x1={32} y1={120} x2={80} y2={120} label={m(3.75, 2)} off={-12} /><SketchDim x1={136} y1={120} x2={192} y2={120} label={m(4.375, 3)} off={-20} />
        <T x={32} y={16}>{t.r1One}</T><T x={136} y={16}>{t.r1Two}</T>
      </HowSketch>) },
    { caption: t.r2, figure: (
      <HowSketch label={t.r2Label} width={240} height={160}>
        <Apt x={16} y={30} w={13} h={11} t="3r" /><Facade x1={16} x2={16 + 13 * G} y={30} />
        {[0, 1, 2].map((i) => <g key={i}><line x1={16 + (i + 1) * 4 * G} x2={16 + (i + 1) * 4 * G} y1={24} y2={36} stroke="var(--st-ink)" /><T x={16 + i * 4 * G + 2 * G} y={22} anchor="middle">{t.room}</T></g>)}
        <T x={16 + 12.5 * G} y={22} anchor="middle">+1</T>
        <SketchDim x1={16} y1={118} x2={16 + 13 * G} y2={118} label={t.r2Dim(m(8.125, 3))} off={-12} />
      </HowSketch>) },
    { caption: t.r3, figure: (
      <HowSketch label={t.r3Label} width={240} height={160}>
        <Apt x={40} y={20} w={6} h={14} t="1r" /><Facade x1={40} x2={88} y={20} />
        <SketchDim x1={40} y1={20} x2={40} y2={132} label={m(8.75, 2)} off={-12} />
        <Apt x={140} y={20} w={6} h={12} t="1r" ring /><Facade x1={140} x2={188} y={20} />
        <SketchDim x1={188} y1={20} x2={188} y2={116} label={m(7.5, 1)} off={12} />
      </HowSketch>) },
    { caption: t.r4, figure: (
      <HowSketch label={t.r4Label} width={240} height={160}>
        <rect x={16} y={88} width={208} height={2 * G + 4} fill={corridorFill} /><T x={20} y={101}>{t.corridor}</T>
        <rect x={96} y={88} width={40} height={56} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" /><T x={116} y={124} anchor="middle" ink>{t.core}</T>
        <Apt x={16} y={16} w={9} h={9} t="2r" /><Apt x={88} y={16} w={8} h={9} t="1r" /><Apt x={152} y={16} w={9} h={9} t="3r" />
        {[[50, 88], [120, 88], [190, 88]].map(([x, y], i) => <line key={i} x1={x - 6} x2={x + 6} y1={y} y2={y} stroke="var(--st-clay)" strokeWidth={4} />)}
        <Facade x1={16} x2={224} y={16} />
      </HowSketch>) },
    { caption: t.r5, figure: (
      <HowSketch label={t.r5Label} width={240} height={160}>
        <Apt x={16} y={24} w={12} h={8} t="2r" /><Apt x={112} y={24} w={14} h={8} t="4r" />
        <rect x={16} y={88} width={96 + 3 * G} height={3 * G} fill={corridorFill} />
        <rect x={112 + 3 * G} y={88} width={11 * G} height={3 * G} fill={typeFill("4r")} opacity={0.7} />
        <line x1={112 + 3 * G} x2={112 + 3 * G} y1={84} y2={116} stroke="var(--st-ink)" strokeWidth={1.4} />
        <SketchDim x1={112} y1={112} x2={112 + 3 * G} y2={112} label={t.r5Dim} off={-12} /><T x={20} y={104}>{t.corridor}</T>
      </HowSketch>) },
    { caption: t.r6, figure: (
      <HowSketch label={t.r6Label} width={240} height={160}>
        <rect x={16} y={12} width={208} height={136} fill="none" stroke="var(--st-ink)" strokeWidth={1.4} />
        <rect x={56} y={12} width={8 * G} height={10 * G} fill="color-mix(in srgb, var(--st-clay) 45%, transparent)" stroke="var(--st-clay)" />
        <rect x={16} y={92} width={208} height={3 * G} fill={corridorFill} /><T x={140} y={108}>{t.corridor}</T>
        <SketchDim x1={224} y1={116} x2={224} y2={148} label={t.r6Band} off={-8} /><T x={20} y={140}>{t.r6Less}</T>
      </HowSketch>) },
  ];

  // ------------------------------------------------------------------------------------------------ the scores
  const mixFig = fig(t.mixFigLabel, <>
    {types.map((tp, i) => { const y = 24 + i * 30, r = (reached[tp.name] / nUnits) * 100; return <g key={tp.name}>
      <rect x={20} y={y} width={22} height={18} fill={typeFill(tp.name)} /><text x={31} y={y + 13} textAnchor="middle" style={{ ...typeFont(10), fill: typeInk(tp.name) }}>{ty(tp.name)}</text>
      <rect x={54} y={y + 2} width={tp.share * 3.6} height={6} fill="color-mix(in srgb, var(--st-ink) 22%, transparent)" /><rect x={54} y={y + 10} width={r * 3.6} height={6} fill={typeFill(tp.name)} />
      <T x={380} y={y + 13} anchor="end">{t.mixFigRow(tp.share, fmt(r, 1), reached[tp.name])}</T></g>; })}
    <T x={20} y={186} ink>{t.mixFigSum(fmt(match))}</T>
  </>);
  const furnFig = plan(t.furnFigLabel, 4.4, <>
    {best.map((fl, i) => <FloorSketch key={i} f={{ ox: 20 + (i % 2) * 190, oy: 10 + Math.floor(i / 2) * 82, s: 4.4 }} units={fl.units} labels={false}
      fill={(u) => { const v = verdict(i, u.id ?? ""); return v === "yes" ? MEASURE_RAMP[9] : v === "maybe" ? MEASURE_RAMP[5] : MEASURE_RAMP[0]; }} />)}
    <T x={210} y={110} ink>{t.furnFigCount(fc.yes, fc.maybe, fc.none)}</T>
    <T x={210} y={126}>({fc.yes} + ½ × {fc.maybe}) ÷ {furn.apartments} = {fmt(furn.share, 3)}</T>
    {fc.rescued ? <T x={210} y={142}>{t.furnFigStretched(fc.rescued)}</T> : null}
  </>, { lo: t.none, hi: t.fits });
  const weakFig = (() => {
    const xs = weakUnit.ring.map((p) => p[0]), ys = weakUnit.ring.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), s = Math.min(220 / (x1 - x0), 150 / (y1 - y0));
    const f: Frame = { ox: 30 - (x0 + 20) * s, oy: 20 - (3.75 - y1) * s, s };
    const [bx, by] = at(f, [x0, y1]);
    const corners = weakUnit.ring.length - (weakUnit.ring[0][0] === weakUnit.ring[weakUnit.ring.length - 1][0] && weakUnit.ring[0][1] === weakUnit.ring[weakUnit.ring.length - 1][1] ? 1 : 0);
    return { corners, figure: plan(t.weakLabel(ty(weak.type), weak.storey + 1), s, <>
      <rect x={bx} y={by} width={(x1 - x0) * s} height={(y1 - y0) * s} fill="none" className="st-sk st-sk--dash" />
      <path d={pathOf(f, weakUnit.ring)} fill={typeFill(weakUnit.name)} stroke="var(--st-ink)" strokeWidth={1.5} />
      <T x={262} y={40} ink>{t.wCompact} {fmt(weak.compact, 2)}</T><T x={262} y={54}>{t.wCompactHow}</T>
      <T x={262} y={76} ink>{t.wCorners} {fmt(weak.corners, 2)}</T><T x={262} y={90}>{t.wCornersHow(corners)}</T>
      <T x={262} y={112} ink>{t.wFacade} {fmt(weak.facade, 2)}</T><T x={262} y={126}>{t.wFacadeHow}</T>
      <T x={262} y={148} ink>{t.wDepth} {fmt(weak.depth, 2)}</T><T x={262} y={162}>{t.wDepthHow(m(8.75, 2))}</T>
      <T x={262} y={186} ink>{t.wMean} {fmt(weak.value, 2)}</T>
    </>) };
  })();
  const loadFig = plan(t.loadLabel(loadLevel), big.s, <>
    <LoadSketch f={big} cells={sc.load.storeys[loadLevel].slab} walls={sc.load.storeys[loadLevel].walls} />
    <T x={20} y={176}>{t.loadLine(fmt(sc.load.measures.max_util * 100), fmt(sc.load.measures.p99_util * 100))}</T>
  </>, { lo: "0", hi: t.loadOver, colours: [utilColour(0), utilColour(0.25), utilColour(0.5), utilColour(0.75), utilColour(1), UTIL_OVER] });
  const totalFig = fig(t.totalLabel, (() => {
    const parts: [string, number, number][] = [[t.wFurn, W.furnishable, furn.share], [t.wShape, W.shape, shape.value], [t.wStruct, W.structure, struct.value]];
    let x = 20;
    return <>
      {parts.map(([n, w, v], i) => { const last = i === parts.length - 1; const g = <g key={n}><rect x={x} y={40} width={w * 360} height={30} fill="color-mix(in srgb, var(--st-ink) 8%, transparent)" stroke="var(--st-ink)" strokeWidth={0.6} /><rect x={x} y={40} width={w * 360 * v} height={30} fill={MEASURE_RAMP[Math.min(9, Math.floor(v * 10))]} /><T x={last ? x + w * 360 : x + 4} y={last ? 22 : 34} anchor={last ? "end" : undefined}>{n} × {fmt(w, String(w).split(".")[1]?.length ?? 0)}</T><T x={x + 4} y={88}>{fmt(v, 3)}</T></g>; x += w * 360; return g; })}
      <T x={20} y={122} ink>{parts.map(([, w, v]) => `${fmt(w, String(w).split(".")[1]?.length ?? 0)} × ${fmt(v, 3)}`).join(" + ")} = {fmt(sc.option.total, 3)}</T>
      <T x={20} y={142}>{t.totalSorted}</T>
      <T x={20} y={162}>{t.totalBeside}</T>
    </>;
  })());

  const scoring: HowStage[] = [
    { wide: true, title: t.mMix, by: t.byApp, figure: mixFig, text: t.scMix },
    { wide: true, title: t.mFurn, by: t.byStcArchive, figure: furnFig, text: t.scFurn },
    { wide: true, title: t.mShape, by: "stc", figure: weakFig.figure, text: t.scShape, measured: [{ label: t.thisOption, value: fmt(shape.value, 3), note: t.scShapeNote(fmt(shape.parts.compact, 2), fmt(shape.parts.corners, 2), fmt(shape.parts.facade, 2), fmt(shape.parts.depth, 2)) }] },
    { wide: true, title: t.mStruct, by: "Learned model", figure: loadFig, text: t.scStruct, measured: [{ label: t.thisOption, value: fmt(struct.value, 3), note: t.scStructNote }] },
    { wide: true, title: t.scTotalTitle, by: "stc", figure: totalFig, text: t.scTotal },
  ];

  // ------------------------------------------------------------------------------------------------ the page
  return {
    headline: t.headline,
    kind: "Procedure",
    lead: t.lead,
    sections: [
      { title: t.secWhat, body: <>
        <HowText>{t.what}</HowText>
        <HowFacts facts={[{ value: `${mix.units}`, label: t.factApts }, { value: t.n2136, label: t.factPlans }, { value: `${data.run.options}`, label: t.factBuildings }, { value: `${fmt(data.run.ms / 1000)} s`, label: t.factTime }]} />
      </> },
      { title: t.secIo, body: <IoFigure
        inputs={[
          { title: t.ioBuilding, caption: t.ioBuildingCap, drawing: buildingIn, facts: [{ label: t.here, value: `${fmt(40)} × ${m(13.75, 2)}` }, { label: t.cores, value: t.ioCoresValue(`${fmt(5)} × ${m(6.25, 2)}`) }, { label: t.columns, value: t.ioColumnsValue(cols.length, m(6.25, 2)) }] },
          { title: t.ioStoreys, caption: t.ioStoreysCap, drawing: storeysIn, facts: [{ label: t.here, value: `${b.floors}` }, { label: t.inThisApp, value: t.oneToSix }] },
          { title: t.ioMix, caption: t.ioMixCap, drawing: mixIn, facts: [{ label: t.shares, value: types.map((tp) => tp.share).join(" / ") + " %" }, { label: t.perCore, value: `${b.program.apartmentsPerCore}` }, { label: t.corridorCap, value: m(b.program.corridorWidth, String(b.program.corridorWidth).split(".")[1]?.length ?? 0) }] },
        ]}
        engine={{ kind: "Procedure", title: t.engineTitle, detail: t.engineDetail, facts: [{ label: t.code, value: t.codeValue }, { label: t.runs, value: t.runsValue }, { label: t.trained, value: t.trainedValue }] }}
        outputs={[
          { title: t.outRanked, caption: t.outRankedCap, drawing: optionsOut },
          { title: t.outCoverage, caption: t.outCoverageCap, drawing: columnsOut },
          { title: t.outScores, caption: t.outScoresCap, drawing: scoresOut },
        ]} /> },
      { title: t.secSteps, short: t.secStepsShort, note: t.secStepsNote, body: <>
        <HowText>{t.stepsIntro}</HowText>
        <Walkthrough stages={subdivision} />
      </> },
      { title: t.secRules, short: t.secRulesShort, body: <>
        <HowText>{t.rulesIntro}</HowText>
        <HowFigureRow items={rules} />
      </> },
      { title: t.secScoring, short: t.secScoringShort, note: t.secScoringNote, body: <>
        <HowText>{t.scoringIntro}</HowText>
        <Walkthrough stages={scoring} />
      </> },
      { title: t.secOrigin, body: <>
        <HowText>{t.origin1}</HowText>
        <HowText>{t.origin2}</HowText>
        <HowText>{t.origin3}</HowText>
      </> },
      { title: t.secLimits, body: <>
        <FactsTable rows={[
          { label: t.limGrid, value: m(0.625, 3), note: t.limGridNote },
          { label: t.limNarrow, value: m(3.75, 2), note: t.limNarrowNote(m(4.375, 3)) },
          { label: t.limFacade, value: m(2.5, 1), note: t.limFacadeNote },
          { label: t.ioStoreys, value: t.oneToSix, note: t.inThisAppLower },
          { label: t.cores, value: t.limCoresValue, note: t.limCoresNote },
          { label: t.limOutlines, value: t.limOutlinesValue, note: t.limOutlinesNote },
          { label: t.limOptions, value: t.limOptionsValue, note: t.limOptionsNote },
        ]} />
        <CannotDo items={[
          { title: t.no1, text: t.no1Text },
          { title: t.no2, text: t.no2Text },
          { title: t.no3, text: t.no3Text },
          { title: t.no4, text: t.no4Text },
          { title: t.no5, text: t.no5Text },
          { title: t.no6, text: t.no6Text },
        ]} />
      </> },
    ],
    sources: [...MIX_LINKS, MIX_PAPER],
  };
}

export const MIX_HOW: HowPage = build("en");
export const MIX_HOW_DE: HowPage = build("de");
