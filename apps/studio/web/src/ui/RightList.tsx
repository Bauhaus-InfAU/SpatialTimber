/** @jsxRuntime automatic */
// The one list on the right (IN76, H272): the options when a step has options, the step's numbers otherwise.
// Step 0 Building: what the project's building is (choosing another building in Berlin comes later, another work
// package). Step 1 Brief: what the brief makes (apartments, floors, floor groups) and what still blocks generating.
// Step 2 Apartments: the options of the last generation (the project's subdivisions are in the tree of variants, H278),
// best first once the server has ranked them (H274: furnishable, shape, structure, each row with its
// three scores and her own place), in the generator's order until then (a click shows one on the plan; the one shown is
// chosen by its button). Step 3 Interiors: the fill's numbers, then the design performance. Step 4
// Structure: the structure run's numbers and the canvas's switches. Step 5 Refine: the design performance.
import type { ReactNode } from "react";
import { boundingBox } from "../building/her";
import type { BuildingVersion, SubdivisionRef } from "../studio/contract";
import { versionOf } from "../studio/project";
import type { Shown } from "../studio/stages";
import type { Step } from "../studio/steps";
import type { Building } from "./useBuilding";
import { herLabel } from "../building/ranking";
import { OptionScores } from "./OptionScores";

const fmt = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "-");

function Row({ title, value, cls = "" }: { title: ReactNode; value?: ReactNode; cls?: string }) {
  return (
    <div className={`sn-row ${cls}`}>
      <span>{title}</span>
      {value !== undefined && <b>{value}</b>}
    </div>
  );
}

export type RightListProps = {
  step: Step;
  s: Building;
  shown: Shown | null;
  buildings: BuildingVersion[];
  subdivisions: SubdivisionRef[];
  current: string | null;
  /** a subdivision of the version shown with the key of the option browsed (choosing it again opens it) */
  choosing: boolean;
  onChoose: () => void;
  onOpenSubdivision: (id: string) => void;
  /** the numbers of steps 3 to 5 (ui/StepPanel.tsx `StepNumbers`, ui/NumbersPanel.tsx `PerformanceTab`) */
  numbers?: ReactNode;
  /** while the tree of variants is open: its comparison in place of the step's list (H278) */
  instead?: ReactNode;
};

export function RightList(p: RightListProps) {
  return (
    <aside className="sd-col sn-list st-card" aria-label="List">
      <div className="sn-list-body st-scroll">{p.instead !== undefined ? p.instead : p.step === "building" ? <><BuildingFacts {...p} /><BriefFacts {...p} /></> : p.step === "apartments" ? <Options {...p} /> : p.numbers}</div>
    </aside>
  );
}

function BuildingFacts({ s, shown }: RightListProps) {
  const { contours, activeCores, footprintArea } = s.prepared;
  const box = contours.length ? boundingBox(contours.flatMap((c) => c.points)) : null;
  const b = s.building;
  return (
    <>
      <div className="sn-lab">The building{shown ? ` ${shown.version}` : ""}</div>
      <Row title="Outline" value={box ? `${fmt(box.maxX - box.minX, 2)} x ${fmt(box.maxY - box.minY, 2)} m` : "not drawn yet"} />
      <Row title="Footprint" value={`${fmt(footprintArea)} m²`} />
      <Row title="New storeys" value={b.program.floors} />
      <Row title="Cores" value={activeCores.length} />
      <Row title="Support points on the facade" value={b.supportPoints.length} />
      {b.site && <Row title="Existing building" value={`base at ${fmt(b.site.roofHeight, 1)} m, north ${fmt(b.site.northDeg, 0)}°`} />}
      <p className="sn-quiet">{b.site ? "Picked in 3D in a block of Berlin; 3D picks another." : "3D picks the existing building in a block of Berlin."} The outline, the cores, the floors and the supports are set over the plan.</p>
    </>
  );
}

function BriefFacts({ s }: RightListProps) {
  const { mix, combos } = s.prepared;
  const b = s.building;
  return (
    <>
      <div className="sn-lab">What the brief makes</div>
      <Row title="Apartments" value={mix.totalUnits} />
      <Row title="On new storeys" value={b.program.floors} />
      <Row title="Net area" value={`${fmt(mix.netArea, 0)} m²`} />
      <Row title="Floor groups to try" value={combos.length} />
      {s.blockers.length > 0 ? (
        <p className="sn-quiet sn-warn">Before generating: {s.blockers.join(" ")}</p>
      ) : (
        <p className="sn-quiet">Press Floor to generate the subdivisions, or a later step to run to it.</p>
      )}
    </>
  );
}

function Options({ s, shown, subdivisions, current, choosing, onChoose, onOpenSubdivision }: RightListProps) {
  const opt = s.browsing;
  const mine = subdivisions.filter((x) => !shown || versionOf(x) === shown.version);
  const existing = opt ? mine.find((x) => x.key === opt.key) : undefined;
  return (
    <>
      <div className="sn-lab">{s.options.length ? `${s.options.length} options, ${orderWords(s.ranking)}` : "Options"}</div>
      {!s.options.length && <p className="sn-quiet">{s.solving ? "Generating; the options come here." : "Press Floor to generate the options of this building."}</p>}
      {s.options.map((o, i) => {
        const on = i === s.optionIndex;
        return (
          <div key={`${o.key}-${i}`} className={`sn-row opt ranked${on ? " on" : ""}`}>
            <button type="button" className="sn-opt-show" onClick={() => s.setOptionIndex(i)} title={`Show ${o.key} on the plan`}>
              <span className="rk">{i + 1}</span>
              {s.scores.has(o.key) ? (
                <span className="sn-opt-scored">
                  <OptionScores score={s.scores.get(o.key)} />
                  <small className="sd-her">{herLabel(o)}</small>
                </span>
              ) : (
                <>
                  <span>
                    <b className="id">{o.key}</b> floor group {o.combo + 1}, rank {o.rank + 1}
                  </span>
                  <em>score {o.score.toFixed(1)}</em>
                </>
              )}
            </button>
            {on && opt && (
              existing ? (
                existing.id === current ? (
                  <span className="sn-inuse">in use</span>
                ) : (
                  <button type="button" className="st-btn st-btn--sm st-btn--ink" onClick={() => onOpenSubdivision(existing.id)}>Open {existing.id}</button>
                )
              ) : (
                <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={onChoose} disabled={choosing}>{choosing ? "Choosing ..." : "Use this"}</button>
              )
            )}
          </div>
        );
      })}
    </>
  );
}

/** The order the options are listed in, in words. */
export function orderWords(ranking: Building["ranking"]): string {
  if (ranking === "ranked") return "best first";
  if (ranking === "best") return "best first (the best is certain; the others' structure scores still coming)";
  if (ranking === "scoring" || ranking === "structure") return "best first so far (ranking ...)";
  if (ranking === "failed") return "in the generator's order (the ranking failed)";
  return "in the generator's order";
}
