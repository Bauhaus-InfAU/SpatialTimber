// Structure Check: the building set up as in the Apartment Mix, walls drawn
// on the plans (left half), the effect at once in 3D (right half) and on the result panel; Ask the model: the gradient's
// pick, one wall at a time or until a threshold. Every change is checked at once by the structure service.
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, ContextMenu, Icon, Tip3D, UTIL_OVER_SWATCH, ZoomCanvas, textsIn, useEngine, useLang, useTexts, utilColour } from "@spatialtimber/ui";
import type { MeasureRange, Pt } from "@spatialtimber/ui";
import { PRESETS, placeColumns, blockedWhy, buildingOf, floorDy, stackBounds, useBuildingSetup } from "@spatialtimber/ui/building";
import type { Building, BuildingPart } from "@spatialtimber/ui/building";
import { Storeys3D } from "@spatialtimber/ui/storeys3d";
import type { Hover3D, Look3D, Suggestion3D } from "@spatialtimber/ui/storeys3d";
import { check } from "./api";
import type { ApiError, CheckResult, Piece, Wall } from "./api";
import { HOW, HOW_DE } from "./how";
import { TOOL_LINKS } from "./links";
import { LIMITS, addPiece, defaultWalls, canvasBox, coreBoxes, coresCanvas, cutOut, levelAt, loadStoreys, maxDefl, metres, onlyShown, pc, pickAt, pickOnly, pieceLabel, requestOf, sameWall, shownOf, tipOf, wallAt, wallFrom, wallLength, wallsInside } from "./model";
import type { Measure, Pick, Shown } from "./model";
import { AskPanel, LeftPanel, ResultPanel } from "./Panels";
import type { AskMode, Step } from "./Panels";
import { PlansLayer } from "./Plans";
import type { Rec } from "./Plans";
import { T } from "./texts";

// About, "This tool": the people behind the model. People are named here only.

// the 3D's looks for the Slabs | Walls switch: the side shown in the ramp, the other in the slab's quiet grey and
// see-through (the project lead, 2026-12-15)
const OFF_OPACITY = 0.3;
const look3d = (on: Shown): Look3D => ({ slab: on.slabs ? "load" : "plain", walls: on.walls ? "load" : "plain", slabOpacity: on.slabs ? 1 : OFF_OPACITY, wallOpacity: on.walls ? 1 : OFF_OPACITY, hardFrom: 0 });
const START = PRESETS.find((p) => p.key === "slab") ?? PRESETS[1] ?? PRESETS[0];
const SUGGEST = { add: 5, remove: 5 };
// a preset that comes without columns (the small and the long bar) gets the engine's columns, its cores kept: the
// building here always rests on supports, also with the facade off
const withSupports = (n: Building): Building => (n.preset !== "own" && !n.columns.length ? { ...n, withColumns: true, columns: placeColumns(n.outline.points, n.cores, n.facing) } : n);
const stopped = (e: unknown) => (e as Error)?.name === "AbortError";

export function App() {
  const t = useTexts(T), lang = useLang();
  // ---- the building and the walls ----
  const [b, setB] = useState<Building>(() => withSupports(buildingOf(START)));
  const [floors, setFloors] = useState(Math.min(LIMITS.maxFloors, START.floors));
  const [walls, setWalls] = useState<Wall[]>(() => defaultWalls(buildingOf(START), Math.min(LIMITS.maxFloors, START.floors)));
  const [layer, setLayer] = useState<BuildingPart | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [scope, setScope] = useState<"one" | "all">("one");
  const changeBuilding = (next: Building) => { setB(next); setWalls((w) => wallsInside(w, next.outline.points, floors)); };
  const setup = useBuildingSetup({
    value: b, onChange: (next, how) => (how?.live ? setB(withSupports(next)) : changeBuilding(withSupports(next))),
    onPreset: (p) => { const n = Math.min(LIMITS.maxFloors, p.floors); setFloors(n); setWalls(defaultWalls(buildingOf(p), n)); }, onFit: () => setFitKey((f) => f + 1),
    onDrawn: () => setLayer(null), onSelect: setLayer,
  });
  const outlining = setup.editor.drawing;
  const setupMode = layer !== null || outlining || setup.closed;
  const blocked = blockedWhy(b, outlining, LIMITS);

  // ---- what is shown ----
  const [tab, setTab] = useState<"check" | "ask">("check");
  // the facade's walls: off by default, the building standing on its cores and the walls drawn (the project lead, 2026-12-15)
  const [facade, setFacade] = useState(false);
  const [measure, setMeasure] = useState<Measure>("util");
  const [range, setRange] = useState<MeasureRange | null>(null);
  const [fit3, setFit3] = useState(0);
  const [mode3d, setMode3d] = useState<"compact" | "exploded">("exploded");
  const [focus, setFocus] = useState<number | null>(null);
  const [focus3, setFocus3] = useState<number | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const box3 = useRef<HTMLDivElement | null>(null);
  const [tipAt, setTipAt] = useState<{ in: "plans" | "3d"; x: number; y: number } | null>(null);   // the hover label's point, px in its view
  const [show, setShow] = useState<Shown>({ slabs: true, walls: true });
  const [drawing, setDrawing] = useState<{ wall: Wall; label: string } | null>(null);
  const [menu, setMenu] = useState<{ wall: Wall; x: number; y: number } | null>(null);

  // ---- the answers: the building as drawn, and without inner walls (the 100 % of deflection) ----
  const [res, setRes] = useState<CheckResult | null>(null);
  const [before, setBefore] = useState<CheckResult | null>(null);
  const [beforeSame, setBeforeSame] = useState(false);   // was "before" the same building (only its walls changed)?
  const [empty, setEmpty] = useState<CheckResult | null>(null);
  const [pending, setPending] = useState(false);
  // a failed answer: the service's error code ("network" when it did not answer) and its English message
  const [error, setError] = useState<{ code: string; msg: string } | null>(null);
  const errOf = (e: unknown) => ({ code: (e as ApiError).code ?? "network", msg: (e as Error).message });
  const req = useMemo(() => requestOf(b, floors, facade), [b, floors, facade]);
  const reqKey = JSON.stringify(req), wallsKey = JSON.stringify(walls);
  const shown = useRef<{ key: string; res: CheckResult } | null>(null);
  useEffect(() => {
    if (blocked) return;
    const ac = new AbortController();
    const t = window.setTimeout(() => { check(req, [], undefined, ac.signal).then(setEmpty).catch((e) => { if (!stopped(e)) setError(errOf(e)); }); }, 120);
    return () => { window.clearTimeout(t); ac.abort(); };
  }, [reqKey, blocked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (blocked) { setPending(false); return; }
    const ac = new AbortController(), key = reqKey + "|" + wallsKey;
    setPending(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await check(req, walls, tab === "ask" ? SUGGEST : undefined, ac.signal);
        // "before": the answer shown before the building or its walls last changed
        if (shown.current && shown.current.key !== key) { setBefore(shown.current.res); setBeforeSame(shown.current.key.startsWith(reqKey + "|")); }
        shown.current = { key, res: r };
        setRes(r); setError(null); setRecN(0); setPending(false);
      } catch (e) { if (!stopped(e)) { setError(errOf(e)); setPending(false); } }
    }, 60);
    return () => { window.clearTimeout(t); ac.abort(); };
  }, [reqKey, wallsKey, tab, blocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const cores = useMemo(() => coreBoxes(b), [b]);
  const d0 = empty ? maxDefl(empty) : res ? maxDefl(res) : 1;
  const dRef = empty?.measures.max_disp_mm || res?.measures.max_disp_mm || 1;
  const live = res && !blocked ? res : null;
  const errText = error ? t.errService(error.code, error.msg) : null;
  const storeys = useMemo(() => (live ? loadStoreys(live, measure, d0, cores) : null), [live, measure, d0, cores]);
  const onMeasure = (m: Measure) => { setMeasure(m); setRange(null); };
  // the plans and the 3D colour one side, slabs or walls, the other plain; the panel counts both
  const colourOn = shownOf(measure, show);
  const drawn = useMemo(() => (storeys ? onlyShown(storeys, colourOn) : null), [storeys, colourOn.slabs, colourOn.walls]); // eslint-disable-line react-hooks/exhaustive-deps
  const look = useMemo(() => look3d(colourOn), [colourOn.slabs, colourOn.walls]); // eslint-disable-line react-hooks/exhaustive-deps
  // a toggle turns its side on or off; the last one on stays on
  const toggle = (side: keyof Shown) => setShow((s) => { const n = { ...s, [side]: !s[side] }; return n.slabs || n.walls ? n : s; });

  // ---- Ask the model ----
  const [askMode, setAskMode] = useState<AskMode>("add");
  const [threshold, setThreshold] = useState(1);
  const [recN, setRecN] = useState(0);
  const [history, setHistory] = useState<Step[]>([]);
  // the run's status line, kept as words to say (so a switch of the language says it again in the other)
  const [status, setStatus] = useState<{ say: () => string } | null>(null);
  const say = (f: () => string) => setStatus({ say: f });
  const [auto, setAuto] = useState(false);
  const autoId = useRef(0);
  const recs: Piece[] = live?.suggest?.[askMode] ?? [];
  const recPiece = tab === "ask" && recs.length ? recs[recN % recs.length] : null;
  const rec: Rec | null = recPiece ? { piece: recPiece, kind: askMode, label: pieceLabel(recPiece, askMode) } : null;
  const apply = (ws: Wall[], p: Piece) => (askMode === "add" ? addPiece(ws, p) : cutOut(ws, p));
  const applyRec = () => {
    if (!recPiece) return;
    setWalls((ws) => apply(ws, recPiece)); setHistory((h) => [...h, { p: recPiece, after: recPiece.measures.p99_util }]); setStatus(null);
  };
  const runAuto = async () => {
    const id = ++autoId.current, adding = askMode === "add", th = threshold;
    const tt = () => textsIn(T);
    let ws = walls, cur = live?.suggest ? live : null, n = 0;
    setAuto(true); say(() => (adding ? tt().adding : tt().removing));
    try {
      while (autoId.current === id && n < 40) {
        if (!cur?.suggest) cur = await check(req, ws, SUGGEST);
        if (autoId.current !== id) return;
        const u = cur.measures.p99_util, p = cur.suggest![askMode][0], k = n;
        if (adding && u <= th) { say(() => (k ? tt().underAfter(pc(th), k) : tt().alreadyUnder(pc(th)))); break; }
        if (!p) { say(() => (adding ? tt().noneToAdd : tt().noneToRemove)); break; }
        if (!adding && p.measures.p99_util > th) { say(() => (k ? tt().nextOverAfter(pc(th), k) : tt().nextOver(pc(th)))); break; }
        ws = apply(ws, p); n++;
        const r = n;
        setWalls(ws); setHistory((h) => [...h, { p, after: p.measures.p99_util }]); say(() => (adding ? tt().addingRound(r) : tt().removingRound(r)));
        cur = null;
      }
    } catch (e) { const code = (e as ApiError).code ?? "network", msg = (e as Error).message; say(() => tt().stoppedWith(code, msg)); }
    finally { if (autoId.current === id) setAuto(false); }
  };
  const stopAuto = () => { autoId.current++; setAuto(false); say(() => textsIn(T).stopped); };
  // a new building (outline, cores, supports, floors) starts the Ask story afresh: its history belongs to the old one
  useEffect(() => { autoId.current++; setAuto(false); setHistory([]); setStatus(null); setRecN(0); }, [b, floors]);

  // ---- the plans: pointer ----
  const o = b.outline.points;
  const levels = live ? live.storeys.length : floors;
  const drag = useRef<{ level: number; from: Pt; wall: Wall | null; moved: boolean } | null>(null);
  const onLevelPoint = (c: Pt, level: number): Pt => { const bb = canvasBox(o); return [c[0], -(c[1] - floorDy(level, bb.h))]; };
  const onPointer = (kind: "down" | "move" | "up", c: Pt, e: React.PointerEvent, view: { s: number; tx: number; ty: number }): boolean | void => {
    if (setupMode) return setup.onPointer(kind, c, e);
    const tol = 8 / view.s;
    if (kind === "down") {
      if (e.button !== 0 || auto) return false;
      const hit = levelAt(c, o, levels);
      if (!hit || hit.level >= floors) return false;            // off the floors (or on the roof): the canvas pans
      setMenu(null);
      drag.current = { level: hit.level, from: hit.p, wall: wallAt(walls, hit.level, hit.p, tol), moved: false };
      return true;
    }
    if (kind === "move") {
      const d = drag.current;
      if (d) {
        const p = onLevelPoint(c, d.level), w = wallFrom(d.level, d.from, p);
        if (w && Math.hypot(p[0] - d.from[0], p[1] - d.from[1]) > 0.3) { d.moved = true; setDrawing({ wall: w, label: metres(wallLength(w)) }); }
        else if (d.moved) setDrawing(null);
        return;
      }
      const hit = levelAt(c, o, levels, 0.2);
      setFocus(hit?.level ?? null);
      setPick(hit && live ? pickAt(live, walls, facade ? o : [], hit.level, hit.p, tol, pickOnly(colourOn), cores) : null);
      setTipAt({ in: "plans", x: c[0] * view.s + view.tx, y: c[1] * view.s + view.ty });
      return;
    }
    const d = drag.current; drag.current = null;
    if (!d) return false;
    const end = onLevelPoint(c, d.level), drawn = wallFrom(d.level, d.from, end);
    if (drawn && Math.hypot(end[0] - d.from[0], end[1] - d.from[1]) > 0.3) {
      const w = drawn, ks = scope === "all" ? Array.from({ length: floors }, (_, k) => k) : [w.storey];
      setWalls((ws) => [...ws, ...ks.map((k) => ({ ...w, storey: k })).filter((x) => !ws.some((y) => sameWall(x, y)))]);
    } else if (d.wall) setMenu({ wall: d.wall, x: c[0] * view.s + view.tx, y: c[1] * view.s + view.ty });
    setDrawing(null);
    return true;
  };
  const menuPick = (id: string) => {
    const m = menu; setMenu(null);
    if (!m) return;
    const all = Array.from({ length: floors }, (_, k) => k);
    if (id === "out") setWalls((ws) => ws.filter((w) => !sameWall(w, m.wall)));
    if (id === "out-all") setWalls((ws) => cutOut(ws, { storeys: all, a: m.wall.a, b: m.wall.b }));
    if (id === "copy") setWalls((ws) => [...ws, ...all.map((k) => ({ ...m.wall, storey: k })).filter((x) => !ws.some((y) => sameWall(x, y)))]);
  };
  const menuWall = menu && live ? live.storeys[menu.wall.storey]?.walls.filter((w) => w.role === "interior" && Math.abs((w.a[0] - menu.wall.a[0]) * (menu.wall.b[1] - menu.wall.a[1]) - (w.a[1] - menu.wall.a[1]) * (menu.wall.b[0] - menu.wall.a[0])) < 1e-6) : null;
  const menuU = menuWall?.length ? Math.max(...menuWall.map((w) => w.u)) : null;

  // ---- start over ----
  const startOver = () => {
    autoId.current++; setAuto(false);
    if (outlining) setup.editor.cancelDraw();
    setup.select(null); setLayer(null);
    setB(withSupports(buildingOf(START))); setFloors(Math.min(LIMITS.maxFloors, START.floors)); setWalls(defaultWalls(buildingOf(START), Math.min(LIMITS.maxFloors, START.floors)));
    setTab("check"); setMeasure("util"); setRange(null); setMode3d("exploded"); setFocus(null); setPick(null); setMenu(null); setDrawing(null); setShow({ slabs: true, walls: true }); setFacade(false);
    setBefore(null); shown.current = null; setHistory([]); setStatus(null); setRecN(0); setAskMode("add"); setThreshold(1);
    setFitKey((f) => f + 1);
  };
  const dirty = JSON.stringify(walls) !== JSON.stringify(defaultWalls(buildingOf(START), Math.min(LIMITS.maxFloors, START.floors))) || facade || b.preset !== START.key || floors !== START.floors || tab !== "check";

  // ---- the frame ----
  const bounds = useMemo(() => { const s = stackBounds(o.length >= 3 ? o : [[0, 0], [10, 0], [10, 10], [0, 10]], floors + 1); return { x0: s.x0, y0: s.y0, x1: s.x1, y1: s.y1 }; }, [fitKey, floors]); // eslint-disable-line react-hooks/exhaustive-deps
  const stage = useRef<HTMLDivElement | null>(null);
  const shownFocus = focus ?? focus3;
  // the hover label: the element under the pointer on the plans, the shown measure's value, quiet while drawing or in a menu
  const tip = pick && live && !setupMode && !menu && !drawing ? tipOf(live, pick, measure, d0) : null;
  const tipEl = (where: "plans" | "3d") => tip && tipAt?.in === where
    ? <Tip3D x={tipAt.x} y={tipAt.y} label={tip.label} value={pc(tip.value)} swatch={measure === "util" && tip.value > 1 ? UTIL_OVER_SWATCH : utilColour(Math.min(0.999, tip.value))} /> : null;
  // the 3D's hover: the wall or slab spot under the pointer, as the same pick as on the plans (only the shown side)
  const onHover3 = (h: Hover3D | null) => {
    const st = h && live && drawn ? drawn[h.level] : null;
    let p: Pick | null = null;
    if (h && st && live) {
      if (h.kind === "wall" && colourOn.walls && h.wall != null) { const w = st.walls[h.wall]; if (w) p = pickAt(live, walls, facade ? o : [], h.level, [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], 0.05, "wall", cores); }
      if (h.kind === "slab" && colourOn.slabs && h.cell != null) { const c = st.slab[h.cell]; if (c) p = pickAt(live, walls, o, h.level, [c.x + 0.3125, c.y + 0.3125], 0, "slab"); }
    }
    // kept inside the 3D box (it clips): the label stands centred above the point, about 170 px wide and 40 px tall
    const W = box3.current?.clientWidth ?? 480, x = h ? Math.min(W - 90, Math.max(90, h.px[0])) : 0, y = h ? Math.max(46, h.px[1]) : 0;
    setPick(p); setTipAt(p && h ? { in: "3d", x, y } : null);
  };
  useEffect(() => { setPick(null); setTipAt(null); }, [colourOn.slabs, colourOn.walls]);
  const suggestions: Suggestion3D[] = rec ? [{ level: rec.piece.storeys, a: rec.piece.a, b: rec.piece.b, change: rec.kind, strong: true }] : [];
  const field = tab === "ask" && live?.suggest ? { rows: live.suggest.field, mode: askMode } : null;
  const switchTab = (t: "check" | "ask") => { stopAuto(); setStatus(null); setTab(t); };
  const tabs = (
    <div className="st-seg" role="tablist" aria-label={t.scenario}>
      <button type="button" role="tab" aria-selected={tab === "check"} className={tab === "check" ? "active" : ""} onClick={() => switchTab("check")}>{t.tabCheck}</button>
      <button type="button" role="tab" aria-selected={tab === "ask"} className={tab === "ask" ? "active" : ""} onClick={() => switchTab("ask")}>{t.tabAsk}</button>
    </div>
  );
  const { state } = useEngine(pending);
  const left = <LeftPanel b={b} setup={setup} layer={layer} onLayer={setLayer} floors={floors} onFloors={(n) => { setFloors(n); setWalls((ws) => [...ws.filter((w) => w.storey < n), ...defaultWalls(b, n).filter((w) => w.storey >= floors)]); setFitKey((f) => f + 1); }}
    scope={scope} onScope={setScope} facade={facade} onFacade={setFacade} nWalls={walls.length} onClearWalls={() => setWalls([])} tab={tab} disabled={auto} />;
  // the 3D: on top of the result sidebar, fitted to its box; drag turns it, the wheel zooms, Fit turns it back
  const view3d = (
    <div className="sc-3dbox">
      <div className="sc-3dbox-head">
        <b>3D</b>
        <div className="sc-3dbox-show" role="group" aria-label={t.show3d}>
          {(["slabs", "walls"] as const).map((side) => {
            const why = measure === "defl" ? (side === "walls" ? t.whyDeflWalls : t.whyDeflSlabs) : colourOn[side] && !colourOn[side === "slabs" ? "walls" : "slabs"] ? t.oneStays : undefined;
            return (
              <label key={side} className="st-toggle" title={why}>
                <span>{side === "slabs" ? t.slabs : t.walls}</span>
                <input type="checkbox" checked={colourOn[side]} disabled={measure === "defl"} onChange={() => toggle(side)} /><span className="track" />
              </label>
            );
          })}
        </div>
        <div className="st-seg sc-3dbox-seg" role="tablist" aria-label="3D">
          <button type="button" role="tab" aria-selected={mode3d === "compact"} className={mode3d === "compact" ? "active" : ""} onClick={() => setMode3d("compact")}>{t.compact}</button>
          <button type="button" role="tab" aria-selected={mode3d === "exploded"} className={mode3d === "exploded" ? "active" : ""} onClick={() => setMode3d("exploded")}>{t.exploded}</button>
        </div>
      </div>
      <div className="sc-3dbox-body" ref={box3}>
        {live && storeys && !setupMode ? (
          <Storeys3D key={fit3} storeys={drawn ?? storeys} outline={o} supports={live.supports} storeyH={3} mode={mode3d} focus={shownFocus} look={look} onHover={onHover3}
            suggestions={suggestions} cores={coresCanvas(b)} selected={menu ? [[menu.wall.a, menu.wall.b]] : []} range={range}
            onLevel={setFocus3} tags={(k) => (k >= floors ? t.roof : t.floorN(k + 1))} label={t.label3d} />
        ) : <div className="sc-3d-empty">{blocked ?? (setupMode ? t.setBuilding3d : t.asking)}</div>}
        {tipEl("3d")}
        <div className="sc-3dbox-foot"><span>{t.turnZoom}</span><button type="button" className="st-btn st-btn--panel st-btn--sm sc-3dbox-fit" onClick={() => setFit3((k) => k + 1)}><Icon name="fit" />{t.fit}</button></div>
      </div>
    </div>
  );
  const panel = tab === "check"
    ? <ResultPanel res={live} before={before} beforeSame={beforeSame} storeys={storeys ?? []} d0={d0} dRef={dRef} measure={measure} onMeasure={onMeasure} range={range} onRange={setRange} pick={pick} error={blocked ?? errText} />
    : <AskPanel res={live} mode={askMode} onMode={(m) => { setAskMode(m); setRecN(0); setHistory([]); setStatus(null); }}
      threshold={threshold} onThreshold={setThreshold} onRun={() => void runAuto()} running={auto} onStop={stopAuto} rec={recPiece} recN={recN % Math.max(1, recs.length)} nRecs={recs.length} onApply={applyRec} onNextBest={() => setRecN((n) => n + 1)} history={history} status={status?.say() ?? null} error={blocked ?? errText} dRef={dRef} />;
  const right = <>{view3d}{panel}</>;

  return (
    <AppShell app="structure" engine={pending ? "busy" : state} links={TOOL_LINKS} how={lang === "de" ? HOW_DE : HOW} headerRight={tabs}
      onStartOver={startOver} startOverAsk={dirty ? t.startOverAsk : undefined}
      leftTitle={t.input} rightTitle={t.result} leftWidth={340} rightWidth={480} left={left} right={right}>
      <div className="sc-stage">
        <div className="sc-plans" {...setup.hostProps} ref={(el) => { setup.hostProps.ref.current = el; stage.current = el; }} onPointerLeave={() => { setFocus(null); setPick(null); setTipAt(null); }}>
          <div className="sc-head" data-ui><b>{t.plans}</b><span>{setupMode ? t.plansSetup : t.plansDraw}</span></div>
          <ZoomCanvas bounds={bounds} fitKey={`${fitKey}:${floors}:${tab}`} pad={56} legendReserve={0} minFit={3} cursor={outlining || !setupMode ? "crosshair" : undefined}
            onBackground={() => { setMenu(null); setup.onBackground(); }} onPointer={onPointer} onView={setup.onView}
            overlay={(view) => <>
              {setupMode ? setup.overlay(view, { w: stage.current?.clientWidth ?? 800, h: stage.current?.clientHeight ?? 800 }) : null}
              {menu ? <div data-ui><ContextMenu look="list" x={menu.x} y={menu.y} title={t.menuTitle(metres(wallLength(menu.wall)))} sub={t.menuSub(menu.wall.storey + 1, menuU != null ? pc(menuU) : null)}
                entries={[{ id: "out", label: t.takeOut, icon: "bin" }, ...(floors > 1 ? [{ id: "out-all", label: t.takeOutAll, icon: "bin" as const }, { id: "copy", label: t.copyAll, icon: "duplicate" as const }] : [])]}
                onPick={menuPick} onClose={() => setMenu(null)} /></div> : null}
              {tipEl("plans")}
            </>}>
            {(_v, k) => <PlansLayer k={k} b={b} setup={setup} setupMode={setupMode} floors={floors} storeys={drawn} off={{ slabs: !colourOn.slabs, walls: !colourOn.walls }} range={range} walls={walls} pending={pending}
              focus={shownFocus} pick={pick} drawing={drawing} selected={menu?.wall ?? null} field={field} rec={rec} />}
          </ZoomCanvas>
          {outlining ? <div data-ui className="sc-hint">{setup.editor.hint}</div> : null}
        </div>
      </div>
    </AppShell>
  );
}
