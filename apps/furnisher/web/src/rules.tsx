// The second left panel, "Furnishing rules" (the actual furniture, not just text,
// and everything the scoring uses set up here). It shows the pinned engine's own rules: per room the pieces in their placing
// order, each piece's variants drawn from the library with their rate, the smaller fallback piece, the weight, and whether the
// piece stands against a wall. Sizes, pieces and weights can be changed: sizes and pieces go to the engine as a custom library
// and placement order (the engine's code is unchanged), weights are applied to the engine's per-piece points in the app.
import { useEffect, useState } from "react";
import { SCORE_SECTION } from "./how";
import { Icon, roomGroup, openHowItWorks } from "@spatialtimber/ui";
import type { LibEntry, Pt, Rules, Variant } from "./engine/types";
import { VariantSvg } from "./score";
import { pieceName } from "./model";
import type { EditTarget } from "./editor";

export type Weights = Record<string, number[]>;

/** The rooms of the placement order, with the library's category for each. */
export const ROOMS: { key: string; label: string; type: string; cat: string }[] = [
  { key: "Bedroom", label: "Bedroom", type: "Bedroom", cat: "Bedroom" },
  { key: "Children", label: "Children's room", type: "Children", cat: "Children" },
  { key: "Living room", label: "Living room", type: "Living room", cat: "Livingroom" },
  { key: "Kitchen", label: "Kitchen", type: "Kitchen", cat: "Kitchen" },
  { key: "Bathroom", label: "Bathroom", type: "Bathroom", cat: "Bathroom" },
  { key: "WC", label: "WC", type: "WC", cat: "WC" },
];
/** The pinned engine's weights (scorer.ts at 8130eaf): bedroom 60/40, children's room 70/30, the other rooms equal. */
export const defaultWeights = (key: string, n: number): number[] =>
  key === "Bedroom" && n === 2 ? [0.6, 0.4] : key === "Children" && n === 2 ? [0.7, 0.3] : Array.from({ length: n }, () => 1 / n);
/** The pipeline key of an engine room name ("Children 2" is a children's room). */
export const roomKey = (engineName: string) => (engineName.startsWith("Children") ? "Children" : engineName);
const FREESTANDING = new Set(["Dining"]);   // pipeline.ts at 8130eaf: placed free in the room, not against a wall

export const entryOf = (r: Rules, cat: string, name: string, apt: number): LibEntry | undefined =>
  r.library.furniture.find((e) => e.category === cat && e.furnitureName === name && e.apartmentType === apt);

// ---- a variant's own frame (placer.ts getSourceFrame): x along its wall line, y into the room --------------------------------
export type Frame = { o: Pt; x: Pt; y: Pt };
export const frameOf = (v: Variant): Frame => {
  const [o, p1] = v.linePlacement.points, d = Math.hypot(p1[0] - o[0], p1[1] - o[1]) || 1, x: Pt = [(p1[0] - o[0]) / d, (p1[1] - o[1]) / d];
  const b = v.bboxBig.points, c: Pt = [b.reduce((s, p) => s + p[0], 0) / b.length, b.reduce((s, p) => s + p[1], 0) / b.length];
  const y0: Pt = [-x[1], x[0]], y: Pt = y0[0] * (c[0] - o[0]) + y0[1] * (c[1] - o[1]) > 0 ? y0 : [-y0[0], -y0[1]];
  return { o, x, y };
};
export const loc = (f: Frame, p: Pt): Pt => { const d: Pt = [p[0] - f.o[0], p[1] - f.o[1]]; return [d[0] * f.x[0] + d[1] * f.x[1], d[0] * f.y[0] + d[1] * f.y[1]]; };
const world = (f: Frame, u: number, t: number): Pt => [f.o[0] + u * f.x[0] + t * f.y[0], f.o[1] + u * f.x[1] + t * f.y[1]];
const extent = (f: Frame, pts: Pt[]) => { const l = pts.map((p) => loc(f, p)); return { u0: Math.min(...l.map((q) => q[0])), u1: Math.max(...l.map((q) => q[0])), t0: Math.min(...l.map((q) => q[1])), t1: Math.max(...l.map((q) => q[1])) }; };
/** A piece's width along its wall and its depth into the room, in metres. */
export const sizeOf = (v: Variant): [number, number] => { const e = extent(frameOf(v), v.bboxSmall.points); return [e.u1 - e.u0, e.t1 - e.t0]; };
/** The variant with its piece W wide and D deep: the piece's own lines scale, its free area keeps its margins around it. */
export function resized(v: Variant, W: number, D: number): Variant {
  const f = frameOf(v), e = extent(f, v.bboxSmall.points), w0 = e.u1 - e.u0 || 1, d0 = e.t1 - e.t0 || 1, eps = 1e-6;
  const mu = (u: number) => (u < e.u0 - eps ? u : u > e.u1 + eps ? u + W - w0 : e.u0 + ((u - e.u0) * W) / w0);
  const mt = (t: number) => (t < e.t0 - eps ? t : t > e.t1 + eps ? t + D - d0 : e.t0 + ((t - e.t0) * D) / d0);
  const m = (pts: Pt[]) => pts.map((p) => { const [u, t] = loc(f, p); const q = world(f, mu(u), mt(t)); return [Math.round(q[0] * 1e4) / 1e4, Math.round(q[1] * 1e4) / 1e4] as Pt; });
  return { ...v, linePlacement: { ...v.linePlacement, points: m(v.linePlacement.points) }, bboxBig: { ...v.bboxBig, points: m(v.bboxBig.points) }, bboxSmall: { ...v.bboxSmall, points: m(v.bboxSmall.points) }, geometry: v.geometry.map((g) => ({ ...g, points: m(g.points) })) };
}
const dims = (v: Variant, big = false) => { const e = extent(frameOf(v), (big ? v.bboxBig : v.bboxSmall).points); return `${(e.u1 - e.u0).toFixed(2)} × ${(e.t1 - e.t0).toFixed(2)}`; };

/** The smaller piece the fallback rules put in place of `name` in this room and apartment type, if any. */
function fallbackOf(r: Rules, key: string, cat: string, name: string, apt: number): { v: Variant; label: string } | null {
  for (const rule of r.fallbacks.rules) {
    const x = rule.replace[name];
    if (rule.room !== key || !rule.aptTypes.includes(apt) || !x) continue;
    const e = entryOf(r, cat, typeof x === "string" ? x : x.name, typeof x === "string" ? apt : x.aptType);
    const v = e?.pieces[0]?.variants[0];
    if (v) return { v, label: rule.label };
  }
  return null;
}

/** A piece that only stands in for another (a fallback rule's smaller piece). */
const isFallbackPiece = (r: Rules, name: string) => r.fallbacks.rules.some((x) => Object.values(x.replace).some((v) => (typeof v === "string" ? v : v.name) === name));

/** What differs from the pinned rules, in words. */
export function changesOf(base: Rules | null, rules: Rules | null, weights: Weights): string[] {
  const out: string[] = [];
  if (base && rules) {
    base.library.furniture.forEach((e, i) => { if (JSON.stringify(e) !== JSON.stringify(rules.library.furniture[i])) out.push(`${pieceName(e.furnitureName)} variants (${e.apartmentType === 4 ? "4+" : e.apartmentType}-room)`); });
    Object.keys(base.pipeline).forEach((k) => { if (JSON.stringify(base.pipeline[k]) !== JSON.stringify(rules.pipeline[k])) out.push(`${ROOMS.find((x) => x.key === k)?.label ?? k} pieces`); });
  }
  Object.keys(weights).forEach((k) => out.push(`${ROOMS.find((x) => x.key === k)?.label ?? k} weights`));
  return out;
}

function NumIn({ value, onCommit, label, min, max, unit }: { value: number; onCommit: (v: number) => void; label: string; min: number; max: number; unit?: string }) {
  const [s, setS] = useState(value.toFixed(2));
  useEffect(() => setS(unit === "%" ? String(Math.round(value)) : value.toFixed(2)), [value, unit]);
  const done = () => { const n = parseFloat(s.replace(",", ".")); if (isFinite(n) && n >= min && n <= max) { if (Math.abs(n - value) > 1e-6) onCommit(n); } else setS(unit === "%" ? String(Math.round(value)) : value.toFixed(2)); };
  return (
    <label className="fu-num" title={label}><span>{label}</span>
      <input value={s} inputMode="decimal" aria-label={label} onChange={(e) => setS(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />{unit ? <span>{unit}</span> : null}</label>
  );
}

export function RulesPanel({ base, rules, weights, apt, pdf, onRules, onWeights, onEdit, editing, focus }: {
  base: Rules | null; rules: Rules | null; weights: Weights; apt: number; pdf: boolean;
  onRules: (r: Rules | null) => void; onWeights: (w: Weights) => void;
  onEdit: (t: EditTarget) => void; editing: EditTarget | null;
  /** Open at this room (and piece): from a piece's or a room's menu on the plan; `n` makes a repeat count. */
  focus?: { key: string; name: string; apt: number; n: number } | null;
}) {
  const [addMenu, setAddMenu] = useState<string | null>(null);   // the room whose "Add a piece" menu is open
  const [newMenu, setNewMenu] = useState<string | null>(null);   // the piece whose "+ Variant" menu is open
  const [at, setAt] = useState(apt);
  useEffect(() => setAt(apt), [apt]);
  const [room, setRoom] = useState<string | null>("Bedroom");
  const [piece, setPiece] = useState<string | null>("Bed");
  useEffect(() => {
    if (!focus) return;
    setAt(focus.apt); setRoom(focus.key); if (focus.name) setPiece(focus.name);
    requestAnimationFrame(() => document.querySelector(`[data-rroom="${CSS.escape(focus.key)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, [focus]);
  const r = rules ?? base;
  if (!r || !base) return <p className="fu-muted">Loading the engine's rules…</p>;
  const changes = changesOf(base, rules, weights);

  const edit = (f: (x: Rules) => void) => { const x = structuredClone(r); f(x); onRules(JSON.stringify(x) === JSON.stringify(base) ? null : x); };
  const setSize = (cat: string, name: string, j: number, W: number, D: number) => edit((x) => {
    const e = entryOf(x, cat, name, at); const v = e?.pieces[0]?.variants[j]; if (e && v) e.pieces[0].variants[j] = resized(v, W, D);
  });
  const remove = (key: string, step: number, name: string) => {
    const n = (r.pipeline[key] ?? []).length;
    edit((x) => { const st = x.pipeline[key]; st[step] = st[step].filter((nm) => nm !== name); if (!st[step].length) st.splice(step, 1); });
    if (weights[key] && (r.pipeline[key][step] ?? []).length === 1) { const w = weights[key].filter((_, i) => i !== step); onWeights({ ...weights, [key]: w.length === n - 1 ? w : defaultWeights(key, n - 1) }); }
  };
  const restore = (key: string) => { edit((x) => { x.pipeline[key] = structuredClone(base.pipeline[key]); }); const w = { ...weights }; delete w[key]; onWeights(w); };
  const setWeight = (key: string, n: number, i: number, pct: number) => {
    // the other pieces share what is left in their present proportion, so the weights always add up to 100 %
    const cur = weights[key] ?? defaultWeights(key, n), v = Math.min(1, Math.max(0, pct / 100)), rest = cur.reduce((s, x, k) => (k === i ? s : s + x), 0);
    const w = cur.map((x, k) => (k === i ? v : n === 1 ? x : rest > 1e-9 ? (x / rest) * (1 - v) : (1 - v) / (n - 1)));
    const d = defaultWeights(key, n), same = w.every((v, k) => Math.abs(v - d[k]) < 1e-6);
    const nw = { ...weights }; if (same) delete nw[key]; else nw[key] = w; onWeights(nw);
  };

  return (
    <div className="fu-rules">
      <div className="fu-field"><span className="fu-muted">For a</span>
        <div className="st-seg">{[1, 2, 3, 4].map((n) => <button key={n} className={at === n ? "active" : ""} onClick={() => setAt(n)} title={`The library for ${n === 4 ? "4 or more" : n}-room apartments`}>{n === 4 ? "4+" : n}-room</button>)}</div>
      </div>
      <div className="fu-how">
        <b>How a room scores</b>
        <span>Room</span><span>each piece's points × its weight, added up</span>
        <span>Positions</span><span>2 or more 100 %, only 1 75 %, none 0</span>
        <span>Variant</span><span>the first that fits; a later one ×0.85</span>
        <span>Order</span><span>pieces placed one after another, each keeps its free area</span>
        <span>Fallback</span><span>a smaller piece when one fits nowhere, {r.fallbacks.penaltyPoints} points off</span>
        <button className="st-btn st-btn--ghost st-btn--sm fu-how-more" onClick={() => openHowItWorks(SCORE_SECTION)}><Icon name="info" /><span>How scoring works</span></button>
      </div>
      <div className="fu-rrooms">
        {ROOMS.filter((rm) => r.pipeline[rm.key]).map((rm) => {
          const steps = r.pipeline[rm.key], on = room === rm.key, n = steps.length;
          const w = weights[rm.key] ?? defaultWeights(rm.key, n), sw = w.reduce((s, v) => s + v, 0) || 1;
          return (
            <div key={rm.key} className={"fu-rroom" + (on ? " open" : "")} data-rroom={rm.key}>
              <button className="fu-rroom-head" onClick={() => setRoom(on ? null : rm.key)} aria-expanded={on}>
                <i className="fu-swatch" data-room={roomGroup(rm.type)} /><span className="fu-rroom-name">{rm.label}</span>
                {on ? <span className="fu-rroom-count">{n} piece{n === 1 ? "" : "s"}</span> : null}
                {!on ? <span className="fu-rroom-thumbs">{steps.map((st) => { const v = entryOf(r, rm.cat, st[0], at)?.pieces[0]?.variants[0]; return v ? <VariantSvg key={st[0]} v={v} w={26} h={22} /> : null; })}</span> : null}
                <Icon name={on ? "chevron" : "next"} />
              </button>
              {on ? (
                <div className="fu-rroom-body">
                  {steps.map((st, si) => st.map((name, ni) => {
                    const e = entryOf(r, rm.cat, name, at), vs = e?.pieces[0]?.variants ?? [], open = piece === name;
                    const fb = fallbackOf(r, rm.key, rm.cat, name, at), place = FREESTANDING.has(name) ? "free standing" : "against a wall";
                    const wt = ni === 0 ? `${Math.round((w[si] / sw) * 100)} %` : "same step";
                    if (!vs.length) return <p key={name} className="fu-muted fu-small">{pieceName(name)}: not in the {at === 4 ? "4+" : at}-room library.</p>;
                    if (!open) return (
                      <button key={name} className="fu-pc" onClick={() => setPiece(name)}>
                        <span className="fu-pc-thumb" data-room={roomGroup(rm.type)}><VariantSvg v={vs[0]} w={64} h={50} /></span>
                        <span className="fu-pc-text"><span><span className="fu-pc-i">{si + 1}</span> <b>{ni ? `or ${pieceName(name)}` : pieceName(name)}</b></span>
                          <span className="fu-muted fu-small">{vs.length} variant{vs.length > 1 ? "s" : ""} · weight {wt} · {place}</span></span>
                        <Icon name="next" />
                      </button>
                    );
                    return (
                      <div key={name} className="fu-pc open">
                        <div className="fu-pc-head"><span className="fu-pc-i">{si + 1}</span><b>{ni ? `or ${pieceName(name)}` : pieceName(name)}</b>
                          {ni === 0 ? <NumIn label="Weight" unit="%" min={0} max={100} value={w[si] * 100} onCommit={(v) => setWeight(rm.key, n, si, v)} /> : <span className="fu-muted fu-small">alternative, same step</span>}
                          <button className="fu-icon-btn" onClick={() => remove(rm.key, si, name)} title={`Take the ${pieceName(name).toLowerCase()} out of the ${rm.label.toLowerCase()}`} aria-label="Remove the piece"><Icon name="x" /></button>
                          <button className="fu-icon-btn" onClick={() => setPiece(null)} aria-label="Close the piece"><Icon name="chevron" /></button>
                        </div>
                        <span className="fu-muted fu-small">Variants, in order of preference</span>
                        <div className="fu-vtiles">
                          {vs.map((v, j) => { const [W, D] = sizeOf(v); return (
                            <div key={j} className="fu-vtile">
                              <button className={"fu-vtile-art fu-vtile-edit" + (editing && editing.name === name && editing.cat === rm.cat && editing.apt === at && editing.index === j ? " editing" : "")} data-room={roomGroup(rm.type)} title={`Edit variant ${j + 1} in the variant editor`}
                                onClick={() => onEdit({ key: rm.key, cat: rm.cat, name, apt: at, index: j, from: null, roomLabel: rm.label })}><VariantSvg v={v} w={60} h={52} /><b className={j ? "later" : ""}>{j ? "×0.85" : "100 %"}</b><em>Edit</em></button>
                              <span className="fu-vtile-dim">{W.toFixed(2)} × {D.toFixed(2)}</span>
                              <span className="fu-vtile-free">free {dims(v, true)}</span>
                            </div>); })}
                          {fb ? (
                            <div className="fu-vtile fb" title={fb.label}>
                              <div className="fu-vtile-art" data-room={roomGroup(rm.type)}><VariantSvg v={fb.v} w={60} h={52} /><b className="fb">−{r.fallbacks.penaltyPoints}</b></div>
                              <span className="fu-vtile-dim">{dims(fb.v)}</span><span className="fu-vtile-free">free {dims(fb.v, true)}</span>
                            </div>
                          ) : null}
                        </div>
                        {fb ? <span className="fu-small"><b className="fu-clay">If none fits:</b> the dashed one, a smaller piece, {r.fallbacks.penaltyPoints} points off the room.</span> : null}
                        <div className="fu-newvar">
                          <div className="st-seg fu-seg-sm" title="How the engine places it (its placing rules; not a setting)"><span className={place === "against a wall" ? "active" : ""}>Against a wall</span><span className={place === "free standing" ? "active" : ""}>Free standing</span></div>
                          <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => setNewMenu(newMenu === name ? null : name)} aria-expanded={newMenu === name}><Icon name="plus" /><span>Variant</span></button>
                          {newMenu === name ? (
                            <div className="fu-newvar-menu" role="menu">
                              {vs.map((_, j) => <button key={j} role="menuitem" onClick={() => { setNewMenu(null); onEdit({ key: rm.key, cat: rm.cat, name, apt: at, index: null, from: j, roomLabel: rm.label }); }}><b>New variant from variant {j + 1}</b><span>a copy to change</span></button>)}
                              <button role="menuitem" onClick={() => { setNewMenu(null); onEdit({ key: rm.key, cat: rm.cat, name, apt: at, index: null, from: null, roomLabel: rm.label }); }}><b>Empty variant</b><span>draw it from scratch</span></button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  }))}
                  {(() => {
                    const have = new Set(steps.flat()), can = [...new Set(r.library.furniture.filter((e) => e.category === rm.cat && e.apartmentType === at && !have.has(e.furnitureName) && !isFallbackPiece(r, e.furnitureName)).map((e) => e.furnitureName))];
                    return (
                      <div className="fu-newvar">
                        <button className="st-btn st-btn--ghost st-btn--sm" disabled={!can.length} title={can.length ? "Add a piece of this room's library to its placing order, last" : "Every piece of this room's library is placed already"} onClick={() => setAddMenu(addMenu === rm.key ? null : rm.key)} aria-expanded={addMenu === rm.key}><Icon name="plus" /><span>Add a piece</span></button>
                        {addMenu === rm.key ? (
                          <div className="fu-newvar-menu" role="menu">
                            {can.map((nm) => <button key={nm} role="menuitem" onClick={() => { setAddMenu(null); edit((x) => { x.pipeline[rm.key] = [...x.pipeline[rm.key], [nm]]; }); if (weights[rm.key]) { const w = [...weights[rm.key].map((v) => v * n / (n + 1)), 1 / (n + 1)]; onWeights({ ...weights, [rm.key]: w }); } setPiece(nm); }}><b>{pieceName(nm)}</b><span>placed last</span></button>)}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()}
                  {JSON.stringify(r.pipeline[rm.key]) !== JSON.stringify(base.pipeline[rm.key]) ? <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => restore(rm.key)}><Icon name="reset" /><span>Bring back the removed pieces</span></button> : null}
                  {Math.abs(sw - 1) > 0.005 ? <span className="fu-muted fu-small">The weights add up to {Math.round(sw * 100)} %; each is taken as its share of that.</span> : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="fu-rules-foot">
        <div className="fu-rules-changed"><Icon name="info" /><span>{changes.length ? `Changed from the guideline: ${changes.join(", ")}` : "Changed from the guideline: none"}</span>
          {changes.length ? <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => { onRules(null); onWeights({}); }}><Icon name="reset" /><span>Reset</span></button> : null}</div>
        {pdf ? <a className="fu-howoge" href="/api/docs/howoge.pdf" target="_blank" rel="noopener"><Icon name="open" /><span>The rules follow the HOWOGE guideline (2016)</span></a> : null}
      </div>
    </div>
  );
}
