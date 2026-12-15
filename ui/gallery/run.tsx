// The studio's run in RunButton (2026-12-15): failed, done, waiting, the menu for the next press, look "inline" on a clay bar.
import { useState } from "react";
import { RunButton } from "../src/index";
import type { RunMenu, RunChoice } from "../src/index";

const label = { font: "500 10.5px var(--st-mono)", color: "var(--st-gray)", letterSpacing: ".06em", textTransform: "uppercase" as const };

export function RunDemo() {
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
      <span style={label}>look="inline" on a clay bar</span>
      <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 10, borderRadius: 10, background: "var(--st-clay)" }}>
        <RunButton look="inline" label={run} estimate="about 3 min" menu={menu} onRun={() => {}} />
        <RunButton look="inline" state="done" label="Up to date" />
        <RunButton look="inline" state="running" message="Apartments" detail="2 of 3 · 40 %" progress={0.4} onStop={() => {}} />
      </div>
    </div>
  );
}
