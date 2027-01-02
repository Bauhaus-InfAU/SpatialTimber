import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/index.css";
import { APPS, AppShell, Busy, ChangedDot, EngineChip, ErrorNote, Glyph, Icon, IconButton, Section, applyTheme, PartnerLogos, AppHeader } from "../src/index";
import { FAVICON_PATHS, faviconDataUrl, type FaviconApp } from "../favicons.mjs";
import type { AppName, EngineState } from "../src/index";
import { PlanGallery } from "./plan";
import { FrameDemo } from "./frame";
import { TemplateDemo } from "./template";
import { PlotDemo, ScaleDemo } from "./pcp";
import { MeasuresDemo } from "./measures";
import { OutlineDemo } from "./outline";
import { EditorDemo } from "./editor";
import { MixDemo } from "./mix";
import { RunButton } from "../src/index";
import { RunDemo } from "./run";
import { LayersDemo, RankDemo } from "./layers";
import { LoadDemo } from "./load";
import { Storeys3DDemo } from "./storeys3d";
import { BuildingDemo } from "./building";
import { InteriorDemo } from "./interior";
import { PanelDemo } from "./panel";
import { PartsDemo } from "./parts";
import { LangDemo } from "./lang";
import { LockDemo } from "./lock";
import { HeaderFitDemo, HeaderFitPage } from "./headerFit";
import { checkWanted } from "../src/headerCheck";

applyTheme();
const TOKENS = ["ink", "ink-2", "gray", "gray-2", "mute-2", "clay", "clay-dark", "paper", "card", "oat", "white", "peach", "olive", "sky", "ok", "warn"];
const STATES: EngineState[] = ["ready", "busy", "down", "unknown"];

function Gallery() {
  const [demo, setDemo] = useState(false);
  const [tpl, setTpl] = useState(false);
  const [seg, setSeg] = useState("3D");
  const [tab, setTab] = useState("Rules");
  const [v, setV] = useState(40);
  const [busy, setBusy] = useState(false);
  const [pulse, setPulse] = useState(0);
  if (demo) return <FrameDemo onBack={() => setDemo(false)} />;
  if (tpl) return <TemplateDemo onBack={() => setTpl(false)} />;
  return (
    <AppShell app="home" engine="ready" headerRight={<><button className="st-topbtn" onClick={() => setDemo(true)}>See the frame in a tool</button><button className="st-topbtn" onClick={() => setTpl(true)}>Start over, About, How it works</button></>}
      leftTitle="Controls" rightTitle="States" leftMark={<ChangedDot title="the brief changed" />} leftBadge="12" rightPulse={pulse}
      rightHead={<IconButton icon="pin" label="Pulse this panel (rightPulse)" onClick={() => setPulse(pulse + 1)} />}
      left={<>
        <Section title="Buttons">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="st-btn st-btn--primary">Generate</button>
            <button className="st-btn st-btn--ink">Ink</button>
            <button className="st-btn st-btn--secondary">Secondary</button>
            <button className="st-btn st-btn--ghost">Ghost</button>
            <button className="st-btn st-btn--secondary st-btn--sm">Small</button>
            <button className="st-btn st-btn--ghost st-btn--sm"><Icon name="plus" />Panel action</button>
          </div>
        </Section>
        <Section title="Choice" tag="st-seg, st-tabs">
          <div className="st-seg">{["3D", "2D", "Plan"].map((s) => <button key={s} className={s === seg ? "active" : ""} onClick={() => setSeg(s)}>{s}</button>)}</div>
          <div className="st-tabs" style={{ marginTop: 10 }}>{["Rules", "Measures", "Provenance"].map((s) => <button key={s} className={"st-tab" + (s === tab ? " active" : "")} onClick={() => setTab(s)}>{s}</button>)}</div>
        </Section>
        <Section title="Inputs">
          <div className="st-field"><label className="st-flabel">Corridor width</label><input className="st-input" defaultValue="1.50 m" /></div>
          <div className="st-slider-row" style={{ marginTop: 10 }}><input className="st-slider" type="range" min={0} max={100} value={v} onChange={(e) => setV(+e.target.value)} /><span className="st-slider-val">{v} %</span></div>
        </Section>
        <Section title="Badges">
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><span className="st-badge">Plain</span><span className="st-badge st-badge--clay">Clay</span><span className="st-badge st-badge--ink">Ink</span><span className="st-badge st-badge--ok">Passed</span><span className="st-badge st-badge--ghost">Ghost</span></div>
        </Section>
      </>}
      right={<>
        <Section title="Engine state">{STATES.map((s) => <div key={s}><EngineChip state={s} /></div>)}</Section>
        <Section title="Error"><ErrorNote title="The engine did not answer" text="Shown with what happened and a way back." onRetry={() => undefined} /></Section>
        <Section title="Busy"><button className="st-btn st-btn--secondary st-btn--sm" onClick={() => { setBusy(true); setTimeout(() => setBusy(false), 2500); }}>Show for 2.5 s</button></Section>
        <Section title="Icons"><div style={{ display: "flex", gap: 10, flexWrap: "wrap", width: "100%" }}>{(["plus", "open", "x", "swap", "lock", "bin", "prev", "next", "fit", "select", "send", "stop", "play", "back", "layers", "chevron", "chevronUp", "check", "refresh", "info", "sun", "moon", "undo", "redo", "reset", "download", "export", "minus", "zoomIn", "zoomOut"] as const).map((n) => <span key={n} title={n} style={{ width: 20, height: 20 }}><Icon name={n} /></span>)}</div></Section>
      </>}>
      <div className="st-stage-fill" style={{ overflow: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 24 }}>
        <Section title="Tab icons" tag="favicons.mjs, put in by appConfig"><div style={{ display: "grid", gap: 8, width: "100%" }}>{(["#DEE1E6", "#202124"] as const).map((bg) => <div key={bg} style={{ background: bg, borderRadius: 8, padding: "10px 12px", display: "flex", gap: 18, alignItems: "flex-end", flexWrap: "wrap" }}>{(Object.keys(FAVICON_PATHS) as FaviconApp[]).map((a) => <span key={a} title={a} style={{ display: "inline-flex", gap: 6, alignItems: "flex-end" }}>{[16, 32].map((n) => <img key={n} src={faviconDataUrl(a)} width={n} height={n} alt="" />)}</span>)}</div>)}</div></Section>
        <Section title="Tools">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            {(Object.keys(APPS) as AppName[]).map((a) => (
              <div key={a} className="st-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="st-mod"><Glyph name={a} animated /><span className="st-mod-name">{APPS[a].title}</span></span>
                <span style={{ color: "var(--st-gray)", fontSize: 13 }}>{APPS[a].line}</span>
              </div>
            ))}
          </div>
        </Section>
        <LangDemo />
        <LockDemo />
        <HeaderFitDemo />
        <Section title="Header" tag="AppHeader">
          <p className="st-muted">Every app's top line: light in both themes, the universities under the wordmark, the tool in text, the app's own actions, engine, Home, About, theme, the funder's logos under Funded by.</p>
          <div style={{ display: "grid", gap: 10, overflowX: "auto", borderRadius: 10, gridTemplateColumns: "1280px" }}>
            <AppHeader app="layout" engine="ready" />
            <AppHeader app="structure" engine="busy"><button className="st-topbtn">Export</button></AppHeader>
            <AppHeader app="home" />
          </div>
          <p className="st-muted">Start over, How it works and About with links and QR codes: see them in a tool with the header button "Start over, About, How it works".</p>
        </Section>
        <Section title="Partner logos" tag="PartnerLogos">
          <p className="st-muted">For the very right of the header: the ministry and Zukunft Bau under Funded by, no pill. They need a light ground, so they sit on the light header.</p>
          <div style={{ background: "#F4F1EA", padding: "14px 18px", borderRadius: 10, width: "max-content" }}><PartnerLogos /></div>
        </Section>
        <Section title="Parallel plot" tag="ParallelPlot"><PlotDemo /></Section>
        <Section title="Run button" tag="RunButton, AppShell runAt top"><div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "flex-start" }}><RunButton estimate="about 13 s" onRun={() => {}} /><RunButton state="running" message="Generating floor plans" detail="dealing candidates · 60 %" progress={0.6} onStop={() => {}} /><RunButton state="blocked" reason="Close the outline to generate" /><RunDemo /></div></Section>
        <Section title="Panels: one behaviour" tag="Section fold, FoldRow, ValueRow, MixEditor mixRow, the one selected mark"><PanelDemo /></Section>
        <Section title="Small parts" tag="Tabs, Tag, ChangedDot, IconButton, ShareBars, SplitBar"><PartsDemo /></Section>
        <Section title="Target mix" tag="MixEditor"><MixDemo /></Section>
        <Section title="Layer sections and ranked options" tag="LayerSection, RankTable"><div style={{ display: "flex", gap: 40, alignItems: "flex-start", flexWrap: "wrap" }}><LayersDemo /><RankDemo /></div></Section>
        <Section title="Interior on a canvas" tag="ZoomCanvas, PlanDrawing, PerformancePanel, PlanTile"><InteriorDemo /></Section>
        <Section title="Load layer" tag="PlanLoad, LoadLegend, utilColour"><LoadDemo /></Section>
        <Section title="Storeys in 3D, a measure's range brushed onto 2D and 3D" tag="@spatialtimber/ui/storeys3d: Storeys3D; PerformanceCard bar range, RangeBar, PlanLoad range"><Storeys3DDemo /></Section>
        <Section title="Building setup" tag="ui/building: useBuildingSetup, BuildingSections"><BuildingDemo /></Section>
        <Section title="Performance measures" tag="PerformanceCard, AccessGraph"><MeasuresDemo /></Section>
        <Section title="Outline drawing" tag="PlanOutline"><OutlineDemo /></Section>
        <Section title="Outline editor" tag="useOutlineEditor"><EditorDemo /></Section>
        <Section title="Scale, north and zoom" tag="ScaleBar, NorthMark, CanvasFoot foot=strip"><ScaleDemo /></Section>
        <Section title="Plan drawing" tag="st-plan, st-canvas">
          <PlanGallery />
        </Section>
        <Section title="Colour tokens">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(8, minmax(0, 1fr))", gap: 10 }}>
            {TOKENS.map((t) => <div key={t}><div style={{ height: 44, borderRadius: 8, border: "1px solid var(--st-line)", background: `var(--st-${t})` }} /><span className="st-label">{t}</span></div>)}
          </div>
        </Section>
        <Section title="Type">
          <div style={{ fontSize: "var(--st-fs-display)", fontWeight: 600, letterSpacing: "var(--st-track-display)" }}>Building on top</div>
          <div style={{ fontSize: "var(--st-fs-h2)", fontWeight: 600 }}>Heading 25</div>
          <div>Body text in Inter. Numbers and labels in <span style={{ fontFamily: "var(--st-mono)" }}>JetBrains Mono 0123456789</span>.</div>
          <span className="st-label st-label--dot">Label</span>
        </Section>
        {busy ? <Busy title="Generating" sub="Step 1 of 3" /> : null}
      </div>
    </AppShell>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode>{checkWanted() === "gallery" ? <HeaderFitPage /> : <Gallery />}</StrictMode>);