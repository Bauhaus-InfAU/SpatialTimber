// The 3D storeys in the gallery: a 40 × 13.75 m extension, three floors and the roof slab, loads made up so every
// colour shows (a corner over capacity, a wall over capacity, a wall that does not carry), with the looks, the modes,
// a focus level and suggested walls to try.
import { useMemo, useState } from "react";
import { Storeys3D, LOOKS_3D } from "../src/storeys3d";
import type { Core3D, Hover3D, LookName, Suggestion3D } from "../src/storeys3d";
import { LOAD_CELL_M, LoadLegend, Tip3D, rampColour, PerformanceCard, PlanLoad, loadInRange, utilRangeSpec } from "../src/index";
import type { MeasureRange } from "../src/index";
import type { LoadStorey, LoadWall, Pt } from "../src/index";

const W = 40, D = 13.75, X0 = -20, Y0 = -10, G = LOAD_CELL_M;
const OUTLINE: Pt[] = [[X0, Y0], [X0 + W, Y0], [X0 + W, Y0 + D], [X0, Y0 + D]];
/** a stair and lift core against the south facade, in the canvas frame (y down) as PlanCore takes it */
const CORES: Core3D[] = [{ x: -8.75, y: 3.75, w: 5, h: 6.25, entry: "top" }];
const inCore = (x: number, y: number) => CORES.some((c) => x >= c.x - 1e-6 && x + G <= c.x + c.w + 1e-6 && -(y + G) >= c.y - 1e-6 && -y <= c.y + c.h + 1e-6);
const SUPPORTS: Pt[] = [-20, -15, -10, -5, 0, 5, 10, 15, 20].flatMap((x) => [[x, Y0], [x, Y0 + D]] as Pt[]);

function level(k: number, n: number): LoadStorey {
  const roof = k === n - 1;
  const slab = [];
  for (let x = X0; x < X0 + W - 1e-6; x += G) for (let y = Y0; y < Y0 + D - 1e-6; y += G) {
    const sx = Math.sin((Math.PI * (x - X0 + G / 2)) / 10) ** 2, sy = Math.sin((Math.PI * (y - Y0 + G / 2)) / D);
    let u = 0.08 + 0.7 * sx * sy * (1 - 0.15 * k);
    if (k === 0 && x > 12 && y > 0) u += 0.45;
    if (roof || !inCore(x, y)) slab.push({ x, y, util: u });
  }
  const walls: LoadWall[] = roof ? [] : [
    ...OUTLINE.map((a, i) => ({ a, b: OUTLINE[(i + 1) % 4], kind: "outline" as const, load_bearing: true, util: 0.25 + 0.1 * i - 0.05 * k })),
    ...[-10, 0, 10].map((x, i) => ({ a: [x, Y0] as Pt, b: [x, Y0 + D] as Pt, kind: "interior" as const, load_bearing: true, util: k === 0 && i === 2 ? 1.12 : 0.5 + 0.15 * i - 0.1 * k })),
    { a: [X0, -3.75], b: [-10, -3.75], kind: "interior", load_bearing: false, util: null },
    { a: [0, -3.75], b: [10, -3.75], kind: "interior", load_bearing: true, util: 0.7 - 0.1 * k },
  ];
  return { walls, slab };
}

const SUGGEST: Suggestion3D[] = [
  { level: [0, 1], a: [15, Y0], b: [15, Y0 + D], change: "add", strong: true },
  { level: "all", a: [-15, Y0], b: [-15, -3.75], change: "add" },
  { level: 2, a: [0, -3.75], b: [10, -3.75], change: "remove" },
];

/** The Structure Check's Slabs look: the slab in the ramp, the walls plain grey and see-through (wallOpacity). */
const SLABS_LOOK = { slab: "load", walls: "plain", slabOpacity: 1, hardFrom: 0, wallOpacity: 0.3 } as const;

export function Storeys3DDemo() {
  const storeys = useMemo(() => Array.from({ length: 4 }, (_, k) => level(k, 4)), []);
  const [look, setLook] = useState<LookName | "slabs">("walls");
  const [mode, setMode] = useState<"compact" | "exploded">("compact");
  const [focus, setFocus] = useState<number | null>(null);
  const [hov, setHov] = useState<Hover3D | null>(null);
  const [suggest, setSuggest] = useState(true);
  const [picked, setPicked] = useState(true);
  const [range, setRange] = useState<MeasureRange | null>([0.5, 0.8]);
  const inR = loadInRange(storeys, range);
  const avgOf = (ss: typeof storeys, r: [number, number] | null) => {
    const sl = ss.flatMap((st) => st.slab.map((c) => c.util)).filter((v): v is number => typeof v === "number" && (!r || (v >= r[0] && v <= r[1])));
    const wl = ss.flatMap((st) => st.walls.filter((w) => w.load_bearing).map((w) => w.util)).filter((v): v is number => typeof v === "number" && (!r || (v >= r[0] && v <= r[1])));
    const m = (xs: number[]) => (xs.length ? xs.reduce((a, v) => a + v, 0) / xs.length : 0);
    return { slab: m(sl), wall: m(wl), all: m([...sl, ...wl]), over: sl.filter((v) => v > 1).length };
  };
  const max = Math.max(...storeys.flatMap((st) => [...st.slab.map((c) => c.util ?? 0), ...st.walls.map((w) => w.util ?? 0)]));
  const PPM = 7.5, wv = W + 1, hv = D + 1;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <div className="st-seg">{([...Object.keys(LOOKS_3D), "slabs"] as (LookName | "slabs")[]).map((l) => <button key={l} className={l === look ? "active" : ""} onClick={() => setLook(l)}>{l}</button>)}</div>
        <div className="st-seg">{(["compact", "exploded"] as const).map((m) => <button key={m} className={m === mode ? "active" : ""} onClick={() => setMode(m)}>{m}</button>)}</div>
        <div className="st-seg">{[null, 0, 1, 2, 3].map((f) => <button key={String(f)} className={f === focus ? "active" : ""} onClick={() => setFocus(f)}>{f === null ? "No focus" : f === 3 ? "Roof" : `Floor ${f + 1}`}</button>)}</div>
        <button className={"st-btn st-btn--sm " + (suggest ? "st-btn--primary" : "st-btn--secondary")} onClick={() => setSuggest(!suggest)}>Suggestions</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 340px) minmax(0, 1fr)", gap: 14, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 4 }}>
          <PerformanceCard look="row" bar="range" label="Load used" value={`${Math.round(max * 100)} %`} share={Math.min(1, max / 1.5)} compare="highest in the building"
            selected={picked} onClick={() => setPicked(true)} note={picked ? "shown on the plans" : undefined} range={{ ...utilRangeSpec(storeys, range, setRange, avgOf(storeys, null).all), markerLabel: "average",
              figures: (() => { const a = avgOf(storeys, range); return [{ label: "Average, floors", value: `${Math.round(a.slab * 100)} %` }, { label: "Average, walls", value: `${Math.round(a.wall * 100)} %` }, { label: range ? "Floor area" : "Above the limit", value: range ? `${Math.round(inR.slabM2)} m²` : `${a.over} spots` }]; })() }} />
          <PerformanceCard look="row" label="Deflection" value="0.3 mm" share={0.2} compare="largest" selected={!picked} onClick={() => setPicked(false)} />
          <p className="st-muted" style={{ fontSize: 12.5, margin: "6px 12px" }}>{range ? <>In the range: {Math.round(inR.wallM)} m of wall, {Math.round(inR.slabM2)} m² of slab, on {inR.levels.map((l) => (l === storeys.length - 1 ? "the roof" : `floor ${l + 1}`)).join(", ") || "no floor"}.</> : "No range: everything in its colour."}</p>
          <svg width={wv * PPM} height={hv * PPM} viewBox={`${X0 - 0.5} ${-(Y0 + D) - 0.5} ${wv} ${hv}`} style={{ background: "var(--st-canvas)", borderRadius: 8 }}>
            <PlanLoad storey={storeys[0]} k={1 / PPM} yUp range={picked ? range : null} />
          </svg>
        </div>
        <div className="st-canvas" style={{ height: 460, borderRadius: 10, overflow: "hidden", position: "relative" }}>
          <Storeys3D storeys={storeys} outline={OUTLINE} supports={SUPPORTS} look={look === "slabs" ? SLABS_LOOK : look} mode={mode} focus={focus} suggestions={suggest ? SUGGEST : []} cores={CORES} range={picked ? range : null} onLevel={(l) => l !== null && setFocus(l)} onHover={setHov} />
          {/* the hover label (Tip3D) at the element under the pointer (onHover) */}
          {hov ? (() => {
            const st = storeys[hov.level], u = hov.kind === "wall" && hov.wall !== undefined ? st?.walls[hov.wall]?.util : hov.cell !== undefined ? st?.slab[hov.cell]?.util : undefined;
            const name = hov.kind === "wall" ? (hov.wall !== undefined && st?.walls[hov.wall]?.kind === "outline" ? "Facade wall" : "Wall") : "Slab";
            return <Tip3D x={hov.px[0]} y={hov.px[1]} eyebrow={`Floor ${hov.level + 1}`} label={name} value={typeof u === "number" ? `${Math.round(u * 100)} %` : undefined} swatch={typeof u === "number" ? rampColour(Math.min(1, u)) : undefined} />;
          })() : null}
        </div>
      </div>
      <LoadLegend />
    </div>
  );
}
