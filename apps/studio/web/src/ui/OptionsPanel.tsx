/** @jsxRuntime automatic */
// Options (T022, IN83, R49; H316; studio/options.ts): one button at the top left of the plan, "Options · Floor plans · 125"
// with nothing selected, "Options · F1-04 · 5" with an apartment selected; a click rolls it out into a list over the
// plan's left third at full height. Tabs: Generated, This project, History (floor plans) or Archive, This project,
// History (an apartment's interiors). Hover or the arrow keys preview on the canvas, with a banner "Preview: ... · Use
// this · Back (Esc)"; Use this or Enter makes it the design in use; Esc goes back (a second Esc rolls the list in).
// The ranking of Floor (H274: furnishable, shape, structure, each column a gradient, sortable) is the one of the
// Performance panel before (studio/perfPanel.ts `rankCells`, `rampStep`; building/ranking.ts `scoreWords`); the tree's
// small plans (ui/TreeView.tsx `SmallPlanSvg`) draw the plans of This project and History.
import { uiSheetOpen } from "../studio/uiSheet";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { CSSProperties } from "react";
import { herLabel, scoreWords } from "../building/ranking";
import type { OptionRef } from "../building/subdivision";
import { APT_TABS, FLOOR_TABS, buttonWords, keyStep } from "../studio/options";
import type { AptRow, AptTab, FloorRow, FloorTab, Subject } from "../studio/options";
import { planOf } from "../studio/tree";
import type { Tree } from "../studio/tree";
import { RankTable, Tag } from "@spatialtimber/ui";
import type { RankColumn, RankRow } from "@spatialtimber/ui";
import type { Building } from "./useBuilding";

type Ranking = Building["ranking"];

/** The order the options are listed in, in words. */
export function orderWords(ranking: Ranking): string {
  if (ranking === "ranked") return "best first";
  if (ranking === "best") return "best first (the best is certain; the others' structure scores still coming)";
  if (ranking === "scoring" || ranking === "structure") return "best first so far (ranking ...)";
  if (ranking === "failed") return "in the generator's order (the ranking failed)";
  return "in the generator's order";
}
import { SmallPlanSvg } from "./TreeView";
import { PlanOverlay } from "./PlanMarks";
import type { ViewerTransform } from "../building/herCanvas";

/** What is previewed or used: a generated option (by its index), a subdivision of the project, an apartment's design. */
export type OptPick =
  | { kind: "option"; index: number; id: string; label: string; subdivision: string | null }
  | { kind: "subdivision"; id: string; label: string }
  | { kind: "design"; apartment: string; id: string; label: string };

export type OptionsPanelProps = {
  subject: Subject;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** the list's width in pixels (a third of the plan) */
  width: number;
  floor: { generated: FloorRow[]; project: FloorRow[]; history: FloorRow[]; options: readonly OptionRef[]; ranking: Ranking; solving: boolean; tree: Tree | null };
  apt: { archive: AptRow[]; project: AptRow[]; history: AptRow[]; line: string; fillNote: string | null } | null;
  /** the pick previewed on the canvas (null: the design in use) */
  onPreview: (p: OptPick | null) => void;
  onUse: (p: OptPick) => void;
  busy?: boolean;
  /** changed by the page when the preview ended outside the list (the banner's Back, a use): no row is previewed */
  resetKey?: number;
  /** the count of the generator's runs: a new Generate shows its list (Generated) */
  genSeq?: number;
  /** told the name of the tab shown (for the chat's context chip) */
  onTab?: (tab: string) => void;
};

type SortKey = "rank" | "furnishable" | "shape" | "structure";

const floorPick = (r: FloorRow, tab: FloorTab): OptPick =>
  tab === "generated" ? { kind: "option", index: r.index ?? 0, id: r.id, label: `floor plan ${r.label}`, subdivision: r.subdivision ?? null } : { kind: "subdivision", id: r.id, label: `floor plan ${r.label}` };

export function OptionsPanel(p: OptionsPanelProps) {
  const { subject } = p;
  const isFloor = subject.kind === "floor";
  const [fTab, setFTab] = useState<FloorTab>("generated");
  const [aTab, setATab] = useState<AptTab>("archive");
  const [sort, setSort] = useState<SortKey>("rank");
  const [hover, setHover] = useState<number | null>(null);
  const [keyAt, setKeyAt] = useState<number | null>(null);
  const subjectKey = isFloor ? "floor" : subject.apartment;
  // nothing generated yet in this page: the floor plans open on History
  useEffect(() => {
    if (isFloor && !p.floor.generated.length && fTab === "generated") setFTab(p.floor.history.length ? "history" : "generated");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey, p.open, p.floor.generated.length, p.floor.history.length]);

  // another apartment: its interiors open on the first tab that lists any (Archive, then This project, then History)
  const aCounts = p.apt ? `${p.apt.archive.length}|${p.apt.project.length}|${p.apt.history.length}` : "";
  useEffect(() => {
    if (isFloor || !p.apt) return;
    setATab(p.apt.archive.length ? "archive" : p.apt.project.length ? "project" : p.apt.history.length ? "history" : "archive");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey, aCounts === "" ? "" : "y"]);

  // the tab shown, told to the page (the chat's chip names it)
  const tabName = (isFloor ? FLOOR_TABS.find((t) => t.id === fTab) : APT_TABS.find((t) => t.id === aTab))?.name ?? null;
  const onTab = useRef(p.onTab);
  onTab.current = p.onTab;
  useEffect(() => {
    if (tabName) onTab.current?.(tabName);
  }, [tabName]);

  // a Generate that ended shows its options
  useEffect(() => {
    if (p.floor.generated.length) setFTab("generated");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.genSeq]);

  // the rows of the tab shown, in the order shown
  const fRows = useMemo(() => {
    const rows = fTab === "generated" ? p.floor.generated : fTab === "project" ? p.floor.project : p.floor.history;
    if (fTab !== "generated" || sort === "rank") return rows;
    const v = (r: FloorRow): number | null => {
      const s = r.score;
      if (!s) return null;
      if (sort === "furnishable") return s.furnishable.available ? s.furnishable.share : null;
      if (sort === "shape") return s.shape.value;
      return s.structure.state === "done" ? s.structure.value : null;
    };
    return [...rows].sort((a, b) => (v(b) ?? -1) - (v(a) ?? -1));
  }, [fTab, sort, p.floor.generated, p.floor.project, p.floor.history]);
  const aRows = p.apt ? (aTab === "archive" ? p.apt.archive : aTab === "project" ? p.apt.project : p.apt.history) : [];
  const n = isFloor ? fRows.length : aRows.length;
  const pickAt = (i: number | null): OptPick | null => {
    if (i === null || i < 0 || i >= n) return null;
    if (isFloor) return fRows[i].inUse ? null : floorPick(fRows[i], fTab);
    const r = aRows[i];
    if (!r.drawable || r.inUse) return null;
    return { kind: "design", apartment: subject.apartment, id: r.id, label: `${subject.apartment}, ${r.label === "Now" ? r.id : r.label}` };
  };
  const at = hover ?? keyAt;
  // a click on a row keeps it previewed when the pointer leaves the list (to the banner's Use this)
  const pin = (i: number) => {
    setKeyAt(i);
    setHover(null);
  };
  const pick = p.open ? pickAt(at) : null;
  const pickKey = pick ? `${pick.kind}:${pick.id}` : "";
  const prev = useRef(p.onPreview);
  prev.current = p.onPreview;
  useEffect(() => {
    prev.current(pick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickKey]);
  // another subject, tab or sort: no row previewed
  useEffect(() => {
    setHover(null);
    setKeyAt(null);
  }, [subjectKey, fTab, aTab, sort, p.open, p.resetKey]);
  useEffect(() => () => prev.current(null), []);

  // the keys while the list is out: arrows preview, Enter uses, Esc goes back and then rolls the list in
  const keys = useRef({ n, at, pick, isUsable: (x: OptPick | null) => !!x });
  keys.current = { n, at, pick, isUsable: (x) => !!x };
  useEffect(() => {
    if (!p.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (uiSheetOpen()) return;   // How it works, About or Start over is open: its keys
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const k = keys.current;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopImmediatePropagation();
        setHover(null);
        setKeyAt(keyStep(k.n, k.at, e.key));
      } else if (e.key === "Enter" && k.pick) {
        e.preventDefault();
        e.stopImmediatePropagation();
        p.onUse(k.pick);
        setHover(null);
        setKeyAt(null);
      } else if (e.key === "Escape") {
        e.stopImmediatePropagation();
        if (k.at !== null) {
          setHover(null);
          setKeyAt(null);
        } else p.onClose();
      }
    };
    // on the document, so the chat's own Esc (on the window, H316) comes first while the architect works in the chat
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open]);

  const count = isFloor ? (p.floor.generated.length || p.floor.history.length) : (p.apt ? new Set([...p.apt.archive, ...p.apt.project].map((r) => r.id)).size : 0);
  const words = buttonWords(subject, count);
  if (!p.open)
    return (
      <button type="button" className="sn-optbtn" onClick={p.onOpen} title={isFloor ? "The floor plans: generated, of this project, used before" : `The interiors of ${subject.apartment}: from the archive, of this project, its history`}>
        <b>Options</b>
        <span>{isFloor ? "Floor plans" : subject.apartment}</span>
        <span className="c">{count}</span>
        <span className="h">{isFloor ? "· nothing selected" : "· selected"}</span>
        <span aria-hidden="true">&#9662;</span>
      </button>
    );

  const tabs = isFloor
    ? FLOOR_TABS.map((t) => ({ ...t, n: t.id === "generated" ? p.floor.generated.length : t.id === "project" ? p.floor.project.length : p.floor.history.length }))
    : APT_TABS.map((t) => ({ ...t, n: p.apt ? (t.id === "archive" ? p.apt.archive.length : t.id === "project" ? p.apt.project.length : p.apt.history.length) : 0 }));
  const tab = isFloor ? fTab : aTab;
  return (
    <>
      <section className="sn-optpan" style={{ width: p.width } as CSSProperties} aria-label={words}>
        <div className="hd">
          <div className="t1">
            <b>{isFloor ? "Floor plans" : `Apartment ${subject.apartment}`}</b>
            {!isFloor && p.apt?.line && <span className="m">{p.apt.line}</span>}
            <span className="sp" />
            <button type="button" className="x" onClick={p.onClose} title="Roll the list in (Esc)">
              &#8963; roll in
            </button>
          </div>
          <span className="sub2">{isFloor ? "Nothing selected: the floor plans of the building in use. Click an apartment on the plan for its own options." : "Its interiors: of its shape or a similar one, mirrors included. Using one makes only Walls out of date. Click outside the apartments for the floor plans."}</span>
          <div className="segs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => (isFloor ? setFTab(t.id as FloorTab) : setATab(t.id as AptTab))}>
                {t.name}
                <i>{t.n}</i>
              </button>
            ))}
          </div>
        </div>
        <div className="bd st-scroll" onMouseLeave={() => setHover(null)}>
          {isFloor ? (
            fTab === "generated" ? (
              <Generated rows={fRows} options={p.floor.options} ranking={p.floor.ranking} solving={p.floor.solving} at={at} sort={sort} onSort={setSort} onHover={setHover} onPin={pin} onUse={(i) => p.onUse(floorPick(fRows[i], "generated"))} busy={!!p.busy} />
            ) : (
              <PlanList rows={fRows} tree={p.floor.tree} at={at} onHover={setHover} onPin={pin} onUse={(i) => p.onUse(floorPick(fRows[i], fTab))} busy={!!p.busy} empty={fTab === "project" ? "No floor plan of this project was edited by you or proposed by an agent yet." : "No floor plan was used on this building yet."} />
            )
          ) : (
            <AptList rows={aRows} history={aTab === "history"} at={at} onHover={setHover} onPin={pin} onUse={(i) => { const x = pickAt(i); if (x) p.onUse(x); }} busy={!!p.busy}
              empty={aTab === "archive" ? "No interior from the archive was placed in this apartment yet: Fill in the ribbon places one." : aTab === "project" ? "No edit of yours and no proposal of an agent for this apartment yet." : "No history yet."} />
          )}
        </div>
        <div className="ft">
          <span>Hover or &#8593;&#8595; to preview · Enter to use · Esc back</span>
          {!isFloor && p.apt?.fillNote && <span className="fn">{p.apt.fillNote}</span>}
        </div>
      </section>
    </>
  );
}

/** The banner over the plan while an option is previewed. */
export function PreviewBanner({ pick, onUse, onBack, busy = false }: { pick: OptPick; onUse: () => void; onBack: () => void; busy?: boolean }) {
  return (
    <div className="sn-optban" role="status">
      <span>Preview: {pick.label} · not in use</span>
      <button type="button" className="u" onClick={onUse} disabled={busy}>Use this</button>
      <button type="button" className="bk" onClick={onBack}>Back (Esc)</button>
    </div>
  );
}

/** A row's words (in use, filled before, used before, mirrored): ui's read-only tags. */
const Tags = ({ tags }: { tags: string[] }) => (
  <>
    {tags.map((t) => (
      <Tag key={t}>{t}</Tag>
    ))}
  </>
);

const Use = ({ busy, onUse }: { busy: boolean; onUse: () => void }) => (
  <button type="button" className="st-btn st-btn--sm st-btn--primary sn-optuse" disabled={busy} onClick={(e) => { e.stopPropagation(); onUse(); }}>Use</button>
);

/** The columns of the generated floor plans: the rank's total (its head brings the ranked order back) and its three parts. */
const RANK_COLUMNS: RankColumn[] = [
  { key: "rank", label: "all", title: "The rank's total: furnishable, shape and structure weighted. Click for the ranked order." },
  { key: "furnishable", label: "furn.", title: "Sort by furnishable" },
  { key: "shape", label: "shape", title: "Sort by shape" },
  { key: "structure", label: "struct.", title: "Sort by structure" },
];

function Generated({ rows, options, ranking, solving, at, sort, onSort, onHover, onPin, onUse, busy }: { rows: FloorRow[]; options: readonly OptionRef[]; ranking: Ranking; solving: boolean; at: number | null; sort: SortKey; onSort: (s: SortKey) => void; onHover: (i: number) => void; onPin: (i: number) => void; onUse: (i: number) => void; busy: boolean }) {
  if (!rows.length) return <p className="sn-quiet">{solving ? "Generating; the options come here." : "Nothing generated in this session yet: Generate (or Run all three) in the ribbon lists the floor plans here, best first."}</p>;
  // ui's ranked table (the copy of this list that ui lifted): the rows come in the order shown, so the index of a row is
  // the one the keys and the preview count in; the table's own sort of the same column leaves that order as it is
  const filled = rows.some((r) => r.tags.some((t) => t !== "in use"));
  const list: RankRow[] = rows.map((r, i) => {
    const sc = r.score;
    const by = Object.fromEntries(scoreWords(sc).map((x) => [x.key, x]));
    const o = options[r.index ?? 0];
    const text: Record<string, string> = {};
    if (sc?.total != null) text.rank = sc.total.toFixed(2);
    for (const k of ["furnishable", "shape", "structure"] as const) if (by[k]?.value) text[k] = by[k].value;
    return {
      id: r.id,
      n: (r.index ?? i) + 1,
      values: {
        rank: sc?.total ?? null,
        furnishable: sc && sc.furnishable.available ? sc.furnishable.share : null,
        shape: sc?.shape.value ?? null,
        structure: sc && sc.structure.state === "done" ? sc.structure.value : null,
      },
      text,
      titles: { rank: "the rank's total: furnishable, shape and structure weighted", furnishable: by.furnishable?.title, shape: by.shape?.title, structure: by.structure?.title },
      lead: filled ? <Tags tags={r.tags.filter((t) => t !== "in use")} /> : undefined,
      inUse: r.inUse,
      title: o ? `${r.id} (${herLabel(o)})` : r.id,
    };
  });
  const index = (id: string) => rows.findIndex((r) => r.id === id);
  return (
    <>
      <p className="sn-optorder">{rows.length} options, {orderWords(ranking)}</p>
      <RankTable
        columns={RANK_COLUMNS}
        rows={list}
        sort={sort === "rank" ? undefined : sort}
        onSort={(k) => onSort(k as SortKey)}
        selected={at !== null && rows[at] ? rows[at].id : null}
        onPick={(id) => onPin(index(id))}
        onHover={(id) => { if (id !== null) onHover(index(id)); }}
        action={(r) => <Use busy={busy} onUse={() => onUse(index(r.id))} />}
        lead={filled ? "" : undefined}
        unknown="-"
        ramp="high"
      />
      {/* the chips run the ramp's way, as the Apartment Mix's list (the project lead, 2026-12-15): every column's best is its highest */}
      <p className="sn-optorder">Deep orange is the highest of this list, pale the lowest.</p>
    </>
  );
}

function PlanList({ rows, tree, at, onHover, onPin, onUse, busy, empty }: { rows: FloorRow[]; tree: Tree | null; at: number | null; onHover: (i: number) => void; onPin: (i: number) => void; onUse: (i: number) => void; busy: boolean; empty: string }) {
  if (!tree) return <p className="sn-quiet">Reading the project's floor plans ...</p>;
  if (!rows.length) return <p className="sn-quiet">{empty}</p>;
  return (
    <ul className="sn-optlist">
      {rows.map((r, i) => (
        <li key={r.id} className={r.inUse ? "use" : ""} data-selected={i === at ? "" : undefined} onMouseEnter={() => onHover(i)} onClick={() => onPin(i)}>
          <span className="th"><SmallPlanSvg plan={planOf(tree, r.id)} /></span>
          <span className="w">
            <b>{r.label}</b> <Tags tags={r.tags} />
            <small>{r.line}{r.at ? ` · ${when(r.at)}` : ""}</small>
          </span>
          {!r.inUse && i === at && <Use busy={busy} onUse={() => onUse(i)} />}
        </li>
      ))}
    </ul>
  );
}

function AptList({ rows, history, at, onHover, onPin, onUse, busy, empty }: { rows: AptRow[]; history: boolean; at: number | null; onHover: (i: number) => void; onPin: (i: number) => void; onUse: (i: number) => void; busy: boolean; empty: string }) {
  if (!rows.length) return <p className="sn-quiet">{empty}</p>;
  return (
    <ul className={`sn-optlist${history ? " hist" : ""}`}>
      {rows.map((r, i) => (
        <li key={`${r.id}-${i}`} className={`${r.inUse ? "use" : ""}${r.drawable || r.inUse ? "" : " faded"}`} data-selected={i === at ? "" : undefined} onMouseEnter={() => onHover(i)} onClick={() => onPin(i)} title={r.why ?? undefined}>
          {history && <span className={`dot${r.now ? " on" : ""}`} aria-hidden="true" />}
          <span className="w">
            <b>{r.label}</b> <Tags tags={r.tags} />
            <small>{r.line}{r.score !== null ? ` · furnishable ${Math.round(r.score)}` : ""}{r.at ? ` · ${when(r.at)}` : ""}{r.why && !r.inUse ? ` · ${r.why}` : ""}</small>
          </span>
          {!r.inUse && r.drawable && i === at && <Use busy={busy} onUse={() => onUse(i)} />}
        </li>
      ))}
    </ul>
  );
}

function when(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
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

/** The width of an element, followed as it changes (the plan's width for the Options list and the chat beside it). */
export function useWidth(ref: RefObject<HTMLElement | null>, key: string): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const set = () => setW(Math.round(el.getBoundingClientRect().width));
    const o = new ResizeObserver(set);
    o.observe(el);
    set();
    return () => o.disconnect();
  }, [ref, key]);
  return w;
}
