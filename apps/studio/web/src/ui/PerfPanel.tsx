/** @jsxRuntime automatic */
// The Performance panel, on the right in every step and the same in every step (the architect's review of proposal C,
// 2026-12-15; before: R17, R19, R23, IN79, studio/perfPanel.ts). One object per analysis; no separate sections for the
// building and for the apartments. In this order:
// General, a folding section of plain value rows without a visual: the roof, the gross floor area, the area for
// apartments, the apartments the mix gives, the supports over 6.25 m apart (live from the drawing).
// Program fit: folded the fit and one bar of the types drawn; open the share drawn per type against the goal (ui's
// ShareBars). Pointing at a type's row lights that type's apartments on the plan and in 3D (the canvas's own fading,
// ui/usePerfOverlay.ts `previewUnits`); leaving lets go.
// Structure (plain figures since 2027-01-02, studio/structureFigures.ts): folded how much the floors use on average, one
// bar with a tick at the limit and a small line of what is above it. A click keeps it: the load is drawn on the plan and
// in 3D (the switch of parts/structureLayer.ts that Walls and the 3D view read) and the card opens into ui's histogram
// of the floors and the walls with its marker at the average and a row of three figures; a range dragged on it greys what
// lies outside and turns the figures to what lies in it. The i says it in plain words with this building's numbers.
// Material (the project lead, 2026-12-16), after Structure: folded the share of the interior wall Walls took out, by
// length, on one bar (more out is less timber, the good direction). A click keeps it: the card opens into the wall
// taken out against the wall kept, the share out per floor and the timber saved against the timber that stays, and
// the plan and the 3D view draw the walls taken out in clay and the walls kept in ink on the neutral ground
// (parts/structureLayer.ts `material`). The timber was two rows of General before.
// Then the section Architectural quality with its analyses, "More measures" and the goals and measures of the brief
// (ui/NumbersPanel.tsx), and the run of the step, folded (ui/StepPanel.tsx).
// IN82 part 3 (H306, R40): never a number from an out-of-date step. Every result and measure only while its step is done
// and up to date (`upToDate`, studio/perfKnown.ts), else waiting, with the step that brings it ("after Floor").
// 2026-12-15: while the outline is too large for the structure model the Structure card reads "outline too large" in
// caution, before and after a run (building/outlineCheck.ts; Walls skips the structure then).
import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { LayerRow, PerformanceCard, Section, ShareBars, SplitBar, utilRangeSpec } from "@spatialtimber/ui";
import type { RangeSpec, ShareRow } from "@spatialtimber/ui";
import { structureFigures, structureHow, structureLoad } from "../studio/structureFigures";
import { indicatorsOf, materialOf, materialHow, QUALITY_MEASURES, QUALITY_NAMES, mixFit, wallsByStorey } from "../studio/perfPanel";
import { textsIn, useTexts } from "@spatialtimber/ui/lang";
import { PERF, typeSaid } from "../texts/performance";
import { drawable, onStructure, setStructure, structureNow } from "../parts/structureLayer";
import { closeOverlay, previewUnits } from "./usePerfOverlay";
import { buildingRows, knownFacts } from "../studio/perfKnown";
import type { UpToDate } from "../studio/perfKnown";
import type { Indicator, IndicatorFacts, Material, StoreyWalls } from "../studio/perfPanel";
import type { SubdivisionRef } from "../studio/contract";
import type { Shown } from "../studio/stages";
import type { Step } from "../studio/steps";
import { typeColour } from "../studio/settings";
import { tooLarge } from "../building/outlineCheck";
import { precheck } from "../site/precheck";
import type { Building } from "./useBuilding";
import { useSettings } from "./useSettings";
import { InfoButton, InfoSection } from "./MeasureInfo";
import { setFitPaint } from "./MeasurePaint";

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
  /** the apartments of the design in use by type name: pointing at a type of Program fit lights them on the canvas */
  typeApartments?: Readonly<Record<string, readonly string[]>> | null;
  /** the section Architectural quality (ui/NumbersPanel.tsx `PerformanceTab` with `main`), null before a subdivision is designed */
  measures: ReactNode;
  /** the step's own run: the fill, the structure run (ui/StepPanel.tsx `StepNumbers`) */
  run?: ReactNode;
  /** the run's headline, the summary of its folded section */
  runSummary?: string | null;
  /** what is open at first: "general", "run", and "fit"; nothing by default */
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
  return names.map((name) => ({ id: name, label: typeSaid(name), share: n ? ((drawn[name] ?? 0) / n) * 100 : 0, target: gt ? (Math.max(0, goal.find((g) => g.name === name)?.share ?? 0) / gt) * 100 : undefined, count: drawn[name] ?? 0, colour: colour(name) }));
}

/** The General section while it is folded: the gross floor area and the apartments ("1 840 m² gross · ≈ 22 apts"). */
export function generalSummary(row: (k: string) => string, outline: boolean): string {
  return outline ? textsIn(PERF).generalSummary(row("gross"), row("units")) : textsIn(PERF).noOutlineYet;
}

/** How the result is worked out, for its info section. */
export const FIT_HOW = textsIn(PERF, "en").fitHow;      // the English, the source (texts/performance.ts); the panel reads the table

/** Material in ui's two colours: the wall taken out in the highlight (less timber, the good direction), the wall kept in ink. */
const OUT_COLOUR = "var(--st-clay)";
const KEPT_COLOUR = "var(--st-ink)";

/** The share of the interior wall taken out per floor, for ui's ShareBars (storey 0 is floor 1, as the canvas counts). */
export function materialRows(rows: readonly StoreyWalls[]): ShareRow[] {
  return rows.map((r) => ({ id: `s${r.storey}`, label: `F${r.storey + 1}`, share: (r.outM / (r.outM + r.keptM)) * 100, count: Math.round(r.outM), colour: OUT_COLOUR }));
}

/** The line behind Material's info button: the lengths as the structure run gives them, its pieces, the timber. */
export function materialLine(m: Material, pieces: { out: number; all: number } | null): string {
  return textsIn(PERF).materialLine(m, pieces);
}

/** Material opened: the interior wall taken out against the wall kept, the share out per floor, the timber. */
function MaterialChart({ m, rows }: { m: Material; rows: readonly StoreyWalls[] }) {
  const t = useTexts(PERF);
  return (
    <span className="pk-fit-rows pk-material">
      {m.outM !== null && m.keptM !== null && (
        <SplitBar label={t.wallOutKept} parts={[{ id: "out", label: t.mWallOut, value: Math.round(m.outM), colour: OUT_COLOUR }, { id: "kept", label: t.mKept, value: Math.round(m.keptM), colour: KEPT_COLOUR }]} />
      )}
      {rows.length > 1 && <ShareBars unit={t.mOut} rows={materialRows(rows)} />}
      <SplitBar label={t.timberSavedStays} parts={[...(m.savedM3 !== null ? [{ id: "saved", label: t.m3Saved, value: Math.round(m.savedM3), colour: OUT_COLOUR }] : []), { id: "stays", label: t.m3Stays, value: Math.round(m.timberM3), colour: KEPT_COLOUR }]} />
    </span>
  );
}

export function PerfPanel(p: PerfPanelProps) {
  const S = useSettings();
  const t = useTexts(PERF);
  const [fitOpen, setFitOpen] = useState(() => !!p.opened?.includes("fit"));
  const [fitInfo, setFitInfo] = useState(false);
  const [stInfo, setStInfo] = useState(false);
  const [matInfo, setMatInfo] = useState(false);
  // Program fit opened: the plan shows each apartment in its type's colour on the neutral ground, no room colours
  const types = p.instead === undefined && fitOpen ? p.typeApartments ?? null : null;
  const fitKey = types ? Object.entries(types).map(([n, ids]) => `${n}:${typeColour(S, { name: n })}:${ids.join(",")}`).join("|") : "";
  useEffect(() => {
    if (!fitKey || !types) return;
    setFitPaint(Object.fromEntries(Object.entries(types).flatMap(([n, ids]) => ids.map((id) => [id, typeColour(S, { name: n })] as const))));
    return () => setFitPaint(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  const st = useSyncExternalStore(onStructure, structureNow, structureNow);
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
  const by = (k: Indicator["key"]) => ind.find((x) => x.key === k)!;
  const colour = (name: string) => typeColour(S, { name });
  const fit = by("fit");
  const structure = by("structure");
  const material = by("material");
  const fitShare = facts.drawn ? mixFit(facts.drawn, facts.goal) : null;
  const util = facts.structure?.load?.floors ?? null;
  // the structure run that may be drawn on the design in use: kept, its utilisation is on the plan and in 3D
  const read = p.upToDate.floor ? drawable(st, p.current) : null;
  const storeys = read?.result?.storeys ?? null;
  const kept = st.util && !!storeys && !structure.empty && !structure.caution;
  // ui's scale of the floors and the walls, its marker at the floors' average, the row of figures under it
  const loadSpec = (): RangeSpec | undefined => {
    if (!storeys) return undefined;
    const spec = utilRangeSpec(storeys as never, st.range ?? null, (r) => setStructure({ range: r }), util);
    return { ...spec, markerLabel: t.markerAverage, series: spec.series?.map((x, i) => (i ? x : { ...x, label: t.keyFloorArea })), figures: structureFigures(storeys, st.range ?? null) };
  };
  const keptLoad = kept ? structureLoad(storeys) : null;
  // one analysis is kept at a time (the one selected mark): keeping Structure lets a kept quality analysis go
  const keepStructure = () => {
    if (!kept) closeOverlay();
    setStructure({ util: !kept, range: null, material: false });
  };
  // Material kept: the walls taken out and the walls kept are drawn on the plan and in 3D, the card shows its chart
  const mat = materialOf(facts.structure);
  const matKept = !!st.material && !st.util && !!storeys && !!mat;
  const keepMaterial = () => {
    if (!matKept) closeOverlay();
    setStructure({ material: !matKept, util: false, range: null });
  };
  const thin = read?.result?.thinning ?? null;
  const pieces = thin && typeof thin.pieces === "number" && typeof thin.pieces_all === "number" ? { out: thin.pieces, all: thin.pieces_all } : null;
  const hot = (name: string | null) => previewUnits(name && p.typeApartments?.[name]?.length ? p.typeApartments[name].map((apartment) => ({ apartment, room: null })) : null);
  return (
    <div className="sn-perf">
      <Section title={t.general} fold defaultOpen={!!p.opened?.includes("general")} tag={p.current ? t.variantTag(p.current) : undefined} summary={generalSummary(row, pr.contours.length > 0)}>
        <div className="pk-general" aria-label={t.generalAria}>
          {known.map((r) => (
            <LayerRow key={r.key} label={r.name} title={r.title}>{r.value}</LayerRow>
          ))}
        </div>
      </Section>
      <Section title={t.programAndStructure}>
      <div className="pk-objects st-ar-perf-list" aria-label={t.programAndStructureAria}>
        <div className="pk-card st-ar-perf-item" data-result="fit" data-open={fitOpen ? "" : undefined}>
          {fit.empty ? (
            <PerformanceCard look="row" label={fit.name} value="" share={null} waiting compare={fit.value} onClick={() => setFitOpen((x) => !x)} />
          ) : (
            <PerformanceCard
              look="row"
              label={fit.name}
              value={fit.value}
              share={fitShare}
              selected={fitOpen}
              action={fitOpen ? <InfoButton open={fitInfo} onToggle={() => setFitInfo((x) => !x)} /> : undefined}
              meter={
                // opened, the detail takes the place of the folded share bar (the project lead, 2026-12-16): one row per
                // type, in the same raised card as any other opened measure (ui's selected card)
                fitOpen && facts.drawn ? (
                  <span className="pk-fit-rows" onMouseLeave={() => hot(null)}>
                    <ShareBars rows={fitRows(facts.drawn, facts.goal, colour)} onHot={hot} />
                  </span>
                ) : fit.bar ? (
                  <SplitBar keys={false} label={t.typesDrawn} parts={fit.bar.map((b) => ({ id: b.name, label: typeSaid(b.name), value: b.share, colour: colour(b.name) }))} />
                ) : undefined
              }
              onClick={() => setFitOpen((x) => !x)}
            />
          )}
          {fitOpen && !fit.empty && fitInfo && <InfoSection text={t.fitHow} target={fit.line} />}
        </div>
        <div className={`pk-card st-ar-perf-item${structure.caution ? " caution" : ""}`} data-result="structure" data-open={kept ? "" : undefined}>
          {structure.empty ? (
            <PerformanceCard look="row" label={structure.name} value="" share={null} waiting compare={structure.value} />
          ) : structure.caution ? (
            <PerformanceCard look="row" label={structure.name} value={structure.value} share={null} meter={<></>} compare={structure.short} />
          ) : (
            <PerformanceCard
              look="row"
              bar="range"
              label={structure.name}
              value={structure.value}
              unit={structure.unit}
              share={util === null ? null : Math.min(1, util / UTIL_SCALE)}
              limit={kept ? undefined : 1 / UTIL_SCALE}
              selected={kept}
              range={kept ? loadSpec() : undefined}
              compare={kept ? undefined : storeys ? <span className="pk-under"><span>{structure.short}</span><span>{t.limit}</span></span> : t.runNotOfDesigns}
              action={kept ? <InfoButton open={stInfo} onToggle={() => setStInfo((x) => !x)} /> : undefined}
              onClick={storeys ? keepStructure : undefined}
            />
          )}
          {keptLoad && stInfo && <InfoSection text={structureHow(keptLoad, facts.structure?.p99 ?? null)} target={t.structureProof} />}
        </div>
        <div className="pk-card st-ar-perf-item" data-result="material" data-open={matKept ? "" : undefined}>
          {!mat ? (
            <PerformanceCard look="row" label={material.name} value="" share={null} waiting compare={material.value} />
          ) : (
            <PerformanceCard
              look="row"
              label={material.name}
              value={mat.share !== null ? t.percent(mat.share) : material.value}
              unit={mat.share !== null ? t.wallsOutUnit : t.timberUnit}
              share={mat.share}
              selected={matKept}
              action={matKept ? <InfoButton open={matInfo} onToggle={() => setMatInfo((x) => !x)} /> : undefined}
              meter={matKept ? <MaterialChart m={mat} rows={wallsByStorey(storeys)} /> : undefined}
              compare={matKept ? undefined : storeys ? undefined : t.runNotOfDesigns}
              onClick={storeys ? keepMaterial : undefined}
            />
          )}
          {matKept && mat && matInfo && <InfoSection text={materialHow()} target={materialLine(mat, pieces)} />}
        </div>
      </div>
      </Section>
      {(p.upToDate.apartments && p.measures) || <WaitingMeasures />}
      {p.run && (
        <Section title={t.theRun} fold defaultOpen={!!p.opened?.includes("run")} tag={t.runTag(p.step === "structure")} summary={p.upToDate.floor ? p.runSummary ?? undefined : t.afterFloor}>
          {/* the run's numbers belong to the subdivision in use: with Floor out of date they are of the old design */}
          {p.upToDate.floor ? p.run : <p className="sn-quiet pk-later">{t.runLater(p.step === "structure")}</p>}
        </Section>
      )}
    </div>
  );
}

/** Before Apartments is done and up to date: the analyses named, waiting, each saying which step brings it. */
function WaitingMeasures() {
  const t = useTexts(PERF);
  return (
    <Section title={t.quality} fold defaultOpen summary={t.afterApartments}>
      <div className="st-ar-perf-list" aria-label={t.quality}>
        {QUALITY_MEASURES.map((id) => (
          <PerformanceCard key={id} look="row" label={QUALITY_NAMES[id]} value="" share={null} waiting compare={t.afterApartments} />
        ))}
      </div>
    </Section>
  );
}
