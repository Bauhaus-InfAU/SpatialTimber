/** @jsxRuntime automatic */
// The Performance panel of round 2, on the right in every step and the same in every step (R17, R19, R23, IN79; H288;
// section 3 of the proposal; studio/perfPanel.ts): the building's indicators at the top (program fit, structure,
// material, architectural quality to come; each says which step fills it while it has nothing; the ranked options of
// Floor moved to Options over the plan, IN83, H316: ui/OptionsPanel.tsx), then the measures (the four main ones, the
// rest under "more"; ui/NumbersPanel.tsx in its round-2 form), then what the step's own run says (the fill, the
// structure run and the switches of its layers; ui/StepPanel.tsx).
// IN82 part 3 (H306, R40): never a number from an out-of-date step. On top what the building alone tells (the roof, the
// gross floor area, the area for apartments, the apartments the mix gives, the supports over 6.25 m apart; live from the
// drawing); every indicator and measure only while its step is done and up to date (`upToDate`, studio/perfKnown.ts),
// else greyed with the step that brings it ("after Floor", "after Apartments", "after Walls").
// 2026-12-15: while the outline is too large for the structure model the Structure row reads "outline too large" in
// caution, before and after a run (building/outlineCheck.ts; Walls skips the structure then).
import type { ReactNode } from "react";
import { indicatorsOf, MAIN_NAMES, MAIN_MEASURES } from "../studio/perfPanel";
import { buildingRows, knownFacts } from "../studio/perfKnown";
import type { UpToDate } from "../studio/perfKnown";
import type { IndicatorFacts } from "../studio/perfPanel";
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
  /** the measures (ui/NumbersPanel.tsx `PerformanceTab` with `main`), null before a subdivision is designed */
  measures: ReactNode;
  /** the step's own run: the fill, the structure run (ui/StepPanel.tsx `StepNumbers`) */
  run?: ReactNode;
  /** while the tree of variants is open: its comparison in place of the panel's body (H278) */
  instead?: ReactNode;
};

export function PerfPanel(p: PerfPanelProps) {
  const S = useSettings();
  if (p.instead !== undefined) return <div className="sn-perf">{p.instead}</div>;
  const pr = p.s.prepared;
  const ind = indicatorsOf({ ...knownFacts(p.facts, p.upToDate), tooLarge: precheck.on && tooLarge(pr.contours) });
  const known = buildingRows({
    footprintArea: pr.footprintArea,
    floors: p.s.building.program.floors,
    netArea: pr.mix.netArea,
    totalUnits: pr.mix.totalUnits,
    supports: p.s.building.supportPoints.length,
    overSpaced: p.s.overSpacedIds.size,
    outline: pr.contours.length > 0,
  });
  // D3 round 2 (board "Right panel: Performance"): the building figures as the package's table; each result one value
  // and one line, its long text behind an info icon; the sections under the package's mono heading
  return (
    <div className="sn-perf">
      <section className="pk-sec" aria-label="What the building tells now">
        <h3 className="st-sec"><span>Building</span><span className="tag">what we know now</span></h3>
        <table className="st-table pk-table">
          <tbody>
            {known.map((r) => (
              <tr key={r.key} title={r.title}>
                <td>{r.name}</td>
                <td className="num">{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="pk-sec" aria-label="Results">
        <h3 className="st-sec"><span>Results</span></h3>
        {ind.map((x) =>
          x.empty ? (
            <div key={x.key} className="ind empty later">
              <span className="k">{x.name}</span>
              <span className="v">{x.value}</span>
              <Info text={x.line} />
            </div>
          ) : (
            <div key={x.key} className={`ind${x.caution ? " caution" : ""}`}>
              <span className="k">{x.name}</span>
              <span className="v">{x.value}</span>
              {x.bar && (
                <span className="bar2" aria-hidden="true">
                  {x.bar.map((t) => (
                    <i key={t.name} style={{ width: `${t.share * 100}%`, background: typeColour(S, { name: t.name }) }} title={`${t.name} ${Math.round(t.share * 100)} %`} />
                  ))}
                </span>
              )}
              <span className="d">
                {x.short}
                {x.short !== x.line && <Info text={x.line} />}
              </span>
            </div>
          ),
        )}
      </section>
      {(p.upToDate.apartments && p.measures) || <WaitingMeasures />}
      {p.run && (
        <>
          <h3 className="st-sec pk-runh"><span>{p.step === "structure" ? "The structure run" : "The fill"}</span></h3>
          {/* the run's numbers belong to the subdivision in use: with Floor out of date they are of the old design */}
          {p.upToDate.floor ? p.run : <p className="sn-quiet pk-later">after Floor: the building changed since this subdivision was made; its {p.step === "structure" ? "structure run" : "fill"} is shown again once Floor is made on the new building.</p>}
        </>
      )}
    </div>
  );
}

/** Before Apartments is done and up to date: the four main measures named, greyed, each saying which step brings it. */
function WaitingMeasures() {
  return (
    <section className="pf-r2" aria-label="Measures">
      <h3 className="st-sec"><span>Measures</span></h3>
      <ul className="ms-rows">
        {MAIN_MEASURES.map((id) => (
          <li key={id} className="ms quiet">
            <span className="ms-rail" aria-hidden="true" />
            <span className="ms-h">
              <span className="ms-main" aria-disabled="true" title="no data yet: Apartments brings it">
                <span className="nm">{MAIN_NAMES[id]}</span>
              </span>
              <span className="vl">after Apartments</span>
            </span>
            <span className="ms-r2">
              <span className="ms-gr none" aria-hidden="true"><span className="bar" /></span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A result's long text behind an info icon (its title, and the label read out). */
function Info({ text }: { text: string }) {
  return (
    <span className="pk-info" role="img" aria-label={text} title={text}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 11v5.5 M12 7.6v.2" />
      </svg>
    </span>
  );
}
