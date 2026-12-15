/** @jsxRuntime automatic */
// Editing in the Building step with Select always on (H308; IN82 part 2; the architect's review round 3, R37, R38): the small
// bar beside what is selected on her canvas (its numbers, its type, Delete, its actions), the marks of the others of a
// Shift-click and of the grid or roof selected, and the one "+ Add" menu of the canvas's tool bar (an outline while
// there is none, a core, a support, the supports generated (IN134: one placement, by spacing); H318: a selected support's bar generates them
// again or clears them all). Her canvas itself is unchanged (studio/vendor):
// selecting, moving and the handles are hers; this file only draws beside it, in plan metres through her view box
// (ui/fit.ts `viewBoxOf`). The words and numbers come from `selectionFacts` (no React, tested).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CORE_TYPES, polygonArea } from "../building/her";
import type { CoreTypeId, Shape } from "../building/her";
import type { BuildingInputs } from "../building/model";
import type { ViewerTransform } from "../building/herCanvas";
import { viewBoxOf } from "../ui/fit";
import type { AddWhat, Building, Picked } from "../ui/useBuilding";
import { GRID_M, roofDims } from "./plan";
import { coreFacade } from "./cores";

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (pts: readonly { x: number; y: number }[]): Box | null =>
  pts.length ? { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) } : null;
const m = (v: number) => `${v.toFixed(2)} m`;

/** The gap from a roof's edges to the first grid line inside, at each end (the grid's lines lie at whole steps of
 *  0.625 m from the plan's origin, H300's grid centred on the roof: both gaps equal). */
export function gridGaps(lo: number, hi: number, g = GRID_M): [number, number] {
  const first = Math.ceil(lo / g - 1e-9) * g, last = Math.floor(hi / g + 1e-9) * g;
  const r = (v: number) => Math.round(v * 100) / 100 + 0;   // + 0: never -0
  return [r(first - lo), r(hi - last)];
}

export type SelectionFacts = {
  /** what is selected, as the bar names it */
  title: string;
  /** its numbers */
  numbers: string[];
  /** the box beside which the bar stands, in plan metres */
  box: Box | null;
  /** the core whose type the bar offers */
  core: Shape | null;
  /** Delete offered */
  deletable: boolean;
  /** only supports selected: the bar offers to generate them again or to clear them all (H318, IN86) */
  supports: boolean;
  /** only cores selected: the bar offers to place them all again, evenly on the facade facing north (H318, IN86) */
  cores?: string;
  kind: "roof" | "grid" | "outline" | "core" | "support" | "several" | "none";
};

/** The bar's words and numbers for a selection: `ids` the selected shapes and supports, `picked` the grid or the roof. */
export function selectionFacts(b: BuildingInputs, ids: readonly string[], picked: Picked, overSpaced: ReadonlySet<string> = new Set()): SelectionFacts {
  const none: SelectionFacts = { title: "", numbers: [], box: null, core: null, deletable: false, supports: false, kind: "none" };
  const site = b.site ?? null;
  if (picked) {
    const d = site ? roofDims(site.roof) : null;
    if (!site || !d) return none;
    const box = { x0: d.x0, y0: d.y0, x1: d.x1, y1: d.y1 };
    if (picked.kind === "roof")
      return { title: site.address ?? "The building", numbers: [`roof ${m(d.along)} x ${m(d.across)}`, `base at ${site.roofHeight.toFixed(1)} m`], box, core: null, deletable: false, supports: false, kind: "roof" };
    const [a0, a1] = gridGaps(d.x0, d.x1), [c0, c1] = gridGaps(d.y0, d.y1);
    const pair = (p: number, q: number) => (Math.abs(p - q) < 0.006 ? `${m(p)} at both ends` : `${m(p)} and ${m(q)}`);
    return { title: "Grid", numbers: [`${GRID_M} m`, `to the roof's edges: ${pair(a0, a1)} along, ${pair(c0, c1)} across`, `north ${Math.round(site.northDeg)}°`], box, core: null, deletable: false, supports: false, kind: "grid" };
  }
  const shapes = ids.map((id) => b.shapes.find((s) => s.id === id)).filter((s): s is Shape => !!s);
  const sups = ids.map((id) => b.supportPoints.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const n = shapes.length + sups.length;
  if (!n) return none;
  const box = boxOf([...shapes.flatMap((s) => s.points), ...sups]);
  const outline = boxOf(b.shapes.filter((s) => s.kind === "contour").flatMap((s) => s.points));
  if (n > 1) {
    const cores = shapes.filter((s) => s.kind === "core").length, outl = shapes.length - cores;
    const parts = [outl ? "the outline" : "", cores ? `${cores} ${cores === 1 ? "core" : "cores"}` : "", sups.length ? `${sups.length} ${sups.length === 1 ? "support" : "supports"}` : ""].filter(Boolean);
    const far = sups.filter((p) => overSpaced.has(p.id)).length;
    const onlyCores = !sups.length && shapes.every((x) => x.kind === "core");
    return { title: `${n} selected`, numbers: [parts.join(", "), far ? `${far} over 6.25 m apart` : ""].filter(Boolean), box, core: null, deletable: true, supports: !shapes.length, kind: "several", ...(onlyCores ? { cores: placeAgainWords(b) } : {}) };
  }
  if (sups.length) {
    const p = sups[0];
    const at = outline ? `${m(p.x - outline.x0)} from the left, ${m(p.y - outline.y0)} from the top` : `${m(p.x)}, ${m(p.y)}`;
    return { title: "Support", numbers: [at, overSpaced.has(p.id) ? "over 6.25 m from the next" : ""].filter(Boolean), box, core: null, deletable: true, supports: true, kind: "support" };
  }
  const s = shapes[0];
  const sb = boxOf(s.points)!;
  const size = `${m(sb.x1 - sb.x0)} x ${m(sb.y1 - sb.y0)}`;
  if (s.kind === "contour") return { title: "Outline", numbers: [size, `${polygonArea(s.points).toFixed(0)} m²`], box, core: null, deletable: true, supports: false, kind: "outline" };
  const at = outline ? `${m(sb.x0 - outline.x0)} from the left, ${m(sb.y0 - outline.y0)} from the top` : "";
  return { title: s.name, numbers: [size, at].filter(Boolean), box, core: s, deletable: true, supports: false, kind: "core", cores: placeAgainWords(b) };
}

/** The words of the cores' "place again" (H318): on the facade facing north the most, else spaced evenly where they are. */
export function placeAgainWords(b: BuildingInputs): string {
  const outline = b.shapes.filter((x) => x.kind === "contour").reduce<Shape | null>((a, c) => (!a || polygonArea(c.points) > polygonArea(a.points) ? c : a), null);
  const f = outline ? coreFacade(outline.points, b.shapes.filter((x) => x.kind === "core"), b.site?.northDeg ?? null) : null;
  if (f?.why === "inner") return "Place all on the inner facades";
  return f?.why === "north" && f.facing ? `Place all on the ${f.facing} facade` : "Space all evenly";
}

/** The size of the element `ref` points at, kept up to date. */
function useBox<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  return [ref, size];
}

/** The bar beside the selection, and the marks of what her canvas does not show as selected (the others of a
 *  Shift-click, the grid, the roof). */
export function SelectionBar({ s, transform, onFind, onGrid }: { s: Building; transform: ViewerTransform; onFind: () => void; onGrid: () => void }) {
  const [ref, size] = useBox<HTMLDivElement>();
  // the bar's own width, so a wide bar (a support's, H318) stays inside the plan
  const barRef = useRef<HTMLDivElement>(null);
  const [barW, setBarW] = useState(470);
  useLayoutEffect(() => {
    const w = barRef.current?.offsetWidth ?? 0;
    if (w && Math.abs(w - barW) > 1) setBarW(w);
  });
  const b = s.building;
  const f = selectionFacts(b, s.selection, s.picked, s.overSpacedIds);
  const show = !s.locked && s.tool === "select" && f.kind !== "none" && !!f.box && size.width > 0;
  const vb = viewBoxOf(transform, size.width || 1, size.height || 1);
  const ppm = (size.width || 1) / transform.metresAcross;
  const px = (x: number, y: number) => ({ x: (x - vb[0]) * ppm, y: (y - vb[1]) * ppm });
  let pos: { left: number; top: number } | null = null;
  if (show && f.box) {
    const a = px(f.box.x0, f.box.y0), c = px(f.box.x1, f.box.y1);
    const below = c.y + 12, above = a.y - 12 - 40;
    const top = below + 44 < size.height ? below : above > 60 ? above : Math.min(size.height - 52, Math.max(60, below));
    pos = { left: Math.max(12, Math.min(size.width - barW - 12, a.x)), top };
  }
  // the others of a Shift-click: her canvas marks one shape and one support
  const marked = s.also.filter((id) => id !== s.selectedId && id !== s.selectedSupportId);
  const u = 1 / ppm;
  return (
    <div ref={ref} className="bt-selwrap" aria-hidden={show ? undefined : true}>
      <svg className="bt-selmarks" viewBox={vb.join(" ")} aria-hidden="true">
        {marked.map((id) => {
          const sh = b.shapes.find((x) => x.id === id);
          if (sh) return <polygon key={id} points={sh.points.map((p) => `${p.x},${p.y}`).join(" ")} strokeWidth={u * 2.5} strokeDasharray={`${u * 6} ${u * 4}`} />;
          const p = b.supportPoints.find((x) => x.id === id);
          return p ? <circle key={id} cx={p.x} cy={p.y} r={u * 9} strokeWidth={u * 2.5} /> : null;
        })}
        {s.picked && b.site && b.site.roof.map((r, i) => <polygon key={`r${i}`} className={s.picked?.kind === "grid" ? "grid" : "roof"} points={r.map(([x, y]) => `${x},${y}`).join(" ")} strokeWidth={u * 2.5} strokeDasharray={`${u * 6} ${u * 4}`} />)}
      </svg>
      {show && pos && (
        <div ref={barRef} className="bt-selbar" role="toolbar" aria-label={`${f.title}: its numbers and actions`} style={{ left: pos.left, top: pos.top }} onPointerDown={(e) => e.stopPropagation()}>
          <b>{f.title}</b>
          {f.core && (
            <select className="st-select" value={f.core.coreType ?? "stair-wrap"} aria-label={`type of ${f.core.name}`} onChange={(e) => s.setCoreType(f.core!.id, e.target.value as CoreTypeId)}>
              {CORE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          )}
          {f.numbers.map((x) => <span key={x} className="num">{x}</span>)}
          {f.kind === "roof" && <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onFind}>Find another building</button>}
          {f.kind === "grid" && <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onGrid} title="The grid on the roof in 3D: its origin at a roof corner, its direction along a roof edge">Place it on the roof again</button>}
          {f.kind === "support" && b.supportPoints.length > 1 && <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={() => s.selectItem("supports")}>Select all supports</button>}
          {f.cores && <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={s.placeCoresAgain} title={`Every core placed again, ${f.cores === "Place all on the inner facades" ? "the first at the inner corner of the L, the others along its inner facades, alternating legs" : "evenly spaced along the long facade that gets the least sun, so the sunny one stays free for living rooms"}; the supports generated again with them, none over 6.25 m apart (one Ctrl+Z brings both back)`}>{f.cores}</button>}
          {f.supports && SUPPORT_ACTIONS.map((a) => (
            <button key={a.id} type="button" className={`st-btn st-btn--sm ${a.id === "clear" ? "st-btn--ghost" : "st-btn--secondary"}`} onClick={() => supportAction(s, a.id)} title={a.hint}>{a.name}</button>
          ))}
          {f.deletable && <button type="button" className="st-btn st-btn--sm st-btn--ghost bt-del" onClick={s.deleteSelected} title="Delete (Del); Ctrl+Z brings it back">Delete</button>}
        </div>
      )}
    </div>
  );
}

export const ADD_WORDS: Record<AddWhat, { name: string; hint: string }> = {
  outline: { name: "Outline", hint: "the footprint of the extension" },
  core: { name: "Core", hint: "a stair core, two corners" },
  support: { name: "Support", hint: "one point on a facade" },
  // H318 (IN86): the supports generated at once, as the old support tool did (H308 had named them less plainly)
  supports: { name: "Supports: generate", hint: "around the outline at most the span apart, at the cores' corners, facing each other" },
};
/** What "+ Add" offers (IN82 part 2): an outline only while there is none; supports (one, or all generated) only on
 *  an outline. */
export function addMenuItems(hasOutline: boolean): AddWhat[] {
  return hasOutline ? ["core", "support", "supports"] : ["outline", "core"];
}

/** The bar of selected supports (H318, IN86): generate them again or clear them all; each one step of the
 *  studio's one undo (they go through `setBuilding`). */
export type SupportAction = "generate" | "clear";
export const SUPPORT_ACTIONS: readonly { id: SupportAction; name: string; hint: string }[] = [
  { id: "generate", name: "Generate again", hint: "The supports placed again along every facade (Ctrl+Z brings these back)" },
  { id: "clear", name: "Clear all", hint: "Every support removed (Ctrl+Z brings them back)" },
];
export function supportAction(s: Pick<Building, "add" | "clearSupports" | "clearSelection">, a: SupportAction): void {
  if (a === "clear") {
    s.clearSupports();
    s.clearSelection();
  } else s.add("supports");
}
/** The line the tool bar shows while something is being added (Esc stops). */
export function addingWords(tool: string, drawMode: string): string | null {
  if (tool === "contour") return drawMode === "rectangle" ? "Outline: click two corners" : "Outline: click its corners, Enter closes it";
  if (tool === "core") return "Core: click two corners";
  if (tool === "support") return "Support: click a facade";
  return null;
}

/** "+ Add" (IN82 part 2): the one way to add; an outline only while there is none, supports only on an outline. */
export function AddMenu({ s }: { s: Building }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);
  const hasOutline = s.prepared.contours.length > 0;
  const items = addMenuItems(hasOutline);
  const adding = addingWords(s.tool, s.drawMode);
  return (
    <div className="sd-add" ref={ref}>
      {adding ? (
        <>
          <span className="sd-adding">{adding}</span>
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={() => s.selectTool("select")} title="Stop adding (Esc)">Stop</button>
        </>
      ) : (
        <button type="button" className={`st-btn st-btn--sm ${open ? "st-btn--ink" : "st-btn--secondary"}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>+ Add</button>
      )}
      {open && !adding && (
        <div className="sd-addmenu" role="menu">
          {items.map((w) => (
            <button key={w} type="button" role="menuitem" onClick={() => { setOpen(false); s.add(w); }}>
              <span>{ADD_WORDS[w].name}</span>
              <small>{ADD_WORDS[w].hint}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
