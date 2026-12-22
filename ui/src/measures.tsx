// Measures read at a glance: the bar, the waffle and the card. A measure is shown as an indicator, never as a slider (APP_RULES 9), on the oat to clay ramp, no green for
// good (APP_RULES 12).
import { RangeBar } from "./range";
import type { RangeSpec } from "./range";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MEASURE_RAMP } from "./plan";
import { texts, useTexts, withGerman } from "./lang";
import type { RoomGroup } from "./plan";

/** Ten blocks for a value 0..1 (null: not known, all empty): round(value * 10) blocks filled, each in its step of the
 *  measure ramp, the rest outlined. `label` before it, `text` (the value as read) after it. Read-only. */
export function MeasureBlocks({ value, label, text, blocks = 10, look = "solid" }: { value: number | null; label?: ReactNode; text?: ReactNode; blocks?: number; look?: "solid" | "blocks" }) {
  // look "solid" (the ten blocks made the app busier than needed): one track filled to
  // `value`, the ramp from oat to clay along the whole track so the filled part ends at the value's colour, no gaps;
  // "blocks": the ten segments, the ramp along them.
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  const n = Math.round(v * blocks);
  if (look === "solid") return (
    <span className="st-blocks" data-look="solid" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value ?? undefined}>
      {label ? <span className="st-blocks-label">{label}</span> : null}
      <span className="st-bar">{v > 0 ? <i style={{ width: `${v * 100}%`, backgroundImage: `linear-gradient(to right, ${MEASURE_RAMP.join(", ")})`, backgroundSize: `${100 / v}% 100%` }} /> : null}</span>
      {text ? <span className="st-blocks-text">{text}</span> : null}
    </span>
  );
  return (
    <span className="st-blocks" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value ?? undefined}>
      {label ? <span className="st-blocks-label">{label}</span> : null}
      <span className="st-blocks-row">
        {Array.from({ length: blocks }, (_, i) => <i key={i} style={i < n ? { background: MEASURE_RAMP[Math.round((i * (MEASURE_RAMP.length - 1)) / Math.max(1, blocks - 1))] } : undefined} data-on={i < n ? "" : undefined} />)}
      </span>
      {text ? <span className="st-blocks-text">{text}</span> : null}
    </span>
  );
}

/** A count shown as its steps (walk-through rooms, shafts; archive measures board 2026-12-13): `steps` segments in a row,
 *  best first, the one at `at` raised as a capsule in its ramp colour (the steps' place along the ramp); `null` none.
 *  Read-only, like every measure. */
export function MeasureSteps({ steps, at }: { steps: number; at: number | null }) {
  const n = Math.max(1, steps), i = at === null ? -1 : Math.max(0, Math.min(n - 1, at));
  return (
    <span className="st-steps" role="meter" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={at ?? undefined} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      {Array.from({ length: n }, (_, k) => <i key={k} data-at={k === i ? "" : undefined} style={k === i ? { background: MEASURE_RAMP[Math.round((k * (MEASURE_RAMP.length - 1)) / Math.max(1, n - 1))] } : undefined} />)}
    </span>
  );
}

/** A choice, not better or worse (open kitchen): the share of the type that chose the same, solid clay on the track. */
export function MeasureShare({ share }: { share: number | null }) {
  const v = share === null ? 0 : Math.max(0, Math.min(1, share));
  return <span className="st-bar st-bar-share" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={share ?? undefined}>{v > 0 ? <i style={{ width: `${v * 100}%` }} /> : null}</span>;
}

/** One measure of one item: its `label`, the `value` large with its `unit`, ten blocks for `share` 0..1 (how good, the
 *  app computes it), and `compare` under it ("better than 64 % of 3r"). */
const PERF_T = texts({ letGo: ["Click again to let go", "Erneut klicken, um loszulassen"] });

export function PerformanceCard({ label, value, unit, share, compare, look = "stack", bar = "solid", steps, step, selected, onClick, note, range, meter: own, limit, waiting = false, action }: { label: ReactNode; value: ReactNode; unit?: ReactNode; share: number | null; compare?: ReactNode; look?: "stack" | "row"; bar?: "solid" | "blocks" | "steps" | "share" | "range"; steps?: number; step?: number | null; selected?: boolean; onClick?: () => void; note?: ReactNode;
  /** with bar "range": what the picked card's bar opens into (RangeBar: the ramp, histogram, marker, range handles);
   *  not picked, the card keeps its plain bar */
  range?: RangeSpec;
  /** An app's own bar in place of ui's (the studio's MeasureStrip, 2026-12-15); the opened range still replaces it. */
  meter?: ReactNode;
  /** 0..1: an ink tick on the bar at a limit (a lower-is-better measure gives its share and the limit's share). */
  limit?: number | null;
  /** The value is being worked out: the value reads "…" and the bar is pale. */
  waiting?: boolean;
  /** One small action right after the name (the studio, 2026-12-16: an info button), outside the card's own button so
   *  the two never nest: a gap is kept after the name and the action is laid over it. */
  action?: ReactNode }) {
  const wrap = useRef<HTMLDivElement | null>(null), gap = useRef<HTMLElement | null>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!action || !wrap.current || !gap.current) return;
    const w = wrap.current.getBoundingClientRect(), g = gap.current.getBoundingClientRect();
    const next = { left: Math.round(g.left - w.left), top: Math.round(g.top - w.top + g.height / 2) };
    if (!at || at.left !== next.left || at.top !== next.top) setAt(next);
  });
  const named = action ? <>{label}<i className="st-perf-action-gap" ref={gap} aria-hidden="true" /></> : label;
  const open = bar === "range" && selected && range;
  // bar "steps" (a count: MeasureSteps with `steps` and `step`), "share" (a choice: MeasureShare of `share`), the
  // performance measures board 2026-12-13.
  const plain = own ?? (bar === "steps" ? <MeasureSteps steps={steps ?? 8} at={step ?? null} /> : bar === "share" ? <MeasureShare share={share} /> : <MeasureBlocks value={waiting ? null : share} look={bar === "range" ? "solid" : bar} />);
  const meter = open ? <RangeBar spec={range} /> : limit != null
    ? <span className="st-perf-meter">{plain}<i className="st-perf-limit" style={{ left: `${Math.max(0, Math.min(1, limit)) * 100}%` }} /></span>
    : plain;
  if (waiting) value = "…";
  // a value in words ("22 of 66 rooms with dark floor") in the lighter sans, not the bold mono of a figure (the studio, 2026-12-15)
  const words = !waiting && typeof value === "string" && /[a-z]{3,}.*\s.*[a-z]{3,}/i.test(value) && value.length > 14;
  // look "row" (archive round 2, 2026-12-12): the name and the value on one line (value in mono, right), the blocks, then
  // the comparison left and `note` right ("shown on the plans", in the highlight). `onClick` makes it a button that
  // picks the measure; `selected` marks the one shown on the plans (highlight border and wash).
  // an opened range card (its bar takes the pointer): the head, the name and the value line, stays the toggle, so a
  // second click lets the measure go (one panel behaviour, 2026-12-15)
  const tx = useTexts(PERF_T);
  const hit = (head: ReactNode) => open && onClick
    ? <button type="button" className="st-perf-hit" aria-pressed={!!selected} title={tx.letGo} onClick={onClick}>{head}</button>
    : head;
  const body = look === "row"
    ? <>{hit(<span className="st-perf-head"><span className="st-perf-name">{named}</span><span className="st-perf-num" data-words={words ? "" : undefined}>{value}{unit ? <> <span className="st-perf-unit">{unit}</span></> : null}</span></span>)}
        {meter}
        {compare || note ? <span className="st-perf-foot"><span className="st-perf-compare">{compare}</span>{note ? <span className="st-perf-note">{note}</span> : null}</span> : null}</>
    : <>{hit(<><span className="st-perf-label">{named}</span>
        <span className="st-perf-value">{value}{unit ? <small>{unit}</small> : null}</span></>)}
        {meter}
        {compare ? <span className="st-perf-compare">{compare}</span> : null}{note ? <span className="st-perf-note">{note}</span> : null}</>;
  // an opened range card is not a button as a whole (its bar takes the pointer); its head is (`hit`)
  const card = onClick && !open
    ? <button type="button" className="st-perf" data-look={look} data-selected={selected ? "" : undefined} data-waiting={waiting ? "" : undefined} aria-pressed={!!selected} onClick={onClick}>{body}</button>
    : <div className="st-perf" data-look={look} data-selected={selected ? "" : undefined} data-waiting={waiting ? "" : undefined} aria-busy={waiting || undefined}>{body}</div>;
  if (!action) return card;
  return <div className="st-perf-wrap" ref={wrap}>{card}<span className="st-perf-action" style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }}>{action}</span></div>;
}

/** An apartment's area as squares, one per m² (rounded), in its rooms' colours (the plan's, by group), room after room;
 *  `cols` squares a row, `cell` px a square. `legend` lists the rooms with their m² under it (never over the squares). */
export function AreaWaffle({ rooms, cols = 10, cell = 10, legend = true, names, fit = false, highlight, onHighlight }: { rooms: { group: RoomGroup; area: number; name?: string }[]; cols?: number; cell?: number; legend?: boolean; names?: Partial<Record<RoomGroup, string>>; fit?: boolean;
  /** the room group pointed at: the other squares and legend marks fade */
  highlight?: RoomGroup | null;
  /** pointing at a square or a legend entry gives its group, leaving gives null */
  onHighlight?: (g: RoomGroup | null) => void }) {
  const dim = (g: RoomGroup) => (highlight && highlight !== g ? "" : undefined);
  // `fit`: the squares span the width they are given (archive round 2: 16 columns across the panel), `cell` sets only the proportions.
  const sq: RoomGroup[] = rooms.flatMap((r) => Array.from({ length: Math.max(0, Math.round(r.area)) }, () => r.group));
  const gap = Math.max(1, Math.round(cell / 6)), rows = Math.ceil(sq.length / cols), w = cols * cell + (cols - 1) * gap, h = rows * cell + Math.max(0, rows - 1) * gap;
  return (
    <figure className="st-waffle" data-fit={fit ? "" : undefined} data-hl={highlight ? "" : undefined}
      onMouseOver={onHighlight ? (e) => { const t = e.target as Element, el = t.closest("[data-room]") ?? t.closest(".st-waffle-legend > span")?.querySelector("[data-room]"); onHighlight((el?.getAttribute("data-room") as RoomGroup | null) ?? null); } : undefined}
      onMouseLeave={onHighlight ? () => onHighlight(null) : undefined}>
      <svg width={fit ? "100%" : w} height={fit ? undefined : h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${sq.length} m²`}>
        {sq.map((g, i) => <rect key={i} className="st-plan-room" data-room={g} data-dim={dim(g)} x={(i % cols) * (cell + gap)} y={Math.floor(i / cols) * (cell + gap)} width={cell} height={cell} rx={Math.min(2, cell / 5)} />)}
      </svg>
      {legend ? (
        <figcaption className="st-waffle-legend">
          {rooms.map((r, i) => <span key={i}><svg width={9} height={9} aria-hidden="true"><rect className="st-plan-room" data-room={r.group} data-dim={dim(r.group)} width={9} height={9} rx={2} /></svg>{r.name ?? names?.[r.group] ?? r.group}<b>{Math.round(r.area)} m²</b></span>)}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** How a measure reads: every bar longer is better;
 *  a count shows its steps, a choice the share of its type. `plan` names what the plan draws when the measure is picked. */
export type MeasureKind = "bar" | "steps" | "share";
export type PerformanceMeasure = { id: string; label: string; unit: string; kind: MeasureKind; text: string; plan: string; axis: { label: string; unit: string } };

/** The eight performance measures, in the panel's order. Little hall is now Efficiency (the hall share turned round);
 *  Rooms with daylight is now Daylight (the studio's analysis on day rooms only). */
export const PERFORMANCE_MEASURES: readonly PerformanceMeasure[] = [
  { id: "furniture", label: "Furniture fits", unit: "", kind: "bar", text: "how well the furniture fits", plan: "the furniture's fit, room by room", axis: { label: "Furniture", unit: "score" } },
  { id: "efficiency", label: "Efficiency", unit: "% rooms", kind: "bar", text: "the share of the floor that is rooms, not hall", plan: "the hall hatched", axis: { label: "Efficiency", unit: "rooms, not hall" } },
  { id: "daylight", label: "Daylight", unit: "% daylit", kind: "bar", text: "of the living and sleeping floor", plan: "PlanDaylight: clay (bright) at the window to oat (dim) at 3.75 m, beyond hatched", axis: { label: "Daylight", unit: "daylit floor" } },
  { id: "windows", label: "Windows", unit: "per 10 m²", kind: "bar", text: "window length per 10 m² of floor", plan: "the windows", axis: { label: "Windows", unit: "per 10 m²" } },
  { id: "walkthrough", label: "Walk-through rooms", unit: "rooms", kind: "steps", text: "reached through another room", plan: "PlanAccessTree, and AccessGraph in the card", axis: { label: "Walk-through", unit: "rooms, fewer up" } },
  { id: "kitchen", label: "Open kitchen", unit: "", kind: "share", text: "open or a room of its own", plan: "the open side dashed in clay", axis: { label: "Kitchen", unit: "open or separate" } },
  { id: "wet", label: "Wet rooms on the facade", unit: "", kind: "bar", text: "bathrooms and WCs with a window", plan: "PlanRoomMark: oat with a window, clay hatched without", axis: { label: "Wet on facade", unit: "share" } },
  { id: "shafts", label: "Shafts", unit: "shafts", kind: "steps", text: "for its WCs, baths and kitchen on their own", plan: "PlanShafts: the shafts and the pipes to them", axis: { label: "Shafts", unit: "fewer up" } },
];

// their German (glossary); `plan` is a note for developers and stays English
{
  const de: Record<string, [label: string, unit: string, text: string, axis: string, axisUnit: string]> = {
    furniture: ["Möblierbarkeit", "", "wie gut die Möbel passen", "Möblierung", "Punktzahl"],
    efficiency: ["Flächeneffizienz", "% Räume", "der Anteil der Fläche in Räumen, nicht im Flur", "Flächeneffizienz", "Räume, nicht Flur"],
    daylight: ["Belichtung", "% belichtet", "der Wohn- und Schlafflächen", "Belichtung", "belichtete Fläche"],
    windows: ["Fenster", "je 10 m²", "Fensterlänge je 10 m² Fläche", "Fenster", "je 10 m²"],
    walkthrough: ["Durchgangszimmer", "Zimmer", "nur durch einen anderen Raum erreichbar", "Durchgangszimmer", "Zimmer, weniger oben"],
    kitchen: ["Offene Küche", "", "offen oder ein eigener Raum", "Küche", "offen oder eigener Raum"],
    wet: ["Nassräume an der Außenwand", "", "Bäder und WCs mit Fenster", "Nassräume außen", "Anteil"],
    shafts: ["Schächte", "Schächte", "für WCs, Bäder und Küche jeweils für sich", "Schächte", "weniger oben"],
  };
  for (const m of PERFORMANCE_MEASURES) {
    const d = de[m.id]; if (!d) continue;
    withGerman(m as PerformanceMeasure, { label: d[0], unit: d[1], text: d[2] });
    withGerman(m.axis, { label: d[3], unit: d[4] });
  }
}
