/** @jsxRuntime automatic */
// The Performance panel, on the right in every step and the same in every step (the panels' proposal C, 2026-12-15;
// before: R17, R19, R23, IN79, studio/perfPanel.ts): three folding sections in ui's one panel behaviour.
// Building reads the whole design: Areas (a fold row: the roof, the gross floor area, the area for apartments, the
// apartments the mix gives, the supports over 6.25 m apart; live from the drawing), then one card per result: Program
// fit (opens into the share drawn per type against the goal, ui's ShareBars), Furnishable (the apartments with an
// interior; opens into ui's SplitBar), Structure (the slab's utilisation, lower is better, a tick at its limit), Material
// and Architectural quality, still to come. A click on a card opens its long text under it; nothing of these is drawn
// on the plan, so no card carries the selected mark.
// Apartments carries the measures (ui/NumbersPanel.tsx): the scope, the measures with their strips, "More measures",
// the goals and the measures file of the brief; with one apartment selected the section takes its name.
// The run is what the step's own run says (the fill, the structure run and the switches of its layers;
// ui/StepPanel.tsx), folded with its headline as the summary.
// IN82 part 3 (H306, R40): never a number from an out-of-date step. Every result and measure only while its step is done
// and up to date (`upToDate`, studio/perfKnown.ts), else waiting, with the step that brings it ("after Floor").
// 2026-12-15: while the outline is too large for the structure model the Structure card reads "outline too large" in
// caution, before and after a run (building/outlineCheck.ts; Walls skips the structure then).
import { useState } from "react";
import type { ReactNode } from "react";
import { FoldRow, LayerRow, MEASURE_RAMP, PerformanceCard, Section, ShareBars, SplitBar } from "@spatialtimber/ui";
import type { ShareRow } from "@spatialtimber/ui";
import { indicatorsOf, MAIN_NAMES, MAIN_MEASURES, mixFit } from "../studio/perfPanel";
import { buildingRows, knownFacts } from "../studio/perfKnown";
import type { UpToDate } from "../studio/perfKnown";
import type { Indicator, IndicatorFacts } from "../studio/perfPanel";
import type { SubdivisionRef } from "../studio/contract";
import type { Shown } from "../studio/stages";
import type { Step } from "../studio/steps";
import { typeColour } from "../studio/settings";
import { tooLarge } from "../building/outlineCheck";
import { precheck } from "../site/precheck";
import type { Building } from "./useBuilding";
import { useSettings } from "./useSettings";

export type PerfPanelProps = {
  step: Step;
  facts: IndicatorFacts;
  /** which steps are done and up to date: only their numbers are shown (IN82 part 3) */
  upToDate: UpToDate;
  s: Building;
  shown: Shown | null;
  subdivisions: SubdivisionRef[];
  current: string | null;
  choosing: boolean;
  onChoose: () => void;
  onOpenSubdivision: (id: string) => void;
  /** the apartments of the design in use and how many of them have an interior (the Furnishable card); null before Floor */
  furnishable?: { filled: number; of: number } | null;
  /** the measures (ui/NumbersPanel.tsx `PerformanceTab` with `main`: the Apartments section), null before a subdivision is designed */
  measures: ReactNode;
  /** the step's own run: the fill, the structure run (ui/StepPanel.tsx `StepNumbers`) */
  run?: ReactNode;
  /** the run's headline, the summary of its folded section */
  runSummary?: string | null;
  /** what is open at first: "areas", "run", and one result ("fit", "furnishable", "structure", "material", "quality"); nothing by default */
  opened?: readonly string[];
  /** while the tree of variants is open: its comparison in place of the panel's body (H278) */
  instead?: ReactNode;
};

/** The scale of the Structure card's bar: the utilisation up to a little over the limit (1.0), as the plan's ramp. */
export const UTIL_SCALE = 1.05;

/** The share drawn per type against the goal's, for ui's ShareBars: every type of the goal and every type drawn. */
export function fitRows(drawn: Readonly<Record<string, number>>, goal: readonly { name: string; share: number }[], colour: (name: string) => string): ShareRow[] {
  const n = Object.values(drawn).reduce((a, b) => a + b, 0);
  const gt = goal.reduce((a, g) => a + Math.max(0, g.share), 0);
  const names = [...new Set([...goal.map((g) => g.name), ...Object.keys(drawn)])].sort();
  return names.map((name) => ({ id: name, label: name, share: n ? ((drawn[name] ?? 0) / n) * 100 : 0, target: gt ? (Math.max(0, goal.find((g) => g.name === name)?.share ?? 0) / gt) * 100 : undefined, count: drawn[name] ?? 0, colour: colour(name) }));
}

/** The Building section while it is folded: the results that have a value ("fit 91 % · 11 of 13 · 0.60"). */
export function buildingSummary(ind: readonly Indicator[], furnishable: { filled: number; of: number } | null): string {
  const of = (k: Indicator["key"]) => ind.find((x) => x.key === k && !x.empty && !x.caution)?.value ?? null;
  return [of("fit") ? `fit ${of("fit")}` : null, furnishable ? `${furnishable.filled} of ${furnishable.of}` : null, of("structure")].filter(Boolean).join(" · ");
}

export function PerfPanel(p: PerfPanelProps) {
  const S = useSettings();
  const [open, setOpen] = useState<string | null>(() => p.opened?.find((k) => k !== "areas" && k !== "run") ?? null);
  if (p.instead !== undefined) return <div className="sn-perf">{p.instead}</div>;
  const pr = p.s.prepared;
  const facts = knownFacts(p.facts, p.upToDate);
  const ind = indicatorsOf({ ...facts, tooLarge: precheck.on && tooLarge(pr.contours) });
  const known = buildingRows({
    footprintArea: pr.footprintArea,
    floors: p.s.building.program.floors,
    netArea: pr.mix.netArea,
    totalUnits: pr.mix.totalUnits,
    supports: p.s.building.supportPoints.length,
    overSpaced: p.s.overSpacedIds.size,
    outline: pr.contours.length > 0,
  });
  const row = (k: string) => known.find((r) => r.key === k)?.value ?? "-";
  const fur = p.upToDate.apartments ? p.furnishable ?? null : null;
  const by = (k: Indicator["key"]) => ind.find((x) => x.key === k)!;
  const colour = (name: string) => typeColour(S, { name });
  const fit = by("fit");
  const structure = by("structure");
  const material = by("material");
  const quality = by("quality");
  const fitShare = facts.drawn ? mixFit(facts.drawn, facts.goal) : null;
  const util = facts.structure?.p99 ?? null;
  const toggle = (k: string) => () => setOpen((x) => (x === k ? null : k));
  const card = (x: Indicator, o: { share?: number | null; limit?: number; meter?: ReactNode; detail?: ReactNode; words?: boolean }) => (
    <div className={`pk-card${x.caution ? " caution" : ""}`} data-result={x.key} data-open={open === x.key ? "" : undefined}>
      {x.empty ? (
        <PerformanceCard look="row" label={x.name} value="" share={null} waiting compare={x.value} onClick={toggle(x.key)} />
      ) : (
        <PerformanceCard look="row" label={x.name} value={x.value} share={o.share ?? null} limit={o.limit} meter={o.meter} compare={o.words && open !== x.key ? x.short : undefined} onClick={toggle(x.key)} />
      )}
      {open === x.key && (
        <div className="pk-detail">
          <p>{x.line}</p>
          {!x.empty && o.detail}
        </div>
      )}
    </div>
  );
  return (
    <div className="sn-perf">
      <Section title="Building" fold tag={p.current ? `variant ${p.current}` : undefined} summary={buildingSummary(ind, fur) || undefined}>
        <div className="st-rows" aria-label="What the building tells now">
          <FoldRow title="Areas" defaultOpen={!!p.opened?.includes("areas")} summary={pr.contours.length ? `${row("gross")} gross · ${row("units")} apts` : "no outline yet"}>
            {known.map((r) => (
              <LayerRow key={r.key} label={r.name} title={r.title}>{r.value}</LayerRow>
            ))}
          </FoldRow>
          {card(fit, {
            share: fitShare,
            meter: fit.bar ? <SplitBar keys={false} label="The types drawn" parts={fit.bar.map((t) => ({ id: t.name, label: t.name, value: t.share, colour: colour(t.name) }))} /> : undefined,
            detail: facts.drawn ? <ShareBars rows={fitRows(facts.drawn, facts.goal, colour)} /> : null,
          })}
          <div className="pk-card" data-result="furnishable" data-open={open === "furnishable" ? "" : undefined}>
            {fur ? (
              <PerformanceCard look="row" label="Furnishable" value={`${fur.filled} of ${fur.of}`} share={fur.of ? fur.filled / fur.of : null} onClick={toggle("furnishable")} />
            ) : (
              <PerformanceCard look="row" label="Furnishable" value="" share={null} waiting compare="after Apartments" onClick={toggle("furnishable")} />
            )}
            {open === "furnishable" && (
              <div className="pk-detail">
                <p>The apartments of the design in use that have an interior from the archive{fur ? "" : ": Apartments fills this"}.</p>
                {fur && <SplitBar label="Apartments with an interior" parts={[{ id: "with", label: "with an interior", value: fur.filled, colour: MEASURE_RAMP[9] }, { id: "without", label: "without", value: fur.of - fur.filled, colour: MEASURE_RAMP[0] }]} />}
              </div>
            )}
          </div>
          {card(structure, { share: util === null ? null : Math.min(1, util / UTIL_SCALE), limit: structure.caution ? undefined : 1 / UTIL_SCALE, meter: structure.caution ? <></> : undefined, words: !!structure.caution })}
          {card(material, { meter: <></>, words: true })}
          {card(quality, {})}
        </div>
      </Section>
      {(p.upToDate.apartments && p.measures) || <WaitingMeasures />}
      {p.run && (
        <Section title="The run" fold defaultOpen={!!p.opened?.includes("run")} tag={p.step === "structure" ? "structure" : "fill"} summary={p.upToDate.floor ? p.runSummary ?? undefined : "after Floor"}>
          {/* the run's numbers belong to the subdivision in use: with Floor out of date they are of the old design */}
          {p.upToDate.floor ? p.run : <p className="sn-quiet pk-later">after Floor: the building changed since this subdivision was made; its {p.step === "structure" ? "structure run" : "fill"} is shown again once Floor is made on the new building.</p>}
        </Section>
      )}
    </div>
  );
}

/** Before Apartments is done and up to date: the main measures named, waiting, each saying which step brings it. */
function WaitingMeasures() {
  return (
    <Section title="Apartments" fold summary="after Apartments">
      <div className="st-rows" aria-label="Measures">
        {MAIN_MEASURES.map((id) => (
          <PerformanceCard key={id} look="row" label={MAIN_NAMES[id]} value="" share={null} waiting compare="after Apartments" />
        ))}
      </div>
    </Section>
  );
}
