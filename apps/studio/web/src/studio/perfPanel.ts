// The Performance panel of round 2 (R17, R19, R23, IN79; H288; section 3 of the proposal): the same in every step, it
// fills as the steps give data. Top, the building's indicators: program fit (the outlines against the goal's mix, then
// the interiors that meet the criteria), structure, material, and the architectural quality still to come; each says
// which step fills it while it has nothing. Then the measures: the five main ones (Daylight, Furnishability, Efficiency,
// Proportions, Shafts), the rest folded under "more"; each with its brushable strip from good to bad (studio/perfBrush.ts,
// IN95, H329). In Floor the ranked
// options as dense rows with a gradient per column (`optionRows`). No React here.
import { limitWords, sizeRowWords, structureSkipped } from "../building/outlineCheck";
import { textsIn } from "@spatialtimber/ui/lang";
import { MAIN_IDS, PERF, QUALITY_IDS, namesBy } from "../texts/performance";
import { overWords } from "./structureFigures";
import type { StructureLoad } from "./structureFigures";

/** The main measures, in their order (R19; Shafts the fifth since H329). */
export const MAIN_MEASURES: readonly string[] = ["daylight-depth", "apartment-furniture-score", "hall-share", "room-elongation", "shafts"];
/** The main measures a variant records (studio/variantRecord.ts): the four of R19; Shafts, a main measure since H329
 *  (the architect, chat 2026-12-04: "shaft are now main measure"), is not recorded yet. */
export const RECORDED_MEASURES: readonly string[] = ["daylight-depth", "apartment-furniture-score", "hall-share", "room-elongation"];
/** Their names in the panel, never cropped (R19). */
export const MAIN_NAMES: Readonly<Record<string, string>> = namesBy(MAIN_IDS, (id) => textsIn(PERF).mainName(id));

/** The analyses of the section Architectural quality, in their order (the Performance panel, 2026-12-15): each one object
 *  that shows the building's figure folded and opens into its histogram; every other measure stands under "More
 *  measures". "Wet rooms ventilation" is the server's line of bathrooms and WCs on an outside wall (a window can
 *  ventilate them). */
export const QUALITY_MEASURES: readonly string[] = ["apartment-furniture-score", "daylight-depth", "hall-share", "shafts", "wet-rooms-outside-wall", "walk-through-rooms"];
export const QUALITY_NAMES: Readonly<Record<string, string>> = namesBy(QUALITY_IDS, (id) => textsIn(PERF).qualityName(id));

/** The storey height and the wall thickness of the timber estimate (as the proposal: 2.8 m, 0.15 m CLT). */
export const STOREY_H = 2.8;
export const CLT_T = 0.15;

// ── the indicators ──────────────────────────────────────────────────────────────────────────────────────────────────

/** 1 minus half the sum of the differences between the shares of the types drawn and the goal's (DESIGN 5.10); null
 *  without apartments or a goal. */
export function mixFit(drawn: Readonly<Record<string, number>>, goal: readonly { name: string; share: number }[]): number | null {
  const tot = Object.values(drawn).reduce((a, b) => a + b, 0);
  const gt = goal.reduce((a, g) => a + Math.max(0, g.share), 0);
  if (!tot || !gt) return null;
  const names = new Set([...goal.map((g) => g.name), ...Object.keys(drawn)]);
  let d = 0;
  for (const n of names) d += Math.abs((drawn[n] ?? 0) / tot - Math.max(0, goal.find((g) => g.name === n)?.share ?? 0) / gt);
  return 1 - 0.5 * d;
}

export type Indicator = {
  key: "fit" | "structure" | "material" | "quality";
  name: string;
  value: string;
  /** the words after the value, in the lighter type ("used on average") */
  unit?: string;
  /** the whole sentence (behind the info icon when it is longer than the one line) */
  line: string;
  /** D3 round 2: the one line under the value ("" while the result waits for its step: the line is then behind the icon) */
  short: string;
  empty: boolean;
  bar?: { name: string; share: number }[];
  /** 2026-12-15: a warning to act on, in ui's caution colour (the structure while the outline is too large) */
  caution?: boolean;
};

export type IndicatorFacts = {
  /** the apartments of the subdivision in use, by type name; null before Floor made one */
  drawn: Readonly<Record<string, number>> | null;
  goal: readonly { name: string; share: number }[];
  /** the check of the interiors in use (the Check row's counts), null before Apartments */
  check: { counted: number; valid: number; apartments: number } | null;
  /** the structure's numbers of the newest run: the stage it reached, its figures (studio/structureFigures.ts: the
   *  averages and the spots above the limit, what the panel shows), the engine's value 99 of 100 places stay below (only
   *  behind the i, and kept with a variant), the wall length */
  structure: { stage: "outlines only" | "with the interiors' walls" | "after walls left out"; load: StructureLoad | null; p99: number | null; wallM: number | null; removedM: number | null; interiorM: number | null; current: boolean } | null;
  /** 2026-12-15: the outline is too large for the structure model (building/outlineCheck.ts): the structure is skipped */
  tooLarge?: boolean;
};

/** The four indicators as the panel shows them (2026-12-15: Structure "outline too large" in caution while the outline
 *  is too large for the structure model, before and after a run). */
export function indicatorsOf(x: IndicatorFacts): Indicator[] {
  const T = textsIn(PERF);
  const out: Indicator[] = [];
  if (x.drawn) {
    const n = Object.values(x.drawn).reduce((a, b) => a + b, 0);
    const fit = mixFit(x.drawn, x.goal);
    const check = x.check && x.check.counted > 0 ? { valid: x.check.valid, apartments: x.check.apartments } : null;
    out.push({
      key: "fit",
      name: T.fit,
      value: fit === null ? "-" : T.percent(fit),
      line: T.fitLine(n, fit, check, "; "),
      short: T.fitLine(n, fit, check, ", "),
      empty: false,
      bar: Object.entries(x.drawn).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([name, c]) => ({ name, share: n ? c / n : 0 })),
    });
  } else out.push({ key: "fit", name: T.fit, value: T.afterFloor, line: T.fitWaits, short: "", empty: true });
  const s = x.structure;
  if (x.tooLarge) {
    // before and after a run: the structure model cannot take the outline, so Walls skips it
    out.push({ key: "structure", name: T.structure, value: structureSkipped(), line: sizeRowWords(), short: T.structureTakes(limitWords()), empty: false, caution: true });
  } else if (s && s.load) {
    const over = overWords(s.load);
    out.push({ key: "structure", name: T.structure, value: T.percent(s.load.floors), unit: T.structureUnit, line: T.structureLine(s.load.floors, over, s.stage, s.current), short: T.structureShort(over, s.current), empty: false });
  } else out.push({ key: "structure", name: T.structure, value: T.afterWalls, line: T.structureWaits, short: "", empty: true });
  if (s && s.wallM !== null) {
    const m3 = s.wallM * STOREY_H * CLT_T;
    const left = s.removedM !== null && s.interiorM ? { removed: s.removedM, interior: s.interiorM } : null;
    out.push({ key: "material", name: T.material, value: T.materialValue(m3), line: T.materialLineInd(s.wallM, STOREY_H, CLT_T, left), short: T.materialShort(s.wallM), empty: false });
  } else out.push({ key: "material", name: T.material, value: T.afterWalls, line: T.materialWaits, short: "", empty: true });
  out.push({ key: "quality", name: T.quality, value: T.toCome, line: T.qualityWaits, short: "", empty: true });
  return out;
}

// ── the material ────────────────────────────────────────────────────────────────────────────────────────────────────

/** The Material measure (the project lead, 2026-12-16): how much of the interior wall Walls took out of the timber
 *  structure, by length, and the timber of the walls that stay. Every figure is the structure run's own: `outM` and
 *  `interiorM` its `thinning.removed_m` and `interior_m`, `wallM` the carrying wall length after the walls were left out
 *  (`measures.thinned.wall_m`: outer and boundary walls plus the interior walls kept). The timber is a length times
 *  STOREY_H times CLT_T, as the estimate always was; `savedM3` the same of the length taken out. */
export type Material = { share: number | null; outM: number | null; keptM: number | null; interiorM: number | null; wallM: number; timberM3: number; savedM3: number | null };
export function materialOf(s: IndicatorFacts["structure"]): Material | null {
  if (!s || s.wallM === null) return null;
  const known = s.removedM !== null && s.interiorM !== null && s.interiorM > 0;
  const outM = known ? s.removedM : null;
  const interiorM = known ? s.interiorM : null;
  return {
    share: outM !== null && interiorM !== null ? outM / interiorM : null,
    outM,
    keptM: outM !== null && interiorM !== null ? interiorM - outM : null,
    interiorM,
    wallM: s.wallM,
    timberM3: s.wallM * STOREY_H * CLT_T,
    savedM3: outM !== null ? outM * STOREY_H * CLT_T : null,
  };
}

/** The interior walls of a structure run per storey, by length: taken out (not load-bearing) and kept (load-bearing).
 *  The storeys in their order, lowest first; a storey without interior walls is left out. */
export type StoreyWalls = { storey: number; outM: number; keptM: number };
export function wallsByStorey(storeys: readonly { storey: number; walls: readonly { a: readonly number[]; b: readonly number[]; kind: string; load_bearing: boolean }[] }[] | null | undefined): StoreyWalls[] {
  const out: StoreyWalls[] = [];
  for (const st of [...(storeys ?? [])].sort((a, b) => a.storey - b.storey)) {
    let outM = 0;
    let keptM = 0;
    for (const w of st.walls) {
      if (w.kind !== "interior") continue;
      const l = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      if (w.load_bearing) keptM += l;
      else outM += l;
    }
    if (outM + keptM > 0) out.push({ storey: st.storey, outM, keptM });
  }
  return out;
}

/** How Material is worked out, for its info section. */
export const MATERIAL_HOW = textsIn(PERF, "en").materialHow(STOREY_H, CLT_T);      // the English, the source; the page reads `materialHow()`
export const materialHow = (): string => textsIn(PERF).materialHow(STOREY_H, CLT_T);
/** What the plan's two lines mean while Material is kept (clay is the good direction: less timber). */
export const MATERIAL_LEGEND = { get out(): string { return textsIn(PERF).legendOut; }, get kept(): string { return textsIn(PERF).legendKept; } };

// ── the short value ─────────────────────────────────────────────────────────────────────────────────────────────────
// (the strip of every measure is studio/perfBrush.ts since IN95, H329: one tick per unit; `gradientOf`, one tick per bar
// of the 10-bar histogram, is gone)

/** The tag of an issue under a kept analysis: the ones that need attention (they fail the check or miss the target)
 *  carry ui's warn tag; the rest stay plain rows, their words say how close they are. */
export function issueMark(kind: string): { tone: "warn"; label: string } | null {
  return kind === "bad" ? { tone: "warn", label: textsIn(PERF).misses } : null;
}

/** A headline as ui's card takes it: a leading figure ("15 of 91", "10", "0.56") is the value and the words after it
 *  the unit, so the figure keeps the bold figures type; a headline without a leading figure stays one string, which
 *  ui sets in its lighter type for words. */
export function figureAndWords(short: string): { value: string; unit?: string } {
  const m = /^(\d[\d.,]*(?: of \d[\d.,]*)?)\s+(\S.*)$/.exec(short);
  return m ? { value: m[1], unit: m[2] } : { value: short };
}

/** The value at a row's right end: its headline up to the first " · " (the full one in the expanded row); never cut,
 *  a long one wraps in ui's card. */
export function shortValue(headline: string): string {
  return (headline || "").split(" · ")[0].trim();
}

// ── the measures' lead sentence and their selection by the rail (D3 round 2) ────────────────────────────────────────────

/** The hint under the Measures heading while no measure is kept. */
export const MEASURES_HINT = textsIn(PERF, "en").measuresHint;      // the English, the source (texts/performance.ts); the page reads the table

/** The sentence under the Measures heading (D3 round 2, board "Right panel: Performance"; it read "; click a measure..." with
 *  the count missing when one apartment was the scope): what the scope covers, then what a measure does now. `status` is
 *  the panel's (studio/perfView.ts: "7/15 designed · measuring 2", or for one apartment "", "measuring" or "no design
 *  yet"); `scope` the scope's label ("F1-03"); `kept` the name of the measure kept, if any. */
export function measuresLead(f: { one: boolean; status: string; scope: string; kept: string | null }): string {
  const status = f.status.replace(/^(\d+)\/(\d+) designed/, "$1 of $2 designed");
  // one apartment by its name: the scope's label "Selection (F1-03)" reads "F1-03 only"
  const scope = f.scope.replace(/^Selection \((.+)\)$/, "$1");
  const head = f.one ? [scope ? `${scope} only` : "", status].filter(Boolean).join(", ") : status;
  const tail = f.kept ? `${f.kept} colours the plan; click it again to clear.` : MEASURES_HINT;      // not-text: the lead sentence is not drawn (2026-12-16: no hint line under the title)
  return head ? `${head}. ${tail}` : tail;
}

// ── the options of Floor ────────────────────────────────────────────────────────────────────────────────────────────

export type OptionCell = { text: string; t: number | null; title: string };
/** Where each option stands among the options of the list (0 best, 1 worst) and the ramp's step of a place: ui's own
 *  (its RankTable, lifted from here), no second copy (2026-12-15). The list's chips follow the values, the highest
 *  clay (ui's RankTable `ramp="high"`, ui/OptionsPanel.tsx). */
export { rankCells, rampStep } from "@spatialtimber/ui";
