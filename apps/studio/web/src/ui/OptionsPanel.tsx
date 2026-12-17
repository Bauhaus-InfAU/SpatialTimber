/** @jsxRuntime automatic */
// Options (the project lead, 2026-12-16; studio/options.ts): the alternatives of what is selected, as the content of
// the second panel on the right (ui's SidePanel, slot "right2", left of the Performance; folded at first, never opened
// by the page). Nothing selected: the floor plans as plan rows (ui's PlanRow: the rank, a small plan of the floor shown
// on the canvas, the measure bars) or, as the compact density, the Apartment Mix's table (ui's RankTable), in three
// sections of one scroll: Generated, This project, History. One apartment selected: its interiors as the Archive's
// table (ui's RankTable, as the floor plans': a small plan, the name and the tags, then furnishability, daylight and
// efficiency as numbers on the ramp) or, by the same switch, as the Archive's tiles (ui's PlanTile in its grid, the
// plan drawn with its walls; the measures of the tile pointed at as numbers under the grid), in sections stacked:
// Archive, This project, and History as compact rows once there is an earlier step. Pointing at a row or card previews it on the canvas, a click picks it (the one selected mark), and only
// Apply at the panel's foot (ui's PanelFoot, placed by the page) makes it the design; Let go drops the pick. Enter
// applies and Esc lets go while the focus is in the panel. Both lists sort by a measure.
// The page (ui/App.tsx) holds the pick and the preview and draws them on the canvas (`PreviewMarkLayer`,
// `PlanPreviewLayer`); taking an option is the page's `useOption`, the same calls as before.
import { useEffect, useMemo, useRef, useState } from "react";
import { PlanPreview, PlanPreviewMark, PlanRow, PlanTile, RankTable, Section, Tag } from "@spatialtimber/ui";
import type { InteriorPlan, RankColumn, RankRow } from "@spatialtimber/ui";
import { assembleLayout } from "../building/her";
import type { Catalog } from "../building/her";
import type { ViewerTransform } from "../building/herCanvas";
import type { OptionRef } from "../building/subdivision";
import { APT_MEASURES, APT_SECTIONS, FLOOR_MEASURES, FLOOR_SECTIONS, aptMeasures, floorMeasures, sortApt, sortFloor } from "../studio/options";
import type { AptRow, AptSection, AptSort, FloorRow, FloorSection, FloorSort, Subject } from "../studio/options";
import { archiveTag } from "../studio/archive";
import type { ArchiveStatus } from "../studio/archive";
import { typeColour } from "../studio/settings";
import type { Tree } from "../studio/tree";
import { uiSheetOpen } from "../studio/uiSheet";
import { PlanOverlay } from "./PlanMarks";
import type { Building } from "./useBuilding";
import { useSettings } from "./useSettings";

type Ranking = Building["ranking"];

/** The order the options are listed in, in words. */
export function orderWords(ranking: Ranking): string {
  if (ranking === "ranked") return "best first";
  if (ranking === "best") return "best first (the best is certain; the others' structure scores still coming)";
  if (ranking === "scoring" || ranking === "structure") return "best first so far (ranking ...)";
  if (ranking === "failed") return "in the generator's order (the ranking failed)";
  return "in the generator's order";
}

/** What is previewed, picked or applied: a generated option (by its index), a subdivision of the project, an
 *  apartment's design. `row` names the row or card it was taken from (its section and id): the one that carries the
 *  selected mark. */
export type OptPick =
  | { kind: "option"; index: number; id: string; label: string; subdivision: string | null; row: string }
  | { kind: "subdivision"; id: string; label: string; row: string }
  | { kind: "design"; apartment: string; id: string; label: string; row: string };

/** How the list is shown: the table (compact, the default), or the pictures: plan rows for the floor plans, tiles for
 *  an apartment's interiors ("rows"). One switch for both lists. */
export type Density = "rows" | "table";

/** What a small plan is drawn from: the generator's catalogue for a generated option, the tree for a plan of the
 *  project; the building's shapes frame it and give the cores; `floor` the floor shown on the canvas (0 the first). */
export type ThumbSource = { catalog: Catalog | null; options: readonly OptionRef[]; tree: Tree | null; shapes: readonly { kind: string; points: readonly { x: number; y: number }[] }[]; floor: number };

export type OptionsPanelProps = {
  subject: Subject;
  floor: { generated: FloorRow[]; project: FloorRow[]; history: FloorRow[]; ranking: Ranking; solving: boolean; tree: Tree | null; thumbs: ThumbSource };
  apt: { archive: AptRow[]; generated?: AptRow[]; project: AptRow[]; history: AptRow[]; line: string; fillNote: string | null; plan?: (design: string) => InteriorPlan | undefined } | null;
  density: Density;
  /** the pick (a click), kept until Apply, Let go or another selection on the canvas */
  picked: OptPick | null;
  onPick: (p: OptPick | null) => void;
  /** the row or card pointed at (null: none): the canvas previews it */
  onHover: (p: OptPick | null) => void;
  onApply: () => void;
  /** which of the listed interiors are in the archive (ui/ArchiveAdd.tsx `useArchiveStatus`): the tags "new" and
   *  "in archive"; a design missing here carries no tag yet */
  archive?: Record<string, ArchiveStatus>;
  /** said once at the head: the pick that was let go because the selection changed */
  note?: string | null;
  /** why nothing can be chosen here now (the building being set up, the variants shown), or null */
  off?: string | null;
};

const rowKey = (section: string, id: string) => `${section}:${id}`;
const floorPick = (r: FloorRow, section: FloorSection): OptPick =>
  section === "generated"
    ? { kind: "option", index: r.index ?? 0, id: r.id, label: `floor plan ${r.label}`, subdivision: r.subdivision ?? null, row: rowKey(section, r.id) }
    : { kind: "subdivision", id: r.id, label: `floor plan ${r.label}`, row: rowKey(section, r.id) };

export function OptionsPanel(p: OptionsPanelProps) {
  const { subject } = p;
  const isFloor = subject.kind === "floor";
  const [fSort, setFSort] = useState<FloorSort>("rank");
  const [aSort, setASort] = useState<AptSort>("furnishability");
  // a section is open while it lists something, until the architect folds or opens it
  const [fold, setFold] = useState<Record<string, boolean>>({});
  const openOf = (id: string, n: number) => fold[id] ?? n > 0;
  const setOpen = (id: string) => (open: boolean) => setFold((f) => ({ ...f, [id]: open }));
  const root = useRef<HTMLDivElement>(null);

  // Enter applies the pick and Esc lets it go while the focus is in the panel (its rows, its foot)
  const live = useRef({ picked: p.picked, onApply: p.onApply, onPick: p.onPick });
  live.current = { picked: p.picked, onApply: p.onApply, onPick: p.onPick };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== "Escape") return;
      const k = live.current;
      const side = root.current?.closest(".st-side");
      const at = document.activeElement as HTMLElement | null;
      if (!k.picked || !side || !at || !side.contains(at) || uiSheetOpen()) return;
      if (at.tagName === "INPUT" || at.tagName === "TEXTAREA" || at.tagName === "SELECT" || at.isContentEditable) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        k.onPick(null);
        return;
      }
      // Enter on another row or card picks that one (the button's own click); on a button of the foot it presses it
      if (at.tagName === "BUTTON" && (at.getAttribute("aria-pressed") === "false" || !!at.closest(".st-side-foot"))) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      k.onApply();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  if (p.off)
    return (
      <div ref={root} className="sn-opts">
        <p className="sn-quiet">{p.off}</p>
      </div>
    );

  const pickedRow = p.picked?.row ?? null;
  if (isFloor) {
    const rows: Record<FloorSection, FloorRow[]> = { generated: sortFloor(p.floor.generated, fSort), project: sortFloor(p.floor.project, fSort), history: sortFloor(p.floor.history, fSort) };
    const sorted = FLOOR_MEASURES.find((m) => m.key === fSort);
    const empty: Record<FloorSection, string> = {
      generated: p.floor.solving ? "Generating; the floor plans come here." : "Nothing generated in this session yet: Generate (or Run) lists the floor plans here, best first.",
      project: "No floor plan of this project was edited by you or proposed by an agent yet.",
      history: "No floor plan was used on this building yet.",
    };
    return (
      <div ref={root} className="sn-opts" onMouseLeave={() => p.onHover(null)}>
        <div className="sn-optctx">
          <b>Floor plans</b>
          <span>Nothing selected: the floor plans of this building. Point at one to see it on the plan, click to pick it; Apply makes it the design.</span>
          {p.note && <span className="sn-optnote" role="status">{p.note}</span>}
        </div>
        {p.density === "rows" && <SortRow value={fSort} of={FLOOR_MEASURES} onSort={(k) => setFSort(k as FloorSort)} />}
        {FLOOR_SECTIONS.map((s) => {
          const list = rows[s.id];
          const n = list.length;
          const note = s.id === "generated" && n ? (fSort === "rank" ? `${n} floor plans, ${orderWords(p.floor.ranking)}` : `${n} floor plans, the highest ${sorted?.label ?? ""} first`) : undefined;
          return (
            <Section key={s.id} fold title={s.name} tag={n ? String(n) : undefined} summary={n ? String(n) : "none"} note={note} open={openOf(s.id, n)} onOpen={setOpen(s.id)}>
              {!n ? (
                <p className="sn-quiet">{s.id !== "generated" && !p.floor.tree ? "Reading the project's floor plans ..." : empty[s.id]}</p>
              ) : s.id === "generated" && p.density === "table" ? (
                <FloorTable rows={list} thumbs={p.floor.thumbs} sort={fSort} onSort={setFSort} picked={pickedRow} onPick={p.onPick} onHover={p.onHover} />
              ) : (
                <FloorRows rows={list} section={s.id} thumbs={p.floor.thumbs} picked={pickedRow} onPick={p.onPick} onHover={p.onHover} />
              )}
            </Section>
          );
        })}
      </div>
    );
  }

  const a = p.apt;
  // History lists the steps before the one in use: with none there is nothing to go back to, and the design in use is
  // already the Archive's or This project's tile
  const steps = sortApt(a?.history ?? [], aSort, true);
  const lists: Record<AptSection, AptRow[]> = { archive: sortApt(a?.archive ?? [], aSort), generated: sortApt(a?.generated ?? [], aSort), project: sortApt(a?.project ?? [], aSort), history: steps.some((r) => !r.inUse) ? steps : [] };
  const total = lists.archive.length + lists.generated.length + lists.project.length + lists.history.length;
  const emptyA: Record<AptSection, string> = {
    archive: "No interior from the archive was placed in this apartment yet: Fill places one.",
    generated: "No layout of the Layout Generator for this apartment yet.",
    project: "No edit of yours and no proposal of an agent for this apartment yet.",
    history: "No history yet.",
  };
  return (
    <div ref={root} className="sn-opts" onMouseLeave={() => p.onHover(null)}>
      <div className="sn-optctx">
        <b>Apartment {subject.apartment}</b>
        <span>{a?.line ? `${a.line} · ` : ""}its interiors. Point at one to see it in the apartment, click to pick it; applying one makes only Walls out of date.</span>
        {a?.fillNote && <span>{a.fillNote}</span>}
        {p.note && <span className="sn-optnote" role="status">{p.note}</span>}
      </div>
      {p.density === "rows" && Math.max(lists.archive.length, lists.generated.length, lists.project.length) > 1 && <SortRow value={aSort} of={APT_MEASURES.map((m) => ({ key: m.key, label: m.short, title: m.title }))} onSort={(k) => setASort(k as AptSort)} />}
      {APT_SECTIONS.map((s) => {
        const list = lists[s.id];
        const n = list.length;
        // Generated has its heading only while a layout of the Layout Generator is listed, History only with a step back
        if ((s.id === "history" || s.id === "generated") && !n) return null;
        return (
          <Section key={s.id} fold title={s.name} tag={n ? String(n) : undefined} summary={n ? String(n) : "none"} open={openOf(`a:${s.id}`, n)} onOpen={setOpen(`a:${s.id}`)}>
            {!n ? (
              <p className="sn-quiet">{emptyA[s.id]}</p>
            ) : s.id === "history" ? (
              <AptSteps rows={list} apartment={subject.apartment} plan={a?.plan} archive={p.archive} picked={pickedRow} onPick={p.onPick} onHover={p.onHover} />
            ) : p.density === "table" ? (
              <AptTable rows={list} section={s.id} apartment={subject.apartment} plan={a?.plan} archive={p.archive} sort={aSort} onSort={setASort} picked={pickedRow} onPick={p.onPick} onHover={p.onHover} />
            ) : (
              <AptCards rows={list} section={s.id} apartment={subject.apartment} plan={a?.plan} archive={p.archive} picked={pickedRow} onPick={p.onPick} onHover={p.onHover} />
            )}
          </Section>
        );
      })}
      {!total && <p className="sn-quiet">Nothing to choose from yet. Fill places an interior from the archive, the studio agent can propose one, or you draw one. Each arrives here as an option.</p>}
    </div>
  );
}

/** The switch in the panel's head between the pictures and the table: the floor plans as plan rows or as the table,
 *  an apartment's interiors (`of` "apartment") as tiles or as the table. One switch, one setting for both lists. */
export function DensitySwitch({ value, onChange, of = "floor" }: { value: Density; onChange: (d: Density) => void; of?: "floor" | "apartment" }) {
  const apt = of === "apartment";
  return (
    <span className="st-seg sn-optdens" role="group" aria-label={apt ? "How the interiors are listed" : "How the floor plans are listed"}>
      <button type="button" className={value === "rows" ? "active" : ""} aria-pressed={value === "rows"} onClick={() => onChange("rows")} title={apt ? "Tiles: each interior as a plan with its walls, the measures of one under the grid" : "Plan rows: a small plan and the measure bars of each floor plan"}>{apt ? "Tiles" : "Plans"}</button>
      <button type="button" className={value === "table" ? "active" : ""} aria-pressed={value === "table"} onClick={() => onChange("table")} title={apt ? "The table: one line per interior with its measures as numbers" : "The table: one line per floor plan, all on one screen"}>Table</button>
    </span>
  );
}

/** "Sort by" over a list (ui's sort row of the ranked table, here over the plan rows and the cards). */
function SortRow({ value, of, onSort }: { value: string; of: readonly { key: string; label: string; title?: string }[]; onSort: (key: string) => void }) {
  return (
    <div className="st-rank-sortrow sn-optsort">
      <span>Sort by</span>
      <div className="st-seg">
        {of.map((c) => (
          <button key={c.key} type="button" className={c.key === value ? "active" : ""} title={c.title} onClick={() => onSort(c.key)}>{c.label}</button>
        ))}
      </div>
    </div>
  );
}

/** A row's words (filled before, used before, mirrored): ui's read-only tags. */
const Tags = ({ tags }: { tags: string[] }) => (
  <>
    {tags.map((t) => (
      <Tag key={t}>{t}</Tag>
    ))}
  </>
);

/** A row's tags with the archive's word for its design ("new", "in archive"; none while not known). */
const withArchive = (tags: string[], s: ArchiveStatus | undefined): string[] => {
  const t = archiveTag(s);
  return t ? [...tags, t] : tags;
};

type Picking = { picked: string | null; onPick: (p: OptPick | null) => void; onHover: (p: OptPick | null) => void };

/** The floor plans of one section as plan rows. The row in use can be neither previewed nor picked: it is the design. */
function FloorRows({ rows, section, thumbs, picked, onPick, onHover }: { rows: FloorRow[]; section: FloorSection; thumbs: ThumbSource } & Picking) {
  return (
    <div className="st-rows sn-optrows">
      {rows.map((r) => {
        const ms = floorMeasures(r);
        const bars = ms.length ? ms.map((m) => ({ label: <span title={m.title}>{m.label.replace("struct.", "struct")}</span>, value: m.value, text: m.text })) : r.filled ? [{ label: "filled", value: r.filled.designed / r.filled.apartments, text: `${r.filled.designed}/${r.filled.apartments}` }] : [];
        const pick = floorPick(r, section);
        const words = [r.line, r.at ? when(r.at) : null, ...r.tags.filter((t) => t !== "in use")].filter(Boolean).join(" · ");
        return (
          <PlanRow
            key={r.id}
            n={section === "generated" ? (r.index ?? 0) + 1 : undefined}
            plan={<FloorThumb src={thumbs} row={r} section={section} />}
            caption={<><span className="sn-optkey">{r.label}</span>{r.tags.includes("filled before") ? <span title="A floor plan made of it has interiors: Apply brings them back">filled</span> : null}</>}
            bars={bars}
            selected={picked === pick.row}
            inUse={r.inUse}
            onPick={() => onPick(r.inUse ? null : pick)}
            onHover={(on) => onHover(on && !r.inUse ? pick : null)}
            title={r.inUse ? `${words} · the floor plan in use` : words}
          />
        );
      })}
    </div>
  );
}

const RANK_COLUMNS: RankColumn[] = FLOOR_MEASURES.map((m) => ({ key: m.key, label: m.label, title: m.title }));

/** The generated floor plans as the Apartment Mix's table (the compact density): one line each, every value a chip on
 *  the ramp, a small plan as the lead. The rows come sorted, so the table keeps their order. */
function FloorTable({ rows, thumbs, sort, onSort, picked, onPick, onHover }: { rows: FloorRow[]; thumbs: ThumbSource; sort: FloorSort; onSort: (s: FloorSort) => void } & Picking) {
  const by = new Map(rows.map((r) => [r.id, r]));
  const list: RankRow[] = rows.map((r) => {
    const ms = floorMeasures(r);
    return {
      id: r.id,
      n: (r.index ?? 0) + 1,
      values: Object.fromEntries(ms.map((m) => [m.key, m.value])),
      text: Object.fromEntries(ms.filter((m) => m.text !== "-").map((m) => [m.key, m.text])),
      titles: Object.fromEntries(ms.map((m) => [m.key, m.title])),
      lead: <span className="sn-optlead"><FloorThumb src={thumbs} row={r} section="generated" w={62} />{r.inUse ? <Tag>in use</Tag> : null}</span>,
      inUse: r.inUse,
      title: [r.label, ...r.tags].join(" · "),
    };
  });
  const pickOf = (id: string | null): OptPick | null => {
    const r = id === null ? undefined : by.get(id);
    return r && !r.inUse ? floorPick(r, "generated") : null;
  };
  return (
    <div className="sn-opttable">
      <RankTable look="focus" ramp="high" columns={RANK_COLUMNS} rows={list} sort={sort} onSort={(k) => onSort(k as FloorSort)} sortRow selected={picked?.startsWith("generated:") ? picked.slice("generated:".length) : null} onPick={(id) => onPick(pickOf(id))} onHover={(id) => onHover(pickOf(id))} lead="plan" unknown="-" />
      {/* the chips run the ramp's way, as the Apartment Mix's list: every column's best is its highest */}
      <p className="sn-optorder">Deep orange is the highest of this list, pale the lowest.</p>
    </div>
  );
}

const aptPick = (r: AptRow, section: AptSection, apartment: string, i: number): OptPick => ({ kind: "design", apartment, id: r.id, label: `${apartment}, ${r.label === "Now" ? r.id : r.label}`, row: rowKey(section, `${r.id}#${i}`) });
/** A row's words under its name: where it came from, when, its criteria, why it cannot be used. */
const aptWords = (r: AptRow): string =>
  [r.line, r.at ? when(r.at) : null, r.unmet !== null ? (r.unmet ? `${r.unmet} criteria not met` : "all criteria met") : null, r.why && !r.inUse ? r.why : null].filter(Boolean).join(" · ");

/** An apartment's interiors of one section as the Archive's tiles (ui's PlanTile in its grid: the plan with its walls,
 *  the name, the furniture score), and under the grid the measures of one of them as numbers: the tile pointed at,
 *  else the picked one, else the one in use, else the first. One that cannot be drawn on the apartment now is faded
 *  and says why; the one in use can be neither previewed nor picked. A tile says whether its interior is in the
 *  archive ("new", "in archive") beside its name; the tile in use says "in use" (ui's tile has one tag in place of the
 *  name), and its archive word stands in the read-out under the grid, as every tile's does. */
function AptCards({ rows, section, apartment, plan, archive, picked, onPick, onHover }: { rows: AptRow[]; section: AptSection; apartment: string; plan?: (design: string) => InteriorPlan | undefined; archive?: Record<string, ArchiveStatus> } & Picking) {
  const [at, setAt] = useState<string | null>(null);
  const keyed = rows.map((r, i) => ({ r, pick: aptPick(r, section, apartment, i) }));
  const shown = keyed.find((x) => x.pick.row === at) ?? keyed.find((x) => x.pick.row === picked) ?? keyed.find((x) => x.r.inUse) ?? keyed[0];
  return (
    <div className="sn-optcards" data-section={section}>
      <div className="st-ar-cards sn-opttiles" onMouseLeave={() => setAt(null)}>
        {keyed.map(({ r, pick }) => {
          const usable = r.drawable && !r.inUse;
          const inArch = archiveTag(archive?.[r.id]);
          return (
            <span key={pick.row} className="sn-opttile" data-off={usable || r.inUse ? undefined : ""} data-in-use={r.inUse ? "" : undefined} title={r.why && !r.inUse ? r.why : undefined}>
              <PlanTile plan={plan?.(r.id)} tag={r.inUse ? "in use" : undefined} cap={inArch ? <span className="sn-opttilecap"><b>{r.label}</b><span className="st-ar-tag">{inArch}</span></span> : <b>{r.label}</b>} value={r.score !== null ? String(Math.round(r.score)) : "–"} selected={picked === pick.row} onClick={() => onPick(usable ? pick : null)} onHover={(on) => { setAt(on ? pick.row : null); onHover(on && usable ? pick : null); }} />
            </span>
          );
        })}
      </div>
      {shown && (
        <div className="sn-optread">
          <span className="sn-optcap"><b>{shown.r.label}</b><Tags tags={withArchive([...shown.r.tags, ...(picked === shown.pick.row ? ["picked"] : [])], archive?.[shown.r.id])} /></span>
          <dl className="sn-optnums">
            {aptMeasures(shown.r).map((m) => (
              <div key={m.key} title={m.title}>
                <dt>{m.label}</dt>
                <dd>{m.value === null ? "–" : m.key === "furnishability" ? String(Math.round(m.value * 100)) : `${Math.round(m.value * 100)} %`}</dd>
              </div>
            ))}
          </dl>
          <small className="sn-optline">{aptWords(shown.r)}</small>
        </div>
      )}
    </div>
  );
}

const APT_COLUMNS: RankColumn[] = APT_MEASURES.map((m) => ({ key: m.key, label: m.short, title: m.title }));
/** A measure of an interior as the number the read-out under the tiles shows: furnishability 0 to 100, the shares in
 *  per cent. */
const aptNumber = (key: string, value: number): string => (key === "furnishability" ? String(Math.round(value * 100)) : `${Math.round(value * 100)} %`);

/** An apartment's interiors of one section as the table (the default density; the floor plans' table, ui's RankTable):
 *  one line each, a small plan, the name and the tags (in use, new or in archive, picked) as the lead, then
 *  furnishability, daylight and efficiency as numbers on the ramp; a column's head sorts by it. Pointing at a line
 *  previews it and a click picks it, as on the tiles; the one in use and one that cannot be drawn here can be neither
 *  (the line's title says why). */
function AptTable({ rows, section, apartment, plan, archive, sort, onSort, picked, onPick, onHover }: { rows: AptRow[]; section: AptSection; apartment: string; plan?: (design: string) => InteriorPlan | undefined; archive?: Record<string, ArchiveStatus>; sort: AptSort; onSort: (s: AptSort) => void } & Picking) {
  const keyed = rows.map((r, i) => ({ r, pick: aptPick(r, section, apartment, i) }));
  const by = new Map(keyed.map((x) => [x.pick.row, x]));
  const list: RankRow[] = keyed.map(({ r, pick }) => {
    const ms = aptMeasures(r);
    const pl = plan?.(r.id);
    return {
      id: pick.row,
      values: Object.fromEntries(ms.map((m) => [m.key, m.value])),
      text: Object.fromEntries(ms.filter((m) => m.value !== null).map((m) => [m.key, aptNumber(m.key, m.value as number)])),
      titles: Object.fromEntries(ms.map((m) => [m.key, m.title])),
      lead: (
        <span className="sn-optalead" data-off={r.drawable || r.inUse ? undefined : ""}>
          <span className="sn-optstep-plan">{pl ? <PlanPreview look="rooms" plan={pl} yUp size={38} /> : null}</span>
          <span className="sn-optcap"><b>{r.label}</b><Tags tags={withArchive([...r.tags, ...(picked === pick.row ? ["picked"] : [])], archive?.[r.id])} /></span>
        </span>
      ),
      inUse: r.inUse,
      title: aptWords(r) || undefined,
    };
  });
  const pickOf = (id: string | null): OptPick | null => {
    const x = id === null ? undefined : by.get(id);
    return x && x.r.drawable && !x.r.inUse ? x.pick : null;
  };
  return (
    <div className="sn-opttable sn-optatable" data-section={section}>
      <RankTable look="focus" ramp="high" columns={APT_COLUMNS} rows={list} sort={sort} onSort={(k) => onSort(k as AptSort)} selected={picked} onPick={(id) => onPick(pickOf(id))} onHover={(id) => onHover(pickOf(id))} lead="interior" unknown="–" />
    </div>
  );
}

/** An apartment's history as compact rows, newest on top: a small plan, the step's name and words, its furniture
 *  score. The step in use is marked and can be neither previewed nor picked. */
function AptSteps({ rows, apartment, plan, archive, picked, onPick, onHover }: { rows: AptRow[]; apartment: string; plan?: (design: string) => InteriorPlan | undefined; archive?: Record<string, ArchiveStatus> } & Picking) {
  return (
    <div className="sn-optsteps">
      {rows.map((r, i) => {
        const usable = r.drawable && !r.inUse;
        const pick = aptPick(r, "history", apartment, i);
        const pl = plan?.(r.id);
        return (
          <button key={pick.row} type="button" className="st-ar-card sn-optstep" aria-pressed={picked === pick.row} data-off={usable || r.inUse ? undefined : ""} data-in-use={r.inUse ? "" : undefined} title={r.why && !r.inUse ? r.why : undefined}
            onClick={() => onPick(usable ? pick : null)} onMouseEnter={() => onHover(usable ? pick : null)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(usable ? pick : null)} onBlur={() => onHover(null)}>
            <span className="sn-optstep-plan">{pl ? <PlanPreview look="rooms" plan={pl} yUp size={38} /> : null}</span>
            <span className="sn-optstep-words">
              <span className="sn-optcap"><b>{r.label}</b><Tags tags={withArchive([...r.tags, ...(picked === pick.row ? ["picked"] : [])], archive?.[r.id])} /></span>
              <small className="sn-optline">{aptWords(r)}</small>
            </span>
            <b className="sn-optstep-n">{r.score !== null ? Math.round(r.score) : "–"}</b>
          </button>
        );
      })}
    </div>
  );
}

function when(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ── the small plan of a floor plan ──

type ThumbUnit = { d: string; type: { typeName?: string | null; typeId?: string | null; color?: string | null } };
// a generated option's floors are assembled once per catalogue and kept (a new Generate brings a new catalogue)
const assembled = new WeakMap<Catalog, Map<string, ThumbUnit[][] | null>>();
const f2 = (v: number) => (Math.round(v * 100) / 100).toString();

function optionFloors(cat: Catalog, o: OptionRef): ThumbUnit[][] | null {
  let m = assembled.get(cat);
  if (!m) assembled.set(cat, (m = new Map()));
  if (!m.has(o.key)) {
    const lay = assembleLayout(cat, o.selection);
    m.set(o.key, lay ? lay.floors.map((fl) => fl.units.map((u) => ({ d: u.rings.map((r) => `M${r.map((q) => `${f2(q.x)} ${f2(q.y)}`).join("L")}Z`).join(""), type: { typeName: u.typeName, typeId: u.typeId, color: u.color } }))) : null);
  }
  return m.get(o.key) ?? null;
}

function treeFloors(tree: Tree | null, id: string): ThumbUnit[][] | null {
  const n = tree?.nodes.find((x) => x.id === id);
  const floors = n?.plan?.floors?.length ? [...n.plan.floors].sort((a, b) => a.floor - b.floor).map((f) => f.units) : n?.plan?.units?.length ? [n.plan.units] : null;
  return floors ? floors.map((units) => units.map((u) => ({ d: u.rings.map((r) => `M${r.map((q) => `${f2(q[0])} ${f2(q[1])}`).join("L")}Z`).join(""), type: { typeName: u.type } }))) : null;
}

/** A floor plan as a small plan: the apartments of the floor shown on the canvas in their type colours, the cores,
 *  in the building's frame (so every row's plan stands alike). An empty frame where there is no plan to draw. */
export function FloorThumb({ src, row, section, w = 128 }: { src: ThumbSource; row: FloorRow; section: FloorSection; w?: number }) {
  const S = useSettings();
  const floors = useMemo(() => {
    if (section !== "generated") return treeFloors(src.tree, row.id);
    const o = src.options[row.index ?? -1];
    return src.catalog && o && o.key === row.id ? optionFloors(src.catalog, o) : null;
  }, [section, src.tree, src.catalog, src.options, row.id, row.index]);
  const frame = useMemo(() => {
    const pts = src.shapes.filter((s) => s.kind === "contour").flatMap((s) => s.points);
    if (!pts.length) return null;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }, [src.shapes]);
  const units = floors ? floors[Math.min(src.floor, floors.length - 1)] ?? floors[0] : null;
  if (!frame || !(frame.w > 0) || !(frame.h > 0)) return <svg className="sn-optthumb" width={w} height={Math.round(w * 0.3)} aria-hidden="true" />;
  const m = Math.max(frame.w, frame.h) * 0.015;
  const h = Math.max(12, Math.round((w * (frame.h + 2 * m)) / (frame.w + 2 * m)));
  return (
    <svg className="sn-optthumb" width={w} height={h} viewBox={`${f2(frame.x - m)} ${f2(frame.y - m)} ${f2(frame.w + 2 * m)} ${f2(frame.h + 2 * m)}`} role="img" aria-label={`Floor plan ${row.label}, floor ${src.floor + 1}`}>
      {(units ?? []).map((u, i) => (
        <path key={i} className="u" d={u.d} fill={typeColour(S, u.type)} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
      ))}
      {src.shapes.filter((s) => s.kind === "core").map((s, i) => (
        <path key={`c${i}`} className="core" d={`M${s.points.map((q) => `${f2(q.x)} ${f2(q.y)}`).join("L")}Z`} vectorEffect="non-scaling-stroke" />
      ))}
      {src.shapes.filter((s) => s.kind === "contour").map((s, i) => (
        <path key={`o${i}`} className="out" d={`M${s.points.map((q) => `${f2(q.x)} ${f2(q.y)}`).join("L")}Z`} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

// ── on the canvas ──

/** The preview mark over the plan (ui's PlanPreviewMark: a dashed ink frame with its words) round what a previewed or
 *  picked option would change: the building's floors shown, or one apartment. `points` in the plan's frame, the floors
 *  at their places in the stack; `view` the view the canvas has. */
export function PreviewMarkLayer({ view, points, tag }: { view: ViewerTransform; points: [number, number][]; tag: string }) {
  if (!points.length) return null;
  return (
    <PlanOverlay transform={view} className="sn-optmark">
      {(u) => <PlanPreviewMark points={points} tag={tag} k={u(1)} pad={12} />}
    </PlanOverlay>
  );
}

/** A floor plan of the project previewed on the canvas (This project, History): its apartments, every storey at its
 *  place in the stack (as the design canvas lays them: `offset` per storey), each in its type's colour, over a veil
 *  that keeps the plan in use faint behind it. */
export function PlanPreviewLayer({ tree, id, transform, offset, colour }: { tree: Tree | null; id: string; transform: ViewerTransform; offset: number; colour: (type: string | null) => string }) {
  const n = tree?.nodes.find((x) => x.id === id) ?? null;
  const floors = n?.plan?.floors?.length ? [...n.plan.floors].sort((a, b) => a.floor - b.floor) : n?.plan?.units?.length ? [{ floor: 0, units: n.plan.units }] : [];
  if (!floors.length) return null;
  return (
    <div className="sn-optlayer" aria-hidden="true">
      <PlanOverlay transform={transform}>
        {(u) =>
          floors.map((f, fi) =>
            f.units.map((x, i) => (
              <path
                key={`${fi}-${i}`}
                d={x.rings.map((r) => `M ${r.map((q) => `${q[0]} ${q[1] + offset * fi}`).join(" L ")} Z`).join(" ")}
                fill={colour(x.type)}
                fillOpacity={0.78}
                stroke="currentColor"
                strokeWidth={u(1.4)}
                fillRule="evenodd"
              />
            )),
          )
        }
      </PlanOverlay>
    </div>
  );
}
