// Designs drawn and read (copied from studio/src/design/model.ts, changed here only): the drawing of a plan placed in
// the building, the per-plan details of a sheet (today's design sheet answer), and the drawing and formatting helpers.
import { ROOM_COLOUR_DARK, roomGroup } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { settingsNow } from "../studio/settings";
import { DESIGNS } from "../texts/designs";
import type { Code } from "../texts/server";
import { lineSaid } from "../texts/titles";

export type XY = [number, number];

export type DrawnRoom = { key: string; type: string; name: string; area_m2: number; cells: number; rings: XY[][]; label: XY };
/** A door of the drawing, `a` the lower end of its opening in the plan; `hinge` and `opens` only where the plan sets
 *  the direction by hand (AP30, AP60: `hinge` "low" at `a`, "high" at `b`; `opens` "room" or "from"; an older drawing
 *  holds only "high" or "from"); without them the direction is automatic (`canvasDraw.planDoors`). */
export type DrawnDoor = { room: string; from: string; entrance: boolean; a: XY; b: XY; hinge?: "low" | "high"; opens?: "room" | "from" };
/** `panel_m`: the panel of the walls (AP47 to AP49), the tools' number the server hands with the drawing; each room's
 *  `area_m2` is its floor inside them. */
export type Drawing = { placed: true; storey: number | null; rooms: DrawnRoom[]; doors: DrawnDoor[]; grid_m: number; panel_m?: number } | { placed: false; why: string };
export type Placed = Extract<Drawing, { placed: true }>;

export const isPlaced = (d: Drawing | null | undefined): d is Placed => !!d && d.placed === true;

/** `value_code`, `detail_code`: the codes of the value's words and of the detail line (a server before them: absent). */
export type MeasureRow = { id: string; name: string; section: string | null; value: string | null; detail: string | null; state: string; value_code?: Code; detail_code?: Code };
export type ReportItem = { file: string; id: string; status?: string; verdict?: string; how?: string; tool?: string; evidence?: string; value?: unknown };
export type CompareLine = { file: string; id: string; design: string | null; design_how: string | null; review: string | null; review_how: string | null; agree: boolean };

/** One plan's details in the shape of today's design_sheet answer (design, review, compare, measures, lines, rooms). */
export type PlanDetails = {
  design: Record<string, unknown> | null;
  /** the codes of the report's concept and strategy, where the studio wrote them (sentence by sentence) */
  design_codes?: { concept?: readonly Code[] | null; strategy?: readonly Code[] | null };
  review: Record<string, unknown> | null;
  compare: { n_differ: number; differ: CompareLine[]; lines: CompareLine[] } | null;
  measures: MeasureRow[];
  measures_problems?: Record<string, unknown>;
  /** Set when the values shown are not those of the job's own record (T018 H106): `again` the current tools measured the plan
   *  again, `computing` the job's values stand while the worker measures them again; `words` is the line for small type. */
  measures_note?: { state: "again" | "computing"; words: string; words_code?: Code } | null;
  lines: Record<string, string>;
  rooms: Record<string, string>;
  message?: string | null;
  problems?: string[];
};

/** Room colours of the plan drawings: the shared plan colours of @spatialtimber/ui by the room's function group
 *  (request Q4; muted by function, 2026-12-11, ui 44fc67b). `roomGroup` names the group; `roomColour` is its colour on the dark canvas as a value (ui's
 *  ROOM_COLOUR_DARK), for a drawing outside the page's styles (a picture, 3D, and the fill attribute under the style);
 *  `roomFill` is the theme's colour as CSS (`--st-plan-<group>`), for a style: the canvas's rooms, swatches. Only ui's
 *  colour tokens are taken, never its st-plan-* classes (they set line widths of their own). */
export { roomGroup };
export const roomColour = (type: string): string => ROOM_COLOUR_DARK[roomGroup(type)];
export const roomFill = (type: string): string => `var(--st-plan-${roomGroup(type)})`;

/** A short room label for the canvas. */
export function roomShort(name: string): string {
  return textsIn(DESIGNS).roomShort(name);
}

export function fmtSecs(s: number | null | undefined): string {
  if (s === null || s === undefined || !Number.isFinite(s)) return "-";
  const t = Math.max(0, Math.round(s));
  if (t < 60) return `${t} s`;
  const m = Math.floor(t / 60);
  if (m < 60) return `${m} min ${String(t % 60).padStart(2, "0")} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** The agent's reported cost is what the work would cost at API prices; on a subscription nothing is billed, it counts
 *  against the usage limits. It is shown as the API cost, marked as such. */
/** What the cost of a job means (with the name of one job of the settings, H087). */
export const usageNote = (task: string = settingsNow().names.task): string => textsIn(DESIGNS).usageNote(task);

export function fmtCost(c: number | null | undefined): string {
  if (c === null || c === undefined || !Number.isFinite(c)) return "-";
  return textsIn(DESIGNS).cost(c);
}

export function fmtTokens(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "-";
  return textsIn(DESIGNS).tokens(n);
}

/** SVG path data of a ring list (even-odd fill), shifted down by `dy` (the floor's place in the canvas's stack). */
export function ringsPath(rings: XY[][], dy = 0): string {
  return rings.map((r) => "M " + r.map(([x, y]) => `${x} ${y + dy}`).join(" L ") + " Z").join(" ");
}

/** The review's items with the designer's status beside them and a flag where they disagree (compare file). */
export type ReviewRow = { file: string; id: string; name: string; review: string | null; how: string | null; evidence: string | null; design: string | null; disagree: boolean };
export function reviewRows(sheet: Pick<PlanDetails, "review" | "design" | "compare" | "lines">): ReviewRow[] {
  const items = ((sheet.review?.items as ReportItem[] | undefined) ?? []).slice();
  const dItems = new Map(((sheet.design?.items as ReportItem[] | undefined) ?? []).map((x) => [`${x.file}:${x.id}`, x.status ?? null]));
  const differ = new Set((sheet.compare?.differ ?? []).map((x) => `${x.file}:${x.id}`));
  const rows: ReviewRow[] = items.map((x) => {
    const k = `${x.file}:${x.id}`;
    return {
      file: x.file,
      id: x.id,
      name: lineSaid(x.file, x.id, sheet.lines?.[k] ?? x.id),
      review: x.verdict ?? null,
      how: x.how === "tool" && x.tool ? textsIn(DESIGNS).byTool(x.tool) : x.how ?? null,
      evidence: x.evidence ?? (x.value !== undefined ? String(x.value) : null),
      design: dItems.get(k) ?? null,
      disagree: differ.has(k),
    };
  });
  for (const d of sheet.compare?.differ ?? []) {
    const k = `${d.file}:${d.id}`;
    if (!rows.some((r) => `${r.file}:${r.id}` === k))
      rows.push({ file: d.file, id: d.id, name: lineSaid(d.file, d.id, sheet.lines?.[k] ?? d.id), review: d.review, how: d.review_how, evidence: null, design: d.design, disagree: true });
  }
  return rows;
}

/** The measure rows grouped under their sections (basic, quality), in file order. */
export function measureSections(rows: MeasureRow[]): { section: string; rows: MeasureRow[] }[] {
  const out: { section: string; rows: MeasureRow[] }[] = [];
  for (const r of rows) {
    const s = r.section ?? textsIn(DESIGNS).measuresSection;
    const last = out[out.length - 1];
    if (last && last.section === s) last.rows.push(r);
    else out.push({ section: s, rows: [r] });
  }
  return out;
}
