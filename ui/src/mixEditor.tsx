// The target mix editor (lifted from the studio's Mix tab, apps/studio/web/src/ui/MixTab.tsx, its behaviour kept; the
// look by the guideline, each type in its type colour): three steppers on top
// (storeys, apartments per core, corridor), the capacity line, a share bar whose borders are dragged (the unlocked
// shares follow so the sum stays, locked ones stay), one row per type with its range and target on one shared m2 axis
// (drag the ends and the target; dots for apartments drawn), a click on a row opens its exact numbers. Every drag goes
// through a frame queue: the app's change, and its mix, at most once per frame. The rules are in mixLogic.ts; the
// shares' balancing is the apartment mix engine's and comes in as props (`balance`, `rebalance`).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as RKeyboardEvent, PointerEvent as RPointerEvent, ReactNode } from "react";
import { Icon } from "./brand";
import { FoldRow } from "./rows";
import { TYPE_COLOUR, aptType } from "./plan";
import { getLang, num, texts, textsIn, useLang } from "./lang";

const T = texts({
  less: [(n: string) => `less: ${n}`, (n: string) => `weniger: ${n}`], more: [(n: string) => `more: ${n}`, (n: string) => `mehr: ${n}`],
  capEmpty: ["Draw the outline: the capacity follows from its roof.", "Umriss zeichnen: die Kapazität folgt aus seiner Dachfläche."],
  drawn: ["the apartments drawn", "die gezeichneten Wohnungen"], mix: ["Mix", "Mix"],
  storeys: ["Storeys", "Geschosse"], perCore: ["Apartments per core", "Wohnungen je Kern"], corridor: ["Corridor", "Flur"],
  roof: ["Roof", "Dach"], storey: [(n: number) => (n === 1 ? "storey" : "storeys"), (n: number) => (n === 1 ? "Geschoss" : "Geschosse")],
  gross: ["gross", "brutto"], about: ["about", "etwa"], forApts: ["for apartments", "für Wohnungen"],
  apts: [(n: number) => (n === 1 ? "apartment" : "apartments"), (n: number) => (n === 1 ? "Wohnung" : "Wohnungen")],
  bar: ["The shares of the types: drag a border", "Die Anteile der Typen: eine Grenze ziehen"], locked: ["locked", "fixiert"], lock: ["lock", "fixieren"],
  notGiven: [(p: string) => `${p} % not given to a type`, (p: string) => `${p} % keinem Typ zugeteilt`],
  border: [(a: string, b: string) => `border between ${a} and ${b}`, (a: string, b: string) => `Grenze zwischen ${a} und ${b}`],
  perFloor: ["Different mix per floor", "Anderer Mix je Geschoss"],
  sum: [(p: string) => `the shares add up to ${p} %: drag a border to settle them at 100 %`, (p: string) => `die Anteile ergeben ${p} %: eine Grenze ziehen, um sie auf 100 % zu bringen`],
  rowTip: [(n: string, a: string, b: string, t: string) => `${n}: ${a} to ${b} m², target ${t} m²; click for its numbers`, (n: string, a: string, b: string, t: string) => `${n}: ${a} bis ${b} m², Ziel ${t} m²; klicken für die Zahlen`],
  drawnAt: [(a: string) => `drawn: ${a} m²`, (a: string) => `gezeichnet: ${a} m²`],
  smallest: ["the smallest area", "die kleinste Fläche"], largest: ["the largest area", "die größte Fläche"], target: ["the target area", "die Zielfläche"],
  of: [(w: string, n: string) => `${w} of ${n}`, (w: string, n: string) => `${w} von ${n}`],
  dragTip: [(w: string, a: string) => `${w}: ${a} m² (drag, or the arrow keys)`, (w: string, a: string) => `${w}: ${a} m² (ziehen, oder die Pfeiltasten)`],
  share: ["share", "Anteil"], shareOf: [(n: string) => `share of ${n}`, (n: string) => `Anteil von ${n}`],
  lockedTip: ["Locked: a dragged border does not change it", "Fixiert: eine gezogene Grenze ändert ihn nicht"], lockTip: ["Lock this share", "Diesen Anteil fixieren"],
  targetW: ["target", "Ziel"], targetOf: [(n: string) => `target area of ${n}`, (n: string) => `Zielfläche von ${n}`],
  to: ["to", "bis"], smallestOf: [(n: string) => `smallest area of ${n}`, (n: string) => `kleinste Fläche von ${n}`], largestOf: [(n: string) => `largest area of ${n}`, (n: string) => `größte Fläche von ${n}`],
  removeType: ["Remove this type", "Diesen Typ entfernen"], remove: ["remove", "entfernen"], addType: ["Add type", "Typ hinzufügen"], reset: ["Reset", "Zurücksetzen"],
});
import { axisOf, borderPlaces, dragBorder, frameQueue, grouped, pickBorder, rangeTo } from "./mixLogic";
import type { AreaEnd, Axis, Capacity, MixType } from "./mixLogic";

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? num(v, d) : "–");
const metres = (v: number) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? num(v, 2) : num(v, 3));
const big = (v: number) => (getLang() === "de" ? num(Math.round(v)) : grouped(v));

/** The building's programme the steppers set. */
export type MixProgram = { floors: number; apartmentsPerCore: number; corridorWidth: number };

function Num({ value, onChange, step = 1, min, max, label, width = 52 }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; label: string; width?: number }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input className="st-input st-mx-num" style={{ width }} type="number" aria-label={label} step={step} min={min} max={max} value={text ?? String(value)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if (text !== null) { const v = Number(text); if (text.trim() !== "" && Number.isFinite(v)) onChange(v); setText(null); } }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

/** A value with − and +, its name on the left (one per line, the studio's Mix tab). */
/** The share bar's labels fitted to their segments after every render and when the bar's width changes: the type and
 *  the share ("3 Zi. 10"), else the share alone, else nothing (data-fit full, num, none); the full text is the segment's
 *  tooltip. Measured, so it holds in every language. Returns the bar's ref. */
function useBarFit() {
  const ref = useRef<HTMLDivElement | null>(null);
  const seen = useRef<{ el: HTMLDivElement; ro: ResizeObserver } | null>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (bar) fitBar(bar);
    if (seen.current?.el !== bar) {
      seen.current?.ro.disconnect();
      seen.current = null;
      if (bar && typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => fitBar(bar));
        ro.observe(bar);
        seen.current = { el: bar, ro };
      }
    }
  });
  useEffect(() => () => seen.current?.ro.disconnect(), []);
  return ref;
}
function fitBar(bar: HTMLElement) {
  for (const seg of Array.from(bar.querySelectorAll<HTMLElement>(".st-mx-seg"))) {
    const label = seg.querySelector<HTMLElement>(":scope > i");
    if (!label) continue;
    const room = seg.clientWidth - 6;
    seg.dataset.fit = "full";
    if (label.offsetWidth <= room) continue;
    seg.dataset.fit = "num";
    if (label.offsetWidth > room) seg.dataset.fit = "none";
  }
}

export function MixStepper({ name, value, shown, set, step = 1, min, max }: { name: string; value: number; shown?: string; set: (v: number) => void; step?: number; min: number; max: number }) {
  const t = textsIn(T, useLang());
  const to = (v: number) => set(Math.max(min, Math.min(max, Math.round(v * 1000) / 1000)));
  return (
    <div className="st-mx-stp" role="group" aria-label={name}>
      <small>{name}</small>
      <div className="st-mx-stp-row">
        <button type="button" aria-label={t.less(name)} onClick={() => to(value - step)} disabled={value - step < min - 1e-9}>−</button>
        <b>{shown ?? value}</b>
        <button type="button" aria-label={t.more(name)} onClick={() => to(value + step)} disabled={value + step > max + 1e-9}>+</button>
      </div>
    </div>
  );
}

type Drag<T> =
  | { kind: "border"; start: T[]; x0: number; k: number | null; rect: DOMRect; tol: number; id: number }
  | { kind: "area"; type: T; end: AreaEnd; axis: Axis; rect: DOMRect; id: number };

/** The type's colour: the apartment type colours by name (1r to 5r), else the type's own. */
export const mixColour = (t: Pick<MixType, "name" | "color">): string => (TYPE_COLOUR as Record<string, string>)[t.name] ?? t.color ?? "var(--st-gray-2)";

export function MixEditor<T extends MixType>({ types, onTypes, onType, onShare, balance = (ts) => ts, rebalance, program, onProgram, limits, capacity, capacityEmpty: capacityEmpty0, counts, drawn, drawnWords: drawnWords0, diversify, onDiversify, warnings, colour = mixColour, disabled = false, note, onAddType, onRemoveType, onReset, mixRow = false, mixOpen, onMixOpen, mixTitle: mixTitle0 }: {
  /** One panel behaviour (2026-12-15): the mix (the share bar, the type rows and their foot) as a fold row titled
   *  `mixTitle`, its summary the shares ("30 · 30 · 10 · 20 · 10 %"); `mixOpen`/`onMixOpen` keep it controlled, else it
   *  starts open. Opening it puts nothing on the canvas, so it never carries the clay mark. */
  mixRow?: boolean; mixOpen?: boolean; onMixOpen?: (open: boolean) => void; mixTitle?: string;
  types: T[];
  /** The types changed (a dragged border, a lock, an area). Unchanged types keep their object: skip the update when every one is the same. */
  onTypes: (types: T[]) => void;
  /** One type changed (default: through onTypes). */
  onType?: (id: string, patch: Partial<MixType>) => void;
  /** A share typed in the numbers row (the studio's rule: a locked share exactly, 0 to 100 at 0.1; an unlocked one through `rebalance`). */
  onShare?: (id: string, share: number) => void;
  /** The engine's balanceShares: the start of a border drag when the shares do not add up to 100. */
  balance?: (types: T[]) => T[];
  /** The engine's rebalanceShares, for a typed unlocked share. */
  rebalance?: (types: T[], id: string, share: number) => T[];
  program?: MixProgram; onProgram?: (patch: Partial<MixProgram>) => void;
  /** The steppers' ranges: floors [1, 40], per core [1, 12], corridor [0.5, 4] by 0.125 m. */
  limits?: { floors?: [number, number]; perCore?: [number, number]; corridor?: [number, number, number] };
  /** The capacity line's numbers (capacityOf), or null with no outline yet (`capacityEmpty`). */
  capacity?: Capacity | null; capacityEmpty?: string;
  /** Per type id the apartments the mix gives and their size. */
  counts?: Record<string, { count: number; size: number }>;
  /** Per type name the areas of apartments drawn, as dots on its row. */
  drawn?: Readonly<Record<string, readonly number[]>> | null; drawnWords?: string;
  diversify?: boolean; onDiversify?: (on: boolean) => void;
  warnings?: string[];
  colour?: (t: T) => string;
  /** Nothing can be changed (an engine runs, a version is shown). */
  disabled?: boolean; note?: ReactNode;
  onAddType?: () => void; onRemoveType?: (id: string) => void; onReset?: () => void;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const lang = useLang(), tx = textsIn(T, lang), nm = (t: { name: string }) => aptType(t.name, lang);
  const capacityEmpty = capacityEmpty0 ?? tx.capEmpty, drawnWords = drawnWords0 ?? tx.drawn, mixTitle = mixTitle0 ?? tx.mix;
  const [frozen, setFrozen] = useState<Axis | null>(null);
  const axis = useMemo(() => frozen ?? axisOf(types), [frozen, types]);
  const drag = useRef<Drag<T> | null>(null);
  const q = useMemo(() => frameQueue((cb) => requestAnimationFrame(cb), (id) => cancelAnimationFrame(id as number)), []);
  useEffect(() => () => q.drop(), [q]);
  const barRef = useBarFit();
  const setType = (id: string, patch: Partial<MixType>) => (onType ? onType(id, patch) : onTypes(types.map((t) => (t.id === id ? { ...t, ...patch } : t))));
  const setShare = (id: string, v: number) => {
    if (onShare) return onShare(id, v);
    const t = types.find((x) => x.id === id); if (!t) return;
    if (t.locked || !rebalance) setType(id, { share: Math.round(Math.max(0, Math.min(100, v)) * 10) / 10 });
    else onTypes(rebalance(types, id, v));
  };
  const shareSum = types.reduce((a, t) => a + t.share, 0);
  const sumOk = Math.abs(shareSum - 100) < 0.05;
  const places = borderPlaces(types);
  const L = { floors: limits?.floors ?? [1, 40], perCore: limits?.perCore ?? [1, 12], corridor: limits?.corridor ?? [0.5, 4, 0.125] };

  // the share bar
  const pct = (e: { clientX: number }, r: DOMRect) => ((e.clientX - r.left) / Math.max(1, r.width)) * 100;
  const onBarDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect(), x = pct(e, rect), tol = (9 / Math.max(1, rect.width)) * 100;
    if (pickBorder(places, x, tol, 0) === null) {   // a press on a segment, away from a border: that type's numbers
      let at = 0;
      const hit = types.find((t) => (at += Math.max(0, t.share)) >= x);
      if (hit) setSel((o) => (o === hit.id ? null : hit.id));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: "border", start: sumOk ? types : balance(types), x0: x, k: null, rect, tol, id: e.pointerId };
  };
  const onBarMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.kind !== "border" || d.id !== e.pointerId) return;
    const x = pct(e, d.rect);
    if (d.k === null) {   // borders on one place: the first move's direction picks
      const dir = Math.sign(x - d.x0); if (!dir) return;
      d.k = pickBorder(borderPlaces(d.start), d.x0, d.tol, dir); if (d.k === null) return;
    }
    const start = d.start, k = d.k;
    q.push(() => onTypes(dragBorder(start, k, x)));   // always from the shares at the start of the drag
  };
  const endDrag = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return;
    q.flush(); drag.current = null; setFrozen(null);
  };
  const borderKey = (k: number) => (e: RKeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return;
    const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (!by) return;
    e.preventDefault();
    const base = sumOk ? types : balance(types);
    onTypes(dragBorder(base, k, borderPlaces(base)[k] + by * (e.shiftKey ? 5 : 1)));
  };

  // a row's ends and target
  const onAreaDown = (t: T, end: AreaEnd) => (e: RPointerEvent<HTMLSpanElement>) => {
    e.stopPropagation();
    if (disabled || e.button !== 0) return;
    const track = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind: "area", type: t, end, axis, rect: track, id: e.pointerId };
    setFrozen(axis);   // the axis stays still while an end moves
  };
  const onAreaMove = (e: RPointerEvent<HTMLSpanElement>) => {
    const d = drag.current; if (!d || d.kind !== "area" || d.id !== e.pointerId) return;
    const patch = rangeTo(d.type, d.end, d.axis.of((e.clientX - d.rect.left) / Math.max(1, d.rect.width))), id = d.type.id;
    q.push(() => setType(id, patch));
  };
  const areaKey = (t: T, end: AreaEnd) => (e: RKeyboardEvent<HTMLSpanElement>) => {
    if (disabled) return;
    const by = e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : 0; if (!by) return;
    e.preventDefault();
    setType(t.id, rangeTo(t, end, t[end] + by * (e.shiftKey ? 5 : 1)));
  };
  const handle = (t: T, end: AreaEnd, words: string) => (
    <span className={`st-mx-h st-mx-h-${end === "targetArea" ? "t" : end === "minArea" ? "lo" : "hi"}`} style={{ left: `${axis.at(t[end]) * 100}%` }} role="slider" tabIndex={disabled ? -1 : 0}
      aria-label={tx.of(words, nm(t))} aria-valuenow={t[end]} aria-valuetext={`${fmt(t[end], t[end] % 1 ? 1 : 0)} m²`} title={tx.dragTip(words, fmt(t[end], t[end] % 1 ? 1 : 0))}
      onPointerDown={onAreaDown(t, end)} onPointerMove={onAreaMove} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={areaKey(t, end)} onClick={(e) => e.stopPropagation()} />
  );

  const selected = types.find((t) => t.id === sel) ?? null;
  const shareWords = types.map((t) => fmt(t.share, t.share % 1 ? 1 : 0)).join(" · ") + " %";
  return (
    <div className="st-mx" data-disabled={disabled ? "" : undefined}>
      {note ? <div className="st-mx-note" role="note">{note}</div> : null}
      <fieldset className="st-mx-body" disabled={disabled}>
        {program && onProgram ? <div className="st-mx-prog">
          <MixStepper name={tx.storeys} value={program.floors} set={(v) => onProgram({ floors: v })} min={L.floors[0]} max={L.floors[1]} />
          <MixStepper name={tx.perCore} value={program.apartmentsPerCore} set={(v) => onProgram({ apartmentsPerCore: v })} min={L.perCore[0]} max={L.perCore[1]} />
          <MixStepper name={tx.corridor} value={program.corridorWidth} shown={`${metres(program.corridorWidth)} m`} set={(v) => onProgram({ corridorWidth: v })} step={L.corridor[2]} min={L.corridor[0]} max={L.corridor[1]} />
        </div> : null}
        {capacity !== undefined ? <p className="st-mx-cap">{capacity ? <>
          {tx.roof} <b>{big(capacity.roof)} m²</b> × {capacity.floors} {tx.storey(capacity.floors)} = <b>{big(capacity.gross)} m²</b> {tx.gross} · {tx.about} <b>{big(capacity.net)} m²</b> {tx.forApts} · <b>{capacity.units}</b> {tx.apts(capacity.units)}
        </> : capacityEmpty}</p> : null}

        {mixRow ? <FoldRow title={mixTitle} summary={shareWords} summaryOpen={shareWords} open={mixOpen} defaultOpen onOpen={onMixOpen}>{mixBody()}</FoldRow> : mixBody()}
        {warnings?.length ? <div className="st-alert st-alert--warning st-mx-warn">{warnings.join(" ")}</div> : null}
      </fieldset>
    </div>
  );

  function mixBody() {
    return <>
        <div ref={barRef} className="st-mx-bar" role="group" aria-label={tx.bar} onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
          {types.map((t) => (
            <span key={t.id} className="st-mx-seg" data-locked={t.locked ? "" : undefined} data-on={t.id === sel ? "" : undefined} style={{ flex: `${Math.max(0, t.share)} 1 0px`, background: colour(t) }} title={`${nm(t)} ${fmt(t.share, t.share % 1 ? 1 : 0)} %${t.locked ? ", " + tx.locked : ""}`}>
              {t.share > 0 ? <i>{t.locked ? <Icon name="lock" /> : null}<span className="st-mx-seg-nm">{nm(t)}</span>{fmt(t.share, t.share % 1 ? 1 : 0)}</i> : null}
            </span>
          ))}
          {shareSum < 99.95 ? <span className="st-mx-seg" data-gap="" style={{ flex: `${100 - shareSum} 1 0px` }} title={tx.notGiven(fmt(100 - shareSum))} /> : null}
          {places.map((p, k) => (
            <span key={k} className="st-mx-border" style={{ left: `${(p / Math.max(100, shareSum)) * 100}%` }} role="separator" aria-orientation="vertical"
              aria-label={tx.border(nm(types[k]), nm(types[k + 1]))} aria-valuenow={p} tabIndex={disabled ? -1 : 0} onKeyDown={borderKey(k)} />
          ))}
        </div>
        {onDiversify || !sumOk ? <div className="st-mx-under">
          {onDiversify ? <label className="st-toggle st-mx-div"><span>{tx.perFloor}</span><input type="checkbox" checked={!!diversify} onChange={(e) => onDiversify(e.target.checked)} /><span className="track" /></label> : <span />}
          {!sumOk ? <span className="st-mx-sum">{tx.sum(fmt(shareSum))}</span> : null}
        </div> : null}

        <div className="st-mx-rows">
          {types.map((t) => {
            const res = counts?.[t.id], dots = drawn?.[t.name] ?? [], on = t.id === sel;
            return (
              <div key={t.id} className="st-mx-type" data-on={on ? "" : undefined}>
                <div className="st-mx-row" onClick={() => setSel(on ? null : t.id)} title={tx.rowTip(nm(t), fmt(t.minArea, t.minArea % 1 ? 1 : 0), fmt(t.maxArea, t.maxArea % 1 ? 1 : 0), fmt(t.targetArea, t.targetArea % 1 ? 1 : 0))}>
                  <span className="st-mx-nm"><i className="st-mx-sw" style={{ background: colour(t) }} />{nm(t)}{t.locked ? <Icon name="lock" /> : null}</span>
                  <span className="st-mx-track" style={{ backgroundImage: `repeating-linear-gradient(90deg, var(--st-line-soft) 0 1px, transparent 1px ${100 / Math.max(1, axis.ticks.length - 1)}%)` }}>
                    <span className="st-mx-rng" style={{ left: `${axis.at(t.minArea) * 100}%`, width: `${Math.max(0, axis.at(t.maxArea) - axis.at(t.minArea)) * 100}%`, background: colour(t) }} />
                    {dots.map((a, i) => <span key={i} className="st-mx-dot" style={{ left: `${axis.at(a) * 100}%` }} title={tx.drawnAt(fmt(a))} />)}
                    {handle(t, "minArea", tx.smallest)}
                    {handle(t, "maxArea", tx.largest)}
                    {handle(t, "targetArea", tx.target)}
                  </span>
                  <span className="st-mx-cnt">{res && res.count > 0 ? `${res.count} × ${fmt(res.size)}` : counts ? "0" : ""}</span>
                </div>
                {on && selected ? (
                  <div className="st-mx-edit" onClick={(e) => e.stopPropagation()}>
                    <span>{tx.share} <Num value={selected.share} step={1} min={0} max={100} width={48} onChange={(v) => setShare(selected.id, v)} label={tx.shareOf(nm(selected))} /> %</span>
                    <button type="button" className="st-mx-lock" data-on={selected.locked ? "" : undefined} onClick={() => setType(selected.id, { locked: !selected.locked })} title={selected.locked ? tx.lockedTip : tx.lockTip}>
                      <Icon name={selected.locked ? "lock" : "unlock"} />{selected.locked ? tx.locked : tx.lock}
                    </button>
                    <span>{tx.targetW} <Num value={selected.targetArea} width={50} min={selected.minArea} max={selected.maxArea} onChange={(v) => setType(selected.id, rangeTo(selected, "targetArea", v))} label={tx.targetOf(nm(selected))} /> m²</span>
                    <span><Num value={selected.minArea} min={1} width={48} onChange={(v) => setType(selected.id, rangeTo(selected, "minArea", v))} label={tx.smallestOf(nm(selected))} /> {tx.to} <Num value={selected.maxArea} min={1} width={48} onChange={(v) => setType(selected.id, rangeTo(selected, "maxArea", v))} label={tx.largestOf(nm(selected))} /> m²</span>
                    {onRemoveType ? <button type="button" className="st-mx-rm" onClick={() => { onRemoveType(selected.id); setSel(null); }} disabled={types.length <= 1} title={tx.removeType}><Icon name="x" /> {tx.remove}</button> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          <div className="st-mx-row st-mx-ticks" aria-hidden="true">
            <span />
            <span className="st-mx-tickrow">{axis.ticks.map((v, i) => <i key={v} style={{ left: `${(i / Math.max(1, axis.ticks.length - 1)) * 100}%` }}>{v}</i>)}</span>
            <span className="st-mx-unit">m²</span>
          </div>
        </div>
        {onAddType || onReset || drawn ? <div className="st-mx-foot">
          <span style={{ display: "inline-flex", gap: 8 }}>
            {onAddType ? <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onAddType}>{tx.addType}</button> : null}
            {onReset ? <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={onReset}>{tx.reset}</button> : null}
          </span>
          {drawn ? <span className="st-mx-legend"><i className="st-mx-dot" /> {drawnWords}</span> : null}
        </div> : null}
    </>;
  }
}
