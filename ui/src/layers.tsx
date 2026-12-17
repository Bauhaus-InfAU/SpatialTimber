// The building's layer sections (lifted from the studio's Building tab, apps/studio/web/src/ui/BuildingTab.tsx, its look
// kept): one section per layer (outline, cores, supports ...) with its set mark, a "?" for its help, a tag on the right
// ("editing on the plan"), then its parameters one per row: the name on the left, a value, a − value + stepper or a
// segmented pick on the right, and at the foot a "Place again" line. The section is a selectable card: a click in it
// (not on a control) selects it, a click on the title of the selected one lets go. What the parameters mean and what
// placing does stays the app's.
import { useState } from "react";
import type { ReactNode } from "react";
import { Chevron } from "./rows";
import { Icon } from "./brand";
import { texts, useTexts } from "./lang";

const T = texts({
  less: [(l: string) => `${l}: less`, (l: string) => `${l}: weniger`], more: [(l: string) => `${l}: more`, (l: string) => `${l}: mehr`],
  place: ["Place again", "Neu platzieren"], clear: ["Clear", "Leeren"], editing: ["editing on the plan", "Bearbeitung im Plan"], placed: ["placed when you pick", "platziert bei der Wahl"],
  layer: [(n: string) => `The ${n.toLowerCase()} layer`, (n: string) => `Ebene ${n}`],
  placedTip: ["Placed when the building is picked", "Platziert, sobald das Gebäude gewählt ist"],
  stop: [(n: string) => `Stop editing the ${n.toLowerCase()} on the plan (Esc)`, (n: string) => `Bearbeitung von ${n} im Plan beenden (Esc)`],
  edit: [(n: string) => `Edit the ${n.toLowerCase()} on the plan`, (n: string) => `${n} im Plan bearbeiten`],
  how: [(n: string) => `How the ${n.toLowerCase()} is edited`, (n: string) => `So wird ${n} bearbeitet`],
});

/** A − value + stepper. `step` with `min` and `max`, or `onMinus` and `onPlus` for steps the app counts itself. */
export function LayerStepper({ label, value, shown, onChange, step = 1, min = -Infinity, max = Infinity, onMinus, onPlus, disabled = false }: {
  label: string; value?: number; shown?: ReactNode; onChange?: (v: number) => void; step?: number; min?: number; max?: number;
  onMinus?: () => void; onPlus?: () => void; disabled?: boolean;
}) {
  const v = value ?? 0, t = useTexts(T);
  const to = (x: number) => onChange?.(Math.max(min, Math.min(max, Math.round(x * 1000) / 1000)));
  const canMinus = !disabled && (onMinus ? true : v - step >= min - 1e-9);
  const canPlus = !disabled && (onPlus ? true : v + step <= max + 1e-9);
  return (
    <span className="st-ly-stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => (onMinus ? onMinus() : to(v - step))} disabled={!canMinus} aria-label={t.less(label)}>−</button>
      <span className="v">{shown ?? value}</span>
      <button type="button" onClick={() => (onPlus ? onPlus() : to(v + step))} disabled={!canPlus} aria-label={t.more(label)}>+</button>
    </span>
  );
}

/** A small segmented pick (core type 1 | 2, facing ...). */
export function LayerChoice<K extends string>({ label, options, value, onPick, disabled = false }: {
  label: string; options: { id: K; label: string; title?: string }[]; value: K; onPick: (id: K) => void; disabled?: boolean;
}) {
  return (
    <span className="st-ly-choice" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" data-on={o.id === value ? "" : undefined} aria-pressed={o.id === value} disabled={disabled} title={o.title} onClick={() => o.id !== value && onPick(o.id)}>{o.label}</button>
      ))}
    </span>
  );
}

/** One parameter: its name on the left, its control or value on the right. A plain string or number shows as a value. */
export function LayerRow({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="st-ly-row" title={title}>
      <span className="st-ly-label">{label}</span>
      {typeof children === "string" || typeof children === "number" ? <span className="st-ly-val">{children}</span> : children}
    </div>
  );
}

/** A note under the rows (a size that differs from the type, "2 of 3 placed"). `strong` for a change that matters. */
export function LayerNote({ children, strong = false }: { children: ReactNode; strong?: boolean }) {
  return <p className="st-ly-note" data-strong={strong ? "" : undefined}>{children}</p>;
}

/** One layer as a section. `set` shows the mark (placed), `selected` the clay edge and `tag`, `off` greys the rows
 *  (nothing to place on yet). `help` adds the "?". `onPlace` adds the foot line: `hand` on its left (what was moved by
 *  hand), the button `placeLabel` on its right, with `onClear` a second, quiet button. */
export function LayerSection({ name, set = false, selected = false, off = false, tag, help, onSelect, onPlace, placeLabel: placeLabel0, onClear, clearLabel: clearLabel0, hand, disabled = false, children }: {
  name: string; set?: boolean; selected?: boolean; off?: boolean; tag?: ReactNode; help?: ReactNode;
  /** Select (true) or let go (false); leave out for a section that is not selectable. */
  onSelect?: (on: boolean) => void;
  onPlace?: () => void; placeLabel?: string; onClear?: () => void; clearLabel?: string; hand?: ReactNode;
  disabled?: boolean; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const tx = useTexts(T), placeLabel = placeLabel0 ?? tx.place, clearLabel = clearLabel0 ?? tx.clear;
  const shownTag = tag ?? (selected ? tx.editing : off ? tx.placed : "");
  return (
    <section className="st-ly-sec" data-set={set ? "" : undefined} data-selected={selected ? "" : undefined} data-off={off ? "" : undefined} data-selectable={onSelect && !off ? "" : undefined} aria-label={tx.layer(name)}
      onClick={(e) => {
        if (!onSelect || off || selected) return;
        if ((e.target as HTMLElement).closest("button, input, select, textarea, a, label, [role=group]")) return;
        onSelect(true);
      }}>
      <div className="st-ly-head">
        <button type="button" className="st-ly-title" aria-pressed={onSelect ? selected : undefined} aria-expanded={selected} disabled={off || !onSelect}
          onClick={(e) => { e.stopPropagation(); onSelect?.(!selected); }}
          title={off ? tx.placedTip : onSelect ? (selected ? tx.stop(name) : tx.edit(name)) : undefined}>
          {/* one panel behaviour (2026-12-15): a fold row, the chevron open while the plan edits the layer; whether it is
              set shows in the summary at the right */}
          <Chevron />
          <b>{name}</b>
        </button>
        {help ? <button type="button" className="st-ly-q" data-on={open ? "" : undefined} aria-expanded={open} aria-label={tx.how(name)} onClick={(e) => { e.stopPropagation(); setOpen((x) => !x); }}>?</button> : null}
        <span className="st-ly-tag">{shownTag}</span>
      </div>
      {open && help ? <p className="st-ly-help">{help}</p> : null}
      <div className="st-ly-body">
        {children}
        {onPlace ? (
          <div className="st-ly-row">
            <span className="st-ly-hand">{hand}</span>
            <span className="st-ly-acts">
              {onClear ? <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={disabled || off} onClick={(e) => { e.stopPropagation(); onClear(); }}><Icon name="x" />{clearLabel}</button> : null}
              <button type="button" className="st-btn st-btn--sm st-btn--secondary" disabled={disabled || off} onClick={(e) => { e.stopPropagation(); onPlace(); }}><Icon name="refresh" />{placeLabel}</button>
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
}
