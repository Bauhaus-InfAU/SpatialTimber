// The studio's run in RunButton (2026-12-15): failed, done, waiting, the menu for the next press, look "inline" on a clay bar.
import { useState } from "react";
import { PanelFoot, PlanPreviewMark, PlanRow, RunButton, TYPE_COLOUR } from "../src/index";
import type { RunMenu, RunChoice } from "../src/index";

const label = { font: "500 10.5px var(--st-mono)", color: "var(--st-gray)", letterSpacing: ".06em", textTransform: "uppercase" as const };

/** A stand-in floor for the gallery: apartments as coloured boxes (an app draws its real plan). */
function MiniFloor({ seed }: { seed: number }) {
  const ws = [6.25, 5, 8.75, 7.5, 6, 6.5].map((w, i) => w + ((seed * (i + 3)) % 3) - 1), t = ws.reduce((a, b) => a + b, 0), k = 128 / t;
  let x = 0; const types = ["2r", "1r", "3r", "2r", "4r", "1r"] as const;
  return <svg width={128} height={44} viewBox="0 0 128 44" aria-hidden="true">{ws.map((w, i) => { const r = <rect key={i} x={x * k} y={i % 2 ? 22 : 0} width={w * k - 1} height={21} fill={TYPE_COLOUR[types[i]]} />; x += w; return r; })}</svg>;
}

export function RunDemo() {
  const [prow, setProw] = useState(1);
  const [stop, setStop] = useState("end");
  const [pv, setPv] = useState(false);
  const [floors, setFloors] = useState("mixed");
  const choice: RunChoice = { label: "Floors", value: floors, onChange: setFloors,
    items: [{ id: "mixed", label: "mixed floors", title: "A different plan per storey" }, { id: "same", label: "same floors", title: "The same plan on every storey" }] };
  const menu: RunMenu = { label: "Where to stop", value: stop, onChange: setStop, hint: "For the next press only.",
    items: [{ id: "end", label: "Run to the end" }, { id: "floor", label: "Stop after Floor" }, { id: "apartments", label: "Stop after Apartments" }] };
  const run = stop === "end" ? "Run 3 steps" : stop === "floor" ? "Run to Floor" : "Run Floor and Apartments";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}>
      <span style={label}>With a menu · failed · done · waiting · blocked with a way to what is missing</span>
      <RunButton label={run} estimate="about 3 min" menu={menu} onRun={() => {}} onPreview={setPv} />
      <span style={{ fontSize: 12, color: "var(--st-gray)" }}>{pv ? "previewing: the steps a press would run light up in the app" : "rest the pointer on the button: onPreview"}</span>
      <RunButton state="failed" label="Run again" estimate="Walls failed" menu={menu} onRun={() => {}} />
      <RunButton state="done" label="Up to date" estimate="every step is current" menu={menu} />
      <RunButton state="waiting" label="Reading the brief" />
      <RunButton state="blocked" label="Run 3 steps" reason="needs an outline" onBlocked={() => {}} />
      <span style={label}>With a choice (the Mix's floors) · off below 2 storeys · blocked</span>
      <RunButton label="Generate" estimate="about 40 s" choice={choice} onRun={() => {}} />
      <RunButton label="Generate" estimate="about 40 s" choice={{ ...choice, disabled: true, title: "One storey: nothing to mix" }} onRun={() => {}} />
      <RunButton state="blocked" label="Generate" reason="needs an outline" choice={choice} onBlocked={() => {}} />
      <span style={label}>Plan rows (PlanRow in .st-rows): a small plan, its caption, the measure bars; the picked row the card</span>
      <div className="st-rows" style={{ width: 340 }}>
        {[0, 1, 2, 3].map((i) => <PlanRow key={i} n={i + 1} plan={<MiniFloor seed={i} />} caption={`${24 - i} apts`} inUse={i === 2} selected={prow === i} onPick={() => setProw(i)}
          bars={[{ label: "mix", value: 0.92 - i * 0.07, text: (0.92 - i * 0.07).toFixed(2) }, { label: "furn.", value: 0.81 - i * 0.03, text: (0.81 - i * 0.03).toFixed(2) }, { label: "struct.", value: 0.7 + i * 0.05, text: (0.7 + i * 0.05).toFixed(2) }]} />)}
      </div>
      <span style={label}>The preview mark on a plan (PlanPreviewMark): a dashed frame and a tag, one size at any zoom</span>
      <svg width={340} height={150} viewBox="-1 -3 34 15" style={{ background: "var(--st-canvas)", borderRadius: 10 }}>
        {[[0, 0, 7], [7, 0, 6], [13, 0, 9], [22, 0, 10]].map(([x, y, w], i) => <rect key={i} x={x} y={y} width={w - 0.1} height={6} fill={TYPE_COLOUR[(["2r", "1r", "3r", "4r"] as const)[i]]} />)}
        <PlanPreviewMark points={[[13, 0], [22, 0], [22, 6], [13, 6]]} tag="preview · R1-3" k={0.1} />
      </svg>
      <span style={label}>A panel's foot (PanelFoot in SidePanel's foot): Apply and Let go · nothing picked</span>
      <div style={{ width: 340, border: "1px solid var(--st-line)", borderRadius: 10, overflow: "hidden" }}>
        <div className="st-side-foot"><PanelFoot note="Variant 3 · 24 apartments" primary={{ label: "Apply", onClick: () => {} }} quiet={{ label: "Let go", onClick: () => {} }} /></div>
        <div className="st-side-foot"><PanelFoot note="Pick a variant to apply it" primary={{ label: "Apply", onClick: () => {}, disabled: true, title: "Nothing picked" }} /></div>
      </div>
      <span style={label}>look="inline" on a clay bar</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 10, borderRadius: 10, background: "var(--st-clay)" }}>
        <RunButton look="inline" label={run} estimate="about 3 min" menu={menu} onRun={() => {}} />
        <RunButton look="inline" state="done" label="Up to date" />
        <RunButton look="inline" state="running" message="Apartments" detail="2 of 3 · 40 %" progress={0.4} onStop={() => {}} />
      </div>
    </div>
  );
}
