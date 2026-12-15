// The variant editor (2026-12-11): one variant of a library piece, drawn in its own frame (u along
// the wall, t into the room, as the engine's placer reads it): the free area (any outline), which of its edges stand on a
// wall (one edge, or two that meet for a corner piece), the body (the piece itself) and the lines that draw it. Saving puts
// the variant into this session's rules (the Furnishing rules panel); nothing is written anywhere, Start over drops it.
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as RME, PointerEvent as RPE, ReactElement } from "react";
import { Icon, PlanDimension, Section, ZoomCanvas } from "@spatialtimber/ui";
import type { Pt, Rules, Variant } from "./engine/types";
import { entryOf, frameOf, loc } from "./rules";
import { pieceName } from "./model";

export type EditTarget = { key: string; cat: string; name: string; apt: number; index: number | null; from: number | null; roomLabel: string };
type Shape = { closed: boolean; pts: Pt[] };
export type Draft = { free: Pt[]; closed: boolean; walls: number[]; body: Pt[]; lines: Shape[] };
type Tool = "select" | "free" | "wall" | "line" | "rect" | "body";
/** `edge`: one side of the free area or of the body, moved across by its capsule handle (2026-12-13). */
type SelRef = { kind: "line"; i: number } | { kind: "body" } | { kind: "corner"; i: number } | { kind: "edge"; of: "free" | "body"; i: number } | null;

const TOOLS: { t: Tool; label: string; key: string }[] = [
  { t: "select", label: "Select", key: "V" }, { t: "free", label: "Free area", key: "A" }, { t: "wall", label: "Wall edge", key: "W" },
  { t: "line", label: "Line", key: "L" }, { t: "rect", label: "Rectangle", key: "R" }, { t: "body", label: "Body", key: "B" },
];
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const snap1 = (v: number) => Math.round(v * 100) / 100;   // 1 cm
const rect = (a: Pt, b: Pt): Pt[] => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
const ext = (pts: Pt[]) => ({ u0: Math.min(...pts.map((p) => p[0])), u1: Math.max(...pts.map((p) => p[0])), t0: Math.min(...pts.map((p) => p[1])), t1: Math.max(...pts.map((p) => p[1])) });
const fmt = (v: number) => v.toFixed(2);
const segDist = (p: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)); return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy); };
const inPoly = (p: Pt, poly: Pt[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1] || 1e-12) + a[0]) c = !c; } return c; };
const convex = (poly: Pt[]) => { let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length]; const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-9) continue; if (!s) s = Math.sign(z); else if (Math.sign(z) !== s) return false; } return true; };

// ---- a library variant to a draft and back ------------------------------------------------------------------------------------
export function draftOf(v: Variant): Draft {
  const f = frameOf(v), L = (pts: Pt[]) => pts.map((p) => { const q = loc(f, p); return [r4(q[0]), r4(q[1])] as Pt; });
  const free = L(v.bboxBig.points), lp = L(v.linePlacement.points);
  const onLp = (p: Pt) => lp.some((a, i) => i < lp.length - 1 && segDist(p, a, lp[i + 1]) < 2e-3);
  const walls = free.map((a, i) => (onLp(a) && onLp(free[(i + 1) % free.length]) ? i : -1)).filter((i) => i >= 0);
  return { free, closed: true, walls, body: L(v.bboxSmall.points), lines: v.geometry.map((g) => ({ closed: g.closed, pts: L(g.points) })) };
}
export const emptyDraft = (): Draft => ({ free: [[0, 0], [2, 0], [2, 1.6], [0, 1.6]], closed: true, walls: [0], body: [[0.4, 0], [1.6, 0], [1.6, 0.6], [0.4, 0.6]], lines: [] });
/** The wall line the engine reads (linePlacement): the wall edge, or the two corner edges in order. */
function wallLine(d: Draft): Pt[] | null {
  const n = d.free.length, w = [...d.walls].sort((a, b) => a - b);
  if (w.length === 1) return [d.free[w[0]], d.free[(w[0] + 1) % n]];
  if (w.length === 2) { const [a, b] = (w[1] === (w[0] + 1) % n ? [w[0], w[1]] : w[0] === (w[1] + 1) % n ? [w[1], w[0]] : [-1, -1]); if (a < 0) return null; return [d.free[a], d.free[(a + 1) % n], d.free[(b + 1) % n]]; }
  return null;
}
export function variantOf(d: Draft): Variant {
  const R = (pts: Pt[]) => pts.map((p) => [r4(p[0]), r4(p[1])] as Pt);
  return { linePlacement: { points: R(wallLine(d) ?? []) }, bboxBig: { points: R(d.free) }, bboxSmall: { points: R(d.body) }, geometry: d.lines.map((l) => ({ closed: l.closed, points: R(l.pts) })) };
}
/** What must hold before the engine can use the draft; `ok` false blocks Save. */
export function checksOf(d: Draft): { ok: boolean; items: { ok: boolean; warn?: boolean; text: string }[] } {
  const items: { ok: boolean; warn?: boolean; text: string }[] = [];
  items.push({ ok: d.closed && d.free.length >= 3, text: d.closed ? `The free area is closed (${d.free.length} corners)` : "Close the free area: click its first corner again" });
  const wl = d.closed ? wallLine(d) : null;
  items.push({ ok: !!wl, text: wl ? (wl.length === 3 ? "Two wall edges meeting: a corner piece" : `One wall edge, ${fmt(Math.hypot(wl[1][0] - wl[0][0], wl[1][1] - wl[0][1]))} m`) : d.walls.length > 2 ? "At most two wall edges, and they must meet" : d.walls.length === 2 ? "The two wall edges must meet at a corner" : "Set a wall edge: Wall edge, then click an edge of the free area" });
  const bodyIn = d.closed && d.body.length >= 3 && d.body.every((p) => inPoly([p[0] + Math.sign(ext(d.body).u0 + ext(d.body).u1 - 2 * p[0]) * 0.005, p[1] + Math.sign(ext(d.body).t0 + ext(d.body).t1 - 2 * p[1]) * 0.005], d.free));
  items.push({ ok: bodyIn, text: bodyIn ? "The body stands inside the free area" : "Draw the body inside the free area (Body)" });
  if (wl && bodyIn) { const touch = d.body.some((p) => wl.some((a, i) => i < wl.length - 1 && segDist(p, a, wl[i + 1]) < 0.011)); items.push({ ok: touch, warn: !touch, text: touch ? "The body stands on the wall" : "The body does not touch the wall edge: the piece will stand off the wall" }); }
  if (d.closed && !convex(d.free)) items.push({ ok: true, warn: true, text: "The free area has an inner corner; the engine's inside test is made for convex outlines, check the result on the plan" });
  return { ok: items.every((x) => x.ok || x.warn), items };
}

// ---- the drawing board ---------------------------------------------------------------------------------------------------------
export function VariantBoard({ d, setD, tool, setTool, sel, setSel }: { d: Draft; setD: (d: Draft, commit?: boolean) => void; tool: Tool; setTool: (t: Tool) => void; sel: SelRef; setSel: (s: SelRef) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });   // measured; the first fit waits for it
  // the view is ui ZoomCanvas's (wheel, pan, Fit, the zoom row: APP_RULES "The canvas"), mirrored here: the board draws
  // in screen px (ox, oy: where u = 0, t = 0 falls; t up)
  const [view, setView] = useState({ s: 120, ox: 100, oy: 500 });
  const [fitKey, setFitKey] = useState(0);
  const [hover, setHover] = useState<Pt | null>(null);
  const [hoverEdge, setHoverEdge] = useState<number | null>(null);
  const [draw, setDraw] = useState<Pt[] | null>(null);   // points placed of a line or a free area being drawn
  const drag = useRef<null | { kind: "move"; from: Pt; base: Draft; what: SelRef } | { kind: "point"; ref: SelRef; j: number; base: Draft } | { kind: "rect"; a: Pt; body: boolean } | { kind: "edge"; of: "free" | "body"; i: number; n: Pt; from: Pt; base: Draft }>(null);
  const [overCap, setOverCap] = useState(false);
  useEffect(() => { const el = host.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);
  // what Fit frames, in the drawing frame (y down: t up becomes -t), taken when the editor opens and on F
  const bounds = useMemo(() => {
    const all = [...d.free, ...d.body, ...d.lines.flatMap((l) => l.pts)];
    if (!all.length) return { x0: -0.5, y0: -2.5, x1: 2.5, y1: 0.5 };
    const e = ext(all); return { x0: e.u0, y0: -e.t1, x1: e.u1, y1: -e.t0 };
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const fit = () => setFitKey((k) => k + 1);

  const S = (p: Pt): [number, number] => [view.ox + p[0] * view.s, view.oy - p[1] * view.s];
  const allPts = useMemo(() => [...d.free, ...d.body, ...d.lines.flatMap((l) => l.pts)], [d]);
  const model = (e: { clientX: number; clientY: number }, snapTo = true): Pt => {
    const r = host.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let p: Pt = [(x - view.ox) / view.s, (view.oy - y) / view.s];
    if (snapTo) { const near = allPts.find((q) => Math.hypot(S(q)[0] - x, S(q)[1] - y) < 8); p = near ? [near[0], near[1]] : [snap1(p[0]), snap1(p[1])]; }
    return p;
  };
  const edgeAt = (p: Pt) => { if (!d.closed) return null; let best: number | null = null, bd = 10 / view.s; d.free.forEach((a, i) => { const q = segDist(p, a, d.free[(i + 1) % d.free.length]); if (q < bd) { bd = q; best = i; } }); return best; };
  const shapeAt = (p: Pt): SelRef => {
    const tol = 7 / view.s;
    for (let i = d.lines.length - 1; i >= 0; i--) { const l = d.lines[i], n = l.pts.length; for (let k = 0; k < (l.closed ? n : n - 1); k++) if (segDist(p, l.pts[k], l.pts[(k + 1) % n]) < tol) return { kind: "line", i }; }
    for (let k = 0; k < d.body.length; k++) if (segDist(p, d.body[k], d.body[(k + 1) % d.body.length]) < tol) return { kind: "body" };
    if (d.body.length >= 3 && inPoly(p, d.body)) return { kind: "body" };
    return null;
  };
  /** The side of the free area or the body under p (8 px), the body first: it lies inside the free area. */
  const sideAt = (p: Pt): SelRef => {
    const tol = 8 / view.s, near = (poly: Pt[]) => { let b = -1, bd = tol; poly.forEach((a, i) => { const q = segDist(p, a, poly[(i + 1) % poly.length]); if (q < bd) { bd = q; b = i; } }); return b; };
    const bi = d.body.length >= 3 ? near(d.body) : -1; if (bi >= 0) return { kind: "edge", of: "body", i: bi };
    const fi = d.closed && d.free.length >= 3 ? near(d.free) : -1; return fi >= 0 ? { kind: "edge", of: "free", i: fi } : null;
  };
  /** The selected side's ends, middle and outward-or-not normal, in metres. */
  const edgeOf = (dd: Draft, r: SelRef) => {
    if (r?.kind !== "edge") return null; const poly = r.of === "free" ? dd.free : dd.body; if (r.i >= poly.length) return null;
    const a = poly[r.i], b = poly[(r.i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { a, b, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Pt, n: [-(b[1] - a[1]) / l, (b[0] - a[0]) / l] as Pt };
  };
  const onCap = (x: number, y: number) => { const g = edgeOf(d, sel); if (!g) return false; const c = S(g.m); return Math.hypot(c[0] - x, c[1] - y) < 14; };
  const ptsOf = (dd: Draft, r: SelRef): Pt[] => (!r || r.kind === "edge" ? [] : r.kind === "line" ? dd.lines[r.i]?.pts ?? [] : r.kind === "body" ? dd.body : dd.free);
  const withPts = (dd: Draft, r: SelRef, f: (pts: Pt[]) => Pt[]): Draft => (!r || r.kind === "edge" ? dd : r.kind === "line" ? { ...dd, lines: dd.lines.map((l, i) => (i === r.i ? { ...l, pts: f(l.pts) } : l)) } : r.kind === "body" ? { ...dd, body: f(dd.body) } : { ...dd, free: f(dd.free) });

  /** A press: true when the board takes it, false to let ZoomCanvas pan (the empty canvas, the middle or right button, Alt). */
  const down = (e: RPE): boolean => {
    last.current = null;
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) return false;
    const cap = () => (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = model(e);
    if (tool === "select") {
      // the selected side's capsule, a handle of the selected shape, a corner of the free area, a side (a press only
      // selects it), a shape, else nothing
      const r = host.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, hit = (q: Pt) => Math.hypot(S(q)[0] - x, S(q)[1] - y) < 8;
      const sp = ptsOf(d, sel).findIndex(hit), eg = edgeOf(d, sel);
      if (sel?.kind === "edge" && eg && onCap(x, y)) { drag.current = { kind: "edge", of: sel.of, i: sel.i, n: eg.n, from: model(e, false), base: d }; }
      else if (sel && sel.kind !== "corner" && sp >= 0) { drag.current = { kind: "point", ref: sel, j: sp, base: d }; }
      else { const ci = d.free.findIndex(hit); if (ci >= 0) { setSel({ kind: "corner", i: ci }); drag.current = { kind: "point", ref: { kind: "corner", i: ci }, j: ci, base: d }; }
      else { const sd = sideAt(model(e, false)); if (sd) setSel(sd);
      else { const s = shapeAt(model(e, false)); setSel(s); if (!s) return false; drag.current = { kind: "move", from: p, base: d, what: s }; } } }
      cap(); return true;
    }
    if (tool === "wall") { const ei = edgeAt(model(e, false)); if (ei == null) return false; setD({ ...d, walls: d.walls.includes(ei) ? d.walls.filter((x) => x !== ei) : [...d.walls, ei] }, true); return true; }
    if (tool === "rect" || tool === "body") { drag.current = { kind: "rect", a: p, body: tool === "body" }; cap(); return true; }
    if (tool === "line") { setDraw((q) => (q ? [...q, p] : [p])); return true; }
    if (tool === "free") {
      if (draw && draw.length >= 3 && Math.hypot(S(draw[0])[0] - S(p)[0], S(draw[0])[1] - S(p)[1]) < 10) { setD({ ...d, free: draw, closed: true, walls: [] }, true); setDraw(null); setTool("wall"); return true; }
      setDraw((q) => (q ? [...q, p] : [p])); return true;
    }
    return false;
  };
  const last = useRef<Draft | null>(null);
  const show = (dd: Draft) => { last.current = dd; setD(dd); };
  const move = (e: RPE) => {
    const g = drag.current, p = model(e);
    setHover(p); if (tool === "wall") setHoverEdge(edgeAt(model(e, false)));
    if (!g && tool === "select") { const r = host.current!.getBoundingClientRect(); setOverCap(onCap(e.clientX - r.left, e.clientY - r.top)); }
    if (!g) return;
    if (g.kind === "move") { const du = snap1(p[0] - g.from[0]), dt = snap1(p[1] - g.from[1]); show(withPts(g.base, g.what, (pts) => pts.map((q) => [r4(q[0] + du), r4(q[1] + dt)] as Pt))); return; }
    if (g.kind === "edge") {   // the side moves across along its normal, in 1 cm steps; its neighbours stretch
      const q = model(e, false), t = snap1((q[0] - g.from[0]) * g.n[0] + (q[1] - g.from[1]) * g.n[1]), poly = g.of === "free" ? g.base.free : g.base.body, j = (g.i + 1) % poly.length;
      const next = poly.map((v, k) => (k === g.i || k === j ? [r4(v[0] + g.n[0] * t), r4(v[1] + g.n[1] * t)] as Pt : v));
      show(g.of === "free" ? { ...g.base, free: next } : { ...g.base, body: next }); return;
    }
    if (g.kind === "point") {
      if (g.ref?.kind === "body" && g.base.body.length === 4) { const o = g.base.body[(g.j + 2) % 4]; show({ ...g.base, body: rect(o, p) }); return; }   // the body stays a rectangle
      show(withPts(g.base, g.ref, (pts) => pts.map((q, k) => (k === g.j ? p : q)))); return;
    }
  };
  const up = (e: RPE) => {
    const g = drag.current; drag.current = null; if (!g) return;
    if (g.kind === "rect") { const p = model(e); if (Math.abs(p[0] - g.a[0]) > 0.02 && Math.abs(p[1] - g.a[1]) > 0.02) { if (g.body) { setD({ ...d, body: rect(g.a, p) }, true); setSel({ kind: "body" }); } else { setD({ ...d, lines: [...d.lines, { closed: true, pts: rect(g.a, p) }] }, true); setSel({ kind: "line", i: d.lines.length }); } } return; }
    if (g.kind === "move" || g.kind === "point" || g.kind === "edge") { if (last.current) setD(last.current, true); last.current = null; }
  };
  const finishLine = () => { if (draw && draw.length >= 2) { setD({ ...d, lines: [...d.lines, { closed: false, pts: draw }] }, true); setSel({ kind: "line", i: d.lines.length }); } setDraw(null); };
  const dbl = (e: RME) => {
    if (tool === "line") { finishLine(); return; }
    if (tool === "select" && d.closed) { const p = model(e), ei = edgeAt(model(e, false)); if (ei != null) { const free = [...d.free]; free.splice(ei + 1, 0, p); setD({ ...d, free, walls: d.walls.map((w) => (w > ei ? w + 1 : w)).filter((w) => w !== ei) }, true); } }
  };
  useEffect(() => { const k = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.closest?.("input, select, textarea")) return;
    if (e.key === "Enter") { if (tool === "line") finishLine(); return; }
    if (e.key === "Escape") { if (draw) setDraw(null); else setSel(null); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault();
      if (sel.kind === "line") { setD({ ...d, lines: d.lines.filter((_, i) => i !== sel.i) }, true); setSel(null); }
      else if (sel.kind === "corner" && d.free.length > 3) { setD({ ...d, free: d.free.filter((_, i) => i !== sel.i), walls: [] }, true); setSel(null); }
      return; }
    if (e.key.startsWith("Arrow") && sel && sel.kind !== "corner" && sel.kind !== "edge") { e.preventDefault(); const st = e.shiftKey ? 0.1 : 0.01, du = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0, dt = e.key === "ArrowDown" ? -st : e.key === "ArrowUp" ? st : 0; setD(withPts(d, sel, (pts) => pts.map((q) => [r4(q[0] + du), r4(q[1] + dt)] as Pt)), true); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = TOOLS.find((x) => x.key === e.key.toUpperCase()); if (t) { setTool(t.t); setDraw(null); }
    if (e.key.toUpperCase() === "F") fit();
  }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); });

  const P = (pts: Pt[], close = true) => "M" + pts.map((q) => S(q).map((v) => v.toFixed(1)).join(" ")).join("L") + (close ? "Z" : "");
  const n = d.free.length, wl = d.closed ? wallLine(d) : null;
  const e0 = d.free.length ? ext(d.free) : null;
  // the grid: 10 cm, 50 cm stronger
  const grid: ReactElement[] = [];
  if (view.s * 0.1 > 5) { const u0 = Math.floor(-view.ox / view.s * 10), u1 = Math.ceil((size.w - view.ox) / view.s * 10), t0 = Math.floor((view.oy - size.h) / view.s * 10), t1 = Math.ceil(view.oy / view.s * 10);
    for (let i = u0; i <= u1; i++) grid.push(<line key={"u" + i} x1={view.ox + i * view.s / 10} y1={0} x2={view.ox + i * view.s / 10} y2={size.h} className={i % 5 ? "fu-ed-g" : "fu-ed-G"} />);
    for (let i = t0; i <= t1; i++) grid.push(<line key={"t" + i} x1={0} y1={view.oy - i * view.s / 10} x2={size.w} y2={view.oy - i * view.s / 10} className={i % 5 ? "fu-ed-g" : "fu-ed-G"} />); }
  const eg = edgeOf(d, sel), cursor = tool === "select" ? (drag.current?.kind === "edge" || overCap ? (eg && Math.abs(eg.n[0]) > Math.abs(eg.n[1]) ? "ew-resize" : "ns-resize") : "default") : "crosshair";
  return (
    <div ref={host} className="fu-ed-board" onDoubleClick={dbl} onContextMenu={(e) => e.preventDefault()}>
      <ZoomCanvas onView={(w) => setView({ s: w.s, ox: w.tx, oy: w.ty })} legendReserve={0} bounds={bounds} fitKey={fitKey} pad={90} cursor={cursor} level={(z) => `${Math.round(z * 100)} %`}
        onPointer={(kind, _q, e) => { if (kind === "down") return down(e); if (kind === "move") move(e); else up(e); return true; }}
        overlay={() => <svg className="fu-ed-svg" width={size.w} height={size.h}>
        <defs><pattern id="fu-ed-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" className="fu-ed-hl" /></pattern></defs>
        {grid}
        {d.closed && n >= 3 ? <path d={P(d.free)} className="fu-ed-free" /> : null}
        {!d.closed && n ? <path d={P(d.free, false)} className="fu-ed-free open" /> : null}
        {wl ? <path d={P(wl, false)} className="fu-ed-wall" /> : null}
        {tool === "wall" && hoverEdge != null ? <path d={P([d.free[hoverEdge], d.free[(hoverEdge + 1) % n]], false)} className="fu-ed-wallhover" /> : null}
        {d.body.length >= 3 ? <path d={P(d.body)} className={"fu-ed-body" + (sel?.kind === "body" ? " sel" : "")} /> : null}
        {d.lines.map((l, i) => <path key={i} d={P(l.pts, l.closed)} className={"fu-ed-line" + (sel?.kind === "line" && sel.i === i ? " sel" : "")} />)}
        {(tool === "select" || tool === "free") && d.closed ? d.free.map((q, i) => <circle key={"c" + i} cx={S(q)[0]} cy={S(q)[1]} r={5} className={"fu-ed-corner" + (sel?.kind === "corner" && sel.i === i ? " sel" : "")} />) : null}
        {sel && sel.kind !== "corner" ? ptsOf(d, sel).map((q, i) => <rect key={"h" + i} x={S(q)[0] - 4.5} y={S(q)[1] - 4.5} width={9} height={9} className="fu-ed-handle" />) : null}
        {(() => { const g = tool === "select" ? edgeOf(d, sel) : null; if (!g) return null;
          const a = S(g.a), b = S(g.b), c = S(g.m), ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, dir = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? "ns" : "ew";
          // the selected side: running clay dash and a white capsule across its middle (ui PlanOutline's look)
          return <><path className="st-outline-active" d={P([g.a, g.b], false)} /><rect className="st-outline-side" data-dir={dir} x={c[0] - 15} y={c[1] - 5} width={30} height={10} rx={5} transform={`rotate(${ang.toFixed(2)} ${c[0].toFixed(1)} ${c[1].toFixed(1)})`} /></>; })()}
        {draw ? <><path d={P(hover ? [...draw, hover] : draw, false)} className={tool === "free" ? "fu-ed-free open" : "fu-ed-line sel"} />{draw.map((q, i) => <circle key={i} cx={S(q)[0]} cy={S(q)[1]} r={i === 0 && tool === "free" ? 8 : 3.5} className="fu-ed-corner" />)}</> : null}
        {drag.current?.kind === "rect" && hover ? <path d={P(rect((drag.current as { a: Pt }).a, hover))} className={(drag.current as { body: boolean }).body ? "fu-ed-body sel" : "fu-ed-line sel"} /> : null}
        {e0 && d.closed ? <>
          {/* the free area's width and depth (APP_RULES 10: PlanDimension, in metres: the group maps (u, -t) to the screen) */}
          <g className="st-plan" transform={`matrix(${view.s} 0 0 ${view.s} ${view.ox} ${view.oy})`}>
            <PlanDimension a={[e0.u0, -e0.t1]} b={[e0.u1, -e0.t1]} k={1 / view.s} offset={16} />
            <PlanDimension a={[e0.u1, -e0.t1]} b={[e0.u1, -e0.t0]} k={1 / view.s} offset={16} />
          </g></> : null}
      </svg>}>
        {() => null}
      </ZoomCanvas>
      <div className="fu-ed-hint">{tool === "free" ? (draw ? "Click the next corner · click the first corner to close · Esc cancels" : "Click the first corner of the free area")
        : tool === "wall" ? "Click an edge of the free area to make it the wall, again to clear it · two edges that meet make a corner piece"
        : tool === "line" ? (draw ? "Click the next point · double-click or Enter to finish · Esc cancels" : "Click to start a line")
        : tool === "rect" ? "Drag a rectangle" : tool === "body" ? "Drag the body: the piece itself, on the wall"
        : "Click a shape · drag to move · drag a point to reshape · click a side, drag its handle to move it · double-click an edge of the free area for a corner · arrows move 1 cm · drag the empty canvas to pan · F fits"}
        {hover ? <span className="fu-ed-xy">{fmt(hover[0])}, {fmt(hover[1])}</span> : null}</div>
    </div>
  );
}

// ---- the editor: board, tool pill and bar; the inspector goes into the right panel ------------------------------------------
export function useVariantEditor(target: EditTarget | null, rules: Rules | null) {
  const [hist, setHist] = useState<{ past: Draft[]; now: Draft } | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [sel, setSel] = useState<SelRef>(null);
  useEffect(() => {
    if (!target || !rules) { setHist(null); return; }
    const vs = entryOf(rules, target.cat, target.name, target.apt)?.pieces[0]?.variants ?? [];
    const src = target.index != null ? vs[target.index] : target.from != null ? vs[target.from] : null;
    setHist({ past: [], now: src ? draftOf(src) : emptyDraft() }); setTool(src ? "select" : "free"); setSel(null);
  }, [target, rules]);   // eslint-disable-line react-hooks/exhaustive-deps
  const setD = (d: Draft, commit = false) => setHist((h) => (h ? { past: commit ? [...h.past.slice(-60), h.now] : h.past, now: d } : h));
  const undo = () => setHist((h) => (h && h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1] } : h));
  return { d: hist?.now ?? null, setD, undo, canUndo: !!hist?.past.length, tool, setTool, sel, setSel };
}
export type EditorState = ReturnType<typeof useVariantEditor>;

export function EditorStage({ target, ed, onCancel, onSave }: { target: EditTarget; ed: EditorState; onCancel: () => void; onSave: (asNew: boolean) => void }) {
  if (!ed.d) return null;
  const ch = checksOf(ed.d);
  const title = target.index != null ? `Editing ${pieceName(target.name).toLowerCase()}, variant ${target.index + 1}` : `New ${pieceName(target.name).toLowerCase()} variant`;
  return (
    <div className="fu-ed">
      <div className="fu-ed-bar"><Icon name="edit" /><span className="fu-ed-title" title={`${title} · ${target.roomLabel.toLowerCase()} · ${target.apt === 4 ? "4+" : target.apt}-room library`}><b>{title}</b> <span className="fu-muted">· {target.roomLabel.toLowerCase()} · {target.apt === 4 ? "4+" : target.apt}-room</span></span>
        <button className="st-btn st-btn--ghost st-btn--sm" onClick={ed.undo} disabled={!ed.canUndo} title="Undo the last change in the editor" aria-label="Undo"><Icon name="undo" /></button>
        <button className="st-btn st-btn--ghost st-btn--sm" onClick={onCancel}>Cancel</button>
        {target.index != null ? <button className="st-btn st-btn--secondary st-btn--sm" disabled={!ch.ok} onClick={() => onSave(true)}>Save as new variant</button> : null}
        <button className="st-btn st-btn--primary st-btn--sm" disabled={!ch.ok} onClick={() => onSave(target.index == null)}>{target.index != null ? `Save as variant ${target.index + 1}` : "Save as new variant"}</button>
      </div>
      <div className="st-pill st-pill--round fu-ed-tools">{TOOLS.map((x) => <button key={x.t} aria-pressed={ed.tool === x.t} onClick={() => ed.setTool(x.t)} title={`${x.label} (${x.key})`}>{x.label}</button>)}</div>
      <VariantBoard d={ed.d} setD={ed.setD} tool={ed.tool} setTool={ed.setTool} sel={ed.sel} setSel={ed.setSel} />
    </div>
  );
}

function Num({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [s, setS] = useState(fmt(value));
  useEffect(() => setS(fmt(value)), [value]);
  const done = () => { const v = parseFloat(s.replace(",", ".")); if (isFinite(v) && v >= 0.05 && v <= 8) { if (Math.abs(v - value) > 1e-6) onCommit(v); } else setS(fmt(value)); };
  return <label className="fu-num"><span>{label}</span><input value={s} inputMode="decimal" aria-label={label} onChange={(e) => setS(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} /><span>m</span></label>;
}
/** Scale points about a fixed corner so their extent becomes W × D. */
const resize = (pts: Pt[], W: number, D: number): Pt[] => { const e = ext(pts), w = e.u1 - e.u0 || 1, h = e.t1 - e.t0 || 1; return pts.map((p) => [r4(e.u0 + ((p[0] - e.u0) * W) / w), r4(e.t0 + ((p[1] - e.t0) * D) / h)] as Pt); };

export function EditorInspector({ ed }: { ed: EditorState }) {
  const d = ed.d; if (!d) return null;
  const ch = checksOf(d), fe = d.free.length ? ext(d.free) : null, be = d.body.length ? ext(d.body) : null, wl = d.closed ? wallLine(d) : null;
  const s = ed.sel, sp = s?.kind === "line" ? d.lines[s.i]?.pts : null, se = sp ? ext(sp) : null;
  const wd = (e: { u0: number; u1: number; t0: number; t1: number } | null) => (e ? `${(e.u1 - e.u0).toFixed(2)} × ${(e.t1 - e.t0).toFixed(2)} m` : "none");
  const open = ch.items.filter((x) => !x.ok || x.warn).length;
  // sections that fold with a summary (one panel behaviour, 2026-12-15)
  return (
    <div className="fu-ins">
      <Section title="Free area" look="label" fold summary={wd(fe)}>
        {fe ? <div className="fu-ins-row"><Num label="W" value={fe.u1 - fe.u0} onCommit={(v) => ed.setD({ ...d, free: resize(d.free, v, fe.t1 - fe.t0) }, true)} /><Num label="D" value={fe.t1 - fe.t0} onCommit={(v) => ed.setD({ ...d, free: resize(d.free, fe.u1 - fe.u0, v) }, true)} /><span className="fu-muted fu-small">{d.free.length} corners</span></div> : null}
        <p className="fu-muted fu-small">The space the piece needs clear around it. Any outline: draw it with Free area, or drag its corners.</p></Section>
      <Section title="Against a wall" look="label" fold summary={wl?.length === 2 ? "one wall" : wl?.length === 3 ? "corner" : "not set"}>
        <div className="fu-ins-row"><span className={"fu-ins-chip" + (wl?.length === 2 ? " on" : "")}>One wall</span><span className={"fu-ins-chip" + (wl?.length === 3 ? " on" : "")}>Corner</span></div>
        <p className="fu-muted fu-small">With Wall edge, click the edge of the free area that stands on the wall; two edges that meet make a corner piece. Whether a piece may stand free (the dining table) is set in the engine per piece, not here.</p></Section>
      <Section title="Body" look="label" fold summary={wd(be)}>
        {be ? <div className="fu-ins-row"><Num label="W" value={be.u1 - be.u0} onCommit={(v) => ed.setD({ ...d, body: resize(d.body, v, be.t1 - be.t0) }, true)} /><Num label="D" value={be.t1 - be.t0} onCommit={(v) => ed.setD({ ...d, body: resize(d.body, be.u1 - be.u0, v) }, true)} /></div> : null}
        <p className="fu-muted fu-small">The piece itself: it sets how deep the piece stands from the wall, and no other piece may stand on it.</p></Section>
      <Section title="Lines" look="label" fold summary={`${d.lines.length} shape${d.lines.length === 1 ? "" : "s"}`}>
        <div className="fu-ins-row"><span className="fu-small">{d.lines.length} shape{d.lines.length === 1 ? "" : "s"}</span>{se ? <span className="fu-small fu-clay">1 selected</span> : null}</div>
        {se && s?.kind === "line" ? <div className="fu-ins-row"><Num label="W" value={se.u1 - se.u0} onCommit={(v) => ed.setD({ ...d, lines: d.lines.map((l, i) => (i === s.i ? { ...l, pts: resize(l.pts, v, se.t1 - se.t0) } : l)) }, true)} /><Num label="D" value={se.t1 - se.t0} onCommit={(v) => ed.setD({ ...d, lines: d.lines.map((l, i) => (i === s.i ? { ...l, pts: resize(l.pts, se.u1 - se.u0, v) } : l)) }, true)} />
          <button className="fu-icon-btn" title="Duplicate" onClick={() => { ed.setD({ ...d, lines: [...d.lines, { ...d.lines[s.i], pts: d.lines[s.i].pts.map((p) => [r4(p[0] + 0.1), r4(p[1] + 0.1)] as Pt) }] }, true); ed.setSel({ kind: "line", i: d.lines.length }); }}><Icon name="duplicate" /></button>
          <button className="fu-icon-btn" title="Delete" onClick={() => { ed.setD({ ...d, lines: d.lines.filter((_, i) => i !== s.i) }, true); ed.setSel(null); }}><Icon name="bin" /></button></div> : null}
        <p className="fu-muted fu-small">Drawing only: they show the piece on the plan; the engine does not check them.</p></Section>
      <Section title="Check" look="label" fold summary={open ? `${open} to look at` : "all fine"}>
        {ch.items.map((x, i) => <div key={i} className={"fu-chk" + (x.ok && !x.warn ? "" : x.warn ? " warn" : " bad")}><i>{x.ok && !x.warn ? "✓" : "!"}</i><span>{x.text}</span></div>)}
        <p className="fu-muted fu-small">Save puts the variant into this session's rules and furnishes the plan again; the score panel then shows what changed. Start over drops it.</p></Section>
    </div>
  );
}
