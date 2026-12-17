// Apartment Mix: a building and a target mix in, floor plans subdivided into apartments out, ranked as the studio ranks
// them. How the page is built: README.md.
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, PlanDefs, RunButton, TypeLegend, ZoomCanvas, useEngine, useLang, useNumbers, useTexts } from "@spatialtimber/ui";
import type { MeasureRange } from "@spatialtimber/ui";
import { BuildingGhosts, BuildingSections, L_PRESET, stackBounds, useBuildingSetup } from "@spatialtimber/ui/building";
import { Engine, Preview } from "./engine/client";
import { planBuilding } from "./engine/run";
import type { MixOption, Plan, Progress } from "./engine/run";
import { GRID, PRESETS, START_PROGRAM, blockedWhy, buildingOf, inputsOf, startTypes } from "./model";
import type { ApartmentType, Building, Program } from "./model";
import { LeftPanel, RightPanel, matchOf, paintOf } from "./panels";
import { slabLoad } from "./load";
import type { SlabLoad } from "./load";
import type { Measure } from "./panels";
import type { Layer, Scores } from "./panels";
import { Floors, TRIAL_CSS, stateOf } from "./plan";
import type { Trial } from "./plan";
import { mixScores, optionsDoc } from "../../server/scores";
import { MIX_LINKS } from "./links";
import { MIX_HOW, MIX_HOW_DE } from "./how";
import { T, stageKey } from "./texts";

const START = PRESETS[1];
// The three buildings offered: the small bar, the slab and the L (the engine plans L-shaped floors as two wings).
const MIX_PRESETS = [PRESETS[0], PRESETS[1], L_PRESET];
type Result = { options: MixOption[]; ms: number; gross: number };

export function App() {
  const { state } = useEngine();
  const t = useTexts(T), { num, pct, lang } = useNumbers();
  const engine = useRef<Engine | null>(null);
  if (!engine.current) engine.current = new Engine();
  // the running animation (option A): the candidate the engine is placing, from a second worker, about 7 a second
  const preview = useRef<Preview | null>(null);
  if (!preview.current) preview.current = new Preview();
  const [trial, setTrial] = useState<Trial | undefined>(undefined);
  const [measure, setMeasureOnly] = useState<Measure | null>("mix");
  const [range, setRange] = useState<MeasureRange | null>(null);   // the range on the picked measure's card
  const setMeasure = (m: Measure | null) => { setMeasureOnly(m); setRange(null); };
  // the type under the pointer (a type row of the mix, or an apartment on the canvas): that type stays, the others dim,
  // on the canvas and in the panels
  const [hot, setHot] = useState<string | null>(null);   // the picked measure card, shown on the canvas too
  const live = useRef<{ p: Progress; tick: number } | null>(null);
  const doneOf = (p: Progress, total: number) => p.stage.startsWith("Placing") ? Math.max(1, Math.round(((p.fraction - 0.02) / 0.53) * total)) : 0;
  const endTrial = () => { if (live.current) clearInterval(live.current.tick); live.current = null; preview.current!.stop(); setTrial(undefined); };

  const [b, setB] = useState<Building & { why?: string }>(() => buildingOf(START));
  const [types, setTypes] = useState<ApartmentType[]>(startTypes);
  const [program, setProgram] = useState<Program>({ ...START_PROGRAM, floors: START.floors });
  const [sameFloors, setSameFloors] = useState(false);   // the engine's restricted run: one plan repeated on every storey
  const [result, setResult] = useState<Result | null>(null);
  const [lastRun, setLastRun] = useState<{ ms: number; gross: number } | null>(null);
  const [shown, setShown] = useState(0);
  const [changed, setChanged] = useState(false);
  const [running, setRunning] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState(0);
  // the ranked row under the pointer: shown on the canvas while the pointer is on it; a click keeps it (pick)
  const [peek, setPeek] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState("all");
  const [scores, setScores] = useState<Scores | null>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const runId = useRef(0);
  const stage = useRef<HTMLDivElement | null>(null);

  // ---- changes: every one clears the options ----
  const clear = () => { setPeek(null); runId.current++; setRange(null); setResult(null); setScores(null); setShown(0); setChanged(true); setError(null); };
  const change = (next: Building & { why?: string }) => { setB(next); clear(); };
  // the building: the shared setup of ui, the same as the Structure Check's; a drag changes it live, the
  // drop clears the options as every other change does
  const setup = useBuildingSetup({
    presets: MIX_PRESETS, value: b, onChange: (next, how) => (how?.live ? setB(next) : change(next)), disabled: !!running,
    onPreset: (p) => setProgram((x) => ({ ...x, floors: p.floors })), onFit: () => setFitKey((f) => f + 1),
    onDrawn: () => setLayer(null), onSelect: setLayer,
  });
  const drawing = setup.editor.drawing, closed = setup.closed;
  const inputs = useMemo(() => inputsOf(b, types, program, sameFloors), [b, types, program, sameFloors]);
  const plan: Plan | null = useMemo(() => { if (closed || !b.cores.length) return null; try { return planBuilding(inputs); } catch { return null; } }, [inputs, closed, b.cores.length]);
  const blocked = blockedWhy(b, drawing);

  // ---- generate ----
  const generate = async () => {
    if (blocked || running) return;
    const id = ++runId.current;
    setPeek(null); setError(null); setRange(null); setResult(null); setScores(null); setShown(0); setRunning({ stage: "Starting", fraction: 0 }); setChanged(false);
    endTrial(); setTrial({ cands: [], after: false });
    preview.current!.start(inputs, (c) => { if (runId.current === id) setTrial((t) => { const cands = (t?.cands ?? []).slice(); cands[c.f] = c; return { cands, after: !!t?.after }; }); });
    live.current = { p: { stage: "Starting", fraction: 0 }, tick: window.setInterval(() => { const L = live.current, pv = preview.current!; if (L && pv.total) { const n = doneOf(L.p, pv.total); if (n) pv.want(n); } }, 140) };
    setup.select(null);
    const run = inputs;
    try {
      const r = await engine.current!.run(run, (p) => {
        if (runId.current !== id) return;
        setRunning(p);
        if (live.current) live.current.p = p;
        if (p.fraction >= 0.56) setTrial((t) => (t && !t.after ? { ...t, after: true } : t));
      });
      endTrial();
      if (runId.current !== id) return;
      const gross = (plan?.foot ?? r.foot) * run.program.floors;
      setRunning(null); setResult({ options: r.options, ms: r.ms, gross }); setLastRun({ ms: r.ms, gross }); setPick(0); setSortBy("all"); handPicked.current = false;
      if (!r.options.length) return;
      // the options drop in one by one (agreed option 3: the engine hands them back only at the end of a run)
      const step = Math.max(1, Math.ceil(r.options.length / 24));
      for (let n = step; ; n += step) { if (runId.current !== id) return; setShown(Math.min(n, r.options.length)); if (n >= r.options.length) break; await new Promise((ok) => setTimeout(ok, 45)); }
      // the studio's scores, as they come (furnishable and shape at once, structure later); the Mix stands without them
      setScores({ state: "asking", byIndex: new Map() });
      const doc = optionsDoc(run, r.options.slice(0, 200));
      const got = await mixScores("", doc, (s) => { if (runId.current === id) setScores({ state: s.structure_pending ? "asking" : "done", byIndex: new Map(s.options.map((x) => [x.index, x])), de: s.texts?.de }); });
      if (runId.current !== id) return;
      if (!got.ok) setScores({ state: "off", off: { why: got.why, code: got.code, params: got.params }, byIndex: new Map() });
      else setScores({ state: "done", byIndex: new Map(got.scores.options.map((x) => [x.index, x])), de: got.scores.texts?.de });
    } catch (e) {
      if (runId.current !== id) return;
      setRunning(null); endTrial();
      if ((e as Error).message !== "stopped") setError((e as Error).message);
    }
  };
  // Start over (ui, 2026-12-13): back to what a visitor sees on load, the start building and mix, no options, nothing
  // selected; a run in progress is stopped. Asks first only while there is something to lose.
  const startOver = () => {
    if (running) { engine.current!.stop(); endTrial(); setRunning(null); }
    runId.current++;
    if (drawing) setup.editor.cancelDraw();
    setup.select(null);
    setB(buildingOf(START)); setTypes(startTypes()); setProgram({ ...START_PROGRAM, floors: START.floors }); setSameFloors(false);
    setRange(null); setResult(null); setScores(null); setShown(0); setLastRun(null); setError(null); setChanged(false);
    setPick(0); setSortBy("all"); handPicked.current = false; setLayer(null); setMeasure("mix"); setHot(null);
    setFitKey((f) => f + 1);
  };
  const dirty = changed || !!result || !!running;
  const stop = () => { runId.current++; engine.current!.stop(); endTrial(); setRunning(null); setChanged(true); };
  useEffect(() => () => { engine.current?.stop(); preview.current?.stop(); }, []);   // no run on load: the visitor presses Generate

  // the best row of the sorted column takes the canvas
  const handPicked = useRef(false);
  const bestOf = (key: string, sc: Scores | null, n: number): number => {
    if (!result) return 0;
    const val = (i: number) => { const o = result.options[i], s = sc?.byIndex.get(i); const m = matchOf(types, o.floors); return key === "mix" ? m : key === "all" ? s?.total ?? (sc?.state === "off" ? m / 100 : -1) : key === "furn" ? (s && s.furnishable.available ? s.furnishable.share : -1) : key === "shape" ? s?.shape?.value ?? -1 : s?.structure?.state === "done" ? s.structure.value ?? -1 : -1; };
    let best = 0; for (let i = 1; i < Math.min(n, result.options.length); i++) if (val(i) > val(best)) best = i;
    return best;
  };
  const onSort = (key: string) => { setSortBy(key); handPicked.current = false; setPick(bestOf(key, scores, shown)); };
  const onPick = (i: number) => { handPicked.current = true; setPick(i); };
  // the studio's scores re-rank the table when they are complete: the new top row takes the canvas, unless the visitor
  // has picked one by hand meanwhile
  useEffect(() => { if ((scores?.state === "done" || scores?.state === "off") && !handPicked.current) setPick(bestOf(sortBy, scores, shown)); }, [scores?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the frame ----
  const view = result && peek !== null && peek < result.options.length ? peek : pick;
  const option = result && result.options.length ? result.options[view] ?? result.options[0] : null;
  const floors = option ? option.floors.length : program.floors;
  // Structure picked: the option's slab load from the structure service, drawn under its apartments (load.ts)
  const [load, setLoad] = useState<(SlabLoad & { option: unknown }) | null>(null);
  const wantLoad = measure === "struct" && !!option && !running;
  useEffect(() => {
    if (!wantLoad || load?.option === option) return;
    const ac = new AbortController();
    slabLoad(b, option!, ac.signal).then((l) => setLoad({ ...l, option }), () => {});   // no answer: the plans stay clear, the card says why
    return () => ac.abort();
  }, [wantLoad, option]); // eslint-disable-line react-hooks/exhaustive-deps
  const nShown = floors;   // always the storeys set: the canvas does not jump between setting up, running and the result
  const bounds = useMemo(() => { const s = stackBounds(b.outline.points.length >= 3 ? b.outline.points : [[0, 0], [10, 0], [10, 10], [0, 10]], nShown); return { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1 }; }, [fitKey, nShown]); // eslint-disable-line react-hooks/exhaustive-deps
  const estimate = lastRun && plan ? t.estimate(num(Math.max(1, Math.round((lastRun.ms / 1000) * ((plan.foot * program.floors) / lastRun.gross))))) : undefined;
  // how the run treats the storeys, on the Generate tab: the engine's free run, or its same-floors mode
  const floorsChoice = {
    label: t.floors, value: sameFloors && program.floors >= 2 ? "same" : "mixed", onChange: (id: string) => { setSameFloors(id === "same"); clear(); },
    disabled: program.floors < 2, title: t.floorsOne,
    items: [{ id: "mixed", label: t.floorsMixed, title: t.floorsMixedTitle }, { id: "same", label: t.floorsSame, title: t.floorsSameTitle }],
  };
  const go = running
    ? <RunButton state="running" message={running.stage === "Starting" ? t.starting : stageKey[running.stage] ? t[stageKey[running.stage]] : running.stage}
        detail={doneOf(running, preview.current!.total) ? t.plansOf(num(doneOf(running, preview.current!.total)), num(preview.current!.total)) : pct(running.fraction)} progress={running.fraction} onStop={stop} />
    : blocked ? <RunButton state="blocked" reason={blocked} choice={floorsChoice} />
    : <RunButton state="idle" label={t.generate} estimate={estimate} choice={floorsChoice} onRun={() => void generate()} />;
  // the structure model's raster (32 x 96 nodes of 0.625 m, counted as the structure service counts): a larger building still runs, Structure stays empty
  const tooLarge = useMemo(() => {
    const p = b.outline.points; if (p.length < 3) return null;
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const m = Math.round(w / 0.625), n = Math.round(h / 0.625);
    return Math.min(m, n) + 1 <= 32 && Math.max(m, n) + 1 <= 96 ? null : t.size(num(Math.max(w, h), 2), num(Math.min(w, h), 2));
  }, [b.outline.points, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const largest = t.size(num(59.375, 2), num(19.375, 2));   // 95 and 31 cells of 0.625 m
  const largeHint = tooLarge ? t.largeHint(tooLarge, largest) : undefined;
  const run = <>{go}{largeHint && !drawing ? <div data-ui className="mix-toolarge" role="status"><b>{t.largeTitle}</b> {largeHint}</div> : null}</>;
  const cols = b.columns.length > 0;

  return (
    <AppShell app="mix" engine={running ? "busy" : state} links={MIX_LINKS} how={lang === "de" ? MIX_HOW_DE : MIX_HOW}
      onStartOver={startOver} startOverAsk={dirty ? t.startOverAsk : undefined} leftTitle={t.input} rightTitle={t.result} leftWidth={340} rightWidth={420} run={run} runAt="top"
      rightBadge={result?.options.length ? t.badge(result.options.length) : undefined}
      left={<LeftPanel b={b} closed={closed} running={!!running}
        building={<BuildingSections value={b} setup={setup} open={layer} onOpen={setLayer} disabled={!!running} why={b.why} />}
        types={types} onTypes={(t) => { setTypes(t); clear(); }} program={program} onProgram={(p) => { setProgram((x) => ({ ...x, ...p })); clear(); if (p.floors) setFitKey((f) => f + 1); }}
        onMixReset={() => { setTypes(startTypes()); setProgram((x) => ({ ...START_PROGRAM, floors: x.floors })); clear(); }}
        plan={plan} />}
      right={<RightPanel structHint={tooLarge ? t.largeStruct(tooLarge, largest) : undefined} options={result ? result.options : null} shown={shown} types={types} pick={pick} view={view} onPeek={setPeek} onPick={onPick} sortBy={sortBy} onSort={onSort} scores={scores} changed={changed} running={!!running} measure={measure} onMeasure={setMeasure} onHot={setHot} range={range} setRange={setRange} />}>
      <div className="mix-stage" {...setup.hostProps} ref={(el) => { setup.hostProps.ref.current = el; stage.current = el; }}>
        <ZoomCanvas bounds={bounds} legend={<TypeLegend columns={cols} />} fitKey={`${fitKey}:${nShown}`} pad={90} cursor={drawing ? "crosshair" : undefined}
          onBackground={setup.onBackground} onPointer={setup.onPointer} onView={setup.onView}
          overlay={(view) => setup.overlay(view, { w: stage.current?.clientWidth ?? 1000, h: stage.current?.clientHeight ?? 800 })}>
          {(_v, k) => <>
              <PlanDefs k={k} /><style>{TRIAL_CSS}</style>{hot && /^[\w-]+$/.test(hot) ? <style>{`[data-t]:not([data-t="${hot}"]){opacity:.22;transition:opacity .12s}`}</style> : null}
              {drawing ? null : option || running ? <Floors outline={b.outline.points} cores={b.cores} columns={b.columns} option={option} floors={floors} k={k} running={!!running} trial={trial} paint={paintOf(measure, scores?.byIndex.get(view), option, { t, num, lang })} load={measure === "struct" && load?.option === option ? load.storeys : undefined} onHot={running ? undefined : setHot} /> : <BuildingGhosts b={b} floors={floors} k={k} />}
              {setup.layer(k, { columnState: (id) => stateOf(option?.supports, id) })}
            </>}
        </ZoomCanvas>
        {error ? <div data-ui className="mix-error">{t.engineStopped(error)}</div> : null}
        <div data-ui className="mix-hint">{!running && drawing ? setup.editor.hint : ""}</div>
      </div>
    </AppShell>
  );
}

export { GRID };
