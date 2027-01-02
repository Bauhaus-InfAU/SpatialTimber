/** @jsxRuntime automatic */
// The Design Brief, the panel on the left in every step (the panels' proposal C, 2026-12-15; before: six tabs, R16, R24,
// IN78 to IN88): no tabs, one scrolling column of four folding sections in ui's one panel behaviour. What shapes the
// design: Building (the site and the three layers, ui/BuildingTab.tsx) and Programme (the storeys, apartments per core,
// corridor and the mix, ui/MixTab.tsx), both open with their rows folded; then the rules the interiors follow, Criteria,
// and the rules of thumb for the studio agent, Strategies (ui/BriefPanel.tsx), both folded with what is on as their
// summary. Goals and the Measures file stand in the Performance panel, where measures are read (ui/NumbersPanel.tsx).
// Over the first section, only while they apply: the studio agent's busy line, the note on the version of the building
// (with "Change the building") and the line on a building changed but not used yet. `tab` is the section the page asks
// for (the Brief button, "needs", a layer opened on the plan): it is opened and brought into view each time `ask` changes.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChangedDot, Icon, Section, SplitBar, useTexts } from "@spatialtimber/ui";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
import { useSaid } from "../texts/server";
import { titleSaid } from "../texts/titles";
import type { BriefTab } from "../studio/briefButton";
import type { BuildingVersion } from "../studio/contract";
import { versionNote } from "../studio/stages";
import type { Shown } from "../studio/stages";
import { typeColour } from "../studio/settings";
import { BriefFile, fileSummary, fileTouched } from "./BriefPanel";
import { BuildingTab, versionLine } from "./BuildingTab";
import type { BuildingTabProps } from "./BuildingTab";
import type { Layer } from "../studio/buildingLayers";
import { MixTab, programmeSummary } from "./MixTab";
import type { Building } from "./useBuilding";
import type { BriefCtl } from "./useBrief";
import { useSettings } from "./useSettings";

/** The sections of the Design Brief, in their order. */
export const BRIEF_SECTIONS = ["building", "mix", "criteria", "strategies"] as const;
export type BriefSection = (typeof BRIEF_SECTIONS)[number];
/** Open at first: Building and Programme, their rows folded; Criteria and Strategies folded. */
export const BRIEF_OPEN: Readonly<Record<BriefSection, boolean>> = { building: true, mix: true, criteria: false, strategies: false };
const isSection = (t: BriefTab): t is BriefSection => (BRIEF_SECTIONS as readonly string[]).includes(t);

/** The panel's title, in the language shown. */
export const briefPanelTitle = (): string => textsIn(BRIEF).panelTitle;

/** The Building section's own wiring (IN88): the version changed but not used yet, its count ("3/5"), the search. */
export type BuildingTabWiring = { changed: { version: string; from: string } | null; count: string; onFind: () => void; onSearch?: () => void; city?: BuildingTabProps["city"]; onCity?: BuildingTabProps["onCity"]; onGrid: () => void; layer?: Layer | null; onLayer?: (l: Layer | null) => void; facts?: { hasSubdivision: boolean; nextVersion: string | null } };

/** A section's summary with the changed mark before it, while the studio agent changed a line in it. */
const marked = (changed: boolean, words: ReactNode, title: string): ReactNode => (changed ? <><ChangedDot title={title} /> {words}</> : words);

export function DesignBrief({ b, building, shown, buildings, onChangeBuilding, touched, drawn, metBy, tab, ask = 0, bt }: { b: BriefCtl; building: Building; shown: Shown | null; buildings: BuildingVersion[]; onChangeBuilding: () => void; touched: Set<string>; drawn?: Readonly<Record<string, readonly number[]>> | null; metBy?: MetBy | null; tab: BriefTab; ask?: number; bt: BuildingTabWiring }) {
  const S = useSettings();
  const t = useTexts(BRIEF);
  const [open, setOpen] = useState<Record<BriefSection, boolean>>({ ...BRIEF_OPEN, ...(isSection(tab) ? { [tab]: true } : {}) });
  const [mixOpen, setMixOpen] = useState(false);
  // Site: folded once a building is picked, open while there is none; a click on the row decides from then on
  const [siteAsk, setSiteOpen] = useState<boolean | null>(null);
  const siteOpen = siteAsk ?? !building.building.site;
  const refs = useRef<Partial<Record<BriefSection, HTMLDivElement | null>>>({});
  // the page asks for a section: it opens and comes into view (the Building one with its search while no building is picked)
  const first = useRef(true);
  useEffect(() => {
    if (!isSection(tab)) return;
    setOpen((o) => (o[tab] ? o : { ...o, [tab]: true }));
    if (first.current) {
      first.current = false;
      return;
    }
    refs.current[tab]?.scrollIntoView?.({ block: "nearest" });
  }, [tab, ask]);
  // "Pick another building" and the search: the Site row opens with them
  const find = (f: () => void) => () => {
    setSiteOpen(true);
    f();
  };
  const sec = (id: BriefSection) => ({ open: open[id], onOpen: (on: boolean) => setOpen((o) => ({ ...o, [id]: on })) });
  const { mix } = building.prepared;
  const prog = building.building.program;
  const note = versionNote(shown, buildings);
  const showNote = building.locked || shown?.edit === "new";
  const head = bt.changed ? versionLine(shown, buildings, bt.changed) : null;
  const files = b.view?.files;
  const site = building.building.site;
  const [set, total] = bt.count.split("/");
  const strategies = files?.strategies ? t.strategiesFor(files.strategies.counts.ticked) : null;
  return (
    <div className="sn-brief">
      {b.running && (
        <p className="sn-bnote" role="status">
          <span className="bp-pulse" /> <span>{t.agentAnswering}</span>
        </p>
      )}
      {head && (
        <p className="sn-bnote warn bf-vline changed">
          <Icon name="info" />
          <span><b>{head.head}</b>{head.text}</span>
        </p>
      )}
      {showNote && (
        <div className="sn-bnote" role="note">
          <Icon name="info" />
          <span>
            {note.text}
            {note.change && (
              <>
                {" "}
                <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={onChangeBuilding} disabled={building.solving}><Icon name="edit" /> 
                  {t.changeBuilding}
                </button>
              </>
            )}
          </span>
        </div>
      )}
      <div ref={(el) => { refs.current.building = el; }} data-section="building">
        <Section title={t.building} fold {...sec("building")} summary={[site?.address, t.setOf(set, total)].filter(Boolean).join(" · ")}>
          <BuildingTab s={building} onFind={find(bt.onFind)} onSearch={bt.onSearch ? find(bt.onSearch) : undefined} city={bt.city} onCity={bt.onCity} layer={bt.layer} onLayer={bt.onLayer} facts={bt.facts} siteOpen={siteOpen} onSiteOpen={setSiteOpen} />
        </Section>
      </div>
      <div ref={(el) => { refs.current.mix = el; }} data-section="mix">
        <Section
          title={t.programme}
          fold
          {...sec("mix")}
          summary={
            <>
              <span className="sn-minimix"><SplitBar keys={false} label={t.theMix} parts={building.building.types.map((t) => ({ id: t.id, label: t.name, value: t.share, colour: typeColour(S, t) }))} /></span>{" "}
              {programmeSummary(prog.floors, mix.totalUnits)}
            </>
          }
        >
          <MixTab s={building} drawn={drawn ?? null} mixOpen={mixOpen} onMixOpen={setMixOpen} />
        </Section>
      </div>
      <div ref={(el) => { refs.current.criteria = el; }} data-section="criteria">
        <Section title={t.criteria} fold {...sec("criteria")} summary={marked(fileTouched("criteria", files?.criteria, touched), fileSummary(files?.criteria), t.changedByAgent)} note={<CriteriaState b={b} metBy={metBy ?? null} />}>
          <BriefFile b={b} file="criteria" touched={touched} metBy={metBy?.lines ?? null} />
        </Section>
      </div>
      <div ref={(el) => { refs.current.strategies = el; }} data-section="strategies">
        <Section title={t.strategies} fold {...sec("strategies")} summary={marked(fileTouched("strategies", files?.strategies, touched), strategies, t.changedByAgent)}>
          <BriefFile b={b} file="strategies" touched={touched} />
        </Section>
      </div>
    </div>
  );
}

/** Over the criteria (IN108, IN109, H343): the last criteria change and the archive check under it, the lines no check
 *  enforces yet, and over how many interiors "met by" is counted. */
function CriteriaState({ b, metBy }: { b: BriefCtl; metBy: MetBy | null }) {
  const t = useTexts(BRIEF), say = useSaid();
  const st = b.view?.checks?.state;
  const un = st?.unchecked ?? [];
  const counted = metBy && metBy.counted > 0 ? t.countedOver(metBy.counted) : "";
  if (!st?.words && !un.length && !counted) return null;
  return (
    <span className="sn-crit-state" data-crit-stamp={st?.stamp ?? ""}>
      {say(st?.words, st?.words_code)}
      {st?.words && un.length > 0 ? ". " : ""}
      {un.length > 0 ? t.notCheckedYetList(un.length, un.map((x) => (x.title ? titleSaid("criterion", x.id, x.title) : x.id)).join(", ")) : ""}
      {counted && (st?.words || un.length) ? ". " : ""}
      {counted}
    </span>
  );
}

/** Per criterion id how many of the interiors in use meet it, of those it applies to (the page's check, when the
 *  server sends it), and the number of interiors counted. */
export type MetBy = { counted: number; lines: Record<string, { met: number; of: number }> };
