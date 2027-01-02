/** @jsxRuntime automatic */
// The Design Studio's How it works page, the detailed form (2026-12-14: "much more in detail", inputs and outputs
// drawn, every algorithm step by step, on one example). ui's `HowPage` (sections of the app's choosing); the drawings are
// howFigures.tsx, drawn from one example (howExample.ts). The studio trains nothing itself: it joins the project's tools
// in one Run, so its kind is "Procedure". Every statement and its source is in apps/studio/HOW.md.
//
// One document per language (ui rule 31): `studioHow(lang)` builds the page from the table texts/how.ts, the header
// passes the one of the language shown. The kinds ("Procedure", "Rule engine", "You") are ids: ui says them in the
// language shown.
import { CannotDo, FactsTable, HowFacts, HowSplit, HowText, IoFigure, PROJECT_LINKS, Walkthrough } from "@spatialtimber/ui";
import type { HowPage, HowStage } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { munichDataLink, studioLinks } from "./links";
import { EXAMPLE as E } from "./howExample";
import { FigApartment, FigBuilding, FigFloors, FigInteriors, FigMix, FigSite, FigWalls, IO_PICTURES } from "./howFigures";
import { HOW } from "./texts/how";
import type { CityId } from "./site/sites";

const S = E.structure;
const pct = (a: number, b: number) => Math.round((100 * a) / b);
const PAPER = "Rooftop Chess";   // not-text: how the studio's own paper is found among ui's links

/** The seven stages of one Run on the example, from the roof to the walls, in language `l`; `cities`: those the site picker
 *  offers (site/mapData.ts). */
export function studioStages(l: Lang, cities: readonly CityId[] = ["berlin"]): HowStage[] {
  const t = textsIn(HOW, l);
  const src = E.sources["F2-03"];
  return [
    {
      title: t.s1Title,
      by: "You",
      figure: <FigSite />,
      text: t.s1Text(E.roofHeight, cities),
      steps: [t.s1Step1, t.s1Step2, t.s1Step3],
      measured: [
        { label: t.baseHeight, value: t.metres1(E.roofHeight) },
        { label: t.newOutline, value: t.newOutlineValue, note: t.newOutlineNote },
      ],
    },
    {
      title: t.s2Title,
      by: "Procedure",
      figure: <FigBuilding />,
      text: t.s2Text,
      steps: [t.s2Step1, t.s2Step2, t.s2Step3],
      measured: [
        { label: t.storeys, value: `${E.storeys}`, note: t.storeysNote },
        { label: t.stairCores, value: `${E.cores.length}`, note: t.stairCoresNote },
        { label: t.columns, value: `${E.supports.length}`, note: t.spanNote(E.span) },
      ],
    },
    {
      title: t.s3Title,
      by: "You",
      figure: <FigMix />,
      text: t.s3Text,
      steps: [t.s3Step1, t.s3Step2, t.s3Step3, t.s3Step4],
      measured: [{ label: t.apartments, value: "17", note: t.s3Count }],
    },
    {
      title: t.s4Title,
      by: "Rule engine",   // not-text: a kind, an id ui says in the language shown
      figure: <FigFloors />,
      text: t.s4Text,
      steps: [t.s4Step1, t.s4Step2, t.s4Step3, t.s4Step4, t.s4Step5, t.s4Step6],
      measured: [
        { label: t.optionsKept, value: "30" },
        { label: t.theFirst, value: t.theFirstValue, note: t.theFirstNote },
        { label: t.lead2, value: t.lead2Value, note: t.lead2Note },
      ],
    },
    {
      title: t.s5Title,
      by: t.byRules,
      figure: <FigInteriors />,
      text: t.s5Text,
      steps: [t.s5Step1, t.s5Step2, t.s5Step3, t.s5Step4, t.s5Step5, t.s5Step6],
      measured: [
        { label: t.inArchive, value: t.inArchiveValue },
        { label: t.withInterior, value: t.withInteriorValue, note: t.withInteriorNote },
        { label: t.apartmentId("F2-03"), value: t.fitComply(src.fitting, src.complying) },
      ],
    },
    {
      title: t.s6Title,
      by: "Rule engine",   // not-text: a kind, an id ui says in the language shown
      figure: <FigApartment />,
      text: t.s6Text(E.zoom.id, E.zoom.net),
      steps: [t.s6Step1, t.s6Step2, t.s6Step3, t.s6Step4],
      measured: [
        { label: t.furnishability, value: t.of100(E.zoom.furniture) },
        { label: t.netFloor, value: t.squareMetres1(E.zoom.net) },
        { label: t.darkArea, value: `${Math.round(E.zoom.daylight.dark * 100)} %`, note: t.darkAreaNote(E.zoom.daylight.depth) },
      ],
    },
    {
      title: t.s7Title,
      by: "Learned model",   // not-text: a kind, an id ui says in the language shown
      figure: <FigWalls />,
      text: t.s7Text(S.removed, S.interior, S.after.max, S.before.max),
      steps: [t.s7Step1, t.s7Step2, t.s7Step3, t.s7Step4, t.s7Step5],
      measured: [
        { label: t.highest, value: t.value2(S.after.max), note: t.highestNote(S.before.max) },
        { label: t.notCarrying, value: t.ofMetres(S.removed, S.interior), note: `${pct(S.removed, S.interior)} %` },
        { label: t.over1, value: `${S.after.over}`, note: t.over1Note(S.before.over) },
        { label: t.predictions, value: `${S.evaluations}`, note: t.predictionsNote(S.seconds) },
      ],
    },
  ];
}

/** The page in language `l`, for the cities offered. */
export function studioHow(l: Lang, cities: readonly CityId[] = ["berlin"]): HowPage {
  const t = textsIn(HOW, l);
  return {
    headline: t.headline,
    kind: "Procedure",
    lead: t.lead,
    sections: [
      {
        title: t.ioTitle,
        short: t.ioShort,
        body: (
          <IoFigure
            inputs={[
              { title: t.inSite, caption: t.inSiteText, drawing: IO_PICTURES.building(l), facts: [{ label: t.storeys, value: t.inSiteStoreys }] },
              { title: t.inMix, caption: t.inMixText, drawing: IO_PICTURES.mix(l) },
              { title: t.inRules, caption: t.inRulesText, drawing: IO_PICTURES.rules(l) },
            ]}
            engine={{ kind: "Procedure", title: t.pipeline, detail: t.pipelineDetail, facts: [{ label: t.floor, value: t.seconds(40, 80) }, { label: t.apartments, value: t.seconds(21, 64) }, { label: t.walls, value: t.seconds(2, 7) }] }}
            outputs={[
              { title: t.outFloors, caption: t.outFloorsText, drawing: IO_PICTURES.floors(l) },
              { title: t.outInteriors, caption: t.outInteriorsText, drawing: IO_PICTURES.interiors(l) },
              { title: t.outWalls, caption: t.outWallsText, drawing: IO_PICTURES.walls(l) },
            ]}
          />
        ),
      },
      {
        title: t.runTitle,
        short: t.runShort,
        note: t.runNote,
        body: (
          <>
            <HowText>{t.runIntro}</HowText>
            <Walkthrough stages={studioStages(l, cities)} />
          </>
        ),
      },
      {
        title: t.measuredTitle,
        body: (
          <>
            <FactsTable caption={t.toChoose} rows={[
              { label: t.furnishable, value: t.zeroToOne, note: t.furnishableNote },
              { label: t.shape, value: t.zeroToOne, note: t.shapeNote },
              { label: t.structure, value: t.zeroToOne, note: t.structureFloorNote },
            ]} />
            <FactsTable caption={t.everyInterior} rows={[
              { label: t.daylight, value: t.daylightValue, note: t.daylightNote },
              { label: t.furnishability, value: t.zeroTo100, note: t.furnishabilityNote },
              { label: t.circulation, value: "%", note: t.circulationNote },
              { label: t.proportions, value: t.ratio, note: t.proportionsNote },
              { label: t.shafts, value: t.count, note: t.shaftsNote },
              { label: t.structure, value: t.utilisation, note: t.structureNote },
              { label: t.material, value: "m³", note: t.materialNote },
            ]} />
          </>
        ),
      },
      {
        title: t.originTitle,
        note: t.originNote,
        body: (
          <>
            <HowFacts facts={[
              { value: "4", label: t.factTools },
              { value: t.inArchiveValue, label: t.factArchive },
              { value: "12", label: t.factComplying },
              { value: t.factGridValue, label: t.factGrid },
            ]} />
            <HowText>{t.originText}</HowText>
            <FactsTable caption={t.toolsCaption} rows={[
              { label: "Apartment Mix", value: t.ruleEngine, note: t.toolMix },      // not-text: the tools' public names
              { label: "Apartment Archive", value: t.archiveCount, note: t.toolArchive },      // not-text
              { label: "Furnisher", value: t.ruleEngine, note: t.toolFurnisher },
              { label: "Layout Generator", value: t.learnedModel, note: t.toolLayout },      // not-text
              { label: "Structure Check", value: t.learnedModel, note: t.toolStructure },      // not-text
            ]} />
          </>
        ),
      },
      {
        title: t.readTitle,
        body: (
          <HowSplit figure={<FigWalls />}>
            <ul className="st-how-list">
              <li>{t.read1}</li>
              <li>{t.read2}</li>
              <li>{t.read3}</li>
              <li>{t.read4}</li>
            </ul>
          </HowSplit>
        ),
      },
      {
        title: t.limitsTitle,
        body: (
          <CannotDo items={[
            { title: t.limSlab, text: t.limSlabText },
            { title: t.limCities(cities), text: t.limCitiesText(cities.length) },
            { title: t.limEmpty, text: t.limEmptyText },
            { title: t.limProof, text: t.limProofText },
            { title: t.limHeight, text: t.limHeightText },
          ]} />
        ),
      },
    ],
    sources: [
      // the studio's own paper (Rooftop Chess) and the project's published paper on the cross-scale method, from ui's
      // PROJECT_LINKS (one source for their titles and addresses)
      ...PROJECT_LINKS.filter((x) => x.kind === "paper" && (x.title.startsWith(PAPER) || x.state === "live")),
      ...studioLinks(),
      ...(cities.includes("munich") ? [munichDataLink()] : []),
    ],
  };
}

/** The English page and its stages, the source (tests/template.test.ts keeps ui's lengths on them). */
export const STUDIO_STAGES: HowStage[] = studioStages("en");
export const STUDIO_HOW: HowPage = studioHow("en");
