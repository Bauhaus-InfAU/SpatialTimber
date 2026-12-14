// The mark of a Design performance line (H085, H093; the architect, backlog 20h: "a shorter table with less information and
// clear indication of what is good bad or ok"). The target of a line is the one its measures line states in the Design
// Knowledge now, read by the server (`perf.row_target`, `designfiles.target_of`: "Target: at most **12 %**.") and sent
// with the row as `target`; a number the architect changes there changes the mark at the next read. The one rule (`markOf`):
// good when the value meets the target; ok when it misses by at most a tenth of the target (`MARK_SLACK`; for a range,
// a tenth of the bound it misses); bad beyond that. A line without a target or without a value gets no mark (`none`, a
// neutral grey dot) and is not counted in the header. The Design Knowledge's numbers hold per apartment, so a scope of
// several apartments meets a target when every apartment does: the value checked is the apartment that does worst
// (`checked`). No React here.
import type { PerfRow } from "./perf";
import { settingsNow } from "./settings";

export type Mark = "good" | "ok" | "bad" | "none";
/** A row's target as the server sends it: `value` for at most / at least, `range` [low, high]; `factor` turns it into
 *  the units of the row's values (0.01 for a target in % of a share), null when the units do not match (`why`). */
export type Target = {
  better: "lower" | "higher" | "range";
  value: number | null;
  range: [number, number] | null;
  unit: string;
  words: string;
  factor: number | null;
  why?: string | null;
};
export type RowMark = {
  mark: Mark;
  target: Target | null;
  /** the number checked against the target, in the row's units */
  value: number | null;
  /** the apartment whose value is checked when the scope has several, else null */
  apartment: string | null;
  /** how many apartments have a number of their own */
  of: number;
};

/** A target misses by at most this share of the target and is still ok. */
export const MARK_SLACK = 0.1;
const EPS = 1e-9;

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The row's target when the server sent a well-formed one, else null. */
export function targetOf(r: { target?: unknown }): Target | null {
  const t = r.target as Partial<Target> | null | undefined;
  if (!t || typeof t !== "object") return null;
  const factor = t.factor === null ? null : num(t.factor) ? t.factor : 1;
  const base = { unit: typeof t.unit === "string" ? t.unit : "", words: typeof t.words === "string" ? t.words : "", factor, why: typeof t.why === "string" ? t.why : null };
  if (t.better === "range" && Array.isArray(t.range) && t.range.length === 2 && num(t.range[0]) && num(t.range[1]))
    return { better: "range", value: null, range: [Math.min(t.range[0], t.range[1]), Math.max(t.range[0], t.range[1])], ...base };
  if ((t.better === "lower" || t.better === "higher") && num(t.value)) return { better: t.better, value: t.value, range: null, ...base };
  return null;
}

/** How far `value` misses the target (in the row's units; 0 when it meets it) and the size of a tenth of the target. */
function miss(value: number, t: Target): { by: number; slack: number } {
  const f = t.factor ?? 1;
  if (t.better === "range" && t.range) {
    const lo = t.range[0] * f;
    const hi = t.range[1] * f;
    if (value < lo) return { by: lo - value, slack: Math.abs(lo) * MARK_SLACK };
    if (value > hi) return { by: value - hi, slack: Math.abs(hi) * MARK_SLACK };
    return { by: 0, slack: 0 };
  }
  const tv = (t.value ?? 0) * f;
  const by = t.better === "higher" ? tv - value : value - tv;
  return { by: Math.max(0, by), slack: Math.abs(tv) * MARK_SLACK };
}

/** The one rule: the mark of a number against a target. */
export function markOf(value: number | null | undefined, t: Target | null | undefined): Mark {
  if (!num(value) || !t || t.factor === null) return "none";
  const m = miss(value, t);
  if (m.by <= EPS) return "good";
  return m.by <= m.slack + EPS ? "ok" : "bad";
}

type RowIn = Pick<PerfRow, "value"> & { target?: unknown; per_apartment?: { apartment: string; value: unknown }[] };

/** The value checked against the target: the row's own for one apartment; for several, the apartment that misses the
 *  target most (the row's value when no apartment has a number of its own). */
export function checked(r: RowIn, t: Target | null): { value: number | null; apartment: string | null; of: number } {
  const per = (r.per_apartment ?? []).filter((e) => num(e.value)) as { apartment: string; value: number }[];
  if (per.length <= 1 || !t || t.factor === null) {
    const v = num(r.value) ? r.value : per.length === 1 ? per[0].value : null;
    return { value: v, apartment: null, of: per.length };
  }
  let worst = per[0];
  for (const e of per.slice(1)) {
    const a = miss(e.value, t).by;
    const b = miss(worst.value, t).by;
    // the one missing most; when all meet it, the one closest to missing it
    const closer = t.better === "higher" ? e.value < worst.value : t.better === "lower" ? e.value > worst.value : false;
    if (a > b + EPS || (Math.abs(a - b) <= EPS && closer)) worst = e;
  }
  return { value: worst.value, apartment: worst.apartment, of: per.length };
}

/** A row's mark: none without a value shown or without a target, else the checked value against the target. */
export function rowMark(r: RowIn): RowMark {
  const t = targetOf(r);
  const has = r.value !== null && r.value !== undefined;
  const c = checked(r, t);
  if (!has || !t) return { mark: "none", target: t, value: has ? c.value : null, apartment: null, of: c.of };
  return { mark: markOf(c.value, t), target: t, value: c.value, apartment: c.apartment, of: c.of };
}

// ── R19 (review round 2, H284): the dot before a line's name, one meaning everywhere ─────────────────────────────────

/** The dot before a line's name: good, ok or bad by its data against its threshold; `open` with data but no threshold
 *  (not judged); `none` only without data. */
export type Dot = Mark | "open";

/** The units of a line as the server sends them (`perfunits.row_units`), only what the dot reads. */
export type UnitsIn = { kind?: string; unit?: string; units?: string; finding?: { above?: number; below?: number; words?: string } | null; values?: { value?: unknown; yes?: unknown }[] } | null | undefined;

/** The finding of a number line's units (which values are a problem, PERFORMANCE.md 8.1: Daylight a room with floor
 *  farther than 3.75 m from a window, Simple room shapes a room with more than 4 corners): how many of the counted units
 *  have it; null for a line without a finding or without units. */
export function findingCount(u: UnitsIn): { with: number; of: number; words: string } | null {
  if (!u || u.kind !== "number" || !u.finding || !Array.isArray(u.values)) return null;
  const vals = u.values.filter((v) => num(v.value));
  if (!vals.length) return null;
  const n = vals.length;
  const name = n === 1 ? u.unit ?? "unit" : u.units ?? "units";
  return { with: vals.filter((v) => v.yes === true).length, of: n, words: `${vals.filter((v) => v.yes === true).length} of ${n} ${name} ${u.finding.words ?? ""}`.trim() };
}

/** The one rule of the dot (and the mark the header counts): without data `none`; with a target of the measures line,
 *  its mark (`rowMark`); else with a finding of its units, good when no counted unit has it and bad when one does (a
 *  count of findings against at most 0, as `markOf` reads it); else `open`, data with no threshold. `why` says which. */
export function lineDot(rm: RowMark, data: boolean, units: UnitsIn): { dot: Dot; mark: Mark; why: string } {
  if (!data) return { dot: "none", mark: "none", why: "no data yet: nothing counted" };
  const t = rm.target;
  if (t && t.factor !== null) {
    if (rm.mark === "none") return { dot: "none", mark: "none", why: "no data yet: no value to check against the target" };
    return { dot: rm.mark, mark: rm.mark, why: `${MARK_NAME[rm.mark]} against the target: ${t.words}` };
  }
  const f = findingCount(units);
  if (f) {
    const mark = markOf(f.with, { better: "lower", value: 0, range: null, unit: "", words: "at most 0", factor: 1 });
    return { dot: mark, mark, why: `${MARK_NAME[mark]}: ${f.words}` };
  }
  return { dot: "open", mark: "none", why: t ? `not judged: ${t.why ?? "the target's unit does not match the value"}` : "not judged: the measures line states no threshold" };
}
const MARK_NAME: Record<Mark, string> = { good: "good", ok: "ok", bad: "bad", none: "not marked" };

/** How many lines are good, ok and bad (none apart, not shown in the header). */
export function markCounts(marks: Mark[]): Record<Mark, number> {
  const c: Record<Mark, number> = { good: 0, ok: 0, bad: 0, none: 0 };
  for (const m of marks) c[m] += 1;
  return c;
}

// ── P2 (PERFORMANCE.md 3 and 4, AP40): the ring, the marks per apartment, the Check, the header ──────────────────────

/** The counts a ring is read from: the apartments of the scope, those counted, those the line does not apply to. */
export type CoverageCounts = { apartments: number; counted: number; not_applicable?: number };

/** A ring instead of a dot: the mark rests on part of the scope, because some apartments the line applies to are not
 *  counted yet (no design, measuring, failed); "good so far". A dot when every apartment the line applies to is counted,
 *  and when none is (then the mark is none anyway). */
export function isPartial(c: CoverageCounts): boolean {
  const applies = c.apartments - (c.not_applicable ?? 0);
  return c.counted > 0 && c.counted < applies;
}

/** One apartment's mark for a line (its dot in the strip, its tint on the canvas): its own value against the row's
 *  target, as `markOf`; none without a target or a value. */
export function apartmentMark(value: unknown, t: Target | null): Mark {
  return markOf(num(value) ? value : null, t);
}

/** The Check row's mark: bad when a counted design is not valid, good when every counted one is valid, none when no
 *  design is judged yet. */
export function checkMark(c: { counted: number; valid: number; not_valid: number }): Mark {
  if (c.not_valid > 0) return "bad";
  return c.valid > 0 ? "good" : "none";
}

/** The header's counts (the Check included) and, per mark, whether a line of it rests on part of the scope (the header
 *  then draws that mark as a ring). A systemic miss is one bad line, as every line is counted once. */
export function headerMarks(lines: { mark: Mark; ring: boolean }[]): { counts: Record<Mark, number>; ring: Record<Mark, boolean> } {
  const counts = markCounts(lines.map((l) => l.mark));
  const ring: Record<Mark, boolean> = { good: false, ok: false, bad: false, none: false };
  for (const l of lines) if (l.ring) ring[l.mark] = true;
  return { counts, ring };
}

/** How far a value misses the target, in the row's units (0 when it meets it); for sorting the worst first. */
export function missBy(value: number, t: Target): number {
  return t.factor === null ? 0 : miss(value, t).by;
}

const fmt = (x: number) => String(Math.round(x * 10000) / 10000);

/** The target in words for the row's explanation: "Target: at most 12 % (Design Knowledge); a miss of at most a tenth of it
 *  is ok. Checked per apartment, the worst: F1-02 (0.16)." */
export function targetWords(m: Pick<RowMark, "target" | "value" | "apartment" | "of" | "mark">, source = settingsNow().names.knowledge): string {
  const t = m.target;
  if (!t) return `No target: the line in the ${source} states none, so it is not marked (write one into the line, for example "Target: at most 12 %.").`;
  const head = `Target: ${t.words} (${source})`;
  if (t.factor === null) return `${head}, but ${t.why ?? "its unit does not match the value"}; not marked.`;
  if (m.mark === "none") return `${head}; no value to check yet.`;
  const per = m.apartment ? ` Checked per apartment, the worst: ${m.apartment} (${fmt(m.value as number)}).` : "";
  return `${head}; a miss of at most a tenth of it is ok.${per}`;
}
