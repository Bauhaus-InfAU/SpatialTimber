// The parallel coordinate plot, live (to try ranges: drag a rail, grab an end or its value, drag the bar to move it).
import { useState } from "react";
import { CanvasFoot, KindLegend, NorthMark, ParallelPlot, RampLegend, ScaleBar, TYPE_COLOUR, ZoomPill } from "../src/index";
import type { PlotAxis, PlotRanges } from "../src/index";

type Row = Record<string, number | string>;
let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const T = ["1r", "2r", "3r", "4r", "5r"];
const ROWS: Row[] = Array.from({ length: 300 }, () => { const t = Math.min(4, Math.floor(rnd() * 5)); return { type: T[t], area: 28 + t * 24 + rnd() * 22, furn: 90 + rnd() * 10, hall: rnd() * 0.3, day: 0.3 + rnd() * 0.7, win: rnd() * 1.2 }; });
const AXES: PlotAxis[] = [
  { id: "type", label: "Type", unit: "apartment", categories: ["5r", "4r", "3r", "2r", "1r"].map((id) => ({ id, colour: TYPE_COLOUR[id as keyof typeof TYPE_COLOUR] })) },
  { id: "area", label: "Area", unit: "m²", lo: 25, hi: 150, fmt: (v) => v.toFixed(0) },
  { id: "furn", label: "Furniture", unit: "score", lo: 90, hi: 100, fmt: (v) => v.toFixed(0) },
  { id: "hall", label: "Hall", unit: "share of area", lo: 0, hi: 0.3, fmt: (v) => `${Math.round(v * 100)} %` },
  { id: "day", label: "Daylight", unit: "daylit floor", lo: 0.3, hi: 1, fmt: (v) => `${Math.round(v * 100)} %` },
  { id: "win", label: "Windows", unit: "per 10 m²", lo: 0, hi: 1.2, fmt: (v) => v.toFixed(2) },
];
export function PlotDemo() {
  const [ranges, setRanges] = useState<PlotRanges>({ furn: [96, 100] });
  const [picked, setPicked] = useState<Row | null>(null);
  // the axes chosen on the plot itself (onAxes): Windows and Daylight start off the plot
  const [ids, setIds] = useState(["type", "area", "furn", "hall"]);
  const axes = ids.map((id) => AXES.find((a) => a.id === id)!), spare = AXES.filter((a) => !ids.includes(a.id));
  return <div style={{ width: "100%" }}><ParallelPlot rows={ROWS} axes={axes} spare={spare} onAxes={setIds} value={(r, a) => r[a] ?? null} ranges={ranges} onRanges={setRanges} colour={(r) => ((r.furn as number) - 90) / 10} picked={picked} onPick={setPicked} accent="furn" height={280} /><pre id="pcp-ranges" style={{ fontSize: 11 }}>{JSON.stringify(ranges)} · {ids.join(", ")}</pre></div>;
}

/** The scale beside the zoom pill, live: zoom in and out to see the bar pick its length. */
export function ScaleDemo() {
  const [s, setS] = useState(20);
  const [n, setN] = useState(32);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <span className="st-zoomrow"><ScaleBar pxPerM={s} /><ZoomPill level={`${s.toFixed(0)} px/m`} onOut={() => setS(s / 1.25)} onIn={() => setS(s * 1.25)} onFit={() => setS(20)} /></span>
      <span className="st-zoomrow"><NorthMark deg={n} /><ScaleBar pxPerM={s} /><ZoomPill level={`${s.toFixed(0)} px/m`} onOut={() => setS(s / 1.25)} onIn={() => setS(s * 1.25)} onFit={() => setS(20)} />
        <input type="range" min={0} max={359} value={n} onChange={(e) => setN(Number(e.target.value))} aria-label="north" /></span>
      <div className="st-canvas st-zc" style={{ position: "relative", height: 120, borderRadius: 12, overflow: "hidden" }}>
        <CanvasFoot foot="strip" north={n} pxPerM={s} level={`${Math.round(s * 5)} %`} onOut={() => setS(s / 1.25)} onIn={() => setS(s * 1.25)} onFit={() => setS(20)}
          kinds={<KindLegend kinds={["facade", "party"]} />}
          legend={<RampLegend label="Daylight" lo="dark" hi="lit" />} />
      </div>
    </div>
  );
}
