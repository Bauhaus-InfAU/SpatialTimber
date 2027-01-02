// The ranked list of generated options (lifted from the studio's options list, apps/studio/web/src/ui/OptionsPanel.tsx
// `Generated`, and its rankCells and rampStep, its look kept): one row per option, each value a chip on the measure ramp
// from pale (the best of this list) to clay (the weakest), a value not known as a dashed chip, sortable by a column
// head or a "Sort by" row, the selected row marked, the row in use tagged. The values and their order of merit are the
// app's; the table only places each in its column.
import type { ReactNode } from "react";
import { num, texts, useTexts } from "./lang";

const T = texts({
  empty: ["Nothing generated yet.", "Noch nichts generiert."], inUse: ["in use", "verwendet"], sortBy: ["Sort by", "Sortieren nach"],
  sortTip: [(c: string) => `Sort by ${c}`, (c: string) => `Nach ${c} sortieren`],
  more: [(n: number) => `${n} more below`, (n: number) => `${n} weitere darunter`],
});

/** Each value's place from the best of the list (0) to the worst (1); null where not known. */
export function rankCells(values: readonly (number | null | undefined)[], higherBetter = true): (number | null)[] {
  const xs = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!xs.length) return values.map(() => null);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return values.map((v) => (typeof v !== "number" || !Number.isFinite(v) ? null : hi > lo ? (higherBetter ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo)) : 0));
}

/** The step of the ten-step ramp (0 pale, 9 clay) for a place 0 to 1 from the good end. */
export const rampStep = (t: number | null): number | null => (t === null ? null : Math.max(0, Math.min(9, Math.floor(t * 10))));

export type RankColumn = {
  key: string; label: string; title?: string;
  /** Default true: the highest value is the best (pale). */
  higherBetter?: boolean;
  /** Default true: the head sorts by it. */
  sortable?: boolean;
};
export type RankRow = {
  id: string;
  /** Per column key the value that places it (null: not known). */
  values: Record<string, number | null | undefined>;
  /** Per column key the text shown (default: the value with two decimals; "[n]" when not known). */
  text?: Record<string, ReactNode>;
  /** Per column key a tooltip. */
  titles?: Record<string, string | undefined>;
  /** The number in the first column (default: its place in the shown order). */
  n?: number;
  /** A small picture after the number (the mix as a bar, a plan thumbnail). */
  lead?: ReactNode;
  /** The row in use (a tag after the values). */
  inUse?: boolean;
  title?: string;
};

export function RankTable({ columns, rows, sort, onSort, sortRow = false, selected, onPick, onHover, action, lead, limit, more, empty: empty0, unknown = "[n]", inUseLabel: inUseLabel0, look = "studio", ramp = "merit", pinUse = false, useAt = "end" }: {
  columns: RankColumn[]; rows: RankRow[];
  /** The column sorted by (descending merit); leave out to keep the rows' order. */
  sort?: string; onSort?: (key: string) => void;
  /** A "Sort by" row of the sortable columns above the table. */
  sortRow?: boolean;
  selected?: string | null; onPick?: (id: string) => void; onHover?: (id: string | null) => void;
  /** Shown at the end of the selected row (a Use button). */
  action?: (row: RankRow) => ReactNode;
  /** The lead column's head (leave out for none; rows' `lead` show under it). */
  lead?: string;
  /** Show at most so many rows; `more` the words under them (default "N more below"). */
  limit?: number; more?: (hidden: number) => ReactNode;
  empty?: ReactNode; unknown?: ReactNode; inUseLabel?: string;
  /** How the selected row is marked. "studio": a clay band and an "in use" tag. "focus" (the archive's selection, used
   *  by the Mix and the studio): the selected row (picked, not yet applied) at full strength with a 3 px clay bar at its
   *  left; the row in use at full strength on a lighter band with a solid "in use" badge and a check (the project lead,
   *  2027-01-02); the others at 50 % (85 % when pointed at) once either is there. */
  look?: "studio" | "focus";
  /** What the chip colours follow. "merit" (default): the best of the list pale, the weakest clay. "high" (the Mix,
   *  deep orange for high values): by the value, the lowest pale, the highest clay. The sort is by
   *  merit either way. */
  ramp?: "merit" | "high";
  /** The row in use stands first when the order puts it further down (or past `limit`), with its own place number. */
  pinUse?: boolean;
  /** Where the row in use carries its tag or badge: "end" (default) in a column after the values, "lead" under the
   *  picture in the lead cell (the studio's narrow Options panel, where a column more would not fit). */
  useAt?: "end" | "lead";
}) {
  const t = useTexts(T), empty = empty0 ?? t.empty, inUseLabel = inUseLabel0 ?? t.inUse;
  if (!rows.length) return <p className="st-rank-empty">{empty}</p>;
  const places: Record<string, (number | null)[]> = {};
  for (const c of columns) places[c.key] = rankCells(rows.map((r) => r.values[c.key]), c.higherBetter ?? true);
  const shade: Record<string, (number | null)[]> = ramp === "high" ? Object.fromEntries(columns.map((c) => [c.key, rankCells(rows.map((r) => r.values[c.key]), false)])) : places;
  const order = rows.map((_, i) => i);
  if (sort && places[sort]) {
    const p = places[sort];
    order.sort((a, b) => (p[a] ?? 2) - (p[b] ?? 2) || a - b);
  }
  const place = new Map(order.map((i, at) => [i, at + 1]));
  const use = pinUse ? order.findIndex((i) => rows[i].inUse) : -1;
  const ranked = use > 0 ? [order[use], ...order.filter((_, at) => at !== use)] : order;
  const shown = limit !== undefined ? ranked.slice(0, limit) : ranked;
  const hidden = ranked.length - shown.length;
  const sortable = columns.filter((c) => c.sortable !== false);
  const focus = look === "focus";
  const inLead = useAt === "lead" && lead !== undefined;
  const hasAct = !!action || (!inLead && rows.some((r) => r.inUse));
  const useMark = focus ? <span className="st-rank-badge"><svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.2 4 7.6 8.6 2.6" /></svg>{inUseLabel}</span> : <span className="st-rank-use">{inUseLabel}</span>;
  return (
    <div className="st-rank" data-look={focus ? "focus" : undefined}>
      {sortRow && onSort ? (
        <div className="st-rank-sortrow">
          <span>{t.sortBy}</span>
          <div className="st-seg">{sortable.map((c) => <button key={c.key} type="button" className={c.key === sort ? "active" : ""} title={c.title} onClick={() => onSort(c.key)}>{c.label}</button>)}</div>
        </div>
      ) : null}
      <table className="st-rank-table" onMouseLeave={onHover ? () => onHover(null) : undefined}>
        <thead>
          <tr>
            <th className="n">#</th>
            {lead !== undefined ? <th className="lead">{lead}</th> : null}
            {columns.map((c) => (
              <th key={c.key} title={c.title} data-sorted={c.key === sort ? "" : undefined} aria-sort={c.key === sort ? "descending" : undefined}>
                {onSort && c.sortable !== false ? <button type="button" onClick={() => onSort(c.key)} title={c.title ?? t.sortTip(typeof c.label === "string" ? c.label : c.key)}>{c.label}{c.key === sort ? " ↓" : ""}</button> : c.label}
              </th>
            ))}
            {hasAct ? <th /> : null}
          </tr>
        </thead>
        <tbody>
          {shown.map((i, at) => {
            const r = rows[i], on = r.id === selected, pinned = use > 0 && at === 0;
            return (
              <tr key={r.id} data-on={on ? "" : undefined} data-use={r.inUse ? "" : undefined} data-pin={pinned ? "" : undefined} data-pick={onPick ? "" : undefined} title={r.title}
                onClick={onPick ? () => onPick(r.id) : undefined} onMouseEnter={onHover ? () => onHover(r.id) : undefined}>
                <td className="n">{r.n ?? (pinUse ? place.get(i) : at + 1)}</td>
                {lead !== undefined ? <td className="lead">{inLead && r.inUse ? <span className="st-rank-lead">{r.lead}{useMark}</span> : r.lead}</td> : null}
                {columns.map((c) => {
                  const k = rampStep(shade[c.key][i]), v = r.values[c.key];
                  const text = r.text?.[c.key] ?? (typeof v === "number" && Number.isFinite(v) ? num(v, 2) : unknown);
                  return <td key={c.key} title={r.titles?.[c.key]}><span className="st-rank-cell" data-step={k ?? undefined} data-na={k === null ? "" : undefined}>{text}</span></td>;
                })}
                {hasAct ? <td className="act">{r.inUse && !inLead ? useMark : on && action ? action(r) : null}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
      {hidden > 0 ? <p className="st-rank-more">{more ? more(hidden) : t.more(hidden)}</p> : null}
    </div>
  );
}
