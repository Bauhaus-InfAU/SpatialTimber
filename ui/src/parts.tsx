import type { ReactNode } from "react";
import { Icon, type IconName } from "./brand";
import { num, texts, useTexts } from "./lang";

const T = texts({ target: [(p: string) => `target ${p} %`, (p: string) => `Ziel ${p} %`], apts: ["apts", "Whg."] });

// Small shared parts asked for by the panel review (2026-12-15): panel tabs, a read-only tag, the "changed" mark, an
// icon button, the per-type share bars and a split bar. Clay is kept for the one selected mark (rows.tsx), so none of
// these use it for their own state.

/** Panel tabs: switch the content of one panel, under the panel's title. The tab in use has ink text and an ink
 *  underline (not clay: clay is the selected mark). `count` is a quiet number after the label. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: {
  tabs: readonly { id: T; label: ReactNode; count?: ReactNode; disabled?: boolean }[]; value: T; onChange: (id: T) => void; label?: string;
}) {
  return (
    <div className="st-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" className={"st-tab" + (t.id === value ? " active" : "")} aria-selected={t.id === value}
          disabled={t.disabled} onClick={() => onChange(t.id)}>
          {t.label}{t.count != null ? <span className="st-tab-count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** A read-only word or number: status words ("One wall", "Corner"), criteria numbers, "changed". Mono on a hairline,
 *  never filled, never clickable (a filter is `.st-chip`). `tone` "changed" puts the changed dot before the text, "warn"
 *  colours text and line in --st-warn. */
export function Tag({ children, tone = "plain", title }: { children: ReactNode; tone?: "plain" | "changed" | "warn"; title?: string }) {
  return <span className="st-tag" data-tone={tone} title={title}>{tone === "changed" ? <ChangedDot /> : null}{children}</span>;
}

/** The "changed" mark: a small dot in --st-changed before a title, for what the agent or a new version changed. It is
 *  apart from the selected mark, so a row can be both. */
export function ChangedDot({ title = "changed" }: { title?: string }) {
  return <i className="st-changed-dot" role="img" aria-label={title} title={title} />;
}

/** A square ghost button with one icon (Duplicate, Delete, Pin...). `label` is its tooltip and its accessible name.
 *  `tone` "danger" turns the icon to --st-error on hover. `pressed` makes it a toggle (aria-pressed, ink ground). */
export function IconButton({ icon, label, onClick, tone, pressed, disabled, size = "sm" }: {
  icon: IconName; label: string; onClick?: () => void; tone?: "danger"; pressed?: boolean; disabled?: boolean; size?: "sm" | "md";
}) {
  return (
    <button type="button" className="st-icon-btn" data-size={size} data-tone={tone} aria-label={label} title={label}
      aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export type ShareRow = { id: string; label: ReactNode; share: number; target?: number; count?: number; colour: string };

/** One bar per type: the reached share (0..100) in the type's colour, an ink tick at the target share, then the share
 *  and the count. `onHot` reports the row under the pointer (null when it leaves), for the plan to show that type. */
export function ShareBars({ rows, unit: unit0, onHot }: { rows: readonly ShareRow[]; unit?: string; onHot?: (id: string | null) => void }) {
  const t = useTexts(T), unit = unit0 ?? t.apts;
  return (
    <div className="st-sharebars">
      {rows.map((r) => (
        <div key={r.id} className="st-sharebar" data-id={r.id}
          onMouseEnter={onHot ? () => onHot(r.id) : undefined} onMouseLeave={onHot ? () => onHot(null) : undefined}>
          <span className="st-sharebar-label">{r.label}</span>
          <span className="st-sharebar-track" title={r.target != null ? t.target(num(r.target)) : undefined}>
            <i style={{ width: `${clamp(r.share)}%`, background: r.colour }} />
            {r.target != null ? <b style={{ left: `${clamp(r.target)}%` }} /> : null}
          </span>
          <span className="st-sharebar-value">{num(r.share)} %{r.count != null ? <> · <b>{r.count}</b> {unit}</> : null}</span>
        </div>
      ))}
    </div>
  );
}

/** One bar split into parts by count (fits, maybe, none), with a key under it unless `keys` is false. */
export function SplitBar({ parts, keys = true, label }: { parts: readonly { id: string; label: ReactNode; value: number; colour: string }[]; keys?: boolean; label?: string }) {
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
  return (
    <div className="st-splitbar">
      <span className="st-splitbar-track" role="img" aria-label={label}>
        {parts.map((p) => <i key={p.id} style={{ width: `${(Math.max(0, p.value) / total) * 100}%`, background: p.colour }} />)}
      </span>
      {keys ? <span className="st-splitbar-keys">{parts.map((p) => <span key={p.id}><i style={{ background: p.colour }} />{p.value} {p.label}</span>)}</span> : null}
    </div>
  );
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));
