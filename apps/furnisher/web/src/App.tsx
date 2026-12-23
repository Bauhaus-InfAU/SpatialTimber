// Furnisher: one drawing mode. A plan comes from the archive (one is loaded at the start) or is drawn from scratch,
// over an uploaded image if wanted; any plan can be changed (drag walls, move rooms, add rooms and doors) and the engine
// furnishes it again at every change. (2026-12-11)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FURNISHER_LINKS } from "./links";
import { FURNISHER_HOW, FURNISHER_HOW_DE, SCORE_SECTION, SCORE_SECTION_DE } from "./how";
import { AppShell, CanvasPill, ErrorNote, Icon, RunLine, RampLegend, Tag, num, openHowItWorks, useLang } from "@spatialtimber/ui";
import type { EngineState } from "@spatialtimber/ui";
import { Canvas } from "./Canvas";
import type { PieceAction, Sel, Tool } from "./Canvas";
import { ArchivePanel, DrawPanel, ResultPanel, ScaleCard, WallsPanel } from "./panels";
import { Engine } from "./engine/client";
import type { Where } from "./engine/client";
import type { Answer, Pt, Rules, RunRules } from "./engine/types";
import { ROOM_TYPES, WALL_SET, area, deleteWindow, emptyPlan, furnisherName, planOfCase, requestOf, roomLabel, verdictOf } from "./model";
import type { Plan, RoomVerdict } from "./model";
import { moveOf, pieceKey, stepsOf, violationText } from "./pieces";
import type { Case, Doc } from "./model";
import { useHistory } from "./history";
import { ROOMS, RulesPanel, entryOf, roomKey } from "./rules";
import { EditorInspector, EditorStage, useVariantEditor, variantOf } from "./editor";
import type { EditTarget } from "./editor";
import type { Weights } from "./rules";
import { tx } from "./texts";
import "./app.css";

const NO_WEIGHTS: Weights = {};   // one object, so an unchanged document keeps its weights equal
const START_CASE = "81a5b061";   // a 3-room apartment whose bathroom already needs the smaller bathtub


const TOOLS: { t: Tool; label: () => string; key: string }[] = [
  { t: "select", label: () => tx().toolSelect, key: "V" }, { t: "rect", label: () => tx().toolRoom, key: "R" }, { t: "poly", label: () => tx().toolFreeRoom, key: "P" }, { t: "door", label: () => tx().toolDoor, key: "D" }, { t: "window", label: () => tx().toolWindow, key: "W" },
];

export function App() {
  // the language: every part of the page draws again on a switch (ui's one state, the header's EN DE)
  const lang = useLang(), t = tx();
  const h = useHistory<Doc>({ plan: emptyPlan(), image: null, walls: WALL_SET });
  const doc = h.now;
  const [cases, setCases] = useState<Case[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [sel, setSel] = useState<Sel>(null);
  const [newType, setNewType] = useState("Bedroom");
  const [zones, setZones] = useState(false);
  const [scoreView, setScoreView] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [ask, setAsk] = useState<null | { title: string; go: () => void; text?: string; ok?: string }>(null);
  const [epoch, setEpoch] = useState(0);   // bumped by Start over: panels with their own state (filters, open cards) start fresh
  const [scaleLine, setScaleLine] = useState<[Pt, Pt] | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ans: Answer; ids: string[]; ms: number } | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  // the rules panel's edits (library and placement order, weights) live in the document: Undo and Redo go over them too
  const custom = doc.custom ?? null, weights = doc.weights ?? NO_WEIGHTS;
  const setCustom = (r: Rules | null) => h.apply((d) => ({ ...d, custom: r }));
  const setWeights = (w: Weights) => h.apply((d) => ({ ...d, weights: w }));
  const [editing, setEditing] = useState<EditTarget | null>(null);   // the variant open in the variant editor
  const ed = useVariantEditor(editing, custom ?? rules);
  // Save: the variant goes into this session's rules (replacing the one edited, or at the end of the piece's variants)
  const saveVariant = (asNew: boolean) => {
    const r0 = custom ?? rules; if (!editing || !r0 || !ed.d) return;
    const r = structuredClone(r0), e = entryOf(r, editing.cat, editing.name, editing.apt); if (!e) return;
    const v = variantOf(ed.d), vs = e.pieces[0].variants;
    if (!asNew && editing.index != null) vs[editing.index] = v; else vs.push(v);
    setCustom(JSON.stringify(r) === JSON.stringify(rules) ? null : r); setEditing(null);
  };   // a room hovered in the archive strip, lit on the plan
  const [focus, setFocus] = useState<{ key: string; name: string; apt: number; n: number } | null>(null);   // the rules panel opened at a piece
  const onPiece = (a: PieceAction, s: { room: string; i: number; name: string }) => {
    const out = v.rooms[s.room]?.out, st = out?.steps[s.i], apt = res?.ans.aptType ?? doc.plan.aptType ?? 3; if (!out || !st) return;
    const key = roomKey(out.name), rm = ROOMS.find((x) => x.key === key); if (!rm) return;
    if (a === "rules") { setFocus({ key, name: st.furnitureName, apt, n: Date.now() }); return; }
    setEditing({ key, cat: rm.cat, name: st.furnitureName, apt, index: a === "edit" ? st.selectedVariant ?? 0 : null, from: a === "newVariant" ? st.selectedVariant ?? 0 : null, roomType: rm.type });
  };
  const [quiet, setQuiet] = useState(0);   // undo and redo: the canvas brings their answers in without motion
  const [pdf, setPdf] = useState(false);
  useEffect(() => { fetch("/api/docs/howoge.pdf", { method: "HEAD" }).then((r) => setPdf(r.ok && (r.headers.get("content-type") ?? "").includes("pdf"))).catch(() => setPdf(false)); }, []);
  const [engineErr, setEngineErr] = useState<string | null>(null);
  const [where, setWhere] = useState<Where | null>(null);
  const engine = useRef<Engine | null>(null);

  // ---- the engine: every change of the plan is furnished again (latest wins) ---------------------------------------
  useEffect(() => {
    try { const e = new Engine(); e.onBusy = setBusy; e.onError = setEngineErr; void e.ready.then(setWhere); engine.current = e; e.defaults().then(setRules).catch(() => setRules(null)); } catch (e) { setEngineErr(String(e)); }
  }, []);
  const { req, ids } = useMemo(() => requestOf(doc.plan), [doc.plan]);
  useEffect(() => {
    if (!engine.current) return;
    if (!req.rooms.length) { setRes(null); return; }
    // the rules panel's rules and weights go to the engine for this request (furnish(request, rules)); none: the pinned ones
    const w = Object.keys(weights).length ? Object.fromEntries(Object.entries(weights).map(([k, ws]) => { const t = ws.reduce((a, b) => a + b, 0) || 1; return [k, ws.map((x) => x / t)]; })) : undefined;
    const run: RunRules | undefined = custom || w ? { ...(custom ?? {}), ...(w ? { weights: w } : {}) } : undefined;
    engine.current.furnish(req, (ans, ms) => { if (ans.error && !ans.rooms?.length) setEngineErr(ans.error); else setRes({ ans, ids, ms }); }, run);
  }, [req, ids, custom, weights]);
  const v0 = useMemo(() => {
    if (!res) return { rooms: {}, score: null, complete: false };
    const known = res.ids.every((id) => doc.plan.rooms.some((r) => r.id === id));
    return known ? verdictOf(doc.plan, res.ids, res.ans) : { rooms: {}, score: null, complete: false };
  }, [res, doc.plan]);
  // pieces placed by hand: the engine's checkPlacement on each (its rules: inside the room, free area clear, no overlap,
  // doors clear, against a wall unless free standing). A piece that breaks a rule takes its room's score
  const [bad, setBad] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const e = engine.current; if (!e) return;
    const jobs: Promise<[string, string[]]>[] = [];
    for (const r of doc.plan.rooms) {
      const out = v0.rooms[r.id]?.out, en = furnisherName(r.type); if (!out || !en) continue;
      const all = stepsOf(out, r.id, doc.moves);
      for (const x of all) {
        if (!x.moved) continue;
        const others = all.filter((o) => o !== x);
        const shape = (st: typeof x.step) => ({ furnitureName: st.furnitureName, bbox: st.bbox, smallBbox: st.smallBbox });
        const input = { room: { name: out.name || en, polygon: r.polygon }, doors: doc.plan.doors, piece: shape(x.step), others: others.map((o) => shape(o.step)) };
        jobs.push(e.check(input).then((c) => [pieceKey(r.id, x.i, x.step.furnitureName), c.violations.map((vi) => violationText(vi, others.map((o) => o.step.furnitureName)))] as [string, string[]]));
      }
    }
    let live = true;
    Promise.all(jobs).then((rs) => { if (live) setBad(Object.fromEntries(rs.filter(([, t]) => t.length))); });
    return () => { live = false; };
  }, [v0, doc.plan, doc.moves, lang]);
  const v = useMemo(() => withChecks(doc.plan, v0, bad), [doc.plan, v0, bad]);

  // ---- loading ------------------------------------------------------------------------------------------------------
  // another apartment keeps the rules as they are; Start over passes keepRules false
  const loadCase = useCallback((c: Case, keepRules = true) => { h.reset({ plan: planOfCase(c), image: null, walls: { ...h.now.walls, side: "inner" }, ...(keepRules ? { custom: h.now.custom, weights: h.now.weights } : {}) }); setCaseId(c.id); setSel(null); setTool("select"); setScaleLine(null); setFitKey((k) => k + 1); }, [h]);
  useEffect(() => {
    fetch("cases.json").then((r) => { if (!r.ok) throw new Error(`cases.json: ${r.status}`); return r.json(); })
      .then((d: { cases: Case[] }) => { setCases(d.cases); const c = d.cases.find((x) => x.id === START_CASE) ?? d.cases[0]; if (c) loadCase(c); })
      .catch((e) => setLoadErr(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const guard = (title: string, go: () => void) => (h.dirty || doc.image ? setAsk({ title, go }) : go());
  // Start over (all changes are temporary and local, and the app must be able to start from scratch):
  // the start apartment, the pinned rules and weights, no filters, no selection, no history. Nothing is stored anywhere.
  const startOver = () => {
    setLit(null); setEditing(null); setEpoch((e) => e + 1);
    const c = cases?.find((x) => x.id === START_CASE) ?? cases?.[0]; if (c) loadCase(c, false); else { h.reset({ plan: emptyPlan(), image: null, walls: h.now.walls }); setCaseId(null); }
  };
  // the header asks first only while there is work to lose (ui AppHeader)
  const atStart = !h.dirty && !doc.image && !custom && !Object.keys(weights).length && (caseId === START_CASE || !cases);
  const pick = (c: Case) => guard(t.askLoad(+c.type[0], c.id), () => loadCase(c));
  const empty = () => guard(t.askEmpty, () => { h.reset({ plan: emptyPlan(), image: null, walls: doc.walls, custom: doc.custom, weights: doc.weights }); setCaseId(null); setSel(null); setTool("rect"); setFitKey((k) => k + 1); });

  // ---- edits --------------------------------------------------------------------------------------------------------
  const del = useCallback(() => {
    if (!sel) return;
    if (sel.kind === "room") h.apply((d) => ({ ...d, plan: { ...d.plan, rooms: d.plan.rooms.filter((r) => r.id !== sel.id) } }));
    else if (sel.kind === "door") h.apply((d) => ({ ...d, plan: { ...d.plan, doors: d.plan.doors.filter((_, i) => !sel.pts.includes(i)) } }));
    else if (sel.kind === "window") h.apply((d) => ({ ...d, plan: deleteWindow(d.plan, sel.id, sel.i) }));
    else return;
    setSel(null);
  }, [sel, h]);
  const setType = (id: string, t: string) => h.apply((d) => ({ ...d, plan: { ...d.plan, rooms: d.plan.rooms.map((r) => (r.id === id ? { ...r, type: t } : r)) } }));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if (editing) return;   // the variant editor has its own keys
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) h.redo(); else h.undo(); setQuiet((q) => q + 1); setSel(null); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); h.redo(); setQuiet((q) => q + 1); setSel(null); return; }
      if (mod) return;
      if (sel?.kind === "piece" && e.key.toLowerCase() === "r") return;   // R turns the selected piece (the canvas)
      if (sel?.kind === "node" && (e.key === "Delete" || e.key === "Backspace")) return;   // the canvas removes the point
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); del(); return; }
      const t = TOOLS.find((x) => x.key === e.key.toUpperCase()); if (t) setTool(t.t);
      if (e.key.toUpperCase() === "F") setFitKey((k) => k + 1);
      if (e.key.toUpperCase() === "Z") setZones((z) => !z);
      if (e.key.toUpperCase() === "S") setScoreView((z) => !z);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [h, del, editing, sel]);

  // ---- image --------------------------------------------------------------------------------------------------------
  const onImage = (src: string, w: number, hh: number) => {
    const pts = doc.plan.rooms.flatMap((r) => r.polygon);
    const width = pts.length ? Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])) + 2 : 14;
    const m = width / w, x0 = pts.length ? Math.min(...pts.map((p) => p[0])) - 1 : 0, y0 = pts.length ? Math.max(...pts.map((p) => p[1])) + 1 : hh * m;
    h.apply({ ...doc, image: { src, w, h: hh, x: x0, y: y0, m, opacity: 0.55 } });
    setTool("scale"); setFitKey((k) => k + 1);
  };
  const applyScale = (len: number) => {
    const img = doc.image; if (!img || !scaleLine) return;
    const [a, b] = scaleLine, now = Math.hypot(b[0] - a[0], b[1] - a[1]), m2 = (img.m * len) / now;
    const u = (a[0] - img.x) / img.m, w = (img.y - a[1]) / img.m;
    h.apply({ ...doc, image: { ...img, m: m2, x: a[0] - u * m2, y: a[1] + w * m2 } });
    setScaleLine(null); setTool("select"); setFitKey((k) => k + 1);
  };

  const state: EngineState = engineErr ? "down" : !where ? "unknown" : busy ? "busy" : "ready";
  const nRooms = req.rooms.length;
  return (
    <AppShell app="furnisher" engine={state} links={FURNISHER_LINKS} how={lang === "de" ? FURNISHER_HOW_DE : FURNISHER_HOW}
      onStartOver={startOver} startOverAsk={atStart ? undefined : t.startOverAsk}
      headerRight={<>
        <button className="st-topbtn" onClick={() => { h.undo(); setQuiet((q) => q + 1); setSel(null); }} disabled={!h.canUndo} title={t.undoKey}><Icon name="undo" /><span>{t.undo}</span></button>
        <button className="st-topbtn" onClick={() => { h.redo(); setQuiet((q) => q + 1); setSel(null); }} disabled={!h.canRedo} title={t.redoKey}><Icon name="redo" /><span>{t.redo}</span></button>
      </>}
      left={<>
        <DrawPanel image={doc.image} tool={tool} onTool={setTool} onLoad={onImage} onEmpty={empty}
          onChange={(b, commit) => (commit ? h.commit() : h.preview({ ...doc, image: b }))} onRemove={() => { h.apply({ ...doc, image: null }); setTool("select"); }} />
        {loadErr ? <ErrorNote title={t.archiveFailed} text={loadErr} onRetry={() => location.reload()} /> : null}
        <ArchivePanel key={"a" + epoch} cases={cases} current={caseId} onPick={pick} onLit={setLit} />
        <WallsPanel walls={doc.walls} onChange={(w) => h.apply({ ...doc, walls: w })} />
      </>}
      run={<RunLine message={engineErr ? t.engineError(engineErr) : busy ? t.furnishing : res && nRooms ? t.furnishedIn(res.ans.rooms.length, Math.round(res.ms)) : t.nothingYet}>
        {custom || Object.keys(weights).length ? <Tag tone="changed" title={t.customRulesTip}>{t.customRules}</Tag> : null}
      </RunLine>}
      left2={<RulesPanel key={"r" + epoch} base={rules} rules={custom} weights={weights} apt={res?.ans.aptType ?? doc.plan.aptType ?? 3} pdf={pdf} onRules={setCustom} onWeights={setWeights} onEdit={setEditing} editing={editing} focus={focus} />}
      left2Title={t.rulesTitle} left2Badge={custom || Object.keys(weights).length ? t.changed : undefined}
      leftTitle={t.leftTitle} rightTitle={editing ? t.variantTitle : t.scoreTitle} leftBadge={caseId ?? (doc.plan.rooms.length ? t.drawing : undefined)} rightBadge={v.score === null ? undefined : num(v.score, 0)}
      right={editing ? <EditorInspector ed={ed} /> : <ResultPanel plan={doc.plan} verdict={v.rooms} score={v.score} complete={v.complete} sel={sel} busy={busy}
        onSel={setSel} onType={setType} rules={custom ?? rules} apt={res?.ans.aptType ?? doc.plan.aptType ?? 3} onExplain={() => openHowItWorks(lang === "de" ? SCORE_SECTION_DE : SCORE_SECTION)}
        onRules={(id) => { const out = v.rooms[id]?.out; if (out) setFocus({ key: roomKey(out.name), name: "", apt: res?.ans.aptType ?? 3, n: Date.now() }); }}
        moved={(room, i) => { const st = v.rooms[room]?.out.steps[i]; return !!st && !!moveOf(doc.moves, room, i, st); }} />}>
      <Canvas doc={doc} tool={tool} sel={sel} lit={lit} newType={newType} zones={zones} scoreView={scoreView} fitKey={fitKey} verdict={v.rooms} bad={bad} quiet={quiet} legend={scoreView ? <RampLegend wide label={t.roomScore} lo="0" hi="100" /> : undefined} onPiece={onPiece} onDelete={del}
        onSel={setSel} onTool={setTool} apply={h.apply} preview={h.preview} commit={h.commit} cancel={h.cancel}
        scaleLine={scaleLine} onScaleLine={(a, b) => setScaleLine([a, b])}>
        <CanvasPill at="top-left" round>
          {TOOLS.map((x) => <button key={x.t} aria-pressed={tool === x.t} onClick={() => setTool(x.t)} title={`${x.label()} (${x.key})`}>{x.label()}</button>)}
          {tool === "rect" || tool === "poly" ? (
            <select className="fu-pill-select" value={newType} onChange={(e) => setNewType(e.target.value)} title={t.newRoomType}>
              {ROOM_TYPES.map((t) => <option key={t.type} value={t.type}>{roomLabel(t.type)}</option>)}
            </select>
          ) : null}
          <span className="fu-pill-sep" aria-hidden="true" />
          <button aria-pressed={zones} onClick={() => setZones(!zones)} title={t.zonesTip}>{t.zones}</button>
          <button aria-pressed={scoreView} onClick={() => setScoreView(!scoreView)} title={t.scoreViewTip}>{t.scoreView}</button>
        </CanvasPill>
        {scaleLine && doc.image ? <ScaleCard measured={Math.hypot(scaleLine[1][0] - scaleLine[0][0], scaleLine[1][1] - scaleLine[0][1])} onApply={applyScale} onCancel={() => setScaleLine(null)} /> : null}
        {ask ? (
          <div className="fu-modal-back" data-ui onPointerDown={(e) => e.stopPropagation()}>
            <div className="fu-float fu-modal" role="dialog">
              <b>{ask.title}</b>
              <span className="fu-muted">{ask.text ?? t.askText(!!doc.image)}</span>
              <div className="fu-img-row">
                <button className="st-btn st-btn--primary st-btn--sm" autoFocus onClick={() => { const g = ask.go; setAsk(null); g(); }}>{ask.ok ?? t.askOk}</button>
                <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => setAsk(null)}>{t.askKeep}</button>
              </div>
            </div>
          </div>
        ) : null}
      </Canvas>
      {editing ? <EditorStage target={editing} ed={ed} onCancel={() => setEditing(null)} onSave={saveVariant} /> : null}
    </AppShell>
  );
}

/** The verdict with the hand placed pieces' checks: a room with a piece that breaks a rule is not furnished (score 0 in the
 *  apartment's total), and says which rule. */
function withChecks(plan: Plan, v: { rooms: Record<string, RoomVerdict>; score: number | null; complete: boolean }, bad: Record<string, string[]>) {
  const keys = Object.keys(bad); if (!keys.length) return v;
  const rooms = { ...v.rooms };
  for (const k of keys) { const [id, , name] = k.split("|"); const r = rooms[id]; if (r) rooms[id] = { ...r, ok: false, broken: [...(r.broken ?? []), { name, rules: bad[k] }] }; }
  let w = 0, a = 0;
  for (const r of plan.rooms) { const x = rooms[r.id]; if (!x) continue; const ar = r.area ?? area(r.polygon); w += (x.broken ? 0 : x.score) * ar; a += ar; }
  return { rooms, score: a ? Math.round((w / a) * 100) / 100 : null, complete: v.complete && !Object.values(rooms).some((x) => x.broken) };
}
