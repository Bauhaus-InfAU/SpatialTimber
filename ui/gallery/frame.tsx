// The frame as an app sees it: a tool in AppShell with both panels, pills over the canvas and the run line.
import { useEffect, useState } from "react";
import { AppShell, CanvasPill, Icon, RunLine, Section } from "../src/index";
import { SampleFloor } from "./plan";

const VIEWS = ["Rooms", "Furniture", "Measure"] as const;

export function FrameDemo({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("Rooms");
  const [zoom, setZoom] = useState(1);
  const [run, setRun] = useState<number | null>(null);
  useEffect(() => {
    if (run === null || run >= 8) { if (run !== null) setRun(null); return; }
    const t = setTimeout(() => setRun(run + 1), 600);
    return () => clearTimeout(t);
  }, [run]);
  const lv = view === "Rooms" ? 1 : view === "Furniture" ? 2 : 4;
  return (
    <AppShell app="layout" engine={run === null ? "ready" : "busy"}
      headerRight={<button className="st-topbtn" onClick={onBack}>Back to the gallery</button>}
      leftTitle="Apartment" leftBadge="A3" rightTitle="Result" rightBadge="3 of 8"
      left={<>
        <Section title="Source"><div className="st-seg"><button className="active">From the archive</button><button>Draw an outline</button></div></Section>
        <Section title="Rooms"><div className="st-slider-row"><input className="st-slider" type="range" min={1} max={5} defaultValue={3} /><span className="st-slider-val">3</span></div></Section>
        <Section title="Apartments in the archive"><div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>{["A3 · 63 m²", "A1 · 47 m²", "A2 · 30 m²", "A4 · 47 m²", "B2 · 84 m²", "B5 · 100 m²"].map((a, i) => <button key={a} className="st-btn st-btn--secondary st-btn--sm" style={i === 0 ? { borderColor: "var(--st-clay)" } : undefined}>{a}</button>)}</div></Section>
      </>}
      right={<>
        <Section title="This result"><table className="st-table"><tbody><tr><td>Apartment area</td><td>63.2 m²</td></tr><tr><td>Rooms drawn</td><td>5</td></tr><tr><td>Circulation share</td><td>11 %</td></tr></tbody></table></Section>
        <Section title="All 8 results"><div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 6 }}>{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <button key={n} className="st-btn st-btn--secondary st-btn--sm" style={n === 3 ? { borderColor: "var(--st-clay)" } : undefined}>{n}</button>)}</div></Section>
      </>}
      run={run === null
        ? <RunLine message="about 6 s on the GPU" action={<button className="st-btn st-btn--primary st-btn--sm" onClick={() => setRun(0)}>Generate</button>}><span className="st-chip st-chip--on">A3 · 3 rooms</span><span className="st-chip">8 samples</span></RunLine>
        : <RunLine running message="Drawing layouts for A3" detail={`${run} of 8 done`} progress={run / 8} onStop={() => setRun(null)} />}>
      <div className="st-stage-fill" style={{ display: "grid", placeItems: "center", padding: "70px 80px 110px" }}>
        <SampleFloor lv={lv} style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: 1100 * zoom, display: "block" }} />
      </div>
      <CanvasPill at="top-left"><b>Result</b><span style={{ color: "var(--st-ink-2)" }}>3 of 8</span><span style={{ fontFamily: "var(--st-mono)", fontSize: 11, color: "var(--st-gray)" }}>seed 4127</span></CanvasPill>
      <CanvasPill at="top-right" round>{VIEWS.map((v) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{v}</button>)}<button aria-label="Fit the plan" onClick={() => setZoom(1)}><Icon name="fit" /></button></CanvasPill>
      <CanvasPill at="left"><button aria-label="Zoom in" onClick={() => setZoom(Math.min(1.6, zoom + 0.15))}><Icon name="plus" /></button><button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.5, zoom - 0.15))}><Icon name="minus" /></button></CanvasPill>
    </AppShell>
  );
}
