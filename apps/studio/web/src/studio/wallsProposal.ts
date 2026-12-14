// Agents move apartment walls (step 3; STEP3.md sections 4.1 to 4.5, W3; decisions AP14, AP26, AP27): the page's model
// of a job's walls proposal. A design job the architect allowed to move the walls between its apartments may end with up to
// three options (A, B, C), each new walls with a design for every apartment of the job, or today's walls with designs.
// The chat shows the job's walls card (ui/WallsCard.tsx): a tile per option (the changed floor's picture, the areas
// before and after, the agent's reason, the designs' check), Accept per option, one Not now. A tile opens the proposal
// over the plan (ui/WallsProposalLayer.tsx): the option's outlines, the cells that changed hands painted in the colour of
// the apartment that took them, the outlines as they were thin and dashed, the option's designs on the new outlines, and
// a switch A | B | Today (keys 1, 2, 3 and 0). Nothing changes before the architect accepts (AR35); Not now changes nothing but
// the recorded choice. Everything here is pure: the routes are `walls_proposal`, `walls_accept`, `walls_dismiss`.
import { pointInPolygon } from "../building/her";
import type { Point2D } from "../building/her";
import type { Apartment } from "../building/subdivision";
import type { Placed } from "../design/model";
import type { AptDesigns, JobView, SubdivisionDoc, WallsAcceptAnswer, WallsChoice, WallsDesignView, WallsFadedDesign, WallsLetter, WallsOptionPlan, WallsOptionView, WallsProposalAnswer, WallsAptRow } from "./contract";
import { jobPictureUrl } from "./urls";

// ── her grid, the ops of the walls routes and the floors (kept from the Walls tool's model, `studio/walls.ts`, when the
// plan editor replaced that tool, EDITOR.md P6) ──────────────────────────────────────────────────────────────────────

/** Her grid (0.625 m, aligned to the world origin as her GRID_STEP). */
export const GRID = 0.625;
export type Cell = [number, number];
export type Seg = [[number, number], [number, number]];

/** One edit as the server applies it (the ops of `walls_preview` and `walls_save`; also `walls.json` of step 3). */
export type WallsOp =
  | { op: "take"; floor: number; unit: string; cells: Cell[] }
  | { op: "type"; floor: number; unit: string; type: string }
  | { op: "entrance"; floor: number; unit: string; at: Seg };

/** A unit of a floor as the page holds it (her ExportedUnit or her PlacedUnit: rings in the floor's own frame). */
export type WallsUnit = { id: string; typeId: string; typeName: string; area: number; rings: Point2D[][]; entrance?: { a: Point2D; b: Point2D; inward: Point2D } | null; color?: string };
export type WallsFloor = { floor: number; units: WallsUnit[] };

const centre = (c: Cell): Point2D => ({ x: (c[0] + 0.5) * GRID, y: (c[1] + 0.5) * GRID });

/** The cells that changed hands on a floor: per unit of `after`, the cells whose centre lies in its ring now and did
 *  not lie in its ring `before` (painted in the colour of the apartment that took them). */
export function gainedCells(before: WallsFloor, after: WallsFloor): { unit: string; cells: Cell[] }[] {
  const old = new Map(before.units.map((u) => [u.id, u]));
  const out: { unit: string; cells: Cell[] }[] = [];
  for (const u of after.units) {
    const ring = u.rings[0];
    if (!ring) continue;
    const o = old.get(u.id)?.rings[0];
    const xs = ring.map((q) => q.x);
    const ys = ring.map((q) => q.y);
    const cells: Cell[] = [];
    for (let i = Math.floor(Math.min(...xs) / GRID + 1e-9); i < Math.ceil(Math.max(...xs) / GRID - 1e-9); i++) {
      for (let j = Math.floor(Math.min(...ys) / GRID + 1e-9); j < Math.ceil(Math.max(...ys) / GRID - 1e-9); j++) {
        const q = centre([i, j]);
        if (pointInPolygon(q, ring) && !(o && pointInPolygon(q, o))) cells.push([i, j]);
      }
    }
    if (cells.length) out.push({ unit: u.id, cells });
  }
  return out;
}

/** The floors as they are now: the subdivision's, with the previewed floors in place of theirs. */
export function floorsNow(base: WallsFloor[], previewed: WallsFloor[] | null | undefined): WallsFloor[] {
  const by = new Map((previewed ?? []).map((f) => [f.floor, f]));
  return base.map((f) => by.get(f.floor) ?? f);
}

// ── the proposal ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const LETTERS: readonly WallsLetter[] = ["A", "B", "C"];
/** What the proposal view shows: an option, or today's walls and designs as they are. */
export type ViewChoice = WallsLetter | "today";

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const isLetter = (x: unknown): x is WallsLetter => typeof x === "string" && (LETTERS as readonly string[]).includes(x);

// ── reading the route's answer ───────────────────────────────────────────────────────────────────────────────────────

/** A picture of the route (a `job_picture` URL, a path under the job's `result/`, or `{path}`) as a URL. */
export function pictureUrl(folder: string, job: string, x: unknown): string | null {
  const o = obj(x);
  const s = str(o ? o.url ?? o.path : x);
  if (!s) return null;
  if (/^(\/|https?:|data:|blob:)/.test(s)) return s;
  return jobPictureUrl(folder, job, s.replace(/^result\//, ""));
}

function normDesign(x: unknown): WallsDesignView | null {
  const o = obj(x);
  const proposal = str(o?.proposal) ?? str(o?.id) ?? str(o?.design);
  if (!o || !proposal) return null;
  return { proposal, check: str(o.check), furniture_score: num(o.furniture_score), net_area_m2: num(o.net_area_m2) };
}

/** The agent's reasons per apartment: `{F2-03: "..."}` or `[{apartment, why}]`. */
function normReasons(x: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(x)) {
    for (const r of x) {
      const o = obj(r);
      const a = str(o?.apartment) ?? str(o?.id);
      const w = str(o?.why) ?? str(o?.text) ?? str(o?.reason);
      if (a && w) out[a] = w;
    }
    return out;
  }
  for (const [k, v] of Object.entries(obj(x) ?? {})) {
    const w = str(v) ?? str(obj(v)?.why);
    if (w) out[k] = w;
  }
  return out;
}

function normRow(x: unknown, reasons: Record<string, string>): WallsAptRow | null {
  const o = obj(x);
  const id = str(o?.id) ?? str(o?.apartment);
  if (!o || !id) return null;
  const r = obj(o.range) ?? {};
  const inside = typeof r.inside === "boolean" ? r.inside : null;
  return {
    id,
    floor: num(o.floor) ?? 0,
    type: str(o.type) ?? "",
    area_before: num(o.area_before),
    area_after: num(o.area_after),
    range: { min: num(r.min), max: num(r.max), inside },
    outline: o.outline === true,
    entrance_moved: o.entrance_moved === true,
    why: str(o.why) ?? reasons[id] ?? null,
    design_before: normDesign(o.design_before),
    design_after: normDesign(o.design_after),
  };
}

function normPlan(x: unknown): WallsOptionPlan | null {
  const o = obj(x);
  const proposal = str(o?.proposal) ?? str(o?.id);
  if (!o || !proposal) return null;
  const apartment = str(o.apartment) ?? proposal.split("/")[1] ?? "";
  const d = obj(o.drawing);
  return { proposal, apartment, drawing: d ? (d as unknown as WallsOptionPlan["drawing"]) : null, check: str(o.check), furniture_score: num(o.furniture_score) };
}

function normFaded(x: unknown): WallsFadedDesign | null {
  const o = obj(x);
  const apartment = str(o?.apartment);
  const design = str(o?.design) ?? str(o?.proposal);
  if (!o || !apartment || !design) return null;
  const d = obj(o.drawing);
  return { apartment, design, drawing: d ? (d as unknown as WallsFadedDesign["drawing"]) : null };
}

function normMoves(x: unknown): WallsOp[] {
  return arr(x).filter((m): m is WallsOp => !!obj(m) && typeof (m as { op?: unknown }).op === "string");
}

function normFloors(x: unknown): WallsFloor[] {
  return arr(x)
    .map(obj)
    .filter((f): f is Record<string, unknown> => !!f && num(f.floor) !== null && Array.isArray(f.units))
    .map((f) => f as unknown as WallsFloor);
}

function normOption(x: unknown, folder: string, job: string): WallsOptionView | null {
  const o = obj(x);
  const option = o?.option ?? o?.letter;
  if (!o || !isLetter(option)) return null;
  const reasons = normReasons(o.reasons ?? o.apartments_why);
  const rows = arr(o.apartments).map((r) => normRow(r, reasons)).filter((r): r is WallsAptRow => !!r);
  return {
    option,
    moves: normMoves(o.moves),
    why: str(o.why),
    reasons,
    apartments: rows,
    floors: normFloors(o.floors),
    pictures: arr(o.pictures).map((p) => pictureUrl(folder, job, p)).filter((p): p is string => !!p),
    plans: arr(o.plans).map(normPlan).filter((p): p is WallsOptionPlan => !!p),
    faded: arr(o.faded).map(normFaded).filter((p): p is WallsFadedDesign => !!p),
  };
}

export function normChoice(x: unknown): WallsChoice {
  const o = obj(x);
  const state = o?.state === "accepted" || o?.state === "set_aside" ? o.state : "open";
  return { state, option: isLetter(o?.option) ? o!.option as WallsLetter : null, subdivision: str(o?.subdivision), at: str(o?.at) };
}

/** The answer of `walls_proposal`, cleaned: options A to C in order (each once), pictures as URLs, the reasons per
 *  apartment on the rows; null when it names no job. */
export function normProposal(raw: unknown, folder: string): WallsProposalAnswer | null {
  const r = obj(raw);
  const job = str(r?.job);
  if (!r || !job) return null;
  const seen = new Set<string>();
  const options = arr(r.options)
    .map((o) => normOption(o, folder, job))
    .filter((o): o is WallsOptionView => !!o && !seen.has(o.option) && !!seen.add(o.option))
    .sort((a, b) => a.option.localeCompare(b.option));
  return { job, from: str(r.from) ?? "", title: str(r.title) ?? job, options, choice: normChoice(r.choice) };
}

// ── words ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const m2 = (v: number | null | undefined) => (typeof v === "number" ? v.toFixed(1) : "–");

/** An area's change in words: "+15.5", "−15.8" (a minus sign, not a hyphen), "±0.0". */
export function signed(d: number | null): string {
  if (d === null || !Number.isFinite(d)) return "";
  if (Math.abs(d) < 0.05) return "±0.0";
  return d > 0 ? `+${d.toFixed(1)}` : `−${Math.abs(d).toFixed(1)}`;
}

export const delta = (r: Pick<WallsAptRow, "area_before" | "area_after">): number | null =>
  r.area_before !== null && r.area_after !== null ? r.area_after - r.area_before : null;

/** The first sentence of the agent's reason (the tile folds it there; the whole text is its title). */
export function firstSentence(t: string | null | undefined): string | null {
  const s = (t ?? "").trim();
  if (!s) return null;
  const m = /^(.+?[.!?])(?=\s|$)/s.exec(s);
  return m ? m[1] : s;
}

/** An option keeps today's walls: no step moves anything and no apartment's outline changed. */
export const keepsToday = (o: Pick<WallsOptionView, "moves" | "apartments">) => !o.moves.length && !o.apartments.some((r) => r.outline);

/** The apartments an option changes (their outline). */
export const changedRows = (o: Pick<WallsOptionView, "apartments">) => o.apartments.filter((r) => r.outline);

/** The designs' check in words: "2 designs, both valid, 1 meets the target"; one design in the tools' own words. */
export function checkWords(plans: { check: string | null }[]): string {
  const n = plans.length;
  if (!n) return "no designs";
  if (n === 1) return `1 design, ${plans[0].check ?? "not checked yet"}`;
  const valid = plans.filter((p) => !!p.check && p.check.startsWith("valid")).length;
  const met = plans.filter((p) => p.check === "valid, target met").length;
  const open = plans.filter((p) => !p.check).length;
  const v = valid === n ? (n === 2 ? "both valid" : "all valid") : valid === 0 ? (open === n ? "not checked yet" : "none valid") : `${valid} valid`;
  const bits = [`${n} designs`, v];
  if (valid > 0) bits.push(met === 0 ? "none meets the target" : met === valid && valid === n && n === 2 ? "both meet the target" : `${met} meet${met === 1 ? "s" : ""} the target`);
  if (open > 0 && open < n) bits.push(`${open} not checked yet`);
  return bits.join(", ");
}

/** The mix's range of a row: " (mix 60 to 80 m²)", or empty. */
export const mixWords = (r: Pick<WallsAptRow, "range">) => (r.range.min !== null && r.range.max !== null ? ` (mix ${r.range.min} to ${r.range.max} m²)` : "");
export const OUTSIDE_MIX = "outside the mix range";

// ── the card in the chat ─────────────────────────────────────────────────────────────────────────────────────────────

/** A job's walls card: the proposal and where it stands in the chat (`at`: the job's end). */
export type WallsCardModel = WallsProposalAnswer & { at: string | null; apartments: string[] };

/** The card of a proposal (null without an option: a job whose agent left no walls is an ordinary design job). */
export function wallsCard(p: WallsProposalAnswer | null, job?: Pick<JobView, "finished" | "apartments"> | null): WallsCardModel | null {
  if (!p || !p.options.length) return null;
  const ids = job?.apartments?.length ? job.apartments.map((a) => a.id) : [...new Set(p.options.flatMap((o) => o.apartments.map((r) => r.id)))].sort();
  return { ...p, at: job?.finished ?? null, apartments: ids };
}

/** "J9 proposes new walls · F2-03, F2-04 · 2 options" (the server's title when it gives one in these words) */
export const cardHead = (c: WallsCardModel) =>
  c.title && c.title.startsWith(`${c.job} proposes new walls`) ? c.title : `${c.job} proposes new walls${c.apartments.length ? ` · ${c.apartments.join(", ")}` : ""} · ${c.options.length} option${c.options.length === 1 ? "" : "s"}`;

export type Tile = {
  option: WallsLetter;
  today: boolean;
  /** "B · F2-03 95.7 m² (+15.5) · F2-04 44.8 m² (−15.8)", or "A · today's walls" */
  line: string;
  /** the same per changed apartment, for the tile's small table */
  facts: { id: string; area: string; delta: string; outside: boolean }[];
  why: string | null;
  whyAll: string | null;
  check: string;
  /** "F2-03 outside the mix range", or null */
  outside: string | null;
  picture: string | null;
  designs: number;
};

/** One option's tile on the card. */
export function tile(o: WallsOptionView): Tile {
  const today = keepsToday(o);
  const rows = changedRows(o).length ? changedRows(o) : o.apartments;
  const line = today ? `${o.option} · today's walls` : [o.option, ...rows.map((r) => `${r.id} ${m2(r.area_after)} m² (${signed(delta(r))})`)].join(" · ");
  const out = today ? [] : o.apartments.filter((r) => r.range.inside === false).map((r) => r.id);
  return {
    option: o.option,
    today,
    line,
    facts: today ? [] : rows.map((r) => ({ id: r.id, area: `${m2(r.area_after)} m²`, delta: signed(delta(r)), outside: r.range.inside === false })),
    why: firstSentence(o.why),
    whyAll: o.why,
    check: checkWords(o.plans),
    outside: out.length ? `${out.join(", ")} ${OUTSIDE_MIX}` : null,
    picture: o.pictures[0] ?? null,
    designs: o.plans.length,
  };
}

export type CardActions = {
  accept: { option: WallsLetter; label: string; title: string; opens: string | null }[];
  notNow: boolean;
  /** after a choice: "Accepted B: S3 (from S2)" or "Set aside: you can still accept an option here" */
  status: string | null;
  /** the subdivision an accept made, opened by the status's "open" */
  opens: string | null;
};

/** What the card offers in each state: Accept per option (once accepted, that option's button opens what it made; the
 *  others stay, each accept makes its own subdivision), Not now while the card is open. */
export function cardActions(c: Pick<WallsCardModel, "options" | "choice" | "from">): CardActions {
  const ch = c.choice;
  const accept = c.options.map((o) => {
    const n = o.plans.length;
    const designs = `${o.option}'s ${n} design${n === 1 ? "" : "s"}`;
    const made = ch.state === "accepted" && ch.option === o.option && !keepsToday(o) ? ch.subdivision ?? null : null;
    return {
      option: o.option,
      label: made && made !== c.from ? `Open ${made}` : `Accept ${o.option}`,
      title: keepsToday(o) ? `Takes ${designs}` : `Makes a new subdivision from ${c.from} with these walls and takes ${designs}`,
      opens: made && made !== c.from ? made : null,
    };
  });
  let status: string | null = null;
  let opens: string | null = null;
  if (ch.state === "accepted" && ch.option) {
    const sub = ch.subdivision;
    const today = c.options.find((o) => o.option === ch.option);
    if (sub && sub !== c.from && !(today && keepsToday(today))) {
      status = `Accepted ${ch.option}: ${sub} (from ${c.from})`;
      opens = sub;
    } else status = `Accepted ${ch.option}: its designs are taken`;
  } else if (ch.state === "set_aside") status = "Set aside: you can still accept an option here";
  return { accept, notNow: ch.state === "open", status, opens };
}

/** The card after an accept, before the route is read again. */
export function afterAccept<T extends Pick<WallsCardModel, "choice">>(c: T, option: WallsLetter, a: Pick<WallsAcceptAnswer, "subdivision">): T {
  return { ...c, choice: { state: "accepted", option, subdivision: a.subdivision ?? null, at: new Date().toISOString() } };
}

/** The walls cards placed among the chat's messages by time (a card at its job's end), newest last, as the tool cards
 *  are (studio/toolcard.ts `placeToolCards`); `timeOf` gives the time of every other item. */
export type WallsItem = { kind: "walls"; card: WallsCardModel };
export function placeWallsCards<T>(items: T[], cards: WallsCardModel[], timeOf: (x: T) => number): (T | WallsItem)[] {
  const out: (T | WallsItem)[] = [...items];
  const when = (c: WallsCardModel) => {
    const t = Date.parse(c.at ?? "");
    return Number.isFinite(t) ? t : Infinity;
  };
  for (const c of [...cards].sort((a, b) => when(a) - when(b))) {
    const at = when(c);
    let i = out.length;
    if (Number.isFinite(at)) {
      i = out.findIndex((x) => {
        const t = (x as WallsItem).kind === "walls" ? when((x as WallsItem).card) : timeOf(x as T);
        return Number.isFinite(t) && t > at;
      });
      if (i < 0) i = out.length;
    }
    out.splice(i, 0, { kind: "walls", card: c });
  }
  return out;
}

// ── the proposal over the plan ───────────────────────────────────────────────────────────────────────────────────────

/** The switch of the view: the options by their keys 1, 2, 3, then Today (key 0). */
export function switchItems(c: Pick<WallsCardModel, "options">): { key: string; choice: ViewChoice; label: string }[] {
  return [...c.options.map((o, i) => ({ key: String(i + 1), choice: o.option as ViewChoice, label: o.option })), { key: "0", choice: "today" as ViewChoice, label: "Today" }];
}

/** The choice a key picks (1, 2, 3 or 0), or null. */
export function choiceForKey(c: Pick<WallsCardModel, "options">, key: string): ViewChoice | null {
  return switchItems(c).find((s) => s.key === key)?.choice ?? null;
}

export const optionOf = (c: Pick<WallsCardModel, "options">, v: ViewChoice | null | undefined): WallsOptionView | null =>
  v && v !== "today" ? c.options.find((o) => o.option === v) ?? null : null;

/** "J9 · new walls · option B of 2", or "J9 · new walls · today's walls and designs". */
export function viewTitle(c: Pick<WallsCardModel, "job" | "options">, v: ViewChoice): string {
  const o = optionOf(c, v);
  if (!o) return `${c.job} · new walls · today's walls and designs`;
  return `${c.job} · new walls · option ${o.option} of ${c.options.length}${keepsToday(o) ? " (today's walls)" : ""}`;
}

/** Where the view is shown, when the architect came from another subdivision: "shown on S2, where J9 worked; you came from S3". */
export const cameNote = (c: Pick<WallsCardModel, "job" | "from">, came: string | null | undefined) =>
  came && came !== c.from ? `shown on ${c.from}, where ${c.job} worked; you came from ${came}` : null;

type SubFloor = SubdivisionDoc["floors"][number];

/** The job's subdivision with the option's floors in place of its own (her units, as `walls_preview` answers them):
 *  what the canvas draws for the option. An option that keeps today's walls leaves the subdivision as it is. */
export function proposalSub(sub: SubdivisionDoc, o: WallsOptionView | null): SubdivisionDoc {
  if (!o || !o.floors.length) return sub;
  const by = new Map(o.floors.map((f) => [f.floor, f]));
  const floors = sub.floors.map((fl): SubFloor => {
    const f = by.get(fl.floor) as (WallsFloor & { corridors?: SubFloor["corridors"] }) | undefined;
    if (!f) return fl;
    const units = f.units.map((u) => {
      const x = u as unknown as Partial<SubFloor["units"][number]>;
      return { ...x, id: u.id, typeId: u.typeId, typeName: u.typeName, area: u.area, rings: u.rings, geometricArea: x.geometricArea ?? u.area, entrance: u.entrance ?? null, violations: x.violations ?? [], plannedAs: x.plannedAs ?? null } as SubFloor["units"][number];
    });
    return { ...fl, units, corridors: Array.isArray(f.corridors) ? f.corridors : fl.corridors };
  });
  const area = new Map(o.apartments.map((r) => [r.id, r.area_after]));
  const apartments = sub.apartments.map((a): Apartment => {
    const v = area.get(a.id);
    return typeof v === "number" ? { ...a, area: v } : a;
  });
  return { ...sub, floors, apartments };
}

/** What one apartment shows in the view instead of what the canvas would draw. */
export type ViewDrawn = { design: string; drawing: Placed | null; faded: boolean; option: WallsLetter };

/** What the view draws per apartment: the option's plans on their outlines; the accepted design of an apartment the
 *  option changes but does not redesign, faded (it no longer fits, AP14, AP20); every other apartment as it is. */
export function viewDrawn(o: WallsOptionView | null, designs: Record<string, AptDesigns>): Record<string, ViewDrawn> {
  const out: Record<string, ViewDrawn> = {};
  if (!o) return out;
  const placed = (d: unknown): Placed | null => (d && (d as { placed?: unknown }).placed === true ? (d as Placed) : null);
  for (const r of changedRows(o)) {
    const d = designs[r.id];
    if (d?.accepted) out[r.id] = { design: d.accepted, drawing: placed(d.drawing), faded: true, option: o.option };
  }
  for (const f of o.faded) out[f.apartment] = { design: f.design, drawing: placed(f.drawing) ?? out[f.apartment]?.drawing ?? null, faded: true, option: o.option };
  for (const p of o.plans) out[p.apartment] = { design: p.proposal, drawing: placed(p.drawing), faded: false, option: o.option };
  return out;
}

/** The marks of an option on one floor: the cells each apartment took (painted in its colour), the outlines as they
 *  were (thin, dashed) and as they become (heavy), with the floor's place in the stack (`fi`). */
export type MarkFloor = {
  floor: number;
  fi: number;
  gained: { apartment: string; typeId: string; cells: Cell[] }[];
  before: { apartment: string; rings: { x: number; y: number }[][] }[];
  after: { apartment: string; rings: { x: number; y: number }[][] }[];
};

const asWalls = (fl: SubFloor): WallsFloor => ({
  floor: fl.floor,
  units: fl.units.map((u) => ({ id: u.id, typeId: u.typeId, typeName: u.typeName, area: u.area, rings: u.rings, entrance: u.entrance ?? null })),
});

/** The marks of an option over the job's subdivision `base` (its floors as they are), floor by floor in the order of
 *  the stack; an option that keeps today's walls has none. */
export function viewMarks(base: SubdivisionDoc, o: WallsOptionView | null): MarkFloor[] {
  if (!o || keepsToday(o)) return [];
  const shown = proposalSub(base, o);
  const changed = new Set(changedRows(o).map((r) => r.id));
  const aptOf = (floor: number, unit: string) => base.apartments.find((a) => a.floor === floor && a.unitId === unit)?.id ?? null;
  const out: MarkFloor[] = [];
  base.floors.forEach((fl, fi) => {
    const now = shown.floors[fi];
    if (!now || now === fl) return;
    const before = asWalls(fl);
    const after = asWalls(now);
    const gained = gainedCells(before, after)
      .map((g) => ({ apartment: aptOf(fl.floor, g.unit) ?? g.unit, typeId: after.units.find((u) => u.id === g.unit)?.typeId ?? "", cells: g.cells }));
    const rings = (f: WallsFloor) =>
      f.units.map((u) => ({ apartment: aptOf(f.floor, u.id), rings: u.rings })).filter((x): x is { apartment: string; rings: { x: number; y: number }[][] } => !!x.apartment && changed.has(x.apartment));
    out.push({ floor: fl.floor, fi, gained, before: rings(before), after: rings(after) });
  });
  return out;
}

export type BarRow = { id: string; text: string; outside: boolean; changed: string | null; before: string | null; after: string | null; why: string | null };

/** A design in a few words for the bar: "valid, target met · furniture 93". */
export function designWords(d: WallsDesignView | null): string | null {
  if (!d) return null;
  const bits = [d.check, typeof d.furniture_score === "number" ? `furniture ${Math.round(d.furniture_score)}` : null].filter(Boolean);
  return bits.length ? bits.join(" · ") : d.proposal;
}

/** The bar's rows of an option: per changed apartment "F2-03 3r · 80.2 → 95.7 m² (mix 60 to 80 m²)", whether it lies
 *  outside the mix range, what else changed, its design before (the accepted one) and after (the option's plan) and the
 *  agent's reason; an option that keeps today's walls lists every apartment of the job with its designs. */
export function barRows(o: WallsOptionView): BarRow[] {
  const today = keepsToday(o);
  const rows = today ? o.apartments : changedRows(o).length ? changedRows(o) : o.apartments;
  return rows.map((r) => {
    const text = today ? `${r.id} ${r.type} · ${m2(r.area_after ?? r.area_before)} m²` : `${r.id} ${r.type} · ${m2(r.area_before)} → ${m2(r.area_after)} m²${mixWords(r)}`;
    const bits = [r.entrance_moved ? "its entrance moves" : null].filter(Boolean) as string[];
    return {
      id: r.id,
      text,
      outside: !today && r.range.inside === false,
      changed: bits.length ? bits.join(", ") : null,
      before: designWords(r.design_before),
      after: designWords(r.design_after) ?? designWords(o.plans.filter((p) => p.apartment === r.id).map((p) => ({ proposal: p.proposal, check: p.check, furniture_score: p.furniture_score, net_area_m2: null }))[0] ?? null),
      why: r.why ?? o.reasons[r.id] ?? null,
    };
  });
}

/** The canvas's tags of an option: per changed apartment its id and its area's change, at the top of its new outline
 *  (world point of the stack: the floor's copy lies `offset * fi` lower). */
export function viewTags(base: SubdivisionDoc, o: WallsOptionView | null, offset: number): { apartment: string; at: { x: number; y: number }; text: string; outside: boolean }[] {
  const out: { apartment: string; at: { x: number; y: number }; text: string; outside: boolean }[] = [];
  const rows = new Map((o ? changedRows(o) : []).map((r) => [r.id, r]));
  for (const m of viewMarks(base, o)) {
    for (const a of m.after) {
      const r = rows.get(a.apartment);
      const ring = a.rings[0];
      if (!r || !ring?.length) continue;
      const xs = ring.map((q) => q.x);
      const ys = ring.map((q) => q.y);
      out.push({ apartment: a.apartment, at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.min(...ys) + offset * m.fi }, text: `${r.id} ${m2(r.area_after)} m² ${signed(delta(r))}`, outside: r.range.inside === false });
    }
  }
  return out;
}
