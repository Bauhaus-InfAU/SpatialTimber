/** @jsxRuntime automatic */
// Design performance on the canvas (PERFORMANCE.md 5 and 8.3, decisions AP40 and AP46; packages P3 and H123): the
// overlay of one row at a time, the row the panel has expanded or pinned (ui/usePerfOverlay.ts), for the apartments of
// the panel's scope. The canvas (ui/DesignCanvas.tsx) asks `performance_overlay` through `usePerfCanvas` whenever the
// row, the scope (or, before the panel said one, the selection), a previewed design, the editor's checked draft or the
// accepted designs change (latest wins; again soon while values are computed), swaps in the editor's draft overlay after
// each step (`edit_state.overlay`, ui/editor/EditorLayer.tsx) and fades everything but what is lit (`usePerfLit`: a
// hovered or held bar's units, else the row's focus) with the value beside each id tag zoomed out, and the legend chip
// with its cross. This layer draws the rest, zoomed in, in one dark grey: the row's areas (a rounded hatch of the
// no-design hatch's spacing and direction), lines (rounded corners, an arrow at a way's end, dashed through an opening),
// nodes, the entrance's square and corner dots in the canvas's overlay, and its labels over it; a label with an issue is
// a reference: a click selects its room (or apartment) for the chat (AP13, `view.select`), Shift adds.
// A layer that lives in Select with no tool, no key and no handlers: render only. Its styles (styles/perfoverlay.css) are
// imported by ui/DesignCanvas.tsx: this module is imported by the node tests too (hence the automatic JSX runtime).
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PlanDefs, PlanRoomMark } from "@spatialtimber/ui";
import type { ReactNode } from "react";
import { ApiError, call } from "../api";
import type { Detail } from "../studio/canvasDraw";
import type { EditOverlay, PerfOverlayAnswer } from "../studio/contract";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { againMs, canvasOverlay, drawingOf, labelWidth, legendSaid, litOf, overlayBody, placesOf, roundedLine, roundedRing, scopeFor, selectionFor, spreadLabels, withDraft } from "../studio/perfOverlay";
import type { Drawing, DrawnItem, DrawnLabel, Lit, Overlay, XY } from "../studio/perfOverlay";
import { lookOf } from "../studio/measureLook";
import type { ArchiveLook } from "../studio/measureLook";
import { litNow } from "../studio/perfBrush";
import { OverMarks, drawnByMarks } from "./MeasureMarks";
import { useEditorDraft, useEditorOverlay, wallsChangedOf } from "./editor/EditorLayer";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../texts/performance";
import { said, useServerTexts } from "../texts/server";
import { overlayLineNow, usePerfOverlay } from "./usePerfOverlay";

// ── the answer, asked by the canvas ──

type Fetched = { key: string | null; answer: PerfOverlayAnswer | null; error: string | null };
let fetched: Fetched = { key: null, answer: null, error: null };
const fetchedListeners = new Set<() => void>();
const putFetched = (f: Fetched) => {
  fetched = f;
  for (const l of fetchedListeners) l();
};
const subscribeFetched = (f: () => void) => {
  fetchedListeners.add(f);
  return () => {
    fetchedListeners.delete(f);
  };
};
const fetchedNow = () => fetched;
let asked = 0;
const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));

/** What the canvas draws of the overlay now: the row, the overlay after the draft's swap, the drawing at the canvas's
 *  level of detail; `error` when the answer could not be read. */
export type PerfCanvas = {
  line: string;
  overlay: Overlay | null;
  drawing: Drawing | null;
  computing: number;
  error: string | null;
  /** the second measure beside the first (IN79 3B, H294): its row, overlay and drawing, the hatch the other way */
  second?: { line: string; overlay: Overlay | null; drawing: Drawing | null; computing: number; error: string | null } | null;
};

/** The answer of the second measure (H294): asked as the first is (again soon while values are computed), kept here. */
function useSecondAnswer(body: object | null, key: string | null, stamp: unknown, designsKey: string): Fetched {
  const [got, setGot] = useState<Fetched>({ key: null, answer: null, error: null });
  useEffect(() => {
    if (!body) {
      setGot({ key: null, answer: null, error: null });
      return;
    }
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const ans = await call<PerfOverlayAnswer>("performance_overlay", body);
        if (!alive) return;
        setGot({ key, answer: ans, error: null });
        const ms = againMs(ans);
        if (ms !== null) t = setTimeout(() => void tick(), ms);
      } catch (e) {
        if (alive) setGot((g) => ({ key, answer: g.answer, error: errText(e) }));
      }
    };
    void tick();
    return () => {
      alive = false;
      if (t) clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stamp, designsKey]);
  return got;
}

/** The overlay of the canvas's last render, which the layer draws (set by `usePerfCanvas` before the layers render). */
let current: PerfCanvas | null = null;
/** The same for the layers beside this one (ui/MeasurePaint.tsx reads the ways of Efficiency from it). */
export const perfCanvasNow = (): PerfCanvas | null => current;

/** The canvas's side of the overlay (called once by ui/DesignCanvas.tsx, before its layers render): asks the answer
 *  and builds the drawing at the canvas's level of detail. Null while no row is shown. */
export function usePerfCanvas(a: {
  view: LayerView;
  detail: Detail;
  /** the design previewed from an apartment's list (AP20) */
  preview: { apartment: string; proposal: string } | null;
  /** changes whenever an accepted design, or whether it fits, changes */
  designsKey: string;
  /** off while a job's walls proposal is shown */
  enabled: boolean;
}): PerfCanvas | null {
  const { view } = a;
  const lang = useServerTexts();      // the tags are worded in the language shown: another language words them again
  const ol = usePerfOverlay();
  const got = useSyncExternalStore(subscribeFetched, fetchedNow, fetchedNow);
  const ed = useEditorOverlay();
  const draft = useEditorDraft();
  const scope = scopeFor(ol.scope, view.selection);
  const body = a.enabled ? overlayBody({ folder: view.folder, subdivision: view.subdivision, line: ol.line, scope, preview: a.preview, draft: draft?.apartment ?? null }) : null;
  const key = body ? JSON.stringify(body) : null;
  // the second measure (IN79 3B, H294): the same request for its row
  const body2 = a.enabled && ol.second ? overlayBody({ folder: view.folder, subdivision: view.subdivision, line: ol.second, scope, preview: a.preview, draft: draft?.apartment ?? null }) : null;
  const key2 = body2 ? JSON.stringify(body2) : null;
  const got2 = useSecondAnswer(body2, key2, draft?.stamp, a.designsKey);
  useEffect(() => {
    const n = ++asked;
    if (!body) {
      putFetched({ key: null, answer: null, error: null });
      return;
    }
    let alive = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const ans = await call<PerfOverlayAnswer>("performance_overlay", body);
        if (!alive || n !== asked) return;
        putFetched({ key, answer: ans, error: null });
        const ms = againMs(ans);
        if (ms !== null) t = setTimeout(() => void tick(), ms);
      } catch (e) {
        if (!alive || n !== asked) return;
        putFetched({ key, answer: fetched.answer, error: errText(e) });
      }
    };
    void tick();
    return () => {
      alive = false;
      if (t) clearTimeout(t);
    };
    // asked again for another request, each checked step of the draft, and the designs read again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, draft?.stamp, a.designsKey]);

  // the answer drawn is the shown row's (another row's answer in flight is not drawn)
  const ans = a.enabled && ol.line && got.answer && got.answer.line === ol.line && got.answer.subdivision === view.subdivision ? got.answer : null;
  const after = wallsChangedOf(view);
  const afterKey = [...after].sort().join(",");
  const mine = ed && ed.folder === view.folder && ed.subdivision === view.subdivision ? ed : null;
  const built = useMemo(() => {
    if (!ans) return null;
    // the editor's draft: its items after each check; a check that ended without an overlay (a malformed plan) draws
    // none for it; before the first check ended, the design it started from, faded
    let edit: EditOverlay | null = mine?.overlay ?? null;
    if (mine && !mine.overlay && mine.checked) edit = { seq: null, apartment: mine.apartment, lines: { [ans.line]: { title: ans.title, value: null, words: null, mark: "none", items: [], issues: [] } } };
    // the Daylight line draws the gradient in place of its dark cells (AP62, ui/DaylightLayer.tsx)
    const overlay = canvasOverlay(withDraft(ans, edit));
    const fade = mine && (mine.faded || !mine.overlay) ? new Set([mine.apartment]) : undefined;
    const drawing = drawingOf(overlay, placesOf(view.model, ans.scope.apartments), a.detail, { after: new Set(afterKey ? afterKey.split(",") : []), fade });
    return { overlay, drawing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ans, mine, afterKey, a.detail, view.model, lang]);
  const ans2 = a.enabled && ol.second && got2.answer && got2.answer.line === ol.second && got2.answer.subdivision === view.subdivision ? got2.answer : null;
  const built2 = useMemo(() => {
    if (!ans2) return null;
    const overlay = canvasOverlay(withDraft(ans2, null), false);
    const drawing = drawingOf(overlay, placesOf(view.model, ans2.scope.apartments), a.detail, { after: new Set(afterKey ? afterKey.split(",") : []) });
    return { overlay, drawing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ans2, afterKey, a.detail, view.model, lang]);
  const second = a.enabled && ol.line && ol.second ? { line: ol.second, overlay: built2?.overlay ?? null, drawing: built2?.drawing ?? null, computing: ans2?.computing ?? 0, error: got2.key === key2 ? got2.error : null } : null;
  const out: PerfCanvas | null = !a.enabled || !ol.line ? null : { line: ol.line, overlay: built?.overlay ?? null, drawing: built?.drawing ?? null, computing: ans?.computing ?? 0, error: got.key === key ? got.error : null, second };
  current = out;
  return out;
}

/** What keeps its colour on the canvas while everything else fades (PERFORMANCE.md 8.3; IN95, H329): the units under
 *  the pointer on a strip, else the brushed ones, else a hovered or held bar's; with none of them a line the plan colours
 *  unit by unit (`paint`) fades nothing, any other the shown row's focus (`perfOverlay.litOf`); null when nothing fades. */
export function usePerfLit(c: PerfCanvas | null): Lit[] | null {
  const ol = usePerfOverlay();
  const picked = litNow(ol.preview, ol.brushUnits, ol.lit);
  if (picked) return picked;
  if (ol.paint && c && ol.paint.line === c.line) return null;
  return litOf(null, c?.overlay ?? null);
}

/** The legend chip's lines (H294): the first measure's with its hatch, then the second's with the hatch the other way. */
export function legendLines(c: PerfCanvas): { text: string; hatch: "a" | "b" }[] {
  const first = legendLine(c);
  const two = c.second ? legendLine({ ...c.second, second: null }) : null;
  return [...(first ? [{ text: first, hatch: "a" as const }] : []), ...(two ? [{ text: two, hatch: "b" as const }] : [])];
}

/** The legend chip's words: the row and its count, the apartments being measured, a draft counted. */
export function legendLine(c: PerfCanvas): string | null {
  if (c.error && !c.overlay) return `${c.line}: ${c.error}`;
  // a line without items of its own (Efficiency, the apartments' lines): the plan's colours are its legend (IN95); what
  // they mean stands beside these words in ui's marks or ramp (ui/MeasureMarks.tsx `LookLegend`)
  const paint = overlayLineNow().paint;
  const T = textsIn(PERF);
  if (c.overlay && !c.overlay.overlay && paint && paint.line === c.line) return T.legendColoured(paint.title, paint.units.length);
  if (!c.overlay || !c.overlay.overlay) return null;
  const extra = [c.computing > 0 ? T.measuringN(c.computing) : null, c.overlay.draft ? T.legendDraft(c.overlay.draft) : null].filter(Boolean);
  return [legendSaid(c.overlay), ...extra].join(" · ");
}

// ── drawing ──

/** The one dark grey of every analysis on the canvas (AP46), and the sizes in screen px (the approved mockups). */
export const INK = "var(--st-ink-2)";
export const LOOK = { hatch: 7, hatchLine: 1.4, areaRound: 6, line: 2.2, lineRound: 10, node: 4.5, nodeBig: 6, entrance: 10, dot: 3.4, dash: [2, 5] } as const;

function Item({ it, u, hatch = "a" }: { it: DrawnItem; u: (px: number) => number; hatch?: "a" | "b" }) {
  const cls = `${it.faded ? " faded" : ""}${hatch === "b" ? " pf-b" : ""}`;
  switch (it.draw) {
    case "area":
      // D3 round 2: the first measure's room marks (the hall Efficiency counts against, the floor far from a window) are
      // drawn by ui's performance set (PlanRoomMark "bad": the clay hatch), so the studio and the archive app draw a
      // measure the same way; the second measure keeps the studio's hatch the other way (IN79 3B, H294)
      if (hatch === "a")
        return (
          <g className={`pf-mark${cls}`}>
            <PlanRoomMark rings={it.rings as [number, number][][]} look="bad" k={u(1)} />
          </g>
        );
      return <path d={it.rings.map((r) => roundedRing(r as XY[], u(LOOK.areaRound))).join(" ")} className={`pf-area${cls}`} fill="url(#pf-l-area-b)" fillRule="evenodd" />;
    case "line":
      if (it.points.length < 2) return null;
      return (
        <path
          d={roundedLine(it.points as XY[], u(LOOK.lineRound))}
          className={`pf-line${cls}`}
          strokeWidth={u(LOOK.line)}
          strokeDasharray={it.dash ? `${u(LOOK.dash[0])} ${u(LOOK.dash[1])}` : undefined}
          markerEnd={it.arrow ? "url(#pf-l-arrow)" : undefined}
        />
      );
    case "node":
      return <circle cx={it.at[0]} cy={it.at[1]} r={u(it.big ? LOOK.nodeBig : LOOK.node)} className={`pf-node${cls}`} />;
    case "entrance":
      return <rect x={it.at[0] - u(LOOK.entrance / 2)} y={it.at[1] - u(LOOK.entrance / 2)} width={u(LOOK.entrance)} height={u(LOOK.entrance)} rx={u(2)} className={`pf-entrance${cls}`} />;
    case "dots":
      return (
        <g className={`pf-dots${cls}`}>
          {it.points.map((p, i) => (
            <circle key={i} cx={p[0]} cy={p[1]} r={u(LOOK.dot)} />
          ))}
        </g>
      );
    default:
      return null;   // labels and the apartment's issues are drawn over the canvas (PerfLabels)
  }
}

/** The row's items, zoomed in, in the canvas's overlay (world units): areas under lines under nodes and dots. */
function PerfItems({ d, view, hatch = "a", look = null }: { d: Drawing; view: LayerView; hatch?: "a" | "b"; look?: ArchiveLook | null }) {
  const u = view.u;
  const s = u(LOOK.hatch);
  const order = { area: 0, line: 1, entrance: 2, node: 3, dots: 4 } as Record<string, number>;
  // what ui's marks draw in the studio's place (the shafts and their drains) is left to them
  const items = d.items.filter((it) => it.draw in order && !drawnByMarks(look, it)).sort((a, b) => order[a.draw] - order[b.draw]);
  return (
    <g className={`pf-items${hatch === "b" ? " pf-b" : ""}`}>
      {/* the first measure's clay hatch is ui's (PlanDefs: st-plan-hatch-bad, 45 degrees); the second's the studio's the
          other way (IN79 3B, H294) */}
      {hatch === "a" && <PlanDefs k={u(1)} />}
      <defs>
        {hatch === "b" && (
          <pattern id="pf-l-area-b" patternUnits="userSpaceOnUse" width={s} height={s} patternTransform="rotate(-45)">
            <line x1={0} y1={0} x2={0} y2={s} className="pf-area-line" strokeWidth={u(LOOK.hatchLine)} />
          </pattern>
        )}
        <marker id="pf-l-arrow" viewBox="0 0 10 10" refX={7} refY={5} markerWidth={5} markerHeight={5} orient="auto-start-reverse" markerUnits="strokeWidth">
          <path d="M 0 0 L 10 5 L 0 10 z" className="pf-arrow" />
        </marker>
      </defs>
      {items.map((it, i) => (
        <Item key={i} it={it} u={u} hatch={hatch} />
      ))}
    </g>
  );
}

/** The design a label's selection carries: its issue's design, the one the apartment shows for the architect's draft. */
function designOf(view: LayerView, l: DrawnLabel): string | null {
  const d = l.issue?.design ?? null;
  return d && d !== "draft" ? d : view.model.shown[l.apartment]?.design ?? null;
}

/** The labels over the canvas (screen pixels): an item's own text, an issue's words, a ratio, a door depth; one with an
 *  issue selects its room (or apartment) for the chat, Shift adds. Those of the selected rooms are marked. Spread so
 *  none covers another (`spreadLabels`): each stays readable and clickable. */
const LABEL_H = 16;
function PerfLabels({ d, view }: { d: Drawing; view: LayerView }) {
  const sel = new Set(view.selection.map((s) => `${s.apartment}|${s.room?.key ?? ""}`));
  const shown = d.labels
    .map((l) => {
      const p = view.toScreen({ x: l.at[0], y: l.at[1] });
      return { l, x: p.x + (l.nudge === "beside" ? 24 : l.nudge === "node" ? 14 : 0), y: p.y + (l.nudge === "below" ? 19 : l.nudge === "node" ? 14 : 0) };
    })
    .filter(({ x, y }) => x >= -60 && y >= -20 && x <= view.size.w + 60 && y <= view.size.h + 20);
  const at = spreadLabels(shown.map(({ l, x, y }) => (l.angle === 90 ? { x, y, w: LABEL_H, h: labelWidth(l.text) } : { x, y, w: labelWidth(l.text), h: LABEL_H })));
  return (
    <div className="pf-labels">
      {shown.map(({ l }, i) => {
        const { x, y } = at[i];
        const on = sel.has(`${l.apartment}|${l.room?.key ?? ""}`);
        const cls = `pf-label${l.nudge === "node" ? " node" : ""}${l.faded ? " faded" : ""}${l.angle === 90 ? " v" : ""}${on ? " on" : ""}`;
        if (!l.issue) {
          return (
            <span key={l.key} className={cls} style={{ left: x, top: y }}>
              {l.text}
            </span>
          );
        }
        return (
          <button
            key={l.key}
            type="button"
            className={`${cls} ref sn-hit-ignore`}
            style={{ left: x, top: y }}
            title={textsIn(PERF).issueTitle(l.apartment, said(l.issue.words, l.issue.words_code), !!l.room)}
            onClick={(e) => {
              e.stopPropagation();
              view.select?.(selectionFor(l, designOf(view, l), view.selection, e.shiftKey));
            }}
          >
            {l.text}
          </button>
        );
      })}
    </div>
  );
}

/** The layer of the design canvas (registered in ui/canvasLayers.ts): lives in Select with no tool, no key and no
 *  handlers; draws the shown row's items and labels while the rooms are visible. */
export const perfLayer: CanvasLayer = {
  tool: "perf",
  key: "",
  get label() { return textsIn(PERF).overlayLayer; },
  get title() { return textsIn(PERF).overlayLayerTitle; },
  enabled: true,
  inSelect: true,
  render: (view) => perfDrawn(current, view),
};

/** What the layer draws of `c` (exported for the tests): the first measure's items with the hatch at 45 degrees, the
 *  second's with the hatch the other way (IN79 3B, H294), the labels of both spread together; null when nothing. */
export function perfDrawn(c: PerfCanvas | null, view: LayerView): { svg: ReactNode; html: ReactNode } | null {
    const has = (x: Drawing | null | undefined): x is Drawing => !!x && x.detail !== 0 && (x.items.length > 0 || x.labels.length > 0);
    const d = has(c?.drawing) ? c!.drawing! : null;
    const d2 = has(c?.second?.drawing) ? c!.second!.drawing! : null;
    // the analyses the Archive has too: ui's marks over the plan (the access tree, the shafts and their drains)
    const look = lookOf(c?.line);
    const zoomedIn = (view.detail ?? 0) >= 1 && c?.drawing?.detail !== 0;
    const over = c && zoomedIn ? OverMarks({ look, view, access: c.overlay?.access, items: d?.items ?? [] }) : null;
    if (!d && !d2 && !over) return null;
    // a shaft's number stands on its mark: its node's name is a label only where it says more ("S2 free")
    const own = (d?.labels ?? []).filter((l) => !(look === "shafts" && l.nudge === "node" && !/\sfree$/.test(l.text)));
    // the two measures' labels spread together, so none covers another (H294)
    const labels = d || d2 ? { ...(d ?? d2!), labels: [...own, ...(d2?.labels ?? []).map((l) => ({ ...l, key: `2:${l.key}` }))] } : null;
    return {
      svg: (
        <>
          {d && <PerfItems d={d} view={view} look={look} />}
          {over}
          {d2 && <PerfItems d={d2} view={view} hatch="b" />}
        </>
      ),
      html: labels ? <PerfLabels d={labels} view={view} /> : null,
    };
}
